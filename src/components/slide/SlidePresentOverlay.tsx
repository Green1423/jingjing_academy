import React from 'react';
import type { RefObject } from 'react';
import { ChevronLeft, ChevronRight, StickyNote, Volume2, X } from 'lucide-react';
import type { CompanionPose, SlideBlock, SlideFrame } from '@/types/models';
import { AskUserCard } from '@/components/AskUserCard';
import { InlineMath, MathMarkdown } from '@/components/MathMarkdown';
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
  focusBubble: string | null;
  hasPendingQuestion: boolean;
  stepMode: boolean;
  showPresentNotes: boolean;
  onTogglePresentNotes: () => void;
  onSpeak: (text: string) => void;
  onOpenChat: () => void;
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
  focusBubble,
  hasPendingQuestion,
  stepMode,
  showPresentNotes,
  onTogglePresentNotes,
  onSpeak,
  onOpenChat,
}) => {
  const currentPresentCutoff =
    presentRevealIdx === 0 ? 0 : activeRevealSteps[presentRevealIdx - 1] ?? 999;

  return (
    <div
      ref={presentHostRef}
      onClick={() => {
        if (stepMode) return;
        if (presentRevealIdx < activeRevealSteps.length) {
          setPresentRevealIdx((i) => i + 1);
        } else if (safeFrameIdx < frames.length - 1) {
          setFrameIdx(safeFrameIdx + 1);
          setPresentRevealIdx(0);
        }
      }}
      className={`fixed inset-0 z-40 bg-jj-void/98 flex flex-col items-center ${
        stepMode ? 'justify-start pt-6' : 'justify-center'
      } select-none`}
    >
      {/* Top-right compact Exit Presentation button */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="no-print fixed top-4 right-5 z-50 flex items-center gap-2"
      >
        <span className="px-3 py-1.5 rounded-full bg-white/10 text-white/80 text-xs font-mono backdrop-blur-md">
          P{safeFrameIdx + 1} / {frames.length}
        </span>
        <button
          type="button"
          onClick={() => {
            manualExitPresentRef.current = true;
            setPresenting(false);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/12 hover:bg-white/20 text-white text-xs font-medium backdrop-blur-md border border-white/15 transition-colors"
        >
          <X className="w-3.5 h-3.5" />
          <span>{stepMode ? '退出放映 / 编辑 PPT' : '退出演示 (Esc)'}</span>
        </button>
      </div>

      <div
        style={{
          width: Math.round(1920 * presentScale),
          height: Math.round(1080 * presentScale),
        }}
        className="relative rounded-2xl shadow-2xl overflow-hidden border border-white/10"
      >
        <div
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
          {activeFrame.blocks.map((blk) => {
            const hidden =
              activeRevealSteps.length > 0 &&
              blk.revealOrder > 0 &&
              blk.revealOrder > currentPresentCutoff;
            if (hidden) return null;
            const isFocused = focusedBlock?.id === blk.id;
            return (
              <div
                key={blk.id}
                style={slideBlockFrameStyle(blk, theme)}
                className={`absolute rounded-3xl border transition-all duration-300 ${slideBlockPaddingClass(blk)} ${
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

      {/* Fixed Lecturer Narration Teleprompter Bar in Presentation Mode (above StepControlBar) */}
      {stepMode && (hasPendingQuestion || focusBubble || isThinking) && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="no-print fixed bottom-24 left-1/2 -translate-x-1/2 z-50 w-[min(780px,92vw)]"
        >
          {hasPendingQuestion ? (
            <AskUserCard variant="inline" />
          ) : (
            <div className="px-4 py-3 rounded-2xl bg-jj-navy/95 backdrop-blur-md border border-white/15 shadow-2xl flex items-start gap-3 text-white">
              <span className="px-2 py-0.5 rounded-full text-jj-10-5 font-medium bg-jj-cobalt/80 text-white shrink-0 mt-0.5">
                {isThinking ? 'Thinking...' : '小鲸鱼讲解'}
              </span>
              <div className="flex-1 min-w-0 max-h-24 overflow-y-auto text-jj-13 leading-relaxed">
                {isThinking ? (
                  <span className="text-white/70">正在组织下一段 PPT 讲解...</span>
                ) : (
                  <MathMarkdown content={focusBubble ?? ''} />
                )}
              </div>
              {focusBubble && !isThinking && (
                <button
                  type="button"
                  onClick={() => onSpeak(focusBubble)}
                  className="p-1.5 rounded-full hover:bg-white/15 text-white/80 hover:text-white shrink-0"
                  title="语音朗读当前讲稿"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Optional Speaker Notes Overlay in Presentation Mode */}
      {showPresentNotes && activeFrame.notes && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed bottom-18 left-1/2 -translate-x-1/2 max-w-2xl w-[90vw] p-3.5 rounded-2xl bg-jj-navy/95 border border-white/15 text-white/90 text-xs leading-relaxed shadow-2xl"
        >
          <div className="text-jj-10-5 text-white/60 mb-1">演讲者备注</div>
                <div className="whitespace-pre-wrap">
                  <InlineMath text={activeFrame.notes} />
                </div>
        </div>
      )}

      {/* Floating Presentation Controls (shown when browsing manually outside Step mode) */}
      {!stepMode && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed bottom-5 left-1/2 -translate-x-1/2 flex items-center gap-2 px-4 py-2 rounded-full bg-jj-navy/90 border border-white/15 text-white text-xs shadow-2xl"
        >
          {activeFrame.notes && (
            <>
              <button
                type="button"
                onClick={onTogglePresentNotes}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full ${
                  showPresentNotes ? 'bg-white/20 text-white' : 'hover:bg-white/15 text-white/75'
                }`}
                title="显示/隐藏演讲者备注"
              >
                <StickyNote className="w-3.5 h-3.5" />
                <span>备注</span>
              </button>
              <div className="w-px h-4 bg-white/15" />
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
            className="p-1.5 rounded-full hover:bg-white/15"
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
            className="p-1.5 rounded-full hover:bg-white/15"
            title="下一页 / 下一步 (→ / Space)"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <div className="w-px h-4 bg-white/15 mx-1" />
          <button
            type="button"
            onClick={() => {
              manualExitPresentRef.current = true;
              setPresenting(false);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full hover:bg-white/15"
          >
            <X className="w-3.5 h-3.5" />
            <span>退出演示 (Esc)</span>
          </button>
        </div>
      )}
    </div>
  );
};
