/**
 * Numeric expression facade for the 3D math board (mathjs, numeric only).
 * Uses the same normalization, AST scalar whitelist, compile cache and value
 * evaluation helpers as the 2D board through `mathboard/scalarExpr.ts`.
 */
import { containsIdentifier } from '../mathboard/expressionSyntax';
import {
  collectScalarSymbols,
  compileScalarExpression,
  evaluateScalarExpression,
  formatScalarNumber,
  isScalarMathFunction,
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
  const text = normalizeScalarNotation(scalarSourceText(raw));
  const explicit = /^(?:z|([A-Za-z_]\w*)\s*\(\s*x\s*,\s*y\s*\))\s*=\s*(.+)$/i.exec(text);
  if (!explicit || (explicit[1] && isScalarMathFunction(explicit[1]))) return text;
  const rhs = explicit[2].trim();
  return rhs.includes('=') || containsIdentifier(rhs, 'z') ? text : rhs;

}

export function surfaceResidual(expr: string): string {
  const [left, right, ...rest] = expr.split('=');
  if (right === undefined) return expr;
  if (!left.trim() || !right.trim() || rest.length) return '';
  return '(' + left + ')-(' + right + ')';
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

/** Validate symbols independently of the current sampling box and slider position. */
export function validateSurfaceExpression(
  source: string | number | undefined | null,
  scope: MathBoard3DScope = {},
): { expr: string; error: string } {
  const expr = sanitizeSurfaceExpression(source);
  if (!expr) return { expr, error: '曲面表达式为空' };
  const residual = surfaceResidual(expr);
  const compiled = compileMathBoard3DExpression(residual);
  if (!compiled) return { expr, error: '请检查曲面方程、括号和运算符' };
  const axes = expr.includes('=') ? ['x', 'y', 'z'] : ['x', 'y'];
  const symbols = collectScalarSymbols(residual, new Set([...axes, ...Object.keys(scope)]));
  if (symbols.unknownVariables.length) return { expr, error: '未知变量：' + symbols.unknownVariables.join('、') };
  if (!axes.some(axis => containsIdentifier(expr, axis))) {
    if (expr.includes('=')) return { expr, error: '曲面方程需要包含 x、y 或 z' };
    if (compiled(scope) === null) return { expr, error: '曲面高度无法求值，请检查参数和运算' };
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
