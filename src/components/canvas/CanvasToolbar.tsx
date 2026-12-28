import { SafePopoverContent } from '@/components/ui/SafeMenuContent';
import React, { useEffect, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { useCompactViewport } from '@/hooks/useViewportProfile';
import { LayoutGrid, PenLine, Plus } from 'lucide-react';
import { DocumentHistoryButtons } from '@/components/DocumentHistoryButtons';
import { FlowViewControls } from '@/components/FlowViewControls';
import { InkAnnotationToolbar, type InkToolConfig } from '@/components/InkAnnotationStudio';
import { onInkDrawStart } from '@/components/ink/inkDrawEvents';
import { StageSearch } from '@/components/StageSearch';
import { StageActionControls } from '@/components/StageActionControls';
import type { PaperPattern, PaperTheme } from '@/types/models';
import type { InsertFlowchart } from '@/components/diagram/FlowchartInsertButton';
import type { TypedCardKind } from './types';

interface CanvasToolbarProps {
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  inkConfig: InkToolConfig;
  onInkConfigChange: (next: InkToolConfig) => void;
  inkStrokeCount: number;
  onAddTypedCard: (kind: TypedCardKind) => void;
  onAddImage: () => void;
  onInsertMathImage?: () => void;
  onClearInk: () => void;
  paperTheme: PaperTheme;
  paperPattern: PaperPattern;
  onPaperChange: (theme: PaperTheme, pattern: PaperPattern) => void;
  showMiniMap: boolean;
  onToggleMiniMap: () => void;
  onFitView: () => void;
  onAutoLayout: () => void;
  onInsertFlowchart?: InsertFlowchart;
  onMaterialImage?: (file: File) => void;
  onOpenTable?: () => void;
  onOpenChart?: () => void;
}

function InkTools({ active, children }: { active: boolean; children: React.ReactNode }) {
  const compact = useCompactViewport();
  const [open, setOpen] = useState(false);
  useEffect(() => (open ? onInkDrawStart(() => setOpen(false)) : undefined), [open]);
  if (!compact) return children;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label="画笔与插入"
          title="画笔与插入"
          data-active={active}
          className="jj-press-scale rounded-full p-1.5 data-[state=open]:bg-[var(--md-sys-color-surface-container-high)] data-[active=true]:bg-[var(--md-sys-color-primary-container)] data-[active=true]:text-[var(--md-sys-color-on-primary-container)]"
        >
          <PenLine className="size-4" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <SafePopoverContent
          aria-label="画笔与插入"
          data-slot="popover-content"
          sideOffset={8}
          className="jj-ink-tools z-40 w-72 max-w-[calc(100vw-1rem)] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto overscroll-contain rounded-2xl shadow-xl"
        >
          {children}
        </SafePopoverContent>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Pro Canvas Studio floating toolbar: card creation, history, ink tools, view actions and search. */
export const CanvasToolbar: React.FC<CanvasToolbarProps> = ({
  searchQuery,
  onSearchQueryChange,
  inkConfig,
  onInkConfigChange,
  inkStrokeCount,
  onAddTypedCard,
  onAddImage,
  onInsertMathImage,
  onClearInk,
  paperTheme,
  paperPattern,
  onPaperChange,
  showMiniMap,
  onToggleMiniMap,
  onFitView,
  onAutoLayout,
  onInsertFlowchart,
  onMaterialImage,
  onOpenTable,
  onOpenChart,
}) => (
  <div className="jj-flow-tools no-print absolute top-1.5 left-1.5 right-1.5 md:top-2.5 md:left-2.5 md:right-2.5 z-20 flex flex-wrap items-center justify-between gap-1.5 pointer-events-none">
    <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container-low)]/95 border border-[var(--md-sys-color-outline-variant)] shadow-lg min-w-0 max-w-full flex-wrap max-sm:rounded-2xl max-sm:justify-center [&>div.inline-flex]:order-last [&>div.inline-flex]:max-w-full [&>div.inline-flex]:flex-wrap [&>div.inline-flex]:justify-center [&>div.inline-flex]:rounded-2xl md:[&>div.inline-flex]:order-none">
      <button
        type="button"
        onClick={() => onAddTypedCard('note')}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90 whitespace-nowrap"
        title="新增笔记卡（摘录、自测为笔记卡子项，可在卡片编辑器切换）"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>笔记卡</span>
      </button>

      <div className="w-px h-4 bg-[var(--md-sys-color-outline-variant)] mx-0.5" />

      <DocumentHistoryButtons />

      <div className="w-px h-4 bg-[var(--md-sys-color-outline-variant)] mx-0.5" />

      <InkTools active={inkConfig.activeTool !== 'pointer' || !!inkConfig.rulerEnabled}>
        <InkAnnotationToolbar
          config={inkConfig}
          onChange={onInkConfigChange}
          strokeCount={inkStrokeCount}
          onAddText={() => onAddTypedCard('text')}
          onAddImage={onAddImage}
          onInsertMathImage={onInsertMathImage}
          onClearAll={onClearInk}
          paperTheme={paperTheme}
          paperPattern={paperPattern}
          onPaperChange={onPaperChange}
          onInsertFlowchart={onInsertFlowchart}
          onMaterialImage={onMaterialImage}
          onOpenTable={onOpenTable}
          onOpenChart={onOpenChart}
        />
      </InkTools>

      <FlowViewControls
        label="切换画布小地图"
        showMiniMap={showMiniMap}
        onToggleMiniMap={onToggleMiniMap}
        onFitView={onFitView}
      />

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
    <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container-low)]/95 border border-[var(--md-sys-color-outline-variant)] shadow-lg max-w-full min-w-0">
      <StageSearch label="搜索卡片" value={searchQuery} onChange={onSearchQueryChange} />
      <StageActionControls stage="canvas" collapsed />
    </div>
  </div>
);
