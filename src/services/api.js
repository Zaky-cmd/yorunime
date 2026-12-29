import { API_BASE_URL, API_HOST, API_PROXY_BASE, STREAM_PROXY_BASE, USE_SAME_ORIGIN_PROXY } from '../config';
import { cleanText } from '../utils/format';

/**
 * API service terpusat — satu-satunya sumber data: HaidarPlay
 * (https://anime.haidarxd.my.id), tanpa API key, batas 100 request/menit.
 *
 * Katalog: DIRECT dari browser jalur utama (token poster diduga terikat
 * IP peminta JSON katalog, seperti token stream), same-origin cadangan
 * paralel tertunda 1,5 dtk, lalu proxy CORS publik.
 * Stream: JSON wajib DIRECT dari browser pengguna dulu (retry sekali) —
 * token video terkunci IP peminta JSON (stream_policy.lock_mode="ip"),
 * dan bukti live menunjukkan egress IP Vercel untuk JSON != egress untuk
 * video, jadi same-origin menghasilkan STREAM_IP_MISMATCH. Same-origin
 * hanya cadangan bila direct gagal (mis. CORS), dan hanya pada jalur itu
 * URL video ditulis ulang ke /stream-proxy. Proxy CORS publik dilarang
 * untuk stream (token terikat IP proxy).
 */

const PROXIES = [
  { name: 'Proxy (corsproxy.link)', wrap: (u) => `https://corsproxy.link/?url=${encodeURIComponent(u)}` },
  { name: 'Proxy (AllOrigins)', wrap: (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}` },
  { name: 'Proxy (corsproxy.io)', wrap: (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}` },
];

let activeRoute = USE_SAME_ORIGIN_PROXY ? 'same' : 'direct'; // 'same' | 'direct' | index proxy
const routeListeners = new Set();

export function getActiveRouteLabel() {
  if (activeRoute === 'same') return 'Proxy same-origin';
  return activeRoute === 'direct' ? 'Langsung' : PROXIES[activeRoute]?.name || 'Langsung';
}
export function onRouteChange(fn) {
  routeListeners.add(fn);
  return () => routeListeners.delete(fn);
}
function setRoute(route) {
  if (activeRoute !== route) {
    activeRoute = route;
    routeListeners.forEach((fn) => fn(getActiveRouteLabel()));
  }
  // SafeImage membaca ini: urutan jalur poster mengikuti jalur JSON
  // katalog (direct JSON -> poster direct duluan; same-origin -> weserv).
  if (route === 'direct' || route === 'same') {
    try { localStorage.setItem('yorunime-catalog-route', route); } catch { /* abaikan */ }
  }
}

/* ---------- Cache stale-while-revalidate (memori + persisten) ----------
 * Kunjungan ulang render seketika dari cache persisten (hasil normalisasi,
 * bukan JSON mentah raksasa), lalu refresh di belakang layar bila basi.
 * Stream video tidak pernah disajikan basi (URL kedaluwarsa + kunci IP).
 */
const PERSIST_KEY = 'yorunime-api-cache-v2';
const MAX_PERSIST_BYTES = 1_400_000;
const MAX_ENTRY_BYTES = 350_000;
const memCache = new Map(); // key -> { at, data }
const inflight = new Map(); // key -> Promise
const fetchInflight = new Map(); // url -> Promise
const DEFAULT_TTL = 5 * 60 * 1000;
const MAX_STALE = 6 * 60 * 60 * 1000;

function loadPersist() {
  try {
    const raw = localStorage.getItem(PERSIST_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}
let persistCache = loadPersist();

function savePersist() {
  try {
    let entries = Object.entries(persistCache).sort((a, b) => a[1].at - b[1].at);
    let serialized = JSON.stringify(Object.fromEntries(entries));
    while (serialized.length > MAX_PERSIST_BYTES && entries.length > 1) {
      entries = entries.slice(Math.ceil(entries.length / 4));
      serialized = JSON.stringify(Object.fromEntries(entries));
    }
    persistCache = Object.fromEntries(entries);
    localStorage.setItem(PERSIST_KEY, serialized);
  } catch {
    try { localStorage.removeItem(PERSIST_KEY); } catch { /* abaikan */ }
    persistCache = {};
  }
}

export function peekCache(key) {
  return memCache.get(key)?.data ?? persistCache[key]?.data ?? null;
}

function refresh(key, producer, persist) {
  if (inflight.has(key)) return inflight.get(key);
  const promise = (async () => {
    const data = await producer();
    const entry = { at: Date.now(), data };
    memCache.set(key, entry);
    if (persist) {
      try {
        if (JSON.stringify(entry).length <= MAX_ENTRY_BYTES) {
          persistCache[key] = entry;
          savePersist();
        }
      } catch { /* data tidak bisa diserialisasi: lewati */ }
    }
    return data;
  })();
  inflight.set(key, promise);
  promise.catch(() => {}).finally(() => inflight.delete(key));
  return promise;
}

function swr(key, ttl, producer, { persist = true, maxStale = MAX_STALE } = {}) {
  const hit = memCache.get(key) || (persistCache[key] ? { at: persistCache[key].at, data: persistCache[key].data } : null);
  if (hit && Date.now() - hit.at < maxStale) {
    memCache.set(key, hit);
    if (Date.now() - hit.at >= ttl) refresh(key, producer, persist);
    return Promise.resolve(hit.data);
  }
  return refresh(key, producer, persist);
}

async function fetchJson(target, timeout) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(target, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/** URL same-origin untuk path API (/api/anime/home -> /api-proxy/anime/home). */
const sameOriginUrl = (path) => `${API_PROXY_BASE}${path.replace(/^\/api(?=\/)/, '')}`;

/**
 * Ambil JSON + jalur yang berhasil. Jalur menentukan cara URL stream
 * ditulis ulang: token terkunci IP peminta JSON, jadi video harus dimuat
 * lewat jalur yang sama dengan JSON-nya.
 */
async function requestWithRoute(path, { timeout = 12000, streamEndpoint = false, forceRoute = null } = {}) {
  const url = `${API_BASE_URL}${path}`;
  const inflightKey = `${streamEndpoint ? 'stream:' : ''}${forceRoute || ''}:${url}`;
  if (fetchInflight.has(inflightKey)) return fetchInflight.get(inflightKey);
  const promise = (async () => {
    const same = USE_SAME_ORIGIN_PROXY ? ['same'] : [];
    const routes = forceRoute
      ? [forceRoute, forceRoute]
      : streamEndpoint
        // Stream: direct dulu (retry sekali) supaya token terikat IP
        // browser pengguna dan video diputar direct no-referrer dari IP
        // yang sama. Same-origin hanya cadangan terakhir.
        ? ['direct', 'direct', ...same]
        : [...same, 'direct', ...PROXIES.keys()];
    let lastError;
    // Katalog: same-origin dan direct diadu paralel — yang sehat duluan
    // menang, tidak menunggu timeout 12 dtk berurutan (akar skeleton
    // Jelajah tidak pernah terisi di HP).
    if (!streamEndpoint && !forceRoute && routes.includes('same') && routes.includes('direct')) {
      try {
        // Direct duluan; same-origin baru ikut setelah 1,5 dtk bila direct
        // belum menjawab (CORS/lambat), jadi kecepatan tidak dikorbankan.
        const attempt = async (route, delay = 0) => {
          if (delay) await new Promise((r) => setTimeout(r, delay));
          const target = route === 'same' ? sameOriginUrl(path) : url;
          const json = await fetchJson(target, Math.min(timeout, 9000));
          if (json.success === false) throw new Error(json.message || 'Konten belum tersedia');
          return { json, route };
        };
        const winner = await Promise.any([attempt('direct'), attempt('same', 1500)]);
        setRoute(winner.route);
        return winner;
      } catch (err) {
        lastError = err?.errors?.[0] || err;
        routes.splice(0, routes.indexOf('direct') + 1);
      }
    }
    for (let i = 0; i < routes.length; i += 1) {
      const route = routes[i];
      try {
        const target = route === 'same' ? sameOriginUrl(path)
          : route === 'direct' ? url
            : PROXIES[route].wrap(url);
        const json = await fetchJson(target, route === 'direct' || route === 'same' ? timeout : Math.min(timeout, 8000));
        if (json.success === false) throw new Error(json.message || 'Konten belum tersedia');
        setRoute(route);
        return { json, route };
      } catch (err) {
        lastError = err;
        if (route === 'direct' && /^HTTP 4/.test(err.message) && !streamEndpoint) break;
        if (i < routes.length - 1) await new Promise((r) => setTimeout(r, 700));
      }
    }
    throw lastError || new Error('Koneksi bermasalah');
  })();
  fetchInflight.set(inflightKey, promise);
  promise.catch(() => {}).finally(() => fetchInflight.delete(inflightKey));
  return promise;
}

async function request(path, options) {
  const { json } = await requestWithRoute(path, options);
  return json;
}

/** Tulis ulang URL /stream/<token> host API ke /stream-proxy bila JSON lewat same-origin. */
function proxifyStreamUrl(rawUrl, route) {
  if (!rawUrl || route !== 'same') return rawUrl || null;
  try {
    const u = new URL(rawUrl);
    if (u.host === API_HOST && u.pathname.startsWith('/stream/')) {
      return `${STREAM_PROXY_BASE}${u.pathname.slice('/stream'.length)}${u.search}`;
    }
  } catch { /* URL tidak valid: kembalikan apa adanya */ }
  return rawUrl;
}

const qs = (params) => {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  });
  const s = sp.toString();
  return s ? `?${s}` : '';
};

/* ---------------- Normalisasi ---------------- */

const names = (v) => {
  if (!v) return [];
  if (typeof v === 'string') return v.split(',').map((s) => s.trim()).filter(Boolean);
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'string' ? x : x?.name)).filter(Boolean);
  return [];
};

export function normalizeAnime(raw, { full = false } = {}) {
  if (!raw || raw.id === undefined) return null;
  return {
    kind: 'anime',
    id: String(raw.id),
    title: cleanText(raw.title) || 'Tanpa judul',
    altTitle: cleanText(raw.synonyms || raw.title_alt || ''),
    poster: raw.poster_raw || raw.image_poster_raw || raw.raw_url || raw.image_poster || raw.poster || raw.image || raw.thumbnail || null,
    cover: raw.cover_raw || raw.image_cover_raw || raw.image_cover || raw.cover || raw.image_poster || raw.image || null,
    type: raw.type || null,
    year: raw.year || null,
    day: raw.day || null,
    status: raw.status || null,
    genres: names(raw.genre),
    studio: typeof raw.studio === 'string' ? raw.studio : raw.studio?.name || null,
    views: raw.views ?? raw.views_raw ?? null,
    favorites: raw.favorites ?? raw.favorites_raw ?? null,
    synopsis: full ? cleanText(raw.synopsis || '') : cleanText(raw.synopsis || '').slice(0, 320),
    latestEpisode: raw.latest_episode || null,
    airedStart: raw.aired_start || null,
    airedEnd: raw.aired_end || null,
    scheduleTime: raw.time || null,
    keyTime: raw.key_time || raw.key_time_update || null,
  };
}

export function normalizeEpisode(raw) {
  if (!raw || raw.id === undefined) return null;
  return {
    id: String(raw.id),
    index: raw.index !== undefined ? String(raw.index) : null,
    title: cleanText(raw.title) || (raw.index ? `Episode ${raw.index}` : 'Episode'),
    views: raw.views ?? null,
    date: raw.key_time || null,
    isNew: String(raw.is_new) === '1',
    image: raw.image || null,
    animeId: raw.id_movie ? String(raw.id_movie) : null,
  };
}

export function normalizeComic(raw, { full = false } = {}) {
  if (!raw || raw.id === undefined) return null;
  const latest = Array.isArray(raw.latest_chapter) ? raw.latest_chapter[0] : raw.latest_chapter;
  const first = Array.isArray(raw.first_chapter) ? raw.first_chapter[0] : raw.first_chapter;
  return {
    kind: 'comic',
    id: String(raw.id),
    title: cleanText(raw.title) || 'Tanpa judul',
    altTitle: cleanText(raw.title_alt || ''),
    score: raw.score && raw.score !== '-' ? String(raw.score) : null,
    date: raw.date && raw.date !== '-' ? raw.date : null,
    updateDate: raw.update_date || null,
    author: cleanText(raw.author || ''),
    artist: cleanText(raw.artist || ''),
    views: raw.total_views ?? null,
    poster: raw.thumbnail_raw || raw.poster_raw || raw.raw_url || raw.thumbnail || raw.cover || raw.image || null,
    cover: raw.cover_raw || raw.cover || raw.thumbnail || raw.image || null,
    synopsis: (full ? cleanText(raw.synopsis || (Array.isArray(raw.summary) ? raw.summary.join(' ') : raw.summary) || '') : cleanText(raw.synopsis || (Array.isArray(raw.summary) ? raw.summary.join(' ') : raw.summary) || '').slice(0, 320)),
    genres: names(raw.genre?.length ? raw.genre : raw.genreutama),
    status: names(raw.statusmanga || raw.status)[0] || null,
    type: names(raw.tipe || raw.type)[0] || null,
    tags: names(raw.other),
    latestChapter: latest
      ? { id: String(latest.id), name: latest.name || `Chapter ${latest.number ?? ''}`.trim(), number: latest.number ?? null }
      : null,
    firstChapter: first
      ? { id: String(first.id), name: first.name || `Chapter ${first.number ?? ''}`.trim(), number: first.number ?? null }
      : null,
  };
}

export function normalizeChapter(raw) {
  if (!raw || raw.id === undefined) return null;
  return {
    id: String(raw.id),
    slug: raw.slug || null,
    name: cleanText(raw.name || raw.title) || (raw.number ? `Chapter ${raw.number}` : 'Chapter'),
    number: raw.number !== undefined ? String(raw.number) : null,
    date: raw.date || null,
  };
}

/** Ambil daftar item dari berbagai bentuk respons API secara defensif. */
function extractList(data) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return [];
  for (const key of ['series', 'data', 'results', 'items', 'list', 'anime', 'komik', 'comics', 'chapters', 'episodes']) {
    if (Array.isArray(data[key])) return data[key];
  }
  return [];
}

const mapList = (data, fn) => extractList(data).map(fn).filter(Boolean);

/** Section berbentuk { key: {title, more, data:[]} } atau { key: [...] }. */
function extractSections(data, normalize) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return [];
  const sections = [];
  for (const [key, value] of Object.entries(data)) {
    if (Array.isArray(value)) {
      const items = value.slice(0, 24).map(normalize).filter(Boolean);
      if (items.length) sections.push({ key, title: null, items });
    } else if (value && typeof value === 'object' && Array.isArray(value.data)) {
      const items = value.data.slice(0, 24).map(normalize).filter(Boolean);
      if (items.length) sections.push({ key, title: value.title || null, items });
    }
  }
  return sections;
}

/* ---------------- Endpoint Anime ---------------- */

const producers = {
  async animeHome() {
    const json = await request('/api/anime/home');
    const data = json.data || {};
    return {
      day: data.day || null,
      banners: Array.isArray(data.banner) ? data.banner.filter((b) => b?.image) : [],
      sections: extractSections(data, normalizeAnime).filter((s) => s.key !== 'banner'),
    };
  },

  async animeSection(name) {
    const json = await request(`/api/anime/section/${encodeURIComponent(name)}`);
    return mapList(json.data, normalizeAnime);
  },

  async animeSchedule(day = 'SEMUA') {
    const json = await request(`/api/anime/schedule${qs({ day })}`);
    const data = json.data || {};
    if (Array.isArray(data)) return [{ day, items: mapList(data, normalizeAnime) }];
    return Object.entries(data)
      .filter(([, v]) => Array.isArray(v))
      .map(([d, v]) => ({ day: d, items: v.map(normalizeAnime).filter(Boolean) }));
  },

  async animeExplore() {
    const json = await request('/api/anime/explore');
    return json.data || {};
  },

  async animeGenres() {
    const json = await request('/api/anime/genres', { ttl: 30 * 60 * 1000 });
    return extractList(json.data).map((g) => ({
      id: String(g.id), name: g.name, poster: g.poster || null, group: g.group || 'Genre',
    })).filter((g) => g.name);
  },

  async animeStudios() {
    const json = await request('/api/anime/studios', { ttl: 30 * 60 * 1000 });
    return extractList(json.data).map((s) => ({ id: String(s.id), name: s.name })).filter((s) => s.name);
  },

  async animeYears() {
    const json = await request('/api/anime/years', { ttl: 30 * 60 * 1000 });
    return extractList(json.data).map((y) =>
      typeof y === 'object' ? { id: String(y.id ?? y.year ?? y.name), name: String(y.name ?? y.year ?? y.id) } : { id: String(y), name: String(y) },
    ).filter((y) => y.name && y.name !== 'undefined');
  },

  async animeTypes() {
    const json = await request('/api/anime/types', { ttl: 30 * 60 * 1000 });
    return extractList(json.data).map((t) =>
      typeof t === 'object' ? { id: String(t.id ?? t.name ?? t.type), name: String(t.name ?? t.type ?? t.id) } : { id: String(t), name: String(t) },
    ).filter((t) => t.name && t.name !== 'undefined');
  },

  async animeSearch({ q = '', genre = '', sort = 'views', page = 0 } = {}) {
    const json = await request(`/api/anime/search${qs({ q, genre, sort, page })}`);
    return mapList(json.data, normalizeAnime);
  },

  async animeByGenre(id, page = 0) {
    const json = await request(`/api/anime/genre/${encodeURIComponent(id)}${qs({ page })}`);
    return mapList(json.data, normalizeAnime);
  },

  async animeByStudio(name, page = 0) {
    const json = await request(`/api/anime/studio${qs({ name, page })}`);
    return mapList(json.data, normalizeAnime);
  },

  async animeByYear(year, season = '', page = 0) {
    const json = await request(`/api/anime/year/${encodeURIComponent(year)}${qs({ season, page })}`);
    return mapList(json.data, normalizeAnime);
  },

  async animeByType(type, page = 0) {
    const json = await request(`/api/anime/type/${encodeURIComponent(type)}${qs({ page })}`);
    return mapList(json.data, normalizeAnime);
  },

  async animeDetail(id) {
    const json = await request(`/api/anime/detail/${encodeURIComponent(id)}`);
    const raw = json.data || {};
    const anime = normalizeAnime(raw, { full: true });
    const episodes = (Array.isArray(raw.episodes) ? raw.episodes : [])
      .map(normalizeEpisode).filter(Boolean)
      .sort((a, b) => (parseFloat(a.index) || 0) - (parseFloat(b.index) || 0));
    return { anime, episodes, episodeTotal: raw.episode_total ?? episodes.length, seasons: raw.seasons || [] };
  },

  async animeEpisodes(id) {
    const json = await request(`/api/anime/episodes/${encodeURIComponent(id)}`);
    return mapList(json.data, normalizeEpisode)
      .sort((a, b) => (parseFloat(a.index) || 0) - (parseFloat(b.index) || 0));
  },

  async animeStream(episodeId, forceRoute = null) {
    // URL stream punya masa berlaku + kunci IP, jadi jangan di-cache lama.
    const { json, route } = await requestWithRoute(
      `/api/anime/stream/${encodeURIComponent(episodeId)}`,
      { streamEndpoint: true, forceRoute },
    );
    const data = json.data || {};
    const servers = (Array.isArray(data.servers) ? data.servers : []).map((s, i) => ({
      key: `${s.server_id ?? s.name ?? 'server'}-${s.quality ?? i}`,
      serverId: s.server_id ? String(s.server_id) : null,
      name: s.name || 'Server',
      quality: s.quality || null,
      type: (s.type || 'direct').toLowerCase(),
      // JSON direct -> stream_url host API apa adanya (IP sama dengan
      // peminta JSON, diputar no-referrer). Hanya JSON same-origin yang
      // ditulis ulang ke /stream-proxy. raw_url tidak pernah diproksi.
      url: proxifyStreamUrl(s.stream_url || s.url || s.embed_url || s.iframe || null, route),
      rawUrl: s.raw_url || null,
      downloadUrl: proxifyStreamUrl(s.download_url || null, route),
      expiresAt: s.expires_at || null,
    })).filter((s) => s.url);
    return {
      route,
      episode: data.episode ? normalizeEpisode(data.episode) : null,
      episodeNext: data.episode_next ? normalizeEpisode(data.episode_next) : null,
      servers,
    };
  },

  /* ---------------- Endpoint Komik ---------------- */

  async comicHome() {
    const json = await request('/api/komik/home');
    return { sections: extractSections(json.data, normalizeComic) };
  },

  async comicList(page = 1) {
    const json = await request(`/api/komik/list${qs({ page })}`);
    return mapList(json.data, normalizeComic);
  },

  async comicLatest(type = '') {
    const path = type ? `/api/komik/latest/${encodeURIComponent(type)}` : '/api/komik/latest';
    const json = await request(path);
    const sections = extractSections(json.data, normalizeComic);
    return sections.length ? sections.flatMap((s) => s.items) : mapList(json.data, normalizeComic);
  },

  async comicHot() {
    const json = await request('/api/komik/hot');
    const sections = extractSections(json.data, normalizeComic);
    return sections.length ? sections.flatMap((s) => s.items) : mapList(json.data, normalizeComic);
  },

  async comicPopular() {
    const json = await request('/api/komik/popular');
    const sections = extractSections(json.data, normalizeComic);
    return sections.length ? sections.flatMap((s) => s.items) : mapList(json.data, normalizeComic);
  },

  async comicRecommended() {
    const json = await request('/api/komik/rekomendasi');
    const sections = extractSections(json.data, normalizeComic);
    return sections.length ? sections.flatMap((s) => s.items) : mapList(json.data, normalizeComic);
  },

  async comicSearch(q) {
    const json = await request(`/api/komik/search${qs({ q })}`);
    const sections = extractSections(json.data, normalizeComic);
    return sections.length ? sections.flatMap((s) => s.items) : mapList(json.data, normalizeComic);
  },

  async comicDetail(id) {
    // Endpoint ini bisa lambat; beri waktu lebih panjang.
    const json = await request(`/api/komik/detail/${encodeURIComponent(id)}`, { timeout: 45000 });
    const raw = json.data?.series || json.data?.detail || json.data || {};
    const comic = normalizeComic(Array.isArray(raw) ? raw[0] : raw, { full: true });
    const chaptersRaw = raw.chapters || raw.chapter_list || json.data?.chapters || [];
    const chapters = (Array.isArray(chaptersRaw) ? chaptersRaw : []).map(normalizeChapter).filter(Boolean);
    return { comic, chapters };
  },

  async comicChapters(id) {
    const json = await request(`/api/komik/chapters/${encodeURIComponent(id)}`, { timeout: 30000 });
    let chapters = mapList(json.data, normalizeChapter);
    if (!chapters.length) {
      // Bukti nyata: /chapters/6426 (One Piece) mengembalikan data: []
      // sedangkan /detail/6426 memuat 1222 chapter. Fallback ke detail
      // agar tombol Chapter Berikutnya tidak mati.
      const detail = await request(`/api/komik/detail/${encodeURIComponent(id)}`, { timeout: 45000 });
      const raw = detail.data?.series || detail.data?.detail || detail.data || {};
      const rawChapters = raw.chapters || raw.chapter_list || detail.data?.chapters || [];
      chapters = (Array.isArray(rawChapters) ? rawChapters : []).map(normalizeChapter).filter(Boolean);
    }
    return chapters.sort((a, b) => (parseFloat(a.number) || 0) - (parseFloat(b.number) || 0));
  },

  async comicRead(id, chapter) {
    const json = await request(
      `/api/komik/read/${encodeURIComponent(id)}/${encodeURIComponent(chapter)}`,
      { timeout: 45000 },
    );
    return { images: extractImages(json.data), raw: json.data };
  },
};

/* ---------- Pembungkus cache per endpoint ---------- */
const CACHE_RULES = {
  animeHome: { ttl: DEFAULT_TTL },
  comicHome: { ttl: DEFAULT_TTL },
  animeSection: { ttl: DEFAULT_TTL },
  animeSchedule: { ttl: 30 * 60 * 1000 },
  animeExplore: { ttl: 30 * 60 * 1000 },
  animeGenres: { ttl: MAX_STALE },
  animeStudios: { ttl: MAX_STALE },
  animeYears: { ttl: MAX_STALE },
  animeTypes: { ttl: MAX_STALE },
  animeSearch: { ttl: 2 * 60 * 1000, persist: false },
  animeByGenre: { ttl: 2 * 60 * 1000, persist: false },
  animeByStudio: { ttl: 2 * 60 * 1000, persist: false },
  animeByYear: { ttl: 2 * 60 * 1000, persist: false },
  animeByType: { ttl: 2 * 60 * 1000, persist: false },
  animeDetail: { ttl: 10 * 60 * 1000 },
  animeEpisodes: { ttl: 10 * 60 * 1000 },
  animeStream: { ttl: 60 * 1000, persist: false, maxStale: 60 * 1000 },
  comicList: { ttl: DEFAULT_TTL },
  comicLatest: { ttl: DEFAULT_TTL },
  comicHot: { ttl: DEFAULT_TTL },
  comicPopular: { ttl: DEFAULT_TTL },
  comicRecommended: { ttl: DEFAULT_TTL },
  comicSearch: { ttl: 2 * 60 * 1000, persist: false },
  comicDetail: { ttl: 30 * 60 * 1000 },
  comicChapters: { ttl: 10 * 60 * 1000 },
  comicRead: { ttl: 5 * 60 * 1000, persist: false, maxStale: 5 * 60 * 1000 },
};

export const cacheKey = (method, ...args) => `${method}:${JSON.stringify(args)}`;

export const api = Object.fromEntries(
  Object.entries(producers).map(([name, fn]) => [
    name,
    (...args) => {
      const rule = CACHE_RULES[name] || { ttl: DEFAULT_TTL };
      return swr(cacheKey(name, ...args), rule.ttl, () => fn(...args), rule);
    },
  ]),
);

/* Prefetch: panaskan cache sebelum pengguna benar-benar membuka halaman. */
api.prefetchAnimeDetail = (id) => { api.animeDetail(id).catch(() => {}); };
// Tidak ada prefetch token stream: byte video diambil /api/play dalam satu
// invokasi bersama JSON-nya (token terkunci IP peminta JSON).
api.prefetchComic = (id) => { api.comicDetail(id).catch(() => {}); api.comicChapters(id).catch(() => {}); };

/** Bentuk gambar reader bisa beragam — terima semuanya secara defensif. */
function extractImages(data) {
  const urls = [];
  const push = (v) => {
    if (typeof v === 'string' && /^https?:\/\//.test(v)) urls.push(v);
    else if (v && typeof v === 'object') {
      // raw_url (host gambar asli, mis. img.mangaku.top) duluan: URL
      // /stream/ terkunci dan sering 403, raw biasanya lolos no-referrer.
      const candidates = [v.raw_url, v.url, v.image, v.src, v.link, v.file]
        .filter((u) => typeof u === 'string' && /^https?:\/\//.test(u));
      if (candidates.length) urls.push([...new Set(candidates)]);
    }
  };
  const walk = (node, depth = 0) => {
    if (!node || depth > 4) return;
    if (Array.isArray(node)) { node.forEach(push); return; }
    if (typeof node === 'object') {
      for (const key of ['images', 'pages', 'data', 'chapter_images', 'image_list', 'content']) {
        if (node[key]) { walk(node[key], depth + 1); return; }
      }
    }
  };
  walk(data);
  return urls;
}
