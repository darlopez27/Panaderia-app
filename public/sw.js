const CACHE = 'panaderia-v18';
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c =>
    c.addAll(['/', '/styles.css', '/app.js', '/icon-192.png', '/icon-512.png',
              '/icon-maskable-512.png', '/manifest.webmanifest', '/qrcode.js'])));
  self.skipWaiting();
});
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(
    keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.url.includes('/api/')) return; // datos siempre en vivo
  e.respondWith(fetch(e.request).catch(async () =>
    (await caches.match(e.request)) ||
    (e.request.mode === 'navigate' ? caches.match('/') : undefined)));
});

// Avisos push: llegan aunque la app esté cerrada (pedido nuevo o
// mensaje de chat del cliente).
self.addEventListener('push', e => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch {}
  const title = data.title || 'Panadería';
  e.waitUntil(self.registration.showNotification(title, {
    body: data.body || 'Tienes un aviso nuevo.',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag || 'aviso',
    data: { url: data.url || '/' },
    vibrate: [200, 100, 200],
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true })
    .then(list => {
      for (const c of list) {
        if ('focus' in c) { c.navigate(url).catch(() => {}); return c.focus(); }
      }
      return clients.openWindow(url);
    }));
});
// Si el navegador renueva la suscripción, se vuelve a registrar sola
// (la sesión del administrador viaja en la cookie del mismo origen).
self.addEventListener('pushsubscriptionchange', e => {
  e.waitUntil((async () => {
    try {
      const r = await fetch('/api/push/public-key');
      if (!r.ok) return;
      const { public_key } = await r.json();
      const key = Uint8Array.from(
        atob(public_key.replace(/-/g, '+').replace(/_/g, '/')
          .padEnd(Math.ceil(public_key.length / 4) * 4, '=')),
        c => c.charCodeAt(0));
      const sub = await self.registration.pushManager.subscribe({
        userVisibleOnly: true, applicationServerKey: key });
      await fetch('/api/push/subscribe', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: sub.toJSON() }) });
    } catch {}
  })());
});
