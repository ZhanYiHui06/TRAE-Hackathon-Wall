import { loadConfig } from './config.js';
import { buildApp } from './app.js';

const config = loadConfig();
const app = await buildApp(config);

if (!process.env.ADMIN_PASSWORD) {
  app.log.warn(config.isProd ? 'ADMIN_PASSWORD is not set: admin login disabled' : 'ADMIN_PASSWORD not set: using dev default "admin"');
}

try {
  await app.listen({ port: config.port, host: config.host });
  app.log.info(`data dir: ${config.dataDir}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.once(sig, async () => {
    app.log.info(`${sig} received, shutting down`);
    try { await app.close(); } finally { process.exit(0); }
  });
}
