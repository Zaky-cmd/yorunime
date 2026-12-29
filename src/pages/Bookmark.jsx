import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Bookmark, Clapperboard, History, Play } from 'lucide-react';
import { useLibrary } from '../context/LibraryContext';
import { AnimeCard, ComicCard, PosterImage } from '../components/Cards';
import { EmptyState } from '../components/States';
import { timeAgo } from '../utils/format';

const TABS = [
  { id: 'semua', label: 'Semua' },
  { id: 'anime', label: 'Anime' },
  { id: 'comic', label: 'Komik' },
  { id: 'riwayat', label: 'Riwayat' },
];

export default function BookmarkPage() {
  const [tab, setTab] = useState('semua');
  const { bookmarks, watchHistory, readHistory, recentlyViewed } = useLibrary();

  const shown = bookmarks.filter((b) => tab === 'semua' || b.kind === tab);

  return (
    <div>
      <h1 className="flex items-center gap-2.5 text-2xl font-extrabold tracking-tight sm:text-3xl">
        <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-violet2/15 text-electric">
          <Bookmark className="h-5 w-5" />
        </span>
        Koleksi Gue
      </h1>
      <p className="mt-1 text-sm text-zinc-500">
        {bookmarks.length} tersimpan • {watchHistory.length} riwayat nonton • {readHistory.length} riwayat baca.
        Semua tersimpan lokal di perangkat lo.
      </p>

      <div className="glass mt-6 inline-flex max-w-full overflow-x-auto rounded-full p-1 no-scrollbar" role="tablist" aria-label="Filter koleksi">
        {TABS.map(({ id, label }) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`shrink-0 rounded-full px-5 py-2 text-sm font-semibold transition ${
              tab === id ? 'bg-violet2 text-white shadow-glow' : 'text-zinc-400 hover:text-white'
            }`}>
            {label}
          </button>
        ))}
      </div>

      {tab !== 'riwayat' && (
        <div className="mt-8">
          {shown.length === 0 ? (
            <EmptyState
              title="Belum ada koleksi nih"
              message="Tekan ikon bookmark di anime atau komik favorit lo, nanti nongol di sini."
              action={
                <div className="flex gap-2.5">
                  <Link to="/anime" className="inline-flex items-center gap-2 rounded-full bg-violet2 px-5 py-2.5 text-sm font-bold text-white shadow-glow transition hover:bg-violet-500 active:scale-95">
                    <Clapperboard className="h-4 w-4" /> Jelajah Anime
                  </Link>
                  <Link to="/komik" className="glass inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition hover:bg-white/10 active:scale-95">
                    <BookOpen className="h-4 w-4" /> Jelajah Komik
                  </Link>
                </div>
              }
            />
          ) : (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7">
              {shown.map((item) => item.kind === 'anime'
                ? <AnimeCard key={`a-${item.id}`} anime={item} fluid />
                : <ComicCard key={`c-${item.id}`} comic={item} fluid />)}
            </div>
          )}
        </div>
      )}

      {tab === 'riwayat' && (
        <div className="mt-8 space-y-10">
          {watchHistory.length === 0 && readHistory.length === 0 && recentlyViewed.length === 0 && (
            <EmptyState title="Riwayatnya masih kosong" message="Mulai nonton atau baca sesuatu, nanti tercatat di sini." />
          )}

          {watchHistory.length > 0 && (
            <section>
              <h2 className="mb-4 flex items-center gap-2 text-lg font-extrabold">
                <History className="h-5 w-5 text-electric" /> Riwayat Nonton
              </h2>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {watchHistory.map((h) => (
                  <Link key={`${h.animeId}-${h.episodeId}`} to={`/nonton/${h.animeId}/${h.episodeId}`}
                    className="group flex items-center gap-3.5 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-3 transition hover:border-violet2/40 hover:bg-violet2/[0.06]">
                    <span className="relative h-14 w-24 shrink-0 overflow-hidden rounded-xl">
                      <PosterImage src={[h.cover, h.poster]} poster={{ type: 'anime', id: h.animeId, variant: 'cover' }} alt={h.title} className="h-full w-full object-cover" />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/35">
                        <Play className="h-5 w-5 fill-current text-white" />
                      </span>
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold group-hover:text-electric">{h.title}</span>
                      <span className="mt-0.5 block text-xs text-zinc-500">{h.episodeTitle} • {timeAgo(h.updatedAt)}</span>
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {readHistory.length > 0 && (
            <section>
              <h2 className="mb-4 flex items-center gap-2 text-lg font-extrabold">
                <BookOpen className="h-5 w-5 text-electric" /> Riwayat Baca
              </h2>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {readHistory.map((h) => (
                  <Link key={`${h.comicId}-${h.chapterId}`} to={`/baca/${h.comicId}/${h.chapterId}`}
                    className="group flex items-center gap-3.5 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-3 transition hover:border-violet2/40 hover:bg-violet2/[0.06]">
                    <span className="h-16 w-12 shrink-0 overflow-hidden rounded-xl">
                      <PosterImage src={[h.poster, h.cover]} poster={{ type: 'comic', id: h.comicId }} alt={h.title} className="h-full w-full object-cover" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold group-hover:text-electric">{h.title}</span>
                      <span className="mt-0.5 block text-xs text-zinc-500">
                        {h.chapterName}{h.progress ? ` • ${h.progress}%` : ''} • {timeAgo(h.updatedAt)}
                      </span>
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {recentlyViewed.length > 0 && (
            <section>
              <h2 className="mb-4 text-lg font-extrabold">Baru Dilihat</h2>
              <div className="flex flex-wrap gap-2">
                {recentlyViewed.map((v) => (
                  <Link key={`${v.kind}-${v.id}`} to={v.kind === 'anime' ? `/anime/${v.id}` : `/komik/${v.id}`}
                    className="rounded-full border border-white/[0.08] bg-white/[0.03] px-4 py-2 text-sm font-medium text-zinc-300 transition hover:border-violet2/60 hover:bg-violet2/15 hover:text-white active:scale-95">
                    {v.title}
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
