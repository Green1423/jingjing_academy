import { useLayoutEffect, useRef } from 'react';

/** Keep the selected tile in view and avoid fractional buttons when the available width changes. */
export function useSlideGallery(count: number, effect?: string, page?: string, tileWidth = 64) {
  const list = useRef<HTMLDivElement>(null);
  const active = '[data-active-cue="true"],[aria-pressed="true"]:not([data-active-cue])';
  useLayoutEffect(() => {
    const el = list.current!;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      const tiles = Math.max(1, Math.min(count, Math.floor((width + 2) / (width < 320 ? 55 : tileWidth))));
      el.style.setProperty('--slide-tile-width', ((width + 2) / tiles - 2) + 'px');
      el.querySelector(active)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [count, tileWidth]);
  useLayoutEffect(() => {
    const selected = list.current?.querySelector(active);
    if (selected) selected.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    else if (list.current) list.current.scrollLeft = 0;
  }, [effect, page]);
  return list;
}
