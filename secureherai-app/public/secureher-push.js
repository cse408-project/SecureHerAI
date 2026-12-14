self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data?.json() ?? {}; } catch { /* Use the generic message. */ }
  event.waitUntil(self.registration.showNotification(data.title ?? "SecureHerAI", {
    body: data.body ?? "Open SecureHerAI to view your safety update.",
    tag: "secureher-safety",
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.tripId ? "/map" : "/sos?view=inbox", self.location.origin);
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clients) => {
    const client = clients.find((item) => new URL(item.url).origin === target.origin);
    if (!client) return self.clients.openWindow(target.href);
    await client.navigate(target.href);
    return client.focus();
  }));
});
