import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import Layout from './components/Layout';
import { LibraryProvider } from './context/LibraryContext';

const Home = lazy(() => import('./pages/Home'));
const Anime = lazy(() => import('./pages/Anime'));
const AnimeDetail = lazy(() => import('./pages/AnimeDetail'));
const Watch = lazy(() => import('./pages/Watch'));
const Comic = lazy(() => import('./pages/Comic'));
const ComicDetail = lazy(() => import('./pages/ComicDetail'));
const ReadComic = lazy(() => import('./pages/ReadComic'));
const SearchPage = lazy(() => import('./pages/Search'));
const BookmarkPage = lazy(() => import('./pages/Bookmark'));
const Profile = lazy(() => import('./pages/Profile'));

function PageFallback() {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-zinc-400">
      <Loader2 className="h-8 w-8 animate-spin text-electric" />
      <p className="text-sm">Lagi nyiapin buat lo…</p>
    </div>
  );
}

function SearchShortcut() {
  const navigate = useNavigate();
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === '/' && !e.target.matches('input, textarea, select')) {
        e.preventDefault();
        navigate('/cari');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);
  return null;
}

export default function App() {
  return (
    <BrowserRouter>
      <LibraryProvider>
        <SearchShortcut />
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Home />} />
              <Route path="anime" element={<Anime />} />
              <Route path="anime/:id" element={<AnimeDetail />} />
              <Route path="nonton/:animeId/:episodeId" element={<Watch />} />
              <Route path="komik" element={<Comic />} />
              <Route path="komik/:id" element={<ComicDetail />} />
              <Route path="baca/:comicId/:chapterId" element={<ReadComic />} />
              <Route path="cari" element={<SearchPage />} />
              <Route path="bookmark" element={<BookmarkPage />} />
              <Route path="profile" element={<Profile />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </Suspense>
      </LibraryProvider>
    </BrowserRouter>
  );
}
