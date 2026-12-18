/**
 * Filesystem-safe display/filename helpers for download names, session files
 * and note names. Callers keep their own length/fallback/whitespace policy so
 * persisted names do not drift during refactors.
 */

export interface SanitizeFileBaseOptions {
  fallback: string;
  maxLength?: number;
  /** Replacement for illegal filename characters (default `_`). */
  replacement?: string;
  /** Math-board downloads also turn whitespace into the replacement. */
  replaceWhitespace?: boolean;
  /** Keep leading/trailing whitespace before the regex (math-board fileBase did). */
  trimBefore?: boolean;
  trimAfterReplacement?: boolean;
}

const ILLEGAL_FILENAME_CHARS = '[\\\\/:*?"<>|\\r\\n]+';
const ILLEGAL_FILENAME_OR_SPACE_CHARS = '[\\\\/:*?"<>|\\s]+';

/** Sanitize a filename base without extension; cut before appending extensions. */
export function sanitizeFileBaseName(raw: string | null | undefined, options: SanitizeFileBaseOptions): string {
  const rawText = raw ?? '';
  const trimmed = options.trimBefore === false ? rawText || options.fallback : rawText.trim() || options.fallback;
  const pattern = options.replaceWhitespace ? ILLEGAL_FILENAME_OR_SPACE_CHARS : ILLEGAL_FILENAME_CHARS;
  let result = trimmed.replace(new RegExp(pattern, 'g'), options.replacement ?? '_');
  if (options.trimAfterReplacement) result = result.trim();
  result = result.slice(0, options.maxLength ?? 120);
  return result || options.fallback;
}

/** Append `.md` only when missing (case-insensitive), preserving the original cased stem. */
export function ensureMarkdownExtension(name: string): string {
  return /\.md$/i.test(name) ? name : `${name}.md`;
}
