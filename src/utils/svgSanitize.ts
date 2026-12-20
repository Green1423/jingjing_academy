/**
 * Sanitize an AI-generated inline SVG illustration before it is injected into the
 * DOM with `dangerouslySetInnerHTML`. Model output (and anything derived from
 * imported notes/materials) is untrusted: it must never be able to run script,
 * load external resources, call Tauri IPC, or style its way around the page.
 *
 * Only a conservative subset of static SVG is kept. If the markup cannot be
 * parsed as SVG, `null` is returned and the caller falls back to a built-in art.
 */
// Strict allowlist of static vector primitives and gradients. Active content,
// <style>, animation, filters, <use> expansion and foreignObject are all omitted.
const ALLOWED_TAGS = new Set([
  'svg', 'g', 'defs', 'title', 'desc',
  'path', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'rect',
  'text', 'tspan', 'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'image',
]);
export const MAX_SVG_INPUT_BYTES = 512 * 1024;
export const MAX_SVG_NODES = 1200;

const SAFE_RASTER_DATA_URL = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;

function sanitizeAttributes(el: Element): void {
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    const value = attr.value.trim();
    if (name.startsWith('on')) {
      el.removeAttribute(attr.name);
      continue;
    }
    if (name === 'style') {
      el.removeAttribute(attr.name);
      continue;
    }
    if (name === 'href' || name === 'xlink:href' || name === 'src') {
      const compact = value.replace(/[\u0000-\u0020]/g, '').toLowerCase();
      const allowed =
        compact.startsWith('#') ||
        ((name === 'href' || name === 'xlink:href') && SAFE_RASTER_DATA_URL.test(compact));
      if (!allowed) el.removeAttribute(attr.name);
    }
    if (name === 'attributename' && value.toLowerCase().startsWith('on')) {
      el.removeAttribute(attr.name);
    }
    // Paint servers, clip paths, masks and markers may only reference local
    // document ids. Any other url(...) (remote/data/external CSS) is stripped.
    if (/url\s*\(/i.test(value)) {
      const refs = Array.from(value.matchAll(/url\s*\(([^)]*)\)/gi));
      const unsafe = refs.some((match) => {
        const target = match[1].trim().replace(/^(['"])(.*)\1$/, '$2');
        return !/^#[A-Za-z_][\w:.-]*$/.test(target);
      });
      if (unsafe) el.removeAttribute(attr.name);
    }
  }
}

function walk(el: Element, budget: { count: number }): boolean {
  if (++budget.count > MAX_SVG_NODES) return false;
  sanitizeAttributes(el);
  for (const child of Array.from(el.children)) {
    const tag = child.tagName.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) {
      child.remove();
      continue;
    }
    if (!walk(child, budget)) return false;
  }
  return true;
}

export function sanitizeSvgIllustration(raw: string | null | undefined): string | null {
  const input = (raw ?? '').trim();
  if (!input || !input.includes('<svg') || typeof DOMParser === 'undefined') return null;
  if (new TextEncoder().encode(input).length > MAX_SVG_INPUT_BYTES) return null;
  try {
    const doc = new DOMParser().parseFromString(input, 'image/svg+xml');
    if (doc.getElementsByTagName('parsererror').length > 0) return null;
    const root = doc.documentElement;
    if (!root || root.tagName.toLowerCase() !== 'svg') return null;
    if (!walk(root, { count: 0 })) return null;
    const output = new XMLSerializer().serializeToString(root);
    return output.includes('<svg') ? output : null;
  } catch {
    return null;
  }
}
