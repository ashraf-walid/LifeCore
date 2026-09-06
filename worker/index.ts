// worker/index.ts
// ─────────────────────────────────────────────────────────────────────────────
// Custom Service Worker logic injected into the main sw.js by next-pwa.
// Handles Web Push events and Notification click routing.
// ─────────────────────────────────────────────────────────────────────────────

// 1. Receiving and displaying push notifications
(self as any).addEventListener("push", (event: any) => {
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
    (self as any).registration.showNotification(data.title, {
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
(self as any).addEventListener("notificationclick", (event: any) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || "/";

  event.waitUntil(
    (self as any).clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList: any[]) => {
        for (const client of clientList) {
          if (client.url.includes((self as any).location.origin) && "focus" in client) {
            client.navigate(targetUrl);
            return client.focus();
          }
        }
        if ((self as any).clients.openWindow) return (self as any).clients.openWindow(targetUrl);
      })
  );
});

// 3. Clean up legacy problematic cache
(self as any).addEventListener("activate", (event: any) => {
  event.waitUntil(
    caches.delete("app-pages-cache")
  );
});
