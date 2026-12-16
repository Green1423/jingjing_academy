import {
  CHART_TYPES,
  parseChartCalendarDate,
  type ChartSpec,
} from '@/utils/chartTemplates';

export type DiagramKind = 'flowchart' | 'chart';

const DIAGRAM_LANGUAGES: Record<string, DiagramKind> = {
  flowchart: 'flowchart',
  mermaid: 'flowchart',
  chart: 'chart',
  echarts: 'chart',
};

export function diagramKindForFence(info: string): DiagramKind | null {
  const language = (info ?? '').trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  return DIAGRAM_LANGUAGES[language] ?? null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Fenced ```flowchart / ```chart blocks become lightweight DOM placeholders
 * inside MathMarkdown's HTML; a mount effect hydrates them lazily via Mermaid
 * / ECharts. Source text is URI-encoded into a data attribute so it cannot
 * break the surrounding HTML.
 */
export function diagramPlaceholderHtml(kind: DiagramKind, source: string): string {
  return (
    `<div class="jj-diagram jj-diagram-${kind}" data-jj-diagram="${kind}" ` +
    `data-jj-source="${encodeURIComponent(source)}" data-jj-state="pending">` +
    `<div class="jj-diagram-loading">正在渲染${kind === 'flowchart' ? '流程图' : '图表'}…</div></div>`
  );
}

function parseAlpha(value: string | undefined): number {
  if (!value) return 1;
  const trimmed = value.trim();
  if (trimmed.endsWith('%')) return Number(trimmed.slice(0, -1)) / 100;
  return Number(trimmed);
}

function parseColor(color: string): [number, number, number, number] | null {
  const rgb = color.match(
    /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?/i,
  );
  if (rgb) {
    return [
      Number(rgb[1]),
      Number(rgb[2]),
      Number(rgb[3]),
      parseAlpha(rgb[4]),
    ];
  }
  // Modern Chromium returns wide-gamut color-mix results as color(srgb r g b / a).
  const srgb = color.match(
    /color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)/i,
  );
  if (srgb) {
    return [
      Math.round(Number(srgb[1]) * 255),
      Math.round(Number(srgb[2]) * 255),
      Math.round(Number(srgb[3]) * 255),
      parseAlpha(srgb[4]),
    ];
  }
  return null;
}

function isLightSurface(element: HTMLElement): boolean {
  let current: HTMLElement | null = element;
  for (let depth = 0; depth < 8 && current; depth += 1) {
    const color = parseColor(getComputedStyle(current).backgroundColor);
    if (color && color[3] > 0.35) {
      return (color[0] * 299 + color[1] * 587 + color[2] * 114) / 1000 > 160;
    }
    current = current.parentElement;
  }
  return false;
}

function cssColor(element: HTMLElement, variable: string, fallback: string): string {
  const value = getComputedStyle(element).getPropertyValue(variable).trim();
  return value || fallback;
}

let mermaidPromise: Promise<typeof import('mermaid').default> | null = null;
let mermaidQueue: Promise<void> = Promise.resolve();
let mermaidCounter = 0;

async function loadMermaid() {
  mermaidPromise ??= import('mermaid').then((module) => module.default);
  return mermaidPromise;
}

async function renderFlowchart(element: HTMLElement, source: string): Promise<void> {
  const job = mermaidQueue.then(async () => {
    const mermaid = await loadMermaid();
    const lightSurface = isLightSurface(element);
    const textColor = getComputedStyle(element).color;
    const themeVariables = lightSurface
      ? undefined
      : {
          primaryColor: cssColor(element, '--md-sys-color-surface-container-high', textColor),
          primaryTextColor: cssColor(element, '--md-sys-color-on-surface', textColor),
          primaryBorderColor: cssColor(element, '--md-sys-color-primary', textColor),
          lineColor: cssColor(element, '--md-sys-color-primary', textColor),
          secondaryColor: cssColor(element, '--md-sys-color-primary-container', textColor),
          tertiaryColor: cssColor(element, '--md-sys-color-surface-container', textColor),
          mainBkg: cssColor(element, '--md-sys-color-surface-container-high', textColor),
          nodeBorder: cssColor(element, '--md-sys-color-primary', textColor),
          clusterBkg: cssColor(element, '--md-sys-color-surface-container-low', textColor),
          clusterBorder: cssColor(element, '--md-sys-color-outline-variant', textColor),
          edgeLabelBackground: cssColor(element, '--md-sys-color-surface-container', textColor),
          textColor: cssColor(element, '--md-sys-color-on-surface', textColor),
          titleColor: cssColor(element, '--md-sys-color-on-surface', textColor),
        };
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: lightSurface ? 'default' : 'base',
      themeVariables,
      fontFamily: '"Microsoft YaHei", "Segoe UI", system-ui, sans-serif',
      flowchart: {
        htmlLabels: false,
        curve: 'basis',
        useMaxWidth: true,
        nodeSpacing: 34,
        rankSpacing: 52,
        padding: 15,
      },
    } as any);
    const id = `jj-diagram-${Date.now().toString(36)}-${++mermaidCounter}`;
    const result = await mermaid.render(id, source);
    element.innerHTML = result.svg;
    result.bindFunctions?.(element);
  });
  mermaidQueue = job.catch(() => undefined);
  await job;
}

let echartsPromise: Promise<typeof import('echarts')> | null = null;

async function loadEcharts() {
  echartsPromise ??= import('echarts');
  return echartsPromise;
}

function chartAxisStyle(textColor: string, borderColor: string) {
  return {
    axisLabel: { color: textColor, fontSize: 11 },
    axisLine: { lineStyle: { color: borderColor } },
    splitLine: { lineStyle: { color: borderColor, opacity: 0.55 } },
    axisTick: { show: false },
  };
}

function finiteNumber(value: unknown, fallback = 0): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function numericSeriesData(data: unknown): number[] {
  if (!Array.isArray(data)) return [];
  return data.map((value) => (Array.isArray(value) ? finiteNumber(value[1]) : finiteNumber(value)));
}

/** Numeric tuple rows (candlestick OHLC / boxplot five-number summary). */
function chartTupleData(data: unknown, tupleLength: number): number[][] {
  if (!Array.isArray(data)) return [];
  const rows: number[][] = [];
  for (const value of data) {
    if (!Array.isArray(value) || value.length < tupleLength) continue;
    const tuple = value.slice(0, tupleLength).map((cell) => Number(cell));
    if (tuple.every((cell) => Number.isFinite(cell))) rows.push(tuple);
  }
  return rows;
}

interface NormalizedChartLink {
  source: string;
  target: string;
  value?: number;
}

function normalizeChartLinks(raw: unknown, chartName: string): NormalizedChartLink[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) {
    throw new Error(`${chartName}的 links 必须是数组：[{ source, target, value? }]`);
  }
  return raw.map((item, index) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`${chartName}的第 ${index + 1} 条链接格式无效，应为 { source, target, value? }`);
    }
    const row = item as { source?: unknown; target?: unknown; value?: unknown };
    const source = String(row.source ?? '').trim();
    const target = String(row.target ?? '').trim();
    if (!source || !target) {
      throw new Error(`${chartName}的第 ${index + 1} 条链接缺少 source 或 target`);
    }
    let value: number | undefined;
    if (row.value !== undefined && row.value !== null && row.value !== '') {
      value = Number(row.value);
      if (!Number.isFinite(value)) {
        throw new Error(`${chartName}的第 ${index + 1} 条链接 value 不是有效数字`);
      }
    }
    return value === undefined ? { source, target } : { source, target, value };
  });
}

function assertSankeyAcyclic(links: NormalizedChartLink[]): void {
  const adjacency = new Map<string, string[]>();
  for (const link of links) {
    const next = adjacency.get(link.source);
    if (next) next.push(link.target);
    else adjacency.set(link.source, [link.target]);
  }
  const state = new Map<string, 1 | 2>();
  const hasCycle = (node: string): boolean => {
    const current = state.get(node);
    if (current === 1) return true;
    if (current === 2) return false;
    state.set(node, 1);
    for (const next of adjacency.get(node) ?? []) {
      if (hasCycle(next)) return true;
    }
    state.set(node, 2);
    return false;
  };
  for (const node of adjacency.keys()) {
    if (hasCycle(node)) {
      throw new Error('桑基图的 links 不能包含循环（需为有向无环图）');
    }
  }
}

function formatCalendarIso(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Calendar heatmaps read best when the calendar covers whole months even if
 * the data only fills a few days. Expand the min/max data dates to the first
 * and last day of their months (multi-month and multi-year ranges work too).
 */
function calendarMonthRange(firstIso: string, lastIso: string): [string, string] {
  const first = parseChartCalendarDate(firstIso);
  const last = parseChartCalendarDate(lastIso);
  if (!first || !last) return [firstIso, lastIso];
  const start = new Date(first.year, first.month - 1, 1);
  start.setFullYear(first.year, first.month - 1, 1);
  const end = new Date(last.year, last.month, 0);
  end.setFullYear(last.year, last.month, 0);
  return [formatCalendarIso(start), formatCalendarIso(end)];
}

function movingAverage(values: number[], period: number): Array<number | null> {
  const result: Array<number | null> = [];
  let sum = 0;
  for (let index = 0; index < values.length; index += 1) {
    sum += values[index];
    if (index >= period) sum -= values[index - period];
    result.push(index >= period - 1 ? Number((sum / period).toFixed(4)) : null);
  }
  return result;
}

export function buildChartOption(
  spec: ChartSpec,
  textColor: string,
  borderColor: string,
  accentColor: string,
  /** Theme palette [primary, secondary, tertiary] used by multi-color styles. */
  paletteColors?: string[],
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
  const colorAt = (index: number) => palette[index % palette.length] || accentColor;
  const labels = Array.isArray(spec.labels) ? spec.labels.map(String) : [];
  const series = spec.series.map((item, index) => ({
    name: String(item?.name ?? `系列 ${index + 1}`),
    data: Array.isArray(item?.data) ? item.data : [],
  }));
  const firstSeriesOnly = [
    'pie',
    'gauge',
    'funnel',
    'treemap',
    'sunburst',
    'tree',
    'calendar',
    'graph',
    'sankey',
  ].includes(type);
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

  if (type === 'candlestick' || type === 'boxplot') {
    assertVariant(type === 'candlestick' ? ['basic', 'ma', 'hollow'] : ['basic', 'horizontal']);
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
    const candleSeries: any[] = [];
    series.forEach((item, index) => {
      candleSeries.push({
        name: item.name,
        type: 'candlestick',
        data: tuplesBySeries[index],
        barMaxWidth: 22,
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
      xAxis: { type: 'category', data: labels, boundaryGap: true, ...axis },
      yAxis: { type: 'value', scale: true, ...axis },
      series: candleSeries,
    };
  }

  if (type === 'graph') {
    assertVariant(['basic', 'circular']);
    const links = normalizeChartLinks(spec.links, '关系图');
    const nodeNames: string[] = [];
    const seenNodes = new Set<string>();
    const addNode = (raw: unknown) => {
      const name = String(raw ?? '').trim();
      if (name && !seenNodes.has(name)) {
        seenNodes.add(name);
        nodeNames.push(name);
      }
    };
    labels.forEach(addNode);
    for (const link of links) {
      addNode(link.source);
      addNode(link.target);
    }
    if (nodeNames.length === 0) {
      throw new Error('关系图至少需要一个节点：请在 labels 中提供节点名称，或提供 links 端点');
    }
    const first = shownSeries[0];
    const rawValues = numericSeriesData(first.data);
    const nodeValue = new Map<string, number>();
    labels.forEach((raw, index) => {
      const name = raw.trim();
      if (!name || nodeValue.has(name)) return;
      const value = rawValues[index];
      nodeValue.set(name, typeof value === 'number' && value > 0 ? value : 0);
    });
    const maxNodeValue = Math.max(0, ...nodeNames.map((name) => nodeValue.get(name) ?? 0));
    const positiveLinkValues = links
      .map((link) => link.value)
      .filter((value): value is number => typeof value === 'number' && value > 0);
    const maxLinkValue = Math.max(0, ...positiveLinkValues);
    const isCircular = variant === 'circular';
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
          label: { show: true, position: 'right', color: textColor, fontSize: 11 },
          labelLayout: { hideOverlap: true },
          lineStyle: { color: 'source', opacity: 0.55, curveness: 0.16 },
          emphasis: { focus: 'adjacency', lineStyle: { opacity: 0.9 } },
          force: { repulsion: 210, edgeLength: [46, 110], gravity: 0.08, layoutAnimation: false },
          circular: { rotateLabel: false },
        },
      ],
    };
  }

  if (type === 'sankey') {
    assertVariant(['basic', 'vertical', 'rightAligned']);
    const links = normalizeChartLinks(spec.links, '桑基图');
    if (links.length === 0) {
      throw new Error('桑基图需要至少一条 links（source → target → value）');
    }
    links.forEach((link, index) => {
      if (typeof link.value !== 'number' || !Number.isFinite(link.value) || link.value <= 0) {
        throw new Error(`桑基图第 ${index + 1} 条链接的 value 必须为大于 0 的数值`);
      }
    });
    assertSankeyAcyclic(links);
    const nodeNames: string[] = [];
    const seenNodes = new Set<string>();
    const addNode = (raw: unknown) => {
      const name = String(raw ?? '').trim();
      if (name && !seenNodes.has(name)) {
        seenNodes.add(name);
        nodeNames.push(name);
      }
    };
    labels.forEach(addNode);
    for (const link of links) {
      addNode(link.source);
      addNode(link.target);
    }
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
          data: nodeNames.map((name) => ({ name })),
          links: links.map((link) => ({
            source: link.source,
            target: link.target,
            value: link.value,
          })),
          nodeWidth: 12,
          nodeGap: 10,
          nodeAlign: variant === 'rightAligned' ? 'right' : 'justify',
          layoutIterations: 32,
          draggable: false,
          label: {
            color: textColor,
            fontSize: 11,
            position: vertical ? 'top' : 'right',
          },
          itemStyle: { borderWidth: 0 },
          lineStyle: { color: 'gradient', curveness: 0.5, opacity: 0.42 },
          emphasis: { focus: 'adjacency' },
        },
      ],
    };
  }

  if (type === 'tree') {
    assertVariant(['basic', 'radial', 'vertical', 'bottomUp']);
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
    const stackLayout = isVertical || isBottomUp;
    return {
      ...common,
      series: [
        {
          type: 'tree',
          name: first.name,
          data: [{ name: first.name || '根节点', children }],
          layout: isRadial ? 'radial' : 'orthogonal',
          orient: isVertical ? 'TB' : isBottomUp ? 'BT' : 'LR',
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
          left: stackLayout ? 22 : isRadial ? 64 : 78,
          right: stackLayout ? 22 : isRadial ? 64 : 104,
          symbol: 'circle',
          symbolSize: 8,
          initialTreeDepth: -1,
          expandAndCollapse: false,
          roam: false,
          lineStyle: { color: borderColor, width: 1.2, curveness: 0.5 },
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
                position: 'left',
                verticalAlign: 'middle',
                align: 'right',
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
                  position: 'right',
                  verticalAlign: 'middle',
                  align: 'left',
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
    assertVariant(['basic', 'smooth']);
    if (labels.length < 2) {
      throw new Error('平行坐标图至少需要 2 个维度（labels）');
    }
    const samples = series.map((item) => numericSeriesData(item.data).slice(0, labels.length));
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
        bottom: 22,
      },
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
    assertVariant(['basic', 'scatter']);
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
    const maxAbsValue = Math.max(0, ...numericValues.map((value) => Math.abs(value)));
    return {
      ...common,
      calendar: {
        range,
        top: spec.title ? 52 : 24,
        bottom: isScatter ? 16 : 46,
        left: 24,
        right: 14,
        cellSize: 'auto',
        orient: 'horizontal',
        splitLine: { show: true, lineStyle: { color: borderColor, width: 1, opacity: 0.8 } },
        itemStyle: { color: 'transparent', borderColor: borderColor, borderWidth: 0.5 },
        dayLabel: { color: textColor, fontSize: 9, firstDay: 1, nameMap: 'ZH' },
        monthLabel: { color: textColor, fontSize: 10, nameMap: 'ZH' },
        yearLabel: { color: textColor, fontSize: 11 },
      },
      ...(isScatter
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
        isScatter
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
    assertVariant(['basic', 'diamond', 'circle', 'stacked']);
    const isDiamond = variant === 'diamond';
    const isCircle = variant === 'circle';
    const isStacked = variant === 'stacked';
    return {
      ...common,
      grid,
      xAxis: { type: 'category', data: labels, ...axis },
      yAxis: { type: 'value', ...axis },
      series: series.map((item) => ({
        name: item.name,
        type: 'pictorialBar',
        data: numericSeriesData(item.data),
        symbol: isDiamond ? 'diamond' : isCircle ? 'circle' : 'roundRect',
        symbolRepeat: true,
        symbolMargin: isCircle ? 3 : 1,
        symbolSize: isDiamond ? [14, 10] : isCircle ? [10, 10] : [14, 6],
        symbolClip: true,
        ...(isStacked ? { stack: 'total' } : {}),
        barMaxWidth: isDiamond ? 28 : isCircle ? 24 : isStacked ? 30 : 26,
        z: 3,
      })),
    };
  }

  if (type === 'bar' && (variant === 'polar' || variant === 'polarStacked')) {
    const polarStacked = variant === 'polarStacked';
    return {
      ...common,
      polar: { radius: ['12%', '66%'], center: ['50%', spec.title ? '56%' : '50%'] },
      angleAxis: { type: 'category', data: labels, ...axis },
      radiusAxis: { type: 'value', ...axis },
      series: series.map((item) => ({
        name: item.name,
        type: 'bar',
        coordinateSystem: 'polar',
        data: numericSeriesData(item.data),
        ...(polarStacked ? { stack: 'total' } : {}),
        barMaxWidth: 24,
      })),
    };
  }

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

  if (type === 'pie') {
    const pieData = labels
      .map((name, index) => ({ name, value: numericSeriesData(series[0].data)[index] ?? 0 }))
      .filter((item) => Number.isFinite(item.value));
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

  if (type === 'funnel') {
    const isPyramid = variant === 'pyramid';
    const isLeft = variant === 'left';
    return {
      ...common,
      series: [
        {
          type: 'funnel',
          name: series[0].name,
          left: isLeft ? '18%' : '10%',
          right: '10%',
          top: spec.title ? 46 : 18,
          bottom: 18,
          minSize: isPyramid ? '14%' : '18%',
          maxSize: '96%',
          sort: isPyramid ? 'ascending' : 'descending',
          funnelAlign: isLeft ? 'left' : 'center',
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
    return {
      ...common,
      radar: {
        indicator: indicatorNames.map((name) => ({ name, max: Math.ceil(maxValue * 1.15) })),
        radius: isCircle ? '66%' : '63%',
        center: ['50%', '55%'],
        shape: isCircle ? 'circle' : 'polygon',
        splitNumber: isCircle ? 5 : 4,
        axisName: { color: textColor, fontSize: 11 },
        axisLine: { lineStyle: { color: borderColor } },
        splitLine: { lineStyle: { color: borderColor, opacity: 0.6 } },
        splitArea: {
          areaStyle: { color: isCircle ? ['transparent', borderColor] : ['transparent'] },
        },
      },
      series: [
        {
          type: 'radar',
          symbolSize: 5,
          data: series.map((item) => ({
            name: item.name,
            value: indicatorNames.map((_, index) => finiteNumber(item.data[index])),
            areaStyle: isArea ? { opacity: 0.25 } : undefined,
            lineStyle: { width: 2 },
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
    return {
      ...common,
      grid: {
        left: 56,
        right: 18,
        top: spec.title ? 44 : 18,
        bottom: 52,
        containLabel: true,
      },
      xAxis: { type: 'category', data: labels, ...chartAxisStyle(textColor, borderColor) },
      yAxis: {
        type: 'category',
        data: series.map((item) => item.name),
        ...chartAxisStyle(textColor, borderColor),
      },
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
      series: [
        {
          type: 'heatmap',
          data: points,
          label: { show: true, color: textColor, fontSize: 10 },
          itemStyle: { borderColor: borderColor, borderWidth: 1 },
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
            label: { show: true, color: textColor, fontSize: 11, formatter: '{b}\n{c}' },
            itemStyle: {
              borderColor: borderColor,
              borderWidth: 2,
              gapWidth: isRounded ? 4 : 2,
              ...(isRounded ? { borderRadius: 8 } : {}),
            },
            data: children,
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
    const isBubble = variant === 'bubble';
    const isEffect = variant === 'effect';
    return {
      ...common,
      animation: isEffect,
      grid,
      xAxis: { type: 'value', ...axis },
      yAxis: { type: 'value', ...axis },
      series: series.map((item) => {
        const points = (Array.isArray(item.data) ? item.data : [])
          .map((value) =>
            Array.isArray(value)
              ? [finiteNumber(value[0]), finiteNumber(value[1])]
              : [0, finiteNumber(value)],
          )
          .filter((point) => point.every((value) => Number.isFinite(value)));
        return {
          name: item.name,
          data: points,
          type: isEffect ? 'effectScatter' : 'scatter',
          symbolSize: isBubble
            ? (value: [number, number]) =>
                Math.max(9, Math.min(34, Math.sqrt(Math.abs(value[1])) * 3.6))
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

async function renderChart(element: HTMLElement, source: string): Promise<() => void> {
  let spec: ChartSpec;
  try {
    spec = JSON.parse(source);
  } catch (error) {
    throw new Error(`chart JSON 解析失败：${String(error)}`);
  }
  const echarts = await loadEcharts();
  const style = getComputedStyle(element);
  const textColor = style.color;
  const borderColor = style.borderColor;
  const accentColor =
    style.getPropertyValue('--md-sys-color-primary').trim() || borderColor || textColor;
  const secondaryColor =
    style.getPropertyValue('--md-sys-color-secondary').trim() || accentColor;
  const tertiaryColor =
    style.getPropertyValue('--md-sys-color-tertiary').trim() || secondaryColor;
  const option = buildChartOption(spec, textColor, borderColor, accentColor, [
    accentColor,
    secondaryColor,
    tertiaryColor,
  ]);
  element.innerHTML = '';
  const chart = echarts.init(element, undefined, { renderer: 'svg' });
  chart.setOption(option);
  const observer =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => chart.resize())
      : null;
  observer?.observe(element);
  return () => {
    observer?.disconnect();
    chart.dispose();
  };
}

interface ActiveHydration {
  cleanup: (() => void) | null;
  disposed: boolean;
}

// Hydration is idempotent per placeholder. React StrictMode mounts effects
// twice in dev (mount -> cleanup -> mount again); doing the work only once per
// DOM element keeps the second mount attached to the same job instead of
// losing a diagram whose placeholder was already marked "rendering".
const activeHydrations = new WeakMap<HTMLElement, ActiveHydration>();

function disposeActiveHydration(element: HTMLElement): void {
  const active = activeHydrations.get(element);
  if (!active) return;
  activeHydrations.delete(element);
  active.disposed = true;
  try {
    active.cleanup?.();
  } catch {
    // ignore chart disposal error
  }
}

function startHydration(element: HTMLElement, kind: DiagramKind, source: string): void {
  const active: ActiveHydration = { cleanup: null, disposed: false };
  activeHydrations.set(element, active);
  element.dataset.jjState = 'rendering';

  void (async () => {
    try {
      if (kind === 'flowchart') {
        await renderFlowchart(element, source);
      } else {
        const cleanup = await renderChart(element, source);
        if (active.disposed || activeHydrations.get(element) !== active) {
          cleanup();
          return;
        }
        active.cleanup = cleanup;
      }
      if (active.disposed || activeHydrations.get(element) !== active) {
        active.disposed = true;
        active.cleanup?.();
        return;
      }
      element.dataset.jjState = 'ready';
    } catch (error) {
      if (active.disposed || activeHydrations.get(element) !== active) return;
      activeHydrations.delete(element);
      active.disposed = true;
      element.dataset.jjState = 'error';
      element.innerHTML =
        `<div class="jj-diagram-error-title">${
          kind === 'flowchart' ? '流程图' : '图表'
        }渲染失败</div><pre class="jj-diagram-error">${escapeHtml(String(error))}</pre>` +
        `<pre class="jj-diagram-source">${escapeHtml(source)}</pre>`;
    }
  })();
}

/**
 * Hydrates diagram placeholders under `root`. The job survives React
 * StrictMode's immediate effect re-run; cleanup only disposes chart instances
 * once their placeholder has actually been removed from the document (or its
 * html has been replaced by a re-render).
 */
export function hydrateDiagramBlocks(root: HTMLElement): () => void {
  const nodes = Array.from(
    root.querySelectorAll<HTMLElement>(
      '[data-jj-diagram][data-jj-state="pending"], [data-jj-diagram][data-jj-state="rendering"]',
    ),
  );
  const handled: HTMLElement[] = [];
  for (const element of nodes) {
    const existing = activeHydrations.get(element);
    if (existing) {
      // Another effect run already started this placeholder; just share it.
      handled.push(element);
      continue;
    }
    if (element.dataset.jjState !== 'pending') continue;
    let source = '';
    try {
      source = decodeURIComponent(element.dataset.jjSource ?? '');
    } catch {
      source = element.dataset.jjSource ?? '';
    }
    startHydration(element, element.dataset.jjDiagram as DiagramKind, source);
    handled.push(element);
  }

  return () => {
    if (handled.length === 0) return;
    // Defer until after React has committed the DOM update. A dev StrictMode
    // fake cleanup keeps the element connected and must not dispose the chart;
    // a real unmount / html replacement disconnects it and should release it.
    queueMicrotask(() => {
      for (const element of handled) {
        if (!element.isConnected) disposeActiveHydration(element);
      }
    });
  };
}
