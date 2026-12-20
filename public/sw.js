// Clean up all legacy Service Workers and clear all browser Cache Storage immediately.
// This ensures every browser always communicates directly with the network and never holds stale cached assets.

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
          // Ignore cache errors
        }
      }
      try {
        await self.registration.unregister();
        const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of clients) {
          client.navigate(client.url);
        }
      } catch {
        // Ignore client navigation errors
      }
    })()
  );
});
