/*
 * Web push for the console PWA (row 11.17), imported into the Workbox service worker
 * (vite.config.ts `workbox.importScripts`). The payload is { title, body, data } from
 * services/platform/notifications/src/modules/notifications/services/channels.service.ts; `data.consoleLink` is a console path.
 */
self.addEventListener("push", (event) => {
  let msg = {};
  try {
    msg = event.data ? event.data.json() : {};
  } catch {
    msg = {};
  }
  const data = msg.data || {};
  event.waitUntil(
    self.registration.showNotification(msg.title || "Academorix", {
      body: msg.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: data.notificationId || undefined,
      data,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const link = event.notification.data && event.notification.data.consoleLink;
  // Only same-origin paths: a payload never navigates the console elsewhere.
  const path =
    typeof link === "string" && link.startsWith("/") && !link.startsWith("//") ? link : "/";
  const url = new URL(path, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      const open = wins.find((w) => w.url.startsWith(self.location.origin));
      if (open) return open.focus().then((w) => (w && "navigate" in w ? w.navigate(url) : w));
      return self.clients.openWindow(url);
    }),
  );
});
