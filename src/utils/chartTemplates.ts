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
      {
        id: 'bar-pictorial',
        label: '象形柱图',
        hint: '用重复的小图形填充柱子，突出数量感',
        type: 'pictorialBar',
      },
      {
        id: 'bar-polar',
        label: '极坐标柱状图',
        hint: '类别排在圆周上，用柱体半径比较数值',
        type: 'bar',
        variant: 'polar',
      },
      {
        id: 'bar-polar-stacked',
        label: '极坐标堆叠柱状图',
        hint: '在极坐标中堆叠多个系列，比较构成与总量',
        type: 'bar',
        variant: 'polarStacked',
      },
      {
        id: 'bar-waterfall',
        label: '瀑布图',
        hint: '用累计增减展示每个阶段对总量的贡献',
        type: 'bar',
        variant: 'waterfall',
      },
      {
        id: 'bar-sorted',
        label: '排序柱状图',
        hint: '按数值从高到低自动排序展示（不修改原始数据）',
        type: 'bar',
        variant: 'sorted',
      },
      {
        id: 'bar-background',
        label: '带背景柱状图',
        hint: '柱子背后显示轨道背景，突出数值与上限的对比',
        type: 'bar',
        variant: 'background',
      },
      {
        id: 'bar-positive-negative',
        label: '正负柱状图',
        hint: '正数与负数用不同颜色区分，适合展示增减',
        type: 'bar',
        variant: 'positiveNegative',
      },
      {
        id: 'bar-label-rotate',
        label: '斜排标签柱状图',
        hint: '横轴标签旋转 45°，适合较长的类别名称',
        type: 'bar',
        variant: 'rotateLabels',
      },
      {
        id: 'bar-pictorial-diamond',
        label: '菱形象形柱图',
        hint: '用重复的小菱形填充柱子',
        type: 'pictorialBar',
        variant: 'diamond',
      },
      {
        id: 'bar-pictorial-circle',
        label: '圆点象形柱图',
        hint: '用重复的圆点填充柱子',
        type: 'pictorialBar',
        variant: 'circle',
      },
      {
        id: 'bar-pictorial-stacked',
        label: '堆叠象形柱图',
        hint: '多个系列沿柱体堆叠，用图形单元展示构成',
        type: 'pictorialBar',
        variant: 'stacked',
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
      {
        id: 'line-gradient-area',
        label: '渐变面积图',
        hint: '折线下方填充由深到浅的渐变',
        type: 'line',
        variant: 'gradientArea',
      },
      {
        id: 'line-gradient-stacked',
        label: '渐变堆叠面积图',
        hint: '多个系列堆叠并各自以渐变填充',
        type: 'line',
        variant: 'gradientStackedArea',
      },
      {
        id: 'line-markpoint',
        label: '标注点折线图',
        hint: '自动标出最大值、最小值与平均值参考线',
        type: 'line',
        variant: 'markPoint',
      },
      {
        id: 'line-dual-axis',
        label: '双轴折线图',
        hint: '前两个系列分别使用左、右纵轴，适合不同量纲',
        type: 'line',
        variant: 'dualAxis',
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
      {
        id: 'pie-rounded',
        label: '圆角环形图',
        hint: '带间隙与圆角的环形扇区',
        type: 'pie',
        variant: 'rounded',
      },
      {
        id: 'pie-labeled',
        label: '标签饼图',
        hint: '把扇区名称和占比标在饼图外侧',
        type: 'pie',
        variant: 'labeled',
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
      {
        id: 'radar-circle',
        label: '圆形雷达图',
        hint: '用同心圆网格展示各指标轮廓',
        type: 'radar',
        variant: 'circle',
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
      {
        id: 'gauge-dial',
        label: '经典指针仪表盘',
        hint: '带刻度、指针与中心的经典仪表盘',
        type: 'gauge',
        variant: 'dial',
      },
      {
        id: 'gauge-grade',
        label: '等级仪表盘',
        hint: '三段色带显示区间，并按当前值给出等级',
        type: 'gauge',
        variant: 'grade',
      },
      {
        id: 'gauge-speedometer',
        label: '速度表',
        hint: '大角度表盘与密集刻度，适合速度、转速类指标',
        type: 'gauge',
        variant: 'speedometer',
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
      {
        id: 'funnel-pyramid',
        label: '金字塔图',
        hint: '数值最大的层级放在底部，形成金字塔',
        type: 'funnel',
        variant: 'pyramid',
      },
      {
        id: 'funnel-left',
        label: '左对齐漏斗图',
        hint: '各层级左侧对齐，便于对比转化落差',
        type: 'funnel',
        variant: 'left',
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
      {
        id: 'hierarchy-treemap-rounded',
        label: '圆角矩形树图',
        hint: '带圆角与间隙的矩形树图',
        type: 'treemap',
        variant: 'rounded',
      },
      {
        id: 'hierarchy-sunburst-rounded',
        label: '圆角旭日图',
        hint: '带圆角与间隙的环形层级图',
        type: 'sunburst',
        variant: 'rounded',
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
  {
    id: 'candlestick',
    label: 'K线图',
    hint: '用开盘、收盘、最低、最高展示行情或区间数据',
    subtypes: [
      {
        id: 'candlestick-basic',
        label: 'K线图',
        hint: '每个日期一行，填写开盘、收盘、最低、最高四个价格',
        type: 'candlestick',
      },
      {
        id: 'candlestick-ma',
        label: 'K线均线图',
        hint: '在 K 线上叠加 MA5 / MA10 / MA20 收盘均线',
        type: 'candlestick',
        variant: 'ma',
      },
      {
        id: 'candlestick-hollow',
        label: '空心K线图',
        hint: '阳线空心、阴线实心，更接近传统行情图',
        type: 'candlestick',
        variant: 'hollow',
      },
    ],
  },
  {
    id: 'boxplot',
    label: '箱线图',
    hint: '用最小值、四分位数、最大值概括数据分布',
    subtypes: [
      {
        id: 'boxplot-basic',
        label: '箱线图',
        hint: '每个类别一行，填写最小、下四分位、中位、上四分位、最大五列',
        type: 'boxplot',
      },
      {
        id: 'boxplot-horizontal',
        label: '横向箱线图',
        hint: '把类别放在纵轴，横向展示五数概括',
        type: 'boxplot',
        variant: 'horizontal',
      },
    ],
  },
  {
    id: 'graph',
    label: '关系图',
    hint: '展示节点以及节点之间的连接和权重',
    subtypes: [
      {
        id: 'graph-force',
        label: '力导向关系图',
        hint: '节点按连接关系自动排布，可拖拽节点调整位置',
        type: 'graph',
      },
      {
        id: 'graph-circular',
        label: '环形关系图',
        hint: '节点沿圆周排布，适合观察整体连接结构',
        type: 'graph',
        variant: 'circular',
      },
    ],
  },
  {
    id: 'sankey',
    label: '桑基图',
    hint: '展示流量在节点之间如何分配与流转',
    subtypes: [
      {
        id: 'sankey-basic',
        label: '桑基图',
        hint: '从左向右展示流向，每条链接的流量需大于 0',
        type: 'sankey',
      },
      {
        id: 'sankey-vertical',
        label: '纵向桑基图',
        hint: '从上向下展示流向',
        type: 'sankey',
        variant: 'vertical',
      },
      {
        id: 'sankey-right',
        label: '右对齐桑基图',
        hint: '把节点尽量向右侧对齐，突出流向的汇聚',
        type: 'sankey',
        variant: 'rightAligned',
      },
    ],
  },
  {
    id: 'tree',
    label: '树图',
    hint: '用分支展示从属与层级关系',
    subtypes: [
      {
        id: 'tree-basic',
        label: '树图',
        hint: '从左向右展开；系列名称是根节点，标签是子节点',
        type: 'tree',
      },
      {
        id: 'tree-radial',
        label: '径向树图',
        hint: '从中心向外辐射的层级树',
        type: 'tree',
        variant: 'radial',
      },
      {
        id: 'tree-vertical',
        label: '纵向树图',
        hint: '从上向下展开的层级树',
        type: 'tree',
        variant: 'vertical',
      },
      {
        id: 'tree-bottom-up',
        label: '向上树图',
        hint: '根节点在底部，分支向上展开',
        type: 'tree',
        variant: 'bottomUp',
      },
    ],
  },
  {
    id: 'parallel',
    label: '平行坐标',
    hint: '用多条平行轴比较样本的多个维度',
    subtypes: [
      {
        id: 'parallel-basic',
        label: '平行坐标图',
        hint: '每一行是一个维度，每个系列是一个样本的各维度取值',
        type: 'parallel',
      },
      {
        id: 'parallel-smooth',
        label: '平滑平行坐标图',
        hint: '用平滑曲线连接各维度，缓解折线交叉',
        type: 'parallel',
        variant: 'smooth',
      },
    ],
  },
  {
    id: 'calendar',
    label: '日历图',
    hint: '在日历上按天展示数值的分布',
    subtypes: [
      {
        id: 'calendar-basic',
        label: '日历热力图',
        hint: '每一行是一天：日期为 YYYY-MM-DD，填写当天数值',
        type: 'calendar',
      },
      {
        id: 'calendar-scatter',
        label: '日历散点图',
        hint: '每一行是一天：日期为 YYYY-MM-DD，数值决定圆点大小',
        type: 'calendar',
        variant: 'scatter',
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
