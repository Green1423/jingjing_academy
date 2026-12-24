import type { MathBoardViewport } from '@/types/mathboard';

export const TAP_TOLERANCE_PX = 9;
export const HIT_RADIUS_PX = 12;
export const SNAP_RADIUS_PX = 16;
export const EXACT_POINT_PX = 1e-6;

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

export const SNAP_LABELS = {
  point: '已有点', midpoint: '中点', line: '直线与线段', curve: '曲线与圆', grid: '网格',
} as const;
export type SnapKind = keyof typeof SNAP_LABELS;
export const SNAP_KINDS = Object.keys(SNAP_LABELS) as SnapKind[];
export const DEFAULT_SNAPS: SnapKind[] = ['point','grid'];

export function readSnapKinds(stored: string | null): SnapKind[] {
  try {
    const list: unknown = JSON.parse(stored ?? 'null');
    if (Array.isArray(list)) {
      const valid = SNAP_KINDS.filter(k => list.includes(k));
      if (valid.length || !list.length) return valid;
    }
  } catch { /* Ignore invalid settings from another version. */ }
  return DEFAULT_SNAPS;
}

export type WorldPoint = { x: number; y: number };
export type SnapTarget = WorldPoint & { kind: SnapKind; pointId: string | null };

/** Project onto the permitted portion of a straight line. */
export function projectLine(p: WorldPoint, a: WorldPoint, b: WorldPoint, kind: 'line' | 'segment' | 'vector' | 'ray') {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length2 = dx*dx + dy*dy;
  if (!Number.isFinite(length2) || !length2) return null;
  let t = ((p.x - a.x)*dx + (p.y - a.y)*dy) / length2;
  if (kind !== 'line') t = Math.max(0,t);
  if (kind === 'segment' || kind === 'vector') t = Math.min(1,t);
  return { x: a.x + dx*t, y: a.y + dy*t };
}

/** Use the actual rendered samples (including implicit and parametric curves).
 * A non-finite sample breaks the path. Reject distant edges before projecting. */
export function projectCurve(p: WorldPoint, points: readonly ({ usrCoords: ArrayLike<number> } | undefined)[], count: number, radius: number) {
  let best: WorldPoint | null = null;
  let lastX = NaN, lastY = NaN, min = radius*radius;
  for (let i = 0; i < Math.min(count,points.length); i++) {
    const coords = points[i]?.usrCoords;
    if (!coords) { lastX = lastY = NaN; continue; }
    const x = coords[1], y = coords[2];
    if (Number.isFinite(x+y+lastX+lastY) &&
        p.x >= Math.min(lastX,x)-radius && p.x <= Math.max(lastX,x)+radius &&
        p.y >= Math.min(lastY,y)-radius && p.y <= Math.max(lastY,y)+radius) {
      const pt = projectLine(p, { x:lastX, y:lastY }, { x,y }, 'segment');
      if (pt) {
        const d = (pt.x-p.x)**2 + (pt.y-p.y)**2;
        if (d <= min) { min = d; best = pt; }
      }
    }
    lastX = x;
    lastY = y;
  }
  return best;
}

export type HitCycle = { x: number; y: number; ids: string[]; index: number };

/** Freeze the original ranking across small finger movements or a stroke-width
 * change. A different location or candidate set starts a new sequence. */
export function cycleHits(previous: HitCycle | null, ids: string[], x: number, y: number): HitCycle | null {
  if (!ids.length) return null;
  if (previous && Math.hypot(x-previous.x,y-previous.y) <= TAP_TOLERANCE_PX && previous.ids.length === ids.length &&
      ids.every(id => previous.ids.includes(id))) {
    return { ...previous, index:(previous.index+1)%ids.length };
  }
  return { x,y,ids,index:0 };
}
