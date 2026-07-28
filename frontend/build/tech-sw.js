/* SMW Field Tech — minimal PWA service worker.
 * Strategy:
 *  - Network-first for API requests (/api/...).
 *  - Stale-while-revalidate for the SPA shell + static assets so techs can
 *    open the app on a slow site and still see the last-loaded UI.
 *  - All caches are scoped to /tech/ so the marketing site is unaffected.
 */
const CACHE = "smw-tech-v1";
const SHELL_URLS = ["/tech/today", "/tech/login", "/tech-manifest.json"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL_URLS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Never intercept backend API calls — always go to network.
  if (url.pathname.startsWith("/api/")) return;

  // SPA navigations: network-first with cache fallback so the shell loads
  // even when offline.
  if (req.mode === "navigate" || (req.headers.get("accept") || "").includes("text/html")) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match(req).then((m) => m || caches.match("/tech/today")))
    );
    return;
  }

  // Static asset (JS/CSS/img): stale-while-revalidate.
  event.respondWith(
    caches.match(req).then((cached) => {
      const fetcher = fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type !== "opaque") {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || fetcher;
    })
  );
});
