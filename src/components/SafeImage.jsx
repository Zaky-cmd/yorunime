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
 * Jalur yang pertama kali berhasil diingat selama sesi (sessionStorage),
 * sehingga gambar berikutnya langsung mulai dari jalur itu dan tidak
 * mengulang jalur gagal untuk tiap poster.
 */

const STREAM_HOST = 'anime.haidarxd.my.id';
const ROUTE_KEY = 'yorunime-image-route';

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
  const routes = imageRoutes(src);
  if (!routes.length) return src;
  return routes[Math.min(preferredRoute, routes.length - 1)].src;
}

export default function SafeImage({
  src,
  alt = '',
  className = '',
  loading = 'lazy',
  fallback = null,
  onClick,
}) {
  const routes = imageRoutes(src);
  const order = routes.map((_, i) => (preferredRoute + i) % Math.max(routes.length, 1));
  const [step, setStep] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const srcRef = useRef(src);

  useEffect(() => {
    if (srcRef.current !== src) {
      srcRef.current = src;
      setStep(0);
      setLoaded(false);
    }
  }, [src]);

  if (!routes.length || step >= routes.length) return fallback;
  const routeIndex = order[step];
  const route = routes[routeIndex];

  return (
    <img
      key={`${src}-${routeIndex}`}
      src={route.src}
      alt={alt}
      loading={loading}
      referrerPolicy={route.referrerPolicy}
      onClick={onClick}
      onLoad={() => {
        rememberRoute(routeIndex);
        setLoaded(true);
      }}
      onError={() => setStep((s) => s + 1)}
      className={`${className} transition-opacity duration-500 ${loaded ? 'opacity-100' : 'opacity-0'}`}
    />
  );
}
