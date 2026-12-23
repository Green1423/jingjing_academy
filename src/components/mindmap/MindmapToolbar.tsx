import { DocumentHistoryButtons } from '@/components/DocumentHistoryButtons';
import { FlowViewControls } from '@/components/FlowViewControls';
import React from 'react';
import {
  ChevronsDownUp,
  ChevronsUpDown,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react';
import type { CanvasDocument } from '@/types/models';
import { StageSearch } from '@/components/StageSearch';
import { StageActionControls } from '@/components/StageActionControls';
import { setCollapseAll } from './treeOperations';
import type { MindmapLayoutDir } from './types';

export interface MindmapToolbarProps {
  layoutDir: MindmapLayoutDir;
  onSelectLayout: (dir: MindmapLayoutDir) => void;
  onFitView: () => void;
  showMiniMap: boolean;
  onToggleMiniMap: () => void;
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
  showMiniMap,
  onToggleMiniMap,
  mutateDocument,
  searchQuery,
  onSearchQueryChange,
  showInspectorToggle,
  inspectorOpen,
  onToggleInspector,
}) => (
  /* Top Studio Controls Bar */
  <div className="jj-flow-tools no-print absolute top-1.5 left-1.5 right-1.5 md:top-2.5 md:left-2.5 md:right-2.5 z-20 flex flex-wrap items-center justify-between gap-1.5 md:gap-2 pointer-events-none">
    <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container-low)]/95 border border-[var(--md-sys-color-outline-variant)] shadow-lg min-w-0 max-w-full flex-wrap max-sm:rounded-2xl max-sm:justify-center max-sm:gap-0.5">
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
          aria-pressed={layoutDir === opt.id}
          onClick={() => onSelectLayout(opt.id)}
          className={`px-2.5 max-sm:px-1.5 py-1 rounded-full text-xs transition-colors whitespace-nowrap ${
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
      <DocumentHistoryButtons />
      <FlowViewControls
        label="切换导图小地图"
        data-testid="mm-minimap-toggle"
        showMiniMap={showMiniMap}
        onToggleMiniMap={onToggleMiniMap}
        onFitView={onFitView}
      />
    </div>

    <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container-low)]/95 border border-[var(--md-sys-color-outline-variant)] shadow-lg max-w-full min-w-0">
      <StageSearch label="搜索节点" value={searchQuery} onChange={onSearchQueryChange} />
      <StageActionControls stage="mindmap" collapsed />
      {showInspectorToggle && (
        <button
          type="button"
          data-testid="mm-inspector-toggle"
          aria-label={inspectorOpen ? '收起节点属性' : '展开节点属性'}
          aria-expanded={inspectorOpen}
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
