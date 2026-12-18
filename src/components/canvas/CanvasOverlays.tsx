import React, { type RefObject } from 'react';
import { CanvasRulerOverlay, type RulerState } from '@/components/CanvasRulerOverlay';
import { InkSvgOverlay, type InkToolConfig } from '@/components/InkAnnotationStudio';
import {
  StageMarqueeOverlay,
  type MarqueeRect,
  type ResolvedScreenshotAsk,
} from '@/components/StageMarqueeOverlay';
import type { InkStroke } from '@/types/models';
import { usePresence } from '@/utils/motion';

interface CanvasOverlaysProps {
  containerRef: RefObject<HTMLDivElement | null>;
  inkStrokes: InkStroke[];
  inkConfig: InkToolConfig;
  rulerState: RulerState;
  onChangeStrokes: (nextStrokes: InkStroke[]) => void;
  onRulerChange: (ruler: RulerState) => void;
  onCloseRuler: () => void;
  resolveCanvasCapture: (rect: MarqueeRect, bounds: DOMRect) => ResolvedScreenshotAsk | null;
  onPinCreated: (pinId: string) => void;
  stepMode: boolean;
}

/**
 * Layers stacked above the React Flow viewport: handwriting ink, the movable
 * ruler, the screenshot marquee and the Step spotlight veil. The narration
 * text lives in the shared bottom NarrationDock; the whale pointer is a flow
 * node positioned next to the focused card.
 */
export const CanvasOverlays: React.FC<CanvasOverlaysProps> = ({
  containerRef,
  inkStrokes,
  inkConfig,
  rulerState,
  onChangeStrokes,
  onRulerChange,
  onCloseRuler,
  resolveCanvasCapture,
  onPinCreated,
  stepMode,
}) => {
  const spotlight = usePresence(stepMode, 200);
  return (
  <>
    {/* Reference-matched Handwriting / Highlighter / 10-Shapes / Ruler / 3-Mode Eraser Layer */}
    {(inkStrokes.length > 0 || inkConfig.activeTool !== 'pointer' || inkConfig.rulerEnabled) && (
      <InkSvgOverlay
        strokes={inkStrokes}
        config={inkConfig}
        ruler={inkConfig.rulerEnabled ? rulerState : null}
        onChangeStrokes={onChangeStrokes}
        className="z-15"
      />
    )}

    {/* Interactive Straight-Edge Ruler */}
    {inkConfig.rulerEnabled && (
      <CanvasRulerOverlay
        ruler={rulerState}
        onChange={onRulerChange}
        onClose={onCloseRuler}
      />
    )}

    {/* Universal Screenshot Marquee Overlay */}
    <StageMarqueeOverlay
      containerRef={containerRef}
      stageLabel="画布"
      onResolveCapture={resolveCanvasCapture}
      onPinCreated={onPinCreated}
    />

    {spotlight.mounted && (
      <div data-state={spotlight.state} className="jj-spotlight pointer-events-none absolute inset-0 spotlight-veil z-10" />
    )}

  </>
  );
};
