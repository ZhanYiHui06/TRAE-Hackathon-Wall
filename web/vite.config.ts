import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const backend = process.env.HK_BACKEND || 'http://127.0.0.1:4100';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      // SSE streams through http-proxy untouched as long as nothing buffers/compresses it.
      '/api': { target: backend, changeOrigin: true, ws: false, timeout: 0, proxyTimeout: 0 },
      '/uploads': { target: backend, changeOrigin: true },
      '/gallery-media': { target: backend, changeOrigin: true },
    },
  },
  build: {
    target: 'es2019',
    cssCodeSplit: true,
    sourcemap: false,
  },
});
