import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { InlineMath } from '@/components/DeferredInlineMath';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { MindmapNode } from '@/types/models';
import type { MovingMindmapNodeState } from './types';

interface CandidateNode {
  id: string;
  text: string;
  depth: number;
}

interface MoveMindmapNodePopoverProps {
  node: MovingMindmapNodeState;
  onClose: () => void;
}

/**
 * A small parent picker for "移动节点到…". It excludes the moved node's own
 * subtree, so the picker itself can never create a cycle; the store action
 * re-validates the same rule as the model tool.
 */
export function MoveMindmapNodePopover({ node, onClose }: MoveMindmapNodePopoverProps) {
  const root = useAcademyStore((state) => state.doc.mindmap.root);
  const moveMindmapNode = useAcademyStore((state) => state.moveMindmapNode);
  const [query, setQuery] = useState('');
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (!panelRef.current?.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const candidates = useMemo(() => {
    const out: CandidateNode[] = [];
    const collect = (item: MindmapNode, depth: number) => {
      if (item.id === node.nodeId) return;
      out.push({ id: item.id, text: item.text, depth });
      for (const child of item.children) collect(child, depth + 1);
    };
    collect(root, 0);
    return out;
  }, [node.nodeId, root]);

  const needle = query.trim().toLowerCase();
  const visible = candidates.filter(
    (item) =>
      !needle ||
      item.text.toLowerCase().includes(needle) ||
      item.id.toLowerCase().includes(needle),
  );

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="移动导图节点"
      style={{ left: node.x, top: node.y }}
      className="no-print ui-motion-pop fixed z-[95] w-[320px] max-w-[calc(100vw-1rem)] p-3 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-primary)]/45 shadow-2xl space-y-2.5"
    >
      <div className="flex items-start justify-between gap-2 text-xs font-semibold">
        <div className="min-w-0">
          <div>移动节点到…</div>
          <div className="mt-0.5 text-jj-10-5 font-normal text-[var(--md-sys-color-on-surface-variant)] truncate">
            <InlineMath text={node.text} />
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭移动节点选择器"
          className="p-0.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)] shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <input
        type="text"
        autoFocus
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="搜索父节点标题或 id…"
        aria-label="搜索目标父节点"
        className="w-full px-3 py-1.5 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
      />
      <div className="max-h-64 overflow-y-auto space-y-0.5">
        {visible.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              if (moveMindmapNode(node.nodeId, item.id)) onClose();
            }}
            className="w-full text-left px-2 py-1.5 rounded-lg text-jj-11 text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)]"
            style={{ paddingLeft: `${Math.min(item.depth, 6) * 10 + 8}px` }}
            title={`${item.text} · ${item.id}`}
          >
            <span className="block truncate">
              <InlineMath text={item.text} />
            </span>
            <span className="block truncate text-jj-9-5 text-[var(--md-sys-color-on-surface-variant)]">
              {item.id}
            </span>
          </button>
        ))}
        {visible.length === 0 && (
          <div className="px-2 py-4 text-center text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
            没有匹配的父节点
          </div>
        )}
      </div>
      <div className="text-jj-10 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
        会连同整棵子树移动，节点 id 不变；不能选择自己或自己的后代。
      </div>
      <div className="flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1 rounded-full text-xs text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
        >
          取消
        </button>
      </div>
    </div>
  );
}
