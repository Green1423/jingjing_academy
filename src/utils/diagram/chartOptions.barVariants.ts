import type { ChartOptionContext } from './chartOptionContext.ts';
import {
  numericSeriesData,
} from './chartOptionHelpers.ts';

/** Chart-family builder for bar variants. */
export function buildBarVariantChartOption(ctx: ChartOptionContext): any | undefined {
  const { spec, type, variant, tertiaryColor, colorAt, labels, series, shownSeries, showLegend, common, axis, grid, textColor, accentColor } = ctx;

  if (type === 'bar' && variant === 'waterfall') {
    const first = shownSeries[0];
    const nums = numericSeriesData(first.data).slice(0, labels.length || undefined);
    const placeholder: number[] = [];
    const increments: Array<{ value: number; itemStyle: { color: string; opacity?: number } }> =
      [];
    let running = 0;
    for (const value of nums) {
      if (value >= 0) {
        placeholder.push(running);
        increments.push({ value, itemStyle: { color: accentColor } });
        running += value;
      } else {
        running += value;
        placeholder.push(running);
        increments.push({ value: Math.abs(value), itemStyle: { color: accentColor, opacity: 0.45 } });
      }
    }
    return {
      ...common,
      legend: undefined,
      grid,
      xAxis: { type: 'category', data: labels, ...axis },
      yAxis: { type: 'value', ...axis },
      series: [
        {
          name: '__placeholder__',
          type: 'bar',
          stack: 'total',
          data: placeholder,
          silent: true,
          barMaxWidth: 44,
          itemStyle: { color: 'transparent' },
          emphasis: { disabled: true },
        },
        {
          name: first.name,
          type: 'bar',
          stack: 'total',
          data: increments,
          barMaxWidth: 44,
        },
      ],
    };
  }

  if (type === 'bar' && variant === 'sorted') {
    const valuesBySeries = series.map((item) => numericSeriesData(item.data));
    const order = labels
      .map((_, index) => index)
      .sort((left, right) => {
        const totalLeft = valuesBySeries.reduce((sum, data) => sum + (data[left] ?? 0), 0);
        const totalRight = valuesBySeries.reduce((sum, data) => sum + (data[right] ?? 0), 0);
        return totalRight - totalLeft;
      });
    const sortedLabels = order.map((index) => labels[index] ?? '');
    const singleSeries = series.length === 1;
    return {
      ...common,
      grid,
      xAxis: { type: 'category', data: sortedLabels, ...axis },
      yAxis: { type: 'value', ...axis },
      series: series.map((item, seriesIndex) => ({
        name: item.name,
        type: 'bar',
        data: order.map((index) => valuesBySeries[seriesIndex][index] ?? 0),
        barMaxWidth: 44,
        itemStyle: { borderRadius: [4, 4, 0, 0] },
        ...(singleSeries
          ? { label: { show: true, position: 'top', color: textColor, fontSize: 10 } }
          : {}),
      })),
    };
  }

  if (type === 'bar' && variant === 'background') {
    return {
      ...common,
      grid,
      xAxis: { type: 'category', data: labels, ...axis },
      yAxis: { type: 'value', ...axis },
      series: series.map((item) => ({
        name: item.name,
        type: 'bar',
        data: numericSeriesData(item.data),
        barMaxWidth: 44,
        showBackground: true,
        backgroundStyle: { color: accentColor, opacity: 0.12, borderRadius: [4, 4, 0, 0] },
        itemStyle: { borderRadius: [4, 4, 0, 0] },
      })),
    };
  }

  if (type === 'bar' && variant === 'positiveNegative') {
    return {
      ...common,
      grid,
      xAxis: { type: 'category', data: labels, ...axis },
      yAxis: { type: 'value', ...axis },
      series: series.map((item, seriesIndex) => ({
        name: item.name,
        type: 'bar',
        barMaxWidth: 36,
        data: numericSeriesData(item.data).map((value) => ({
          value,
          itemStyle: {
            color: value >= 0 ? accentColor : tertiaryColor,
            borderRadius: value >= 0 ? [4, 4, 0, 0] : [0, 0, 4, 4],
          },
        })),
        ...(seriesIndex === 0
          ? {
              markLine: {
                silent: true,
                symbol: 'none',
                lineStyle: { color: textColor, opacity: 0.45, type: 'dashed' },
                label: { show: false },
                data: [{ yAxis: 0 }],
              },
            }
          : {}),
      })),
    };
  }

  if (type === 'bar' && variant === 'rotateLabels') {
    return {
      ...common,
      grid: { ...grid, bottom: showLegend ? 46 : 34 },
      xAxis: {
        type: 'category',
        data: labels,
        boundaryGap: true,
        ...axis,
        axisLabel: { color: textColor, fontSize: 10, rotate: 40, interval: 0 },
      },
      yAxis: { type: 'value', ...axis },
      series: series.map((item) => ({
        name: item.name,
        type: 'bar',
        data: numericSeriesData(item.data),
        barMaxWidth: 40,
        itemStyle: { borderRadius: [6, 6, 0, 0] },
      })),
    };
  }

  if (type === 'bar' && variant === 'stackNormalization') {
    const valuesBySeries = series.map((item) => numericSeriesData(item.data));
    const totals = labels.map((_, index) =>
      valuesBySeries.reduce((sum, data) => sum + Math.max(0, data[index] ?? 0), 0),
    );
    return {
      ...common,
      grid,
      xAxis: { type: 'category', data: labels, ...axis },
      yAxis: {
        type: 'value',
        min: 0,
        max: 100,
        ...axis,
        axisLabel: { ...axis.axisLabel, formatter: '{value}%' },
      },
      series: series.map((item, seriesIndex) => ({
        name: item.name,
        type: 'bar',
        stack: 'total',
        barMaxWidth: 44,
        data: totals.map((total, rowIndex) => {
          const value = Math.max(0, valuesBySeries[seriesIndex][rowIndex] ?? 0);
          return total > 0 ? Number(((value / total) * 100).toFixed(2)) : 0;
        }),
        itemStyle: { borderRadius: [3, 3, 0, 0] },
      })),
    };
  }

  if (type === 'bar' && variant === 'stackRounded') {
    return {
      ...common,
      grid,
      xAxis: { type: 'category', data: labels, ...axis },
      yAxis: { type: 'value', ...axis },
      series: series.map((item) => ({
        name: item.name,
        type: 'bar',
        stack: 'total',
        data: numericSeriesData(item.data),
        barMaxWidth: 44,
        itemStyle: { borderRadius: [6, 6, 0, 0] },
      })),
    };
  }

  if (type === 'bar' && variant === 'gradient') {
    return {
      ...common,
      grid,
      xAxis: { type: 'category', data: labels, ...axis },
      yAxis: { type: 'value', ...axis },
      series: series.map((item, index) => {
        const color = colorAt(index);
        return {
          name: item.name,
          type: 'bar',
          data: numericSeriesData(item.data),
          barMaxWidth: 44,
          itemStyle: {
            borderRadius: [6, 6, 0, 0],
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color },
                { offset: 1, color: 'transparent' },
              ],
            },
          },
        };
      }),
    };
  }

  if (type === 'bar' && variant === 'staggerNegative') {
    const first = shownSeries[0];
    const nums = numericSeriesData(first.data).slice(0, labels.length || undefined);
    return {
      ...common,
      grid,
      xAxis: { type: 'category', data: labels, ...axis },
      yAxis: { type: 'value', ...axis },
      series: [
        {
          name: first.name,
          type: 'bar',
          barMaxWidth: 36,
          data: nums.map((value) => ({
            value,
            itemStyle: {
              color: value >= 0 ? accentColor : tertiaryColor,
              borderRadius: value >= 0 ? [4, 4, 0, 0] : [0, 0, 4, 4],
            },
            label: {
              show: true,
              position: value >= 0 ? 'top' : 'bottom',
              formatter: value > 0 ? `+${value}` : String(value),
              color: value >= 0 ? accentColor : tertiaryColor,
              fontSize: 10,
              fontWeight: 600,
            },
          })),
          markLine: {
            silent: true,
            symbol: 'none',
            lineStyle: { color: textColor, opacity: 0.45, type: 'dashed' },
            label: { show: false },
            data: [{ yAxis: 0 }],
          },
        },
      ],
    };
  }

  if (type === 'bar' && variant === 'richText') {
    return {
      ...common,
      grid: { ...grid, top: spec.title ? 60 : 36 },
      xAxis: { type: 'category', data: labels, ...axis },
      yAxis: { type: 'value', ...axis },
      series: series.map((item) => ({
        name: item.name,
        type: 'bar',
        data: numericSeriesData(item.data),
        barMaxWidth: 36,
        itemStyle: { borderRadius: [5, 5, 0, 0] },
        label: {
          show: true,
          position: 'top',
          formatter: '{name|{b}}\n{value|{c}}',
          rich: {
            name: { color: textColor, fontSize: 10, lineHeight: 14 },
            value: { color: accentColor, fontSize: 11, fontWeight: 'bold', lineHeight: 15 },
          },
        },
      })),
    };
  }

  if (type === 'bar' && variant === 'mixedLineBar') {
    if (series.length < 2) {
      throw new Error('折柱混合图至少需要 2 个系列（第 1 个为柱状，其余为折线）');
    }
    return {
      ...common,
      grid: { ...grid, top: spec.title ? 58 : 32, right: 26, bottom: showLegend ? 48 : 30 },
      xAxis: { type: 'category', data: labels, ...axis },
      yAxis: [
        {
          type: 'value',
          name: series[0].name,
          nameTextStyle: { color: textColor, fontSize: 10 },
          ...axis,
        },
        {
          type: 'value',
          name: series[1].name,
          nameTextStyle: { color: textColor, fontSize: 10 },
          ...axis,
          splitLine: { show: false },
        },
      ],
      series: series.map((item, index) =>
        index === 0
          ? {
              name: item.name,
              type: 'bar',
              yAxisIndex: 0,
              data: numericSeriesData(item.data),
              barMaxWidth: 36,
              itemStyle: { color: colorAt(0), borderRadius: [5, 5, 0, 0] },
            }
          : {
              name: item.name,
              type: 'line',
              yAxisIndex: 1,
              data: numericSeriesData(item.data),
              smooth: true,
              symbol: 'circle',
              symbolSize: 6,
              lineStyle: { width: 2.2, color: colorAt(index) },
              itemStyle: { color: colorAt(index) },
            },
      ),
    };
  }

  if (type === 'bar' && variant === 'multipleYAxes') {
    if (series.length < 2) {
      throw new Error('多纵轴柱状图至少需要 2 个系列（分别使用独立纵轴）');
    }
    const axes = series.slice(0, 3).map((item, index) => {
      const base = {
        type: 'value',
        name: item.name,
        nameTextStyle: { color: textColor, fontSize: 10 },
        ...axis,
        position: index === 0 ? 'left' : 'right',
        offset: index === 2 ? 38 : 0,
      };
      return index === 0 ? base : { ...base, splitLine: { show: false } };
    });
    return {
      ...common,
      grid: {
        ...grid,
        top: spec.title ? 58 : 32,
        right: series.length >= 3 ? 72 : 22,
        bottom: showLegend ? 48 : 30,
      },
      xAxis: { type: 'category', data: labels, ...axis },
      yAxis: axes,
      series: series.map((item, index) => {
        const axisIndex = Math.min(index, axes.length - 1);
        const color = colorAt(index);
        if (axisIndex >= 2) {
          return {
            name: item.name,
            type: 'line',
            yAxisIndex: axisIndex,
            data: numericSeriesData(item.data),
            smooth: true,
            symbolSize: 5,
            lineStyle: { width: 2, color },
            itemStyle: { color },
          };
        }
        return {
          name: item.name,
          type: 'bar',
          yAxisIndex: axisIndex,
          data: numericSeriesData(item.data),
          barMaxWidth: 28,
          itemStyle: { color, borderRadius: [4, 4, 0, 0] },
        };
      }),
    };
  }
}
