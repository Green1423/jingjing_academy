import type {
  AskUserQuestionAnswer,
  AskUserQuestionItem,
  AskUserRequest,
  TeachingMode,
} from '@/types/models';

export interface SocraticQuestionDraft {
  selected: string[];
  text: string;
}

/**
 * Determines whether an `ask_user` request should open in the dedicated
 * multi-question / multiline Socratic modal instead of a small inline bubble.
 */
export function shouldUseSocraticModal(
  req: AskUserRequest | null | undefined,
  teachingMode: TeachingMode,
): boolean {
  if (!req) return false;
  if (req.mode === 'socratic') return true;
  if ((req.questions?.length ?? 0) > 1) return true;
  if (teachingMode === 'socratic-drill') return true;
  if (req.options.length === 0) return true;
  return false;
}

/**
 * Normalizes an `AskUserRequest` (legacy single-question or new multi-question)
 * into a uniform array of `AskUserQuestionItem`.
 */
export function normalizeAskUserQuestions(req: AskUserRequest): AskUserQuestionItem[] {
  if (req.questions && req.questions.length > 0) {
    return req.questions.map((q, idx) => ({
      id: q.id?.trim() || `q${idx + 1}`,
      question: q.question,
      hint: q.hint ?? null,
      options: q.options ?? [],
      allowMultiple: Boolean(q.allowMultiple),
      allowCustom: q.allowCustom !== false,
      placeholder: q.placeholder ?? null,
    }));
  }
  return [
    {
      id: 'q1',
      question: req.question,
      hint: null,
      options: req.options ?? [],
      allowMultiple: Boolean(req.allowMultiple),
      allowCustom: req.allowCustom !== false,
      placeholder: null,
    },
  ];
}

/**
 * Normalizes a `handover_control` / `socratic-drill` prompt into a uniform
 * array of `AskUserQuestionItem` for the Socratic modal.
 */
export function normalizeHandoverQuestions(
  prompt: string | null | undefined,
  questions: AskUserQuestionItem[] | null | undefined,
): AskUserQuestionItem[] {
  if (questions && questions.length > 0) {
    return questions.map((q, idx) => ({
      id: q.id?.trim() || `q${idx + 1}`,
      question: q.question,
      hint: q.hint ?? null,
      options: q.options ?? [],
      allowMultiple: Boolean(q.allowMultiple),
      allowCustom: q.allowCustom !== false,
      placeholder: q.placeholder ?? null,
    }));
  }
  return [
    {
      id: 'q1',
      question:
        prompt?.trim() || '轮到你思考啦！请写下你的推理步骤、直觉猜想或解答：',
      hint: null,
      options: [],
      allowMultiple: false,
      allowCustom: true,
      placeholder: '支持多行输入，按 Enter 换行，Ctrl+Enter 提交...',
    },
  ];
}

export function isQuestionAnswered(draft: SocraticQuestionDraft | undefined): boolean {
  if (!draft) return false;
  return draft.selected.length > 0 || draft.text.trim().length > 0;
}

export function buildAskUserQuestionAnswers(
  items: AskUserQuestionItem[],
  drafts: Record<string, SocraticQuestionDraft>,
): AskUserQuestionAnswer[] {
  return items.map((item) => {
    const d = drafts[item.id] ?? { selected: [], text: '' };
    const cleanText = d.text.trim();
    return {
      id: item.id,
      question: item.question,
      selected: [...d.selected],
      customText: cleanText || null,
    };
  });
}

export function formatHandoverAnswersForPrompt(
  title: string | null | undefined,
  items: AskUserQuestionItem[],
  drafts: Record<string, SocraticQuestionDraft>,
): string {
  if (items.length <= 1) {
    const first = items[0];
    const d = first ? drafts[first.id] : undefined;
    const sel = d?.selected ?? [];
    const txt = d?.text.trim() ?? '';
    const parts: string[] = [];
    if (sel.length > 0) parts.push(`已选选项：${sel.join('、')}`);
    if (txt) parts.push(txt);
    return `【我的思考与回答】\n${parts.join('\n')}`;
  }

  const header = title?.trim()
    ? `【苏格拉底多题作答 · ${title.trim()}】`
    : '【苏格拉底多题作答】';
  const blocks = items.map((item, idx) => {
    const d = drafts[item.id] ?? { selected: [], text: '' };
    const lines: string[] = [`Q${idx + 1}. ${item.question}`];
    if (d.selected.length > 0) {
      lines.push(`已选选项：${d.selected.join('、')}`);
    }
    const clean = d.text.trim();
    if (clean) {
      lines.push(`我的作答：\n${clean}`);
    } else if (d.selected.length === 0) {
      lines.push('我的作答：（暂未作答，请给我一点提示）');
    }
    return lines.join('\n');
  });
  return `${header}\n\n${blocks.join('\n\n')}`;
}
