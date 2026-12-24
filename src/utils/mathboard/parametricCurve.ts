import { compileNumericExpression } from './expr';
import { splitTopLevelList } from './expressionSyntax';

/** Keep a parametric pair as a single editable curve. Bounds are functions
 * of the current sliders, evaluated once at the start of a redraw. */
export function curveArguments(text: string) {
  const match = /^Curve\s*\((.*)\)$/i.exec(text.trim());
  if (!match) return null;
  const parts = splitTopLevelList(match[1]);
  if (parts?.length !== 5 || !/^[a-zA-Z_]\w*$/.test(parts[2])) return null;
  return parts;
}

export function compileParametric(text: string) {
  const parts = curveArguments(text);
  if (!parts) return null;
  const [u,v,t,lo,hi] = parts;
  const fx = compileNumericExpression(u), fy = compileNumericExpression(v);
  const min = compileNumericExpression(lo), max = compileNumericExpression(hi);
  if (!fx || !fy || !min || !max) return null;
  return (scope: Record<string, number>) => {
    const start = min(scope), end = max(scope);
    if (start == null || end == null || start >= end) return null;
    const sample = (fn: NonNullable<typeof fx>) => (arg: number) => {
      scope[t] = arg;
      return fn(scope) ?? NaN;
    };
    return { start, end, x:sample(fx), y:sample(fy) };
  };
}
