import { parseNoteMathAt } from './noteMath.ts';

export interface MathTextSpan {
  start: number;
  end: number;
  tex: string;
  display: boolean;
}

// Also used by the lazy shell. Ordinary titles need neither KaTeX nor Markdown.
const FUNCTIONS = 'sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|sinh|cosh|tanh|log|ln|exp|lim|max|min|det|gcd';
const FUNCTION = new RegExp('^(?:' + FUNCTIONS + ')$');
const MATH_HINT = new RegExp('[$\\\\^_=]|\\b(?:' + FUNCTIONS + ')(?=[ \\t(])');
export function mayContainMath(text: string): boolean {
  return MATH_HINT.test(text);
}

// Parse runs of math atoms, not entire sentences. Require a strong signal:
// a script, relation, TeX command or a function with an argument. Words,
// punctuation, file paths and private Markdown placeholders terminate a run.
function bareSpans(text: string, offset: number, spans: MathTextSpan[]) {
  if (!mayContainMath(text)) return;
  const tokens = /\\(?:text|operatorname|mathrm)\{[^{}\n]*\}|\\[a-zA-Z]+|\\[,;! ]|[a-zA-Z]+|\d+(?:\.\d+)?|[ \t]+|[\s\S]/g;
  let start = -1;
  let end = 0;
  let depth = 0;
  let braces = 0;
  let signal = false;
  let pending = false;
  let expr = '';
  let previous = '';
  const flush = () => {
    if (signal && start >= 0 && depth === 0 && !pending) {
      spans.push({ start: offset + start, end: offset + end, tex: expr.trimEnd(), display: false });
    }
    start = -1;
    depth = 0;
    braces = 0;
    signal = false;
    pending = false;
    expr = '';
    previous = '';
  };
  for (const match of text.matchAll(tokens)) {
    const at = match.index;
    const token = match[0];
    if (/^[ \t]/.test(token)) {
      if (start >= 0) expr += token;
      continue;
    }
    const fn = FUNCTION.test(token);
    const command = token.length > 1 && token.startsWith('\\');
    const word = /^[a-zA-Z]+$/.test(token);
    const open = /^[({[]$/.test(token);
    const close = /^[)}\]]$/.test(token);
    const op = /^[+=/^_−×÷±-]$/.test(token);
    const prose = word && !fn && token.length > 1 && !/^(?:ix|iy|it|iz|mc|dx|dy|dt|pi)$/.test(token);
    const atom = op || open || word || command || /^[0-9α-ωΑ-Ω]/.test(token)
      || (depth > 0 && (close || /^[,<>|]$/.test(token)));
    if (/^[\r\n]/.test(token) || (!braces && (prose || !atom))) {
      flush();
      continue;
    }
    // Do not pull the step number into "Step 2 x^2 = y".
    if (!depth && !signal && at > end && /^\d/.test(previous) && word && !fn && token !== 'dx') flush();
    if (start < 0 && op) continue;
    if (start < 0) start = at;
    if (open) depth++;
    if (close) depth--;
    if (token === '{') braces++;
    if (token === '}') braces--;
    if (command || token === '^' || token === '_' || token === '=' || FUNCTION.test(previous)) signal = true;
    pending = op || fn;
    expr += fn || token === 'pi' ? '\\' + token : token;
    end = at + token.length;
    previous = token;
  }
  flush();
}

/** Source offsets always refer to the unmodified text. Markdown-it already
 * handles delimiters and code before calling us for its plain text tokens. */
export function mathTextSpans(text: string, bareOnly = false): MathTextSpan[] {
  const spans: MathTextSpan[] = [];
  if (!mayContainMath(text)) return spans;
  const boundary = /(?:https?:\/\/|www\.|[a-zA-Z]:[\\/]|(?:\.\.?|^)\/)[^\s，。；！？、<>]+|\b\w+\.[a-zA-Z]{2,}\b|(?<![\\\w])[a-zA-Z]\w*_\w+|\\\$|\\[([]|\$|\x60+[^\x60\n]*\x60+|\\begin\{([pbvBV]?matrix|cases|aligned|gathered|array)\}/g;
  let cursor = 0;
  for (let match; (match = boundary.exec(text));) {
    const start = match.index;
    const token = match[0];
    // Keep x_i, x_1 and a_n as math. Preserve user_id and other identifiers.
    if (/^[a-zA-Z]_[a-zA-Z0-9]$/.test(token) || FUNCTION.test(token.split('_', 1)[0])) continue;
    bareSpans(text.slice(cursor, start), cursor, spans);
    if (match[1]) {
      const closer = '\\end{' + match[1] + '}';
      const end = text.indexOf(closer, boundary.lastIndex);
      if (end >= 0) {
        boundary.lastIndex = end + closer.length;
        spans.push({ start, end: boundary.lastIndex, tex: text.slice(start, boundary.lastIndex), display: false });
      }
    } else if (!bareOnly && (token === '$' || token === '\\(' || token === '\\[')) {
      const math = parseNoteMathAt(text, start);
      if (math) {
        spans.push({ start, end: math.end, tex: math.content, display: math.display });
        boundary.lastIndex = math.end;
      }
    }
    cursor = boundary.lastIndex;
  }
  bareSpans(text.slice(cursor), cursor, spans);
  return spans;
}
