import type { MathBoardViewport } from '@/types/mathboard';
import { parse, type MathNode, type OperatorNode, type ParenthesisNode, type FunctionNode, type SymbolNode } from 'mathjs';
import { realSampler } from './numerics';
import { normalizeScalarNotation, compileNumericExpression } from './expr';

// Powers and absolute values hide the sign change used by marching squares.
// This reduction is valid only when the other side vanishes across the view.
function zeroFactor(node: MathNode): MathNode {
  if (node.type === 'ParenthesisNode') return zeroFactor((node as ParenthesisNode).content);
  if (node.type === 'OperatorNode') {
    const {fn,args} = node as OperatorNode;
    if (fn === 'pow' && /^[1-9]\d*$/.test(args[1].toString())) return zeroFactor(args[0]);
  }
  if (node.type === 'FunctionNode') {
    const {fn,args} = node as FunctionNode;
    if (fn.name === 'abs' && args.length === 1) return zeroFactor(args[0]);
  }
  return node;
}

// A slider can turn a product like 4*a*x into zero. Test axis-free
// factors once per slider change, never infer a zero from sampled points.
function zeroProduct(node: MathNode): (scope: Record<string, number>) => boolean {
  if (node.type === 'ParenthesisNode') return zeroProduct((node as ParenthesisNode).content);
  if (node.type === 'OperatorNode' && (node as OperatorNode).fn === 'multiply') {
    const [a,b] = (node as OperatorNode).args.map(zeroProduct);
    return scope => a(scope) || b(scope);
  }
  if (node.filter(n => n.type === 'SymbolNode' && ['x','y'].includes((n as SymbolNode).name)).length)
    return () => false;
  const value = realSampler(node);
  return scope => {
    try { return value(scope) === 0; }
    catch { return false; }
  };
}

function compileSide(node: MathNode, other: MathNode) {
  const full = realSampler(node);
  const factor = zeroFactor(node);
  if (factor === node) return () => full;
  const reduced = realSampler(factor);
  const vanishes = zeroProduct(other);
  return (scope: Record<string, number>) => vanishes(scope) ? reduced : full;
}

/** Equality in a function's expr stores a level set, as in the 3D surface editor.
 * Compile each side once, then reuse one scope throughout a sampling pass. */
export function compileLevelSet(expression: string) {
  const parts = expression.split('=');
  if (parts.length !== 2) return null;
  const left = compileNumericExpression(parts[0]), right = compileNumericExpression(parts[1]);
  if (!left || !right) return null;
  const [lhs, rhs] = parts.map(part => parse(normalizeScalarNotation(part)));
  const first = compileSide(lhs,rhs), second = compileSide(rhs,lhs);
  return (scope: Record<string, number>) => {
    const a = first(scope), b = second(scope);
    return (x: number, y: number) => {
      scope.x = x;
      scope.y = y;
      try { return a(scope) - b(scope); }
      catch { return NaN; }
    };
  };
}

type Point = [number, number];

/** Marching squares. Break paths at missing samples and poles, and use the
 * actual centre value to disambiguate cells with four crossings. */
export function traceLevelSet(f: (x: number, y: number) => number, view: MathBoardViewport,
  width: number, height: number) {
  const xs: number[] = [], ys: number[] = [];
  const cols = Math.max(32, Math.min(192, Math.ceil(width / 7)));
  const rows = Math.max(24, Math.min(144, Math.ceil(height / 7)));
  const dx = (view.xMax - view.xMin) / cols, dy = (view.yMax - view.yMin) / rows;
  if (!(dx > 0 && dy > 0)) return { xs, ys };
  function crossing(x: number, y: number, u: number, v: number, a: number, b: number): Point | null {
    if ((a < 0) === (b < 0)) return null;
    const scale = Math.max(Math.abs(a), Math.abs(b));
    // A sign flip alone also occurs across 1/x. Refine the bracket and
    // require a decreasing residual before accepting an edge.
    for (let i = 0; i < 7; i++) {
      const t = i === 0 ? a / (a - b) : 0.5;
      const px = x + u * t, py = y + v * t;
      const value = f(px, py);
      if (!Number.isFinite(value)) return null;
      if (Math.abs(value) <= scale * 0.03) return [px, py];
      if ((a < 0) === (value < 0)) {
        x = px; y = py; u *= 1 - t; v *= 1 - t; a = value;
      } else { u *= t; v *= t; b = value; }
    }
    return null;
  }
  function segment(a: Point | null, b: Point | null) {
    if (!a || !b || a[0] === b[0] && a[1] === b[1]) return;
    xs.push(a[0], b[0], NaN);
    ys.push(a[1], b[1], NaN);
  }
  const prev = new Float64Array(cols + 1);
  const horizontal: (Point | null)[] = [];
  for (let j = 0; j <= rows; j++) {
    const y = view.yMin + j * dy;
    let left: Point | null = null;
    let a = NaN, d = NaN;
    for (let i = 0; i <= cols; i++) {
      const x = view.xMin + i * dx, b = prev[i], c = f(x, y);
      prev[i] = c;
      const right = j && Number.isFinite(b) && Number.isFinite(c) ? crossing(x, y - dy, 0, dy, b, c) : null;
      const top = i && Number.isFinite(d) && Number.isFinite(c) ? crossing(x - dx, y, dx, 0, d, c) : null;
      const bottom = horizontal[i];
      horizontal[i] = top;
      if (i && j && (top || right || left || bottom) && Number.isFinite(a + b + c + d)) {
        if (top && right && left && bottom) {
          const mid = f(x - dx / 2, y - dy / 2);
          if ((mid < 0) === (a < 0)) { segment(bottom, right); segment(top, left); }
          else { segment(bottom, left); segment(top, right); }
        } else {
          const edges = [bottom, right, top, left].filter(p => p !== null);
          if (edges.length === 2) segment(edges[0], edges[1]);
        }
      }
      a = b; d = c; left = right;
    }
  }
  return { xs, ys };
}

/** Intersect the same disconnected segments that traceLevelSet draws.
 * The line is c + a*x + b*y = 0, including constructed lines with a point at infinity. */
export function intersectLevelSetLine(xs: readonly number[], ys: readonly number[],
  [c,a,b]: readonly number[], index: number,
  bounds?: { start: Point; end: Point; ray: boolean }): Point | null {
  const norm = Math.hypot(a,b);
  if (!Number.isFinite(c) || !Number.isFinite(norm) || !norm) return null;
  // Use the dominant coordinate for stable ordering and for clipping finite paths.
  const axis = Math.abs(b) >= Math.abs(a) ? 0 : 1;
  const epsilon = 1e-9;
  let lo = -Infinity, hi = Infinity;
  if (bounds) {
    const start = bounds.start[axis], end = bounds.end[axis];
    if (!Number.isFinite(start) || !Number.isFinite(end) || start === end) return null;
    if (start < end) { lo = start; if (!bounds.ray) hi = end; }
    else { hi = start; if (!bounds.ray) lo = end; }
  }
  const hits: Point[] = [];
  for (let i = 1; i < xs.length; i++) {
    const x = xs[i-1], y = ys[i-1], u = xs[i], v = ys[i];
    const d = c+a*x+b*y, e = c+a*u+b*v;
    if (!Number.isFinite(d) || !Number.isFinite(e)) continue;
    const onStart = Math.abs(d) <= epsilon*norm, onEnd = Math.abs(e) <= epsilon*norm;
    if (onStart && onEnd) continue; // A coincident edge has no isolated intersection.
    if (!onStart && !onEnd && (d < 0) === (e < 0)) continue;
    const t = onStart ? 0 : onEnd ? 1 : d/(d-e);
    const hit: Point = [x+t*(u-x),y+t*(v-y)];
    if (hit[axis] >= lo-epsilon && hit[axis] <= hi+epsilon) hits.push(hit);
  }
  hits.sort((p,q) => p[axis]-q[axis]);
  // Adjacent cells often share a vertex exactly on the line. Count it once.
  let last = -Infinity;
  for (const hit of hits) {
    if (hit[axis] - last <= epsilon) continue;
    if (index-- === 0) return hit;
    last = hit[axis];
  }
  return null;
}
