import { algebraDependencies, algebraSettings } from './algebraDependencies';
/**
 * Pure MathBoard spec helpers (no JSXGraph / mathjs imports!).
 *
 * The store and embed code import this module in the main bundle, so keep it
 * lightweight: factories, normalization, validation, dependency ordering,
 * fence serialization and the AI-readable description live here. Expression
 * compilation lives in `expr.ts` and is only loaded with the board chunk.
 */
import type {
  MathBoardAngle,
  MathBoardCircle,
  MathBoardColor,
  MathBoardFunction,
  MathBoardLinearObject,
  MathBoardMeasure,
  MathBoardObject,
  MathBoardObjectKind,
  MathBoardPoint,
  MathBoardPolygon,
  MathBoardSlider,
  MathBoardSpec,
  MathBoardViewport,
} from '@/types/mathboard';
import { DEFAULT_MATHBOARD_VIEWPORT } from '@/types/mathboard';
import type { MathBoard3DScene } from '@/types/mathboard3d';
import { makeUniqueMathBoardId } from './objectId';

export const MATHBOARD_COLORS: MathBoardColor[] = [
  'primary',
  'secondary',
  'tertiary',
  'error',
  'muted',
];

export const MATHBOARD_KIND_LABELS: Record<MathBoardObjectKind, string> = {
  unresolved: '待修正',
  point: '点',
  segment: '线段',
  line: '直线',
  ray: '射线',
  vector: '向量',
  circle: '圆',
  polygon: '多边形',
  function: '函数',
  slider: '滑动条',
  angle: '角',
  measure: '度量',
};

export const MATHBOARD_COLOR_LABELS: Record<MathBoardColor, string> = {
  primary: '主色',
  secondary: '辅色',
  tertiary: '强调色',
  error: '警示色',
  muted: '柔和',
};

/** Identifiers that must never be used as slider names (mathjs constants / functions / JS operators). */
export const MATHBOARD_RESERVED_IDS = new Set([
  'x', 'y', 'z', 'e', 'pi', 'tau', 'phi', 'i', 'Infinity', 'NaN', 'true', 'false', 'null', 'undefined',
  'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh',
  'sqrt', 'cbrt', 'abs', 'log', 'log2', 'log10', 'exp', 'floor', 'ceil', 'round', 'min', 'max', 'pow',
  'mod', 'sign', 'sec', 'csc', 'cot', 'random', 'gcd', 'lcm', 're', 'im', 'arg', 'conj',
  'and', 'or', 'not', 'xor', 'in', 'to', 'if', 'else', 'function', 'end', 'for', 'while', 'do', 'return',
  'const', 'let', 'var', 'new', 'delete', 'typeof', 'void', 'instanceof', 'try', 'catch', 'throw',
  'switch', 'case', 'break', 'continue', 'class', 'extends', 'super', 'this', 'import', 'export',
  'default', 'yield', 'await', 'async', 'static', 'get', 'set',
]);

/** Expression-capable fields per object kind (used for slider-name dependency extraction). */
export function mathBoardExpressionSources(obj: MathBoardObject): string[] {
  switch (obj.kind) {
    case 'point':
      return [obj.x, obj.y].filter((v): v is string | number => v !== undefined && v !== null).map(String);
    case 'circle':
      return obj.radius !== undefined && obj.radius !== null ? [String(obj.radius)] : [];
    case 'function':
      return [obj.expr, obj.xMin, obj.xMax]
        .filter((v): v is string | number => v !== undefined && v !== null)
        .map(String);
    default:
      return [];
  }
}

/** Identifiers appearing in an expression (slider-name dependency heuristic, no parser needed). */
export function mathBoardIdentifiers(source: string): string[] {
  const found = source.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? [];
  return Array.from(new Set(found));
}

export function makeMathBoardId(kind: MathBoardObjectKind, taken?: Set<string>): string {
  const prefix: Record<MathBoardObjectKind, string> = {
    unresolved: 'expr',
    point: 'p', segment: 's', line: 'l', ray: 'r', vector: 'v', circle: 'c', polygon: 'g',
    function: 'f', slider: 'sl', angle: 'a', measure: 'm',
  };
  return makeUniqueMathBoardId(prefix[kind], taken);
}

export function createMathBoardViewport(): MathBoardViewport {
  return { ...DEFAULT_MATHBOARD_VIEWPORT };
}

/** Axes + grid, no objects. Used for new boards and as a safe fallback for legacy docs. */
export function createEmptyMathBoard(title?: string | null): MathBoardSpec {
  const cleanTitle = (title ?? '').trim();
  return {
    version: 1,
    ...(cleanTitle ? { title: cleanTitle } : {}),
    objects: [],
    viewport: createMathBoardViewport(),
  };
}

/** Small showcase board (`createDemoMathBoard`) — also handy for tests and screenshots. */
export function createDemoMathBoard(title = '二次函数与中点'): MathBoardSpec {
  const objects: MathBoardObject[] = [
    { kind: 'slider', id: 'sl-a', name: 'a', label: 'a', min: -2, max: 3, step: 0.1, value: 1 },
    { kind: 'point', id: 'p-A', label: 'A', x: '-3', y: '0' },
    { kind: 'point', id: 'p-B', label: 'B', x: '3', y: '0' },
    { kind: 'point', id: 'p-C', label: 'C', x: '1', y: '3' },
    { kind: 'segment', id: 's-AB', label: 'AB', from: 'p-A', to: 'p-B', color: 'primary' },
    { kind: 'point', id: 'p-M', label: 'M', construct: { type: 'midpoint', a: 'p-A', b: 'p-B' }, color: 'tertiary' },
    {
      kind: 'line',
      id: 'l-perp',
      label: '中垂线',
      color: 'secondary',
      dashed: true,
      construct: { type: 'perpendicularBisector', a: 'p-A', b: 'p-B' },
    },
    { kind: 'polygon', id: 'g-ABC', label: '△ABC', vertices: ['p-A', 'p-C', 'p-B'], color: 'tertiary', fillOpacity: 0.12, showValue: true },
    { kind: 'circle', id: 'c-MC', label: '圆 M', center: 'p-M', through: 'p-C', color: 'secondary', showValue: false },
    { kind: 'function', id: 'f-quad', label: 'f(x)', expr: 'a * x^2 - 1', color: 'primary', strokeWidth: 3, xMin: '-3', xMax: '3' },
    { kind: 'measure', id: 'm-dist', label: 'AB', metric: 'distance', a: 'p-A', b: 'p-B' },
    { kind: 'measure', id: 'm-area', label: 'S', metric: 'area', polygon: 'g-ABC' },
  ];
  return { version: 1, title, objects, viewport: { ...DEFAULT_MATHBOARD_VIEWPORT } };
}

// ---------------------------------------------------------------------------
// Normalization
// ---------------------------------------------------------------------------

function asRecord(input: unknown): Record<string, unknown> | null {
  return input && typeof input === 'object' && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : null;
}

function cleanText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  const text = String(value).trim();
  if (!text) return undefined;
  return text.slice(0, maxLength);
}

function cleanId(value: unknown): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  const text = String(value).trim().slice(0, 80);
  return text || undefined;
}

export function isMathBoardColor(value: unknown): value is MathBoardColor {
  return typeof value === 'string' && (MATHBOARD_COLORS as string[]).includes(value);
}

function cleanColor(value: unknown): MathBoardColor | undefined {
  return isMathBoardColor(value) ? value : undefined;
}

function finiteNumber(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  return Number.isFinite(n) ? n : undefined;
}

function cleanExprValue(value: unknown): string | number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string') {
    const t = value.trim().slice(0, 300);
    return t ? t : undefined;
  }
  return undefined;
}

export function normalizeMathBoardViewport(input: unknown, fallback?: MathBoardViewport): MathBoardViewport {
  const base = fallback ?? DEFAULT_MATHBOARD_VIEWPORT;
  const rec = asRecord(input);
  const xMin = finiteNumber(rec?.xMin);
  const xMax = finiteNumber(rec?.xMax);
  const yMin = finiteNumber(rec?.yMin);
  const yMax = finiteNumber(rec?.yMax);
  const hasRange = xMin !== undefined && xMax !== undefined && yMin !== undefined && yMax !== undefined &&
    xMax - xMin > 1e-6 && yMax - yMin > 1e-6 && Math.abs(xMax) < 1e7 && Math.abs(yMax) < 1e7 &&
    Math.abs(xMin) < 1e7 && Math.abs(yMin) < 1e7;
  return {
    xMin: hasRange ? xMin! : base.xMin,
    xMax: hasRange ? xMax! : base.xMax,
    yMin: hasRange ? yMin! : base.yMin,
    yMax: hasRange ? yMax! : base.yMax,
    showGrid: typeof rec?.showGrid === 'boolean' ? rec.showGrid : base.showGrid,
    showAxes: typeof rec?.showAxes === 'boolean' ? rec.showAxes : base.showAxes,
  };
}

/**
 * Normalize & sanitize any untrusted value into a valid `MathBoardSpec`.
 * Drops objects with an unknown kind or unusable required fields, fixes
 * duplicate ids and keeps the output deterministic/finite.
 */
export function normalizeMathBoard(input: unknown, fallbackTitle?: string | null): MathBoardSpec {
  const rec = asRecord(input) ?? {};
  const fallback = createEmptyMathBoard(fallbackTitle);
  const viewport = normalizeMathBoardViewport(rec.viewport, fallback.viewport);
  const rawObjects = Array.isArray(rec.objects) ? rec.objects : [];
  const usedIds = new Set<string>();
  const usedSliderNames = new Set<string>();
  const objects: MathBoardObject[] = [];

  for (const raw of rawObjects) {
    const o = asRecord(raw);
    if (!o) continue;
    const kind = o.kind;
    if (typeof kind !== 'string' || !(kind in MATHBOARD_KIND_LABELS)) continue;
    let id = cleanId(o.id);
    if (!id || usedIds.has(id)) {
      id = makeMathBoardId(kind as MathBoardObjectKind, usedIds);
    }
    const base: Record<string, unknown> = { id, kind };
    if (typeof o.algebraInput === 'string' && o.algebraInput.trim()) base.algebraInput = o.algebraInput.trim();
    const label = cleanText(o.label, 120);
    if (label) base.label = label;
    const rawOffset = Array.isArray(o.labelOffset) ? o.labelOffset : null;
    const offsetX = rawOffset ? finiteNumber(rawOffset[0]) : undefined;
    const offsetY = rawOffset ? finiteNumber(rawOffset[1]) : undefined;
    if (offsetX !== undefined && offsetY !== undefined) {
      const dx = Math.round(clamp(offsetX, -400, 400) * 10) / 10;
      const dy = Math.round(clamp(offsetY, -400, 400) * 10) / 10;
      if (dx !== 0 || dy !== 0) base.labelOffset = [dx, dy];
    }
    const color = cleanColor(o.color);
    if (color) base.color = color;
    if (o.hidden === true) base.hidden = true;

    let obj: MathBoardObject | null = null;
    switch (kind) {
      case 'unresolved':
        if (typeof base.algebraInput === 'string') obj = { ...base, id, kind, algebraInput: base.algebraInput, settings: algebraSettings(o.settings), error: cleanText(o.error, 500) ?? '暂时无法绘制' };
        break;
      case 'point': {
        const construct = asRecord(o.construct);
        let normalizedConstruct: MathBoardPoint['construct'];
        if (construct && typeof construct.type === 'string') {
          const req = (key: string) => (typeof construct[key] === 'string' && construct[key] ? (construct[key] as string) : null);
          if (construct.type === 'midpoint' && req('a') && req('b')) normalizedConstruct = { type: 'midpoint', a: req('a')!, b: req('b')! };
          else if (construct.type === 'intersection' && req('a') && req('b')) {
            const idx = finiteNumber(construct.index);
            normalizedConstruct = { type: 'intersection', a: req('a')!, b: req('b')!, ...(idx !== undefined ? { index: Math.max(0, Math.round(idx)) } : {}) };
          } else if (construct.type === 'perpendicularFoot' && req('point') && req('line')) normalizedConstruct = { type: 'perpendicularFoot', point: req('point')!, line: req('line')! };
          else if (construct.type === 'circumcenter' && req('a') && req('b') && req('c')) normalizedConstruct = { type: 'circumcenter', a: req('a')!, b: req('b')!, c: req('c')! };
        }
        const x = cleanExprValue(o.x);
        const y = cleanExprValue(o.y);
        if (normalizedConstruct) {
          obj = { ...(base as { id: string; kind: 'point' }), construct: normalizedConstruct };
        } else if (x !== undefined && y !== undefined) {
          obj = { ...(base as { id: string; kind: 'point' }), x, y };
          if (o.fixed === true) obj.fixed = true;
          if (o.helper === true) obj.helper = true;
          if (o.algebraCenter === true && !base.algebraInput) obj.algebraCenter = true;
        }
        break;
      }
      case 'segment':
      case 'ray':
      case 'vector': {
        const from = cleanId(o.from);
        const to = cleanId(o.to);
        if (from && to) {
          obj = {
            ...(base as { id: string; kind: 'segment' }),
            ...(kind !== 'segment' ? { kind: kind as 'ray' | 'vector' } : {}),
            from,
            to,
          } as MathBoardLinearObject;
        }
        break;
      }
      case 'line': {
        const from = cleanId(o.from);
        const to = cleanId(o.to);
        const construct = asRecord(o.construct);
        let normalizedConstruct: MathBoardLinearObject['construct'];
        if (construct && typeof construct.type === 'string') {
          const req = (key: string) => (typeof construct[key] === 'string' && construct[key] ? (construct[key] as string) : null);
          if (construct.type === 'parallel' && req('through') && req('line')) normalizedConstruct = { type: 'parallel', through: req('through')!, line: req('line')! };
          else if (construct.type === 'perpendicular' && req('through') && req('line')) normalizedConstruct = { type: 'perpendicular', through: req('through')!, line: req('line')! };
          else if (construct.type === 'perpendicularBisector' && req('a') && req('b')) normalizedConstruct = { type: 'perpendicularBisector', a: req('a')!, b: req('b')! };
          else if (construct.type === 'angleBisector' && req('from') && req('vertex') && req('to')) normalizedConstruct = { type: 'angleBisector', from: req('from')!, vertex: req('vertex')!, to: req('to')! };
        }
        if (normalizedConstruct) {
          obj = { ...(base as { id: string; kind: 'line' }), construct: normalizedConstruct };
        } else if (from && to) {
          obj = { ...(base as { id: string; kind: 'line' }), from, to };
        }
        if (obj) applyLinearStyle(obj, o);
        break;
      }
      case 'circle': {
        const center = cleanId(o.center);
        const through = cleanId(o.through);
        const radius = cleanExprValue(o.radius);
        if (center && (through || radius !== undefined)) {
          const c: MathBoardCircle = { ...(base as { id: string; kind: 'circle' }), center };
          if (through) c.through = through;
          if (radius !== undefined) c.radius = radius;
          applyStrokeStyle(c, o);
          obj = c;
        }
        break;
      }
      case 'polygon': {
        const vertices = Array.isArray(o.vertices) ? o.vertices.map(cleanId).filter((v): v is string => Boolean(v)) : [];
        if (vertices.length >= 3) {
          const p: MathBoardPolygon = { ...(base as { id: string; kind: 'polygon' }), vertices };
          const sw = finiteNumber(o.strokeWidth);
          if (sw !== undefined) p.strokeWidth = clamp(sw, 0.5, 12);
          const fo = finiteNumber(o.fillOpacity);
          if (fo !== undefined) p.fillOpacity = clamp(fo, 0, 1);
          if (o.showValue === true) p.showValue = true;
          obj = p;
        }
        break;
      }
      case 'function': {
        const expr = cleanText(o.expr, 600);
        if (expr) {
          const f: MathBoardFunction = { ...(base as { id: string; kind: 'function' }), expr };
          const xMin = cleanExprValue(o.xMin);
          const xMax = cleanExprValue(o.xMax);
          if (xMin !== undefined && !/^[-−]\s*(?:∞|inf(?:inity)?)$/i.test(String(xMin))) {
            f.xMin = xMin;
            if (o.xMinOpen === true) f.xMinOpen = true;
          }
          if (xMax !== undefined && !/^\+?\s*(?:∞|inf(?:inity)?)$/i.test(String(xMax))) {
            f.xMax = xMax;
            if (o.xMaxOpen === true) f.xMaxOpen = true;
          }
          applyStrokeStyle(f, o);
          obj = f;
        }
        break;
      }
      case 'slider': {
        const rawName = typeof o.name === 'string' ? o.name.trim() : '';
        let name = /^[A-Za-z_][A-Za-z0-9_]*$/.test(rawName) && !MATHBOARD_RESERVED_IDS.has(rawName) ? rawName : '';
        if (!name) {
          for (const candidate of 'abcdefghijklmnopqrstuvwxyz') {
            if (!usedSliderNames.has(candidate) && !MATHBOARD_RESERVED_IDS.has(candidate)) { name = candidate; break; }
          }
        }
        if (!name) continue;
        let unique = name;
        let n = 2;
        while (usedSliderNames.has(unique)) { unique = `${name}${n}`; n += 1; }
        name = unique;
        let min = finiteNumber(o.min);
        let max = finiteNumber(o.max);
        if (min === undefined) min = 0;
        if (max === undefined) max = 5;
        if (max < min) [min, max] = [max, min];
        if (max - min < 1e-9) max = min + 1;
        let step = finiteNumber(o.step);
        if (step === undefined || step <= 0) step = (max - min) / 50;
        step = Math.min(step, max - min);
        let value = finiteNumber(o.value);
        if (value === undefined) value = min;
        value = clamp(value, min, max);
        const x = finiteNumber(o.x);
        const y = finiteNumber(o.y);
        const s: MathBoardSlider = {
          ...(base as { id: string; kind: 'slider' }),
          name, min, max, step, value,
          ...(x !== undefined ? { x } : {}),
          ...(y !== undefined ? { y } : {}),
        };
        usedSliderNames.add(name);
        obj = s;
        break;
      }
      case 'angle': {
        const from = cleanId(o.from);
        const vertex = cleanId(o.vertex);
        const to = cleanId(o.to);
        if (from && vertex && to) {
          const a: MathBoardAngle = { ...(base as { id: string; kind: 'angle' }), from, vertex, to };
          if (o.showValue === true) a.showValue = true;
          obj = a;
        }
        break;
      }
      case 'measure': {
        const metric = o.metric;
        if (metric !== 'distance' && metric !== 'slope' && metric !== 'area' && metric !== 'angle') break;
        const m: MathBoardMeasure = { ...(base as { id: string; kind: 'measure' }), metric };
        const a = cleanId(o.a), b = cleanId(o.b), vertex = cleanId(o.vertex), polygon = cleanId(o.polygon);
        if (a) m.a = a;
        if (b) m.b = b;
        if (vertex) m.vertex = vertex;
        if (polygon) m.polygon = polygon;
        const needed =
          metric === 'area' ? [polygon] :
          metric === 'angle' ? [a, vertex, b] : [a, b];
        if (needed.every(Boolean)) obj = m;
        break;
      }
      default:
        break;
    }
    if (!obj) continue;
    usedIds.add(obj.id);
    objects.push(obj);
  }

  const title = cleanText(rec.title, 120) ?? (fallbackTitle ? fallbackTitle.trim().slice(0, 120) : undefined) ?? (typeof rec.title === 'string' ? rec.title.trim().slice(0, 120) || undefined : undefined);
  const plane = asRecord(rec.complexPlane);
  const complexPlane = plane ? normalizeMathBoard({ objects: plane.objects, viewport: plane.viewport }) : undefined;
  const mode = rec.mode === 'complex' ? 'complex' : rec.mode === '3d' ? ('3d' as const) : rec.mode === '2d' ? ('2d' as const) : undefined;
  // Keep the 3D scene untouched here: its normalizer lives in the lazy 3D
  // chunk (mathjs), while this pure helper is imported by the main bundle.
  const scene3d = asRecord(rec.scene3d) ? (rec.scene3d as MathBoard3DScene) : undefined;
  return {
    version: 1,
    ...(title ? { title } : {}),
    objects,
    viewport,
    ...(mode ? { mode } : {}),
    ...(complexPlane ? { complexPlane: { viewport: complexPlane.viewport, objects: complexPlane.objects } } : {}),
    ...(scene3d ? { scene3d } : {}),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function applyStrokeStyle(target: { dashed?: boolean; strokeWidth?: number; showValue?: boolean }, o: Record<string, unknown>) {
  const sw = finiteNumber(o.strokeWidth);
  if (sw !== undefined) target.strokeWidth = clamp(sw, 0.5, 12);
  if (o.dashed === true) target.dashed = true;
  if (o.showValue === true) target.showValue = true;
}

function applyLinearStyle(obj: MathBoardLinearObject, o: Record<string, unknown>) {
  applyStrokeStyle(obj, o);
}

// ---------------------------------------------------------------------------
// Dependency analysis
// ---------------------------------------------------------------------------

export interface MathBoardDependencyInfo {
  /** Direct object dependencies (excluding free-slider expression dependencies). */
  dependsOn: Record<string, string[]>;
  /** Objects in dependency-safe construction order. */
  order: MathBoardObject[];
  /** Objects not present in `order` because of missing refs / cycles (still appended at end). */
  cycles: string[][];
  missingRefs: { objectId: string; ref: string }[];
}

export function objectRefs(obj: MathBoardObject): string[] {
  const refs: string[] = [];
  const push = (v: unknown) => { if (typeof v === 'string' && v) refs.push(v); };
  switch (obj.kind) {
    case 'point':
      if (obj.construct) {
        switch (obj.construct.type) {
          case 'midpoint': push(obj.construct.a); push(obj.construct.b); break;
          case 'intersection': push(obj.construct.a); push(obj.construct.b); break;
          case 'perpendicularFoot': push(obj.construct.point); push(obj.construct.line); break;
          case 'circumcenter': push(obj.construct.a); push(obj.construct.b); push(obj.construct.c); break;
        }
      }
      break;
    case 'segment':
    case 'ray':
    case 'vector':
    case 'line':
      if (obj.kind === 'line' && obj.construct) {
        switch (obj.construct.type) {
          case 'parallel':
          case 'perpendicular': push(obj.construct.through); push(obj.construct.line); break;
          case 'perpendicularBisector': push(obj.construct.a); push(obj.construct.b); break;
          case 'angleBisector': push(obj.construct.from); push(obj.construct.vertex); push(obj.construct.to); break;
        }
      } else {
        push(obj.from); push(obj.to);
      }
      break;
    case 'circle':
      push(obj.center); push(obj.through);
      break;
    case 'polygon':
      (obj.vertices ?? []).forEach(push);
      break;
    case 'angle':
      push(obj.from); push(obj.vertex); push(obj.to);
      break;
    case 'measure':
      push(obj.a); push(obj.b); push(obj.vertex); push(obj.polygon);
      break;
    default:
      break;
  }
  return Array.from(new Set(refs.filter((r) => r !== obj.id)));
}

/**
 * Dependency graph + topological order. Expression references to sliders are
 * included as dependencies so slider-driven values are built after the slider.
 */
export function analyzeMathBoardDependencies(spec: MathBoardSpec): MathBoardDependencyInfo {
  const byId = new Map(spec.objects.map((o) => [o.id, o]));
  const sliderNames = new Map<string, string>();
  for (const o of spec.objects) if (o.kind === 'slider') sliderNames.set(o.name, o.id);
  const dependsOn: Record<string, string[]> = {};
  const missingRefs: { objectId: string; ref: string }[] = [];
  for (const obj of spec.objects) {
    const deps = objectRefs(obj);
    for (const ref of deps) {
      if (!byId.has(ref) && !sliderNames.has(ref)) missingRefs.push({ objectId: obj.id, ref });
    }
    for (const source of mathBoardExpressionSources(obj)) {
      for (const ident of mathBoardIdentifiers(source)) {
        const sliderId = sliderNames.get(ident);
        if (sliderId && sliderId !== obj.id) deps.push(sliderId);
      }
    }
    dependsOn[obj.id] = Array.from(new Set(deps)).filter((d) => byId.has(d));
  }

  const state = new Map<string, 0 | 1 | 2>();
  const order: MathBoardObject[] = [];
  const stack: string[] = [];
  const cycles: string[][] = [];
  const visit = (id: string) => {
    const st = state.get(id) ?? 0;
    if (st === 2) return;
    if (st === 1) {
      const idx = stack.indexOf(id);
      if (idx >= 0) cycles.push(stack.slice(idx).concat(id));
      return;
    }
    state.set(id, 1);
    stack.push(id);
    for (const dep of dependsOn[id] ?? []) visit(dep);
    stack.pop();
    state.set(id, 2);
    const obj = byId.get(id);
    if (obj) order.push(obj);
  };
  for (const obj of spec.objects) visit(obj.id);
  return { dependsOn, order, cycles, missingRefs };
}

/**
 * Ids that must be removed together when deleting `targetIds`: the existing
 * targets themselves plus every object that directly or transitively references
 * a removed id (via from/to, center/through, vertices, construct refs or
 * measure/angle refs). Mirrors the Rust `mathboard_remove` cascade so the UI
 * never leaves broken references behind. Slider-expression references are not
 * included (same as Rust: only object-id references cascade).
 */
export function collectMathBoardDeleteIds(spec: MathBoardSpec, targetIds: Iterable<string>): Set<string> {
  const existing = new Set<string>();
  for (const obj of spec?.objects ?? []) {
    if (obj && typeof obj.id === 'string' && obj.id) existing.add(obj.id);
  }
  const algebra = algebraDependencies(spec.objects);
  const removed = new Set<string>();
  for (const id of targetIds) {
    if (existing.has(id)) removed.add(id);
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const obj of spec?.objects ?? []) {
      if (!obj || removed.has(obj.id)) continue;
      if ([...objectRefs(obj), ...(algebra.get(obj.id) ?? [])].some(ref => removed.has(ref))) {
        removed.add(obj.id);
        changed = true;
      }
    }
  }
  // Reclaim only generated geometry that no surviving object references.
  const endpoints = new Set<string>();
  for (const obj of spec.objects) {
    if (removed.has(obj.id) && obj.kind === 'circle') endpoints.add(obj.center);
    if (removed.has(obj.id) && (obj.kind === 'line' || obj.kind === 'vector')) {
      if (obj.from) endpoints.add(obj.from);
      if (obj.to) endpoints.add(obj.to);
    }
  }
  if (endpoints.size) {
    for (const obj of spec.objects) {
      if (!removed.has(obj.id)) for (const id of objectRefs(obj)) endpoints.delete(id);
    }
    for (const obj of spec.objects) {
      if (obj.kind === 'point' && (obj.helper || obj.algebraCenter) && !obj.algebraInput && endpoints.has(obj.id)) removed.add(obj.id);
    }
  }
  return removed;
}

/** A center edit changes the definition of every circle through that center.
 * Retire detached generated centers only if they have no remaining references. */
export function reconcileAlgebraCircles(previous: MathBoardObject[], next: MathBoardObject[]): MathBoardObject[] {
  if (previous === next || !previous.some(o => o.kind === 'circle' && o.algebraInput)) return next;
  const old = new Map(previous.map(o => [o.id, o]));
  const moved = new Set<string>();
  const detached = new Set<string>();
  for (const obj of next) {
    const before = old.get(obj.id);
    if (obj.kind === 'point' && before?.kind === 'point' && (before.x !== obj.x || before.y !== obj.y)) {
      moved.add(obj.id);
    }
    if (obj.kind === 'circle' && before?.kind === 'circle' && obj.center !== before.center) {
      detached.add(before.center);
    }
  }
  if (!detached.size && !moved.size) return next;
  if (detached.size) for (const obj of next) for (const id of objectRefs(obj)) detached.delete(id);
  return next.filter(o => !(o.kind === 'point' && o.algebraCenter && !o.algebraInput && detached.has(o.id))).map(o => {
    if (o.kind !== 'circle' || !o.algebraInput || !moved.has(o.center)) return o;
    const { algebraInput: _input, ...circle } = o;
    return circle;
  });
}

/** Structural + reference validation (no expression compiler). */
export interface MathBoardIssue {
  severity: 'error' | 'warning';
  objectId?: string;
  message: string;
}

export function validateMathBoard(spec: MathBoardSpec): MathBoardIssue[] {
  const issues: MathBoardIssue[] = [];
  const byId = new Map<string, MathBoardObject>();
  for (const obj of spec.objects ?? []) {
    if (!obj.id) { issues.push({ severity: 'error', message: '存在缺少 id 的对象，已忽略' }); continue; }
    if (byId.has(obj.id)) issues.push({ severity: 'error', objectId: obj.id, message: `对象 id 重复：${obj.id}` });
    byId.set(obj.id, obj);
  }
  const deps = analyzeMathBoardDependencies(spec);
  for (const missing of deps.missingRefs) {
    issues.push({ severity: 'error', objectId: missing.objectId, message: `${missing.objectId} 引用了不存在的对象 ${missing.ref}` });
  }
  for (const cycle of deps.cycles) {
    issues.push({ severity: 'warning', objectId: cycle[0], message: `依赖成环：${cycle.join(' → ')}` });
  }
  const expectPoint = (objectId: string, ref: string | undefined, label: string) => {
    const target = ref ? byId.get(ref) : undefined;
    if (!target || target.kind !== 'point') {
      issues.push({ severity: 'error', objectId, message: `${label} 必须引用一个点（当前：${ref ?? '未选择'}）` });
    }
  };
  const isLinear = (o: MathBoardObject) => o.kind === 'line' || o.kind === 'segment' || o.kind === 'ray' || o.kind === 'vector';
  for (const obj of spec.objects ?? []) {
    if (obj.kind === 'point' && obj.construct) {
      const c = obj.construct;
      if (c.type === 'midpoint') { expectPoint(obj.id, c.a, '中点 A'); expectPoint(obj.id, c.b, '中点 B'); }
      else if (c.type === 'circumcenter') { expectPoint(obj.id, c.a, '外心 A'); expectPoint(obj.id, c.b, '外心 B'); expectPoint(obj.id, c.c, '外心 C'); }
      else if (c.type === 'perpendicularFoot') {
        expectPoint(obj.id, c.point, '垂足的点');
        const line = byId.get(c.line);
        if (!line || !isLinear(line)) issues.push({ severity: 'error', objectId: obj.id, message: '垂足必须引用一条直线/线段' });
      } else if (c.type === 'intersection') {
        const a = byId.get(c.a); const b = byId.get(c.b);
        const ok = (o?: MathBoardObject) => Boolean(o && (isLinear(o) || o.kind === 'circle' || o.kind === 'function'));
        if (!ok(a) || !ok(b)) issues.push({ severity: 'error', objectId: obj.id, message: '交点必须引用两条线、圆或函数曲线' });
      }
    } else if (obj.kind === 'line' && obj.construct) {
      const c = obj.construct;
      if (c.type === 'parallel' || c.type === 'perpendicular') {
        expectPoint(obj.id, c.through, '经过的点');
        const line = byId.get(c.line);
        if (!line || !isLinear(line)) issues.push({ severity: 'error', objectId: obj.id, message: '平行/垂线必须引用一条直线/线段' });
      } else if (c.type === 'perpendicularBisector') { expectPoint(obj.id, c.a, '垂直平分线 A'); expectPoint(obj.id, c.b, '垂直平分线 B'); }
      else if (c.type === 'angleBisector') { expectPoint(obj.id, c.from, '角平分线起点'); expectPoint(obj.id, c.vertex, '角平分线顶点'); expectPoint(obj.id, c.to, '角平分线终点'); }
    } else if (isLinear(obj)) {
      const l = obj as MathBoardLinearObject;
      if (!l.construct) { expectPoint(obj.id, l.from, '起点'); expectPoint(obj.id, l.to, '终点'); }
    } else if (obj.kind === 'circle') {
      expectPoint(obj.id, obj.center, '圆心');
      if (obj.through) expectPoint(obj.id, obj.through, '圆上的点');
    } else if (obj.kind === 'polygon') {
      for (const v of obj.vertices) expectPoint(obj.id, v, '多边形顶点');
    } else if (obj.kind === 'angle') {
      expectPoint(obj.id, obj.from, '角起点'); expectPoint(obj.id, obj.vertex, '角顶点'); expectPoint(obj.id, obj.to, '角终点');
    } else if (obj.kind === 'measure') {
      if (obj.metric === 'area') {
        const poly = obj.polygon ? byId.get(obj.polygon) : undefined;
        if (!poly || poly.kind !== 'polygon') issues.push({ severity: 'error', objectId: obj.id, message: '面积度量必须引用一个多边形' });
      } else {
        expectPoint(obj.id, obj.a, '度量对象 A'); expectPoint(obj.id, obj.b, '度量对象 B');
        if (obj.metric === 'angle') expectPoint(obj.id, obj.vertex, '度量角的顶点');
      }
    } else if (obj.kind === 'function' && !obj.expr.trim()) {
      issues.push({ severity: 'error', objectId: obj.id, message: '函数表达式为空' });
    } else if (obj.kind === 'slider') {
      if (!(obj.max > obj.min)) issues.push({ severity: 'error', objectId: obj.id, message: '滑动条最大值必须大于最小值' });
      if (!(obj.step > 0)) issues.push({ severity: 'error', objectId: obj.id, message: '滑动条步长必须大于 0' });
    }
    const sw = (obj as { strokeWidth?: number }).strokeWidth;
    if (sw !== undefined && (!Number.isFinite(sw) || sw <= 0)) {
      issues.push({ severity: 'warning', objectId: obj.id, message: '线宽无效，已使用默认线宽' });
    }
  }
  return issues;
}

// ---------------------------------------------------------------------------
// Labels & AI-readable description
// ---------------------------------------------------------------------------

const POINT_LABEL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * Canonical function name used for comparisons and uniqueness checks:
 * `"f"`, `"f(x)"`, `"f ( x )"` all normalize to `"f"`. Non-matching labels are
 * returned trimmed unchanged (display labels may still be `f(x)`).
 */
export function normalizeFunctionLabel(label: string | null | undefined): string {
  const text = (label ?? '').trim();
  const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*x\s*\)$/.exec(text);
  return match ? match[1] : text;
}

/**
 * Next free auto function label (f..z skipping reserved/builtin names such as
 * `i`, `x`, `y`, then f2, f3, ...). Existing labels like `f(x)` reserve `f`.
 */
export function nextFunctionLabel(objects: ReadonlyArray<{ kind?: string; label?: string | null }>): string {
  const used = new Set<string>();
  for (const obj of objects ?? []) {
    if (!obj || obj.kind !== 'function') continue;
    const raw = (obj.label ?? '').trim();
    if (!raw) continue;
    used.add(raw);
    used.add(normalizeFunctionLabel(raw));
  }
  // f..z = 21 letters, then f2, f3, ...
  for (let i = 0; i < 21; i += 1) {
    const label = String.fromCharCode(102 + i);
    if (MATHBOARD_RESERVED_IDS.has(label)) continue;
    if (!used.has(label)) return label;
  }
  let n = 2;
  while (used.has(`f${n}`)) n += 1;
  return `f${n}`;
}

export function nextPointLabel(spec: MathBoardSpec): string {
  const used = new Set(spec.objects.filter((o) => o.kind === 'point').map((o) => (o.label ?? '').trim()));
  for (const ch of POINT_LABEL_ALPHABET) {
    if (!used.has(ch)) return ch;
  }
  for (const ch of POINT_LABEL_ALPHABET) {
    if (!used.has(ch + '1')) return ch + '1';
  }
  return `P${spec.objects.filter((o) => o.kind === 'point').length + 1}`;
}

export function nextSliderName(spec: MathBoardSpec): string {
  const used = new Set(spec.objects.filter((o) => o.kind === 'slider').map((o) => o.name));
  for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
    if (!used.has(ch) && !MATHBOARD_RESERVED_IDS.has(ch)) return ch;
  }
  let n = 2;
  while (used.has(`a${n}`) || MATHBOARD_RESERVED_IDS.has(`a${n}`)) n += 1;
  return `a${n}`;
}

export function formatDomain(obj: MathBoardFunction): string {
  const left = obj.xMin === undefined ? '(-∞' : (obj.xMinOpen ? '(' : '[') + obj.xMin;
  const right = obj.xMax === undefined ? '+∞)' : String(obj.xMax) + (obj.xMaxOpen ? ')' : ']');
  return left + ', ' + right;
}

/** Short one-line human summary for lists and labels. */
export function summarizeMathBoardObject(obj: MathBoardObject): string {
  const label = obj.label ? `${obj.label}` : '';
  switch (obj.kind) {
    case 'unresolved': return '⚠️ ' + obj.algebraInput + ' · ' + obj.error;
    case 'point':
      if (obj.construct) {
        switch (obj.construct.type) {
          case 'midpoint': return `中点 · (${obj.construct.a}, ${obj.construct.b})`;
          case 'intersection': return `交点 · ${obj.construct.a} ∩ ${obj.construct.b}`;
          case 'perpendicularFoot': return `垂足 · ${obj.construct.point} → ${obj.construct.line}`;
          case 'circumcenter': return `外心 · ${obj.construct.a}${obj.construct.b}${obj.construct.c}`;
        }
      }
      return `${label || '点'} (${obj.x ?? '?'}, ${obj.y ?? '?'})`;
    case 'segment':
    case 'ray':
    case 'vector':
      return `${label || MATHBOARD_KIND_LABELS[obj.kind]} · ${obj.from ?? '?'} → ${obj.to ?? '?'}`;
    case 'line':
      if (obj.construct) {
        switch (obj.construct.type) {
          case 'parallel': return `过 ${obj.construct.through} 平行于 ${obj.construct.line}`;
          case 'perpendicular': return `过 ${obj.construct.through} 垂直于 ${obj.construct.line}`;
          case 'perpendicularBisector': return `中垂线 · ${obj.construct.a}${obj.construct.b}`;
          case 'angleBisector': return `角平分线 · ∠${obj.construct.from}${obj.construct.vertex}${obj.construct.to}`;
        }
      }
      return `${label || '直线'} · ${obj.from ?? '?'} → ${obj.to ?? '?'}`;
    case 'circle':
      return `${label || '圆'} · 圆心 ${obj.center}${obj.through ? `，过 ${obj.through}` : `，r = ${obj.radius ?? '?'}`}`;
    case 'polygon':
      return `${label || '多边形'} · ${obj.vertices.join(' - ')}`;
    case 'function':
      if (obj.expr.includes('=') || /^Curve\(/i.test(obj.expr)) return obj.expr;
      return `${label || 'f(x)'} = ${obj.expr}${obj.xMin !== undefined || obj.xMax !== undefined ? '  ' + formatDomain(obj) : ''}`;
    case 'slider':
      return `${label || obj.name} = ${obj.value}  ∈ [${obj.min}, ${obj.max}]，步长 ${obj.step}`;
    case 'angle':
      return `${label || '角'} · ∠${obj.from}${obj.vertex}${obj.to}`;
    case 'measure': {
      const target = obj.metric === 'area' ? (obj.polygon ?? '?') : obj.metric === 'angle'
        ? `∠${obj.a ?? '?'}${obj.vertex ?? '?'}${obj.b ?? '?'}`
        : `${obj.a ?? '?'}–${obj.b ?? '?'}`;
      const metricLabel: Record<MathBoardMeasure['metric'], string> = { distance: '距离', slope: '斜率', area: '面积', angle: '角度' };
      return `${label || metricLabel[obj.metric]} · ${target}`;
    }
    default:
      return '';
  }
}

/** Compact projection of an object for AI prompts. */
export function describeMathBoardObject(obj: MathBoardObject): Record<string, unknown> {
  const out: Record<string, unknown> = { id: obj.id, kind: obj.kind };
  if (obj.label) out.label = obj.label;
  if (obj.labelOffset && (obj.labelOffset[0] !== 0 || obj.labelOffset[1] !== 0)) {
    out.labelOffset = obj.labelOffset;
  }
  if (obj.color) out.color = obj.color;
  if (obj.hidden) out.hidden = true;
  switch (obj.kind) {
    case 'point':
      if (obj.construct) out.construct = obj.construct;
      else { out.x = obj.x; out.y = obj.y; }
      break;
    case 'segment':
    case 'ray':
    case 'vector':
      out.from = obj.from; out.to = obj.to;
      break;
    case 'line':
      if (obj.construct) out.construct = obj.construct;
      else { out.from = obj.from; out.to = obj.to; }
      break;
    case 'circle':
      out.center = obj.center;
      if (obj.through) out.through = obj.through;
      if (obj.radius !== undefined) out.radius = obj.radius;
      break;
    case 'polygon':
      out.vertices = obj.vertices;
      break;
    case 'function':
      out.expr = obj.expr;
      if (obj.xMin !== undefined) out.xMin = obj.xMin;
      if (obj.xMax !== undefined) out.xMax = obj.xMax;
      if (obj.xMinOpen) out.xMinOpen = true;
      if (obj.xMaxOpen) out.xMaxOpen = true;
      break;
    case 'slider':
      out.name = obj.name; out.min = obj.min; out.max = obj.max; out.step = obj.step; out.value = obj.value;
      break;
    case 'angle':
      out.from = obj.from; out.vertex = obj.vertex; out.to = obj.to;
      break;
    case 'measure':
      out.metric = obj.metric;
      for (const key of ['a', 'b', 'vertex', 'polygon'] as const) if (obj[key] !== undefined) out[key] = obj[key];
      break;
    default:
      break;
  }
  if (obj.kind !== 'measure' && obj.kind !== 'slider') {
    if ('showValue' in obj && obj.showValue) out.showValue = true;
    if ('dashed' in obj && obj.dashed) out.dashed = true;
    if ('strokeWidth' in obj && obj.strokeWidth !== undefined) out.strokeWidth = obj.strokeWidth;
  }
  return out;
}

/** Multi-line markdown-ish text summary for prompts / UI previews. */
export function summarizeMathBoard(spec: MathBoardSpec): string {
  const lines = [`数学画板《${spec.title?.trim() || '未命名'}》：${spec.objects.length} 个对象`];
  for (const obj of spec.objects) {
    lines.push(`- [${obj.id}] ${MATHBOARD_KIND_LABELS[obj.kind]}：${summarizeMathBoardObject(obj)}${obj.hidden ? '（隐藏）' : ''}`);
  }
  const deps = analyzeMathBoardDependencies(spec);
  if (deps.missingRefs.length > 0) {
    lines.push(`引用缺失：${deps.missingRefs.map((m) => `${m.objectId}→${m.ref}`).join('、')}`);
  }
  if (deps.cycles.length > 0) {
    lines.push(`循环依赖：${deps.cycles.map((c) => c.join('→')).join('；')}`);
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// ```mathboard fence
// ---------------------------------------------------------------------------

export const MATHBOARD_FENCE_LANG = 'mathboard';

/** Serialize a spec as the exact ```mathboard fenced block used in Markdown / canvas / slides. */
export function serializeMathBoardFence(spec: MathBoardSpec): string {
  const payload = normalizeMathBoard(spec);
  return '```' + MATHBOARD_FENCE_LANG + '\n' + JSON.stringify(payload, null, 2) + '\n```';
}

/** Project one plane into the shared renderer. The document always owns both planes. */
export function activePlanarBoard(board: MathBoardSpec): MathBoardSpec {
  if (board.mode !== 'complex') return board;
  const { objects, viewport } = board.complexPlane ?? createEmptyMathBoard();
  return { ...board, objects, viewport };
}
export function mergePlanarBoard(board: MathBoardSpec, plane: MathBoardSpec): MathBoardSpec {
  if (plane.mode !== 'complex') return plane;
  return { ...board, mode: 'complex', complexPlane: { objects: plane.objects, viewport: plane.viewport } };
}
