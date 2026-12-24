import { CHART_CATEGORIES, CHART_TYPES, type ChartSpec } from '../chartTemplates.ts';
import { isTableSeparatorLine, splitTableRow } from './tableEditing.ts';
import { transformFencedBlocks } from '../markdownFences.ts';
import { diagramKindForFence, type DiagramKind } from './kinds.ts';
import { isFlowchartMermaidSource } from './flowchartSource.ts';

export interface DiagramTarget {
  kind: DiagramKind | 'table';
  blockStart: number;
  blockEnd: number;
  body: string;
  from: number;
  to: number;
  prefix: string;
  newline: string;
}

function lineOffsets(markdown: string) {
  const starts = [0];
  for (const match of markdown.matchAll(/\r\n?|\n/g)) starts.push(match.index + match[0].length);
  return starts;
}

/** A diagram is a complete Markdown block. Never split another fence at the source cursor. */
export function diagramInsertionOffset(markdown: string, caret: number) {
  const starts = lineOffsets(markdown);
  let offset: number | undefined;
  transformFencedBlocks(markdown, ({ startLine, endLine, eof }) => {
    if (caret <= starts[startLine]) return '';
    if (endLine !== undefined) {
      const after = starts[endLine + 1] ?? markdown.length;
      if (caret < after) offset = after;
    } else if (eof) offset = starts[startLine];
    return '';
  });
  return offset;
}

/** Keep original offsets, indentation, quote prefixes and fence markers, even with mixed line endings. */
export function diagramTargets(markdown: string) {
  const targets: DiagramTarget[] = [];
  const tables = markdown.includes('|') && markdown.includes('--');
  if (!tables && !/(?:`{3,}|~{3,})\s*(?:e?charts?|flowchart|mermaid)/i.test(markdown)) return targets;
  const starts = lineOffsets(markdown);
  const fenced = new Set<number>();
  transformFencedBlocks(markdown, ({ info, body, startLine, endLine, eof }) => {
    if (tables) for (let n = startLine; n <= (endLine ?? (eof ? starts.length : startLine)); n++) fenced.add(n);
    const kind = diagramKindForFence(info);
    if (kind && endLine !== undefined && (kind === 'chart' || isFlowchartMermaidSource(body))) {
      const from = starts[startLine + 1];
      const header = markdown.slice(starts[startLine], from);
      const prefix = header.slice(0, header.search(/`{3,}|~{3,}/));
      targets.push({ kind, body, blockStart: starts[startLine], blockEnd: starts[endLine + 1] ?? markdown.length, from, to: starts[endLine], prefix, newline: header.match(/\r\n?|\n$/)?.[0] ?? '\n' });
    }
    return '';
  });
  if (!tables) return targets;
  const lines = markdown.split(/\r\n?|\n/);
  for (let i = 0; i + 1 < lines.length; i++) {
    if (fenced.has(i) || fenced.has(i + 1) || !lines[i].includes('|') || /^(?: {4}|\t)/.test(lines[i])) continue;
    const prefix = lines[i].match(/^(?: {0,3}> ?)* */)?.[0] ?? '';
    const strip = (n: number) => lines[n].slice(prefix.length);
    if (!lines[i+1].startsWith(prefix) || !isTableSeparatorLine(strip(i+1)) ||
        splitTableRow(strip(i)).length !== splitTableRow(strip(i+1)).length) continue;
    let last = i + 1;
    while (last + 1 < lines.length && !fenced.has(last + 1) && lines[last+1].startsWith(prefix) &&
      strip(last+1).includes('|') && strip(last+1).trim().length > 1) last++;
    const from = starts[i], to = starts[last] + lines[last].length;
    const body = lines.slice(i, last + 1).map(line => line.slice(prefix.length)).join('\n');
    targets.push({ kind: 'table', body, from, to, blockStart: from, blockEnd: to, prefix,
      newline: markdown.slice(from + lines[i].length, starts[i+1]) });
    i = last;
  }
  return targets.sort((a, b) => a.from - b.from);
}

export function replaceDiagram(markdown: string, target: DiagramTarget, body: string) {
  if (target.kind === 'table') {
    return markdown.slice(0, target.from) + target.prefix + body.split('\n').join(target.newline + target.prefix) + markdown.slice(target.to);
  }
  const lines = body.split(/\r\n?|\n/).map(line => target.prefix + line + target.newline);
  return markdown.slice(0, target.from) + lines.join('') + markdown.slice(target.to);
}

/** The form consumes finite numeric series. Never reinterpret an unknown family as a sample bar chart. */
export function readChart(source: string): ChartSpec | null {
  try {
    const spec: ChartSpec = JSON.parse(source);
    if (!spec || !CHART_TYPES.includes(spec.type) || !Array.isArray(spec.series) ||
        (spec.title != null && typeof spec.title !== 'string') ||
        (spec.variant != null && typeof spec.variant !== 'string') ||
        (spec.labels != null && (!Array.isArray(spec.labels) || !spec.labels.every(l => typeof l === 'string' || Number.isFinite(l)))) ||
        (spec.links != null && (!Array.isArray(spec.links) || !spec.links.every(l => l && typeof l.source === 'string' && typeof l.target === 'string')))) return null;
    // Do not silently change custom variants or flatten tuples that cannot round-trip in this form.
    if (spec.variant && spec.variant !== 'basic' && !CHART_CATEGORIES.some(category =>
      category.subtypes.some(sub => sub.type === spec.type && sub.variant === spec.variant))) return null;
    const tupleSize = spec.type === 'boxplot' ? 5 : spec.type === 'candlestick' || spec.type === 'lines' ? 4 : 0;
    const series = spec.series.map((item, i) => {
      if (!Array.isArray(item.data) || !item.data.every(value => {
        if (!Array.isArray(value)) return !tupleSize && Number.isFinite(value);
        const validLength = spec.type === 'scatter' ? value.length === 2 || value.length === 3
          : tupleSize > 0 && value.length === tupleSize;
        return validLength && value.every(Number.isFinite);
      })) throw new Error('数据格式无法识别');
      return { ...item, name: String(item.name ?? '系列 ' + (i + 1)) };
    });
    return { ...spec, series };
  } catch {
    return null;
  }
}
