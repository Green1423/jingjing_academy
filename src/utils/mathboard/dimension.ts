/**
 * Resolve the dimension remembered for a Step's math board.
 *
 * An explicit 2D/3D choice always wins (including an intentionally empty 3D
 * scene). Older snapshots without `mode` infer 3D only when they actually
 * contain a 3D scene, so they still open on the right surface automatically.
 */
export function resolveMathBoardDimension(
  board: { mode?: '2d' | '3d' | 'complex'; scene3d?: { objects?: readonly unknown[] } } | null | undefined,
  allow3d: boolean,
): '2d' | '3d' | 'complex' {
  if (board?.mode === 'complex') return 'complex';
  if (!allow3d) return '2d';
  if (board?.mode === '3d' || board?.mode === '2d') return board.mode;
  return (board?.scene3d?.objects?.length ?? 0) > 0 ? '3d' : '2d';
}
