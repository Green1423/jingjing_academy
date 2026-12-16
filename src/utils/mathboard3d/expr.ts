/**
 * Numeric expression evaluation for the 3D math board (mathjs, numeric only).
 * Uses the same AST scalar whitelist and compile cache as the 2D board so 3D
 * coordinate/surface editors cannot invoke matrix/collection constructors,
 * random/non-deterministic functions or other non-scalar mathjs builtins.
 */
import {
  compileScalarExpression,
  formatScalarNumber,
  scalarExpressionError,
  type CompiledScalarExpression,
  type ScalarExpressionScope,
} from '../mathboard/scalarExpr';

export type MathBoard3DScope = ScalarExpressionScope;
export type CompiledMathBoard3DExpression = CompiledScalarExpression;

function toSource(source: string | number | undefined | null): string {
  if (source === undefined || source === null) return '';
  return String(source).trim();
}

/** Strip an optional `z =` prefix and normalise common unicode operators. */
export function sanitizeSurfaceExpression(raw: string | number | undefined | null): string {
  let text = toSource(raw)
    .replace(/[＝]/g, '=')
    .replace(/[×·]/g, '*')
    .replace(/[÷]/g, '/')
    .replace(/[−–]/g, '-')
    .replace(/[，]/g, ',');
  text = text.replace(/^\s*(?:z|f\s*\(\s*x\s*,\s*y\s*\))\s*=/i, '');
  return text.trim();
}

/** Validate & compile once. Returns null when the expression cannot be parsed. */
export function compileMathBoard3DExpression(source: string | number | undefined | null): CompiledMathBoard3DExpression | null {
  return compileScalarExpression(toSource(source));
}

/** Human-readable reason the expression cannot compile ('' when valid). */
export function mathBoard3DExpressionError(source: string | number | undefined | null): string {
  return scalarExpressionError(toSource(source));
}

export function evaluateMathBoard3DExpression(source: string | number | undefined | null, scope: MathBoard3DScope = {}): number | null {
  const fn = compileMathBoard3DExpression(source);
  if (!fn) return null;
  return fn(scope);
}

/** Validate a coordinate / size field: compiles and evaluates to a finite number. */
export function validateMathBoard3DValue(source: string | number | undefined | null): string {
  const text = toSource(source);
  if (!text) return '不能为空';
  if (!compileMathBoard3DExpression(text)) return '表达式无法解析，请检查括号与运算符';
  if (evaluateMathBoard3DExpression(text, {}) === null) return '表达式的结果不是有限的数值';
  return '';
}

/** Validate a surface expression z = f(x, y); it must compile and be finite at a probe point. */
export function validateSurfaceExpression(source: string | number | undefined | null): { expr: string; error: string } {
  const expr = sanitizeSurfaceExpression(source);
  if (!expr) return { expr, error: '曲面表达式为空' };
  if (!compileMathBoard3DExpression(expr)) return { expr, error: '曲面表达式无法解析，请检查括号与运算符' };
  if (evaluateMathBoard3DExpression(expr, { x: 1.13, y: 0.71 }) === null) {
    return { expr, error: '曲面表达式在 (1.13, 0.71) 处没有有效数值，请换一个表达式' };
  }
  return { expr, error: '' };
}

export function formatMathBoard3DNumber(value: number | null | undefined, digits = 2): string {
  return formatScalarNumber(value, digits);
}

/** Best-effort display of a numeric expression: evaluated value when possible, raw source otherwise. */
export function displayMathBoard3DValue(source: string | number | undefined | null, digits = 2): string {
  const raw = toSource(source);
  if (!raw) return '?';
  const value = evaluateMathBoard3DExpression(raw, {});
  return value === null ? raw : formatMathBoard3DNumber(value, digits);
}
