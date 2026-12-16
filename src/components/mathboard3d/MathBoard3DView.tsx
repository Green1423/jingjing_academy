import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  AlertTriangle,
  Box,
  Boxes,
  Circle,
  CircleDot,
  Cone,
  Cylinder,
  Eraser,
  Eye,
  EyeOff,
  Grid3x3,
  Info,
  ListTree,
  Minus,
  Move3d,
  Plus,
  RotateCcw,
  Sigma,
  Sparkles,
  Tag,
  Trash2,
  Triangle,
  Axis3d,
} from 'lucide-react';
import type { MathBoardColor } from '@/types/mathboard';
import type {
  MathBoard3DObject,
  MathBoard3DPoint,
  MathBoard3DScene,
  MathBoard3DView as MathBoard3DViewState,
} from '@/types/mathboard3d';
import { DEFAULT_MATHBOARD3D_VIEW } from '@/types/mathboard3d';
import {
  MathBoard3DCanvas,
  type MathBoard3DCanvasHandle,
} from './MathBoard3DCanvas';
import { useMathBoard3DTheme } from './useMathBoard3DTheme';
import { useMathBoard3DBridge, type MathBoard3DController } from './MathBoard3DBridge';
import {
  MATHBOARD3D_COLORS,
  MATHBOARD3D_COLOR_LABELS,
  MATHBOARD3D_KIND_LABELS,
  MATHBOARD3D_MAX_ZOOM,
  MATHBOARD3D_MIN_ZOOM,
  appendDefaultMathBoard3DObject,
  collectMathBoard3DDeleteIds,
  createDemoMathBoard3DScene,
  defaultMathBoard3DColor,
  describeMathBoard3DObject,
  nextMathBoard3DColor,
  objectDisplayName,
  type MathBoard3DObjectKind,
} from '@/utils/mathboard3d/scene';
import {
  displayMathBoard3DValue,
  evaluateMathBoard3DExpression,
  validateMathBoard3DValue,
  validateSurfaceExpression,
} from '@/utils/mathboard3d/expr';
import { validateMathBoard3DScene, type MathBoard3DIssue } from '@/utils/mathboard3d/render';

type IconComponent = ComponentType<{ className?: string }>;
type SidebarTab = 'algebra' | 'tools';

export interface MathBoard3DViewHandle {
  exportSvg: () => string;
  exportPng: (scale?: number) => Promise<string>;
  resetView: () => void;
  zoomBy: (factor: number) => void;
  selectObject: (objectId: string | null) => void;
  setTab: (tab: SidebarTab) => void;
  getCanvasHandle: () => MathBoard3DCanvasHandle | null;
}

export interface MathBoard3DViewProps {
  scene: MathBoard3DScene;
  /** Persist scene changes: view orbit/zoom, added/edited/hidden/colored objects. */
  onChange: (next: MathBoard3DScene) => void;
  title?: string;
  className?: string;
}

/**
 * Swatch colors come from resolved theme colors exposed as CSS variables on
 * the workspace root (the M3 theme has no secondary/error tokens, so the same
 * resolved palette the SVG renderer uses is shared with the DOM swatches).
 */
function colorVar(key: MathBoardColor): string {
  return `var(--mb3d-color-${key})`;
}

const KIND_ICONS: Record<MathBoard3DObjectKind, IconComponent> = {
  point3d: CircleDot,
  segment3d: Minus,
  polygon3d: Triangle,
  box3d: Box,
  sphere3d: Circle,
  cylinder3d: Cylinder,
  cone3d: Cone,
  surface3d: Sigma,
};

const SOLID_TOOLS: { kind: MathBoard3DObjectKind; label: string; icon: IconComponent; hint: string }[] = [
  { kind: 'point3d', label: '点', icon: CircleDot, hint: '添加一个自由点（默认在坐标轴上，可编辑 x / y / z）' },
  { kind: 'segment3d', label: '线段', icon: Minus, hint: '连接两个点的线段' },
  { kind: 'polygon3d', label: '多边形', icon: Triangle, hint: '由至少 3 个顶点围成的空间多边形' },
  { kind: 'box3d', label: '长方体', icon: Box, hint: '默认中心在原点、长宽高均为 2 的长方体' },
  { kind: 'sphere3d', label: '球', icon: Circle, hint: '以一个新点（默认原点）为球心、半径 1 的球' },
  { kind: 'cylinder3d', label: '圆柱', icon: Cylinder, hint: '底面圆心在原点、半径 1、高 2 的圆柱' },
  { kind: 'cone3d', label: '圆锥', icon: Cone, hint: '底面圆心在原点、半径 1、高 2 的圆锥' },
];

const SURFACE_TOOL: { kind: MathBoard3DObjectKind; label: string; icon: IconComponent; hint: string } = {
  kind: 'surface3d', label: '曲面', icon: Sigma, hint: '添加 z = f(x, y) 函数曲面（默认 z = x^2 - y^2）',
};

// ---------------------------------------------------------------------------
// Small presentational helpers
// ---------------------------------------------------------------------------

const FieldLabel: React.FC<{ children: ReactNode }> = ({ children }) => (
  <span className="mb-1 block text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">{children}</span>
);

const DraftField: React.FC<{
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
        onBlur={() => { focusedRef.current = false; finish(); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            finish();
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            setDraft(value);
            setError(null);
            (e.target as HTMLInputElement).blur();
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

const ToggleChip: React.FC<{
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

const MiniToggle: React.FC<{ active: boolean; onClick: () => void; children: ReactNode; testId?: string }> = ({ active, onClick, children, testId }) => (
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

const PointSelect: React.FC<PointSelectProps> = ({ label, value, points, onChange, testId }) => {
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

interface ObjectEditorProps {
  obj: MathBoard3DObject;
  scene: MathBoard3DScene;
  onReplace: (next: MathBoard3DObject) => void;
  onDelete: (id: string) => void;
}

const ObjectEditor: React.FC<ObjectEditorProps> = ({ obj, scene, onReplace, onDelete }) => {
  const points = useMemo(
    () => scene.objects.filter((o): o is MathBoard3DPoint => o.kind === 'point3d'),
    [scene.objects],
  );
  const replace = (next: MathBoard3DObject) => onReplace(next);
  const selected = obj;

  const commitLabel = (raw: string): string | null => {
    const next = { ...selected } as MathBoard3DObject;
    const label = raw.trim();
    if (label) next.label = label; else delete next.label;
    replace(next);
    return null;
  };

  const setColor = (color: MathBoardColor) => replace({ ...selected, color });

  const commitNumeric = (key: string, raw: string, positive = false): string | null => {
    const error = validateMathBoard3DValue(raw);
    if (error) return error;
    if (positive) {
      const n = evaluateMathBoard3DExpression(raw, {});
      if (n === null || n <= 0) return '需要大于 0 的数值';
    }
    replace({ ...selected, [key]: raw } as MathBoard3DObject);
    return null;
  };

  const numericInput = (
    label: string,
    propKey: string,
    value: string | number | undefined,
    positive = false,
    testIdSuffix: string = propKey,
  ) => (
    <label className="block min-w-0">
      <FieldLabel>{label}</FieldLabel>
      <DraftField
        value={String(value ?? '')}
        mono
        testId={`mb3d-field-${testIdSuffix}`}
        ariaLabel={`${objectDisplayName(selected)} ${label}`}
        onCommit={(raw) => commitNumeric(propKey, raw, positive)}
      />
    </label>
  );

  const toggleFlag = (key: 'hidden' | 'dashed') => {
    replace({ ...selected, [key]: !selected[key] } as MathBoard3DObject);
  };

  const setFillOpacity = (raw: string): string | null => {
    if (raw.trim() === '') return '请输入 0–1 之间的数值';
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0 || n > 1) return '请输入 0–1 之间的数值';
    replace({ ...selected, fillOpacity: n });
    return null;
  };

  const setStrokeWidth = (raw: string): string | null => {
    if (raw.trim() === '') return '请输入 0.3–12 之间的数值';
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0.3 || n > 12) return '请输入 0.3–12 之间的数值';
    replace({ ...selected, strokeWidth: n });
    return null;
  };

  const renderSpecific = () => {
    switch (selected.kind) {
      case 'point3d':
        return (
          <div className="grid grid-cols-3 gap-1.5">
            {numericInput('x（数值或表达式）', 'x', selected.x)}
            {numericInput('y', 'y', selected.y)}
            {numericInput('z', 'z', selected.z)}
          </div>
        );
      case 'segment3d':
        return (
          <div className="grid grid-cols-2 gap-2">
            <PointSelect label="起点（点）" value={selected.from} points={points} testId="mb3d-field-from"
              onChange={(id) => replace({ ...selected, from: id })} />
            <PointSelect label="终点（点）" value={selected.to} points={points} testId="mb3d-field-to"
              onChange={(id) => replace({ ...selected, to: id })} />
          </div>
        );
      case 'polygon3d': {
        const vertices = selected.vertices;
        return (
          <div className="space-y-1.5">
            <p className="break-words text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
              顶点顺序：{vertices.map((id) => {
                const p = points.find((q) => q.id === id);
                return p?.label?.trim() || id;
              }).join(' → ')}
            </p>
            <div className="grid grid-cols-2 gap-1">
              {points.map((p) => {
                const index = vertices.indexOf(p.id);
                const checked = index !== -1;
                const atMinimum = checked && vertices.length <= 3;
                return (
                  <label key={p.id} className="flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-jj-11 hover:bg-[var(--md-sys-color-surface-container-high)]">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={atMinimum}
                      data-testid={`mb3d-polygon-vertex-${p.id}`}
                      onChange={() => {
                        replace({
                          ...selected,
                          vertices: checked ? vertices.filter((id) => id !== p.id) : [...vertices, p.id],
                        });
                      }}
                      className="h-3.5 w-3.5 accent-[var(--md-sys-color-primary)]"
                    />
                    <span className="truncate">{p.label?.trim() || p.id}</span>
                    {checked && <span className="ml-auto text-jj-9-5 text-[var(--md-sys-color-on-surface-variant)]">#{index + 1}</span>}
                  </label>
                );
              })}
              {points.length === 0 && <p className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">暂无点，请先在「工具」中添加点。</p>}
            </div>
          </div>
        );
      }
      case 'box3d':
        return (
          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-1.5">
              {numericInput('中心 x', 'x', selected.x, false, 'box-x')}
              {numericInput('中心 y', 'y', selected.y, false, 'box-y')}
              {numericInput('中心 z', 'z', selected.z, false, 'box-z')}
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {numericInput('长 width', 'width', selected.width, true, 'box-width')}
              {numericInput('宽 depth', 'depth', selected.depth, true, 'box-depth')}
              {numericInput('高 height', 'height', selected.height, true, 'box-height')}
            </div>
          </div>
        );
      case 'sphere3d':
        return (
          <div className="grid grid-cols-2 gap-2">
            <PointSelect label="球心（点）" value={selected.center} points={points} testId="mb3d-field-center"
              onChange={(id) => replace({ ...selected, center: id })} />
            {numericInput('半径', 'radius', selected.radius, true)}
          </div>
        );
      case 'cylinder3d':
      case 'cone3d':
        return (
          <div className="grid grid-cols-2 gap-2">
            <PointSelect label="底面圆心（点）" value={selected.center} points={points} testId="mb3d-field-center"
              onChange={(id) => replace({ ...selected, center: id })} />
            <div className="grid grid-cols-2 gap-1.5">
              {numericInput('半径', 'radius', selected.radius, true)}
              {numericInput('高', 'height', selected.height, true)}
            </div>
          </div>
        );
      case 'surface3d': {
        const commitExpr = (raw: string): string | null => {
          const checked = validateSurfaceExpression(raw);
          if (checked.error) return checked.error;
          replace({ ...selected, expr: checked.expr });
          return null;
        };
        const commitRange = (key: 'xMin' | 'xMax' | 'yMin' | 'yMax', raw: string): string | null => {
          const error = validateMathBoard3DValue(raw);
          if (error) return error;
          replace({ ...selected, [key]: raw });
          return null;
        };
        const commitResolution = (raw: string): string | null => {
          const n = Number(raw);
          if (!Number.isFinite(n) || !Number.isInteger(n) || n < 6 || n > 48) return '请输入 6–48 的整数';
          replace({ ...selected, resolution: n });
          return null;
        };
        return (
          <div className="space-y-2">
            <label className="block">
              <FieldLabel>函数表达式 z = f(x, y)（mathjs 语法）</FieldLabel>
              <DraftField
                value={selected.expr}
                mono
                placeholder="例如 x^2 - y^2、sin(x)*cos(y)"
                testId="mb3d-field-expr"
                ariaLabel="曲面函数表达式"
                onCommit={commitExpr}
              />
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {(['xMin', 'xMax', 'yMin', 'yMax'] as const).map((key) => (
                <label key={key} className="block min-w-0">
                  <FieldLabel>{key}</FieldLabel>
                  <DraftField
                    value={String(selected[key])}
                    mono
                    testId={`mb3d-field-${key}`}
                    ariaLabel={`曲面范围 ${key}`}
                    onCommit={(raw) => commitRange(key, raw)}
                  />
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="block w-24">
                <FieldLabel>网格精度 (6–48)</FieldLabel>
                <DraftField
                  value={String(selected.resolution ?? 20)}
                  mono
                  testId="mb3d-field-resolution"
                  onCommit={commitResolution}
                />
              </label>
              <div className="pb-0.5">
                <MiniToggle
                  active={selected.wireframe !== false}
                  testId="mb3d-toggle-wireframe"
                  onClick={() => replace({ ...selected, wireframe: !(selected.wireframe !== false) })}
                >
                  显示网格线
                </MiniToggle>
              </div>
            </div>
            <p className="text-jj-10 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
              支持 sin、cos、exp、sqrt、abs、log 等常见函数；表达式里的 z = 前缀会自动忽略。曲面使用 x、y 两个变量。
            </p>
          </div>
        );
      }
      default:
        return null;
    }
  };

  const supportsDashed = selected.kind !== 'point3d' && selected.kind !== 'sphere3d';

  return (
    <div className="space-y-2.5" data-testid="mb3d-editor-body">
      <div className="flex items-center justify-between gap-2">
        <span className="text-jj-11-5 font-semibold">编辑 · {MATHBOARD3D_KIND_LABELS[selected.kind]}</span>
        <span className="max-w-[160px] truncate font-mono text-jj-9-5 text-[var(--md-sys-color-on-surface-variant)]" title={selected.id}>{selected.id}</span>
      </div>

      <label className="block">
        <FieldLabel>标签（显示在画板上，可留空）</FieldLabel>
        <DraftField
          value={selected.label ?? ''}
          placeholder="例如 A、S、曲面 Σ"
          testId="mb3d-field-label"
          onCommit={commitLabel}
        />
      </label>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <div className="flex items-center gap-1" role="group" aria-label="对象颜色">
          {MATHBOARD3D_COLORS.map((c) => {
            const active = (selected.color ?? defaultMathBoard3DColor(selected.kind)) === c;
            return (
              <button
                key={c}
                type="button"
                title={`颜色：${MATHBOARD3D_COLOR_LABELS[c]}`}
                aria-label={`颜色：${MATHBOARD3D_COLOR_LABELS[c]}`}
                aria-pressed={active}
                data-testid={`mb3d-editor-color-${c}`}
                onClick={() => setColor(c)}
                className={`flex h-5 w-5 items-center justify-center rounded-full border transition-all ${
                  active ? 'scale-110 border-[var(--md-sys-color-on-surface)]' : 'border-transparent hover:scale-105'
                }`}
              >
                <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: colorVar(c) }} />
              </button>
            );
          })}
        </div>
        <MiniToggle active={selected.hidden === true} testId="mb3d-toggle-hidden" onClick={() => toggleFlag('hidden')}>
          {selected.hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
          {selected.hidden ? '已隐藏（点击显示）' : '隐藏对象'}
        </MiniToggle>
        {supportsDashed && (
          <MiniToggle active={selected.dashed === true} testId="mb3d-toggle-dashed" onClick={() => toggleFlag('dashed')}>
            虚线
          </MiniToggle>
        )}
      </div>

      <div className="h-px bg-[var(--md-sys-color-outline-variant)]/50" />

      {renderSpecific()}

      {selected.kind !== 'point3d' && (
        <div className="grid grid-cols-2 gap-2">
          <label className="block min-w-0">
            <FieldLabel>填充不透明度 (0–1)</FieldLabel>
            <DraftField
              value={String(selected.fillOpacity ?? '')}
              mono
              placeholder="默认"
              testId="mb3d-field-fillOpacity"
              onCommit={setFillOpacity}
            />
          </label>
          <label className="block min-w-0">
            <FieldLabel>线宽（可留空使用默认）</FieldLabel>
            <DraftField
              value={selected.strokeWidth === undefined ? '' : String(selected.strokeWidth)}
              mono
              placeholder="默认"
              testId="mb3d-field-strokeWidth"
              onCommit={(raw) => (raw === '' ? (() => {
                const next = { ...selected } as MathBoard3DObject;
                delete next.strokeWidth;
                replace(next);
                return null;
              })() : setStrokeWidth(raw))}
            />
          </label>
        </div>
      )}

      <div className="flex justify-end pt-0.5">
        <button
          type="button"
          data-testid="mb3d-delete-selected"
          onClick={() => onDelete(selected.id)}
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-jj-11 font-medium text-[var(--mb3d-color-error)] transition-colors hover:bg-[var(--mb3d-color-error)]/10"
        >
          <Trash2 className="h-3 w-3" />
          删除此对象
        </button>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Sidebar content: algebra list + tools tab
// ---------------------------------------------------------------------------

interface AlgebraPanelProps {
  scene: MathBoard3DScene;
  issues: MathBoard3DIssue[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onCycleColor: (obj: MathBoard3DObject) => void;
  onToggleHidden: (obj: MathBoard3DObject) => void;
  onDelete: (id: string) => void;
  onReplace: (next: MathBoard3DObject) => void;
}

const AlgebraPanel: React.FC<AlgebraPanelProps> = ({
  scene, issues, selectedId, onSelect, onCycleColor, onToggleHidden, onDelete, onReplace,
}) => {
  const selected = scene.objects.find((o) => o.id === selectedId) ?? null;
  const issueLabel = (issue: MathBoard3DIssue): string => {
    if (!issue.objectId) return issue.message;
    const obj = scene.objects.find((o) => o.id === issue.objectId);
    return `${obj ? objectDisplayName(obj) : issue.objectId}：${issue.message}`;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="mb3d-algebra-panel">
      <div className="flex shrink-0 items-center gap-2 border-b border-[var(--md-sys-color-outline-variant)]/70 px-3 py-2.5">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-jj-12 font-semibold">
          <ListTree className="h-3.5 w-3.5 text-[var(--md-sys-color-primary)]" />
          <span className="truncate">代数区 · 3D</span>
        </span>
        <span className="shrink-0 rounded-full bg-[var(--md-sys-color-surface-container-high)] px-1.5 py-0.5 text-jj-10 tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
          {scene.objects.length}
        </span>
        <span className="ml-auto shrink-0 rounded-full bg-[var(--md-sys-color-tertiary-container)] px-1.5 py-0.5 text-jj-9-5 font-medium text-[var(--md-sys-color-tertiary)]">公式与点</span>
      </div>

      {issues.length > 0 && (
        <div
          className="mx-2.5 mb-1 max-h-24 shrink-0 space-y-0.5 overflow-y-auto rounded-xl border border-[var(--mb3d-color-error)]/40 bg-[var(--mb3d-color-error)]/10 px-2.5 py-2 text-jj-10-5 text-[var(--md-sys-color-on-surface)]"
          data-testid="mb3d-issues"
        >
          {issues.map((issue, index) => (
            <div key={`${issue.objectId ?? 'scene'}-${index}`} className="flex items-start gap-1">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-[var(--mb3d-color-error)]" />
              <span className="break-words">{issueLabel(issue)}</span>
            </div>
          ))}
        </div>
      )}

      <div className="min-h-[96px] flex-1 overflow-y-auto py-1" data-testid="mb3d-object-list">
        {scene.objects.length === 0 ? (
          <div className="px-4 py-4 text-jj-11 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
            还没有 3D 对象。切换到「工具」标签，添加点、线段、多边形、长方体、球、圆柱、圆锥或函数曲面；也可以载入示例场景。
          </div>
        ) : (
          scene.objects.map((obj) => {
            const active = obj.id === selectedId;
            const name = objectDisplayName(obj);
            const kindLabel = MATHBOARD3D_KIND_LABELS[obj.kind];
            const Icon = KIND_ICONS[obj.kind];
            const colorKey = obj.color ?? defaultMathBoard3DColor(obj.kind);
            const summary = describeMathBoard3DObject(obj, scene);
            return (
              <div
                key={obj.id}
                data-mb3d-row={obj.id}
                data-testid={`mb3d-row-${obj.id}`}
                data-mb3d-selected={active ? 'true' : 'false'}
                className={`group mx-1.5 flex items-start gap-1 rounded-xl px-1.5 py-1.5 transition-colors ${
                  active
                    ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                    : 'hover:bg-[var(--md-sys-color-surface-container-high)]'
                }`}
              >
                <button
                  type="button"
                  data-testid={`mb3d-color-${obj.id}`}
                  data-mb3d-action="color"
                  title={`颜色：${MATHBOARD3D_COLOR_LABELS[colorKey]}（点击切换）`}
                  aria-label={`切换 ${name} 的颜色，当前${MATHBOARD3D_COLOR_LABELS[colorKey]}`}
                  onClick={() => onCycleColor(obj)}
                  className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] transition-transform hover:scale-110"
                >
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: colorVar(colorKey), opacity: obj.hidden ? 0.4 : 1 }}
                    data-mb3d-swatch-color={colorKey}
                  />
                </button>

                <button
                  type="button"
                  onClick={() => onSelect(obj.id)}
                  data-testid={`mb3d-select-${obj.id}`}
                  aria-label={`选中 ${name}`}
                  className="min-w-0 flex-1 py-0.5 text-left"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Icon className="h-3.5 w-3.5 shrink-0 opacity-75" />
                    <span className={`truncate text-jj-11-5 font-medium ${obj.hidden ? 'line-through opacity-60' : ''}`}>{name}</span>
                    <span className={`shrink-0 rounded-full px-1.5 py-px text-jj-9-5 ${
                      active
                        ? 'bg-[var(--md-sys-color-primary)]/20'
                        : 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]'
                    }`}
                    >
                      {kindLabel}
                    </span>
                    {obj.hidden && <EyeOff className="h-3 w-3 shrink-0 opacity-60" />}
                  </span>
                  <span className={`mt-0.5 block break-words font-mono text-jj-10 leading-snug ${active ? 'opacity-85' : 'text-[var(--md-sys-color-on-surface-variant)]'}`}>
                    {summary}
                  </span>
                </button>

                <button
                  type="button"
                  data-testid={`mb3d-eye-${obj.id}`}
                  data-mb3d-action="visibility"
                  aria-label={obj.hidden ? `显示 ${name}` : `隐藏 ${name}`}
                  aria-pressed={obj.hidden === true}
                  title={obj.hidden ? '显示对象' : '隐藏对象'}
                  onClick={() => onToggleHidden(obj)}
                  className="shrink-0 rounded-full p-1 text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-highest)] hover:text-[var(--md-sys-color-on-surface)]"
                >
                  {obj.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  data-testid={`mb3d-delete-${obj.id}`}
                  data-mb3d-action="delete"
                  aria-label={`删除 ${name}`}
                  title={`删除 ${name}`}
                  onClick={() => onDelete(obj.id)}
                  className="shrink-0 rounded-full p-1 text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--mb3d-color-error)]/10 hover:text-[var(--mb3d-color-error)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>

      <div className="max-h-[56%] shrink-0 overflow-y-auto border-t border-[var(--md-sys-color-outline-variant)]/70 p-3" data-testid="mb3d-editor">
        {!selected ? (
          <p className="text-jj-11 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
            选中一个对象后，可在这里编辑标签、颜色、坐标 / 表达式、范围与外观。也可以直接在画布上点击对象，或在列表行点击色点切换颜色、点击眼睛隐藏。
          </p>
        ) : (
          <ObjectEditor obj={selected} scene={scene} onReplace={onReplace} onDelete={onDelete} />
        )}
      </div>
    </div>
  );
};

interface ToolsPanelProps {
  onAdd: (kind: MathBoard3DObjectKind) => void;
  onLoadDemo: () => void;
  onClear: () => void;
  canClear: boolean;
}

const ToolsPanel: React.FC<ToolsPanelProps> = ({ onAdd, onLoadDemo, onClear, canClear }) => (
  <div className="flex min-h-0 flex-1 flex-col" data-testid="mb3d-tools-panel">
    <div className="flex shrink-0 items-center gap-2 border-b border-[var(--md-sys-color-outline-variant)]/70 px-3 py-2.5">
      <span className="inline-flex min-w-0 items-center gap-1.5 text-jj-12 font-semibold">
        <Boxes className="h-3.5 w-3.5 text-[var(--md-sys-color-primary)]" />
        <span className="truncate">工具</span>
      </span>
      <span className="ml-auto shrink-0 rounded-full bg-[var(--md-sys-color-surface-container-high)] px-1.5 py-0.5 text-jj-9-5 font-medium text-[var(--md-sys-color-on-surface-variant)]">3D 绘图</span>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto p-3">
      <div className="space-y-4">
      <p className="text-jj-11 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
        点击工具即可按默认参数创建对象；新对象会自动选中，并切回「代数区」供继续编辑公式与外观。
      </p>

      <section aria-label="基本立体">
        <div className="mb-1.5 flex items-center gap-1.5">
          <Boxes className="h-3.5 w-3.5 text-[var(--md-sys-color-primary)]" />
          <h3 className="text-jj-11-5 font-semibold">基本立体</h3>
          <span className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">点 · 线 · 面 · 体</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {SOLID_TOOLS.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.kind}
                type="button"
                title={tool.hint}
                data-testid={`mb3d-add-${tool.kind}`}
                onClick={() => onAdd(tool.kind)}
                className="flex items-center gap-2 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-2.5 py-2 text-left text-jj-11-5 font-medium text-[var(--md-sys-color-on-surface)] transition-colors hover:border-[var(--md-sys-color-primary)]/45 hover:bg-[var(--md-sys-color-surface-container-high)]"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0 flex-1 truncate">{tool.label}</span>
                <Plus className="h-3 w-3 shrink-0 opacity-50" />
              </button>
            );
          })}
        </div>
      </section>

      <section aria-label="函数曲面">
        <div className="mb-1.5 flex items-center gap-1.5">
          <Sigma className="h-3.5 w-3.5 text-[var(--md-sys-color-tertiary)]" />
          <h3 className="text-jj-11-5 font-semibold">函数曲面</h3>
          <span className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">z = f(x, y)</span>
        </div>
        <button
          type="button"
          title={SURFACE_TOOL.hint}
          data-testid="mb3d-add-surface3d"
          onClick={() => onAdd(SURFACE_TOOL.kind)}
          className="flex w-full items-center gap-2.5 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-3 py-2.5 text-left transition-colors hover:border-[var(--md-sys-color-tertiary)]/50 hover:bg-[var(--md-sys-color-surface-container-high)]"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)]">
            <SURFACE_TOOL.icon className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-jj-12 font-medium">添加曲面 z = f(x, y)</span>
            <span className="mt-0.5 block text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">默认 z = x² − y²，x、y ∈ [−1.6, 1.6]</span>
          </span>
          <Plus className="h-3.5 w-3.5 shrink-0 opacity-50" />
        </button>
        <p className="mt-1.5 text-jj-10 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
          创建后可编辑表达式、x / y 范围、网格精度，并切换线框或半透明曲面。
        </p>
      </section>

      <section aria-label="场景">
        <div className="mb-1.5 flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-[var(--md-sys-color-tertiary)]" />
          <h3 className="text-jj-11-5 font-semibold">场景</h3>
          <span className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">示例 / 清空</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            data-testid="mb3d-demo"
            title="载入示例场景（长方体、球、圆锥、抛物面与坐标轴）"
            onClick={onLoadDemo}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-2.5 text-jj-11-5 font-medium transition-colors hover:bg-[var(--md-sys-color-surface-container-high)]"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            载入示例
          </button>
          <button
            type="button"
            data-testid="mb3d-clear"
            title="清空全部 3D 对象（保留视角设置）"
            disabled={!canClear}
            onClick={onClear}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-2.5 text-jj-11-5 font-medium transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Eraser className="h-3.5 w-3.5 shrink-0" />
            清空对象
          </button>
        </div>
      </section>

      <div className="rounded-2xl border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] px-3 py-2.5">
        <div className="mb-1 flex items-center gap-1.5 text-jj-11 font-semibold">
          <Info className="h-3.5 w-3.5 text-[var(--md-sys-color-primary)]" />
          操作提示
        </div>
        <ul className="space-y-1 text-jj-10-5 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
          <li>· 在画布空白处按住拖动：旋转视角（左右改变方位角，上下改变俯仰角）。</li>
          <li>· 滚轮 / 触控板滚动：缩放视图；画布右上角可重置视角、切换网格 / 坐标轴 / 标签。</li>
          <li>· 单击画布中的对象或代数区中的行：选中并在代数区编辑；行内色点切换颜色，眼睛切换显示。</li>
          <li>· 右侧的 SVG / PNG 导出会包含背景、坐标轴、刻度、标签与当前可见对象，不包含选中高亮。</li>
        </ul>
      </div>
    </div>
    </div>
  </div>
);

// ---------------------------------------------------------------------------
// Main view
// ---------------------------------------------------------------------------

/** Vertical two-tab rail mirroring the 2D sidebar rail (代数区 / 工具). */
const SidebarRail3D: React.FC<{
  tab: SidebarTab;
  onTab: (tab: SidebarTab) => void;
  objectCount: number;
}> = ({ tab, onTab, objectCount }) => {
  const tabClass = (active: boolean) =>
    `w-full flex flex-col items-center justify-center gap-1 py-2.5 rounded-2xl text-jj-10 font-medium leading-none transition-colors ${
      active
        ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] shadow-sm'
        : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)]'
    }`;
  return (
    <div
      role="tablist"
      aria-label="3D 画板侧边栏"
      aria-orientation="vertical"
      data-testid="mb3d-sidebar-rail"
      className="w-[58px] shrink-0 flex flex-col items-center gap-1.5 p-1.5 bg-[var(--md-sys-color-surface-container)] border-r border-[var(--md-sys-color-outline-variant)]/70"
    >
      <button
        type="button"
        role="tab"
        data-testid="mb3d-tab-algebra"
        data-mb-side-tab="algebra"
        aria-selected={tab === 'algebra'}
        title="代数区：查看全部 3D 对象的公式与点"
        onClick={() => onTab('algebra')}
        className={tabClass(tab === 'algebra')}
      >
        <ListTree className="w-4 h-4" />
        <span>代数区</span>
        <span
          className={`px-1.5 py-px rounded-full text-jj-9-5 tabular-nums ${
            tab === 'algebra'
              ? 'bg-[var(--md-sys-color-on-primary)]/15'
              : 'bg-[var(--md-sys-color-surface-container-high)]'
          }`}
        >
          {objectCount}
        </span>
      </button>
      <button
        type="button"
        role="tab"
        data-testid="mb3d-tab-tools"
        data-mb-side-tab="tools"
        aria-selected={tab === 'tools'}
        title="工具：基本立体、函数曲面、场景"
        onClick={() => onTab('tools')}
        className={tabClass(tab === 'tools')}
      >
        <Boxes className="w-4 h-4" />
        <span>工具</span>
      </button>
    </div>
  );
};

export const MathBoard3DView = forwardRef<MathBoard3DViewHandle, MathBoard3DViewProps>(
  function MathBoard3DView({ scene, onChange, title, className = '' }, ref) {
    const rootRef = useRef<HTMLDivElement>(null);
    const theme = useMathBoard3DTheme(rootRef);
    const themeStyle = useMemo(() => ({
      '--mb3d-color-primary': theme.semantic.primary,
      '--mb3d-color-secondary': theme.semantic.secondary,
      '--mb3d-color-tertiary': theme.semantic.tertiary,
      '--mb3d-color-error': theme.semantic.error,
      '--mb3d-color-muted': theme.semantic.muted,
    } as CSSProperties), [theme]);
    const bridge = useMathBoard3DBridge();
    const canvasRef = useRef<MathBoard3DCanvasHandle>(null);
    const sceneRef = useRef(scene);
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [tab, setTab] = useState<SidebarTab>('algebra');

    // Adopt controlled scenes coming from the parent.
    useEffect(() => {
      sceneRef.current = scene;
    }, [scene]);

    const commitScene = useCallback((next: MathBoard3DScene) => {
      sceneRef.current = next;
      onChangeRef.current(next);
    }, []);

    const view = scene.view;
    const issues = useMemo(() => validateMathBoard3DScene(scene), [scene]);

    useEffect(() => {
      if (selectedId && !scene.objects.some((o) => o.id === selectedId)) setSelectedId(null);
    }, [scene, selectedId]);

    const handleSelect = useCallback((id: string | null) => {
      setSelectedId(id);
      if (id) setTab('algebra');
    }, []);

    const replaceObject = useCallback((next: MathBoard3DObject) => {
      const current = sceneRef.current;
      commitScene({ ...current, objects: current.objects.map((o) => (o.id === next.id ? next : o)) });
    }, [commitScene]);

    const deleteObject = useCallback((id: string) => {
      const current = sceneRef.current;
      // Cascade to dependent segments/polygons/spheres/cylinders/cones so no
      // dangling point references remain.
      const removed = collectMathBoard3DDeleteIds(current, [id]);
      if (!removed.has(id)) return;
      commitScene({ ...current, objects: current.objects.filter((o) => !removed.has(o.id)) });
      setSelectedId((prev) => (prev && removed.has(prev) ? null : prev));
    }, [commitScene]);

    const cycleColor = useCallback((obj: MathBoard3DObject) => {
      replaceObject({ ...obj, color: nextMathBoard3DColor(obj.kind, obj.color) });
    }, [replaceObject]);

    const toggleHidden = useCallback((obj: MathBoard3DObject) => {
      replaceObject({ ...obj, hidden: !obj.hidden });
    }, [replaceObject]);

    const handleAdd = useCallback((kind: MathBoard3DObjectKind) => {
      const result = appendDefaultMathBoard3DObject(sceneRef.current, kind);
      commitScene(result.next);
      setSelectedId(result.objectId);
      setTab('algebra');
    }, [commitScene]);

    const loadDemo = useCallback(() => {
      commitScene(createDemoMathBoard3DScene());
      setSelectedId(null);
      setTab('algebra');
    }, [commitScene]);

    const clearObjects = useCallback(() => {
      const current = sceneRef.current;
      commitScene({ ...current, objects: [] });
      setSelectedId(null);
      setTab('algebra');
    }, [commitScene]);

    const toggleViewFlag = useCallback((key: 'showGrid' | 'showAxes' | 'showLabels') => {
      const current = sceneRef.current;
      const nextView: MathBoard3DViewState = { ...current.view, [key]: !current.view[key] };
      commitScene({ ...current, view: nextView });
    }, [commitScene]);

    const resetView = useCallback(() => {
      const current = sceneRef.current;
      commitScene({
        ...current,
        view: {
          ...current.view,
          yaw: DEFAULT_MATHBOARD3D_VIEW.yaw,
          pitch: DEFAULT_MATHBOARD3D_VIEW.pitch,
          zoom: DEFAULT_MATHBOARD3D_VIEW.zoom,
        },
      });
    }, [commitScene]);

    const zoomBy = useCallback((factor: number) => {
      if (!Number.isFinite(factor) || factor <= 0) return;
      const current = sceneRef.current;
      commitScene({
        ...current,
        view: {
          ...current.view,
          zoom: Math.max(MATHBOARD3D_MIN_ZOOM, Math.min(MATHBOARD3D_MAX_ZOOM, current.view.zoom * factor)),
        },
      });
    }, [commitScene]);

    const exportSvgString = useCallback((): string => {
      const fromCanvas = canvasRef.current?.exportSvg();
      if (fromCanvas) return fromCanvas;
      throw new Error('3D 画布尚未就绪');
    }, []);

    // Register zoom / export / reset / demo with the shared MathBoardView header.
    const controller = useMemo<MathBoard3DController>(() => ({
      exportSvg: () => exportSvgString(),
      exportPng: (scale = 2) => (canvasRef.current
        ? canvasRef.current.exportPng(scale)
        : Promise.reject(new Error('3D 画布尚未就绪'))),
      zoomBy: (factor) => zoomBy(factor),
      resetView: () => resetView(),
      loadDemo: () => loadDemo(),
      clearObjects: () => clearObjects(),
      getObjectCount: () => sceneRef.current.objects.length,
    }), [exportSvgString, zoomBy, resetView, loadDemo, clearObjects]);

    useEffect(() => {
      if (!bridge) return undefined;
      bridge(controller);
      return () => bridge(null);
    }, [bridge, controller]);

    useImperativeHandle(ref, () => ({
      exportSvg: () => exportSvgString(),
      exportPng: (scale = 2) => {
        if (!canvasRef.current) return Promise.reject(new Error('3D 画布尚未就绪'));
        return canvasRef.current.exportPng(scale);
      },
      resetView,
      zoomBy,
      selectObject: (objectId: string | null) => setSelectedId(objectId),
      setTab: (next: SidebarTab) => setTab(next),
      getCanvasHandle: () => canvasRef.current,
    }), [exportSvgString, resetView, zoomBy]);

    const zoomPercent = Math.round(view.zoom * 100);
    const isEmpty = scene.objects.length === 0;

    return (
      <div
        ref={rootRef}
        style={themeStyle}
        className={`flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-transparent text-[var(--md-sys-color-on-surface)] ${className}`}
        data-testid="mb3d-view"
        data-mathboard3d-view=""
        aria-label={title?.trim() || '3D 数学画板'}
      >
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-3 md:p-4 lg:flex-row">
          <aside
            className="flex h-[340px] shrink-0 overflow-hidden rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] shadow-sm lg:h-auto lg:w-[356px] xl:w-[372px]"
            data-testid="mb3d-sidebar"
            aria-label="3D 工作区侧边栏"
          >
            <SidebarRail3D tab={tab} onTab={setTab} objectCount={scene.objects.length} />
            <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="mb3d-sidebar-content">
              {tab === 'algebra' ? (
                <AlgebraPanel
                  scene={scene}
                  issues={issues}
                  selectedId={selectedId}
                  onSelect={handleSelect}
                  onCycleColor={cycleColor}
                  onToggleHidden={toggleHidden}
                  onDelete={deleteObject}
                  onReplace={replaceObject}
                />
              ) : (
                <ToolsPanel
                  onAdd={handleAdd}
                  onLoadDemo={loadDemo}
                  onClear={clearObjects}
                  canClear={!isEmpty}
                />
              )}
            </div>
          </aside>

          <section
            className="relative min-h-[270px] min-w-0 flex-1 overflow-hidden rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] shadow-sm lg:min-h-[320px]"
            data-testid="mb3d-canvas-shell"
            aria-label="3D 画布"
          >
            <MathBoard3DCanvas
              ref={canvasRef}
              scene={scene}
              onChange={commitScene}
              selectedId={selectedId}
              onSelect={handleSelect}
              className="absolute inset-0"
            />

            {/* Compact orbit hint + zoom readout (bottom-left on narrow screens). */}
            <div className="pointer-events-none absolute left-2 top-2 z-10 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-1.5">
              <span
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/92 px-2.5 py-1 text-jj-11 text-[var(--md-sys-color-on-surface-variant)] shadow-sm backdrop-blur-md"
                data-testid="mb3d-orbit-hint"
              >
                <Move3d className="h-3 w-3 shrink-0 text-[var(--md-sys-color-primary)]" />
                拖动旋转 · 滚轮缩放
              </span>
              <span
                className="hidden items-center rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/92 px-2 py-1 text-jj-10 tabular-nums text-[var(--md-sys-color-on-surface-variant)] shadow-sm backdrop-blur-md sm:inline-flex"
                data-testid="mb3d-zoom-readout"
              >
                缩放 {zoomPercent}%
              </span>
            </div>

            {/* 3D-only view controls: compact overlay cluster instead of a second app bar. */}
            <div
              className="absolute right-2 top-2 z-20 flex items-center gap-0.5 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/92 p-1 shadow-sm backdrop-blur-md"
              role="toolbar"
              aria-label="3D 视图控制"
              data-testid="mb3d-view-controls"
            >
              <button
                type="button"
                data-testid="mb3d-reset-view"
                onClick={resetView}
                title="重置视角（方位角、俯仰角与缩放复原）"
                aria-label="重置视角"
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-1 text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">重置</span>
              </button>
              <span className="mx-0.5 h-4 w-px shrink-0 bg-[var(--md-sys-color-outline-variant)]" />
              <ToggleChip active={view.showGrid} onClick={() => toggleViewFlag('showGrid')} testId="mb3d-toggle-grid" title="显示 / 隐藏 xOy 平面网格" label="网格">
                <Grid3x3 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">网格</span>
              </ToggleChip>
              <ToggleChip active={view.showAxes} onClick={() => toggleViewFlag('showAxes')} testId="mb3d-toggle-axes" title="显示 / 隐藏 X、Y、Z 坐标轴、刻度与轴标签" label="轴">
                <Axis3d className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">轴</span>
              </ToggleChip>
              <ToggleChip active={view.showLabels} onClick={() => toggleViewFlag('showLabels')} testId="mb3d-toggle-labels" title="显示 / 隐藏对象标签、轴字母与刻度数字" label="标签">
                <Tag className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">标签</span>
              </ToggleChip>
            </div>

            {isEmpty && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4" data-testid="mb3d-empty">
                <div className="pointer-events-auto w-full max-w-sm space-y-3 rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/95 p-5 text-center shadow-xl backdrop-blur-md">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                    <Boxes className="h-6 w-6" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold">从三维图形开始</h3>
                    <p className="text-jj-11 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
                      在「工具」标签里添加点、线段、多边形、长方体、球、圆柱、圆锥与 z = f(x, y) 曲面；拖动空白处旋转视图，滚轮缩放。也可以先载入示例场景看看效果。
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      data-testid="mb3d-empty-demo"
                      onClick={loadDemo}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--md-sys-color-primary)] px-4 py-2 text-xs font-medium text-[var(--md-sys-color-on-primary)] hover:opacity-90"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      载入示例
                    </button>
                    <button
                      type="button"
                      data-testid="mb3d-empty-tools"
                      onClick={() => setTab('tools')}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-4 py-2 text-xs font-medium hover:bg-[var(--md-sys-color-surface-container-high)]"
                    >
                      <Boxes className="h-3.5 w-3.5" />
                      打开工具
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    );
  },
);

export default MathBoard3DView;
