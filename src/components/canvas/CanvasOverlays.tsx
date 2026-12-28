import React, { type RefObject } from 'react';
import { useViewport } from '@xyflow/react';
import { CanvasRulerOverlay, type RulerState } from '@/components/CanvasRulerOverlay';
import { InkSvgOverlay, type InkToolConfig } from '@/components/InkAnnotationStudio';
import {
  StageMarqueeOverlay,
  type MarqueeRect,
  type ResolvedScreenshotAsk,
} from '@/components/StageMarqueeOverlay';
import type { InkStroke } from '@/types/models';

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
 * Isolated subscriber to ReactFlow's live `(x, y, zoom)` viewport so panning
 * and zooming only updates the ink SVG `<g transform>` without re-rendering
 * CanvasWorkspace or its nodes.
 */
const CanvasInkLayer: React.FC<{
  strokes: InkStroke[];
  config: InkToolConfig;
  ruler: RulerState | null;
  onChangeStrokes: (nextStrokes: InkStroke[]) => void;
}> = ({ strokes, config, ruler, onChangeStrokes }) => {
  const viewport = useViewport();
  return (
    <InkSvgOverlay
      strokes={strokes}
      config={config}
      ruler={ruler}
      viewport={viewport}
      onChangeStrokes={onChangeStrokes}
      className="z-15"
    />
  );
};

/**
 * Layers stacked above the React Flow viewport: canvas-anchored handwriting ink,
 * the movable ruler, and the screenshot marquee. The narration text lives in the
 * shared bottom NarrationDock; the whale pointer is a flow node next to the card.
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
}) => {
  return (
    <>
      {/* Canvas-anchored Handwriting / Highlighter / 10-Shapes / Ruler / 3-Mode Eraser Layer */}
      {(inkStrokes.length > 0 || inkConfig.activeTool !== 'pointer' || inkConfig.rulerEnabled) && (
        <CanvasInkLayer
          strokes={inkStrokes}
          config={inkConfig}
          ruler={inkConfig.rulerEnabled ? rulerState : null}
          onChangeStrokes={onChangeStrokes}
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
    </>
  );
};
