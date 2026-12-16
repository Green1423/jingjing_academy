/**
 * Pure parser for equations / function expressions typed directly in the
 * algebra panel ("在代数区输入方程").
 *
 * Loaded only through the lazy math-board chunk (this module imports mathjs).
 * It never mutates the incoming spec and never throws: every failure is
 * returned as `{ ok: false, error }` with a concise Chinese explanation.
 *
 * Supported inputs (examples):
 *   y = x^2 + 1        -> new function (auto label f, g, ..., f2, ...)
 *   f(x) = x^3 - x     -> new function named f, or in-place update of existing f
 *   x^2 - 2x + 1       -> function of x (sliders in the spec are allowed)
 *   x + y = 3          -> linear equation, turned into y = 3 - x
 *   x^2 + y^2 = 9      -> circle (adds its center point + circle)
 *   (x - 1)^2 + (y + 2)^2 = 9, x² + y² = 9 (unicode is normalised first)
 *
 * Unsupported implicit curves (ellipse / hyperbola / parabola / ...) and
 * vertical lines return a clear error instead of guessing.
 */
import { parse } from 'mathjs';
import type {
  FunctionNode,
  MathNode,
  OperatorNode,
  ParenthesisNode,
  SymbolNode,
} from 'mathjs';
import type {
  MathBoardCircle,
  MathBoardFunction,
  MathBoardObject,
  MathBoardPoint,
  MathBoardSpec,
} from '@/types/mathboard';
import {
  compileNumericExpression,
  expressionError,
  isMathjsBuiltinIdentifier,
  isScalarMathConstant,
  isScalarMathFunction,
  validateFunctionExpression,
} from '@/utils/mathboard/expr';
import {
  MATHBOARD_RESERVED_IDS,
  makeMathBoardId,
  nextFunctionLabel,
  nextPointLabel,
  normalizeFunctionLabel,
} from '@/utils/mathboard/spec';

export type MathBoardEquationInputResult =
  | { ok: true; objects: MathBoardObject[]; primaryId: string; message: string }
  | { ok: false; error: string };

const MAX_INPUT_LENGTH = 600;
const NUMBER_DIGITS = 6;
const COORD_DIGITS = 6;

/** Relative tolerance used to decide whether the quadratic part of F(x, y) is absent. */
const QUADRATIC_NEGLIGIBLE_TOL = 1e-9;
/** Relative residual tolerances when checking the fitted model against off-grid samples. */
const LINEAR_FIT_TOL = 1e-6;
const QUADRATIC_FIT_TOL = 1e-6;
/** Tolerance for the circle conditions a ≈ c and b ≈ 0 (coefficients of x², y², xy). */
const CIRCLE_SHAPE_TOL = 1e-6;
/** Relative tolerance for deciding that radius² is zero. */
const CIRCLE_ZERO_TOL = 1e-8;

const UNSUPPORTED_IMPLICIT_ERROR =
  '目前只支持一次方程和圆的一般方程；暂不支持椭圆、双曲线、抛物线等其他隐式曲线';
const BAD_FUNCTION_EXPRESSION_GENERIC = '函数表达式无法解析，请检查括号与运算符';
const EMPTY_INPUT_ERROR = '请输入方程或函数表达式，例如 y = x^2';
const UNBALANCED_PAREN_ERROR = '括号不匹配，请检查左括号 "(" 和右括号 ")" 是否成对';
const Y_IN_FUNCTION_ERROR =
  '函数表达式中不能包含变量 y；含 y 的方程请写成 x + y = 3 或 x^2 + y^2 = 9';

/** Offsets (from the chosen base point) used to verify the fitted model. */
const VERIFY_OFFSETS: readonly (readonly [number, number])[] = [
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
  [2, 0],
  [0, 2],
  [-2, 0],
  [0, -2],
  [2, 3],
  [-2, 3],
  [2, -3],
  [-1.5, 2.5],
  [3.2, -0.7],
  [0.5, 0.5],
  [-0.25, 1.75],
];

/** Candidate translation origins for local Taylor coefficients. */
const BASE_CANDIDATES: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.5, 0.5],
  [-0.5, 1],
  [1, -0.5],
  [2, 3],
  [-2, 1.5],
];

const SUPERSCRIPT_CHARS: Record<string, string> = {
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
  '⁻': '-', '⁺': '+', '⁼': '=', '⁽': '(', '⁾': ')', 'ⁿ': 'n', 'ˣ': 'x', 'ʸ': 'y',
};

function fail(error: string): MathBoardEquationInputResult {
  return { ok: false, error };
}

function ok(objects: MathBoardObject[], primaryId: string, message: string): MathBoardEquationInputResult {
  return { ok: true, objects, primaryId, message };
}

// ---------------------------------------------------------------------------
// Text normalisation
// ---------------------------------------------------------------------------

/**
 * Normalise full-width characters, unicode operators and superscripts into the
 * ASCII mathjs syntax accepted by `expr.ts` (independent of expr's own
 * normalisation so the parser works on its own).
 */
export function normalizeMathBoardEquationInput(raw: string): string {
  let text = typeof raw === 'string' ? raw : raw === null || raw === undefined ? '' : String(raw);
  // Full-width ASCII (＝ ＋ － （ ） etc.) -> half-width.
  text = text.replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
  text = text.replace(/[\u00A0\u2007\u202F\u3000]/g, ' ');
  text = text.replace(/[−–—‒﹣]/g, '-');
  text = text.replace(/[×·∙⋅✕✖]/g, '*');
  text = text.replace(/[÷∕]/g, '/');
  text = text.replace(/π/g, 'pi');
  // Common "coding" exponent: x**2 -> x^2 (no pointers in math expressions).
  text = text.replace(/\*\*/g, '^');
  // LaTeX-style exponent: x^{2} -> x^(2).
  text = text.replace(/\^\{([^{}]+)\}/g, '^($1)');
  // Superscript runs: x² -> x^(2), (x+1)² -> (x+1)^(2), x⁻¹ -> x^(-1).
  text = text.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺⁼⁽⁾ⁿˣʸ]+/g, (run) => {
    const converted = Array.from(run, (ch) => SUPERSCRIPT_CHARS[ch] ?? '').join('');
    return converted ? `^(${converted})` : run;
  });
  // Square-root sign: √(x + 1) -> sqrt(x + 1), √x -> sqrt(x).
  text = text.replace(/√\s*\(/g, 'sqrt(').replace(/√\s*([A-Za-z0-9_]+)/g, 'sqrt($1)');
  return text.trim();
}

function parenthesesBalanced(text: string): boolean {
  let depth = 0;
  for (const ch of text) {
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

function containsIdentifier(text: string, identifier: string): boolean {
  const tokens: string[] = text.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? [];
  return tokens.includes(identifier);
}

// ---------------------------------------------------------------------------
// Symbol inspection (mathjs AST)
// ---------------------------------------------------------------------------

function isMathNode(value: unknown): value is MathNode {
  return typeof value === 'object' && value !== null && (value as { isNode?: unknown }).isNode === true;
}

interface ExpressionSymbols {
  unknownVariables: string[];
  unknownFunctions: string[];
}

function collectExpressionSymbols(expr: string, allowedVariables: Set<string>): ExpressionSymbols {
  const unknownVariables = new Set<string>();
  const unknownFunctions = new Set<string>();

  const walk = (node: MathNode): void => {
    switch (node.type) {
      case 'FunctionNode': {
        const fn = node as FunctionNode;
        const fnName = fn.fn && fn.fn.type === 'SymbolNode' ? (fn.fn as SymbolNode).name : '';
        if (!fnName || !isScalarMathFunction(fnName)) unknownFunctions.add(fnName || '未知函数');
        for (const arg of fn.args ?? []) walk(arg);
        return;
      }
      case 'SymbolNode': {
        const name = (node as SymbolNode).name;
        // Scalar mathjs constants (pi, e, ...) are known identifiers; anything
        // else outside x/y/sliders is an unknown variable.
        if (!allowedVariables.has(name) && !isScalarMathConstant(name)) unknownVariables.add(name);
        return;
      }
      case 'ParenthesisNode':
        walk((node as ParenthesisNode).content);
        return;
      case 'OperatorNode': {
        for (const arg of (node as OperatorNode).args ?? []) walk(arg);
        return;
      }
      case 'ConstantNode':
        return;
      default: {
        // Any other numeric node shape (kept generic for forward compatibility).
        const record = node as unknown as Record<string, unknown>;
        for (const [key, value] of Object.entries(record)) {
          if (key === 'comment' || key === 'type' || key === 'fn') continue;
          if (isMathNode(value)) walk(value);
          else if (Array.isArray(value)) {
            for (const item of value) if (isMathNode(item)) walk(item);
          }
        }
      }
    }
  };

  const root = parse(expr);
  walk(root);
  return {
    unknownVariables: Array.from(unknownVariables),
    unknownFunctions: Array.from(unknownFunctions),
  };
}

// ---------------------------------------------------------------------------
// Function expressions (y = ..., f(x) = ..., bare expression)
// ---------------------------------------------------------------------------

interface FunctionExpressionCheck {
  expr?: string;
  error?: string;
}

function describeExpressionError(expr: string): string {
  const detail = expressionError(expr);
  return detail || '表达式无法解析';
}

/** Make sure the expression really evaluates for some slider values / x values. */
function canEvaluateFunctionExpression(
  expr: string,
  sliderNames: string[],
  sliderValues: Map<string, number>,
): boolean {
  const fn = compileNumericExpression(expr);
  if (!fn) return false;

  const xValues = [-1e4, -100, -10, -4, -1, -0.25, 0, 0.25, 1, 4, 10, 100, 1e4, 1e6];
  const combos: Record<string, number>[] = [];
  const add = (pick: (name: string, index: number) => number): void => {
    const scope: Record<string, number> = {};
    sliderNames.forEach((name, index) => { scope[name] = pick(name, index); });
    combos.push(scope);
  };
  // First try the sliders' current values, then a handful of deterministic
  // alternatives so e.g. 1/a at a = 0 is not rejected.
  add((name) => sliderValues.get(name) ?? 1);
  const uniform = [1, -1, 0.5, 2, -0.5, 1.5, 3, -2];
  for (const value of uniform) add(() => value);
  for (let round = 0; round < uniform.length; round += 1) {
    add((_name, index) => uniform[(round + index) % uniform.length]);
  }

  for (const combo of combos) {
    for (const x of xValues) {
      const y = fn({ ...combo, x });
      if (y !== null && Number.isFinite(y)) return true;
    }
  }
  return false;
}

function checkFunctionExpression(
  rhsRaw: string,
  sliderNames: string[],
  sliderValues: Map<string, number>,
): FunctionExpressionCheck {
  const rhs = rhsRaw.trim();
  if (!rhs) return { error: '等号右边不能为空，请输入关于 x 的函数表达式' };
  if (!parenthesesBalanced(rhs)) return { error: UNBALANCED_PAREN_ERROR };

  const checked = validateFunctionExpression(rhs);
  if (checked.error) {
    // validateFunctionExpression already embeds the detailed reason (mathjs
    // message or "表达式包含不支持的字符" etc.) in its Chinese error text.
    return { error: checked.error };
  }
  const expr = checked.expr;
  if (!expr) return { error: '函数表达式为空' };

  let symbols: ExpressionSymbols;
  try {
    symbols = collectExpressionSymbols(expr, new Set(['x', ...sliderNames]));
  } catch {
    return { error: BAD_FUNCTION_EXPRESSION_GENERIC };
  }
  if (symbols.unknownFunctions.length > 0) {
    return { error: `函数表达式包含无法识别的函数：${symbols.unknownFunctions.join('、')}` };
  }
  if (symbols.unknownVariables.includes('y')) return { error: Y_IN_FUNCTION_ERROR };
  if (symbols.unknownVariables.length > 0) {
    const sliderHint = sliderNames.length > 0
      ? `只能使用 x 和已有滑动条（${sliderNames.join('、')}）`
      : '只能使用 x（可先添加滑动条再引用其他字母）';
    return { error: `函数表达式包含未知变量：${symbols.unknownVariables.join('、')}；${sliderHint}` };
  }
  if (!canEvaluateFunctionExpression(expr, sliderNames, sliderValues)) {
    return { error: '函数表达式无法求值，请检查函数参数、括号与运算（例如 sin(x) 不能写成 sin()）' };
  }
  return { expr };
}

function idsOf(objects: MathBoardObject[]): Set<string> {
  return new Set(objects.map((obj) => obj.id));
}

function createFunction(
  expr: string,
  objects: MathBoardObject[],
  messageKind: 'function' | 'linear',
  displayExpr: string = expr,
): MathBoardEquationInputResult {
  const label = nextFunctionLabel(objects);
  const fn: MathBoardFunction = {
    id: makeMathBoardId('function', idsOf(objects)),
    kind: 'function',
    label,
    expr,
    color: 'primary',
    strokeWidth: 2.5,
  };
  const prefix = messageKind === 'linear' ? '已添加一次函数' : '已添加函数';
  return ok([fn], fn.id, `${prefix} ${label}(x) = ${displayExpr}`);
}

function upsertNamedFunction(name: string, expr: string, objects: MathBoardObject[]): MathBoardEquationInputResult {
  const existing = objects.find(
    (obj): obj is MathBoardFunction =>
      Boolean(obj) && obj.kind === 'function' && normalizeFunctionLabel(obj.label) === name,
  );
  if (existing) {
    // Update in place: same id, all other style/range fields preserved.
    const updated: MathBoardFunction = { ...existing, expr };
    return ok([updated], existing.id, `已更新函数 ${name}(x) = ${expr}`);
  }
  const fn: MathBoardFunction = {
    id: makeMathBoardId('function', idsOf(objects)),
    kind: 'function',
    label: name,
    expr,
    color: 'primary',
    strokeWidth: 2.5,
  };
  return ok([fn], fn.id, `已添加函数 ${name}(x) = ${expr}`);
}

// ---------------------------------------------------------------------------
// Implicit equations in x and y (linear equations and circles)
// ---------------------------------------------------------------------------

interface LocalQuadraticFit {
  bx: number;
  by: number;
  /** F(base) */
  g: number;
  /** ∂F/∂u, ∂F/∂v at base */
  dx: number;
  dy: number;
  /** Taylor coefficients in local coordinates u = x - bx, v = y - by. */
  a: number;
  b: number;
  c: number;
}

function roundClean(value: number, digits = NUMBER_DIGITS): number {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** digits;
  const rounded = Math.round((value + Math.sign(value) * Number.EPSILON) * factor) / factor;
  return Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
}

function formatNumber(value: number, digits = NUMBER_DIGITS): string {
  const rounded = roundClean(value, digits);
  if (!Number.isFinite(rounded) || Object.is(rounded, -0) || rounded === 0) return '0';
  return String(rounded);
}

function formatExactNumber(value: number): string {
  if (!Number.isFinite(value) || value === 0 || Object.is(value, -0)) return '0';
  return String(value);
}

/**
 * "y = ..." right-hand side from slope and intercept.
 *
 * Without `digits` the coefficients are serialized at full double precision so
 * evaluation reproduces the equation exactly (`String(number)` round-trips);
 * rounding to 6 decimals would turn valid tiny slopes/intercepts such as
 * -1e-7 or 4e-7 into 0. `digits` is only for the human-readable toast text.
 */
function formatLinearInX(rawSlope: number, rawIntercept: number, digits?: number): string | null {
  if (!Number.isFinite(rawSlope) || !Number.isFinite(rawIntercept)) return null;
  const displayValue = (value: number): number => {
    if (digits === undefined) return value;
    const rounded = roundClean(value, digits);
    // Readable toast text must never turn a nonzero tiny coefficient into 0.
    return value !== 0 && rounded === 0 ? value : rounded;
  };
  const slope = displayValue(rawSlope);
  const intercept = displayValue(rawIntercept);
  if (!Number.isFinite(slope) || !Number.isFinite(intercept)) return null;
  if (slope === 0) return formatExactNumber(intercept);
  const absSlope = Math.abs(slope);
  const slopeBody = absSlope === 1 ? 'x' : `${formatExactNumber(absSlope)}*x`;
  if (intercept === 0) return slope < 0 ? `-${slopeBody}` : slopeBody;
  const absIntercept = formatExactNumber(Math.abs(intercept));
  if (slope < 0 && intercept > 0) return `${absIntercept} - ${slopeBody}`;
  return `${slope < 0 ? '-' : ''}${slopeBody} ${intercept < 0 ? '-' : '+'} ${absIntercept}`;
}

/**
 * Evaluate the equation as F(x, y) = lhs - rhs and fit local linear/quadratic
 * coefficients around a few candidate base points. Returns null when the
 * equation cannot be evaluated on any base.
 */
function solveImplicitEquation(
  lhsText: string,
  rhsText: string,
  objects: MathBoardObject[],
  sliderNames: string[],
  sliderValues: Map<string, number>,
  spec: MathBoardSpec,
): MathBoardEquationInputResult {
  // Slider-driven implicit curves would need dynamic coefficients/center/radius;
  // the polynomial fitting below would bake the current slider value into
  // constants and silently freeze the curve, so reject them explicitly.
  if (sliderNames.some((name) => containsIdentifier(lhsText, name) || containsIdentifier(rhsText, name))) {
    return fail('暂不支持含滑动条的隐式方程；请写成 y = … 或使用具体数值');
  }
  const left = compileNumericExpression(lhsText);
  if (!left) return fail(`方程左侧无法解析：${describeExpressionError(lhsText)}`);
  const right = compileNumericExpression(rhsText);
  if (!right) return fail(`方程右侧无法解析：${describeExpressionError(rhsText)}`);

  const allowed = new Set(['x', 'y', ...sliderNames]);
  const unknownVariables = new Set<string>();
  const unknownFunctions = new Set<string>();
  for (const side of [lhsText, rhsText]) {
    try {
      const symbols = collectExpressionSymbols(side, allowed);
      symbols.unknownVariables.forEach((name) => unknownVariables.add(name));
      symbols.unknownFunctions.forEach((name) => unknownFunctions.add(name));
    } catch {
      return fail('方程无法解析，请检查括号与运算符');
    }
  }
  if (unknownFunctions.size > 0) {
    return fail(`方程中包含无法识别的函数：${Array.from(unknownFunctions).join('、')}；只支持 sin、cos、sqrt、log 等内置函数`);
  }
  if (unknownVariables.size > 0) {
    const sliderHint = sliderNames.length > 0
      ? `只能使用 x、y 和已有滑动条（${sliderNames.join('、')}）`
      : '只能使用 x、y（可先添加滑动条再引用其他字母）';
    return fail(`方程中包含未知变量：${Array.from(unknownVariables).join('、')}；${sliderHint}`);
  }

  const baseScope: Record<string, number> = {};
  for (const name of sliderNames) baseScope[name] = sliderValues.get(name) ?? 0;

  const evalAt = (x: number, y: number): number | null => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const scope = { ...baseScope, x, y };
    const l = left(scope);
    if (l === null) return null;
    const r = right(scope);
    if (r === null) return null;
    const value = l - r;
    return Number.isFinite(value) ? value : null;
  };

  const fitAt = (bx: number, by: number): LocalQuadraticFit | null => {
    const g = evalAt(bx, by);
    const xp = evalAt(bx + 1, by);
    const xm = evalAt(bx - 1, by);
    const yp = evalAt(bx, by + 1);
    const ym = evalAt(bx, by - 1);
    const pp = evalAt(bx + 1, by + 1);
    const pm = evalAt(bx + 1, by - 1);
    const mp = evalAt(bx - 1, by + 1);
    const mm = evalAt(bx - 1, by - 1);
    if (g === null || xp === null || xm === null || yp === null || ym === null ||
      pp === null || pm === null || mp === null || mm === null) return null;
    return {
      bx,
      by,
      g,
      dx: (xp - xm) / 2,
      dy: (yp - ym) / 2,
      a: (xp + xm - 2 * g) / 2,
      c: (yp + ym - 2 * g) / 2,
      b: (pp - pm - mp + mm) / 4,
    };
  };

  const linearResidualOk = (fit: LocalQuadraticFit): boolean => {
    for (const [u, v] of VERIFY_OFFSETS) {
      const f = evalAt(fit.bx + u, fit.by + v);
      if (f === null) return false;
      const delta = f - fit.g;
      const residual = delta - (fit.dx * u + fit.dy * v);
      const scale = Math.abs(delta) + Math.abs(fit.dx * u) + Math.abs(fit.dy * v);
      if (scale === 0) {
        if (residual !== 0) return false;
        continue;
      }
      if (Math.abs(residual) > LINEAR_FIT_TOL * scale) return false;
    }
    return true;
  };

  const quadraticResidualOk = (fit: LocalQuadraticFit): boolean => {
    for (const [u, v] of VERIFY_OFFSETS) {
      const f = evalAt(fit.bx + u, fit.by + v);
      if (f === null) return false;
      const delta = f - fit.g;
      const model =
        fit.a * u * u + fit.b * u * v + fit.c * v * v + fit.dx * u + fit.dy * v;
      const residual = delta - model;
      const scale =
        Math.abs(delta) +
        Math.abs(fit.a * u * u) + Math.abs(fit.b * u * v) + Math.abs(fit.c * v * v) +
        Math.abs(fit.dx * u) + Math.abs(fit.dy * v);
      if (scale === 0) {
        if (residual !== 0) return false;
        continue;
      }
      if (Math.abs(residual) > QUADRATIC_FIT_TOL * scale) return false;
    }
    return true;
  };

  let initialFit: LocalQuadraticFit | null = null;
  for (const [bx, by] of BASE_CANDIDATES) {
    initialFit = fitAt(bx, by);
    if (initialFit) break;
  }
  if (!initialFit) {
    return fail('方程无法求值，请检查表达式是否能算出实数（例如分母不能为 0）');
  }

  const fit = initialFit;
  const linearScale = Math.max(Math.abs(fit.dx), Math.abs(fit.dy), Math.abs(fit.g));
  const quadMagnitude = Math.max(Math.abs(fit.a), Math.abs(fit.b), Math.abs(fit.c));
  // Floating-point cancellation on an exactly linear equation leaves only tiny
  // roundoff in the second differences; treat those as linear.
  // The scale check alone must not decide linearity: for a circle far from the
  // origin (e.g. center 30000) the constant/linear terms around (0,0) are
  // huge, so its unit quadratic term can look "negligible" relative to them.
  // Only take the linear path when off-grid samples also fit a line.
  const quadNegligible = quadMagnitude <= QUADRATIC_NEGLIGIBLE_TOL * Math.max(linearScale, Number.MIN_VALUE);
  if (quadNegligible && linearResidualOk(fit)) {
    // Exact zero equation (e.g. x = x) -> identity.
    const a = fit.dx;
    const b = fit.dy;
    const scale = Math.max(Math.abs(a), Math.abs(b), Math.abs(fit.g));
    const zeroFloor = 1e-12 * Math.max(1, scale);
    if (Math.abs(a) <= zeroFloor && Math.abs(b) <= zeroFloor) {
      if (Math.abs(fit.g) <= zeroFloor) {
        return fail('等式恒成立（例如 x = x），不能确定一条曲线');
      }
      return fail('等式无解（化简后为 0 = 非零常数），无法绘制图像');
    }
    const bZero = Math.abs(b) <= 1e-10 * Math.max(Math.abs(a), Math.abs(fit.g));
    if (bZero) {
      // a*x + c = 0, using F(base + u) = g + a*u.
      const xConst = fit.bx - fit.g / a;
      const valueText = formatNumber(xConst);
      return fail(`暂不支持竖直线 x = ${valueText}：请改用 y = … 形式的函数，或使用左侧工具绘制直线`);
    }
    const slope = -a / b;
    const intercept = (a * fit.bx + b * fit.by - fit.g) / b;
    const expr = formatLinearInX(slope, intercept);
    if (!expr) return fail('方程无法求值，请检查系数是否为有限实数');
    // Toast keeps readable 6-decimal coefficients; the stored expression above
    // is serialized at full precision so tiny slopes/intercepts survive.
    const readableExpr = formatLinearInX(slope, intercept, NUMBER_DIGITS) ?? expr;
    return createFunction(expr, objects, 'linear', readableExpr);
  }

  const isCircleShaped = (candidate: LocalQuadraticFit): boolean => {
    const aMag = Math.abs(candidate.a);
    const cMag = Math.abs(candidate.c);
    const quadScale = Math.max(aMag, cMag, Math.abs(candidate.b));
    if (quadScale === 0 || aMag === 0) return false;
    if (Math.abs(candidate.a - candidate.c) > CIRCLE_SHAPE_TOL * Math.max(aMag, cMag)) return false;
    if (Math.abs(candidate.b) > CIRCLE_SHAPE_TOL * quadScale) return false;
    return true;
  };

  // Refit around the estimated center (iteratively) so both the residual check
  // and radius² are computed at a well-conditioned base. For an offset circle
  // like (x-10000)^2+(y-10000)^2=1 the Taylor fit around (0,0) suffers heavy
  // cancellation; checking residuals there used to reject valid circles and
  // compute radius² from an ill-conditioned expansion.
  const refineCircleFit = (seed: LocalQuadraticFit): LocalQuadraticFit | null => {
    let best: LocalQuadraticFit | null = null;
    let current: LocalQuadraticFit | null = seed;
    for (let iteration = 0; iteration < 4; iteration += 1) {
      if (!current || !Number.isFinite(current.a) || current.a === 0) break;
      const cx = current.bx - current.dx / (2 * current.a);
      const cy = current.by - current.dy / (2 * current.a);
      if (!Number.isFinite(cx) || !Number.isFinite(cy)) break;
      const refined = fitAt(cx, cy);
      if (!refined) break;
      if (isCircleShaped(refined) && quadraticResidualOk(refined)) best = refined;
      current = refined;
    }
    return best;
  };
  let circleFit: LocalQuadraticFit | null = refineCircleFit(fit);
  if (!circleFit && isCircleShaped(fit) && quadraticResidualOk(fit)) circleFit = fit;
  if (!circleFit) return fail(UNSUPPORTED_IMPLICIT_ERROR);

  const centerX = circleFit.bx - circleFit.dx / (2 * circleFit.a);
  const centerY = circleFit.by - circleFit.dy / (2 * circleFit.a);
  const r2Term1 = (circleFit.dx * circleFit.dx) / (4 * circleFit.a * circleFit.a);
  const r2Term2 = (circleFit.dy * circleFit.dy) / (4 * circleFit.a * circleFit.a);
  const r2Term3 = -circleFit.g / circleFit.a;
  const radiusSquared = r2Term1 + r2Term2 + r2Term3;
  if (!Number.isFinite(radiusSquared) || !Number.isFinite(centerX) || !Number.isFinite(centerY)) {
    return fail('方程无法求值，请检查系数是否为有限实数');
  }
  // Scale-aware zero tolerance: relative to the (now well-conditioned) fit
  // terms, plus double-precision noise from evaluating F at this coordinate
  // magnitude (needed to classify r²≈0 at large offsets without mistaking a
  // real unit circle for a point).
  const r2Scale = Math.max(Math.abs(r2Term1), Math.abs(r2Term2), Math.abs(r2Term3));
  const coordMag = Math.max(Math.abs(centerX), Math.abs(centerY), 1);
  const numericNoise = (16 * Number.EPSILON * coordMag * coordMag) /
    Math.max(Math.abs(circleFit.a), Number.MIN_VALUE);
  const r2Tol = Math.max(CIRCLE_ZERO_TOL * r2Scale, numericNoise);
  if (radiusSquared <= r2Tol) {
    if (radiusSquared < -r2Tol) {
      return fail('这个方程没有实数解（半径的平方为负数），无法绘制圆');
    }
    return fail('这个方程的半径是 0，只表示一个点，无法绘制圆');
  }

  const radius = Math.sqrt(radiusSquared);
  const roundedCx = roundClean(centerX, COORD_DIGITS);
  const roundedCy = roundClean(centerY, COORD_DIGITS);
  const roundedRadius = roundClean(radius, COORD_DIGITS);
  if (!(roundedRadius > 0)) return fail('半径过小，无法绘制圆');

  const taken = idsOf(objects);
  const existingCenter = findExistingCenterPoint(objects, roundedCx, roundedCy, baseScope);
  let centerPoint: MathBoardPoint | null = null;
  let centerId: string;
  if (existingCenter) {
    centerId = existingCenter.id;
  } else {
    centerPoint = {
      id: makeMathBoardId('point', taken),
      kind: 'point',
      label: nextPointLabel(spec),
      x: roundedCx,
      y: roundedCy,
    };
    taken.add(centerPoint.id);
    centerId = centerPoint.id;
  }
  const circle: MathBoardCircle = {
    id: makeMathBoardId('circle', taken),
    kind: 'circle',
    center: centerId,
    radius: roundedRadius,
    color: 'primary',
    strokeWidth: 2.5,
  };
  const newObjects: MathBoardObject[] = centerPoint ? [centerPoint, circle] : [circle];
  const message = existingCenter && existingCenter.label?.trim()
    ? `已添加圆：圆心 ${existingCenter.label.trim()}，半径 ${formatNumber(roundedRadius)}`
    : `已添加圆：圆心 (${formatNumber(roundedCx)}, ${formatNumber(roundedCy)})，半径 ${formatNumber(roundedRadius)}`;
  return ok(newObjects, circle.id, message);
}

/** Reuse an existing free point that already sits at the circle's center. */
function findExistingCenterPoint(
  objects: MathBoardObject[],
  centerX: number,
  centerY: number,
  scope: Record<string, number>,
): MathBoardPoint | null {
  let hiddenCandidate: MathBoardPoint | null = null;
  for (const obj of objects) {
    if (!obj || obj.kind !== 'point' || obj.construct) continue;
    const fx = compileNumericExpression(obj.x);
    const fy = compileNumericExpression(obj.y);
    if (!fx || !fy) continue;
    const x = fx(scope);
    const y = fy(scope);
    if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (Math.abs(x - centerX) > 1e-6 || Math.abs(y - centerY) > 1e-6) continue;
    if (!obj.hidden) return obj;
    if (!hiddenCandidate) hiddenCandidate = obj;
  }
  return hiddenCandidate;
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

export function parseMathBoardEquationInput(
  raw: string,
  spec: MathBoardSpec,
): MathBoardEquationInputResult {
  try {
    const source = typeof raw === 'string' ? raw : raw === null || raw === undefined ? '' : String(raw);
    if (!source.trim()) return fail(EMPTY_INPUT_ERROR);

    const normalized = normalizeMathBoardEquationInput(source);
    if (!normalized) return fail(EMPTY_INPUT_ERROR);
    if (normalized.length > MAX_INPUT_LENGTH) return fail('输入过长，请精简方程或函数表达式');

    const objects: MathBoardObject[] = Array.isArray(spec?.objects) ? spec.objects : [];
    const sliderNames: string[] = [];
    const sliderValues = new Map<string, number>();
    for (const obj of objects) {
      if (!obj || obj.kind !== 'slider') continue;
      const name = typeof obj.name === 'string' ? obj.name.trim() : '';
      if (!name) continue;
      sliderNames.push(name);
      sliderValues.set(name, Number.isFinite(obj.value) ? obj.value : 0);
    }

    const equalsCount = (normalized.match(/=/g) ?? []).length;
    if (equalsCount > 1) {
      return fail('一次只能输入一个等式（只支持一个等号 "="），例如 y = x^2 或 x^2 + y^2 = 9');
    }

    if (equalsCount === 0) {
      // A bare expression that mentions y is an implicit equation "expr = 0":
      // let the implicit solver accept linear/circle cases or explain why not.
      if (containsIdentifier(normalized, 'y')) {
        return solveImplicitEquation(normalized, '0', objects, sliderNames, sliderValues, spec);
      }
      const checked = checkFunctionExpression(normalized, sliderNames, sliderValues);
      if (!checked.expr) return fail(checked.error ?? BAD_FUNCTION_EXPRESSION_GENERIC);
      return createFunction(checked.expr, objects, 'function');
    }

    const eqIndex = normalized.indexOf('=');
    const lhs = normalized.slice(0, eqIndex).trim();
    const rhs = normalized.slice(eqIndex + 1).trim();
    if (!lhs || !rhs) {
      return fail('等号两边都需要填写表达式，例如 y = x^2 或 x + y = 3');
    }
    if (!parenthesesBalanced(normalized)) return fail(UNBALANCED_PAREN_ERROR);

    // Explicit function y = ...
    if (lhs === 'y' || lhs === 'Y') {
      const checked = checkFunctionExpression(rhs, sliderNames, sliderValues);
      if (!checked.expr) return fail(checked.error ?? BAD_FUNCTION_EXPRESSION_GENERIC);
      return createFunction(checked.expr, objects, 'function');
    }

    // Explicit named function f(x) = ...
    const namedMatch = /^([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*x\s*\)$/.exec(lhs);
    if (namedMatch) {
      const name = namedMatch[1];
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
        return fail('函数名必须是简单的 ASCII 标识符（字母、数字或下划线，且不能以数字开头），例如 f(x) = x^2');
      }
      if (MATHBOARD_RESERVED_IDS.has(name) || isScalarMathFunction(name) || isScalarMathConstant(name) || isMathjsBuiltinIdentifier(name)) {
        return fail(`函数名「${name}」是内置函数或保留名称，请换一个名称（例如 f、g、h）`);
      }
      const checked = checkFunctionExpression(rhs, sliderNames, sliderValues);
      if (!checked.expr) return fail(checked.error ?? BAD_FUNCTION_EXPRESSION_GENERIC);
      return upsertNamedFunction(name, checked.expr, objects);
    }
    if (/^[^()]+\(\s*x\s*\)$/.test(lhs)) {
      return fail('函数名必须是简单的 ASCII 标识符（字母、数字或下划线，且不能以数字开头），例如 f(x) = x^2');
    }

    // General equation in x and y: linear equations and circles.
    return solveImplicitEquation(lhs, rhs, objects, sliderNames, sliderValues, spec);
  } catch {
    return fail('无法解析这个方程，请检查括号、运算符和变量名（例如 y = x^2 或 x^2 + y^2 = 9）');
  }
}
