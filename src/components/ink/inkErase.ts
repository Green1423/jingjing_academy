import type { InkStroke } from '@/types/models';
import type { EraserMode } from './inkTypes';
import { pointNearStroke } from './inkGeometry';

interface EraseOptions {
  x: number;
  y: number;
  radiusPx: number;
  mode: EraserMode;
  pageIndex?: number;
}

/**
 * Returns the next stroke list for an eraser sample, or `null` when nothing changed.
 * Stroke mode removes whole strokes; precision mode splits freehand strokes into
 * sub-strokes excluding the points inside the eraser radius.
 */
export function eraseStrokesAt(
  strokes: InkStroke[],
  { x, y, radiusPx: r, mode, pageIndex }: EraseOptions,
): InkStroke[] | null {
  if (mode === 'stroke') {
    const filtered = strokes.filter((st) => {
      if (pageIndex !== undefined && (st.pageIndex ?? 0) !== pageIndex) return true;
      return !pointNearStroke(x, y, st, r);
    });
    return filtered.length !== strokes.length ? filtered : null;
  }

  let changed = false;
  const next: InkStroke[] = [];
  for (const st of strokes) {
    if (pageIndex !== undefined && (st.pageIndex ?? 0) !== pageIndex) {
      next.push(st);
      continue;
    }
    if (st.tool === 'shape') {
      if (pointNearStroke(x, y, st, r)) {
        changed = true;
      } else {
        next.push(st);
      }
      continue;
    }
    const r2 = r * r;
    let seg: [number, number, number][] = [];
    let hadCut = false;
    for (const pt of st.points) {
      const dx = pt[0] - x;
      const dy = pt[1] - y;
      if (dx * dx + dy * dy <= r2) {
        hadCut = true;
        changed = true;
        if (seg.length >= 2) {
          next.push({ ...st, id: `${st.id}-${next.length}`, points: seg });
        }
        seg = [];
      } else {
        seg.push(pt);
      }
    }
    if (!hadCut) {
      next.push(st);
    } else if (seg.length >= 2) {
      next.push({ ...st, id: `${st.id}-${next.length}`, points: seg });
    }
  }
  return changed ? next : null;
}
