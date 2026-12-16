/**
 * Pure top-level helpers for the math-board engine.
 *
 * These helpers depend only on plain spec/JSXGraph-shaped values (no engine
 * instance, DOM mutation, or module state) so they can be shared without
 * introducing a dependency cycle back to engine.ts.
 */
import type {
  MathBoardObject,
  MathBoardPoint,
  MathBoardViewport,
} from '@/types/mathboard';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type JxgBoard = any;
export type JxgElement = any;

/** Minimum visible span before a viewport is treated as degenerate. */
export const MIN_ZOOM_SPAN = 0.05;

export function readSlidersScope(sliderEls: Map<string, JxgElement>): Record<string, number> {
  const scope: Record<string, number> = {};
  for (const [name, el] of sliderEls) {
    try {
      const raw = typeof el.Value === 'function' ? el.Value() : el?.Value;
      const value = typeof raw === 'number' ? raw : Number(raw);
      if (Number.isFinite(value)) scope[name] = value;
    } catch {
      // ignore broken slider
    }
  }
  return scope;
}

export function stepToPrecision(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 2;
  const text = String(step);
  if (text.includes('e-')) return Math.min(8, Number(text.split('e-')[1]) + 2);
  const idx = text.indexOf('.');
  return idx >= 0 ? Math.min(6, Math.max(0, text.length - idx - 1)) : 0;
}

export function snapToStep(value: number, min: number, max: number, step: number): number {
  if (!Number.isFinite(value)) return min;
  const safeStep = step > 0 ? step : 0.1;
  const snapped = min + Math.round((value - min) / safeStep) * safeStep;
  const digits = stepToPrecision(safeStep) + 2;
  return Number(Math.min(max, Math.max(min, snapped)).toFixed(Math.min(8, digits)));
}

export function viewportFromBoard(board: JxgBoard, base: MathBoardViewport): MathBoardViewport {
  try {
    const bb = board.getBoundingBox(); // [xMin, yMax, xMax, yMin]
    const [xMin, yMax, xMax, yMin] = bb as number[];
    if ([xMin, yMax, xMax, yMin].every((n) => Number.isFinite(n)) && xMax - xMin > MIN_ZOOM_SPAN && yMax - yMin > MIN_ZOOM_SPAN) {
      return { xMin, xMax, yMin, yMax, showGrid: base.showGrid, showAxes: base.showAxes };
    }
  } catch {
    // ignore
  }
  return {
    xMin: base.xMin, xMax: base.xMax, yMin: base.yMin, yMax: base.yMax,
    showGrid: base.showGrid, showAxes: base.showAxes,
  };
}

export function sameRanges(a: MathBoardViewport, b: MathBoardViewport): boolean {
  const eps = 1e-7 * Math.max(1, Math.abs(a.xMax - a.xMin), Math.abs(a.yMax - a.yMin));
  return (
    Math.abs(a.xMin - b.xMin) <= eps && Math.abs(a.xMax - b.xMax) <= eps &&
    Math.abs(a.yMin - b.yMin) <= eps && Math.abs(a.yMax - b.yMax) <= eps
  );
}

export function usesAnyName(sources: Array<string | number | undefined>, names: Set<string>): boolean {
  for (const src of sources) {
    if (typeof src !== 'string') continue;
    for (const name of names) {
      if (new RegExp(`(^|[^A-Za-z0-9_])${name}([^A-Za-z0-9_]|$)`).test(src)) return true;
    }
  }
  return false;
}

export function isFreeDraggablePoint(obj: MathBoardObject, sliderNames: Set<string>): obj is MathBoardPoint {
  return (
    obj.kind === 'point' &&
    !obj.construct &&
    obj.fixed !== true &&
    obj.x !== undefined &&
    obj.y !== undefined &&
    !usesAnyName([obj.x, obj.y], sliderNames)
  );
}
