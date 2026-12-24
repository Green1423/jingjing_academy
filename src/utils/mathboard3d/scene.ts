import { algebraDependencies, algebraSettings } from '@/utils/mathboard/algebraDependencies';
/**
 * Pure, serializable helpers for the 3D math-board scene: factories, tolerant
 * normalization, labels, formula summaries, default objects for each tool and
 * id/colour helpers. No DOM / mathjs imports (safe for the main bundle).
 */
import type { MathBoardColor } from '@/types/mathboard';
import { makeUniqueMathBoardId } from '@/utils/mathboard/objectId';
import { MATHBOARD_RESERVED_IDS } from '@/utils/mathboard/spec';
import {
  DEFAULT_MATHBOARD3D_VIEW,
  type MathBoard3DBox,
  type MathBoard3DCone,
  type MathBoard3DCylinder,
  type MathBoard3DObject,
  type MathBoard3DPoint,
  type MathBoard3DPolygon,
  type MathBoard3DScene,
  type MathBoard3DSegment,
  type MathBoard3DSlider,
  type MathBoard3DSphere,
  type MathBoard3DSurface,
  type MathBoard3DVector,
  type MathBoard3DView,
} from '@/types/mathboard3d';
import { displayMathBoard3DValue, sanitizeSurfaceExpression } from './expr';

export type MathBoard3DObjectKind = MathBoard3DObject['kind'];

export const MATHBOARD3D_COLORS: MathBoardColor[] = ['primary', 'secondary', 'tertiary', 'error', 'muted'];

export const MATHBOARD3D_COLOR_LABELS: Record<MathBoardColor, string> = {
  primary: '主色',
  secondary: '辅色',
  tertiary: '强调色',
  error: '警示色',
  muted: '柔和',
};

export const MATHBOARD3D_KIND_LABELS: Record<MathBoard3DObjectKind, string> = {
  unresolved: '待修正',
  point3d: '点',
  segment3d: '线段',
  vector3d: '向量',
  slider3d: '滑动条',
  polygon3d: '多边形',
  box3d: '长方体',
  sphere3d: '球',
  cylinder3d: '圆柱',
  cone3d: '圆锥',
  surface3d: '曲面',
};

export const MATHBOARD3D_KIND_ORDER: MathBoard3DObjectKind[] = [
  'point3d', 'segment3d', 'vector3d', 'slider3d', 'polygon3d', 'box3d', 'sphere3d', 'cylinder3d', 'cone3d', 'surface3d',
];

/** Orbit limits shared by the canvas controller and scene normalization. */
export const MATHBOARD3D_PITCH_LIMIT = 1.45;
export const MATHBOARD3D_MIN_ZOOM = 0.4;
export const MATHBOARD3D_MAX_ZOOM = 3.5;

const KIND_PREFIX: Record<MathBoard3DObjectKind, string> = {
  unresolved: 'expr', point3d: 'p', segment3d: 's', vector3d: 'vec', slider3d: 'sl', polygon3d: 'g', box3d: 'box', sphere3d: 'sph',
  cylinder3d: 'cyl', cone3d: 'cone', surface3d: 'surf',
};

const DEFAULT_KIND_COLOR: Record<MathBoard3DObjectKind, MathBoardColor> = {
  unresolved: 'error',
  point3d: 'primary',
  segment3d: 'primary',
  vector3d: 'primary',
  slider3d: 'tertiary',
  polygon3d: 'secondary',
  box3d: 'primary',
  sphere3d: 'secondary',
  cylinder3d: 'primary',
  cone3d: 'error',
  surface3d: 'tertiary',
};

export function isMathBoard3DObjectKind(value: unknown): value is MathBoard3DObjectKind {
  return value === 'unresolved' || typeof value === 'string' && (MATHBOARD3D_KIND_ORDER as string[]).includes(value);
}

export function isMathBoard3DColor(value: unknown): value is MathBoardColor {
  return typeof value === 'string' && (MATHBOARD3D_COLORS as string[]).includes(value);
}

export function defaultMathBoard3DColor(kind: MathBoard3DObjectKind): MathBoardColor {
  return DEFAULT_KIND_COLOR[kind];
}

/** Next MathBoardColor in the palette cycle (used by the algebra-panel swatch). */
export function nextMathBoard3DColor(kind: MathBoard3DObjectKind, current?: MathBoardColor): MathBoardColor {
  const active = current ?? DEFAULT_KIND_COLOR[kind];
  const idx = MATHBOARD3D_COLORS.indexOf(active);
  return MATHBOARD3D_COLORS[(idx + 1) % MATHBOARD3D_COLORS.length];
}

export function makeMathBoard3DId(kind: MathBoard3DObjectKind, taken?: Set<string>): string {
  return makeUniqueMathBoardId(KIND_PREFIX[kind], taken, 24);
}

export function cloneMathBoard3DView(view?: Partial<MathBoard3DView> | null): MathBoard3DView {
  const raw = view ?? {};
  const yaw = typeof raw.yaw === 'number' && Number.isFinite(raw.yaw) ? raw.yaw : DEFAULT_MATHBOARD3D_VIEW.yaw;
  const pitchRaw = typeof raw.pitch === 'number' && Number.isFinite(raw.pitch) ? raw.pitch : DEFAULT_MATHBOARD3D_VIEW.pitch;
  const zoomRaw = typeof raw.zoom === 'number' && Number.isFinite(raw.zoom) ? raw.zoom : DEFAULT_MATHBOARD3D_VIEW.zoom;
  return {
    yaw,
    pitch: Math.max(-MATHBOARD3D_PITCH_LIMIT, Math.min(MATHBOARD3D_PITCH_LIMIT, pitchRaw)),
    zoom: Math.max(MATHBOARD3D_MIN_ZOOM, Math.min(MATHBOARD3D_MAX_ZOOM, zoomRaw)),
    showAxes: typeof raw.showAxes === 'boolean' ? raw.showAxes : DEFAULT_MATHBOARD3D_VIEW.showAxes,
    showGrid: typeof raw.showGrid === 'boolean' ? raw.showGrid : DEFAULT_MATHBOARD3D_VIEW.showGrid,
    showLabels: typeof raw.showLabels === 'boolean' ? raw.showLabels : DEFAULT_MATHBOARD3D_VIEW.showLabels,
  };
}

export function createEmptyMathBoard3DScene(): MathBoard3DScene {
  return {
    version: 1,
    objects: [],
    view: cloneMathBoard3DView(DEFAULT_MATHBOARD3D_VIEW),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isScalar(value: unknown): value is string | number {
  return (typeof value === 'string' && value.trim() !== '') || (typeof value === 'number' && Number.isFinite(value));
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  return undefined;
}

function toInt(value: unknown): number | undefined {
  const n = toFiniteNumber(value);
  return n === undefined ? undefined : Math.round(n);
}

function normalizeBase(raw: Record<string, unknown>): Omit<MathBoard3DObject, 'kind'> | null {
  if (!isNonEmptyString(raw.id) || !isMathBoard3DObjectKind(raw.kind)) return null;
  const base: Record<string, unknown> = { id: raw.id.trim(), kind: raw.kind };
  if (isNonEmptyString(raw.algebraInput)) base.algebraInput = raw.algebraInput.trim();
  if (isNonEmptyString(raw.label)) base.label = raw.label.trim().slice(0, 80);
  if (Array.isArray(raw.labelOffset) && raw.labelOffset.length === 2) {
    const dx = toFiniteNumber(raw.labelOffset[0]);
    const dy = toFiniteNumber(raw.labelOffset[1]);
    if (dx !== undefined && dy !== undefined) {
      const rx = Math.round(Math.max(-400, Math.min(400, dx)) * 10) / 10;
      const ry = Math.round(Math.max(-400, Math.min(400, dy)) * 10) / 10;
      if (rx !== 0 || ry !== 0) base.labelOffset = [rx, ry];
    }
  }
  if (isMathBoard3DColor(raw.color)) base.color = raw.color;
  if (typeof raw.hidden === 'boolean') base.hidden = raw.hidden;
  const fillOpacity = toFiniteNumber(raw.fillOpacity);
  if (fillOpacity !== undefined) base.fillOpacity = Math.max(0, Math.min(1, fillOpacity));
  const strokeWidth = toFiniteNumber(raw.strokeWidth);
  if (strokeWidth !== undefined) base.strokeWidth = Math.max(0.4, Math.min(10, strokeWidth));
  if (typeof raw.dashed === 'boolean') base.dashed = raw.dashed;
  return base as Omit<MathBoard3DObject, 'kind'>;
}

/** Tolerant scene normalization for persisted JSON / embed input. */
export function normalizeMathBoard3DScene(input: unknown): MathBoard3DScene {
  const raw = isRecord(input) ? input : {};
  const rawView = isRecord(raw.view) ? (raw.view as Partial<MathBoard3DView>) : {};
  const rawObjects = Array.isArray(raw.objects) ? raw.objects : [];
  const taken = new Set<string>();
  const usedSliderNames = new Set<string>();
  const objects: MathBoard3DObject[] = [];

  for (const item of rawObjects) {
    if (!isRecord(item)) continue;
    const base = normalizeBase(item);
    if (!base || taken.has(base.id)) continue;
    let obj: MathBoard3DObject | null = null;
    switch (item.kind) {
      case 'unresolved':
        if (base.algebraInput) obj = { ...base, kind: 'unresolved', algebraInput: base.algebraInput, settings: algebraSettings(item.settings), error: isNonEmptyString(item.error) ? item.error : '暂时无法绘制' };
        break;
      case 'point3d':
        if (isScalar(item.x) && isScalar(item.y) && isScalar(item.z)) {
          obj = { ...base, kind: 'point3d', x: item.x, y: item.y, z: item.z } as MathBoard3DPoint;
        }
        break;
      case 'segment3d':
        if (isNonEmptyString(item.from) && isNonEmptyString(item.to)) {
          obj = { ...base, kind: 'segment3d', from: item.from, to: item.to } as MathBoard3DSegment;
        }
        break;
      case 'vector3d':
        if (isScalar(item.x) && isScalar(item.y) && isScalar(item.z)) {
          obj = {
            ...base, kind: 'vector3d', x: item.x, y: item.y, z: item.z,
          } as MathBoard3DVector;
        }
        break;
      case 'slider3d': {
        const rawName = isNonEmptyString(item.name) ? item.name.trim() : '';
        const min = toFiniteNumber(item.min);
        const max = toFiniteNumber(item.max);
        const step = toFiniteNumber(item.step);
        const value = toFiniteNumber(item.value);
        if (
          /^[A-Za-z_][A-Za-z0-9_]*$/.test(rawName) &&
          !MATHBOARD_RESERVED_IDS.has(rawName) &&
          min !== undefined &&
          max !== undefined &&
          step !== undefined &&
          value !== undefined &&
          min < max &&
          step > 0
        ) {
          let name = rawName;
          let suffix = 2;
          while (usedSliderNames.has(name) || MATHBOARD_RESERVED_IDS.has(name)) {
            name = `${rawName}${suffix}`;
            suffix += 1;
          }
          obj = {
            ...base,
            kind: 'slider3d',
            name,
            min,
            max,
            step,
            value: Math.max(min, Math.min(max, value)),
          } as MathBoard3DSlider;
        }
        break;
      }
      case 'polygon3d':
        if (Array.isArray(item.vertices)) {
          const vertices = item.vertices.filter((v): v is string => isNonEmptyString(v));
          if (vertices.length >= 3) obj = { ...base, kind: 'polygon3d', vertices } as MathBoard3DPolygon;
        }
        break;
      case 'box3d':
        if (
          isScalar(item.x) && isScalar(item.y) && isScalar(item.z) &&
          isScalar(item.width) && isScalar(item.depth) && isScalar(item.height)
        ) {
          obj = {
            ...base, kind: 'box3d', x: item.x, y: item.y, z: item.z,
            width: item.width, depth: item.depth, height: item.height,
          } as MathBoard3DBox;
        }
        break;
      case 'sphere3d':
        if (isNonEmptyString(item.center) && isScalar(item.radius)) {
          obj = { ...base, kind: 'sphere3d', center: item.center, radius: item.radius } as MathBoard3DSphere;
        }
        break;
      case 'cylinder3d':
      case 'cone3d':
        if (isNonEmptyString(item.center) && isScalar(item.radius) && isScalar(item.height)) {
          obj = {
            ...base, kind: item.kind, center: item.center, radius: item.radius, height: item.height,
          } as MathBoard3DCylinder | MathBoard3DCone;
        }
        break;
      case 'surface3d':
        if (
          isNonEmptyString(item.expr) &&
          isScalar(item.xMin) && isScalar(item.xMax) && isScalar(item.yMin) && isScalar(item.yMax)
        ) {
          const surface: MathBoard3DSurface = {
            ...base, kind: 'surface3d', expr: sanitizeSurfaceExpression(item.expr),
            xMin: item.xMin, xMax: item.xMax, yMin: item.yMin, yMax: item.yMax,
          };
          if (isScalar(item.zMin)) surface.zMin = item.zMin;
          if (isScalar(item.zMax)) surface.zMax = item.zMax;
          const resolution = toInt(item.resolution);
          if (resolution !== undefined) surface.resolution = Math.max(6, Math.min(48, resolution));
          if (typeof item.wireframe === 'boolean') surface.wireframe = item.wireframe;
          obj = surface;
        }
        break;
      default:
        break;
    }
    if (obj) {
      taken.add(obj.id);
      if (obj.kind === 'slider3d') usedSliderNames.add(obj.name);
      objects.push(obj);
    }
  }

  return {
    version: 1,
    objects,
    view: cloneMathBoard3DView(rawView),
  };
}

function mathBoard3DObjectRefs(obj: MathBoard3DObject): string[] {
  switch (obj.kind) {
    case 'segment3d':
      return [obj.from, obj.to].filter((ref): ref is string => typeof ref === 'string' && ref.length > 0);
    case 'polygon3d':
      return (obj.vertices ?? []).filter((ref): ref is string => typeof ref === 'string' && ref.length > 0);
    case 'sphere3d':
    case 'cylinder3d':
    case 'cone3d':
      return typeof obj.center === 'string' && obj.center.length > 0 ? [obj.center] : [];
    default:
      return [];
  }
}

/**
 * Ids that must be removed together when deleting `targetIds` in a 3D scene:
 * the targets plus every segment/polygon/sphere/cylinder/cone that directly or
 * transitively references a removed point.
 */
export function collectMathBoard3DDeleteIds(scene: MathBoard3DScene, targetIds: Iterable<string>): Set<string> {
  const existing = new Set<string>();
  for (const obj of scene?.objects ?? []) {
    if (obj && typeof obj.id === 'string' && obj.id) existing.add(obj.id);
  }
  const algebra = algebraDependencies(scene.objects);
  const removed = new Set<string>();
  for (const id of targetIds) {
    if (existing.has(id)) removed.add(id);
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const obj of scene?.objects ?? []) {
      if (!obj || removed.has(obj.id)) continue;
      if ([...mathBoard3DObjectRefs(obj), ...(algebra.get(obj.id) ?? [])].some(ref => removed.has(ref))) {
        removed.add(obj.id);
        changed = true;
      }
    }
  }
  return removed;
}

export function objectDisplayName(obj: MathBoard3DObject): string {
  const label = obj.label?.trim();
  if (label) return label;
  if (obj.kind === 'point3d') return '点';
  if (obj.kind === 'slider3d') return obj.name;
  return MATHBOARD3D_KIND_LABELS[obj.kind];
}

/** Numeric parameter scope shared by the renderer, editor validation and algebra input. */
export function mathBoard3DSliderScope(objects: readonly MathBoard3DObject[]): Record<string, number> {
  const scope: Record<string, number> = {};
  for (const obj of objects) {
    if (obj.kind === 'slider3d') {
      scope[obj.name] = Number.isFinite(obj.value) ? obj.value : 0;
    }
  }
  return scope;
}

/** Next free point label: A…Z, then P1, P2, … */
export function nextPointLabel(objects: MathBoard3DObject[]): string {
  const used = new Set(
    objects.filter((o): o is MathBoard3DPoint => o.kind === 'point3d').map((o) => (o.label ?? '').trim()).filter(Boolean),
  );
  for (let i = 0; i < 26; i += 1) {
    const ch = String.fromCharCode(65 + i);
    if (!used.has(ch)) return ch;
  }
  let n = 1;
  while (used.has(`P${n}`)) n += 1;
  return `P${n}`;
}

function pointRefName(scene: MathBoard3DScene | undefined, id: string): string {
  const point = scene?.objects.find((o): o is MathBoard3DPoint => o.kind === 'point3d' && o.id === id);
  const label = point?.label?.trim();
  if (label) return label;
  return scene ? `点 ${id}` : id;
}

/** Preserve the original syntax. Older files only have the stored components. */
export function mathBoard3DAlgebraText(obj: MathBoard3DObject, scene: MathBoard3DScene): string {
  if (obj.algebraInput) return obj.algebraInput;
  switch (obj.kind) {
    case 'surface3d':
      if (obj.expr.includes('=')) return obj.expr;
      return (obj.label?.endsWith('(x,y)') ? obj.label : 'z') + ' = ' + obj.expr;
    case 'point3d':
    case 'vector3d':
      return (obj.label?.trim() || (obj.kind === 'vector3d' ? 'v' : 'P')) + ' = (' + [obj.x, obj.y, obj.z].join(', ') + ')';
    default:
      return (obj.label ? obj.label + ' = ' : '') + describeMathBoard3DObject(obj, scene);
  }
}

/** Description for inspection, with bounds and other details. */
export function describeMathBoard3DObject(obj: MathBoard3DObject, scene?: MathBoard3DScene): string {
  const n = (v: string | number | undefined, digits = 2) => displayMathBoard3DValue(v, digits);
  switch (obj.kind) {
    case 'unresolved': return '⚠️ ' + obj.algebraInput + ' · ' + obj.error;
    case 'point3d': {
      const coords = `(${n(obj.x)}, ${n(obj.y)}, ${n(obj.z)})`;
      const label = obj.label?.trim();
      return label ? `${label} = ${coords}` : coords;
    }
    case 'segment3d':
      return `端点 ${pointRefName(scene, obj.from)} → ${pointRefName(scene, obj.to)}`;
    case 'vector3d': {
      const name = obj.label?.trim() || 'v';
      return `${name} = (${n(obj.x)}, ${n(obj.y)}, ${n(obj.z)})`;
    }
    case 'slider3d':
      return `${obj.name} = ${n(obj.value, 3)} · 范围 [${n(obj.min)}, ${n(obj.max)}] · 步长 ${n(obj.step, 3)}`;
    case 'polygon3d':
      return `顶点 ${obj.vertices.map((v) => pointRefName(scene, v)).join('、')}`;
    case 'box3d':
      return `中心 (${n(obj.x)}, ${n(obj.y)}, ${n(obj.z)}) · 长 ${n(obj.width)} × 宽 ${n(obj.depth)} × 高 ${n(obj.height)}`;
    case 'sphere3d':
      return `球心 ${pointRefName(scene, obj.center)} · 半径 ${n(obj.radius)}`;
    case 'cylinder3d':
      return `底面圆心 ${pointRefName(scene, obj.center)} · 半径 ${n(obj.radius)} · 高 ${n(obj.height)}`;
    case 'cone3d':
      return `底面圆心 ${pointRefName(scene, obj.center)} · 半径 ${n(obj.radius)} · 高 ${n(obj.height)}`;
    case 'surface3d':
      if (obj.expr.includes('=')) return obj.expr + ' · 范围 [' + n(obj.xMin) + ', ' + n(obj.xMax)
        + '] × [' + n(obj.yMin) + ', ' + n(obj.yMax) + '] × [' + n(obj.zMin ?? -4) + ', ' + n(obj.zMax ?? 4) + ']';
      return `z = ${obj.expr} · 范围 [${n(obj.xMin)}, ${n(obj.xMax)}] × [${n(obj.yMin)}, ${n(obj.yMax)}]`;
    default:
      return '';
  }
}

type Vec3Input = { x: number; y: number; z: number };

function defaultPoint(scene: MathBoard3DScene, pos: Vec3Input, label?: string): MathBoard3DPoint {
  const taken = new Set(scene.objects.map((o) => o.id));
  return {
    id: makeMathBoard3DId('point3d', taken),
    kind: 'point3d',
    label: label ?? nextPointLabel(scene.objects),
    color: 'primary',
    x: pos.x,
    y: pos.y,
    z: pos.z,
  };
}

/** Build a demo scene: unit-ish cube, sphere, cone, a paraboloid and labelled points. */
export function createDemoMathBoard3DScene(): MathBoard3DScene {
  const objects: MathBoard3DObject[] = [
    { id: 'p-demo-o', kind: 'point3d', label: 'O', color: 'primary', x: 0, y: 0, z: 0 },
    { id: 'p-demo-s', kind: 'point3d', label: 'S', color: 'primary', x: 1.35, y: 0.75, z: 1.25 },
    { id: 'p-demo-c', kind: 'point3d', label: 'C', color: 'primary', x: 1.15, y: -1.05, z: 0.15 },
    {
      id: 'box-demo', kind: 'box3d', label: '长方体', color: 'primary',
      x: -1.25, y: 0.35, z: 1.0, width: 1.7, depth: 1.7, height: 1.7, fillOpacity: 0.2,
    },
    {
      id: 'sphere-demo', kind: 'sphere3d', label: '球', color: 'secondary',
      center: 'p-demo-s', radius: 0.9, fillOpacity: 0.24,
    },
    {
      id: 'cone-demo', kind: 'cone3d', label: '圆锥', color: 'error',
      center: 'p-demo-c', radius: 0.75, height: 1.55, fillOpacity: 0.24,
    },
    {
      id: 'surface-demo', kind: 'surface3d', label: '抛物面', color: 'tertiary',
      expr: '0.28*(x^2 + y^2) - 2.1',
      xMin: -2.2, xMax: 2.2, yMin: -2.2, yMax: 2.2,
      resolution: 20, wireframe: true, fillOpacity: 0.22,
    },
  ];
  return {
    version: 1,
    objects,
    view: cloneMathBoard3DView(DEFAULT_MATHBOARD3D_VIEW),
  };
}

export interface MathBoard3DAppendResult {
  next: MathBoard3DScene;
  objectId: string;
  object: MathBoard3DObject;
}

/**
 * Create a default object for a toolbar button, adding helper point objects
 * where the kind needs point references. Pure: returns the next scene.
 */
export function appendDefaultMathBoard3DObject(scene: MathBoard3DScene, kind: MathBoard3DObjectKind,
  selected: string[] = []): MathBoard3DAppendResult {
  const objects: MathBoard3DObject[] = [...scene.objects];
  const taken = () => new Set(objects.map((o) => o.id));
  const working: MathBoard3DScene = { ...scene, objects };
  const pointIds = () => objects.filter((o): o is MathBoard3DPoint => o.kind === 'point3d').map((o) => o.id);
  const chosen = selected.map(id => objects.find((o): o is MathBoard3DPoint => o.id === id && o.kind === 'point3d'));
  if (chosen.some(p => !p) || new Set(selected).size !== selected.length) throw new Error('请重新选择不同的点');
  const pushPoint = (pos: Vec3Input): MathBoard3DPoint => {
    const point = defaultPoint(working, pos);
    objects.push(point);
    return point;
  };
  let object: MathBoard3DObject;

  switch (kind) {
    case 'point3d': {
      const count = pointIds().length;
      const ring: Vec3Input[] = [
        { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 },
        { x: 0, y: 0, z: 1 }, { x: -1, y: 0, z: 0 }, { x: 0, y: -1, z: 0 },
      ];
      object = defaultPoint(working, ring[count % ring.length]);
      break;
    }
    case 'segment3d': {
      while (!selected.length && pointIds().length < 2) {
        const idx = pointIds().length;
        pushPoint(idx === 0 ? { x: -1, y: 0, z: 0 } : { x: 1, y: 0, z: 0 });
      }
      const ids = selected.length ? selected : pointIds();
      if (ids.length < 2) throw new Error('请选择两个端点');
      object = {
        id: makeMathBoard3DId('segment3d', taken()),
        kind: 'segment3d',
        color: 'primary',
        from: ids[ids.length - 2],
        to: ids[ids.length - 1],
        strokeWidth: 2.6,
      };
      break;
    }
    case 'vector3d': {
      const usedLabels = new Set(
        objects
          .filter((o): o is MathBoard3DVector => o.kind === 'vector3d')
          .map((o) => (o.label ?? '').trim())
          .filter(Boolean),
      );
      let label = 'v';
      let suffix = 1;
      while (usedLabels.has(label) || objects.some(o => o.kind === 'slider3d' && o.name === label)) {
        suffix += 1;
        label = `v${suffix}`;
      }
      object = {
        id: makeMathBoard3DId('vector3d', taken()),
        kind: 'vector3d',
        label,
        color: 'primary',
        x: 2,
        y: 1,
        z: 1,
        strokeWidth: 2.8,
      };
      if (chosen.length) {
        const [a,b] = chosen;
        if (!a || !b) throw new Error('请选择向量的起点和终点');
        for (const axis of ['x','y','z'] as const) object[axis] = `(${b[axis]})-(${a[axis]})`;
        if (a.label && b.label && [a.label,b.label].every(l => /^[A-Za-z_]\w*$/.test(l))) {
          object.algebraInput = `${label}=Vector(${a.label},${b.label})`;
        }
      }
      break;
    }
    case 'slider3d': {
      const usedNames = new Set(
        objects
          .filter((o): o is MathBoard3DSlider => o.kind === 'slider3d')
          .map((o) => o.name),
      );
      let name = '';
      for (let i = 0; i < 26; i += 1) {
        const candidate = String.fromCharCode(97 + i);
        if (!usedNames.has(candidate) && !MATHBOARD_RESERVED_IDS.has(candidate)) {
          name = candidate;
          break;
        }
      }
      if (!name) {
        name = 'a1';
        let suffix = 2;
        while (usedNames.has(name)) {
          name = `a${suffix}`;
          suffix += 1;
        }
      }
      object = {
        id: makeMathBoard3DId('slider3d', taken()),
        kind: 'slider3d',
        name,
        min: -5,
        max: 5,
        step: 0.1,
        value: 1,
        color: 'tertiary',
      };
      break;
    }
    case 'polygon3d': {
      const defaults: Vec3Input[] = [
        { x: -1.2, y: -1, z: 0 }, { x: 1.2, y: -1, z: 0 }, { x: 0, y: 1.2, z: 0 },
      ];
      while (!selected.length && pointIds().length < 3) pushPoint(defaults[pointIds().length]);
      const ids = selected.length ? selected : pointIds();
      if (ids.length < 3) throw new Error('请至少选择三个顶点');
      object = {
        id: makeMathBoard3DId('polygon3d', taken()),
        kind: 'polygon3d',
        color: 'secondary',
        vertices: selected.length ? [...ids] : ids.slice(-3),
        fillOpacity: 0.2,
      };
      break;
    }
    case 'box3d':
      object = {
        id: makeMathBoard3DId('box3d', taken()),
        kind: 'box3d',
        color: 'primary',
        x: 0, y: 0, z: 0, width: 2, depth: 2, height: 2,
        fillOpacity: 0.2,
      };
      break;
    case 'sphere3d': {
      const center = chosen[0] ?? pushPoint({ x: 0, y: 0, z: 0 });
      object = {
        id: makeMathBoard3DId('sphere3d', taken()),
        kind: 'sphere3d',
        color: 'secondary',
        center: center.id,
        radius: 1,
        fillOpacity: 0.24,
      };
      break;
    }
    case 'cylinder3d': {
      const center = chosen[0] ?? pushPoint({ x: 0, y: 0, z: 0 });
      object = {
        id: makeMathBoard3DId('cylinder3d', taken()),
        kind: 'cylinder3d',
        color: 'primary',
        center: center.id,
        radius: 1,
        height: 2,
        fillOpacity: 0.22,
      };
      break;
    }
    case 'cone3d': {
      const center = chosen[0] ?? pushPoint({ x: 0, y: 0, z: 0 });
      object = {
        id: makeMathBoard3DId('cone3d', taken()),
        kind: 'cone3d',
        color: 'error',
        center: center.id,
        radius: 1,
        height: 2,
        fillOpacity: 0.24,
      };
      break;
    }
    case 'surface3d':
      object = {
        id: makeMathBoard3DId('surface3d', taken()),
        kind: 'surface3d',
        color: 'tertiary',
        expr: 'x^2 - y^2',
        xMin: -1.6, xMax: 1.6, yMin: -1.6, yMax: 1.6,
        resolution: 20, wireframe: true, fillOpacity: 0.26,
      };
      break;
    default:
      throw new Error(`不支持的三维对象类型：${String(kind)}`);
  }

  objects.push(object);
  return {
    next: { ...scene, objects },
    objectId: object.id,
    object,
  };
}
