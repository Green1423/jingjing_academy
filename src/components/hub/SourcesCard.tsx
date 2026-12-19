import { FileText, FileUp, X } from 'lucide-react';
import type { NotebookSource } from '@/types/models';
import { formatFileSize } from '@/utils/format';
import { sourceIcon } from './helpers';
import { InlineMath } from '@/components/MathMarkdown';

interface SourcesCardProps {
  sources: NotebookSource[];
  importing: boolean;
  onTriggerUpload: () => void;
  onOpenPaste: () => void;
  onOpenSource: (sourceId: string) => void;
  onDeleteSource: (sourceId: string) => void;
}

/** "学习资料文件" card: upload/paste entry points, source rows, and delete. */
export function SourcesCard({
  sources,
  importing,
  onTriggerUpload,
  onOpenPaste,
  onOpenSource,
  onDeleteSource,
}: SourcesCardProps) {
  return (
    <div className="rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold flex items-center gap-1.5">
          <FileText className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)]" />
          <span>学习资料文件 ({sources.length})</span>
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={importing}
            onClick={onTriggerUpload}
            className="text-jj-11 text-[var(--md-sys-color-primary)] hover:underline disabled:opacity-50"
          >
            {importing ? '上传中...' : '+ 上传文件'}
          </button>
          <button
            type="button"
            onClick={onOpenPaste}
            className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]"
          >
            粘贴
          </button>
        </div>
      </div>
      {sources.length === 0 ? (
        <button
          type="button"
          disabled={importing}
          onClick={onTriggerUpload}
          className="w-full py-4 px-3 rounded-2xl border border-dashed border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)]/60 text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] flex flex-col items-center gap-1.5 transition-colors disabled:opacity-50"
        >
          <FileUp className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
          <span>点击上传 PDF / Word / PPT / Markdown / 代码 / 图片</span>
        </button>
      ) : (
        <div className="space-y-1.5">
          {sources.map((src) => (
            <div
              key={src.id}
              data-ctx-source-id={src.id}
              onClick={() => onOpenSource(src.id)}
              className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] cursor-pointer text-xs transition-colors"
              title="点击在应用内打开阅读与批注（右键更多操作）"
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                {sourceIcon(src.kind)}
                <div className="min-w-0 flex-1">
            <div className="truncate font-medium">
              <InlineMath text={src.title} />
            </div>
                  <div className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)] flex items-center gap-1.5">
                    <span className="uppercase">{src.kind}</span>
                    {src.sizeBytes ? <span>· {formatFileSize(src.sizeBytes)}</span> : null}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteSource(src.id);
                }}
                className="p-1 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-error)]"
                title="移除资料"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
