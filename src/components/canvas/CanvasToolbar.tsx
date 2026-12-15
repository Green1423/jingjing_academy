import React from 'react';
import {
  HelpCircle,
  LayoutGrid,
  Link2,
  Map as MapIcon,
  Maximize2,
  Plus,
  Redo2,
  Search,
  Undo2,
  X,
} from 'lucide-react';
import { InkAnnotationToolbar, type InkToolConfig } from '@/components/InkAnnotationStudio';
import { StageActionControls } from '@/components/StageActionControls';
import type { PaperPattern, PaperTheme } from '@/types/models';
import type { FlowchartNodeKind } from '@/utils/flowchartCatalog';
import type { ChartTemplateId } from '@/utils/chartTemplates';
import type { TypedCardKind } from './types';

interface CanvasToolbarProps {
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  inkConfig: InkToolConfig;
  onInkConfigChange: (next: InkToolConfig) => void;
  inkStrokeCount: number;
  onAddTypedCard: (kind: TypedCardKind) => void;
  onAddImage: () => void;
  onClearInk: () => void;
  paperTheme: PaperTheme;
  paperPattern: PaperPattern;
  onPaperChange: (theme: PaperTheme, pattern: PaperPattern) => void;
  showMiniMap: boolean;
  onToggleMiniMap: () => void;
  onFitView: () => void;
  onAutoLayout: () => void;
  onInsertFlowchart?: (kind: FlowchartNodeKind) => void;
  onInsertChartTemplate?: (id: ChartTemplateId) => void;
}

/** Pro Canvas Studio floating toolbar: card creation, history, ink tools, view actions and search. */
export const CanvasToolbar: React.FC<CanvasToolbarProps> = ({
  searchQuery,
  onSearchQueryChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  inkConfig,
  onInkConfigChange,
  inkStrokeCount,
  onAddTypedCard,
  onAddImage,
  onClearInk,
  paperTheme,
  paperPattern,
  onPaperChange,
  showMiniMap,
  onToggleMiniMap,
  onFitView,
  onAutoLayout,
  onInsertFlowchart,
  onInsertChartTemplate,
}) => (
  <div className="no-print absolute top-2.5 left-2.5 right-2.5 z-20 flex flex-wrap items-center justify-between gap-1.5 pointer-events-none">
    <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container-low)]/95 backdrop-blur-md border border-[var(--md-sys-color-outline-variant)] shadow-lg overflow-x-auto no-scrollbar max-w-full">
      <button
        type="button"
        onClick={() => onAddTypedCard('note')}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90 whitespace-nowrap"
        title="新增笔记/推导卡"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>笔记卡</span>
      </button>
      <button
        type="button"
        onClick={() => onAddTypedCard('clip')}
        className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs hover:bg-[var(--md-sys-color-surface-container-high)] whitespace-nowrap"
        title="新增文献摘录卡"
      >
        <Link2 className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
        <span className="hidden xl:inline">摘录</span>
      </button>
      <button
        type="button"
        onClick={() => onAddTypedCard('live')}
        className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs hover:bg-[var(--md-sys-color-surface-container-high)] whitespace-nowrap"
        title="新增自测练习题卡"
      >
        <HelpCircle className="w-3.5 h-3.5 text-emerald-400" />
        <span className="hidden xl:inline">自测题</span>
      </button>

      <div className="w-px h-4 bg-[var(--md-sys-color-outline-variant)] mx-0.5" />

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

      <div className="w-px h-4 bg-[var(--md-sys-color-outline-variant)] mx-0.5" />

      <InkAnnotationToolbar
        config={inkConfig}
        onChange={onInkConfigChange}
        strokeCount={inkStrokeCount}
        onAddText={() => onAddTypedCard('text')}
        onAddImage={onAddImage}
        onClearAll={onClearInk}
        paperTheme={paperTheme}
        paperPattern={paperPattern}
        onPaperChange={onPaperChange}
        onInsertFlowchart={onInsertFlowchart}
        onInsertChartTemplate={onInsertChartTemplate}
      />

      <button
        type="button"
        onClick={onToggleMiniMap}
        className={`p-1.5 rounded-full transition-colors ${
          showMiniMap
            ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
            : 'hover:bg-[var(--md-sys-color-surface-container-high)]'
        }`}
        title="切换画布小地图"
      >
        <MapIcon className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={onFitView}
        className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)]"
        title="居中适配全部卡片"
      >
        <Maximize2 className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={onAutoLayout}
        className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs hover:bg-[var(--md-sys-color-surface-container-high)] whitespace-nowrap"
        title="按推导拓扑整理排版"
      >
        <LayoutGrid className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
        <span className="hidden lg:inline">整理排版</span>
      </button>
    </div>

    {/* Right: Search box + collapsed ⋯ tools menu (框选问 AI / 讲解语音 / 导出) */}
    <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container-low)]/95 backdrop-blur-md border border-[var(--md-sys-color-outline-variant)] shadow-lg">
      <div className="flex relative items-center">
        <Search className="w-3.5 h-3.5 absolute left-2.5 text-[var(--md-sys-color-on-surface-variant)]" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchQueryChange(e.target.value)}
          placeholder="搜索卡片..."
          className="w-24 sm:w-28 focus:w-40 transition-all pl-8 pr-6 py-1 rounded-full text-xs bg-[var(--md-sys-color-surface-container)] outline-none"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => onSearchQueryChange('')}
            className="absolute right-2 text-[var(--md-sys-color-on-surface-variant)]"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>
      <StageActionControls stage="canvas" collapsed />
    </div>
  </div>
);
