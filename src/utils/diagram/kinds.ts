export type DiagramKind = 'flowchart' | 'chart';
export { escapeHtml } from '../html.ts';
import { fenceQuotaOverflowHtml, safeEncodeFenceSource } from '../markdownFences.ts';

const DIAGRAM_LANGUAGES: Record<string, DiagramKind> = {
  flowchart: 'flowchart',
  mermaid: 'flowchart',
  chart: 'chart',
  echarts: 'chart',
};

export function diagramKindForFence(info: string): DiagramKind | null {
  const language = (info ?? '').trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  return DIAGRAM_LANGUAGES[language] ?? null;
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
