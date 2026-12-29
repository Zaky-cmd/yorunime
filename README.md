# YORUNIME

Platform streaming anime + baca manga, manhwa, dan manhua dalam satu aplikasi.
Dibangun dengan React + Vite + Tailwind CSS + Framer Motion + Lucide + React Router.
Tanpa backend dan tanpa database — semua data dari API publik
Sanka Vollerei, bookmark & riwayat tersimpan lokal di browser
(localStorage).

## Cara Menjalankan

Butuh Node.js 18+.

```bash
npm install
npm run dev
```

Lalu buka alamat yang ditampilkan Vite (biasanya `http://localhost:5173`).

Build untuk produksi:

```bash
npm run build
npm run preview   # opsional, buat nyoba hasil build
```

## Deploy ke Vercel

1. Push folder ini ke GitHub (atau import langsung dari komputer).
2. Di Vercel, **Add New → Project**, pilih repo ini.
3. Framework preset akan terdeteksi sebagai **Vite** — biarkan default
   (Build Command `npm run build`, Output Directory `dist`).
4. Deploy. File `vercel.json` sudah berisi rewrite SPA supaya semua route
   (`/anime/123`, `/baca/...`, dll.) tidak 404 saat di-refresh.

Tidak perlu environment variable apa pun. Kalau mau mengganti base URL API,
set `VITE_API_BASE_URL` di Vercel (lihat `.env.example`).

## Mengganti Nama Aplikasi

Nama aplikasi terpusat di **`src/config.js`**:

```js
export const APP_NAME = 'YORUNIME';
export const APP_TAGLINE = 'Nonton anime, baca komik, satu tempat.';
```

Ganti dua baris itu, seluruh UI (logo, footer, profil) ikut berubah.
Judul tab browser ada di `index.html` (`<title>`).

## Sumber Data (API)

Satu-satunya sumber data: **Sanka Vollerei** —
`https://www.sankavollerei.web.id` (anime dari Animekompi di
`/anime/animekompi/...`, komik dari BacaKomik di `/comic/bacakomik/...`).

- Tanpa API key, CORS terbuka, fetch langsung dari frontend.
- Rate limit ketat: **anime 30 request/menit, komik 45 request/menit**,
  pelanggaran berulang bisa ban permanen. Aplikasi menjaga ini dengan
  cache stale-while-revalidate persisten, dedupe request, debounce
  pencarian (450 ms), detail dipakai bersama antar halaman, dan
  pagination — katalog tidak pernah dimuat sekaligus.
- Endpoint anime yang dipakai: `home`, `schedule`, `filterlist`
  (genre/studio/musim/status/tipe/order), `search`, `genre/:slug`,
  `studio/:slug`, `season/:season-year`, `filter?year=`, `type/:type`,
  `order/:order`, `detail/:slug`, `episode/:slug`.
- Endpoint komik yang dipakai: `latest`, `populer`, `recomen`, `top`,
  `only/:type`, `search/:query`, `detail/:slug`, `chapter/:slug`.
- ID internal adalah slug. Stream episode berupa server embed
  (iframe) dan/atau sumber direct MP4/HLS bila API menyediakannya;
  sumber direct diputar custom player, embed jadi pilihan server.
  Link download episode ditampilkan bila API menyediakannya.
- Semua request terpusat di `src/services/api.js` (fetch + cache +
  normalisasi). Ganti base URL lewat `VITE_API_BASE_URL`
  (lihat `.env.example`).
- Bookmark/riwayat dari sumber data lama (ID numerik) tidak
  kompatibel dengan slug Sanka; item lama tetap tampil di koleksi,
  tetapi detailnya bisa error natural.

## Fitur

- **Home** — hero anime trending (auto-slide), Lanjut Nonton, Lanjut Baca,
  carousel section anime & komik dari API.
- **Anime** — jelajah + pencarian, filter genre/studio/tahun/musim/tipe,
  sortir, pagination "Muat Lebih Banyak", tab Jadwal per hari.
- **Detail Anime** — sinopsis, genre, studio, daftar episode (cari + urutkan),
  tombol lanjut episode terakhir.
- **Nonton** — player HTML5 kustom (play/pause, seek, volume, kecepatan,
  fullscreen, mode teater, prev/next, auto-next, shortcut keyboard, resume
  posisi), pilihan server & kualitas dari API, dukungan HLS (hls.js) dan
  embed/iframe bila servernya begitu.
- **Komik** — trending, tab Semua/Manga/Manhwa/Manhua/Hot/Populer/Rekomendasi,
  pencarian, pagination.
- **Detail Komik** — metadata, sinopsis, daftar chapter (cari/lompat nomor,
  urutkan), mulai/lanjut baca, chapter terbaru.
- **Baca Komik** — mode vertikal & horizontal, zoom/fit-width, progress baca,
  pulihkan posisi terakhir, prev/next chapter, daftar chapter geser,
  sembunyikan kontrol, fullscreen.
- **Cari** — pencarian global anime + komik (debounce 450 ms), tab hasil,
  riwayat pencarian. Shortcut: tekan `/` di mana saja.
- **Koleksi Gue** — bookmark anime & komik, riwayat nonton/baca, baru dilihat.
- **Profile** — statistik lokal, nama tampilan, pengaturan auto-next & mode
  baca, info API/jalur koneksi, hapus data lokal.

Semua data pengguna (bookmark, riwayat, progress, pencarian, pengaturan)
tersimpan di `localStorage` dan tetap ada setelah browser ditutup.

## Struktur Folder

```
src/
  config.js            # nama app + base URL API (ganti nama di sini)
  services/api.js      # API service terpusat: fetch, cache, dedupe, normalisasi
  context/             # LibraryContext: bookmark, riwayat, pengaturan, toast
  hooks/               # useApi, debounce, reduced-motion
  components/          # Layout (sidebar + bottom nav), Cards, HeroBanner,
                       # VideoPlayer, Section/Carousel, States (skeleton/error)
  pages/               # Home, Anime, AnimeDetail, Watch, Comic, ComicDetail,
                       # ReadComic, Search, Bookmark, Profile
  utils/               # format & storage
```

## Performa & Aksesibilitas

- Code splitting per halaman (`React.lazy`), gambar lazy-load.
- Animasi Framer Motion hanya transform/opacity, menghormati
  `prefers-reduced-motion`.
- Responsif: bottom navigation di mobile, sidebar di desktop.
- Ikon seluruhnya Lucide, tanpa emoji.
