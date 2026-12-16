export type DiagramKind = 'flowchart' | 'chart';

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

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Fenced ```flowchart / ```chart blocks become lightweight DOM placeholders
 * inside MathMarkdown's HTML; a mount effect hydrates them lazily via Mermaid
 * / ECharts. Source text is URI-encoded into a data attribute so it cannot
 * break the surrounding HTML.
 */
export function diagramPlaceholderHtml(kind: DiagramKind, source: string): string {
  return (
    `<div class="jj-diagram jj-diagram-${kind}" data-jj-diagram="${kind}" ` +
    `data-jj-source="${encodeURIComponent(source)}" data-jj-state="pending">` +
    `<div class="jj-diagram-loading">正在渲染${kind === 'flowchart' ? '流程图' : '图表'}…</div></div>`
  );
}
