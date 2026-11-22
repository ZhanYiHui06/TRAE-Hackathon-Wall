import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * @typedef {object} Config
 * @property {number} port
 * @property {string} host
 * @property {string} dataDir      absolute; holds hackathon.db and uploads/
 * @property {string} uploadsDir
 * @property {string} seedDir
 * @property {string} adminPassword
 * @property {string} publicBaseUrl no trailing slash
 * @property {number} uploadMaxMb
 * @property {boolean} isProd
 * @property {boolean} serveUploads
 * @property {any} logger          Fastify logger option
 */

/** @returns {Config} */
export function loadConfig(env = process.env, overrides = {}) {
  const isProd = env.NODE_ENV === 'production';
  const dataDir = path.resolve(SERVER_ROOT, env.DATA_DIR || './data');
  let adminPassword = env.ADMIN_PASSWORD || '';
  if (!adminPassword && !isProd) adminPassword = 'admin';
  /** @type {Config} */
  const cfg = {
    port: Number(env.PORT || 4100),
    host: env.HOST || '127.0.0.1',
    dataDir,
    uploadsDir: path.join(dataDir, 'uploads'),
    seedDir: path.join(SERVER_ROOT, 'seed'),
    adminPassword,
    publicBaseUrl: (env.PUBLIC_BASE_URL || 'http://localhost:5173').replace(/\/+$/, ''),
    uploadMaxMb: Number(env.UPLOAD_MAX_MB || 5),
    isProd,
    serveUploads: !isProd,
    logger: { level: env.LOG_LEVEL || 'info' },
    ...overrides,
  };
  if (overrides.dataDir && !overrides.uploadsDir) cfg.uploadsDir = path.join(cfg.dataDir, 'uploads');
  return cfg;
}
