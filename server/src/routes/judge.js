import { fail, str } from '../util.js';

/** @param {import('fastify').FastifyInstance} app @param {any} ctx */
export default async function judgeRoutes(app, { store, auth }) {
  app.get('/api/judge/me', { preHandler: auth.judge }, async (req) => store.judgeMe(req.judge));

  app.put('/api/judge/screenings/:teamId', { preHandler: auth.judge }, async (req) => {
    const raw = req.body?.score;
    const score = raw === null || raw === '' || raw === undefined ? null : Number(raw);
    if (score !== null && (!Number.isInteger(score) || score < 1 || score > 5)) {
      throw fail(400, 'BAD_SCORE', '初筛评分必须是 1 到 5 的整数');
    }
    return store.saveScreening(req.judge.id, req.params.teamId, score);
  });

  app.put('/api/judge/scores/:teamId', { preHandler: auth.judge }, async (req) => {
    const b = req.body ?? {};
    const comment = b.comment === undefined ? undefined : str(b.comment, '评语', 500);
    const total = store.saveScores(req.judge.id, req.params.teamId, b.scores, comment);
    return { ok: true, total };
  });
}
