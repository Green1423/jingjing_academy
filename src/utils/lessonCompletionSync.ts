import type { StepSnapshot, TurnImageInput } from '@/types/models';

export interface LabDeliverableSummary {
  labId: string;
  title?: string | null;
  action: 'created' | 'updated';
  testPassed?: boolean | null;
}

export interface NoteDeliverableSummary {
  title?: string | null;
  updated?: boolean;
}

export interface FlashcardDeckSummary {
  title?: string | null;
  cardCount?: number | null;
}

export interface GradedExamSummary {
  title?: string | null;
  totalScore?: number | null;
  maxScore?: number | null;
}

export interface LessonCompletionSyncInput {
  /** Skip auto-sync when the turn itself already called `notebook_update_overview`. */
  overviewUpdatedInTurn?: boolean;
  completed: boolean;
  slideDeckPublished: boolean;
  labs?: ReadonlyArray<LabDeliverableSummary>;
  notes?: ReadonlyArray<NoteDeliverableSummary>;
  flashcardDeck?: FlashcardDeckSummary | null;
  gradedExams?: ReadonlyArray<GradedExamSummary>;
  sessionTitle?: string | null;
  activeStage?: string | null;
  deckTitle?: string | null;
  slidePageCount?: number;
  steps?: ReadonlyArray<Pick<StepSnapshot, 'summary'>>;
  fallbackBubble?: string | null;
}

export interface QueuedSystemSyncItem {
  summary: string;
  sourceSessionId?: string | null;
  openInHub?: boolean;
  userDisplayText?: string;
  toastOnDone?: string;
  images?: TurnImageInput[];
}

/**
 * Builds the System Concierge hub-sync prompt when a teaching turn finishes a
 * lesson or delivers a non-Step artifact (Slide whole-deck, Interactive Lab,
 * Markdown Note, Flashcard deck, or AI-graded Exam).
 *
 * Returns `null` if nothing completion-worthy happened or if the turn itself
 * already called `notebook_update_overview`.
 */
export function buildLessonCompletionSyncSummary(
  params: LessonCompletionSyncInput,
): string | null {
  if (params.overviewUpdatedInTurn) return null;

  const sessionTitle = params.sessionTitle?.trim() || '专题讲解';
  const steps = params.steps ?? [];
  const lastSummary =
    steps[steps.length - 1]?.summary?.trim() ||
    params.fallbackBubble?.trim().slice(0, 80) ||
    '已完成本节讲解';

  const parts: string[] = [];

  if (params.slideDeckPublished) {
    const deckTitle = params.deckTitle?.trim() || sessionTitle;
    const pages =
      params.slidePageCount && params.slidePageCount > 0
        ? params.slidePageCount
        : steps.length;
    const outline = steps
      .map((step) => step.summary?.trim())
      .filter((summary): summary is string => Boolean(summary))
      .slice(0, 6)
      .join('、');
    const detail = outline ? `课件要点：${outline}` : `收束摘要：${lastSummary}`;
    parts.push(
      `学习会话「${sessionTitle}」（舞台：slide）刚刚完成了整套幻灯片课件「${deckTitle}」（共 ${pages} 页）与全部讲解步骤！${detail}。`,
    );
  } else if (params.completed) {
    parts.push(
      `学习会话「${sessionTitle}」（舞台：${params.activeStage ?? 'canvas'}）刚刚完成了本节全部讲解！收束摘要：${lastSummary}。`,
    );
  }

  const labs = params.labs ?? [];
  if (labs.length > 0) {
    const labDescriptions = labs.map((lab) => {
      const label = lab.title?.trim() || lab.labId;
      const verb = lab.action === 'updated' ? '更新' : '制作';
      const testTag =
        lab.testPassed === true
          ? '（自检通过）'
          : lab.testPassed === false
            ? '（自检待修复）'
            : '';
      return `${verb}了交互实验「${label}」${testTag}`;
    });
    parts.push(
      `学习会话「${sessionTitle}」（交互实验室 Lab）刚刚${labDescriptions.join('、')}。`,
    );
  }

  const notes = params.notes ?? [];
  if (notes.length > 0) {
    const uniqueTitles = Array.from(
      new Set(
        notes
          .map((note) => note.title?.trim())
          .filter((title): title is string => Boolean(title)),
      ),
    );
    const label =
      uniqueTitles.length > 0
        ? uniqueTitles.map((t) => `《${t}》`).join('、')
        : 'Markdown 笔记';
    parts.push(
      `学习会话「${sessionTitle}」（舞台：note）刚刚整理保存了学习笔记${label}。`,
    );
  }

  if (params.flashcardDeck) {
    const fcTitle = params.flashcardDeck.title?.trim() || sessionTitle;
    const countSuffix =
      params.flashcardDeck.cardCount && params.flashcardDeck.cardCount > 0
        ? `（共 ${params.flashcardDeck.cardCount} 张词卡，待学习者通关测试）`
        : '（待学习者通关测试）';
    parts.push(
      `学习会话「${sessionTitle}」（舞台：flashcard）刚刚生成了知识小卡组《${fcTitle}》${countSuffix}。`,
    );
  }

  const gradedExams = params.gradedExams ?? [];
  if (gradedExams.length > 0) {
    const examDesc = gradedExams.map((exam) => {
      const title = exam.title?.trim() || '试卷';
      const score =
        exam.totalScore != null && exam.maxScore != null
          ? `（最终得分 ${exam.totalScore}/${exam.maxScore}）`
          : '';
      return `《${title}》${score}`;
    });
    parts.push(
      `学习会话「${sessionTitle}」刚刚完成了试卷${examDesc.join('、')}的主观题 AI 批改。`,
    );
  }

  if (parts.length === 0) return null;
  return `${parts.join('\n')}请更新首页进度模块掌握状态与推荐课程。`;
}

/**
 * Coalesces multiple System Concierge sync requests that arrived while an
 * earlier sync turn was already running so none are silently dropped.
 */
export function coalesceQueuedSystemSyncs(
  items: ReadonlyArray<QueuedSystemSyncItem>,
): QueuedSystemSyncItem | null {
  if (items.length === 0) return null;
  const seen = new Set<string>();
  const summaries: string[] = [];
  let sourceSessionId: string | null | undefined;
  let openInHub = false;
  let userDisplayText: string | undefined;
  let toastOnDone: string | undefined;
  let images: TurnImageInput[] | undefined;

  for (const item of items) {
    const clean = item.summary.trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      summaries.push(clean);
    }
    if (item.sourceSessionId) sourceSessionId = item.sourceSessionId;
    if (item.images && item.images.length > 0) {
      images = [...(images ?? []), ...item.images];
    }
    if (item.openInHub) {
      openInHub = true;
      if (item.userDisplayText) userDisplayText = item.userDisplayText;
      if (item.toastOnDone) toastOnDone = item.toastOnDone;
    } else if (!toastOnDone && item.toastOnDone) {
      toastOnDone = item.toastOnDone;
    }
  }

  if (summaries.length === 0) return null;
  const summary =
    summaries.length === 1
      ? summaries[0]
      : `以下多项学习进展刚刚完成，请一并汇总更新首页进度模块与重点课程：\n${summaries.map((s, i) => `${i + 1}. ${s}`).join('\n')}`;
  return {
    summary,
    sourceSessionId: sourceSessionId ?? null,
    openInHub,
    userDisplayText,
    toastOnDone,
    images,
  };
}
