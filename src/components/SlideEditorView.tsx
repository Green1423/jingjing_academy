import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignLeft,
  AlignRight,
  AlignStartVertical,
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  Grid3X3,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  MessageSquarePlus,
  Play,
  Plus,
  Redo2,
  StickyNote,
  Table2,
  Trash2,
  Type,
  Undo2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { SlideBlock, SlideBlockContent, SlideFrame } from '@/types/models';
import { InlineMath, MathMarkdown } from '@/components/MathMarkdown';
import { AskUserCard } from '@/components/AskUserCard';
import { PinTagBadgeView } from '@/components/PinTagNode';
import { StageMarqueeOverlay, type MarqueeRect } from '@/components/StageMarqueeOverlay';
import { StageActionControls } from '@/components/StageActionControls';
import { captureSlideRegionPng } from '@/utils/stageCapture';
import { exportArtifactWithDialog } from '@/api/kernel';

import {
  CALLOUT_TONES,
  SLIDE_THEMES,
  clamp,
  getRevealSteps,
  renderSlideBlockBody,
  slideBlockPaddingClass,
  snap10,
  type DragState,
  type SlideThemeId,
} from '@/components/slide/slidePresets';

/**
 * Full-featured 16:9 (1920x1080 logical) Study Slide Studio:
 * - Zero auto-layout: strictly respects exact coordinates designed by AI (`slide_create_deck`) or user.
 * - Full direct manipulation: drag-to-move, resize handles (SE/E/S), layer order, exact X/Y/W/H inputs.
 * - Complete editors for Text/LaTeX, Callout (4 tones + Markdown), Table (cells/rows/cols), Image (URL/upload).
 * - Auto-follows AI's `focusTargetCardId` across frames during page-by-page explanation.
 * - Fullscreen Presentation Playback mode with step reveal & keyboard controls.
 */
export const SlideEditorView: React.FC = () => {
  const {
    doc,
    stepMode,
    isRunning,
    handoverActive,
    focusTargetCardId,
    focusPose,
    focusBubble,
    isThinking,
    pendingQuestion,
    docUndoStack,
    docRedoStack,
    mutateDocument,
    undoDocument,
    redoDocument,
    setChatDrawerOpen,
    deletePinTag,
    selectedSlideBlockId,
    setSelectedSlideBlockId,
    speakText,
    showToast,
  } = useAcademyStore();

  const [frameIdx, setFrameIdx] = useState(0);
  const [selectedBlockId, setSelectedBlockIdState] = useState<string | null>(null);
  const setSelectedBlockId = useCallback(
    (id: string | null) => {
      setSelectedBlockIdState(id);
      setSelectedSlideBlockId(id);
    },
    [setSelectedSlideBlockId],
  );
  useEffect(() => {
    if (selectedSlideBlockId !== selectedBlockId) {
      setSelectedBlockIdState(selectedSlideBlockId);
    }
  }, [selectedSlideBlockId]);
  const [previewStep, setPreviewStep] = useState<number | null>(null);
  const [expandedPinId, setExpandedPinId] = useState<string | null>(null);
  const [slideTheme, setSlideTheme] = useState<SlideThemeId>('paper');
  const [showGridGuides, setShowGridGuides] = useState(false);
  const [overviewMode, setOverviewMode] = useState(false);
  const [showPresentNotes, setShowPresentNotes] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [presentRevealIdx, setPresentRevealIdx] = useState(0);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const manualExitPresentRef = useRef(false);
  const isExplainingActive =
    stepMode || isRunning || handoverActive || Boolean(pendingQuestion) || Boolean(focusBubble);

  const stageHostRef = useRef<HTMLDivElement>(null);
  const stageBoxRef = useRef<HTMLDivElement>(null);
  const presentHostRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [scale, setScale] = useState(0.45);
  const [presentScale, setPresentScale] = useState(0.6);
  const [hostSize, setHostSize] = useState({ w: 800, h: 520 });

  const frames = doc.slideDeck.frames;
  const safeFrameIdx = Math.min(frameIdx, Math.max(0, frames.length - 1));
  const activeFrame = frames[safeFrameIdx];
  const selectedBlock = activeFrame?.blocks.find((b) => b.id === selectedBlockId) ?? null;
  const theme = SLIDE_THEMES[slideTheme];

  useEffect(() => {
    if (safeFrameIdx !== frameIdx) {
      setFrameIdx(safeFrameIdx);
    }
  }, [safeFrameIdx, frameIdx]);

  // Auto-follow AI's `focusTargetCardId` ONLY when focusTargetCardId actually changes (never override manual slide clicks!)
  const lastFollowedFocusRef = useRef<string | null>(null);
  useEffect(() => {
    if (!focusTargetCardId) {
      lastFollowedFocusRef.current = null;
      return;
    }
    if (lastFollowedFocusRef.current === focusTargetCardId) return;
    if (!stepMode && !isRunning) return;
    const matchIdx = frames.findIndex(
      (f) => f.id === focusTargetCardId || f.blocks.some((b) => b.id === focusTargetCardId),
    );
    if (matchIdx >= 0) {
      lastFollowedFocusRef.current = focusTargetCardId;
      setFrameIdx(matchIdx);
    }
  }, [focusTargetCardId, frames, stepMode, isRunning]);

  // Automatically enter Presentation Playback whenever Slide explanation mode is active!
  useEffect(() => {
    if (stepMode) {
      if (!manualExitPresentRef.current) {
        setPresenting(true);
      }
    } else {
      manualExitPresentRef.current = false;
    }
  }, [stepMode, focusTargetCardId, focusBubble]);

  // Keep revealed steps synced with the focused block during presentation explanation
  useEffect(() => {
    if (!presenting || !stepMode || !activeFrame) return;
    const steps = getRevealSteps(activeFrame);
    if (steps.length === 0) {
      setPresentRevealIdx(0);
      return;
    }
    const fblk = activeFrame.blocks.find((b) => b.id === focusTargetCardId);
    if (fblk && fblk.revealOrder > 0) {
      const idx = steps.indexOf(fblk.revealOrder);
      if (idx >= 0) {
        setPresentRevealIdx(idx + 1);
        return;
      }
    }
    setPresentRevealIdx(steps.length);
  }, [presenting, stepMode, activeFrame, focusTargetCardId]);

  // Proportional ResizeObserver for editor canvas
  useEffect(() => {
    const el = stageHostRef.current;
    if (!el) return;
    const updateScale = () => {
      const pad = 36;
      const availW = Math.max(240, el.clientWidth - pad);
      const availH = Math.max(160, el.clientHeight - pad);
      const next = Math.min(availW / 1920, availH / 1080, 0.9);
      setScale(next);
      setHostSize({ w: el.clientWidth, h: el.clientHeight });
    };
    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Proportional ResizeObserver for fullscreen presentation overlay
  useEffect(() => {
    if (!presenting) return;
    const updatePresent = () => {
      const w = window.innerWidth - 48;
      // Reserve breathing room at bottom when teaching narration + StepControlBar are shown
      const bottomReserve = stepMode ? 225 : 104;
      const h = Math.max(240, window.innerHeight - bottomReserve);
      setPresentScale(Math.max(0.2, Math.min(w / 1920, h / 1080)));
    };
    updatePresent();
    window.addEventListener('resize', updatePresent);
    return () => window.removeEventListener('resize', updatePresent);
  }, [presenting, stepMode]);

  const activeRevealSteps = useMemo(() => getRevealSteps(activeFrame), [activeFrame]);

  // Keyboard shortcuts: presentation controls + editor navigation/deletion
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isTyping =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean((e.target as HTMLElement | null)?.isContentEditable);

      if (presenting) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setPresenting(false);
          return;
        }
        if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter' || e.key === 'PageDown') {
          e.preventDefault();
          if (presentRevealIdx < activeRevealSteps.length) {
            setPresentRevealIdx((i) => i + 1);
          } else if (safeFrameIdx < frames.length - 1) {
            setFrameIdx(safeFrameIdx + 1);
            setPresentRevealIdx(0);
          }
          return;
        }
        if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
          e.preventDefault();
          if (presentRevealIdx > 0) {
            setPresentRevealIdx((i) => i - 1);
          } else if (safeFrameIdx > 0) {
            const prevFrame = frames[safeFrameIdx - 1];
            setFrameIdx(safeFrameIdx - 1);
            setPresentRevealIdx(getRevealSteps(prevFrame).length);
          }
          return;
        }
        return;
      }

      if (isTyping) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undoDocument();
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        e.preventDefault();
        redoDocument();
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedBlockId) {
        e.preventDefault();
        updateActiveFrameBlocks((bs) => bs.filter((b) => b.id !== selectedBlockId));
        setSelectedBlockId(null);
      } else if (e.key === 'ArrowLeft' && safeFrameIdx > 0) {
        setFrameIdx(safeFrameIdx - 1);
        setSelectedBlockId(null);
      } else if (e.key === 'ArrowRight' && safeFrameIdx < frames.length - 1) {
        setFrameIdx(safeFrameIdx + 1);
        setSelectedBlockId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [presenting, presentRevealIdx, activeRevealSteps.length, safeFrameIdx, frames, selectedBlockId]);

  const updateActiveFrameBlocks = useCallback(
    (fn: (blocks: SlideBlock[]) => SlideBlock[]) => {
      mutateDocument((d) => ({
        ...d,
        slideDeck: {
          ...d.slideDeck,
          frames: d.slideDeck.frames.map((f, i) =>
            i === safeFrameIdx ? { ...f, blocks: fn(f.blocks) } : f,
          ),
        },
      }));
    },
    [mutateDocument, safeFrameIdx],
  );

  // Pointer drag & resize handling
  useEffect(() => {
    if (!dragState) return;
    const onMove = (e: PointerEvent) => {
      const dx = (e.clientX - dragState.startClientX) / Math.max(scale, 0.05);
      const dy = (e.clientY - dragState.startClientY) / Math.max(scale, 0.05);

      updateActiveFrameBlocks((bs) =>
        bs.map((b) => {
          if (b.id !== dragState.blockId) return b;
          if (dragState.mode === 'move') {
            return {
              ...b,
              x: clamp(snap10(dragState.origX + dx), 0, Math.max(0, 1920 - b.width)),
              y: clamp(snap10(dragState.origY + dy), 0, Math.max(0, 1080 - b.height)),
            };
          }
          if (dragState.mode === 'resize-e') {
            return {
              ...b,
              width: clamp(snap10(dragState.origW + dx), 180, 1920 - b.x),
            };
          }
          if (dragState.mode === 'resize-s') {
            return {
              ...b,
              height: clamp(snap10(dragState.origH + dy), 80, 1080 - b.y),
            };
          }
          return {
            ...b,
            width: clamp(snap10(dragState.origW + dx), 180, 1920 - b.x),
            height: clamp(snap10(dragState.origH + dy), 80, 1080 - b.y),
          };
        }),
      );
    };
    const onUp = () => setDragState(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragState, scale, updateActiveFrameBlocks]);

  const focusedBlock =
    activeFrame?.blocks.find((b) => b.id === focusTargetCardId) ??
    (activeFrame && activeFrame.blocks.length > 0 ? activeFrame.blocks[0] : null);

  const resolveSlideCapture = useCallback(
    (rect: MarqueeRect, hostRect: DOMRect) => {
      const boxRect = stageBoxRef.current?.getBoundingClientRect();
      const ox = boxRect ? boxRect.left - hostRect.left : 0;
      const oy = boxRect ? boxRect.top - hostRect.top : 0;

      let left = Math.min(rect.x1, rect.x2);
      let top = Math.min(rect.y1, rect.y2);
      let right = Math.max(rect.x1, rect.x2);
      let bottom = Math.max(rect.y1, rect.y2);
      if (right - left < 16 && bottom - top < 16) {
        left = Math.max(0, left - 90);
        top = Math.max(0, top - 60);
        right = Math.min(hostRect.width, right + 90);
        bottom = Math.min(hostRect.height, bottom + 60);
      }

      const sx1 = Math.max(0, (left - ox) / Math.max(scale, 0.05));
      const sy1 = Math.max(0, (top - oy) / Math.max(scale, 0.05));
      const sx2 = Math.min(1920, (right - ox) / Math.max(scale, 0.05));
      const sy2 = Math.min(1080, (bottom - oy) / Math.max(scale, 0.05));

      const snapshotDataUrl = captureSlideRegionPng(
        {
          x: Math.min(sx1, sx2),
          y: Math.min(sy1, sy2),
          w: Math.max(240, Math.abs(sx2 - sx1)),
          h: Math.max(160, Math.abs(sy2 - sy1)),
        },
        activeFrame,
      );

      const popoverW = Math.min(340, Math.max(260, hostRect.width - 24));
      return {
        screenX: Math.max(12, Math.min(hostRect.width - popoverW - 12, right + 12)),
        screenY: Math.max(12, Math.min(hostRect.height - 270 - 12, top)),
        flowPinX: Math.round(Math.max(40, Math.min(1820, sx2 - 16))),
        flowPinY: Math.round(Math.max(30, Math.min(1000, sy1 + 12))),
        snapshotDataUrl,
      };
    },
    [activeFrame, scale],
  );

  const addBlock = (kind: SlideBlockContent['kind']) => {
    const id = `blk-${Date.now().toString(36)}`;
    let content: SlideBlockContent;
    if (kind === 'table') {
      content = {
        kind: 'table',
        headers: ['概念', '核心特点', '适用场景'],
        rows: [
          ['方法 A', '直观易懂', '基础入门'],
          ['方法 B', '泛化更强', '工程实战'],
        ],
      };
    } else if (kind === 'callout') {
      content = {
        kind: 'callout',
        title: '关键结论',
        body: '- 支持 **Markdown** 与行内公式 $E = mc^2$\n- 可在右侧切换 4 种主题色',
        tone: 'amber',
      };
    } else if (kind === 'image') {
      content = {
        kind: 'image',
        src: '/sprites/explaining.png',
        caption: '示意图说明',
      };
    } else {
      content = {
        kind: 'text',
        markdown: '### 新文本/公式块\n\n支持 Markdown 与块级公式：\n\n$$f(x) = \\int_a^b g(t)\\,dt$$',
      };
    }

    const offset = ((activeFrame?.blocks.length ?? 0) % 4) * 50;
    const newBlock: SlideBlock = {
      id,
      x: 90 + offset,
      y: 200 + offset,
      width: 820,
      height: 360,
      revealOrder: 0,
      content,
    };
    updateActiveFrameBlocks((bs) => [...bs, newBlock]);
    setSelectedBlockId(id);
  };

  const duplicateSelectedBlock = () => {
    if (!selectedBlock) return;
    const id = `blk-${Date.now().toString(36)}`;
    const copy: SlideBlock = {
      ...JSON.parse(JSON.stringify(selectedBlock)),
      id,
      x: clamp(selectedBlock.x + 40, 0, Math.max(0, 1920 - selectedBlock.width)),
      y: clamp(selectedBlock.y + 40, 0, Math.max(0, 1080 - selectedBlock.height)),
    };
    updateActiveFrameBlocks((bs) => [...bs, copy]);
    setSelectedBlockId(id);
  };

  const bringBlockToFront = () => {
    if (!selectedBlockId) return;
    updateActiveFrameBlocks((bs) => {
      const target = bs.find((b) => b.id === selectedBlockId);
      if (!target) return bs;
      return [...bs.filter((b) => b.id !== selectedBlockId), target];
    });
  };

  const addFrame = () => {
    const idx = frames.length + 1;
    const newFrame: SlideFrame = {
      id: `frame-${Date.now().toString(36)}`,
      title: `第 ${idx} 页`,
      blocks: [
        {
          id: `blk-t-${Date.now().toString(36)}`,
          x: 72,
          y: 48,
          width: 1776,
          height: 110,
          revealOrder: 0,
          content: { kind: 'text', markdown: `# 第 ${idx} 页` },
        },
      ],
    };
    mutateDocument((d) => ({
      ...d,
      slideDeck: {
        ...d.slideDeck,
        frames: [...d.slideDeck.frames, newFrame],
      },
    }));
    setFrameIdx(frames.length);
    setSelectedBlockId(null);
  };

  const duplicateFrame = (idx: number) => {
    const src = frames[idx];
    if (!src) return;
    const stamp = Date.now().toString(36);
    const cloned: SlideFrame = {
      id: `frame-${stamp}`,
      title: `${src.title} (副本)`,
      blocks: src.blocks.map((b, bi) => ({
        ...JSON.parse(JSON.stringify(b)),
        id: `${b.id}-c${bi}-${stamp.slice(-3)}`,
      })),
    };
    mutateDocument((d) => {
      const next = [...d.slideDeck.frames];
      next.splice(idx + 1, 0, cloned);
      return { ...d, slideDeck: { ...d.slideDeck, frames: next } };
    });
    setFrameIdx(idx + 1);
    setSelectedBlockId(null);
  };

  const moveFrame = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= frames.length) return;
    mutateDocument((d) => {
      const next = [...d.slideDeck.frames];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return { ...d, slideDeck: { ...d.slideDeck, frames: next } };
    });
    setFrameIdx(target);
  };

  const deleteFrame = (idx: number) => {
    if (frames.length <= 1) {
      showToast('至少需要保留 1 页幻灯片');
      return;
    }
    mutateDocument((d) => ({
      ...d,
      slideDeck: {
        ...d.slideDeck,
        frames: d.slideDeck.frames.filter((_, i) => i !== idx),
      },
    }));
    setFrameIdx(Math.max(0, idx - 1));
    setSelectedBlockId(null);
  };

  const handleImageUpload = (file: File | null) => {
    if (!file || !selectedBlock || selectedBlock.content.kind !== 'image') return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      updateActiveFrameBlocks((bs) =>
        bs.map((b) =>
          b.id === selectedBlock.id && b.content.kind === 'image'
            ? { ...b, content: { ...b.content, src: dataUrl } }
            : b,
        ),
      );
      showToast(`已嵌入图片：${file.name}`);
    };
    reader.readAsDataURL(file);
  };

  const handleExport = async (fmt: 'pptx' | 'pdf') => {
    try {
      const res = await exportArtifactWithDialog(
        fmt,
        doc.slideDeck.title.replace(/[^\w\u4e00-\u9fa5-]+/g, '_'),
      );
      if (res) showToast(`Slide 已导出：${res}`);
    } catch (e) {
      showToast(`导出失败：${String(e)}`);
    }
  };

  const maxRevealInFrame = Math.max(0, ...activeRevealSteps);
  const currentPresentCutoff =
    presentRevealIdx === 0 ? 0 : activeRevealSteps[presentRevealIdx - 1] ?? 999;

  return (
    <div className="w-full h-full flex flex-col overflow-hidden bg-[var(--md-sys-color-surface)]">
      {/* Top Toolbar */}
      <div className="no-print px-3.5 py-2 border-b border-[var(--md-sys-color-outline-variant)] flex items-center justify-between gap-2 overflow-x-auto bg-[var(--md-sys-color-surface-container-low)]">
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => addBlock('text')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs whitespace-nowrap bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
          >
            <Type className="w-3.5 h-3.5" />
            <span>+ 文字/公式</span>
          </button>
          <button
            type="button"
            onClick={() => addBlock('table')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs whitespace-nowrap bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
          >
            <Table2 className="w-3.5 h-3.5" />
            <span>+ 表格</span>
          </button>
          <button
            type="button"
            onClick={() => addBlock('image')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs whitespace-nowrap bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>+ 图片</span>
          </button>
          <button
            type="button"
            onClick={() => addBlock('callout')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs whitespace-nowrap bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>+ 标注块</span>
          </button>

          <div className="w-px h-4 bg-[var(--md-sys-color-outline-variant)] mx-0.5" />

          <button
            type="button"
            disabled={docUndoStack.length === 0}
            onClick={undoDocument}
            className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-30"
            title="撤销 (Ctrl+Z)"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={docRedoStack.length === 0}
            onClick={redoDocument}
            className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-30"
            title="重做 (Ctrl+Y)"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowGridGuides((v) => !v)}
            className={`p-1.5 rounded-full transition-colors ${
              showGridGuides
                ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                : 'hover:bg-[var(--md-sys-color-surface-container-high)]'
            }`}
            title="显示/隐藏 1920×1080 安全边距与对齐参考线（仅辅助视觉，不做自动排版）"
          >
            <Grid3X3 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setOverviewMode((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs transition-colors whitespace-nowrap ${
              overviewMode
                ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium'
                : 'hover:bg-[var(--md-sys-color-surface-container-high)]'
            }`}
            title="切换幻灯片总览网格视图"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">总览</span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Theme Switcher */}
          <div className="hidden lg:flex items-center gap-0.5 p-0.5 rounded-full bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]">
            {(['paper', 'academic', 'dark'] as SlideThemeId[]).map((tid) => (
              <button
                key={tid}
                type="button"
                onClick={() => setSlideTheme(tid)}
                className={`px-2.5 py-1 rounded-full text-[11px] transition-colors ${
                  slideTheme === tid
                    ? 'bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] font-medium'
                    : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                }`}
              >
                {SLIDE_THEMES[tid].label}
              </button>
            ))}
          </div>

          {maxRevealInFrame > 0 && (
            <button
              type="button"
              onClick={() =>
                setPreviewStep((p) => (p === null ? 1 : p >= maxRevealInFrame ? null : p + 1))
              }
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap ${
                previewStep !== null
                  ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)]'
                  : 'bg-[var(--md-sys-color-surface-container-high)]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>{previewStep === null ? '揭晓预演' : `Step ${previewStep}/${maxRevealInFrame}`}</span>
            </button>
          )}

          <StageActionControls stage="slide" />

          <button
            type="button"
            onClick={() => {
              setPresentRevealIdx(activeRevealSteps.length > 0 ? 0 : 0);
              setPresenting(true);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] hover:opacity-90"
            title="全屏演示播放（支持方向键与空格）"
          >
            <Play className="w-3.5 h-3.5" />
            <span>播放演示</span>
          </button>

          <button
            type="button"
            onClick={() => void handleExport('pptx')}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>导出 .pptx</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExport('pdf')}
            className="px-2.5 py-1.5 rounded-full text-xs whitespace-nowrap bg-[var(--md-sys-color-surface-container-high)]"
          >
            .pdf
          </button>
        </div>
      </div>

      {/* 3-Pane Slide Studio or Slide Grid Overview */}
      {overviewMode ? (
        <div className="flex-1 overflow-y-auto p-5 md:p-8 bg-[var(--md-sys-color-surface)]">
          <div className="max-w-6xl mx-auto space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">
                全部幻灯片总览（{doc.slideDeck.title} · 共 {frames.length} 页）
              </h2>
              <button
                type="button"
                onClick={() => setOverviewMode(false)}
                className="px-3 py-1 rounded-full text-xs bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
              >
                返回编辑视图
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {frames.map((f, idx) => (
                <div
                  key={f.id}
                  data-ctx-slide-frame-idx={idx}
                  onClick={() => {
                    setFrameIdx(idx);
                    setSelectedBlockId(null);
                    setOverviewMode(false);
                  }}
                  className={`p-3 rounded-2xl border cursor-pointer transition-all space-y-2 ${
                    idx === safeFrameIdx
                      ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/30'
                      : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container)]'
                  }`}
                >
                  <div
                    style={{ backgroundColor: theme.bg, color: theme.text }}
                    className="relative aspect-video rounded-xl overflow-hidden border border-black/15"
                  >
                    {f.blocks.map((b) => (
                      <div
                        key={b.id}
                        style={{
                          left: `${(b.x / 1920) * 100}%`,
                          top: `${(b.y / 1080) * 100}%`,
                          width: `${(b.width / 1920) * 100}%`,
                          height: `${(b.height / 1080) * 100}%`,
                        }}
                        className={`absolute rounded px-1 py-0.5 text-[7px] overflow-hidden border ${
                          b.content.kind === 'callout'
                            ? 'bg-amber-400/35 border-amber-500/40'
                            : b.content.kind === 'table'
                              ? 'bg-blue-400/25 border-blue-500/35'
                              : b.content.kind === 'image'
                                ? 'bg-emerald-400/25 border-emerald-500/35'
                                : slideTheme === 'dark'
                                  ? 'bg-white/10 border-white/15'
                                  : 'bg-black/5 border-black/10'
                        }`}
                      >
                        {b.content.kind === 'text'
                          ? b.content.markdown.replace(/[#*$]/g, '').slice(0, 36)
                          : b.content.kind === 'callout'
                            ? b.content.title
                            : b.content.kind}
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium truncate">
                      {idx + 1}. {f.title}
                    </span>
                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] shrink-0">
                      {f.blocks.length} 块
                    </span>
                  </div>
                </div>
              ))}
              <button
                type="button"
                onClick={addFrame}
                className="aspect-video rounded-2xl border-2 border-dashed border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)] flex flex-col items-center justify-center gap-1.5 text-xs text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]"
              >
                <Plus className="w-5 h-5" />
                <span>新增幻灯片</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
      <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
        {/* Left Frame Strip with Proportional Mini-Previews */}
        <div className="no-print flex md:flex-col w-full md:w-44 shrink-0 p-2 md:p-2.5 gap-2 overflow-x-auto md:overflow-x-hidden md:overflow-y-auto bg-[var(--md-sys-color-surface-container-low)] border-b md:border-b-0 md:border-r border-[var(--md-sys-color-outline-variant)]">
          {frames.map((f, idx) => {
            const active = idx === safeFrameIdx;
            return (
              <div
                key={f.id}
                data-ctx-slide-frame-idx={idx}
                onClick={() => {
                  setFrameIdx(idx);
                  setSelectedBlockId(null);
                  setPreviewStep(null);
                }}
                onContextMenu={() => {
                  setFrameIdx(idx);
                  setSelectedBlockId(null);
                  setPreviewStep(null);
                }}
                className={`group w-32 md:w-full shrink-0 text-left p-1.5 rounded-xl border cursor-pointer transition-all ${
                  active
                    ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/35'
                    : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)]'
                }`}
              >
                {/* Mini proportional 16:9 thumbnail showing real block positions */}
                <div
                  style={{ backgroundColor: theme.bg, color: theme.text }}
                  className="relative aspect-video rounded-lg overflow-hidden mb-1.5 border border-black/15"
                >
                  {f.blocks.map((b) => (
                    <div
                      key={b.id}
                      style={{
                        left: `${(b.x / 1920) * 100}%`,
                        top: `${(b.y / 1080) * 100}%`,
                        width: `${(b.width / 1920) * 100}%`,
                        height: `${(b.height / 1080) * 100}%`,
                      }}
                      className={`absolute rounded-[2px] ${
                        b.content.kind === 'callout'
                          ? 'bg-amber-400/55'
                          : b.content.kind === 'table'
                            ? 'bg-blue-400/45'
                            : b.content.kind === 'image'
                              ? 'bg-emerald-400/45'
                              : slideTheme === 'dark'
                                ? 'bg-white/25'
                                : 'bg-slate-600/20'
                      }`}
                    />
                  ))}
                  <span className="absolute bottom-0.5 right-1 text-[8px] font-mono opacity-75">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-1">
                  <div className="text-[11px] font-medium truncate flex-1">
                    {idx + 1}. {f.title}
                  </div>
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="hidden md:flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveFrame(idx, -1)}
                      className="p-0.5 rounded hover:bg-white/10 disabled:opacity-30"
                      title="上移"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === frames.length - 1}
                      onClick={() => moveFrame(idx, 1)}
                      className="p-0.5 rounded hover:bg-white/10 disabled:opacity-30"
                      title="下移"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => duplicateFrame(idx)}
                      className="p-0.5 rounded hover:bg-white/10"
                      title="复制页"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    {frames.length > 1 && (
                      <button
                        type="button"
                        onClick={() => deleteFrame(idx)}
                        className="p-0.5 rounded text-red-400 hover:bg-red-500/20"
                        title="删除页"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          <button
            type="button"
            onClick={addFrame}
            className="w-24 md:w-full shrink-0 py-2.5 rounded-xl border border-dashed border-[var(--md-sys-color-outline-variant)] text-xs text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] hover:border-[var(--md-sys-color-primary)]/60 flex flex-col md:flex-row items-center justify-center gap-1 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新增幻灯片</span>
          </button>
        </div>

        {/* Center Proportionally Scaled 1920x1080 Stage */}
        <div
          ref={stageHostRef}
          onClick={() => {
            setExpandedPinId(null);
            setSelectedBlockId(null);
          }}
          className="relative flex-1 min-w-0 flex items-center justify-center overflow-hidden paper-dark pattern-dot"
        >
          {activeFrame && (
            <div
              ref={stageBoxRef}
              style={{
                width: Math.round(1920 * scale),
                height: Math.round(1080 * scale),
              }}
              className="relative shrink-0 rounded-2xl shadow-2xl overflow-hidden border border-black/20 select-none"
            >
              <div
                style={{
                  width: 1920,
                  height: 1080,
                  transform: `scale(${scale})`,
                  transformOrigin: 'top left',
                  backgroundColor: theme.bg,
                  color: theme.text,
                }}
                className={`${slideTheme === 'dark' ? 'slide-dark-scope' : 'slide-paper-scope'} relative`}
              >
                {theme.accentBar && (
                  <div
                    style={{ background: theme.accentBar }}
                    className="absolute top-0 left-0 right-0 h-2.5"
                  />
                )}

                {/* Optional Visual Alignment & Safe-Area Reference Guides (never auto-layouts!) */}
                {showGridGuides && (
                  <div className="no-print pointer-events-none absolute inset-0 z-0">
                    <div
                      style={{ left: 72, top: 48, right: 72, bottom: 60 }}
                      className="absolute border-2 border-dashed border-[#365899]/35 rounded-xl"
                    />
                    <div
                      style={{ left: 960, top: 48, bottom: 60 }}
                      className="absolute w-px border-l-2 border-dashed border-[#365899]/30"
                    />
                    <div
                      style={{ left: 72, right: 72, top: 540 }}
                      className="absolute h-px border-t-2 border-dashed border-[#365899]/30"
                    />
                  </div>
                )}

                {activeFrame.blocks.map((blk) => {
                  const isSelected = blk.id === selectedBlockId;
                  const isFocused = focusedBlock?.id === blk.id;
                  const isMasked =
                    previewStep !== null && blk.revealOrder > 0 && blk.revealOrder > previewStep;
                  const isDraggingThis = dragState?.blockId === blk.id;

                  return (
                    <div
                      key={blk.id}
                      data-ctx-slide-block-id={blk.id}
                      onContextMenu={() => {
                        setSelectedBlockId(blk.id);
                      }}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        setSelectedBlockId(blk.id);
                        setDragState({
                          mode: 'move',
                          blockId: blk.id,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          origX: blk.x,
                          origY: blk.y,
                          origW: blk.width,
                          origH: blk.height,
                        });
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedBlockId(blk.id);
                      }}
                      style={{
                        left: blk.x,
                        top: blk.y,
                        width: blk.width,
                        height: blk.height,
                        backgroundColor:
                          blk.content.kind === 'callout' || blk.content.kind === 'image'
                            ? 'transparent'
                            : theme.cardBg,
                        borderColor:
                          blk.content.kind === 'callout' || blk.content.kind === 'image'
                            ? 'transparent'
                            : theme.cardBorder,
                      }}
                      className={`absolute rounded-3xl border transition-shadow ${slideBlockPaddingClass(blk)} ${isDraggingThis ? 'cursor-grabbing z-30' : 'cursor-grab'} ${
                        isSelected
                          ? 'ring-4 ring-[#365899] shadow-xl z-20'
                          : isFocused
                            ? 'ring-4 ring-[#8ab4f8]/90 z-10'
                            : 'hover:ring-2 hover:ring-[#365899]/40'
                      } ${isMasked ? 'opacity-20 border-4 border-dashed border-[#D99B26]' : ''}`}
                    >
                      {blk.revealOrder > 0 && (
                        <span className="no-print absolute -top-4 right-5 px-4 py-1 rounded-full text-[18px] font-semibold bg-[#365899] text-white shadow z-10">
                          Step {blk.revealOrder}
                        </span>
                      )}

                      {renderSlideBlockBody(blk, theme)}

                      {/* Direct Manipulation Resize Handles when selected */}
                      {isSelected && (
                        <>
                          {/* Right Edge Resize */}
                          <div
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              setDragState({
                                mode: 'resize-e',
                                blockId: blk.id,
                                startClientX: e.clientX,
                                startClientY: e.clientY,
                                origX: blk.x,
                                origY: blk.y,
                                origW: blk.width,
                                origH: blk.height,
                              });
                            }}
                            className="no-print absolute top-1/2 -right-3 -translate-y-1/2 w-5 h-16 rounded-full bg-[#365899] border-2 border-white shadow cursor-ew-resize z-30"
                            title="拖拽调节宽度"
                          />
                          {/* Bottom Edge Resize */}
                          <div
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              setDragState({
                                mode: 'resize-s',
                                blockId: blk.id,
                                startClientX: e.clientX,
                                startClientY: e.clientY,
                                origX: blk.x,
                                origY: blk.y,
                                origW: blk.width,
                                origH: blk.height,
                              });
                            }}
                            className="no-print absolute left-1/2 -bottom-3 -translate-x-1/2 w-16 h-5 rounded-full bg-[#365899] border-2 border-white shadow cursor-ns-resize z-30"
                            title="拖拽调节高度"
                          />
                          {/* Bottom-Right Corner Resize */}
                          <div
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              setDragState({
                                mode: 'resize-se',
                                blockId: blk.id,
                                startClientX: e.clientX,
                                startClientY: e.clientY,
                                origX: blk.x,
                                origY: blk.y,
                                origW: blk.width,
                                origH: blk.height,
                              });
                            }}
                            className="no-print absolute -right-3.5 -bottom-3.5 w-8 h-8 rounded-full bg-[#365899] border-[3px] border-white shadow-lg cursor-nwse-resize z-30"
                            title="拖拽自由缩放"
                          />
                        </>
                      )}
                    </div>
                  );
                })}

                {/* Clean Slide Footer */}
                <div
                  style={{ color: theme.muted }}
                  className="pointer-events-none absolute bottom-5 left-12 right-12 flex items-center justify-between text-[19px] opacity-75"
                >
                  <span className="truncate max-w-[70%]">{doc.slideDeck.title}</span>
                  <span className="font-mono">
                    {String(safeFrameIdx + 1).padStart(2, '0')} /{' '}
                    {String(frames.length).padStart(2, '0')}
                  </span>
                </div>

                {/* Whale-chan Sprite ONLY anchored inside the 1920x1080 PPT coordinate frame during active explanation! */}
                {!presenting &&
                  isExplainingActive &&
                  (() => {
                    const poseName = isThinking ? 'thinking' : focusPose;
                    const bx = focusedBlock
                      ? clamp(
                          focusedBlock.x + focusedBlock.width - 135,
                          36,
                          1920 - 210,
                        )
                      : 1920 - 240;
                    const by = focusedBlock
                      ? clamp(
                          focusedBlock.y + focusedBlock.height - 155,
                          44,
                          1080 - 215,
                        )
                      : 1080 - 235;
                    return (
                      <div
                        style={{ left: bx, top: by }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setChatDrawerOpen(true);
                        }}
                        title="小鲸鱼正在指点当前 PPT 要点（位置锚定在 PPT 坐标系内）；点击可打开对话抽屉"
                        className="no-print absolute z-40 pointer-events-auto cursor-pointer transition-all duration-500 ease-out flex flex-col items-center"
                      >
                        <div className="relative">
                          {focusedBlock && (
                            <span className="absolute -left-5 top-8 w-5 h-5 rounded-full bg-[#365899] ring-4 ring-[#8ab4f8]/60 animate-ping opacity-60 pointer-events-none" />
                          )}
                          <img
                            src={`/sprites/${poseName}.png`}
                            alt="小鲸鱼指点 PPT"
                            className="w-[175px] h-[175px] object-contain drop-shadow-[0_14px_24px_rgba(0,0,0,0.45)] animate-companion-float select-none"
                            draggable={false}
                          />
                        </div>
                      </div>
                    );
                  })()}
              </div>

              {/* PinTags anchored onto the Slide Stage */}
              {(doc.pinTags ?? []).map((pin) => (
                <div
                  key={pin.id}
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    left: Math.max(8, Math.min(Math.round(1920 * scale) - 180, pin.x * scale)),
                    top: Math.max(8, Math.min(Math.round(1080 * scale) - 44, pin.y * scale)),
                  }}
                  className="no-print absolute z-40"
                >
                  <PinTagBadgeView
                    pin={pin}
                    expanded={expandedPinId === pin.id}
                    onToggleExpand={(id) => setExpandedPinId((cur) => (cur === id ? null : id))}
                    onSpeak={(t) => void speakText(t)}
                    onDelete={(id) => {
                      if (expandedPinId === id) setExpandedPinId(null);
                      deletePinTag(id);
                    }}
                  />
                </div>
              ))}
            </div>
          )}

          {/* Fixed Lecturer Narration Bar anchored cleanly at one dedicated spot below the PPT (never jumps or covers slides!) */}
          {!presenting && (pendingQuestion || focusBubble || isThinking) && (
            <div
              onClick={(e) => e.stopPropagation()}
              className={`no-print absolute ${
                frames.length > 1 ? 'bottom-14' : 'bottom-4'
              } left-1/2 -translate-x-1/2 z-30 w-[min(740px,92%)] transition-all duration-300`}
            >
              {pendingQuestion ? (
                <AskUserCard variant="inline" />
              ) : (
                <div className="px-4 py-3 rounded-2xl bg-[var(--md-sys-color-surface-container-high)]/95 backdrop-blur-md border border-[var(--md-sys-color-outline-variant)] shadow-2xl flex items-start gap-3">
                  <div className="flex flex-col items-center shrink-0 pt-0.5">
                    <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                      {isThinking ? 'Thinking...' : '小鲸鱼讲稿'}
                    </span>
                    {focusedBlock && (
                      <span className="mt-1 text-[10px] font-mono text-[var(--md-sys-color-on-surface-variant)] max-w-[84px] truncate">
                        {focusedBlock.id}
                      </span>
                    )}
                  </div>
                  <div className="flex-1 min-w-0 max-h-[116px] overflow-y-auto text-[13px] leading-relaxed text-[var(--md-sys-color-on-surface)]">
                    {focusBubble ? (
                      <InlineMath text={focusBubble} className="whitespace-pre-wrap" />
                    ) : (
                      <span className="text-[var(--md-sys-color-primary)]">
                        正在组织本页 PPT 的深度讲解...
                      </span>
                    )}
                  </div>
                  {focusBubble && (
                    <button
                      type="button"
                      onClick={() => void speakText(focusBubble)}
                      className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container-highest)] shrink-0"
                      title="朗读讲稿"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Quick Bottom Slide Switcher Pill */}
          {frames.length > 1 && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="no-print absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--md-sys-color-surface-container-high)]/90 backdrop-blur border border-[var(--md-sys-color-outline-variant)] text-xs shadow-lg"
            >
              <button
                type="button"
                disabled={safeFrameIdx === 0}
                onClick={() => {
                  setFrameIdx(safeFrameIdx - 1);
                  setSelectedBlockId(null);
                }}
                className="p-1 rounded-full hover:bg-white/10 disabled:opacity-30"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono px-1.5 text-[11.5px]">
                {safeFrameIdx + 1} / {frames.length}
              </span>
              <button
                type="button"
                disabled={safeFrameIdx >= frames.length - 1}
                onClick={() => {
                  setFrameIdx(safeFrameIdx + 1);
                  setSelectedBlockId(null);
                }}
                className="p-1 rounded-full hover:bg-white/10 disabled:opacity-30"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <StageMarqueeOverlay
            containerRef={stageHostRef}
            stageLabel="Slide"
            onResolveCapture={resolveSlideCapture}
            onPinCreated={(id) => setExpandedPinId(id)}
          />
        </div>

        {/* Right / Bottom Inspector */}
        <div
          className={`no-print ${
            selectedBlock ? 'flex' : 'hidden xl:flex'
          } w-full xl:w-76 max-h-[45%] xl:max-h-none shrink-0 flex-col p-3.5 md:p-4 gap-3.5 bg-[var(--md-sys-color-surface-container-low)] border-t xl:border-t-0 xl:border-l border-[var(--md-sys-color-outline-variant)] overflow-y-auto`}
        >
          {selectedBlock ? (
            <>
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
                  元素属性 ·{' '}
                  {selectedBlock.content.kind === 'text'
                    ? '文字/公式'
                    : selectedBlock.content.kind === 'table'
                      ? '表格'
                      : selectedBlock.content.kind === 'callout'
                        ? '标注块'
                        : '图片'}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={bringBlockToFront}
                    className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                    title="置于顶层"
                  >
                    <Layers className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={duplicateSelectedBlock}
                    className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                    title="复制元素"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      updateActiveFrameBlocks((bs) => bs.filter((b) => b.id !== selectedBlock.id));
                      setSelectedBlockId(null);
                    }}
                    className="p-1.5 rounded-full text-red-400 hover:bg-red-500/15"
                    title="删除元素"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedBlockId(null)}
                    className="xl:hidden p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                    title="收起面板"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Reveal Order */}
              <div className="space-y-1.5">
                <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                  演示揭晓顺序 (Reveal Order)
                </div>
                <div className="grid grid-cols-5 gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container)]">
                  {[0, 1, 2, 3, 4].map((ord) => (
                    <button
                      key={ord}
                      type="button"
                      onClick={() =>
                        updateActiveFrameBlocks((bs) =>
                          bs.map((b) =>
                            b.id === selectedBlock.id ? { ...b, revealOrder: ord } : b,
                          ),
                        )
                      }
                      className={`py-1 rounded-full text-[10.5px] font-medium ${
                        selectedBlock.revealOrder === ord
                          ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                          : 'text-[var(--md-sys-color-on-surface-variant)]'
                      }`}
                    >
                      {ord === 0 ? '即时' : `S${ord}`}
                    </button>
                  ))}
                </div>
              </div>

              {/* Text / Markdown Editor */}
              {selectedBlock.content.kind === 'text' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                      Markdown / LaTeX
                    </span>
                    <div className="flex items-center gap-1">
                      {[
                        { label: '+公式', snippet: '\n\n$$a^2 + b^2 = c^2$$' },
                        { label: '+列表', snippet: '\n- 要点 1\n- 要点 2' },
                      ].map((chip) => (
                        <button
                          key={chip.label}
                          type="button"
                          onClick={() => {
                            if (selectedBlock.content.kind !== 'text') return;
                            const nextMd = `${selectedBlock.content.markdown}${chip.snippet}`;
                            updateActiveFrameBlocks((bs) =>
                              bs.map((b) =>
                                b.id === selectedBlock.id
                                  ? { ...b, content: { kind: 'text', markdown: nextMd } }
                                  : b,
                              ),
                            );
                          }}
                          className="px-2 py-0.5 rounded-full text-[10.5px] bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <textarea
                    rows={9}
                    value={selectedBlock.content.markdown}
                    onChange={(e) => {
                      const md = e.target.value;
                      updateActiveFrameBlocks((bs) =>
                        bs.map((b) =>
                          b.id === selectedBlock.id
                            ? { ...b, content: { kind: 'text', markdown: md } }
                            : b,
                        ),
                      );
                    }}
                    className="w-full p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] font-mono text-xs outline-none focus:border-[var(--md-sys-color-primary)] resize-y"
                  />
                </div>
              )}

              {/* Callout Editor */}
              {selectedBlock.content.kind === 'callout' && (
                <div className="space-y-2.5 text-xs">
                  <div className="space-y-1">
                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                      标注主题色
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {Object.entries(CALLOUT_TONES).map(([toneKey, spec]) => (
                        <button
                          key={toneKey}
                          type="button"
                          onClick={() =>
                            updateActiveFrameBlocks((bs) =>
                              bs.map((b) =>
                                b.id === selectedBlock.id && b.content.kind === 'callout'
                                  ? { ...b, content: { ...b.content, tone: toneKey } }
                                  : b,
                              ),
                            )
                          }
                          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] ${
                            selectedBlock.content.kind === 'callout' &&
                            selectedBlock.content.tone === toneKey
                              ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/40 font-medium'
                              : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]'
                          }`}
                        >
                          <span
                            style={{ backgroundColor: spec.swatch }}
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                          />
                          <span>{spec.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                      标注标题
                    </span>
                    <input
                      type="text"
                      value={selectedBlock.content.title}
                      onChange={(e) => {
                        const title = e.target.value;
                        updateActiveFrameBlocks((bs) =>
                          bs.map((b) =>
                            b.id === selectedBlock.id && b.content.kind === 'callout'
                              ? { ...b, content: { ...b.content, title } }
                              : b,
                          ),
                        );
                      }}
                      className="w-full px-3 py-1.5 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                      标注正文（支持 Markdown / LaTeX）
                    </span>
                    <textarea
                      rows={6}
                      value={selectedBlock.content.body}
                      onChange={(e) => {
                        const body = e.target.value;
                        updateActiveFrameBlocks((bs) =>
                          bs.map((b) =>
                            b.id === selectedBlock.id && b.content.kind === 'callout'
                              ? { ...b, content: { ...b.content, body } }
                              : b,
                          ),
                        );
                      }}
                      className="w-full p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] font-mono text-xs outline-none focus:border-[var(--md-sys-color-primary)] resize-y"
                    />
                  </label>
                </div>
              )}

              {/* Table Editor */}
              {selectedBlock.content.kind === 'table' && (
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                      表格数据（支持 $LaTeX$）
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveFrameBlocks((bs) =>
                            bs.map((b) => {
                              if (b.id !== selectedBlock.id || b.content.kind !== 'table') return b;
                              const cols = Math.max(1, b.content.headers.length);
                              return {
                                ...b,
                                content: {
                                  ...b.content,
                                  rows: [...b.content.rows, Array(cols).fill('新单元格')],
                                },
                              };
                            }),
                          )
                        }
                        className="px-2 py-0.5 rounded-full text-[10.5px] bg-[var(--md-sys-color-surface-container-high)]"
                      >
                        + 行
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveFrameBlocks((bs) =>
                            bs.map((b) => {
                              if (b.id !== selectedBlock.id || b.content.kind !== 'table') return b;
                              return {
                                ...b,
                                content: {
                                  kind: 'table',
                                  headers: [
                                    ...b.content.headers,
                                    `列 ${b.content.headers.length + 1}`,
                                  ],
                                  rows: b.content.rows.map((r) => [...r, '-']),
                                },
                              };
                            }),
                          )
                        }
                        className="px-2 py-0.5 rounded-full text-[10.5px] bg-[var(--md-sys-color-surface-container-high)]"
                      >
                        + 列
                      </button>
                    </div>
                  </div>

                  {/* Headers */}
                  <div className="space-y-1">
                    <div className="text-[10.5px] text-[var(--md-sys-color-on-surface-variant)]">
                      表头
                    </div>
                    <div className="space-y-1">
                      {selectedBlock.content.headers.map((h, ci) => (
                        <div key={ci} className="flex items-center gap-1">
                          <input
                            type="text"
                            value={h}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateActiveFrameBlocks((bs) =>
                                bs.map((b) => {
                                  if (b.id !== selectedBlock.id || b.content.kind !== 'table')
                                    return b;
                                  const nextH = [...b.content.headers];
                                  nextH[ci] = val;
                                  return { ...b, content: { ...b.content, headers: nextH } };
                                }),
                              );
                            }}
                            className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none"
                          />
                          {selectedBlock.content.kind === 'table' &&
                            selectedBlock.content.headers.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateActiveFrameBlocks((bs) =>
                                    bs.map((b) => {
                                      if (b.id !== selectedBlock.id || b.content.kind !== 'table')
                                        return b;
                                      return {
                                        ...b,
                                        content: {
                                          kind: 'table',
                                          headers: b.content.headers.filter((_, i) => i !== ci),
                                          rows: b.content.rows.map((r) =>
                                            r.filter((_, i) => i !== ci),
                                          ),
                                        },
                                      };
                                    }),
                                  )
                                }
                                className="p-1 text-red-400 hover:bg-red-500/15 rounded"
                                title="删除此列"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Rows */}
                  <div className="space-y-1.5">
                    <div className="text-[10.5px] text-[var(--md-sys-color-on-surface-variant)]">
                      数据行（{selectedBlock.content.rows.length} 行）
                    </div>
                    {selectedBlock.content.rows.map((row, ri) => (
                      <div
                        key={ri}
                        className="p-2 rounded-xl bg-[var(--md-sys-color-surface-container)]/70 border border-[var(--md-sys-color-outline-variant)]/60 space-y-1"
                      >
                        <div className="flex items-center justify-between text-[10px] text-[var(--md-sys-color-on-surface-variant)]">
                          <span>第 {ri + 1} 行</span>
                          <button
                            type="button"
                            onClick={() =>
                              updateActiveFrameBlocks((bs) =>
                                bs.map((b) => {
                                  if (b.id !== selectedBlock.id || b.content.kind !== 'table')
                                    return b;
                                  return {
                                    ...b,
                                    content: {
                                      ...b.content,
                                      rows: b.content.rows.filter((_, idx) => idx !== ri),
                                    },
                                  };
                                }),
                              )
                            }
                            className="text-red-400 hover:underline"
                          >
                            删除
                          </button>
                        </div>
                        {selectedBlock.content.kind === 'table' &&
                          selectedBlock.content.headers.map((headerName, ci) => (
                            <input
                              key={ci}
                              type="text"
                              value={row[ci] ?? ''}
                              placeholder={headerName}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateActiveFrameBlocks((bs) =>
                                  bs.map((b) => {
                                    if (b.id !== selectedBlock.id || b.content.kind !== 'table')
                                      return b;
                                    const tblContent = b.content;
                                    const nextRows = tblContent.rows.map((r, rIdx) => {
                                      if (rIdx !== ri) return r;
                                      const copy = [...r];
                                      while (copy.length < tblContent.headers.length) copy.push('');
                                      copy[ci] = val;
                                      return copy;
                                    });
                                    return { ...b, content: { ...tblContent, rows: nextRows } };
                                  }),
                                );
                              }}
                              className="w-full px-2 py-1 rounded-lg bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] outline-none"
                            />
                          ))}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Image Editor */}
              {selectedBlock.content.kind === 'image' && (
                <div className="space-y-2.5 text-xs">
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                      图片 URL 或 Data URL
                    </span>
                    <input
                      type="text"
                      value={selectedBlock.content.src}
                      onChange={(e) => {
                        const src = e.target.value;
                        updateActiveFrameBlocks((bs) =>
                          bs.map((b) =>
                            b.id === selectedBlock.id && b.content.kind === 'image'
                              ? { ...b, content: { ...b.content, src } }
                              : b,
                          ),
                        );
                      }}
                      placeholder="https://... 或点击下方上传"
                      className="w-full px-2.5 py-1.5 rounded-xl font-mono bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                    />
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleImageUpload(e.target.files?.[0] ?? null)}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full py-2 rounded-xl border border-dashed border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)] flex items-center justify-center gap-1.5 text-xs"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>上传本地图片</span>
                  </button>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                      图注说明
                    </span>
                    <input
                      type="text"
                      value={selectedBlock.content.caption ?? ''}
                      onChange={(e) => {
                        const caption = e.target.value;
                        updateActiveFrameBlocks((bs) =>
                          bs.map((b) =>
                            b.id === selectedBlock.id && b.content.kind === 'image'
                              ? { ...b, content: { ...b.content, caption } }
                              : b,
                          ),
                        );
                      }}
                      placeholder="图 1：结构示意图"
                      className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                    />
                  </label>
                </div>
              )}

              {/* Alignment Quick Helpers & Exact 1920x1080 Coordinates */}
              <div className="pt-2 border-t border-[var(--md-sys-color-outline-variant)]/60 space-y-2">
                {selectedBlock.content.kind === 'text' && (
                  <div className="space-y-1">
                    <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                      文字字号缩放
                    </div>
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container)]">
                      {(
                        [
                          { scale: 0.85, label: '紧凑' },
                          { scale: 1.0, label: '标准' },
                          { scale: 1.2, label: '放大' },
                        ] as const
                      ).map((opt) => {
                        const active = Math.abs((selectedBlock.fontScale ?? 1.0) - opt.scale) < 0.05;
                        return (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() =>
                              updateActiveFrameBlocks((bs) =>
                                bs.map((b) =>
                                  b.id === selectedBlock.id ? { ...b, fontScale: opt.scale } : b,
                                ),
                              )
                            }
                            className={`py-1 rounded-full text-[11px] font-medium ${
                              active
                                ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                                : 'text-[var(--md-sys-color-on-surface-variant)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                    画布对齐辅助
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveFrameBlocks((bs) =>
                          bs.map((b) => (b.id === selectedBlock.id ? { ...b, x: 72 } : b)),
                        )
                      }
                      className="p-1.5 rounded-lg bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] flex justify-center"
                      title="左对齐安全边距 (X=72)"
                    >
                      <AlignLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveFrameBlocks((bs) =>
                          bs.map((b) =>
                            b.id === selectedBlock.id
                              ? { ...b, x: Math.round((1920 - b.width) / 2) }
                              : b,
                          ),
                        )
                      }
                      className="p-1.5 rounded-lg bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] flex justify-center"
                      title="水平居中"
                    >
                      <AlignCenterHorizontal className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveFrameBlocks((bs) =>
                          bs.map((b) =>
                            b.id === selectedBlock.id
                              ? { ...b, x: Math.max(0, Math.round(1848 - b.width)) }
                              : b,
                          ),
                        )
                      }
                      className="p-1.5 rounded-lg bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] flex justify-center"
                      title="右对齐安全边距"
                    >
                      <AlignRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveFrameBlocks((bs) =>
                          bs.map((b) => (b.id === selectedBlock.id ? { ...b, y: 48 } : b)),
                        )
                      }
                      className="p-1.5 rounded-lg bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] flex justify-center"
                      title="顶对齐安全边距 (Y=48)"
                    >
                      <AlignStartVertical className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveFrameBlocks((bs) =>
                          bs.map((b) =>
                            b.id === selectedBlock.id
                              ? { ...b, y: Math.round((1080 - b.height) / 2) }
                              : b,
                          ),
                        )
                      }
                      className="p-1.5 rounded-lg bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] flex justify-center"
                      title="垂直居中"
                    >
                      <AlignCenterVertical className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                  精确位置与尺寸（1920 × 1080）
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  {(
                    [
                      { field: 'x', label: 'X' },
                      { field: 'y', label: 'Y' },
                      { field: 'width', label: '宽度 W' },
                      { field: 'height', label: '高度 H' },
                    ] as const
                  ).map(({ field, label }) => (
                    <label key={field} className="space-y-1">
                      <span className="text-[var(--md-sys-color-on-surface-variant)]">{label}</span>
                      <input
                        type="number"
                        step={10}
                        value={Math.round(selectedBlock[field])}
                        onChange={(e) => {
                          const v = Number(e.target.value) || 0;
                          updateActiveFrameBlocks((bs) =>
                            bs.map((b) => (b.id === selectedBlock.id ? { ...b, [field]: v } : b)),
                          );
                        }}
                        className="w-full px-2.5 py-1 rounded-lg bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] font-mono outline-none focus:border-[var(--md-sys-color-primary)]"
                      />
                    </label>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="font-semibold text-[var(--md-sys-color-on-surface)]">
                幻灯片与文稿属性
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                  整套 PPT 标题
                </span>
                <input
                  type="text"
                  value={doc.slideDeck.title}
                  onChange={(e) => {
                    const title = e.target.value;
                    mutateDocument((d) => ({
                      ...d,
                      slideDeck: { ...d.slideDeck, title },
                    }));
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                />
              </label>

              {activeFrame && (
                <>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                      当前页标题（第 {safeFrameIdx + 1} / {frames.length} 页）
                    </span>
                    <input
                      type="text"
                      value={activeFrame.title}
                      onChange={(e) => {
                        const title = e.target.value;
                        mutateDocument((d) => ({
                          ...d,
                          slideDeck: {
                            ...d.slideDeck,
                            frames: d.slideDeck.frames.map((f, i) =>
                              i === safeFrameIdx ? { ...f, title } : f,
                            ),
                          },
                        }));
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] flex items-center gap-1">
                      <StickyNote className="w-3 h-3" />
                      <span>演讲者备注 (Speaker Notes)</span>
                    </span>
                    <textarea
                      rows={4}
                      value={activeFrame.notes ?? ''}
                      onChange={(e) => {
                        const notes = e.target.value;
                        mutateDocument((d) => ({
                          ...d,
                          slideDeck: {
                            ...d.slideDeck,
                            frames: d.slideDeck.frames.map((f, i) =>
                              i === safeFrameIdx ? { ...f, notes } : f,
                            ),
                          },
                        }));
                      }}
                      placeholder="记录本页讲解口播要点或板书提醒（放映模式可按需展开）..."
                      className="w-full p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] text-xs outline-none focus:border-[var(--md-sys-color-primary)] resize-y"
                    />
                  </label>
                </>
              )}

              <div className="space-y-1.5">
                <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                  幻灯片视觉主题
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['paper', 'academic', 'dark'] as SlideThemeId[]).map((tid) => (
                    <button
                      key={tid}
                      type="button"
                      onClick={() => setSlideTheme(tid)}
                      className={`py-1.5 rounded-xl border text-[11px] transition-colors ${
                        slideTheme === tid
                          ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/40 font-medium'
                          : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]'
                      }`}
                    >
                      {SLIDE_THEMES[tid].label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]/60 text-[11.5px] text-[var(--md-sys-color-on-surface-variant)] leading-relaxed space-y-1">
                <div>• 点击画布上的任意元素即可拖拽移动、边缘缩放与精细编辑。</div>
                <div>• 系统严格保留 AI 与你手动排布的精确坐标，不会自动重排。</div>
                <div>• 点顶栏「播放演示」可进入全屏放映，方向键/空格翻页揭晓。</div>
              </div>
            </div>
          )}
        </div>
      </div>
      )}

      {/* Fullscreen Presentation Playback Overlay (auto-launched during Slide explanation!) */}
      {presenting && activeFrame && (
        <div
          ref={presentHostRef}
          onClick={() => {
            if (stepMode) return;
            if (presentRevealIdx < activeRevealSteps.length) {
              setPresentRevealIdx((i) => i + 1);
            } else if (safeFrameIdx < frames.length - 1) {
              setFrameIdx(safeFrameIdx + 1);
              setPresentRevealIdx(0);
            }
          }}
          className={`fixed inset-0 z-40 bg-[#0d0f14]/98 flex flex-col items-center ${
            stepMode ? 'justify-start pt-6' : 'justify-center'
          } select-none`}
        >
          {/* Top-right compact Exit Presentation button */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="no-print fixed top-4 right-5 z-50 flex items-center gap-2"
          >
            <span className="px-3 py-1.5 rounded-full bg-white/10 text-white/80 text-xs font-mono backdrop-blur-md">
              P{safeFrameIdx + 1} / {frames.length}
            </span>
            <button
              type="button"
              onClick={() => {
                manualExitPresentRef.current = true;
                setPresenting(false);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/12 hover:bg-white/20 text-white text-xs font-medium backdrop-blur-md border border-white/15 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              <span>{stepMode ? '退出放映 / 编辑 PPT' : '退出演示 (Esc)'}</span>
            </button>
          </div>

          <div
            style={{
              width: Math.round(1920 * presentScale),
              height: Math.round(1080 * presentScale),
            }}
            className="relative rounded-2xl shadow-2xl overflow-hidden border border-white/10"
          >
            <div
              style={{
                width: 1920,
                height: 1080,
                transform: `scale(${presentScale})`,
                transformOrigin: 'top left',
                backgroundColor: theme.bg,
                color: theme.text,
              }}
              className={`${slideTheme === 'dark' ? 'slide-dark-scope' : 'slide-paper-scope'} relative`}
            >
              {theme.accentBar && (
                <div
                  style={{ background: theme.accentBar }}
                  className="absolute top-0 left-0 right-0 h-2.5"
                />
              )}
              {activeFrame.blocks.map((blk) => {
                const hidden =
                  activeRevealSteps.length > 0 &&
                  blk.revealOrder > 0 &&
                  blk.revealOrder > currentPresentCutoff;
                if (hidden) return null;
                const isFocused = focusedBlock?.id === blk.id;
                return (
                  <div
                    key={blk.id}
                    style={{
                      left: blk.x,
                      top: blk.y,
                      width: blk.width,
                      height: blk.height,
                      backgroundColor:
                        blk.content.kind === 'callout' || blk.content.kind === 'image'
                          ? 'transparent'
                          : theme.cardBg,
                      borderColor:
                        blk.content.kind === 'callout' || blk.content.kind === 'image'
                          ? 'transparent'
                          : theme.cardBorder,
                    }}
                    className={`absolute rounded-3xl border transition-all duration-300 ${slideBlockPaddingClass(blk)} ${
                      isFocused && isExplainingActive ? 'ring-4 ring-[#8ab4f8] shadow-2xl z-10' : ''
                    }`}
                  >
                    {renderSlideBlockBody(blk, theme)}
                  </div>
                );
              })}

              <div
                style={{ color: theme.muted }}
                className="pointer-events-none absolute bottom-5 left-12 right-12 flex items-center justify-between text-[19px] opacity-75"
              >
                <span>{doc.slideDeck.title}</span>
                <span className="font-mono">
                  {String(safeFrameIdx + 1).padStart(2, '0')} /{' '}
                  {String(frames.length).padStart(2, '0')}
                </span>
              </div>

              {/* Whale-chan Sprite anchored strictly in 1920x1080 PPT coordinate frame during Presentation Explanation */}
              {isExplainingActive &&
                (() => {
                  const poseName = isThinking ? 'thinking' : focusPose;
                  const bx = focusedBlock
                    ? clamp(focusedBlock.x + focusedBlock.width - 135, 36, 1920 - 210)
                    : 1920 - 240;
                  const by = focusedBlock
                    ? clamp(focusedBlock.y + focusedBlock.height - 155, 44, 1080 - 215)
                    : 1080 - 235;
                  return (
                    <div
                      style={{ left: bx, top: by }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setChatDrawerOpen(true);
                      }}
                      className="no-print absolute z-40 pointer-events-auto cursor-pointer transition-all duration-500 ease-out flex flex-col items-center"
                    >
                      <div className="relative">
                        {focusedBlock && (
                          <span className="absolute -left-5 top-8 w-5 h-5 rounded-full bg-[#365899] ring-4 ring-[#8ab4f8]/60 animate-ping opacity-60 pointer-events-none" />
                        )}
                        <img
                          src={`/sprites/${poseName}.png`}
                          alt="小鲸鱼演示指点"
                          className="w-[175px] h-[175px] object-contain drop-shadow-[0_14px_24px_rgba(0,0,0,0.45)] animate-companion-float select-none"
                          draggable={false}
                        />
                      </div>
                    </div>
                  );
                })()}
            </div>
          </div>

          {/* Fixed Lecturer Narration Teleprompter Bar in Presentation Mode (above StepControlBar) */}
          {stepMode && (pendingQuestion || focusBubble || isThinking) && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="no-print fixed bottom-24 left-1/2 -translate-x-1/2 z-50 w-[min(780px,92vw)]"
            >
              {pendingQuestion ? (
                <AskUserCard variant="inline" />
              ) : (
                <div className="px-4 py-3 rounded-2xl bg-[#1C1E26]/95 backdrop-blur-md border border-white/15 shadow-2xl flex items-start gap-3 text-white">
                  <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-[#365899]/80 text-white shrink-0 mt-0.5">
                    {isThinking ? 'Thinking...' : '小鲸鱼讲解'}
                  </span>
                  <div className="flex-1 min-w-0 max-h-24 overflow-y-auto text-[13px] leading-relaxed">
                    {isThinking ? (
                      <span className="text-white/70">正在组织下一段 PPT 讲解...</span>
                    ) : (
                      <MathMarkdown content={focusBubble ?? ''} />
                    )}
                  </div>
                  {focusBubble && !isThinking && (
                    <button
                      type="button"
                      onClick={() => void speakText(focusBubble)}
                      className="p-1.5 rounded-full hover:bg-white/15 text-white/80 hover:text-white shrink-0"
                      title="语音朗读当前讲稿"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Optional Speaker Notes Overlay in Presentation Mode */}
          {showPresentNotes && activeFrame.notes && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="fixed bottom-18 left-1/2 -translate-x-1/2 max-w-2xl w-[90vw] p-3.5 rounded-2xl bg-[#1C1E26]/95 border border-white/15 text-white/90 text-xs leading-relaxed shadow-2xl"
            >
              <div className="text-[10.5px] text-white/60 mb-1">演讲者备注</div>
              <div className="whitespace-pre-wrap">{activeFrame.notes}</div>
            </div>
          )}

          {/* Floating Presentation Controls (shown when browsing manually outside Step mode) */}
          {!stepMode && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="fixed bottom-5 left-1/2 -translate-x-1/2 flex items-center gap-2 px-4 py-2 rounded-full bg-[#1C1E26]/90 border border-white/15 text-white text-xs shadow-2xl"
          >
            {activeFrame.notes && (
              <>
                <button
                  type="button"
                  onClick={() => setShowPresentNotes((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full ${
                    showPresentNotes ? 'bg-white/20 text-white' : 'hover:bg-white/15 text-white/75'
                  }`}
                  title="显示/隐藏演讲者备注"
                >
                  <StickyNote className="w-3.5 h-3.5" />
                  <span>备注</span>
                </button>
                <div className="w-px h-4 bg-white/15" />
              </>
            )}
            <button
              type="button"
              onClick={() => {
                if (presentRevealIdx > 0) {
                  setPresentRevealIdx((i) => i - 1);
                } else if (safeFrameIdx > 0) {
                  const prevFrame = frames[safeFrameIdx - 1];
                  setFrameIdx(safeFrameIdx - 1);
                  setPresentRevealIdx(getRevealSteps(prevFrame).length);
                }
              }}
              className="p-1.5 rounded-full hover:bg-white/15"
              title="上一页 / 上一步 (←)"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="font-mono px-2">
              {safeFrameIdx + 1} / {frames.length}
              {activeRevealSteps.length > 0 &&
                ` · 揭晓 ${presentRevealIdx}/${activeRevealSteps.length}`}
            </span>
            <button
              type="button"
              onClick={() => {
                if (presentRevealIdx < activeRevealSteps.length) {
                  setPresentRevealIdx((i) => i + 1);
                } else if (safeFrameIdx < frames.length - 1) {
                  setFrameIdx(safeFrameIdx + 1);
                  setPresentRevealIdx(0);
                }
              }}
              className="p-1.5 rounded-full hover:bg-white/15"
              title="下一页 / 下一步 (→ / Space)"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <div className="w-px h-4 bg-white/15 mx-1" />
            <button
              type="button"
              onClick={() => {
                manualExitPresentRef.current = true;
                setPresenting(false);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full hover:bg-white/15"
            >
              <X className="w-3.5 h-3.5" />
              <span>退出演示 (Esc)</span>
            </button>
          </div>
          )}
        </div>
      )}
    </div>
  );
};
