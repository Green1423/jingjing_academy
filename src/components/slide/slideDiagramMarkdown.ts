import type { ChartSpec } from '@/utils/chartTemplates';
import { buildFlowchartBlock, type FlowchartNodeKind } from '@/utils/flowchartCatalog';
import { serializeChartFence } from '@/utils/chartMarkdown';

/** Serializes a chart spec as the Markdown fence consumed by MathMarkdown / ECharts. */
export function buildSlideChartMarkdown(spec: ChartSpec): string {
  return serializeChartFence(spec);
}

/** Flowcharts reuse the shared catalog snippets for the six standard node kinds. */
export function buildSlideFlowchartMarkdown(kind: FlowchartNodeKind): string {
  return buildFlowchartBlock(kind);
}

const CHART_LANGUAGES = new Set(['chart', 'echarts']);
const FLOWCHART_LANGUAGES = new Set(['flowchart', 'mermaid']);
const MATHBOARD_LANGUAGES = new Set(['mathboard']);

export type SlideDiagramFenceKind = 'chart' | 'flowchart';

/** Returns the kind of the first chart/flowchart fence embedded in the markdown. */
export function slideMarkdownDiagramKind(markdown: string): SlideDiagramFenceKind | null {
  const fence = /```([^\n]*)\n[\s\S]*?```/g;
  let match: RegExpExecArray | null;
  while ((match = fence.exec(markdown)) !== null) {
    const language = match[1].trim().split(/\s+/)[0]?.toLowerCase() ?? '';
    if (CHART_LANGUAGES.has(language)) return 'chart';
    if (FLOWCHART_LANGUAGES.has(language)) return 'flowchart';
  }
  return null;
}

/**
 * True when a text block embeds at least one chart / flowchart / mathboard
 * fence. Mathboard fences count as rendered media too: Slide must not fall
 * back to drawing the raw JSON fence as text, and slot heuristics should
 * leave room for the hydrated board like they do for charts and flowcharts.
 */
export function slideMarkdownHasDiagram(markdown: string): boolean {
  if (slideMarkdownDiagramKind(markdown) !== null) return true;
  const fence = /```([^\n]*)\n/g;
  let match: RegExpExecArray | null;
  while ((match = fence.exec(markdown)) !== null) {
    const language = match[1].trim().split(/\s+/)[0]?.toLowerCase() ?? '';
    if (MATHBOARD_LANGUAGES.has(language)) return true;
  }
  return false;
}
