// Browser stand-ins for the few node:fs / node:path calls store.js makes.
// Covers live in the DB as data URLs in the demo, so file I/O is a no-op.
export const fs = {
  rm() {},
  rmSync() {},
  writeFileSync() {},
  readdirSync() { return []; },
};
export const path = {
  join: (...parts) => parts.join('/').replace(/\/+/g, '/'),
  basename: (p) => String(p).split('/').pop(),
};
