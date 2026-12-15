import React, { useLayoutEffect, useRef, useState } from 'react';
import type { SlideBlock, SlideFrame } from '@/types/models';
import { InlineMath, MathMarkdown } from '@/components/MathMarkdown';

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
  paper: {
    id: 'paper',
    label: '纸感浅色',
    bg: '#FAF9F6',
    text: '#1C1B1F',
    muted: '#5D6475',
    cardBg: 'rgba(255, 255, 255, 0.72)',
    cardBorder: 'rgba(28, 27, 31, 0.08)',
    tableHeadBg: '#E8EEF9',
    tableRowBg: '#FFFFFF',
    tableAltBg: '#F6F8FC',
    tableBorder: 'rgba(28, 27, 31, 0.12)',
  },
  academic: {
    id: 'academic',
    label: '学术蓝白',
    bg: '#F4F7FC',
    text: '#162033',
    muted: '#4E5D78',
    cardBg: 'rgba(255, 255, 255, 0.88)',
    cardBorder: 'rgba(54, 88, 153, 0.14)',
    tableHeadBg: '#DCE6F7',
    tableRowBg: '#FFFFFF',
    tableAltBg: '#F1F5FB',
    tableBorder: 'rgba(54, 88, 153, 0.16)',
    accentBar: 'linear-gradient(90deg, #365899 0%, #5B8DEF 100%)',
  },
  dark: {
    id: 'dark',
    label: '深邃暗色',
    bg: '#131722',
    text: '#EEF2FA',
    muted: '#9BA6BC',
    cardBg: 'rgba(255, 255, 255, 0.04)',
    cardBorder: 'rgba(255, 255, 255, 0.10)',
    tableHeadBg: '#222A3D',
    tableRowBg: '#192030',
    tableAltBg: '#1E2638',
    tableBorder: 'rgba(255, 255, 255, 0.12)',
    accentBar: 'linear-gradient(90deg, #6EA8FE 0%, #A78BFA 100%)',
  },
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
    swatch: '#D99B26',
    light: { bg: '#FDF5E6', border: 'rgba(217,155,38,0.55)', title: '#805700', body: '#3B2600' },
    dark: { bg: 'rgba(217,155,38,0.14)', border: 'rgba(245,188,78,0.45)', title: '#F6C76B', body: '#F3E8D2' },
  },
  cobalt: {
    label: '蓝调直觉',
    swatch: '#365899',
    light: { bg: '#EAF1FC', border: 'rgba(54,88,153,0.45)', title: '#1F3D7A', body: '#1A2942' },
    dark: { bg: 'rgba(91,141,239,0.15)', border: 'rgba(128,173,255,0.45)', title: '#9BC0FF', body: '#DCE8FF' },
  },
  emerald: {
    label: '翠绿结论',
    swatch: '#2E8B57',
    light: { bg: '#E9F7EF', border: 'rgba(46,139,87,0.45)', title: '#185A37', body: '#123925' },
    dark: { bg: 'rgba(52,211,153,0.14)', border: 'rgba(52,211,153,0.42)', title: '#6EE7B7', body: '#D9F7EA' },
  },
  rose: {
    label: '警示易错',
    swatch: '#D6455D',
    light: { bg: '#FDECEF', border: 'rgba(214,69,93,0.45)', title: '#8F1D32', body: '#47101B' },
    dark: { bg: 'rgba(244,114,132,0.15)', border: 'rgba(244,114,132,0.45)', title: '#FDA4AF', body: '#FFE4E8' },
  },
};

export type DragState = {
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

export function getRevealSteps(frame: SlideFrame | undefined): number[] {
  if (!frame) return [];
  const orders = Array.from(
    new Set(frame.blocks.map((b) => b.revealOrder).filter((n) => n > 0)),
  ).sort((a, b) => a - b);
  return orders;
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

  // Content signature to re-run auto-fit whenever text/rows/dimensions/fontScale change
  const contentSig =
    blk.content.kind === 'text'
      ? `${blk.width}x${blk.height}:${blk.fontScale ?? 1}:${blk.content.markdown}`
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
    if (el.scrollHeight > el.clientHeight + 3 && fitFactor > 0.58) {
      const ratio = el.clientHeight / Math.max(el.scrollHeight, 1);
      const next = Math.max(0.58, Math.min(fitFactor - 0.06, fitFactor * Math.max(0.82, ratio)));
      if (next < fitFactor - 0.01) {
        setFitFactor(Number(next.toFixed(3)));
      }
    }
  }, [fitFactor, contentSig, blk.content.kind]);

  if (blk.content.kind === 'text') {
    const fScale = (blk.fontScale ?? 1.0) * fitFactor;
    const isCompactBanner = blk.height <= 145;
    return (
      <div
        ref={containerRef}
        style={{ fontSize: `${Math.max(14, Math.round(25 * fScale))}px` }}
        className={`h-full w-full overflow-y-auto overflow-x-hidden pr-0.5 ${
          isCompactBanner ? 'flex flex-col justify-center' : ''
        }`}
      >
        <MathMarkdown
          content={blk.content.markdown}
          className="!text-[1em] !leading-[1.48] [&>*:first-child]:!mt-0 [&>*:last-child]:!mb-0 [&_h1]:!mt-0 [&_h1]:!text-[1.6em] [&_h1]:!leading-[1.18] [&_h1]:!font-bold [&_h1]:!mb-1.5 [&_h2]:!mt-0 [&_h2]:!text-[1.32em] [&_h2]:!leading-[1.25] [&_h2]:!font-semibold [&_h2]:!mb-1.5 [&_h3]:!mt-0 [&_h3]:!text-[1.12em] [&_h3]:!font-semibold [&_h3]:!mb-1 [&_p]:!my-1 [&_ul]:!space-y-1.5 [&_ol]:!space-y-1.5 [&_.katex-display]:!text-[0.86em] [&_.katex-display]:!my-2"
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
          <InlineMath text={blk.content.title} />
        </div>
        <div className="flex-1 min-h-0" style={{ fontSize: `${bodyPx}px` }}>
          <MathMarkdown
            content={blk.content.body}
            className="!text-[1em] !leading-[1.5] [&>*:first-child]:!mt-0 [&>*:last-child]:!mb-0 [&_p]:!my-1 [&_ul]:!space-y-1 [&_.katex-display]:!text-[0.84em]"
          />
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#EEF2F9',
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
        <div className="text-[24px] opacity-60">在右侧属性栏填写图片链接或上传本地图片</div>
      )}
      {blk.content.caption && (
        <span style={{ color: theme.muted }} className="mt-3 text-[22px] text-center">
          <InlineMath text={blk.content.caption} />
        </span>
      )}
    </div>
  );
};

export function renderSlideBlockBody(
  blk: SlideBlock,
  theme: SlideThemeSpec,
): React.ReactNode {
  return <SlideBlockBody blk={blk} theme={theme} />;
}

