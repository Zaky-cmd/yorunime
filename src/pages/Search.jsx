import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BookOpen, Clapperboard, History, Search as SearchIcon, Trash2, X } from 'lucide-react';
import { api } from '../services/api';
import { useApi, useDebouncedValue } from '../hooks/useApi';
import { useLibrary } from '../context/LibraryContext';
import { AnimeCard, ComicCard } from '../components/Cards';
import { EmptyState, ErrorState, PosterSkeleton } from '../components/States';

export default function SearchPage() {
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState(params.get('q') || '');
  const [tab, setTab] = useState(params.get('tab') || 'anime');
  const debounced = useDebouncedValue(query.trim(), 450);
  const inputRef = useRef(null);
  const { searchHistory, addSearchHistory, clearAll } = useLibrary();

  useEffect(() => { inputRef.current?.focus(); }, []);

  useEffect(() => {
    if (debounced.length >= 2) {
      addSearchHistory(debounced);
      setParams({ q: debounced, tab }, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  const animeResults = useApi(
    () => (debounced.length >= 2 ? api.animeSearch({ q: debounced, sort: 'views', page: 0 }) : Promise.resolve([])),
    [debounced],
  );
  const comicResults = useApi(
    () => (debounced.length >= 2 ? api.comicSearch(debounced) : Promise.resolve([])),
    [debounced],
  );

  const active = tab === 'anime' ? animeResults : comicResults;
  const counts = { anime: animeResults.data?.length, comic: comicResults.data?.length };

  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Cari</h1>
      <p className="mt-1 text-sm text-zinc-500">Cari anime favorit lo, atau komik yang lagi lo ikutin.</p>

      <div className="relative mt-6">
        <SearchIcon className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-zinc-500" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Ketik judul… misalnya One Piece"
          aria-label="Cari anime dan komik"
          className="glass w-full rounded-3xl py-4 pl-12 pr-12 text-base outline-none transition placeholder:text-zinc-600 focus:border-violet2/60 focus:ring-2 focus:ring-violet2/25"
        />
        {query && (
          <button onClick={() => setQuery('')} aria-label="Hapus pencarian"
            className="absolute right-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-zinc-400 transition hover:bg-white/10 hover:text-white active:scale-90">
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {debounced.length < 2 ? (
        <div className="mt-8">
          {searchHistory.length > 0 ? (
            <>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-extrabold">
                  <History className="h-5 w-5 text-electric" /> Pencarian Terakhir
                </h2>
                <button onClick={() => clearAll('search')}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-zinc-400 transition hover:text-rose-300">
                  <Trash2 className="h-4 w-4" /> Hapus riwayat
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {searchHistory.map((term) => (
                  <button key={term} onClick={() => setQuery(term)}
                    className="rounded-full border border-white/[0.08] bg-white/[0.03] px-4 py-2 text-sm font-medium text-zinc-300 transition hover:border-violet2/60 hover:bg-violet2/15 hover:text-white active:scale-95">
                    {term}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <EmptyState title="Mau cari apa?" message="Ketik minimal 2 huruf, nanti hasilnya langsung muncul di sini." />
          )}
        </div>
      ) : (
        <>
          <div className="glass mt-7 inline-flex rounded-full p-1" role="tablist" aria-label="Hasil pencarian">
            {[
              { id: 'anime', label: 'Anime', icon: Clapperboard, count: counts.anime },
              { id: 'comic', label: 'Komik', icon: BookOpen, count: counts.comic },
            ].map(({ id, label, icon: Icon, count }) => (
              <button key={id} role="tab" aria-selected={tab === id}
                onClick={() => { setTab(id); setParams({ q: debounced, tab: id }, { replace: true }); }}
                className={`flex items-center gap-1.5 rounded-full px-5 py-2 text-sm font-semibold transition ${
                  tab === id ? 'bg-violet2 text-white shadow-glow' : 'text-zinc-400 hover:text-white'
                }`}>
                <Icon className="h-4 w-4" /> {label}
                {typeof count === 'number' && <span className="rounded-full bg-black/25 px-1.5 text-xs">{count}</span>}
              </button>
            ))}
          </div>

          <div className="mt-7">
            {active.loading && <PosterSkeleton count={12} />}
            {active.error && !active.loading && <ErrorState onRetry={active.retry} />}
            {!active.loading && !active.error && (active.data?.length || 0) === 0 && (
              <EmptyState message={`Belum nemu ${tab === 'anime' ? 'anime' : 'komik'} buat “${debounced}”. Coba judul lain ya.`} />
            )}
            {!active.loading && (active.data?.length || 0) > 0 && (
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
                {tab === 'anime'
                  ? active.data.map((a) => <AnimeCard key={a.id} anime={a} fluid />)
                  : active.data.map((c) => <ComicCard key={c.id} comic={c} fluid />)}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
