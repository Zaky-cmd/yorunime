// Ganti nama aplikasi di sini saja — seluruh UI membaca dari file ini.
export const APP_NAME = 'YORUNIME';
export const APP_TAGLINE = 'Nonton anime, baca komik, satu tempat.';

// Satu-satunya sumber data. Bisa dioverride lewat .env (VITE_API_BASE_URL).
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'https://anime.haidarxd.my.id').replace(/\/$/, '');

// Batas API: 100 request/menit. Cache + dedupe di services/api.js menjaga ini.
export const API_RATE_LIMIT_PER_MINUTE = 100;
