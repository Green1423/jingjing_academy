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
      const pad = 36;
      const availW = Math.max(240, el.clientWidth - pad);
      const availH = Math.max(160, el.clientHeight - pad);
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
export function usePresentationCanvasScale(presenting: boolean, stepMode: boolean): number {
  const [presentScale, setPresentScale] = useState(0.6);

  useEffect(() => {
    if (!presenting) return;
    const updatePresent = () => {
      const w = window.innerWidth - 48;
      // Reserve breathing room at bottom when teaching narration + StepControlBar are shown
      const bottomReserve = stepMode ? 225 : 104;
      const h = Math.max(240, window.innerHeight - bottomReserve);
      setPresentScale(Math.max(0.2, Math.min(w / 1920, h / 1080)));
    };
    updatePresent();
    window.addEventListener('resize', updatePresent);
    return () => window.removeEventListener('resize', updatePresent);
  }, [presenting, stepMode]);

  return presentScale;
}
