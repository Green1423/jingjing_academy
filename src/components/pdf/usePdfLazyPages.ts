import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as pdfjsLib from 'pdfjs-dist';
import { FIXED_COLORS } from '@/theme/palette';

/** Rendered PDF pixels per CSS viewport unit (matches the legacy single-page canvas). */
export const PDF_RENDER_SCALE = 1.35;
/** Pages within this distance of the scrollport are kept mounted/rendered. */
const PDF_NEAR_ROOT_MARGIN = '800px 0px';
/** Placeholder A4-ish base size (in PDF units) until a real page viewport is known. */
const PDF_PLACEHOLDER_BASE = { width: 595, height: 842 };

export type PdfPageStatus = 'loading' | 'ready' | 'error';

export interface PdfPageRuntimeState {
  status: PdfPageStatus;
  error?: string;
}

export interface PdfPageDims {
  width: number;
  height: number;
}

interface PdfRenderJob {
  zoom: number;
  task: pdfjsLib.RenderTask | null;
  cancelled: boolean;
}

export interface PdfLazyPagesApi {
  /** Per-page runtime status (missing entry = untouched placeholder). */
  pageStates: Record<number, PdfPageRuntimeState>;
  /** Page numbers currently inside the observer's near-viewport window. */
  nearPages: Set<number>;
  /** 1-based page number → DOM host that receives the lazily-created canvas. */
  registerCanvasHost: (pageNumber: number, el: HTMLDivElement | null) => void;
  retryPage: (pageNumber: number) => void;
  /** Display size (CSS px) at the current zoom; falls back to an A4 placeholder. */
  getPageDims: (pageNumber: number) => PdfPageDims;
  /** The rendered canvas for a page, or null while it is a placeholder/loading. */
  getPageCanvas: (pageNumber: number) => HTMLCanvasElement | null;
}

interface PdfLazyPagesParams {
  pdfDoc: pdfjsLib.PDFDocumentProxy | null;
  pageCount: number;
  zoom: number;
  /** 0-based active page index (always kept rendered even before observer fires). */
  activePage: number;
  viewportScrollRef: { current: HTMLDivElement | null };
  /** 1-based page number → DOM wrapper with `data-pdf-page`. */
  pageElementsRef: { current: Map<number, HTMLDivElement> };
}

function isRenderingCancelled(err: unknown): boolean {
  const name = (err as { name?: string } | null)?.name ?? '';
  const message = err instanceof Error ? err.message : String(err ?? '');
  return name === 'RenderingCancelledException' || message.includes('RenderingCancelledException');
}

/**
 * Lazy, bounded-memory page rendering for the continuous PDF scroller.
 *
 * - A single IntersectionObserver over all page wrappers (root = scroll viewport,
 *   rootMargin ~800px) decides which pages are "near".
 * - Only near pages plus the active page call `pdfDoc.getPage()` / `page.render()`.
 * - Pages that leave the window have their canvas removed and in-flight render tasks
 *   cancelled (RenderingCancelledException is swallowed).
 * - A canvas is created fresh for every render generation (so a zoom change never
 *   races an old render on the same canvas).
 */
export function usePdfLazyPages({
  pdfDoc,
  pageCount,
  zoom,
  activePage,
  viewportScrollRef,
  pageElementsRef,
}: PdfLazyPagesParams): PdfLazyPagesApi {
  const [pageStates, setPageStates] = useState<Record<number, PdfPageRuntimeState>>({});
  const [baseSizes, setBaseSizes] = useState<Record<number, PdfPageDims>>({});
  const [nearPages, setNearPages] = useState<Set<number>>(() => new Set());
  const [retryNonce, setRetryNonce] = useState(0);

  const canvasHostsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const jobsRef = useRef<Map<number, PdfRenderJob>>(new Map());
  const readyZoomRef = useRef<Map<number, number>>(new Map());

  const registerCanvasHost = useCallback((pageNumber: number, el: HTMLDivElement | null) => {
    if (el) canvasHostsRef.current.set(pageNumber, el);
    else canvasHostsRef.current.delete(pageNumber);
  }, []);

  const getPageCanvas = useCallback((pageNumber: number): HTMLCanvasElement | null => {
    const host = canvasHostsRef.current.get(pageNumber);
    const canvas = host?.querySelector<HTMLCanvasElement>('canvas[data-pdf-page-canvas]') ?? null;
    if (!canvas || canvas.width <= 0 || canvas.height <= 0) return null;
    return canvas;
  }, []);

  const cancelAllJobs = useCallback(() => {
    for (const job of jobsRef.current.values()) {
      job.cancelled = true;
      try {
        job.task?.cancel();
      } catch {
        // ignore already-finished render tasks
      }
    }
    jobsRef.current.clear();
    readyZoomRef.current.clear();
    for (const host of canvasHostsRef.current.values()) host.replaceChildren();
  }, []);

  // Reset all per-document runtime when a document is loaded / closed / replaced.
  useEffect(() => {
    cancelAllJobs();
    setPageStates({});
    setBaseSizes({});
    setNearPages(new Set());
    setRetryNonce(0);
  }, [pdfDoc, cancelAllJobs]);

  // Cancel outstanding renders when the viewer unmounts.
  useEffect(() => () => cancelAllJobs(), [cancelAllJobs]);

  // Observe page wrappers near the scroll viewport.
  useEffect(() => {
    const root = viewportScrollRef.current;
    if (!pdfDoc || pageCount <= 0 || !root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        setNearPages((prev) => {
          const next = new Set(prev);
          let changed = false;
          for (const entry of entries) {
            const pageNumber = Number((entry.target as HTMLElement).dataset.pdfPage ?? '0');
            if (!pageNumber) continue;
            if (entry.isIntersecting) {
              if (!next.has(pageNumber)) {
                next.add(pageNumber);
                changed = true;
              }
            } else if (next.delete(pageNumber)) {
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      },
      { root, rootMargin: PDF_NEAR_ROOT_MARGIN, threshold: 0.01 },
    );
    pageElementsRef.current.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [pdfDoc, pageCount, viewportScrollRef, pageElementsRef]);

  // Reconcile the wanted page window against running/ready renders.
  useEffect(() => {
    if (!pdfDoc || pageCount <= 0) return;
    const doc = pdfDoc;
    const desired = new Set<number>(nearPages);
    desired.add(Math.min(pageCount, Math.max(1, activePage + 1)));

    const discard = (pageNumber: number) => {
      const job = jobsRef.current.get(pageNumber);
      if (job) {
        job.cancelled = true;
        try {
          job.task?.cancel();
        } catch {
          // ignore
        }
        jobsRef.current.delete(pageNumber);
      }
      canvasHostsRef.current.get(pageNumber)?.replaceChildren();
      readyZoomRef.current.delete(pageNumber);
      // The placeholder already defaults to loading. Avoid retaining one
      // copied status entry for every page visited during a long read.
      setPageStates((prev) => {
        if (!prev[pageNumber]) return prev;
        const next = { ...prev };
        delete next[pageNumber];
        return next;
      });
    };

    const tracked = new Set<number>([...jobsRef.current.keys(), ...readyZoomRef.current.keys()]);
    for (const pageNumber of tracked) {
      if (!desired.has(pageNumber)) discard(pageNumber);
    }

    const start = (pageNumber: number, targetZoom: number) => {
      const previous = jobsRef.current.get(pageNumber);
      if (previous) {
        previous.cancelled = true;
        try {
          previous.task?.cancel();
        } catch {
          // ignore
        }
      }
      canvasHostsRef.current.get(pageNumber)?.replaceChildren();
      readyZoomRef.current.delete(pageNumber);
      const job: PdfRenderJob = { zoom: targetZoom, task: null, cancelled: false };
      jobsRef.current.set(pageNumber, job);
      setPageStates((prev) =>
        prev[pageNumber]?.status === 'loading' ? prev : { ...prev, [pageNumber]: { status: 'loading' } },
      );

      void (async () => {
        try {
          const page = await doc.getPage(pageNumber);
          if (job.cancelled || jobsRef.current.get(pageNumber) !== job) return;

          const base = page.getViewport({ scale: 1 });
          setBaseSizes((prev) => {
            const old = prev[pageNumber];
            if (old && Math.abs(old.width - base.width) < 0.01 && Math.abs(old.height - base.height) < 0.01) return prev;
            return { ...prev, [pageNumber]: { width: base.width, height: base.height } };
          });

          const viewport = page.getViewport({ scale: targetZoom * PDF_RENDER_SCALE });
          const width = Math.max(1, Math.floor(viewport.width));
          const height = Math.max(1, Math.floor(viewport.height));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          canvas.dataset.pdfPageCanvas = String(pageNumber);
          canvas.className = 'block';
          canvas.style.width = `${width}px`;
          canvas.style.height = `${height}px`;
          canvas.setAttribute('aria-label', `PDF 第 ${pageNumber} 页`);

          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Canvas 2D 上下文不可用');
          ctx.fillStyle = FIXED_COLORS.white;
          ctx.fillRect(0, 0, width, height);

          const task = page.render({ canvasContext: ctx, viewport, canvas });
          job.task = task;
          await task.promise;
          if (job.cancelled || jobsRef.current.get(pageNumber) !== job) return;

          const host = canvasHostsRef.current.get(pageNumber);
          if (!host) return;
          host.replaceChildren(canvas);
          jobsRef.current.delete(pageNumber);
          readyZoomRef.current.set(pageNumber, targetZoom);
          setPageStates((prev) => ({ ...prev, [pageNumber]: { status: 'ready' } }));
        } catch (err) {
          if (job.cancelled || jobsRef.current.get(pageNumber) !== job) return;
          jobsRef.current.delete(pageNumber);
          if (isRenderingCancelled(err)) return;
          const message = err instanceof Error ? err.message : String(err ?? '');
          console.warn(`PDF page ${pageNumber} render failed:`, err);
          setPageStates((prev) => ({
            ...prev,
            [pageNumber]: { status: 'error', error: message || '渲染失败' },
          }));
        }
      })();
    };

    for (const pageNumber of desired) {
      if (pageNumber < 1 || pageNumber > pageCount) continue;
      if (readyZoomRef.current.get(pageNumber) === zoom) continue;
      const current = jobsRef.current.get(pageNumber);
      if (current && current.zoom === zoom && !current.cancelled) continue;
      start(pageNumber, zoom);
    }
    // `retryNonce` only exists to force this reconcile pass to run again.
    void retryNonce;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfDoc, pageCount, zoom, activePage, nearPages, retryNonce]);

  const retryPage = useCallback((pageNumber: number) => {
    const job = jobsRef.current.get(pageNumber);
    if (job) {
      job.cancelled = true;
      try {
        job.task?.cancel();
      } catch {
        // ignore
      }
      jobsRef.current.delete(pageNumber);
    }
    readyZoomRef.current.delete(pageNumber);
    canvasHostsRef.current.get(pageNumber)?.replaceChildren();
    setPageStates((prev) => ({ ...prev, [pageNumber]: { status: 'loading' } }));
    setRetryNonce((value) => value + 1);
  }, []);

  const fallbackBase = useMemo(() => {
    if (baseSizes[1]) return baseSizes[1];
    const firstKey = Object.keys(baseSizes)[0];
    return firstKey ? baseSizes[Number(firstKey)] : PDF_PLACEHOLDER_BASE;
  }, [baseSizes]);

  const getPageDims = useCallback(
    (pageNumber: number): PdfPageDims => {
      const base = baseSizes[pageNumber] ?? fallbackBase;
      const scale = zoom * PDF_RENDER_SCALE;
      return {
        width: Math.max(1, Math.floor(base.width * scale)),
        height: Math.max(1, Math.floor(base.height * scale)),
      };
    },
    [baseSizes, fallbackBase, zoom],
  );

  return { pageStates, nearPages, registerCanvasHost, retryPage, getPageDims, getPageCanvas };
}
