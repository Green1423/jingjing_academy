import type { ComponentType, FC } from 'react';
import { Box, Circle, CircleDot, Cone, Cylinder, Minus, Move3d, Sigma, SlidersHorizontal, Triangle } from 'lucide-react';
import type { MathBoardColor } from '@/types/mathboard';
import type { MathBoard3DPoint } from '@/types/mathboard3d';
import { displayMathBoard3DValue } from '@/utils/mathboard3d/expr';
import type { MathBoard3DObjectKind } from '@/utils/mathboard3d/scene';
import { FieldLabel } from '@/components/mathboard/MathBoardFieldControls';

// Field primitives live in the shared math-board controls module; re-export
// them from here so existing 3D imports stay concise.
export {
  DraftField,
  FieldLabel,
  MiniToggle,
  ToggleChip,
  type DraftCommitResult,
} from '@/components/mathboard/MathBoardFieldControls';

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
