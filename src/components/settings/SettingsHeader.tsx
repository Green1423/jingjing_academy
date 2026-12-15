import type { FC } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { FolderOpen, X } from 'lucide-react';

export interface SettingsHeaderProps {
  vaultPath: string;
  onClose: () => void;
}

export const SettingsHeader: FC<SettingsHeaderProps> = ({ vaultPath, onClose }) => (
  <div className="px-5 py-3.5 border-b border-[var(--md-sys-color-outline-variant)] flex items-center justify-between gap-2 shrink-0">
    <Dialog.Title className="text-[15.5px] font-semibold">设置</Dialog.Title>
    <div className="flex items-center gap-2">
      {vaultPath && (
        <span
          title={vaultPath}
          className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)] max-w-[260px] truncate"
        >
          <FolderOpen className="w-3 h-3 shrink-0" />
          <span className="truncate">{vaultPath}</span>
        </span>
      )}
      <button
        type="button"
        onClick={onClose}
        className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
        title="关闭设置"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  </div>
);
