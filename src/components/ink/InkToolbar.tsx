import type { FC } from 'react';
import { Table2, ChartColumnBig, Image as ImageIcon, MousePointer2, Ruler, Sigma, Type } from 'lucide-react';
import type { PaperPattern, PaperTheme } from '@/types/models';
import type { InkActiveTool, InkToolConfig } from './inkTypes';
import { InkBallpointPopover } from './InkBallpointPopover';
import { InkHighlighterPopover } from './InkHighlighterPopover';
import { InkShapePopover } from './InkShapePopover';
import { InkEraserPopover } from './InkEraserPopover';
import { InkPaperPopover } from './InkPaperPopover';
import { ImageSourceMenu } from '../MaterialImagePicker';
import { FlowchartInsertButton } from '@/components/diagram/FlowchartInsertButton';
import type { InsertFlowchart } from '@/components/diagram/FlowchartInsertButton';

interface InkToolbarProps {
  config: InkToolConfig;
  onChange: (next: InkToolConfig) => void;
  onClearAll: () => void;
  strokeCount: number;
  onAddText?: () => void;
  onAddImage?: () => void;
  onInsertMathImage?: () => void;
  paperTheme?: PaperTheme;
  paperPattern?: PaperPattern;
  onPaperChange?: (theme: PaperTheme, pattern: PaperPattern) => void;
  onInsertFlowchart?: InsertFlowchart;
  onMaterialImage?: (file: File) => void;
  onOpenTable?: () => void;
  onOpenChart?: () => void;
}

/**
 * Reference-matched Handwriting & Annotation Toolbar:
 * Ballpoint Pen (curve preview + stepped width + opacity + colors),
 * Highlighter (bar preview + width + opacity + straight-line toggle),
 * Eraser (Stroke / Precision / Clear All),
 * Shapes (10 exact shapes + width + opacity + colors),
 * Optional Page Background Picker (Light/Dark + Blank/Lined/Grid/Dot).
 */
export const InkAnnotationToolbar: FC<InkToolbarProps> = ({
  config,
  onChange,
  onClearAll,
  strokeCount,
  onAddText,
  onAddImage,
  onInsertMathImage,
  paperTheme,
  paperPattern,
  onPaperChange,
  onInsertFlowchart,
  onMaterialImage,
  onOpenTable,
  onOpenChart,
}) => {
  const setTool = (activeTool: InkActiveTool) => onChange({ ...config, activeTool });
  const pointerActive = config.activeTool === 'pointer';

  return (
    <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container-low)]/95 border border-[var(--md-sys-color-outline-variant)] shadow-lg text-xs">
      {/* Pointer / Select Mode */}
      <button
        type="button"
        onClick={() => setTool('pointer')}
        className={`p-1.5 rounded-full transition-colors ${
          pointerActive
            ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
            : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
        }`}
        title="浏览 / 拖拽卡片模式"
        aria-label="浏览 / 拖拽卡片模式"
        aria-pressed={pointerActive}
      >
        <MousePointer2 className="w-3.5 h-3.5" />
      </button>

      {/* 1. Ballpoint Pen (圆珠笔) */}
      <InkBallpointPopover config={config} onChange={onChange} />

      {/* 2. Highlighter (荧光笔 + 直线绘制) */}
      <InkHighlighterPopover config={config} onChange={onChange} />

      {/* 3. Shapes (10 Reference Shapes) */}
      <InkShapePopover config={config} onChange={onChange} />

      {/* 3.5 Insert flowchart / chart diagram cards */}
      {onInsertFlowchart && <FlowchartInsertButton onInsert={onInsertFlowchart} />}
      {onOpenChart && <button type="button" onClick={onOpenChart} aria-haspopup="dialog"
        title="插入图表" aria-label="插入图表" className="rounded-full p-1.5 hover:bg-[var(--md-sys-color-surface-container-high)]">
        <ChartColumnBig className="size-3.5" /></button>}
      {onOpenTable && <button type="button" onClick={onOpenTable} aria-haspopup="dialog"
        title="插入表格" aria-label="插入表格" className="rounded-full p-1.5 hover:bg-[var(--md-sys-color-surface-container-high)]">
        <Table2 className="size-3.5" /></button>}

      {/* 4. Eraser (笔画擦除 / 精细擦除 / 全部擦除) */}
      <InkEraserPopover
        config={config}
        onChange={onChange}
        onClearAll={onClearAll}
        strokeCount={strokeCount}
      />

      {/* 4.5 Interactive Straight-Edge Ruler Toggle (直尺) */}
      <button
        type="button"
        onClick={() => {
          const nextRuler = !config.rulerEnabled;
          onChange({
            ...config,
            rulerEnabled: nextRuler,
            activeTool: nextRuler && config.activeTool === 'pointer' ? 'ballpoint' : config.activeTool,
          });
        }}
        className={`p-1.5 rounded-full transition-colors ${
          config.rulerEnabled
            ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
            : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
        }`}
        aria-pressed={!!config.rulerEnabled}
        title={config.rulerEnabled ? '隐藏直尺' : '显示直尺（可拖动旋转，贴近尺边自动画直线）'}
      >
        <Ruler className="w-3.5 h-3.5" />
      </button>

      {/* 4.6 Add Text & Add Image placed directly inside the Pen/Eraser bar */}
      {onAddText && (
        <button
          type="button"
          onClick={() => {
            if (config.activeTool !== 'pointer') {
              onChange({ ...config, activeTool: 'pointer' });
            }
            onAddText();
          }}
          className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors"
          title="添加文本（支持 Markdown 与 LaTeX）"
        >
          <Type className="w-3.5 h-3.5" />
        </button>
      )}
      {onAddImage && onMaterialImage && (
        <ImageSourceMenu onLocal={() => {
          if (!pointerActive) setTool('pointer');
          onAddImage();
        }} onPick={file => {
          if (!pointerActive) setTool('pointer');
          onMaterialImage(file);
        }}>
          <button type="button" title="添加图片到画布" aria-label="添加图片到画布"
            className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]">
            <ImageIcon className="size-3.5" />
          </button>
        </ImageSourceMenu>
      )}
      {onInsertMathImage && (
        <button
          type="button"
          data-testid="ink-insert-math-image"
          onClick={() => {
            if (config.activeTool !== 'pointer') onChange({ ...config, activeTool: 'pointer' });
            onInsertMathImage();
          }}
          className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-primary)] transition-colors"
          title="插入数学图像"
          aria-label="插入数学图像"
        >
          <Sigma className="w-3.5 h-3.5" />
        </button>
      )}

      {/* 5. Optional Page Background Picker matching reference screenshot */}
      {paperTheme && paperPattern && onPaperChange && (
        <InkPaperPopover
          paperTheme={paperTheme}
          paperPattern={paperPattern}
          onPaperChange={onPaperChange}
        />
      )}
    </div>
  );
};
