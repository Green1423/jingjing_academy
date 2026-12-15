import { useCallback, useEffect, useRef } from 'react';
import type { useReactFlow } from '@xyflow/react';
import type { AcademyStore } from '@/store/types';
import type { CanvasCard } from '@/types/models';
import { hasCardOverlaps } from '@/utils/canvasLayout';

type FitView = ReturnType<typeof useReactFlow>['fitView'];

interface UseCanvasAutoLayoutParams {
  cards: CanvasCard[];
  autoLayoutCanvas: AcademyStore['autoLayoutCanvas'];
  fitView: FitView;
}

/** Overlap-triggered auto tidy-up plus the toolbar's fit / tidy actions. */
export function useCanvasAutoLayout({ cards, autoLayoutCanvas, fitView }: UseCanvasAutoLayoutParams) {
  const lastOverlapCardCountRef = useRef<number>(cards.length);

  // Only auto-tidy overlapping cards when card count increases (e.g. AI inserted a new card),
  // NEVER yank a card back after the user manually drags it on touch/mouse!
  useEffect(() => {
    const prevCount = lastOverlapCardCountRef.current;
    lastOverlapCardCountRef.current = cards.length;
    if (cards.length <= prevCount) return;
    if (hasCardOverlaps(cards)) {
      autoLayoutCanvas(undefined, false);
      window.setTimeout(() => {
        void fitView({ padding: 0.18, duration: 350 });
      }, 60);
    }
  }, [cards, autoLayoutCanvas, fitView]);

  const fitAllCards = useCallback(() => {
    void fitView({ padding: 0.18, duration: 350 });
  }, [fitView]);

  const tidyCanvas = useCallback(() => {
    autoLayoutCanvas(undefined, true);
    window.setTimeout(() => void fitView({ padding: 0.18, duration: 350 }), 60);
  }, [autoLayoutCanvas, fitView]);

  return { fitAllCards, tidyCanvas };
}
