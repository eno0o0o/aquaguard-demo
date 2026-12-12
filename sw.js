// AquaGuard 展示版快取：一律「網路優先」，有網路就拿最新版，沒網路才用快取（離線也能開）。
// 影片（media/）不經過這裡，避免 iPhone 播放分段請求出錯。
const CACHE = "ag-20261212192332";
const SHELL = ["./", "index.html", "app.js", "style.css", "manifest.webmanifest", "icons/icon-192.png", "icons/favicon-32.png", "logo_mark.png", "logo_mark_lg.png", "data/cameras.json", "data/d54fb8d8b4.json", "data/144172612a.json", "data/71ba4eadc8.json", "data/0b9d9a1e60.json"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.includes("/media/")) return;
  e.respondWith(fetch(u.href, { cache: "no-cache", credentials: "same-origin" })
    .then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(k => k.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(h => h || caches.match("./"))));
});
