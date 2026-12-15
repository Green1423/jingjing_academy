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

function isLightText(element: HTMLElement): boolean {
  const rgb = parseRgb(getComputedStyle(element).color);
  if (!rgb) return false;
  return (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000 > 145;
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
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: isLightText(element) ? 'default' : 'dark',
      fontFamily: '"Microsoft YaHei", "Segoe UI", system-ui, sans-serif',
      flowchart: { htmlLabels: false, curve: 'basis', useMaxWidth: true },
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

/**
 * Hydrates pending diagram placeholders under `root`. Returns a cleanup that
 * cancels in-flight jobs and disposes ECharts instances + resize observers.
 */
export function hydrateDiagramBlocks(root: HTMLElement): () => void {
  const nodes = Array.from(
    root.querySelectorAll<HTMLElement>('[data-jj-diagram][data-jj-state="pending"]'),
  );
  if (nodes.length === 0) return () => undefined;
  let cancelled = false;
  const cleanups: Array<() => void> = [];

  void (async () => {
    for (const element of nodes) {
      if (cancelled || !element.isConnected) continue;
      const kind = element.dataset.jjDiagram as DiagramKind;
      let source = '';
      try {
        source = decodeURIComponent(element.dataset.jjSource ?? '');
        element.dataset.jjState = 'rendering';
        if (kind === 'flowchart') {
          await renderFlowchart(element, source);
        } else {
          const cleanup = await renderChart(element, source);
          cleanups.push(cleanup);
          if (cancelled) cleanup();
        }
        if (!cancelled) element.dataset.jjState = 'ready';
      } catch (error) {
        if (cancelled) continue;
        element.dataset.jjState = 'error';
        element.innerHTML =
          `<div class="jj-diagram-error-title">${
            kind === 'flowchart' ? '流程图' : '图表'
          }渲染失败</div><pre class="jj-diagram-error">${escapeHtml(String(error))}</pre>` +
          `<pre class="jj-diagram-source">${escapeHtml(source)}</pre>`;
      }
    }
  })();

  return () => {
    cancelled = true;
    for (const cleanup of cleanups) {
      try {
        cleanup();
      } catch {
        // ignore chart disposal error
      }
    }
  };
}
