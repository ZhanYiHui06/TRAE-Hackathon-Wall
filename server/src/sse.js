/**
 * In-process Server-Sent Events broadcaster.
 * `participants` / `teams` are throttled (leading + trailing) so bursts collapse.
 */
export function createBroadcaster({ throttleMs = 500, pingMs = 25_000, onEmit = () => {} } = {}) {
  /** @type {Set<import('node:http').ServerResponse>} */
  const clients = new Set();
  const THROTTLED = new Set(['participants', 'teams']);
  /** @type {Map<string, { last: number, timer: NodeJS.Timeout | null }>} */
  const throttle = new Map();

  const write = (res, chunk) => {
    try { res.write(chunk); } catch { clients.delete(res); }
  };
  const sendNow = (event, data) => {
    const chunk = `event: ${event}\ndata: ${JSON.stringify(data ?? {})}\n\n`;
    for (const res of clients) write(res, chunk);
  };

  const ping = setInterval(() => {
    for (const res of clients) write(res, ': ping\n\n');
  }, pingMs);
  ping.unref();

  return {
    get size() { return clients.size; },

    /** @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res */
    attach(req, res) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write('retry: 3000\n\n');
      res.write(`event: hello\ndata: ${JSON.stringify({ serverTime: Date.now() })}\n\n`);
      clients.add(res);
      const cleanup = () => clients.delete(res);
      req.on('close', cleanup);
      res.on('close', cleanup);
      res.on('error', cleanup);
    },

    /** @param {string} event @param {any} [data] */
    emit(event, data = {}) {
      onEmit();
      if (!THROTTLED.has(event)) return sendNow(event, data);
      const now = Date.now();
      let st = throttle.get(event);
      if (!st) { st = { last: 0, timer: null }; throttle.set(event, st); }
      if (st.timer) return; // trailing send already scheduled
      const wait = st.last + throttleMs - now;
      if (wait <= 0) {
        st.last = now;
        sendNow(event, data);
      } else {
        st.timer = setTimeout(() => {
          st.timer = null;
          st.last = Date.now();
          onEmit();
          sendNow(event, data);
        }, wait);
        st.timer.unref();
      }
    },

    close() {
      clearInterval(ping);
      for (const st of throttle.values()) if (st.timer) clearTimeout(st.timer);
      for (const res of clients) { try { res.end(); } catch {} }
      clients.clear();
    },
  };
}
