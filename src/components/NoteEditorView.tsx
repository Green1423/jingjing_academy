import { SafePopoverContent } from '@/components/ui/SafeMenuContent';
import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Bold,
  ChartColumnBig,
  Code2,
  Columns2,
  Copy,
  Eye,
  FileText,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Lightbulb,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Maximize2,
  MoreHorizontal,
  Minimize2,
  NotebookPen,
  Pencil,
  Plus,
  Quote,
  Save,
  Sigma,
  Square,
  Strikethrough,
  Table2,
  Trash2,
  Volume2,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { MAINLINE_THREE_TIER_LOCK_MESSAGE, mainlineHasThreeTierBranches } from '@/utils/mainlineBranchPolicy';
import { compressImageFile } from '@/utils/imageCompress';
import {
  extractMarkdownOutline,
  MarkdownNotePreview,
} from '@/components/MarkdownNotePreview';
import { InlineMath } from '@/components/MathMarkdown';
import { DiagramEdits } from './diagram/DiagramEdits';
import { MarkdownTypographyTools } from './MarkdownTypographyTools';
import { ImageSourceMenu } from './MaterialImagePicker';
import { TableBuilder } from './diagram/TableBuilder';
import { tableMarkdown } from '@/utils/diagram/tableEditing';
import { FlowchartInsertButton } from '@/components/diagram/FlowchartInsertButton';
import { ChartBuilderModal } from '@/components/diagram/ChartBuilderModal';
import { confirmAction } from '@/utils/confirmAction';
import {
  buildFlowchartNodeStatement,
  type FlowchartNodeKind,
} from '@/utils/flowchartCatalog';
import type { ChartSpec } from '@/utils/chartTemplates';
import { diagramInsertionOffset } from '@/utils/diagram/diagramEditing';
import { isFlowchartMermaidSource } from '@/utils/diagram/flowchartSource';
import { serializeChartFence } from '@/utils/chartMarkdown';
import { ensureMarkdownExtension, sanitizeFileBaseName } from '@/utils/fileName';
import {
  detectFenceContext,
  getMarkdownCompletions,
  type MarkdownCompletionItem,
  type MarkdownCompletionResult,
} from '@/utils/markdownCompletions';
import {
  detectFenceLanguage,
  highlightMarkdownToHtml,
} from '@/utils/markdownHighlight';
import {
  computeAutoPair,
  computeBackspacePair,
  computeDeleteLines,
  computeDuplicateLines,
  computeEnterEdit,
  computeInsertLine,
  computeMoveLines,
  computeSelectLine,
  computeSelectWord,
  computeTabIndent,
  computeToggleComment,
  type EditorEditResult,
} from '@/utils/markdownEditorCommands';
import type { MarkdownNote } from '@/types/models';
import { onStageMenuAction } from '@/components/contextmenu/stageMenuBus';
import { copyTextToClipboard } from '@/utils/clipboard';
import { getViewportProfile, useViewportProfile } from '@/hooks/useViewportProfile';
import { registerNoteDraft } from '@/utils/noteDraft';
import { prefersReducedMotion, usePanelPresence } from '@/utils/motion';
import * as Popover from '@radix-ui/react-popover';

type EditorMode = 'edit' | 'split' | 'preview';

interface CompletionPlacement {
  left: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

interface CompletionState extends MarkdownCompletionResult {
  index: number;
  caret: number;
  placement: CompletionPlacement;
}

interface CaretPoint {
  top: number;
  bottom: number;
  left: number;
  height: number;
}

/**
 * Measure the caret with a hidden mirror that copies the textarea's font,
 * wrapping width and padding. Falls back to a monospace estimate if layout
 * metrics are unavailable. Coordinates are relative to the textarea's box.
 */
function measureCaretPoint(textarea: HTMLTextAreaElement, value: string, caret: number): CaretPoint {
  const style = window.getComputedStyle(textarea);
  const lineHeight = Number.parseFloat(style.lineHeight) || 24.3;
  const paddingTop = Number.parseFloat(style.paddingTop) || 0;
  const paddingLeft = Number.parseFloat(style.paddingLeft) || 0;
  const paddingRight = Number.parseFloat(style.paddingRight) || 0;
  const pos = Math.max(0, Math.min(caret, value.length));
  const before = value.slice(0, pos);
  const newline = before.lastIndexOf('\n');
  const lineIndex = (before.match(/\n/g) ?? []).length;
  const column = before.length - newline - 1;
  const charWidth = (Number.parseFloat(style.fontSize) || 13.5) * 0.58;
  const fallback: CaretPoint = {
    top: paddingTop + lineIndex * lineHeight - textarea.scrollTop,
    bottom: paddingTop + (lineIndex + 1) * lineHeight - textarea.scrollTop,
    left: paddingLeft + column * charWidth - textarea.scrollLeft,
    height: lineHeight,
  };
  if (typeof document === 'undefined' || !textarea.isConnected) return fallback;
  let mirror: HTMLDivElement | null = null;
  try {
    mirror = document.createElement('div');
    const copy = [
      'font-family',
      'font-size',
      'font-weight',
      'font-style',
      'font-variant',
      'line-height',
      'letter-spacing',
      'word-spacing',
      'text-transform',
      'text-indent',
      'word-break',
      'overflow-wrap',
      'tab-size',
    ];
    for (const property of copy) mirror.style.setProperty(property, style.getPropertyValue(property));
    mirror.style.position = 'fixed';
    mirror.style.top = '0';
    mirror.style.left = '0';
    mirror.style.visibility = 'hidden';
    mirror.style.pointerEvents = 'none';
    mirror.style.boxSizing = 'content-box';
    mirror.style.padding = '0';
    mirror.style.margin = '0';
    mirror.style.border = '0';
    mirror.style.width = `${Math.max(0, textarea.clientWidth - paddingLeft - paddingRight)}px`;
    mirror.style.height = 'auto';
    mirror.style.whiteSpace = 'pre-wrap';
    mirror.style.overflowWrap = style.overflowWrap || 'break-word';
    mirror.appendChild(document.createTextNode(value.slice(0, pos)));
    const marker = document.createElement('span');
    marker.textContent = value.slice(pos) || '\u200b';
    mirror.appendChild(marker);
    document.body.appendChild(mirror);
    const top = paddingTop + marker.offsetTop - textarea.scrollTop;
    const left = paddingLeft + marker.offsetLeft - textarea.scrollLeft;
    const height = marker.offsetHeight || lineHeight;
    return { top, bottom: top + height, left, height };
  } catch {
    return fallback;
  } finally {
    mirror?.remove();
  }
}

function computeCompletionPlacement(
  wrapper: HTMLElement,
  textarea: HTMLTextAreaElement,
  value: string,
  caret: number,
): CompletionPlacement {
  const width = wrapper.clientWidth;
  const height = wrapper.clientHeight;
  const point = measureCaretPoint(textarea, value, caret);
  const popupWidth = Math.min(320, Math.max(160, width - 16));
  const left = Math.max(8, Math.min(point.left - 4, Math.max(8, width - popupWidth - 8)));
  const gap = 4;
  const spaceBelow = height - point.bottom - gap;
  const spaceAbove = point.top - gap;
  const preferredHeight = 288;
  if (spaceBelow >= 160 || spaceBelow >= spaceAbove) {
    return {
      left,
      top: Math.max(8, point.bottom + gap),
      maxHeight: Math.max(96, Math.min(preferredHeight, spaceBelow)),
    };
  }
  return {
    left,
    bottom: Math.max(8, height - point.top + gap),
    maxHeight: Math.max(96, Math.min(preferredHeight, spaceAbove)),
  };
}

function normalizeNoteFileName(raw: string, fallback: string): string {
  return ensureMarkdownExtension(sanitizeFileBaseName(raw, { fallback, maxLength: 120 }));
}

function ToolButton({
  title,
  onClick,
  children,
  active,
  primary,
  copy,
  disabled = false,
}: {
  title: string;
  onClick: () => void;
  children: React.ReactNode;
  active?: boolean;
  primary?: boolean;
  copy?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      data-primary={primary || undefined}
      data-copy={copy || undefined}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`jj-touch-button jj-press-scale inline-flex items-center justify-center gap-1 rounded-lg px-2 text-jj-11 transition-colors ${
        disabled
          ? 'cursor-not-allowed opacity-45'
          : active
          ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
          : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]'
      }`}
    >
      {children}
    </button>
  );
}

/**
 * Session-owned Markdown note studio. The editor writes through the shared
 * note actions, so file names, content and the session snapshot survive stage
 * switching, restarts and notebook export.
 */
export const NoteEditorView: React.FC = () => {
  const {
    sessions,
    sourceNotes,
    activeNoteId,
    activeSessionId,
    updateSessionNote,
    openCreateModal,
    deleteSessionNote,
    showToast,
    speakText,
    stopSpeaking,
    isTtsSpeaking,
    notebookId,
  } = useAcademyStore(
    useShallow((s) => ({
      sessions: s.doc.sessions,
      sourceNotes: s.doc.notes,
      activeNoteId: s.doc.activeNoteId,
      notebookId: s.doc.id,
      activeSessionId: s.activeSessionId,
      updateSessionNote: s.updateSessionNote,
      openCreateModal: s.openCreateModal,
      deleteSessionNote: s.deleteSessionNote,
      showToast: s.showToast,
      speakText: s.speakText,
      stopSpeaking: s.stopSpeaking,
      isTtsSpeaking: s.isTtsSpeaking,
    })),
  );
  const sessionTitle = useMemo(
    () => sessions?.find((s) => s.id === activeSessionId)?.title,
    [sessions, activeSessionId],
  );
  const { isCompact, isUltraShort } = useViewportProfile();
  const [toolsOpen, setToolsOpen] = useState(false);
  const tools = usePanelPresence(!isCompact || toolsOpen);
  const toolsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!toolsOpen) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Element && !toolsRef.current?.contains(event.target) &&
          !event.target.closest('[role="dialog"],[role="alertdialog"],[role="menu"],[data-diagram-edits]')) setToolsOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      setToolsOpen(false);
      toolsRef.current?.querySelector<HTMLButtonElement>('[data-testid="note-more"]')?.focus();
    };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('keydown', escape);
    };
  }, [toolsOpen]);
  const [headingTarget, setHeadingTarget] = useState<string | null>(null);
  const notes = sourceNotes ?? [];
  const activeNote: MarkdownNote | null =
    notes.find((note) => note.id === activeNoteId) ?? notes[0] ?? null;
  const mainlineLocked = useMemo(
    () => mainlineHasThreeTierBranches({ sessions }, activeSessionId),
    [sessions, activeSessionId],
  );

  const [draft, setDraft] = useState(activeNote?.markdown ?? '');
  const [fileNameDraft, setFileNameDraft] = useState(activeNote?.fileName ?? '');
  const [mode, setMode] = useState<EditorMode>(() => (getViewportProfile().isCompact ? 'edit' : 'split'));
  const [showOutline, setShowOutline] = useState(() => !getViewportProfile().isCompact);
  const outlinePanel = usePanelPresence(showOutline);
  const [zenMode, setZenMode] = useState(false);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'failed'>('saved');
  const saveSeq = useRef(0);
  const saved = saveState === 'saved';
  const [chartBuilderOpen, setChartBuilderOpen] = useState(false);
  const [completion, setCompletionState] = useState<CompletionState | null>(null);
  const completionRef = useRef<CompletionState | null>(null);
  const editorWrapRef = useRef<HTMLDivElement>(null);
  const completionListRef = useRef<HTMLDivElement>(null);
  const composingRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightPreRef = useRef<HTMLPreElement>(null);
  const gutterInnerRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [tableNote, setTableNote] = useState<string>();
  const imageInputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);
  const pendingRef = useRef<{ noteId: string; markdown: string } | null>(null);
  const renameRef = useRef<{ noteId: string; raw: string; original: string } | null>(null);
  const selectionFrame = useRef<number | null>(null);
  const editorEpoch = useRef(0);
  const undoStackRef = useRef<Array<{ text: string; start: number; end: number }>>([]);
  const redoStackRef = useRef<Array<{ text: string; start: number; end: number }>>([]);
  const [cursorPos, setCursorPos] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
  // Live refs prevent async callbacks (e.g. image FileReader) from writing a stale
  // draft through the current textarea or into a note the learner switched away from.
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const activeNoteIdRef = useRef<string | null>(activeNote?.id ?? null);
  const setMarkdownRef = useRef<(next: string) => void>(() => {});

  const updateCompletion = useCallback((next: CompletionState | null) => {
    completionRef.current = next;
    setCompletionState(next);
  }, []);
  const dismissCompletion = useCallback(() => {
    updateCompletion(null);
  }, [updateCompletion]);

  const persist = useCallback(async (
    noteId: string,
    patch: Partial<Pick<MarkdownNote, 'fileName' | 'markdown'>>,
    successMessage?: string,
  ) => {
    const live = useAcademyStore.getState();
    if (live.doc.id !== notebookId || live.activeSessionId !== activeSessionId) return;
    const seq = ++saveSeq.current;
    setSaveState('saving');
    const ok = await updateSessionNote(noteId, patch).catch(() => false);
    if (seq !== saveSeq.current || activeNoteIdRef.current !== noteId || pendingRef.current) return;
    setSaveState(ok ? 'saved' : 'failed');
    if (ok && successMessage) showToast(successMessage);
  }, [notebookId, activeSessionId, updateSessionNote, showToast]);

  const flushPending = useCallback((explicit = false, includeRename = true) => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    const pending = pendingRef.current;
    pendingRef.current = null;
    const rename = includeRename ? renameRef.current : null;
    if (includeRename) renameRef.current = null;
    const id = pending?.noteId ?? rename?.noteId ?? (explicit ? activeNoteIdRef.current : null);
    if (!id) return;
    const patch: Partial<Pick<MarkdownNote, 'fileName' | 'markdown'>> = {};
    if (pending || explicit) patch.markdown = pending?.markdown ?? draftRef.current;
    if (rename && rename.noteId === id) {
      const next = normalizeNoteFileName(rename.raw, rename.original);
      setFileNameDraft(next);
      if (next !== rename.original) patch.fileName = next;
    }
    if (patch.fileName === undefined && patch.markdown === undefined) return;
    void persist(id, patch, patch.fileName ? `已重命名为「${patch.fileName}」`
      : explicit ? 'Markdown 笔记已保存' : undefined);
  }, [persist]);

  React.useLayoutEffect(() => {
    const flush = () => flushPending();
    const unregister = registerNoteDraft(flush);
    window.addEventListener('pagehide', flush);
    return () => {
      unregister();
      window.removeEventListener('pagehide', flush);
      flush();
      saveSeq.current++;
      activeNoteIdRef.current = null;
    };
  }, [flushPending]);

  React.useLayoutEffect(() => {
    flushPending();
    activeNoteIdRef.current = activeNote?.id ?? null;
    saveSeq.current++;
    undoStackRef.current = [];
    redoStackRef.current = [];
    composingRef.current = false;
    setCursorPos({ line: 1, col: 1 });
    setChartBuilderOpen(false);
    setTableNote(undefined);
    setHeadingTarget(null);
    setToolsOpen(false);
    dismissCompletion();
    setDraft(activeNote?.markdown ?? '');
    setFileNameDraft(activeNote?.fileName ?? '');
    setSaveState('saved');
    return () => {
      editorEpoch.current++;
      if (selectionFrame.current !== null) window.cancelAnimationFrame(selectionFrame.current);
      selectionFrame.current = null;
    };
  }, [notebookId, activeSessionId, activeNote?.id, flushPending, dismissCompletion]);

  useEffect(() => {
    setShowOutline(!isCompact);
    setToolsOpen(false);
    if (isCompact) setMode((mode) => mode === 'split' ? 'edit' : mode);
  }, [isCompact]);

  useEffect(() => {
    if (!headingTarget || mode === 'edit') return;
    const el = previewRef.current?.querySelector<HTMLElement>(`#${CSS.escape(headingTarget)}`);
    el?.scrollIntoView({ behavior: prefersReducedMotion() ? 'instant' : 'smooth', block: 'start' });
    setHeadingTarget(null);
  }, [headingTarget, mode]);

  // AI tools (markdown_note_upsert) / other windows can replace the active
  // note while it is still open; adopt that content unless local edits are
  // waiting to be saved.
  useEffect(() => {
    const incoming = activeNote?.markdown ?? '';
    if (pendingRef.current || !saved || incoming === draft) return;
    undoStackRef.current = [];
    redoStackRef.current = [];
    setDraft(incoming);
    dismissCompletion();
  }, [activeNote?.markdown, saved, draft, dismissCompletion]);

  useEffect(() => {
    if (!zenMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !completionRef.current && !toolsOpen && !(isCompact && showOutline)) setZenMode(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zenMode, toolsOpen, isCompact, showOutline]);

  useEffect(() => {
    if (!renameRef.current) setFileNameDraft(activeNote?.fileName ?? '');
  }, [activeNote?.fileName]);

  const completionOpen = completion !== null;
  useEffect(() => {
    if (!completionOpen) return;
    const closeOnResize = () => dismissCompletion();
    window.addEventListener('resize', closeOnResize);
    return () => window.removeEventListener('resize', closeOnResize);
  }, [completionOpen, dismissCompletion]);

  useEffect(() => {
    if (!completion) return;
    const active = completionListRef.current?.children.item(completion.index) as HTMLElement | undefined;
    active?.scrollIntoView?.({ block: 'nearest' });
  }, [completion]);

  // Keep the textarea urgent while outline Markdown parsing and the full
  // preview (including KaTeX/diagrams) render from the latest deferred value.
  const deferredDraft = useDeferredValue(draft);
  const outline = useMemo(() => outlinePanel.mounted ? extractMarkdownOutline(deferredDraft) : [], [outlinePanel.mounted, deferredDraft]);
  const previewOnly = mode === 'preview';
  const highlightedHtml = useMemo(() => previewOnly ? '' : highlightMarkdownToHtml(draft), [draft, previewOnly]);
  const charCount = useMemo(() => draft.replace(/\s/g, '').length, [draft]);
  const copyMarkdown = useCallback(() => {
    void copyTextToClipboard(draftRef.current).then((ok) =>
      showToast(ok ? '已复制 Markdown 源码' : '复制失败，请重试'),
    );
  }, [showToast]);
  const totalLines = useMemo(() => (draft.length === 0 ? 1 : draft.split('\n').length), [draft]);

  useEffect(() => {
    if (!activeNote?.id) return;
    return onStageMenuAction((action) => {
      switch (action.type) {
        case 'note:set-mode':
          setMode(action.mode);
          return;
        case 'note:toggle-outline':
          setShowOutline((v) => !v);
          return;
        case 'note:toggle-zen':
          setZenMode((v) => !v);
          return;
        case 'note:copy-markdown':
          copyMarkdown();
          return;
        default:
          return;
      }
    });
  }, [activeNote?.id, copyMarkdown]);

  if (!activeNote) {
    return (
      <div className="h-full min-h-0 flex flex-col items-center justify-center gap-3 bg-[var(--md-sys-color-surface)] text-[var(--md-sys-color-on-surface-variant)]">
        <NotebookPen className="w-8 h-8 text-[var(--md-sys-color-primary)]" />
        <div className="text-sm font-medium">这个会话还没有 Markdown 笔记</div>
        <button
          type="button"
          data-testid="note-empty-new-file"
          disabled={mainlineLocked}
          onClick={() => openCreateModal('note', 'session')}
          title={mainlineLocked ? MAINLINE_THREE_TIER_LOCK_MESSAGE : '新建 Markdown 笔记（需要填写文件名）'}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <Plus className="w-3.5 h-3.5" /> 新建 Markdown 笔记
        </button>
      </div>
    );
  }

  const openCompletionAt = (
    value: string,
    caret: number,
    manual: boolean,
    el: HTMLTextAreaElement,
  ) => {
    const wrap = editorWrapRef.current;
    const result = getMarkdownCompletions(value, caret, { manual });
    if (!wrap || !result || result.items.length === 0) {
      updateCompletion(null);
      return;
    }
    const placement = computeCompletionPlacement(wrap, el, value, caret);
    updateCompletion({ ...result, index: 0, caret, placement });
  };

  const repositionCompletion = (el: HTMLTextAreaElement) => {
    const current = completionRef.current;
    const wrap = editorWrapRef.current;
    if (!current || !wrap) return;
    const placement = computeCompletionPlacement(wrap, el, el.value, current.caret);
    updateCompletion({ ...current, placement });
  };

  const openManualCompletion = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    const caret = el.selectionStart ?? draft.length;
    openCompletionAt(el.value, caret, true, el);
  };

  const setMarkdown = (next: string) => {
    if (mainlineLocked) {
      showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
      return;
    }
    dismissCompletion();
    setDraft(next);
    saveSeq.current++;
    setSaveState('saving');
    pendingRef.current = { noteId: activeNote.id, markdown: next };
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => flushPending(false, false), 450);
  };
  setMarkdownRef.current = setMarkdown;

  const restoreSelection = (apply: () => void) => {
    if (selectionFrame.current !== null) window.cancelAnimationFrame(selectionFrame.current);
    selectionFrame.current = window.requestAnimationFrame(() => {
      selectionFrame.current = null;
      apply();
    });
  };

  const syncCursorInfo = (el: HTMLTextAreaElement) => {
    const pos = el.selectionStart ?? 0;
    const before = el.value.slice(0, pos);
    const line = (before.match(/\n/g) ?? []).length + 1;
    const col = pos - before.lastIndexOf('\n');
    setCursorPos((prev) => (prev.line === line && prev.col === col ? prev : { line, col }));
  };

  const syncEditorScroll = (el: HTMLTextAreaElement) => {
    if (highlightPreRef.current) {
      highlightPreRef.current.scrollTop = el.scrollTop;
      highlightPreRef.current.scrollLeft = el.scrollLeft;
    }
    if (gutterInnerRef.current) {
      gutterInnerRef.current.style.transform = `translateY(${-el.scrollTop}px)`;
    }
  };

  const pushUndoSnapshot = (text: string, start: number, end: number) => {
    const stack = undoStackRef.current;
    if (stack.length > 0 && stack[stack.length - 1].text === text) return;
    stack.push({ text, start, end });
    if (stack.length > 150) stack.shift();
    redoStackRef.current = [];
  };

  const applyEditResult = (el: HTMLTextAreaElement, result: EditorEditResult, recordUndo = true) => {
    if (result.text !== el.value) {
      if (recordUndo) {
        pushUndoSnapshot(el.value, el.selectionStart ?? 0, el.selectionEnd ?? 0);
      }
      setMarkdown(result.text);
    }
    restoreSelection(() => {
      el.focus();
      const max = result.text.length;
      el.setSelectionRange(
        Math.max(0, Math.min(result.selectStart, max)),
        Math.max(0, Math.min(result.selectEnd, max)),
      );
      syncCursorInfo(el);
      syncEditorScroll(el);
    });
  };

  const acceptCompletion = (item: MarkdownCompletionItem) => {
    const current = completionRef.current;
    if (!current) return;
    const start = Math.max(0, Math.min(current.replaceStart, draft.length));
    const end = Math.max(start, Math.min(current.replaceEnd, draft.length));
    const next = draft.slice(0, start) + item.insertText + draft.slice(end);
    const fallback = item.insertText.length;
    const selStart = start + (item.selectStart ?? fallback);
    const selEnd = start + (item.selectEnd ?? item.selectStart ?? fallback);
    dismissCompletion();
    pushUndoSnapshot(draft, start, end);
    setMarkdown(next);
    restoreSelection(() => {
      const area = textareaRef.current;
      if (!area) return;
      area.focus();
      const max = next.length;
      area.setSelectionRange(Math.min(selStart, max), Math.min(Math.max(selEnd, selStart), max));
      syncCursorInfo(area);
    });
  };

  const replaceSelection = (
    build: (selected: string) => { text: string; selectStart: number; selectEnd: number },
  ) => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? start;
    const selected = draft.slice(start, end);
    pushUndoSnapshot(draft, start, end);
    const built = build(selected);
    const next = draft.slice(0, start) + built.text + draft.slice(end);
    setMarkdown(next);
    restoreSelection(() => {
      el.focus();
      el.setSelectionRange(start + built.selectStart, start + built.selectEnd);
    });
  };

  const wrapSelection = (before: string, after: string, placeholder: string) => {
    replaceSelection((selected) => {
      const body = selected || placeholder;
      return {
        text: before + body + after,
        selectStart: before.length,
        selectEnd: before.length + body.length,
      };
    });
  };

  const transformLines = (transform: (line: string, index: number) => string) => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? start;
    const lineStart = draft.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
    const nextBreak = draft.indexOf('\n', end);
    const lineEnd = nextBreak < 0 ? draft.length : nextBreak;
    const block = draft.slice(lineStart, lineEnd);
    pushUndoSnapshot(draft, start, end);
    const nextBlock = block.split('\n').map(transform).join('\n');
    const next = draft.slice(0, lineStart) + nextBlock + draft.slice(lineEnd);
    setMarkdown(next);
    restoreSelection(() => {
      el.focus();
      el.setSelectionRange(lineStart, lineStart + nextBlock.length);
    });
  };

  const insertBlock = (block: string, offset?: number) => {
    const el = textareaRef.current;
    if (!el) return;
    const start = offset ?? el.selectionStart ?? draft.length;
    const end = offset ?? el.selectionEnd ?? start;
    const before = draft.slice(0, start);
    const after = draft.slice(end);
    const lead = before.length === 0 || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const trail = after.length === 0 || after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
    pushUndoSnapshot(draft, el.selectionStart, el.selectionEnd);
    const next = before + lead + block + trail + after;
    setMarkdown(next);
    const cursor = before.length + lead.length + block.length;
    restoreSelection(() => {
      el.focus();
      el.setSelectionRange(cursor, cursor);
    });
  };

  const insertDiagram = (block: string) => {
    const caret = textareaRef.current?.selectionStart ?? draft.length;
    insertBlock(block, diagramInsertionOffset(draft, caret));
  };

  /**
   * Flowchart insertion is context-aware: outside a flowchart fence we insert
   * a complete, definitions-first starter block; inside one (caret after the
   * opening fence and before the closing fence) we insert only one fresh
   * node-definition statement, leaving the surrounding diagram intact.
   */
  const insertFlowchartNode = (kind?: FlowchartNodeKind) => {
    const el = textareaRef.current;
    if (!el) return false;
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? start;
    const fence = detectFenceContext(draft, start);
    if (!fence || fence.kind !== 'mermaid') return false;
    const source = draft.slice(fence.contentStart, fence.contentEnd);
    if (!isFlowchartMermaidSource(source) || end > fence.contentEnd) return false;
    if (!kind) return true;
    const statement = buildFlowchartNodeStatement(kind, source);
    const lineStart = draft.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
    const lineBreak = draft.indexOf('\n', start);
    const lineEnd = lineBreak < 0 ? draft.length : lineBreak;
    const line = draft.slice(lineStart, lineEnd);
    const indent = /^[ \t]*/.exec(line)?.[0] || '    ';
    // A caret inside a label or link must not split its definition.
    const at = start === end && line.trim() ? lineEnd : start;
    const prefix = at === lineEnd && line.trim() ? '\n' + indent : '';
    const insertion = prefix + statement;
    pushUndoSnapshot(draft, start, end);
    setMarkdown(draft.slice(0, at) + insertion + draft.slice(Math.max(end, at)));
    const cursor = at + insertion.length;
    restoreSelection(() => {
      el.focus();
      el.setSelectionRange(cursor, cursor);
    });
    return true;
  };

  const insertChartSpec = (spec: ChartSpec) => {
    insertDiagram(serializeChartFence(spec));
    setChartBuilderOpen(false);
  };

  const applyHeading = (level: number) =>
    transformLines((line) => {
      const indent = line.match(/^\s*/)?.[0] ?? '';
      const body = line.slice(indent.length).replace(/^#{1,6}\s+/, '');
      return `${indent}${'#'.repeat(level)} ${body || '标题'}`;
    });

  const toggleLinePrefix = (prefix: string) =>
    transformLines((line, index) => {
      const already = line.startsWith(prefix);
      if (already) return line.slice(prefix.length);
      const stripped = line.replace(/^(\s*)(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?(?:>\s+)?/, '$1');
      return prefix.includes('1. ') ? `${prefix.replace('1.', `${index + 1}.`)}${stripped}` : prefix + stripped;
    });

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const native = e.nativeEvent;
    if (composingRef.current || native.isComposing || native.keyCode === 229) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && (e.code === 'Space' || e.key === ' ' || e.key === 'Spacebar')) {
      e.preventDefault();
      e.stopPropagation();
      const el = e.currentTarget;
      const caret = el.selectionStart ?? draft.length;
      openCompletionAt(el.value, caret, true, el);
      return;
    }
    const open = completionRef.current;
    if (open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        const direction = e.key === 'ArrowDown' ? 1 : -1;
        const index = (open.index + direction + open.items.length) % open.items.length;
        updateCompletion({ ...open, index });
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        native.stopImmediatePropagation();
        dismissCompletion();
        return;
      }
      // Accept completion ONLY with Tab (Enter always inserts a newline with auto-indent).
      if (e.key === 'Tab' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        acceptCompletion(open.items[open.index]);
        return;
      }
      if (e.key === 'Enter') {
        dismissCompletion();
      } else if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
        dismissCompletion();
      }
    }
    const el = e.currentTarget;
    const selStart = el.selectionStart ?? 0;
    const selEnd = el.selectionEnd ?? selStart;

    if (!mainlineLocked && mod && !e.altKey && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      const prev = undoStackRef.current.pop();
      if (prev) {
        e.preventDefault();
        redoStackRef.current.push({ text: el.value, start: selStart, end: selEnd });
        setMarkdown(prev.text);
        restoreSelection(() => {
          el.focus();
          el.setSelectionRange(prev.start, prev.end);
          syncCursorInfo(el);
        });
        return;
      }
    }
    if (!mainlineLocked && mod && !e.altKey && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
      const nextSnap = redoStackRef.current.pop();
      if (nextSnap) {
        e.preventDefault();
        undoStackRef.current.push({ text: el.value, start: selStart, end: selEnd });
        setMarkdown(nextSnap.text);
        restoreSelection(() => {
          el.focus();
          el.setSelectionRange(nextSnap.start, nextSnap.end);
          syncCursorInfo(el);
        });
        return;
      }
    }

    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (!mainlineLocked) flushPending(true);
      return;
    }

    if (mod && e.shiftKey && !e.altKey) {
      const lower = e.key.toLowerCase();
      if (lower === 'p') {
        e.preventDefault();
        setMode((m) => (m === 'edit' ? 'split' : m === 'split' ? 'preview' : 'edit'));
        return;
      }
      if (lower === 'o') {
        e.preventDefault();
        setShowOutline((v) => !v);
        return;
      }
      if (lower === 'f') {
        e.preventDefault();
        setZenMode((v) => !v);
        return;
      }
    }
    if (e.key === 'F11') {
      e.preventDefault();
      setZenMode((v) => !v);
      return;
    }

    if (mainlineLocked) return;

    if (mod && !e.altKey && !e.shiftKey) {
      const lower = e.key.toLowerCase();
      if (lower === 'b') {
        e.preventDefault();
        wrapSelection('**', '**', '粗体文本');
        return;
      }
      if (lower === 'i') {
        e.preventDefault();
        wrapSelection('*', '*', '斜体文本');
        return;
      }
      if (lower === 'k') {
        e.preventDefault();
        wrapSelection('[', '](https://)', '链接文字');
        return;
      }
      if (lower === 'e') {
        e.preventDefault();
        wrapSelection('`', '`', 'code');
        return;
      }
      if (e.key === '1' || e.key === '2' || e.key === '3') {
        e.preventDefault();
        applyHeading(Number(e.key));
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        const fenceLang = detectFenceLanguage(el.value, selStart);
        applyEditResult(el, computeToggleComment(el.value, selStart, selEnd, fenceLang));
        return;
      }
      if (lower === 'd') {
        e.preventDefault();
        applyEditResult(el, computeSelectWord(el.value, selStart, selEnd), false);
        return;
      }
      if (lower === 'l') {
        e.preventDefault();
        applyEditResult(el, computeSelectLine(el.value, selStart, selEnd), false);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        applyEditResult(el, computeInsertLine(el.value, selStart, selEnd, 'below'));
        return;
      }
    }

    if (mod && e.shiftKey && !e.altKey) {
      const lower = e.key.toLowerCase();
      if (lower === 'm') {
        e.preventDefault();
        insertBlock('$$\nE = mc^2\n$$');
        return;
      }
      if (lower === 'k') {
        e.preventDefault();
        applyEditResult(el, computeDeleteLines(el.value, selStart, selEnd));
        return;
      }
      if (lower === 'd') {
        e.preventDefault();
        applyEditResult(el, computeDuplicateLines(el.value, selStart, selEnd));
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        applyEditResult(el, computeInsertLine(el.value, selStart, selEnd, 'above'));
        return;
      }
    }

    if (e.altKey && !mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      if (e.shiftKey) {
        applyEditResult(el, computeDuplicateLines(el.value, selStart, selEnd));
      } else {
        const moved = computeMoveLines(el.value, selStart, selEnd, e.key === 'ArrowUp' ? -1 : 1);
        if (moved) applyEditResult(el, moved);
      }
      return;
    }

    if (e.key === 'Tab' && !mod && !e.altKey) {
      e.preventDefault();
      applyEditResult(el, computeTabIndent(el.value, selStart, selEnd, e.shiftKey));
      return;
    }

    if (e.key === 'Backspace' && !mod && !e.altKey && !e.shiftKey) {
      const pairDel = computeBackspacePair(el.value, selStart, selEnd);
      if (pairDel) {
        e.preventDefault();
        applyEditResult(el, pairDel);
        return;
      }
    }

    if (!mod && !e.altKey && e.key.length === 1) {
      const paired = computeAutoPair(el.value, selStart, selEnd, e.key);
      if (paired) {
        e.preventDefault();
        applyEditResult(el, paired);
        if (['$', '`', '['].includes(e.key) && selStart === selEnd) {
          restoreSelection(() => {
            openCompletionAt(paired.text, paired.selectStart, false, el);
          });
        }
        return;
      }
    }

    if (e.key === 'Enter' && !mod && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      const inFence = detectFenceContext(el.value, selStart) !== null;
      applyEditResult(el, computeEnterEdit(el.value, selStart, selEnd, inFence));
    }
  };

  const insertImageFile = async (file: File | undefined) => {
    if (!file) return;
    const epoch = editorEpoch.current;
    const targetNoteId = activeNote?.id ?? null;
    if (!targetNoteId) return;
    try {
      // Never paste the original camera/photo bytes into Markdown source:
      // downscale/compress first so a large image cannot freeze typing or
      // balloon canvas.json with megabytes of base64.
      const compressed = await compressImageFile(file, file.name || 'note-image.jpg', 1440, 0.86);
      const dataUrl = compressed.dataUrl;
      if (!dataUrl) return;
      if (editorEpoch.current !== epoch || activeNoteIdRef.current !== targetNoteId) {
        showToast('已切换笔记，刚才选择的图片未插入');
        return;
      }
      const el = textareaRef.current;
      const live = draftRef.current;
      const start = Math.max(0, Math.min(el?.selectionStart ?? live.length, live.length));
      const end = Math.max(start, Math.min(el?.selectionEnd ?? start, live.length));
      const alt = file.name.replace(/\.[^.]+$/, '') || '图片';
      const inserted = `![${alt}](${dataUrl})`;
      const next = live.slice(0, start) + inserted + live.slice(end);
      pushUndoSnapshot(live, start, end);
      setMarkdownRef.current(next);
      restoreSelection(() => {
        const area = textareaRef.current;
        if (!area) return;
        area.focus();
        const caret = start + inserted.length;
        area.setSelectionRange(caret, caret);
      });
    } catch (e) {
      showToast(`笔记插图处理失败：${String(e)}`);
    }
  };

  const scrollToHeading = (id: string) => {
    if (mode === 'edit') setMode(isCompact ? 'preview' : 'split');
    if (isCompact) setShowOutline(false);
    setHeadingTarget(id);
  };

  const onDelete = async () => {
    if (mainlineLocked) {
      showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
      return;
    }
    const accepted = await confirmAction({
      title: `删除「${fileNameDraft || activeNote.fileName}」？`,
      description: '此操作不可撤销。',
      confirmLabel: '删除笔记',
    });
    if (!accepted) return;
    const live = useAcademyStore.getState();
    if (activeNoteIdRef.current !== activeNote.id || live.doc.id !== notebookId ||
        live.activeSessionId !== activeSessionId ||
        (live.doc.activeNoteId ?? live.doc.notes?.[0]?.id) !== activeNote.id) return;
    if (mainlineHasThreeTierBranches(live.doc, activeSessionId)) {
      showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
      return;
    }
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    pendingRef.current = null;
    renameRef.current = null;
    deleteSessionNote(activeNote.id);
  };

  const outlineContent = outlinePanel.mounted && (
    <>
      <div className="px-1.5 pb-1.5 text-jj-10 font-semibold uppercase tracking-wide text-[var(--md-sys-color-on-surface-variant)]">
        大纲
      </div>
      <div className="space-y-0.5">
        {outline.map((item) => (
          <button
            key={item.id}
            type="button"
            data-ctx-note-heading-id={item.id}
            data-ctx-note-heading-text={item.text}
            data-ctx-note-heading-note-id={activeNote.id}
            onClick={() => scrollToHeading(item.id)}
            style={{ paddingLeft: `${Math.max(0, item.level - 1) * 8 + 6}px` }}
            className="w-full text-left min-h-9 py-1.5 pr-2 rounded-md text-jj-12 text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] truncate"
            title={item.text}
          >
            <InlineMath text={item.displayText ?? item.text} />
          </button>
        ))}
      </div>
      {!outline.length && (
        <p className="px-2 py-3 text-xs leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
          暂无标题。用 # 和空格添加标题。
        </p>
      )}
    </>
  );

  return (
    <div
      data-ultra-short={isUltraShort}
      className={`${
        zenMode ? 'fixed inset-0 z-50' : 'w-full h-full min-h-0 min-w-0'
      } flex flex-col bg-[var(--md-sys-color-surface)] overflow-hidden`}
    >
      <div
        onClickCapture={() => dismissCompletion()}
        className="jj-note-header shrink-0 flex flex-wrap items-center gap-1.5 md:gap-2 px-3 md:px-4 py-2 md:py-2.5 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)]"
      >
        <div className="flex items-center gap-2 min-w-0 flex-1 max-sm:basis-full">
          <NotebookPen className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0" />
          {mainlineLocked && (
            <span title={MAINLINE_THREE_TIER_LOCK_MESSAGE} className="shrink-0 rounded-full bg-[var(--md-sys-color-surface-container-high)] px-2 py-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              主线只读
            </span>
          )}
          <input
            value={fileNameDraft}
            readOnly={mainlineLocked}
            aria-readonly={mainlineLocked}
            onChange={(e) => {
              const raw = e.target.value;
              renameRef.current = { noteId: activeNote.id, raw, original: activeNote.fileName };
              setFileNameDraft(raw);
            }}
            onBlur={() => { if (renameRef.current) flushPending(); }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                if (!mainlineLocked) flushPending(true);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            aria-label="Markdown 文件名"
            className="min-w-0 flex-1 max-w-[420px] bg-transparent outline-none text-jj-13-5 font-semibold text-[var(--md-sys-color-on-surface)] border-b border-transparent focus:border-[var(--md-sys-color-primary)]"
          />
          <span role="status" className={`text-jj-10-5 shrink-0 ${saveState === 'failed' ? 'text-[var(--md-sys-color-error)]' : 'text-[var(--md-sys-color-on-surface-variant)]'}`}>
            {saved ? '已保存' : saveState === 'saving' ? '保存中…' : '保存失败'}
          </span>
          {sessionTitle && (
            <span className="hidden lg:inline text-jj-10 text-[var(--md-sys-color-on-surface-variant)] truncate max-w-[180px]">
              <InlineMath text={sessionTitle} />
            </span>
          )}
        </div>
        <div className="flex items-center gap-0.5 max-sm:w-full max-sm:justify-between">
          <ToolButton title="仅编辑源码" onClick={() => setMode('edit')} active={mode === 'edit'}>
            <Pencil className="w-3.5 h-3.5" />
          </ToolButton>
          <ToolButton title="分屏编辑与预览" onClick={() => setMode('split')} active={mode === 'split'}>
            <Columns2 className="w-3.5 h-3.5" />
          </ToolButton>
          <ToolButton title="仅预览" onClick={() => setMode('preview')} active={mode === 'preview'}>
            <Eye className="w-3.5 h-3.5" />
          </ToolButton>
          <span className="w-px h-4 mx-1 bg-[var(--md-sys-color-outline-variant)]" />
          {isCompact ? (
            <Popover.Root open={showOutline} onOpenChange={setShowOutline}>
              <Popover.Trigger asChild>
                <button type="button" title="切换大纲" aria-label="切换大纲" aria-pressed={showOutline}
                  className="jj-press-scale inline-flex items-center gap-1 rounded-lg px-2 text-xs text-[var(--md-sys-color-on-surface-variant)] data-[state=open]:bg-[var(--md-sys-color-primary-container)] data-[state=open]:text-[var(--md-sys-color-on-primary-container)]">
                  <FileText className="size-4" />大纲
                </button>
              </Popover.Trigger>
              <Popover.Portal>
                <SafePopoverContent data-slot="popover-content" aria-label="笔记大纲" sideOffset={6}
                  className="z-[70] w-64 max-w-[calc(100vw-1.5rem)] max-h-[min(55dvh,var(--radix-popover-content-available-height))] overflow-y-auto overscroll-contain rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] p-2 shadow-xl">
                  {outlineContent}
                </SafePopoverContent>
              </Popover.Portal>
            </Popover.Root>
          ) : (
            <ToolButton title="切换大纲" onClick={() => setShowOutline((v) => !v)} active={showOutline}>
              <FileText className="w-3.5 h-3.5" />
              <span>大纲</span>
            </ToolButton>
          )}
          <ToolButton
            title={saveState === 'failed' ? '重试保存（Ctrl+S）' : '保存（Ctrl+S）'}
            disabled={mainlineLocked}
            onClick={() => flushPending(true)}
          >
            <Save className="w-3.5 h-3.5" />
          </ToolButton>
          <ToolButton
            title={isTtsSpeaking ? '停止朗读' : '朗读当前 Markdown 笔记'}
            active={isTtsSpeaking}
            onClick={() => {
              if (isTtsSpeaking) {
                stopSpeaking();
                return;
              }
              flushPending();
              const text = draft.trim();
              if (!text) {
                showToast('当前笔记为空，无法朗读');
                return;
              }
              void speakText(text);
            }}
          >
            {isTtsSpeaking ? (
              <Square className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
          </ToolButton>
          <ToolButton
            active={zenMode}
            title={zenMode ? '退出专注模式' : '专注 / 全屏编辑'}
            onClick={() => setZenMode((v) => !v)}
          >
            {zenMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </ToolButton>
        </div>
      </div>

      <div
        onClickCapture={() => dismissCompletion()}
        ref={toolsRef}
        role="group"
        aria-label="笔记编辑工具"
        data-folded={!tools.mounted}
        data-tools-state={!isCompact || toolsOpen ? 'open' : 'closed'}
        data-preview={previewOnly}
        className="jj-note-toolbar shrink-0 flex flex-wrap items-center gap-0.5 px-2.5 md:px-4 py-1 md:py-1.5 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]"
      >
        <ToolButton primary title="一级标题" disabled={mainlineLocked} onClick={() => applyHeading(1)}>
          <Heading1 className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton title="二级标题" disabled={mainlineLocked} onClick={() => applyHeading(2)}>
          <Heading2 className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton title="三级标题" disabled={mainlineLocked} onClick={() => applyHeading(3)}>
          <Heading3 className="w-3.5 h-3.5" />
        </ToolButton>
        <span className="w-px h-4 mx-1 bg-[var(--md-sys-color-outline-variant)]" />
        <ToolButton primary title="粗体（Ctrl+B）" disabled={mainlineLocked} onClick={() => wrapSelection('**', '**', '粗体文本')}>
          <Bold className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton primary title="斜体（Ctrl+I）" disabled={mainlineLocked} onClick={() => wrapSelection('*', '*', '斜体文本')}>
          <Italic className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton title="删除线" disabled={mainlineLocked} onClick={() => wrapSelection('~~', '~~', '删除文本')}>
          <Strikethrough className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton title="行内代码" disabled={mainlineLocked} onClick={() => wrapSelection('`', '`', 'code')}>
          <Code2 className="w-3.5 h-3.5" />
        </ToolButton>
        <span className="w-px h-4 mx-1 bg-[var(--md-sys-color-outline-variant)]" />
        <ToolButton primary title="无序列表" disabled={mainlineLocked} onClick={() => toggleLinePrefix('- ')}>
          <List className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton title="有序列表" disabled={mainlineLocked} onClick={() => toggleLinePrefix('1. ')}>
          <ListOrdered className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton title="任务列表" disabled={mainlineLocked} onClick={() => toggleLinePrefix('- [ ] ')}>
          <ListChecks className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton title="引用" disabled={mainlineLocked} onClick={() => transformLines((line) => `> ${line}`)}>
          <Quote className="w-3.5 h-3.5" />
        </ToolButton>
        <span className="w-px h-4 mx-1 bg-[var(--md-sys-color-outline-variant)]" />
        <MarkdownTypographyTools input={textareaRef} disabled={mainlineLocked || mode === 'preview'}
          apply={(result, el) => applyEditResult(el, result)} />
        <ToolButton primary title="行内公式" disabled={mainlineLocked} onClick={() => wrapSelection('$', '$', 'E = mc^2')}>
          <Sigma className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton
          title="块级公式"
          disabled={mainlineLocked}
          onClick={() => insertBlock('$$\nE = mc^2\n$$\n')}
        >
          <span className="font-mono text-jj-11">$$</span>
        </ToolButton>
        <ToolButton title="链接（Ctrl+K）" disabled={mainlineLocked} onClick={() => wrapSelection('[', '](https://)', '链接文字')}>
          <Link2 className="w-3.5 h-3.5" />
        </ToolButton>
        <ImageSourceMenu key={activeNote.id} onLocal={() => imageInputRef.current?.click()} onPick={insertImageFile}>
          <button type="button" data-primary title="插入图片" aria-label="插入图片" disabled={mainlineLocked}
            className="inline-flex items-center justify-center p-1.5 hover:bg-[var(--md-sys-color-surface-container-high)]">
            <ImagePlus className="size-3.5" />
          </button>
        </ImageSourceMenu>
        <ToolButton title="插入表格" disabled={mainlineLocked} onClick={() => setTableNote(activeNote.id)}>
          <Table2 className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton
          title="插入代码块"
          disabled={mainlineLocked}
          onClick={() => insertBlock('```ts\n// code\n```\n')}
        >
          <span className="font-mono text-jj-11">{'</>'}</span>
        </ToolButton>
        <span className="w-px h-4 mx-1 bg-[var(--md-sys-color-outline-variant)]" />
        <span inert={mainlineLocked} className={mainlineLocked ? 'pointer-events-none opacity-45' : 'contents'}>
          <FlowchartInsertButton
            key={activeNote.id}
            tryInsertNode={insertFlowchartNode}
            onInsert={(_, markdown) => insertDiagram(markdown)}
          />
        </span>
        <ToolButton title="插入图表" disabled={mainlineLocked} onClick={() => setChartBuilderOpen(true)}>
          <ChartColumnBig className="w-3.5 h-3.5" />
        </ToolButton>
        <span className="w-px h-4 mx-1 bg-[var(--md-sys-color-outline-variant)]" />
        <ToolButton
          primary copy
          title="复制 Markdown 源码"
          onClick={copyMarkdown}
        >
          <Copy className="w-3.5 h-3.5" />
        </ToolButton>
        <span className="flex-1" />
        <ToolButton title={mainlineLocked ? MAINLINE_THREE_TIER_LOCK_MESSAGE : '删除当前笔记'} disabled={mainlineLocked} onClick={() => void onDelete()}>
          <Trash2 className="w-3.5 h-3.5" />
        </ToolButton>
        {isCompact && !previewOnly && (
          <button type="button" data-testid="note-more" data-primary aria-expanded={toolsOpen}
            title={toolsOpen ? '收起格式工具' : '更多格式工具'}
            aria-label={toolsOpen ? '收起格式工具' : '更多格式工具'}
            onClick={() => setToolsOpen((open) => !open)}
            className="jj-press-scale inline-flex items-center justify-center rounded-xl bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]">
            <MoreHorizontal className="size-4" />
          </button>
        )}
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          disabled={mainlineLocked}
          className="sr-only"
          onChange={(e) => {
            insertImageFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>

      {!mainlineLocked && tableNote === activeNote.id && <TableBuilder onClose={() => setTableNote(undefined)}
        onSave={data => { insertDiagram(tableMarkdown(data)); setTableNote(undefined); }} />}
      {!mainlineLocked && <DiagramEdits key={activeNote.id} markdown={draft} onChange={(next, from) => {
        pushUndoSnapshot(draft, from, from);
        setMarkdown(next);
        restoreSelection(() => textareaRef.current?.setSelectionRange(from, from));
      }} />}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {!isCompact && outlinePanel.mounted && (
          <aside {...outlinePanel.props} data-panel="left" aria-label="笔记大纲" className="w-44 shrink-0 border-r border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] overflow-y-auto p-2">
            {outlineContent}
          </aside>
        )}

        <div className={`flex-1 min-w-0 min-h-0 grid grid-rows-1 ${mode === 'split' ? 'jj-note-split' : 'grid-cols-1'}`}>
          {mode !== 'preview' && (
            <div
              ref={editorWrapRef}
              className={`relative flex h-full min-h-0 min-w-0 overflow-hidden ${
                mode === 'split' ? 'border-b lg:border-b-0 lg:border-r border-[var(--md-sys-color-outline-variant)]' : ''
              }`}
            >
              {/* Line-number gutter synced with editor scrollTop */}
              <div
                aria-hidden="true"
                className="w-10 shrink-0 select-none overflow-hidden border-r border-[var(--md-sys-color-outline-variant)]/55 bg-[var(--md-sys-color-surface-container-lowest)]/60 pt-3 md:pt-4 text-right font-mono text-jj-11 tabular-nums leading-[24.3px] text-[var(--md-sys-color-on-surface-variant)]/55"
              >
                <div ref={gutterInnerRef} className="pr-2 will-change-transform">
                  {Array.from({ length: totalLines }, (_, idx) => {
                    const lineNum = idx + 1;
                    return (
                      <div
                        key={lineNum}
                        className={lineNum === cursorPos.line ? 'font-semibold text-[var(--md-sys-color-primary)]' : ''}
                      >
                        {lineNum}
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="relative h-full min-h-0 min-w-0 flex-1 overflow-hidden">
                <pre
                  ref={highlightPreRef}
                  aria-hidden="true"
                  className="md-editor-layer pointer-events-none absolute inset-0 m-0 h-full w-full overflow-hidden bg-transparent px-3 md:px-5 py-3 md:py-4 text-[var(--md-sys-color-on-surface)]"
                  dangerouslySetInnerHTML={{ __html: highlightedHtml }}
                />
                <textarea
                  key={JSON.stringify([notebookId, activeSessionId, activeNote.id])}
                  ref={textareaRef}
                  value={draft}
                  readOnly={mainlineLocked}
                  aria-readonly={mainlineLocked}
                  onChange={(e) => {
                    const next = e.target.value;
                    const caret = e.target.selectionStart ?? next.length;
                    redoStackRef.current = [];
                    setMarkdown(next);
                    syncCursorInfo(e.currentTarget);
                    if (composingRef.current) return;
                    const nativeInput = e.nativeEvent as InputEvent & { isComposing?: boolean };
                    if (nativeInput.isComposing) return;
                    openCompletionAt(next, caret, false, e.currentTarget);
                  }}
                  onSelect={(e) => syncCursorInfo(e.currentTarget)}
                  onClick={(e) => syncCursorInfo(e.currentTarget)}
                  onKeyDown={onKeyDown}
                  onMouseDown={() => {
                    if (completionRef.current) dismissCompletion();
                  }}
                  onBlur={() => dismissCompletion()}
                  onScroll={(e) => {
                    syncEditorScroll(e.currentTarget);
                    repositionCompletion(e.currentTarget);
                  }}
                  onCompositionStart={() => {
                    composingRef.current = true;
                    dismissCompletion();
                  }}
                  onCompositionEnd={() => {
                    composingRef.current = false;
                  }}
                  onPaste={(e) => {
                    if (mainlineLocked) return;
                    for (const item of Array.from(e.clipboardData?.items ?? [])) {
                      if (!item.type.startsWith('image/')) continue;
                      const file = item.getAsFile();
                      if (file) {
                        e.preventDefault();
                        insertImageFile(file);
                        break;
                      }
                    }
                  }}
                  spellCheck={false}
                  wrap="soft"
                  aria-label="Markdown 源码编辑器"
                  aria-autocomplete="list"
                  aria-expanded={completion !== null}
                  aria-controls={completion ? 'note-completion-list' : undefined}
                  aria-activedescendant={
                    completion ? `note-completion-option-${completion.index}` : undefined
                  }
                  className="md-editor-layer relative z-10 h-full w-full min-h-0 resize-none overflow-y-auto bg-transparent px-3 md:px-5 py-3 md:py-4 text-transparent placeholder:text-[var(--md-sys-color-on-surface-variant)]/55 caret-[var(--md-sys-color-primary)] outline-none selection:bg-[var(--md-sys-color-primary)]/30 selection:text-transparent"
                  placeholder="在这里写 Markdown 与 LaTeX 公式……"
                />
              </div>
              {completion && (
                <div
                  onMouseDown={(e) => e.preventDefault()}
                  style={{
                    left: completion.placement.left + 40,
                    top: completion.placement.top,
                    bottom: completion.placement.bottom,
                    maxHeight: completion.placement.maxHeight,
                  }}
                  className="jj-modal-pop absolute z-30 flex w-80 max-w-[calc(100%-3rem)] flex-col overflow-hidden rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] shadow-2xl"
                >
                  <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--md-sys-color-outline-variant)] px-2.5 py-1.5">
                    <span className="text-jj-10 font-semibold text-[var(--md-sys-color-primary)]">
                      {completion.scopeLabel}
                    </span>
                    <span className="truncate text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">
                      ↑↓ 选择 · Tab 插入 · Esc 关闭
                    </span>
                  </div>
                  <div
                    ref={completionListRef}
                    id="note-completion-list"
                    role="listbox"
                    aria-label="代码提示"
                    className="min-h-0 flex-1 overflow-y-auto p-1"
                  >
                    {completion.items.map((item, idx) => {
                      const active = idx === completion.index;
                      return (
                        <button
                          key={item.id}
                          id={`note-completion-option-${idx}`}
                          type="button"
                          role="option"
                          aria-selected={active}
                          tabIndex={-1}
                          title={item.insertText}
                          data-completion-index={idx}
                          onMouseDown={(e) => e.preventDefault()}
                          onMouseEnter={() => {
                            if (!active) updateCompletion({ ...completion, index: idx });
                          }}
                          onClick={() => acceptCompletion(item)}
                          className={`flex w-full flex-col items-start gap-0.5 rounded-lg px-2 py-1.5 text-left transition-colors ${
                            active
                              ? 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]'
                              : 'text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-highest)]'
                          }`}
                        >
                          <span className="flex w-full items-baseline justify-between gap-2">
                            <span className="truncate text-jj-12 font-medium">{item.label}</span>
                            <span
                              className={`shrink-0 truncate text-jj-10 ${
                                active
                                  ? 'text-[var(--md-sys-color-on-secondary-container)]'
                                  : 'text-[var(--md-sys-color-on-surface-variant)]'
                              }`}
                            >
                              {item.detail}
                            </span>
                          </span>
                          <span
                            className={`block w-full truncate font-mono text-jj-10-5 ${
                              active
                                ? 'text-[var(--md-sys-color-on-secondary-container)]'
                                : 'text-[var(--md-sys-color-on-surface-variant)]'
                            }`}
                          >
                            {item.insertText.replace(/\n/g, ' ↵ ')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
          {mode !== 'edit' && (
            <div
              ref={previewRef}
              className="h-full min-h-0 min-w-0 overflow-y-auto px-4 md:px-6 py-5 bg-[var(--md-sys-color-surface)]"
            >
              <div className="max-w-3xl mx-auto">
                {draft.trim() ? (
                  <MarkdownNotePreview content={deferredDraft} />
                ) : (
                  <div className="text-jj-12-5 text-[var(--md-sys-color-on-surface-variant)] text-center py-12">
                    笔记为空。切换到编辑模式即可输入 Markdown。
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="jj-note-statusbar shrink-0 h-7 px-2.5 md:px-4 border-t border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] flex items-center justify-between gap-2 text-jj-10 text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
        <span className="min-w-0 truncate">
          {sessionTitle ? <InlineMath text={sessionTitle} /> : 'Markdown 笔记'}
          <span className="hidden sm:inline"> · GFM + KaTeX</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            title="打开代码提示（Ctrl+Space）"
            aria-label="打开代码提示"
            disabled={mode === 'preview'}
            onMouseDown={(e) => e.preventDefault()}
            onClick={openManualCompletion}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-jj-10 text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Lightbulb className="h-3 w-3" />
            <span className="hidden sm:inline">Ctrl+Space 代码提示</span>
          </button>
          <span className="shrink-0">
            <span className="sm:hidden">L{cursorPos.line}:C{cursorPos.col} · {charCount}字</span>
            <span className="hidden sm:inline">第 {cursorPos.line} 行, 第 {cursorPos.col} 列 · {charCount} 字符 · {totalLines} 行 · {notes.length} 个文件中</span>
          </span>
        </span>
      </div>
      <ChartBuilderModal
        open={chartBuilderOpen}
        onOpenChange={setChartBuilderOpen}
        onInsert={insertChartSpec}
      />
    </div>
  );
};
