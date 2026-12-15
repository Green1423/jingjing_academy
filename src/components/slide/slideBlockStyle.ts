import type { CSSProperties } from 'react';
import type { SlideBlock } from '@/types/models';
import type { SlideThemeSpec } from './slidePresets';

/** Inline box style shared by editor-stage blocks and presentation blocks. */
export function slideBlockFrameStyle(blk: SlideBlock, theme: SlideThemeSpec): CSSProperties {
  return {
    left: blk.x,
    top: blk.y,
    width: blk.width,
    height: blk.height,
    backgroundColor:
      blk.content.kind === 'callout' || blk.content.kind === 'image' ? 'transparent' : theme.cardBg,
    borderColor:
      blk.content.kind === 'callout' || blk.content.kind === 'image'
        ? 'transparent'
        : theme.cardBorder,
  };
}

/** Percentage-based box style for the miniature overview / thumbnail previews. */
export function slideBlockPercentStyle(blk: SlideBlock): CSSProperties {
  return {
    left: `${(blk.x / 1920) * 100}%`,
    top: `${(blk.y / 1080) * 100}%`,
    width: `${(blk.width / 1920) * 100}%`,
    height: `${(blk.height / 1080) * 100}%`,
  };
}
