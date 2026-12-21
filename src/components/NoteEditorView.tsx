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
import { FlowchartInsertPopover } from '@/components/diagram/FlowchartInsertPopover';
import { ChartBuilderModal } from '@/components/diagram/ChartBuilderModal';
import { confirmAction } from '@/utils/confirmAction';
import {
  buildFlowchartBlock,
  buildFlowchartNodeStatement,
  type FlowchartNodeKind,
} from '@/utils/flowchartCatalog';
import type { ChartSpec } from '@/utils/chartTemplates';
import { serializeChartFence } from '@/utils/chartMarkdown';
import { ensureMarkdownExtension, sanitizeFileBaseName } from '@/utils/fileName';
import {
  detectFenceContext,
  getMarkdownCompletions,
  type MarkdownCompletionItem,
  type MarkdownCompletionResult,
} from '@/utils/markdownCompletions';
import type { MarkdownNote } from '@/types/models';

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
  active = false,
  disabled = false,
}: {
  title: string;
  onClick: () => void;
  children: React.ReactNode;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded-lg px-2 text-jj-11 transition-colors ${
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
  const { sessions,
    sourceNotes,
    activeNoteId,
    activeSessionId,
    updateSessionNote,
    openCreateModal,
    deleteSessionNote,
    showToast,
    speakText,
    stopSpeaking,
    isTtsSpeaking, } = useAcademyStore(
    useShallow((s) => ({ sessions: s.doc.sessions, sourceNotes: s.doc.notes, activeNoteId: s.doc.activeNoteId, activeSessionId: s.activeSessionId, updateSessionNote: s.updateSessionNote, openCreateModal: s.openCreateModal, deleteSessionNote: s.deleteSessionNote, showToast: s.showToast, speakText: s.speakText, stopSpeaking: s.stopSpeaking, isTtsSpeaking: s.isTtsSpeaking })),
  );
  const session = (sessions ?? []).find((s) => s.id === activeSessionId) ?? null;
  const notes = sourceNotes ?? [];
  const activeNote: MarkdownNote | null =
    notes.find((note) => note.id === activeNoteId) ?? notes[0] ?? null;
  const mainlineLocked = mainlineHasThreeTierBranches({ sessions }, activeSessionId);

  const [draft, setDraft] = useState(activeNote?.markdown ?? '');
  const [fileNameDraft, setFileNameDraft] = useState(activeNote?.fileName ?? '');
  const [mode, setMode] = useState<EditorMode>('split');
  const [showOutline, setShowOutline] = useState(true);
  const [zenMode, setZenMode] = useState(false);
  const [saved, setSaved] = useState(true);
  const [chartBuilderOpen, setChartBuilderOpen] = useState(false);
  const [completion, setCompletionState] = useState<CompletionState | null>(null);
  const completionRef = useRef<CompletionState | null>(null);
  const editorWrapRef = useRef<HTMLDivElement>(null);
  const completionListRef = useRef<HTMLDivElement>(null);
  const composingRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);
  const pendingRef = useRef<{ noteId: string; markdown: string } | null>(null);
  const lastSyncedMarkdownRef = useRef(activeNote?.markdown ?? '');
  // Live refs prevent async callbacks (e.g. image FileReader) from writing a stale
  // draft through the current textarea or into a note the learner switched away from.
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const activeNoteIdRef = useRef(activeNote?.id ?? null);
  activeNoteIdRef.current = activeNote?.id ?? null;
  const setMarkdownRef = useRef<(next: string) => void>(() => {});

  const updateCompletion = useCallback((next: CompletionState | null) => {
    completionRef.current = next;
    setCompletionState(next);
  }, []);
  const dismissCompletion = useCallback(() => {
    updateCompletion(null);
  }, [updateCompletion]);

  const flushPending = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (pending) updateSessionNote(pending.noteId, { markdown: pending.markdown });
    setSaved(true);
  }, [updateSessionNote]);

  useEffect(() => {
    return () => {
      flushPending();
    };
  }, [flushPending]);

  useEffect(() => {
    flushPending();
    dismissCompletion();
    lastSyncedMarkdownRef.current = activeNote?.markdown ?? '';
    setDraft(activeNote?.markdown ?? '');
    setFileNameDraft(activeNote?.fileName ?? '');
    setSaved(true);
  }, [activeNote?.id, flushPending, dismissCompletion]);

  // AI tools (markdown_note_upsert) / other windows can replace the active
  // note while it is still open; adopt that content unless local edits are
  // waiting to be saved.
  useEffect(() => {
    const incoming = activeNote?.markdown ?? '';
    if (incoming === lastSyncedMarkdownRef.current) return;
    lastSyncedMarkdownRef.current = incoming;
    if (!pendingRef.current && saved) {
      // Our own debounce flush just moved the local draft into the store.
      // That is not an external edit: don't replace the draft or dismiss an
      // open completion popup for it.
      if (incoming === draft) return;
      setDraft(incoming);
      dismissCompletion();
    }
  }, [activeNote?.markdown, saved, draft, dismissCompletion]);

  useEffect(() => {
    if (!zenMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !completionRef.current) setZenMode(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zenMode]);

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
  const outline = useMemo(() => extractMarkdownOutline(deferredDraft), [deferredDraft]);

  if (!activeNote) {
    return (
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-3 bg-[var(--md-sys-color-surface)] text-[var(--md-sys-color-on-surface-variant)]">
        <NotebookPen className="w-8 h-8 text-[var(--md-sys-color-primary)]" />
        <div className="text-sm font-medium">这个会话还没有 Markdown 笔记</div>
        <button
          type="button"
          data-testid="note-empty-new-file"
          onClick={() => openCreateModal('note', 'session')}
          title="新建 Markdown 笔记（需要填写文件名）"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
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
    setSaved(false);
    pendingRef.current = { noteId: activeNote.id, markdown: next };
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(flushPending, 450);
  };
  setMarkdownRef.current = setMarkdown;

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
    setMarkdown(next);
    window.requestAnimationFrame(() => {
      const area = textareaRef.current;
      if (!area) return;
      area.focus();
      const max = next.length;
      area.setSelectionRange(Math.min(selStart, max), Math.min(Math.max(selEnd, selStart), max));
    });
  };

  const commitFileName = () => {
    const next = normalizeNoteFileName(fileNameDraft, activeNote.fileName);
    setFileNameDraft(next);
    if (next !== activeNote.fileName) {
      updateSessionNote(activeNote.id, { fileName: next });
      showToast(`已重命名为「${next}」`);
    }
  };

  const replaceSelection = (
    build: (selected: string) => { text: string; selectStart: number; selectEnd: number },
  ) => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? start;
    const selected = draft.slice(start, end);
    const built = build(selected);
    const next = draft.slice(0, start) + built.text + draft.slice(end);
    setMarkdown(next);
    window.requestAnimationFrame(() => {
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
    const nextBlock = block.split('\n').map(transform).join('\n');
    const next = draft.slice(0, lineStart) + nextBlock + draft.slice(lineEnd);
    setMarkdown(next);
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(lineStart, lineStart + nextBlock.length);
    });
  };

  const insertAtCursor = (text: string, cursorOffset = text.length) => {
    replaceSelection(() => ({
      text,
      selectStart: cursorOffset,
      selectEnd: cursorOffset,
    }));
  };

  const insertBlock = (block: string) => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? start;
    const before = draft.slice(0, start);
    const after = draft.slice(end);
    const lead = before.length === 0 || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const trail = after.length === 0 || after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
    const next = before + lead + block + trail + after;
    setMarkdown(next);
    const cursor = before.length + lead.length + block.length;
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(cursor, cursor);
    });
  };

  /**
   * Flowchart insertion is context-aware: outside a flowchart fence we insert
   * a complete, definitions-first starter block; inside one (caret after the
   * opening fence and before the closing fence) we insert only one fresh
   * node-definition statement, leaving the surrounding diagram intact.
   */
  const insertFlowchartNode = (kind: FlowchartNodeKind) => {
    const el = textareaRef.current;
    if (!el) {
      insertBlock(buildFlowchartBlock(kind));
      return;
    }
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? start;
    const fence = detectFenceContext(draft, start);
    if (!fence || fence.kind !== 'mermaid') {
      insertBlock(buildFlowchartBlock(kind));
      return;
    }
    const statement = buildFlowchartNodeStatement(
      kind,
      draft.slice(fence.contentStart, fence.contentEnd),
    );
    const lineStart = draft.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
    const beforeOnLine = draft.slice(lineStart, start);
    const onBlankLine = beforeOnLine.trim() === '';
    const indent = /^[ \t]*/.exec(beforeOnLine)?.[0] || '    ';
    const prefix = onBlankLine ? '' : `\n${indent}`;
    const afterSelection = draft.slice(end);
    const suffix =
      onBlankLine && (afterSelection.length === 0 || afterSelection.startsWith('\n')) ? '\n' : '';
    const insertion = prefix + statement + suffix;
    setMarkdown(draft.slice(0, start) + insertion + afterSelection);
    const cursor = start + prefix.length + statement.length;
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(cursor, cursor);
    });
  };

  const insertChartSpec = (spec: ChartSpec) => {
    insertBlock(serializeChartFence(spec));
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

  const insertTable = () =>
    insertBlock('| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n| 内容 | 公式 $x^2$ | 内容 |\n');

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
      if (
        (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) &&
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey
      ) {
        e.preventDefault();
        e.stopPropagation();
        acceptCompletion(open.items[open.index]);
        return;
      }
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
        dismissCompletion();
      }
    }
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      flushPending();
      showToast('Markdown 笔记已自动保存');
      return;
    }
    if (mod && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      wrapSelection('**', '**', '粗体文本');
      return;
    }
    if (mod && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      wrapSelection('*', '*', '斜体文本');
      return;
    }
    if (mod && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      wrapSelection('[', '](https://)', '链接文字');
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      replaceSelection((selected) => {
        if (selected.includes('\n')) {
          const lines = selected.split('\n').map((line) => `  ${line}`);
          return { text: lines.join('\n'), selectStart: 0, selectEnd: lines.join('\n').length };
        }
        return { text: '  ', selectStart: 2, selectEnd: 2 };
      });
      return;
    }
    if (e.key === 'Enter') {
      const el = e.currentTarget;
      const start = el.selectionStart ?? 0;
      const lineStart = draft.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
      const line = draft.slice(lineStart, start);
      const match = line.match(/^(\s*)([-*+]|\d+\.)\s+(?:(\[[ xX]\])\s+)?(.*)$/);
      if (!match || !match[4].trim()) return;
      e.preventDefault();
      const indent = match[1];
      const marker = /\d+\./.test(match[2])
        ? `${Number.parseInt(match[2], 10) + 1}.`
        : match[2];
      const task = match[3] ? '[ ] ' : '';
      insertAtCursor(`\n${indent}${marker} ${task}`);
    }
  };

  const insertImageFile = async (file: File | undefined) => {
    if (!file) return;
    const targetNoteId = activeNote?.id ?? null;
    if (!targetNoteId) return;
    try {
      // Never paste the original camera/photo bytes into Markdown source:
      // downscale/compress first so a large image cannot freeze typing or
      // balloon canvas.json with megabytes of base64.
      const compressed = await compressImageFile(file, file.name || 'note-image.jpg', 1440, 0.86);
      const dataUrl = compressed.dataUrl;
      if (!dataUrl) return;
      if (activeNoteIdRef.current !== targetNoteId) {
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
      setMarkdownRef.current(next);
      window.requestAnimationFrame(() => {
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
    if (mode === 'edit') setMode('split');
    window.setTimeout(() => {
      const el = previewRef.current?.querySelector<HTMLElement>(`#${id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 30);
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
    if (mainlineLocked) {
      showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
      return;
    }
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    pendingRef.current = null;
    deleteSessionNote(activeNote.id);
  };

  const charCount = draft.replace(/\s/g, '').length;
  const lineCount = draft.length === 0 ? 0 : draft.split('\n').length;

  return (
    <div
      className={`${
        zenMode ? 'fixed inset-0 z-50' : 'w-full h-full min-h-0 min-w-0'
      } flex flex-col bg-[var(--md-sys-color-surface)] overflow-hidden`}
    >
      <div
        onClickCapture={() => dismissCompletion()}
        className="shrink-0 flex flex-wrap items-center gap-2 px-3 md:px-4 py-2.5 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)]"
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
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
            onChange={(e) => setFileNameDraft(e.target.value)}
            onBlur={commitFileName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            aria-label="Markdown 文件名"
            className="min-w-0 flex-1 max-w-[420px] bg-transparent outline-none text-jj-13-5 font-semibold text-[var(--md-sys-color-on-surface)] border-b border-transparent focus:border-[var(--md-sys-color-primary)]"
          />
          <span className="text-jj-10 shrink-0 text-[var(--md-sys-color-on-surface-variant)]">
            {saved ? '已自动保存' : '保存中…'}
          </span>
          {session && (
            <span className="hidden lg:inline text-jj-10 text-[var(--md-sys-color-on-surface-variant)] truncate max-w-[180px]">
              <InlineMath text={session.title} />
            </span>
          )}
        </div>
        <div className="flex items-center gap-0.5">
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
          <ToolButton title="切换大纲" onClick={() => setShowOutline((v) => !v)} active={showOutline}>
            <FileText className="w-3.5 h-3.5" />
            <span>大纲</span>
          </ToolButton>
          <ToolButton
            title="保存（Ctrl+S）"
            onClick={() => {
              flushPending();
              showToast('Markdown 笔记已保存');
            }}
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
              const text = (draft || activeNote?.markdown || '').trim();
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
            title={zenMode ? '退出专注模式' : '专注 / 全屏编辑'}
            onClick={() => setZenMode((v) => !v)}
          >
            {zenMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </ToolButton>
        </div>
      </div>

      <div
        onClickCapture={() => dismissCompletion()}
        className="shrink-0 flex flex-wrap items-center gap-0.5 px-3 md:px-4 py-1.5 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]"
      >
        <ToolButton title="一级标题" onClick={() => applyHeading(1)}>
          <Heading1 className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton title="二级标题" onClick={() => applyHeading(2)}>
          <Heading2 className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton title="三级标题" onClick={() => applyHeading(3)}>
          <Heading3 className="w-3.5 h-3.5" />
        </ToolButton>
        <span className="w-px h-4 mx-1 bg-[var(--md-sys-color-outline-variant)]" />
        <ToolButton title="粗体（Ctrl+B）" onClick={() => wrapSelection('**', '**', '粗体文本')}>
          <Bold className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton title="斜体（Ctrl+I）" onClick={() => wrapSelection('*', '*', '斜体文本')}>
          <Italic className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton title="删除线" onClick={() => wrapSelection('~~', '~~', '删除文本')}>
          <Strikethrough className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton title="行内代码" onClick={() => wrapSelection('`', '`', 'code')}>
          <Code2 className="w-3.5 h-3.5" />
        </ToolButton>
        <span className="w-px h-4 mx-1 bg-[var(--md-sys-color-outline-variant)]" />
        <ToolButton title="无序列表" onClick={() => toggleLinePrefix('- ')}>
          <List className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton title="有序列表" onClick={() => toggleLinePrefix('1. ')}>
          <ListOrdered className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton title="任务列表" onClick={() => toggleLinePrefix('- [ ] ')}>
          <ListChecks className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton title="引用" onClick={() => transformLines((line) => `> ${line}`)}>
          <Quote className="w-3.5 h-3.5" />
        </ToolButton>
        <span className="w-px h-4 mx-1 bg-[var(--md-sys-color-outline-variant)]" />
        <ToolButton title="行内公式" onClick={() => wrapSelection('$', '$', 'E = mc^2')}>
          <Sigma className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton
          title="块级公式"
          onClick={() => insertBlock('$$\nE = mc^2\n$$\n')}
        >
          <span className="font-mono text-jj-11">$$</span>
        </ToolButton>
        <ToolButton title="链接（Ctrl+K）" onClick={() => wrapSelection('[', '](https://)', '链接文字')}>
          <Link2 className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton title="上传图片并插入" onClick={() => imageInputRef.current?.click()}>
          <ImagePlus className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton title="插入表格" onClick={insertTable}>
          <Table2 className="w-3.5 h-3.5" />
        </ToolButton>
        <ToolButton
          title="插入代码块"
          onClick={() => insertBlock('```ts\n// code\n```\n')}
        >
          <span className="font-mono text-jj-11">{'</>'}</span>
        </ToolButton>
        <span className="w-px h-4 mx-1 bg-[var(--md-sys-color-outline-variant)]" />
        <FlowchartInsertPopover
          onInsert={insertFlowchartNode}
          hint="光标在流程图代码块内时只插入节点定义（自动生成不重复的 id），否则插入完整代码块"
        />
        <ToolButton title="插入图表" onClick={() => setChartBuilderOpen(true)}>
          <ChartColumnBig className="w-3.5 h-3.5" />
        </ToolButton>
        <span className="w-px h-4 mx-1 bg-[var(--md-sys-color-outline-variant)]" />
        <ToolButton
          title="复制 Markdown 源码"
          onClick={() => {
            void navigator.clipboard?.writeText(draft);
            showToast('已复制 Markdown 源码');
          }}
        >
          <Copy className="w-3.5 h-3.5" />
        </ToolButton>
        <span className="flex-1" />
        <ToolButton title={mainlineLocked ? MAINLINE_THREE_TIER_LOCK_MESSAGE : '删除当前笔记'} disabled={mainlineLocked} onClick={() => void onDelete()}>
          <Trash2 className="w-3.5 h-3.5" />
        </ToolButton>
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(e) => {
            insertImageFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>

      <div className="flex-1 min-h-0 flex overflow-hidden">
        {showOutline && outline.length > 0 && (
          <aside className="w-44 shrink-0 border-r border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] overflow-y-auto p-2 hidden md:block">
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
                  className="w-full text-left py-1 pr-1 rounded-md text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] truncate"
                  title={item.text}
                >
                  {item.text}
                </button>
              ))}
            </div>
          </aside>
        )}

        <div className={`flex-1 min-w-0 min-h-0 grid ${mode === 'split' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}>
          {mode !== 'preview' && (
            <div ref={editorWrapRef} className="relative h-full min-h-[220px] min-w-0">
              <textarea
                ref={textareaRef}
                value={draft}
                readOnly={mainlineLocked}
                aria-readonly={mainlineLocked}
                onChange={(e) => {
                  const next = e.target.value;
                  const caret = e.target.selectionStart ?? next.length;
                  setMarkdown(next);
                  if (composingRef.current) return;
                  const nativeInput = e.nativeEvent as InputEvent & { isComposing?: boolean };
                  if (nativeInput.isComposing) return;
                  openCompletionAt(next, caret, false, e.currentTarget);
                }}
                onKeyDown={onKeyDown}
                onMouseDown={() => {
                  if (completionRef.current) dismissCompletion();
                }}
                onBlur={() => dismissCompletion()}
                onScroll={(e) => repositionCompletion(e.currentTarget)}
                onCompositionStart={() => {
                  composingRef.current = true;
                  dismissCompletion();
                }}
                onCompositionEnd={() => {
                  composingRef.current = false;
                }}
                onPaste={(e) => {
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
                className={`w-full h-full min-h-[220px] resize-none outline-none bg-transparent px-4 md:px-5 py-4 font-mono text-jj-13-5 leading-[1.8] text-[var(--md-sys-color-on-surface)] caret-[var(--md-sys-color-primary)] overflow-y-auto whitespace-pre-wrap ${
                  mode === 'split' ? 'border-b lg:border-b-0 lg:border-r border-[var(--md-sys-color-outline-variant)]' : ''
                }`}
                placeholder="在这里写 Markdown 与 LaTeX 公式……"
              />
              {completion && (
                <div
                  onMouseDown={(e) => e.preventDefault()}
                  style={{
                    left: completion.placement.left,
                    top: completion.placement.top,
                    bottom: completion.placement.bottom,
                    maxHeight: completion.placement.maxHeight,
                  }}
                  className="absolute z-30 flex w-80 max-w-[calc(100%-1rem)] flex-col overflow-hidden rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] shadow-2xl"
                >
                  <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--md-sys-color-outline-variant)] px-2.5 py-1.5">
                    <span className="text-jj-10 font-semibold text-[var(--md-sys-color-primary)]">
                      {completion.scopeLabel}
                    </span>
                    <span className="truncate text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">
                      ↑↓ 选择 · Enter/Tab 插入 · Esc 关闭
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
              className="h-full min-h-0 overflow-y-auto px-4 md:px-6 py-5 bg-[var(--md-sys-color-surface)]"
            >
              <div className="max-w-3xl mx-auto">
                {draft.trim() ? (
                  <MarkdownNotePreview content={deferredDraft} />
                ) : (
                  <div className="text-jj-12-5 text-[var(--md-sys-color-on-surface-variant)] text-center py-12">
                    开始在左侧输入 Markdown 内容，这里会实时显示完整预览。
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="shrink-0 h-7 px-3 md:px-4 border-t border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] flex items-center justify-between gap-2 text-jj-10 text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
        <span className="min-w-0 truncate">
          {session ? <InlineMath text={session.title} /> : 'Markdown 笔记'} · GFM + KaTeX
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
            Ctrl+Space 代码提示
          </button>
          <span className="shrink-0">
            {charCount} 字符 · {lineCount} 行 · {notes.length} 个文件中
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
