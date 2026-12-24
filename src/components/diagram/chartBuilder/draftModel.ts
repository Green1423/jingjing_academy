import {
  CHART_CATEGORIES,
  findChartSubtype,
  parseChartCalendarDate,
  type ChartSpec,
  type ChartSubtypeOption,
  type ChartType,
} from '../../../utils/chartTemplates.ts';

interface CategoryDraftSeries {
  id: string;
  name: string;
  values: string[];
}

interface ScatterDraftPoint {
  id: string;
  x: string;
  y: string;
  size?: string;
}

interface ScatterDraftSeries {
  id: string;
  name: string;
  points: ScatterDraftPoint[];
}

export interface CategoryDraft {
  subtypeId: string;
  title: string;
  labels: string[];
  series: CategoryDraftSeries[];
}

export interface ScatterDraft {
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

export interface MatrixDraft {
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

export interface NetworkDraft {
  subtypeId: string;
  title: string;
  nodes: NetworkNodeDraft[];
  links: NetworkLinkDraft[];
}

export type ChartDraft = CategoryDraft | ScatterDraft | MatrixDraft | NetworkDraft;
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

export function matrixFieldsForType(type: ChartType): MatrixFieldDef[] {
  if (type === 'lines') return LINES_FIELDS;
  return type === 'candlestick' ? CANDLESTICK_FIELDS : BOXPLOT_FIELDS;
}

export function shapeForType(type: ChartType): DraftShape {
  if (type === 'scatter') return 'scatter';
  if (type === 'candlestick' || type === 'boxplot' || type === 'lines') return 'matrix';
  if (type === 'graph' || type === 'sankey') return 'network';
  return 'category';
}

function shapeForDraft(draft: ChartDraft): DraftShape {
  return shapeForType(findChartSubtype(draft.subtypeId).type);
}

export function isCategoryDraft(draft: ChartDraft): draft is CategoryDraft {
  return shapeForDraft(draft) === 'category';
}

export function isScatterDraft(draft: ChartDraft): draft is ScatterDraft {
  return shapeForDraft(draft) === 'scatter';
}

export function isMatrixDraft(draft: ChartDraft): draft is MatrixDraft {
  return shapeForDraft(draft) === 'matrix';
}

export function isNetworkDraft(draft: ChartDraft): draft is NetworkDraft {
  return shapeForDraft(draft) === 'network';
}

export function isFirstSeriesOnly(subtype: ChartSubtypeOption): boolean {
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

let draftIdCounter = 0;

export function nextDraftId(prefix: string): string {
  draftIdCounter += 1;
  return `${prefix}-${draftIdCounter}`;
}

export function emptyPoint(): ScatterDraftPoint {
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

export function draftFromSpec(spec: ChartSpec): ChartDraft {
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
            size: value[2]?.toString(),
          };
        }
        return {
          id: nextDraftId('point'),
          x: '0',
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
  const labels = Array.from({ length: rowCount }, (_, index) => rawLabels[index] ?? (rawSeries.length ? String(index + 1) : ''));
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

export function emptyMatrixSeries(rowCount: number, fieldCount: number, name: string): MatrixDraftSeries {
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

export function switchSubtype(draft: ChartDraft, nextSubtypeId: string): ChartDraft {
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

/** Paste a rectangular spreadsheet range starting at a data cell (column 0 is the row label). */
export function pasteChartCells(draft: CategoryDraft, row: number, column: number, text: string): CategoryDraft | null {
  const values = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map(line => line.split('\t'));
  const width = values[0].length;
  if (values.some(line => line.length !== width)) return null;
  const count = Math.max(draft.series.length, column + width - 1);
  if (isFirstSeriesOnly(findChartSubtype(draft.subtypeId)) && column + width > 2) return null;
  const height = Math.max(draft.labels.length, row + values.length);
  const labels = Array.from({ length: height }, (_, i) => draft.labels[i] ?? String(i + 1));
  const series = Array.from({ length: count }, (_, i) => {
    const existing = draft.series[i];
    return {
      id: existing?.id ?? nextDraftId('series'),
      name: existing?.name ?? '系列 ' + (i + 1),
      values: Array.from({ length: height }, (_, j) => existing?.values[j] ?? ''),
    };
  });
  values.forEach((cells, i) => cells.forEach((raw, j) => {
    const col = column + j;
    if (col === 0) labels[row + i] = raw.trim();
    else series[col - 1].values[row + i] = raw.trim();
  }));
  return { ...draft, labels, series };
}
