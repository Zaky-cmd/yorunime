import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookOpen, ChevronLeft, ChevronRight, Columns2, ListOrdered, Loader2, Maximize,
  Minimize, Rows3, X, ZoomIn, ZoomOut,
} from 'lucide-react';
import { api } from '../services/api';
import { useApi } from '../hooks/useApi';
import { useLibrary } from '../context/LibraryContext';
import { EmptyState, ErrorState } from '../components/States';
import SafeImage from '../components/SafeImage';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

export default function ReadComic() {
  const { comicId, chapterId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const fallbackComic = location.state?.comic || null;
  const { recordRead, readHistory, settings, updateSettings } = useLibrary();

  const [controlsVisible, setControlsVisible] = useState(true);
  const [listOpen, setListOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [scrollPct, setScrollPct] = useState(0);
  const scrollRef = useRef(null);
  const restoredRef = useRef(false);
  const saveTimer = useRef(null);

  const mode = settings.readerMode || 'vertical';
  const zoom = settings.readerZoom || 100;

  const chaptersReq = useApi(() => api.comicChapters(comicId), [comicId]);
  const read = useApi(() => api.comicRead(comicId, chapterId), [comicId, chapterId]);
  const detail = useApi(
    () => (fallbackComic ? Promise.resolve({ comic: fallbackComic }) : api.comicDetail(comicId).catch(() => ({ comic: null }))),
    [comicId],
  );

  const comic = detail.data?.comic || fallbackComic;
  const chapters = useMemo(() => chaptersReq.data || [], [chaptersReq.data]);
  const currentIndex = chapters.findIndex((c) => c.id === String(chapterId));
  const current = chapters[currentIndex] || { id: String(chapterId), name: 'Chapter', number: null };
  const prev = currentIndex > 0 ? chapters[currentIndex - 1] : null;
  const currentNumber = parseFloat(read.data?.raw?.number ?? current.number);
  const next = currentIndex >= 0 && currentIndex < chapters.length - 1
    ? chapters[currentIndex + 1]
    : (Number.isFinite(currentNumber)
      ? chapters.find((c) => parseFloat(c.number) > currentNumber) || null
      : null);
  const images = read.data?.images || [];
  useDocumentTitle(comic ? `${comic.title} — ${current.name}` : current.name);

  useEffect(() => {
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  useEffect(() => { restoredRef.current = false; setPageIndex(0); }, [chapterId]);

  const saveProgress = useCallback((progress) => {
    if (!comic) return;
    recordRead({
      comicId: String(comicId), chapterId: String(chapterId),
      title: comic.title, poster: comic.poster,
      chapterName: current.name, chapterNumber: current.number,
      progress: Math.round(progress),
    });
  }, [comic, comicId, chapterId, current.name, current.number, recordRead]);

  // Catat riwayat + pulihkan posisi baca vertikal
  useEffect(() => {
    if (!comic || !images.length) return;
    const saved = readHistory.find((h) => h.comicId === String(comicId) && h.chapterId === String(chapterId));
    saveProgress(saved?.progress || 0);
    if (mode === 'vertical' && saved?.progress > 2 && saved.progress < 98 && !restoredRef.current) {
      restoredRef.current = true;
      requestAnimationFrame(() => {
        const el = scrollRef.current;
        if (el) window.scrollTo({ top: (saved.progress / 100) * (document.documentElement.scrollHeight - window.innerHeight) });
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comic?.id, images.length]);

  // Indikator halaman vertikal: halaman yang sedang terlihat di viewport.
  useEffect(() => {
    if (mode !== 'vertical' || !images.length) return undefined;
    const els = document.querySelectorAll('[data-reader-page]');
    if (!els.length) return undefined;
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) setPageIndex(Number(en.target.dataset.readerPage) || 0);
      });
    }, { rootMargin: '-45% 0px -45% 0px' });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [mode, images.length, chapterId]);

  // Progress scroll vertikal
  useEffect(() => {
    if (mode !== 'vertical') return undefined;
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const pct = max > 0 ? (window.scrollY / max) * 100 : 0;
      setScrollPct(pct);
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => saveProgress(pct), 600);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); clearTimeout(saveTimer.current); };
  }, [mode, saveProgress]);

  const goChapter = (ch) => {
    if (ch) navigate(`/baca/${comicId}/${ch.id}`, { state: { comic } });
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
  };

  const setMode = (m) => updateSettings({ readerMode: m });
  const setZoom = (z) => updateSettings({ readerZoom: Math.min(200, Math.max(50, z)) });

  const horizontalProgress = images.length ? ((pageIndex + 1) / images.length) * 100 : 0;
  useEffect(() => {
    if (mode === 'horizontal' && images.length) saveProgress(horizontalProgress);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageIndex, mode]);

  const barOffset = fullscreen ? 'lg:left-0' : 'lg:left-60';
  return (
    <div className="-mx-4 sm:-mx-6 lg:-mx-8">
      {/* Progress bar atas */}
      <div className={`fixed inset-x-0 top-0 z-[60] h-1 bg-white/10 ${barOffset}`}>
        <div className="h-full bg-violet2 transition-all duration-300"
          style={{ width: `${mode === 'horizontal' ? horizontalProgress : scrollPct}%` }} />
      </div>

      <AnimatePresence>
        {controlsVisible && (
          <motion.header
            initial={{ y: -64, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -64, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className={`glass fixed inset-x-0 top-0 z-50 flex items-center gap-2 px-3 py-2.5 sm:px-5 ${barOffset}`}>
            <button onClick={() => navigate(`/komik/${comicId}`, { state: { comic } })}
              className="flex items-center gap-1 rounded-full px-2 py-1.5 text-sm font-semibold text-zinc-300 transition hover:bg-white/10 hover:text-white">
              <ChevronLeft className="h-5 w-5" />
              <span className="hidden max-w-[220px] truncate sm:block">{comic?.title || 'Kembali'}</span>
            </button>
            <div className="min-w-0 flex-1 text-center">
              <p className="truncate text-sm font-bold">{current.name}</p>
              {images.length > 0 && (
                <p className="text-[11px] text-zinc-500">Halaman {Math.min(pageIndex + 1, images.length)} dari {images.length}</p>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button onClick={() => setMode(mode === 'vertical' ? 'horizontal' : 'vertical')}
                aria-label={mode === 'vertical' ? 'Mode horizontal' : 'Mode vertikal'}
                title={mode === 'vertical' ? 'Mode horizontal' : 'Mode vertikal'}
                className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-200 transition hover:bg-white/10 active:scale-90">
                {mode === 'vertical' ? <Columns2 className="h-5 w-5" /> : <Rows3 className="h-5 w-5" />}
              </button>
              {(
                <>
                  <button onClick={() => setZoom(zoom - 10)} aria-label="Perkecil"
                    className="hidden h-9 w-9 items-center justify-center rounded-full text-zinc-200 transition hover:bg-white/10 active:scale-90 sm:flex">
                    <ZoomOut className="h-5 w-5" />
                  </button>
                  <button onClick={() => setZoom(100)} aria-label="Pas lebar layar"
                    className="hidden rounded-full px-2 py-1.5 text-xs font-bold text-zinc-300 transition hover:bg-white/10 sm:block">
                    {zoom}%
                  </button>
                  <button onClick={() => setZoom(zoom + 10)} aria-label="Perbesar"
                    className="hidden h-9 w-9 items-center justify-center rounded-full text-zinc-200 transition hover:bg-white/10 active:scale-90 sm:flex">
                    <ZoomIn className="h-5 w-5" />
                  </button>
                </>
              )}
              <button onClick={() => setListOpen(true)} aria-label="Daftar chapter"
                className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-200 transition hover:bg-white/10 active:scale-90">
                <ListOrdered className="h-5 w-5" />
              </button>
              <button onClick={toggleFullscreen} aria-label="Layar penuh"
                className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-200 transition hover:bg-white/10 active:scale-90">
                {fullscreen ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
              </button>
            </div>
          </motion.header>
        )}
      </AnimatePresence>

      <div ref={scrollRef} className="min-h-screen bg-black pt-16" onClick={() => setControlsVisible((v) => !v)}>
        {read.loading && (
          <div className="mx-auto max-w-3xl px-4 py-10">
            <p className="mb-5 flex items-center justify-center gap-2 text-center text-sm font-semibold text-zinc-300">
              <Loader2 className="h-5 w-5 animate-spin text-electric" /> Lagi nyiapin halamannya buat lo…
            </p>
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="skeleton mb-3 aspect-[3/4] w-full rounded-xl" />
            ))}
          </div>
        )}
        {read.error && !read.loading && (
          <div className="mx-auto max-w-xl px-4 py-16" onClick={(e) => e.stopPropagation()}>
            <ErrorState onRetry={read.retry}
              message="Halaman chapternya belum bisa dimuat. Servernya lagi lambat — coba lagi, siapa tahu udah muncul." />
          </div>
        )}
        {!read.loading && !read.error && images.length === 0 && (
          <div className="mx-auto max-w-xl px-4 py-16" onClick={(e) => e.stopPropagation()}>
            <EmptyState title="Halamannya kosong" message="Yah, gambar chapter ini belum tersedia." />
          </div>
        )}

        {images.length > 0 && mode === 'vertical' && (
          <div className="mx-auto transition-[max-width] duration-300"
            style={{ maxWidth: `${Math.round(48 * (zoom / 100))}rem` }}>
            {images.map((src, i) => (
              <div key={`${src}-${i}`} data-reader-page={i}>
                <SafeImage src={src} alt={`Halaman ${i + 1}`} width={900} quality={82}
                  loading={i < 3 ? 'eager' : 'lazy'}
                  className="block w-full"
                  fallback={<div className="flex aspect-[2/3] w-full items-center justify-center bg-panel text-sm text-zinc-500">Halaman {i + 1} belum bisa dimuat</div>} />
              </div>
            ))}
          </div>
        )}

        {images.length > 0 && mode === 'horizontal' && (
          <div className="relative flex min-h-[calc(100vh-4rem)] items-start justify-center overflow-y-auto px-2 pb-24 pt-2">
            <AnimatePresence mode="wait">
              <motion.div
                key={pageIndex}
                initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }}
                transition={{ duration: 0.22 }}
                onClick={(e) => e.stopPropagation()}
              >
                {/* Fit-width: halaman webtoon panjang tampil selebar layar
                    dan digulir, bukan dikecilkan fit-height. Zoom mengatur lebar. */}
                <div style={{ width: `min(${zoom}vw, ${Math.round(48 * (zoom / 100))}rem)` }} className="mx-auto">
                  <SafeImage src={images[pageIndex]} alt={`Halaman ${pageIndex + 1}`} loading="eager" width={900} quality={82}
                    className="block h-auto w-full"
                    fallback={<div className="flex aspect-[2/3] h-[60vh] items-center justify-center bg-panel px-6 text-sm text-zinc-500">Halaman ini belum bisa dimuat</div>} />
                </div>
              </motion.div>
            </AnimatePresence>
            <button aria-label="Halaman sebelumnya" disabled={pageIndex === 0}
              onClick={(e) => { e.stopPropagation(); setPageIndex((p) => Math.max(0, p - 1)); }}
              className="glass absolute left-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-white transition enabled:hover:bg-violet2 enabled:active:scale-90 disabled:opacity-30">
              <ChevronLeft className="h-6 w-6" />
            </button>
            <button aria-label="Halaman berikutnya" disabled={pageIndex >= images.length - 1}
              onClick={(e) => { e.stopPropagation(); setPageIndex((p) => Math.min(images.length - 1, p + 1)); }}
              className="glass absolute right-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-white transition enabled:hover:bg-violet2 enabled:active:scale-90 disabled:opacity-30">
              <ChevronRight className="h-6 w-6" />
            </button>
          </div>
        )}
      </div>

      <AnimatePresence>
        {controlsVisible && (
          <motion.footer
            initial={{ y: 72, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 72, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className={`glass fixed inset-x-0 bottom-0 z-50 flex items-center justify-between gap-3 px-3 py-3 sm:px-5 ${barOffset}`}
            style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
            <button onClick={() => goChapter(prev)} disabled={!prev}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-semibold transition enabled:hover:bg-white/10 enabled:active:scale-95 disabled:opacity-40">
              <ChevronLeft className="h-4 w-4" /> Chapter Sebelumnya
            </button>
            <label className="hidden items-center gap-2 text-sm sm:flex">
              <BookOpen className="h-4 w-4 text-electric" />
              <select value={String(chapterId)} aria-label="Pilih chapter"
                onChange={(e) => goChapter(chapters.find((c) => c.id === e.target.value))}
                className="max-w-[220px] cursor-pointer rounded-full border border-white/10 bg-panel px-3 py-2 font-semibold outline-none">
                {chapters.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
            <button onClick={() => goChapter(next)} disabled={!next}
              className="inline-flex items-center gap-1.5 rounded-full bg-violet2 px-5 py-2.5 text-sm font-bold text-white shadow-glow transition enabled:hover:bg-violet-500 enabled:active:scale-95 disabled:opacity-40">
              Chapter Berikutnya <ChevronRight className="h-4 w-4" />
            </button>
          </motion.footer>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {listOpen && (
          <>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm" onClick={() => setListOpen(false)} />
            <motion.aside
              initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }}
              transition={{ type: 'spring', stiffness: 320, damping: 32 }}
              className="fixed inset-y-0 right-0 z-[71] flex w-[86vw] max-w-sm flex-col border-l border-white/10 bg-coal">
              <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4">
                <h2 className="font-extrabold">Daftar Chapter</h2>
                <button onClick={() => setListOpen(false)} aria-label="Tutup"
                  className="flex h-9 w-9 items-center justify-center rounded-full transition hover:bg-white/10 active:scale-90">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="thin-scrollbar flex-1 overflow-y-auto p-3">
                {chaptersReq.loading && <p className="px-2 py-4 text-sm text-zinc-500">Lagi dimuat…</p>}
                {[...chapters].reverse().map((c) => (
                  <Link key={c.id} to={`/baca/${comicId}/${c.id}`} state={{ comic }}
                    onClick={() => setListOpen(false)}
                    className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                      c.id === String(chapterId) ? 'bg-violet2 text-white' : 'text-zinc-300 hover:bg-white/[0.05]'
                    }`}>
                    <span className="truncate">{c.name}</span>
                    {c.date && <span className="ml-3 shrink-0 text-xs opacity-60">{c.date}</span>}
                  </Link>
                ))}
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
