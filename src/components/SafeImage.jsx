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
const ROUTE_KEY = 'yorunime-image-route-v9';
const MAX_CONCURRENT = 6;
const ATTEMPT_TIMEOUT_MS = 10000;
const RETRY_DELAY_MS = 1500;

function imageRoutes(src, width = 360, quality = 78) {
  if (!src || typeof src !== 'string') return [];
  let url;
  try {
    url = new URL(src);
  } catch {
    return [{ src, referrerPolicy: 'no-referrer' }];
  }
  const weserv = `https://images.weserv.nl/?url=${encodeURIComponent(`ssl:${url.hostname}${url.pathname}${url.search}`)}&w=${width}&output=webp&q=${quality}`;
  if (url.hostname !== STREAM_HOST || !url.pathname.startsWith('/stream/')) {
    // Host gambar asli (reader raw_url): direct no-referrer duluan,
    // weserv cadangan, lalu proxy same-origin allowlist.
    return [
      { src, referrerPolicy: 'no-referrer', timeout: 6000 },
      { src: weserv, referrerPolicy: 'no-referrer', timeout: 6000 },
      { src: `/api/image?u=${encodeURIComponent(src)}`, referrerPolicy: 'no-referrer', timeout: 6000 },
    ];
  }
  // Direct /stream/ terbukti 403 di live: jangan hukum tiap gambar dengan
  // dua kegagalan yang sudah diketahui. Weserv (varian kecil webp) duluan,
  // direct tetap jadi fallback terakhir bila proxy ikut tumbang.
  // Rantai pendek: weserv terbukti tampil 6/6+6/6 di live. Proxy CORS
  // publik lambat/mati dan membuat tiap gambar menunggu puluhan detik
  // sebelum placeholder — dibuang. Direct no-referrer cadangan terakhir.
  // Same-origin /stream-proxy mengubah referer jadi domain sendiri;
  // gambar tidak terkunci IP seperti video, jadi jalur ini cadangan
  // kedua bila weserv rate-limit/tumbang, sebelum direct no-referrer.
  // Cadangan kedua: function same-origin api/image (header Origin/Referer
  // host API, cache CDN lama). Rewrite /stream-proxy lama diganti ini
  // karena referer domain sendiri tetap ditolak upstream.
  // Timeout weserv pendek (3,5 dtk): kegagalan/lambatnya tidak boleh
  // memakan jendela 10 detik sebelum cadangan sempat jalan — itu akar
  // poster 4/6 dalam 10 detik.
  const token = url.pathname.replace(/^\/stream\//, '');
  const sameOrigin = `/api/image?t=${encodeURIComponent(token)}`;
  // Token poster diduga terikat IP peminta JSON katalog. Bila JSON diambil
  // direct dari browser ini, <img> direct no-referrer dari IP yang sama
  // dicoba duluan; bila JSON lewat same-origin, weserv duluan.
  let catalogRoute = 'direct';
  try { catalogRoute = localStorage.getItem('yorunime-catalog-route') || 'direct'; } catch { /* abaikan */ }
  const direct = { src, referrerPolicy: 'no-referrer', timeout: 5000 };
  const viaWeserv = { src: weserv, referrerPolicy: 'no-referrer', timeout: 6000 };
  const viaFunction = { src: sameOrigin, referrerPolicy: 'no-referrer', timeout: 6000 };
  return catalogRoute === 'same'
    ? [viaWeserv, direct, viaFunction]
    : [direct, viaWeserv, viaFunction];
}

let preferredRoute = (() => {
  try {
    const saved = Number(localStorage.getItem(ROUTE_KEY));
    return saved === 1 || saved === 2 ? saved : 0;
  } catch {
    return 0;
  }
})();

function rememberRoute(index) {
  if (index === preferredRoute) return;
  preferredRoute = index;
  try {
    localStorage.setItem(ROUTE_KEY, String(index));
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

function enqueue(task, priority = false) {
  return new Promise((resolve) => {
    const job = () => task().then(resolve, () => resolve(null));
    if (priority) queue.unshift(job);
    else queue.push(job);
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
    const timer = setTimeout(() => finish(false), route.timeout || ATTEMPT_TIMEOUT_MS);
    img.onload = () => finish(img.naturalWidth > 0);
    img.onerror = () => finish(false);
    if (route.referrerPolicy) img.referrerPolicy = route.referrerPolicy;
    img.src = route.src;
  });
}

function posterRoute(poster) {
  if (!poster || !poster.type || !poster.id) return null;
  const variant = poster.variant === 'cover' ? '&variant=cover' : '';
  return {
    src: `/api/poster?type=${encodeURIComponent(poster.type)}&id=${encodeURIComponent(poster.id)}${variant}`,
    referrerPolicy: 'no-referrer',
    // Invokasi pertama mengambil JSON detail + gambar (komik bisa lambat);
    // sesudahnya CDN. Timeout longgar agar tidak menyerah sebelum jadi.
    timeout: 15000,
  };
}

async function resolveCandidates(candidates, width, quality, poster) {
  const viaPoster = posterRoute(poster);
  if (viaPoster) {
    const cachedPoster = successCache.get(`poster|${viaPoster.src}`);
    if (cachedPoster) return cachedPoster;
    // Jalur utama: function satu invokasi JSON+gambar (pola api/play
    // yang terbukti untuk video). Weserv/direct tetap cadangan di bawah.
    if (await tryLoad(viaPoster)) {
      successCache.set(`poster|${viaPoster.src}`, viaPoster);
      return viaPoster;
    }
  }
  for (const candidate of candidates) {
    const cached = successCache.get(`${width}|${candidate}`);
    if (cached) return cached;
  }
  for (const candidate of candidates) {
    const routes = imageRoutes(candidate, width, quality);
    const order = routes.map((_, i) => i); // weserv selalu duluan
    for (const routeIndex of order) {
      const route = routes[routeIndex];
      // eslint-disable-next-line no-await-in-loop
      if (await tryLoad(route)) {
        rememberRoute(routeIndex);
        successCache.set(`${width}|${candidate}`, route);
        return route;
      }
    }
  }
  return null;
}

function loadImage(candidates, width, quality, priority, poster) {
  const key = `${width}|${poster ? `${poster.type}:${poster.id}:${poster.variant || 'poster'}` : ''}|${candidates.join('|')}`;
  if (!inflight.has(key)) {
    // Prioritas viewport masuk depan antrean (tetap dibatasi konkurensi
    // agar tidak burst); hanya eager/hero yang bypass antrean.
    const task = priority === 'eager'
      ? resolveCandidates(candidates, width, quality, poster)
      : enqueue(() => resolveCandidates(candidates, width, quality, poster), Boolean(priority));
    inflight.set(key, task.finally(() => inflight.delete(key)));
  }
  return inflight.get(key);
}

/* ---------- Komponen ---------- */

export default function SafeImage({
  src,
  poster = null,
  alt = '',
  className = '',
  loading = 'lazy',
  fallback = null,
  onClick,
  width: widthProp = 360,
  quality = 78,
}) {
  const width = widthProp >= 900 && typeof window !== 'undefined'
    ? Math.min(widthProp, Math.max(640, Math.ceil((window.innerWidth * 1.6) / 10) * 10))
    : widthProp;
  const candidates = (Array.isArray(src) ? src : [src]).filter(Boolean);
  const candidatesKey = `${poster ? `${poster.type}:${poster.id}:${poster.variant || 'poster'}` : ''}|${candidates.join('|')}`;
  const [route, setRoute] = useState(() => {
    for (const candidate of candidates) {
      const cached = successCache.get(`${width}|${candidate}`);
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
        const cached = successCache.get(`${width}|${candidate}`);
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
    if (!visible || route || (!candidates.length && !poster)) return undefined;
    let cancelled = false;
    let retryTimer;
    const attempt = (tries = 0) => {
      const rect = holderRef.current?.getBoundingClientRect();
      const inViewport = rect && rect.top < window.innerHeight * 1.5 && rect.bottom > 0;
      loadImage(candidates, width, quality, loading === 'eager' ? 'eager' : inViewport, poster).then((result) => {
        if (cancelled) return;
        if (result) {
          setRoute(result);
        } else if (tries < 2) {
          retryTimer = setTimeout(() => attempt(tries + 1), RETRY_DELAY_MS * (tries + 1));
        } else {
          setFailed(true);
        }
      });
    };
    attempt(0);
    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, candidatesKey]);

  if ((!candidates.length && !poster) || failed) return fallback;
  if (!route) {
    return (
      <div
        ref={holderRef}
        aria-hidden="true"
        className={`skeleton ${className} min-h-16`}
      />
    );
  }
  return (
    <img
      src={route.src}
      alt={alt}
      loading={loading}
      decoding="async"
      fetchPriority={loading === 'eager' ? 'high' : 'auto'}
      referrerPolicy={route.referrerPolicy}
      onClick={onClick}
      className={className}
    />
  );
}
