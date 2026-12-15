import React, { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type * as pdfjsLib from 'pdfjs-dist';
import { getOrLoadPdfDocument } from '@/utils/pdfEngine';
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
  const {
    doc,
    viewingMaterialId,
    closeMaterialViewer,
    startNewSession,
    showToast,
  } = useAcademyStore();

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
    question: string;
  } | null>(null);

  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const pdfRenderTaskRef = useRef<{ cancel?: () => void } | null>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement>(null);
  const imgViewerRef = useRef<HTMLImageElement>(null);
  const viewportScrollRef = useRef<HTMLDivElement>(null);
  const stageContainerRef = useRef<HTMLDivElement>(null);
  const saveTimerRef = useRef<number | null>(null);

  // Load material payload whenever viewingMaterialId changes
  useEffect(() => {
    if (!viewingMaterialId) {
      setPayload(null);
      pdfDocRef.current = null;
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPageIdx(0);
    setPdfPageCount(0);

    (async () => {
      try {
        const res = await api.loadStudyMaterialView(doc.id, viewingMaterialId);
        if (cancelled) return;
        setPayload(res);
        setAnnotations(res.annotations ?? { strokes: [], stickyNotes: [] });

        if (res.renderKind === 'pdf' && res.binaryBase64) {
          const pdfDoc = await getOrLoadPdfDocument({
            notebookId: doc.id,
            sourceId: viewingMaterialId,
            pdfBase64: res.binaryBase64,
          });
          if (cancelled) return;
          pdfDocRef.current = pdfDoc;
          setPdfPageCount(pdfDoc.numPages);
        }
      } catch (e) {
        if (!cancelled) setError(String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [viewingMaterialId, doc.id]);

  // Render active PDF page onto `<canvas>` (cancels any overlapping render safely)
  useEffect(() => {
    if (payload?.renderKind !== 'pdf' || !pdfDocRef.current || pdfPageCount === 0) return;
    let cancelled = false;
    try {
      pdfRenderTaskRef.current?.cancel?.();
    } catch {
      // ignore
    }
    (async () => {
      try {
        const pdfDoc = pdfDocRef.current;
        const canvas = pdfCanvasRef.current;
        if (!pdfDoc || !canvas) return;
        const page = await pdfDoc.getPage(Math.min(pageIdx + 1, pdfDoc.numPages));
        if (cancelled) return;
        const viewport = page.getViewport({ scale: zoom * 1.35 });
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        ctx.fillStyle = FIXED_COLORS.white;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const renderTask = page.render({ canvasContext: ctx, viewport, canvas });
        pdfRenderTaskRef.current = renderTask;
        await renderTask.promise;
      } catch (e) {
        const msg = String(e ?? '');
        if (!cancelled && !msg.includes('RenderingCancelledException')) {
          console.warn('PDF render error:', e);
          setError(`PDF 第 ${pageIdx + 1} 页渲染失败：${msg}`);
        }
      }
    })();
    return () => {
      cancelled = true;
      try {
        pdfRenderTaskRef.current?.cancel?.();
      } catch {
        // ignore
      }
    };
  }, [payload?.renderKind, pageIdx, pdfPageCount, zoom]);

  const scheduleSave = (nextAnn: MaterialAnnotationFile) => {
    setAnnotations(nextAnn);
    if (!viewingMaterialId) return;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      void api.saveStudyMaterialAnnotations(doc.id, viewingMaterialId, nextAnn);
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

  const handleStageClickForNote = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!placingNote) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = Math.max(5, Math.min(88, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(5, Math.min(88, ((e.clientY - rect.top) / rect.height) * 100));
    const newNote: MaterialStickyNote = {
      id: `note-${Date.now().toString(36)}`,
      pageIndex: pageIdx,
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

  const captureFullVisualPage = (): { dataUrl: string; base64Data: string } | null => {
    if (payload?.renderKind === 'pdf' && pdfCanvasRef.current) {
      const c = pdfCanvasRef.current;
      if (c.width > 0 && c.height > 0) {
        const dataUrl = c.toDataURL('image/jpeg', 0.88);
        return { dataUrl, base64Data: dataUrl.replace(/^data:image\/\w+;base64,/, '') };
      }
    }
    if (payload?.renderKind === 'image' && payload.binaryBase64) {
      const dataUrl = payload.binaryBase64;
      return { dataUrl, base64Data: dataUrl.replace(/^data:image\/\w+;base64,/, '') };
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
  ): { dataUrl: string; base64Data: string } | null => {
    if (rw < 14 || rh < 14 || stageW <= 0 || stageH <= 0) return null;
    if (payload?.renderKind === 'pdf' && pdfCanvasRef.current) {
      const srcCanvas = pdfCanvasRef.current;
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
      const dataUrl = out.toDataURL('image/jpeg', 0.9);
      return { dataUrl, base64Data: dataUrl.replace(/^data:image\/\w+;base64,/, '') };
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
      const dataUrl = out.toDataURL('image/jpeg', 0.9);
      return { dataUrl, base64Data: dataUrl.replace(/^data:image\/\w+;base64,/, '') };
    }
    return null;
  };

  const handleSubmitCapturedCrop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payload || !capturedCrop) return;
    const title = payload.source.title;
    const q = capturedCrop.question.trim() || `请识图精讲我从《${title}》第 ${pageIdx + 1} 页框选截图的内容与公式！`;
    const imgPayload = { mediaType: 'image/jpeg', base64Data: capturedCrop.base64Data };
    setCapturedCrop(null);
    setCaptureMode(false);
    closeMaterialViewer();
    await startNewSession(
      `【PDF/资料局部截图提问】来源：《${title}》（sourceId: ${payload.source.id}，第 ${pageIdx + 1} 页）。\n问题：${q}\n请直接识别附带的高清局部截图（含文字、公式、图表）并一步步讲明白！`,
      `截图精读 · ${title.slice(0, 12)} P${pageIdx + 1}`,
      { targetStage: 'canvas', teachingMode: 'canvas-step', images: [imgPayload] },
    );
  };

  const handleAskAiAboutMaterial = async () => {
    if (!payload) return;
    const title = payload.source.title;
    const pageShot = captureFullVisualPage();
    const noteSummary =
      annotations.stickyNotes.length > 0
        ? `\n我在第 ${pageIdx + 1} 页还做了 ${annotations.stickyNotes.length} 条批注：${annotations.stickyNotes
            .map((n) => `「${n.text}」`)
            .join('、')}`
        : '';
    closeMaterialViewer();
    const prompt =
      payload.renderKind === 'pdf'
        ? `请结合我附带的《${title}》（sourceId: ${payload.source.id}）第 ${pageIdx + 1} 页高清截图（如需继续阅读其他页可调用 \`read_pdf_pages\` 截图读取），带我精读本页核心内容与公式！${noteSummary}`
        : `请先调用 read_study_file 读取学习资料《${title}》（sourceId: ${payload.source.id}），重点带我精读第 ${pageIdx + 1} 页的核心内容！${noteSummary}`;
    await startNewSession(
      prompt,
      `精读 · ${title.slice(0, 14)}`,
      pageShot
        ? {
            targetStage: 'canvas',
            teachingMode: 'canvas-step',
            images: [{ mediaType: 'image/jpeg', base64Data: pageShot.base64Data }],
          }
        : undefined,
    );
  };

  return (
    <Dialog.Root open={Boolean(viewingMaterialId)} onOpenChange={(o) => !o && closeMaterialViewer()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/75 backdrop-blur-xs z-50" />
        <Dialog.Content className="fixed inset-3 md:inset-6 z-50 rounded-3xl bg-[var(--md-sys-color-surface)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl flex flex-col overflow-hidden">
          {/* Header & Reference Annotation Toolbar */}
          <div className="px-4 py-2.5 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] flex items-center justify-between gap-2 flex-wrap shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <Dialog.Title className="text-sm font-semibold truncate max-w-[200px] sm:max-w-[300px]">
                {payload?.source.title ?? '打开学习资料...'}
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
                    const stageEl = stageContainerRef.current;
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
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs border transition-colors ${
                  placingNote
                    ? 'border-amber-400 bg-amber-400/20 text-amber-300 font-medium'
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
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs border transition-colors ${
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
                  onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))}
                  className="p-1 rounded-full hover:bg-white/10"
                  title="缩小"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-jj-11 font-mono px-1.5">{Math.round(zoom * 100)}%</span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.4, +(z + 0.15).toFixed(2)))}
                  className="p-1 rounded-full hover:bg-white/10"
                  title="放大"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => void handleAskAiAboutMaterial()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90"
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
                className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                title="关闭资料阅读器"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Document Viewport with Per-Page Ink + Sticky Note Layer */}
          <div
            ref={viewportScrollRef}
            className="flex-1 overflow-auto p-4 md:p-8 flex justify-center items-start bg-jj-obsidian"
          >
            {loading ? (
              <div className="my-auto flex items-center gap-2 text-sm text-[var(--md-sys-color-on-surface-variant)]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>正在解析并加载资料...</span>
              </div>
            ) : error ? (
              <div className="my-auto max-w-md p-4 rounded-2xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs">
                加载失败：{error}
              </div>
            ) : payload ? (
              <div
                ref={stageContainerRef}
                onClick={handleStageClickForNote}
                className={`relative shadow-2xl rounded-2xl overflow-hidden bg-jj-paper text-jj-ink ${
                  placingNote ? 'cursor-copy' : captureMode ? 'cursor-crosshair select-none' : ''
                }`}
              >
                {/* 1. Native PDF Canvas */}
                {payload.renderKind === 'pdf' && payload.binaryBase64 ? (
                  <canvas ref={pdfCanvasRef} className="block max-w-none" />
                ) : payload.renderKind === 'image' && payload.binaryBase64 ? (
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
                      <div className="mt-8 pt-4 border-t border-black/10 text-xs text-jj-slate-text">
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
                    <div className="text-xs text-jj-slate-text border-b border-black/10 pb-2 flex justify-between">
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

                {/* Interactive PDF/Image Marquee Screenshot Capture Overlay */}
                {captureMode && (
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      const x = e.clientX - rect.left;
                      const y = e.clientY - rect.top;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setCapturedCrop(null);
                      setCaptureDrag({ startX: x, startY: y, curX: x, curY: y });
                    }}
                    onPointerMove={(e) => {
                      if (!captureDrag) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      setCaptureDrag((prev) =>
                        prev
                          ? { ...prev, curX: e.clientX - rect.left, curY: e.clientY - rect.top }
                          : null,
                      );
                    }}
                    onPointerUp={(e) => {
                      if (!captureDrag) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const rx = Math.min(captureDrag.startX, captureDrag.curX);
                      const ry = Math.min(captureDrag.startY, captureDrag.curY);
                      const rw = Math.abs(captureDrag.curX - captureDrag.startX);
                      const rh = Math.abs(captureDrag.curY - captureDrag.startY);
                      setCaptureDrag(null);
                      const cropped = cropVisualRegion(rx, ry, rw, rh, rect.width, rect.height);
                      if (cropped) {
                        setCapturedCrop({ ...cropped, question: '' });
                      } else {
                        showToast('框选区域过小，请拖拽框选更大的公式或段落区域');
                      }
                    }}
                    className="absolute inset-0 z-40 bg-black/10 touch-none"
                  >
                    {captureDrag && (
                      <div
                        style={{
                          left: Math.min(captureDrag.startX, captureDrag.curX),
                          top: Math.min(captureDrag.startY, captureDrag.curY),
                          width: Math.abs(captureDrag.curX - captureDrag.startX),
                          height: Math.abs(captureDrag.curY - captureDrag.startY),
                        }}
                        className="absolute border-2 border-jj-cobalt bg-jj-cobalt/20 rounded-lg pointer-events-none"
                      />
                    )}
                  </div>
                )}

                {/* Per-Page Ink / Highlighter / 10-Shapes / 3-Mode Eraser Overlay */}
                <InkSvgOverlay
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
                {pageNotes.map((note) => {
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
                                    stickyNotes: annotations.stickyNotes.filter(
                                      (n) => n.id !== note.id,
                                    ),
                                  });
                                  setEditingNoteId(null);
                                }}
                                className="p-0.5 text-red-600 hover:bg-red-500/15 rounded"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingNoteId(null)}
                                className="p-0.5 hover:bg-black/10 rounded"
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
                            className="w-full p-1.5 rounded-lg bg-white/80 border border-jj-gold/40 outline-none resize-none text-xs"
                          />
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setEditingNoteId(note.id)}
                          className="max-w-[180px] px-2.5 py-1 rounded-full bg-jj-amber text-jj-amber-ink-deep text-jj-11 font-medium shadow-lg flex items-center gap-1 hover:scale-105 transition-transform"
                        >
                          <StickyNote className="w-3 h-3 shrink-0" />
                          <span className="truncate">{note.text || '点击填写批注'}</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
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
                className="h-14 max-w-[120px] rounded-xl object-contain border border-white/15 bg-white shrink-0"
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
                  className="px-3 py-1.5 rounded-full text-xs text-[var(--md-sys-color-on-surface-variant)] hover:bg-white/5"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90"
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
                onClick={() => setPageIdx((p) => Math.max(0, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-35"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>上一页</span>
              </button>
              <span className="font-mono">
                第 {pageIdx + 1} / {totalPages} 页
              </span>
              <button
                type="button"
                disabled={pageIdx >= totalPages - 1}
                onClick={() => setPageIdx((p) => Math.min(totalPages - 1, p + 1))}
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
