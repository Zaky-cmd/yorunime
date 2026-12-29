import { memo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, BookmarkCheck, BookOpen, Eye, ImageOff, Play, Star } from 'lucide-react';
import { compact, statusLabel } from '../utils/format';
import { useLibrary } from '../context/LibraryContext';
import SafeImage from './SafeImage';
import { api } from '../services/api';

export function PosterImage({ src, poster = null, alt, className = '', width = 360, quality = 78 }) {
  return (
    <SafeImage
      src={src}
      poster={poster}
      alt={alt}
      className={className}
      width={width}
      quality={quality}
      fallback={(
        <div className={`flex items-center justify-center bg-gradient-to-br from-panel to-coal text-zinc-600 ${className}`}>
          <ImageOff className="h-8 w-8" />
        </div>
      )}
    />
  );
}

function BookmarkButton({ item }) {
  const { isBookmarked, toggleBookmark } = useLibrary();
  const saved = isBookmarked(item.kind, item.id);
  return (
    <button
      type="button"
      aria-label={saved ? 'Hapus dari Koleksi Gue' : 'Tambahin ke favorit'}
      title={saved ? 'Hapus dari Koleksi Gue' : 'Tambahin ke favorit'}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggleBookmark(item); }}
      className={`absolute right-2 top-2 z-10 flex h-8 w-8 items-center justify-center rounded-full transition active:scale-90 ${
        saved ? 'bg-violet2 text-white shadow-glow' : 'bg-black/55 text-white opacity-0 hover:bg-violet2 group-hover:opacity-100 focus:opacity-100 max-lg:opacity-100'
      }`}
    >
      {saved ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
    </button>
  );
}

export const AnimeCard = memo(function AnimeCard({ anime, fluid = false }) {
  const views = compact(anime.views);
  return (
    <div className={`${fluid ? '' : 'w-[132px] shrink-0 snap-start sm:w-[156px] lg:w-[172px]'} lg:transition-transform lg:duration-200 lg:hover:-translate-y-1`}>
      <Link to={`/anime/${anime.id}`} state={{ anime }} className="group block" aria-label={anime.title}
        onPointerDown={() => { api.prefetchAnimeDetail(anime.id); import('../pages/AnimeDetail').catch(() => {}); }}>
        <div className="relative overflow-hidden rounded-2xl border border-white/[0.06] bg-panel lg:shadow-card">
          <PosterImage src={[anime.poster, anime.cover]} poster={{ type: 'anime', id: anime.id }} alt={anime.title}
            className="aspect-[2/3] w-full object-cover lg:transition-transform lg:duration-500 lg:group-hover:scale-[1.07]" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent opacity-90" />
          <BookmarkButton item={anime} />
          {anime.latestEpisode && (
            <span className="absolute left-2 top-2 rounded-full bg-violet2/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
              {anime.latestEpisode}
            </span>
          )}
          <span className="absolute bottom-2 left-2 flex items-center gap-1.5 text-[11px] font-medium text-zinc-200">
            {anime.type && <span className="rounded bg-white/15 px-1.5 py-0.5">{anime.type}</span>}
            {views && <span className="flex items-center gap-1"><Eye className="h-3 w-3" />{views}</span>}
          </span>
          <span className="absolute bottom-2 right-2 flex h-9 w-9 items-center justify-center rounded-full bg-violet2 text-white opacity-0 shadow-glow transition duration-300 group-hover:opacity-100">
            <Play className="ml-0.5 h-4 w-4 fill-current" />
          </span>
        </div>
        <h3 className="mt-2 line-clamp-2 min-h-[2.5em] text-sm font-semibold leading-snug text-zinc-100 group-hover:text-electric">
          {anime.title}
        </h3>
        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-500">
          {anime.year && <span>{anime.year}</span>}
          {statusLabel(anime.status) && <span className="text-zinc-600">• {statusLabel(anime.status)}</span>}
          {anime.genres?.[0] && <span className="truncate text-zinc-600">• {anime.genres[0]}</span>}
        </p>
      </Link>
    </div>
  );
});

export const ComicCard = memo(function ComicCard({ comic, fluid = false }) {
  const views = compact(comic.views);
  return (
    <div className={`${fluid ? '' : 'w-[132px] shrink-0 snap-start sm:w-[156px] lg:w-[172px]'} lg:transition-transform lg:duration-200 lg:hover:-translate-y-1`}>
      <Link to={`/komik/${comic.id}`} state={{ comic }} className="group block" aria-label={comic.title}
        onPointerDown={() => { api.prefetchComic(comic.id); import('../pages/ComicDetail').catch(() => {}); }}>
        <div className="relative overflow-hidden rounded-2xl border border-white/[0.06] bg-panel lg:shadow-card">
          <PosterImage src={[comic.poster, comic.cover]} poster={{ type: 'comic', id: comic.id }} alt={comic.title}
            className="aspect-[2/3] w-full object-cover lg:transition-transform lg:duration-500 lg:group-hover:scale-[1.07]" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent opacity-90" />
          <BookmarkButton item={comic} />
          {comic.type && (
            <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-electric">
              {comic.type}
            </span>
          )}
          <span className="absolute bottom-2 left-2 flex items-center gap-1.5 text-[11px] font-medium text-zinc-200">
            {comic.score && (
              <span className="flex items-center gap-1 rounded bg-black/50 px-1.5 py-0.5">
                <Star className="h-3 w-3 fill-amber-400 text-amber-400" />{comic.score}
              </span>
            )}
            {views && <span className="flex items-center gap-1"><Eye className="h-3 w-3" />{views}</span>}
          </span>
          <span className="absolute bottom-2 right-2 flex h-9 w-9 items-center justify-center rounded-full bg-violet2 text-white opacity-0 shadow-glow transition duration-300 group-hover:opacity-100">
            <BookOpen className="h-4 w-4" />
          </span>
        </div>
        <h3 className="mt-2 line-clamp-2 min-h-[2.5em] text-sm font-semibold leading-snug text-zinc-100 group-hover:text-electric">
          {comic.title}
        </h3>
        <p className="mt-0.5 truncate text-xs text-zinc-500">
          {comic.latestChapter?.name || comic.updateDate || comic.genres?.[0] || 'Komik'}
          {comic.updateDate && comic.latestChapter ? <span className="text-zinc-600"> • {comic.updateDate}</span> : null}
        </p>
      </Link>
    </div>
  );
});
