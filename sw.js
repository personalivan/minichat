/* MiniChat service worker.
   Кеширует статику (оболочка приложения открывается мгновенно и оффлайн);
   данные — Firestore, он кешируется сам (enableIndexedDbPersistence).
   При изменении статики поднимите версию CACHE — иначе клиенты останутся
   со старыми css/js. */
var CACHE = "minichat-v13";
var PRECACHE = [
  "./",
  "./index.html",
  "./css/style.css",
  "./js/app.js",
  "./js/firebase-config.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png"
];

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) { return c.addAll(PRECACHE); }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET") return;
  var url = new URL(e.request.url);

  // Свои файлы: навигация — сеть с откатом в кеш, статика — кеш с фоном
  if (url.origin === location.origin) {
    if (e.request.mode === "navigate") {
      e.respondWith(
        fetch(e.request).then(function (r) {
          var cl = r.clone();
          caches.open(CACHE).then(function (c) { c.put("./index.html", cl); });
          return r;
        }).catch(function () { return caches.match("./index.html"); })
      );
    } else {
      e.respondWith(
        caches.match(e.request).then(function (hit) {
          return hit || fetch(e.request).then(function (r) {
            if (r.ok) {
              var cl = r.clone();
              caches.open(CACHE).then(function (c) { c.put(e.request, cl); });
            }
            return r;
          });
        })
      );
    }
    return;
  }

  // CDN Firebase и Google Fonts — кешируем при первом получении
  if (/gstatic\.com|googleapis\.com$/.test(url.hostname)) {
    e.respondWith(
      caches.match(e.request).then(function (hit) {
        return hit || fetch(e.request).then(function (r) {
          if (r.ok || r.type === "opaque") {
            var cl = r.clone();
            caches.open(CACHE).then(function (c) { c.put(e.request, cl); });
          }
          return r;
        });
      })
    );
  }
});
