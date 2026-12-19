import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { NotebookSource } from '@/types/models';
import { InlineMath } from '@/components/MathMarkdown';

interface SourcePreviewDialogProps {
  source: NotebookSource | null;
  onClose: () => void;
}

/** Source Content Preview Dialog. */
export function SourcePreviewDialog({ source, onClose }: SourcePreviewDialogProps) {
  return (
    <Dialog.Root open={Boolean(source)} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-[var(--md-sys-color-scrim)]/55 z-50" />
        <Dialog.Content data-slot="dialog-content" className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[min(600px,94vw)] max-h-[80vh] rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <Dialog.Title className="text-sm font-semibold truncate">
              <InlineMath text={source?.title ?? ''} />
            </Dialog.Title>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {source?.filePath && (
            <div className="text-jj-11 font-mono text-[var(--md-sys-color-on-surface-variant)] truncate">
              Vault 路径：{source.filePath}
            </div>
          )}
          <pre className="flex-1 overflow-auto p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container)] text-xs leading-relaxed whitespace-pre-wrap break-words font-mono">
            <InlineMath text={source?.content || '（无预览正文）'} className="whitespace-pre-wrap" />
          </pre>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
