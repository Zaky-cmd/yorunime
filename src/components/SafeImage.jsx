import { useEffect, useRef, useState } from 'react';

/**
 * Gambar Sanka Vollerei adalah URL langsung (host Animekompi/BacaKomik).
 * Rantai sederhana: direct no-referrer -> weserv varian kecil webp.
 * Antrean global + IntersectionObserver dipertahankan agar puluhan
 * poster tidak menembak bersamaan dan scroll tetap ringan di HP.
 */
const MAX_CONCURRENT = 8;
const RETRY_DELAY_MS = 1500;

function imageRoutes(src, width = 360, quality = 78) {
  if (!src || typeof src !== 'string') return [];
  let url;
  try { url = new URL(src); } catch { return [{ src, referrerPolicy: 'no-referrer', timeout: 8000 }]; }
  const weserv = `https://images.weserv.nl/?url=${encodeURIComponent(`ssl:${url.hostname}${url.pathname}${url.search}`)}&w=${width}&output=webp&q=${quality}`;
  return [
    { src, referrerPolicy: 'no-referrer', timeout: 8000 },
    { src: weserv, referrerPolicy: 'no-referrer', timeout: 8000 },
  ];
}

export function preferredImageUrl(src) {
  const first = Array.isArray(src) ? src.find(Boolean) : src;
  return first || undefined;
}

const successCache = new Map();
const inflight = new Map();
const queue = [];
let running = 0;

function pump() {
  while (running < MAX_CONCURRENT && queue.length) {
    const job = queue.shift();
    running += 1;
    job().finally(() => { running -= 1; pump(); });
  }
}
function enqueue(task, priority = false) {
  return new Promise((resolve) => {
    const job = () => task().then(resolve, () => resolve(null));
    if (priority) queue.unshift(job); else queue.push(job);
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
      img.onload = null; img.onerror = null;
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), route.timeout || 8000);
    img.onload = () => finish(img.naturalWidth > 0);
    img.onerror = () => finish(false);
    if (route.referrerPolicy) img.referrerPolicy = route.referrerPolicy;
    img.src = route.src;
  });
}
async function resolveCandidates(candidates, width, quality) {
  for (const candidate of candidates) {
    const cached = successCache.get(`${width}|${candidate}`);
    if (cached) return cached;
  }
  for (const candidate of candidates) {
    for (const route of imageRoutes(candidate, width, quality)) {
      // eslint-disable-next-line no-await-in-loop
      if (await tryLoad(route)) {
        successCache.set(`${width}|${candidate}`, route);
        return route;
      }
    }
  }
  return null;
}
function loadImage(candidates, width, quality, priority) {
  const key = `${width}|${candidates.join('|')}`;
  if (!inflight.has(key)) {
    const task = priority === 'eager'
      ? resolveCandidates(candidates, width, quality)
      : enqueue(() => resolveCandidates(candidates, width, quality), Boolean(priority));
    inflight.set(key, task.finally(() => inflight.delete(key)));
  }
  return inflight.get(key);
}

export default function SafeImage({
  src, alt = '', className = '', loading = 'lazy', fallback = null,
  onClick, width: widthProp = 360, quality = 78,
}) {
  const width = widthProp >= 900 && typeof window !== 'undefined'
    ? Math.min(widthProp, Math.max(640, Math.ceil((window.innerWidth * 1.6) / 10) * 10))
    : widthProp;
  const candidates = (Array.isArray(src) ? src : [src]).filter(Boolean);
  const candidatesKey = candidates.join('|');
  const [route, setRoute] = useState(null);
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
    if (!el || typeof IntersectionObserver === 'undefined') { setVisible(true); return undefined; }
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
    const attempt = (tries = 0) => {
      const rect = holderRef.current?.getBoundingClientRect();
      const inViewport = rect && rect.top < window.innerHeight * 1.5 && rect.bottom > 0;
      loadImage(candidates, width, quality, loading === 'eager' ? 'eager' : inViewport).then((result) => {
        if (cancelled) return;
        if (result) setRoute(result);
        else if (tries < 2) retryTimer = setTimeout(() => attempt(tries + 1), RETRY_DELAY_MS * (tries + 1));
        else setFailed(true);
      });
    };
    attempt(0);
    return () => { cancelled = true; clearTimeout(retryTimer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, candidatesKey]);

  if (!candidates.length || failed) return fallback;
  if (!route) {
    return <div ref={holderRef} aria-hidden="true" className={`skeleton ${className} min-h-16`} />;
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
