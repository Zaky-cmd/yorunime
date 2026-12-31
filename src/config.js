// Ganti nama aplikasi di sini saja — seluruh UI membaca dari file ini.
export const APP_NAME = 'YORUNIME';
export const APP_TAGLINE = 'Nonton anime, baca komik, satu tempat.';

// Satu-satunya sumber data: Sanka Vollerei (anime Animekompi, komik
// BacaKomik). Bisa dioverride lewat .env (VITE_API_BASE_URL).
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'https://www.sankavollerei.web.id').replace(/\/$/, '');
export const API_NAME = 'Sanka Vollerei';

// Base URL resolver video (api/resolve). Web: kosong = same-origin.
// Build APK/WebView: set VITE_RESOLVER_BASE_URL ke origin production
// (mis. https://yorunime-self.vercel.app) karena di dalam APK tidak
// ada function /api/resolve lokal. Baris playlist hasil rewrite
// resolver berbentuk relatif (/api/resolve?media=...), jadi otomatis
// resolve ke host resolver absolut ini — itu memang yang benar.
export const RESOLVER_BASE_URL = (import.meta.env.VITE_RESOLVER_BASE_URL || '').replace(/\/$/, '');

// Rate limit API: anime 30 request/menit, komik 45 request/menit.
// Cache + dedupe + debounce di services/api.js menjaga ini.
export const API_RATE_LIMIT_PER_MINUTE = 30;
export const API_RATE_LIMIT_LABEL = 'Anime 30 & komik 45 request/menit';
