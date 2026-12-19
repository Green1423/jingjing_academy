import type { FC } from 'react';
import {
  AlertTriangle,
  Boxes,
  Eraser,
  EyeOff,
  Info,
  ListTree,
  Plus,
  Sigma,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type { MathBoard3DObject, MathBoard3DScene, MathBoard3DSlider } from '@/types/mathboard3d';
import type { MathBoard3DIssue } from '@/utils/mathboard3d/render';
import {
  MATHBOARD3D_COLOR_LABELS,
  MATHBOARD3D_KIND_LABELS,
  defaultMathBoard3DColor,
  describeMathBoard3DObject,
  objectDisplayName,
  type MathBoard3DObjectKind,
} from '@/utils/mathboard3d/scene';
import { KIND_ICONS, SOLID_TOOLS, SURFACE_TOOL, colorVar } from './MathBoard3DControls';
import { AlgebraObjectRow } from '@/components/mathboard/AlgebraObjectRow';
import { MathBoardAlgebraInput, type MathBoardAlgebraSubmitResult } from '@/components/mathboard/MathBoardAlgebraInput';
import { ObjectEditor } from './MathBoard3DObjectEditor';

export type SidebarTab = 'algebra' | 'tools' | 'sliders';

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
  onAddExpression: (raw: string) => MathBoardAlgebraSubmitResult;
}

const AlgebraPanel: FC<AlgebraPanelProps> = ({
  scene, issues, selectedId, onSelect, onCycleColor, onToggleHidden, onDelete, onReplace, onAddExpression,
}) => {
  const selected = scene.objects.find((o) => o.id === selectedId) ?? null;
  const algebraObjects = scene.objects.filter((obj) => obj.kind !== 'slider3d');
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
          {algebraObjects.length}
        </span>
        <span className="ml-auto shrink-0 rounded-full bg-[var(--md-sys-color-tertiary-container)] px-1.5 py-0.5 text-jj-9-5 font-medium text-[var(--md-sys-color-tertiary)]">公式与点</span>
      </div>

      <div className="shrink-0 px-2.5 pt-2" data-testid="mb3d-algebra-composer">
        <MathBoardAlgebraInput
          onSubmit={onAddExpression}
          testIdPrefix="mb3d-equation"
          inputName="mathboard3d-algebra"
          placeholder="输入 P=(a,b,2)、v=(1,2,3)、w=2u-v、z=x^2+y^2、a=2"
          ariaLabel="在 3D 代数区输入点、向量、滑动条或曲面表达式"
          submitTitle="添加 3D 对象（Enter）；缺少的参数滑动条自动创建"
          emptyError="无法添加，请检查 3D 表达式"
        />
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
        {algebraObjects.length === 0 ? (
          <div className="px-4 py-4 text-jj-11 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
            {scene.objects.some((obj) => obj.kind === 'slider3d')
              ? '代数区暂无对象；滑动条已移至「滑动条」栏。'
              : '还没有 3D 对象。可以直接在上方输入，或切换到「工具」标签添加。'}
          </div>
        ) : (
          algebraObjects.map((obj) => {
            const active = obj.id === selectedId;
            const name = objectDisplayName(obj);
            const kindLabel = MATHBOARD3D_KIND_LABELS[obj.kind];
            const Icon = KIND_ICONS[obj.kind];
            const colorKey = obj.color ?? defaultMathBoard3DColor(obj.kind);
            return (
              <AlgebraObjectRow
                key={obj.id}
                active={active}
                hidden={obj.hidden === true}
                name={name}
                colorLabel={MATHBOARD3D_COLOR_LABELS[colorKey]}
                onCycleColor={() => onCycleColor(obj)}
                onSelect={() => onSelect(obj.id)}
                onToggleHidden={() => onToggleHidden(obj)}
                onDelete={() => onDelete(obj.id)}
                swatch={(
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: colorVar(colorKey), opacity: obj.hidden ? 0.4 : 1 }}
                    data-mb3d-swatch-color={colorKey}
                  />
                )}
                title={(
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Icon className="h-3.5 w-3.5 shrink-0 opacity-75" />
                    <span className={`truncate text-jj-11-5 font-medium ${obj.hidden ? 'line-through opacity-60' : ''}`}>{name}</span>
                    <span className={`shrink-0 rounded-full px-1.5 py-px text-jj-9-5 ${
                      active
                        ? 'bg-[var(--md-sys-color-primary)]/20'
                        : 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]'
                    }`}>
                      {kindLabel}
                    </span>
                    {obj.hidden && <EyeOff className="h-3 w-3 shrink-0 opacity-60" />}
                  </span>
                )}
                subtitle={(
                  <span className="block break-words font-mono text-jj-10 leading-snug">
                    {describeMathBoard3DObject(obj, scene)}
                  </span>
                )}
                testIds={{
                  row: `mb3d-row-${obj.id}`, color: `mb3d-color-${obj.id}`, select: `mb3d-select-${obj.id}`,
                  eye: `mb3d-eye-${obj.id}`, delete: `mb3d-delete-${obj.id}`,
                }}
                dataAttributes={{
                  row: { 'data-mb3d-row': obj.id, 'data-mb3d-selected': active ? 'true' : 'false' },
                  color: { 'data-mb3d-action': 'color' },
                  eye: { 'data-mb3d-action': 'visibility' },
                  delete: { 'data-mb3d-action': 'delete' },
                }}
                compact
              />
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
  onClear: () => void;
  canClear: boolean;
}

const ToolsPanel: FC<ToolsPanelProps> = ({ onAdd, onClear, canClear }) => (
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
          <span className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">清空</span>
        </div>
        <div className="grid grid-cols-1 gap-1.5">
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

/** 3D parameter sliders, kept in the left rail alongside algebra and tools. */
export const SlidersPanel3D: FC<{
  sliders: MathBoard3DSlider[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onReplace: (next: MathBoard3DObject) => void;
  onEdit: (id: string) => void;
}> = ({ sliders, selectedId, onSelect, onReplace, onEdit }) => (
  <div className="flex h-full min-h-0 flex-1 flex-col" data-testid="mb3d-sliders-panel">
    <div className="flex shrink-0 items-center gap-2 border-b border-[var(--md-sys-color-outline-variant)]/70 px-3 py-2.5">
      <span className="inline-flex min-w-0 items-center gap-1.5 text-jj-12 font-semibold">
        <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
        <span>滑动条</span>
      </span>
      <span className="rounded-full bg-[var(--md-sys-color-surface-container-high)] px-1.5 py-0.5 text-jj-10 tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
        {sliders.length}
      </span>
    </div>
    <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3" data-testid="mb3d-slider-list">
      {sliders.length === 0 ? (
        <p className="py-6 text-center text-jj-11 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
          还没有滑动条
        </p>
      ) : (
        sliders.map((slider) => {
          const active = selectedId === slider.id;
          const min = Number.isFinite(slider.min) ? slider.min : 0;
          const max = Number.isFinite(slider.max) ? slider.max : 1;
          const step = Number.isFinite(slider.step) && slider.step > 0 ? slider.step : 0.1;
          const value = Number.isFinite(slider.value) ? Math.max(min, Math.min(max, slider.value)) : min;
          return (
            <div
              key={slider.id}
              data-testid="mb3d-slider-row"
              data-slider-id={slider.id}
              data-slider-name={slider.name}
              className={`space-y-2 rounded-2xl border p-3 transition-colors ${
                active
                  ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/25'
                  : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]'
              } ${slider.hidden ? 'opacity-55' : ''}`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-mono text-jj-12-5 font-semibold">{slider.name}</span>
                <output
                  data-testid="mb3d-slider-value"
                  htmlFor={`mb3d-slider-range-${slider.id}`}
                  className="rounded-full bg-[var(--md-sys-color-surface-container-high)] px-2 py-0.5 font-mono text-jj-11 tabular-nums text-[var(--md-sys-color-primary)]"
                >
                  {String(Number(slider.value.toFixed(6)))}
                </output>
                <button
                  type="button"
                  data-testid="mb3d-slider-edit"
                  onClick={() => onEdit(slider.id)}
                  title={`编辑 ${slider.name} 的范围、步长与位置`}
                  className="rounded-full px-2 py-0.5 text-jj-10-5 font-medium text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                >
                  属性
                </button>
              </div>
              <input
                id={`mb3d-slider-range-${slider.id}`}
                type="range"
                data-testid="mb3d-sidebar-slider-range"
                data-slider-id={slider.id}
                aria-label={`调整参数 ${slider.name}`}
                min={min}
                max={max}
                step={step}
                value={value}
                disabled={max <= min}
                onFocus={() => onSelect(slider.id)}
                onPointerDown={() => onSelect(slider.id)}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  if (!Number.isFinite(next)) return;
                  onSelect(slider.id);
                  onReplace({ ...slider, value: next });
                }}
                className="h-1.5 w-full cursor-pointer accent-[var(--md-sys-color-primary)] disabled:cursor-not-allowed"
              />
              <div className="flex items-center justify-between font-mono text-jj-9-5 text-[var(--md-sys-color-on-surface-variant)]">
                <span>{String(Number(slider.min.toFixed(6)))}</span>
                <span>步长 {String(Number(slider.step.toFixed(6)))}</span>
                <span>{String(Number(slider.max.toFixed(6)))}</span>
              </div>
            </div>
          );
        })
      )}
    </div>
  </div>
);

/** Vertical three-tab rail mirroring the 2D sidebar rail (代数区 / 工具 / 滑动条). */
export const SidebarRail3D: FC<{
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
        aria-expanded={!collapsed}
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
        aria-expanded={!collapsed}
        title="工具：基本立体、函数曲面、场景"
        onClick={() => onTab('tools')}
        className={tabClass(tab === 'tools')}
      >
        <Boxes className="w-4 h-4" />
        <span>工具</span>
      </button>
      <button
        type="button"
        role="tab"
        data-testid="mb3d-tab-sliders"
        data-mb-side-tab="sliders"
        aria-selected={tab === 'sliders'}
        aria-expanded={!collapsed}
        title="滑动条：集中调整 3D 参数当前值"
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

export { AlgebraPanel, ToolsPanel };
