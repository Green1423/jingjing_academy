import { inlineDollarContentLooksLikeMath } from './ttsReadScript.ts';

export interface NoteMathSpan {
  opener: '$' | '$$' | '\\(' | '\\[';
  closer: '$' | '$$' | '\\)' | '\\]';
  display: boolean;
  closeAt: number;
  content: string;
  end: number;
}

/**
 * Find a delimiter after an opening `$` without letting a missing closer eat
 * a later inline code span. Escaped dollars inside real math remain content.
 */
function findClosingDelimiter(source: string, from: number, closer: '$' | '$$' | '\\)' | '\\]'): number {
  const closesWithBackslash = closer !== '$' && closer !== '$$';
  let cursor = from;
  while (cursor < source.length) {
    if (closesWithBackslash) {
      if (source.startsWith(closer, cursor)) return cursor;
    } else if (source.startsWith(closer, cursor)) {
      return cursor;
    }
    if (source[cursor] === '\\') {
      cursor += Math.min(2, source.length - cursor);
      continue;
    }
    if (!closesWithBackslash && source[cursor] === '`') {
      let run = 1;
      while (source[cursor + run] === '`') run += 1;
      let search = cursor + run;
      let matchingEnd = -1;
      while (search < source.length) {
        if (source[search] !== '`') {
          search += 1;
          continue;
        }
        let closingRun = 1;
        while (source[search + closingRun] === '`') closingRun += 1;
        if (closingRun === run) {
          matchingEnd = search + closingRun;
          break;
        }
        search += closingRun;
      }
      if (matchingEnd >= 0) {
        // Inline code has higher precedence than math. Reject this opener
        // entirely so a later real formula can still be parsed normally.
        return -1;
      }
      cursor += run;
      continue;
    }
    cursor += 1;
  }
  return -1;
}

/**
 * Recognise one note-preview math span at `start`. Currency is not math, and
 * escaped delimiters / inline code must not be crossed while looking for the
 * closer. Backslash delimiters retain their dedicated LaTeX syntax.
 */
export function parseNoteMathAt(source: string, start: number): NoteMathSpan | null {
  let opener: NoteMathSpan['opener'];
  let closer: NoteMathSpan['closer'];
  let display = false;
  if (source.startsWith('$$', start)) {
    opener = '$$';
    closer = '$$';
    display = true;
  } else if (source[start] === '$') {
    opener = '$';
    closer = '$';
  } else if (source.startsWith('\\(', start)) {
    opener = '\\(';
    closer = '\\)';
  } else if (source.startsWith('\\[', start)) {
    opener = '\\[';
    closer = '\\]';
    display = true;
  } else {
    return null;
  }
  const contentStart = start + opener.length;
  const closeAt = findClosingDelimiter(source, contentStart, closer);
  if (closeAt < 0) return null;
  const content = source.slice(contentStart, closeAt);
  if (!content.trim()) return null;
  if (opener === '$') {
    // A closed arithmetic expression can contain only digits, minus and
    // division, all of which the spoken-price heuristic treats cautiously.
    if (!/^[+\-−×÷±∓=<>≤≥≠≈∞]$/.test(content.trim()) && !inlineDollarContentLooksLikeMath(content)) {
      const value = content.trim();
      if (!/^[\d(+-][\dA-Za-z.()+\s/×÷−-]*[\d)]$/.test(value) || /[A-Za-z]{2}/.test(value)) return null;
    }
    // In "$10 到 $20，$x$" the last price must not eat the next formula's opener.
    if (/^\d[\d.,]*[.,\s]$/.test(content) && /[\w\\{]/.test(source[closeAt + 1] ?? '')) return null;
  }
  return {
    opener,
    closer,
    display,
    closeAt,
    content,
    end: closeAt + closer.length,
  };
}
