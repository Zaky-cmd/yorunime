import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { BookOpen, Bookmark, Clapperboard, Home, MoonStar, Search, UserRound } from 'lucide-react';
import { APP_NAME, APP_TAGLINE } from '../config';

const ROUTE_PREFETCH = {
  '/': () => import('../pages/Home'),
  '/anime': () => import('../pages/Anime'),
  '/komik': () => import('../pages/Comic'),
  '/bookmark': () => import('../pages/Bookmark'),
  '/profile': () => import('../pages/Profile'),
  '/cari': () => import('../pages/Search'),
};
const prefetchRoute = (to) => { ROUTE_PREFETCH[to]?.().catch(() => {}); };

const NAV = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/anime', label: 'Anime', icon: Clapperboard },
  { to: '/komik', label: 'Komik', icon: BookOpen },
  { to: '/bookmark', label: 'Bookmark', icon: Bookmark },
  { to: '/profile', label: 'Profile', icon: UserRound },
];

function Logo() {
  return (
    <NavLink to="/" className="flex items-center gap-2.5" aria-label={APP_NAME}>
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet2 to-fuchsia-600 text-white shadow-glow">
        <MoonStar className="h-5 w-5" />
      </span>
      <span className="text-lg font-extrabold tracking-tight">
        {APP_NAME.slice(0, 4)}<span className="text-electric">{APP_NAME.slice(4)}</span>
      </span>
    </NavLink>
  );
}

export default function Layout() {
  const location = useLocation();
  const navigate = useNavigate();
  const immersive = location.pathname.startsWith('/nonton/') || location.pathname.startsWith('/baca/');
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  return (
    <div className="min-h-screen">
      {/* Sidebar desktop */}
      <aside className={`fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-white/[0.06] bg-ink/80 px-5 py-6 backdrop-blur-xl ${fullscreen ? 'lg:hidden' : 'lg:flex'}`}>
        <Logo />
        <p className="mt-2 text-xs leading-relaxed text-zinc-500">{APP_TAGLINE}</p>
        <button
          onClick={() => navigate('/cari')} onPointerEnter={() => prefetchRoute('/cari')} onTouchStart={() => prefetchRoute('/cari')}
          className="mt-7 flex items-center gap-2.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-2.5 text-sm text-zinc-400 transition hover:border-violet2/50 hover:text-zinc-200"
        >
          <Search className="h-4 w-4" /> Cari anime / komik…
          <kbd className="ml-auto rounded bg-white/10 px-1.5 text-[10px]">/</kbd>
        </button>
        <nav className="mt-6 flex flex-col gap-1" aria-label="Navigasi utama">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} onPointerEnter={() => prefetchRoute(to)} onTouchStart={() => prefetchRoute(to)}
              className={({ isActive }) =>
                `relative flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-semibold transition ${
                  isActive ? 'text-white' : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100'
                }`}>
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span className="absolute inset-0 rounded-2xl bg-gradient-to-r from-violet2/90 to-fuchsia-600/70 shadow-glow" />
                  )}
                  <Icon className="relative z-10 h-5 w-5" />
                  <span className="relative z-10">{label === 'Bookmark' ? 'Koleksi Gue' : label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto rounded-2xl border border-violet2/20 bg-violet2/[0.07] p-4">
          <p className="text-sm font-bold">Maraton malam ini?</p>
          <p className="mt-1 text-xs leading-relaxed text-zinc-400">Episode baru dan chapter segar nungguin lo. Gas!</p>
          <button onClick={() => navigate('/anime')}
            className="mt-3 w-full rounded-xl bg-violet2 py-2 text-sm font-semibold text-white transition hover:bg-violet-500 active:scale-[0.98]">
            Gas Nonton!
          </button>
        </div>
      </aside>

      {/* Header mobile ringkas (bukan navbar besar) */}
      {!immersive && !fullscreen && (
        <header className="sticky top-0 z-40 flex items-center justify-between bg-ink/95 px-4 py-3 lg:hidden">
          <Logo />
          <button onClick={() => navigate('/cari')} onPointerEnter={() => prefetchRoute('/cari')} onTouchStart={() => prefetchRoute('/cari')} aria-label="Cari"
            className="glass flex h-10 w-10 items-center justify-center rounded-full text-zinc-200 active:scale-95">
            <Search className="h-5 w-5" />
          </button>
        </header>
      )}

      <main className={`mx-auto w-full max-w-[1400px] px-4 sm:px-6 lg:pr-8 ${fullscreen ? 'lg:pl-8' : 'lg:pl-[17rem]'} ${immersive ? 'immersive-main pb-10 pt-4 lg:pt-8' : 'pb-28 pt-2 lg:pb-14 lg:pt-8'}`}>
        <div key={location.pathname.split('/').slice(0, 2).join('/')} className="anim-fade-in">
          <Outlet />
        </div>
        {!immersive && (
          <footer className="mt-16 border-t border-white/[0.06] pt-6 text-center text-xs text-zinc-600">
            {APP_NAME} — data dari API Sanka Vollerei. Bookmark & riwayat tersimpan lokal di perangkat lo.
          </footer>
        )}
      </main>

      {/* Bottom navigation mobile */}
      {!immersive && !fullscreen && (
        <nav aria-label="Navigasi bawah"
          className="glass fixed inset-x-3 bottom-3 z-50 flex items-stretch justify-around rounded-3xl px-1 py-1.5 shadow-card lg:hidden"
          style={{ paddingBottom: 'max(0.375rem, env(safe-area-inset-bottom))' }}>
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className="relative flex-1"
            onPointerEnter={() => prefetchRoute(to)} onTouchStart={() => prefetchRoute(to)}>
              {({ isActive }) => (
                <span className={`relative flex flex-col items-center gap-0.5 rounded-2xl px-2 py-1.5 text-[10px] font-semibold transition ${isActive ? 'text-white' : 'text-zinc-500'}`}>
                  {isActive && (
                    <span className="absolute inset-0 rounded-2xl bg-violet2 shadow-glow" />
                  )}
                  <Icon className="relative z-10 h-5 w-5" />
                  <span className="relative z-10">{label}</span>
                </span>
              )}
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}
