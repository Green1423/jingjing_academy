import { prefersReducedMotion } from '@/utils/motion';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import * as Dialog from '@radix-ui/react-dialog';
import type * as pdfjsLib from 'pdfjs-dist';
import { usePdfLazyPages } from '@/components/pdf/usePdfLazyPages';
import {
  BoxSelect,
  Camera,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MessageSquarePlus,
  Send,
  Sparkles,
  StickyNote,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import * as api from '@/api/kernel';
import type {
  InkStroke,
  MaterialAnnotationFile,
  MaterialStickyNote,
  MaterialViewPayload,
} from '@/types/models';
import {
  DEFAULT_INK_TOOL_CONFIG,
  InkAnnotationToolbar,
  InkSvgOverlay,
  type InkToolConfig,
} from '@/components/InkAnnotationStudio';
import {
  CanvasRulerOverlay,
  DEFAULT_RULER_STATE,
  type RulerState,
} from '@/components/CanvasRulerOverlay';
import { InlineMath, MathMarkdown } from '@/components/MathMarkdown';
import { FIXED_COLORS } from '@/theme/palette';
import { parseImageDataUrl, type ParsedImageDataUrl } from '@/utils/imageDataUrl';

/**
 * Full In-App Study Material Reader & Annotator:
 * - PDF (native pdfjs-dist vector-crisp canvas rendering page-by-page)
 * - Images (high-res zoomable viewer)
 * - Word (.docx structured paginated document)
 * - PowerPoint (.pptx 16:9 slide-by-slide viewer with speaker notes)
 * - Markdown / Code / Text
 * - Reference-matched Ballpoint / Highlighter (Straight-line!) / 10 Shapes / 3-mode Eraser + Sticky Notes,
 *   auto-saved per notebook material!
 */
export const MaterialViewerModal: React.FC = () => {
  const { docId,
    viewingMaterialId,
    closeMaterialViewer,
    startNewSession,
    showToast, } = useAcademyStore(
    useShallow((s) => ({ docId: s.doc.id, viewingMaterialId: s.viewingMaterialId, closeMaterialViewer: s.closeMaterialViewer, startNewSession: s.startNewSession, showToast: s.showToast })),
  );

  const [payload, setPayload] = useState<MaterialViewPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pageIdx, setPageIdx] = useState(0);
  const [pdfPageCount, setPdfPageCount] = useState(0);
  const [zoom, setZoom] = useState(1.2);
  const [inkConfig, setInkConfig] = useState<InkToolConfig>(DEFAULT_INK_TOOL_CONFIG);
  const [rulerState, setRulerState] = useState<RulerState>(DEFAULT_RULER_STATE);
  const [annotations, setAnnotations] = useState<MaterialAnnotationFile>({
    strokes: [],
    stickyNotes: [],
  });
  const [placingNote, setPlacingNote] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [captureMode, setCaptureMode] = useState(false);
  const [captureDrag, setCaptureDrag] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);
  const [capturedCrop, setCapturedCrop] = useState<{
    dataUrl: string;
    base64Data: string;
    mediaType: string;
    question: string;
    pageIndex: number;
  } | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);

  const imgViewerRef = useRef<HTMLImageElement>(null);
  const viewportScrollRef = useRef<HTMLDivElement>(null);
  const stageContainerRef = useRef<HTMLDivElement>(null);
  const saveTimerRef = useRef<number | null>(null);
  const pendingAnnotationSaveRef = useRef<{
    notebookId: string;
    materialId: string;
    annotations: MaterialAnnotationFile;
  } | null>(null);
  const pdfPageElementsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const pageIdxRef = useRef(0);
  const programmaticScrollRef = useRef<number | null>(null);
  const programmaticScrollTimerRef = useRef<number | null>(null);
  const zoomAnchorRef = useRef<{ pageNumber: number; offsetFromTop: number } | null>(null);

  const registerPdfPageElement = useCallback((pageNumber: number, el: HTMLDivElement | null) => {
    if (el) pdfPageElementsRef.current.set(pageNumber, el);
    else pdfPageElementsRef.current.delete(pageNumber);
  }, []);

  // Continuous PDF pages: IntersectionObserver-driven lazy getPage()/render()
  // (pages far from the scroll viewport release their canvases and render tasks).
  const {
    pageStates: pdfPageStates,
    nearPages: pdfNearPages,
    registerCanvasHost,
    retryPage: retryPdfPage,
    getPageDims,
    getPageCanvas,
  } = usePdfLazyPages({
    pdfDoc,
    pageCount: pdfPageCount,
    zoom,
    activePage: pageIdx,
    viewportScrollRef,
    pageElementsRef: pdfPageElementsRef,
  });

  const clearProgrammaticScrollLock = useCallback(() => {
    programmaticScrollRef.current = null;
    if (programmaticScrollTimerRef.current !== null) {
      window.clearTimeout(programmaticScrollTimerRef.current);
      programmaticScrollTimerRef.current = null;
    }
  }, []);

  // Most-visible page wins; ties resolve to the page nearest the viewport center.
  const syncActivePageFromViewport = useCallback(() => {
    const viewport = viewportScrollRef.current;
    if (!viewport) return;
    const viewportRect = viewport.getBoundingClientRect();
    if (viewportRect.height <= 0) return;
    const centerY = viewportRect.top + viewportRect.height / 2;
    let bestPage = -1;
    let bestVisible = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    pdfPageElementsRef.current.forEach((el, pageNumber) => {
      const rect = el.getBoundingClientRect();
      const visible = Math.max(
        0,
        Math.min(rect.bottom, viewportRect.bottom) - Math.max(rect.top, viewportRect.top),
      );
      const distance = Math.abs((rect.top + rect.bottom) / 2 - centerY);
      if (
        visible > bestVisible + 0.5 ||
        (Math.abs(visible - bestVisible) <= 0.5 && visible > 0 && distance < bestDistance)
      ) {
        bestPage = pageNumber - 1;
        bestVisible = visible;
        bestDistance = distance;
      }
    });
    if (bestPage >= 0 && bestPage !== pageIdxRef.current) {
      pageIdxRef.current = bestPage;
      setPageIdx(bestPage);
    }
  }, [viewportScrollRef]);

  useEffect(() => {
    pageIdxRef.current = pageIdx;
  }, [pageIdx]);

  const flushPendingAnnotationSave = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingAnnotationSaveRef.current;
    pendingAnnotationSaveRef.current = null;
    if (!pending) return;
    void api.saveStudyMaterialAnnotations(
      pending.notebookId,
      pending.materialId,
      pending.annotations,
    ).catch((err) => {
      showToast(`保存资料批注失败：${String(err)}`);
    });
  }, [showToast]);

  // Closing/replacing the viewer can happen within the 350ms debounce window.
  // Flush the snapshot against its captured material id instead of losing it.
  useEffect(() => () => flushPendingAnnotationSave(), [flushPendingAnnotationSave]);

  // Load material payload whenever viewingMaterialId changes
  useEffect(() => {
    flushPendingAnnotationSave();
    if (!viewingMaterialId) {
      setPayload(null);
      setPdfDoc(null);
      setPdfPageCount(0);
      clearProgrammaticScrollLock();
      return;
    }
    let cancelled = false;
    let releasePdf: (() => void) | undefined;
    clearProgrammaticScrollLock();
    setLoading(true);
    setError(null);
    setPageIdx(0);
    pageIdxRef.current = 0;
    setPdfDoc(null);
    setPdfPageCount(0);
    setPlacingNote(false);
    setEditingNoteId(null);
    setCaptureMode(false);
    setCapturedCrop(null);
    setCaptureDrag(null);

    (async () => {
      try {
        const res = await api.loadStudyMaterialView(docId, viewingMaterialId);
        if (cancelled) return;
        setPayload(res);
        setAnnotations(res.annotations ?? { strokes: [], stickyNotes: [] });

        if (res.renderKind === 'pdf') {
          if (!res.binaryBase64) throw new Error('未能读取到 PDF 二进制数据');
          const { acquirePdfDocument } = await import('@/utils/pdfEngine');
          if (cancelled) return;
          const { doc: loadedPdfDoc, release } = await acquirePdfDocument({
            notebookId: docId,
            sourceId: viewingMaterialId,
            pdfBase64: res.binaryBase64,
          });
          if (cancelled) {
            release();
            return;
          }
          releasePdf = release;
          setPdfDoc(loadedPdfDoc);
          setPdfPageCount(loadedPdfDoc.numPages);
          setPageIdx(0);
          pageIdxRef.current = 0;
        }
      } catch (e) {
        if (!cancelled) setError(String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      releasePdf?.();
    };
  }, [viewingMaterialId, docId, clearProgrammaticScrollLock, flushPendingAnnotationSave]);

  // Track the active PDF page while the user scrolls naturally (no wrap-around).
  useEffect(() => {
    if (payload?.renderKind !== 'pdf' || pdfPageCount <= 0) return;
    const viewport = viewportScrollRef.current;
    if (!viewport) return;
    let raf = 0;
    const runSync = () => {
      raf = 0;
      syncActivePageFromViewport();
    };
    const onScroll = () => {
      if (programmaticScrollRef.current !== null) return;
      if (raf) return;
      raf = requestAnimationFrame(runSync);
    };
    const releaseProgrammatic = () => {
      if (programmaticScrollRef.current === null) return;
      clearProgrammaticScrollLock();
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(runSync);
    };
    const onScrollEnd: EventListener = () => releaseProgrammatic();
    const onUserScrollIntent = () => releaseProgrammatic();
    viewport.addEventListener('scroll', onScroll, { passive: true });
    viewport.addEventListener('scrollend', onScrollEnd);
    viewport.addEventListener('wheel', onUserScrollIntent, { passive: true });
    viewport.addEventListener('touchstart', onUserScrollIntent, { passive: true });
    viewport.addEventListener('pointerdown', onUserScrollIntent);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      viewport.removeEventListener('scroll', onScroll);
      viewport.removeEventListener('scrollend', onScrollEnd);
      viewport.removeEventListener('wheel', onUserScrollIntent);
      viewport.removeEventListener('touchstart', onUserScrollIntent);
      viewport.removeEventListener('pointerdown', onUserScrollIntent);
    };
  }, [
    payload?.renderKind,
    pdfPageCount,
    viewingMaterialId,
    clearProgrammaticScrollLock,
    syncActivePageFromViewport,
  ]);

  // Re-evaluate the active page after a zoom/layout change settles.
  useEffect(() => {
    if (payload?.renderKind !== 'pdf' || pdfPageCount <= 0) return;
    const id = window.setTimeout(() => {
      if (programmaticScrollRef.current === null) syncActivePageFromViewport();
    }, 80);
    return () => window.clearTimeout(id);
  }, [zoom, pdfPageCount, payload?.renderKind, syncActivePageFromViewport]);

  // A drag marquee never survives a page/zoom change.
  useEffect(() => {
    setCaptureDrag(null);
  }, [pageIdx, zoom, captureMode]);

  useEffect(
    () => () => {
      if (programmaticScrollTimerRef.current !== null) {
        window.clearTimeout(programmaticScrollTimerRef.current);
      }
    },
    [],
  );

  const scrollToPdfPage = (targetIndex: number) => {
    const viewport = viewportScrollRef.current;
    if (!viewport || pdfPageCount <= 0) return;
    const target = Math.max(0, Math.min(pdfPageCount - 1, targetIndex));
    const el = pdfPageElementsRef.current.get(target + 1);
    if (!el) return;
    programmaticScrollRef.current = target;
    if (programmaticScrollTimerRef.current !== null) {
      window.clearTimeout(programmaticScrollTimerRef.current);
    }
    programmaticScrollTimerRef.current = window.setTimeout(() => {
      clearProgrammaticScrollLock();
      syncActivePageFromViewport();
    }, 900);
    pageIdxRef.current = target;
    setPageIdx(target);
    const top =
      viewport.scrollTop + el.getBoundingClientRect().top - viewport.getBoundingClientRect().top - 24;
    viewport.scrollTo({ top: Math.max(0, top), behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
  };

  // Keep the current PDF page anchored in the viewport while zooming.
  useLayoutEffect(() => {
    const anchor = zoomAnchorRef.current;
    if (!anchor) return;
    zoomAnchorRef.current = null;
    const viewport = viewportScrollRef.current;
    const el = pdfPageElementsRef.current.get(anchor.pageNumber);
    if (!viewport || !el) return;
    const currentOffset = el.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
    const delta = currentOffset - anchor.offsetFromTop;
    if (Math.abs(delta) > 0.5) viewport.scrollTop += delta;
  }, [zoom]);

  const changeZoom = (next: number) => {
    const viewport = viewportScrollRef.current;
    const anchor = pdfPageElementsRef.current.get(pageIdx + 1);
    if (payload?.renderKind === 'pdf' && viewport && anchor) {
      zoomAnchorRef.current = {
        pageNumber: pageIdx + 1,
        offsetFromTop: anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top,
      };
    }
    setZoom(next);
  };

  const scheduleSave = (nextAnn: MaterialAnnotationFile) => {
    setAnnotations(nextAnn);
    if (!viewingMaterialId) return;
    pendingAnnotationSaveRef.current = {
      notebookId: docId,
      materialId: viewingMaterialId,
      annotations: nextAnn,
    };
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      flushPendingAnnotationSave();
    }, 350);
  };

  if (!viewingMaterialId) return null;

  const totalPages =
    payload?.renderKind === 'pdf'
      ? Math.max(1, pdfPageCount)
      : payload?.renderKind === 'docx' || payload?.renderKind === 'pptx'
        ? Math.max(1, payload.sections.length)
        : 1;

  const currentSection = payload?.sections[Math.min(pageIdx, Math.max(0, (payload?.sections.length ?? 1) - 1))];
  const pageNotes = annotations.stickyNotes.filter((n) => n.pageIndex === pageIdx);

  const handleStageClickForNote = (e: React.MouseEvent<HTMLDivElement>, targetPageIndex = pageIdx) => {
    if (!placingNote) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = Math.max(5, Math.min(88, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(5, Math.min(88, ((e.clientY - rect.top) / rect.height) * 100));
    const newNote: MaterialStickyNote = {
      id: `note-${Date.now().toString(36)}`,
      pageIndex: targetPageIndex,
      xPct,
      yPct,
      text: '',
      color: FIXED_COLORS.amber,
      createdAt: new Date().toISOString(),
    };
    scheduleSave({
      ...annotations,
      stickyNotes: [...annotations.stickyNotes, newNote],
    });
    setEditingNoteId(newNote.id);
    setPlacingNote(false);
  };

  const captureFullVisualPage = (): ParsedImageDataUrl | null => {
    if (payload?.renderKind === 'pdf') {
      const c = getPageCanvas(pageIdx + 1);
      if (!c) return null;
      if (c.width > 0 && c.height > 0) {
        return parseImageDataUrl(c.toDataURL('image/jpeg', 0.88));
      }
    }
    if (payload?.renderKind === 'image' && payload.binaryBase64) {
      return parseImageDataUrl(payload.binaryBase64);
    }
    return null;
  };

  const cropVisualRegion = (
    rx: number,
    ry: number,
    rw: number,
    rh: number,
    stageW: number,
    stageH: number,
    pdfPageIndex?: number,
  ): ParsedImageDataUrl | null => {
    if (rw < 14 || rh < 14 || stageW <= 0 || stageH <= 0) return null;
    if (payload?.renderKind === 'pdf' && pdfPageIndex !== undefined) {
      const srcCanvas = getPageCanvas(pdfPageIndex + 1);
      if (!srcCanvas) return null;
      const sx = Math.max(0, Math.round((rx / stageW) * srcCanvas.width));
      const sy = Math.max(0, Math.round((ry / stageH) * srcCanvas.height));
      const sw = Math.min(srcCanvas.width - sx, Math.max(1, Math.round((rw / stageW) * srcCanvas.width)));
      const sh = Math.min(srcCanvas.height - sy, Math.max(1, Math.round((rh / stageH) * srcCanvas.height)));
      const out = document.createElement('canvas');
      out.width = sw;
      out.height = sh;
      const ctx = out.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = FIXED_COLORS.white;
      ctx.fillRect(0, 0, sw, sh);
      ctx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
      return parseImageDataUrl(out.toDataURL('image/jpeg', 0.9));
    }
    if (payload?.renderKind === 'image' && imgViewerRef.current) {
      const img = imgViewerRef.current;
      const natW = img.naturalWidth || img.width;
      const natH = img.naturalHeight || img.height;
      const sx = Math.max(0, Math.round((rx / stageW) * natW));
      const sy = Math.max(0, Math.round((ry / stageH) * natH));
      const sw = Math.min(natW - sx, Math.max(1, Math.round((rw / stageW) * natW)));
      const sh = Math.min(natH - sy, Math.max(1, Math.round((rh / stageH) * natH)));
      const out = document.createElement('canvas');
      out.width = sw;
      out.height = sh;
      const ctx = out.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      return parseImageDataUrl(out.toDataURL('image/jpeg', 0.9));
    }
    return null;
  };

  const handleSubmitCapturedCrop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payload || !capturedCrop) return;
    const title = payload.source.title;
    const cropPageIndex = capturedCrop.pageIndex;
    const q = capturedCrop.question.trim() || `请识图精讲我从《${title}》第 ${cropPageIndex + 1} 页框选截图的内容与公式！`;
    const imgPayload = { mediaType: capturedCrop.mediaType, base64Data: capturedCrop.base64Data };
    setCapturedCrop(null);
    setCaptureMode(false);
    closeMaterialViewer();
    await startNewSession(
      `【PDF/资料局部截图提问】来源：《${title}》（sourceId: ${payload.source.id}，第 ${cropPageIndex + 1} 页）。\n问题：${q}\n请直接识别附带的高清局部截图（含文字、公式、图表）并帮助我理解。`,
      `截图精读 · ${title.slice(0, 12)} P${cropPageIndex + 1}`,
      { targetStage: 'canvas', teachingMode: 'canvas-step', images: [imgPayload] },
    );
  };

  const handleAskAiAboutMaterial = async () => {
    if (!payload) return;
    const title = payload.source.title;
    const pageShot = captureFullVisualPage();
    if (payload.renderKind === 'pdf' && !pageShot) {
      showToast('当前页正在加载，请稍候再试');
      return;
    }
    const activePageNotes = annotations.stickyNotes.filter((n) => n.pageIndex === pageIdx);
    const noteSummary =
      activePageNotes.length > 0
        ? `\n我在第 ${pageIdx + 1} 页还做了 ${activePageNotes.length} 条批注：${activePageNotes
            .map((n) => `「${n.text}」`)
            .join('、')}`
        : '';
    closeMaterialViewer();
    const prompt =
      payload.renderKind === 'pdf'
        ? `请结合我附带的《${title}》（sourceId: ${payload.source.id}）第 ${pageIdx + 1} 页高清截图（如需继续阅读其他页可调用 \`read_pdf_pages\` 截图读取），带我精读本页核心内容与公式！${noteSummary}`
        : `请阅读学习资料《${title}》（sourceId: ${payload.source.id}），帮助我精读第 ${pageIdx + 1} 页的核心内容。${noteSummary}`;
    await startNewSession(
      prompt,
      `精读 · ${title.slice(0, 14)}`,
      pageShot
        ? {
            targetStage: 'canvas',
            teachingMode: 'canvas-step',
            images: [{ mediaType: pageShot.mediaType, base64Data: pageShot.base64Data }],
          }
        : undefined,
    );
  };

  const startCaptureDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!captureMode) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    e.currentTarget.setPointerCapture(e.pointerId);
    setCapturedCrop(null);
    setCaptureDrag({ startX: x, startY: y, curX: x, curY: y });
  };

  const moveCaptureDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!captureDrag) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setCaptureDrag((prev) =>
      prev ? { ...prev, curX: e.clientX - rect.left, curY: e.clientY - rect.top } : null,
    );
  };

  const finishCaptureDrag = (e: React.PointerEvent<HTMLDivElement>, pageIndex: number) => {
    if (!captureDrag) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const rx = Math.min(captureDrag.startX, captureDrag.curX);
    const ry = Math.min(captureDrag.startY, captureDrag.curY);
    const rw = Math.abs(captureDrag.curX - captureDrag.startX);
    const rh = Math.abs(captureDrag.curY - captureDrag.startY);
    setCaptureDrag(null);
    const cropped = cropVisualRegion(
      rx,
      ry,
      rw,
      rh,
      rect.width,
      rect.height,
      payload?.renderKind === 'pdf' ? pageIndex : undefined,
    );
    if (cropped) {
      setCapturedCrop({ ...cropped, question: '', pageIndex });
    } else {
      showToast(
        payload?.renderKind === 'pdf'
          ? '当前页还在加载或框选区域过小，请稍候重试'
          : '框选区域过小，请拖拽框选更大的公式或段落区域',
      );
    }
  };

  const renderCaptureSelection = () =>
    captureDrag ? (
      <div
        style={{
          left: Math.min(captureDrag.startX, captureDrag.curX),
          top: Math.min(captureDrag.startY, captureDrag.curY),
          width: Math.abs(captureDrag.curX - captureDrag.startX),
          height: Math.abs(captureDrag.curY - captureDrag.startY),
        }}
        className="absolute border-2 border-jj-cobalt bg-jj-cobalt/20 rounded-lg pointer-events-none"
      />
    ) : null;

  const renderStickyNotes = (notes: MaterialStickyNote[]) =>
    notes.map((note) => {
      const isEditing = editingNoteId === note.id;
      return (
        <div
          key={note.id}
          onClick={(e) => e.stopPropagation()}
          style={{ left: `${note.xPct}%`, top: `${note.yPct}%` }}
          className="absolute z-30"
        >
          {isEditing ? (
            <div className="w-56 p-2.5 rounded-2xl bg-jj-cream text-jj-brown-ink border border-jj-gold/60 shadow-xl space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold flex items-center gap-1 text-jj-11">
                  <StickyNote className="w-3 h-3" />
                  <span>页内批注</span>
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      scheduleSave({
                        ...annotations,
                        stickyNotes: annotations.stickyNotes.filter((n) => n.id !== note.id),
                      });
                      setEditingNoteId(null);
                    }}
                    className="p-0.5 text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)] rounded"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingNoteId(null)}
                    className="p-0.5 hover:bg-[var(--md-sys-color-scrim)]/10 rounded"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <textarea
                autoFocus
                rows={3}
                value={note.text}
                onChange={(e) => {
                  const text = e.target.value;
                  scheduleSave({
                    ...annotations,
                    stickyNotes: annotations.stickyNotes.map((n) =>
                      n.id === note.id ? { ...n, text } : n,
                    ),
                  });
                }}
                placeholder="写下你的批注与疑问..."
                className="w-full p-1.5 rounded-lg bg-[var(--md-sys-color-surface-container-lowest)]/80 border border-jj-gold/40 outline-none resize-none text-xs"
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setEditingNoteId(note.id)}
              className="max-w-[180px] px-2.5 py-1 rounded-full bg-jj-amber text-jj-amber-ink-deep text-jj-11 font-medium shadow-lg flex items-center gap-1 hover:scale-105 transition-transform"
            >
              <StickyNote className="w-3 h-3 shrink-0" />
              <span className="truncate"><InlineMath text={note.text || '点击填写批注'} /></span>
            </button>
          )}
        </div>
      );
    });

  return (
    <Dialog.Root open={Boolean(viewingMaterialId)} onOpenChange={(o) => !o && closeMaterialViewer()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-[var(--md-sys-color-scrim)]/75 z-50" />
        <Dialog.Content data-slot="dialog-content" className="fixed inset-3 md:inset-6 z-50 rounded-3xl bg-[var(--md-sys-color-surface)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl flex flex-col overflow-hidden">
          {/* Header & Reference Annotation Toolbar */}
          <div className="px-4 py-2.5 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] flex items-center justify-between gap-2 flex-wrap shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <Dialog.Title className="text-sm font-semibold truncate max-w-[200px] sm:max-w-[300px]">
                <InlineMath text={payload?.source.title ?? '打开学习资料...'} />
              </Dialog.Title>
              {payload && (
                <span className="px-2 py-0.5 rounded-full text-jj-10-5 uppercase font-mono bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]">
                  {payload.renderKind}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <InkAnnotationToolbar
                config={inkConfig}
                onChange={(next) => {
                  setPlacingNote(false);
                  if (next.activeTool !== 'pointer' || next.rulerEnabled) {
                    setCaptureMode(false);
                  }
                  if (next.rulerEnabled && !inkConfig.rulerEnabled) {
                    const stageEl =
                      payload?.renderKind === 'pdf'
                        ? pdfPageElementsRef.current.get(pageIdx + 1) ?? null
                        : stageContainerRef.current;
                    const scrollEl = viewportScrollRef.current;
                    if (stageEl) {
                      const stageRect = stageEl.getBoundingClientRect();
                      const w = stageRect.width || 720;
                      const h = stageRect.height || 900;
                      let cy = Math.min(h / 2, 320);
                      if (scrollEl) {
                        const scrollRect = scrollEl.getBoundingClientRect();
                        const visibleMidY = scrollRect.top + scrollRect.height / 2 - stageRect.top;
                        if (visibleMidY > 40 && visibleMidY < h - 40) {
                          cy = visibleMidY;
                        }
                      }
                      setRulerState({
                        cx: w / 2,
                        cy,
                        angleDeg: 0,
                        length: Math.min(520, Math.max(240, Math.round(w - 80))),
                        height: 58,
                      });
                    }
                  }
                  setInkConfig(next);
                }}
                strokeCount={annotations.strokes.filter((s) => (s.pageIndex ?? 0) === pageIdx).length}
                onClearAll={() => {
                  scheduleSave({
                    ...annotations,
                    strokes: annotations.strokes.filter((s) => (s.pageIndex ?? 0) !== pageIdx),
                  });
                  showToast('已清空本页手写批注');
                }}
              />

              <button
                type="button"
                onClick={() => {
                  setInkConfig((c) => ({ ...c, activeTool: 'pointer' }));
                  setCaptureMode(false);
                  setPlacingNote((v) => !v);
                }}
                className={`jj-btn-sm inline-flex items-center gap-1 px-2.5 rounded-full text-xs border transition-colors ${
                  placingNote
                    ? 'border-[var(--md-sys-color-tertiary)] bg-[var(--md-sys-color-tertiary)]/20 text-[var(--md-sys-color-tertiary)] font-medium'
                    : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]'
                }`}
                title="点击文档任意位置贴上文字批注便签"
              >
                <MessageSquarePlus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{placingNote ? '点击页面放置便签' : '+ 批注便签'}</span>
              </button>

              {(payload?.renderKind === 'pdf' || payload?.renderKind === 'image') && (
                <button
                  type="button"
                  onClick={() => {
                    setInkConfig((c) => ({ ...c, activeTool: 'pointer' }));
                    setPlacingNote(false);
                    setCapturedCrop(null);
                    setCaptureMode((v) => !v);
                  }}
                  className={`jj-btn-sm inline-flex items-center gap-1 px-2.5 rounded-full text-xs border transition-colors ${
                    captureMode
                      ? 'border-[var(--md-sys-color-tertiary)] bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] font-medium'
                      : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]'
                  }`}
                  title="在 PDF/图片上拖拽框选局部区域截图并直接识图问 AI"
                >
                  <BoxSelect className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{captureMode ? '拖拽框选中...' : '框选截图问 AI'}</span>
                </button>
              )}

              <div className="flex items-center gap-0.5 px-1 py-0.5 rounded-full bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]">
                <button
                  type="button"
                  onClick={() => changeZoom(Math.max(0.6, +(zoom - 0.15).toFixed(2)))}
                  className="jj-btn-sm jj-btn-icon p-1 rounded-full hover:bg-[var(--md-sys-color-surface-container-lowest)]/10"
                  title="缩小"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-jj-11 font-mono px-1.5">{Math.round(zoom * 100)}%</span>
                <button
                  type="button"
                  onClick={() => changeZoom(Math.min(2.4, +(zoom + 0.15).toFixed(2)))}
                  className="jj-btn-sm jj-btn-icon p-1 rounded-full hover:bg-[var(--md-sys-color-surface-container-lowest)]/10"
                  title="放大"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => void handleAskAiAboutMaterial()}
                className="jj-btn-sm inline-flex items-center gap-1.5 px-3 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90"
                title={
                  payload?.renderKind === 'pdf'
                    ? '截取当前 PDF 整页高清画面并让小鲸鱼视觉精讲'
                    : '让小鲸鱼精讲当前学习资料'
                }
              >
                {payload?.renderKind === 'pdf' ? (
                  <Camera className="w-3.5 h-3.5" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>{payload?.renderKind === 'pdf' ? '整页截图精讲' : '让小鲸鱼精讲'}</span>
              </button>

              <button
                type="button"
                onClick={closeMaterialViewer}
                className="jj-btn-sm jj-btn-icon p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                title="关闭资料阅读器"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Document Viewport with Per-Page Ink + Sticky Note Layer */}
          <div
            ref={viewportScrollRef}
            className={`flex-1 overflow-auto p-4 md:p-8 flex items-start bg-jj-obsidian ${
              payload?.renderKind === 'pdf' ? 'justify-center-safe' : 'justify-center'
            }`}
          >
            {loading ? (
              <div className="my-auto flex items-center gap-2 text-sm text-[var(--md-sys-color-on-surface-variant)]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>正在解析并加载资料...</span>
              </div>
            ) : error ? (
              <div className="my-auto max-w-md p-4 rounded-2xl bg-[var(--md-sys-color-error-container)] border border-[var(--md-sys-color-error)]/30 text-[var(--md-sys-color-error)] text-xs">
                加载失败：{error}
              </div>
            ) : payload ? (
              payload.renderKind === 'pdf' ? (
                <div className="flex w-max max-w-none shrink-0 flex-col items-center gap-6 md:gap-8">
                  {Array.from({ length: pdfPageCount }, (_, i) => i + 1).map((pageNumber) => {
                    const pageIndex = pageNumber - 1;
                    const isActive = pageIdx === pageIndex;
                    const runtime = pdfPageStates[pageNumber];
                    const status = runtime?.status ?? 'loading';
                    const isReady = status === 'ready';
                    const isWarm = isActive || pdfNearPages.has(pageNumber);
                    const dims = getPageDims(pageNumber);
                    return (
                      <div
                        key={pageNumber}
                        ref={(el) => registerPdfPageElement(pageNumber, el)}
                        data-pdf-page={pageNumber}
                        data-pdf-page-state={status}
                        data-pdf-page-active={isActive ? 'true' : 'false'}
                        data-pdf-page-near={isWarm ? 'true' : 'false'}
                        onClick={(e) => handleStageClickForNote(e, pageIndex)}
                        style={{ width: `${dims.width}px`, height: `${dims.height}px` }}
                        className={`relative shadow-2xl rounded-2xl overflow-hidden bg-jj-paper text-jj-ink ${
                          placingNote
                            ? 'cursor-copy'
                            : captureMode
                              ? 'cursor-crosshair select-none'
                              : ''
                        } ${isActive ? 'ring-1 ring-[var(--md-sys-color-primary)]/40' : ''}`}
                      >
                        <div
                          ref={(el) => registerCanvasHost(pageNumber, el)}
                          className="absolute inset-0 z-0"
                        />

                        {!isReady && (
                          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 px-6 text-center">
                            {status === 'error' ? (
                              <>
                                <div className="text-xs font-medium text-[var(--md-sys-color-error)]">
                                  第 {pageNumber} 页渲染失败
                                </div>
                                {runtime?.error && (
                                  <div className="max-w-xs break-words text-jj-11 text-jj-slate-text">
                                    {runtime.error}
                                  </div>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    retryPdfPage(pageNumber);
                                  }}
                                  className="mt-1 rounded-full border border-jj-cobalt/40 px-3 py-1 text-jj-11 text-jj-cobalt hover:bg-jj-cobalt/10"
                                >
                                  重新加载本页
                                </button>
                              </>
                            ) : (
                              <>
                                <Loader2 className="h-5 w-5 animate-spin text-jj-cobalt" />
                                <div className="text-xs font-medium text-jj-slate-text">
                                  正在加载第 {pageNumber} 页…
                                </div>
                              </>
                            )}
                            <div className="font-mono text-jj-11 text-jj-slate-text/80">
                              第 {pageNumber} / {pdfPageCount} 页
                            </div>
                          </div>
                        )}

                        {isReady && (
                          <span className="pointer-events-none absolute left-3 top-3 z-10 rounded-full bg-jj-obsidian/70 px-2 py-0.5 font-mono text-jj-10 text-jj-paper shadow">
                            第 {pageNumber} / {pdfPageCount} 页
                          </span>
                        )}

                        {/* Per-page ink (stroke list is filtered by pageIndex inside InkSvgOverlay) */}
                        <InkSvgOverlay
                          key={viewingMaterialId}
                          strokes={annotations.strokes}
                          config={inkConfig}
                          ruler={isActive && inkConfig.rulerEnabled ? rulerState : null}
                          pageIndex={pageIndex}
                          onChangeStrokes={(nextStrokes: InkStroke[]) =>
                            scheduleSave({ ...annotations, strokes: nextStrokes })
                          }
                          className="z-20"
                        />

                        {/* Ruler only on the active rendered page (coords relative to this page) */}
                        {isActive && isReady && inkConfig.rulerEnabled && !captureMode && (
                          <CanvasRulerOverlay
                            ruler={rulerState}
                            onChange={setRulerState}
                            onClose={() => setInkConfig((c) => ({ ...c, rulerEnabled: false }))}
                          />
                        )}

                        {renderStickyNotes(
                          annotations.stickyNotes.filter((n) => n.pageIndex === pageIndex),
                        )}

                        {/* Marquee capture only on the active rendered page, cropping this page's canvas */}
                        {isActive && isReady && captureMode && (
                          <div
                            data-pdf-capture-overlay={pageNumber}
                            onPointerDown={startCaptureDrag}
                            onPointerMove={moveCaptureDrag}
                            onPointerUp={(e) => finishCaptureDrag(e, pageIndex)}
                            className="absolute inset-0 z-40 bg-[var(--md-sys-color-scrim)]/10 touch-none"
                          >
                            {renderCaptureSelection()}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
              <div
                ref={stageContainerRef}
                onClick={handleStageClickForNote}
                className={`relative shadow-2xl rounded-2xl overflow-hidden bg-jj-paper text-jj-ink ${
                  placingNote ? 'cursor-copy' : captureMode ? 'cursor-crosshair select-none' : ''
                }`}
              >
                {/* 2. Native Image Viewer */}
                {payload.renderKind === 'image' && payload.binaryBase64 ? (
                  /* 2. Native Image Viewer */
                  <img
                    ref={imgViewerRef}
                    src={payload.binaryBase64}
                    alt={payload.source.title}
                    style={{ width: `${Math.round(760 * zoom)}px` }}
                    className="block max-w-none select-none"
                    draggable={false}
                  />
                ) : payload.renderKind === 'pptx' && currentSection ? (
                  /* 3. PowerPoint 16:9 Slide Viewer */
                  <div
                    style={{
                      width: `${Math.round(860 * zoom)}px`,
                      minHeight: `${Math.round(484 * zoom)}px`,
                    }}
                    className="p-10 md:p-14 flex flex-col justify-between bg-jj-paper text-jj-ink"
                  >
                    <div className="space-y-4">
                      <div className="text-xs font-mono text-jj-cobalt uppercase tracking-wider">
                        Slide {currentSection.index} / {totalPages}
                      </div>
                      <h2 className="text-2xl md:text-3xl font-bold leading-snug">
                        <InlineMath text={currentSection.title} />
                      </h2>
                      <div className="space-y-2.5 text-jj-15 leading-relaxed">
                        {currentSection.blocks.slice(1).map((b, bi) => (
                          <p key={bi} className="pl-3 border-l-2 border-jj-cobalt/30">
                            <InlineMath text={b} />
                          </p>
                        ))}
                      </div>
                    </div>
                    {currentSection.notes && (
                      <div className="mt-8 pt-4 border-t border-jj-ink/10 text-xs text-jj-slate-text">
                        <strong>演讲者备注：</strong>
                        <InlineMath text={currentSection.notes} />
                      </div>
                    )}
                  </div>
                ) : payload.renderKind === 'docx' && currentSection ? (
                  /* 4. Word Paginated Document Viewer */
                  <div
                    style={{ width: `${Math.round(760 * zoom)}px`, minHeight: '840px' }}
                    className="p-10 md:p-14 space-y-4 bg-jj-paper text-jj-ink"
                  >
                    <div className="text-xs text-jj-slate-text border-b border-jj-ink/10 pb-2 flex justify-between">
                      <span><InlineMath text={payload.source.title} /></span>
                      <span>第 {currentSection.index} / {totalPages} 页</span>
                    </div>
                    {currentSection.blocks.map((para, pi) => (
                      <p key={pi} className="text-jj-15 leading-[1.85] text-jj-ink">
                        <InlineMath text={para} />
                      </p>
                    ))}
                  </div>
                ) : (
                  /* 5. Markdown / Text / Code Viewer */
                  <div
                    style={{ width: `${Math.round(780 * zoom)}px`, minHeight: '620px' }}
                    className="p-8 md:p-12 bg-jj-paper text-jj-ink slide-paper-scope"
                  >
                    <MathMarkdown
                      content={currentSection?.blocks.join('\n\n') ?? payload.source.content}
                      className="text-jj-ink"
                    />
                  </div>
                )}

                {/* Interactive Image Marquee Screenshot Capture Overlay */}
                {captureMode && (
                  <div
                    data-pdf-capture-overlay="image"
                    onPointerDown={startCaptureDrag}
                    onPointerMove={moveCaptureDrag}
                    onPointerUp={(e) => finishCaptureDrag(e, pageIdx)}
                    className="absolute inset-0 z-40 bg-[var(--md-sys-color-scrim)]/10 touch-none"
                  >
                    {renderCaptureSelection()}
                  </div>
                )}

                {/* Per-Page Ink / Highlighter / 10-Shapes / 3-Mode Eraser Overlay */}
                <InkSvgOverlay
                  key={viewingMaterialId}
                  strokes={annotations.strokes}
                  config={inkConfig}
                  ruler={inkConfig.rulerEnabled ? rulerState : null}
                  pageIndex={pageIdx}
                  onChangeStrokes={(nextStrokes: InkStroke[]) =>
                    scheduleSave({ ...annotations, strokes: nextStrokes })
                  }
                  className="z-20"
                />

                {/* Interactive Straight-Edge Ruler Overlay (works across PDF, Image, Word, PPT, MD) */}
                {inkConfig.rulerEnabled && !captureMode && (
                  <CanvasRulerOverlay
                    ruler={rulerState}
                    onChange={setRulerState}
                    onClose={() => setInkConfig((c) => ({ ...c, rulerEnabled: false }))}
                  />
                )}

                {/* Sticky Note Annotations on this Page */}
                {renderStickyNotes(pageNotes)}
              </div>
              )
            ) : null}
          </div>

          {/* Captured PDF Screenshot Ask Popover */}
          {capturedCrop && (
            <form
              onSubmit={(e) => void handleSubmitCapturedCrop(e)}
              className="px-4 py-3 border-t border-[var(--md-sys-color-primary)]/40 bg-[var(--md-sys-color-surface-container-high)] flex items-center gap-3 flex-wrap shrink-0"
            >
              <img
                src={capturedCrop.dataUrl}
                alt="PDF局部截图"
                className="h-14 max-w-[120px] rounded-xl object-contain border border-jj-paper/15 bg-[var(--md-sys-color-surface-container-lowest)] shrink-0"
              />
              <input
                type="text"
                autoFocus
                value={capturedCrop.question}
                onChange={(e) =>
                  setCapturedCrop((prev) => (prev ? { ...prev, question: e.target.value } : null))
                }
                placeholder="输入对这段 PDF 截图的问题（留空直接识图精讲）..."
                className="flex-1 min-w-[200px] px-3 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCapturedCrop(null)}
                  className="jj-btn-sm px-3 rounded-full text-xs text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-lowest)]/5"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="jj-btn-sm inline-flex items-center gap-1.5 px-3.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>发给小鲸鱼识图精讲</span>
                </button>
              </div>
            </form>
          )}

          {/* Bottom Page Navigation Bar */}
          {totalPages > 1 && (
            <div className="px-4 py-2 border-t border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] flex items-center justify-center gap-3 text-xs shrink-0">
              <button
                type="button"
                disabled={pageIdx === 0}
                onClick={() => {
                  if (payload?.renderKind === 'pdf') scrollToPdfPage(pageIdx - 1);
                  else setPageIdx((p) => Math.max(0, p - 1));
                }}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-35"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>上一页</span>
              </button>
              <span className="font-mono">
                第 {pageIdx + 1} / {totalPages} 页
              </span>
              {payload?.renderKind === 'pdf' && (
                <span className="hidden text-jj-11 text-[var(--md-sys-color-on-surface-variant)] sm:inline">
                  · 上下滚动浏览
                </span>
              )}
              <button
                type="button"
                disabled={pageIdx >= totalPages - 1}
                onClick={() => {
                  if (payload?.renderKind === 'pdf') scrollToPdfPage(pageIdx + 1);
                  else setPageIdx((p) => Math.min(totalPages - 1, p + 1));
                }}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-35"
              >
                <span>下一页</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
