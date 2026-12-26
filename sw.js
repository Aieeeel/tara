// Keeps the app itself on the phone, so it opens without internet. Map pictures are never stored here.
const V = 'tara-1';
const FILES = ['./', 'index.html', 'style.css', 'core.js', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-180.png', 'vendor/leaflet.js', 'vendor/leaflet.css', 'vendor/barlow-latin-400-normal.woff2', 'vendor/barlow-latin-600-normal.woff2', 'vendor/barlow-condensed-latin-600-normal.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('tara-') && x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // Newest version first; the stored copy when there is no internet or it is slow
  e.respondWith((async () => {
    const c = await caches.open(V), key = e.request.mode === 'navigate' ? './' : e.request, old = await c.match(key);
    const net = fetch(e.request).then(r => { if (r.ok) c.put(key, r.clone()); return r; });
    if (!old) return net;
    net.catch(() => {});
    return Promise.race([net.then(r => r.ok ? r : old), new Promise(r => setTimeout(() => r(old), 2500))]).catch(() => old);
  })());
});
