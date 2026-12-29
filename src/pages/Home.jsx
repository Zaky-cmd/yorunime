import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Clapperboard, Flame, History, Play, Sparkles, TrendingUp } from 'lucide-react';
import { api, cacheKey, peekCache } from '../services/api';
import { useApi } from '../hooks/useApi';
import { useLibrary } from '../context/LibraryContext';
import HeroBanner from '../components/HeroBanner';
import { AnimeCard, ComicCard, PosterImage } from '../components/Cards';
import { Carousel, LazySection, Reveal, SectionHeader } from '../components/Section';
import { EmptyState, ErrorState, HeroSkeleton, RowSkeleton } from '../components/States';
import { timeAgo } from '../utils/format';

const ANIME_SECTION_TITLES = {
  episode_baru: 'Episode Baru Rilis',
  trending: 'Lagi Trending',
  popular: 'Paling Populer',
  ongoing: 'Lagi Ongoing',
  completed: 'Udah Tamat, Maraton Yuk',
  upcoming: 'Segera Tayang',
  recommended: 'Rekomendasi Buat Lo',
  rekomendasi: 'Rekomendasi Buat Lo',
  latest: 'Anime Terbaru',
  terbaru: 'Anime Terbaru',
  movie: 'Movie Pilihan',
  latestEpisodes: 'Episode Baru Rilis',
  trendingToday: 'Lagi Trending',
  featured: 'Pilihan Buat Lo',
  popularWeekly: 'Populer Minggu Ini',
  movies: 'Movie Pilihan',
  popularAllTime: 'Paling Populer',
};
const COMIC_SECTION_TITLES = {
  trending: 'Komik Lagi Trending',
  popular: 'Komik Populer',
  hot: 'Komik Hot',
  rekomendasi: 'Rekomendasi Komik',
  recommended: 'Rekomendasi Komik',
  latest: 'Chapter Terbaru',
  terbaru: 'Chapter Terbaru',
  manga: 'Manga Terbaru',
  manhwa: 'Manhwa Terbaru',
  manhua: 'Manhua Terbaru',
};

const titleFor = (section, map, fallback) =>
  section.title || map[section.key] || `${fallback} ${section.key.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}`;

function ContinueRows() {
  const { watchHistory, readHistory } = useLibrary();
  // Satu entri terbaru per judul, urut terbaru dulu.
  const dedupeLatest = (list, key) => {
    const seen = new Set();
    return [...list]
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .filter((h) => !seen.has(h[key]) && seen.add(h[key]))
      .slice(0, 10);
  };
  const watching = dedupeLatest(watchHistory, 'animeId');
  const reading = dedupeLatest(readHistory, 'comicId');
  if (!watching.length && !reading.length) return null;

  return (
    <>
      {watching.length > 0 && (
        <Reveal className="mt-10">
          <SectionHeader title="Lanjut Nonton" subtitle="Terakhir lo tonton, tinggal gas lagi." icon={History} />
          <Carousel label="Lanjut nonton">
            {watching.map((h) => {
              const pct = h.duration ? Math.min(100, Math.round((h.position / h.duration) * 100)) : 0;
              return (
                <Link key={`${h.animeId}-${h.episodeId}`} to={`/nonton/${h.animeId}/${h.episodeId}`}
                  className="group w-[220px] shrink-0 snap-start sm:w-[260px]">
                  <div className="relative overflow-hidden rounded-2xl border border-white/[0.06] bg-panel lg:shadow-card">
                    <PosterImage src={[h.cover, h.poster]} alt={h.title} width={640} className="aspect-video w-full object-cover lg:transition lg:duration-500 lg:group-hover:scale-105" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 to-transparent" />
                    <span className="absolute bottom-3 left-3 flex h-10 w-10 items-center justify-center rounded-full bg-violet2 text-white shadow-glow transition group-hover:scale-110">
                      <Play className="ml-0.5 h-5 w-5 fill-current" />
                    </span>
                    <span className="absolute bottom-3 right-3 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold">
                      {h.episodeTitle}
                    </span>
                    {pct > 0 && (
                      <span className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
                        <span className="block h-full bg-violet2" style={{ width: `${pct}%` }} />
                      </span>
                    )}
                  </div>
                  <h3 className="mt-2 line-clamp-1 text-sm font-semibold group-hover:text-electric">{h.title}</h3>
                  <p className="text-xs text-zinc-500">{pct > 0 ? `${pct}% ditonton • ` : ''}{timeAgo(h.updatedAt)}</p>
                </Link>
              );
            })}
          </Carousel>
        </Reveal>
      )}
      {reading.length > 0 && (
        <Reveal className="mt-10">
          <SectionHeader title="Lanjut Baca" subtitle="Chapter terakhir yang lo buka." icon={BookOpen} />
          <Carousel label="Lanjut baca">
            {reading.map((h) => (
              <Link key={`${h.comicId}-${h.chapterId}`} to={`/baca/${h.comicId}/${h.chapterId}`}
                className="group w-[132px] shrink-0 snap-start sm:w-[156px]">
                <div className="relative overflow-hidden rounded-2xl border border-white/[0.06] bg-panel lg:shadow-card">
                  <PosterImage src={[h.poster, h.cover]} alt={h.title} className="aspect-[2/3] w-full object-cover lg:transition lg:duration-500 lg:group-hover:scale-105" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 to-transparent" />
                  <span className="absolute bottom-2 left-2 rounded-full bg-violet2/90 px-2 py-0.5 text-[11px] font-bold">
                    {h.chapterName}
                  </span>
                  {h.progress > 0 && (
                    <span className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
                      <span className="block h-full bg-violet2" style={{ width: `${Math.min(100, h.progress)}%` }} />
                    </span>
                  )}
                </div>
                <h3 className="mt-2 line-clamp-2 min-h-[2.5em] text-sm font-semibold leading-snug group-hover:text-electric">{h.title}</h3>
                <p className="text-xs text-zinc-500">{timeAgo(h.updatedAt)}</p>
              </Link>
            ))}
          </Carousel>
        </Reveal>
      )}
    </>
  );
}

const EXTRA_SECTIONS = [
  { key: 'terbaru', title: 'Anime Terbaru', to: '/anime?tab=terbaru' },
  { key: 'movie', title: 'Movie', to: '/anime?tab=movie' },
  { key: 'donghua', title: 'Donghua', to: '/anime?tab=donghua' },
  { key: 'batch', title: 'Batch Sekaligus Tamat', to: '/anime?tab=batch' },
  { key: 'live-action', title: 'Live Action', to: '/anime?tab=live-action' },
  { key: 'upcoming', title: 'Segera Tayang', to: '/anime?tab=upcoming' },
];

// Section endpoint tambahan: request baru jalan saat section mendekati
// viewport (LazySection menunda mount), jadi home tidak menembak semua
// endpoint sekaligus dan rate limit 30/menit tetap aman.
function ExtraAnimeSection({ section }) {
  const data = useApi(() => api.animeSection(section.key, 0), [section.key],
    { initial: peekCache(cacheKey('animeSection', section.key, 0)) });
  return (
    <>
      <SectionHeader title={section.title} icon={Clapperboard} to={section.to} />
      {data.loading && <RowSkeleton />}
      {data.error && !data.loading && <ErrorState onRetry={data.retry} message="Section ini belum bisa dimuat. Coba lagi bentar ya." />}
      {!data.loading && !data.error && data.data?.length === 0 && (
        <EmptyState message="Lagi kosong dari API-nya." />
      )}
      {data.data?.length > 0 && (
        <Carousel label={section.key}>
          {data.data.slice(0, 12).map((a) => <AnimeCard key={a.id} anime={a} />)}
        </Carousel>
      )}
    </>
  );
}

export default function Home() {
  const anime = useApi(() => api.animeHome(), [], { initial: peekCache(cacheKey('animeHome')) });
  const comic = useApi(() => api.comicHome(), [], { initial: peekCache(cacheKey('comicHome')) });
  const { settings } = useLibrary();

  const heroItems = useMemo(() => {
    const sections = anime.data?.sections || [];
    const pool = sections.flatMap((s) => s.items);
    const seen = new Set();
    return pool.filter((a) => a.cover && !seen.has(a.id) && seen.add(a.id)).slice(0, 6);
  }, [anime.data]);

  return (
    <div>
      {settings.displayName && (
        <p className="mb-4 text-sm text-zinc-400">
          Halo, <span className="font-bold text-white">{settings.displayName}</span> — mau nonton atau baca apa malam ini?
        </p>
      )}

      {anime.loading && <HeroSkeleton />}
      {anime.error && !anime.loading && (
        <ErrorState onRetry={anime.retry} message="Anime-nya belum bisa dimuat. Coba lagi, siapa tahu udah muncul." />
      )}
      {!anime.loading && heroItems.length > 0 && <HeroBanner items={heroItems} />}

      <ContinueRows />

      {anime.loading && (
        <div className="mt-12">
          <div className="skeleton mb-4 h-7 w-52 rounded" />
          <RowSkeleton />
        </div>
      )}
      {anime.data?.sections?.map((section, i) => (
        <LazySection key={section.key} className="mt-12" eager={i === 0}>
          <SectionHeader
            title={titleFor(section, ANIME_SECTION_TITLES, 'Anime')}
            subtitle={i === 0 && anime.data.day ? `Update hari ${anime.data.day.toLowerCase()}` : undefined}
            icon={i === 0 ? Flame : Clapperboard}
            to="/anime"
          />
          <Carousel label={section.key}>
            {section.items.slice(0, 12).map((a) => <AnimeCard key={a.id} anime={a} />)}
          </Carousel>
        </LazySection>
      ))}

      {EXTRA_SECTIONS.map((section) => (
        <LazySection key={section.key} className="mt-12">
          <ExtraAnimeSection section={section} />
        </LazySection>
      ))}

      {comic.loading && (
        <div className="mt-12">
          <div className="skeleton mb-4 h-7 w-52 rounded" />
          <RowSkeleton />
        </div>
      )}
      {comic.error && !comic.loading && (
        <div className="mt-12">
          <SectionHeader title="Komik" icon={BookOpen} to="/komik" />
          <ErrorState onRetry={comic.retry} message="Komiknya belum bisa dimuat. Coba lagi bentar ya." />
        </div>
      )}
      {comic.data?.sections?.map((section, i) => (
        <LazySection key={section.key} className="mt-12">
          <SectionHeader
            title={titleFor(section, COMIC_SECTION_TITLES, 'Komik')}
            icon={i === 0 ? TrendingUp : Sparkles}
            to="/komik"
          />
          <Carousel label={section.key}>
            {section.items.slice(0, 12).map((c) => <ComicCard key={c.id} comic={c} />)}
          </Carousel>
        </LazySection>
      ))}
    </div>
  );
}
