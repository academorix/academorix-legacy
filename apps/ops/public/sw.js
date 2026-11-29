/*
 * Kill switch. The operator app has no service worker of its own, but a console worker once got
 * installed on an ops host (Cloudflare served the console there). A browser checking that stray
 * worker for updates fetches /sw.js from this host, installs this one, and it removes itself,
 * clears every cache and reloads open tabs onto the real operator app.
 */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
      await self.registration.unregister();
      const tabs = await self.clients.matchAll({ type: "window" });
      for (const tab of tabs) tab.navigate(tab.url);
    })(),
  );
});
