import { CheckCircle2, Copy, Edit3, Sparkles, Trash2 } from 'lucide-react';
import {
  ContextMenuHeader,
  ContextMenuItem,
  ContextMenuSeparator,
} from '../ContextMenuPrimitives';
import type { CanvasCardTarget } from '../types';
import { copyTextToClipboard } from '@/utils/clipboard';

interface CanvasCardMenuItemsProps {
  target: CanvasCardTarget;
  onClose: () => void;
  showToast: (message: string) => void;
  setEditingCardId: (cardId: string | null) => void;
  toggleCardDigestion: (cardId: string) => void;
  askTutor: (prompt: string) => void;
  deleteCanvasCard: (cardId: string) => void;
}

export function CanvasCardMenuItems({
  target,
  onClose,
  showToast,
  setEditingCardId,
  toggleCardDigestion,
  askTutor,
  deleteCanvasCard,
}: CanvasCardMenuItemsProps) {
  const headerLabel =
    target.cardKind === 'image'
      ? '画布图片'
      : target.cardKind === 'text'
        ? '自由文本'
        : '画布笔记卡';

  return (
    <>
      <ContextMenuHeader label={headerLabel} subtitle={target.title} />
      <ContextMenuItem
        icon={<Edit3 className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
        onClick={() => {
          setEditingCardId(target.cardId);
          onClose();
        }}
      >
        编辑内容
      </ContextMenuItem>
      <ContextMenuItem
        icon={<CheckCircle2 className="w-3.5 h-3.5 text-[var(--md-sys-color-mastery)] shrink-0" />}
        onClick={() => {
          toggleCardDigestion(target.cardId);
          onClose();
        }}
      >
        切换消化度（初稿 / 已内化）
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />}
        onClick={() => {
          askTutor(
            `请围绕画布卡片「${target.title}」(${target.cardId}) 为我进一步深入讲解与举例。`,
          );
          onClose();
        }}
      >
        让小鲸鱼精讲此卡片
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          void copyTextToClipboard(`# ${target.title}\n\n${target.markdown}`).then((ok) =>
            showToast(ok ? '已复制卡片 Markdown' : '复制失败，请重试'),
          );
          onClose();
        }}
      >
        复制 Markdown
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        icon={<Trash2 className="w-3.5 h-3.5 shrink-0" />}
        tone="danger"
        onClick={() => {
          deleteCanvasCard(target.cardId);
          onClose();
        }}
      >
        删除此卡片
      </ContextMenuItem>
    </>
  );
}
