/**
 * Numeric expression evaluation for the math board (mathjs, no CAS).
 *
 * Loaded only through the lazy math-board chunk. Never imported by the store or
 * other main-bundle modules.
 */
import { compile } from 'mathjs';

export type MathBoardScope = Record<string, number>;
export type CompiledNumericExpression = (scope: MathBoardScope) => number | null;

const MAX_EXPRESSION_LENGTH = 300;

const compiledCache = new Map<string, CompiledNumericExpression | null>();
const errorCache = new Map<string, string>();

/** Allowed characters: identifiers, numbers, whitespace and numeric operators only. */
const ALLOWED_SOURCE = /^[0-9A-Za-z_+\-*/^%().,\s]+$/;

function toSource(source: string | number | undefined | null): string {
  if (source === undefined || source === null) return '';
  return String(source).trim();
}

/** Strip an optional `y =` / `f(x) =` prefix and normalise common unicode operators. */
export function sanitizeFunctionInput(raw: string): string {
  let text = (raw ?? '').trim().replace(/[＝]/g, '=').replace(/[×·]/g, '*').replace(/[÷]/g, '/').replace(/[−–]/g, '-').replace(/[，]/g, ',');
  text = text.replace(/^[A-Za-z_][A-Za-z0-9_]*\s*\(\s*x\s*\)\s*=/, '').replace(/^y\s*=/, '');
  return text.trim();
}

function checkAllowed(source: string): string | null {
  if (!source) return '表达式为空';
  if (source.length > MAX_EXPRESSION_LENGTH) return '表达式过长';
  if (/[=;'"`[\]{}|&?:<>!\\]/.test(source)) return '表达式包含不支持的运算符';
  if (!ALLOWED_SOURCE.test(source)) return '表达式包含不支持的字符';
  return null;
}

/** Validate & compile a numeric expression once; returns null when invalid. */
export function compileNumericExpression(source: string | number | undefined | null): CompiledNumericExpression | null {
  const text = toSource(source);
  const cached = compiledCache.get(text);
  if (cached !== undefined) return cached;
  const invalid = checkAllowed(text);
  if (invalid) {
    errorCache.set(text, invalid);
    compiledCache.set(text, null);
    return null;
  }
  try {
    const fn = compile(text);
    const compiled: CompiledNumericExpression = (scope) => {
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
    compiledCache.set(text, compiled);
    return compiled;
  } catch (err) {
    errorCache.set(text, err instanceof Error ? err.message : '表达式语法错误');
    compiledCache.set(text, null);
    return null;
  }
}

/** Human-readable reason an expression cannot be compiled ('' when valid). */
export function expressionError(source: string | number | undefined | null): string {
  const text = toSource(source);
  compileNumericExpression(text);
  return errorCache.get(text) ?? '';
}

export function isValidExpression(source: string | number | undefined | null): boolean {
  return compileNumericExpression(source) !== null;
}

/** Number formatting for labels/measures: up to `digits` decimals, trailing zeros trimmed. */
export function formatMathNumber(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(digits));
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/** Round a coordinate to a clean slider-friendly number (for drag write-back). */
export function roundMathCoordinate(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** Read the text shown in the function editor and verify it compiles. */
export function validateFunctionExpression(rawInput: string): { expr: string; error: string } {
  const expr = sanitizeFunctionInput(rawInput);
  const error = expressionError(expr);
  return { expr, error: error ? '函数表达式无法解析，请检查括号与运算符' : '' };
}
