// Zedvevo Push Notification Service Worker
// Intentionally does NOT intercept or cache fetch requests so fresh deployments always load live.

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      if ('caches' in self) {
        try {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k).catch(() => false)));
        } catch {
          // Ignore cache clear failures
        }
      }
      try {
        await self.clients.claim();
      } catch {
        // Ignore claim failures
      }
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'CLEAR_CACHES' && 'caches' in self) {
    event.waitUntil(
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k).catch(() => false))))
        .catch(() => {})
    );
  }
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'Zedvevo',
    body: 'You have a new update on Zedvevo.',
    url: '/',
    icon: '/assets/zedvevo-icon-192.png',
    badge: '/assets/zedvevo-icon-192.png',
    image: undefined,
    tag: 'zedvevo-alert',
    category: 'broadcast',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : payload.title,
          body: typeof parsed.body === 'string' && parsed.body.trim() ? parsed.body.trim() : payload.body,
          url: typeof parsed.url === 'string' && parsed.url.startsWith('/') ? parsed.url : '/',
          icon: typeof parsed.icon === 'string' && parsed.icon ? parsed.icon : payload.icon,
          badge: typeof parsed.badge === 'string' && parsed.badge ? parsed.badge : payload.badge,
          image: typeof parsed.image === 'string' && /^https:\/\//i.test(parsed.image) ? parsed.image : undefined,
          tag: typeof parsed.tag === 'string' && parsed.tag ? parsed.tag : payload.tag,
          category: typeof parsed.category === 'string' ? parsed.category : payload.category,
        };
      }
    } catch {
      try {
        const text = event.data.text();
        if (text) payload.body = text.slice(0, 240);
      } catch {
        // Use fallback payload
      }
    }
  }

  const options = {
    body: payload.body,
    icon: payload.icon,
    badge: payload.badge,
    image: payload.image,
    tag: payload.tag,
    renotify: true,
    requireInteraction: payload.category === 'payment' || payload.category === 'registration' || payload.category === 'membership',
    vibrate: [180, 90, 180],
    data: {
      url: payload.url,
      category: payload.category,
    },
    actions: [
      { action: 'open', title: 'Open Zedvevo' },
      { action: 'dismiss', title: 'Dismiss' },
    ],
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') return;

  const targetUrl =
    event.notification && event.notification.data && typeof event.notification.data.url === 'string' && event.notification.data.url.startsWith('/')
      ? event.notification.data.url
      : '/';

  event.waitUntil(
    (async () => {
      const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clientList) {
        if ('focus' in client) {
          await client.focus();
          if ('navigate' in client && targetUrl !== '/') {
            try {
              await client.navigate(targetUrl);
            } catch {
              // Ignore cross-navigation error
            }
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })()
  );
});
