// Shared fictional dataset loader. Works with better-sqlite3 (server/scripts/seed-mock.mjs)
// and with the sql.js adapter the in-browser demo uses (web/src/demo/sqlite.js).
import {
  makePeople, PROJECTS, EXTRA_TEAMS, JUDGES, DEMO_JUDGE_TOKEN, JUDGE_COMMENTS, INTERPRET_LINES, coverSvg,
} from './seed-data.js';

export { DEMO_JUDGE_TOKEN };
const CATEGORIES = ['scene', 'action', 'twist'];
const EVENT_DAY = Date.UTC(2026, 10, 28, 1, 0, 0); // 2026-11-28 09:00 Asia/Shanghai

/**
 * Fill an empty database (schema already created) with the fictional event.
 * @param {any} db better-sqlite3-compatible handle
 * @param {{ keywords: Record<string, {zh: string, en: string}[]>, criteria: any[], newId: () => string }} deps
 */
export function seedMock(db, { keywords, criteria, newId }) {
  const T = (min) => EVENT_DAY + min * 60_000;
  const kwIds = {};
  const insKw = db.prepare('INSERT INTO keywords (id, category, zh, en, active, sort, created_at) VALUES (?,?,?,?,1,?,?)');
  for (const cat of CATEGORIES) {
    kwIds[cat] = keywords[cat].map((k, i) => { const id = newId(); insKw.run(id, cat, k.zh, k.en, i, T(0)); return id; });
  }
  const critIds = criteria.map((c, i) => {
    const id = newId();
    db.prepare('INSERT INTO criteria (id, name_zh, name_en, desc_zh, desc_en, weight, sort) VALUES (?,?,?,?,?,?,?)')
      .run(id, c.nameZh, c.nameEn, c.descZh, c.descEn, c.weight, i);
    return id;
  });

  const people = makePeople().map((p, i) => {
    const row = { id: newId(), token: `p_demo_${newId()}${newId()}`, ...p, created_at: T(5 + i) };
    db.prepare('INSERT INTO participants (id, token, name, major, class_name, skills, team_id, created_at) VALUES (?,?,?,?,?,?,NULL,?)')
      .run(row.id, row.token, row.name, row.major, row.className, JSON.stringify(row.skills), row.created_at);
    return row;
  });

  const insTeam = db.prepare('INSERT INTO teams (id, name, captain_id, created_at, kw_scene, kw_action, kw_twist, drawn_at) VALUES (?,?,?,?,?,?,?,?)');
  const setTeam = db.prepare('UPDATE participants SET team_id = ? WHERE id = ?');
  const teams = [];
  let pi = 0;
  PROJECTS.forEach(([name, [s, a, w], title, desc], i) => {
    const id = newId();
    const [c, m] = [people[pi++], people[pi++]];
    insTeam.run(id, name, c.id, T(60 + i), kwIds.scene[s], kwIds.action[a], kwIds.twist[w], T(120 + i * 2));
    setTeam.run(id, c.id); setTeam.run(id, m.id);
    db.prepare('INSERT INTO submissions (team_id, title, description, demo_url, cover_url, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
      .run(id, title, desc, '', coverSvg(title, i), T(480 + i * 3), T(480 + i * 3));
    teams.push(id);
  });
  EXTRA_TEAMS.forEach((name, i) => {
    const id = newId();
    const c = people[pi++];
    const solo = i === EXTRA_TEAMS.length - 1;
    const drawn = i < 2;
    insTeam.run(id, name, c.id, T(90 + i), drawn ? kwIds.scene[(i + 3) % 8] : null, drawn ? kwIds.action[(i + 6) % 8] : null, drawn ? kwIds.twist[(i + 1) % 8] : null, drawn ? T(200 + i) : null);
    setTeam.run(id, c.id);
    if (!solo) setTeam.run(id, people[pi++].id);
  });
  // the rest stay free agents so visitors have someone to invite

  const judgeIds = JUDGES.map((name, i) => {
    const id = newId();
    db.prepare('INSERT INTO judges (id, name, token, revoked, created_at) VALUES (?,?,?,0,?)')
      .run(id, name, i === 0 ? DEMO_JUDGE_TOKEN : `j_demo_${newId()}${newId()}`, T(30));
    return id;
  });
  // Judge A leaves a few projects unscored so the judging page has work to do.
  const insScore = db.prepare('INSERT INTO scores (judge_id, team_id, criterion_id, score) VALUES (?,?,?,?)');
  let seedN = 7;
  const rnd = () => { seedN = (seedN * 9301 + 49297) % 233280; return seedN / 233280; };
  teams.forEach((tid, ti) => {
    const base = 6 + ((ti * 7) % 9) * 0.4;
    judgeIds.forEach((jid, ji) => {
      if (ji === 0 && ti >= 12) return;
      critIds.forEach((cid) => insScore.run(jid, tid, cid, Math.min(10, Math.round((base + rnd() * 2.4 - 0.6) * 2) / 2)));
      if ((ti + ji) % 3 === 0) {
        db.prepare('INSERT INTO judge_comments (judge_id, team_id, comment, updated_at) VALUES (?,?,?,?)')
          .run(jid, tid, JUDGE_COMMENTS[(ti + ji) % JUDGE_COMMENTS.length], T(600));
      }
    });
  });

  INTERPRET_LINES.forEach(([source, translation], i) => {
    db.prepare('INSERT INTO interpret_lines (id, source, translation, created_at) VALUES (?,?,?,?)').run(newId(), source, translation, T(i * 4));
  });

  const settings = { checkinOpen: true, teamingOpen: true, drawOpen: true, submissionOpen: true, showcaseOpen: true, screenMode: 'showcase' };
  db.prepare("INSERT INTO settings (key, value) VALUES ('settings', ?)").run(JSON.stringify(settings));
}
