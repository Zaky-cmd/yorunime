import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowDownWideNarrow, ArrowUpNarrowWide, Bookmark, BookmarkCheck, BookOpen,
  ChevronLeft, Eye, PenLine, Search, Star,
} from 'lucide-react';
import { api, cacheKey, peekCache } from '../services/api';
import { useApi } from '../hooks/useApi';
import { useLibrary } from '../context/LibraryContext';
import { PosterImage } from '../components/Cards';
import SafeImage from '../components/SafeImage';
import { EmptyState, ErrorState } from '../components/States';
import { compact } from '../utils/format';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

export default function ComicDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const fallback = location.state?.comic || null;
  const { isBookmarked, toggleBookmark, recordView, readHistory } = useLibrary();
  const [desc, setDesc] = useState(true);
  const [chapterQuery, setChapterQuery] = useState('');
  const [visible, setVisible] = useState(80);

  const detail = useApi(() => api.comicDetail(id).catch(() => ({ comic: null, chapters: [] })), [id],
    { initial: peekCache(cacheKey('comicDetail', id)) });
  const chaptersReq = useApi(() => api.comicChapters(id), [id],
    { initial: peekCache(cacheKey('comicChapters', id)) });

  // Poster/cover dari kartu dipertahankan bila detail API kosong.
  const comic = detail.data?.comic
    ? {
      ...fallback,
      ...detail.data.comic,
      poster: detail.data.comic.poster || fallback?.poster || fallback?.cover || null,
      cover: detail.data.comic.cover || fallback?.cover || fallback?.poster || null,
      score: detail.data.comic.score || fallback?.score || null,
    }
    : fallback;
  useDocumentTitle(comic?.title);
  const chapters = useMemo(() => {
    const fromEndpoint = chaptersReq.data || [];
    const fromDetail = detail.data?.chapters || [];
    const merged = fromEndpoint.length >= fromDetail.length ? fromEndpoint : fromDetail;
    return [...merged].sort((a, b) => (parseFloat(a.number) || 0) - (parseFloat(b.number) || 0));
  }, [chaptersReq.data, detail.data]);

  useEffect(() => { if (comic) recordView(comic); }, [comic, recordView]);
  useEffect(() => { setVisible(80); setChapterQuery(''); }, [id]);

  const lastRead = readHistory.find((h) => h.comicId === String(id));
  const shown = useMemo(() => {
    let list = desc ? [...chapters].reverse() : chapters;
    if (chapterQuery.trim()) {
      const q = chapterQuery.trim().toLowerCase();
      list = list.filter((c) => c.name.toLowerCase().includes(q) || String(c.number) === q);
    }
    return list;
  }, [chapters, desc, chapterQuery]);

  if (!comic && (detail.loading || chaptersReq.loading)) {
    return (
      <div>
        <div className="skeleton h-[46vh] min-h-[320px] rounded-3xl" />
        <div className="skeleton mt-6 h-8 w-2/3 rounded" />
        <p className="mt-3 text-sm text-zinc-500">Lagi nyiapin komiknya buat lo…</p>
      </div>
    );
  }
  if (!comic) {
    return <ErrorState onRetry={() => { detail.retry(); chaptersReq.retry(); }}
      message="Detail komiknya belum bisa dimuat. Servernya lagi lambat, coba lagi ya." />;
  }

  const saved = isBookmarked('comic', comic.id);
  const firstChapter = chapters[0] || comic.firstChapter;
  const latestChapter = chapters[chapters.length - 1] || comic.latestChapter;

  return (
    <div>
      <button onClick={() => navigate(-1)}
        className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-zinc-400 transition hover:text-white">
        <ChevronLeft className="h-4 w-4" /> Kembali
      </button>

      <section className="relative overflow-hidden rounded-3xl border border-white/[0.07] shadow-card">
        <SafeImage src={[comic.cover, comic.poster]} alt="" loading="eager" width={960}
          className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/70 to-ink/25" />
        <div className="relative flex flex-col gap-5 p-5 pt-28 sm:p-8 sm:pt-36 md:flex-row md:items-end">
          <div className="anim-fade-up w-36 shrink-0 overflow-hidden rounded-2xl border border-white/15 shadow-card sm:w-44">
            <PosterImage src={[comic.poster, comic.cover]} alt={comic.title} className="aspect-[2/3] w-full object-cover" width={400} />
          </div>
          <div className="anim-fade-up min-w-0">
            <h1 className="text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">{comic.title}</h1>
            {comic.altTitle && comic.altTitle !== comic.title && (
              <p className="mt-1 line-clamp-2 max-w-2xl text-sm text-zinc-400" title={comic.altTitle}>
                {comic.altTitle.length > 160 ? `${comic.altTitle.slice(0, 160).trim()}…` : comic.altTitle}
              </p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-zinc-300">
              {comic.type && <span className="rounded-md bg-white/12 px-2 py-0.5 font-semibold">{comic.type}</span>}
              {comic.status && <span className="font-semibold text-electric">{comic.status}</span>}
              {comic.score && (
                <span className="flex items-center gap-1">
                  <Star className="h-4 w-4 fill-amber-400 text-amber-400" /> {comic.score}
                </span>
              )}
              {compact(comic.views) && <span className="flex items-center gap-1"><Eye className="h-4 w-4" />{compact(comic.views)}</span>}
              {comic.author && <span className="flex items-center gap-1"><PenLine className="h-4 w-4" />{comic.author}</span>}
              {comic.artist && comic.artist !== comic.author && <span>Art: {comic.artist}</span>}
            </div>
            {comic.genres?.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {comic.genres.map((g) => (
                  <span key={g} className="rounded-full border border-white/15 bg-black/35 px-3 py-1 text-xs font-semibold text-zinc-200">
                    {g}
                  </span>
                ))}
              </div>
            )}
            <div className="mt-5 flex flex-wrap gap-3">
              {lastRead ? (
                <Link to={`/baca/${comic.id}/${lastRead.chapterId}`} state={{ comic }}
                  className="inline-flex items-center gap-2 rounded-full bg-violet2 px-6 py-3 text-sm font-bold text-white shadow-glow transition hover:bg-violet-500 active:scale-95">
                  <BookOpen className="h-5 w-5" /> Lanjut {lastRead.chapterName}
                </Link>
              ) : firstChapter ? (
                <Link to={`/baca/${comic.id}/${firstChapter.id}`} state={{ comic }}
                  className="inline-flex items-center gap-2 rounded-full bg-violet2 px-6 py-3 text-sm font-bold text-white shadow-glow transition hover:bg-violet-500 active:scale-95">
                  <BookOpen className="h-5 w-5" />{' '}Baca Chapter{' '}{firstChapter.number || 'Pertama'}
                </Link>
              ) : null}
              {latestChapter && firstChapter && latestChapter.id !== firstChapter.id && (
                <Link to={`/baca/${comic.id}/${latestChapter.id}`} state={{ comic }}
                  className="glass inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10 active:scale-95">
                  Chapter Terbaru ({latestChapter.number})
                </Link>
              )}
              <button onClick={() => toggleBookmark(comic)}
                className={`glass inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-semibold transition active:scale-95 ${saved ? 'text-electric' : 'text-white hover:bg-white/10'}`}>
                {saved ? <BookmarkCheck className="h-5 w-5" /> : <Bookmark className="h-5 w-5" />}
                {saved ? 'Di Koleksi Gue' : 'Tambahin ke favorit'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {comic.synopsis && (
        <section className="mt-8 max-w-3xl">
          <h2 className="text-lg font-extrabold">Sinopsis</h2>
          <p className="mt-2 leading-relaxed text-zinc-300">{comic.synopsis}</p>
        </section>
      )}
      {!comic.synopsis && detail.loading && (
        <p className="mt-8 text-sm text-zinc-500">Sinopsisnya lagi dimuat…</p>
      )}

      <section className="mt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold">
            Daftar Chapter{' '}
            {chapters.length > 0 && <span className="ml-1 text-sm font-semibold text-zinc-500">({chapters.length} chapter)</span>}
          </h2>
          <div className="flex items-center gap-2">
            <label className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input value={chapterQuery} onChange={(e) => setChapterQuery(e.target.value)}
                placeholder="Lompat ke chapter…" aria-label="Cari chapter"
                className="w-44 rounded-full border border-white/[0.08] bg-panel py-2 pl-9 pr-3 text-sm outline-none transition placeholder:text-zinc-600 focus:border-violet2/60 sm:w-56" />
            </label>
            <button onClick={() => setDesc((d) => !d)} aria-label="Ubah urutan chapter"
              className="glass flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold text-zinc-200 transition hover:bg-white/10 active:scale-95">
              {desc ? <ArrowDownWideNarrow className="h-4 w-4" /> : <ArrowUpNarrowWide className="h-4 w-4" />}
              {desc ? 'Terbaru' : 'Terlama'}
            </button>
          </div>
        </div>

        {chaptersReq.loading && chapters.length === 0 && (
          <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 9 }).map((_, i) => <div key={i} className="skeleton h-16 rounded-2xl" />)}
          </div>
        )}
        {chaptersReq.error && chapters.length === 0 && (
          <div className="mt-5"><ErrorState onRetry={chaptersReq.retry} message="Daftar chapternya belum bisa dimuat. Coba lagi ya." /></div>
        )}
        {!chaptersReq.loading && !chaptersReq.error && chapters.length === 0 && (
          <div className="mt-5"><EmptyState title="Belum ada chapter" message="Yah, chapternya belum tersedia buat komik ini." /></div>
        )}
        {chapters.length > 0 && shown.length === 0 && (
          <div className="mt-5"><EmptyState message="Chapter yang lo cari nggak ketemu." /></div>
        )}
        {shown.length > 0 && (
          <>
            <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
              {shown.slice(0, visible).map((ch) => {
                const read = readHistory.some((h) => h.comicId === comic.id && h.chapterId === ch.id);
                return (
                  <Link key={ch.id} to={`/baca/${comic.id}/${ch.id}`} state={{ comic }}
                    className={`group flex items-center gap-3.5 rounded-2xl border p-3 transition active:scale-[0.99] ${
                      read ? 'border-violet2/35 bg-violet2/[0.08]' : 'border-white/[0.06] bg-white/[0.02] hover:border-violet2/40 hover:bg-violet2/[0.06]'
                    }`}>
                    <span className="flex h-11 min-w-11 shrink-0 items-center justify-center rounded-xl bg-violet2/15 px-1.5 font-extrabold text-electric transition group-hover:bg-violet2 group-hover:text-white">
                      {ch.number || <BookOpen className="h-5 w-5" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{ch.name}</span>
                      <span className="mt-0.5 block text-xs text-zinc-500">
                        {[ch.date, read && 'Udah dibaca'].filter(Boolean).join(' • ') || 'Baca sekarang'}
                      </span>
                    </span>
                    <BookOpen className="h-5 w-5 shrink-0 text-zinc-600 transition group-hover:text-electric" />
                  </Link>
                );
              })}
            </div>
            {visible < shown.length && (
              <div className="mt-7 text-center">
                <button onClick={() => setVisible((v) => v + 80)}
                  className="rounded-full border border-violet2/40 bg-violet2/10 px-6 py-2.5 text-sm font-bold text-electric transition hover:bg-violet2 hover:text-white active:scale-95">
                  Tampilkan chapter lainnya ({shown.length - visible} lagi)
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
