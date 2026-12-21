const CACHE_NAME = "child-clothes-ledger-v6";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./peerjs.min.js",
  "./apple-touch-icon.png",
  "./icon-180.png",
  "./icon-192.png",
  "./icon-512.png"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(CORE_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  // 仅清理旧版静态页面缓存，绝对不触碰 IndexedDB 本地订单与图片数据库
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("message", event => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

// HTML 主文档采用「联网优先 (1.8秒极速超时) + 离线秒回退缓存」：
// 有网打开时第一次即可自动覆盖升级到最新界面，断网打开时直接读取本地缓存，且 100% 保留 IndexedDB 旧账本数据库！
function networkFirstHTML(request) {
  return new Promise(resolve => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      caches.match(request).then(cached => {
        if (!settled && cached) {
          settled = true;
          resolve(cached);
        }
      });
    }, 1800);

    fetch(request, { cache: "no-cache" })
      .then(resp => {
        clearTimeout(timer);
        if (resp && resp.status === 200) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then(c => c.put(request, clone));
          if (!settled) {
            settled = true;
            resolve(resp);
          }
        } else if (!settled) {
          settled = true;
          caches.match(request).then(c => resolve(c || resp));
        }
      })
      .catch(() => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          caches.match(request).then(c => resolve(c || caches.match("./index.html")));
        }
      });
  });
}

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const isHTML = event.request.mode === "navigate"
    || url.pathname.endsWith("/")
    || url.pathname.endsWith(".html");

  if (isHTML) {
    event.respondWith(networkFirstHTML(event.request));
    return;
  }

  event.respondWith(
    caches.match(event.request).then(cached => {
      const fetchPromise = fetch(event.request)
        .then(networkResp => {
          if (networkResp && networkResp.status === 200) {
            const clone = networkResp.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
          }
          return networkResp;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    })
  );
});
