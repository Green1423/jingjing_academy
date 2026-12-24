/**
 * Serializable 2D math-board document (JSXGraph geometry + mathjs function
 * expressions). Shared by the math stage, AI tools, step snapshots and the
 * embeddable ```mathboard Markdown fence.
 *
 * Only drawing geometry lives here — no scripts, no CAS/symbolic results.
 */

export type MathBoardColor = 'primary' | 'secondary' | 'tertiary' | 'error' | 'muted';

export interface MathBoardViewport {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  showGrid: boolean;
  showAxes: boolean;
}

export interface MathBoardBase {
  id: string;
  /** As entered in the algebra panel, before notation normalization or solving. */
  algebraInput?: string;
  /** Optional display label (LaTeX-free plain text, shown next to the object). */
  label?: string | null;
  /** User-dragged displacement from the normal label anchor, in screen pixels. */
  labelOffset?: [number, number];
  color?: MathBoardColor;
  hidden?: boolean;
}

/** Derived-point recipes (the point has no free x/y when `construct` is set). */
export type MathBoardPointConstruction =
  | { type: 'midpoint'; a: string; b: string }
  | { type: 'intersection'; a: string; b: string; index?: number }
  | { type: 'perpendicularFoot'; point: string; line: string }
  | { type: 'circumcenter'; a: string; b: string; c: string };

/** Derived infinite-line recipes (used when `from`/`to` are omitted). */
export type MathBoardLineConstruction =
  | { type: 'parallel'; through: string; line: string }
  | { type: 'perpendicular'; through: string; line: string }
  | { type: 'perpendicularBisector'; a: string; b: string }
  | { type: 'angleBisector'; from: string; vertex: string; to: string };

export interface MathBoardPoint extends MathBoardBase {
  kind: 'point';
  /** Free numeric expression such as "2", "-1.5", "a+1" (slider names allowed). */
  x?: string | number;
  y?: string | number;
  fixed?: boolean;
  construct?: MathBoardPointConstruction;
  /** Internal endpoint for an algebra line or vector; hidden from the algebra list. */
  helper?: boolean;
  /** A circle's automatically created center is editable on the board, not a separate input. */
  algebraCenter?: boolean;
}

export interface MathBoardLinearObject extends MathBoardBase {
  kind: 'segment' | 'line' | 'ray' | 'vector';
  from?: string;
  to?: string;
  /** For kind='line' only: construct without two explicit points. */
  construct?: MathBoardLineConstruction;
  dashed?: boolean;
  strokeWidth?: number;
  showValue?: boolean;
}

export interface MathBoardCircle extends MathBoardBase {
  kind: 'circle';
  center: string;
  /** Point on the circle (dynamic radius) or numeric/expression radius. */
  through?: string;
  radius?: string | number;
  dashed?: boolean;
  strokeWidth?: number;
  showValue?: boolean;
}

export interface MathBoardPolygon extends MathBoardBase {
  kind: 'polygon';
  vertices: string[];
  fillOpacity?: number;
  strokeWidth?: number;
  showValue?: boolean;
}

export interface MathBoardFunction extends MathBoardBase {
  kind: 'function';
  /** Scalar RHS of y = f(x), complete implicit equality or Curve(u,v,t,min,max). */
  expr: string;
  xMin?: string | number;
  xMax?: string | number;
  xMinOpen?: boolean;
  xMaxOpen?: boolean;
  strokeWidth?: number;
  dashed?: boolean;
}

export interface MathBoardSlider extends MathBoardBase {
  kind: 'slider';
  /** Identifier used inside point coordinates and function expressions (e.g. "a"). */
  name: string;
  min: number;
  max: number;
  step: number;
  value: number;
  /** Optional slider-handle position in board coordinates; auto-placed if omitted. */
  x?: number;
  y?: number;
}

export interface MathBoardAngle extends MathBoardBase {
  kind: 'angle';
  from: string;
  vertex: string;
  to: string;
  showValue?: boolean;
}

export interface MathBoardMeasure extends MathBoardBase {
  kind: 'measure';
  metric: 'distance' | 'slope' | 'area' | 'angle';
  /** distance takes a,b; slope takes a,b; area takes polygon; angle takes a,vertex,b. */
  a?: string;
  b?: string;
  vertex?: string;
  polygon?: string;
}

export interface UnresolvedExpression extends MathBoardBase {
  kind: 'unresolved';
  algebraInput: string;
  error: string;
  /** Presentation settings survive a failed edit, never stale coordinates or a compiled expression. */
  settings?: {
    kind: string;
    xMin?: string | number; xMax?: string | number; xMinOpen?: boolean; xMaxOpen?: boolean;
    yMin?: string | number; yMax?: string | number; zMin?: string | number; zMax?: string | number;
    min?: number; max?: number; step?: number;
    resolution?: number; wireframe?: boolean;
    strokeWidth?: number; dashed?: boolean; fillOpacity?: number;
  };
}

export type MathBoardObject =
  | UnresolvedExpression
  | MathBoardPoint
  | MathBoardLinearObject
  | MathBoardCircle
  | MathBoardPolygon
  | MathBoardFunction
  | MathBoardSlider
  | MathBoardAngle
  | MathBoardMeasure;

import type { MathBoard3DScene } from './mathboard3d';

export interface MathBoardSpec {
  version: 1;
  title?: string;
  objects: MathBoardObject[];
  viewport: MathBoardViewport;
  /** Active drawing mode; defaults to '2d'. */
  mode?: '2d' | '3d' | 'complex';
  complexPlane?: Pick<MathBoardSpec, 'objects' | 'viewport'>;
  /** Optional 3D scene stored alongside the 2D document. */
  scene3d?: MathBoard3DScene;
}

export type MathBoardObjectKind = MathBoardObject['kind'];

export const DEFAULT_MATHBOARD_VIEWPORT: MathBoardViewport = {
  xMin: -6,
  xMax: 6,
  yMin: -4,
  yMax: 4,
  showGrid: true,
  showAxes: true,
};
