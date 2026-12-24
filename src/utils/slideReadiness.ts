import type { CanvasDocument, SlideBlock, SlideFrame } from '@/types/models';

import { slideStepIds } from './slideSteps.ts';

type SlideReadinessDoc = Pick<CanvasDocument, 'slideDeck'> & {
  steps?: CanvasDocument['steps'];
};

export type SlideReadinessStatus = 'needs-slides' | 'needs-steps' | 'ready';

export interface SlideDeckReadiness {
  /** One ordered Step per real page, with its own narration, with one final tail. */
  ready: boolean;
  status: SlideReadinessStatus;
  frameCount: number;
  realFrameCount: number;
  /** 0-based indices of frames that still only contain the default blank placeholder. */
  placeholderFrameIndices: number[];
  hasRealFrames: boolean;
  /** Short Chinese status line for the Step control bar / slide banner. */
  hint: string;
}

const BLANK_SLIDE_MARKERS = ['等待 AI 分步生成本页内容', '在左侧或画布中向 AI 提问'];

const PLACEHOLDER_NARRATION = new Set([
  '待补充',
  '待填写',
  '待完善',
  '待写',
  '待定',
  '稍后补充',
  '后续补充',
  '尚未填写',
  '未填写',
  '暂无',
  '无讲稿',
  '无',
  '空',
  'todo',
  'tbd',
  'placeholder',
  '占位',
  '占位符',
  'na',
  'n/a',
  'none',
  'null',
]);

function isPlaceholderNarration(text: string | null | undefined): boolean {
  const raw = (text ?? '').replace(/\u00a0/g, ' ').trim();
  if (!raw) return true;
  const stripped = raw
    .replace(/^[\s【\[（(「『《<]+|[\s】\]）)」』》>]+$/g, '')
    .replace(/[\s\u3000。.!！?？,，;；:：、~～\-—_*·"'“”‘’]+/g, '')
    .toLowerCase();
  if (!stripped) return true;
  if (PLACEHOLDER_NARRATION.has(stripped)) return true;
  if (stripped.length <= 32) {
    if (
      /^(待补充|待填写|待完善|待写|待定|稍后补充|后续补充|todo|tbd|placeholder|占位|占位符|暂无|无讲稿|尚未填写|未填写)/.test(
        stripped,
      )
    ) {
      return true;
    }
    if (/^(请?在此|请|点击)?(填写|输入|补充)(本页)?(完整)?(口播)?(讲稿|内容|备注)/.test(stripped)) {
      return true;
    }
    if (/^(本页)?(讲稿|口播稿|备注|演讲者备注)(待补充|待填写|待完善)?$/.test(stripped)) {
      return true;
    }
  }
  return false;
}

function hasRealBlockContent(block: SlideBlock): boolean {
  const content = block.content;
  switch (content.kind) {
    case 'text': {
      const markdown = (content.markdown ?? '').trim();
      if (!markdown) return Boolean(block.style?.shape);
      return !BLANK_SLIDE_MARKERS.some((marker) => markdown.includes(marker));
    }
    case 'image':
      return Boolean(content.src?.trim());
    case 'table':
      return (
        content.headers.some((header) => Boolean(header?.trim())) ||
        content.rows.some((row) => row.some((cell) => Boolean(cell?.trim())))
      );
    case 'callout':
      return Boolean(content.title?.trim() || content.body?.trim());
    default:
      return false;
  }
}

/** A frame is real when at least one block carries actual content (not just the blank template). */
export function isRealSlideFrame(frame: SlideFrame): boolean {
  return Array.isArray(frame.blocks) && frame.blocks.some(hasRealBlockContent);
}

function formatPageList(indices: number[]): string {
  return indices.map((idx) => idx + 1).join('、');
}

export function slideReadiness(doc: SlideReadinessDoc): SlideDeckReadiness {
  const frames = doc.slideDeck?.frames ?? [];
  const frameCount = frames.length;
  const placeholderFrameIndices: number[] = [];
  let realFrameCount = 0;

  frames.forEach((frame, idx) => {
    if (isRealSlideFrame(frame)) realFrameCount += 1;
    else placeholderFrameIndices.push(idx);
  });

  const pagesReady = frameCount > 0 && !placeholderFrameIndices.length;
  const steps = doc.steps ?? [];
  const ready = pagesReady && steps.length === frameCount &&
    new Set(frames.map(f => f.id)).size === frameCount &&
    slideStepIds(frames, steps).every((id, i) => {
      const { stepIndex, focus, isFinal } = steps[i];
      const narration = focus.bubble?.trim();
      const beats = focus.narrationBeats;
      return Boolean(id) && id === frames[i].id && stepIndex === i + 1 &&
        !focus.handover && Boolean(isFinal) === (i === frameCount - 1) &&
        !isPlaceholderNarration(narration) &&
        (!beats?.length || beats.map(beat => beat.bubble).join('').trim() === narration);
    });
  const status = !pagesReady ? 'needs-slides' : ready ? 'ready' : 'needs-steps';
  const hint = !frameCount ? '请先创建幻灯片'
    : !pagesReady ? `${placeholderFrameIndices.length} 页仍是占位页`
    : ready ? `已备齐 ${frameCount} 页幻灯片和对应的 Step` : '请先补齐每页对应的 Step 和讲解内容';
  return { ready, status, frameCount, realFrameCount, placeholderFrameIndices, hasRealFrames: realFrameCount > 0, hint };
}

export function buildSlidePrepPrompt(
  doc: Pick<CanvasDocument, 'title' | 'slideDeck'> & { steps?: CanvasDocument['steps'] },
  readiness: SlideDeckReadiness = slideReadiness(doc),
): string {
  const missing = readiness.placeholderFrameIndices;
  const instruction = readiness.hasRealFrames
    ? '先用 stage_read_slides 读取现有课件，保留已有内容和页序。' +
      (missing.length ? '补齐第 ' + formatPageList(missing) + ' 页的占位内容。' : '') +
      '调用一次 slide_prepare_steps，用 steps 数组按 frameId 为缺少讲解的页面提供 stepNarration，保留已有 Step。'
    : '请用 slide_create_deck 一次提交整套页面，每页在 stepNarration 中写对应的 Step 讲稿，动画按 Step 讲稿句序触发。';
  return `为《${doc.slideDeck.title || doc.title}》准备完整幻灯片讲解。${instruction}每页一个 Step，全部就绪再从第一页开讲。`;
}
