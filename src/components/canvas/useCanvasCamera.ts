import { useEffect } from 'react';
import type { useReactFlow } from '@xyflow/react';
import type { CanvasCard } from '@/types/models';

type SetCenter = ReturnType<typeof useReactFlow>['setCenter'];

interface UseCanvasCameraParams {
  cards: CanvasCard[];
  searchMatches: Set<string>;
  focusTargetCardId: string | null;
  stepMode: boolean;
  isRunning: boolean;
  setCenter: SetCenter;
}

/** Camera moves driven by the toolbar search and by step/focus target changes. */
export function useCanvasCamera({
  cards,
  searchMatches,
  focusTargetCardId,
  stepMode,
  isRunning,
  setCenter,
}: UseCanvasCameraParams): void {
  // Jump camera to first search match
  useEffect(() => {
    if (searchMatches.size === 0) return;
    const firstId = Array.from(searchMatches)[0];
    const card = cards.find((c) => c.id === firstId);
    if (card) {
      void setCenter(card.x + card.width / 2, card.y + card.height / 2, {
        zoom: 1.0,
        duration: 380,
      });
    }
  }, [searchMatches, cards, setCenter]);

  useEffect(() => {
    if (!focusTargetCardId) return;
    const target = cards.find((c) => c.id === focusTargetCardId);
    if (target && (stepMode || isRunning)) {
      void setCenter(target.x + target.width / 2 + 120, target.y + target.height / 2, {
        zoom: 1.0,
        duration: 500,
      });
    }
  }, [focusTargetCardId, stepMode, isRunning, cards, setCenter]);
}
