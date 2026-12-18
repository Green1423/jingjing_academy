import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  Axis3d,
  Boxes,
  Grid3x3,
  Move3d,
  RotateCcw,
  Sparkles,
  Tag,
} from 'lucide-react';
import type {
  MathBoard3DObject,
  MathBoard3DScene,
  MathBoard3DSlider,
  MathBoard3DView as MathBoard3DViewState,
} from '@/types/mathboard3d';
import { DEFAULT_MATHBOARD3D_VIEW } from '@/types/mathboard3d';
import {
  MathBoard3DCanvas,
  type MathBoard3DCanvasHandle,
} from './MathBoard3DCanvas';
import { useMathBoard3DTheme } from './useMathBoard3DTheme';
import { useMathBoard3DBridge, type MathBoard3DController } from './MathBoard3DBridge';
import {
  MATHBOARD3D_MAX_ZOOM,
  MATHBOARD3D_MIN_ZOOM,
  appendDefaultMathBoard3DObject,
  collectMathBoard3DDeleteIds,
  createDemoMathBoard3DScene,
  nextMathBoard3DColor,
  type MathBoard3DObjectKind,
} from '@/utils/mathboard3d/scene';
import { validateMathBoard3DScene } from '@/utils/mathboard3d/render';
import { parseMathBoard3DAlgebraInput } from '@/utils/mathboard3d/algebraInput';
import { ToggleChip } from './MathBoard3DControls';
import { AlgebraPanel, SidebarRail3D, ToolsPanel, type SidebarTab } from './MathBoard3DPanels';

export interface MathBoard3DViewHandle {
  exportSvg: () => string;
  exportPng: (scale?: number) => Promise<string>;
  resetView: () => void;
  zoomBy: (factor: number) => void;
  selectObject: (objectId: string | null) => void;
  setTab: (tab: SidebarTab) => void;
  getCanvasHandle: () => MathBoard3DCanvasHandle | null;
}

export interface MathBoard3DViewProps {
  scene: MathBoard3DScene;
  /** Persist scene changes: view orbit/zoom, added/edited/hidden/colored objects. */
  onChange: (next: MathBoard3DScene) => void;
  title?: string;
  className?: string;
}

// ---------------------------------------------------------------------------
// Main view
// ---------------------------------------------------------------------------

export const MathBoard3DView = forwardRef<MathBoard3DViewHandle, MathBoard3DViewProps>(
  function MathBoard3DView({ scene, onChange, title, className = '' }, ref) {
    const rootRef = useRef<HTMLDivElement>(null);
    const theme = useMathBoard3DTheme(rootRef);
    const themeStyle = useMemo(() => ({
      '--mb3d-color-primary': theme.semantic.primary,
      '--mb3d-color-secondary': theme.semantic.secondary,
      '--mb3d-color-tertiary': theme.semantic.tertiary,
      '--mb3d-color-error': theme.semantic.error,
      '--mb3d-color-muted': theme.semantic.muted,
    } as CSSProperties), [theme]);
    const bridge = useMathBoard3DBridge();
    const canvasRef = useRef<MathBoard3DCanvasHandle>(null);
    const sceneRef = useRef(scene);
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<SidebarTab>('algebra');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const showSidebarTab = useCallback((next: SidebarTab) => {
    setTab(next);
    setSidebarCollapsed(false);
  }, []);
  const handleRailTab = useCallback((next: SidebarTab) => {
    if (next === tab) {
      setSidebarCollapsed((collapsed) => !collapsed);
      return;
    }
    setTab(next);
    setSidebarCollapsed(false);
  }, [tab]);

    // Adopt controlled scenes coming from the parent.
    useEffect(() => {
      sceneRef.current = scene;
    }, [scene]);

    const commitScene = useCallback((next: MathBoard3DScene) => {
      sceneRef.current = next;
      onChangeRef.current(next);
    }, []);

    const view = scene.view;
    const issues = useMemo(() => validateMathBoard3DScene(scene), [scene]);
    const sliders3d = useMemo(
      () =>
        scene.objects.filter(
          (obj): obj is MathBoard3DSlider => obj.kind === 'slider3d' && obj.hidden !== true,
        ),
      [scene.objects],
    );

    useEffect(() => {
      if (selectedId && !scene.objects.some((o) => o.id === selectedId)) setSelectedId(null);
    }, [scene, selectedId]);

    const handleSelect = useCallback((id: string | null) => {
      setSelectedId(id);
      if (id) setTab('algebra');
    }, []);

    const replaceObject = useCallback((next: MathBoard3DObject) => {
      const current = sceneRef.current;
      commitScene({ ...current, objects: current.objects.map((o) => (o.id === next.id ? next : o)) });
    }, [commitScene]);

    const deleteObject = useCallback((id: string) => {
      const current = sceneRef.current;
      // Cascade to dependent segments/polygons/spheres/cylinders/cones so no
      // dangling point references remain.
      const removed = collectMathBoard3DDeleteIds(current, [id]);
      if (!removed.has(id)) return;
      commitScene({ ...current, objects: current.objects.filter((o) => !removed.has(o.id)) });
      setSelectedId((prev) => (prev && removed.has(prev) ? null : prev));
    }, [commitScene]);

    useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key !== 'Delete' && e.key !== 'Backspace') return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const target = e.target as HTMLElement | null;
        const editable = Boolean(
          target &&
            (target.tagName === 'INPUT' ||
              target.tagName === 'TEXTAREA' ||
              target.tagName === 'SELECT' ||
              target.isContentEditable ||
              target.closest?.('[role="menu"],[role="dialog"],[role="menuitem"]')),
        );
        if (editable || !selectedId) return;
        e.preventDefault();
        deleteObject(selectedId);
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [selectedId, deleteObject]);

    const cycleColor = useCallback((obj: MathBoard3DObject) => {
      replaceObject({ ...obj, color: nextMathBoard3DColor(obj.kind, obj.color) });
    }, [replaceObject]);

    const toggleHidden = useCallback((obj: MathBoard3DObject) => {
      replaceObject({ ...obj, hidden: !obj.hidden });
    }, [replaceObject]);

    const handleAdd = useCallback((kind: MathBoard3DObjectKind) => {
      const result = appendDefaultMathBoard3DObject(sceneRef.current, kind);
      commitScene(result.next);
      setSelectedId(result.objectId);
      setTab('algebra');
    }, [commitScene]);

    const handleAddAlgebraInput = useCallback((raw: string) => {
      const current = sceneRef.current;
      const result = parseMathBoard3DAlgebraInput(raw, current);
      if (!result.ok) return result;
      const merged = [...current.objects];
      for (const nextObj of result.objects) {
        const index = merged.findIndex((obj) => obj.id === nextObj.id);
        if (index >= 0) merged[index] = nextObj;
        else merged.push(nextObj);
      }
      commitScene({ ...current, objects: merged });
      setSelectedId(result.primaryId);
      setTab('algebra');
      return { ok: true as const, message: result.message };
    }, [commitScene]);

    const loadDemo = useCallback(() => {
      commitScene(createDemoMathBoard3DScene());
      setSelectedId(null);
      setTab('algebra');
    }, [commitScene]);

    const clearObjects = useCallback(() => {
      const current = sceneRef.current;
      commitScene({ ...current, objects: [] });
      setSelectedId(null);
      setTab('algebra');
    }, [commitScene]);

    const toggleViewFlag = useCallback((key: 'showGrid' | 'showAxes' | 'showLabels') => {
      const current = sceneRef.current;
      const nextView: MathBoard3DViewState = { ...current.view, [key]: !current.view[key] };
      commitScene({ ...current, view: nextView });
    }, [commitScene]);

    const resetView = useCallback(() => {
      const current = sceneRef.current;
      commitScene({
        ...current,
        view: {
          ...current.view,
          yaw: DEFAULT_MATHBOARD3D_VIEW.yaw,
          pitch: DEFAULT_MATHBOARD3D_VIEW.pitch,
          zoom: DEFAULT_MATHBOARD3D_VIEW.zoom,
        },
      });
    }, [commitScene]);

    const zoomBy = useCallback((factor: number) => {
      if (!Number.isFinite(factor) || factor <= 0) return;
      const current = sceneRef.current;
      commitScene({
        ...current,
        view: {
          ...current.view,
          zoom: Math.max(MATHBOARD3D_MIN_ZOOM, Math.min(MATHBOARD3D_MAX_ZOOM, current.view.zoom * factor)),
        },
      });
    }, [commitScene]);

    const exportSvgString = useCallback((): string => {
      const fromCanvas = canvasRef.current?.exportSvg();
      if (fromCanvas) return fromCanvas;
      throw new Error('3D 画布尚未就绪');
    }, []);

    // Register zoom / export / reset / demo with the shared MathBoardView header.
    const controller = useMemo<MathBoard3DController>(() => ({
      exportSvg: () => exportSvgString(),
      exportPng: (scale = 2) => (canvasRef.current
        ? canvasRef.current.exportPng(scale)
        : Promise.reject(new Error('3D 画布尚未就绪'))),
      zoomBy: (factor) => zoomBy(factor),
      resetView: () => resetView(),
      loadDemo: () => loadDemo(),
      clearObjects: () => clearObjects(),
      getObjectCount: () => sceneRef.current.objects.length,
    }), [exportSvgString, zoomBy, resetView, loadDemo, clearObjects]);

    useEffect(() => {
      if (!bridge) return undefined;
      bridge(controller);
      return () => bridge(null);
    }, [bridge, controller]);

    useImperativeHandle(ref, () => ({
      exportSvg: () => exportSvgString(),
      exportPng: (scale = 2) => {
        if (!canvasRef.current) return Promise.reject(new Error('3D 画布尚未就绪'));
        return canvasRef.current.exportPng(scale);
      },
      resetView,
      zoomBy,
      selectObject: (objectId: string | null) => setSelectedId(objectId),
      setTab: (next: SidebarTab) => showSidebarTab(next),
      getCanvasHandle: () => canvasRef.current,
    }), [exportSvgString, resetView, zoomBy]);

    const zoomPercent = Math.round(view.zoom * 100);
    const isEmpty = scene.objects.length === 0;

    return (
      <div
        ref={rootRef}
        style={themeStyle}
        className={`flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-transparent text-[var(--md-sys-color-on-surface)] ${className}`}
        data-testid="mb3d-view"
        data-mathboard3d-view=""
        aria-label={title?.trim() || '3D 数学画板'}
      >
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-3 md:p-4 lg:flex-row">
          <aside
            className={`jj-math-sidebar flex shrink-0 overflow-hidden rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] shadow-sm ${sidebarCollapsed ? 'h-auto w-[58px] lg:h-auto lg:w-[58px]' : 'h-[340px] w-full lg:h-auto lg:w-[356px] xl:w-[372px]'}`}
            data-testid="mb3d-sidebar"
            data-collapsed={sidebarCollapsed ? 'true' : 'false'}
            aria-label="3D 工作区侧边栏"
          >
            <SidebarRail3D tab={tab} onTab={handleRailTab} collapsed={sidebarCollapsed} objectCount={scene.objects.length} />
            {!sidebarCollapsed && <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="mb3d-sidebar-content">
              {tab === 'algebra' ? (
                <AlgebraPanel
                  scene={scene}
                  issues={issues}
                  selectedId={selectedId}
                  onSelect={handleSelect}
                  onCycleColor={cycleColor}
                  onToggleHidden={toggleHidden}
                  onDelete={deleteObject}
                  onReplace={replaceObject}
                  onAddExpression={handleAddAlgebraInput}
                />
              ) : (
                <ToolsPanel
                  onAdd={handleAdd}
                  onLoadDemo={loadDemo}
                  onClear={clearObjects}
                  canClear={!isEmpty}
                />
              )}
            </div>}
          </aside>

          <section
            className="relative min-h-[270px] min-w-0 flex-1 overflow-hidden rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] shadow-sm lg:min-h-[320px]"
            data-testid="mb3d-canvas-shell"
            aria-label="3D 画布"
          >
            <MathBoard3DCanvas
              ref={canvasRef}
              scene={scene}
              onChange={commitScene}
              selectedId={selectedId}
              onSelect={handleSelect}
              className="absolute inset-0"
            />

            {/* Always-available parameter sliders; they update all 3D expressions immediately. */}
            {sliders3d.length > 0 && (
              <div
                className="absolute bottom-2 left-2 z-20 flex max-h-[46%] max-w-[calc(100%-1rem)] flex-col gap-1 overflow-y-auto"
                data-testid="mb3d-slider-strip"
                aria-label="3D 参数滑动条"
              >
                {sliders3d.map((slider) => (
                  <label
                    key={slider.id}
                    className="pointer-events-auto inline-flex w-fit max-w-full items-center gap-1.5 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/94 px-2.5 py-1 text-jj-11 shadow-sm backdrop-blur-md"
                    title={`${slider.name} ∈ [${slider.min}, ${slider.max}]，步长 ${slider.step}`}
                  >
                    <span className="min-w-5 font-mono font-semibold text-[var(--md-sys-color-primary)]">{slider.name}</span>
                    <input
                      type="range"
                      aria-label={`调整参数 ${slider.name}`}
                      data-testid={`mb3d-floating-slider-${slider.name}`}
                      min={slider.min}
                      max={slider.max}
                      step={slider.step}
                      value={Math.max(slider.min, Math.min(slider.max, slider.value))}
                      onChange={(e) => replaceObject({ ...slider, value: Number(e.target.value) })}
                      className="h-1.5 w-24 accent-[var(--md-sys-color-primary)] sm:w-32"
                    />
                    <span className="w-10 text-right font-mono text-jj-10-5 tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                      {String(Number(slider.value.toFixed(3)))}
                    </span>
                  </label>
                ))}
              </div>
            )}

            {/* Compact orbit hint + zoom readout (bottom-left on narrow screens). */}
            <div className="pointer-events-none absolute left-2 top-2 z-10 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-1.5">
              <span
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/92 px-2.5 py-1 text-jj-11 text-[var(--md-sys-color-on-surface-variant)] shadow-sm backdrop-blur-md"
                data-testid="mb3d-orbit-hint"
              >
                <Move3d className="h-3 w-3 shrink-0 text-[var(--md-sys-color-primary)]" />
                拖动旋转 · 滚轮缩放
              </span>
              <span
                className="hidden items-center rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/92 px-2 py-1 text-jj-10 tabular-nums text-[var(--md-sys-color-on-surface-variant)] shadow-sm backdrop-blur-md sm:inline-flex"
                data-testid="mb3d-zoom-readout"
              >
                缩放 {zoomPercent}%
              </span>
            </div>

            {/* 3D-only view controls: compact overlay cluster instead of a second app bar. */}
            <div
              className="absolute right-2 top-2 z-20 flex items-center gap-0.5 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/92 p-1 shadow-sm backdrop-blur-md"
              role="toolbar"
              aria-label="3D 视图控制"
              data-testid="mb3d-view-controls"
            >
              <button
                type="button"
                data-testid="mb3d-reset-view"
                onClick={resetView}
                title="重置视角（方位角、俯仰角与缩放复原）"
                aria-label="重置视角"
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-1 text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">重置</span>
              </button>
              <span className="mx-0.5 h-4 w-px shrink-0 bg-[var(--md-sys-color-outline-variant)]" />
              <ToggleChip active={view.showGrid} onClick={() => toggleViewFlag('showGrid')} testId="mb3d-toggle-grid" title="显示 / 隐藏 xOy 平面网格" label="网格">
                <Grid3x3 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">网格</span>
              </ToggleChip>
              <ToggleChip active={view.showAxes} onClick={() => toggleViewFlag('showAxes')} testId="mb3d-toggle-axes" title="显示 / 隐藏 X、Y、Z 坐标轴、刻度与轴标签" label="轴">
                <Axis3d className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">轴</span>
              </ToggleChip>
              <ToggleChip active={view.showLabels} onClick={() => toggleViewFlag('showLabels')} testId="mb3d-toggle-labels" title="显示 / 隐藏对象标签、轴字母与刻度数字" label="标签">
                <Tag className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">标签</span>
              </ToggleChip>
            </div>

            {isEmpty && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4" data-testid="mb3d-empty">
                <div className="pointer-events-auto w-full max-w-sm space-y-3 rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/95 p-5 text-center shadow-xl backdrop-blur-md">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                    <Boxes className="h-6 w-6" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold">从三维图形开始</h3>
                    <p className="text-jj-11 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
                      在「工具」标签里添加点、线段、多边形、长方体、球、圆柱、圆锥与 z = f(x, y) 曲面；拖动空白处旋转视图，滚轮缩放。也可以先载入示例场景看看效果。
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      data-testid="mb3d-empty-demo"
                      onClick={loadDemo}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--md-sys-color-primary)] px-4 py-2 text-xs font-medium text-[var(--md-sys-color-on-primary)] hover:opacity-90"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      载入示例
                    </button>
                    <button
                      type="button"
                      data-testid="mb3d-empty-tools"
                      onClick={() => setTab('tools')}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-4 py-2 text-xs font-medium hover:bg-[var(--md-sys-color-surface-container-high)]"
                    >
                      <Boxes className="h-3.5 w-3.5" />
                      打开工具
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    );
  },
);

export default MathBoard3DView;
