/* YORUNIME service worker — kunjungan ulang terasa instan.
 * - Gambar weserv: cache-first (poster yang pernah tampil langsung muncul).
 * - Aset ber-hash Vite + font: cache-first.
 * - API JSON (same-origin /api-proxy maupun host API langsung):
 *   stale-while-revalidate (katalog instan, refresh di belakang).
 * - Navigasi: network-first, fallback shell cache saat offline.
 * Stream video (/stream-proxy/, /stream/, endpoint stream) tidak pernah
 * di-cache — token terkunci IP dan kedaluwarsa.
 */
const VERSION = 'v2';
const IMG_CACHE = `yorunime-img-${VERSION}`;
const ASSET_CACHE = `yorunime-assets-${VERSION}`;
const API_CACHE = `yorunime-api-${VERSION}`;
const MAX_IMG_ENTRIES = 400;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => ![IMG_CACHE, ASSET_CACHE, API_CACHE].includes(k))
          .map((k) => caches.delete(k)),
      ))
      .then(() => self.clients.claim()),
  );
});

async function trimCache(name, max) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  if (keys.length > max) {
    await Promise.all(keys.slice(0, keys.length - max).map((k) => cache.delete(k)));
  }
}

async function cacheFirst(request, cacheName, trimTo) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok || res.type === 'opaque') {
    cache.put(request, res.clone()).then(() => { if (trimTo) trimCache(cacheName, trimTo); });
  }
  return res;
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  const network = fetch(request)
    .then((res) => {
      if (res.ok) cache.put(request, res.clone());
      return res;
    })
    .catch(() => hit);
  return hit || network;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.hostname === 'images.weserv.nl') {
    event.respondWith(cacheFirst(request, IMG_CACHE, MAX_IMG_ENTRIES));
    return;
  }
  if (url.hostname === 'anime.haidarxd.my.id') {
    if (url.pathname.startsWith('/stream/') || url.pathname.startsWith('/api/anime/stream/')) return;
    if (url.pathname.startsWith('/api/')) {
      event.respondWith(staleWhileRevalidate(request, API_CACHE));
    }
    return;
  }
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(cacheFirst(request, ASSET_CACHE));
    return;
  }
  if (url.origin === self.location.origin) {
    // Video lewat proxy same-origin: jangan pernah di-cache (Range + token).
    if (url.pathname.startsWith('/stream-proxy/')) return;
    if (url.pathname.startsWith('/api-proxy/')) {
      if (url.pathname.startsWith('/api-proxy/anime/stream/')) return;
      event.respondWith(staleWhileRevalidate(request, API_CACHE));
      return;
    }
    if (request.mode === 'navigate') {
      event.respondWith(
        fetch(request)
          .then((res) => {
            const clone = res.clone();
            caches.open(ASSET_CACHE).then((c) => c.put('/index.html', clone));
            return res;
          })
          .catch(() => caches.match('/index.html')),
      );
      return;
    }
    if (url.pathname.startsWith('/assets/')) {
      event.respondWith(cacheFirst(request, ASSET_CACHE));
    }
  }
});
