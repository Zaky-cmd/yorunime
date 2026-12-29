/**
 * Proxy gambar YORUNIME — cadangan same-origin untuk poster/cover.
 *
 * Gambar API berbentuk https://anime.haidarxd.my.id/stream/<token> dan
 * menolak dimuat langsung dari browser (403). Jalur utama tetap weserv
 * (varian kecil webp); function ini cadangan kedua bila weserv
 * lambat/gagal: fetch upstream dengan header Origin/Referer host API
 * (pola yang terbukti lolos di api/play), lalu pipe image/*.
 * Respons di-cache CDN lama (poster statis, token unik per gambar)
 * sehingga kunjungan berikutnya instan.
 *
 * Bukan open proxy: hanya menerima token path /stream/ dari host API.
 */
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const config = { maxDuration: 30 };

const API_BASE = 'https://anime.haidarxd.my.id';
const UA = 'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36';
// Token: segmen path aman, tanpa traversal, panjang wajar.
const TOKEN_RE = /^[A-Za-z0-9._~%+-]+(?:\/[A-Za-z0-9._~%+-]+)*$/;

function fail(res, status, message) {
  if (res.headersSent) { res.end(); return undefined; }
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(message);
  return undefined;
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return fail(res, 405, 'Metode tidak didukung.');
  }
  const url = new URL(req.url, 'http://localhost');
  const token = url.searchParams.get('t') || '';
  if (!token || token.length > 2048 || token.includes('..') || !TOKEN_RE.test(token)) {
    return fail(res, 400, 'Parameter gambar tidak valid.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let upstream;
  try {
    upstream = await fetch(`${API_BASE}/stream/${token}`, {
      method: req.method,
      headers: {
        'User-Agent': UA,
        'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
        Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5',
        Referer: `${API_BASE}/`,
        Origin: API_BASE,
      },
      redirect: 'follow',
      signal: controller.signal,
    });
  } catch {
    clearTimeout(timer);
    return fail(res, 502, 'Gambarnya belum bisa dimuat.');
  }
  clearTimeout(timer);

  const type = (upstream.headers.get('content-type') || '').split(';')[0];
  if (!upstream.ok || !type.startsWith('image/')) {
    await upstream.body?.cancel().catch(() => {});
    return fail(res, 502, 'Gambarnya belum bisa dimuat.');
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', type);
  const length = upstream.headers.get('content-length');
  if (length) res.setHeader('Content-Length', length);
  const etag = upstream.headers.get('etag');
  if (etag) res.setHeader('ETag', etag);
  // Poster statis + token unik: cache browser sehari, CDN sebulan.
  res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400, immutable');
  if (req.method === 'HEAD' || !upstream.body) { res.end(); return undefined; }
  try {
    await pipeline(Readable.fromWeb(upstream.body), res);
  } catch {
    if (!res.writableEnded) res.end();
  }
  return undefined;
}
