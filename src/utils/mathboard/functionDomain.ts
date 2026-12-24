import type { MathBoardFunction, MathBoardViewport } from '@/types/mathboard';
import { compileNumericExpression, normalizeMathNotation, type MathBoardScope } from './expr';
import { unwrapMathSource } from './latexNotation';
import { splitTopLevelList } from './expressionSyntax';

type Domain = Pick<MathBoardFunction, 'xMin' | 'xMax' | 'xMinOpen' | 'xMaxOpen'>;

// Unbounded endpoints are absent in JSON. Infinity never enters mathjs or JSXGraph.
export function readBound(raw: string, key: 'xMin' | 'xMax', scope: MathBoardScope) {
  const source = normalizeMathNotation(raw);
  const inf = /^([+-]?)\s*(?:∞|inf(?:inity)?)$/i.exec(source);
  if (!source || inf) {
    if (inf && (key === 'xMin' ? inf[1] !== '-' : inf[1] === '-')) {
      return { error: key === 'xMin' ? '左端请填写 -∞' : '右端请填写 +∞' };
    }
    return { value: undefined };
  }
  const value = compileNumericExpression(source)?.(scope);
  if (value == null) return { error: '请填写数值、已有参数或相应的无穷端点' };
  return { value: source };
}

export function splitFunctionDomain(source: string): { expression: string; interval?: string[]; error?: string } {
  // Match the same punctuation in a saved input without changing its formula (e.g. x²).
  const text = source.replace(/[（），；［］]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
  // Walk backwards over the final group. Commas inside max(x,(x+1)) belong to the function.
  const right = text.at(-1);
  if (right !== ')' && right !== ']') return { expression: source };
  let depth = 1;
  let start = source.length - 1;
  while (--start >= 0) {
    const ch = text[start];
    if (ch === ')' || ch === ']') depth++;
    if ((ch === '(' || ch === '[') && --depth === 0) break;
  }
  if (start < 1) return { expression: source };
  const prefix = text.slice(0, start);
  const separator = /(?:[,;]\s*(?:x\s*∈)?|x\s*∈)\s*$/.exec(prefix);
  if (!separator && !(text[start] === '[' && /\s$/.test(prefix))) return { expression: source };
  const expression = source.slice(0, separator?.index ?? start).trim();
  const parts = splitTopLevelList(text.slice(start + 1, -1));
  if (parts?.length !== 2 || parts.some(part => !part)) {
    return { expression: source, error: '定义域示例：x∈[0,+∞)' };
  }
  return { expression, interval: [text[start], ...parts, right] };
}

// Keep the original formula (including TeX commands and outer delimiters) when
// the property editor updates just one endpoint.
export function replaceFunctionDomain(source: string, domain: string) {
  const body = unwrapMathSource(source);
  const separator = /(?:[,;，；]\s*)?(?:\\(?:q?quad\b|[,;:! ])\s*)*x\s*(?:\\in\b|∈)/.exec(body);
  const formula = separator ? body.slice(0, separator.index).trim() : splitFunctionDomain(body).expression;
  const suffix = body.includes('\\') ? ',\\quad x\\in ' + domain.replace(/∞/g, '\\infty') : ', x∈' + domain;
  return source.replace(body, () => formula + suffix);
}

export function withDomain(obj: MathBoardFunction, interval: string[], scope: MathBoardScope) {
  const [left, min, max, right] = interval;
  const lo = readBound(min, 'xMin', scope);
  const hi = readBound(max, 'xMax', scope);
  if (lo.error || hi.error) return { error: lo.error || hi.error };
  const next = { ...obj };
  delete next.xMin;
  delete next.xMax;
  delete next.xMinOpen;
  delete next.xMaxOpen;
  if (lo.value !== undefined) {
    next.xMin = lo.value;
    if (left === '(') next.xMinOpen = true;
  }
  if (hi.value !== undefined) {
    next.xMax = hi.value;
    if (right === ')') next.xMaxOpen = true;
  }
  if (compileDomain(next)(scope) === null) return { error: '定义域左端必须小于右端' };
  return { object: next };
}

export function compileDomain(obj: Domain, mode: 'input' | 'render' = 'input') {
  const lower = compileNumericExpression(obj.xMin);
  const upper = compileNumericExpression(obj.xMax);
  return (scope: MathBoardScope, viewport?: Pick<MathBoardViewport, 'xMin' | 'xMax'>) => {
    let lo = obj.xMin === undefined ? -Infinity : lower?.(scope);
    let hi = obj.xMax === undefined ? Infinity : upper?.(scope);
    if (lo == null || hi == null) return null;
    // Previous boards accepted either order for closed endpoints. Keep their plots visible.
    if (mode === 'render' && lo > hi && !obj.xMinOpen && !obj.xMaxOpen) [lo, hi] = [hi, lo];
    if (lo >= hi) return null;
    if (obj.xMinOpen && Number.isFinite(lo)) lo += Number.EPSILON * Math.max(1, Math.abs(lo));
    if (obj.xMaxOpen && Number.isFinite(hi)) hi -= Number.EPSILON * Math.max(1, Math.abs(hi));
    if (viewport) {
      lo = Math.max(lo, viewport.xMin);
      hi = Math.min(hi, viewport.xMax);
    }
    return lo < hi ? { lo, hi } : null;
  };
}
