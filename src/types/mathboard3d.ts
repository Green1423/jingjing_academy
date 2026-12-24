/**
 * Serializable 3D geometry scene for the math drawing board (alpha).
 * Coordinates/expressions use mathjs syntax, like the 2D board.
 * No scripts, no CAS, no symbolics — numeric rendering only.
 */
import type { MathBoardColor } from './mathboard';

export interface MathBoard3DView {
  /** Orbit yaw in radians. */
  yaw: number;
  /** Orbit pitch in radians (clamped by the renderer). */
  pitch: number;
  zoom: number;
  showAxes: boolean;
  showGrid: boolean;
  showLabels: boolean;
}

export interface MathBoard3DBase {
  id: string;
  /** As entered in the algebra panel, before notation normalization or solving. */
  algebraInput?: string;
  label?: string | null;
  /** User-dragged displacement from the normal label anchor, in screen pixels. */
  labelOffset?: [number, number];
  color?: MathBoardColor;
  hidden?: boolean;
  fillOpacity?: number;
  strokeWidth?: number;
  dashed?: boolean;
}

export interface MathBoard3DPoint extends MathBoard3DBase {
  kind: 'point3d';
  x: string | number;
  y: string | number;
  z: string | number;
}

export interface MathBoard3DSegment extends MathBoard3DBase {
  kind: 'segment3d';
  from: string;
  to: string;
}

/** Free vector anchored at the origin; components are scalar expressions with slider parameters. */
export interface MathBoard3DVector extends MathBoard3DBase {
  kind: 'vector3d';
  x: string | number;
  y: string | number;
  z: string | number;
}

/** Named numeric parameter used by 3D coordinate / vector / surface expressions. */
export interface MathBoard3DSlider extends MathBoard3DBase {
  kind: 'slider3d';
  name: string;
  min: number;
  max: number;
  step: number;
  value: number;
}

export interface MathBoard3DPolygon extends MathBoard3DBase {
  kind: 'polygon3d';
  vertices: string[];
}

export interface MathBoard3DBox extends MathBoard3DBase {
  kind: 'box3d';
  /** Center coordinates (expressions allowed). */
  x: string | number;
  y: string | number;
  z: string | number;
  width: string | number;
  depth: string | number;
  height: string | number;
}

export interface MathBoard3DSphere extends MathBoard3DBase {
  kind: 'sphere3d';
  center: string;
  radius: string | number;
}

export interface MathBoard3DCylinder extends MathBoard3DBase {
  kind: 'cylinder3d';
  center: string;
  radius: string | number;
  height: string | number;
}

export interface MathBoard3DCone extends MathBoard3DBase {
  kind: 'cone3d';
  center: string;
  radius: string | number;
  height: string | number;
}

export interface MathBoard3DSurface extends MathBoard3DBase {
  kind: 'surface3d';
  /** A scalar z = f(x,y) RHS, or a complete implicit equation in x, y, z. */
  expr: string;
  xMin: string | number;
  xMax: string | number;
  yMin: string | number;
  yMax: string | number;
  zMin?: string | number;
  zMax?: string | number;
  /** Wire resolution per direction; renderer clamps it to a sane range. */
  resolution?: number;
  wireframe?: boolean;
}

export type MathBoard3DObject =
  | (MathBoard3DBase & import('./mathboard').UnresolvedExpression)
  | MathBoard3DPoint
  | MathBoard3DSegment
  | MathBoard3DVector
  | MathBoard3DSlider
  | MathBoard3DPolygon
  | MathBoard3DBox
  | MathBoard3DSphere
  | MathBoard3DCylinder
  | MathBoard3DCone
  | MathBoard3DSurface;

export interface MathBoard3DScene {
  version: 1;
  objects: MathBoard3DObject[];
  view: MathBoard3DView;
}

export const DEFAULT_MATHBOARD3D_VIEW: MathBoard3DView = {
  yaw: -0.72,
  pitch: 0.52,
  zoom: 1,
  showAxes: true,
  showGrid: true,
  showLabels: true,
};
