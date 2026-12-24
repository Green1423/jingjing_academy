import { curveArguments } from './parametricCurve';
import { derivative } from 'mathjs';
import { compileScalarExpression } from './scalarExpr';
import { containsIdentifier, lastBoardCall, outerParenthesesInner, splitTopLevelList } from './expressionSyntax';
import { improperIntegral, integrate, limit } from './numerics';

const command = /\b(DerivativeAt|Derivative|Differential|Integral|LimitAbove|LimitBelow|Limit|Sum|Product|Tangent|Slope|Root|Extremum)\s*\(/gi;
const scalar = (text: string) => {
  const fn = compileScalarExpression(text);
  if (!fn) throw new Error('运算需要可计算的实数表达式，请检查函数、变量和括号');
  return fn;
};
function differentiate(body: string, variable: string, order: number) {
  if (!Number.isInteger(order) || order < 0 || order > 8) throw new Error('导数阶数请输入 0 到 8 的整数');
  for (let i = 0; i < order; i++) {
    scalar(body);
    // The integrand uses a private dummy variable. For a moving bound
    // differentiate the bound and evaluate the integrand at that bound.
    let inner: string | null;
    while ((inner = outerParenthesesInner(body)) !== null) body = inner;
    const integral = /^boardIntegral\((.*)\)$/.exec(body);
    const condition = /^(boardIf|boardEqual)\((.*)\)$/.exec(body);
    if (condition && outerParenthesesInner(body.slice(condition[1].length)) !== null) {
      const args = splitTopLevelList(condition[2]);
      if (!args || args.length !== 4) throw new Error('分段函数需要有效的条件与分支');
      const branch = (s: string) => s === '0/0' ? s : differentiate(s,variable,1);
      body = condition[1] + '(' + [args[0],args[1],branch(args[2]),branch(args[3])].join(',') + ')';
    } else if (integral && outerParenthesesInner(body.slice('boardIntegral'.length)) !== null) {
      const args = splitTopLevelList(integral[1]);
      if (!args || args.length !== 3 || containsIdentifier(args[0],variable))
        throw new Error('变限求导要求被积函数与上下限的变量分开');
      const term = (bound: string) => {
        if (!containsIdentifier(bound,variable)) return '0';
        return '(' + substitute(args[0],'jjBound',bound) + ')*(' + derivative(bound,variable).toString() + ')';
      };
      body = term(args[2]) + '-(' + term(args[1]) + ')';
    } else {
      try { body = derivative(body, variable).toString(); }
      catch { throw new Error('暂不能对这个表达式求导'); }
    }
  }
  scalar(body);
  return body;
}
function substitute(body: string, variable: string, value: string) {
  return body.replace(/[a-zA-Z_]\w*/g, (id, index) => {
    if (id !== variable) return id;
    // In a product such as a x, replacing x with (t) would turn a into a call.
    const product = /[\w)]\s+$/.test(body.slice(0,index));
    return (product ? '*' : '') + '(' + value + ')';
  });
}
const display = (value: number) => Number.isFinite(value) ? String(Number(value.toPrecision(10))) : value < 0 ? '−∞' : '+∞';

function root(f: (x: number) => number, a: number, b: number) {
  const fa = f(a), fb = f(b);
  if (!fa) return Number.isFinite(fa) ? a : NaN;
  if (!fb) return Number.isFinite(fb) ? b : NaN;
  if (!(fa * fb < 0)) return NaN;
  for (let step = 0; step < 70; step++) {
    const x = (a + b) / 2, fx = f(x);
    if (!Number.isFinite(fx)) return NaN;
    if (Math.abs(fx) < 1e-11) return x;
    if ((fx < 0) === (fa < 0)) a = x;
    else b = x;
  }
  return NaN;
}

/** The algebra row keeps the source. The compiled graph gets a checked
 * numeric expression. Pure queries never allocate objects or implicit sliders. */
export function resolveCalculus(source: string, scope: Record<string, number>) {
  let text = source;
  try {
    const number = (expr: string) => {
      const value = scalar(expr)(scope);
      if (value == null) throw new Error('请先定义运算所需的参数');
      return value;
    };
    let query = false;
    for (let pass = 0; pass < 24; pass++) {
      const call = lastBoardCall(text,command);
      if (!call) {
        if (text.match(command)) throw new Error('运算的参数或括号不完整');
        if (query && !text.includes('=') && !/\b[xyz]\b/.test(text)) {
          const value = scalar(text)(scope);
          if (value === null) throw new Error('运算没有有限结果或数值未收敛');
          return { answer: display(value), text };
        }
        return { text };
      }
      const { name:kind, args, end } = call;
      const body = args[0];
      const params = args.slice(1);
      const whole = !call.index && end === text.length - 1;
      let result = '';
      const explicit = /^[a-zA-Z_]\w*$/.test(params[0] ?? '');
      if (kind === 'derivative' || kind === 'derivativeat') {
        const at = kind === 'derivativeat' ? params.pop() : undefined;
        const variable = explicit ? params.shift()! : 'x';
        if (params.length > 1) throw new Error('用法 Derivative(f, 2) 或 Derivative(f, y, 2)');
        if (variable === 'x' && body === 'y' && text[end+1] === '=') throw new Error('请先定义要微分的函数');
        const order = params.length ? number(params[0]) : 1;
        const curve = curveArguments(body);
        if (curve && whole && !at) {
          const [u,v,t,lo,hi] = curve;
          return { text: 'Curve(' + [differentiate(u,t,order), differentiate(v,t,order),t,lo,hi].join(',') + ')' };
        }
        result = differentiate(body, variable, order);
        if (at) {
          result = substitute(result, variable, at);
          query = true;
        }
      } else if (kind === 'integral' || kind === 'sum' || kind === 'product') {
        const variable = explicit && params.length % 2 === 1 ? params.shift()! : 'x';
        if (params.length !== 2 && !(kind === 'integral' && !params.length))
          throw new Error('用法 Integral(f) 或 Integral(f, a, b)');
        const [lo,hi] = params.length ? params : ['0',variable];
        const op = kind === 'sum' ? 'boardSum' : kind === 'product' ? 'boardProduct' : 'boardIntegral';
        // A finite, definite outer integral is evaluated once per query.
        // Bind its original variable outside the inner integral's private scope.
        // Never schedule this second sampling loop on every point of a graph.
        if (kind === 'integral' && params.length === 2 && /\bboardIntegral\(/.test(body)) {
          const fn = scalar(body);
          const env = { ...scope };
          let budget = 512;
          const value = integrate(t => {
            if (--budget < 0) return NaN;
            env[variable] = t;
            return fn(env) ?? NaN;
          }, number(lo), number(hi));
          if (!Number.isFinite(value)) throw new Error('二重积分未收敛，请检查积分区域与变量');
          text = text.slice(0,call.index) + '(' + value + ')' + text.slice(end + 1);
          query = true;
          continue;
        }
        const bound = substitute(body,variable,'jjBound');
        scalar(bound);
        const infiniteBound = (s: string) => /^([+-]?)(?:∞|inf(?:inity)?)$/i.test(s)
          ? (s.startsWith('-') ? '-1' : '1') : '0';
        if (kind === 'integral' && (infiniteBound(lo) !== '0' || infiniteBound(hi) !== '0')) {
          const a = infiniteBound(lo), b = infiniteBound(hi);
          const lower = a === '0' ? number(lo) : Number(a) * Infinity;
          const upper = b === '0' ? number(hi) : Number(b) * Infinity;
          const env = { ...scope };
          const fn = scalar(bound);
          const value = improperIntegral(t => { env.jjBound = t; return fn(env) ?? NaN; },lower,upper);
          if (!Number.isFinite(value)) throw new Error('广义积分没有收敛');
          result = String(value);
        } else result = op + '(' + bound + ',' + lo + ',' + hi + ')';
        query = true;
      } else if (kind.startsWith('limit')) {
        const variable = params.length === 2 && explicit ? params.shift()! : 'x';
        if (params.length !== 1) throw new Error('用法 Limit(f, a)');
        const at = /^[+-]?(?:∞|inf(?:inity)?)$/i.test(params[0]) ? (params[0][0] === '-' ? -Infinity : Infinity) : number(params[0]);
        const env = { ...scope };
        const fn = scalar(substitute(body,variable,'jjBound'));
        let value = limit(t => { env.jjBound = t; return fn(env) ?? NaN; }, at,
          kind === 'limitabove' ? 'right' : kind === 'limitbelow' ? 'left' : 'both');
        if (Number.isNaN(value)) throw new Error('左右极限不同或数值未收敛');
        if (Math.abs(value) < 1e-14) value = 0;
        if (whole) return { answer: display(value), text };
        if (!Number.isFinite(value)) throw new Error('无穷极限不能作为有限值使用');
        result = String(value);
        query = true;
      } else if (kind === 'differential') {
        if (params.length !== 2) throw new Error('用法 Differential(f, x0, dx)');
        const slope = differentiate(body,'x',1);
        result = '(' + substitute(slope,'x',params[0]) + ')*(' + params[1] + ')';
        query = true;
      } else if (kind === 'slope' || kind === 'tangent') {
        if (params.length !== 1) throw new Error('请选择切点的横坐标');
        const x = number(params[0]), y = scalar(body)({ ...scope,x });
        const slope = scalar(differentiate(body,'x',1))({ ...scope,x });
        if (y === null || slope === null) throw new Error('此处无法计算切线');
        result = kind === 'slope' ? String(slope) : `(${slope})*(x-(${x}))+(${y})`;
        query = true;
      } else {
        if (params.length !== 2) throw new Error('请选择区间的两个端点');
        const fn = scalar(body);
        const target = kind === 'root' ? fn : scalar(differentiate(body,'x',1));
        const x = root(x => target({ ...scope,x }) ?? NaN,number(params[0]),number(params[1]));
        if (!Number.isFinite(x)) throw new Error('请选取连续且两端异号的区间');
        const y = fn({ ...scope,x });
        if (y === null) throw new Error('此处函数没有定义');
        if (whole) return { answer: '(' + display(x) + ', ' + display(kind === 'root' ? 0 : y) + ')', text };
        result = String(x);
      }
      text = text.slice(0,call.index) + '(' + result + ')' + text.slice(end + 1);
      if (text.length > 4096) throw new Error('运算展开后过长');
    }
    throw new Error('请拆分嵌套运算');
  } catch (error) {
    return { text, error: error instanceof Error ? error.message : '运算无法求值' };
  }
}
