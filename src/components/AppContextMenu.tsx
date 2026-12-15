import React, { useEffect, useRef, useState } from 'react';
import {
  AArrowDown,
  AArrowUp,
  BookOpen,
  BoxSelect,
  CheckCircle2,
  Copy,
  Edit3,
  FilePlus2,
  FileText,
  GitFork,
  LayoutGrid,
  Loader2,
  MessageCircleQuestion,
  MessageSquare,
  Minimize2,
  Pencil,
  Plus,
  Redo2,
  Send,
  Settings,
  Sparkles,
  Trash2,
  Undo2,
  Volume2,
  X,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { StageKind } from '@/types/models';

type ContextTarget =
  | { kind: 'selection'; text: string; cardId: string | null }
  | { kind: 'canvas-card'; cardId: string; title: string; cardKind: string; markdown: string }
  | { kind: 'mindmap-node'; nodeId: string; text: string; isRoot: boolean }
  | { kind: 'slide-block'; blockId: string }
  | { kind: 'slide-frame'; frameIdx: number; title: string; totalFrames: number }
  | { kind: 'source'; sourceId: string; title: string; sourceKind: string }
  | { kind: 'session'; sessionId: string; title: string }
  | { kind: 'notebook'; notebookId: string; title: string }
  | { kind: 'chat-message'; msgId: string; text: string }
  | { kind: 'stage-empty'; stage: Exclude<StageKind, 'none'> }
  | { kind: 'general' };

interface ContextMenuState {
  x: number;
  y: number;
  target: ContextTarget;
}

function findMindmapNodeText(
  node: { id: string; text: string; children: unknown[] },
  targetId: string,
): string | null {
  if (node.id === targetId) return node.text;
  for (const ch of node.children as { id: string; text: string; children: unknown[] }[]) {
    const found = findMindmapNodeText(ch, targetId);
    if (found !== null) return found;
  }
  return null;
}

/**
 * Object-Specific Right-Click Context Menu ("右键分对象设计"):
 * Resolves the exact target object directly under the pointer and renders ONLY the actions
 * designed for that object type — with a clear object header badge and zero clutter.
 */
export const AppContextMenu: React.FC = () => {
  const {
    viewMode,
    activeSessionId,
    doc,
    notebooks,
    chatDrawerOpen,
    docUndoStack,
    docRedoStack,
    setChatDrawerOpen,
    setMarqueeMode,
    setEditingCardId,
    setSelectedCardId,
    setSelectedMindmapNodeId,
    setSelectedSlideBlockId,
    toggleCardDigestion,
    deleteCanvasCard,
    addQuickNoteCard,
    autoLayoutCanvas,
    addMindmapChild,
    deleteMindmapNode,
    mutateDocument,
    undoDocument,
    redoDocument,
    openSession,
    renameSession,
    deleteSession,
    selectNotebook,
    deleteNotebook,
    openMaterialViewer,
    deleteNotebookSource,
    sendConciergePrompt,
    compactNow,
    setSettingsOpen,
    speakText,
    showToast,
    pendingTextAsk,
    openTextAsk,
    closeTextAsk,
    askRegionAndPin,
    sendPrompt,
  } = useAcademyStore();

  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [renamingSession, setRenamingSession] = useState<{
    id: string;
    draft: string;
    x: number;
    y: number;
  } | null>(null);
  const [textQuestion, setTextQuestion] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const activeSession =
    viewMode === 'session'
      ? (doc.sessions ?? []).find((s) => s.id === activeSessionId) ?? null
      : null;
  const activeStage: StageKind = activeSession?.activeStage ?? 'none';

  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      // Preserve native OS copy/paste menu inside editable inputs
      if (target.closest('input, textarea, [contenteditable="true"]')) {
        return;
      }

      e.preventDefault();
      const selectedText = window.getSelection()?.toString().trim() ?? '';
      const cardEl = target.closest<HTMLElement>('[data-ctx-card-id]');
      const mmEl = target.closest<HTMLElement>('[data-ctx-mm-node-id]');
      const slideBlockEl = target.closest<HTMLElement>('[data-ctx-slide-block-id]');
      const slideFrameEl = target.closest<HTMLElement>('[data-ctx-slide-frame-idx]');
      const sourceEl = target.closest<HTMLElement>('[data-ctx-source-id]');
      const sessEl = target.closest<HTMLElement>('[data-ctx-session-id]');
      const nbEl = target.closest<HTMLElement>('[data-ctx-notebook-id]');
      const msgEl = target.closest<HTMLElement>('[data-ctx-msg-id]');

      const cardId = cardEl?.dataset.ctxCardId ?? null;
      const mindmapNodeId = mmEl?.dataset.ctxMmNodeId ?? null;
      const slideBlockId = slideBlockEl?.dataset.ctxSlideBlockId ?? null;
      const slideFrameIdxRaw = slideFrameEl?.dataset.ctxSlideFrameIdx;
      const sourceId = sourceEl?.dataset.ctxSourceId ?? null;
      const sessionId = sessEl?.dataset.ctxSessionId ?? null;
      const notebookId = nbEl?.dataset.ctxNotebookId ?? null;
      const msgId = msgEl?.dataset.ctxMsgId ?? null;

      // Auto-select whichever stage object sits directly under the mouse pointer
      if (cardId) setSelectedCardId(cardId);
      if (mindmapNodeId) setSelectedMindmapNodeId(mindmapNodeId);
      if (slideBlockId) setSelectedSlideBlockId(slideBlockId);

      // Resolve ONE primary target object (strict object-specific menu)
      let resolved: ContextTarget = { kind: 'general' };
      if (selectedText) {
        resolved = { kind: 'selection', text: selectedText, cardId };
      } else if (cardId) {
        const card = doc.cards.find((c) => c.id === cardId);
        resolved = {
          kind: 'canvas-card',
          cardId,
          title: card?.title || '画布卡片',
          cardKind: card?.kind || 'note',
          markdown: card?.markdown || '',
        };
      } else if (mindmapNodeId) {
        const text =
          findMindmapNodeText(doc.mindmap.root, mindmapNodeId) || '思维导图节点';
        resolved = {
          kind: 'mindmap-node',
          nodeId: mindmapNodeId,
          text,
          isRoot: mindmapNodeId === doc.mindmap.root.id,
        };
      } else if (slideBlockId) {
        resolved = { kind: 'slide-block', blockId: slideBlockId };
      } else if (slideFrameIdxRaw !== undefined) {
        const idx = Number(slideFrameIdxRaw);
        const frame = doc.slideDeck.frames[idx];
        resolved = {
          kind: 'slide-frame',
          frameIdx: Number.isFinite(idx) ? idx : 0,
          title: frame?.title || `第 ${idx + 1} 页`,
          totalFrames: doc.slideDeck.frames.length,
        };
      } else if (sourceId) {
        const src = (doc.sources ?? []).find((s) => s.id === sourceId);
        resolved = {
          kind: 'source',
          sourceId,
          title: src?.title || '学习资料',
          sourceKind: src?.kind || 'note',
        };
      } else if (sessionId) {
        const sess = (doc.sessions ?? []).find((s) => s.id === sessionId);
        resolved = {
          kind: 'session',
          sessionId,
          title: sess?.title || '学习会话',
        };
      } else if (notebookId) {
        const nb = notebooks.find((n) => n.id === notebookId);
        resolved = {
          kind: 'notebook',
          notebookId,
          title: nb?.title || '笔记本',
        };
      } else if (msgId) {
        const msgText = msgEl?.dataset.ctxMsgText ?? '';
        resolved = { kind: 'chat-message', msgId, text: msgText };
      } else if (viewMode === 'session' && activeStage !== 'none') {
        resolved = { kind: 'stage-empty', stage: activeStage };
      }

      const menuW = 236;
      const menuH = 290;
      const clampedX = Math.max(8, Math.min(e.clientX, window.innerWidth - menuW - 8));
      const clampedY = Math.max(8, Math.min(e.clientY, window.innerHeight - menuH - 8));

      setConfirmDeleteId(null);
      setMenu({ x: clampedX, y: clampedY, target: resolved });
    };

    const onClose = (e: Event) => {
      if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return;
      if (e.type === 'mousedown' && menuRef.current?.contains(e.target as Node)) return;
      setMenu(null);
    };

    window.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('mousedown', onClose);
    window.addEventListener('keydown', onClose);
    window.addEventListener('scroll', onClose, true);
    return () => {
      window.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('mousedown', onClose);
      window.removeEventListener('keydown', onClose);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [
    doc,
    notebooks,
    viewMode,
    activeStage,
    setSelectedCardId,
    setSelectedMindmapNodeId,
    setSelectedSlideBlockId,
  ]);

  const handleOpenTextAskFromMenu = (text: string, cardId: string | null) => {
    if (!menu || !text) return;
    let flowX: number | undefined;
    let flowY: number | undefined;
    if (cardId) {
      const card = doc.cards.find((c) => c.id === cardId);
      if (card) {
        flowX = card.x + card.width - 40;
        flowY = card.y + 18;
      }
    }
    openTextAsk({
      screenX: Math.max(12, Math.min(menu.x, window.innerWidth - 360)),
      screenY: Math.max(56, Math.min(menu.y, window.innerHeight - 280)),
      selectedText: text,
      stageKind: activeStage,
      flowX,
      flowY,
    });
    setTextQuestion('');
    setMenu(null);
  };

  const handleSubmitTextAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingTextAsk || !textQuestion.trim() || submitting) return;
    setSubmitting(true);
    try {
      const q = textQuestion.trim();
      const sel = pendingTextAsk.selectedText;
      if (pendingTextAsk.stageKind !== 'none' && activeStage !== 'none') {
        const pinX = pendingTextAsk.flowX ?? 260;
        const pinY = pendingTextAsk.flowY ?? 120;
        await askRegionAndPin({
          x: pinX,
          y: pinY,
          question: q,
          askMode: 'text',
          selectedText: sel,
        });
      } else {
        await sendPrompt(`针对以下选中内容：\n> ${sel}\n\n${q}`, false, null);
      }
      closeTextAsk();
      setTextQuestion('');
    } finally {
      setSubmitting(false);
    }
  };

  const adjustSlideBlockFont = (blockId: string, delta: number) => {
    mutateDocument((d) => ({
      ...d,
      slideDeck: {
        ...d.slideDeck,
        frames: d.slideDeck.frames.map((f) => ({
          ...f,
          blocks: f.blocks.map((b) =>
            b.id === blockId
              ? {
                  ...b,
                  fontScale: Math.max(
                    0.65,
                    Math.min(1.8, Number(((b.fontScale ?? 1) + delta).toFixed(2))),
                  ),
                }
              : b,
          ),
        })),
      },
    }));
  };

  const addBlankSlideAfter = (idx: number) => {
    const newId = `frame-${Date.now().toString(36)}`;
    mutateDocument((d) => {
      const next = [...d.slideDeck.frames];
      next.splice(idx + 1, 0, {
        id: newId,
        title: `新页面 ${next.length + 1}`,
        blocks: [
          {
            id: `blk-${Date.now().toString(36)}`,
            x: 96,
            y: 96,
            width: 1728,
            height: 160,
            revealOrder: 0,
            content: { kind: 'text', markdown: `# 新页面 ${next.length + 1}` },
          },
        ],
      });
      return { ...d, slideDeck: { ...d.slideDeck, frames: next } };
    });
    showToast('已插入新幻灯片页');
  };

  const duplicateSlideAt = (idx: number) => {
    mutateDocument((d) => {
      const src = d.slideDeck.frames[idx];
      if (!src) return d;
      const copy = {
        ...src,
        id: `frame-${Date.now().toString(36)}`,
        title: `${src.title} (副本)`,
        blocks: src.blocks.map((b, bi) => ({
          ...b,
          id: `blk-${Date.now().toString(36)}-${bi}`,
        })),
      };
      const next = [...d.slideDeck.frames];
      next.splice(idx + 1, 0, copy);
      return { ...d, slideDeck: { ...d.slideDeck, frames: next } };
    });
    showToast('已复制该幻灯片页');
  };

  const deleteSlideAt = (idx: number) => {
    if (doc.slideDeck.frames.length <= 1) return;
    mutateDocument((d) => ({
      ...d,
      slideDeck: {
        ...d.slideDeck,
        frames: d.slideDeck.frames.filter((_, i) => i !== idx),
      },
    }));
    showToast('已删除该幻灯片页');
  };

  const menuBtnCls =
    'w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-left text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-highest)] transition-colors disabled:opacity-40';

  const renderHeaderBadge = (label: string, subtitle?: string) => (
    <div className="px-3 py-1.5 mb-1 border-b border-[var(--md-sys-color-outline-variant)]/70 flex items-center justify-between gap-2">
      <span className="text-[10.5px] font-semibold text-[var(--md-sys-color-primary)] truncate">
        {label}
      </span>
      {subtitle && (
        <span className="text-[10px] text-[var(--md-sys-color-on-surface-variant)] truncate max-w-[110px]">
          {subtitle}
        </span>
      )}
    </div>
  );

  const renderMenuBody = (t: ContextTarget) => {
    switch (t.kind) {
      case 'selection':
        return (
          <>
            {renderHeaderBadge('选中文本', `${t.text.length} 字`)}
            <button
              type="button"
              onClick={() => handleOpenTextAskFromMenu(t.text, t.cardId)}
              className={menuBtnCls}
            >
              <MessageCircleQuestion className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
              <span className="font-medium text-[var(--md-sys-color-primary)]">问小鲸鱼</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(t.text);
                showToast('已复制选中内容');
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />
              <span>复制选中文字</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void speakText(t.text);
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <Volume2 className="w-3.5 h-3.5 opacity-80 shrink-0" />
              <span>语音朗读</span>
            </button>
          </>
        );

      case 'canvas-card':
        return (
          <>
            {renderHeaderBadge(
              t.cardKind === 'image'
                ? '画布图片'
                : t.cardKind === 'text'
                  ? '自由文本'
                  : '画布笔记卡',
              t.title,
            )}
            <button
              type="button"
              onClick={() => {
                setEditingCardId(t.cardId);
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <Edit3 className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
              <span>编辑内容</span>
            </button>
            <button
              type="button"
              onClick={() => {
                toggleCardDigestion(t.cardId);
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-[var(--md-sys-color-mastery)] shrink-0" />
              <span>切换消化度（初稿 / 已内化）</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setChatDrawerOpen(true);
                void sendPrompt(`请围绕画布卡片「${t.title}」(${t.cardId}) 为我进一步深入讲解与举例。`, false, null);
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />
              <span>让小鲸鱼精讲此卡片</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(`# ${t.title}\n\n${t.markdown}`);
                showToast('已复制卡片 Markdown');
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />
              <span>复制 Markdown</span>
            </button>
            <div className="my-1 border-t border-[var(--md-sys-color-outline-variant)]" />
            <button
              type="button"
              onClick={() => {
                deleteCanvasCard(t.cardId);
                setMenu(null);
              }}
              className={`${menuBtnCls} !text-red-300 hover:!bg-red-500/15`}
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>删除此卡片</span>
            </button>
          </>
        );

      case 'mindmap-node':
        return (
          <>
            {renderHeaderBadge('思维导图节点', t.text)}
            <button
              type="button"
              onClick={() => {
                addMindmapChild(t.nodeId);
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <GitFork className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
              <span>添加子节点</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setChatDrawerOpen(true);
                void sendPrompt(`请围绕思维导图节点「${t.text}」展开细化讲解并按需补充下级子节点。`, false, null);
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />
              <span>让 AI 展开讲解此节点</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(t.text);
                showToast('已复制节点标题');
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />
              <span>复制节点文本</span>
            </button>
            {!t.isRoot && (
              <>
                <div className="my-1 border-t border-[var(--md-sys-color-outline-variant)]" />
                <button
                  type="button"
                  onClick={() => {
                    deleteMindmapNode(t.nodeId);
                    setMenu(null);
                  }}
                  className={`${menuBtnCls} !text-red-300 hover:!bg-red-500/15`}
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>删除此节点</span>
                </button>
              </>
            )}
          </>
        );

      case 'slide-block':
        return (
          <>
            {renderHeaderBadge('Slide 内容块', t.blockId)}
            <button
              type="button"
              onClick={() => {
                adjustSlideBlockFont(t.blockId, 0.12);
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <AArrowUp className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
              <span>放大块内字号</span>
            </button>
            <button
              type="button"
              onClick={() => {
                adjustSlideBlockFont(t.blockId, -0.12);
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <AArrowDown className="w-3.5 h-3.5 opacity-80 shrink-0" />
              <span>缩小块内字号</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setChatDrawerOpen(true);
                void sendPrompt(`请优化或详细讲解当前 Slide 中的内容块 \`${t.blockId}\`。`, false, null);
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />
              <span>让 AI 优化 / 讲解此块</span>
            </button>
            <div className="my-1 border-t border-[var(--md-sys-color-outline-variant)]" />
            <button
              type="button"
              onClick={() => {
                mutateDocument((d) => ({
                  ...d,
                  slideDeck: {
                    ...d.slideDeck,
                    frames: d.slideDeck.frames.map((f) => ({
                      ...f,
                      blocks: f.blocks.filter((b) => b.id !== t.blockId),
                    })),
                  },
                }));
                setSelectedSlideBlockId(null);
                showToast('已删除此 Slide 内容块');
                setMenu(null);
              }}
              className={`${menuBtnCls} !text-red-300 hover:!bg-red-500/15`}
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>删除此内容块</span>
            </button>
          </>
        );

      case 'slide-frame':
        return (
          <>
            {renderHeaderBadge(`Slide 第 ${t.frameIdx + 1} 页`, t.title)}
            <button
              type="button"
              onClick={() => {
                addBlankSlideAfter(t.frameIdx);
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <FilePlus2 className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
              <span>在下方新建空白页</span>
            </button>
            <button
              type="button"
              onClick={() => {
                duplicateSlideAt(t.frameIdx);
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />
              <span>复制当前页</span>
            </button>
            {t.totalFrames > 1 && (
              <>
                <div className="my-1 border-t border-[var(--md-sys-color-outline-variant)]" />
                <button
                  type="button"
                  onClick={() => {
                    deleteSlideAt(t.frameIdx);
                    setMenu(null);
                  }}
                  className={`${menuBtnCls} !text-red-300 hover:!bg-red-500/15`}
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>删除此页</span>
                </button>
              </>
            )}
          </>
        );

      case 'source':
        return (
          <>
            {renderHeaderBadge(`学习资料 · ${t.sourceKind.toUpperCase()}`, t.title)}
            <button
              type="button"
              onClick={() => {
                openMaterialViewer(t.sourceId);
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <FileText className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
              <span>应用内打开阅读与批注</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void sendConciergePrompt(
                  `请基于学习资料《${t.title}》（sourceId: ${t.sourceId}），为我布置一个专门的学习会话进行精读与笔记整理。`,
                );
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />
              <span>让教务处布置精读会话</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(t.title);
                showToast('已复制资料名称');
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />
              <span>复制文件名</span>
            </button>
            <div className="my-1 border-t border-[var(--md-sys-color-outline-variant)]" />
            <button
              type="button"
              onClick={() => {
                deleteNotebookSource(t.sourceId);
                showToast(`已移除资料「${t.title}」`);
                setMenu(null);
              }}
              className={`${menuBtnCls} !text-red-300 hover:!bg-red-500/15`}
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>移除此学习资料</span>
            </button>
          </>
        );

      case 'session':
        return (
          <>
            {renderHeaderBadge('学习会话', t.title)}
            <button
              type="button"
              onClick={() => {
                void openSession(t.sessionId);
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <MessageSquare className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
              <span>打开此会话</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setRenamingSession({
                  id: t.sessionId,
                  draft: t.title,
                  x: Math.max(12, Math.min(menu?.x ?? 100, window.innerWidth - 300)),
                  y: Math.max(56, Math.min(menu?.y ?? 100, window.innerHeight - 160)),
                });
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <Pencil className="w-3.5 h-3.5 opacity-80 shrink-0" />
              <span>重命名会话</span>
            </button>
            <div className="my-1 border-t border-[var(--md-sys-color-outline-variant)]" />
            <button
              type="button"
              onClick={() => {
                deleteSession(t.sessionId);
                setMenu(null);
              }}
              className={`${menuBtnCls} !text-red-300 hover:!bg-red-500/15`}
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>删除此会话</span>
            </button>
          </>
        );

      case 'notebook':
        return (
          <>
            {renderHeaderBadge('笔记本', t.title)}
            <button
              type="button"
              onClick={() => {
                void selectNotebook(t.notebookId);
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <BookOpen className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
              <span>打开笔记本主页</span>
            </button>
            <div className="my-1 border-t border-[var(--md-sys-color-outline-variant)]" />
            {confirmDeleteId === t.notebookId ? (
              <button
                type="button"
                onClick={() => {
                  void deleteNotebook(t.notebookId);
                  setConfirmDeleteId(null);
                  setMenu(null);
                }}
                className={`${menuBtnCls} !bg-red-500/20 !text-red-200 font-medium`}
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>再次点击确认删除</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteId(t.notebookId)}
                className={`${menuBtnCls} !text-red-300 hover:!bg-red-500/15`}
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>删除此笔记本</span>
              </button>
            )}
          </>
        );

      case 'chat-message':
        return (
          <>
            {renderHeaderBadge('对话消息')}
            <button
              type="button"
              disabled={!t.text}
              onClick={() => {
                void navigator.clipboard?.writeText(t.text);
                showToast('已复制消息文本');
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <Copy className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
              <span>复制完整消息</span>
            </button>
            <button
              type="button"
              disabled={!t.text}
              onClick={() => {
                void speakText(t.text);
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <Volume2 className="w-3.5 h-3.5 opacity-80 shrink-0" />
              <span>语音朗读 (TTS)</span>
            </button>
          </>
        );

      case 'stage-empty':
        return (
          <>
            {renderHeaderBadge(
              t.stage === 'canvas'
                ? '画布空白处'
                : t.stage === 'mindmap'
                  ? '思维导图空白处'
                  : t.stage === 'slide'
                    ? 'Slide 舞台空白处'
                    : '教学舞台',
            )}
            <button
              type="button"
              onClick={() => {
                setMarqueeMode(true);
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <BoxSelect className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />
              <span>框选截图问 AI</span>
            </button>
            {t.stage === 'canvas' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    addQuickNoteCard();
                    setMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <Plus className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
                  <span>新建笔记卡</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    autoLayoutCanvas(undefined, true);
                    setMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <LayoutGrid className="w-3.5 h-3.5 opacity-80 shrink-0" />
                  <span>整理画布排版</span>
                </button>
                <button
                  type="button"
                  disabled={docUndoStack.length === 0}
                  onClick={() => {
                    undoDocument();
                    setMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <Undo2 className="w-3.5 h-3.5 opacity-80 shrink-0" />
                  <span>撤销 (Undo)</span>
                </button>
                <button
                  type="button"
                  disabled={docRedoStack.length === 0}
                  onClick={() => {
                    redoDocument();
                    setMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <Redo2 className="w-3.5 h-3.5 opacity-80 shrink-0" />
                  <span>重做 (Redo)</span>
                </button>
              </>
            )}
            {t.stage === 'slide' && (
              <button
                type="button"
                onClick={() => {
                  addBlankSlideAfter(doc.slideDeck.frames.length - 1);
                  setMenu(null);
                }}
                className={menuBtnCls}
              >
                <FilePlus2 className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
                <span>新建幻灯片页</span>
              </button>
            )}
            <div className="my-1 border-t border-[var(--md-sys-color-outline-variant)]" />
            <button
              type="button"
              onClick={() => {
                setChatDrawerOpen(!chatDrawerOpen);
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <MessageSquare className="w-3.5 h-3.5 opacity-80 shrink-0" />
              <span>{chatDrawerOpen ? '收起对话抽屉' : '展开对话抽屉'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void compactNow();
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <Minimize2 className="w-3.5 h-3.5 opacity-80 shrink-0" />
              <span>压缩当前会话上下文</span>
            </button>
          </>
        );

      default:
        return (
          <>
            {renderHeaderBadge('工作区')}
            {viewMode === 'session' && (
              <button
                type="button"
                onClick={() => {
                  void compactNow();
                  setMenu(null);
                }}
                className={menuBtnCls}
              >
                <Minimize2 className="w-3.5 h-3.5 opacity-80 shrink-0" />
                <span>压缩当前会话上下文</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSettingsOpen(true);
                setMenu(null);
              }}
              className={menuBtnCls}
            >
              <Settings className="w-3.5 h-3.5 opacity-80 shrink-0" />
              <span>设置与模型服务</span>
            </button>
          </>
        );
    }
  };

  return (
    <>
      {menu && (
        <div
          ref={menuRef}
          style={{ left: menu.x, top: menu.y }}
          className="no-print fixed z-[90] w-[236px] p-1.5 rounded-2xl bg-[var(--md-sys-color-surface-container-high)]/95 backdrop-blur-md border border-[var(--md-sys-color-outline-variant)] shadow-2xl space-y-0.5"
        >
          {renderMenuBody(menu.target)}
        </div>
      )}

      {/* Inline Rename Session Popover (triggered from Session right-click menu) */}
      {renamingSession && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (renamingSession.draft.trim()) {
              renameSession(renamingSession.id, renamingSession.draft);
            }
            setRenamingSession(null);
          }}
          style={{ left: renamingSession.x, top: renamingSession.y }}
          className="no-print fixed z-[95] w-[280px] p-3 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-primary)]/45 shadow-2xl space-y-2.5"
        >
          <div className="flex items-center justify-between text-xs font-semibold">
            <span>重命名学习会话</span>
            <button
              type="button"
              onClick={() => setRenamingSession(null)}
              className="p-0.5 rounded-full hover:bg-white/10"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <input
            type="text"
            autoFocus
            value={renamingSession.draft}
            onChange={(e) =>
              setRenamingSession((prev) => (prev ? { ...prev, draft: e.target.value } : null))
            }
            className="w-full px-3 py-1.5 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
          />
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setRenamingSession(null)}
              className="px-3 py-1 rounded-full text-xs text-[var(--md-sys-color-on-surface-variant)]"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!renamingSession.draft.trim()}
              className="px-3.5 py-1 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-45"
            >
              保存
            </button>
          </div>
        </form>
      )}

      {/* Selected Text Ask Popover */}
      {pendingTextAsk && (
        <form
          onSubmit={(e) => void handleSubmitTextAsk(e)}
          style={{ left: pendingTextAsk.screenX, top: pendingTextAsk.screenY }}
          className="no-print fixed z-[95] w-[min(350px,calc(100vw-24px))] rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-primary)]/45 shadow-2xl overflow-hidden"
        >
          <div className="px-3.5 py-2.5 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <img src="/sprites/curious.png" alt="whale" className="w-5 h-5 object-contain" />
              <span className="text-xs font-semibold">针对选中文字提问</span>
            </div>
            <button
              type="button"
              onClick={() => closeTextAsk()}
              className="p-1 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="p-3 space-y-2.5">
            <div className="px-2.5 py-1.5 rounded-xl bg-[var(--md-sys-color-surface-container)] text-[11.5px] text-[var(--md-sys-color-on-surface-variant)] max-h-[84px] overflow-y-auto">
              “{pendingTextAsk.selectedText}”
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                autoFocus
                value={textQuestion}
                onChange={(e) => setTextQuestion(e.target.value)}
                placeholder="输入你对这段文字的疑问..."
                className="flex-1 px-3 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
              />
              <button
                type="submit"
                disabled={!textQuestion.trim() || submitting}
                className="p-2 rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-45"
                title="发送提问"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        </form>
      )}
    </>
  );
};
