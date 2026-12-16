import { CHART_TYPES, type ChartSpec } from '@/utils/chartTemplates';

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

function buildChartOption(
  spec: ChartSpec,
  textColor: string,
  borderColor: string,
  accentColor: string,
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
  const labels = Array.isArray(spec.labels) ? spec.labels.map(String) : [];
  const series = spec.series.map((item, index) => ({
    name: String(item?.name ?? `系列 ${index + 1}`),
    data: Array.isArray(item?.data) ? item.data : [],
  }));
  const firstSeriesOnly = ['pie', 'gauge', 'funnel', 'treemap', 'sunburst'].includes(type);
  const shownSeries = firstSeriesOnly ? series.slice(0, 1) : series;
  const showLegend =
    type === 'pie' ||
    type === 'themeRiver' ||
    (!firstSeriesOnly && shownSeries.length > 1);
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

  if (type === 'pie') {
    const pieData = labels
      .map((name, index) => ({ name, value: numericSeriesData(series[0].data)[index] ?? 0 }))
      .filter((item) => Number.isFinite(item.value));
    const isDonut = variant === 'donut';
    const isRose = variant === 'rose';
    return {
      ...common,
      series: [
        {
          type: 'pie',
          name: series[0].name,
          radius: isDonut ? ['48%', '70%'] : isRose ? ['18%', '72%'] : ['0%', '62%'],
          center: ['50%', '54%'],
          roseType: isRose ? 'radius' : undefined,
          data: pieData,
          label: { color: textColor, fontSize: 11, formatter: '{b} {d}%' },
          labelLine: { lineStyle: { color: borderColor } },
          itemStyle: { borderColor: borderColor, borderWidth: 1 },
        },
      ],
    };
  }

  if (type === 'gauge') {
    const value = numericSeriesData(series[0].data)[0] ?? 0;
    const min = finiteNumber(spec.min, 0);
    const max = Math.max(min + 1, finiteNumber(spec.max, 100));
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
          gap: 2,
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
    return {
      ...common,
      radar: {
        indicator: indicatorNames.map((name) => ({ name, max: Math.ceil(maxValue * 1.15) })),
        radius: '63%',
        center: ['50%', '55%'],
        splitNumber: 4,
        axisName: { color: textColor, fontSize: 11 },
        axisLine: { lineStyle: { color: borderColor } },
        splitLine: { lineStyle: { color: borderColor, opacity: 0.6 } },
        splitArea: { areaStyle: { color: ['transparent'] } },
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
            itemStyle: { borderColor: borderColor, borderWidth: 2, gapWidth: 2 },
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
          radius: ['16%', '82%'],
          center: ['50%', '54%'],
          sort: undefined,
          label: { color: textColor, fontSize: 11 },
          itemStyle: { borderColor: borderColor, borderWidth: 1 },
          levels: [
            { label: { show: false } },
            { r0: '16%', r: '82%', label: { rotate: 0 } },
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

  const axis = chartAxisStyle(textColor, borderColor);
  const grid = {
    left: 44,
    right: 18,
    top: spec.title ? 42 : 18,
    bottom: showLegend ? 44 : 30,
    containLabel: true,
  };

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
  const option = buildChartOption(spec, textColor, borderColor, accentColor);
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
