import type { SlideBlock, SlideBlockContent, SlideFrame } from '@/types/models';
import { clamp } from './slidePresets';

/** Builds a new block with the default template for its kind ("add block" buttons). */
export function createSlideBlock(
  kind: SlideBlockContent['kind'],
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
  } else if (kind === 'callout') {
    content = {
      kind: 'callout',
      title: '关键结论',
      body: '- 支持 **Markdown** 与行内公式 $E = mc^2$\n- 可在右侧切换 4 种主题色',
      tone: 'amber',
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
      markdown: '### 新文本/公式块\n\n支持 Markdown 与块级公式：\n\n$$f(x) = \\int_a^b g(t)\\,dt$$',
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
export function cloneSlideBlock(block: SlideBlock): SlideBlock {
  const id = `blk-${Date.now().toString(36)}`;
  return {
    ...JSON.parse(JSON.stringify(block)),
    id,
    x: clamp(block.x + 40, 0, Math.max(0, 1920 - block.width)),
    y: clamp(block.y + 40, 0, Math.max(0, 1080 - block.height)),
  };
}

/** Deep-clones a frame and every block in it, regenerating ids for the copy. */
export function cloneSlideFrame(src: SlideFrame): SlideFrame {
  const stamp = Date.now().toString(36);
  return {
    id: `frame-${stamp}`,
    title: `${src.title} (副本)`,
    blocks: src.blocks.map((b, bi) => ({
      ...JSON.parse(JSON.stringify(b)),
      id: `${b.id}-c${bi}-${stamp.slice(-3)}`,
    })),
  };
}
