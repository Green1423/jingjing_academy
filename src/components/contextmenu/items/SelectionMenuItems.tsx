import { Copy, MessageCircleQuestion, MessageSquarePlus, StickyNote, Volume2 } from 'lucide-react';
import {
  ContextMenuHeader,
  ContextMenuItem,
  ContextMenuSeparator,
} from '../ContextMenuPrimitives';
import type { SelectionTarget } from '../types';
import { copyTextToClipboard } from '@/utils/clipboard';

interface SelectionMenuItemsProps {
  target: SelectionTarget;
  inSession: boolean;
  onAsk: (text: string, cardId: string | null) => void;
  onClose: () => void;
  showToast: (message: string) => void;
  speakText: (text: string) => Promise<boolean>;
  quoteToComposer: (text: string) => void;
  saveToCanvasCard: (title: string, markdown: string) => void;
}

export function SelectionMenuItems({
  target,
  inSession,
  onAsk,
  onClose,
  showToast,
  speakText,
  quoteToComposer,
  saveToCanvasCard,
}: SelectionMenuItemsProps) {
  return (
    <>
      <ContextMenuHeader label="选中文本" subtitle={`${target.text.length} 字`} />
      <ContextMenuItem
        icon={
          <MessageCircleQuestion className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
        }
        labelClassName="font-medium text-[var(--md-sys-color-primary)]"
        onClick={() => onAsk(target.text, target.cardId)}
      >
        问小鲸鱼
      </ContextMenuItem>
      <ContextMenuItem
        icon={<MessageSquarePlus className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          quoteToComposer(target.text);
          onClose();
        }}
      >
        引用到对话框
      </ContextMenuItem>
      {inSession && (
        <ContextMenuItem
          icon={<StickyNote className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          onClick={() => {
            saveToCanvasCard('选中摘录', target.text);
            onClose();
          }}
        >
          存为画布笔记卡
        </ContextMenuItem>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem
        icon={<Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          void copyTextToClipboard(target.text).then((ok) =>
            showToast(ok ? '已复制选中内容' : '复制失败，请按 Ctrl+C 重试'),
          );
          onClose();
        }}
      >
        复制选中文字
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Volume2 className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          void speakText(target.text);
          onClose();
        }}
      >
        语音朗读
      </ContextMenuItem>
    </>
  );
}
