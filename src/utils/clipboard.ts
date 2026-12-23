/**
 * Copy plain text using the async Clipboard API when available, with a
 * hidden-textarea `execCommand('copy')` fallback for WebViews that deny the
 * async permission. Returns false (never throws) so menus can report failure.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the DOM selection path.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    area.style.top = '0';
    area.style.opacity = '0';
    const selection = document.getSelection();
    const previous = selection?.rangeCount ? selection.getRangeAt(0) : null;
    const focused = document.activeElement;
    document.body.appendChild(area);
    try {
      area.select();
      area.setSelectionRange(0, text.length);
      return document.execCommand('copy');
    } finally {
      area.remove();
      if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
      if (previous) {
        selection?.removeAllRanges();
        selection?.addRange(previous);
      }
    }
  } catch {
    return false;
  }
}
