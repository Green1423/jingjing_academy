/**
 * Numeric expression evaluation for the 3D math board (mathjs, numeric only).
 * Self-contained so the 3D workspace does not depend on the 2D engine.
 */
import { compile } from 'mathjs';

export type MathBoard3DScope = Record<string, number>;
export type CompiledMathBoard3DExpression = (scope: MathBoard3DScope) => number | null;

const MAX_EXPRESSION_LENGTH = 300;
const ALLOWED_SOURCE = /^[0-9A-Za-z_+\-*/^%().,\s]+$/;

const compiledCache = new Map<string, CompiledMathBoard3DExpression | null>();
const errorCache = new Map<string, string>();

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

function checkAllowed(source: string): string | null {
  if (!source) return '表达式为空';
  if (source.length > MAX_EXPRESSION_LENGTH) return '表达式过长';
  if (/[=;'"`[\]{}|&?:<>!\\]/.test(source)) return '表达式包含不支持的运算符';
  if (!ALLOWED_SOURCE.test(source)) return '表达式包含不支持的字符';
  return null;
}

/** Validate & compile once. Returns null when the expression cannot be parsed. */
export function compileMathBoard3DExpression(source: string | number | undefined | null): CompiledMathBoard3DExpression | null {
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
    const compiled: CompiledMathBoard3DExpression = (scope) => {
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

/** Human-readable reason the expression cannot compile ('' when valid). */
export function mathBoard3DExpressionError(source: string | number | undefined | null): string {
  const text = toSource(source);
  compileMathBoard3DExpression(text);
  return errorCache.get(text) ?? '';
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
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(digits));
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/** Best-effort display of a numeric expression: evaluated value when possible, raw source otherwise. */
export function displayMathBoard3DValue(source: string | number | undefined | null, digits = 2): string {
  const raw = toSource(source);
  if (!raw) return '?';
  const value = evaluateMathBoard3DExpression(raw, {});
  return value === null ? raw : formatMathBoard3DNumber(value, digits);
}
