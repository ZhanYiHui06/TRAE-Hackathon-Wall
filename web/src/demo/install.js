// Route the app's /api traffic to the in-browser demo backend instead of the network.
import { bus, handle, whenReady } from './server.js';

const realFetch = window.fetch.bind(window);

window.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const u = new URL(url, window.location.origin);
  if (u.origin !== window.location.origin || !u.pathname.startsWith('/api/')) return realFetch(input, init);
  const method = (init.method || (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase();
  const headers = new Headers(init.headers || {});
  let body;
  if (typeof init.body === 'string' && init.body) {
    try { body = JSON.parse(init.body); } catch { body = {}; }
  }
  const form = init.body instanceof FormData ? init.body : undefined;
  return handle(method, u.pathname + u.search, { authorization: headers.get('Authorization') || '', body, form });
};

/** Fake EventSource for /api/events backed by the in-page bus. */
class DemoEventSource extends EventTarget {
  constructor(url) {
    super();
    this.url = url;
    this.readyState = 0;
    this.onopen = null;
    this.onerror = null;
    this.onmessage = null;
    whenReady().then(() => {
      if (this.readyState === 2) return;
      this.readyState = 1;
      this.onopen?.(new Event('open'));
      this.off = bus.on((event, data) => {
        if (this.readyState !== 1) return;
        this.dispatchEvent(new MessageEvent(event, { data: JSON.stringify(data ?? {}) }));
      });
      this.dispatchEvent(new MessageEvent('hello', { data: JSON.stringify({ serverTime: Date.now() }) }));
    });
  }
  close() { this.readyState = 2; this.off?.(); }
}
DemoEventSource.CONNECTING = 0; DemoEventSource.OPEN = 1; DemoEventSource.CLOSED = 2;
window.EventSource = DemoEventSource;

/** Stand-in for the XHR upload helper: same result, progress jumps to done. */
export async function demoUpload(path, form, authorization, onProgress) {
  onProgress?.(0.3);
  const res = await handle('POST', path, { authorization, form });
  onProgress?.(1);
  const j = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, json: j };
}
