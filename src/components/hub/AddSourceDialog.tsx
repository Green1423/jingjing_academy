import * as Dialog from '@radix-ui/react-dialog';
import { FolderOpen, X } from 'lucide-react';
import type { HubSourceImport } from './useHubSourceImport';

interface AddSourceDialogProps {
  sourceImport: HubSourceImport;
}

/** Add Source Modal (Native Files first + Optional Paste/URL). */
export function AddSourceDialog({ sourceImport }: AddSourceDialogProps) {
  const {
    sourceModalOpen,
    setSourceModalOpen,
    modalMode,
    setModalMode,
    srcTitle,
    setSrcTitle,
    srcKind,
    setSrcKind,
    srcContent,
    setSrcContent,
    importing,
    triggerHubFileUpload,
    handleAddSource,
  } = sourceImport;

  return (
    <Dialog.Root open={sourceModalOpen} onOpenChange={setSourceModalOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-[var(--md-sys-color-scrim)]/55 z-50" />
        <Dialog.Content data-slot="dialog-content" className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[min(480px,94vw)] rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <Dialog.Title className="text-sm font-semibold">添加学习资料</Dialog.Title>
            <button
              type="button"
              onClick={() => setSourceModalOpen(false)}
              className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-[var(--md-sys-color-surface-container)]">
            <button
              type="button"
              onClick={() => setModalMode('file')}
              className={`py-1.5 rounded-full text-xs font-medium ${
                modalMode === 'file'
                  ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                  : 'text-[var(--md-sys-color-on-surface-variant)]'
              }`}
            >
              本地文件导入
            </button>
            <button
              type="button"
              onClick={() => setModalMode('paste')}
              className={`py-1.5 rounded-full text-xs font-medium ${
                modalMode === 'paste'
                  ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                  : 'text-[var(--md-sys-color-on-surface-variant)]'
              }`}
            >
              粘贴文本 / 网址
            </button>
          </div>

          {modalMode === 'file' ? (
            <button
              type="button"
              disabled={importing}
              onClick={triggerHubFileUpload}
              className="w-full py-9 px-4 rounded-2xl border-2 border-dashed border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)] flex flex-col items-center gap-2 text-xs text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] transition-colors disabled:opacity-50"
            >
              <FolderOpen className="w-8 h-8 text-[var(--md-sys-color-primary)]" />
              <span className="text-sm font-medium text-[var(--md-sys-color-on-surface)]">
                {importing ? '正在上传并解析文件...' : '选择本地学习文件（支持多选）'}
              </span>
              <span>支持 PDF、Word (.docx)、PPT (.pptx)、Markdown、TXT、CSV、代码与图片</span>
            </button>
          ) : (
            <form onSubmit={handleAddSource} className="space-y-3">
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-[var(--md-sys-color-surface-container)]">
                {(
                  [
                    { id: 'note', label: '文本摘录' },
                    { id: 'url', label: '网页链接' },
                  ] as const
                ).map((k) => (
                  <button
                    key={k.id}
                    type="button"
                    onClick={() => setSrcKind(k.id)}
                    className={`py-1.5 rounded-full text-xs font-medium ${
                      srcKind === k.id
                        ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                        : 'text-[var(--md-sys-color-on-surface-variant)]'
                    }`}
                  >
                    {k.label}
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={srcTitle}
                onChange={(e) => setSrcTitle(e.target.value)}
                placeholder="资料名称（例：Attention Is All You Need 3.2节）"
                className="w-full px-3.5 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
              />
              <textarea
                rows={4}
                value={srcContent}
                onChange={(e) => setSrcContent(e.target.value)}
                placeholder="粘贴核心正文、公式摘要或 URL..."
                className="w-full px-3.5 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)] resize-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSourceModalOpen(false)}
                  className="jj-btn-sm px-4 rounded-full text-xs text-[var(--md-sys-color-on-surface-variant)]"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={!srcTitle.trim()}
                  className="jj-btn-sm px-4 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-45"
                >
                  添加到笔记本
                </button>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
