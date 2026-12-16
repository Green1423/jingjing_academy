/**
 * Numeric expression evaluation for the 2D math board (mathjs, no CAS).
 *
 * Loaded only through the lazy math-board chunk. Never imported by the store or
 * other main-bundle modules. The AST scalar whitelist and compile cache are
 * shared with the 3D board through `scalarExpr.ts`.
 */
import {
  compileScalarExpression,
  formatScalarNumber,
  scalarExpressionError,
  type CompiledScalarExpression,
  type ScalarExpressionScope,
} from './scalarExpr';

export {
  SCALAR_MATH_CONSTANTS,
  SCALAR_MATH_FUNCTIONS,
  isMathjsBuiltinIdentifier,
  isScalarMathConstant,
  isScalarMathFunction,
} from './scalarExpr';

export type MathBoardScope = ScalarExpressionScope;
export type CompiledNumericExpression = CompiledScalarExpression;

function toSource(source: string | number | undefined | null): string {
  if (source === undefined || source === null) return '';
  return String(source).trim();
}

const SUPERSCRIPT_DIGITS: Record<string, string> = {
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
  '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
};

/**
 * Normalize the ways students actually type math (copy/paste from textbooks,
 * Chinese IME full-width punctuation, Unicode superscripts, π, √). Keeping this
 * before validation also makes y = x² / y = x^{2} plot instead of silently
 * failing with a generic parse error.
 */
export function normalizeMathNotation(raw: string): string {
  let text = (raw ?? '').trim()
    // Full-width ASCII (＝ ＋ － （ ） etc.) -> half-width.
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/[\u00A0\u2007\u202F\u3000]/g, ' ')
    .replace(/[−–—‒﹣]/g, '-')
    .replace(/[＊×·]/g, '*').replace(/[／÷]/g, '/')
    .replace(/[，]/g, ',')
    .replace(/π/g, 'pi');
  // Common "coding" exponent: x**2 -> x^2 (no pointers in math expressions).
  text = text.replace(/\*\*/g, '^');
  // x² -> x^2, (x + 1)² -> (x + 1)^2, x⁻¹ -> x^(-1)
  text = text.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+/g, (run) => {
    const negative = run.startsWith('⁻');
    const digits = Array.from(run)
      .map((ch) => SUPERSCRIPT_DIGITS[ch] ?? '')
      .join('');
    if (!digits) return '';
    return negative ? `^(-${digits})` : `^${digits}`;
  });
  text = text.replace(/\^\{([^{}]+)\}/g, '^($1)');
  // √(x + 1) -> sqrt(x + 1); √x -> sqrt(x)
  text = text.replace(/√\s*\(/g, 'sqrt(').replace(/√\s*([A-Za-z0-9_]+)/g, 'sqrt($1)');
  return text;
}

/** Strip an optional `y =` / `f(x) =` prefix and normalise common unicode operators. */
export function sanitizeFunctionInput(raw: string): string {
  let text = normalizeMathNotation(raw);
  text = text.replace(/^[A-Za-z_][A-Za-z0-9_]*\s*\(\s*x\s*\)\s*=/, '').replace(/^y\s*=/, '');
  return text.trim();
}

/** Validate & compile a numeric expression once; returns null when invalid. */
export function compileNumericExpression(source: string | number | undefined | null): CompiledNumericExpression | null {
  return compileScalarExpression(toSource(source));
}

/** Human-readable reason an expression cannot be compiled ('' when valid). */
export function expressionError(source: string | number | undefined | null): string {
  return scalarExpressionError(toSource(source));
}

export function isValidExpression(source: string | number | undefined | null): boolean {
  return compileNumericExpression(source) !== null;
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
