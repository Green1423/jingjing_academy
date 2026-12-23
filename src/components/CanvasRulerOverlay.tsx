import React, { useRef } from 'react';
import { RotateCw, X } from 'lucide-react';
import { SHADOW_CLASSES } from '@/theme/palette';

export interface RulerState {
  cx: number;
  cy: number;
  angleDeg: number;
  length: number;
  height: number;
}

export const DEFAULT_RULER_STATE: RulerState = {
  cx: 460,
  cy: 340,
  angleDeg: 0,
  length: 520,
  height: 58,
};

const SNAP_ANGLES = [0, 30, 45, 60, 90, 120, 135, 150, 180, -30, -45, -60, -90, -120, -135, -150, -180];

function normalizeAngleDeg(deg: number): number {
  let a = ((deg + 180) % 360 + 360) % 360 - 180;
  for (const s of SNAP_ANGLES) {
    if (Math.abs(a - s) <= 2.5) {
      a = s;
      break;
    }
  }
  if (Object.is(a, -0) || a === -180) a = a === -180 ? 180 : 0;
  return Math.round(a * 10) / 10;
}

export type RulerEdgeSide = 'top' | 'bottom';

/**
 * Checks whether a canvas pointer point `(px, py)` lies within `maxDistPx` of the
 * ruler's top or bottom straight edge. If so, returns the snapped point + edge side.
 */
export function detectRulerSnap(
  px: number,
  py: number,
  ruler: RulerState,
  maxDistPx = 34,
): { x: number; y: number; side: RulerEdgeSide } | null {
  const rad = (ruler.angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = px - ruler.cx;
  const dy = py - ruler.cy;
  // Local coordinates along ruler length (lx) and perpendicular (ly)
  const lx = dx * cos + dy * sin;
  const ly = -dx * sin + dy * cos;

  const halfL = ruler.length / 2;
  const halfH = ruler.height / 2;
  if (Math.abs(lx) > halfL + 28) return null;

  const distTop = Math.abs(ly - -halfH);
  const distBottom = Math.abs(ly - halfH);
  if (distTop <= maxDistPx && distTop <= distBottom) {
    const snappedLy = -halfH - 1.5;
    return {
      x: ruler.cx + lx * cos - snappedLy * sin,
      y: ruler.cy + lx * sin + snappedLy * cos,
      side: 'top',
    };
  }
  if (distBottom <= maxDistPx) {
    const snappedLy = halfH + 1.5;
    return {
      x: ruler.cx + lx * cos - snappedLy * sin,
      y: ruler.cy + lx * sin + snappedLy * cos,
      side: 'bottom',
    };
  }
  return null;
}

/**
 * Projects any pointer position `(px, py)` strictly onto the locked ruler edge (`top` or `bottom`)
 * so dragging a pen/highlighter draws a razor-sharp straight line along the ruler.
 */
export function projectPointOntoRulerEdge(
  px: number,
  py: number,
  ruler: RulerState,
  side: RulerEdgeSide,
): { x: number; y: number } {
  const rad = (ruler.angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = px - ruler.cx;
  const dy = py - ruler.cy;
  const lx = dx * cos + dy * sin;
  const clampedLx = Math.max(-ruler.length / 2 - 40, Math.min(ruler.length / 2 + 40, lx));
  const edgeLy = side === 'top' ? -ruler.height / 2 - 1.5 : ruler.height / 2 + 1.5;
  return {
    x: ruler.cx + clampedLx * cos - edgeLy * sin,
    y: ruler.cy + clampedLx * sin + edgeLy * cos,
  };
}

interface CanvasRulerOverlayProps {
  ruler: RulerState;
  onChange: (next: RulerState) => void;
  onClose: () => void;
}

export const CanvasRulerOverlay: React.FC<CanvasRulerOverlayProps> = ({
  ruler,
  onChange,
  onClose,
}) => {
  const pointerRef = useRef<number | null>(null);
  const dragModeRef = useRef<'none' | 'move' | 'rotate'>('none');
  const startRef = useRef<{
    pointerX: number;
    pointerY: number;
    cx: number;
    cy: number;
    startAngle: number;
    pointerAngle: number;
  }>({ pointerX: 0, pointerY: 0, cx: 0, cy: 0, startAngle: 0, pointerAngle: 0 });

  const handleMoveDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (pointerRef.current !== null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerRef.current = e.pointerId;
    dragModeRef.current = 'move';
    startRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      cx: ruler.cx,
      cy: ruler.cy,
      startAngle: ruler.angleDeg,
      pointerAngle: 0,
    };
  };

  const handleRotateDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (pointerRef.current !== null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerRef.current = e.pointerId;
    dragModeRef.current = 'rotate';
    const parentRect = e.currentTarget.closest('[data-ruler-root]')?.parentElement?.getBoundingClientRect();
    const px = parentRect ? e.clientX - parentRect.left : e.clientX;
    const py = parentRect ? e.clientY - parentRect.top : e.clientY;
    startRef.current = {
      pointerX: px,
      pointerY: py,
      cx: ruler.cx,
      cy: ruler.cy,
      startAngle: ruler.angleDeg,
      pointerAngle: (Math.atan2(py - ruler.cy, px - ruler.cx) * 180) / Math.PI,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (pointerRef.current !== e.pointerId || dragModeRef.current === 'none') return;
    e.stopPropagation();
    if (dragModeRef.current === 'move') {
      const dx = e.clientX - startRef.current.pointerX;
      const dy = e.clientY - startRef.current.pointerY;
      onChange({
        ...ruler,
        cx: startRef.current.cx + dx,
        cy: startRef.current.cy + dy,
      });
    } else if (dragModeRef.current === 'rotate') {
      const parentRect = (e.currentTarget as HTMLElement)
        .closest('[data-ruler-root]')
        ?.parentElement?.getBoundingClientRect();
      const px = parentRect ? e.clientX - parentRect.left : e.clientX;
      const py = parentRect ? e.clientY - parentRect.top : e.clientY;
      const curAngle = (Math.atan2(py - ruler.cy, px - ruler.cx) * 180) / Math.PI;
      const delta = curAngle - startRef.current.pointerAngle;
      onChange({
        ...ruler,
        angleDeg: normalizeAngleDeg(startRef.current.startAngle + delta),
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (pointerRef.current !== e.pointerId) return;
    pointerRef.current = null;
    if (dragModeRef.current !== 'none') {
      e.stopPropagation();
      dragModeRef.current = 'none';
    }
  };

  // Generate crisp millimeter/centimeter ticks along the 520px ruler (10px = 2mm, 50px = 1cm)
  const tickCount = Math.floor(ruler.length / 10);
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => i);

  const cyclePresetAngle = (e: React.MouseEvent) => {
    e.stopPropagation();
    const presets = [0, 30, 45, 60, 90, -45];
    const curIdx = presets.findIndex((p) => Math.abs(p - ruler.angleDeg) < 2);
    const nextAngle = presets[(curIdx + 1) % presets.length];
    onChange({ ...ruler, angleDeg: nextAngle });
  };

  return (
    <div
      data-ruler-root
      style={{
        left: ruler.cx - ruler.length / 2,
        top: ruler.cy - ruler.height / 2,
        width: ruler.length,
        height: ruler.height,
        transform: `rotate(${ruler.angleDeg}deg)`,
        transformOrigin: 'center center',
      }}
      onPointerDown={handleMoveDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onLostPointerCapture={handlePointerUp}
      className={`no-print absolute z-25 select-none touch-none cursor-grab active:cursor-grabbing rounded-lg bg-jj-blue-mist/80 dark:bg-jj-midnight/78 text-[var(--md-sys-color-on-surface)] border-y-2 border-x border-[var(--md-sys-color-primary)]/75 ${SHADOW_CLASSES.ruler}`}
    >
      {/* Top & bottom ruler tick marks */}
      <svg
        width={ruler.length}
        height={ruler.height}
        className="absolute inset-0 pointer-events-none"
      >
        {ticks.map((i) => {
          const x = i * 10;
          const isCm = i % 5 === 0;
          const isHalfCm = i % 5 === 2;
          const len = isCm ? 13 : isHalfCm ? 8 : 5;
          return (
            <g key={i}>
              <line
                x1={x}
                y1={0}
                x2={x}
                y2={len}
                stroke="currentColor"
                strokeWidth={isCm ? 1.4 : 0.8}
                opacity={isCm ? 0.85 : 0.45}
              />
              <line
                x1={x}
                y1={ruler.height}
                x2={x}
                y2={ruler.height - len}
                stroke="currentColor"
                strokeWidth={isCm ? 1.4 : 0.8}
                opacity={isCm ? 0.85 : 0.45}
              />
              {isCm && i > 0 && i < tickCount && (
                <text
                  x={x}
                  y={23}
                  textAnchor="middle"
                  fontSize="9"
                  fill="currentColor"
                  opacity={0.7}
                  fontFamily="ui-monospace, monospace"
                >
                  {i / 5}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {/* Center controls: angle readout (click to cycle presets) + close */}
      <div className="absolute inset-0 flex items-center justify-center gap-1.5 pointer-events-none">
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={cyclePresetAngle}
          className="pointer-events-auto px-2.5 py-0.5 rounded-full text-jj-11 font-mono font-semibold bg-[var(--md-sys-color-surface-container-high)]/95 text-[var(--md-sys-color-primary)] border border-[var(--md-sys-color-outline-variant)] shadow-sm hover:opacity-90"
          title="点击切换常用角度（0°/30°/45°/60°/90°），贴近尺边划线自动吸附直尺"
        >
          {ruler.angleDeg.toFixed(0)}°
        </button>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          className="pointer-events-auto p-1 rounded-full bg-[var(--md-sys-color-surface-container-high)]/95 text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-error)] border border-[var(--md-sys-color-outline-variant)] shadow-sm"
          title="隐藏直尺"
        >
          <X className="w-3 h-3" />
        </button>
      </div>

      {/* Left & Right Rotation Handles */}
      <button
        type="button"
        onPointerDown={handleRotateDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border border-[var(--md-sys-color-primary)]/60 flex items-center justify-center shadow-md cursor-grab active:cursor-grabbing"
        title="按住拖动旋转直尺"
      >
        <RotateCw className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onPointerDown={handleRotateDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border border-[var(--md-sys-color-primary)]/60 flex items-center justify-center shadow-md cursor-grab active:cursor-grabbing"
        title="按住拖动旋转直尺"
      >
        <RotateCw className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
