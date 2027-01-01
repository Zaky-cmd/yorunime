import { useCallback, useEffect, useRef, useState } from 'react';

const isPortraitViewport = () => window.innerHeight > window.innerWidth;
const isTouchDevice = () =>
  window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window;

async function lockLandscape() {
  try {
    await screen.orientation?.lock?.('landscape');
    return true;
  } catch {
    return false;
  }
}

function unlockOrientation() {
  try { screen.orientation?.unlock?.(); } catch { /* abaikan */ }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Fullscreen landscape untuk player di HP.
 *
 * Jalur utama: requestFullscreen pada elemen player, lalu
 * screen.orientation.lock('landscape'). Sebagian browser HP menolak
 * lock itu (Firefox Android, Samsung Internet lama, WebView tertentu)
 * atau tidak punya Fullscreen API elemen sama sekali (Safari iPhone).
 * Untuk yang menolak, player diputar 90 derajat lewat CSS
 * (.player-rotated) supaya tetap landscape memenuhi layar; untuk
 * Safari iPhone dipakai fullscreen native video
 * (webkitEnterFullscreen) yang memang otomatis landscape.
 * Keluar fullscreen melepas lock dan rotasi CSS.
 */
export default function useLandscapeFullscreen() {
  const wrapRef = useRef(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [rotated, setRotated] = useState(false);
  const rotatedRef = useRef(false);
  rotatedRef.current = rotated;

  useEffect(() => {
    const onFsChange = () => {
      const fs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
      setFullscreen(fs);
      if (!fs && !rotatedRef.current) unlockOrientation();
      if (!fs) setRotated(false);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  // Kalau pengguna memutar HP sendiri saat mode rotasi CSS aktif,
  // rotasinya dilepas supaya video tidak terbalik dua kali.
  useEffect(() => {
    if (!rotated) return undefined;
    const onResize = () => {
      if (!isPortraitViewport()) setRotated(false);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, [rotated]);

  const exit = useCallback(async () => {
    setRotated(false);
    unlockOrientation();
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.webkitFullscreenElement) document.webkitExitFullscreen?.();
    } catch { /* abaikan */ }
    setFullscreen(false);
  }, []);

  const toggle = useCallback(async (videoEl) => {
    if (rotatedRef.current || document.fullscreenElement || document.webkitFullscreenElement) {
      await exit();
      return;
    }
    const el = wrapRef.current;
    // Safari iPhone: tidak ada Fullscreen API elemen, pakai fullscreen
    // native video yang otomatis landscape.
    if (el && !el.requestFullscreen && !el.webkitRequestFullscreen
      && videoEl?.webkitEnterFullscreen) {
      try { videoEl.webkitEnterFullscreen(); return; } catch { /* lanjut fallback */ }
    }
    let entered = false;
    if (el?.requestFullscreen) {
      try {
        await el.requestFullscreen({ navigationUI: 'hide' });
        entered = true;
      } catch {
        try { await el.requestFullscreen(); entered = true; } catch { /* fallback di bawah */ }
      }
    } else if (el?.webkitRequestFullscreen) {
      try { el.webkitRequestFullscreen(); entered = true; } catch { /* fallback di bawah */ }
    }
    if (entered) {
      setFullscreen(true);
      const locked = await lockLandscape();
      // Beri browser kesempatan memutar; kalau layar tetap portrait
      // (lock ditolak/diabaikan), putar player lewat CSS.
      if (isTouchDevice() && isPortraitViewport()) {
        await wait(locked ? 450 : 120);
        if (isPortraitViewport() && document.fullscreenElement) setRotated(true);
      }
      return;
    }
    // Fullscreen ditolak total: di HP portrait tetap tampilkan
    // landscape lewat rotasi CSS dalam halaman.
    if (isTouchDevice() && isPortraitViewport()) {
      setRotated(true);
      setFullscreen(true);
    }
  }, [exit]);

  return { wrapRef, fullscreen, rotated, toggleFullscreen: toggle, exitFullscreen: exit };
}
