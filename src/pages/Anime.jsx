import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarDays, ChevronDown, Clapperboard, Compass, RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import { api } from '../services/api';
import { useApi, useDebouncedValue } from '../hooks/useApi';
import { AnimeCard } from '../components/Cards';
import { EmptyState, ErrorState, PosterSkeleton } from '../components/States';

const DAYS = ['SEMUA', 'SENIN', 'SELASA', 'RABU', 'KAMIS', 'JUMAT', 'SABTU', 'MINGGU'];
const CATEGORIES = [
  { id: 'jelajah', label: 'Jelajah' },
  { id: 'terbaru', label: 'Terbaru' },
  { id: 'movie', label: 'Movie' },
  { id: 'donghua', label: 'Donghua' },
  { id: 'batch', label: 'Batch' },
  { id: 'live-action', label: 'Live Action' },
  { id: 'tokusatsu', label: 'Tokusatsu' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'jadwal', label: 'Jadwal' },
];
const SORTS = [
  { value: 'views', label: 'Paling ditonton' },
  { value: 'favorites', label: 'Paling difavoritkan' },
  { value: 'latest', label: 'Terbaru' },
  { value: 'title', label: 'Judul A–Z' },
];

function Select({ label, value, onChange, options, placeholder }) {
  return (
    <label className="relative block">
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} title={label}
        className="w-full appearance-none truncate rounded-2xl border border-white/[0.08] bg-panel py-2.5 pl-3.5 pr-9 text-sm font-medium text-zinc-200 outline-none transition focus:border-violet2/60">
        <option value="">{placeholder}</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
    </label>
  );
}

export default function Anime() {
  const [params, setParams] = useSearchParams();
  // Tab aktif dari state lokal (satu saja, langsung berubah saat diklik
  // walau data tab baru masih loading), URL mengikuti.
  const [tab, setTabState] = useState(params.get('tab') || 'jelajah');
  const [query, setQuery] = useState(params.get('q') || '');
  const debouncedQuery = useDebouncedValue(query, 450);
  const [genre, setGenre] = useState(params.get('genre') || '');
  const [studio, setStudio] = useState('');
  const [year, setYear] = useState('');
  const [type, setType] = useState('');
  const [season, setSeason] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('popular');
  const [page, setPage] = useState(0);
  const [items, setItems] = useState([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const todayName = ['MINGGU', 'SENIN', 'SELASA', 'RABU', 'KAMIS', 'JUMAT', 'SABTU'][new Date().getDay()];
  const [day, setDay] = useState(todayName);

  const genres = useApi(() => api.animeGenres(), []);
  const studios = useApi(() => api.animeStudios(), []);
  const years = useApi(() => api.animeYears(), []);
  const types = useApi(() => api.animeTypes(), []);
  const statuses = useApi(() => api.animeStatuses(), []);
  const orders = useApi(() => api.animeOrders(), []);
  const suggestions = useApi(
    () => (tab === 'jelajah' && debouncedQuery.trim().length >= 2 ? api.animeSuggest(debouncedQuery) : Promise.resolve([])),
    [tab, debouncedQuery],
  );
  const schedule = useApi(() => (tab === 'jadwal' ? api.animeSchedule(day) : Promise.resolve(null)), [tab, day]);

  const fetchPage = useCallback(async (p) => {
    if (tab !== 'jelajah' && tab !== 'jadwal') return api.animeSection(tab, p);
    // Prioritas filter paling spesifik; sisanya diterapkan API search bila memungkinkan.
    if (status) return api.animeByStatus(status, p);
    if (studio) return api.animeByStudio(studio, p);
    if (year) return api.animeByYear(year, season, p);
    if (type) return api.animeByType(type, p);
    if (genre && !debouncedQuery) return api.animeByGenre(genre, p);
    return api.animeSearch({ q: debouncedQuery, genre, sort, page: p });
  }, [tab, status, studio, year, season, type, genre, debouncedQuery, sort]);

  const list = useApi(() => fetchPage(0), [fetchPage]);

  useEffect(() => {
    if (list.data) {
      setItems(list.data);
      setPage(0);
      setHasMore(list.data.length >= 12);
    }
  }, [list.data]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const next = await fetchPage(page + 1);
      const fresh = next.filter((a) => !items.some((i) => i.id === a.id));
      setItems((prev) => [...prev, ...fresh]);
      setPage(page + 1);
      setHasMore(next.length >= 12 && fresh.length > 0);
    } catch {
      setHasMore(false);
    } finally {
      setLoadingMore(false);
    }
  };

  const resetFilters = () => {
    setQuery(''); setGenre(''); setStudio(''); setYear(''); setType(''); setSeason(''); setStatus(''); setSort('popular');
  };
  const hasFilters = query || genre || studio || year || type || season || status;

  const genreGroups = useMemo(() => {
    const groups = {};
    (genres.data || []).forEach((g) => { (groups[g.group] ||= []).push(g); });
    return groups;
  }, [genres.data]);

  const setTab = (t) => { setTabState(t); setParams(t === 'jelajah' ? {} : { tab: t }); };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-extrabold tracking-tight sm:text-3xl">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-violet2/15 text-electric">
              <Clapperboard className="h-5 w-5" />
            </span>
            Anime
          </h1>
          <p className="mt-1 text-sm text-zinc-500">Cari anime favorit lo, filter sesuka hati.</p>
        </div>
        <div className="glass no-scrollbar -mx-4 flex max-w-full gap-1 overflow-x-auto rounded-full p-1 sm:mx-0" role="tablist" aria-label="Kategori anime">
          {CATEGORIES.map(({ id, label }) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition ${tab === id ? 'bg-violet2 text-white shadow-glow' : 'text-zinc-400 hover:text-white'}`}>
              {id === 'jelajah' ? <Compass className="h-4 w-4" /> : id === 'jadwal' ? <CalendarDays className="h-4 w-4" /> : null} {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'jadwal' ? (
        <div className="mt-7">
          <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
            {DAYS.map((d) => (
              <button key={d} type="button" onClick={() => setDay(d)} aria-pressed={day === d}
                className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold capitalize transition active:scale-95 ${
                  day === d ? 'bg-violet2 text-white shadow-glow' : 'border border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:text-white'
                }`}>
                {d.toLowerCase()}{d === todayName ? ' (hari ini)' : ''}
              </button>
            ))}
          </div>
          {schedule.loading && <div className="mt-8"><PosterSkeleton count={12} /></div>}
          {schedule.error && !schedule.loading && <div className="mt-8"><ErrorState onRetry={schedule.retry} /></div>}
          {schedule.data?.map((group) => (
            <section key={group.day} className="mt-10">
              <h2 className="mb-4 text-lg font-extrabold capitalize">
                {group.day.toLowerCase()}{group.day === todayName && <span className="ml-2 rounded-full bg-violet2 px-2.5 py-0.5 align-middle text-[11px] font-bold uppercase tracking-wide text-white">Hari ini</span>}
              </h2>
              {group.items.length ? (
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7">
                  {group.items.map((a) => <AnimeCard key={a.id} anime={a} fluid />)}
                </div>
              ) : (
                <EmptyState title="Kosong nih" message="Belum ada jadwal tayang di hari ini." />
              )}
            </section>
          ))}
        </div>
      ) : (
        <>
          <div className="glass mt-7 rounded-3xl p-4 sm:p-5">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-zinc-500" />
              <input
                value={query} onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari Anime… misalnya Naruto"
                aria-label="Cari anime"
                className="w-full rounded-2xl border border-white/[0.08] bg-ink/60 py-3 pl-12 pr-4 text-sm outline-none transition placeholder:text-zinc-600 focus:border-violet2/60 focus:ring-2 focus:ring-violet2/25"
              />
            </div>
            {tab === 'jelajah' && suggestions.data?.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2" aria-label="Saran pencarian">
                {suggestions.data.map((a) => (
                  <Link key={a.id} to={`/anime/${a.id}`}
                    className="rounded-full border border-violet2/30 bg-violet2/10 px-3.5 py-1.5 text-sm font-medium text-zinc-200 transition hover:bg-violet2 hover:text-white active:scale-95">
                    {a.title}
                  </Link>
                ))}
              </div>
            )}
            <div className="mt-3 grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-7">
              <Select label="Genre" placeholder="Semua genre" value={genre} onChange={setGenre}
                options={(genres.data || []).map((g) => ({ id: g.id, name: g.name }))} />
              <Select label="Studio" placeholder="Semua studio" value={studio} onChange={setStudio}
                options={(studios.data || []).map((s) => ({ id: s.id, name: s.name }))} />
              <Select label="Tahun" placeholder="Semua tahun" value={year} onChange={setYear}
                options={years.data || []} />
              <Select label="Musim" placeholder="Semua musim" value={season} onChange={setSeason}
                options={['Winter', 'Spring', 'Summer', 'Fall'].map((s) => ({ id: s, name: s }))} />
              <Select label="Tipe" placeholder="Semua tipe" value={type} onChange={setType}
                options={types.data || []} />
              <Select label="Status" placeholder="Semua status" value={status} onChange={setStatus}
                options={statuses.data || []} />
              <label className="relative block">
                <span className="sr-only">Urutkan</span>
                <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Urutkan"
                  className="w-full appearance-none rounded-2xl border border-white/[0.08] bg-panel py-2.5 pl-3.5 pr-9 text-sm font-medium text-zinc-200 outline-none transition focus:border-violet2/60">
                  {(orders.data?.length ? orders.data.map((o) => ({ value: o.id, label: o.name })) : SORTS).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
                <SlidersHorizontal className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              </label>
            </div>
            {hasFilters && (
              <button onClick={resetFilters}
                className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-electric hover:text-violet-300">
                <RotateCcw className="h-4 w-4" /> Reset filter
              </button>
            )}
          </div>

          {Object.keys(genreGroups).length > 0 && !hasFilters && (
            <section className="mt-8">
              <h2 className="mb-3 text-base font-extrabold">Jelajah per Genre</h2>
              <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
                {(genres.data || []).map((g) => (
                  <button key={g.id} onClick={() => setGenre(g.id)}
                    className="shrink-0 whitespace-nowrap rounded-full border border-white/[0.08] bg-white/[0.03] px-3.5 py-1.5 text-sm font-medium text-zinc-300 transition hover:border-violet2/60 hover:bg-violet2/15 hover:text-white active:scale-95">
                    {g.name}
                  </button>
                ))}
              </div>
            </section>
          )}

          <div className="mt-8">
            {list.loading && <PosterSkeleton count={14} />}
            {list.error && !list.loading && <ErrorState onRetry={list.retry} />}
            {!list.loading && !list.error && items.length === 0 && (
              <EmptyState message={tab === 'jelajah' ? 'Belum nemu anime yang cocok. Coba kata kunci atau filter lain ya.' : 'Kategori ini lagi kosong dari API-nya. Coba kategori lain ya.'} />
            )}
            {!list.loading && items.length > 0 && (
              <>
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7">
                  {items.map((a) => <AnimeCard key={a.id} anime={a} fluid />)}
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

          <p className="mt-10 text-center text-xs text-zinc-600">
            Lagi nyari jadwal tayang? <Link to="/anime?tab=jadwal" className="font-semibold text-electric">Cek jadwal anime</Link>
          </p>
        </>
      )}
    </div>
  );
}
