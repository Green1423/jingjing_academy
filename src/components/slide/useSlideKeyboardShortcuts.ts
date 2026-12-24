import { useEffect, useLayoutEffect, useRef } from 'react';
import { handleDocumentHistoryShortcut, shouldIgnoreStageShortcut } from '@/utils/stageShortcuts';
import type { SlideFrame } from '@/types/models';

interface SlideKeyboardShortcutOptions {
  home: import('./useSlideHome').SlideHome;
  onSearch: () => void;
  presenting: boolean;
  safeFrameIdx: number;
  frames: SlideFrame[];
  selectedBlockId: string | null;
  setFrameIdx: (idx: number) => void;
  setSelectedBlockId: (id: string | null) => void;
  undoDocument: () => void;
  redoDocument: () => void;
  onStartPresent?: () => void;
  onToggleOverview?: () => void;
  onDuplicateFrame?: () => void;
  onAddFrame?: () => void;
  /** Pause editor shortcuts while a modal (e.g. the chart builder) owns the keyboard. */
  shortcutsSuspended: boolean;
}

/** Handle text shortcuts after the editor, before the window's global sidebar shortcut. */
export function useSlideKeyboardShortcuts({
  presenting, home, onSearch,
  safeFrameIdx,
  frames,
  selectedBlockId,
  setFrameIdx,
  setSelectedBlockId,
  undoDocument,
  redoDocument,
  onStartPresent,
  onToggleOverview,
  onDuplicateFrame,
  onAddFrame,
  shortcutsSuspended,
}: SlideKeyboardShortcutOptions): void {
  const handler = useRef<(e: KeyboardEvent) => void>(() => {});
  useLayoutEffect(() => {
    handler.current = (e: KeyboardEvent) => {
      if (shouldIgnoreStageShortcut(e)) return;
      if (presenting || shortcutsSuspended) return;

      if (e.key === 'Escape' && home.selected && !document.querySelector('.slide-command-menu')) {
        e.preventDefault();
        if (home.hasRange) home.clearTextRange();
        else home.onPick(null);
        return;
      }
      if (handleDocumentHistoryShortcut(e, undoDocument, redoDocument)) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (home.hasRange && ['b','i','u'].includes(lower)) {
          e.preventDefault();
          home.format(lower === 'b' ? 'bold' : lower === 'i' ? 'italic' : 'underline');
          return;
        }
        if (home.hasRange && ['c','v','x'].includes(lower)) return;
        if (lower === 'f' || lower === 'h') {
          e.preventDefault();
          onSearch();
          return;
        }
        if ((lower === 'c' || lower === 'x') && home.selected && !window.getSelection()?.toString()) {
          e.preventDefault();
          home.copy(lower === 'x');
          return;
        }
        if (lower === 'v' && home.canPaste) {
          e.preventDefault();
          home.paste();
          return;
        }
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
        if (!home.hasRange) home.remove();
      } else if (e.key === 'ArrowLeft' && safeFrameIdx > 0) {
        setFrameIdx(safeFrameIdx - 1);
        setSelectedBlockId(null);
      } else if (e.key === 'ArrowRight' && safeFrameIdx < frames.length - 1) {
        setFrameIdx(safeFrameIdx + 1);
        setSelectedBlockId(null);
      }
    };
  });
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => handler.current(e);
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
}
