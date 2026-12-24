import type { SlideBlock, SlideBlockContent, SlideFrame } from '@/types/models';
import { clamp } from './slidePresets';

/** Builds a new block with the default template for its kind ("add block" buttons). */
export function createSlideBlock(
  kind: Exclude<SlideBlockContent['kind'], 'callout'>,
  existingBlockCount: number,
): SlideBlock {
  const id = `blk-${Date.now().toString(36)}`;
  let content: SlideBlockContent;
  if (kind === 'table') {
    content = {
      kind: 'table',
      headers: ['概念', '核心特点', '适用场景'],
      rows: [
        ['方法 A', '直观易懂', '基础入门'],
        ['方法 B', '泛化更强', '工程实战'],
      ],
    };
  } else if (kind === 'image') {
    content = {
      kind: 'image',
      src: '/sprites/explaining.webp',
      caption: '示意图说明',
    };
  } else {
    content = {
      kind: 'text',
      markdown: '文字',
    };
  }

  const offset = (existingBlockCount % 4) * 50;
  return {
    id,
    x: 90 + offset,
    y: 200 + offset,
    width: 820,
    height: 360,
    revealOrder: 0,
    content,
  };
}

/** Builds a fresh frame with a single title block, using the deck's current frame count. */
export function createSlideFrame(existingFrameCount: number): SlideFrame {
  const idx = existingFrameCount + 1;
  return {
    id: `frame-${Date.now().toString(36)}`,
    title: `第 ${idx} 页`,
    blocks: [
      {
        id: `blk-t-${Date.now().toString(36)}`,
        x: 72,
        y: 48,
        width: 1776,
        height: 110,
        revealOrder: 0,
        content: { kind: 'text', markdown: `# 第 ${idx} 页` },
      },
    ],
  };
}

/** Deep-clones a block and offsets it slightly so the copy is visible and selectable. */
export function cloneSlideBlock(block: SlideBlock, index = 0): SlideBlock {
  const id = `blk-${Date.now().toString(36)}-${index}`;
  return {
    ...JSON.parse(JSON.stringify(block)),
    id,
    x: clamp(block.x + 40, 0, Math.max(0, 1920 - block.width)),
    y: clamp(block.y + 40, 0, Math.max(0, 1080 - block.height)),
  };
}
