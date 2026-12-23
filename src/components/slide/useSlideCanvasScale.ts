import { useEffect, useState } from 'react';
import type { RefObject } from 'react';

/**
 * Proportional ResizeObserver for the editor canvas host.
 * Returns the current editor scale plus the measured host size.
 */
export function useEditorCanvasScale(stageHostRef: RefObject<HTMLDivElement | null>): {
  scale: number;
  hostSize: { w: number; h: number };
} {
  const [scale, setScale] = useState(0.45);
  const [hostSize, setHostSize] = useState({ w: 800, h: 520 });

  useEffect(() => {
    const el = stageHostRef.current;
    if (!el) return;
    const updateScale = () => {
      const pad = el.clientHeight < 300 ? 12 : 36;
      const availW = Math.max(1, el.clientWidth - pad);
      const availH = Math.max(1, el.clientHeight - pad);
      const next = Math.min(availW / 1920, availH / 1080, 0.9);
      setScale(next);
      setHostSize({ w: el.clientWidth, h: el.clientHeight });
    };
    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return { scale, hostSize };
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
