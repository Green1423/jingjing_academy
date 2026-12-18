/**
 * Algebra-area expression input for the 3D math board.
 *
 * Supported assignments (mathjs syntax, shared notation normalizer):
 *   P = (1, 2, a)        / P = point(1, 2, a)    -> point3d (uppercase name)
 *   v = (a, b, 1)        / v = vector(a, b, 1)   -> vector3d (lowercase name)
 *   w = 2u - 3v                                  -> vector linear combination
 *   a = 2 * b + 1                                 -> numeric parameter slider3d
 *   z = a*x^2 - b*y      / f(x, y) = ...          -> surface3d
 *
 * Free scalar parameters become slider3d objects in the same undoable commit.
 * Vector AST evaluation and scalar normalization/validation are shared with 2D.
 */
import type {
  MathBoard3DObject,
  MathBoard3DPoint,
  MathBoard3DScene,
  MathBoard3DSlider,
  MathBoard3DSurface,
  MathBoard3DVector,
} from '@/types/mathboard3d';
import {
  collectScalarSymbols,
  compileScalarExpression,
  evaluateScalarExpression,
  isMathjsBuiltinIdentifier,
  isScalarMathFunction,
  normalizeScalarNotation,
  scalarExpressionError,
  type ScalarExpressionScope,
} from '@/utils/mathboard/scalarExpr';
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
import { makeMathBoard3DId, mathBoard3DSliderScope } from './scene';
import { sanitizeSurfaceExpression, validateSurfaceExpression } from './expr';

export type MathBoard3DAlgebraResult =
  | { ok: true; objects: MathBoard3DObject[]; primaryId: string; message: string }
  | { ok: false; error: string };

const MAX_INPUT_LENGTH = 600;
const AXIS_VARIABLES = new Set(['x', 'y', 'z']);
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

function fail(error: string): MathBoard3DAlgebraResult {
  return { ok: false, error };
}

function ok(objects: MathBoard3DObject[], primaryId: string, message: string): MathBoard3DAlgebraResult {
  return { ok: true, objects, primaryId, message };
}

function coordinateText(value: string | number | undefined): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  const text = typeof value === 'string' ? value.trim() : '';
  return text || '0';
}

function sceneScope(scene: MathBoard3DScene): {
  sliderNames: string[];
  sliderValues: Map<string, number>;
} {
  const scope = mathBoard3DSliderScope(scene.objects);
  return { sliderNames: Object.keys(scope), sliderValues: new Map(Object.entries(scope)) };
}

function scopeRecord(values: Map<string, number>): ScalarExpressionScope {
  const scope: ScalarExpressionScope = {};
  for (const [name, value] of values) scope[name] = value;
  return scope;
}

/** Add one MathBoard3DSlider per free scalar identifier used by the input. */
function addAutoSliders(
  expressions: string[],
  baseAllowed: Set<string>,
  scene: MathBoard3DScene,
  sliderNames: string[],
  sliderValues: Map<string, number>,
  autoSliders: MathBoard3DSlider[],
): void {
  for (const expression of expressions) {
    let symbols: ReturnType<typeof collectScalarSymbols>;
    try {
      symbols = collectScalarSymbols(expression, new Set([...baseAllowed, ...sliderNames]));
    } catch {
      continue;
    }
    for (const rawName of symbols.unknownVariables) {
      const name = rawName.trim();
      if (
        !IDENTIFIER.test(name) ||
        AXIS_VARIABLES.has(name) ||
        baseAllowed.has(name) ||
        sliderNames.includes(name) ||
        isScalarMathFunction(name) ||
        isMathjsBuiltinIdentifier(name)
      ) {
        continue;
      }
      const taken = new Set([
        ...scene.objects.map((obj) => obj.id),
        ...autoSliders.map((slider) => slider.id),
      ]);
      const slider: MathBoard3DSlider = {
        id: makeMathBoard3DId('slider3d', taken),
        kind: 'slider3d',
        name,
        min: -5,
        max: 5,
        step: 0.1,
        value: 1,
        color: 'tertiary',
      };
      autoSliders.push(slider);
      sliderNames.push(name);
      sliderValues.set(name, 1);
    }
  }
}

function checkScalarComponent(
  raw: string,
  allowedVariables: Iterable<string>,
  scope: ScalarExpressionScope,
  label: string,
): { expr: string } | { error: string } {
  const expr = raw.trim();
  if (!expr) return { error: `${label}不能为空` };
  if (!parenthesesBalanced(expr)) return { error: `${label}括号不匹配，请检查括号是否成对` };
  const compileError = scalarExpressionError(expr);
  if (compileError) return { error: `${label}无法解析：${compileError}` };
  let symbols: ReturnType<typeof collectScalarSymbols>;
  try {
    symbols = collectScalarSymbols(expr, new Set(allowedVariables));
  } catch {
    return { error: `${label}无法解析，请检查括号与运算符` };
  }
  if (symbols.unknownFunctions.length > 0) {
    return { error: `${label}包含无法识别的函数：${symbols.unknownFunctions.join('、')}` };
  }
  if (symbols.unknownVariables.length > 0) {
    return {
      error: `${label}包含不可用变量：${symbols.unknownVariables.join('、')}；坐标/向量分量只能使用数字、已有或新增滑动条、标量函数（x/y/z 留给曲面）`,
    };
  }
  if (!compileScalarExpression(expr) || evaluateScalarExpression(expr, scope) === null) {
    return { error: `${label}无法求值，请检查函数参数、括号与运算` };
  }
  return { expr };
}

function tupleRhs(rhs: string): { inner: string; explicitKind: 'point' | 'vector' | null } | null {
  const text = rhs.trim();
  const explicit = /^(point|vector)\s*\(([\s\S]*)\)$/.exec(text);
  if (explicit) {
    return { inner: explicit[2], explicitKind: explicit[1] === 'point' ? 'point' : 'vector' };
  }
  const inner = outerParenthesesInner(text);
  return inner === null ? null : { inner, explicitKind: null };
}

function collectNamedVectors(scene: MathBoard3DScene): Map<string, VectorComponentExpressions> {
  const vectors = new Map<string, VectorComponentExpressions>();
  for (const obj of scene.objects) {
    if (obj.kind !== 'vector3d') continue;
    const label = (obj.label ?? '').trim();
    if (!IDENTIFIER.test(label)) continue;
    vectors.set(label, [coordinateText(obj.x), coordinateText(obj.y), coordinateText(obj.z)]);
  }
  return vectors;
}

function upsertPoint(
  scene: MathBoard3DScene,
  name: string,
  x: string,
  y: string,
  z: string,
): MathBoard3DAlgebraResult {
  const existing = scene.objects.find(
    (obj): obj is MathBoard3DPoint => obj.kind === 'point3d' && (obj.label ?? '').trim() === name,
  );
  if (existing) {
    const updated: MathBoard3DPoint = { ...existing, x, y, z };
    return ok([updated], existing.id, `已更新点 ${name} = (${x}, ${y}, ${z})`);
  }
  const taken = new Set(scene.objects.map((obj) => obj.id));
  const point: MathBoard3DPoint = {
    id: makeMathBoard3DId('point3d', taken),
    kind: 'point3d',
    label: name,
    x,
    y,
    z,
    color: 'primary',
  };
  return ok([point], point.id, `已添加点 ${name} = (${x}, ${y}, ${z})`);
}

function upsertVector(
  scene: MathBoard3DScene,
  name: string,
  x: string,
  y: string,
  z: string,
): MathBoard3DAlgebraResult {
  const existing = scene.objects.find(
    (obj): obj is MathBoard3DVector => obj.kind === 'vector3d' && (obj.label ?? '').trim() === name,
  );
  if (existing) {
    const updated: MathBoard3DVector = { ...existing, x, y, z };
    return ok([updated], existing.id, `已更新向量 ${name} = (${x}, ${y}, ${z})`);
  }
  const taken = new Set(scene.objects.map((obj) => obj.id));
  const vector: MathBoard3DVector = {
    id: makeMathBoard3DId('vector3d', taken),
    kind: 'vector3d',
    label: name,
    x,
    y,
    z,
    color: 'primary',
    strokeWidth: 2.8,
  };
  return ok([vector], vector.id, `已添加向量 ${name} = (${x}, ${y}, ${z})`);
}

function upsertSlider(
  scene: MathBoard3DScene,
  name: string,
  value: number,
): MathBoard3DAlgebraResult {
  const existing = scene.objects.find(
    (obj): obj is MathBoard3DSlider => obj.kind === 'slider3d' && obj.name === name,
  );
  if (existing) {
    const next: MathBoard3DSlider = {
      ...existing,
      min: Math.min(existing.min, Math.floor(value)),
      max: Math.max(existing.max, Math.ceil(value)),
      value,
    };
    return ok([next], next.id, `已更新参数滑动条 ${name} = ${Number(value.toFixed(6))}`);
  }
  const taken = new Set(scene.objects.map((obj) => obj.id));
  const slider: MathBoard3DSlider = {
    id: makeMathBoard3DId('slider3d', taken),
    kind: 'slider3d',
    name,
    min: Math.min(-5, Math.floor(value)),
    max: Math.max(5, Math.ceil(value)),
    step: 0.1,
    value,
    color: 'tertiary',
  };
  return ok([slider], slider.id, `已添加参数滑动条 ${name} = ${Number(value.toFixed(6))}`);
}

function appendedAutoSliders(result: MathBoard3DAlgebraResult, autoSliders: MathBoard3DSlider[]): MathBoard3DAlgebraResult {
  if (!result.ok || autoSliders.length === 0) return result;
  return {
    ...result,
    objects: [...autoSliders, ...result.objects],
    message: `${result.message} · 已自动添加参数滑动条：${autoSliders.map((slider) => slider.name).join('、')}`,
  };
}

/**
 * Parse one 3D algebra-area input against the current scene. Never mutates the
 * incoming scene; returns objects to merge (sliders first) plus primary id.
 */
export function parseMathBoard3DAlgebraInput(
  raw: string,
  scene: MathBoard3DScene,
): MathBoard3DAlgebraResult {
  try {
    const source = normalizeScalarNotation(raw);
    if (!source) return fail('请输入 3D 表达式，例如 P=(1,2,3)、v=(a,b,1)、z=x^2+y^2 或 a=2');
    if (source.length > MAX_INPUT_LENGTH) return fail('输入过长，请精简 3D 表达式');
    const equals = (source.match(/=/g) ?? []).length;
    if (equals !== 1) return fail('请输入一个赋值式，例如 P=(1,2,3)、v=(a,b,1)、z=a*x+y 或 a=2');
    const eqIndex = source.indexOf('=');
    const lhs = source.slice(0, eqIndex).trim();
    const rhs = source.slice(eqIndex + 1).trim();
    if (!lhs || !rhs) return fail('等号两边都需要填写内容');
    if (!parenthesesBalanced(source)) return fail('括号不匹配，请检查括号是否成对');

    const { sliderNames, sliderValues } = sceneScope(scene);
    const autoSliders: MathBoard3DSlider[] = [];
    const finish = (result: MathBoard3DAlgebraResult): MathBoard3DAlgebraResult =>
      appendedAutoSliders(result, autoSliders);

    // Surface: z = f(x, y) or f(x, y) = expression.
    const surfaceName = /^([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*x\s*,\s*y\s*\)$/.exec(lhs);
    if (lhs === 'z' || surfaceName) {
      const surfaceExpr = sanitizeSurfaceExpression(rhs);
      if (!surfaceExpr) return fail('曲面表达式为空');
      addAutoSliders([surfaceExpr], new Set(['x', 'y']), scene, sliderNames, sliderValues, autoSliders);
      const checked = validateSurfaceExpression(surfaceExpr, scopeRecord(sliderValues));
      if (checked.error) return fail(`曲面表达式：${checked.error}`);
      const taken = new Set([
        ...scene.objects.map((obj) => obj.id),
        ...autoSliders.map((slider) => slider.id),
      ]);
      const surface: MathBoard3DSurface = {
        id: makeMathBoard3DId('surface3d', taken),
        kind: 'surface3d',
        ...(surfaceName ? { label: `${surfaceName[1]}(x,y)` } : {}),
        color: 'tertiary',
        expr: checked.expr,
        xMin: -1.6,
        xMax: 1.6,
        yMin: -1.6,
        yMax: 1.6,
        resolution: 20,
        wireframe: true,
        fillOpacity: 0.26,
      };
      return finish(ok([surface], surface.id, `已添加曲面 z = ${checked.expr}`));
    }

    const nameMatch = /^([A-Za-z_][A-Za-z0-9_]*)$/.exec(lhs);
    if (!nameMatch) {
      return fail('请使用简单名称赋值，例如 P=(1,2,3)、v=(a,b,1)、z=x^2+y^2 或 a=2');
    }
    const name = nameMatch[1];
    const scope = () => scopeRecord(sliderValues);

    // Point / vector tuple: uppercase name -> point, lowercase -> vector. Explicit point(...)/vector(...) overrides.
    const tuple = tupleRhs(rhs);
    if (tuple) {
      const parts = splitTopLevelList(tuple.inner);
      if (!parts || parts.length !== 3) {
        return fail('空间点/向量需要三个分量，例如 P=(1, 2, 3) 或 v=(a, b, 1)');
      }
      const isPoint = tuple.explicitKind ? tuple.explicitKind === 'point' : /^[A-Z]/.test(name);
      addAutoSliders(parts, new Set(), scene, sliderNames, sliderValues, autoSliders);
      const allowed = new Set(sliderNames);
      const checked: string[] = [];
      for (const [index, axis] of ['x', 'y', 'z'].entries()) {
        const component = checkScalarComponent(parts[index], allowed, scope(), `${isPoint ? '点' : '向量'} ${axis} 分量`);
        if ('error' in component) return fail(component.error);
        checked.push(component.expr);
      }
      return finish(isPoint
        ? upsertPoint(scene, name, checked[0], checked[1], checked[2])
        : upsertVector(scene, name, checked[0], checked[1], checked[2]));
    }

    // Labelled vector linear combination: w = 2u - 3v, c = 0.5(a + b), etc.
    const namedVectors = collectNamedVectors(scene);
    if ([...namedVectors.keys()].some((label) => containsIdentifier(rhs, label))) {
      addAutoSliders([rhs], new Set(namedVectors.keys()), scene, sliderNames, sliderValues, autoSliders);
      const evaluated = evaluateVectorExpression(rhs, namedVectors);
      if (!evaluated.ok) return fail(evaluated.error);
      const allowed = new Set(sliderNames);
      const checked: string[] = [];
      for (const [index, axis] of ['x', 'y', 'z'].entries()) {
        const component = checkScalarComponent(evaluated.components[index], allowed, scope(), `向量 ${axis} 分量`);
        if ('error' in component) return fail(component.error);
        checked.push(component.expr);
      }
      return finish(upsertVector(scene, name, checked[0], checked[1], checked[2]));
    }

    // Numeric parameter assignment: a = 2, k = b + 1.
    if (containsIdentifier(rhs, name)) return fail(`参数 ${name} 不能在右侧引用自身`);
    if (containsIdentifier(rhs, 'x') || containsIdentifier(rhs, 'y') || containsIdentifier(rhs, 'z')) {
      return fail('变量 x/y/z 只能用于曲面表达式，例如 z = a*x^2 + b*y');
    }
    addAutoSliders([rhs], new Set(), scene, sliderNames, sliderValues, autoSliders);
    const numeric = checkScalarComponent(
      rhs,
      new Set(sliderNames),
      scope(),
      `参数 ${name} `,
    );
    if ('error' in numeric) return fail(numeric.error);
    const value = evaluateScalarExpression(numeric.expr, scope());
    if (value === null || !Number.isFinite(value)) return fail('参数表达式的结果不是有限的数值');
    return finish(upsertSlider(scene, name, value));
  } catch {
    return fail('无法解析这个 3D 表达式，请检查括号、运算符、分量数量与名称');
  }
}
