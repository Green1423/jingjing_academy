import { usePanelPresence } from '@/utils/motion';
import React, { useState } from 'react';
import { Copy, Layers, PanelRightClose, PanelRightOpen, Trash2, X } from 'lucide-react';
import type { CanvasDocument, SlideBlock, SlideFrame } from '@/types/models';
import type { SlideThemeId } from './slidePresets';
import type { UpdateActiveFrameBlocks } from './slideEditorTypes';
import { SlideBlockContentEditor } from './SlideBlockContentEditors';
import { SlideBlockGeometryEditor } from './SlideBlockGeometryEditor';
import { SlideDeckProperties } from './SlideDeckProperties';
import { slideMarkdownDiagramKind } from './slideDiagramMarkdown';
import { getViewportProfile } from '@/hooks/useViewportProfile';

interface SlideInspectorProps {
  selectedBlock: SlideBlock | null;
  activeFrame: SlideFrame | undefined;
  framesCount: number;
  safeFrameIdx: number;
  deckTitle: string;
  slideTheme: SlideThemeId;
  onSelectTheme: (theme: SlideThemeId) => void;
  updateActiveFrameBlocks: UpdateActiveFrameBlocks;
  onSelectBlock: (id: string | null) => void;
  onBringToFront: () => void;
  onDuplicateBlock: () => void;
  onImageUpload: (file: File | null) => void;
  mutateDocument: (updater: (doc: CanvasDocument) => CanvasDocument) => void;
}

/**
 * Right-hand (or bottom, on small screens) inspector. Shows block properties
 * when a block is selected, otherwise the deck/frame properties.
 */
export const SlideInspector: React.FC<SlideInspectorProps> = ({
  selectedBlock,
  activeFrame,
  framesCount,
  safeFrameIdx,
  deckTitle,
  slideTheme,
  onSelectTheme,
  updateActiveFrameBlocks,
  onSelectBlock,
  onBringToFront,
  onDuplicateBlock,
  onImageUpload,
  mutateDocument,
}) => {
  const selectedDiagramKind =
    selectedBlock?.content.kind === 'text'
      ? slideMarkdownDiagramKind(selectedBlock.content.markdown)
      : null;
  const [collapsed, setCollapsed] = useState(() => {
    const viewport = getViewportProfile();
    return viewport.width < 1280 || viewport.isCompact;
  });

  const inspector = usePanelPresence(!collapsed);

  if (!inspector.mounted) {
    return (
      <aside
        data-testid="slide-inspector-collapsed"
        data-collapsed="true"
        aria-label="幻灯片与文稿属性已收起"
        className="no-print flex shrink-0 items-center justify-center border-t border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] p-1.5 md:w-11 md:border-l md:border-t-0 xl:w-11"
      >
        <button
          type="button"
          data-testid="slide-inspector-expand"
          onClick={() => setCollapsed(false)}
          title="展开幻灯片与文稿属性"
          aria-label="展开幻灯片与文稿属性"
          aria-expanded="false"
          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55"
        >
          <PanelRightOpen className="h-4 w-4" aria-hidden="true" />
        </button>
      </aside>
    );
  }

  return (
    <aside
      key="properties"
      {...inspector.props}
      data-panel="inspector"
      data-testid="slide-inspector"
      data-collapsed="false"
      data-inspector-mode={selectedBlock ? 'block' : 'deck'}
      aria-label="幻灯片与文稿属性"
      className="no-print flex w-full md:w-72 xl:w-76 max-h-[45%] md:max-h-none shrink-0 flex-col p-3.5 md:p-4 gap-3.5 bg-[var(--md-sys-color-surface-container-low)] border-t md:border-t-0 md:border-l border-[var(--md-sys-color-outline-variant)] overflow-y-auto"
    >
      {selectedBlock ? (
        <>
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
              元素属性 ·{' '}
              {selectedDiagramKind === 'chart'
                ? '图表'
                : selectedDiagramKind === 'flowchart'
                  ? '流程图'
                  : selectedBlock.content.kind === 'text'
                    ? '文字/公式'
                    : selectedBlock.content.kind === 'table'
                      ? '表格'
                      : selectedBlock.content.kind === 'callout'
                        ? '标注块'
                        : '图片'}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                data-testid="slide-inspector-collapse"
                onClick={() => setCollapsed(true)}
                className="jj-btn-sm jj-btn-icon p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55"
                title="收起属性侧栏"
                aria-label="收起幻灯片与文稿属性"
                aria-expanded="true"
              >
                <PanelRightClose className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onBringToFront}
                className="jj-btn-sm jj-btn-icon p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                title="置于顶层"
              >
                <Layers className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onDuplicateBlock}
                className="jj-btn-sm jj-btn-icon p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                title="复制元素"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  updateActiveFrameBlocks((bs) => bs.filter((b) => b.id !== selectedBlock.id));
                  onSelectBlock(null);
                }}
                className="jj-btn-sm jj-btn-icon p-1.5 rounded-full text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]"
                title="删除元素"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onSelectBlock(null)}
                className="jj-btn-sm jj-btn-icon xl:hidden p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                title="收起面板"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Reveal Order */}
          <div className="space-y-1.5">
            <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
              演示揭晓顺序 (Reveal Order)
            </div>
            <div className="grid grid-cols-5 gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container)]">
              {[0, 1, 2, 3, 4].map((ord) => (
                <button
                  key={ord}
                  type="button"
                  onClick={() =>
                    updateActiveFrameBlocks((bs) =>
                      bs.map((b) =>
                        b.id === selectedBlock.id ? { ...b, revealOrder: ord } : b,
                      ),
                    )
                  }
                  className={`py-1 rounded-full text-jj-10-5 font-medium ${
                    selectedBlock.revealOrder === ord
                      ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                      : 'text-[var(--md-sys-color-on-surface-variant)]'
                  }`}
                >
                  {ord === 0 ? '即时' : `S${ord}`}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
              揭晓动效
            </div>
            <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-[var(--md-sys-color-surface-container)]">
              {([
                ['rise', '上浮'],
                ['fade', '淡入'],
                ['wipe', '擦除'],
                ['zoom', '缩放'],
              ] as const).map(([effect, label]) => (
                <button
                  key={effect}
                  type="button"
                  data-testid={`slide-reveal-effect-${effect}`}
                  aria-pressed={(selectedBlock.revealEffect ?? 'rise') === effect}
                  onClick={() =>
                    updateActiveFrameBlocks((bs) =>
                      bs.map((b) =>
                        b.id === selectedBlock.id ? { ...b, revealEffect: effect } : b,
                      ),
                    )
                  }
                  className={`py-1 rounded-xl text-jj-10-5 font-medium ${
                    (selectedBlock.revealEffect ?? 'rise') === effect
                      ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                      : 'text-[var(--md-sys-color-on-surface-variant)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <SlideBlockContentEditor
            selectedBlock={selectedBlock}
            updateActiveFrameBlocks={updateActiveFrameBlocks}
            onImageUpload={onImageUpload}
          />

          <SlideBlockGeometryEditor
            selectedBlock={selectedBlock}
            updateActiveFrameBlocks={updateActiveFrameBlocks}
          />
        </>
      ) : (
        <SlideDeckProperties
          deckTitle={deckTitle}
          activeFrame={activeFrame}
          framesCount={framesCount}
          safeFrameIdx={safeFrameIdx}
          slideTheme={slideTheme}
          onSelectTheme={onSelectTheme}
          onCollapse={() => setCollapsed(true)}
          mutateDocument={mutateDocument}
        />
      )}
    </aside>
  );
};
