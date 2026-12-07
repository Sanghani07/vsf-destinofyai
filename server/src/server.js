import { createApp } from './app.js';
import { createVisitorSite } from './visitorSite.js';
import { connectDb, disconnectDb } from './config/db.js';
import { env } from './config/env.js';
import { logger } from './utils/logger.js';
import { seedSuperAdmin } from './services/auth/seedSuperAdmin.js';
import { saveTestHospitalSnapshot, seedStaticAdmin } from './services/auth/seedStaticAdmin.js';
import { verifyMailTransport } from './config/mail.js';
import { ensureVisitorIndexes } from './services/visitors/visitorService.js';

async function main() {
  await connectDb();
  await ensureVisitorIndexes().catch((err) => logger.warn({ err }, 'visitor index update failed'));
  await seedSuperAdmin();
  await seedStaticAdmin();
  void verifyMailTransport();
  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'destinofy server listening');
  });
  // The visitor website on its own port (no login, no admin) — with the built site.
  const visitorPort = Number(process.env.VISITOR_PORT || 4100);
  const visitorServer = env.SERVE_CLIENT
    ? createVisitorSite(app).listen(visitorPort, () => logger.info({ port: visitorPort }, 'visitor website listening'))
    : null;

  // Keep the test-hospital snapshot current so admin edits survive a DB reset.
  const saveSnapshot = () =>
    saveTestHospitalSnapshot().catch((err) => logger.warn({ err }, 'test hospital snapshot failed'));
  const snapshotTimer = setInterval(saveSnapshot, 10 * 60 * 1000);
  snapshotTimer.unref();

  const shutdown = async (signal) => {
    logger.info({ signal }, 'shutting down');
    clearInterval(snapshotTimer);
    server.close();
    visitorServer?.close();
    await saveSnapshot();
    await disconnectDb();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    logger.error({ reason }, 'unhandledRejection');
  });
  process.on('uncaughtException', (err) => {
    logger.fatal({ err }, 'uncaughtException');
    process.exit(1);
  });
}

main().catch((err) => {
  logger.fatal({ err }, 'failed to start');
  process.exit(1);
});
