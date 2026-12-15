import type { InkStroke } from '@/types/models';

export function buildSmoothPath(points: [number, number, number][]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0][0]} ${points[0][1]} L ${points[0][0] + 0.1} ${points[0][1] + 0.1}`;
  let d = `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const mx = ((points[i][0] + points[i + 1][0]) / 2).toFixed(1);
    const my = ((points[i][1] + points[i + 1][1]) / 2).toFixed(1);
    d += ` Q ${points[i][0].toFixed(1)} ${points[i][1].toFixed(1)} ${mx} ${my}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last[0].toFixed(1)} ${last[1].toFixed(1)}`;
  return d;
}

export function pointNearStroke(x: number, y: number, stroke: InkStroke, radius: number): boolean {
  const r2 = radius * radius;
  for (const [px, py] of stroke.points) {
    const dx = px - x;
    const dy = py - y;
    if (dx * dx + dy * dy <= r2) return true;
  }
  if (stroke.tool === 'shape' && stroke.points.length >= 2) {
    const [x1, y1] = stroke.points[0];
    const [x2, y2] = stroke.points[stroke.points.length - 1];
    const minX = Math.min(x1, x2) - radius;
    const maxX = Math.max(x1, x2) + radius;
    const minY = Math.min(y1, y2) - radius;
    const maxY = Math.max(y1, y2) + radius;
    if (x >= minX && x <= maxX && y >= minY && y <= maxY) return true;
  }
  return false;
}
