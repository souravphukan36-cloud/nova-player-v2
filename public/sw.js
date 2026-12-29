const CACHE_NAME = 'nova-player-v6';
const OFFLINE_ASSETS = [
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/apple-touch-icon.png',
  '/favicon.png',
  '/icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(OFFLINE_ASSETS).catch((err) => {
        console.warn('Cache addAll warning:', err);
      });
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const action = event.action;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      if (action) {
        clientList.forEach((client) => {
          client.postMessage({ type: 'nova-notification-action', action });
        });
      }

      for (const client of clientList) {
        if (client.url && 'focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow('/');
      }
    })
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  // Never intercept byte-range requests (critical for audio streaming & seeking)
  if (req.headers.has('range')) return;

  const url = new URL(req.url);

  // Never intercept cross-origin requests (Telegram CDN, fonts, artwork)
  if (url.origin !== self.location.origin) return;

  // Never intercept API, audio streams, downloads, admin, or Vite dev HMR/source modules
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/audio/') ||
    url.pathname.startsWith('/download/') ||
    url.pathname.startsWith('/admin') ||
    url.pathname.startsWith('/@vite') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.endsWith('.zip')
  ) {
    return;
  }

  // Network-first for HTML navigation so live links & fresh builds always load without stale broken chunks
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match(req).then((cached) => cached || caches.match('/index.html')))
    );
    return;
  }

  // Static icons / manifest: cache-first fallback to network
  if (OFFLINE_ASSETS.includes(url.pathname)) {
    event.respondWith(
      caches.match(req).then((cached) => cached || fetch(req))
    );
  }
});
