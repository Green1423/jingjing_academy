import { useEffect, useRef } from 'react';
import type { SlideFrame } from '@/types/models';
import type { StateSetter } from './slideEditorTypes';

interface SlidePlaybackSyncOptions {
  frames: SlideFrame[];
  frameIdx: number;
  safeFrameIdx: number;
  setFrameIdx: StateSetter<number>;
  focusTargetCardId: string | null;
  lecturePageId?: string | null;
  focusBubble: string | null;
  stepMode: boolean;
  isRunning: boolean;
  setPresenting: StateSetter<boolean>;
  manualExitPresentRef: { current: boolean };
  /** 整套页面、讲稿和对应 Step 均已就绪，或正在查看已发布页面的追问。 */
  slideReady: boolean;
}

/**
 * Keeps the slide editor in sync with AI explanation playback:
 * clamps the active frame index, follows `focusTargetCardId`, auto-enters
 * presentation mode during `stepMode`, once the deck is ready.
 *
 * Dependency lists intentionally mirror the pre-split implementation: state setters and
 * stable refs are omitted there, and the effects must re-run on the same inputs as before.
 */
export function useSlidePlaybackSync({
  frames,
  frameIdx,
  safeFrameIdx,
  setFrameIdx,
  focusTargetCardId,
  lecturePageId,
  focusBubble,
  stepMode,
  isRunning,
  setPresenting,
  manualExitPresentRef,
  slideReady,
}: SlidePlaybackSyncOptions): void {
  useEffect(() => {
    if (safeFrameIdx !== frameIdx) {
      setFrameIdx(safeFrameIdx);
    }
  }, [safeFrameIdx, frameIdx]);

  // Auto-follow AI's `focusTargetCardId` ONLY when focusTargetCardId actually changes (never override manual slide clicks!)
  const lastFollowedFocusRef = useRef<string | null>(null);
  useEffect(() => {
    const target = (!isRunning && lecturePageId) || focusTargetCardId;
    if (!target) {
      lastFollowedFocusRef.current = null;
      return;
    }
    if (!stepMode && !isRunning) {
      lastFollowedFocusRef.current = null;
      return;
    }
    if (lastFollowedFocusRef.current === target) return;
    const matchIdx = frames.findIndex(
      (f) => f.id === target || (!lecturePageId || isRunning) && f.blocks.some((b) => b.id === target),
    );
    if (matchIdx >= 0) {
      lastFollowedFocusRef.current = target;
      setFrameIdx(matchIdx);
    }
  }, [focusTargetCardId, lecturePageId, frames, stepMode, isRunning]);

  // Leave playback when the lecture ends. Keep manual presentations independent.
  const wasInLecture = useRef(false);
  useEffect(() => {
    if (stepMode) {
      if (slideReady && !manualExitPresentRef.current) {
        setPresenting(true);
      }
    } else {
      if (wasInLecture.current) setPresenting(false);
      manualExitPresentRef.current = false;
    }
    wasInLecture.current = stepMode;
  }, [stepMode, slideReady, focusTargetCardId, focusBubble]);
}
