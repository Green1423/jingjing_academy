import { useEffect, useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';

/** Leave the pager below the slide unless only the side gutter has room. */
export function fitSlideEditor(w: number, h: number, rulers = false) {
  if (w <= 0 || h <= 0) return null;
  const pad = rulers ? 40 : h < 300 ? 12 : 36;
  const scale = Math.min(Math.max(1, w - pad) / 1920, Math.max(1, h - pad) / 1080, 0.9);
  const bottom = (h - 1080 * scale) / 2;
  const side = (w - 1920 * scale) / 2;
  const sidePager = bottom < 48 && side >= 72 && h >= 120;
  if (bottom < 48 && !sidePager) {
    // A narrow inspector can leave neither gutter free. Keep the full width if possible.
    const fitted = Math.min(scale, Math.max(1, h - (rulers ? 70 : 58)) / 1080);
    return { scale: fitted, sidePager, lift: 50 - (h - fitted * 1080) / 2 };
  }
  return { scale, sidePager };
}

export function useEditorCanvasScale(
  stageHostRef: RefObject<HTMLDivElement | null>,
  mounted: boolean,
  rulers = false,
) {
  const [layout, setLayout] = useState<NonNullable<ReturnType<typeof fitSlideEditor>>>({ scale: 0.45, sidePager: false });

  useLayoutEffect(() => {
    // Overview replaces the editor DOM while the parent and its ref survive.
    const el = stageHostRef.current;
    if (!mounted || !el) return;
    const updateScale = () => {
      if (stageHostRef.current !== el) return;
      const next = fitSlideEditor(el.clientWidth, el.clientHeight, rulers);
      if (!next) return;
      setLayout(prev => prev.scale === next.scale && prev.sidePager === next.sidePager && prev.lift === next.lift ? prev : next);
    };
    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(el);
    return () => ro.disconnect();
  }, [stageHostRef, mounted, rulers]);

  return layout;
}

/**
 * Proportional scale for the fullscreen presentation overlay, recomputed on
 * window resize and when step-mode narration space is reserved at the bottom.
 */
export function usePresentationCanvasScale(
  hostRef: RefObject<HTMLDivElement | null>,
  mounted: boolean,
  stepMode: boolean,
): number {
  const [presentScale, setPresentScale] = useState(0.6);

  useEffect(() => {
    const host = hostRef.current;
    if (!mounted || !host) return;
    const footer = stepMode ? document.querySelector('.jj-stage-footer') : null;
    const updatePresent = () => {
      // The containing block may start below TopBar. Only reserve the part
      // of the Step footer which actually overlaps the presentation area.
      const box = host.getBoundingClientRect();
      const overlap = footer ? Math.max(0, box.bottom - footer.getBoundingClientRect().top) : 0;
      host.style.paddingBottom = Math.ceil(overlap) + 'px';
      const height = Math.max(1, host.clientHeight - Math.ceil(overlap) - 2);
      setPresentScale(Math.min(Math.max(1, host.clientWidth - 16) / 1920, height / 1080));
    };
    updatePresent();
    const observer = new ResizeObserver(updatePresent);
    observer.observe(host);
    if (footer) observer.observe(footer);
    return () => {
      observer.disconnect();
      host.style.removeProperty('padding-bottom');
    };
  }, [hostRef, mounted, stepMode]);

  return presentScale;
}
