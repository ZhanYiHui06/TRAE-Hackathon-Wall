#!/usr/bin/env node
// Fill an EMPTY data dir with the fictional demo event (same dataset as the static demo).
//   npm run seed:mock            # uses DATA_DIR or ./data
// Refuses to touch a database that already has participants.
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { openDb } from '../src/db.js';
import { newId } from '../src/util.js';
import { seedMock } from '../../mock/seed.js';

const cfg = loadConfig();
const db = openDb(cfg.dataDir);
const n = db.prepare('SELECT COUNT(*) c FROM participants').get().c + db.prepare('SELECT COUNT(*) c FROM keywords').get().c;
if (n > 0) {
  console.error(`${path.join(cfg.dataDir, 'hackathon.db')} is not empty; delete the data dir first if you want the mock event.`);
  process.exit(1);
}
const read = (f) => JSON.parse(fs.readFileSync(path.join(cfg.seedDir, f), 'utf8'));
db.transaction(() => seedMock(db, { keywords: read('keywords.json'), criteria: read('criteria.json'), newId }))();
db.close();
console.log(`mock event written to ${cfg.dataDir}`);
