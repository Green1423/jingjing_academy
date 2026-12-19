import React from 'react';
import {
  ChartColumnBig,
  Grid3X3,
  Image as ImageIcon,
  LayoutGrid,
  MessageSquarePlus,
  Play,
  Redo2,
  Table2,
  Type,
  Undo2,
} from 'lucide-react';
import type { SlideBlockContent } from '@/types/models';
import { FlowchartInsertPopover } from '@/components/diagram/FlowchartInsertPopover';
import type { FlowchartNodeKind } from '@/utils/flowchartCatalog';
import { SlideSettingsMenu } from './SlideSettingsMenu';
import type { SlideThemeId } from './slidePresets';

interface SlideEditorToolbarProps {
  onAddBlock: (kind: SlideBlockContent['kind']) => void;
  onOpenChartBuilder: () => void;
  onInsertFlowchart: (kind: FlowchartNodeKind) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  showGridGuides: boolean;
  onToggleGridGuides: () => void;
  overviewMode: boolean;
  onToggleOverview: () => void;
  slideTheme: SlideThemeId;
  onSelectTheme: (theme: SlideThemeId) => void;
  maxRevealInFrame: number;
  previewStep: number | null;
  onAdvancePreview: () => void;
  onStartPresent: () => void;
  onExport: (fmt: 'pptx' | 'pdf') => void;
}

const ICON_BUTTON =
  'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55 disabled:cursor-not-allowed disabled:opacity-30';
const NEUTRAL_ICON = `${ICON_BUTTON} text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]`;
const ACTIVE_ICON =
  'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]';

/** Compact icon-first authoring toolbar; secondary settings/export live in one menu. */
export const SlideEditorToolbar: React.FC<SlideEditorToolbarProps> = ({
  onAddBlock,
  onOpenChartBuilder,
  onInsertFlowchart,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  showGridGuides,
  onToggleGridGuides,
  overviewMode,
  onToggleOverview,
  slideTheme,
  onSelectTheme,
  maxRevealInFrame,
  previewStep,
  onAdvancePreview,
  onStartPresent,
  onExport,
}) => {
  return (
    <div
      data-testid="slide-editor-toolbar"
      className="no-print flex items-center justify-between gap-2 overflow-x-auto border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] px-3 py-1.5"
    >
      <div className="flex shrink-0 items-center gap-1" role="toolbar" aria-label="幻灯片编辑工具">
        <button
          type="button"
          onClick={() => onAddBlock('text')}
          title="添加文字 / 公式"
          aria-label="添加文字 / 公式"
          className={NEUTRAL_ICON}
        >
          <Type className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => onAddBlock('table')}
          title="添加表格"
          aria-label="添加表格"
          className={NEUTRAL_ICON}
        >
          <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => onAddBlock('image')}
          title="添加图片"
          aria-label="添加图片"
          className={NEUTRAL_ICON}
        >
          <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => onAddBlock('callout')}
          title="添加标注块"
          aria-label="添加标注块"
          className={NEUTRAL_ICON}
        >
          <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onOpenChartBuilder}
          title="插入图表"
          aria-label="插入图表"
          aria-haspopup="dialog"
          className={NEUTRAL_ICON}
        >
          <ChartColumnBig className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <span className="inline-flex shrink-0">
          <FlowchartInsertPopover onInsert={onInsertFlowchart} />
        </span>

        <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-[var(--md-sys-color-outline-variant)]" />

        <button
          type="button"
          disabled={!canUndo}
          onClick={onUndo}
          title="撤销 (Ctrl+Z)"
          aria-label="撤销"
          className={NEUTRAL_ICON}
        >
          <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          disabled={!canRedo}
          onClick={onRedo}
          title="重做 (Ctrl+Y)"
          aria-label="重做"
          className={NEUTRAL_ICON}
        >
          <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onToggleGridGuides}
          title="显示/隐藏 1920×1080 安全边距与对齐参考线（仅辅助视觉，不做自动排版）"
          aria-label={showGridGuides ? '隐藏参考线' : '显示参考线'}
          aria-pressed={showGridGuides}
          className={`${ICON_BUTTON} ${
            showGridGuides
              ? ACTIVE_ICON
              : 'hover:bg-[var(--md-sys-color-surface-container-high)]'
          }`}
        >
          <Grid3X3 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onToggleOverview}
          title="切换幻灯片总览网格视图"
          aria-label="幻灯片总览"
          aria-pressed={overviewMode}
          className={`${ICON_BUTTON} ${
            overviewMode
              ? ACTIVE_ICON
              : 'hover:bg-[var(--md-sys-color-surface-container-high)]'
          }`}
        >
          <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onStartPresent}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--md-sys-color-secondary-container)] px-3 py-1.5 text-jj-11-5 font-medium text-[var(--md-sys-color-on-secondary-container)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55"
          title="全屏演示播放（支持方向键与空格）"
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          <span>播放演示</span>
        </button>
        <SlideSettingsMenu
          slideTheme={slideTheme}
          onSelectTheme={onSelectTheme}
          maxRevealInFrame={maxRevealInFrame}
          previewStep={previewStep}
          onAdvancePreview={onAdvancePreview}
          onExport={onExport}
        />
      </div>
    </div>
  );
};
