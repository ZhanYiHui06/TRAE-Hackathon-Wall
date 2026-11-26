import { fail, str } from '../util.js';

const VERDICTS = new Set(['pass', 'maybe', 'reject']);

/** @param {import('fastify').FastifyInstance} app @param {any} ctx */
export default async function judgeRoutes(app, { store, auth }) {
  app.get('/api/judge/me', { preHandler: auth.judge }, async (req) => store.judgeMe(req.judge));

  app.put('/api/judge/screenings/:teamId', { preHandler: auth.judge }, async (req) => {
    const raw = req.body?.verdict;
    const verdict = raw === null || raw === '' ? null : String(raw);
    if (verdict !== null && !VERDICTS.has(verdict)) {
      throw fail(400, 'BAD_VERDICT', '初筛选项无效');
    }
    return store.saveScreening(req.judge.id, req.params.teamId, verdict);
  });

  app.put('/api/judge/scores/:teamId', { preHandler: auth.judge }, async (req) => {
    const b = req.body ?? {};
    const comment = b.comment === undefined ? undefined : str(b.comment, '评语', 500);
    const total = store.saveScores(req.judge.id, req.params.teamId, b.scores, comment);
    return { ok: true, total };
  });
}
