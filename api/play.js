/**
 * Proxy putar YORUNIME — satu invokasi mengambil JSON stream DAN byte video,
 * dengan sesi upstream yang konsisten.
 *
 * Bukti live: token terkunci IP (stream_policy.lock_mode="ip") dan bahkan
 * satu invokasi masih STREAM_IP_MISMATCH. Hipotesis yang diuji di sini:
 * sesi diikat cookie Set-Cookie dari respons JSON, header harus persis sama
 * antara JSON dan video, dan X-Forwarded-For pengguna tidak boleh bocor ke
 * upstream. Percobaan berurutan dalam invokasi yang sama:
 *   1. stream_url + cookie + referer API
 *   2. stream_url tanpa referer (+ cookie)
 *   3. raw_url + cookie + referer API
 *   4. raw_url tanpa referer (+ cookie)
 * Status tiap percobaan dicatat ke log function (tanpa token/URL).
 * Mode ?debug=1 mengembalikan ringkasan status percobaan (tanpa token/IP).
 */
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const config = { maxDuration: 60 };

const API_BASE = 'https://anime.haidarxd.my.id';
const QUALITIES = ['360p', '480p', '720p', '1080p'];
const UA = 'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36';

// Header dasar yang PERSIS sama untuk JSON dan video.
const BASE_HEADERS = {
  'User-Agent': UA,
  'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
  Referer: `${API_BASE}/`,
  Origin: API_BASE,
};

function fail(res, status, message) {
  if (res.headersSent) { res.end(); return; }
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(message);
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

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return fail(res, 405, 'Metode tidak didukung.');
  }
  const url = new URL(req.url, 'http://localhost');
  const episode = url.searchParams.get('episode') || '';
  const quality = url.searchParams.get('quality') || '480p';
  const debug = url.searchParams.get('debug') === '1';
  if (!/^\d{1,12}$/.test(episode) || !QUALITIES.includes(quality)) {
    return fail(res, 400, 'Parameter episode/kualitas tidak valid.');
  }

  const attempts = [];
  const note = (label, status, extra = {}) => {
    attempts.push({ label, status, ...extra });
    console.log(`[play] episode=${episode} q=${quality} ${label} -> ${status}`);
  };

  // 1) JSON stream dengan sesi konsisten; simpan cookie-nya.
  let servers;
  let cookie = null;
  let policy = null;
  try {
    const jsonRes = await fetchWithTimeout(
      `${API_BASE}/api/anime/stream/${episode}`,
      { headers: { ...BASE_HEADERS, Accept: 'application/json' } },
      15000,
    );
    cookie = cookieHeaderFrom(jsonRes.headers);
    note('json', jsonRes.status, { setCookie: Boolean(cookie) });
    if (!jsonRes.ok) {
      if (debug) return sendDebug(res, episode, quality, policy, attempts);
      return fail(res, 502, 'Sumber video lagi bermasalah. Coba lagi bentar lagi.');
    }
    const json = await jsonRes.json();
    servers = Array.isArray(json?.data?.servers) ? json.data.servers : [];
    const p = json?.data?.stream_policy;
    if (p) policy = { lockMode: p.lock_mode || null, boundIpCount: Array.isArray(p.bound_ips) ? p.bound_ips.length : null, boundDomainCount: Array.isArray(p.bound_domains) ? p.bound_domains.length : null };
  } catch (err) {
    note('json', `error:${err?.name || 'fetch'}`);
    if (debug) return sendDebug(res, episode, quality, policy, attempts);
    return fail(res, 502, 'Sumber video lagi bermasalah. Coba lagi bentar lagi.');
  }
  const direct = servers.filter((s) => (s.type || 'direct').toLowerCase() === 'direct' && (s.stream_url || s.raw_url));
  if (!direct.length) {
    if (debug) return sendDebug(res, episode, quality, policy, attempts);
    return fail(res, 404, 'Server video belum tersedia buat episode ini.');
  }

  const qNum = (s) => parseInt(s.quality, 10) || 0;
  const target = parseInt(quality, 10);
  const sorted = [...direct].sort((a, b) => qNum(a) - qNum(b));
  const chosen = sorted.find((s) => s.quality === quality)
    || [...sorted].reverse().find((s) => qNum(s) <= target)
    || sorted[0];

  // 2) Percobaan video berurutan, sesi sama, tanpa X-Forwarded-For pengguna
  // (fetch Node tidak meneruskannya; kita juga tidak menyalin header masuk).
  const range = debug ? 'bytes=0-1023' : req.headers.range;
  const variants = [
    { label: 'stream+cookie+referer', target: chosen.stream_url, referer: true },
    { label: 'stream+cookie-noreferer', target: chosen.stream_url, referer: false },
    { label: 'raw+cookie+referer', target: chosen.raw_url, referer: true },
    { label: 'raw+cookie-noreferer', target: chosen.raw_url, referer: false },
  ].filter((v) => v.target);

  let upstream = null;
  for (const variant of variants) {
    const headers = {
      'User-Agent': BASE_HEADERS['User-Agent'],
      'Accept-Language': BASE_HEADERS['Accept-Language'],
      Accept: 'video/mp4,video/*;q=0.9,*/*;q=0.5',
      ...(variant.referer ? { Referer: BASE_HEADERS.Referer, Origin: BASE_HEADERS.Origin } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...(range ? { Range: range } : {}),
    };
    try {
      // eslint-disable-next-line no-await-in-loop
      const attempt = await fetchWithTimeout(variant.target, { method: debug ? 'GET' : req.method, headers }, 20000);
      note(variant.label, attempt.status, { contentType: (attempt.headers.get('content-type') || '').split(';')[0] || null });
      if (attempt.ok || attempt.status === 206) {
        if (debug) {
          await attempt.body?.cancel().catch(() => {});
          return sendDebug(res, episode, quality, policy, attempts);
        }
        upstream = attempt;
        break;
      }
      await attempt.body?.cancel().catch(() => {});
    } catch (err) {
      note(variant.label, `error:${err?.name || 'fetch'}`);
    }
  }
  if (debug) return sendDebug(res, episode, quality, policy, attempts);
  if (!upstream) return fail(res, 502, 'Videonyanya belum bisa dimuat. Coba lagi, siapa tahu udah muncul.');

  res.statusCode = upstream.status;
  const pass = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified'];
  for (const name of pass) {
    const value = upstream.headers.get(name);
    if (value) res.setHeader(name, value);
  }
  if (!res.getHeader('content-type')) res.setHeader('Content-Type', 'video/mp4');
  if (!res.getHeader('accept-ranges')) res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-store');
  if (url.searchParams.get('download') === '1') {
    res.setHeader('Content-Disposition', `attachment; filename="yorunime-episode-${episode}-${chosen.quality || quality}.mp4"`);
  }
  if (req.method === 'HEAD' || !upstream.body) { res.end(); return undefined; }
  try {
    await pipeline(Readable.fromWeb(upstream.body), res);
  } catch {
    if (!res.writableEnded) res.end();
  }
  return undefined;
}

function sendDebug(res, episode, quality, policy, attempts) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ episode, quality, policy, attempts }));
  return undefined;
}
