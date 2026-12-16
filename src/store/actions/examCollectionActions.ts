/** 试题集 / 错题本导航、试卷讲评路由与学习任务命题（不新建学习会话）。 */
import type { ExamPaper, TeachingMode } from '@/types/models';
import * as api from '@/api/kernel';
import { findSessionForPaper } from '@/utils/examCollection';
import { conciergeTurnKey, sessionTurnKey } from '../documentHelpers';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';

const waitForPendingSaves = () =>
  new Promise<void>((resolve) => {
    window.setTimeout(resolve, 80);
  });

export const createExamCollectionActions = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  | 'openExamBank'
  | 'openWrongBook'
  | 'sendExamFollowUp'
  | 'generateExamForSchedule'
> => {
  /** Persist a temporary/permanent session teaching mode before the next turn reads it. */
  const setSessionTeachingMode = async (sessionId: string, mode: TeachingMode) => {
    set((s) => ({
      doc: {
        ...s.doc,
        revision: s.doc.revision + 1,
        sessions: (s.doc.sessions ?? []).map((sess) =>
          sess.id === sessionId ? { ...sess, teachingMode: mode } : sess,
        ),
      },
    }));
    await api.saveDocument(get().doc);
  };

  const latestAddedPaper = (beforeIds: Set<string>): ExamPaper | null =>
    (get().doc.examPapers ?? []).find((paper) => !beforeIds.has(paper.id)) ?? null;

  const examTaskPrompt = (title: string, topic: string, extra?: string): string =>
    [
      '【学习任务命题 · 请就在本会话中完成，不要新建学习会话】',
      `请根据本会话已经讲过的这一节内容，直接调用 exam_create_paper 为学习任务「${title}」命制一套约 5 题的小测卷，考查主题：「${topic}」。`,
      '把试卷直接收入本笔记本的「试题集」，不要切换或占用讲解舞台；题目要有梯度，包含参考答案、分值与逐题解析；如果合适，可在 sourceSessionId 传入本会话 ID。',
      extra ? `原学习任务说明：${extra}` : '',
    ]
      .filter(Boolean)
      .join('\n');

  return {
    openExamBank: (paperId) => {
      const papers = get().doc.examPapers ?? [];
      const preferred = paperId && papers.some((paper) => paper.id === paperId);
      const current = get().selectedExamPaperId;
      set({
        viewMode: 'exam-bank',
        selectedExamPaperId: preferred
          ? paperId ?? null
          : current && papers.some((paper) => paper.id === current)
            ? current
            : papers[0]?.id ?? null,
      });
    },

    openWrongBook: () => set({ viewMode: 'wrong-book' }),

    sendExamFollowUp: async (paperId, prompt, opts) => {
      const state = get();
      const paper = (state.doc.examPapers ?? []).find((item) => item.id === paperId);
      if (!paper) {
        state.showToast('没有找到这份试卷');
        return;
      }
      const target = findSessionForPaper(state.doc, paper);
      if (!target) {
        // AGENTS invariant #9: when the owning learning session is gone, fall back to
        // the fixed 「命题老师」 concierge thread — never create a new learning session.
        // That thread runs in Concierge mode where `exam_grade_submission` is NOT in the
        // allowed toolset, so grading there is chat-only feedback (never writes scores).
        const ck = conciergeTurnKey(state.doc.id, 'concierge-exam');
        if (get().runningTurns[ck]) {
          state.showToast('命题老师正在回复，请稍候再试');
          return;
        }
        const needsScoreWrite = opts?.mode === 'grade';
        // ExamStageView's grading prompt asks to call exam_grade_submission; that tool
        // is not in Concierge mode's allowlist. Drop that instruction for the fallback
        // and keep only the submitted-answer summary (after the first blank line).
        const gradeSep = prompt.indexOf('\n\n');
        const gradeSummary = gradeSep >= 0 ? prompt.slice(gradeSep + 2) : '';
        const fallbackPrompt = needsScoreWrite
          ? [
              `【试题讲评 · 对话批改】这份试卷《${paper.title}》暂无关联的学习会话，无法调用 exam_grade_submission 写入分数；不要新建学习会话，也不要拉起讲解舞台。请先用 stage_read_exam 读取 paperId: \`${paper.id}\` 与我的作答，在对话里逐题批改：给主观题/填空题建议得分、失分点与针对性评语，并给出总评，同时明确说明本次分数不会写回试题集。`,
              gradeSummary,
            ].join('\n\n')
          : `【错题讲评 · 对话讲解】这份试卷《${paper.title}》暂无关联的学习会话，请直接在本对话里讲评这道错题，不要新建学习会话或拉起舞台：\n\n${prompt}`;
        state.showToast(
          needsScoreWrite
            ? '未找到原学习会话，已转给「命题老师」在对话中批改讲评（分数不会写入试题集）'
            : '未找到原学习会话，已转给「命题老师」讲评',
        );
        get().openNotebookHub();
        get().openConciergeSession('concierge-exam');
        await get().sendConciergePrompt(fallbackPrompt);
        return;
      }
      const runKey = sessionTurnKey(state.doc.id, target.id);
      if (get().runningTurns[runKey]) {
        state.showToast('对应的学习会话正在运行，请稍候再试');
        return;
      }
      const previousMode = target.teachingMode;
      if (get().activeSessionId !== target.id || get().viewMode !== 'session') {
        await get().openSession(target.id);
      }
      if (get().activeSessionId !== target.id) {
        get().showToast('对应的学习会话已不存在');
        return;
      }
      set({ chatDrawerOpen: true, mobileSessionPane: 'chat' });

      const needsExamTools = opts?.mode === 'grade';
      try {
        if (needsExamTools && previousMode !== 'exam-mode') {
          await setSessionTeachingMode(target.id, 'exam-mode');
        }
        await get().sendPrompt(prompt, false, null);
      } finally {
        if (needsExamTools && previousMode !== 'exam-mode') {
          await waitForPendingSaves();
          await setSessionTeachingMode(target.id, previousMode);
        }
      }
    },

    generateExamForSchedule: async (scheduleId) => {
      const sched = (get().doc.schedules ?? []).find((item) => item.id === scheduleId);
      if (!sched) return;
      const beforeIds = new Set((get().doc.examPapers ?? []).map((paper) => paper.id));
      const source = sched.sourceSessionId
        ? (get().doc.sessions ?? []).find((session) => session.id === sched.sourceSessionId) ?? null
        : null;

      if (source) {
        if (get().runningTurns[sessionTurnKey(get().doc.id, source.id)]) {
          get().showToast('原学习会话正在运行，请稍后再抽查');
          return;
        }
        const previousMode = source.teachingMode;
        if (get().activeSessionId !== source.id || get().viewMode !== 'session') {
          await get().openSession(source.id);
        }
        set({ chatDrawerOpen: true, mobileSessionPane: 'chat' });
        try {
          if (previousMode !== 'exam-mode') {
            await setSessionTeachingMode(source.id, 'exam-mode');
          }
          await get().sendPrompt(examTaskPrompt(sched.title, sched.topic, sched.prompt), false, null);
        } finally {
          if (previousMode !== 'exam-mode') {
            await waitForPendingSaves();
            await setSessionTeachingMode(source.id, previousMode);
          }
        }
      } else {
        // No owning learning session: the study concierge's 命题老师 authors the
        // paper directly into 试题集, still without creating a learning session.
        get().openNotebookHub();
        get().openConciergeSession('concierge-exam');
        await get().sendConciergePrompt(
          `【学习任务命题】请为定时学习任务「${sched.title}」命题，考查主题：「${sched.topic}」。请直接调用 exam_create_paper 出一套约 5 题的小测卷并收入本笔记本「试题集」，不要新建或调取学习会话，也不要点亮讲解舞台。\n原任务说明：${sched.prompt}`,
        );
      }

      const added = latestAddedPaper(beforeIds);
      if (added) {
        get().openExamBank(added.id);
        get().showToast(`命题老师已出好《${added.title}》，试卷已收入试题集`);
      } else {
        get().showToast('这次没有生成试卷，请检查模型配置后再试');
      }
    },
  };
};
