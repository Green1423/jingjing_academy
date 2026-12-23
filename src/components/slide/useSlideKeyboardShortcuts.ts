import { useEffect } from 'react';
import { handleDocumentHistoryShortcut, shouldIgnoreStageShortcut } from '@/utils/stageShortcuts';
import type { SlideFrame } from '@/types/models';
import { getRevealSteps } from './slidePresets';
import type { StateSetter, UpdateActiveFrameBlocks } from './slideEditorTypes';

interface SlideKeyboardShortcutOptions {
  presenting: boolean;
  presentRevealIdx: number;
  activeRevealSteps: number[];
  safeFrameIdx: number;
  frames: SlideFrame[];
  selectedBlockId: string | null;
  setPresenting: StateSetter<boolean>;
  setPresentRevealIdx: StateSetter<number>;
  setFrameIdx: (idx: number) => void;
  setSelectedBlockId: (id: string | null) => void;
  undoDocument: () => void;
  redoDocument: () => void;
  updateActiveFrameBlocks: UpdateActiveFrameBlocks;
  onStartPresent?: () => void;
  onToggleOverview?: () => void;
  onDuplicateFrame?: () => void;
  onAddFrame?: () => void;
  /** Pause editor shortcuts while a modal (e.g. the chart builder) owns the keyboard. */
  shortcutsSuspended: boolean;
}

/**
 * Global keyboard shortcuts: presentation controls + editor navigation/deletion.
 *
 * The dependency list intentionally mirrors the pre-split effect (setters and
 * callbacks are omitted there), so re-registration timing stays unchanged.
 */
export function useSlideKeyboardShortcuts({
  presenting,
  presentRevealIdx,
  activeRevealSteps,
  safeFrameIdx,
  frames,
  selectedBlockId,
  setPresenting,
  setPresentRevealIdx,
  setFrameIdx,
  setSelectedBlockId,
  undoDocument,
  redoDocument,
  updateActiveFrameBlocks,
  onStartPresent,
  onToggleOverview,
  onDuplicateFrame,
  onAddFrame,
  shortcutsSuspended,
}: SlideKeyboardShortcutOptions): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (shouldIgnoreStageShortcut(e)) return;
      if (!presenting && shortcutsSuspended) return;

      if (presenting) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setPresenting(false);
          return;
        }
        if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter' || e.key === 'PageDown') {
          e.preventDefault();
          if (presentRevealIdx < activeRevealSteps.length) {
            setPresentRevealIdx((i) => i + 1);
          } else if (safeFrameIdx < frames.length - 1) {
            setFrameIdx(safeFrameIdx + 1);
            setPresentRevealIdx(0);
          }
          return;
        }
        if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
          e.preventDefault();
          if (presentRevealIdx > 0) {
            setPresentRevealIdx((i) => i - 1);
          } else if (safeFrameIdx > 0) {
            const prevFrame = frames[safeFrameIdx - 1];
            setFrameIdx(safeFrameIdx - 1);
            setPresentRevealIdx(getRevealSteps(prevFrame).length);
          }
          return;
        }
        return;
      }

      if (handleDocumentHistoryShortcut(e, undoDocument, redoDocument)) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'd' && onDuplicateFrame) {
          e.preventDefault();
          onDuplicateFrame();
          return;
        }
        if (lower === 'm' && onAddFrame) {
          e.preventDefault();
          onAddFrame();
          return;
        }
      }
      if (e.key === 'F5' && onStartPresent) {
        e.preventDefault();
        onStartPresent();
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'g' && onToggleOverview) {
        e.preventDefault();
        onToggleOverview();
        return;
      }
      if (e.key === 'Home' && safeFrameIdx > 0) {
        e.preventDefault();
        setFrameIdx(0);
        setSelectedBlockId(null);
        return;
      }
      if (e.key === 'End' && safeFrameIdx < frames.length - 1) {
        e.preventDefault();
        setFrameIdx(frames.length - 1);
        setSelectedBlockId(null);
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedBlockId) {
        e.preventDefault();
        updateActiveFrameBlocks((bs) => bs.filter((b) => b.id !== selectedBlockId));
        setSelectedBlockId(null);
      } else if (e.key === 'ArrowLeft' && safeFrameIdx > 0) {
        setFrameIdx(safeFrameIdx - 1);
        setSelectedBlockId(null);
      } else if (e.key === 'ArrowRight' && safeFrameIdx < frames.length - 1) {
        setFrameIdx(safeFrameIdx + 1);
        setSelectedBlockId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    presenting,
    presentRevealIdx,
    activeRevealSteps.length,
    safeFrameIdx,
    frames,
    selectedBlockId,
    shortcutsSuspended,
  ]);
}
