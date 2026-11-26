import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { newId } from './util.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS participants (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  major TEXT NOT NULL DEFAULT '',
  class_name TEXT NOT NULL,
  skills TEXT NOT NULL DEFAULT '[]',
  team_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_participants_name_class ON participants(name, class_name);
CREATE INDEX IF NOT EXISTS ix_participants_team ON participants(team_id);

CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  captain_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  kw_scene TEXT, kw_action TEXT, kw_twist TEXT,
  drawn_at INTEGER
);

CREATE TABLE IF NOT EXISTS invites (
  id TEXT PRIMARY KEY,
  team_id TEXT NOT NULL,
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_invites_to ON invites(to_id, status);
CREATE INDEX IF NOT EXISTS ix_invites_team ON invites(team_id, status);

CREATE TABLE IF NOT EXISTS keywords (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL CHECK (category IN ('scene','action','twist')),
  zh TEXT NOT NULL,
  en TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS submissions (
  team_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  demo_url TEXT NOT NULL DEFAULT '',
  cover_url TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS criteria (
  id TEXT PRIMARY KEY,
  name_zh TEXT NOT NULL,
  name_en TEXT NOT NULL DEFAULT '',
  desc_zh TEXT NOT NULL DEFAULT '',
  desc_en TEXT NOT NULL DEFAULT '',
  weight INTEGER NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS judges (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  revoked INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS scores (
  judge_id TEXT NOT NULL,
  team_id TEXT NOT NULL,
  criterion_id TEXT NOT NULL,
  score REAL NOT NULL,
  PRIMARY KEY (judge_id, team_id, criterion_id)
);
CREATE INDEX IF NOT EXISTS ix_scores_team ON scores(team_id);

CREATE TABLE IF NOT EXISTS judge_comments (
  judge_id TEXT NOT NULL,
  team_id TEXT NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (judge_id, team_id)
);

CREATE TABLE IF NOT EXISTS screening_scores (
  judge_id TEXT NOT NULL,
  team_id TEXT NOT NULL,
  score INTEGER NOT NULL CHECK (score BETWEEN 1 AND 5),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (judge_id, team_id)
);
CREATE INDEX IF NOT EXISTS ix_screening_scores_team ON screening_scores(team_id);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS interpret_lines (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT '',
  translation TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_interpret_created ON interpret_lines(created_at);
`;

export const DEFAULT_CRITERIA = [
  { nameZh: '关键词契合与创意', nameEn: 'Keyword Fit & Creativity', descZh: '', descEn: '', weight: 30 },
  { nameZh: '完成度与可用性', nameEn: 'Completeness & Usability', descZh: '', descEn: '', weight: 30 },
  { nameZh: '产品价值与体验', nameEn: 'Product Value & Experience', descZh: '', descEn: '', weight: 25 },
  { nameZh: '路演表现', nameEn: 'Pitch', descZh: '', descEn: '', weight: 15 },
];

/** @param {string} dataDir */
export function openDb(dataDir) {
  fs.mkdirSync(path.join(dataDir, 'uploads'), { recursive: true });
  const db = new Database(path.join(dataDir, 'hackathon.db'));
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('busy_timeout = 5000');
  db.exec(SCHEMA);
  return db;
}

function readJson(file, log) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (/** @type {any} */ (err).code === 'ENOENT') log.warn(`seed file not found: ${file}`);
    else log.warn({ err }, `seed file unreadable: ${file}`);
    return null;
  }
}

/**
 * Seed keywords/criteria if their tables are empty.
 * @param {import('better-sqlite3').Database} db @param {string} seedDir @param {any} log
 */
export function seed(db, seedDir, log) {
  const now = Date.now();
  if (db.prepare('SELECT COUNT(*) c FROM keywords').get().c === 0) {
    const data = readJson(path.join(seedDir, 'keywords.json'), log);
    if (data) {
      const ins = db.prepare('INSERT INTO keywords (id, category, zh, en, active, sort, created_at) VALUES (?,?,?,?,1,?,?)');
      let n = 0;
      db.transaction(() => {
        for (const cat of ['scene', 'action', 'twist']) {
          for (const [i, k] of (Array.isArray(data[cat]) ? data[cat] : []).entries()) {
            const zh = String(k?.zh ?? '').trim();
            if (!zh) continue;
            ins.run(newId(), cat, zh, String(k?.en ?? '').trim(), i, now);
            n++;
          }
        }
      })();
      log.info(`seeded ${n} keywords`);
    }
  }
  if (db.prepare('SELECT COUNT(*) c FROM criteria').get().c === 0) {
    let list = readJson(path.join(seedDir, 'criteria.json'), log);
    if (!Array.isArray(list) || list.length === 0) {
      log.warn('using default criteria');
      list = DEFAULT_CRITERIA;
    }
    const ins = db.prepare('INSERT INTO criteria (id, name_zh, name_en, desc_zh, desc_en, weight, sort) VALUES (?,?,?,?,?,?,?)');
    db.transaction(() => {
      list.forEach((c, i) => ins.run(newId(), String(c.nameZh ?? ''), String(c.nameEn ?? ''), String(c.descZh ?? ''), String(c.descEn ?? ''), Math.round(Number(c.weight) || 0), i));
    })();
    const sum = list.reduce((s, c) => s + (Number(c.weight) || 0), 0);
    if (sum !== 100) log.warn(`seeded criteria weights sum to ${sum}, expected 100`);
  }
}
