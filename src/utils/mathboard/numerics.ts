import type { MathNode, FunctionNode, OperatorNode, ParenthesisNode, SymbolNode } from 'mathjs';

type Scope = Record<string, number>;
type Scalar = (s: Scope) => number;
type Sample = (x: number) => number;

const unary = new Map<string, Sample>([
  ['sin', Math.sin], ['cos', Math.cos], ['tan', Math.tan], ['exp', Math.exp],
  ['abs', Math.abs], ['sqrt', Math.sqrt], ['log', Math.log], ['floor', Math.floor],
  ['ceil', Math.ceil], ['sinh', Math.sinh], ['cosh', Math.cosh], ['tanh', Math.tanh],
]);

/** Called only after scalar AST validation. Avoid a mathjs scope wrapper and
 * typed dispatch for every cell of a contour or quadrature grid. */
export function realSampler(node: MathNode): Scalar {
  if (node.type === 'ParenthesisNode') return realSampler((node as ParenthesisNode).content);
  if (node.type === 'ConstantNode') {
    const value = Number((node as { value?: unknown }).value);
    return () => value;
  }
  if (node.type === 'SymbolNode') {
    const name = (node as SymbolNode).name;
    if (name === 'pi') return () => Math.PI;
    if (name === 'e') return () => Math.E;
    if (!['tau','phi','LN2','LN10','LOG2E','LOG10E','SQRT1_2','SQRT2'].includes(name))
      return s => s[name] ?? NaN;
  }
  if (node.type === 'OperatorNode') {
    const op = node as OperatorNode;
    const [a,b] = op.args.map(realSampler);
    switch (op.fn) {
      case 'add': return s => a(s) + b(s);
      case 'subtract': return s => a(s) - b(s);
      case 'multiply': return s => a(s) * b(s);
      case 'divide': return s => a(s) / b(s);
      case 'pow': return s => Math.pow(a(s), b(s));
      case 'unaryMinus': return s => -a(s);
      case 'unaryPlus': return a;
    }
  }
  if (node.type === 'FunctionNode') {
    const {fn: { name }, args} = node as FunctionNode;
    const fn = unary.get(name);
    if (fn && args.length === 1) {
      const a = realSampler(args[0]);
      return s => fn(a(s));
    }
    if (name === 'boardIntegral' || name === 'boardSum' || name === 'boardProduct') {
      if (args.length !== 3 || args.some(arg => arg.filter(n => n.type === 'FunctionNode' &&
        /^board(Integral|Sum|Product)$/.test((n as FunctionNode).fn.name)).length))
        throw new Error('请拆分嵌套积分或求和');
      const [body, lo, hi] = args.map(realSampler);
      return scope => {
        const s = { ...scope };
        const a = lo(scope), b = hi(scope);
        if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
        if (name === 'boardIntegral') return integrate(t => { s.jjBound = t; return body(s); }, a, b);
        if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || b - a > 4096) return NaN;
        let result = name === 'boardSum' ? 0 : 1;
        for (let k = a; k <= b; k++) {
          s.jjBound = k;
          result = name === 'boardSum' ? result + body(s) : result * body(s);
          if (!Number.isFinite(result)) return NaN;
        }
        return result;
      };
    }
    if (name === 'boardChoose' && args.length === 2) {
      const [n,k] = args.map(realSampler);
      return s => {
        const count = n(s), selected = k(s);
        if (!Number.isSafeInteger(count) || !Number.isSafeInteger(selected) || count < 0) return NaN;
        if (selected < 0 || selected > count) return 0;
        let value = 1;
        for (let i = 1; i <= Math.min(selected,count-selected); i++) {
          value *= (count - i + 1) / i;
          if (!Number.isFinite(value)) return NaN;
        }
        return value;
      };
    }
    if ((name === 'boardIf' || name === 'boardEqual') && args.length === 4) {
      const [a,b,yes,no] = args.map(realSampler);
      return s => {
        const left = a(s), right = b(s);
        if (!Number.isFinite(left) || !Number.isFinite(right)) return NaN;
        return (name === 'boardEqual' ? left === right : left < right) ? yes(s) : no(s);
      };
    }
  }
  const compiled = node.compile();
  return s => {
    const value = compiled.evaluate(s);
    return typeof value === 'number' ? value : NaN;
  };
}

// Symmetric, open Gauss-Legendre rules avoid sampling removable endpoint holes.
const gauss8 = [[0.18343464249565,0.36268378337836],[0.52553240991633,0.31370664587789],
  [0.79666647741363,0.22238103445337],[0.96028985649754,0.10122853629038]];
const gauss4 = [[0.33998104358486,0.65214515486255],[0.86113631159405,0.34785484513745]];

export function integrate(f: Sample, a: number, b: number): number {
  if (a === b) return 0;
  let remaining = 256;
  function interval(l: number, r: number, depth: number): number {
    if (--remaining < 0) return NaN;
    const mid = (l + r) / 2, half = (r - l) / 2;
    function estimate(rule: number[][]) {
      let sum = 0;
      for (const [x,w] of rule) sum += w * (f(mid - half * x) + f(mid + half * x));
      return sum * half;
    }
    const fine = estimate(gauss8);
    if (!Number.isFinite(fine)) return NaN;
    if (Math.abs(fine - estimate(gauss4)) <= 1e-9 * (1 + Math.abs(fine))) return fine;
    if (depth <= 0) return NaN;
    return interval(l,mid,depth - 1) + interval(mid,r,depth - 1);
  }
  // Split even symmetric intervals so opposite divergent halves don't cancel.
  const m = (a + b) / 2;
  const value = interval(a,m,24) + interval(m,b,24);
  if (Number.isFinite(value)) return value;
  // The square substitution resolves integrable endpoint singularities such
  // as 1/sqrt(x). Use an open rule again and retain the convergence check.
  remaining = 256;
  const original = f;
  const half = (b - a) / 2;
  f = t => original(a + half * t * t) * (2 * half * t);
  const first = interval(0,1,18);
  f = t => original(b - half * t * t) * (2 * half * t);
  return first + interval(0,1,18);
}

export function improperIntegral(f: Sample, a: number, b: number): number {
  if (a === b) return NaN;
  if (b < a) return -improperIntegral(f,b,a);
  if (a === -Infinity && b === Infinity) return improperIntegral(f,a,0) + improperIntegral(f,0,b);
  const direction = a === -Infinity ? -1 : 1;
  const start = direction === -1 ? b : a;
  return integrate(t => f(start + direction * t / (1 - t)) / ((1 - t) ** 2),0,1);
}

export function limit(f: Sample, at: number, side: 'left' | 'right' | 'both') {
  function approach(direction: number) {
    const values: number[] = [];
    for (let i = 0; i < 21; i++) {
      const h = Math.pow(0.36, i + 1);
      const x = Number.isFinite(at) ? at + direction * Math.max(1, Math.abs(at)) * h : Math.sign(at) / h;
      const value = f(x);
      if (!Number.isFinite(value)) {
        // Fast exponential divergence may overflow before the final sample.
        if (values.length >= 4 && Math.abs(values.at(-1)!) > 1e100 &&
            values.slice(-4).every((v,i,arr) => !i || v / arr[i-1] > 2)) return Math.sign(values.at(-1)!) * Infinity;
        values.length = 0;
        continue;
      }
      values.push(value);
      if (values.length < 7) continue;
      const tail = values.slice(-5);
      // Extrapolate geometrically decaying errors, including square roots.
      const estimates = tail.slice(2).map((c,j) => {
        const a = tail[j], b = tail[j+1], q = (c - b) / (b - a);
        return Math.abs(q) < 0.9 ? c + (c - b) * q / (1 - q) : c;
      });
      const tol = 1e-8 * Math.max(1,Math.abs(value));
      if (Math.max(...estimates) - Math.min(...estimates) < tol &&
          Math.abs(value - estimates[2]) < 1e-4 * Math.max(1,Math.abs(value))) return estimates[2];
    }
    if (values.length >= 7 && Math.abs(values.at(-1)!) > 1e6 &&
        values.slice(-7).every((v,i,arr) => !i || v / arr[i-1] > 1.1)) return Math.sign(values.at(-1)!) * Infinity;
    if (values.length >= 12) {
      const differences = values.slice(-9).map((v,i) => v - values[values.length - 10 + i]);
      const last = differences.at(-1)!;
      // log(x) at 0+ diverges linearly on a geometric sampling sequence.
      if (Math.abs(last) > 1e-5 && differences.every(d => Math.abs(d / last - 1) < 1e-5))
        return Math.sign(last) * Infinity;
    }
    return NaN;
  }
  if (!Number.isFinite(at) || side !== 'both') return approach(side === 'left' ? -1 : 1);
  const left = approach(-1), right = approach(1);
  if (left === right) return left;
  if (!Number.isFinite(left + right) || Math.abs(left-right) > 1e-7 * Math.max(1,Math.abs(left),Math.abs(right))) return NaN;
  return (left + right) / 2;
}
