import React, { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ArrowLeft, BookX, CheckCircle2, FileCheck2, MessageSquare, Sparkles } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { InlineMath, MathMarkdown } from '@/components/MathMarkdown';
import {
  buildWrongQuestionPrompt,
  collectWrongQuestionGroups,
  findSessionForPaper,
  EXAM_KIND_LABELS as KIND_LABELS,
  formatExamAnswer,
  type WrongQuestionGroup,
} from '@/utils/examCollection';
import type { ExamQuestion } from '@/types/models';

/**
 * Per-notebook wrong-question book, derived from all graded exam papers.
 * Follow-up always targets the paper's corresponding session when one exists.
 */
export const WrongBookView: React.FC = () => {
  const { examPapers, docTitle, sessions, openNotebookHub, openExamBank, sendExamFollowUp } = useAcademyStore(
    useShallow((s) => ({
      examPapers: s.doc.examPapers,
      docTitle: s.doc.title,
      sessions: s.doc.sessions,
      openNotebookHub: s.openNotebookHub,
      openExamBank: s.openExamBank,
      sendExamFollowUp: s.sendExamFollowUp,
    })),
  );
  const [busyQuestionKey, setBusyQuestionKey] = useState<string | null>(null);
  const groups = useMemo(() => collectWrongQuestionGroups(examPapers), [examPapers]);
  const total = groups.reduce((sum, group) => sum + group.questionIndexes.length, 0);

  const handleExplain = async (
    group: WrongQuestionGroup,
    question: ExamQuestion,
  ) => {
    const key = `${group.paper.id}:${question.id}`;
    setBusyQuestionKey(key);
    try {
      await sendExamFollowUp(group.paper.id, buildWrongQuestionPrompt(group.paper, question), {
        mode: 'explain',
      });
    } finally {
      setBusyQuestionKey(null);
    }
  };

  return (
    <div data-ctx-zone="wrong-book" className="w-full h-full overflow-y-auto bg-[var(--md-sys-color-surface)]">
      <div className="max-w-4xl mx-auto px-4 md:px-8 py-6 pb-24 space-y-5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={openNotebookHub}
              className="p-2 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] shrink-0"
              title="返回笔记本首页"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <span className="w-10 h-10 rounded-2xl bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] flex items-center justify-center shrink-0">
              <BookX className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-semibold">错题本</h1>
                <span className="px-2 py-0.5 rounded-full text-jj-10-5 bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]">
                  {total} 题
                </span>
              </div>
              <p className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] truncate">
                <InlineMath text={docTitle} /> · 来自已交卷/已批改且得分低于满分的题目
              </p>
            </div>
          </div>
        </div>

        {groups.length === 0 ? (
          <div className="p-8 rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 mx-auto text-[var(--md-sys-color-mastery)]" />
            <h2 className="text-sm font-semibold">暂时没有错题</h2>
            <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
              交卷并完成评分后，做错或失分的题目会自动汇总到这里，方便按试卷回看和针对讲解。
            </p>
          </div>
        ) : (
          groups.map((group) => {
            const sourceSession = findSessionForPaper({ sessions }, group.paper);
            return (
              <section
                key={group.paper.id}
                className="rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] overflow-hidden"
              >
                <div className="px-4 md:px-5 py-3.5 border-b border-[var(--md-sys-color-outline-variant)] flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <FileCheck2 className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0" />
                      <h2 className="text-sm font-semibold truncate">
                        <InlineMath text={group.paper.title} />
                      </h2>
                    </div>
                    <p className="text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)] mt-1">
                      {group.questionIndexes.length} 道错题 · 得分 {group.paper.totalScore ?? 0}/{group.paper.maxScore}
                      {sourceSession
                        ? <> · 对应会话「<InlineMath text={sourceSession.title} />」</>
                        : ' · 未找到对应学习会话'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openExamBank(group.paper.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] shrink-0"
                  >
                    <FileCheck2 className="w-3.5 h-3.5" />
                    <span>打开这份试卷</span>
                  </button>
                </div>

                <div className="p-3 md:p-4 space-y-3">
                  {group.questionIndexes.map((questionIndex) => {
                    const question = group.paper.questions[questionIndex];
                    const key = `${group.paper.id}:${question.id}`;
                    const busy = busyQuestionKey === key;
                    return (
                      <article
                        key={key}
                        data-ctx-exam-question-id={question.id}
                        data-ctx-exam-question-paper-id={group.paper.id}
                        className="jj-deferred-item-tall jj-card-lift rounded-2xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]/70 p-4 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-[var(--md-sys-color-primary)]">
                            第 {questionIndex + 1} 题 · {KIND_LABELS[question.kind] ?? question.kind}
                          </span>
                          <span className="text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
                            得分 {question.earnedPoints ?? '待批改'} / {question.points}
                          </span>
                        </div>
                        <div className="text-jj-14 leading-relaxed">
                          <MathMarkdown content={question.stem} />
                        </div>
                        {question.options.length > 0 && (
                          <div className="grid gap-1">
                            {question.options.map((option, idx) => (
                              <div
                                key={idx}
                                className="px-3 py-1.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] text-jj-12-5 leading-relaxed"
                              >
                                <MathMarkdown content={option} />
                              </div>
                            ))}
                          </div>
                        )}
                        <div className="grid gap-2 md:grid-cols-2 pt-1">
                          <div className="rounded-xl p-2.5 bg-[var(--md-sys-color-error-container)]/35 border border-[var(--md-sys-color-error)]/25">
                            <div className="text-jj-10-5 font-medium text-[var(--md-sys-color-error)]">
                              我的作答
                            </div>
                            <div className="text-jj-12-5 leading-relaxed whitespace-pre-wrap mt-1">
                              <InlineMath text={formatExamAnswer(question)} className="whitespace-pre-wrap" />
                            </div>
                          </div>
                          <div className="rounded-xl p-2.5 bg-[var(--md-sys-color-mastery-container)]/45 border border-[var(--md-sys-color-mastery)]/25">
                            <div className="text-jj-10-5 font-medium text-[var(--md-sys-color-mastery)]">
                              参考答案
                            </div>
                            <div className="text-jj-12-5 leading-relaxed whitespace-pre-wrap mt-1">
                              <InlineMath text={question.correctAnswers.join(' / ') || '（详见解析）'} className="whitespace-pre-wrap" />
                            </div>
                          </div>
                        </div>
                        {question.explanation && (
                          <details className="rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] px-3 py-2">
                            <summary className="cursor-pointer text-jj-11-5 font-medium text-[var(--md-sys-color-on-surface-variant)]">
                              查看原解析与批改评语
                            </summary>
                            <div className="pt-2 text-jj-12-5 leading-relaxed text-[var(--md-sys-color-on-surface)]">
                              <MathMarkdown content={question.explanation} />
                            </div>
                            {question.aiFeedback && (
                              <div className="mt-2 pt-2 border-t border-[var(--md-sys-color-outline-variant)] text-jj-12 leading-relaxed text-[var(--md-sys-color-on-surface-variant)] whitespace-pre-wrap">
                                <InlineMath text={question.aiFeedback} className="whitespace-pre-wrap" />
                              </div>
                            )}
                          </details>
                        )}
                        {question.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {question.tags.map((tag) => (
                              <span
                                key={tag}
                                className="px-2 py-0.5 rounded-full text-jj-10 bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]"
                              >
                                <InlineMath text={tag} />
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="flex justify-end pt-1">
                          <button
                            type="button"
                            disabled={busyQuestionKey !== null || !sourceSession}
                            onClick={() => void handleExplain(group, question)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 disabled:opacity-45"
                            title={
                              sourceSession
                                ? `回到「${sourceSession.title}」继续讲这道题`
                                : '未找到对应学习会话时不会新建会话'
                            }
                          >
                            {busy ? (
                              <MessageSquare className="w-3.5 h-3.5 jj-live-pulse" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {busy
                                ? '正在交给对应会话…'
                                : sourceSession
                                  ? '让对应会话老师接着讲这题'
                                  : '未找到对应会话'}
                            </span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })
        )}
      </div>
    </div>
  );
};
