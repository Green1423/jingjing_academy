/**
 * JSXGraph engine for the math board. SVG/PNG export helpers and wrappers
 * live in exportBoard.ts; pure top-level helpers live in engineHelpers.ts.
 *
 * This module statically imports JSXGraph; only the lazy MathBoardView /
 * MathBoardCanvas chunk (and the embed chunk) may import it — never the store
 * or other main-bundle modules.
 */
import { compileParametric } from './parametricCurve';
import { compileLevelSet, intersectLevelSetLine, traceLevelSet } from './implicitCurve';
import { compileDomain } from './functionDomain';
import JXG from 'jsxgraph';
import katex from 'katex';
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
import { analyzeMathBoardDependencies, createMathBoardViewport, objectRefs } from './spec';
import { placeMathBoardLabels, type LabelRect } from './labelLayout';
import {
  compileNumericExpression,
  expressionError,
  formatMathNumber,
  roundMathCoordinate,
  sanitizeFunctionInput,
} from './expr';
import { readMathBoardTheme, type MathBoardTheme } from './theme';
import {
  EXACT_POINT_PX, HIT_RADIUS_PX, SNAP_RADIUS_PX, TAP_TOLERANCE_PX,
  DEFAULT_SNAPS, cycleHits, projectCurve, projectLine,
  type HitCycle, type SnapKind, type SnapTarget, type WorldPoint,
  snapMathBoardToGrid,
} from './snap';
import {
  MIN_ZOOM_SPAN,
  commonGridTickDistance,
  fitViewportToAspect,
  isFreeDraggablePoint,
  sameRanges,
  snapToStep,
  viewportFromBoard,
  type JxgBoard,
  type JxgElement,
} from './engineHelpers';
import {
  MATHBOARD_KATEX_MACROS,
  katexLabelAttributes,
  katexSourceForLabel,
  renderedLabelName,
} from './labels';
import {
  registerMathBoardEngineFactory,
  renderSvgToPngDataUrl,
  serializeBoardSvg,
} from './exportBoard';
import {
  computePannedViewport,
  computeZoomedViewportAtPoint,
  createWheelGestureLatch,
  normalizeWheelDeltas,
  scaleViewportAtPoint,
} from '@/utils/canvasWheelGesture';

// JSXGraph's built-in HTML label renderer calls the global `katex.render`.
// The app bundles KaTeX (already used by Markdown/chat) instead of a CDN;
// exposing that same constructor lets Labels render real TeX under CSP.
(globalThis as unknown as { katex?: unknown }).katex = katex;

/* eslint-disable @typescript-eslint/no-explicit-any */

export type MathBoardTool =
  | 'pick'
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

export interface MathBoardSnapPreview extends SnapTarget {
  /** Target position in browser client coordinates (for an overlay). */
  clientX: number;
  clientY: number;
}

export interface MathBoardMountOptions {
  spec: MathBoardSpec;
  onChange?: (nextSpec: MathBoardSpec) => void;
  onSelect?: (objectId: string | null) => void;
  onWarnings?: (warnings: MathBoardWarning[]) => void;
  onSurfaceClick?: (x: number, y: number, hits?: string[]) => void;
  interactive?: boolean;
  selectedId?: string | null;
  focusObjectId?: string | null;
  tool?: MathBoardTool;
  onReady?: (handle: MathBoardHandle) => void;
  snapEnabled?: boolean;
  snapKinds?: readonly SnapKind[];
}

export interface MathBoardHandle {
  getBoard: () => JxgBoard | null;
  getBoardElement: () => HTMLElement | null;
  getSpec: () => MathBoardSpec;
  getWarnings: () => MathBoardWarning[];
  hasSecondIntersection: (a: string, b: string) => boolean;
  shadeIntegral: (area: { id: string; otherId?: string; from: number; to: number }) => (() => void) | undefined;
  setSpec: (spec: MathBoardSpec) => void;
  setSelected: (id: string | null) => void;
  setFocus: (id: string | null) => void;
  setInteractive: (interactive: boolean) => void;
  setSnapEnabled: (enabled: boolean, kinds?: readonly SnapKind[]) => void;
  resolveSnap: (x: number, y: number, excludeId?: string) => SnapTarget | null;
  setTool: (tool: MathBoardTool) => void;
  zoomReset: () => void;
  zoomBy: (factor: number) => void;
  zoomFit: () => void;
  /** Point under the pointer in world coordinates, with a CSS pixel tolerance. */
  findNearestPointId: (x: number, y: number, pixels?: number) => string | null;
  getDraggedPointId: () => string | undefined;
  /** Object id under the browser viewport point (used by the 2D context menu). */
  getObjectIdAtClientPoint: (clientX: number, clientY: number) => string | null;
  /** Viewport-space visual centre of an object (used to place the pointing whale). */
  getObjectClientCenter: (id: string) => { x: number; y: number } | null;
  /** Preview of where a click/drag would snap at the browser viewport point. */
  getSnapPreviewAtClientPoint: (
    clientX: number,
    clientY: number,
    options?: { excludeId?: string },
  ) => MathBoardSnapPreview | null;
  exportSvg: () => string;
  exportPng: (scale?: number) => Promise<string>;
  destroy: () => void;
}

const SURFACE_ATTR = 'data-mathboard-surface';
const MAX_BBOX_SPAN = 200000;

type TouchPoint = { x: number; y: number };

function touchPair(a: TouchPoint, b: TouchPoint) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
}

let boardCounter = 0;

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
  private snapKinds: readonly SnapKind[];
  private cycle: HitCycle | null = null;
  private press: { pointerId: number; x: number; y: number; tool: MathBoardTool } | null = null;
  private structuralKey = '';
  private elements = new Map<string, JxgElement>();
  private labelEls = new Map<string, {
    el: any;
    node: Element;
    base: [number, number];
    appliedOffset: [number, number];
  }>();
  /** Display-only automatic offsets; explicit obj.labelOffset always wins. */
  private autoLabelOffsets = new Map<string, [number, number]>();
  private labelDrag: {
    id: string;
    startClient: { x: number; y: number };
    startOffset: [number, number];
    current: [number, number];
    moved: boolean;
  } | null = null;
  /** Active PointerEvent owner; touch events have no pointerId and use null. */
  private labelDragPointerId: number | null = null;
  private warnings: MathBoardWarning[] = [];
  private lastAppliedViewport: MathBoardViewport | null = null;
  private gridTickDistance = 1;
  private applyingBounds = false;
  private destroyed = false;
  private dragDirty = new Set<string>();
  private dragStarts = new Map<string, { x: number; y: number }>();
  private dragOffsets = new Map<string, { x: number; y: number }>();
  /** Moving a whole slider by dragging its rail/label (distinct from glider value drag). */
  private sliderPositionDrag: {
    id: string;
    startWorld: { x: number; y: number };
    startX: number;
    startY: number;
    width: number;
    currentX: number;
    currentY: number;
    moved: boolean;
  } | null = null;
  private sliderPositionDragPointerId: number | null = null;
  private lastPointerClient: { x: number; y: number } | null = null;
  private releasePointerClient: { x: number; y: number } | null = null;
  private viewportTimer: number | null = null;
  private wheelLatch = createWheelGestureLatch();
  private touches = new Map<number, TouchPoint>();
  private pendingTap: { pointerId: number; tool: MathBoardTool; x: number; y: number } | null = null;
  private touchCamera: { start: ReturnType<typeof touchPair>; viewport: MathBoardViewport; rect: DOMRect } | null = null;
  private touchFrame: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private resizeTimer: number | null = null;
  private pointerUpTimer: number | null = null;
  /**
   * Defer the drag commit until after JSXGraph's own pointer-up processing
   * (sliders fire `moveOnUp` drag events there). Committing synchronously in
   * the capture phase used to leave a stale dirty flag that later re-wrote the
   * old slider value and swallowed the next undo.
   */
  private pointerClientFromEvent(evt?: Event | null): { x: number; y: number } | null {
    if (!evt) return null;
    const mouse = evt as MouseEvent;
    if (typeof mouse.clientX === 'number' && typeof mouse.clientY === 'number') {
      return { x: mouse.clientX, y: mouse.clientY };
    }
    const touch = evt as TouchEvent;
    const point = touch.changedTouches?.[0] ?? touch.touches?.[0];
    return point ? { x: point.clientX, y: point.clientY } : null;
  }
  private eventPointerId(evt?: Event | null): number | null {
    if (!evt?.type.startsWith('pointer')) return null;
    const id = (evt as PointerEvent).pointerId;
    return typeof id === 'number' ? id : null;
  }

  // JSXGraph only pans with two fingers when single-finger pan is disabled.
  // Derive both translation and zoom from the same pair, preserving the world
  // position under its midpoint even when the two move events arrive separately.
  private paintTouchCamera = () => {
    this.touchFrame = null;
    if (!this.touchCamera || this.touches.size !== 2 || !this.board) return;
    const { start, viewport, rect } = this.touchCamera;
    const [a, b] = this.touches.values();
    const now = touchPair(a, b);
    const zoomed = scaleViewportAtPoint(
      viewport, start.distance / now.distance,
      (start.x - rect.left) / rect.width, (start.y - rect.top) / rect.height,
      { minSpan: MIN_ZOOM_SPAN, maxSpan: MAX_BBOX_SPAN },
    );
    const next = computePannedViewport(zoomed, start.x - now.x, start.y - now.y, rect.width, rect.height);
    if (!this.lastAppliedViewport || !sameRanges(next, this.lastAppliedViewport)) this.setBoardBoundingBox(next);
  };

  private cancelPointDrag(): void {
    for (const [id, start] of this.dragStarts) {
      this.dragDirty.delete(id);
      this.dragOffsets.delete(id);
      this.elements.get(id)?.setPosition?.((JXG as any).COORDS_BY_USER ?? 1, [start.x, start.y]);
    }
    if (this.dragStarts.size) this.board?.update?.();
    this.dragStarts.clear();
  }

  private finishTouch = (evt: PointerEvent) => {
    const down = this.press;
    if (down?.pointerId === evt.pointerId) {
      this.press = null;
      if (evt.type === 'pointerup' && this.tool === down.tool && this.interactive &&
          Math.hypot(evt.clientX-down.x,evt.clientY-down.y) <= TAP_TOLERANCE_PX) {
        const ids = this.hitIds(down.x,down.y);
        if (down.tool === 'pick') {
          const p = this.boardWorldAtClient(down);
          if (p) this.opts.onSurfaceClick?.(p.x,p.y,ids);
        } else {
          this.cycle = cycleHits(this.cycle,ids,down.x,down.y);
          this.opts.onSelect?.(this.cycle ? this.cycle.ids[this.cycle.index] : null);
        }
      }
    }
    if (!this.touches.has(evt.pointerId)) return;
    const canceled = evt.type === 'pointercancel';
    const tap = this.pendingTap;
    this.pendingTap = null;
    if (this.touchCamera) {
      if (this.touchFrame !== null) cancelAnimationFrame(this.touchFrame);
      if (canceled) this.setBoardBoundingBox(this.touchCamera.viewport);
      else if (this.touchFrame !== null) this.paintTouchCamera();
      this.touchFrame = null;
      this.touchCamera = null;
      // Let JSXGraph receive the native up to release its first pointer.
      this.touches.clear();
      this.onBoardBoundingBox();
      return;
    }
    this.touches.delete(evt.pointerId);
    if (canceled) this.cancelPointDrag();
    else if (tap?.pointerId === evt.pointerId && tap.tool === this.tool) this.opts.onSurfaceClick?.(tap.x, tap.y);
  };

  /** Capture the true browser pointer position, independent of JSXGraph's drag throttle. */
  private handlePointerCoordinate = (evt: Event) => {
    // The same contact can dispatch both PointerEvent and legacy TouchEvent.
    if (evt.type.startsWith('touch') && this.touches.size) return;
    const point = this.pointerClientFromEvent(evt);
    const pointerId = this.eventPointerId(evt);
    if (point && this.press && pointerId === this.press.pointerId &&
        Math.hypot(point.x-this.press.x,point.y-this.press.y) > TAP_TOLERANCE_PX) {
      this.press = null;
      this.cycle = null;
    }
    if (point && pointerId !== null && evt.type === 'pointermove' && this.touches.has(pointerId)) {
      this.touches.set(pointerId, point);
      if (this.touchCamera) {
        if (this.touchFrame === null) this.touchFrame = requestAnimationFrame(this.paintTouchCamera);
        if (evt.cancelable) evt.preventDefault();
        evt.stopPropagation();
        return;
      }
    }
    const ownsLabelDrag = pointerId === null || pointerId === this.labelDragPointerId;
    const ownsSliderDrag = pointerId === null || pointerId === this.sliderPositionDragPointerId;
    if (point) this.lastPointerClient = point;
    if (point && this.sliderPositionDrag && ownsSliderDrag) {
      this.updateSliderPositionDrag(point);
      if (evt.cancelable) evt.preventDefault();
      evt.stopPropagation();
    } else if (point && this.labelDrag && ownsLabelDrag) {
      this.updateLabelDrag(point);
      if (evt.cancelable) evt.preventDefault();
      evt.stopPropagation();
    }
  };

  private boardWorldAtClient(point: { x: number; y: number }): { x: number; y: number } | null {
    if (!this.board) return null;
    try {
      const coords = this.board.getUsrCoordsOfMouse?.({ clientX: point.x, clientY: point.y });
      const x = Number(coords?.[0]);
      const y = Number(coords?.[1]);
      return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
    } catch {
      return null;
    }
  }

  /**
   * The slider rail (baseline), its label or an endpoint moves the whole control;
   * the glider knob keeps JSXGraph's normal drag-to-change-value behavior.
   */
  private sliderRailIdAtTarget(target: EventTarget | null): string | null {
    if (!(target instanceof Element) || !this.boardEl.contains(target)) return null;
    for (const [id, maybeEl] of this.elements) {
      const el = maybeEl as any;
      const glider = el?.subs?.glider ?? el?.glider ?? el?.subs?.point3 ?? el?.slides?.[0]?.subs?.glider;
      const knobNode = glider?.rendNode as Node | undefined;
      if (knobNode && (knobNode === target || knobNode.contains?.(target))) return null;
      const baseLine = el?.subs?.baseLine ?? el?.baseline;
      if (!baseLine) continue; // not a slider composite
      const railNodes = [
        baseLine?.rendNode,
        el?.subs?.highLine?.rendNode,
        el?.highline?.rendNode,
        el?.point1?.rendNode,
        el?.point2?.rendNode,
        el?.subs?.point1?.rendNode,
        el?.subs?.point2?.rendNode,
        el?.label?.rendNode,
      ];
      if (
        railNodes.some((node) => {
          const n = node as Node | undefined;
          return Boolean(n && (n === target || n.contains?.(target)));
        })
      ) {
        return id;
      }
    }
    return null;
  }

  private handlePointerDown = (evt: PointerEvent) => {
    if (!(evt.target instanceof Node) || !this.boardEl.contains(evt.target)) return;
    if (evt.pointerType === 'touch') {
      if (this.touches.has(evt.pointerId)) return;
      if (this.touches.size >= 2) {
        evt.stopPropagation();
        return;
      }
      this.touches.set(evt.pointerId, { x: evt.clientX, y: evt.clientY });
    }
    this.handlePointerCoordinate(evt);
    // Roll back the first pointer's edit before the second contact takes over.
    if (evt.type === 'pointerdown' && (evt as PointerEvent).isPrimary === false) {
      if (this.labelDrag) this.finishLabelDrag(false);
      if (this.sliderPositionDrag) this.cancelSliderPositionDrag();
      if (evt.pointerType === 'touch' && this.touches.size === 2 && this.board) {
        this.press = null;
        this.cycle = null;
        this.pendingTap = null;
        this.cancelPointDrag();
        if (this.viewportTimer !== null) window.clearTimeout(this.viewportTimer);
        this.viewportTimer = null;
        const [a, b] = this.touches.values();
        this.touchCamera = {
          start: touchPair(a, b),
          viewport: viewportFromBoard(this.board, this.spec.viewport),
          rect: this.boardEl.getBoundingClientRect(),
        };
        if (evt.cancelable) evt.preventDefault();
        evt.stopPropagation();
      }
      return;
    }
    if (!this.interactive || this.destroyed || evt.button !== 0) return;
    if (this.tool === 'pick' || this.tool === 'select') {
      this.press = { pointerId:evt.pointerId, x:evt.clientX, y:evt.clientY, tool:this.tool };
    }
    if (this.tool !== 'select') return;
    const labelId = this.labelIdAtTarget(evt.target);
    if (labelId) {
      const point = this.pointerClientFromEvent(evt);
      const obj = this.spec.objects.find((o) => o.id === labelId);
      if (point && obj) {
        const startOffset = (obj.labelOffset
          ? [...obj.labelOffset]
          : [...(this.autoLabelOffsets.get(labelId) ?? [0, 0])]) as [number, number];
        this.labelDrag = {
          id: labelId,
          startClient: point,
          startOffset,
          current: startOffset,
          moved: false,
        };
        this.press = null;
        this.cycle = null;
        this.labelDragPointerId = this.eventPointerId(evt);
        this.opts.onSelect?.(labelId);
        if (evt.cancelable) evt.preventDefault();
        evt.stopPropagation();
        return;
      }
    }
    const id = this.sliderRailIdAtTarget(evt.target);
    if (!id) return;
    const point = this.pointerClientFromEvent(evt);
    const startWorld = point ? this.boardWorldAtClient(point) : null;
    if (!startWorld) return;
    const obj = this.spec.objects.find((o): o is MathBoardSlider => o.id === id && o.kind === 'slider');
    const el = this.elements.get(id) as any;
    if (!obj || !el) return;
    try {
      const p1 = el.point1 ?? el.subs?.point1;
      const p2 = el.point2 ?? el.subs?.point2;
      const startX = Number(p1?.X?.());
      const startY = Number(p1?.Y?.());
      const width = Number(p2?.X?.()) - startX;
      if (![startX, startY, width].every(Number.isFinite)) return;
      this.sliderPositionDrag = {
        id,
        startWorld,
        startX,
        startY,
        width,
        currentX: startX,
        currentY: startY,
        moved: false,
      };
      this.press = null;
      this.cycle = null;
      this.sliderPositionDragPointerId = this.eventPointerId(evt);
      this.opts.onSelect?.(id);
      if (evt.cancelable) evt.preventDefault();
      evt.stopPropagation();
    } catch {
      this.sliderPositionDrag = null;
      this.sliderPositionDragPointerId = null;
    }
  };

  private updateSliderPositionDrag(point: { x: number; y: number }): void {
    const drag = this.sliderPositionDrag;
    if (!drag || !this.board) return;
    const world = this.boardWorldAtClient(point);
    if (!world) return;
    const x = roundMathCoordinate(drag.startX + world.x - drag.startWorld.x, 2);
    const y = roundMathCoordinate(drag.startY + world.y - drag.startWorld.y, 2);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    drag.currentX = x;
    drag.currentY = y;
    drag.moved = drag.moved || Math.abs(x - drag.startX) > 1e-9 || Math.abs(y - drag.startY) > 1e-9;
    try {
      const el = this.elements.get(drag.id) as any;
      const p1 = el?.point1 ?? el?.subs?.point1;
      const p2 = el?.point2 ?? el?.subs?.point2;
      if (!p1 || !p2) return;
      p1.moveTo?.([x, y]);
      p2.moveTo?.([x + drag.width, y]);
      this.board.update?.();
    } catch {
      // Keep the pointer gesture alive; the final onChange below carries the position.
    }
  }

  private finishSliderPositionDrag(): boolean {
    const drag = this.sliderPositionDrag;
    if (!drag) return false;
    this.sliderPositionDrag = null;
    this.sliderPositionDragPointerId = null;
    if (!drag.moved) return true;
    const x = roundMathCoordinate(drag.currentX, 2);
    const y = roundMathCoordinate(drag.currentY, 2);
    const obj = this.spec.objects.find((o): o is MathBoardSlider => o.id === drag.id && o.kind === 'slider');
    if (!obj || (Math.abs((obj.x ?? NaN) - x) < 1e-9 && Math.abs((obj.y ?? NaN) - y) < 1e-9)) return true;
    this.spec = {
      ...this.spec,
      objects: this.spec.objects.map((o) => (o.id === drag.id && o.kind === 'slider' ? { ...o, x, y } : o)),
    };
    this.opts.onChange?.(this.spec);
    return true;
  }

  /** Restore a whole-slider drag when a second finger turns it into camera input. */
  private cancelSliderPositionDrag(): void {
    const drag = this.sliderPositionDrag;
    if (!drag) return;
    this.sliderPositionDrag = null;
    this.sliderPositionDragPointerId = null;
    try {
      const el = this.elements.get(drag.id) as any;
      const p1 = el?.point1 ?? el?.subs?.point1;
      const p2 = el?.point2 ?? el?.subs?.point2;
      p1?.moveTo?.([drag.startX, drag.startY]);
      p2?.moveTo?.([drag.startX + drag.width, drag.startY]);
      this.board?.update?.();
    } catch { /* the persisted spec was never touched */ }
  }

  private labelIdAtTarget(target: EventTarget | null): string | null {
    if (!(target instanceof Element) || !this.boardEl.contains(target)) return null;
    for (const [id, label] of this.labelEls) {
      if (label.node === target || label.node.contains(target)) return id;
    }
    return null;
  }

  private applyLabelDragOffset(id: string, offset: [number, number]): void {
    const label = this.labelEls.get(id);
    if (!label || !this.board) return;
    try {
      if (label.el.elType === 'text') {
        // JSXGraph slider names are standalone Text objects, not anchor-bound
        // Labels. Their `offset` attribute is ignored by the renderer (and
        // forcing updates does not move them). A pixel translation on the text
        // node keeps the manual layout stable while the rail/value moves or
        // the viewport scales; clearing it restores native placement.
        const node = label.el.rendNode as HTMLElement | undefined;
        if (node?.style) {
          node.style.translate = offset[0] === 0 && offset[1] === 0
            ? ''
            : `${offset[0]}px ${offset[1]}px`;
          label.appliedOffset = [offset[0], offset[1]];
          this.board.update?.();
        }
        return;
      }
      // JSXGraph's label offset uses screen X right but Y upward. Stored and
      // inspector labelOffset values are ordinary screen pixels (Y down), so
      // invert only the engine's native Y coordinate when painting.
      label.el.setAttribute({ offset: [label.base[0] + offset[0], label.base[1] - offset[1]] });
      label.appliedOffset = [offset[0], offset[1]];
      // Force the anchor-bound label's own full update so its painted
      // transform matches the persisted manual offset immediately.
      label.el.fullUpdate?.();
      this.board.update?.();
    } catch { /* label keeps last painted position */ }
  }

  /** Reapply persisted manual offsets without rebuilding the geometry. */
  private syncLabelOffsets(): void {
    if (!this.board) return;
    for (const [id, label] of this.labelEls) {
      const stored = this.spec.objects.find((o) => o.id === id)?.labelOffset ?? this.autoLabelOffsets.get(id);
      const dx = stored?.[0] ?? 0;
      const dy = stored?.[1] ?? 0;
      if (dx === label.appliedOffset[0] && dy === label.appliedOffset[1]) continue;
      this.applyLabelDragOffset(id, [dx, dy]);
    }
  }

  /**
   * Keep AI-drawn labels apart without persisting presentation offsets. Only
   * automatic labels move; explicit labelOffset values (including user drags)
   * remain fixed obstacles. Runs after a structural rebuild and container
   * resize, where screen anchors/available space actually changed.
   */
  private layoutAutoLabels(): void {
    if (!this.board || this.destroyed) return;
    const boardRect = this.boardEl.getBoundingClientRect();
    if (boardRect.width <= 0 || boardRect.height <= 0) return;
    // Re-measure from native anchors on every pass; prior automatic offsets are
    // derived values, not manual state.
    for (const id of this.autoLabelOffsets.keys()) {
      if (this.labelEls.has(id)) this.applyLabelDragOffset(id, [0, 0]);
    }
    try { this.board.update?.(); } catch { /* ignore */ }
    const rectOf = (node: Element | null | undefined): LabelRect | null => {
      if (!node) return null;
      const rect = node.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      return {
        left: rect.left - boardRect.left,
        top: rect.top - boardRect.top,
        right: rect.right - boardRect.left,
        bottom: rect.bottom - boardRect.top,
      };
    };
    const labels = this.spec.objects.flatMap((obj) => {
      if (obj.hidden || !obj.label?.trim()) return [];
      const label = this.labelEls.get(obj.id);
      if (!label) return [];
      const native = rectOf(label.node);
      return native ? [{ id: obj.id, native, manual: Boolean(obj.labelOffset) }] : [];
    });
    const obstacles: LabelRect[] = [];
    for (const obj of this.spec.objects) {
      if (!obj.label?.trim() || obj.kind !== 'point' || obj.hidden) continue;
      const rect = rectOf(this.elements.get(obj.id)?.rendNode);
      if (rect) {
        obstacles.push({ left: rect.left - 3, top: rect.top - 3, right: rect.right + 3, bottom: rect.bottom + 3 });
      }
    }
    const placed = placeMathBoardLabels({ width: boardRect.width, height: boardRect.height, labels, obstacles });
    this.autoLabelOffsets = new Map();
    for (const [id, offset] of placed) {
      if (!offset[0] && !offset[1]) continue;
      this.autoLabelOffsets.set(id, offset);
      this.applyLabelDragOffset(id, offset);
    }
  }

  private updateLabelDrag(point: { x: number; y: number }): void {
    const drag = this.labelDrag;
    if (!drag) return;
    const x = Math.round(Math.max(-400, Math.min(400, drag.startOffset[0] + point.x - drag.startClient.x)) * 10) / 10;
    const y = Math.round(Math.max(-400, Math.min(400, drag.startOffset[1] + point.y - drag.startClient.y)) * 10) / 10;
    drag.current = [x, y];
    drag.moved = drag.moved || x !== drag.startOffset[0] || y !== drag.startOffset[1];
    this.applyLabelDragOffset(drag.id, drag.current);
  }

  private finishLabelDrag(commit: boolean): boolean {
    const drag = this.labelDrag;
    if (!drag) return false;
    this.labelDrag = null;
    this.labelDragPointerId = null;
    if (!drag.moved || !commit) {
      this.applyLabelDragOffset(drag.id, drag.startOffset);
      return true;
    }
    const [dx, dy] = drag.current;
    this.spec = {
      ...this.spec,
      objects: this.spec.objects.map((o) => {
        if (o.id !== drag.id) return o;
        const { labelOffset: _, ...rest } = o;
        return dx === 0 && dy === 0 ? rest : { ...rest, labelOffset: [dx, dy] };
      }),
    };
    this.opts.onChange?.(this.spec);
    return true;
  }

  private handlePointerUp = (evt?: Event) => {
    const point = this.pointerClientFromEvent(evt);
    const pointerId = this.eventPointerId(evt);
    if (this.labelDrag) {
      if (pointerId !== null && pointerId !== this.labelDragPointerId) return;
      if (point && evt?.type !== 'pointercancel') this.updateLabelDrag(point);
      this.finishLabelDrag(evt?.type !== 'pointercancel');
      this.releasePointerClient = null;
      return;
    }
    if (this.sliderPositionDrag) {
      if (pointerId !== null && pointerId !== this.sliderPositionDragPointerId) return;
      if (evt?.type === 'pointercancel') this.cancelSliderPositionDrag();
      else {
        if (point) this.updateSliderPositionDrag(point);
        this.finishSliderPositionDrag();
      }
      this.releasePointerClient = null;
      return;
    }
    if (point) this.releasePointerClient = point;
    else if (this.lastPointerClient) this.releasePointerClient = this.lastPointerClient;
    if (this.pointerUpTimer !== null) window.clearTimeout(this.pointerUpTimer);
    this.pointerUpTimer = window.setTimeout(() => {
      this.pointerUpTimer = null;
      this.flushDrags(this.releasePointerClient);
      this.releasePointerClient = null;
    }, 24);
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
    this.snapKinds = opts.snapKinds ?? DEFAULT_SNAPS;
    this.theme = readMathBoardTheme(host);
    boardCounter += 1;
    this.boardEl = document.createElement('div');
    this.boardEl.id = `mbx-${Date.now().toString(36)}-${boardCounter}`;
    this.boardEl.setAttribute(SURFACE_ATTR, '');
    this.boardEl.className = 'jxgbox';
    this.boardEl.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden;touch-action:none;overscroll-behavior:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;';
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

  shadeIntegral = ({ id, otherId, from, to }: { id: string; otherId?: string; from: number; to: number }) => {
    const board = this.board;
    const compile = (key: string) => {
      const obj = this.spec.objects.find(o => o.id === key);
      return obj?.kind === 'function' && compileNumericExpression(obj.expr);
    };
    const first = compile(id), second = otherId ? compile(otherId) : () => 0;
    if (!board || !first || !second || from === to) return;
    const scope = this.liveScope();
    const xs: number[] = [], ys: number[] = [];
    for (const [side, sample] of [first,second].entries()) {
      for (let i = 0; i <= 200; i++) {
        const t = (side === 0 ? i : 200 - i) / 200;
        scope.x = from + (to - from) * t;
        const value = sample(scope);
        if (value === null) return;
        xs.push(scope.x);
        ys.push(value);
      }
    }
    xs.push(xs[0]);
    ys.push(ys[0]);
    const shape = board.create('curve', [xs, ys], {
      fixed: true, highlight: false, withLabel: false, strokeWidth: 0,
      fillColor: this.theme.primary, fillOpacity: 0.24, layer: 2,
    });
    shape.rendNode?.setAttribute('data-mb-integral-area', '');
    return () => {
      if (board === this.board && board.objects?.[shape.id]) board.removeObject(shape);
    };
  };

  setSpec = (spec: MathBoardSpec): void => {
    if (this.destroyed) return;
    const nextKey = this.computeStructuralKey(spec);
    if (nextKey !== this.structuralKey) {
      // AI tools often replace objects AND the requested viewport in one call.
      // That is a structural rebuild; keep the incoming viewport instead of
      // silently preserving the previous board camera (which discarded AI
      // ranges and could feed a stale non-square range back to the store).
      const requestedViewport =
        !sameRanges(spec.viewport, this.spec.viewport) ||
        spec.viewport.showGrid !== this.spec.viewport.showGrid ||
        spec.viewport.showAxes !== this.spec.viewport.showAxes
          ? spec.viewport
          : null;
      this.spec = spec;
      this.rebuild(requestedViewport);
      if (!sameRanges(spec.viewport, this.spec.viewport)) {
        this.opts.onChange?.(this.spec);
      }
      return;
    }
    const prevViewport = this.spec.viewport;
    const fittedViewport = fitViewportToAspect(
      spec.viewport,
      this.boardEl.clientWidth,
      this.boardEl.clientHeight,
    );
    const fittedSpec = sameRanges(spec.viewport, fittedViewport)
      ? spec
      : { ...spec, viewport: fittedViewport };
    this.spec = fittedSpec;
    // Inspector/undo/reset changes can remove or edit `labelOffset` without
    // changing the geometry's structural key. Re-paint every existing label from
    // its native anchor offset so a cleared offset truly returns to native
    // placement, and edited values take effect immediately.
    this.syncLabelOffsets();
    this.syncLiveValues();
    // Parameter sliders live in the side panel, not as JSXGraph elements, so
    // changing one arrives here as a non-structural spec update. JSXGraph only
    // re-evaluates dependent point/function callbacks during a board update;
    // without this explicit refresh the stored value changes while geometry
    // stays stale (especially slider-dependent points, which are not draggable).
    try { this.board?.update?.(); } catch { /* ignore */ }
    if (!sameRanges(spec.viewport, fittedViewport)) this.opts.onChange?.(fittedSpec);
    if (fittedSpec.viewport && (!prevViewport || !sameRanges(fittedSpec.viewport, prevViewport) || fittedSpec.viewport.showGrid !== prevViewport.showGrid || fittedSpec.viewport.showAxes !== prevViewport.showAxes)) {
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

  setSnapEnabled = (enabled: boolean, kinds = this.snapKinds): void => {
    this.snapKinds = kinds;
    this.snapEnabled = enabled !== false;
    this.opts.snapEnabled = this.snapEnabled;
  };

  setTool = (tool: MathBoardTool): void => {
    if (this.tool === tool) return;
    this.press = null;
    this.cycle = null;
    this.tool = tool;
    this.opts.tool = tool;
    this.applyToolMode();
  };

  /**
   * Tool changes only affect interaction flags. Keep all compiled geometry,
   * labels and DOM nodes alive instead of tearing down and rebuilding the
   * complete JSXGraph board for every pen/tool switch.
   */
  private applyToolMode(): void {
    const board = this.board;
    if (!board) return;
    const selecting = this.interactive && this.tool === 'select';
    const sliderNames = new Set(
      this.spec.objects.filter((o): o is MathBoardSlider => o.kind === 'slider').map((o) => o.name),
    );
    try {
      board.setAttribute?.({
        pan: {
          enabled: this.interactive,
          needShift: false,
          needTwoFingers: this.tool !== 'select',
        },
      });
    } catch { /* ignore */ }
    for (const obj of this.spec.objects) {
      const el = this.elements.get(obj.id);
      if (!el) continue;
      const attrs: Record<string, unknown> = { highlight: selecting };
      if (obj.kind === 'point' && !obj.construct) {
        attrs.fixed = !(selecting && isFreeDraggablePoint(obj, sliderNames));
      }
      try { el.setAttribute?.(attrs); } catch { /* ignore */ }
    }
    try { board.update?.(); } catch { /* ignore */ }
  }

  setSurfaceClick = (fn: ((x: number, y: number, hits?: string[]) => void) | undefined): void => {
    this.opts.onSurfaceClick = fn;
  };

  zoomReset = (): void => {
    if (!this.board) return;
    const { showGrid, showAxes } = this.spec.viewport;
    const viewport = fitViewportToAspect(
      { ...createMathBoardViewport(), showGrid, showAxes },
      this.boardEl.clientWidth,
      this.boardEl.clientHeight,
    );
    const changed = !sameRanges(this.spec.viewport, viewport);
    this.spec = { ...this.spec, viewport };
    this.applySpecViewport(true);
    if (changed) this.opts.onChange?.(this.spec);
  };

  /** Rank visible geometry in screen pixels, independently of JSXGraph's
   * drag priority, focus styling and the SVG element receiving the event. */
  private nearby(p: WorldPoint, kinds: readonly SnapKind[], pixels: number, excludeId?: string) {
    const radius = pixels / Math.max(1e-9,Math.abs(this.board.unitX));
    const candidates: (WorldPoint & { id: string; kind: SnapKind; distance: number })[] = [];
    const add = (id: string, kind: SnapKind, q: WorldPoint | null) => {
      if (!q) return;
      const distance = Math.hypot(q.x-p.x,q.y-p.y);
      if (distance <= radius) candidates.push({ ...q, id,kind,distance });
    };
    const position = (el: JxgElement) => ({x:Number(el.X()),y:Number(el.Y())});
    for (const o of this.spec.objects) {
      if (o.hidden || o.id === excludeId || o.kind === 'point' && o.helper) continue;
      if (excludeId && objectRefs(o).includes(excludeId)) continue;
      const el = this.elements.get(o.id);
      if (!el) continue;
      try {
        if (o.kind === 'point' && kinds.includes('point')) {
          add(o.id,'point',position(el));
        } else if (o.kind === 'function' && kinds.includes('curve') && el.points) {
          add(o.id,'curve',projectCurve(p,el.points,el.numberPoints ?? el.points.length,radius));
        } else if (o.kind === 'circle' && kinds.includes('curve')) {
          const a = position(el.center);
          const t = el.Radius()/Math.hypot(p.x-a.x,p.y-a.y);
          add(o.id,'curve',{x:a.x+t*(p.x-a.x),y:a.y+t*(p.y-a.y)});
        } else if (o.kind === 'line' || o.kind === 'segment' || o.kind === 'ray' || o.kind === 'vector' || o.kind === 'polygon') {
          if (!kinds.includes('line') && !kinds.includes('midpoint')) continue;
          const edge = (a: WorldPoint, b: WorldPoint, kind: 'line' | 'segment' | 'ray' | 'vector') => {
            if (kinds.includes('midpoint') && (kind === 'segment' || kind === 'vector'))
              add(o.id,'midpoint',{x:(a.x+b.x)/2,y:(a.y+b.y)/2});
            if (kinds.includes('line')) add(o.id,'line',projectLine(p,a,b,kind));
          };
          if (o.kind === 'polygon') {
            const pts = o.vertices.map(id => position(this.elements.get(id)));
            pts.forEach((a,i) => edge(a,pts[(i+1)%pts.length],'segment'));
          } else edge(position(el.point1),position(el.point2),o.kind);
        }
      } catch { /* Incomplete constructions can lack coordinates for this frame. */ }
    }
    const rank = (kind: SnapKind) => kind === 'point' ? 0 : kind === 'midpoint' ? 1 : 2;
    return candidates.sort((a,b) => rank(a.kind)-rank(b.kind) || a.distance-b.distance);
  }

  private hitIds(clientX: number, clientY: number): string[] {
    const p = this.boardWorldAtClient({x:clientX,y:clientY});
    if (!p || !this.board) return [];
    const ids = new Set(this.nearby(p,['point','line','curve'],HIT_RADIUS_PX).map(hit => hit.id));
    const label = this.labelIdAtTarget(document.elementFromPoint(clientX,clientY));
    if (label) ids.add(label);
    // Native touch precision can include a point nearly 30px away. Do not
    // mix that changing radius with the pixel-ranked paths and points above.
    // Keep native area, angle and measurement hits for the other shapes.
    try {
      let native: Set<JxgElement> | undefined;
      for (const o of this.spec.objects) {
        if (o.hidden || ids.has(o.id) ||
            (o.kind !== 'polygon' && o.kind !== 'angle' && o.kind !== 'measure' && o.kind !== 'slider')) continue;
        native ??= new Set(this.board.getAllObjectsUnderMouse?.({clientX,clientY}) ?? []);
        const el = this.elements.get(o.id);
        if (el && (native.has(el) || native.has(el.glider) || native.has(el.rendNode))) ids.add(o.id);
      }
    } catch { /* Native hit testing can fail during a JSXGraph update. */ }
    return [...ids];
  }

  getObjectIdAtClientPoint = (clientX: number, clientY: number): string | null => {
    const ids = this.hitIds(clientX,clientY);
    // Respect a previous choice at this overlap. A selection elsewhere
    // shouldn't steal the context menu from a point under the pointer.
    const last = this.cycle;
    if (last && last.ids[last.index] === this.selectedId && ids.includes(this.selectedId) &&
        Math.hypot(clientX-last.x,clientY-last.y) <= TAP_TOLERANCE_PX) return this.selectedId;
    return ids[0] ?? null;
  };

  resolveSnap = (x: number, y: number, excludeId?: string): SnapTarget | null => {
    if (!this.board || !this.snapEnabled || !this.interactive || this.destroyed || this.touchCamera) return null;
    // With point attraction off, pressing the dot itself still selects it.
    // Suppress other magnets there so the preview never suggests a new vertex.
    if (!excludeId && !this.snapKinds.includes('point') && this.findNearestPointId(x,y)) return null;
    const hit = this.nearby({x,y},this.snapKinds,SNAP_RADIUS_PX,excludeId)[0];
    if (!hit && !this.snapKinds.includes('grid')) return null;
    const q = hit ?? snapMathBoardToGrid(x,y,viewportFromBoard(this.board,this.spec.viewport));
    const pointId = hit?.kind === 'point' ? hit.id : excludeId ? null
      : this.findNearestPointId(q.x,q.y,EXACT_POINT_PX);
    return { x:q.x, y:q.y, kind:pointId ? 'point' : hit?.kind ?? 'grid', pointId };
  };

  getObjectClientCenter = (id: string): { x: number; y: number } | null => {
    if (!this.board || this.destroyed) return null;
    const el = this.elements.get(id);
    if (!el) return null;
    try {
      let left = Infinity;
      let top = Infinity;
      let right = -Infinity;
      let bottom = -Infinity;
      const add = (value: unknown) => {
        if (Array.isArray(value)) {
          value.forEach(add);
          return;
        }
        if (!(value instanceof Element)) return;
        const rect = value.getBoundingClientRect();
        if (rect.width <= 0 && rect.height <= 0) return;
        left = Math.min(left, rect.left);
        top = Math.min(top, rect.top);
        right = Math.max(right, rect.right);
        bottom = Math.max(bottom, rect.bottom);
      };
      add(el.rendNode);
      add(el.glider?.rendNode);
      if (!Number.isFinite(left)) return null;
      return { x: (left + right) / 2, y: (top + bottom) / 2 };
    } catch {
      return null;
    }
  };

  getSnapPreviewAtClientPoint = (
    clientX: number,
    clientY: number,
    options?: { excludeId?: string },
  ): MathBoardSnapPreview | null => {
    if (!this.board || !this.interactive || this.destroyed) return null;
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
    try {
      const coords = this.board.getUsrCoordsOfMouse?.({ clientX, clientY }) as number[] | undefined;
      const x = Array.isArray(coords) ? Number(coords[0]) : NaN;
      const y = Array.isArray(coords) ? Number(coords[1]) : NaN;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      const offset = options?.excludeId ? this.dragOffsets.get(options.excludeId) : null;
      const target = this.resolveSnap(x+(offset?.x ?? 0),y+(offset?.y ?? 0),options?.excludeId);
      if (!target) return null;
      const {x:targetX,y:targetY} = target;
      const rect = this.boardEl.getBoundingClientRect();
      const vp = viewportFromBoard(this.board, this.spec.viewport);
      if (rect.width <= 0 || rect.height <= 0 || vp.xMax === vp.xMin || vp.yMax === vp.yMin) return null;
      return {
        ...target,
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
    const viewport: MathBoardViewport = {
      ...current,
      xMin: cx - halfX,
      xMax: cx + halfX,
      yMin: cy - halfY,
      yMax: cy + halfY,
    };
    // Header zoom buttons are persisted like zoomFit: update the spec first so
    // onBoardBoundingBox does not discard the change, then notify the view/store.
    // (The view treats viewport-only changes as non-undoable camera state.)
    this.spec = { ...this.spec, viewport };
    this.lastAppliedViewport = viewport;
    this.setBoardBoundingBox(viewport);
    this.opts.onChange?.(this.spec);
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

  findNearestPointId = (x: number, y: number, pixels = 5): string | null => {
    if (!this.board) return null;
    return this.nearby({x,y},['point'],pixels)[0]?.id ?? null;
  };

  getDraggedPointId = (): string | undefined => this.dragStarts.keys().next().value;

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
    this.labelEls.clear();
    this.labelDrag = null;
    this.labelDragPointerId = null;
    this.dragDirty.clear();
    this.dragStarts.clear();
    this.dragOffsets.clear();
    this.sliderPositionDrag = null;
    this.sliderPositionDragPointerId = null;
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

  /**
   * Intercept wheel/trackpad gestures in capture phase before JSXGraph's own
   * bubble listener so Windows Precision Touchpad two-finger swipes pan smoothly
   * in both X and Y, while pinch (`ctrlKey` + pixel delta) and classic mouse
   * wheel zoom cleanly around the cursor point with aspect ratio preserved.
   */
  private handleWheel = (evt: WheelEvent): void => {
    if (!this.interactive || !this.board || this.destroyed) return;
    const action = this.wheelLatch.classify(evt);
    if (action === 'ignore') return;
    const width = this.boardEl.clientWidth;
    const height = this.boardEl.clientHeight;
    if (!(width > 0) || !(height > 0)) return;
    evt.preventDefault();
    evt.stopPropagation();
    const { dx, dy, isPinch } = normalizeWheelDeltas(evt);
    const current = viewportFromBoard(this.board, this.spec.viewport);
    let nextViewport: MathBoardViewport;
    if (action === 'zoom') {
      if (!dy) return;
      const rect = this.boardEl.getBoundingClientRect();
      const ratioX = rect.width > 0 ? (evt.clientX - rect.left) / rect.width : 0.5;
      const ratioY = rect.height > 0 ? (evt.clientY - rect.top) / rect.height : 0.5;
      nextViewport = computeZoomedViewportAtPoint(current, dy, ratioX, ratioY, {
        isPinch,
        minSpan: MIN_ZOOM_SPAN,
        maxSpan: MAX_BBOX_SPAN,
      });
    } else {
      if (!dx && !dy) return;
      nextViewport = computePannedViewport(current, dx, dy, width, height);
    }
    if (sameRanges(current, nextViewport)) return;
    this.setBoardBoundingBox(nextViewport);
    this.onBoardBoundingBox();
  };

  private attachPointerListener(): void {
    try {
      this.boardEl.addEventListener('wheel', this.handleWheel, { passive: false, capture: true });
      window.addEventListener('pointerdown', this.handlePointerDown, true);
      window.addEventListener('pointermove', this.handlePointerCoordinate, true);
      window.addEventListener('touchstart', this.handlePointerCoordinate, true);
      window.addEventListener('touchmove', this.handlePointerCoordinate, true);
      window.addEventListener('pointerup', this.finishTouch, true);
      window.addEventListener('pointercancel', this.finishTouch, true);
      window.addEventListener('pointerup', this.handlePointerUp);
      window.addEventListener('mouseup', this.handlePointerUp);
      window.addEventListener('touchend', this.handlePointerUp);
      window.addEventListener('pointercancel', this.handlePointerUp);
    } catch { /* ignore */ }
  }

  private detachPointerListener(): void {
    this.cycle = null;
    this.press = null;
    if (this.touchFrame !== null) cancelAnimationFrame(this.touchFrame);
    this.touchFrame = null;
    this.touchCamera = null;
    this.touches.clear();
    this.pendingTap = null;
    try {
      this.boardEl.removeEventListener('wheel', this.handleWheel, { capture: true });
      this.wheelLatch.reset();
      window.removeEventListener('pointerdown', this.handlePointerDown, true);
      window.removeEventListener('pointermove', this.handlePointerCoordinate, true);
      window.removeEventListener('touchstart', this.handlePointerCoordinate, true);
      window.removeEventListener('touchmove', this.handlePointerCoordinate, true);
      window.removeEventListener('pointerup', this.finishTouch, true);
      window.removeEventListener('pointercancel', this.finishTouch, true);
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
            const beforeResize = this.spec.viewport;
            try {
              this.board.resizeContainer(w, h, true, true);
            } catch { /* ignore */ }
            // A container resize changes pixels-per-unit differently on each
            // axis. Refit the viewport around its centre so x/y keep identical
            // unit lengths (circles stay circles) and persist the actual range.
            const current = viewportFromBoard(this.board, beforeResize);
            const fitted = fitViewportToAspect(current, w, h);
            const viewportChanged = !sameRanges(fitted, beforeResize);
            this.spec = { ...this.spec, viewport: fitted };
            this.setBoardBoundingBox(fitted);
            try { this.board.update?.(); } catch { /* ignore */ }
            this.layoutAutoLabels();
            if (viewportChanged) this.opts.onChange?.(this.spec);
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
      if (o.kind === 'unresolved') return o.id;
      // labelOffset is presentational only. Changing/resetting a label must not
      // rebuild geometry or re-derive any auto-placed anchors.
      const { labelOffset: _labelOffset, algebraInput: _algebraInput, ...geometry } = o;
      if (geometry.kind === 'slider') return { ...geometry, value: 0 };
      if (isFreeDraggablePoint(geometry, sliderNames)) return { ...geometry, x: '#', y: '#' };
      return geometry;
    });
    return JSON.stringify({
      objects,
      complex: spec.mode === 'complex',
      showGrid: spec.viewport.showGrid,
      showAxes: spec.viewport.showAxes,
      interactive: this.interactive,
      theme: this.theme.primary + '|' + this.theme.background + '|' + this.theme.text,
    });
  }

  private rebuild(preferredViewport: MathBoardViewport | null = null): void {
    this.cycle = null;
    this.press = null;
    if (this.destroyed) return;
    let preserved: MathBoardViewport | null = null;
    if (this.board) preserved = preferredViewport ?? viewportFromBoard(this.board, this.spec.viewport);
    else if (preferredViewport) preserved = preferredViewport;
    this.boardEl.querySelectorAll('svg').forEach((n) => n.remove());
    this.freeBoard();
    this.structuralKey = this.computeStructuralKey(this.spec);
    this.buildBoard(false, preserved);
  }

  private buildBoard(initial: boolean, preserved?: MathBoardViewport | null): void {
    this.elements.clear();
    this.labelEls.clear();
    this.autoLabelOffsets.clear();
    this.warnings = [];
    this.dragDirty.clear();
    this.dragStarts.clear();
    this.dragOffsets.clear();
    this.sliderPositionDrag = null;
    this.labelDrag = null;
    this.detachPointerListener();
    const vp = fitViewportToAspect(
      preserved ?? this.spec.viewport,
      this.boardEl.clientWidth,
      this.boardEl.clientHeight,
    );
    this.spec = { ...this.spec, viewport: vp };
    this.lastAppliedViewport = { ...vp };
    const { showGrid, showAxes } = this.spec.viewport;
    const theme = this.theme;
    const gridTickDistance = commonGridTickDistance(
      vp,
      this.boardEl.clientWidth,
      this.boardEl.clientHeight,
    );
    this.gridTickDistance = gridTickDistance;
    const axisStyle = {
      strokeColor: theme.axis,
      strokeWidth: 1,
      highlight: false,
      ticks: {
        strokeColor: theme.axis,
        // Both axes share one world-space interval; automatic per-axis tick
        // selection produces rectangular grid cells on wide/short boards.
        ticksDistance: gridTickDistance,
        insertTicks: false,
        minorTicks: 0,
        label: { strokeColor: theme.muted, fontSize: 11 },
      },
    };
    let board: JxgBoard = null;
    try {
      const boardOptions: Record<string, unknown> = {
        boundingbox: [vp.xMin, vp.yMax, vp.xMax, vp.yMin],
        // JSXGraph initBoard/setAttribute reads lowercase `keepaspectratio`.
        // The camelCase name is only an attribute default and does not enable
        // the square-unit constraint for wheel zoom / pinch / setBoundingBox.
        keepaspectratio: true,
        showCopyright: false,
        showNavigation: false,
        showInfobox: false,
        showClearTraces: false,
        axis: showAxes,
        grid: showGrid ? { strokeColor: theme.grid, strokeWidth: 1, highlight: false } : false,
        // JSXGraph owns single-pointer input and the legacy touch fallback.
        // PointerEvent pairs use a common midpoint for pan and proportional zoom.
        pan: {
          enabled: this.interactive,
          needShift: false,
          needTwoFingers: this.tool !== 'select',
        },
        zoom: { enabled: this.interactive, wheel: this.interactive, needShift: false, pinch: this.interactive, factorX: 1.2, factorY: 1.2 },
        resize: { enabled: false, throttle: 120 },
        backgroundColor: theme.background,
      };
      if (showAxes) {
        boardOptions.defaultAxes = {
          x: this.spec.mode === 'complex' ? { ...axisStyle, name: 'Re', withLabel: true, label: { position: 'rt', offset: [-26, 16], strokeColor: theme.text } } : axisStyle,
          y: { ...axisStyle, ...(this.spec.mode === 'complex' ? { name: 'Im', withLabel: true, label: { position: 'rt', offset: [10, -44], strokeColor: theme.text } } : {}), ticks: { ...axisStyle.ticks, label: { ...axisStyle.ticks.label } } },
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
      if (obj.kind === 'unresolved') continue;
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
    this.layoutAutoLabels();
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
      el.on('down', (event?: MouseEvent) => {
        if (event?.button != null && event.button !== 0) return;
        // Real pointer presses settle on release. Keep the native fallback
        // for JSXGraph activations without a browser PointerEvent.
        if (!this.interactive || this.tool !== 'select' || this.press || this.touchCamera) return;
        this.opts.onSelect?.(id);
      });
    } catch { /* ignore */ }
  }

  private pointAttrs(obj: MathBoardObject, color: string, draggable: boolean): Record<string, unknown> {
    const label = obj.label?.trim() || '';
    const renderedName = renderedLabelName(label);
    return {
      size: 4,
      fillColor: color,
      strokeColor: this.theme.background,
      strokeWidth: 2,
      highlightFillColor: color,
      highlightStrokeColor: this.theme.background,
      highlightStrokeWidth: 2.5,
      name: renderedName,
      withLabel: Boolean(label),
      label: {
        fontSize: 13,
        strokeColor: this.theme.text,
        highlightStrokeColor: this.theme.text,
        offset: [8, 8],
        ...(obj.label ? { position: 'rt' } : {}),
        ...katexLabelAttributes(label),
      },
      showInfobox: false,
      fixed: !draggable,
      visible: obj.hidden !== true,
      highlight: this.interactive && this.tool === 'select',
    };
  }

  private lineAttrs(obj: MathBoardObject, color: string, defaultWidth = 2.5): Record<string, unknown> {
    const label = obj.label?.trim() || '';
    const renderedName = renderedLabelName(label);
    const strokeWidth = 'strokeWidth' in obj && typeof obj.strokeWidth === 'number' ? obj.strokeWidth : defaultWidth;
    const dashed = 'dashed' in obj && obj.dashed === true;
    return {
      strokeColor: color,
      strokeWidth,
      highlightStrokeColor: color,
      highlightStrokeWidth: strokeWidth + 1,
      dash: dashed ? 2 : 0,
      fixed: true,
      name: renderedName,
      withLabel: Boolean(label),
      label: {
        fontSize: 13,
        strokeColor: this.theme.text,
        highlightStrokeColor: this.theme.text,
        ...katexLabelAttributes(label),
      },
      showInfobox: false,
      visible: obj.hidden !== true,
      highlight: this.interactive && this.tool === 'select',
    };
  }

  private liveScope(): Record<string, number> {
    // Sliders moved into the dedicated left parameter panel and are no longer
    // drawn on the geometry surface. Their values still drive every
    // expression/point/curve through this scope; only the UI control renders.
    const scope: Record<string, number> = {};
    for (const obj of this.spec.objects) {
      if (obj.kind === 'slider' && Number.isFinite(obj.value)) scope[obj.name] = obj.value;
    }
    return scope;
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
      // Sliders are controls in the left slider panel, never canvas geometry.
      case 'slider': break;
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
    this.registerLabel(obj.id);
  }

  /** Native JSXGraph label nodes can be dragged independently of geometry. */
  private registerLabel(id: string): void {
    const el = this.elements.get(id) as any;
    const labelEl = el?.label ?? el?.subs?.label;
    const node = labelEl?.rendNode;
    if (!el || !(node instanceof Element)) return;
    const obj = this.spec.objects.find((o) => o.id === id);
    // Capture the native anchor offset BEFORE applying a persisted drag. It
    // differs by geometry kind (point [8,8], line/circle/slider [10,10]).
    // Stored labelOffset is only the user's screen-pixel displacement from
    // this native layout, never an absolute replacement for it.
    const native = labelEl.evalVisProp?.('offset') ?? labelEl.visProp?.offset;
    const base: [number, number] = [
      Number.isFinite(Number(native?.[0])) ? Number(native[0]) : 0,
      Number.isFinite(Number(native?.[1])) ? Number(native[1]) : 0,
    ];
    this.labelEls.set(id, { el: labelEl, node, base, appliedOffset: [0, 0] });
    const stored = obj?.labelOffset;
    if (stored) {
      this.applyLabelDragOffset(id, [stored[0] ?? 0, stored[1] ?? 0]);
    }
  }

  /** Probe and render with the same solver, without inserting temporary board objects. */
  hasSecondIntersection = (a: string, b: string): boolean =>
    !!this.intersectionPair(a, b)?.solve(1);

  private intersectionPair(first: string, second: string) {
    const a = this.elements.get(first), b = this.elements.get(second);
    if (!a || !b) return null;
    const curve = [a,b].find(el => el.elType === 'curve');
    const path = curve ? this.spec.objects.find(o => o.id === (curve === a ? second : first)) : undefined;
    if (curve && Array.isArray(curve.dataX) && path &&
        (path.kind === 'line' || path.kind === 'segment' || path.kind === 'ray' || path.kind === 'vector')) {
      // JSXGraph reads points[0].usrCoords even before an implicit curve has
      // allocated any points. Its source segments are already available here.
      const line = curve === a ? b : a;
      const solve = (index: number) => intersectLevelSetLine(curve.dataX, curve.dataY, line.stdform, index,
        path.kind === 'line' ? undefined : {
          start: [line.point1.X(),line.point1.Y()], end: [line.point2.X(),line.point2.Y()],
          ray: path.kind === 'ray',
        });
      return { a, b, solve };
    }
    // JSXGraph exposes its own intersection constraint factory at runtime
    // but omits it from the Geometry declaration. Use its native ordering.
    const geometry = JXG.Math.Geometry as typeof JXG.Math.Geometry & {
      intersectionFunction(board: JxgBoard, a: JxgElement, b: JxgElement, index: number,
        seed: number, alwaysIntersect: boolean): () => { usrCoords?: number[] } | number[];
    };
    const read = (index: number): [number,number] | null => {
      if (curve && !curve.points?.[0]) return null;
      const value = geometry.intersectionFunction(this.board, a, b, index, 0, true)();
      const coords = Array.isArray(value) ? value : value.usrCoords;
      if (!coords?.[0] || !Number.isFinite(coords[1]) || !Number.isFinite(coords[2])) return null;
      return [coords[1],coords[2]];
    };
    const solve = (index: number) => {
      const hit = read(index);
      if (!hit || index !== 1) return hit;
      const origin = read(0);
      if (!origin) return null;
      // A sampled vertex or closed curve seam can produce the same hit twice.
      const distinct = (p: [number,number]) =>
        Math.hypot(p[0]-origin[0], p[1]-origin[1]) * Math.abs(this.board.unitX) > 0.05;
      if (distinct(hit)) return hit;
      const next = curve && read(2);
      return next && distinct(next) ? next : null;
    };
    return { a, b, solve };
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
        const pair = this.intersectionPair(c.a, c.b);
        if (!pair) throw new Error('交点引用的对象不存在');
        const { a, b, solve } = pair;
        const index = Math.max(0, Math.round(c.index ?? 0));
        if (a.elType === 'curve' || b.elType === 'curve') {
          // Keep the constraint live even if a slider or the camera temporarily
          // moves every sample out of view. No placeholder coordinates are saved.
          el = board.create('point', [() => solve(index) ?? [NaN, NaN]], attrs);
          a.addChild(el);
          b.addChild(el);
          el.setParents([a.id,b.id]);
        } else {
          el = board.create('intersection', [a, b, index], attrs);
        }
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
    const sliderNames = new Set(
      this.spec.objects.filter((o): o is MathBoardSlider => o.kind === 'slider').map((o) => o.name),
    );
    // A point created with a drawing tool must still be a native free point
    // with drag handlers when setTool later unfixes it in place.
    if (this.interactive && isFreeDraggablePoint(obj, sliderNames)) {
      const scope = this.liveScope();
      const xVal = fx(scope), yVal = fy(scope);
      if (xVal === null || yVal === null) {
        this.pushWarning(obj.id, `点 ${label || obj.id} 的坐标无法求值，已跳过`);
        return;
      }
      const el = board.create('point', [xVal, yVal], this.pointAttrs(obj, color, this.tool === 'select'));
      this.elements.set(obj.id, el);
      this.maybeOnSelect(el, obj.id);
      // JSXGraph can finalize a drag in its own pointer-up handler after the
      // window pointerup listener has already flushed. Remember the down
      // position and also flush from the element's `up` event; this makes
      // release snapping deterministic without snapping a plain click/select.
      el.on('down', (event?: MouseEvent) => {
        if (event?.button != null && event.button !== 0) return;
        if (this.tool !== 'select') return;
        try {
          const sx = Number(el.X());
          const sy = Number(el.Y());
          if (Number.isFinite(sx) && Number.isFinite(sy)) {
            this.dragStarts.set(obj.id, { x: sx, y: sy });
            const pointer = this.lastPointerClient;
            if (pointer && this.board) {
              const world = this.board.getUsrCoordsOfMouse?.({
                clientX: pointer.x,
                clientY: pointer.y,
              });
              const wx = Number(world?.[0]);
              const wy = Number(world?.[1]);
              if (Number.isFinite(wx) && Number.isFinite(wy)) {
                // Preserve the grab offset so releasing snaps the point under
                // the pointer, not a point shifted if the user grabbed an edge.
                this.dragOffsets.set(obj.id, { x: sx - wx, y: sy - wy });
              }
            }
          }
        } catch { /* ignore */ }
      });
      el.on('drag', () => {
        if (!this.interactive || this.tool !== 'select' || this.touchCamera) return;
        if (!this.dragDirty.has(obj.id)) {
          this.press = null;
          this.cycle = null;
          this.opts.onSelect?.(obj.id);
        }
        this.dragDirty.add(obj.id);
      });
      el.on('up', () => {
        const start = this.dragStarts.get(obj.id);
        this.dragStarts.delete(obj.id);
        if (!this.interactive || !start) return;
        try {
          const ux = Number(el.X());
          const uy = Number(el.Y());
          if (
            Number.isFinite(ux) &&
            Number.isFinite(uy) &&
            (Math.abs(ux - start.x) > 1e-9 || Math.abs(uy - start.y) > 1e-9)
          ) {
            this.dragDirty.add(obj.id);
            this.handlePointerUp();
          }
        } catch { /* ignore */ }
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
    const parametric = compileParametric(obj.expr);
    if (parametric) {
      let range = parametric(this.liveScope());
      const el = board.create('curve', [
        (t: number) => range?.x(t) ?? NaN, (t: number) => range?.y(t) ?? NaN,
        () => { range = parametric(this.liveScope()); return range?.start ?? 0; },
        () => range?.end ?? 1,
      ], { ...this.lineAttrs(obj, color), highlight: false });
      this.elements.set(obj.id,el);
      this.maybeOnSelect(el,obj.id);
      return;
    }
    const levelSet = compileLevelSet(obj.expr);
    if (levelSet) {
      const el = board.create('curve', [[], []], { ...this.lineAttrs(obj, color, 2.5), highlight: false });
      const domain = compileDomain(obj, 'render');
      let lastKey = '';
      el.updateDataArray = () => {
        const view = viewportFromBoard(board, this.spec.viewport);
        const scope = this.liveScope();
        const key = JSON.stringify([view, scope, board.canvasWidth, board.canvasHeight]);
        if (key === lastKey) return;
        const range = domain(scope, view);
        const data = range ? traceLevelSet(levelSet(scope), { ...view, xMin: range.lo, xMax: range.hi },
          board.canvasWidth, board.canvasHeight) : { xs: [], ys: [] };
        el.dataX = data.xs;
        el.dataY = data.ys;
        lastKey = key;
      };
      el.updateDataArray();
      this.elements.set(obj.id, el);
      this.maybeOnSelect(el, obj.id);
      return;
    }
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
    const domain = compileDomain(obj, 'render');
    // JSXGraph calls the bounds on each update, including native pans and slider previews.
    // Keep a private scope per curve so individual samples never scan the object list.
    let scope = this.liveScope();
    let range = domain(scope, viewportFromBoard(board, this.spec.viewport));
    const refreshRange = () => {
      scope = this.liveScope();
      range = domain(scope, viewportFromBoard(board, this.spec.viewport));
    };
    const graphFn = (x: number): number => {
      if (!range || x < range.lo || x > range.hi) return NaN;
      scope.x = x;
      return fn(scope) ?? NaN;
    };
    // Do not use JSXGraph's string-based 'functiongraph' constructor here:
    // JSXGraph compiles the x-term string "x" through eval/new Function, which
    // the Tauri CSP blocks. The curve silently gets 0 sampled points and no
    // line on Android (and any CSP-locked WebView). Passing plain functions for
    // both the x/y terms through 'curve' avoids eval entirely; graphFn still
    // uses the slider scope refreshed for this curve update.
    const curveParents = [
      (t: number) => t, graphFn,
      () => { refreshRange(); return range?.lo ?? 0; },
      () => { refreshRange(); return range?.hi ?? 1; },
    ];
    const el = board.create('curve', curveParents, attrs);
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
      const angleLabel = obj.label;
      const texLabel = katexSourceForLabel(angleLabel);
      this.addValueText(obj.id, () => texLabel ?? angleLabel, () => v.X() + 0.35, () => v.Y() + 0.65, this.theme.text, false, texLabel !== null);
    }
  }

  private buildMeasure(obj: MathBoardMeasure, color: string): void {
    const board = this.board;
    const label = obj.label?.trim();
    const texLabel = katexSourceForLabel(label);
    const katexEnabled = texLabel !== null;
    const choose = (prefix: string) => (katexEnabled ? texLabel : label ? label : prefix);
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
          if (Math.abs(dx) < 1e-9) return katexEnabled ? `${choose('k')} \\text{ 不存在}` : `${choose('k')} 不存在`;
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
      ...(katexEnabled ? { display: 'html', useKatex: true, parse: false, katexMacros: MATHBOARD_KATEX_MACROS } : {}),
    });
    this.elements.set(obj.id, el);
    this.maybeOnSelect(el, obj.id);
  }

  private addValueText(id: string, textFn: () => string, x: () => number, y: () => number, color: string, register: boolean, katexText = false): void {
    try {
      const el = this.board.create('text', [x, y, textFn], {
        fontSize: 12,
        strokeColor: color,
        fixed: true,
        highlight: false,
        showInfobox: false,
        visible: true,
        cssClass: 'mb-measure-label',
        ...(katexText ? { display: 'html', useKatex: true, parse: false, katexMacros: MATHBOARD_KATEX_MACROS } : {}),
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
      if (obj.kind === 'point' && !obj.construct && isFreeDraggablePoint(obj, sliderNames)) {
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

  private flushDrags(releasePointer?: { x: number; y: number } | null): void {
    if (this.destroyed || !this.interactive || this.dragDirty.size === 0) return;
    const dirty = new Set(this.dragDirty);
    this.dragDirty.clear();
    let releaseWorld: { x: number; y: number } | null = null;
    if (releasePointer && this.board) {
      try {
        const coords = this.board.getUsrCoordsOfMouse({
          clientX: releasePointer.x,
          clientY: releasePointer.y,
        });
        const wx = Number(coords?.[0]);
        const wy = Number(coords?.[1]);
        if (Number.isFinite(wx) && Number.isFinite(wy)) releaseWorld = { x: wx, y: wy };
      } catch { /* fall back to JSXGraph's element position */ }
    }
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
          let rawX = el.X();
          let rawY = el.Y();
          const offset = this.dragOffsets.get(obj.id);
          if (releaseWorld && offset) {
            // JSXGraph throttles its drag updates, so a quick move-release can
            // flush its last-but-one position. Use the actual browser release
            // point (+ grab offset) so snapping is deterministic on every release.
            rawX = releaseWorld.x + offset.x;
            rawY = releaseWorld.y + offset.y;
          }
          const snap = this.resolveSnap(Number(rawX),Number(rawY),obj.id);
          const x = snap ? snap.x : roundMathCoordinate(rawX,2);
          const y = snap ? snap.y : roundMathCoordinate(rawY,2);
          if (!Number.isFinite(x) || !Number.isFinite(y)) return obj;
          if (x === obj.x && y === obj.y) return obj;
          changed = true;
          const { algebraInput: _input, ...point } = obj;
          return { ...point, x, y };
        } catch { return obj; }
      }
      return obj;
    });
    for (const id of dirty) this.dragOffsets.delete(id);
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
    this.cycle = null;
    if (!this.board) return;
    this.applyingBounds = true;
    try {
      // keepaspectratio=true keeps unitX == unitY after zoom bounds or a
      // sidebar/aspect change instead of letting JSXGraph stretch one axis.
      this.board.setBoundingBox([vp.xMin, vp.yMax, vp.xMax, vp.yMin], true);
      this.syncGridTickDistance(vp);
      this.board.update?.();
    } catch { /* ignore */ } finally {
      this.applyingBounds = false;
    }
    this.lastAppliedViewport = viewportFromBoard(this.board, vp);
  }

  /** Keep one shared nice tick interval so rendered grid cells stay square after resizing/zoom. */
  private syncGridTickDistance(vp: MathBoardViewport): void {
    if (!this.board) return;
    const next = commonGridTickDistance(vp, this.boardEl.clientWidth, this.boardEl.clientHeight);
    if (Math.abs(next - this.gridTickDistance) <= Math.max(1e-12, this.gridTickDistance * 1e-9)) return;
    this.gridTickDistance = next;
    for (const key of ['x', 'y'] as const) {
      try {
        (this.board as any).defaultAxes?.[key]?.defaultTicks?.setAttribute?.({
          ticksDistance: next,
          insertTicks: false,
          minorTicks: 0,
        });
      } catch { /* ticks are optional decorations; geometry remains square */ }
    }
    try { this.board.update?.(); } catch { /* ignore */ }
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
    if (this.applyingBounds || this.touchCamera || !this.interactive || this.destroyed) return;
    if (this.viewportTimer !== null) window.clearTimeout(this.viewportTimer);
    this.viewportTimer = window.setTimeout(() => {
      this.viewportTimer = null;
      if (this.destroyed || !this.board) return;
      const rawViewport = viewportFromBoard(this.board, this.spec.viewport);
      const vp = fitViewportToAspect(
        rawViewport,
        this.boardEl.clientWidth,
        this.boardEl.clientHeight,
      );
      if (!sameRanges(rawViewport, vp)) this.setBoardBoundingBox(vp);
      // JSXGraph wheel/pinch zoom changes the board directly. Recompute the
      // shared nice grid interval here, otherwise ruler labels keep the
      // pre-zoom scale until some unrelated resize/setSpec happens.
      this.syncGridTickDistance(vp);
      if (this.lastAppliedViewport && sameRanges(vp, this.lastAppliedViewport)
        && sameRanges(vp, this.spec.viewport)) return;
      this.lastAppliedViewport = vp;
      this.spec = { ...this.spec, viewport: vp };
      this.opts.onChange?.(this.spec);
    }, 240);
  }

  private handleBoardDown(evt: any): void {
    if (!this.interactive || this.destroyed) return;
    if (this.tool === 'select' || this.tool === 'pick') return;
    try {
      const coords = this.board?.getUsrCoordsOfMouse?.(evt);
      const x = Array.isArray(coords) ? Number(coords[0]) : NaN;
      const y = Array.isArray(coords) ? Number(coords[1]) : NaN;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      // A second touch can still turn the first down into a pan or pinch.
      if (evt.pointerType === 'touch') {
        this.pendingTap = { pointerId: evt.pointerId, tool: this.tool, x, y };
      } else {
        this.opts.onSurfaceClick?.(x, y);
      }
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
        const pair = compileParametric(obj.expr)?.(this.liveScope());
        if (pair) {
          for (let i = 0; i <= 128; i++) {
            const t = pair.start + (pair.end-pair.start)*i/128;
            const x = pair.x(t), y = pair.y(t);
            if (Number.isFinite(x) && Number.isFinite(y)) { xs.push(x); ys.push(y); }
          }
          continue;
        }
        if (obj.expr.includes('=')) {
          for (const x of el.dataX ?? []) if (Number.isFinite(x)) xs.push(x);
          for (const y of el.dataY ?? []) if (Number.isFinite(y)) ys.push(y);
          continue;
        }
        const fn = compileNumericExpression(sanitizeFunctionInput(obj.expr));
        if (!fn) continue;
        const scope = this.liveScope();
        const domain = compileDomain(obj, 'render')(scope);
        if (!domain) continue;
        const viewport = viewportFromBoard(this.board, this.spec.viewport);
        const width = viewport.xMax - viewport.xMin;
        const lo = Number.isFinite(domain.lo) ? domain.lo : Math.min(viewport.xMin, domain.hi - width);
        const hi = Number.isFinite(domain.hi) ? domain.hi : Math.max(viewport.xMax, domain.lo + width);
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
// Mount + export wiring
// ---------------------------------------------------------------------------

export function mountMathBoard(container: HTMLElement, options: MathBoardMountOptions): MathBoardHandle {
  return new MathBoardEngine(container, options);
}

// exportBoard.ts never imports the engine; it receives the constructor through
// this factory registration, keeping the dependency between the two one-way.
registerMathBoardEngineFactory((host, options) => new MathBoardEngine(host, options));

// Backward-compatible public export surface: existing imports keep working.
export { exportMathBoardSvg, exportMathBoardPng } from './exportBoard';
