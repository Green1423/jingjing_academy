import type { ChartSpec } from '@/utils/chartTemplates';
import { buildFlowchartBlock, type FlowchartNodeKind } from '@/utils/flowchartCatalog';

/** Serializes a chart spec as the Markdown fence consumed by MathMarkdown / ECharts. */
export function buildSlideChartMarkdown(spec: ChartSpec): string {
  return '```chart\n' + JSON.stringify(spec, null, 2) + '\n```';
}

/** Flowcharts reuse the shared catalog snippets for the six standard node kinds. */
export function buildSlideFlowchartMarkdown(kind: FlowchartNodeKind): string {
  return buildFlowchartBlock(kind);
}

const CHART_LANGUAGES = new Set(['chart', 'echarts']);
const FLOWCHART_LANGUAGES = new Set(['flowchart', 'mermaid']);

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

/** True when a text block embeds at least one chart/flowchart fence. */
export function slideMarkdownHasDiagram(markdown: string): boolean {
  return slideMarkdownDiagramKind(markdown) !== null;
}
