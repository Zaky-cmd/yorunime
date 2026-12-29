import { useEffect } from 'react';

const DEFAULT_TITLE = 'YORUNIME — Nonton Anime & Baca Komik';

// Judul tab browser per halaman (detail/nonton/baca memuat judul +
// episode/chapter), kembali ke bawaan saat pindah halaman.
export function useDocumentTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} — YORUNIME` : DEFAULT_TITLE;
    return () => { document.title = DEFAULT_TITLE; };
  }, [title]);
}
