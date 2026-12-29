import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BookOpen, Flame, Library, Search, Sparkles, TrendingUp } from 'lucide-react';
import { api } from '../services/api';
import { useApi, useDebouncedValue } from '../hooks/useApi';
import { ComicCard } from '../components/Cards';
import { Carousel, Reveal, SectionHeader } from '../components/Section';
import { EmptyState, ErrorState, PosterSkeleton, RowSkeleton } from '../components/States';

const TABS = [
  { id: 'semua', label: 'Semua', icon: Library },
  { id: 'manga', label: 'Manga', icon: BookOpen },
  { id: 'manhwa', label: 'Manhwa', icon: BookOpen },
  { id: 'manhua', label: 'Manhua', icon: BookOpen },
  { id: 'hot', label: 'Hot', icon: Flame },
  { id: 'populer', label: 'Populer', icon: TrendingUp },
  { id: 'rekomendasi', label: 'Rekomendasi', icon: Sparkles },
];

export default function Comic() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'semua';
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, 450);
  const [page, setPage] = useState(1);
  const [items, setItems] = useState([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);

  const home = useApi(() => api.comicHome(), []);

  const fetchTab = useCallback(async (p) => {
    if (debouncedQuery.trim()) return api.comicSearch(debouncedQuery.trim());
    switch (tab) {
      case 'manga': case 'manhwa': case 'manhua': return api.comicLatest(tab);
      case 'hot': return api.comicHot();
      case 'populer': return api.comicPopular();
      case 'rekomendasi': return api.comicRecommended();
      default: return api.comicList(p);
    }
  }, [tab, debouncedQuery]);

  const list = useApi(() => fetchTab(1), [fetchTab]);
  const paginated = tab === 'semua' && !debouncedQuery.trim();

  useEffect(() => {
    if (list.data) {
      setItems(list.data);
      setPage(1);
      setHasMore(paginated && list.data.length >= 12);
    }
  }, [list.data, paginated]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const next = await api.comicList(page + 1);
      const fresh = next.filter((c) => !items.some((i) => i.id === c.id));
      setItems((prev) => [...prev, ...fresh]);
      setPage(page + 1);
      setHasMore(next.length >= 12 && fresh.length > 0);
    } catch {
      setHasMore(false);
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div>
      <h1 className="flex items-center gap-2.5 text-2xl font-extrabold tracking-tight sm:text-3xl">
        <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-violet2/15 text-electric">
          <BookOpen className="h-5 w-5" />
        </span>
        Komik
      </h1>
      <p className="mt-1 text-sm text-zinc-500">Manga, manhwa, manhua — chapter segar tiap hari.</p>

      <div className="relative mt-6 max-w-xl">
        <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-zinc-500" />
        <input value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari komik… misalnya Solo Leveling" aria-label="Cari komik"
          className="glass w-full rounded-2xl py-3 pl-12 pr-4 text-sm outline-none transition placeholder:text-zinc-600 focus:border-violet2/60 focus:ring-2 focus:ring-violet2/25" />
      </div>

      {!debouncedQuery.trim() && home.data?.sections?.slice(0, 2).map((section) => (
        <Reveal key={section.key} className="mt-10">
          <SectionHeader title={section.title || 'Lagi Trending'} icon={TrendingUp} />
          <Carousel label={section.key}>
            {section.items.slice(0, 18).map((c) => <ComicCard key={c.id} comic={c} />)}
          </Carousel>
        </Reveal>
      ))}
      {!debouncedQuery.trim() && home.loading && (
        <div className="mt-10"><RowSkeleton /></div>
      )}

      <div className="no-scrollbar -mx-4 mt-10 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" role="tablist" aria-label="Kategori komik">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button key={id} role="tab" aria-selected={tab === id}
            onClick={() => setParams(id === 'semua' ? {} : { tab: id })}
            className={`flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition active:scale-95 ${
              tab === id && !debouncedQuery.trim()
                ? 'bg-violet2 text-white shadow-glow'
                : 'border border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:text-white'
            }`}>
            <Icon className="h-4 w-4" /> {label}
          </button>
        ))}
      </div>

      <h2 className="mb-4 mt-7 text-lg font-extrabold">
        {debouncedQuery.trim()
          ? `Hasil buat “${debouncedQuery.trim()}”`
          : tab === 'semua' ? 'Semua Komik' : `${TABS.find((t) => t.id === tab)?.label} Terbaru`}
      </h2>

      {list.loading && <PosterSkeleton count={14} />}
      {list.error && !list.loading && <ErrorState onRetry={list.retry} message="Komiknya belum bisa dimuat. Coba lagi bentar ya." />}
      {!list.loading && !list.error && items.length === 0 && (
        <EmptyState message="Belum nemu komik yang cocok. Coba kata kunci lain ya." />
      )}
      {!list.loading && items.length > 0 && (
        <>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7">
            {items.map((c) => <ComicCard key={c.id} comic={c} fluid />)}
          </div>
          {hasMore && (
            <div className="mt-10 text-center">
              <button onClick={loadMore} disabled={loadingMore}
                className="rounded-full border border-violet2/40 bg-violet2/10 px-7 py-3 text-sm font-bold text-electric transition hover:bg-violet2 hover:text-white active:scale-95 disabled:opacity-50">
                {loadingMore ? 'Lagi dimuat…' : 'Muat Lebih Banyak'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
