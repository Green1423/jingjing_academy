import type { MathBoardObject, MathBoardSpec } from '@/types/mathboard';
import {
  makeMathBoardId,
  nextPointLabel,
} from '@/utils/mathboard/spec';
import { nextComplexName } from '@/utils/mathboard/complexPlane';
import { objectIdSet } from './MathBoardViewHelpers';

// ---------------------------------------------------------------------------
// Construction tools
// ---------------------------------------------------------------------------

export type RefAccept = 'point' | 'line' | 'path' | 'polygon';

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
  build: (refs: Record<string, string>, index: number, spec: MathBoardSpec) => MathBoardObject | null;
}

export const CONSTRUCT_DEFS: ConstructDef[] = [
  {
    id: 'midpoint', label: '中点', group: '点', desc: '连接两点的线段中点，随两点移动。',
    roles: [{ key: 'a', label: '点 A', accept: 'point' }, { key: 'b', label: '点 B', accept: 'point' }],
    build: (r, _i, s) => ({ id: makeMathBoardId('point', objectIdSet(s)), kind: 'point', label: nextPointLabel(s), color: 'tertiary', construct: { type: 'midpoint', a: r.a, b: r.b } }),
  },
  {
    id: 'intersection', label: '交点', group: '点', desc: '依次点两条线、圆或函数曲线。重叠处可连续点击，默认同时标出两个不同的交点，也可切换序号单独作点。',
    roles: [{ key: 'a', label: '对象 1', accept: 'path' }, { key: 'b', label: '对象 2', accept: 'path' }],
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
    case 'path':
      return spec.objects.filter((o) => o.kind === 'line' || o.kind === 'segment' || o.kind === 'ray' || o.kind === 'vector' || o.kind === 'circle' || o.kind === 'function');
    case 'polygon':
      return spec.objects.filter((o) => o.kind === 'polygon');
    default:
      return [];
  }
}

export const analysisTools = [
  {id:'Derivative', label:'导数', steps:['函数']},
  {id:'Differential', label:'微分', steps:['函数','基点横坐标','增量 dx']},
  {id:'Tangent', label:'切线', steps:['函数','切点横坐标']},
  {id:'Limit', label:'极限', steps:['函数','趋近位置']},
  {id:'Integral', label:'定积分', steps:['函数','积分起点','积分终点']},
  {id:'IntegralBetween', label:'曲线间积分', steps:['第一条函数','第二条函数','积分起点','积分终点']},
  {id:'primitive', label:'累积积分', steps:['函数']},
  {id:'Root', label:'零点', steps:['函数','区间起点','区间终点']},
  {id:'Extremum', label:'极值点', steps:['函数','区间起点','区间终点']},
];

const complexTools = new Map([['rotate','乘以 i'],['conj','共轭'],['abs','模'],['arg','辐角']]);

export interface PickState {
  id: string;
  ids: string[];
  index: number | 'auto';
  start?: number;
}

export function pickHint(state: PickState) {
  const { id, ids, start } = state;
  const analysis = analysisTools.find(t => t.id === id);
  if (analysis) {
    const i = ids.length + Number(start !== undefined);
    return analysis.label + ' · 点选' + analysis.steps[i] + (start === undefined ? '' : '（从 ' + start + '）');
  }
  if (complexTools.has(id)) return complexTools.get(id) + ' · 点选复数点';
  const def = CONSTRUCT_DEFS.find(t => t.id === id);
  if (!def) return '';
  return def.label + ' · 点选' + def.roles[ids.length]?.label;
}

export type IntegralArea = { id: string; otherId?: string; from: number; to: number };

type PickResult = { next: PickState } | { object: MathBoardObject } | { expression: string; area?: IntegralArea } | { error: string };

/** Keep only IDs across clicks. Re-check against the current document before
 * building, so undo, deletion or a concurrent edit cannot leave a stale ref. */
export function pickParameter(spec: MathBoardSpec, state: PickState, hit: string | null, x?: number): PickResult {
  const { id, ids, start } = state;
  const item = spec.objects.find(o => o.id === hit);
  if (complexTools.has(id)) {
    if (item?.kind !== 'point' || !item.label || item.construct || item.helper) return { error: '点选复数点' };
    const rhs = id === 'rotate' ? 'i*' + item.label : id + '(' + item.label + ')';
    return { expression: nextComplexName(spec.objects) + '=' + rhs };
  }
  const analysis = analysisTools.find(t => t.id === id);
  if (analysis) {
    const f = ids.length ? spec.objects.find(o => o.id === ids[0]) : item;
    if (id === 'Derivative' && f?.kind === 'function' && /^Curve\(/i.test(f.expr))
      return { expression: 'Derivative(' + f.expr + ')' };
    if (f?.kind !== 'function' || f.expr.includes('=') || /^Curve\(/i.test(f.expr)) return { error: '点选显式函数' };
    const functionName = (o: typeof f) => o.label?.replace(/\s*\(x\)$/, '') || '(' + o.expr + ')';
    let name = functionName(f);
    if (id === 'IntegralBetween' && ids.length) {
      const second = ids[1] ? spec.objects.find(o => o.id === ids[1]) : item;
      if (second?.kind !== 'function' || second.id === f.id || second.expr.includes('=') || /^Curve\(/i.test(second.expr))
        return { error:'点选另一条显式函数' };
      if (!ids[1]) return { next: { ...state, ids:[f.id,second.id] } };
      name += ',' + functionName(second);
    }
    if (!ids.length && analysis.steps.length > 1) return { next: { ...state, ids:[f.id] } };
    if (id === 'primitive') return { expression: 'Integral(' + name + ')' };
    if (analysis.steps.length === 1) return { expression: id + '(' + name + ')' };
    const value = item?.kind === 'slider' ? item.value :
      item?.kind === 'point' && Number.isFinite(Number(item.x)) ? Number(item.x) : x;
    if (value === undefined || !Number.isFinite(value)) return { error:'请在画板上点选横坐标' };
    if (analysis.steps.length - ids.length === 2 && start === undefined) return { next: { ...state, start:value } };
    const args = start === undefined ? [name,value] : [name,start,value];
    return { expression: id + '(' + args.join(',') + ')',
      area: (id === 'Integral' || id === 'IntegralBetween') && start !== undefined
        ? { id:f.id, otherId:ids[1], from:start, to:value } : undefined };
  }
  const def = CONSTRUCT_DEFS.find(t => t.id === id);
  if (!def || !item) return { error: pickHint(state) };
  const refs = !ids.length && id === 'midpoint' && item.kind === 'segment' && item.from && item.to
    ? [item.from,item.to] : [...ids,item.id];
  if (new Set(refs).size !== refs.length) return { error:'请选择不同的对象' };
  const values: Record<string,string> = {};
  for (const [i,ref] of refs.entries()) {
    const role = def.roles[i];
    if (!role || !roleOptions(role,spec).some(o => o.id === ref)) return { error: pickHint(state) };
    values[role.key] = ref;
  }
  if (refs.length < def.roles.length) return { next: { ...state, ids:refs } };
  const object = def.build(values,state.index === 'auto' ? 0 : state.index,spec);
  return object ? { object } : { error:'请检查所选对象' };
}
