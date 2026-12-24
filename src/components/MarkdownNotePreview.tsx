import React, { useEffect, useMemo, useRef } from 'react';
import { typographyTags } from '@/utils/markdownTypography';
import MarkdownIt from 'markdown-it';
import { renderFormula, renderMathText } from '@/components/MathMarkdown';
import { diagramKindForFence, diagramPlaceholderHtml } from '@/utils/diagram/kinds';
import { findUnclosedFence, pendingFenceHtml } from '@/utils/markdownFences';
import { parseNoteMathAt } from '@/utils/noteMath';
import { outlineFromMarkdownTokens, type MarkdownOutlineItem } from '@/utils/noteOutline';
import {
  hydrateMathBoardBlocks,
  isMathBoardFence,
  mathboardPlaceholderHtml,
} from '@/utils/mathboardEmbed';

export type { MarkdownOutlineItem };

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

  const tags = new WeakMap<object, ReturnType<typeof typographyTags>>();
  md.inline.ruler.before('link', 'jj_type', (state, silent) => {
    if (state.src[state.pos] !== '[') return false;
    if (!tags.has(state)) tags.set(state, typographyTags(state.src));
    const token = tags.get(state)?.get(state.pos);
    if (!token || state.pos + token.raw.length > state.posMax) return false;
    if (!silent) state.push('jj_type', 'span', 0).content = token.html;
    state.pos += token.raw.length;
    return true;
  });
  md.renderer.rules.jj_type = (tokens, index) => tokens[index].content;

  const mathInline = (state: any, silent: boolean): boolean => {
    const src: string = state.src;
    const start: number = state.pos;
    const math = parseNoteMathAt(src, start);
    if (!math) return false;

    if (!silent) {
      const token = state.push('jj_math_inline', 'math', 0);
      token.markup = math.opener;
      token.content = math.content;
      token.meta = { display: math.display, closer: math.closer };
    }
    state.pos = math.end;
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

  md.renderer.rules.text = (tokens, idx) => renderMathText(tokens[idx].content, true);

  md.renderer.rules.jj_math_inline = (tokens, idx) => {
    const token = tokens[idx];
    const display = Boolean(token.meta?.display);
    return renderFormula(token.content, display, token.markup + token.content + token.meta?.closer);
  };
  md.renderer.rules.jj_math_block = (tokens, idx) => {
    const token = tokens[idx];
    const fallback = `${token.markup}\n${token.content}\n${token.markup === '$$' ? '$$' : '\\]'}`;
    return `<div class="md-math-block">${renderFormula(token.content, true, fallback)}</div>\n`;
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
  // Parsing the configured renderer (rather than a line regex) includes
  // setext/blockquote/list headings and excludes fences/math blocks exactly
  // like the rendered heading ids.
  return outlineFromMarkdownTokens(getMarkdownRenderer().parse(markdown ?? '', {}));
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
export const MarkdownNotePreview: React.FC<{ content: string; className?: string }> = React.memo(({
  content,
  className = '',
}) => {
  const html = useMemo(() => {
    const md = getMarkdownRenderer();
    renderedHeadingIndex = 0;
    const source = content ?? '';
    const pending = findUnclosedFence(source);
    if (pending) {
      const kind = diagramKindForFence(pending.info);
      const mathBoard = isMathBoardFence(pending.info);
      if (kind || mathBoard) {
        // While the user is still typing a diagram fence, keep the completed
        // prefix intact and show a status card instead of mounting a viewer
        // against incomplete source (which would flash a render-error card).
        const prefix = source.replace(/\r\n?/g, '\n').split('\n').slice(0, pending.startLine).join('\n');
        const label = kind === 'flowchart' ? '流程图' : kind === 'chart' ? '图表' : '数学画板';
        return enhanceTaskLists(md.render(prefix)) + pendingFenceHtml(label);
      }
    }
    return enhanceTaskLists(md.render(source));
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
});
