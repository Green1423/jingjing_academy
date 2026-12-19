import { useEffect, useRef } from 'react';
import { useNodesInitialized, type useReactFlow } from '@xyflow/react';
import type { CanvasCard } from '@/types/models';
import { useReducedMotion } from '@/utils/motion';

type SetCenter = ReturnType<typeof useReactFlow>['setCenter'];
type FitView = ReturnType<typeof useReactFlow>['fitView'];

interface UseCanvasCameraParams {
  cards: CanvasCard[];
  searchMatches: Set<string>;
  focusTargetCardId: string | null;
  stepMode: boolean;
  activeSessionId: string | null;
  activeStepIndex: number;
  setCenter: SetCenter;
  fitView: FitView;
}

/** Camera moves driven by the toolbar search and by step/focus target changes. */
export function useCanvasCamera({
  cards,
  searchMatches,
  focusTargetCardId,
  stepMode,
  activeSessionId,
  activeStepIndex,
  setCenter,
  fitView,
}: UseCanvasCameraParams): void {
  const reducedMotion = useReducedMotion();
  const seenCardIdsRef = useRef<Set<string> | null>(null);
  if (seenCardIdsRef.current === null) seenCardIdsRef.current = new Set(cards.map((c) => c.id));
  const pendingFirstFrameRef = useRef(false);
  for (const card of cards) {
    if (!seenCardIdsRef.current.has(card.id)) {
      seenCardIdsRef.current.add(card.id);
      pendingFirstFrameRef.current = true;
    }
  }
  // The controlled node list updates in an effect after `doc.cards`. On the very
  // first generated diagram, calling fitView before ReactFlow has mounted and
  // measured the new cards sees an empty node lookup and silently does nothing.
  // Wait for measurement (it flips false→true when nodes are added) before framing.
  const nodesInitialized = useNodesInitialized();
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
    if (!stepMode || !nodesInitialized) return;
    // Controlled nodes can lag the document by one render. Do not consume a
    // first-generation framing request until the DOM actually contains all cards.
    if (
      pendingFirstFrameRef.current &&
      typeof document !== 'undefined' &&
      document.querySelectorAll('.react-flow__node-studyCard').length < cards.length
    ) {
      return;
    }
    pendingFirstFrameRef.current = false;
    const target = focusTargetCardId
      ? cards.find((c) => c.id === focusTargetCardId)
      : undefined;
    if (target) {
      void setCenter(target.x + target.width / 2 + 120, target.y + target.height / 2, {
        zoom: 1.0,
        duration: reducedMotion ? 0 : 500,
      });
      return;
    }
    // Step/follow-up snapshots can lack a valid focus id (legacy data, branch
    // snapshots, or an AI target that no longer exists). Never leave the camera
    // on an unrelated viewport: fit every card in this Step so its diagram is
    // actually visible as soon as the Step opens or switches.
    if (cards.length > 0) {
      void fitView({
        padding: 0.18,
        maxZoom: 1,
        duration: reducedMotion ? 0 : 320,
      });
    }
  }, [
    activeSessionId,
    activeStepIndex,
    focusTargetCardId,
    stepMode,
    cards,
    setCenter,
    fitView,
    reducedMotion,
    nodesInitialized,
  ]);

  // Ordinary (non-Step) canvas: generated cards can also arrive long after the
  // initial empty ReactFlow mount, where the `fitView` prop is no longer active.
  // Frame them once measured; text edits/drags keep the same ids and never move the camera.
  useEffect(() => {
    if (stepMode || !pendingFirstFrameRef.current || !nodesInitialized || cards.length === 0) return;
    if (document.querySelectorAll('.react-flow__node-studyCard').length < cards.length) return;
    pendingFirstFrameRef.current = false;
    void fitView({ padding: 0.18, maxZoom: 1, duration: reducedMotion ? 0 : 320 });
  }, [cards, fitView, nodesInitialized, reducedMotion, stepMode]);
}
