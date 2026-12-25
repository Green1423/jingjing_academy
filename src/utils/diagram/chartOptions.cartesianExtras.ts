import type { ChartOptionContext } from './chartOptionContext.ts';
import {
  chartTupleData,
  finiteNumber,
  movingAverage,
  numericSeriesData,
} from './chartOptionHelpers.ts';

/** Chart-family builder for lines, map, custom, candlestick and boxplot. */
export function buildCartesianExtraChartOption(ctx: ChartOptionContext): any | undefined {
  const { spec, type, variant, secondaryColor, tertiaryColor, neutral, colorAt, labels, series, shownSeries, showLegend, common, axis, grid, assertVariant, textColor, borderColor, accentColor } = ctx;

  if (type === 'lines') {
    assertVariant(['basic', 'effect']);
    const tuplesBySeries = series.map((item) => chartTupleData(item.data, 4));
    if (!tuplesBySeries.some((data) => data.length > 0)) {
      throw new Error('路径图需要每组数据为 [起点X, 起点Y, 终点X, 终点Y] 四元数值数组');
    }
    const isEffect = variant === 'effect';
    // `lines` on cartesian2d does not feed axis extents, so compute explicit
    // "nice" domains from every start/end point (otherwise ECharts falls back
    // to a 0..1 scale and endpoints shoot outside the grid).
    const allTuples = tuplesBySeries.flat();
    const niceExtent = (values: number[]): [number, number] => {
      let min = Math.min(...values);
      let max = Math.max(...values);
      if (min === max) {
        const pad = Math.max(1, Math.abs(min) * 0.1);
        min -= pad;
        max += pad;
      }
      const roughStep = (max - min) / 5;
      const magnitude = 10 ** Math.floor(Math.log10(roughStep));
      const normalized = roughStep / magnitude;
      const step = (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) * magnitude;
      const lower = Math.floor(min / step + 1e-9) * step;
      const upper = Math.ceil(max / step - 1e-9) * step;
      return [Number(lower.toPrecision(12)), Number(upper.toPrecision(12))];
    };
    const [xMin, xMax] = niceExtent(allTuples.flatMap((tuple) => [tuple[0], tuple[2]]));
    const [yMin, yMax] = niceExtent(allTuples.flatMap((tuple) => [tuple[1], tuple[3]]));
    return {
      ...common,
      animation: isEffect,
      grid: { ...grid, top: spec.title ? 48 : 24, bottom: showLegend ? 48 : 34 },
      xAxis: { type: 'value', min: xMin, max: xMax, ...axis },
      yAxis: { type: 'value', min: yMin, max: yMax, ...axis },
      series: series.map((item, index) => ({
        type: 'lines',
        coordinateSystem: 'cartesian2d',
        name: item.name,
        polyline: false,
        data: tuplesBySeries[index].map((tuple) => ({
          coords: [
            [tuple[0], tuple[1]],
            [tuple[2], tuple[3]],
          ],
        })),
        lineStyle: {
          color: colorAt(index),
          width: isEffect ? 1.5 : 2,
          opacity: isEffect ? 0.35 : 0.75,
          curveness: isEffect ? 0.2 : 0,
        },
        ...(isEffect
          ? {
              effect: {
                show: true,
                symbol: 'arrow',
                symbolSize: 5,
                period: 6,
                trailLength: 0.7,
                color: colorAt(index),
              },
            }
          : {}),
        z: 3,
      })),
    };
  }

  if (type === 'map') {
    assertVariant(['basic', 'labels']);
    const isLabels = variant === 'labels';
    const first = shownSeries[0];
    const values = numericSeriesData(first.data);
    const mapData = labels
      .map((name, index) => ({
        name: name.trim(),
        value: finiteNumber(values[index]),
      }))
      .filter((entry) => entry.name !== '');
    if (mapData.length === 0) {
      throw new Error('地图需要至少一个非空区域名称（labels，例如 China、United States）');
    }
    const nums = mapData.map((entry) => entry.value);
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    const dataNames = new Set(mapData.map((entry) => entry.name));
    return {
      ...common,
      visualMap: {
        show: !isLabels,
        min,
        max: max === min ? min + 1 : max,
        left: 'center',
        bottom: 4,
        orient: 'horizontal',
        itemWidth: 10,
        itemHeight: isLabels ? 90 : 110,
        text: ['高', '低'],
        textStyle: { color: textColor, fontSize: 10 },
        inRange: { color: [tertiaryColor, secondaryColor, accentColor] },
        calculable: false,
      },
      series: [
        {
          type: 'map',
          map: 'world',
          name: first.name,
          roam: false,
          selectedMode: false,
          top: spec.title ? 44 : 14,
          bottom: isLabels ? 14 : 46,
          left: 8,
          right: 8,
          label: isLabels
            ? {
                show: true,
                color: textColor,
                fontSize: 8,
                formatter: (params: any) =>
                  dataNames.has(String(params?.name ?? '')) ? String(params.name) : '',
              }
            : { show: false },
          itemStyle: {
            areaColor: neutral,
            borderColor: borderColor,
            borderWidth: 0.5,
          },
          emphasis: {
            label: { show: isLabels, color: textColor, fontSize: 8 },
            itemStyle: { areaColor: accentColor },
          },
          data: mapData,
        },
      ],
    };
  }

  if (type === 'custom') {
    assertVariant(['histogram', 'gantt']);
    if (variant === 'histogram') {
      const first = shownSeries[0];
      const samples = numericSeriesData(first.data).filter((value) => Number.isFinite(value));
      if (samples.length === 0) {
        throw new Error('直方图至少需要一个有效样本数值');
      }
      const min = Math.min(...samples);
      const max = Math.max(...samples);
      const span = max - min;
      const binCount =
        span === 0 ? 1 : Math.max(4, Math.min(12, Math.round(Math.sqrt(samples.length) * 1.5)));
      const binWidth = span === 0 ? 1 : span / binCount;
      const bins = Array.from({ length: binCount }, (_, index) => ({
        start: min + index * binWidth,
        end: min + (index + 1) * binWidth,
        count: 0,
      }));
      for (const sample of samples) {
        const index = Math.min(
          binCount - 1,
          Math.max(0, Math.floor((sample - min) / binWidth)),
        );
        bins[index].count += 1;
      }
      return {
        ...common,
        grid: { ...grid, left: 42, right: 18, top: spec.title ? 46 : 20, bottom: 32 },
        xAxis: {
          type: 'value',
          min: bins[0].start,
          max: bins[bins.length - 1].end,
          ...axis,
        },
        yAxis: { type: 'value', min: 0, minInterval: 1, ...axis },
        series: [
          {
            type: 'custom',
            name: '频数',
            coordinateSystem: 'cartesian2d',
            encode: { x: [0, 1], y: 2 },
            data: bins.map((bin) => [bin.start, bin.end, bin.count]),
            renderItem: (_params: any, api: any) => {
              const start = api.coord([api.value(0), 0]);
              const end = api.coord([api.value(1), api.value(2)]);
              const base = api.coord([api.value(0), 0]);
              const width = Math.max(1, end[0] - start[0] - 2);
              const height = Math.max(0, base[1] - end[1]);
              return {
                type: 'rect',
                shape: {
                  x: start[0] + 1,
                  y: end[1],
                  width,
                  height,
                  r: [3, 3, 0, 0],
                },
                style: {
                  fill: accentColor,
                  stroke: borderColor,
                  lineWidth: 0.5,
                },
              };
            },
          },
        ],
      };
    }
    if (series.length < 2) {
      throw new Error('甘特图至少需要 2 个系列（第 1 个为开始时间，第 2 个为持续时长）');
    }
    const starts = numericSeriesData(series[0].data);
    const durations = numericSeriesData(series[1].data);
    if (durations.some((duration) => duration < 0)) {
      throw new Error('甘特图的持续时长不能为负数');
    }
    if (labels.length === 0) {
      throw new Error('甘特图需要至少一个任务标签');
    }
    const rows = labels.map((_, index) => {
      const start = starts[index] ?? 0;
      const duration = Math.max(0, durations[index] ?? 0);
      return {
        value: [start, start + duration, index],
        itemStyle: { color: colorAt(index) },
      };
    });
    return {
      ...common,
      grid: { ...grid, left: 56, right: 24, top: spec.title ? 48 : 22, bottom: 30 },
      xAxis: { type: 'value', ...axis },
      yAxis: { type: 'category', data: labels, inverse: true, ...axis },
      series: [
        {
          type: 'custom',
          name: series[0].name,
          coordinateSystem: 'cartesian2d',
          encode: { x: [0, 1], y: 2 },
          clip: true,
          data: rows,
          renderItem: (_params: any, api: any) => {
            const categoryIndex = api.value(2);
            const start = api.coord([api.value(0), categoryIndex]);
            const end = api.coord([api.value(1), categoryIndex]);
            const bandHeight = api.size([0, 1])[1];
            const height = Math.max(8, Math.min(22, bandHeight * 0.55));
            return {
              type: 'rect',
              shape: {
                x: start[0],
                y: start[1] - height / 2,
                width: Math.max(2, end[0] - start[0]),
                height,
                r: 4,
              },
              style: {
                fill: api.visual('color') || accentColor,
                stroke: borderColor,
                lineWidth: 0.5,
                opacity: 0.9,
              },
            };
          },
        },
      ],
    };
  }

  if (type === 'candlestick' || type === 'boxplot') {
    assertVariant(
      type === 'candlestick'
        ? ['basic', 'ma', 'hollow', 'large', 'amplitude']
        : ['basic', 'horizontal'],
    );
    const tupleLength = type === 'candlestick' ? 4 : 5;
    const tuplesBySeries = series.map((item) => chartTupleData(item.data, tupleLength));
    if (!tuplesBySeries.some((data) => data.length > 0)) {
      throw new Error(
        type === 'candlestick'
          ? 'K 线图需要每组数据为 [开盘, 收盘, 最低, 最高] 四元数值数组'
          : '箱线图需要每组数据为 [最小值, Q1, 中位数, Q3, 最大值] 五元数值数组',
      );
    }
    if (type === 'boxplot') {
      const horizontal = variant === 'horizontal';
      return {
        ...common,
        grid: horizontal
          ? { ...grid, left: 56, right: 22, top: spec.title ? 46 : 18, bottom: showLegend ? 48 : 30 }
          : { ...grid, bottom: showLegend ? 48 : 30 },
        xAxis: horizontal
          ? { type: 'value', scale: true, ...axis }
          : { type: 'category', data: labels, boundaryGap: true, ...axis },
        yAxis: horizontal
          ? { type: 'category', data: labels, boundaryGap: true, ...axis }
          : { type: 'value', scale: true, ...axis },
        series: series.map((item, index) => ({
          name: item.name,
          type: 'boxplot',
          data: tuplesBySeries[index],
          boxWidth: [10, 30],
          itemStyle: { borderColor: accentColor, borderWidth: 1.2 },
        })),
      };
    }
    const isMa = variant === 'ma';
    const isHollow = variant === 'hollow';
    const isLarge = variant === 'large';
    if (variant === 'amplitude') {
      const firstTuples = tuplesBySeries[0] ?? [];
      return {
        ...common,
        grid: [
          { left: 48, right: 18, top: spec.title ? 46 : 16, height: '50%' },
          { left: 48, right: 18, top: '70%', bottom: showLegend ? 32 : 24 },
        ],
        xAxis: [
          { type: 'category', data: labels, boundaryGap: true, ...axis, axisLabel: { show: false } },
          { type: 'category', data: labels, boundaryGap: true, ...axis, gridIndex: 1 },
        ],
        yAxis: [
          { type: 'value', scale: true, ...axis, gridIndex: 0 },
          {
            type: 'value',
            scale: true,
            ...axis,
            gridIndex: 1,
            splitNumber: 2,
            axisLabel: { show: false },
          },
        ],
        series: [
          ...series.map((item, index) => ({
            name: item.name,
            type: 'candlestick',
            data: tuplesBySeries[index],
            barMaxWidth: 18,
            xAxisIndex: 0,
            yAxisIndex: 0,
          })),
          {
            name: '振幅（最高−最低）',
            type: 'bar',
            xAxisIndex: 1,
            yAxisIndex: 1,
            barMaxWidth: 12,
            data: firstTuples.map((tuple) => ({
              value: Number((tuple[3] - tuple[2]).toFixed(4)),
              itemStyle: {
                color: tuple[1] >= tuple[0] ? accentColor : tertiaryColor,
                borderRadius: [2, 2, 0, 0],
              },
            })),
          },
        ],
      };
    }
    const candleSeries: any[] = [];
    series.forEach((item, index) => {
      candleSeries.push({
        name: item.name,
        type: 'candlestick',
        data: tuplesBySeries[index],
        barMaxWidth: isLarge ? 8 : 22,
        ...(isHollow
          ? {
              itemStyle: {
                color: 'transparent',
                color0: secondaryColor,
                borderColor: accentColor,
                borderColor0: secondaryColor,
                borderWidth: 1.4,
              },
            }
          : {}),
      });
      if (isMa) {
        const closes = tuplesBySeries[index].map((tuple) => tuple[1]);
        [5, 10, 20].forEach((period, maIndex) => {
          candleSeries.push({
            name: `MA${period}`,
            type: 'line',
            data: movingAverage(closes, period),
            smooth: true,
            showSymbol: false,
            symbolSize: 4,
            lineStyle: { width: 1.4, color: colorAt(maIndex) },
            itemStyle: { color: colorAt(maIndex) },
            z: 4,
          });
        });
      }
    });
    return {
      ...common,
      grid: { ...grid, bottom: showLegend ? 48 : 30 },
      xAxis: {
        type: 'category',
        data: labels,
        boundaryGap: true,
        ...axis,
        ...(isLarge ? { axisLabel: { color: textColor, fontSize: 9, interval: 'auto' } } : {}),
      },
      yAxis: { type: 'value', scale: true, ...axis },
      series: candleSeries,
    };
  }

}
