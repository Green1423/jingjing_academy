import { usePanelPresence } from '@/utils/motion';
import React from 'react';
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { ChevronLeft, ChevronRight, StickyNote, X } from 'lucide-react';
import type { CompanionPose, SlideBlock, SlideFrame } from '@/types/models';
import { InlineMath } from '@/components/MathMarkdown';
import {
  getRevealSteps,
  renderSlideBlockBody,
  slideBlockPaddingClass,
  type SlideThemeId,
  type SlideThemeSpec,
} from './slidePresets';
import type { StateSetter } from './slideEditorTypes';
import { slideBlockFrameStyle } from './slideBlockStyle';
import { SlideCompanionSprite } from './SlideCompanionSprite';

interface SlidePresentOverlayProps {
  presentHostRef: RefObject<HTMLDivElement | null>;
  frames: SlideFrame[];
  activeFrame: SlideFrame;
  safeFrameIdx: number;
  deckTitle: string;
  theme: SlideThemeSpec;
  slideTheme: SlideThemeId;
  presentScale: number;
  activeRevealSteps: number[];
  presentRevealIdx: number;
  setPresentRevealIdx: StateSetter<number>;
  setFrameIdx: StateSetter<number>;
  setPresenting: StateSetter<boolean>;
  manualExitPresentRef: { current: boolean };
  focusedBlock: SlideBlock | null;
  isExplainingActive: boolean;
  isThinking: boolean;
  focusPose: CompanionPose;
  stepMode: boolean;
  showPresentNotes: boolean;
  onTogglePresentNotes: () => void;
  onOpenChat: () => void;
  presenceState?: 'open' | 'closed';
}

/**
 * Fullscreen presentation playback overlay (also auto-launched during Slide
 * explanation): scaled 1920×1080 slide, reveal cutoff, exit/navigation, speaker
 * notes and the step-mode narration teleprompter.
 */
export const SlidePresentOverlay: React.FC<SlidePresentOverlayProps> = ({
  presentHostRef,
  frames,
  activeFrame,
  safeFrameIdx,
  deckTitle,
  theme,
  slideTheme,
  presentScale,
  activeRevealSteps,
  presentRevealIdx,
  setPresentRevealIdx,
  setFrameIdx,
  setPresenting,
  manualExitPresentRef,
  focusedBlock,
  isExplainingActive,
  isThinking,
  focusPose,
  stepMode,
  showPresentNotes,
  onTogglePresentNotes,
  onOpenChat,
  presenceState = 'open',
}) => {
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
  const notes = usePanelPresence(showPresentNotes && Boolean(activeFrame.notes));
  const currentPresentCutoff =
    presentRevealIdx === 0 ? 0 : activeRevealSteps[presentRevealIdx - 1] ?? 999;
  const previousFrameRef = useRef(safeFrameIdx);
  const pageDirectionRef = useRef<'next' | 'prev'>('next');
  if (safeFrameIdx !== previousFrameRef.current) {
    pageDirectionRef.current = safeFrameIdx > previousFrameRef.current ? 'next' : 'prev';
    previousFrameRef.current = safeFrameIdx;
  }
  const pageDirection = pageDirectionRef.current;

  return (
    <div
      ref={overlayRef}
      tabIndex={-1}
      onClick={() => {
        if (stepMode) return;
        if (presentRevealIdx < activeRevealSteps.length) {
          setPresentRevealIdx((i) => i + 1);
        } else if (safeFrameIdx < frames.length - 1) {
          setFrameIdx(safeFrameIdx + 1);
          setPresentRevealIdx(0);
        }
      }}
      data-state={presenceState}
      className="jj-present-overlay fixed inset-0 z-40 bg-jj-void/98 flex flex-col items-center gap-2 py-2 select-none"
    >
      {/* Top-right compact Exit Presentation button */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="no-print shrink-0 self-end mr-3 flex items-center gap-2"
      >
        <span className="px-3 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container-lowest)]/10 text-[var(--md-sys-color-on-dark)]/80 text-xs font-mono">
          P{safeFrameIdx + 1} / {frames.length}
        </span>
        <button
          type="button"
          onClick={() => {
            manualExitPresentRef.current = true;
            setPresenting(false);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container-lowest)]/12 hover:bg-[var(--md-sys-color-surface-container-lowest)]/20 text-[var(--md-sys-color-on-dark)] text-xs font-medium border border-[var(--md-sys-color-outline-variant)]/50 transition-colors"
        >
          <X className="w-3.5 h-3.5" />
          <span>{stepMode ? '退出放映 / 编辑 PPT' : '退出演示 (Esc)'}</span>
        </button>
      </div>

      <div ref={presentHostRef} className="flex w-full min-h-0 flex-1 items-center justify-center">
        <div
          data-testid="slide-projected-frame"
          style={{
            width: Math.round(1920 * presentScale),
            height: Math.round(1080 * presentScale),
          }}
          className="relative rounded-2xl shadow-2xl overflow-hidden border border-[var(--md-sys-color-outline-variant)]/40"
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
            className={`${slideTheme === 'dark' ? 'slide-dark-scope' : 'slide-paper-scope'} relative ${pageDirection === 'next' ? 'animate-jj-page-next' : 'animate-jj-page-prev'}`}
          >
            {theme.accentBar && (
              <div
                style={{ background: theme.accentBar }}
                className="absolute top-0 left-0 right-0 h-2.5"
              />
            )}
            {activeFrame.blocks.map((blk) => {
              const hidden =
                activeRevealSteps.length > 0 &&
                blk.revealOrder > 0 &&
                blk.revealOrder > currentPresentCutoff;
              if (hidden) return null;
              const isFocused = focusedBlock?.id === blk.id;
              const revealEffect = blk.revealEffect ?? 'rise';
              const revealClass = activeRevealSteps.length > 0 && blk.revealOrder > 0
                ? revealEffect === 'fade'
                  ? 'animate-jj-reveal-fade'
                  : revealEffect === 'wipe'
                    ? 'animate-jj-reveal-wipe'
                    : revealEffect === 'zoom'
                      ? 'animate-jj-reveal-zoom'
                      : 'animate-jj-reveal-rise'
                : '';
              return (
                <div
                  key={`${safeFrameIdx}:${blk.id}`}
                  style={slideBlockFrameStyle(blk, theme)}
                  className={`absolute rounded-3xl border ${revealClass} ${slideBlockPaddingClass(blk)} ${
                    isFocused && isExplainingActive ? 'ring-4 ring-jj-sky shadow-2xl z-10' : ''
                  }`}
                >
                  {renderSlideBlockBody(blk, theme)}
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
        </div>
      </div>

      {/* Optional Speaker Notes Overlay in Presentation Mode */}
      {notes.mounted && activeFrame.notes && (
        <div {...notes.props} data-panel="bottom"
          onClick={(e) => e.stopPropagation()}
          className="fixed bottom-18 max-h-[45dvh] overflow-y-auto left-1/2 -translate-x-1/2 max-w-2xl w-[90vw] p-3.5 rounded-2xl bg-jj-navy/95 border border-[var(--md-sys-color-outline-variant)]/50 text-[var(--md-sys-color-on-dark)]/90 text-xs leading-relaxed shadow-2xl"
        >
          <div className="text-jj-10-5 text-[var(--md-sys-color-on-dark)]/60 mb-1">演讲者备注</div>
                <div className="whitespace-pre-wrap">
                  <InlineMath text={activeFrame.notes} />
                </div>
        </div>
      )}

      {/* Floating Presentation Controls (shown when browsing manually outside Step mode) */}
      {!stepMode && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="flex shrink-0 w-max max-w-[96%] flex-wrap justify-center items-center gap-2 px-4 py-2 rounded-full bg-jj-navy/90 border border-[var(--md-sys-color-outline-variant)]/50 text-[var(--md-sys-color-on-dark)] text-xs shadow-2xl"
        >
          {activeFrame.notes && (
            <>
              <button
                type="button"
                onClick={onTogglePresentNotes}
                className={`jj-btn-sm inline-flex items-center gap-1 px-2.5 rounded-full ${
                  showPresentNotes ? 'bg-[var(--md-sys-color-surface-container-lowest)]/20 text-[var(--md-sys-color-on-dark)]' : 'hover:bg-[var(--md-sys-color-surface-container-lowest)]/15 text-[var(--md-sys-color-on-dark)]/75'
                }`}
                title="显示/隐藏演讲者备注"
              >
                <StickyNote className="w-3.5 h-3.5" />
                <span>备注</span>
              </button>
              <div className="w-px h-4 bg-[var(--md-sys-color-surface-container-lowest)]/15" />
            </>
          )}
          <button
            type="button"
            onClick={() => {
              if (presentRevealIdx > 0) {
                setPresentRevealIdx((i) => i - 1);
              } else if (safeFrameIdx > 0) {
                const prevFrame = frames[safeFrameIdx - 1];
                setFrameIdx(safeFrameIdx - 1);
                setPresentRevealIdx(getRevealSteps(prevFrame).length);
              }
            }}
            className="jj-btn-sm jj-btn-icon p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-lowest)]/15"
            title="上一页 / 上一步 (←)"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-mono px-2">
            {safeFrameIdx + 1} / {frames.length}
            {activeRevealSteps.length > 0 &&
              ` · 揭晓 ${presentRevealIdx}/${activeRevealSteps.length}`}
          </span>
          <button
            type="button"
            onClick={() => {
              if (presentRevealIdx < activeRevealSteps.length) {
                setPresentRevealIdx((i) => i + 1);
              } else if (safeFrameIdx < frames.length - 1) {
                setFrameIdx(safeFrameIdx + 1);
                setPresentRevealIdx(0);
              }
            }}
            className="jj-btn-sm jj-btn-icon p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-lowest)]/15"
            title="下一页 / 下一步 (→ / Space)"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <div className="hidden sm:block w-px h-4 bg-[var(--md-sys-color-surface-container-lowest)]/15 mx-1" />
          <button
            type="button"
            onClick={() => {
              manualExitPresentRef.current = true;
              setPresenting(false);
            }}
            className="jj-btn-sm hidden sm:inline-flex items-center gap-1 px-2.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-lowest)]/15"
          >
            <X className="w-3.5 h-3.5" />
            <span>退出演示 (Esc)</span>
          </button>
        </div>
      )}
    </div>
  );
};
