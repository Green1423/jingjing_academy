/**
 * SVG/PNG export for the math board.
 *
 * Dependency direction is one-way: engine.ts imports the low-level SVG/PNG
 * helpers for its handle methods, registers the engine factory here, and
 * re-exports the public export wrappers below. This module never imports
 * engine.ts (not even types), so the module graph stays acyclic.
 */
import type { MathBoardSpec } from '@/types/mathboard';
import { normalizeMathBoard } from './spec';
import { readMathBoardTheme } from './theme';

/** Minimal engine contract needed by the export wrappers (injected by engine.ts). */
interface ExportableMathBoardEngine {
  getBoard: () => { update?: () => void } | null;
  getBoardElement: () => HTMLElement | null;
  destroy: () => void;
}

interface ExportEngineOptions {
  spec: MathBoardSpec;
  interactive: boolean;
  selectedId: string | null;
  focusObjectId: string | null;
}

type MathBoardEngineFactory = (
  host: HTMLElement,
  options: ExportEngineOptions,
) => ExportableMathBoardEngine;

let createEngine: MathBoardEngineFactory | null = null;

/** Registered once by engine.ts so export wrappers can build a temporary board. */
export function registerMathBoardEngineFactory(factory: MathBoardEngineFactory): void {
  createEngine = factory;
}

function requireEngineFactory(): MathBoardEngineFactory {
  if (!createEngine) throw new Error('数学画板导出引擎尚未初始化');
  return createEngine;
}

function removeExportNoise(svg: SVGSVGElement): void {
  // foreignObject (even an empty hidden one JSXGraph always appends) taints the
  // canvas when the SVG is drawn into an Image for PNG export.
  const selectors = ['.JXG_navigation', '.JXG_infobox', '.JXG_halo', '.JXG_navigation_button', '[data-mb-export-exclude]', 'foreignObject', 'foreignobject'];
  for (const selector of selectors) {
    svg.querySelectorAll(selector).forEach((node) => node.remove());
  }
}

/** Serialize the live JSXGraph SVG with theme background and without navigation overlays. */
export function serializeBoardSvg(boardEl: HTMLElement): string {
  const svg = boardEl.querySelector('svg') as SVGSVGElement | null;
  if (!svg) return '';
  const clone = svg.cloneNode(true) as SVGSVGElement;
  removeExportNoise(clone);
  const rect = boardEl.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width || boardEl.clientWidth || Number(svg.getAttribute('width')) || 960));
  const height = Math.max(1, Math.round(rect.height || boardEl.clientHeight || Number(svg.getAttribute('height')) || 600));
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  clone.setAttribute('viewBox', `0 0 ${width} ${height}`);
  clone.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  const theme = readMathBoardTheme(boardEl);
  const bg = theme.background && theme.background !== 'transparent' ? theme.background : theme.surface;
  const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  bgRect.setAttribute('x', '0');
  bgRect.setAttribute('y', '0');
  bgRect.setAttribute('width', '100%');
  bgRect.setAttribute('height', '100%');
  bgRect.setAttribute('fill', bg);
  bgRect.setAttribute('data-mb-export-background', 'true');
  clone.insertBefore(bgRect, clone.firstChild);
  const serialized = new XMLSerializer().serializeToString(clone);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${serialized}`;
}

function svgSize(svg: string, boardEl?: HTMLElement | null): { width: number; height: number } {
  const widthMatch = /<svg[^>]*\swidth="([0-9.]+)(?:px)?"/.exec(svg);
  const heightMatch = /<svg[^>]*\sheight="([0-9.]+)(?:px)?"/.exec(svg);
  let width = widthMatch ? parseFloat(widthMatch[1]) : 0;
  let height = heightMatch ? parseFloat(heightMatch[1]) : 0;
  if ((!width || !height) && boardEl) {
    width = width || boardEl.clientWidth || 960;
    height = height || boardEl.clientHeight || 600;
  }
  return { width: width || 960, height: height || 600 };
}

export async function renderSvgToPngDataUrl(svg: string, boardEl: HTMLElement | null, scale = 2): Promise<string> {
  if (!svg) throw new Error('画板尚未渲染，无法导出 PNG');
  const { width, height } = svgSize(svg, boardEl);
  const safeScale = Math.min(4, Math.max(0.5, Number.isFinite(scale) && scale > 0 ? scale : 2));
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('SVG 图像加载超时')), 10000);
      img.onload = () => { window.clearTimeout(timer); resolve(); };
      img.onerror = () => { window.clearTimeout(timer); reject(new Error('SVG 图像加载失败')); };
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * safeScale));
    canvas.height = Math.max(1, Math.round(height * safeScale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('当前环境不支持 Canvas 2D');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Export a standalone SVG string.
 * - `spec` provided → fresh offscreen render (clean, selection-free, uses the
 *   container's inherited theme tokens).
 * - no `spec` → serialize the live board inside `container`.
 */
export function exportMathBoardSvg(container: HTMLElement, spec?: MathBoardSpec | null): string {
  if (spec) {
    const createExportEngine = requireEngineFactory();
    const host = document.createElement('div');
    host.setAttribute('data-mb-export-host', '');
    host.className = 'bg-[var(--md-sys-color-surface-container-lowest)]';
    host.style.cssText = 'position:fixed;left:-100000px;top:0;width:960px;height:600px;overflow:hidden;pointer-events:none;';
    const parent = container?.isConnected ? container : document.body;
    parent.appendChild(host);
    let engine: ExportableMathBoardEngine | null = null;
    try {
      engine = createExportEngine(host, { spec: normalizeMathBoard(spec), interactive: false, selectedId: null, focusObjectId: null });
      engine.getBoard()?.update?.();
      const boardEl = engine.getBoardElement();
      if (!boardEl) throw new Error('无法创建导出画板');
      return serializeBoardSvg(boardEl);
    } finally {
      engine?.destroy();
      host.remove();
    }
  }
  const boardEl = container.matches?.('[data-mathboard-surface]')
    ? container
    : (container.querySelector?.('[data-mathboard-surface]') as HTMLElement | null);
  if (!boardEl) throw new Error('未找到数学画板，无法导出 SVG');
  return serializeBoardSvg(boardEl);
}

export async function exportMathBoardPng(
  container: HTMLElement,
  spec?: MathBoardSpec | null,
  options?: { scale?: number },
): Promise<string> {
  if (!spec) {
    const svg = exportMathBoardSvg(container, null);
    const boardEl = container.matches?.('[data-mathboard-surface]')
      ? container
      : (container.querySelector?.('[data-mathboard-surface]') as HTMLElement | null);
    return renderSvgToPngDataUrl(svg, boardEl, options?.scale ?? 2);
  }
  const createExportEngine = requireEngineFactory();
  const host = document.createElement('div');
  host.setAttribute('data-mb-export-host', '');
  host.className = 'bg-[var(--md-sys-color-surface-container-lowest)]';
  host.style.cssText = 'position:fixed;left:-100000px;top:0;width:960px;height:600px;overflow:hidden;pointer-events:none;';
  const parent = container?.isConnected ? container : document.body;
  parent.appendChild(host);
  let engine: ExportableMathBoardEngine | null = null;
  try {
    engine = createExportEngine(host, { spec: normalizeMathBoard(spec), interactive: false, selectedId: null, focusObjectId: null });
    const boardEl = engine.getBoardElement();
    if (!boardEl) throw new Error('无法创建导出画板');
    const svg = serializeBoardSvg(boardEl);
    return await renderSvgToPngDataUrl(svg, boardEl, options?.scale ?? 2);
  } finally {
    engine?.destroy();
    host.remove();
  }
}
