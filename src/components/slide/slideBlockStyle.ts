import type { CSSProperties } from 'react';
import { CALLOUT_TONE_COLORS } from '@/theme/palette';
import type { SlideBlock, SlideBlockStyle, SlideTone } from '@/types/models';
import type { SlideThemeSpec } from './slidePresets';

export function slideColors(style: SlideBlockStyle = {}, theme: SlideThemeSpec) {
  const tone = style.tone;
  if (tone && Object.hasOwn(CALLOUT_TONE_COLORS, tone)) {
    return CALLOUT_TONE_COLORS[tone][theme.id === 'dark' ? 'dark' : 'light'];
  }
  return { bg: theme.cardBg, border: theme.cardBorder, title: theme.muted, body: theme.text };
}

export function textBoxStyle(style: SlideBlockStyle = {}, theme: SlideThemeSpec): CSSProperties {
  const colors = slideColors(style, theme);
  const border = style.border === false || style.shape ? 'transparent'
    : style.border && !style.tone ? theme.muted : colors.border;
  return {
    backgroundColor: style.shape || style.fill === false ? 'transparent' : colors.bg,
    borderColor: border,
    borderRadius: style.rounded === false || style.shape ? 0 : undefined,
    color: colors.body,
  };
}

import { fonts as slideFonts } from '@/utils/markdownTypography';
export { slideFonts };

export function slidePaletteVars(theme: SlideThemeSpec) {
  const colors: Record<string, string> = {};
  for (const key of Object.keys(CALLOUT_TONE_COLORS) as SlideTone[]) {
    const tone = slideColors({ tone: key }, theme);
    colors['--slide-ink-' + key] = tone.title;
    colors['--slide-highlight-' + key] = tone.bg;
  }
  return colors;
}

export function slideTypeStyle(style: SlideBlockStyle = {}, theme: SlideThemeSpec): CSSProperties {
  const tone = (key: SlideTone) => slideColors({ tone: key }, theme);
  return {
    fontFamily: style.font && slideFonts[style.font]?.[1],
    fontWeight: style.bold ? 700 : undefined,
    fontStyle: style.italic ? 'italic' : undefined,
    textDecoration: [style.underline && 'underline', style.strike && 'line-through'].filter(Boolean).join(' '),
    textShadow: style.shadow ? '0.06em 0.08em 0.09em color-mix(in srgb, currentColor 40%, transparent)' : undefined,
    color: style.ink ? tone(style.ink).title : undefined,
    ...{ '--slide-mark': style.highlight ? tone(style.highlight).bg : undefined },
    textAlign: style.align === 'distribute' ? 'justify' : style.align,
    textAlignLast: style.align === 'distribute' ? 'justify' : undefined,
    writingMode: style.vertical ? 'vertical-rl' : undefined,
    paddingInlineStart: Math.min(style.indent ?? 0, 8) * 1.2 + 'em',
  };
}

/** Shared by editor and presentation. */
export function slideBlockFrameStyle(blk: SlideBlock, theme: SlideThemeSpec): CSSProperties {
  return {
    left: blk.x, top: blk.y, width: blk.width, height: blk.height,
    ...(blk.content.kind === 'callout' || blk.content.kind === 'image'
      ? { backgroundColor: 'transparent', borderColor: 'transparent' }
      : textBoxStyle(blk.style, theme)),
  };
}

/** Percentage-based box style for the miniature overview / thumbnail previews. */
export function slideBlockPercentStyle(blk: SlideBlock, theme: SlideThemeSpec): CSSProperties {
  return {
    ...(blk.style ? { ...textBoxStyle(blk.style, theme), borderStyle: 'solid', borderWidth: 1 } : {}),
    left: `${(blk.x / 1920) * 100}%`,
    top: `${(blk.y / 1080) * 100}%`,
    width: `${(blk.width / 1920) * 100}%`,
    height: `${(blk.height / 1080) * 100}%`,
  };
}
