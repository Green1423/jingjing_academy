import { useEffect, useRef } from 'react';
import type { SlideFrame } from '@/types/models';
import { getRevealSteps } from './slidePresets';
import type { StateSetter } from './slideEditorTypes';

interface SlidePlaybackSyncOptions {
  frames: SlideFrame[];
  frameIdx: number;
  safeFrameIdx: number;
  setFrameIdx: StateSetter<number>;
  focusTargetCardId: string | null;
  focusBubble: string | null;
  stepMode: boolean;
  isRunning: boolean;
  presenting: boolean;
  activeFrame: SlideFrame | undefined;
  setPresenting: StateSetter<boolean>;
  setPresentRevealIdx: StateSetter<number>;
  manualExitPresentRef: { current: boolean };
  /** Slide 备课完成（整套 Slide 为真实页面 + 每页讲稿均已写好）后才自动进入放映模式。 */
  slideReady: boolean;
}

/**
 * Keeps the slide editor in sync with AI explanation playback:
 * clamps the active frame index, follows `focusTargetCardId`, auto-enters
 * presentation mode during `stepMode`, and mirrors the focused block's reveal step.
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
  focusBubble,
  stepMode,
  isRunning,
  presenting,
  activeFrame,
  setPresenting,
  setPresentRevealIdx,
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
    if (!focusTargetCardId) {
      lastFollowedFocusRef.current = null;
      return;
    }
    if (lastFollowedFocusRef.current === focusTargetCardId) return;
    if (!stepMode && !isRunning) return;
    const matchIdx = frames.findIndex(
      (f) => f.id === focusTargetCardId || f.blocks.some((b) => b.id === focusTargetCardId),
    );
    if (matchIdx >= 0) {
      lastFollowedFocusRef.current = focusTargetCardId;
      setFrameIdx(matchIdx);
    }
  }, [focusTargetCardId, frames, stepMode, isRunning]);

  // Automatically enter Presentation Playback only once the deck + every page's notes are ready.
  // During the 备课 preflight (placeholder pages / missing notes) keep the editor usable for fixes.
  useEffect(() => {
    if (stepMode) {
      if (slideReady && !manualExitPresentRef.current) {
        setPresenting(true);
      }
    } else {
      manualExitPresentRef.current = false;
    }
  }, [stepMode, slideReady, focusTargetCardId, focusBubble]);

  // Keep revealed steps synced with the focused block during presentation explanation
  useEffect(() => {
    if (!presenting || !stepMode || !activeFrame) return;
    const steps = getRevealSteps(activeFrame);
    if (steps.length === 0) {
      setPresentRevealIdx(0);
      return;
    }
    const fblk = activeFrame.blocks.find((b) => b.id === focusTargetCardId);
    if (fblk && fblk.revealOrder > 0) {
      const idx = steps.indexOf(fblk.revealOrder);
      if (idx >= 0) {
        setPresentRevealIdx(idx + 1);
        return;
      }
    }
    setPresentRevealIdx(steps.length);
  }, [presenting, stepMode, activeFrame, focusTargetCardId]);
}
