// Service de la page iPhone : reçoit les notifications (bilan de fin de journée) et ouvre l'appli quand on touche.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let m = { titre: "Board du snack", corps: "", url: "./" };
  try { m = { ...m, ...e.data.json() }; } catch { /* message vide */ }
  e.waitUntil(self.registration.showNotification(m.titre, { body: m.corps, icon: "icones/icone-192.png", badge: "icones/icone-192.png", data: { url: m.url } }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "./";
  e.waitUntil(self.clients.matchAll({ type: "window" }).then((liste) => {
    for (const c of liste) if ("focus" in c) return c.focus();
    return self.clients.openWindow(url);
  }));
});
