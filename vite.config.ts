import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  clearScreen: false,
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Keep the parser/evaluator dependency graph out of the main entry
          // chunk. mathjs and its numeric helper packages are only needed by
          // math-board expression editors, not by the shell/home/chat path.
          const normalized = id.replace(/\\/g, '/');
          if (
            normalized.includes('/node_modules/')
            && /\/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?(?:mathjs|typed-function|fraction\.js|complex\.js|decimal\.js|seedrandom|tiny-emitter)\//.test(normalized)
          ) {
            return 'vendor-mathjs';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: 'ws',
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // `.tmp` holds the isolated dev app data (WebView2 cache, vault) used by
      // `pnpm tauri dev`; watching its locked Chromium cache files crashes Vite.
      ignored: ['**/src-tauri/**', '**/.tmp/**', '**/dist/**', '**/release/**'],
    },
  },
});
