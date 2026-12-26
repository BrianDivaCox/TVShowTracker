const STATIC_CACHE = "tv-show-tracker-static-v1.9.1";
const STATIC_ASSETS = [
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith("tv-show-tracker-static-") && key !== STATIC_CACHE)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }

  // Skip all external APIs and CDNs (Firebase RTDB, TMDB, TVmaze, GAS, Google Fonts)
  if (url.origin !== self.location.origin) return;

  const pathname = url.pathname;

  // Always bypass cache for app shell HTML, version watcher, and service worker itself
  if (
    req.mode === "navigate" ||
    pathname === "/" ||
    pathname.endsWith("/index.html") ||
    pathname.endsWith("/version.json") ||
    pathname.endsWith("/sw.js")
  ) {
    event.respondWith(fetch(req, { cache: "no-store" }));
    return;
  }

  // Cache-first strictly for static PWA manifest and icons
  const isStaticAsset =
    pathname.endsWith("/manifest.json") ||
    pathname.includes("/icons/");

  if (!isStaticAsset) return;

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((response) => {
        if (response && response.ok && response.type === "basic") {
          const clone = response.clone();
          caches.open(STATIC_CACHE).then((cache) => cache.put(req, clone));
        }
        return response;
      });
    })
  );
});
