import { INK_DEFAULTS } from '@/theme/palette';

export type InkActiveTool = 'pointer' | 'ballpoint' | 'highlighter' | 'eraser' | 'shape';
export type EraserMode = 'stroke' | 'precision';
export type InkShapeKind =
  | 'line'
  | 'arrow'
  | 'double-arrow'
  | 'right-triangle'
  | 'triangle'
  | 'ellipse'
  | 'rect'
  | 'parallelogram'
  | 'pentagon'
  | 'star';

export interface InkToolConfig {
  activeTool: InkActiveTool;
  rulerEnabled?: boolean;
  ballpoint: { widthMm: number; opacity: number; color: string };
  highlighter: { widthMm: number; opacity: number; color: string; straightLine: boolean };
  shape: { kind: InkShapeKind; widthMm: number; opacity: number; color: string };
  eraser: { mode: EraserMode; radiusPx: number };
}

export const DEFAULT_INK_TOOL_CONFIG: InkToolConfig = {
  activeTool: 'pointer',
  rulerEnabled: false,
  ballpoint: { widthMm: 0.6, opacity: 1.0, color: INK_DEFAULTS.ballpoint },
  highlighter: { widthMm: 6, opacity: 0.4, color: INK_DEFAULTS.highlighter, straightLine: false },
  shape: { kind: 'arrow', widthMm: 0.8, opacity: 1.0, color: INK_DEFAULTS.shape },
  eraser: { mode: 'stroke', radiusPx: 18 },
};

export const BALLPOINT_WIDTHS = [0.3, 0.5, 0.7, 1.0, 1.4, 2.0, 2.8];
export const HIGHLIGHT_WIDTHS = [3, 4.5, 6, 8, 10, 12];
export const SHAPE_WIDTHS = [0.4, 0.6, 0.8, 1.2, 1.8, 2.5];
