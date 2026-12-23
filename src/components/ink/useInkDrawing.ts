import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  detectRulerSnap,
  projectPointOntoRulerEdge,
  type RulerEdgeSide,
  type RulerState,
} from '@/components/CanvasRulerOverlay';
import type { InkStroke } from '@/types/models';
import { eraseStrokesAt } from './inkErase';
import type { InkToolConfig } from './inkTypes';

interface UseInkDrawingParams {
  strokes: InkStroke[];
  config: InkToolConfig;
  ruler?: RulerState | null;
  pageIndex?: number;
  onChangeStrokes: (next: InkStroke[]) => void;
}

/**
 * Pointer interaction state for the ink overlay: draft stroke, eraser strokes,
 * ruler snapping/locking and the pointer handlers that build/commit a stroke.
 */
export function useInkDrawing({
  strokes,
  config,
  ruler = null,
  pageIndex,
  onChangeStrokes,
}: UseInkDrawingParams) {
  const [draft, renderDraft] = useState<InkStroke | null>(null);
  const draftRef = useRef<InkStroke | null>(null);
  const [erased, renderErased] = useState<InkStroke[] | null>(null);
  const erasedRef = useRef<InkStroke[] | null>(null);
  const owner = useRef<number | null>(null);
  const base = useRef<InkStroke[] | null>(null);
  const detach = useRef<(() => void) | null>(null);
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

  // A tool/page change or rotation invalidates local SVG coordinates.
  useLayoutEffect(() => {
    if (owner.current !== null) resetGesture();
  }, [config.activeTool, pageIndex]);

  useLayoutEffect(() => () => detach.current?.(), []);

  const eraseAt = (x: number, y: number) => {
    const next = eraseStrokesAt(erasedRef.current ?? strokes, {
      x,
      y,
      radiusPx: config.eraser.radiusPx,
      mode: config.eraser.mode,
      pageIndex,
    });
    if (next) {
      erasedRef.current = next;
      renderErased(next);
    }
  };

  const handlePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!active || e.button !== 0) return;
    e.stopPropagation();
    if (owner.current !== null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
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
    let x = e.clientX - rect.left;
    let y = e.clientY - rect.top;
    const p = e.pressure || 0.5;
    rulerLockSideRef.current = null;

    if (config.activeTool === 'eraser') {
      eraseAt(x, y);
      return;
    }

    // Snap pen/highlighter strokes starting near the interactive ruler edge
    if (
      ruler &&
      config.rulerEnabled &&
      (config.activeTool === 'ballpoint' || config.activeTool === 'highlighter')
    ) {
      const snapped = detectRulerSnap(x, y, ruler);
      if (snapped) {
        x = snapped.x;
        y = snapped.y;
        rulerLockSideRef.current = snapped.side;
      }
    }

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
    let x = e.clientX - rect.left;
    let y = e.clientY - rect.top;
    const p = e.pressure || 0.5;

    if (config.activeTool === 'eraser') {
      eraseAt(x, y);
      return;
    }
    if (!draft) return;

    if (ruler && rulerLockSideRef.current) {
      const proj = projectPointOntoRulerEdge(x, y, ruler, rulerLockSideRef.current);
      x = proj.x;
      y = proj.y;
      setDraft({ ...draft, points: [draft.points[0], [x, y, p]] });
      return;
    }

    if (draft.tool === 'shape' || draft.shape === 'line') {
      setDraft({ ...draft, points: [draft.points[0], [x, y, p]] });
    } else {
      const last = draft.points[draft.points.length - 1];
      if (!last || Math.hypot(x - last[0], y - last[1]) >= 2.2) {
        setDraft({ ...draft, points: [...draft.points, [x, y, p]] });
      }
    }
  };

  const handlePointerCancel = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (owner.current === e.pointerId) resetGesture();
  };

  const handlePointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (owner.current !== e.pointerId) return;
    const stroke = draftRef.current;
    // Do not replace concurrent changes (e.g. undo) with a stale eraser preview.
    const next = base.current === strokes ? erasedRef.current : null;
    resetGesture();
    if (next) onChangeStrokes(next);
    else if (stroke && stroke.points.length >= 2) onChangeStrokes([...strokes, stroke]);
  };

  return { active, draft, erased, handlePointerDown, handlePointerMove, handlePointerUp, handlePointerCancel };
}
