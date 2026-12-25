import type { ChartOptionContext } from './chartOptionContext.ts';
import {
  chartAxisStyle,
  finiteNumber,
  numericSeriesData,
} from './chartOptionHelpers.ts';

/** Chart-family builder for funnel, radar, heatmap, treemap, sunburst, themeRiver, scatter. */
export function buildStatisticalChartOption(ctx: ChartOptionContext): any | undefined {
  const { spec, type, variant, secondaryColor, tertiaryColor, colorAt, labels, series, showLegend, common, axis, grid, textColor, borderColor, accentColor } = ctx;

  if (type === 'funnel') {
    const isPyramid = variant === 'pyramid';
    const isLeft = variant === 'left';
    const isRight = variant === 'right';
    if (variant === 'compare') {
      if (series.length < 2) {
        throw new Error('对比漏斗图至少需要 2 个系列（分别绘制两个漏斗）');
      }
      return {
        ...common,
        series: series.slice(0, 2).map((item, index) => ({
          type: 'funnel',
          name: item.name,
          left: index === 0 ? '6%' : '52%',
          width: '42%',
          top: spec.title ? 46 : 18,
          bottom: showLegend ? 34 : 18,
          minSize: '14%',
          maxSize: '96%',
          sort: 'descending',
          funnelAlign: 'center',
          gap: 2,
          data: labels.map((name, row) => ({
            name,
            value: numericSeriesData(item.data)[row] ?? 0,
          })),
          label: {
            show: true,
            position: 'inside',
            color: textColor,
            fontSize: 10,
            formatter: '{c}',
          },
          labelLine: { show: false },
          itemStyle: { borderColor: borderColor, borderWidth: 1 },
        })),
      };
    }
    if (variant === 'gradient') {
      const nums = numericSeriesData(series[0].data);
      return {
        ...common,
        series: [
          {
            type: 'funnel',
            name: series[0].name,
            left: '10%',
            right: '10%',
            top: spec.title ? 46 : 18,
            bottom: 18,
            minSize: '18%',
            maxSize: '96%',
            sort: 'descending',
            gap: 1,
            data: labels.map((name, index) => ({
              name,
              value: nums[index] ?? 0,
              itemStyle: {
                color: {
                  type: 'linear',
                  x: 0,
                  y: 0,
                  x2: 1,
                  y2: 0,
                  colorStops: [
                    { offset: 0, color: colorAt(index) },
                    { offset: 1, color: colorAt(index + 1) },
                  ],
                },
              },
            })),
            label: {
              show: true,
              position: 'inside',
              color: textColor,
              fontSize: 11,
              formatter: '{b} {c}',
            },
            labelLine: { show: false },
            itemStyle: { borderWidth: 0 },
          },
        ],
      };
    }
    return {
      ...common,
      series: [
        {
          type: 'funnel',
          name: series[0].name,
          left: isLeft ? '18%' : '10%',
          right: isRight ? '18%' : '10%',
          top: spec.title ? 46 : 18,
          bottom: 18,
          minSize: isPyramid ? '14%' : '18%',
          maxSize: '96%',
          sort: isPyramid ? 'ascending' : 'descending',
          funnelAlign: isLeft ? 'left' : isRight ? 'right' : 'center',
          gap: isPyramid ? 1 : 2,
          data: labels.map((name, index) => {
            const nums = numericSeriesData(series[0].data);
            return { name, value: nums[index] ?? 0 };
          }),
          label: {
            show: true,
            position: 'inside',
            color: textColor,
            fontSize: 11,
            formatter: '{b} {c}',
          },
          labelLine: { show: false },
          itemStyle: { borderColor: borderColor, borderWidth: 1 },
        },
      ],
    };
  }

  if (type === 'radar') {
    const allValues = series.flatMap((item) =>
      numericSeriesData(item.data).slice(0, Math.max(1, labels.length)),
    );
    const maxValue = Math.max(1, ...allValues.map((value) => Math.abs(value)));
    const indicatorNames = labels.length > 0 ? labels : series[0].data.map((_, index) => `指标 ${index + 1}`);
    const isArea = variant === 'area';
    const isCircle = variant === 'circle';
    const isStyled = variant === 'styled';
    if (variant === 'multiple') {
      if (series.length < 2) {
        throw new Error('多雷达图至少需要 2 个系列（每个系列各占一个雷达坐标系）');
      }
      const count = series.length;
      const radius = count === 2 ? '34%' : count === 3 ? '25%' : '19%';
      return {
        ...common,
        legend: undefined,
        radar: series.map((_, index) => ({
          indicator: indicatorNames.map((name) => ({
            name,
            max: Math.ceil(maxValue * 1.15),
          })),
          radius,
          center: [`${((index + 0.5) / count) * 100}%`, spec.title ? '58%' : '52%'],
          splitNumber: 4,
          axisName: { color: textColor, fontSize: 9 },
          axisLine: { lineStyle: { color: borderColor } },
          splitLine: { lineStyle: { color: borderColor, opacity: 0.6 } },
          splitArea: { areaStyle: { color: ['transparent'] } },
        })),
        series: series.map((item, index) => ({
          type: 'radar',
          name: item.name,
          radarIndex: index,
          symbolSize: 4,
          data: [
            {
              name: item.name,
              value: indicatorNames.map((_, dim) => finiteNumber(item.data[dim])),
              areaStyle: { opacity: 0.22 },
              lineStyle: { width: 2 },
            },
          ],
        })),
      };
    }
    return {
      ...common,
      radar: {
        indicator: indicatorNames.map((name) => ({ name, max: Math.ceil(maxValue * 1.15) })),
        radius: isCircle || isStyled ? '66%' : '63%',
        center: ['50%', '55%'],
        shape: isCircle ? 'circle' : 'polygon',
        splitNumber: isCircle || isStyled ? 5 : 4,
        axisName: isStyled
          ? { color: accentColor, fontSize: 11, fontWeight: 'bold' }
          : { color: textColor, fontSize: 11 },
        axisLine: { lineStyle: { color: borderColor } },
        splitLine: { lineStyle: { color: borderColor, opacity: 0.6 } },
        splitArea: {
          areaStyle: {
            color:
              isCircle || isStyled ? ['transparent', borderColor] : ['transparent'],
          },
        },
      },
      series: [
        {
          type: 'radar',
          symbol: isStyled ? 'diamond' : undefined,
          symbolSize: isStyled ? 7 : 5,
          data: series.map((item) => ({
            name: item.name,
            value: indicatorNames.map((_, index) => finiteNumber(item.data[index])),
            areaStyle: isArea || isStyled ? { opacity: isStyled ? 0.28 : 0.25 } : undefined,
            lineStyle: { width: isStyled ? 2.4 : 2 },
          })),
        },
      ],
    };
  }

  if (type === 'heatmap') {
    const numeric = series.flatMap((item) => numericSeriesData(item.data));
    const min = Math.min(...numeric);
    const max = Math.max(...numeric);
    const points: Array<[number, number, number]> = [];
    series.forEach((item, yIndex) => {
      const nums = numericSeriesData(item.data);
      labels.forEach((_, xIndex) => points.push([xIndex, yIndex, nums[xIndex] ?? 0]));
    });
    const isRounded = variant === 'rounded';
    const isPiecewise = variant === 'piecewise';
    const isDense = variant === 'dense';
    return {
      ...common,
      grid: {
        left: 56,
        right: 18,
        top: spec.title ? 44 : 18,
        bottom: isPiecewise ? 72 : isDense ? 46 : 52,
        containLabel: true,
      },
      xAxis: { type: 'category', data: labels, ...chartAxisStyle(textColor, borderColor) },
      yAxis: {
        type: 'category',
        data: series.map((item) => item.name),
        ...chartAxisStyle(textColor, borderColor),
      },
      visualMap: isPiecewise
        ? {
            type: 'piecewise',
            min,
            max: max === min ? min + 1 : max,
            splitNumber: 3,
            orient: 'horizontal',
            left: 'center',
            bottom: 2,
            itemWidth: 12,
            itemHeight: 10,
            itemGap: 6,
            textStyle: { color: textColor, fontSize: 10 },
            inRange: { color: [tertiaryColor, secondaryColor, accentColor] },
          }
        : {
            min,
            max: max === min ? min + 1 : max,
            orient: 'horizontal',
            left: 'center',
            bottom: 2,
            itemWidth: isDense ? 8 : 10,
            itemHeight: isDense ? 90 : 120,
            textStyle: { color: textColor, fontSize: 10 },
            inRange: { color: [borderColor, accentColor] },
          },
      series: [
        {
          type: 'heatmap',
          data: points,
          label: { show: !isDense, color: textColor, fontSize: 10 },
          itemStyle: isRounded
            ? { borderColor: borderColor, borderWidth: 2, borderRadius: 6 }
            : isDense
              ? { borderWidth: 0, borderRadius: 2 }
              : { borderColor: borderColor, borderWidth: 1 },
          emphasis: { itemStyle: { borderColor: textColor, borderWidth: 1 } },
        },
      ],
    };
  }

  if (type === 'treemap' || type === 'sunburst') {
    const first = series[0];
    const nums = numericSeriesData(first.data);
    const children = labels
      .map((name, index) => ({ name, value: nums[index] ?? 0 }))
      .filter((item) => item.value > 0);
    const isRounded = variant === 'rounded';
    if (type === 'treemap') {
      const isParent = variant === 'parentLabels';
      const isMapped = variant === 'mapped';
      const values = children.map((child) => child.value);
      const valueMin = values.length > 0 ? Math.min(...values) : 0;
      const valueMax = values.length > 0 ? Math.max(...values) : 1;
      return {
        ...common,
        series: [
          {
            type: 'treemap',
            name: first.name,
            left: 8,
            right: 8,
            top: spec.title ? 38 : 8,
            bottom: 8,
            roam: false,
            nodeClick: false,
            breadcrumb: { show: false },
            ...(isMapped
              ? {
                  color: [accentColor, secondaryColor, tertiaryColor],
                  colorMappingBy: 'value',
                  visualDimension: 0,
                  visualMin: valueMin,
                  visualMax: valueMax === valueMin ? valueMin + 1 : valueMax,
                }
              : {}),
            ...(isParent
              ? {
                  data: [{ name: first.name || '全部', children }],
                  levels: [
                    {
                      itemStyle: { borderColor: borderColor, borderWidth: 3, gapWidth: 4 },
                      upperLabel: {
                        show: true,
                        height: 24,
                        color: textColor,
                        fontSize: 11,
                        fontWeight: 600,
                        formatter: '{b}',
                      },
                    },
                    {
                      itemStyle: { borderColor: borderColor, borderWidth: 2, gapWidth: 2 },
                      label: {
                        show: true,
                        color: textColor,
                        fontSize: 11,
                        formatter: '{b}\n{c}',
                      },
                    },
                  ],
                }
              : {}),
            label: { show: true, color: textColor, fontSize: 11, formatter: '{b}\n{c}' },
            itemStyle: {
              borderColor: borderColor,
              borderWidth: 2,
              gapWidth: isRounded ? 4 : 2,
              ...(isRounded ? { borderRadius: 8 } : {}),
            },
            ...(isParent ? {} : { data: children }),
          },
        ],
      };
    }
    if (variant === 'rotateLabels') {
      return {
        ...common,
        series: [
          {
            type: 'sunburst',
            name: first.name,
            data: [{ name: '', children }],
            radius: ['18%', '86%'],
            center: ['50%', '54%'],
            sort: undefined,
            label: { color: textColor, fontSize: 10 },
            itemStyle: { borderColor: borderColor, borderWidth: 1 },
            levels: [
              { label: { show: false } },
              {
                r0: '18%',
                r: '86%',
                label: { rotate: 'radial', color: textColor, fontSize: 10 },
              },
            ],
          },
        ],
      };
    }
    if (variant === 'monochrome') {
      const monoChildren = children.map((child, index) => ({
        ...child,
        itemStyle: {
          color: accentColor,
          opacity:
            children.length <= 1
              ? 0.75
              : Number((0.38 + (0.57 * index) / (children.length - 1)).toFixed(3)),
        },
      }));
      return {
        ...common,
        series: [
          {
            type: 'sunburst',
            name: first.name,
            data: [{ name: '', children: monoChildren }],
            radius: ['16%', '82%'],
            center: ['50%', '54%'],
            sort: undefined,
            label: { color: textColor, fontSize: 11 },
            itemStyle: { borderColor: borderColor, borderWidth: 1 },
            levels: [
              { label: { show: false } },
              { r0: '16%', r: '82%', label: { rotate: 0, color: textColor, fontSize: 11 } },
            ],
          },
        ],
      };
    }
    return {
      ...common,
      series: [
        {
          type: 'sunburst',
          name: first.name,
          data: [{ name: '', children }],
          radius: isRounded ? ['14%', '84%'] : ['16%', '82%'],
          center: ['50%', '54%'],
          sort: undefined,
          label: { color: textColor, fontSize: 11 },
          itemStyle: {
            borderColor: borderColor,
            borderWidth: isRounded ? 2 : 1,
            ...(isRounded ? { borderRadius: 6 } : {}),
          },
          levels: [
            { label: { show: false } },
            {
              r0: isRounded ? '14%' : '16%',
              r: isRounded ? '84%' : '82%',
              label: { rotate: 0 },
              ...(isRounded ? { itemStyle: { borderRadius: 5 } } : {}),
            },
          ],
        },
      ],
    };
  }

  if (type === 'themeRiver') {
    const points: Array<[string, number, string]> = [];
    labels.forEach((label, index) => {
      series.forEach((item) => {
        points.push([label, numericSeriesData(item.data)[index] ?? 0, item.name]);
      });
    });
    return {
      ...common,
      singleAxis: {
        top: 50,
        bottom: 44,
        type: 'category',
        data: labels,
        axisLabel: { color: textColor, fontSize: 10 },
        axisLine: { lineStyle: { color: borderColor } },
        axisTick: { show: false },
        splitLine: { show: false },
      },
      series: [
        {
          type: 'themeRiver',
          label: { show: false },
          itemStyle: { borderColor: borderColor },
          data: points,
        },
      ],
    };
  }

  if (type === 'scatter') {
    const isBubble = variant === 'bubble' || variant === 'bubbleGradient';
    const isEffect = variant === 'effect';
    type ScatterPoint = [number, number, number?];
    const pointsOf = (item: (typeof series)[number]): ScatterPoint[] =>
      (Array.isArray(item.data) ? item.data : []).map((value): ScatterPoint => {
        if (!Array.isArray(value)) return [0, finiteNumber(value)];
        const point: ScatterPoint = [finiteNumber(value[0]), finiteNumber(value[1])];
        if (isBubble && value[2] !== undefined) point[2] = finiteNumber(value[2]);
        return point;
      });
    if (variant === 'polar') {
      return {
        ...common,
        polar: { radius: ['10%', '68%'], center: ['50%', spec.title ? '56%' : '50%'] },
        angleAxis: { type: 'value', ...axis },
        radiusAxis: { type: 'value', ...axis },
        series: series.map((item, index) => ({
          name: item.name,
          type: 'scatter',
          coordinateSystem: 'polar',
          data: pointsOf(item),
          symbolSize: 8,
          itemStyle: { color: colorAt(index), opacity: 0.85 },
        })),
      };
    }
    if (variant === 'regression') {
      const regressionSeries: any[] = [];
      series.forEach((item, index) => {
        const points = pointsOf(item);
        const color = colorAt(index);
        regressionSeries.push({
          name: item.name,
          type: 'scatter',
          data: points,
          symbolSize: 8,
          itemStyle: { color },
        });
        if (points.length > 0) {
          const count = points.length;
          const meanX = points.reduce((sum, point) => sum + point[0], 0) / count;
          const meanY = points.reduce((sum, point) => sum + point[1], 0) / count;
          let numerator = 0;
          let denominator = 0;
          for (const point of points) {
            numerator += (point[0] - meanX) * (point[1] - meanY);
            denominator += (point[0] - meanX) ** 2;
          }
          const slope = denominator !== 0 ? numerator / denominator : 0;
          const intercept = meanY - slope * meanX;
          const xs = points.map((point) => point[0]);
          const minX = Math.min(...xs);
          const maxX = Math.max(...xs);
          const endpoints = minX === maxX ? [minX - 1, minX + 1] : [minX, maxX];
          regressionSeries.push({
            name: `${item.name} 回归线`,
            type: 'line',
            data: endpoints.map((x) => [x, Number((slope * x + intercept).toFixed(4))]),
            showSymbol: false,
            silent: true,
            lineStyle: { width: 2, color, type: 'dashed' },
            itemStyle: { color },
            z: 4,
          });
        }
      });
      return {
        ...common,
        legend: showLegend
          ? { ...common.legend, data: series.map((item) => item.name) }
          : undefined,
        grid,
        xAxis: { type: 'value', ...axis },
        yAxis: { type: 'value', ...axis },
        series: regressionSeries,
      };
    }
    if (variant === 'large') {
      return {
        ...common,
        grid,
        xAxis: { type: 'value', ...axis },
        yAxis: { type: 'value', ...axis },
        series: series.map((item) => ({
          name: item.name,
          type: 'scatter',
          data: pointsOf(item),
          large: true,
          largeThreshold: 100,
          symbolSize: 4,
          itemStyle: { opacity: 0.65 },
          emphasis: { scale: false },
        })),
      };
    }
    if (variant === 'labelTop') {
      return {
        ...common,
        grid: { ...grid, top: spec.title ? 54 : 30 },
        xAxis: { type: 'value', ...axis },
        yAxis: { type: 'value', ...axis },
        series: series.map((item, index) => ({
          name: item.name,
          type: 'scatter',
          data: pointsOf(item),
          symbolSize: 8,
          itemStyle: { color: colorAt(index) },
          label: {
            show: true,
            position: 'top',
            color: textColor,
            fontSize: 9,
            formatter: (params: any) =>
              Array.isArray(params?.value)
                ? `${params.value[0]}, ${params.value[1]}`
                : String(params?.value ?? ''),
          },
          labelLayout: { hideOverlap: true },
        })),
      };
    }
    if (variant === 'bubbleGradient') {
      return {
        ...common,
        grid,
        xAxis: { type: 'value', ...axis },
        yAxis: { type: 'value', ...axis },
        series: series.map((item, index) => ({
          name: item.name,
          type: 'scatter',
          data: pointsOf(item),
          symbolSize: (value: ScatterPoint) =>
            Math.max(10, Math.min(38, Math.sqrt(Math.abs(value[2] ?? value[1])) * 3.2 + 4)),
          itemStyle: {
            opacity: 0.82,
            color: {
              type: 'radial',
              x: 0.35,
              y: 0.3,
              r: 0.75,
              colorStops: [
                { offset: 0, color: colorAt(index) },
                { offset: 1, color: colorAt(index + 1) },
              ],
            },
          },
          emphasis: { scale: 1.15 },
        })),
      };
    }
    return {
      ...common,
      animation: isEffect,
      grid,
      xAxis: { type: 'value', ...axis },
      yAxis: { type: 'value', ...axis },
      series: series.map((item) => {
        const points = pointsOf(item);
        return {
          name: item.name,
          data: points,
          type: isEffect ? 'effectScatter' : 'scatter',
          symbolSize: isBubble
            ? (value: ScatterPoint) =>
                Math.max(9, Math.min(34, Math.sqrt(Math.abs(value[2] ?? value[1])) * 3.6))
            : 9,
          rippleEffect: isEffect ? { brushType: 'stroke', scale: 2.8 } : undefined,
        };
      }),
    };
  }

  if (
    type === 'line' &&
    (variant === 'gradientArea' ||
      variant === 'gradientStackedArea' ||
      variant === 'markPoint' ||
      variant === 'dualAxis')
  ) {
    if (variant === 'dualAxis') {
      if (series.length < 2) {
        throw new Error('双轴折线图需要至少 2 个系列（分别用于左、右纵轴）');
      }
      return {
        ...common,
        grid: { ...grid, top: spec.title ? 58 : 32, right: 26, bottom: showLegend ? 48 : 30 },
        xAxis: { type: 'category', data: labels, boundaryGap: false, ...axis },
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
        series: series.map((item, index) => ({
          name: item.name,
          type: 'line',
          yAxisIndex: index === 0 ? 0 : 1,
          data: numericSeriesData(item.data),
          smooth: false,
          symbolSize: 6,
          lineStyle: { width: 2, color: colorAt(index) },
          itemStyle: { color: colorAt(index) },
        })),
      };
    }
    if (variant === 'markPoint') {
      return {
        ...common,
        grid: { ...grid, bottom: showLegend ? 48 : 32 },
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
          markPoint: {
            symbol: 'pin',
            symbolSize: 40,
            label: { fontSize: 10 },
            data: [
              { type: 'max', name: '最大值' },
              { type: 'min', name: '最小值' },
            ],
          },
          markLine: {
            silent: true,
            symbol: 'none',
            lineStyle: { type: 'dashed', width: 1, color: colorAt(index), opacity: 0.8 },
            label: {
              position: 'insideEndTop',
              color: textColor,
              fontSize: 10,
              formatter: '平均 {c}',
            },
            data: [{ type: 'average', name: '平均值' }],
          },
        })),
      };
    }
    const isStackedVariant = variant === 'gradientStackedArea';
    return {
      ...common,
      grid: { ...grid, bottom: showLegend ? 48 : 32 },
      xAxis: { type: 'category', data: labels, boundaryGap: false, ...axis },
      yAxis: { type: 'value', ...axis },
      series: series.map((item, index) => {
        const color = colorAt(index);
        return {
          name: item.name,
          type: 'line',
          data: numericSeriesData(item.data),
          smooth: true,
          symbolSize: 5,
          ...(isStackedVariant ? { stack: 'total' } : {}),
          lineStyle: { width: 2.4, color },
          itemStyle: { color },
          areaStyle: {
            opacity: isStackedVariant ? 0.55 : 0.45,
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
}
