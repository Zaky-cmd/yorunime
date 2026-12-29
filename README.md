# YORUNIME

Platform streaming anime + baca manga, manhwa, dan manhua dalam satu aplikasi.
Dibangun dengan React + Vite + Tailwind CSS + Framer Motion + Lucide + React Router.
Tanpa backend dan tanpa database — semua data dari API publik HaidarPlay,
bookmark & riwayat tersimpan lokal di browser (localStorage). Satu-satunya
pengecualian: proxy same-origin berupa rewrite Vercel (lihat "Proxy
Same-Origin" di bawah), tanpa server/database sendiri.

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

Satu-satunya sumber data: **HaidarPlay** — `https://anime.haidarxd.my.id`

- Tanpa API key.
- Batas **100 request/menit**. Aplikasi menjaga ini dengan cache sesi,
  dedupe request yang sama, debounce pencarian (450 ms), dan pagination —
  katalog tidak pernah dimuat sekaligus.
- Endpoint yang dipakai: anime `home`, `schedule`, `explore`, `genres`,
  `studios`, `years`, `types`, `search`, `genre/:id`, `studio`, `year/:year`,
  `type/:type`, `detail/:id`, `episodes/:id`, `stream/:episodeId`; komik
  `home`, `list`, `latest(/manga|/manhwa|/manhua)`, `hot`, `popular`,
  `rekomendasi`, `search`, `detail/:id`, `chapters/:id`, `read/:id/:chapter`.
- Semua request terpusat di `src/services/api.js` (fetch + cache + normalisasi).
- URL stream video punya masa berlaku dan terkunci IP, jadi tidak di-cache lama.

### Proxy Same-Origin (API + Stream)

Token video dari API terkunci ke IP yang meminta JSON stream
(`stream_policy.lock_mode: "ip"`). Kalau JSON diambil lewat proxy CORS
publik, token terikat IP proxy itu dan video ditolak dari browser pengguna;
fetch langsung dari browser juga bisa gagal karena CORS/jaringan. Karena itu
aplikasi memakai proxy same-origin berupa **rewrite Vercel** di
`vercel.json` (bukan backend/database sendiri):

- `/api-proxy/*` → `https://anime.haidarxd.my.id/api/*`
- `/stream-proxy/*` → `https://anime.haidarxd.my.id/stream/*`

Byte video diputar lewat **Vercel Function `api/play.js`**
(`/api/play?episode=<id>&quality=<360p|480p|720p|1080p>`): dalam SATU
invokasi function mengambil JSON stream lalu mem-pipe byte videonya
(Range diteruskan, `raw_url` jadi cadangan di invokasi yang sama).
Ini satu-satunya jalur deterministik — bukti live menunjukkan JSON direct
→ video direct maupun rewrite same-origin tetap `STREAM_IP_MISMATCH`,
karena IP pengikat token harus sama persis dengan IP pengambil byte.
Function bukan open proxy (episode numerik, kualitas dari daftar tetap,
upstream hanya API untuk episode itu) dan video tidak di-cache.

Catatan batas Vercel Hobby: function dibatasi durasi (di sini
`maxDuration` 60 detik per request Range) dan bandwidth akun; menonton
lama = banyak request Range + bandwidth keluar sebesar ukuran video.
Untuk pemakaian ramai, pertimbangkan plan berbayar atau sumber stream
yang tidak mengunci IP. Katalog tetap lewat `/api-proxy` dengan fallback
fetch langsung lalu proxy CORS publik untuk GET JSON publik saja.
Jalur aktif bisa dilihat di **Profile → Info API & Koneksi**.

Cara mematikan proxy: set `VITE_API_BASE_URL` (lihat `.env.example`) —
aplikasi akan fetch langsung ke host tersebut dan stream mungkin gagal
karena kunci IP di atas. Menghapus dua rewrite proxy di `vercel.json`
juga mematikannya di sisi hosting.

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
