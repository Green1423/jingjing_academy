import { useCopyFeedback } from '@/hooks/useCopyFeedback';
import { handleDocumentHistoryShortcut, shouldIgnoreStageShortcut } from '@/utils/stageShortcuts';
import { DocumentHistoryButtons } from './DocumentHistoryButtons';
import { usePanelPresence } from '@/utils/motion';
import { SafeDropdownContent } from '@/components/ui/SafeMenuContent';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  DraftingCompass,
  LayoutGrid,
  Loader2,
  Maximize,
  MousePointer2,
  NotebookPen,
  PanelLeftOpen,
  Presentation,
  RotateCcw,
  Settings2,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { CompanionAvatar } from '@/components/CompanionAvatar';
import { MATHBOARD_COMPANION_CANVAS_ANCHOR, resolveMathBoardCompanionTarget } from '@/utils/mathboardCompanion';
import { InlineMath } from '@/components/MathMarkdown';
import type {
  MathBoardFunction,
  MathBoardObject,
  MathBoardPoint,
  MathBoardPolygon,
  MathBoardSlider,
  MathBoardSpec,
} from '@/types/mathboard';
import { MathBoardCanvas, type MathBoardCanvasHandle } from '@/components/mathboard/MathBoardCanvas';
import type { MathBoardTool, MathBoardWarning } from '@/utils/mathboard/engine';
import {
  collectMathBoardDeleteIds,
  createEmptyMathBoard,
  makeMathBoardId,
  nextFunctionLabel,
  nextPointLabel,
  nextSliderName,
  serializeMathBoardFence,
  validateMathBoard,
} from '@/utils/mathboard/spec';
import { MathBoardModeSwitch, type MathBoardDimension } from '@/components/mathboard/MathBoardModeSwitch';
import { resolveMathBoardDimension } from '@/utils/mathboard/dimension';
import { MathBoard3DBridgeContext, type MathBoard3DController } from '@/components/mathboard3d/MathBoard3DBridge';
import { createEmptyMathBoard3DScene } from '@/utils/mathboard3d/scene';
import {
  DEFAULT_SNAPS, EXACT_POINT_PX, SNAP_KINDS, SNAP_LABELS, readSnapKinds, type SnapKind,
} from '@/utils/mathboard/snap';
import { activePlanarBoard, mergePlanarBoard } from '@/utils/mathboard/spec';
import { nextComplexName, formatComplex } from '@/utils/mathboard/complexPlane';
import { applyBoardChange, submitBoardExpression } from '@/utils/mathboard/equationInput';
import { useAlgebraSelection } from '@/components/mathboard/useAlgebraSelection';
import { mathBoardAlgebraObjects, mathBoardAlgebraText, mathBoardObjectOriginalExpression } from '@/utils/mathboard/algebra';
import { sanitizeFileBaseName } from '@/utils/fileName';
import {
  MathBoardContextMenu,
  type MathBoardContextMenuData,
} from '@/components/mathboard/MathBoardContextMenu';
import {
  MATHBOARD_COLOR_OPTIONS,
  SidebarRail,
  ToolsPanel,
  type SidebarTab,
} from '@/components/mathboard/MathBoardSidebar';
import { MathBoardBottomSheet } from '@/components/mathboard/MathBoardWorkspaceShell';
import { Inspector } from '@/components/mathboard/MathBoardInspector';
import { SlidersPanel } from '@/components/mathboard/MathBoardSlidersPanel';
import { GraphSlidersDock } from '@/components/mathboard/GraphSlidersDock';
import { pickHint, pickParameter, type IntegralArea, type PickState } from '@/components/mathboard/MathBoardConstructions';
import {
  TWO_POINT_LABELS,
  buildShapeObject,
  downloadBlobUrl,
  objectIdSet,
  round2,
} from '@/components/mathboard/MathBoardViewHelpers';

// ---------------------------------------------------------------------------
// Main view
// ---------------------------------------------------------------------------

export interface MathBoardViewProps {
  /**
   * Integration seam for the incoming 3D math-board engine. When provided,
   * the header's 2D/3D switch becomes active and this node replaces the 2D
   * toolbar + canvas workspace in 3D mode while MathBoardView keeps owning
   * the title, dimension switch, export / insert actions and the algebra
   * state. `tech` 3D toolbar controls can live inside the supplied node.
   */
  threeDView?: React.ReactNode;
}

export const MathBoardView: React.FC<MathBoardViewProps> = ({ threeDView }) => {
  const sessions = useAcademyStore((s) => s.doc.sessions);
  const mathBoard = useAcademyStore((s) => s.doc.mathBoard);
  const docTitle = useAcademyStore((s) => s.doc.title);
  const steps = useAcademyStore((s) => s.doc.steps);
  const activeSessionId = useAcademyStore((s) => s.activeSessionId);
  const updateMathBoard = useAcademyStore((s) => s.updateMathBoard);
  const updateMathBoardViewport = useAcademyStore((s) => s.updateMathBoardViewport);
  const insertMathBoardIntoCurrentSession = useAcademyStore((s) => s.insertMathBoardIntoCurrentSession);
  const undoDocument = useAcademyStore((s) => s.undoDocument);
  const redoDocument = useAcademyStore((s) => s.redoDocument);
  const showToast = useAcademyStore((s) => s.showToast);
  const stepMode = useAcademyStore((s) => s.stepMode);
  const activeStepIndex = useAcademyStore((s) => s.activeStepIndex);
  const focusBubble = useAcademyStore((s) => s.focusBubble);
  const focusTargetCardId = useAcademyStore((s) => s.focusTargetCardId);
  const focusPose = useAcademyStore((s) => s.focusPose);
  const isThinking = useAcademyStore((s) => s.isThinking);
  const setChatDrawerOpen = useAcademyStore((s) => s.setChatDrawerOpen);

  const activeSession = useMemo(
    () => (sessions ?? []).find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId],
  );
  const documentBoard = useMemo(
    () => mathBoard ?? createEmptyMathBoard(activeSession?.title || docTitle),
    [mathBoard, docTitle, activeSession?.title],
  );
  const spec = useMemo(() => activePlanarBoard(documentBoard), [documentBoard]);
  const issues = useMemo(() => validateMathBoard(spec), [spec]);
  const sliders = useMemo(
    () => spec.objects.filter((o): o is MathBoardSlider => o.kind === 'slider'),
    [spec],
  );
  const algebraObjects = useMemo(() => mathBoardAlgebraObjects(spec.objects), [spec.objects]);
  const algebraObjectCount = algebraObjects.length;
  const activeStep = stepMode ? steps.find((s) => s.stepIndex === activeStepIndex) : undefined;
  const focusId = stepMode && focusTargetCardId && spec.objects.some((o) => o.id === focusTargetCardId)
    ? focusTargetCardId
    : null;

  const { selectedId, setSelectedId, highlightInput, selectEditableRow, showProperties } = useAlgebraSelection();
  const [tool, setTool] = useState<MathBoardTool>('select');
  const [pendingRefs, setPendingRefs] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<MathBoardWarning[]>([]);
  const [pick, setPick] = useState<PickState>({ id: '', ids: [], index: 0 });
  const [pickMessage, setPickMessage] = useState('');
  const [toolResult, setToolResult] = useState<{
    text: string;
    objects: MathBoardObject[];
    area?: IntegralArea;
  } | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const workspaceId = React.useId();
  const panelId = React.useId();
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>(() => (spec.objects.length === 0 ? 'tools' : 'algebra'));
  // The algebra/tools column starts folded to give the geometry surface room,
  // especially on tablets. Clicking any rail tab (or programmatically showing
  // a tab) expands it; clicking the active rail tab toggles it back in.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);
  const sidebar = usePanelPresence(!sidebarCollapsed);
  const [expressionEditRequest, setExpressionEditRequest] = useState<{ id: string; nonce: number } | null>(null);
  const [dimension, setDimension] = useState<MathBoardDimension>(() =>
    resolveMathBoardDimension(spec, Boolean(threeDView)),
  );
  const [exportingPng, setExportingPng] = useState(false);
  const { copiedId: copied, handleCopy } = useCopyFeedback(activeSessionId, 1800);
  const [threeDController, setThreeDController] = useState<MathBoard3DController | null>(null);
  const [snapEnabled, setSnapEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('jj_mathboard_snap') !== '0';
    } catch {
      return true;
    }
  });
  const [snapKinds, setSnapKinds] = useState<SnapKind[]>(() => {
    try { return readSnapKinds(localStorage.getItem('jj_mathboard_snap_kinds')); }
    catch { return DEFAULT_SNAPS; }
  });
  const showSidebarTab = useCallback((next: SidebarTab) => {
    setSidebarTab(next);
    setSidebarCollapsed(false);
  }, []);
  // A selected rail tab clicked again collapses the content column on desktop;
  // on narrow screens the same gesture closes the bottom sheet. The rail stays
  // visible so either tab can reopen it immediately.
  const handleSidebarRailTab = useCallback((next: SidebarTab) => {
    if (next === sidebarTab) {
      if (typeof window !== 'undefined' && window.innerWidth < 1024) setSheetOpen(false);
      else setSidebarCollapsed((collapsed) => !collapsed);
      return;
    }
    setSidebarTab(next);
    setSidebarCollapsed(false);
  }, [sidebarTab]);
  const [snapPreview, setSnapPreview] = useState<{
    left: number;
    top: number;
    kind: SnapKind;
    label: string;
    alignLeft: boolean;
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<MathBoardContextMenuData | null>(null);
  const [companionAnchor, setCompanionAnchor] = useState<{
    left: number;
    top: number;
    side: 'left' | 'right';
  } | null>(null);
  // Button of the pointerdown that produced the current JSXGraph surface click.
  // Right-click must only open the context menu; it must never create a point.
  const surfacePointerButtonRef = useRef(0);

  const canvasRef = useRef<MathBoardCanvasHandle>(null);
  const boardShellRef = useRef<HTMLDivElement>(null);
  const threeDShellRef = useRef<HTMLDivElement>(null);
  const lastCompanionAnchorRef = useRef<{
    left: number;
    top: number;
    side: 'left' | 'right';
  } | null>(null);
  const specRef = useRef(spec);
  const toolRef = useRef(tool);
  const pendingRefsRef = useRef(pendingRefs);
  specRef.current = spec;
  toolRef.current = tool;
  pendingRefsRef.current = pendingRefs;
  const is3D = dimension === '3d' && Boolean(threeDView);
  // On-graph slider drags need live geometry, but only one undo entry on release.
  // Keep the moving value local and hand MathBoardCanvas a render-only spec.
  const [previewSlider, setPreviewSlider] = useState<{ id: string; value: number } | null>(null);
  const previewSpec = useMemo(() => {
    if (!previewSlider) return null;
    let matched = false;
    let objects = spec.objects.map((object) => {
      if (object.id !== previewSlider.id || object.kind !== 'slider') return object;
      matched = true;
      return { ...object, value: previewSlider.value };
    });
    if (matched) {
      const result = applyBoardChange(spec, { ok: true, objects: objects.filter(o => o.id === previewSlider.id), primaryId: previewSlider.id, message: '' });
      if (!result.ok) return null;
      objects = result.objects;
    }
    return matched ? { ...spec, objects } : null;
  }, [spec, previewSlider]);
  // Mirror SessionView's rule: only Step explanation owns the moving companion;
  // outside Step mode the idle whale stays docked at bottom-right.
  const showExplanationCompanion = stepMode;
  const companionTargetId = showExplanationCompanion
    ? resolveMathBoardCompanionTarget(spec, is3D, focusId) ?? MATHBOARD_COMPANION_CANVAS_ANCHOR
    : null;
  const threeDObjectCount = spec.scene3d?.objects.length ?? 0;

  // Unlike a fixed corner whale, this anchor follows the focused math object
  // in viewport space. Polling also catches pan/zoom/orbit and construction
  // drags without wiring a new observer into every math-board interaction.
  useEffect(() => {
    if (!showExplanationCompanion || !companionTargetId) {
      lastCompanionAnchorRef.current = null;
      setCompanionAnchor(null);
      return;
    }
    let raf = 0;
    const dock = companionTargetId === MATHBOARD_COMPANION_CANVAS_ANCHOR;
    const update = () => {
      // The 2D shell is `display:none` while 3D is active. Anchor against the
      // visible 3D workspace instead of polling a hidden node (which yielded
      // no bounding rect and therefore never mounted the companion).
      const shell = is3D ? threeDShellRef.current : boardShellRef.current;
      if (shell) {
        const rect = shell.getBoundingClientRect();
        let center: { x: number; y: number } | null = null;
        if (is3D && !dock) {
          try {
            const selector = `[data-mb3d-object="${CSS.escape(companionTargetId)}"]`;
            let left = Infinity;
            let top = Infinity;
            let right = -Infinity;
            let bottom = -Infinity;
            shell.querySelectorAll(selector).forEach((node) => {
              const rect = node.getBoundingClientRect();
              if (rect.width <= 0 && rect.height <= 0) return;
              left = Math.min(left, rect.left);
              top = Math.min(top, rect.top);
              right = Math.max(right, rect.right);
              bottom = Math.max(bottom, rect.bottom);
            });
            if (Number.isFinite(left)) {
              center = { x: (left + right) / 2, y: (top + bottom) / 2 };
            }
          } catch {
            center = null;
          }
        } else if (!is3D && !dock) {
          center = canvasRef.current?.getHandle()?.getObjectClientCenter(companionTargetId) ?? null;
        }
        if (!center) {
          // Empty boards (or the brief interval before SVG objects mount) still
          // need the teaching companion: dock it inside the visible workspace.
          if (rect.width > 0 && rect.height > 0) {
            center = { x: rect.right - 72, y: rect.bottom - 72 };
          }
        }
        if (center) {
          const cx = center.x - rect.left;
          const cy = center.y - rect.top;
          const side: 'left' | 'right' = cx > rect.width - 170 ? 'left' : 'right';
          const left = Math.max(
            8,
            Math.min(rect.width - 112, side === 'left' ? cx - 112 : cx + 28),
          );
          // Leave the 3D camera controls free, even with a short Step stage.
          const topInset = is3D ? 46 : 8;
          const top = Math.max(topInset, Math.min(rect.height - 100, cy - 68));
          const previous = lastCompanionAnchorRef.current;
          if (
            !previous || previous.side !== side ||
            Math.abs(left - previous.left) > 0.5 ||
            Math.abs(top - previous.top) > 0.5
          ) {
            const next = { left: Math.round(left), top: Math.round(top), side };
            lastCompanionAnchorRef.current = next;
            setCompanionAnchor(next);
          }
        }
      }
      if (!dock) raf = window.requestAnimationFrame(update);
    };
    const shell = is3D ? threeDShellRef.current : boardShellRef.current;
    if (dock && shell && typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(update);
      observer.observe(shell);
      return () => observer.disconnect();
    }
    raf = window.requestAnimationFrame(update);
    if (dock) window.addEventListener('resize', update);
    return () => {
      window.cancelAnimationFrame(raf);
      if (dock) window.removeEventListener('resize', update);
    };
  }, [showExplanationCompanion, companionTargetId, is3D]);

  const commitSpec = useCallback((next: MathBoardSpec) => {
    const latest = useAcademyStore.getState().doc.mathBoard ?? next;
    specRef.current = next;
    updateMathBoard(mergePlanarBoard(latest, next));
  }, [updateMathBoard]);

  const handleEngineChange = useCallback((next: MathBoardSpec) => {
    const previous = specRef.current;
    if (next.mode !== previous.mode) return;
    const viewportOnly =
      previous !== next &&
      previous.title === next.title &&
      previous.mode === next.mode &&
      previous.objects === next.objects &&
      previous.scene3d === next.scene3d;
    if (viewportOnly) {
      specRef.current = next;
      updateMathBoardViewport(next.viewport);
      return;
    }
    const changed = next.objects.find((o, i) => {
      const old = previous.objects[i];
      return old?.id === o.id && (o.kind === 'slider' && old.kind === 'slider' && old.value !== o.value ||
        o.kind === 'point' && old.kind === 'point' && (old.x !== o.x || old.y !== o.y));
    });
    if (changed) {
      if (next.mode === 'complex' && changed.kind === 'point' && changed.label) {
        changed.algebraInput = changed.label + '=' + formatComplex(Number(changed.x), Number(changed.y));
      }
      const result = applyBoardChange(previous, { ok:true, primaryId:changed.id, objects:[changed], message:'' });
      if (result.ok) next = { ...next, objects:result.objects };
    }
    commitSpec(next);
  }, [commitSpec, updateMathBoardViewport]);

  const handleSelect = useCallback((id: string | null) => {
    setSelectedId(id);
  }, []);

  useEffect(() => {
    if (selectedId && !spec.objects.some((o) => o.id === selectedId)) setSelectedId(null);
  }, [spec, selectedId]);

  useEffect(() => {
    if (pendingRefs.length === 0) return;
    const filtered = pendingRefs.filter((id) => spec.objects.some((o) => o.id === id));
    if (filtered.length !== pendingRefs.length) {
      pendingRefsRef.current = filtered;
      setPendingRefs(filtered);
    }
  }, [spec, pendingRefs]);

  const switchTool = useCallback((next: MathBoardTool) => {
    setPickMessage('');
    setToolResult(null);
    toolRef.current = next;
    pendingRefsRef.current = [];
    setTool(next);
    setPendingRefs([]);
  }, []);

  const openConstruct = useCallback((defId = 'midpoint') => {
    setSheetOpen(false);
    setPick({ id:defId, ids:[], index:'auto' });
    switchTool('pick');
  }, [switchTool]);

  const maybeOpenSheet = useCallback(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) setSheetOpen(true);
  }, []);

  const finishPolygonWith = useCallback((verts: string[]) => {
    if (verts.length < 3) return;
    const current = specRef.current;
    const poly: MathBoardPolygon = {
      id: makeMathBoardId('polygon', objectIdSet(current)),
      kind: 'polygon',
      vertices: [...verts],
      fillOpacity: 0.16,
    };
    const next = { ...current, objects: [...current.objects, poly] };
    pendingRefsRef.current = [];
    setPendingRefs([]);
    specRef.current = next;
    commitSpec(next);
    setSelectedId(poly.id);
  }, [commitSpec]);

  const handleSurfaceClick = useCallback((x: number, y: number) => {
    if (surfacePointerButtonRef.current !== 0) return;
    const activeTool = toolRef.current;
    if (activeTool === 'select') return;
    const canvasHandle = canvasRef.current?.getHandle();
    const current = specRef.current;
    const target = canvasHandle?.resolveSnap(x,y);
    // Direct clicks reuse an existing vertex even when attraction is off.
    const snapped = target ? target.pointId : canvasHandle?.findNearestPointId(x,y);
    const clickX = target?.x ?? round2(x);
    const clickY = target?.y ?? round2(y);

    if (activeTool === 'point') {
      if (snapped) { setSelectedId(snapped); return; }
      const point: MathBoardPoint = {
        id: makeMathBoardId('point', objectIdSet(current)),
        kind: 'point',
        label: current.mode === 'complex' ? nextComplexName(current.objects) : nextPointLabel(current),
        x: clickX,
        y: clickY,
      };
      const next = { ...current, objects: [...current.objects, point] };
      specRef.current = next;
      commitSpec(next);
      setSelectedId(point.id);
      return;
    }

    const prior = pendingRefsRef.current;
    if (activeTool === 'polygon' && snapped && prior.includes(snapped)) {
      if (snapped === prior[0] && prior.length >= 3) finishPolygonWith(prior);
      return;
    }

    let pointId = snapped;
    let next = current;
    let createdPointId: string | null = null;
    if (!pointId) {
      const point: MathBoardPoint = {
        id: makeMathBoardId('point', objectIdSet(current)),
        kind: 'point',
        label: current.mode === 'complex' ? nextComplexName(current.objects) : nextPointLabel(current),
        x: clickX,
        y: clickY,
      };
      pointId = point.id;
      createdPointId = point.id;
      next = { ...current, objects: [...current.objects, point] };
    }

    const refs = [...prior, pointId];
    if (activeTool === 'polygon') {
      pendingRefsRef.current = refs;
      setPendingRefs(refs);
      specRef.current = next;
      if (createdPointId) {
        commitSpec(next);
        setSelectedId(createdPointId);
      }
      return;
    }

    if (refs.length < 2) {
      pendingRefsRef.current = refs;
      setPendingRefs(refs);
      specRef.current = next;
      if (createdPointId) {
        commitSpec(next);
        setSelectedId(createdPointId);
      }
      return;
    }

    pendingRefsRef.current = [];
    setPendingRefs([]);
    const obj = buildShapeObject(activeTool, refs[0], refs[1], next);
    if (!obj) return;
    const finalSpec = { ...next, objects: [...next.objects, obj] };
    specRef.current = finalSpec;
    commitSpec(finalSpec);
    setSelectedId(obj.id);
  }, [commitSpec, finishPolygonWith]);

  const addFunction = useCallback(() => {
    const current = specRef.current;
    // Canonical labels: existing "f(x)" reserves "f" so we never create a
    // duplicate displayed name; skips reserved/builtin letters like i/x/y.
    const label = nextFunctionLabel(current.objects);
    const obj: MathBoardFunction = {
      id: makeMathBoardId('function', objectIdSet(current)),
      kind: 'function',
      label,
      expr: 'x^2',
      color: 'primary',
      strokeWidth: 2.5,
    };
    const next = { ...current, objects: [...current.objects, obj] };
    specRef.current = next;
    toolRef.current = 'select';
    pendingRefsRef.current = [];
    setTool('select');
    setPendingRefs([]);
    commitSpec(next);
    setSelectedId(obj.id);
    showSidebarTab('algebra');
    setSheetOpen(false);
    showToast(`已添加函数 ${label}(x) = x^2，可在代数区修改表达式`);
  }, [commitSpec, showToast]);

  const addSlider = useCallback(() => {
    const current = specRef.current;
    const name = nextSliderName(current);
    const obj: MathBoardSlider = {
      id: makeMathBoardId('slider', objectIdSet(current)),
      kind: 'slider',
      name,
      min: 0,
      max: 5,
      step: 0.1,
      value: 1,
      color: 'primary',
    };
    const next = { ...current, objects: [...current.objects, obj] };
    specRef.current = next;
    toolRef.current = 'select';
    pendingRefsRef.current = [];
    setTool('select');
    setPendingRefs([]);
    commitSpec(next);
    setSelectedId(obj.id);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) setSheetOpen(false);
    showToast(`已添加滑动条 ${name}（0–5，步长 0.1），已放到图上，可收回或输入当前值`);
  }, [commitSpec, showToast]);

  const handleAddEquation = useCallback((raw: string) => {
    const current = specRef.current;
    const result = submitBoardExpression(current, raw);
    if (!result.ok) return result;
    if (!result.objects.length) return { ok: true as const, answer: result.message };
    const next = { ...current, objects: result.objects };
    specRef.current = next;
    toolRef.current = 'select';
    pendingRefsRef.current = [];
    setTool('select');
    setPendingRefs([]);
    commitSpec(next);
    highlightInput(result.primaryId);
    showSidebarTab('algebra');
    showToast(result.message);
    return { ok: true as const, message: result.message };
  }, [commitSpec, showToast, showSidebarTab, highlightInput]);

  const beginEditExpression = useCallback((id: string) => {
    const current = specRef.current;
    const target = current.objects.find((o) => o.id === id);
    if (!target || !mathBoardObjectOriginalExpression(target, current)) {
      showToast('这种派生几何对象没有独立的代数原始表达式；请编辑它引用的点、线或使用属性面板');
      return;
    }
    setSelectedId(id);
    showSidebarTab('algebra');
    if (typeof window !== 'undefined' && window.innerWidth < 1024) setSheetOpen(true);
    setExpressionEditRequest((prev) => ({ id, nonce: (prev?.nonce ?? 0) + 1 }));
  }, [showToast, showSidebarTab]);

  const handleEditExpression = useCallback((id: string, raw: string) => {
    const current = specRef.current;
    const result = submitBoardExpression(current, raw, id);
    if (!result.ok) return result;
    const next = { ...current, objects: result.objects };
    specRef.current = next;
    toolRef.current = 'select';
    pendingRefsRef.current = [];
    setTool('select');
    setPendingRefs([]);
    commitSpec(next);
    highlightInput(id);
    showToast(result.message);
    return { ok: true as const, message: result.message };
  }, [commitSpec, showToast, highlightInput]);

  const deleteObject = useCallback((id: string) => {
    const current = specRef.current;
    // Cascade delete transitive dependents in one undoable commit (mirrors the
    // Rust mathboard_remove semantics) so no broken references remain.
    const removed = collectMathBoardDeleteIds(current, [id]);
    if (!removed.has(id)) return;
    const next = { ...current, objects: current.objects.filter((o) => !removed.has(o.id)) };
    specRef.current = next;
    pendingRefsRef.current = pendingRefsRef.current.filter((r) => !removed.has(r));
    setPendingRefs(pendingRefsRef.current);
    commitSpec(next);
    setSelectedId((prev) => (prev && removed.has(prev) ? null : prev));
    const dependentCount = removed.size - 1;
    showToast(
      dependentCount > 0
        ? `已删除该对象及 ${dependentCount} 个依赖对象（可撤销）`
        : '已删除对象（可撤销）',
    );
  }, [commitSpec, showToast]);

  const replaceObject = useCallback((nextObj: MathBoardObject) => {
    const current = specRef.current;
    if (!current.objects.some((o) => o.id === nextObj.id)) return;
    const result = applyBoardChange(current, { ok: true, objects: [nextObj], primaryId: nextObj.id, message: '' });
    if (!result.ok) return showToast(result.error);
    commitSpec({ ...current, objects: result.objects });
  }, [commitSpec, showToast]);

  useEffect(() => {
    if (tool !== 'pick') return;
    if (is3D || pick.ids.some(id => !spec.objects.some(o => o.id === id))) switchTool('select');
  }, [tool, pick.ids, spec.objects, switchTool, is3D]);

  const acceptParameter = (id: string | null, x?: number, otherHits: string[] = []) => {
    const current = specRef.current;
    let result = pickParameter(current, pick, id, x);
    // A point or a previously picked line can cover the required curve.
    // Probe the other candidates without committing a rejected parameter.
    for (const candidate of otherHits) {
      if (!('error' in result)) break;
      const alternative = pickParameter(current,pick,candidate,x);
      if (!('error' in alternative)) { id = candidate; result = alternative; }
    }
    if ('error' in result) { setPickMessage(result.error); return; }
    setPickMessage('');
    if ('next' in result) {
      setPick(result.next);
      if (id) setSelectedId(id);
      return;
    }
    switchTool('select');
    setSheetOpen(false);
    if ('expression' in result) {
      const answer = handleAddEquation(result.expression);
      if (!answer.ok) setToolResult({text:answer.error,objects:current.objects});
      else if (answer.answer) setToolResult({ text:result.expression + ' ≈ ' + answer.answer,
        area:result.area, objects:current.objects });
      return;
    }
    const next = { ...current, objects: [...current.objects, result.object] };
    const point = result.object;
    if (pick.index === 'auto' && point.kind === 'point' && point.construct?.type === 'intersection') {
      const { a, b } = point.construct;
      if (canvasRef.current?.getHandle()?.hasSecondIntersection(a, b)) {
        next.objects.push({
          ...point, id: makeMathBoardId('point', objectIdSet(next)), label: nextPointLabel(next),
          construct: { ...point.construct, index: 1 },
        });
      }
    }
    specRef.current = next;
    commitSpec(next);
    setSelectedId(result.object.id);
    showSidebarTab('algebra');
  };

  // Measurement overlays are transient. They follow the camera in user
  // coordinates, and are removed when their source graph changes or on Esc.
  useEffect(() => {
    if (!toolResult) return;
    if (spec.objects !== toolResult.objects || previewSpec) {
      setToolResult(null);
      return;
    }
    if (toolResult.area) return canvasRef.current?.getHandle()?.shadeIntegral(toolResult.area);
  }, [toolResult, spec.objects, previewSpec]);

  const pickSurface = (x: number, y: number, hits: string[] = []) => {
    const target = canvasRef.current?.getHandle()?.resolveSnap(x,y);
    acceptParameter(hits[0] ?? target?.pointId ?? null,target?.x ?? round2(x),hits.slice(1));
  };

  const clearBoard = useCallback(() => {
    const current = specRef.current;
    if (current.objects.length === 0) return;
    const next = { ...current, objects: [] };
    specRef.current = next;
    pendingRefsRef.current = [];
    setPendingRefs([]);
    commitSpec(next);
    setSelectedId(null);
    showSidebarTab('tools');
    showToast('已清空画板对象（可撤销）');
  }, [commitSpec, showToast]);

  const onPickToolFromSidebar = useCallback((next: MathBoardTool) => {
    switchTool(next);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) setSheetOpen(false);
  }, [switchTool]);

  const onOpenConstructFromSidebar = useCallback((defId?: string) => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) setSheetOpen(false);
    openConstruct(defId ?? 'midpoint');
  }, [openConstruct]);

  const cancelPending = useCallback(() => {
    pendingRefsRef.current = [];
    setPendingRefs([]);
  }, []);

  const finishPendingPolygon = useCallback(() => {
    if (toolRef.current === 'polygon' && pendingRefsRef.current.length >= 3) {
      finishPolygonWith(pendingRefsRef.current);
    }
  }, [finishPolygonWith]);

  const finishPolygonRef = useRef(finishPendingPolygon);
  const cancelPendingRef = useRef(cancelPending);
  const toggleSnapRef = useRef<() => void>(() => {});
  const switchDimensionRef = useRef<(next: MathBoardDimension) => void>(() => {});
  finishPolygonRef.current = finishPendingPolygon;
  cancelPendingRef.current = cancelPending;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (shouldIgnoreStageShortcut(e)) return;
      if (handleDocumentHistoryShortcut(e, undoDocument, redoDocument)) return;
      const target = e.target as HTMLElement | null;
      if ((e.key === 'Delete' || e.key === 'Backspace') && !is3D && selectedId) {
        e.preventDefault();
        deleteObject(selectedId);
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (e.key === '2') { e.preventDefault(); switchDimensionRef.current('2d'); return; }
        if (lower === 'c') { e.preventDefault(); switchDimensionRef.current('complex'); return; }
        if (e.key === '3') { e.preventDefault(); switchDimensionRef.current('3d'); return; }
        if (!is3D) {
          if (lower === 's') { e.preventDefault(); toggleSnapRef.current(); return; }
          if (lower === 'f') { e.preventDefault(); canvasRef.current?.zoomFit(); return; }
          if (lower === 'r' || e.key === '0') { e.preventDefault(); canvasRef.current?.zoomReset(); return; }
          if (e.key === '+' || e.key === '=') { e.preventDefault(); canvasRef.current?.zoomBy(0.8); return; }
          if (e.key === '-') { e.preventDefault(); canvasRef.current?.zoomBy(1.25); return; }
          if (lower === 'g') {
            e.preventDefault();
            const cur = specRef.current;
            commitSpec({
              ...cur,
              viewport: {
                ...cur.viewport,
                showGrid: cur.viewport.showGrid === false ? true : false,
              },
            });
            return;
          }
        }
      }
      if (e.key !== 'Escape' && target && (target.tagName === 'BUTTON' || target.tagName === 'A')) return;
      if (e.key === 'Escape') {
        setToolResult(null);
        if (toolRef.current !== 'select' || pendingRefsRef.current.length > 0) {
          cancelPendingRef.current();
          toolRef.current = 'select';
          // switch tool state via the same setter used by the toolbar
          setTool('select');
        }
      } else if (e.key === 'Enter' && toolRef.current === 'polygon') {
        if (pendingRefsRef.current.length >= 3) {
          e.preventDefault();
          finishPolygonRef.current();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undoDocument, redoDocument, is3D, selectedId, deleteObject, commitSpec]);

  const copyFence = useCallback(async () => {
    try {
      const ok = await handleCopy('mathboard', serializeMathBoardFence(useAcademyStore.getState().doc.mathBoard ?? specRef.current));
      if (ok !== undefined) showToast(ok ? '已复制 ```mathboard Markdown 片段' : '复制失败：请检查剪贴板权限');
    } catch {
      showToast('复制失败：请检查剪贴板权限');
    }
  }, [handleCopy, showToast]);

  const fileBase = useMemo(() => {
    return sanitizeFileBaseName(spec.title || activeSession?.title || '数学画板', {
      fallback: 'mathboard', maxLength: 60, replaceWhitespace: true, trimBefore: false,
    });
  }, [spec.title, activeSession?.title]);

  const handleExportSvg = useCallback(() => {
    try {
      const svg = (is3D ? threeDController?.exportSvg() : canvasRef.current?.exportSvg()) ?? '';
      if (!svg) throw new Error(is3D ? '3D 画布尚未就绪' : '画板尚未就绪');
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
      downloadBlobUrl(`${fileBase}.svg`, url);
      showToast(`已导出 ${fileBase}.svg`);
    } catch (err) {
      showToast(`导出 SVG 失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, [fileBase, showToast, is3D, threeDController]);

  const handleExportPng = useCallback(async () => {
    if (exportingPng) return;
    setExportingPng(true);
    try {
      if (is3D && !threeDController) throw new Error('3D 画布尚未就绪');
      const dataUrl = is3D ? await threeDController?.exportPng(2) : await canvasRef.current?.exportPng(2);
      if (!dataUrl || !dataUrl.startsWith('data:image/png')) throw new Error('导出结果为空');
      downloadBlobUrl(`${fileBase}.png`, dataUrl, false);
      showToast(`已导出 ${fileBase}.png（2× 清晰度）`);
    } catch (err) {
      showToast(`导出 PNG 失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setExportingPng(false);
    }
  }, [exportingPng, fileBase, showToast, is3D, threeDController]);

  const handleInsert = useCallback((target: 'canvas' | 'note' | 'slide') => {
    insertMathBoardIntoCurrentSession(target, useAcademyStore.getState().doc.mathBoard ?? specRef.current);
  }, [insertMathBoardIntoCurrentSession]);

  const saveSnap = useCallback((enabled: boolean, kinds: SnapKind[]) => {
    setSnapEnabled(enabled);
    setSnapKinds(kinds);
    try {
      localStorage.setItem('jj_mathboard_snap',enabled ? '1' : '0');
      localStorage.setItem('jj_mathboard_snap_kinds',JSON.stringify(kinds));
    } catch { /* Settings remain available for this session. */ }
  }, []);
  const toggleSnap = useCallback(() => {
    const kinds = snapKinds.length ? snapKinds : DEFAULT_SNAPS;
    saveSnap(!snapEnabled,kinds);
    showToast(snapEnabled ? '已关闭自动吸附' : '已开启吸附 · '+kinds.map(k => SNAP_LABELS[k]).join('、'));
  }, [saveSnap,showToast,snapEnabled,snapKinds]);
  const toggleSnapKind = (kind: SnapKind) => {
    const next = snapKinds.includes(kind) ? snapKinds.filter(k => k !== kind) : [...snapKinds,kind];
    saveSnap(next.length > 0,next);
  };
  toggleSnapRef.current = toggleSnap;

  const closeContextMenu = useCallback(() => setContextMenu(null), []);

  const handleAlgebraContextMenu = useCallback((objectId: string | null, clientX: number, clientY: number) => {
    if (is3D) return;
    if (objectId) setSelectedId(objectId);
    setContextMenu({ clientX, clientY, objectId, worldX: null, worldY: null });
  }, [is3D]);

  const addPointAtWorld = useCallback((worldX: number, worldY: number) => {
    const current = specRef.current;
    // The context menu captures the preview coordinates when it opens.
    const existing = canvasRef.current?.getHandle()?.findNearestPointId(worldX,worldY,EXACT_POINT_PX);
    if (existing) {
      pendingRefsRef.current = [];
      setPendingRefs([]);
      setSelectedId(existing);
      showToast('此处已有点，已选中该点');
      return;
    }
    const point: MathBoardPoint = {
      id: makeMathBoardId('point', objectIdSet(current)),
      kind: 'point',
      label: current.mode === 'complex' ? nextComplexName(current.objects) : nextPointLabel(current),
      x: snapEnabled ? worldX : round2(worldX),
      y: snapEnabled ? worldY : round2(worldY),
    };
    const next = { ...current, objects: [...current.objects, point] };
    specRef.current = next;
    pendingRefsRef.current = [];
    setPendingRefs([]);
    commitSpec(next);
    setSelectedId(point.id);
    showToast(`已添加点 ${point.label ?? ''}（${point.x}, ${point.y}）`);
  }, [commitSpec, showToast, snapEnabled]);

  const handleCanvasContextMenu = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (is3D) return;
    if (event.target instanceof Element && event.target.closest('[data-mb-graph-sliders]')) return;
    event.preventDefault();
    event.stopPropagation();
    const handle = canvasRef.current?.getHandle();
    const preview = handle?.getSnapPreviewAtClientPoint(event.clientX, event.clientY) ?? null;
    // A snap-preview point inside the magnet radius must open that point's
    // object menu (clicking/pressing there also targets the existing point),
    // never the canvas "add point here" menu that would duplicate it.
    const snapPointId = preview?.kind === 'point' && preview.pointId &&
      specRef.current.objects.some((o) => o.id === preview.pointId)
      ? preview.pointId
      : null;
    const objectId = handle?.getObjectIdAtClientPoint(event.clientX, event.clientY) ?? snapPointId;
    let worldX: number | null = null;
    let worldY: number | null = null;
    if (!objectId && preview) {
      worldX = preview.x;
      worldY = preview.y;
    } else if (!objectId) {
      try {
        const coords = handle?.getBoard()?.getUsrCoordsOfMouse?.({
          clientX: event.clientX,
          clientY: event.clientY,
        }) as number[] | undefined;
        if (Array.isArray(coords)) {
          const x = Number(coords[0]);
          const y = Number(coords[1]);
          if (Number.isFinite(x) && Number.isFinite(y)) {
            worldX = x;
            worldY = y;
          }
        }
      } catch { /* fall back to a menu without world coordinates */ }
    }
    if (objectId) setSelectedId(objectId);
    setContextMenu({
      clientX: event.clientX,
      clientY: event.clientY,
      objectId,
      worldX,
      worldY,
    });
  }, [is3D]);

  useEffect(() => {
    if (is3D) setContextMenu(null);
  }, [is3D]);

  const handleCanvasPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    surfacePointerButtonRef.current = event.button;
  }, []);

  const snapFrame = useRef<number | null>(null);
  const pendingSnap = useRef<{ clientX: number; clientY: number; shell: HTMLDivElement } | null>(null);
  const cancelSnapFrame = useCallback(() => {
    if (snapFrame.current !== null) cancelAnimationFrame(snapFrame.current);
    snapFrame.current = null;
    pendingSnap.current = null;
  }, []);
  const clearSnapPreview = useCallback(() => {
    cancelSnapFrame();
    setSnapPreview(null);
  }, [cancelSnapFrame]);

  const paintSnapPreview = useCallback(() => {
    snapFrame.current = null;
    const move = pendingSnap.current;
    pendingSnap.current = null;
    const handle = canvasRef.current?.getHandle();
    if (!move || !handle) return;
    // Use JSXGraph's grab offset even on WebViews reporting buttons=0 on touch.
    const selecting = toolRef.current === 'select';
    const excludeId = selecting ? handle.getDraggedPointId() : undefined;
    const preview = selecting && !excludeId ? null :
      handle.getSnapPreviewAtClientPoint(move.clientX, move.clientY, { excludeId });
    if (!preview) {
      setSnapPreview(null);
      return;
    }
    const rect = move.shell.getBoundingClientRect();
    const point = preview.pointId ? specRef.current.objects.find(o => o.id === preview.pointId) : null;
    const label = (excludeId ? '松手吸附 · ' : '吸附 · ') + (point?.label?.trim() || SNAP_LABELS[preview.kind]);
    const next = {
      left: preview.clientX - rect.left, top: preview.clientY - rect.top,
      kind: preview.kind, label, alignLeft: preview.clientX > rect.left + rect.width / 2,
    };
    setSnapPreview(prev => prev && prev.left === next.left && prev.top === next.top &&
      prev.kind === next.kind && prev.label === label && prev.alignLeft === next.alignLeft ? prev : next);
  }, []);

  const handleCanvasPointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (is3D || !snapEnabled) return;
    if (event.target instanceof Element && event.target.closest('[data-mb-graph-sliders]')) {
      clearSnapPreview();
      return;
    }
    if (toolRef.current === 'select' && !canvasRef.current?.getHandle()?.getDraggedPointId()) return;
    pendingSnap.current = { clientX: event.clientX, clientY: event.clientY, shell: event.currentTarget };
    if (snapFrame.current === null) snapFrame.current = requestAnimationFrame(paintSnapPreview);
  }, [is3D, snapEnabled, clearSnapPreview, paintSnapPreview]);

  useEffect(() => {
    clearSnapPreview();
    return cancelSnapFrame;
  }, [snapEnabled, snapKinds, is3D, tool, clearSnapPreview, cancelSnapFrame]);

  const handleDimensionChange = useCallback(
    (next: MathBoardDimension) => {
      setDimension(next);
      if (threeDView) {
        const current = useAcademyStore.getState().doc.mathBoard ?? specRef.current;
        updateMathBoard({
          ...current,
          ...(next === 'complex' && !current.complexPlane ? { complexPlane: createEmptyMathBoard() } : {}),
          mode: next,
          ...(next === '3d' && !current.scene3d
            ? { scene3d: createEmptyMathBoard3DScene() }
            : {}),
        });
      }
    },
    [threeDView, updateMathBoard],
  );
  switchDimensionRef.current = handleDimensionChange;

  useEffect(() => {
    if (!threeDView) return;
    const next: MathBoardDimension = resolveMathBoardDimension(spec, Boolean(threeDView));
    setDimension((cur) => (cur === next ? cur : next));
  }, [spec, threeDView]);

  useEffect(() => {
    setExpressionEditRequest(null);
    setPreviewSlider(null);
    setContextMenu(null);
    setSheetOpen(false);
    setSelectedId(null);
    switchTool('select');
  }, [dimension, activeSessionId, setSelectedId, switchTool]);

  const selectedObject = tool === 'select' && selectedId ? spec.objects.find(o => o.id === selectedId) : null;
  const selectedText = selectedObject ? mathBoardAlgebraText(selectedObject,spec) : '';
  let toolHint = '';
  if (tool === 'pick') {
    toolHint = pickMessage || pickHint(pick);
  } else if (tool === 'select') {
    toolHint = selectedText ? '选中 · ' + selectedText + ' · 重叠时再点切换' : '拖自由点/滑块改值 · 拖对象标签调整位置 · 拖空白平移 · 双指平移 · 捏合或滚轮缩放';
  } else if (tool === 'point') {
    toolHint = '点击画板放置自由点（点击已有点可选中它）';
  } else if (tool === 'polygon') {
    toolHint = pendingRefs.length === 0
      ? '依次点击至少 3 个顶点（点击空白会自动创建点）'
      : pendingRefs.length < 3
        ? `已选 ${pendingRefs.length} 个顶点，继续点击（至少 3 个）`
        : `已选 ${pendingRefs.length} 个顶点 · 再次点击第一个顶点、按 Enter 或点下方「完成多边形」`;
  } else {
    const labels = TWO_POINT_LABELS[tool] ?? ['点', '点'];
    toolHint = pendingRefs.length === 0
      ? `点击空白或已有点作为${labels[0]}，再点第二个点作为${labels[1]}`
      : `已选${labels[0]} · 请点击第二个点（${labels[1]}）`;
  }

  const title = spec.title?.trim() || activeSession?.title || '数学画板';
  const isEmpty = spec.objects.length === 0;
  const companionOverlay =
    showExplanationCompanion && companionTargetId && companionAnchor ? (
      <div
        className="jj-math-companion no-print pointer-events-none absolute left-0 top-0 z-30"
        data-testid="mb-companion"
        data-companion-target={companionTargetId}
        data-companion-dimension={is3D ? '3d' : '2d'}
        style={{ translate: `${companionAnchor.left}px ${companionAnchor.top}px` }}
      >
        <CompanionAvatar
          pose={focusPose}
          isThinking={isThinking}
          bubble={null}
          hideBubble
          draggable={false}
          onOpenDrawer={() => setChatDrawerOpen(true)}
          size="md"
          bubbleSide={companionAnchor.side}
        />
      </div>
    ) : null;

  return (
    <div
      className="no-print relative w-full h-full min-h-0 flex flex-col bg-[var(--md-sys-color-surface)] text-[var(--md-sys-color-on-surface)] overflow-hidden"
      data-mathboard-view=""
      data-mb-tool-active={tool}
      data-mb-dimension={dimension}
    >
      {/* Header: unified 2D/3D title, sidebar toggle (mobile/pad), mode switch, zoom, export + insert */}
      <div
        className="jj-board-header flex flex-col shrink-0 px-[8px] md:px-[16px] py-[8px] gap-1.5 border-b border-[var(--md-sys-color-outline-variant)]/60"
        data-testid="mb-header"
      >
        <div className="flex flex-wrap items-center gap-[8px] min-w-0">
          <div className="size-[28px] sm:size-[36px] rounded-xl sm:rounded-2xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] flex items-center justify-center shrink-0">
            <DraftingCompass className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
          </div>
          <div className="jj-board-title min-w-0 flex-1 basis-[80px]">
            <div className="flex items-center gap-1.5 min-w-0">
              <h2 className="text-sm md:text-base font-medium truncate" title={title}><InlineMath text={title} /></h2>
              <span className="hidden md:inline-flex items-center px-1.5 py-0.5 rounded-full text-jj-10 font-medium bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)] shrink-0">
                数学画板 · {dimension === 'complex' ? '复平面' : is3D ? '3D' : '2D'}
              </span>
            </div>
          </div>

          <div className="jj-board-actions flex flex-wrap w-full sm:w-auto items-center gap-[4px] justify-between sm:justify-end sm:ml-auto min-w-0">
            <div className="flex items-center gap-[4px] shrink-0">
              <button
                type="button"
                data-testid="mb-open-sidebar"
                onClick={() => (is3D ? threeDController?.openSheet?.() : setSheetOpen(true))}
                aria-label="打开工具与代数区"
                aria-haspopup="dialog"
                title="打开工具与代数区"
                className="lg:hidden inline-flex items-center gap-1 px-2 py-1 rounded-full text-jj-11-5 font-medium border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors shrink-0"
              >
                <PanelLeftOpen className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">工具 / 代数区</span>
              </button>
              <MathBoardModeSwitch
                workspaceId={workspaceId}
                mode={dimension}
                onChange={handleDimensionChange}
                enable3d={Boolean(threeDView)}
              />
            </div>
            <div className="flex items-center gap-[2px] sm:gap-[4px] flex-wrap">
              <DocumentHistoryButtons
                testIdPrefix="mb"
                className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] disabled:opacity-35 disabled:cursor-not-allowed [&>svg]:size-4"
              />
              <div className="w-px h-4 bg-[var(--md-sys-color-outline-variant)] mx-0.5" />
              <button
                type="button"
                data-testid="mb-zoom-out" aria-label="缩小视图"
                onClick={() => (is3D ? threeDController?.zoomBy(0.8) : canvasRef.current?.zoomBy(1.25))}
                title={is3D ? '缩小 3D 视图 (-)' : '缩小画板 (-)'}
                className="hidden sm:inline-flex p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              {!is3D && (
                <button
                  type="button"
                  data-testid="mb-zoom-reset" aria-label="重置视图"
                  onClick={() => canvasRef.current?.zoomReset()}
                  title="重置画板视图 (R / 0)"
                  className="hidden sm:inline-flex p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                data-testid="mb-zoom-in" aria-label="放大视图"
                onClick={() => (is3D ? threeDController?.zoomBy(1.25) : canvasRef.current?.zoomBy(0.8))}
                title={is3D ? '放大 3D 视图 (+)' : '放大画板 (+)'}
                className="hidden sm:inline-flex p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                data-testid="mb-zoom-fit"
                onClick={() => (is3D ? threeDController?.resetView() : canvasRef.current?.zoomFit())}
                title={is3D ? '重置 3D 视角 (R / 0)' : '居中适配 (F)'}
                className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
              >
                {is3D ? <RotateCcw className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
              </button>
              <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  data-testid="mb-more-trigger"
                  title="画板菜单：插入与导出"
                  aria-label="画板菜单：插入与导出"
                  className="p-2 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors text-[var(--md-sys-color-on-surface-variant)]"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <SafeDropdownContent data-slot="menu-content"
                  align="end"
                  sideOffset={8}
                  className="z-[60] w-64 p-1.5 rounded-2xl bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl text-xs"
                >
                  <DropdownMenu.Label className="px-3 py-1.5 text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">插入</DropdownMenu.Label>
                  <DropdownMenu.Item data-testid="mb-insert-canvas" onSelect={() => handleInsert('canvas')} className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2">
                    <LayoutGrid className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
                    <span>插入到画布</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item data-testid="mb-insert-note" onSelect={() => handleInsert('note')} className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2">
                    <NotebookPen className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)]" />
                    <span>插入到笔记</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item data-testid="mb-insert-slide" onSelect={() => handleInsert('slide')} className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2">
                    <Presentation className="w-3.5 h-3.5 text-jj-amber" />
                    <span>插入到 Slide</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item data-testid="mb-copy-fence" onSelect={() => void copyFence()} className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2">
                    {copied ? <Check className="w-3.5 h-3.5 text-[var(--md-sys-color-mastery)]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? '已复制' : '复制为 Markdown'}</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Separator className="my-1 h-px bg-[var(--md-sys-color-outline-variant)]" />
                  <DropdownMenu.Label className="px-3 py-1.5 text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">导出</DropdownMenu.Label>
                  <DropdownMenu.Item
                    data-testid="mb-export-svg"
                    onSelect={handleExportSvg}
                    className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>导出 SVG</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    data-testid="mb-export-png"
                    disabled={exportingPng}
                    onSelect={() => void handleExportPng()}
                    className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2 disabled:opacity-45"
                  >
                    {exportingPng ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                    <span>{exportingPng ? '正在导出 PNG…' : '导出 PNG'}</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Separator className="my-1 h-px bg-[var(--md-sys-color-outline-variant)] sm:hidden" />
                  <DropdownMenu.Item
                    onSelect={() => (is3D ? threeDController?.zoomBy(1.25) : canvasRef.current?.zoomBy(0.8))}
                    className="sm:hidden px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                    <span>放大视图</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={() => (is3D ? threeDController?.zoomBy(0.8) : canvasRef.current?.zoomBy(1.25))}
                    className="sm:hidden px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                    <span>缩小视图</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Separator className="my-1 h-px bg-[var(--md-sys-color-outline-variant)]" />
                  <DropdownMenu.Item
                    data-testid="mb-clear"
                    disabled={is3D ? threeDObjectCount === 0 : isEmpty}
                    onSelect={() => (is3D ? threeDController?.clearObjects() : clearBoard())}
                    className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{is3D ? '清空 3D 场景对象' : '清空画板对象'}</span>
                  </DropdownMenu.Item>
                  {!is3D && (
                    <>
                    <DropdownMenu.CheckboxItem checked={snapEnabled}
                      data-testid="mb-toggle-snap"
                      onSelect={toggleSnap}
                      className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2"
                    >
                      <Check className={`w-3.5 h-3.5 ${snapEnabled ? 'text-[var(--md-sys-color-primary)]' : 'opacity-35'}`} />
                      <span>自动吸附：{snapEnabled ? '开' : '关'}</span>
                      <kbd className="ml-auto text-jj-10">S</kbd>
                    </DropdownMenu.CheckboxItem>
                    <DropdownMenu.Group aria-label="吸附类型" className="grid grid-cols-2 gap-1 px-1 pb-1">
                      {SNAP_KINDS.map(kind => (
                        <DropdownMenu.CheckboxItem key={kind} data-testid={'mb-snap-'+kind}
                          checked={snapKinds.includes(kind)}
                          onSelect={event => { event.preventDefault(); toggleSnapKind(kind); }}
                          className="flex items-center gap-1.5 min-h-9 px-2 rounded-xl cursor-pointer outline-none focus:bg-[var(--md-sys-color-surface-container-highest)] data-[state=checked]:bg-[var(--md-sys-color-secondary-container)] data-[state=checked]:text-[var(--md-sys-color-on-secondary-container)]">
                          <Check aria-hidden className={snapKinds.includes(kind) ? 'size-3.5' : 'size-3.5 invisible'} />
                          {SNAP_LABELS[kind]}
                        </DropdownMenu.CheckboxItem>
                      ))}
                    </DropdownMenu.Group>
                    </>
                  )}
                </SafeDropdownContent>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
            </div>
          </div>
        </div>

        {stepMode && (
          <div
            data-testid="mb-step-context"
            className="flex [@media(max-height:460px)]:hidden items-center gap-2 px-3 py-1.5 rounded-2xl bg-[var(--md-sys-color-tertiary-container)]/55 border border-[var(--md-sys-color-tertiary)]/30 text-jj-11 min-w-0"
          >
            <span className="px-2 py-0.5 rounded-full bg-[var(--md-sys-color-tertiary)] text-jj-amber-ink font-semibold shrink-0">
              Step {Math.max(1, activeStepIndex)}
            </span>
            <span className="truncate text-[var(--md-sys-color-on-surface)]" title={activeStep?.summary || focusBubble || ''}>
              <InlineMath text={activeStep?.summary || focusBubble || '等待 AI 在本步数学画板上做出一处构造或标注…'} />
            </span>
          </div>
        )}
      </div>

      {/* Workspace: left 代数区 + center board canvas */}
      <div
        className={`jj-mb-layout flex-1 min-h-0 gap-2 p-2 md:gap-3 md:p-3 lg:p-4 ${is3D ? 'hidden' : 'flex'}`}
        id={workspaceId + '-2d'}
        role="tabpanel"
        aria-labelledby={workspaceId + (dimension === 'complex' ? '-tab-complex' : '-tab-2d')}
        data-testid="mb-workspace"
      >
        <aside
          className={`jj-math-sidebar hidden lg:flex relative z-30 shrink-0 rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] overflow-hidden min-h-0 shadow-sm ${!sidebar.mounted ? 'w-[64px]' : 'w-[356px] xl:w-[372px]'}`}
          data-testid="mb-sidebar"
          data-collapsed={sidebarCollapsed ? 'true' : 'false'}
        >
          <SidebarRail panelId={panelId} tab={sidebarTab} onTab={handleSidebarRailTab} collapsed={sidebarCollapsed} objectCount={algebraObjectCount} sliderCount={sliders.length} />
          {sidebar.mounted && <div {...sidebar.props} data-panel="left" className="flex-1 min-w-0 flex flex-col min-h-0" id={panelId} role="tabpanel" aria-labelledby={panelId + '-' + sidebarTab} data-testid="mb-sidebar-content">
            {sidebarTab === 'algebra' ? (
              <Inspector
                spec={spec}
                selectedId={selectedId}
                warnings={warnings}
                issues={issues}
                onSelect={tool === 'pick' ? acceptParameter : setSelectedId}
                onReplace={replaceObject}
                onDelete={deleteObject}
                onAddEquation={handleAddEquation}
                onEditExpression={handleEditExpression}
                expressionEditRequest={expressionEditRequest}
                onEditExpressionDone={() => setExpressionEditRequest(null)}
                onBeginEditExpression={beginEditExpression}
                onOpenConstruct={() => showSidebarTab('tools')}
                onOpenContextMenu={handleAlgebraContextMenu}
                algebraObjects={algebraObjects}
                onSelectEditableRow={tool === 'pick' ? acceptParameter : selectEditableRow}
                showProperties={showProperties}
              />
            ) : sidebarTab === 'tools' ? (
              <ToolsPanel
                tool={tool}
                canClear={!isEmpty}
                complex={dimension === 'complex'} activePick={tool === 'pick' ? pick.id : undefined} onComplexOperation={openConstruct} onPickTool={onPickToolFromSidebar}
                onOpenConstruct={onOpenConstructFromSidebar}
                onAddFunction={addFunction}
                onAddSlider={addSlider}
                onClear={clearBoard}
              />
            ) : (
              <SlidersPanel
                onDelete={deleteObject}
                sliders={sliders}
                selectedId={selectedId}
                onSelect={setSelectedId}
                onReplace={replaceObject}
                onAddSlider={addSlider}
                onEdit={(id) => {
                  setSelectedId(id);
                  showSidebarTab('algebra');
                }}
              />
            )}
          </div>}
        </aside>
        <div
          ref={boardShellRef}
          className="jj-graph-shell relative flex-1 min-w-0 min-h-0 touch-none overscroll-none rounded-3xl border border-[var(--md-sys-color-outline-variant)] overflow-hidden bg-[var(--md-sys-color-surface-container-lowest)] shadow-sm"
          data-testid="mb-canvas-shell"
          data-mb-selected={selectedId ?? undefined}
          onPointerDownCapture={handleCanvasPointerDown}
          onPointerMoveCapture={handleCanvasPointerMove}
          onPointerLeave={clearSnapPreview}
          onPointerUpCapture={clearSnapPreview}
          onPointerCancelCapture={clearSnapPreview}
          onContextMenu={handleCanvasContextMenu}
        >
          <MathBoardCanvas
            key={spec.mode === 'complex' ? 'complex' : '2d'}
            ref={canvasRef}
            spec={spec}
            previewSpec={previewSpec}
            onChange={handleEngineChange}
            selectedId={selectedId}
            onSelect={handleSelect}
            focusObjectId={focusId}
            tool={tool}
            snapEnabled={snapEnabled}
            snapKinds={snapKinds}
            onSurfaceClick={tool === 'pick' ? pickSurface : handleSurfaceClick}
            onWarnings={setWarnings}
          />

          {snapPreview && (
            <div
              data-testid="mb-snap-indicator"
              data-mb-snap-kind={snapPreview.kind}
              aria-hidden="true"
              className="pointer-events-none absolute z-20 size-4 -ml-2 -mt-2"
              style={{ left: snapPreview.left, top: snapPreview.top }}
            >
              <span className="absolute inset-0 rounded-full border-2 border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary)]/25" />
              <span className={`absolute ${snapPreview.alignLeft ? 'right-5' : 'left-5'} -top-px max-w-36 truncate rounded-full border border-[var(--md-sys-color-primary)]/40 bg-[var(--md-sys-color-surface-container-high)] px-2 py-0.5 text-jj-9-5 font-medium text-[var(--md-sys-color-on-surface)] shadow-sm`}>
                {snapPreview.label}
              </span>
            </div>
          )}

          {/* Tool hint overlay (never blocks the board) */}
          <div className="jj-board-hint absolute top-2 left-2 right-2 z-10 flex items-start justify-between gap-2 pointer-events-none">
            <div className="inline-flex min-w-0 items-center gap-1.5 px-2.5 py-1 rounded-full text-jj-11 bg-[var(--md-sys-color-surface-container-low)]/92 border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)] shadow-sm max-w-full">
              <DraftingCompass className="w-3 h-3 shrink-0 text-[var(--md-sys-color-primary)]" />
              <span className={toolResult ? 'break-all' : 'truncate'} role="status" data-testid="mb-tool-hint" title={toolResult?.text ?? toolHint}>
                {toolResult ? <span data-testid="mb-tool-result">{toolResult.text}</span> : tool === 'select' && !selectedText ? (
                  <>
                    <span className="sm:[@media(min-height:361px)]:hidden">拖点改值 · 双指缩放平移</span>
                    <span className="hidden sm:[@media(min-height:361px)]:inline">{toolHint}</span>
                  </>
                ) : toolHint}
              </span>
            </div>
            {toolResult && <button type="button" aria-label="收起计算结果" onClick={() => setToolResult(null)}
              className="jj-btn-sm pointer-events-auto rounded-full bg-[var(--md-sys-color-surface-container)]"><X className="size-4" /></button>}
            {!toolResult && (warnings.length > 0 || tool !== 'select') && (
              <div className="flex items-center justify-end gap-1.5 shrink-0">
                {tool === 'pick' && pick.id === 'intersection' && (
                  <button type="button" data-testid="mb-construct-index" title="切换自动取两个交点或单独取一个交点"
                    className="pointer-events-auto jj-btn-sm rounded-full bg-[var(--md-sys-color-surface-container)] px-2 text-jj-11"
                    onClick={() => setPick({ ...pick, index: pick.index === 'auto' ? 0 : pick.index === 0 ? 1 : 'auto' })}>
                    {pick.index === 'auto' ? '自动取点' : '交点 ' + (pick.index + 1)}
                  </button>
                )}
                {warnings.length > 0 && tool !== 'pick' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (typeof window !== 'undefined' && window.innerWidth < 1024) setSheetOpen(true);
                      else showSidebarTab('algebra');
                    }}
                    title={warnings.map((w) => w.message).join('\n')}
                    className="pointer-events-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-jj-11 bg-jj-pink/10 text-[var(--md-sys-color-on-surface)] border border-jj-pink/40 shadow-sm shrink-0"
                  >
                    <AlertTriangle className="w-3 h-3 text-jj-pink" />
                    <span>{warnings.length} 个对象无法绘制</span>
                  </button>
                )}
                {tool !== 'select' && (
                  <button
                    type="button"
                    data-testid="mb-quick-select"
                    onClick={() => switchTool('select')}
                    title="切换到选择工具（Esc）"
                    className="pointer-events-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-jj-11 font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border border-[var(--md-sys-color-primary)]/40 shadow-sm shrink-0 hover:opacity-90"
                  >
                    <MousePointer2 className="w-3 h-3" />
                    <span>{tool === 'pick' ? '取消' : '选择工具'}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Polygon / pending completion chip */}
          {tool === 'polygon' && pendingRefs.length >= 3 && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container-low)]/95 border border-[var(--md-sys-color-outline-variant)] shadow-xl">
              <button
                type="button"
                data-testid="mb-finish-polygon"
                onClick={finishPendingPolygon}
                className="jj-btn-sm inline-flex items-center gap-1.5 px-3.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90"
              >
                <Check className="w-3.5 h-3.5" />
                完成多边形（{pendingRefs.length} 个顶点）
              </button>
              <button
                type="button"
                onClick={cancelPending}
                className="jj-btn-sm jj-btn-icon p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                title="取消本次多边形"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <GraphSlidersDock
            onDelete={deleteObject}
            sliders={sliders}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onPreview={(id, value) => setPreviewSlider({ id, value })}
            onPreviewEnd={(id) => {
              setPreviewSlider((current) => (current?.id === id ? null : current));
            }}
            onCommit={(id, value) => {
              setPreviewSlider(null);
              const target = specRef.current.objects.find(
                (obj): obj is MathBoardSlider => obj.id === id && obj.kind === 'slider',
              );
              if (target) replaceObject({ ...target, value });
            }}
            onEdit={(id) => {
              setSelectedId(id);
              showSidebarTab('algebra');
            }}
          />
          {!is3D && companionOverlay}
        </div>

      </div>

      {threeDView && (
        <MathBoard3DBridgeContext.Provider value={setThreeDController}>
          <div
            ref={threeDShellRef}
            className={`relative flex-1 min-h-0 overflow-hidden ${is3D ? 'flex flex-col' : 'hidden'}`}
            id={workspaceId + '-3d'}
            role="tabpanel"
            aria-labelledby={workspaceId + '-tab-3d'}
            data-testid="mb-3d-workspace"
          >
            {threeDView}
            {is3D && companionOverlay}
          </div>
        </MathBoard3DBridgeContext.Provider>
      )}

      {/* Mobile/tablet 代数区 bottom sheet (unified with 3D via MathBoardBottomSheet) */}
      <MathBoardBottomSheet
        open={sheetOpen}
        dimension="2d"
        tab={sidebarTab}
        onTab={handleSidebarRailTab}
        objectCount={algebraObjectCount}
        sliderCount={sliders.length}
        onClose={() => setSheetOpen(false)}
      >
        {sidebarTab === 'algebra' ? (
          <Inspector
            spec={spec}
            selectedId={selectedId}
            warnings={warnings}
            issues={issues}
            onSelect={tool === 'pick' ? acceptParameter : setSelectedId}
            onReplace={replaceObject}
            onDelete={deleteObject}
            onAddEquation={handleAddEquation}
            onEditExpression={handleEditExpression}
            expressionEditRequest={expressionEditRequest}
            onEditExpressionDone={() => setExpressionEditRequest(null)}
            onBeginEditExpression={beginEditExpression}
            onOpenConstruct={() => showSidebarTab('tools')}
            onOpenContextMenu={handleAlgebraContextMenu}
            onClose={() => setSheetOpen(false)}
            algebraObjects={algebraObjects}
            onSelectEditableRow={tool === 'pick' ? acceptParameter : selectEditableRow}
            showProperties={showProperties}
          />
        ) : sidebarTab === 'tools' ? (
          <ToolsPanel
            tool={tool}
            canClear={!isEmpty}
            complex={dimension === 'complex'} activePick={tool === 'pick' ? pick.id : undefined} onComplexOperation={openConstruct} onPickTool={onPickToolFromSidebar}
            onOpenConstruct={onOpenConstructFromSidebar}
            onAddFunction={addFunction}
            onAddSlider={addSlider}
            onClear={clearBoard}
            onClose={() => setSheetOpen(false)}
          />
        ) : (
          <SlidersPanel
            onDelete={deleteObject}
            sliders={sliders}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onReplace={replaceObject}
            onAddSlider={addSlider}
            onEdit={(id) => {
              setSelectedId(id);
              showSidebarTab('algebra');
            }}
            onClose={() => setSheetOpen(false)}
          />
        )}
      </MathBoardBottomSheet>

      {contextMenu && !is3D && (
        <MathBoardContextMenu
          menu={contextMenu}
          spec={spec}
          colorOptions={MATHBOARD_COLOR_OPTIONS}
          snapEnabled={snapEnabled}
          onClose={closeContextMenu}
          onEditObject={(id) => {
            setSelectedId(id);
            showSidebarTab('algebra');
            maybeOpenSheet();
          }}
          onEditExpression={beginEditExpression}
          onSetObjectColor={(id, color) => {
            const target = specRef.current.objects.find((o) => o.id === id);
            if (target) replaceObject({ ...target, color });
          }}
          onToggleHidden={(id) => {
            const target = specRef.current.objects.find((o) => o.id === id);
            if (target) replaceObject({ ...target, hidden: !target.hidden });
          }}
          onDelete={deleteObject}
          onAddPointAt={addPointAtWorld}
          onAddFunction={addFunction}
          onAddSlider={addSlider}
          onToggleSnap={toggleSnap}
          snapKinds={snapKinds}
          onToggleSnapKind={toggleSnapKind}
          onResetView={() => canvasRef.current?.zoomReset()}
          onFitView={() => canvasRef.current?.zoomFit()}
          onClear={clearBoard}
        />
      )}
    </div>
  );
};

export default MathBoardView;
