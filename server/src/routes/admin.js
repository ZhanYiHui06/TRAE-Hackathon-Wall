import { CATEGORIES } from '../store.js';
import { fail, str, skillsList, safeEqual, toCsv } from '../util.js';

/** @param {import('fastify').FastifyInstance} app @param {any} ctx */
export default async function adminRoutes(app, { store, bus, auth, config, interpret }) {
  // ---- login with naive per-IP rate limit (10 attempts / minute)
  /** @type {Map<string, { n: number, reset: number }>} */
  const attempts = new Map();
  app.post('/api/admin/login', async (req) => {
    const now = Date.now();
    const a = attempts.get(req.ip);
    if (!a || a.reset < now) attempts.set(req.ip, { n: 1, reset: now + 60_000 });
    else if (++a.n > 10) throw fail(429, 'RATE_LIMITED', '尝试次数过多，请一分钟后再试');
    if (attempts.size > 5000) for (const [ip, v] of attempts) if (v.reset < now) attempts.delete(ip);

    if (!config.adminPassword) throw fail(503, 'ADMIN_DISABLED', '服务器未配置管理员密码');
    const pw = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!safeEqual(pw, config.adminPassword)) throw fail(401, 'BAD_PASSWORD', '密码错误');
    return { token: store.createAdminSession() };
  });

  // everything below requires an admin token
  app.register(async (r) => {
    r.addHook('preHandler', auth.admin);
    const teamsChanged = () => { bus.emit('teams'); bus.emit('participants'); };
    const cat = (v) => {
      if (!CATEGORIES.includes(v)) throw fail(400, 'BAD_REQUEST', '关键词类别不正确');
      return v;
    };

    r.get('/api/admin/overview', async () => ({
      settings: store.getSettings(),
      counts: store.counts(),
      participants: store.listParticipants(),
      teams: store.listTeams(true),
      judges: store.judges(),
      criteria: store.criteria(),
      finalists: store.getFinalists(),
    }));

    r.patch('/api/admin/settings', async (req) => {
      const s = store.updateSettings(req.body ?? {});
      bus.emit('settings', s);
      return s;
    });

    // ---- keywords
    r.get('/api/admin/keywords', async () => store.keywordsAdmin());
    r.post('/api/admin/keywords', async (req) => {
      const b = req.body ?? {};
      const zh = str(b.zh, '中文关键词', 40, { required: true });
      const [k] = store.addKeywords(cat(b.category), [{ zh, en: str(b.en, '英文关键词', 80) }]);
      if (!k) throw fail(409, 'DUPLICATE', '该关键词已存在');
      return k;
    });
    r.post('/api/admin/keywords/bulk', async (req) => {
      const b = req.body ?? {};
      const category = cat(b.category);
      const items = String(b.lines ?? '').split(/\r?\n/).map((line) => {
        const [zh, ...rest] = line.split(/[|｜]/);
        return { zh: (zh ?? '').trim(), en: rest.join('|').trim() };
      }).filter((i) => i.zh);
      for (const i of items) { str(i.zh, '中文关键词', 40); str(i.en, '英文关键词', 80); }
      return store.addKeywords(category, items);
    });
    r.patch('/api/admin/keywords/:id', async (req) => {
      const b = req.body ?? {};
      const patch = {};
      if (b.zh !== undefined) patch.zh = str(b.zh, '中文关键词', 40, { required: true });
      if (b.en !== undefined) patch.en = str(b.en, '英文关键词', 80);
      if (b.active !== undefined) patch.active = !!b.active;
      return store.updateKeyword(req.params.id, patch);
    });
    r.delete('/api/admin/keywords/:id', async (req) => {
      store.deleteKeyword(req.params.id);
      return { ok: true };
    });

    // ---- criteria
    r.put('/api/admin/criteria', async (req) => {
      const list = req.body;
      if (!Array.isArray(list) || list.length === 0) throw fail(400, 'BAD_REQUEST', '至少需要一个评分维度');
      const clean = list.map((c) => {
        const weight = Number(c?.weight);
        if (!Number.isInteger(weight) || weight < 0 || weight > 100) throw fail(400, 'BAD_WEIGHTS', '权重必须是 0–100 的整数');
        return {
          id: typeof c.id === 'string' ? c.id : null,
          nameZh: str(c.nameZh, '维度中文名', 30, { required: true }),
          nameEn: str(c.nameEn, '维度英文名', 60),
          descZh: str(c.descZh, '维度中文说明', 200),
          descEn: str(c.descEn, '维度英文说明', 400),
          weight,
        };
      });
      const sum = clean.reduce((s, c) => s + c.weight, 0);
      if (sum !== 100) throw fail(400, 'BAD_WEIGHTS', `权重总和必须为 100（当前 ${sum}）`);
      return store.replaceCriteria(clean);
    });

    // ---- judges
    r.post('/api/admin/judges', async (req) => store.createJudge(str(req.body?.name, '评委姓名', 20, { required: true })));
    r.post('/api/admin/judges/:id/revoke', async (req) => {
      store.revokeJudge(req.params.id, !!req.body?.dropScores);
      return { ok: true };
    });
    r.get('/api/admin/results', async () => store.computeResults());
    r.get('/api/admin/screening', async () => store.computeScreeningResults());
    r.put('/api/admin/finalists', async (req) => {
      const ids = Array.isArray(req.body?.teamIds) ? req.body.teamIds.map((x) => String(x)) : null;
      if (!ids) throw fail(400, 'BAD_REQUEST', 'teamIds 必须是数组');
      const finalists = store.setFinalists(ids);
      bus.emit('settings', store.getSettings());
      return { finalists };
    });

    // ---- participants
    r.patch('/api/admin/participants/:id', async (req) => {
      const b = req.body ?? {};
      const patch = {};
      if (b.name !== undefined) patch.name = str(b.name, '姓名', 20, { required: true });
      if (b.major !== undefined) patch.major = str(b.major, '专业', 30, { required: true });
      if (b.className !== undefined) patch.className = str(b.className, '班级', 30, { required: true });
      if (b.skills !== undefined) patch.skills = skillsList(b.skills);
      const p = store.updateParticipant(req.params.id, patch);
      teamsChanged();
      return p;
    });
    r.delete('/api/admin/participants/:id', async (req) => {
      store.deleteParticipant(req.params.id);
      teamsChanged();
      return { ok: true };
    });

    // ---- teams
    r.patch('/api/admin/teams/:id', async (req) => {
      const b = req.body ?? {};
      const team = store.adminUpdateTeam(req.params.id, {
        name: b.name !== undefined ? str(b.name, '队名', 20, { required: true }) : undefined,
        captainId: typeof b.captainId === 'string' ? b.captainId : undefined,
      });
      teamsChanged();
      return team;
    });
    r.post('/api/admin/teams/:id/remove-member', async (req) => {
      const team = store.adminRemoveMember(req.params.id, String(req.body?.participantId ?? ''));
      teamsChanged();
      return team ?? { ok: true };
    });
    r.post('/api/admin/teams/:id/add-member', async (req) => {
      const team = store.adminAddMember(req.params.id, String(req.body?.participantId ?? ''));
      teamsChanged();
      return team;
    });
    r.post('/api/admin/teams/:id/redraw', async (req) => {
      store.redraw(req.params.id);
      bus.emit('redraw', { teamId: req.params.id });
      bus.emit('teams');
      return { ok: true };
    });
    r.delete('/api/admin/teams/:id', async (req) => {
      store.adminDeleteTeam(req.params.id);
      teamsChanged();
      bus.emit('submission', { teamId: req.params.id });
      return { ok: true };
    });
    r.delete('/api/admin/submissions/:teamId', async (req) => {
      store.deleteSubmission(req.params.teamId);
      bus.emit('submission', { teamId: req.params.teamId });
      bus.emit('teams');
      return { ok: true };
    });

    r.post('/api/admin/reset', async (req) => {
      const b = req.body ?? {};
      if (b.confirm !== 'RESET') throw fail(400, 'CONFIRM_REQUIRED', '请输入 RESET 确认重置');
      store.reset(b.keepJudges !== false);
      bus.emit('reset', {});
      bus.emit('settings', store.getSettings());
      return { ok: true };
    });

    // ---- CSV export
    r.get('/api/admin/export.csv', async (req, reply) => {
      const type = req.query?.type;
      const fmtTime = (ms) => (ms ? new Date(ms).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '');
      const kw = (k) => (k ? `${k.zh} / ${k.en}` : '');
      let rows;
      if (type === 'participants') {
        rows = [['姓名', '专业', '班级', '擅长', '队伍', '签到时间']];
        for (const p of store.listParticipants()) rows.push([p.name, p.major, p.className, p.skills.join('、'), p.teamName ?? '', fmtTime(p.createdAt)]);
      } else if (type === 'teams') {
        rows = [['队名', '队长', '队员', '主题领域', '产品玩法', '风格与加分', '抽题时间', '作品名', '简介', 'Demo 链接', '封面', '提交时间']];
        for (const t of store.listTeams(true)) {
          const s = t.submission;
          rows.push([t.name, t.members.find((m) => m.isCaptain)?.name ?? '', t.members.map((m) => m.name).join('、'),
            kw(t.keywords?.scene), kw(t.keywords?.action), kw(t.keywords?.twist), fmtTime(t.keywords?.drawnAt),
            s?.title ?? '', s?.description ?? '', s?.demoUrl ?? '', s?.coverUrl ? `${config.publicBaseUrl}${s.coverUrl}` : '', fmtTime(s?.updatedAt)]);
        }
      } else if (type === 'results') {
        const res = store.computeResults();
        rows = [['排名', '队名', '作品名', '队员', '有效评委数', '平均总分',
          ...res.criteria.map((c) => `${c.nameZh}(${c.weight}%)`), ...res.judges.map((j) => `评委:${j.name}`)]];
        for (const row of res.rows) {
          rows.push([row.rank, row.teamName, row.title, row.members.join('、'), row.judgeCount, row.avgTotal,
            ...res.criteria.map((c) => row.perCriterion[c.id]), ...res.judges.map((j) => row.perJudge[j.id] ?? '')]);
        }
      } else if (type === 'screening') {
        const res = store.computeScreeningResults();
        const label = (v) => (v === 'pass' ? '直通路演' : v === 'maybe' ? '有待考察' : v === 'reject' ? '下次一定' : '');
        rows = [['排名', '入围路演', '队名', '作品名', '队员', '直通路演', '有待考察', '下次一定', '综合票分',
          ...res.judges.map((j) => `评委:${j.name}`)]];
        for (const row of res.rows) {
          rows.push([row.rank, row.isFinalist ? '是' : '', row.teamName, row.title, row.members.join('、'),
            row.passCount, row.maybeCount, row.rejectCount, row.points,
            ...res.judges.map((j) => label(row.perJudge[j.id]))]);
        }
      } else {
        throw fail(400, 'BAD_REQUEST', 'type 必须是 participants、teams、screening 或 results');
      }
      reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="${type}.csv"`)
        .header('Cache-Control', 'no-store');
      return toCsv(rows);
    });

    // ---- live simultaneous interpretation (admin key config + idle-phone mic broadcaster)
    r.get('/api/admin/interpret', async () => interpret.adminStatus());
    r.patch('/api/admin/interpret/config', async (req) => {
      const b = req.body ?? {};
      store.setInterpretConfig({
        ...(typeof b.apiKey === 'string' ? { apiKey: b.apiKey } : {}),
        ...(typeof b.baseUrl === 'string' ? { baseUrl: b.baseUrl } : {}),
        ...(typeof b.model === 'string' ? { model: b.model } : {}),
        ...(typeof b.sourceLang === 'string' ? { sourceLang: b.sourceLang } : {}),
        ...(typeof b.targetLang === 'string' ? { targetLang: b.targetLang } : {}),
        ...(typeof b.glossary === 'string' ? { glossary: b.glossary } : {}),
        ...(typeof b.replacements === 'string' ? { replacements: b.replacements } : {}),
      });
      interpret.refreshConfig();
      return interpret.adminStatus();
    });
    r.post('/api/admin/interpret/start', async () => interpret.start());
    r.post('/api/admin/interpret/audio', async (req) => {
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      return interpret.pushAudio(buf);
    });
    r.post('/api/admin/interpret/stop', async () => interpret.stop());
    r.post('/api/admin/interpret/manual', async (req) => {
      const b = req.body ?? {};
      const source = str(b.source, '原文', 500);
      const translation = str(b.translation, '译文', 500);
      if (!source && !translation) throw fail(400, 'BAD_REQUEST', '请填写原文或译文');
      return interpret.pushManual({ source, translation });
    });
    r.delete('/api/admin/interpret/lines', async () => interpret.clear());
  });
}
