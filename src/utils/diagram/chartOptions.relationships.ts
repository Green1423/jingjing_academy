import type { ChartOptionContext } from './chartOptionContext.ts';
import { parseChartCalendarDate } from '../chartTemplates.ts';
import {
  chartNodeNames,
  sankeyLevels,
  calendarMonthRange,
  finiteNumber,
  normalizeChartLinks,
  numericSeriesData,
} from './chartOptionHelpers.ts';

/** Chart-family builder for graph, sankey, tree, parallel, calendar and pictorialBar. */
export function buildRelationshipChartOption(ctx: ChartOptionContext): any | undefined {
  const { spec, type, variant, secondaryColor, tertiaryColor, colorAt, labels, series, shownSeries, common, axis, grid, assertVariant, textColor, borderColor, accentColor } = ctx;

  if (type === 'graph') {
    assertVariant(['basic', 'circular', 'directed']);
    const links = normalizeChartLinks(spec.links, '关系图');
    const nodeNames = chartNodeNames(labels, links);
    if (nodeNames.length === 0) {
      throw new Error('关系图至少需要一个节点：请在 labels 中提供节点名称，或提供 links 端点');
    }
    const first = shownSeries[0];
    const rawValues = numericSeriesData(first.data);
    const nodeValue = new Map<string, number>();
    let maxNodeValue = 0;
    labels.forEach((raw, index) => {
      const name = raw.trim();
      if (!name || nodeValue.has(name)) return;
      const value = Math.max(0, rawValues[index] ?? 0);
      nodeValue.set(name, value);
      maxNodeValue = Math.max(maxNodeValue, value);
    });
    let maxLinkValue = 0;
    for (const link of links) maxLinkValue = Math.max(maxLinkValue, link.value ?? 0);
    const isCircular = variant === 'circular';
    const isDirected = variant === 'directed';
    return {
      ...common,
      series: [
        {
          type: 'graph',
          name: first.name,
          layout: isCircular ? 'circular' : 'force',
          data: nodeNames.map((name) => {
            const value = nodeValue.get(name) ?? 0;
            return {
              name,
              value,
              symbolSize:
                value > 0 && maxNodeValue > 0
                  ? 12 + 20 * Math.sqrt(value / maxNodeValue)
                  : 14,
            };
          }),
          links: links.map((link) => ({
            source: link.source,
            target: link.target,
            ...(typeof link.value === 'number' ? { value: link.value } : {}),
            ...(typeof link.value === 'number' && link.value > 0 && maxLinkValue > 0
              ? { lineStyle: { width: 1 + 3 * Math.sqrt(link.value / maxLinkValue) } }
              : {}),
          })),
          left: 16,
          right: 16,
          top: spec.title ? 46 : 16,
          bottom: 16,
          roam: false,
          draggable: true,
          edgeSymbol: isDirected ? ['none', 'arrow'] : ['none', 'none'],
          edgeSymbolSize: isDirected ? [4, 8] : [0, 0],
          label: { show: true, position: 'right', color: textColor, fontSize: 11 },
          labelLayout: { hideOverlap: true },
          lineStyle: { color: 'source', opacity: 0.55, curveness: isDirected ? 0.2 : 0.16 },
          emphasis: { focus: 'adjacency', lineStyle: { opacity: 0.9 } },
          force: { repulsion: 210, edgeLength: [46, 110], gravity: 0.08, layoutAnimation: false },
          circular: { rotateLabel: false },
        },
      ],
    };
  }

  if (type === 'sankey') {
    assertVariant(['basic', 'vertical', 'rightAligned', 'leftAligned', 'levels', 'flowLabels']);
    const links = normalizeChartLinks(spec.links, '桑基图');
    if (links.length === 0) {
      throw new Error('桑基图需要至少一条 links（source → target → value）');
    }
    links.forEach((link, index) => {
      if (typeof link.value !== 'number' || !Number.isFinite(link.value) || link.value <= 0) {
        throw new Error(`桑基图第 ${index + 1} 条链接的 value 必须为大于 0 的数值`);
      }
    });
    const nodeNames = chartNodeNames(labels, links);
    const nodeLevel = sankeyLevels(nodeNames, links);
    const vertical = variant === 'vertical';
    return {
      ...common,
      series: [
        {
          type: 'sankey',
          name: shownSeries[0].name,
          left: 12,
          right: vertical ? 12 : 104,
          top: vertical ? (spec.title ? 58 : 26) : spec.title ? 46 : 14,
          bottom: vertical ? 16 : 14,
          orient: vertical ? 'vertical' : 'horizontal',
          data: nodeNames.map((name) => ({
            name,
            ...(variant === 'levels'
              ? { itemStyle: { color: colorAt(nodeLevel.get(name) ?? 0) } }
              : {}),
          })),
          links: links.map((link) => ({
            source: link.source,
            target: link.target,
            value: link.value,
          })),
          nodeWidth: 12,
          nodeGap: 10,
          nodeAlign:
            variant === 'rightAligned'
              ? 'right'
              : variant === 'leftAligned'
                ? 'left'
                : 'justify',
          layoutIterations: 32,
          draggable: false,
          label: {
            color: textColor,
            fontSize: 11,
            position: vertical ? 'top' : variant === 'flowLabels' ? 'top' : 'right',
          },
          itemStyle: { borderWidth: 0 },
          lineStyle: { color: 'gradient', curveness: 0.5, opacity: 0.42 },
          ...(variant === 'flowLabels'
            ? {
                edgeLabel: {
                  show: true,
                  position: 'inside',
                  color: textColor,
                  fontSize: 9,
                  formatter: (params: any) => {
                    const value = Number(params?.value ?? params?.data?.value);
                    return Number.isFinite(value) ? String(value) : '';
                  },
                },
              }
            : {}),
          emphasis: { focus: 'adjacency' },
        },
      ],
    };
  }

  if (type === 'tree') {
    assertVariant(['basic', 'radial', 'vertical', 'bottomUp', 'rtl', 'polyline']);
    const first = shownSeries[0];
    const values = numericSeriesData(first.data);
    const children = labels
      .map((label, index) => ({
        name: label.trim(),
        value: Math.max(0, values[index] ?? 0),
      }))
      .filter((child) => child.name !== '');
    if (children.length === 0) {
      throw new Error('树图需要至少一个非空 labels 条目作为子节点');
    }
    const isRadial = variant === 'radial';
    const isVertical = variant === 'vertical';
    const isBottomUp = variant === 'bottomUp';
    const isRtl = variant === 'rtl';
    const isPolyline = variant === 'polyline';
    const stackLayout = isVertical || isBottomUp;
    return {
      ...common,
      series: [
        {
          type: 'tree',
          name: first.name,
          data: [{ name: first.name || '根节点', children }],
          layout: isRadial ? 'radial' : 'orthogonal',
          orient: isVertical ? 'TB' : isBottomUp ? 'BT' : isRtl ? 'RL' : 'LR',
          top: isVertical
            ? spec.title
              ? 58
              : 34
            : isBottomUp
              ? spec.title
                ? 66
                : 46
              : spec.title
                ? 46
                : 20,
          bottom: isVertical ? 68 : isBottomUp ? 38 : 16,
          left: stackLayout ? 22 : isRadial ? 64 : isRtl ? 104 : 78,
          right: stackLayout ? 22 : isRadial ? 64 : isRtl ? 78 : 104,
          symbol: 'circle',
          symbolSize: 8,
          initialTreeDepth: -1,
          expandAndCollapse: false,
          roam: false,
          edgeShape: isPolyline ? 'polyline' : 'curve',
          edgeForkPosition: '50%',
          lineStyle: isPolyline
            ? { color: borderColor, width: 1.2 }
            : { color: borderColor, width: 1.2, curveness: 0.5 },
          itemStyle: { color: accentColor, borderColor, borderWidth: 1 },
          label: stackLayout
            ? {
                show: true,
                position: isVertical ? 'top' : 'bottom',
                color: textColor,
                fontSize: 11,
              }
            : {
                show: true,
                position: isRtl ? 'right' : 'left',
                verticalAlign: 'middle',
                align: isRtl ? 'left' : 'right',
                color: textColor,
                fontSize: 11,
              },
          leaves: {
            label: stackLayout
              ? {
                  show: true,
                  position: isVertical ? 'bottom' : 'top',
                  color: textColor,
                  fontSize: 11,
                }
              : {
                  show: true,
                  position: isRtl ? 'left' : 'right',
                  verticalAlign: 'middle',
                  align: isRtl ? 'right' : 'left',
                  color: textColor,
                  fontSize: 11,
                },
          },
          emphasis: { focus: 'descendant' },
        },
      ],
    };
  }

  if (type === 'parallel') {
    assertVariant(['basic', 'smooth', 'visualMap']);
    if (labels.length < 2) {
      throw new Error('平行坐标图至少需要 2 个维度（labels）');
    }
    const samples = series.map((item) => numericSeriesData(item.data).slice(0, labels.length));
    const isVisual = variant === 'visualMap';
    const firstDimension = samples.map((sample) => sample[0]).filter((value) => Number.isFinite(value));
    const visualMin = Math.min(...firstDimension);
    const visualMax = Math.max(...firstDimension);
    return {
      ...common,
      parallelAxisDefault: {
        type: 'value',
        nameTextStyle: { color: textColor, fontSize: 11 },
        axisLine: { lineStyle: { color: borderColor } },
        axisTick: { show: false },
        axisLabel: { color: textColor, fontSize: 9 },
        splitLine: { show: false },
      },
      parallelAxis: labels.map((name, dim) => ({ dim, name, nameLocation: 'end' })),
      parallel: {
        left: 62,
        right: 34,
        top: spec.title ? 76 : 54,
        bottom: isVisual ? 50 : 22,
      },
      ...(isVisual && firstDimension.length > 0
        ? {
            visualMap: {
              type: 'continuous',
              dimension: 0,
              min: visualMin,
              max: visualMax === visualMin ? visualMin + 1 : visualMax,
              orient: 'horizontal',
              left: 'center',
              bottom: 2,
              itemWidth: 10,
              itemHeight: 140,
              textStyle: { color: textColor, fontSize: 10 },
              inRange: { color: [tertiaryColor, secondaryColor, accentColor] },
            },
          }
        : {}),
      series: [
        {
          type: 'parallel',
          name: '平行坐标',
          smooth: variant === 'smooth',
          lineStyle: { width: 2, opacity: 0.65 },
          emphasis: { lineStyle: { width: 4, opacity: 1 } },
          data: samples,
        },
      ],
    };
  }

  if (type === 'calendar') {
    assertVariant(['basic', 'scatter', 'vertical', 'simple']);
    const first = shownSeries[0];
    const values = numericSeriesData(first.data);
    const points: Array<[string, number]> = [];
    labels.forEach((label, index) => {
      const date = parseChartCalendarDate(label);
      if (!date) return;
      points.push([date.iso, finiteNumber(values[index])]);
    });
    if (points.length === 0) {
      throw new Error('日历图需要至少一行有效日期（YYYY-MM-DD）的数据');
    }
    const sortedDates = points.map((point) => point[0]).sort();
    const range = calendarMonthRange(
      sortedDates[0],
      sortedDates[sortedDates.length - 1],
    );
    const numericValues = points.map((point) => point[1]);
    const min = Math.min(...numericValues);
    const max = Math.max(...numericValues);
    const isScatter = variant === 'scatter';
    const isSimple = variant === 'simple';
    const isVertical = variant === 'vertical';
    const maxAbsValue = Math.max(0, ...numericValues.map((value) => Math.abs(value)));
    return {
      ...common,
      calendar: {
        range,
        top: spec.title ? 52 : 24,
        bottom: isScatter || isSimple ? 16 : 46,
        left: 24,
        right: 14,
        cellSize: 'auto',
        orient: isVertical ? 'vertical' : 'horizontal',
        splitLine: { show: true, lineStyle: { color: borderColor, width: 1, opacity: 0.8 } },
        itemStyle: { color: 'transparent', borderColor: borderColor, borderWidth: 0.5 },
        dayLabel: { color: textColor, fontSize: 9, firstDay: 1, nameMap: 'ZH' },
        monthLabel: { color: textColor, fontSize: 10, nameMap: 'ZH' },
        yearLabel: { color: textColor, fontSize: 11 },
      },
      ...(isScatter || isSimple
        ? {}
        : {
            visualMap: {
              min,
              max: max === min ? min + 1 : max,
              orient: 'horizontal',
              left: 'center',
              bottom: 2,
              itemWidth: 10,
              itemHeight: 120,
              textStyle: { color: textColor, fontSize: 10 },
              inRange: { color: [borderColor, accentColor] },
            },
          }),
      series: [
        isSimple
          ? {
              type: 'scatter',
              coordinateSystem: 'calendar',
              name: first.name,
              data: points,
              symbolSize: 6,
              itemStyle: { color: accentColor, opacity: 0.9 },
            }
          : isScatter
          ? {
              type: 'scatter',
              coordinateSystem: 'calendar',
              name: first.name,
              data: points,
              symbolSize: (value: unknown) => {
                const raw = Array.isArray(value) ? Number(value[1]) : Number(value);
                const ratio =
                  maxAbsValue > 0 && Number.isFinite(raw)
                    ? Math.min(1, Math.abs(raw) / maxAbsValue)
                    : 0;
                return 4 + 14 * Math.sqrt(ratio);
              },
              itemStyle: { color: accentColor, opacity: 0.85, borderColor: borderColor, borderWidth: 0.5 },
              emphasis: { scale: 1.25 },
            }
          : {
              type: 'heatmap',
              coordinateSystem: 'calendar',
              name: first.name,
              data: points,
              label: { show: false },
              itemStyle: { borderColor: borderColor, borderWidth: 0.5 },
              emphasis: { itemStyle: { borderColor: textColor, borderWidth: 1 } },
            },
      ],
    };
  }

  if (type === 'pictorialBar') {
    assertVariant([
      'basic',
      'diamond',
      'circle',
      'stacked',
      'dotted',
      'triangle',
      'arrow',
      'pin',
    ]);
    const isDiamond = variant === 'diamond';
    const isCircle = variant === 'circle';
    const isStacked = variant === 'stacked';
    const shape =
      variant === 'diamond'
        ? 'diamond'
        : variant === 'circle'
          ? 'circle'
          : variant === 'dotted'
            ? 'rect'
            : variant === 'triangle'
              ? 'triangle'
              : variant === 'arrow'
                ? 'arrow'
                : variant === 'pin'
                  ? 'pin'
                  : 'roundRect';
    const symbolSize =
      variant === 'diamond'
        ? [14, 10]
        : variant === 'circle'
          ? [10, 10]
          : variant === 'dotted'
            ? [12, 2]
            : variant === 'triangle'
              ? [12, 10]
              : variant === 'arrow'
                ? [14, 12]
                : variant === 'pin'
                  ? [14, 16]
                  : [14, 6];
    const symbolMargin = isCircle || variant === 'dotted' ? 3 : variant === 'pin' ? 2 : 1;
    const maxWidth = isDiamond || variant === 'triangle' || variant === 'arrow' || variant === 'pin'
      ? 28
      : isCircle
        ? 24
        : isStacked
          ? 30
          : 26;
    return {
      ...common,
      grid,
      xAxis: { type: 'category', data: labels, ...axis },
      yAxis: { type: 'value', ...axis },
      series: series.map((item) => ({
        name: item.name,
        type: 'pictorialBar',
        data: numericSeriesData(item.data),
        symbol: shape,
        symbolRepeat: true,
        symbolMargin,
        symbolSize,
        symbolClip: true,
        ...(isStacked ? { stack: 'total' } : {}),
        barMaxWidth: maxWidth,
        z: 3,
      })),
    };
  }

  if (
    type === 'bar' &&
    (variant === 'polar' || variant === 'polarStacked' || variant === 'polarRounded')
  ) {
    const polarStacked = variant === 'polarStacked';
    const polarRounded = variant === 'polarRounded';
    return {
      ...common,
      polar: {
        radius: polarRounded ? ['24%', '70%'] : ['12%', '66%'],
        center: ['50%', spec.title ? '56%' : '50%'],
      },
      angleAxis: { type: 'category', data: labels, ...axis },
      radiusAxis: { type: 'value', ...axis },
      series: series.map((item) => ({
        name: item.name,
        type: 'bar',
        coordinateSystem: 'polar',
        data: numericSeriesData(item.data),
        ...(polarStacked ? { stack: 'total' } : {}),
        ...(polarRounded
          ? { barWidth: '42%', itemStyle: { borderRadius: 10 } }
          : { barMaxWidth: 24 }),
      })),
    };
  }
}
