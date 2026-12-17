import React from 'react';
import {
  ChevronsDownUp,
  ChevronsUpDown,
  Maximize2,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  Search,
  Undo2,
  X,
} from 'lucide-react';
import type { CanvasDocument } from '@/types/models';
import { StageActionControls } from '@/components/StageActionControls';
import { setCollapseAll } from './treeOperations';
import type { MindmapLayoutDir } from './types';

export interface MindmapToolbarProps {
  layoutDir: MindmapLayoutDir;
  onSelectLayout: (dir: MindmapLayoutDir) => void;
  onFitView: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  mutateDocument: (updater: (doc: CanvasDocument) => CanvasDocument) => void;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  showInspectorToggle: boolean;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
}

export const MindmapToolbar: React.FC<MindmapToolbarProps> = ({
  layoutDir,
  onSelectLayout,
  onFitView,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  mutateDocument,
  searchQuery,
  onSearchQueryChange,
  showInspectorToggle,
  inspectorOpen,
  onToggleInspector,
}) => (
  /* Top Studio Controls Bar */
  <div className="no-print absolute top-2.5 left-2.5 right-2.5 z-20 flex items-center justify-between gap-2 pointer-events-none">
    <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container-low)]/95 backdrop-blur-md border border-[var(--md-sys-color-outline-variant)] shadow-lg overflow-x-auto no-scrollbar">
      {/* 3 Layout Directions */}
      {(
        [
          { id: 'right', label: '逻辑树' },
          { id: 'both', label: '辐射导图' },
          { id: 'down', label: '结构图' },
        ] as const
      ).map((opt) => (
        <button
          key={opt.id}
          type="button"
          onClick={() => onSelectLayout(opt.id)}
          className={`px-2.5 py-1 rounded-full text-xs transition-colors whitespace-nowrap ${
            layoutDir === opt.id
              ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium'
              : 'hover:bg-[var(--md-sys-color-surface-container-high)]'
          }`}
        >
          {opt.label}
        </button>
      ))}

      <div className="w-px h-4 bg-[var(--md-sys-color-outline-variant)] mx-0.5" />

      <button
        type="button"
        onClick={() =>
          mutateDocument((d) => ({
            ...d,
            mindmap: { ...d.mindmap, root: setCollapseAll(d.mindmap.root, false) },
          }))
        }
        className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)]"
        title="全部展开"
      >
        <ChevronsUpDown className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() =>
          mutateDocument((d) => ({
            ...d,
            mindmap: { ...d.mindmap, root: setCollapseAll(d.mindmap.root, true) },
          }))
        }
        className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)]"
        title="全部折叠"
      >
        <ChevronsDownUp className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        disabled={!canUndo}
        onClick={onUndo}
        className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-30"
        title="撤销 (Ctrl+Z)"
      >
        <Undo2 className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        disabled={!canRedo}
        onClick={onRedo}
        className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-30"
        title="重做 (Ctrl+Y)"
      >
        <Redo2 className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={onFitView}
        className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)]"
        title="居中适配"
      >
        <Maximize2 className="w-3.5 h-3.5" />
      </button>
    </div>

    <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container-low)]/95 backdrop-blur-md border border-[var(--md-sys-color-outline-variant)] shadow-lg">
      <div className="flex relative items-center">
        <Search className="w-3.5 h-3.5 absolute left-2.5 text-[var(--md-sys-color-on-surface-variant)]" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchQueryChange(e.target.value)}
          placeholder="搜节点..."
          className="w-24 sm:w-28 focus:w-36 transition-all pl-7 pr-5 py-1 rounded-full text-xs bg-[var(--md-sys-color-surface-container)] outline-none"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => onSearchQueryChange('')}
            className="absolute right-1.5 text-[var(--md-sys-color-on-surface-variant)]"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>
      <StageActionControls stage="mindmap" collapsed />
      {showInspectorToggle && (
        <button
          type="button"
          data-testid="mm-inspector-toggle"
          aria-label={inspectorOpen ? '收起节点属性' : '展开节点属性'}
          aria-pressed={inspectorOpen}
          title={inspectorOpen ? '收起节点属性' : '展开节点属性'}
          onClick={onToggleInspector}
          className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] transition-colors"
        >
          {inspectorOpen ? (
            <PanelRightClose className="w-3.5 h-3.5" />
          ) : (
            <PanelRightOpen className="w-3.5 h-3.5" />
          )}
        </button>
      )}
    </div>
  </div>
);
