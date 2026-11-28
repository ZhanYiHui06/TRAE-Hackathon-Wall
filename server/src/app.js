import fs from 'node:fs';
import path from 'node:path';
import Fastify, { LogController } from 'fastify';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { openDb, seed } from './db.js';
import { createStore } from './store.js';
import { createBroadcaster } from './sse.js';
import { createInterpreter } from './interpret.js';
import { ApiError, createCache, fail } from './util.js';
import publicRoutes from './routes/public.js';
import judgeRoutes from './routes/judge.js';
import adminRoutes from './routes/admin.js';

const bearer = (req) => {
  const h = req.headers.authorization;
  return typeof h === 'string' && h.startsWith('Bearer ') ? h.slice(7).trim() : '';
};

/** @param {import('./config.js').Config} config */
export async function buildApp(config) {
  const app = Fastify({
    logger: config.logger,
    trustProxy: true,
    // production: no per-request access logs (nginx has them); errors are still logged
    logController: new LogController({ disableRequestLogging: config.isProd }),
    bodyLimit: 1024 * 1024,
  });

  const db = openDb(config.dataDir);
  seed(db, config.seedDir, app.log);
  const cache = createCache(1000);
  const bus = createBroadcaster({ throttleMs: 500, onEmit: () => cache.clear() });
  const store = createStore(db, { uploadsDir: config.uploadsDir, publicBaseUrl: config.publicBaseUrl });
  const interpret = createInterpreter({ store, bus, log: app.log });

  // Accept empty JSON bodies as {} (e.g. POST /leave with Content-Type: application/json).
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    if (!body || !String(body).trim()) return done(null, {});
    try { done(null, JSON.parse(String(body))); } catch { done(fail(400, 'BAD_REQUEST', '请求体不是合法的 JSON'), undefined); }
  });
  // Accept raw PCM audio chunks for live simultaneous interpretation
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: 256 * 1024 }, (_req, body, done) => {
    done(null, body);
  });

  await app.register(multipart, {
    limits: { fileSize: config.uploadMaxMb * 1024 * 1024, files: 2, fields: 10, fieldSize: 16 * 1024, parts: 12 },
  });

  if (config.serveUploads) {
    await app.register(fastifyStatic, { root: config.uploadsDir, prefix: '/uploads/', decorateReply: false, maxAge: '1h' });
    const galleryDir = path.join(config.dataDir, 'gallery');
    if (fs.existsSync(galleryDir)) {
      await app.register(fastifyStatic, { root: galleryDir, prefix: '/gallery-media/', decorateReply: false, maxAge: '1h' });
    }
  }

  const auth = {
    async participant(req) {
      const t = bearer(req);
      const p = t.startsWith('p_') ? store.participantByToken(t) : null;
      if (!p) throw fail(401, 'UNAUTHORIZED', '登录状态已失效，请重新签到或找回身份');
      req.participant = p;
    },
    async judge(req) {
      const t = bearer(req);
      const j = t.startsWith('j_') ? store.judgeByToken(t) : null;
      if (!j) throw fail(401, 'INVALID_JUDGE', '评委链接无效或已作废');
      req.judge = j;
    },
    async admin(req) {
      const t = bearer(req);
      if (!t.startsWith('a_') || !store.adminSessionValid(t)) throw fail(401, 'UNAUTHORIZED', '管理员登录已失效，请重新登录');
    },
  };

  // Any successful mutation invalidates the public-list cache (DB is already committed here).
  app.addHook('onSend', async (req, _reply, payload) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') cache.clear();
    return payload;
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ApiError) return reply.code(err.status).send({ error: err.code, message: err.message });
    const e = /** @type {any} */ (err);
    if (e.code === 'FST_REQ_FILE_TOO_LARGE') {
      return reply.code(413).send({ error: 'FILE_TOO_LARGE', message: `图片不能超过 ${config.uploadMaxMb}MB` });
    }
    if (e.code === 'FST_ERR_CTP_BODY_TOO_LARGE') return reply.code(413).send({ error: 'PAYLOAD_TOO_LARGE', message: '请求内容过大' });
    if (e.statusCode >= 400 && e.statusCode < 500) {
      return reply.code(e.statusCode).send({ error: 'BAD_REQUEST', message: '请求格式不正确' });
    }
    req.log.error({ err }, 'unhandled error');
    return reply.code(500).send({ error: 'INTERNAL', message: '服务器开小差了，请稍后重试' });
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: 'NOT_FOUND', message: '接口不存在' }));

  const ctx = { store, cache, bus, auth, config, interpret };
  await app.register(publicRoutes, ctx);
  await app.register(judgeRoutes, ctx);
  await app.register(adminRoutes, ctx);

  app.addHook('preClose', async () => { interpret.close(); bus.close(); });
  app.addHook('onClose', async () => db.close());

  app.decorate('store', store);
  app.decorate('bus', bus);
  return app;
}
