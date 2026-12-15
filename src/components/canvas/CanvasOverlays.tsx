import React, { type RefObject } from 'react';
import { CompanionAvatar } from '@/components/CompanionAvatar';
import { CanvasRulerOverlay, type RulerState } from '@/components/CanvasRulerOverlay';
import { InkSvgOverlay, type InkToolConfig } from '@/components/InkAnnotationStudio';
import {
  StageMarqueeOverlay,
  type MarqueeRect,
  type ResolvedScreenshotAsk,
} from '@/components/StageMarqueeOverlay';
import type { CanvasCard, CompanionPose, InkStroke } from '@/types/models';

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
  activeFocusCard: CanvasCard | null;
  focusPose: CompanionPose;
  isThinking: boolean;
  focusBubble: string | null;
  onOpenDrawer: () => void;
}

/**
 * Layers stacked above the React Flow viewport: handwriting ink, the movable
 * ruler, the screenshot marquee, the step spotlight veil and the floating
 * companion avatar used when no card is focused yet.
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
  activeFocusCard,
  focusPose,
  isThinking,
  focusBubble,
  onOpenDrawer,
}) => (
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

    {stepMode && (
      <div className="pointer-events-none absolute inset-0 spotlight-veil transition-opacity duration-500 z-10" />
    )}

    {!activeFocusCard && (
      <div
        className={`no-print absolute z-20 transition-all duration-500 ${
          stepMode
            ? 'bottom-16 right-3 md:bottom-24 md:right-10'
            : 'bottom-3 right-3 md:bottom-6 md:right-10'
        }`}
      >
        <CompanionAvatar
          pose={focusPose}
          isThinking={isThinking}
          bubble={focusBubble}
          onOpenDrawer={onOpenDrawer}
          size={stepMode ? 'lg' : 'md'}
        />
      </div>
    )}
  </>
);
