import { useEffect } from 'react';
import type { useReactFlow } from '@xyflow/react';
import type { CanvasCard } from '@/types/models';
import { useReducedMotion } from '@/utils/motion';

type SetCenter = ReturnType<typeof useReactFlow>['setCenter'];

interface UseCanvasCameraParams {
  cards: CanvasCard[];
  searchMatches: Set<string>;
  focusTargetCardId: string | null;
  stepMode: boolean;
  setCenter: SetCenter;
}

/** Camera moves driven by the toolbar search and by step/focus target changes. */
export function useCanvasCamera({
  cards,
  searchMatches,
  focusTargetCardId,
  stepMode,
  setCenter,
}: UseCanvasCameraParams): void {
  const reducedMotion = useReducedMotion();
  // Jump camera to first search match
  useEffect(() => {
    if (searchMatches.size === 0) return;
    const firstId = Array.from(searchMatches)[0];
    const card = cards.find((c) => c.id === firstId);
    if (card) {
      void setCenter(card.x + card.width / 2, card.y + card.height / 2, {
        zoom: 1.0,
        duration: reducedMotion ? 0 : 380,
      });
    }
  }, [searchMatches, cards, setCenter, reducedMotion]);

  useEffect(() => {
    if (!focusTargetCardId) return;
    const target = cards.find((c) => c.id === focusTargetCardId);
    if (target && stepMode) {
      void setCenter(target.x + target.width / 2 + 120, target.y + target.height / 2, {
        zoom: 1.0,
        duration: reducedMotion ? 0 : 500,
      });
    }
  }, [focusTargetCardId, stepMode, cards, setCenter, reducedMotion]);
}
