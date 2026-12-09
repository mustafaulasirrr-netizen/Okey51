// 51 Okey — basit önbellek: uygulama kabuğu çevrimdışı da açılır, oyun verisi canlı bağlantıdan gelir.
const CACHE = "okey51-v2";
const SHELL = ["/", "/index.html", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.pathname === "/ws" || u.origin !== location.origin) return;
  // Önce ağ (güncel sürüm), ağ yoksa önbellek
  e.respondWith(
    fetch(e.request).then((r) => { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); return r; })
      .catch(() => caches.match(e.request).then((r) => r || caches.match("/")))
  );
});

// Telefon bildirimi: arkadaşın seni masaya çağırınca (uygulama kapalıyken de) gösterilir
self.addEventListener("push", (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { b: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.t || "51 Okey", {
    body: d.b || "Masaya çağrıldın", icon: "/icon-192.png", badge: "/icon-192.png", tag: "inv-" + (d.r || ""), renotify: true,
    vibrate: [200, 100, 200], data: { r: d.r || "" }, actions: [{ action: "go", title: "Masaya git" }],
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const r = (e.notification.data || {}).r, url = r ? "/?davet=" + encodeURIComponent(r) : "/";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
    const c = cs.find((x) => new URL(x.url).origin === location.origin);
    if (c) return c.navigate(url).then((w) => (w || c).focus()).catch(() => self.clients.openWindow(url));
    return self.clients.openWindow(url);
  }));
});
