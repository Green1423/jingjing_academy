import React from 'react';
import { UploadCloud } from 'lucide-react';

interface FileDropOverlayProps {
  title?: string;
  hint?: string;
}

/** Animated dashed drop surface shown while files are dragged over a page. */
export const FileDropOverlay: React.FC<FileDropOverlayProps> = ({
  title = '松手导入',
  hint = '松开鼠标即可导入文件 · 支持 PDF、Word、PPT、Markdown、代码、文本和图片',
}) => (
  <div
    data-testid="file-drop-overlay"
    role="dialog"
    aria-modal="true"
    aria-labelledby="file-drop-overlay-title"
    className="pointer-events-none absolute inset-0 z-[120] flex items-center justify-center bg-[var(--md-sys-color-surface)]/75 p-4 backdrop-blur-md ui-motion-pop"
  >
    <div className="flex max-w-md flex-col items-center gap-2 rounded-3xl border-2 border-dashed border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-surface-container-high)]/95 px-8 py-7 text-center shadow-2xl">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
        <UploadCloud className="h-6 w-6" />
      </div>
      <div
        id="file-drop-overlay-title"
        className="text-jj-14-5 font-semibold text-[var(--md-sys-color-on-surface)]"
      >
        {title}
      </div>
      <div className="text-xs leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">{hint}</div>
    </div>
  </div>
);
