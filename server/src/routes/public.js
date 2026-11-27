import { fail, str, skillsList, demoUrl, sniffImage } from '../util.js';

/** @param {import('fastify').FastifyInstance} app @param {any} ctx */
export default async function publicRoutes(app, { store, cache, bus, auth, interpret }) {
  const settings = () => store.getSettings();
  const requireTeaming = () => { if (!settings().teamingOpen) throw fail(403, 'TEAMING_CLOSED', '组队通道已关闭'); };
  const teamsChanged = () => { bus.emit('teams'); bus.emit('participants'); };

  app.get('/api/state', async () => cache.get('state', () => ({ settings: settings(), counts: store.counts() })));
  app.get('/api/interpret', async () => interpret.publicState());
  app.get('/api/keywords', async () => cache.get('keywords', () => store.listKeywordsActive()));
  app.get('/api/participants', async () => cache.get('participants', () => store.listParticipants()));
  app.get('/api/teams', async () => cache.get('teams', () => store.listTeams()));
  app.get('/api/showcase', async () => ((settings().screenMode === 'showcase' || settings().showcaseOpen) ? cache.get('showcase', () => store.showcase()) : []));
  app.get('/api/draws/recent', async () => cache.get('draws', () => store.recentDraws()));

  app.get('/api/events', (req, reply) => {
    reply.hijack();
    bus.attach(req.raw, reply.raw);
  });

  app.post('/api/checkin', async (req) => {
    if (!settings().checkinOpen) throw fail(403, 'CHECKIN_CLOSED', '签到通道已关闭');
    const b = req.body ?? {};
    const out = store.checkin({
      name: str(b.name, '姓名', 20, { required: true }),
      major: str(b.major, '专业', 30, { required: true }),
      className: str(b.className, '班级', 30, { required: true }),
      skills: skillsList(b.skills),
    });
    bus.emit('participants');
    return out;
  });

  app.post('/api/resume', async (req) => {
    const b = req.body ?? {};
    return store.resume(str(b.name, '姓名', 20, { required: true }), str(b.className, '班级', 30, { required: true }));
  });

  app.get('/api/me', { preHandler: auth.participant }, async (req) => store.me(req.participant.id));

  app.post('/api/teams', { preHandler: auth.participant }, async (req) => {
    requireTeaming();
    const team = store.createTeam(req.participant.id, str(req.body?.name, '队名', 20, { required: true }));
    teamsChanged();
    return team;
  });

  app.patch('/api/teams/mine', { preHandler: auth.participant }, async (req) => {
    const t = store.captainTeam(req.participant.id);
    const team = store.renameTeam(t.id, str(req.body?.name, '队名', 20, { required: true }));
    teamsChanged();
    return team;
  });

  app.post('/api/teams/mine/leave', { preHandler: auth.participant }, async (req) => {
    requireTeaming();
    store.leave(req.participant.id);
    teamsChanged();
    return { ok: true };
  });

  app.post('/api/invites', { preHandler: auth.participant }, async (req) => {
    requireTeaming();
    const toId = str(req.body?.toId, '被邀请人', 64, { required: true });
    const inv = store.invite(req.participant.id, toId);
    bus.emit('teams');
    return inv;
  });

  app.post('/api/invites/:id/accept', { preHandler: auth.participant }, async (req) => {
    requireTeaming();
    const out = store.acceptInvite(req.participant.id, req.params.id);
    teamsChanged();
    return out;
  });

  app.post('/api/invites/:id/decline', { preHandler: auth.participant }, async (req) => {
    store.declineInvite(req.participant.id, req.params.id);
    bus.emit('teams');
    return { ok: true };
  });

  app.delete('/api/invites/:id', { preHandler: auth.participant }, async (req) => {
    store.cancelInvite(req.participant.id, req.params.id);
    bus.emit('teams');
    return { ok: true };
  });

  app.post('/api/teams/mine/draw', { preHandler: auth.participant }, async (req) => {
    const t = store.captainTeam(req.participant.id);
    if (!settings().drawOpen) throw fail(403, 'DRAW_CLOSED', '抽题尚未开放');
    const { result, event } = store.draw(t.id);
    bus.emit('draw', event);
    bus.emit('teams');
    return result;
  });

  app.post('/api/teams/mine/submission', { preHandler: auth.participant }, async (req) => {
    const t = store.captainTeam(req.participant.id);
    if (!settings().submissionOpen) throw fail(403, 'SUBMISSION_CLOSED', '作品提交通道未开放');
    if (!t.drawn_at) throw fail(409, 'NOT_DRAWN', '请先抽题再提交作品');
    if (!req.isMultipart()) throw fail(400, 'BAD_REQUEST', '请使用 multipart/form-data 提交');

    /** @type {Record<string,string>} */
    const fields = {};
    let cover = null;
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        const buf = await part.toBuffer();
        if (part.fieldname === 'cover' && buf.length && !cover) cover = buf;
      } else if (typeof part.value === 'string') {
        fields[part.fieldname] = part.value;
      }
    }
    const data = {
      title: str(fields.title, '作品名', 30, { required: true }),
      description: str(fields.description, '简介', 300),
      demoUrl: demoUrl(fields.demoUrl),
    };
    let ext = null;
    if (cover) {
      ext = sniffImage(cover);
      if (!ext) throw fail(400, 'BAD_IMAGE', '封面只支持 JPG / PNG / WebP 图片');
    }
    const sub = store.saveSubmission(t.id, data, cover, ext);
    bus.emit('submission', { teamId: t.id });
    bus.emit('teams');
    return sub;
  });
}
