// Minimal better-sqlite3 API on top of sql.js, enough for store.js:
// prepare().get/all/run with positional or @named params, transaction(), exec().
function bindArgs(args) {
  if (args.length === 1 && args[0] && typeof args[0] === 'object' && !Array.isArray(args[0])) {
    const o = {};
    for (const [k, v] of Object.entries(args[0])) o[`@${k}`] = v === undefined ? null : v;
    return o;
  }
  return args.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
}

export function wrap(sqlDb, onWrite) {
  let depth = 0;
  const db = {
    raw: sqlDb,
    exec(sql) { sqlDb.exec(sql); return db; },
    pragma() {},
    prepare(sql) {
      const isNamed = /@\w/.test(sql);
      const run = (args, mode) => {
        const stmt = sqlDb.prepare(sql);
        try {
          const params = bindArgs(args);
          if (isNamed || (Array.isArray(params) ? params.length : true)) stmt.bind(params);
          if (mode === 'run') {
            stmt.step();
            const changes = sqlDb.getRowsModified();
            if (depth === 0) onWrite();
            return { changes };
          }
          const rows = [];
          while (stmt.step()) {
            rows.push(stmt.getAsObject());
            if (mode === 'get') break;
          }
          return mode === 'get' ? rows[0] : rows;
        } finally {
          stmt.free();
        }
      };
      return {
        get: (...a) => run(a, 'get'),
        all: (...a) => run(a, 'all'),
        run: (...a) => run(a, 'run'),
      };
    },
    transaction(fn) {
      return (...args) => {
        const outer = depth === 0;
        if (outer) sqlDb.exec('BEGIN');
        depth++;
        try {
          const r = fn(...args);
          depth--;
          if (outer) { sqlDb.exec('COMMIT'); onWrite(); }
          return r;
        } catch (e) {
          depth--;
          if (outer) sqlDb.exec('ROLLBACK');
          throw e;
        }
      };
    },
  };
  return db;
}
