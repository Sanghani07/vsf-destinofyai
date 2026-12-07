import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';
import os from 'node:os';
import path from 'node:path';

// destinofy.map.json holds the map theme (imported by the site) and the test
// hospital's data, which the API server re-saves every 10 minutes. A data-only
// save must not hot-reload the site — that recreated the maps and reset the
// camera mid-use — so only a change to "theme" is pushed to the browser.
function mapThemeOnlyReload(): Plugin {
  let lastTheme = '';
  const themeOf = (text: string) => {
    try {
      return JSON.stringify(JSON.parse(text).theme ?? null);
    } catch {
      return ''; // half-written file: treat as a change once it parses
    }
  };
  return {
    name: 'destinofy-map-theme-only-reload',
    async handleHotUpdate({ file, read, modules, server }) {
      if (path.basename(file) !== 'destinofy.map.json') return;
      const theme = themeOf(await read());
      const changed = theme !== lastTheme;
      lastTheme = theme;
      if (changed || !theme) return; // normal update
      // Data-only save: refresh the cached module quietly for the next page load.
      for (const m of modules) server.moduleGraph.invalidateModule(m);
      return [];
    },
    async buildStart() {
      try {
        const fs = await import('node:fs/promises');
        lastTheme = themeOf(await fs.readFile(path.resolve(__dirname, '../destinofy.map.json'), 'utf8'));
      } catch {
        lastTheme = '';
      }
    },
  };
}

// Port of the phone-reachable HTTPS dev server (`npm run dev:lan`).
const LAN_PORT = 5174;
// The visitor website (no login, no admin pages): `npm run dev:visitor`.
const VISITOR_PORT = 5175;

// Visitor mode: every page address opens visitor.html (the visitor app),
// not index.html (the admin app).
function visitorPages(): Plugin {
  return {
    name: 'destinofy-visitor-pages',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? '/';
        // Only the public API exists on the visitor site — no login, no admin.
        if (/^\/api(\/|$)/.test(url) && !/^\/api\/(public|health)(\/|$)/.test(url)) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: { message: 'Not available on the visitor website' } }));
          return;
        }
        const isPage = !/^\/(api|uploads|@|src|node_modules)(\/|$)/.test(url) && !/\.[a-z0-9]+(\?|$)/i.test(url.split('?')[0]!);
        if (isPage) req.url = '/visitor.html';
        next();
      });
    },
  };
}

// This computer's address on the local network (Wi-Fi / hotspot), if any.
function lanAddress(): string | undefined {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return undefined;
}

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiBase = env.VITE_API_BASE_URL || 'http://localhost:4000';
  // `npm run dev:lan` — HTTPS on the local network so a phone can open the
  // app. Phones only expose motion/compass sensors on https:// pages.
  // The certificate is self-signed: the phone shows a warning once.
  const visitor = mode === 'visitor';
  const lan = mode === 'lan' || visitor;
  // Address a phone can open during development — used for visitor links and
  // QR codes made while the admin is open on "localhost" (see lib/publicUrl.ts).
  const ip = command === 'serve' ? lanAddress() : undefined;
  const devLanOrigin = ip ? `https://${ip}:${LAN_PORT}` : '';

  return {
    plugins: [mapThemeOnlyReload(), react(), ...(lan ? [basicSsl()] : []), ...(visitor ? [visitorPages()] : [])],
    // `npm run dev` runs the normal and the LAN dev server side by side. Each
    // needs its own pre-bundled dependency cache — sharing one makes them
    // invalidate each other's files ("504 Outdated Optimize Dep" → blank page).
    cacheDir: visitor ? 'node_modules/.vite-visitor' : lan ? 'node_modules/.vite-lan' : 'node_modules/.vite',
    define: {
      __DEV_LAN_ORIGIN__: JSON.stringify(devLanOrigin),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      port: visitor ? VISITOR_PORT : lan ? LAN_PORT : 5173,
      strictPort: lan,
      host: lan ? true : undefined,
      proxy: {
        '/api': {
          target: apiBase,
          changeOrigin: true,
        },
        // Locally uploaded floor plans / photos — lets other devices load them
        // through this server instead of "localhost:4000" (see lib/assetUrl.ts).
        '/uploads': {
          target: apiBase,
          changeOrigin: true,
        },
      },
    },
    build: visitor
      ? { outDir: 'dist-visitor', sourcemap: false, rollupOptions: { input: path.resolve(__dirname, 'visitor.html') } }
      : { outDir: 'dist', sourcemap: false },
  };
});
