import * as pdfjsLib from 'pdfjs-dist';
// Bundle the worker directly into the app so pdfjs-dist v6 finds
// `globalThis.pdfjsWorker.WorkerMessageHandler` in-memory without ever fetching
// an external `.mjs` URL (which Android WebView rejects due to octet-stream MIME!).
import * as pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs';
import * as api from '@/api/kernel';
import { FIXED_COLORS } from '@/theme/palette';

const g = globalThis as unknown as { pdfjsWorker?: unknown };
if (!g.pdfjsWorker) {
  g.pdfjsWorker = pdfjsWorker;
}

export function base64ToUint8Array(b64: string): Uint8Array {
  const clean = b64.includes(';base64,') ? b64.split(';base64,')[1] : b64;
  const bin = window.atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function getPdfJsAssetBaseUrl(): string {
  try {
    return new URL('./pdfjs/', window.location.href).toString();
  } catch {
    return '/pdfjs/';
  }
}

export async function openPdfDocumentFromBytes(
  bytes: Uint8Array,
): Promise<pdfjsLib.PDFDocumentProxy> {
  const baseUrl = getPdfJsAssetBaseUrl();
  // Copy bytes so pdfjs transferring/detaching the ArrayBuffer never mutates caller buffer
  const dataCopy = new Uint8Array(bytes);
  const loadingTask = pdfjsLib.getDocument({
    data: dataCopy,
    cMapUrl: `${baseUrl}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${baseUrl}standard_fonts/`,
    wasmUrl: `${baseUrl}wasm/`,
    useSystemFonts: true,
  });
  return loadingTask.promise;
}

interface CachedPdfEntry {
  key: string;
  doc: pdfjsLib.PDFDocumentProxy;
  lastUsedAt: number;
}

const pdfDocCache = new Map<string, CachedPdfEntry>();
const pdfLoadInFlight = new Map<string, Promise<pdfjsLib.PDFDocumentProxy>>();
const MAX_CACHED_PDFS = 3;

function evictOldestPdfIfNeeded() {
  if (pdfDocCache.size <= MAX_CACHED_PDFS) return;
  let oldestKey: string | null = null;
  let oldestTime = Infinity;
  for (const [k, v] of pdfDocCache.entries()) {
    if (v.lastUsedAt < oldestTime) {
      oldestTime = v.lastUsedAt;
      oldestKey = k;
    }
  }
  if (oldestKey) {
    const entry = pdfDocCache.get(oldestKey);
    pdfDocCache.delete(oldestKey);
    if (entry) {
      void (entry.doc as unknown as { destroy?: () => Promise<void> }).destroy?.();
    }
  }
}

/**
 * Loads & caches a `PDFDocumentProxy` by `(notebookId, sourceId)` (or inline `pdfBase64`),
 * avoiding repeated multi-MB IPC transfers and re-parsing when inspecting multiple pages.
 */
export async function getOrLoadPdfDocument(args: {
  notebookId?: string | null;
  sourceId?: string | null;
  pdfBase64?: string | null;
}): Promise<pdfjsLib.PDFDocumentProxy> {
  const cacheKey =
    args.notebookId && args.sourceId ? `${args.notebookId}::${args.sourceId}` : null;

  if (cacheKey) {
    const hit = pdfDocCache.get(cacheKey);
    if (hit) {
      hit.lastUsedAt = Date.now();
      return hit.doc;
    }
    const pending = pdfLoadInFlight.get(cacheKey);
    if (pending) return pending;
  }

  const loader = (async () => {
    let b64 = args.pdfBase64 ?? '';
    if (!b64 && args.notebookId && args.sourceId) {
      const payload = await api.loadStudyMaterialView(args.notebookId, args.sourceId);
      b64 = payload.binaryBase64 ?? '';
    }
    if (!b64) {
      throw new Error('未能读取到 PDF 二进制数据');
    }
    const bytes = base64ToUint8Array(b64);
    const pdfDoc = await openPdfDocumentFromBytes(bytes);
    if (cacheKey) {
      pdfDocCache.set(cacheKey, { key: cacheKey, doc: pdfDoc, lastUsedAt: Date.now() });
      evictOldestPdfIfNeeded();
    }
    return pdfDoc;
  })();

  if (cacheKey) {
    pdfLoadInFlight.set(cacheKey, loader);
    try {
      return await loader;
    } finally {
      pdfLoadInFlight.delete(cacheKey);
    }
  }
  return loader;
}

export async function renderPdfPageToJpeg(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  maxWidthPx = 1280,
): Promise<{
  clampedPage: number;
  totalPages: number;
  width: number;
  height: number;
  imageBase64: string;
}> {
  const totalPages = pdfDoc.numPages;
  const clampedPage = Math.max(1, Math.min(pageNumber, totalPages));
  const page = await pdfDoc.getPage(clampedPage);
  const baseViewport = page.getViewport({ scale: 1 });
  const targetScale = Math.min(1.8, Math.max(1.0, maxWidthPx / Math.max(1, baseViewport.width)));
  const viewport = page.getViewport({ scale: targetScale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D 上下文不可用');
  }
  ctx.fillStyle = FIXED_COLORS.white;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport, canvas }).promise;

  const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
  const imageBase64 = dataUrl.replace(/^data:image\/\w+;base64,/, '');
  return {
    clampedPage,
    totalPages,
    width: canvas.width,
    height: canvas.height,
    imageBase64,
  };
}
