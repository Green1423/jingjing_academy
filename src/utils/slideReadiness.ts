import type { CanvasDocument, SlideBlock, SlideFrame } from '@/types/models';

/**
 * Slide teaching is a two-phase workflow:
 *   0) 备课 — finalize the whole deck AND write complete speaker-note scripts (稿子) for every page;
 *   1) 开讲 — only after the learner explicitly clicks 「开始讲解」, teach page by page.
 *
 * A deck is ready for teaching only when it has real (non-placeholder) frames and every
 * frame carries non-empty, non-placeholder speaker notes.
 */

type SlideReadinessDoc = Pick<CanvasDocument, 'slideDeck'> & {
  steps?: CanvasDocument['steps'];
};

export type SlideReadinessStatus = 'needs-slides' | 'needs-notes' | 'ready-to-start' | 'lecturing';

export interface SlideDeckReadiness {
  /** True only when every frame is a real slide and every frame has a real speaker-note script. */
  ready: boolean;
  status: SlideReadinessStatus;
  frameCount: number;
  realFrameCount: number;
  /** 0-based indices of frames that still only contain the default blank placeholder. */
  placeholderFrameIndices: number[];
  /** Number of frames whose speaker notes are present and not an obvious placeholder. */
  notesReadyCount: number;
  /** 0-based indices of frames whose notes are empty/missing/placeholder. */
  missingNoteIndices: number[];
  missingNotesCount: number;
  hasRealFrames: boolean;
  hasLectureSteps: boolean;
  /** Deck + notes are ready but no lecture Step has been produced yet → show 「开始讲解」. */
  readyToStart: boolean;
  /** Short Chinese status line for the Step control bar / slide banner. */
  hint: string;
}

const BLANK_SLIDE_MARKERS = ['等待 AI 分步生成本页内容', '在左侧或画布中向 AI 提问'];

const PLACEHOLDER_NOTES = new Set([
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

/**
 * Speaker notes count as missing when they are empty or just an obvious placeholder
 * such as “待补充”, “TODO”, “...”, “（暂无）” or “请在此填写本页讲稿”.
 */
export function isPlaceholderSpeakerNotes(notes: string | null | undefined): boolean {
  const raw = (notes ?? '').replace(/\u00a0/g, ' ').trim();
  if (!raw) return true;
  const stripped = raw
    .replace(/^[\s【\[（(「『《<]+|[\s】\]）)」』》>]+$/g, '')
    .replace(/[\s\u3000。.!！?？,，;；:：、~～\-—_*·"'“”‘’]+/g, '')
    .toLowerCase();
  if (!stripped) return true;
  if (PLACEHOLDER_NOTES.has(stripped)) return true;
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
      if (!markdown) return false;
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
  const missingNoteIndices: number[] = [];
  let realFrameCount = 0;

  frames.forEach((frame, idx) => {
    if (isRealSlideFrame(frame)) realFrameCount += 1;
    else placeholderFrameIndices.push(idx);
    if (isPlaceholderSpeakerNotes(frame.notes)) missingNoteIndices.push(idx);
  });

  const missingNotesCount = missingNoteIndices.length;
  const notesReadyCount = frameCount - missingNotesCount;
  const hasRealFrames = realFrameCount > 0;
  const hasLectureSteps = (doc.steps?.length ?? 0) > 0;
  const ready =
    frameCount > 0 && placeholderFrameIndices.length === 0 && missingNotesCount === 0;

  let status: SlideReadinessStatus;
  if (!ready) {
    status = frameCount === 0 || placeholderFrameIndices.length > 0 ? 'needs-slides' : 'needs-notes';
  } else {
    status = hasLectureSteps ? 'lecturing' : 'ready-to-start';
  }

  let hint: string;
  if (frameCount === 0) {
    hint = '先完成整套 Slide 与每页讲稿：当前还没有幻灯片页面';
  } else if (!ready) {
    const parts: string[] = [];
    if (placeholderFrameIndices.length > 0) {
      parts.push(`${placeholderFrameIndices.length} 页仍是占位页`);
    }
    if (missingNotesCount > 0) {
      parts.push(`${missingNotesCount} 页缺少讲稿`);
    }
    hint = `先完成整套 Slide 与每页讲稿：${parts.join('，')}`;
  } else if (!hasLectureSteps) {
    hint = `Slide 与 ${frameCount} 页讲稿已就绪 · 点击「开始讲解」`;
  } else {
    hint = `讲稿已就绪 ${notesReadyCount}/${frameCount} 页 · 可逐页讲解`;
  }

  return {
    ready,
    status,
    frameCount,
    realFrameCount,
    placeholderFrameIndices,
    notesReadyCount,
    missingNoteIndices,
    missingNotesCount,
    hasRealFrames,
    hasLectureSteps,
    readyToStart: ready && !hasLectureSteps,
    hint,
  };
}

/**
 * Explicit preflight prompt: finish the full Slide deck and write every page's notes.
 * It must NOT start narration / stage_point_and_say / commit_step.
 */
export function buildSlidePrepPrompt(
  doc: Pick<CanvasDocument, 'title' | 'slideDeck'> & { steps?: CanvasDocument['steps'] },
  readiness: SlideDeckReadiness = slideReadiness(doc),
): string {
  const facts: string[] = [];
  if (readiness.frameCount === 0) {
    facts.push('当前还没有 Slide 页面');
  } else {
    if (readiness.placeholderFrameIndices.length > 0) {
      facts.push(`占位页：第 ${formatPageList(readiness.placeholderFrameIndices)} 页`);
    }
    if (readiness.missingNoteIndices.length > 0) {
      facts.push(`缺少讲稿：第 ${formatPageList(readiness.missingNoteIndices)} 页`);
    }
    if (facts.length === 0) {
      facts.push(`共 ${readiness.frameCount} 页，请核对整套 Slide 版式与每页讲稿是否最终定稿`);
    }
  }
  return [
    `【Slide 备课】请先定稿《${doc.title}》的整套 Slide 与每页讲稿（Speaker Notes），现在不要开始讲解：`,
    '1. 用 slide_create_deck 或 slide_upsert_block 补全整套多页 Slide（保留 1920×1080 精确坐标且不重叠；图表/流程图可写在 text 块的 ```chart / ```flowchart 围栏中）。',
    '2. 为每一页补全完整口播讲稿：创建时写入 frames[].notes，已有页面用 slide_set_frame_notes(frameIndex, notes) 逐页写入；每页 120~260 字，不能留空或写“待补充”。',
    '3. 本轮只备课：不要调用 stage_point_and_say，不要调用 commit_step，不要开始逐页讲解；补齐全部讲稿后列出各页标题，并等待我点击「开始讲解」。',
    `当前状态：${facts.join('；')}（共 ${readiness.frameCount} 页）。`,
  ].join('\n');
}

/**
 * Explicit start prompt: teaches from page 1 only after the deck and notes are finalized.
 */
export function buildSlideStartPrompt(doc: Pick<CanvasDocument, 'title'>): string {
  return [
    `【开始讲解】现在开始正式讲解《${doc.title}》已经定稿的 Slide。`,
    '请严格依据已写好的每页 notes 讲稿，从第 1 页第 1 个元素块开始：调用 stage_point_and_say（targetCardId 指向对应 blockId，bubble 为该页讲稿的 120~260 字纯教学口播）并调用 commit_step 暂停。',
    '之后按「下一步」逐页推进，每一页的讲解都沿用该页 notes；最后一页讲完在 commit_step 传 isFinal: true。本轮不要重新生成整套 Slide。',
  ].join('\n');
}
