export const SCHEMA = `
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
