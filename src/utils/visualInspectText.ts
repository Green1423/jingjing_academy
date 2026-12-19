// Shared pure text preparation used only by on-demand visual inspection.
/**
 * Character-aware line wrapper that handles mixed CJK & Latin words accurately via canvas measureText.
 */
export function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const safeMax = Math.max(24, maxWidth);
  const out: string[] = [];
  const paragraphs = text.replace(/\r/g, '').split('\n');
  for (const para of paragraphs) {
    const clean = para.trim();
    if (!clean) {
      out.push('');
      continue;
    }
    let current = '';
    for (const ch of Array.from(clean)) {
      const candidate = current + ch;
      if (ctx.measureText(candidate).width > safeMax && current.length > 0) {
        out.push(current);
        current = ch === ' ' ? '' : ch;
      } else {
        current = candidate;
      }
    }
    if (current) out.push(current);
  }
  return out;
}

export function cleanInlineMd(raw: string): string {
  return raw
    .replace(/\$\$([\s\S]*?)\$\$/g, '$1')
    .replace(/\$([^$\n]+)\$/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}
