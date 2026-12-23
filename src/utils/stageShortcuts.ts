/** Shared with workspace shortcuts, which have their own exceptions for settings and help. */
export const OPEN_DIALOG_SELECTOR =
  'dialog[open], [role="dialog"][aria-modal="true"], [role="dialog"][data-state="open"], [role="alertdialog"]';

export function isEditableElement(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' ||
    el.isContentEditable === true ||
    !!el.closest?.('dialog, [role="dialog"], [role="alertdialog"], [role="menu"], [role="menuitem"], [role="listbox"], [role="textbox"]');
}

/** Covers paste too. A modal or mobile drawer may own input even with focus still on body. */
export function shouldIgnoreStageInput(e: Event): boolean {
  if (e.defaultPrevented || isEditableElement(e.target)) return true;
  return typeof document !== 'undefined' && !!document.querySelector(OPEN_DIALOG_SELECTOR + ', main[inert]');
}

export function shouldIgnoreStageShortcut(e: KeyboardEvent): boolean {
  if (e.isComposing || e.keyCode === 229 || shouldIgnoreStageInput(e)) return true;
  // Keep M/F and history available after a toolbar click. Native activation and tabbing take priority.
  if (e.key !== 'Tab' && e.key !== 'Enter' && e.key !== ' ') return false;
  return !!(e.target as Element | null)?.closest?.('button, a, [role="button"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"]');
}

/** Call after the stage input guard, outside presentation mode. */
export function handleDocumentHistoryShortcut(e: KeyboardEvent, undo: () => void, redo: () => void): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
  const key = e.key.toLowerCase();
  if (key !== 'z' && key !== 'y') return false;
  e.preventDefault();
  if (key === 'y' || e.shiftKey) redo();
  else undo();
  return true;
}
