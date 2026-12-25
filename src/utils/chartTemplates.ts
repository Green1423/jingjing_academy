import { serializeChartFence } from './chartMarkdown.ts';
import { CHART_CATEGORIES } from './chartCategoryCatalog.ts';
export { CHART_CATEGORIES };

export const CHART_TYPES = [
  'bar',
  'line',
  'area',
  'pie',
  'scatter',
  'radar',
  'gauge',
  'funnel',
  'heatmap',
  'treemap',
  'sunburst',
  'themeRiver',
  'candlestick',
  'boxplot',
  'graph',
  'sankey',
  'tree',
  'parallel',
  'calendar',
  'pictorialBar',
  'lines',
  'map',
  'custom',
] as const;

export type ChartType = (typeof CHART_TYPES)[number];

/**
 * A single datum. Numbers are used by the ordinary value series, tuples by
 * scatter points (X/Y), bubble sizes and the candlestick (open, close, low,
 * high) / boxplot (min, Q1, median, Q3, max) row grids.
 */
export type ChartDatum =
  | number
  | [number, number]
  | [number, number, number]
  | [number, number, number, number]
  | [number, number, number, number, number];

export interface ChartSeries {
  name: string;
  data: ChartDatum[];
}

/** A directed edge used by the graph and sankey families. */
export interface ChartLink {
  source: string;
  target: string;
  value?: number;
}

/**
 * Serializable chart block schema. `type` is the ECharts family and the
 * optional `variant` selects a presentation inside that family (horizontal
 * bars, stacked area, donut, rose pie, bubble scatter, ...). Legacy blocks
 * without `variant` keep working: type `area` means a line area chart.
 *
 * Newer families reuse the same shape:
 * - candlestick / boxplot: each series row is a 4- or 5-number tuple, `labels`
 *   holds the date / category for that row.
 * - graph / sankey: `labels` are node names, `links` are directed edges and the
 *   first series' values are optional node weights (graph symbol sizes).
 * - tree: first series' name is the root, `labels` are child names and the
 *   first series' values are leaf values.
 * - parallel: `labels` are the dimensions, each series is one sample vector.
 * - calendar: `labels` are YYYY-MM-DD dates and the first series holds the
 *   per-day values of a calendar heatmap.
 */
export interface ChartSpec {
  type: ChartType;
  variant?: string;
  title?: string;
  labels?: string[];
  series: ChartSeries[];
  /** Edges of graph / sankey charts (source → target, optional numeric weight). */
  links?: ChartLink[];
  /** Gauge range (only used by type gauge). */
  min?: number;
  max?: number;
}

export interface ChartCalendarDate {
  year: number;
  month: number;
  day: number;
  iso: string;
}

/**
 * Strict YYYY-MM-DD calendar-date parser shared by the builder's validation
 * and the runtime (which skips invalid dates instead of handing garbage to
 * ECharts' calendar coordinate system).
 */
export function parseChartCalendarDate(value: unknown): ChartCalendarDate | null {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  date.setFullYear(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return { year, month, day, iso: `${match[1]}-${match[2]}-${match[3]}` };
}

export type ChartTemplateId =
  | 'bar-score'
  | 'line-trend'
  | 'area-stacked'
  | 'pie-share'
  | 'scatter-correlation';

export interface ChartTemplate {
  id: ChartTemplateId;
  label: string;
  hint: string;
  spec: ChartSpec;
}

export const CHART_TEMPLATES: ChartTemplate[] = [
  {
    id: 'bar-score',
    label: '柱状图',
    hint: '比较不同类别 / 阶段的数值',
    spec: {
      type: 'bar',
      title: '各阶段成绩',
      labels: ['阶段一', '阶段二', '阶段三', '阶段四'],
      series: [{ name: '成绩', data: [68, 79, 88, 94] }],
    },
  },
  {
    id: 'line-trend',
    label: '折线图',
    hint: '展示随时间变化的学习趋势',
    spec: {
      type: 'line',
      title: '每周学习时长',
      labels: ['第 1 周', '第 2 周', '第 3 周', '第 4 周', '第 5 周'],
      series: [{ name: '学习时长（小时）', data: [3, 5, 4, 7, 8] }],
    },
  },
  {
    id: 'area-stacked',
    label: '面积图',
    hint: '堆叠展示多个系列的总量与构成',
    spec: {
      type: 'area',
      title: '各题型练习量',
      labels: ['第 1 周', '第 2 周', '第 3 周', '第 4 周'],
      series: [
        { name: '选择题', data: [12, 15, 18, 20] },
        { name: '解答题', data: [6, 8, 10, 12] },
      ],
    },
  },
  {
    id: 'pie-share',
    label: '饼图',
    hint: '展示各类别占总量的比例',
    spec: {
      type: 'pie',
      title: '知识点占比',
      labels: ['函数', '几何', '概率', '统计'],
      series: [{ name: '占比', data: [35, 25, 20, 20] }],
    },
  },
  {
    id: 'scatter-correlation',
    label: '散点图',
    hint: '观察两个数值变量之间的关系',
    spec: {
      type: 'scatter',
      title: '练习量与得分关系',
      series: [
        {
          name: '学生',
          data: [
            [2, 55],
            [4, 64],
            [5, 71],
            [7, 79],
            [8, 86],
            [10, 92],
          ],
        },
      ],
    },
  },
];

export function buildChartBlock(templateId: ChartTemplateId): string {
  const template = CHART_TEMPLATES.find((item) => item.id === templateId) ?? CHART_TEMPLATES[0];
  return serializeChartFence(template.spec);
}

/* -------------------------------------------------------------------------- */
/* Chart builder type tree: major family -> concrete chart subtype             */
/* -------------------------------------------------------------------------- */

export interface ChartSubtypeOption {
  id: string;
  label: string;
  hint: string;
  type: ChartType;
  variant?: string;
}

export interface ChartCategoryOption {
  id: string;
  label: string;
  hint: string;
  subtypes: ChartSubtypeOption[];
}


const CHART_SUBTYPE_LOOKUP = new Map<string, { subtype: ChartSubtypeOption; category: ChartCategoryOption }>();
for (const category of CHART_CATEGORIES) {
  for (const subtype of category.subtypes) CHART_SUBTYPE_LOOKUP.set(subtype.id, { subtype, category });
}

export function findChartSubtype(subtypeId: string): ChartSubtypeOption {
  return CHART_SUBTYPE_LOOKUP.get(subtypeId)?.subtype ?? CHART_CATEGORIES[0].subtypes[0];
}

export function findChartCategoryForSubtype(subtypeId: string): ChartCategoryOption {
  return CHART_SUBTYPE_LOOKUP.get(subtypeId)?.category ?? CHART_CATEGORIES[0];
}
