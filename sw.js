// Capybara Couple Arcade PWA Service Worker — Offline-First Complete Media + Controlled Update Prompt
const CACHE_VERSION = "v22-0";
const CORE_CACHE = `capy-core-${CACHE_VERSION}`;
const MEDIA_CACHE = `capy-media-${CACHE_VERSION}`;
const VALID_CACHES = new Set([CORE_CACHE, MEDIA_CACHE]);

// Core app shell cached on install (kept lean for fast first load)
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./favicon.ico",
  "./assets/icons/apple-touch-icon.png",
  "./assets/icons/favicon-32.png",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/icon-maskable-192.png",
  "./assets/icons/icon-maskable-512.png",
  "./css/base.css?v=22",
  "./css/monopoly.css?v=22",
  "./css/uno.css?v=22",
  "./css/arcade.css?v=22",
  "./css/a11y.css?v=22",
  "./css/stats.css?v=22",
  "./css/new_games.css?v=22",
  "./css/pwa.css?v=22",
  "./css/polish.css?v=22",
  "./js/i18n.js?v=22",
  "./js/audio.js?v=22",
  "./js/skins.js?v=22",
  "./js/network.js?v=22",
  "./js/core/rules.js?v=22",
  "./js/core/sync_queue.js?v=22",
  "./js/stats.js?v=22",
  "./js/stats_ui.js?v=22",
  "./js/pwa.js?v=22",
  "./js/fx.js?v=22",
  "./js/data/maps.js?v=22",
  "./js/data/events.js?v=22",
  "./js/monopoly/renderer.js?v=22",
  "./js/monopoly/engine.js?v=22",
  "./js/uno/uno.js?v=22",
  "./js/games/ludo.js?v=22",
  "./js/games/memory.js?v=22",
  "./js/games/gomoku.js?v=22",
  "./js/games/suika.js?v=22",
  "./js/games/reaction.js?v=22",
  "./js/games/rhythm.js?v=22",
  "./js/main.js?v=22",
];

// Full game media (WebP sprites/maps/tiles/bgs + MP3 BGM/SFX) warmed during idle for 100% offline play
const MEDIA_ASSETS = [
  "./assets/images/lulu_classic.webp",
  "./assets/images/lulu_bag.webp",
  "./assets/images/lulu_fox.webp",
  "./assets/images/lumei_classic.webp",
  "./assets/images/lumei_bag.webp",
  "./assets/images/lumei_bunny.webp",
  "./assets/images/map_cn.webp",
  "./assets/images/map_vn.webp",
  "./assets/images/tiles_cn.webp",
  "./assets/images/tiles_vn.webp",
  "./assets/images/bg_ludo.webp",
  "./assets/images/bg_memory.webp",
  "./assets/images/bg_gomoku.webp",
  "./assets/images/bg_suika.webp",
  "./assets/images/bg_uno.webp",
  "./assets/images/bg_reaction.webp",
  "./assets/images/bg_rhythm.webp",
  "./assets/images/uno_card_back.webp",
  "./assets/images/card_monopoly.webp",
  "./assets/images/card_uno.webp",
  "./assets/images/card_ludo.webp",
  "./assets/images/card_memory.webp",
  "./assets/images/card_gomoku.webp",
  "./assets/images/card_suika.webp",
  "./assets/images/card_reaction.webp",
  "./assets/images/card_rhythm.webp",
  "./assets/images/ludo_ai_kiwi.webp",
  "./assets/images/ludo_ai_taro.webp",
  "./assets/images/food_card_back.webp",
  "./assets/images/food_0.webp",
  "./assets/images/food_1.webp",
  "./assets/images/food_2.webp",
  "./assets/images/food_3.webp",
  "./assets/images/food_4.webp",
  "./assets/images/food_5.webp",
  "./assets/images/food_6.webp",
  "./assets/images/food_7.webp",
  "./assets/images/food_8.webp",
  "./assets/images/food_9.webp",
  "./assets/images/food_10.webp",
  "./assets/images/food_11.webp",
  "./assets/images/suika_0.webp",
  "./assets/images/suika_1.webp",
  "./assets/images/suika_2.webp",
  "./assets/images/suika_3.webp",
  "./assets/images/suika_4.webp",
  "./assets/images/suika_5.webp",
  "./assets/images/suika_6.webp",
  "./assets/images/suika_7.webp",
  "./assets/images/suika_8.webp",
  "./assets/images/suika_9.webp",
  "./assets/badges/badge_first_win.webp",
  "./assets/badges/badge_streak_3.webp",
  "./assets/badges/badge_streak_5.webp",
  "./assets/badges/badge_couple_5.webp",
  "./assets/badges/badge_veteran_10.webp",
  "./assets/badges/badge_explorer_4.webp",
  "./assets/badges/badge_grand_tour_8.webp",
  "./assets/badges/badge_perfect_legend.webp",
  "./assets/badges/badge_monopoly_tycoon.webp",
  "./assets/badges/badge_uno_ace.webp",
  "./assets/badges/badge_suika_king.webp",
  "./assets/badges/badge_arcade_speedster.webp",
  "./assets/audio/bgm_arcade.mp3",
  "./assets/audio/bgm_cn.mp3",
  "./assets/audio/bgm_uno.mp3",
  "./assets/audio/bgm_vn.mp3",
  "./assets/audio/bgm_lobby.ogg",
  "./assets/audio/bgm_lobby.mp3",
  "./assets/audio/bgm_ludo.ogg",
  "./assets/audio/bgm_ludo.mp3",
  "./assets/audio/bgm_memory.ogg",
  "./assets/audio/bgm_memory.mp3",
  "./assets/audio/bgm_gomoku.ogg",
  "./assets/audio/bgm_gomoku.mp3",
  "./assets/audio/bgm_suika.ogg",
  "./assets/audio/bgm_suika.mp3",
  "./assets/audio/bgm_reaction.ogg",
  "./assets/audio/bgm_reaction.mp3",
  "./assets/audio/bgm_rhythm_chill.ogg",
  "./assets/audio/bgm_rhythm_chill.mp3",
  "./assets/audio/bgm_rhythm_party.ogg",
  "./assets/audio/bgm_rhythm_party.mp3",
  "./assets/audio/sfx_boom.mp3",
  "./assets/audio/sfx_build.mp3",
  "./assets/audio/sfx_card.mp3",
  "./assets/audio/sfx_coin.mp3",
  "./assets/audio/sfx_dice.mp3",
  "./assets/audio/sfx_flip.mp3",
  "./assets/audio/sfx_match.mp3",
  "./assets/audio/sfx_plane.mp3",
  "./assets/audio/sfx_pop.mp3",
  "./assets/audio/sfx_splash.mp3",
  "./assets/audio/sfx_stone.mp3",
  "./assets/audio/sfx_win.mp3",
  "./assets/audio/sfx_click.ogg",
  "./assets/audio/sfx_click.mp3",
  "./assets/audio/sfx_lose.ogg",
  "./assets/audio/sfx_lose.mp3",
  "./assets/audio/sfx_score.ogg",
  "./assets/audio/sfx_score.mp3",
  "./assets/audio/sfx_countdown_tick.ogg",
  "./assets/audio/sfx_countdown_tick.mp3",
  "./assets/audio/sfx_countdown_go.ogg",
  "./assets/audio/sfx_countdown_go.mp3",
  "./assets/audio/sfx_achievement.ogg",
  "./assets/audio/sfx_achievement.mp3",
];

const MEDIA_EXT_RE = /\.(webp|png|jpe?g|svg|ico|mp3|ogg)$/i;

let warmingPromise = null;

async function precacheList(cacheName, urls, batchSize = 6) {
  const cache = await caches.open(cacheName);
  for (let i = 0; i < urls.length; i += batchSize) {
    const slice = urls.slice(i, i + batchSize);
    await Promise.all(
      slice.map(async (url) => {
        try {
          const existing = await cache.match(url, { ignoreSearch: true });
          if (existing && cacheName === MEDIA_CACHE) return;
          const resp = await fetch(url, { cache: "no-cache" });
          if (resp && resp.status === 200) {
            await cache.put(url, resp.clone());
          }
        } catch {
          // Best-effort offline warm-up; ignore single transient failures
        }
      })
    );
  }
}

function warmMediaCache() {
  if (!warmingPromise) {
    warmingPromise = precacheList(MEDIA_CACHE, MEDIA_ASSETS, 4).finally(() => {
      warmingPromise = null;
    });
  }
  return warmingPromise;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    precacheList(CORE_CACHE, CORE_ASSETS, 8).then(async () => {
      // Only auto-activate on first-ever install (no active SW yet).
      // When an active SW already controls the app, stay waiting so js/pwa.js shows a clean update prompt!
      const hasExistingActive = Boolean(self.registration && self.registration.active);
      if (!hasExistingActive) {
        await self.skipWaiting();
      }
    })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => !VALID_CACHES.has(k)).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "SKIP_WAITING") {
    self.skipWaiting();
  } else if (msg.type === "WARM_MEDIA_CACHE") {
    event.waitUntil(warmMediaCache());
  }
});

async function matchOfflineFallback(req, url) {
  const exact = await caches.match(req);
  if (exact) return exact;

  // Query-version resilient lookup (e.g. ?v=22 vs ?v=22, ?rt=1, ?game=uno)
  const noSearch = await caches.match(req, { ignoreSearch: true });
  if (noSearch) return noSearch;

  if (req.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith("/index.html")) {
    const shell =
      (await caches.match("./index.html", { ignoreSearch: true })) ||
      (await caches.match("./", { ignoreSearch: true }));
    if (shell) return shell;
  }
  return Response.error();
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Cache-first for static media (WebP/PNG/JPG/SVG/ICO/MP3/OGG) with ignoreSearch resilience
  if (MEDIA_EXT_RE.test(url.pathname)) {
    event.respondWith(
      caches.match(req, { ignoreSearch: true }).then((cached) => {
        if (cached) return cached;
        return fetch(req)
          .then((resp) => {
            if (resp && resp.status === 200) {
              const copy = resp.clone();
              const canonicalKey = `${url.origin}${url.pathname}`;
              caches.open(MEDIA_CACHE).then((c) => c.put(canonicalKey, copy));
            }
            return resp;
          })
          .catch(() => caches.match(req, { ignoreSearch: true }));
      })
    );
    return;
  }

  // Network-first with query-agnostic cache fallback for HTML / manifest / CSS / JS
  event.respondWith(
    fetch(req, { cache: "no-cache" })
      .then((resp) => {
        if (resp && resp.status === 200) {
          const copy = resp.clone();
          caches.open(CORE_CACHE).then((c) => c.put(req, copy));
        }
        return resp;
      })
      .catch(() => matchOfflineFallback(req, url))
  );
});
