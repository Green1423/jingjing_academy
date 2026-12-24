import { lastBoardCall } from './expressionSyntax.ts';

/** Translate mathematical binders before the scalar reader consumes braces.
 * Only the current input owns macros. Expansion never has access to IO or JS. */
type Token = { body: string; end: number };
function token(input: string, at: number, left = '{', right = '}'): Token {
  while (/\s/.test(input[at] ?? '')) at++;
  if (at >= input.length) throw new Error('缺少参数');
  if (input[at] !== left) {
    const word = /^\\[a-zA-Z]+/.exec(input.slice(at))?.[0] ?? input[at];
    return { body: word, end: at + word.length };
  }
  let depth = 1;
  for (let i = at + 1; i < input.length; i++) {
    if (input[i] === '\\') i++;
    else if (input[i] === left) depth++;
    else if (input[i] === right && --depth === 0) return { body: input.slice(at + 1,i), end:i+1 };
  }
  throw new Error('括号未闭合');
}

function expandLocalMacros(text: string) {
  const macros = new Map<string, { count: number; body: string }>();
  for (;;) {
    const def = /^\\(def|newcommand|renewcommand)\s*/.exec(text);
    if (!def) break;
    const name = token(text,def[0].length);
    if (!/^\\[a-zA-Z]+$/.test(name.body)) throw new Error('宏名称无效');
    text = text.slice(name.end).trimStart();
    const args = (def[1] === 'def' ? /^(?:#[1-9])+/ : /^\[\d\]/).exec(text)?.[0] ?? '';
    const count = def[1] === 'def' ? args.length / 2 : Number(args[1] ?? 0);
    const body = token(text,args.length);
    macros.set(name.body,{count,body:body.body});
    text = text.slice(body.end).trimStart();
  }
  if (!macros.size) return text;
  for (let i = 0; i < 128; i++) {
    const call = [...text.matchAll(/\\[a-zA-Z]+/g)].find(m => macros.has(m[0]));
    if (!call) return text;
    const def = macros.get(call[0])!;
    const values: string[] = [];
    let end = call.index! + call[0].length;
    for (let j = 0; j < def.count; j++) {
      const arg = token(text,end);
      values.push(arg.body);
      end = arg.end;
    }
    const body = def.body.replace(/#([1-9])/g, (_, n) => values[Number(n)-1] ?? '');
    text = text.slice(0,call.index) + body + text.slice(end);
    if (text.length > 4096) break;
  }
  throw new Error('宏展开过长');
}

function conditional(test: string, value: string, otherwise: string) {
  const parts = test.split(/(<=|>=|\\leq?(?![A-Za-z])|\\geq?(?![A-Za-z])|<|>|≤|≥|==|=|!=|\\neq?(?![A-Za-z])|≠)/);
  if (parts.length < 3 || parts.some(s => !s.trim())) throw new Error('无法解析区间');
  const [a,op,b] = parts;
  if (parts.length > 3) {
    // A chained interval compares adjacent operands. Keep both branches
    // only once so a long list of cases cannot expand exponentially.
    const tests: string[] = [];
    for (let i = 0; i + 2 < parts.length; i += 2)
      tests.push(conditional(parts.slice(i,i+3).join(''), '1', '0'));
    return 'boardIf(0,' + tests.join('*') + ',' + value + ',' + otherwise + ')';
  }
  if (/^(?:==?|!=|\\neq?|≠)$/.test(op)) {
    const equal = op.startsWith('=');
    return 'boardEqual(' + [a,b,equal ? value : otherwise,equal ? otherwise : value].join(',') + ')';
  }
  const strict = op === '<' || op === '>';
  const reverse = op === '>' || /^(?:≤|<=|\\le)/.test(op);
  return 'boardIf(' + [reverse ? b : a, reverse ? a : b, strict ? value : otherwise, strict ? otherwise : value].join(',') + ')';
}

export function boardConditions(source: string) {
  let text = source;
  for (let pass = 0; pass < 24; pass++) {
    const call = lastBoardCall(text,/\b(If)\s*\(/gi);
    if (!call || call.args.length < 2) break;
    const args = call.args;
    let result = args.length % 2 ? args.pop()! : '0/0';
    try {
      for (let i = args.length - 2; i >= 0; i -= 2) result = conditional(args[i],args[i+1],result);
      text = text.slice(0,call.index) + result + text.slice(call.end+1);
    } catch { break; }
  }
  return text;
}

function cases(source: string) {
  const rows = source.split(/\\\\/).filter(s => s.trim()).map(s => s.split('&'));
  let result = '0/0';
  for (const [value, condition] of rows.reverse()) {
    const test = condition?.replace(/\\text\{(?:if|when|若|当)\s*\}/g,'').trim();
    if (!test || /^(?:\\text\{)?(?:otherwise|其他|其余)\}?$/i.test(test)) { result = value; continue; }
    result = conditional(test, value, result);
  }
  return result;
}

export function texMath(source: string) {
  let text = expandLocalMacros(source)
    .replace(/\\begin\{(aligned|align\*?|gathered|split)\}([\s\S]*?)\\end\{\1\}/g,
      (_, _env, body: string) => body.replace(/&|\\\\/g,' '))
    .replace(/\\begin\{(?:equation\*?|math|displaymath)\}|\\end\{(?:equation\*?|math|displaymath)\}/g,'')
    .replace(/\\(?:no)?limits(?![a-zA-Z])/g,'')
    .replace(/\\(?:left|right|(?:big|Big)g?[lrm]?|displaystyle|textstyle|scriptstyle)\b/g, '')
    .replace(/(?<!\\)\\(?:qquad\b|quad\b|[,;:! ])/g, ' ')
    .replace(/\\begin\{(?:d?cases)\}([\s\S]*?)\\end\{(?:d?cases)\}/g, (_, body) => cases(body))
    .replace(/\\begin\{([bp]?matrix)\}([\s\S]*?)\\end\{\1\}/g, (_, _env, body: string) => {
      if (body.includes('&') && body.includes('\\\\')) throw new Error('矩阵没有标量值');
      return '(' + body.replace(/\\\\|&/g,',') + ')';
    })
    .replace(/\\(?:mathrm|operatorname)\{d\}/g,'d')
    .replace(/\\(?:d|t)?frac\s*(d|\\partial)\s*(?=\{)/g,'\\frac{$1}')
    .replace(/\\(?:d|t)?frac\s*\{\s*(?:d|\\partial)\s*(?:\^\{?(\d+)\}?)?\s*([A-Za-z]\w*(?:\([^{}]*?\))?|\([^{}]*?\))\s*\}\s*\{\s*(?:d|\\partial)\s*([a-zA-Z])(?:\^\{?(\d+)\}?)?\s*\}/g,
      (_, n,body,v,m) => 'Derivative(' + body + ',' + v + ',' + (n ?? m ?? 1) + ')')
    .replace(/\\(?:d|t)?frac\s*\{\s*(?:d|\\partial)\s*(?:\^\{?(\d+)\}?)?\s*\}\s*\{\s*(?:d|\\partial)\s*([a-zA-Z])\s*(?:\^\{?(\d+)\}?)?\s*\}/g,
      (_,n,v,m) => '\\jjdiff{' + v + '}{' + (n ?? m ?? 1) + '}')
    .replace(/\\(?:mathrm|mathit)\{([a-zA-Z]+)\}/g,'$1')
    .replace(/\\lfloor\b/g,'floor(').replace(/\\rfloor\b/g,')')
    .replace(/\\lceil\b/g,'ceil(').replace(/\\rceil\b/g,')')
    .replace(/\\(?:lVert|Vert)\b(.*?)\\(?:rVert|Vert)\b/g,'norm($1)')
    .replace(/\^\{?\\prime\s*(\\prime)?\}?/g,(_,twice) => twice ? "''" : "'")
    .replace(/\\(?:to|rightarrow)(?![a-zA-Z])/g,'→');
  for (let pass = 0; pass < 24; pass++) {
    const match = [...text.matchAll(/\\(lim|int|sum|prod|jjdiff)(?![A-Za-z])/g)].at(-1);
    if (!match) return text;
    const op = match[1];
    let tail = text.slice(match.index! + match[0].length).trimStart();
    const read = () => {
      const value = token(tail,0);
      tail = tail.slice(value.end).trimStart();
      return value.body.trim();
    };
    let lo = '', hi = '';
    if (op === 'jjdiff') { lo = read(); hi = read(); }
    else for (let i = 0; i < 2 && /^[_^]/.test(tail); i++) {
      const lower = tail[0] === '_';
      tail = tail.slice(1);
      if (lower) lo = read(); else hi = read();
    }
    let end = 0, level = 0;
    for (; end < tail.length; end++) {
      if ('({['.includes(tail[end])) level++;
      else if (')}]'.includes(tail[end]) && --level < 0) break;
      else if (level === 0 && /[,=]/.test(tail[end])) break;
      else if (level === 0 && end > 0 && (op === 'sum' || op === 'prod' || op === 'jjdiff') &&
          /[+-]/.test(tail[end]) && !/[+\-*/^]\s*$/.test(tail.slice(0,end))) break;
    }
    const body = tail.slice(0,end).trim();
    let result: string;
    if (op === 'lim') {
      const parts = /^([a-zA-Z])\s*→\s*(.+?)(?:\^\{?([+-])\}?)?$/.exec(lo);
      if (!parts) throw new Error('极限缺少趋近值');
      const side = parts[3] === '+' ? 'Above' : parts[3] === '-' ? 'Below' : '';
      result = 'Limit' + side + '(' + body + ',' + parts[1] + ',' + parts[2] + ')';
    } else if (op === 'int') {
      const diff = /d\s*([a-zA-Z])(?=\s*(?:$|[-+*/]|d\s*[a-zA-Z]\b))/.exec(body);
      if (!diff || !!lo !== !!hi) throw new Error('积分缺少微元或上下限');
      result = 'Integral(' + (body.slice(0,diff.index).trim() || '1') + ',' + diff[1] + (lo ? ',' + lo + ',' + hi : '') + ')' +
        body.slice(diff.index + diff[0].length);
    } else if (op === 'jjdiff') result = 'Derivative(' + body + ',' + lo + ',' + hi + ')';
    else {
      const [index, start] = lo.split('=');
      if (!index || !start || !hi) throw new Error('缺少上下限');
      result = (op === 'sum' ? 'Sum(' : 'Product(') + [body,index,start,hi].join(',') + ')';
    }
    text = text.slice(0,match.index) + result + tail.slice(end);
  }
  throw new Error('嵌套运算过多');
}
