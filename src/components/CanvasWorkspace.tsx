import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  Handle,
  Position,
  Controls,
  MiniMap,
  useReactFlow,
  ReactFlowProvider,
  applyNodeChanges,
  type Connection,
  type Node,
  type Edge,
  type NodeProps,
  type OnNodeDrag,
  type OnNodesChange,
} from '@xyflow/react';
import {
  CheckCircle2,
  Edit3,
  FileText,
  GitFork,
  HelpCircle,
  Image as ImageIcon,
  LayoutGrid,
  Link2,
  Map as MapIcon,
  Maximize2,
  Play,
  Plus,
  Presentation,
  Redo2,
  Search,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { CanvasCard, CompanionPose, InkStroke, PaperTheme } from '@/types/models';
import { InlineMath, MathMarkdown } from '@/components/MathMarkdown';
import { CompanionAvatar } from '@/components/CompanionAvatar';
import { PinTagNode, type PinTagNodeData } from '@/components/PinTagNode';
import { StageMarqueeOverlay, type MarqueeRect } from '@/components/StageMarqueeOverlay';
import { StageActionControls } from '@/components/StageActionControls';
import {
  DEFAULT_INK_TOOL_CONFIG,
  InkAnnotationToolbar,
  InkSvgOverlay,
  type InkToolConfig,
} from '@/components/InkAnnotationStudio';
import {
  CanvasRulerOverlay,
  DEFAULT_RULER_STATE,
  type RulerState,
} from '@/components/CanvasRulerOverlay';
import { captureCanvasRegionPng } from '@/utils/stageCapture';
import { hasCardOverlaps, pickBestEdgeHandles } from '@/utils/canvasLayout';
import { compressImageFile } from '@/utils/imageCompress';

interface StudyNodeData extends Record<string, unknown> {
  card: CanvasCard;
  isSelected: boolean;
  isFocused: boolean;
  isSearchMatch: boolean;
  stepMode: boolean;
  paperTheme: PaperTheme;
  onSelect: (id: string) => void;
  onEdit: (id: string) => void;
  onToggleDigestion: (id: string) => void;
  onOpenSubView: (kind: CanvasCard['kind']) => void;
}

interface CompanionFocusNodeData extends Record<string, unknown> {
  pose: CompanionPose;
  isThinking: boolean;
  bubble: string | null;
  stepMode: boolean;
  onOpenDrawer: () => void;
}

const CompanionFocusNode: React.FC<NodeProps<Node<CompanionFocusNodeData>>> = ({ data }) => (
  <div className="nodrag nopan nowheel pointer-events-auto">
    <CompanionAvatar
      pose={data.pose}
      isThinking={data.isThinking}
      bubble={data.bubble}
      onOpenDrawer={data.onOpenDrawer}
      size={data.stepMode ? 'lg' : 'md'}
      bubbleSide="right"
    />
  </div>
);

const StudyCardNode: React.FC<NodeProps<Node<StudyNodeData>>> = ({ data }) => {
  const {
    card,
    isSelected,
    isFocused,
    isSearchMatch,
    stepMode,
    paperTheme,
    onSelect,
    onEdit,
    onToggleDigestion,
    onOpenSubView,
  } = data;
  const isLightPaper = paperTheme === 'light';

  const cardSurface = isLightPaper
    ? 'bg-white text-[#1c1b1f] border-black/10 shadow-[0_6px_20px_rgba(0,0,0,0.06)]'
    : 'bg-[#1f2124] text-[#e7e5e7] border-white/10 shadow-[0_10px_28px_rgba(0,0,0,0.42)]';

  const stripColor =
    card.digestion === 'internalized'
      ? 'bg-[var(--md-sys-color-mastery)]'
      : 'bg-[var(--md-sys-color-tertiary)]';

  const focusRing = isSearchMatch
    ? 'ring-2 ring-amber-400 shadow-[0_0_28px_rgba(245,158,11,0.35)]'
    : isSelected
      ? 'ring-2 ring-[var(--md-sys-color-tertiary)] shadow-[0_0_26px_rgba(245,180,90,0.28)]'
      : isFocused
        ? 'ring-2 ring-[var(--md-sys-color-primary)] shadow-[0_0_32px_rgba(138,180,248,0.28)]'
        : '';

  const dimmed =
    stepMode && !isFocused && !isSearchMatch ? 'opacity-60 hover:opacity-95 transition-opacity' : '';

  // Lightweight floating Text Box card
  if (card.kind === 'text') {
    const textBg = isLightPaper
      ? 'bg-white/75 text-[#1c1b1f] border-black/10'
      : 'bg-[#1f2124]/70 text-[#e7e5e7] border-white/10';
    return (
      <div
        data-ctx-card-id={card.id}
        onClick={() => onSelect(card.id)}
        onContextMenu={() => onSelect(card.id)}
        onDoubleClick={() => onEdit(card.id)}
        style={{ width: card.width }}
        className={`group relative rounded-2xl border backdrop-blur-sm px-4 py-3 touch-none select-none transition-shadow duration-150 ${textBg} ${focusRing} ${dimmed}`}
      >
        <Handle id="t-left" type="target" position={Position.Left} className="!w-2 !h-2 !opacity-0 group-hover:!opacity-75 !bg-[var(--md-sys-color-primary)] !border-none" />
        <Handle id="s-left" type="source" position={Position.Left} className="!w-2 !h-2 !opacity-0 group-hover:!opacity-75 !bg-[var(--md-sys-color-primary)] !border-none" />
        <Handle id="t-right" type="target" position={Position.Right} className="!w-2 !h-2 !opacity-0 group-hover:!opacity-75 !bg-[var(--md-sys-color-primary)] !border-none" />
        <Handle id="s-right" type="source" position={Position.Right} className="!w-2 !h-2 !opacity-0 group-hover:!opacity-75 !bg-[var(--md-sys-color-primary)] !border-none" />
        <Handle id="t-top" type="target" position={Position.Top} className="!w-2 !h-2 !opacity-0 group-hover:!opacity-75 !bg-[var(--md-sys-color-primary)] !border-none" />
        <Handle id="s-top" type="source" position={Position.Top} className="!w-2 !h-2 !opacity-0 group-hover:!opacity-75 !bg-[var(--md-sys-color-primary)] !border-none" />
        <Handle id="t-bottom" type="target" position={Position.Bottom} className="!w-2 !h-2 !opacity-0 group-hover:!opacity-75 !bg-[var(--md-sys-color-primary)] !border-none" />
        <Handle id="s-bottom" type="source" position={Position.Bottom} className="!w-2 !h-2 !opacity-0 group-hover:!opacity-75 !bg-[var(--md-sys-color-primary)] !border-none" />

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onEdit(card.id);
          }}
          className="opacity-0 group-hover:opacity-100 absolute top-2 right-2 p-1 rounded-full bg-black/20 hover:bg-black/35 transition-opacity"
          title="编辑文本"
        >
          <Edit3 className="w-3 h-3" />
        </button>

        {card.title && card.title !== '文本' && (
          <div className="text-[13px] font-semibold mb-1 pr-6 opacity-90">
            <InlineMath text={card.title} />
          </div>
        )}
        <MathMarkdown content={card.markdown} className="text-[13.5px] leading-relaxed" />
      </div>
    );
  }

  // Crisp Image Card (supports uploaded images & photo-to-notes originals)
  if (card.kind === 'image') {
    const imgMatch = card.markdown.match(/!\[([^\]]*)\]\(([^)]+)\)/);
    const imgSrc = imgMatch?.[2] ?? '';
    const captionText = card.markdown.replace(/!\[[^\]]*\]\([^)]+\)/g, '').trim();
    return (
      <div
        data-ctx-card-id={card.id}
        onClick={() => onSelect(card.id)}
        onContextMenu={() => onSelect(card.id)}
        onDoubleClick={() => onEdit(card.id)}
        style={{ width: card.width }}
        className={`group relative rounded-2xl border overflow-hidden touch-none select-none transition-shadow duration-150 ${cardSurface} ${focusRing} ${dimmed}`}
      >
        <Handle id="t-left" type="target" position={Position.Left} className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)]/75 !border-none" />
        <Handle id="s-left" type="source" position={Position.Left} className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)]/75 !border-none" />
        <Handle id="t-right" type="target" position={Position.Right} className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)]/75 !border-none" />
        <Handle id="s-right" type="source" position={Position.Right} className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)]/75 !border-none" />
        <Handle id="t-top" type="target" position={Position.Top} className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)]/75 !border-none" />
        <Handle id="s-top" type="source" position={Position.Top} className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)]/75 !border-none" />
        <Handle id="t-bottom" type="target" position={Position.Bottom} className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)]/75 !border-none" />
        <Handle id="s-bottom" type="source" position={Position.Bottom} className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)]/75 !border-none" />

        {imgSrc ? (
          <img
            src={imgSrc}
            alt={card.title}
            className="w-full max-h-[340px] object-contain bg-black/15 block select-none pointer-events-none"
          />
        ) : (
          <div className="h-36 flex items-center justify-center text-xs opacity-60">
            双击编辑图片内容
          </div>
        )}
        <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 border-t border-white/10">
          <div className="min-w-0">
            <div className="text-[12.5px] font-medium truncate flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
              <span className="truncate">{card.title}</span>
            </div>
            {captionText && (
              <div className="text-[11.5px] opacity-75 mt-0.5 line-clamp-2">{captionText}</div>
            )}
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onEdit(card.id);
            }}
            className="p-1.5 rounded-full opacity-75 hover:opacity-100 hover:bg-white/10 shrink-0"
            title="编辑图片标题与说明"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-ctx-card-id={card.id}
      onClick={() => onSelect(card.id)}
      onContextMenu={() => onSelect(card.id)}
      onDoubleClick={() => {
        if (card.kind === 'mindmap' || card.kind === 'slide-stage') {
          onOpenSubView(card.kind);
        } else {
          onEdit(card.id);
        }
      }}
      style={{ width: card.width }}
      className={`relative rounded-2xl border overflow-hidden touch-none select-none transition-shadow duration-150 ${cardSurface} ${focusRing} ${dimmed}`}
    >
      <div className={`absolute left-0 top-3 bottom-3 w-[3.5px] rounded-r-full ${stripColor}`} />

      <Handle id="t-left" type="target" position={Position.Left} className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)]/75 !border-none" />
      <Handle id="s-left" type="source" position={Position.Left} className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)]/75 !border-none" />
      <Handle id="t-right" type="target" position={Position.Right} className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)]/75 !border-none" />
      <Handle id="s-right" type="source" position={Position.Right} className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)]/75 !border-none" />
      <Handle id="t-top" type="target" position={Position.Top} className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)]/75 !border-none" />
      <Handle id="s-top" type="source" position={Position.Top} className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)]/75 !border-none" />
      <Handle id="t-bottom" type="target" position={Position.Bottom} className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)]/75 !border-none" />
      <Handle id="s-bottom" type="source" position={Position.Bottom} className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)]/75 !border-none" />

      <div className="pl-4 pr-3.5 py-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] opacity-80">
            {card.kind === 'note' && <FileText className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />}
            {card.kind === 'clip' && <Link2 className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />}
            {card.kind === 'live' && <HelpCircle className="w-3.5 h-3.5 text-emerald-400" />}
            {card.kind === 'mindmap' && <GitFork className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />}
            {card.kind === 'slide-stage' && <Presentation className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)]" />}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleDigestion(card.id);
              }}
              className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium flex items-center gap-1 transition-colors ${
                card.digestion === 'internalized'
                  ? 'bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)]'
                  : 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)]'
              }`}
              title="点击切换消化度（AI 初稿 ↔ 已内化）"
            >
              {card.digestion === 'internalized' ? (
                <CheckCircle2 className="w-3 h-3" />
              ) : (
                <Sparkles className="w-3 h-3" />
              )}
              <span>{card.digestion === 'internalized' ? '已内化' : 'AI 初稿'}</span>
            </button>
            {card.stepBadge ? (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-white/8 text-[var(--md-sys-color-on-surface-variant)]">
                S{card.stepBadge}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5">
            {card.sourceAnchor && (
              <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                {card.sourceAnchor}
              </span>
            )}
            {card.kind !== 'mindmap' && card.kind !== 'slide-stage' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEdit(card.id);
                }}
                className="p-1.5 rounded-full opacity-75 hover:opacity-100 hover:bg-white/10 transition-opacity"
                title="编辑笔记卡"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <h3 className="text-[15px] font-semibold tracking-tight leading-snug">
          <InlineMath text={card.title} />
        </h3>

        <MathMarkdown content={card.markdown} className="text-[12.5px] opacity-90" />

        {(card.kind === 'mindmap' || card.kind === 'slide-stage') && (
          <div className="pt-1 flex justify-end">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenSubView(card.kind);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>{card.kind === 'mindmap' ? '打开导图视图' : '编辑 / 导出 Slide'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

const nodeTypes = {
  studyCard: StudyCardNode,
  pinTag: PinTagNode,
  companionFocus: CompanionFocusNode,
};

const CanvasInner: React.FC = () => {
  const {
    doc,
    stepMode,
    isRunning,
    handoverActive,
    pendingQuestion,
    focusTargetCardId,
    focusPose,
    focusBubble,
    isThinking,
    docUndoStack,
    docRedoStack,
    mutateDocument,
    setPaperBackground,
    undoDocument,
    redoDocument,
    autoLayoutCanvas,
    selectedCardId,
    setSelectedCardId,
    setEditingCardId,
    toggleCardDigestion,
    setActiveTab,
    setChatDrawerOpen,
    setZoomPct,
    deletePinTag,
    convertPinToNoteCard,
    speakText,
    showToast,
  } = useAcademyStore();

  const { setCenter, fitView, screenToFlowPosition } = useReactFlow();
  const containerRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const lastOverlapCardCountRef = useRef<number>(doc.cards.length);
  const draggingNodeIdRef = useRef<string | null>(null);
  const lastSketchSessionRef = useRef<string | null>(null);

  const [expandedPinId, setExpandedPinId] = useState<string | null>(null);
  const [showMiniMap, setShowMiniMap] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [inkConfig, setInkConfig] = useState<InkToolConfig>(DEFAULT_INK_TOOL_CONFIG);
  const [rulerState, setRulerState] = useState<RulerState>(DEFAULT_RULER_STATE);

  const activeSession = (doc.sessions ?? []).find((s) => s.id === doc.activeSessionId) ?? null;

  // Auto-activate ink pen when user creates/enters an Empty Sketch session
  useEffect(() => {
    if (!activeSession) return;
    if (lastSketchSessionRef.current === activeSession.id) return;
    lastSketchSessionRef.current = activeSession.id;
    if (activeSession.title.includes('草图') && doc.cards.length === 0) {
      setInkConfig((prev) => ({ ...prev, activeTool: 'ballpoint' }));
    }
  }, [activeSession, doc.cards.length]);

  // Center ruler inside viewport when first toggled on
  const handleInkConfigChange = useCallback((next: InkToolConfig) => {
    if (next.rulerEnabled && !inkConfig.rulerEnabled && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      setRulerState((prev) => ({
        ...prev,
        cx: Math.round(rect.width / 2),
        cy: Math.round(rect.height / 2),
        length: Math.min(540, Math.max(280, Math.round(rect.width * 0.56))),
      }));
    }
    setInkConfig(next);
  }, [inkConfig.rulerEnabled]);

  // Undo / Redo keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undoDocument();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        e.preventDefault();
        redoDocument();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undoDocument, redoDocument]);

  // Only auto-tidy overlapping cards when card count increases (e.g. AI inserted a new card),
  // NEVER yank a card back after the user manually drags it on touch/mouse!
  useEffect(() => {
    const prevCount = lastOverlapCardCountRef.current;
    lastOverlapCardCountRef.current = doc.cards.length;
    if (doc.cards.length <= prevCount) return;
    if (hasCardOverlaps(doc.cards)) {
      autoLayoutCanvas(undefined, false);
      window.setTimeout(() => {
        void fitView({ padding: 0.18, duration: 350 });
      }, 60);
    }
  }, [doc.cards, autoLayoutCanvas, fitView]);

  const activeFocusCard = useMemo(
    () =>
      doc.cards.find((c) => c.id === focusTargetCardId) ??
      (doc.cards.length > 0 ? doc.cards[doc.cards.length - 1] : null),
    [doc.cards, focusTargetCardId],
  );

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return new Set<string>();
    return new Set(
      doc.cards
        .filter(
          (c) => c.title.toLowerCase().includes(q) || c.markdown.toLowerCase().includes(q),
        )
        .map((c) => c.id),
    );
  }, [doc.cards, searchQuery]);

  // Jump camera to first search match
  useEffect(() => {
    if (searchMatches.size === 0) return;
    const firstId = Array.from(searchMatches)[0];
    const card = doc.cards.find((c) => c.id === firstId);
    if (card) {
      void setCenter(card.x + card.width / 2, card.y + card.height / 2, {
        zoom: 1.0,
        duration: 380,
      });
    }
  }, [searchMatches, doc.cards, setCenter]);

  useEffect(() => {
    if (!focusTargetCardId) return;
    const target = doc.cards.find((c) => c.id === focusTargetCardId);
    if (target && (stepMode || isRunning)) {
      void setCenter(target.x + target.width / 2 + 120, target.y + target.height / 2, {
        zoom: 1.0,
        duration: 500,
      });
    }
  }, [focusTargetCardId, stepMode, isRunning, doc.cards, setCenter]);

  const handleOpenSubView = useCallback(
    (kind: CanvasCard['kind']) => {
      if (kind === 'mindmap') setActiveTab('mindmap');
      if (kind === 'slide-stage') setActiveTab('slide');
    },
    [setActiveTab],
  );

  const handleTogglePin = useCallback((pinId: string) => {
    setExpandedPinId((cur) => (cur === pinId ? null : pinId));
  }, []);

  const addTypedCard = (kind: 'note' | 'clip' | 'live' | 'text') => {
    const id = `card-${Date.now().toString(36)}`;
    const n = doc.cards.length;
    const preset =
      kind === 'text'
        ? {
            title: '文本',
            markdown: '在此输入自由文本、批注或公式 $E = mc^2$（双击可编辑）',
            sourceAnchor: null,
            width: 300,
            height: 110,
          }
        : kind === 'clip'
          ? {
              title: `文献摘录 #${n + 1}`,
              markdown: '> 在此处摘录论文核心结论、定理原文或出处链接。\n\n**要点提炼**：...',
              sourceAnchor: '资料摘录',
              width: 390,
              height: 210,
            }
          : kind === 'live'
            ? {
                title: `自测练习题 #${n + 1}`,
                markdown:
                  '**题目**：请写出 $f(x) = x^2 \\ln x$ 的一阶导数。\n\n> **参考提示**：先使用乘积法则 $(uv)\' = u\'v + uv\'$，再双击卡片补充你的推导与答案。',
                sourceAnchor: '互动自测',
                width: 390,
                height: 210,
              }
            : {
                title: `新笔记卡 #${n + 1}`,
                markdown: '双击卡片进入专注编辑，支持 Markdown 与 $LaTeX$ 公式。',
                sourceAnchor: null,
                width: 390,
                height: 210,
              };

    mutateDocument((d) => ({
      ...d,
      cards: [
        ...d.cards,
        {
          id,
          kind,
          title: preset.title,
          x: 140 + (n % 2) * 440,
          y: 120 + Math.floor(n / 2) * 260,
          width: preset.width,
          height: preset.height,
          markdown: preset.markdown,
          digestion: 'internalized',
          sourceAnchor: preset.sourceAnchor,
          revealed: true,
          lockedPreview: false,
        },
      ],
    }));
    setEditingCardId(id);
  };

  const addImageFilesToCanvas = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files).filter(
        (f) =>
          !f.type ||
          f.type.startsWith('image/') ||
          f.type === 'application/octet-stream' ||
          /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(f.name || ''),
      );
      if (list.length === 0) return;
      for (const file of list) {
        try {
          const compressed = await compressImageFile(file, file.name, 1400, 0.85);
          const id = `img-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
          const title = file.name.replace(/\.[^.]+$/, '') || '画布图片';
          const aspect = compressed.width / Math.max(1, compressed.height);
          const cardW = Math.min(440, Math.max(260, Math.round(280 * Math.min(1.6, aspect))));
          const cardH = Math.min(380, Math.max(180, Math.round(cardW / Math.max(0.5, aspect)) + 54));
          mutateDocument((d) => {
            const n = d.cards.length;
            return {
              ...d,
              cards: [
                ...d.cards,
                {
                  id,
                  kind: 'image',
                  title,
                  x: 140 + (n % 2) * 440,
                  y: 120 + Math.floor(n / 2) * 290,
                  width: cardW,
                  height: cardH,
                  markdown: `![${title}](${compressed.dataUrl})`,
                  digestion: 'internalized',
                  sourceAnchor: '画布插图',
                  revealed: true,
                  lockedPreview: false,
                },
              ],
            };
          });
          showToast(`已插入图片：${title}`);
        } catch (err) {
          showToast(`插入图片失败：${String(err)}`);
        }
      }
    },
    [mutateDocument, showToast],
  );

  // Support Ctrl+V pasting screenshots/images directly onto the canvas
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      const imgs: File[] = [];
      for (const it of Array.from(items)) {
        if (it.type.startsWith('image/')) {
          const f = it.getAsFile();
          if (f) imgs.push(f);
        }
      }
      if (imgs.length > 0) {
        e.preventDefault();
        void addImageFilesToCanvas(imgs);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addImageFilesToCanvas]);

  const handleConnect = useCallback(
    (conn: Connection) => {
      if (!conn.source || !conn.target || conn.source === conn.target) return;
      const edgeId = `edge-${Date.now().toString(36)}`;
      mutateDocument((d) => ({
        ...d,
        edges: [
          ...d.edges,
          {
            id: edgeId,
            source: conn.source!,
            target: conn.target!,
            label: '推导关系',
            highlighted: false,
            animated: false,
          },
        ],
      }));
      setSelectedEdgeId(edgeId);
      showToast('已建立卡片连线，点击连线可修改标签');
    },
    [mutateDocument, showToast],
  );

  const selectedEdge = doc.edges.find((e) => e.id === selectedEdgeId) ?? null;

  const derivedNodes: Node[] = useMemo(() => {
    const cardNodes: Node<StudyNodeData>[] = doc.cards.map((card) => ({
      id: card.id,
      type: 'studyCard',
      position: { x: card.x, y: card.y },
      selected: card.id === selectedCardId,
      data: {
        card,
        isSelected: card.id === selectedCardId,
        isFocused: activeFocusCard?.id === card.id,
        isSearchMatch: searchMatches.has(card.id),
        stepMode,
        paperTheme: doc.paperTheme,
        onSelect: setSelectedCardId,
        onEdit: setEditingCardId,
        onToggleDigestion: toggleCardDigestion,
        onOpenSubView: handleOpenSubView,
      },
    }));

    const pinNodes: Node<PinTagNodeData>[] = (doc.pinTags ?? []).map((pin) => ({
      id: `pin-node-${pin.id}`,
      type: 'pinTag',
      position: { x: pin.x, y: pin.y },
      zIndex: expandedPinId === pin.id ? 80 : 35,
      data: {
        pin,
        expanded: expandedPinId === pin.id,
        onToggleExpand: handleTogglePin,
        onSpeak: (text) => void speakText(text),
        onConvert: convertPinToNoteCard,
        onDelete: (id) => {
          if (expandedPinId === id) setExpandedPinId(null);
          deletePinTag(id);
        },
      },
    }));

    const isExplainingActive =
      stepMode || isRunning || handoverActive || Boolean(pendingQuestion) || Boolean(focusBubble);

    const companionNodes: Node<CompanionFocusNodeData>[] =
      isExplainingActive && activeFocusCard
        ? [
            {
              id: '__companion-focus__',
              type: 'companionFocus',
              position: {
                x: activeFocusCard.x + activeFocusCard.width + 20,
                y: activeFocusCard.y + 8,
              },
              draggable: false,
              selectable: false,
              zIndex: 90,
              data: {
                pose: focusPose,
                isThinking,
                bubble: focusBubble,
                stepMode,
                onOpenDrawer: () => setChatDrawerOpen(true),
              },
            },
          ]
        : [];

    return [...cardNodes, ...pinNodes, ...companionNodes];
  }, [
    doc.cards,
    doc.pinTags,
    doc.paperTheme,
    selectedCardId,
    setSelectedCardId,
    activeFocusCard,
    searchMatches,
    stepMode,
    isRunning,
    handoverActive,
    pendingQuestion,
    expandedPinId,
    focusPose,
    isThinking,
    focusBubble,
    setEditingCardId,
    toggleCardDigestion,
    handleOpenSubView,
    handleTogglePin,
    speakText,
    convertPinToNoteCard,
    deletePinTag,
    setChatDrawerOpen,
  ]);

  // Controlled ReactFlow node state with onNodesChange for 60fps 1:1 touch & mouse dragging!
  const [rfNodes, setRfNodes] = useState<Node[]>(derivedNodes);
  useEffect(() => {
    setRfNodes((prev) => {
      const draggingId = draggingNodeIdRef.current;
      if (!draggingId) return derivedNodes;
      const prevDrag = prev.find((n) => n.id === draggingId);
      if (!prevDrag) return derivedNodes;
      return derivedNodes.map((n) =>
        n.id === draggingId ? { ...n, position: prevDrag.position } : n,
      );
    });
  }, [derivedNodes]);

  const onNodesChange: OnNodesChange = useCallback((changes) => {
    setRfNodes((nds) => applyNodeChanges(changes, nds));
  }, []);

  const onNodeDragStart: OnNodeDrag = useCallback((_evt, node) => {
    draggingNodeIdRef.current = node.id;
  }, []);

  const edges: Edge[] = useMemo(() => {
    const byId = new Map(doc.cards.map((c) => [c.id, c]));
    return doc.edges.map((e) => {
      const srcCard = byId.get(e.source);
      const tgtCard = byId.get(e.target);
      const handles = srcCard && tgtCard ? pickBestEdgeHandles(srcCard, tgtCard) : undefined;
      const isSel = e.id === selectedEdgeId;
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: handles?.sourceHandle,
        targetHandle: handles?.targetHandle,
        type: 'smoothstep',
        pathOptions: { borderRadius: 20 },
        label: e.label ?? undefined,
        animated: e.animated || e.highlighted || isSel,
        style: {
          stroke: isSel ? '#f2b84b' : e.highlighted ? '#8ab4f8' : 'rgba(138,180,248,0.48)',
          strokeWidth: isSel ? 3 : e.highlighted ? 2.5 : 1.75,
        },
        labelStyle: {
          fill: doc.paperTheme === 'light' ? '#365899' : '#d3e3fd',
          fontSize: 11,
          fontWeight: 500,
        },
        labelBgPadding: [8, 4] as [number, number],
        labelBgBorderRadius: 999,
        labelBgStyle: {
          fill: doc.paperTheme === 'light' ? '#faf9f6' : '#1e1f20',
          fillOpacity: 0.92,
        },
      };
    });
  }, [doc.edges, doc.cards, doc.paperTheme, selectedEdgeId]);

  const onNodeDragStop: OnNodeDrag = useCallback(
    (_evt, node) => {
      draggingNodeIdRef.current = null;
      if (node.type === 'pinTag') {
        const pinId = node.id.replace(/^pin-node-/, '');
        mutateDocument((d) => ({
          ...d,
          pinTags: (d.pinTags ?? []).map((p) =>
            p.id === pinId
              ? { ...p, x: Math.round(node.position.x), y: Math.round(node.position.y) }
              : p,
          ),
        }));
        return;
      }

      mutateDocument((d) => ({
        ...d,
        cards: d.cards.map((c) =>
          c.id === node.id
            ? { ...c, x: Math.round(node.position.x), y: Math.round(node.position.y) }
            : c,
        ),
      }));
    },
    [mutateDocument],
  );

  const resolveCanvasCapture = useCallback(
    (rect: MarqueeRect, bounds: DOMRect) => {
      let left = Math.min(rect.x1, rect.x2);
      let top = Math.min(rect.y1, rect.y2);
      let right = Math.max(rect.x1, rect.x2);
      let bottom = Math.max(rect.y1, rect.y2);
      if (right - left < 16 && bottom - top < 16) {
        left = Math.max(0, left - 90);
        top = Math.max(0, top - 60);
        right = Math.min(bounds.width, right + 90);
        bottom = Math.min(bounds.height, bottom + 60);
      }

      const flowTopLeft = screenToFlowPosition({ x: bounds.left + left, y: bounds.top + top });
      const flowBottomRight = screenToFlowPosition({
        x: bounds.left + right,
        y: bounds.top + bottom,
      });
      const fx1 = Math.min(flowTopLeft.x, flowBottomRight.x);
      const fy1 = Math.min(flowTopLeft.y, flowBottomRight.y);
      const fx2 = Math.max(flowTopLeft.x, flowBottomRight.x);
      const fy2 = Math.max(flowTopLeft.y, flowBottomRight.y);

      const overlapping = doc.cards.filter((c) => {
        const cx2 = c.x + c.width;
        const cy2 = c.y + Math.max(c.height, 140);
        return !(cx2 < fx1 || c.x > fx2 || cy2 < fy1 || c.y > fy2);
      });

      const snapshotDataUrl = captureCanvasRegionPng(
        { x: fx1, y: fy1, w: Math.max(160, fx2 - fx1), h: Math.max(110, fy2 - fy1) },
        overlapping,
        doc.paperTheme,
      );

      const popoverW = Math.min(340, Math.max(260, bounds.width - 24));
      const popoverH = 270;
      return {
        screenX: Math.max(12, Math.min(bounds.width - popoverW - 12, right + 12)),
        screenY: Math.max(12, Math.min(bounds.height - popoverH - 12, top)),
        flowPinX: Math.round(fx2 - 12),
        flowPinY: Math.round(fy1 + 8),
        snapshotDataUrl,
      };
    },
    [doc.cards, doc.paperTheme, screenToFlowPosition],
  );

  const inkStrokes = doc.inkStrokes ?? [];

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full paper-${doc.paperTheme} pattern-${doc.paperPattern} transition-colors duration-300`}
    >
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void addImageFilesToCanvas(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {/* Pro Canvas Studio Floating Toolbar */}
      <div className="no-print absolute top-2.5 left-2.5 right-2.5 z-20 flex flex-wrap items-center justify-between gap-1.5 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container-low)]/95 backdrop-blur-md border border-[var(--md-sys-color-outline-variant)] shadow-lg overflow-x-auto no-scrollbar max-w-full">
          <button
            type="button"
            onClick={() => addTypedCard('note')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90 whitespace-nowrap"
            title="新增笔记/推导卡"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>笔记卡</span>
          </button>
          <button
            type="button"
            onClick={() => addTypedCard('clip')}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs hover:bg-[var(--md-sys-color-surface-container-high)] whitespace-nowrap"
            title="新增文献摘录卡"
          >
            <Link2 className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
            <span className="hidden xl:inline">摘录</span>
          </button>
          <button
            type="button"
            onClick={() => addTypedCard('live')}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs hover:bg-[var(--md-sys-color-surface-container-high)] whitespace-nowrap"
            title="新增自测练习题卡"
          >
            <HelpCircle className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden xl:inline">自测题</span>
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

          <div className="w-px h-4 bg-[var(--md-sys-color-outline-variant)] mx-0.5" />

          <InkAnnotationToolbar
            config={inkConfig}
            onChange={handleInkConfigChange}
            strokeCount={inkStrokes.length}
            onAddText={() => addTypedCard('text')}
            onAddImage={() => imageInputRef.current?.click()}
            onClearAll={() => {
              mutateDocument((d) => ({ ...d, inkStrokes: [] }));
              showToast('已清空画布手写笔迹');
            }}
            paperTheme={doc.paperTheme}
            paperPattern={doc.paperPattern}
            onPaperChange={(pt, pp) => setPaperBackground(pt, pp)}
          />

          <button
            type="button"
            onClick={() => setShowMiniMap((v) => !v)}
            className={`p-1.5 rounded-full transition-colors ${
              showMiniMap
                ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                : 'hover:bg-[var(--md-sys-color-surface-container-high)]'
            }`}
            title="切换画布小地图"
          >
            <MapIcon className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void fitView({ padding: 0.18, duration: 350 })}
            className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)]"
            title="居中适配全部卡片"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              autoLayoutCanvas(undefined, true);
              window.setTimeout(() => void fitView({ padding: 0.18, duration: 350 }), 60);
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs hover:bg-[var(--md-sys-color-surface-container-high)] whitespace-nowrap"
            title="按推导拓扑整理排版"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
            <span className="hidden lg:inline">整理排版</span>
          </button>
        </div>

        {/* Right: Search box + collapsed ⋯ tools menu (框选问 AI / 讲解语音 / 导出) */}
        <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container-low)]/95 backdrop-blur-md border border-[var(--md-sys-color-outline-variant)] shadow-lg">
          <div className="flex relative items-center">
            <Search className="w-3.5 h-3.5 absolute left-2.5 text-[var(--md-sys-color-on-surface-variant)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索卡片..."
              className="w-24 sm:w-28 focus:w-40 transition-all pl-8 pr-6 py-1 rounded-full text-xs bg-[var(--md-sys-color-surface-container)] outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 text-[var(--md-sys-color-on-surface-variant)]"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <StageActionControls stage="canvas" collapsed />
        </div>
      </div>

      {/* Selected Edge Inline Editor Pill */}
      {selectedEdge && (
        <div className="no-print absolute top-14 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl text-xs">
          <span className="text-[var(--md-sys-color-on-surface-variant)]">连线标签：</span>
          <input
            type="text"
            value={selectedEdge.label ?? ''}
            onChange={(e) => {
              const label = e.target.value;
              mutateDocument((d) => ({
                ...d,
                edges: d.edges.map((ed) =>
                  ed.id === selectedEdge.id ? { ...ed, label } : ed,
                ),
              }));
            }}
            placeholder="输入因果关系说明..."
            className="w-36 px-2.5 py-0.5 rounded-full bg-[var(--md-sys-color-surface-container)] outline-none"
          />
          <button
            type="button"
            onClick={() =>
              mutateDocument((d) => ({
                ...d,
                edges: d.edges.map((ed) =>
                  ed.id === selectedEdge.id
                    ? { ...ed, highlighted: !ed.highlighted, animated: !ed.highlighted }
                    : ed,
                ),
              }))
            }
            className={`px-2 py-0.5 rounded-full ${
              selectedEdge.highlighted
                ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                : 'bg-[var(--md-sys-color-surface-container)]'
            }`}
          >
            高亮
          </button>
          <button
            type="button"
            onClick={() => {
              mutateDocument((d) => ({
                ...d,
                edges: d.edges.filter((ed) => ed.id !== selectedEdge.id),
              }));
              setSelectedEdgeId(null);
            }}
            className="p-1 rounded-full text-red-400 hover:bg-red-500/15"
            title="删除连线"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setSelectedEdgeId(null)}
            className="p-1 rounded-full hover:bg-white/10"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <ReactFlow
        nodes={rfNodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStart={onNodeDragStart}
        onNodeDragStop={onNodeDragStop}
        nodeDragThreshold={1}
        onConnect={handleConnect}
        onNodeContextMenu={(_e, node) => {
          if (node.type === 'studyCard') {
            setSelectedCardId(node.id);
          }
        }}
        onEdgeClick={(_e, edge) => setSelectedEdgeId(edge.id)}
        onEdgeContextMenu={(_e, edge) => setSelectedEdgeId(edge.id)}
        onPaneClick={() => {
          setExpandedPinId(null);
          setSelectedEdgeId(null);
          setSelectedCardId(null);
        }}
        onMoveEnd={(_e, vp) => setZoomPct(Math.round(vp.zoom * 100))}
        fitView
        fitViewOptions={{ padding: 0.22 }}
        minZoom={0.35}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
      >
        <Controls
          position="bottom-left"
          className="no-print !bg-[var(--md-sys-color-surface-container-low)] !border-[var(--md-sys-color-outline-variant)] !rounded-2xl overflow-hidden !shadow-lg"
        />
        {showMiniMap && (
          <MiniMap
            position="bottom-right"
            nodeColor="#8ab4f8"
            maskColor="rgba(0,0,0,0.45)"
            className="no-print !bg-[var(--md-sys-color-surface-container-low)] !border !border-[var(--md-sys-color-outline-variant)] !rounded-2xl overflow-hidden !shadow-xl"
          />
        )}
      </ReactFlow>

      {/* Reference-matched Handwriting / Highlighter / 10-Shapes / Ruler / 3-Mode Eraser Layer */}
      {(inkStrokes.length > 0 || inkConfig.activeTool !== 'pointer' || inkConfig.rulerEnabled) && (
        <InkSvgOverlay
          strokes={inkStrokes}
          config={inkConfig}
          ruler={inkConfig.rulerEnabled ? rulerState : null}
          onChangeStrokes={(nextStrokes: InkStroke[]) =>
            mutateDocument((d) => ({ ...d, inkStrokes: nextStrokes }))
          }
          className="z-15"
        />
      )}

      {/* Interactive Straight-Edge Ruler */}
      {inkConfig.rulerEnabled && (
        <CanvasRulerOverlay
          ruler={rulerState}
          onChange={setRulerState}
          onClose={() => setInkConfig((prev) => ({ ...prev, rulerEnabled: false }))}
        />
      )}

      {/* Universal Screenshot Marquee Overlay */}
      <StageMarqueeOverlay
        containerRef={containerRef}
        stageLabel="画布"
        onResolveCapture={resolveCanvasCapture}
        onPinCreated={(id) => setExpandedPinId(id)}
      />

      {stepMode && (
        <div className="pointer-events-none absolute inset-0 spotlight-veil transition-opacity duration-500 z-10" />
      )}

      {!activeFocusCard && (
        <div
          className={`no-print absolute z-20 transition-all duration-500 ${
            stepMode
              ? 'bottom-16 right-3 md:bottom-24 md:right-10'
              : 'bottom-3 right-3 md:bottom-6 md:right-10'
          }`}
        >
          <CompanionAvatar
            pose={focusPose}
            isThinking={isThinking}
            bubble={focusBubble}
            onOpenDrawer={() => setChatDrawerOpen(true)}
            size={stepMode ? 'lg' : 'md'}
          />
        </div>
      )}
    </div>
  );
};

export const CanvasWorkspace: React.FC = () => (
  <ReactFlowProvider>
    <CanvasInner />
  </ReactFlowProvider>
);
