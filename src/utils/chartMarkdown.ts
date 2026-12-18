import type { ChartSpec } from './chartTemplates';

/**
 * Single source of truth for the persisted `chart` Markdown fence consumed by
 * the note preview / slide runtime. Keep the 2-space JSON and no trailing
 * newline: templates, builder insertion, canvas cards and note insertion must
 * all produce byte-identical Markdown.
 */
export function serializeChartFence(spec: ChartSpec): string {
  return '```chart\n' + JSON.stringify(spec, null, 2) + '\n```';
}
