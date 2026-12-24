import React from 'react';
import { PanelRightClose } from 'lucide-react';
import type { CanvasDocument, SlideFrame } from '@/types/models';

interface SlideDeckPropertiesProps {
  deckTitle: string;
  activeFrame: SlideFrame | undefined;
  framesCount: number;
  safeFrameIdx: number;
  onCollapse: () => void;
  mutateDocument: (updater: (doc: CanvasDocument) => CanvasDocument) => void;
}

/** Deck/frame metadata shown in the inspector when no block is selected. */
export const SlideDeckProperties: React.FC<SlideDeckPropertiesProps> = ({
  deckTitle,
  activeFrame,
  framesCount,
  safeFrameIdx,
  onCollapse,
  mutateDocument,
}) => {
  return (
    <div className="space-y-4 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="font-semibold text-[var(--md-sys-color-on-surface)]">
          页面属性
        </div>
        <button
          type="button"
          data-testid="slide-inspector-collapse"
          onClick={onCollapse}
          title="收起幻灯片与文稿属性侧栏"
          aria-label="收起幻灯片与文稿属性"
          aria-expanded="true"
          className="-mr-1 inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55"
        >
          <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      <label className="block space-y-1">
        <span className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
          整套 PPT 标题
        </span>
        <input
          type="text"
          value={deckTitle}
          onChange={(e) => {
            const title = e.target.value;
            mutateDocument((d) => ({
              ...d,
              slideDeck: { ...d.slideDeck, title },
            }));
          }}
          className="w-full px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
        />
      </label>

      {activeFrame && (
        <label className="block space-y-1">
          <span className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
            当前页标题（第 {safeFrameIdx + 1} / {framesCount} 页）
          </span>
          <input
            type="text"
            value={activeFrame.title}
            onChange={(e) => {
              const title = e.target.value;
              mutateDocument((d) => ({
                ...d,
                slideDeck: {
                  ...d.slideDeck,
                  frames: d.slideDeck.frames.map((f, i) =>
                    i === safeFrameIdx ? { ...f, title } : f,
                  ),
                },
              }));
            }}
            className="w-full px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
          />
        </label>
      )}
    </div>
  );
};
