import React from 'react';
import { PanelRightClose, StickyNote } from 'lucide-react';
import type { CanvasDocument, SlideFrame } from '@/types/models';
import { isPlaceholderSpeakerNotes } from '@/utils/slideReadiness';
import { SLIDE_THEMES, type SlideThemeId } from './slidePresets';

interface SlideDeckPropertiesProps {
  deckTitle: string;
  activeFrame: SlideFrame | undefined;
  framesCount: number;
  safeFrameIdx: number;
  slideTheme: SlideThemeId;
  onSelectTheme: (theme: SlideThemeId) => void;
  onCollapse: () => void;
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
  onCollapse,
  mutateDocument,
}) => {
  const notesMissing = activeFrame ? isPlaceholderSpeakerNotes(activeFrame.notes) : false;
  return (
    <div className="space-y-4 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="font-semibold text-[var(--md-sys-color-on-surface)]">
          幻灯片与文稿属性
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
        <>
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

          <label className="block space-y-1">
            <span className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] flex items-center gap-1">
              <StickyNote className="w-3 h-3" />
              <span>讲稿 (Speaker Notes)</span>
              <span
                className={`ml-auto text-jj-10-5 font-medium ${
                  notesMissing
                    ? 'text-[var(--md-sys-color-tertiary)]'
                    : 'text-[var(--md-sys-color-mastery)]'
                }`}
              >
                {notesMissing ? '本页待补充' : '本页已就绪'}
              </span>
            </span>
            <textarea
              rows={5}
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
              placeholder="写下本页完整口播讲稿（120~260 字）… 讲解前需为每一页补齐讲稿，放映时可按需展开提词。"
              className="w-full p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] text-xs outline-none focus:border-[var(--md-sys-color-primary)] resize-y"
            />
            <span className="block text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              Slide 模式下需先定稿整套 Slide 并为每一页写好讲稿，再开始讲解。
            </span>
          </label>
        </>
      )}

      <div className="space-y-1.5">
        <span className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
          幻灯片视觉主题
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {(['paper', 'academic', 'dark'] as SlideThemeId[]).map((tid) => (
            <button
              key={tid}
              type="button"
              onClick={() => onSelectTheme(tid)}
              className={`py-1.5 rounded-xl border text-jj-11 transition-colors ${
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

      <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]/60 text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed space-y-1">
        <div>• 点击画布上的任意元素即可拖拽移动、边缘缩放与精细编辑。</div>
        <div>• 系统严格保留 AI 与你手动排布的精确坐标，不会自动重排。</div>
        <div>• 点顶栏「播放演示」可进入全屏放映，方向键/空格翻页揭晓。</div>
      </div>
    </div>
  );
};
