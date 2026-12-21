/** Pure two-finger zoom calculation for the 3D board (no DOM dependencies). */
export function mathBoard3DPinchZoom(
  startZoom: number,
  startDistance: number,
  currentDistance: number,
  minZoom: number,
  maxZoom: number,
): number {
  if (
    !Number.isFinite(startZoom) || !Number.isFinite(startDistance) || !Number.isFinite(currentDistance)
    || !Number.isFinite(minZoom) || !Number.isFinite(maxZoom)
    || startZoom <= 0 || startDistance <= 0 || currentDistance < 0 || minZoom > maxZoom
  ) {
    return startZoom;
  }
  const scaled = startZoom * (currentDistance / startDistance);
  return Math.max(minZoom, Math.min(maxZoom, scaled));
}
