const CACHE = 'panaderia-v1';
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c =>
    c.addAll(['/', '/styles.css', '/app.js', '/icon.svg', '/manifest.webmanifest'])));
  self.skipWaiting();
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.url.includes('/api/')) return; // datos siempre en vivo
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});
