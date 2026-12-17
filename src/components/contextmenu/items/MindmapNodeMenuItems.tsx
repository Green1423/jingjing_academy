import { ArrowRight, Copy, GitFork, Sparkles, Trash2 } from 'lucide-react';
import {
  ContextMenuHeader,
  ContextMenuItem,
  ContextMenuSeparator,
} from '../ContextMenuPrimitives';
import type { MindmapNodeTarget } from '../types';

interface MindmapNodeMenuItemsProps {
  target: MindmapNodeTarget;
  onClose: () => void;
  showToast: (message: string) => void;
  addMindmapChild: (parentId: string) => string;
  askTutor: (prompt: string) => void;
  deleteMindmapNode: (nodeId: string) => void;
  onMove: (target: MindmapNodeTarget) => void;
}

export function MindmapNodeMenuItems({
  target,
  onClose,
  showToast,
  addMindmapChild,
  askTutor,
  deleteMindmapNode,
  onMove,
}: MindmapNodeMenuItemsProps) {
  return (
    <>
      <ContextMenuHeader label="思维导图节点" subtitle={target.text} />
      <ContextMenuItem
        icon={<GitFork className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
        onClick={() => {
          addMindmapChild(target.nodeId);
          onClose();
        }}
      >
        添加子节点
      </ContextMenuItem>
      {!target.isRoot && (
        <ContextMenuItem
          icon={<ArrowRight className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
          onClick={() => {
            onMove(target);
            onClose();
          }}
        >
          移动节点到…
        </ContextMenuItem>
      )}
      <ContextMenuItem
        icon={<Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />}
        onClick={() => {
          askTutor(
            `请围绕思维导图节点「${target.text}」展开细化讲解并按需补充下级子节点。`,
          );
          onClose();
        }}
      >
        让 AI 展开讲解此节点
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          void navigator.clipboard?.writeText(target.text);
          showToast('已复制节点标题');
          onClose();
        }}
      >
        复制节点文本
      </ContextMenuItem>
      {!target.isRoot && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem
            icon={<Trash2 className="w-3.5 h-3.5 shrink-0" />}
            tone="danger"
            onClick={() => {
              deleteMindmapNode(target.nodeId);
              onClose();
            }}
          >
            删除此节点
          </ContextMenuItem>
        </>
      )}
    </>
  );
}
