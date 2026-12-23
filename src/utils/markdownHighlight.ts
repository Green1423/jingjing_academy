/**
 * Dependency-free Markdown + fenced code syntax highlighter for the live
 * overlay editor inside NoteEditorView.
 *
 * All colors map to semantic CSS custom properties defined in index.css so
 * dark and light themes stay crisp with zero raw palette classes.
 * Every character of `source` is preserved verbatim so the transparent
 * textarea caret and wrapping match the rendered <pre> layer pixel-for-pixel.
 */

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function span(cls: string, text: string): string {
  return `<span class="${cls}">${escapeHtml(text)}</span>`;
}

const CODE_KEYWORDS = new Set([
  // JS / TS
  'abstract', 'as', 'async', 'await', 'break', 'case', 'catch', 'class', 'const',
  'continue', 'debugger', 'default', 'delete', 'do', 'else', 'enum', 'export',
  'extends', 'false', 'finally', 'for', 'from', 'function', 'if', 'implements',
  'import', 'in', 'instanceof', 'interface', 'let', 'new', 'null', 'of', 'private',
  'protected', 'public', 'readonly', 'return', 'static', 'super', 'switch', 'this',
  'throw', 'true', 'try', 'type', 'typeof', 'undefined', 'var', 'void', 'while', 'yield',
  // Python
  'and', 'def', 'elif', 'except', 'False', 'global', 'is', 'lambda', 'None',
  'nonlocal', 'not', 'or', 'pass', 'raise', 'True', 'with',
  // Rust / Go / C / Java
  'auto', 'bool', 'char', 'crate', 'double', 'extern', 'f32', 'f64', 'float', 'fn',
  'func', 'go', 'i32', 'i64', 'impl', 'int', 'long', 'loop', 'match', 'mod', 'move',
  'mut', 'package', 'pub', 'ref', 'Self', 'self', 'short', 'sizeof', 'str', 'String',
  'struct', 'trait', 'u32', 'u64', 'unsafe', 'use', 'usize', 'where',
  // SQL
  'SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE',
  'CREATE', 'TABLE', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'ON', 'GROUP', 'BY', 'ORDER',
  'LIMIT', 'AS', 'AND', 'OR', 'NOT', 'NULL', 'PRIMARY', 'KEY',
  // Mermaid
  'flowchart', 'graph', 'subgraph', 'end', 'style', 'classDef', 'click', 'direction',
  'TD', 'TB', 'LR', 'RL', 'BT',
]);

function normalizeFenceLang(info: string): string {
  return info.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
}

function commentPrefixForLang(lang: string): 'slash' | 'hash' | 'percent' | 'dash' | 'html' {
  if (lang === 'python' || lang === 'py' || lang === 'bash' || lang === 'sh' || lang === 'yaml' || lang === 'yml' || lang === 'toml') {
    return 'hash';
  }
  if (lang === 'mermaid' || lang === 'flowchart') return 'percent';
  if (lang === 'sql') return 'dash';
  if (lang === 'html' || lang === 'xml' || lang === 'svg') return 'html';
  return 'slash';
}

function highlightJsonLine(line: string): string {
  const tokenRe = /("(?:\\.|[^"\\])*"(?=\s*:))|("(?:\\.|[^"\\])*")|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
  let out = '';
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > last) out += escapeHtml(line.slice(last, match.index));
    if (match[1]) out += span('md-tok-key', match[1]);
    else if (match[2]) out += span('md-tok-str', match[2]);
    else if (match[3]) out += span('md-tok-kw', match[3]);
    else if (match[4]) out += span('md-tok-num', match[4]);
    last = match.index + match[0].length;
  }
  if (last < line.length) out += escapeHtml(line.slice(last));
  return out;
}

function highlightCodeLine(line: string, lang: string): string {
  if (!line) return '';
  if (lang === 'json' || lang === 'chart' || lang === 'echarts' || lang === 'mathboard') {
    return highlightJsonLine(line);
  }
  const commentStyle = commentPrefixForLang(lang);
  const commentPart =
    commentStyle === 'hash'
      ? '(#.*$)'
      : commentStyle === 'percent'
        ? '(%%.*$)'
        : commentStyle === 'dash'
          ? '(--.*$)'
          : commentStyle === 'html'
            ? '(<!--.*?-->)'
            : '(\\/\\/.*$|\\/\\*.*?\\*\\/)';
  const tokenRe = new RegExp(
    `${commentPart}|(\`(?:\\\\.|[^\`\\\\])*\`|"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*')|(-->|-\\.->|==>|---|=>|->)|\\b(\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)\\b|\\b([A-Za-z_][A-Za-z0-9_]*)\\b`,
    'g',
  );
  let out = '';
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > last) out += escapeHtml(line.slice(last, match.index));
    if (match[1]) {
      out += span('md-tok-comment', match[1]);
    } else if (match[2]) {
      out += span('md-tok-str', match[2]);
    } else if (match[3]) {
      out += span('md-tok-op', match[3]);
    } else if (match[4]) {
      out += span('md-tok-num', match[4]);
    } else if (match[5]) {
      const word = match[5];
      if (CODE_KEYWORDS.has(word) || CODE_KEYWORDS.has(word.toUpperCase() === word ? word : '')) {
        out += span('md-tok-kw', word);
      } else {
        const after = line.slice(match.index + word.length);
        if (/^\s*\(/.test(after)) out += span('md-tok-fn', word);
        else out += escapeHtml(word);
      }
    }
    last = match.index + match[0].length;
  }
  if (last < line.length) out += escapeHtml(line.slice(last));
  return out;
}

function highlightInlineMarkdown(text: string): string {
  // Ordered single-pass tokenizer preserving exact character lengths.
  const tokenRe =
    /(<!--.*?-->)|(`+[^`]*`+)|(\$\$[^$]*\$\$|\$(?!\s)(?:\\.|[^$\\])+(?<!\s)\$)|(!?\[[^\]]*\]\([^)]*\))|(\*\*[^*\n]+\*\*)|(\~\~[^~\n]+\~\~)|((?<!\*)\*(?!\s)[^*\n]+(?<!\s)\*(?!\*))/g;
  let out = '';
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > last) out += escapeHtml(text.slice(last, match.index));
    if (match[1]) out += span('md-tok-comment', match[1]);
    else if (match[2]) out += span('md-tok-code', match[2]);
    else if (match[3]) out += span('md-tok-math', match[3]);
    else if (match[4]) {
      const split = match[4].indexOf('](');
      if (split >= 0) {
        out += span('md-tok-link', match[4].slice(0, split + 1));
        out += span('md-tok-url', match[4].slice(split + 1));
      } else {
        out += span('md-tok-link', match[4]);
      }
    } else if (match[5]) out += span('md-tok-bold', match[5]);
    else if (match[6]) out += span('md-tok-strike', match[6]);
    else if (match[7]) out += span('md-tok-italic', match[7]);
    last = match.index + match[0].length;
  }
  if (last < text.length) out += escapeHtml(text.slice(last));
  return out;
}

function highlightMarkdownLine(line: string): string {
  if (!line) return '';

  // Headings
  const heading = /^( {0,3})(#{1,6})( .*|$)/.exec(line);
  if (heading && heading[2].length <= 6 && (heading[3].startsWith(' ') || heading[3] === '')) {
    return `${escapeHtml(heading[1])}${span('md-tok-heading-mark', heading[2])}${span('md-tok-heading', heading[3])}`;
  }

  // Horizontal rule
  if (/^ {0,3}(?:(\*[ \t]*){3,}|(-[ \t]*){3,}|(_[ \t]*){3,})$/.test(line)) {
    return span('md-tok-hr', line);
  }

  // Blockquote
  const quote = /^([ \t]*>+)(.*)$/.exec(line);
  if (quote) {
    return `${span('md-tok-quote', quote[1])}${highlightInlineMarkdown(quote[2])}`;
  }

  // Task list item
  const task = /^([ \t]*)([-*+][ \t]+\[[ xX]\])(.*)$/.exec(line);
  if (task) {
    return `${escapeHtml(task[1])}${span('md-tok-marker', task[2])}${highlightInlineMarkdown(task[3])}`;
  }

  // Bullet / ordered list item
  const list = /^([ \t]*)([-*+]|\d+[.)])([ \t]+)(.*)$/.exec(line);
  if (list) {
    return `${escapeHtml(list[1])}${span('md-tok-marker', list[2])}${escapeHtml(list[3])}${highlightInlineMarkdown(list[4])}`;
  }

  return highlightInlineMarkdown(line);
}

/**
 * Highlight a complete Markdown document into HTML lines that mirror the
 * textarea layout verbatim. Tracks fenced code blocks and $$ math blocks
 * across lines.
 */
export function highlightMarkdownToHtml(source: string): string {
  const lines = source.split('\n');
  let fence: { char: string; length: number; lang: string; quotePrefix: string } | null = null;
  let inMathBlock = false;
  const out: string[] = new Array(lines.length);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    if (fence) {
      const hasQuote = fence.quotePrefix.length === 0 || line.startsWith(fence.quotePrefix);
      if (hasQuote) {
        const inner = fence.quotePrefix ? line.slice(fence.quotePrefix.length) : line;
        const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(inner);
        const prefixHtml = fence.quotePrefix ? span('md-tok-quote', fence.quotePrefix) : '';
        if (closing && closing[1][0] === fence.char && closing[1].length >= fence.length) {
          out[i] = `${prefixHtml}${span('md-tok-fence', inner)}`;
          fence = null;
        } else {
          out[i] = `${prefixHtml}${highlightCodeLine(inner, fence.lang)}`;
        }
        continue;
      }
      // Exited blockquote: close the fence and highlight this line as Markdown.
      fence = null;
    }

    if (inMathBlock) {
      if (/^ {0,3}\$\$[ \t]*$/.test(line)) {
        out[i] = span('md-tok-math', line);
        inMathBlock = false;
      } else {
        out[i] = span('md-tok-math', line);
      }
      continue;
    }

    const qFence = /^([ \t]*>+)(.*)$/.exec(line);
    const fenceCandidate = qFence ? qFence[2] : line;
    const fenceLead = qFence ? qFence[1] : '';
    const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(fenceCandidate);
    if (opening && !(opening[1][0] === '`' && opening[2].includes('`'))) {
      const lang = normalizeFenceLang(opening[2]);
      fence = { char: opening[1][0], length: opening[1].length, lang, quotePrefix: fenceLead };
      const prefixHtml = fenceLead ? span('md-tok-quote', fenceLead) : '';
      out[i] = `${prefixHtml}${span('md-tok-fence', opening[1])}${span('md-tok-lang', opening[2])}`;
      continue;
    }

    if (/^ {0,3}\$\$[ \t]*$/.test(line)) {
      inMathBlock = true;
      out[i] = span('md-tok-math', line);
      continue;
    }

    out[i] = highlightMarkdownLine(line);
  }

  // Trailing space/newline keeps the final blank line height aligned with <textarea>.
  return out.join('\n') + '\n';
}

/** Return the fence language name when the caret is inside a fenced block. */
export function detectFenceLanguage(source: string, caret: number): string | null {
  const lines = source.split('\n');
  let offset = 0;
  let fence: { char: string; length: number; lang: string; contentStart: number } | null = null;
  for (const line of lines) {
    const lineStart = offset;
    const lineEnd = lineStart + line.length;
    if (fence) {
      const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (closing && closing[1][0] === fence.char && closing[1].length >= fence.length) {
        if (caret >= fence.contentStart && caret < lineStart) return fence.lang;
        fence = null;
      }
    } else {
      const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (opening && !(opening[1][0] === '`' && opening[2].includes('`'))) {
        fence = {
          char: opening[1][0],
          length: opening[1].length,
          lang: normalizeFenceLang(opening[2]),
          contentStart: lineEnd < source.length ? lineEnd + 1 : source.length + 1,
        };
      }
    }
    offset = lineEnd + 1;
  }
  if (fence && caret >= fence.contentStart && caret <= source.length) return fence.lang;
  return null;
}
