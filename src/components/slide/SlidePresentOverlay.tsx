import { usePanelPresence } from '@/utils/motion';
import React from 'react';
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { ChevronLeft, ChevronRight, StickyNote, X } from 'lucide-react';
import type { CompanionPose, SlideBlock, SlideFrame } from '@/types/models';
import { InlineMath } from '@/components/MathMarkdown';
import {
  renderSlideBlockBody,
  slideBlockPaddingClass,
  type SlideThemeId,
  type SlideThemeSpec,
} from './slidePresets';
import type { StateSetter } from './slideEditorTypes';
import { slideBlockFrameStyle } from './slideBlockStyle';
import { SlideCompanionSprite } from './SlideCompanionSprite';

import type { AnimationGroup } from '@/utils/slideAnimations';
import type { PlaybackMode } from './slidePlayer';
import { SlidePageTransition } from './SlidePageTransition';
import { useSlidePresentation } from './useSlidePresentation';

export interface SlidePresentOverlayProps {
  presentHostRef: RefObject<HTMLDivElement | null>;
  frames: SlideFrame[];
  activeFrame: SlideFrame;
  safeFrameIdx: number;
  deckTitle: string;
  theme: SlideThemeSpec;
  slideTheme: SlideThemeId;
  presentScale: number;
  groups: AnimationGroup[];
  focusTargetCardId: string | null;
  mode: PlaybackMode;
  onRecord: (clicks: number[]) => void;
  setFrameIdx: StateSetter<number>;
  setPresenting: StateSetter<boolean>;
  manualExitPresentRef: { current: boolean };
  focusedBlock: SlideBlock | null;
  isExplainingActive: boolean;
  isThinking: boolean;
  focusPose: CompanionPose;
  stepMode: boolean;
  stepNarration?: string;
  showStepScript: boolean;
  onToggleStepScript: () => void;
  onOpenChat: () => void;
  presenceState?: 'open' | 'closed';
}

/**
 * Fullscreen presentation playback overlay (also auto-launched during Slide
 * explanation): scaled 1920×1080 slide, animation timeline, exit/navigation, and the Step narration teleprompter.
 */
export const SlidePresentOverlay: React.FC<SlidePresentOverlayProps> = (props) => {
  const {
    presentHostRef,
    frames,
    activeFrame,
    safeFrameIdx,
    deckTitle,
    theme,
    slideTheme,
    presentScale,
    groups, mode,
    focusedBlock,
    isExplainingActive,
    isThinking,
    focusPose,
    stepMode,
    stepNarration,
    showStepScript,
    onToggleStepScript,
    onOpenChat,
    presenceState = 'open',
  } = props;
  const play = useSlidePresentation(props);
  const overlayRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay || presenceState !== 'open') return;
    const previous = document.activeElement;
    // Space/Enter should page the presentation, not activate the toolbar behind it.
    overlay.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected && overlay.contains(document.activeElement)) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [presenceState]);
  const scriptPanel = usePanelPresence(mode === 'show' && !stepMode && showStepScript && Boolean(stepNarration));
  useLayoutEffect(() => {
    if (!scriptPanel.mounted) return;
    overlayRef.current?.querySelector('[aria-current="step"]')?.scrollIntoView({ block: 'nearest' });
  }, [scriptPanel.mounted, play.sentence]);
  const controls = 'jj-btn-sm inline-flex items-center justify-center gap-1 rounded-full px-2 hover:bg-[var(--md-sys-color-surface-container-lowest)]/15 disabled:opacity-40';
  const sources = new Set(groups.filter(g => g.trigger === 'object').map(g => g.sourceId));
  const clickCount = groups.filter(g => g.trigger === 'click').length;
  return (
    <div
      ref={overlayRef}
      tabIndex={-1}
      onClick={() => { if (!stepMode || groups.length) play.next(); }}
      data-state={presenceState}
      className="jj-present-overlay fixed inset-0 z-40 bg-jj-void/98 flex flex-col items-center gap-2 py-2 select-none"
    >
      {/* Top-right compact Exit Presentation button */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="no-print shrink-0 self-end mr-3 flex items-center gap-2 text-xs text-[var(--md-sys-color-on-dark)]"
      >
        <span className="px-3 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container-lowest)]/10 text-[var(--md-sys-color-on-dark)]/80 text-xs font-mono">
          P{safeFrameIdx + 1} / {frames.length}
        </span>
        {mode === 'record' &&
          <button type="button" className={controls} disabled={!play.recorded} onClick={play.save}>
            保存时序 {play.recorded}/{clickCount}
          </button>}
        <button
          type="button"
          onClick={play.exit}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container-lowest)]/12 hover:bg-[var(--md-sys-color-surface-container-lowest)]/20 text-[var(--md-sys-color-on-dark)] text-xs font-medium border border-[var(--md-sys-color-outline-variant)]/50 transition-colors"
        >
          <X className="w-3.5 h-3.5" />
          <span>{mode === 'preview' ? '结束预览' : mode === 'record' ? '取消记录' : stepMode ? '退出放映 / 编辑 PPT' : '退出演示 (Esc)'}</span>
        </button>
      </div>

      <div ref={presentHostRef} className="flex w-full min-h-0 flex-1 items-center justify-center">
        <div
          ref={play.root}
          data-testid="slide-projected-frame"
          style={{
            width: Math.round(1920 * presentScale),
            height: Math.round(1080 * presentScale),
          }}
          className="relative isolate rounded-2xl shadow-2xl overflow-hidden border border-[var(--md-sys-color-outline-variant)]/40"
        >
          <div
            key={`${activeFrame.id}:${safeFrameIdx}`}
            style={{
              width: 1920,
              height: 1080,
              transform: `scale(${presentScale})`,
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
            {activeFrame.blocks.filter(b => !b.hidden).map((blk) => {
              const isFocused = focusedBlock?.id === blk.id;
              const trigger = mode !== 'preview' && sources.has(blk.id);
              return (
                <div
                  key={`${safeFrameIdx}:${blk.id}`}
                  data-slide-object={blk.id}
                  role={trigger ? 'button' : undefined}
                  tabIndex={trigger ? 0 : undefined}
                  onKeyDown={trigger ? e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      play.object(blk.id);
                    }
                  } : undefined}
                  onClick={trigger ? e => {
                    e.stopPropagation();
                    play.object(blk.id);
                    overlayRef.current?.focus({ preventScroll: true });
                  } : undefined}
                  style={slideBlockFrameStyle(blk, theme)}
                  className={`absolute rounded-3xl border ${trigger ? 'cursor-pointer' : ''} ${slideBlockPaddingClass(blk)} ${
                    isFocused && isExplainingActive ? 'ring-4 ring-jj-sky shadow-2xl z-10' : ''
                  }`}
                >
                  {renderSlideBlockBody(blk, theme, safeFrameIdx + 1)}
                </div>
              );
            })}

            <div
              style={{ color: theme.muted }}
              className="pointer-events-none absolute bottom-5 left-12 right-12 flex items-center justify-between text-jj-19 opacity-75"
            >
                <span><InlineMath text={deckTitle} /></span>
              <span className="font-mono">
                {String(safeFrameIdx + 1).padStart(2, '0')} /{' '}
                {String(frames.length).padStart(2, '0')}
              </span>
            </div>

            {/* Whale-chan Sprite anchored strictly in 1920x1080 PPT coordinate frame during Presentation Explanation */}
            {isExplainingActive && (
              <SlideCompanionSprite
                focusedBlock={focusedBlock}
                isThinking={isThinking}
                focusPose={focusPose}
                onClick={onOpenChat}
                alt="小鲸鱼演示指点"
              />
            )}
          </div>
          {presenceState === 'open' && <SlidePageTransition key={play.replayId} outgoingPage={play.outgoing} frames={frames}
            index={safeFrameIdx} theme={theme} scale={presentScale} />}
        </div>
      </div>

      {/* Manual playback of the current Step's narration */}
      {scriptPanel.mounted && stepNarration && (
        <div {...scriptPanel.props} data-panel="bottom"
          onClick={(e) => e.stopPropagation()}
          className="shrink-0 max-h-[23dvh] overflow-y-auto max-w-2xl w-[90vw] p-2.5 rounded-2xl bg-jj-navy/95 border border-[var(--md-sys-color-outline-variant)]/50 text-[var(--md-sys-color-on-dark)]/90 text-xs leading-relaxed shadow-2xl"
        >
          <div className="mb-1 text-jj-10-5">Step 讲稿 · 选择句子同步动画</div>
          {play.sentences.map((s, i) =>
            <button type="button" key={i} data-testid={'slide-sentence-' + (i + 1)}
              aria-current={play.sentence === i + 1 ? 'step' : undefined}
              onClick={() => {
                play.seek(i + 1);
                overlayRef.current?.focus({ preventScroll: true });
              }}
              className={'block w-full rounded-lg px-2 py-1.5 text-left leading-relaxed ' +
                (play.sentence === i + 1 ? 'bg-[var(--md-sys-color-surface)]/20 font-bold' : '')}>
              {i + 1}. <InlineMath text={s} />
            </button>)}
        </div>
      )}

      {(!stepMode || mode !== 'show') && (
        <div onClick={e => e.stopPropagation()}
          className="no-print flex max-w-[98%] shrink-0 items-center gap-1 rounded-full bg-jj-navy/90 px-2 py-1 text-xs text-[var(--md-sys-color-on-dark)]">
          {mode === 'show' && stepNarration && <>
            <button type="button" className={controls} onClick={onToggleStepScript} aria-pressed={showStepScript}
              title="显示/隐藏 Step 讲稿">
              <StickyNote size={14} />Step 讲稿{play.sentence > 0 ? ' ' + play.sentence : ''}
            </button>
            <button type="button" className={controls} onClick={play.speak}>{play.speaking ? '停止' : '朗读'}</button>
          </>}
          {mode !== 'preview' && <button type="button" className={controls} onClick={play.previous} title="上一页 / 上一步 (←)">
            <ChevronLeft size={16} />
          </button>}
          <span className="tabular-nums" data-testid="slide-progress">
            {groups.length ? play.count + '/' + groups.length : (safeFrameIdx + 1) + '/' + frames.length}
          </span>
          {mode !== 'preview' && <button type="button" className={controls} onClick={play.next} title="下一页 / 下一步 (→ / Space)">
            <ChevronRight size={16} />
          </button>}
          <button type="button" className={controls} onClick={play.replay}>重播</button>
        </div>
      )}
    </div>
  );
};
