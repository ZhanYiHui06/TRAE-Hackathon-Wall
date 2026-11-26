import crypto from 'node:crypto';
import { fail } from './util.js';

const IDLE_STOP_MS = 45_000;
const DRAFT_THROTTLE_MS = 90;
const SOURCE_BACKFILL_WINDOW_MS = 3500;

export function maskApiKey(key) {
  if (!key) return '';
  if (key.length <= 10) return '****';
  return `${key.slice(0, 6)}••••${key.slice(-4)}`;
}

/**
 * Derive DashScope Realtime WebSocket URL from a DashScope HTTP Base URL + model name.
 * e.g. https://llm-xxx.cn-beijing.maas.aliyuncs.com/api/v1 + qwen3.8-livetranslate-flash-realtime
 *   -> wss://llm-xxx.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime?model=qwen3.8-livetranslate-flash-realtime
 */
export function buildRealtimeWsUrl(baseUrl, model) {
  const u = new URL(baseUrl);
  if (u.protocol === 'https:') u.protocol = 'wss:';
  else if (u.protocol === 'http:') u.protocol = 'ws:';

  const cleanPath = u.pathname.replace(/\/+$/, '');
  if (!cleanPath.includes('/api-ws/')) {
    if (cleanPath.endsWith('/api/v1')) {
      u.pathname = `${cleanPath.slice(0, -'/api/v1'.length)}/api-ws/v1/realtime`;
    } else if (!cleanPath || cleanPath === '/') {
      u.pathname = '/api-ws/v1/realtime';
    } else {
      u.pathname = `${cleanPath.replace(/\/api\/v1$/, '')}/api-ws/v1/realtime`;
    }
  }
  if (model && !u.searchParams.has('model')) {
    u.searchParams.set('model', model);
  }
  return u.toString();
}

function nextEventId() {
  return `evt_${crypto.randomBytes(6).toString('hex')}`;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Parse newline-separated `from => to` (or `->`, `=`, `:`, `：`) term pairs.
 * When `allowSingle` is true, a line with no separator maps `term => term`.
 */
export function parseTermPairs(raw, { allowSingle = false, max = 500 } = {}) {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  const out = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const m = trimmed.match(/^(.+?)\s*(?:=>|->|[=:：])\s*(.+)$/);
    if (m) {
      const from = m[1].trim();
      const to = m[2].trim();
      if (from && to) out.push([from, to]);
    } else if (allowSingle) {
      out.push([trimmed, trimmed]);
    }
    if (out.length >= max) break;
  }
  return out;
}

export function buildGlossaryPhrases(glossaryRaw) {
  const pairs = parseTermPairs(glossaryRaw, { allowSingle: true, max: 500 });
  if (!pairs.length) return null;
  const phrases = {};
  for (const [k, v] of pairs) phrases[k] = v;
  return phrases;
}

export function compileReplacements(raw) {
  const pairs = parseTermPairs(raw, { allowSingle: false, max: 300 });
  // Longer patterns first so multi-word rules take precedence over single words
  pairs.sort((a, b) => b[0].length - a[0].length);
  return pairs.map(([from, to]) => {
    // Pure ASCII / Latin terms match case-insensitively on ASCII word boundaries
    if (/^[A-Za-z0-9][A-Za-z0-9 ._-]*[A-Za-z0-9]$/.test(from) || /^[A-Za-z]{2,}$/.test(from)) {
      return { re: new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(from)}(?![A-Za-z0-9])`, 'gi'), to };
    }
    return { re: new RegExp(escapeRegExp(from), 'g'), to };
  });
}

export function applyReplacements(text, rules) {
  if (!text || !rules?.length) return text;
  let out = text;
  for (const { re, to } of rules) out = out.replace(re, to);
  return out;
}

/**
 * Live Simultaneous Interpretation Bridge:
 * Idle phone mic (16kHz 16-bit mono PCM chunks via HTTP POST)
 *   -> Server WebSocket -> Alibaba Cloud DashScope Realtime API (`qwen3.8-livetranslate-flash-realtime`)
 *   -> SSE broadcast (`interpret_draft`, `interpret_line`, `interpret_state`) to all viewers.
 */
export function createInterpreter({ store, bus, log }) {
  let active = false;
  let connected = false;
  let taskStarted = false;
  /** @type {WebSocket | null} */
  let ws = null;
  let lastError = '';
  let lastAudioAt = 0;
  /** @type {Buffer[]} */
  let pendingAudio = [];
  /** @type {{ sentenceId: string, source: string, translation: string, createdAt: number } | null} */
  let draft = null;
  /** Track the most recently committed line so a slightly late ASR `.completed` event can backfill `source`. */
  /** @type {{ id: string, at: number, source: string } | null} */
  let lastCommitted = null;
  let lastDraftEmit = 0;
  /** @type {NodeJS.Timeout | null} */
  let draftTimer = null;
  /** @type {NodeJS.Timeout | null} */
  let reconnectTimer = null;
  /** @type {NodeJS.Timeout | null} */
  let initTimer = null;
  /** @type {NodeJS.Timeout | null} */
  let readyTimer = null;
  let replaceRules = compileReplacements(store.getInterpretConfig().replacements);

  const normalizeText = (text) => applyReplacements(String(text || ''), replaceRules);

  const emitState = () => {
    const cfg = store.getInterpretConfig();
    bus.emit('interpret_state', {
      live: active,
      connected,
      sourceLang: cfg.sourceLang,
      targetLang: cfg.targetLang,
    });
  };

  const emitDraftSoon = (d) => {
    const now = Date.now();
    if (!d) {
      if (draftTimer) { clearTimeout(draftTimer); draftTimer = null; }
      lastDraftEmit = now;
      bus.emit('interpret_draft', { draft: null });
      return;
    }
    const formatDraft = (d) => (d ? {
      ...d,
      source: normalizeText(d.source),
      translation: normalizeText(d.translation),
    } : null);
    const wait = lastDraftEmit + DRAFT_THROTTLE_MS - now;
    if (wait <= 0) {
      if (draftTimer) { clearTimeout(draftTimer); draftTimer = null; }
      lastDraftEmit = now;
      bus.emit('interpret_draft', { draft: formatDraft(d) });
    } else if (!draftTimer) {
      draftTimer = setTimeout(() => {
        draftTimer = null;
        lastDraftEmit = Date.now();
        bus.emit('interpret_draft', { draft: formatDraft(draft) });
      }, wait);
      draftTimer.unref();
    }
  };

  function ensureDraft(sentenceId) {
    if (!draft) {
      draft = {
        sentenceId: sentenceId || `s_${Date.now()}`,
        source: '',
        translation: '',
        createdAt: Date.now(),
      };
    }
    return draft;
  }

  function commitLine({ source, translation, createdAt }) {
    const cleanSrc = normalizeText(source).trim();
    const cleanTrans = normalizeText(translation).trim();
    if (!cleanSrc && !cleanTrans) return null;
    const line = store.addInterpretLine({
      source: cleanSrc,
      translation: cleanTrans,
      createdAt: createdAt || Date.now(),
    });
    lastCommitted = { id: line.id, at: Date.now(), source: cleanSrc };
    draft = null;
    emitDraftSoon(null);
    bus.emit('interpret_line', line);
    return line;
  }

  function flushDraftIfAny() {
    if (!draft || (!draft.source.trim() && !draft.translation.trim())) {
      draft = null;
      emitDraftSoon(null);
      return;
    }
    commitLine(draft);
  }

  function sendAudioChunk(sock, buf) {
    if (!buf || buf.length === 0) return;
    sock.send(JSON.stringify({
      event_id: nextEventId(),
      type: 'input_audio_buffer.append',
      audio: buf.toString('base64'),
    }));
  }

  function flushPendingAudio(sock) {
    if (!pendingAudio.length) return;
    const queued = pendingAudio;
    pendingAudio = [];
    for (const buf of queued) {
      try { sendAudioChunk(sock, buf); } catch { /* ignore */ }
    }
  }

  function clearSocketTimers() {
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    if (initTimer) { clearTimeout(initTimer); initTimer = null; }
    if (readyTimer) { clearTimeout(readyTimer); readyTimer = null; }
  }

  function closeSocket(sendCommit = false) {
    clearSocketTimers();
    const sock = ws;
    ws = null;
    connected = false;
    taskStarted = false;
    pendingAudio = [];
    if (!sock) return;
    try {
      if (sendCommit && sock.readyState === WebSocket.OPEN) {
        sock.send(JSON.stringify({ event_id: nextEventId(), type: 'input_audio_buffer.commit' }));
      }
    } catch { /* ignore */ }
    try { sock.close(); } catch { /* ignore */ }
  }

  function buildSessionUpdatePayload(cfg, { includeAsrModel = true, includeCorpus = true } = {}) {
    const asr = {};
    if (includeAsrModel) asr.model = 'qwen3-asr-flash-realtime';
    if (cfg.sourceLang && cfg.sourceLang !== 'auto') asr.language = cfg.sourceLang;

    const translation = {
      language: cfg.targetLang || 'en',
    };
    if (includeCorpus) {
      const phrases = buildGlossaryPhrases(cfg.glossary);
      if (phrases) translation.corpus = { phrases };
    }

    const session = {
      output_modalities: ['text'],
      input_audio_format: 'pcm',
      input_audio_transcription: asr,
      translation,
    };
    return {
      event_id: nextEventId(),
      type: 'session.update',
      session,
    };
  }

  function openDashScope() {
    const cfg = store.getInterpretConfig();
    if (!cfg.apiKey) {
      lastError = '请先配置阿里云百炼 DashScope API Key';
      active = false;
      emitState();
      return;
    }
    closeSocket(false);
    lastError = '';

    let wsUrl;
    try {
      wsUrl = buildRealtimeWsUrl(cfg.baseUrl, cfg.model);
    } catch (err) {
      lastError = `Base URL 格式无效：${err?.message || cfg.baseUrl}`;
      active = false;
      emitState();
      return;
    }

    let sock;
    try {
      sock = new WebSocket(wsUrl, {
        headers: { Authorization: `Bearer ${cfg.apiKey}` },
      });
    } catch (err) {
      lastError = `连接同传服务失败：${err?.message || '未知错误'}`;
      log.error({ err, wsUrl }, 'interpret ws init failed');
      active = false;
      emitState();
      return;
    }
    ws = sock;

    let sessionUpdateSent = false;
    let retriedWithoutAsrModel = false;

    const sendSessionConfig = (opts) => {
      if (ws !== sock || sock.readyState !== WebSocket.OPEN) return;
      sessionUpdateSent = true;
      try {
        sock.send(JSON.stringify(buildSessionUpdatePayload(cfg, opts)));
      } catch (err) {
        log.warn({ err: err?.message }, 'dashscope session.update send failed');
      }
      // Fallback: if gateway accepts session.update silently without emitting session.updated, mark ready after 600ms
      if (readyTimer) clearTimeout(readyTimer);
      readyTimer = setTimeout(() => {
        if (ws !== sock || taskStarted) return;
        taskStarted = true;
        flushPendingAudio(sock);
      }, 600);
      readyTimer.unref();
    };

    sock.addEventListener('open', () => {
      if (ws !== sock) return;
      connected = true;
      emitState();
      // Wait briefly for `session.created`, otherwise send `session.update` proactively
      initTimer = setTimeout(() => {
        if (ws !== sock || sessionUpdateSent) return;
        sendSessionConfig({ includeAsrModel: true });
      }, 350);
      initTimer.unref();
    });

    sock.addEventListener('message', (ev) => {
      if (ws !== sock) return;
      if (typeof ev.data !== 'string') return;
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      const type = msg?.type;
      if (!type) return;

      if (type === 'session.created') {
        if (initTimer) { clearTimeout(initTimer); initTimer = null; }
        if (!sessionUpdateSent) sendSessionConfig({ includeAsrModel: true });
        return;
      }

      if (type === 'session.updated') {
        if (readyTimer) { clearTimeout(readyTimer); readyTimer = null; }
        taskStarted = true;
        lastError = '';
        flushPendingAudio(sock);
        return;
      }

      // ---- Source speech ASR (Chinese original)
      if (type === 'conversation.item.input_audio_transcription.text') {
        const text = `${msg.text ?? ''}${msg.stash ?? ''}`.trim();
        if (!text && typeof msg.delta === 'string') {
          const d = ensureDraft(msg.item_id);
          d.source += msg.delta;
          emitDraftSoon(d);
        } else if (text) {
          const d = ensureDraft(msg.item_id);
          d.source = text;
          emitDraftSoon(d);
        }
        return;
      }

      if (type === 'conversation.item.input_audio_transcription.delta') {
        const delta = String(msg.delta ?? '');
        if (!delta) return;
        const d = ensureDraft(msg.item_id);
        d.source += delta;
        emitDraftSoon(d);
        return;
      }

      if (type === 'conversation.item.input_audio_transcription.completed') {
        const finalSrc = normalizeText(msg.transcript ?? msg.text ?? '').trim();
        if (!finalSrc) return;

        // Handle ordering race: if translation finished just before ASR completed, backfill the committed row
        if (
          lastCommitted &&
          Date.now() - lastCommitted.at <= SOURCE_BACKFILL_WINDOW_MS &&
          (!draft || !draft.translation.trim()) &&
          (!lastCommitted.source || finalSrc.length > lastCommitted.source.length)
        ) {
          const updated = store.updateInterpretLine(lastCommitted.id, { source: finalSrc });
          if (updated) {
            lastCommitted = { id: updated.id, at: Date.now(), source: finalSrc };
            bus.emit('interpret_line', updated);
            if (draft && !draft.translation.trim()) {
              draft = null;
              emitDraftSoon(null);
            }
            return;
          }
        }

        const d = ensureDraft(msg.item_id);
        d.source = finalSrc;
        emitDraftSoon(d);
        return;
      }

      // ---- Target translation (English)
      if (type === 'response.text.delta' || type === 'response.audio_transcript.delta') {
        const delta = String(msg.delta ?? '');
        if (!delta) return;
        const d = ensureDraft(msg.response_id || msg.item_id);
        d.translation += delta;
        emitDraftSoon(d);
        return;
      }

      if (type === 'response.text.text' || type === 'response.audio_transcript.text') {
        const text = `${msg.text ?? ''}${msg.stash ?? ''}`.trim();
        if (!text) return;
        const d = ensureDraft(msg.response_id || msg.item_id);
        d.translation = text;
        emitDraftSoon(d);
        return;
      }

      if (type === 'response.text.done' || type === 'response.audio_transcript.done') {
        const finalTrans = String(msg.text ?? msg.transcript ?? draft?.translation ?? '').trim();
        const src = draft?.source || '';
        const createdAt = draft?.createdAt || Date.now();
        if (finalTrans || src) {
          commitLine({ source: src, translation: finalTrans, createdAt });
        }
        return;
      }

      if (type === 'response.done') {
        // Fallback commit if the model returned text inside response.output without emitting response.text.done
        if (draft && draft.translation.trim()) {
          commitLine(draft);
        } else if (Array.isArray(msg?.response?.output)) {
          const texts = [];
          for (const item of msg.response.output) {
            for (const part of item?.content || []) {
              const t = part?.text ?? part?.transcript;
              if (typeof t === 'string' && t.trim()) texts.push(t.trim());
            }
          }
          if (texts.length && (!lastCommitted || Date.now() - lastCommitted.at > 800)) {
            commitLine({
              source: draft?.source || '',
              translation: texts.join(' '),
              createdAt: draft?.createdAt || Date.now(),
            });
          }
        }
        return;
      }

      if (type === 'error') {
        const errObj = msg.error || msg;
        const code = errObj?.code || errObj?.type || '';
        const text = errObj?.message || '云端同传返回错误';
        log.warn({ code, text, msg }, 'dashscope realtime error');

        // Auto-fallback once if a dedicated gateway rejects `corpus` or `input_audio_transcription.model`
        if (!retriedWithoutAsrModel && !taskStarted && /corpus|phrases|transcription|model|invalid/i.test(`${code} ${text}`)) {
          retriedWithoutAsrModel = true;
          const dropCorpus = /corpus|phrases/i.test(`${code} ${text}`);
          sendSessionConfig({ includeAsrModel: dropCorpus, includeCorpus: !dropCorpus });
          return;
        }

        lastError = code ? `${code}: ${text}` : text;
        if (/auth|key|unauthor|forbid|quota|arrears|not_found|model/i.test(`${code} ${text}`)) {
          closeSocket(false);
          active = false;
          emitState();
        }
      }
    });

    sock.addEventListener('error', (err) => {
      if (ws !== sock) return;
      log.warn({ err: err?.message, wsUrl }, 'dashscope realtime ws error');
      if (!lastError) lastError = '同传 WebSocket 连接异常，请检查 API Key、Base URL 或网络连通性';
    });

    sock.addEventListener('close', (ev) => {
      if (ws !== sock) return;
      clearSocketTimers();
      ws = null;
      connected = false;
      taskStarted = false;
      flushDraftIfAny();
      if (ev.code && ev.code !== 1000 && ev.reason && !lastError) {
        lastError = `连接关闭 (${ev.code}): ${ev.reason}`;
      }
      if (active) {
        reconnectTimer = setTimeout(() => { if (active) openDashScope(); }, 1500);
        reconnectTimer.unref();
      }
      emitState();
    });
  }

  // Auto-stop if idle phone stops sending audio for 45s (prevents accidental overnight billing)
  const watchdog = setInterval(() => {
    if (active && lastAudioAt > 0 && Date.now() - lastAudioAt > IDLE_STOP_MS) {
      log.info('interpret idle timeout reached; auto-stopping');
      stop();
    }
  }, 5000);
  watchdog.unref();

  function start() {
    const cfg = store.getInterpretConfig();
    if (!cfg.apiKey) throw fail(400, 'NO_API_KEY', '请先配置阿里云百炼 DashScope API Key');
    replaceRules = compileReplacements(cfg.replacements);
    active = true;
    lastAudioAt = Date.now();
    lastError = '';
    openDashScope();
    emitState();
    return adminStatus();
  }

  function pushAudio(buf) {
    if (!active) return { ok: false, live: false, lastError };
    lastAudioAt = Date.now();
    if (!ws && !reconnectTimer) openDashScope();
    if (ws && ws.readyState === WebSocket.OPEN && taskStarted) {
      try { sendAudioChunk(ws, buf); } catch { /* ignore */ }
    } else {
      pendingAudio.push(buf);
      if (pendingAudio.length > 25) pendingAudio.shift(); // keep at most ~5s buffer
    }
    return { ok: true, live: active, connected, taskStarted, lastError };
  }

  function stop() {
    active = false;
    flushDraftIfAny();
    closeSocket(true);
    emitState();
    return adminStatus();
  }

  function pushManual({ source, translation }) {
    const line = store.addInterpretLine({ source, translation, createdAt: Date.now() });
    lastCommitted = { id: line.id, at: Date.now(), source };
    bus.emit('interpret_line', line);
    return line;
  }

  function clear() {
    draft = null;
    lastCommitted = null;
    store.clearInterpretLines();
    emitDraftSoon(null);
    bus.emit('interpret_clear', {});
    return { ok: true };
  }

  function publicState() {
    const cfg = store.getInterpretConfig();
    return {
      live: active,
      connected,
      sourceLang: cfg.sourceLang,
      targetLang: cfg.targetLang,
      lines: store.listInterpretLines(300),
      draft: draft ? { ...draft, source: normalizeText(draft.source), translation: normalizeText(draft.translation) } : null,
    };
  }

  function refreshConfig() {
    const cfg = store.getInterpretConfig();
    replaceRules = compileReplacements(cfg.replacements);
    if (ws && ws.readyState === WebSocket.OPEN && taskStarted) {
      try {
        ws.send(JSON.stringify(buildSessionUpdatePayload(cfg, { includeAsrModel: true, includeCorpus: true })));
      } catch (err) {
        log.warn({ err: err?.message }, 'dashscope live session.update refresh failed');
      }
    }
    emitState();
  }

  function adminStatus() {
    const cfg = store.getInterpretConfig();
    const lines = store.listInterpretLines(300);
    return {
      live: active,
      connected,
      taskStarted,
      hasApiKey: !!cfg.apiKey,
      maskedKey: maskApiKey(cfg.apiKey),
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      glossary: cfg.glossary,
      replacements: cfg.replacements,
      sourceLang: cfg.sourceLang,
      targetLang: cfg.targetLang,
      lastError,
      lineCount: lines.length,
      recentLines: lines.slice(-6),
      draft: draft ? { ...draft, source: normalizeText(draft.source), translation: normalizeText(draft.translation) } : null,
    };
  }

  function close() {
    clearInterval(watchdog);
    if (draftTimer) clearTimeout(draftTimer);
    active = false;
    closeSocket(true);
  }

  return { start, pushAudio, stop, pushManual, clear, refreshConfig, publicState, adminStatus, close };
}
