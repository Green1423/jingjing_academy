/**
 * Numeric expression facade for the 3D math board (mathjs, numeric only).
 * Uses the same normalization, AST scalar whitelist, compile cache and value
 * evaluation helpers as the 2D board through `mathboard/scalarExpr.ts`.
 */
import {
  compileScalarExpression,
  evaluateScalarExpression,
  formatScalarNumber,
  normalizeScalarNotation,
  scalarSourceText,
  validateScalarExpressionValue,
  type CompiledScalarExpression,
  type ScalarExpressionScope,
} from '../mathboard/scalarExpr';

export type MathBoard3DScope = ScalarExpressionScope;
export type CompiledMathBoard3DExpression = CompiledScalarExpression;

/** Strip an optional `z =` / `f(x, y) =` prefix and normalise notation. */
export function sanitizeSurfaceExpression(raw: string | number | undefined | null): string {
  let text = normalizeScalarNotation(scalarSourceText(raw));
  text = text.replace(/^\s*(?:z|f\s*\(\s*x\s*,\s*y\s*\))\s*=/i, '');
  return text.trim();
}

/** Validate & compile once. Returns null when the expression cannot be parsed. */
export function compileMathBoard3DExpression(source: string | number | undefined | null): CompiledMathBoard3DExpression | null {
  return compileScalarExpression(normalizeScalarNotation(scalarSourceText(source)));
}

export function evaluateMathBoard3DExpression(
  source: string | number | undefined | null,
  scope: MathBoard3DScope = {},
): number | null {
  return evaluateScalarExpression(source, scope);
}

/** Validate a coordinate / size field: compiles and evaluates to a finite number. */
export function validateMathBoard3DValue(
  source: string | number | undefined | null,
  scope: MathBoard3DScope = {},
): string {
  return validateScalarExpressionValue(source, scope);
}

/** Validate a surface expression z = f(x, y); it must compile and be finite at a probe point. */
export function validateSurfaceExpression(
  source: string | number | undefined | null,
  scope: MathBoard3DScope = {},
): { expr: string; error: string } {
  const expr = sanitizeSurfaceExpression(source);
  if (!expr) return { expr, error: '曲面表达式为空' };
  if (!compileMathBoard3DExpression(expr)) return { expr, error: '曲面表达式无法解析，请检查括号与运算符' };
  if (evaluateMathBoard3DExpression(expr, { ...scope, x: 1.13, y: 0.71 }) === null) {
    return { expr, error: '曲面表达式在 (1.13, 0.71) 处没有有效数值，请换一个表达式' };
  }
  return { expr, error: '' };
}

export function formatMathBoard3DNumber(value: number | null | undefined, digits = 2): string {
  return formatScalarNumber(value, digits);
}

/** Best-effort display of a numeric expression: evaluated value when possible, raw source otherwise. */
export function displayMathBoard3DValue(source: string | number | undefined | null, digits = 2): string {
  const raw = scalarSourceText(source);
  if (!raw) return '?';
  const value = evaluateMathBoard3DExpression(raw, {});
  return value === null ? raw : formatMathBoard3DNumber(value, digits);
}
