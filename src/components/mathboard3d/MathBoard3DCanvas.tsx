import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from 'react';
import type { MathBoard3DScene, MathBoard3DView } from '@/types/mathboard3d';
import { DEFAULT_MATHBOARD3D_VIEW } from '@/types/mathboard3d';
import {
  MATHBOARD3D_MAX_ZOOM,
  MATHBOARD3D_MIN_ZOOM,
  MATHBOARD3D_PITCH_LIMIT,
} from '@/utils/mathboard3d/scene';
import {
  buildMathBoard3DRender,
  resolveMathBoard3DScene,
  type MathBoard3DPrimitive,
} from '@/utils/mathboard3d/render';
import { buildMathBoard3DSvgString, renderMathBoard3DPng } from '@/utils/mathboard3d/export';
import { cycleHits, type HitCycle } from '@/utils/mathboard/snap';
import { mathBoard3DPinchZoom } from '@/utils/mathboard3d/pinchZoom';
import {
  applyWheelOrbit,
  createWheelGestureLatch,
  normalizeWheelDeltas,
} from '@/utils/canvasWheelGesture';
import { MathText } from '@/components/MathMarkdown';
import { mayContainMath } from '@/utils/mathText';
import { useMathBoard3DTheme } from './useMathBoard3DTheme';

export interface MathBoard3DCanvasHandle {
  exportSvg: () => string;
  exportPng: (scale?: number) => Promise<string>;
  resetView: () => void;
  zoomBy: (factor: number) => void;
  getSvgElement: () => SVGSVGElement | null;
}

export interface MathBoard3DCanvasProps {
  scene: MathBoard3DScene;
  /**
   * Render-only scene for a transient on-graph slider preview. Kept separate
   * from `scene`/sceneRef so camera commits continue to use the persisted
   * values and a preview can never leak into the document.
   */
  previewScene?: MathBoard3DScene | null;
  resolved?: ReturnType<typeof resolveMathBoard3DScene>;
  /** Called with the next scene on orbit/zoom/reset view changes (controlled). */
  onChange?: (next: MathBoard3DScene) => void;
  selectedId?: string | null;
  picking?: boolean;
  onSelect?: (objectId: string | null, hits?: string[]) => void;
  /** Disable orbit/zoom/selection for read-only embeds. Defaults to true. */
  interactive?: boolean;
  /** Render selection highlights; default true. */
  showSelection?: boolean;
  className?: string;
}

const FONT_CLASS: Record<number, string> = {
  10: 'text-jj-10',
  11: 'text-jj-11',
  12: 'text-jj-12',
};

function round2(value: number): string {
  return String(Math.round(value * 100) / 100);
}

function pointsString(points: [number, number][]): string {
  return points.map(([x, y]) => `${round2(x)},${round2(y)}`).join(' ');
}

function PrimitiveNode({ primitive }: { primitive: MathBoard3DPrimitive }): ReactElement {
  const attrs = {
    'data-mb3d-object': primitive.objectId,
    'data-mb3d-type': primitive.type,
    'data-mb3d-layer': primitive.layer,
    'data-mb3d-label': primitive.type === 'text' ? primitive.labelObjectId : undefined,
  };
  switch (primitive.type) {
    case 'polygon':
      return (
        <polygon
          {...attrs}
          points={pointsString(primitive.points)}
          fill={primitive.fill ?? 'none'}
          fillOpacity={primitive.fill && primitive.fill !== 'none' ? primitive.fillOpacity : undefined}
          stroke={primitive.stroke ?? 'none'}
          strokeOpacity={primitive.stroke ? primitive.strokeOpacity : undefined}
          strokeWidth={primitive.stroke ? primitive.strokeWidth : undefined}
          strokeDasharray={primitive.dash}
          strokeLinejoin="round"
        />
      );
    case 'polyline':
      return (
        <polyline
          {...attrs}
          points={pointsString(primitive.points)}
          fill="none"
          stroke={primitive.stroke}
          strokeOpacity={primitive.strokeOpacity}
          strokeWidth={primitive.strokeWidth}
          strokeDasharray={primitive.dash}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'circle':
      return (
        <circle
          {...attrs}
          cx={primitive.cx}
          cy={primitive.cy}
          r={primitive.r}
          fill={primitive.fill ?? 'none'}
          fillOpacity={primitive.fill && primitive.fill !== 'none' ? primitive.fillOpacity : undefined}
          stroke={primitive.stroke ?? 'none'}
          strokeOpacity={primitive.stroke ? primitive.strokeOpacity : undefined}
          strokeWidth={primitive.stroke ? primitive.strokeWidth : undefined}
        />
      );
    case 'text': {
      // Only user labels need HTML. Keep ticks in SVG and the drag target
      // on the measured text, never on a full-canvas transparent overlay.
      if (primitive.labelObjectId && mayContainMath(primitive.text)) {
        return (
          <foreignObject x={primitive.x} y={primitive.y} width={1} height={1} overflow="visible">
            <div {...attrs} className="w-max whitespace-nowrap" style={{
              color: primitive.fill, fontSize: primitive.fontSize, fontWeight: primitive.fontWeight,
              transform: primitive.anchor === 'middle' ? 'translate(-50%, -50%)' : 'translateY(-50%)',
              textShadow: primitive.halo ? '0 0 3px ' + primitive.halo : undefined,
            }}>
              <MathText text={primitive.text} />
            </div>
          </foreignObject>
        );
      }
      const haloWidth = primitive.halo ? primitive.haloWidth ?? 3 : undefined;
      return (
        <text
          {...attrs}
          x={primitive.x}
          y={primitive.y}
          fill={primitive.fill}
          fontSize={primitive.fontSize}
          fontWeight={primitive.fontWeight}
          fontStyle={primitive.italic ? 'italic' : undefined}
          textAnchor={primitive.anchor ?? 'start'}
          dominantBaseline="middle"
          opacity={primitive.opacity}
          paintOrder={primitive.halo ? 'stroke' : undefined}
          stroke={primitive.halo}
          strokeWidth={haloWidth}
          strokeLinejoin="round"
          strokeOpacity={primitive.halo ? 0.92 : undefined}
          className={FONT_CLASS[primitive.fontSize] ?? 'text-jj-12'}
        >
          {primitive.text}
        </text>
      );
    }
    default:
      return <g />;
  }
}

interface GestureState {
  pointerId: number;
  x: number;
  y: number;
  startView: MathBoard3DView;
  moved: boolean;
  downTarget: EventTarget | null;
}

interface PinchState {
  pointers: [number, number];
  startDistance: number;
  startView: MathBoard3DView;
  moved: boolean;
}

interface LabelGestureState {
  pointerId: number;
  pointerType: string;
  id: string;
  x: number;
  y: number;
  startOffset: [number, number];
  current: [number, number];
  moved: boolean;
}

/**
 * Reusable, controlled SVG 3D canvas. Pointer drag orbits (yaw/pitch), wheel
 * zooms; both commit through onChange. Exposes SVG/PNG export and reset view.
 */
export const MathBoard3DCanvas = forwardRef<MathBoard3DCanvasHandle, MathBoard3DCanvasProps>(
  function MathBoard3DCanvas(props, ref) {
    const {
      scene, previewScene = null,
      onChange,
      selectedId = null,
      onSelect,
      picking,
      interactive = true,
      showSelection = true,
      className = '',
    } = props;

    const wrapRef = useRef<HTMLDivElement>(null);
    const svgRef = useRef<SVGSVGElement>(null);
    const [size, setSize] = useState({ width: 960, height: 640 });
    const [override, setOverrideState] = useState<MathBoard3DView | null>(null);
    const [dragging, setDragging] = useState(false);
    const [labelPreview, setLabelPreview] = useState<{ id: string; offset: [number, number] } | null>(null);
    const geometryCacheRef = useRef(new WeakMap<object, {
      draft: boolean;
      resolved: ReturnType<typeof resolveMathBoard3DScene>;
    }>());

    const theme = useMathBoard3DTheme(wrapRef);

    const sceneRef = useRef(scene);
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    const cycleRef = useRef<HitCycle | null>(null);
    useEffect(() => { cycleRef.current = null; }, [picking, scene.view, scene.objects]);
    const onSelectRef = useRef(onSelect);
    onSelectRef.current = onSelect;
    const overrideRef = useRef<MathBoard3DView | null>(null);
    const gestureRef = useRef<GestureState | null>(null);
    const pinchRef = useRef<PinchState | null>(null);
    const pointersRef = useRef(new Map<number, { x: number; y: number }>());
    const labelGestureRef = useRef<LabelGestureState | null>(null);
    const rafRef = useRef<number | null>(null);
    const wheelTimerRef = useRef<number | null>(null);
    const pendingWheelViewRef = useRef<Partial<Pick<MathBoard3DView, 'yaw' | 'pitch' | 'zoom'>> | null>(null);
    const wheelLatchRef = useRef(createWheelGestureLatch());
    const dragRafRef = useRef<number | null>(null);
    const pendingDragViewRef = useRef<MathBoard3DView | null>(null);
    const windowDragCleanupRef = useRef<(() => void) | null>(null);
    const sizeRef = useRef(size);
    sizeRef.current = size;
    const themeRef = useRef(theme);
    themeRef.current = theme;
    const view = override ?? scene.view;

    const applyOverride = useCallback((next: MathBoard3DView | null) => {
      overrideRef.current = next;
      setOverrideState(next);
    }, []);

    const commitScene = useCallback((next: MathBoard3DScene) => {
      sceneRef.current = next;
      onChangeRef.current?.(next);
    }, []);

    const currentView = useCallback((): MathBoard3DView => overrideRef.current ?? sceneRef.current.view, []);

    // Measure the host so SVG coordinates match device pixels (crisp labels).
    useLayoutEffect(() => {
      const el = wrapRef.current;
      if (!el) return undefined;
      const update = () => {
        const rect = el.getBoundingClientRect();
        if (rect.width < 40 || rect.height < 40) return;
        const width = Math.round(rect.width);
        const height = Math.round(rect.height);
        setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
      };
      update();
      if (typeof ResizeObserver !== 'undefined') {
        const ro = new ResizeObserver(update);
        ro.observe(el);
        return () => ro.disconnect();
      }
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }, []);

    // Non-passive wheel handler supporting Windows Precision Touchpad pinch
    // (ctrlKey + pixel delta -> zoom), discrete mouse wheel (zoom), and smooth
    // two-finger trackpad swipes / Shift+wheel (orbit yaw/pitch). Paint the
    // transient override per animation frame, and persist/undo only after the
    // gesture settles so bursts never create dozens of saves or undo entries.
    const clearWheelPending = useCallback(() => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (wheelTimerRef.current !== null) {
        window.clearTimeout(wheelTimerRef.current);
        wheelTimerRef.current = null;
      }
      pendingWheelViewRef.current = null;
      wheelLatchRef.current.reset();
    }, []);

    // A pointer press ends a wheel burst even if its final frame has not painted.
    const finishWheel = useCallback(() => {
      const pending = pendingWheelViewRef.current;
      pendingWheelViewRef.current = null;
      if (!gestureRef.current && !pinchRef.current && pending) {
        const viewNow = overrideRef.current ?? sceneRef.current.view;
        const committed: MathBoard3DView = { ...viewNow, ...pending };
        commitScene({ ...sceneRef.current, view: committed });
      }
      clearWheelPending();
      if (!gestureRef.current && !pinchRef.current) applyOverride(null);
    }, [applyOverride, clearWheelPending, commitScene]);

    useEffect(() => {
      const el = svgRef.current;
      if (!el || !interactive) return undefined;
      const onWheel = (event: WheelEvent) => {
        if (gestureRef.current || pinchRef.current) return;
        const action = wheelLatchRef.current.classify(event);
        if (action === 'ignore') return;
        event.preventDefault();
        const { dx, dy, isPinch } = normalizeWheelDeltas(event);
        const current = overrideRef.current ?? sceneRef.current.view;
        const prevPending = pendingWheelViewRef.current ?? {};
        const base: MathBoard3DView = { ...current, ...prevPending };
        if (action === 'zoom') {
          if (!dy) return;
          const sensitivity = isPinch ? 0.0045 : 0.0014;
          const factor = Math.exp(-dy * sensitivity);
          const zoom = Math.max(MATHBOARD3D_MIN_ZOOM, Math.min(MATHBOARD3D_MAX_ZOOM, base.zoom * factor));
          pendingWheelViewRef.current = { ...prevPending, zoom };
        } else {
          if (!dx && !dy) return;
          const orbited = applyWheelOrbit(base, dx, dy, MATHBOARD3D_PITCH_LIMIT);
          pendingWheelViewRef.current = { ...prevPending, yaw: orbited.yaw, pitch: orbited.pitch };
        }
        if (rafRef.current === null) {
          rafRef.current = requestAnimationFrame(() => {
            rafRef.current = null;
            const pending = pendingWheelViewRef.current;
            if (!pending) return;
            applyOverride({ ...currentView(), ...pending });
          });
        }
        if (wheelTimerRef.current !== null) window.clearTimeout(wheelTimerRef.current);
        wheelTimerRef.current = window.setTimeout(() => {
          finishWheel();
        }, 260);
      };
      el.addEventListener('wheel', onWheel, { passive: false });
      return () => {
        el.removeEventListener('wheel', onWheel);
        clearWheelPending();
      };
    }, [interactive, applyOverride, currentView, finishWheel, clearWheelPending]);

    // A reset or a different controlled scene supersedes a pending wheel burst.
    // The hidden 3D board keeps the same scene when only the dimension changes.
    useLayoutEffect(() => {
      sceneRef.current = scene;
      if (gestureRef.current || pinchRef.current) return;
      if (pendingWheelViewRef.current) clearWheelPending();
      if (overrideRef.current) applyOverride(null);
    }, [scene, applyOverride, clearWheelPending]);

    const stopWindowDragListeners = useCallback(() => {
      windowDragCleanupRef.current?.();
      windowDragCleanupRef.current = null;
    }, []);

    const finishGesture = useCallback((event: { pointerId: number; currentTarget?: EventTarget | null }, canceled: boolean) => {
      const gesture = gestureRef.current;
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      gestureRef.current = null;
      pointersRef.current.delete(event.pointerId);
      stopWindowDragListeners();
      try {
        svgRef.current?.releasePointerCapture?.(event.pointerId);
      } catch {
        // capture may already be released
      }
      setDragging(false);
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      const pendingDrag = pendingDragViewRef.current;
      pendingDragViewRef.current = null;
      const finalView = pendingDrag ?? overrideRef.current;
      if (gesture.moved && !canceled && finalView) {
        commitScene({ ...sceneRef.current, view: finalView });
      }
      applyOverride(null);
      if (!gesture.moved && !canceled) {
        const target = gesture.downTarget;
        const holder = target && typeof (target as Element).closest === 'function'
          ? (target as Element).closest('[data-mb3d-object]')
          : null;
        // Surface meshes contain many faces of a single object. Read the
        // painted stack once per tap, retaining only distinct scene objects.
        const ids = new Set<string>();
        const top = holder?.getAttribute('data-mb3d-object');
        if (top) ids.add(top);
        const svg = svgRef.current;
        if (svg) {
          for (const node of document.elementsFromPoint(gesture.x, gesture.y)) {
            const id = node.getAttribute('data-mb3d-object');
            if (id && svg.contains(node)) ids.add(id);
          }
        }
        const hits = [...ids];
        const cycle = cycleHits(cycleRef.current, hits, gesture.x, gesture.y);
        cycleRef.current = cycle;
        onSelectRef.current?.(cycle ? cycle.ids[cycle.index] : null, hits);
      } else cycleRef.current = null;
    }, [applyOverride, commitScene, stopWindowDragListeners]);

    const applyPointerMoveSample = useCallback((
      pointerId: number,
      clientX: number,
      clientY: number,
      pointerType: string,
      buttons: number,
    ): boolean => {
      // Hover / unrelated pointers must never become the first pinch contact.
      if (!pointersRef.current.has(pointerId)) return false;
      pointersRef.current.set(pointerId, { x: clientX, y: clientY });
      const labelGesture = labelGestureRef.current;
      if (labelGesture) {
        if (labelGesture.pointerId !== pointerId) return false;
        const x = Math.round(Math.max(-400, Math.min(400, labelGesture.startOffset[0] + clientX - labelGesture.x)) * 10) / 10;
        const y = Math.round(Math.max(-400, Math.min(400, labelGesture.startOffset[1] + clientY - labelGesture.y)) * 10) / 10;
        labelGesture.current = [x, y];
        labelGesture.moved = labelGesture.moved || x !== labelGesture.startOffset[0] || y !== labelGesture.startOffset[1];
        setLabelPreview({ id: labelGesture.id, offset: [x, y] });
        return true;
      }
      const pinch = pinchRef.current;
      if (pinch) {
        if (!pinch.pointers.includes(pointerId)) return false;
        const first = pointersRef.current.get(pinch.pointers[0]);
        const second = pointersRef.current.get(pinch.pointers[1]);
        if (!first || !second) return false;
        const distance = Math.hypot(first.x - second.x, first.y - second.y);
        if (!pinch.moved && Math.abs(distance - pinch.startDistance) < 6) return true;
        pinch.moved = true;
        const next: MathBoard3DView = {
          ...pinch.startView,
          zoom: mathBoard3DPinchZoom(
            pinch.startView.zoom,
            pinch.startDistance,
            distance,
            MATHBOARD3D_MIN_ZOOM,
            MATHBOARD3D_MAX_ZOOM,
          ),
        };
        pendingDragViewRef.current = next;
        if (dragRafRef.current === null) {
          dragRafRef.current = requestAnimationFrame(() => {
            dragRafRef.current = null;
            const pending = pendingDragViewRef.current;
            if (pending && (gestureRef.current || pinchRef.current)) applyOverride(pending);
          });
        }
        return true;
      }
      const gesture = gestureRef.current;
      if (!gesture || gesture.pointerId !== pointerId) return false;
      // Settle orphaned mouse drags if pointerup occurred outside the WebView.
      if (pointerType === 'mouse' && buttons === 0) {
        finishGesture({ pointerId }, false);
        return false;
      }
      const dx = clientX - gesture.x;
      const dy = clientY - gesture.y;
      if (!gesture.moved && Math.hypot(dx, dy) < 4) return true;
      gesture.moved = true;
      const next: MathBoard3DView = {
        ...gesture.startView,
        yaw: gesture.startView.yaw - dx * 0.0075,
        pitch: Math.max(-MATHBOARD3D_PITCH_LIMIT, Math.min(MATHBOARD3D_PITCH_LIMIT, gesture.startView.pitch + dy * 0.006)),
      };
      // Coalesce all pointer samples within one animation frame into a single
      // state update so the SVG is rebuilt at most once per frame.
      pendingDragViewRef.current = next;
      if (dragRafRef.current === null) {
        dragRafRef.current = requestAnimationFrame(() => {
          dragRafRef.current = null;
          const pending = pendingDragViewRef.current;
          if (pending && (gestureRef.current || pinchRef.current)) applyOverride(pending);
        });
      }
      return true;
    }, [applyOverride, finishGesture]);

    const finishLabelGesture = useCallback((event: { pointerId: number }, canceled: boolean) => {
      const gesture = labelGestureRef.current;
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      labelGestureRef.current = null;
      pointersRef.current.delete(event.pointerId);
      stopWindowDragListeners();
      try { svgRef.current?.releasePointerCapture?.(event.pointerId); } catch { /* already released */ }
      setLabelPreview(null);
      if (gesture.moved && !canceled) {
        const [dx, dy] = gesture.current;
        commitScene({
          ...sceneRef.current,
          objects: sceneRef.current.objects.map((o) => {
            if (o.id !== gesture.id) return o;
            const { labelOffset: _, ...rest } = o;
            return dx === 0 && dy === 0 ? rest : { ...rest, labelOffset: [dx, dy] };
          }),
        });
      }
    }, [commitScene, stopWindowDragListeners]);

    const finishPinch = useCallback((event: ReactPointerEvent<SVGSVGElement>, canceled: boolean) => {
      const pinch = pinchRef.current;
      if (!pinch || !pinch.pointers.includes(event.pointerId)) return;
      pinchRef.current = null;
      stopWindowDragListeners();
      for (const id of pinch.pointers) {
        pointersRef.current.delete(id);
        try { svgRef.current?.releasePointerCapture?.(id); } catch { /* already released */ }
      }
      setDragging(false);
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      const pending = pendingDragViewRef.current;
      pendingDragViewRef.current = null;
      const finalView = pending ?? overrideRef.current;
      if (pinch.moved && !canceled && finalView) {
        commitScene({ ...sceneRef.current, view: finalView });
      }
      applyOverride(null);
    }, [applyOverride, commitScene, stopWindowDragListeners]);

    const startWindowDragListeners = useCallback(() => {
      if (windowDragCleanupRef.current) return;
      const onMove = (event: PointerEvent) => {
        if (event.target === svgRef.current || (event.target instanceof Node && svgRef.current?.contains(event.target))) {
          return;
        }
        let clientX = event.clientX;
        let clientY = event.clientY;
        try {
          const coalesced = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [];
          if (coalesced.length > 0) {
            clientX = coalesced[coalesced.length - 1].clientX;
            clientY = coalesced[coalesced.length - 1].clientY;
          }
        } catch { /* fall back */ }
        if (applyPointerMoveSample(event.pointerId, clientX, clientY, event.pointerType, event.buttons)) {
          event.preventDefault();
        }
      };
      const settle = (event: PointerEvent, canceled: boolean) => {
        if (labelGestureRef.current?.pointerId === event.pointerId) {
          finishLabelGesture(event, canceled);
        } else if (pinchRef.current?.pointers.includes(event.pointerId)) {
          finishPinch(event as unknown as ReactPointerEvent<SVGSVGElement>, canceled);
        } else if (gestureRef.current?.pointerId === event.pointerId) {
          finishGesture(event, canceled);
        }
      };
      const onUp = (event: PointerEvent) => settle(event, false);
      const onCancel = (event: PointerEvent) => settle(event, true);
      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      windowDragCleanupRef.current = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
      };
    }, [applyPointerMoveSample, finishGesture, finishLabelGesture, finishPinch]);

    const handlePointerDown = useCallback((event: ReactPointerEvent<SVGSVGElement>) => {
      const buttonAllowed = event.button === 0 || (event.pointerType !== 'mouse' && event.button === -1);
      if (!interactive || !buttonAllowed || pinchRef.current) return;
      const labelDrag = labelGestureRef.current;
      if (labelDrag && (labelDrag.pointerType !== 'touch' || event.pointerType !== 'touch')) return;
      if (pendingWheelViewRef.current) finishWheel();
      // A second contact upgrades an orbit or a touch label drag into a pinch.
      const existingPointer = pointersRef.current.entries().next().value;
      if (existingPointer) {
        const [firstId, firstPoint] = existingPointer;
        if (firstId === event.pointerId) return;
        if (gestureRef.current || labelDrag) {
          if (labelDrag) {
            // Keep the first pointer captured, but discard the uncommitted offset.
            labelGestureRef.current = null;
            setLabelPreview(null);
          }
          try { event.currentTarget.setPointerCapture?.(event.pointerId); } catch { /* enhancement */ }
          pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
          const distance = Math.hypot(event.clientX - firstPoint.x, event.clientY - firstPoint.y);
          if (dragRafRef.current !== null) {
            cancelAnimationFrame(dragRafRef.current);
            dragRafRef.current = null;
          }
          pendingDragViewRef.current = null;
          gestureRef.current = null;
          cycleRef.current = null;
          pinchRef.current = {
            pointers: [firstId, event.pointerId],
            startDistance: Math.max(distance, 1),
            startView: currentView(),
            moved: false,
          };
          setDragging(true);
          startWindowDragListeners();
          event.preventDefault();
          return;
        }
        // No owning gesture exists (for example a lost pointerup from an
        // OS-level interruption). Never let stale bookkeeping block new input.
        pointersRef.current.clear();
      }
      if (gestureRef.current || labelDrag) return;
      const labelHolder = typeof (event.target as Element).closest === 'function'
        ? (event.target as Element).closest('[data-mb3d-label]')
        : null;
      const labelId = labelHolder?.getAttribute('data-mb3d-label');
      const labelObject = labelId ? sceneRef.current.objects.find((o) => o.id === labelId) : null;
      if (labelObject && !picking) {
        cycleRef.current = null;
        try { event.currentTarget.setPointerCapture?.(event.pointerId); } catch { /* enhancement */ }
        const startOffset: [number, number] = labelObject.labelOffset
          ? [labelObject.labelOffset[0], labelObject.labelOffset[1]]
          : [0, 0];
        pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        labelGestureRef.current = {
          pointerId: event.pointerId, pointerType: event.pointerType,
          id: labelObject.id, x: event.clientX, y: event.clientY,
          startOffset, current: startOffset, moved: false,
        };
        startWindowDragListeners();
        onSelectRef.current?.(labelObject.id);
        event.preventDefault();
        return;
      }
      try {
        event.currentTarget.setPointerCapture?.(event.pointerId);
      } catch {
        // pointer capture is an enhancement; window fallback listeners keep drag alive
      }
      pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      gestureRef.current = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        startView: currentView(),
        moved: false,
        downTarget: event.target,
      };
      setDragging(true);
      startWindowDragListeners();
      // Prevent native SVG/text drag on Windows WebView2 from interrupting orbit capture.
      event.preventDefault();
    }, [interactive, currentView, finishWheel, startWindowDragListeners, picking]);

    const handlePointerMove = useCallback((event: ReactPointerEvent<SVGSVGElement>) => {
      // Use the newest coalesced pointer sample for the lowest-latency orbit position.
      let clientX = event.clientX;
      let clientY = event.clientY;
      try {
        const native = event.nativeEvent as PointerEvent;
        const coalesced = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [];
        if (coalesced.length > 0) {
          clientX = coalesced[coalesced.length - 1].clientX;
          clientY = coalesced[coalesced.length - 1].clientY;
        }
      } catch {
        // fall back to the dispatched event coordinates
      }
      if (applyPointerMoveSample(event.pointerId, clientX, clientY, event.pointerType, event.buttons)) {
        event.preventDefault();
      }
    }, [applyPointerMoveSample]);

    const handlePointerUp = useCallback((event: ReactPointerEvent<SVGSVGElement>) => {
      if (labelGestureRef.current) finishLabelGesture(event, false);
      else if (pinchRef.current) finishPinch(event, false);
      else finishGesture(event, false);
    }, [finishGesture, finishLabelGesture, finishPinch]);
    const handlePointerCancel = useCallback((event: ReactPointerEvent<SVGSVGElement>) => {
      if (labelGestureRef.current) finishLabelGesture(event, true);
      else if (pinchRef.current) finishPinch(event, true);
      else finishGesture(event, true);
    }, [finishGesture, finishLabelGesture, finishPinch]);
    // Android/WebView can revoke pointer capture without delivering the
    // matching pointerup (for example a palm rejection or an OS gesture).
    // Settle the same cleanup as pointercancel so the next touch is never
    // blocked by a stale orbit/pinch/label owner.
    const handleLostPointerCapture = useCallback((event: ReactPointerEvent<SVGSVGElement>) => {
      if (labelGestureRef.current?.pointerId === event.pointerId) finishLabelGesture(event, true);
      else if (pinchRef.current?.pointers.includes(event.pointerId)) finishPinch(event, true);
      else if (gestureRef.current?.pointerId === event.pointerId) finishGesture(event, true);
    }, [finishGesture, finishLabelGesture, finishPinch]);

    useImperativeHandle(ref, () => ({
      exportSvg: () => buildMathBoard3DSvgString(sceneRef.current, {
        width: sizeRef.current.width,
        height: sizeRef.current.height,
        theme: themeRef.current,
      }),
      exportPng: (scale = 2) => renderMathBoard3DPng(sceneRef.current, {
        width: sizeRef.current.width,
        height: sizeRef.current.height,
        theme: themeRef.current,
        scale,
      }),
      resetView: () => {
        const current = sceneRef.current;
        const nextView: MathBoard3DView = {
          ...current.view,
          yaw: DEFAULT_MATHBOARD3D_VIEW.yaw,
          pitch: DEFAULT_MATHBOARD3D_VIEW.pitch,
          zoom: DEFAULT_MATHBOARD3D_VIEW.zoom,
        };
        applyOverride(null);
        commitScene({ ...current, view: nextView });
      },
      zoomBy: (factor: number) => {
        if (!Number.isFinite(factor) || factor <= 0) return;
        const current = sceneRef.current;
        const nextView: MathBoard3DView = {
          ...current.view,
          zoom: Math.max(MATHBOARD3D_MIN_ZOOM, Math.min(MATHBOARD3D_MAX_ZOOM, current.view.zoom * factor)),
        };
        applyOverride(null);
        commitScene({ ...current, view: nextView });
      },
      getSvgElement: () => svgRef.current,
    }), [applyOverride, commitScene]);

    // Rebuild the projected SVG from the LIVE view (local gesture override
    // included), so geometry moves on every animation frame during orbit/zoom.
    const renderScene = useMemo(() => {
      const visualScene = previewScene ?? scene;
      const base = override ? { ...visualScene, view: override } : visualScene;
      if (!labelPreview) return base;
      return {
        ...base,
        objects: base.objects.map((o) => (
          o.id === labelPreview.id ? { ...o, labelOffset: labelPreview.offset } : o
        )),
      };
    }, [scene, previewScene, override, labelPreview]);
    const draft = override !== null;
    const resolvedGeometry = useMemo(() => {
      // Label drags only change labelOffset; their transient mapped objects
      // array is intentionally not cached here. Camera-only frames retain the
      // exact same objects array and reuse resolved geometry + draft grids.
      if (labelPreview) return undefined;
      if (!draft && !previewScene && props.resolved) return props.resolved;
      const objects = renderScene.objects;
      const cached = geometryCacheRef.current.get(objects);
      if (cached && cached.draft === draft) return cached.resolved;
      const resolved = resolveMathBoard3DScene(renderScene, draft);
      geometryCacheRef.current.set(objects, { draft, resolved });
      return resolved;
    }, [renderScene, draft, labelPreview, previewScene, props.resolved]);
    const render = useMemo(
      () => buildMathBoard3DRender(renderScene, {
        width: size.width,
        height: size.height,
        theme,
        selectedId,
        showSelection,
        draft,
        resolved: resolvedGeometry,
      }),
      [renderScene, size.width, size.height, theme, selectedId, showSelection, draft, resolvedGeometry],
    );

    // Release any pending drag frame or window listeners if the canvas unmounts mid-gesture.
    useEffect(() => () => {
      stopWindowDragListeners();
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      pendingDragViewRef.current = null;
      pinchRef.current = null;
      pointersRef.current.clear();
    }, [stopWindowDragListeners]);

    const interactiveClass = interactive ? 'cursor-grab touch-none overscroll-none' : '';
    const draggingClass = dragging ? 'cursor-grabbing' : '';

    return (
      <div
        ref={wrapRef}
        className={`relative h-full w-full overflow-hidden select-none bg-[var(--md-sys-color-surface-container-lowest)] ${interactive ? 'touch-none overscroll-none' : 'min-h-[160px]'} ${className}`}
        data-testid="mb3d-canvas"
        data-mathboard3d-canvas=""
      >
        <svg
          ref={svgRef}
          data-testid="mb3d-svg"
          data-mb3d-svg="1"
          data-mb-selected={selectedId ?? undefined}
          data-mb3d-yaw={view.yaw.toFixed(4)}
          data-mb3d-pitch={view.pitch.toFixed(4)}
          data-mb3d-zoom={view.zoom.toFixed(3)}
          data-mb3d-extent={render.extent}
          viewBox={`0 0 ${size.width} ${size.height}`}
          className={`block h-full w-full select-none ${interactiveClass} ${draggingClass}`}
          role="img"
          aria-label="3D 数学画板：拖动旋转视图，双指或滚轮缩放"
          onPointerDown={interactive ? handlePointerDown : undefined}
          onPointerMove={interactive ? handlePointerMove : undefined}
          onPointerUp={interactive ? handlePointerUp : undefined}
          onPointerCancel={interactive ? handlePointerCancel : undefined}
          onLostPointerCapture={interactive ? handleLostPointerCapture : undefined}
          onContextMenu={interactive ? (e) => e.preventDefault() : undefined}
        >
          <rect x={0} y={0} width={size.width} height={size.height} fill={theme.background} data-mb3d-background="1" />
          {render.primitives.map((primitive, index) => (
            <PrimitiveNode key={render.keys[index] ?? index} primitive={primitive} />
          ))}
        </svg>
      </div>
    );
  },
);

export default MathBoard3DCanvas;
