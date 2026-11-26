import fs from 'node:fs';
import path from 'node:path';
import { fail, newId, newToken, round1, round2 } from './util.js';

export const CATEGORIES = /** @type {const} */ (['scene', 'action', 'twist']);
export const TEAM_MAX = 2;
export const DEFAULT_SETTINGS = Object.freeze({
  checkinOpen: true, teamingOpen: true, drawOpen: false, submissionOpen: false, showcaseOpen: false,
  judgeStage: 'screening',
});

/**
 * All persistence + domain rules. Every multi-step mutation runs in a transaction.
 * @param {import('better-sqlite3').Database} db
 * @param {{ uploadsDir: string, publicBaseUrl: string }} opts
 */
export function createStore(db, { uploadsDir, publicBaseUrl }) {
  const tx = (fn) => db.transaction(fn);
  const st = {
    pById: db.prepare('SELECT * FROM participants WHERE id = ?'),
    pByToken: db.prepare('SELECT * FROM participants WHERE token = ?'),
    pByNameClass: db.prepare('SELECT * FROM participants WHERE name = ? AND class_name = ?'),
    members: db.prepare('SELECT * FROM participants WHERE team_id = ? ORDER BY created_at, id'),
    tById: db.prepare('SELECT * FROM teams WHERE id = ?'),
    subByTeam: db.prepare('SELECT * FROM submissions WHERE team_id = ?'),
    kwAll: db.prepare('SELECT * FROM keywords ORDER BY category, sort, created_at, id'),
    kwById: db.prepare('SELECT * FROM keywords WHERE id = ?'),
    criteria: db.prepare('SELECT * FROM criteria ORDER BY sort, id'),
    setTeam: db.prepare('UPDATE participants SET team_id = ? WHERE id = ?'),
    inviteById: db.prepare(`SELECT i.*, COALESCE(t.name,'') AS team_name, COALESCE(f.name,'') AS from_name, COALESCE(o.name,'') AS to_name
      FROM invites i LEFT JOIN teams t ON t.id = i.team_id LEFT JOIN participants f ON f.id = i.from_id LEFT JOIN participants o ON o.id = i.to_id
      WHERE i.id = ?`),
  };

  // ---------------------------------------------------------------- settings
  /** @type {typeof DEFAULT_SETTINGS} */
  let settings = { ...DEFAULT_SETTINGS };
  const row = db.prepare("SELECT value FROM settings WHERE key = 'settings'").get();
  if (row) { try { settings = { ...DEFAULT_SETTINGS, ...JSON.parse(row.value) }; } catch {} }
  const saveSettings = () => db.prepare("INSERT INTO settings (key, value) VALUES ('settings', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(settings));

  // ---------------------------------------------------------------- views
  const kwView = (k) => (k ? { id: k.id, category: k.category, zh: k.zh, en: k.en, active: !!k.active } : null);
  const kwMap = () => new Map(st.kwAll.all().map((k) => [k.id, k]));
  const drawResult = (t, km) => (t.drawn_at
    ? { scene: kwView(km.get(t.kw_scene)), action: kwView(km.get(t.kw_action)), twist: kwView(km.get(t.kw_twist)), drawnAt: t.drawn_at }
    : null);
  const orderMembers = (t, ms) => [...ms].sort((a, b) => (a.id === t.captain_id ? -1 : b.id === t.captain_id ? 1 : a.created_at - b.created_at));
  const teamView = (t, ms, km, hasSub) => ({
    id: t.id, name: t.name, captainId: t.captain_id,
    members: orderMembers(t, ms).map((m) => ({ id: m.id, name: m.name, isCaptain: m.id === t.captain_id })),
    keywords: drawResult(t, km), hasSubmission: !!hasSub, createdAt: t.created_at,
  });
  const subView = (s) => (s ? { teamId: s.team_id, title: s.title, description: s.description, demoUrl: s.demo_url, coverUrl: s.cover_url, updatedAt: s.updated_at } : null);
  const participantView = (p, teamName = null) => ({
    id: p.id, name: p.name, major: p.major, className: p.class_name, skills: JSON.parse(p.skills || '[]'),
    teamId: p.team_id ?? null, teamName: p.team_id ? teamName : null, createdAt: p.created_at,
  });
  const inviteView = (i) => ({
    id: i.id, teamId: i.team_id, teamName: i.team_name, fromId: i.from_id, fromName: i.from_name,
    toId: i.to_id, toName: i.to_name, status: i.status, createdAt: i.created_at,
  });
  const criterionView = (c) => ({ id: c.id, nameZh: c.name_zh, nameEn: c.name_en, descZh: c.desc_zh, descEn: c.desc_en, weight: c.weight });

  /** Load every team with members; returns rows usable by several views. */
  function loadTeams() {
    const teams = db.prepare('SELECT * FROM teams ORDER BY created_at, id').all();
    const byTeam = new Map();
    for (const p of db.prepare('SELECT * FROM participants WHERE team_id IS NOT NULL ORDER BY created_at, id').all()) {
      if (!byTeam.has(p.team_id)) byTeam.set(p.team_id, []);
      byTeam.get(p.team_id).push(p);
    }
    const subs = new Map(db.prepare('SELECT * FROM submissions').all().map((s) => [s.team_id, s]));
    return { teams, byTeam, subs, km: kwMap() };
  }
  const memberNames = (t, ms) => orderMembers(t, ms || []).map((m) => m.name);

  function getTeamView(teamId) {
    const t = st.tById.get(teamId);
    if (!t) return null;
    return teamView(t, st.members.all(teamId), kwMap(), !!st.subByTeam.get(teamId));
  }

  const counts = () => db.prepare(`SELECT
      (SELECT COUNT(*) FROM participants) AS participants,
      (SELECT COUNT(*) FROM teams) AS teams,
      (SELECT COUNT(*) FROM teams WHERE drawn_at IS NOT NULL) AS drawn,
      (SELECT COUNT(*) FROM submissions) AS submitted`).get();

  // ---------------------------------------------------------------- helpers
  function coverPath(url) {
    if (!url || !url.startsWith('/uploads/')) return null;
    return path.join(uploadsDir, path.basename(url));
  }
  function unlinkCover(url) {
    const p = coverPath(url);
    if (p) fs.rm(p, { force: true }, () => {});
  }
  const cancelInvitesFromTeam = (teamId) => db.prepare("UPDATE invites SET status = 'cancelled' WHERE team_id = ? AND status = 'pending'").run(teamId);
  const cancelInvitesTo = (pid) => db.prepare("UPDATE invites SET status = 'cancelled' WHERE to_id = ? AND status = 'pending'").run(pid);

  /** Delete team + its submission/scores; members become free. Returns cover url to unlink. */
  function dissolveTeam(teamId) {
    const sub = st.subByTeam.get(teamId);
    db.prepare('UPDATE participants SET team_id = NULL WHERE team_id = ?').run(teamId);
    cancelInvitesFromTeam(teamId);
    db.prepare('DELETE FROM submissions WHERE team_id = ?').run(teamId);
    db.prepare('DELETE FROM scores WHERE team_id = ?').run(teamId);
    db.prepare('DELETE FROM judge_comments WHERE team_id = ?').run(teamId);
    db.prepare('DELETE FROM screening_scores WHERE team_id = ?').run(teamId);
    db.prepare('DELETE FROM teams WHERE id = ?').run(teamId);
    return sub?.cover_url || null;
  }

  /**
   * Remove a participant from their team following the leave rules.
   * @returns {{ dissolved: boolean, cover: string|null }}
   */
  function removeFromTeam(pid, { force = false } = {}) {
    const p = st.pById.get(pid);
    if (!p?.team_id) throw fail(409, 'NEED_TEAM', '你还没有加入队伍');
    const t = st.tById.get(p.team_id);
    if (!t) { st.setTeam.run(null, pid); return { dissolved: false, cover: null }; }
    if (!force && t.drawn_at) throw fail(409, 'TEAM_LOCKED', '队伍已抽题，无法退出，请联系工作人员');
    const ms = st.members.all(t.id);
    if (ms.length <= 1) return { dissolved: true, cover: dissolveTeam(t.id) };
    st.setTeam.run(null, pid);
    if (t.captain_id === pid) {
      const next = ms.find((m) => m.id !== pid);
      db.prepare('UPDATE teams SET captain_id = ? WHERE id = ?').run(next.id, t.id);
      cancelInvitesFromTeam(t.id); // invites were sent by the old captain
    }
    return { dissolved: false, cover: null };
  }

  /** Join `pid` into `teamId` (caller has validated); closes invites as needed. */
  function joinTeam(pid, teamId) {
    st.setTeam.run(teamId, pid);
    cancelInvitesTo(pid);
    if (st.members.all(teamId).length >= TEAM_MAX) cancelInvitesFromTeam(teamId);
  }

  // ---------------------------------------------------------------- draw
  /**
   * Prefer the least-drawn keyword in every category; among those, avoid a triple
   * another team already has. Candidates come from each category's two lowest
   * draw-count tiers, ranked by summed draw count, so balance wins over uniqueness
   * only when no unique triple exists at the minimum level.
   */
  function pickTriple(pools, existing) {
    const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
    const [S, A, W] = CATEGORIES.map((c) => pools[c].low);
    let best = Infinity; let cands = [];
    for (const s of S) for (const a of A) for (const w of W) {
      if (existing.has(`${s.id}|${a.id}|${w.id}`)) continue;
      const sum = s.draw_count + a.draw_count + w.draw_count;
      if (sum < best) { best = sum; cands = [[s, a, w]]; } else if (sum === best) cands.push([s, a, w]);
    }
    if (cands.length) return pick(cands);
    return CATEGORIES.map((c) => pick(pools[c].min)); // every candidate taken: accept a duplicate
  }

  // ---------------------------------------------------------------- results
  function computeResults() {
    const criteria = st.criteria.all();
    const judges = db.prepare('SELECT id, name FROM judges WHERE revoked = 0 ORDER BY created_at, id').all();
    const { teams, byTeam, subs } = loadTeams();
    const scoreMap = new Map(); // `${judge}|${team}` -> Map<crit, score>
    for (const s of db.prepare('SELECT s.* FROM scores s JOIN judges j ON j.id = s.judge_id AND j.revoked = 0').all()) {
      const k = `${s.judge_id}|${s.team_id}`;
      if (!scoreMap.has(k)) scoreMap.set(k, new Map());
      scoreMap.get(k).set(s.criterion_id, s.score);
    }
    const scoredTeams = new Set([...scoreMap.keys()].map((k) => k.split('|')[1]));
    const rows = [];
    for (const t of teams) {
      const sub = subs.get(t.id);
      if (!sub && !scoredTeams.has(t.id)) continue;
      const perJudge = {};
      const sums = Object.fromEntries(criteria.map((c) => [c.id, 0]));
      let n = 0; let totalSum = 0;
      for (const j of judges) {
        const m = scoreMap.get(`${j.id}|${t.id}`);
        if (!m || criteria.some((c) => !m.has(c.id))) { perJudge[j.id] = null; continue; }
        const total = round1(criteria.reduce((s, c) => s + (m.get(c.id) / 10) * c.weight, 0));
        perJudge[j.id] = total;
        totalSum += total; n++;
        for (const c of criteria) sums[c.id] += m.get(c.id);
      }
      rows.push({
        rank: 0, teamId: t.id, teamName: t.name, title: sub?.title ?? '', members: memberNames(t, byTeam.get(t.id)),
        judgeCount: n, avgTotal: n ? round1(totalSum / n) : 0,
        perCriterion: Object.fromEntries(criteria.map((c) => [c.id, n ? round2(sums[c.id] / n) : 0])),
        perJudge,
      });
    }
    rows.sort((a, b) => b.avgTotal - a.avgTotal || b.judgeCount - a.judgeCount || a.teamName.localeCompare(b.teamName, 'zh'));
    rows.forEach((r, i) => { r.rank = i > 0 && rows[i - 1].avgTotal === r.avgTotal ? rows[i - 1].rank : i + 1; });
    return { criteria: criteria.map(criterionView), judges, rows };
  }

  function getFinalists() {
    const r = db.prepare("SELECT value FROM settings WHERE key = 'finalists'").get();
    if (!r) return [];
    try {
      const arr = JSON.parse(r.value);
      return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : [];
    } catch { return []; }
  }

  function setFinalists(teamIds) {
    const validIds = new Set(db.prepare('SELECT id FROM teams').all().map((t) => t.id));
    const clean = [...new Set(teamIds.filter((id) => validIds.has(id)))];
    db.prepare("INSERT INTO settings (key, value) VALUES ('finalists', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(clean));
    return clean;
  }

  function computeScreeningResults() {
    const judges = db.prepare('SELECT id, name FROM judges WHERE revoked = 0 ORDER BY created_at, id').all();
    const { teams, byTeam, subs } = loadTeams();
    const finalists = getFinalists();
    const finalistSet = new Set(finalists);
    const voteMap = new Map(); // `${judge}|${team}` -> score (1..5)
    const votedTeams = new Set();
    for (const s of db.prepare('SELECT s.* FROM screening_scores s JOIN judges j ON j.id = s.judge_id AND j.revoked = 0').all()) {
      voteMap.set(`${s.judge_id}|${s.team_id}`, s.score);
      votedTeams.add(s.team_id);
    }
    const rows = [];
    for (const t of teams) {
      const sub = subs.get(t.id);
      if (!sub && !votedTeams.has(t.id) && !finalistSet.has(t.id)) continue;
      const perJudge = {};
      let voteCount = 0; let totalPoints = 0; let highCount = 0;
      for (const j of judges) {
        const v = voteMap.get(`${j.id}|${t.id}`) ?? null;
        perJudge[j.id] = v;
        if (typeof v === 'number') {
          voteCount++;
          totalPoints += v;
          if (v === 5) highCount++;
        }
      }
      const avgScore = voteCount ? round2(totalPoints / voteCount) : 0;
      rows.push({
        rank: 0,
        teamId: t.id,
        teamName: t.name,
        title: sub?.title ?? '',
        members: memberNames(t, byTeam.get(t.id)),
        coverUrl: sub?.cover_url ?? '',
        voteCount,
        totalPoints,
        avgScore,
        highCount,
        isFinalist: finalistSet.has(t.id),
        perJudge,
      });
    }
    rows.sort((a, b) =>
      b.avgScore - a.avgScore
      || b.highCount - a.highCount
      || b.voteCount - a.voteCount
      || a.teamName.localeCompare(b.teamName, 'zh'));
    rows.forEach((r, i) => {
      const prev = rows[i - 1];
      r.rank = prev && prev.avgScore === r.avgScore && prev.highCount === r.highCount
        ? prev.rank : i + 1;
    });
    return { judges, finalists, rows };
  }

  // ================================================================ API
  return {
    criterionView,
    participantView,
    counts,

    // ---- settings
    getSettings: () => ({ ...settings }),
    updateSettings(patch) {
      for (const k of Object.keys(DEFAULT_SETTINGS)) {
        if (k === 'judgeStage') {
          if (patch?.judgeStage === 'screening' || patch?.judgeStage === 'finals') settings.judgeStage = patch.judgeStage;
        } else if (typeof patch?.[k] === 'boolean') {
          settings[k] = patch[k];
        }
      }
      saveSettings();
      return { ...settings };
    },

    // ---- auth lookups
    participantByToken: (token) => st.pByToken.get(token) ?? null,
    judgeByToken: (token) => db.prepare('SELECT * FROM judges WHERE token = ? AND revoked = 0').get(token) ?? null,
    createAdminSession() {
      const token = newToken('a');
      const now = Date.now();
      db.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').run(now);
      db.prepare('INSERT INTO admin_sessions (token, created_at, expires_at) VALUES (?,?,?)').run(token, now, now + 7 * 24 * 3600 * 1000);
      return token;
    },
    adminSessionValid: (token) => !!db.prepare('SELECT 1 FROM admin_sessions WHERE token = ? AND expires_at > ?').get(token, Date.now()),

    // ---- public lists
    listKeywordsActive() {
      const out = { scene: [], action: [], twist: [] };
      for (const k of st.kwAll.all()) if (k.active) out[k.category].push(kwView(k));
      return out;
    },
    listParticipants() {
      return db.prepare('SELECT p.*, t.name AS team_name FROM participants p LEFT JOIN teams t ON t.id = p.team_id ORDER BY p.created_at, p.id')
        .all().map((p) => participantView(p, p.team_name));
    },
    listTeams(withSubmission = false) {
      const { teams, byTeam, subs, km } = loadTeams();
      return teams.map((t) => {
        const v = teamView(t, byTeam.get(t.id) || [], km, subs.has(t.id));
        return withSubmission ? { ...v, submission: subView(subs.get(t.id)) } : v;
      });
    },
    getTeamView,
    showcase() {
      const { teams, byTeam, subs, km } = loadTeams();
      return teams
        .filter((t) => subs.has(t.id) && t.drawn_at)
        .sort((a, b) => subs.get(a.id).created_at - subs.get(b.id).created_at)
        .map((t) => {
          const s = subs.get(t.id);
          return { teamId: t.id, teamName: t.name, members: memberNames(t, byTeam.get(t.id)), keywords: drawResult(t, km), title: s.title, description: s.description, demoUrl: s.demo_url, coverUrl: s.cover_url };
        });
    },
    recentDraws() {
      const km = kwMap();
      return db.prepare('SELECT * FROM teams WHERE drawn_at IS NOT NULL ORDER BY drawn_at DESC LIMIT 20').all()
        .map((t) => ({ teamId: t.id, teamName: t.name, members: memberNames(t, st.members.all(t.id)), keywords: drawResult(t, km) }));
    },

    // ---- participants
    checkin({ name, major, className, skills }) {
      return tx(() => {
        if (st.pByNameClass.get(name, className)) throw fail(409, 'ALREADY_CHECKED_IN', '该姓名与班级已签到，请使用"找回身份"');
        const p = { id: newId(), token: newToken('p'), name, major, class_name: className, skills: JSON.stringify(skills), team_id: null, created_at: Date.now() };
        db.prepare('INSERT INTO participants (id, token, name, major, class_name, skills, team_id, created_at) VALUES (@id,@token,@name,@major,@class_name,@skills,@team_id,@created_at)').run(p);
        return { token: p.token, participant: participantView(p) };
      })();
    },
    resume(name, className) {
      const p = st.pByNameClass.get(name, className);
      if (!p) throw fail(404, 'NOT_FOUND', '没有找到签到记录，请检查姓名与班级');
      const t = p.team_id ? st.tById.get(p.team_id) : null;
      return { token: p.token, participant: participantView(p, t?.name ?? null) };
    },
    me(pid) {
      const p = st.pById.get(pid);
      const t = p.team_id ? st.tById.get(p.team_id) : null;
      const team = t ? { ...getTeamView(t.id), submission: subView(st.subByTeam.get(t.id)) } : null;
      const inv = (col) => db.prepare(`SELECT id FROM invites WHERE ${col} = ? AND status = 'pending' ORDER BY created_at DESC`).all(pid).map((r) => inviteView(st.inviteById.get(r.id)));
      return { participant: participantView(p, t?.name ?? null), team, invitesIn: inv('to_id'), invitesOut: inv('from_id') };
    },

    // ---- teams
    createTeam(pid, name) {
      return tx(() => {
        const p = st.pById.get(pid);
        if (p.team_id) throw fail(409, 'ALREADY_IN_TEAM', '你已经在一支队伍中了');
        const t = { id: newId(), name, captain_id: pid, created_at: Date.now() };
        db.prepare('INSERT INTO teams (id, name, captain_id, created_at) VALUES (@id,@name,@captain_id,@created_at)').run(t);
        st.setTeam.run(t.id, pid);
        return getTeamView(t.id);
      })();
    },
    /** @returns the participant's team row, asserting captainship */
    captainTeam(pid) {
      const p = st.pById.get(pid);
      if (!p?.team_id) throw fail(409, 'NEED_TEAM', '你还没有队伍，请先创建队伍');
      const t = st.tById.get(p.team_id);
      if (!t) throw fail(409, 'NEED_TEAM', '你还没有队伍，请先创建队伍');
      if (t.captain_id !== pid) throw fail(403, 'NOT_CAPTAIN', '只有队长可以进行此操作');
      return t;
    },
    renameTeam(teamId, name, { force = false } = {}) {
      const t = st.tById.get(teamId);
      if (!t) throw fail(404, 'NOT_FOUND', '队伍不存在');
      if (!force && t.drawn_at) throw fail(409, 'TEAM_LOCKED', '抽题后不能修改队名');
      db.prepare('UPDATE teams SET name = ? WHERE id = ?').run(name, teamId);
      return getTeamView(teamId);
    },
    leave(pid, { force = false } = {}) {
      const r = tx(() => removeFromTeam(pid, { force }))();
      if (r.cover) unlinkCover(r.cover);
      return r;
    },

    // ---- invites
    invite(fromId, toId) {
      return tx(() => {
        const me = st.pById.get(fromId);
        if (!me.team_id) throw fail(409, 'NEED_TEAM', '请先创建队伍再邀请队友');
        const t = st.tById.get(me.team_id);
        if (t.captain_id !== fromId) throw fail(403, 'NOT_CAPTAIN', '只有队长可以邀请队友');
        if (t.drawn_at) throw fail(409, 'TEAM_LOCKED', '队伍已抽题，不能再邀请队友');
        if (st.members.all(t.id).length >= TEAM_MAX) throw fail(409, 'TEAM_FULL', '队伍已满');
        if (toId === fromId) throw fail(400, 'BAD_REQUEST', '不能邀请自己');
        const target = st.pById.get(toId);
        if (!target) throw fail(404, 'NOT_FOUND', '选手不存在');
        if (target.team_id) {
          const tt = st.tById.get(target.team_id);
          if (tt && (tt.drawn_at || st.members.all(tt.id).length >= 2)) throw fail(409, 'TARGET_IN_TEAM', '对方已经有队伍了');
        }
        const dup = db.prepare("SELECT id FROM invites WHERE team_id = ? AND to_id = ? AND status = 'pending'").get(t.id, toId);
        if (dup) return inviteView(st.inviteById.get(dup.id));
        const id = newId();
        db.prepare("INSERT INTO invites (id, team_id, from_id, to_id, status, created_at) VALUES (?,?,?,?, 'pending', ?)").run(id, t.id, fromId, toId, Date.now());
        return inviteView(st.inviteById.get(id));
      })();
    },
    acceptInvite(pid, inviteId) {
      return tx(() => {
        const inv = st.inviteById.get(inviteId);
        if (!inv || inv.to_id !== pid) throw fail(404, 'NOT_FOUND', '邀请不存在');
        if (inv.status !== 'pending') throw fail(409, 'INVITE_INVALID', '该邀请已失效');
        const t = st.tById.get(inv.team_id);
        if (!t) throw fail(409, 'INVITE_INVALID', '该队伍已解散');
        if (t.drawn_at) throw fail(409, 'TEAM_LOCKED', '对方队伍已抽题，无法加入');
        if (st.members.all(t.id).length >= TEAM_MAX) throw fail(409, 'TEAM_FULL', '队伍已满');
        const me = st.pById.get(pid);
        if (me.team_id) {
          const mine = st.tById.get(me.team_id);
          if (mine) {
            const ms = st.members.all(mine.id);
            if (ms.length > 1) throw fail(409, 'ALREADY_IN_TEAM', '你已经在一支队伍中了，请先退出');
            if (mine.drawn_at) throw fail(409, 'TEAM_LOCKED', '你的队伍已抽题，无法加入其他队伍');
            dissolveTeam(mine.id); // solo captain, not drawn → auto-dissolve
          }
        }
        db.prepare("UPDATE invites SET status = 'accepted' WHERE id = ?").run(inviteId);
        joinTeam(pid, t.id);
        return { team: getTeamView(t.id) };
      })();
    },
    declineInvite(pid, inviteId) {
      const inv = st.inviteById.get(inviteId);
      if (!inv || inv.to_id !== pid) throw fail(404, 'NOT_FOUND', '邀请不存在');
      if (inv.status !== 'pending') throw fail(409, 'INVITE_INVALID', '该邀请已失效');
      db.prepare("UPDATE invites SET status = 'declined' WHERE id = ?").run(inviteId);
    },
    cancelInvite(pid, inviteId) {
      const inv = st.inviteById.get(inviteId);
      if (!inv || inv.from_id !== pid) throw fail(404, 'NOT_FOUND', '邀请不存在');
      if (inv.status !== 'pending') throw fail(409, 'INVITE_INVALID', '该邀请已失效');
      db.prepare("UPDATE invites SET status = 'cancelled' WHERE id = ?").run(inviteId);
    },

    // ---- draw
    draw(teamId) {
      return tx(() => {
        const t = st.tById.get(teamId);
        if (t.drawn_at) throw fail(409, 'ALREADY_DRAWN', '本队已经抽过题了');
        const rows = db.prepare(`SELECT k.*, (SELECT COUNT(*) FROM teams t WHERE t.kw_scene = k.id OR t.kw_action = k.id OR t.kw_twist = k.id) AS draw_count
          FROM keywords k WHERE k.active = 1`).all();
        const pools = {};
        for (const c of CATEGORIES) {
          const all = rows.filter((k) => k.category === c);
          if (!all.length) throw fail(409, 'NO_KEYWORDS', '关键词库为空，请联系工作人员');
          const min = Math.min(...all.map((k) => k.draw_count));
          pools[c] = { min: all.filter((k) => k.draw_count === min), low: all.filter((k) => k.draw_count <= min + 1) };
        }
        const existing = new Set(db.prepare('SELECT kw_scene, kw_action, kw_twist FROM teams WHERE drawn_at IS NOT NULL').all()
          .map((r) => `${r.kw_scene}|${r.kw_action}|${r.kw_twist}`));
        const [s, a, w] = pickTriple(pools, existing);
        const now = Date.now();
        const r = db.prepare('UPDATE teams SET kw_scene = ?, kw_action = ?, kw_twist = ?, drawn_at = ? WHERE id = ? AND drawn_at IS NULL').run(s.id, a.id, w.id, now, teamId);
        if (r.changes !== 1) throw fail(409, 'ALREADY_DRAWN', '本队已经抽过题了');
        const result = { scene: kwView(s), action: kwView(a), twist: kwView(w), drawnAt: now };
        return { result, event: { teamId, teamName: t.name, members: memberNames(t, st.members.all(teamId)), keywords: result } };
      })();
    },
    redraw(teamId) {
      const r = db.prepare('UPDATE teams SET kw_scene = NULL, kw_action = NULL, kw_twist = NULL, drawn_at = NULL WHERE id = ?').run(teamId);
      if (!r.changes) throw fail(404, 'NOT_FOUND', '队伍不存在');
    },

    // ---- submissions
    getSubmission: (teamId) => subView(st.subByTeam.get(teamId)),
    /** @param {Buffer|null} cover @param {string|null} ext */
    saveSubmission(teamId, { title, description, demoUrl }, cover, ext) {
      const prev = st.subByTeam.get(teamId);
      if (!cover && !prev?.cover_url) throw fail(400, 'COVER_REQUIRED', '请上传作品封面');
      let coverUrl = prev?.cover_url ?? '';
      if (cover) {
        const file = `${newId()}${newId()}.${ext}`;
        fs.writeFileSync(path.join(uploadsDir, file), cover);
        coverUrl = `/uploads/${file}`;
      }
      const now = Date.now();
      try {
        db.prepare(`INSERT INTO submissions (team_id, title, description, demo_url, cover_url, created_at, updated_at) VALUES (?,?,?,?,?,?,?)
          ON CONFLICT(team_id) DO UPDATE SET title = excluded.title, description = excluded.description, demo_url = excluded.demo_url,
          cover_url = excluded.cover_url, updated_at = excluded.updated_at`).run(teamId, title, description, demoUrl, coverUrl, now, now);
      } catch (err) {
        if (cover) unlinkCover(coverUrl);
        throw err;
      }
      if (cover && prev?.cover_url && prev.cover_url !== coverUrl) unlinkCover(prev.cover_url);
      return subView(st.subByTeam.get(teamId));
    },
    deleteSubmission(teamId) {
      const s = st.subByTeam.get(teamId);
      if (!s) throw fail(404, 'NOT_FOUND', '该队伍没有提交作品');
      db.prepare('DELETE FROM submissions WHERE team_id = ?').run(teamId);
      unlinkCover(s.cover_url);
    },

    // ---- judging
    criteria: () => st.criteria.all().map(criterionView),
    getFinalists,
    setFinalists,
    computeScreeningResults,
    judgeMe(judge) {
      const { teams, byTeam, subs, km } = loadTeams();
      const stage = settings.judgeStage === 'finals' ? 'finals' : 'screening';
      const finalists = getFinalists();
      const finalistSet = new Set(finalists);
      const mine = new Map();
      for (const s of db.prepare('SELECT * FROM scores WHERE judge_id = ?').all(judge.id)) {
        if (!mine.has(s.team_id)) mine.set(s.team_id, {});
        mine.get(s.team_id)[s.criterion_id] = s.score;
      }
      const screenScores = new Map(db.prepare('SELECT team_id, score FROM screening_scores WHERE judge_id = ?').all(judge.id).map((r) => [r.team_id, r.score]));
      const comments = new Map(db.prepare('SELECT team_id, comment FROM judge_comments WHERE judge_id = ?').all(judge.id).map((r) => [r.team_id, r.comment]));

      // Compute screening ranking so finals mode orders teams strictly by screening score
      const scrRes = computeScreeningResults();
      const scrByTeam = new Map(scrRes.rows.map((r, i) => [r.teamId, { avg: r.voteCount ? r.avgScore : null, high: r.highCount, votes: r.voteCount, order: i }]));

      let pool = teams;
      if (stage === 'screening') {
        pool = teams.filter((t) => subs.has(t.id) || screenScores.has(t.id));
      } else if (finalistSet.size > 0) {
        pool = teams.filter((t) => finalistSet.has(t.id));
      } else {
        pool = teams.filter((t) => subs.has(t.id) || mine.has(t.id));
      }

      const ordered = [...pool].sort((a, b) => {
        if (stage === 'finals') {
          const ra = scrByTeam.get(a.id);
          const rb = scrByTeam.get(b.id);
          const oa = ra ? ra.order : 9999;
          const ob = rb ? rb.order : 9999;
          if (oa !== ob) return oa - ob;
        }
        const sa = subs.get(a.id); const sb = subs.get(b.id);
        if (!!sa !== !!sb) return sa ? -1 : 1;
        return (sa?.created_at ?? a.created_at) - (sb?.created_at ?? b.created_at);
      });
      return {
        judge: { id: judge.id, name: judge.name },
        stage,
        finalists,
        criteria: st.criteria.all().map(criterionView),
        teams: ordered.map((t) => ({
          teamId: t.id, teamName: t.name, members: memberNames(t, byTeam.get(t.id)), keywords: drawResult(t, km),
          submission: subView(subs.get(t.id)), myScores: mine.get(t.id) ?? null, comment: comments.get(t.id) ?? '',
          myScreeningScore: screenScores.get(t.id) ?? null,
          screeningAvg: scrByTeam.get(t.id)?.avg ?? null,
          isFinalist: finalistSet.has(t.id),
        })),
      };
    },
    saveScreening(judgeId, teamId, score) {
      if (!st.tById.get(teamId)) throw fail(404, 'NOT_FOUND', '队伍不存在');
      if (score === null) {
        db.prepare('DELETE FROM screening_scores WHERE judge_id = ? AND team_id = ?').run(judgeId, teamId);
      } else {
        db.prepare(`INSERT INTO screening_scores (judge_id, team_id, score, updated_at) VALUES (?,?,?,?)
          ON CONFLICT(judge_id, team_id) DO UPDATE SET score = excluded.score, updated_at = excluded.updated_at`)
          .run(judgeId, teamId, score, Date.now());
      }
      return { ok: true, score };
    },
    saveScores(judgeId, teamId, scores, comment) {
      if (!st.tById.get(teamId)) throw fail(404, 'NOT_FOUND', '队伍不存在');
      const criteria = st.criteria.all();
      if (!scores || typeof scores !== 'object') throw fail(400, 'BAD_SCORES', '评分格式不正确');
      const clean = {};
      for (const c of criteria) {
        const v = Number(scores[c.id]);
        if (scores[c.id] == null || !Number.isFinite(v) || v < 0 || v > 10 || Math.round(v * 2) !== v * 2) {
          throw fail(400, 'BAD_SCORES', `请为"${c.name_zh}"打 0–10 分（步长 0.5）`);
        }
        clean[c.id] = v;
      }
      tx(() => {
        db.prepare('DELETE FROM scores WHERE judge_id = ? AND team_id = ?').run(judgeId, teamId);
        const ins = db.prepare('INSERT INTO scores (judge_id, team_id, criterion_id, score) VALUES (?,?,?,?)');
        for (const [cid, v] of Object.entries(clean)) ins.run(judgeId, teamId, cid, v);
        if (comment !== undefined) {
          db.prepare(`INSERT INTO judge_comments (judge_id, team_id, comment, updated_at) VALUES (?,?,?,?)
            ON CONFLICT(judge_id, team_id) DO UPDATE SET comment = excluded.comment, updated_at = excluded.updated_at`).run(judgeId, teamId, comment, Date.now());
        }
      })();
      return round1(criteria.reduce((s, c) => s + (clean[c.id] / 10) * c.weight, 0));
    },
    computeResults,

    // ---- admin
    judges() {
      return db.prepare(`SELECT j.*,
        (SELECT COUNT(DISTINCT team_id) FROM scores s WHERE s.judge_id = j.id) AS scored,
        (SELECT COUNT(*) FROM screening_scores sc WHERE sc.judge_id = j.id) AS screened
        FROM judges j ORDER BY created_at, id`).all()
        .map((j) => ({
          id: j.id, name: j.name, token: j.token, url: `${publicBaseUrl}/judge/${j.token}`,
          revoked: !!j.revoked, scoredCount: j.scored, screenedCount: j.screened, createdAt: j.created_at,
        }));
    },
    createJudge(name) {
      const j = { id: newId(), name, token: newToken('j'), created_at: Date.now() };
      db.prepare('INSERT INTO judges (id, name, token, revoked, created_at) VALUES (@id,@name,@token,0,@created_at)').run(j);
      return { id: j.id, name: j.name, token: j.token, url: `${publicBaseUrl}/judge/${j.token}` };
    },
    revokeJudge(id, dropScores) {
      tx(() => {
        const r = db.prepare('UPDATE judges SET revoked = 1 WHERE id = ?').run(id);
        if (!r.changes) throw fail(404, 'NOT_FOUND', '评委不存在');
        if (dropScores) {
          db.prepare('DELETE FROM scores WHERE judge_id = ?').run(id);
          db.prepare('DELETE FROM judge_comments WHERE judge_id = ?').run(id);
          db.prepare('DELETE FROM screening_scores WHERE judge_id = ?').run(id);
        }
      })();
    },
    keywordsAdmin() {
      return db.prepare(`SELECT k.*, (SELECT COUNT(*) FROM teams t WHERE t.kw_scene = k.id OR t.kw_action = k.id OR t.kw_twist = k.id) AS draw_count
        FROM keywords k ORDER BY category, sort, created_at, id`).all().map((k) => ({ ...kwView(k), drawCount: k.draw_count }));
    },
    addKeywords(category, items) {
      return tx(() => {
        const exists = db.prepare('SELECT 1 FROM keywords WHERE category = ? AND zh = ?');
        let sort = db.prepare('SELECT COALESCE(MAX(sort), -1) m FROM keywords WHERE category = ?').get(category).m;
        const ins = db.prepare('INSERT INTO keywords (id, category, zh, en, active, sort, created_at) VALUES (?,?,?,?,1,?,?)');
        const out = [];
        for (const { zh, en } of items) {
          if (exists.get(category, zh)) continue;
          const id = newId();
          ins.run(id, category, zh, en, ++sort, Date.now());
          out.push(kwView(st.kwById.get(id)));
        }
        return out;
      })();
    },
    updateKeyword(id, patch) {
      const k = st.kwById.get(id);
      if (!k) throw fail(404, 'NOT_FOUND', '关键词不存在');
      db.prepare('UPDATE keywords SET zh = ?, en = ?, active = ? WHERE id = ?').run(patch.zh ?? k.zh, patch.en ?? k.en, patch.active == null ? k.active : patch.active ? 1 : 0, id);
      return kwView(st.kwById.get(id));
    },
    deleteKeyword(id) {
      if (!st.kwById.get(id)) throw fail(404, 'NOT_FOUND', '关键词不存在');
      if (db.prepare('SELECT 1 FROM teams WHERE kw_scene = ? OR kw_action = ? OR kw_twist = ?').get(id, id, id)) {
        throw fail(409, 'KEYWORD_IN_USE', '该关键词已被抽中，不能删除（可改为停用）');
      }
      db.prepare('DELETE FROM keywords WHERE id = ?').run(id);
    },
    replaceCriteria(list) {
      return tx(() => {
        const existing = new Set(st.criteria.all().map((c) => c.id));
        const keep = new Set();
        const upsert = db.prepare(`INSERT INTO criteria (id, name_zh, name_en, desc_zh, desc_en, weight, sort) VALUES (@id,@nameZh,@nameEn,@descZh,@descEn,@weight,@sort)
          ON CONFLICT(id) DO UPDATE SET name_zh = excluded.name_zh, name_en = excluded.name_en, desc_zh = excluded.desc_zh, desc_en = excluded.desc_en, weight = excluded.weight, sort = excluded.sort`);
        list.forEach((c, i) => {
          const id = c.id && existing.has(c.id) && !keep.has(c.id) ? c.id : newId();
          keep.add(id);
          upsert.run({ ...c, id, sort: i });
        });
        for (const id of existing) {
          if (keep.has(id)) continue;
          db.prepare('DELETE FROM criteria WHERE id = ?').run(id);
          db.prepare('DELETE FROM scores WHERE criterion_id = ?').run(id);
        }
        return st.criteria.all().map(criterionView);
      })();
    },
    updateParticipant(id, patch) {
      return tx(() => {
        const p = st.pById.get(id);
        if (!p) throw fail(404, 'NOT_FOUND', '选手不存在');
        const next = {
          name: patch.name ?? p.name, major: patch.major ?? p.major, class_name: patch.className ?? p.class_name,
          skills: patch.skills ? JSON.stringify(patch.skills) : p.skills,
        };
        const clash = st.pByNameClass.get(next.name, next.class_name);
        if (clash && clash.id !== id) throw fail(409, 'ALREADY_CHECKED_IN', '已存在同名同班的选手');
        db.prepare('UPDATE participants SET name = ?, major = ?, class_name = ?, skills = ? WHERE id = ?').run(next.name, next.major, next.class_name, next.skills, id);
        const np = st.pById.get(id);
        return participantView(np, np.team_id ? st.tById.get(np.team_id)?.name ?? null : null);
      })();
    },
    deleteParticipant(id) {
      let cover = null;
      tx(() => {
        const p = st.pById.get(id);
        if (!p) throw fail(404, 'NOT_FOUND', '选手不存在');
        if (p.team_id) cover = removeFromTeam(id, { force: true }).cover;
        db.prepare("UPDATE invites SET status = 'cancelled' WHERE (to_id = ? OR from_id = ?) AND status = 'pending'").run(id, id);
        db.prepare('DELETE FROM participants WHERE id = ?').run(id);
      })();
      if (cover) unlinkCover(cover);
    },
    adminUpdateTeam(id, { name, captainId }) {
      return tx(() => {
        const t = st.tById.get(id);
        if (!t) throw fail(404, 'NOT_FOUND', '队伍不存在');
        if (name) db.prepare('UPDATE teams SET name = ? WHERE id = ?').run(name, id);
        if (captainId && captainId !== t.captain_id) {
          if (st.pById.get(captainId)?.team_id !== id) throw fail(400, 'BAD_REQUEST', '新队长必须是本队成员');
          db.prepare('UPDATE teams SET captain_id = ? WHERE id = ?').run(captainId, id);
          cancelInvitesFromTeam(id);
        }
        return getTeamView(id);
      })();
    },
    adminRemoveMember(teamId, pid) {
      let cover = null;
      tx(() => {
        if (!st.tById.get(teamId)) throw fail(404, 'NOT_FOUND', '队伍不存在');
        if (st.pById.get(pid)?.team_id !== teamId) throw fail(400, 'BAD_REQUEST', '该选手不在此队伍中');
        cover = removeFromTeam(pid, { force: true }).cover;
      })();
      if (cover) unlinkCover(cover);
      return getTeamView(teamId);
    },
    adminAddMember(teamId, pid) {
      return tx(() => {
        if (!st.tById.get(teamId)) throw fail(404, 'NOT_FOUND', '队伍不存在');
        const p = st.pById.get(pid);
        if (!p) throw fail(404, 'NOT_FOUND', '选手不存在');
        if (p.team_id) throw fail(409, 'TARGET_IN_TEAM', '该选手已有队伍');
        if (st.members.all(teamId).length >= TEAM_MAX) throw fail(409, 'TEAM_FULL', '队伍已满');
        joinTeam(pid, teamId);
        return getTeamView(teamId);
      })();
    },
    adminDeleteTeam(teamId) {
      const cover = tx(() => {
        if (!st.tById.get(teamId)) throw fail(404, 'NOT_FOUND', '队伍不存在');
        return dissolveTeam(teamId);
      })();
      if (cover) unlinkCover(cover);
    },
    reset(keepJudges) {
      tx(() => {
        for (const tbl of ['participants', 'teams', 'invites', 'submissions', 'scores', 'judge_comments', 'screening_scores']) db.prepare(`DELETE FROM ${tbl}`).run();
        db.prepare("DELETE FROM settings WHERE key = 'finalists'").run();
        if (!keepJudges) db.prepare('DELETE FROM judges').run();
        settings = { ...DEFAULT_SETTINGS };
        saveSettings();
      })();
      for (const f of fs.readdirSync(uploadsDir)) fs.rmSync(path.join(uploadsDir, f), { force: true, recursive: true });
    },

    // ---- live simultaneous interpretation
    getInterpretConfig() {
      const r = db.prepare("SELECT value FROM settings WHERE key = 'interpret_config'").get();
      const base = {
        apiKey: '',
        baseUrl: 'https://llm-h1lxvxlrxszee6w0.cn-beijing.maas.aliyuncs.com/api/v1',
        model: 'qwen3.8-livetranslate-flash-realtime',
        sourceLang: 'zh',
        targetLang: 'en',
        glossary: [
          'TRAE => TRAE',
          'TRAE on Campus => TRAE on Campus',
          '字节跳动 => ByteDance',
          '南通大学 => Nantong University',
          'DeepLearner => DeepLearner Club',
          '黑客松 => Hackathon',
          '扣子 => Coze',
          '豆包 => Doubao',
        ].join('\n'),
        replacements: [
          'trade => TRAE',
          'tray => TRAE',
          'trey => TRAE',
          'trea => TRAE',
          'trae => TRAE',
        ].join('\n'),
      };
      if (!r) return base;
      try {
        const parsed = JSON.parse(r.value);
        return {
          ...base,
          ...(typeof parsed.apiKey === 'string' ? { apiKey: parsed.apiKey } : {}),
          ...(typeof parsed.baseUrl === 'string' && parsed.baseUrl ? { baseUrl: parsed.baseUrl } : {}),
          ...(typeof parsed.model === 'string' && parsed.model ? { model: parsed.model } : {}),
          ...(typeof parsed.sourceLang === 'string' ? { sourceLang: parsed.sourceLang } : {}),
          ...(typeof parsed.targetLang === 'string' ? { targetLang: parsed.targetLang } : {}),
          ...(typeof parsed.glossary === 'string' ? { glossary: parsed.glossary } : {}),
          ...(typeof parsed.replacements === 'string' ? { replacements: parsed.replacements } : {}),
        };
      } catch { return base; }
    },
    setInterpretConfig(patch = {}) {
      const cur = this.getInterpretConfig();
      const next = { ...cur };
      if (typeof patch.apiKey === 'string') next.apiKey = patch.apiKey.trim();
      if (typeof patch.baseUrl === 'string' && /^(https?|wss?):\/\/\S+$/i.test(patch.baseUrl.trim())) {
        next.baseUrl = patch.baseUrl.trim().replace(/\/+$/, '');
      }
      if (typeof patch.model === 'string' && patch.model.trim()) {
        next.model = patch.model.trim().slice(0, 120);
      }
      if (typeof patch.sourceLang === 'string' && ['zh', 'en', 'auto'].includes(patch.sourceLang)) next.sourceLang = patch.sourceLang;
      if (typeof patch.targetLang === 'string' && ['en', 'zh'].includes(patch.targetLang)) next.targetLang = patch.targetLang;
      if (typeof patch.glossary === 'string') next.glossary = patch.glossary.slice(0, 8000);
      if (typeof patch.replacements === 'string') next.replacements = patch.replacements.slice(0, 8000);
      db.prepare("INSERT INTO settings (key, value) VALUES ('interpret_config', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(next));
      return next;
    },
    listInterpretLines(limit = 300) {
      const rows = db.prepare('SELECT id, source, translation, created_at FROM interpret_lines ORDER BY created_at DESC, id DESC LIMIT ?').all(limit);
      return rows.reverse().map((r) => ({ id: r.id, source: r.source, translation: r.translation, createdAt: r.created_at }));
    },
    addInterpretLine({ source = '', translation = '', createdAt = Date.now() }) {
      const id = newId('int');
      db.prepare('INSERT INTO interpret_lines (id, source, translation, created_at) VALUES (?, ?, ?, ?)').run(id, source, translation, createdAt);
      return { id, source, translation, createdAt };
    },
    updateInterpretLine(id, { source, translation }) {
      const row = db.prepare('SELECT id, source, translation, created_at FROM interpret_lines WHERE id = ?').get(id);
      if (!row) return null;
      const nextSource = typeof source === 'string' ? source : row.source;
      const nextTrans = typeof translation === 'string' ? translation : row.translation;
      db.prepare('UPDATE interpret_lines SET source = ?, translation = ? WHERE id = ?').run(nextSource, nextTrans, id);
      return { id: row.id, source: nextSource, translation: nextTrans, createdAt: row.created_at };
    },
    clearInterpretLines() {
      db.prepare('DELETE FROM interpret_lines').run();
    },
  };
}
