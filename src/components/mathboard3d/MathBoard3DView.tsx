import { shouldIgnoreStageShortcut } from '@/utils/stageShortcuts';
import { usePanelPresence } from '@/utils/motion';
import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  Axis3d,
  Grid3x3,
  Move3d,
  RotateCcw,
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
  nextMathBoard3DColor,
  type MathBoard3DObjectKind,
} from '@/utils/mathboard3d/scene';
import { validateMathBoard3DScene } from '@/utils/mathboard3d/render';
import { parseMathBoard3DAlgebraInput } from '@/utils/mathboard3d/algebraInput';
import { ToggleChip } from './MathBoard3DControls';
import { AlgebraPanel, SidebarRail3D, SlidersPanel3D, ToolsPanel, type SidebarTab } from './MathBoard3DPanels';
import { GraphSlidersDock } from '@/components/mathboard/GraphSlidersDock';
import { MathBoardBottomSheet } from '@/components/mathboard/MathBoardWorkspaceShell';
import { onStageMenuAction } from '@/components/contextmenu/stageMenuBus';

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
  /** Optional camera-only path (no object change, no undo/revision). */
  onViewChange?: (view: MathBoard3DViewState) => void;
  title?: string;
  className?: string;
}

// ---------------------------------------------------------------------------
// Main view
// ---------------------------------------------------------------------------

export const MathBoard3DView = forwardRef<MathBoard3DViewHandle, MathBoard3DViewProps>(
  function MathBoard3DView({ scene, onChange, onViewChange, title, className = '' }, ref) {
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
    const onViewChangeRef = useRef(onViewChange);
    onViewChangeRef.current = onViewChange;
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [previewSlider, setPreviewSlider] = useState<{ id: string; value: number } | null>(null);
    const [resetSpinKey, setResetSpinKey] = useState(0);
  const [tab, setTab] = useState<SidebarTab>('algebra');
  const panelId = useId();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);
  const sidebar = usePanelPresence(!sidebarCollapsed);
  const [sheetOpen, setSheetOpen] = useState(false);
  const showSidebarTab = useCallback((next: SidebarTab) => {
    setTab(next);
    setSidebarCollapsed(false);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setSheetOpen(true);
    }
  }, []);
  const handleSheetTab = useCallback((next: SidebarTab) => {
    setTab(next);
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
      const previous = sceneRef.current;
      sceneRef.current = next;
      if (previous !== next && previous.objects === next.objects && previous.view !== next.view && onViewChangeRef.current) {
        onViewChangeRef.current(next.view);
        return;
      }
      onChangeRef.current(next);
    }, []);

    const view = scene.view;
    const issues = useMemo(() => validateMathBoard3DScene(scene), [scene]);
    const sliders3d = useMemo(
      () =>
        scene.objects.filter(
          (obj): obj is MathBoard3DSlider => obj.kind === 'slider3d',
        ),
      [scene.objects],
    );
    const previewScene = useMemo(() => {
      if (!previewSlider) return null;
      let matched = false;
      const objects = scene.objects.map((object) => {
        if (object.id !== previewSlider.id || object.kind !== 'slider3d') return object;
        matched = true;
        return { ...object, value: previewSlider.value };
      });
      return matched ? { ...scene, objects } : null;
    }, [scene, previewSlider]);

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
      setResetSpinKey((k) => k + 1);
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

    useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        // Both dimensions stay mounted. Only the visible board owns shortcuts.
        if (shouldIgnoreStageShortcut(e) || !rootRef.current?.getClientRects().length) return;
        if ((e.key === 'Delete' || e.key === 'Backspace') && !e.ctrlKey && !e.metaKey && !e.altKey && selectedId) {
          e.preventDefault();
          deleteObject(selectedId);
          return;
        }
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const lower = e.key.toLowerCase();
        if (lower === 'g') {
          e.preventDefault();
          toggleViewFlag('showGrid');
        } else if (lower === 'a') {
          e.preventDefault();
          toggleViewFlag('showAxes');
        } else if (lower === 'l') {
          e.preventDefault();
          toggleViewFlag('showLabels');
        } else if (lower === 'r' || e.key === '0') {
          e.preventDefault();
          resetView();
        } else if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          zoomBy(1.25);
        } else if (e.key === '-') {
          e.preventDefault();
          zoomBy(0.8);
        } else if (lower === 't') {
          e.preventDefault();
          showSidebarTab('tools');
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [selectedId, deleteObject, toggleViewFlag, resetView, zoomBy, showSidebarTab]);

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
      clearObjects: () => clearObjects(),
      getObjectCount: () => sceneRef.current.objects.length,
      openSheet: (nextTab?: SidebarTab) => {
        if (nextTab) setTab(nextTab);
        setSheetOpen(true);
      },
    }), [exportSvgString, zoomBy, resetView, clearObjects]);

    useEffect(() => {
      if (!bridge) return undefined;
      bridge(controller);
      return () => bridge(null);
    }, [bridge, controller]);

    useEffect(() => {
      return onStageMenuAction((action) => {
        switch (action.type) {
          case 'mb3d:open-tab':
            showSidebarTab(action.tab);
            return;
          case 'mb3d:toggle-flag':
            toggleViewFlag(action.flag);
            return;
          case 'mb3d:reset-view':
            resetView();
            return;
          case 'mb3d:zoom':
            zoomBy(action.factor);
            return;
          case 'mb3d:clear-objects':
            clearObjects();
            return;
          case 'mb3d:select-object':
            setSelectedId(action.id);
            showSidebarTab('algebra');
            return;
          case 'mb3d:cycle-color': {
            const obj = sceneRef.current.objects.find((item) => item.id === action.id);
            if (obj) cycleColor(obj);
            return;
          }
          case 'mb3d:toggle-hidden': {
            const obj = sceneRef.current.objects.find((item) => item.id === action.id);
            if (obj) toggleHidden(obj);
            return;
          }
          case 'mb3d:delete-object':
            deleteObject(action.id);
            return;
          default:
            return;
        }
      });
    }, [showSidebarTab, toggleViewFlag, resetView, zoomBy, clearObjects, cycleColor, toggleHidden, deleteObject]);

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
    const objectCount = scene.objects.length - sliders3d.length;
    const renderPanelContent = (onClose?: () => void) =>
      tab === 'algebra' ? (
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
          onClose={onClose}
        />
      ) : tab === 'tools' ? (
        <ToolsPanel
          onAdd={handleAdd}
          onClear={clearObjects}
          canClear={!isEmpty}
          onClose={onClose}
        />
      ) : (
        <SlidersPanel3D
          sliders={sliders3d}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onReplace={replaceObject}
          onEdit={(id) => {
            setSelectedId(id);
            setTab('algebra');
          }}
          onClose={onClose}
        />
      );

    return (
      <div
        ref={rootRef}
        style={themeStyle}
        className={`flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-transparent text-[var(--md-sys-color-on-surface)] ${className}`}
        data-testid="mb3d-view"
        data-mathboard3d-view=""
        aria-label={title?.trim() || '3D 数学画板'}
      >
        <div className="jj-mb3d-layout flex min-h-0 flex-1 flex-row gap-2 p-2 md:gap-3 md:p-3 lg:p-4">
          <aside
            className={`jj-mb3d-sidebar jj-math-sidebar hidden lg:flex shrink-0 overflow-hidden rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] shadow-sm ${!sidebar.mounted ? 'h-auto w-[64px]' : 'h-auto w-[356px] xl:w-[372px]'}`}
            data-testid="mb3d-sidebar"
            data-collapsed={sidebarCollapsed ? 'true' : 'false'}
            aria-label="3D 工作区侧边栏"
          >
            <SidebarRail3D panelId={panelId} tab={tab} onTab={handleRailTab} collapsed={sidebarCollapsed} objectCount={objectCount} sliderCount={sliders3d.length} />
            {sidebar.mounted && (
              <div {...sidebar.props} data-panel="left" className="flex min-h-0 min-w-0 flex-1 flex-col" id={panelId} role="tabpanel" aria-labelledby={panelId + '-' + tab} data-testid="mb3d-sidebar-content">
                {renderPanelContent()}
              </div>
            )}
          </aside>

          <section
            className="relative min-h-[180px] min-w-0 flex-1 overflow-hidden touch-none overscroll-none rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] shadow-sm md:min-h-[220px] lg:min-h-[320px]"
            data-testid="mb3d-canvas-shell"
            data-ctx-zone="mathboard3d"
            aria-label="3D 画布"
          >
            <MathBoard3DCanvas
              ref={canvasRef}
              scene={scene}
              previewScene={previewScene}
              onChange={commitScene}
              selectedId={selectedId}
              onSelect={handleSelect}
              className="absolute inset-0"
            />
            <GraphSlidersDock
              sliders={sliders3d}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onPreview={(id, value) => setPreviewSlider({ id, value })}
              onPreviewEnd={(id) => {
                setPreviewSlider((current) => (current?.id === id ? null : current));
              }}
              onCommit={(id, value) => {
                setPreviewSlider(null);
                const target = sceneRef.current.objects.find(
                  (obj): obj is MathBoard3DSlider => obj.id === id && obj.kind === 'slider3d',
                );
                if (target) replaceObject({ ...target, value });
              }}
              onEdit={(id) => {
                setSelectedId(id);
                showSidebarTab('algebra');
              }}
            />

            {/* Single non-overlapping top overlay row: hint (flex-1 truncate) + view controls (shrink-0). */}
            <div className="jj-board-overlay jj-bar-spring pointer-events-none absolute left-2 right-2 top-2 z-20 flex items-center justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <span
                  className="jj-view-pill inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/92 px-2.5 text-jj-11 text-[var(--md-sys-color-on-surface-variant)] shadow-sm"
                  data-testid="mb3d-orbit-hint"
                  title="拖动旋转 · 双指缩放 · 滚轮缩放（触控板滑移旋转）"
                >
                  <Move3d className="h-3 w-3 shrink-0 text-[var(--md-sys-color-primary)]" />
                  <span className="truncate">
                    <span className="sm:hidden">拖动旋转 · 双指缩放</span>
                    <span className="hidden sm:inline">
                      拖动旋转 · 双指缩放 · 滚轮缩放
                      <span className="hidden lg:inline">（触控板滑移旋转）</span>
                    </span>
                  </span>
                </span>
                <span
                  className="jj-view-pill hidden shrink-0 items-center rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/92 px-2 text-jj-10 tabular-nums text-[var(--md-sys-color-on-surface-variant)] shadow-sm sm:inline-flex"
                  data-testid="mb3d-zoom-readout"
                >
                  缩放 {zoomPercent}%
                </span>
              </div>

              {/* 3D-only view controls: compact overlay cluster pinned right. */}
              <div
                className="pointer-events-auto flex shrink-0 items-center jj-view-pill gap-0.5 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/92 shadow-sm"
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
                  className="jj-press-scale inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-transparent text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]"
                >
                  <span key={resetSpinKey} className={resetSpinKey > 0 ? 'inline-flex animate-jj-spin-once' : 'inline-flex'}>
                    <RotateCcw className="h-3.5 w-3.5" />
                  </span>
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
            </div>
          </section>
        </div>

        <MathBoardBottomSheet
          open={sheetOpen}
          dimension="3d"
          tab={tab}
          onTab={handleSheetTab}
          objectCount={objectCount}
          sliderCount={sliders3d.length}
          onClose={() => setSheetOpen(false)}
        >
          {renderPanelContent(() => setSheetOpen(false))}
        </MathBoardBottomSheet>
      </div>
    );
  },
);

export default MathBoard3DView;
