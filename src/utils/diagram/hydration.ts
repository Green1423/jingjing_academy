import type { ChartSpec } from '@/utils/chartTemplates';
import { buildChartOption } from './chartOptions';
import { escapeHtml, type DiagramKind } from './kinds';
import { sanitizeMermaidFlowchart } from './flowchartSource';
import { MAX_FENCE_SOURCE_BYTES, fenceSourceBytes } from '@/utils/markdownFences';

const MAX_DIAGRAMS_PER_VIEW = 24;

function validateChartSpec(value: unknown): ChartSpec {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('图表数据必须是非空 JSON 对象');
  }
  const spec = value as Partial<ChartSpec> & Record<string, unknown>;
  if (typeof spec.type !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(spec.type)) {
    throw new Error('图表缺少有效的 type 字段');
  }
  if (spec.series !== undefined && !Array.isArray(spec.series)) {
    throw new Error('图表 series 必须是数组');
  }
  if (Array.isArray(spec.series) && spec.series.length > 64) {
    throw new Error('图表 series 数量超过 64');
  }
  return value as ChartSpec;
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
      // On syntax errors Mermaid otherwise appends a 150px error SVG directly to
      // <body>, leaking a giant "Syntax error in text" over the current screen even
      // after navigating away from the diagram. We render errors inside the block.
      suppressErrorRendering: true,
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
    const safeSource = sanitizeMermaidFlowchart(source);
    try {
      // Models often emit raw LaTeX braces / brackets / parentheses inside
      // labels. Quote those labels before lexing instead of letting Mermaid
      // interpret them as shape tokens (DIAMOND_START etc.).
      const result = await mermaid.render(id, safeSource);
      element.innerHTML = result.svg;
      result.bindFunctions?.(element);
    } catch (error) {
      // Defensive cleanup for Mermaid versions that ignore suppressErrorRendering
      // and append their temporary error container (`d<id>`) straight to body.
      document.getElementById(`d${id}`)?.remove();
      throw error;
    }
  });
  mermaidQueue = job.catch(() => undefined);
  await job;
}

let echartsPromise: Promise<typeof import('echarts')> | null = null;

async function loadEcharts() {
  echartsPromise ??= import('echarts');
  return echartsPromise;
}

const WORLD_GEO_URL = new URL('../../assets/geo/world.json', import.meta.url).href;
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

async function renderChart(element: HTMLElement, source: string): Promise<() => void> {
  let spec: ChartSpec;
  try {
    spec = validateChartSpec(JSON.parse(source));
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
  let resizeFrame = 0;
  const observer = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(() => {
        if (resizeFrame) return;
        resizeFrame = requestAnimationFrame(() => {
          resizeFrame = 0;
          chart.resize();
        });
      })
    : null;
  observer?.observe(element);
  return () => {
    if (resizeFrame) cancelAnimationFrame(resizeFrame);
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
  // Count already-live instances in this view. Streaming may call this helper
  // again after an append keeps earlier placeholders connected, so resetting
  // the quota to zero here would let a long turn accumulate unbounded charts.
  let started = root.querySelectorAll<HTMLElement>(
    '[data-jj-diagram][data-jj-state="ready"], [data-jj-diagram][data-jj-state="rendering"]',
  ).length;
  for (const element of nodes) {
    const existing = activeHydrations.get(element);
    if (existing) {
      // Another effect run already started this placeholder; just share it.
      handled.push(element);
      continue;
    }
    if (element.dataset.jjState !== 'pending') continue;
    if (started >= MAX_DIAGRAMS_PER_VIEW) {
      element.dataset.jjState = 'deferred';
      element.innerHTML = `<div class="jj-diagram-error-title">本消息图表超过 ${MAX_DIAGRAMS_PER_VIEW} 个，后续图表已折叠以保持流畅</div>`;
      continue;
    }
    let source = '';
    try {
      source = decodeURIComponent(element.dataset.jjSource ?? '');
    } catch {
      source = element.dataset.jjSource ?? '';
    }
    if (fenceSourceBytes(source) > MAX_FENCE_SOURCE_BYTES) {
      element.dataset.jjState = 'error';
      element.innerHTML = `<div class="jj-diagram-error-title">图表源代码超过 ${MAX_FENCE_SOURCE_BYTES} B 上限，已停止渲染</div>`;
      continue;
    }
    startHydration(element, element.dataset.jjDiagram as DiagramKind, source);
    started += 1;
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
