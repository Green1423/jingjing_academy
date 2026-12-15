/**
 * Sanitize an AI-generated inline SVG illustration before it is injected into the
 * DOM with `dangerouslySetInnerHTML`. Model output (and anything derived from
 * imported notes/materials) is untrusted: it must never be able to run script,
 * load external resources, call Tauri IPC, or style its way around the page.
 *
 * Only a conservative subset of static SVG is kept. If the markup cannot be
 * parsed as SVG, `null` is returned and the caller falls back to a built-in art.
 */
const BLOCKED_TAGS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'link',
  'meta',
  'base',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'option',
  'audio',
  'video',
  'canvas',
  'frame',
  'frameset',
  'animate',
  'animatemotion',
  'animatetransform',
  'set',
  'discard',
]);

const SAFE_RASTER_DATA_URL = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;

function sanitizeAttributes(el: Element): void {
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    const value = attr.value.trim();
    if (name.startsWith('on')) {
      el.removeAttribute(attr.name);
      continue;
    }
    if (name === 'style' && /url\s*\(|expression\s*\(|javascript:|@import/i.test(value)) {
      el.removeAttribute(attr.name);
      continue;
    }
    if (name === 'href' || name === 'xlink:href' || name === 'src') {
      const compact = value.replace(/[\u0000-\u0020]/g, '').toLowerCase();
      const allowed =
        compact.startsWith('#') ||
        (name === 'href' && SAFE_RASTER_DATA_URL.test(compact));
      if (!allowed) el.removeAttribute(attr.name);
    }
    if (name === 'attributename' && value.toLowerCase().startsWith('on')) {
      el.removeAttribute(attr.name);
    }
  }
}

function walk(el: Element): void {
  sanitizeAttributes(el);
  for (const child of Array.from(el.children)) {
    const tag = child.tagName.toLowerCase();
    if (BLOCKED_TAGS.has(tag)) {
      child.remove();
      continue;
    }
    walk(child);
  }
}

export function sanitizeSvgIllustration(raw: string | null | undefined): string | null {
  const input = (raw ?? '').trim();
  if (!input || !input.includes('<svg') || typeof DOMParser === 'undefined') return null;
  try {
    const doc = new DOMParser().parseFromString(input, 'image/svg+xml');
    if (doc.getElementsByTagName('parsererror').length > 0) return null;
    const root = doc.documentElement;
    if (!root || root.tagName.toLowerCase() !== 'svg') return null;
    walk(root);
    const output = new XMLSerializer().serializeToString(root);
    return output.includes('<svg') ? output : null;
  } catch {
    return null;
  }
}
