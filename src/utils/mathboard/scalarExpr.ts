/**
 * Shared scalar-only math expression compiler for the 2D and 3D math boards.
 *
 * mathjs can construct huge matrices/units (range, zeros, ones, matrix, ...),
 * consume huge memory (factorial ...) or return non-deterministic values
 * (random). Coordinate/function editor fields must only ever evaluate finite
 * real-number scalar math, so both engines validate the AST against explicit
 * whitelists before mathjs evaluation is allowed.
 */
import { compile, parse } from 'mathjs';
import type { FunctionNode, MathNode, OperatorNode, ParenthesisNode, SymbolNode } from 'mathjs';

export type ScalarExpressionScope = Record<string, number>;
export type CompiledScalarExpression = (scope: ScalarExpressionScope) => number | null;

const MAX_EXPRESSION_LENGTH = 300;
const MAX_CACHE_ENTRIES = 512;

export const SCALAR_MATH_CONSTANTS: ReadonlySet<string> = new Set([
  'pi', 'e', 'tau', 'phi', 'LN2', 'LN10', 'LOG2E', 'LOG10E', 'SQRT1_2', 'SQRT2',
]);

export const SCALAR_MATH_FUNCTIONS: ReadonlySet<string> = new Set([
  'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2',
  'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh',
  'sec', 'csc', 'cot', 'asec', 'acsc', 'acot',
  'sech', 'csch', 'coth',
  'exp', 'expm1', 'log', 'log10', 'log2', 'log1p',
  'sqrt', 'cbrt', 'nthRoot', 'abs', 'sign',
  'floor', 'ceil', 'round', 'fix',
  'min', 'max', 'pow', 'hypot', 'mod',
]);

const SCALAR_OPERATORS: ReadonlySet<string> = new Set([
  'add', 'subtract', 'multiply', 'divide', 'pow', 'mod', 'unaryMinus', 'unaryPlus',
]);

export function isScalarMathFunction(name: string): boolean {
  return SCALAR_MATH_FUNCTIONS.has(name);
}

export function isScalarMathConstant(name: string): boolean {
  return SCALAR_MATH_CONSTANTS.has(name);
}

const mathjsIdentifierCache = new Map<string, boolean>();

/** True when a bare identifier resolves to some mathjs builtin value/function. */
export function isMathjsBuiltinIdentifier(name: string): boolean {
  const cached = mathjsIdentifierCache.get(name);
  if (cached !== undefined) return cached;
  let builtin = false;
  try {
    const value: unknown = compile(name).evaluate({});
    // mathjs resolves bare unit symbols such as g (gram), h (hour), m, s, t
    // to Unit objects. Those are not scalar builtins and must stay usable as
    // slider/variable names (and as f/g/h function labels); a scope value
    // shadows them during evaluation. Everything else that resolves without a
    // scope (functions, constants, Infinity/NaN, complex i, version, undefined,
    // ...) is a mathjs builtin we don't want to leak into expressions.
    const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
    const isUnit = Boolean(record && (record.isUnit === true || (record.units !== undefined && record.dimensions !== undefined)));
    builtin = !isUnit;
  } catch {
    builtin = false;
  }
  mathjsIdentifierCache.set(name, builtin);
  return builtin;
}

const compiledCache = new Map<string, CompiledScalarExpression | null>();
const errorCache = new Map<string, string>();

function rememberCompiled(text: string, value: CompiledScalarExpression | null): void {
  if (compiledCache.size >= MAX_CACHE_ENTRIES) {
    compiledCache.clear();
    errorCache.clear();
  }
  compiledCache.set(text, value);
}

function rememberError(text: string, message: string): void {
  if (errorCache.size >= MAX_CACHE_ENTRIES) {
    compiledCache.clear();
    errorCache.clear();
  }
  errorCache.set(text, message);
}

/**
 * AST-level guard shared by compilation/validation. Allows only numbers,
 * scalar constants/functions from the whitelist, whitelisted arithmetic
 * operators and (caller-validated) variable symbols such as x / slider names.
 */
function validateScalarAst(node: MathNode): string | null {
  switch (node.type) {
    case 'ConstantNode': {
      const value = (node as { value?: unknown }).value;
      if (typeof value === 'number' && Number.isFinite(value)) return null;
      return '表达式包含不支持的常量（只允许有限实数）';
    }
    case 'ParenthesisNode':
      return validateScalarAst((node as ParenthesisNode).content);
    case 'OperatorNode': {
      const op = node as OperatorNode;
      if (typeof op.fn !== 'string' || !SCALAR_OPERATORS.has(op.fn)) {
        return `表达式包含不支持的运算符：${typeof op.op === 'string' ? op.op : String(op.fn)}`;
      }
      for (const arg of op.args ?? []) {
        const problem = validateScalarAst(arg);
        if (problem) return problem;
      }
      return null;
    }
    case 'SymbolNode': {
      const name = (node as SymbolNode).name;
      if (isScalarMathConstant(name)) return null;
      if (isScalarMathFunction(name)) return `函数 ${name} 不能当作变量使用（请写成 ${name}(x)）`;
      if (isMathjsBuiltinIdentifier(name)) return `表达式包含不支持的标识符：${name}`;
      return null;
    }
    case 'FunctionNode': {
      const fn = node as FunctionNode;
      if (!fn.fn || fn.fn.type !== 'SymbolNode') return '表达式包含不支持的函数调用形式';
      const name = (fn.fn as SymbolNode).name;
      if (!isScalarMathFunction(name)) {
        return isMathjsBuiltinIdentifier(name)
          ? `表达式包含不支持的函数：${name}（仅支持 sin、cos、tan、sqrt、abs、log、exp、min、max 等标量函数，不支持矩阵/集合构造函数与随机函数）`
          : `表达式包含无法识别的函数：${name}`;
      }
      for (const arg of fn.args ?? []) {
        const problem = validateScalarAst(arg);
        if (problem) return problem;
      }
      return null;
    }
    default:
      return '表达式包含不支持的语法（仅支持数字、变量与四则/幂运算和标量函数）';
  }
}

/** Allowed characters: identifiers, numbers, whitespace and numeric operators only. */
const ALLOWED_SOURCE = /^[0-9A-Za-z_+\-*/^%().,\s]+$/;

function checkAllowed(source: string): string | null {
  if (!source) return '表达式为空';
  if (source.length > MAX_EXPRESSION_LENGTH) return '表达式过长';
  if (/[=;'"`[\]{}|&?:<>!\\]/.test(source)) return '表达式包含不支持的运算符';
  if (!ALLOWED_SOURCE.test(source)) return '表达式包含不支持的字符';
  return null;
}

/** Validate & compile a finite-real scalar expression once; returns null when invalid. */
export function compileScalarExpression(source: string): CompiledScalarExpression | null {
  const text = source.trim();
  const cached = compiledCache.get(text);
  if (cached !== undefined) return cached;
  const invalid = checkAllowed(text);
  if (invalid) {
    rememberError(text, invalid);
    rememberCompiled(text, null);
    return null;
  }
  let ast: MathNode;
  try {
    ast = parse(text);
  } catch (err) {
    rememberError(text, err instanceof Error ? err.message : '表达式语法错误');
    rememberCompiled(text, null);
    return null;
  }
  const problem = validateScalarAst(ast);
  if (problem) {
    rememberError(text, problem);
    rememberCompiled(text, null);
    return null;
  }
  try {
    const fn = compile(text);
    const compiled: CompiledScalarExpression = (scope) => {
      try {
        const result: unknown = fn.evaluate(scope);
        if (typeof result === 'number') return Number.isFinite(result) ? result : null;
        if (result && typeof result === 'object' && typeof (result as { toNumber?: unknown }).toNumber === 'function') {
          const n = (result as { toNumber: () => number }).toNumber();
          return Number.isFinite(n) ? n : null;
        }
        return null;
      } catch {
        return null;
      }
    };
    rememberCompiled(text, compiled);
    return compiled;
  } catch (err) {
    rememberError(text, err instanceof Error ? err.message : '表达式语法错误');
    rememberCompiled(text, null);
    return null;
  }
}

/** Human-readable reason the expression cannot compile ('' when valid). */
export function scalarExpressionError(source: string): string {
  compileScalarExpression(source);
  return errorCache.get(source.trim()) ?? '';
}

/** Number formatting for labels/measures: up to `digits` decimals, trailing zeros trimmed. */
export function formatScalarNumber(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(digits));
  return String(Object.is(rounded, -0) ? 0 : rounded);
}
