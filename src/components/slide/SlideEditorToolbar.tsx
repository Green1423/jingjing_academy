import React from 'react';
import {
  ChartColumnBig,
  Download,
  Eye,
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
import { StageActionControls } from '@/components/StageActionControls';
import { FlowchartInsertPopover } from '@/components/diagram/FlowchartInsertPopover';
import type { FlowchartNodeKind } from '@/utils/flowchartCatalog';
import { SLIDE_THEMES, type SlideThemeId } from './slidePresets';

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

/** Top toolbar of the Slide Studio: block creation, history, view modes, theme, playback and export. */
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
    <div className="no-print px-3.5 py-2 border-b border-[var(--md-sys-color-outline-variant)] flex items-center justify-between gap-2 overflow-x-auto bg-[var(--md-sys-color-surface-container-low)]">
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => onAddBlock('text')}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs whitespace-nowrap bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
        >
          <Type className="w-3.5 h-3.5" />
          <span>+ 文字/公式</span>
        </button>
        <button
          type="button"
          onClick={() => onAddBlock('table')}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs whitespace-nowrap bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
        >
          <Table2 className="w-3.5 h-3.5" />
          <span>+ 表格</span>
        </button>
        <button
          type="button"
          onClick={() => onAddBlock('image')}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs whitespace-nowrap bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
        >
          <ImageIcon className="w-3.5 h-3.5" />
          <span>+ 图片</span>
        </button>
        <button
          type="button"
          onClick={() => onAddBlock('callout')}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs whitespace-nowrap bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
        >
          <MessageSquarePlus className="w-3.5 h-3.5" />
          <span>+ 标注块</span>
        </button>
        <button
          type="button"
          onClick={onOpenChartBuilder}
          title="插入图表"
          aria-label="插入图表"
          aria-haspopup="dialog"
          className="inline-flex shrink-0 items-center justify-center p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors"
        >
          <ChartColumnBig className="w-3.5 h-3.5" />
        </button>
        <span className="inline-flex shrink-0">
          <FlowchartInsertPopover onInsert={onInsertFlowchart} />
        </span>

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
        <button
          type="button"
          onClick={onToggleGridGuides}
          className={`p-1.5 rounded-full transition-colors ${
            showGridGuides
              ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
              : 'hover:bg-[var(--md-sys-color-surface-container-high)]'
          }`}
          title="显示/隐藏 1920×1080 安全边距与对齐参考线（仅辅助视觉，不做自动排版）"
        >
          <Grid3X3 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onToggleOverview}
          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs transition-colors whitespace-nowrap ${
            overviewMode
              ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium'
              : 'hover:bg-[var(--md-sys-color-surface-container-high)]'
          }`}
          title="切换幻灯片总览网格视图"
        >
          <LayoutGrid className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">总览</span>
        </button>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {/* Theme Switcher */}
        <div className="hidden lg:flex items-center gap-0.5 p-0.5 rounded-full bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]">
          {(['paper', 'academic', 'dark'] as SlideThemeId[]).map((tid) => (
            <button
              key={tid}
              type="button"
              onClick={() => onSelectTheme(tid)}
              className={`px-2.5 py-1 rounded-full text-jj-11 transition-colors ${
                slideTheme === tid
                  ? 'bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] font-medium'
                  : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
              }`}
            >
              {SLIDE_THEMES[tid].label}
            </button>
          ))}
        </div>

        {maxRevealInFrame > 0 && (
          <button
            type="button"
            onClick={onAdvancePreview}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap ${
              previewStep !== null
                ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)]'
                : 'bg-[var(--md-sys-color-surface-container-high)]'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{previewStep === null ? '揭晓预演' : `Step ${previewStep}/${maxRevealInFrame}`}</span>
          </button>
        )}

        <StageActionControls stage="slide" />

        <button
          type="button"
          onClick={onStartPresent}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] hover:opacity-90"
          title="全屏演示播放（支持方向键与空格）"
        >
          <Play className="w-3.5 h-3.5" />
          <span>播放演示</span>
        </button>

        <button
          type="button"
          onClick={() => void onExport('pptx')}
          className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
        >
          <Download className="w-3.5 h-3.5" />
          <span>导出 .pptx</span>
        </button>
        <button
          type="button"
          onClick={() => void onExport('pdf')}
          className="px-2.5 py-1.5 rounded-full text-xs whitespace-nowrap bg-[var(--md-sys-color-surface-container-high)]"
        >
          .pdf
        </button>
      </div>
    </div>
  );
};
