const CACHE = 'panaderia-v10';
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c =>
    c.addAll(['/', '/styles.css', '/app.js', '/icon-192.png', '/icon-512.png',
              '/icon-maskable-512.png', '/manifest.webmanifest'])));
  self.skipWaiting();
});
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(
    keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.url.includes('/api/')) return; // datos siempre en vivo
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});
