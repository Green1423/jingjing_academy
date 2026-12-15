export type ChartType = 'bar' | 'line' | 'area' | 'pie' | 'scatter';

export interface ChartSeries {
  name: string;
  data: Array<number | [number, number]>;
}

export interface ChartSpec {
  type: ChartType;
  title?: string;
  labels?: string[];
  series: ChartSeries[];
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
