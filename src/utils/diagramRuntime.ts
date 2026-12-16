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

const WORLD_GEO_URL = new URL('../assets/geo/world.json', import.meta.url).href;
let worldGeoPromise: Promise<unknown> | null = null;

async function loadWorldGeo(): Promise<unknown> {
  worldGeoPromise ??= fetch(WORLD_GEO_URL)
    .then((response) => {
      if (!response.ok) {
        throw new Error(`世界地图数据加载失败（HTTP ${response.status}）`);
      }
      return response.json();
    })
    .catch((error) => {
      worldGeoPromise = null;
      throw error;
    });
  return worldGeoPromise;
}

/**
 * Registers the bundled world GeoJSON lazily. Only map charts call this, so
 * the 1MB geography payload is not fetched/parsed on normal page startup.
 */
async function ensureWorldMap(echarts: typeof import('echarts')): Promise<void> {
  if (typeof echarts.getMap === 'function' && echarts.getMap('world')) return;
  const geo = await loadWorldGeo();
  echarts.registerMap('world', geo as Parameters<typeof echarts.registerMap>[1]);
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

  if (type === 'graph') {
    assertVariant(['basic', 'circular', 'directed']);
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
    const nodeLevel = new Map<string, number>();
    if (variant === 'levels') {
      nodeNames.forEach((name) => nodeLevel.set(name, 0));
      for (let pass = 0; pass < nodeNames.length; pass += 1) {
        for (const link of links) {
          const next = (nodeLevel.get(link.source) ?? 0) + 1;
          if ((nodeLevel.get(link.target) ?? 0) < next) nodeLevel.set(link.target, next);
        }
      }
    }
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
    const isBubble = variant === 'bubble';
    const isEffect = variant === 'effect';
    const pointsOf = (item: (typeof series)[number]): Array<[number, number]> =>
      (Array.isArray(item.data) ? item.data : [])
        .map((value) =>
          Array.isArray(value)
            ? ([finiteNumber(value[0]), finiteNumber(value[1])] as [number, number])
            : ([0, finiteNumber(value)] as [number, number]),
        )
        .filter((point) => point.every((value) => Number.isFinite(value)));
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
          symbolSize: (value: [number, number]) =>
            Math.max(10, Math.min(38, Math.sqrt(Math.abs(value[1])) * 3.2 + 4)),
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
  const neutralColor =
    style.getPropertyValue('--md-sys-color-surface-container-high').trim() ||
    borderColor ||
    textColor;
  const option = buildChartOption(spec, textColor, borderColor, accentColor, [
    accentColor,
    secondaryColor,
    tertiaryColor,
  ], neutralColor);
  if (spec.type === 'map') {
    await ensureWorldMap(echarts);
  }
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
