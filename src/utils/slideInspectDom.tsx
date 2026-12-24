import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { SlideFrame } from '@/types/models';
import {
  SLIDE_THEMES,
  SlideBlockBody,
  slideBlockPaddingClass,
} from '@/components/slide/slidePresets';
import { slideBlockFrameStyle } from '@/components/slide/slideBlockStyle';

/**
 * Real DOM markup used for the PNG returned to the model by the visual
 * inspector. Unlike the old canvas text renderer this goes through
 * MathMarkdown / KaTeX and mirrors the actual editor block layout.
 */
const SlideInspectFrame: React.FC<{ frame: SlideFrame; frameIndex?: number | null }> = ({
  frame,
  frameIndex,
}) => {
  const theme = SLIDE_THEMES.paper;
  return (
    <div
      className="slide-paper-scope"
      style={{
        width: 1920,
        height: 1080,
        position: 'relative',
        overflow: 'hidden',
        backgroundColor: theme.bg,
        color: theme.text,
        fontFamily: '"Microsoft YaHei", "Segoe UI", system-ui, sans-serif',
      }}
    >
      {theme.accentBar && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            height: 10,
            background: theme.accentBar,
          }}
        />
      )}
      {frame.blocks.filter(b => !b.hidden).map((blk) => (
        <div
          key={blk.id}
          style={{
            position: 'absolute',
            ...slideBlockFrameStyle(blk, theme),
          }}
          className={`${slideBlockPaddingClass(blk)} rounded-3xl border overflow-hidden`}
        >
          <SlideBlockBody blk={blk} theme={theme} />
        </div>
      ))}
      <div
        style={{
          position: 'absolute',
          left: 48,
          right: 48,
          bottom: 18,
          color: theme.muted,
          opacity: 0.75,
          fontSize: 19,
          display: 'flex',
          justifyContent: 'space-between',
          gap: 24,
        }}
      >
        <span
          style={{
            maxWidth: '70%',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {frame.title}
        </span>
        <span style={{ fontFamily: 'ui-monospace, Consolas, monospace' }}>
          P{(frameIndex ?? 0) + 1} · {frame.id} · 1920x1080
        </span>
      </div>
    </div>
  );
};

export function renderSlideInspectMarkup(
  frame: SlideFrame,
  frameIndex?: number | null,
): string {
  return renderToStaticMarkup(<SlideInspectFrame frame={frame} frameIndex={frameIndex} />);
}
