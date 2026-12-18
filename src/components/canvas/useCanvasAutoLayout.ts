import { useCallback, useEffect, useRef } from 'react';
import type { useReactFlow } from '@xyflow/react';
import type { AcademyStore } from '@/store/types';
import type { CanvasCard } from '@/types/models';
import { hasCardOverlaps } from '@/utils/canvasLayout';
import { useReducedMotion } from '@/utils/motion';

type FitView = ReturnType<typeof useReactFlow>['fitView'];

interface UseCanvasAutoLayoutParams {
  cards: CanvasCard[];
  autoLayoutCanvas: AcademyStore['autoLayoutCanvas'];
  fitView: FitView;
  measureHeights?: () => Record<string, number>;
}

/** Overlap-triggered auto tidy-up plus the toolbar's fit / tidy actions. */
export function useCanvasAutoLayout({
  cards,
  autoLayoutCanvas,
  fitView,
  measureHeights,
}: UseCanvasAutoLayoutParams) {
  const reducedMotion = useReducedMotion();
  const cameraDuration = reducedMotion ? 0 : 350;
  const lastOverlapCardCountRef = useRef<number>(cards.length);
  const settleTimersRef = useRef<number[]>([]);
  const cancelPendingTidy = useCallback(() => {
    for (const timer of settleTimersRef.current) window.clearTimeout(timer);
    settleTimersRef.current = [];
  }, []);

  useEffect(() => cancelPendingTidy, [cancelPendingTidy]);

  // Only auto-tidy overlapping cards when card count increases (e.g. AI inserted
  // a canvas multi-card Step). React Flow commits its local node list one
  // render after this document update, and Mermaid/KaTeX height settles after
  // layout. Re-measure on a few short settle ticks; canvasActions skips any
  // tick whose current geometry no longer overlaps. A user drag/resize cancels
  // all pending ticks so it can NEVER yank a card back after manual input.
  useEffect(() => {
    const prevCount = lastOverlapCardCountRef.current;
    lastOverlapCardCountRef.current = cards.length;
    if (cards.length <= prevCount) return;
    cancelPendingTidy();
    let fitted = false;
    for (const delay of [80, 420, 900, 1800, 3000]) {
      const timer = window.setTimeout(() => {
        const measured = measureHeights?.();
        if (hasCardOverlaps(cards, measured)) {
          autoLayoutCanvas(measured, false);
          if (!fitted) {
            fitted = true;
            void fitView({ padding: 0.18, duration: cameraDuration });
          }
        }
      }, delay);
      settleTimersRef.current.push(timer);
    }
  }, [cards.length, autoLayoutCanvas, fitView, measureHeights, cancelPendingTidy, cameraDuration]);

  const fitAllCards = useCallback(() => {
    void fitView({ padding: 0.18, duration: 350 });
  }, [fitView, cameraDuration]);

  const tidyCanvas = useCallback(() => {
    autoLayoutCanvas(measureHeights?.(), true);
    window.setTimeout(() => void fitView({ padding: 0.18, duration: cameraDuration }), 60);
  }, [autoLayoutCanvas, fitView, measureHeights, cameraDuration]);

  return { fitAllCards, tidyCanvas, cancelPendingTidy };
}
