// Service worker: l'app funziona anche offline.
// Strategia "prima la rete": online ricevi sempre l'ultima versione, offline la copia salvata.
const CACHE = 'rl-pub-v0.3.0';
const SHELL = [
  './', 'index.html', 'manifest.json', 'icon.svg', 'css/app.css',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'js/app.js', 'js/version.js', 'js/store.js', 'js/config.js',
  'js/core/util.js', 'js/core/model.js', 'js/core/merge.js', 'js/core/schedule.js',
  'js/core/plan.js', 'js/core/calendar.js', 'js/core/backup.js',
  'js/sync/crypto.js', 'js/sync/api.js', 'js/sync/engine.js', 'js/sync/manager.js',
  'js/ui/dom.js', 'js/ui/views.js', 'js/ui/sheets.js', 'js/ui/slots.js', 'js/ui/onboarding.js',
  'js/ui/devices.js', 'js/ui/qr.js', 'js/vendor/qrcode.mjs'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req)
      .then(res => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
