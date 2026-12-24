// Service worker for phone notifications only. It has no fetch handler and keeps no app files,
// so the app loads and updates exactly as it does without it. Registered by src/push-page.js once notifications are turned on.
const PUSH_LINK_CACHE = "finance-push-link"; // holds the one link last tapped, until the app reads it

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// iPhone takes the permission away if a push ever shows nothing, so something is always shown.
self.addEventListener("push", (event) => {
  let message = {};
  try { message = event.data.json() || {}; } catch (error) { message = {}; }
  event.waitUntil(self.registration.showNotification(String(message.title || "Finance OS"), {
    body: String(message.body || (message.title ? "" : "Open the app to see what is new.")),
    tag: String(message.tag || "general"),
    icon: "icon.png",
    data: { url: String(message.url || "./") },
  }));
});

// Leaves the link where the app looks when it comes to the front (iPhone may open the app without it), then opens the app.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const appAddress = self.registration.scope;
    let link = new URL((event.notification.data && event.notification.data.url) || "./", appAddress);
    if (!link.href.startsWith(appAddress)) link = new URL(appAddress);
    const cache = await caches.open(PUSH_LINK_CACHE);
    await cache.put("push-link", new Response(JSON.stringify({ search: link.search, tapped_ms: Date.now() })));
    const openWindows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const appWindow = openWindows.find((client) => client.url.startsWith(appAddress) && !/(guide|preview)\.html/.test(client.url));
    if (!appWindow) { await self.clients.openWindow(link.href); return; }
    await appWindow.focus().catch(() => {});
    appWindow.postMessage({ kind: "push-link" });
  })());
});
