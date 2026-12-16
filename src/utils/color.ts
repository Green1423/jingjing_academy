/** True for a missing color, the `transparent` keyword, or fully transparent rgba(). */
export function isTransparentColor(color: string): boolean {
  if (!color) return true;
  const lower = color.replace(/\s+/g, '').toLowerCase();
  return lower === 'transparent' || /^rgba\([^)]*,0(\.0+)?\)$/.test(lower);
}
