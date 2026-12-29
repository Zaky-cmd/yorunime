import { useEffect, useRef, useState } from 'react';

/**
 * Gambar dari API HaidarPlay berbentuk https://anime.haidarxd.my.id/stream/<token>
 * (proxy terkunci). Di situs live gambar itu menolak dimuat langsung (403),
 * jadi tiap gambar dicoba berurutan lewat beberapa jalur muat untuk URL yang
 * sama persis — sumber datanya tidak berubah, proxy hanya jalur muat:
 *
 *   0. langsung, referrer bawaan browser (mengirim origin situs)
 *   1. langsung, tanpa referrer
 *   2. proxy gambar images.weserv.nl
 *   3. proxy CORS corsproxy.link
 *   4. proxy CORS AllOrigins
 *
 * Pelajaran dari verifikasi live: hero (eager, sedikit gambar) berhasil,
 * tetapi puluhan poster kartu yang menembak semua jalur sekaligus semuanya
 * gagal — burst request membuat proxy/upstream menolak. Karena itu:
 *
 * - `src` boleh array kandidat berurutan (poster lalu cover, thumbnail lalu
 *   cover); rantai jalur dicoba untuk tiap kandidat sebelum placeholder.
 * - Pemuatan lewat antrean global maks 4 gambar bersamaan, dan hanya mulai
 *   saat gambar mendekati viewport (IntersectionObserver) kecuali eager.
 * - URL yang sama di banyak tempat (hero + kartu) di-dedupe: satu proses
 *   muat, hasilnya dipakai bersama.
 * - Jalur sukses terakhir hanya jadi urutan awal percobaan berikutnya;
 *   kegagalan tetap lanjut ke jalur lain, tidak pernah mengunci.
 * - Bila semua jalur gagal, dicoba sekali lagi setelah jeda (throttle
 *   sesaat biasanya pulih), baru placeholder.
 */

const STREAM_HOST = 'anime.haidarxd.my.id';
const ROUTE_KEY = 'yorunime-image-route';
const MAX_CONCURRENT = 4;
const ATTEMPT_TIMEOUT_MS = 12000;
const RETRY_DELAY_MS = 4000;

function imageRoutes(src) {
  if (!src || typeof src !== 'string') return [];
  let url;
  try {
    url = new URL(src);
  } catch {
    return [{ src, referrerPolicy: 'no-referrer' }];
  }
  if (url.hostname !== STREAM_HOST || !url.pathname.startsWith('/stream/')) {
    return [{ src, referrerPolicy: 'no-referrer' }];
  }
  const weserv = `https://images.weserv.nl/?url=${encodeURIComponent(`ssl:${url.hostname}${url.pathname}`)}`;
  return [
    { src, referrerPolicy: undefined },
    { src, referrerPolicy: 'no-referrer' },
    { src: weserv, referrerPolicy: 'no-referrer' },
    { src: `https://corsproxy.link/?url=${encodeURIComponent(src)}`, referrerPolicy: 'no-referrer' },
    { src: `https://api.allorigins.win/raw?url=${encodeURIComponent(src)}`, referrerPolicy: 'no-referrer' },
  ];
}

let preferredRoute = (() => {
  try {
    const saved = Number(sessionStorage.getItem(ROUTE_KEY));
    return Number.isInteger(saved) && saved > 0 ? saved : 0;
  } catch {
    return 0;
  }
})();

function rememberRoute(index) {
  if (index === preferredRoute) return;
  preferredRoute = index;
  try {
    sessionStorage.setItem(ROUTE_KEY, String(index));
  } catch {
    /* abaikan */
  }
}

/** URL gambar lewat jalur yang terakhir terbukti berhasil (untuk atribut poster video). */
export function preferredImageUrl(src) {
  const first = Array.isArray(src) ? src.find(Boolean) : src;
  const routes = imageRoutes(first);
  if (!routes.length) return first;
  return routes[Math.min(preferredRoute, routes.length - 1)].src;
}

/* ---------- Antrean muat global ---------- */

const successCache = new Map(); // kandidat URL -> { src, referrerPolicy }
const inflight = new Map(); // kunci kandidat -> Promise
const queue = [];
let running = 0;

function pump() {
  while (running < MAX_CONCURRENT && queue.length) {
    const job = queue.shift();
    running += 1;
    job().finally(() => {
      running -= 1;
      pump();
    });
  }
}

function enqueue(task) {
  return new Promise((resolve) => {
    queue.push(() => task().then(resolve, () => resolve(null)));
    pump();
  });
}

function tryLoad(route) {
  return new Promise((resolve) => {
    const img = new Image();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), ATTEMPT_TIMEOUT_MS);
    img.onload = () => finish(img.naturalWidth > 0);
    img.onerror = () => finish(false);
    if (route.referrerPolicy) img.referrerPolicy = route.referrerPolicy;
    img.src = route.src;
  });
}

async function resolveCandidates(candidates) {
  for (const candidate of candidates) {
    const cached = successCache.get(candidate);
    if (cached) return cached;
  }
  for (const candidate of candidates) {
    const routes = imageRoutes(candidate);
    const order = routes.map((_, i) => (preferredRoute + i) % Math.max(routes.length, 1));
    for (const routeIndex of order) {
      const route = routes[routeIndex];
      // eslint-disable-next-line no-await-in-loop
      if (await tryLoad(route)) {
        rememberRoute(routeIndex);
        successCache.set(candidate, route);
        return route;
      }
    }
  }
  return null;
}

function loadImage(candidates) {
  const key = candidates.join('|');
  if (!inflight.has(key)) {
    inflight.set(
      key,
      enqueue(() => resolveCandidates(candidates)).finally(() => inflight.delete(key)),
    );
  }
  return inflight.get(key);
}

/* ---------- Komponen ---------- */

export default function SafeImage({
  src,
  alt = '',
  className = '',
  loading = 'lazy',
  fallback = null,
  onClick,
}) {
  const candidates = (Array.isArray(src) ? src : [src]).filter(Boolean);
  const candidatesKey = candidates.join('|');
  const [route, setRoute] = useState(() => {
    for (const candidate of candidates) {
      const cached = successCache.get(candidate);
      if (cached) return cached;
    }
    return null;
  });
  const [failed, setFailed] = useState(false);
  const [visible, setVisible] = useState(loading === 'eager');
  const holderRef = useRef(null);

  useEffect(() => {
    setRoute(() => {
      for (const candidate of candidatesKey.split('|')) {
        const cached = successCache.get(candidate);
        if (cached) return cached;
      }
      return null;
    });
    setFailed(false);
    if (loading === 'eager') setVisible(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidatesKey]);

  useEffect(() => {
    if (visible || route) return undefined;
    const el = holderRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '600px 600px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible, route, candidatesKey]);

  useEffect(() => {
    if (!visible || route || !candidates.length) return undefined;
    let cancelled = false;
    let retryTimer;
    const attempt = (isRetry) => {
      loadImage(candidates).then((result) => {
        if (cancelled) return;
        if (result) {
          setRoute(result);
        } else if (!isRetry) {
          retryTimer = setTimeout(() => attempt(true), RETRY_DELAY_MS);
        } else {
          setFailed(true);
        }
      });
    };
    attempt(false);
    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, candidatesKey]);

  if (!candidates.length || failed) return fallback;
  if (!route) {
    return (
      <div
        ref={holderRef}
        aria-hidden="true"
        className={`${className} min-h-16 animate-pulse bg-panel`}
      />
    );
  }
  return (
    <img
      src={route.src}
      alt={alt}
      loading={loading}
      referrerPolicy={route.referrerPolicy}
      onClick={onClick}
      className={className}
    />
  );
}
