import React from 'react';
import {
  Circle as CircleIcon,
  CircleDot,
  DraftingCompass,
  ListTree,
  Minus,
  MousePointer2,
  MoveRight,
  MoveUpRight,
  Pentagon,
  Sigma,
  Slash,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type { MathBoardColor } from '@/types/mathboard';
import type { MathBoardTool } from '@/utils/mathboard/engine';
import { MATHBOARD_COLORS, MATHBOARD_COLOR_LABELS } from '@/utils/mathboard/spec';

type IconComponent = React.ComponentType<{ className?: string }>;

export const TOOLS: { id: MathBoardTool; label: string; icon: IconComponent }[] = [
  { id: 'select', label: '选择', icon: MousePointer2 },
  { id: 'point', label: '点', icon: CircleDot },
  { id: 'segment', label: '线段', icon: Minus },
  { id: 'line', label: '直线', icon: Slash },
  { id: 'ray', label: '射线', icon: MoveUpRight },
  { id: 'vector', label: '向量', icon: MoveRight },
  { id: 'circle', label: '圆', icon: CircleIcon },
  { id: 'polygon', label: '多边形', icon: Pentagon },
];

export const COLOR_DOT_CLASS: Record<MathBoardColor, string> = {
  primary: 'bg-[var(--md-sys-color-primary)]',
  secondary: 'bg-jj-amber',
  tertiary: 'bg-[var(--md-sys-color-tertiary)]',
  error: 'bg-jj-pink',
  muted: 'bg-[var(--md-sys-color-on-surface-variant)]',
};
export const MATHBOARD_COLOR_OPTIONS = MATHBOARD_COLORS.map((value) => ({
  value,
  label: MATHBOARD_COLOR_LABELS[value],
  dotClass: COLOR_DOT_CLASS[value],
}));

/** GeoGebra-like grouped tool definitions (quick-open entries for the construct dialog). */
export const QUICK_CONSTRUCT_TOOLS: { id: string; label: string }[] = [
  { id: 'midpoint', label: '中点' },
  { id: 'intersection', label: '交点' },
  { id: 'perpendicularFoot', label: '垂足' },
  { id: 'circumcenter', label: '外心' },
  { id: 'perpendicular', label: '垂线' },
  { id: 'parallel', label: '平行线' },
  { id: 'perpendicularBisector', label: '中垂线' },
  { id: 'angleBisector', label: '角平分线' },
];

export const QUICK_MEASURE_TOOLS: { id: string; label: string }[] = [
  { id: 'distance', label: '距离' },
  { id: 'slope', label: '斜率' },
  { id: 'area', label: '面积' },
  { id: 'angle', label: '角度' },
];

export type SidebarTab = 'algebra' | 'tools' | 'sliders';

/** Narrow vertical rail with three sibling tabs: 代数区, 工具 and 滑动条. */
export const SidebarRail: React.FC<{
  tab: SidebarTab;
  onTab: (tab: SidebarTab) => void;
  objectCount: number;
  sliderCount: number;
  collapsed?: boolean;
}> = ({ tab, onTab, objectCount, sliderCount, collapsed = false }) => {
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
        aria-expanded={!collapsed}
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
        aria-expanded={!collapsed}
        title="工具：基本对象、构造、函数与曲线、度量"
        onClick={() => onTab('tools')}
        className={tabClass(tab === 'tools')}
      >
        <DraftingCompass className="w-4 h-4" />
        <span>工具</span>
      </button>
      <button
        type="button"
        role="tab"
        data-testid="mb-side-tab-sliders"
        data-mb-side-tab="sliders"
        aria-selected={tab === 'sliders'}
        aria-expanded={!collapsed}
        title="滑动条：集中调整参数当前值"
        onClick={() => onTab('sliders')}
        className={tabClass(tab === 'sliders')}
      >
        <SlidersHorizontal className="w-4 h-4" />
        <span>滑动条</span>
        <span
          className={`px-1.5 py-px rounded-full text-jj-9-5 tabular-nums ${
            tab === 'sliders'
              ? 'bg-[var(--md-sys-color-on-primary)]/15'
              : 'bg-[var(--md-sys-color-surface-container-high)]'
          }`}
        >
          {sliderCount}
        </span>
      </button>
    </div>
  );
};

/** 工具 tab content: vertically scrolling, grouped tool palette inside the sidebar. */
export const ToolsPanel: React.FC<{
  tool: MathBoardTool;
  canClear: boolean;
  onPickTool: (tool: MathBoardTool) => void;
  onOpenConstruct: (defId?: string) => void;
  onAddFunction: () => void;
  onAddSlider: () => void;
  onClear: () => void;
  onClose?: () => void;
}> = ({ tool, canClear, onPickTool, onOpenConstruct, onAddFunction, onAddSlider, onClear, onClose }) => {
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
          <div className="grid grid-cols-1 gap-1.5">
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
            选择工具后在画板上操作：基本对象依次点击（点击空白会自动创建点）；函数添加到代数区，滑动条默认放到图上、可收回，也可在滑动条栏输入当前值；构造与度量在弹窗里选择引用对象。按 Esc 取消当前工具。
          </p>
        </section>
      </div>
    </div>
  );
};
