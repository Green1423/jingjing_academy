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
    document.body.appendChild(area);
    const previous = document.getSelection()?.rangeCount
      ? document.getSelection()!.getRangeAt(0)
      : null;
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    area.remove();
    if (previous) {
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(previous);
    }
    return ok;
  } catch {
    return false;
  }
}
