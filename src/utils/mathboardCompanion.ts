/**
 * Pick a whale-girl anchor that exists and is visibly rendered in the active
 * dimension. focusId can be stale after an AI 2D↔3D switch; falling back to
 * the last 2D object or last drawable 3D object keeps the companion visible.
 * 3D sliders live in the controls panel, not as SVG objects, so they are not
 * valid DOM anchors (and a new slider must not hide the last drawable object).
 */
export function resolveMathBoardCompanionTarget(
  spec: {
    objects?: ReadonlyArray<{ id: string; kind?: string }>;
    scene3d?: { objects?: ReadonlyArray<{ id: string; kind?: string }> } | null;
  },
  is3D: boolean,
  focusId?: string | null,
): string | null {
  const candidates = ((is3D ? spec.scene3d?.objects : spec.objects) ?? [])
    .filter(object => object.kind !== 'unresolved' && object.kind !== 'slider3d');
  if (focusId && candidates.some((object) => object.id === focusId)) return focusId;
  return candidates[candidates.length - 1]?.id ?? null;
}
export const MATHBOARD_COMPANION_CANVAS_ANCHOR = '__mathboard_canvas__';
