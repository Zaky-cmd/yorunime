/**
 * Proxy gambar YORUNIME — same-origin untuk poster/cover + halaman reader.
 * Token /stream/ host API menolak direct browser (403); function mencoba
 * beberapa kombinasi header berurutan. Parameter u hanya untuk host gambar
 * asli yang benar-benar muncul dari API (allowlist, bukan open proxy).
 * ?debug=1 mengembalikan status tiap percobaan tanpa token/URL.
 */
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const config = { maxDuration: 30 };

const API_BASE = 'https://anime.haidarxd.my.id';
const UA = 'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36';
const TOKEN_RE = /^[A-Za-z0-9._~%+-]+(?:\/[A-Za-z0-9._~%+-]+)*$/;
const ALLOWED_HOSTS = [/^img\.mangaku\.top$/, /\.mangaku\.top$/, /^storages\.animein\.net$/];

function fail(res, status, message) {
  if (res.headersSent) { res.end(); return undefined; }
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(message);
  return undefined;
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'Metode tidak didukung.');
  const url = new URL(req.url, 'http://localhost');
  const token = url.searchParams.get('t') || '';
  const raw = url.searchParams.get('u') || '';
  const debug = url.searchParams.get('debug') === '1';
  let target = null;
  if (token) {
    if (token.length > 2048 || token.includes('..') || !TOKEN_RE.test(token)) return fail(res, 400, 'Parameter gambar tidak valid.');
    target = `${API_BASE}/stream/${token}`;
  } else if (raw) {
    try {
      const u = new URL(raw);
      if (u.protocol !== 'https:' || !ALLOWED_HOSTS.some((re) => re.test(u.hostname))) return fail(res, 400, 'Parameter gambar tidak valid.');
      target = u.toString();
    } catch { return fail(res, 400, 'Parameter gambar tidak valid.'); }
  } else return fail(res, 400, 'Parameter gambar tidak valid.');

  const base = { 'User-Agent': UA, 'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8', Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5' };
  const attempts = [
    { label: 'origin+referer', headers: { ...base, Referer: `${API_BASE}/`, Origin: API_BASE } },
    { label: 'referer', headers: { ...base, Referer: `${API_BASE}/` } },
    { label: 'polos', headers: base },
  ];
  const report = [];
  for (const attempt of attempts) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let upstream;
    try {
      upstream = await fetch(target, { method: req.method, headers: attempt.headers, redirect: 'follow', signal: controller.signal });
    } catch {
      clearTimeout(timer);
      report.push({ label: attempt.label, status: 0 });
      continue;
    }
    clearTimeout(timer);
    const type = (upstream.headers.get('content-type') || '').split(';')[0];
    report.push({ label: attempt.label, status: upstream.status, contentType: type || null });
    if (!upstream.ok || !type.startsWith('image/')) {
      await upstream.body?.cancel().catch(() => {});
      continue;
    }
    if (debug) {
      await upstream.body?.cancel().catch(() => {});
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ ok: true, attempts: report }));
      return undefined;
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', type);
    const length = upstream.headers.get('content-length');
    if (length) res.setHeader('Content-Length', length);
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400, immutable');
    if (req.method === 'HEAD' || !upstream.body) { res.end(); return undefined; }
    try { await pipeline(Readable.fromWeb(upstream.body), res); } catch { if (!res.writableEnded) res.end(); }
    return undefined;
  }
  if (debug) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ ok: false, attempts: report }));
    return undefined;
  }
  return fail(res, 502, 'Gambarnya belum bisa dimuat.');
}
