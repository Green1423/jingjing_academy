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
  return new TextEncoder().encode(source).length;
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
}

/**
 * CommonMark-style line state machine for backtick and tilde fences. Closing
 * markers must be on their own line with at least the opening length; nested
 * shorter/different fence markers remain literal code.
 */
export function transformFencedBlocks(
  markdown: string,
  renderBlock: (block: FenceBlock) => string,
): string {
  const normalized = (markdown ?? '').replace(/\r\n?/g, '\n');
  let fence: { char: '`' | '~'; length: number; info: string; body: string[] } | null = null;
  const out: string[] = [];
  for (const line of normalized.split('\n')) {
    if (!fence) {
      const match = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
      if (match && !(match[1][0] === '`' && match[2].includes('`'))) {
        fence = {
          char: match[1][0] as '`' | '~',
          length: match[1].length,
          info: match[2].trim(),
          body: [],
        };
        continue;
      }
      out.push(line);
      continue;
    }
    const closing = new RegExp(`^ {0,3}${fence.char === '`' ? '`' : '~'}{${fence.length},}\\s*$`);
    if (closing.test(line)) {
      out.push(renderBlock({ info: fence.info, body: fence.body.join('\n'), closed: true }));
      fence = null;
    } else {
      fence.body.push(line);
    }
  }
  if (fence) {
    out.push(renderBlock({ info: fence.info, body: fence.body.join('\n'), closed: false }));
  }
  return out.join('\n');
}

export function pendingFenceHtml(label: string): string {
  return (
    `<div class="my-2 rounded-xl border border-[var(--md-sys-color-outline-variant)] ` +
    `bg-[var(--md-sys-color-surface-container-low)] px-3 py-2 text-jj-12 text-[var(--md-sys-color-on-surface-variant)]" ` +
    `role="status" aria-live="polite">正在生成${escapeHtml(label)}…</div>`
  );
}
