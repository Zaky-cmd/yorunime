import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Dev lokal meniru rewrite Vercel: API + stream same-origin supaya token
  // video (terkunci IP peminta JSON) tetap satu jalur dengan JSON-nya.
  server: {
    proxy: {
      '/api-proxy': {
        target: 'https://anime.haidarxd.my.id',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api-proxy/, '/api'),
      },
      '/stream-proxy': {
        target: 'https://anime.haidarxd.my.id',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/stream-proxy/, '/stream'),
      },
    },
  },
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/node_modules\/(framer-motion|motion-dom|motion-utils)\//.test(id)) return 'motion';
          if (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id)) return 'react';
          if (id.includes('node_modules/lucide-react/')) return 'icons';
          return undefined;
        },
      },
    },
  },
});
