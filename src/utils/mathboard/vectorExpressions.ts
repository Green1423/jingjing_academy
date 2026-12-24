/** Resolve vector algebra into ordinary scalar expressions for both boards. */
import { parse, type FunctionNode, type MathNode, type OperatorNode, type ParenthesisNode, type SymbolNode } from 'mathjs';
import { compileScalarExpression, formatScalarNumber, isScalarMathConstant, isScalarMathFunction } from './scalarExpr';

export type VectorComponentExpressions = readonly string[];
type Vectors = Map<string, VectorComponentExpressions>;
type Value = string | string[];
type Result =
  | { ok: true; kind: 'scalar'; value: number; display: string }
  | { ok: true; kind: 'vector'; components: string[]; display: string }
  | { ok: false; error: string };

class VectorExpressionError extends Error {}

export function usesVector(text: string, vectors: Vectors): boolean {
  return /\b(?:dot|cross|norm|unit|angle|proj|vector)\s*\(/.test(text)
    || (text.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []).some(token => vectors.has(token));
}

// mathjs treats parentheses as grouping only. Mark tuple literals, leaving
// function argument lists (including nested min/max calls) and groups intact.
function vectorTuples(text: string): string {
  const stack: number[] = [];
  const chars = text.split('');
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') {
      const call = /[A-Za-z_]\w*\s*$/.test(text.slice(0, i));
      stack.push(call ? -1 : i);
    } else if (text[i] === ')') stack.pop();
    else if (text[i] === ',') {
      const start = stack.at(-1);
      if (start !== undefined && start >= 0) chars[start] = 'vector(';
    }
  }
  return chars.join('');
}

// Preserve the cross sign between vector names before scalar × is normalized to *.
export function expandCrossSign(text: string, vectors: Vectors): string {
  return text.replace(/\b([A-Za-z_]\w*)\s*×\s*([A-Za-z_]\w*)\b/g, (all, a, b) =>
    vectors.has(a) && vectors.has(b) ? 'cross(' + a + ',' + b + ')' : all);
}

const mul = (a: string, b: string) => '(' + a + ')*(' + b + ')';
const dot = (a: string[], b: string[]) => a.map((x, i) => mul(x, b[i])).join('+');
const norm = (a: string[]) => 'hypot(' + a.join(',') + ')';

function operation(name: string, args: Value[], dimension: number): Value {
  if (name === 'vector') {
    if (args.length !== dimension || !args.every(v => typeof v === 'string')) {
      throw new VectorExpressionError('请使用 ' + dimension + ' 个标量分量定义向量');
    }
    return args;
  }
  if (isScalarMathFunction(name) && args.every(v => typeof v === 'string')) return name + '(' + args.join(',') + ')';
  const [a, b] = args;
  if (Array.isArray(a) && args.length === 1) {
    if (name === 'norm' || name === 'abs') return norm(a);
    if (name === 'unit') return a.map(x => '(' + x + ')/' + norm(a));
  }
  if (Array.isArray(a) && Array.isArray(b) && args.length === 2) {
    if (name === 'dot') return dot(a, b);
    if (name === 'cross') {
      const det = (i: number, j: number) => mul(a[i], b[j]) + '-' + mul(a[j], b[i]);
      return dimension === 2 ? det(0, 1) : [det(1, 2), det(2, 0), det(0, 1)];
    }
    if (name === 'angle') {
      const cosine = '(' + dot(a, b) + ')/(' + norm(a) + '*' + norm(b) + ')';
      return 'acos(max(-1,min(1,' + cosine + ')))';
    }
    if (name === 'proj') return b.map(x => mul(x, dot(a, b)) + '/(' + dot(b, b) + ')');
  }
  if (['dot', 'cross', 'angle', 'proj'].includes(name)) {
    const missing = args.find(v => typeof v === 'string' && /^[A-Za-z_]\w*$/.test(v));
    if (missing) {
      const example = dimension === 2 ? '(3,4)' : '(1,2,3)';
      throw new VectorExpressionError('请先定义向量 ' + missing + '，例如 ' + missing + '=' + example);
    }
  }
  throw new VectorExpressionError('请检查函数、向量维数和参数个数，例如 norm(u)、dot(u,v)、cross(u,v)');
}

function combine(op: string, a: Value, b: Value | undefined): Value {
  if (b === undefined && (op === '-' || op === '+')) {
    const sign = (x: string) => op + '(' + x + ')';
    return typeof a === 'string' ? sign(a) : a.map(sign);
  }
  if (typeof a === 'string' && typeof b === 'string' && ['+', '-', '*', '/', '^', '%'].includes(op)) {
    return '(' + a + ')' + op + '(' + b + ')';
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (op === '+' || op === '-') return a.map((x, i) => '(' + x + ')' + op + '(' + b[i] + ')');
    if (op === '*') return dot(a, b);
  }
  if (typeof a === 'string' && Array.isArray(b) && op === '*') return b.map(x => mul(a, x));
  if (Array.isArray(a) && typeof b === 'string' && (op === '*' || op === '/')) {
    return a.map(x => '(' + x + ')' + op + '(' + b + ')');
  }
  throw new VectorExpressionError('向量可相加减、乘除标量或做点积、叉积。请检查运算符与参数类型');
}

function resolveVectorValue(
  rhs: string, vectors: Vectors, dimension: 2 | 3, scope?: Record<string, number>,
): Value {
  // Validate before folding, and bound expansion after every operation.
  const compact = (expr: string) => {
    const fn = compileScalarExpression(expr);
    if (!fn) throw new VectorExpressionError('向量分量无效或表达式过长，请检查名称或分步计算');
    // Equation coordinates and parameters must survive until the board's
    // scalar solver has the actual sample position and slider values.
    if (!scope && expr.match(/[A-Za-z_]\w*/g)?.some(name =>
      !isScalarMathConstant(name) && !isScalarMathFunction(name))) return expr;
    const value = fn(scope ?? {});
    if (value === null) throw new VectorExpressionError('运算无定义，请检查参数、除数和零向量');
    return scope && expr.match(/[A-Za-z_][A-Za-z0-9_]*/g)?.some(name => Object.hasOwn(scope, name))
      ? expr : String(value);
  };
  const visit = (node: MathNode): Value => {
    let result: Value;
    switch (node.type) {
      case 'ConstantNode':
        if (typeof (node as { value?: unknown }).value !== 'number') throw new VectorExpressionError('只支持实数');
        return node.toString();
      case 'SymbolNode': {
        const name = (node as SymbolNode).name;
        const vector = vectors.get(name);
        if (!vector) return name;
        if (vector.length === 0) throw new VectorExpressionError('构造点没有独立坐标，请用自由点或分量定义向量');
        if (vector.length !== dimension) throw new VectorExpressionError('向量维数不一致');
        result = [...vector];
        break;
      }
      case 'ParenthesisNode': return visit((node as ParenthesisNode).content);
      case 'FunctionNode': {
        const fn = node as FunctionNode;
        if (fn.fn.type !== 'SymbolNode') throw new VectorExpressionError('函数名无效');
        result = operation((fn.fn as SymbolNode).name, fn.args.map(visit), dimension);
        break;
      }
      case 'OperatorNode': {
        const op = node as OperatorNode;
        const [a, b] = op.args.map(visit);
        result = combine(op.op, a, b);
        break;
      }
      default: throw new VectorExpressionError('不支持这种向量表达式');
    }
    return typeof result === 'string' ? compact(result) : result.map(compact);
  };
  return visit(parse(vectorTuples(rhs)));
}

/** Lower vector operations before automatic sliders or scalar equation parsing. */
export function expandVectorEquation(
  source: string, vectors: Vectors, dimension: 2 | 3,
): { ok: true; text: string } | { ok: false; error: string } {
  const axes = dimension === 2 ? ['x', 'y'] : ['x', 'y', 'z'];
  if (!usesVector(source, vectors) || !source.match(/[A-Za-z_]\w*/g)?.some(token => axes.includes(token))) {
    return { ok: true, text: source };
  }
  try {
    const sides = source.split('=').map(side => {
      if (!usesVector(side, vectors)) return side;
      const value = resolveVectorValue(side, vectors, dimension);
      if (typeof value !== 'string') throw new VectorExpressionError('方程两侧需要标量，请使用 dot 等运算');
      return value;
    });
    return { ok: true, text: sides.join('=') };
  } catch (err) {
    return { ok: false, error: err instanceof VectorExpressionError ? err.message : '请检查方程中的向量分量和括号' };
  }
}

export function evaluateVectorExpression(
  rhs: string, vectors: Vectors, dimension: 2 | 3, scope: Record<string, number>,
): Result {
  try {
    const value = resolveVectorValue(rhs, vectors, dimension, scope);
    const number = (expr: string) => {
      const n = compileScalarExpression(expr)?.(scope);
      if (n == null) throw new VectorExpressionError('无法求值，请检查向量名称和参数');
      return n;
    };
    if (typeof value === 'string') {
      const n = number(value);
      return { ok: true, kind: 'scalar', value: n, display: formatScalarNumber(n, 8) };
    }
    return { ok: true, kind: 'vector', components: value, display: '(' + value.map(x => formatScalarNumber(number(x), 8)).join(', ') + ')' };
  } catch (err) {
    return { ok: false, error: err instanceof VectorExpressionError ? err.message : '向量表达式无法解析，请检查括号、运算符与向量名' };
  }
}
