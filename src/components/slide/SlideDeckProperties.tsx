import React from 'react';
import { StickyNote } from 'lucide-react';
import type { CanvasDocument, SlideFrame } from '@/types/models';
import { SLIDE_THEMES, type SlideThemeId } from './slidePresets';

interface SlideDeckPropertiesProps {
  deckTitle: string;
  activeFrame: SlideFrame | undefined;
  framesCount: number;
  safeFrameIdx: number;
  slideTheme: SlideThemeId;
  onSelectTheme: (theme: SlideThemeId) => void;
  mutateDocument: (updater: (doc: CanvasDocument) => CanvasDocument) => void;
}

/** Deck/frame metadata shown in the inspector when no block is selected. */
export const SlideDeckProperties: React.FC<SlideDeckPropertiesProps> = ({
  deckTitle,
  activeFrame,
  framesCount,
  safeFrameIdx,
  slideTheme,
  onSelectTheme,
  mutateDocument,
}) => {
  return (
    <div className="space-y-4 text-xs">
      <div className="font-semibold text-[var(--md-sys-color-on-surface)]">
        幻灯片与文稿属性
      </div>

      <label className="block space-y-1">
        <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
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
        <>
          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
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

          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] flex items-center gap-1">
              <StickyNote className="w-3 h-3" />
              <span>演讲者备注 (Speaker Notes)</span>
            </span>
            <textarea
              rows={4}
              value={activeFrame.notes ?? ''}
              onChange={(e) => {
                const notes = e.target.value;
                mutateDocument((d) => ({
                  ...d,
                  slideDeck: {
                    ...d.slideDeck,
                    frames: d.slideDeck.frames.map((f, i) =>
                      i === safeFrameIdx ? { ...f, notes } : f,
                    ),
                  },
                }));
              }}
              placeholder="记录本页讲解口播要点或板书提醒（放映模式可按需展开）..."
              className="w-full p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] text-xs outline-none focus:border-[var(--md-sys-color-primary)] resize-y"
            />
          </label>
        </>
      )}

      <div className="space-y-1.5">
        <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
          幻灯片视觉主题
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {(['paper', 'academic', 'dark'] as SlideThemeId[]).map((tid) => (
            <button
              key={tid}
              type="button"
              onClick={() => onSelectTheme(tid)}
              className={`py-1.5 rounded-xl border text-[11px] transition-colors ${
                slideTheme === tid
                  ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/40 font-medium'
                  : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]'
              }`}
            >
              {SLIDE_THEMES[tid].label}
            </button>
          ))}
        </div>
      </div>

      <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]/60 text-[11.5px] text-[var(--md-sys-color-on-surface-variant)] leading-relaxed space-y-1">
        <div>• 点击画布上的任意元素即可拖拽移动、边缘缩放与精细编辑。</div>
        <div>• 系统严格保留 AI 与你手动排布的精确坐标，不会自动重排。</div>
        <div>• 点顶栏「播放演示」可进入全屏放映，方向键/空格翻页揭晓。</div>
      </div>
    </div>
  );
};
