import { useEffect, useRef, useState, type ComponentType, type FC, type ReactNode } from 'react';
import { Box, Circle, CircleDot, Cone, Cylinder, Minus, Move3d, Sigma, SlidersHorizontal, Triangle } from 'lucide-react';
import type { MathBoardColor } from '@/types/mathboard';
import type { MathBoard3DPoint } from '@/types/mathboard3d';
import { displayMathBoard3DValue } from '@/utils/mathboard3d/expr';
import type { MathBoard3DObjectKind } from '@/utils/mathboard3d/scene';

export type IconComponent = ComponentType<{ className?: string }>;

/**
 * Swatch colors come from resolved theme colors exposed as CSS variables on
 * the workspace root (the M3 theme has no secondary/error tokens, so the same
 * resolved palette the SVG renderer uses is shared with the DOM swatches).
 */
export function colorVar(key: MathBoardColor): string {
  return `var(--mb3d-color-${key})`;
}

export const KIND_ICONS: Record<MathBoard3DObjectKind, IconComponent> = {
  point3d: CircleDot,
  segment3d: Minus,
  vector3d: Move3d,
  slider3d: SlidersHorizontal,
  polygon3d: Triangle,
  box3d: Box,
  sphere3d: Circle,
  cylinder3d: Cylinder,
  cone3d: Cone,
  surface3d: Sigma,
};

export const SOLID_TOOLS: { kind: MathBoard3DObjectKind; label: string; icon: IconComponent; hint: string }[] = [
  { kind: 'point3d', label: '点', icon: CircleDot, hint: '添加一个自由点（默认在坐标轴上，可编辑 x / y / z）' },
  { kind: 'segment3d', label: '线段', icon: Minus, hint: '连接两个点的线段' },
  { kind: 'vector3d', label: '向量', icon: Move3d, hint: '从原点出发的三维向量（x/y/z 分量支持数学表达式与参数）' },
  { kind: 'slider3d', label: '滑动条', icon: SlidersHorizontal, hint: '添加可在 3D 表达式里引用的数值参数滑动条' },
  { kind: 'polygon3d', label: '多边形', icon: Triangle, hint: '由至少 3 个顶点围成的空间多边形' },
  { kind: 'box3d', label: '长方体', icon: Box, hint: '默认中心在原点、长宽高均为 2 的长方体' },
  { kind: 'sphere3d', label: '球', icon: Circle, hint: '以一个新点（默认原点）为球心、半径 1 的球' },
  { kind: 'cylinder3d', label: '圆柱', icon: Cylinder, hint: '底面圆心在原点、半径 1、高 2 的圆柱' },
  { kind: 'cone3d', label: '圆锥', icon: Cone, hint: '底面圆心在原点、半径 1、高 2 的圆锥' },
];

export const SURFACE_TOOL: { kind: MathBoard3DObjectKind; label: string; icon: IconComponent; hint: string } = {
  kind: 'surface3d', label: '曲面', icon: Sigma, hint: '添加 z = f(x, y) 函数曲面（默认 z = x^2 - y^2）',
};

// ---------------------------------------------------------------------------
// Small presentational helpers
// ---------------------------------------------------------------------------

export const FieldLabel: FC<{ children: ReactNode }> = ({ children }) => (
  <span className="mb-1 block text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">{children}</span>
);

export const DraftField: FC<{
  value: string;
  onCommit: (value: string) => string | null | void;
  placeholder?: string;
  ariaLabel?: string;
  testId?: string;
  mono?: boolean;
}> = ({ value, onCommit, placeholder, ariaLabel, testId, mono = false }) => {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const focusedRef = useRef(false);
  const skipCommitRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(value);
      setError(null);
    }
  }, [value]);

  const finish = () => {
    const next = draft.trim();
    if (next === value.trim()) {
      setDraft(value);
      setError(null);
      return;
    }
    const result = onCommit(next);
    if (typeof result === 'string' && result) {
      setError(result);
      return;
    }
    setError(null);
  };

  return (
    <span className="block">
      <input
        type="text"
        value={draft}
        placeholder={placeholder}
        aria-label={ariaLabel}
        data-testid={testId}
        spellCheck={false}
        autoComplete="off"
        onFocus={() => { focusedRef.current = true; }}
        onChange={(e) => { setDraft(e.target.value); if (error) setError(null); }}
        onBlur={() => {
          focusedRef.current = false;
          if (skipCommitRef.current) {
            // Escape already reset the draft: swallow the blur that follows
            // `blur()` so the rejected/edited text is never committed.
            skipCommitRef.current = false;
            setDraft(value);
            setError(null);
            return;
          }
          finish();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            finish();
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            skipCommitRef.current = true;
            setDraft(value);
            setError(null);
            (e.target as HTMLInputElement).blur();
            skipCommitRef.current = false;
          }
        }}
        className={`w-full min-w-0 rounded-lg border bg-[var(--md-sys-color-surface-container)] px-2 py-1.5 text-jj-11 text-[var(--md-sys-color-on-surface)] outline-none transition-colors focus:border-[var(--md-sys-color-primary)] ${
          error ? 'border-[var(--mb3d-color-error)]' : 'border-[var(--md-sys-color-outline-variant)]'
        } ${mono ? 'font-mono' : ''}`}
      />
      {error && <span className="mt-0.5 block text-jj-10 text-[var(--mb3d-color-error)]" role="alert">{error}</span>}
    </span>
  );
};

export const ToggleChip: FC<{
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  testId?: string;
  title?: string;
  label?: string;
}> = ({ active, onClick, children, testId, title, label }) => (
  <button
    type="button"
    title={title}
    aria-label={label}
    aria-pressed={active}
    data-testid={testId}
    onClick={onClick}
    className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-1 text-jj-11 font-medium transition-colors ${
      active
        ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
        : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]'
    }`}
  >
    {children}
  </button>
);

export const MiniToggle: FC<{ active: boolean; onClick: () => void; children: ReactNode; testId?: string }> = ({ active, onClick, children, testId }) => (
  <ToggleChip active={active} onClick={onClick} testId={testId}>{children}</ToggleChip>
);

// ---------------------------------------------------------------------------
// Algebra panel pieces
// ---------------------------------------------------------------------------

interface PointSelectProps {
  label: string;
  value: string;
  points: MathBoard3DPoint[];
  onChange: (pointId: string) => void;
  testId: string;
}

export const PointSelect: FC<PointSelectProps> = ({ label, value, points, onChange, testId }) => {
  const valid = points.some((p) => p.id === value) ? value : '';
  return (
    <label className="block">
      <FieldLabel>{label}</FieldLabel>
      <select
        value={valid}
        data-testid={testId}
        onChange={(e) => { if (e.target.value) onChange(e.target.value); }}
        className="w-full min-w-0 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-2 py-1.5 text-jj-11 text-[var(--md-sys-color-on-surface)] outline-none focus:border-[var(--md-sys-color-primary)]"
      >
        {!valid && <option value="">{points.length === 0 ? '暂无点，请先添加点' : '请选择点…'}</option>}
        {points.map((p) => {
          const name = p.label?.trim() || p.id;
          return (
            <option key={p.id} value={p.id}>
              {`${name} (${displayMathBoard3DValue(p.x)}, ${displayMathBoard3DValue(p.y)}, ${displayMathBoard3DValue(p.z)})`}
            </option>
          );
        })}
      </select>
    </label>
  );
};
