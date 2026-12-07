import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import compression from 'compression';
import pinoHttp from 'pino-http';
import { env } from './config/env.js';
import { logger } from './utils/logger.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { generalLimiter } from './middleware/rateLimit.js';
import { healthRouter } from './routes/health.js';
import { authRouter } from './routes/auth.js';
import { venuesRouter } from './routes/venues.js';
import { floorsRouter } from './routes/floors.js';
import { floorPlansRouter } from './routes/floorPlans.js';
import { locationsRouter } from './routes/locations.js';
import { edgesRouter } from './routes/edges.js';
import { mappingsRouter } from './routes/mappings.js';
import { qrCodesRouter } from './routes/qrCodes.js';
import { publicNavigationRouter } from './routes/publicNavigation.js';
import { superAdminRouter } from './routes/superAdmin.js';
import { usersRouter } from './routes/users.js';
import { tenantRouter } from './routes/tenant.js';
import { queryLogsRouter } from './routes/queryLogs.js';
import { graphCleanupRouter } from './routes/graphCleanup.js';
import { adminRouter } from './routes/admin.js';
import { eventPhotosRouter, publicEventRouter } from './routes/eventPhotos.js';
import { awardStartupsRouter } from './routes/awardStartups.js';
import { publicAwardRouter } from './routes/publicAward.js';
import { publicVisitorRouter } from './routes/publicVisitor.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: env.isProd ? undefined : false,
    }),
  );

  app.use(
    cors({
      origin: env.CLIENT_ORIGIN,
      credentials: true,
    }),
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());
  app.use(compression());
  app.use('/uploads', express.static(path.join(process.cwd(), 'public/uploads')));

  app.use(
    pinoHttp({
      logger,
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        return 'silent'; // only 5xx reaches the logs
      },
      // For 4xx/5xx keep a lean req/res shape — no header dumps.
      serializers: {
        req(req) {
          return { id: req.id, method: req.method, url: req.url };
        },
        res(res) {
          return { statusCode: res.statusCode };
        },
      },
      autoLogging: { ignore: (req) => req.url === '/api/health' },
    }),
  );

  // Apply general limiter under /api (auth/public layer stricter limiters on top).
  app.use('/api', generalLimiter);

  app.use('/api/health', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/venues', venuesRouter);
  app.use('/api/floors', floorsRouter);
  app.use('/api/floor-plans', floorPlansRouter);
  app.use('/api/locations', locationsRouter);
  app.use('/api/edges', edgesRouter);
  app.use('/api/mappings', mappingsRouter);
  app.use('/api/qr-codes', qrCodesRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/tenant', tenantRouter);
  app.use('/api/query-logs', queryLogsRouter);
  // Mounted before /api/public so its paths aren't shadowed.
  app.use('/api/public/events', publicVisitorRouter);
  app.use('/api/public/events', publicAwardRouter);
  app.use('/api/public/events', publicEventRouter);
  app.use('/api/public', publicNavigationRouter);
  app.use('/api/super-admin', superAdminRouter);
  app.use('/api/graph', graphCleanupRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/event-photos', eventPhotosRouter);
  app.use('/api/award-startups', awardStartupsRouter);

  if (env.SERVE_CLIENT) serveBuiltClient(app);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

const CLIENT_DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');

// The built website, with every non-API page falling back to index.html so
// deep links (/login, /e/<event>/photos, /s/<qr>) open the single-page app.
function serveBuiltClient(app) {
  const indexHtml = path.join(CLIENT_DIST, 'index.html');
  if (!fs.existsSync(indexHtml)) {
    logger.warn({ dir: CLIENT_DIST }, 'SERVE_CLIENT is on but the website is not built — run the client build');
    return;
  }
  // Hashed bundles can be cached for good; index.html must always be fresh
  // so a rebuild reaches visitors on their next visit.
  app.use(
    '/assets',
    express.static(path.join(CLIENT_DIST, 'assets'), { immutable: true, maxAge: '1y' }),
  );
  app.use(express.static(CLIENT_DIST, { index: false, maxAge: '1h' }));
  // A missing /assets file stays a 404 instead of becoming the HTML page.
  app.get(/^\/(?!api\/|api$|uploads\/|assets\/).*/, (_req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(indexHtml);
  });
  logger.info({ dir: CLIENT_DIST }, 'serving the built website');
}
