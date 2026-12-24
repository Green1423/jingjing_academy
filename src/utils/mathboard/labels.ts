import { mathTextSpans } from '../mathText.ts';

/**
 * TeX recognition for editable math-board labels. Labels are persisted verbatim
 * (including `$...$`), while only the renderer receives the KaTeX source.
 */
function escapeTexText(text: string): string {
  return text.replace(/\\/g, '\\textbackslash{}').replace(/([{}%$#&_])/g, '\\$1');
}

/** Return KaTeX input for a label, or null when the label is ordinary text. */
export function katexSourceForLabel(raw: string | undefined | null): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  const matches = mathTextSpans(value);
  if (!matches.length) return null;
  // JSXGraph takes one TeX string. Keep surrounding prose as text atoms.
  let result = '';
  let cursor = 0;
  for (const { start, end, tex } of matches) {
    if (start > cursor) result += `\\text{${escapeTexText(value.slice(cursor, start))}}`;
    result += tex.trim();
    cursor = end;
  }
  if (cursor < value.length) result += `\\text{${escapeTexText(value.slice(cursor))}}`;
  return result;
}

export const MATHBOARD_KATEX_MACROS: Record<string, string> = {
  '\\R': '\\mathbb{R}',
  '\\N': '\\mathbb{N}',
  '\\Z': '\\mathbb{Z}',
  '\\Q': '\\mathbb{Q}',
  '\\C': '\\mathbb{C}',
};

/** Attributes consumed by JSXGraph Text/Label for TeX-aware labels. */
export function katexLabelAttributes(raw: string | undefined | null): Record<string, unknown> {
  if (katexSourceForLabel(raw) === null) return {};
  return {
    display: 'html',
    useKatex: true,
    parse: false,
    katexMacros: MATHBOARD_KATEX_MACROS,
  };
}

/** The JSXGraph element name should be TeX source (without delimiters). */
export function renderedLabelName(raw: string | undefined | null): string {
  const source = katexSourceForLabel(raw);
  return source ?? raw ?? '';
}
