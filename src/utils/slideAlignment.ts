import type { SlideBlock } from '../types/models';

export interface SnapLines { x?: number; y?: number }
const anchors = (min: number, max: number) => [min, (min + max) / 2, max];

/** Collect targets once per gesture, in slide coordinates. Compare distances in screen pixels. */
function axis(min: number, max: number, extent: number, targets: number[], tolerance: number) {
  const from = anchors(min, max);
  const lower = -min, upper = Math.max(lower, extent - max);
  return (raw: number, grid: number) => {
    let closest = tolerance;
    let offset = Math.max(lower, Math.min(upper, raw === 0 ? 0 : grid));
    let line: number | undefined;
    for (const target of targets) {
      for (const anchor of from) {
        const delta = target - anchor;
        const distance = Math.abs(delta - raw);
        if (delta < lower || delta > upper || distance > closest || (raw === 0 && delta !== 0)) continue;
        if (line !== undefined && distance === closest) continue;
        closest = distance;
        offset = delta;
        line = target;
      }
    }
    return { offset, line };
  };
}

export function prepareSlideMove(blocks: SlideBlock[], ids: ReadonlySet<string>, scale: number, enabled: boolean) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  const xs = enabled ? [960, 0, 1920] : [];
  const ys = enabled ? [540, 0, 1080] : [];
  for (const b of blocks) {
    if (ids.has(b.id)) {
      left = Math.min(left, b.x);
      right = Math.max(right, b.x + b.width);
      top = Math.min(top, b.y);
      bottom = Math.max(bottom, b.y + b.height);
    } else if (enabled && !b.hidden) {
      xs.push(...anchors(b.x, b.x + b.width));
      ys.push(...anchors(b.y, b.y + b.height));
    }
  }
  const tolerance = 5 / Math.max(scale, 0.05);
  const horizontal = axis(left, right, 1920, xs, tolerance);
  const vertical = axis(top, bottom, 1080, ys, tolerance);
  return (dx: number, dy: number, gridDx: number, gridDy: number) => {
    const x = horizontal(dx, gridDx), y = vertical(dy, gridDy);
    return { dx: x.offset, dy: y.offset, lines: { x: x.line, y: y.line } };
  };
}
