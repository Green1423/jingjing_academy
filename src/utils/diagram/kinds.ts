export type DiagramKind = 'flowchart' | 'chart';
export { escapeHtml } from '../html.ts';
import { fenceQuotaOverflowHtml, safeEncodeFenceSource, transformFencedBlocks } from '../markdownFences.ts';

const DIAGRAM_LANGUAGES: Record<string, DiagramKind> = {
  flowchart: 'flowchart',
  mermaid: 'flowchart',
  chart: 'chart',
  echarts: 'chart',
};

export function diagramKindForFence(info: string): DiagramKind | null {
  const language = (info ?? '').trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  return Object.hasOwn(DIAGRAM_LANGUAGES, language) ? DIAGRAM_LANGUAGES[language] : null;
}

/**
 * Fenced ```flowchart / ```chart blocks become lightweight DOM placeholders
 * inside MathMarkdown's HTML; a mount effect hydrates them lazily via Mermaid
 * / ECharts. Source text is URI-encoded into a data attribute so it cannot
 * break the surrounding HTML.
 */
export function diagramPlaceholderHtml(kind: DiagramKind, source: string): string {
  const label = kind === 'flowchart' ? '流程图' : '图表';
  const overflow = fenceQuotaOverflowHtml(label, source);
  if (overflow) return overflow;
  return (
    `<div class="jj-diagram jj-diagram-${kind}" data-jj-diagram="${kind}" ` +
    `data-jj-source="${safeEncodeFenceSource(source)}" data-jj-state="pending">` +
    `<div class="jj-diagram-loading">正在渲染${kind === 'flowchart' ? '流程图' : '图表'}…</div></div>`
  );
}

/** Rendering accepts all Mermaid diagrams, including types the flow editor cannot reconstruct. */
export function firstMediaFence(markdown: string) {
  if (!/(?:`{3,}|~{3,})\s*(?:chart|echarts|flowchart|mermaid|mathboard)\b/i.test(markdown)) return null;
  type Media = { kind: DiagramKind | 'mathboard'; body: string };
  let first: Media | null = null;
  transformFencedBlocks(markdown, ({ info, body }) => {
    if (!first) {
      const kind = /^mathboard(?:\s|$)/i.test(info.trim()) ? 'mathboard' : diagramKindForFence(info);
      if (kind) first = { kind, body };
    }
    return '';
  });
  return first as Media | null;
}
