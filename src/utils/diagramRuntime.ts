import type { ChartSpec } from '@/utils/chartTemplates';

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

function parseRgb(color: string): [number, number, number] | null {
  const match = color.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function isLightSurface(element: HTMLElement): boolean {
  let current: HTMLElement | null = element;
  for (let depth = 0; depth < 8 && current; depth += 1) {
    const rgb = parseRgb(getComputedStyle(current).backgroundColor);
    if (rgb) return (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000 > 160;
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

function buildChartOption(spec: ChartSpec, textColor: string, borderColor: string) {
  const validTypes: ChartSpec['type'][] = ['bar', 'line', 'area', 'pie', 'scatter'];
  if (!spec || typeof spec !== 'object' || !validTypes.includes(spec.type)) {
    throw new Error('chart 块需要 JSON：type 为 bar / line / area / pie / scatter');
  }
  if (!Array.isArray(spec.series) || spec.series.length === 0) {
    throw new Error('chart 块的 series 至少需要一个数据系列');
  }
  const labels = Array.isArray(spec.labels) ? spec.labels.map(String) : [];
  const series = spec.series.map((item, index) => ({
    name: String(item?.name ?? `系列 ${index + 1}`),
    data: Array.isArray(item?.data) ? item.data : [],
  }));
  const isPie = spec.type === 'pie';
  const isScatter = spec.type === 'scatter';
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
    tooltip: { trigger: isPie || isScatter ? 'item' : 'axis' },
    legend:
      series.length > 1 || isPie
        ? { bottom: 0, textStyle: { color: textColor, fontSize: 11 }, icon: 'roundRect' }
        : undefined,
  };
  if (isPie) {
    const pieData = labels.map((name, index) => ({
      name,
      value: Number(series[0].data[index] ?? 0),
    }));
    return {
      ...common,
      series: [
        {
          type: 'pie',
          name: series[0].name,
          radius: ['0%', '62%'],
          center: ['50%', '54%'],
          data: pieData,
          label: { color: textColor, fontSize: 11, formatter: '{b} {d}%' },
          labelLine: { lineStyle: { color: borderColor } },
          itemStyle: { borderColor: borderColor, borderWidth: 1 },
        },
      ],
    };
  }
  const axis = chartAxisStyle(textColor, borderColor);
  const grid = {
    left: 44,
    right: 18,
    top: spec.title ? 42 : 18,
    bottom: series.length > 1 ? 42 : 30,
    containLabel: true,
  };
  if (isScatter) {
    return {
      ...common,
      grid,
      xAxis: { type: 'value', ...axis },
      yAxis: { type: 'value', ...axis },
      series: series.map((item) => ({ ...item, type: 'scatter', symbolSize: 9 })),
    };
  }
  return {
    ...common,
    grid,
    xAxis: { type: 'category', data: labels, boundaryGap: spec.type === 'bar', ...axis },
    yAxis: { type: 'value', ...axis },
    series: series.map((item) => {
      if (spec.type === 'bar') {
        return { ...item, type: 'bar', barMaxWidth: 44, itemStyle: { borderRadius: [4, 4, 0, 0] } };
      }
      const isArea = spec.type === 'area';
      return {
        ...item,
        type: 'line',
        smooth: true,
        symbolSize: 6,
        ...(isArea
          ? {
              areaStyle: { opacity: 0.22 },
              ...(series.length > 1 ? { stack: 'total' } : {}),
            }
          : {}),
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
  const option = buildChartOption(spec, textColor, borderColor);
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
