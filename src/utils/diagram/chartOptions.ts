import { CHART_TYPES, type ChartSpec } from '../chartTemplates.ts';
import { chartAxisStyle } from './chartOptionHelpers.ts';
import type { ChartOptionContext } from './chartOptionContext.ts';
import { buildCartesianExtraChartOption } from './chartOptions.cartesianExtras.ts';
import { buildRelationshipChartOption } from './chartOptions.relationships.ts';
import { buildBarVariantChartOption } from './chartOptions.barVariants.ts';
import { buildPieGaugeChartOption } from './chartOptions.pieGauge.ts';
import { buildStatisticalChartOption } from './chartOptions.statistical.ts';
import { buildCartesianChartOption } from './chartOptions.cartesian.ts';


export function buildChartOption(
  spec: ChartSpec,
  textColor: string,
  borderColor: string,
  accentColor: string,
  /** Theme palette [primary, secondary, tertiary] used by multi-color styles. */
  paletteColors?: string[],
  /** Neutral surface token used for regions without data on maps. */
  neutralColor?: string,
) {
  if (!spec || typeof spec !== 'object' || !(CHART_TYPES as readonly string[]).includes(spec.type)) {
    throw new Error(
      'chart 块需要 JSON：type 为 ' + CHART_TYPES.join(' / ') + '；可选 variant 见图表构建器',
    );
  }
  if (!Array.isArray(spec.series) || spec.series.length === 0) {
    throw new Error('chart 块的 series 至少需要一个数据系列');
  }
  const type = spec.type;
  const variant = spec.variant ?? (type === 'area' ? 'area' : 'basic');
  const palette =
    Array.isArray(paletteColors) && paletteColors.some((color) => typeof color === 'string' && color.trim())
      ? paletteColors.filter((color) => typeof color === 'string' && color.trim())
      : [accentColor, accentColor, borderColor];
  const secondaryColor = palette[1] || accentColor;
  const tertiaryColor = palette[2] || secondaryColor;
  const neutral = neutralColor || borderColor;
  const colorAt = (index: number) => palette[index % palette.length] || accentColor;
  const labels = Array.isArray(spec.labels) ? spec.labels.map(String) : [];
  const series = spec.series.map((item, index) => ({
    name: String(item?.name ?? `系列 ${index + 1}`),
    data: Array.isArray(item?.data) ? item.data : [],
  }));
  const firstSeriesOnly =
    ([
      'pie',
      'gauge',
      'funnel',
      'treemap',
      'sunburst',
      'tree',
      'calendar',
      'graph',
      'sankey',
      'map',
    ].includes(type) &&
      !(type === 'pie' && variant === 'nested') &&
      !(type === 'funnel' && variant === 'compare')) ||
    (type === 'line' && variant === 'confidenceBand') ||
    (type === 'bar' && variant === 'staggerNegative') ||
    (type === 'custom' && variant === 'histogram');
  const shownSeries = firstSeriesOnly ? series.slice(0, 1) : series;
  const legendTypes = [
    'bar',
    'line',
    'area',
    'scatter',
    'radar',
    'heatmap',
    'candlestick',
    'boxplot',
    'pictorialBar',
  ];
  const showLegend =
    type === 'pie' ||
    type === 'themeRiver' ||
    (type === 'funnel' && variant === 'compare') ||
    (legendTypes.includes(type) &&
      variant !== 'waterfall' &&
      (shownSeries.length > 1 || (type === 'candlestick' && variant === 'ma')));
  const common: any = {
    backgroundColor: 'transparent',
    animation: false,
    textStyle: {
      color: textColor,
      fontFamily: '"Microsoft YaHei", "Segoe UI", system-ui, sans-serif',
    },
    title: spec.title
      ? {
          text: String(spec.title),
          left: 'center',
          top: 4,
          textStyle: { color: textColor, fontSize: 14, fontWeight: 600 },
        }
      : undefined,
    // Deliberately no tooltip: the builder note cards are compact and the
    // browser default white tooltip looked out of place in the dark app.
    legend: showLegend
      ? { bottom: 0, textStyle: { color: textColor, fontSize: 11 }, icon: 'roundRect' }
      : undefined,
  };
  const axis = chartAxisStyle(textColor, borderColor);
  const grid = {
    left: 44,
    right: 18,
    top: spec.title ? 42 : 18,
    bottom: showLegend ? 44 : 30,
    containLabel: true,
  };
  const assertVariant = (allowed: string[]) => {
    if (!allowed.includes(variant)) {
      throw new Error(
        `不支持的 ${type} 图表变体：${variant}（可用变体：${allowed.join(' / ')}）`,
      );
    }
  };

  const context: ChartOptionContext = {
    spec, type, variant, secondaryColor, tertiaryColor, neutral, colorAt, labels,
    series, shownSeries, showLegend, common, axis, grid, assertVariant,
    textColor, borderColor, accentColor,
  };
  for (const build of [
    buildCartesianExtraChartOption,
    buildRelationshipChartOption,
    buildBarVariantChartOption,
    buildPieGaugeChartOption,
    buildStatisticalChartOption,
    buildCartesianChartOption,
  ]) {
    const option = build(context);
    if (option !== undefined) return option;
  }
}
