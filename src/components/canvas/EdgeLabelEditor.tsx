import React from 'react';
import { Trash2, X } from 'lucide-react';
import type { AcademyStore } from '@/store/types';
import type { CanvasEdge } from '@/types/models';

interface EdgeLabelEditorProps {
  edge: CanvasEdge;
  mutateDocument: AcademyStore['mutateDocument'];
  onClose: () => void;
}

/** Inline pill for editing the selected edge label; also toggles highlight and deletes the edge. */
export const EdgeLabelEditor: React.FC<EdgeLabelEditorProps> = ({ edge, mutateDocument, onClose }) => (
  <div className="no-print absolute top-14 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl text-xs">
    <span className="text-[var(--md-sys-color-on-surface-variant)]">连线标签：</span>
    <input
      type="text"
      value={edge.label ?? ''}
      onChange={(e) => {
        const label = e.target.value;
        mutateDocument((d) => ({
          ...d,
          edges: d.edges.map((ed) =>
            ed.id === edge.id ? { ...ed, label } : ed,
          ),
        }));
      }}
      placeholder="输入因果关系说明..."
      className="w-36 px-2.5 py-0.5 rounded-full bg-[var(--md-sys-color-surface-container)] outline-none"
    />
    <button
      type="button"
      onClick={() =>
        mutateDocument((d) => ({
          ...d,
          edges: d.edges.map((ed) =>
            ed.id === edge.id
              ? { ...ed, highlighted: !ed.highlighted, animated: !ed.highlighted }
              : ed,
          ),
        }))
      }
      className={`px-2 py-0.5 rounded-full ${
        edge.highlighted
          ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
          : 'bg-[var(--md-sys-color-surface-container)]'
      }`}
    >
      高亮
    </button>
    <button
      type="button"
      onClick={() => {
        mutateDocument((d) => ({
          ...d,
          edges: d.edges.filter((ed) => ed.id !== edge.id),
        }));
        onClose();
      }}
      className="p-1 rounded-full text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]"
      title="删除连线"
    >
      <Trash2 className="w-3.5 h-3.5" />
    </button>
    <button
      type="button"
      onClick={() => onClose()}
      className="p-1 rounded-full hover:bg-[var(--md-sys-color-surface-container-lowest)]/10"
    >
      <X className="w-3.5 h-3.5" />
    </button>
  </div>
);
