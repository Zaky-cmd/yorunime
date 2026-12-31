import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  FastForward, Gauge, Loader2, Maximize, Minimize, Pause, Play, Rewind, SkipForward as SkipOpeningIcon,
  SkipBack, SkipForward, Volume2, VolumeX,
} from 'lucide-react';
import { formatTime } from '../utils/format';
import { preferredImageUrl } from './SafeImage';

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

/**
 * Player HTML5 kustom untuk sumber direct MP4 / HLS.
 * Sumber embed/iframe ditangani di halaman Watch.
 */
const VideoPlayer = forwardRef(function VideoPlayer(
  { src, poster, startAt = 0, onProgress, onEnded, onNext, onPrev, hasNext, hasPrev, theater, onStall, fallbackSrc, onFatalError, hlsHint = false, autoSkipOpening = false, onSkipOpening, reloadNonce = 0, initialSpeed = 1, onSpeedChange, onPlaying, onLevels, selectedHeight = 0 },
  ref,
) {
  const videoRef = useRef(null);
  const wrapRef = useRef(null);
  const hideTimer = useRef(null);
  const lastReport = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(initialSpeed || 1);
  const [showControls, setShowControls] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [flash, setFlash] = useState(null);
  const [failed, setFailed] = useState(false);
  const [hasPlayed, setHasPlayed] = useState(false);
  const triedFallbackRef = useRef(false);
  const stallRef = useRef({ since: null, fired: false, lastTime: 0 });
  const hlsRef = useRef(null);
  const selectedHeightRef = useRef(selectedHeight);
  selectedHeightRef.current = selectedHeight;
  const autoSkippedRef = useRef(false);

  useImperativeHandle(ref, () => ({
    seekTo: (t) => { if (videoRef.current) videoRef.current.currentTime = t; },
    getTime: () => videoRef.current?.currentTime || 0,
  }));

  useEffect(() => {
    const hls = hlsRef.current;
    if (!hls || !hls.levels?.length) return;
    if (!selectedHeight) { hls.currentLevel = -1; return; }
    const idx = hls.levels.findIndex((l) => l.height === selectedHeight);
    if (idx >= 0) hls.currentLevel = idx;
  }, [selectedHeight]);

  // Muat sumber: HLS lewat hls.js (lazy), MP4 langsung.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) return undefined;
    let hls;
    let cancelled = false;
    setWaiting(true);
    setFailed(false);
    triedFallbackRef.current = false;
    stallRef.current = { since: Date.now(), fired: false, lastTime: 0 };
    autoSkippedRef.current = false;
    const isHls = hlsHint || /\.m3u8(\?|$)/i.test(src);
    if (isHls) { // hls.js selalu: kontrol level/resolusi + parser toleran
      import('hls.js').then(({ default: Hls }) => {
        if (cancelled) return;
        if (Hls.isSupported()) {
          hls = new Hls({
            // Worker transmux dimatikan: di Android WebView/APK worker
            // hls.js bisa gagal diam-diam dan video tidak pernah mulai.
            enableWorker: false,
            // Mulai dari level terendah (360p) supaya segmen pertama
            // cepat turun lewat resolver, lalu naik adaptif; jangan
            // ambil level di atas ukuran player di layar HP.
            startLevel: 0,
            capLevelToPlayerSize: true,
            // Segmen donghua 10-14 detik ~1MB: buffer ~30 detik cukup
            // tanpa menumpuk unduhan besar di HP.
            maxBufferLength: 30,
            maxMaxBufferLength: 60,
            backBufferLength: 30,
            // Retry wajar untuk manifest/level/segmen yang lambat
            // lewat function resolver sebelum dinyatakan fatal.
            manifestLoadingMaxRetry: 3,
            manifestLoadingRetryDelay: 1000,
            levelLoadingMaxRetry: 4,
            levelLoadingRetryDelay: 1000,
            fragLoadingMaxRetry: 4,
            fragLoadingRetryDelay: 1000,
            fragLoadingTimeOut: 30000,
          });
          // Error fatal tidak langsung ganti server/embed: pulihkan
          // dulu beberapa kali (jaringan: lanjut muat; media: recover
          // decoder). Penghitung direset tiap segmen berhasil dimuat,
          // jadi batasnya per insiden, bukan per episode. Baru kalau
          // pemulihan habis, serahkan ke onError/onFatalError.
          let networkRecoveries = 0;
          let mediaRecoveries = 0;
          hls.on(Hls.Events.FRAG_LOADED, () => {
            networkRecoveries = 0;
            mediaRecoveries = 0;
          });
          hls.on(Hls.Events.ERROR, (_, data) => {
            if (!data?.fatal || cancelled) return;
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRecoveries < 3) {
              networkRecoveries += 1;
              setWaiting(true);
              hls.startLoad();
              return;
            }
            if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveries < 2) {
              mediaRecoveries += 1;
              setWaiting(true);
              hls.recoverMediaError();
              return;
            }
            onError();
          });
          hlsRef.current = hls;
          hls.on(Hls.Events.MANIFEST_PARSED, (_, data) => {
            const levels = (data?.levels || hls.levels || []).map((l) => l.height).filter(Boolean);
            onLevels?.([...new Set(levels)].sort((a,b)=>a-b));
            const want = selectedHeightRef.current;
            if (want) { const idx = (hls.levels||[]).findIndex((l)=>l.height===want); if (idx>=0) hls.currentLevel = idx; }
          });
          hls.loadSource(src);
          hls.attachMedia(video);
        } else {
          video.src = src;
        }
      });
    } else {
      video.src = src;
    }
    // /stream/ menolak referer asing (terbukti pada gambar): tanpa referer
    // jalur ini lolos, sama seperti proxy gambar yang tidak mengirim referer situs.
    video.referrerPolicy = 'no-referrer';
    const onError = () => {
      // Error mentah server (mis. JSON 403 STREAM_IP_MISMATCH) tidak pernah
      // ditampilkan: coba raw_url dulu, lalu beri tahu parent untuk ambil
      // ulang JSON stream lewat jalur lain sekali.
      if (fallbackSrc && !triedFallbackRef.current && video.src !== fallbackSrc) {
        triedFallbackRef.current = true;
        setWaiting(true);
        video.src = fallbackSrc;
        video.load();
        return;
      }
      setWaiting(false);
      setFailed(true);
      onFatalError?.();
    };
    video.addEventListener('error', onError, true);
    const onLoaded = () => {
      if (startAt > 5 && video.duration && startAt < video.duration - 10) video.currentTime = startAt;
      video.playbackRate = speed;
      video.play().catch(() => setPlaying(false));
    };
    video.addEventListener('loadedmetadata', onLoaded);
    return () => {
      cancelled = true;
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeEventListener('error', onError, true);
      if (hls) hls.destroy();
      hlsRef.current = null;
      // Jangan removeAttribute/load di sini: cleanup ini juga jalan saat
      // ganti server, dan mengosongkan src membuat frame hitam. Elemen
      // video yang sama dipakai ulang, frame terakhir tetap tampil
      // sampai sumber baru siap.
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, reloadNonce]);

  // Buffering lama tanpa progress: beri tahu parent agar turun kualitas.
  useEffect(() => {
    const t = setInterval(() => {
      const v = videoRef.current;
      const st = stallRef.current;
      if (!v || st.fired || !st.since) return;
      if (v.currentTime > st.lastTime + 0.25) { st.lastTime = v.currentTime; st.since = Date.now(); return; }
      if (!v.paused && Date.now() - st.since > 8000) {
        // Stall bukan error: jangan ganti server/remount (itu yang membuat
        // black screen). Pertahankan frame, coba lanjutkan pemutaran, dan
        // beri tahu parent sekali untuk toast saja.
        st.since = Date.now();
        if (!st.fired) { st.fired = true; onStall?.(); }
        v.play().catch(() => {});
      }
    }, 1000);
    return () => clearInterval(t);
  }, [onStall]);

  useEffect(() => {
    const onFs = () => {
      const fs = Boolean(document.fullscreenElement);
      setFullscreen(fs);
      if (!fs) { try { screen.orientation?.unlock?.(); } catch { /* abaikan */ } }
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const pokeControls = useCallback(() => {
    setShowControls(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) setShowControls(false);
    }, 2800);
  }, []);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
    setFlash(v.paused ? 'play' : 'pause');
    setTimeout(() => setFlash(null), 450);
    pokeControls();
  }, [pokeControls]);

  const seekBy = useCallback((delta) => {
    const v = videoRef.current;
    if (v) {
      const target = Math.min(Math.max(0, v.currentTime + delta), v.duration || Infinity);
      v.currentTime = target;
      setTime(target); // indikator waktu langsung diperbarui (optimistic)
    }
    pokeControls();
  }, [pokeControls]);

  // Skip Opening: API tidak menyediakan timestamp opening, jadi heuristik
  // jujur — tombol muncul di 0-150 detik dan melompat +85 detik.
  const skipOpening = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.min((v.currentTime || 0) + 85, Math.max(0, (v.duration || 0) - 1));
    setTime(v.currentTime);
    onSkipOpening?.();
    pokeControls();
  }, [onSkipOpening, pokeControls]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        try { screen.orientation?.unlock?.(); } catch { /* abaikan */ }
      } else {
        await wrapRef.current?.requestFullscreen?.();
        // HP: kunci landscape agar video memenuhi layar; browser yang
        // menolak (mis. iOS) jatuh aman ke fullscreen biasa.
        try { await screen.orientation?.lock?.('landscape'); } catch { /* abaikan */ }
      }
    } catch { /* fullscreen ditolak browser */ }
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.matches('input, textarea, select')) return;
      const v = videoRef.current;
      if (!v) return;
      switch (e.key.toLowerCase()) {
        case ' ': case 'k': e.preventDefault(); togglePlay(); break;
        case 'arrowright': seekBy(10); break;
        case 'arrowleft': seekBy(-10); break;
        case 'arrowup': e.preventDefault(); v.volume = Math.min(1, v.volume + 0.1); setVolume(v.volume); setMuted(false); break;
        case 'arrowdown': e.preventDefault(); v.volume = Math.max(0, v.volume - 0.1); setVolume(v.volume); break;
        case 'm': v.muted = !v.muted; setMuted(v.muted); break;
        case 'f': toggleFullscreen(); break;
        case 's': skipOpening(); break;
        case 'n': if (hasNext) onNext?.(); break;
        case 'p': if (hasPrev) onPrev?.(); break;
        default: break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay, seekBy, toggleFullscreen, hasNext, hasPrev, onNext, onPrev, skipOpening]);

  const progress = duration ? (time / duration) * 100 : 0;

  return (
    <div
      ref={wrapRef}
      onMouseMove={pokeControls}
      onTouchStart={pokeControls}
      className={`group relative w-full select-none overflow-hidden bg-black ${fullscreen ? 'h-full' : theater ? 'aspect-video max-h-[82vh]' : 'aspect-video'} rounded-3xl border border-white/[0.07] shadow-card ${fullscreen ? 'rounded-none border-0' : ''}`}
    >
      <video
        ref={videoRef}
        poster={poster ? preferredImageUrl(poster) : undefined}
        playsInline
        disablePictureInPicture
        preload="auto"
        referrerPolicy="no-referrer"
        className="h-full w-full"
        onClick={togglePlay}
        onDoubleClick={toggleFullscreen}
        onPlay={() => { setPlaying(true); pokeControls(); }}
        onPause={() => { setPlaying(false); setShowControls(true); }}
        onWaiting={() => setWaiting(true)}
        onPlaying={() => { setWaiting(false); setHasPlayed(true); onPlaying?.(); }}
        onCanPlay={() => setWaiting(false)}
        onDurationChange={(e) => setDuration(e.target.duration || 0)}
        onTimeUpdate={(e) => {
          setTime(e.target.currentTime);
          if (autoSkipOpening && !autoSkippedRef.current
            && e.target.currentTime > 1 && e.target.currentTime < 150
            && e.target.duration > 240) {
            autoSkippedRef.current = true;
            skipOpening();
          }
          if (Date.now() - lastReport.current > 5000) {
            lastReport.current = Date.now();
            onProgress?.(e.target.currentTime, e.target.duration || 0);
          }
        }}
        onEnded={() => { onProgress?.(duration, duration); onEnded?.(); }}
      />

      {flash && (
        <div key={flash} className="anim-flash pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="flex h-20 w-20 items-center justify-center rounded-full bg-black/55 text-white">
            {flash === 'play' ? <Play className="ml-1 h-9 w-9 fill-current" /> : <Pause className="h-9 w-9 fill-current" />}
          </span>
        </div>
      )}

      {failed && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 px-6 text-center">
          <p className="font-bold text-white">Yah, videonya belum bisa diputar</p>
          <p className="max-w-sm text-sm text-zinc-400">Lagi kucoba jalur lain, atau coba lagi ya.</p>
        </div>
      )}

      {waiting && !failed && (hasPlayed ? (
        <div className="pointer-events-none absolute right-3 top-3 flex items-center gap-2 rounded-full bg-black/55 px-3 py-1.5">
          <Loader2 className="h-4 w-4 animate-spin text-electric" />
          <span className="text-xs text-zinc-200">Buffering…</span>
        </div>
      ) : (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/35">
          <Loader2 className="h-10 w-10 animate-spin text-electric" />
          <p className="text-sm text-zinc-300">Lagi nyiapin tontonan buat lo…</p>
        </div>
      ))}

      {!playing && !waiting && !failed && (
        <button onClick={togglePlay} aria-label="Putar"
          className="absolute inset-0 flex items-center justify-center bg-black/25">
          <span className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-violet2 text-white shadow-glow transition hover:scale-105 active:scale-95">
            <Play className="ml-1 h-8 w-8 fill-current" />
          </span>
        </button>
      )}

      <div className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent px-3 pb-3 pt-10 transition-opacity duration-300 sm:px-5 ${showControls || !playing ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
        <input
          type="range" min="0" max={duration || 0} step="0.1" value={time}
          aria-label="Posisi video"
          className="seek w-full"
          style={{ '--fill': `${progress}%` }}
          onChange={(e) => { const v = videoRef.current; if (v) v.currentTime = Number(e.target.value); setTime(Number(e.target.value)); }}
        />
        <div className="mt-2 flex items-center gap-1.5 sm:gap-2.5">
          <button onClick={togglePlay} aria-label={playing ? 'Jeda' : 'Putar'}
            className="flex h-10 w-10 items-center justify-center rounded-full text-white transition hover:bg-white/15 active:scale-90">
            {playing ? <Pause className="h-5 w-5 fill-current" /> : <Play className="ml-0.5 h-5 w-5 fill-current" />}
          </button>
          <button onClick={() => seekBy(-10)} aria-label="Mundur 10 detik"
            className="hidden h-10 w-10 items-center justify-center rounded-full text-white transition hover:bg-white/15 active:scale-90 sm:flex">
            <Rewind className="h-5 w-5" />
          </button>
          <button onClick={() => seekBy(10)} aria-label="Maju 10 detik"
            className="hidden h-10 w-10 items-center justify-center rounded-full text-white transition hover:bg-white/15 active:scale-90 sm:flex">
            <FastForward className="h-5 w-5" />
          </button>
          {hasPrev && (
            <button onClick={onPrev} aria-label="Episode sebelumnya"
              className="flex h-10 w-10 items-center justify-center rounded-full text-white transition hover:bg-white/15 active:scale-90">
              <SkipBack className="h-5 w-5" />
            </button>
          )}
          {hasNext && (
            <button onClick={onNext} aria-label="Episode berikutnya"
              className="flex h-10 w-10 items-center justify-center rounded-full text-white transition hover:bg-white/15 active:scale-90">
              <SkipForward className="h-5 w-5" />
            </button>
          )}
          <div className="group/vol flex items-center gap-1">
            <button
              onClick={() => { const v = videoRef.current; if (v) { v.muted = !v.muted; setMuted(v.muted); } }}
              aria-label={muted ? 'Nyalakan suara' : 'Bisukan'}
              className="flex h-10 w-10 items-center justify-center rounded-full text-white transition hover:bg-white/15 active:scale-90">
              {muted || volume === 0 ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
            </button>
            <input type="range" min="0" max="1" step="0.05" value={muted ? 0 : volume} aria-label="Volume"
              className="seek hidden w-0 transition-all duration-300 group-hover/vol:w-20 sm:block"
              style={{ '--fill': `${(muted ? 0 : volume) * 100}%` }}
              onChange={(e) => {
                const v = videoRef.current; const val = Number(e.target.value);
                if (v) { v.volume = val; v.muted = val === 0; }
                setVolume(val); setMuted(val === 0);
              }} />
          </div>
          <span className="ml-1 text-xs font-medium tabular-nums text-zinc-300 sm:text-sm">
            {formatTime(time)} <span className="text-zinc-500">/ {formatTime(duration)}</span>
          </span>
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2.5">
            {time < 150 && duration > 240 && !failed && (
              <button onClick={skipOpening} aria-label="Skip opening" title="Skip Opening (+85 detik, tombol S)"
                className="flex h-9 items-center gap-1 rounded-full bg-violet2 px-2.5 text-xs font-bold text-white shadow-glow transition hover:bg-violet-500 active:scale-95">
                <SkipOpeningIcon className="h-3.5 w-3.5" /> Skip OP
              </button>
            )}
            <label className="flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white">
              <Gauge className="h-4 w-4" />
              <select
                value={speed} aria-label="Kecepatan putar"
                className="cursor-pointer bg-transparent outline-none [&>option]:bg-panel"
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setSpeed(val);
                  onSpeedChange?.(val);
                  if (videoRef.current) videoRef.current.playbackRate = val;
                }}>
                {SPEEDS.map((s) => <option key={s} value={s}>{s}x</option>)}
              </select>
            </label>
            <button onClick={toggleFullscreen} aria-label="Layar penuh"
              className="flex h-10 w-10 items-center justify-center rounded-full text-white transition hover:bg-white/15 active:scale-90">
              {fullscreen ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});

export default VideoPlayer;
