const CACHE_NAME = "nafaes-pwa-shell-v4";
const OFFLINE_URL = "/offline.html";
const PRECACHE_URLS = [OFFLINE_URL, "/logo.jpg", "/pwa-icon.svg", "/pwa-icon-192.svg", "/manifest.webmanifest", "/customer-manifest.webmanifest", "/engagement.js"];
const CACHEABLE_STATIC_PATHS = new Set(["/logo.jpg", "/pwa-icon.svg", "/pwa-icon-192.svg", "/manifest.webmanifest", "/customer-manifest.webmanifest", "/engagement.js"]);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(
        names.filter((name) => name.startsWith("nafaes-pwa-shell-") && name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API responses, sessions, customer records, or transactions.
  if (url.pathname.startsWith("/api/")) return;

  // All application pages stay network-only. When offline, show a neutral
  // offline notice instead of replaying stale customer or manager information.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cachedOfflinePage = await caches.match(OFFLINE_URL);
        return cachedOfflinePage || new Response("أنت غير متصل بالإنترنت.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" }
        });
      })
    );
    return;
  }

  // Cache only the small, public application shell assets listed above.
  if (!CACHEABLE_STATIC_PATHS.has(url.pathname)) return;
  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok && response.type === "basic") {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, response.clone());
    }
    return response;
  })());
});


function safeNotificationTarget(value) {
  try {
    const target = new URL(String(value || "/"), self.location.origin);
    return target.origin === self.location.origin ? target.href : self.location.origin + "/";
  } catch {
    return self.location.origin + "/";
  }
}

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = { body: event.data ? event.data.text() : "" };
  }
  const title = String(message.title || "نفائس الدار").slice(0, 120);
  const body = String(message.body || "لديك إشعار جديد.").slice(0, 240);
  const options = {
    body,
    icon: "/pwa-icon.svg",
    badge: "/pwa-icon-192.svg",
    data: { url: safeNotificationTarget(message.url) },
    tag: message.id ? "nafaes-" + String(message.id).slice(0, 40) : (message.category ? "nafaes-" + String(message.category).slice(0, 24) : "nafaes-update"),
    renotify: false
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = safeNotificationTarget(event.notification.data && event.notification.data.url);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin === self.location.origin) {
        const navigated = await client.navigate(targetUrl).catch(() => null);
        return (navigated || client).focus();
      }
    }
    return self.clients.openWindow(targetUrl);
  })());
});
