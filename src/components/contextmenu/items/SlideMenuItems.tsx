import {
  AArrowDown,
  AArrowUp,
  Copy,
  FilePlus2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  ContextMenuHeader,
  ContextMenuItem,
  ContextMenuSeparator,
} from '../ContextMenuPrimitives';
import type { SlideBlockTarget, SlideFrameTarget } from '../types';

interface SlideBlockMenuItemsProps {
  target: SlideBlockTarget;
  onClose: () => void;
  askTutor: (prompt: string) => void;
  adjustSlideBlockFont: (blockId: string, delta: number) => void;
  deleteSlideBlock: (blockId: string) => void;
}

export function SlideBlockMenuItems({
  target,
  onClose,
  askTutor,
  adjustSlideBlockFont,
  deleteSlideBlock,
}: SlideBlockMenuItemsProps) {
  return (
    <>
      <ContextMenuHeader label="Slide 内容块" subtitle={target.blockId} />
      <ContextMenuItem
        icon={<AArrowUp className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
        onClick={() => {
          adjustSlideBlockFont(target.blockId, 0.12);
          onClose();
        }}
      >
        放大块内字号
      </ContextMenuItem>
      <ContextMenuItem
        icon={<AArrowDown className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          adjustSlideBlockFont(target.blockId, -0.12);
          onClose();
        }}
      >
        缩小块内字号
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />}
        onClick={() => {
          askTutor(`请优化或详细讲解当前 Slide 中的内容块 \`${target.blockId}\`。`);
          onClose();
        }}
      >
        让 AI 优化 / 讲解此块
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        icon={<Trash2 className="w-3.5 h-3.5 shrink-0" />}
        tone="danger"
        onClick={() => {
          deleteSlideBlock(target.blockId);
          onClose();
        }}
      >
        删除此内容块
      </ContextMenuItem>
    </>
  );
}

interface SlideFrameMenuItemsProps {
  target: SlideFrameTarget;
  onClose: () => void;
  addBlankSlideAfter: (idx: number) => void;
  duplicateSlideAt: (idx: number) => void;
  deleteSlideAt: (idx: number) => void;
}

export function SlideFrameMenuItems({
  target,
  onClose,
  addBlankSlideAfter,
  duplicateSlideAt,
  deleteSlideAt,
}: SlideFrameMenuItemsProps) {
  return (
    <>
      <ContextMenuHeader
        label={`Slide 第 ${target.frameIdx + 1} 页`}
        subtitle={target.title}
      />
      <ContextMenuItem
        icon={<FilePlus2 className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
        onClick={() => {
          addBlankSlideAfter(target.frameIdx);
          onClose();
        }}
      >
        在下方新建空白页
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          duplicateSlideAt(target.frameIdx);
          onClose();
        }}
      >
        复制当前页
      </ContextMenuItem>
      {target.totalFrames > 1 && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem
            icon={<Trash2 className="w-3.5 h-3.5 shrink-0" />}
            tone="danger"
            onClick={() => {
              deleteSlideAt(target.frameIdx);
              onClose();
            }}
          >
            删除此页
          </ContextMenuItem>
        </>
      )}
    </>
  );
}
