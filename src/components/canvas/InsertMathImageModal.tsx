import { MathText } from '@/components/DeferredInlineMath';
import React, { useEffect, useRef } from 'react';
import { DraftingCompass, Plus, Sigma, X } from 'lucide-react';
import type { SessionMathImage } from '@/utils/sessionMathImages';

interface InsertMathImageModalProps {
  open: boolean;
  images: SessionMathImage[];
  onClose: () => void;
  onSelect: (image: SessionMathImage) => void;
  onCreateNew: () => void;
}

/** Choose an already drawn math file from this session, or start a new one. */
export const InsertMathImageModal: React.FC<InsertMathImageModalProps> = ({
  open,
  images,
  onClose,
  onSelect,
  onCreateNew,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    dialogRef.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      className="no-print fixed inset-0 z-[85] flex items-center justify-center bg-[var(--md-sys-color-scrim)]/55 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="canvas-insert-math-title"
        data-testid="canvas-insert-math-modal"
        className="jj-modal-pop w-full max-w-lg max-h-[min(680px,90dvh)] overflow-hidden rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface)] shadow-2xl outline-none flex flex-col"
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--md-sys-color-outline-variant)]/70 px-4 py-3">
          <Sigma className="h-4 w-4 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
          <h2 id="canvas-insert-math-title" className="min-w-0 flex-1 text-sm font-semibold">插入数学图像</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            title="关闭"
            className="rounded-full p-1.5 text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {images.length === 0 ? (
            <div className="space-y-1.5 py-8 text-center text-jj-12 text-[var(--md-sys-color-on-surface-variant)]">
              <DraftingCompass className="mx-auto h-5 w-5 opacity-65" aria-hidden="true" />
              <p>当前会话还没有数学画板图像</p>
            </div>
          ) : (
            <div className="space-y-2" role="listbox" aria-label="当前会话的数学画板图像">
              {images.map((image) => (
                <button
                  key={image.fileId}
                  type="button"
                  role="option"
                  aria-selected={false}
                  data-testid="canvas-insert-math-option"
                  data-math-file-id={image.fileId}
                  onClick={() => onSelect(image)}
                  className="flex w-full items-center gap-3 rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] p-3 text-left transition-colors hover:border-[var(--md-sys-color-primary)]/55 hover:bg-[var(--md-sys-color-surface-container-high)]"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                    <DraftingCompass className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-jj-12-5 font-semibold"><MathText text={image.title} /></span>
                    <span className="mt-0.5 block truncate text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
                      <MathText text={image.fileName} /> · {image.dimension === 'complex' ? '复平面' : image.dimension === '3d' ? '3D' : '2D'} · {image.objectCount} 个对象{image.active ? ' · 当前' : ''}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-[var(--md-sys-color-outline-variant)]/70 px-4 py-3">
          <button
            type="button"
            data-testid="canvas-insert-math-new"
            onClick={onCreateNew}
            className="jj-btn-md inline-flex items-center gap-1.5 rounded-full bg-[var(--md-sys-color-primary)] px-3.5 text-jj-11-5 font-semibold text-[var(--md-sys-color-on-primary)] transition-opacity hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>新建数学画板</span>
          </button>
          <button type="button" onClick={onClose} className="jj-btn-md rounded-full px-3.5 text-jj-11-5 font-medium text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]">
            取消
          </button>
        </div>
      </div>
    </div>
  );
};
