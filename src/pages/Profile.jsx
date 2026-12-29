import { useEffect, useState } from 'react';
import {
  BookOpen, Bookmark, Check, Clapperboard, Database, History, MoonStar,
  Search, Server, ToggleLeft, ToggleRight, Trash2, UserRound,
} from 'lucide-react';
import { APP_NAME, API_BASE_URL, API_NAME, API_RATE_LIMIT_LABEL } from '../config';
import { getActiveRouteLabel, onRouteChange } from '../services/api';
import { useLibrary } from '../context/LibraryContext';

function StatCard({ icon: Icon, label, value }) {
  return (
    <div className="glass rounded-3xl p-5">
      <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-violet2/15 text-electric">
        <Icon className="h-5 w-5" />
      </span>
      <p className="mt-3 text-2xl font-extrabold">{value}</p>
      <p className="text-sm text-zinc-500">{label}</p>
    </div>
  );
}

export default function Profile() {
  const {
    bookmarks, watchHistory, readHistory, searchHistory,
    settings, updateSettings, clearAll, showToast,
  } = useLibrary();
  const [name, setName] = useState(settings.displayName || '');
  const [route, setRoute] = useState(getActiveRouteLabel());
  const [confirming, setConfirming] = useState(null);

  useEffect(() => onRouteChange(setRoute), []);
  useEffect(() => { setName(settings.displayName || ''); }, [settings.displayName]);

  const animeBookmarks = bookmarks.filter((b) => b.kind === 'anime').length;
  const comicBookmarks = bookmarks.filter((b) => b.kind === 'comic').length;
  const episodesWatched = new Set(watchHistory.map((h) => `${h.animeId}-${h.episodeId}`)).size;
  const chaptersRead = new Set(readHistory.map((h) => `${h.comicId}-${h.chapterId}`)).size;

  const dangerActions = [
    { id: 'bookmarks', label: 'Hapus semua bookmark', desc: `${bookmarks.length} item di Koleksi Gue` },
    { id: 'history', label: 'Hapus riwayat nonton & baca', desc: `${watchHistory.length + readHistory.length} catatan riwayat` },
    { id: 'search', label: 'Hapus riwayat pencarian', desc: `${searchHistory.length} kata kunci tersimpan` },
  ];

  return (
    <div className="mx-auto max-w-4xl">
      <section className="relative overflow-hidden rounded-3xl border border-white/[0.07] bg-gradient-to-br from-violet2/25 via-panel to-coal p-6 shadow-card sm:p-8">
        <div className="flex items-center gap-4">
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-3xl bg-gradient-to-br from-violet2 to-fuchsia-600 text-white shadow-glow">
            <MoonStar className="h-8 w-8" />
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-extrabold tracking-tight">
              {settings.displayName || 'Penonton Setia'}
            </h1>
            <p className="text-sm text-zinc-400">
              Profil lokal {APP_NAME} — tanpa akun, data nempel di perangkat ini.
            </p>
          </div>
        </div>
      </section>

      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={Clapperboard} label="Episode ditonton" value={episodesWatched} />
        <StatCard icon={BookOpen} label="Chapter dibaca" value={chaptersRead} />
        <StatCard icon={Bookmark} label="Anime di koleksi" value={animeBookmarks} />
        <StatCard icon={BookOpen} label="Komik di koleksi" value={comicBookmarks} />
      </div>

      <section className="glass mt-6 rounded-3xl p-5 sm:p-6">
        <h2 className="flex items-center gap-2 text-lg font-extrabold">
          <UserRound className="h-5 w-5 text-electric" /> Pengaturan
        </h2>

        <label className="mt-5 block">
          <span className="text-sm font-semibold text-zinc-300">Nama tampilan</span>
          <span className="mt-2 flex gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={32}
              placeholder="Misalnya: Zaky" aria-label="Nama tampilan"
              className="min-w-0 flex-1 rounded-2xl border border-white/[0.08] bg-ink/60 px-4 py-2.5 text-sm outline-none transition placeholder:text-zinc-600 focus:border-violet2/60" />
            <button
              onClick={() => { updateSettings({ displayName: name.trim() }); showToast('Nama tampilan disimpan.'); }}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-2xl bg-violet2 px-4 py-2.5 text-sm font-bold text-white shadow-glow transition hover:bg-violet-500 active:scale-95">
              <Check className="h-4 w-4" /> Simpan
            </button>
          </span>
        </label>

        <div className="mt-5 flex items-center justify-between gap-4 rounded-2xl border border-white/[0.06] bg-white/[0.02] px-4 py-3.5">
          <div>
            <p className="text-sm font-semibold">Auto-next episode</p>
            <p className="text-xs text-zinc-500">Otomatis lanjut ke episode berikutnya pas video selesai.</p>
          </div>
          <button onClick={() => updateSettings({ autoNext: !settings.autoNext })}
            aria-pressed={settings.autoNext} aria-label="Auto-next episode"
            className="shrink-0 transition active:scale-90">
            {settings.autoNext
              ? <ToggleRight className="h-8 w-8 text-electric" />
              : <ToggleLeft className="h-8 w-8 text-zinc-500" />}
          </button>
        </div>

        <div className="mt-3 flex items-center justify-between gap-4 rounded-2xl border border-white/[0.06] bg-white/[0.02] px-4 py-3.5">
          <div>
            <p className="text-sm font-semibold">Auto-skip opening</p>
            <p className="text-xs text-zinc-500">Di custom player, opening langsung dilompat 85 detik sekali per episode.</p>
          </div>
          <button onClick={() => updateSettings({ autoSkipOpening: !settings.autoSkipOpening })}
            aria-pressed={Boolean(settings.autoSkipOpening)} aria-label="Auto-skip opening"
            className="shrink-0 transition active:scale-90">
            {settings.autoSkipOpening
              ? <ToggleRight className="h-8 w-8 text-electric" />
              : <ToggleLeft className="h-8 w-8 text-zinc-500" />}
          </button>
        </div>

        <div className="mt-3 flex items-center justify-between gap-4 rounded-2xl border border-white/[0.06] bg-white/[0.02] px-4 py-3.5">
          <div>
            <p className="text-sm font-semibold">Mode baca komik</p>
            <p className="text-xs text-zinc-500">Vertikal buat scroll santai, horizontal per halaman.</p>
          </div>
          <div className="flex shrink-0 rounded-full border border-white/[0.08] p-1">
            {[{ id: 'vertical', label: 'Vertikal' }, { id: 'horizontal', label: 'Horizontal' }].map(({ id, label }) => (
              <button key={id} onClick={() => updateSettings({ readerMode: id })} aria-pressed={settings.readerMode === id}
                className={`rounded-full px-3.5 py-1.5 text-sm font-semibold transition ${
                  settings.readerMode === id ? 'bg-violet2 text-white' : 'text-zinc-400 hover:text-white'
                }`}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="glass mt-6 rounded-3xl p-5 sm:p-6">
        <h2 className="flex items-center gap-2 text-lg font-extrabold">
          <Server className="h-5 w-5 text-electric" /> Info API & Koneksi
        </h2>
        <dl className="mt-4 space-y-2.5 text-sm">
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-zinc-500">Sumber data</dt>
            <dd className="font-semibold">{API_NAME} (Animekompi + BacaKomik)</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-zinc-500">Base URL</dt>
            <dd className="break-all font-mono text-xs text-zinc-300">{API_BASE_URL}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-zinc-500">Jalur koneksi aktif</dt>
            <dd className="font-semibold text-electric">{route}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-zinc-500">Batas request API</dt>
            <dd className="font-semibold">{API_RATE_LIMIT_LABEL}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="flex items-center gap-1.5 text-zinc-500"><Database className="h-4 w-4" /> Penyimpanan</dt>
            <dd className="font-semibold">localStorage perangkat ini</dd>
          </div>
        </dl>
        <p className="mt-4 text-xs leading-relaxed text-zinc-500">
          Aplikasi nyoba koneksi langsung dulu. Kalau jaringan/browser ngeblokir (CORS),
          otomatis pindah ke proxy cadangan buat data publik yang sama — lo nggak perlu ngapa-ngapain.
        </p>
      </section>

      <section className="mt-6 rounded-3xl border border-rose-500/20 bg-rose-500/[0.04] p-5 sm:p-6">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-rose-200">
          <Trash2 className="h-5 w-5" /> Bersih-bersih Data
        </h2>
        <div className="mt-4 space-y-2.5">
          {dangerActions.map(({ id, label, desc }) => (
            <div key={id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.06] bg-black/25 px-4 py-3.5">
              <div>
                <p className="text-sm font-semibold">{label}</p>
                <p className="text-xs text-zinc-500">{desc}</p>
              </div>
              {confirming === id ? (
                <span className="flex gap-2">
                  <button onClick={() => { clearAll(id); setConfirming(null); }}
                    className="rounded-full bg-rose-500 px-4 py-2 text-sm font-bold text-white transition hover:bg-rose-400 active:scale-95">
                    Yakin, hapus
                  </button>
                  <button onClick={() => setConfirming(null)}
                    className="glass rounded-full px-4 py-2 text-sm font-semibold transition hover:bg-white/10 active:scale-95">
                    Batal
                  </button>
                </span>
              ) : (
                <button onClick={() => setConfirming(id)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/30 px-4 py-2 text-sm font-semibold text-rose-200 transition hover:bg-rose-500/15 active:scale-95">
                  {id === 'search' ? <Search className="h-4 w-4" /> : id === 'history' ? <History className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
                  Hapus
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
