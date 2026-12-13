// In-browser stand-in for the Fastify backend. The real store.js runs unchanged on top of
// sql.js (SQLite in WebAssembly); routes below mirror server/src/routes/*.js. Every visitor
// gets a private copy of the fictional dataset, saved to localStorage, never sent anywhere.
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { SCHEMA } from './schema.js';
import { createStore, CATEGORIES } from './store.js';
import { wrap } from './sqlite.js';
import { ApiError, fail, newId, str, skillsList, demoUrl, toCsv } from './util.js';
import keywords from '../../../server/seed/keywords.json';
import criteria from '../../../server/seed/criteria.json';
import { seedMock, DEMO_JUDGE_TOKEN } from '../../../mock/seed.js';

export const DEMO_ADMIN_PASSWORD = 'demo';
export { DEMO_JUDGE_TOKEN };
const LS_KEY = 'hk.demo.db.v1';

// ------------------------------------------------------------------ event bus (fake SSE)
const listeners = new Set();
export const bus = {
  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  emit(event, data = {}) {
    // async, like a network push, so callers finish their own state updates first
    setTimeout(() => { for (const fn of listeners) fn(event, data); }, 30);
  },
};

// ------------------------------------------------------------------ boot
let state = null; // { db, store }
let saveTimer = 0;

function persist() {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    try {
      const bytes = state.db.raw.export();
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      localStorage.setItem(LS_KEY, btoa(bin));
    } catch { /* quota or private mode: the demo still works for this tab */ }
  }, 300);
}

let SQL = null;
async function open(fresh) {
  SQL = SQL || await initSqlJs({ locateFile: () => wasmUrl });
  let raw = null;
  if (!fresh) {
    try {
      const b64 = localStorage.getItem(LS_KEY);
      if (b64) raw = new SQL.Database(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
    } catch { raw = null; }
  }
  const isNew = !raw;
  raw = raw || new SQL.Database();
  const db = wrap(raw, () => persist());
  db.exec(SCHEMA);
  state = { db, store: null };
  if (isNew) { db.transaction(() => seedMock(db, { keywords, criteria, newId }))(); }
  state.store = createStore(db, { uploadsDir: '/uploads', publicBaseUrl: window.location.origin });
  if (isNew) persist();
}

let ready = null;
export const whenReady = () => (ready = ready || open(false));

/** Wipe this browser's sandbox and start again from the fictional dataset. */
export async function resetDemo() {
  try { localStorage.removeItem(LS_KEY); } catch { /* ignore */ }
  ready = open(true);
  await ready;
}

// ------------------------------------------------------------------ interpreter (no live audio in the demo)
function interpretPublic(store) {
  const cfg = store.getInterpretConfig();
  return { live: false, connected: false, sourceLang: cfg.sourceLang, targetLang: cfg.targetLang, lines: store.listInterpretLines(300), draft: null };
}
function interpretAdmin(store) {
  const cfg = store.getInterpretConfig();
  const lines = store.listInterpretLines(300);
  return {
    live: false, connected: false, taskStarted: false, hasApiKey: false, maskedKey: '',
    baseUrl: cfg.baseUrl, model: cfg.model, glossary: cfg.glossary, replacements: cfg.replacements,
    sourceLang: cfg.sourceLang, targetLang: cfg.targetLang,
    lastError: '演示版不连接实时同传服务，可以用下方“手动推送”体验字幕效果。',
    lineCount: lines.length, recentLines: lines.slice(-6), draft: null,
  };
}

// ------------------------------------------------------------------ routes
const routes = [];
const route = (method, pattern, handler, guard) => {
  const keys = [];
  const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; })}$`);
  routes.push({ method, re, keys, handler, guard });
};

const auth = {
  p(req, store) {
    const t = req.bearer;
    const p = t.startsWith('p_') ? store.participantByToken(t) : null;
    if (!p) throw fail(401, 'UNAUTHORIZED', '登录状态已失效，请重新签到或找回身份');
    req.participant = p;
  },
  j(req, store) {
    const t = req.bearer;
    const j = t.startsWith('j_') ? store.judgeByToken(t) : null;
    if (!j) throw fail(401, 'INVALID_JUDGE', '评委链接无效或已作废');
    req.judge = j;
  },
  a(req, store) {
    const t = req.bearer;
    if (!t.startsWith('a_') || !store.adminSessionValid(t)) throw fail(401, 'UNAUTHORIZED', '管理员登录已失效，请重新登录');
  },
};

const S = () => state.store;
const settings = () => S().getSettings();
const requireTeaming = () => { if (!settings().teamingOpen) throw fail(403, 'TEAMING_CLOSED', '组队通道已关闭'); };
const teamsChanged = () => { bus.emit('teams'); bus.emit('participants'); };

// public
route('GET', '/api/state', () => ({ settings: settings(), counts: S().counts() }));
route('GET', '/api/interpret', () => interpretPublic(S()));
route('GET', '/api/keywords', () => S().listKeywordsActive());
route('GET', '/api/participants', () => S().listParticipants());
route('GET', '/api/teams', () => S().listTeams());
route('GET', '/api/showcase', () => ((settings().screenMode === 'showcase' || settings().showcaseOpen) ? S().showcase() : []));
route('GET', '/api/draws/recent', () => S().recentDraws());
route('POST', '/api/checkin', ({ body: b }) => {
  if (!settings().checkinOpen) throw fail(403, 'CHECKIN_CLOSED', '签到通道已关闭');
  const out = S().checkin({
    name: str(b.name, '姓名', 20, { required: true }),
    major: str(b.major, '专业', 30, { required: true }),
    className: str(b.className, '班级', 30, { required: true }),
    skills: skillsList(b.skills),
  });
  bus.emit('participants');
  return out;
});
route('POST', '/api/resume', ({ body: b }) => S().resume(str(b.name, '姓名', 20, { required: true }), str(b.className, '班级', 30, { required: true })));
route('GET', '/api/me', (req) => S().me(req.participant.id), 'p');
route('POST', '/api/teams', (req) => {
  requireTeaming();
  const team = S().createTeam(req.participant.id, str(req.body.name, '队名', 20, { required: true }));
  teamsChanged();
  return team;
}, 'p');
route('PATCH', '/api/teams/mine', (req) => {
  const t = S().captainTeam(req.participant.id);
  const team = S().renameTeam(t.id, str(req.body.name, '队名', 20, { required: true }));
  teamsChanged();
  return team;
}, 'p');
route('POST', '/api/teams/mine/leave', (req) => { requireTeaming(); S().leave(req.participant.id); teamsChanged(); return { ok: true }; }, 'p');
route('POST', '/api/invites', (req) => {
  requireTeaming();
  const inv = S().invite(req.participant.id, str(req.body.toId, '被邀请人', 64, { required: true }));
  bus.emit('teams');
  autoAccept(inv);
  return inv;
}, 'p');
route('POST', '/api/invites/:id/accept', (req) => { requireTeaming(); const out = S().acceptInvite(req.participant.id, req.params.id); teamsChanged(); return out; }, 'p');
route('POST', '/api/invites/:id/decline', (req) => { S().declineInvite(req.participant.id, req.params.id); bus.emit('teams'); return { ok: true }; }, 'p');
route('DELETE', '/api/invites/:id', (req) => { S().cancelInvite(req.participant.id, req.params.id); bus.emit('teams'); return { ok: true }; }, 'p');
route('POST', '/api/teams/mine/draw', (req) => {
  const t = S().captainTeam(req.participant.id);
  if (!settings().drawOpen) throw fail(403, 'DRAW_CLOSED', '抽题尚未开放');
  const { result, event } = S().draw(t.id);
  bus.emit('draw', event);
  bus.emit('teams');
  return result;
}, 'p');
route('POST', '/api/teams/mine/submission', async (req) => {
  const t = S().captainTeam(req.participant.id);
  if (!settings().submissionOpen) throw fail(403, 'SUBMISSION_CLOSED', '作品提交通道未开放');
  if (!t.drawn_at) throw fail(409, 'NOT_DRAWN', '请先抽题再提交作品');
  const form = req.form;
  const file = form.get('cover');
  const data = {
    title: str(form.get('title'), '作品名', 30, { required: true }),
    description: str(form.get('description'), '简介', 300),
    demoUrl: demoUrl(form.get('demoUrl')),
  };
  let dataUrl = null;
  if (file && typeof file !== 'string' && file.size) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw fail(400, 'BAD_IMAGE', '封面只支持 JPG / PNG / WebP 图片');
    dataUrl = await shrinkImage(file);
  }
  S().saveSubmission(t.id, data, dataUrl ? new Uint8Array(1) : null, 'webp');
  if (dataUrl) state.db.prepare('UPDATE submissions SET cover_url = ? WHERE team_id = ?').run(dataUrl, t.id);
  bus.emit('submission', { teamId: t.id });
  bus.emit('teams');
  return S().getSubmission(t.id);
}, 'p');

// judge
route('GET', '/api/judge/me', (req) => S().judgeMe(req.judge), 'j');
route('PUT', '/api/judge/scores/:teamId', (req) => {
  const b = req.body;
  const comment = b.comment === undefined ? undefined : str(b.comment, '评语', 500);
  return { ok: true, total: S().saveScores(req.judge.id, req.params.teamId, b.scores, comment) };
}, 'j');

// admin
route('POST', '/api/admin/login', ({ body }) => {
  if ((typeof body.password === 'string' ? body.password : '') !== DEMO_ADMIN_PASSWORD) throw fail(401, 'BAD_PASSWORD', `密码错误（演示版密码是 ${DEMO_ADMIN_PASSWORD}）`);
  return { token: S().createAdminSession() };
});
const cat = (v) => { if (!CATEGORIES.includes(v)) throw fail(400, 'BAD_REQUEST', '关键词类别不正确'); return v; };
route('GET', '/api/admin/overview', () => ({
  settings: S().getSettings(), counts: S().counts(), participants: S().listParticipants(),
  teams: S().listTeams(true), judges: S().judges(), criteria: S().criteria(),
}), 'a');
route('PATCH', '/api/admin/settings', ({ body }) => { const s = S().updateSettings(body); bus.emit('settings', s); return s; }, 'a');
route('GET', '/api/admin/keywords', () => S().keywordsAdmin(), 'a');
route('POST', '/api/admin/keywords', ({ body: b }) => {
  const zh = str(b.zh, '中文关键词', 40, { required: true });
  const [k] = S().addKeywords(cat(b.category), [{ zh, en: str(b.en, '英文关键词', 80) }]);
  if (!k) throw fail(409, 'DUPLICATE', '该关键词已存在');
  return k;
}, 'a');
route('POST', '/api/admin/keywords/bulk', ({ body: b }) => {
  const category = cat(b.category);
  const items = String(b.lines ?? '').split(/\r?\n/).map((line) => {
    const [zh, ...rest] = line.split(/[|｜]/);
    return { zh: (zh ?? '').trim(), en: rest.join('|').trim() };
  }).filter((i) => i.zh);
  for (const i of items) { str(i.zh, '中文关键词', 40); str(i.en, '英文关键词', 80); }
  return S().addKeywords(category, items);
}, 'a');
route('PATCH', '/api/admin/keywords/:id', ({ body: b, params }) => {
  const patch = {};
  if (b.zh !== undefined) patch.zh = str(b.zh, '中文关键词', 40, { required: true });
  if (b.en !== undefined) patch.en = str(b.en, '英文关键词', 80);
  if (b.active !== undefined) patch.active = !!b.active;
  return S().updateKeyword(params.id, patch);
}, 'a');
route('DELETE', '/api/admin/keywords/:id', ({ params }) => { S().deleteKeyword(params.id); return { ok: true }; }, 'a');
route('PUT', '/api/admin/criteria', ({ body: list }) => {
  if (!Array.isArray(list) || list.length === 0) throw fail(400, 'BAD_REQUEST', '至少需要一个评分维度');
  const clean = list.map((c) => {
    const weight = Number(c?.weight);
    if (!Number.isInteger(weight) || weight < 0 || weight > 100) throw fail(400, 'BAD_WEIGHTS', '权重必须是 0–100 的整数');
    return {
      id: typeof c.id === 'string' ? c.id : null,
      nameZh: str(c.nameZh, '维度中文名', 30, { required: true }), nameEn: str(c.nameEn, '维度英文名', 60),
      descZh: str(c.descZh, '维度中文说明', 200), descEn: str(c.descEn, '维度英文说明', 400), weight,
    };
  });
  const sum = clean.reduce((s, c) => s + c.weight, 0);
  if (sum !== 100) throw fail(400, 'BAD_WEIGHTS', `权重总和必须为 100（当前 ${sum}）`);
  return S().replaceCriteria(clean);
}, 'a');
route('POST', '/api/admin/judges', ({ body }) => S().createJudge(str(body.name, '评委姓名', 20, { required: true })), 'a');
route('POST', '/api/admin/judges/:id/revoke', ({ body, params }) => { S().revokeJudge(params.id, !!body.dropScores); return { ok: true }; }, 'a');
route('GET', '/api/admin/results', () => S().computeResults(), 'a');
route('PATCH', '/api/admin/participants/:id', ({ body: b, params }) => {
  const patch = {};
  if (b.name !== undefined) patch.name = str(b.name, '姓名', 20, { required: true });
  if (b.major !== undefined) patch.major = str(b.major, '专业', 30, { required: true });
  if (b.className !== undefined) patch.className = str(b.className, '班级', 30, { required: true });
  if (b.skills !== undefined) patch.skills = skillsList(b.skills);
  const p = S().updateParticipant(params.id, patch);
  teamsChanged();
  return p;
}, 'a');
route('DELETE', '/api/admin/participants/:id', ({ params }) => { S().deleteParticipant(params.id); teamsChanged(); return { ok: true }; }, 'a');
route('PATCH', '/api/admin/teams/:id', ({ body: b, params }) => {
  const team = S().adminUpdateTeam(params.id, {
    name: b.name !== undefined ? str(b.name, '队名', 20, { required: true }) : undefined,
    captainId: typeof b.captainId === 'string' ? b.captainId : undefined,
  });
  teamsChanged();
  return team;
}, 'a');
route('POST', '/api/admin/teams/:id/remove-member', ({ body, params }) => { const t = S().adminRemoveMember(params.id, String(body.participantId ?? '')); teamsChanged(); return t ?? { ok: true }; }, 'a');
route('POST', '/api/admin/teams/:id/add-member', ({ body, params }) => { const t = S().adminAddMember(params.id, String(body.participantId ?? '')); teamsChanged(); return t; }, 'a');
route('POST', '/api/admin/teams/:id/redraw', ({ params }) => { S().redraw(params.id); bus.emit('redraw', { teamId: params.id }); bus.emit('teams'); return { ok: true }; }, 'a');
route('DELETE', '/api/admin/teams/:id', ({ params }) => { S().adminDeleteTeam(params.id); teamsChanged(); bus.emit('submission', { teamId: params.id }); return { ok: true }; }, 'a');
route('DELETE', '/api/admin/submissions/:teamId', ({ params }) => { S().deleteSubmission(params.teamId); bus.emit('submission', { teamId: params.teamId }); bus.emit('teams'); return { ok: true }; }, 'a');
route('POST', '/api/admin/reset', ({ body: b }) => {
  if (b.confirm !== 'RESET') throw fail(400, 'CONFIRM_REQUIRED', '请输入 RESET 确认重置');
  S().reset(b.keepJudges !== false);
  bus.emit('reset', {});
  bus.emit('settings', S().getSettings());
  return { ok: true };
}, 'a');
route('GET', '/api/admin/export.csv', ({ query }) => {
  const type = query.get('type');
  const fmtTime = (ms) => (ms ? new Date(ms).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '');
  const kw = (k) => (k ? `${k.zh} / ${k.en}` : '');
  let rows;
  if (type === 'participants') {
    rows = [['姓名', '专业', '班级', '擅长', '队伍', '签到时间']];
    for (const p of S().listParticipants()) rows.push([p.name, p.major, p.className, p.skills.join('、'), p.teamName ?? '', fmtTime(p.createdAt)]);
  } else if (type === 'teams') {
    rows = [['队名', '队长', '队员', '主题领域', '产品玩法', '风格与加分', '抽题时间', '作品名', '简介', 'Demo 链接', '提交时间']];
    for (const t of S().listTeams(true)) {
      const s = t.submission;
      rows.push([t.name, t.members.find((m) => m.isCaptain)?.name ?? '', t.members.map((m) => m.name).join('、'),
        kw(t.keywords?.scene), kw(t.keywords?.action), kw(t.keywords?.twist), fmtTime(t.keywords?.drawnAt),
        s?.title ?? '', s?.description ?? '', s?.demoUrl ?? '', fmtTime(s?.updatedAt)]);
    }
  } else if (type === 'results') {
    const res = S().computeResults();
    rows = [['排名', '队名', '作品名', '队员', '有效评委数', '平均总分', ...res.criteria.map((c) => `${c.nameZh}(${c.weight}%)`), ...res.judges.map((j) => `评委:${j.name}`)]];
    for (const row of res.rows) {
      rows.push([row.rank, row.teamName, row.title, row.members.join('、'), row.judgeCount, row.avgTotal,
        ...res.criteria.map((c) => row.perCriterion[c.id]), ...res.judges.map((j) => row.perJudge[j.id] ?? '')]);
    }
  } else {
    throw fail(400, 'BAD_REQUEST', 'type 必须是 participants、teams 或 results');
  }
  return new Response(toCsv(rows), { headers: { 'Content-Type': 'text/csv; charset=utf-8' } });
}, 'a');
route('GET', '/api/admin/interpret', () => interpretAdmin(S()), 'a');
route('PATCH', '/api/admin/interpret/config', ({ body: b }) => {
  const { apiKey: _ignored, ...rest } = b; // never store a key in the demo
  S().setInterpretConfig(rest);
  return interpretAdmin(S());
}, 'a');
route('POST', '/api/admin/interpret/start', () => interpretAdmin(S()), 'a');
route('POST', '/api/admin/interpret/stop', () => interpretAdmin(S()), 'a');
route('POST', '/api/admin/interpret/audio', () => ({ ok: false, live: false, lastError: '演示版不处理音频' }), 'a');
route('POST', '/api/admin/interpret/manual', ({ body: b }) => {
  const source = str(b.source, '原文', 500);
  const translation = str(b.translation, '译文', 500);
  if (!source && !translation) throw fail(400, 'BAD_REQUEST', '请填写原文或译文');
  const line = S().addInterpretLine({ source, translation, createdAt: Date.now() });
  bus.emit('interpret_line', line);
  return line;
}, 'a');
route('DELETE', '/api/admin/interpret/lines', () => { S().clearInterpretLines(); bus.emit('interpret_clear', {}); return { ok: true }; }, 'a');

// ------------------------------------------------------------------ demo touches
/** Fictional teammates accept a visitor's invite after a moment, so the flow can be completed solo. */
function autoAccept(inv) {
  setTimeout(() => {
    try {
      const target = state.db.prepare('SELECT token FROM participants WHERE id = ?').get(inv.toId);
      if (!target || !String(target.token).startsWith('p_demo_')) return;
      S().acceptInvite(inv.toId, inv.id);
      teamsChanged();
    } catch { /* invite no longer valid: fine */ }
  }, 2500);
}

async function shrinkImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const scale = Math.min(1, 960 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/webp', 0.8);
  } catch {
    throw fail(400, 'BAD_IMAGE', '封面只支持 JPG / PNG / WebP 图片');
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ------------------------------------------------------------------ dispatch
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** @param {string} method @param {string} url @param {{ authorization?: string, body?: any, form?: FormData }} opts */
export async function handle(method, url, { authorization = '', body, form } = {}) {
  await whenReady();
  const u = new URL(url, window.location.origin);
  const r = routes.find((x) => x.method === method && x.re.test(u.pathname));
  if (!r) return json(404, { error: 'NOT_FOUND', message: '接口不存在' });
  const m = u.pathname.match(r.re);
  const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
  const bearer = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  const req = { params, query: u.searchParams, body: body ?? {}, form, bearer };
  try {
    if (r.guard) auth[r.guard](req, S());
    const out = await r.handler(req);
    if (out instanceof Response) return out;
    return out === undefined ? new Response(null, { status: 204 }) : json(200, out);
  } catch (err) {
    if (err instanceof ApiError) return json(err.status, { error: err.code, message: err.message });
    console.error('[demo]', err);
    return json(500, { error: 'INTERNAL', message: '演示后端出错了，可以点右下角“重置演示”再试' });
  }
}
