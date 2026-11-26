import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, makePng, collectEvents } from './helpers.js';

/** @type {Awaited<ReturnType<typeof startServer>>} */
let s;
beforeEach(async () => { s = await startServer(); });
afterEach(async () => { await s.close(); });

const team = async (p, name = '队伍') => (await s.api('POST', '/api/teams', { token: p.token, body: { name } })).body;
const invite = async (from, to) => (await s.api('POST', '/api/invites', { token: from.token, body: { toId: to.id } }));
const accept = async (p, inviteId) => s.api('POST', `/api/invites/${inviteId}/accept`, { token: p.token });
const pair = async (nameA, nameB, teamName = '双人队') => {
  const a = await s.checkin(nameA); const b = await s.checkin(nameB);
  const t = await team(a, teamName);
  const inv = await invite(a, b);
  const r = await accept(b, inv.body.id);
  assert.equal(r.status, 200);
  return { a, b, teamId: t.id };
};
const submitForm = (fields, cover) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  if (cover) fd.append('cover', new Blob([cover], { type: 'image/png' }), 'cover.png');
  return fd;
};

describe('public + checkin', () => {
  test('state, keywords, default criteria and settings', async () => {
    const st = await s.api('GET', '/api/state');
    assert.equal(st.status, 200);
    assert.deepEqual(st.body.settings, { checkinOpen: true, teamingOpen: true, drawOpen: false, submissionOpen: false, showcaseOpen: false, judgeStage: 'screening' });
    assert.deepEqual(st.body.counts, { participants: 0, teams: 0, drawn: 0, submitted: 0 });
    const kw = await s.api('GET', '/api/keywords');
    assert.equal(kw.body.scene.length, 3);
    assert.equal(kw.body.scene[0].category, 'scene');
    const ov = await s.api('GET', '/api/admin/overview', { token: await s.adminToken() });
    assert.deepEqual(ov.body.criteria.map((c) => c.weight), [30, 30, 25, 15]);
    assert.equal(ov.body.criteria[0].nameZh, '关键词契合与创意');
  });

  test('checkin, duplicate, resume, validation, checkin closed', async () => {
    const r = await s.api('POST', '/api/checkin', { body: { name: ' 张三 ', major: '软件', className: '软工1', skills: ['前端', ' 前端 ', 'AI'] } });
    assert.equal(r.status, 200);
    assert.match(r.body.token, /^p_[A-Za-z0-9_-]{24}$/);
    assert.equal(r.body.participant.name, '张三');
    assert.deepEqual(r.body.participant.skills, ['前端', 'AI']);
    assert.equal(r.body.participant.teamId, null);

    const dup = await s.api('POST', '/api/checkin', { body: { name: '张三', major: 'x', className: '软工1' } });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error, 'ALREADY_CHECKED_IN');
    assert.ok(dup.body.message);

    const res = await s.api('POST', '/api/resume', { body: { name: '张三', className: '软工1' } });
    assert.equal(res.body.token, r.body.token);
    assert.equal((await s.api('POST', '/api/resume', { body: { name: '李四', className: '软工1' } })).body.error, 'NOT_FOUND');

    const bad = await s.api('POST', '/api/checkin', { body: { name: '一'.repeat(21), major: 'x', className: 'y' } });
    assert.equal(bad.status, 400);
    const badSkills = await s.api('POST', '/api/checkin', { body: { name: 'a', major: 'x', className: 'y', skills: ['1', '2', '3', '4', '5', '6'] } });
    assert.equal(badSkills.status, 400);

    const me = await s.api('GET', '/api/me', { token: r.body.token });
    assert.equal(me.body.participant.id, r.body.participant.id);
    assert.equal(me.body.team, null);
    assert.equal((await s.api('GET', '/api/me', { token: 'p_nope' })).status, 401);

    await s.setSettings({ checkinOpen: false });
    const closed = await s.api('POST', '/api/checkin', { body: { name: '王五', major: 'x', className: 'y' } });
    assert.equal(closed.status, 403);
    assert.equal(closed.body.error, 'CHECKIN_CLOSED');

    const list = await s.api('GET', '/api/participants');
    assert.equal(list.body.length, 1);
  });

  test('unknown route and bad json use error format', async () => {
    const r = await s.api('GET', '/api/nope');
    assert.equal(r.status, 404);
    assert.equal(r.body.error, 'NOT_FOUND');
    const res = await fetch(`${s.base}/api/checkin`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'BAD_REQUEST');
  });
});

describe('teams + invites', () => {
  test('create team, already in team, teaming closed', async () => {
    const a = await s.checkin();
    const t = await team(a, '火箭队');
    assert.equal(t.name, '火箭队');
    assert.equal(t.captainId, a.id);
    assert.deepEqual(t.members, [{ id: a.id, name: a.name, isCaptain: true }]);
    assert.equal(t.keywords, null);
    assert.equal(t.hasSubmission, false);
    const again = await s.api('POST', '/api/teams', { token: a.token, body: { name: 'x' } });
    assert.equal(again.body.error, 'ALREADY_IN_TEAM');
    const parts = await s.api('GET', '/api/participants');
    assert.equal(parts.body[0].teamName, '火箭队');

    await s.setSettings({ teamingOpen: false });
    const b = await s.checkin();
    const closed = await s.api('POST', '/api/teams', { token: b.token, body: { name: 'y' } });
    assert.equal(closed.status, 403);
    assert.equal(closed.body.error, 'TEAMING_CLOSED');
    assert.equal((await s.api('POST', '/api/teams/mine/leave', { token: a.token })).body.error, 'TEAMING_CLOSED');
  });

  test('invite needs team, duplicate invite returns same, accept, team full', async () => {
    const a = await s.checkin(); const b = await s.checkin(); const c = await s.checkin();
    assert.equal((await invite(a, b)).body.error, 'NEED_TEAM');
    await team(a, 'A队');
    const i1 = await invite(a, b);
    assert.equal(i1.status, 200);
    assert.equal(i1.body.status, 'pending');
    assert.equal(i1.body.teamName, 'A队');
    assert.equal(i1.body.toName, b.name);
    const i2 = await invite(a, b);
    assert.equal(i2.body.id, i1.body.id);
    const ic = await invite(a, c);

    const meB = await s.api('GET', '/api/me', { token: b.token });
    assert.equal(meB.body.invitesIn.length, 1);
    const meA = await s.api('GET', '/api/me', { token: a.token });
    assert.equal(meA.body.invitesOut.length, 2);

    // non-invitee cannot accept
    assert.equal((await accept(c, i1.body.id)).status, 404);
    const r = await accept(b, i1.body.id);
    assert.equal(r.status, 200);
    assert.equal(r.body.team.members.length, 2);
    assert.equal(r.body.team.members[0].isCaptain, true);

    // team now full: invite to c was auto-cancelled; new invites rejected
    assert.equal((await accept(c, ic.body.id)).body.error, 'INVITE_INVALID');
    assert.equal((await invite(a, c)).body.error, 'TEAM_FULL');
    // member (not captain) cannot invite
    assert.equal((await invite(b, c)).status, 403);
    // target in 2-person team
    await team(c, 'C队');
    assert.equal((await invite(c, a)).body.error, 'TARGET_IN_TEAM');
  });

  test('accepting dissolves solo captain team and voids other invites', async () => {
    const a = await s.checkin(); const b = await s.checkin(); const c = await s.checkin(); const d = await s.checkin();
    await team(a, 'A队');
    const tb = await team(b, 'B队'); // b is a solo captain
    const ia = await invite(a, b);
    const ic = await (async () => { await team(c, 'C队'); return invite(c, b); })();
    const ibd = await invite(b, d); // b's own outgoing invite
    const r = await accept(b, ia.body.id);
    assert.equal(r.status, 200);
    const teams = (await s.api('GET', '/api/teams')).body;
    assert.ok(!teams.some((t) => t.id === tb.id), 'solo team dissolved');
    assert.equal((await accept(b, ic.body.id)).body.error, 'INVITE_INVALID');
    assert.equal((await accept(d, ibd.body.id)).body.error, 'INVITE_INVALID');
  });

  test('decline and cancel', async () => {
    const a = await s.checkin(); const b = await s.checkin();
    await team(a);
    const i = await invite(a, b);
    assert.equal((await s.api('POST', `/api/invites/${i.body.id}/decline`, { token: b.token })).body.ok, true);
    const i2 = await invite(a, b);
    assert.notEqual(i2.body.id, i.body.id);
    assert.equal((await s.api('DELETE', `/api/invites/${i2.body.id}`, { token: b.token })).status, 404);
    assert.equal((await s.api('DELETE', `/api/invites/${i2.body.id}`, { token: a.token })).body.ok, true);
    assert.equal((await s.api('GET', '/api/me', { token: b.token })).body.invitesIn.length, 0);
  });

  test('leave rules: member leaves, captain hands over, solo dissolves, locked after draw', async () => {
    const { a, b, teamId } = await pair('甲', '乙');
    // captain leaves → b becomes captain
    assert.equal((await s.api('POST', '/api/teams/mine/leave', { token: a.token })).body.ok, true);
    let t = (await s.api('GET', '/api/teams')).body.find((x) => x.id === teamId);
    assert.equal(t.captainId, b.id);
    assert.equal(t.members.length, 1);
    // solo captain leaves → dissolved
    await s.api('POST', '/api/teams/mine/leave', { token: b.token });
    assert.equal((await s.api('GET', '/api/teams')).body.length, 0);
    assert.equal((await s.api('POST', '/api/teams/mine/leave', { token: b.token })).body.error, 'NEED_TEAM');

    // locked after draw
    const p = await pair('丙', '丁');
    await s.setSettings({ drawOpen: true });
    assert.equal((await s.api('POST', '/api/teams/mine/draw', { token: p.a.token })).status, 200);
    const locked = await s.api('POST', '/api/teams/mine/leave', { token: p.b.token });
    assert.equal(locked.status, 409);
    assert.equal(locked.body.error, 'TEAM_LOCKED');
    assert.equal((await s.api('PATCH', '/api/teams/mine', { token: p.a.token, body: { name: '新名' } })).body.error, 'TEAM_LOCKED');
  });
});

describe('draw', () => {
  test('draw once, lock, broadcast, recent', async () => {
    const a = await s.checkin(); const b = await s.checkin();
    await team(a, '抽题队');
    assert.equal((await s.api('POST', '/api/teams/mine/draw', { token: a.token })).body.error, 'DRAW_CLOSED');
    await s.setSettings({ drawOpen: true });
    const inv = await invite(a, b); await accept(b, inv.body.id);
    assert.equal((await s.api('POST', '/api/teams/mine/draw', { token: b.token })).body.error, 'NOT_CAPTAIN');

    const sse = await collectEvents(s.base, ['draw']);
    assert.equal(sse.headers.get('content-type').startsWith('text/event-stream'), true);
    assert.equal(sse.headers.get('x-accel-buffering'), 'no');
    const r = await s.api('POST', '/api/teams/mine/draw', { token: a.token });
    assert.equal(r.status, 200);
    for (const c of ['scene', 'action', 'twist']) assert.equal(r.body[c].category, c);
    assert.ok(r.body.drawnAt > 0);
    const events = await sse.done();
    assert.equal(events[0].event, 'hello');
    const ev = events.find((e) => e.event === 'draw');
    assert.equal(ev.data.teamName, '抽题队');
    assert.deepEqual(ev.data.members, [a.name, b.name]);
    assert.equal(ev.data.keywords.scene.id, r.body.scene.id);

    const again = await s.api('POST', '/api/teams/mine/draw', { token: a.token });
    assert.equal(again.status, 409);
    assert.equal(again.body.error, 'ALREADY_DRAWN');
    const recent = await s.api('GET', '/api/draws/recent');
    assert.equal(recent.body.length, 1);
    assert.equal(recent.body[0].keywords.twist.id, r.body.twist.id);
    // locked team can't accept new members / be invited into
    const c = await s.checkin();
    assert.equal((await invite(a, c)).body.error, 'TEAM_LOCKED');
  });

  test('concurrent draws: exactly one succeeds', async () => {
    const a = await s.checkin();
    await team(a);
    await s.setSettings({ drawOpen: true });
    const results = await Promise.all(Array.from({ length: 10 }, () => s.api('POST', '/api/teams/mine/draw', { token: a.token })));
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    assert.ok(results.filter((r) => r.status !== 200).every((r) => r.body.error === 'ALREADY_DRAWN'));
    assert.equal((await s.api('GET', '/api/state')).body.counts.drawn, 1);
  });

  test('balances by least-drawn and avoids duplicate triples', async () => {
    await s.setSettings({ drawOpen: true });
    const triples = new Set();
    const sceneCounts = {};
    for (let i = 0; i < 6; i++) {
      const p = await s.checkin();
      await team(p, `T${i}`);
      const r = await s.api('POST', '/api/teams/mine/draw', { token: p.token });
      triples.add(`${r.body.scene.id}|${r.body.action.id}|${r.body.twist.id}`);
      sceneCounts[r.body.scene.id] = (sceneCounts[r.body.scene.id] ?? 0) + 1;
    }
    // 3 scenes × 6 draws → each exactly 2; 12 possible triples → 6 distinct is achievable
    assert.deepEqual(Object.values(sceneCounts), [2, 2, 2]);
    assert.ok(triples.size >= 5, `expected mostly-unique triples, got ${triples.size}`);
    const kws = await s.api('GET', '/api/admin/keywords', { token: await s.adminToken() });
    assert.equal(kws.body.filter((k) => k.category === 'scene').reduce((n, k) => n + k.drawCount, 0), 6);
  });
});

describe('submission + showcase + judging', () => {
  const setup = async () => {
    const p = await pair('作者甲', '作者乙', '作品队');
    await s.setSettings({ drawOpen: true });
    return p;
  };

  test('submission rules and cover replacement', async () => {
    const { a, b, teamId } = await setup();
    const png = makePng();
    const fields = { title: '校园排队神器', description: '让食堂不再排队', demoUrl: 'https://demo.example.com' };
    assert.equal((await s.api('POST', '/api/teams/mine/submission', { token: a.token, form: submitForm(fields, png) })).body.error, 'SUBMISSION_CLOSED');
    await s.setSettings({ submissionOpen: true });
    assert.equal((await s.api('POST', '/api/teams/mine/submission', { token: a.token, form: submitForm(fields, png) })).body.error, 'NOT_DRAWN');
    await s.api('POST', '/api/teams/mine/draw', { token: a.token });
    assert.equal((await s.api('POST', '/api/teams/mine/submission', { token: b.token, form: submitForm(fields, png) })).body.error, 'NOT_CAPTAIN');
    assert.equal((await s.api('POST', '/api/teams/mine/submission', { token: a.token, form: submitForm(fields) })).body.error, 'COVER_REQUIRED');
    const notImg = await s.api('POST', '/api/teams/mine/submission', { token: a.token, form: submitForm(fields, Buffer.from('GIF89a not allowed')) });
    assert.equal(notImg.body.error, 'BAD_IMAGE');
    const badUrl = await s.api('POST', '/api/teams/mine/submission', { token: a.token, form: submitForm({ ...fields, demoUrl: 'javascript:alert(1)' }, png) });
    assert.equal(badUrl.status, 400);

    const ok = await s.api('POST', '/api/teams/mine/submission', { token: a.token, form: submitForm(fields, png) });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.teamId, teamId);
    assert.match(ok.body.coverUrl, /^\/uploads\/[A-Za-z0-9_-]+\.png$/);
    const file1 = path.join(s.config.uploadsDir, path.basename(ok.body.coverUrl));
    assert.ok(fs.existsSync(file1));
    // served in dev
    const img = await fetch(s.base + ok.body.coverUrl);
    assert.equal(img.status, 200);

    // resubmit without cover keeps cover
    const keep = await s.api('POST', '/api/teams/mine/submission', { token: a.token, form: submitForm({ ...fields, title: '改名了' }) });
    assert.equal(keep.body.coverUrl, ok.body.coverUrl);
    assert.equal(keep.body.title, '改名了');
    // new cover replaces + deletes old file
    const repl = await s.api('POST', '/api/teams/mine/submission', { token: a.token, form: submitForm(fields, makePng(3, 3)) });
    assert.notEqual(repl.body.coverUrl, ok.body.coverUrl);
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(!fs.existsSync(file1), 'old cover deleted');

    const me = await s.api('GET', '/api/me', { token: b.token });
    assert.equal(me.body.team.submission.title, fields.title);
    assert.equal((await s.api('GET', '/api/state')).body.counts.submitted, 1);
  });

  test('oversized upload is rejected', async () => {
    const { a } = await setup();
    await s.setSettings({ submissionOpen: true });
    await s.api('POST', '/api/teams/mine/draw', { token: a.token });
    const big = Buffer.concat([makePng(), Buffer.alloc(s.config.uploadMaxMb * 1024 * 1024 + 10)]);
    const r = await s.api('POST', '/api/teams/mine/submission', { token: a.token, form: submitForm({ title: 'x' }, big) });
    assert.equal(r.status, 413);
    assert.equal(r.body.error, 'FILE_TOO_LARGE');
  });

  test('showcase hides scores; judge scoring + totals; results ignore revoked judge', async () => {
    const admin = await s.adminToken();
    const { a } = await setup();
    const p2 = await pair('作者丙', '作者丁', '第二队');
    await s.setSettings({ submissionOpen: true });
    for (const [p, title] of [[a, '作品一'], [p2.a, '作品二']]) {
      await s.api('POST', '/api/teams/mine/draw', { token: p.token });
      const r = await s.api('POST', '/api/teams/mine/submission', { token: p.token, form: submitForm({ title, description: '', demoUrl: '' }, makePng()) });
      assert.equal(r.status, 200);
    }
    assert.deepEqual((await s.api('GET', '/api/showcase')).body, []);
    await s.setSettings({ showcaseOpen: true });
    const sc = (await s.api('GET', '/api/showcase')).body;
    assert.equal(sc.length, 2);
    assert.equal(sc[0].title, '作品一');
    assert.deepEqual(Object.keys(sc[0]).sort(), ['coverUrl', 'demoUrl', 'description', 'keywords', 'members', 'teamId', 'teamName', 'title']);
    assert.ok(!JSON.stringify(sc).match(/score|total/i));

    // judges
    const j1 = (await s.api('POST', '/api/admin/judges', { token: admin, body: { name: '评委一' } })).body;
    const j2 = (await s.api('POST', '/api/admin/judges', { token: admin, body: { name: '评委二' } })).body;
    assert.match(j1.token, /^j_[A-Za-z0-9_-]{24}$/);
    assert.equal(j1.url, `https://example.test/judge/${j1.token}`);
    assert.equal((await s.api('GET', '/api/judge/me', { token: 'j_bad' })).body.error, 'INVALID_JUDGE');
    const jm = (await s.api('GET', '/api/judge/me', { token: j1.token })).body;
    assert.equal(jm.judge.name, '评委一');
    assert.equal(jm.teams.length, 2);
    assert.equal(jm.teams[0].myScores, null);
    const crit = jm.criteria; // weights 30,30,25,15
    const t1 = sc[0].teamId; const t2 = sc[1].teamId;
    const all = (v) => Object.fromEntries(crit.map((c) => [c.id, v]));

    // validation
    assert.equal((await s.api('PUT', `/api/judge/scores/${t1}`, { token: j1.token, body: { scores: { [crit[0].id]: 5 } } })).body.error, 'BAD_SCORES');
    assert.equal((await s.api('PUT', `/api/judge/scores/${t1}`, { token: j1.token, body: { scores: all(7.3) } })).body.error, 'BAD_SCORES');
    assert.equal((await s.api('PUT', `/api/judge/scores/${t1}`, { token: j1.token, body: { scores: all(11) } })).body.error, 'BAD_SCORES');

    const mixed = { [crit[0].id]: 9, [crit[1].id]: 8.5, [crit[2].id]: 7, [crit[3].id]: 10 };
    // 0.9*30 + 0.85*30 + 0.7*25 + 1*15 = 27 + 25.5 + 17.5 + 15 = 85
    const r1 = await s.api('PUT', `/api/judge/scores/${t1}`, { token: j1.token, body: { scores: mixed, comment: '不错' } });
    assert.deepEqual(r1.body, { ok: true, total: 85 });
    assert.equal((await s.api('PUT', `/api/judge/scores/${t2}`, { token: j1.token, body: { scores: all(6) } })).body.total, 60);
    assert.equal((await s.api('PUT', `/api/judge/scores/${t1}`, { token: j2.token, body: { scores: all(5) } })).body.total, 50);
    assert.equal((await s.api('PUT', `/api/judge/scores/${t2}`, { token: j2.token, body: { scores: all(10) } })).body.total, 100);

    const jm2 = (await s.api('GET', '/api/judge/me', { token: j1.token })).body;
    const mine = jm2.teams.find((t) => t.teamId === t1);
    assert.deepEqual(mine.myScores, mixed);
    assert.equal(mine.comment, '不错');

    // both judges: t1 = (85+50)/2 = 67.5 ; t2 = (60+100)/2 = 80
    let res = (await s.api('GET', '/api/admin/results', { token: admin })).body;
    assert.deepEqual(res.rows.map((r) => [r.rank, r.teamId, r.avgTotal, r.judgeCount]), [[1, t2, 80, 2], [2, t1, 67.5, 2]]);
    assert.equal(res.rows[1].perCriterion[crit[0].id], 7);
    assert.equal(res.rows[1].perJudge[j1.id], 85);

    // revoke j2 → only j1 counts: t1 85, t2 60
    await s.api('POST', `/api/admin/judges/${j2.id}/revoke`, { token: admin, body: {} });
    assert.equal((await s.api('GET', '/api/judge/me', { token: j2.token })).body.error, 'INVALID_JUDGE');
    res = (await s.api('GET', '/api/admin/results', { token: admin })).body;
    assert.deepEqual(res.judges.map((j) => j.id), [j1.id]);
    assert.deepEqual(res.rows.map((r) => [r.rank, r.teamId, r.avgTotal, r.judgeCount]), [[1, t1, 85, 1], [2, t2, 60, 1]]);
    const ov = (await s.api('GET', '/api/admin/overview', { token: admin })).body;
    assert.equal(ov.judges.find((j) => j.id === j2.id).revoked, true);
    assert.equal(ov.judges.find((j) => j.id === j2.id).scoredCount, 2); // scores kept

    // CSV export
    const csv = await fetch(`${s.base}/api/admin/export.csv?type=results`, { headers: { authorization: `Bearer ${admin}` } });
    assert.equal(csv.status, 200);
    const bytes = Buffer.from(await csv.arrayBuffer());
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.match(bytes.toString('utf8'), /排名,队名/);
    for (const type of ['participants', 'teams', 'screening']) {
      assert.equal((await fetch(`${s.base}/api/admin/export.csv?type=${type}`, { headers: { authorization: `Bearer ${admin}` } })).status, 200);
    }
  });

  test('screening 1-5 quick scores, average ranking, finalist lock and stage switch', async () => {
    const admin = await s.adminToken();
    const { a } = await setup();
    const p2 = await pair('丙', '丁', '第二队');
    await pair('戊', '己', '未提交队');
    await s.setSettings({ submissionOpen: true });
    for (const [p, title] of [[a, '作品A'], [p2.a, '作品B']]) {
      await s.api('POST', '/api/teams/mine/draw', { token: p.token });
      await s.api('POST', '/api/teams/mine/submission', { token: p.token, form: submitForm({ title, description: 'desc', demoUrl: '' }, makePng()) });
    }
    const j1 = (await s.api('POST', '/api/admin/judges', { token: admin, body: { name: '初筛评委1' } })).body;
    const j2 = (await s.api('POST', '/api/admin/judges', { token: admin, body: { name: '初筛评委2' } })).body;

    // Default stage is screening → only submitted teams appear
    const jm = (await s.api('GET', '/api/judge/me', { token: j1.token })).body;
    assert.equal(jm.stage, 'screening');
    assert.equal(jm.teams.length, 2);
    const [t1, t2] = jm.teams.map((x) => x.teamId);

    // Validation
    assert.equal((await s.api('PUT', `/api/judge/screenings/${t1}`, { token: j1.token, body: { score: 6 } })).body.error, 'BAD_SCORE');
    assert.equal((await s.api('PUT', `/api/judge/screenings/${t1}`, { token: j1.token, body: { score: 0 } })).body.error, 'BAD_SCORE');
    assert.equal((await s.api('PUT', `/api/judge/screenings/${t1}`, { token: j1.token, body: { score: 3.5 } })).body.error, 'BAD_SCORE');

    // j1: t1=5, t2=3; j2: t1=4, t2=2 -> t1 avg 4.5 (total 9, 1 five), t2 avg 2.5 (total 5, 0 fives)
    await s.api('PUT', `/api/judge/screenings/${t1}`, { token: j1.token, body: { score: 5 } });
    await s.api('PUT', `/api/judge/screenings/${t2}`, { token: j1.token, body: { score: 3 } });
    await s.api('PUT', `/api/judge/screenings/${t1}`, { token: j2.token, body: { score: 4 } });
    await s.api('PUT', `/api/judge/screenings/${t2}`, { token: j2.token, body: { score: 2 } });

    const scr = (await s.api('GET', '/api/admin/screening', { token: admin })).body;
    assert.deepEqual(scr.rows.map((r) => [r.teamId, r.avgScore, r.totalPoints, r.highCount, r.voteCount]), [
      [t1, 4.5, 9, 1, 2],
      [t2, 2.5, 5, 0, 2],
    ]);

    // Lock only t1 as finalist and switch to finals mode
    const fin = await s.api('PUT', '/api/admin/finalists', { token: admin, body: { teamIds: [t1] } });
    assert.deepEqual(fin.body.finalists, [t1]);
    await s.setSettings({ judgeStage: 'finals' });

    const jmFinals = (await s.api('GET', '/api/judge/me', { token: j1.token })).body;
    assert.equal(jmFinals.stage, 'finals');
    assert.deepEqual(jmFinals.teams.map((x) => x.teamId), [t1]);
  });
});

describe('admin', () => {
  test('login, bad password, rate limit, auth required', async () => {
    assert.equal((await s.api('GET', '/api/admin/overview')).status, 401);
    const bad = await s.api('POST', '/api/admin/login', { body: { password: 'wrong' } });
    assert.equal(bad.status, 401);
    assert.equal(bad.body.error, 'BAD_PASSWORD');
    const tok = await s.adminToken();
    assert.match(tok, /^a_/);
    assert.equal((await s.api('GET', '/api/admin/overview', { token: tok })).status, 200);
    let last;
    for (let i = 0; i < 10; i++) last = await s.api('POST', '/api/admin/login', { body: { password: 'wrong' } });
    assert.equal(last.status, 429);
    assert.equal(last.body.error, 'RATE_LIMITED');
  });

  test('criteria weight validation and replacement drops scores of removed criteria', async () => {
    const admin = await s.adminToken();
    const ov = (await s.api('GET', '/api/admin/overview', { token: admin })).body;
    const bad = await s.api('PUT', '/api/admin/criteria', { token: admin, body: ov.criteria.map((c) => ({ ...c, weight: 20 })) });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error, 'BAD_WEIGHTS');
    const frac = await s.api('PUT', '/api/admin/criteria', { token: admin, body: [{ nameZh: 'a', weight: 50.5 }, { nameZh: 'b', weight: 49.5 }] });
    assert.equal(frac.body.error, 'BAD_WEIGHTS');
    const next = [{ ...ov.criteria[0], weight: 60 }, { nameZh: '新维度', nameEn: 'New', weight: 40 }];
    const ok = await s.api('PUT', '/api/admin/criteria', { token: admin, body: next });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.length, 2);
    assert.equal(ok.body[0].id, ov.criteria[0].id);
    assert.equal(ok.body[1].nameZh, '新维度');
  });

  test('keywords CRUD, bulk, in-use protection', async () => {
    const admin = await s.adminToken();
    const k = await s.api('POST', '/api/admin/keywords', { token: admin, body: { category: 'twist', zh: '必须离线', en: 'Offline only' } });
    assert.equal(k.body.active, true);
    const bulk = await s.api('POST', '/api/admin/keywords/bulk', { token: admin, body: { category: 'scene', lines: '操场|Playground\n\n实验室｜Lab\n食堂|Canteen' } });
    assert.deepEqual(bulk.body.map((x) => x.en), ['Playground', 'Lab']); // duplicate 食堂 skipped
    const off = await s.api('PATCH', `/api/admin/keywords/${k.body.id}`, { token: admin, body: { active: false } });
    assert.equal(off.body.active, false);
    assert.ok(!(await s.api('GET', '/api/keywords')).body.twist.some((x) => x.id === k.body.id));
    assert.equal((await s.api('DELETE', `/api/admin/keywords/${k.body.id}`, { token: admin })).body.ok, true);

    const p = await s.checkin(); await team(p);
    await s.setSettings({ drawOpen: true });
    const d = (await s.api('POST', '/api/teams/mine/draw', { token: p.token })).body;
    const inUse = await s.api('DELETE', `/api/admin/keywords/${d.scene.id}`, { token: admin });
    assert.equal(inUse.status, 409);
    assert.equal(inUse.body.error, 'KEYWORD_IN_USE');
  });

  test('redraw clears keywords and broadcasts; captain can draw again', async () => {
    const admin = await s.adminToken();
    const p = await s.checkin(); const t = await team(p);
    await s.setSettings({ drawOpen: true });
    await s.api('POST', '/api/teams/mine/draw', { token: p.token });
    const sse = await collectEvents(s.base, ['redraw']);
    assert.equal((await s.api('POST', `/api/admin/teams/${t.id}/redraw`, { token: admin })).body.ok, true);
    const ev = (await sse.done()).find((e) => e.event === 'redraw');
    assert.deepEqual(ev.data, { teamId: t.id });
    assert.equal((await s.api('GET', '/api/teams')).body[0].keywords, null);
    assert.equal((await s.api('POST', '/api/teams/mine/draw', { token: p.token })).status, 200);
  });

  test('admin team ops: remove/add member, captain change, delete participant', async () => {
    const admin = await s.adminToken();
    const { a, b, teamId } = await pair('甲', '乙');
    await s.setSettings({ drawOpen: true });
    await s.api('POST', '/api/teams/mine/draw', { token: a.token });
    // force-remove ignores the draw lock; captain removed → b takes over
    const t = await s.api('POST', `/api/admin/teams/${teamId}/remove-member`, { token: admin, body: { participantId: a.id } });
    assert.equal(t.body.captainId, b.id);
    const add = await s.api('POST', `/api/admin/teams/${teamId}/add-member`, { token: admin, body: { participantId: a.id } });
    assert.equal(add.body.members.length, 2);
    const c = await s.checkin();
    assert.equal((await s.api('POST', `/api/admin/teams/${teamId}/add-member`, { token: admin, body: { participantId: c.id } })).body.error, 'TEAM_FULL');
    const cap = await s.api('PATCH', `/api/admin/teams/${teamId}`, { token: admin, body: { captainId: a.id, name: '改名' } });
    assert.equal(cap.body.captainId, a.id);
    assert.equal(cap.body.name, '改名');
    const pp = await s.api('PATCH', `/api/admin/participants/${c.id}`, { token: admin, body: { major: '新专业', skills: ['后端'] } });
    assert.equal(pp.body.major, '新专业');
    await s.api('DELETE', `/api/admin/participants/${a.id}`, { token: admin });
    const team1 = (await s.api('GET', '/api/teams')).body[0];
    assert.equal(team1.captainId, b.id);
    assert.equal(team1.members.length, 1);
    assert.equal((await s.api('GET', '/api/me', { token: a.token })).status, 401);
    await s.api('DELETE', `/api/admin/teams/${teamId}`, { token: admin });
    assert.equal((await s.api('GET', '/api/teams')).body.length, 0);
    assert.equal((await s.api('GET', '/api/me', { token: b.token })).body.team, null);
  });

  test('reset clears event data, keeps keywords/criteria, optionally judges', async () => {
    const admin = await s.adminToken();
    const { a } = await pair('甲', '乙');
    await s.setSettings({ drawOpen: true, submissionOpen: true, checkinOpen: false });
    await s.api('POST', '/api/teams/mine/draw', { token: a.token });
    const sub = await s.api('POST', '/api/teams/mine/submission', { token: a.token, form: submitForm({ title: 't' }, makePng()) });
    await s.api('POST', '/api/admin/judges', { token: admin, body: { name: 'J' } });
    assert.equal((await s.api('POST', '/api/admin/reset', { token: admin, body: { confirm: 'nope' } })).body.error, 'CONFIRM_REQUIRED');

    const sse = await collectEvents(s.base, ['reset']);
    assert.equal((await s.api('POST', '/api/admin/reset', { token: admin, body: { confirm: 'RESET' } })).body.ok, true);
    assert.ok((await sse.done()).some((e) => e.event === 'reset'));
    const st = (await s.api('GET', '/api/state')).body;
    assert.deepEqual(st.counts, { participants: 0, teams: 0, drawn: 0, submitted: 0 });
    assert.equal(st.settings.checkinOpen, true);
    assert.equal(st.settings.drawOpen, false);
    assert.equal((await s.api('GET', '/api/me', { token: a.token })).status, 401);
    assert.ok(!fs.existsSync(path.join(s.config.uploadsDir, path.basename(sub.body.coverUrl))));
    let ov = (await s.api('GET', '/api/admin/overview', { token: admin })).body;
    assert.equal(ov.judges.length, 1); // kept by default
    assert.equal(ov.criteria.length, 4);
    assert.equal((await s.api('GET', '/api/keywords')).body.scene.length, 3);

    await s.api('POST', '/api/admin/reset', { token: admin, body: { confirm: 'RESET', keepJudges: false } });
    ov = (await s.api('GET', '/api/admin/overview', { token: admin })).body;
    assert.equal(ov.judges.length, 0);
  });
});

describe('cache + sse throttling', () => {
  test('public list reflects mutation immediately (cache invalidated)', async () => {
    assert.equal((await s.api('GET', '/api/participants')).body.length, 0);
    await s.checkin();
    assert.equal((await s.api('GET', '/api/participants')).body.length, 1);
    await s.checkin();
    assert.equal((await s.api('GET', '/api/participants')).body.length, 2);
  });

  test('participants events are throttled', async () => {
    const sse = await collectEvents(s.base, ['__never__'], 1200);
    await new Promise((r) => setTimeout(r, 50));
    for (let i = 0; i < 8; i++) await s.checkin();
    const events = await sse.done();
    const n = events.filter((e) => e.event === 'participants').length;
    assert.ok(n >= 1 && n <= 3, `got ${n} participants events`);
  });
});
