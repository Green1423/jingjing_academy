import React from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { Plus } from 'lucide-react';
import { InlineMath } from '@/components/MathMarkdown';
import { SHADOW_CLASSES } from '@/theme/palette';
import type { MmNodeData } from './types';

export const MindmapNodeCard: React.FC<NodeProps<Node<MmNodeData>>> = ({ data }) => {
  const {
    node,
    isRoot,
    selected,
    isFocused,
    isSearchMatch,
    layoutDir,
    side,
    onSelect,
    onAddChild,
    onToggleCollapse,
  } = data;

  const masteryColor =
    node.mastery === 'internalized'
      ? 'bg-[var(--md-sys-color-mastery)]'
      : 'bg-[var(--md-sys-color-tertiary)]';

  const targetPos =
    layoutDir === 'down'
      ? Position.Top
      : side === 'left'
        ? Position.Right
        : Position.Left;
  const sourcePos =
    layoutDir === 'down'
      ? Position.Bottom
      : side === 'left'
        ? Position.Left
        : Position.Right;

  return (
    <div
      data-ctx-mm-node-id={node.id}
      onClick={() => onSelect(node.id)}
      onContextMenu={() => onSelect(node.id)}
      className={`group relative px-4 py-3 rounded-2xl border transition cursor-pointer min-w-[205px] max-w-[330px] ${
        isRoot
          ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] border-transparent shadow-lg font-semibold'
          : 'bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)] border-[var(--md-sys-color-outline-variant)] shadow-md'
      } ${
        isSearchMatch
          ? `ring-2 ring-[var(--md-sys-color-tertiary)] ${SHADOW_CLASSES.mindmapSearch}`
          : isFocused
            ? `ring-2 ring-[var(--md-sys-color-primary)] ${SHADOW_CLASSES.mindmapFocus}`
            : selected
              ? 'ring-2 ring-[var(--md-sys-color-tertiary)]'
              : ''
      }`}
    >
      {!isRoot && (
        <Handle
          id="in"
          type="target"
          position={targetPos}
          className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)] !border-none"
        />
      )}
      {isRoot && layoutDir === 'both' ? (
        <>
          <Handle id="out-right" type="source" position={Position.Right} className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)] !border-none" />
          <Handle id="out-left" type="source" position={Position.Left} className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)] !border-none" />
        </>
      ) : (
        <Handle
          id="out"
          type="source"
          position={sourcePos}
          className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)] !border-none"
        />
      )}

      <div className="flex items-start gap-2">
        {!isRoot && <span className={`w-2 h-2 rounded-full shrink-0 mt-1.5 ${masteryColor}`} />}
        <span className="text-jj-13-5 leading-snug min-w-0 whitespace-pre-wrap break-words">
          <InlineMath text={node.text} />
        </span>
      </div>
      {node.note && (
        <p
          className={`mt-1.5 text-jj-11-5 leading-relaxed whitespace-pre-wrap break-words ${
            isRoot ? 'opacity-90' : 'text-[var(--md-sys-color-on-surface-variant)]'
          }`}
        >
          <InlineMath text={node.note} />
        </p>
      )}
      {node.imageUrl && (
        <img
          src={node.imageUrl}
          alt={node.note || node.text || '导图节点配图'}
          data-testid="mm-node-image"
          draggable={false}
          className="mt-2 block max-h-[180px] w-full max-w-[280px] rounded-xl border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container-lowest)] object-contain"
        />
      )}

      {/* Collapse / Expand branch badge */}
      {node.children.length > 0 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleCollapse(node.id);
          }}
          className={`absolute ${
            layoutDir === 'down'
              ? 'left-1/2 -translate-x-1/2 -bottom-3'
              : side === 'left'
                ? '-left-3 top-1/2 -translate-y-1/2'
                : '-right-3 top-1/2 -translate-y-1/2'
          } min-w-[22px] h-[22px] px-1 rounded-full text-jj-10 font-mono font-semibold bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] border border-[var(--md-sys-color-outline-variant)] shadow flex items-center justify-center hover:bg-[var(--md-sys-color-primary)] hover:text-[var(--md-sys-color-on-primary)] transition-colors`}
          title={node.collapsed ? `展开 ${node.children.length} 个子节点` : '折叠分支'}
        >
          {node.collapsed ? `+${node.children.length}` : '−'}
        </button>
      )}

      {/* Quick Add Child Hover Button */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onAddChild(node.id);
        }}
        className={`${selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} absolute ${
          layoutDir === 'down' ? '-right-2.5 -bottom-2.5' : '-top-2.5 -right-2.5'
        } w-6 h-6 rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] flex items-center justify-center shadow-md transition-opacity`}
        title="添加子节点 (Tab)"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
