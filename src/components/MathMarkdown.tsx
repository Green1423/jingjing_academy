import { renderTypography } from '@/utils/markdownTypography';
import { splitTableRow, isTableSeparatorLine } from '@/utils/diagram/tableEditing';
import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import katex from 'katex';
import { mathTextSpans } from '@/utils/mathText';
import { escapeHtml } from '@/utils/html';
import { diagramKindForFence, diagramPlaceholderHtml } from '@/utils/diagram/kinds';
import { pendingFenceHtml, transformFencedBlocks } from '@/utils/markdownFences';
import { uniqueMathPlaceholderPrefix } from '@/utils/mathPlaceholderTokens';
import { morphHtmlIntoElement } from '@/utils/domMorph';
import {
  hydrateMathBoardBlocks,
  isMathBoardFence,
  mathboardPlaceholderHtml,
} from '@/utils/mathboardEmbed';

interface MathMarkdownProps {
  slideFormatting?: boolean;
  content: string;
  className?: string;
}

interface InlineMathProps {
  text: string;
  className?: string;
}

const KATEX_MACROS: Record<string, string> = {
  '\\R': '\\mathbb{R}',
  '\\N': '\\mathbb{N}',
  '\\Z': '\\mathbb{Z}',
  '\\Q': '\\mathbb{Q}',
  '\\C': '\\mathbb{C}',
};

export function renderKatex(expr: string, displayMode: boolean, fallback: string): string {
  const cacheKey = `${displayMode ? 'D' : 'I'}:${expr.trim()}`;
  const cached = KATEX_CACHE.get(cacheKey);
  if (cached !== undefined) {
    // Touch on hit so hot formulas survive streaming churn (true LRU, not FIFO).
    KATEX_CACHE.delete(cacheKey);
    KATEX_CACHE.set(cacheKey, cached);
    return cached;
  }
  try {
    const rendered = katex.renderToString(expr.trim(), {
      displayMode,
      throwOnError: true,
      strict: 'ignore',
      trust: false,
      macros: { ...KATEX_MACROS },
    });
    // Streaming produces many prefixes; cap the cache so long turns cannot
    // grow memory without bound while repeated formulas avoid re-parsing.
    if (KATEX_CACHE.size >= KATEX_CACHE_LIMIT) {
      const oldest = KATEX_CACHE.keys().next().value;
      if (oldest !== undefined) KATEX_CACHE.delete(oldest);
    }
    KATEX_CACHE.set(cacheKey, rendered);
    return rendered;
  } catch {
    return escapeHtml(fallback);
  }
}
const KATEX_CACHE_LIMIT = 512;
const KATEX_CACHE = new Map<string, string>();

/**
 * Lightweight, zero-bloat Markdown + KaTeX + GFM Table renderer for Cards, Slides, and Chat Drawer.
 */
const MathMarkdownComponent: React.FC<MathMarkdownProps> = ({ content, slideFormatting, className = '' }) => {
  const html = useMemo(() => renderMarkdownWithKatex(content ?? '', slideFormatting), [content, slideFormatting]);
  const containerRef = useRef<HTMLDivElement>(null);
  const appliedHtmlRef = useRef<string | null>(null);
  // During streaming, an append-only suffix is the cheap path. When text grows
  // inside an existing paragraph/list/quote the closing tag moves, so reconcile
  // the parsed fragments in place instead of assigning innerHTML wholesale.
  // Matching hydrated diagram/chart/board nodes are preserved by input source.
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const previous = appliedHtmlRef.current;
    if (previous === html) return;
    if (previous !== null && html.startsWith(previous)) {
      if (html.length > previous.length) container.insertAdjacentHTML('beforeend', html.slice(previous.length));
    } else {
      morphHtmlIntoElement(container, html);
    }
    appliedHtmlRef.current = html;
  }, [html]);
  useEffect(() => {
    const container = containerRef.current;
    if (
      !container ||
      !container.querySelector('[data-jj-diagram], [data-jj-mathboard]')
    ) {
      return undefined;
    }
    const disposeMathBoards = hydrateMathBoardBlocks(container);
    let disposeDiagrams = () => {};
    let cancelled = false;
    // Plain prose/KaTeX never pays for loading Mermaid/ECharts hydration.
    void import('@/utils/diagram/hydration').then(({ hydrateDiagramBlocks }) => {
      if (cancelled) return;
      disposeDiagrams = hydrateDiagramBlocks(container);
    });
    return () => {
      cancelled = true;
      disposeDiagrams();
      disposeMathBoards();
    };
  }, [html]);
  return (
    <div
      ref={containerRef}
      className={`prose-math text-jj-13-5 leading-relaxed break-words ${className}`}
    />
  );
};
MathMarkdownComponent.displayName = 'MathMarkdown';
export const MathMarkdown = React.memo(MathMarkdownComponent);

/**
 * Single-line / compact inline Markdown + KaTeX renderer for Companion bubbles,
 * Card titles, Mindmap nodes, Slide table cells/callouts, and Pin tags.
 */
const InlineMathComponent: React.FC<InlineMathProps> = ({ text, className = '' }) => {
  const html = useMemo(() => renderInline(text ?? ''), [text]);
  return (
    <span
      className={`prose-math jj-inline-math break-words ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};
InlineMathComponent.displayName = 'InlineMath';
export const InlineMath = React.memo(InlineMathComponent);

export const MathText = React.memo(function MathText({ text }: { text: string }) {
  const html = useMemo(() => renderMathText(text, false), [text]);
  return <span className="prose-math jj-inline-math break-words" dangerouslySetInnerHTML={{ __html: html }} />;
});

const INLINE_CACHE_LIMIT = 1024;
const INLINE_CACHE = new Map<string, string>();

function renderInline(line: string): string {
  const cached = INLINE_CACHE.get(line);
  if (cached !== undefined) {
    INLINE_CACHE.delete(line);
    INLINE_CACHE.set(line, cached);
    return cached;
  }
  const rendered = renderInlineUncached(line);
  if (INLINE_CACHE.size >= INLINE_CACHE_LIMIT) {
    const oldest = INLINE_CACHE.keys().next().value;
    if (oldest !== undefined) INLINE_CACHE.delete(oldest);
  }
  INLINE_CACHE.set(line, rendered);
  return rendered;
}

export function renderFormula(tex: string, display: boolean, raw: string): string {
  return `<span data-jj-tex="${escapeHtml(raw, true)}">${renderKatex(tex, display, raw)}</span>`;
}

// Markdown-it calls this on plain tokens only. The lightweight renderer
// instead protects each formula until it has escaped and styled the text.
export function renderMathText(source: string, bareOnly: boolean, protect?: (html: string) => string): string {
  const plain = (value: string) => protect ? value : escapeHtml(value);
  let html = '';
  let cursor = 0;
  for (const span of mathTextSpans(source, bareOnly)) {
    html += plain(source.slice(cursor, span.start));
    const raw = source.slice(span.start, span.end);
    const formula = renderFormula(span.tex, span.display, raw);
    html += protect ? protect(formula) : formula;
    cursor = span.end;
  }
  return html + plain(source.slice(cursor));
}

function renderInlineUncached(line: string, slideFormatting = false): string {
  const tokens: string[] = [];
  const tokenPrefix = uniqueMathPlaceholderPrefix(line, 'T');
  const pushToken = (html: string): string => {
    const idx = tokens.length;
    tokens.push(html);
    return `${tokenPrefix}${idx}\uE001`;
  };

  const protectedToken = new RegExp(`(${tokenPrefix}\\d+\uE001)`, 'g');
  const mapText = (value: string, render: (text: string) => string) => tokens.length
    ? value.split(protectedToken).map((part, i) => i % 2 ? part : render(part)).join('')
    : render(value);
  const restore = (value: string) => value.replace(new RegExp(`${tokenPrefix}(\\d+)\uE001`, 'g'), (_m, i) => tokens[Number(i)] ?? '');

  // Protect inline code (`...`, ``...``, etc.) before math extraction so `$VAR` in code stays literal
  let working = line.replace(/(`+)([^`\n][\s\S]*?|[^`\n]+?)\1/g, (whole, ticks: string, code: string) => {
    if (ticks.length === 1 && code.includes('`')) return whole;
    const trimmed = ticks.length > 1 && code.startsWith(' ') && code.endsWith(' ') && code.trim().length > 0
      ? code.slice(1, -1)
      : code;
    return pushToken(
      `<code class="px-1.5 py-0.5 rounded bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-mono text-[0.86em]">${escapeHtml(trimmed)}</code>`,
    );
  });

  // Extract safe Markdown links ([label](https://...)) so URLs are not broken by emphasis rules.
  working = working.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)<>]+|#[^\s)<>]*)\)/g, (_m, label: string, url: string) => {
    const safeUrl = escapeHtml(url, true);
    const isExternal = /^https?:\/\//i.test(url);
    const attrs = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
    return pushToken(
      `<a href="${safeUrl}"${attrs} class="text-[var(--md-sys-color-primary)] underline underline-offset-2 hover:opacity-80">${restore(mapText(label, renderInline))}</a>`,
    );
  });

  // Math is protected before emphasis parsing. Neither generated HTML nor
  // code and link destinations are scanned for formulas.
  working = mapText(working, part => renderMathText(part, false, pushToken)).replace(/\\\$/g, '$');

  // Escape HTML on remaining text, apply inline Markdown formatting
  let safe = escapeHtml(working);
  safe = safe.replace(/\*\*(.+?)\*\*/g, '<strong class="font-semibold">$1</strong>');
  safe = safe.replace(/~~(.+?)~~/g, '<del class="opacity-70">$1</del>');
  safe = safe.replace(/(?<!\*)\*(?!\s)([^*]+?)(?<!\s)\*(?!\*)/g, '<em class="italic">$1</em>');

  if (slideFormatting) {
    // The matched class suffix is limited to the deck's four palette keys.
    safe = safe.replace(/\[(ink|highlight)=(amber|cobalt|emerald|rose)\](.+?)\[\/\1\]/g,
      '<span class="slide-$1-$2">$3</span>');
    safe = safe.replace(/\+\+(.+?)\+\+/g, '<u>$1</u>')
      .replace(/==(.+?)==/g, '<mark class="bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]">$1</mark>');
  }

  // Restore protected HTML / KaTeX tokens using function replacer ($-safe)
  return restore(renderTypography(safe, slideFormatting));
}

function renderMarkdownWithKatex(md: string, slideFormatting = false): string {
  let sourceCursor = 0;
  const inline = (line: string) => {
    if (!slideFormatting) return renderInline(line);
    const html = /\+\+|==|\[(?:ink|highlight|font|size)=/.test(line) ? renderInlineUncached(line, true) : renderInline(line);
    // Use source offsets, not rendered text lengths (KaTeX has two DOM representations).
    const start = md.indexOf(line, sourceCursor);
    if (start >= 0) sourceCursor = start + line.length;
    return '<span class="slide-run" data-slide-start="' + start + '">' + html + '</span>';
  };
  const normalized = md.replace(/\r\n?/g, '\n');
  const blockTokens: string[] = [];
  const blockPrefix = uniqueMathPlaceholderPrefix(normalized, 'B');
  const pushBlock = (html: string): string => {
    const idx = blockTokens.length;
    blockTokens.push(html);
    return `\n${blockPrefix}${idx}\uE001\n`;
  };

  // 1. CommonMark-style fence state protects `$` from math parsing, handles
  //    tildes and 4+ backticks, and never exposes streaming diagram JSON.
  let working = transformFencedBlocks(normalized, (block) => {
    const { info, body, closed, quote } = block;
    const cleanBody = body.replace(/\n$/, '');
    const diagramKind = diagramKindForFence(info);
    const mathBoard = isMathBoardFence(info);
    let rendered: string;
    if (!closed && (diagramKind || mathBoard)) {
      rendered = pushBlock(pendingFenceHtml(diagramKind === 'flowchart' ? '流程图' : mathBoard ? '数学画板' : '图表'));
    } else if (diagramKind) {
      rendered = pushBlock(diagramPlaceholderHtml(diagramKind, cleanBody));
    } else if (mathBoard) {
      rendered = pushBlock(mathboardPlaceholderHtml(cleanBody));
    } else {
      rendered = pushBlock(
        `<pre class="my-2 p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container-lowest)]/80 border border-[var(--md-sys-color-outline-variant)] overflow-x-auto overflow-y-hidden text-jj-12 font-mono leading-relaxed"><code>${escapeHtml(cleanBody)}</code></pre>`,
      );
    }
    // pushBlock emits a multiline private token which must stay at top level
    // to be restored by this renderer. Prefixing its blank lines with `> `
    // would turn it into a paragraph inside a blockquote and create empty
    // quote shells around diagrams/code.
    return quote ? { html: rendered, standalone: true } : rendered;
  });

  // 2. Extract standalone/multiline display math blocks ($$...$$ and \[...\])
  //    Wait to leave inline `$$...$$` on a line with other text (tables/lists) for renderInline.
  working = working.replace(/(^|\n)[ \t]*(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\])[ \t]*(?=\n|$)/g, (full, lead: string, mathBlk: string) => {
    const inner = mathBlk.startsWith('$$') ? mathBlk.slice(2, -2) : mathBlk.slice(2, -2);
    // Avoid swallowing multiple separate $$...$$ inline items on a single line if non-math text lies between them
    if (mathBlk.startsWith('$$') && inner.includes('$$')) {
      return full;
    }
    const rendered = renderFormula(inner, true, mathBlk);
    return (
      lead +
      pushBlock(
        `<div class="my-2 px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container-lowest)]/70 overflow-x-auto overflow-y-hidden max-w-full">${rendered}</div>`,
      )
    );
  });

  const out: string[] = [];
  const lines = working.split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trimEnd();
    const trimmed = line.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    const blkMatch = trimmed.match(new RegExp(`^${blockPrefix}(\\d+)\uE001$`));
    if (blkMatch) {
      out.push(blockTokens[Number(blkMatch[1])] ?? '');
      i += 1;
      continue;
    }

    // Anchor to the entire line first. In '1. 1' only the second digit is editable text.
    if (slideFormatting) {
      const start = md.indexOf(line, sourceCursor);
      if (start >= 0) sourceCursor = start + (line.match(/^(?:#{1,6} |> |\s*\d+\.\s+|\s*[-*]\s)/)?.[0].length ?? 0);
    }
    // GFM pipe table: header row + separator row (`|---|---|`) + 0+ body rows
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim().length > 1) {
        bodyRows.push(splitTableRow(lines[i]));
        i += 1;
      }

      const thHtml = headers
        .map(
          (h) =>
            `<th class="px-2.5 py-1.5 text-left font-semibold border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)]/[0.04]">${inline(h.replace(/\\\|/g, '|'))}</th>`,
        )
        .join('');
      const trHtml = bodyRows
        .map((row) => {
          const cells = headers
            .map(
              (_h, ci) =>
                `<td class="px-2.5 py-1.5 border-t border-[var(--md-sys-color-outline-variant)] align-top">${inline((row[ci] ?? '').replace(/\\\|/g, '|'))}</td>`,
            )
            .join('');
          return `<tr class="hover:bg-[var(--md-sys-color-surface-container-lowest)]/[0.02]">${cells}</tr>`;
        })
        .join('');

      out.push(
        `<div class="my-2 overflow-x-auto overflow-y-hidden rounded-xl border border-[var(--md-sys-color-outline-variant)]"><table class="w-full text-jj-12 border-collapse"><thead><tr>${thHtml}</tr></thead><tbody>${trHtml}</tbody></table></div>`,
      );
      continue;
    }

    if (line.startsWith('# ')) {
      out.push(`<h1 class="text-xl font-semibold mb-2 mt-1">${inline(line.slice(2))}</h1>`);
    } else if (line.startsWith('## ')) {
      out.push(`<h2 class="text-base font-semibold mb-1.5 mt-1">${inline(line.slice(3))}</h2>`);
    } else if (line.startsWith('### ')) {
      out.push(`<h3 class="text-sm font-semibold mb-1 mt-1">${inline(line.slice(4))}</h3>`);
    } else if (line.startsWith('#### ')) {
      out.push(`<h4 class="text-jj-13 font-semibold mb-1 mt-1">${inline(line.slice(5))}</h4>`);
    } else if (line.startsWith('##### ')) {
      out.push(`<h5 class="text-jj-12-5 font-semibold mb-0.5 mt-1">${inline(line.slice(6))}</h5>`);
    } else if (line.startsWith('###### ')) {
      out.push(`<h6 class="text-jj-12 font-semibold opacity-90 mb-0.5 mt-1">${inline(line.slice(7))}</h6>`);
    } else if (/^ {0,3}(?:([-*_])(?:[ \t]*\1){2,})[ \t]*$/.test(line)) {
      out.push('<hr class="my-3 border-0 border-t border-[var(--md-sys-color-outline-variant)]" />');
    } else if (line.startsWith('> ')) {
      out.push(
        `<blockquote class="border-l-2 border-[var(--md-sys-color-primary)] pl-3 my-1.5 italic opacity-90 min-w-0 wrap-anywhere">${inline(line.slice(2))}</blockquote>`,
      );
    } else if (/^[-*]\s+/.test(line.trimStart())) {
      const indent = line.length - line.trimStart().length;
      const ml = indent >= 2 ? 'ml-4' : '';
      out.push(
        `<div class="flex items-start gap-2 my-0.5 ${ml}"><span class="mt-2 w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-primary)] shrink-0"></span><span class="flex-1 min-w-0 wrap-anywhere">${inline(line.trimStart().slice(2))}</span></div>`,
      );
    } else if (/^\d+\.\s+/.test(line.trimStart())) {
      const m = line.trimStart().match(/^(\d+\.)\s+([\s\S]*)$/);
      if (m) {
        out.push(
          `<div class="flex items-start gap-1.5 my-0.5"><span class="font-mono text-jj-11-5 font-semibold text-[var(--md-sys-color-primary)] shrink-0 mt-[2px]">${m[1]}</span><span class="flex-1 min-w-0 wrap-anywhere">${inline(m[2])}</span></div>`,
        );
      } else {
        out.push(`<p class="my-1 min-w-0 wrap-anywhere">${inline(line)}</p>`);
      }
    } else {
      out.push(`<p class="my-1 min-w-0 wrap-anywhere">${inline(line)}</p>`);
    }
    i += 1;
  }

  return out
    .join('')
    .replace(new RegExp(`${blockPrefix}(\\d+)\uE001`, 'g'), (_m, idx) => blockTokens[Number(idx)] ?? '');
}
