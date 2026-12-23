import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

const host = process.env.TAURI_DEV_HOST;

// Assign static dependency closures in order. Grouping by directory alone
// creates cycles between chart registration, axes and rendering code.
const layers = new Map<string, string>();

export default defineConfig({
  plugins: [react(), tailwindcss(), {
    name: 'jingjing-engine-layers',
    apply: 'build',
    buildEnd() {
      layers.clear();
      const ids = Array.from(this.getModuleIds());
      const layer = (pkg: string, name: string, root: RegExp) => {
        const visit = (id: string) => {
          if (layers.has(id) || !id.includes('/node_modules/' + pkg + '/')) return;
          layers.set(id, name);
          this.getModuleInfo(id)?.importedIds.forEach(visit);
        };
        ids.filter(id => root.test(id)).forEach(visit);
      };
      layer('echarts', 'chart-core', /\/echarts\/lib\/export\/(features|core)\.js$/);
      layer('echarts', 'chart-series', /\/echarts\/lib\/export\/charts\.js$/);
      layer('jsxgraph', 'board-geometry', /\/jsxgraph\/src\/base\/curve\.js$/);
      layer('jsxgraph', 'board-base', /\/jsxgraph\/src\/(jsxgraph|base\/(point|line|text|circle|polygon|image|ticks))\.js$/);
      // Mermaid publishes hashed filenames. Select large shared leaf modules
      // by dependency shape rather than hard-coding a release-specific hash.
      for (const id of ids) {
        if (!id.includes('/mermaid/dist/chunks/mermaid.core/chunk-')) continue;
        const info = this.getModuleInfo(id);
        if (info && (info.code?.length ?? 0) > 100_000 && info.importedIds.length <= 2) {
          layers.set(id, 'diagram-definitions');
        }
      }
    },
  }],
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
          if (id.includes('vite/preload-helper')) return 'vendor-react';
          const file = normalized.split('/node_modules/').pop() ?? '';
          const pkg = file.split('/')[0];
          // Keep independent dependencies cacheable without pulling the
          // optional board, diagram or document engines into the shell.
          if (pkg === 'katex') return 'vendor-katex';
          if (pkg === 'react-dom' && file.includes('server')) return 'react-server';
          if (['react', 'react-dom', 'scheduler'].includes(pkg) || id.includes('commonjsHelpers.js')) return 'vendor-react';
          if (['@radix-ui', '@floating-ui', 'lucide-react', '@material'].includes(pkg)) return 'vendor-ui';
          if (pkg === 'zrender') return 'chart-renderer';
          if (layers.has(id)) return layers.get(id);
          if (pkg === 'dompurify' || pkg === 'marked' || pkg === 'roughjs' || pkg === 'khroma' || pkg === 'es-toolkit' || pkg.startsWith('d3-')) return 'diagram-utils';
          if (pkg === 'pdfjs-dist' && file.includes('pdf.worker.')) return 'pdf-worker';
          if (file === 'pdfjs-dist/build/pdf.mjs') return 'pdf-core';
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
