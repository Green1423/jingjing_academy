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

  constructor(readonly limit = TTS_READ_SCRIPT_CACHE_LIMIT) {}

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

/** Existing deterministic cleanup used when the optional model conversion is unavailable. */
export function prepareFallbackSpeechText(raw: string): string {
  return raw
    .replace(/\$\$[\s\S]*?\$\$/g, ' 公式 ')
    .replace(/\$[^$\n]+\$/g, ' 公式 ')
    .replace(/[$#*`>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
