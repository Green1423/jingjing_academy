import type { CanvasDocument, ExamPaper, ExamQuestion, StudySession } from '@/types/models';

export const EXAM_KIND_LABELS: Record<ExamQuestion['kind'], string> = {
  'single-choice': '单选题',
  'multi-choice': '多选题',
  'true-false': '判断题',
  'fill-blank': '填空题',
  'short-answer': '简答 / 证明题',
};

/** Shared wrong-book / grade-prompt display of a learner's answer. */
export function formatExamAnswer(question: ExamQuestion, separator = '、'): string {
  if (question.userSelections.length > 0) return question.userSelections.join(separator);
  return question.userAnswer?.trim() || '（未作答）';
}

export interface WrongQuestionGroup {
  paper: ExamPaper;
  /** Indexes inside `paper.questions`, in original order. */
  questionIndexes: number[];
}

/** A submitted, graded question with a score below its full mark. */
export function isWrongQuestion(question: ExamQuestion): boolean {
  return (
    question.earnedPoints != null &&
    Number.isFinite(question.earnedPoints) &&
    question.earnedPoints < question.points
  );
}

export function collectWrongQuestionGroups(papers: ExamPaper[] | undefined): WrongQuestionGroup[] {
  const groups: WrongQuestionGroup[] = [];
  for (const paper of papers ?? []) {
    if (!paper.submitted) continue;
    const indexes = paper.questions
      .map((question, index) => (isWrongQuestion(question) ? index : -1))
      .filter((index) => index >= 0);
    if (indexes.length > 0) groups.push({ paper, questionIndexes: indexes });
  }
  return groups;
}

export function countWrongQuestions(papers: ExamPaper[] | undefined): number {
  return collectWrongQuestionGroups(papers).reduce((sum, group) => sum + group.questionIndexes.length, 0);
}

/** Newest papers first; legacy papers without a timestamp keep their stored relative order. */
export function sortExamPapers(papers: ExamPaper[] | undefined): ExamPaper[] {
  return [...(papers ?? [])].sort((a, b) => {
    const at = a.createdAt ?? a.submittedAt ?? '';
    const bt = b.createdAt ?? b.submittedAt ?? '';
    if (!at && !bt) return 0;
    if (!at) return 1;
    if (!bt) return -1;
    return bt.localeCompare(at);
  });
}

function normalizedTopic(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\s《》「」【】()[\]（）:：·,，.。?？!！\-—_/\\]/g, '')
    .trim();
}

/**
 * Find the existing learning session that owns a paper.  We never create a
 * session for exam follow-ups: sourceSessionId is authoritative, with a
 * conservative title/tag match for papers produced by the exam setter.
 */
export function findSessionForPaper(
  doc: Pick<CanvasDocument, 'sessions'>,
  paper: ExamPaper,
): StudySession | null {
  const sessions = doc.sessions ?? [];
  if (paper.sourceSessionId) {
    const exact = sessions.find((session) => session.id === paper.sourceSessionId);
    if (exact) return exact;
  }

  const paperTitle = normalizedTopic(paper.title);
  if (paperTitle.length >= 2) {
    for (const session of sessions) {
      const sessionTitle = normalizedTopic(session.title);
      if (
        sessionTitle.length >= 2 &&
        (paperTitle.includes(sessionTitle) || sessionTitle.includes(paperTitle))
      ) {
        return session;
      }
    }
  }

  const tags = Array.from(
    new Set(
      paper.questions
        .flatMap((question) => question.tags ?? [])
        .map(normalizedTopic)
        .filter((tag) => tag.length >= 2),
    ),
  );
  for (const session of sessions) {
    const sessionTitle = normalizedTopic(session.title);
    if (sessionTitle.length >= 2 && tags.some((tag) => sessionTitle.includes(tag) || tag.includes(sessionTitle))) {
      return session;
    }
  }

  const subtitle = normalizedTopic(paper.subtitle ?? '');
  if (subtitle.length >= 2) {
    for (const session of sessions) {
      const sessionTitle = normalizedTopic(session.title);
      if (sessionTitle.length >= 2 && (subtitle.includes(sessionTitle) || sessionTitle.includes(subtitle))) {
        return session;
      }
    }
  }
  return null;
}

/** Prompt for a same-section follow-up inside the paper's original session. */
export function buildWrongQuestionPrompt(
  paper: ExamPaper,
  question: ExamQuestion,
): string {
  const index = paper.questions.findIndex((item) => item.id === question.id);
  return [
    '【同节知识补充 · 请就在本会话继续讲解，不要另开新会话】',
    `来自《${paper.title}》的第 ${index >= 0 ? index + 1 : '?'} 题（${EXAM_KIND_LABELS[question.kind] ?? question.kind}，${question.points} 分）：`,
    '',
    `题目：${question.stem}`,
    ...(question.options.length > 0 ? [`选项：${question.options.join('  |  ')}`] : []),
    `我的作答：${formatExamAnswer(question)}`,
    `得分：${question.earnedPoints ?? '待批改'} / ${question.points}`,
    `正确答案：${question.correctAnswers.join(' / ') || '（详见解析）'}`,
    `原解析：${question.explanation || '（无）'}`,
    ...(question.aiFeedback ? [`批改评语：${question.aiFeedback}`] : []),
    '',
    '请接着我们这一节已经讲过的方法与符号，帮我定位具体卡在哪里，理解关键转折和易错点，并检验我是否真正理解。',
  ].join('\n');
}

/** Display only. The original option and key remain intact for grading. */
export function stripOptionPrefix(option: string, key: string): string {
  const prefix = /^\s*([A-H])\s*[.、:：)\]）．]\s*/i.exec(option);
  return prefix && prefix[1].toUpperCase() === key.toUpperCase()
    ? option.slice(prefix[0].length)
    : option;
}
