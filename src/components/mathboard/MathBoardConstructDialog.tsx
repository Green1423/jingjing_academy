import React, { useEffect, useState } from 'react';
import { DraftingCompass, Plus, X } from 'lucide-react';
import type { MathBoardObject, MathBoardSpec } from '@/types/mathboard';
import {
  MATHBOARD_KIND_LABELS,
  makeMathBoardId,
  nextPointLabel,
} from '@/utils/mathboard/spec';
import { FieldLabel } from './MathBoardFieldControls';
import { objectIdSet } from './MathBoardViewHelpers';

// ---------------------------------------------------------------------------
// Construct dialog
// ---------------------------------------------------------------------------

export type RefAccept = 'point' | 'line' | 'lineOrCircle' | 'polygon';

export interface RefRole {
  key: string;
  label: string;
  accept: RefAccept;
}

export interface ConstructDef {
  id: string;
  label: string;
  group: '点' | '线' | '度量';
  desc: string;
  roles: RefRole[];
  hasIndex?: boolean;
  build: (refs: Record<string, string>, index: number, spec: MathBoardSpec) => MathBoardObject | null;
}

export const CONSTRUCT_DEFS: ConstructDef[] = [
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

export function roleOptions(role: RefRole, spec: MathBoardSpec): MathBoardObject[] {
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

export function roleOptionLabel(o: MathBoardObject): string {
  const name = o.label?.trim() || (o.kind === 'slider' ? o.name : o.id);
  return `${name} · ${MATHBOARD_KIND_LABELS[o.kind]}`;
}

export function defaultRoleValues(def: ConstructDef, spec: MathBoardSpec): Record<string, string> {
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

/**
 * A role value is only usable while its object still exists in the live spec
 * and still satisfies the role's accepted kinds (an external AI edit can delete
 * a referenced object while the dialog is open).
 */
function roleSelectionValid(role: RefRole, value: string | undefined, spec: MathBoardSpec): boolean {
  return Boolean(value) && roleOptions(role, spec).some((o) => o.id === value);
}

export const ConstructDialog: React.FC<{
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
  const staleReference = def.roles.some((r) => !roleSelectionValid(r, values[r.key], spec));
  const canCreate = !missing && !duplicate && !staleReference;
  const missingKinds = Array.from(new Set(def.roles.filter((r) => roleOptions(r, spec).length === 0).map((r) => (
    r.accept === 'point' ? '点' : r.accept === 'polygon' ? '多边形' : r.accept === 'line' ? '直线 / 线段' : '直线 / 圆'
  ))));

  const submit = () => {
    if (!canCreate) return;
    if (def.roles.some((r) => !roleSelectionValid(r, values[r.key], spec))) return;
    const obj = def.build(values, index, spec);
    if (obj) onCreate(obj);
  };

  return (
    <div
      className="no-print fixed inset-0 z-[70] bg-[var(--md-sys-color-scrim)]/55 flex items-center justify-center p-3"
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
          <button type="button" onClick={onClose} className="jj-btn-md px-4 rounded-full text-xs font-medium border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]">
            取消
          </button>
          <button
            type="button"
            data-testid="mb-construct-create"
            disabled={!canCreate}
            onClick={submit}
            className="jj-btn-md inline-flex items-center gap-1.5 px-5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" />
            创建{def.label}
          </button>
        </div>
      </div>
    </div>
  );
};
