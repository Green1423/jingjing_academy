import { useEffect } from 'react';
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
  shortcutsSuspended,
}: SlideKeyboardShortcutOptions): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!presenting && shortcutsSuspended) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isTyping =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean((e.target as HTMLElement | null)?.isContentEditable);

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

      if (isTyping) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undoDocument();
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        e.preventDefault();
        redoDocument();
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
