// The visitor website — a separate site (its own port) from the admin one.
// It serves only the visitor app (client/dist-visitor: scan, event home,
// routes, event photos) and passes on only the public API and uploaded
// pictures. Login, admin and super-admin requests are refused here, so
// nothing on this address can sign in or change anything.

import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import helmet from 'helmet';
import compression from 'compression';
import { logger } from './utils/logger.js';

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist-visitor');
const PASS_TO_API = /^\/(api\/public(\/|$)|api\/health(\/|$)|uploads\/)/;

export function createVisitorSite(apiApp) {
  const site = express();
  site.disable('x-powered-by');
  // same-origin-allow-popups: Google's sign-in popup must be able to report back.
  site.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false, crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' } }));
  site.use(compression());

  // Public API + pictures → the main app (same database, same rules).
  site.use((req, res, next) => (PASS_TO_API.test(req.path) ? apiApp(req, res, next) : next()));
  // Hosted with a single public address (Railway): VISITOR_SITE_WITH_ADMIN=true
  // also hands the admin pages, their API and their built files to the main app,
  // so /login and /admin work on the same address. Off by default (local 4100
  // stays visitor-only).
  if (process.env.VISITOR_SITE_WITH_ADMIN === 'true') {
    const ADMIN = /^\/(api(\/|$)|login|admin(\/|$)|destinofy-control(\/|$)|home$)/;
    site.use((req, res, next) => (ADMIN.test(req.path) ? apiApp(req, res, next) : next()));
    // Admin bundles have their own hashed names: a miss in the visitor files is tried there.
    const visitorAssets = express.static(path.join(DIST, 'assets'), { immutable: true, maxAge: '1y' });
    site.use('/assets', (req, res, next) =>
      visitorAssets(req, res, () => {
        req.url = req.originalUrl; // undo the /assets mount prefix for the main app
        apiApp(req, res, next);
      }),
    );
  }
  // Everything else under /api (login, admin…) does not exist on this site.
  site.use('/api', (_req, res) => res.status(404).json({ error: { message: 'Not available on the visitor website' } }));

  const html = path.join(DIST, 'visitor.html');
  if (!fs.existsSync(html)) {
    logger.warn({ dir: DIST }, 'visitor website is not built — run: cd client && npm run build:visitor');
    site.use((_req, res) => res.status(503).send('The visitor website is not built yet.'));
    return site;
  }
  site.use('/assets', express.static(path.join(DIST, 'assets'), { immutable: true, maxAge: '1y' }));
  // The app's service worker and manifest: always re-checked, so app updates reach phones.
  site.get(['/sw.js', '/app.webmanifest'], (req, res) => {
    res.set('Cache-Control', 'no-cache');
    if (req.path === '/sw.js') res.set('Service-Worker-Allowed', '/');
    res.type(req.path.endsWith('.js') ? 'application/javascript' : 'application/manifest+json');
    res.sendFile(path.join(DIST, req.path.slice(1)));
  });
  site.use(express.static(DIST, { index: false, maxAge: '1h' }));
  site.get(/^\/(?!assets\/).*/, (_req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(html);
  });
  return site;
}
