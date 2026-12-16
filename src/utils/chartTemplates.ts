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
] as const;

export type ChartType = (typeof CHART_TYPES)[number];

export type ChartDatum = number | [number, number] | [number, number, number];

export interface ChartSeries {
  name: string;
  data: ChartDatum[];
}

/**
 * Serializable chart block schema. `type` is the ECharts family and the
 * optional `variant` selects a presentation inside that family (horizontal
 * bars, stacked area, donut, rose pie, bubble scatter, ...). Legacy blocks
 * without `variant` keep working: type `area` means a line area chart.
 */
export interface ChartSpec {
  type: ChartType;
  variant?: string;
  title?: string;
  labels?: string[];
  series: ChartSeries[];
  /** Gauge range (only used by type gauge). */
  min?: number;
  max?: number;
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
  return '```chart\n' + JSON.stringify(template.spec, null, 2) + '\n```';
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

export const CHART_CATEGORIES: ChartCategoryOption[] = [
  {
    id: 'bar',
    label: '柱状图',
    hint: '比较不同类别或阶段的数值',
    subtypes: [
      {
        id: 'bar-basic',
        label: '柱状图',
        hint: '比较不同类别 / 阶段的数值',
        type: 'bar',
      },
      {
        id: 'bar-horizontal',
        label: '条形图',
        hint: '用横向柱子比较类别，适合长标签',
        type: 'bar',
        variant: 'horizontal',
      },
      {
        id: 'bar-stacked',
        label: '堆叠柱状图',
        hint: '比较各类别总量的同时查看内部构成',
        type: 'bar',
        variant: 'stacked',
      },
      {
        id: 'bar-horizontal-stacked',
        label: '堆叠条形图',
        hint: '横向展示多个系列的构成与总量',
        type: 'bar',
        variant: 'horizontalStacked',
      },
      {
        id: 'bar-rounded',
        label: '圆角柱状图',
        hint: '圆角顶部的简洁柱状图',
        type: 'bar',
        variant: 'rounded',
      },
    ],
  },
  {
    id: 'line',
    label: '折线图',
    hint: '展示随时间或顺序变化的趋势',
    subtypes: [
      {
        id: 'line-basic',
        label: '折线图',
        hint: '展示数据随时间变化的趋势',
        type: 'line',
      },
      {
        id: 'line-smooth',
        label: '平滑曲线',
        hint: '用平滑曲线展示趋势',
        type: 'line',
        variant: 'smooth',
      },
      {
        id: 'line-step',
        label: '阶梯折线',
        hint: '用阶梯变化展示阶段性数据',
        type: 'line',
        variant: 'step',
      },
      {
        id: 'line-area',
        label: '面积图',
        hint: '在折线下填充面积，强调总量变化',
        type: 'line',
        variant: 'area',
      },
      {
        id: 'line-stacked-area',
        label: '堆叠面积图',
        hint: '堆叠展示多个系列的总量与构成',
        type: 'line',
        variant: 'stackedArea',
      },
    ],
  },
  {
    id: 'pie',
    label: '饼图',
    hint: '展示各类别占总量的比例',
    subtypes: [
      { id: 'pie-basic', label: '饼图', hint: '展示各类别占总量的比例', type: 'pie' },
      {
        id: 'pie-donut',
        label: '环形图',
        hint: '中心留空的饼图，适合突出重点数值',
        type: 'pie',
        variant: 'donut',
      },
      {
        id: 'pie-rose',
        label: '南丁格尔玫瑰图',
        hint: '半径随数值变化的玫瑰饼图',
        type: 'pie',
        variant: 'rose',
      },
    ],
  },
  {
    id: 'scatter',
    label: '散点图',
    hint: '观察两个数值变量之间的关系',
    subtypes: [
      {
        id: 'scatter-basic',
        label: '散点图',
        hint: '每一行一组 X / Y 数值点，观察变量关系',
        type: 'scatter',
      },
      {
        id: 'scatter-bubble',
        label: '气泡图',
        hint: '气泡大小随 Y 值变化，适合观察分布',
        type: 'scatter',
        variant: 'bubble',
      },
      {
        id: 'scatter-effect',
        label: '涟漪散点图',
        hint: '带涟漪动效的散点图，突出数据焦点',
        type: 'scatter',
        variant: 'effect',
      },
    ],
  },
  {
    id: 'radar',
    label: '雷达图',
    hint: '比较多个指标的均衡程度',
    subtypes: [
      {
        id: 'radar-basic',
        label: '雷达图',
        hint: '多个维度指标的轮廓比较',
        type: 'radar',
      },
      {
        id: 'radar-area',
        label: '面积雷达图',
        hint: '填充轮廓区域，更容易比较覆盖范围',
        type: 'radar',
        variant: 'area',
      },
    ],
  },
  {
    id: 'gauge',
    label: '仪表盘',
    hint: '展示单个指标的完成度',
    subtypes: [
      {
        id: 'gauge-basic',
        label: '进度仪表盘',
        hint: '展示一个数值在设定范围内的进度',
        type: 'gauge',
      },
    ],
  },
  {
    id: 'funnel',
    label: '漏斗图',
    hint: '展示各阶段数量与转化关系',
    subtypes: [
      {
        id: 'funnel-basic',
        label: '漏斗图',
        hint: '逐级收窄展示各阶段数量',
        type: 'funnel',
      },
    ],
  },
  {
    id: 'heatmap',
    label: '热力图',
    hint: '用颜色深浅展示二维数值分布',
    subtypes: [
      {
        id: 'heatmap-basic',
        label: '热力图',
        hint: '横轴是标签，每个系列是一行数据',
        type: 'heatmap',
      },
    ],
  },
  {
    id: 'hierarchy',
    label: '层次图',
    hint: '用矩形或环带展示组成占比',
    subtypes: [
      {
        id: 'hierarchy-treemap',
        label: '矩形树图',
        hint: '用矩形面积展示各分类的占比',
        type: 'treemap',
      },
      {
        id: 'hierarchy-sunburst',
        label: '旭日图',
        hint: '用环形层级展示各分类的占比',
        type: 'sunburst',
      },
    ],
  },
  {
    id: 'river',
    label: '河流图',
    hint: '展示多个主题随类别变化的体量',
    subtypes: [
      {
        id: 'river-theme',
        label: '主题河流图',
        hint: '用流带宽度展示各系列随类别的变化',
        type: 'themeRiver',
      },
    ],
  },
];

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

export function chartSubtypeLabel(subtype: ChartSubtypeOption): string {
  return subtype.label;
}
