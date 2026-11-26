import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { errText, useLang } from '../i18n';
import { useSSE } from '../sse';
import type { InterpretAdminStatus } from '../types';
import { Icon, Loading, toast } from '../components/ui';

/** Downsample arbitrary browser AudioContext sampleRate (e.g. 48kHz / 44.1kHz) to 16kHz Int16 PCM. */
function floatTo16kPcm(input: Float32Array, inRate: number): Int16Array {
  const outRate = 16000;
  if (inRate === outRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inRate / outRate;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let cnt = 0;
    for (let j = start; j < end; j++) { sum += input[j]; cnt++; }
    const s = Math.max(-1, Math.min(1, cnt ? sum / cnt : input[start] || 0));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

function fmtTime(ms: number) {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function InterpretTab() {
  const { lang } = useLang();
  const [st, setSt] = useState<InterpretAdminStatus | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('https://llm-h1lxvxlrxszee6w0.cn-beijing.maas.aliyuncs.com/api/v1');
  const [model, setModel] = useState('qwen3.8-livetranslate-flash-realtime');
  const [sourceLang, setSourceLang] = useState('zh');
  const [targetLang, setTargetLang] = useState('en');
  const [glossary, setGlossary] = useState('');
  const [replacements, setReplacements] = useState('');
  const [saving, setSaving] = useState(false);
  const [savingGlossary, setSavingGlossary] = useState(false);

  const [capturing, setCapturing] = useState(false);
  const [level, setLevel] = useState(0);
  const [wakeLocked, setWakeLocked] = useState(false);
  const [micErr, setMicErr] = useState('');

  const [mSource, setMSource] = useState('');
  const [mTrans, setMTrans] = useState('');
  const [sendingManual, setSendingManual] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  const wakeRef = useRef<{ release: () => Promise<void> } | null>(null);
  const queueRef = useRef<Int16Array[]>([]);
  const flushTimerRef = useRef<number>(0);
  const uploadingRef = useRef(false);
  const capturingRef = useRef(false);

  const glossaryDirtyRef = useRef(false);

  const load = useCallback(() => {
    api.admin.interpret.status().then((data) => {
      setSt(data);
      setBaseUrl(data.baseUrl);
      setModel(data.model);
      setSourceLang(data.sourceLang);
      setTargetLang(data.targetLang);
      if (!glossaryDirtyRef.current) {
        setGlossary(data.glossary);
        setReplacements(data.replacements);
      }
    }).catch((e) => toast(errText(e, lang), 'error'));
  }, [lang]);

  useEffect(() => { load(); }, [load]);

  useSSE({
    interpret_line: () => load(),
    interpret_draft: ({ draft }) => setSt((cur) => (cur ? { ...cur, draft } : cur)),
    interpret_state: () => load(),
    interpret_clear: () => load(),
    reconnect: load,
  });

  const stopMicLocal = useCallback(() => {
    capturingRef.current = false;
    setCapturing(false);
    setLevel(0);
    window.clearInterval(flushTimerRef.current);
    flushTimerRef.current = 0;
    queueRef.current = [];
    try { procRef.current?.disconnect(); } catch { /* ignore */ }
    procRef.current = null;
    try { audioCtxRef.current?.close(); } catch { /* ignore */ }
    audioCtxRef.current = null;
    try { streamRef.current?.getTracks().forEach((tr) => tr.stop()); } catch { /* ignore */ }
    streamRef.current = null;
    try { wakeRef.current?.release(); } catch { /* ignore */ }
    wakeRef.current = null;
    setWakeLocked(false);
  }, []);

  useEffect(() => () => { stopMicLocal(); }, [stopMicLocal]);

  const saveConfig = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const patch: { apiKey?: string; baseUrl: string; model: string; sourceLang: string; targetLang: string } = {
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        sourceLang,
        targetLang,
      };
      if (apiKey.trim()) patch.apiKey = apiKey.trim();
      const next = await api.admin.interpret.saveConfig(patch);
      setSt(next);
      setApiKey('');
      toast(lang === 'zh' ? '同传配置已保存' : 'Saved', 'ok');
    } catch (e2) {
      toast(errText(e2, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  const clearKey = async () => {
    setSaving(true);
    try {
      const next = await api.admin.interpret.saveConfig({ apiKey: '' });
      setSt(next);
      toast(lang === 'zh' ? '已清除 API Key' : 'API key cleared', 'info');
    } catch (e2) {
      toast(errText(e2, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  const saveGlossary = async (e: FormEvent) => {
    e.preventDefault();
    setSavingGlossary(true);
    try {
      const next = await api.admin.interpret.saveConfig({ glossary, replacements });
      glossaryDirtyRef.current = false;
      setSt(next);
      setGlossary(next.glossary);
      setReplacements(next.replacements);
      toast(lang === 'zh' ? '专有词库已保存并实时生效' : 'Glossary saved & applied live', 'ok');
    } catch (e2) {
      toast(errText(e2, lang), 'error');
    } finally {
      setSavingGlossary(false);
    }
  };

  const startCapture = async () => {
    setMicErr('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicErr(lang === 'zh' ? '当前浏览器不支持麦克风采集，请使用 HTTPS 打开最新 Chrome / Safari。' : 'Microphone API unavailable (HTTPS required).');
      return;
    }
    try {
      const next = await api.admin.interpret.start();
      setSt(next);

      const media = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = media;

      // Request screen wake lock so the idle venue phone never sleeps mid-talk
      const navAny = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
      if (navAny.wakeLock) {
        navAny.wakeLock.request('screen').then((lock) => {
          wakeRef.current = lock;
          setWakeLocked(true);
        }).catch(() => {});
      }

      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') await ctx.resume();

      const src = ctx.createMediaStreamSource(media);
      const proc = ctx.createScriptProcessor(4096, 1, 1);
      procRef.current = proc;

      // Mute playback path so venue speaker never feeds back
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;

      capturingRef.current = true;
      setCapturing(true);

      proc.onaudioprocess = (ev) => {
        if (!capturingRef.current) return;
        const input = ev.inputBuffer.getChannelData(0);
        // Compute live RMS for volume meter
        let sumSq = 0;
        for (let i = 0; i < input.length; i++) sumSq += input[i] * input[i];
        const rms = Math.sqrt(sumSq / input.length);
        setLevel(Math.min(100, Math.round(rms * 380)));

        const pcm = floatTo16kPcm(input, ctx.sampleRate);
        queueRef.current.push(pcm);
        if (queueRef.current.length > 30) queueRef.current.shift();
      };

      src.connect(proc);
      proc.connect(silentGain);
      silentGain.connect(ctx.destination);

      // Flush buffered 16kHz PCM chunks every 220ms sequentially to server
      flushTimerRef.current = window.setInterval(async () => {
        if (!capturingRef.current || uploadingRef.current || queueRef.current.length === 0) return;
        uploadingRef.current = true;
        const batch = queueRef.current.splice(0, queueRef.current.length);
        const totalSamples = batch.reduce((acc, a) => acc + a.length, 0);
        const merged = new Int16Array(totalSamples);
        let off = 0;
        for (const chunk of batch) { merged.set(chunk, off); off += chunk.length; }
        try {
          const res = await api.admin.interpret.pushAudio(merged.buffer);
          if (!res.live) {
            setMicErr(res.lastError || (lang === 'zh' ? '云端同传会话已断开，请检查 API Key 或余额。' : 'Interpretation session stopped.'));
            stopMicLocal();
            load();
          }
        } catch (err) {
          setMicErr(errText(err, lang));
        } finally {
          uploadingRef.current = false;
        }
      }, 220);

      toast(lang === 'zh' ? '已开启现场收音同传' : 'Live capture started', 'ok');
    } catch (e) {
      stopMicLocal();
      api.admin.interpret.stop().catch(() => {});
      const msg = e instanceof Error && e.name === 'NotAllowedError'
        ? (lang === 'zh' ? '麦克风权限被拒绝，请在浏览器地址栏允许麦克风访问。' : 'Microphone permission denied.')
        : errText(e, lang);
      setMicErr(msg);
      toast(msg, 'error');
    }
  };

  const stopCapture = async () => {
    stopMicLocal();
    try {
      const next = await api.admin.interpret.stop();
      setSt(next);
      toast(lang === 'zh' ? '已停止同传收音' : 'Stopped', 'info');
    } catch (e) {
      toast(errText(e, lang), 'error');
    }
  };

  const sendManual = async (e: FormEvent) => {
    e.preventDefault();
    if (!mSource.trim() && !mTrans.trim()) return;
    setSendingManual(true);
    try {
      await api.admin.interpret.manual(mSource.trim(), mTrans.trim());
      setMSource('');
      setMTrans('');
      load();
      toast(lang === 'zh' ? '已推送一条双语字幕' : 'Line pushed', 'ok');
    } catch (e2) {
      toast(errText(e2, lang), 'error');
    } finally {
      setSendingManual(false);
    }
  };

  const clearLines = async () => {
    if (!window.confirm(lang === 'zh' ? '确定清空全部同传历史字幕吗？' : 'Clear all transcript lines?')) return;
    try {
      await api.admin.interpret.clear();
      load();
      toast(lang === 'zh' ? '已清空字幕记录' : 'Cleared', 'ok');
    } catch (e) {
      toast(errText(e, lang), 'error');
    }
  };

  if (!st) return <Loading />;

  return (
    <div className="ad-it">
      <div className="ad-it-grid">
        {/* ① Idle-phone Live Microphone Broadcaster */}
        <section className="card ad-it-card">
          <div className="ad-it-head">
            <div>
              <h2>{lang === 'zh' ? '现场收音同传（闲置手机端）' : 'Venue Mic Broadcaster'}</h2>
              <p className="ad-lead" style={{ margin: '4px 0 0' }}>
                {lang === 'zh'
                  ? '在现场闲置手机上打开此页面，点击开始收音后会自动将 16kHz 音频流实时发往云端同传，并逐行同步到所有观众的 /interpret 页面。'
                  : 'Open this tab on the dedicated venue phone and start capture to stream 16kHz audio to cloud interpretation.'}
              </p>
            </div>
            <span className="ad-it-badge mono" data-live={capturing || st.live || undefined}>
              <i />{capturing ? (lang === 'zh' ? '本机收音中' : 'CAPTURING') : st.live ? (lang === 'zh' ? '其他设备收音中' : 'LIVE REMOTE') : (lang === 'zh' ? '待机' : 'IDLE')}
            </span>
          </div>

          <div className="ad-it-ctl">
            {!capturing ? (
              <button type="button" className="btn btn-primary btn-lg" onClick={startCapture} disabled={!st.hasApiKey}>
                <Icon name="mic" size={18} />
                {lang === 'zh' ? '开始收音并同传' : 'Start Live Capture'}
              </button>
            ) : (
              <button type="button" className="btn btn-danger btn-lg" onClick={stopCapture}>
                {lang === 'zh' ? '停止收音' : 'Stop Capture'}
              </button>
            )}
            <a className="btn" href="/interpret" target="_blank" rel="noreferrer">
              <Icon name="captions" size={16} />
              {lang === 'zh' ? '打开观众字幕页' : 'Open Viewer Page'}
              <Icon name="external" size={14} />
            </a>
          </div>

          {!st.hasApiKey && (
            <p className="notice notice-warm" style={{ marginTop: 12 }}>
              {lang === 'zh' ? '请先在右侧配置阿里云百炼 DashScope API Key 后再开启收音。' : 'Configure your DashScope API key first.'}
            </p>
          )}
          {(micErr || st.lastError) && (
            <p className="notice notice-danger" style={{ marginTop: 12 }}>
              {micErr || st.lastError}
            </p>
          )}

          {/* Live Microphone Level Meter */}
          <div className="ad-it-meter-wrap">
            <div className="ad-it-meter-top mono">
              <span>{lang === 'zh' ? '麦克风音量' : 'MIC LEVEL'}</span>
              <span>{wakeLocked ? (lang === 'zh' ? '屏幕常亮已锁定' : 'WAKE LOCK ON') : `${level}%`}</span>
            </div>
            <div className="ad-it-meter">
              <div className="ad-it-meter-fill" style={{ width: `${level}%` }} />
            </div>
          </div>

          <ul className="ad-it-tips">
            <li>{lang === 'zh' ? '建议将闲置手机插上充电宝，在系统设置里开启「永不息屏」' : 'Keep the phone plugged in and disable auto-lock in OS settings.'}</li>
            <li>{lang === 'zh' ? '手机尽量放在讲台或音箱附近（或外接无线领夹麦），识别准确率最高' : 'Place near the speaker/PA or attach a wireless lavalier mic for best accuracy.'}</li>
            <li>{lang === 'zh' ? '开启飞行模式并仅连接 Wi-Fi，避免中途来电打断麦克风收音' : 'Use airplane mode + Wi-Fi only so incoming calls never interrupt capture.'}</li>
          </ul>
        </section>

        {/* ② Cloud API Key & Language Direction Config */}
        <section className="card ad-it-card">
          <h2>{lang === 'zh' ? '云端同传配置（阿里云百炼 DashScope）' : 'Cloud API Configuration'}</h2>
          <p className="ad-lead" style={{ margin: '4px 0 14px' }}>
            {lang === 'zh'
              ? '默认对接 qwen3.8-livetranslate-flash-realtime 实时同传模型，同时输出中文原文与英文译文。Key 仅保存在服务端，绝不会下发到选手浏览器。'
              : 'Uses Alibaba Cloud DashScope qwen3.8-livetranslate-flash-realtime with both source and translated text. Key stays strictly on the server.'}
          </p>

          <form onSubmit={saveConfig} className="ad-it-form">
            <div className="field">
              <label htmlFor="it-key">
                DashScope API Key
                <span className="hint">{st.hasApiKey ? (lang === 'zh' ? `已配置：${st.maskedKey}` : `Saved: ${st.maskedKey}`) : (lang === 'zh' ? '未配置' : 'Not set')}</span>
              </label>
              <input
                id="it-key"
                type="password"
                className="input mono"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={st.hasApiKey ? (lang === 'zh' ? '留空保持原 Key，或粘贴新 sk-... 覆盖' : 'Leave empty to keep existing key') : 'sk-...'}
                autoComplete="off"
              />
            </div>

            <div className="field">
              <label htmlFor="it-base">
                DashScope Base URL
                <span className="hint mono">{lang === 'zh' ? '自动转换为 /api-ws/v1/realtime' : 'Auto-mapped to /api-ws/v1/realtime'}</span>
              </label>
              <input
                id="it-base"
                type="url"
                className="input mono"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://llm-h1lxvxlrxszee6w0.cn-beijing.maas.aliyuncs.com/api/v1"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="it-model">{lang === 'zh' ? '同传模型' : 'Model'}</label>
              <input
                id="it-model"
                className="input mono"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="qwen3.8-livetranslate-flash-realtime"
                required
              />
            </div>

            <div className="ad-it-row2">
              <div className="field">
                <label htmlFor="it-src">{lang === 'zh' ? '演讲源语言' : 'Source language'}</label>
                <select id="it-src" className="input" value={sourceLang} onChange={(e) => setSourceLang(e.target.value)}>
                  <option value="zh">{lang === 'zh' ? '中文 (zh) · 推荐' : 'Chinese (zh)'}</option>
                  <option value="auto">{lang === 'zh' ? '自动识别 (auto)' : 'Auto detect'}</option>
                  <option value="en">English (en)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="it-tgt">{lang === 'zh' ? '目标翻译语言' : 'Target language'}</label>
                <select id="it-tgt" className="input" value={targetLang} onChange={(e) => setTargetLang(e.target.value)}>
                  <option value="en">English (en)</option>
                  <option value="zh">{lang === 'zh' ? '中文 (zh)' : 'Chinese (zh)'}</option>
                </select>
              </div>
            </div>

            <div className="ad-row">
              <button className="btn btn-primary" disabled={saving}>{lang === 'zh' ? '保存配置' : 'Save config'}</button>
              {st.hasApiKey && (
                <button type="button" className="btn btn-ghost btn-danger" onClick={clearKey} disabled={saving || capturing}>
                  {lang === 'zh' ? '清除 Key' : 'Clear key'}
                </button>
              )}
            </div>
          </form>
        </section>
      </div>

      {/* ③ Custom Glossary & Phonetic Replacement Rules */}
      <section className="card ad-it-card" style={{ marginTop: 16 }}>
        <div className="ad-it-head">
          <div>
            <h2>{lang === 'zh' ? '专有词库与误识别纠偏（实时热更新）' : 'Custom Glossary & Term Corrections'}</h2>
            <p className="ad-lead" style={{ margin: '4px 0 0' }}>
              {lang === 'zh'
                ? '左栏直传阿里云同传模型词库（corpus.phrases）提升专有名词翻译准确度；右栏在服务端实时修正中英文同音误识别（如 trade → TRAE），保存后即使正在收音也会立刻生效。'
                : 'Left column configures cloud translation corpus.phrases; right column applies instant server-side term corrections to both source and translation.'}
            </p>
          </div>
        </div>

        <form onSubmit={saveGlossary}>
          <div className="ad-it-glossary-grid">
            <div className="field">
              <label htmlFor="it-glossary">
                {lang === 'zh' ? '云端专有词库（每行一条：原文 => 译文）' : 'Cloud Glossary (source => target)'}
              </label>
              <textarea
                id="it-glossary"
                className="input mono ad-it-textarea"
                value={glossary}
                onChange={(e) => { glossaryDirtyRef.current = true; setGlossary(e.target.value); }}
                placeholder={'TRAE => TRAE\n南通大学 => Nantong University\nDeepLearner => DeepLearner Club'}
              />
            </div>

            <div className="field">
              <label htmlFor="it-replacements">
                {lang === 'zh' ? '同音误识别实时纠偏（每行一条：错词 => 正确词）' : 'Phonetic Corrections (wrong => right)'}
              </label>
              <textarea
                id="it-replacements"
                className="input mono ad-it-textarea"
                value={replacements}
                onChange={(e) => { glossaryDirtyRef.current = true; setReplacements(e.target.value); }}
                placeholder={'trade => TRAE\ntray => TRAE\ntrey => TRAE'}
              />
            </div>
          </div>

          <div className="ad-row" style={{ marginTop: 12 }}>
            <button className="btn btn-primary" disabled={savingGlossary}>
              {lang === 'zh' ? '保存词库（立即生效）' : 'Save Glossary'}
            </button>
            <span className="hint" style={{ fontSize: 12.5 }}>
              {lang === 'zh' ? '英文纠偏自动忽略大小写且按整词边界匹配（不会误伤 trademark 等词）' : 'English corrections are case-insensitive and word-boundary safe.'}
            </span>
          </div>
        </form>
      </section>

      {/* ④ Live Preview + Manual Test/Announcement Push */}
      <section className="card ad-it-card" style={{ marginTop: 16 }}>
        <div className="ad-it-head">
          <div>
            <h2>{lang === 'zh' ? `字幕预览与测试推送（共 ${st.lineCount} 句）` : `Live Preview & Test Push (${st.lineCount})`}</h2>
            <p className="ad-lead" style={{ margin: '4px 0 0' }}>
              {lang === 'zh' ? '配置 Key 前可以先手动推一条双语测试字幕，检查观众端 /interpret 实时滚屏效果；活动开始前一键清空即可。' : 'Push a manual bilingual line to test /interpret or broadcast announcements.'}
            </p>
          </div>
          <button type="button" className="btn btn-sm btn-danger" onClick={clearLines} disabled={st.lineCount === 0 && !st.draft}>
            {lang === 'zh' ? '清空全部字幕' : 'Clear all'}
          </button>
        </div>

        <form onSubmit={sendManual} className="ad-it-manual">
          <input
            className="input"
            value={mSource}
            onChange={(e) => setMSource(e.target.value)}
            placeholder={lang === 'zh' ? '中文原文（例：欢迎大家来到南通大学 TRAE 黑客松现场！）' : 'Chinese original'}
          />
          <input
            className="input"
            value={mTrans}
            onChange={(e) => setMTrans(e.target.value)}
            placeholder={lang === 'zh' ? 'English translation (e.g. Welcome to TRAE on Campus at Nantong University!)' : 'English translation'}
          />
          <button className="btn btn-white" disabled={sendingManual || (!mSource.trim() && !mTrans.trim())}>
            {lang === 'zh' ? '推送一条' : 'Push line'}
          </button>
        </form>

        {(st.recentLines.length > 0 || st.draft) && (
          <div className="ad-it-preview">
            {st.recentLines.map((ln) => (
              <div className="ad-it-line" key={ln.id}>
                <span className="mono">{fmtTime(ln.createdAt)}</span>
                <div>
                  {ln.translation && <strong>{ln.translation}</strong>}
                  {ln.source && <p>{ln.source}</p>}
                </div>
              </div>
            ))}
            {st.draft && (
              <div className="ad-it-line ad-it-line-draft">
                <span className="mono">{fmtTime(st.draft.createdAt)}</span>
                <div>
                  <strong>{st.draft.translation || '…'}</strong>
                  {st.draft.source && <p>{st.draft.source}</p>}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
