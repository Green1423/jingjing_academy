type VerticalBounds = { top: number; bottom: number };
type Page = { getBoundingClientRect(): VerticalBounds };

/** The reader lays out a single column of numbered pages of varying heights. */
export function visiblePdfPage(pages: ReadonlyMap<number, Page>, viewport: VerticalBounds, expectedCount = pages.size): number | null {
  const center = (viewport.top + viewport.bottom) / 2;
  let best: number | null = null;
  let visible = 0;
  let distance = Infinity;
  function consider(number: number, rect: VerticalBounds) {
    const height = Math.min(rect.bottom, viewport.bottom) - Math.max(rect.top, viewport.top);
    if (height <= 0) return;
    const delta = Math.abs((rect.top + rect.bottom) / 2 - center);
    if (height > visible + 0.5 || (Math.abs(height - visible) <= 0.5 && delta < distance)) {
      best = number;
      visible = height;
      distance = delta;
    }
  }

  // Callback refs can temporarily leave gaps while the document is replaced.
  if (pages.size !== expectedCount || (pages.size && !pages.has(pages.size))) {
    pages.forEach((el, number) => consider(number, el.getBoundingClientRect()));
    return best;
  }
  let lo = 1, hi = pages.size + 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const el = pages.get(mid);
    if (!el) {
      pages.forEach((page, number) => consider(number, page.getBoundingClientRect()));
      return best;
    }
    if (el.getBoundingClientRect().bottom <= viewport.top) lo = mid + 1;
    else hi = mid;
  }
  for (let number = lo; number <= pages.size; number++) {
    const rect = pages.get(number)?.getBoundingClientRect();
    if (!rect || rect.top >= viewport.bottom) break;
    consider(number, rect);
  }
  return best;
}

export function captureBounds(x0: number, y0: number, x1: number, y1: number, width: number, height: number) {
  const left = Math.max(0, Math.min(width, x0, x1));
  const top = Math.max(0, Math.min(height, y0, y1));
  return {
    left, top,
    width: Math.max(0, Math.min(width, Math.max(x0, x1)) - left),
    height: Math.max(0, Math.min(height, Math.max(y0, y1)) - top),
  };
}
