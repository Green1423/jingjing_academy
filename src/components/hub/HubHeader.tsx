import { useAcademyStore } from '@/store/useAcademyStore';
import { BookMarked, FolderOpen, LayoutGrid, Plus, Trash2, Upload } from 'lucide-react';
import { InlineMath } from '@/components/MathMarkdown';

interface HubHeaderProps {
  notebookId: string;
  title: string;
  sourceCount: number;
  importing: boolean;
  confirmDelete: boolean;
  onCreateNew: () => void;
  onTriggerUpload: () => void;
  onOpenPaste: () => void;
  onExport: () => void;
  onRequestDelete: () => void;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
}

/** Notebook title area and the Hub-level create/upload/delete actions. */
export function HubHeader({
  notebookId,
  title,
  sourceCount,
  importing,
  confirmDelete,
  onCreateNew,
  onTriggerUpload,
  onOpenPaste,
  onExport,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
}: HubHeaderProps) {
  const transfer = useAcademyStore(s => s.notebookTransfer);
  return (
    // Hub 主列在 1440 宽桌面 + 侧栏 + 右栏布局下也只有约 680px，标题旁横排操作一定会挤压标题；
    // 因此始终「标题独占一行、操作换到下一行」，让 10 字以上的标题完整显示，窄屏则自动换行。
    <div className="space-y-3.5 min-w-0">
      <div className="space-y-2.5 min-w-0">
        <div className="jj-icon-spring w-10 h-11 rounded-xl bg-gradient-to-br from-jj-violet to-jj-plum-deep border border-jj-paper/15 shadow-md flex items-center justify-center relative overflow-hidden">
          <div className="absolute left-0 inset-y-0 w-1.5 bg-[var(--md-sys-color-scrim)]/25" />
          <BookMarked className="w-5 h-5 text-[var(--md-sys-color-on-dark)]/95" />
        </div>
        <h1
          data-ctx-notebook-id={notebookId}
          className="text-2xl md:text-3xl font-semibold tracking-tight leading-tight whitespace-normal break-words"
        >
          <InlineMath text={title} />
        </h1>
      </div>

      <div className="flex items-center gap-2 flex-wrap justify-start" role="group" aria-label="笔记本操作">
        <button
          type="button"
          onClick={onCreateNew}
          className="jj-btn-md jj-press-scale inline-flex items-center gap-1.5 px-3.5 rounded-full text-xs md:text-jj-13 font-medium bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)] border border-[var(--md-sys-color-outline-variant)] transition-colors"
          title="新建空画布、思维导图或导入学习资料"
        >
          <LayoutGrid className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
          <span>新建</span>
        </button>
        <button disabled={Boolean(transfer)} aria-busy={transfer === 'export'}
          type="button"
          onClick={onExport}
          className="jj-btn-md jj-press-scale inline-flex items-center gap-1.5 px-3 rounded-full text-xs md:text-jj-13 font-medium bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)] border border-[var(--md-sys-color-outline-variant)] transition-colors"
          title="导出当前笔记本为 ZIP 归档（.zip）"
        >
          <Upload className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-variant)]" />
          <span>{transfer === 'export' ? '导出中…' : '导出'}</span>
        </button>
        <button
          type="button"
          disabled={importing}
          onClick={onTriggerUpload}
          className="jj-btn-md jj-press-scale inline-flex items-center gap-1.5 px-4 rounded-full text-xs md:text-jj-13 font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90 border border-[var(--md-sys-color-primary)]/30 transition-colors"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span>{importing ? '上传中...' : '添加学习文件'}</span>
          {sourceCount > 0 && (
            <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-jj-10-5 bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]">
              {sourceCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={onOpenPaste}
          className="jj-btn-md jj-btn-icon p-2 rounded-full bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)] border border-[var(--md-sys-color-outline-variant)] transition-colors"
          title="粘贴链接或文本摘录"
          aria-label="粘贴链接或文本摘录"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
        {confirmDelete ? (
          <div className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[var(--md-sys-color-error-container)] border border-[var(--md-sys-color-error)]/40 text-xs">
            <span className="text-[var(--md-sys-color-on-error-container)] font-medium px-1">确认删除？</span>
            <button
              type="button"
              onClick={onConfirmDelete}
              className="jj-state-layer px-2 py-0.5 rounded-full bg-[var(--md-sys-color-error)] text-[var(--md-sys-color-on-error)]"
            >
              删除
            </button>
            <button
              type="button"
              onClick={onCancelDelete}
              className="px-2 py-0.5 rounded-full bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]"
            >
              取消
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onRequestDelete}
            className="jj-btn-md jj-btn-icon p-2 rounded-full bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-error-container)] border border-[var(--md-sys-color-outline-variant)]"
            title="删除当前笔记本"
            aria-label="删除当前笔记本"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
