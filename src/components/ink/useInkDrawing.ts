import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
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
  const [draft, setDraft] = useState<InkStroke | null>(null);
  const erasingRef = useRef(false);
  const rulerLockSideRef = useRef<RulerEdgeSide | null>(null);

  const active = config.activeTool !== 'pointer';

  const eraseAt = (x: number, y: number) => {
    const next = eraseStrokesAt(strokes, {
      x,
      y,
      radiusPx: config.eraser.radiusPx,
      mode: config.eraser.mode,
      pageIndex,
    });
    if (next) onChangeStrokes(next);
  };

  const handlePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!active || e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    let x = e.clientX - rect.left;
    let y = e.clientY - rect.top;
    const p = e.pressure || 0.5;
    rulerLockSideRef.current = null;

    if (config.activeTool === 'eraser') {
      erasingRef.current = true;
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
    if (!active) return;
    const rect = e.currentTarget.getBoundingClientRect();
    let x = e.clientX - rect.left;
    let y = e.clientY - rect.top;
    const p = e.pressure || 0.5;

    if (config.activeTool === 'eraser') {
      if (erasingRef.current) eraseAt(x, y);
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

  const handlePointerUp = () => {
    erasingRef.current = false;
    rulerLockSideRef.current = null;
    if (!draft) return;
    if (draft.points.length >= 2) {
      onChangeStrokes([...strokes, draft]);
    }
    setDraft(null);
  };

  return { active, draft, handlePointerDown, handlePointerMove, handlePointerUp };
}
