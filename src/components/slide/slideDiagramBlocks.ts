import type { SlideBlock } from '@/types/models';
import type { ChartSpec } from '@/utils/chartTemplates';
import type { FlowchartNodeKind } from '@/utils/flowchartCatalog';
import { createSlideBlock } from './slideDeckFactory';
import {
  buildSlideChartMarkdown,
  buildSlideFlowchartMarkdown,
  slideMarkdownHasDiagram,
} from './slideDiagramMarkdown';

/**
 * Logical 1920×1080 slide geometry for freshly inserted diagram blocks.
 * Four slots form a 2×2 grid below the title band; diagrams get a slot based
 * on how many diagram blocks already exist, instead of stacking at the same
 * small stagger every time.
 */
const SLIDE_DIAGRAM_WIDTH = 820;
const SLIDE_DIAGRAM_HEIGHT = 320;

function nextDiagramGeometry(blocks: SlideBlock[]): { x: number; y: number } {
  const existing = blocks.filter(
    (block) => block.content.kind === 'text' && slideMarkdownHasDiagram(block.content.markdown),
  ).length;
  const column = existing % 2;
  const row = Math.floor(existing / 2) % 2;
  // The default frame title block ends at y=360; fit two diagram rows between
  // that band and the footer (y≈1024) without overlap.
  return { x: 100 + column * 880, y: 368 + row * 332 };
}

function withSlideDiagramContent(block: SlideBlock, markdown: string): SlideBlock {
  return {
    ...block,
    width: SLIDE_DIAGRAM_WIDTH,
    height: SLIDE_DIAGRAM_HEIGHT,
    content: { kind: 'text', markdown },
  };
}

export function createSlideChartBlock(existingBlocks: SlideBlock[], spec: ChartSpec): SlideBlock {
  return {
    ...withSlideDiagramContent(
      createSlideBlock('text', existingBlocks.length),
      buildSlideChartMarkdown(spec),
    ),
    ...nextDiagramGeometry(existingBlocks),
  };
}

export function createSlideFlowchartBlock(
  existingBlocks: SlideBlock[],
  kind: FlowchartNodeKind,
): SlideBlock {
  return {
    ...withSlideDiagramContent(
      createSlideBlock('text', existingBlocks.length),
      buildSlideFlowchartMarkdown(kind),
    ),
    ...nextDiagramGeometry(existingBlocks),
  };
}
