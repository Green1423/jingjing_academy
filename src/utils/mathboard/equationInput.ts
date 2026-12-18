/**
 * Pure parser for equations / functions / point & vector expressions typed
 * directly in the algebra panel ("在代数区输入表达式").
 *
 * Loaded only through the lazy math-board chunk (this module imports mathjs).
 * It never mutates the incoming spec and never throws: every failure is
 * returned as `{ ok: false, error }` with a concise Chinese explanation.
 *
 * Supported inputs (examples):
 *   y = x^2 + 1        -> new function (auto label f, g, ..., f2, ...)
 *   f(x) = x^3 - x     -> new function named f, or in-place update of existing f
 *   x^2 - 2x + 1       -> function of x (sliders in the spec are allowed)
 *   y = a*x^2 + b      -> missing parameter sliders a,b are added automatically
 *   v = (a, b)         -> free vector from origin (a,b auto-added as sliders)
 *   w = 2v - u         -> vector linear combination of existing labelled vectors
 *   k = 2i + 3j        -> implicit scalar multiplication (mathjs AST)
 *   P = (a, b)         -> free point at (a,b)
 *   a*x + b*y = c      -> parameterized linear equation -> y=(c-a*x)/b
 *   (x-a)^2+(y-b)^2=r^2 -> parameterized circle with dynamic centre/radius
 *   x + y = 3          -> linear equation, turned into y = 3 - x
 *   x^2 + y^2 = 9      -> circle (adds its center point + circle)
 *   (x - 1)^2 + (y + 2)^2 = 9, x² + y² = 9 (unicode is normalised first)
 *
 * Unsupported implicit curves (ellipse / hyperbola / parabola / ...) and
 * vertical lines return a clear error instead of guessing.
 */
import { derivative, simplify } from 'mathjs';
import type {
  MathBoardCircle,
  MathBoardFunction,
  MathBoardObject,
  MathBoardPoint,
  MathBoardSlider,
  MathBoardSpec,
} from '@/types/mathboard';
import {
  collectScalarSymbols,
  compileNumericExpression,
  expressionError,
  isMathjsBuiltinIdentifier,
  isScalarMathConstant,
  isScalarMathFunction,
  normalizeScalarNotation,
  validateFunctionExpression,
} from '@/utils/mathboard/expr';
import {
  containsIdentifier,
  outerParenthesesInner,
  parenthesesBalanced,
  splitTopLevelList,
} from '@/utils/mathboard/expressionSyntax';
import {
  evaluateVectorExpression,
  type VectorComponentExpressions,
} from '@/utils/mathboard/vectorExpressions';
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

function fail(error: string): MathBoardEquationInputResult {
  return { ok: false, error };
}

function ok(objects: MathBoardObject[], primaryId: string, message: string): MathBoardEquationInputResult {
  return { ok: true, objects, primaryId, message };
}

// Text normalization and mathjs AST symbol inspection live in `scalarExpr.ts`
// (shared with the 3D input and both expression editors).
export const normalizeMathBoardEquationInput = normalizeScalarNotation;
type ExpressionSymbols = ReturnType<typeof collectScalarSymbols>;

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

/**
 * Add a slider for every free identifier used as a parameter. x/y remain the
 * dependent/axis variables; math constants and functions are never sliders.
 */
function addAutoParameterSliders(
  expressions: string[],
  baseAllowed: Set<string>,
  objects: MathBoardObject[],
  sliderNames: string[],
  sliderValues: Map<string, number>,
  autoSliders: MathBoardSlider[],
): void {
  for (const expression of expressions) {
    let symbols: ExpressionSymbols;
    try {
      symbols = collectScalarSymbols(
        expression,
        new Set([...baseAllowed, ...sliderNames]),
      );
    } catch {
      continue;
    }
    for (const name of symbols.unknownVariables) {
      if (
        baseAllowed.has(name) ||
        sliderNames.includes(name) ||
        name === 'x' ||
        name === 'y' ||
        isScalarMathConstant(name) ||
        isScalarMathFunction(name) ||
        isMathjsBuiltinIdentifier(name) ||
        MATHBOARD_RESERVED_IDS.has(name)
      ) {
        continue;
      }
      const taken = new Set([
        ...objects.map((item) => item.id),
        ...autoSliders.map((item) => item.id),
      ]);
      const slider: MathBoardSlider = {
        id: makeMathBoardId('slider', taken),
        kind: 'slider',
        name,
        min: -5,
        max: 5,
        step: 0.1,
        value: 1,
        color: 'secondary',
      };
      autoSliders.push(slider);
      sliderNames.push(name);
      sliderValues.set(name, slider.value);
    }
  }
}

/** Validate a scalar component used by a vector/point expression. */
function checkParameterOnlyExpression(
  rhsRaw: string,
  sliderNames: string[],
  sliderValues: Map<string, number>,
): FunctionExpressionCheck {
  const rhs = rhsRaw.trim();
  if (!rhs) return { error: '分量不能为空' };
  if (!parenthesesBalanced(rhs)) return { error: UNBALANCED_PAREN_ERROR };
  const checked = validateFunctionExpression(rhs);
  if (checked.error) return { error: checked.error };
  const expr = checked.expr;
  if (!expr) return { error: '分量表达式为空' };
  let symbols: ExpressionSymbols;
  try {
    symbols = collectScalarSymbols(expr, new Set(sliderNames));
  } catch {
    return { error: '分量表达式无法解析，请检查括号与运算符' };
  }
  if (symbols.unknownFunctions.length > 0) {
    return { error: `分量包含无法识别的函数：${symbols.unknownFunctions.join('、')}` };
  }
  if (symbols.unknownVariables.length > 0) {
    return {
      error: `分量包含不可用变量：${symbols.unknownVariables.join('、')}；分量只能使用已有滑动条或新参数（如 a、t），x/y 留给函数与方程`,
    };
  }
  if (!canEvaluateFunctionExpression(expr, sliderNames, sliderValues)) {
    return { error: '分量表达式无法求值，请检查函数参数与运算' };
  }
  return { expr };
}

/** Split "expr1, expr2" at top-level commas only (function arguments may contain commas). */
function vectorRhsInner(rhs: string): string | null {
  const text = rhs.trim();
  const wrapped = /^vector\s*\(([\s\S]*)\)$/.exec(text);
  if (wrapped) return wrapped[1];
  return outerParenthesesInner(text);
}

/** Component expressions for every labelled vector in the 2D algebra list. */
function collectVectorComponents(objects: MathBoardObject[]): Map<string, VectorComponentExpressions> {
  const pairs = new Map<string, VectorComponentExpressions>();
  const coordinate = (value: string | number | undefined): string => {
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    const text = typeof value === 'string' ? value.trim() : '';
    return text || '0';
  };
  for (const obj of objects) {
    if (obj.kind !== 'vector') continue;
    const label = (obj.label ?? '').trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(label)) continue;
    const from = objects.find((item) => item.id === obj.from);
    const to = objects.find((item) => item.id === obj.to);
    if (from?.kind !== 'point' || to?.kind !== 'point') continue;
    pairs.set(label, [
      `(${coordinate(to.x)}) - (${coordinate(from.x)})`,
      `(${coordinate(to.y)}) - (${coordinate(from.y)})`,
    ]);
  }
  return pairs;
}
/** Create (or update) a named point / vector from two validated scalar expressions. */
function upsertTupleExpression(
  name: string,
  exprX: string,
  exprY: string,
  isPoint: boolean,
  objects: MathBoardObject[],
): MathBoardEquationInputResult {
  if (isPoint) {
    const existing = objects.find(
      (obj): obj is MathBoardPoint =>
        obj.kind === 'point' &&
        !obj.construct &&
        !obj.helper &&
        (obj.label ?? '').trim() === name,
    );
    if (existing) {
      const updated: MathBoardPoint = { ...existing, x: exprX, y: exprY };
      return ok([updated], existing.id, `已更新点 ${name} = (${exprX}, ${exprY})`);
    }
    const ids = idsOf(objects);
    const point: MathBoardPoint = {
      id: makeMathBoardId('point', ids),
      kind: 'point',
      label: name,
      x: exprX,
      y: exprY,
      color: 'primary',
    };
    return ok([point], point.id, `已添加点 ${name} = (${exprX}, ${exprY})`);
  }

  const existing = objects.find(
    (obj) => obj.kind === 'vector' && (obj.label ?? '').trim() === name,
  );
  if (existing && existing.kind === 'vector') {
    const from = objects.find((obj) => obj.id === existing.from);
    const to = objects.find((obj) => obj.id === existing.to);
    if (
      from?.kind === 'point' &&
      from.helper === true &&
      to?.kind === 'point' &&
      to.helper === true
    ) {
      const updatedTip: MathBoardPoint = { ...to, x: exprX, y: exprY };
      return ok([updatedTip], existing.id, `已更新向量 ${name} = (${exprX}, ${exprY})`);
    }
    if (!(from?.kind === 'point' && from.helper === true && to?.kind === 'point' && to.helper === true)) {
      return fail(`已存在同名手动画向量「${name}」，请换一个名称或删除后重建`);
    }
  }

  const taken = idsOf(objects);
  const originId = makeMathBoardId('point', taken);
  taken.add(originId);
  const tipId = makeMathBoardId('point', taken);
  taken.add(tipId);
  const origin: MathBoardPoint = {
    id: originId,
    kind: 'point',
    x: '0',
    y: '0',
    fixed: true,
    hidden: true,
    helper: true,
  };
  const tip: MathBoardPoint = {
    id: tipId,
    kind: 'point',
    x: exprX,
    y: exprY,
    fixed: true,
    hidden: true,
    helper: true,
  };
  const vector: MathBoardObject = {
    id: makeMathBoardId('vector', taken),
    kind: 'vector',
    label: name,
    from: originId,
    to: tipId,
    color: 'primary',
    strokeWidth: 2.5,
  };
  return ok([origin, tip, vector], vector.id, `已添加向量 ${name} = (${exprX}, ${exprY})`);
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
    symbols = collectScalarSymbols(expr, new Set(['x', ...sliderNames]));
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
/**
 * Parameterised implicit equations must stay dynamic when a slider moves.
 * Differentiate symbolically: equations linear in y become y = f(x, params);
 * equations with equal constant second derivatives and no xy term become a
 * circle whose centre/radius are slider expressions. Returns null when the
 * equation is not one of these shapes (caller reports a clear limitation).
 */
function trySolveParameterizedImplicit(
  lhsText: string,
  rhsText: string,
  objects: MathBoardObject[],
  sliderNames: string[],
  sliderValues: Map<string, number>,
  spec: MathBoardSpec,
): MathBoardEquationInputResult | null {
  try {
    const compact = (text: string): string => text.replace(/\s+/g, '');
    const usesAxis = (text: string): boolean => containsIdentifier(text, 'x') || containsIdentifier(text, 'y');
    const F = `(${lhsText}) - (${rhsText})`;
    const firstY = simplify(derivative(F, 'y')).toString();
    if (!usesAxis(firstY)) {
      if (compact(firstY) === '0') return null;
      const rest = simplify(F, { y: 0 }).toString();
      const rawExpr = simplify(`(-(${rest})) / (${firstY})`).toString();
      const checked = checkFunctionExpression(rawExpr, sliderNames, sliderValues);
      if (!checked.expr) return fail(`含参数方程无法化为 y = f(x)：${checked.error}`);
      return createFunction(checked.expr, objects, 'function');
    }

    const firstX = simplify(derivative(F, 'x')).toString();
    const secondY = simplify(derivative(firstY, 'y')).toString();
    const secondX = simplify(derivative(firstX, 'x')).toString();
    const mixed = simplify(derivative(firstX, 'y')).toString();
    if (usesAxis(secondY) || usesAxis(secondX)) return null;
    if (compact(mixed) !== '0') return null;
    if (compact(simplify(`(${secondY}) - (${secondX})`).toString()) !== '0') return null;

    const quad = simplify(`(${secondY}) / 2`).toString();
    const linearX = simplify(firstX, { x: 0, y: 0 }).toString();
    const linearY = simplify(firstY, { x: 0, y: 0 }).toString();
    const constant = simplify(F, { x: 0, y: 0 }).toString();
    const centerX = simplify(`-(${linearX}) / (2 * (${quad}))`).toString();
    const centerY = simplify(`-(${linearY}) / (2 * (${quad}))`).toString();
    const radiusSquared = simplify(
      `(${centerX}) ^ 2 + (${centerY}) ^ 2 - (${constant}) / (${quad})`,
    ).toString();
    const radiusExpr = simplify(`sqrt(${radiusSquared})`).toString();

    const scope: Record<string, number> = {};
    for (const name of sliderNames) scope[name] = sliderValues.get(name) ?? 0;
    const numeric = (expr: string): number | null => {
      const fn = compileNumericExpression(expr);
      const value = fn ? fn(scope) : null;
      return value !== null && Number.isFinite(value) ? value : null;
    };
    const cx = numeric(centerX);
    const cy = numeric(centerY);
    const radiusNow = numeric(radiusExpr);
    if (cx === null || cy === null || radiusNow === null || radiusNow <= 1e-9) return null;
    const left = compileNumericExpression(lhsText);
    const right = compileNumericExpression(rhsText);
    if (!left || !right) return null;
    for (let i = 0; i < 8; i += 1) {
      const angle = (Math.PI * 2 * i) / 8;
      const x = cx + radiusNow * Math.cos(angle);
      const y = cy + radiusNow * Math.sin(angle);
      const l = left({ ...scope, x, y });
      const r = right({ ...scope, x, y });
      if (l === null || r === null || !Number.isFinite(l) || !Number.isFinite(r)) return null;
      if (Math.abs(l - r) > 1e-5 * Math.max(1, Math.abs(l), Math.abs(r))) return null;
    }

    const taken = idsOf(objects);
    const center: MathBoardPoint = {
      id: makeMathBoardId('point', taken),
      kind: 'point',
      label: nextPointLabel(spec),
      x: centerX,
      y: centerY,
      color: 'primary',
    };
    taken.add(center.id);
    const circle: MathBoardCircle = {
      id: makeMathBoardId('circle', taken),
      kind: 'circle',
      center: center.id,
      radius: radiusExpr,
      color: 'primary',
      strokeWidth: 2.5,
    };
    return ok(
      [center, circle],
      circle.id,
      `已添加参数圆：圆心 (${centerX}, ${centerY})，半径 ${radiusExpr}`,
    );
  } catch {
    return null;
  }
}

function solveImplicitEquation(
  lhsText: string,
  rhsText: string,
  objects: MathBoardObject[],
  sliderNames: string[],
  sliderValues: Map<string, number>,
  spec: MathBoardSpec,
): MathBoardEquationInputResult {
  if (sliderNames.some((name) => containsIdentifier(lhsText, name) || containsIdentifier(rhsText, name))) {
    const solved = trySolveParameterizedImplicit(
      lhsText, rhsText, objects, sliderNames, sliderValues, spec,
    );
    if (solved) return solved;
    return fail('含参数的隐式方程目前只支持可化为 y = f(x) 的一次方程或圆；其他参数曲线请改用显式函数 y = …');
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
      const symbols = collectScalarSymbols(side, allowed);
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

function parseMathBoardEquationInputCore(
  raw: string,
  spec: MathBoardSpec,
  autoSliders: MathBoardSlider[],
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
    const addAutoParameters = (expressions: string[], baseAllowed: Set<string>): void => {
      addAutoParameterSliders(
        expressions,
        baseAllowed,
        objects,
        sliderNames,
        sliderValues,
        autoSliders,
      );
    };

    const equalsCount = (normalized.match(/=/g) ?? []).length;
    if (equalsCount > 1) {
      return fail('一次只能输入一个等式（只支持一个等号 "="），例如 y = x^2 或 x^2 + y^2 = 9');
    }

    if (equalsCount === 0) {
      // A bare expression that mentions y is an implicit equation "expr = 0":
      // let the implicit solver accept linear/circle cases or explain why not.
      if (containsIdentifier(normalized, 'y')) {
        addAutoParameters([normalized], new Set(['x', 'y']));
        return solveImplicitEquation(normalized, '0', objects, sliderNames, sliderValues, spec);
      }
      addAutoParameters([normalized], new Set(['x']));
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
      addAutoParameters([rhs], new Set(['x']));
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
      addAutoParameters([rhs], new Set(['x']));
      const checked = checkFunctionExpression(rhs, sliderNames, sliderValues);
      if (!checked.expr) return fail(checked.error ?? BAD_FUNCTION_EXPRESSION_GENERIC);
      return upsertNamedFunction(name, checked.expr, objects);
    }
    if (/^[^()]+\(\s*x\s*\)$/.test(lhs)) {
      return fail('函数名必须是简单的 ASCII 标识符（字母、数字或下划线，且不能以数字开头），例如 f(x) = x^2');
    }

    // Vector literal v = (a, b) / vector(a, b); uppercase names define a free point P = (a, b).
    const tupleName = /^([A-Za-z_][A-Za-z0-9_]*)$/.exec(lhs);
    const tupleInner = tupleName ? vectorRhsInner(rhs) : null;
    if (tupleName && tupleInner !== null) {
      const parts = splitTopLevelList(tupleInner);
      if (!parts || parts.length !== 2) return fail('二维向量/点需要两个分量，例如 v = (a, b)');
      addAutoParameters(parts, new Set());
      const xPart = checkParameterOnlyExpression(parts[0], sliderNames, sliderValues);
      if (!xPart.expr) return fail(`x 分量：${xPart.error ?? '无法解析'}`);
      const yPart = checkParameterOnlyExpression(parts[1], sliderNames, sliderValues);
      if (!yPart.expr) return fail(`y 分量：${yPart.error ?? '无法解析'}`);
      return upsertTupleExpression(tupleName[1], xPart.expr, yPart.expr, /^[A-Z]/.test(tupleName[1]), objects);
    }

    // Labelled vector linear combination: l = 2i + 3j, w = 2(l - i), etc.
    const labelledVectors = collectVectorComponents(objects);
    const referencesVector = Boolean(
      tupleName && [...labelledVectors.keys()].some((label) => containsIdentifier(rhs, label)),
    );
    if (tupleName && referencesVector) {
      addAutoParameters([rhs], new Set(labelledVectors.keys()));
      const evaluated = evaluateVectorExpression(rhs, labelledVectors);
      if (!evaluated.ok) return fail(evaluated.error);
      const xPart = checkParameterOnlyExpression(evaluated.components[0], sliderNames, sliderValues);
      if (!xPart.expr) return fail(`x 分量：${xPart.error ?? '无法解析'}`);
      const yPart = checkParameterOnlyExpression(evaluated.components[1], sliderNames, sliderValues);
      if (!yPart.expr) return fail(`y 分量：${yPart.error ?? '无法解析'}`);
      return upsertTupleExpression(tupleName[1], xPart.expr, yPart.expr, false, objects);
    }

    // Scalar parameter definition: a = 2 / k = b + 1 -> create or update slider.
    if (
      tupleName &&
      !['x', 'y'].includes(tupleName[1]) &&
      !containsIdentifier(rhs, 'x') &&
      !containsIdentifier(rhs, 'y') &&
      !containsIdentifier(rhs, tupleName[1]) &&
      !isScalarMathFunction(tupleName[1]) &&
      !isScalarMathConstant(tupleName[1]) &&
      !isMathjsBuiltinIdentifier(tupleName[1])
    ) {
      addAutoParameters([rhs], new Set());
      const checked = checkParameterOnlyExpression(rhs, sliderNames, sliderValues);
      if (!checked.expr) return fail(`参数 ${tupleName[1]}：${checked.error ?? '表达式无法解析'}`);
      const fn = compileNumericExpression(checked.expr);
      const scope: Record<string, number> = {};
      for (const name of sliderNames) scope[name] = sliderValues.get(name) ?? 0;
      const value = fn ? fn(scope) : null;
      if (value === null || !Number.isFinite(value)) return fail('参数表达式的结果不是有限的数值');
      const existing = objects.find(
        (item): item is MathBoardSlider => item.kind === 'slider' && item.name === tupleName[1],
      );
      const slider: MathBoardSlider = existing
        ? { ...existing, value }
        : {
            id: makeMathBoardId('slider', idsOf(objects)),
            kind: 'slider',
            name: tupleName[1],
            min: Math.min(-5, Math.floor(value)),
            max: Math.max(5, Math.ceil(value)),
            step: 0.1,
            value,
            color: 'secondary',
          };
      if (!existing) {
        slider.min = Math.min(slider.min, value);
        slider.max = Math.max(slider.max, value);
      }
      return ok(
        [slider],
        slider.id,
        existing
          ? `已更新参数滑动条 ${slider.name} = ${Number(value.toFixed(6))}`
          : `已添加参数滑动条 ${slider.name} = ${Number(value.toFixed(6))}`,
      );
    }

    // General equation in x and y: linear equations and circles.
    addAutoParameters([lhs, rhs], new Set(['x', 'y']));
    return solveImplicitEquation(lhs, rhs, objects, sliderNames, sliderValues, spec);
  } catch {
    return fail('无法解析这个方程，请检查括号、运算符和变量名（例如 y = x^2 或 x^2 + y^2 = 9）');
  }
}

/** Algebra-area expression entry; free parameters are materialised as sliders in the same undo step. */
export function parseMathBoardEquationInput(
  raw: string,
  spec: MathBoardSpec,
): MathBoardEquationInputResult {
  const autoSliders: MathBoardSlider[] = [];
  const result = parseMathBoardEquationInputCore(raw, spec, autoSliders);
  if (!result.ok || autoSliders.length === 0) return result;
  const names = autoSliders.map((slider) => slider.name).join('、');
  return {
    ...result,
    objects: [...autoSliders, ...result.objects],
    message: `${result.message} · 已自动添加参数滑动条：${names}`,
  };
}

/**
 * Edit an existing algebra object's defining expression in place.
 *
 * Unlike the "add expression" composer this never creates a second object for
 * the edited target: the returned partial `objects` contain the SAME target id
 * (plus any automatically introduced parameter sliders / a newly required
 * circle-center point). Callers merge by id in a single undoable commit.
 */
export function replaceMathBoardObjectExpression(
  raw: string,
  spec: MathBoardSpec,
  targetId: string,
): MathBoardEquationInputResult {
  try {
    const source = typeof raw === 'string' ? raw.trim() : '';
    const target = spec.objects.find((o) => o.id === targetId);
    if (!target) return fail('找不到要编辑的对象，可能已被删除或切换了文件');
    if (!source) return fail('原始表达式不能为空');
    if (source.length > MAX_INPUT_LENGTH) return fail('输入过长，请精简方程或函数表达式');
    const normalized = normalizeMathBoardEquationInput(source);
    if (!normalized) return fail('原始表达式不能为空');
    const eq = normalized.indexOf('=');
    const lhs = eq >= 0 ? normalized.slice(0, eq).trim() : '';
    const rhs = eq >= 0 ? normalized.slice(eq + 1).trim() : normalized;
    if (normalized.split('=').length > 2) return fail('一次只能编辑一个等式（只支持一个等号 "="）');
    if (!rhs) return fail('等号右边不能为空，请填写完整的原始表达式');

    if (target.kind === 'point') {
      if (target.construct || target.helper) {
        return fail('派生点没有独立的坐标原始表达式；请编辑它所引用的自由点，或删除构造后重新添加');
      }
      const name = lhs || target.label?.trim() || 'P';
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || MATHBOARD_RESERVED_IDS.has(name)) {
        return fail('点的名称必须是字母开头的字母/数字/下划线标识符（例如 P）');
      }
      if (spec.objects.some((o) => o.id !== target.id && o.label?.trim() === name)) {
        return fail(`已存在名为「${name}」的对象，请换一个名称`);
      }
      // Always parse through a fresh free point, then adopt only its defining
      // x/y expressions onto the original target id.
      const parsed = parseMathBoardEquationInput(`PointExpressionEdit = ${rhs}`, spec);
      if (!parsed.ok) return parsed;
      const edited = parsed.objects.find(
        (o): o is MathBoardPoint => o.kind === 'point' && !o.helper && !o.construct,
      );
      if (!edited) return fail('点需要写成两个坐标分量，例如 P = (a + 1, 2*sin(a))');
      const { construct: _c, helper: _h, ...base } = target;
      const updated: MathBoardPoint = { ...base, label: name, x: edited.x ?? '0', y: edited.y ?? '0' };
      const extras = parsed.objects.filter((o) => o !== edited && o.id !== target.id);
      return {
        ok: true,
        objects: [updated, ...extras],
        primaryId: target.id,
        message: `已更新点 ${name} = (${String(updated.x)}, ${String(updated.y)})`,
      };
    }

    if (target.kind === 'function') {
      let name = normalizeFunctionLabel(target.label);
      if (!name) name = 'f';
      if (lhs && !/^y$/i.test(lhs)) {
        const named = /^([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*x\s*\)$/.exec(lhs);
        if (!named) return fail('函数原始表达式应写成 f(x) = ...（或只填写等号右侧的表达式）');
        name = named[1];
      }
      if (spec.objects.some((o) => o.id !== target.id && o.kind === 'function' && normalizeFunctionLabel(o.label) === name)) {
        return fail(`已存在同名函数「${name}(x)」，请换一个函数名或直接修改原函数右侧表达式`);
      }
      const parsed = parseMathBoardEquationInput(`${name}(x) = ${rhs}`, spec);
      if (!parsed.ok) return parsed;
      const edited = parsed.objects.find((o): o is MathBoardFunction => o.kind === 'function');
      if (!edited) return fail('无法解析函数原始表达式，例如 f(x) = a*x^2 + sin(x)');
      const updated: MathBoardFunction = { ...target, label: name, expr: edited.expr };
      const extras = parsed.objects.filter((o) => o !== edited && o.id !== target.id);
      return {
        ok: true,
        objects: [updated, ...extras],
        primaryId: target.id,
        message: `已更新函数 ${name}(x) = ${edited.expr}`,
      };
    }

    if (target.kind === 'slider') {
      if (lhs && lhs !== target.name) {
        return fail(`滑动条的原始表达式必须以当前变量名 ${target.name} 开头；如需改名请使用下方属性里的变量名`);
      }
      if (!lhs) {
        // Bare right-hand side is allowed: it updates this slider's value.
      }
      const parsed = parseMathBoardEquationInput(`${target.name} = ${rhs}`, spec);
      if (!parsed.ok) return parsed;
      const edited = parsed.objects.find((o) => o.id === parsed.primaryId);
      if (!edited || edited.kind !== 'slider') {
        return fail(`滑动条的原始表达式应计算为一个有限数值，例如 ${target.name} = 2.5`);
      }
      const updated: MathBoardSlider = { ...target, value: edited.value };
      const extras = parsed.objects.filter((o) => o.id !== edited.id && o.id !== target.id);
      return {
        ok: true,
        objects: [updated, ...extras],
        primaryId: target.id,
        message: `已更新参数 ${target.name} = ${edited.value}`,
      };
    }

    if (target.kind === 'circle') {
      if (eq < 0) return fail('圆需要完整的原始方程，例如 (x - a)^2 + (y - b)^2 = r^2');
      const parsed = parseMathBoardEquationInput(normalized, spec);
      if (!parsed.ok) return parsed;
      const edited = parsed.objects.find((o): o is MathBoardCircle => o.kind === 'circle');
      if (!edited) return fail('圆的原始表达式需是圆方程，例如 (x - 1)^2 + (y + 2)^2 = 9；一次方程请改用函数');
      const { through: _through, ...base } = target;
      const updated: MathBoardCircle = {
        ...base,
        center: edited.center,
        ...(edited.radius !== undefined ? { radius: edited.radius } : { radius: '1' }),
      };
      const extras = parsed.objects.filter((o) => o.id !== edited.id && o.id !== target.id);
      return {
        ok: true,
        objects: [updated, ...extras],
        primaryId: target.id,
        message: `已更新圆 ${target.label?.trim() || target.id} 的原始方程`,
      };
    }

    return fail('这种几何对象由所引用的点、线或构造派生，没有独立的代数原始表达式；请编辑它引用的对象或使用属性面板');
  } catch {
    return fail('无法解析这个原始表达式，请检查括号、运算符和变量名');
  }
}
