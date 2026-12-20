// Capybara 6-in-1 Arcade PWA Service Worker — Offline-Capable & Fast Media Cache
const CACHE_NAME = "capy-arcade-v12-1";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./favicon.ico",
  "./assets/icons/apple-touch-icon.png",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/icon-maskable-512.png",
  "./assets/icons/favicon-32.png",
  "./css/base.css?v=12",
  "./css/monopoly.css?v=12",
  "./css/uno.css?v=12",
  "./css/arcade.css?v=12",
  "./js/i18n.js?v=12",
  "./js/audio.js?v=12",
  "./js/skins.js?v=12",
  "./js/network.js?v=12",
  "./js/data/maps.js?v=12",
  "./js/data/events.js?v=12",
  "./js/monopoly/renderer.js?v=12",
  "./js/monopoly/engine.js?v=12",
  "./js/uno/uno.js?v=12",
  "./js/games/ludo.js?v=12",
  "./js/games/memory.js?v=12",
  "./js/games/gomoku.js?v=12",
  "./js/games/suika.js?v=12",
  "./js/main.js?v=12",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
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

  // Cache-first for static media (WebP images, PNG icons, MP3 audio) for instant mobile loading
  if (/\.(webp|png|ico|mp3)$/i.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((resp) => {
          if (resp && resp.status === 200) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return resp;
        });
      })
    );
    return;
  }

  // Network-first with cache fallback for HTML / CSS / JS so GitHub Pages updates arrive immediately
  event.respondWith(
    fetch(req, { cache: "no-cache" })
      .then((resp) => {
        if (resp && resp.status === 200) {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return resp;
      })
      .catch(() => caches.match(req))
  );
});
