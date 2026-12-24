import { parse, type FunctionNode, type MathNode, type SymbolNode } from 'mathjs';
import { normalizeScalarNotation } from './scalarExpr';
import { splitFunctionDomain } from './functionDomain';
import { splitTopLevelList } from './expressionSyntax';
import { unwrapMathSource } from './latexNotation';

/** Format source operands only. Never evaluate or expand named functions here. */
function operand(text: string): string {
  const value = text.trim();
  if (!value) return '';
  // mathjs cannot parse a coordinate tuple. Keep its delimiters and typeset
  // individual coordinates, including tuples inside dot((x,y),p).
  const call = /^([a-zA-Z_]\w*)?\s*\((.*)\)$/.exec(value);
  if (call) {
    const args = splitTopLevelList(call[2]);
    if (args && args.length > 1) {
      const name = call[1] ?? '';
      return (name.length > 1 ? '\\operatorname{' + name + '}' : name) +
        '(' + args.map(operand).join(',') + ')';
    }
  }
  if (/^[a-zA-Z]\w*$/.test(value) && value !== 'pi') return value.replace(/_(\w+)$/, '_{$1}');
  // Preserve the distinction between vector cross and dot products.
  if (value.includes('×')) return value.split('×').map(operand).join('\\times ');
  const normalized = normalizeScalarNotation(value).replace(/\^\((\d+)\)/g, '^$1');
  return parse(normalized).toTex({
    parenthesis: 'keep',
    handler(node: MathNode, options: object) {
      if (node.type === 'SymbolNode') {
        const name = (node as SymbolNode).name;
        if (/^[A-Za-z]\w*_\w+$/.test(name)) return name.replace(/_(\w+)$/, '_{$1}');
      }
      if (node.type !== 'FunctionNode') return;
      const { fn, args } = node as FunctionNode;
      if (fn.type !== 'SymbolNode') return;
      // Keep the user's function names, e.g. conj(z) rather than (z)*.
      if (!/^[a-zA-Z]\w*$/.test(fn.name) || fn.name === 'sqrt') return;
      const name = fn.name.length > 1 ? '\\operatorname{' + fn.name + '}' : fn.name;
      return name + '\\left(' + args.map(arg => arg.toTex(options)).join(',') + '\\right)';
    },
  });
}

export function algebraDisplayTex(raw: string): string | null {
  if (raw.length > 1200) return null;
  const text = unwrapMathSource(raw);
  if (!text || /\\(?:href|url|html\w+|includegraphics|input|include|write|openout)\b/.test(text)) return null;
  if (/\b[a-zA-Z]\w*['′]+/.test(text)) return text.replace(/′/g,"'");
  if (text.includes('\\')) return text;
  try {
    const { expression, interval } = splitFunctionDomain(text);
    const formula = expression.split(/[=＝]/).map(operand).join('=');
    if (!interval) return formula;
    const bound = (s: string) => /^(?:[+−-]?\s*)(?:∞|inf(?:inity)?)$/i.test(s)
      ? s.replace(/(?:∞|inf(?:inity)?)$/i, '\\infty') : operand(s);
    const [left, lo, hi, right] = interval;
    return formula + ',\\;x\\in ' + left + bound(lo) + ',' + bound(hi) + right;
  } catch {
    // Incomplete expressions and descriptive geometry labels remain editable.
    return null;
  }
}
