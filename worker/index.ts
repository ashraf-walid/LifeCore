// worker/index.ts
// ─────────────────────────────────────────────────────────────────────────────
// Custom Service Worker logic injected into the main sw.js by next-pwa.
// Handles Web Push events and Notification click routing.
// ─────────────────────────────────────────────────────────────────────────────

declare const self: ServiceWorkerGlobalScope;

// 1. Receiving and displaying push notifications
self.addEventListener("push", (event: PushEvent) => {
  if (!event.data) return;

  let data = {
    title: "Life Core",
    body: "إشعار جديد",
    url: "/",
    icon: "/icons/icon-192x192.png",
    badge: "/icons/icon-192x192.png",
  };

  try {
    data = { ...data, ...event.data.json() };
  } catch {
    data.body = event.data.text() || data.body;
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: data.icon || "/icons/icon-192x192.png",
      badge: data.badge || "/icons/icon-192x192.png",
      dir: "rtl",
      lang: "ar",
      data: { url: data.url || "/" },
    })
  );
});

// 2. Handling notification click (Focus or Open window)
self.addEventListener("notificationclick", (event: NotificationEvent) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || "/";

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url.includes(self.location.origin) && "focus" in client) {
            client.navigate(targetUrl);
            return client.focus();
          }
        }
        if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
      })
  );
});
