import React from 'react';
import type { RefObject } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { CompanionPose, PinTag, SlideBlock, SlideFrame } from '@/types/models';
import { InlineMath } from '@/components/MathMarkdown';
import { PinTagBadgeView } from '@/components/PinTagNode';
import {
  StageMarqueeOverlay,
  type MarqueeRect,
  type ResolvedScreenshotAsk,
} from '@/components/StageMarqueeOverlay';
import type { DragState, SlideThemeId, SlideThemeSpec } from './slidePresets';
import { SlideCompanionSprite } from './SlideCompanionSprite';
import { SlideStageBlock } from './SlideStageBlock';

interface SlideStageProps {
  stageHostRef: RefObject<HTMLDivElement | null>;
  stageBoxRef: RefObject<HTMLDivElement | null>;
  activeFrame: SlideFrame | undefined;
  frames: SlideFrame[];
  safeFrameIdx: number;
  deckTitle: string;
  theme: SlideThemeSpec;
  slideTheme: SlideThemeId;
  scale: number;
  showGridGuides: boolean;
  presenting: boolean;
  isExplainingActive: boolean;
  isThinking: boolean;
  focusPose: CompanionPose;
  focusedBlock: SlideBlock | null;
  selectedBlockId: string | null;
  previewStep: number | null;
  dragState: DragState | null;
  pinTags: PinTag[];
  expandedPinId: string | null;
  onBackgroundClick: () => void;
  onSelectBlock: (id: string | null) => void;
  onDragStateChange: (state: DragState | null) => void;
  onQuickSwitchFrame: (idx: number) => void;
  onTogglePin: (id: string) => void;
  onDeletePin: (id: string) => void;
  onPinCreated: (id: string) => void;
  onSpeak: (text: string) => void;
  onOpenChat: () => void;
  onResolveCapture: (rect: MarqueeRect, hostRect: DOMRect) => ResolvedScreenshotAsk | null;
}

/**
 * Center pane of the Slide Studio: proportionally scaled 1920×1080 stage with
 * editable blocks, alignment guides, footer, companion sprite, anchored pin tags,
 * the narration dock, the quick frame switcher and the marquee overlay.
 */
export const SlideStage: React.FC<SlideStageProps> = ({
  stageHostRef,
  stageBoxRef,
  activeFrame,
  frames,
  safeFrameIdx,
  deckTitle,
  theme,
  slideTheme,
  scale,
  showGridGuides,
  presenting,
  isExplainingActive,
  isThinking,
  focusPose,
  focusedBlock,
  selectedBlockId,
  previewStep,
  dragState,
  pinTags,
  expandedPinId,
  onBackgroundClick,
  onSelectBlock,
  onDragStateChange,
  onQuickSwitchFrame,
  onTogglePin,
  onDeletePin,
  onPinCreated,
  onSpeak,
  onOpenChat,
  onResolveCapture,
}) => {
  return (
    <div
      ref={stageHostRef}
      data-testid="slide-stage"
      data-slide-theme={slideTheme}
      onClick={onBackgroundClick}
      className="relative flex-1 min-w-0 flex items-center justify-center overflow-hidden paper-dark pattern-dot"
    >
      {activeFrame && (
        <div
          ref={stageBoxRef}
          style={{
            width: Math.round(1920 * scale),
            height: Math.round(1080 * scale),
          }}
          className="relative shrink-0 rounded-2xl shadow-2xl overflow-hidden border border-jj-ink/20 select-none"
        >
          <div
            style={{
              width: 1920,
              height: 1080,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
              backgroundColor: theme.bg,
              color: theme.text,
            }}
            className={`${slideTheme === 'dark' ? 'slide-dark-scope' : 'slide-paper-scope'} relative`}
          >
            {theme.accentBar && (
              <div
                style={{ background: theme.accentBar }}
                className="absolute top-0 left-0 right-0 h-2.5"
              />
            )}

            {/* Optional Visual Alignment & Safe-Area Reference Guides (never auto-layouts!) */}
            {showGridGuides && (
              <div className="no-print pointer-events-none absolute inset-0 z-0">
                <div
                  style={{ left: 72, top: 48, right: 72, bottom: 60 }}
                  className="absolute border-2 border-dashed border-jj-cobalt/35 rounded-xl"
                />
                <div
                  style={{ left: 960, top: 48, bottom: 60 }}
                  className="absolute w-px border-l-2 border-dashed border-jj-cobalt/30"
                />
                <div
                  style={{ left: 72, right: 72, top: 540 }}
                  className="absolute h-px border-t-2 border-dashed border-jj-cobalt/30"
                />
              </div>
            )}

            {activeFrame.blocks.map((blk) => (
              <SlideStageBlock
                key={blk.id}
                blk={blk}
                theme={theme}
                selected={blk.id === selectedBlockId}
                focused={focusedBlock?.id === blk.id}
                masked={
                  previewStep !== null && blk.revealOrder > 0 && blk.revealOrder > previewStep
                }
                dragging={dragState?.blockId === blk.id}
                onSelect={onSelectBlock}
                onDragStateChange={onDragStateChange}
              />
            ))}

            {/* Clean Slide Footer */}
            <div
              style={{ color: theme.muted }}
              className="pointer-events-none absolute bottom-5 left-12 right-12 flex items-center justify-between text-jj-19 opacity-75"
            >
              <span className="truncate max-w-[70%]">
                <InlineMath text={deckTitle} />
              </span>
              <span className="font-mono">
                {String(safeFrameIdx + 1).padStart(2, '0')} /{' '}
                {String(frames.length).padStart(2, '0')}
              </span>
            </div>

            {/* Whale-chan Sprite ONLY anchored inside the 1920x1080 PPT coordinate frame during active explanation! */}
            {!presenting && isExplainingActive && (
              <SlideCompanionSprite
                focusedBlock={focusedBlock}
                isThinking={isThinking}
                focusPose={focusPose}
                onClick={onOpenChat}
                alt="小鲸鱼指点 PPT"
                title="小鲸鱼正在指点当前 PPT 要点（位置锚定在 PPT 坐标系内）；点击可打开对话抽屉"
              />
            )}
          </div>

          {/* PinTags anchored onto the Slide Stage */}
          {pinTags.map((pin) => (
            <div
              key={pin.id}
              onClick={(e) => e.stopPropagation()}
              style={{
                left: Math.max(8, Math.min(Math.round(1920 * scale) - 180, pin.x * scale)),
                top: Math.max(8, Math.min(Math.round(1080 * scale) - 44, pin.y * scale)),
              }}
              className="no-print absolute z-40"
            >
              <PinTagBadgeView
                pin={pin}
                expanded={expandedPinId === pin.id}
                onToggleExpand={onTogglePin}
                onSpeak={onSpeak}
                onDelete={onDeletePin}
              />
            </div>
          ))}
        </div>
      )}

      {/* Quick Bottom Slide Switcher Pill */}
      {frames.length > 1 && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="no-print absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--md-sys-color-surface-container-high)]/90 border border-[var(--md-sys-color-outline-variant)] text-xs shadow-lg"
        >
          <button
            type="button"
            disabled={safeFrameIdx === 0}
            onClick={() => onQuickSwitchFrame(safeFrameIdx - 1)}
            className="p-1 rounded-full hover:bg-[var(--md-sys-color-surface-container-lowest)]/10 disabled:opacity-30"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono px-1.5 text-jj-11-5">
            {safeFrameIdx + 1} / {frames.length}
          </span>
          <button
            type="button"
            disabled={safeFrameIdx >= frames.length - 1}
            onClick={() => onQuickSwitchFrame(safeFrameIdx + 1)}
            className="p-1 rounded-full hover:bg-[var(--md-sys-color-surface-container-lowest)]/10 disabled:opacity-30"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <StageMarqueeOverlay
        containerRef={stageHostRef}
        stageLabel="Slide"
        onResolveCapture={onResolveCapture}
        onPinCreated={onPinCreated}
      />
    </div>
  );
};
