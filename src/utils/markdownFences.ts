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
  /** Original blockquote prefix (for example `> `), when the fence was quoted. */
  quote: string;
}

export type FenceRenderResult = string | { html: string; standalone?: boolean };

const FENCE_OPEN = /^((?: {0,3}> ?)*)( {0,3})(`{3,}|~{3,})(.*)$/;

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
    closing: RegExp;
  } | null = null;
  const out: string[] = [];
  const lines = normalized.split('\n');
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (!fence) {
      const match = line.match(FENCE_OPEN);
      if (match && !(match[3][0] === '`' && match[4].includes('`'))) {
        const char = match[3][0] as '`' | '~';
        const length = match[3].length;
        fence = {
          char,
          length,
          info: match[4].trim(),
          body: [],
          startLine: lineIndex,
          quote: match[1],
          closing: new RegExp(`^ {0,3}${char === '`' ? '`' : '~'}{${length},}\\s*$`),
        };
        continue;
      }
      out.push(line);
      continue;
    }
    const quote = fence.quote;
    const bodyLine = quote && line.startsWith(quote) ? line.slice(quote.length) : line;
    if (fence.closing.test(bodyLine)) {
      const rendered = renderBlock({
        info: fence.info,
        body: fence.body.join('\n'),
        closed: true,
        startLine: fence.startLine,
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
    if (!block.closed) pending = { ...block };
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
