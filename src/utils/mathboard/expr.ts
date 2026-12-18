/**
 * Numeric expression facade for the 2D math board (mathjs, no CAS).
 *
 * Loaded only through the lazy math-board chunk. Never imported by the store or
 * other main-bundle modules. The AST scalar whitelist, notation normalizer,
 * symbol inspector and compile cache are shared with the 3D board through
 * `scalarExpr.ts`.
 */
import {
  compileScalarExpression,
  formatScalarNumber,
  normalizeScalarNotation,
  scalarExpressionError,
  scalarSourceText,
  type CompiledScalarExpression,
  type ScalarExpressionScope,
} from './scalarExpr';

export {
  SCALAR_MATH_CONSTANTS,
  SCALAR_MATH_FUNCTIONS,
  collectScalarSymbols,
  isMathjsBuiltinIdentifier,
  isScalarMathConstant,
  isScalarMathFunction,
  normalizeScalarNotation,
  type ScalarExpressionSymbols,
} from './scalarExpr';

export type MathBoardScope = ScalarExpressionScope;
export type CompiledNumericExpression = CompiledScalarExpression;

/** Normalize full-width punctuation, Unicode superscripts, π, √ and `**`. */
export function normalizeMathNotation(raw: string): string {
  return normalizeScalarNotation(raw);
}

/** Strip an optional `y =` / `f(x) =` prefix and normalise common unicode operators. */
export function sanitizeFunctionInput(raw: string): string {
  let text = normalizeMathNotation(raw);
  text = text.replace(/^[A-Za-z_][A-Za-z0-9_]*\s*\(\s*x\s*\)\s*=/, '').replace(/^y\s*=/, '');
  return text.trim();
}

/** Validate & compile a numeric expression once; returns null when invalid. */
export function compileNumericExpression(source: string | number | undefined | null): CompiledNumericExpression | null {
  return compileScalarExpression(normalizeScalarNotation(scalarSourceText(source)));
}

/** Human-readable reason an expression cannot be compiled ('' when valid). */
export function expressionError(source: string | number | undefined | null): string {
  return scalarExpressionError(normalizeScalarNotation(scalarSourceText(source)));
}

/** Number formatting for labels/measures: up to `digits` decimals, trailing zeros trimmed. */
export function formatMathNumber(value: number | null | undefined, digits = 2): string {
  return formatScalarNumber(value, digits);
}

/** Round a coordinate to a clean slider-friendly number (for drag write-back). */
export function roundMathCoordinate(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** Read the text shown in the function editor and verify it compiles. */
export function validateFunctionExpression(rawInput: string): { expr: string; error: string } {
  const expr = sanitizeFunctionInput(rawInput);
  const detail = expressionError(expr);
  return { expr, error: detail ? `函数表达式无法解析：${detail}（请检查括号与运算符）` : '' };
}
