import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Bookmark, BookmarkCheck, ChevronLeft, Download, ListVideo, MonitorPlay,
  RectangleHorizontal, Server, SkipBack, SkipForward, ToggleLeft, ToggleRight,
} from 'lucide-react';
import { api, cacheKey, peekCache } from '../services/api';
import { useApi } from '../hooks/useApi';
import { useLibrary } from '../context/LibraryContext';
import VideoPlayer from '../components/VideoPlayer';
import { ErrorState } from '../components/States';

// Server direct (punya kualitas / URL stream) SELALU diputar lewat
// /api/play. Bug lama: metadata dari jalur same-origin menulis ulang URL
// jadi /stream-proxy/<token>, yang tidak mengandung '/stream/' sehingga
// salah dikenali embed -> iframe memuat token terkunci IP -> mismatch.
const isEmbed = (s) => {
  if (!s) return false;
  if (s.type === 'direct' || s.quality) return false;
  if (!s.url || s.url.includes('/stream/') || s.url.includes('/stream-proxy/')) return false;
  return ['embed', 'iframe'].includes(s.type)
    || (!/\.mp4(\?|$)/i.test(s.url) && !/\.m3u8(\?|$)/i.test(s.url));
};

export default function Watch() {
  const { animeId, episodeId } = useParams();
  const navigate = useNavigate();
  const { recordWatch, watchHistory, settings, updateSettings, isBookmarked, toggleBookmark, showToast } = useLibrary();
  const [serverKey, setServerKey] = useState(null);
  const [videoFailed, setVideoFailed] = useState(false);
  const [playNonce, setPlayNonce] = useState(0);
  const fatalRef = useRef(0);
  const [theater, setTheater] = useState(false);
  const playerRef = useRef(null);
  const resumeRef = useRef(0);

  const detail = useApi(() => api.animeDetail(animeId), [animeId],
    { initial: peekCache(cacheKey('animeDetail', animeId)) });
  const stream = useApi(() => api.animeStream(episodeId), [episodeId],
    { initial: peekCache(cacheKey('animeStream', episodeId)) });

  const streamData = stream.data;
  const anime = detail.data?.anime;
  const episodes = useMemo(() => detail.data?.episodes || [], [detail.data]);
  const currentIndex = episodes.findIndex((e) => e.id === String(episodeId));
  const current = episodes[currentIndex] || streamData?.episode;
  const prev = currentIndex > 0 ? episodes[currentIndex - 1] : null;
  const next = currentIndex >= 0 && currentIndex < episodes.length - 1
    ? episodes[currentIndex + 1]
    : streamData?.episodeNext || null;

  // Metadata stream hanya untuk daftar server/kualitas. Byte video selalu
  // lewat /api/play (satu invokasi: JSON + video), jadi player tetap bisa
  // jalan walau metadata gagal dimuat — kualitas standar jadi cadangannya.
  const servers = streamData?.servers?.length
    ? streamData.servers
    : ['360p', '480p', '720p', '1080p'].map((q) => ({
      key: `auto-${q}`, name: 'Auto', quality: q, type: 'direct', url: 'play',
    }));
  const qualityNum = (srv) => parseInt(srv.quality, 10) || 0;
  const pickDefaultServer = () => {
    if (!servers.length) return null;
    const pref = settings.quality;
    if (pref) {
      const byPref = servers.find((srv) => srv.quality === pref);
      if (byPref) return byPref;
    }
    // Mobile / koneksi lambat / hemat data: mulai rendah biar cepat jalan,
    // pengguna bisa naikkan manual dan pilihannya diingat.
    const conn = navigator.connection;
    const slow = conn?.saveData || ['slow-2g', '2g', '3g'].includes(conn?.effectiveType);
    const mobile = window.innerWidth < 768;
    const target = slow ? 360 : mobile ? 480 : 720;
    const sorted = [...servers].sort((a, b) => qualityNum(a) - qualityNum(b));
    return sorted.find((srv) => qualityNum(srv) >= target) || sorted[sorted.length - 1];
  };
  const activeServer = servers.find((srv) => srv.key === serverKey) || pickDefaultServer();

  useEffect(() => {
    setServerKey(null);
    setVideoFailed(false);
    fatalRef.current = 0;
  }, [episodeId]);

  // Video error: function /api/play sudah mencoba stream_url lalu raw_url
  // dalam satu invokasi. Di sini cukup turun kualitas sekali-dua kali
  // (src baru = invokasi baru), baru tampilkan error natural.
  const handleVideoFatal = useCallback(() => {
    const lower = servers
      .filter((srv) => qualityNum(srv) < qualityNum(activeServer || {}))
      .sort((a, b) => qualityNum(b) - qualityNum(a))[0];
    if (lower && fatalRef.current < 2) {
      fatalRef.current += 1;
      showToast(`Jalur ${activeServer?.quality || ''} macet, nyoba ${lower.quality}…`);
      setServerKey(lower.key);
      return;
    }
    setVideoFailed(true);
  }, [servers, activeServer, showToast]);

  // Posisi terakhir untuk resume
  useEffect(() => {
    const saved = watchHistory.find((h) => h.animeId === String(animeId) && h.episodeId === String(episodeId));
    resumeRef.current = saved?.position || 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animeId, episodeId]);

  const saveProgress = useCallback((position, duration) => {
    if (!anime || !current) return;
    recordWatch({
      animeId: String(animeId), episodeId: String(episodeId),
      title: anime.title, poster: anime.poster, cover: anime.cover,
      episodeTitle: current.title, episodeIndex: current.index,
      position: Math.floor(position), duration: Math.floor(duration || 0),
    });
  }, [anime, current, animeId, episodeId, recordWatch]);

  useEffect(() => {
    if (anime && current) saveProgress(resumeRef.current, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anime?.id, current?.id]);


  const goEpisode = useCallback((ep) => {
    if (ep) navigate(`/nonton/${animeId}/${ep.id}`);
  }, [animeId, navigate]);

  const handleEnded = useCallback(() => {
    if (settings.autoNext && next) {
      showToast('Lanjut ke episode berikutnya…');
      goEpisode(next);
    }
  }, [settings.autoNext, next, goEpisode, showToast]);

  if (stream.loading && !stream.data) {
    return (
      <div className={theater ? '' : 'mx-auto max-w-5xl'}>
        <div className="skeleton aspect-video w-full rounded-3xl" />
        <div className="skeleton mt-5 h-7 w-1/2 rounded" />
        <p className="mt-3 text-sm text-zinc-500">Lagi nyiapin tontonan buat lo…</p>
      </div>
    );
  }

  const saved = anime ? isBookmarked('anime', anime.id) : false;

  return (
    <div className={theater ? '' : 'mx-auto max-w-5xl'}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <button onClick={() => navigate(`/anime/${animeId}`)}
          className="inline-flex items-center gap-1 text-sm font-semibold text-zinc-400 transition hover:text-white">
          <ChevronLeft className="h-4 w-4" /> {anime?.title || 'Detail anime'}
        </button>
        <button onClick={() => setTheater((t) => !t)} aria-pressed={theater}
          className={`glass hidden items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition active:scale-95 md:inline-flex ${theater ? 'text-electric' : 'text-zinc-200 hover:bg-white/10'}`}>
          <RectangleHorizontal className="h-4 w-4" /> Mode Teater
        </button>
      </div>

      {isEmbed(activeServer) ? (
        <div className="aspect-video w-full overflow-hidden rounded-3xl border border-white/[0.07] bg-black shadow-card">
          <iframe
            key={activeServer.key}
            src={activeServer.url}
            title={current?.title || 'Video'}
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
            referrerPolicy="no-referrer"
            className="h-full w-full border-0"
          />
        </div>
      ) : (
        <VideoPlayer
          ref={playerRef}
          key={`${episodeId}-${activeServer.key}-${playNonce}`}
          src={`/api/play?episode=${encodeURIComponent(episodeId)}&quality=${encodeURIComponent(activeServer.quality || '480p')}`}
          poster={anime?.cover || anime?.poster}
          startAt={resumeRef.current}
          theater={theater}
          hasNext={Boolean(next)}
          hasPrev={Boolean(prev)}
          onNext={() => goEpisode(next)}
          onPrev={() => goEpisode(prev)}
          onProgress={saveProgress}
          onEnded={handleEnded}
          onFatalError={handleVideoFatal}
          onStall={() => {
            const lower = servers
              .filter((srv) => srv.name === activeServer.name && qualityNum(srv) < qualityNum(activeServer))
              .sort((a, b) => qualityNum(b) - qualityNum(a))[0];
            if (lower) {
              showToast(`Koneksi lagi lambat, turun ke ${lower.quality} biar lancar.`);
              setServerKey(lower.key);
            }
          }}
        />
      )}

      <div className="anim-fade-up">
        <div className="mt-5 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">
              {anime?.title} {current && <span className="text-electric">— {current.title}</span>}
            </h1>
            <p className="mt-1 text-sm text-zinc-500">
              {[current?.date, anime?.studio, anime?.year].filter(Boolean).join(' • ')}
            </p>
          </div>
          {anime && (
            <button onClick={() => toggleBookmark(anime)}
              className={`glass inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition active:scale-95 ${saved ? 'text-electric' : 'text-white hover:bg-white/10'}`}>
              {saved ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
              {saved ? 'Di Koleksi Gue' : 'Tambahin ke favorit'}
            </button>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          <button onClick={() => goEpisode(prev)} disabled={!prev}
            className="glass inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition enabled:hover:bg-white/10 enabled:active:scale-95 disabled:opacity-40">
            <SkipBack className="h-4 w-4" /> Episode Sebelumnya
          </button>
          <button onClick={() => goEpisode(next)} disabled={!next}
            className="inline-flex items-center gap-2 rounded-full bg-violet2 px-5 py-2.5 text-sm font-bold text-white shadow-glow transition enabled:hover:bg-violet-500 enabled:active:scale-95 disabled:opacity-40">
            Episode Berikutnya <SkipForward className="h-4 w-4" />
          </button>
          <button onClick={() => updateSettings({ autoNext: !settings.autoNext })} aria-pressed={settings.autoNext}
            className="glass inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-zinc-200 transition hover:bg-white/10 active:scale-95">
            {settings.autoNext ? <ToggleRight className="h-5 w-5 text-electric" /> : <ToggleLeft className="h-5 w-5 text-zinc-500" />}
            Auto-next {settings.autoNext ? 'nyala' : 'mati'}
          </button>
          {activeServer && !isEmbed(activeServer) && (
            <a href={`/api/play?episode=${encodeURIComponent(episodeId)}&quality=${encodeURIComponent(activeServer.quality || '480p')}&download=1`} target="_blank" rel="noreferrer"
              className="glass inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-zinc-200 transition hover:bg-white/10 active:scale-95">
              <Download className="h-4 w-4" /> Download {activeServer.quality || ''}
            </a>
          )}
        </div>

        {videoFailed && (
          <div className="mt-6">
            <ErrorState onRetry={() => { fatalRef.current = 0; setVideoFailed(false); setPlayNonce((n) => n + 1); }}
              message="Videonyanya belum bisa diputar dari jaringan ini. Coba lagi, atau ganti kualitas/server di bawah." />
          </div>
        )}

        {servers.length > 0 && (
          <section className="glass mt-6 rounded-3xl p-4 sm:p-5">
            <h2 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-zinc-300">
              <Server className="h-4 w-4 text-electric" /> Server & Kualitas
            </h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {servers.map((s) => (
                <button key={s.key} onClick={() => { setServerKey(s.key); if (s.quality) updateSettings({ quality: s.quality }); }} aria-pressed={activeServer?.key === s.key}
                  className={`rounded-full px-4 py-2 text-sm font-semibold transition active:scale-95 ${
                    activeServer?.key === s.key
                      ? 'bg-violet2 text-white shadow-glow'
                      : 'border border-white/[0.09] bg-white/[0.03] text-zinc-300 hover:border-violet2/50 hover:text-white'
                  }`}>
                  {s.name}{s.quality ? ` • ${s.quality}` : ''}
                </button>
              ))}
            </div>
            <p className="mt-3 flex items-center gap-1.5 text-xs text-zinc-500">
              <MonitorPlay className="h-3.5 w-3.5" />
              Video macet? Ganti kualitas yang lebih rendah atau server lain. Shortcut: spasi putar/jeda, ←/→ lompat 10 detik, F layar penuh, N episode berikutnya.
            </p>
          </section>
        )}

        {episodes.length > 0 && (
          <section className="mt-8">
            <h2 className="flex items-center gap-2 text-lg font-extrabold">
              <ListVideo className="h-5 w-5 text-electric" /> Semua Episode
            </h2>
            <div className="thin-scrollbar mt-4 grid max-h-[420px] grid-cols-4 gap-2 overflow-y-auto pr-1 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10">
              {episodes.map((ep) => (
                <Link key={ep.id} to={`/nonton/${animeId}/${ep.id}`}
                  onPointerDown={() => import('./Watch').catch(() => {})}
                  aria-current={ep.id === String(episodeId) ? 'true' : undefined}
                  className={`rounded-xl py-2.5 text-center text-sm font-bold transition active:scale-95 ${
                    ep.id === String(episodeId)
                      ? 'bg-violet2 text-white shadow-glow'
                      : 'border border-white/[0.07] bg-white/[0.03] text-zinc-300 hover:border-violet2/50 hover:text-white'
                  }`}>
                  {ep.index || ep.title.replace(/\D/g, '') || '•'}
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
