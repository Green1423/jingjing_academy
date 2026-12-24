import { useMemo, type FC } from 'react';
import { Eye, EyeOff, Trash2, X } from 'lucide-react';
import type { MathBoardColor } from '@/types/mathboard';
import type { MathBoard3DObject, MathBoard3DPoint, MathBoard3DScene } from '@/types/mathboard3d';
import {
  MATHBOARD3D_COLORS,
  MATHBOARD3D_COLOR_LABELS,
  MATHBOARD3D_KIND_LABELS,
  defaultMathBoard3DColor,
  mathBoard3DSliderScope,
  objectDisplayName,
} from '@/utils/mathboard3d/scene';
import {
  evaluateMathBoard3DExpression,
  validateMathBoard3DValue,
} from '@/utils/mathboard3d/expr';
import { DraftField, FieldLabel, MiniToggle, PointSelect, colorVar } from './MathBoard3DControls';
import { SliderContextMenu } from '@/components/mathboard/SliderContextMenu';
import { CompactRangeSlider } from '@/components/mathboard/CompactRangeSlider';

export interface ObjectEditorProps {
  obj: MathBoard3DObject;
  scene: MathBoard3DScene;
  onReplace: (next: MathBoard3DObject) => void;
  onDelete: (id: string) => void;
  onEditExpression: (raw: string) => void;
  onClose: () => void;
}

export const ObjectEditor: FC<ObjectEditorProps> = ({ obj, scene, onReplace, onDelete, onEditExpression, onClose }) => {
  const points = useMemo(
    () => scene.objects.filter((o): o is MathBoard3DPoint => o.kind === 'point3d'),
    [scene.objects],
  );
  const sliderScope = useMemo(() => mathBoard3DSliderScope(scene.objects), [scene.objects]);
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
    const error = validateMathBoard3DValue(raw, sliderScope);
    if (error) return error;
    if (positive) {
      const n = evaluateMathBoard3DExpression(raw, sliderScope);
      if (n === null || n <= 0) return '需要大于 0 的数值';
    }
    replace({ ...selected, [key]: raw, algebraInput: undefined } as MathBoard3DObject);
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
      case 'vector3d':
        return (
          <div className="space-y-1.5">
            <p className="text-jj-10 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
              从原点出发的空间向量，如 (a, b, 1)。
            </p>
            <div className="grid grid-cols-3 gap-1.5">
              {numericInput('x 分量', 'x', selected.x)}
              {numericInput('y 分量', 'y', selected.y)}
              {numericInput('z 分量', 'z', selected.z)}
            </div>
          </div>
        );
      case 'slider3d': {
        const commitName = (raw: string): string | null => {
          const name = raw.trim();
          if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
            return '参数名必须是字母、数字或下划线，且不能以数字开头';
          }
          if (['x', 'y', 'z', 'pi', 'e', 'i'].includes(name)) return '该名称是内置变量或常量，请换一个参数名';
          if (
            scene.objects.some(
              (obj) => obj.kind === 'slider3d' && obj.id !== selected.id && obj.name === name,
            )
          ) {
            return `已存在同名滑动条「${name}」`;
          }
          replace({ ...selected, name, algebraInput: selected.algebraInput && name + ' = ' + selected.value });
          return null;
        };
        const commitNumber = (key: 'min' | 'max' | 'step' | 'value', raw: string): string | null => {
          const n = Number(raw.trim());
          if (raw.trim() === '' || !Number.isFinite(n)) return '请输入有效的数值';
          if (key === 'min' && !(n < selected.max)) return '最小值必须小于最大值';
          if (key === 'max' && !(selected.min < n)) return '最大值必须大于最小值';
          if (key === 'step' && !(n > 0)) return '步长必须大于 0';
          const next = { ...selected, [key]: n };
          next.value = Math.max(next.min, Math.min(next.max, next.value));
          replace(next);
          return null;
        };
        const rangeValue = Math.max(selected.min, Math.min(selected.max, selected.value));
        return (
          <SliderContextMenu name={selected.name} onDelete={() => onDelete(selected.id)} className="space-y-2">
            <label className="block">
              <FieldLabel>参数名（在表达式中引用）</FieldLabel>
              <DraftField
                value={selected.name}
                mono
                testId="mb3d-field-slider-name"
                ariaLabel="3D 滑动条参数名"
                onCommit={commitName}
              />
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {(['min', 'max', 'step', 'value'] as const).map((key) => (
                <label key={key} className="block min-w-0">
                  <FieldLabel>{key === 'value' ? '当前值' : key === 'min' ? '最小值' : key === 'max' ? '最大值' : '步长'}</FieldLabel>
                  <DraftField
                    value={String(selected[key])}
                    mono
                    testId={`mb3d-field-slider-${key}`}
                    onCommit={(raw) => commitNumber(key, raw)}
                  />
                </label>
              ))}
            </div>
            <label className="block">
              <FieldLabel>拖动调整参数值</FieldLabel>
              <CompactRangeSlider
                testId="mb3d-slider-range"
                ariaLabel={`滑动条 ${selected.name}`}
                min={selected.min}
                max={selected.max}
                step={selected.step}
                value={rangeValue}
                onChange={(next) => replace({ ...selected, value: next })}
              />
            </label>
            <p className="text-jj-10 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
              在点坐标、向量分量、曲面、半径等表达式中引用 {selected.name}；例如 x = {selected.name} * 2。改变数值后所有引用会实时更新。
            </p>
          </SliderContextMenu>
        );
      }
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
          if (raw.trim()) onEditExpression(raw);
          return null;
        };
        const implicit = selected.expr.includes('=');
        const axes = ['xMin', 'xMax', 'yMin', 'yMax', 'zMin', 'zMax'] as const;
        const commitRange = (key: typeof axes[number], raw: string): string | null => {
          const error = validateMathBoard3DValue(raw, sliderScope);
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
              <FieldLabel>{implicit ? '空间方程' : '函数表达式 z = f(x, y)'}</FieldLabel>
              <DraftField
                value={selected.expr}
                mono
                placeholder="例如 x^2 - y^2、sin(x)*cos(y)"
                testId="mb3d-field-expr"
                ariaLabel="曲面函数或空间方程"
                onCommit={commitExpr}
              />
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {axes.slice(0, implicit ? 6 : 4).map((key) => (
                <label key={key} className="block min-w-0">
                  <FieldLabel>{key}</FieldLabel>
                  <DraftField
                    value={String(selected[key] ?? (key === 'zMin' ? -4 : 4))}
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
              可填 z=x²-y² 或 x²+y²+z²=9。空间方程只在指定范围内采样，小曲面可缩小范围或提高精度。
            </p>
          </div>
        );
      }
      default:
        return null;
    }
  };

  const supportsDashed = selected.kind !== 'point3d' && selected.kind !== 'sphere3d' && selected.kind !== 'slider3d';

  return (
    <div className="space-y-2.5" data-testid="mb3d-editor-body">
      <div className="flex items-center justify-between gap-2">
        <span className="text-jj-11-5 font-semibold">编辑 · {MATHBOARD3D_KIND_LABELS[selected.kind]}</span>
        <span className="ml-auto min-w-0 truncate font-mono text-jj-9-5 text-[var(--md-sys-color-on-surface-variant)]" title={selected.id}>{selected.id}</span>
        <button type="button" aria-label="收起对象属性" onClick={onClose} className="jj-btn-sm jj-btn-icon rounded-full">
          <X className="h-3.5 w-3.5" />
        </button>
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
                className={`flex h-5 w-5 items-center justify-center rounded-full border transition ${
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
      {selected.label?.trim() && (() => {
        const [dx, dy] = selected.labelOffset ?? [0, 0];
        const setOffset = (axis: 0 | 1, raw: string): null => {
          const value = raw.trim() === '' ? 0 : Number(raw);
          if (!Number.isFinite(value)) return null;
          const next: [number, number] = [
            Math.round(Math.max(-400, Math.min(400, axis === 0 ? value : dx)) * 10) / 10,
            Math.round(Math.max(-400, Math.min(400, axis === 1 ? value : dy)) * 10) / 10,
          ];
          const updated = { ...selected } as MathBoard3DObject;
          if (next[0] === 0 && next[1] === 0) delete updated.labelOffset;
          else updated.labelOffset = next;
          replace(updated);
          return null;
        };
        return (
          <div className="space-y-1.5 pt-1" data-testid="mb3d-label-offset">
            <FieldLabel>标签位置偏移（像素，可直接拖动标签）</FieldLabel>
            <div className="grid grid-cols-2 gap-2">
              <label className="block min-w-0">
                <FieldLabel>标签 X</FieldLabel>
                <DraftField value={String(dx)} mono testId="mb3d-field-label-x" onCommit={(v) => setOffset(0, v)} />
              </label>
              <label className="block min-w-0">
                <FieldLabel>标签 Y</FieldLabel>
                <DraftField value={String(dy)} mono testId="mb3d-field-label-y" onCommit={(v) => setOffset(1, v)} />
              </label>
            </div>
            <button
              type="button"
              data-testid="mb3d-reset-label-offset"
              onClick={() => { const updated = { ...selected } as MathBoard3DObject; delete updated.labelOffset; replace(updated); }}
              className="text-jj-11 rounded-full px-2 py-0.5 text-[var(--mb3d-color-primary)] hover:bg-[var(--md-sys-color-surface-container-high)]"
            >
              还原标签位置
            </button>
          </div>
        );
      })()}

      {selected.kind !== 'point3d' && selected.kind !== 'slider3d' && (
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
