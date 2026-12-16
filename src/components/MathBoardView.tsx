import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Circle as CircleIcon,
  CircleDot,
  Copy,
  Download,
  DraftingCompass,
  Eye,
  EyeOff,
  FolderInput,
  LayoutGrid,
  ListTree,
  Loader2,
  Maximize,
  Minus,
  MousePointer2,
  MoveRight,
  MoveUpRight,
  NotebookPen,
  PanelLeftOpen,
  Pentagon,
  Plus,
  Presentation,
  Redo2,
  RotateCcw,
  Settings2,
  Sigma,
  Slash,
  SlidersHorizontal,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { CompanionAvatar } from '@/components/CompanionAvatar';
import type {
  MathBoardColor,
  MathBoardFunction,
  MathBoardObject,
  MathBoardPoint,
  MathBoardPolygon,
  MathBoardSlider,
  MathBoardSpec,
} from '@/types/mathboard';
import { MathBoardCanvas, type MathBoardCanvasHandle } from '@/components/mathboard/MathBoardCanvas';
import type { MathBoardTool, MathBoardWarning } from '@/utils/mathboard/engine';
import {
  MATHBOARD_COLORS,
  MATHBOARD_COLOR_LABELS,
  MATHBOARD_KIND_LABELS,
  MATHBOARD_RESERVED_IDS,
  collectMathBoardDeleteIds,
  createDemoMathBoard,
  createEmptyMathBoard,
  makeMathBoardId,
  nextFunctionLabel,
  nextPointLabel,
  nextSliderName,
  serializeMathBoardFence,
  validateMathBoard,
  type MathBoardIssue,
} from '@/utils/mathboard/spec';
import { compileNumericExpression, validateFunctionExpression } from '@/utils/mathboard/expr';
import {
  groupMathBoardObjects,
  mathBoardObjectEquation,
  mathBoardObjectMeta,
} from '@/utils/mathboard/algebra';
import { MathBoardModeSwitch, type MathBoardDimension } from '@/components/mathboard/MathBoardModeSwitch';
import { MathBoard3DBridgeContext, type MathBoard3DController } from '@/components/mathboard3d/MathBoard3DBridge';
import { createEmptyMathBoard3DScene } from '@/utils/mathboard3d/scene';
import {
  MATHBOARD_POINT_EXACT_RADIUS,
  MATHBOARD_POINT_HIT_RADIUS,
  snapMathBoardToGrid,
} from '@/utils/mathboard/snap';
import { MathBoardEquationInput } from '@/components/mathboard/MathBoardEquationInput';
import { parseMathBoardEquationInput } from '@/utils/mathboard/equationInput';
import {
  MathBoardContextMenu,
  type MathBoardContextMenuData,
} from '@/components/mathboard/MathBoardContextMenu';

type IconComponent = React.ComponentType<{ className?: string }>;

const TOOLS: { id: MathBoardTool; label: string; icon: IconComponent }[] = [
  { id: 'select', label: '选择', icon: MousePointer2 },
  { id: 'point', label: '点', icon: CircleDot },
  { id: 'segment', label: '线段', icon: Minus },
  { id: 'line', label: '直线', icon: Slash },
  { id: 'ray', label: '射线', icon: MoveUpRight },
  { id: 'vector', label: '向量', icon: MoveRight },
  { id: 'circle', label: '圆', icon: CircleIcon },
  { id: 'polygon', label: '多边形', icon: Pentagon },
];

const COLOR_DOT_CLASS: Record<MathBoardColor, string> = {
  primary: 'bg-[var(--md-sys-color-primary)]',
  secondary: 'bg-jj-amber',
  tertiary: 'bg-[var(--md-sys-color-tertiary)]',
  error: 'bg-jj-pink',
  muted: 'bg-[var(--md-sys-color-on-surface-variant)]',
};
const MATHBOARD_COLOR_OPTIONS = MATHBOARD_COLORS.map((value) => ({
  value,
  label: MATHBOARD_COLOR_LABELS[value],
  dotClass: COLOR_DOT_CLASS[value],
}));

/** GeoGebra-like grouped tool definitions (quick-open entries for the construct dialog). */
const QUICK_CONSTRUCT_TOOLS: { id: string; label: string }[] = [
  { id: 'midpoint', label: '中点' },
  { id: 'intersection', label: '交点' },
  { id: 'perpendicularFoot', label: '垂足' },
  { id: 'circumcenter', label: '外心' },
  { id: 'perpendicular', label: '垂线' },
  { id: 'parallel', label: '平行线' },
  { id: 'perpendicularBisector', label: '中垂线' },
  { id: 'angleBisector', label: '角平分线' },
];

const QUICK_MEASURE_TOOLS: { id: string; label: string }[] = [
  { id: 'distance', label: '距离' },
  { id: 'slope', label: '斜率' },
  { id: 'area', label: '面积' },
  { id: 'angle', label: '角度' },
];

type SidebarTab = 'algebra' | 'tools';

/** Narrow vertical rail with exactly two main tabs: 代数区 and 工具. */
const SidebarRail: React.FC<{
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
      aria-label="画板侧边栏"
      aria-orientation="vertical"
      data-testid="mb-sidebar-rail"
      className="w-[58px] shrink-0 flex flex-col items-center gap-1.5 p-1.5 bg-[var(--md-sys-color-surface-container)] border-r border-[var(--md-sys-color-outline-variant)]/70"
    >
      <button
        type="button"
        role="tab"
        data-testid="mb-side-tab-algebra"
        aria-selected={tab === 'algebra'}
        title="代数区：按类别查看对象、坐标 / 方程与属性"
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
        data-testid="mb-side-tab-tools"
        aria-selected={tab === 'tools'}
        title="工具：基本对象、构造、函数与曲线、度量"
        onClick={() => onTab('tools')}
        className={tabClass(tab === 'tools')}
      >
        <DraftingCompass className="w-4 h-4" />
        <span>工具</span>
      </button>
    </div>
  );
};

/** 工具 tab content: vertically scrolling, grouped tool palette inside the sidebar. */
const ToolsPanel: React.FC<{
  tool: MathBoardTool;
  canClear: boolean;
  onPickTool: (tool: MathBoardTool) => void;
  onOpenConstruct: (defId?: string) => void;
  onAddFunction: () => void;
  onAddSlider: () => void;
  onLoadDemo: () => void;
  onClear: () => void;
  onClose?: () => void;
}> = ({ tool, canClear, onPickTool, onOpenConstruct, onAddFunction, onAddSlider, onLoadDemo, onClear, onClose }) => {
  const btnClass = (active: boolean) =>
    `inline-flex items-center gap-1.5 w-full min-w-0 h-9 px-2.5 rounded-xl text-jj-11-5 font-medium text-left whitespace-nowrap transition-colors border ${
      active
        ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] border-[var(--md-sys-color-primary)] shadow-sm'
        : 'bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)] border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
    }`;
  return (
    <div className="flex flex-col flex-1 min-h-0 h-full" data-testid="mb-tools-panel">
      <div className="px-3 py-2.5 border-b border-[var(--md-sys-color-outline-variant)]/70 flex items-center gap-2 shrink-0">
        <span className="inline-flex items-center gap-1.5 text-jj-12 font-semibold min-w-0">
          <DraftingCompass className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
          <span>工具</span>
        </span>
        <span className="flex-1" />
        {onClose && (
          <button
            type="button"
            data-testid="mb-close-tools"
            onClick={onClose}
            title="关闭侧边栏"
            className="p-1 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4" data-testid="mb-tool-groups">
        <section data-mb-side-group="basic">
          <div className="flex items-center gap-1.5 mb-1.5 px-0.5">
            <h4 className="text-jj-11 font-semibold text-[var(--md-sys-color-on-surface)]">基本对象</h4>
            <span className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">点 / 线 / 圆 / 多边形</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5" data-testid="mb-group-basic">
            {TOOLS.map((t) => {
              const Icon = t.icon;
              const active = tool === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  data-mb-tool={t.id}
                  aria-pressed={active}
                  title={`${t.label}工具`}
                  onClick={() => onPickTool(active && t.id !== 'select' ? 'select' : t.id)}
                  className={btnClass(active)}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section data-mb-side-group="construct">
          <div className="flex items-center gap-1.5 mb-1.5 px-0.5">
            <h4 className="text-jj-11 font-semibold text-[var(--md-sys-color-on-surface)]">构造</h4>
            <span className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">尺规作图</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5" data-testid="mb-group-construct">
            {QUICK_CONSTRUCT_TOOLS.map((c) => (
              <button
                key={c.id}
                type="button"
                data-mb-construct={c.id}
                title={`${c.label}：打开构造对话框并预选此类型`}
                onClick={() => onOpenConstruct(c.id)}
                className={btnClass(false)}
              >
                <span className="truncate">{c.label}</span>
              </button>
            ))}
            <button
              type="button"
              data-testid="mb-open-construct"
              onClick={() => onOpenConstruct('midpoint')}
              title="打开完整构造对话框（点 / 线 / 度量）"
              className={`${btnClass(false)} col-span-2 justify-center border-dashed text-[var(--md-sys-color-tertiary)]`}
            >
              <DraftingCompass className="w-3.5 h-3.5 shrink-0" />
              <span>全部构造…</span>
            </button>
          </div>
        </section>

        <section data-mb-side-group="functions">
          <div className="flex items-center gap-1.5 mb-1.5 px-0.5">
            <h4 className="text-jj-11 font-semibold text-[var(--md-sys-color-on-surface)]">函数与曲线</h4>
            <span className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">数值函数</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5" data-testid="mb-group-functions">
            <button
              type="button"
              data-testid="mb-add-function"
              onClick={onAddFunction}
              title="添加函数图像（默认 y = x^2，可编辑表达式与定义域）"
              className={btnClass(false)}
            >
              <Sigma className="w-3.5 h-3.5 shrink-0 text-[var(--md-sys-color-primary)]" />
              <span>函数</span>
            </button>
            <button
              type="button"
              data-testid="mb-add-slider"
              onClick={onAddSlider}
              title="添加滑动条（默认 a，0–5，步长 0.1，当前值 1）"
              className={btnClass(false)}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 text-[var(--md-sys-color-primary)]" />
              <span>滑动条</span>
            </button>
          </div>
        </section>

        <section data-mb-side-group="measure">
          <div className="flex items-center gap-1.5 mb-1.5 px-0.5">
            <h4 className="text-jj-11 font-semibold text-[var(--md-sys-color-on-surface)]">度量</h4>
            <span className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">随图形实时计算</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5" data-testid="mb-group-measure">
            {QUICK_MEASURE_TOOLS.map((c) => (
              <button
                key={c.id}
                type="button"
                data-mb-construct={c.id}
                title={`${c.label}：打开度量构造对话框并预选此类型`}
                onClick={() => onOpenConstruct(c.id)}
                className={btnClass(false)}
              >
                <span className="truncate">{c.label}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-2xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]/70 p-2.5 space-y-1.5">
          <div className="text-jj-10 font-semibold text-[var(--md-sys-color-on-surface-variant)]">画板</div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="mb-tools-load-demo"
              onClick={onLoadDemo}
              className={btnClass(false)}
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>载入示例</span>
            </button>
            <button
              type="button"
              data-testid="mb-tools-clear"
              disabled={!canClear}
              onClick={onClear}
              className={`${btnClass(false)} disabled:opacity-40 disabled:cursor-not-allowed`}
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>清空对象</span>
            </button>
          </div>
          <p className="text-jj-10 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
            选择工具后在画板上操作：基本对象依次点击（点击空白会自动创建点）；函数 / 滑动条会立即添加并切到代数区编辑；构造与度量在弹窗里选择引用对象。按 Esc 取消当前工具。
          </p>
        </section>
      </div>
    </div>
  );
};

const TWO_POINT_LABELS: Record<string, [string, string]> = {
  segment: ['起点', '终点'],
  line: ['第 1 个点', '第 2 个点'],
  ray: ['起点', '经过点'],
  vector: ['起点', '终点'],
  circle: ['圆心', '圆上一点'],
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function objectIdSet(spec: MathBoardSpec): Set<string> {
  return new Set(spec.objects.map((o) => o.id));
}

function buildShapeObject(
  tool: MathBoardTool,
  from: string,
  to: string,
  spec: MathBoardSpec,
): MathBoardObject | null {
  const taken = objectIdSet(spec);
  switch (tool) {
    case 'segment':
      return { id: makeMathBoardId('segment', taken), kind: 'segment', from, to };
    case 'line':
      return { id: makeMathBoardId('line', taken), kind: 'line', from, to, color: 'secondary' };
    case 'ray':
      return { id: makeMathBoardId('ray', taken), kind: 'ray', from, to, color: 'tertiary' };
    case 'vector':
      return { id: makeMathBoardId('vector', taken), kind: 'vector', from, to, color: 'tertiary' };
    case 'circle':
      return { id: makeMathBoardId('circle', taken), kind: 'circle', center: from, through: to, color: 'secondary' };
    default:
      return null;
  }
}

function downloadBlobUrl(filename: string, url: string, revoke = true): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (revoke) window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function describePointConstruct(construct: NonNullable<MathBoardPoint['construct']>): string {
  switch (construct.type) {
    case 'midpoint':
      return `线段 ${construct.a}—${construct.b} 的中点`;
    case 'intersection':
      return `${construct.a} 与 ${construct.b} 的交点（序号 ${construct.index ?? 0}）`;
    case 'perpendicularFoot':
      return `点 ${construct.point} 到 ${construct.line} 的垂足`;
    case 'circumcenter':
      return `${construct.a}、${construct.b}、${construct.c} 的外心`;
    default:
      return '派生点';
  }
}

// ---------------------------------------------------------------------------
// Draft input (commits on blur / Enter, avoids rebuilding the board per keystroke)
// ---------------------------------------------------------------------------

const DraftField: React.FC<{
  value: string;
  onCommit: (value: string) => void;
  placeholder?: string;
  className?: string;
  mono?: boolean;
  ariaLabel?: string;
  testId?: string;
}> = ({ value, onCommit, placeholder, className = '', mono = false, ariaLabel, testId }) => {
  const [draft, setDraft] = useState(value);
  const focusedRef = useRef(false);
  const skipCommitRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setDraft(value);
  }, [value]);

  const finish = () => {
    const next = draft.trim();
    if (next !== value.trim()) onCommit(next);
    else setDraft(value);
  };

  return (
    <input
      type="text"
      value={draft}
      placeholder={placeholder}
      aria-label={ariaLabel}
      data-testid={testId}
      spellCheck={false}
      autoComplete="off"
      onFocus={() => { focusedRef.current = true; }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        focusedRef.current = false;
        if (skipCommitRef.current) {
          skipCommitRef.current = false;
          setDraft(value);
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
          (e.target as HTMLInputElement).blur();
        }
      }}
      className={`w-full min-w-0 px-2.5 py-1.5 rounded-xl text-jj-11-5 bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] focus:border-[var(--md-sys-color-primary)] outline-none ${mono ? 'font-mono' : ''} ${className}`}
    />
  );
};

const MiniToggle: React.FC<{
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  title?: string;
  testId?: string;
}> = ({ active, onClick, children, title, testId }) => (
  <button
    type="button"
    title={title}
    data-testid={testId}
    aria-pressed={active}
    onClick={onClick}
    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-jj-11 font-medium border transition-colors ${
      active
        ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border-[var(--md-sys-color-primary)]/45'
        : 'bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] border-[var(--md-sys-color-outline-variant)] hover:text-[var(--md-sys-color-on-surface)]'
    }`}
  >
    {children}
  </button>
);

const FieldLabel: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="block text-jj-10 text-[var(--md-sys-color-on-surface-variant)] mb-1">{children}</span>
);

// ---------------------------------------------------------------------------
// Inspector (object list + selected object editor)
// ---------------------------------------------------------------------------

interface InspectorProps {
  spec: MathBoardSpec;
  selectedId: string | null;
  warnings: MathBoardWarning[];
  issues: MathBoardIssue[];
  onSelect: (id: string | null) => void;
  onReplace: (next: MathBoardObject) => void;
  onDelete: (id: string) => void;
  onAddEquation: (raw: string) => { ok: true; message?: string } | { ok: false; error: string };
  onOpenConstruct: () => void;
  onClose?: () => void;
}

const Inspector: React.FC<InspectorProps> = ({
  spec, selectedId, warnings, issues, onSelect, onReplace, onDelete, onAddEquation, onOpenConstruct, onClose,
}) => {
  const obj = spec.objects.find((o) => o.id === selectedId) ?? null;
  const [fnError, setFnError] = useState<string | null>(null);
  useEffect(() => { setFnError(null); }, [selectedId]);

  const numberCommit = (raw: string, apply: (n: number) => void) => {
    if (raw.trim() === '') return;
    const n = Number(raw);
    if (Number.isFinite(n)) apply(n);
  };

  const renderEditor = (o: MathBoardObject) => {
    switch (o.kind) {
      case 'point':
        if (o.construct) {
          return (
            <p className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
              派生点：{describePointConstruct(o.construct)}。它会随所引用的对象自动更新，无需手动拖动。
            </p>
          );
        }
        return (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <label>
                <FieldLabel>x（表达式）</FieldLabel>
                <DraftField value={String(o.x ?? '')} mono testId="mb-field-x" onCommit={(v) => { if (v) onReplace({ ...o, x: v }); }} />
              </label>
              <label>
                <FieldLabel>y（表达式）</FieldLabel>
                <DraftField value={String(o.y ?? '')} mono testId="mb-field-y" onCommit={(v) => { if (v) onReplace({ ...o, y: v }); }} />
              </label>
            </div>
            <p className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
              坐标为数值表达式（如 <code className="font-mono">a+1</code>、<code className="font-mono">2*sin(a)</code>）。
              含滑动条名称的坐标会实时联动且不可拖动；纯数值坐标可直接在画板上拖动。
            </p>
            <MiniToggle active={o.fixed === true} onClick={() => onReplace({ ...o, fixed: !o.fixed })} testId="mb-toggle-fixed">
              {o.fixed ? '已锁定（点击解除）' : '锁定自由点'}
            </MiniToggle>
          </div>
        );
      case 'segment':
      case 'ray':
      case 'vector':
      case 'line':
        return (
          <div className="space-y-2">
            {o.kind === 'line' && o.construct ? (
              <p className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
                派生直线：{o.construct.type === 'parallel' && `过 ${o.construct.through} 且平行于 ${o.construct.line}`}
                {o.construct.type === 'perpendicular' && `过 ${o.construct.through} 且垂直于 ${o.construct.line}`}
                {o.construct.type === 'perpendicularBisector' && `${o.construct.a}、${o.construct.b} 的垂直平分线`}
                {o.construct.type === 'angleBisector' && `∠${o.construct.from}${o.construct.vertex}${o.construct.to} 的角平分线`}
              </p>
            ) : (
              <p className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
                引用：{o.from} → {o.to}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <label className="w-24">
                <FieldLabel>线宽</FieldLabel>
                <DraftField value={o.strokeWidth === undefined ? '' : String(o.strokeWidth)} placeholder="默认 2.5" onCommit={(v) => {
                  if (v === '') { const next = { ...o }; delete next.strokeWidth; onReplace(next); return; }
                  numberCommit(v, (n) => onReplace({ ...o, strokeWidth: Math.min(12, Math.max(0.5, n)) }));
                }} />
              </label>
              <div className="pt-4">
                <MiniToggle active={o.dashed === true} onClick={() => onReplace({ ...o, dashed: !o.dashed })} testId="mb-toggle-dashed">虚线</MiniToggle>
              </div>
              {(o.kind === 'segment' || o.kind === 'vector') && (
                <div className="pt-4">
                  <MiniToggle active={o.showValue === true} onClick={() => onReplace({ ...o, showValue: !o.showValue })} testId="mb-toggle-showvalue">显示长度</MiniToggle>
                </div>
              )}
            </div>
          </div>
        );
      case 'circle':
        return (
          <div className="space-y-2">
            <p className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
              圆心 {o.center}{o.through ? ` · 过点 ${o.through}` : ''}
            </p>
            {o.through === undefined && (
              <label className="block">
                <FieldLabel>半径（数值表达式）</FieldLabel>
                <DraftField value={String(o.radius ?? '')} mono testId="mb-field-radius" onCommit={(v) => { if (v) onReplace({ ...o, radius: v }); }} />
              </label>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <label className="w-24">
                <FieldLabel>线宽</FieldLabel>
                <DraftField value={o.strokeWidth === undefined ? '' : String(o.strokeWidth)} placeholder="默认 2.5" onCommit={(v) => {
                  if (v === '') { const next = { ...o }; delete next.strokeWidth; onReplace(next); return; }
                  numberCommit(v, (n) => onReplace({ ...o, strokeWidth: Math.min(12, Math.max(0.5, n)) }));
                }} />
              </label>
              <div className="pt-4"><MiniToggle active={o.dashed === true} onClick={() => onReplace({ ...o, dashed: !o.dashed })}>虚线</MiniToggle></div>
              <div className="pt-4"><MiniToggle active={o.showValue === true} onClick={() => onReplace({ ...o, showValue: !o.showValue })}>显示半径</MiniToggle></div>
            </div>
          </div>
        );
      case 'polygon':
        return (
          <div className="space-y-2">
            <p className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] break-words">顶点：{o.vertices.join('、')}</p>
            <div className="flex flex-wrap items-center gap-2">
              <label className="w-28">
                <FieldLabel>填充不透明度 (0–1)</FieldLabel>
                <DraftField value={String(o.fillOpacity ?? 0.18)} onCommit={(v) => numberCommit(v, (n) => onReplace({ ...o, fillOpacity: Math.min(1, Math.max(0, n)) }))} />
              </label>
              <label className="w-24">
                <FieldLabel>线宽</FieldLabel>
                <DraftField value={o.strokeWidth === undefined ? '' : String(o.strokeWidth)} placeholder="默认 2" onCommit={(v) => {
                  if (v === '') { const next = { ...o }; delete next.strokeWidth; onReplace(next); return; }
                  numberCommit(v, (n) => onReplace({ ...o, strokeWidth: Math.min(12, Math.max(0.5, n)) }));
                }} />
              </label>
              <div className="pt-4"><MiniToggle active={o.showValue === true} onClick={() => onReplace({ ...o, showValue: !o.showValue })}>显示面积</MiniToggle></div>
            </div>
          </div>
        );
      case 'function':
        return (
          <div className="space-y-2">
            <label className="block">
              <FieldLabel>函数表达式 y = f(x)（mathjs 语法）</FieldLabel>
              <DraftField value={o.expr} mono testId="mb-field-expr" placeholder="例如 a*x^2 + sin(x)" onCommit={(raw) => {
                if (!raw) return;
                const checked = validateFunctionExpression(raw);
                if (checked.error) { setFnError(checked.error); return; }
                setFnError(null);
                onReplace({ ...o, expr: checked.expr });
              }} />
            </label>
            {fnError && <p className="text-jj-10 text-jj-pink">{fnError}</p>}
            <div className="grid grid-cols-2 gap-2">
              <label>
                <FieldLabel>x 最小值（可选）</FieldLabel>
                <DraftField value={o.xMin === undefined ? '' : String(o.xMin)} mono placeholder="默认铺满视口" onCommit={(v) => {
                  const next = { ...o };
                  if (v === '') delete next.xMin; else next.xMin = v;
                  onReplace(next);
                }} />
              </label>
              <label>
                <FieldLabel>x 最大值（可选）</FieldLabel>
                <DraftField value={o.xMax === undefined ? '' : String(o.xMax)} mono placeholder="默认铺满视口" onCommit={(v) => {
                  const next = { ...o };
                  if (v === '') delete next.xMax; else next.xMax = v;
                  onReplace(next);
                }} />
              </label>
            </div>
            <p className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
              支持 sin、cos、exp、sqrt、abs、log 等常见函数，可引用滑动条名称（如 a*x^2）。
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <label className="w-24">
                <FieldLabel>线宽</FieldLabel>
                <DraftField value={o.strokeWidth === undefined ? '' : String(o.strokeWidth)} placeholder="默认 2.5" onCommit={(v) => {
                  if (v === '') { const next = { ...o }; delete next.strokeWidth; onReplace(next); return; }
                  numberCommit(v, (n) => onReplace({ ...o, strokeWidth: Math.min(12, Math.max(0.5, n)) }));
                }} />
              </label>
              <div className="pt-4"><MiniToggle active={o.dashed === true} onClick={() => onReplace({ ...o, dashed: !o.dashed })}>虚线</MiniToggle></div>
            </div>
          </div>
        );
      case 'slider':
        return (
          <div className="space-y-2">
            <label className="block">
              <FieldLabel>变量名（表达式里用这个名字引用）</FieldLabel>
              <DraftField value={o.name} mono testId="mb-field-slider-name" onCommit={(v) => {
                if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(v) || MATHBOARD_RESERVED_IDS.has(v) || v === o.name) return;
                onReplace({ ...o, name: v });
              }} />
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              <label><FieldLabel>最小值</FieldLabel><DraftField value={String(o.min)} onCommit={(v) => numberCommit(v, (n) => onReplace({ ...o, min: n }))} /></label>
              <label><FieldLabel>最大值</FieldLabel><DraftField value={String(o.max)} onCommit={(v) => numberCommit(v, (n) => onReplace({ ...o, max: n }))} /></label>
              <label><FieldLabel>步长</FieldLabel><DraftField value={String(o.step)} onCommit={(v) => numberCommit(v, (n) => { if (n > 0) onReplace({ ...o, step: n }); })} /></label>
              <label><FieldLabel>当前值</FieldLabel><DraftField value={String(o.value)} onCommit={(v) => numberCommit(v, (n) => onReplace({ ...o, value: n }))} /></label>
            </div>
            <p className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
              拖动滑动条或修改当前值，所有引用「{o.name}」的坐标表达式与函数会实时更新。
            </p>
          </div>
        );
      case 'angle':
        return (
          <div className="space-y-2">
            <p className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">∠{o.from}—{o.vertex}—{o.to}（顶点 {o.vertex}）</p>
            <MiniToggle active={o.showValue !== false} onClick={() => onReplace({ ...o, showValue: !(o.showValue !== false) })} testId="mb-toggle-showvalue">显示角度值</MiniToggle>
          </div>
        );
      case 'measure': {
        const metricLabel = { distance: '距离', slope: '斜率', area: '面积', angle: '角度' }[o.metric];
        return (
          <div className="space-y-2 text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
            <p>度量类型：{metricLabel}</p>
            <p className="break-words">
              {o.metric === 'area'
                ? `引用多边形：${o.polygon ?? '—'}`
                : o.metric === 'angle'
                  ? `∠${o.a ?? '?'}${o.vertex ?? '?'}${o.b ?? '?'}`
                  : `${o.a ?? '?'} — ${o.b ?? '?'}`}
            </p>
            <p className="text-jj-10">度量值由当前图形实时计算，会随点与滑动条变化。</p>
          </div>
        );
      }
      default:
        return null;
    }
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 h-full" data-testid="mb-algebra-panel">
      <div className="px-3 py-2.5 border-b border-[var(--md-sys-color-outline-variant)]/70 flex items-center gap-2 shrink-0">
        <span className="inline-flex items-center gap-1.5 text-jj-12 font-semibold min-w-0">
          <ListTree className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
          <span>代数区</span>
        </span>
        <span className="px-1.5 py-0.5 rounded-full text-jj-10 tabular-nums bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]">
          {spec.objects.length}
        </span>
        <span className="flex-1" />
        <button
          type="button"
          data-testid="mb-inspector-construct"
          onClick={onOpenConstruct}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-jj-11 font-medium bg-[var(--md-sys-color-tertiary-container)]/70 text-[var(--md-sys-color-tertiary)] hover:opacity-90 transition-opacity"
          title="添加中点、交点、垂线、角平分线、度量等构造"
        >
          <DraftingCompass className="w-3 h-3" />
          <span>构造</span>
        </button>
        {onClose && (
          <button type="button" data-testid="mb-close-algebra" onClick={onClose} title="关闭代数区" className="p-1 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]">
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="px-2.5 pt-2 shrink-0" data-testid="mb-equation-composer">
        <MathBoardEquationInput onSubmit={onAddEquation} />
      </div>

      {(warnings.length > 0 || issues.length > 0) && (
        <div className="mx-2.5 mt-2 px-2.5 py-2 rounded-xl bg-jj-pink/10 border border-jj-pink/35 text-jj-10-5 text-[var(--md-sys-color-on-surface)] space-y-0.5 shrink-0 max-h-24 overflow-y-auto" data-testid="mb-warnings">
          {warnings.map((w, i) => (
            <div key={`w-${i}`} className="flex items-start gap-1">
              <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0 text-jj-pink" />
              <span>{w.message}</span>
            </div>
          ))}
          {issues.map((issue, i) => (
            <div key={`i-${i}`} className="flex items-start gap-1">
              <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0 text-[var(--md-sys-color-tertiary)]" />
              <span>{issue.objectId ? `${issue.objectId}：` : ''}{issue.message}</span>
            </div>
          ))}
        </div>
      )}

      <div className="flex-1 min-h-[110px] overflow-y-auto py-1" data-testid="mb-object-list">
        {spec.objects.length === 0 ? (
          <div className="px-4 py-3 text-jj-11 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
            代数区为空。在「工具」标签页选择「基本对象 / 构造 / 函数与曲线 / 度量」工具组开始作图（窄屏可点顶部的「工具 / 代数区」打开）；对象会按类别列出并显示坐标、方程或定义式。
          </div>
        ) : (
          groupMathBoardObjects(spec).map((group) => (
            <div key={group.id} data-mb-group={group.id} className="mb-1">
              <div className="sticky top-0 z-10 flex items-center gap-1.5 px-4 py-1.5 bg-[var(--md-sys-color-surface-container-low)]/95 backdrop-blur-sm text-jj-10 font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                <span>{group.label}</span>
                <span className="px-1.5 rounded-full text-jj-9-5 tabular-nums bg-[var(--md-sys-color-surface-container-high)]">{group.objects.length}</span>
              </div>
              {group.objects.map((o) => {
                const active = o.id === selectedId;
                const currentColor: MathBoardColor = o.color ?? 'primary';
                const nextColor = MATHBOARD_COLORS[(MATHBOARD_COLORS.indexOf(currentColor) + 1) % MATHBOARD_COLORS.length];
                const equation = mathBoardObjectEquation(o, spec);
                const meta = mathBoardObjectMeta(o, spec);
                return (
                  <div
                    key={o.id}
                    data-mb-list-id={o.id}
                    className={`group flex items-start gap-1.5 mx-1.5 px-2 py-1.5 rounded-xl transition-colors ${
                      active
                        ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                        : 'hover:bg-[var(--md-sys-color-surface-container-high)]'
                    }`}
                  >
                    <button
                      type="button"
                      data-mb-color-cycle={o.id}
                      aria-label={`切换颜色：当前${MATHBOARD_COLOR_LABELS[currentColor]}，点击变为${MATHBOARD_COLOR_LABELS[nextColor]}`}
                      title={`颜色：${MATHBOARD_COLOR_LABELS[currentColor]}（点击切换为${MATHBOARD_COLOR_LABELS[nextColor]}）`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onReplace({ ...o, color: nextColor });
                      }}
                      className="mt-0.5 w-5 h-5 rounded-full shrink-0 flex items-center justify-center border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] hover:scale-110 transition-transform"
                    >
                      <span className={`w-3 h-3 rounded-full ${COLOR_DOT_CLASS[currentColor]}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelect(o.id)}
                      title="选中并在画板上高亮此对象"
                      className="flex-1 min-w-0 text-left py-0.5"
                    >
                      <div className={`text-jj-11-5 leading-snug break-words ${active ? 'font-semibold' : 'font-medium'} ${o.hidden ? 'opacity-45 line-through' : ''}`}>
                        {equation}
                      </div>
                      {meta && (
                        <div className={`text-jj-10 mt-0.5 break-words leading-snug ${active ? 'opacity-75' : 'text-[var(--md-sys-color-on-surface-variant)]'}`}>
                          {meta}
                        </div>
                      )}
                    </button>
                    <button
                      type="button"
                      data-mb-eye={o.id}
                      aria-pressed={!o.hidden}
                      aria-label={o.hidden ? '显示此对象' : '隐藏此对象'}
                      title={o.hidden ? '显示此对象' : '隐藏此对象（保留在代数区中）'}
                      onClick={(e) => {
                        e.stopPropagation();
                        onReplace({ ...o, hidden: !o.hidden });
                      }}
                      className={`p-1 rounded-full shrink-0 transition-colors ${
                        active
                          ? 'hover:bg-[var(--md-sys-color-primary)]/20'
                          : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)]'
                      }`}
                    >
                      {o.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>

      <div className="shrink-0 border-t border-[var(--md-sys-color-outline-variant)]/70 p-3 max-h-[56%] overflow-y-auto" data-testid="mb-inspector-editor">
        {!obj ? (
          <p className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
            选中一个对象即可在这里编辑标签、颜色、坐标与表达式等属性。也可以在画板上直接点击对象选中。
          </p>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-jj-11-5 font-semibold">编辑 · {MATHBOARD_KIND_LABELS[obj.kind]}</span>
              <span className="text-jj-9-5 text-[var(--md-sys-color-on-surface-variant)] font-mono truncate max-w-[150px]" title={obj.id}>{obj.id}</span>
            </div>

            <label className="block">
              <FieldLabel>标签（显示在画板上，可留空）</FieldLabel>
              <DraftField value={obj.label ?? ''} testId="mb-field-label" placeholder="例如 A、f(x)、圆 M" onCommit={(v) => {
                const next = { ...obj } as MathBoardObject;
                if (v) (next as { label?: string | null }).label = v;
                else delete (next as { label?: string | null }).label;
                onReplace(next);
              }} />
            </label>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <div className="flex items-center gap-1" role="group" aria-label="对象颜色">
                {MATHBOARD_COLORS.map((c) => {
                  const active = (obj.color ?? 'primary') === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      title={`颜色：${MATHBOARD_COLOR_LABELS[c]}`}
                      aria-label={`颜色：${MATHBOARD_COLOR_LABELS[c]}`}
                      aria-pressed={active}
                      data-mb-color={c}
                      onClick={() => onReplace({ ...obj, color: c })}
                      className={`w-5 h-5 rounded-full flex items-center justify-center border transition-all ${
                        active ? 'border-[var(--md-sys-color-on-surface)] scale-110' : 'border-transparent hover:scale-105'
                      }`}
                    >
                      <span className={`w-3.5 h-3.5 rounded-full ${COLOR_DOT_CLASS[c]}`} />
                    </button>
                  );
                })}
              </div>
              <MiniToggle active={obj.hidden === true} onClick={() => onReplace({ ...obj, hidden: !obj.hidden })} testId="mb-toggle-hidden">
                {obj.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                {obj.hidden ? '已隐藏（点击显示）' : '隐藏对象'}
              </MiniToggle>
            </div>

            <div className="h-px bg-[var(--md-sys-color-outline-variant)]/50" />
            {renderEditor(obj)}

            <div className="flex justify-end pt-0.5">
              <button
                type="button"
                data-testid="mb-delete-selected"
                onClick={() => onDelete(obj.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-jj-11 font-medium text-jj-pink hover:bg-jj-pink/10 transition-colors"
              >
                <Trash2 className="w-3 h-3" />
                删除此对象
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Construct dialog
// ---------------------------------------------------------------------------

type RefAccept = 'point' | 'line' | 'lineOrCircle' | 'polygon';

interface RefRole {
  key: string;
  label: string;
  accept: RefAccept;
}

interface ConstructDef {
  id: string;
  label: string;
  group: '点' | '线' | '度量';
  desc: string;
  roles: RefRole[];
  hasIndex?: boolean;
  build: (refs: Record<string, string>, index: number, spec: MathBoardSpec) => MathBoardObject | null;
}

const CONSTRUCT_DEFS: ConstructDef[] = [
  {
    id: 'midpoint', label: '中点', group: '点', desc: '连接两点的线段中点，随两点移动。',
    roles: [{ key: 'a', label: '点 A', accept: 'point' }, { key: 'b', label: '点 B', accept: 'point' }],
    build: (r, _i, s) => ({ id: makeMathBoardId('point', objectIdSet(s)), kind: 'point', label: nextPointLabel(s), color: 'tertiary', construct: { type: 'midpoint', a: r.a, b: r.b } }),
  },
  {
    id: 'intersection', label: '交点', group: '点', desc: '两条线（直线 / 线段 / 射线 / 向量 / 圆）的交点；两圆或线与圆可能有两个交点，用序号切换。',
    roles: [{ key: 'a', label: '对象 1', accept: 'lineOrCircle' }, { key: 'b', label: '对象 2', accept: 'lineOrCircle' }],
    hasIndex: true,
    build: (r, i, s) => ({ id: makeMathBoardId('point', objectIdSet(s)), kind: 'point', label: nextPointLabel(s), color: 'tertiary', construct: { type: 'intersection', a: r.a, b: r.b, index: i } }),
  },
  {
    id: 'perpendicularFoot', label: '垂足', group: '点', desc: '从一个点向一条直线 / 线段作垂线得到的垂足。',
    roles: [{ key: 'point', label: '点', accept: 'point' }, { key: 'line', label: '直线 / 线段', accept: 'line' }],
    build: (r, _i, s) => ({ id: makeMathBoardId('point', objectIdSet(s)), kind: 'point', label: nextPointLabel(s), color: 'tertiary', construct: { type: 'perpendicularFoot', point: r.point, line: r.line } }),
  },
  {
    id: 'circumcenter', label: '外心', group: '点', desc: '三个不共线点的外接圆圆心，随三点移动。',
    roles: [{ key: 'a', label: '点 A', accept: 'point' }, { key: 'b', label: '点 B', accept: 'point' }, { key: 'c', label: '点 C', accept: 'point' }],
    build: (r, _i, s) => ({ id: makeMathBoardId('point', objectIdSet(s)), kind: 'point', label: nextPointLabel(s), color: 'tertiary', construct: { type: 'circumcenter', a: r.a, b: r.b, c: r.c } }),
  },
  {
    id: 'parallel', label: '平行线', group: '线', desc: '经过一个点且平行于给定直线的直线。',
    roles: [{ key: 'through', label: '经过的点', accept: 'point' }, { key: 'line', label: '参考直线', accept: 'line' }],
    build: (r, _i, s) => ({ id: makeMathBoardId('line', objectIdSet(s)), kind: 'line', color: 'secondary', construct: { type: 'parallel', through: r.through, line: r.line } }),
  },
  {
    id: 'perpendicular', label: '垂线', group: '线', desc: '经过一个点且垂直于给定直线的直线。',
    roles: [{ key: 'through', label: '经过的点', accept: 'point' }, { key: 'line', label: '参考直线', accept: 'line' }],
    build: (r, _i, s) => ({ id: makeMathBoardId('line', objectIdSet(s)), kind: 'line', color: 'secondary', construct: { type: 'perpendicular', through: r.through, line: r.line } }),
  },
  {
    id: 'perpendicularBisector', label: '垂直平分线（中垂线）', group: '线', desc: '两点连线的垂直平分线。',
    roles: [{ key: 'a', label: '点 A', accept: 'point' }, { key: 'b', label: '点 B', accept: 'point' }],
    build: (r, _i, s) => ({ id: makeMathBoardId('line', objectIdSet(s)), kind: 'line', color: 'secondary', dashed: true, construct: { type: 'perpendicularBisector', a: r.a, b: r.b } }),
  },
  {
    id: 'angleBisector', label: '角平分线', group: '线', desc: '∠起点-顶点-终点 的角平分线（经过顶点）。',
    roles: [{ key: 'from', label: '边上的点', accept: 'point' }, { key: 'vertex', label: '顶点', accept: 'point' }, { key: 'to', label: '另一边上的点', accept: 'point' }],
    build: (r, _i, s) => ({ id: makeMathBoardId('line', objectIdSet(s)), kind: 'line', color: 'secondary', construct: { type: 'angleBisector', from: r.from, vertex: r.vertex, to: r.to } }),
  },
  {
    id: 'distance', label: '两点距离', group: '度量', desc: '实时显示两点间的距离。',
    roles: [{ key: 'a', label: '点 A', accept: 'point' }, { key: 'b', label: '点 B', accept: 'point' }],
    build: (r, _i, s) => ({ id: makeMathBoardId('measure', objectIdSet(s)), kind: 'measure', metric: 'distance', a: r.a, b: r.b }),
  },
  {
    id: 'slope', label: '两点斜率', group: '度量', desc: '实时显示两点连线的斜率（竖直时显示不存在）。',
    roles: [{ key: 'a', label: '点 A', accept: 'point' }, { key: 'b', label: '点 B', accept: 'point' }],
    build: (r, _i, s) => ({ id: makeMathBoardId('measure', objectIdSet(s)), kind: 'measure', metric: 'slope', a: r.a, b: r.b }),
  },
  {
    id: 'area', label: '多边形面积', group: '度量', desc: '实时显示多边形面积。',
    roles: [{ key: 'polygon', label: '多边形', accept: 'polygon' }],
    build: (r, _i, s) => ({ id: makeMathBoardId('measure', objectIdSet(s)), kind: 'measure', metric: 'area', polygon: r.polygon }),
  },
  {
    id: 'angle', label: '角度', group: '度量', desc: '实时显示以顶点为中心的角度数。',
    roles: [{ key: 'a', label: '边上的点 1', accept: 'point' }, { key: 'vertex', label: '顶点', accept: 'point' }, { key: 'b', label: '边上的点 2', accept: 'point' }],
    build: (r, _i, s) => ({ id: makeMathBoardId('measure', objectIdSet(s)), kind: 'measure', metric: 'angle', a: r.a, vertex: r.vertex, b: r.b }),
  },
];

function roleOptions(role: RefRole, spec: MathBoardSpec): MathBoardObject[] {
  switch (role.accept) {
    case 'point':
      return spec.objects.filter((o) => o.kind === 'point');
    case 'line':
      return spec.objects.filter((o) => o.kind === 'line' || o.kind === 'segment' || o.kind === 'ray' || o.kind === 'vector');
    case 'lineOrCircle':
      return spec.objects.filter((o) => o.kind === 'line' || o.kind === 'segment' || o.kind === 'ray' || o.kind === 'vector' || o.kind === 'circle');
    case 'polygon':
      return spec.objects.filter((o) => o.kind === 'polygon');
    default:
      return [];
  }
}

function roleOptionLabel(o: MathBoardObject): string {
  const name = o.label?.trim() || (o.kind === 'slider' ? o.name : o.id);
  return `${name} · ${MATHBOARD_KIND_LABELS[o.kind]}`;
}

function defaultRoleValues(def: ConstructDef, spec: MathBoardSpec): Record<string, string> {
  const used = new Set<string>();
  const out: Record<string, string> = {};
  for (const role of def.roles) {
    const options = roleOptions(role, spec);
    const pick = options.find((o) => !used.has(o.id)) ?? options[0];
    if (pick) {
      out[role.key] = pick.id;
      used.add(pick.id);
    }
  }
  return out;
}

const ConstructDialog: React.FC<{
  spec: MathBoardSpec;
  onClose: () => void;
  onCreate: (obj: MathBoardObject) => void;
  /** Preselect a construction type (used by the grouped toolbar quick buttons). */
  initialDefId?: string;
}> = ({ spec, onClose, onCreate, initialDefId }) => {
  const [defId, setDefId] = useState<string>(() =>
    initialDefId && CONSTRUCT_DEFS.some((d) => d.id === initialDefId) ? initialDefId : CONSTRUCT_DEFS[0].id,
  );
  const def = CONSTRUCT_DEFS.find((d) => d.id === defId) ?? CONSTRUCT_DEFS[0];
  const [values, setValues] = useState<Record<string, string>>(() => defaultRoleValues(def, spec));
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const nextDef = CONSTRUCT_DEFS.find((d) => d.id === defId) ?? CONSTRUCT_DEFS[0];
    setValues(defaultRoleValues(nextDef, spec));
    setIndex(0);
    // Only reset the reference defaults when the construction type changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const chosen = def.roles.map((r) => values[r.key]).filter(Boolean);
  const missing = def.roles.some((r) => !values[r.key]);
  const duplicate = new Set(chosen).size !== chosen.length;
  const canCreate = !missing && !duplicate;
  const missingKinds = Array.from(new Set(def.roles.filter((r) => roleOptions(r, spec).length === 0).map((r) => (
    r.accept === 'point' ? '点' : r.accept === 'polygon' ? '多边形' : r.accept === 'line' ? '直线 / 线段' : '直线 / 圆'
  ))));

  const submit = () => {
    if (!canCreate) return;
    const obj = def.build(values, index, spec);
    if (obj) onCreate(obj);
  };

  return (
    <div
      className="no-print fixed inset-0 z-[70] bg-black/55 backdrop-blur-sm flex items-center justify-center p-3"
      data-testid="mb-construct-dialog"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="添加构造"
        className="w-full max-w-md max-h-[88dvh] flex flex-col rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-[var(--md-sys-color-outline-variant)] flex items-center gap-2 shrink-0">
          <DraftingCompass className="w-4 h-4 text-[var(--md-sys-color-tertiary)]" />
          <h3 className="text-sm font-semibold flex-1">添加构造 · 尺规与度量</h3>
          <button type="button" onClick={onClose} title="关闭" className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 space-y-3 overflow-y-auto">
          <label className="block">
            <FieldLabel>构造类型</FieldLabel>
            <select
              value={defId}
              data-testid="mb-construct-type"
              onChange={(e) => setDefId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
            >
              {(['点', '线', '度量'] as const).map((group) => (
                <optgroup key={group} label={`${group}构造`}>
                  {CONSTRUCT_DEFS.filter((d) => d.group === group).map((d) => (
                    <option key={d.id} value={d.id}>{d.label}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <p className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">{def.desc}</p>

          {def.roles.map((role) => {
            const options = roleOptions(role, spec);
            return (
              <label key={role.key} className="block">
                <FieldLabel>{role.label}</FieldLabel>
                <select
                  value={values[role.key] ?? ''}
                  data-mb-ref={role.key}
                  disabled={options.length === 0}
                  onChange={(e) => setValues((prev) => ({ ...prev, [role.key]: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)] disabled:opacity-50"
                >
                  {options.length === 0 && <option value="">（暂无可用对象）</option>}
                  {options.length > 0 && !options.some((o) => o.id === values[role.key]) && <option value="">请选择…</option>}
                  {options.map((o) => (
                    <option key={o.id} value={o.id}>{roleOptionLabel(o)}</option>
                  ))}
                </select>
              </label>
            );
          })}

          {def.hasIndex && (
            <label className="block">
              <FieldLabel>交点序号（0 = 第一个交点，1 = 第二个交点）</FieldLabel>
              <select
                value={String(index)}
                data-testid="mb-construct-index"
                onChange={(e) => setIndex(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
              >
                <option value="0">交点 1（序号 0）</option>
                <option value="1">交点 2（序号 1）</option>
              </select>
            </label>
          )}

          {missingKinds.length > 0 && (
            <div className="text-jj-11 text-[var(--md-sys-color-tertiary)] bg-[var(--md-sys-color-tertiary-container)]/40 border border-[var(--md-sys-color-tertiary)]/35 rounded-xl px-3 py-2 leading-relaxed">
              当前画板还没有可用的{missingKinds.join('、')}。请先在画板上创建它们，或换一种构造类型。
            </div>
          )}
          {duplicate && (
            <div className="text-jj-11 text-jj-pink">
              不同角色不能选择同一个对象，请调整选择。
            </div>
          )}
        </div>
        <div className="px-4 py-3 border-t border-[var(--md-sys-color-outline-variant)] flex justify-end gap-2 shrink-0">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-full text-xs font-medium border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]">
            取消
          </button>
          <button
            type="button"
            data-testid="mb-construct-create"
            disabled={!canCreate}
            onClick={submit}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" />
            创建{def.label}
          </button>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Main view
// ---------------------------------------------------------------------------

export interface MathBoardViewProps {
  /**
   * Integration seam for the incoming 3D math-board engine. When provided,
   * the header's 2D/3D switch becomes active and this node replaces the 2D
   * toolbar + canvas workspace in 3D mode while MathBoardView keeps owning
   * the title, dimension switch, export / insert actions and the algebra
   * state. `tech` 3D toolbar controls can live inside the supplied node.
   */
  threeDView?: React.ReactNode;
}

export const MathBoardView: React.FC<MathBoardViewProps> = ({ threeDView }) => {
  const doc = useAcademyStore((s) => s.doc);
  const activeSessionId = useAcademyStore((s) => s.activeSessionId);
  const updateMathBoard = useAcademyStore((s) => s.updateMathBoard);
  const insertMathBoardIntoCurrentSession = useAcademyStore((s) => s.insertMathBoardIntoCurrentSession);
  const undoDocument = useAcademyStore((s) => s.undoDocument);
  const redoDocument = useAcademyStore((s) => s.redoDocument);
  const canUndo = useAcademyStore((s) => s.docUndoStack.length > 0);
  const canRedo = useAcademyStore((s) => s.docRedoStack.length > 0);
  const showToast = useAcademyStore((s) => s.showToast);
  const stepMode = useAcademyStore((s) => s.stepMode);
  const activeStepIndex = useAcademyStore((s) => s.activeStepIndex);
  const focusBubble = useAcademyStore((s) => s.focusBubble);
  const focusTargetCardId = useAcademyStore((s) => s.focusTargetCardId);
  const focusPose = useAcademyStore((s) => s.focusPose);
  const isThinking = useAcademyStore((s) => s.isThinking);
  const isRunning = useAcademyStore((s) => s.isRunning);
  const handoverActive = useAcademyStore((s) => s.handoverActive);
  const pendingQuestion = useAcademyStore((s) => s.pendingQuestion);
  const setChatDrawerOpen = useAcademyStore((s) => s.setChatDrawerOpen);

  const activeSession = useMemo(
    () => (doc.sessions ?? []).find((s) => s.id === activeSessionId) ?? null,
    [doc.sessions, activeSessionId],
  );
  const spec = useMemo(
    () => doc.mathBoard ?? createEmptyMathBoard(activeSession?.title || doc.title),
    [doc.mathBoard, doc.title, activeSession?.title],
  );
  const issues = useMemo(() => validateMathBoard(spec), [spec]);
  const activeStep = stepMode ? doc.steps.find((s) => s.stepIndex === activeStepIndex) : undefined;
  const focusId = stepMode && focusTargetCardId && spec.objects.some((o) => o.id === focusTargetCardId)
    ? focusTargetCardId
    : null;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tool, setTool] = useState<MathBoardTool>('select');
  const [pendingRefs, setPendingRefs] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<MathBoardWarning[]>([]);
  const [constructOpen, setConstructOpen] = useState(false);
  const [constructPreset, setConstructPreset] = useState<string>('midpoint');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>(() => (spec.objects.length === 0 ? 'tools' : 'algebra'));
  const [dimension, setDimension] = useState<MathBoardDimension>(() =>
    threeDView && spec.mode === '3d' ? '3d' : '2d',
  );
  const [exportingPng, setExportingPng] = useState(false);
  const [copied, setCopied] = useState(false);
  const [threeDController, setThreeDController] = useState<MathBoard3DController | null>(null);
  const [snapEnabled, setSnapEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('jj_mathboard_snap') !== '0';
    } catch {
      return true;
    }
  });
  const [snapPreview, setSnapPreview] = useState<{
    left: number;
    top: number;
    kind: 'point' | 'grid';
    label: string;
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<MathBoardContextMenuData | null>(null);
  const draggingFreePointRef = useRef(false);
  // Button of the pointerdown that produced the current JSXGraph surface click.
  // Right-click must only open the context menu; it must never create a point.
  const surfacePointerButtonRef = useRef(0);

  const canvasRef = useRef<MathBoardCanvasHandle>(null);
  const specRef = useRef(spec);
  const toolRef = useRef(tool);
  const pendingRefsRef = useRef(pendingRefs);
  specRef.current = spec;
  toolRef.current = tool;
  pendingRefsRef.current = pendingRefs;
  const is3D = dimension === '3d' && Boolean(threeDView);
  // Mirror SessionView's explanation-mode rule: when Step/AI/handover is active
  // the idle whale is hidden there, so the stage owns the companion overlay.
  const showExplanationCompanion =
    stepMode || isRunning || handoverActive || Boolean(pendingQuestion) || Boolean(focusBubble);
  const threeDObjectCount = spec.scene3d?.objects.length ?? 0;

  const commitSpec = useCallback((next: MathBoardSpec) => {
    specRef.current = next;
    updateMathBoard(next);
  }, [updateMathBoard]);

  const handleEngineChange = useCallback((next: MathBoardSpec) => {
    specRef.current = next;
    updateMathBoard(next);
  }, [updateMathBoard]);

  const handleSelect = useCallback((id: string | null) => {
    setSelectedId(id);
  }, []);

  useEffect(() => {
    if (selectedId && !spec.objects.some((o) => o.id === selectedId)) setSelectedId(null);
  }, [spec, selectedId]);

  useEffect(() => {
    if (pendingRefs.length === 0) return;
    const filtered = pendingRefs.filter((id) => spec.objects.some((o) => o.id === id));
    if (filtered.length !== pendingRefs.length) {
      pendingRefsRef.current = filtered;
      setPendingRefs(filtered);
    }
  }, [spec, pendingRefs]);

  const switchTool = useCallback((next: MathBoardTool) => {
    toolRef.current = next;
    pendingRefsRef.current = [];
    setTool(next);
    setPendingRefs([]);
  }, []);

  const openConstruct = useCallback((defId = 'midpoint') => {
    setConstructPreset(defId);
    setConstructOpen(true);
  }, []);

  const maybeOpenSheet = useCallback(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) setSheetOpen(true);
  }, []);

  const finishPolygonWith = useCallback((verts: string[]) => {
    if (verts.length < 3) return;
    const current = specRef.current;
    const poly: MathBoardPolygon = {
      id: makeMathBoardId('polygon', objectIdSet(current)),
      kind: 'polygon',
      vertices: [...verts],
      fillOpacity: 0.16,
    };
    const next = { ...current, objects: [...current.objects, poly] };
    pendingRefsRef.current = [];
    setPendingRefs([]);
    specRef.current = next;
    commitSpec(next);
    setSelectedId(poly.id);
  }, [commitSpec]);

  const handleSurfaceClick = useCallback((x: number, y: number) => {
    if (surfacePointerButtonRef.current !== 0) return;
    const activeTool = toolRef.current;
    if (activeTool === 'select') return;
    const canvasHandle = canvasRef.current?.getHandle();
    // With snapping on, clicking near an existing point targets it (same radius
    // as the snap preview). With snapping off, only a direct hit on the point
    // itself reuses it; the wider magnet radius is disabled.
    let snapped = canvasHandle?.findNearestPointId(x, y, snapEnabled ? undefined : MATHBOARD_POINT_HIT_RADIUS) ?? null;
    const current = specRef.current;
    // Auto-snap (magnet) for click-placed points/vertices: existing points win
    // (handled by findNearestPointId), otherwise snap to the adaptive grid.
    let clickX = x;
    let clickY = y;
    if (!snapped && snapEnabled) {
      const target = snapMathBoardToGrid(x, y, current.viewport);
      clickX = target.x;
      clickY = target.y;
      // Grid snap may land exactly on an existing point; reuse it instead of
      // stacking a duplicate point on the same coordinates (matches preview).
      snapped = canvasHandle?.findNearestPointId(clickX, clickY, MATHBOARD_POINT_EXACT_RADIUS) ?? null;
    }

    if (activeTool === 'point') {
      if (snapped) { setSelectedId(snapped); return; }
      const point: MathBoardPoint = {
        id: makeMathBoardId('point', objectIdSet(current)),
        kind: 'point',
        label: nextPointLabel(current),
        x: round2(clickX),
        y: round2(clickY),
      };
      const next = { ...current, objects: [...current.objects, point] };
      specRef.current = next;
      commitSpec(next);
      setSelectedId(point.id);
      return;
    }

    const prior = pendingRefsRef.current;
    if (activeTool === 'polygon' && snapped && prior.includes(snapped)) {
      if (snapped === prior[0] && prior.length >= 3) finishPolygonWith(prior);
      return;
    }

    let pointId = snapped;
    let next = current;
    let createdPointId: string | null = null;
    if (!pointId) {
      const point: MathBoardPoint = {
        id: makeMathBoardId('point', objectIdSet(current)),
        kind: 'point',
        label: nextPointLabel(current),
        x: round2(clickX),
        y: round2(clickY),
      };
      pointId = point.id;
      createdPointId = point.id;
      next = { ...current, objects: [...current.objects, point] };
    }

    const refs = [...prior, pointId];
    if (activeTool === 'polygon') {
      pendingRefsRef.current = refs;
      setPendingRefs(refs);
      specRef.current = next;
      if (createdPointId) {
        commitSpec(next);
        setSelectedId(createdPointId);
      }
      return;
    }

    if (refs.length < 2) {
      pendingRefsRef.current = refs;
      setPendingRefs(refs);
      specRef.current = next;
      if (createdPointId) {
        commitSpec(next);
        setSelectedId(createdPointId);
      }
      return;
    }

    pendingRefsRef.current = [];
    setPendingRefs([]);
    const obj = buildShapeObject(activeTool, refs[0], refs[1], next);
    if (!obj) return;
    const finalSpec = { ...next, objects: [...next.objects, obj] };
    specRef.current = finalSpec;
    commitSpec(finalSpec);
    setSelectedId(obj.id);
  }, [commitSpec, finishPolygonWith, snapEnabled]);

  const addFunction = useCallback(() => {
    const current = specRef.current;
    // Canonical labels: existing "f(x)" reserves "f" so we never create a
    // duplicate displayed name; skips reserved/builtin letters like i/x/y.
    const label = nextFunctionLabel(current.objects);
    const obj: MathBoardFunction = {
      id: makeMathBoardId('function', objectIdSet(current)),
      kind: 'function',
      label,
      expr: 'x^2',
      color: 'primary',
      strokeWidth: 2.5,
    };
    const next = { ...current, objects: [...current.objects, obj] };
    specRef.current = next;
    toolRef.current = 'select';
    pendingRefsRef.current = [];
    setTool('select');
    setPendingRefs([]);
    commitSpec(next);
    setSelectedId(obj.id);
    setSidebarTab('algebra');
    maybeOpenSheet();
    showToast(`已添加函数 ${label}(x) = x^2，可在代数区修改表达式`);
  }, [commitSpec, maybeOpenSheet, showToast]);

  const addSlider = useCallback(() => {
    const current = specRef.current;
    const name = nextSliderName(current);
    const obj: MathBoardSlider = {
      id: makeMathBoardId('slider', objectIdSet(current)),
      kind: 'slider',
      name,
      min: 0,
      max: 5,
      step: 0.1,
      value: 1,
      color: 'primary',
    };
    const next = { ...current, objects: [...current.objects, obj] };
    specRef.current = next;
    toolRef.current = 'select';
    pendingRefsRef.current = [];
    setTool('select');
    setPendingRefs([]);
    commitSpec(next);
    setSelectedId(obj.id);
    setSidebarTab('algebra');
    maybeOpenSheet();
    showToast(`已添加滑动条 ${name}（0–5，步长 0.1），可在代数区修改范围与当前值`);
  }, [commitSpec, maybeOpenSheet, showToast]);

  const handleAddEquation = useCallback((raw: string) => {
    const current = specRef.current;
    const result = parseMathBoardEquationInput(raw, current);
    if (!result.ok) return result;
    const merged = [...current.objects];
    for (const nextObj of result.objects) {
      const index = merged.findIndex((o) => o.id === nextObj.id);
      if (index >= 0) merged[index] = nextObj;
      else merged.push(nextObj);
    }
    const next: MathBoardSpec = { ...current, objects: merged };
    specRef.current = next;
    toolRef.current = 'select';
    pendingRefsRef.current = [];
    setTool('select');
    setPendingRefs([]);
    commitSpec(next);
    setSelectedId(result.primaryId);
    setSidebarTab('algebra');
    showToast(result.message);
    return { ok: true as const, message: result.message };
  }, [commitSpec, showToast]);

  const deleteObject = useCallback((id: string) => {
    const current = specRef.current;
    // Cascade delete transitive dependents in one undoable commit (mirrors the
    // Rust mathboard_remove semantics) so no broken references remain.
    const removed = collectMathBoardDeleteIds(current, [id]);
    if (!removed.has(id)) return;
    const next = { ...current, objects: current.objects.filter((o) => !removed.has(o.id)) };
    specRef.current = next;
    pendingRefsRef.current = pendingRefsRef.current.filter((r) => !removed.has(r));
    setPendingRefs(pendingRefsRef.current);
    commitSpec(next);
    setSelectedId((prev) => (prev && removed.has(prev) ? null : prev));
    const dependentCount = removed.size - 1;
    showToast(
      dependentCount > 0
        ? `已删除该对象及 ${dependentCount} 个依赖对象（可撤销）`
        : '已删除对象（可撤销）',
    );
  }, [commitSpec, showToast]);

  const replaceObject = useCallback((nextObj: MathBoardObject) => {
    const current = specRef.current;
    if (!current.objects.some((o) => o.id === nextObj.id)) return;
    const next = { ...current, objects: current.objects.map((o) => (o.id === nextObj.id ? nextObj : o)) };
    specRef.current = next;
    commitSpec(next);
  }, [commitSpec]);

  const handleConstructCreate = useCallback((obj: MathBoardObject) => {
    const current = specRef.current;
    const next = { ...current, objects: [...current.objects, obj] };
    specRef.current = next;
    toolRef.current = 'select';
    pendingRefsRef.current = [];
    setTool('select');
    setPendingRefs([]);
    commitSpec(next);
    setSelectedId(obj.id);
    setConstructOpen(false);
    setSidebarTab('algebra');
    maybeOpenSheet();
  }, [commitSpec, maybeOpenSheet]);

  const loadDemo = useCallback(() => {
    const current = specRef.current;
    const next = createDemoMathBoard(current.title || activeSession?.title || doc.title);
    specRef.current = next;
    toolRef.current = 'select';
    pendingRefsRef.current = [];
    setTool('select');
    setPendingRefs([]);
    commitSpec(next);
    setSelectedId(null);
    setSidebarTab('algebra');
    showToast('已载入示例数学画板（可撤销/重做）');
  }, [activeSession?.title, commitSpec, doc.title, showToast]);

  const clearBoard = useCallback(() => {
    const current = specRef.current;
    if (current.objects.length === 0) return;
    const next = { ...current, objects: [] };
    specRef.current = next;
    pendingRefsRef.current = [];
    setPendingRefs([]);
    commitSpec(next);
    setSelectedId(null);
    setSidebarTab('tools');
    showToast('已清空画板对象（可撤销）');
  }, [commitSpec, showToast]);

  const onPickToolFromSidebar = useCallback((next: MathBoardTool) => {
    switchTool(next);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) setSheetOpen(false);
  }, [switchTool]);

  const onOpenConstructFromSidebar = useCallback((defId?: string) => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) setSheetOpen(false);
    openConstruct(defId ?? 'midpoint');
  }, [openConstruct]);

  const onLoadDemoFromSidebar = useCallback(() => {
    loadDemo();
    if (typeof window !== 'undefined' && window.innerWidth < 1024) setSheetOpen(false);
  }, [loadDemo]);

  const cancelPending = useCallback(() => {
    pendingRefsRef.current = [];
    setPendingRefs([]);
  }, []);

  const finishPendingPolygon = useCallback(() => {
    if (toolRef.current === 'polygon' && pendingRefsRef.current.length >= 3) {
      finishPolygonWith(pendingRefsRef.current);
    }
  }, [finishPolygonWith]);

  const finishPolygonRef = useRef(finishPendingPolygon);
  const cancelPendingRef = useRef(cancelPending);
  finishPolygonRef.current = finishPendingPolygon;
  cancelPendingRef.current = cancelPending;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const editable = Boolean(target && (
        target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' ||
        target.isContentEditable || target.closest?.('[role="menu"],[role="dialog"], [role="menuitem"]')
      ));
      // Undo/redo shortcuts stay available after clicking toolbar buttons (focus on a button).
      if (!editable && (e.ctrlKey || e.metaKey)) {
        const key = e.key.toLowerCase();
        if (key === 'z' && !e.shiftKey) { e.preventDefault(); undoDocument(); return; }
        if ((key === 'z' && e.shiftKey) || key === 'y') { e.preventDefault(); redoDocument(); return; }
      }
      if (editable) return;
      if (target && (target.tagName === 'BUTTON' || target.tagName === 'A')) return;
      if (e.key === 'Escape') {
        if (toolRef.current !== 'select' || pendingRefsRef.current.length > 0) {
          cancelPendingRef.current();
          toolRef.current = 'select';
          // switch tool state via the same setter used by the toolbar
          setTool('select');
        }
      } else if (e.key === 'Enter' && toolRef.current === 'polygon') {
        if (pendingRefsRef.current.length >= 3) {
          e.preventDefault();
          finishPolygonRef.current();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undoDocument, redoDocument]);

  const copyFence = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(serializeMathBoardFence(specRef.current));
      setCopied(true);
      showToast('已复制 ```mathboard Markdown 片段');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast('复制失败：请检查剪贴板权限');
    }
  }, [showToast]);

  const fileBase = useMemo(() => {
    const raw = (spec.title || activeSession?.title || '数学画板').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60);
    return raw || 'mathboard';
  }, [spec.title, activeSession?.title]);

  const handleExportSvg = useCallback(() => {
    try {
      const svg = (is3D ? threeDController?.exportSvg() : canvasRef.current?.exportSvg()) ?? '';
      if (!svg) throw new Error(is3D ? '3D 画布尚未就绪' : '画板尚未就绪');
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
      downloadBlobUrl(`${fileBase}.svg`, url);
      showToast(`已导出 ${fileBase}.svg`);
    } catch (err) {
      showToast(`导出 SVG 失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, [fileBase, showToast, is3D, threeDController]);

  const handleExportPng = useCallback(async () => {
    if (exportingPng) return;
    setExportingPng(true);
    try {
      if (is3D && !threeDController) throw new Error('3D 画布尚未就绪');
      const dataUrl = is3D ? await threeDController?.exportPng(2) : await canvasRef.current?.exportPng(2);
      if (!dataUrl || !dataUrl.startsWith('data:image/png')) throw new Error('导出结果为空');
      downloadBlobUrl(`${fileBase}.png`, dataUrl, false);
      showToast(`已导出 ${fileBase}.png（2× 清晰度）`);
    } catch (err) {
      showToast(`导出 PNG 失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setExportingPng(false);
    }
  }, [exportingPng, fileBase, showToast, is3D, threeDController]);

  const handleInsert = useCallback((target: 'canvas' | 'note' | 'slide') => {
    insertMathBoardIntoCurrentSession(target, specRef.current);
  }, [insertMathBoardIntoCurrentSession]);

  const toggleSnap = useCallback(() => {
    const next = !snapEnabled;
    setSnapEnabled(next);
    try {
      window.localStorage.setItem('jj_mathboard_snap', next ? '1' : '0');
    } catch {
      // localStorage can be unavailable in hardened WebViews
    }
    showToast(
      next
        ? '已开启自动吸附：点/顶点会吸附到最近已有点或网格'
        : '已关闭自动吸附：可自由放置点（不再吸附网格或已有点）',
    );
  }, [showToast, snapEnabled]);

  const closeContextMenu = useCallback(() => setContextMenu(null), []);

  const addPointAtWorld = useCallback((worldX: number, worldY: number) => {
    const current = specRef.current;
    let px = worldX;
    let py = worldY;
    if (snapEnabled) {
      const target = snapMathBoardToGrid(worldX, worldY, current.viewport);
      px = target.x;
      py = target.y;
    }
    // Guard against duplicates: a grid snap (or a direct call) may land exactly
    // on an existing point. Select that point instead of stacking a twin on it.
    const sliderScope: Record<string, number> = {};
    for (const o of current.objects) {
      if (o && o.kind === 'slider' && o.name) sliderScope[o.name] = Number.isFinite(o.value) ? o.value : 0;
    }
    for (const o of current.objects) {
      if (!o || o.kind !== 'point' || o.construct) continue;
      const fx = compileNumericExpression(o.x);
      const fy = compileNumericExpression(o.y);
      if (!fx || !fy) continue;
      const ex = fx(sliderScope);
      const ey = fy(sliderScope);
      if (ex === null || ey === null || !Number.isFinite(ex) || !Number.isFinite(ey)) continue;
      if (Math.abs(ex - px) <= 1e-6 && Math.abs(ey - py) <= 1e-6) {
        pendingRefsRef.current = [];
        setPendingRefs([]);
        setSelectedId(o.id);
        showToast(`此处已有点 ${o.label?.trim() || ''}，已选中该点（未重复添加）`);
        return;
      }
    }
    const point: MathBoardPoint = {
      id: makeMathBoardId('point', objectIdSet(current)),
      kind: 'point',
      label: nextPointLabel(current),
      x: round2(px),
      y: round2(py),
    };
    const next = { ...current, objects: [...current.objects, point] };
    specRef.current = next;
    pendingRefsRef.current = [];
    setPendingRefs([]);
    commitSpec(next);
    setSelectedId(point.id);
    showToast(`已添加点 ${point.label ?? ''}（${point.x}, ${point.y}）`);
  }, [commitSpec, showToast, snapEnabled]);

  const handleCanvasContextMenu = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (is3D) return;
    event.preventDefault();
    event.stopPropagation();
    const handle = canvasRef.current?.getHandle();
    const preview = handle?.getSnapPreviewAtClientPoint(event.clientX, event.clientY) ?? null;
    // A snap-preview point inside the magnet radius must open that point's
    // object menu (clicking/pressing there also targets the existing point),
    // never the canvas "add point here" menu that would duplicate it.
    const snapPointId = preview?.kind === 'point' && preview.pointId &&
      specRef.current.objects.some((o) => o.id === preview.pointId)
      ? preview.pointId
      : null;
    const objectId = snapPointId ?? handle?.getObjectIdAtClientPoint(event.clientX, event.clientY) ?? null;
    let worldX: number | null = null;
    let worldY: number | null = null;
    if (!objectId && preview) {
      worldX = preview.x;
      worldY = preview.y;
    } else if (!objectId) {
      try {
        const coords = handle?.getBoard()?.getUsrCoordsOfMouse?.({
          clientX: event.clientX,
          clientY: event.clientY,
        }) as number[] | undefined;
        if (Array.isArray(coords)) {
          const x = Number(coords[0]);
          const y = Number(coords[1]);
          if (Number.isFinite(x) && Number.isFinite(y)) {
            worldX = x;
            worldY = y;
          }
        }
      } catch { /* fall back to a menu without world coordinates */ }
    }
    if (objectId) setSelectedId(objectId);
    setContextMenu({
      clientX: event.clientX,
      clientY: event.clientY,
      objectId,
      worldX,
      worldY,
    });
  }, [is3D]);

  useEffect(() => {
    if (is3D) setContextMenu(null);
  }, [is3D]);

  const handleCanvasPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    surfacePointerButtonRef.current = event.button;
    draggingFreePointRef.current = false;
    if (is3D || event.button !== 0 || toolRef.current !== 'select') return;
    const handle = canvasRef.current?.getHandle();
    const hitId = handle?.getObjectIdAtClientPoint(event.clientX, event.clientY);
    if (!hitId) return;
    const hit = specRef.current.objects.find((o) => o.id === hitId);
    // Grid snapping is applied when a free point is dragged and released.
    // Show the preview only when this drag actually targets such a point.
    if (
      hit?.kind === 'point' &&
      !hit.construct &&
      hit.fixed !== true &&
      !/[A-Za-z_]/.test(String(hit.x ?? '')) &&
      !/[A-Za-z_]/.test(String(hit.y ?? ''))
    ) {
      draggingFreePointRef.current = true;
    }
  }, [is3D]);

  const handleCanvasPointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (is3D) return;
    const handle = canvasRef.current?.getHandle();
    if (!handle) return;
    const activeTool = toolRef.current;
    // draggingFreePointRef is set on pointer-down capture and cleared on
    // pointer-up/leave; React's synthetic pointermove `buttons` can be 0 in
    // WebViews, so don't rely on it for this check.
    const dragPreview = activeTool === 'select' && draggingFreePointRef.current;
    if (activeTool === 'select' && !dragPreview) {
      setSnapPreview((prev) => (prev ? null : prev));
      return;
    }
    const preview = handle.getSnapPreviewAtClientPoint(event.clientX, event.clientY, {
      ignoreNearPoint: dragPreview,
    });
    if (!preview) {
      setSnapPreview((prev) => (prev ? null : prev));
      return;
    }
    const shellRect = event.currentTarget.getBoundingClientRect();
    const targetObject = preview.pointId
      ? specRef.current.objects.find((o) => o.id === preview.pointId)
      : undefined;
    const label =
      preview.kind === 'point'
        ? `吸附 · ${targetObject?.label?.trim() || '已有点'}`
        : dragPreview
          ? '松手吸附到网格'
          : '吸附到网格';
    const next = {
      left: preview.clientX - shellRect.left,
      top: preview.clientY - shellRect.top,
      kind: preview.kind,
      label,
    };
    setSnapPreview((prev) =>
      prev && prev.left === next.left && prev.top === next.top && prev.label === next.label
        ? prev
        : next,
    );
  }, [is3D]);

  const clearSnapPreview = useCallback(() => {
    draggingFreePointRef.current = false;
    setSnapPreview((prev) => (prev ? null : prev));
  }, []);

  useEffect(() => {
    if (!snapEnabled || is3D || tool === 'select') {
      draggingFreePointRef.current = false;
      setSnapPreview((prev) => (prev ? null : prev));
    }
  }, [snapEnabled, is3D, tool]);

  const handleDimensionChange = useCallback(
    (next: MathBoardDimension) => {
      setDimension(next);
      if (threeDView) {
        const current = specRef.current;
        updateMathBoard({
          ...current,
          mode: next,
          ...(next === '3d' && !current.scene3d
            ? { scene3d: createEmptyMathBoard3DScene() }
            : {}),
        });
      }
    },
    [threeDView, updateMathBoard],
  );

  useEffect(() => {
    if (!threeDView) return;
    const next: MathBoardDimension = spec.mode === '3d' ? '3d' : '2d';
    setDimension((cur) => (cur === next ? cur : next));
  }, [spec.mode, threeDView]);

  let toolHint = '';
  if (tool === 'select') {
    toolHint = '拖动自由点或滑动条 · 拖动空白平移 · 滚轮缩放 · 点击对象选中';
  } else if (tool === 'point') {
    toolHint = '点击画板放置自由点（点击已有点可选中它）';
  } else if (tool === 'polygon') {
    toolHint = pendingRefs.length === 0
      ? '依次点击至少 3 个顶点（点击空白会自动创建点）'
      : pendingRefs.length < 3
        ? `已选 ${pendingRefs.length} 个顶点，继续点击（至少 3 个）`
        : `已选 ${pendingRefs.length} 个顶点 · 再次点击第一个顶点、按 Enter 或点下方「完成多边形」`;
  } else {
    const labels = TWO_POINT_LABELS[tool] ?? ['点', '点'];
    toolHint = pendingRefs.length === 0
      ? `点击空白或已有点作为${labels[0]}，再点第二个点作为${labels[1]}`
      : `已选${labels[0]} · 请点击第二个点（${labels[1]}）`;
  }

  const title = spec.title?.trim() || activeSession?.title || '数学画板';
  const isEmpty = spec.objects.length === 0;

  return (
    <div
      className="no-print relative w-full h-full min-h-0 flex flex-col bg-[var(--md-sys-color-surface)] text-[var(--md-sys-color-on-surface)] overflow-hidden"
      data-mathboard-view=""
      data-mb-tool-active={tool}
      data-mb-dimension={is3D ? '3d' : '2d'}
    >
      {/* Header: title, 2D/3D switch, undo/redo, zoom, export + insert (no tool rows) */}
      <div
        className="shrink-0 px-3 md:px-4 pt-3 pb-2 space-y-2 border-b border-[var(--md-sys-color-outline-variant)]/60"
        data-testid="mb-header"
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 min-w-0">
          <div className="w-9 h-9 rounded-2xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] flex items-center justify-center shrink-0">
            <DraftingCompass className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <h2 className="text-sm md:text-jj-15 font-semibold truncate" title={title}>{title}</h2>
              <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-full text-jj-10 font-medium bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)] shrink-0">
                数学画板 · {is3D ? '3D' : '2D'}
              </span>
            </div>
            <p className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] truncate">
              {is3D
                ? 'SVG 透视投影 + mathjs 数值曲面 · 无脚本 / 无 CAS · 每个对象都可编辑、撤销与导出'
                : 'JSXGraph 交互几何 + mathjs 数值函数 · 无脚本 / 无 CAS · 每个对象都可编辑、撤销与导出'}
            </p>
          </div>

          <div className="flex items-center gap-1 flex-wrap justify-end ml-auto">
            {!is3D && (
              <button
                type="button"
                data-testid="mb-open-sidebar"
                onClick={() => setSheetOpen(true)}
                title="打开工具与代数区"
                className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-jj-11-5 font-medium border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors"
              >
                <PanelLeftOpen className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">工具 / 代数区</span>
              </button>
            )}
            <MathBoardModeSwitch
              mode={dimension}
              onChange={handleDimensionChange}
              enable3d={Boolean(threeDView)}
            />
            <button
              type="button" data-testid="mb-undo" disabled={!canUndo} onClick={undoDocument} title="撤销 (Ctrl+Z)"
              className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button" data-testid="mb-redo" disabled={!canRedo} onClick={redoDocument} title="重做 (Ctrl+Y / Ctrl+Shift+Z)"
              className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <Redo2 className="w-4 h-4" />
            </button>
            <div className="w-px h-5 bg-[var(--md-sys-color-outline-variant)] mx-0.5" />
            <button
              type="button"
              data-testid="mb-zoom-out"
              onClick={() => (is3D ? threeDController?.zoomBy(0.8) : canvasRef.current?.zoomBy(1.25))}
              title={is3D ? '缩小 3D 视图' : '缩小画板'}
              className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              data-testid="mb-zoom-reset"
              onClick={() => (is3D ? threeDController?.resetView() : canvasRef.current?.zoomReset())}
              title={is3D ? '重置 3D 视角（方位角 / 俯仰角 / 缩放）' : '复位到画板默认视口'}
              className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
            >
              <Maximize className="w-4 h-4" />
            </button>
            <button
              type="button"
              data-testid="mb-zoom-in"
              onClick={() => (is3D ? threeDController?.zoomBy(1.25) : canvasRef.current?.zoomBy(0.8))}
              title={is3D ? '放大 3D 视图' : '放大画板'}
              className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <button
              type="button"
              data-testid="mb-zoom-fit"
              onClick={() => (is3D ? threeDController?.resetView() : canvasRef.current?.zoomFit())}
              title={is3D ? '重置 3D 视角以适配场景' : '缩放至适配全部对象'}
              className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <div className="w-px h-5 bg-[var(--md-sys-color-outline-variant)] mx-0.5" />
            <button
              type="button"
              data-testid="mb-export-svg"
              onClick={handleExportSvg}
              title={is3D ? '导出当前 3D 视图为独立 SVG（含背景、坐标轴、标签与对象）' : '导出当前画板为独立 SVG（保留背景）'}
              className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-jj-11-5 font-medium border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>SVG</span>
            </button>
            <button
              type="button"
              data-testid="mb-export-png"
              onClick={() => void handleExportPng()}
              disabled={exportingPng}
              title={is3D ? '导出当前 3D 视图为 PNG（2× 清晰度）' : '导出当前画板为 PNG（2× 清晰度）'}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-jj-11-5 font-medium border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors disabled:opacity-50"
            >
              {exportingPng ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>PNG</span>
            </button>

            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  data-testid="mb-insert-trigger"
                  title="把当前画板以 ```mathboard 片段插入画布 / 笔记 / Slide"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-jj-11-5 font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 transition-opacity"
                >
                  <FolderInput className="w-3.5 h-3.5" />
                  <span>插入</span>
                  <ChevronDown className="w-3 h-3" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  sideOffset={8}
                  className="z-[60] w-64 p-1.5 rounded-2xl bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl text-xs"
                >
                  <DropdownMenu.Label className="px-3 py-1.5 text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">
                    将{is3D ? ' 3D ' : ' '}画板快照插入当前会话
                  </DropdownMenu.Label>
                  <DropdownMenu.Item
                    data-testid="mb-insert-canvas"
                    onSelect={() => handleInsert('canvas')}
                    className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2"
                  >
                    <LayoutGrid className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
                    <span>画布 · 新增笔记卡</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    data-testid="mb-insert-note"
                    onSelect={() => handleInsert('note')}
                    className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2"
                  >
                    <NotebookPen className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)]" />
                    <span>Markdown 笔记 · 追加片段</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    data-testid="mb-insert-slide"
                    onSelect={() => handleInsert('slide')}
                    className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2"
                  >
                    <Presentation className="w-3.5 h-3.5 text-jj-amber" />
                    <span>Slide · 新增一页</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Separator className="my-1 h-px bg-[var(--md-sys-color-outline-variant)]" />
                  <DropdownMenu.Item
                    data-testid="mb-copy-fence"
                    onSelect={() => void copyFence()}
                    className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-[var(--md-sys-color-mastery)]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? '已复制 Markdown 片段' : '复制 Markdown 片段'}</span>
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>

            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  data-testid="mb-more-trigger"
                  title="更多画板操作"
                  className="p-2 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors text-[var(--md-sys-color-on-surface-variant)]"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  sideOffset={8}
                  className="z-[60] w-52 p-1.5 rounded-2xl bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl text-xs"
                >
                  <DropdownMenu.Item
                    data-testid="mb-load-demo"
                    onSelect={() => (is3D ? threeDController?.loadDemo() : loadDemo())}
                    className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{is3D ? '载入示例 3D 场景' : '载入示例画板'}</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    data-testid="mb-clear"
                    disabled={is3D ? threeDObjectCount === 0 : isEmpty}
                    onSelect={() => (is3D ? threeDController?.clearObjects() : clearBoard())}
                    className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{is3D ? '清空 3D 场景对象' : '清空画板对象'}</span>
                  </DropdownMenu.Item>
                  {!is3D && (
                    <DropdownMenu.Item
                      data-testid="mb-toggle-snap"
                      onSelect={toggleSnap}
                      className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2"
                    >
                      <Check className={`w-3.5 h-3.5 ${snapEnabled ? 'text-[var(--md-sys-color-primary)]' : 'opacity-35'}`} />
                      <span>自动吸附：{snapEnabled ? '开' : '关'}</span>
                    </DropdownMenu.Item>
                  )}
                  <DropdownMenu.Separator className="my-1 h-px bg-[var(--md-sys-color-outline-variant)]" />
                  <DropdownMenu.Item
                    onSelect={handleExportSvg}
                    className="sm:hidden px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>导出 SVG</span>
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
        </div>

        {stepMode && (
          <div
            data-testid="mb-step-context"
            className="flex items-center gap-2 px-3 py-1.5 rounded-2xl bg-[var(--md-sys-color-tertiary-container)]/55 border border-[var(--md-sys-color-tertiary)]/30 text-jj-11 min-w-0"
          >
            <span className="px-2 py-0.5 rounded-full bg-[var(--md-sys-color-tertiary)] text-jj-amber-ink font-semibold shrink-0">
              Step {Math.max(1, activeStepIndex)}
            </span>
            <span className="truncate text-[var(--md-sys-color-on-surface)]" title={activeStep?.summary || focusBubble || ''}>
              {activeStep?.summary || focusBubble || '等待 AI 在本步数学画板上做出一处构造或标注…'}
            </span>
          </div>
        )}
      </div>

      {/* Workspace: left 代数区 + center board canvas */}
      <div
        className={`flex-1 min-h-0 gap-3 p-3 md:p-4 ${is3D ? 'hidden' : 'flex'}`}
        data-testid="mb-workspace"
      >
        <aside
          className="hidden lg:flex relative z-30 w-[356px] xl:w-[372px] shrink-0 rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] overflow-hidden min-h-0 shadow-sm"
          data-testid="mb-sidebar"
        >
          <SidebarRail tab={sidebarTab} onTab={setSidebarTab} objectCount={spec.objects.length} />
          <div className="flex-1 min-w-0 flex flex-col min-h-0" data-testid="mb-sidebar-content">
            {sidebarTab === 'algebra' ? (
              <Inspector
                spec={spec}
                selectedId={selectedId}
                warnings={warnings}
                issues={issues}
                onSelect={setSelectedId}
                onReplace={replaceObject}
                onDelete={deleteObject}
                onAddEquation={handleAddEquation}
                onOpenConstruct={() => openConstruct('midpoint')}
              />
            ) : (
              <ToolsPanel
                tool={tool}
                canClear={!isEmpty}
                onPickTool={onPickToolFromSidebar}
                onOpenConstruct={onOpenConstructFromSidebar}
                onAddFunction={addFunction}
                onAddSlider={addSlider}
                onLoadDemo={onLoadDemoFromSidebar}
                onClear={clearBoard}
              />
            )}
          </div>
        </aside>
        <div
          className="relative flex-1 min-w-0 min-h-[260px] rounded-3xl border border-[var(--md-sys-color-outline-variant)] overflow-hidden bg-[var(--md-sys-color-surface-container-lowest)] shadow-sm"
          data-testid="mb-canvas-shell"
          onPointerDownCapture={handleCanvasPointerDown}
          onPointerMoveCapture={handleCanvasPointerMove}
          onPointerLeave={clearSnapPreview}
          onPointerUpCapture={clearSnapPreview}
          onPointerCancelCapture={clearSnapPreview}
          onContextMenu={handleCanvasContextMenu}
        >
          <MathBoardCanvas
            ref={canvasRef}
            spec={spec}
            onChange={handleEngineChange}
            selectedId={selectedId}
            onSelect={handleSelect}
            focusObjectId={focusId}
            tool={tool}
            snapEnabled={snapEnabled}
            onSurfaceClick={handleSurfaceClick}
            onWarnings={setWarnings}
          />

          {snapPreview && (
            <div
              data-testid="mb-snap-indicator"
              data-mb-snap-kind={snapPreview.kind}
              aria-hidden="true"
              className="pointer-events-none absolute z-20"
              style={{ left: snapPreview.left, top: snapPreview.top }}
            >
              <span className="absolute -left-2 -top-2 block h-4 w-4 rounded-full border-2 border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary)]/25" />
              <span className="absolute left-3 top-[-9px] whitespace-nowrap rounded-full border border-[var(--md-sys-color-primary)]/40 bg-[var(--md-sys-color-surface-container-high)] px-2 py-0.5 text-jj-9-5 font-medium text-[var(--md-sys-color-on-surface)] shadow-sm">
                {snapPreview.label}
              </span>
            </div>
          )}

          {/* Tool hint overlay (never blocks the board) */}
          <div className="absolute top-2 left-2 right-2 z-10 flex items-start justify-between gap-2 pointer-events-none">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-jj-11 bg-[var(--md-sys-color-surface-container-low)]/92 backdrop-blur-md border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)] shadow-sm max-w-full">
              <DraftingCompass className="w-3 h-3 shrink-0 text-[var(--md-sys-color-primary)]" />
              <span className="truncate" data-testid="mb-tool-hint">{toolHint}</span>
            </div>
            {warnings.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (typeof window !== 'undefined' && window.innerWidth < 1024) setSheetOpen(true);
                  else setSidebarTab('algebra');
                }}
                title={warnings.map((w) => w.message).join('\n')}
                className="pointer-events-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-jj-11 bg-jj-pink/10 text-[var(--md-sys-color-on-surface)] border border-jj-pink/40 shadow-sm shrink-0"
              >
                <AlertTriangle className="w-3 h-3 text-jj-pink" />
                <span>{warnings.length} 个对象无法绘制</span>
              </button>
            )}
          </div>

          {/* Empty-state quick actions */}
          {isEmpty && (
            <div className="absolute inset-0 z-10 pointer-events-none flex items-center justify-center p-4" data-testid="mb-empty">
              <div className="pointer-events-auto max-w-sm w-full rounded-3xl bg-[var(--md-sys-color-surface-container-low)]/95 backdrop-blur-md border border-[var(--md-sys-color-outline-variant)] shadow-xl p-5 text-center space-y-3">
                <div className="mx-auto w-12 h-12 rounded-2xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] flex items-center justify-center">
                  <DraftingCompass className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold">开始你的第一幅数学作图</h3>
                  <p className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
                    在「工具」标签页选择「基本对象 / 构造 / 函数与曲线 / 度量」中的工具，然后点击画板作图；窄屏可点顶部的「工具 / 代数区」打开工具与代数区；也可以先载入一块示例画板看看效果。「代数区」会同步列出每个对象的坐标、方程与定义式。
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    data-testid="mb-empty-demo"
                    onClick={loadDemo}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    载入示例画板
                  </button>
                  <button
                    type="button"
                    onClick={() => switchTool('point')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                  >
                    <CircleDot className="w-3.5 h-3.5" />
                    放置一个点
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Polygon / pending completion chip */}
          {tool === 'polygon' && pendingRefs.length >= 3 && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container-low)]/95 backdrop-blur-md border border-[var(--md-sys-color-outline-variant)] shadow-xl">
              <button
                type="button"
                data-testid="mb-finish-polygon"
                onClick={finishPendingPolygon}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90"
              >
                <Check className="w-3.5 h-3.5" />
                完成多边形（{pendingRefs.length} 个顶点）
              </button>
              <button
                type="button"
                onClick={cancelPending}
                className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                title="取消本次多边形"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

      </div>

      {threeDView && (
        <MathBoard3DBridgeContext.Provider value={setThreeDController}>
          <div
            className={`flex-1 min-h-0 overflow-hidden ${is3D ? 'flex flex-col' : 'hidden'}`}
            data-testid="mb-3d-workspace"
          >
            {threeDView}
          </div>
        </MathBoard3DBridgeContext.Provider>
      )}

      {/* Mobile/tablet 代数区 bottom sheet */}
      {sheetOpen && (
        <div
          className="no-print lg:hidden fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end"
          data-testid="mb-panel-overlay"
          onClick={() => setSheetOpen(false)}
          role="presentation"
        >
          <div
            className="w-full h-[86dvh] max-h-[86dvh] rounded-t-3xl bg-[var(--md-sys-color-surface-container-low)] border-t border-[var(--md-sys-color-outline-variant)] shadow-2xl flex flex-col overflow-hidden"
            data-testid="mb-algebra-sheet"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pt-2 pb-1 shrink-0 flex justify-center">
              <span className="w-10 h-1 rounded-full bg-[var(--md-sys-color-outline-variant)]" />
            </div>
            <div className="flex flex-1 min-h-0">
              <SidebarRail tab={sidebarTab} onTab={setSidebarTab} objectCount={spec.objects.length} />
              <div className="flex-1 min-w-0 flex flex-col min-h-0">
                {sidebarTab === 'algebra' ? (
                  <Inspector
                    spec={spec}
                    selectedId={selectedId}
                    warnings={warnings}
                    issues={issues}
                    onSelect={setSelectedId}
                    onReplace={replaceObject}
                    onDelete={deleteObject}
                    onAddEquation={handleAddEquation}
                    onOpenConstruct={() => { setSheetOpen(false); openConstruct('midpoint'); }}
                    onClose={() => setSheetOpen(false)}
                  />
                ) : (
                  <ToolsPanel
                    tool={tool}
                    canClear={!isEmpty}
                    onPickTool={onPickToolFromSidebar}
                    onOpenConstruct={onOpenConstructFromSidebar}
                    onAddFunction={addFunction}
                    onAddSlider={addSlider}
                    onLoadDemo={onLoadDemoFromSidebar}
                    onClear={clearBoard}
                    onClose={() => setSheetOpen(false)}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {constructOpen && (
        <ConstructDialog
          spec={spec}
          initialDefId={constructPreset}
          onClose={() => setConstructOpen(false)}
          onCreate={handleConstructCreate}
        />
      )}

      {contextMenu && !is3D && (
        <MathBoardContextMenu
          menu={contextMenu}
          spec={spec}
          colorOptions={MATHBOARD_COLOR_OPTIONS}
          snapEnabled={snapEnabled}
          onClose={closeContextMenu}
          onEditObject={(id) => {
            setSelectedId(id);
            setSidebarTab('algebra');
            maybeOpenSheet();
          }}
          onSetObjectColor={(id, color) => {
            const target = specRef.current.objects.find((o) => o.id === id);
            if (target) replaceObject({ ...target, color });
          }}
          onToggleHidden={(id) => {
            const target = specRef.current.objects.find((o) => o.id === id);
            if (target) replaceObject({ ...target, hidden: !target.hidden });
          }}
          onDelete={deleteObject}
          onAddPointAt={addPointAtWorld}
          onAddFunction={addFunction}
          onAddSlider={addSlider}
          onToggleSnap={toggleSnap}
          onResetView={() => canvasRef.current?.zoomReset()}
          onFitView={() => canvasRef.current?.zoomFit()}
          onLoadDemo={loadDemo}
          onClear={clearBoard}
        />
      )}
      {showExplanationCompanion && (
        <div
          className={`no-print pointer-events-none absolute z-30 transition-all duration-500 ${
            stepMode ? 'bottom-24 right-3 md:right-10' : 'bottom-6 right-3 md:right-10'
          }`}
          data-testid="mb-companion"
        >
          <CompanionAvatar
            pose={focusPose}
            isThinking={isThinking}
            bubble={focusBubble}
            onOpenDrawer={() => setChatDrawerOpen(true)}
            size={stepMode ? 'lg' : 'md'}
          />
        </div>
      )}
    </div>
  );
};

export default MathBoardView;
