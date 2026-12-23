import { Copy, MessageSquarePlus, Sparkles, StickyNote, Volume2 } from 'lucide-react';
import {
  ContextMenuHeader,
  ContextMenuItem,
  ContextMenuSeparator,
} from '../ContextMenuPrimitives';
import type { ChatMessageTarget } from '../types';
import { copyTextToClipboard } from '@/utils/clipboard';

interface ChatMessageMenuItemsProps {
  target: ChatMessageTarget;
  inSession: boolean;
  onClose: () => void;
  showToast: (message: string) => void;
  speakText: (text: string) => Promise<boolean>;
  quoteToComposer: (text: string) => void;
  saveToCanvasCard: (title: string, markdown: string) => void;
  askTutor: (prompt: string) => void;
}

export function ChatMessageMenuItems({
  target,
  inSession,
  onClose,
  showToast,
  speakText,
  quoteToComposer,
  saveToCanvasCard,
  askTutor,
}: ChatMessageMenuItemsProps) {
  const snippet = target.text.trim().slice(0, 120);
  return (
    <>
      <ContextMenuHeader label="对话消息" />
      <ContextMenuItem
        icon={<MessageSquarePlus className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
        disabled={!target.text}
        onClick={() => {
          quoteToComposer(target.text);
          onClose();
        }}
      >
        引用到对话框追问
      </ContextMenuItem>
      {inSession && (
        <ContextMenuItem
          icon={<StickyNote className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          disabled={!target.text}
          onClick={() => {
            saveToCanvasCard('对话摘录', target.text);
            onClose();
          }}
        >
          存为画布笔记卡
        </ContextMenuItem>
      )}
      {inSession && (
        <ContextMenuItem
          icon={<Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />}
          disabled={!snippet}
          onClick={() => {
            askTutor(`请针对这段话再举一个直观例子并拆解关键步骤：\n> ${snippet}`);
            onClose();
          }}
        >
          让 AI 举个例子
        </ContextMenuItem>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem
        icon={<Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        disabled={!target.text}
        onClick={() => {
          void copyTextToClipboard(target.text).then((ok) =>
            showToast(ok ? '已复制消息文本' : '复制失败，请重试'),
          );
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
