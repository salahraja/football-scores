// golboard's goal alerts (netlify/functions/goal-watch.mts sends them). Registered only when someone turns alerts on, from /following/.
// It shows the notice and opens the league's page on a tap; it keeps no cache and handles no page requests.
self.addEventListener("push", function (event) {
  var n = {};
  try { n = event.data ? event.data.json() : {}; } catch (e) { n = { title: event.data ? event.data.text() : "golboard" }; }
  event.waitUntil(self.registration.showNotification(n.title || "golboard", { body: n.body || "", tag: n.tag, data: { url: n.url || "/" }, icon: "/icon-192.png", badge: "/icon-192.png" }));
});
self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var url = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) if (list[i].url === url && "focus" in list[i]) return list[i].focus();
    return self.clients.openWindow(url);
  }));
});
