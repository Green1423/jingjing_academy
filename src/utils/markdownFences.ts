import { escapeHtml } from './html.ts';

/** Hard bound for source embedded in a visualization data attribute. */
export const MAX_FENCE_SOURCE_BYTES = 64 * 1024;

/** Replace lone UTF-16 surrogates, which make encodeURIComponent throw. */
export function safeEncodeFenceSource(source: string): string {
  return encodeURIComponent(
    (source ?? '').replace(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
      '\uFFFD',
    ),
  );
}

export function fenceSourceBytes(source: string): number {
  // UTF-8 byte count without allocating an encoded copy of oversized diagrams.
  let bytes = 0;
  for (let i = 0; i < source.length; i += 1) {
    const unit = source.charCodeAt(i);
    if (unit <= 0x7f) bytes += 1;
    else if (unit <= 0x7ff) bytes += 2;
    else if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = source.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else bytes += 3; // TextEncoder replaces a lone surrogate with U+FFFD.
    } else bytes += 3;
  }
  return bytes;
}

/**
 * A closed or still-streaming recognized fence which exceeds the source
 * budget degrades to a collapsed escaped source view; it never enters the
 * hydration registry.
 */
export function fenceQuotaOverflowHtml(label: string, source: string): string | null {
  const bytes = fenceSourceBytes(source);
  if (bytes <= MAX_FENCE_SOURCE_BYTES) return null;
  const preview = escapeHtml(source.slice(0, 4000), true);
  return (
    `<details class="my-2 rounded-xl border border-[var(--md-sys-color-outline-variant)] ` +
    `bg-[var(--md-sys-color-surface-container-low)] p-2.5 text-jj-12">` +
    `<summary class="cursor-pointer select-none font-medium">${escapeHtml(label)}内容过大（${bytes} B），已折叠为源码</summary>` +
    `<pre class="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono text-jj-11">${preview}</pre></details>`
  );
}

export interface FenceBlock {
  info: string;
  body: string;
  closed: boolean;
  /** Zero-based source line of the opening fence (for incremental note previews). */
  startLine: number;
  /** Index of the closing line for source-preserving edits. */
  endLine?: number;
  /** Original blockquote prefix (for example `> `), when the fence was quoted. */
  quote: string;
  /** True only when the fence ran all the way to EOF without closing or exiting a quote. */
  eof?: boolean;
}

export type FenceRenderResult = string | { html: string; standalone?: boolean };

const FENCE_OPEN = /^((?: {0,3}> ?)*)( {0,3})(`{3,}|~{3,})(.*)$/;

function listContentIndentAfter(line: string): number | null {
  const unquoted = line.replace(/^(?: {0,3}> ?)+/, '');
  const marker = unquoted.match(/^( *)(?:[-+*]|\d{1,9}[.)])([ \t]+)(?=\S)/);
  return marker ? marker[0].length : null;
}

/**
 * CommonMark-style line state machine for backtick and tilde fences. Closing
 * markers must be on their own line with at least the opening length; nested
 * shorter/different fence markers remain literal code.
 */
export function transformFencedBlocks(
  markdown: string,
  renderBlock: (block: FenceBlock) => FenceRenderResult,
): string {
  const normalized = (markdown ?? '').replace(/\r\n?/g, '\n');
  let fence: {
    char: '`' | '~';
    length: number;
    info: string;
    body: string[];
    startLine: number;
    quote: string;
    indent: string;
    closing: RegExp;
  } | null = null;
  const out: string[] = [];
  const lines = normalized.split('\n');
  let listContentIndent: number | null = null;
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (!fence) {
      const quoteMatch = line.match(/^(?: {0,3}> ?)+/);
      const quotePrefix = quoteMatch?.[0] ?? '';
      const afterQuote = line.slice(quotePrefix.length);
      const leading = afterQuote.match(/^ */)?.[0].length ?? 0;
      const nextListContentIndent = listContentIndentAfter(line);
      if (nextListContentIndent !== null) {
        listContentIndent = nextListContentIndent;
      } else if (afterQuote.trim() && listContentIndent !== null && leading < listContentIndent) {
        listContentIndent = null;
      }
      const match = line.match(FENCE_OPEN);
      let opening: { marker: string; info: string; quote: string; indent: string } | null = null;
      if (match && !(match[3][0] === '`' && match[4].includes('`'))) {
        opening = { marker: match[3], info: match[4], quote: match[1], indent: match[2] };
      } else if (
        listContentIndent !== null &&
        leading >= listContentIndent &&
        leading - listContentIndent <= 3
      ) {
        const candidate = afterQuote.slice(leading).match(/^(`{3,}|~{3,})(.*)$/);
        if (candidate && !(candidate[1][0] === '`' && candidate[2].includes('`'))) {
          opening = {
            marker: candidate[1],
            info: candidate[2],
            quote: quotePrefix,
            indent: ' '.repeat(leading),
          };
        }
      }
      if (opening) {
        const char = opening.marker[0] as '`' | '~';
        const length = opening.marker.length;
        fence = {
          char,
          length,
          info: opening.info.trim(),
          body: [],
          startLine: lineIndex,
          quote: opening.quote,
          indent: opening.indent,
          closing: new RegExp(`^ {0,3}${char === '`' ? '`' : '~'}{${length},}\\s*$`),
        };
        continue;
      }
      out.push(line);
      continue;
    }
    const quote = fence.quote;
    if (quote && !line.startsWith(quote)) {
      // Leaving the blockquote closes an unterminated quoted fence so it cannot
      // swallow the rest of the document; then re-process this line outside.
      const rendered = renderBlock({
        info: fence.info,
        body: fence.body.join('\n'),
        closed: false,
        startLine: fence.startLine,
        quote: fence.quote,
      });
      const finalRendered = typeof rendered === 'string' ? rendered : rendered.html;
      const standalone = typeof rendered !== 'string' && rendered.standalone === true;
      out.push(quote && !standalone ? finalRendered.split('\n').map((part) => `${quote}${part}`).join('\n') : finalRendered);
      fence = null;
      lineIndex -= 1;
      continue;
    }
    const unquotedLine = quote && line.startsWith(quote) ? line.slice(quote.length) : line;
    let strip = 0;
    while (strip < fence.indent.length && unquotedLine[strip] === ' ') strip += 1;
    const bodyLine = unquotedLine.slice(strip);
    if (fence.closing.test(bodyLine)) {
      const rendered = renderBlock({
        info: fence.info,
        body: fence.body.join('\n'),
        closed: true,
        startLine: fence.startLine,
        endLine: lineIndex,
        quote: fence.quote,
      });
      const finalRendered = typeof rendered === 'string' ? rendered : rendered.html;
      const standalone = typeof rendered !== 'string' && rendered.standalone === true;
      out.push(quote && !standalone ? finalRendered.split('\n').map((part) => `${quote}${part}`).join('\n') : finalRendered);
      fence = null;
    } else {
      fence.body.push(bodyLine);
    }
  }
  if (fence) {
    const rendered = renderBlock({
      info: fence.info,
      body: fence.body.join('\n'),
      closed: false,
      startLine: fence.startLine,
      quote: fence.quote,
      eof: true,
    });
    const finalRendered = typeof rendered === 'string' ? rendered : rendered.html;
    const standalone = typeof rendered !== 'string' && rendered.standalone === true;
    out.push(fence.quote && !standalone ? finalRendered.split('\n').map((part) => `${fence!.quote}${part}`).join('\n') : finalRendered);
  }
  return out.join('\n');
}

/** The one fence that reaches EOF unresolved, if any. */
export function findUnclosedFence(markdown: string): FenceBlock | null {
  let pending: FenceBlock | null = null;
  transformFencedBlocks(markdown, (block) => {
    if (!block.closed && block.eof) pending = { ...block };
    return '';
  });
  return pending;
}

export function pendingFenceHtml(label: string): string {
  return (
    `<div class="my-2 rounded-xl border border-[var(--md-sys-color-outline-variant)] ` +
    `bg-[var(--md-sys-color-surface-container-low)] px-3 py-2 text-jj-12 text-[var(--md-sys-color-on-surface-variant)]" ` +
    `role="status" aria-live="polite">正在生成${escapeHtml(label)}…</div>`
  );
}
