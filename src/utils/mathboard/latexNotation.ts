import { boardConditions, texMath } from './texMath.ts';

/** Keep the submitted spelling separate from the arithmetic sent to the board. */
export function unwrapMathSource(raw: string): string {
  const text = raw.trim();
  for (const [left, right] of [['$$', '$$'], ['$', '$'], ['\\(', '\\)'], ['\\[', '\\]']]) {
    if (text.startsWith(left) && text.endsWith(right) && text.length >= left.length + right.length) {
      return text.slice(left.length, -right.length).trim();
    }
  }
  return text;
}

const operators = new Map(Object.entries({
  cdot: '*', times: '×', div: '/', in: '∈', infty: '∞',
  lparen: '(', rparen: ')', lbrack: '[', rbrack: ']', lvert: '|', rvert: '|', vert: '|',
}));
const symbols = new Set('pi alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega'.split(' '));
const functions = new Set('sin cos tan cot sec csc sinh cosh tanh coth sech csch exp log ln lg log10 arcsin arccos arctan asin acos atan asinh acosh atanh min max arg Re Im'.split(' '));
const names = new Map(Object.entries({ ln: 'log', lg: 'log10', arcsin: 'asin', arccos: 'acos', arctan: 'atan', Re: 're', Im: 'im' }));

/**
 * Consume balanced groups so nested fractions and roots stay single operands.
 * Leave unsupported commands for the normal parser to report. Never evaluate TeX.
 */
export function normalizeBoardLatex(raw: string): string {
  if (!/[\\$|]|[_^]\{/.test(raw)) return /\bIf\s*\(/i.test(raw) ? boardConditions(raw) : raw;
  const original = unwrapMathSource(raw);
  let prepared: string;
  try { prepared = texMath(original); } catch { return original; }
  const text = prepared
    .replace(/(?<!\\log)_\{([a-zA-Z0-9]+)\}(?=[a-zA-Z])/g, '_$1*')
    .replace(/(?<!\\log)_\{([a-zA-Z0-9]+)\}/g, '_$1')
    .replace(/\b([xyz])\s*(?=\()/g, '$1*')
    .replace(/\r?\n/g, ' ');
  if (!text) return raw;
  let i = 0;
  const skip = () => { while (i < text.length && /\s/.test(text[i])) i++; };
  const bad = (): never => { throw new Error('LaTeX 语法不完整或命令不支持'); };

  function group(end: string, depth: number): string {
    if (depth > 48) return bad();
    let out = '';
    while (i < text.length && text[i] !== end) {
      const ch = text[i++];
      if (ch === '\\') {
        // Plain TeX infix fractions bind the entire surrounding group.
        const infix = /^(over|choose)(?![A-Za-z])/.exec(text.slice(i));
        if (infix && end === '}') {
          if (!out.trim()) return bad();
          i += infix[0].length;
          const right = group(end,depth+1);
          return infix[1] === 'over' ? '((' + out + ')/(' + right + '))' : 'boardChoose(' + out + ',' + right + ')';
        }
        const value = command(depth + 1);
        // a\frac{1}{2} and a\sin(x) are products, never calls to a.
        if (/[\w)]\s*$/.test(out) && /^[a-zA-Z(]/.test(value)) out += '*';
        out += value;
      } else if (ch === '{') {
        out += '(' + group('}', depth + 1) + ')';
      } else if (ch === '}') return bad();
      else if (ch === '(' && end === ')') out += '(' + group(')', depth + 1) + ')';
      else out += ch;
    }
    if (end && (text[i++] !== end || !out.trim())) return bad();
    return out;
  }

  function atom(depth: number, single = false): string {
    skip();
    if (depth > 48 || i >= text.length) return bad();
    const ch = text[i++];
    if (ch === '{') return group('}', depth + 1);
    if (ch === '(') return group(')', depth + 1);
    if (ch === '\\') return command(depth + 1);
    if (!/[\w.]/.test(ch)) return bad();
    if (single) return ch;
    const start = i - 1;
    while (i < text.length && /[\w.]/.test(text[i])) i++;
    return text.slice(start, i);
  }

  function command(depth: number): string {
    if (depth > 48) return bad();
    const start = i;
    while (i < text.length && /[a-zA-Z]/.test(text[i])) i++;
    const name = text.slice(start, i);
    const op = operators.get(name);
    if (op) return op;
    if (symbols.has(name)) {
      skip();
      return name + (text[i] === '(' ? '*' : text[i] === '_' ? '' : ' ');
    }
    if (['frac', 'dfrac', 'tfrac'].includes(name)) {
      const numerator = atom(depth, true);
      const denominator = atom(depth, true);
      return '((' + numerator + ')/(' + denominator + '))';
    }
    if (name === 'binom' || name === 'dbinom' || name === 'tbinom') {
      return 'boardChoose(' + atom(depth, true) + ',' + atom(depth, true) + ')';
    }
    if (name === 'sqrt') {
      skip();
      const degree = text[i] === '[' ? (i++, group(']', depth + 1)) : '';
      const value = atom(depth, true);
      return degree ? 'nthRoot(' + value + ',' + degree + ')' : 'sqrt(' + value + ')';
    }
    if (name === 'overline' || name === 'bar') return 'conj(' + atom(depth, true) + ')';
    if (['vec', 'mathbf', 'mathrm', 'operatorname', 'mathit'].includes(name)) {
      const id = atom(depth, true).trim();
      return /^[a-zA-Z_]\w*$/.test(id) ? id : bad();
    }
    if (!functions.has(name)) return bad();
    skip();
    const power = text[i] === '^' ? (i++, atom(depth, true)) : '';
    const base = name === 'log' && text[i] === '_' ? (i++, atom(depth, true)) : '';
    skip();
    const grouped = text[i] === '(' || text[i] === '{';
    let arg = atom(depth);
    // Unbracketed TeX functions consume a product such as 2\pi x, stopping
    // before the next function, an explicit operator or the end of the group.
    if (!grouped) {
      while (i < text.length) {
        skip();
        if (text[i] === '^') {
          i++;
          arg += '^(' + atom(depth, true) + ')';
          continue;
        }
        const next = text[i] === '\\' ? /^\\([a-zA-Z]+)/.exec(text.slice(i))?.[1] : '';
        if (next ? !symbols.has(next) : i >= text.length || !/[a-zA-Z0-9]/.test(text[i])) break;
        arg += '*' + atom(depth);
      }
    }
    if (power === '-1' && /^(?:sin|cos|tan|cot|sec|csc|sinh|cosh|tanh)$/.test(name))
      return 'a' + name + '(' + arg + ')';
    const call = (names.get(name) ?? name) + '(' + arg + (base ? ',' + base : '') + ')';
    return power ? '(' + call + ')^(' + power + ')' : call;
  }

  try {
    return boardConditions(group('', 0).replace(/\|([^|]+)\|/g, 'abs($1)').trim());
  } catch {
    // A broken right-hand side must not hide a valid declaration. This lets
    // re-entering the completed definition repair its existing warning row.
    const eq = text.indexOf('=');
    return eq > 0 ? normalizeBoardLatex(text.slice(0, eq)) + text.slice(eq) : text;
  }
}

/** Skip control words while renaming a symbol in the original TeX source. */
export function renameBoardSymbol(source: string, before: string, after: string, axes: string[] = []) {
  return source.replace(/\\operatorname\{\w+\}|\\?[a-zA-Z]\w*_\{\w+\}|\\[a-zA-Z]+|[a-zA-Z_]\w*/g, (word, index) => {
    if (word === before || word === '\\' + before && symbols.has(before)) return after;
    if (word.length === 2 && word[0] === before && axes.includes(word[1])) return after + '*' + word[1];
    if (word.includes('_{') && normalizeBoardLatex(word) === before) {
      return after + (/[a-zA-Z]/.test(source[index + word.length] ?? '') ? '\\cdot ' : '');
    }
    return word;
  });
}
