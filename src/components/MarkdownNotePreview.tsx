import React, { useEffect, useMemo, useRef } from 'react';
import MarkdownIt from 'markdown-it';
import { renderKatex } from '@/components/MathMarkdown';
import { diagramKindForFence, diagramPlaceholderHtml } from '@/utils/diagram/kinds';
import { transformFencedBlocks } from '@/utils/markdownFences';
import {
  hydrateMathBoardBlocks,
  isMathBoardFence,
  mathboardPlaceholderHtml,
} from '@/utils/mathboardEmbed';

export interface MarkdownOutlineItem {
  id: string;
  level: number;
  text: string;
}

type MarkdownRenderer = InstanceType<typeof MarkdownIt>;
let sharedMarkdownRenderer: MarkdownRenderer | null = null;
let renderedHeadingIndex = 0;

function getMarkdownRenderer(): MarkdownRenderer {
  if (sharedMarkdownRenderer) return sharedMarkdownRenderer;
  const md = new MarkdownIt({
    html: false,
    linkify: true,
    typographer: false,
    breaks: true,
  });

  const mathInline = (state: any, silent: boolean): boolean => {
    const src: string = state.src;
    const start: number = state.pos;
    let opener = '';
    let closer = '';
    let display = false;
    if (src.startsWith('$$', start)) {
      opener = '$$';
      closer = '$$';
      display = true;
    } else if (src[start] === '$') {
      opener = '$';
      closer = '$';
    } else if (src.startsWith('\\(', start)) {
      opener = '\\(';
      closer = '\\)';
    } else if (src.startsWith('\\[', start)) {
      opener = '\\[';
      closer = '\\]';
      display = true;
    } else {
      return false;
    }

    const contentStart = start + opener.length;
    const closeAt = src.indexOf(closer, contentStart);
    if (closeAt < 0) return false;
    const content = src.slice(contentStart, closeAt);
    if (!content.trim()) return false;
    if (opener === '$' && src[contentStart] === '$') return false;

    if (!silent) {
      const token = state.push('jj_math_inline', 'math', 0);
      token.markup = opener;
      token.content = content;
      token.meta = { display };
    }
    state.pos = closeAt + closer.length;
    return true;
  };

  const mathBlock = (
    state: any,
    startLine: number,
    endLine: number,
    silent: boolean,
  ): boolean => {
    const start = state.bMarks[startLine] + state.tShift[startLine];
    const end = state.eMarks[startLine];
    const first = state.src.slice(start, end).trimEnd();
    const bracket = first.startsWith('\\[');
    const opener = bracket ? '\\[' : '$$';
    const closer = bracket ? '\\]' : '$$';
    if (!first.startsWith(opener)) return false;

    const contentLines: string[] = [];
    let closingLine = startLine;
    const afterOpen = first.slice(opener.length).trimEnd();
    if (afterOpen.endsWith(closer)) {
      const inner = afterOpen.slice(0, -closer.length);
      if (inner.trim()) contentLines.push(inner);
    } else {
      if (afterOpen.trim()) contentLines.push(afterOpen);
      let next = startLine + 1;
      let found = false;
      while (next < endLine) {
        const line = state.src
          .slice(state.bMarks[next] + state.tShift[next], state.eMarks[next])
          .trimEnd();
        if (line.endsWith(closer)) {
          const before = line.slice(0, -closer.length).trim();
          if (before) contentLines.push(before);
          closingLine = next;
          found = true;
          break;
        }
        contentLines.push(line);
        next += 1;
      }
      if (!found) return false;
    }

    if (silent) return true;
    const token = state.push('jj_math_block', 'math', 0);
    token.block = true;
    token.markup = opener;
    token.content = contentLines.join('\n');
    token.map = [startLine, closingLine + 1];
    state.line = closingLine + 1;
    return true;
  };

  (md.inline.ruler as any).before('escape', 'jj_math_inline', mathInline);
  (md.block.ruler as any).before(
    'fence',
    'jj_math_block',
    mathBlock,
    { alt: ['paragraph', 'reference', 'blockquote', 'list'] },
  );

  md.renderer.rules.jj_math_inline = (tokens, idx) => {
    const token = tokens[idx];
    const display = Boolean(token.meta?.display);
    return renderKatex(token.content, display, token.markup + token.content + token.markup);
  };
  md.renderer.rules.jj_math_block = (tokens, idx) => {
    const token = tokens[idx];
    const fallback = `${token.markup}\n${token.content}\n${token.markup === '$$' ? '$$' : '\\]'}`;
    return `<div class="md-math-block">${renderKatex(token.content, true, fallback)}</div>\n`;
  };

  md.renderer.rules.heading_open = (tokens, idx) => {
    const token = tokens[idx];
    const id = `md-note-h-${renderedHeadingIndex}`;
    renderedHeadingIndex += 1;
    return `<${token.tag} id="${id}">`;
  };
  md.renderer.rules.heading_close = (tokens, idx) => `</${tokens[idx].tag}>`;
  md.renderer.rules.link_open = (tokens, idx, options, _env, self) => {
    tokens[idx].attrSet('target', '_blank');
    tokens[idx].attrSet('rel', 'noopener noreferrer');
    return self.renderToken(tokens, idx, options);
  };
  const defaultFence = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const kind = diagramKindForFence(token.info);
    if (kind) return diagramPlaceholderHtml(kind, token.content.replace(/\n$/, ''));
    if (isMathBoardFence(token.info)) return mathboardPlaceholderHtml(token.content.replace(/\n$/, ''));
    if (defaultFence) return defaultFence(tokens, idx, options, env, self);
    return `<pre><code>${token.content.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</code></pre>\n`;
  };

  sharedMarkdownRenderer = md;
  return md;
}

export function extractMarkdownOutline(markdown: string): MarkdownOutlineItem[] {
  const items: MarkdownOutlineItem[] = [];
  // Reuse the exact CommonMark-style fence state (tilde + longer backtick runs).
  const prose = transformFencedBlocks(markdown ?? '', () => '\n');
  for (const rawLine of prose.split('\n')) {
    const line = rawLine.trimEnd();
    const match = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (!match) continue;
    items.push({
      id: `md-note-h-${items.length}`,
      level: match[1].length,
      text: match[2].trim(),
    });
  }
  return items;
}

function enhanceTaskLists(html: string): string {
  return html.replace(
    /(<li[^>]*>)(\s*(?:<p>)?)\[([ xX])\]\s/g,
    (_m, liOpen: string, paraOpen: string, mark: string) =>
      `${liOpen}${paraOpen}<input type="checkbox" class="md-task-checkbox" disabled${
        mark.toLowerCase() === 'x' ? ' checked' : ''
      } /> `,
  );
}

/** Full GFM + KaTeX preview used by the Markdown note studio. */
export const MarkdownNotePreview: React.FC<{ content: string; className?: string }> = ({
  content,
  className = '',
}) => {
  const html = useMemo(() => {
    const md = getMarkdownRenderer();
    renderedHeadingIndex = 0;
    return enhanceTaskLists(md.render(content ?? ''));
  }, [content]);
  const previewRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = previewRef.current;
    if (!container) return undefined;
    let cancelled = false;
    let disposeDiagrams: (() => void) | null = null;
    if (container.querySelector('[data-jj-diagram]')) {
      void import('@/utils/diagram/hydration').then(({ hydrateDiagramBlocks }) => {
        if (!cancelled) disposeDiagrams = hydrateDiagramBlocks(container);
      });
    }
    const disposeMathBoards = hydrateMathBoardBlocks(container);
    return () => {
      cancelled = true;
      disposeDiagrams?.();
      disposeMathBoards();
    };
  }, [html]);
  return (
    <div
      ref={previewRef}
      className={`prose-math md-note-preview text-jj-14 leading-relaxed break-words ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};
