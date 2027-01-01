import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Bookmark, BookmarkCheck, ChevronLeft, Download, ListVideo, Maximize, Minimize, MonitorPlay,
  Play, RectangleHorizontal, SkipBack, SkipForward, ToggleLeft, ToggleRight,
} from 'lucide-react';
import { api, cacheKey, normalizeQuality, peekCache } from '../services/api';
import { useApi } from '../hooks/useApi';
import { useLibrary } from '../context/LibraryContext';
import VideoPlayer from '../components/VideoPlayer';
import useLandscapeFullscreen from '../hooks/useLandscapeFullscreen';
import { PosterImage } from '../components/Cards';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { ErrorState } from '../components/States';

// Sanka Vollerei: server direct + embed yang berhasil di-resolve diputar
// custom player YORUNIME; embed asli hanya server cadangan berlabel jelas.
const isEmbed = (s) => Boolean(s) && s.type !== 'direct';

export default function Watch() {
  const { animeId, episodeId } = useParams();
  const navigate = useNavigate();
  const { recordWatch, watchHistory, settings, updateSettings, isBookmarked, toggleBookmark, showToast } = useLibrary();
  const [serverKey, setServerKey] = useState(null);
  const [videoFailed, setVideoFailed] = useState(false);
  const [playNonce, setPlayNonce] = useState(0);
  const fatalRef = useRef(0);
  const [theater, setTheater] = useState(false);
  const [embedStarted, setEmbedStarted] = useState(false);
  const [extraServers, setExtraServers] = useState([]);
  const [hlsLevels, setHlsLevels] = useState([]);
  const [selectedQuality, setSelectedQuality] = useState(() => normalizeQuality(settings.quality) || 'Otomatis');
  const triedRef = useRef(new Set());
  const playedRef = useRef(false);
  const playerRef = useRef(null);
  const embedFs = useLandscapeFullscreen();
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
  const prev = currentIndex > 0 ? episodes[currentIndex - 1] : streamData?.episodePrev || null;
  const next = currentIndex >= 0 && currentIndex < episodes.length - 1
    ? episodes[currentIndex + 1]
    : streamData?.episodeNext || null;

  const servers = useMemo(() => {
    const seen = new Set(); const all = [...(streamData?.servers || []), ...extraServers];
    return all.filter((srv) => { const k = srv.embedUrl || srv.url; return !seen.has(k) && seen.add(k); })
      .sort((a, b) => (a.custom === b.custom ? a.priority - b.priority : a.custom ? -1 : 1));
  }, [streamData, extraServers]);
  const downloads = useMemo(() => {
    const seen = new Set();
    return (streamData?.downloads || [])
      .map((d) => ({ ...d, quality: normalizeQuality(d.quality) || d.quality,
        format: d.format ? String(d.format).toUpperCase() : d.format }))
      .filter((d) => { const k = `${d.quality || ''}|${d.format || ''}`;
        return !seen.has(k) && seen.add(k); })
      .sort((a, b) => (parseInt(b.quality) || 0) - (parseInt(a.quality) || 0));
  }, [streamData]);
  const pickDefaultServer = () => {
    if (!servers.length) return null;
    // Server custom terakhir yang terbukti berputar di perangkat ini
    // jadi bawaan berikutnya, supaya tidak menunggu server macet dulu.
    try {
      const lastName = localStorage.getItem('yorunime-last-server');
      const remembered = lastName && servers.find((srv) => srv.custom && srv.name === lastName);
      if (remembered) return remembered;
    } catch { /* abaikan */ }
    if (selectedQuality && selectedQuality !== 'Otomatis') {
      const byPref = servers.find((srv) => srv.custom && srv.quality === selectedQuality)
        || servers.find((srv) => srv.quality === selectedQuality);
      if (byPref) return byPref;
    }
    // Server diurutkan api.js berdasarkan keberhasilan nyata
    // (GDrive/Mp4upload/Premium custom duluan, Pixel direct belakangan).
    return servers[0];
  };
  const activeServer = servers.find((srv) => srv.key === serverKey) || pickDefaultServer();

  useEffect(() => {
    setServerKey(null);
    setVideoFailed(false);
    setEmbedStarted(false);
    setExtraServers([]);
    setHlsLevels([]);
    triedRef.current = new Set();
    playedRef.current = false;
    fatalRef.current = 0;
  }, [episodeId]);

  // Pool server sumber lain (Otakudesu/Samehadaku/Donghua/Donghub/
  // Nimegami) dimuat malas dan digabung diam-diam; pengguna hanya
  // melihat pilihan resolusi.
  useEffect(() => {
    if (!anime?.title || !current?.index) return undefined;
    let alive = true;
    const t = setTimeout(() => {
      api.animeExtraServers(anime.title, current.index)
        .then((list) => { if (alive && list?.length) setExtraServers(list); })
        .catch(() => {});
    }, 1200);
    return () => { alive = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anime?.title, current?.index, episodeId]);

  // Startup timeout: jalur yang menggantung sebelum frame pertama
  // dinyatakan gagal dan pindah jalur berikutnya diam-diam.
  useEffect(() => {
    if (!activeServer || activeServer.type === 'embed' || playedRef.current) return undefined;
    const t = setTimeout(() => { if (!playedRef.current) handleVideoFatalRef.current?.(); }, 25000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeServer?.key]);

  useEffect(() => { setEmbedStarted(false); }, [serverKey]);

  useDocumentTitle(anime && current ? `${anime.title} — ${current.title}` : anime?.title);

  // Video direct error: pindah ke server berikutnya, baru error natural.
  const handleVideoFatal = useCallback(() => {
    if (activeServer) triedRef.current.add(activeServer.key);
    const nextServer = servers.find((srv) => !triedRef.current.has(srv.key));
    if (nextServer && fatalRef.current < 8) {
      fatalRef.current += 1;
      resumeRef.current = playerRef.current?.getTime() || resumeRef.current;
      if (nextServer.type === 'embed') setEmbedStarted(true);
      setServerKey(nextServer.key);
      return;
    }
    setVideoFailed(true);
  }, [servers, activeServer]);
  const handleVideoFatalRef = useRef(null);
  handleVideoFatalRef.current = handleVideoFatal;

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
      <div className="watch-topbar mb-4 flex flex-wrap items-center justify-between gap-3">
        <button onClick={() => navigate(`/anime/${animeId}`)}
          className="inline-flex items-center gap-1 text-sm font-semibold text-zinc-400 transition hover:text-white">
          <ChevronLeft className="h-4 w-4" /> {anime?.title || 'Detail anime'}
        </button>
        <button onClick={() => setTheater((t) => !t)} aria-pressed={theater}
          className={`glass hidden items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition active:scale-95 md:inline-flex ${theater ? 'text-electric' : 'text-zinc-200 hover:bg-white/10'}`}>
          <RectangleHorizontal className="h-4 w-4" /> Mode Teater
        </button>
      </div>

      {!activeServer ? (
        <div className="skeleton aspect-video w-full rounded-3xl" />
      ) : isEmbed(activeServer) ? (
        <div ref={embedFs.wrapRef}
          className={`watch-player-shell relative aspect-video w-full overflow-hidden rounded-3xl border border-white/[0.07] bg-black shadow-card ${embedFs.fullscreen ? 'h-full rounded-none border-0' : ''} ${embedFs.rotated ? 'player-rotated' : ''}`}>
          {embedStarted ? (
            <iframe
              key={activeServer.key}
              src={activeServer.url}
              title={current?.title || 'Video'}
              // Tanpa allow-popups: popup iklan embed tidak bisa membuka tab.
              sandbox="allow-scripts allow-same-origin allow-presentation allow-forms"
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              allowFullScreen
              referrerPolicy="no-referrer"
              className="h-full w-full border-0"
            />
          ) : (
            <button onClick={() => setEmbedStarted(true)} aria-label="Putar video"
              className="group absolute inset-0 block h-full w-full text-left">
              <PosterImage src={[anime?.cover, anime?.poster]} alt={anime?.title || ''} width={960}
                className="absolute inset-0 h-full w-full object-cover opacity-70" />
              <span className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent" />
              <span className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
                <span className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-violet2 text-white shadow-glow transition group-hover:scale-105">
                  <Play className="ml-1 h-8 w-8 fill-current" />
                </span>
                <span className="max-w-md text-sm font-semibold text-zinc-200">
                  {anime?.title}{current ? ` — ${current.title}` : ''}
                </span>
                <span className="max-w-md text-xs text-zinc-400">
                  Ketuk untuk mulai memutar. Skip Opening & resume mungkin tidak tersedia di jalur ini.
                </span>
              </span>
            </button>
          )}
          {embedStarted && (
            <button onClick={() => embedFs.toggleFullscreen()} aria-label="Layar penuh"
              className="absolute bottom-3 right-3 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white transition hover:bg-black/80 active:scale-90">
              {embedFs.fullscreen ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
            </button>
          )}
        </div>
      ) : (
        <VideoPlayer
          ref={playerRef}
          key={episodeId}
          reloadNonce={playNonce}
          src={activeServer.url}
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
          hlsHint={Boolean(activeServer.hlsHint)}
          autoSkipOpening={Boolean(settings.autoSkipOpening)}
          initialSpeed={settings.playbackSpeed || 1}
          onSpeedChange={(val) => updateSettings({ playbackSpeed: val })}
          onLevels={setHlsLevels}
          selectedHeight={selectedQuality === 'Otomatis' ? 0 : parseInt(selectedQuality, 10) || 0}
          onPlaying={() => {
            playedRef.current = true;
            fatalRef.current = 0;
            try { localStorage.setItem('yorunime-last-server', activeServer.name); } catch { /* abaikan */ }
          }}
          onSkipOpening={() => showToast('Opening diskip, gas nonton!')}
          onStall={() => showToast('Koneksi lagi lambat, videonya lagi buffering…')}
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
          {downloads.length > 0 && (
            <a href={downloads[0].url} target="_blank" rel="noreferrer"
              className="glass inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-zinc-200 transition hover:bg-white/10 active:scale-95">
              <Download className="h-4 w-4" /> Download {downloads[0].quality || ''}
            </a>
          )}
        </div>

        {videoFailed && (
          <div className="mt-6">
            <ErrorState onRetry={() => { fatalRef.current = 0; triedRef.current = new Set(); playedRef.current = false; setServerKey(null); setVideoFailed(false); setPlayNonce((n) => n + 1); }}
              message="Videonyanya belum bisa diputar dari jaringan ini. Coba lagi bentar ya." />
          </div>
        )}

        {!stream.loading && servers.length === 0 && (
          <div className="mt-6">
            <ErrorState onRetry={stream.retry}
              message="Video episode ini belum tersedia. Coba lagi bentar ya." />
          </div>
        )}

        {servers.length > 0 && (() => {
          const qualities = [...new Set([
            ...servers.map((srv) => normalizeQuality(srv.quality)).filter(Boolean),
            ...hlsLevels.map((h) => `${h}p`),
            ...downloads.map((d) => normalizeQuality(d.quality)).filter(Boolean),
          ])].sort((a, b) => parseInt(b) - parseInt(a));
          const options = ['Otomatis', ...qualities];
          return (
          <section className="glass mt-6 rounded-3xl p-4 sm:p-5">
            <h2 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-zinc-300">
              <MonitorPlay className="h-4 w-4 text-electric" /> Resolusi
            </h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {options.map((q) => (
                <button key={q} aria-pressed={selectedQuality === q}
                  onClick={() => {
                    setSelectedQuality(q);
                    updateSettings({ quality: q });
                    resumeRef.current = playerRef.current?.getTime() || resumeRef.current;
                    if (q !== 'Otomatis' && !hlsLevels.includes(parseInt(q, 10))) {
                      const target = servers.find((srv) => srv.custom && srv.quality === q)
                        || servers.find((srv) => srv.quality === q);
                      if (target && target.key !== activeServer?.key) {
                        triedRef.current.delete(target.key);
                        playedRef.current = false;
                        setVideoFailed(false);
                        setServerKey(target.key);
                      }
                    }
                  }}
                  className={`rounded-full px-4 py-2 text-sm font-semibold transition active:scale-95 ${
                    selectedQuality === q
                      ? 'bg-violet2 text-white shadow-glow'
                      : 'border border-white/[0.09] bg-white/[0.03] text-zinc-300 hover:border-violet2/50 hover:text-white'
                  }`}>
                  {q}
                </button>
              ))}
            </div>
            <p className="mt-3 text-xs text-zinc-500">
              Kualitas menyesuaikan koneksi. Shortcut: spasi putar/jeda, ←/→ lompat 10 detik, S skip opening, F layar penuh, N episode berikutnya.
            </p>
          </section>
          );
        })()}

        {downloads.length > 1 && (
          <section className="glass mt-4 rounded-3xl p-4 sm:p-5">
            <h2 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-zinc-300">
              <Download className="h-4 w-4 text-electric" /> Download Episode
            </h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {downloads.slice(0, 12).map((d, i) => (
                <a key={`${d.url}-${i}`} href={d.url} target="_blank" rel="noreferrer"
                  className="rounded-full border border-white/[0.09] bg-white/[0.03] px-4 py-2 text-sm font-semibold text-zinc-300 transition hover:border-violet2/50 hover:text-white">
                  {d.quality || 'Download'}{d.format ? ` ${d.format}` : ''}
                </a>
              ))}
            </div>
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
