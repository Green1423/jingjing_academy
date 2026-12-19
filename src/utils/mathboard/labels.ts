/**
 * TeX recognition for editable math-board labels. Labels are persisted verbatim
 * (including `$...$`), while only the renderer receives the KaTeX source.
 */
const MATH_TOKEN = /\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?:\\.|[^$\\\n])+?\$/g;

function escapeTexText(text: string): string {
  return text.replace(/\\/g, '\\textbackslash{}').replace(/([{}%$#&_])/g, '\\$1');
}

/** Return KaTeX input for a label, or null when the label is ordinary text. */
export function katexSourceForLabel(raw: string | undefined | null): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  const matches = [...value.matchAll(MATH_TOKEN)];
  if (matches.length === 0) return null;
  if (matches.length === 1 && matches[0].index === 0 && matches[0][0].length === value.length) {
    const token = matches[0][0];
    if (token.startsWith('$$')) return token.slice(2, -2).trim();
    if (token.startsWith('\\[') || token.startsWith('\\(')) return token.slice(2, -2).trim();
    return token.slice(1, -1).trim();
  }
  // Mixed prose + math: keep the prose as KaTeX text atoms so the whole label
  // can be rendered by one HTML label without losing either part.
  let result = '';
  let cursor = 0;
  for (const match of matches) {
    const start = match.index ?? 0;
    if (start > cursor) result += `\\text{${escapeTexText(value.slice(cursor, start))}}`;
    const token = match[0];
    if (token.startsWith('$$')) result += token.slice(2, -2);
    else if (token.startsWith('\\[') || token.startsWith('\\(')) result += token.slice(2, -2);
    else result += token.slice(1, -1);
    cursor = start + token.length;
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
