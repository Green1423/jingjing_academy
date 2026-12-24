import type { SlideTextRange, SlideTextRun } from '@/types/models';
import { slideColors, slideTypeStyle } from './slideBlockStyle';
import type { SlideThemeSpec } from './slidePresets';

interface Piece { node: Text; start: number; end: number }

/** Only real rendered text participates. Skip KaTeX's duplicate HTML/MathML and link URLs. */
function pieces(line: HTMLElement, source: string) {
  const result: Piece[] = [];
  let cursor = Number(line.dataset.slideStart);
  if (cursor < 0) return result;
  cursor += Number(line.closest<HTMLElement>('[data-slide-base]')?.dataset.slideBase ?? 0);
  const newline = source.indexOf('\n', cursor);
  const limit = newline < 0 ? source.length : newline;
  const visit = (node: Node) => {
    const tex = node instanceof HTMLElement ? node.dataset.jjTex : null;
    if (tex || node instanceof Text) {
      const value = tex || node.textContent;
      if (!value) return;
      const start = source.indexOf(value, cursor);
      if (start < 0 || start + value.length > limit) return;
      cursor = start + value.length;
      if (node instanceof Text) result.push({ node, start, end: cursor });
      return;
    }
    const type = node instanceof HTMLElement && node.dataset.mdType;
    if (type) {
      const at = source.indexOf(type, cursor);
      if (at >= 0 && at < limit) cursor = at + type.length;
    }
    const palette = node instanceof HTMLElement && node.className.match(/^slide-(ink|highlight)-(amber|cobalt|emerald|rose)$/);
    if (palette) {
      const start = source.indexOf('[' + palette[1] + '=' + palette[2] + ']', cursor);
      if (start >= 0 && start < limit) cursor = start + palette[1].length + palette[2].length + 3;
    }
    node.childNodes.forEach(visit);
    if (type) cursor += 7;
    if (palette) cursor += palette[1].length + 3;
    if (node instanceof HTMLAnchorElement) {
      const end = source.indexOf(')', cursor);
      if (end >= 0 && end < limit) cursor = end + 1;
    }
  };
  visit(line);
  return result;
}

export function sourceRange(root: HTMLElement, source: string, selection: Selection): SlideTextRange | null {
  if (selection.isCollapsed || !selection.rangeCount || !root.contains(selection.anchorNode)) return null;
  const range = selection.getRangeAt(0);
  let start = Infinity, end = 0;
  for (const line of root.querySelectorAll<HTMLElement>('.slide-run')) {
    if (!range.intersectsNode(line)) continue;
    for (const piece of pieces(line, source)) {
      const { node } = piece;
      if (!range.intersectsNode(node)) continue;
      const a = piece.start + (node === range.startContainer ? range.startOffset : 0);
      const b = node === range.endContainer ? piece.start + range.endOffset : piece.end;
      if (b > a) { start = Math.min(start, a); end = Math.max(end, b); }
    }
  }
  return start < end ? { start, end } : null;
}

export function restoreTextSelection(root: HTMLElement, source: string, span: SlideTextRange) {
  const range = document.createRange();
  let started = false;
  for (const line of root.querySelectorAll<HTMLElement>('.slide-run')) {
    for (const { node, start, end } of pieces(line, source)) {
      if (end <= span.start || start >= span.end) continue;
      if (!started) range.setStart(node, Math.max(0, span.start - start));
      started = true;
      range.setEnd(node, Math.min(span.end, end) - start);
    }
  }
  if (started) {
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }
}

/** Decorate only the leaves of the existing Markdown tree. Never replace a link, formula or hydrated diagram. */
export function decorateSlideText(root: HTMLElement, source: string, runs: SlideTextRun[], theme: SlideThemeSpec) {
  const cleanup: (() => void)[] = [];
  for (const line of root.querySelectorAll<HTMLElement>('.slide-run')) {
    const parts = pieces(line, source);
    if (!parts.length) continue;
    const paragraph = runs.find(r => (r.align || r.indent !== undefined) && r.start <= parts[0].start && r.end > parts[0].start);
    const parent = line.parentElement;
    if (paragraph && parent) {
      const style = slideTypeStyle(paragraph, theme);
      parent.style.textAlign = style.textAlign ?? '';
      parent.style.textAlignLast = style.textAlignLast ?? '';
      parent.style.paddingInlineStart = String(style.paddingInlineStart);
      cleanup.push(() => { parent.style.textAlign = parent.style.textAlignLast = parent.style.paddingInlineStart = ''; });
    }
    for (const { node, start, end } of parts) {
      const hits = runs.filter(r => r.end > start && r.start < end);
      if (!hits.length) continue;
      const wrapper = document.createElement('span');
      let cursor = start;
      for (const run of hits) {
        const from = Math.max(cursor, run.start), to = Math.min(run.end, end);
        if (from >= to) continue;
        if (from > cursor) wrapper.append(source.slice(cursor, from));
        const span = document.createElement('span');
        span.dataset.slideFormat = '';
        const style = slideTypeStyle(run, theme);
        Object.assign(span.style, {
          fontFamily: style.fontFamily ?? '', fontStyle: run.italic === false ? 'normal' : style.fontStyle,
          fontWeight: run.bold === false ? '400' : style.fontWeight,
          textShadow: run.shadow === false ? 'none' : style.textShadow, textDecoration: style.textDecoration,
          color: style.color, backgroundColor: run.highlight ? slideColors({ tone: run.highlight }, theme).bg : undefined,
          fontSize: run.size ? 'calc(1em * ' + Math.max(8, Math.min(run.size, 200)) + ' / var(--slide-base))' : undefined,
        });
        span.textContent = source.slice(from, to);
        wrapper.append(span);
        cursor = to;
      }
      if (cursor < end) wrapper.append(source.slice(cursor, end));
      node.replaceWith(wrapper);
      cleanup.push(() => wrapper.replaceWith(node));
    }
  }
  return () => cleanup.forEach(undo => undo());
}
