import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { load, save } from '../utils/storage';
import { cleanSlug } from '../services/api';

// Slug lama bisa berupa URL penuh (chapter BacaKomik) — bersihkan saat
// dimuat dan saat dicatat agar tautan /baca/ dan /nonton/ selalu valid.
const cleanEntry = (e, keys) => {
  if (!e || typeof e !== 'object') return e;
  const out = { ...e };
  keys.forEach((k) => { if (out[k] != null) out[k] = cleanSlug(out[k]) || out[k]; });
  return out;
};
const cleanList = (list, keys) => (Array.isArray(list) ? list.map((e) => cleanEntry(e, keys)) : []);

const LibraryContext = createContext(null);
export const useLibrary = () => useContext(LibraryContext);

const MAX_HISTORY = 60;

export function LibraryProvider({ children }) {
  const [bookmarks, setBookmarks] = useState(() => cleanList(load('bookmarks', []), ['id']));
  const [watchHistory, setWatchHistory] = useState(() => cleanList(load('watchHistory', []), ['animeId', 'episodeId']));
  const [readHistory, setReadHistory] = useState(() => cleanList(load('readHistory', []), ['comicId', 'chapterId']));
  const [recentlyViewed, setRecentlyViewed] = useState(() => cleanList(load('recentlyViewed', []), ['id']));
  const [searchHistory, setSearchHistory] = useState(() => load('searchHistory', []));
  const [settings, setSettings] = useState(() => ({
    displayName: '', autoNext: true, autoSkipOpening: false, readerMode: 'vertical', readerZoom: 100,
    ...load('settings', {}),
  }));
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);

  useEffect(() => save('bookmarks', bookmarks), [bookmarks]);
  useEffect(() => save('watchHistory', watchHistory), [watchHistory]);
  useEffect(() => save('readHistory', readHistory), [readHistory]);
  useEffect(() => save('recentlyViewed', recentlyViewed), [recentlyViewed]);
  useEffect(() => save('searchHistory', searchHistory), [searchHistory]);
  useEffect(() => save('settings', settings), [settings]);

  const showToast = useCallback((message) => {
    setToast({ id: Date.now(), message });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  const isBookmarked = useCallback(
    (kind, id) => bookmarks.some((b) => b.kind === kind && b.id === String(id)),
    [bookmarks],
  );

  const toggleBookmark = useCallback((item) => {
    setBookmarks((prev) => {
      const exists = prev.some((b) => b.kind === item.kind && b.id === cleanSlug(item.id));
      if (exists) {
        showToast('Dihapus dari Koleksi Gue.');
        return prev.filter((b) => !(b.kind === item.kind && b.id === cleanSlug(item.id)));
      }
      showToast('Masuk Koleksi Gue. Mantap!');
      return [{ ...item, id: cleanSlug(item.id), savedAt: Date.now() }, ...prev];
    });
  }, [showToast]);

  const recordWatch = useCallback((rawEntry) => {
    const entry = cleanEntry(rawEntry, ['animeId', 'episodeId']);
    setWatchHistory((prev) => {
      const rest = prev.filter((h) => !(h.animeId === entry.animeId && h.episodeId === entry.episodeId));
      const sameAnime = prev.find((h) => h.animeId === entry.animeId && h.episodeId === entry.episodeId);
      return [{ ...sameAnime, ...entry, updatedAt: Date.now() }, ...rest].slice(0, MAX_HISTORY);
    });
  }, []);

  const recordRead = useCallback((rawEntry) => {
    const entry = cleanEntry(rawEntry, ['comicId', 'chapterId']);
    setReadHistory((prev) => {
      const rest = prev.filter((h) => !(h.comicId === entry.comicId && h.chapterId === entry.chapterId));
      const same = prev.find((h) => h.comicId === entry.comicId && h.chapterId === entry.chapterId);
      return [{ ...same, ...entry, updatedAt: Date.now() }, ...rest].slice(0, MAX_HISTORY);
    });
  }, []);

  const recordView = useCallback((item) => {
    if (!item?.id) return;
    setRecentlyViewed((prev) =>
      [{ kind: item.kind, id: cleanSlug(item.id), title: item.title, poster: item.poster, viewedAt: Date.now() },
        ...prev.filter((v) => !(v.kind === item.kind && v.id === cleanSlug(item.id)))].slice(0, 30),
    );
  }, []);

  const addSearchHistory = useCallback((q) => {
    const term = q.trim();
    if (!term) return;
    setSearchHistory((prev) => [term, ...prev.filter((s) => s.toLowerCase() !== term.toLowerCase())].slice(0, 12));
  }, []);

  const updateSettings = useCallback((patch) => setSettings((s) => ({ ...s, ...patch })), []);

  const clearAll = useCallback((what) => {
    if (what === 'bookmarks') setBookmarks([]);
    if (what === 'history') { setWatchHistory([]); setReadHistory([]); setRecentlyViewed([]); }
    if (what === 'search') setSearchHistory([]);
    showToast('Udah dibersihin.');
  }, [showToast]);

  const value = useMemo(() => ({
    bookmarks, watchHistory, readHistory, recentlyViewed, searchHistory, settings,
    isBookmarked, toggleBookmark, recordWatch, recordRead, recordView,
    addSearchHistory, updateSettings, clearAll, showToast,
  }), [bookmarks, watchHistory, readHistory, recentlyViewed, searchHistory, settings,
    isBookmarked, toggleBookmark, recordWatch, recordRead, recordView,
    addSearchHistory, updateSettings, clearAll, showToast]);

  return (
    <LibraryContext.Provider value={value}>
      {children}
      {toast && (
          <div
            key={toast.id}
            className="anim-toast fixed bottom-24 left-1/2 z-[90] flex items-center gap-2 rounded-full border border-white/10 bg-panel/95 px-4 py-2.5 text-sm font-medium text-white shadow-card lg:bottom-8"
            role="status"
          >
            <CheckCircle2 className="h-4 w-4 text-electric" />
            {toast.message}
          </div>
        )}
    </LibraryContext.Provider>
  );
}
