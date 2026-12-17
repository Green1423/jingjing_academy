import type { MathBoardViewport } from '@/types/mathboard';

/** Normalized board-space radius (relative to viewport span) for visual point snapping. */
export const MATHBOARD_POINT_SNAP_RADIUS = 0.035;
/** Normalized board-space radius for object/point hit-testing (click, drag, right-click). */
export const MATHBOARD_POINT_HIT_RADIUS = 0.025;
/** Tolerance used to detect a grid target that lands exactly on an existing point. */
export const MATHBOARD_POINT_EXACT_RADIUS = 1e-9;

function niceFactor(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  // viewportFromBoard derives ranges from screen coordinates and can return
  // values like 11.999999999999998 for a 12-unit span. Sweeping raw/pow across
  // a nice-number boundary (7.5 here) flipped the adaptive step between 0.5
  // and 1 at random, so released points sometimes landed off the visible grid.
  // Normalize the mantissa before selecting the nice factor.
  const f = Math.round((raw / pow) * 1e9) / 1e9;
  const nice = f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10;
  return nice * pow;
}

/** Adaptive grid size (world units) used by click/drag auto-snapping. */
export function mathBoardSnapStep(viewport: MathBoardViewport): number {
  const spanX = Math.abs(viewport.xMax - viewport.xMin);
  const spanY = Math.abs(viewport.yMax - viewport.yMin);
  const span = Math.max(spanX, spanY, 0.1);
  // Around 12–16 grid cells visible across the longer axis: integer units at
  // default zoom, finer steps when zoomed in, coarser when zoomed out.
  return niceFactor(span / 16);
}

export function roundMathBoardSnapValue(value: number, step: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(step) || step <= 0) return value;
  const snapped = Math.round(value / step) * step;
  const decimals = Math.min(8, Math.max(0, Math.ceil(-Math.log10(step)) + 2));
  const cleaned = Number(snapped.toFixed(decimals));
  return Object.is(cleaned, -0) ? 0 : cleaned;
}

/** Snap a board-space point to the nearest grid intersection. */
export function snapMathBoardToGrid(
  x: number,
  y: number,
  viewport: MathBoardViewport,
): { x: number; y: number; step: number } {
  const step = mathBoardSnapStep(viewport);
  return { x: roundMathBoardSnapValue(x, step), y: roundMathBoardSnapValue(y, step), step };
}
