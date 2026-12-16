/**
 * JSXGraph engine + SVG/PNG export for the math board.
 *
 * This module statically imports JSXGraph; only the lazy MathBoardView /
 * MathBoardCanvas chunk (and the embed chunk) may import it — never the store
 * or other main-bundle modules.
 */
import * as JXG from 'jsxgraph';
import type {
  MathBoardCircle,
  MathBoardFunction,
  MathBoardLinearObject,
  MathBoardMeasure,
  MathBoardObject,
  MathBoardPoint,
  MathBoardPolygon,
  MathBoardSlider,
  MathBoardSpec,
  MathBoardViewport,
} from '@/types/mathboard';
import { analyzeMathBoardDependencies, normalizeMathBoard } from './spec';
import {
  compileNumericExpression,
  expressionError,
  formatMathNumber,
  roundMathCoordinate,
  sanitizeFunctionInput,
} from './expr';
import { readMathBoardTheme, type MathBoardTheme } from './theme';
import {
  MATHBOARD_POINT_EXACT_RADIUS,
  MATHBOARD_POINT_HIT_RADIUS,
  MATHBOARD_POINT_SNAP_RADIUS,
  mathBoardSnapStep,
  roundMathBoardSnapValue,
  snapMathBoardToGrid,
} from './snap';

/* eslint-disable @typescript-eslint/no-explicit-any */
type JxgBoard = any;
type JxgElement = any;

export type MathBoardTool =
  | 'select'
  | 'point'
  | 'segment'
  | 'line'
  | 'ray'
  | 'vector'
  | 'circle'
  | 'polygon';

export interface MathBoardWarning {
  objectId?: string;
  message: string;
}

export interface MathBoardSnapPreview {
  /** Snapped world coordinates that a click would use. */
  x: number;
  y: number;
  kind: 'point' | 'grid';
  pointId: string | null;
  /** Target position in browser client coordinates (for an overlay). */
  clientX: number;
  clientY: number;
}

export interface MathBoardMountOptions {
  spec: MathBoardSpec;
  onChange?: (nextSpec: MathBoardSpec) => void;
  onSelect?: (objectId: string | null) => void;
  onWarnings?: (warnings: MathBoardWarning[]) => void;
  onSurfaceClick?: (x: number, y: number) => void;
  interactive?: boolean;
  selectedId?: string | null;
  focusObjectId?: string | null;
  tool?: MathBoardTool;
  onReady?: (handle: MathBoardHandle) => void;
  /** Snap free-point drags to the adaptive math grid (default true). */
  snapEnabled?: boolean;
}

export interface MathBoardHandle {
  getBoard: () => JxgBoard | null;
  getBoardElement: () => HTMLElement | null;
  getSpec: () => MathBoardSpec;
  getWarnings: () => MathBoardWarning[];
  setSpec: (spec: MathBoardSpec) => void;
  setSelected: (id: string | null) => void;
  setFocus: (id: string | null) => void;
  setInteractive: (interactive: boolean) => void;
  setSnapEnabled: (enabled: boolean) => void;
  setTool: (tool: MathBoardTool) => void;
  zoomReset: () => void;
  zoomBy: (factor: number) => void;
  zoomFit: () => void;
  /** Nearest visible point id to user-space (x, y), within a normalized tolerance. */
  findNearestPointId: (x: number, y: number, threshold?: number) => string | null;
  /** Object id under the browser viewport point (used by the 2D context menu). */
  getObjectIdAtClientPoint: (clientX: number, clientY: number) => string | null;
  /** Preview of where a click/drag would snap at the browser viewport point. */
  getSnapPreviewAtClientPoint: (
    clientX: number,
    clientY: number,
    options?: { ignoreNearPoint?: boolean },
  ) => MathBoardSnapPreview | null;
  exportSvg: () => string;
  exportPng: (scale?: number) => Promise<string>;
  destroy: () => void;
}

const SURFACE_ATTR = 'data-mathboard-surface';
const MIN_ZOOM_SPAN = 0.05;
const MAX_BBOX_SPAN = 200000;

let boardCounter = 0;

function readSlidersScope(sliderEls: Map<string, JxgElement>): Record<string, number> {
  const scope: Record<string, number> = {};
  for (const [name, el] of sliderEls) {
    try {
      const raw = typeof el.Value === 'function' ? el.Value() : el?.Value;
      const value = typeof raw === 'number' ? raw : Number(raw);
      if (Number.isFinite(value)) scope[name] = value;
    } catch {
      // ignore broken slider
    }
  }
  return scope;
}

function stepToPrecision(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 2;
  const text = String(step);
  if (text.includes('e-')) return Math.min(8, Number(text.split('e-')[1]) + 2);
  const idx = text.indexOf('.');
  return idx >= 0 ? Math.min(6, Math.max(0, text.length - idx - 1)) : 0;
}

function snapToStep(value: number, min: number, max: number, step: number): number {
  if (!Number.isFinite(value)) return min;
  const safeStep = step > 0 ? step : 0.1;
  const snapped = min + Math.round((value - min) / safeStep) * safeStep;
  const digits = stepToPrecision(safeStep) + 2;
  return Number(Math.min(max, Math.max(min, snapped)).toFixed(Math.min(8, digits)));
}

function viewportFromBoard(board: JxgBoard, base: MathBoardViewport): MathBoardViewport {
  try {
    const bb = board.getBoundingBox(); // [xMin, yMax, xMax, yMin]
    const [xMin, yMax, xMax, yMin] = bb as number[];
    if ([xMin, yMax, xMax, yMin].every((n) => Number.isFinite(n)) && xMax - xMin > MIN_ZOOM_SPAN && yMax - yMin > MIN_ZOOM_SPAN) {
      return { xMin, xMax, yMin, yMax, showGrid: base.showGrid, showAxes: base.showAxes };
    }
  } catch {
    // ignore
  }
  return {
    xMin: base.xMin, xMax: base.xMax, yMin: base.yMin, yMax: base.yMax,
    showGrid: base.showGrid, showAxes: base.showAxes,
  };
}

function sameRanges(a: MathBoardViewport, b: MathBoardViewport): boolean {
  const eps = 1e-7 * Math.max(1, Math.abs(a.xMax - a.xMin), Math.abs(a.yMax - a.yMin));
  return (
    Math.abs(a.xMin - b.xMin) <= eps && Math.abs(a.xMax - b.xMax) <= eps &&
    Math.abs(a.yMin - b.yMin) <= eps && Math.abs(a.yMax - b.yMax) <= eps
  );
}

function usesAnyName(sources: Array<string | number | undefined>, names: Set<string>): boolean {
  for (const src of sources) {
    if (typeof src !== 'string') continue;
    for (const name of names) {
      if (new RegExp(`(^|[^A-Za-z0-9_])${name}([^A-Za-z0-9_]|$)`).test(src)) return true;
    }
  }
  return false;
}

function isFreeDraggablePoint(obj: MathBoardObject, sliderNames: Set<string>): obj is MathBoardPoint {
  return (
    obj.kind === 'point' &&
    !obj.construct &&
    obj.fixed !== true &&
    obj.x !== undefined &&
    obj.y !== undefined &&
    !usesAnyName([obj.x, obj.y], sliderNames)
  );
}

export class MathBoardEngine implements MathBoardHandle {
  private host: HTMLElement;
  private boardEl: HTMLDivElement;
  private board: JxgBoard = null;
  private opts: MathBoardMountOptions;
  private spec: MathBoardSpec;
  private theme: MathBoardTheme;
  private interactive: boolean;
  private tool: MathBoardTool;
  private selectedId: string | null;
  private focusId: string | null;
  private snapEnabled: boolean;
  private structuralKey = '';
  private elements = new Map<string, JxgElement>();
  private sliderEls = new Map<string, JxgElement>();
  private warnings: MathBoardWarning[] = [];
  private lastAppliedViewport: MathBoardViewport | null = null;
  private applyingBounds = false;
  private applyingValue = false;
  private destroyed = false;
  private dragDirty = new Set<string>();
  private viewportTimer: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private resizeTimer: number | null = null;
  private pointerUpTimer: number | null = null;
  /**
   * Defer the drag commit until after JSXGraph's own pointer-up processing
   * (sliders fire `moveOnUp` drag events there). Committing synchronously in
   * the capture phase used to leave a stale dirty flag that later re-wrote the
   * old slider value and swallowed the next undo.
   */
  private handlePointerUp = () => {
    if (this.pointerUpTimer !== null) window.clearTimeout(this.pointerUpTimer);
    this.pointerUpTimer = window.setTimeout(() => {
      this.pointerUpTimer = null;
      this.flushDrags();
    }, 0);
  };
  private handleBoundingBox = () => this.onBoardBoundingBox();
  private themeObserver: MutationObserver | null = null;

  constructor(host: HTMLElement, opts: MathBoardMountOptions) {
    this.host = host;
    this.opts = opts;
    this.spec = opts.spec;
    this.interactive = opts.interactive !== false;
    this.tool = opts.tool ?? 'select';
    this.selectedId = opts.selectedId ?? null;
    this.focusId = opts.focusObjectId ?? null;
    this.snapEnabled = opts.snapEnabled !== false;
    this.theme = readMathBoardTheme(host);
    boardCounter += 1;
    this.boardEl = document.createElement('div');
    this.boardEl.id = `mbx-${Date.now().toString(36)}-${boardCounter}`;
    this.boardEl.setAttribute(SURFACE_ATTR, '');
    this.boardEl.className = 'jxgbox';
    this.boardEl.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none;';
    host.appendChild(this.boardEl);
    this.buildBoard(true);
    this.observeSize();
    try {
      this.themeObserver = new MutationObserver(() => {
        if (this.destroyed) return;
        const next = readMathBoardTheme(this.host);
        if (next.background !== this.theme.background || next.primary !== this.theme.primary || next.text !== this.theme.text) {
          this.theme = next;
          this.rebuild();
        }
      });
      this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
    } catch {
      this.themeObserver = null;
    }
    this.opts.onReady?.(this);
  }

  // ---------------------------------------------------------------------
  // Public handle API
  // ---------------------------------------------------------------------

  getBoard = (): JxgBoard | null => this.board;
  getBoardElement = (): HTMLElement | null => this.boardEl;
  getSpec = (): MathBoardSpec => this.spec;
  getWarnings = (): MathBoardWarning[] => this.warnings;

  setSpec = (spec: MathBoardSpec): void => {
    if (this.destroyed) return;
    const nextKey = this.computeStructuralKey(spec);
    if (nextKey !== this.structuralKey) {
      this.spec = spec;
      this.rebuild();
      return;
    }
    const prevViewport = this.spec.viewport;
    this.spec = spec;
    this.syncLiveValues();
    if (spec.viewport && (!prevViewport || !sameRanges(spec.viewport, prevViewport) || spec.viewport.showGrid !== prevViewport.showGrid || spec.viewport.showAxes !== prevViewport.showAxes)) {
      this.applySpecViewport();
    }
  };

  setSelected = (id: string | null): void => {
    if (this.selectedId === id) return;
    this.selectedId = id;
    this.refreshEmphasis();
  };

  setFocus = (id: string | null): void => {
    if (this.focusId === id) return;
    this.focusId = id;
    this.refreshEmphasis();
  };

  setInteractive = (value: boolean): void => {
    if (this.interactive === value) return;
    this.interactive = value;
    this.opts.interactive = value;
    this.rebuild();
  };

  setSnapEnabled = (enabled: boolean): void => {
    this.snapEnabled = enabled !== false;
    this.opts.snapEnabled = this.snapEnabled;
  };

  setTool = (tool: MathBoardTool): void => {
    if (this.tool === tool) return;
    this.tool = tool;
    this.opts.tool = tool;
    this.rebuild();
  };

  setSurfaceClick = (fn: ((x: number, y: number) => void) | undefined): void => {
    this.opts.onSurfaceClick = fn;
  };

  zoomReset = (): void => this.applySpecViewport(true);

  getObjectIdAtClientPoint = (clientX: number, clientY: number): string | null => {
    if (!this.board || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
    try {
      // Points win over polygons/lines under the same pixel (they are the
      // smallest target and dragging them is the common right-click intent).
      const coords = this.board.getUsrCoordsOfMouse?.({ clientX, clientY }) as number[] | undefined;
      if (Array.isArray(coords)) {
        const px = Number(coords[0]);
        const py = Number(coords[1]);
        if (Number.isFinite(px) && Number.isFinite(py)) {
          const nearestPoint = this.findNearestPointId(px, py, MATHBOARD_POINT_HIT_RADIUS);
          if (nearestPoint) return nearestPoint;
        }
      }
      const hits = this.board.getAllObjectsUnderMouse?.({ clientX, clientY }) as JxgElement[] | undefined;
      if (!Array.isArray(hits)) return null;
      for (let i = hits.length - 1; i >= 0; i -= 1) {
        const hit = hits[i];
        for (const [id, el] of this.elements) {
          if (!el) continue;
          if (el === hit || el?.glider === hit || el?.rendNode === hit) return id;
        }
      }
    } catch { /* hover hit-testing must never break right-click */ }
    return null;
  };

  getSnapPreviewAtClientPoint = (
    clientX: number,
    clientY: number,
    options?: { ignoreNearPoint?: boolean },
  ): MathBoardSnapPreview | null => {
    if (!this.board || !this.interactive || this.destroyed) return null;
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
    try {
      const coords = this.board.getUsrCoordsOfMouse?.({ clientX, clientY }) as number[] | undefined;
      const x = Array.isArray(coords) ? Number(coords[0]) : NaN;
      const y = Array.isArray(coords) ? Number(coords[1]) : NaN;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      // With snapping turned off the board must behave like free placement:
      // no existing-point magnet and no grid snap (so no highlighted target).
      if (!this.snapEnabled) return null;
      const nearest = options?.ignoreNearPoint ? null : this.findNearestPointId(x, y);
      let targetX = x;
      let targetY = y;
      let pointId: string | null = null;
      if (nearest) {
        const el = this.elements.get(nearest);
        try {
          const px = Number(el?.X?.());
          const py = Number(el?.Y?.());
          if (Number.isFinite(px) && Number.isFinite(py)) {
            targetX = px;
            targetY = py;
            pointId = nearest;
          }
        } catch { /* fall through to grid */ }
      }
      if (!pointId) {
        const grid = snapMathBoardToGrid(x, y, viewportFromBoard(this.board, this.spec.viewport));
        targetX = grid.x;
        targetY = grid.y;
        // A grid target can land exactly on an existing point (e.g. an existing
        // point sitting on a grid intersection); report that point so the
        // highlight, click, and right-click menu all target the same object.
        if (!options?.ignoreNearPoint) {
          const exactPoint = this.findNearestPointId(targetX, targetY, MATHBOARD_POINT_EXACT_RADIUS);
          if (exactPoint) {
            const el = this.elements.get(exactPoint);
            try {
              const px = Number(el?.X?.());
              const py = Number(el?.Y?.());
              if (Number.isFinite(px) && Number.isFinite(py)) {
                targetX = px;
                targetY = py;
                pointId = exactPoint;
              }
            } catch { /* keep grid target */ }
          }
        }
      }
      const rect = this.boardEl.getBoundingClientRect();
      const vp = viewportFromBoard(this.board, this.spec.viewport);
      if (rect.width <= 0 || rect.height <= 0 || vp.xMax === vp.xMin || vp.yMax === vp.yMin) return null;
      return {
        x: targetX,
        y: targetY,
        kind: pointId ? 'point' : 'grid',
        pointId,
        clientX: rect.left + ((targetX - vp.xMin) / (vp.xMax - vp.xMin)) * rect.width,
        clientY: rect.top + ((vp.yMax - targetY) / (vp.yMax - vp.yMin)) * rect.height,
      };
    } catch {
      return null;
    }
  };

  zoomBy = (factor: number): void => {
    if (!this.board || !Number.isFinite(factor) || factor <= 0) return;
    const current = viewportFromBoard(this.board, this.spec.viewport);
    const cx = (current.xMin + current.xMax) / 2;
    const cy = (current.yMin + current.yMax) / 2;
    const halfX = ((current.xMax - current.xMin) / 2) * factor;
    const halfY = ((current.yMax - current.yMin) / 2) * factor;
    if (!Number.isFinite(halfX) || !Number.isFinite(halfY) || halfX < MIN_ZOOM_SPAN / 2 || halfX > MAX_BBOX_SPAN) return;
    this.setBoardBoundingBox({ ...current, xMin: cx - halfX, xMax: cx + halfX, yMin: cy - halfY, yMax: cy + halfY });
  };

  zoomFit = (): void => {
    if (!this.board) return;
    const { xs, ys } = this.collectFitSamples();
    if (xs.length === 0 || ys.length === 0) {
      this.applySpecViewport(true);
      return;
    }
    let xMin = Math.min(...xs), xMax = Math.max(...xs), yMin = Math.min(...ys), yMax = Math.max(...ys);
    if (xMax - xMin < 0.5) { xMin -= 0.5; xMax += 0.5; }
    if (yMax - yMin < 0.5) { yMin -= 0.5; yMax += 0.5; }
    const width = Math.max(1, this.boardEl.clientWidth);
    const height = Math.max(1, this.boardEl.clientHeight);
    const aspect = width / height;
    let xRange = (xMax - xMin) * 1.3;
    let yRange = (yMax - yMin) * 1.3;
    if (xRange / yRange < aspect) xRange = yRange * aspect;
    else yRange = xRange / aspect;
    const cx = (xMin + xMax) / 2;
    const cy = (yMin + yMax) / 2;
    const viewport: MathBoardViewport = {
      ...this.spec.viewport,
      xMin: cx - xRange / 2, xMax: cx + xRange / 2, yMin: cy - yRange / 2, yMax: cy + yRange / 2,
    };
    this.spec = { ...this.spec, viewport };
    this.lastAppliedViewport = viewport;
    this.setBoardBoundingBox(viewport);
    this.opts.onChange?.(this.spec);
  };

  findNearestPointId = (x: number, y: number, threshold = MATHBOARD_POINT_SNAP_RADIUS): string | null => {
    if (!this.board) return null;
    const vp = viewportFromBoard(this.board, this.spec.viewport);
    const rx = Math.max(1e-6, vp.xMax - vp.xMin);
    const ry = Math.max(1e-6, vp.yMax - vp.yMin);
    let best: string | null = null;
    let bestD = threshold;
    for (const obj of this.spec.objects) {
      if (obj.kind !== 'point' || obj.hidden) continue;
      const el = this.elements.get(obj.id);
      if (!el) continue;
      try {
        const ex = Number(el.X()), ey = Number(el.Y());
        if (!Number.isFinite(ex) || !Number.isFinite(ey)) continue;
        const d = Math.hypot((ex - x) / rx, (ey - y) / ry);
        if (d <= bestD) { bestD = d; best = obj.id; }
      } catch { /* ignore */ }
    }
    return best;
  };

  exportSvg = (): string => serializeBoardSvg(this.boardEl);

  exportPng = async (scale = 2): Promise<string> => {
    const svg = this.exportSvg();
    return renderSvgToPngDataUrl(svg, this.boardEl, scale);
  };

  destroy = (): void => {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.viewportTimer !== null) window.clearTimeout(this.viewportTimer);
    if (this.resizeTimer !== null) window.clearTimeout(this.resizeTimer);
    if (this.pointerUpTimer !== null) window.clearTimeout(this.pointerUpTimer);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.themeObserver?.disconnect();
    this.themeObserver = null;
    this.detachPointerListener();
    this.freeBoard();
    try { this.boardEl.remove(); } catch { /* ignore */ }
    this.elements.clear();
    this.sliderEls.clear();
    this.dragDirty.clear();
  };

  // ---------------------------------------------------------------------
  // Board lifecycle
  // ---------------------------------------------------------------------

  private freeBoard(): void {
    const board = this.board;
    this.board = null;
    if (!board) return;
    try {
      board.removeEventHandlers?.();
    } catch { /* ignore */ }
    try {
      (JXG.JSXGraph as any).freeBoard?.(board);
    } catch { /* ignore */ }
    try {
      if (this.boardEl.firstChild) this.boardEl.innerHTML = '';
    } catch { /* ignore */ }
  }

  private attachPointerListener(): void {
    try {
      window.addEventListener('pointerup', this.handlePointerUp);
      window.addEventListener('mouseup', this.handlePointerUp);
      window.addEventListener('touchend', this.handlePointerUp);
      window.addEventListener('pointercancel', this.handlePointerUp);
    } catch { /* ignore */ }
  }

  private detachPointerListener(): void {
    try {
      window.removeEventListener('pointerup', this.handlePointerUp);
      window.removeEventListener('mouseup', this.handlePointerUp);
      window.removeEventListener('touchend', this.handlePointerUp);
      window.removeEventListener('pointercancel', this.handlePointerUp);
    } catch { /* ignore */ }
  }

  private observeSize(): void {
    if (typeof ResizeObserver === 'undefined') return;
    try {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.destroyed || !this.board) return;
        if (this.resizeTimer !== null) window.clearTimeout(this.resizeTimer);
        this.resizeTimer = window.setTimeout(() => {
          this.resizeTimer = null;
          if (this.destroyed || !this.board) return;
          const w = this.boardEl.clientWidth;
          const h = this.boardEl.clientHeight;
          if (w > 0 && h > 0) {
            try {
              this.board.resizeContainer(w, h, true, true);
              this.board.update?.();
            } catch { /* ignore */ }
          }
        }, 80);
      });
      this.resizeObserver.observe(this.boardEl);
    } catch {
      this.resizeObserver = null;
    }
  }

  private computeStructuralKey(spec: MathBoardSpec): string {
    const sliderNames = new Set(spec.objects.filter((o): o is MathBoardSlider => o.kind === 'slider').map((o) => o.name));
    const objects = spec.objects.map((o) => {
      if (o.kind === 'slider') return { ...o, value: 0 };
      if (isFreeDraggablePoint(o, sliderNames)) return { ...o, x: '#', y: '#' };
      return o;
    });
    return JSON.stringify({
      objects,
      showGrid: spec.viewport.showGrid,
      showAxes: spec.viewport.showAxes,
      interactive: this.interactive,
      tool: this.tool,
      theme: this.theme.primary + '|' + this.theme.background + '|' + this.theme.text,
    });
  }

  private rebuild(): void {
    if (this.destroyed) return;
    let preserved: MathBoardViewport | null = null;
    if (this.board) preserved = viewportFromBoard(this.board, this.spec.viewport);
    this.boardEl.querySelectorAll('svg').forEach((n) => n.remove());
    this.freeBoard();
    this.structuralKey = this.computeStructuralKey(this.spec);
    this.buildBoard(false, preserved);
  }

  private buildBoard(initial: boolean, preserved?: MathBoardViewport | null): void {
    this.elements.clear();
    this.sliderEls.clear();
    this.warnings = [];
    this.dragDirty.clear();
    this.detachPointerListener();
    const vp = preserved ?? this.spec.viewport;
    this.lastAppliedViewport = { ...vp };
    const { showGrid, showAxes } = this.spec.viewport;
    const theme = this.theme;
    const axisStyle = {
      strokeColor: theme.axis,
      strokeWidth: 1,
      highlight: false,
      ticks: { strokeColor: theme.axis, label: { strokeColor: theme.muted, fontSize: 11 } },
    };
    let board: JxgBoard = null;
    try {
      const boardOptions: Record<string, unknown> = {
        boundingbox: [vp.xMin, vp.yMax, vp.xMax, vp.yMin],
        keepAspectRatio: false,
        showCopyright: false,
        showNavigation: false,
        showInfobox: false,
        showClearTraces: false,
        axis: showAxes,
        grid: showGrid ? { strokeColor: theme.grid, strokeWidth: 1, highlight: false } : false,
        pan: { enabled: this.interactive && this.tool === 'select', needShift: false, needTwoFingers: false },
        zoom: { enabled: this.interactive, wheel: this.interactive, needShift: false, pinch: this.interactive, factorX: 1.2, factorY: 1.2 },
        resize: { enabled: false, throttle: 120 },
        backgroundColor: theme.background,
      };
      if (showAxes) {
        boardOptions.defaultAxes = {
          x: axisStyle,
          y: { ...axisStyle, ticks: { ...axisStyle.ticks, label: { ...axisStyle.ticks.label } } },
        };
      }
      board = (JXG.JSXGraph as any).initBoard(this.boardEl.id, boardOptions);
    } catch (err) {
      this.pushWarning(undefined, `画板初始化失败：${err instanceof Error ? err.message : String(err)}`);
      this.board = null;
      this.opts.onWarnings?.(this.warnings);
      return;
    }
    this.board = board;
    this.applyingBounds = true;
    try {
      (JXG.Options as any).infobox = { ...(JXG.Options as any).infobox, showInfobox: false };
    } catch { /* ignore */ }
    this.applyingBounds = false;
    try {
      board.on('boundingbox', this.handleBoundingBox);
      board.on('down', (e: any) => this.handleBoardDown(e));
    } catch { /* ignore */ }
    if (this.interactive) this.attachPointerListener();

    const deps = analyzeMathBoardDependencies(this.spec);
    for (const obj of deps.order) {
      try {
        this.buildObject(obj);
      } catch (err) {
        this.pushWarning(obj.id, `无法绘制 ${obj.label || obj.id}：${err instanceof Error ? err.message : String(err)}`);
      }
    }
    this.refreshEmphasis();
    this.opts.onWarnings?.(this.warnings);
    if (initial) this.syncLiveValues();
    try { board.update?.(); } catch { /* ignore */ }
  }

  private pushWarning(objectId: string | undefined, message: string): void {
    this.warnings.push({ ...(objectId ? { objectId } : {}), message });
  }

  // ---------------------------------------------------------------------
  // Object building
  // ---------------------------------------------------------------------

  private maybeOnSelect(el: JxgElement, id: string): void {
    if (!el || typeof el.on !== 'function') return;
    try {
      el.on('down', () => {
        if (!this.interactive || this.tool !== 'select') return;
        this.opts.onSelect?.(id);
      });
    } catch { /* ignore */ }
  }

  private pointAttrs(obj: MathBoardObject, color: string, draggable: boolean): Record<string, unknown> {
    const label = obj.label?.trim() || '';
    return {
      size: 4,
      fillColor: color,
      strokeColor: this.theme.background,
      strokeWidth: 2,
      highlightFillColor: color,
      highlightStrokeColor: this.theme.background,
      highlightStrokeWidth: 2.5,
      name: label,
      withLabel: Boolean(label),
      label: { fontSize: 13, strokeColor: this.theme.text, highlightStrokeColor: this.theme.text, offset: [8, 8], ...(obj.label ? { position: 'rt' } : {}) },
      showInfobox: false,
      fixed: !draggable,
      visible: obj.hidden !== true,
      highlight: this.interactive && this.tool === 'select',
    };
  }

  private lineAttrs(obj: MathBoardObject, color: string, defaultWidth = 2.5): Record<string, unknown> {
    const label = obj.label?.trim() || '';
    const strokeWidth = 'strokeWidth' in obj && typeof obj.strokeWidth === 'number' ? obj.strokeWidth : defaultWidth;
    const dashed = 'dashed' in obj && obj.dashed === true;
    return {
      strokeColor: color,
      strokeWidth,
      highlightStrokeColor: color,
      highlightStrokeWidth: strokeWidth + 1,
      dash: dashed ? 2 : 0,
      fixed: true,
      name: label,
      withLabel: Boolean(label),
      label: { fontSize: 13, strokeColor: this.theme.text, highlightStrokeColor: this.theme.text },
      showInfobox: false,
      visible: obj.hidden !== true,
      highlight: this.interactive && this.tool === 'select',
    };
  }

  private liveScope(): Record<string, number> {
    return readSlidersScope(this.sliderEls);
  }

  private getPointEl(id: string | undefined): JxgElement | undefined {
    if (!id) return undefined;
    const obj = this.spec.objects.find((o) => o.id === id);
    if (!obj || obj.kind !== 'point') return undefined;
    return this.elements.get(id);
  }

  private getAnyEl(id: string | undefined): JxgElement | undefined {
    if (!id) return undefined;
    return this.elements.get(id);
  }

  private buildObject(obj: MathBoardObject): void {
    const color = this.theme.semantic[obj.color ?? 'primary'] ?? this.theme.primary;
    switch (obj.kind) {
      case 'slider': { this.buildSlider(obj, color); break; }
      case 'point': { this.buildPoint(obj, color); break; }
      case 'segment':
      case 'line':
      case 'ray':
      case 'vector': { this.buildLinear(obj, color); break; }
      case 'circle': { this.buildCircle(obj, color); break; }
      case 'polygon': { this.buildPolygon(obj, color); break; }
      case 'function': { this.buildFunction(obj, color); break; }
      case 'angle': { this.buildAngle(obj, color); break; }
      case 'measure': { this.buildMeasure(obj, color); break; }
      default: break;
    }
  }

  private buildSlider(obj: MathBoardSlider, color: string): void {
    const board = this.board;
    const vp = this.spec.viewport;
    const index = Math.max(0, this.spec.objects.filter((o) => o.kind === 'slider').findIndex((o) => o.id === obj.id));
    const x = Number.isFinite(obj.x) ? Number(obj.x) : vp.xMin + Math.min(1, (vp.xMax - vp.xMin) * 0.08) + 0.6;
    const y = Number.isFinite(obj.y) ? Number(obj.y) : vp.yMin + 0.9 + index * 0.85;
    const width = Math.min(2.4, Math.max(0.8, (vp.xMax - vp.xMin) * 0.22));
    const attrs = {
      name: obj.label?.trim() || obj.name,
      withLabel: true,
      snapWidth: obj.step > 0 ? obj.step : 0.1,
      precision: stepToPrecision(obj.step),
      strokeColor: color,
      fillColor: color,
      highlightStrokeColor: color,
      highlightFillColor: color,
      fixed: !this.interactive || obj.hidden === true || this.tool !== 'select',
      visible: obj.hidden !== true,
      showInfobox: false,
      highlight: this.interactive && this.tool === 'select',
      label: { fontSize: 13, strokeColor: this.theme.text, highlightStrokeColor: this.theme.text },
    };
    const el = board.create('slider', [[x, y], [x + width, y], [obj.min, obj.value, obj.max]], attrs);
    this.elements.set(obj.id, el);
    this.sliderEls.set(obj.name, el);
    if (typeof el.on === 'function') {
      el.on('drag', () => {
        if (this.applyingValue || !this.interactive || this.tool !== 'select') return;
        this.dragDirty.add(obj.id);
      });
      el.on('down', () => {
        if (this.interactive && this.tool === 'select') this.opts.onSelect?.(obj.id);
      });
      // The draggable part is the glider; attach the same handlers defensively.
      const glider = el?.subs?.glider ?? el?.subs?.point3 ?? el?.slides?.[0]?.subs?.glider;
      if (glider && glider !== el && typeof glider.on === 'function') {
        glider.on('drag', () => {
          if (this.applyingValue || !this.interactive || this.tool !== 'select') return;
          this.dragDirty.add(obj.id);
        });
        glider.on('down', () => {
          if (this.interactive && this.tool === 'select') this.opts.onSelect?.(obj.id);
        });
      }
    }
    if (obj.hidden) return;
  }

  private buildPoint(obj: MathBoardPoint, color: string): void {
    const board = this.board;
    const label = obj.label?.trim() || '';
    if (obj.construct) {
      const attrs = { ...this.pointAttrs(obj, color, false), fixed: true };
      const c = obj.construct;
      let el: JxgElement;
      if (c.type === 'midpoint') {
        const a = this.getPointEl(c.a), b = this.getPointEl(c.b);
        if (!a || !b) throw new Error('中点引用的点不存在');
        el = board.create('midpoint', [a, b], attrs);
      } else if (c.type === 'intersection') {
        const a = this.getAnyEl(c.a), b = this.getAnyEl(c.b);
        if (!a || !b) throw new Error('交点引用的对象不存在');
        el = board.create('intersection', [a, b, Math.max(0, Math.round(c.index ?? 0))], attrs);
      } else if (c.type === 'perpendicularFoot') {
        const p = this.getPointEl(c.point); const l = this.getAnyEl(c.line);
        if (!p || !l) throw new Error('垂足引用的点或线不存在');
        el = board.create('orthogonalprojection', [p, l], attrs);
      } else if (c.type === 'circumcenter') {
        const a = this.getPointEl(c.a), b = this.getPointEl(c.b), cc = this.getPointEl(c.c);
        if (!a || !b || !cc) throw new Error('外心引用的点不存在');
        el = board.create('circumcenter', [a, b, cc], attrs);
      } else {
        throw new Error('未知的构造类型');
      }
      this.elements.set(obj.id, el);
      this.maybeOnSelect(el, obj.id);
      return;
    }
    const fx = compileNumericExpression(obj.x);
    const fy = compileNumericExpression(obj.y);
    if (!fx || !fy) {
      this.pushWarning(obj.id, `点 ${label || obj.id} 的坐标表达式无效，已跳过`);
      return;
    }
    const sliderNames = new Set(Array.from(this.sliderEls.keys()));
    const draggable = this.interactive && obj.fixed !== true && !usesAnyName([obj.x, obj.y], sliderNames) && this.tool === 'select';
    if (draggable) {
      const scope = this.liveScope();
      const xVal = fx(scope), yVal = fy(scope);
      if (xVal === null || yVal === null) {
        this.pushWarning(obj.id, `点 ${label || obj.id} 的坐标无法求值，已跳过`);
        return;
      }
      const el = board.create('point', [xVal, yVal], this.pointAttrs(obj, color, true));
      this.elements.set(obj.id, el);
      this.maybeOnSelect(el, obj.id);
      el.on('drag', () => {
        if (!this.interactive) return;
        this.dragDirty.add(obj.id);
      });
      return;
    }
    const el = board.create('point', [
      () => fx(this.liveScope()) ?? NaN,
      () => fy(this.liveScope()) ?? NaN,
    ], this.pointAttrs(obj, color, false));
    this.elements.set(obj.id, el);
    this.maybeOnSelect(el, obj.id);
  }

  private buildLinear(obj: MathBoardLinearObject, color: string): void {
    const board = this.board;
    const attrs = this.lineAttrs(obj, color);
    let el: JxgElement;
    if (obj.kind === 'line' && obj.construct) {
      const c = obj.construct;
      if (c.type === 'parallel') {
        const p = this.getPointEl(c.through), l = this.getAnyEl(c.line);
        if (!p || !l) throw new Error('平行线引用的点或线不存在');
        el = board.create('parallel', [p, l], attrs);
      } else if (c.type === 'perpendicular') {
        const p = this.getPointEl(c.through), l = this.getAnyEl(c.line);
        if (!p || !l) throw new Error('垂线引用的点或线不存在');
        el = board.create('perpendicular', [p, l], attrs);
      } else if (c.type === 'perpendicularBisector') {
        const a = this.getPointEl(c.a), b = this.getPointEl(c.b);
        if (!a || !b) throw new Error('中垂线引用的点不存在');
        const base = board.create('line', [a, b], { visible: false, withLabel: false, highlight: false, fixed: true });
        const mid = board.create('midpoint', [a, b], { visible: false, withLabel: false, highlight: false, fixed: true, name: '' });
        el = board.create('perpendicular', [mid, base], attrs);
      } else if (c.type === 'angleBisector') {
        const p1 = this.getPointEl(c.from), p2 = this.getPointEl(c.vertex), p3 = this.getPointEl(c.to);
        if (!p1 || !p2 || !p3) throw new Error('角平分线引用的点不存在');
        el = board.create('bisector', [p1, p2, p3], attrs);
      } else {
        throw new Error('未知的直线构造');
      }
    } else {
      const p1 = this.getPointEl(obj.from), p2 = this.getPointEl(obj.to);
      if (!p1 || !p2) throw new Error('起点或终点不存在');
      if (obj.kind === 'segment') el = board.create('segment', [p1, p2], attrs);
      else if (obj.kind === 'vector') el = board.create('arrow', [p1, p2], attrs);
      else if (obj.kind === 'ray') el = board.create('line', [p1, p2], { ...attrs, straightFirst: false, straightLast: true });
      else el = board.create('line', [p1, p2], attrs);
    }
    this.elements.set(obj.id, el);
    this.maybeOnSelect(el, obj.id);
    if (obj.showValue && obj.hidden !== true && (obj.kind === 'segment' || obj.kind === 'vector')) {
      const p1 = this.getPointEl(obj.from), p2 = this.getPointEl(obj.to);
      if (p1 && p2) {
        this.addValueText(
          obj.id,
          () => {
            const dx = p2.X() - p1.X(), dy = p2.Y() - p1.Y();
            return `长度 = ${formatMathNumber(Math.sqrt(dx * dx + dy * dy))}`;
          },
          () => (p1.X() + p2.X()) / 2,
          () => (p1.Y() + p2.Y()) / 2 + 0.28,
          color,
          true,
        );
      }
    }
  }

  private buildCircle(obj: MathBoardCircle, color: string): void {
    const board = this.board;
    const center = this.getPointEl(obj.center);
    if (!center) throw new Error('圆心不存在');
    const attrs = {
      ...this.lineAttrs(obj, color, 2.5),
      fillColor: color,
      fillOpacity: 0,
      highlightFillOpacity: 0,
    };
    let el: JxgElement;
    if (obj.through) {
      const through = this.getPointEl(obj.through);
      if (!through) throw new Error('圆上的点不存在');
      el = board.create('circle', [center, through], attrs);
    } else {
      const fr = compileNumericExpression(obj.radius);
      if (!fr) throw new Error('半径表达式无效');
      const initial = fr(this.liveScope());
      if (initial === null || !Number.isFinite(initial)) throw new Error('半径无法求值');
      el = board.create('circle', [center, () => {
        const v = fr(this.liveScope());
        return v === null ? NaN : Math.abs(v);
      }], attrs);
    }
    this.elements.set(obj.id, el);
    this.maybeOnSelect(el, obj.id);
    if (obj.showValue && obj.hidden !== true) {
      this.addValueText(
        obj.id,
        () => {
          try {
            const r = Math.abs(el.Radius?.() ?? el.visProp?.radius ?? 0);
            return `r = ${formatMathNumber(Number.isFinite(r) ? r : null)}`;
          } catch { return 'r = —'; }
        },
        () => center.X() + 0.55,
        () => center.Y() + 0.55,
        color,
        true,
      );
    }
  }

  private buildPolygon(obj: MathBoardPolygon, color: string): void {
    const board = this.board;
    const pts = obj.vertices.map((id) => this.getPointEl(id));
    if (pts.some((p) => !p)) throw new Error('多边形顶点不存在');
    const attrs = {
      ...this.lineAttrs(obj, color, 2),
      fillColor: color,
      fillOpacity: typeof obj.fillOpacity === 'number' ? Math.max(0, Math.min(1, obj.fillOpacity)) : 0.18,
      highlightFillOpacity: typeof obj.fillOpacity === 'number' ? Math.min(1, Math.max(0.1, obj.fillOpacity + 0.08)) : 0.26,
    };
    const el = board.create('polygon', pts, attrs);
    this.elements.set(obj.id, el);
    this.maybeOnSelect(el, obj.id);
    if (obj.showValue && obj.hidden !== true) {
      const verts = pts as JxgElement[];
      this.addValueText(
        obj.id,
        () => `S = ${formatMathNumber(this.polygonArea(verts))}`,
        () => verts.reduce((sum, p) => sum + p.X(), 0) / verts.length,
        () => verts.reduce((sum, p) => sum + p.Y(), 0) / verts.length,
        color,
        true,
      );
    }
  }

  private buildFunction(obj: MathBoardFunction, color: string): void {
    const board = this.board;
    const expr = sanitizeFunctionInput(obj.expr);
    const fn = compileNumericExpression(expr);
    if (!fn) {
      const detail = expressionError(expr);
      this.pushWarning(obj.id, `函数 ${obj.label || obj.id} 的表达式无法解析${detail ? `：${detail}` : ''}，已跳过`);
      return;
    }
    const attrs = {
      ...this.lineAttrs(obj, color, 2.5),
      highlight: false,
    };
    const graphFn = (x: number): number => {
      const scope = this.liveScope();
      scope.x = x;
      const y = fn(scope);
      return y === null ? NaN : y;
    };
    const fMin = compileNumericExpression(obj.xMin);
    const fMax = compileNumericExpression(obj.xMax);
    const scope = this.liveScope();
    let lo: number | null = null;
    let hi: number | null = null;
    if (fMin) { lo = fMin(scope); if (lo === null) lo = this.spec.viewport.xMin; }
    if (fMax) { hi = fMax(scope); if (hi === null) hi = this.spec.viewport.xMax; }
    let el: JxgElement;
    // Do not use JSXGraph's string-based 'functiongraph' constructor here:
    // JSXGraph compiles the x-term string "x" through eval/new Function, which
    // the Tauri CSP blocks. The curve silently gets 0 sampled points and no
    // line on Android (and any CSP-locked WebView). Passing plain functions for
    // both the x/y terms through 'curve' avoids eval entirely; graphFn still
    // reads the live slider scope on every evaluation.
    const curveParents: Array<unknown> = [(t: number) => t, graphFn];
    if (lo !== null && hi !== null) {
      if (lo > hi) [lo, hi] = [hi, lo];
      curveParents.push(lo, hi);
    } else if (lo !== null) {
      curveParents.push(lo, this.spec.viewport.xMax);
    } else if (hi !== null) {
      curveParents.push(this.spec.viewport.xMin, hi);
    } else {
      curveParents.push(this.spec.viewport.xMin, this.spec.viewport.xMax);
    }
    el = board.create('curve', curveParents, attrs);
    this.elements.set(obj.id, el);
    this.maybeOnSelect(el, obj.id);
  }

  private buildAngle(obj: Extract<MathBoardObject, { kind: 'angle' }>, color: string): void {
    const board = this.board;
    const p1 = this.getPointEl(obj.from), v = this.getPointEl(obj.vertex), p2 = this.getPointEl(obj.to);
    if (!p1 || !v || !p2) throw new Error('角引用的点不存在');
    const attrs = {
      radius: 0.85,
      strokeColor: color,
      fillColor: color,
      fillOpacity: 0.16,
      highlightFillColor: color,
      highlightFillOpacity: 0.24,
      highlightStrokeColor: color,
      strokeWidth: 1.5,
      withLabel: obj.showValue !== false,
      name: '',
      fixed: true,
      visible: obj.hidden !== true,
      highlight: false,
      label: { fontSize: 12, strokeColor: color },
    };
    const el = board.create('angle', [p1, v, p2], attrs);
    this.elements.set(obj.id, el);
    this.maybeOnSelect(el, obj.id);
    if (obj.label && obj.hidden !== true) {
      this.addValueText(obj.id, () => obj.label ?? '', () => v.X() + 0.35, () => v.Y() + 0.65, this.theme.text, false);
    }
  }

  private buildMeasure(obj: MathBoardMeasure, color: string): void {
    const board = this.board;
    const label = obj.label?.trim();
    const choose = (prefix: string) => (label ? label : prefix);
    let textFn: () => string;
    let posX: () => number;
    let posY: () => number;
    if (obj.metric === 'area') {
      const poly = this.spec.objects.find((o) => o.id === obj.polygon);
      if (!poly || poly.kind !== 'polygon') throw new Error('面积度量引用的多边形不存在');
      const verts = poly.vertices.map((id) => this.getPointEl(id)).filter(Boolean) as JxgElement[];
      if (verts.length < 3) throw new Error('多边形顶点不足');
      textFn = () => `${choose('S')} = ${formatMathNumber(this.polygonArea(verts))}`;
      posX = () => verts.reduce((s, p) => s + p.X(), 0) / verts.length;
      posY = () => verts.reduce((s, p) => s + p.Y(), 0) / verts.length;
    } else {
      const a = this.getPointEl(obj.a), b = this.getPointEl(obj.b);
      if (!a || !b) throw new Error('度量引用的点不存在');
      if (obj.metric === 'distance') {
        textFn = () => `${choose('d')} = ${formatMathNumber(Math.hypot(b.X() - a.X(), b.Y() - a.Y()))}`;
        posX = () => (a.X() + b.X()) / 2;
        posY = () => (a.Y() + b.Y()) / 2 + 0.3;
      } else if (obj.metric === 'slope') {
        textFn = () => {
          const dx = b.X() - a.X();
          if (Math.abs(dx) < 1e-9) return `${choose('k')} 不存在`;
          return `${choose('k')} = ${formatMathNumber((b.Y() - a.Y()) / dx)}`;
        };
        posX = () => (a.X() + b.X()) / 2;
        posY = () => (a.Y() + b.Y()) / 2 + 0.3;
      } else {
        const v = this.getPointEl(obj.vertex);
        if (!v) throw new Error('角度度量的顶点不存在');
        textFn = () => `${choose('θ')} = ${formatMathNumber(this.angleDegrees(a, v, b), 1)}°`;
        posX = () => v.X() + 0.3;
        posY = () => v.Y() + 0.62;
      }
    }
    const el = board.create('text', [posX, posY, textFn], {
      fontSize: 13,
      strokeColor: color,
      fixed: true,
      highlight: false,
      withLabel: false,
      showInfobox: false,
      visible: obj.hidden !== true,
      cssClass: 'mb-measure-label',
    });
    this.elements.set(obj.id, el);
    this.maybeOnSelect(el, obj.id);
  }

  private addValueText(id: string, textFn: () => string, x: () => number, y: () => number, color: string, register: boolean): void {
    try {
      const el = this.board.create('text', [x, y, textFn], {
        fontSize: 12,
        strokeColor: color,
        fixed: true,
        highlight: false,
        showInfobox: false,
        visible: true,
        cssClass: 'mb-measure-label',
      });
      if (register && !this.elements.has(id)) this.elements.set(id, el);
    } catch { /* ignore decorative label failure */ }
  }

  private polygonArea(points: JxgElement[]): number {
    let sum = 0;
    for (let i = 0; i < points.length; i += 1) {
      const p = points[i];
      const q = points[(i + 1) % points.length];
      sum += p.X() * q.Y() - q.X() * p.Y();
    }
    return Math.abs(sum) / 2;
  }

  private angleDegrees(a: JxgElement, v: JxgElement, b: JxgElement): number {
    const ax = a.X() - v.X(), ay = a.Y() - v.Y();
    const bx = b.X() - v.X(), by = b.Y() - v.Y();
    const denom = Math.hypot(ax, ay) * Math.hypot(bx, by);
    if (denom < 1e-12) return 0;
    const cos = Math.max(-1, Math.min(1, (ax * bx + ay * by) / denom));
    return (Math.acos(cos) * 180) / Math.PI;
  }

  // ---------------------------------------------------------------------
  // Live value sync, drag commit, emphasis, viewport
  // ---------------------------------------------------------------------

  private syncLiveValues(): void {
    const sliderNames = new Set(this.spec.objects.filter((o): o is MathBoardSlider => o.kind === 'slider').map((o) => o.name));
    for (const obj of this.spec.objects) {
      const el = this.elements.get(obj.id);
      if (!el) continue;
      if (obj.kind === 'slider') {
        if (this.dragDirty.has(obj.id)) continue;
        try {
          const current = typeof el.Value === 'function' ? el.Value() : NaN;
          if (Number.isFinite(current) && Math.abs(current - obj.value) > 1e-9) {
            this.applyingValue = true;
            el.setValue?.(obj.value);
            this.applyingValue = false;
            this.board?.update?.();
          }
        } catch { /* ignore */ }
      } else if (obj.kind === 'point' && !obj.construct && isFreeDraggablePoint(obj, sliderNames)) {
        if (this.dragDirty.has(obj.id)) continue;
        const fx = compileNumericExpression(obj.x), fy = compileNumericExpression(obj.y);
        if (!fx || !fy) continue;
        const scope = this.liveScope();
        const x = fx(scope), y = fy(scope);
        if (x === null || y === null) continue;
        try {
          if (Math.abs(el.X() - x) > 1e-6 || Math.abs(el.Y() - y) > 1e-6) {
            el.setPosition((JXG as any).COORDS_BY_USER ?? 1, [x, y]);
            this.board?.update?.();
          }
        } catch { /* ignore */ }
      }
    }
  }

  private flushDrags(): void {
    if (this.destroyed || !this.interactive || this.dragDirty.size === 0) return;
    const dirty = new Set(this.dragDirty);
    this.dragDirty.clear();
    let changed = false;
    const nextObjects = this.spec.objects.map((obj) => {
      if (!dirty.has(obj.id)) return obj;
      const el = this.elements.get(obj.id);
      if (!el) return obj;
      if (obj.kind === 'slider') {
        try {
          const raw = typeof el.Value === 'function' ? el.Value() : Number(el.Value);
          if (!Number.isFinite(raw)) return obj;
          const value = snapToStep(Number(raw), obj.min, obj.max, obj.step);
          if (Math.abs(value - obj.value) < 1e-9) return obj;
          changed = true;
          return { ...obj, value };
        } catch { return obj; }
      }
      if (obj.kind === 'point' && !obj.construct) {
        try {
          const rawX = el.X();
          const rawY = el.Y();
          const snapStep = this.snapEnabled ? mathBoardSnapStep(this.spec.viewport) : 0;
          const x = snapStep > 0 ? roundMathBoardSnapValue(Number(rawX), snapStep) : roundMathCoordinate(rawX, 2);
          const y = snapStep > 0 ? roundMathBoardSnapValue(Number(rawY), snapStep) : roundMathCoordinate(rawY, 2);
          if (!Number.isFinite(x) || !Number.isFinite(y)) return obj;
          if (x === obj.x && y === obj.y) return obj;
          changed = true;
          return { ...obj, x, y };
        } catch { return obj; }
      }
      return obj;
    });
    if (!changed) return;
    this.spec = { ...this.spec, objects: nextObjects };
    this.opts.onChange?.(this.spec);
  }

  private refreshEmphasis(): void {
    if (!this.board) return;
    try {
      for (const obj of this.spec.objects) {
        const el = this.elements.get(obj.id);
        if (!el) continue;
        const isSelected = obj.id === this.selectedId;
        const isFocus = obj.id === this.focusId;
        const color = this.theme.semantic[obj.color ?? 'primary'] ?? this.theme.primary;
        try {
          if (obj.kind === 'point') {
            const baseSize = 4;
            el.setAttribute?.({ size: baseSize + (isSelected ? 1.6 : 0) + (isFocus ? 1 : 0), strokeWidth: 2 + (isFocus || isSelected ? 1 : 0) });
          } else if (obj.kind === 'angle' || obj.kind === 'measure') {
            el.setAttribute?.({ strokeWidth: (obj.kind === 'angle' ? 1.5 : 13) });
          } else if (obj.kind !== 'slider') {
            const base = 'strokeWidth' in obj && typeof obj.strokeWidth === 'number' ? obj.strokeWidth : obj.kind === 'function' ? 2.5 : obj.kind === 'polygon' ? 2 : 2.5;
            el.setAttribute?.({ strokeWidth: base + ((isSelected || isFocus) ? 1.6 : 0) });
          }
          if (isFocus) {
            try { el.setAttribute?.({ shadow: true, shadowWidth: 6, shadowOpacity: 0.35 }); } catch { /* optional */ }
          } else {
            try { el.setAttribute?.({ shadow: false }); } catch { /* optional */ }
          }
          if (isSelected) {
            try { el.setAttribute?.({ highlightStrokeColor: color }); } catch { /* optional */ }
          }
        } catch { /* per-element attrs may reject unknown props */ }
      }
      this.board.update?.();
    } catch { /* ignore */ }
  }

  private setBoardBoundingBox(vp: MathBoardViewport): void {
    if (!this.board) return;
    this.applyingBounds = true;
    try {
      this.board.setBoundingBox([vp.xMin, vp.yMax, vp.xMax, vp.yMin], false);
      this.board.update?.();
    } catch { /* ignore */ } finally {
      this.applyingBounds = false;
    }
    this.lastAppliedViewport = { ...vp };
  }

  private applySpecViewport(force = false): void {
    const vp = this.spec.viewport;
    if (!this.board) return;
    if (!force && this.lastAppliedViewport && sameRanges(vp, this.lastAppliedViewport)) return;
    this.setBoardBoundingBox({ ...vp });
    if (this.viewportTimer !== null) {
      window.clearTimeout(this.viewportTimer);
      this.viewportTimer = null;
    }
  }

  private onBoardBoundingBox(): void {
    if (this.applyingBounds || !this.interactive || this.destroyed) return;
    if (this.viewportTimer !== null) window.clearTimeout(this.viewportTimer);
    this.viewportTimer = window.setTimeout(() => {
      this.viewportTimer = null;
      if (this.destroyed || !this.board) return;
      const vp = viewportFromBoard(this.board, this.spec.viewport);
      if (this.lastAppliedViewport && sameRanges(vp, this.lastAppliedViewport)) return;
      this.lastAppliedViewport = vp;
      this.spec = { ...this.spec, viewport: vp };
      this.opts.onChange?.(this.spec);
    }, 240);
  }

  private handleBoardDown(evt: any): void {
    if (!this.interactive || this.destroyed) return;
    if (this.tool === 'select') return;
    try {
      const coords = this.board?.getUsrCoordsOfMouse?.(evt);
      const x = Array.isArray(coords) ? Number(coords[0]) : NaN;
      const y = Array.isArray(coords) ? Number(coords[1]) : NaN;
      if (Number.isFinite(x) && Number.isFinite(y)) this.opts.onSurfaceClick?.(x, y);
    } catch { /* ignore */ }
  }

  private collectFitSamples(): { xs: number[]; ys: number[] } {
    const xs: number[] = [];
    const ys: number[] = [];
    for (const obj of this.spec.objects) {
      if (obj.hidden) continue;
      const el = this.elements.get(obj.id);
      if (!el) continue;
      if (obj.kind === 'point') {
        try {
          const x = el.X?.(), y = el.Y?.();
          if (Number.isFinite(x) && Number.isFinite(y)) { xs.push(x); ys.push(y); }
        } catch { /* ignore */ }
      } else if (obj.kind === 'circle') {
        try {
          const cx = el.center?.X?.(), cy = el.center?.Y?.(), r = Math.abs(el.Radius?.() ?? 0);
          if (Number.isFinite(cx) && Number.isFinite(cy) && Number.isFinite(r)) {
            xs.push(cx - r, cx + r); ys.push(cy - r, cy + r);
          }
        } catch { /* ignore */ }
      } else if (obj.kind === 'function') {
        const fn = compileNumericExpression(sanitizeFunctionInput(obj.expr));
        if (!fn) continue;
        const scope = this.liveScope();
        const minFn = compileNumericExpression(obj.xMin);
        const maxFn = compileNumericExpression(obj.xMax);
        const lo = (minFn?.(this.liveScope()) ?? this.spec.viewport.xMin);
        const hi = (maxFn?.(this.liveScope()) ?? this.spec.viewport.xMax);
        if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) continue;
        for (let i = 0; i <= 40; i += 1) {
          const x = lo + ((hi - lo) * i) / 40;
          const y = fn({ ...scope, x });
          if (y !== null && Number.isFinite(y) && Math.abs(y) < 1e5) { xs.push(x); ys.push(y); }
        }
      }
    }
    return { xs, ys };
  }
}

// ---------------------------------------------------------------------------
// Mount + export helpers
// ---------------------------------------------------------------------------

export function mountMathBoard(container: HTMLElement, options: MathBoardMountOptions): MathBoardHandle {
  return new MathBoardEngine(container, options);
}

function removeExportNoise(svg: SVGSVGElement): void {
  // foreignObject (even an empty hidden one JSXGraph always appends) taints the
  // canvas when the SVG is drawn into an Image for PNG export.
  const selectors = ['.JXG_navigation', '.JXG_infobox', '.JXG_halo', '.JXG_navigation_button', '[data-mb-export-exclude]', 'foreignObject', 'foreignobject'];
  for (const selector of selectors) {
    svg.querySelectorAll(selector).forEach((node) => node.remove());
  }
}

/** Serialize the live JSXGraph SVG with theme background and without navigation overlays. */
function serializeBoardSvg(boardEl: HTMLElement): string {
  const svg = boardEl.querySelector('svg') as SVGSVGElement | null;
  if (!svg) return '';
  const clone = svg.cloneNode(true) as SVGSVGElement;
  removeExportNoise(clone);
  const rect = boardEl.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width || boardEl.clientWidth || Number(svg.getAttribute('width')) || 960));
  const height = Math.max(1, Math.round(rect.height || boardEl.clientHeight || Number(svg.getAttribute('height')) || 600));
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  clone.setAttribute('viewBox', `0 0 ${width} ${height}`);
  clone.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  const theme = readMathBoardTheme(boardEl);
  const bg = theme.background && theme.background !== 'transparent' ? theme.background : theme.surface;
  const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  bgRect.setAttribute('x', '0');
  bgRect.setAttribute('y', '0');
  bgRect.setAttribute('width', '100%');
  bgRect.setAttribute('height', '100%');
  bgRect.setAttribute('fill', bg);
  bgRect.setAttribute('data-mb-export-background', 'true');
  clone.insertBefore(bgRect, clone.firstChild);
  const serialized = new XMLSerializer().serializeToString(clone);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${serialized}`;
}

function svgSize(svg: string, boardEl?: HTMLElement | null): { width: number; height: number } {
  const widthMatch = /<svg[^>]*\swidth="([0-9.]+)(?:px)?"/.exec(svg);
  const heightMatch = /<svg[^>]*\sheight="([0-9.]+)(?:px)?"/.exec(svg);
  let width = widthMatch ? parseFloat(widthMatch[1]) : 0;
  let height = heightMatch ? parseFloat(heightMatch[1]) : 0;
  if ((!width || !height) && boardEl) {
    width = width || boardEl.clientWidth || 960;
    height = height || boardEl.clientHeight || 600;
  }
  return { width: width || 960, height: height || 600 };
}

async function renderSvgToPngDataUrl(svg: string, boardEl: HTMLElement | null, scale = 2): Promise<string> {
  if (!svg) throw new Error('画板尚未渲染，无法导出 PNG');
  const { width, height } = svgSize(svg, boardEl);
  const safeScale = Math.min(4, Math.max(0.5, Number.isFinite(scale) && scale > 0 ? scale : 2));
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('SVG 图像加载超时')), 10000);
      img.onload = () => { window.clearTimeout(timer); resolve(); };
      img.onerror = () => { window.clearTimeout(timer); reject(new Error('SVG 图像加载失败')); };
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * safeScale));
    canvas.height = Math.max(1, Math.round(height * safeScale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('当前环境不支持 Canvas 2D');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Export a standalone SVG string.
 * - `spec` provided → fresh offscreen render (clean, selection-free, uses the
 *   container's inherited theme tokens).
 * - no `spec` → serialize the live board inside `container`.
 */
export function exportMathBoardSvg(container: HTMLElement, spec?: MathBoardSpec | null): string {
  if (spec) {
    const host = document.createElement('div');
    host.setAttribute('data-mb-export-host', '');
    host.className = 'bg-[var(--md-sys-color-surface-container-lowest)]';
    host.style.cssText = 'position:fixed;left:-100000px;top:0;width:960px;height:600px;overflow:hidden;pointer-events:none;';
    const parent = container?.isConnected ? container : document.body;
    parent.appendChild(host);
    let engine: MathBoardEngine | null = null;
    try {
      engine = new MathBoardEngine(host, { spec: normalizeMathBoard(spec), interactive: false, selectedId: null, focusObjectId: null });
      engine.getBoard()?.update?.();
      const boardEl = engine.getBoardElement();
      if (!boardEl) throw new Error('无法创建导出画板');
      return serializeBoardSvg(boardEl);
    } finally {
      engine?.destroy();
      host.remove();
    }
  }
  const boardEl = container.matches?.('[data-mathboard-surface]')
    ? container
    : (container.querySelector?.('[data-mathboard-surface]') as HTMLElement | null);
  if (!boardEl) throw new Error('未找到数学画板，无法导出 SVG');
  return serializeBoardSvg(boardEl);
}

export async function exportMathBoardPng(
  container: HTMLElement,
  spec?: MathBoardSpec | null,
  options?: { scale?: number },
): Promise<string> {
  if (!spec) {
    const svg = exportMathBoardSvg(container, null);
    const boardEl = container.matches?.('[data-mathboard-surface]')
      ? container
      : (container.querySelector?.('[data-mathboard-surface]') as HTMLElement | null);
    return renderSvgToPngDataUrl(svg, boardEl, options?.scale ?? 2);
  }
  const host = document.createElement('div');
  host.setAttribute('data-mb-export-host', '');
  host.className = 'bg-[var(--md-sys-color-surface-container-lowest)]';
  host.style.cssText = 'position:fixed;left:-100000px;top:0;width:960px;height:600px;overflow:hidden;pointer-events:none;';
  const parent = container?.isConnected ? container : document.body;
  parent.appendChild(host);
  let engine: MathBoardEngine | null = null;
  try {
    engine = new MathBoardEngine(host, { spec: normalizeMathBoard(spec), interactive: false, selectedId: null, focusObjectId: null });
    const boardEl = engine.getBoardElement();
    if (!boardEl) throw new Error('无法创建导出画板');
    const svg = serializeBoardSvg(boardEl);
    return await renderSvgToPngDataUrl(svg, boardEl, options?.scale ?? 2);
  } finally {
    engine?.destroy();
    host.remove();
  }
}
