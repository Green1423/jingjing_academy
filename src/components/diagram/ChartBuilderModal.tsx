import React, {
  Fragment,
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Box,
  CalendarDays,
  CandlestickChart,
  ChartColumn,
  ChartColumnBig,
  ChartLine,
  ChartPie,
  ChartScatter,
  Funnel,
  Gauge,
  Globe,
  Grid3X3,
  ListTree,
  Plus,
  Radar,
  Route,
  Share2,
  SlidersHorizontal,
  Trash2,
  TreePine,
  Waves,
  Workflow,
  X,
} from 'lucide-react';
import { MarkdownNotePreview } from '@/components/MarkdownNotePreview';
import {
  CHART_CATEGORIES,
  CHART_TEMPLATES,
  findChartCategoryForSubtype,
  findChartSubtype,
  parseChartCalendarDate,
  type ChartCategoryOption,
  type ChartDatum,
  type ChartSpec,
  type ChartSubtypeOption,
  type ChartType,
} from '@/utils/chartTemplates';

export interface ChartBuilderModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInsert: (spec: ChartSpec) => void;
}

interface CategoryDraftSeries {
  id: string;
  name: string;
  values: string[];
}

interface ScatterDraftPoint {
  id: string;
  x: string;
  y: string;
}

interface ScatterDraftSeries {
  id: string;
  name: string;
  points: ScatterDraftPoint[];
}

interface CategoryDraft {
  subtypeId: string;
  title: string;
  labels: string[];
  series: CategoryDraftSeries[];
}

interface ScatterDraft {
  subtypeId: string;
  title: string;
  series: ScatterDraftSeries[];
}

interface MatrixDraftSeries {
  id: string;
  name: string;
  /** `cells[row][field]` as the user typed them. */
  cells: string[][];
}

interface MatrixDraft {
  subtypeId: string;
  title: string;
  labels: string[];
  series: MatrixDraftSeries[];
}

interface NetworkNodeDraft {
  id: string;
  name: string;
  /** Optional node weight (graph symbol size); kept while switching graph <-> sankey. */
  value: string;
}

interface NetworkLinkDraft {
  id: string;
  /** Node ids (not names) so renaming a node never breaks its links. */
  sourceId: string;
  targetId: string;
  value: string;
}

interface NetworkDraft {
  subtypeId: string;
  title: string;
  nodes: NetworkNodeDraft[];
  links: NetworkLinkDraft[];
}

type ChartDraft = CategoryDraft | ScatterDraft | MatrixDraft | NetworkDraft;
type DraftShape = 'category' | 'scatter' | 'matrix' | 'network';

interface MatrixFieldDef {
  label: string;
  hint: string;
}

const CANDLESTICK_FIELDS: MatrixFieldDef[] = [
  { label: '开盘', hint: '开盘价' },
  { label: '收盘', hint: '收盘价' },
  { label: '最低', hint: '最低价' },
  { label: '最高', hint: '最高价' },
];

const BOXPLOT_FIELDS: MatrixFieldDef[] = [
  { label: '最小值', hint: '最小值' },
  { label: '下四分位', hint: '下四分位数 Q1' },
  { label: '中位数', hint: '中位数' },
  { label: '上四分位', hint: '上四分位数 Q3' },
  { label: '最大值', hint: '最大值' },
];

const LINES_FIELDS: MatrixFieldDef[] = [
  { label: '起点X', hint: '路径起点 X 坐标' },
  { label: '起点Y', hint: '路径起点 Y 坐标' },
  { label: '终点X', hint: '路径终点 X 坐标' },
  { label: '终点Y', hint: '路径终点 Y 坐标' },
];

function matrixFieldsForType(type: ChartType): MatrixFieldDef[] {
  if (type === 'lines') return LINES_FIELDS;
  return type === 'candlestick' ? CANDLESTICK_FIELDS : BOXPLOT_FIELDS;
}

function shapeForType(type: ChartType): DraftShape {
  if (type === 'scatter') return 'scatter';
  if (type === 'candlestick' || type === 'boxplot' || type === 'lines') return 'matrix';
  if (type === 'graph' || type === 'sankey') return 'network';
  return 'category';
}

function shapeForDraft(draft: ChartDraft): DraftShape {
  return shapeForType(findChartSubtype(draft.subtypeId).type);
}

function isCategoryDraft(draft: ChartDraft): draft is CategoryDraft {
  return shapeForDraft(draft) === 'category';
}

function isScatterDraft(draft: ChartDraft): draft is ScatterDraft {
  return shapeForDraft(draft) === 'scatter';
}

function isMatrixDraft(draft: ChartDraft): draft is MatrixDraft {
  return shapeForDraft(draft) === 'matrix';
}

function isNetworkDraft(draft: ChartDraft): draft is NetworkDraft {
  return shapeForDraft(draft) === 'network';
}

function isFirstSeriesOnly(subtype: ChartSubtypeOption): boolean {
  if (subtype.type === 'pie' && subtype.variant === 'nested') return false;
  if (subtype.type === 'funnel' && subtype.variant === 'compare') return false;
  if (subtype.type === 'line' && subtype.variant === 'confidenceBand') return true;
  if (subtype.type === 'bar' && subtype.variant === 'staggerNegative') return true;
  if (subtype.type === 'custom' && subtype.variant === 'histogram') return true;
  return (
    FIRST_SERIES_ONLY.has(subtype.type) ||
    (subtype.type === 'bar' && subtype.variant === 'waterfall')
  );
}

const CATEGORY_ICONS: Record<string, typeof ChartColumn> = {
  bar: ChartColumn,
  line: ChartLine,
  pie: ChartPie,
  scatter: ChartScatter,
  candlestick: CandlestickChart,
  boxplot: Box,
  radar: Radar,
  gauge: Gauge,
  funnel: Funnel,
  heatmap: Grid3X3,
  hierarchy: TreePine,
  graph: Share2,
  sankey: Workflow,
  tree: ListTree,
  parallel: SlidersHorizontal,
  calendar: CalendarDays,
  river: Waves,
  lines: Route,
  map: Globe,
  custom: ChartColumnBig,
};

/** Types that read only the first series; the extra series are kept for switching back. */
const FIRST_SERIES_ONLY = new Set([
  'pie',
  'gauge',
  'funnel',
  'treemap',
  'sunburst',
  'tree',
  'calendar',
  'map',
]);
const NON_NEGATIVE_TYPES = new Set([
  'pie',
  'funnel',
  'treemap',
  'sunburst',
  'themeRiver',
  'tree',
]);

const INPUT_CELL_CLASS =
  'w-full min-w-0 rounded-lg border bg-[var(--md-sys-color-surface-container)] px-2 py-1.5 text-jj-12 text-[var(--md-sys-color-on-surface)] outline-none transition-colors placeholder:text-[var(--md-sys-color-on-surface-variant)] focus:border-[var(--md-sys-color-primary)]';
const INPUT_VALID_BORDER = 'border-[var(--md-sys-color-outline-variant)]';
const INPUT_INVALID_BORDER =
  'border-[var(--md-sys-color-tertiary)] bg-[var(--md-sys-color-tertiary-container)]';
const TEXT_FIELD_CLASS =
  'w-full min-w-0 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-3 py-2 text-jj-12 text-[var(--md-sys-color-on-surface)] outline-none transition-colors placeholder:text-[var(--md-sys-color-on-surface-variant)] focus:border-[var(--md-sys-color-primary)]';
const SERIES_NAME_CLASS =
  'w-full min-w-0 rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-jj-11 font-medium text-[var(--md-sys-color-on-surface)] outline-none transition-colors placeholder:text-[var(--md-sys-color-on-surface-variant)] hover:border-[var(--md-sys-color-outline-variant)] focus:border-[var(--md-sys-color-primary)] focus:bg-[var(--md-sys-color-surface-container)]';
const ADD_BUTTON_CLASS =
  'inline-flex items-center gap-1 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-2.5 py-1 text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]';
const DELETE_BUTTON_CLASS =
  'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-tertiary)] disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-[var(--md-sys-color-on-surface-variant)]';

let draftIdCounter = 0;

function nextDraftId(prefix: string): string {
  draftIdCounter += 1;
  return `${prefix}-${draftIdCounter}`;
}

function emptyPoint(): ScatterDraftPoint {
  return { id: nextDraftId('point'), x: '', y: '' };
}

function subtypeForSpec(spec: ChartSpec): string {
  if (spec.type === 'area') return 'line-area';
  const normalizedVariant = spec.variant ?? 'basic';
  for (const category of CHART_CATEGORIES) {
    const found = category.subtypes.find(
      (subtype) => subtype.type === spec.type && (subtype.variant ?? 'basic') === normalizedVariant,
    );
    if (found) return found.id;
  }
  for (const category of CHART_CATEGORIES) {
    const found = category.subtypes.find((subtype) => subtype.type === spec.type);
    if (found) return found.id;
  }
  return 'bar-basic';
}

function draftFromSpec(spec: ChartSpec): ChartDraft {
  const subtypeId = subtypeForSpec(spec);
  const subtype = findChartSubtype(subtypeId);
  const title = spec.title ?? '';
  const shape = shapeForType(subtype.type);
  if (shape === 'scatter') {
    const series: ScatterDraftSeries[] = spec.series.map((item) => {
      const points = (Array.isArray(item.data) ? item.data : []).map((value) => {
        if (Array.isArray(value)) {
          return {
            id: nextDraftId('point'),
            x: String(value[0] ?? ''),
            y: String(value[1] ?? ''),
          };
        }
        return {
          id: nextDraftId('point'),
          x: '',
          y: String(value ?? ''),
        };
      });
      return {
        id: nextDraftId('series'),
        name: item.name,
        points: points.length > 0 ? points : [emptyPoint()],
      };
    });
    return {
      subtypeId,
      title,
      series:
        series.length > 0
          ? series
          : [{ id: nextDraftId('series'), name: '系列 1', points: [emptyPoint()] }],
    };
  }

  if (shape === 'matrix') {
    const fields = matrixFieldsForType(subtype.type);
    const rawLabels = Array.isArray(spec.labels)
      ? spec.labels.map((label) => String(label ?? ''))
      : [];
    const rawSeries = Array.isArray(spec.series) ? spec.series : [];
    const rowCount = Math.max(
      1,
      rawLabels.length,
      ...rawSeries.map((item) => (Array.isArray(item.data) ? item.data.length : 0)),
    );
    const labels = Array.from({ length: rowCount }, (_, index) => rawLabels[index] ?? '');
    const series: MatrixDraftSeries[] = rawSeries.map((item) => ({
      id: nextDraftId('series'),
      name: item.name ?? '',
      cells: Array.from({ length: rowCount }, (_, rowIndex) => {
        const value = item.data[rowIndex];
        return fields.map((_, fieldIndex) =>
          Array.isArray(value) ? String(value[fieldIndex] ?? '') : '',
        );
      }),
    }));
    return {
      subtypeId,
      title,
      labels,
      series:
        series.length > 0
          ? series
          : [emptyMatrixSeries(rowCount, fields.length, '系列 1')],
    };
  }

  if (shape === 'network') {
    const rawLabels = Array.isArray(spec.labels)
      ? spec.labels.map((label) => String(label ?? ''))
      : [];
    const rawSeries = Array.isArray(spec.series) ? spec.series : [];
    const nodes: NetworkNodeDraft[] = [];
    const nodeByName = new Map<string, NetworkNodeDraft>();
    const addNode = (rawName: string, value = ''): NetworkNodeDraft | null => {
      const name = rawName.trim();
      if (!name) return null;
      const existing = nodeByName.get(name);
      if (existing) return existing;
      const node: NetworkNodeDraft = { id: nextDraftId('node'), name, value };
      nodes.push(node);
      nodeByName.set(name, node);
      return node;
    };
    rawLabels.forEach((label, index) => {
      const value = rawSeries[0]?.data?.[index];
      addNode(label, typeof value === 'number' && Number.isFinite(value) ? String(value) : '');
    });
    const links: NetworkLinkDraft[] = [];
    for (const link of Array.isArray(spec.links) ? spec.links : []) {
      if (!link) continue;
      const source = addNode(String(link.source ?? ''));
      const target = addNode(String(link.target ?? ''));
      if (!source || !target) continue;
      links.push({
        id: nextDraftId('link'),
        sourceId: source.id,
        targetId: target.id,
        value:
          typeof link.value === 'number' && Number.isFinite(link.value) ? String(link.value) : '',
      });
    }
    if (nodes.length === 0) return defaultNetworkDraft(subtypeId, subtype.type, title);
    return { subtypeId, title, nodes, links };
  }

  const rawLabels = Array.isArray(spec.labels) ? spec.labels.map((label) => String(label ?? '')) : [];
  const rawSeries = Array.isArray(spec.series) ? spec.series : [];
  const rowCount = Math.max(
    1,
    rawLabels.length,
    ...rawSeries.map((item) => (Array.isArray(item.data) ? item.data.length : 0)),
  );
  const labels = Array.from({ length: rowCount }, (_, index) => rawLabels[index] ?? '');
  const series: CategoryDraftSeries[] = rawSeries.map((item) => ({
    id: nextDraftId('series'),
    name: item.name ?? '',
    values: Array.from({ length: rowCount }, (_, index) => {
      const value = item.data[index];
      if (Array.isArray(value)) return String(value[1] ?? '');
      return typeof value === 'number' ? String(value) : '';
    }),
  }));
  return {
    subtypeId,
    title,
    labels,
    series:
      series.length > 0
        ? series
        : [
            {
              id: nextDraftId('series'),
              name: '系列 1',
              values: labels.map(() => ''),
            },
          ],
  };
}

function emptyMatrixSeries(rowCount: number, fieldCount: number, name: string): MatrixDraftSeries {
  return {
    id: nextDraftId('series'),
    name,
    cells: Array.from({ length: rowCount }, () =>
      Array.from({ length: fieldCount }, () => ''),
    ),
  };
}

/** Fixed sample dates (a Monday in March 2026) so snapshots stay deterministic. */
function defaultCalendarDates(count: number): string[] {
  const start = Date.UTC(2026, 2, 2);
  return Array.from({ length: count }, (_, index) =>
    new Date(start + index * 86400000).toISOString().slice(0, 10),
  );
}

function roundNumber(value: number, digits = 4): number {
  return Number(value.toFixed(digits));
}

function formatDerivedNumber(value: number): string {
  return String(roundNumber(value));
}

function matrixVectorFromScalar(type: ChartType, value: number): number[] {
  if (type === 'candlestick') {
    const step = Math.max(0.05, Math.abs(value) * 0.03);
    return [value, value + step, value - step, value + step * 2].map((item) =>
      roundNumber(item),
    );
  }
  const step = Math.max(0.05, Math.abs(value) * 0.05);
  return [value - step * 2, value - step, value, value + step, value + step * 2].map((item) =>
    roundNumber(item),
  );
}

function defaultNetworkDraft(
  subtypeId: string,
  networkType: ChartType,
  title: string,
): NetworkDraft {
  const build = (
    nodeSeeds: Array<{ name: string; value: string }>,
    edgeSeeds: Array<{ source: number; target: number; value: string }>,
  ): NetworkDraft => {
    const nodes: NetworkNodeDraft[] = nodeSeeds.map((seed) => ({
      id: nextDraftId('node'),
      name: seed.name,
      value: seed.value,
    }));
    const links: NetworkLinkDraft[] = edgeSeeds.map((edge) => ({
      id: nextDraftId('link'),
      sourceId: nodes[edge.source].id,
      targetId: nodes[edge.target].id,
      value: edge.value,
    }));
    return { subtypeId, title, nodes, links };
  };
  if (networkType === 'sankey') {
    return build(
      [
        { name: '预习', value: '' },
        { name: '课堂', value: '' },
        { name: '复习', value: '' },
        { name: '练习', value: '' },
      ],
      [
        { source: 0, target: 1, value: '8' },
        { source: 1, target: 2, value: '6' },
        { source: 1, target: 3, value: '2' },
        { source: 2, target: 3, value: '5' },
      ],
    );
  }
  return build(
    [
      { name: '函数', value: '6' },
      { name: '方程', value: '4' },
      { name: '不等式', value: '3' },
      { name: '图像', value: '2' },
    ],
    [
      { source: 0, target: 1, value: '5' },
      { source: 0, target: 3, value: '4' },
      { source: 1, target: 2, value: '3' },
      { source: 3, target: 2, value: '2' },
      { source: 1, target: 3, value: '1' },
    ],
  );
}

function categoryToScatter(draft: CategoryDraft, nextSubtypeId: string): ScatterDraft {
  const rowCount = Math.max(1, draft.labels.length);
  return {
    subtypeId: nextSubtypeId,
    title: draft.title,
    series: draft.series.map((series) => ({
      id: nextDraftId('series'),
      name: series.name,
      points: Array.from({ length: rowCount }, (_, index) => ({
        id: nextDraftId('point'),
        x: String(index + 1),
        y: series.values[index] ?? '',
      })),
    })),
  };
}

function scatterToCategory(draft: ScatterDraft, nextSubtypeId: string): CategoryDraft {
  const rowCount = Math.max(1, ...draft.series.map((series) => series.points.length));
  const firstPoints = draft.series[0]?.points ?? [];
  const labels = Array.from({ length: rowCount }, (_, index) => {
    const x = firstPoints[index]?.x.trim() ?? '';
    return x || `点 ${index + 1}`;
  });
  return {
    subtypeId: nextSubtypeId,
    title: draft.title,
    labels,
    series: draft.series.map((series) => ({
      id: nextDraftId('series'),
      name: series.name,
      values: Array.from({ length: rowCount }, (_, index) => series.points[index]?.y ?? ''),
    })),
  };
}

function categoryToMatrix(
  draft: CategoryDraft,
  nextSubtypeId: string,
  nextType: ChartType,
): MatrixDraft {
  const fields = matrixFieldsForType(nextType);
  const labels = draft.labels.length > 0 ? [...draft.labels] : [''];
  const series: MatrixDraftSeries[] = draft.series.map((item) => ({
    id: nextDraftId('series'),
    name: item.name,
    cells: labels.map((_, rowIndex) => {
      const raw = (item.values[rowIndex] ?? '').trim();
      if (raw === '') return fields.map(() => '');
      const numeric = Number(raw);
      if (!Number.isFinite(numeric)) return fields.map(() => '');
      if (nextType === 'lines') {
        // Chain the category values into a continuous route: the previous
        // value becomes the next start Y, starting from the origin.
        const previousRaw = rowIndex === 0 ? '' : (item.values[rowIndex - 1] ?? '').trim();
        const previous =
          rowIndex > 0 && previousRaw !== '' && Number.isFinite(Number(previousRaw))
            ? Number(previousRaw)
            : 0;
        return [
          String(rowIndex),
          formatDerivedNumber(previous),
          String(rowIndex + 1),
          formatDerivedNumber(numeric),
        ];
      }
      return matrixVectorFromScalar(nextType, numeric).map((value) =>
        formatDerivedNumber(value),
      );
    }),
  }));
  return {
    subtypeId: nextSubtypeId,
    title: draft.title,
    labels,
    series:
      series.length > 0
        ? series
        : [emptyMatrixSeries(labels.length, fields.length, '系列 1')],
  };
}

function matrixToCategory(draft: MatrixDraft, nextSubtypeId: string): CategoryDraft {
  const sourceType = findChartSubtype(draft.subtypeId).type;
  const representativeIndex = sourceType === 'lines' ? 3 : sourceType === 'candlestick' ? 1 : 2;
  const labels = draft.labels.length > 0 ? [...draft.labels] : [''];
  return {
    subtypeId: nextSubtypeId,
    title: draft.title,
    labels,
    series: draft.series.map((item) => ({
      id: nextDraftId('series'),
      name: item.name,
      values: labels.map((_, rowIndex) => item.cells[rowIndex]?.[representativeIndex] ?? ''),
    })),
  };
}

function matrixToMatrix(
  draft: MatrixDraft,
  nextSubtypeId: string,
  nextType: ChartType,
): MatrixDraft {
  const sourceType = findChartSubtype(draft.subtypeId).type;
  const sourceFieldCount = matrixFieldsForType(sourceType).length;
  const targetFieldCount = matrixFieldsForType(nextType).length;
  const labels = draft.labels.length > 0 ? [...draft.labels] : [''];
  const series: MatrixDraftSeries[] = draft.series.map((item) => ({
    id: nextDraftId('series'),
    name: item.name,
    cells: labels.map((_, rowIndex) => {
      const raw = Array.from({ length: sourceFieldCount }, (__, index) =>
        String(item.cells[rowIndex]?.[index] ?? '').trim(),
      );
      if (raw.some((cell) => cell === '' || !Number.isFinite(Number(cell)))) {
        return Array.from({ length: targetFieldCount }, () => '');
      }
      const nums = raw.map(Number);
      let vector: number[];
      if (sourceType === 'candlestick' && nextType === 'boxplot') {
        const [open, close, low, high] = nums;
        vector = [low, Math.min(open, close), (open + close) / 2, Math.max(open, close), high];
      } else if (sourceType === 'boxplot' && nextType === 'candlestick') {
        const [min, q1, , q3, max] = nums;
        vector = [q1, q3, min, max];
      } else if (sourceType === 'lines' && nextType === 'candlestick') {
        const [, startY, , endY] = nums;
        vector = [startY, endY, Math.min(startY, endY), Math.max(startY, endY)];
      } else if (sourceType === 'lines' && nextType === 'boxplot') {
        const startY = nums[1];
        const endY = nums[3];
        const low = Math.min(startY, endY);
        const high = Math.max(startY, endY);
        vector = [
          low,
          low + (high - low) * 0.25,
          (low + high) / 2,
          low + (high - low) * 0.75,
          high,
        ];
      } else {
        vector = nums;
      }
      return vector.slice(0, targetFieldCount).map((value) => formatDerivedNumber(value));
    }),
  }));
  return {
    subtypeId: nextSubtypeId,
    title: draft.title,
    labels,
    series:
      series.length > 0
        ? series
        : [emptyMatrixSeries(labels.length, targetFieldCount, '系列 1')],
  };
}

function categoryToNetwork(
  draft: CategoryDraft,
  nextSubtypeId: string,
  nextType: ChartType,
): NetworkDraft {
  const nodes: NetworkNodeDraft[] = [];
  const indexByName = new Map<string, number>();
  const rowByName = new Map<string, number>();
  draft.labels.forEach((label, rowIndex) => {
    const name = label.trim();
    if (!name || indexByName.has(name)) return;
    indexByName.set(name, nodes.length);
    rowByName.set(name, rowIndex);
    const raw = (draft.series[0]?.values[rowIndex] ?? '').trim();
    const numeric = Number(raw);
    nodes.push({
      id: nextDraftId('node'),
      name,
      value: raw !== '' && Number.isFinite(numeric) ? raw : '',
    });
  });
  if (nodes.length < 2) return defaultNetworkDraft(nextSubtypeId, nextType, draft.title);
  const links: NetworkLinkDraft[] = [];
  for (let index = 0; index < nodes.length - 1; index += 1) {
    const target = nodes[index + 1];
    const sourceRow = rowByName.get(target.name) ?? index + 1;
    const raw = (draft.series[0]?.values[sourceRow] ?? '').trim();
    const numeric = Number(raw);
    links.push({
      id: nextDraftId('link'),
      sourceId: nodes[index].id,
      targetId: target.id,
      value: raw !== '' && Number.isFinite(numeric) && numeric > 0 ? formatDerivedNumber(numeric) : '1',
    });
  }
  return { subtypeId: nextSubtypeId, title: draft.title, nodes, links };
}

function networkToCategory(draft: NetworkDraft, nextSubtypeId: string): CategoryDraft {
  const nodes =
    draft.nodes.length > 0 ? draft.nodes : [{ id: 'empty', name: '', value: '' }];
  return {
    subtypeId: nextSubtypeId,
    title: draft.title,
    labels: nodes.map((node) => node.name),
    series: [
      {
        id: nextDraftId('series'),
        name: '数值',
        values: nodes.map((node) => node.value),
      },
    ],
  };
}

function toCategoryDraft(draft: ChartDraft): CategoryDraft {
  if (isCategoryDraft(draft)) return draft;
  if (isScatterDraft(draft)) return scatterToCategory(draft, draft.subtypeId);
  if (isMatrixDraft(draft)) return matrixToCategory(draft, draft.subtypeId);
  return networkToCategory(draft, draft.subtypeId);
}

const DEFAULT_MAP_LABELS = [
  'China',
  'United States',
  'India',
  'Brazil',
  'Russia',
  'Japan',
  'Germany',
  'United Kingdom',
  'France',
  'Australia',
];
const DEFAULT_MAP_VALUES = ['88', '92', '76', '64', '58', '81', '70', '66', '68', '54'];

function defaultMapDraft(nextSubtypeId: string, title: string): CategoryDraft {
  return {
    subtypeId: nextSubtypeId,
    title,
    labels: [...DEFAULT_MAP_LABELS],
    series: [{ id: nextDraftId('series'), name: '数值', values: [...DEFAULT_MAP_VALUES] }],
  };
}

function categoryToShapeDraft(
  categoryDraft: CategoryDraft,
  nextSubtypeId: string,
  nextType: ChartType,
): ChartDraft {
  if (nextType === 'map') return defaultMapDraft(nextSubtypeId, categoryDraft.title);
  const shape = shapeForType(nextType);
  if (shape === 'scatter') return categoryToScatter(categoryDraft, nextSubtypeId);
  if (shape === 'matrix') return categoryToMatrix(categoryDraft, nextSubtypeId, nextType);
  if (shape === 'network') return categoryToNetwork(categoryDraft, nextSubtypeId, nextType);
  if (
    nextType === 'calendar' &&
    !categoryDraft.labels.some((label) => parseChartCalendarDate(label))
  ) {
    return {
      ...categoryDraft,
      subtypeId: nextSubtypeId,
      labels: defaultCalendarDates(Math.max(1, categoryDraft.labels.length)),
    };
  }
  return { ...categoryDraft, subtypeId: nextSubtypeId };
}

const MULTI_SERIES_VARIANT_KEYS = new Set([
  'line:dualAxis',
  'line:bump',
  'line:stack',
  'bar:mixedLineBar',
  'bar:multipleYAxes',
  'bar:stackNormalization',
  'bar:stackRounded',
  'pie:nested',
  'funnel:compare',
  'radar:multiple',
  'custom:gantt',
]);

/**
 * Several styles compare at least two series (dual axis, bump ranks, nested
 * pies, compared funnels, mixed bars ...). Switching into one from a
 * single-series draft adds a derived second sample so the preview is
 * immediately valid; later deleting it is still validated.
 */
function ensureMultiSeries(
  draft: ChartDraft,
  nextSubtype: ChartSubtypeOption,
): ChartDraft {
  if (
    !isCategoryDraft(draft) ||
    draft.series.length >= 2 ||
    !MULTI_SERIES_VARIANT_KEYS.has(`${nextSubtype.type}:${nextSubtype.variant ?? 'basic'}`)
  ) {
    return draft;
  }
  const first = draft.series[0];
  const rawValues = draft.labels.map((_, index) => {
    const raw = (first?.values[index] ?? '').trim();
    if (raw === '') return null;
    const numeric = Number(raw);
    return Number.isFinite(numeric) ? numeric : null;
  });
  let values: string[];
  if (nextSubtype.type === 'line' && nextSubtype.variant === 'bump') {
    // Mirror around min+max so the derived sample actually swaps ranks.
    const finiteValues = rawValues.filter((value): value is number => value !== null);
    const mirror = finiteValues.length > 0
      ? Math.min(...finiteValues) + Math.max(...finiteValues)
      : 0;
    values = rawValues.map((value) =>
      value === null ? '' : String(roundNumber(mirror - value)),
    );
  } else {
    values = rawValues.map((value) =>
      value === null ? '' : String(roundNumber(value * 0.8)),
    );
  }
  return {
    ...draft,
    series: [
      ...draft.series,
      { id: nextDraftId('series'), name: '系列 2', values },
    ],
  };
}

function switchSubtype(draft: ChartDraft, nextSubtypeId: string): ChartDraft {
  if (draft.subtypeId === nextSubtypeId) return draft;
  const nextSubtype = findChartSubtype(nextSubtypeId);
  const currentType = findChartSubtype(draft.subtypeId).type;
  const currentShape = shapeForType(currentType);
  const nextShape = shapeForType(nextSubtype.type);
  if (currentShape === nextShape) {
    if (
      nextShape === 'matrix' &&
      currentType !== nextSubtype.type &&
      (matrixFieldsForType(currentType).length !== matrixFieldsForType(nextSubtype.type).length ||
        currentType === 'lines' ||
        nextSubtype.type === 'lines')
    ) {
      return ensureMultiSeries(
        matrixToMatrix(draft as MatrixDraft, nextSubtypeId, nextSubtype.type),
        nextSubtype,
      );
    }
    if (nextSubtype.type === 'map' && currentType !== 'map' && isCategoryDraft(draft)) {
      return defaultMapDraft(nextSubtypeId, draft.title);
    }
    if (nextSubtype.type === 'calendar' && isCategoryDraft(draft)) {
      if (!draft.labels.some((label) => parseChartCalendarDate(label))) {
        return ensureMultiSeries(
          {
            ...draft,
            subtypeId: nextSubtypeId,
            labels: defaultCalendarDates(Math.max(1, draft.labels.length)),
          },
          nextSubtype,
        );
      }
    }
    return ensureMultiSeries({ ...draft, subtypeId: nextSubtypeId }, nextSubtype);
  }
  const categoryDraft = toCategoryDraft(draft);
  return ensureMultiSeries(
    categoryToShapeDraft(categoryDraft, nextSubtypeId, nextSubtype.type),
    nextSubtype,
  );
}

interface DraftValidation {
  spec: ChartSpec | null;
  invalidValueCount: number;
  incompleteCount: number;
  invalidDateCount?: number;
  message?: string;
}

function matrixRelationRule(type: ChartType): string {
  return type === 'candlestick'
    ? 'K线图每行需满足：最低 ≤ 开盘、收盘 ≤ 最高。'
    : '箱线图每行需满足：最小值 ≤ 下四分位 ≤ 中位数 ≤ 上四分位 ≤ 最大值。';
}

/** A complete numeric matrix row that breaks the tuple's ordering rules. */
function matrixRelationInvalid(type: ChartType, rawCells: string[]): boolean {
  if (rawCells.some((cell) => cell.trim() === '' || !Number.isFinite(Number(cell.trim())))) {
    return false;
  }
  const nums = rawCells.map((cell) => Number(cell.trim()));
  if (type === 'candlestick') {
    const [open, close, low, high] = nums;
    return low > Math.min(open, close) || high < Math.max(open, close);
  }
  if (type !== 'boxplot') return false;
  for (let index = 1; index < nums.length; index += 1) {
    if (nums[index] < nums[index - 1]) return true;
  }
  return false;
}

function networkLinksHaveCycle(
  links: Array<{ source: string; target: string }>,
): boolean {
  const adjacency = new Map<string, string[]>();
  for (const link of links) {
    const next = adjacency.get(link.source);
    if (next) next.push(link.target);
    else adjacency.set(link.source, [link.target]);
  }
  const state = new Map<string, 1 | 2>();
  const visit = (node: string): boolean => {
    const current = state.get(node);
    if (current === 1) return true;
    if (current === 2) return false;
    state.set(node, 1);
    for (const next of adjacency.get(node) ?? []) {
      if (visit(next)) return true;
    }
    state.set(node, 2);
    return false;
  };
  for (const node of adjacency.keys()) {
    if (visit(node)) return true;
  }
  return false;
}

function validateDraft(
  draft: ChartDraft,
  gaugeMinRaw: string,
  gaugeMaxRaw: string,
): DraftValidation {
  const subtype = findChartSubtype(draft.subtypeId);
  const title = draft.title.trim();

  if (subtype.type === 'scatter') {
    const scatterDraft = draft as ScatterDraft;
    let invalidValueCount = 0;
    let incompleteCount = 0;
    const series: ChartSpec['series'] = [];
    scatterDraft.series.forEach((item, seriesIndex) => {
      const data: Array<[number, number]> = [];
      item.points.forEach((point) => {
        const rawX = point.x.trim();
        const rawY = point.y.trim();
        const xInvalid = rawX !== '' && !Number.isFinite(Number(rawX));
        const yInvalid = rawY !== '' && !Number.isFinite(Number(rawY));
        if (xInvalid) invalidValueCount += 1;
        if (yInvalid) invalidValueCount += 1;
        if (xInvalid || yInvalid) return;
        if (rawX === '' || rawY === '') {
          incompleteCount += 1;
          return;
        }
        data.push([Number(rawX), Number(rawY)]);
      });
      if (data.length > 0) {
        series.push({
          name: item.name.trim() || `系列 ${seriesIndex + 1}`,
          data,
        });
      }
    });
    if (series.length === 0) {
      return { spec: null, invalidValueCount, incompleteCount };
    }
    const spec: ChartSpec = {
      type: 'scatter',
      series,
      ...(subtype.variant ? { variant: subtype.variant } : {}),
    };
    if (title) spec.title = title;
    return { spec, invalidValueCount, incompleteCount };
  }

  if (shapeForType(subtype.type) === 'matrix') {
    const matrixDraft = draft as MatrixDraft;
    const fields = matrixFieldsForType(subtype.type);
    const isLines = subtype.type === 'lines';
    let invalidValueCount = 0;
    let incompleteCount = 0;
    let relationIssue = false;
    const labels: string[] = [];
    const rowsBySeries: number[][][] = matrixDraft.series.map(() => []);
    matrixDraft.labels.forEach((label, rowIndex) => {
      if (!isLines && label.trim() === '') {
        incompleteCount += 1;
        return;
      }
      let hasInvalid = false;
      let hasMissing = false;
      const rowVectors: number[][] = [];
      matrixDraft.series.forEach((item) => {
        const rawCells = fields.map((_, fieldIndex) =>
          String(item.cells[rowIndex]?.[fieldIndex] ?? '').trim(),
        );
        if (rawCells.some((cell) => cell !== '' && !Number.isFinite(Number(cell)))) {
          hasInvalid = true;
          invalidValueCount += 1;
          return;
        }
        if (rawCells.some((cell) => cell === '')) {
          hasMissing = true;
          return;
        }
        if (matrixRelationInvalid(subtype.type, rawCells)) {
          hasInvalid = true;
          invalidValueCount += 1;
          relationIssue = true;
          return;
        }
        rowVectors.push(rawCells.map(Number));
      });
      if (hasInvalid) return;
      if (hasMissing || rowVectors.length !== matrixDraft.series.length) {
        incompleteCount += 1;
        return;
      }
      labels.push(label.trim());
      rowVectors.forEach((vector, seriesIndex) => rowsBySeries[seriesIndex].push(vector));
    });
    const relationMessage = relationIssue ? matrixRelationRule(subtype.type) : undefined;
    if (labels.length === 0 || matrixDraft.series.length === 0) {
      return {
        spec: null,
        invalidValueCount,
        incompleteCount,
        ...(relationMessage ? { message: relationMessage } : {}),
      };
    }
    const spec: ChartSpec = {
      type: subtype.type,
      labels,
      series: matrixDraft.series.map((item, seriesIndex) => ({
        name: item.name.trim() || `系列 ${seriesIndex + 1}`,
        data: rowsBySeries[seriesIndex].map((vector) => vector as unknown as ChartDatum),
      })),
    };
    if (title) spec.title = title;
    if (subtype.variant) spec.variant = subtype.variant;
    return {
      spec,
      invalidValueCount,
      incompleteCount,
      ...(relationMessage ? { message: relationMessage } : {}),
    };
  }

  if (shapeForType(subtype.type) === 'network') {
    const networkDraft = draft as NetworkDraft;
    const isSankey = subtype.type === 'sankey';
    let invalidValueCount = 0;
    let incompleteCount = 0;
    const uniqueNodes: Array<{ id: string; name: string; value: string }> = [];
    const nameById = new Map<string, string>();
    const seenNames = new Map<string, number>();
    networkDraft.nodes.forEach((node) => {
      const name = node.name.trim();
      if (!name) return;
      const count = seenNames.get(name) ?? 0;
      seenNames.set(name, count + 1);
      if (count === 0) {
        uniqueNodes.push({ id: node.id, name, value: node.value });
        nameById.set(node.id, name);
      }
    });
    const duplicateNames = [...seenNames.entries()]
      .filter(([, count]) => count > 1)
      .map(([name]) => name);
    if (duplicateNames.length > 0) {
      return {
        spec: null,
        invalidValueCount,
        incompleteCount,
        message: `节点名称不能重复：${duplicateNames.slice(0, 3).join('、')}`,
      };
    }
    if (uniqueNodes.length === 0) {
      return {
        spec: null,
        invalidValueCount,
        incompleteCount,
        message: '请至少填写一个节点名称。',
      };
    }
    const nodeValueByName = new Map<string, number>();
    if (!isSankey) {
      uniqueNodes.forEach((node) => {
        const raw = node.value.trim();
        if (raw === '') return;
        const numeric = Number(raw);
        if (!Number.isFinite(numeric)) {
          invalidValueCount += 1;
          return;
        }
        nodeValueByName.set(node.name, numeric);
      });
    }
    const validLinks: Array<{ source: string; target: string; value?: number }> = [];
    networkDraft.links.forEach((link) => {
      const source = nameById.get(link.sourceId) ?? '';
      const target = nameById.get(link.targetId) ?? '';
      if (!source || !target) {
        incompleteCount += 1;
        return;
      }
      const raw = link.value.trim();
      if (raw === '') {
        if (isSankey) {
          incompleteCount += 1;
          return;
        }
        validLinks.push({ source, target });
        return;
      }
      const numeric = Number(raw);
      if (!Number.isFinite(numeric) || (isSankey && numeric <= 0)) {
        invalidValueCount += 1;
        return;
      }
      validLinks.push({ source, target, value: numeric });
    });
    if (isSankey) {
      if (validLinks.length === 0) {
        return {
          spec: null,
          invalidValueCount,
          incompleteCount,
          message: '桑基图至少需要一条有效的链接（起点 → 终点，流量需大于 0）。',
        };
      }
      if (networkLinksHaveCycle(validLinks)) {
        return {
          spec: null,
          invalidValueCount,
          incompleteCount,
          message: '桑基图的链接不能形成循环（需为有向无环图）。',
        };
      }
    }
    const spec: ChartSpec = {
      type: subtype.type,
      labels: uniqueNodes.map((node) => node.name),
      series: [
        {
          name: isSankey ? '流量' : '节点数值',
          data: isSankey
            ? uniqueNodes.map(() => 0)
            : uniqueNodes.map((node) => nodeValueByName.get(node.name) ?? 0),
        },
      ],
      links: validLinks,
    };
    if (title) spec.title = title;
    if (subtype.variant) spec.variant = subtype.variant;
    return { spec, invalidValueCount, incompleteCount };
  }

  if (subtype.type === 'gauge') {
    const gaugeDraft = draft as CategoryDraft;
    let invalidValueCount = 0;
    let incompleteCount = 0;
    const rawValue = gaugeDraft.series[0]?.values[0]?.trim() ?? '';
    const minTrimmed = gaugeMinRaw.trim();
    const maxTrimmed = gaugeMaxRaw.trim();
    const checkValue = (raw: string) => {
      if (raw === '') {
        incompleteCount += 1;
        return null;
      }
      const numeric = Number(raw);
      if (!Number.isFinite(numeric)) {
        invalidValueCount += 1;
        return null;
      }
      return numeric;
    };
    const value = checkValue(rawValue);
    const min = checkValue(minTrimmed);
    const max = checkValue(maxTrimmed);
    if (value === null || min === null || max === null) {
      return {
        spec: null,
        invalidValueCount,
        incompleteCount,
        message: '请填写有效的当前值、最小值与最大值。',
      };
    }
    if (max <= min) {
      return { spec: null, invalidValueCount, incompleteCount, message: '仪表盘最大值必须大于最小值。' };
    }
    if (value < min || value > max) {
      return {
        spec: null,
        invalidValueCount,
        incompleteCount,
        message: '仪表盘当前值需在最小值与最大值之间。',
      };
    }
    const spec: ChartSpec = {
      type: 'gauge',
      min,
      max,
      series: [
        {
          name: gaugeDraft.series[0]?.name.trim() || '当前值',
          data: [value],
        },
      ],
    };
    if (title) spec.title = title;
    if (subtype.variant) spec.variant = subtype.variant;
    return { spec, invalidValueCount, incompleteCount };
  }

  const categoryDraft = draft as CategoryDraft;
  const visibleSeries = isFirstSeriesOnly(subtype)
    ? categoryDraft.series.slice(0, 1)
    : categoryDraft.series;
  const requiresNonNegative = NON_NEGATIVE_TYPES.has(subtype.type);
  const isCalendar = subtype.type === 'calendar';
  const isLogLine = subtype.type === 'line' && subtype.variant === 'log';
  const isGantt = subtype.type === 'custom' && subtype.variant === 'gantt';
  let hasNonPositiveLog = false;
  let hasNegativeGantt = false;
  let invalidValueCount = 0;
  let incompleteCount = 0;
  let invalidDateCount = 0;
  const labels: string[] = [];
  const seriesData: number[][] = visibleSeries.map(() => []);

  categoryDraft.labels.forEach((label, rowIndex) => {
    const trimmedLabel = label.trim();
    let hasInvalid = false;
    let hasMissing = trimmedLabel === '';
    if (isCalendar && !hasMissing && !parseChartCalendarDate(trimmedLabel)) {
      invalidDateCount += 1;
      return;
    }
    const values: number[] = [];
    visibleSeries.forEach((item, seriesIndex) => {
      const raw = (item.values[rowIndex] ?? '').trim();
      if (raw === '') {
        hasMissing = true;
        return;
      }
      const numeric = Number(raw);
      if (
        !Number.isFinite(numeric) ||
        (requiresNonNegative && numeric < 0) ||
        (isLogLine && numeric <= 0) ||
        (isGantt && seriesIndex === 1 && numeric < 0)
      ) {
        hasInvalid = true;
        invalidValueCount += 1;
        if (isLogLine && numeric <= 0) hasNonPositiveLog = true;
        if (isGantt && seriesIndex === 1 && numeric < 0) hasNegativeGantt = true;
        return;
      }
      values.push(numeric);
    });
    if (hasInvalid) return;
    if (hasMissing || values.length !== visibleSeries.length) {
      incompleteCount += 1;
      return;
    }
    labels.push(trimmedLabel);
    values.forEach((value, seriesIndex) => seriesData[seriesIndex].push(value));
  });

  const logMessage = hasNonPositiveLog
    ? '对数轴折线图的所有数值必须大于 0，不符合的行已被跳过。'
    : undefined;
  const ganttMessage = hasNegativeGantt
    ? '甘特图的持续时长（第 2 个系列）不能为负数，不符合的行已被跳过。'
    : undefined;
  const valueMessage = ganttMessage ?? logMessage;
  if (labels.length === 0 || visibleSeries.length === 0) {
    return {
      spec: null,
      invalidValueCount,
      incompleteCount,
      invalidDateCount,
      ...(isCalendar && invalidDateCount > 0
        ? { message: '日期需为 YYYY-MM-DD 格式的真实日期（例如 2026-03-15）。' }
        : valueMessage
          ? { message: valueMessage }
          : {}),
    };
  }
  if (subtype.type === 'radar' && labels.length < 3) {
    return {
      spec: null,
      invalidValueCount,
      incompleteCount,
      invalidDateCount,
      message: '雷达图至少需要 3 个指标（标签），请添加至少 3 行数据。',
    };
  }
  if (
    (subtype.type === 'treemap' || subtype.type === 'sunburst') &&
    !seriesData[0].some((value) => value > 0)
  ) {
    return {
      spec: null,
      invalidValueCount,
      incompleteCount,
      invalidDateCount,
      message: '矩形树图 / 旭日图至少需要一个大于 0 的数值。',
    };
  }
  if (subtype.type === 'parallel' && labels.length < 2) {
    return {
      spec: null,
      invalidValueCount,
      incompleteCount,
      invalidDateCount,
      message: '平行坐标图至少需要 2 个维度（标签），请添加至少 2 行数据。',
    };
  }
  const multiSeriesMessages: Record<string, string> = {
    'line:dualAxis': '双轴折线图至少需要 2 个系列（分别用于左、右纵轴），请点击「添加系列」。',
    'line:bump': '凹凸排名图至少需要 2 个系列才能比较名次，请点击「添加系列」。',
    'bar:mixedLineBar': '折柱混合图至少需要 2 个系列（第 1 个为柱状，其余为折线），请点击「添加系列」。',
    'bar:multipleYAxes': '多纵轴柱状图至少需要 2 个系列（分别使用独立纵轴），请点击「添加系列」。',
    'pie:nested': '嵌套环形图至少需要 2 个系列（内环与外环），请点击「添加系列」。',
    'funnel:compare': '对比漏斗图至少需要 2 个系列（左右对比），请点击「添加系列」。',
    'radar:multiple': '多雷达图至少需要 2 个系列（每个系列一个雷达），请点击「添加系列」。',
    'custom:gantt': '甘特图至少需要 2 个系列（第 1 个为开始时间，第 2 个为持续时长），请点击「添加系列」。',
  };
  const multiSeriesMessage =
    visibleSeries.length < 2
      ? multiSeriesMessages[`${subtype.type}:${subtype.variant ?? ''}`]
      : undefined;
  if (multiSeriesMessage) {
    return {
      spec: null,
      invalidValueCount,
      incompleteCount,
      invalidDateCount,
      message: multiSeriesMessage,
    };
  }

  const spec: ChartSpec = {
    type: subtype.type,
    labels,
    series: visibleSeries.map((item, seriesIndex) => ({
      name: item.name.trim() || `系列 ${seriesIndex + 1}`,
      data: seriesData[seriesIndex],
    })),
  };
  if (title) spec.title = title;
  if (subtype.variant) spec.variant = subtype.variant;
  return {
    spec,
    invalidValueCount,
    incompleteCount,
    invalidDateCount,
    ...(valueMessage ? { message: valueMessage } : {}),
  };
}

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

const VARIANT_DESCRIPTIONS: Record<string, string> = {
  'lines:basic':
    '每一行是一条路径：填写起点 X、起点 Y、终点 X、终点 Y 四个实数坐标；标签仅作行名，可留空，不参与绘图。可添加多个系列绘制不同颜色的路径。',
  'lines:effect':
    '每一行是一条带流动箭头的路径：填写起点 X、起点 Y、终点 X、终点 Y 四个实数坐标；标签可留空。可添加多个系列绘制不同颜色的路径。',
  'map:basic':
    '每一行是一个区域：标签须为官方世界地图中的英文区域名（例如 China、United States、India、Brazil、Russia、Japan、Germany、France、United Kingdom、Australia），数值用于区域着色；只使用第一个系列，未知名称会被地图忽略。',
  'map:labels':
    '每一行是一个区域：标签须为官方世界地图中的英文区域名（例如 China、United States、India、Brazil、Russia、Japan、Germany、France、United Kingdom、Australia），数值决定颜色；只使用第一个系列，有数据的区域会直接显示英文名称，未知名称会被地图忽略。',
  'custom:histogram':
    '每一行是一个样本：标签为样本行名（可任意命名），数值为样本值；直方图只使用第一个系列，运行时按样本的最小值到最大值自动分箱并绘制频数矩形。',
  'custom:gantt':
    '至少需要 2 个系列：每一行是一个任务，标签为任务名称；第 1 个系列填开始时间，第 2 个系列填持续时长（不能为负数），横条从开始时间延伸到开始时间 + 持续时长。',
  'bar:stackNormalization':
    '每一行是一个类别，每一列是一个数据系列；按行把各系列数值换算为百分比堆叠，柱高合计 100%。',
  'bar:stackRounded':
    '每一行是一个类别，每一列是一个数据系列；各系列堆叠展示，每段柱体带圆角。',
  'bar:gradient': '每一行是一个类别，每一列是一个数据系列；柱体从主题色渐变到透明。',
  'bar:staggerNegative':
    '只使用第一个系列：每一行是一个类别与一个可正可负的数值；正负柱体分列零线上下，标签标在柱端。',
  'bar:richText':
    '每一行是一个类别，每一列是一个数据系列；柱顶用富文本分行显示类别名与数值。',
  'bar:mixedLineBar':
    '至少需要 2 个系列：第 1 个系列画成柱状（左纵轴），其余系列画成右纵轴折线；每一行是一个类别。',
  'bar:multipleYAxes':
    '至少需要 2 个系列：每个系列使用自己的纵轴——前两个系列为柱状，第 3 个及之后的系列为右轴折线；每一行是一个类别。',
  'bar:polarRounded':
    '每一行是圆周上的一个类别，每一列是一个数据系列；柱体两端带圆角。',
  'pictorialBar:dotted':
    '每一行是一个类别，每一列是一个数据系列；用重复的短横线填充柱体，形成虚线柱。',
  'pictorialBar:triangle':
    '每一行是一个类别，每一列是一个数据系列；用重复的小三角形填充柱体。',
  'pictorialBar:arrow':
    '每一行是一个类别，每一列是一个数据系列；用重复的向上箭头填充柱体。',
  'pictorialBar:pin':
    '每一行是一个类别，每一列是一个数据系列；用重复的水滴形标记填充柱体。',
  'line:stack':
    '每一行是一个类别（如时间点），每一列是一个数据系列；各系列数值依次向上堆叠成折线（不填充面积）。',
  'line:gradientLine':
    '每一行是一个类别，每一列是一个数据系列；折线描边使用主题色线性渐变。',
  'line:areaPieces':
    '每一行是一个类别，每一列是一个数据系列；按数值落在低 / 中 / 高三段自动给折线与面积着色。',
  'line:bump':
    '至少需要 2 个系列：每一行是一个时间点，同一行内比较各系列数值大小并换算为第 1 名、第 2 名……，用倒置名次轴展示排名变化（原始数值不会被修改）。',
  'line:log':
    '每一行是一个类别，每一列是一个数据系列；纵轴为以 10 为底的对数刻度，所有数值必须大于 0。',
  'line:markLine':
    '每一行是一个类别，每一列是一个数据系列；第一个系列上会画出平均值、最大值、最小值三条参考线。',
  'line:yCategory':
    '每一行是一个类别（放在纵轴），每一列是一个数据系列；数值沿横轴展开并连接成折线。',
  'line:polar':
    '每一行是一个类别（角度），每一列是一个数据系列；数值作为半径在极坐标中连成折线。',
  'line:confidenceBand':
    '只使用第一个系列：每一行是一个类别与中心数值，系统按中心值 ±12% 生成半透明置信带。',
  'pie:halfDonut':
    '每一行是一个扇区：填写标签与数值；只画半圈环形，只使用第一个系列。',
  'pie:nested':
    '至少需要 2 个系列：第 1 个系列画成内环，第 2 个系列画成带外部标签的外环；每一行是一个扇区标签。',
  'pie:richText':
    '每一行是一个扇区：填写标签与数值；外侧用富文本分两行显示名称与占比，只使用第一个系列。',
  'pie:labelAlign':
    '每一行是一个扇区：填写标签与数值；外侧标签沿左右边缘对齐排列，只使用第一个系列。',
  'pie:scrollLegend':
    '每一行是一个扇区：填写标签与数值；饼图靠左、右侧为纵向滚动图例，只使用第一个系列。',
  'scatter:polar':
    '每一行是一组 X / Y 数值；在极坐标散点图中 X 作为角度、Y 作为半径；可添加多个系列。',
  'scatter:regression':
    '每一行是一组 X / Y 数值点；系统按最小二乘法为每个系列自动添加一条虚线回归直线。',
  'scatter:large':
    '每一行是一组 X / Y 数值点；使用更小的半透明点并开启大数据渲染，适合密集数据。',
  'scatter:labelTop':
    '每一行是一组 X / Y 数值点；每个点上方显示 "X, Y" 坐标标签。',
  'scatter:bubbleGradient':
    '每一行是一组 X / Y 数值点；气泡大小随 Y 值变化，并用主题色径向渐变填充。',
  'radar:styled':
    '每一行是一个评价指标（标签），每一列是一个数据系列；交替底色网格、菱形标记与加粗指标名，至少 3 个指标。',
  'radar:multiple':
    '至少需要 2 个系列：每一行是一个评价指标（标签），每个系列单独在一个并排的小雷达中绘制。',
  'gauge:temperature':
    '填写当前值、最小值与最大值；三段冷暖色带的温度表盘，读数带 °C 单位。',
  'gauge:ring':
    '填写当前值、最小值与最大值；整圈圆环进度，得分显示在中心，指标名称在下方。',
  'gauge:barometer':
    '填写当前值、最小值与最大值；半圆形表盘配细长指针，指标名称在下方。',
  'gauge:car':
    '填写当前值、最小值与最大值；三段色带的汽车速度表，带密集刻度与数字读数。',
  'funnel:compare':
    '至少需要 2 个系列：前两个系列各画一个左右并排的漏斗，每一行是一个层级名称，各系列分别提供数值。',
  'funnel:gradient':
    '每一行是一个层级：填写层级名称与数值；每层使用主题色渐变填充，只使用第一个系列。',
  'funnel:right':
    '每一行是一个层级：填写层级名称与数值；各层级右侧对齐，只使用第一个系列。',
  'heatmap:rounded':
    '每一行是一个横轴类别（标签），每一列是一个热力格子行（系列名称）；格子带圆角并显示数值。',
  'heatmap:piecewise':
    '每一行是一个横轴类别（标签），每一列是一个热力格子行（系列名称）；底部使用分段色阶图例。',
  'heatmap:dense':
    '每一行是一个横轴类别（标签），每一列是一个热力格子行（系列名称）；隐藏数值、缩小边框，适合大量数据。',
  'treemap:parentLabels':
    '每一行是一个分类：填写分类名称与大于 0 的数值；顶部显示系列名作为父级标题，只使用第一个系列。',
  'treemap:mapped':
    '每一行是一个分类：填写分类名称与大于 0 的数值；颜色按数值大小在主题色阶中映射，只使用第一个系列。',
  'sunburst:rotateLabels':
    '每一行是一个分类：填写分类名称与大于 0 的数值；外层标签沿半径方向旋转，只使用第一个系列。',
  'sunburst:monochrome':
    '每一行是一个分类：填写分类名称与大于 0 的数值；所有扇区使用同一主题色并按数值顺序改变透明度，只使用第一个系列。',
  'candlestick:large':
    '每一行是一个日期或时段：填写开盘、收盘、最低、最高；缩小蜡烛宽度与坐标字号，适合较长的时间序列。',
  'candlestick:amplitude':
    '每一行是一个日期或时段：填写开盘、收盘、最低、最高；上方为 K 线，下方副图柱为最高价 − 最低价的振幅（派生的振幅，不是真实成交量）。',
  'graph:directed':
    '填写节点名称与可选节点值，并在链接区配置起点、终点与可选权重；连线带箭头显示从起点到终点的方向。',
  'sankey:leftAligned':
    '填写节点名称并在链接区配置起点 → 终点与流量（需大于 0 且不能成环）；节点尽量靠左对齐。',
  'sankey:levels':
    '填写节点名称并在链接区配置起点 → 终点与流量（需大于 0 且不能成环）；节点按所在层级自动分配主题色。',
  'sankey:flowLabels':
    '填写节点名称并在链接区配置起点 → 终点与流量（需大于 0 且不能成环）；每条流带旁直接显示流量数值。',
  'tree:rtl':
    '每一行是一个子节点：填写名称与非负数值；系列名称作为根节点，树从右向左展开，只使用第一个系列。',
  'tree:polyline':
    '每一行是一个子节点：填写名称与非负数值；用折线连接层级节点，只使用第一个系列。',
  'parallel:visualMap':
    '每一行是一个维度（指标），每一列是一个样本；至少 2 个维度，并按第一个维度的数值用主题色渐变给折线着色。',
  'calendar:vertical':
    '每一行是一天：真实日期 YYYY-MM-DD 与当天数值；日历按列纵向排列并显示热力色块，只使用第一个系列。',
  'calendar:simple':
    '每一行是一天：真实日期 YYYY-MM-DD 与数值；只保留日历网格并用统一小圆点标出有数据的日期，只使用第一个系列。',
};

function dataDescriptionFor(subtype: ChartSubtypeOption): string {
  const override = VARIANT_DESCRIPTIONS[`${subtype.type}:${subtype.variant ?? 'basic'}`];
  if (override) return override;
  if (subtype.type === 'bar' && subtype.variant === 'waterfall') {
    return '每一行是一个阶段：填写标签与增减量（正数累计上升、负数累计下降）；只使用第一个系列，从 0 开始累计。';
  }
  if (subtype.type === 'bar' && subtype.variant === 'polarStacked') {
    return '每一行是圆周上的一个类别，每一列是一个数据系列；各系列沿半径方向堆叠，比较构成与总量。';
  }
  if (subtype.type === 'bar' && subtype.variant === 'polar') {
    return '每一行是圆周上的一个类别，每一列是一个数据系列；数值决定柱体沿半径方向的长度。';
  }
  if (subtype.type === 'bar' && subtype.variant === 'sorted') {
    return '每一行是一个类别，每一列是一个数据系列；渲染时按各行数值总和从高到低自动排序，不会修改你填写的原始顺序。';
  }
  if (subtype.type === 'bar' && subtype.variant === 'background') {
    return '每一行是一个类别，每一列是一个数据系列；每根柱子背后显示浅色轨道背景，便于对比数值大小。';
  }
  if (subtype.type === 'bar' && subtype.variant === 'positiveNegative') {
    return '每一行是一个类别，每一列是一个数据系列；正数使用主题色、负数使用对比色，适合填写有正有负的增减数据。';
  }
  if (subtype.type === 'bar' && subtype.variant === 'rotateLabels') {
    return '每一行是一个类别，每一列是一个数据系列；横轴类别标签会斜排显示，适合较长的类别名称。';
  }
  if (subtype.type === 'pictorialBar') {
    if (subtype.variant === 'diamond') {
      return '每一行是一个类别，每一列是一个数据系列；用重复的小菱形填充柱体，柱高仍由数值决定。';
    }
    if (subtype.variant === 'circle') {
      return '每一行是一个类别，每一列是一个数据系列；用重复的圆点填充柱体，柱高仍由数值决定。';
    }
    if (subtype.variant === 'stacked') {
      return '每一行是一个类别，每一列是一个数据系列；各系列沿柱体堆叠，用图形单元展示构成与总量。';
    }
    return '每一行是一个类别，每一列是一个数据系列；用重复的小方块填充柱体，柱高仍由数值决定。';
  }
  if (subtype.type === 'line') {
    if (subtype.variant === 'gradientArea') {
      return '每一行是一个类别（如时间点），每一列是一个数据系列；折线平滑并在下方填充渐变色，适合单系列或少量系列。';
    }
    if (subtype.variant === 'gradientStackedArea') {
      return '每一行是一个类别（如时间点），每一列是一个数据系列；各系列堆叠并以渐变色填充，展示总量与构成变化。';
    }
    if (subtype.variant === 'markPoint') {
      return '每一行是一个类别，每一列是一个数据系列；折线会自动标出最大值、最小值，并画出平均值参考线。';
    }
    if (subtype.variant === 'dualAxis') {
      return '每一行是一个类别，每一列是一个数据系列；至少需要 2 个系列，第 1 个用左纵轴、第 2 个及之后的系列用右纵轴。';
    }
  }
  if (subtype.type === 'pie' && subtype.variant === 'rounded') {
    return '每一行是一个扇区：填写标签与数值；扇区带圆角与间隙，只使用第一个系列。';
  }
  if (subtype.type === 'pie' && subtype.variant === 'labeled') {
    return '每一行是一个扇区：填写标签与数值；名称和占比标注在饼图外侧，只使用第一个系列。';
  }
  if (subtype.type === 'radar' && subtype.variant === 'circle') {
    return '每一行是一个评价指标（标签），每一列是一个数据系列；使用同心圆网格，至少需要 3 个指标。';
  }
  if (subtype.type === 'gauge') {
    if (subtype.variant === 'dial') {
      return '填写当前值以及最小值、最大值；以经典厚色带、刻度和指针展示当前值，指标名称显示在下方。';
    }
    if (subtype.variant === 'grade') {
      return '填写当前值以及最小值、最大值；三段色带按量程比例划分，并按当前值显示等级（待提升 / 良好 / 优秀）。';
    }
    if (subtype.variant === 'speedometer') {
      return '填写当前值以及最小值、最大值；接近 270° 的速度表样式，带密集刻度、指针与进度环。';
    }
  }
  if (subtype.type === 'funnel' && subtype.variant === 'pyramid') {
    return '每一行是一个层级：填写层级名称与数值；数值最大的层级位于底部形成金字塔，只使用第一个系列。';
  }
  if (subtype.type === 'funnel' && subtype.variant === 'left') {
    return '每一行是一个层级：填写层级名称与数值；各层级左侧对齐显示，便于对比转化落差，只使用第一个系列。';
  }
  if (subtype.type === 'treemap' && subtype.variant === 'rounded') {
    return '每一行是一个分类：填写分类名称与大于 0 的数值；矩形块带圆角与更大的间隙，只使用第一个系列。';
  }
  if (subtype.type === 'sunburst' && subtype.variant === 'rounded') {
    return '每一行是一个分类：填写分类名称与大于 0 的数值；环形扇区带圆角，只使用第一个系列。';
  }
  if (subtype.type === 'candlestick' && subtype.variant === 'ma') {
    return '每一行是一个日期或时段：填写开盘、收盘、最低、最高；按收盘价叠加 MA5 / MA10 / MA20 均线，数据达到 5 / 10 / 20 行后对应均线才会出现。';
  }
  if (subtype.type === 'candlestick' && subtype.variant === 'hollow') {
    return '每一行是一个日期或时段：填写开盘、收盘、最低、最高；阳线为空心描边、阴线为实心填充。';
  }
  if (subtype.type === 'boxplot' && subtype.variant === 'horizontal') {
    return '每一行是一个类别：填写最小值、下四分位、中位数、上四分位、最大值；箱体与须横向展示，类别在纵轴上。';
  }
  if (subtype.type === 'sankey' && subtype.variant === 'rightAligned') {
    return '填写节点名称；在链接区设置起点 → 终点与流量。节点尽量向右侧对齐，流量需大于 0 且链接不能形成循环。';
  }
  if (subtype.type === 'tree' && subtype.variant === 'vertical') {
    return '每一行是一个子节点：填写名称与非负数值；系列名称作为根节点，树从上向下展开，只使用第一个系列。';
  }
  if (subtype.type === 'tree' && subtype.variant === 'bottomUp') {
    return '每一行是一个子节点：填写名称与非负数值；系列名称作为根节点，分支从底部根节点向上展开，只使用第一个系列。';
  }
  if (subtype.type === 'calendar' && subtype.variant === 'scatter') {
    return '每一行是一天：日期须为 YYYY-MM-DD 格式的真实日期，填写当天数值；日历上以圆点大小表示数值，只使用第一个系列。';
  }
  switch (subtype.type) {
    case 'scatter':
      return '每一行是一组独立的 X / Y 数值点；X 与 Y 分两列填写，可添加多个系列。';
    case 'candlestick':
      return '每一行是一个日期或时段：填写标签与开盘、收盘、最低、最高四个价格（需满足 最低 ≤ 开盘、收盘 ≤ 最高）；每个系列是一组 K 线。';
    case 'boxplot':
      return '每一行是一个类别：填写标签与最小值、下四分位、中位数、上四分位、最大值（需从小到大排列）；每个系列是一组箱线。';
    case 'graph':
      return '填写节点名称与可选节点值（数值越大节点越大）；在链接区设置起点、终点与可选权重，可添加或删除多条连线。';
    case 'sankey':
      return '填写节点名称；在链接区设置起点 → 终点与流量。流量需大于 0，链接不能形成循环，也不能指向自身。';
    case 'tree':
      return '每一行是一个子节点：填写名称与非负数值；系列名称作为根节点，所有行都是根节点的子节点，只使用第一个系列。';
    case 'parallel':
      return '每一行是一个维度（指标），每一列是一个样本；同一列的各维度取值连成一条折线，至少需要 2 个维度。';
    case 'calendar':
      return '每一行是一天：日期须为 YYYY-MM-DD（例如 2026-03-15）格式的真实日期，填写当天数值；只使用第一个系列。';
    case 'radar':
      return '每一行是一个评价指标（标签），每一列是一个数据系列；雷达图至少需要 3 个指标。';
    case 'gauge':
      return '填写当前值以及最小值、最大值；仅使用当前值生成仪表盘。';
    case 'funnel':
      return '每一行是一个漏斗层级：填写层级名称与数值；只使用第一个系列。';
    case 'heatmap':
      return '每一行是一个横轴类别（标签），每一列是一个纵轴分类（系列名称）。';
    case 'treemap':
    case 'sunburst':
      return '每一行是一个分类：填写分类名称与大于 0 的数值；只使用第一个系列。';
    case 'themeRiver':
      return '每一行是一个横轴类别（如时间），每一列是一个主题系列；数值需为非负数。';
    case 'pie':
      return '每一行是一个扇区：填写标签与数值；饼图只使用第一个系列。';
    case 'bar':
    case 'line':
    case 'area':
    default:
      return '每一行是一个类别（如阶段或时间点），每一列是一个数据系列。';
  }
}

function categoryLabelTitle(subtype: ChartSubtypeOption): string {
  if (subtype.type === 'calendar') return '日期';
  if (subtype.type === 'map') return '区域名称';
  if (subtype.type === 'tree') return '子节点';
  if (subtype.type === 'parallel') return '维度';
  return '标签';
}

function categoryLabelPlaceholder(subtype: ChartSubtypeOption, rowIndex: number): string {
  if (subtype.type === 'calendar') return 'YYYY-MM-DD';
  if (subtype.type === 'map') return '例如 China';
  if (subtype.type === 'tree') return `子节点 ${rowIndex + 1}`;
  if (subtype.type === 'parallel') return `维度 ${rowIndex + 1}`;
  return `类别 ${rowIndex + 1}`;
}

export function ChartBuilderModal({ open, onOpenChange, onInsert }: ChartBuilderModalProps) {
  const [draft, setDraft] = useState<ChartDraft>(() => draftFromSpec(CHART_TEMPLATES[0].spec));
  const [gaugeMin, setGaugeMin] = useState('0');
  const [gaugeMax, setGaugeMax] = useState('100');
  const titleInputId = useId();
  const wasOpenRef = useRef(open);

  // Start from the standard sample data whenever a new builder session opens.
  // The builder has no template dropdown; the type tree itself is the picker.
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setDraft(draftFromSpec(CHART_TEMPLATES[0].spec));
      setGaugeMin('0');
      setGaugeMax('100');
    }
    wasOpenRef.current = open;
  }, [open]);

  const subtype = findChartSubtype(draft.subtypeId);
  const category = findChartCategoryForSubtype(draft.subtypeId);
  const validation = useMemo(
    () => validateDraft(draft, gaugeMin, gaugeMax),
    [draft, gaugeMin, gaugeMax],
  );
  const deferredSpec = useDeferredValue(validation.spec);
  const previewSpec = useDebouncedValue(deferredSpec, 180);
  const previewMarkdown = useMemo(
    () => (previewSpec ? '```chart\n' + JSON.stringify(previewSpec, null, 2) + '\n```' : ''),
    [previewSpec],
  );
  const previewUpdating = previewSpec !== validation.spec;
  const firstSeriesOnly = isFirstSeriesOnly(subtype);
  const shape = shapeForType(subtype.type);
  const isScatter = shape === 'scatter';
  const isGauge = subtype.type === 'gauge';
  const isMatrix = shape === 'matrix';
  const isNetwork = shape === 'network';

  const hints: string[] = [];
  if (validation.invalidValueCount > 0) {
    if (isMatrix) {
      hints.push(
        `有 ${validation.invalidValueCount} 行数值无效或大小关系不符合要求（已高亮标出），所在行会被跳过。`,
      );
    } else if (isNetwork) {
      hints.push(
        `有 ${validation.invalidValueCount} 个节点值或链接数值无效（已高亮标出），对应项会被跳过。`,
      );
    } else {
      hints.push(
        `有 ${validation.invalidValueCount} 个数值无法识别（已高亮标出），所在行会被跳过。${
          NON_NEGATIVE_TYPES.has(subtype.type) ? '此类图表不接受负数。' : ''
        }`,
      );
    }
  }
  if (validation.incompleteCount > 0) {
    hints.push(
      isNetwork
        ? `有 ${validation.incompleteCount} 条链接尚未选择起点和终点，或缺少必填的数值，暂不进入预览。`
        : `有 ${validation.incompleteCount} 行尚未填写完整，暂不进入预览。`,
    );
  }
  if ((validation.invalidDateCount ?? 0) > 0) {
    hints.push(
      `有 ${validation.invalidDateCount} 行日期无效（需为 YYYY-MM-DD 格式的真实日期，例如 2026-03-15），所在行会被跳过。`,
    );
  }
  if (validation.message) hints.push(validation.message);

  const setTitle = (value: string) => setDraft((prev) => ({ ...prev, title: value }));

  const selectCategory = (nextCategory: ChartCategoryOption) => {
    if (nextCategory.id === category.id) return;
    const firstSubtype = nextCategory.subtypes[0];
    if (firstSubtype) setDraft((prev) => switchSubtype(prev, firstSubtype.id));
  };

  const selectSubtype = (nextSubtypeId: string) => {
    setDraft((prev) => switchSubtype(prev, nextSubtypeId));
  };

  const updateCategoryLabel = (rowIndex: number, value: string) => {
    setDraft((prev) => {
      if (!isCategoryDraft(prev)) return prev;
      return {
        ...prev,
        labels: prev.labels.map((label, index) => (index === rowIndex ? value : label)),
      };
    });
  };

  const updateCategoryValue = (seriesIndex: number, rowIndex: number, value: string) => {
    setDraft((prev) => {
      if (!isCategoryDraft(prev)) return prev;
      return {
        ...prev,
        series: prev.series.map((item, index) =>
          index === seriesIndex
            ? {
                ...item,
                values: item.values.map((cell, cellIndex) =>
                  cellIndex === rowIndex ? value : cell,
                ),
              }
            : item,
        ),
      };
    });
  };

  const updateSeriesName = (seriesIndex: number, value: string) => {
    setDraft((prev) => {
      if (isScatterDraft(prev)) {
        return {
          ...prev,
          series: prev.series.map((item, index) =>
            index === seriesIndex ? { ...item, name: value } : item,
          ),
        };
      }
      if (isMatrixDraft(prev)) {
        return {
          ...prev,
          series: prev.series.map((item, index) =>
            index === seriesIndex ? { ...item, name: value } : item,
          ),
        };
      }
      if (!isCategoryDraft(prev)) return prev;
      return {
        ...prev,
        series: prev.series.map((item, index) =>
          index === seriesIndex ? { ...item, name: value } : item,
        ),
      };
    });
  };

  const addSeries = () => {
    setDraft((prev) => {
      if (isScatterDraft(prev)) {
        return {
          ...prev,
          series: [
            ...prev.series,
            {
              id: nextDraftId('series'),
              name: `系列 ${prev.series.length + 1}`,
              points: [emptyPoint()],
            },
          ],
        };
      }
      if (isMatrixDraft(prev)) {
        return {
          ...prev,
          series: [
            ...prev.series,
            emptyMatrixSeries(
              prev.labels.length,
              matrixFieldsForType(findChartSubtype(prev.subtypeId).type).length,
              `系列 ${prev.series.length + 1}`,
            ),
          ],
        };
      }
      if (!isCategoryDraft(prev)) return prev;
      return {
        ...prev,
        series: [
          ...prev.series,
          {
            id: nextDraftId('series'),
            name: `系列 ${prev.series.length + 1}`,
            values: prev.labels.map(() => ''),
          },
        ],
      };
    });
  };

  const removeSeries = (seriesIndex: number) => {
    setDraft((prev) => {
      if (isScatterDraft(prev)) {
        if (prev.series.length <= 1) return prev;
        return { ...prev, series: prev.series.filter((_, index) => index !== seriesIndex) };
      }
      if (isMatrixDraft(prev)) {
        if (prev.series.length <= 1) return prev;
        return { ...prev, series: prev.series.filter((_, index) => index !== seriesIndex) };
      }
      if (!isCategoryDraft(prev) || prev.series.length <= 1) return prev;
      return { ...prev, series: prev.series.filter((_, index) => index !== seriesIndex) };
    });
  };

  const addCategoryRow = () => {
    setDraft((prev) => {
      if (isMatrixDraft(prev)) {
        const fieldCount = matrixFieldsForType(
          findChartSubtype(prev.subtypeId).type,
        ).length;
        return {
          ...prev,
          labels: [...prev.labels, ''],
          series: prev.series.map((item) => ({
            ...item,
            cells: [...item.cells, Array.from({ length: fieldCount }, () => '')],
          })),
        };
      }
      if (!isCategoryDraft(prev)) return prev;
      return {
        ...prev,
        labels: [...prev.labels, ''],
        series: prev.series.map((item) => ({ ...item, values: [...item.values, ''] })),
      };
    });
  };

  const removeCategoryRow = (rowIndex: number) => {
    setDraft((prev) => {
      if (isMatrixDraft(prev)) {
        if (prev.labels.length <= 1) return prev;
        return {
          ...prev,
          labels: prev.labels.filter((_, index) => index !== rowIndex),
          series: prev.series.map((item) => ({
            ...item,
            cells: item.cells.filter((_, index) => index !== rowIndex),
          })),
        };
      }
      if (!isCategoryDraft(prev) || prev.labels.length <= 1) return prev;
      return {
        ...prev,
        labels: prev.labels.filter((_, index) => index !== rowIndex),
        series: prev.series.map((item) => ({
          ...item,
          values: item.values.filter((_, index) => index !== rowIndex),
        })),
      };
    });
  };

  const updateScatterPoint = (
    seriesIndex: number,
    pointIndex: number,
    axis: 'x' | 'y',
    value: string,
  ) => {
    setDraft((prev) => {
      if (!isScatterDraft(prev)) return prev;
      return {
        ...prev,
        series: prev.series.map((item, sIndex) =>
          sIndex === seriesIndex
            ? {
                ...item,
                points: item.points.map((point, pIndex) =>
                  pIndex === pointIndex
                    ? {
                        ...point,
                        x: axis === 'x' ? value : point.x,
                        y: axis === 'y' ? value : point.y,
                      }
                    : point,
                ),
              }
            : item,
        ),
      };
    });
  };

  const addScatterPoint = (seriesIndex: number) => {
    setDraft((prev) => {
      if (!isScatterDraft(prev)) return prev;
      return {
        ...prev,
        series: prev.series.map((item, index) =>
          index === seriesIndex ? { ...item, points: [...item.points, emptyPoint()] } : item,
        ),
      };
    });
  };

  const removeScatterPoint = (seriesIndex: number, pointIndex: number) => {
    setDraft((prev) => {
      if (!isScatterDraft(prev)) return prev;
      return {
        ...prev,
        series: prev.series.map((item, index) =>
          index === seriesIndex && item.points.length > 1
            ? { ...item, points: item.points.filter((_, pIndex) => pIndex !== pointIndex) }
            : item,
        ),
      };
    });
  };

  const updateMatrixLabel = (rowIndex: number, value: string) => {
    setDraft((prev) => {
      if (!isMatrixDraft(prev)) return prev;
      return {
        ...prev,
        labels: prev.labels.map((label, index) => (index === rowIndex ? value : label)),
      };
    });
  };

  const updateMatrixCell = (
    seriesIndex: number,
    rowIndex: number,
    fieldIndex: number,
    value: string,
  ) => {
    setDraft((prev) => {
      if (!isMatrixDraft(prev)) return prev;
      return {
        ...prev,
        series: prev.series.map((item, sIndex) =>
          sIndex === seriesIndex
            ? {
                ...item,
                cells: item.cells.map((row, rIndex) =>
                  rIndex === rowIndex
                    ? row.map((cell, cIndex) => (cIndex === fieldIndex ? value : cell))
                    : row,
                ),
              }
            : item,
        ),
      };
    });
  };

  const addNetworkNode = () => {
    setDraft((prev) => {
      if (!isNetworkDraft(prev)) return prev;
      return {
        ...prev,
        nodes: [
          ...prev.nodes,
          { id: nextDraftId('node'), name: `节点 ${prev.nodes.length + 1}`, value: '' },
        ],
      };
    });
  };

  const updateNetworkNodeName = (nodeId: string, value: string) => {
    setDraft((prev) => {
      if (!isNetworkDraft(prev)) return prev;
      return {
        ...prev,
        nodes: prev.nodes.map((node) =>
          node.id === nodeId ? { ...node, name: value } : node,
        ),
      };
    });
  };

  const updateNetworkNodeValue = (nodeId: string, value: string) => {
    setDraft((prev) => {
      if (!isNetworkDraft(prev)) return prev;
      return {
        ...prev,
        nodes: prev.nodes.map((node) =>
          node.id === nodeId ? { ...node, value } : node,
        ),
      };
    });
  };

  const removeNetworkNode = (nodeId: string) => {
    setDraft((prev) => {
      if (!isNetworkDraft(prev) || prev.nodes.length <= 1) return prev;
      return {
        ...prev,
        nodes: prev.nodes.filter((node) => node.id !== nodeId),
        links: prev.links.filter(
          (link) => link.sourceId !== nodeId && link.targetId !== nodeId,
        ),
      };
    });
  };

  const addNetworkLink = () => {
    setDraft((prev) => {
      if (!isNetworkDraft(prev)) return prev;
      const isSankey = findChartSubtype(prev.subtypeId).type === 'sankey';
      return {
        ...prev,
        links: [
          ...prev.links,
          {
            id: nextDraftId('link'),
            sourceId: prev.nodes[0]?.id ?? '',
            targetId: prev.nodes[1]?.id ?? '',
            value: isSankey ? '1' : '',
          },
        ],
      };
    });
  };

  const updateNetworkLink = (
    linkId: string,
    field: 'sourceId' | 'targetId' | 'value',
    value: string,
  ) => {
    setDraft((prev) => {
      if (!isNetworkDraft(prev)) return prev;
      return {
        ...prev,
        links: prev.links.map((link) => {
          if (link.id !== linkId) return link;
          if (field === 'sourceId') return { ...link, sourceId: value };
          if (field === 'targetId') return { ...link, targetId: value };
          return { ...link, value };
        }),
      };
    });
  };

  const removeNetworkLink = (linkId: string) => {
    setDraft((prev) => {
      if (!isNetworkDraft(prev)) return prev;
      return { ...prev, links: prev.links.filter((link) => link.id !== linkId) };
    });
  };

  const handleInsert = () => {
    if (!validation.spec) return;
    onInsert(validation.spec);
  };

  const hasSkipped =
    validation.invalidValueCount > 0 ||
    validation.incompleteCount > 0 ||
    (validation.invalidDateCount ?? 0) > 0;
  const statusText = validation.spec
    ? hasSkipped
      ? '有效数据仍可插入，有问题的行会被跳过。'
      : '数据有效，可以插入图表。'
    : validation.message || '请至少填写一行有效数据。';

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex h-[min(780px,92dvh)] max-h-[92dvh] w-[min(1240px,96vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] shadow-2xl focus:outline-none">
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--md-sys-color-outline-variant)] px-4 py-3.5 md:px-5">
            <div className="min-w-0">
              <Dialog.Title className="flex items-center gap-2 text-jj-15 font-semibold text-[var(--md-sys-color-on-surface)]">
                <ChartColumnBig className="h-4 w-4 text-[var(--md-sys-color-primary)]" />
                插入图表
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-jj-11 leading-snug text-[var(--md-sys-color-on-surface-variant)]">
                左侧选大类，中间选小类，右侧填写数据并实时预览。插入后会生成可继续编辑的图表卡片。
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="关闭图表对话框"
                className="shrink-0 rounded-full p-1.5 text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)]"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[136px_164px_minmax(0,1fr)] md:overflow-hidden">
            {/* Left: chart families */}
            <aside
              aria-label="图表大类"
              className="border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]/45 p-2.5 md:min-h-0 md:overflow-y-auto md:border-b-0 md:border-r"
            >
              <div className="mb-1.5 px-1.5 text-jj-10 font-semibold uppercase tracking-wide text-[var(--md-sys-color-on-surface-variant)]">
                图表大类
              </div>
              <div className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
                {CHART_CATEGORIES.map((item) => {
                  const Icon = CATEGORY_ICONS[item.id] ?? ChartColumn;
                  const active = item.id === category.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => selectCategory(item)}
                      className={`flex shrink-0 items-center gap-2 rounded-xl px-2 py-2 text-left text-jj-11 transition-colors md:w-full ${
                        active
                          ? 'bg-[var(--md-sys-color-secondary-container)] font-medium text-[var(--md-sys-color-on-secondary-container)]'
                          : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="whitespace-nowrap">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </aside>

            {/* Middle: concrete subtypes in the selected family */}
            <aside
              aria-label="图表小类"
              className="border-b border-[var(--md-sys-color-outline-variant)] p-2.5 md:min-h-0 md:overflow-y-auto md:border-b-0 md:border-r"
            >
              <div className="mb-1.5 px-1.5 text-jj-10 font-semibold uppercase tracking-wide text-[var(--md-sys-color-on-surface-variant)]">
                {category.label} · 小类
              </div>
              <div className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
                {category.subtypes.map((item) => {
                  const active = item.id === subtype.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      title={item.hint}
                      onClick={() => selectSubtype(item.id)}
                      className={`shrink-0 rounded-xl border px-2.5 py-2 text-left transition-colors md:w-full ${
                        active
                          ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                          : 'border-transparent text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]'
                      }`}
                    >
                      <span className="block whitespace-nowrap text-jj-11 font-medium md:whitespace-normal">
                        {item.label}
                      </span>
                      <span className="mt-0.5 hidden text-jj-10 leading-snug opacity-75 md:block">
                        {item.hint}
                      </span>
                    </button>
                  );
                })}
              </div>
            </aside>

            {/* Right: editable data + live preview */}
            <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-4 md:overflow-y-auto lg:flex-row lg:overflow-hidden">
              <div className="min-h-0 min-w-0 flex-1 space-y-3 lg:overflow-y-auto lg:pr-1">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-jj-11 font-semibold text-[var(--md-sys-color-on-surface)]">
                      {subtype.label}
                    </div>
                    <p className="mt-0.5 text-jj-10-5 leading-snug text-[var(--md-sys-color-on-surface-variant)]">
                      {subtype.hint}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-[var(--md-sys-color-surface-container-high)] px-2 py-0.5 text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">
                    {category.label} / {subtype.label}
                  </span>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor={titleInputId}
                    className="block text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)]"
                  >
                    图表标题
                  </label>
                  <input
                    id={titleInputId}
                    type="text"
                    value={draft.title}
                    maxLength={60}
                    placeholder="可选，例如：各阶段成绩"
                    onChange={(event) => setTitle(event.target.value)}
                    className={TEXT_FIELD_CLASS}
                  />
                </div>

                <section className="space-y-2">
                  <div>
                    <div className="text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)]">
                      图表数据
                    </div>
                    <p className="mt-0.5 text-jj-10-5 leading-snug text-[var(--md-sys-color-on-surface-variant)]">
                      {dataDescriptionFor(subtype)}
                    </p>
                  </div>

                  {isScatter ? (
                    <ScatterEditor
                      draft={draft as ScatterDraft}
                      onUpdateName={updateSeriesName}
                      onUpdatePoint={updateScatterPoint}
                      onAddPoint={addScatterPoint}
                      onRemovePoint={removeScatterPoint}
                      onAddSeries={addSeries}
                      onRemoveSeries={removeSeries}
                    />
                  ) : isGauge ? (
                    <GaugeEditor
                      draft={draft as CategoryDraft}
                      min={gaugeMin}
                      max={gaugeMax}
                      onMinChange={setGaugeMin}
                      onMaxChange={setGaugeMax}
                      onUpdateName={(value) => updateSeriesName(0, value)}
                      onUpdateValue={(value) => updateCategoryValue(0, 0, value)}
                    />
                  ) : isMatrix ? (
                    <MatrixEditor
                      draft={draft as MatrixDraft}
                      onLabelChange={updateMatrixLabel}
                      onCellChange={updateMatrixCell}
                      onSeriesNameChange={updateSeriesName}
                      onAddRow={addCategoryRow}
                      onRemoveRow={removeCategoryRow}
                      onAddSeries={addSeries}
                      onRemoveSeries={removeSeries}
                    />
                  ) : isNetwork ? (
                    <NetworkEditor
                      draft={draft as NetworkDraft}
                      isSankey={subtype.type === 'sankey'}
                      onNodeNameChange={updateNetworkNodeName}
                      onNodeValueChange={updateNetworkNodeValue}
                      onAddNode={addNetworkNode}
                      onRemoveNode={removeNetworkNode}
                      onLinkChange={updateNetworkLink}
                      onAddLink={addNetworkLink}
                      onRemoveLink={removeNetworkLink}
                    />
                  ) : (
                    <CategoryEditor
                      draft={draft as CategoryDraft}
                      firstSeriesOnly={firstSeriesOnly}
                      dateLabels={subtype.type === 'calendar'}
                      labelTitle={categoryLabelTitle(subtype)}
                      labelPlaceholder={(index) => categoryLabelPlaceholder(subtype, index)}
                      onLabelChange={updateCategoryLabel}
                      onValueChange={updateCategoryValue}
                      onSeriesNameChange={updateSeriesName}
                      onAddRow={addCategoryRow}
                      onRemoveRow={removeCategoryRow}
                      onAddSeries={addSeries}
                      onRemoveSeries={removeSeries}
                    />
                  )}

                  {hints.length > 0 && (
                    <div className="space-y-1 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-3 py-2">
                      {hints.map((hint) => (
                        <p
                          key={hint}
                          className="text-jj-10-5 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]"
                        >
                          {hint}
                        </p>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              <div className="flex min-h-[290px] min-w-0 flex-1 flex-col gap-2 lg:min-h-0 lg:w-[46%] lg:flex-none">
                <div className="flex shrink-0 items-center justify-between gap-2">
                  <div className="text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)]">
                    实时预览
                  </div>
                  {previewUpdating && (
                    <span className="text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
                      正在更新…
                    </span>
                  )}
                </div>
                <div className="min-h-[240px] flex-1 overflow-y-auto rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)]/50">
                  {previewSpec ? (
                    <MarkdownNotePreview content={previewMarkdown} className="p-3" />
                  ) : (
                    <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 px-5 py-8 text-center">
                      <ChartColumnBig className="h-7 w-7 text-[var(--md-sys-color-on-surface-variant)] opacity-60" />
                      <p className="text-jj-12 text-[var(--md-sys-color-on-surface-variant)]">
                        录入至少一行有效数据后，这里会实时显示图表预览
                      </p>
                    </div>
                  )}
                </div>
                <p className="shrink-0 text-jj-10-5 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
                  插入后会生成一个可编辑的笔记卡片，图表以 chart 代码块保存，可在卡片中继续修改数据。
                </p>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--md-sys-color-outline-variant)] px-4 py-3 md:px-5">
            <span
              aria-live="polite"
              className={`min-w-0 flex-1 text-jj-10-5 leading-snug ${
                validation.spec
                  ? 'text-[var(--md-sys-color-on-surface-variant)]'
                  : 'text-[var(--md-sys-color-tertiary)]'
              }`}
            >
              {statusText}
            </span>
            <div className="flex shrink-0 items-center gap-2">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="rounded-full border border-[var(--md-sys-color-outline-variant)] px-4 py-1.5 text-jj-12 font-medium text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)]"
                >
                  取消
                </button>
              </Dialog.Close>
              <button
                type="button"
                disabled={!validation.spec}
                onClick={handleInsert}
                title={validation.spec ? '插入图表卡片' : '请先填写有效的图表数据'}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--md-sys-color-primary)] px-4 py-1.5 text-jj-12 font-medium text-[var(--md-sys-color-on-primary)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChartColumnBig className="h-3.5 w-3.5" />
                插入图表
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

interface ScatterEditorProps {
  draft: ScatterDraft;
  onUpdateName: (seriesIndex: number, value: string) => void;
  onUpdatePoint: (seriesIndex: number, pointIndex: number, axis: 'x' | 'y', value: string) => void;
  onAddPoint: (seriesIndex: number) => void;
  onRemovePoint: (seriesIndex: number, pointIndex: number) => void;
  onAddSeries: () => void;
  onRemoveSeries: (seriesIndex: number) => void;
}

/**
 * Scatter points use one grid for both the column captions and every row, so
 * X inputs, Y inputs and delete buttons stay in fixed columns. The old header
 * used an sr-only third cell, which took it out of grid flow and shifted the
 * X/Y inputs into the wrong columns.
 */
const ScatterEditor: React.FC<ScatterEditorProps> = ({
  draft,
  onUpdateName,
  onUpdatePoint,
  onAddPoint,
  onRemovePoint,
  onAddSeries,
  onRemoveSeries,
}) => {
  const GRID_COLS = 'grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2rem] items-center gap-2';
  return (
    <div className="space-y-2.5">
      {draft.series.map((series, seriesIndex) => (
        <div
          key={series.id}
          className="rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/60 p-2.5"
        >
          <div className="mb-1.5 flex items-center gap-1.5">
            <span className="shrink-0 rounded-full bg-[var(--md-sys-color-surface-container-high)] px-2 py-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              系列 {seriesIndex + 1}
            </span>
            <input
              type="text"
              value={series.name}
              maxLength={30}
              placeholder={`系列 ${seriesIndex + 1} 名称`}
              aria-label={`系列 ${seriesIndex + 1} 名称`}
              onChange={(event) => onUpdateName(seriesIndex, event.target.value)}
              className={SERIES_NAME_CLASS}
            />
            {draft.series.length > 1 && (
              <button
                type="button"
                onClick={() => onRemoveSeries(seriesIndex)}
                title={`删除系列 ${seriesIndex + 1}`}
                aria-label={`删除系列 ${seriesIndex + 1}`}
                className={DELETE_BUTTON_CLASS}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className={GRID_COLS}>
            <span className="px-1 pb-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              X 值
            </span>
            <span className="px-1 pb-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              Y 值
            </span>
            <span aria-hidden="true" className="h-4" />
            {series.points.map((point, pointIndex) => {
              const xValid = point.x.trim() === '' || Number.isFinite(Number(point.x.trim()));
              const yValid = point.y.trim() === '' || Number.isFinite(Number(point.y.trim()));
              return (
                <Fragment key={point.id}>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={point.x}
                    placeholder="X"
                    aria-label={`系列 ${seriesIndex + 1} 第 ${pointIndex + 1} 个点的 X 值`}
                    aria-invalid={xValid ? undefined : true}
                    onChange={(event) =>
                      onUpdatePoint(seriesIndex, pointIndex, 'x', event.target.value)
                    }
                    className={`${INPUT_CELL_CLASS} ${xValid ? INPUT_VALID_BORDER : INPUT_INVALID_BORDER}`}
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    value={point.y}
                    placeholder="Y"
                    aria-label={`系列 ${seriesIndex + 1} 第 ${pointIndex + 1} 个点的 Y 值`}
                    aria-invalid={yValid ? undefined : true}
                    onChange={(event) =>
                      onUpdatePoint(seriesIndex, pointIndex, 'y', event.target.value)
                    }
                    className={`${INPUT_CELL_CLASS} ${yValid ? INPUT_VALID_BORDER : INPUT_INVALID_BORDER}`}
                  />
                  <button
                    type="button"
                    onClick={() => onRemovePoint(seriesIndex, pointIndex)}
                    disabled={series.points.length <= 1}
                    title={
                      series.points.length <= 1
                        ? '至少保留一个数据点'
                        : `删除第 ${pointIndex + 1} 个数据点`
                    }
                    aria-label={`删除第 ${pointIndex + 1} 个数据点`}
                    className={DELETE_BUTTON_CLASS}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </Fragment>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => onAddPoint(seriesIndex)}
            className={`${ADD_BUTTON_CLASS} mt-2`}
          >
            <Plus className="h-3.5 w-3.5" />
            添加数据点
          </button>
        </div>
      ))}
      <button type="button" onClick={onAddSeries} className={ADD_BUTTON_CLASS}>
        <Plus className="h-3.5 w-3.5" />
        添加系列
      </button>
    </div>
  );
};

interface CategoryEditorProps {
  draft: CategoryDraft;
  firstSeriesOnly: boolean;
  dateLabels: boolean;
  labelTitle: string;
  labelPlaceholder: (rowIndex: number) => string;
  onLabelChange: (rowIndex: number, value: string) => void;
  onValueChange: (seriesIndex: number, rowIndex: number, value: string) => void;
  onSeriesNameChange: (seriesIndex: number, value: string) => void;
  onAddRow: () => void;
  onRemoveRow: (rowIndex: number) => void;
  onAddSeries: () => void;
  onRemoveSeries: (seriesIndex: number) => void;
}

const CategoryEditor: React.FC<CategoryEditorProps> = ({
  draft,
  firstSeriesOnly,
  dateLabels,
  labelTitle,
  labelPlaceholder,
  onLabelChange,
  onValueChange,
  onSeriesNameChange,
  onAddRow,
  onRemoveRow,
  onAddSeries,
  onRemoveSeries,
}) => {
  const visibleSeries = firstSeriesOnly ? draft.series.slice(0, 1) : draft.series;
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/60 p-2">
        <table className="w-full min-w-[300px] border-separate border-spacing-1 text-left">
          <thead>
            <tr>
              <th
                scope="col"
                className="w-[30%] px-1 pb-1 align-bottom text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]"
              >
                {labelTitle}
              </th>
              {visibleSeries.map((item, seriesIndex) => (
                <th key={item.id} scope="col" className="px-0 pb-1 font-medium">
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={item.name}
                      maxLength={30}
                      placeholder={`系列 ${seriesIndex + 1}`}
                      aria-label={`系列 ${seriesIndex + 1} 名称`}
                      onChange={(event) => onSeriesNameChange(seriesIndex, event.target.value)}
                      className={SERIES_NAME_CLASS}
                    />
                    {!firstSeriesOnly && draft.series.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onRemoveSeries(seriesIndex)}
                        title={`删除系列 ${seriesIndex + 1}`}
                        aria-label={`删除系列 ${seriesIndex + 1}`}
                        className={DELETE_BUTTON_CLASS}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </th>
              ))}
              <th scope="col" className="w-8">
                <span className="sr-only">删除行</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {draft.labels.map((label, rowIndex) => (
              <tr key={rowIndex}>
                <td>
                  <input
                    type="text"
                    value={label}
                    placeholder={labelPlaceholder(rowIndex)}
                    aria-label={`第 ${rowIndex + 1} 行标签`}
                    aria-invalid={
                      dateLabels &&
                      label.trim() !== '' &&
                      !parseChartCalendarDate(label.trim())
                        ? true
                        : undefined
                    }
                    onChange={(event) => onLabelChange(rowIndex, event.target.value)}
                    className={`${INPUT_CELL_CLASS} ${
                      dateLabels &&
                      label.trim() !== '' &&
                      !parseChartCalendarDate(label.trim())
                        ? INPUT_INVALID_BORDER
                        : INPUT_VALID_BORDER
                    }`}
                  />
                </td>
                {visibleSeries.map((item, seriesIndex) => {
                  const raw = item.values[rowIndex] ?? '';
                  const trimmed = raw.trim();
                  const invalid = trimmed !== '' && !Number.isFinite(Number(trimmed));
                  return (
                    <td key={item.id}>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={raw}
                        placeholder="0"
                        aria-label={`第 ${rowIndex + 1} 行 ${
                          item.name.trim() || `系列 ${seriesIndex + 1}`
                        } 数值`}
                        aria-invalid={invalid ? true : undefined}
                        onChange={(event) =>
                          onValueChange(seriesIndex, rowIndex, event.target.value)
                        }
                        className={`${INPUT_CELL_CLASS} ${
                          invalid ? INPUT_INVALID_BORDER : INPUT_VALID_BORDER
                        }`}
                      />
                    </td>
                  );
                })}
                <td>
                  <button
                    type="button"
                    onClick={() => onRemoveRow(rowIndex)}
                    disabled={draft.labels.length <= 1}
                    title={draft.labels.length <= 1 ? '至少保留一行数据' : `删除第 ${rowIndex + 1} 行`}
                    aria-label={`删除第 ${rowIndex + 1} 行`}
                    className={DELETE_BUTTON_CLASS}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onAddRow} className={ADD_BUTTON_CLASS}>
          <Plus className="h-3.5 w-3.5" />
          添加一行
        </button>
        {!firstSeriesOnly && (
          <button type="button" onClick={onAddSeries} className={ADD_BUTTON_CLASS}>
            <Plus className="h-3.5 w-3.5" />
            添加系列
          </button>
        )}
      </div>
    </div>
  );
};

interface GaugeEditorProps {
  draft: CategoryDraft;
  min: string;
  max: string;
  onMinChange: (value: string) => void;
  onMaxChange: (value: string) => void;
  onUpdateName: (value: string) => void;
  onUpdateValue: (value: string) => void;
}

const GaugeEditor: React.FC<GaugeEditorProps> = ({
  draft,
  min,
  max,
  onMinChange,
  onMaxChange,
  onUpdateName,
  onUpdateValue,
}) => {
  const value = draft.series[0]?.values[0] ?? '';
  return (
    <div className="space-y-2 rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/60 p-2.5">
      <div className="space-y-1.5">
        <label className="block text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]">
          指标名称
        </label>
        <input
          type="text"
          value={draft.series[0]?.name ?? ''}
          maxLength={30}
          placeholder="例如：本周完成率"
          aria-label="仪表盘指标名称"
          onChange={(event) => onUpdateName(event.target.value)}
          className={TEXT_FIELD_CLASS}
        />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <label className="min-w-0 space-y-1.5">
          <span className="block text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]">
            当前值
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={value}
            aria-label="仪表盘当前值"
            onChange={(event) => onUpdateValue(event.target.value)}
            className={`${INPUT_CELL_CLASS} ${INPUT_VALID_BORDER}`}
          />
        </label>
        <label className="min-w-0 space-y-1.5">
          <span className="block text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]">
            最小值
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={min}
            aria-label="仪表盘最小值"
            onChange={(event) => onMinChange(event.target.value)}
            className={`${INPUT_CELL_CLASS} ${INPUT_VALID_BORDER}`}
          />
        </label>
        <label className="min-w-0 space-y-1.5">
          <span className="block text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]">
            最大值
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={max}
            aria-label="仪表盘最大值"
            onChange={(event) => onMaxChange(event.target.value)}
            className={`${INPUT_CELL_CLASS} ${INPUT_VALID_BORDER}`}
          />
        </label>
      </div>
    </div>
  );
};

interface MatrixEditorProps {
  draft: MatrixDraft;
  onLabelChange: (rowIndex: number, value: string) => void;
  onCellChange: (
    seriesIndex: number,
    rowIndex: number,
    fieldIndex: number,
    value: string,
  ) => void;
  onSeriesNameChange: (seriesIndex: number, value: string) => void;
  onAddRow: () => void;
  onRemoveRow: (rowIndex: number) => void;
  onAddSeries: () => void;
  onRemoveSeries: (seriesIndex: number) => void;
}

/**
 * Candlestick / boxplot rows need several numeric columns per category. The
 * header cells, label cells and inputs share one explicit CSS grid so every
 * field (and the delete button) stays aligned, even when a series is added.
 * The column captions are real rendered cells, not screen-reader-only text.
 */
const MatrixEditor: React.FC<MatrixEditorProps> = ({
  draft,
  onLabelChange,
  onCellChange,
  onSeriesNameChange,
  onAddRow,
  onRemoveRow,
  onAddSeries,
  onRemoveSeries,
}) => {
  const type = findChartSubtype(draft.subtypeId).type;
  const fields = matrixFieldsForType(type);
  const fieldCount = fields.length;
  const isCandlestick = type === 'candlestick';
  const isLines = type === 'lines';
  const numericColumnCount = draft.series.length * fieldCount;
  const deleteColumn = 2 + numericColumnCount;
  const gridTemplateColumns = `minmax(84px, 1.1fr) ${Array.from(
    { length: numericColumnCount },
    () => 'minmax(56px, 1fr)',
  ).join(' ')} 2rem`;
  const labelTitle = isCandlestick ? '日期 / 时段' : isLines ? '名称（可选）' : '类别';
  const labelPlaceholder = isCandlestick ? '日期或时段' : isLines ? '路径名称' : '类别名称';
  const sampleValues = isCandlestick
    ? ['68', '70', '67', '71']
    : isLines
      ? ['0', '0', '1', '1']
      : ['60', '64', '70', '73', '80'];

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/60 p-2">
        <div
          role="group"
          aria-label={isCandlestick ? 'K线数据表' : isLines ? '路径数据表' : '箱线数据表'}
          className="grid min-w-[500px] items-center gap-x-2 gap-y-1"
          style={{ gridTemplateColumns }}
        >
          <div
            className="self-end px-1 pb-1 text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]"
            style={{ gridColumn: 1, gridRow: '1 / span 2' }}
          >
            {labelTitle}
          </div>
          {draft.series.map((series, seriesIndex) => {
            const startColumn = 2 + seriesIndex * fieldCount;
            return (
              <div
                key={series.id}
                className="flex min-w-0 items-center gap-1"
                style={{ gridColumn: `${startColumn} / span ${fieldCount}`, gridRow: 1 }}
              >
                <input
                  type="text"
                  value={series.name}
                  maxLength={30}
                  placeholder={`系列 ${seriesIndex + 1}`}
                  aria-label={`系列 ${seriesIndex + 1} 名称`}
                  onChange={(event) => onSeriesNameChange(seriesIndex, event.target.value)}
                  className={SERIES_NAME_CLASS}
                />
                {draft.series.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onRemoveSeries(seriesIndex)}
                    title={`删除系列 ${seriesIndex + 1}`}
                    aria-label={`删除系列 ${seriesIndex + 1}`}
                    className={DELETE_BUTTON_CLASS}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })}
          {draft.series.flatMap((series, seriesIndex) =>
            fields.map((field, fieldIndex) => (
              <div
                key={`${series.id}-header-${fieldIndex}`}
                title={field.hint}
                className="px-1 pb-0.5 text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]"
                style={{
                  gridColumn: 2 + seriesIndex * fieldCount + fieldIndex,
                  gridRow: 2,
                }}
              >
                {field.label}
              </div>
            )),
          )}
          <div
            aria-hidden="true"
            style={{ gridColumn: deleteColumn, gridRow: '1 / span 2' }}
          />
          {draft.labels.map((label, rowIndex) => (
            <Fragment key={`matrix-row-${rowIndex}`}>
              <input
                type="text"
                value={label}
                maxLength={24}
                placeholder={labelPlaceholder}
                aria-label={`第 ${rowIndex + 1} 行标签`}
                onChange={(event) => onLabelChange(rowIndex, event.target.value)}
                className={`${INPUT_CELL_CLASS} ${INPUT_VALID_BORDER}`}
                style={{ gridColumn: 1, gridRow: rowIndex + 3 }}
              />
              {draft.series.flatMap((series, seriesIndex) => {
                const rawCells = fields.map((_, fieldIndex) =>
                  String(series.cells[rowIndex]?.[fieldIndex] ?? ''),
                );
                const relationInvalid = matrixRelationInvalid(type, rawCells);
                return rawCells.map((raw, fieldIndex) => {
                  const trimmed = raw.trim();
                  const syntaxInvalid =
                    trimmed !== '' && !Number.isFinite(Number(trimmed));
                  const invalid = syntaxInvalid || relationInvalid;
                  return (
                    <input
                      key={`${series.id}-${rowIndex}-${fieldIndex}`}
                      type="text"
                      inputMode="decimal"
                      value={raw}
                      placeholder={sampleValues[fieldIndex]}
                      aria-label={`第 ${rowIndex + 1} 行 ${
                        series.name.trim() || `系列 ${seriesIndex + 1}`
                      } ${fields[fieldIndex].label}`}
                      aria-invalid={invalid ? true : undefined}
                      onChange={(event) =>
                        onCellChange(
                          seriesIndex,
                          rowIndex,
                          fieldIndex,
                          event.target.value,
                        )
                      }
                      className={`${INPUT_CELL_CLASS} ${
                        invalid ? INPUT_INVALID_BORDER : INPUT_VALID_BORDER
                      }`}
                      style={{
                        gridColumn: 2 + seriesIndex * fieldCount + fieldIndex,
                        gridRow: rowIndex + 3,
                      }}
                    />
                  );
                });
              })}
              <button
                type="button"
                onClick={() => onRemoveRow(rowIndex)}
                disabled={draft.labels.length <= 1}
                title={
                  draft.labels.length <= 1
                    ? '至少保留一行数据'
                    : `删除第 ${rowIndex + 1} 行`
                }
                aria-label={`删除第 ${rowIndex + 1} 行`}
                className={DELETE_BUTTON_CLASS}
                style={{ gridColumn: deleteColumn, gridRow: rowIndex + 3 }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </Fragment>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onAddRow} className={ADD_BUTTON_CLASS}>
          <Plus className="h-3.5 w-3.5" />
          添加一行
        </button>
        <button type="button" onClick={onAddSeries} className={ADD_BUTTON_CLASS}>
          <Plus className="h-3.5 w-3.5" />
          添加系列
        </button>
      </div>
    </div>
  );
};

interface NetworkEditorProps {
  draft: NetworkDraft;
  isSankey: boolean;
  onNodeNameChange: (nodeId: string, value: string) => void;
  onNodeValueChange: (nodeId: string, value: string) => void;
  onAddNode: () => void;
  onRemoveNode: (nodeId: string) => void;
  onLinkChange: (linkId: string, field: 'sourceId' | 'targetId' | 'value', value: string) => void;
  onAddLink: () => void;
  onRemoveLink: (linkId: string) => void;
}

/**
 * Structured node / link editor shared by graph and sankey charts. Links
 * reference node ids (not names) so renaming a node keeps its edges, and the
 * source/target selects only offer nodes that actually exist.
 */
const NetworkEditor: React.FC<NetworkEditorProps> = ({
  draft,
  isSankey,
  onNodeNameChange,
  onNodeValueChange,
  onAddNode,
  onRemoveNode,
  onLinkChange,
  onAddLink,
  onRemoveLink,
}) => {
  const nameCounts = new Map<string, number>();
  for (const node of draft.nodes) {
    const name = node.name.trim();
    if (name) nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  }
  const nodeIds = new Set(draft.nodes.map((node) => node.id));
  return (
    <div className="space-y-3">
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]">
            节点
          </div>
          <span className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">
            共 {draft.nodes.length} 个
          </span>
        </div>
        <div className="rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/60 p-2">
          <div
            role="group"
            aria-label="节点列表"
            className={`grid items-center gap-2 ${
              isSankey
                ? 'grid-cols-[minmax(0,1fr)_2rem]'
                : 'grid-cols-[minmax(0,1fr)_minmax(72px,0.6fr)_2rem]'
            }`}
          >
            <span className="px-1 pb-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              节点名称
            </span>
            {!isSankey && (
              <span className="px-1 pb-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
                节点值（可选）
              </span>
            )}
            <span aria-hidden="true" className="h-4" />
            {draft.nodes.map((node, nodeIndex) => {
              const trimmedName = node.name.trim();
              const duplicateName =
                trimmedName !== '' && (nameCounts.get(trimmedName) ?? 0) > 1;
              const rawValue = node.value.trim();
              const valueInvalid =
                !isSankey && rawValue !== '' && !Number.isFinite(Number(rawValue));
              return (
                <Fragment key={node.id}>
                  <input
                    type="text"
                    value={node.name}
                    maxLength={30}
                    placeholder={`节点 ${nodeIndex + 1}`}
                    aria-label={`节点 ${nodeIndex + 1} 名称`}
                    aria-invalid={duplicateName ? true : undefined}
                    onChange={(event) => onNodeNameChange(node.id, event.target.value)}
                    className={`${INPUT_CELL_CLASS} ${
                      duplicateName ? INPUT_INVALID_BORDER : INPUT_VALID_BORDER
                    }`}
                  />
                  {!isSankey && (
                    <input
                      type="text"
                      inputMode="decimal"
                      value={node.value}
                      placeholder="可选"
                      aria-label={`节点 ${nodeIndex + 1} 数值（可选）`}
                      aria-invalid={valueInvalid ? true : undefined}
                      onChange={(event) => onNodeValueChange(node.id, event.target.value)}
                      className={`${INPUT_CELL_CLASS} ${
                        valueInvalid ? INPUT_INVALID_BORDER : INPUT_VALID_BORDER
                      }`}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => onRemoveNode(node.id)}
                    disabled={draft.nodes.length <= 1}
                    title={
                      draft.nodes.length <= 1
                        ? '至少保留一个节点'
                        : `删除节点 ${nodeIndex + 1}（同时删除它的链接）`
                    }
                    aria-label={`删除节点 ${nodeIndex + 1}`}
                    className={DELETE_BUTTON_CLASS}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </Fragment>
              );
            })}
          </div>
          <button type="button" onClick={onAddNode} className={`${ADD_BUTTON_CLASS} mt-2`}>
            <Plus className="h-3.5 w-3.5" />
            添加节点
          </button>
        </div>
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]">
            链接（起点 → 终点 → 数值）
          </div>
          <span className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">
            共 {draft.links.length} 条
          </span>
        </div>
        <div className="rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/60 p-2">
          <div
            role="group"
            aria-label="链接列表"
            className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(64px,0.6fr)_2rem] items-center gap-2"
          >
            <span className="px-1 pb-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              起点
            </span>
            <span className="px-1 pb-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              终点
            </span>
            <span className="px-1 pb-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              {isSankey ? '流量（> 0）' : '权重（可选）'}
            </span>
            <span aria-hidden="true" className="h-4" />
            {draft.links.length === 0 && (
              <p className="col-span-4 px-1 py-1.5 text-jj-10-5 leading-snug text-[var(--md-sys-color-on-surface-variant)]">
                还没有链接，点击「添加链接」连接两个节点。
              </p>
            )}
            {draft.links.map((link, linkIndex) => {
              const raw = link.value.trim();
              const numeric = Number(raw);
              const valueInvalid =
                raw !== '' && (!Number.isFinite(numeric) || (isSankey && numeric <= 0));
              const sourceMissing = !nodeIds.has(link.sourceId);
              const targetMissing = !nodeIds.has(link.targetId);
              return (
                <Fragment key={link.id}>
                  <select
                    value={link.sourceId}
                    aria-label={`第 ${linkIndex + 1} 条链接的起点`}
                    aria-invalid={sourceMissing ? true : undefined}
                    onChange={(event) =>
                      onLinkChange(link.id, 'sourceId', event.target.value)
                    }
                    className={`${INPUT_CELL_CLASS} ${
                      sourceMissing ? INPUT_INVALID_BORDER : INPUT_VALID_BORDER
                    }`}
                  >
                    {sourceMissing && <option value={link.sourceId}>请选择节点</option>}
                    {draft.nodes.map((node, nodeIndex) => (
                      <option key={node.id} value={node.id}>
                        {node.name.trim() || `未命名节点 ${nodeIndex + 1}`}
                      </option>
                    ))}
                  </select>
                  <select
                    value={link.targetId}
                    aria-label={`第 ${linkIndex + 1} 条链接的终点`}
                    aria-invalid={targetMissing ? true : undefined}
                    onChange={(event) =>
                      onLinkChange(link.id, 'targetId', event.target.value)
                    }
                    className={`${INPUT_CELL_CLASS} ${
                      targetMissing ? INPUT_INVALID_BORDER : INPUT_VALID_BORDER
                    }`}
                  >
                    {targetMissing && <option value={link.targetId}>请选择节点</option>}
                    {draft.nodes.map((node, nodeIndex) => (
                      <option key={node.id} value={node.id}>
                        {node.name.trim() || `未命名节点 ${nodeIndex + 1}`}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={link.value}
                    placeholder={isSankey ? '流量' : '可选'}
                    aria-label={`第 ${linkIndex + 1} 条链接的${isSankey ? '流量' : '权重'}`}
                    aria-invalid={valueInvalid ? true : undefined}
                    onChange={(event) => onLinkChange(link.id, 'value', event.target.value)}
                    className={`${INPUT_CELL_CLASS} ${
                      valueInvalid ? INPUT_INVALID_BORDER : INPUT_VALID_BORDER
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => onRemoveLink(link.id)}
                    title={`删除第 ${linkIndex + 1} 条链接`}
                    aria-label={`删除第 ${linkIndex + 1} 条链接`}
                    className={DELETE_BUTTON_CLASS}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </Fragment>
              );
            })}
          </div>
          <button type="button" onClick={onAddLink} className={`${ADD_BUTTON_CLASS} mt-2`}>
            <Plus className="h-3.5 w-3.5" />
            添加链接
          </button>
        </div>
      </section>
    </div>
  );
};
