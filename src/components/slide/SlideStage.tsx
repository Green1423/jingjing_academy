import React, { useLayoutEffect, useRef } from 'react';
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
import { trackPointerDrag } from '@/utils/pointerDrag';
import { toggleLayerSelection } from '@/utils/slideLayers';
import { selectInRect } from '@/utils/slideText';
import type { SlideHome } from './useSlideHome';
import type { DragState, SlideThemeId, SlideThemeSpec } from './slidePresets';
import { SlideCompanionSprite } from './SlideCompanionSprite';
import { SlidePageTransition } from './SlidePageTransition';
import { SlideStageBlock } from './SlideStageBlock';

interface SlideStageProps {
  stageHostRef: RefObject<HTMLDivElement | null>;
  transitionPreview: number;
  stageBoxRef: RefObject<HTMLDivElement | null>;
  activeFrame: SlideFrame | undefined;
  frames: SlideFrame[];
  safeFrameIdx: number;
  deckTitle: string;
  theme: SlideThemeSpec;
  slideTheme: SlideThemeId;
  scale: number;
  sidePager: boolean;
  lift?: number;
  snapLines?: import('@/utils/slideAlignment').SnapLines;
  aids: import('./SlideEditorToolbar').SlideAids;
  presenting: boolean;
  isExplainingActive: boolean;
  isThinking: boolean;
  focusPose: CompanionPose;
  focusedBlock: SlideBlock | null;
  selectedIds: Set<string>;
  onSelectMany: SlideHome['selectMany'];
  onSelectText: SlideHome['selectText'];
  maskedBlocks: Set<string>;
  badges: Map<string, number>;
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
  stageBoxRef, transitionPreview,
  activeFrame,
  frames,
  safeFrameIdx,
  deckTitle,
  theme,
  slideTheme,
  scale,
  sidePager, lift,
  aids, snapLines,
  presenting,
  isExplainingActive,
  isThinking,
  focusPose,
  focusedBlock,
  selectedIds, onSelectMany, onSelectText,
  maskedBlocks, badges,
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
  const marquee = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ id: number; release: () => void } | null>(null);
  const cancel = () => {
    gesture.current?.release();
    gesture.current = null;
    if (marquee.current) marquee.current.hidden = true;
  };
  useLayoutEffect(() => cancel, [activeFrame?.id, presenting, scale]);
  const begin = (event: React.PointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (!activeFrame || !event.isPrimary || event.button !== 0 || presenting ||
      (target !== event.currentTarget && !stageBoxRef.current?.contains(target)) ||
      target.closest('[data-ctx-slide-block-id],.no-print,button,a')) return;
    const overlay = marquee.current;
    if (!overlay || gesture.current) return;
    event.preventDefault();
    const { clientX: x, clientY: y, pointerId, currentTarget } = event;
    const extend = event.shiftKey || event.ctrlKey || event.metaKey;
    const host = currentTarget.getBoundingClientRect();
    currentTarget.setPointerCapture(pointerId);
    onBackgroundClick();
    const isClick = (e: PointerEvent) => Math.max(Math.abs(e.clientX - x), Math.abs(e.clientY - y)) < 4;
    // Only the marquee changes while dragging. Commit the selection once on release.
    const release = trackPointerDrag(window, pointerId, e => {
      overlay.hidden = isClick(e);
      Object.assign(overlay.style, {
        left: Math.min(x, e.clientX) - host.left + 'px', top: Math.min(y, e.clientY) - host.top + 'px',
        width: Math.abs(e.clientX - x) + 'px', height: Math.abs(e.clientY - y) + 'px',
      });
    }, e => {
      cancel();
      const box = stageBoxRef.current?.firstElementChild?.getBoundingClientRect();
      if (!e || !box) return;
      const hits = isClick(e) ? [] : selectInRect(activeFrame.blocks.filter(b => !b.hidden && !b.locked),
        (x - box.left) / scale, (y - box.top) / scale, (e.clientX - box.left) / scale, (e.clientY - box.top) / scale);
      onSelectMany(extend ? [...new Set([...selectedIds, ...hits])] : hits);
    });
    gesture.current = { id: pointerId, release };
  };
  return (
    <div
      ref={stageHostRef}
      data-slide-page=""
      data-testid="slide-stage"
      data-slide-theme={slideTheme}
      onPointerDown={begin}
      onLostPointerCapture={e => { if (gesture.current?.id === e.pointerId) cancel(); }}
      className="relative touch-none flex-1 min-w-0 flex items-center justify-center overflow-hidden jj-slide-surface pattern-dot"
    >
      {activeFrame && aids.rulers && (
        <div className="absolute pointer-events-none no-print" aria-hidden="true" data-testid="slide-rulers"
          style={{ width: Math.round(1920 * scale), height: Math.round(1080 * scale),
            transform: 'translateY(' + (frames.length > 1 ? -(lift ?? 0) : 0) + 'px)' }}>
          <Ruler scale={scale} />
          <Ruler scale={scale} vertical />
        </div>
      )}
      {activeFrame && (
        <div
          ref={stageBoxRef}
          style={{
            bottom: frames.length > 1 ? lift : undefined,
            width: Math.round(1920 * scale),
            height: Math.round(1080 * scale),
          }}
          className="relative isolate shrink-0 rounded-2xl shadow-2xl overflow-hidden border border-jj-ink/20 select-none"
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
            {aids.grid && <div className="slide-view-grid no-print" data-testid="slide-grid" aria-hidden="true"
              style={{ backgroundSize: scale < .23 ? '120px 120px' : '60px 60px' }} />}
            {aids.guides && (
              <div data-testid="slide-guides" className="no-print pointer-events-none absolute inset-0 z-0">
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

            {activeFrame.blocks.filter(b => !b.hidden).map((blk) => (
              <SlideStageBlock
                key={blk.id}
                blk={blk}
                theme={theme}
                selected={selectedIds.has(blk.id)}
                multi={selectedIds.size > 1}
                pageNumber={safeFrameIdx + 1}
                onSelectText={onSelectText}
                onToggle={() => onSelectMany(toggleLayerSelection(activeFrame.blocks, selectedIds, blk))}
                focused={focusedBlock?.id === blk.id}
                masked={maskedBlocks.has(blk.id)}
                badge={badges.get(blk.id)}
                dragging={dragState?.blockId === blk.id}
                onSelect={onSelectBlock}
                onDragStateChange={onDragStateChange}
              />
            ))}

            {snapLines && <div aria-hidden="true" className="absolute inset-0 z-40 pointer-events-none no-print">
              {snapLines.x !== undefined && <div data-slide-align="x" className="absolute h-full bg-[var(--md-sys-color-error)]"
                style={{ left: snapLines.x, width: 1.5 / scale, transform: 'translateX(-50%)' }} />}
              {snapLines.y !== undefined && <div data-slide-align="y" className="absolute w-full bg-[var(--md-sys-color-error)]"
                style={{ top: snapLines.y, height: 1.5 / scale, transform: 'translateY(-50%)' }} />}
            </div>}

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

          {transitionPreview > 0 && <SlidePageTransition key={transitionPreview} frames={frames}
            index={safeFrameIdx} theme={theme} scale={scale} />}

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

      <div hidden ref={marquee} data-testid="slide-selection-box"
        className="pointer-events-none absolute z-30 border border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary)]/15" />
      <span role="status" className="sr-only">{selectedIds.size ? '已选 ' + selectedIds.size + ' 个对象' : ''}</span>

      {/* Quick slide switcher */}
      {frames.length > 1 && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`no-print absolute z-20 flex items-center gap-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)]/90 border border-[var(--md-sys-color-outline-variant)] text-xs shadow-lg ${
            sidePager ? 'right-2 top-1/2 -translate-y-1/2 flex-col px-1 py-2' : 'bottom-3 left-1/2 -translate-x-1/2 px-2.5 py-1'
          }`}
        >
          <button
            type="button"
            disabled={safeFrameIdx === 0}
            aria-label="上一张幻灯片"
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
            aria-label="下一张幻灯片"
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

/** Logical page coordinates. Keep the ticks outside the draggable canvas. */
function Ruler({ scale, vertical = false }: { scale: number; vertical?: boolean }) {
  const extent = vertical ? 1080 : 1920;
  const step = scale < .23 ? 120 : 60;
  const interval = scale * step < 10 ? 6 : scale * step < 17 ? 4 : 2;
  return <div style={{ width: extent * scale }} className={'slide-view-ruler ' + (vertical ? 'vertical' : 'horizontal')}>
    {Array.from({ length: Math.ceil(extent / step) }, (_, i) => {
      const label = i % interval === 0 && (extent - i * step) * scale > 22;
      return <span key={i} style={{ left: i * step * scale }} data-major={label}>{label && i * step}</span>;
    })}
  </div>;
}
