import type { RuntimeConfig } from '@/types/models';

/** Maximum derived read scripts kept in memory. They are disposable, never persisted. */
export const TTS_READ_SCRIPT_CACHE_LIMIT = 64;
/** The same page boundary is used for the visible read-script and its audio. */
export const NARRATION_TTS_SEGMENT_MAX_CHARS = 96;

/**
 * Small in-memory LRU for successful read-script rewrites. Replaying the same
 * displayed narration with the same converter configuration reuses its script
 * instead of starting another model call. Nothing here is part of model context
 * or written to the vault; a reload/new config naturally drops old entries.
 */
export class BoundedReadScriptCache {
  private entries = new Map<string, string>();
  readonly limit: number;

  constructor(limit = TTS_READ_SCRIPT_CACHE_LIMIT) {
    this.limit = limit;
  }

  get(key: string): string | undefined {
    const value = this.entries.get(key);
    if (value === undefined) return undefined;
    this.entries.delete(key);
    this.entries.set(key, value);
    return value;
  }

  set(key: string, value: string): void {
    if (!value.trim() || this.limit <= 0) return;
    this.entries.delete(key);
    this.entries.set(key, value);
    while (this.entries.size > this.limit) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

export type TtsScriptModelConfig = Pick<
  RuntimeConfig,
  'ttsScriptProvider' | 'ttsScriptModel' | 'ttsScriptReasoningEffort'
>;

export function ttsScriptCacheKey(text: string, cfg: TtsScriptModelConfig): string {
  return [
    cfg.ttsScriptProvider,
    cfg.ttsScriptModel,
    cfg.ttsScriptReasoningEffort,
    text,
  ].join('\u0001');
}

/** Successful converter responses are plain read-script text; never strip powers to "公式". */
export function normalizeConvertedReadScript(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

const INLINE_FENCE_OPEN = /^((?: {0,3}> ?)*)( {0,3})(`{3,}|~{3,})(.*)$/;

function isClosingFenceLine(line: string, marker: string, length: number): boolean {
  let end = line.length;
  while (end > 0 && (line[end - 1] === ' ' || line[end - 1] === '\t')) end -= 1;
  let leading = 0;
  while (leading < line.length && line[leading] === ' ') leading += 1;
  if (leading > 3 || end - leading < length) return false;
  for (let at = leading; at < end; at += 1) {
    if (line[at] !== marker) return false;
  }
  return true;
}

/** Blockquote affinity: leaving a quote closes a fence opened inside it. */
function quoteDepthOf(line: string): number {
  const match = line.match(/^(?: {0,3}> ?)+/);
  return match ? (match[0].match(/>/g)?.length ?? 0) : 0;
}

const TEX_MATH_ENVIRONMENTS = [
  'equation', 'equation*', 'align', 'align*', 'alignat', 'alignat*',
  'gather', 'gather*', 'multline', 'multline*', 'eqnarray', 'eqnarray*',
  'math', 'displaymath', 'split',
] as const;

function containsMathEnvironment(masked: string): boolean {
  for (const environment of TEX_MATH_ENVIRONMENTS) {
    const open = `\\begin{${environment}}`;
    const close = `\\end{${environment}}`;
    let cursor = 0;
    while (cursor < masked.length) {
      const start = masked.indexOf(open, cursor);
      if (start < 0) break;
      const bodyStart = start + open.length;
      const end = masked.indexOf(close, bodyStart);
      if (end < 0) break;
      if (/\S/.test(masked.slice(bodyStart, end))) return true;
      cursor = end + close.length;
    }
  }
  return false;
}

/** Mask fenced blocks and inline code spans while preserving line layout. */
function maskMarkdownCodeForMath(text: string): string {
  let fence: { char: string; length: number; quoteDepth: number } | null = null;
  const masked: string[] = [];
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const unquoted = line.replace(/^(?: {0,3}> ?)+/, '');
    if (fence) {
      const depth = quoteDepthOf(line);
      if (depth < fence.quoteDepth) {
        // A blockquote container cannot continue a fence after its `>` ends.
        fence = null;
      } else {
        if (depth === fence.quoteDepth && isClosingFenceLine(unquoted, fence.char, fence.length)) {
          fence = null;
        }
        masked.push(' '.repeat(line.length));
        continue;
      }
    }
    const open = line.match(INLINE_FENCE_OPEN);
    if (open && !(open[3][0] === '`' && open[4].includes('`'))) {
      fence = { char: open[3][0], length: open[3].length, quoteDepth: quoteDepthOf(line) };
      masked.push(' '.repeat(line.length));
      continue;
    }
    // CommonMark code spans: the closing backtick run must have the same
    // length as the opener. Unmatched runs stay literal prose.
    let out = '';
    let at = 0;
    while (at < line.length) {
      if (line[at] !== '`') {
        out += line[at];
        at += 1;
        continue;
      }
      let run = 1;
      while (line[at + run] === '`') run += 1;
      let cursor = at + run;
      let end = -1;
      while (cursor < line.length) {
        if (line[cursor] !== '`') {
          cursor += 1;
          continue;
        }
        let closingRun = 1;
        while (line[cursor + closingRun] === '`') closingRun += 1;
        if (closingRun === run) {
          end = cursor + closingRun;
          break;
        }
        cursor += closingRun;
      }
      if (end >= 0) {
        out += ' '.repeat(end - at);
        at = end;
      } else {
        out += line.slice(at, at + run);
        at += run;
      }
    }
    masked.push(out);
  }
  return masked.join('\n');
}

export function inlineDollarContentLooksLikeMath(content: string): boolean {
  const trimmed = content.trim();
  if (!trimmed) return false;
  // Hyphen and slash are common in prices/ranges and are deliberately not
  // sufficient evidence of math. Backslash, scripts and relations are.
  const strongOperators = /[\\^_=+*<>|]/;
  if (/^[0-9]/.test(trimmed)) {
    // "$10 到 $20" / "$10 and $20" are prices, not two inline-math delimiters.
    const rest = trimmed.replace(/^[0-9][0-9.,]*/, '').trim();
    if (!rest) return true; // A lone "$5$" is ambiguous; keep real short math.
    if (strongOperators.test(rest)) return true;
    return /^[A-Za-z][0-9]*$/.test(rest);
  }
  return /[A-Za-z\u0370-\u03ff]/.test(trimmed) || strongOperators.test(trimmed);
}

/** Whether this page actually contains math that needs spoken verbalization. */
export function containsMathFormula(text: string): boolean {
  // Remove code before looking for delimiters. Both this pre-gate and the Rust
  // command-boundary gate intentionally use the same small linear scanner.
  const masked = maskMarkdownCodeForMath(text ?? '');
  if (containsMathEnvironment(masked)) return true;
  const chars = Array.from(masked);
  const nextRound = new Int32Array(chars.length + 1).fill(-1);
  const nextSquare = new Int32Array(chars.length + 1).fill(-1);
  const nextDoubleDollar = new Int32Array(chars.length + 1).fill(-1);
  for (let i = chars.length - 2; i >= 0; i -= 1) {
    nextRound[i] = nextRound[i + 1];
    nextSquare[i] = nextSquare[i + 1];
    nextDoubleDollar[i] = nextDoubleDollar[i + 1];
    if (chars[i] === '\\' && chars[i + 1] === ')') nextRound[i] = i;
    if (chars[i] === '\\' && chars[i + 1] === ']') nextSquare[i] = i;
    if (chars[i] === '$' && chars[i + 1] === '$') nextDoubleDollar[i] = i;
  }
  for (let i = 0; i < chars.length; i += 1) {
    if (chars[i] === '\\') {
      const open = chars[i + 1];
      if (open === '(' || open === '[') {
        const close = (open === '(' ? nextRound : nextSquare)[i + 2];
        if (close >= 0) {
          if (chars.slice(i + 2, close).join('').trim()) return true;
          i = close + 1;
        } else i += 1;
      } else {
        // Escaped dollars (currency) and other escaped characters are prose.
        i += 1;
      }
      continue;
    }
    if (chars[i] !== '$') continue;
    if (chars[i + 1] === '$') {
      const close = nextDoubleDollar[i + 2];
      if (close < 0) {
        // Not a display pair: allow the second dollar to open ordinary $…$.
      } else {
        if (chars.slice(i + 2, close).join('').trim()) return true;
        i = close + 1;
        continue;
      }
    }
    let j = i + 1;
    while (j < chars.length && chars[j] !== '\n' && chars[j] !== '\r') {
      if (chars[j] === '\\' && j + 1 < chars.length) {
        j += 2;
        continue;
      }
      if (chars[j] === '$') break;
      j += 1;
    }
    if (j < chars.length && chars[j] === '$' && inlineDollarContentLooksLikeMath(chars.slice(i + 1, j).join(''))) {
      return true;
    }
    i = j > i ? j - 1 : i;
  }
  return false;
}

/**
 * Versioned policy: plain pages never call AI and are read from deterministic
 * local cleanup; only formula pages may use the model. Old rc-era persisted
 * read scripts were generated for every page and must not bypass this rule.
 */
export function readScriptSignature(
  cfg: TtsScriptModelConfig,
  mode: 'direct' | 'model' | 'fallback',
): string {
  return `${cfg.ttsScriptProvider}/${cfg.ttsScriptModel}/${cfg.ttsScriptReasoningEffort}:v2:${mode}`;
}

export {
  latexMathToSpeech,
  prepareFallbackSpeechText,
  safePrepareFallbackSpeechText,
} from './mathSpeech.ts';
