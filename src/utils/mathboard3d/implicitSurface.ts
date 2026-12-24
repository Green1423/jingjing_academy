import type { CompiledScalarExpression, ScalarExpressionScope } from '../mathboard/scalarExpr';

type Vertex = { x: number; y: number; z: number };
type Axis = 'x' | 'y' | 'z';

/**
 * Surface nets. Each grid edge that crosses the level set contributes one
 * intersection to its four incident cells. Joining their averaged vertices
 * yields a quad, including partial cells along the sampling box boundary.
 */
export function sampleImplicitSurface(
  fn: CompiledScalarExpression, parameters: ScalarExpressionScope,
  min: Vertex, max: Vertex, resolution: number,
): Vertex[][] {
  const n = resolution;
  const side = n + 1;
  const stride = n + 2;
  const xs = (axis: Axis) => Array.from({ length: side }, (_, i) => min[axis] + (max[axis] - min[axis]) * i / n);
  const x = xs('x'), y = xs('y'), z = xs('z');
  const scope = { ...parameters, x: 0, y: 0, z: 0 };
  const values = new Float64Array(side ** 3);
  let index = 0;
  for (scope.z of z) for (scope.y of y) for (scope.x of x) {
    values[index++] = fn(scope) ?? NaN;
  }

  const cells = new Map<number, Vertex & { count: number }>();
  const quads: Vertex[][] = [];
  function accumulate(id: number) {
    let p = cells.get(id);
    if (!p) {
      p = { x: 0, y: 0, z: 0, count: 0 };
      cells.set(id, p);
    }
    p.x += scope.x;
    p.y += scope.y;
    p.z += scope.z;
    p.count++;
    return p;
  }
  function edge(axis: Axis, end: number, a: number, b: number, cell: number, u: number, v: number) {
    if ((a < 0) === (b < 0) || !Number.isFinite(a) || !Number.isFinite(b)) return;
    const start = scope[axis];
    scope[axis] = start + (end - start) * (a / (a - b));
    // A pole can also flip sign. Reject divergent or undefined intersections.
    const residual = fn(scope);
    if (residual !== null && Math.abs(residual) < Math.max(Math.abs(a), Math.abs(b))) {
      const quad = [accumulate(cell), accumulate(cell - u), accumulate(cell - u - v), accumulate(cell - v)];
      quads.push(a < 0 ? quad : quad.reverse());
    }
    scope[axis] = start;
  }
  index = 0;
  for (let k = 0; k <= n; k++) for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++, index++) {
    scope.x = x[i]; scope.y = y[j]; scope.z = z[k];
    const cell = (k + 1) * stride ** 2 + (j + 1) * stride + i + 1;
    const a = values[index];
    if (i < n) edge('x', x[i + 1], a, values[index + 1], cell, stride, stride ** 2);
    if (j < n) edge('y', y[j + 1], a, values[index + side], cell, stride ** 2, 1);
    if (k < n) edge('z', z[k + 1], a, values[index + side ** 2], cell, 1, stride);
  }
  for (const p of cells.values()) {
    p.x /= p.count;
    p.y /= p.count;
    p.z /= p.count;
  }
  return quads;
}
