import { useEffect, useRef, useState } from 'react';
import { FileCode2, FileSpreadsheet, FileText, ImageIcon, Loader2, RefreshCw, X } from 'lucide-react';
import type { ComposerAttachment } from '@/types/models';
import { attachmentError, duplicateAttachmentNotice, looksLikeImageFile } from '@/utils/attachmentPolicy';
import { processFileToComposerAttachment } from '@/utils/attachments';
import { formatFileSize } from '@/utils/format';

interface DraftFile {
  key: number;
  file: File;
  forceImage: boolean;
  attachment?: ComposerAttachment;
  error?: string;
}

/** A removed/retried row is never reused, even when the same file is immediately picked again. */
export function useAttachmentDraft(onAdd?: () => void) {
  const [files, setFiles] = useState<DraftFile[]>([]);
  const [existing, setExisting] = useState<ComposerAttachment[]>([]);
  const [notice, setNotice] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const active = useRef<DraftFile[]>([]);
  const nextKey = useRef(0);
  useEffect(() => {
    return () => { active.current = []; };
  }, []);

  function publish() {
    setFiles(active.current);
  }

  async function processRows(rows: DraftFile[]) {
    for (const row of rows) {
      if (!active.current.includes(row)) continue;
      let result: DraftFile;
      try {
        const attachment = await processFileToComposerAttachment(row.file, row.forceImage);
        result = { ...row, attachment };
      } catch (error) {
        result = { ...row, error: attachmentError(error) };
      }
      if (!active.current.includes(row)) continue;
      active.current = active.current.map(item => item === row ? result : item);
      publish();
    }
  }

  function ingestFiles(input: FileList | File[] | null, forceImage = false) {
    if (!input?.length) return;
    onAdd?.();
    const selected = Array.from(input);
    setNotice(duplicateAttachmentNotice(selected, active.current.map(row => row.file)));
    const rows = selected.map(file => ({ key: nextKey.current++, file, forceImage }));
    active.current = [...active.current, ...rows];
    publish();
    void processRows(rows);
  }

  function remove(row: DraftFile) {
    active.current = active.current.filter(item => item !== row);
    setNotice('');
    publish();
  }

  function retry(row: DraftFile) {
    const next = { key: row.key, file: row.file, forceImage: row.forceImage };
    active.current = active.current.map(item => item === row ? next : item);
    publish();
    void processRows([next]);
  }

  function clear() {
    active.current = [];
    setFiles([]);
    setExisting([]);
    setNotice('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  const attachments = [...files.flatMap(row => row.attachment ?? []), ...existing];
  return {
    files, existing, setExisting, notice, fileInputRef, ingestFiles, remove, retry, clear, attachments,
    processing: files.some(row => !row.attachment && !row.error),
    failed: files.some(row => row.error),
  };
}

export type AttachmentDraft = ReturnType<typeof useAttachmentDraft>;

function fileIcon(name: string, image: boolean) {
  if (image) return ImageIcon;
  if (/\.(xlsx|ods|csv|tsv)$/i.test(name)) return FileSpreadsheet;
  if (/\.(py|[jt]sx?|rs|java|go|c|cpp|html|css|json|sh|sql)$/i.test(name)) return FileCode2;
  return FileText;
}

export function AttachmentList({ draft, saving = false, compact = false }: {
  draft: AttachmentDraft;
  saving?: boolean;
  compact?: boolean;
}) {
  if (!draft.files.length && !draft.existing.length && !draft.notice) return null;
  const rows = [
    ...draft.files.map(row => ({
      key: row.key, name: row.file.name || row.attachment?.name || (row.forceImage ? '图片' : '文件'), size: row.file.size, attachment: row.attachment,
      image: row.attachment ? row.attachment.kind === 'image' : row.forceImage || looksLikeImageFile(row.file), error: row.error,
      remove: () => draft.remove(row), retry: () => draft.retry(row),
    })),
    ...draft.existing.map(att => ({
      key: att.id, name: att.name, size: att.sizeBytes, attachment: att,
      image: att.kind === 'image', error: undefined,
      remove: () => draft.setExisting(draft.existing.filter(item => item !== att)), retry: undefined,
    })),
  ];
  return (
    <div className={compact ? 'mb-2 max-h-[24dvh] overflow-y-auto' : ''} aria-live="polite">
      {draft.notice && <p role="status" className="mb-1 text-xs text-[var(--md-sys-color-on-surface-variant)]">{draft.notice}</p>}
      <ul className="grid gap-2 grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))]">
        {rows.map(({ key, name, size, attachment, image, error, remove, retry }) => {
          const Icon = fileIcon(name, image);
          const busy = saving || (!error && !attachment);
          return (
            <li key={key} title={name} data-testid="attachment-card"
              className="flex min-w-0 items-center gap-2 rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] p-2">
              {attachment?.dataUrl ? (
                <img className="size-10 shrink-0 rounded-xl object-cover" alt={name} src={attachment.dataUrl} />
              ) : (
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                  <Icon className="size-5" />
                </span>
              )}
              <div className="min-w-0 flex-1 text-xs">
                <div className="truncate font-medium">{name}</div>
                <div className="mt-1 flex flex-wrap items-center gap-1 text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
                  {size != null && <span>{formatFileSize(size)} ·</span>}
                  {busy && <Loader2 className="size-3 animate-spin" />}
                  {error ? <span className="break-all text-[var(--md-sys-color-error)]">{error}</span>
                    : saving ? '保存中' : !attachment ? '处理中' : attachment.existingSourceId ? '资料库'
                      : attachment.sourceKind === 'file' ? '仅附原文件' : '已就绪'}
                </div>
              </div>
              {error && <button type="button" aria-label={`重试 ${name}`} onClick={retry}
                className="grid size-10 shrink-0 place-items-center rounded-full text-[var(--md-sys-color-primary)]">
                <RefreshCw className="size-4" />
              </button>}
              <button type="button" aria-label={`移除 ${name}`} disabled={saving} onClick={remove}
                className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-[var(--md-sys-color-error-container)] hover:text-[var(--md-sys-color-on-error-container)]">
                <X className="size-4" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
