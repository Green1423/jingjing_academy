import React from 'react';
import { analysisTools } from './MathBoardConstructions';
import {
  FunctionSquare, ChartSpline, ArrowRightToLine, Axis3D, BetweenHorizontalStart, ChartNoAxesCombined, CircleDashed, Crosshair,
  Diameter, FlipHorizontal2, GitMerge, MoveDiagonal, Proportions, Ruler, SquareDashed, Tangent,
  Circle as CircleIcon,
  CircleDot,
  DraftingCompass,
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
import {
  MathBoardSidebarRail,
  type MathBoardSidebarTab,
} from './MathBoardWorkspaceShell';

import { MathBoardToolGroup, type BoardToolButton } from './MathBoardToolGroup';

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

/** GeoGebra-like grouped tool definitions (click-to-pick tools). */
export const QUICK_CONSTRUCT_TOOLS: { id: string; label: string; icon: IconComponent }[] = [
  { id: 'midpoint', icon: Diameter, label: '中点' },
  { id: 'intersection', icon: GitMerge, label: '交点' },
  { id: 'perpendicularFoot', icon: BetweenHorizontalStart, label: '垂足' },
  { id: 'circumcenter', icon: Crosshair, label: '外心' },
  { id: 'perpendicular', icon: Axis3D, label: '垂线' },
  { id: 'parallel', icon: MoveDiagonal, label: '平行线' },
  { id: 'perpendicularBisector', icon: FlipHorizontal2, label: '中垂线' },
  { id: 'angleBisector', icon: Tangent, label: '角平分线' },
];

export const QUICK_MEASURE_TOOLS: { id: string; label: string; icon: IconComponent }[] = [
  { id: 'distance', icon: Ruler, label: '距离' },
  { id: 'slope', icon: ChartNoAxesCombined, label: '斜率' },
  { id: 'area', icon: SquareDashed, label: '面积' },
  { id: 'angle', icon: Proportions, label: '角度' },
];

export type SidebarTab = MathBoardSidebarTab;

/** Narrow vertical rail with three sibling tabs: 代数区, 工具 and 滑动条. */
export const SidebarRail: React.FC<{
  tab: SidebarTab;
  onTab: (tab: SidebarTab) => void;
  objectCount: number;
  sliderCount: number;
  panelId: string;
  collapsed?: boolean;
}> = (props) => <MathBoardSidebarRail dimension="2d" {...props} />;

/** 工具 tab content: vertically scrolling, grouped tool palette inside the sidebar. */
export const ToolsPanel: React.FC<{
  tool: MathBoardTool;
  activePick?: string;
  canClear: boolean;
  complex?: boolean;
  onComplexOperation?: (operation: string) => void;
  onPickTool: (tool: MathBoardTool) => void;
  onOpenConstruct: (defId?: string) => void;
  onAddFunction: () => void;
  onAddSlider: () => void;
  onClear: () => void;
  onClose?: () => void;
}> = ({ tool, activePick, complex, onComplexOperation, canClear, onPickTool, onOpenConstruct, onAddFunction, onAddSlider, onClear, onClose }) => {
  const geometry = (...ids: MathBoardTool[]): BoardToolButton[] => TOOLS.filter(t => ids.includes(t.id)).map(t => ({
    label: t.id === 'point' && complex ? '复数点' : t.label,
    tool: t.id, icon: t.icon, active: t.id === tool,
    run: () => onPickTool(tool === t.id ? 'select' : t.id),
  }));
  const construct = (choices: typeof QUICK_CONSTRUCT_TOOLS) => choices.map(t => ({
    label: t.label, icon: t.icon, construct: t.id, active: activePick === t.id, run: () => onOpenConstruct(t.id),
  }));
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
            className="jj-btn-sm jj-btn-icon p-1 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4" data-testid="mb-tool-groups">
        <MathBoardToolGroup id="basic" title="基本工具" tools={[
          ...geometry('select', 'point'),
          { label: '滑动条', icon: SlidersHorizontal, testId: 'mb-add-slider', run: onAddSlider },
          { label: '函数', icon: Sigma, testId: 'mb-add-function', run: onAddFunction },
        ]} />
        {complex && onComplexOperation && (
          <MathBoardToolGroup id="complex" title="复数运算" tools={[
            { label: '共轭', icon: FlipHorizontal2, run: () => onComplexOperation('conj') },
            { label: '模', icon: Ruler, run: () => onComplexOperation('abs') },
            { label: '辐角', icon: CircleDashed, run: () => onComplexOperation('arg') },
            { label: '乘以 i', icon: Axis3D, run: () => onComplexOperation('rotate') },
          ]} />
        )}
        <MathBoardToolGroup id="points" title="点" tools={construct(QUICK_CONSTRUCT_TOOLS.slice(0, 4))} />
        <MathBoardToolGroup id="lines" title="直线与向量" tools={geometry('segment','line','ray','vector')} />
        <MathBoardToolGroup id="construct" title="作图" tools={construct(QUICK_CONSTRUCT_TOOLS.slice(4))} />
        {!complex && <MathBoardToolGroup id="analysis" title="函数与微积分" tools={analysisTools.map(t => ({
          label: t.label, icon: t.id === 'Tangent' ? Tangent : t.id === 'Limit' ? ArrowRightToLine
            : t.id === 'Derivative' ? FunctionSquare : t.id === 'Root' ? Crosshair : ChartSpline,
          testId: 'mb-analysis-' + t.id, active: activePick === t.id,
          hint: t.label + ' · 依次点选' + t.steps.join('、'), run: () => onOpenConstruct(t.id),
        }))} />}
        <MathBoardToolGroup id="shapes" title="圆与多边形" tools={geometry('circle','polygon')} />
        <MathBoardToolGroup id="measure" title="度量" tools={construct(QUICK_MEASURE_TOOLS)} />
        <MathBoardToolGroup id="edit" title="编辑" tools={[
          { label: '清空对象', icon: Trash2, testId: 'mb-tools-clear', run: onClear, disabled: !canClear },
        ]} />
        <p className="text-jj-10 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
          根据画板上方提示依次点选对象，也可在代数区点选。按 Esc 或点取消退出当前工具。
        </p>
      </div>
    </div>
  );
};
