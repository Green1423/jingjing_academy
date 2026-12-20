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
let svgScopeCounter = 0;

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
    // Namespaces may bind any prefix to the XLink namespace (`xmlns:x=…` +
    // `x:href=…`). Compare the DOM local name, not just the literal attr.name.
    const localName = attr.localName.toLowerCase();
    if (localName === 'href' || name === 'src') {
      const compact = value.replace(/[\u0000-\u0020]/g, '').toLowerCase();
      const allowed =
        compact.startsWith('#') ||
        (localName === 'href' && SAFE_RASTER_DATA_URL.test(compact));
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

/** Scope ids/references per rendered SVG so two cards cannot cross-wire gradients/clips. */
function scopeSvgIds(root: Element): void {
  const prefix = `jj-svg-${++svgScopeCounter}-`;
  const ids = new Map<string, string>();
  const used = new Set<string>();
  const nodes = [root, ...Array.from(root.querySelectorAll('[id]'))];
  for (const el of nodes) {
    const old = el.getAttribute('id');
    if (!old) continue;
    let next = `${prefix}${old.replace(/[^\w:.-]/g, '_')}`;
    let suffix = 2;
    while (used.has(next)) next = `${prefix}${old.replace(/[^\w:.-]/g, '_')}-${suffix++}`;
    used.add(next);
    if (!ids.has(old)) ids.set(old, next);
    el.setAttribute('id', next);
  }
  if (ids.size === 0) return;
  for (const el of [root, ...Array.from(root.querySelectorAll('*'))]) {
    for (const attr of Array.from(el.attributes)) {
      const localName = attr.localName.toLowerCase();
      let value = attr.value;
      if (localName === 'href' && value.trim().startsWith('#')) {
        value = `#${ids.get(value.trim().slice(1)) ?? value.trim().slice(1)}`;
      }
      value = value.replace(/url\s*\(\s*(['"]?)#([^)'"\s]+)\1\s*\)/gi, (whole, quote, old) => (
        ids.has(old) ? `url(${quote}#${ids.get(old)}${quote})` : whole
      ));
      if (value !== attr.value) el.setAttribute(attr.name, value);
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
    scopeSvgIds(root);
    if (!walk(root, { count: 0 })) return null;
    const output = new XMLSerializer().serializeToString(root);
    return output.includes('<svg') ? output : null;
  } catch {
    return null;
  }
}
