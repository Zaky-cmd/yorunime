/**
 * Proxy poster YORUNIME — pola yang terbukti untuk video (api/play):
 * SATU invokasi mengambil JSON detail segar DAN gambarnya, dengan header
 * upstream yang persis sama, sehingga token /stream/<token> terikat IP
 * function ini dan gambar diambil dari IP yang sama.
 *
 * Token poster lama (dari JSON katalog yang diambil browser/Vercel lain)
 * menolak 403 dari egress function gambar — token terikat IP peminta JSON.
 * Di sini JSON dan gambar selalu sepasang dalam invokasi yang sama.
 *
 * GET /api/poster?type=anime&id=<id>[&variant=cover]
 * GET /api/poster?type=comic&id=<id>[&variant=cover]
 * Bukan open proxy: type daftar tetap, id numerik, URL gambar hanya dari
 * respons detail API untuk id itu. ?debug=1 = status percobaan saja.
 */
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const config = { maxDuration: 30 };

const API_BASE = 'https://anime.haidarxd.my.id';
const UA = 'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36';

// Header dasar yang PERSIS sama untuk JSON dan gambar (pola api/play).
const BASE_HEADERS = {
  'User-Agent': UA,
  'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
  Referer: `${API_BASE}/`,
  Origin: API_BASE,
};

const DETAIL_PATH = {
  anime: (id) => `/api/anime/detail/${id}`,
  comic: (id) => `/api/komik/detail/${id}`,
};

// Field gambar per type/variant, urutan preferensi. Raw (bila API
// menyediakannya suatu saat) duluan, lalu token /stream/.
const IMAGE_FIELDS = {
  anime: {
    poster: ['image_poster_raw', 'poster_raw', 'raw_url', 'image_poster', 'poster', 'image', 'thumbnail', 'image_cover', 'cover'],
    cover: ['image_cover_raw', 'cover_raw', 'image_cover', 'cover', 'image_poster', 'poster', 'image'],
  },
  comic: {
    poster: ['thumbnail_raw', 'poster_raw', 'raw_url', 'thumbnail', 'poster', 'cover', 'image'],
    cover: ['cover_raw', 'cover', 'thumbnail', 'poster', 'image'],
  },
};

function fail(res, status, message) {
  if (res.headersSent) { res.end(); return undefined; }
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(message);
  return undefined;
}

async function fetchWithTimeout(url, options, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal, redirect: 'follow' });
  } finally {
    clearTimeout(timer);
  }
}

function cookieHeaderFrom(headers) {
  let list = [];
  if (typeof headers.getSetCookie === 'function') list = headers.getSetCookie();
  if (!list.length) {
    const single = headers.get('set-cookie');
    if (single) list = [single];
  }
  const pairs = list
    .map((c) => String(c).split(';')[0].trim())
    .filter((c) => c.includes('='));
  return pairs.length ? pairs.join('; ') : null;
}

/** Cari URL gambar pertama menurut urutan field, menelusuri objek bersarang. */
function findImageUrl(node, fields, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 4) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findImageUrl(item, fields, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  for (const field of fields) {
    const value = node[field];
    if (typeof value === 'string' && /^https?:\/\//.test(value)) return value;
  }
  // Turun ke wadah umum dulu agar tidak mengambil gambar item terkait.
  for (const key of ['data', 'detail', 'anime', 'comic', 'result']) {
    if (node[key] && typeof node[key] === 'object') {
      const hit = findImageUrl(node[key], fields, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return fail(res, 405, 'Metode tidak didukung.');
  }
  const url = new URL(req.url, 'http://localhost');
  const type = url.searchParams.get('type') || '';
  const id = url.searchParams.get('id') || '';
  const variant = url.searchParams.get('variant') === 'cover' ? 'cover' : 'poster';
  const debug = url.searchParams.get('debug') === '1';
  if (!DETAIL_PATH[type] || !/^\d{1,12}$/.test(id)) {
    return fail(res, 400, 'Parameter poster tidak valid.');
  }

  const attempts = [];
  const note = (label, status, extra = {}) => {
    attempts.push({ label, status, ...extra });
    console.log(`[poster] type=${type} id=${id} variant=${variant} ${label} -> ${status}`);
  };
  const sendDebug = (ok) => {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ ok, type, id, variant, attempts }));
    return undefined;
  };

  // 1) JSON detail segar dalam invokasi ini; simpan cookie-nya.
  let imageUrl = null;
  let cookie = null;
  try {
    const jsonRes = await fetchWithTimeout(
      `${API_BASE}${DETAIL_PATH[type](id)}`,
      { headers: { ...BASE_HEADERS, Accept: 'application/json' } },
      20000,
    );
    cookie = cookieHeaderFrom(jsonRes.headers);
    note('json', jsonRes.status, { setCookie: Boolean(cookie) });
    if (!jsonRes.ok) {
      await jsonRes.body?.cancel().catch(() => {});
      if (debug) return sendDebug(false);
      return fail(res, 502, 'Posternya belum bisa dimuat.');
    }
    const json = await jsonRes.json();
    imageUrl = findImageUrl(json, IMAGE_FIELDS[type][variant]);
    note('field', imageUrl ? 'found' : 'missing');
  } catch (err) {
    note('json', `error:${err?.name || 'fetch'}`);
    if (debug) return sendDebug(false);
    return fail(res, 502, 'Posternya belum bisa dimuat.');
  }
  if (!imageUrl) {
    if (debug) return sendDebug(false);
    return fail(res, 404, 'Posternya belum tersedia.');
  }

  // 2) Gambar dalam invokasi yang sama, header persis sama (+cookie).
  //    Percobaan kedua tanpa Referer/Origin bila yang pertama ditolak.
  const variants = [
    { label: 'image+cookie+referer', referer: true },
    { label: 'image+cookie-noreferer', referer: false },
  ];
  let upstream = null;
  for (const v of variants) {
    const headers = {
      'User-Agent': BASE_HEADERS['User-Agent'],
      'Accept-Language': BASE_HEADERS['Accept-Language'],
      Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5',
      ...(v.referer ? { Referer: BASE_HEADERS.Referer, Origin: BASE_HEADERS.Origin } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    };
    try {
      // eslint-disable-next-line no-await-in-loop
      const attempt = await fetchWithTimeout(imageUrl, { method: req.method, headers }, 15000);
      const contentType = (attempt.headers.get('content-type') || '').split(';')[0] || null;
      note(v.label, attempt.status, { contentType });
      if (attempt.ok && contentType && contentType.startsWith('image/')) {
        upstream = attempt;
        break;
      }
      await attempt.body?.cancel().catch(() => {});
    } catch (err) {
      note(v.label, `error:${err?.name || 'fetch'}`);
    }
  }
  if (debug) {
    await upstream?.body?.cancel().catch(() => {});
    return sendDebug(Boolean(upstream));
  }
  if (!upstream) return fail(res, 502, 'Posternya belum bisa dimuat.');

  res.statusCode = 200;
  res.setHeader('Content-Type', (upstream.headers.get('content-type') || 'image/jpeg').split(';')[0]);
  const length = upstream.headers.get('content-length');
  if (length) res.setHeader('Content-Length', length);
  // Poster per id statis: CDN lama + SWR, browser sehari.
  res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400, immutable');
  if (req.method === 'HEAD' || !upstream.body) { res.end(); return undefined; }
  try {
    await pipeline(Readable.fromWeb(upstream.body), res);
  } catch {
    if (!res.writableEnded) res.end();
  }
  return undefined;
}
