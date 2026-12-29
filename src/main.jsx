import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// Service worker hanya di production: gambar + API + aset ter-cache,
// kunjungan ulang terasa instan di HP.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // Paksa pengguna lama pindah ke bundle baru: cek update tiap load, dan
  // reload sekali saat SW baru mengambil alih (jaga loop via sessionStorage).
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    try {
      if (sessionStorage.getItem('yorunime-sw-reloaded')) return;
      sessionStorage.setItem('yorunime-sw-reloaded', '1');
    } catch { /* abaikan */ }
    window.location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then((reg) => reg.update())
      .catch(() => {});
  });
}
