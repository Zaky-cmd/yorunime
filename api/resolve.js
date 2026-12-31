// Resolver server embed Sanka Vollerei -> file MP4/HLS untuk custom player.
// Bukan open proxy: URL embed hanya dari host yang benar-benar muncul di
// respons API episode (blogger/GDrive, Mp4upload, VidHide, Uranus, HD Pahe),
// dan yang dialirkan hanya file media hasil ekstraksi halaman embed itu
// dalam satu invokasi (pola yang sama dengan proxy putar sebelumnya,
// supaya token/IP upstream konsisten).
export const config = { maxDuration: 60 };

const EMBED_HOSTS = [
  'blogger.com',
  'mp4upload.com',
  'minochinos.com',
  'callistanise.com',
  'novaplayer.top',
  'short.icu',
  // Donghua: Premium (vip69.mecdn.website, JWPlayer HLS ter-obfuscate).
  'mecdn.website',
  // Dailymotion: manifest diambil dari endpoint metadata player resmi;
  // OK.ru: sebagian video memuat hlsManifest di data-options (yang
  // videonya sudah dihapus tetap gagal jujur -> fallback berikutnya).
  'dailymotion.com',
  'ok.ru',
  // Host embed sumber lain (Donghua/Otakudesu/Samehadaku): keluarga
  // VidHide/StreamWish dan sejenisnya memuat m3u8 di halaman embed.
  'rpmplay.me','morencius.com','abyssplayer.com','hgcloud.to','rubyvidhub.com',
  'desustream.net','vidhide.fun','vidhidepre.com','streamwish.to','filemoon.sx',
  'doodstream.com','voe.sx','mixdrop.co','uqload.io','fembed.com','netu.tv',
];

// Halaman Premium menyembunyikan setup JWPlayer dalam JS ter-pack
// (eval(function(p,a,c,k,e,d)...)). Unpack tanpa eval: ganti token
// base-a dengan kamus katanya, lalu ekstrak media dari hasil unpack.
function unpackPacked(html) {
  const m = html.match(/eval\(function\(p,a,c,k,e,d\)\{[\s\S]*?\}\('([\s\S]*?)',(\d+),(\d+),'([^']*)'\.split\('\|'\)/);
  if (!m) return '';
  const [, payload, radixRaw, countRaw, wordsRaw] = m;
  const radix = parseInt(radixRaw, 10);
  const count = parseInt(countRaw, 10);
  const words = wordsRaw.split('|');
  const chars = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const encode = (n) => (n >= radix ? encode(Math.floor(n / radix)) : '') + chars[n % radix];
  let out = payload.replace(/\\'/g, "'");
  for (let i = count - 1; i >= 0; i -= 1) {
    if (words[i]) out = out.replace(new RegExp(`\\b${encode(i)}\\b`, 'g'), words[i]);
  }
  return out;
}

const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';

function hostAllowed(hostname, list) {
  const host = String(hostname || '').toLowerCase();
  return list.some((h) => host === h || host.endsWith(`.${h}`));
}

function isPublicHttps(url) {
  if (!url || url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) return false;
  return host.includes('.');
}

function decodeHtml(text) {
  return String(text || '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\\\//g, '/')
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function extractMedia(html, embedUrl) {
  const text = `${decodeHtml(html)}\n${unpackPacked(html)}`;
  const found = [];
  const push = (raw, score) => {
    if (!raw) return;
    try {
      const url = new URL(raw, embedUrl);
      if (!isPublicHttps(url)) return;
      if (!/\.(mp4|m3u8)(\?|$)/i.test(url.href) && !url.hostname.endsWith('googlevideo.com')) return;
      if (!found.some((f) => f.url.href === url.href)) found.push({ url, score });
    } catch { /* abaikan kandidat rusak */ }
  };

  // Blogger/GDrive: beberapa itag googlevideo; 22 (720p) duluan, lalu 18.
  for (const m of text.matchAll(/https:\/\/[^\s"'<>]+googlevideo\.com\/videoplayback[^\s"'<>]*/g)) {
    const raw = m[0].replace(/["\],]+$/, '');
    let score = 30;
    try {
      const itag = new URL(raw).searchParams.get('itag');
      if (itag === '22') score = 10;
      else if (itag === '18') score = 20;
    } catch { /* abaikan */ }
    push(raw, score);
  }
  // Pola player umum (VidHide/Uranus/dll): file:/source:/src= m3u8/mp4.
  for (const m of text.matchAll(/(?:file|source|src)\s*[:=]\s*["']([^"']+\.(?:m3u8|mp4)[^"']*)["']/gi)) {
    push(m[1], /\.m3u8/i.test(m[1]) ? 15 : 25);
  }
  for (const m of text.matchAll(/https?:\/\/[^\s"'<>\\]+\.(?:m3u8|mp4)(?:\?[^\s"'<>\\]*)?/gi)) {
    push(m[0].replace(/["\],]+$/, ''), /\.m3u8/i.test(m[0]) ? 16 : 26);
  }
  for (const m of text.matchAll(/(?:hlsManifest|hls|manifest|playlist|videoUrl|streamUrl)\s*[:=]\s*["']([^"']+)["']/gi)) {
    push(m[1], 14);
  }
  return found.sort((a, b) => a.score - b.score).map((f) => f.url);
}

async function fetchWithTimeout(url, options = {}, ms = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal, redirect: 'follow' });
  } finally {
    clearTimeout(timer);
  }
}

function cookieHeader(res) {
  try {
    const cookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    return cookies.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
  } catch {
    return '';
  }
}

async function pipeMedia(req, res, mediaUrl, { referer, cookie } = {}) {
  const attempts = [
    { Referer: referer, ...(cookie ? { Cookie: cookie } : {}) },
    {},
  ];
  let lastStatus = 502;
  for (const extra of attempts) {
    let upstream;
    try {
      upstream = await fetchWithTimeout(mediaUrl, {
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: {
          'User-Agent': UA,
          Accept: '*/*',
          ...(req.headers.range ? { Range: req.headers.range } : {}),
          ...extra,
        },
      }, 9000);
    } catch {
      lastStatus = 502;
      continue;
    }
    lastStatus = upstream.status;
    const type = upstream.headers.get('content-type') || '';
    const isPlaylist = /\.m3u8(\?|$)/i.test(mediaUrl.href)
      || /[?&]r_file=[^&]*\.m3u8/i.test(mediaUrl.href) || /mpegurl/i.test(type);
    if (!(upstream.status === 200 || upstream.status === 206) || (!isPlaylist && !/video\/|application\/octet-stream/i.test(type))) {
      try { await upstream.body?.cancel(); } catch { /* abaikan */ }
      continue;
    }

    if (isPlaylist && req.method !== 'HEAD') {
      const playlist = await upstream.text();
      const rewrite = (raw) => {
        try {
          const abs = new URL(raw, mediaUrl);
          if (!isPublicHttps(abs)) return raw;
          const params = new URLSearchParams({
            media: abs.href,
            hlsHost: mediaUrl.hostname,
            ref: new URL(referer).origin + '/',
          });
          return `/api/resolve?${params.toString()}`;
        } catch { return raw; }
      };
      // Sanitasi master playlist: upstream donghua Premium kadang
      // mendeklarasikan varian (360/720/1080p) dengan baris URI KOSONG
      // (kasus Under the Gate Ep.1: hanya 480p yang ber-URI). Parser
      // HLS native menolaknya dan hls.js membuat level hantu, jadi
      // varian tanpa URI valid dibuang, sisanya diteruskan apa adanya.
      const lines = playlist.split('\n');
      const out = [];
      for (let i = 0; i < lines.length; i += 1) {
        const trimmed = lines[i].trim();
        if (trimmed.startsWith('#EXT-X-STREAM-INF')) {
          let j = i + 1;
          while (j < lines.length && !lines[j].trim()) j += 1;
          const uri = j < lines.length ? lines[j].trim() : '';
          let valid = false;
          if (uri && !uri.startsWith('#')) {
            try { valid = isPublicHttps(new URL(uri, mediaUrl)); } catch { valid = false; }
          }
          if (!valid) { i = j - 1; continue; }
          out.push(lines[i], rewrite(uri));
          i = j;
          continue;
        }
        if (!trimmed) { out.push(lines[i]); continue; }
        if (trimmed.startsWith('#')) {
          out.push(lines[i].replace(/URI="([^"]+)"/g, (_, uri) => `URI="${rewrite(uri)}"`));
          continue;
        }
        out.push(rewrite(trimmed));
      }
      const rewritten = out.join('\n');
      res.status(200);
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      res.setHeader('Cache-Control', 'no-store');
      res.send(rewritten);
      return true;
    }

    res.status(upstream.status);
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag']) {
      const v = upstream.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    if (!res.getHeader('content-type')) res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'HEAD' || !upstream.body) { res.end(); return true; }
    const reader = upstream.body.getReader();
    req.on('close', () => reader.cancel().catch(() => {}));
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.write(Buffer.from(value))) {
        await new Promise((resolve) => res.once('drain', resolve));
      }
    }
    res.end();
    return true;
  }
  return { ok: false, status: lastStatus };
}

// CORS di semua respons (termasuk error): web same-origin tidak
// membutuhkannya, tapi APK/Android WebView memanggil resolver ini
// cross-origin — tanpa header ini fetch playlist/segmen HLS gagal
// sebelum sampai ke player. Allowlist host di bawah tidak berubah.
function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
}

export default async function handler(req, res) {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  try {
    await handleResolve(req, res);
  } catch {
    // Error tak terduga pun tetap membawa header CORS di atas.
    if (!res.headersSent) res.status(502).send('Videonyanya belum bisa diputar dari server ini. Coba server lain ya.');
    else if (!res.writableEnded) res.end();
  }
}

async function handleResolve(req, res) {
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.status(405).send('Metode tidak didukung.');
    return;
  }
  const debug = req.query.debug === '1';

  // Segmen HLS hasil rewrite playlist: hanya host yang sama dengan
  // playlist asalnya, hanya ekstensi segmen/playlist/key.
  if (req.query.media) {
    let media;
    try { media = new URL(String(req.query.media)); } catch { res.status(400).send('URL media tidak valid.'); return; }
    const hlsHost = String(req.query.hlsHost || '').toLowerCase();
    // Playlist Premium (mecdn) menunjuk varian/segmen di host CDN Rumble
    // (*.rumble.cloud, file .tar?r_file=media-N.ts), jadi host segmen
    // boleh beda dari host playlist asalkan masih di allowlist CDN ini
    // dan playlist asalnya dari host embed yang dikenal.
    const SEGMENT_HOSTS = ['rumble.cloud', 'mecdn.website', 'dmcdn.net', 'dailymotion.com', 'okcdn.ru', 'mycdn.me', 'acek-cdn.com'];
    const mediaHost = media.hostname.toLowerCase();
    const hostOk = (mediaHost === hlsHost && hostAllowed(hlsHost, [...EMBED_HOSTS, ...SEGMENT_HOSTS]))
      || (hostAllowed(mediaHost, SEGMENT_HOSTS) && hostAllowed(hlsHost, EMBED_HOSTS));
    // Varian OK.ru berbentuk .../video/ tanpa ekstensi file; untuk host
    // CDN segmen yang dikenal, ekstensi tidak diwajibkan karena
    // pipeMedia tetap memvalidasi content-type video/playlist upstream.
    const extOk = /\.(m3u8|ts|m4s|mp4|key|aac|tar)(\?|$)/i.test(media.href)
      || hostAllowed(mediaHost, SEGMENT_HOSTS);
    if (!isPublicHttps(media) || !hostOk || !extOk) {
      res.status(400).send('URL media tidak diizinkan.');
      return;
    }
    const referer = /^https:\/\/[a-z0-9.-]+\/$/i.test(String(req.query.ref || ''))
      ? String(req.query.ref) : 'https://www.sankavollerei.web.id/';
    const result = await pipeMedia(req, res, media, { referer });
    if (result !== true) res.status(502).send('Segmen video belum bisa dimuat.');
    return;
  }

  let embed;
  try { embed = new URL(String(req.query.url || '')); } catch { res.status(400).send('URL server tidak valid.'); return; }
  if (!isPublicHttps(embed) || !hostAllowed(embed.hostname, EMBED_HOSTS)) {
    res.status(400).send('Server ini tidak didukung custom player.');
    return;
  }

  // Dailymotion: halaman embed tidak memuat manifest; endpoint metadata
  // player resmi memberi URL HLS (qualities.auto). Manifest kadang 403
  // dari IP datacenter — bila begitu pipeMedia gagal dan frontend
  // pindah jalur berikutnya diam-diam.
  if (hostAllowed(embed.hostname, ['dailymotion.com'])) {
    const videoId = embed.searchParams.get('video')
      || (embed.pathname.match(/\/(?:embed\/)?video\/([a-z0-9]+)/i) || [])[1];
    if (!videoId) { res.status(400).send('ID video tidak valid.'); return; }
    try {
      const meta = await fetchWithTimeout(`https://www.dailymotion.com/player/metadata/video/${encodeURIComponent(videoId)}`, {
        headers: { 'User-Agent': UA, Accept: 'application/json', Referer: 'https://geo.dailymotion.com/' },
      }, 15000);
      const json = meta.ok ? await meta.json() : null;
      const manifest = json?.qualities?.auto?.[0]?.url;
      if (debug) {
        res.status(200).json({ ok: Boolean(manifest), stage: 'dailymotion-metadata', status: meta.status });
        return;
      }
      if (!manifest) { res.status(502).send('File video belum ketemu.'); return; }
      const result = await pipeMedia(req, res, new URL(manifest), { referer: 'https://geo.dailymotion.com/' });
      if (result !== true) res.status(502).send('Videonyanya belum bisa diputar dari jalur ini.');
      return;
    } catch {
      res.status(502).send('Server videonya lagi nggak bisa dihubungi.');
      return;
    }
  }

  let page;
  try {
    page = await fetchWithTimeout(embed, {
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
        Referer: 'https://v10.animekompi.sbs/',
      },
    }, 20000);
  } catch {
    if (debug) { res.status(200).json({ ok: false, stage: 'embed-fetch', status: 0 }); return; }
    res.status(502).send('Server videonya lagi nggak bisa dihubungi. Coba server lain ya.');
    return;
  }
  if (!page.ok) {
    if (debug) { res.status(200).json({ ok: false, stage: 'embed-fetch', status: page.status }); return; }
    res.status(502).send('Server videonya lagi nggak bisa dihubungi. Coba server lain ya.');
    return;
  }
  const html = await page.text();
  const candidates = extractMedia(html, page.url || embed.href);
  if (debug) {
    res.status(200).json({
      ok: candidates.length > 0,
      stage: 'extract',
      embedHost: embed.hostname,
      candidates: candidates.map((u) => ({
        host: u.hostname,
        kind: /\.m3u8(\?|$)/i.test(u.href) ? 'hls' : 'mp4',
        itag: u.searchParams.get('itag') || undefined,
      })),
    });
    return;
  }
  if (!candidates.length) {
    res.status(502).send('File video di server ini belum ketemu. Coba server lain ya.');
    return;
  }
  const cookie = cookieHeader(page);
  const seenItag = new Set();
  const uniqueCandidates = candidates.filter((c) => {
    const itag = c.searchParams.get('itag');
    if (!itag) return true;
    if (seenItag.has(itag)) return false;
    seenItag.add(itag);
    return true;
  });
  for (const candidate of uniqueCandidates.slice(0, 2)) {
    const result = await pipeMedia(req, res, candidate, { referer: page.url || embed.href, cookie });
    if (result === true) return;
  }
  res.status(502).send('Videonyanya belum bisa diputar dari server ini. Coba server lain ya.');
}
