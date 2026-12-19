import React, { useRef, useState } from 'react';
import { CheckCircle2, GitBranch, ImagePlus, Plus, Sparkles, Trash2, X } from 'lucide-react';
import type { CanvasDocument, MindmapNode } from '@/types/models';
import { updateNodeInTree } from './treeOperations';
import { compressImageFile } from '@/utils/imageCompress';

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
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  if (!selectedNode) return null;
  const setNodeImage = (imageUrl: string | null) => {
    mutateDocument((d) => ({
      ...d,
      mindmap: {
        ...d.mindmap,
        root: updateNodeInTree(d.mindmap.root, selectedNode.id, (n) => ({ ...n, imageUrl })),
      },
    }));
  };
  const handleImageFile = async (file: File | undefined) => {
    if (!file) return;
    setImageBusy(true);
    setImageError(null);
    try {
      const compressed = await compressImageFile(file, file.name, 1200, 0.85);
      setNodeImage(compressed.dataUrl);
    } catch (error) {
      setImageError(error instanceof Error ? error.message : '图片无法读取');
    } finally {
      setImageBusy(false);
    }
  };
  return (
    /* Right Node Inspector */
    <div
      data-testid="mm-inspector"
      className="ui-motion-pop no-print flex w-full md:w-[288px] lg:w-[356px] xl:w-[372px] shrink-0 flex-col gap-3 rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] p-3.5 md:p-4 shadow-sm max-h-[40%] md:max-h-none min-h-0 overflow-y-auto"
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
          className="p-1.5 rounded-full text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]"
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

    <div className="space-y-1.5 text-xs">
      <span className="text-[var(--md-sys-color-on-surface-variant)]">配图</span>
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="sr-only"
        data-testid="mm-node-image-input"
        onChange={(e) => {
          void handleImageFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          data-testid="mm-node-image-upload"
          disabled={imageBusy}
          onClick={() => imageInputRef.current?.click()}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-3 py-2 text-jj-11-5 font-medium transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-50"
        >
          <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{imageBusy ? '正在处理…' : selectedNode.imageUrl ? '更换图片' : '插入图片'}</span>
        </button>
        {selectedNode.imageUrl && (
          <button
            type="button"
            data-testid="mm-node-image-remove"
            disabled={imageBusy}
            onClick={() => setNodeImage(null)}
            className="inline-flex items-center justify-center gap-1 rounded-full border border-[var(--md-sys-color-outline-variant)] px-3 py-2 text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-50"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>移除</span>
          </button>
        )}
      </div>
      {imageError && (
        <p role="alert" data-testid="mm-node-image-error" className="text-jj-10-5 text-jj-pink">
          {imageError}
        </p>
      )}
    </div>

    <div className="mt-auto pt-2 border-t border-[var(--md-sys-color-outline-variant)]/60 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
      快捷键：<code className="px-1 rounded bg-[var(--md-sys-color-surface-container-lowest)]/8">Tab</code> 添加子节点 ·{' '}
      <code className="px-1 rounded bg-[var(--md-sys-color-surface-container-lowest)]/8">Enter</code> 添加同级 ·{' '}
      <code className="px-1 rounded bg-[var(--md-sys-color-surface-container-lowest)]/8">Delete</code> 删除
    </div>
    </div>
  );
};
