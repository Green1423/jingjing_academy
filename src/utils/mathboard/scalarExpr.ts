/**
 * Shared scalar-only math expression compiler for the 2D and 3D math boards.
 *
 * mathjs can construct huge matrices/units (range, zeros, ones, matrix, ...),
 * consume huge memory (factorial ...) or return non-deterministic values
 * (random). Coordinate/function editor fields must only ever evaluate finite
 * real-number scalar math, so both engines validate the AST against explicit
 * whitelists before mathjs evaluation is allowed.
 */
import { realSampler } from './numerics.ts';
import { normalizeBoardLatex } from './latexNotation.ts';
import { compile, parse } from 'mathjs';
import type { FunctionNode, MathNode, OperatorNode, ParenthesisNode, SymbolNode } from 'mathjs';

export type ScalarExpressionScope = Record<string, number>;
export type CompiledScalarExpression = (scope: ScalarExpressionScope) => number | null;

const MAX_EXPRESSION_LENGTH = 300;
const MAX_CACHE_ENTRIES = 512;
const SUPERSCRIPT_CHARS: Record<string, string> = {
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
  '⁻': '-', '⁺': '+', '⁼': '=', '⁽': '(', '⁾': ')', 'ⁿ': 'n', 'ˣ': 'x', 'ʸ': 'y',
};

/**
 * The one notation normalizer for both boards and the equation/expression
 * parser. Students type full-width punctuation, Unicode superscripts, π, √,
 * `×`, `**`; stored/compiled expressions stay plain mathjs syntax.
 */
export function normalizeScalarNotation(raw: string): string {
  let text = typeof raw === 'string' ? raw : raw === null || raw === undefined ? '' : String(raw);
  text = normalizeBoardLatex(text);
  // Full-width ASCII (＝ ＋ － （ ） etc) -> half-width.
  text = text.replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
  text = text.replace(/[\u00A0\u2007\u202F\u3000]/g, ' ');
  text = text.replace(/[−–—‒﹣]/g, '-');
  text = text.replace(/[×·∙⋅✕✖＊]/g, '*');
  text = text.replace(/[÷∕／]/g, '/');
  text = text.replace(/[，]/g, ',');
  text = text.replace(/π/g, 'pi');
  // Common "coding" exponent: x**2 -> x^2 (no pointers in math expressions).
  text = text.replace(/\*\*/g, '^');
  // LaTeX-style exponent: x^{2} -> x^(2).
  text = text.replace(/\^\{([^{}]+)\}/g, '^($1)');
  // Superscript runs: x² -> x^(2), x⁻¹ -> x^(-1), xⁿ -> x^(n).
  text = text.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺⁼⁽⁾ⁿˣʸ]+/g, (run) => {
    const converted = Array.from(run, (ch) => SUPERSCRIPT_CHARS[ch] ?? '').join('');
    return converted ? `^(${converted})` : run;
  });
  // Square-root sign: √(x + 1) -> sqrt(x + 1), √x -> sqrt(x).
  // Radicand may be a decimal literal (√2.5); old class produced sqrt(2).5.
  text = text.replace(/√\s*\(/g, 'sqrt(').replace(/√\s*([A-Za-z0-9_]+(?:\.[0-9]+)?)/g, 'sqrt($1)');
  return text.trim();
}

export interface ScalarExpressionSymbols {
  unknownVariables: string[];
  unknownFunctions: string[];
}

/**
 * Inspect a normalized scalar mathjs AST for free variables / unknown
 * functions. `allowedVariables` contains caller-provided symbols such as x/y,
 * slider names, or vector labels that are resolved before scalar validation.
 */
export function collectScalarSymbols(expr: string, allowedVariables: Set<string>): ScalarExpressionSymbols {
  const unknownVariables = new Set<string>();
  const unknownFunctions = new Set<string>();
  const walk = (node: MathNode): void => {
    switch (node.type) {
      case 'FunctionNode': {
        const fn = node as FunctionNode;
        const fnName = fn.fn && fn.fn.type === 'SymbolNode' ? (fn.fn as SymbolNode).name : '';
        if (!fnName || !isScalarMathFunction(fnName)) unknownFunctions.add(fnName || '未知函数');
        for (const arg of fn.args ?? []) walk(arg);
        return;
      }
      case 'SymbolNode': {
        const name = (node as SymbolNode).name;
        if (name !== 'jjBound' && !allowedVariables.has(name) && !isScalarMathConstant(name)) unknownVariables.add(name);
        return;
      }
      case 'ParenthesisNode':
        walk((node as ParenthesisNode).content);
        return;
      case 'OperatorNode': {
        for (const arg of (node as OperatorNode).args ?? []) walk(arg);
        return;
      }
      case 'ConstantNode':
        return;
      default: {
        const record = node as unknown as Record<string, unknown>;
        for (const [key, value] of Object.entries(record)) {
          if (key === 'comment' || key === 'type' || key === 'fn') continue;
          if (typeof value === 'object' && value !== null && (value as { isNode?: unknown }).isNode === true) {
            walk(value as MathNode);
          } else if (Array.isArray(value)) {
            for (const item of value) {
              if (typeof item === 'object' && item !== null && (item as { isNode?: unknown }).isNode === true) {
                walk(item as MathNode);
              }
            }
          }
        }
      }
    }
  };
  walk(parse(expr));
  return {
    unknownVariables: Array.from(unknownVariables),
    unknownFunctions: Array.from(unknownFunctions),
  };
}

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
  'boardIntegral', 'boardSum', 'boardProduct', 'boardIf', 'boardEqual', 'boardChoose',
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
  if (mathjsIdentifierCache.size >= MAX_CACHE_ENTRIES) {
    mathjsIdentifierCache.clear();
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
    const sample = /\bboard(?:Integral|Sum|Product|If|Equal|Choose)\s*\(/.test(text) ? realSampler(ast) : null;
    const fn = sample ? { evaluate: sample } : ast.compile();
    const compiled: CompiledScalarExpression = (scope) => {
      try {
        const result: unknown = fn.evaluate(scope);
        if (typeof result === 'number') return Number.isFinite(result) ? result : null;
        if (result && typeof result === 'object' && typeof (result as { toNumber?: unknown }).toNumber === 'function') {
          const record = result as { toNumber: () => number; isUnit?: unknown; units?: unknown; dimensions?: unknown };
          // mathjs resolves bare unit symbols (b, m, s, t, ...) to Unit
          // objects when no slider shadows them; Unit.toNumber() would turn a
          // missing variable into a bogus 0. Treat units as non-finite values.
          if (record.isUnit === true || (record.units !== undefined && record.dimensions !== undefined)) return null;
          const n = record.toNumber();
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

/** Coerce an expression source (string/number/absent) to trimmed text. */
export function scalarSourceText(source: string | number | undefined | null): string {
  if (source === undefined || source === null) return '';
  return String(source).trim();
}

/** Normalize + compile + evaluate with a parameter scope in one shared step. */
export function evaluateScalarExpression(
  source: string | number | undefined | null,
  scope: ScalarExpressionScope = {},
): number | null {
  const fn = compileScalarExpression(normalizeScalarNotation(scalarSourceText(source)));
  return fn ? fn(scope) : null;
}

/**
 * Shared coordinate/field validation (3D uses the message text directly).
 * Empty text gets `不能为空`; a valid expression must evaluate finite in scope.
 */
export function validateScalarExpressionValue(
  source: string | number | undefined | null,
  scope: ScalarExpressionScope = {},
): string {
  const text = scalarSourceText(source);
  if (!text) return '不能为空';
  const fn = compileScalarExpression(normalizeScalarNotation(text));
  if (!fn) return '表达式无法解析，请检查括号与运算符';
  return fn(scope) === null ? '表达式的结果不是有限的数值' : '';
}
