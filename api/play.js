/**
 * Proxy putar YORUNIME — satu invokasi mengambil JSON stream DAN byte video.
 *
 * Kenapa harus satu invokasi: token stream API HaidarPlay terkunci ke IP
 * peminta JSON (stream_policy.lock_mode="ip"). Bukti live: JSON direct ->
 * video direct dari browser lain IP-nya mismatch (403 STREAM_IP_MISMATCH),
 * JSON lewat proxy -> token terikat IP proxy. Jadi satu-satunya jalur
 * deterministik: server yang meminta JSON adalah server yang sama yang
 * mengambil byte videonya, dalam request yang sama.
 *
 * GET /api/play?episode=<id numerik>&quality=<360p|480p|720p|1080p>[&download=1]
 * Bukan open proxy: episode wajib numerik, kualitas dari daftar tetap,
 * upstream hanya host API + raw_url yang diberikan API untuk episode itu.
 */
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const config = { maxDuration: 60 };

const API_BASE = 'https://anime.haidarxd.my.id';
const QUALITIES = ['360p', '480p', '720p', '1080p'];
const UA = 'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36';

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

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return fail(res, 405, 'Metode tidak didukung.');
  }
  const url = new URL(req.url, 'http://localhost');
  const episode = url.searchParams.get('episode') || '';
  const quality = url.searchParams.get('quality') || '480p';
  if (!/^\d{1,12}$/.test(episode) || !QUALITIES.includes(quality)) {
    return fail(res, 400, 'Parameter episode/kualitas tidak valid.');
  }

  // 1) JSON stream — IP invokasi ini yang mengikat token.
  let servers;
  try {
    const jsonRes = await fetchWithTimeout(
      `${API_BASE}/api/anime/stream/${episode}`,
      { headers: { Accept: 'application/json', 'User-Agent': UA, Referer: `${API_BASE}/` } },
      15000,
    );
    if (!jsonRes.ok) return fail(res, 502, 'Sumber video lagi bermasalah. Coba lagi bentar lagi.');
    const json = await jsonRes.json();
    servers = Array.isArray(json?.data?.servers) ? json.data.servers : [];
  } catch {
    return fail(res, 502, 'Sumber video lagi bermasalah. Coba lagi bentar lagi.');
  }
  const direct = servers.filter((s) => (s.type || 'direct').toLowerCase() === 'direct' && (s.stream_url || s.raw_url));
  if (!direct.length) return fail(res, 404, 'Server video belum tersedia buat episode ini.');

  const qNum = (s) => parseInt(s.quality, 10) || 0;
  const target = parseInt(quality, 10);
  const sorted = [...direct].sort((a, b) => qNum(a) - qNum(b));
  const chosen = sorted.find((s) => s.quality === quality)
    || [...sorted].reverse().find((s) => qNum(s) <= target)
    || sorted[0];

  // 2) Byte video dari invokasi yang sama; stream_url dulu, raw_url cadangan.
  const candidates = [chosen.stream_url, chosen.raw_url].filter(Boolean);
  const range = req.headers.range;
  let upstream = null;
  for (const candidate of candidates) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const attempt = await fetchWithTimeout(candidate, {
        method: req.method,
        headers: {
          'User-Agent': UA,
          Referer: `${API_BASE}/`,
          Accept: 'video/mp4,video/*;q=0.9,*/*;q=0.5',
          ...(range ? { Range: range } : {}),
        },
      }, 20000);
      if (attempt.ok || attempt.status === 206) { upstream = attempt; break; }
      await attempt.body?.cancel().catch(() => {});
    } catch { /* coba kandidat berikutnya */ }
  }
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
    // Klien memutus koneksi (seek/ganti kualitas) — normal untuk video.
    if (!res.writableEnded) res.end();
  }
  return undefined;
}
