export const compact = (n) => {
  const num = Number(n);
  if (!Number.isFinite(num) || num <= 0) return null;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')} jt`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1).replace(/\.0$/, '')} rb`;
  return String(num);
};

export const cleanText = (s) =>
  typeof s === 'string' ? s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : '';

export const truncate = (s, max = 180) => {
  const t = cleanText(s);
  return t.length > max ? `${t.slice(0, max).trim()}…` : t;
};

export const formatTime = (sec) => {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;
};

export const timeAgo = (ts) => {
  if (!ts) return '';
  const diff = Date.now() - ts;
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'baru aja';
  if (min < 60) return `${min} menit lalu`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour} jam lalu`;
  const day = Math.floor(hour / 24);
  if (day < 30) return `${day} hari lalu`;
  return new Date(ts).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const statusLabel = (status) => {
  const s = String(status || '').trim().toUpperCase();
  if (!s) return null;
  if (s.includes('ONGOING') || s.includes('BERJALAN') || s === 'AIRING') return 'Ongoing';
  if (s === 'END' || s.includes('FINISH') || s.includes('COMPLET') || s.includes('TAMAT') || s.includes('ENDED')) return 'Tamat';
  if (s.includes('UPCOMING') || s.includes('SOON') || s.includes('BELUM')) return 'Segera';
  return String(status).trim();
};

// Rating selalu satu desimal koma (8,6), apa pun format dari API.
export const ratingLabel = (v) => {
  const n = Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n.toFixed(1).replace('.', ',') : null;
};
