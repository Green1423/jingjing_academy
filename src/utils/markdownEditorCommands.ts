/**
 * Pure text + selection transformation helpers powering VS Code-like editing
 * inside NoteEditorView (auto-indent, Tab/Shift+Tab indent/outdent, auto-pairs,
 * line move/duplicate/delete, language-aware comment toggle, insert line
 * above/below, select word/line).
 */

export interface EditorEditResult {
  text: string;
  selectStart: number;
  selectEnd: number;
}

const INDENT_UNIT = '  ';

const OPEN_TO_CLOSE: Record<string, string> = {
  '(': ')',
  '[': ']',
  '{': '}',
  '"': '"',
  "'": "'",
  '`': '`',
  '$': '$',
};

const WRAP_PAIRS: Record<string, [string, string]> = {
  '(': ['(', ')'],
  '[': ['[', ']'],
  '{': ['{', '}'],
  '"': ['"', '"'],
  "'": ["'", "'"],
  '`': ['`', '`'],
  '$': ['$', '$'],
  '*': ['*', '*'],
  '~': ['~', '~'],
};

const CLOSING_CHARS = new Set([')', ']', '}', '"', "'", '`', '$']);

function lineBoundsForSelection(value: string, start: number, end: number): {
  blockStart: number;
  blockEnd: number;
} {
  const safeStart = Math.max(0, Math.min(start, value.length));
  const safeEnd = Math.max(safeStart, Math.min(end, value.length));
  const blockStart = value.lastIndexOf('\n', Math.max(0, safeStart - 1)) + 1;
  const effectiveEnd =
    safeEnd > safeStart && value[safeEnd - 1] === '\n' ? safeEnd - 1 : safeEnd;
  const nextNl = value.indexOf('\n', effectiveEnd);
  const blockEnd = nextNl === -1 ? value.length : nextNl;
  return { blockStart, blockEnd };
}

/** Smart Enter: preserves indent, expands `{|}`, continues/exits lists & quotes. */
export function computeEnterEdit(
  value: string,
  selStart: number,
  selEnd: number,
  inCodeFence: boolean,
): EditorEditResult {
  const start = Math.max(0, Math.min(selStart, value.length));
  const end = Math.max(start, Math.min(selEnd, value.length));
  const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const before = value.slice(lineStart, start);
  const after = value.slice(end);
  const indent = /^[ \t]*/.exec(before)?.[0] ?? '';

  // Split empty bracket pairs like `{|}`, `[|]`, `(|)` with an indented body line.
  const prevChar = value[start - 1] ?? '';
  const nextChar = after[0] ?? '';
  if (
    start === end &&
    ((prevChar === '{' && nextChar === '}') ||
      (prevChar === '[' && nextChar === ']') ||
      (prevChar === '(' && nextChar === ')'))
  ) {
    const insert = `\n${indent}${INDENT_UNIT}\n${indent}`;
    const caret = start + 1 + indent.length + INDENT_UNIT.length;
    return { text: value.slice(0, start) + insert + after, selectStart: caret, selectEnd: caret };
  }

  // Inside fenced code blocks: keep indent and bump one level after block openers.
  if (inCodeFence) {
    const trimmedBefore = before.trimEnd();
    const shouldIndent =
      /[{(\[:]$/.test(trimmedBefore) ||
      /(=>|->)$/.test(trimmedBefore) ||
      /^\s*(?:flowchart|graph)\s+(?:TD|TB|LR|RL|BT)$/i.test(trimmedBefore) ||
      /^\s*subgraph\b/.test(trimmedBefore);
    const nextIndent = shouldIndent ? indent + INDENT_UNIT : indent;
    const insert = `\n${nextIndent}`;
    const caret = start + insert.length;
    return { text: value.slice(0, start) + insert + after, selectStart: caret, selectEnd: caret };
  }

  // Markdown task / bullet / ordered lists & blockquotes.
  const listMatch = /^([ \t]*)([-*+]|\d+[.)])[ \t]+(?:(\[[ xX]\])[ \t]+)?(.*)$/.exec(before);
  if (listMatch) {
    const [, lead, marker, task, body] = listMatch;
    if (!body.trim() && (after.length === 0 || after.startsWith('\n'))) {
      // Exit list by clearing the empty bullet line.
      return {
        text: value.slice(0, lineStart) + after,
        selectStart: lineStart,
        selectEnd: lineStart,
      };
    }
    const nextMarker = /^\d+[.)]$/.test(marker)
      ? `${Number.parseInt(marker, 10) + 1}${marker.slice(-1)}`
      : marker;
    const taskPrefix = task ? '[ ] ' : '';
    const insert = `\n${lead}${nextMarker} ${taskPrefix}`;
    const caret = start + insert.length;
    return { text: value.slice(0, start) + insert + after, selectStart: caret, selectEnd: caret };
  }

  const quoteMatch = /^([ \t]*>+[ \t]*)(.*)$/.exec(before);
  if (quoteMatch) {
    const [, prefix, body] = quoteMatch;
    if (!body.trim() && (after.length === 0 || after.startsWith('\n'))) {
      return {
        text: value.slice(0, lineStart) + after,
        selectStart: lineStart,
        selectEnd: lineStart,
      };
    }
    const insert = `\n${prefix}`;
    const caret = start + insert.length;
    return { text: value.slice(0, start) + insert + after, selectStart: caret, selectEnd: caret };
  }

  const insert = `\n${indent}`;
  const caret = start + insert.length;
  return { text: value.slice(0, start) + insert + after, selectStart: caret, selectEnd: caret };
}

/** Tab / Shift+Tab: indent or outdent touched lines (or insert 2 spaces). */
export function computeTabIndent(
  value: string,
  selStart: number,
  selEnd: number,
  outdent: boolean,
): EditorEditResult {
  const start = Math.max(0, Math.min(selStart, value.length));
  const end = Math.max(start, Math.min(selEnd, value.length));
  const multiLine = value.slice(start, end).includes('\n');

  if (!outdent && !multiLine && start === end) {
    const text = value.slice(0, start) + INDENT_UNIT + value.slice(end);
    const caret = start + INDENT_UNIT.length;
    return { text, selectStart: caret, selectEnd: caret };
  }

  const { blockStart, blockEnd } = lineBoundsForSelection(value, start, end);
  const lines = value.slice(blockStart, blockEnd).split('\n');
  let firstDelta = 0;
  let totalDelta = 0;

  const updated = lines.map((line, index) => {
    if (!outdent) {
      if (index === 0) firstDelta = INDENT_UNIT.length;
      totalDelta += INDENT_UNIT.length;
      return INDENT_UNIT + line;
    }
    let removed = 0;
    if (line.startsWith(INDENT_UNIT)) removed = INDENT_UNIT.length;
    else if (line.startsWith('\t') || line.startsWith(' ')) removed = 1;
    if (index === 0) firstDelta = -removed;
    totalDelta -= removed;
    return line.slice(removed);
  });

  const nextBlock = updated.join('\n');
  const nextStart = Math.max(blockStart, start + firstDelta);
  const nextEnd = Math.max(nextStart, end + totalDelta);
  return {
    text: value.slice(0, blockStart) + nextBlock + value.slice(blockEnd),
    selectStart: nextStart,
    selectEnd: nextEnd,
  };
}

/** Auto-pair brackets/quotes/backticks/`$`, skip-over closer, or wrap selection. */
export function computeAutoPair(
  value: string,
  selStart: number,
  selEnd: number,
  char: string,
): EditorEditResult | null {
  const start = Math.max(0, Math.min(selStart, value.length));
  const end = Math.max(start, Math.min(selEnd, value.length));
  const prevChar = value[start - 1] ?? '';
  const nextChar = value[end] ?? '';

  // Wrapping selected text works for brackets, quotes, *, ~, `, $.
  if (end > start) {
    const pair = WRAP_PAIRS[char];
    if (!pair) return null;
    const [open, close] = pair;
    const selected = value.slice(start, end);
    return {
      text: value.slice(0, start) + open + selected + close + value.slice(end),
      selectStart: start + open.length,
      selectEnd: end + open.length,
    };
  }

  // Skip over an already-inserted closing delimiter.
  if (CLOSING_CHARS.has(char) && nextChar === char && prevChar !== '\\') {
    const samePair = char === '"' || char === "'" || char === '`' || char === '$';
    if (!samePair || start > 0) {
      return { text: value, selectStart: start + 1, selectEnd: start + 1 };
    }
  }

  const close = OPEN_TO_CLOSE[char];
  if (!close) return null;
  if (prevChar === '\\') return null;

  // Avoid pairing apostrophe inside English contractions like don't / it's.
  if (char === "'" && /[A-Za-z0-9]/.test(prevChar)) return null;

  // Don't auto-pair quotes/backtick when directly inside a word.
  if ((char === '"' || char === '`' || char === '$') && /[A-Za-z0-9]/.test(nextChar)) {
    return null;
  }

  const text = value.slice(0, start) + char + close + value.slice(end);
  return { text, selectStart: start + 1, selectEnd: start + 1 };
}

/** Delete both halves of an empty delimiter pair on Backspace. */
export function computeBackspacePair(
  value: string,
  selStart: number,
  selEnd: number,
): EditorEditResult | null {
  if (selStart !== selEnd || selStart <= 0) return null;
  const prevChar = value[selStart - 1];
  const nextChar = value[selStart];
  if (!prevChar || !nextChar) return null;
  if (OPEN_TO_CLOSE[prevChar] !== nextChar) return null;
  return {
    text: value.slice(0, selStart - 1) + value.slice(selStart + 1),
    selectStart: selStart - 1,
    selectEnd: selStart - 1,
  };
}

/** Alt+Up / Alt+Down: swap current line block with adjacent line. */
export function computeMoveLines(
  value: string,
  selStart: number,
  selEnd: number,
  direction: -1 | 1,
): EditorEditResult | null {
  const { blockStart, blockEnd } = lineBoundsForSelection(value, selStart, selEnd);
  const block = value.slice(blockStart, blockEnd);

  if (direction === -1) {
    if (blockStart === 0) return null;
    const prevStart = value.lastIndexOf('\n', blockStart - 2) + 1;
    const prevLine = value.slice(prevStart, blockStart - 1);
    const shift = prevLine.length + 1;
    return {
      text: value.slice(0, prevStart) + block + '\n' + prevLine + value.slice(blockEnd),
      selectStart: Math.max(prevStart, selStart - shift),
      selectEnd: Math.max(prevStart, selEnd - shift),
    };
  }

  if (blockEnd >= value.length) return null;
  const nextEndRaw = value.indexOf('\n', blockEnd + 1);
  const nextEnd = nextEndRaw === -1 ? value.length : nextEndRaw;
  const nextLine = value.slice(blockEnd + 1, nextEnd);
  const shift = nextLine.length + 1;
  return {
    text: value.slice(0, blockStart) + nextLine + '\n' + block + value.slice(nextEnd),
    selectStart: selStart + shift,
    selectEnd: selEnd + shift,
  };
}

/** Shift+Alt+Down / Ctrl+Shift+D: duplicate current line block or selection. */
export function computeDuplicateLines(
  value: string,
  selStart: number,
  selEnd: number,
): EditorEditResult {
  const { blockStart, blockEnd } = lineBoundsForSelection(value, selStart, selEnd);
  const block = value.slice(blockStart, blockEnd);
  const insert = `\n${block}`;
  const shift = insert.length;
  return {
    text: value.slice(0, blockEnd) + insert + value.slice(blockEnd),
    selectStart: selStart + shift,
    selectEnd: selEnd + shift,
  };
}

/** Ctrl+Shift+K: delete current line(s). */
export function computeDeleteLines(
  value: string,
  selStart: number,
  selEnd: number,
): EditorEditResult {
  const { blockStart, blockEnd } = lineBoundsForSelection(value, selStart, selEnd);
  let removeStart = blockStart;
  let removeEnd = blockEnd;
  if (blockEnd < value.length) removeEnd = blockEnd + 1;
  else if (blockStart > 0) removeStart = blockStart - 1;
  const caret = Math.min(removeStart, value.length - (removeEnd - removeStart));
  return {
    text: value.slice(0, removeStart) + value.slice(removeEnd),
    selectStart: Math.max(0, caret),
    selectEnd: Math.max(0, caret),
  };
}

/** Ctrl+/: toggle line comment appropriate for Markdown or fenced code language. */
export function computeToggleComment(
  value: string,
  selStart: number,
  selEnd: number,
  fenceLang: string | null,
): EditorEditResult {
  const { blockStart, blockEnd } = lineBoundsForSelection(value, selStart, selEnd);
  const lines = value.slice(blockStart, blockEnd).split('\n');

  if (fenceLang === null || fenceLang === 'html' || fenceLang === 'xml') {
    const allCommented = lines.every((l) => !l.trim() || /^\s*<!--.*-->\s*$/.test(l));
    const nextLines = lines.map((l) => {
      if (!l.trim()) return l;
      if (allCommented) return l.replace(/^(\s*)<!--\s?(.*?)\s?-->(\s*)$/, '$1$2$3');
      const lead = /^\s*/.exec(l)?.[0] ?? '';
      return `${lead}<!-- ${l.slice(lead.length)} -->`;
    });
    const nextBlock = nextLines.join('\n');
    return {
      text: value.slice(0, blockStart) + nextBlock + value.slice(blockEnd),
      selectStart: blockStart,
      selectEnd: blockStart + nextBlock.length,
    };
  }

  const marker =
    fenceLang === 'python' || fenceLang === 'py' || fenceLang === 'bash' || fenceLang === 'sh' || fenceLang === 'yaml' || fenceLang === 'yml' || fenceLang === 'toml'
      ? '#'
      : fenceLang === 'mermaid' || fenceLang === 'flowchart'
        ? '%%'
        : fenceLang === 'sql'
          ? '--'
          : '//';

  const escaped = marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const allCommented = lines.every((l) => !l.trim() || new RegExp(`^\\s*${escaped}\\s?`).test(l));
  const nextLines = lines.map((l) => {
    if (!l.trim()) return l;
    if (allCommented) return l.replace(new RegExp(`^(\\s*)${escaped}\\s?`), '$1');
    const lead = /^\s*/.exec(l)?.[0] ?? '';
    return `${lead}${marker} ${l.slice(lead.length)}`;
  });
  const nextBlock = nextLines.join('\n');
  return {
    text: value.slice(0, blockStart) + nextBlock + value.slice(blockEnd),
    selectStart: blockStart,
    selectEnd: blockStart + nextBlock.length,
  };
}

/** Ctrl+Enter / Ctrl+Shift+Enter: insert a blank line below or above. */
export function computeInsertLine(
  value: string,
  selStart: number,
  selEnd: number,
  position: 'below' | 'above',
): EditorEditResult {
  const { blockStart, blockEnd } = lineBoundsForSelection(value, selStart, selEnd);
  const currentLine = value.slice(blockStart, blockEnd);
  const indent = /^[ \t]*/.exec(currentLine)?.[0] ?? '';
  if (position === 'below') {
    const insert = `\n${indent}`;
    const caret = blockEnd + insert.length;
    return {
      text: value.slice(0, blockEnd) + insert + value.slice(blockEnd),
      selectStart: caret,
      selectEnd: caret,
    };
  }
  const insert = `${indent}\n`;
  const caret = blockStart + indent.length;
  return {
    text: value.slice(0, blockStart) + insert + value.slice(blockStart),
    selectStart: caret,
    selectEnd: caret,
  };
}

/** Ctrl+D: select the word/identifier under the cursor. */
export function computeSelectWord(
  value: string,
  selStart: number,
  selEnd: number,
): EditorEditResult {
  if (selEnd > selStart) return { text: value, selectStart: selStart, selectEnd: selEnd };
  const wordChar = /[A-Za-z0-9_\u4e00-\u9fa5]/;
  let start = selStart;
  let end = selEnd;
  while (start > 0 && wordChar.test(value[start - 1])) start -= 1;
  while (end < value.length && wordChar.test(value[end])) end += 1;
  return { text: value, selectStart: start, selectEnd: end };
}

/** Ctrl+L: select the entire current line (including trailing newline when present). */
export function computeSelectLine(
  value: string,
  selStart: number,
  selEnd: number,
): EditorEditResult {
  const { blockStart, blockEnd } = lineBoundsForSelection(value, selStart, selEnd);
  const endWithNl = blockEnd < value.length ? blockEnd + 1 : blockEnd;
  return { text: value, selectStart: blockStart, selectEnd: endWithNl };
}
