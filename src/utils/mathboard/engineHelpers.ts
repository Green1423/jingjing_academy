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

/**
 * Enforce the same physical length for one x unit and one y unit. JSXGraph's
 * viewport stores independent ranges, so changing the board aspect ratio (or
 * loading an old 3:2 viewport into a narrower/sidebar-open board) otherwise
 * stretches one axis. Expand the shorter visible range around its centre:
 * nothing visible is cut off and both axes get width / xRange == height / yRange.
 */
export function fitViewportToAspect(
  viewport: MathBoardViewport,
  width: number,
  height: number,
): MathBoardViewport {
  if (!(width > 0) || !(height > 0)) return { ...viewport };
  const xRange = viewport.xMax - viewport.xMin;
  const yRange = viewport.yMax - viewport.yMin;
  if (!(xRange > 0) || !(yRange > 0) || !Number.isFinite(xRange) || !Number.isFinite(yRange)) {
    return { ...viewport };
  }
  const aspect = width / height;
  const cx = (viewport.xMin + viewport.xMax) / 2;
  const cy = (viewport.yMin + viewport.yMax) / 2;
  let fittedX = xRange;
  let fittedY = yRange;
  if (xRange / yRange < aspect) fittedX = yRange * aspect;
  else fittedY = xRange / aspect;
  return {
    ...viewport,
    xMin: cx - fittedX / 2,
    xMax: cx + fittedX / 2,
    yMin: cy - fittedY / 2,
    yMax: cy + fittedY / 2,
  };
}

export function sameRanges(a: MathBoardViewport, b: MathBoardViewport): boolean {
  const eps = 1e-7 * Math.max(1, Math.abs(a.xMax - a.xMin), Math.abs(a.yMax - a.yMin));
  return (
    Math.abs(a.xMin - b.xMin) <= eps && Math.abs(a.xMax - b.xMax) <= eps &&
    Math.abs(a.yMin - b.yMin) <= eps && Math.abs(a.yMax - b.yMax) <= eps
  );
}

/**
 * One shared world-coordinate tick interval for BOTH axes. JSXGraph (or any
 * automatic ticker) picks nice steps per axis independently; after aspect-fit
 * that keeps unitX == unitY but a wide board can still get x ticks every 5
 * units and y ticks every 2, drawing rectangular "grid squares". Choosing one
 * nice 1/2/5×10ⁿ step from the common pixels-per-unit keeps every rendered
 * grid cell square at every viewport aspect and zoom level.
 */
export function commonGridTickDistance(
  viewport: Pick<MathBoardViewport, 'xMin' | 'xMax' | 'yMin' | 'yMax'>,
  width: number,
  height: number,
  targetPx = 64,
): number {
  const xRange = viewport.xMax - viewport.xMin;
  const yRange = viewport.yMax - viewport.yMin;
  if (
    !(width > 0) || !(height > 0) || !(xRange > 0) || !(yRange > 0) ||
    ![xRange, yRange].every(Number.isFinite)
  ) {
    return 1;
  }
  const pixelsPerUnit = Math.min(width / xRange, height / yRange);
  if (!(pixelsPerUnit > 0) || !Number.isFinite(pixelsPerUnit)) return 1;
  const target = targetPx / pixelsPerUnit;
  const magnitude = 10 ** Math.floor(Math.log10(target));
  const normalized = target / magnitude;
  const nice = normalized < 1.5 ? 1 : normalized < 3.5 ? 2 : normalized < 7.5 ? 5 : 10;
  return Number((nice * magnitude).toPrecision(12));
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
