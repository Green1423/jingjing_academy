import React from 'react';
import { CheckCircle2, GitBranch, Plus, Sparkles, Trash2 } from 'lucide-react';
import type { CanvasDocument, MindmapNode } from '@/types/models';
import { updateNodeInTree } from './treeOperations';

export interface MindmapInspectorProps {
  rootId: string;
  selectedNode: MindmapNode | null;
  onSelectNode: (id: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onAddChild: (parentId: string) => void;
  onAddSibling: (nodeId: string) => void;
  mutateDocument: (updater: (doc: CanvasDocument) => CanvasDocument) => void;
}

export const MindmapInspector: React.FC<MindmapInspectorProps> = ({
  rootId,
  selectedNode,
  onSelectNode,
  onDeleteNode,
  onAddChild,
  onAddSibling,
  mutateDocument,
}) => {
  if (!selectedNode) {
    return (
      <div
        data-testid="mm-inspector"
        className="no-print flex w-full md:w-[288px] lg:w-[356px] xl:w-[372px] shrink-0 flex-col gap-3 rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] p-3.5 md:p-4 shadow-sm max-h-[40%] md:max-h-none min-h-0 overflow-y-auto"
      >
        <div className="rounded-2xl border border-dashed border-[var(--md-sys-color-outline-variant)] p-4 text-xs leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
          <div className="font-semibold text-[var(--md-sys-color-on-surface)]">未选择节点</div>
          <p className="mt-1">点击任意节点查看和编辑属性；点击画布空白处取消选择。</p>
        </div>
      </div>
    );
  }
  return (
    /* Right Node Inspector */
    <div
      data-testid="mm-inspector"
      className="no-print flex w-full md:w-[288px] lg:w-[356px] xl:w-[372px] shrink-0 flex-col gap-3 rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] p-3.5 md:p-4 shadow-sm max-h-[40%] md:max-h-none min-h-0 overflow-y-auto"
    >
    <div className="flex items-center justify-between">
      <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
        节点属性
      </span>
      {selectedNode.id !== rootId && (
        <button
          type="button"
          onClick={() => {
            onDeleteNode(selectedNode.id);
            onSelectNode(rootId);
          }}
          className="p-1.5 rounded-full text-red-400 hover:bg-red-500/15"
          title="删除节点 (Delete)"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>

    <label className="space-y-1 text-xs">
      <span className="text-[var(--md-sys-color-on-surface-variant)]">标题（支持 $LaTeX$）</span>
      <input
        type="text"
        value={selectedNode.text}
        onChange={(e) => {
          const val = e.target.value;
          mutateDocument((d) => ({
            ...d,
            mindmap: {
              ...d.mindmap,
              root: updateNodeInTree(d.mindmap.root, selectedNode.id, (n) => ({
                ...n,
                text: val,
              })),
            },
          }));
        }}
        className="w-full px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
      />
    </label>

    {selectedNode.id !== rootId && (
      <div className="space-y-1 text-xs">
        <span className="text-[var(--md-sys-color-on-surface-variant)]">掌握状态</span>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() =>
              mutateDocument((d) => ({
                ...d,
                mindmap: {
                  ...d.mindmap,
                  root: updateNodeInTree(d.mindmap.root, selectedNode.id, (n) => ({
                    ...n,
                    mastery: 'internalized',
                  })),
                },
              }))
            }
            className={`py-1.5 rounded-xl border flex items-center justify-center gap-1 text-jj-11-5 ${
              selectedNode.mastery === 'internalized'
                ? 'border-[var(--md-sys-color-mastery)] bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)] font-medium'
                : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>已内化</span>
          </button>
          <button
            type="button"
            onClick={() =>
              mutateDocument((d) => ({
                ...d,
                mindmap: {
                  ...d.mindmap,
                  root: updateNodeInTree(d.mindmap.root, selectedNode.id, (n) => ({
                    ...n,
                    mastery: 'ai-draft',
                  })),
                },
              }))
            }
            className={`py-1.5 rounded-xl border flex items-center justify-center gap-1 text-jj-11-5 ${
              selectedNode.mastery !== 'internalized'
                ? 'border-[var(--md-sys-color-tertiary)] bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] font-medium'
                : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>待消化</span>
          </button>
        </div>
      </div>
    )}

    <label className="space-y-1 text-xs">
      <span className="text-[var(--md-sys-color-on-surface-variant)]">
        详细备注（导出至 XMind / FreeMind）
      </span>
      <textarea
        rows={5}
        value={selectedNode.note ?? ''}
        onChange={(e) => {
          const val = e.target.value;
          mutateDocument((d) => ({
            ...d,
            mindmap: {
              ...d.mindmap,
              root: updateNodeInTree(d.mindmap.root, selectedNode.id, (n) => ({
                ...n,
                note: val,
              })),
            },
          }));
        }}
        className="w-full px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)] resize-y"
      />
    </label>

    <div className="grid grid-cols-2 gap-1.5">
      <button
        type="button"
        onClick={() => onAddChild(selectedNode.id)}
        className="py-2 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] flex items-center justify-center gap-1"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>子节点</span>
      </button>
      <button
        type="button"
        onClick={() => onAddSibling(selectedNode.id)}
        className="py-2 rounded-full text-xs font-medium bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)] flex items-center justify-center gap-1"
      >
        <GitBranch className="w-3.5 h-3.5" />
        <span>同级节点</span>
      </button>
    </div>

    <div className="mt-auto pt-2 border-t border-[var(--md-sys-color-outline-variant)]/60 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
      快捷键：<code className="px-1 rounded bg-white/8">Tab</code> 添加子节点 ·{' '}
      <code className="px-1 rounded bg-white/8">Enter</code> 添加同级 ·{' '}
      <code className="px-1 rounded bg-white/8">Delete</code> 删除
    </div>
    </div>
  );
};
