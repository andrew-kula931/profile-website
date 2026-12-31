// Cleanup-only Service Worker: removes legacy game asset fetch interception
// and unregisters itself. Game PNGs are cached in IndexedDB as data URLs.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((k) => k.startsWith("game-png-assets-"))
            .map((k) => caches.delete(k)),
        );
      } catch {
        // Ignore cache cleanup errors
      }
      try {
        await self.clients.claim();
        await self.registration.unregister();
      } catch {
        // Ignore unregister errors
      }
    })(),
  );
});
