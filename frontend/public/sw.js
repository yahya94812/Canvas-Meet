/* Canvas-Meet service worker.
 *
 * Strategy:
 *   - Precache the app shell (index.html + manifest) on install.
 *   - Cache-first for static assets (JS/CSS chunks are content-hashed, so a
 *     cached chunk is always safe to reuse).
 *   - Network-only for everything else (API calls, WebSocket upgrades, OAuth
 *     redirects) — these must always hit the network.
 *
 * The SW intentionally does NOT cache the Excalidraw chunks aggressively on
 * install (they're large); they get cached on first fetch via the runtime
 * cache and reused on subsequent loads.
 */

const CACHE_VERSION = "canvas-meet-v1";
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

// App shell: the bare minimum needed to render the SPA skeleton.
const SHELL_URLS = ["/", "/index.html", "/manifest.webmanifest", "/favicon.svg"];

// --- Install: precache the app shell ----------------------------------------
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await cache.addAll(SHELL_URLS).catch(() => {
        // If any shell URL fails (e.g. offline during first install), don't
        // abort the whole install — the runtime cache will fill in.
      });
      await self.skipWaiting();
    })()
  );
});

// --- Activate: clean up old caches ------------------------------------------
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => !key.startsWith(CACHE_VERSION))
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

// --- Fetch: route requests to the right strategy ----------------------------
self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Only handle GET. POST (auth, room create), WebSocket upgrades, and
  // non-GET requests must always go to the network.
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Network-only: API calls, OAuth, WebSocket, LiveKit media.
  // These are never cached — they require a live server.
  if (
    url.pathname.startsWith("/auth") ||
    url.pathname.startsWith("/rooms") ||
    url.pathname.startsWith("/livekit") ||
    url.pathname.startsWith("/ws/") ||
    url.protocol === "ws:" ||
    url.protocol === "wss:"
  ) {
    return; // let the browser handle it (network)
  }

  // Same-origin only — never cache cross-origin (LiveKit, Google, etc.).
  if (url.origin !== self.location.origin) return;

  // Cache-first for hashed static assets (/assets/...).
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(cacheFirst(request, RUNTIME_CACHE));
    return;
  }

  // Navigation requests (HTML pages): serve the cached shell when offline,
  // otherwise fetch fresh and update the shell cache in the background.
  if (request.mode === "navigate") {
    event.respondWith(networkFirstForShell(request));
    return;
  }

  // Other same-origin GETs (favicon, manifest, icons): cache-first.
  event.respondWith(cacheFirst(request, SHELL_CACHE));
});

// --- Strategies --------------------------------------------------------------

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response && response.status === 200 && response.type === "basic") {
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    // Offline and not cached — return a minimal fallback for navigations.
    if (request.mode === "navigate") {
      return cache.match("/index.html");
    }
    throw new Error("Offline and resource not cached");
  }
}

async function networkFirstForShell(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.status === 200) {
      cache.put("/index.html", response.clone());
    }
    return response;
  } catch {
    // Offline: serve the cached shell so the SPA can still boot.
    const cached = await cache.match("/index.html");
    return cached || (await cache.match("/"));
  }
}

// --- Allow the page to trigger an immediate update --------------------------
self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") {
    self.skipWaiting();
  }
});
