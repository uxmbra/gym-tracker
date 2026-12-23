// Keeps the app opening with no signal. Data is handled separately in store.js.
const CACHE = 'gym-v1';
const SHELL = ['./', 'style.css', 'app.js', 'charts.js', 'logic.js', 'plan.js', 'store.js', 'demo.js', 'config.js', 'vendor/supabase.js', 'manifest.webmanifest', 'icons/icon-192.png',
  'fonts/barlow-latin-400-normal.woff2', 'fonts/barlow-latin-500-normal.woff2', 'fonts/barlow-latin-600-normal.woff2', 'fonts/barlow-condensed-latin-600-normal.woff2', 'fonts/barlow-condensed-latin-700-normal.woff2'];
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); });
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('gym-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // The page address can carry a one-time login code, so it is always cached under './'.
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(key);
    const network = fetch(e.request).then((r) => { if (r.ok) cache.put(key, r.clone()); return r; });
    if (!cached) return network;
    network.catch(() => {});
    return Promise.race([network.catch(() => cached), new Promise((ok) => setTimeout(() => ok(cached), 2500))]);
  })());
});
