/**
 * Public entry point for the ink annotation studio.
 * The implementation lives in focused modules under `./ink/`:
 * types/defaults, toolbar + per-tool popovers, SVG overlay + drawing hook,
 * stroke rendering, shape rendering, geometry and eraser helpers.
 */
export type { EraserMode, InkActiveTool, InkShapeKind, InkToolConfig } from './ink/inkTypes';
export { DEFAULT_INK_TOOL_CONFIG } from './ink/inkTypes';
export { InkAnnotationToolbar } from './ink/InkToolbar';
export { InkSvgOverlay } from './ink/InkSvgOverlay';
