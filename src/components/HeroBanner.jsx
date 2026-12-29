import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, BookmarkCheck, CalendarDays, ChevronLeft, ChevronRight, Eye, Info, Play } from 'lucide-react';
import { compact, statusLabel, truncate } from '../utils/format';
import { useLibrary } from '../context/LibraryContext';
import { useReducedMotion } from '../hooks/useApi';
import SafeImage, { preferredImageUrl } from './SafeImage';
import { api } from '../services/api';

export default function HeroBanner({ items }) {
  const [index, setIndex] = useState(0);
  const reduced = useReducedMotion();
  const { isBookmarked, toggleBookmark } = useLibrary();
  const slides = items.slice(0, 6);
  const current = slides[index % Math.max(slides.length, 1)];

  useEffect(() => {
    if (reduced || slides.length < 2) return undefined;
    const t = setInterval(() => setIndex((i) => (i + 1) % slides.length), 7000);
    return () => clearInterval(t);
  }, [reduced, slides.length]);

  useEffect(() => {
    const next = slides[(index + 1) % Math.max(slides.length, 1)];
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 600));
    const handle = idle(() => {
      if (next?.cover) { const img = new Image(); img.src = preferredImageUrl(next.cover); }
      if (current?.id) api.prefetchAnimeDetail(current.id);
    });
    return () => { if (window.cancelIdleCallback) window.cancelIdleCallback(handle); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  if (!current) return null;
  const saved = isBookmarked('anime', current.id);

  return (
    <section className="relative overflow-hidden rounded-3xl border border-white/[0.07] shadow-card" aria-label="Anime pilihan">
      <div className="relative h-[58vh] min-h-[400px] lg:h-[64vh]">
        <div key={current.id} className="anim-hero absolute inset-0">
          <SafeImage src={[current.cover, current.poster]} poster={{ type: 'anime', id: current.id, variant: 'cover' }} alt="" loading="eager" width={960}
            className="h-full w-full object-cover" />
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/45 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-r from-ink/90 via-ink/30 to-transparent" />

        <div className="absolute inset-x-0 bottom-0 flex items-end gap-5 p-5 sm:p-8">
          <div
            key={`poster-${current.id}`}
            className="anim-fade-up hidden w-36 shrink-0 overflow-hidden rounded-2xl border border-white/15 shadow-card md:block lg:w-44"
          >
            <SafeImage src={[current.poster, current.cover]} poster={{ type: 'anime', id: current.id }} alt={current.title} loading="eager" width={360}
              className="aspect-[2/3] w-full object-cover" />
          </div>
          <div key={current.id} className="anim-fade-up min-w-0 max-w-2xl">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-violet2/90 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-white shadow-glow">
                Lagi Trending
              </span>
              <h1 className="mt-3 text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl lg:text-5xl">
                {current.title}
              </h1>
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-zinc-300">
                {current.type && <span className="rounded-md bg-white/12 px-2 py-0.5 font-semibold">{current.type}</span>}
                {statusLabel(current.status) && <span>{statusLabel(current.status)}</span>}
                {current.year && <span className="flex items-center gap-1"><CalendarDays className="h-4 w-4" />{current.year}</span>}
                {compact(current.views) && <span className="flex items-center gap-1"><Eye className="h-4 w-4" />{`${compact(current.views)} ditonton`}</span>}
                {current.latestEpisode && <span className="font-semibold text-electric">{current.latestEpisode}</span>}
              </div>
              {current.genres?.length > 0 && (
                <p className="mt-2 text-sm text-zinc-400">{current.genres.slice(0, 5).join(' • ')}</p>
              )}
              {current.synopsis && (
                <p className="mt-2 hidden max-w-xl text-sm leading-relaxed text-zinc-300 sm:line-clamp-3">
                  {truncate(current.synopsis, 260)}
                </p>
              )}
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <Link to={`/anime/${current.id}`} state={{ anime: current }}
                  onPointerDown={() => api.prefetchAnimeDetail(current.id)}
                  className="inline-flex items-center gap-2 rounded-full bg-violet2 px-6 py-3 text-sm font-bold text-white shadow-glow transition hover:bg-violet-500 active:scale-95">
                  <Play className="h-5 w-5 fill-current" /> Gas Nonton!
                </Link>
                <Link to={`/anime/${current.id}`} state={{ anime: current }}
                  onPointerDown={() => api.prefetchAnimeDetail(current.id)}
                  className="glass inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10 active:scale-95">
                  <Info className="h-5 w-5" /> Detail
                </Link>
                <button onClick={() => toggleBookmark(current)} aria-label="Tambahin ke favorit"
                  className={`glass flex h-11 w-11 items-center justify-center rounded-full transition active:scale-90 ${saved ? 'text-electric' : 'text-white hover:bg-white/10'}`}>
                  {saved ? <BookmarkCheck className="h-5 w-5" /> : <Bookmark className="h-5 w-5" />}
                </button>
              </div>
          </div>
        </div>

        {slides.length > 1 && (
          <>
            <div className="absolute right-5 top-5 flex gap-2">
              <button aria-label="Sebelumnya" onClick={() => setIndex((index - 1 + slides.length) % slides.length)}
                className="glass flex h-9 w-9 items-center justify-center rounded-full text-white transition hover:bg-violet2 active:scale-90">
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button aria-label="Berikutnya" onClick={() => setIndex((index + 1) % slides.length)}
                className="glass flex h-9 w-9 items-center justify-center rounded-full text-white transition hover:bg-violet2 active:scale-90">
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>
            <div className="absolute bottom-5 right-5 hidden gap-1.5 sm:flex">
              {slides.map((s, i) => (
                <button key={s.id} aria-label={`Slide ${i + 1}`} onClick={() => setIndex(i)}
                  className={`h-1.5 rounded-full transition-all duration-300 ${i === index ? 'w-7 bg-violet2' : 'w-2.5 bg-white/35 hover:bg-white/60'}`} />
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
