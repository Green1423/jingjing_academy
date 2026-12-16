/**
 * Standalone SVG / PNG export for the 3D math board.
 *
 * The exporter re-renders the scene into the same primitive list the React
 * canvas uses (background, axes, ticks, labels and all visible objects; never
 * selection outlines or UI chrome) and serializes it with explicit colors and
 * fonts so the file is independent of app CSS.
 */
import type { MathBoard3DScene } from '@/types/mathboard3d';
import { buildMathBoard3DRender, type MathBoard3DPoint2, type MathBoard3DPrimitive } from './render';
import { readMathBoard3DTheme, type MathBoard3DTheme } from './theme';

export interface MathBoard3DExportOptions {
  width?: number;
  height?: number;
  /** PNG supersampling factor (1–4); ignored for SVG. */
  scale?: number;
  /** Resolved theme; read from `host` / document when omitted. */
  theme?: MathBoard3DTheme;
  /** Element used to resolve CSS theme vars when `theme` is omitted. */
  host?: HTMLElement | null;
}

const SVG_FONT_FAMILY = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', 'Microsoft YaHei', 'PingFang SC', sans-serif";

function exportSize(options: MathBoard3DExportOptions): { width: number; height: number; theme: MathBoard3DTheme } {
  const width = Math.max(80, Math.round(Number.isFinite(options.width) ? (options.width as number) : 960));
  const height = Math.max(80, Math.round(Number.isFinite(options.height) ? (options.height as number) : 640));
  const theme = options.theme ?? readMathBoard3DTheme(options.host ?? null);
  return { width, height, theme };
}

function fmt(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return String(Math.round(value * 100) / 100);
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function pointsAttr(points: MathBoard3DPoint2[]): string {
  return points.map(([x, y]) => `${fmt(x)},${fmt(y)}`).join(' ');
}

function strokeAttrs(p: { stroke?: string; strokeOpacity?: number; strokeWidth?: number }): string {
  if (!p.stroke) return '';
  let out = ` stroke="${escapeXml(p.stroke)}"`;
  if (p.strokeOpacity !== undefined) out += ` stroke-opacity="${fmt(p.strokeOpacity)}"`;
  if (p.strokeWidth !== undefined) out += ` stroke-width="${fmt(p.strokeWidth)}"`;
  return out;
}

/** Serialize one primitive to an SVG element string. */
export function serializeMathBoard3DPrimitive(p: MathBoard3DPrimitive): string {
  const objectAttr = p.objectId ? ` data-mb3d-object="${escapeXml(p.objectId)}"` : '';
  switch (p.type) {
    case 'polygon': {
      let attrs = ` points="${pointsAttr(p.points)}"`;
      attrs += ` fill="${escapeXml(p.fill ?? 'none')}"`;
      if (p.fill && p.fill !== 'none' && p.fillOpacity !== undefined) attrs += ` fill-opacity="${fmt(p.fillOpacity)}"`;
      attrs += strokeAttrs(p);
      if (p.stroke && p.strokeWidth !== undefined) attrs += ' stroke-linejoin="round"';
      if (p.dash) attrs += ` stroke-dasharray="${p.dash}"`;
      return `<polygon${objectAttr}${attrs}/>`;
    }
    case 'polyline': {
      let attrs = ` points="${pointsAttr(p.points)}" fill="none"`;
      attrs += strokeAttrs(p);
      attrs += ' stroke-linecap="round" stroke-linejoin="round"';
      if (p.dash) attrs += ` stroke-dasharray="${p.dash}"`;
      return `<polyline${objectAttr}${attrs}/>`;
    }
    case 'circle': {
      let attrs = ` cx="${fmt(p.cx)}" cy="${fmt(p.cy)}" r="${fmt(p.r)}"`;
      attrs += ` fill="${escapeXml(p.fill ?? 'none')}"`;
      if (p.fill && p.fill !== 'none' && p.fillOpacity !== undefined) attrs += ` fill-opacity="${fmt(p.fillOpacity)}"`;
      attrs += strokeAttrs(p);
      return `<circle${objectAttr}${attrs}/>`;
    }
    case 'text': {
      let attrs = ` x="${fmt(p.x)}" y="${fmt(p.y)}" fill="${escapeXml(p.fill)}"`;
      attrs += ` font-size="${fmt(p.fontSize)}"`;
      if (p.fontWeight !== undefined) attrs += ` font-weight="${p.fontWeight}"`;
      if (p.italic) attrs += ' font-style="italic"';
      attrs += ` text-anchor="${p.anchor ?? 'start'}" dominant-baseline="middle"`;
      if (p.opacity !== undefined) attrs += ` opacity="${fmt(p.opacity)}"`;
      if (p.halo) {
        attrs += ` paint-order="stroke" stroke="${escapeXml(p.halo)}" stroke-width="${fmt(p.haloWidth ?? 3)}"`;
        attrs += ' stroke-linejoin="round" stroke-opacity="0.92"';
      }
      return `<text${objectAttr}${attrs}>${escapeXml(p.text)}</text>`;
    }
    default:
      return '';
  }
}

/** Build a complete, standalone SVG document string for a 3D scene. */
export function buildMathBoard3DSvgString(scene: MathBoard3DScene, options: MathBoard3DExportOptions = {}): string {
  const { width, height, theme } = exportSize(options);
  const render = buildMathBoard3DRender(scene, { width, height, theme, selectedId: null, showSelection: false });
  const body = render.primitives.map(serializeMathBoard3DPrimitive).join('');
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"`,
    ` font-family="${SVG_FONT_FAMILY}" data-mathboard3d-export="1">`,
    `<title>数学画板 3D</title>`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="${escapeXml(theme.background)}" data-mb3d-background="1"/>`,
    `<g>${body}</g>`,
    '</svg>',
  ].join('');
}

/** Rasterize the standalone SVG via Image -> Canvas and resolve a PNG data URL. */
export async function renderMathBoard3DPng(scene: MathBoard3DScene, options: MathBoard3DExportOptions = {}): Promise<string> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    throw new Error('当前环境不支持 PNG 导出');
  }
  const { width, height, theme } = exportSize(options);
  const scale = Math.max(1, Math.min(4, Number.isFinite(options.scale) ? (options.scale as number) : 2));
  const svg = buildMathBoard3DSvgString(scene, { ...options, width, height, theme });
  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  return new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.width = width;
    img.height = height;
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法创建 2D 画布');
        ctx.fillStyle = theme.background;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const png = canvas.toDataURL('image/png');
        if (!png.startsWith('data:image/png')) throw new Error('PNG 编码失败');
        resolve(png);
      } catch (err) {
        reject(err instanceof Error ? err : new Error('PNG 导出失败'));
      }
    };
    img.onerror = () => reject(new Error('SVG 渲染失败，无法导出 PNG'));
    img.src = dataUrl;
  });
}

export function triggerMathBoard3DDownload(href: string, filename: string): void {
  if (typeof document === 'undefined') throw new Error('当前环境不支持下载');
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Standard browser download of the standalone SVG (Blob URL). */
export function downloadMathBoard3DSvg(scene: MathBoard3DScene, options: MathBoard3DExportOptions = {}, filename = 'mathboard-3d.svg'): void {
  const svg = buildMathBoard3DSvgString(scene, options);
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  triggerMathBoard3DDownload(url, filename);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** Standard browser download of the PNG (data URL from an anchor). */
export async function downloadMathBoard3DPng(scene: MathBoard3DScene, options: MathBoard3DExportOptions = {}, filename = 'mathboard-3d.png'): Promise<void> {
  const dataUrl = await renderMathBoard3DPng(scene, options);
  triggerMathBoard3DDownload(dataUrl, filename);
}
