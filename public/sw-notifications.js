/* Main App Notification Click & Closed-App Web Push Handler imported by sw.js */

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let data = {};
      try {
        data = event.data ? event.data.json() : {};
      } catch {
        data = { body: event.data ? event.data.text() : '' };
      }

      const title = data.title || '🔔 মেসখাতা — ম্যানেজার আপডেট';
      const body = data.body || data.message || 'মেসখাতায় নতুন আপডেট এসেছে।';
      const silent = Boolean(data.silent);
      const targetUrl = data.url || '/';

      try {
        await self.registration.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: data.tag || `messkhata_mgr_push_${Date.now()}`,
          renotify: true,
          requireInteraction: true,
          silent,
          vibrate: silent ? undefined : [260, 100, 260],
          data: { url: targetUrl },
        });
      } catch {
        // Ignore showNotification failure if OS permission is unavailable
      }
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    (async () => {
      const clientsList = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of clientsList) {
        const matchesBorder = targetUrl.includes('/border') && client.url.includes('/border');
        const matchesMain = !targetUrl.includes('/border') && !client.url.includes('/border');
        if ((matchesBorder || matchesMain) && 'focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })()
  );
});
