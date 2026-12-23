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
  try {
    return await loadingTask.promise;
  } catch (error) {
    await loadingTask.destroy().catch(reportCleanupError);
    throw error;
  }
}

function reportCleanupError(error: unknown) {
  console.warn('PDF 资源释放失败', error);
}

interface CachedPdfEntry {
  promise: Promise<pdfjsLib.PDFDocumentProxy>;
  readers: number;
}

// Map insertion order is the LRU order. Loading, viewing and rendering all
// hold a reader until release. Evict only idle entries, never an open viewer.
const pdfDocCache = new Map<string, CachedPdfEntry>();
const MAX_CACHED_PDFS = 3;

function evictIdlePdfs() {
  for (const [key, entry] of pdfDocCache) {
    if (pdfDocCache.size <= MAX_CACHED_PDFS) break;
    if (entry.readers) continue;
    pdfDocCache.delete(key);
    void entry.promise.then(doc => doc.loadingTask.destroy()).catch(reportCleanupError);
  }
}

interface PdfSource {
  notebookId?: string | null;
  sourceId?: string | null;
  pdfBase64?: string | null;
}

async function loadPdf(args: PdfSource) {
  let b64 = args.pdfBase64;
  if (!b64 && args.notebookId && args.sourceId) {
    const payload = await api.loadStudyMaterialView(args.notebookId, args.sourceId);
    b64 = payload.binaryBase64;
  }
  if (!b64) throw new Error('未能读取到 PDF 二进制数据');
  return openPdfDocumentFromBytes(base64ToUint8Array(b64));
}

export async function acquirePdfDocument(args: PdfSource) {
  const key = args.notebookId && args.sourceId ? JSON.stringify([args.notebookId, args.sourceId]) : null;
  const entry = (key && pdfDocCache.get(key)) || { promise: loadPdf(args), readers: 0 };
  entry.readers++;
  if (key) {
    pdfDocCache.delete(key);
    pdfDocCache.set(key, entry);
  }
  try {
    const doc = await entry.promise;
    evictIdlePdfs();
    let released = false;
    return {
      doc,
      release() {
        if (released) return;
        released = true;
        entry.readers--;
        if (key) evictIdlePdfs();
        else void doc.loadingTask.destroy().catch(reportCleanupError);
      },
    };
  } catch (error) {
    entry.readers--;
    if (key && pdfDocCache.get(key) === entry) pdfDocCache.delete(key);
    throw error;
  }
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
