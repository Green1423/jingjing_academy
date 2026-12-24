import { useState, type FC } from 'react';
import {
  AlertTriangle,
  Boxes,
  Eraser,
  FunctionSquare,
  ChartSpline,
  Info,
  ListTree,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { MathBoard3DObject, MathBoard3DScene, MathBoard3DSlider } from '@/types/mathboard3d';
import type { MathBoard3DIssue } from '@/utils/mathboard3d/render';
import {
  MATHBOARD3D_COLOR_LABELS,
  defaultMathBoard3DColor,
  mathBoard3DAlgebraText,
  objectDisplayName,
  type MathBoard3DObjectKind,
} from '@/utils/mathboard3d/scene';
import { SOLID_TOOLS, SURFACE_TOOL, colorVar } from './MathBoard3DControls';
import { MathBoardToolGroup } from '@/components/mathboard/MathBoardToolGroup';
import { AlgebraObjectRow } from '@/components/mathboard/AlgebraObjectRow';
import { SliderControlCard } from '@/components/mathboard/SliderControlCard';
import { MathBoardAlgebraInput, type MathBoardAlgebraSubmitResult } from '@/components/mathboard/MathBoardAlgebraInput';
import {
  MathBoardSidebarRail,
  type MathBoardSidebarTab,
} from '@/components/mathboard/MathBoardWorkspaceShell';
import { ObjectEditor } from './MathBoard3DObjectEditor';

export type SidebarTab = MathBoardSidebarTab;

// ---------------------------------------------------------------------------
// Sidebar content: algebra list + tools tab
// ---------------------------------------------------------------------------

interface AlgebraPanelProps {
  scene: MathBoard3DScene;
  algebraObjects: MathBoard3DObject[];
  showProperties: boolean;
  issues: MathBoard3DIssue[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onCycleColor: (obj: MathBoard3DObject) => void;
  onToggleHidden: (obj: MathBoard3DObject) => void;
  onDelete: (id: string) => void;
  onReplace: (next: MathBoard3DObject) => void;
  onSelectEditableRow: (id: string) => void;
  onAddExpression: (raw: string, editId?: string) => MathBoardAlgebraSubmitResult;
  onClose?: () => void;
}

const AlgebraPanel: FC<AlgebraPanelProps> = ({
  scene, algebraObjects, showProperties, issues, selectedId, onSelect, onCycleColor, onToggleHidden, onDelete, onReplace, onAddExpression, onSelectEditableRow, onClose,
}) => {
  const [editId, setEditId] = useState<string | null>(null);
  const editing = editId && editId === selectedId ? scene.objects.find(o => o.id === editId) : undefined;
  const selected = !editing && showProperties ? scene.objects.find(o => o.id === selectedId) : undefined;
  const issueLabel = (issue: MathBoard3DIssue): string => {
    if (!issue.objectId) return issue.message;
    const obj = scene.objects.find((o) => o.id === issue.objectId);
    return `${obj ? objectDisplayName(obj) : issue.objectId}：${issue.message}`;
  };

  return (
    <div className="jj-algebra-panel flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain" data-testid="mb3d-algebra-panel">
      <div className="flex shrink-0 items-center gap-2 border-b border-[var(--md-sys-color-outline-variant)]/70 px-3 py-2.5">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-jj-12 font-semibold">
          <ListTree className="h-3.5 w-3.5 text-[var(--md-sys-color-primary)]" />
          <span className="truncate">代数区 · 3D</span>
        </span>
        <span className="shrink-0 rounded-full bg-[var(--md-sys-color-surface-container-high)] px-1.5 py-0.5 text-jj-10 tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
          {algebraObjects.length}
        </span>
        <span className="flex-1" />
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭代数区"
            title="关闭面板"
            className="jj-btn-sm jj-btn-icon p-1 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="shrink-0 px-2.5 pt-2" data-testid="mb3d-algebra-composer">
        {editing ? (
          <MathBoardAlgebraInput
            key={editing.id}
            initialValue={mathBoard3DAlgebraText(editing, scene)}
            testIdPrefix="mb3d-expression"
            inputName="mathboard3d-expression-edit"
            autoFocus
            submitLabel="保存"
            submitTitle="保存原始表达式（Enter）"
            ariaLabel="编辑 3D 原始表达式"
            onCancel={() => setEditId(null)}
            onSubmit={raw => {
              const result = onAddExpression(raw, editing.id);
              if (result.ok) setEditId(null);
              return result;
            }}
          />
        ) : <MathBoardAlgebraInput
          onSubmit={onAddExpression}
          testIdPrefix="mb3d-equation"
          inputName="mathboard3d-algebra"
          placeholder="x+y+z=3、v=(1,2,3)、norm(v)"
          ariaLabel="在 3D 代数区输入方程、点、向量、滑动条或曲面表达式"
          submitTitle="添加 3D 对象（Enter）；缺少的参数滑动条自动创建"
          emptyError="无法添加，请检查 3D 表达式"
        />}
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

      <div className="jj-algebra-list min-h-[96px] flex-1 overflow-y-auto py-1" data-testid="mb3d-object-list">
        {algebraObjects.length === 0 ? (
          <div className="px-4 py-4 text-jj-11 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
            {scene.objects.some((obj) => obj.kind === 'slider3d')
              ? '代数区暂无对象；滑动条已移至「滑动条」栏。'
              : '还没有 3D 对象。可以直接在上方输入，或切换到「工具」标签添加。'}
          </div>
        ) : (
          algebraObjects.map((obj) => {
            const editable = ['point3d','vector3d','surface3d','slider3d','unresolved'].includes(obj.kind);
            const active = obj.id === selectedId;
            const colorKey = obj.color ?? defaultMathBoard3DColor(obj.kind);
            return (
              <AlgebraObjectRow
                key={obj.id}
                active={active}
                hidden={obj.hidden === true}
                name={mathBoard3DAlgebraText(obj, scene)}
                warning={obj.kind === 'unresolved' ? obj.error : issues.find(i => i.objectId === obj.id)?.message}
                colorLabel={MATHBOARD3D_COLOR_LABELS[colorKey]}
                onCycleColor={() => onCycleColor(obj)}
                onSelect={event => {
                  setEditId(null);
                  if (event.detail && editable) onSelectEditableRow(obj.id);
                  else onSelect(obj.id);
                }}
                onDoubleClick={editable ? () => { onSelect(obj.id); setEditId(obj.id); } : undefined}
                onToggleHidden={() => onToggleHidden(obj)}
                onDelete={() => onDelete(obj.id)}
                swatch={(
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: colorVar(colorKey), opacity: obj.hidden ? 0.4 : 1 }}
                    data-mb3d-swatch-color={colorKey}
                  />
                )}
                testIds={{
                  row: `mb3d-row-${obj.id}`, color: `mb3d-color-${obj.id}`, select: `mb3d-select-${obj.id}`,
                  eye: `mb3d-eye-${obj.id}`, delete: `mb3d-delete-${obj.id}`,
                }}
                dataAttributes={{
                  row: {
                    'data-mb3d-row': obj.id,
                    'data-mb3d-selected': active ? 'true' : 'false',
                    'data-ctx-mb3d-obj-id': obj.id,
                  },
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

      {selected?.kind === 'unresolved' && <p className="p-3 text-jj-12 text-[var(--md-sys-color-error)]">{selected.error} · 双击原式可修改</p>}
      {selected && selected.kind !== 'unresolved' && (
        <div className="jj-algebra-editor max-h-[56%] shrink-0 overflow-y-auto border-t border-[var(--md-sys-color-outline-variant)]/70 p-3" data-testid="mb3d-editor">
          <ObjectEditor obj={selected} scene={scene} onReplace={onReplace} onDelete={onDelete}
            onEditExpression={raw => onAddExpression(raw, selected.id)} onClose={() => onSelect(null)} />
        </div>
      )}
    </div>
  );
};

const surfaceOperations = [
  { label: 'x 偏导', command: 'Derivative', axis: 'x' },
  { label: 'y 偏导', command: 'Derivative', axis: 'y' },
  { label: 'x 积分', command: 'Integral', axis: 'x' },
  { label: 'y 积分', command: 'Integral', axis: 'y' },
] as const;
export type SurfaceOperation = typeof surfaceOperations[number];

interface ToolsPanelProps {
  onAnalyze: (operation: SurfaceOperation) => void;
  onAdd: (kind: MathBoard3DObjectKind) => void;
  onClear: () => void;
  canClear: boolean;
  onClose?: () => void;
}

const spaceObjects = [...SOLID_TOOLS, SURFACE_TOOL];
const spaceTools = [
  { id: 'basic3d', title: '基本工具', kinds: ['point3d', 'slider3d'] },
  { id: 'lines3d', title: '线与向量', kinds: ['segment3d', 'vector3d'] },
  { id: 'surfaces3d', title: '多边形与曲面', kinds: ['polygon3d', 'surface3d'] },
  { id: 'solids3d', title: '立体', kinds: ['box3d', 'sphere3d', 'cylinder3d', 'cone3d'] },
];

const ToolsPanel: FC<ToolsPanelProps> = ({ onAdd, onAnalyze, onClear, canClear, onClose }) => (
  <div className="flex min-h-0 flex-1 flex-col" data-testid="mb3d-tools-panel">
    <div className="flex shrink-0 items-center gap-2 border-b border-[var(--md-sys-color-outline-variant)]/70 px-3 py-2.5">
      <span className="inline-flex min-w-0 items-center gap-1.5 text-jj-12 font-semibold">
        <Boxes className="h-3.5 w-3.5 text-[var(--md-sys-color-primary)]" />
        <span className="truncate">工具</span>
      </span>
      <span className="ml-auto shrink-0 rounded-full bg-[var(--md-sys-color-surface-container-high)] px-1.5 py-0.5 text-jj-9-5 font-medium text-[var(--md-sys-color-on-surface-variant)]">3D 绘图</span>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭工具栏"
          title="关闭面板"
          className="jj-btn-sm jj-btn-icon p-1 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto p-3">
      <div className="space-y-4">
      {spaceTools.map(group => (
        <MathBoardToolGroup key={group.id} title={group.title} id={group.id}
          tools={spaceObjects.filter(t => group.kinds.includes(t.kind)).map(t => ({
            ...t, testId: 'mb3d-add-' + t.kind, run: () => onAdd(t.kind),
          }))}
        />
      ))}
      <MathBoardToolGroup title="曲面微积分" id="calculus3d" tools={surfaceOperations.map(op => ({
        label: op.label, icon: op.command === 'Derivative' ? FunctionSquare : ChartSpline,
        hint: op.label + ' · 点选显式曲面', testId: 'mb3d-' + op.command + '-' + op.axis,
        run: () => onAnalyze(op),
      }))} />
      <MathBoardToolGroup title="编辑" id="edit3d" tools={[
        { label: '清空对象', icon: Eraser, testId: 'mb3d-clear', hint: '清空全部 3D 对象（保留视角设置）', disabled: !canClear, run: onClear },
      ]} />
      <div className="rounded-2xl border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] px-3 py-2.5">
        <div className="mb-1 flex items-center gap-1.5 text-jj-11 font-semibold">
          <Info className="h-3.5 w-3.5 text-[var(--md-sys-color-primary)]" />
          操作提示
        </div>
        <ul className="space-y-1 text-jj-10-5 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
          <li>· 在画布空白处按住拖动：旋转视角（左右改变方位角，上下改变俯仰角）。</li>
          <li>· 滚轮或捏合缩放视图；画布右上角可重置视角、切换网格 / 坐标轴 / 标签。</li>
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
  onDelete: (id: string) => void;
  onEdit: (id: string) => void;
  onClose?: () => void;
}> = ({ sliders, selectedId, onSelect, onReplace, onDelete, onEdit, onClose }) => (
  <div className="flex h-full min-h-0 flex-1 flex-col" data-testid="mb3d-sliders-panel">
    <div className="flex shrink-0 items-center gap-2 border-b border-[var(--md-sys-color-outline-variant)]/70 px-3 py-2.5">
      <span className="inline-flex min-w-0 items-center gap-1.5 text-jj-12 font-semibold">
        <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
        <span>滑动条</span>
      </span>
      <span className="rounded-full bg-[var(--md-sys-color-surface-container-high)] px-1.5 py-0.5 text-jj-10 tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
        {sliders.length}
      </span>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭滑动条"
          title="关闭面板"
          className="jj-btn-sm jj-btn-icon ml-auto p-1 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
    <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3" data-testid="mb3d-slider-list">
      {sliders.length === 0 ? (
        <p className="py-6 text-center text-jj-11 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
          还没有滑动条
        </p>
      ) : (
        sliders.map((slider) => (
          <SliderControlCard
            key={slider.id}
            slider={slider}
            active={selectedId === slider.id}
            testIds={{
              row: 'mb3d-slider-row',
              value: 'mb3d-slider-value',
              input: 'mb3d-slider-value-input',
              edit: 'mb3d-slider-edit',
              range: 'mb3d-sidebar-slider-range',
            }}
            onSelect={onSelect}
            onCommit={(value) => onReplace({ ...slider, value })}
            onDelete={onDelete}
            onEdit={onEdit}
          />
        ))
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
  panelId: string;
  collapsed?: boolean;
}> = (props) => <MathBoardSidebarRail dimension="3d" {...props} />;

export { AlgebraPanel, ToolsPanel };
