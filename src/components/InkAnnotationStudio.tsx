import React, { useMemo, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import {
  Eraser,
  Highlighter,
  Image as ImageIcon,
  MousePointer2,
  PenTool,
  Ruler,
  Shapes,
  SlidersHorizontal,
  Trash2,
  Type,
} from 'lucide-react';
import type { InkStroke, PaperPattern, PaperTheme } from '@/types/models';
import {
  detectRulerSnap,
  projectPointOntoRulerEdge,
  type RulerEdgeSide,
  type RulerState,
} from '@/components/CanvasRulerOverlay';

export type InkActiveTool = 'pointer' | 'ballpoint' | 'highlighter' | 'eraser' | 'shape';
export type EraserMode = 'stroke' | 'precision';
export type InkShapeKind =
  | 'line'
  | 'arrow'
  | 'double-arrow'
  | 'right-triangle'
  | 'triangle'
  | 'ellipse'
  | 'rect'
  | 'parallelogram'
  | 'pentagon'
  | 'star';

export interface InkToolConfig {
  activeTool: InkActiveTool;
  rulerEnabled?: boolean;
  ballpoint: { widthMm: number; opacity: number; color: string };
  highlighter: { widthMm: number; opacity: number; color: string; straightLine: boolean };
  shape: { kind: InkShapeKind; widthMm: number; opacity: number; color: string };
  eraser: { mode: EraserMode; radiusPx: number };
}

export const DEFAULT_INK_TOOL_CONFIG: InkToolConfig = {
  activeTool: 'pointer',
  rulerEnabled: false,
  ballpoint: { widthMm: 0.6, opacity: 1.0, color: '#8ab4f8' },
  highlighter: { widthMm: 6, opacity: 0.4, color: '#facc15', straightLine: false },
  shape: { kind: 'arrow', widthMm: 0.8, opacity: 1.0, color: '#f2b84b' },
  eraser: { mode: 'stroke', radiusPx: 18 },
};

const BALLPOINT_WIDTHS = [0.3, 0.5, 0.7, 1.0, 1.4, 2.0, 2.8];
const HIGHLIGHT_WIDTHS = [3, 4.5, 6, 8, 10, 12];
const SHAPE_WIDTHS = [0.4, 0.6, 0.8, 1.2, 1.8, 2.5];

const SHAPE_LIST: { id: InkShapeKind; label: string; icon: React.ReactNode }[] = [
  {
    id: 'line',
    label: '直线',
    icon: <svg viewBox="0 0 24 24" className="w-4 h-4"><line x1="4" y1="20" x2="20" y2="4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>,
  },
  {
    id: 'arrow',
    label: '单箭头',
    icon: <svg viewBox="0 0 24 24" className="w-4 h-4"><line x1="4" y1="20" x2="19" y2="5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /><polyline points="11,5 19,5 19,13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  },
  {
    id: 'double-arrow',
    label: '双箭头',
    icon: <svg viewBox="0 0 24 24" className="w-4 h-4"><line x1="5" y1="19" x2="19" y2="5" stroke="currentColor" strokeWidth="2" /><polyline points="12,5 19,5 19,12" fill="none" stroke="currentColor" strokeWidth="2" /><polyline points="12,19 5,19 5,12" fill="none" stroke="currentColor" strokeWidth="2" /></svg>,
  },
  {
    id: 'right-triangle',
    label: '直角三角形',
    icon: <svg viewBox="0 0 24 24" className="w-4 h-4"><polygon points="5,4 5,20 20,20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>,
  },
  {
    id: 'triangle',
    label: '三角形',
    icon: <svg viewBox="0 0 24 24" className="w-4 h-4"><polygon points="12,4 20,19 4,19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>,
  },
  {
    id: 'ellipse',
    label: '椭圆',
    icon: <svg viewBox="0 0 24 24" className="w-4 h-4"><ellipse cx="12" cy="12" rx="8.5" ry="5.5" fill="none" stroke="currentColor" strokeWidth="2" /></svg>,
  },
  {
    id: 'rect',
    label: '矩形',
    icon: <svg viewBox="0 0 24 24" className="w-4 h-4"><rect x="4" y="6" width="16" height="12" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2" /></svg>,
  },
  {
    id: 'parallelogram',
    label: '平行四边形',
    icon: <svg viewBox="0 0 24 24" className="w-4 h-4"><polygon points="8,6 20,6 16,18 4,18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>,
  },
  {
    id: 'pentagon',
    label: '五边形',
    icon: <svg viewBox="0 0 24 24" className="w-4 h-4"><polygon points="12,3 20,9.5 17,19 7,19 4,9.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>,
  },
  {
    id: 'star',
    label: '五角星',
    icon: <svg viewBox="0 0 24 24" className="w-4 h-4"><polygon points="12,3 14.8,9 21,9.7 16.3,14 17.6,20.5 12,17.2 6.4,20.5 7.7,14 3,9.7 9.2,9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></svg>,
  },
];

function buildSmoothPath(points: [number, number, number][]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0][0]} ${points[0][1]} L ${points[0][0] + 0.1} ${points[0][1] + 0.1}`;
  let d = `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const mx = ((points[i][0] + points[i + 1][0]) / 2).toFixed(1);
    const my = ((points[i][1] + points[i + 1][1]) / 2).toFixed(1);
    d += ` Q ${points[i][0].toFixed(1)} ${points[i][1].toFixed(1)} ${mx} ${my}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last[0].toFixed(1)} ${last[1].toFixed(1)}`;
  return d;
}

function renderShapeElement(stroke: InkStroke): React.ReactNode {
  if (stroke.points.length < 2) return null;
  const [x1, y1] = stroke.points[0];
  const [x2, y2] = stroke.points[stroke.points.length - 1];
  const minX = Math.min(x1, x2);
  const minY = Math.min(y1, y2);
  const w = Math.max(2, Math.abs(x2 - x1));
  const h = Math.max(2, Math.abs(y2 - y1));
  const sw = Math.max(1.5, stroke.widthMm * 2.8);
  const common = {
    fill: 'none',
    stroke: stroke.color,
    strokeWidth: sw,
    strokeOpacity: stroke.opacity,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };

  const arrowHead = (fromX: number, fromY: number, toX: number, toY: number) => {
    const angle = Math.atan2(toY - fromY, toX - fromX);
    const len = Math.max(10, sw * 4.2);
    const p1x = toX - len * Math.cos(angle - Math.PI / 6);
    const p1y = toY - len * Math.sin(angle - Math.PI / 6);
    const p2x = toX - len * Math.cos(angle + Math.PI / 6);
    const p2y = toY - len * Math.sin(angle + Math.PI / 6);
    return `${p1x.toFixed(1)},${p1y.toFixed(1)} ${toX.toFixed(1)},${toY.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}`;
  };

  switch (stroke.shape) {
    case 'line':
      return <line x1={x1} y1={y1} x2={x2} y2={y2} {...common} />;
    case 'arrow':
      return (
        <g>
          <line x1={x1} y1={y1} x2={x2} y2={y2} {...common} />
          <polyline points={arrowHead(x1, y1, x2, y2)} {...common} />
        </g>
      );
    case 'double-arrow':
      return (
        <g>
          <line x1={x1} y1={y1} x2={x2} y2={y2} {...common} />
          <polyline points={arrowHead(x1, y1, x2, y2)} {...common} />
          <polyline points={arrowHead(x2, y2, x1, y1)} {...common} />
        </g>
      );
    case 'rect':
      return <rect x={minX} y={minY} width={w} height={h} rx={4} {...common} />;
    case 'ellipse':
      return <ellipse cx={minX + w / 2} cy={minY + h / 2} rx={w / 2} ry={h / 2} {...common} />;
    case 'triangle':
      return (
        <polygon
          points={`${minX + w / 2},${minY} ${minX + w},${minY + h} ${minX},${minY + h}`}
          {...common}
        />
      );
    case 'right-triangle':
      return (
        <polygon
          points={`${minX},${minY} ${minX},${minY + h} ${minX + w},${minY + h}`}
          {...common}
        />
      );
    case 'parallelogram': {
      const skew = w * 0.22;
      return (
        <polygon
          points={`${minX + skew},${minY} ${minX + w},${minY} ${minX + w - skew},${minY + h} ${minX},${minY + h}`}
          {...common}
        />
      );
    }
    case 'pentagon': {
      const cx = minX + w / 2;
      const cy = minY + h / 2;
      const rx = w / 2;
      const ry = h / 2;
      const pts = Array.from({ length: 5 }, (_, i) => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
        return `${(cx + rx * Math.cos(a)).toFixed(1)},${(cy + ry * Math.sin(a)).toFixed(1)}`;
      }).join(' ');
      return <polygon points={pts} {...common} />;
    }
    case 'star': {
      const cx = minX + w / 2;
      const cy = minY + h / 2;
      const rx = w / 2;
      const ry = h / 2;
      const pts = Array.from({ length: 10 }, (_, i) => {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rMul = i % 2 === 0 ? 1 : 0.42;
        return `${(cx + rx * rMul * Math.cos(a)).toFixed(1)},${(cy + ry * rMul * Math.sin(a)).toFixed(1)}`;
      }).join(' ');
      return <polygon points={pts} {...common} />;
    }
    default:
      return <line x1={x1} y1={y1} x2={x2} y2={y2} {...common} />;
  }
}

function pointNearStroke(x: number, y: number, stroke: InkStroke, radius: number): boolean {
  const r2 = radius * radius;
  for (const [px, py] of stroke.points) {
    const dx = px - x;
    const dy = py - y;
    if (dx * dx + dy * dy <= r2) return true;
  }
  if (stroke.tool === 'shape' && stroke.points.length >= 2) {
    const [x1, y1] = stroke.points[0];
    const [x2, y2] = stroke.points[stroke.points.length - 1];
    const minX = Math.min(x1, x2) - radius;
    const maxX = Math.max(x1, x2) + radius;
    const minY = Math.min(y1, y2) - radius;
    const maxY = Math.max(y1, y2) + radius;
    if (x >= minX && x <= maxX && y >= minY && y <= maxY) return true;
  }
  return false;
}

interface InkToolbarProps {
  config: InkToolConfig;
  onChange: (next: InkToolConfig) => void;
  onClearAll: () => void;
  strokeCount: number;
  onAddText?: () => void;
  onAddImage?: () => void;
  paperTheme?: PaperTheme;
  paperPattern?: PaperPattern;
  onPaperChange?: (theme: PaperTheme, pattern: PaperPattern) => void;
}

/**
 * Reference-matched Handwriting & Annotation Toolbar:
 * Ballpoint Pen (curve preview + stepped width + opacity + colors),
 * Highlighter (bar preview + width + opacity + straight-line toggle),
 * Eraser (Stroke / Precision / Clear All),
 * Shapes (10 exact shapes + width + opacity + colors),
 * Optional Page Background Picker (Light/Dark + Blank/Lined/Grid/Dot).
 */
export const InkAnnotationToolbar: React.FC<InkToolbarProps> = ({
  config,
  onChange,
  onClearAll,
  strokeCount,
  onAddText,
  onAddImage,
  paperTheme,
  paperPattern,
  onPaperChange,
}) => {
  const setTool = (activeTool: InkActiveTool) => onChange({ ...config, activeTool });

  const renderSteppedSlider = (
    values: number[],
    current: number,
    unit: string,
    onPick: (v: number) => void,
  ) => (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[var(--md-sys-color-on-surface-variant)]">粗细</span>
        <span className="font-mono font-medium">{current} {unit}</span>
      </div>
      <div className="flex items-center justify-between gap-1 px-2 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container)]">
        {values.map((v) => {
          const active = v <= current;
          const isCur = Math.abs(v - current) < 0.01;
          return (
            <button
              key={v}
              type="button"
              onClick={() => onPick(v)}
              className={`w-4 h-4 rounded-full flex items-center justify-center transition-transform ${
                isCur ? 'scale-125 bg-amber-400 ring-2 ring-white' : active ? 'bg-amber-400/75' : 'bg-white/20'
              }`}
              title={`${v} ${unit}`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-white/90" />
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container-low)]/95 backdrop-blur-md border border-[var(--md-sys-color-outline-variant)] shadow-lg text-xs">
      {/* Pointer / Select Mode */}
      <button
        type="button"
        onClick={() => setTool('pointer')}
        className={`p-1.5 rounded-full transition-colors ${
          config.activeTool === 'pointer'
            ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
            : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
        }`}
        title="浏览 / 拖拽卡片模式"
      >
        <MousePointer2 className="w-3.5 h-3.5" />
      </button>

      {/* 1. Ballpoint Pen (圆珠笔) */}
      <Popover.Root>
        <Popover.Trigger asChild>
          <button
            type="button"
            onClick={() => setTool('ballpoint')}
            className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-full transition-colors ${
              config.activeTool === 'ballpoint'
                ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium'
                : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
            }`}
            title="圆珠笔（点击调粗细/透明度/颜色）"
          >
            <PenTool className="w-3.5 h-3.5" />
            <span
              style={{ backgroundColor: config.ballpoint.color }}
              className="w-2 h-2 rounded-full border border-white/40"
            />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            side="bottom"
            align="start"
            sideOffset={8}
            className="z-50 w-60 p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl space-y-3 text-xs"
          >
            <div className="text-center font-semibold">圆珠笔</div>
            <div className="h-12 rounded-xl bg-[var(--md-sys-color-surface-container)] flex items-center justify-center">
              <svg viewBox="0 0 180 40" className="w-40 h-9">
                <path
                  d="M 12 22 Q 55 34, 95 20 T 168 20"
                  fill="none"
                  stroke={config.ballpoint.color}
                  strokeWidth={Math.max(1.5, config.ballpoint.widthMm * 2.8)}
                  strokeOpacity={config.ballpoint.opacity}
                  strokeLinecap="round"
                />
              </svg>
            </div>
            {renderSteppedSlider(BALLPOINT_WIDTHS, config.ballpoint.widthMm, 'mm', (widthMm) =>
              onChange({
                ...config,
                activeTool: 'ballpoint',
                ballpoint: { ...config.ballpoint, widthMm },
              }),
            )}
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-[var(--md-sys-color-on-surface-variant)]">不透明度</span>
                <span className="font-mono">{Math.round(config.ballpoint.opacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={20}
                max={100}
                value={Math.round(config.ballpoint.opacity * 100)}
                onChange={(e) =>
                  onChange({
                    ...config,
                    activeTool: 'ballpoint',
                    ballpoint: { ...config.ballpoint, opacity: Number(e.target.value) / 100 },
                  })
                }
                className="w-full accent-amber-400"
              />
            </div>
            <div className="space-y-1">
              <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">颜色</div>
              <div className="flex items-center gap-2">
                {['#1c1b1f', '#e7e5e7', '#ef4444', '#3b82f6', '#8ab4f8', '#22c55e'].map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() =>
                      onChange({
                        ...config,
                        activeTool: 'ballpoint',
                        ballpoint: { ...config.ballpoint, color: hex },
                      })
                    }
                    style={{ backgroundColor: hex }}
                    className={`w-6 h-6 rounded-full border border-white/25 ${
                      config.ballpoint.color === hex ? 'ring-2 ring-amber-400 scale-110' : ''
                    }`}
                  />
                ))}
                <input
                  type="color"
                  value={config.ballpoint.color}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      activeTool: 'ballpoint',
                      ballpoint: { ...config.ballpoint, color: e.target.value },
                    })
                  }
                  className="w-6 h-6 rounded-full overflow-hidden border-0 bg-transparent cursor-pointer"
                  title="自定义颜色"
                />
              </div>
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      {/* 2. Highlighter (荧光笔 + 直线绘制) */}
      <Popover.Root>
        <Popover.Trigger asChild>
          <button
            type="button"
            onClick={() => setTool('highlighter')}
            className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-full transition-colors ${
              config.activeTool === 'highlighter'
                ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] font-medium'
                : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
            }`}
            title="荧光笔（支持直线绘制）"
          >
            <Highlighter className="w-3.5 h-3.5" />
            <span
              style={{ backgroundColor: config.highlighter.color }}
              className="w-2 h-2 rounded-full border border-white/40"
            />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            side="bottom"
            align="start"
            sideOffset={8}
            className="z-50 w-60 p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl space-y-3 text-xs"
          >
            <div className="text-center font-semibold">荧光笔</div>
            <div className="h-11 rounded-xl bg-[var(--md-sys-color-surface-container)] flex items-center justify-center px-4">
              <div
                style={{
                  backgroundColor: config.highlighter.color,
                  opacity: config.highlighter.opacity,
                  height: `${Math.min(28, config.highlighter.widthMm * 2.4)}px`,
                }}
                className="w-full rounded-sm"
              />
            </div>
            {renderSteppedSlider(HIGHLIGHT_WIDTHS, config.highlighter.widthMm, 'mm', (widthMm) =>
              onChange({
                ...config,
                activeTool: 'highlighter',
                highlighter: { ...config.highlighter, widthMm },
              }),
            )}
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-[var(--md-sys-color-on-surface-variant)]">不透明度</span>
                <span className="font-mono">{Math.round(config.highlighter.opacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={15}
                max={75}
                value={Math.round(config.highlighter.opacity * 100)}
                onChange={(e) =>
                  onChange({
                    ...config,
                    activeTool: 'highlighter',
                    highlighter: { ...config.highlighter, opacity: Number(e.target.value) / 100 },
                  })
                }
                className="w-full accent-amber-400"
              />
            </div>
            <div className="flex items-center gap-2">
              {['#facc15', '#f9a8d4', '#86efac', '#7dd3fc', '#fb923c'].map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() =>
                    onChange({
                      ...config,
                      activeTool: 'highlighter',
                      highlighter: { ...config.highlighter, color: hex },
                    })
                  }
                  style={{ backgroundColor: hex }}
                  className={`w-6 h-6 rounded-full border border-white/25 ${
                    config.highlighter.color === hex ? 'ring-2 ring-amber-400 scale-110' : ''
                  }`}
                />
              ))}
              <input
                type="color"
                value={config.highlighter.color}
                onChange={(e) =>
                  onChange({
                    ...config,
                    activeTool: 'highlighter',
                    highlighter: { ...config.highlighter, color: e.target.value },
                  })
                }
                className="w-6 h-6 rounded-full border-0 bg-transparent cursor-pointer"
              />
            </div>
            <label className="flex items-center justify-between pt-1.5 border-t border-[var(--md-sys-color-outline-variant)] cursor-pointer">
              <span>直线绘制</span>
              <input
                type="checkbox"
                checked={config.highlighter.straightLine}
                onChange={(e) =>
                  onChange({
                    ...config,
                    activeTool: 'highlighter',
                    highlighter: { ...config.highlighter, straightLine: e.target.checked },
                  })
                }
                className="accent-amber-400 w-4 h-4"
              />
            </label>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      {/* 3. Shapes (10 Reference Shapes) */}
      <Popover.Root>
        <Popover.Trigger asChild>
          <button
            type="button"
            onClick={() => setTool('shape')}
            className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-full transition-colors ${
              config.activeTool === 'shape'
                ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium'
                : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
            }`}
            title="形状绘制（10 种标准图形）"
          >
            <Shapes className="w-3.5 h-3.5" />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            side="bottom"
            align="start"
            sideOffset={8}
            className="z-50 w-64 p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl space-y-3 text-xs"
          >
            <div className="text-center font-semibold">形状</div>
            <div className="grid grid-cols-4 gap-1.5">
              {SHAPE_LIST.map((sh) => (
                <button
                  key={sh.id}
                  type="button"
                  onClick={() =>
                    onChange({
                      ...config,
                      activeTool: 'shape',
                      shape: { ...config.shape, kind: sh.id },
                    })
                  }
                  className={`p-2 rounded-xl flex items-center justify-center transition-colors ${
                    config.shape.kind === sh.id
                      ? 'bg-amber-400/25 text-amber-300 ring-1 ring-amber-400/60'
                      : 'bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)]'
                  }`}
                  title={sh.label}
                >
                  {sh.icon}
                </button>
              ))}
            </div>
            {renderSteppedSlider(SHAPE_WIDTHS, config.shape.widthMm, 'mm', (widthMm) =>
              onChange({
                ...config,
                activeTool: 'shape',
                shape: { ...config.shape, widthMm },
              }),
            )}
            <div className="flex items-center gap-2">
              {['#f2b84b', '#8ab4f8', '#6dd58c', '#f472b6', '#e7e5e7', '#1c1b1f'].map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() =>
                    onChange({
                      ...config,
                      activeTool: 'shape',
                      shape: { ...config.shape, color: hex },
                    })
                  }
                  style={{ backgroundColor: hex }}
                  className={`w-5 h-5 rounded-full border border-white/25 ${
                    config.shape.color === hex ? 'ring-2 ring-amber-400 scale-110' : ''
                  }`}
                />
              ))}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      {/* 4. Eraser (笔画擦除 / 精细擦除 / 全部擦除) */}
      <Popover.Root>
        <Popover.Trigger asChild>
          <button
            type="button"
            onClick={() => setTool('eraser')}
            className={`p-1.5 rounded-full transition-colors ${
              config.activeTool === 'eraser'
                ? 'bg-red-500/20 text-red-300'
                : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
            }`}
            title="橡皮擦（笔画擦除 / 精细擦除 / 全部擦除）"
          >
            <Eraser className="w-3.5 h-3.5" />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            side="bottom"
            align="start"
            sideOffset={8}
            className="z-50 w-60 p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl space-y-3 text-xs"
          >
            <div className="text-center font-semibold">橡皮擦</div>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...config,
                    activeTool: 'eraser',
                    eraser: { ...config.eraser, mode: 'stroke' },
                  })
                }
                className={`py-1.5 rounded-xl text-[11px] font-medium ${
                  config.eraser.mode === 'stroke'
                    ? 'bg-amber-400/25 text-amber-300 ring-1 ring-amber-400/60'
                    : 'bg-[var(--md-sys-color-surface-container)]'
                }`}
              >
                笔画擦除
              </button>
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...config,
                    activeTool: 'eraser',
                    eraser: { ...config.eraser, mode: 'precision' },
                  })
                }
                className={`py-1.5 rounded-xl text-[11px] font-medium ${
                  config.eraser.mode === 'precision'
                    ? 'bg-amber-400/25 text-amber-300 ring-1 ring-amber-400/60'
                    : 'bg-[var(--md-sys-color-surface-container)]'
                }`}
              >
                精细擦除
              </button>
              <button
                type="button"
                disabled={strokeCount === 0}
                onClick={onClearAll}
                className="py-1.5 rounded-xl text-[11px] font-medium bg-red-500/15 text-red-300 hover:bg-red-500/25 disabled:opacity-35 inline-flex items-center justify-center gap-0.5"
              >
                <Trash2 className="w-3 h-3" />
                <span>全擦</span>
              </button>
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      {/* 4.5 Interactive Straight-Edge Ruler Toggle (直尺) */}
      <button
        type="button"
        onClick={() => {
          const nextRuler = !config.rulerEnabled;
          onChange({
            ...config,
            rulerEnabled: nextRuler,
            activeTool: nextRuler && config.activeTool === 'pointer' ? 'ballpoint' : config.activeTool,
          });
        }}
        className={`p-1.5 rounded-full transition-colors ${
          config.rulerEnabled
            ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
            : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
        }`}
        title={config.rulerEnabled ? '隐藏直尺' : '显示直尺（可拖动旋转，贴近尺边自动画直线）'}
      >
        <Ruler className="w-3.5 h-3.5" />
      </button>

      {/* 4.6 Add Text & Add Image placed directly inside the Pen/Eraser bar */}
      {onAddText && (
        <button
          type="button"
          onClick={() => {
            if (config.activeTool !== 'pointer') {
              onChange({ ...config, activeTool: 'pointer' });
            }
            onAddText();
          }}
          className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors"
          title="添加文本（支持 Markdown 与 LaTeX）"
        >
          <Type className="w-3.5 h-3.5" />
        </button>
      )}
      {onAddImage && (
        <button
          type="button"
          onClick={() => {
            if (config.activeTool !== 'pointer') {
              onChange({ ...config, activeTool: 'pointer' });
            }
            onAddImage();
          }}
          className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-tertiary)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors"
          title="添加图片到画布（支持本地/相册或 Ctrl+V 粘贴）"
        >
          <ImageIcon className="w-3.5 h-3.5" />
        </button>
      )}

      {/* 5. Optional Page Background Picker matching reference screenshot */}
      {paperTheme && paperPattern && onPaperChange && (
        <Popover.Root>
          <Popover.Trigger asChild>
            <button
              type="button"
              className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
              title="设置页面背景（浅色/深色 · 空白/横线/网格/点阵）"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              side="bottom"
              align="start"
              sideOffset={8}
              className="z-50 w-72 p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl space-y-3 text-xs"
            >
              <div className="font-semibold">设置页面背景</div>
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2 pr-3 border-r border-[var(--md-sys-color-outline-variant)]">
                  {(
                    [
                      { id: 'light', label: '浅色', bg: '#faf9f6' },
                      { id: 'dark', label: '深色', bg: '#1e1f22' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onPaperChange(t.id, paperPattern)}
                      className="flex flex-col items-center gap-1"
                    >
                      <span
                        style={{ backgroundColor: t.bg }}
                        className={`w-7 h-7 rounded-full border ${
                          paperTheme === t.id ? 'ring-2 ring-amber-400 border-amber-400' : 'border-white/25'
                        }`}
                      />
                      <span className="text-[10.5px]">{t.label}</span>
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-4 gap-1.5 flex-1">
                  {(
                    [
                      { id: 'blank', label: '空白' },
                      { id: 'lined', label: '横线' },
                      { id: 'grid', label: '网格' },
                      { id: 'dot', label: '点阵' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onPaperChange(paperTheme, p.id)}
                      className={`py-1.5 rounded-xl border text-[10.5px] ${
                        paperPattern === p.id
                          ? 'border-amber-400 bg-amber-400/20 text-amber-300 font-medium'
                          : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
    </div>
  );
};

interface InkSvgOverlayProps {
  strokes: InkStroke[];
  config: InkToolConfig;
  ruler?: RulerState | null;
  pageIndex?: number;
  onChangeStrokes: (next: InkStroke[]) => void;
  className?: string;
}

export const InkSvgOverlay: React.FC<InkSvgOverlayProps> = ({
  strokes,
  config,
  ruler = null,
  pageIndex,
  onChangeStrokes,
  className = '',
}) => {
  const [draft, setDraft] = useState<InkStroke | null>(null);
  const erasingRef = useRef(false);
  const rulerLockSideRef = useRef<RulerEdgeSide | null>(null);

  const visibleStrokes = useMemo(
    () =>
      pageIndex === undefined
        ? strokes
        : strokes.filter((s) => (s.pageIndex ?? 0) === pageIndex),
    [strokes, pageIndex],
  );

  const active = config.activeTool !== 'pointer';

  const eraseAt = (x: number, y: number) => {
    const r = config.eraser.radiusPx;
    if (config.eraser.mode === 'stroke') {
      const filtered = strokes.filter((st) => {
        if (pageIndex !== undefined && (st.pageIndex ?? 0) !== pageIndex) return true;
        return !pointNearStroke(x, y, st, r);
      });
      if (filtered.length !== strokes.length) {
        onChangeStrokes(filtered);
      }
      return;
    }

    // Precision eraser: splits freehand strokes into sub-strokes excluding points inside radius
    let changed = false;
    const next: InkStroke[] = [];
    for (const st of strokes) {
      if (pageIndex !== undefined && (st.pageIndex ?? 0) !== pageIndex) {
        next.push(st);
        continue;
      }
      if (st.tool === 'shape') {
        if (pointNearStroke(x, y, st, r)) {
          changed = true;
        } else {
          next.push(st);
        }
        continue;
      }
      const r2 = r * r;
      let seg: [number, number, number][] = [];
      let hadCut = false;
      for (const pt of st.points) {
        const dx = pt[0] - x;
        const dy = pt[1] - y;
        if (dx * dx + dy * dy <= r2) {
          hadCut = true;
          changed = true;
          if (seg.length >= 2) {
            next.push({ ...st, id: `${st.id}-${next.length}`, points: seg });
          }
          seg = [];
        } else {
          seg.push(pt);
        }
      }
      if (!hadCut) {
        next.push(st);
      } else if (seg.length >= 2) {
        next.push({ ...st, id: `${st.id}-${next.length}`, points: seg });
      }
    }
    if (changed) onChangeStrokes(next);
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!active || e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    let x = e.clientX - rect.left;
    let y = e.clientY - rect.top;
    const p = e.pressure || 0.5;
    rulerLockSideRef.current = null;

    if (config.activeTool === 'eraser') {
      erasingRef.current = true;
      eraseAt(x, y);
      return;
    }

    // Snap pen/highlighter strokes starting near the interactive ruler edge
    if (
      ruler &&
      config.rulerEnabled &&
      (config.activeTool === 'ballpoint' || config.activeTool === 'highlighter')
    ) {
      const snapped = detectRulerSnap(x, y, ruler);
      if (snapped) {
        x = snapped.x;
        y = snapped.y;
        rulerLockSideRef.current = snapped.side;
      }
    }

    const id = `ink-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    if (config.activeTool === 'ballpoint') {
      setDraft({
        id,
        tool: 'ballpoint',
        color: config.ballpoint.color,
        widthMm: config.ballpoint.widthMm,
        opacity: config.ballpoint.opacity,
        points: rulerLockSideRef.current ? [[x, y, p], [x, y, p]] : [[x, y, p]],
        shape: rulerLockSideRef.current ? 'line' : null,
        pageIndex: pageIndex ?? null,
      });
    } else if (config.activeTool === 'highlighter') {
      setDraft({
        id,
        tool: 'highlighter',
        color: config.highlighter.color,
        widthMm: config.highlighter.widthMm,
        opacity: config.highlighter.opacity,
        points: rulerLockSideRef.current ? [[x, y, p], [x, y, p]] : [[x, y, p]],
        shape: config.highlighter.straightLine || rulerLockSideRef.current ? 'line' : null,
        pageIndex: pageIndex ?? null,
      });
    } else if (config.activeTool === 'shape') {
      setDraft({
        id,
        tool: 'shape',
        color: config.shape.color,
        widthMm: config.shape.widthMm,
        opacity: config.shape.opacity,
        points: [
          [x, y, p],
          [x, y, p],
        ],
        shape: config.shape.kind,
        pageIndex: pageIndex ?? null,
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!active) return;
    const rect = e.currentTarget.getBoundingClientRect();
    let x = e.clientX - rect.left;
    let y = e.clientY - rect.top;
    const p = e.pressure || 0.5;

    if (config.activeTool === 'eraser') {
      if (erasingRef.current) eraseAt(x, y);
      return;
    }
    if (!draft) return;

    if (ruler && rulerLockSideRef.current) {
      const proj = projectPointOntoRulerEdge(x, y, ruler, rulerLockSideRef.current);
      x = proj.x;
      y = proj.y;
      setDraft({ ...draft, points: [draft.points[0], [x, y, p]] });
      return;
    }

    if (draft.tool === 'shape' || draft.shape === 'line') {
      setDraft({ ...draft, points: [draft.points[0], [x, y, p]] });
    } else {
      const last = draft.points[draft.points.length - 1];
      if (!last || Math.hypot(x - last[0], y - last[1]) >= 2.2) {
        setDraft({ ...draft, points: [...draft.points, [x, y, p]] });
      }
    }
  };

  const handlePointerUp = () => {
    erasingRef.current = false;
    rulerLockSideRef.current = null;
    if (!draft) return;
    if (draft.points.length >= 2) {
      onChangeStrokes([...strokes, draft]);
    }
    setDraft(null);
  };

  const renderStroke = (st: InkStroke) => {
    if (st.tool === 'shape') {
      return <g key={st.id}>{renderShapeElement(st)}</g>;
    }
    if (st.shape === 'line' && st.points.length >= 2) {
      const [x1, y1] = st.points[0];
      const [x2, y2] = st.points[st.points.length - 1];
      const sw = st.tool === 'highlighter' ? st.widthMm * 2.4 : Math.max(1.4, st.widthMm * 2.8);
      return (
        <line
          key={st.id}
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={st.color}
          strokeWidth={sw}
          strokeOpacity={st.opacity}
          strokeLinecap={st.tool === 'highlighter' ? 'butt' : 'round'}
        />
      );
    }
    const sw = st.tool === 'highlighter' ? st.widthMm * 2.4 : Math.max(1.4, st.widthMm * 2.8);
    return (
      <path
        key={st.id}
        d={buildSmoothPath(st.points)}
        fill="none"
        stroke={st.color}
        strokeWidth={sw}
        strokeOpacity={st.opacity}
        strokeLinecap={st.tool === 'highlighter' ? 'butt' : 'round'}
        strokeLinejoin="round"
      />
    );
  };

  return (
    <svg
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={`absolute inset-0 w-full h-full touch-none ${
        active ? 'pointer-events-auto cursor-crosshair' : 'pointer-events-none'
      } ${className}`}
    >
      {visibleStrokes.map(renderStroke)}
      {draft && renderStroke(draft)}
    </svg>
  );
};
