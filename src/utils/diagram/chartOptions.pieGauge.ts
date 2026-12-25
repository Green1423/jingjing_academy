import type { ChartOptionContext } from './chartOptionContext.ts';
import {
  finiteNumber,
  numericSeriesData,
} from './chartOptionHelpers.ts';

/** Chart-family builder for pie, gauge. */
export function buildPieGaugeChartOption(ctx: ChartOptionContext): any | undefined {
  const { spec, type, variant, secondaryColor, tertiaryColor, labels, series, common, textColor, borderColor, accentColor } = ctx;

  if (type === 'pie') {
    const pieData = labels
      .map((name, index) => ({ name, value: numericSeriesData(series[0].data)[index] ?? 0 }))
      .filter((item) => Number.isFinite(item.value));
    if (variant === 'nested') {
      if (series.length < 2) {
        throw new Error('嵌套环形图至少需要 2 个系列（内环与外环）');
      }
      const ringData = (item: (typeof series)[number]) =>
        labels
          .map((name, index) => ({
            name,
            value: numericSeriesData(item.data)[index] ?? 0,
          }))
          .filter((entry) => Number.isFinite(entry.value));
      return {
        ...common,
        legend: undefined,
        series: [
          {
            type: 'pie',
            name: series[0].name,
            radius: ['0%', '28%'],
            center: ['50%', '52%'],
            data: ringData(series[0]),
            label: { show: false },
            labelLine: { show: false },
            itemStyle: { borderColor: borderColor, borderWidth: 1 },
          },
          {
            type: 'pie',
            name: series[1].name,
            radius: ['38%', '54%'],
            center: ['50%', '52%'],
            data: ringData(series[1]),
            avoidLabelOverlap: true,
            label: {
              show: true,
              position: 'outside',
              color: textColor,
              fontSize: 10,
              formatter: '{b} {d}%',
            },
            labelLine: { length: 6, length2: 8, lineStyle: { color: borderColor } },
            labelLayout: { hideOverlap: true },
            itemStyle: { borderColor: borderColor, borderWidth: 1 },
          },
        ],
      };
    }
    if (variant === 'halfDonut') {
      return {
        ...common,
        series: [
          {
            type: 'pie',
            name: series[0].name,
            radius: ['46%', '72%'],
            center: ['50%', '55%'],
            startAngle: 180,
            endAngle: 360,
            data: pieData,
            label: { show: false },
            labelLine: { show: false },
            itemStyle: { borderColor: borderColor, borderWidth: 1 },
          },
        ],
      };
    }
    if (variant === 'richText') {
      return {
        ...common,
        legend: undefined,
        series: [
          {
            type: 'pie',
            name: series[0].name,
            radius: ['22%', '58%'],
            center: ['50%', '52%'],
            data: pieData,
            avoidLabelOverlap: true,
            label: {
              show: true,
              position: 'outside',
              formatter: '{name|{b}}\n{value|{d}%}',
              rich: {
                name: { color: textColor, fontSize: 11, fontWeight: 'bold', lineHeight: 16 },
                value: { color: accentColor, fontSize: 10, lineHeight: 14 },
              },
            },
            labelLine: {
              show: true,
              length: 10,
              length2: 12,
              lineStyle: { color: borderColor },
            },
            labelLayout: { hideOverlap: true },
            itemStyle: { borderColor: borderColor, borderWidth: 1 },
          },
        ],
      };
    }
    if (variant === 'labelAlign') {
      return {
        ...common,
        legend: undefined,
        series: [
          {
            type: 'pie',
            name: series[0].name,
            radius: ['0%', '56%'],
            center: ['50%', '50%'],
            data: pieData,
            avoidLabelOverlap: true,
            label: {
              show: true,
              position: 'outside',
              alignTo: 'edge',
              edgeDistance: 10,
              color: textColor,
              fontSize: 11,
              formatter: '{b} {d}%',
            },
            labelLine: {
              show: true,
              length: 12,
              length2: 12,
              lineStyle: { color: borderColor },
            },
            labelLayout: { hideOverlap: true },
            itemStyle: { borderColor: borderColor, borderWidth: 1 },
          },
        ],
      };
    }
    if (variant === 'scrollLegend') {
      return {
        ...common,
        legend: {
          type: 'scroll',
          orient: 'vertical',
          right: 6,
          top: 'middle',
          textStyle: { color: textColor, fontSize: 11 },
          pageTextStyle: { color: textColor },
          pageIconColor: accentColor,
          pageIconInactiveColor: borderColor,
          itemWidth: 10,
          itemHeight: 10,
        },
        series: [
          {
            type: 'pie',
            name: series[0].name,
            radius: ['0%', '62%'],
            center: ['34%', '52%'],
            data: pieData,
            label: { show: false },
            labelLine: { show: false },
            itemStyle: { borderColor: borderColor, borderWidth: 1 },
          },
        ],
      };
    }
    const isDonut = variant === 'donut';
    const isRose = variant === 'rose';
    const isRounded = variant === 'rounded';
    const isLabeled = variant === 'labeled';
    return {
      ...common,
      legend: isLabeled ? undefined : common.legend,
      series: [
        {
          type: 'pie',
          name: series[0].name,
          radius: isDonut
            ? ['48%', '70%']
            : isRounded
              ? ['44%', '72%']
              : isRose
                ? ['18%', '72%']
                : isLabeled
                  ? ['0%', '56%']
                  : ['0%', '62%'],
          center: isLabeled ? ['50%', '50%'] : ['50%', '54%'],
          roseType: isRose ? 'radius' : undefined,
          ...(isRounded ? { padAngle: 2.5 } : {}),
          avoidLabelOverlap: true,
          data: pieData,
          label: isLabeled
            ? {
                show: true,
                position: 'outside',
                color: textColor,
                fontSize: 11,
                lineHeight: 14,
                formatter: '{b}\n{d}%',
              }
            : isRounded
              ? { show: false }
              : { color: textColor, fontSize: 11, formatter: '{b} {d}%' },
          labelLine: isLabeled
            ? {
                show: true,
                length: 8,
                length2: 10,
                lineStyle: { color: borderColor },
              }
            : isRounded
              ? { show: false }
              : { lineStyle: { color: borderColor } },
          labelLayout: isLabeled ? { hideOverlap: true } : undefined,
          itemStyle: isRounded
            ? { borderRadius: 8, borderWidth: 0 }
            : { borderColor: borderColor, borderWidth: 1 },
        },
      ],
    };
  }

  if (type === 'gauge') {
    const value = numericSeriesData(series[0].data)[0] ?? 0;
    const min = finiteNumber(spec.min, 0);
    const max = Math.max(min + 1, finiteNumber(spec.max, 100));
    if (variant === 'dial') {
      return {
        ...common,
        series: [
          {
            type: 'gauge',
            min,
            max,
            startAngle: 210,
            endAngle: -30,
            center: ['50%', '55%'],
            radius: '78%',
            progress: { show: false },
            axisLine: {
              lineStyle: { width: 14, color: [[1, accentColor]] },
            },
            pointer: {
              show: true,
              length: '62%',
              width: 5,
              itemStyle: { color: textColor },
            },
            axisTick: {
              show: true,
              splitNumber: 5,
              length: 6,
              lineStyle: { color: borderColor, width: 1 },
            },
            splitLine: {
              show: true,
              length: 13,
              lineStyle: { color: borderColor, width: 1.5 },
            },
            axisLabel: { color: textColor, fontSize: 10, distance: 20 },
            anchor: { show: true, size: 8, itemStyle: { color: textColor } },
            title: {
              show: true,
              offsetCenter: [0, '74%'],
              color: textColor,
              fontSize: 12,
            },
            detail: {
              valueAnimation: false,
              offsetCenter: [0, '42%'],
              fontSize: 22,
              fontWeight: 600,
              color: textColor,
              formatter: '{value}',
            },
            data: [{ value, name: series[0].name }],
          },
        ],
      };
    }
    if (variant === 'grade') {
      const ratio = Math.max(0, Math.min(1, (value - min) / (max - min)));
      const grade = ratio >= 0.85 ? '优秀' : ratio >= 0.6 ? '良好' : '待提升';
      const stages: Array<[number, string]> = [
        [0.6, secondaryColor],
        [0.85, accentColor],
        [1, tertiaryColor],
      ];
      return {
        ...common,
        series: [
          {
            type: 'gauge',
            min,
            max,
            startAngle: 210,
            endAngle: -30,
            center: ['50%', '54%'],
            radius: '76%',
            progress: { show: false },
            axisLine: {
              roundCap: true,
              lineStyle: { width: 14, color: stages },
            },
            pointer: {
              show: true,
              length: '52%',
              width: 4,
              itemStyle: { color: textColor },
            },
            axisTick: { show: false },
            splitLine: { show: false },
            axisLabel: { color: textColor, fontSize: 10, distance: 16 },
            anchor: { show: true, size: 7, itemStyle: { color: textColor } },
            title: {
              show: true,
              offsetCenter: [0, '72%'],
              color: textColor,
              fontSize: 14,
              fontWeight: 600,
            },
            detail: {
              valueAnimation: false,
              offsetCenter: [0, '38%'],
              fontSize: 26,
              fontWeight: 600,
              color: textColor,
              formatter: '{value}',
            },
            data: [{ value, name: grade }],
          },
        ],
      };
    }
    if (variant === 'speedometer') {
      return {
        ...common,
        series: [
          {
            type: 'gauge',
            min,
            max,
            startAngle: 225,
            endAngle: -45,
            center: ['50%', '56%'],
            radius: '77%',
            splitNumber: 8,
            progress: {
              show: true,
              width: 10,
              roundCap: true,
              itemStyle: { color: accentColor },
            },
            axisLine: {
              roundCap: true,
              lineStyle: { width: 10, color: [[1, borderColor]] },
            },
            pointer: {
              show: true,
              length: '66%',
              width: 5,
              itemStyle: { color: textColor },
            },
            axisTick: {
              show: true,
              splitNumber: 4,
              length: 5,
              lineStyle: { color: borderColor, width: 1 },
            },
            splitLine: {
              show: true,
              length: 10,
              lineStyle: { color: borderColor, width: 1.2 },
            },
            axisLabel: { color: textColor, fontSize: 9, distance: 14 },
            anchor: { show: true, size: 9, itemStyle: { color: textColor } },
            title: {
              show: true,
              offsetCenter: [0, '70%'],
              color: textColor,
              fontSize: 11,
            },
            detail: {
              valueAnimation: false,
              offsetCenter: [0, '40%'],
              fontSize: 22,
              fontWeight: 600,
              color: textColor,
              formatter: '{value}',
            },
            data: [{ value, name: series[0].name }],
          },
        ],
      };
    }
    if (variant === 'temperature') {
      return {
        ...common,
        series: [
          {
            type: 'gauge',
            min,
            max,
            startAngle: 200,
            endAngle: -20,
            center: ['50%', '54%'],
            radius: '76%',
            progress: { show: false },
            axisLine: {
              roundCap: true,
              lineStyle: {
                width: 16,
                color: [
                  [0.3, secondaryColor],
                  [0.65, accentColor],
                  [1, tertiaryColor],
                ],
              },
            },
            pointer: {
              show: true,
              length: '52%',
              width: 4,
              itemStyle: { color: textColor },
            },
            axisTick: { show: false },
            splitLine: {
              show: true,
              length: 8,
              lineStyle: { color: borderColor, width: 1 },
            },
            axisLabel: { color: textColor, fontSize: 10, distance: 18 },
            anchor: { show: true, size: 8, itemStyle: { color: textColor } },
            title: {
              show: true,
              offsetCenter: [0, '74%'],
              color: textColor,
              fontSize: 11,
            },
            detail: {
              valueAnimation: false,
              offsetCenter: [0, '40%'],
              fontSize: 24,
              fontWeight: 600,
              color: textColor,
              formatter: (reading: number) => `${reading}°C`,
            },
            data: [{ value, name: series[0].name }],
          },
        ],
      };
    }
    if (variant === 'ring') {
      return {
        ...common,
        series: [
          {
            type: 'gauge',
            min,
            max,
            startAngle: 90,
            endAngle: -270,
            center: ['50%', '52%'],
            radius: '74%',
            progress: {
              show: true,
              width: 10,
              roundCap: true,
              itemStyle: { color: accentColor },
            },
            axisLine: {
              roundCap: true,
              lineStyle: { width: 10, color: [[1, borderColor]] },
            },
            pointer: { show: false },
            axisTick: { show: false },
            splitLine: { show: false },
            axisLabel: { show: false },
            anchor: { show: false },
            title: {
              show: true,
              offsetCenter: [0, '28%'],
              color: textColor,
              fontSize: 12,
            },
            detail: {
              valueAnimation: false,
              offsetCenter: [0, '-4%'],
              fontSize: 28,
              fontWeight: 600,
              color: textColor,
              formatter: '{value}',
            },
            data: [{ value, name: series[0].name }],
          },
        ],
      };
    }
    if (variant === 'barometer') {
      return {
        ...common,
        series: [
          {
            type: 'gauge',
            min,
            max,
            startAngle: 180,
            endAngle: 0,
            center: ['50%', '66%'],
            radius: '86%',
            splitNumber: 5,
            progress: { show: false },
            axisLine: {
              roundCap: true,
              lineStyle: { width: 12, color: [[1, borderColor]] },
            },
            pointer: {
              show: true,
              length: '72%',
              width: 3,
              itemStyle: { color: textColor },
            },
            axisTick: {
              show: true,
              splitNumber: 4,
              length: 5,
              lineStyle: { color: borderColor, width: 1 },
            },
            splitLine: {
              show: true,
              length: 12,
              lineStyle: { color: borderColor, width: 1.2 },
            },
            axisLabel: { color: textColor, fontSize: 9, distance: 16 },
            anchor: { show: true, size: 7, itemStyle: { color: accentColor } },
            title: {
              show: true,
              offsetCenter: [0, '30%'],
              color: textColor,
              fontSize: 11,
            },
            detail: {
              valueAnimation: false,
              offsetCenter: [0, '-16%'],
              fontSize: 22,
              fontWeight: 600,
              color: textColor,
              formatter: '{value}',
            },
            data: [{ value, name: series[0].name }],
          },
        ],
      };
    }
    if (variant === 'car') {
      return {
        ...common,
        series: [
          {
            type: 'gauge',
            min,
            max,
            startAngle: 225,
            endAngle: -45,
            center: ['50%', '55%'],
            radius: '78%',
            splitNumber: 10,
            progress: { show: false },
            axisLine: {
              roundCap: true,
              lineStyle: {
                width: 12,
                color: [
                  [0.65, secondaryColor],
                  [0.85, accentColor],
                  [1, tertiaryColor],
                ],
              },
            },
            pointer: {
              show: true,
              length: '64%',
              width: 4,
              itemStyle: { color: textColor },
            },
            axisTick: {
              show: true,
              splitNumber: 4,
              length: 5,
              lineStyle: { color: borderColor, width: 1 },
            },
            splitLine: {
              show: true,
              length: 10,
              lineStyle: { color: borderColor, width: 1.2 },
            },
            axisLabel: { color: textColor, fontSize: 9, distance: 16 },
            anchor: { show: true, size: 10, itemStyle: { color: textColor } },
            title: {
              show: true,
              offsetCenter: [0, '72%'],
              color: textColor,
              fontSize: 11,
            },
            detail: {
              valueAnimation: false,
              offsetCenter: [0, '40%'],
              fontSize: 24,
              fontWeight: 600,
              color: textColor,
              formatter: '{value}',
            },
            data: [{ value, name: series[0].name }],
          },
        ],
      };
    }
    return {
      ...common,
      series: [
        {
          type: 'gauge',
          min,
          max,
          startAngle: 210,
          endAngle: -30,
          center: ['50%', '56%'],
          radius: '74%',
          progress: {
            show: true,
            width: 12,
            roundCap: true,
            itemStyle: { color: accentColor },
          },
          axisLine: {
            roundCap: true,
            lineStyle: { width: 12, color: [[1, borderColor]] },
          },
          pointer: { show: true, length: '54%', width: 4, itemStyle: { color: textColor } },
          axisTick: { show: false },
          splitLine: { length: 8, lineStyle: { color: borderColor, width: 1 } },
          axisLabel: { color: textColor, fontSize: 10, distance: 14 },
          anchor: { show: true, size: 7, itemStyle: { color: textColor } },
          title: { show: false },
          detail: {
            valueAnimation: false,
            offsetCenter: [0, '52%'],
            fontSize: 22,
            fontWeight: 600,
            color: textColor,
            formatter: '{value}',
          },
          data: [{ value, name: series[0].name }],
        },
      ],
    };
  }
}
