import { Minimize2, Settings } from 'lucide-react';
import {
  ContextMenuHeader,
  ContextMenuItem,
} from '../ContextMenuPrimitives';
import type { ContextViewMode } from '../types';

interface GeneralMenuItemsProps {
  viewMode: ContextViewMode;
  onClose: () => void;
  compactNow: () => Promise<void>;
  setSettingsOpen: (open: boolean) => void;
}

export function GeneralMenuItems({
  viewMode,
  onClose,
  compactNow,
  setSettingsOpen,
}: GeneralMenuItemsProps) {
  return (
    <>
      <ContextMenuHeader label="工作区" />
      {viewMode === 'session' && (
        <ContextMenuItem
          icon={<Minimize2 className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          onClick={() => {
            void compactNow();
            onClose();
          }}
        >
          压缩当前会话上下文
        </ContextMenuItem>
      )}
      <ContextMenuItem
        icon={<Settings className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          setSettingsOpen(true);
          onClose();
        }}
      >
        设置与模型服务
      </ContextMenuItem>
    </>
  );
}
