import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const backend = process.env.HK_BACKEND || 'http://127.0.0.1:4100';

const demo = !!process.env.VITE_DEMO;

export default defineConfig({
  plugins: [
    react(),
    // Demo build: boot from demo-entry.tsx, which installs the in-browser backend first.
    demo && {
      name: 'demo-entry',
      transformIndexHtml: {
        order: 'pre' as const,
        handler: (html: string) => html
          .replace('/src/main.tsx', '/src/demo-entry.tsx')
          .replace('<title>', '<meta name="robots" content="noindex" />\n    <title>'),
      },
    },
  ],
  server: {
    host: true,
    port: 5173,
    proxy: demo ? undefined : {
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
