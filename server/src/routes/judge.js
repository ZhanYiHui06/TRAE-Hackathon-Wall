import { str } from '../util.js';

/** @param {import('fastify').FastifyInstance} app @param {any} ctx */
export default async function judgeRoutes(app, { store, auth }) {
  app.get('/api/judge/me', { preHandler: auth.judge }, async (req) => store.judgeMe(req.judge));

  app.put('/api/judge/scores/:teamId', { preHandler: auth.judge }, async (req) => {
    const b = req.body ?? {};
    const comment = b.comment === undefined ? undefined : str(b.comment, '评语', 500);
    const total = store.saveScores(req.judge.id, req.params.teamId, b.scores, comment);
    return { ok: true, total };
  });
}
