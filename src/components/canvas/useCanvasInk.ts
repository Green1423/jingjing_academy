import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  DEFAULT_INK_TOOL_CONFIG,
  type InkToolConfig,
} from '@/components/InkAnnotationStudio';
import {
  DEFAULT_RULER_STATE,
  type RulerState,
} from '@/components/CanvasRulerOverlay';
import type { AcademyStore } from '@/store/types';
import type { InkStroke, StudySession } from '@/types/models';

interface UseCanvasInkParams {
  activeSession: Pick<StudySession, 'id' | 'title'> | null;
  cardCount: number;
  containerRef: RefObject<HTMLDivElement | null>;
  mutateDocument: AcademyStore['mutateDocument'];
  showToast: AcademyStore['showToast'];
}

/**
 * Handwriting / ruler UI state local to the canvas, plus the document
 * mutations for stroke edits, "clear all" and closing the ruler.
 */
export function useCanvasInk({
  activeSession,
  cardCount,
  containerRef,
  mutateDocument,
  showToast,
}: UseCanvasInkParams) {
  const [inkConfig, setInkConfig] = useState<InkToolConfig>(DEFAULT_INK_TOOL_CONFIG);
  const [rulerState, setRulerState] = useState<RulerState>(DEFAULT_RULER_STATE);
  const lastSketchSessionRef = useRef<string | null>(null);

  // Auto-activate ink pen when user creates/enters an Empty Sketch session
  useEffect(() => {
    if (!activeSession) return;
    if (lastSketchSessionRef.current === activeSession.id) return;
    lastSketchSessionRef.current = activeSession.id;
    if (activeSession.title.includes('草图') && cardCount === 0) {
      setInkConfig((prev) => ({ ...prev, activeTool: 'ballpoint' }));
    }
  }, [activeSession, cardCount]);

  // Center ruler inside viewport when first toggled on
  const handleInkConfigChange = useCallback(
    (next: InkToolConfig) => {
      if (next.rulerEnabled && !inkConfig.rulerEnabled && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        setRulerState((prev) => ({
          ...prev,
          cx: Math.round(rect.width / 2),
          cy: Math.round(rect.height / 2),
          length: Math.min(540, Math.max(280, Math.round(rect.width * 0.56))),
        }));
      }
      setInkConfig(next);
    },
    [inkConfig.rulerEnabled, containerRef],
  );

  const handleChangeStrokes = useCallback(
    (nextStrokes: InkStroke[]) => {
      mutateDocument((d) => ({ ...d, inkStrokes: nextStrokes }));
    },
    [mutateDocument],
  );

  const handleClearInk = useCallback(() => {
    if (mutateDocument((d) => ({ ...d, inkStrokes: [] }))) {
      showToast('已清空画布手写笔迹');
    }
  }, [mutateDocument, showToast]);

  const handleCloseRuler = useCallback(() => {
    setInkConfig((prev) => ({ ...prev, rulerEnabled: false }));
  }, []);

  return {
    inkConfig,
    rulerState,
    setRulerState,
    handleInkConfigChange,
    handleChangeStrokes,
    handleClearInk,
    handleCloseRuler,
  };
}
