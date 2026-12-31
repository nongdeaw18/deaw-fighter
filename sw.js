// High School Fighter — Lightweight Asset Cache Service Worker
// Caches ./assets/** images/sprites locally (stale-while-revalidate) for instant repeat loads.
// Always fetches HTML/JS/CSS network-first so version updates appear right away.
const CACHE_NAME = "hsf-assets-v4";

self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Cache static game assets (sprites, FX, backgrounds, UI icons)
  if (url.pathname.includes("/assets/")) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req).then((cached) => {
          const fetchProm = fetch(req).then((res) => {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          }).catch(() => cached);
          return cached || fetchProm;
        })
      )
    );
  }
});
