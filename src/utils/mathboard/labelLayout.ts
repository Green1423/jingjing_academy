/**
 * Pure screen-space placement for automatically laid out math labels.
 *
 * Native JSXGraph labels mostly sit at upper-right (`offset [8,8]` / `[10,10]`).
 * That is fine for one object but dense AI diagrams stack several names on the
 * same point. We keep user-positioned labels fixed and move only automatic
 * labels through nearby, deterministic candidates until their bounding boxes
 * avoid other labels and point markers. Coordinates/offsets are CSS pixels,
 * with Y increasing downward (the persisted labelOffset convention).
 */
export interface LabelRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface LabelLayoutItem {
  id: string;
  native: LabelRect;
  manual?: boolean;
}

export interface LabelLayoutInput {
  width: number;
  height: number;
  labels: readonly LabelLayoutItem[];
  /** Point markers (already in board-local screen pixels). */
  obstacles?: readonly LabelRect[];
  margin?: number;
}

export type LabelOffset = [number, number];

function shifted(rect: LabelRect, dx: number, dy: number): LabelRect {
  return { left: rect.left + dx, top: rect.top + dy, right: rect.right + dx, bottom: rect.bottom + dy };
}

function overlapArea(a: LabelRect, b: LabelRect): number {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

function outsideArea(rect: LabelRect, width: number, height: number, margin: number): number {
  const w = rect.right - rect.left;
  const h = rect.bottom - rect.top;
  const insideW = Math.max(0, Math.min(rect.right, width - margin) - Math.max(rect.left, margin));
  const insideH = Math.max(0, Math.min(rect.bottom, height - margin) - Math.max(rect.top, margin));
  return Math.max(0, w * h - Math.max(0, insideW) * Math.max(0, insideH));
}

/**
 * Return offsets for non-manual labels only. If the viewport is too crowded
 * for every candidate, the least-overlapping finite candidate is used rather
 * than throwing away a label or making its position depend on render timing.
 */
export function placeMathBoardLabels(input: LabelLayoutInput): Map<string, LabelOffset> {
  const margin = input.margin ?? 3;
  const placed: LabelRect[] = [];
  const result = new Map<string, LabelOffset>();
  // Manual labels are immovable obstacles regardless of their order in spec.
  for (const label of input.labels) {
    if (label.manual && label.native.right > label.native.left && label.native.bottom > label.native.top) {
      placed.push(label.native);
    }
  }
  const fixedObstacles = input.obstacles ?? [];
  for (const label of input.labels) {
    if (label.manual) continue;
    const w = label.native.right - label.native.left;
    const h = label.native.bottom - label.native.top;
    if (w <= 0 || h <= 0) continue;
    const stepX = Math.max(24, w + 7);
    const stepY = Math.max(18, h + 5);
    const shifts: LabelOffset[] = [[0, 0], [-stepX, 0], [0, -stepY], [-stepX, -stepY], [stepX, 0], [0, stepY], [stepX, -stepY], [-stepX, stepY]];
    // Deterministic rings cover larger clusters while preferring nearby spots.
    for (let ring = 1; ring <= 6; ring += 1) {
      for (let dx = -ring; dx <= ring; dx += 1) {
        for (let dy = -ring; dy <= ring; dy += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) === ring) shifts.push([dx * stepX, dy * stepY]);
        }
      }
    }
    let best: { offset: LabelOffset; rect: LabelRect; score: number } | null = null;
    for (const offset of shifts) {
      const rect = shifted(label.native, offset[0], offset[1]);
      const outside = outsideArea(rect, input.width, input.height, margin);
      let overlap = 0;
      for (const other of placed) overlap += overlapArea(rect, other);
      for (const obstacle of fixedObstacles) overlap += overlapArea(rect, obstacle);
      const score = outside * 1000 + overlap;
      if (score === 0) {
        best = { offset, rect, score };
        break;
      }
      if (!best || score < best.score) best = { offset, rect, score };
    }
    if (!best) continue;
    result.set(label.id, best.offset);
    placed.push(best.rect);
  }
  return result;
}
