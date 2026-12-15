import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Check,
  CheckCircle2,
  Clock,
  FileCheck2,
  Flag,
  HelpCircle,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { MathMarkdown, InlineMath } from '@/components/MathMarkdown';
import type { ExamPaper, ExamQuestion } from '@/types/models';

const KIND_LABELS: Record<ExamQuestion['kind'], string> = {
  'single-choice': '单选题',
  'multi-choice': '多选题',
  'true-false': '判断题',
  'fill-blank': '填空题',
  'short-answer': '简答 / 证明题',
};

function optionKey(opt: string, idx: number): string {
  const m = opt.trim().match(/^([A-H])[.、:：\s]/i);
  return m ? m[1].toUpperCase() : String.fromCharCode(65 + idx);
}

function normalizeAnswerToken(raw: string): string {
  return raw.trim().replace(/^([A-H])[.、:：\s].*$/i, '$1').toUpperCase();
}

function autoGradeQuestion(q: ExamQuestion): number | null {
  if (q.kind === 'short-answer') return null; // graded by AI or manually
  if (q.kind === 'single-choice' || q.kind === 'true-false') {
    const user = (q.userSelections[0] ?? q.userAnswer ?? '').trim();
    if (!user) return 0;
    const expected = q.correctAnswers.map((a) => a.trim());
    const hit = expected.some(
      (e) =>
        e.toLowerCase() === user.toLowerCase() ||
        normalizeAnswerToken(e) === normalizeAnswerToken(user),
    );
    return hit ? q.points : 0;
  }
  if (q.kind === 'multi-choice') {
    const uSet = new Set(q.userSelections.map(normalizeAnswerToken));
    const cSet = new Set(q.correctAnswers.map(normalizeAnswerToken));
    if (uSet.size === 0) return 0;
    const exact = uSet.size === cSet.size && [...cSet].every((k) => uSet.has(k));
    if (exact) return q.points;
    const hasWrong = [...uSet].some((k) => !cSet.has(k));
    if (!hasWrong && uSet.size > 0) return Math.round((q.points / 2) * 10) / 10;
    return 0;
  }
  if (q.kind === 'fill-blank') {
    const user = (q.userAnswer ?? '').trim().toLowerCase();
    if (!user) return 0;
    const hit = q.correctAnswers.some((c) => c.trim().toLowerCase() === user);
    return hit ? q.points : null; // non-exact fill-blank can be double-checked by AI
  }
  return null;
}

function formatTimer(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const ExamStageView: React.FC = () => {
  const {
    doc,
    mutateDocument,
    sendPrompt,
    isRunning,
    setChatDrawerOpen,
    triggerSystemConciergeSync,
    showToast,
  } = useAcademyStore();

  const paper = doc.examPaper ?? null;
  const [activeIdx, setActiveIdx] = useState(0);
  const [filterMode, setFilterMode] = useState<'all' | 'unanswered' | 'flagged' | 'wrong'>('all');
  const [timerRunning, setTimerRunning] = useState(true);
  const [remainingSecs, setRemainingSecs] = useState(() => (paper?.durationMinutes ?? 30) * 60);

  useEffect(() => {
    if (paper) {
      setRemainingSecs((paper.durationMinutes || 30) * 60);
      setActiveIdx(0);
    }
  }, [paper?.id]);

  useEffect(() => {
    if (!paper || paper.submitted || !timerRunning) return;
    const t = window.setInterval(() => {
      setRemainingSecs((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(t);
  }, [paper?.id, paper?.submitted, timerRunning]);

  const updatePaper = (fn: (p: ExamPaper) => ExamPaper) => {
    mutateDocument((d) => (d.examPaper ? { ...d, examPaper: fn(d.examPaper) } : d));
  };

  const questions = paper?.questions ?? [];
  const filteredIndices = useMemo(() => {
    return questions
      .map((q, idx) => ({ q, idx }))
      .filter(({ q }) => {
        if (filterMode === 'flagged') return Boolean(q.flagged);
        if (filterMode === 'unanswered') {
          return q.userSelections.length === 0 && !(q.userAnswer ?? '').trim();
        }
        if (filterMode === 'wrong') {
          return paper?.submitted && (q.earnedPoints ?? 0) < q.points;
        }
        return true;
      })
      .map((x) => x.idx);
  }, [questions, filterMode, paper?.submitted]);

  const answeredCount = questions.filter(
    (q) => q.userSelections.length > 0 || Boolean((q.userAnswer ?? '').trim()),
  ).length;

  const hasPendingSubjective = Boolean(
    paper?.submitted &&
      questions.some((q) => (q.kind === 'short-answer' || q.kind === 'fill-blank') && q.earnedPoints == null),
  );

  const handleSelectSingle = (q: ExamQuestion, val: string) => {
    if (paper?.submitted) return;
    updatePaper((p) => ({
      ...p,
      questions: p.questions.map((item) =>
        item.id === q.id ? { ...item, userSelections: [val], userAnswer: val } : item,
      ),
    }));
  };

  const handleToggleMulti = (q: ExamQuestion, val: string) => {
    if (paper?.submitted) return;
    updatePaper((p) => ({
      ...p,
      questions: p.questions.map((item) => {
        if (item.id !== q.id) return item;
        const exists = item.userSelections.includes(val);
        const next = exists
          ? item.userSelections.filter((x) => x !== val)
          : [...item.userSelections, val];
        return { ...item, userSelections: next };
      }),
    }));
  };

  const handleTextAnswer = (q: ExamQuestion, text: string) => {
    if (paper?.submitted) return;
    updatePaper((p) => ({
      ...p,
      questions: p.questions.map((item) =>
        item.id === q.id ? { ...item, userAnswer: text } : item,
      ),
    }));
  };

  const handleToggleFlag = (qid: string) => {
    updatePaper((p) => ({
      ...p,
      questions: p.questions.map((item) =>
        item.id === qid ? { ...item, flagged: !item.flagged } : item,
      ),
    }));
  };

  const handleSubmitExam = () => {
    if (!paper) return;
    let total = 0;
    const graded = paper.questions.map((q) => {
      const score = autoGradeQuestion(q);
      if (score != null) total += score;
      return { ...q, earnedPoints: score };
    });
    updatePaper((p) => ({
      ...p,
      questions: graded,
      submitted: true,
      submittedAt: new Date().toISOString(),
      totalScore: Math.round(total * 10) / 10,
    }));
    setTimerRunning(false);
    showToast(`已交卷！客观题自动评分：${total} / ${paper.maxScore} 分`);
    void triggerSystemConciergeSync(
      `学习者刚刚完成了互动试卷《${paper.title}》（得分 ${total}/${paper.maxScore}）。请更新首页相关模块的掌握进度，如有薄弱点可安排复习任务。`,
    );
  };

  const handleAskAiGrade = async () => {
    if (!paper || isRunning) return;
    const summaryLines = paper.questions.map((q, i) => {
      const ans =
        q.userSelections.length > 0
          ? q.userSelections.join(', ')
          : q.userAnswer?.trim() || '（未作答）';
      return `${i + 1}. [${q.id} / ${KIND_LABELS[q.kind]} / ${q.points}分] 题干：${q.stem}\n   用户作答：${ans}\n   参考答案：${q.correctAnswers.join(' / ')}\n   当前客观分：${q.earnedPoints ?? '待批改'}`;
    });
    setChatDrawerOpen(true);
    await sendPrompt(
      `我已经提交了互动试卷《${paper.title}》，请调用 \`exam_grade_submission\` 为所有待批改的主观题/填空题打分，并对错题给出针对性评语与总评！\n\n${summaryLines.join('\n\n')}`,
      false,
      null,
    );
  };

  const handleRetake = () => {
    if (!paper) return;
    updatePaper((p) => ({
      ...p,
      submitted: false,
      submittedAt: null,
      totalScore: null,
      overallFeedback: null,
      questions: p.questions.map((q) => ({
        ...q,
        userAnswer: '',
        userSelections: [],
        earnedPoints: null,
        aiFeedback: null,
      })),
    }));
    setRemainingSecs((paper.durationMinutes || 30) * 60);
    setTimerRunning(true);
    setFilterMode('all');
    showToast('已重置试卷，可以重新作答');
  };

  if (!paper) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center gap-4 bg-[var(--md-sys-color-surface)]">
        <div className="w-14 h-14 rounded-2xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-primary)] flex items-center justify-center shadow-lg">
          <FileCheck2 className="w-7 h-7" />
        </div>
        <div className="space-y-1 max-w-md">
          <h2 className="text-lg font-semibold">互动试题模式</h2>
          <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
            AI 会根据当前笔记本《{doc.title}》为你命制一套包含单选、多选、判断、填空与简答题的可互动试卷，支持计时、自动判分与主观题 AI 批改。
          </p>
        </div>
        <button
          type="button"
          disabled={isRunning}
          onClick={() =>
            void sendPrompt(
              `请围绕《${doc.title}》调用 exam_create_paper 出一套 6 题的高质量互动测试卷（覆盖单选、多选、判断、填空与 1 道简答题，含 $LaTeX$ 公式与详尽解析）。`,
              false,
              null,
            )
          }
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-xs font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 disabled:opacity-45"
        >
          <Sparkles className="w-4 h-4" />
          <span>{isRunning ? '正在命制试卷...' : '让 AI 立即出卷'}</span>
        </button>
      </div>
    );
  }

  const currentQuestion = questions[activeIdx] ?? questions[0];
  const scorePct =
    paper.submitted && paper.maxScore > 0
      ? Math.round(((paper.totalScore ?? 0) / paper.maxScore) * 100)
      : 0;

  return (
    <div className="w-full h-full flex flex-col bg-[var(--md-sys-color-surface)] overflow-hidden animate-fade-in-up">
      {/* Top Exam Bar */}
      <div className="px-4 py-2.5 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] flex items-center justify-between gap-3 flex-wrap shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0" />
            <h2 className="text-sm font-semibold truncate">{paper.title}</h2>
            <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)] shrink-0">
              {answeredCount} / {questions.length} 题已答 · 满分 {paper.maxScore}
            </span>
          </div>
          {paper.subtitle && (
            <p className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] truncate mt-0.5">
              {paper.subtitle}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Live Countdown Timer */}
          {!paper.submitted && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] text-xs font-mono">
              <Clock
                className={`w-3.5 h-3.5 ${
                  remainingSecs < 180 ? 'text-red-400 animate-pulse' : 'text-[var(--md-sys-color-tertiary)]'
                }`}
              />
              <span>{formatTimer(remainingSecs)}</span>
              <button
                type="button"
                onClick={() => setTimerRunning((v) => !v)}
                className="p-0.5 rounded hover:bg-white/10"
                title={timerRunning ? '暂停计时' : '继续计时'}
              >
                {timerRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              </button>
            </div>
          )}

          {paper.submitted ? (
            <>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => void handleAskAiGrade()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 disabled:opacity-45"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{hasPendingSubjective ? 'AI 批改主观题 & 讲评' : '让 AI 精讲错题'}</span>
              </button>
              <button
                type="button"
                onClick={handleRetake}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>重做</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleSubmitExam}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 shadow-md"
            >
              <Check className="w-3.5 h-3.5" />
              <span>交卷评分</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Split: Left Answer Sheet + Right Question Body */}
      <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
        {/* Left Navigator Sidebar */}
        <aside className="w-full md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/50 p-3.5 space-y-4 overflow-y-auto">
          {paper.submitted && (
            <div className="p-3.5 rounded-2xl bg-[var(--md-sys-color-primary-container)]/40 border border-[var(--md-sys-color-primary)]/40 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)]">
                  试卷得分
                </span>
                <Award className="w-4 h-4 text-[var(--md-sys-color-tertiary)]" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-bold tabular-nums text-[var(--md-sys-color-primary)]">
                  {paper.totalScore ?? 0}
                </span>
                <span className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                  / {paper.maxScore} ({scorePct}%)
                </span>
              </div>
              {hasPendingSubjective && (
                <div className="text-[10.5px] text-amber-300">
                  含待批改主观题，点击右上角「AI 批改」完成终评
                </div>
              )}
              {paper.overallFeedback && (
                <p className="text-[11px] leading-relaxed text-[var(--md-sys-color-on-surface)] pt-1 border-t border-white/10">
                  {paper.overallFeedback}
                </p>
              )}
            </div>
          )}

          {/* Filter Pills */}
          <div className="flex flex-wrap gap-1">
            {(
              [
                { id: 'all', label: '全部' },
                { id: 'unanswered', label: '未答' },
                { id: 'flagged', label: '标记' },
                ...(paper.submitted ? [{ id: 'wrong' as const, label: '错题' }] : []),
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterMode(f.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] transition-colors ${
                  filterMode === f.id
                    ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] font-medium'
                    : 'bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Question Grid */}
          <div className="grid grid-cols-6 md:grid-cols-5 gap-1.5">
            {filteredIndices.map((idx) => {
              const q = questions[idx];
              const isCurrent = idx === activeIdx;
              const isAnswered =
                q.userSelections.length > 0 || Boolean((q.userAnswer ?? '').trim());
              const isFull = paper.submitted && q.earnedPoints != null && q.earnedPoints >= q.points;
              const isWrong = paper.submitted && q.earnedPoints != null && q.earnedPoints < q.points;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setActiveIdx(idx)}
                  className={`relative h-9 rounded-xl text-xs font-mono font-medium border transition-all ${
                    isCurrent
                      ? 'ring-2 ring-[var(--md-sys-color-primary)] border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                      : isFull
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : isWrong
                          ? 'bg-red-500/15 border-red-500/40 text-red-300'
                          : isAnswered
                            ? 'bg-[var(--md-sys-color-surface-container-high)] border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface)]'
                            : 'bg-[var(--md-sys-color-surface-container)] border-transparent text-[var(--md-sys-color-on-surface-variant)] hover:border-[var(--md-sys-color-outline-variant)]'
                  }`}
                >
                  {idx + 1}
                  {q.flagged && (
                    <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-400" />
                  )}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right Active Question Workspace */}
        <div className="flex-1 overflow-y-auto p-5 md:p-8">
          {currentQuestion && (
            <div className="max-w-3xl mx-auto space-y-6 pb-16">
              {/* Question Header */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                    第 {activeIdx + 1} 题 · {KIND_LABELS[currentQuestion.kind]}
                  </span>
                  <span className="text-xs font-mono text-[var(--md-sys-color-on-surface-variant)]">
                    {currentQuestion.points} 分
                  </span>
                  {currentQuestion.tags.map((t) => (
                    <span
                      key={t}
                      className="px-2 py-0.5 rounded-full text-[10.5px] bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)]"
                    >
                      #{t}
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleFlag(currentQuestion.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs border transition-colors ${
                    currentQuestion.flagged
                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                      : 'border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                  }`}
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>{currentQuestion.flagged ? '已标记' : '标记存疑'}</span>
                </button>
              </div>

              {/* Stem */}
              <div className="p-5 rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] text-[15px] leading-relaxed">
                <MathMarkdown content={currentQuestion.stem} />
              </div>

              {/* Interactive Answer Controls */}
              {(currentQuestion.kind === 'single-choice' ||
                currentQuestion.kind === 'true-false') && (
                <div className="space-y-2.5">
                  {currentQuestion.options.map((opt, oi) => {
                    const key =
                      currentQuestion.kind === 'true-false' ? opt : optionKey(opt, oi);
                    const selected =
                      currentQuestion.userSelections.includes(key) ||
                      currentQuestion.userSelections.includes(opt);
                    const isCorrectOpt =
                      paper.submitted &&
                      currentQuestion.correctAnswers.some(
                        (a) =>
                          normalizeAnswerToken(a) === normalizeAnswerToken(key) ||
                          a.trim() === opt.trim(),
                      );
                    return (
                      <button
                        key={oi}
                        type="button"
                        disabled={paper.submitted}
                        onClick={() => handleSelectSingle(currentQuestion, key)}
                        className={`w-full text-left px-4 py-3.5 rounded-2xl border transition-all flex items-start gap-3 ${
                          paper.submitted && isCorrectOpt
                            ? 'border-emerald-500/60 bg-emerald-500/12 text-[var(--md-sys-color-on-surface)]'
                            : paper.submitted && selected && !isCorrectOpt
                              ? 'border-red-500/60 bg-red-500/12 text-[var(--md-sys-color-on-surface)]'
                              : selected
                                ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/50 text-[var(--md-sys-color-on-surface)] font-medium'
                                : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container)] hover:border-[var(--md-sys-color-primary)]/45'
                        }`}
                      >
                        <span
                          className={`w-6 h-6 rounded-full border flex items-center justify-center text-xs font-mono shrink-0 mt-0.5 ${
                            selected
                              ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                              : 'border-[var(--md-sys-color-outline-variant)]'
                          }`}
                        >
                          {currentQuestion.kind === 'true-false'
                            ? oi === 0
                              ? '✓'
                              : '✕'
                            : key}
                        </span>
                        <div className="flex-1 min-w-0 text-sm leading-relaxed">
                          <InlineMath text={opt} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {currentQuestion.kind === 'multi-choice' && (
                <div className="space-y-2.5">
                  <div className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                    本题为多选题，请选择所有正确选项：
                  </div>
                  {currentQuestion.options.map((opt, oi) => {
                    const key = optionKey(opt, oi);
                    const selected = currentQuestion.userSelections.includes(key);
                    const isCorrectOpt =
                      paper.submitted &&
                      currentQuestion.correctAnswers.some(
                        (a) => normalizeAnswerToken(a) === key,
                      );
                    return (
                      <button
                        key={oi}
                        type="button"
                        disabled={paper.submitted}
                        onClick={() => handleToggleMulti(currentQuestion, key)}
                        className={`w-full text-left px-4 py-3.5 rounded-2xl border transition-all flex items-start gap-3 ${
                          paper.submitted && isCorrectOpt
                            ? 'border-emerald-500/60 bg-emerald-500/12'
                            : paper.submitted && selected && !isCorrectOpt
                              ? 'border-red-500/60 bg-red-500/12'
                              : selected
                                ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/50 font-medium'
                                : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container)]'
                        }`}
                      >
                        <span
                          className={`w-5 h-5 rounded-md border flex items-center justify-center text-xs shrink-0 mt-0.5 ${
                            selected
                              ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                              : 'border-[var(--md-sys-color-outline-variant)]'
                          }`}
                        >
                          {selected ? <Check className="w-3.5 h-3.5" /> : key}
                        </span>
                        <div className="flex-1 min-w-0 text-sm leading-relaxed">
                          <InlineMath text={opt} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {(currentQuestion.kind === 'fill-blank' ||
                currentQuestion.kind === 'short-answer') && (
                <div className="space-y-2">
                  <label className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                    {currentQuestion.kind === 'fill-blank'
                      ? '请填写你的答案：'
                      : '请写出完整推导或解答过程（交卷后可一键由 AI 批改）：'}
                  </label>
                  <textarea
                    rows={currentQuestion.kind === 'fill-blank' ? 2 : 6}
                    disabled={paper.submitted}
                    value={currentQuestion.userAnswer ?? ''}
                    onChange={(e) => handleTextAnswer(currentQuestion, e.target.value)}
                    placeholder={
                      currentQuestion.kind === 'fill-blank'
                        ? '输入填空答案（支持公式文本）...'
                        : '在此分步骤写下你的解答与论证过程...'
                    }
                    className="w-full p-4 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] focus:border-[var(--md-sys-color-primary)] outline-none text-sm leading-relaxed resize-y"
                  />
                </div>
              )}

              {/* Post-Submission Grading & Analysis */}
              {paper.submitted && (
                <div className="p-5 rounded-3xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] space-y-3 animate-fade-in-up">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      {currentQuestion.earnedPoints == null ? (
                        <>
                          <HelpCircle className="w-4 h-4 text-amber-400" />
                          <span className="text-amber-300">待 AI 批改主观题</span>
                        </>
                      ) : currentQuestion.earnedPoints >= currentQuestion.points ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                          <span className="text-emerald-300">
                            回答正确 (+{currentQuestion.earnedPoints} 分)
                          </span>
                        </>
                      ) : (
                        <>
                          <XCircle className="w-4 h-4 text-red-400" />
                          <span className="text-red-300">
                            得分 {currentQuestion.earnedPoints} / {currentQuestion.points}
                          </span>
                        </>
                      )}
                    </div>
                    <span className="text-xs font-mono text-[var(--md-sys-color-primary)]">
                      参考答案：{currentQuestion.correctAnswers.join(' / ')}
                    </span>
                  </div>

                  {currentQuestion.aiFeedback && (
                    <div className="p-3 rounded-2xl bg-[var(--md-sys-color-primary-container)]/35 border border-[var(--md-sys-color-primary)]/30 text-xs leading-relaxed">
                      <div className="font-semibold text-[var(--md-sys-color-primary)] mb-1">
                        AI 批改评语
                      </div>
                      <MathMarkdown content={currentQuestion.aiFeedback} />
                    </div>
                  )}

                  {currentQuestion.explanation && (
                    <div className="text-xs leading-relaxed text-[var(--md-sys-color-on-surface)] pt-1 border-t border-[var(--md-sys-color-outline-variant)]/50">
                      <div className="font-semibold text-[var(--md-sys-color-on-surface-variant)] mb-1">
                        详细解析
                      </div>
                      <MathMarkdown content={currentQuestion.explanation} />
                    </div>
                  )}
                </div>
              )}

              {/* Bottom Prev / Next Navigation */}
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  disabled={activeIdx <= 0}
                  onClick={() => setActiveIdx((i) => Math.max(0, i - 1))}
                  className="px-4 py-2 rounded-full text-xs bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)] disabled:opacity-35"
                >
                  上一题
                </button>
                <button
                  type="button"
                  disabled={activeIdx >= questions.length - 1}
                  onClick={() => setActiveIdx((i) => Math.min(questions.length - 1, i + 1))}
                  className="px-4 py-2 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90 disabled:opacity-35"
                >
                  下一题
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
