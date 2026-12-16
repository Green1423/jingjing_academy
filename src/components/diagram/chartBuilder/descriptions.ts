import type { ChartSubtypeOption } from '@/utils/chartTemplates';

export const VARIANT_DESCRIPTIONS: Record<string, string> = {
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

export function dataDescriptionFor(subtype: ChartSubtypeOption): string {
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

export function categoryLabelTitle(subtype: ChartSubtypeOption): string {
  if (subtype.type === 'calendar') return '日期';
  if (subtype.type === 'map') return '区域名称';
  if (subtype.type === 'tree') return '子节点';
  if (subtype.type === 'parallel') return '维度';
  return '标签';
}

export function categoryLabelPlaceholder(subtype: ChartSubtypeOption, rowIndex: number): string {
  if (subtype.type === 'calendar') return 'YYYY-MM-DD';
  if (subtype.type === 'map') return '例如 China';
  if (subtype.type === 'tree') return `子节点 ${rowIndex + 1}`;
  if (subtype.type === 'parallel') return `维度 ${rowIndex + 1}`;
  return `类别 ${rowIndex + 1}`;
}
