import type { ChartCategoryOption } from './chartTemplates.ts';

export const CHART_CATEGORY_ADVANCED_GROUPS: ChartCategoryOption[] = [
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
      {
        id: 'parallel-visual',
        label: '视觉映射平行坐标图',
        hint: '按第一个维度给样本折线连续着色',
        type: 'parallel',
        variant: 'visualMap',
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
      {
        id: 'calendar-vertical',
        label: '纵向日历热力图',
        hint: '日历按列纵向排列，其余与日历热力图一致',
        type: 'calendar',
        variant: 'vertical',
      },
      {
        id: 'calendar-simple',
        label: '简洁日历图',
        hint: '只保留日历网格，用统一小圆点标出有数据的日期',
        type: 'calendar',
        variant: 'simple',
      },
    ],
  },
  {
    id: 'lines',
    label: '路径图',
    hint: '用带方向的路径线连接起点与终点',
    subtypes: [
      {
        id: 'lines-basic',
        label: '路径图',
        hint: '每行填写起点X、起点Y、终点X、终点Y四个坐标',
        type: 'lines',
      },
      {
        id: 'lines-effect',
        label: '涟漪路径图',
        hint: '带流动箭头效果的路径线',
        type: 'lines',
        variant: 'effect',
      },
    ],
  },
  {
    id: 'map',
    label: '地图',
    hint: '在世界地图上按区域着色展示数值',
    subtypes: [
      {
        id: 'map-world-choropleth',
        label: '世界地图热力图',
        hint: '每行填写英文区域名（如 China）与数值，给对应区域着色',
        type: 'map',
      },
      {
        id: 'map-world-labels',
        label: '世界地图标签图',
        hint: '在有数据的区域上直接标出英文名称，颜色仍表示数值',
        type: 'map',
        variant: 'labels',
      },
    ],
  },
  {
    id: 'custom',
    label: '自定义系列',
    hint: '用自定义图形绘制直方图与甘特图',
    subtypes: [
      {
        id: 'custom-histogram',
        label: '直方图',
        hint: '每行一个样本值，运行时自动分箱并绘制频数矩形',
        type: 'custom',
        variant: 'histogram',
      },
      {
        id: 'custom-gantt',
        label: '甘特图',
        hint: '每行一个任务：标签是任务名，第 1 系列是开始时间、第 2 系列是持续时长（至少 2 个系列）',
        type: 'custom',
        variant: 'gantt',
      },
    ],
  },
];
