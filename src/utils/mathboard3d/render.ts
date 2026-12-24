/**
 * Pure scene -> 2D SVG primitive renderer for the 3D math board.
 *
 * Right-handed world (x right, y depth, z up) projected with a perspective
 * camera orbiting the origin. Faces are depth-sorted (painter's algorithm) and
 * translucent, points/labels are drawn on top. The same primitives feed the
 * React SVG view and the standalone SVG/PNG exporter, so exports match the
 * on-screen board (minus selection highlights).
 */
import type { MathBoard3DScene, MathBoard3DView } from '@/types/mathboard3d';
import {
  compileMathBoard3DExpression,
  evaluateMathBoard3DExpression,
  sanitizeSurfaceExpression,
  surfaceResidual,
} from './expr';
import {
  MATHBOARD3D_MAX_ZOOM,
  MATHBOARD3D_MIN_ZOOM,
  MATHBOARD3D_PITCH_LIMIT,
  defaultMathBoard3DColor,
  mathBoard3DSliderScope,
  type MathBoard3DObjectKind,
} from './scene';
import { sampleImplicitSurface } from './implicitSurface';
import type { MathBoard3DTheme } from './theme';
import type { MathBoard3DObject, MathBoard3DSurface } from '@/types/mathboard3d';

// ---------------------------------------------------------------------------
// Primitive types
// ---------------------------------------------------------------------------

export type MathBoard3DPoint2 = [number, number];

export interface MathBoard3DPolygonPrimitive {
  type: 'polygon';
  points: MathBoard3DPoint2[];
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  strokeOpacity?: number;
  strokeWidth?: number;
  dash?: string;
  depth: number;
  layer: number;
  objectId?: string;
}

export interface MathBoard3DPolylinePrimitive {
  type: 'polyline';
  points: MathBoard3DPoint2[];
  stroke: string;
  strokeOpacity?: number;
  strokeWidth: number;
  dash?: string;
  depth: number;
  layer: number;
  objectId?: string;
}

export interface MathBoard3DCirclePrimitive {
  type: 'circle';
  cx: number;
  cy: number;
  r: number;
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  strokeOpacity?: number;
  strokeWidth?: number;
  depth: number;
  layer: number;
  objectId?: string;
}

export interface MathBoard3DTextPrimitive {
  type: 'text';
  x: number;
  y: number;
  text: string;
  fill: string;
  fontSize: number;
  fontWeight?: number;
  italic?: boolean;
  anchor?: 'start' | 'middle' | 'end';
  halo?: string;
  haloWidth?: number;
  opacity?: number;
  depth: number;
  layer: number;
  objectId?: string;
  /** Present only on draggable object-name labels. */
  labelObjectId?: string;
}

export type MathBoard3DPrimitive =
  | MathBoard3DPolygonPrimitive
  | MathBoard3DPolylinePrimitive
  | MathBoard3DCirclePrimitive
  | MathBoard3DTextPrimitive;

export interface MathBoard3DIssue {
  objectId?: string;
  message: string;
}

export interface MathBoard3DRenderOptions {
  width: number;
  height: number;
  theme: MathBoard3DTheme;
  selectedId?: string | null;
  /** Render selection highlight; exports pass false. Defaults to true. */
  showSelection?: boolean;
  /**
   * Faster, lower-tessellation render used while orbiting/zooming so pointer
   * gestures stay responsive on dense scenes. Exports never use draft mode.
   */
  draft?: boolean;
  /**
   * Geometry resolved by the caller for this exact objects array. The canvas
   * reuses this while only the camera/view changes, avoiding expression and
   * surface-grid evaluation on every orbit/zoom animation frame. Omit it to
   * resolve from the scene as usual (exports and standalone callers).
   */
  resolved?: MathBoard3DResolvedScene;
}

export interface MathBoard3DRenderResult {
  width: number;
  height: number;
  primitives: MathBoard3DPrimitive[];
  /**
   * Stable React keys aligned with `primitives`, assigned in pre-sort painter
   * emission order. Depth sorting only reorders these identities instead of
   * making React reuse a sorted slot's old node for a different primitives kind.
   */
  keys: string[];
  issues: MathBoard3DIssue[];
  extent: number;
}

/** Frame-invariant projection inputs cached only for a live, memoized resolved scene. */
const resolvedPlanCache = new WeakMap<MathBoard3DResolvedScene, {
  visible: MathBoard3DResolvedScene['items'];
  issues: MathBoard3DIssue[];
  extent: number;
}>();

// ---------------------------------------------------------------------------
// Small vector helpers
// ---------------------------------------------------------------------------

interface Vec3 { x: number; y: number; z: number }

const v3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const add3 = (a: Vec3, b: Vec3): Vec3 => v3(a.x + b.x, a.y + b.y, a.z + b.z);
const sub3 = (a: Vec3, b: Vec3): Vec3 => v3(a.x - b.x, a.y - b.y, a.z - b.z);
const scale3 = (a: Vec3, s: number): Vec3 => v3(a.x * s, a.y * s, a.z * s);
const dot3 = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross3 = (a: Vec3, b: Vec3): Vec3 => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const len3 = (a: Vec3): number => Math.sqrt(dot3(a, a));
function normalize3(a: Vec3): Vec3 {
  const l = len3(a);
  return l > 1e-12 ? scale3(a, 1 / l) : v3(0, 0, 1);
}
function avg3(points: Vec3[]): Vec3 {
  if (points.length === 0) return v3(0, 0, 0);
  let x = 0; let y = 0; let z = 0;
  for (const p of points) { x += p.x; y += p.y; z += p.z; }
  return v3(x / points.length, y / points.length, z / points.length);
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const clamp01 = (v: number): number => clamp(Number.isFinite(v) ? v : 0, 0, 1);

const LIGHT_DIR = normalize3(v3(-0.35, -0.55, 0.76));
function faceShade(normal: Vec3): number {
  const d = dot3(normalize3(normal), LIGHT_DIR);
  return 0.64 + 0.36 * Math.max(0, d);
}

// ---------------------------------------------------------------------------
// Resolved geometry
// ---------------------------------------------------------------------------

type Geo =
  | { kind: 'point'; pos: Vec3 }
  | { kind: 'segment'; a: Vec3; b: Vec3 }
  | { kind: 'vector'; to: Vec3 }
  | { kind: 'polygon'; vertices: Vec3[] }
  | { kind: 'box'; center: Vec3; width: number; depth: number; height: number; corners: Vec3[] }
  | { kind: 'sphere'; center: Vec3; radius: number }
  | { kind: 'cylinder'; base: Vec3; radius: number; height: number }
  | { kind: 'cone'; base: Vec3; radius: number; height: number }
  | { kind: 'implicit'; faces: Vec3[][] }
  | { kind: 'surface'; xs: number[]; ys: number[]; values: (number | null)[][]; resolution: number };

interface ResolvedItem { obj: MathBoard3DObject; geo: Geo }
interface ResolveResult {
  items: ResolvedItem[];
  pointMap: Map<string, Vec3>;
  issues: MathBoard3DIssue[];
}

function boxCorners(center: Vec3, width: number, depth: number, height: number): Vec3[] {
  const hw = width / 2; const hd = depth / 2; const hh = height / 2;
  return [
    v3(center.x - hw, center.y - hd, center.z - hh),
    v3(center.x + hw, center.y - hd, center.z - hh),
    v3(center.x + hw, center.y + hd, center.z - hh),
    v3(center.x - hw, center.y + hd, center.z - hh),
    v3(center.x - hw, center.y - hd, center.z + hh),
    v3(center.x + hw, center.y - hd, center.z + hh),
    v3(center.x + hw, center.y + hd, center.z + hh),
    v3(center.x - hw, center.y + hd, center.z + hh),
  ];
}

const BOX_FACES: number[][] = [
  [0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [3, 0, 4, 7], [1, 2, 6, 5],
];

function evalScalar(
  value: string | number | undefined | null,
  scope: Record<string, number> = {},
): number | null {
  return evaluateMathBoard3DExpression(value, scope);
}

function resolveScene(scene: MathBoard3DScene, draft = false): ResolveResult {
  const issues: MathBoard3DIssue[] = [];
  const pointMap = new Map<string, Vec3>();
  const geos = new Map<string, Geo>();
  const sliderScope = mathBoard3DSliderScope(scene.objects);

  // Pass 1: all point objects (references may appear before their point).
  for (const obj of scene.objects) {
    if (obj.kind !== 'point3d') continue;
    const x = evalScalar(obj.x, sliderScope); const y = evalScalar(obj.y, sliderScope); const z = evalScalar(obj.z, sliderScope);
    if (x === null || y === null || z === null) {
      issues.push({ objectId: obj.id, message: '坐标表达式无效，无法确定点的位置' });
      continue;
    }
    const pos = v3(x, y, z);
    pointMap.set(obj.id, pos);
    geos.set(obj.id, { kind: 'point', pos });
  }

  // Pass 2: everything else.
  for (const obj of scene.objects) {
    if (obj.kind === 'point3d') continue;
    switch (obj.kind) {
      case 'segment3d': {
        const a = pointMap.get(obj.from); const b = pointMap.get(obj.to);
        if (!a || !b) { issues.push({ objectId: obj.id, message: '引用的端点不存在或不是有效的点' }); break; }
        geos.set(obj.id, { kind: 'segment', a, b });
        break;
      }
      case 'vector3d': {
        const x = evalScalar(obj.x, sliderScope); const y = evalScalar(obj.y, sliderScope); const z = evalScalar(obj.z, sliderScope);
        if (x === null || y === null || z === null) {
          issues.push({ objectId: obj.id, message: '向量分量表达式无效' });
          break;
        }
        geos.set(obj.id, { kind: 'vector', to: v3(x, y, z) });
        break;
      }
      case 'slider3d':
        break;
      case 'polygon3d': {
        const missing = obj.vertices.find((id) => !pointMap.has(id));
        if (missing !== undefined || obj.vertices.length < 3) {
          issues.push({ objectId: obj.id, message: missing !== undefined ? `顶点 ${missing} 不存在或不是有效的点` : '多边形至少需要 3 个有效顶点' });
          break;
        }
        geos.set(obj.id, { kind: 'polygon', vertices: obj.vertices.map((id) => pointMap.get(id) as Vec3) });
        break;
      }
      case 'box3d': {
        const x = evalScalar(obj.x, sliderScope); const y = evalScalar(obj.y, sliderScope); const z = evalScalar(obj.z, sliderScope);
        const w = evalScalar(obj.width, sliderScope); const d = evalScalar(obj.depth, sliderScope); const h = evalScalar(obj.height, sliderScope);
        if (x === null || y === null || z === null) { issues.push({ objectId: obj.id, message: '中心坐标表达式无效' }); break; }
        if (w === null || d === null || h === null || w <= 0 || d <= 0 || h <= 0) {
          issues.push({ objectId: obj.id, message: '长、宽、高必须是大于 0 的数值' });
          break;
        }
        const center = v3(x, y, z);
        geos.set(obj.id, { kind: 'box', center, width: w, depth: d, height: h, corners: boxCorners(center, w, d, h) });
        break;
      }
      case 'sphere3d': {
        const center = pointMap.get(obj.center);
        const r = evalScalar(obj.radius, sliderScope);
        if (!center) { issues.push({ objectId: obj.id, message: '球心引用的点不存在或无效' }); break; }
        if (r === null || r <= 0) { issues.push({ objectId: obj.id, message: '半径必须是大于 0 的数值' }); break; }
        geos.set(obj.id, { kind: 'sphere', center, radius: r });
        break;
      }
      case 'cylinder3d':
      case 'cone3d': {
        const base = pointMap.get(obj.center);
        const r = evalScalar(obj.radius, sliderScope); const h = evalScalar(obj.height, sliderScope);
        if (!base) { issues.push({ objectId: obj.id, message: '底面圆心引用的点不存在或无效' }); break; }
        if (r === null || h === null || r <= 0 || h <= 0) { issues.push({ objectId: obj.id, message: '半径和高必须是大于 0 的数值' }); break; }
        geos.set(obj.id, obj.kind === 'cylinder3d'
          ? { kind: 'cylinder', base, radius: r, height: h }
          : { kind: 'cone', base, radius: r, height: h });
        break;
      }
      case 'surface3d': {
        const xMin = evalScalar(obj.xMin, sliderScope); const xMax = evalScalar(obj.xMax, sliderScope);
        const yMin = evalScalar(obj.yMin, sliderScope); const yMax = evalScalar(obj.yMax, sliderScope);
        if (xMin === null || xMax === null || yMin === null || yMax === null) {
          issues.push({ objectId: obj.id, message: 'x / y 范围表达式无效' });
          break;
        }
        if (!(xMin < xMax) || !(yMin < yMax)) {
          issues.push({ objectId: obj.id, message: 'x / y 范围无效：最小值必须小于最大值' });
          break;
        }
        const rawExpr = sanitizeSurfaceExpression(obj.expr);
        const fn = compileMathBoard3DExpression(surfaceResidual(rawExpr));
        if (!fn) { issues.push({ objectId: obj.id, message: '曲面表达式无法解析，请检查括号与运算符' }); break; }
        const resolution = clamp(Math.round(obj.resolution ?? 20), 6, draft ? 12 : 48);
        if (rawExpr.includes('=')) {
          const zMin = evalScalar(obj.zMin ?? -4, sliderScope);
          const zMax = evalScalar(obj.zMax ?? 4, sliderScope);
          if (zMin === null || zMax === null || zMin >= zMax) {
            issues.push({ objectId: obj.id, message: 'z 范围无效，最小值必须小于最大值' });
            break;
          }
          const faces = sampleImplicitSurface(fn, sliderScope,
            v3(xMin, yMin, zMin), v3(xMax, yMax, zMax), resolution);
          if (!faces.length) {
            issues.push({ objectId: obj.id, message: '未检测到曲面穿过网格，请调整范围、精度或参数' });
          } else geos.set(obj.id, { kind: 'implicit', faces });
          break;
        }
        const xs = Array.from({ length: resolution + 1 }, (_, i) => xMin + ((xMax - xMin) * i) / resolution);
        const ys = Array.from({ length: resolution + 1 }, (_, j) => yMin + ((yMax - yMin) * j) / resolution);
        const values: (number | null)[][] = [];
        let validCount = 0;
        for (let j = 0; j <= resolution; j += 1) {
          const row: (number | null)[] = [];
          for (let i = 0; i <= resolution; i += 1) {
            const z = fn({ ...sliderScope, x: xs[i], y: ys[j] });
            const ok = z !== null && Number.isFinite(z) && Math.abs(z) <= 500;
            if (ok) validCount += 1;
            row.push(ok ? z : null);
          }
          values.push(row);
        }
        if (validCount === 0) { issues.push({ objectId: obj.id, message: '曲面在给定范围内没有有效取值' }); break; }
        geos.set(obj.id, { kind: 'surface', xs, ys, values, resolution });
        break;
      }
      default:
        break;
    }
  }

  const items: ResolvedItem[] = [];
  for (const obj of scene.objects) {
    const geo = geos.get(obj.id);
    if (geo) items.push({ obj, geo });
  }
  return { items, pointMap, issues };
}

/** Validate a scene without rendering; returns per-object issue messages. */
export function validateMathBoard3DScene(scene: MathBoard3DScene): MathBoard3DIssue[] {
  return resolveScene(scene).issues;
}

/** Opaque resolved geometry for a fixed objects array (draft affects tessellation). */
export interface MathBoard3DResolvedScene {
  items: ResolvedItem[];
  issues: MathBoard3DIssue[];
}

/** Resolve expressions/geometry without projecting or building SVG primitives. */
export function resolveMathBoard3DScene(scene: MathBoard3DScene, draft = false): MathBoard3DResolvedScene {
  return resolveScene(scene, draft);
}

function geoMaxAbs(geo: Geo, acc: { m: number }): void {
  const take = (n: number) => { if (Number.isFinite(n)) acc.m = Math.max(acc.m, Math.abs(n)); };
  switch (geo.kind) {
    case 'point':
      take(geo.pos.x); take(geo.pos.y); take(geo.pos.z);
      break;
    case 'segment':
      geoMaxAbs({ kind: 'point', pos: geo.a }, acc); geoMaxAbs({ kind: 'point', pos: geo.b }, acc);
      break;
    case 'vector':
      take(geo.to.x); take(geo.to.y); take(geo.to.z);
      break;
    case 'polygon':
      for (const p of geo.vertices) { take(p.x); take(p.y); take(p.z); }
      break;
    case 'box':
      for (const p of geo.corners) { take(p.x); take(p.y); take(p.z); }
      break;
    case 'sphere':
      take(geo.center.x + geo.radius); take(geo.center.y + geo.radius); take(geo.center.z + geo.radius);
      take(geo.center.x - geo.radius); take(geo.center.y - geo.radius); take(geo.center.z - geo.radius);
      break;
    case 'cylinder':
    case 'cone':
      take(geo.base.x + geo.radius); take(geo.base.y + geo.radius); take(geo.base.z);
      take(geo.base.x - geo.radius); take(geo.base.y - geo.radius); take(geo.base.z + geo.height);
      break;
    case 'implicit':
      for (const face of geo.faces) for (const p of face) { take(p.x); take(p.y); take(p.z); }
      break;
    case 'surface':
      take(geo.xs[0]); take(geo.xs[geo.xs.length - 1]);
      take(geo.ys[0]); take(geo.ys[geo.ys.length - 1]);
      for (const row of geo.values) for (const z of row) if (z !== null) take(z);
      break;
    default:
      break;
  }
}

// ---------------------------------------------------------------------------
// Perspective projector
// ---------------------------------------------------------------------------

interface Projected { x: number; y: number; depth: number }
interface Projector { project: (p: Vec3) => Projected }

function createProjector(view: MathBoard3DView, width: number, height: number, extent: number): Projector {
  const yaw = Number.isFinite(view.yaw) ? view.yaw : 0;
  const pitch = clamp(Number.isFinite(view.pitch) ? view.pitch : 0.5, -MATHBOARD3D_PITCH_LIMIT, MATHBOARD3D_PITCH_LIMIT);
  const zoom = clamp(Number.isFinite(view.zoom) ? view.zoom : 1, MATHBOARD3D_MIN_ZOOM, MATHBOARD3D_MAX_ZOOM);
  const cp = Math.cos(pitch); const sp = Math.sin(pitch);
  const cy = Math.cos(yaw); const sy = Math.sin(yaw);
  // Direction from the target (origin) towards the camera.
  const dir = v3(cp * cy, cp * sy, sp);
  const right = v3(-sy, cy, 0);
  const up = v3(-cy * sp, -sy * sp, cp);
  const eyeDist = extent * 4.6;
  const k = (Math.min(width, height) * 0.3 * zoom) / Math.max(extent, 0.001);
  const cx = width / 2;
  const centerY = height / 2;
  return {
    project(p: Vec3): Projected {
      const depth = Math.max(eyeDist - dot3(p, dir), eyeDist * 0.06);
      const factor = eyeDist / depth;
      return {
        x: cx + k * dot3(p, right) * factor,
        y: centerY - k * dot3(p, up) * factor,
        depth,
      };
    },
  };
}

export function mathBoard3DAxisStep(extent: number): number {
  const raw = Math.max(extent / 4, 0.25);
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  const n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
  return n * pow;
}

// ---------------------------------------------------------------------------
// Primitive builder helpers
// ---------------------------------------------------------------------------

type PolygonArgs = Omit<MathBoard3DPolygonPrimitive, 'type'>;

interface BuildCtx {
  view: MathBoard3DView;
  theme: MathBoard3DTheme;
  projector: Projector;
  selectedId: string | null;
  primitives: MathBoard3DPrimitive[];
  draft: boolean;
}

function pushPolyline(
  ctx: BuildCtx,
  pts3d: Vec3[],
  opts: {
    stroke: string; strokeOpacity: number; strokeWidth: number; dash?: string;
    layer: number; objectId?: string; closed?: boolean;
  },
): void {
  if (pts3d.length < 2) return;
  const projected = pts3d.map((p) => ctx.projector.project(p));
  if (opts.closed) projected.push(projected[0]);
  const depth = projected.reduce((s, p) => s + p.depth, 0) / projected.length;
  ctx.primitives.push({
    type: 'polyline',
    points: projected.map((p) => [p.x, p.y] as MathBoard3DPoint2),
    stroke: opts.stroke,
    strokeOpacity: opts.strokeOpacity,
    strokeWidth: opts.strokeWidth,
    dash: opts.dash,
    depth,
    layer: opts.layer,
    objectId: opts.objectId,
  });
}

function addPolygon(ctx: BuildCtx, args: PolygonArgs): void {
  ctx.primitives.push({ type: 'polygon', ...args });
}

function addText(ctx: BuildCtx, args: Omit<MathBoard3DTextPrimitive, 'type'>): void {
  ctx.primitives.push({ type: 'text', ...args });
}

function polygonNormal(points: Vec3[]): Vec3 {
  for (let i = 1; i < points.length - 1; i += 1) {
    const n = cross3(sub3(points[i], points[0]), sub3(points[i + 1], points[0]));
    if (len3(n) > 1e-10) return normalize3(n);
  }
  return v3(0, 0, 1);
}

function outwardNormal(points: Vec3[], center: Vec3): Vec3 {
  const n = polygonNormal(points);
  return dot3(n, sub3(avg3(points), center)) < 0 ? scale3(n, -1) : n;
}

interface FaceStyle {
  objectId: string;
  color: string;
  baseOpacity: number;
  selected: boolean;
  strokeWidth: number;
  strokeOpacity: number;
  dash?: string;
}

/** Add one translucent depth-sorted face with directional (light) shading. */
function addShadedFace(ctx: BuildCtx, points: Vec3[], normal: Vec3, style: FaceStyle): void {
  if (points.length < 3) return;
  const projected = points.map((p) => ctx.projector.project(p));
  const depth = projected.reduce((sum, p) => sum + p.depth, 0) / projected.length;
  const shade = faceShade(normal);
  addPolygon(ctx, {
    layer: 10,
    depth,
    objectId: style.objectId,
    points: projected.map((p) => [p.x, p.y] as MathBoard3DPoint2),
    fill: style.color,
    fillOpacity: clamp01(style.baseOpacity * shade + (style.selected ? 0.08 : 0)),
    stroke: style.color,
    strokeOpacity: clamp01(style.strokeOpacity + (style.selected ? 0.12 : 0)),
    strokeWidth: style.strokeWidth + (style.selected ? 0.45 : 0),
    dash: style.dash,
  });
}

const DEFAULT_FILL: Record<MathBoard3DObjectKind, number> = {
  unresolved: 0,
  point3d: 1, segment3d: 0, vector3d: 0, slider3d: 0, polygon3d: 0.18, box3d: 0.2, sphere3d: 0.26,
  cylinder3d: 0.2, cone3d: 0.22, surface3d: 0.28,
};
const DEFAULT_STROKE_WIDTH: Record<MathBoard3DObjectKind, number> = {
  unresolved: 0,
  point3d: 1.5, segment3d: 2.6, vector3d: 2.8, slider3d: 1, polygon3d: 1.6, box3d: 1.15, sphere3d: 0.42,
  cylinder3d: 0.42, cone3d: 0.42, surface3d: 0.55,
};

function strokeWidthFor(obj: MathBoard3DObject, kind: MathBoard3DObjectKind, selected: boolean): number {
  const base = obj.strokeWidth ?? DEFAULT_STROKE_WIDTH[kind];
  return clamp(base + (selected ? 0.6 : 0), 0.3, 12);
}
function fillOpacityFor(obj: MathBoard3DObject, kind: MathBoard3DObjectKind, selected: boolean): number {
  const base = obj.fillOpacity ?? DEFAULT_FILL[kind];
  const bump = kind === 'sphere3d' || kind === 'cylinder3d' || kind === 'cone3d' || kind === 'surface3d'
    ? (selected ? 0.07 : 0.08) : (selected ? 0.12 : 0);
  return clamp01(base + bump);
}
function colorFor(obj: MathBoard3DObject, theme: MathBoard3DTheme): string {
  const key = obj.color ?? defaultMathBoard3DColor(obj.kind);
  return theme.semantic[key] ?? theme.semantic.primary;
}

function dashFor(obj: { dashed?: boolean }): string | undefined {
  return obj.dashed ? '6 5' : undefined;
}

// ---------------------------------------------------------------------------
// Grid + axes
// ---------------------------------------------------------------------------

function addGrid(ctx: BuildCtx, extent: number): void {
  const step = mathBoard3DAxisStep(extent);
  const count = Math.floor(extent / step + 1e-9);
  for (let k = -count; k <= count; k += 1) {
    if (k === 0) continue;
    const t = k * step;
    pushPolyline(ctx, [v3(-extent, t, 0), v3(extent, t, 0)], {
      stroke: ctx.theme.grid, strokeOpacity: 1, strokeWidth: 1, layer: 0,
    });
    pushPolyline(ctx, [v3(t, -extent, 0), v3(t, extent, 0)], {
      stroke: ctx.theme.grid, strokeOpacity: 1, strokeWidth: 1, layer: 0,
    });
  }
}

function addAxes(ctx: BuildCtx, extent: number): void {
  const { theme, view, projector } = ctx;
  const step = mathBoard3DAxisStep(extent);
  const count = Math.floor(extent / step + 1e-9);
  const axes: { key: 'x' | 'y' | 'z'; dir: Vec3 }[] = [
    { key: 'x', dir: v3(1, 0, 0) },
    { key: 'y', dir: v3(0, 1, 0) },
    { key: 'z', dir: v3(0, 0, 1) },
  ];
  for (const axis of axes) {
    const start = projector.project(scale3(axis.dir, -extent));
    const end = projector.project(scale3(axis.dir, extent));
    pushPolyline(ctx, [scale3(axis.dir, -extent), scale3(axis.dir, extent)], {
      stroke: theme.axis, strokeOpacity: 1, strokeWidth: 1.35, layer: 5,
    });

    const dx = end.x - start.x; const dy = end.y - start.y;
    const dl = Math.hypot(dx, dy) || 1;
    const ux = dx / dl; const uy = dy / dl;
    // 2D normal chosen to point "downwards" (so tick labels sit below tilted axes).
    let nx = -uy; let ny = ux;
    if (ny < -1e-6) { nx = -nx; ny = -ny; }
    if (Math.abs(ny) < 1e-6 && nx < 0) { nx = -nx; ny = -ny; }

    // Arrow head at the positive end.
    const tip = { x: end.x + ux * 11, y: end.y + uy * 11 };
    const base = { x: end.x + ux * 1, y: end.y + uy * 1 };
    addPolygon(ctx, {
      layer: 5, depth: end.depth, objectId: undefined,
      points: [[tip.x, tip.y], [base.x - uy * 4.2, base.y + ux * 4.2], [base.x + uy * 4.2, base.y - ux * 4.2]],
      fill: theme.axis, fillOpacity: 1,
    });

    if (view.showLabels) {
      addText(ctx, {
        x: tip.x + ux * 12, y: tip.y + uy * 12, text: axis.key.toUpperCase(),
        fill: theme.text, fontSize: 12, fontWeight: 700, italic: true, anchor: 'middle',
        halo: theme.background, haloWidth: 3, depth: end.depth, layer: 30,
      });
    }

    for (let k = -count; k <= count; k += 1) {
      if (k === 0) continue;
      const value = k * step;
      if (Math.abs(value) > extent + 1e-9) continue;
      const p = projector.project(scale3(axis.dir, value));
      // `p` is already a screen-space projection. Tick strokes are a 2D
      // perpendicular decoration at that projected point: emit their screen
      // coordinates directly. Wrapping them in v3(...) and calling
      // pushPolyline re-projected them a second time, throwing every tick
      // mark far outside the viewport.
      ctx.primitives.push({
        type: 'polyline',
        points: [
          [p.x + nx * 3.2, p.y + ny * 3.2],
          [p.x - nx * 3.2, p.y - ny * 3.2],
        ],
        stroke: theme.axis,
        strokeOpacity: 0.9,
        strokeWidth: 1.1,
        depth: p.depth,
        layer: 5,
      });
      if (view.showLabels) {
        const rounded = Math.round(value * 1000) / 1000;
        addText(ctx, {
          x: p.x + nx * 12, y: p.y + ny * 12, text: String(rounded),
          fill: theme.muted, fontSize: 10, anchor: 'middle',
          halo: theme.background, haloWidth: 3, depth: p.depth, layer: 30, opacity: 0.92,
        });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Object drawing
// ---------------------------------------------------------------------------

const LAYER_OBJECT = 10;
const LAYER_DOT = 20;
const LAYER_LABEL = 30;

function addObjectLabel(ctx: BuildCtx, obj: MathBoard3DObject, anchor: Vec3, offsetX = 0, offsetY = -10): void {
  if (!ctx.view.showLabels) return;
  const label = obj.label?.trim();
  if (!label) return;
  const selected = ctx.selectedId === obj.id;
  const p = ctx.projector.project(anchor);
  const [labelDx, labelDy] = obj.labelOffset ?? [0, 0];
  addText(ctx, {
    x: p.x + offsetX + labelDx, y: p.y + offsetY + labelDy, text: label, fill: ctx.theme.text,
    fontSize: 12, fontWeight: selected ? 700 : 600, anchor: 'middle',
    halo: ctx.theme.background, haloWidth: 3, depth: p.depth, layer: LAYER_LABEL, objectId: obj.id,
    labelObjectId: obj.id,
  });
}

function drawSegment(ctx: BuildCtx, obj: MathBoard3DObject, a: Vec3, b: Vec3): void {
  const selected = ctx.selectedId === obj.id;
  const color = colorFor(obj, ctx.theme);
  const pts = [a, b].map((p) => ctx.projector.project(p));
  const depth = (pts[0].depth + pts[1].depth) / 2;
  ctx.primitives.push({
    type: 'polyline',
    points: pts.map((p) => [p.x, p.y] as MathBoard3DPoint2),
    stroke: color, strokeOpacity: 0.96, strokeWidth: strokeWidthFor(obj, 'segment3d', selected),
    dash: obj.dashed ? '7 5' : undefined, depth, layer: LAYER_OBJECT, objectId: obj.id,
  });
  addObjectLabel(ctx, obj, scale3(add3(a, b), 0.5), 0, -10);
}

/** Free vector from origin to (x, y, z): shaft plus a screen-space arrowhead. */
function drawVector(ctx: BuildCtx, obj: MathBoard3DObject, to: Vec3): void {
  const selected = ctx.selectedId === obj.id;
  const color = colorFor(obj, ctx.theme);
  const start = v3(0, 0, 0);
  const p0 = ctx.projector.project(start);
  const p1 = ctx.projector.project(to);
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const screenLength = Math.hypot(dx, dy);
  const width = strokeWidthFor(obj, 'vector3d', selected);
  ctx.primitives.push({
    type: 'polyline',
    points: [[p0.x, p0.y], [p1.x, p1.y]],
    stroke: color,
    strokeOpacity: 0.96,
    strokeWidth: width,
    dash: dashFor(obj),
    depth: (p0.depth + p1.depth) / 2,
    layer: LAYER_OBJECT,
    objectId: obj.id,
  });
  if (screenLength > 0.5) {
    const ux = dx / screenLength;
    const uy = dy / screenLength;
    const head = Math.min(20, Math.max(9, screenLength * 0.2));
    const wing = head * 0.46;
    const baseX = p1.x - ux * head;
    const baseY = p1.y - uy * head;
    addPolygon(ctx, {
      layer: LAYER_OBJECT + 1,
      depth: p1.depth - 0.01,
      objectId: obj.id,
      points: [
        [p1.x, p1.y],
        [baseX - uy * wing, baseY + ux * wing],
        [baseX + uy * wing, baseY - ux * wing],
      ],
      fill: color,
      fillOpacity: 0.96,
      stroke: color,
      strokeOpacity: 0.96,
      strokeWidth: Math.max(1, width * 0.65),
    });
  }
  addObjectLabel(ctx, obj, scale3(to, 0.55), 0, -10);
}

function drawPolygon(ctx: BuildCtx, obj: MathBoard3DObject, vertices: Vec3[]): void {
  const selected = ctx.selectedId === obj.id;
  const color = colorFor(obj, ctx.theme);
  const projected = vertices.map((p) => ctx.projector.project(p));
  const depth = projected.reduce((s, p) => s + p.depth, 0) / projected.length;
  const strokeW = strokeWidthFor(obj, 'polygon3d', selected);
  addPolygon(ctx, {
    layer: LAYER_OBJECT, depth, objectId: obj.id,
    points: projected.map((p) => [p.x, p.y] as MathBoard3DPoint2),
    fill: color, fillOpacity: fillOpacityFor(obj, 'polygon3d', selected),
    stroke: color, strokeOpacity: 0.92, strokeWidth: strokeW, dash: dashFor(obj),
  });
  addObjectLabel(ctx, obj, avg3(vertices), 0, -10);
}

function drawBox(ctx: BuildCtx, obj: MathBoard3DObject, center: Vec3, corners: Vec3[]): void {
  const selected = ctx.selectedId === obj.id;
  const color = colorFor(obj, ctx.theme);
  const style: FaceStyle = {
    objectId: obj.id, color, baseOpacity: fillOpacityFor(obj, 'box3d', selected), selected,
    strokeWidth: obj.strokeWidth ?? DEFAULT_STROKE_WIDTH.box3d, strokeOpacity: 0.9, dash: dashFor(obj),
  };
  for (const face of BOX_FACES) {
    const pts = face.map((i) => corners[i]);
    addShadedFace(ctx, pts, outwardNormal(pts, center), style);
  }
  addObjectLabel(ctx, obj, avg3([corners[4], corners[5], corners[6], corners[7]]), 0, -11);
}

function drawSphere(ctx: BuildCtx, obj: MathBoard3DObject, center: Vec3, radius: number): void {
  const selected = ctx.selectedId === obj.id;
  const color = colorFor(obj, ctx.theme);
  const style: FaceStyle = {
    objectId: obj.id, color, baseOpacity: fillOpacityFor(obj, 'sphere3d', selected), selected,
    strokeWidth: DEFAULT_STROKE_WIDTH.sphere3d, strokeOpacity: 0.14, dash: undefined,
  };
  const lonCount = ctx.draft ? 10 : 16;
  const latCount = ctx.draft ? 7 : 10;
  const unit = (phi: number, theta: number): Vec3 =>
    add3(center, scale3(v3(Math.cos(phi) * Math.cos(theta), Math.cos(phi) * Math.sin(theta), Math.sin(phi)), radius));

  for (let i = 0; i < latCount; i += 1) {
    const phi0 = -Math.PI / 2 + (Math.PI * i) / latCount;
    const phi1 = -Math.PI / 2 + (Math.PI * (i + 1)) / latCount;
    for (let j = 0; j < lonCount; j += 1) {
      const theta0 = (Math.PI * 2 * j) / lonCount;
      const theta1 = (Math.PI * 2 * (j + 1)) / lonCount;
      let pts: Vec3[];
      if (i === 0) {
        pts = [add3(center, v3(0, 0, -radius)), unit(phi1, theta0), unit(phi1, theta1)];
      } else if (i === latCount - 1) {
        pts = [add3(center, v3(0, 0, radius)), unit(phi0, theta0), unit(phi0, theta1)];
      } else {
        pts = [unit(phi0, theta0), unit(phi0, theta1), unit(phi1, theta1), unit(phi1, theta0)];
      }
      const normal = normalize3(sub3(avg3(pts), center));
      addShadedFace(ctx, pts, normal, style);
    }
  }

  // Great-circle style wireframe (meridians + selected parallels).
  const wireOpacity = (selected ? 0.55 : 0.32);
  const wireWidth = 0.85 + (selected ? 0.35 : 0);
  const meridians = ctx.draft ? 4 : 8;
  for (let m = 0; m < meridians; m += 1) {
    const theta = (Math.PI * m) / meridians;
    const pts: Vec3[] = [];
    for (let k = 0; k <= 24; k += 1) {
      const phi = -Math.PI / 2 + (Math.PI * k) / 24;
      pts.push(unit(phi, theta));
    }
    pushPolyline(ctx, pts, {
      stroke: color, strokeOpacity: wireOpacity, strokeWidth: wireWidth, layer: LAYER_OBJECT, objectId: obj.id,
    });
  }
  for (const phiDeg of ctx.draft ? [-45, 45] : [-50, 0, 50]) {
    const phi = (phiDeg * Math.PI) / 180;
    const pts: Vec3[] = [];
    for (let k = 0; k <= 32; k += 1) pts.push(unit(phi, (Math.PI * 2 * k) / 32));
    pushPolyline(ctx, pts, {
      stroke: color, strokeOpacity: wireOpacity, strokeWidth: wireWidth, layer: LAYER_OBJECT, objectId: obj.id,
    });
  }
  addObjectLabel(ctx, obj, add3(center, v3(0, 0, radius)), 0, -11);
}

function drawCylinderOrCone(ctx: BuildCtx, obj: MathBoard3DObject, base: Vec3, radius: number, height: number, isCone: boolean): void {
  const selected = ctx.selectedId === obj.id;
  const color = colorFor(obj, ctx.theme);
  const kind: MathBoard3DObjectKind = isCone ? 'cone3d' : 'cylinder3d';
  const style: FaceStyle = {
    objectId: obj.id, color, baseOpacity: fillOpacityFor(obj, kind, selected), selected,
    strokeWidth: DEFAULT_STROKE_WIDTH[kind], strokeOpacity: 0.14, dash: undefined,
  };
  const segments = ctx.draft ? 18 : 32;
  const topCenter = add3(base, v3(0, 0, height));
  const ring = (c: Vec3, i: number): Vec3 => {
    const t = (Math.PI * 2 * i) / segments;
    return add3(c, v3(Math.cos(t) * radius, Math.sin(t) * radius, 0));
  };
  const apex = topCenter;
  const topRing = (i: number): Vec3 => (isCone ? apex : ring(topCenter, i));

  for (let i = 0; i < segments; i += 1) {
    const b0 = ring(base, i); const b1 = ring(base, i + 1);
    const t0 = topRing(i); const t1 = topRing(i + 1);
    // Side face(s): a quad for cylinder, a triangle for cone.
    const side = isCone ? [b0, b1, apex] : [b0, b1, t0, t1];
    const sidePoints = isCone ? side : [b0, b1, t1, t0];
    const midTheta = (Math.PI * 2 * (i + 0.5)) / segments;
    const sideNormal = isCone ? polygonNormal(sidePoints) : v3(Math.cos(midTheta), Math.sin(midTheta), 0);
    addShadedFace(ctx, sidePoints, sideNormal, style);
    // Bottom + top caps as wedges (centroid depth sorting behaves well).
    addShadedFace(ctx, [base, b0, b1], v3(0, 0, -1), style);
    addShadedFace(ctx, [topCenter, ring(topCenter, i), ring(topCenter, i + 1)], v3(0, 0, 1), {
      ...style, baseOpacity: isCone ? Math.min(1, style.baseOpacity) : style.baseOpacity,
    });
  }

  const wireOpacity = selected ? 0.92 : 2.6 / 3.2;
  const baseWidth = obj.strokeWidth ?? 1.05;
  const seg = (a: Vec3, b: Vec3) => pushPolyline(ctx, [a, b], {
    stroke: color, strokeOpacity: wireOpacity, strokeWidth: baseWidth + (selected ? 0.45 : 0),
    layer: LAYER_OBJECT, objectId: obj.id, dash: dashFor(obj),
  });
  for (let i = 0; i < segments; i += 1) {
    seg(ring(base, i), ring(base, i + 1));
    if (!isCone) seg(ring(topCenter, i), ring(topCenter, i + 1));
  }
  const generators = ctx.draft ? 5 : 10;
  for (let g = 0; g < generators; g += 1) {
    const theta = (Math.PI * 2 * g) / generators + Math.PI / generators;
    const b = add3(base, v3(Math.cos(theta) * radius, Math.sin(theta) * radius, 0));
    const t = isCone ? apex : add3(topCenter, v3(Math.cos(theta) * radius, Math.sin(theta) * radius, 0));
    pushPolyline(ctx, [b, t], {
      stroke: color, strokeOpacity: selected ? 0.55 : 0.3, strokeWidth: 0.7,
      layer: LAYER_OBJECT, objectId: obj.id,
    });
  }
  addObjectLabel(ctx, obj, isCone ? apex : topCenter, 0, isCone ? -12 : -11);
}

function drawSurface(ctx: BuildCtx, obj: MathBoard3DSurface, geo: Extract<Geo, { kind: 'surface' | 'implicit' }>): void {
  const selected = ctx.selectedId === obj.id;
  const color = colorFor(obj, ctx.theme);
  const wire = obj.wireframe !== false;
  const style: FaceStyle = {
    objectId: obj.id, color, baseOpacity: fillOpacityFor(obj, 'surface3d', selected), selected,
    strokeWidth: obj.strokeWidth ?? DEFAULT_STROKE_WIDTH.surface3d,
    strokeOpacity: wire ? 0.32 : 0.08, dash: dashFor(obj),
  };
  if (geo.kind === 'implicit') {
    for (const face of geo.faces) addShadedFace(ctx, face, polygonNormal(face), style);
    addObjectLabel(ctx, obj, avg3(geo.faces[Math.floor(geo.faces.length / 2)]), 0, -16);
    return;
  }
  const { xs, ys, values, resolution } = geo;
  const P = (i: number, j: number, z: number): Vec3 => v3(xs[i], ys[j], z);

  for (let j = 0; j < resolution; j += 1) {
    for (let i = 0; i < resolution; i += 1) {
      const z00 = values[j][i]; const z10 = values[j][i + 1];
      const z11 = values[j + 1][i + 1]; const z01 = values[j + 1][i];
      if (z00 === null || z10 === null || z11 === null || z01 === null) continue;
      const pts = [P(i, j, z00), P(i + 1, j, z10), P(i + 1, j + 1, z11), P(i, j + 1, z01)];
      let normal = polygonNormal(pts);
      if (normal.z < 0) normal = scale3(normal, -1);
      addShadedFace(ctx, pts, normal, style);
    }
  }

  // Label anchor: center of x/y range, mean valid z.
  let sum = 0; let count = 0;
  for (const row of values) for (const z of row) if (z !== null) { sum += z; count += 1; }
  const cx = (xs[0] + xs[xs.length - 1]) / 2;
  const cy = (ys[0] + ys[ys.length - 1]) / 2;
  const anchor = v3(cx, cy, count > 0 ? sum / count : 0);
  addObjectLabel(ctx, obj, anchor, 0, -16);
}

function drawPoint(ctx: BuildCtx, obj: MathBoard3DObject, pos: Vec3): void {
  const selected = ctx.selectedId === obj.id;
  const color = colorFor(obj, ctx.theme);
  const p = ctx.projector.project(pos);
  ctx.primitives.push({
    type: 'circle', cx: p.x, cy: p.y, r: selected ? 5.2 : 4.1,
    fill: color, fillOpacity: 1, stroke: ctx.theme.background, strokeOpacity: 0.95, strokeWidth: 1.5,
    depth: p.depth, layer: LAYER_DOT, objectId: obj.id,
  });
  if (selected) {
    ctx.primitives.push({
      type: 'circle', cx: p.x, cy: p.y, r: 9.6,
      fill: 'none', fillOpacity: 0, stroke: ctx.theme.text, strokeOpacity: 0.85, strokeWidth: 1.4,
      depth: p.depth - 0.01, layer: LAYER_DOT, objectId: obj.id,
    });
  }
  if (ctx.view.showLabels) {
    const label = obj.label?.trim();
  if (label) {
    const [labelDx, labelDy] = obj.labelOffset ?? [0, 0];
    addText(ctx, {
      x: p.x + 8 + labelDx, y: p.y - 8 + labelDy, text: label, fill: ctx.theme.text, fontSize: 12,
      fontWeight: selected ? 700 : 600, anchor: 'start',
      halo: ctx.theme.background, haloWidth: 3, depth: p.depth, layer: LAYER_LABEL, objectId: obj.id,
      labelObjectId: obj.id,
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Public builder
// ---------------------------------------------------------------------------

export function buildMathBoard3DRender(scene: MathBoard3DScene, options: MathBoard3DRenderOptions): MathBoard3DRenderResult {
  const width = Math.max(80, Math.round(Number.isFinite(options.width) ? options.width : 960));
  const height = Math.max(80, Math.round(Number.isFinite(options.height) ? options.height : 640));
  const theme = options.theme;
  const selectedId = options.showSelection === false ? null : options.selectedId ?? null;
  const draft = options.draft === true;
  // Resolving geometry only depends on objects/draft, and visibility + world
  // bounds only depend on that resolved scene. Orbit/zoom reuse the same
  // resolved object, so skip repeating filter/geoMaxAbs on every preview frame.
  let plan = options.resolved ? resolvedPlanCache.get(options.resolved) : undefined;
  if (!plan) {
    const resolved = options.resolved ?? resolveScene(scene, draft);
    const visible = resolved.items.filter((it) => !it.obj.hidden);
    const bounds = { m: 0 };
    for (const it of visible) geoMaxAbs(it.geo, bounds);
    const extent = clamp(Math.ceil(Math.max(3, bounds.m)), 3, 60);
    plan = { visible, issues: resolved.issues, extent };
    if (options.resolved) resolvedPlanCache.set(options.resolved, plan);
  }
  const { visible, issues, extent } = plan;

  const projector = createProjector(scene.view, width, height, extent);
  const ctx: BuildCtx = { view: scene.view, theme, projector, selectedId, primitives: [], draft };

  if (scene.view.showGrid) addGrid(ctx, extent);
  if (scene.view.showAxes) addAxes(ctx, extent);

  const pointsToDraw: { obj: MathBoard3DObject; pos: Vec3 }[] = [];
  for (const { obj, geo } of visible) {
    switch (geo.kind) {
      case 'point': pointsToDraw.push({ obj, pos: geo.pos }); break;
      case 'segment': drawSegment(ctx, obj, geo.a, geo.b); break;
      case 'vector': drawVector(ctx, obj, geo.to); break;
      case 'polygon': drawPolygon(ctx, obj, geo.vertices); break;
      case 'box': drawBox(ctx, obj, geo.center, geo.corners); break;
      case 'sphere': drawSphere(ctx, obj, geo.center, geo.radius); break;
      case 'cylinder': drawCylinderOrCone(ctx, obj, geo.base, geo.radius, geo.height, false); break;
      case 'cone': drawCylinderOrCone(ctx, obj, geo.base, geo.radius, geo.height, true); break;
      case 'implicit':
      case 'surface': drawSurface(ctx, obj as MathBoard3DSurface, geo); break;
      default: break;
    }
  }
  for (const { obj, pos } of pointsToDraw) drawPoint(ctx, obj, pos);

  // Painter's order: layer first, far (large depth) before near.
  // Sort indices instead of allocating an {p,index,key} wrapper plus a key
  // string for every primitive on each orbit/zoom frame. The stable key is
  // assigned from the original generation index after ordering, so the DOM
  // identity contract stays identical while hot frames allocate fewer objects.
  const order = ctx.primitives.map((_, index) => index);
  order.sort((a, b) => {
    const pa = ctx.primitives[a];
    const pb = ctx.primitives[b];
    return pa.layer - pb.layer || pb.depth - pa.depth || a - b;
  });
  const primitives = new Array(order.length);
  const keys = new Array(order.length);
  for (let slot = 0; slot < order.length; slot++) {
    const sourceIndex = order[slot];
    const primitive = ctx.primitives[sourceIndex];
    primitives[slot] = primitive;
    keys[slot] = `${sourceIndex}:${primitive.type}`;
  }

  return { width, height, primitives, keys, issues, extent };
}
