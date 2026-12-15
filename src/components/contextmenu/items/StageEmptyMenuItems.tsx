import {
  BoxSelect,
  FilePlus2,
  LayoutGrid,
  MessageSquare,
  Minimize2,
  Plus,
  Redo2,
  Undo2,
} from 'lucide-react';
import {
  ContextMenuHeader,
  ContextMenuItem,
  ContextMenuSeparator,
} from '../ContextMenuPrimitives';
import type { StageEmptyTarget } from '../types';

interface StageEmptyMenuItemsProps {
  target: StageEmptyTarget;
  chatDrawerOpen: boolean;
  undoDisabled: boolean;
  redoDisabled: boolean;
  slideFrameCount: number;
  onClose: () => void;
  setMarqueeMode: (enabled: boolean) => void;
  addQuickNoteCard: () => void;
  autoLayoutCanvas: (
    measuredHeights?: Record<string, number>,
    notify?: boolean,
  ) => void;
  undoDocument: () => void;
  redoDocument: () => void;
  addBlankSlideAfter: (idx: number) => void;
  setChatDrawerOpen: (open: boolean) => void;
  compactNow: () => Promise<void>;
}

function getStageEmptyLabel(stage: StageEmptyTarget['stage']): string {
  switch (stage) {
    case 'canvas':
      return '画布空白处';
    case 'mindmap':
      return '思维导图空白处';
    case 'slide':
      return 'Slide 舞台空白处';
    default:
      return '教学舞台';
  }
}

export function StageEmptyMenuItems({
  target,
  chatDrawerOpen,
  undoDisabled,
  redoDisabled,
  slideFrameCount,
  onClose,
  setMarqueeMode,
  addQuickNoteCard,
  autoLayoutCanvas,
  undoDocument,
  redoDocument,
  addBlankSlideAfter,
  setChatDrawerOpen,
  compactNow,
}: StageEmptyMenuItemsProps) {
  return (
    <>
      <ContextMenuHeader label={getStageEmptyLabel(target.stage)} />
      <ContextMenuItem
        icon={<BoxSelect className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />}
        onClick={() => {
          setMarqueeMode(true);
          onClose();
        }}
      >
        框选截图问 AI
      </ContextMenuItem>
      {target.stage === 'canvas' && (
        <>
          <ContextMenuItem
            icon={<Plus className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
            onClick={() => {
              addQuickNoteCard();
              onClose();
            }}
          >
            新建笔记卡
          </ContextMenuItem>
          <ContextMenuItem
            icon={<LayoutGrid className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              autoLayoutCanvas(undefined, true);
              onClose();
            }}
          >
            整理画布排版
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Undo2 className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            disabled={undoDisabled}
            onClick={() => {
              undoDocument();
              onClose();
            }}
          >
            撤销 (Undo)
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Redo2 className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            disabled={redoDisabled}
            onClick={() => {
              redoDocument();
              onClose();
            }}
          >
            重做 (Redo)
          </ContextMenuItem>
        </>
      )}
      {target.stage === 'slide' && (
        <ContextMenuItem
          icon={<FilePlus2 className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
          onClick={() => {
            addBlankSlideAfter(slideFrameCount - 1);
            onClose();
          }}
        >
          新建幻灯片页
        </ContextMenuItem>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem
        icon={<MessageSquare className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          setChatDrawerOpen(!chatDrawerOpen);
          onClose();
        }}
      >
        {chatDrawerOpen ? '收起对话抽屉' : '展开对话抽屉'}
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Minimize2 className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          void compactNow();
          onClose();
        }}
      >
        压缩当前会话上下文
      </ContextMenuItem>
    </>
  );
}
