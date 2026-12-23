import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  DraftingCompass,
  Eye,
  EyeOff,
  ListTree,
  Trash2,
  X,
} from 'lucide-react';
import type { MathBoardColor, MathBoardObject, MathBoardSpec } from '@/types/mathboard';
import type { MathBoardWarning } from '@/utils/mathboard/engine';
import {
  MATHBOARD_COLORS,
  MATHBOARD_COLOR_LABELS,
  MATHBOARD_KIND_LABELS,
  MATHBOARD_RESERVED_IDS,
  type MathBoardIssue,
} from '@/utils/mathboard/spec';
import { validateFunctionExpression } from '@/utils/mathboard/expr';
import {
  groupMathBoardObjects,
  mathBoardObjectEquation,
  mathBoardObjectMeta,
  mathBoardObjectOriginalExpression,
} from '@/utils/mathboard/algebra';
import { MathBoardAlgebraInput } from './MathBoardAlgebraInput';
import { AlgebraObjectRow } from './AlgebraObjectRow';
import { InlineMath } from '@/components/MathMarkdown';
import { COLOR_DOT_CLASS } from './MathBoardSidebar';
import { DraftField, FieldLabel, MiniToggle } from './MathBoardFieldControls';
import { describePointConstruct } from './MathBoardViewHelpers';

// ---------------------------------------------------------------------------
// Inspector (object list + selected object editor)
// ---------------------------------------------------------------------------

export interface InspectorProps {
  spec: MathBoardSpec;
  selectedId: string | null;
  warnings: MathBoardWarning[];
  issues: MathBoardIssue[];
  onSelect: (id: string | null) => void;
  onReplace: (next: MathBoardObject) => void;
  onDelete: (id: string) => void;
  onAddEquation: (raw: string) => { ok: true; message?: string } | { ok: false; error: string };
  /** Edit an existing object's original expression in place. */
  onEditExpression?: (id: string, raw: string) => { ok: true; message?: string } | { ok: false; error: string };
  /** Request from a row double-click or the context menu to open edit mode. */
  expressionEditRequest?: { id: string; nonce: number } | null;
  onEditExpressionDone?: () => void;
  onBeginEditExpression?: (id: string) => void;
  onOpenConstruct: () => void;
  onClose?: () => void;
  /** Right-click an algebra row (objectId) or blank list space (null). */
  onOpenContextMenu?: (objectId: string | null, clientX: number, clientY: number) => void;
  /** Sliders live in their own sibling tab; their selected-object editor stays available here. */
  hideSliders?: boolean;
}

export const Inspector: React.FC<InspectorProps> = ({
  spec, selectedId, warnings, issues, onSelect, onReplace, onDelete, onAddEquation, onEditExpression,
  expressionEditRequest, onEditExpressionDone, onBeginEditExpression, onOpenConstruct, onClose, onOpenContextMenu, hideSliders = false,
}) => {
  const obj = spec.objects.find((o) => o.id === selectedId) ?? null;
  const visibleObjectCount = spec.objects.filter(
    (o) => !(o.kind === 'point' && o.helper === true) && !(hideSliders && o.kind === 'slider'),
  ).length;
  const [fnError, setFnError] = useState<string | null>(null);
  useEffect(() => { setFnError(null); }, [selectedId]);
  const editTarget = expressionEditRequest
    ? spec.objects.find((o) => o.id === expressionEditRequest.id) ?? null
    : null;
  const editOriginal = editTarget ? mathBoardObjectOriginalExpression(editTarget, spec) : null;
  const expressionEditing = Boolean(editTarget && editOriginal && onEditExpression);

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
              <FieldLabel>函数表达式 y = f(x)</FieldLabel>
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
            <div className="grid grid-cols-2 gap-1.5">
              <label>
                <FieldLabel>位置 X（留空自动）</FieldLabel>
                <DraftField
                  value={o.x === undefined ? '' : String(o.x)}
                  placeholder="自动"
                  testId="mb-field-slider-x"
                  onCommit={(v) => {
                    if (v.trim() === '') {
                      const next = { ...o };
                      delete next.x;
                      onReplace(next);
                      return;
                    }
                    numberCommit(v, (n) => onReplace({ ...o, x: n }));
                  }}
                />
              </label>
              <label>
                <FieldLabel>位置 Y（留空自动）</FieldLabel>
                <DraftField
                  value={o.y === undefined ? '' : String(o.y)}
                  placeholder="自动"
                  testId="mb-field-slider-y"
                  onCommit={(v) => {
                    if (v.trim() === '') {
                      const next = { ...o };
                      delete next.y;
                      onReplace(next);
                      return;
                    }
                    numberCommit(v, (n) => onReplace({ ...o, y: n }));
                  }}
                />
              </label>
            </div>
            <p className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
              拖滑块改变当前值；拖轨道或名称标签移动整体位置，也可编辑位置 X/Y。引用「{o.name}」的坐标与函数会实时更新。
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
          {visibleObjectCount}
        </span>
        <span className="flex-1" />
        <button
          type="button"
          data-testid="mb-inspector-construct"
          onClick={onOpenConstruct}
          className="jj-btn-sm inline-flex items-center gap-1 px-2.5 rounded-full text-jj-11 font-medium bg-[var(--md-sys-color-tertiary-container)]/70 text-[var(--md-sys-color-tertiary)] hover:opacity-90 transition-opacity"
          title="添加中点、交点、垂线、角平分线、度量等构造"
        >
          <DraftingCompass className="w-3 h-3" />
          <span>构造</span>
        </button>
        {onClose && (
          <button type="button" data-testid="mb-close-algebra" onClick={onClose} title="关闭代数区" className="jj-btn-sm jj-btn-icon p-1 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]">
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="px-2.5 pt-2 shrink-0" data-testid="mb-equation-composer">
        {expressionEditing && editTarget && editOriginal && onEditExpression ? (
          <div data-testid="mb-expression-editor" data-edit-object-id={editTarget.id} className="space-y-1 pb-2">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <span className="text-jj-10-5 font-semibold text-[var(--md-sys-color-primary)]">
                编辑原始表达式 · {MATHBOARD_KIND_LABELS[editTarget.kind]}
              </span>
              <span className="text-jj-9-5 text-[var(--md-sys-color-on-surface-variant)] truncate max-w-[120px]" title={editTarget.id}>
                <InlineMath text={editTarget.label?.trim() || editTarget.id} />
              </span>
            </div>
            <MathBoardAlgebraInput
              key={`${editTarget.id}:${expressionEditRequest?.nonce ?? 0}`}
              testIdPrefix="mb-expression"
              inputName="mathboard-expression-edit"
              initialValue={editOriginal}
              autoFocus
              submitLabel="保存"
              submitTitle="保存修改后的原始表达式（Enter）"
              placeholder="输入完整原始表达式"
              ariaLabel={`编辑 ${editTarget.label?.trim() || editTarget.id} 的原始表达式`}
              emptyError="保存失败，请检查输入的原始表达式"
              onCancel={onEditExpressionDone}
              onSubmit={(raw) => {
                const result = onEditExpression(editTarget.id, raw);
                if (result.ok) onEditExpressionDone?.();
                return result;
              }}
            />
          </div>
        ) : (
          <MathBoardAlgebraInput onSubmit={onAddEquation} />
        )}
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

      <div
        className="flex-1 min-h-[110px] overflow-y-auto py-1"
        data-testid="mb-object-list"
        onContextMenu={(event) => {
          if (!onOpenContextMenu) return;
          event.preventDefault();
          event.stopPropagation();
          onOpenContextMenu(null, event.clientX, event.clientY);
        }}
      >
        {visibleObjectCount === 0 ? (
          <div className="px-4 py-3 text-jj-11 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
            {hideSliders && spec.objects.some((o) => o.kind === 'slider')
              ? '代数区暂无对象；滑动条已移至「滑动条」栏。'
              : '代数区为空。在「工具」标签页选择工具开始作图。'}
          </div>
        ) : (
          groupMathBoardObjects(spec)
            .map((group) => ({
              ...group,
              objects: hideSliders ? group.objects.filter((o) => o.kind !== 'slider') : group.objects,
            }))
            .filter((group) => group.objects.length > 0)
            .map((group) => (
            <div key={group.id} data-mb-group={group.id} className="mb-1">
              <div className="sticky top-0 z-10 flex items-center gap-1.5 px-4 py-1.5 bg-[var(--md-sys-color-surface-container-low)]/95 text-jj-10 font-semibold text-[var(--md-sys-color-on-surface-variant)]">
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
                  <AlgebraObjectRow
                    key={o.id}
                    active={active}
                    hidden={o.hidden === true}
                    name={equation}
                    colorLabel={MATHBOARD_COLOR_LABELS[currentColor]}
                    colorTitle={`颜色：${MATHBOARD_COLOR_LABELS[currentColor]}（点击切换为${MATHBOARD_COLOR_LABELS[nextColor]}）`}
                    eyePressedWhenHidden={false}
                    onCycleColor={() => onReplace({ ...o, color: nextColor })}
                    onSelect={() => onSelect(o.id)}
                    onDoubleClick={onBeginEditExpression ? () => onBeginEditExpression(o.id) : undefined}
                    onContextMenu={onOpenContextMenu ? (event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      onOpenContextMenu(o.id, event.clientX, event.clientY);
                    } : undefined}
                    onToggleHidden={() => onReplace({ ...o, hidden: !o.hidden })}
                    swatch={<span className={`w-3 h-3 rounded-full ${COLOR_DOT_CLASS[currentColor]}`} />}
                    title={(
                      <span className={`text-jj-11-5 leading-snug break-words ${active ? 'font-semibold' : 'font-medium'} ${o.hidden ? 'opacity-45 line-through' : ''}`}>
                        <InlineMath text={equation} />
                      </span>
                    )}
                    subtitle={meta ? (
                      <span className="text-jj-10 leading-snug">{meta}</span>
                    ) : undefined}
                    dataAttributes={{
                      row: { 'data-mb-list-id': o.id },
                      color: { 'data-mb-color-cycle': o.id },
                      eye: { 'data-mb-eye': o.id },
                    }}
                  />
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
                      className={`w-5 h-5 rounded-full flex items-center justify-center border transition ${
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
            {Boolean(obj.label?.trim()) && (() => {
              const [dx, dy] = obj.labelOffset ?? [0, 0];
              const setOffset = (axis: 0 | 1, raw: string) => {
                const value = raw.trim() === '' ? 0 : Number(raw);
                if (!Number.isFinite(value)) return;
                const next: [number, number] = [
                  Math.round(Math.max(-400, Math.min(400, axis === 0 ? value : dx)) * 10) / 10,
                  Math.round(Math.max(-400, Math.min(400, axis === 1 ? value : dy)) * 10) / 10,
                ];
                const updated = { ...obj };
                if (next[0] === 0 && next[1] === 0) delete updated.labelOffset;
                else updated.labelOffset = next;
                onReplace(updated);
              };
              return (
                <div className="pt-2 space-y-1.5 border-t border-[var(--md-sys-color-outline-variant)]/50" data-testid="mb-label-offset">
                  <FieldLabel>标签位置偏移（像素，可直接拖动标签）</FieldLabel>
                  <div className="grid grid-cols-2 gap-2">
                    <label>
                      <FieldLabel>标签 X</FieldLabel>
                      <DraftField value={String(dx)} mono testId="mb-field-label-x" onCommit={(v) => setOffset(0, v)} />
                    </label>
                    <label>
                      <FieldLabel>标签 Y</FieldLabel>
                      <DraftField value={String(dy)} mono testId="mb-field-label-y" onCommit={(v) => setOffset(1, v)} />
                    </label>
                  </div>
                  <button
                    type="button"
                    data-testid="mb-reset-label-offset"
                    onClick={() => { const updated = { ...obj }; delete updated.labelOffset; onReplace(updated); }}
                    className="text-jj-11 rounded-full px-2 py-0.5 text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                  >
                    还原标签位置
                  </button>
                </div>
              );
            })()}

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
