export interface InkViewport {
  x: number;
  y: number;
  zoom: number;
}

export function safeInkZoom(viewport?: InkViewport | null): number {
  const z = viewport?.zoom;
  return typeof z === 'number' && Number.isFinite(z) && z > 0.01 ? z : 1;
}

/** Convert container-relative screen pixels into canvas world coordinates. */
export function screenToInkPoint(
  sx: number,
  sy: number,
  viewport?: InkViewport | null,
): { x: number; y: number } {
  if (!viewport) return { x: sx, y: sy };
  const zoom = safeInkZoom(viewport);
  return {
    x: (sx - viewport.x) / zoom,
    y: (sy - viewport.y) / zoom,
  };
}

/** Convert canvas world coordinates back into container-relative screen pixels. */
export function inkToScreenPoint(
  wx: number,
  wy: number,
  viewport?: InkViewport | null,
): { x: number; y: number } {
  if (!viewport) return { x: wx, y: wy };
  const zoom = safeInkZoom(viewport);
  return {
    x: wx * zoom + viewport.x,
    y: wy * zoom + viewport.y,
  };
}
