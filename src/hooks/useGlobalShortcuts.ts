import { useEffect } from 'react';
import { getViewportProfile } from './useViewportProfile';
import { useAcademyStore } from '@/store/useAcademyStore';
import { isEditableElement, OPEN_DIALOG_SELECTOR } from '@/utils/stageShortcuts';

export const OPEN_SHORTCUTS_EVENT = 'jj:open-shortcuts-modal';

export function dispatchOpenShortcutsModal(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(OPEN_SHORTCUTS_EVENT));
}

/**
 * Workspace-level keyboard shortcuts that complement per-stage hooks without
 * colliding with text editors or IME composition.
 */
export function useGlobalShortcuts(onToggleShortcuts: () => void): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (e.defaultPrevented || e.repeat || (!mod && !e.altKey && key !== '?')) return;
      const editable = isEditableElement(e.target);
      const dialog = document.querySelector(OPEN_DIALOG_SELECTOR);
      if (dialog?.hasAttribute('data-shortcuts')) {
        if (!e.altKey && ((!mod && key === '?') || (mod && e.shiftKey && (key === '/' || key === '?')))) {
          e.preventDefault();
          onToggleShortcuts();
        }
        return;
      }
      // Never navigate the workspace underneath a modal, including a live camera.
      if (dialog && !(mod && key === ',' && useAcademyStore.getState().settingsOpen)) return;

      // Ctrl+Shift+/ (or Ctrl+?) opens the cheat sheet even inside editors.
      if (mod && e.shiftKey && (key === '/' || key === '?')) {
        e.preventDefault();
        onToggleShortcuts();
        return;
      }

      // Ctrl+, toggles Settings (standard desktop app shortcut).
      if (mod && !e.shiftKey && !e.altKey && e.key === ',') {
        e.preventDefault();
        const st = useAcademyStore.getState();
        st.setSettingsOpen(!st.settingsOpen);
        return;
      }

      // Alt+1 / Alt+2 / Alt+3 navigate Hub / ExamBank / WrongBook.
      if (e.altKey && !mod && !e.shiftKey) {
        const st = useAcademyStore.getState();
        if (key === '1') {
          e.preventDefault();
          st.openNotebookHub();
          return;
        }
        if (key === '2') {
          e.preventDefault();
          st.openExamBank();
          return;
        }
        if (key === '3') {
          e.preventDefault();
          st.openWrongBook();
          return;
        }
      }

      // Ctrl+Shift+N opens the Create Resource dialog.
      if (mod && e.shiftKey && !e.altKey && key === 'n') {
        e.preventDefault();
        const st = useAcademyStore.getState();
        st.openCreateModal('menu', st.viewMode === 'session' ? 'session' : 'notebook');
        return;
      }

      // Ctrl+J / Ctrl+\ toggles the session chat drawer.
      if (mod && !e.shiftKey && !e.altKey && (key === 'j' || e.key === '\\')) {
        const st = useAcademyStore.getState();
        if (st.viewMode === 'session') {
          e.preventDefault();
          if (getViewportProfile().isNarrow) {
            st.setMobileSessionPane(st.mobileSessionPane === 'chat' ? 'stage' : 'chat');
          } else {
            st.setChatDrawerOpen(!st.chatDrawerOpen);
          }
          return;
        }
      }

      if (editable) return;

      // '?' outside inputs opens the shortcuts cheat sheet.
      if (!mod && !e.altKey && e.key === '?') {
        e.preventDefault();
        onToggleShortcuts();
        return;
      }

      // Ctrl+B outside text inputs toggles the left navigation sidebar
      // (inside NoteEditorView Ctrl+B belongs to Markdown Bold).
      if (mod && !e.shiftKey && !e.altKey && key === 'b') {
        e.preventDefault();
        const st = useAcademyStore.getState();
        st.setSidebarOpen(!st.sidebarOpen);
      }
    };

    const onOpenEvent = () => onToggleShortcuts();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener(OPEN_SHORTCUTS_EVENT, onOpenEvent);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener(OPEN_SHORTCUTS_EVENT, onOpenEvent);
    };
  }, [onToggleShortcuts]);
}
