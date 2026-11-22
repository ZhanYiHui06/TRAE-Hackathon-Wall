import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { loadConfig } from '../src/config.js';
import { buildApp } from '../src/app.js';

export const ADMIN_PASSWORD = 'test-pass';

/** Start an app on a random port with a temp DATA_DIR and a deterministic seed dir. */
export async function startServer({ keywords } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-test-'));
  const seedDir = path.join(tmp, 'seed');
  fs.mkdirSync(seedDir);
  const kw = keywords ?? {
    scene: [{ zh: '食堂', en: 'Canteen' }, { zh: '图书馆', en: 'Library' }, { zh: '宿舍', en: 'Dorm' }],
    action: [{ zh: '排队', en: 'Queue' }, { zh: '寻找', en: 'Search' }],
    twist: [{ zh: '没有屏幕', en: 'No screen' }, { zh: '只用语音', en: 'Voice only' }],
  };
  fs.writeFileSync(path.join(seedDir, 'keywords.json'), JSON.stringify(kw));
  // no criteria.json → exercises the default fallback
  const config = loadConfig({ ADMIN_PASSWORD, PUBLIC_BASE_URL: 'https://example.test/' }, {
    dataDir: path.join(tmp, 'data'), seedDir, logger: false,
  });
  const app = await buildApp(config);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const base = `http://127.0.0.1:${app.server.address().port}`;

  /** @returns {Promise<{ status: number, body: any, headers: Headers }>} */
  async function api(method, url, { token, body, form } = {}) {
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    let payload;
    if (form) payload = form;
    else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(base + url, { method, headers, body: payload });
    const text = await res.text();
    let parsed = text;
    try { parsed = JSON.parse(text); } catch {}
    return { status: res.status, body: parsed, headers: res.headers };
  }

  let n = 0;
  const checkin = async (name = `选手${++n}`, className = '计科2201') => {
    const r = await api('POST', '/api/checkin', { body: { name, major: '计算机', className, skills: ['前端', '设计'] } });
    if (r.status !== 200) throw new Error(`checkin failed ${JSON.stringify(r.body)}`);
    return { token: r.body.token, id: r.body.participant.id, name };
  };
  const adminToken = async () => (await api('POST', '/api/admin/login', { body: { password: ADMIN_PASSWORD } })).body.token;
  const setSettings = async (patch) => api('PATCH', '/api/admin/settings', { token: await adminToken(), body: patch });

  return {
    app, base, api, checkin, adminToken, setSettings, config,
    async close() { await app.close(); fs.rmSync(tmp, { recursive: true, force: true }); },
  };
}

/** Build a valid tiny PNG (w×h, solid colour). */
export function makePng(w = 2, h = 2) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set([255, 80, 0], y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Read SSE events from a stream until `count` named events (excluding hello) arrive or timeout. */
export async function collectEvents(base, names, timeoutMs = 3000) {
  const ac = new AbortController();
  const res = await fetch(`${base}/api/events`, { signal: ac.signal });
  const events = [];
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const ready = (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, idx); buf = buf.slice(idx + 2);
          const ev = /^event: (.+)$/m.exec(block)?.[1];
          const data = /^data: (.+)$/m.exec(block)?.[1];
          if (ev) events.push({ event: ev, data: data ? JSON.parse(data) : null });
        }
        if (names.every((n) => events.some((e) => e.event === n))) break;
      }
    } catch {}
  })();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  return {
    headers: res.headers,
    async done() { await ready; clearTimeout(timer); ac.abort(); return events; },
  };
}
