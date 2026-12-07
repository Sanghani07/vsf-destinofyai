// Destinofy AI app (visitor website) — service worker.
// Makes the site installable as an app and lets it open without signal:
//   - pages: network first, the last copy when offline;
//   - built files (/assets, /app icons, logo, 3D face models): cache first;
//   - the API and uploads are never cached (always live data).
const VERSION = 'dfy-app-v1';
const SHELL = ['/', '/visitor.html', '/logo.png', '/logo-sm.png', '/app/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put('/visitor.html', copy));
          return res;
        })
        .catch(() => caches.match('/visitor.html').then((r) => r || caches.match('/'))),
    );
    return;
  }

  if (/^\/(assets|app|face-models)\//.test(url.pathname) || /\.(png|ico|svg|woff2?)$/.test(url.pathname)) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy));
        }
        return res;
      })),
    );
  }
});
