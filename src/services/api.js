import { API_BASE_URL, RESOLVER_BASE_URL } from '../config';
import { cleanText, ratingLabel, statusLabel } from '../utils/format';

/**
 * API service terpusat — satu-satunya sumber data: Sanka Vollerei
 * (https://www.sankavollerei.web.id), tanpa API key, CORS terbuka.
 * Anime dari Animekompi (/anime/animekompi/...), komik dari BacaKomik
 * (/comic/bacakomik/...).
 *
 * Rate limit ketat: anime 30 request/menit, komik 45 request/menit,
 * pelanggaran berulang bisa ban permanen. Karena itu:
 * - cache stale-while-revalidate persisten (kunjungan ulang instan),
 * - dedupe request yang sama yang sedang berjalan,
 * - detail komik/anime dipakai bersama antar halaman (satu request),
 * - retry hanya sekali untuk kegagalan jaringan/5xx, tidak untuk 429/4xx,
 * - pencarian di-debounce di UI (450 ms).
 *
 * ID internal = slug (anime, episode, komik, chapter). Bookmark/riwayat
 * lama dari API sebelumnya (ID numerik) tidak kompatibel: halaman detail
 * akan menampilkan error natural, tidak crash.
 */

const PROXIES = [
  { name: 'Proxy (corsproxy.link)', wrap: (u) => `https://corsproxy.link/?url=${encodeURIComponent(u)}` },
  { name: 'Proxy (AllOrigins)', wrap: (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}` },
];

let activeRoute = 'direct';
const routeListeners = new Set();

export function getActiveRouteLabel() {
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
}

/* ---------- Cache stale-while-revalidate (memori + persisten) ---------- */
const PERSIST_KEY = 'yorunime-api-cache-sanka-v3';
const OLD_PERSIST_KEYS_EXTRA = ['yorunime-api-cache-sanka-v1','yorunime-api-cache-sanka-v2'];
const OLD_PERSIST_KEYS = ['yorunime-api-cache-v2', 'yorunime-catalog-route'];
const MAX_PERSIST_BYTES = 1_400_000;
const MAX_ENTRY_BYTES = 350_000;
const memCache = new Map();
const inflight = new Map();
const fetchInflight = new Map();
const DEFAULT_TTL = 5 * 60 * 1000;
const MAX_STALE = 6 * 60 * 60 * 1000;

function loadPersist() {
  try {
    [...OLD_PERSIST_KEYS, ...OLD_PERSIST_KEYS_EXTRA].forEach((k) => localStorage.removeItem(k));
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
      } catch { /* lewati */ }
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
    if (Date.now() - hit.at >= ttl) refresh(key, producer, persist).catch(() => {});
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

async function request(path, { timeout = 15000 } = {}) {
  const url = `${API_BASE_URL}${path}`;
  if (fetchInflight.has(url)) return fetchInflight.get(url);
  const promise = (async () => {
    let lastError;
    // Direct dulu (CORS terbuka). Retry sekali hanya untuk jaringan/5xx;
    // 429/4xx tidak di-retry demi rate limit. Proxy publik cadangan
    // terakhir bila jaringan pengguna memblokir host API.
    const routes = ['direct', 'direct', ...PROXIES.keys()];
    for (let i = 0; i < routes.length; i += 1) {
      const route = routes[i];
      try {
        const target = route === 'direct' ? url : PROXIES[route].wrap(url);
        const json = await fetchJson(target, route === 'direct' ? timeout : Math.min(timeout, 9000));
        if (json && (json.success === false || json.status === 'error')) {
          throw new Error(json.message || 'Konten belum tersedia');
        }
        setRoute(route);
        return json;
      } catch (err) {
        lastError = err;
        if (/^HTTP 4/.test(err.message)) break;
        if (i === 0) await new Promise((r) => setTimeout(r, 700));
      }
    }
    throw lastError || new Error('Koneksi bermasalah');
  })();
  fetchInflight.set(url, promise);
  promise.catch(() => {}).finally(() => fetchInflight.delete(url));
  return promise;
}

const qs = (params) => {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  });
  const s = sp.toString();
  return s ? `?${s}` : '';
};

const ANIME = '/anime/animekompi';
const COMIC = '/comic/bacakomik';
const enc = encodeURIComponent;

/**
 * Slug dari API kadang berupa URL penuh (mis. chapter BacaKomik:
 * https://bacakomik.cx/<slug-chapter>/) atau path. Ambil segmen path
 * terakhir tanpa trailing slash/query/hash, decode aman. Slug polos
 * dikembalikan apa adanya.
 */
export function cleanSlug(value) {
  if (value === null || value === undefined) return null;
  let text = String(value).trim();
  if (!text) return null;
  text = text.split(/[?#]/)[0].replace(/\/+$/, '');
  if (/^https?:\/\//i.test(text) || text.includes('/')) {
    const parts = text.split('/').filter(Boolean);
    text = parts[parts.length - 1] || '';
  }
  try { text = decodeURIComponent(text); } catch { /* biarkan apa adanya */ }
  return text || null;
}

/* ---------------- Normalisasi ---------------- */

// Sisa teks promosi sumber ("... Rekomendasi donghua populer dari mimin
// nih.") dibersihkan dari ekor sinopsis, isinya tidak diubah.
const cleanSynopsis = (v) => cleanText(v || '')
  .replace(/\s*Rekomendasi\b[^.]*\.?\s*$/i, '')
  .trim();

// Kredit author/artist dari API kadang rusak ("]DUBU ... [Add, ..."):
// buang kurung sisa dan segmen "Add", dedupe segmen.
const cleanCredit = (v) => {
  const parts = cleanText(v || '').replace(/[\[\]]/g, ' ').split(',')
    .map((s) => s.trim()).filter((s) => s && !/^add$/i.test(s));
  return [...new Set(parts)].join(', ');
};

const names = (v) => {
  if (!v) return [];
  if (typeof v === 'string') return v.split(',').map((s) => s.trim()).filter(Boolean);
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'string' ? x : x?.name || x?.title)).filter(Boolean);
  return [];
};

export function normalizeAnime(raw, { full = false } = {}) {
  if (!raw) return null;
  const slug = cleanSlug(raw.slug && raw.anime_slug ? raw.anime_slug : raw.slug);
  if (!slug) return null;
  const isEpisodeItem = Boolean(raw.anime_slug);
  return {
    kind: 'anime',
    id: String(slug),
    title: cleanText(raw.anime_title || raw.title) || 'Tanpa judul',
    altTitle: cleanText(raw.alt_title || raw.alter_title || raw.altTitles || ''),
    poster: raw.poster || raw.image || raw.cover || null,
    cover: raw.banner || raw.cover || raw.image || raw.poster || null,
    type: raw.anime_type || raw.type || null,
    year: raw.year || null,
    day: raw.day || null,
    status: statusLabel(raw.anime_status || raw.status),
    genres: names(raw.genres),
    studio: typeof raw.studio === 'string' ? raw.studio : raw.studio?.name || null,
    views: raw.views ?? null,
    favorites: null,
    rating: ratingLabel(raw.rating),
    synopsis: full ? cleanSynopsis(raw.synopsis) : cleanSynopsis(raw.synopsis).slice(0, 320),
    latestEpisode: isEpisodeItem && raw.episode ? `Episode ${raw.episode}` : (raw.episode && !isEpisodeItem ? null : null),
    latestEpisodeSlug: isEpisodeItem ? cleanSlug(raw.slug) : null,
    airedStart: null,
    airedEnd: null,
    scheduleTime: raw.time || null,
    keyTime: raw.released_at || raw.time || null,
  };
}

export function normalizeEpisode(raw) {
  if (!raw || !cleanSlug(raw.slug)) return null;
  const num = raw.num ?? raw.number ?? raw.episode ?? null;
  return {
    id: cleanSlug(raw.slug),
    index: num !== null && num !== undefined ? String(num) : null,
    title: cleanText(raw.title) || (num ? `Episode ${num}` : 'Episode'),
    views: raw.views ?? null,
    date: raw.date ? String(raw.date).slice(0, 10) : null,
    isNew: false,
    image: raw.image || null,
    animeId: cleanSlug(raw.anime_slug || raw.detail_slug),
  };
}

const chapterNumberFrom = (text) => {
  const m = String(text || '').match(/chapter[- ]?(\d+(?:\.\d+)?)/i) || String(text || '').match(/Ch\.?\s*(\d+(?:\.\d+)?)/i);
  return m ? m[1] : null;
};

export function normalizeComic(raw, { full = false } = {}) {
  if (!raw || !cleanSlug(raw.slug)) return null;
  const latestNum = chapterNumberFrom(raw.chapter);
  return {
    kind: 'comic',
    id: cleanSlug(raw.slug),
    title: cleanText(raw.title) || 'Tanpa judul',
    altTitle: cleanText(raw.otherTitle || ''),
    score: ratingLabel(raw.rating),
    date: raw.date || null,
    updateDate: raw.date || null,
    author: cleanCredit(raw.author),
    artist: cleanCredit(raw.artist),
    views: null,
    poster: raw.cover || raw.thumbnail || raw.image || null,
    cover: raw.cover || raw.thumbnail || raw.image || null,
    synopsis: full ? cleanSynopsis(raw.synopsis) : cleanSynopsis(raw.synopsis).slice(0, 320),
    genres: names(raw.genres?.length ? raw.genres : raw.genre),
    status: statusLabel(raw.status),
    type: raw.type ? String(raw.type).toLowerCase() : null,
    tags: [],
    latestChapter: latestNum
      ? { id: null, name: `Chapter ${latestNum}`, number: latestNum }
      : null,
    firstChapter: null,
  };
}

export function normalizeChapter(raw) {
  const slug = cleanSlug(raw?.slug);
  if (!raw || !slug) return null;
  const number = chapterNumberFrom(slug) || chapterNumberFrom(raw.title);
  return {
    id: slug,
    slug,
    name: cleanText(raw.title) || (number ? `Chapter ${number}` : 'Chapter'),
    number: number ? String(number) : null,
    date: raw.date || null,
  };
}

function extractList(data) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return [];
  for (const key of ['komikList', 'data', 'results', 'items', 'list']) {
    if (Array.isArray(data[key])) return data[key];
  }
  return [];
}

const mapList = (data, fn) => extractList(data).map(fn).filter(Boolean);
const dedupeById = (items) => {
  const seen = new Set();
  return items.filter((i) => !seen.has(i.id) && seen.add(i.id));
};


/* ---------- Multi-sumber Sanka Vollerei (digabung jadi satu) ----------
 * Sumber terverifikasi live 1 Jan 2027: Animekompi (primer), Otakudesu,
 * Samehadaku, Donghua (Anichin), Donghub, Nimegami, Animasu, Oploverz.
 * Katalog/pencarian digabung + dedupe judul; server episode dari semua
 * sumber dicoba otomatis di balik layar. Nama sumber/server tidak
 * ditampilkan ke pengguna, hanya pilihan resolusi. */
export const normalizeQuality = (v) => {
  const m = String(v || '').match(/(2160|1440|1080|720|480|360|240)\s*p/i);
  return m ? `${m[1]}p` : null;
};
export const titleKey = (t) => cleanText(t || '').toLowerCase()
  .replace(/\b(subtitle indonesia|sub indo|subtitle|batch|tamat|end)\b/g, ' ')
  .replace(/episode\s*\d+.*$/,' ')
  .replace(/[^a-z0-9]+/g,' ').trim();
const cleanTitle = (t) => cleanText(String(t||'').split('\t')[0])
  .replace(/\s+(Subtitle Indonesia|Sub Indo)$/i,'').trim();
const RESOLVABLE_HOSTS = ['blogger.com','mp4upload.com','minochinos.com','callistanise.com','novaplayer.top','short.icu','mecdn.website','dailymotion.com','ok.ru','rpmplay.me','morencius.com','abyssplayer.com','hgcloud.to','rubyvidhub.com','desustream.net','vidhide','streamwish','filemoon','doodstream','voe.sx','mixdrop','upstream','mp4upload','uqload','fembed','streamsb','sbembed','netu','hqq'];
const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch { return ''; } };
const isResolvable = (u) => RESOLVABLE_HOSTS.some((h) => hostOf(u) === h || hostOf(u).endsWith(`.${h}`) || hostOf(u).includes(h));

export function buildServers(rawServers, source = 'animekompi') {
  const seen = new Set();
  const unique = (rawServers||[]).filter((srv) => srv && srv.url && !seen.has(srv.url) && seen.add(srv.url));
  const directNames = new Set(unique.filter((srv)=>srv.type==='direct'||/pixeldrain\.com\/api\/file\//i.test(srv.url)).map((srv)=>String(srv.name||'').toLowerCase()));
  const servers = [];
  unique.forEach((srv,i)=>{
    const host = hostOf(srv.url);
    const isPixelDirect = /pixeldrain\.com\/api\/file\//i.test(srv.url);
    const isFile = /\.(mp4|m3u8)(\?|$)/i.test(srv.url);
    if (!isPixelDirect && directNames.has(String(srv.name||'').toLowerCase()) && host.endsWith('animekompi.sbs')) return;
    const base = { key:`${source}-${srv.name||'srv'}-${i}`, name:srv.name||'Server', source,
      quality: normalizeQuality(srv.quality) || normalizeQuality(srv.name) || normalizeQuality(srv.url),
      serverId:null, rawUrl:null, downloadUrl:null, expiresAt:null };
    if (isPixelDirect || isFile || (srv.type==='direct' && !isResolvable(srv.url))) {
      servers.push({...base,type:'direct',custom:true,priority:isPixelDirect?5:2,url:srv.url});
      return;
    }
    if (isResolvable(srv.url)) {
      servers.push({...base,type:'direct',custom:true,resolved:true,
        hlsHint:/minochinos|callistanise|novaplayer|short\.icu|mecdn\.website|dailymotion|ok\.ru|rpmplay|morencius|abyssplayer|hgcloud|rubyvidhub|desustream|vidhide|streamwish|filemoon/.test(host),
        priority:/blogger/.test(host)?0:/mp4upload|mecdn/.test(host)?1:3,
        url:`${RESOLVER_BASE_URL}/api/resolve?url=${encodeURIComponent(srv.url)}`,embedUrl:srv.url});
      servers.push({...base,key:`${base.key}-embed`,name:`${base.name} (cadangan)`,type:'embed',custom:false,priority:9,url:srv.url});
      return;
    }
    servers.push({...base,type:'embed',custom:false,priority:9,url:srv.url});
  });
  return servers.sort((a,b)=>a.priority-b.priority);
}

const srcItem = (source, slug, raw) => {
  if (!slug) return null;
  const title = cleanTitle(raw.title);
  if (!title || /\[batch\]/i.test(raw.title||'')) return null;
  return { kind:'anime', id: source==='animekompi'?String(slug):`${source}~${slug}`,
    source, sourceSlug:String(slug), sources:[{source,slug:String(slug)}],
    title, altTitle:'', poster:raw.poster||raw.image||null, cover:raw.poster||raw.image||null,
    type:raw.type||null, year:raw.year||null, day:null, status:statusLabel(raw.status),
    genres:names(raw.genreList||raw.genres), studio:null, views:null, favorites:null,
    rating:ratingLabel(typeof raw.score==='object'?raw.score?.value:raw.score),
    synopsis:'', latestEpisode:null, latestEpisodeSlug:null, airedStart:null, airedEnd:null,
    scheduleTime:null, keyTime:null };
};
function mergeItems(lists) {
  const byKey = new Map();
  for (const item of lists.flat()) {
    if (!item) continue;
    const key = titleKey(item.title) || item.id;
    const prev = byKey.get(key);
    if (!prev) { byKey.set(key,{...item,sources:[...(item.sources||[{source:item.source||'animekompi',slug:item.sourceSlug||item.id}])]}); continue; }
    for (const s of (item.sources||[])) if (!prev.sources.some((x)=>x.source===s.source)) prev.sources.push(s);
    if (!prev.poster && item.poster) { prev.poster=item.poster; prev.cover=item.cover; }
    if (!prev.rating && item.rating) prev.rating=item.rating;
    // Animekompi tetap ID kanonik agar bookmark/riwayat lama valid.
    if (item.source==='animekompi' && prev.source!=='animekompi') {
      const sources=prev.sources; Object.assign(prev,item,{sources});
    }
  }
  return [...byKey.values()];
}
const SOURCE_SEARCH = {
  otakudesu: async (q)=>{ const j=await request(`/anime/search/${enc(q)}`); return (j.data?.animeList||[]).map(r=>srcItem('otakudesu',r.animeId,r)); },
  samehadaku: async (q)=>{ const j=await request(`/anime/samehadaku/search${qs({q})}`); return (j.data?.animeList||[]).map(r=>srcItem('samehadaku',r.animeId,r)); },
  donghua: async (q)=>{ const j=await request(`/anime/donghua/search/${enc(q)}`); return (Array.isArray(j.data)?j.data:[]).map(r=>srcItem('donghua',r.slug,r)); },
  donghub: async (q)=>{ const j=await request(`/anime/donghub/search/${enc(q)}`); return (Array.isArray(j.data)?j.data:[]).map(r=>srcItem('donghub',r.slug,r)); },
  nimegami: async (q)=>{ const j=await request(`/anime/nimegami/search/${enc(q)}`); return (j.anime_list||[]).map(r=>srcItem('nimegami',r.slug,r)); },
  animasu: async (q)=>{ const j=await request(`/anime/animasu/search/${enc(q)}`); return (j.animes||[]).map(r=>srcItem('animasu',r.slug,r)); },
  oploverz: async (q)=>{ const j=await request(`/anime/oploverz/search/${enc(q)}`); return (j.anime_list||[]).map(r=>srcItem('oploverz',r.slug||r.animeId,r)); },
};
async function searchAllSources(q) {
  const results = await Promise.allSettled(Object.values(SOURCE_SEARCH).map((fn)=>fn(q)));
  return results.flatMap((r)=>r.status==='fulfilled'?r.value:[]);
}
const epNum = (v)=>{ const m=String(v??'').match(/(\d+(?:\.\d+)?)/); return m?String(parseFloat(m[1])):null; };
async function sourceDetail(source, slug) {
  if (source==='otakudesu' || source==='samehadaku') {
    const path = source==='otakudesu' ? `/anime/anime/${enc(slug)}` : `/anime/samehadaku/anime/${enc(slug)}`;
    const j = await request(path); const d=j.data||{};
    const anime = srcItem(source, slug, {...d, score: typeof d.score==='object'?d.score.value:d.score});
    if (anime) { anime.synopsis=cleanSynopsis((d.synopsis?.paragraphs||[]).join(' ')); anime.studio=d.studios||null; anime.genres=names(d.genreList); }
    const episodes=(d.episodeList||[]).map(e=>{ const n=epNum(e.eps??e.title); return n?{id:`${source}~${e.episodeId}`,index:n,title:`Episode ${n}`,views:null,date:e.date||null,isNew:false,image:null,animeId:`${source}~${slug}`,source,sourceEpisodeSlug:e.episodeId}:null; }).filter(Boolean).sort((a,b)=>parseFloat(a.index)-parseFloat(b.index));
    return {anime,episodes,episodeTotal:episodes.length,seasons:[],trailer:null,batchDownloads:[]};
  }
  if (source==='donghua' || source==='donghub') {
    const j = await request(`/anime/${source}/detail/${enc(slug)}`); const d=j.data||j;
    const anime = srcItem(source, slug, d);
    if (anime) { anime.synopsis=cleanSynopsis(d.synopsis); anime.studio=d.network||d.info?.network||null; anime.genres=names(d.genres); anime.rating=ratingLabel(d.rating); }
    const list = d.episodes_list || d.episodes || [];
    const episodes=list.map(e=>{ const n=epNum(e.episode_number??e.episode); return n&&e.slug?{id:`${source}~${e.slug}`,index:n,title:`Episode ${n}`,views:null,date:e.release_date||e.date||null,isNew:false,image:null,animeId:`${source}~${slug}`,source,sourceEpisodeSlug:e.slug}:null; }).filter(Boolean).sort((a,b)=>parseFloat(a.index)-parseFloat(b.index));
    return {anime,episodes,episodeTotal:episodes.length,seasons:[],trailer:null,batchDownloads:[]};
  }
  if (source==='nimegami') {
    const j = await request(`/anime/nimegami/detail/${enc(slug)}`); const d=j.detail||{};
    const anime = srcItem(source, slug, d);
    if (anime) anime.synopsis=cleanSynopsis(d.synopsis);
    const episodes=Object.keys(j.streams_by_episode||{}).map(k=>{ const n=epNum(k); return n?{id:`nimegami~${slug}~${n}`,index:n,title:`Episode ${n}`,views:null,date:null,isNew:false,image:null,animeId:`nimegami~${slug}`,source,sourceEpisodeSlug:`${slug}~${n}`}:null; }).filter(Boolean).sort((a,b)=>parseFloat(a.index)-parseFloat(b.index));
    return {anime,episodes,episodeTotal:episodes.length,seasons:[],trailer:null,batchDownloads:[]};
  }
  throw new Error('Sumber belum didukung');
}
async function qualityServers(source, data) {
  const raw=[];
  if (data.defaultStreamingUrl) raw.push({name:'Utama',url:data.defaultStreamingUrl,type:'embed',quality:null});
  const qualities=data.server?.qualities||[];
  // Satu server per resolusi (yang pertama) agar request hemat; nama
  // host tidak pernah ditampilkan, hanya resolusinya.
  await Promise.allSettled(qualities.map(async(q)=>{
    const first=(q.serverList||[])[0]; if(!first?.serverId) return;
    const path=source==='otakudesu'?`/anime/server/${enc(first.serverId)}`:`/anime/samehadaku/server/${enc(first.serverId)}`;
    const j=await request(path); const url=j.data?.url||j.url;
    if(url) raw.push({name:first.title||'Server',url,type:'embed',quality:q.title});
  }));
  return raw;
}
async function sourceStream(source, epSlug) {
  if (source==='otakudesu' || source==='samehadaku') {
    const path=source==='otakudesu'?`/anime/episode/${enc(epSlug)}`:`/anime/samehadaku/episode/${enc(epSlug)}`;
    const j=await request(path); const d=j.data||{};
    return { servers:buildServers(await qualityServers(source,d),source), downloads:[],
      episode:{id:`${source}~${epSlug}`,index:epNum(d.title),title:cleanText(d.title)||'Episode'},
      episodePrev:d.prevEpisode?.episodeId?{id:`${source}~${d.prevEpisode.episodeId}`}:null,
      episodeNext:d.nextEpisode?.episodeId?{id:`${source}~${d.nextEpisode.episodeId}`}:null,
      animeSlug:d.animeId?`${source}~${d.animeId}`:null, animeTitle:null, episodeList:[], route:activeRoute };
  }
  if (source==='donghua') {
    const j=await request(`/anime/donghua/episode/${enc(epSlug)}`);
    const raw=(j.streaming?.servers||[]).map(s=>({name:s.name,url:s.url,type:'embed',quality:null}));
    return { servers:buildServers(raw,source), downloads:[], episode:{id:`donghua~${epSlug}`,index:epNum(j.episode),title:cleanText(j.episode)||'Episode'},
      episodePrev:null,episodeNext:null,animeSlug:j.donghua_details?.slug?`donghua~${j.donghua_details.slug}`:null,animeTitle:j.donghua_details?.title||null,episodeList:[],route:activeRoute };
  }
  if (source==='donghub') {
    const j=await request(`/anime/donghub/episode/${enc(epSlug)}`); const d=j.data||{};
    const raw=(d.streams||[]).map(s=>({name:s.server,url:s.url,type:'embed',quality:null}));
    return { servers:buildServers(raw,source), downloads:[], episode:{id:`donghub~${epSlug}`,index:epNum(d.title),title:cleanText(d.title)||'Episode'},
      episodePrev:d.navigation?.prev_slug?{id:`donghub~${d.navigation.prev_slug}`}:null,
      episodeNext:d.navigation?.next_slug?{id:`donghub~${d.navigation.next_slug}`}:null,
      animeSlug:d.navigation?.all_slug?`donghub~${d.navigation.all_slug}`:null,animeTitle:d.anime_info?.title||null,episodeList:[],route:activeRoute };
  }
  if (source==='nimegami') {
    const [slug,num]=String(epSlug).split('~');
    const j=await request(`/anime/nimegami/detail/${enc(slug)}`);
    const list=j.streams_by_episode?.[`Episode ${num}`]||Object.values(j.streams_by_episode||{})[Number(num)-1]||[];
    const raw=list.map(s=>({name:s.name||'Server',url:s.url,type:'embed',quality:s.resolution||null}));
    return { servers:buildServers(raw,source), downloads:[], episode:{id:`nimegami~${epSlug}`,index:String(num),title:`Episode ${num}`},
      episodePrev:null,episodeNext:null,animeSlug:`nimegami~${slug}`,animeTitle:j.detail?.title||null,episodeList:[],route:activeRoute };
  }
  throw new Error('Sumber belum didukung');
}

/* ---------- Data bersama (satu request untuk banyak halaman) ---------- */

const filterListRaw = () => swr('animeFilterList', MAX_STALE, async () => {
  const json = await request(`${ANIME}/filterlist`);
  return json.data || {};
});

const animeDetailRaw = (slug) => swr(cacheKey('animeDetailRaw', cleanSlug(slug)), 10 * 60 * 1000, async () => {
  const json = await request(`${ANIME}/detail/${enc(cleanSlug(slug))}`);
  return json.data || {};
});

const comicDetailRaw = (slug) => swr(cacheKey('comicDetailRaw', cleanSlug(slug)), 30 * 60 * 1000, async () => {
  const json = await request(`${COMIC}/detail/${enc(cleanSlug(slug))}`, { timeout: 30000 });
  return json.detail || {};
});

/* ---------------- Endpoint Anime ---------------- */

const producers = {
  async animeHome() {
    const json = await request(`${ANIME}/home?page=1`);
    const data = json.data || {};
    const defs = [
      ['latestEpisodes', 'Episode Baru Rilis'],
      ['trendingToday', 'Lagi Trending'],
      ['featured', 'Pilihan Buat Lo'],
      ['popularWeekly', 'Populer Minggu Ini'],
      ['ongoing', 'Lagi Ongoing'],
      ['movies', 'Movie Pilihan'],
      ['completed', 'Udah Tamat, Maraton Yuk'],
      ['popularAllTime', 'Paling Populer'],
    ];
    const sections = defs
      .map(([key, title]) => ({
        key,
        title,
        items: dedupeById((Array.isArray(data[key]) ? data[key] : []).map((r) => normalizeAnime(r)).filter(Boolean)).slice(0, 18),
      }))
      .filter((s) => s.items.length);
    return { day: null, banners: [], sections };
  },

  async animeSection(name, page = 0) {
    const json = await request(`${ANIME}/${enc(name)}?page=${page + 1}`);
    return dedupeById(mapList(json.data, normalizeAnime));
  },

  async animeSuggest(q) {
    if (!q || q.trim().length < 2) return [];
    const json = await request(`${ANIME}/search/suggest${qs({ q: q.trim() })}`);
    return dedupeById(mapList(json.data, normalizeAnime)).slice(0, 8);
  },

  async animeStatuses() {
    const data = await filterListRaw();
    return (data.status || data.statuses || []).map((t) => ({ id: t.value, name: t.name })).filter((t) => t.id && t.name);
  },

  async animeOrders() {
    const data = await filterListRaw();
    return (data.orders || []).map((t) => ({ id: t.value, name: t.name })).filter((t) => t.id && t.name);
  },

  async animeByStatus(status, page = 0) {
    const json = await request(`${ANIME}/status/${enc(String(status).toLowerCase())}?page=${page + 1}`);
    return mapList(json.data, normalizeAnime);
  },

  async animeSchedule(day = 'SEMUA') {
    const json = await request(`${ANIME}/schedule`);
    const groups = (Array.isArray(json.data) ? json.data : []).map((g) => ({
      day: String(g.day || '').toUpperCase(),
      items: dedupeById((Array.isArray(g.list) ? g.list : []).map((r) => normalizeAnime({
        ...r,
        anime_slug: cleanSlug(r.slug),
        anime_title: r.title,
        episode: r.episode,
      })).filter(Boolean)),
    }));
    if (!day || day === 'SEMUA') return groups;
    return groups.filter((g) => g.day === day);
  },

  async animeExplore() {
    return filterListRaw();
  },

  async animeGenres() {
    const data = await filterListRaw();
    // Genre duplikat Inggris/Indonesia dari API digabung tampilannya:
    // satu entri per konsep, yang count-nya terbesar yang dipertahankan.
    const ALIASES = {
      antariksa: 'space', fantasi: 'fantasy', komedi: 'comedy', aksi: 'action',
      petualangan: 'adventure', horor: 'horror', misteri: 'mystery',
      romansa: 'romance', sekolah: 'school', olahraga: 'sports', musik: 'music',
      sejarah: 'historical', militer: 'military', psikologis: 'psychological',
      supranatural: 'supernatural', donghua: 'donghua',
    };
    const DROP = new Set(['hentai', 'hentong', 'batch', 'ecchi']);
    const byConcept = new Map();
    (data.genres || []).forEach((g) => {
      if (!g.value || !g.name || DROP.has(g.value) || g.count === 0) return;
      const concept = ALIASES[g.value] || g.value;
      const prev = byConcept.get(concept);
      if (!prev || (g.count || 0) > (prev.count || 0)) byConcept.set(concept, g);
    });
    return [...byConcept.values()]
      .map((g) => ({ id: g.value, name: g.name, poster: null, group: 'Genre' }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },

  async animeStudios() {
    const data = await filterListRaw();
    // Saring entri yang jelas bukan studio (musim/tahun, "add some", dll).
    const notStudio = (s) => {
      const name = String(s.name || '').trim().toLowerCase();
      return !name || name === 'add some' || name === 'unknown' || name === '-'
        || /^(winter|spring|summer|fall|autumn)\s+\d{4}$/.test(name)
        || /^\d{4}$/.test(name) || s.count === 0;
    };
    return (data.studios || []).filter((s) => s.value && !notStudio(s))
      .map((s) => ({ id: s.value, name: s.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },

  async animeYears() {
    const data = await filterListRaw();
    const years = [...new Set((data.seasons || []).map((s) => s.year).filter(Boolean))].sort((a, b) => b - a);
    return years.map((y) => ({ id: String(y), name: String(y) }));
  },

  async animeTypes() {
    const data = await filterListRaw();
    return (data.types || []).map((t) => ({ id: t.value, name: t.name })).filter((t) => t.id && t.name);
  },

  async animeSearch({ q = '', genre = '', sort = 'views', page = 0 } = {}) {
    const p = page + 1;
    if (q) {
      const [primary, others] = await Promise.all([
        request(`${ANIME}/search${qs({ q, page: p })}`).then((json)=>mapList(json.data, normalizeAnime).map(a=>({...a,source:'animekompi',sourceSlug:a.id,sources:[{source:'animekompi',slug:a.id}]}))).catch(()=>[]),
        page===0 ? searchAllSources(q) : Promise.resolve([]),
      ]);
      let items = mergeItems([primary, others]);
      const needle=titleKey(q);
      items.sort((a,b)=>{const r=(x)=>titleKey(x.title)===needle?0:titleKey(x.title).startsWith(needle)?1:2;return r(a)-r(b);});
      if (genre) items = items.filter((a) => a.genres.some((g) => g.toLowerCase().replace(/\s+/g, '-') === genre));
      return items;
    }
    if (genre) return producers.animeByGenre(genre, page);
    const order = { views: 'popular', favorites: 'score', latest: 'update', title: 'title_az' }[sort] || sort || 'views';
    const json = await request(`${ANIME}/order/${enc(order)}?page=${p}`);
    const primary = mapList(json.data, normalizeAnime).map(a=>({...a,source:'animekompi',sourceSlug:a.id,sources:[{source:'animekompi',slug:a.id}]}));
    if (page>0) return primary;
    const extra = await Promise.allSettled([
      request('/anime/ongoing-anime').then(j=>(j.data?.animeList||[]).map(r=>srcItem('otakudesu',r.animeId,r))),
      request('/anime/samehadaku/home').then(j=>(j.data?.recent?.animeList||[]).map(r=>srcItem('samehadaku',r.animeId,r))),
      request('/anime/donghub/home').then(j=>(j.data?.slider||[]).map(r=>srcItem('donghub',r.slug,r))),
    ]);
    return mergeItems([primary, ...extra.map(r=>r.status==='fulfilled'?r.value:[]) ]);
  },

  async animeByGenre(id, page = 0) {
    const json = await request(`${ANIME}/genre/${enc(id)}?page=${page + 1}`);
    return mapList(json.data, normalizeAnime);
  },

  async animeByStudio(name, page = 0) {
    // UI mengirim value slug studio dari filterlist.
    const json = await request(`${ANIME}/studio/${enc(name)}?page=${page + 1}`);
    return mapList(json.data, normalizeAnime);
  },

  async animeByYear(year, season = '', page = 0) {
    if (season) {
      const json = await request(`${ANIME}/season/${enc(`${season.toLowerCase()}-${year}`)}?page=${page + 1}`);
      return mapList(json.data, normalizeAnime);
    }
    const json = await request(`${ANIME}/filter${qs({ year, page: page + 1 })}`);
    return mapList(json.data, normalizeAnime);
  },

  async animeByType(type, page = 0) {
    const json = await request(`${ANIME}/type/${enc(String(type).toLowerCase())}?page=${page + 1}`);
    return mapList(json.data, normalizeAnime);
  },

  async animeDetail(id) {
    if (String(id).includes('~')) { const [source,...rest]=String(id).split('~'); return sourceDetail(source, rest.join('~')); }
    const raw = await animeDetailRaw(id);
    const anime = normalizeAnime({ ...raw, slug: cleanSlug(raw.slug) || cleanSlug(id) }, { full: true });
    const all = (Array.isArray(raw.episodes) ? raw.episodes : []).map(normalizeEpisode).filter(Boolean);
    const episodes = all
      .filter((e) => e.index !== '0')
      .sort((a, b) => (parseFloat(a.index) || 0) - (parseFloat(b.index) || 0));
    return {
      anime,
      episodes,
      episodeTotal: episodes.length,
      seasons: [],
      trailer: raw.trailer || null,
      batchDownloads: raw.batch_downloads || raw.batchDownloads || [],
    };
  },

  async animeEpisodes(id) {
    const { episodes } = await producers.animeDetail(id);
    return episodes;
  },

  async animeStream(episodeSlug) {
    if (String(episodeSlug).includes('~')) { const [source,...rest]=String(episodeSlug).split('~'); return sourceStream(source, rest.join('~')); }
    const json = await request(`${ANIME}/episode/${enc(cleanSlug(episodeSlug))}`);
    const data = json.data || {};
    const rawServers = [
      ...(Array.isArray(data.mirrors) ? data.mirrors.map((m) => ({ name: m.name || m.server || 'Server', url: m.url, type: m.type, quality: m.quality || null })) : []),
      ...(Array.isArray(data.sources) ? data.sources.map((s) => ({ name: s.label || 'Server', url: s.url, type: s.kind, quality: s.quality || null })) : []),
    ];
    if (data.default_iframe && !rawServers.some((s) => s.url === data.default_iframe)) {
      rawServers.unshift({ name: 'Server Utama', url: data.default_iframe, type: 'embed', quality: null });
    }
    const servers = buildServers(rawServers, 'animekompi');
    const downloads = (Array.isArray(data.downloads) ? data.downloads : []).flatMap((d) =>
      (Array.isArray(d.links) ? d.links : []).map((l) => ({
        name: l.server || 'Download',
        quality: normalizeQuality(d.resolution) || d.resolution || null,
        format: d.format ? String(d.format).toUpperCase() : null,
        url: l.url,
      })).filter((l) => l.url),
    );
    const episodeList = (Array.isArray(data.episode_list) ? data.episode_list : [])
      .map(normalizeEpisode).filter(Boolean)
      .sort((a, b) => (parseFloat(a.index) || 0) - (parseFloat(b.index) || 0));
    const prevSlug = cleanSlug(data.prev_episode || data.prev?.slug);
    const nextSlug = cleanSlug(data.next_episode || data.next?.slug);
    return {
      route: activeRoute,
      episode: normalizeEpisode({
        slug: cleanSlug(data.slug) || cleanSlug(episodeSlug),
        num: data.episode,
        title: data.title,
        anime_slug: cleanSlug(data.anime_slug || data.detail_slug),
      }),
      episodePrev: prevSlug ? { id: prevSlug } : null,
      episodeNext: nextSlug ? { id: nextSlug } : null,
      animeSlug: cleanSlug(data.anime_slug || data.detail_slug),
      animeTitle: data.anime_title || data.animeTitle || null,
      episodeList,
      servers,
      downloads,
    };
  },


  // Server tambahan dari sumber lain untuk judul+nomor episode yang
  // sama, dimuat malas di Watch dan digabung diam-diam ke pool.
  async animeExtraServers(title, episodeIndex) {
    if (!title || !episodeIndex) return [];
    const key=titleKey(title); const num=String(parseFloat(episodeIndex));
    const found = await searchAllSources(title).catch(()=>[]);
    const matches = found.filter((i)=>titleKey(i.title)===key && ['otakudesu','samehadaku','donghua','donghub','nimegami'].includes(i.source));
    const pools = await Promise.allSettled(matches.map(async(item)=>{
      const detail = await sourceDetail(item.source, item.sourceSlug);
      const ep = detail.episodes.find((e)=>String(parseFloat(e.index))===num);
      if (!ep) return [];
      const stream = await sourceStream(item.source, ep.sourceEpisodeSlug);
      return stream.servers;
    }));
    const all = pools.flatMap(r=>r.status==='fulfilled'?r.value:[]);
    const seen=new Set();
    return all.filter(srv=>{const k=srv.embedUrl||srv.url; return !seen.has(k)&&seen.add(k);})
      .sort((a,b)=>a.priority-b.priority);
  },

  /* ---------------- Endpoint Komik ---------------- */

  async comicHome() {
    const [latest, popular, recommended] = await Promise.allSettled([
      request(`${COMIC}/latest`),
      request(`${COMIC}/populer`),
      request(`${COMIC}/recomen`),
    ]);
    const section = (key, title, result) => ({
      key,
      title,
      items: result.status === 'fulfilled' ? mapList(result.value, normalizeComic).slice(0, 18) : [],
    });
    const sections = [
      section('latest', 'Chapter Terbaru', latest),
      section('popular', 'Komik Populer', popular),
      section('rekomendasi', 'Rekomendasi Komik', recommended),
    ].filter((s) => s.items.length);
    if (!sections.length) throw new Error('Komik belum bisa dimuat');
    return { sections };
  },

  async comicList(page = 1) {
    const json = await request(`${COMIC}/latest?page=${page}`);
    return mapList(json, normalizeComic);
  },

  async comicLatest(type = '') {
    const path = type ? `${COMIC}/only/${enc(type)}` : `${COMIC}/latest`;
    const json = await request(path);
    return mapList(json, normalizeComic);
  },

  async comicHot() {
    const json = await request(`${COMIC}/top`);
    return mapList(json, normalizeComic);
  },

  async comicPopular() {
    const json = await request(`${COMIC}/populer`);
    return mapList(json, normalizeComic);
  },

  async comicRecommended() {
    const json = await request(`${COMIC}/recomen`);
    return mapList(json, normalizeComic);
  },

  async comicSearch(q) {
    const json = await request(`${COMIC}/search/${enc(q)}`);
    const items = mapList(json, normalizeComic);
    // Judul persis sama dengan kata kunci selalu di urutan pertama.
    const needle = q.trim().toLowerCase();
    return items.sort((a, b) => {
      const rank = (t) => (t.toLowerCase() === needle ? 0 : t.toLowerCase().startsWith(needle) ? 1 : 2);
      return rank(a.title) - rank(b.title);
    });
  },

  async comicDetail(id) {
    const raw = await comicDetailRaw(id);
    const comic = normalizeComic({ ...raw, slug: cleanSlug(raw.slug) || cleanSlug(id) }, { full: true });
    // Chapter duplikat (nomor sama dari API) didedupe: satu entri per
    // nomor, yang pertama dari daftar API (terbaru) yang dipertahankan.
    const seenChapter = new Set();
    const chapters = (Array.isArray(raw.chapters) ? raw.chapters : [])
      .map(normalizeChapter).filter(Boolean)
      .filter((c) => {
        const key = c.number ? `n:${c.number}` : `id:${c.id}`;
        if (seenChapter.has(key)) return false;
        seenChapter.add(key);
        return true;
      })
      .sort((a, b) => (parseFloat(a.number) || 0) - (parseFloat(b.number) || 0));
    if (comic && chapters.length) {
      comic.firstChapter = chapters[0];
      comic.latestChapter = chapters[chapters.length - 1];
    }
    return { comic, chapters };
  },

  async comicChapters(id) {
    const { chapters } = await producers.comicDetail(id);
    return chapters;
  },

  async comicRead(id, chapter) {
    const cleanChapter = cleanSlug(chapter);
    const json = await request(`${COMIC}/chapter/${enc(cleanChapter)}`, { timeout: 30000 });
    const images = (Array.isArray(json.images) ? json.images : [])
      .filter((u) => typeof u === 'string' && /^https?:\/\//.test(u));
    const slugFromUrl = cleanSlug;
    return {
      images,
      raw: {
        title: json.title || null,
        number: chapterNumberFrom(cleanChapter) || chapterNumberFrom(json.title),
        navigation: {
          prev: slugFromUrl(json.navigation?.prev),
          next: slugFromUrl(json.navigation?.next),
        },
      },
    };
  },
};

/* ---------- Pembungkus cache per endpoint ---------- */
const CACHE_RULES = {
  animeHome: { ttl: 10 * 60 * 1000 },
  comicHome: { ttl: 10 * 60 * 1000 },
  animeSection: { ttl: DEFAULT_TTL },
  animeSchedule: { ttl: 60 * 60 * 1000 },
  animeExplore: { ttl: MAX_STALE },
  animeGenres: { ttl: MAX_STALE },
  animeStudios: { ttl: MAX_STALE },
  animeYears: { ttl: MAX_STALE },
  animeTypes: { ttl: MAX_STALE },
  animeSearch: { ttl: 5 * 60 * 1000, persist: false },
  animeSection: { ttl: 10 * 60 * 1000 },
  animeSuggest: { ttl: 5 * 60 * 1000, persist: false },
  animeStatuses: { ttl: MAX_STALE },
  animeOrders: { ttl: MAX_STALE },
  animeByStatus: { ttl: 10 * 60 * 1000, persist: false },
  animeByGenre: { ttl: 10 * 60 * 1000, persist: false },
  animeByStudio: { ttl: 10 * 60 * 1000, persist: false },
  animeByYear: { ttl: 10 * 60 * 1000, persist: false },
  animeByType: { ttl: 10 * 60 * 1000, persist: false },
  animeDetail: { ttl: 10 * 60 * 1000 },
  animeEpisodes: { ttl: 10 * 60 * 1000 },
  animeStream: { ttl: 10 * 60 * 1000, persist: false, maxStale: 10 * 60 * 1000 },
  animeExtraServers: { ttl: 10 * 60 * 1000, persist: false, maxStale: 10 * 60 * 1000 },
  comicList: { ttl: 10 * 60 * 1000 },
  comicLatest: { ttl: 10 * 60 * 1000 },
  comicHot: { ttl: 30 * 60 * 1000 },
  comicPopular: { ttl: 30 * 60 * 1000 },
  comicRecommended: { ttl: 30 * 60 * 1000 },
  comicSearch: { ttl: 5 * 60 * 1000, persist: false },
  comicDetail: { ttl: 30 * 60 * 1000 },
  comicChapters: { ttl: 30 * 60 * 1000 },
  comicRead: { ttl: 10 * 60 * 1000, persist: false, maxStale: 10 * 60 * 1000 },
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

api.prefetchAnimeDetail = (id) => { api.animeDetail(id).catch(() => {}); };
api.prefetchComic = (id) => { api.comicDetail(id).catch(() => {}); };
