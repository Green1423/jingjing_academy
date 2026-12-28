import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  detectRulerSnap,
  projectPointOntoRulerEdge,
  type RulerEdgeSide,
  type RulerState,
} from '@/components/CanvasRulerOverlay';
import type { InkStroke } from '@/types/models';
import { eraseStrokesAt } from './inkErase';
import { notifyInkDrawStart } from './inkDrawEvents';
import type { InkToolConfig } from './inkTypes';
import { safeInkZoom, screenToInkPoint, type InkViewport } from './inkViewport';

interface UseInkDrawingParams {
  strokes: InkStroke[];
  config: InkToolConfig;
  ruler?: RulerState | null;
  pageIndex?: number;
  viewport?: InkViewport | null;
  onChangeStrokes: (next: InkStroke[]) => void;
}

/**
 * Pointer interaction state for the ink overlay: draft stroke, eraser strokes,
 * ruler snapping/locking and viewport-aware pointer handlers that anchor
 * strokes to canvas world coordinates (or local page coordinates when no
 * viewport transform is supplied).
 */
export function useInkDrawing({
  strokes,
  config,
  ruler = null,
  pageIndex,
  viewport = null,
  onChangeStrokes,
}: UseInkDrawingParams) {
  const [draft, renderDraft] = useState<InkStroke | null>(null);
  const draftRef = useRef<InkStroke | null>(null);
  const [erased, renderErased] = useState<InkStroke[] | null>(null);
  const erasedRef = useRef<InkStroke[] | null>(null);
  const owner = useRef<number | null>(null);
  const base = useRef<InkStroke[] | null>(null);
  const detach = useRef<(() => void) | null>(null);
  const viewportRef = useRef<InkViewport | null>(viewport);
  viewportRef.current = viewport;
  const setDraft = (stroke: InkStroke | null) => {
    draftRef.current = stroke;
    renderDraft(stroke);
  };
  const rulerLockSideRef = useRef<RulerEdgeSide | null>(null);

  const active = config.activeTool !== 'pointer';

  const resetGesture = () => {
    detach.current?.();
    detach.current = null;
    owner.current = null;
    base.current = null;
    rulerLockSideRef.current = null;
    erasedRef.current = null;
    renderErased(null);
    setDraft(null);
  };

  const commitGesture = () => {
    const stroke = draftRef.current;
    // Do not replace concurrent changes (e.g. undo) with a stale eraser preview.
    const next = base.current === strokes ? erasedRef.current : null;
    const zoom = safeInkZoom(viewportRef.current);
    resetGesture();
    if (next) {
      onChangeStrokes(next);
      return;
    }
    if (!stroke) return;
    const isFreehand = stroke.tool !== 'shape' && stroke.shape !== 'line';
    if (isFreehand) {
      if (stroke.points.length >= 1) onChangeStrokes([...strokes, stroke]);
      return;
    }
    if (stroke.points.length >= 2) {
      const [x1, y1] = stroke.points[0];
      const [x2, y2] = stroke.points[stroke.points.length - 1];
      if (Math.hypot(x2 - x1, y2 - y1) >= 1 / zoom) {
        onChangeStrokes([...strokes, stroke]);
      }
    }
  };

  // A tool/page change invalidates the in-progress gesture.
  useLayoutEffect(() => {
    if (owner.current !== null) resetGesture();
  }, [config.activeTool, pageIndex]);

  useLayoutEffect(() => () => detach.current?.(), []);

  const eraseAt = (wx: number, wy: number) => {
    const zoom = safeInkZoom(viewportRef.current);
    const next = eraseStrokesAt(erasedRef.current ?? strokes, {
      x: wx,
      y: wy,
      radiusPx: config.eraser.radiusPx / zoom,
      mode: config.eraser.mode,
      pageIndex,
    });
    if (next) {
      erasedRef.current = next;
      renderErased(next);
    }
  };

  const handlePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!active) return;
    if (e.pointerType === 'mouse' ? e.button !== 0 : e.button > 0) return;
    if (owner.current !== null) return;
    notifyInkDrawStart();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic events or WebView edge cases may reject capture; drawing still works.
    }
    owner.current = e.pointerId;
    base.current = strokes;
    // Long PDFs may mount hundreds of overlays. Listen only while drawing.
    window.addEventListener('resize', resetGesture);
    window.addEventListener('blur', resetGesture);
    detach.current = () => {
      window.removeEventListener('resize', resetGesture);
      window.removeEventListener('blur', resetGesture);
    };
    const rect = e.currentTarget.getBoundingClientRect();
    let sx = e.clientX - rect.left;
    let sy = e.clientY - rect.top;
    const p = e.pressure || 0.5;
    rulerLockSideRef.current = null;

    if (config.activeTool === 'eraser') {
      const world = screenToInkPoint(sx, sy, viewportRef.current);
      eraseAt(world.x, world.y);
      return;
    }

    // Snap pen/highlighter strokes starting near the interactive ruler edge
    // in screen coordinates (matching CanvasRulerOverlay), then map to canvas world.
    if (
      ruler &&
      config.rulerEnabled &&
      (config.activeTool === 'ballpoint' || config.activeTool === 'highlighter')
    ) {
      const snapped = detectRulerSnap(sx, sy, ruler);
      if (snapped) {
        sx = snapped.x;
        sy = snapped.y;
        rulerLockSideRef.current = snapped.side;
      }
    }

    const { x, y } = screenToInkPoint(sx, sy, viewportRef.current);
    const id = `ink-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    if (config.activeTool === 'ballpoint') {
      setDraft({
        id,
        tool: 'ballpoint',
        color: config.ballpoint.color,
        widthMm: config.ballpoint.widthMm,
        opacity: config.ballpoint.opacity,
        points: rulerLockSideRef.current ? [[x, y, p], [x, y, p]] : [[x, y, p]],
        shape: rulerLockSideRef.current ? 'line' : null,
        pageIndex: pageIndex ?? null,
      });
    } else if (config.activeTool === 'highlighter') {
      setDraft({
        id,
        tool: 'highlighter',
        color: config.highlighter.color,
        widthMm: config.highlighter.widthMm,
        opacity: config.highlighter.opacity,
        points: rulerLockSideRef.current ? [[x, y, p], [x, y, p]] : [[x, y, p]],
        shape: config.highlighter.straightLine || rulerLockSideRef.current ? 'line' : null,
        pageIndex: pageIndex ?? null,
      });
    } else if (config.activeTool === 'shape') {
      setDraft({
        id,
        tool: 'shape',
        color: config.shape.color,
        widthMm: config.shape.widthMm,
        opacity: config.shape.opacity,
        points: [
          [x, y, p],
          [x, y, p],
        ],
        shape: config.shape.kind,
        pageIndex: pageIndex ?? null,
      });
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!active || owner.current !== e.pointerId) return;
    const draft = draftRef.current;
    const rect = e.currentTarget.getBoundingClientRect();
    let sx = e.clientX - rect.left;
    let sy = e.clientY - rect.top;
    const p = e.pressure || 0.5;

    if (config.activeTool === 'eraser') {
      const world = screenToInkPoint(sx, sy, viewportRef.current);
      eraseAt(world.x, world.y);
      return;
    }
    if (!draft) return;

    if (ruler && rulerLockSideRef.current) {
      const proj = projectPointOntoRulerEdge(sx, sy, ruler, rulerLockSideRef.current);
      sx = proj.x;
      sy = proj.y;
      const { x, y } = screenToInkPoint(sx, sy, viewportRef.current);
      setDraft({ ...draft, points: [draft.points[0], [x, y, p]] });
      return;
    }

    const { x, y } = screenToInkPoint(sx, sy, viewportRef.current);
    if (draft.tool === 'shape' || draft.shape === 'line') {
      setDraft({ ...draft, points: [draft.points[0], [x, y, p]] });
    } else {
      const last = draft.points[draft.points.length - 1];
      const minStep = 2.2 / safeInkZoom(viewportRef.current);
      if (!last || Math.hypot(x - last[0], y - last[1]) >= minStep) {
        setDraft({ ...draft, points: [...draft.points, [x, y, p]] });
      }
    }
  };

  const handlePointerCancel = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (owner.current === e.pointerId) resetGesture();
  };

  const handlePointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (owner.current !== e.pointerId) return;
    commitGesture();
  };

  // Chromium/WebView2 can emit lostpointercapture right before pointerup on
  // touch/pen lifts or popover dismissal; commit instead of discarding the stroke.
  const handleLostPointerCapture = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (owner.current !== e.pointerId) return;
    commitGesture();
  };

  return {
    active,
    draft,
    erased,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleLostPointerCapture,
  };
}
