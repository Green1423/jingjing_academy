import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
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
  Strikethrough,
  Table2,
  Trash2,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import {
  extractMarkdownOutline,
  MarkdownNotePreview,
} from '@/components/MarkdownNotePreview';
import { InlineMath } from '@/components/MathMarkdown';
import type { MarkdownNote } from '@/types/models';

type EditorMode = 'edit' | 'split' | 'preview';

function normalizeNoteFileName(raw: string, fallback: string): string {
  const base = (raw.trim() || fallback).replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 120);
  return /\.md$/i.test(base) ? base : `${base}.md`;
}

function ToolButton({
  title,
  onClick,
  children,
  active = false,
}: {
  title: string;
  onClick: () => void;
  children: React.ReactNode;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded-lg px-2 text-jj-11 transition-colors ${
        active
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
    doc,
    activeSessionId,
    updateSessionNote,
    createSessionNote,
    selectSessionNote,
    deleteSessionNote,
    showToast,
  } = useAcademyStore();
  const session = (doc.sessions ?? []).find((s) => s.id === activeSessionId) ?? null;
  const notes = doc.notes ?? [];
  const activeNote: MarkdownNote | null =
    notes.find((note) => note.id === doc.activeNoteId) ?? notes[0] ?? null;

  const [draft, setDraft] = useState(activeNote?.markdown ?? '');
  const [fileNameDraft, setFileNameDraft] = useState(activeNote?.fileName ?? '');
  const [mode, setMode] = useState<EditorMode>('split');
  const [showOutline, setShowOutline] = useState(true);
  const [zenMode, setZenMode] = useState(false);
  const [saved, setSaved] = useState(true);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);
  const pendingRef = useRef<{ noteId: string; markdown: string } | null>(null);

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
    setDraft(activeNote?.markdown ?? '');
    setFileNameDraft(activeNote?.fileName ?? '');
    setSaved(true);
  }, [activeNote?.id, flushPending]);

  useEffect(() => {
    if (!zenMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZenMode(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zenMode]);

  const outline = useMemo(() => extractMarkdownOutline(draft), [draft]);

  if (!activeNote) {
    return (
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-3 bg-[var(--md-sys-color-surface)] text-[var(--md-sys-color-on-surface-variant)]">
        <NotebookPen className="w-8 h-8 text-[var(--md-sys-color-primary)]" />
        <div className="text-sm font-medium">这个会话还没有 Markdown 笔记</div>
        <button
          type="button"
          onClick={() => void createSessionNote()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
        >
          <Plus className="w-3.5 h-3.5" /> 新建 Markdown 笔记
        </button>
      </div>
    );
  }

  const setMarkdown = (next: string) => {
    setDraft(next);
    setSaved(false);
    pendingRef.current = { noteId: activeNote.id, markdown: next };
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(flushPending, 450);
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
    const mod = e.ctrlKey || e.metaKey;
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

  const insertImageFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const alt = file.name.replace(/\.[^.]+$/, '') || '图片';
      replaceSelection(() => ({
        text: `![${alt}](${dataUrl})`,
        selectStart: 0,
        selectEnd: 0,
      }));
    };
    reader.readAsDataURL(file);
  };

  const scrollToHeading = (id: string) => {
    if (mode === 'edit') setMode('split');
    window.setTimeout(() => {
      const el = previewRef.current?.querySelector<HTMLElement>(`#${id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 30);
  };

  const switchToNote = (noteId: string) => {
    if (noteId === activeNote.id) return;
    flushPending();
    selectSessionNote(noteId);
  };

  const onDelete = async () => {
    if (!window.confirm(`删除「${fileNameDraft || activeNote.fileName}」？此操作不可撤销。`)) return;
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
      <div className="shrink-0 flex flex-wrap items-center gap-2 px-3 md:px-4 py-2.5 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)]">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <NotebookPen className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0" />
          <input
            value={fileNameDraft}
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
            title={zenMode ? '退出专注模式' : '专注 / 全屏编辑'}
            onClick={() => setZenMode((v) => !v)}
          >
            {zenMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </ToolButton>
        </div>
      </div>

      <div className="shrink-0 flex flex-wrap items-center gap-0.5 px-3 md:px-4 py-1.5 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]">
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
        <ToolButton title="删除当前笔记" onClick={() => void onDelete()}>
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
        {notes.length > 0 && (
          <aside className="w-44 shrink-0 border-r border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] overflow-y-auto p-2 hidden md:block">
            <div className="px-1.5 pb-1.5 text-jj-10 font-semibold uppercase tracking-wide text-[var(--md-sys-color-on-surface-variant)]">
              笔记文件
            </div>
            <div className="space-y-0.5">
              {notes.map((note) => {
                const active = note.id === activeNote.id;
                return (
                  <button
                    key={note.id}
                    type="button"
                    onClick={() => switchToNote(note.id)}
                    className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-left text-jj-11 truncate transition-colors ${
                      active
                        ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium'
                        : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]'
                    }`}
                    title={note.fileName}
                  >
                    <FileText className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{note.fileName}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => {
                flushPending();
                void createSessionNote();
              }}
              className="mt-2 w-full inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-jj-11 text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-primary-container)]/40"
            >
              <Plus className="w-3.5 h-3.5" /> 新建 .md
            </button>

            {showOutline && outline.length > 0 && (
              <div className="mt-4 pt-3 border-t border-[var(--md-sys-color-outline-variant)]">
                <div className="px-1.5 pb-1.5 text-jj-10 font-semibold uppercase tracking-wide text-[var(--md-sys-color-on-surface-variant)]">
                  大纲
                </div>
                <div className="space-y-0.5">
                  {outline.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => scrollToHeading(item.id)}
                      style={{ paddingLeft: `${Math.max(0, item.level - 1) * 8 + 6}px` }}
                      className="w-full text-left py-1 pr-1 rounded-md text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] truncate"
                      title={item.text}
                    >
                      {item.text}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </aside>
        )}

        <div className={`flex-1 min-w-0 min-h-0 grid ${mode === 'split' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}>
          {mode !== 'preview' && (
            <textarea
              ref={textareaRef}
              value={draft}
              onChange={(e) => setMarkdown(e.target.value)}
              onKeyDown={onKeyDown}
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
              className={`w-full h-full min-h-[220px] resize-none outline-none bg-transparent px-4 md:px-5 py-4 font-mono text-jj-13-5 leading-[1.8] text-[var(--md-sys-color-on-surface)] caret-[var(--md-sys-color-primary)] overflow-y-auto whitespace-pre-wrap ${
                mode === 'split' ? 'border-b lg:border-b-0 lg:border-r border-[var(--md-sys-color-outline-variant)]' : ''
              }`}
              placeholder="在这里写 Markdown 与 LaTeX 公式……"
            />
          )}
          {mode !== 'edit' && (
            <div
              ref={previewRef}
              className="h-full min-h-0 overflow-y-auto px-4 md:px-6 py-5 bg-[var(--md-sys-color-surface)]"
            >
              <div className="max-w-3xl mx-auto">
                {draft.trim() ? (
                  <MarkdownNotePreview content={draft} />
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

      <div className="shrink-0 h-7 px-3 md:px-4 border-t border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] flex items-center justify-between text-jj-10 text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
        <span className="truncate">
          {session ? <InlineMath text={session.title} /> : 'Markdown 笔记'} · GFM + KaTeX
        </span>
        <span>
          {charCount} 字符 · {lineCount} 行 · {notes.length} 个文件中
        </span>
      </div>
    </div>
  );
};
