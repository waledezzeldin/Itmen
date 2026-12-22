/* Web Push handler, imported into the generated service worker (vite.config.ts → workbox.importScripts). */
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: 'Etamman', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Etamman — اطمّن';
  const options = {
    body: data.body || '',
    icon: '/pwa-192x192.png?v=2',
    badge: '/pwa-192x192.png?v=2',
    tag: data.tag || 'itmen',
    renotify: true,
    requireInteraction: !!data.urgent,
    vibrate: data.urgent ? [300, 150, 300, 150, 300] : [120],
    data: { url: data.url || '/', notificationId: data.notificationId || '' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if ('focus' in w) {
          w.postMessage({ type: 'itmen-notification-click', notificationId: event.notification.data.notificationId });
          return w.focus();
        }
      }
      return self.clients.openWindow(url);
    })
  );
});
