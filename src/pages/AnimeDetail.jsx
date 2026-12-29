import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowDownWideNarrow, ArrowUpNarrowWide, Bookmark, BookmarkCheck, Building2,
  CalendarDays, ChevronLeft, Eye, Heart, Play, Search,
} from 'lucide-react';
import { api, cacheKey, peekCache } from '../services/api';
import { useApi } from '../hooks/useApi';
import { useLibrary } from '../context/LibraryContext';
import { PosterImage } from '../components/Cards';
import SafeImage from '../components/SafeImage';
import { EmptyState, ErrorState } from '../components/States';
import { compact, statusLabel } from '../utils/format';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

export default function AnimeDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const fallbackAnime = location.state?.anime?.id === String(id) ? location.state.anime : null;
  const { isBookmarked, toggleBookmark, recordView, watchHistory } = useLibrary();
  const [desc, setDesc] = useState(true);
  const [epQuery, setEpQuery] = useState('');
  const [visible, setVisible] = useState(60);

  const detail = useApi(() => api.animeDetail(id), [id], { initial: peekCache(cacheKey('animeDetail', id)) });
  const anime = detail.data?.anime || fallbackAnime;
  const episodes = useMemo(() => detail.data?.episodes || [], [detail.data]);

  const lastWatched = watchHistory.find((h) => h.animeId === String(id));
  useDocumentTitle(anime?.title);
  useEffect(() => { if (anime) recordView(anime); }, [anime, recordView]);
  useEffect(() => { setVisible(60); setEpQuery(''); }, [id]);
  useEffect(() => {
    const target = lastWatched?.episodeId || episodes[0]?.id;
    if (!target) return undefined;
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 800));
    const handle = idle(() => { import('./Watch').catch(() => {}); });
    return () => { if (window.cancelIdleCallback) window.cancelIdleCallback(handle); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [episodes.length, lastWatched?.episodeId]);

  const shownEpisodes = useMemo(() => {
    let list = desc ? [...episodes].reverse() : episodes;
    if (epQuery.trim()) {
      const q = epQuery.trim().toLowerCase();
      list = list.filter((e) => e.title.toLowerCase().includes(q) || String(e.index) === q);
    }
    return list;
  }, [episodes, desc, epQuery]);

  if (detail.loading && !anime) {
    return (
      <div>
        <div className="skeleton h-[46vh] min-h-[320px] rounded-3xl" />
        <div className="skeleton mt-6 h-8 w-2/3 rounded" />
        <div className="skeleton mt-3 h-4 w-full rounded" />
        <div className="skeleton mt-2 h-4 w-4/5 rounded" />
      </div>
    );
  }
  if (!anime) return <ErrorState onRetry={detail.retry} message="Detail anime-nya belum bisa dimuat. Coba lagi ya." />;

  const saved = isBookmarked('anime', anime.id);
  const firstEpisode = episodes[0];

  return (
    <div>
      <button onClick={() => navigate(-1)}
        className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-zinc-400 transition hover:text-white">
        <ChevronLeft className="h-4 w-4" /> Kembali
      </button>

      <section className="relative overflow-hidden rounded-3xl border border-white/[0.07] shadow-card">
        <SafeImage src={[anime.cover, anime.poster]} alt="" loading="eager" width={960}
          className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/70 to-ink/25" />
        <div className="relative flex flex-col gap-5 p-5 pt-28 sm:p-8 sm:pt-36 md:flex-row md:items-end">
          <div className="anim-fade-up w-36 shrink-0 overflow-hidden rounded-2xl border border-white/15 shadow-card sm:w-44">
            <PosterImage src={[anime.poster, anime.cover]} alt={anime.title} className="aspect-[2/3] w-full object-cover" width={400} />
          </div>
          <div className="anim-fade-up min-w-0">
            <h1 className="text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">{anime.title}</h1>
            {anime.altTitle && anime.altTitle !== anime.title && (
              <p className="mt-1 text-sm text-zinc-400">{anime.altTitle}</p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-zinc-300">
              {anime.type && <span className="rounded-md bg-white/12 px-2 py-0.5 font-semibold">{anime.type}</span>}
              {statusLabel(anime.status) && <span className="font-semibold text-electric">{statusLabel(anime.status)}</span>}
              {anime.year && <span className="flex items-center gap-1"><CalendarDays className="h-4 w-4" />{anime.year}</span>}
              {anime.studio && <span className="flex items-center gap-1"><Building2 className="h-4 w-4" />{anime.studio}</span>}
              {compact(anime.views) && <span className="flex items-center gap-1"><Eye className="h-4 w-4" />{compact(anime.views)}</span>}
              {compact(anime.favorites) && <span className="flex items-center gap-1"><Heart className="h-4 w-4 text-rose-400" />{compact(anime.favorites)}</span>}
            </div>
            {anime.genres.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {anime.genres.map((g) => (
                  <Link key={g} to={`/anime?q=${encodeURIComponent(g)}`}
                    className="rounded-full border border-white/15 bg-black/35 px-3 py-1 text-xs font-semibold text-zinc-200 transition hover:border-violet2/60 hover:bg-violet2/25">
                    {g}
                  </Link>
                ))}
              </div>
            )}
            <div className="mt-5 flex flex-wrap gap-3">
              {lastWatched ? (
                <Link to={`/nonton/${anime.id}/${lastWatched.episodeId}`}
                  onPointerDown={() => import('./Watch').catch(() => {})}
                  className="inline-flex items-center gap-2 rounded-full bg-violet2 px-6 py-3 text-sm font-bold text-white shadow-glow transition hover:bg-violet-500 active:scale-95">
                  <Play className="h-5 w-5 fill-current" /> Lanjut {lastWatched.episodeTitle}
                </Link>
              ) : detail.loading ? (
                <span className="skeleton inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-bold text-zinc-400">
                  <Play className="h-5 w-5" /> Lagi nyiapin episode…
                </span>
              ) : firstEpisode ? (
                <Link to={`/nonton/${anime.id}/${firstEpisode.id}`}
                  onPointerDown={() => import('./Watch').catch(() => {})}
                  className="inline-flex items-center gap-2 rounded-full bg-violet2 px-6 py-3 text-sm font-bold text-white shadow-glow transition hover:bg-violet-500 active:scale-95">
                  <Play className="h-5 w-5 fill-current" /> Gas Nonton!
                </Link>
              ) : null}
              <button onClick={() => toggleBookmark(anime)}
                className={`glass inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-semibold transition active:scale-95 ${saved ? 'text-electric' : 'text-white hover:bg-white/10'}`}>
                {saved ? <BookmarkCheck className="h-5 w-5" /> : <Bookmark className="h-5 w-5" />}
                {saved ? 'Di Koleksi Gue' : 'Tambahin ke favorit'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {anime.synopsis && (
        <section className="mt-8 max-w-3xl">
          <h2 className="text-lg font-extrabold">Sinopsis</h2>
          <p className="mt-2 leading-relaxed text-zinc-300">{anime.synopsis}</p>
          {(anime.airedStart || anime.day) && (
            <p className="mt-3 text-sm text-zinc-500">
              {anime.airedStart && <>Mulai tayang {anime.airedStart}. </>}
              {anime.day && <>Jadwal update: {anime.day.toLowerCase()}.</>}
            </p>
          )}
        </section>
      )}

      <section className="mt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold">
            Daftar Episode{' '}
            <span className="ml-1 text-sm font-semibold text-zinc-500">
              {detail.loading && episodes.length === 0 ? '(lagi dimuat…)' : `(${detail.data?.episodeTotal ?? episodes.length} episode)`}
            </span>
          </h2>
          <div className="flex items-center gap-2">
            <label className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input value={epQuery} onChange={(e) => setEpQuery(e.target.value)} placeholder="Cari episode…"
                aria-label="Cari episode"
                className="w-40 rounded-full border border-white/[0.08] bg-panel py-2 pl-9 pr-3 text-sm outline-none transition placeholder:text-zinc-600 focus:border-violet2/60 sm:w-52" />
            </label>
            <button onClick={() => setDesc((d) => !d)}
              className="glass flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold text-zinc-200 transition hover:bg-white/10 active:scale-95"
              aria-label="Ubah urutan episode">
              {desc ? <ArrowDownWideNarrow className="h-4 w-4" /> : <ArrowUpNarrowWide className="h-4 w-4" />}
              {desc ? 'Terbaru' : 'Terlama'}
            </button>
          </div>
        </div>

        {episodes.length === 0 && detail.loading ? (
          <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3" aria-label="Lagi memuat episode">
            {Array.from({ length: 6 }).map((_, i) => <div key={i} className="skeleton h-[68px] rounded-2xl" />)}
          </div>
        ) : episodes.length === 0 && detail.error ? (
          <div className="mt-5"><ErrorState onRetry={detail.retry} message="Daftar episodenya belum bisa dimuat. Coba lagi ya." /></div>
        ) : episodes.length === 0 ? (
          <div className="mt-5"><EmptyState title="Belum ada episode" message="Yah, episodenya belum tersedia. Coba lagi nanti ya." /></div>
        ) : shownEpisodes.length === 0 ? (
          <div className="mt-5"><EmptyState message="Episode yang lo cari nggak ketemu." /></div>
        ) : (
          <>
            <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
              {shownEpisodes.slice(0, visible).map((ep) => {
                const watched = watchHistory.some((h) => h.animeId === anime.id && h.episodeId === ep.id);
                return (
                  <Link key={ep.id} to={`/nonton/${anime.id}/${ep.id}`}
                    onPointerDown={() => { import('./Watch').catch(() => {}); }}
                    className={`group flex items-center gap-3.5 rounded-2xl border p-3 transition active:scale-[0.99] ${
                      watched ? 'border-violet2/35 bg-violet2/[0.08]' : 'border-white/[0.06] bg-white/[0.02] hover:border-violet2/40 hover:bg-violet2/[0.06]'
                    }`}>
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet2/15 font-extrabold text-electric transition group-hover:bg-violet2 group-hover:text-white">
                      {ep.index || <Play className="h-5 w-5" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 font-semibold">
                        <span className="truncate">{ep.title}</span>
                        {ep.isNew && <span className="shrink-0 rounded-full bg-rose-500 px-1.5 py-px text-[10px] font-bold uppercase">Baru</span>}
                      </span>
                      <span className="mt-0.5 block text-xs text-zinc-500">
                        {[ep.date, compact(ep.views) && `${compact(ep.views)} ditonton`, watched && 'Udah ditonton'].filter(Boolean).join(' • ')}
                      </span>
                    </span>
                    <Play className="h-5 w-5 shrink-0 text-zinc-600 transition group-hover:text-electric" />
                  </Link>
                );
              })}
            </div>
            {visible < shownEpisodes.length && (
              <div className="mt-7 text-center">
                <button onClick={() => setVisible((v) => v + 60)}
                  className="rounded-full border border-violet2/40 bg-violet2/10 px-6 py-2.5 text-sm font-bold text-electric transition hover:bg-violet2 hover:text-white active:scale-95">
                  Tampilkan episode lainnya ({shownEpisodes.length - visible} lagi)
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
