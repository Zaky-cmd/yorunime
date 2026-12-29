import { Component, lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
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

// Layar tidak boleh pernah hitam kosong: error render apa pun jadi pesan
// natural + tombol muat ulang, dan reset saat pindah halaman.
class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidUpdate(prev) {
    if (prev.resetKey !== this.props.resetKey && this.state.failed) this.setState({ failed: false });
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 px-6 text-center">
        <h2 className="text-lg font-bold">Yah, halamannya lagi ngadat</h2>
        <p className="max-w-sm text-sm text-zinc-400">Coba muat ulang halamannya, siapa tahu langsung beres.</p>
        <button onClick={() => window.location.reload()}
          className="mt-1 rounded-full bg-violet2 px-5 py-2.5 text-sm font-semibold text-white shadow-glow transition hover:bg-violet-500 active:scale-95">
          Muat ulang
        </button>
      </div>
    );
  }
}

function BoundaryWithLocation({ children }) {
  const location = useLocation();
  return <ErrorBoundary resetKey={location.pathname}>{children}</ErrorBoundary>;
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
        <BoundaryWithLocation>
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
        </BoundaryWithLocation>
      </LibraryProvider>
    </BrowserRouter>
  );
}
