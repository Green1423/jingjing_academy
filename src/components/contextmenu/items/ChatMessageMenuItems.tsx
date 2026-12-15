import { Copy, Volume2 } from 'lucide-react';
import {
  ContextMenuHeader,
  ContextMenuItem,
} from '../ContextMenuPrimitives';
import type { ChatMessageTarget } from '../types';

interface ChatMessageMenuItemsProps {
  target: ChatMessageTarget;
  onClose: () => void;
  showToast: (message: string) => void;
  speakText: (text: string) => Promise<boolean>;
}

export function ChatMessageMenuItems({
  target,
  onClose,
  showToast,
  speakText,
}: ChatMessageMenuItemsProps) {
  return (
    <>
      <ContextMenuHeader label="对话消息" />
      <ContextMenuItem
        icon={<Copy className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
        disabled={!target.text}
        onClick={() => {
          void navigator.clipboard?.writeText(target.text);
          showToast('已复制消息文本');
          onClose();
        }}
      >
        复制完整消息
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Volume2 className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        disabled={!target.text}
        onClick={() => {
          void speakText(target.text);
          onClose();
        }}
      >
        语音朗读 (TTS)
      </ContextMenuItem>
    </>
  );
}
