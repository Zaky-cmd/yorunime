// Ganti nama aplikasi di sini saja — seluruh UI membaca dari file ini.
export const APP_NAME = 'YORUNIME';
export const APP_TAGLINE = 'Nonton anime, baca komik, satu tempat.';

// Satu-satunya sumber data. Bisa dioverride lewat .env (VITE_API_BASE_URL).
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'https://anime.haidarxd.my.id').replace(/\/$/, '');
export const API_HOST = (() => { try { return new URL(API_BASE_URL).host; } catch { return 'anime.haidarxd.my.id'; } })();

// Proxy same-origin (rewrite Vercel di vercel.json, proxy Vite saat dev).
// Wajib untuk stream: token video API terkunci IP peminta JSON stream
// (stream_policy.lock_mode="ip"), jadi JSON dan video harus lewat jalur
// yang sama. Di production jalur ini jadi utama; set VITE_API_BASE_URL
// untuk mematikannya dan kembali fetch langsung ke host tersebut.
export const USE_SAME_ORIGIN_PROXY = !import.meta.env.VITE_API_BASE_URL;
export const API_PROXY_BASE = '/api-proxy';
export const STREAM_PROXY_BASE = '/stream-proxy';

// Batas API: 100 request/menit. Cache + dedupe di services/api.js menjaga ini.
export const API_RATE_LIMIT_PER_MINUTE = 100;
