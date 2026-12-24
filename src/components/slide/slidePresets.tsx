import React, { useLayoutEffect, useRef, useState } from 'react';
import type { SlideBlock } from '@/types/models';
import { InlineMath, MathMarkdown } from '@/components/MathMarkdown';
import {
  CALLOUT_TONE_COLORS,
  SLIDE_IMAGE_SURFACES,
  SLIDE_THEME_COLORS,
} from '@/theme/palette';
import { slideTypeStyle, slidePaletteVars } from './slideBlockStyle';
import { decorateSlideText } from './slideTextDom';
import { ShapeIcon } from './SlideShape';
import { slideMarkdownHasDiagram } from './slideDiagramMarkdown';

export type SlideThemeId = 'paper' | 'dark' | 'academic';

export interface SlideThemeSpec {
  id: SlideThemeId;
  label: string;
  bg: string;
  text: string;
  muted: string;
  cardBg: string;
  cardBorder: string;
  tableHeadBg: string;
  tableRowBg: string;
  tableAltBg: string;
  tableBorder: string;
  accentBar?: string;
}

export const SLIDE_THEMES: Record<SlideThemeId, SlideThemeSpec> = {
  paper: { id: 'paper', label: '纸感浅色', ...SLIDE_THEME_COLORS.paper },
  academic: { id: 'academic', label: '学术蓝白', ...SLIDE_THEME_COLORS.academic },
  dark: { id: 'dark', label: '深邃暗色', ...SLIDE_THEME_COLORS.dark },
};

const textPalette = {
  paper: slidePaletteVars(SLIDE_THEMES.paper),
  dark: slidePaletteVars(SLIDE_THEMES.dark),
  academic: slidePaletteVars(SLIDE_THEMES.academic),
};

export const CALLOUT_TONES: Record<
  string,
  {
    label: string;
    swatch: string;
    light: { bg: string; border: string; title: string; body: string };
    dark: { bg: string; border: string; title: string; body: string };
  }
> = {
  amber: {
    label: '琥珀要点',
    ...CALLOUT_TONE_COLORS.amber,
  },
  cobalt: {
    label: '蓝调直觉',
    ...CALLOUT_TONE_COLORS.cobalt,
  },
  emerald: {
    label: '翠绿结论',
    ...CALLOUT_TONE_COLORS.emerald,
  },
  rose: {
    label: '警示易错',
    ...CALLOUT_TONE_COLORS.rose,
  },
};

export type DragState = {
  pointerId: number;
  mode: 'move' | 'resize-se' | 'resize-e' | 'resize-s';
  blockId: string;
  startClientX: number;
  startClientY: number;
  origX: number;
  origY: number;
  origW: number;
  origH: number;
};

export function snap10(v: number): number {
  return Math.round(v / 10) * 10;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function slideBlockPaddingClass(blk: SlideBlock): string {
  if (blk.content.kind === 'callout' || blk.content.kind === 'image') {
    return 'p-0';
  }
  if (blk.height <= 145) {
    return 'px-6 py-2.5';
  }
  if (blk.height <= 230) {
    return 'px-6 py-4';
  }
  return 'px-6 py-5';
}

export const SlideBlockBody: React.FC<{ blk: SlideBlock; theme: SlideThemeSpec }> = ({
  blk,
  theme,
}) => {
  const isDark = theme.id === 'dark';
  const containerRef = useRef<HTMLDivElement>(null);
  const [fitFactor, setFitFactor] = useState(1.0);

  const source = blk.content.kind === 'text' ? blk.content.markdown : '';
  useLayoutEffect(() => {
    if (source && containerRef.current && blk.style?.runs?.length) {
      return decorateSlideText(containerRef.current, source, blk.style.runs, theme);
    }
  }, [source, blk.style?.runs, theme]);

  // Content signature to re-run auto-fit whenever text/rows/dimensions/fontScale change
  const contentSig =
    blk.content.kind === 'text'
      ? `${blk.width}x${blk.height}:${blk.fontScale ?? 1}:${JSON.stringify(blk.style)}:${blk.content.markdown}`
      : blk.content.kind === 'callout'
        ? `${blk.width}x${blk.height}:${blk.content.title}:${blk.content.body}`
        : blk.content.kind === 'table'
          ? `${blk.width}x${blk.height}:${blk.content.headers.length}x${blk.content.rows.length}:${blk.content.rows[0]?.join('|') ?? ''}`
          : '';

  useLayoutEffect(() => {
    setFitFactor(1.0);
  }, [contentSig]);

  useLayoutEffect(() => {
    if (blk.content.kind === 'image') return;
    const el = containerRef.current;
    if (!el) return;
    // Gently step down font scale if vertical content overflows box height, down to 0.58x,
    // so text is never silently clipped or cut in half while strictly preserving exact coordinates.
    const vertical = blk.style?.vertical;
    const overflow = vertical ? el.scrollWidth : el.scrollHeight;
    const capacity = vertical ? el.clientWidth : el.clientHeight;
    if (overflow > capacity + 3 && fitFactor > 0.58) {
      const ratio = capacity / Math.max(overflow, 1);
      const next = Math.max(0.58, Math.min(fitFactor - 0.06, fitFactor * Math.max(0.82, ratio)));
      if (next < fitFactor - 0.01) {
        setFitFactor(Number(next.toFixed(3)));
      }
    }
  }, [fitFactor, contentSig, blk.content.kind, blk.style?.vertical]);

  if (blk.content.kind === 'text') {
    const fScale = (blk.fontScale ?? 1.0) * fitFactor;
    const isCompactBanner = blk.height <= 145;
    const hasDiagram = slideMarkdownHasDiagram(blk.content.markdown);
    return (
      <div
        ref={containerRef}
        style={{ ...textPalette[theme.id], ...{ '--slide-base': 25 * (blk.fontScale || 1) }, ...slideTypeStyle(blk.style, theme), fontSize: Math.max(8, Math.round(25 * fScale)) }}
        className={`relative h-full w-full overflow-auto pr-0.5 ${
          isCompactBanner || blk.style?.shape ? 'flex flex-col justify-center' : ''
        }`}
      >
        {/* Theme changes must re-hydrate diagrams so Mermaid/ECharts re-read the new colors. */}
        <MathMarkdown
          key={hasDiagram ? theme.id : undefined}
          slideFormatting content={blk.content.markdown}
          className={`!text-[1em] !leading-[1.48] [&>*:first-child]:!mt-0 [&>*:last-child]:!mb-0 [&_h1]:!mt-0 [&_h1]:!text-[1.6em] [&_h1]:!leading-[1.18] [&_h1]:!font-bold [&_h1]:!mb-1.5 [&_h2]:!mt-0 [&_h2]:!text-[1.32em] [&_h2]:!leading-[1.25] [&_h2]:!font-semibold [&_h2]:!mb-1.5 [&_h3]:!mt-0 [&_h3]:!text-[1.12em] [&_h3]:!font-semibold [&_h3]:!mb-1 [&_p]:!my-1 [&_ul]:!space-y-1.5 [&_ol]:!space-y-1.5 [&_.katex-display]:!text-[0.86em] [&_.katex-display]:!my-2 ${
            hasDiagram ? 'slide-diagram-content' : ''
          }`}
        />
      </div>
    );
  }

  if (blk.content.kind === 'table') {
    const rowCount = blk.content.rows.length;
    const baseCellPx = rowCount >= 11 ? 18 : rowCount >= 8 ? 20 : 22;
    const cellPx = Math.max(13, Math.round(baseCellPx * fitFactor));
    const cellPadCls = rowCount >= 10 ? 'px-3.5 py-1.5' : rowCount >= 7 ? 'px-4 py-2' : 'px-5 py-3';
    return (
      <div ref={containerRef} className="h-full overflow-auto">
        <table
          style={{ borderColor: theme.tableBorder, fontSize: `${cellPx}px` }}
          className="w-full border-collapse rounded-2xl overflow-hidden leading-snug"
        >
          <thead>
            <tr style={{ backgroundColor: theme.tableHeadBg, color: theme.text }}>
              {blk.content.headers.map((h, i) => (
                <th
                  key={i}
                  style={{ borderColor: theme.tableBorder }}
                  className={`${cellPadCls} text-left font-semibold border`}
                >
                  <InlineMath text={h} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {blk.content.rows.map((row, ri) => (
              <tr
                key={ri}
                style={{
                  backgroundColor: ri % 2 === 0 ? theme.tableRowBg : theme.tableAltBg,
                  color: theme.text,
                }}
              >
                {row.map((cell, ci) => (
                  <td
                    key={ci}
                    style={{ borderColor: theme.tableBorder }}
                    className={`${cellPadCls} border align-top`}
                  >
                    <InlineMath text={cell} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (blk.content.kind === 'callout') {
    const toneSpec = CALLOUT_TONES[blk.content.tone] ?? CALLOUT_TONES.amber;
    const palette = isDark ? toneSpec.dark : toneSpec.light;
    const compact = blk.height <= 170;
    const titlePx = Math.max(17, Math.round(28 * fitFactor));
    const bodyPx = Math.max(14, Math.round(23 * fitFactor));
    return (
      <div
        ref={containerRef}
        style={{
          backgroundColor: palette.bg,
          borderColor: palette.border,
          color: palette.body,
        }}
        className={`h-full ${compact ? 'px-5 py-3.5' : 'px-6 py-5'} rounded-3xl border-2 flex flex-col overflow-y-auto`}
      >
        <div
          style={{ color: palette.title, fontSize: `${titlePx}px` }}
          className="font-semibold leading-snug mb-2 shrink-0"
        >
          <span className="slide-run" data-slide-start={4}><InlineMath text={blk.content.title} /></span>
        </div>
        <div data-slide-base={blk.content.title ? blk.content.title.length + 6 : 0}
          className="flex-1 min-h-0" style={{ fontSize: `${bodyPx}px` }}>
          <MathMarkdown
            slideFormatting content={blk.content.body}
            className="!text-[1em] !leading-[1.5] [&>*:first-child]:!mt-0 [&>*:last-child]:!mb-0 [&_p]:!my-1 [&_ul]:!space-y-1 [&_.katex-display]:!text-[0.84em]"
          />
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        backgroundColor: isDark ? SLIDE_IMAGE_SURFACES.dark : SLIDE_IMAGE_SURFACES.light,
        borderColor: theme.cardBorder,
      }}
      className="h-full flex flex-col items-center justify-center rounded-3xl border p-5 overflow-hidden"
    >
      {blk.content.src ? (
        <img
          src={blk.content.src}
          alt={blk.content.caption ?? 'Slide Image'}
          className="max-h-[82%] max-w-full object-contain rounded-xl"
          draggable={false}
        />
      ) : (
        <div className="text-jj-24 opacity-60">在右侧属性栏填写图片链接或上传本地图片</div>
      )}
      {blk.content.caption && (
        <span style={{ color: theme.muted }} className="mt-3 text-jj-22 text-center">
          <InlineMath text={blk.content.caption} />
        </span>
      )}
    </div>
  );
};

export function renderSlideBlockBody(
  blk: SlideBlock,
  theme: SlideThemeSpec,
  pageNumber: number,
): React.ReactNode {
  if (blk.style?.pageNumber) blk = { ...blk, content: { kind: 'text', markdown: String(pageNumber) } };
  return <>
    {blk.style?.shape && blk.content.kind === 'text' && <ShapeIcon shape={blk.style.shape} block={blk} theme={theme} />}
    <SlideBlockBody blk={blk} theme={theme} />
  </>;
}
