import type { SlideShape } from '@/types/models';
import type { SlideThemeSpec } from './slidePresets';
import { slideColors } from './slideBlockStyle';
import type { SlideBlock } from '@/types/models';

export const shapes: Record<SlideShape, [string, string]> = {
  rect: ['矩形', 'M2 2H98V98H2Z'],
  roundRect: ['圆角矩形', 'M14 2H86Q98 2 98 14V86Q98 98 86 98H14Q2 98 2 86V14Q2 2 14 2Z'],
  ellipse: ['椭圆', 'M2 50a48 48 0 1 0 96 0a48 48 0 1 0 -96 0Z'],
  triangle: ['三角形', 'M50 2L98 98H2Z'],
  diamond: ['菱形', 'M50 2L98 50L50 98L2 50Z'],
  rightArrow: ['右箭头', 'M2 30H60V2L98 50L60 98V70H2Z'],
  line: ['直线', 'M2 2L98 98'],
  arrow: ['斜箭头', 'M2 2L98 98M98 70V98H70'],
  bentConnector3: ['肘形连接符', 'M2 2H50V98H98'],
  arc: ['弧线', 'M2 98Q2 2 98 2'],
  wave: ['波浪线', 'M2 50C20 -15 30 -15 50 50S80 115 98 50'],
  bracePair: ['大括号', 'M25 2Q14 2 14 12V40Q14 50 2 50Q14 50 14 60V88Q14 98 25 98M75 2Q86 2 86 12V40Q86 50 98 50Q86 50 86 60V88Q86 98 75 98'],
};

export function ShapeIcon({ shape, block, theme, miniature }: {
  shape: SlideShape; block?: SlideBlock; theme?: SlideThemeSpec; miniature?: boolean;
}) {
  if (!Object.hasOwn(shapes, shape)) return null;
  const [, d] = shapes[shape];
  const colors = block && theme && slideColors(block.style, theme);
  const closed = d.endsWith('Z');
  return <svg aria-hidden="true" data-slide-shape={shape} viewBox="0 0 100 100" preserveAspectRatio="none"
    className={block ? 'absolute inset-0 w-full h-full pointer-events-none' : 'size-5'}>
    <path d={d} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round"
      fill={closed && colors && block?.style?.fill !== false ? colors.bg : 'none'}
      stroke={closed && block?.style?.border === false && block.style.fill !== false ? 'none' : colors?.title ?? 'currentColor'}
      strokeWidth={miniature ? 1 : block ? 4 : 1.5} />
  </svg>;
}
