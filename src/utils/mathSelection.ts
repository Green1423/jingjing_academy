// KaTeX emits both MathML and visual glyphs. Serialize a selected formula
// once, using its original delimiters, spelling and spaces.
export function selectedMathSource(selection: Selection | null, clipboard?: DataTransfer): string | null {
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return null;
  const range = selection.getRangeAt(0).cloneRange();
  const owner = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest('[data-jj-tex]');
  const first = owner(range.startContainer);
  const last = owner(range.endContainer);
  if (first) range.setStartBefore(first);
  if (last) range.setEndAfter(last);
  const root = range.commonAncestorContainer;
  if (!(root instanceof Element) || !root.querySelector('[data-jj-tex]')) return null;
  const fragment = range.cloneContents();
  const formulas = fragment.querySelectorAll('[data-jj-tex]');
  if (!formulas.length) return null;
  if (clipboard) {
    // Keep rich paste available to editors that accept HTML.
    const html = document.createElement('div');
    html.append(fragment.cloneNode(true));
    clipboard.setData('text/html', html.innerHTML);
  }
  for (const el of formulas) el.replaceWith(el.getAttribute('data-jj-tex') ?? '');
  for (const el of fragment.querySelectorAll('br, p, li, h1, h2, h3, h4, h5, h6, tr, pre, .md-math-block')) {
    el.after('\n');
  }
  return fragment.textContent?.replace(/\n$/, '') ?? null;
}
