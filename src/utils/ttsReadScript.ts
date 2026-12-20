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

/** Whether this page actually contains math that needs spoken verbalization. */
export function containsMathFormula(text: string): boolean {
  const chars = Array.from(text ?? '');
  for (let i = 0; i < chars.length; i += 1) {
    if (chars[i] === '\\') {
      const open = chars[i + 1];
      if (open === '(' || open === '[') {
        const close = open === '(' ? ')' : ']';
        let content = '';
        for (let j = i + 2; j + 1 < chars.length; j += 1) {
          if (chars[j] === '\\' && chars[j + 1] === close) {
            if (content.trim()) return true;
            break;
          }
          content += chars[j];
        }
      }
      // Escaped dollars (currency) and other escaped characters are prose.
      i += 1;
      continue;
    }
    if (chars[i] !== '$') continue;
    if (chars[i + 1] === '$') {
      for (let j = i + 2; j + 1 < chars.length; j += 1) {
        if (chars[j] === '$' && chars[j + 1] === '$') {
          if (chars.slice(i + 2, j).join('').trim()) return true;
          break;
        }
      }
      i += 1;
      continue;
    }
    let content = '';
    for (let j = i + 1; j < chars.length && chars[j] !== '\n' && chars[j] !== '\r'; j += 1) {
      if (chars[j] === '\\') {
        if (j + 1 >= chars.length) break;
        content += chars[j] + chars[j + 1];
        j += 1;
        continue;
      }
      if (chars[j] === '$') {
        if (content.trim()) return true;
        break;
      }
      content += chars[j];
    }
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
