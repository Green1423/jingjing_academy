import type { ChartOptionContext } from './chartOptionContext.ts';
import {
  numericSeriesData,
} from './chartOptionHelpers.ts';

/** Chart-family builder for line, bar, area base. */
export function buildCartesianChartOption(ctx: ChartOptionContext): any | undefined {
  const { spec, type, variant, secondaryColor, tertiaryColor, colorAt, labels, series, showLegend, common, axis, grid, textColor, accentColor } = ctx;

  if (type === 'line') {
    if (variant === 'stack') {
      return {
        ...common,
        grid: { ...grid, bottom: showLegend ? 48 : 30 },
        xAxis: { type: 'category', data: labels, boundaryGap: false, ...axis },
        yAxis: { type: 'value', ...axis },
        series: series.map((item, index) => ({
          name: item.name,
          type: 'line',
          stack: 'total',
          data: numericSeriesData(item.data),
          smooth: false,
          symbolSize: 5,
          lineStyle: { width: 2, color: colorAt(index) },
          itemStyle: { color: colorAt(index) },
        })),
      };
    }
    if (variant === 'gradientLine') {
      return {
        ...common,
        grid: { ...grid, bottom: showLegend ? 48 : 30 },
        xAxis: { type: 'category', data: labels, boundaryGap: false, ...axis },
        yAxis: { type: 'value', ...axis },
        series: series.map((item, index) => {
          const startColor = colorAt(index);
          const endColor = colorAt(index + 1);
          return {
            name: item.name,
            type: 'line',
            data: numericSeriesData(item.data),
            smooth: false,
            symbolSize: 6,
            itemStyle: { color: startColor },
            lineStyle: {
              width: 3,
              color: {
                type: 'linear',
                x: 0,
                y: 0,
                x2: 1,
                y2: 0,
                colorStops: [
                  { offset: 0, color: startColor },
                  { offset: 1, color: endColor },
                ],
              },
            },
          };
        }),
      };
    }
    if (variant === 'areaPieces') {
      const values = numericSeriesData(series[0].data).filter((value) => Number.isFinite(value));
      const lowest = values.length > 0 ? Math.min(...values) : 0;
      const highest = values.length > 0 ? Math.max(...values) : 1;
      const span = highest - lowest || 1;
      return {
        ...common,
        grid: { ...grid, bottom: showLegend ? 48 : 34 },
        xAxis: { type: 'category', data: labels, boundaryGap: false, ...axis },
        yAxis: { type: 'value', ...axis },
        visualMap: {
          show: false,
          type: 'piecewise',
          dimension: 1,
          pieces: [
            { lte: lowest + span / 3, color: tertiaryColor },
            { gt: lowest + span / 3, lte: lowest + (span * 2) / 3, color: secondaryColor },
            { gt: lowest + (span * 2) / 3, color: accentColor },
          ],
        },
        series: series.map((item) => ({
          name: item.name,
          type: 'line',
          data: numericSeriesData(item.data),
          smooth: false,
          symbolSize: 6,
          areaStyle: { opacity: 0.35 },
          lineStyle: { width: 2 },
        })),
      };
    }
    if (variant === 'bump') {
      if (series.length < 2) {
        throw new Error('凹凸排名图至少需要 2 个系列');
      }
      const values = series.map((item) => numericSeriesData(item.data));
      const rankNames = series.map((_, index) => `第 ${index + 1} 名`);
      const ranks: string[][] = series.map(() => []);
      labels.forEach((_, rowIndex) => {
        const order = values
          .map((data, seriesIndex) => ({ seriesIndex, value: data[rowIndex] ?? 0 }))
          .sort((left, right) => right.value - left.value);
        order.forEach((entry, rank) => {
          ranks[entry.seriesIndex].push(rankNames[rank]);
        });
      });
      return {
        ...common,
        grid: { ...grid, top: spec.title ? 48 : 28, bottom: showLegend ? 48 : 30 },
        xAxis: { type: 'category', data: labels, boundaryGap: true, ...axis },
        yAxis: { type: 'category', data: rankNames, inverse: true, ...axis },
        series: series.map((item, index) => ({
          name: item.name,
          type: 'line',
          data: ranks[index],
          smooth: false,
          symbol: 'circle',
          symbolSize: 8,
          lineStyle: { width: 2.5, color: colorAt(index) },
          itemStyle: { color: colorAt(index) },
        })),
      };
    }
    if (variant === 'log') {
      if (series.some((item) => numericSeriesData(item.data).some((value) => !(value > 0)))) {
        throw new Error('对数轴折线图的所有数据必须大于 0');
      }
      return {
        ...common,
        grid,
        xAxis: { type: 'category', data: labels, boundaryGap: false, ...axis },
        yAxis: { type: 'log', logBase: 10, ...axis },
        series: series.map((item, index) => ({
          name: item.name,
          type: 'line',
          data: numericSeriesData(item.data),
          smooth: false,
          symbolSize: 6,
          lineStyle: { width: 2, color: colorAt(index) },
          itemStyle: { color: colorAt(index) },
        })),
      };
    }
    if (variant === 'markLine') {
      return {
        ...common,
        grid: { ...grid, top: spec.title ? 52 : 34, bottom: showLegend ? 48 : 30 },
        xAxis: { type: 'category', data: labels, boundaryGap: false, ...axis },
        yAxis: { type: 'value', ...axis },
        series: series.map((item, index) => ({
          name: item.name,
          type: 'line',
          data: numericSeriesData(item.data),
          smooth: false,
          symbolSize: 6,
          lineStyle: { width: 2, color: colorAt(index) },
          itemStyle: { color: colorAt(index) },
          ...(index === 0
            ? {
                markLine: {
                  silent: true,
                  symbol: 'none',
                  label: {
                    position: 'insideEndTop',
                    color: textColor,
                    fontSize: 10,
                    formatter: '{b} {c}',
                  },
                  data: [
                    {
                      type: 'average',
                      name: '平均',
                      lineStyle: { color: accentColor, type: 'dashed', width: 1 },
                    },
                    {
                      type: 'max',
                      name: '最高',
                      lineStyle: { color: tertiaryColor, type: 'solid', width: 1 },
                    },
                    {
                      type: 'min',
                      name: '最低',
                      lineStyle: { color: secondaryColor, type: 'dotted', width: 1 },
                    },
                  ],
                },
              }
            : {}),
        })),
      };
    }
    if (variant === 'yCategory') {
      return {
        ...common,
        grid: {
          ...grid,
          left: 58,
          right: 20,
          top: spec.title ? 52 : 30,
          bottom: showLegend ? 44 : 28,
        },
        xAxis: { type: 'value', ...axis },
        yAxis: { type: 'category', data: labels, inverse: true, ...axis },
        series: series.map((item, index) => ({
          name: item.name,
          type: 'line',
          data: numericSeriesData(item.data).slice(0, labels.length || undefined),
          smooth: false,
          symbolSize: 6,
          lineStyle: { width: 2, color: colorAt(index) },
          itemStyle: { color: colorAt(index) },
        })),
      };
    }
    if (variant === 'polar') {
      return {
        ...common,
        polar: {
          radius: ['10%', '68%'],
          center: ['50%', spec.title ? '56%' : '50%'],
        },
        angleAxis: { type: 'category', data: labels, boundaryGap: false, ...axis },
        radiusAxis: { type: 'value', ...axis },
        series: series.map((item, index) => ({
          name: item.name,
          type: 'line',
          coordinateSystem: 'polar',
          data: numericSeriesData(item.data),
          smooth: false,
          symbolSize: 5,
          lineStyle: { width: 2, color: colorAt(index) },
          itemStyle: { color: colorAt(index) },
        })),
      };
    }
    if (variant === 'confidenceBand') {
      const first = series[0];
      const centerValues = numericSeriesData(first.data).slice(0, labels.length || undefined);
      const spreads = centerValues.map((value) => Math.max(1, Math.abs(value) * 0.12));
      const lower = centerValues.map((value, index) =>
        Number((value - spreads[index]).toFixed(3)),
      );
      const band = spreads.map((spread) => Number((spread * 2).toFixed(3)));
      return {
        ...common,
        legend: undefined,
        grid: { ...grid, bottom: 30 },
        xAxis: { type: 'category', data: labels, boundaryGap: false, ...axis },
        yAxis: { type: 'value', ...axis },
        series: [
          {
            name: '__lower__',
            type: 'line',
            data: lower,
            stack: 'confidence',
            symbol: 'none',
            silent: true,
            lineStyle: { opacity: 0 },
            areaStyle: { opacity: 0 },
            z: 1,
          },
          {
            name: '__band__',
            type: 'line',
            data: band,
            stack: 'confidence',
            symbol: 'none',
            silent: true,
            lineStyle: { opacity: 0 },
            areaStyle: { opacity: 0.24, color: accentColor },
            z: 1,
          },
          {
            name: first.name,
            type: 'line',
            data: centerValues,
            smooth: false,
            symbolSize: 6,
            lineStyle: { width: 2.2, color: accentColor },
            itemStyle: { color: accentColor },
            z: 3,
          },
        ],
      };
    }
  }

  const isBar = type === 'bar';
  const isArea = type === 'area' || variant === 'area' || variant === 'stackedArea';
  const isStacked =
    variant === 'stacked' ||
    variant === 'horizontalStacked' ||
    variant === 'stackedArea' ||
    (type === 'area' && !spec.variant && series.length > 1);
  const isHorizontal = variant === 'horizontal' || variant === 'horizontalStacked';
  const isRounded = variant === 'rounded';
  const isSmooth =
    variant === 'smooth' || variant === 'area' || variant === 'stackedArea' || type === 'area';
  const categoryAxis = {
    type: 'category',
    data: labels,
    boundaryGap: isBar,
    ...axis,
  };
  const valueAxis = { type: 'value', ...axis };

  return {
    ...common,
    grid,
    xAxis: isHorizontal ? valueAxis : categoryAxis,
    yAxis: isHorizontal ? categoryAxis : valueAxis,
    series: series.map((item) => {
      const nums = numericSeriesData(item.data);
      if (isBar) {
        return {
          name: item.name,
          type: 'bar',
          data: nums,
          ...(isStacked ? { stack: 'total' } : {}),
          barMaxWidth: 44,
          itemStyle: {
            borderRadius: isRounded
              ? isHorizontal
                ? [0, 10, 10, 0]
                : [10, 10, 0, 0]
              : isHorizontal
                ? [0, 4, 4, 0]
                : [4, 4, 0, 0],
          },
        };
      }
      return {
        name: item.name,
        type: 'line',
        data: nums,
        smooth: isSmooth,
        ...(variant === 'step' ? { step: 'middle' } : {}),
        ...(isStacked ? { stack: 'total' } : {}),
        symbolSize: 6,
        ...(isArea ? { areaStyle: { opacity: 0.22 } } : {}),
      };
    }),
  };
}
