/**
 * GeoGebra-like "代数区" presentation helpers: group board objects by category
 * and render human-readable defining equations / formulas from the spec.
 *
 * Pure display logic (uses mathjs through expr.ts, so it lives in the lazy
 * math-board chunk). Never mutates the spec.
 */
import type { MathBoardObject, MathBoardObjectKind, MathBoardSpec } from '@/types/mathboard';
import { compileNumericExpression, formatMathNumber } from './expr';

export type MathBoardAlgebraGroupId =
  | 'points'
  | 'lines'
  | 'circles'
  | 'polygons'
  | 'functions'
  | 'angles'
  | 'measures'
  | 'sliders';

export interface MathBoardAlgebraGroup {
  id: MathBoardAlgebraGroupId;
  label: string;
  kinds: MathBoardObjectKind[];
  objects: MathBoardObject[];
}

const GROUP_DEFS: Omit<MathBoardAlgebraGroup, 'objects'>[] = [
  { id: 'points', label: '点', kinds: ['point'] },
  { id: 'lines', label: '线', kinds: ['segment', 'line', 'ray', 'vector'] },
  { id: 'circles', label: '圆', kinds: ['circle'] },
  { id: 'polygons', label: '多边形', kinds: ['polygon'] },
  { id: 'functions', label: '函数', kinds: ['function'] },
  { id: 'angles', label: '角', kinds: ['angle'] },
  { id: 'measures', label: '度量', kinds: ['measure'] },
  { id: 'sliders', label: '滑动条', kinds: ['slider'] },
];

/** Objects grouped in GeoGebra-like category order; empty groups are omitted. */
export function groupMathBoardObjects(spec: MathBoardSpec): MathBoardAlgebraGroup[] {
  const out: MathBoardAlgebraGroup[] = [];
  for (const def of GROUP_DEFS) {
      const objects = spec.objects.filter(
        (o) => !(o.kind === 'point' && o.helper === true) && def.kinds.includes(o.kind),
      );
    if (objects.length > 0) out.push({ ...def, objects });
  }
  return out;
}

function scopeOf(spec: MathBoardSpec): Record<string, number> {
  const scope: Record<string, number> = {};
  for (const o of spec.objects) if (o.kind === 'slider') scope[o.name] = o.value;
  return scope;
}

interface NumericPoint { x: number; y: number; }

/** Numeric coordinates when they can be evaluated from current slider values (midpoints resolved too). */
function resolvePoint(id: string | undefined, spec: MathBoardSpec, scope: Record<string, number>, depth = 0): NumericPoint | null {
  if (!id || depth > 6) return null;
  const p = spec.objects.find((o) => o.id === id);
  if (!p || p.kind !== 'point') return null;
  if (p.construct) {
    if (p.construct.type === 'midpoint') {
      const a = resolvePoint(p.construct.a, spec, scope, depth + 1);
      const b = resolvePoint(p.construct.b, spec, scope, depth + 1);
      if (a && b) return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
    return null;
  }
  const fx = compileNumericExpression(p.x);
  const fy = compileNumericExpression(p.y);
  if (!fx || !fy) return null;
  const x = fx(scope), y = fy(scope);
  if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

function pointName(spec: MathBoardSpec, id: string | undefined): string {
  if (!id) return '?';
  const p = spec.objects.find((o) => o.id === id);
  return (p?.kind === 'point' && p.label?.trim()) || id;
}

function lineName(spec: MathBoardSpec, id: string | undefined): string {
  if (!id) return '?';
  const o = spec.objects.find((x) => x.id === id);
  return o?.label?.trim() || id;
}

const fmt = (n: number, digits = 2): string => formatMathNumber(n, digits);
const isZero = (n: number): boolean => Math.abs(n) < 1e-9;

function signedTail(value: number, digits = 3): string {
  return `${value < 0 ? ' - ' : ' + '}${fmt(Math.abs(value), digits)}`;
}

/** y = m x + k (or "x = c" for vertical lines). */
function lineEquation(a: NumericPoint, b: NumericPoint): string | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return null;
  if (Math.abs(dx) < 1e-9) return `x = ${fmt(a.x, 3)}`;
  const m = Number((dy / dx).toFixed(3));
  const k = Number((a.y - m * a.x).toFixed(3));
  let s = 'y = ';
  if (isZero(m)) s += '0';
  else if (Math.abs(m - 1) < 1e-9) s += 'x';
  else if (Math.abs(m + 1) < 1e-9) s += '-x';
  else s += `${fmt(m, 3)}x`;
  if (!isZero(k)) s += signedTail(k, 3);
  return s;
}

function squareTerm(variable: 'x' | 'y', offset: number): string {
  const off = Number(offset.toFixed(3));
  if (isZero(off)) return `${variable}²`;
  return `(${variable} ${off > 0 ? '-' : '+'} ${fmt(Math.abs(off), 3)})²`;
}

function circleEquation(obj: Extract<MathBoardObject, { kind: 'circle' }>, spec: MathBoardSpec, scope: Record<string, number>): { eq: string; meta: string } | null {
  const center = resolvePoint(obj.center, spec, scope);
  if (!center) return null;
  let radius: number | null = null;
  if (obj.through) {
    const through = resolvePoint(obj.through, spec, scope);
    if (through) radius = Math.hypot(through.x - center.x, through.y - center.y);
  } else if (obj.radius !== undefined) {
    const rFn = compileNumericExpression(obj.radius);
    if (rFn) radius = rFn(scope);
  }
  if (radius === null || !Number.isFinite(radius)) return null;
  const r = Math.abs(radius);
  const r2 = Number((r * r).toFixed(4));
  return {
    eq: `${squareTerm('x', center.x)} + ${squareTerm('y', center.y)} = ${fmt(r2, 3)}`,
    meta: `圆心 ${pointName(spec, obj.center)}，半径 r = ${fmt(r, 3)}`,
  };
}

function polygonEquation(obj: Extract<MathBoardObject, { kind: 'polygon' }>, spec: MathBoardSpec): string {
  const verts = obj.vertices.map((id) => pointName(spec, id)).join(', ');
  const name = obj.label?.trim();
  return name ? `${name} = 多边形(${verts})` : `多边形(${verts})`;
}

function pointConstructFormula(obj: Extract<MathBoardObject, { kind: 'point' }>, spec: MathBoardSpec): string {
  const c = obj.construct;
  if (!c) return '';
  switch (c.type) {
    case 'midpoint': return `中点(${pointName(spec, c.a)}, ${pointName(spec, c.b)})`;
    case 'intersection': return `交点(${lineName(spec, c.a)}, ${lineName(spec, c.b)}, ${Math.max(0, Math.round(c.index ?? 0))})`;
    case 'perpendicularFoot': return `垂足(${pointName(spec, c.point)}, ${lineName(spec, c.line)})`;
    case 'circumcenter': return `外心(${pointName(spec, c.a)}, ${pointName(spec, c.b)}, ${pointName(spec, c.c)})`;
    default: return '派生点';
  }
}

function linearEquation(obj: Extract<MathBoardObject, { kind: 'segment' | 'line' | 'ray' | 'vector' }>, spec: MathBoardSpec, scope: Record<string, number>): { eq: string; meta: string } {
  const name = obj.label?.trim() || '';
  if (obj.kind === 'line' && obj.construct) {
    const c = obj.construct;
    const prefix = name ? `${name} = ` : '';
    switch (c.type) {
      case 'parallel': return { eq: `${prefix}过 ${pointName(spec, c.through)} 且平行于 ${lineName(spec, c.line)} 的直线`, meta: '' };
      case 'perpendicular': return { eq: `${prefix}过 ${pointName(spec, c.through)} 且垂直于 ${lineName(spec, c.line)} 的直线`, meta: '' };
      case 'perpendicularBisector': return { eq: `${prefix}${pointName(spec, c.a)}、${pointName(spec, c.b)} 的垂直平分线`, meta: '' };
      case 'angleBisector': return { eq: `${prefix}∠${pointName(spec, c.from)}${pointName(spec, c.vertex)}${pointName(spec, c.to)} 的角平分线`, meta: '' };
      default: return { eq: `${prefix}直线`, meta: '' };
    }
  }
  const from = obj.from, to = obj.to;
  const aName = pointName(spec, from);
  const bName = pointName(spec, to);
  const a = resolvePoint(from, spec, scope);
  const b = resolvePoint(to, spec, scope);
  if (obj.kind === 'segment') {
    const meta = a && b ? `长度 = ${fmt(Math.hypot(b.x - a.x, b.y - a.y), 3)}` : '';
    return { eq: `${name ? `${name} = ` : ''}线段(${aName}, ${bName})`, meta };
  }
  if (obj.kind === 'ray') {
    return { eq: `${name ? `${name} = ` : ''}射线(${aName} → ${bName})`, meta: '' };
  }
  if (obj.kind === 'vector') {
    const fromObj = spec.objects.find((o) => o.id === from);
    const toObj = spec.objects.find((o) => o.id === to);
    if (
      fromObj?.kind === 'point' &&
      fromObj.helper === true &&
      toObj?.kind === 'point' &&
      toObj.helper === true
    ) {
      const meta = a && b
        ? `当前分量 (${fmt(b.x - a.x, 3)}, ${fmt(b.y - a.y, 3)}) · 长度 = ${fmt(Math.hypot(b.x - a.x, b.y - a.y), 3)}`
        : '';
      return {
        eq: `${name || 'v'} = (${String(toObj.x ?? '?')}, ${String(toObj.y ?? '?')})`,
        meta,
      };
    }
    const meta = a && b ? `(${fmt(b.x - a.x, 3)}, ${fmt(b.y - a.y, 3)})` : '';
    return { eq: `${name ? `${name} = ` : ''}向量(${aName} → ${bName})`, meta };
  }
  // kind === 'line' through two points
  if (a && b) {
    const eq = lineEquation(a, b);
    if (eq) return { eq: name ? `${name}: ${eq}` : eq, meta: '' };
  }
  return { eq: `${name ? `${name}: ` : ''}过 ${aName}、${bName} 的直线`, meta: '' };
}

/**
 * Single-line defining formula for a board object, GeoGebra algebra-view
 * style (point coordinates, line equations, circle equations, f(x) = ...).
 */
export function mathBoardObjectEquation(obj: MathBoardObject, spec: MathBoardSpec): string {
  const scope = scopeOf(spec);
  switch (obj.kind) {
    case 'point': {
      const name = obj.label?.trim() || obj.id;
      if (obj.construct) return `${name} = ${pointConstructFormula(obj, spec)}`;
      const p = resolvePoint(obj.id, spec, scope);
      if (p) return `${name} = (${fmt(p.x, 2)}, ${fmt(p.y, 2)})`;
      return `${name} = (${String(obj.x ?? '?')}, ${String(obj.y ?? '?')})`;
    }
    case 'segment':
    case 'line':
    case 'ray':
    case 'vector':
      return linearEquation(obj, spec, scope).eq;
    case 'circle': {
      const name = obj.label?.trim();
      const numeric = circleEquation(obj, spec, scope);
      if (numeric) return `${name ? `${name}: ` : ''}${numeric.eq}`;
      const center = pointName(spec, obj.center);
      if (obj.through) return `${name ? `${name}: ` : ''}圆心 ${center}，过点 ${pointName(spec, obj.through)}`;
      return `${name ? `${name}: ` : ''}圆心 ${center}，半径 ${String(obj.radius ?? '?')}`;
    }
    case 'polygon':
      return polygonEquation(obj, spec);
    case 'function': {
      const base = obj.label?.trim() || 'f';
      const fn = base.endsWith('(x)') ? base : `${base}(x)`;
      return `${fn} = ${obj.expr}`;
    }
    case 'slider':
      return `${obj.name} = ${fmt(obj.value, 4)}`;
    case 'angle': {
      const inner = `∠${pointName(spec, obj.from)}${pointName(spec, obj.vertex)}${pointName(spec, obj.to)}`;
      return obj.label?.trim() ? `${obj.label.trim()} = ${inner}` : inner;
    }
    case 'measure': {
      const metric = obj.metric;
      const fallback = metric === 'distance' ? 'd' : metric === 'slope' ? 'k' : metric === 'area' ? 'S' : 'θ';
      const name = obj.label?.trim() || fallback;
      if (metric === 'area') return `${name} = 面积(${obj.polygon ? (spec.objects.find((o) => o.id === obj.polygon)?.label?.trim() || obj.polygon) : '?'})`;
      if (metric === 'angle') return `${name} = 角度(${pointName(spec, obj.a)}, ${pointName(spec, obj.vertex)}, ${pointName(spec, obj.b)})`;
      const label = metric === 'distance' ? '距离' : '斜率';
      return `${name} = ${label}(${pointName(spec, obj.a)}, ${pointName(spec, obj.b)})`;
    }
    default:
      return '';
  }
}

/**
 * Defining expression shown when the learner edits an object's original
 * formula from the algebra list. It deliberately keeps the stored defining
 * expressions (point x/y, function rhs, slider value / circle equation)
 * instead of rounded display coordinates. Derived constructions have no
 * independent defining expression and return null.
 */
export function mathBoardObjectOriginalExpression(
  obj: MathBoardObject,
  spec: MathBoardSpec,
): string | null {
  switch (obj.kind) {
    case 'point': {
      if (obj.construct || obj.helper) return null;
      const name = obj.label?.trim() || 'P';
      return `${name} = (${String(obj.x ?? '0')}, ${String(obj.y ?? '0')})`;
    }
    case 'function': {
      const raw = obj.label?.trim() || 'f';
      const name = raw.replace(/\(x\)\s*$/i, '');
      return `${name}(x) = ${obj.expr}`;
    }
    case 'slider':
      return `${obj.name} = ${obj.value}`;
    case 'circle': {
      const equation = circleEquation(obj, spec, scopeOf(spec));
      return equation?.eq ?? null;
    }
    default:
      return null;
  }
}

/** Secondary definition / range line shown under the equation. */
export function mathBoardObjectMeta(obj: MathBoardObject, spec: MathBoardSpec): string {
  const scope = scopeOf(spec);
  switch (obj.kind) {
    case 'point': {
      if (obj.construct) return '派生点 · 随引用对象自动更新';
      const x = String(obj.x ?? ''), y = String(obj.y ?? '');
      if (/[A-Za-z_]/.test(x) || /[A-Za-z_]/.test(y)) return `定义：x = ${x}，y = ${y}`;
      return obj.fixed ? '自由点（已锁定）' : '';
    }
    case 'segment':
    case 'line':
    case 'ray':
    case 'vector':
      return linearEquation(obj, spec, scope).meta;
    case 'circle': {
      const numeric = circleEquation(obj, spec, scope);
      if (numeric) return numeric.meta;
      return obj.through ? '' : `半径 = ${String(obj.radius ?? '?')}`;
    }
    case 'function': {
      const hasMin = obj.xMin !== undefined, hasMax = obj.xMax !== undefined;
      if (hasMin || hasMax) return `定义域：[${hasMin ? String(obj.xMin) : '视口左边界'}, ${hasMax ? String(obj.xMax) : '视口右边界'}]`;
      return '';
    }
    case 'slider':
      return `范围 [${fmt(obj.min, 4)}, ${fmt(obj.max, 4)}]，步长 ${fmt(obj.step, 4)}`;
    case 'angle':
      return obj.showValue === false ? '派生角 · 不显示角度值' : '派生角 · 显示角度值';
    case 'measure':
      return '度量值随图形实时计算';
    case 'polygon':
      return obj.showValue ? '显示面积' : '';
    default:
      return '';
  }
}
