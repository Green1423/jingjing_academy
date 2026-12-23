import { prefersReducedMotion } from '@/utils/motion';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  LayoutList,
  Lightbulb,
  Send,
  Sparkles,
  SquareStack,
  X,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { InlineMath, MathMarkdown } from '@/components/MathMarkdown';
import {
  buildAskUserQuestionAnswers,
  formatHandoverAnswersForPrompt,
  isQuestionAnswered,
  normalizeAskUserQuestions,
  normalizeHandoverQuestions,
  type SocraticQuestionDraft,
} from '@/utils/socratic';

/**
 * Dedicated Material Design 3 Socratic Multi-Question & Multiline Modal.
 *
 * Supports both:
 * 1. `pendingQuestion` (`ask_user` tool — single or multi-question interactive pause)
 * 2. `handoverActive` / `socratic-drill` (`handover_control` tool — multi-question Socratic drill)
 *
 * Minimizing via "暂收看画布" preserves all typed multiline drafts so learners can
 * inspect the canvas, mindmap, slides, or PDF while composing their reasoning.
 */
export const SocraticQuestionModal: React.FC = () => {
  const { pendingQuestion,
    handoverActive,
    handoverTitle,
    handoverQuestions,
    focusBubble,
    config,
    activeSessionId,
    isRunning,
    socraticModalOpen,
    setSocraticModalOpen,
    respondAskUser,
    sendPrompt,
    sendStepFollowup,
    stepMode,
    activeStepIndex, } = useAcademyStore(
    useShallow((s) => ({ pendingQuestion: s.pendingQuestion, handoverActive: s.handoverActive, handoverTitle: s.handoverTitle, handoverQuestions: s.handoverQuestions, focusBubble: s.focusBubble, config: s.config, activeSessionId: s.activeSessionId, isRunning: s.isRunning, socraticModalOpen: s.socraticModalOpen, setSocraticModalOpen: s.setSocraticModalOpen, respondAskUser: s.respondAskUser, sendPrompt: s.sendPrompt, sendStepFollowup: s.sendStepFollowup, stepMode: s.stepMode, activeStepIndex: s.activeStepIndex })),
  );

  const isAskUser = Boolean(pendingQuestion);
  const isHandover = !isAskUser && (handoverActive || config.teachingMode === 'socratic-drill');
  const hasActivePrompt = isAskUser || isHandover;
  const open = socraticModalOpen && hasActivePrompt;

  const items = useMemo(() => {
    if (pendingQuestion) return normalizeAskUserQuestions(pendingQuestion);
    if (isHandover) return normalizeHandoverQuestions(focusBubble, handoverQuestions);
    return [];
  }, [pendingQuestion, isHandover, focusBubble, handoverQuestions]);

  const modalTitle = useMemo(() => {
    if (pendingQuestion) {
      return (
        pendingQuestion.title?.trim() ||
        (items.length > 1 ? `苏格拉底多题思考（共 ${items.length} 题）` : '苏格拉底反问作答')
      );
    }
    return (
      handoverTitle?.trim() ||
      (items.length > 1 ? `苏格拉底递进演练（共 ${items.length} 题）` : '轮到你思考推理啦')
    );
  }, [pendingQuestion, handoverTitle, items.length]);

  const sessionKey = useMemo(() => {
    if (pendingQuestion) return `ask:${pendingQuestion.requestId}`;
    if (isHandover) {
      const ids = handoverQuestions.map((q) => `${q.id}:${q.question.slice(0, 24)}`).join('|');
      return `handover:${activeSessionId ?? 'none'}:${handoverTitle ?? ''}:${ids}:${(focusBubble ?? '').slice(0, 60)}`;
    }
    return 'none';
  }, [pendingQuestion, isHandover, activeSessionId, handoverTitle, handoverQuestions, focusBubble]);

  const [drafts, setDrafts] = useState<Record<string, SocraticQuestionDraft>>({});
  const [revealedHints, setRevealedHints] = useState<Record<string, boolean>>({});
  const [viewLayout, setViewLayout] = useState<'all' | 'focus'>('all');
  const [focusedIdx, setFocusedIdx] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Reset drafts ONLY when a brand-new question set arrives (never on minimize/reopen!)
  useEffect(() => {
    setDrafts({});
    setRevealedHints({});
    setFocusedIdx(0);
    setSubmitting(false);
    setViewLayout('all');
  }, [sessionKey]);

  const answeredCount = useMemo(
    () => items.filter((item) => isQuestionAnswered(drafts[item.id])).length,
    [items, drafts],
  );

  const canSubmit = answeredCount > 0 && !submitting && (isAskUser || !isRunning);

  const updateText = (qId: string, text: string) => {
    setDrafts((prev) => ({
      ...prev,
      [qId]: {
        selected: prev[qId]?.selected ?? [],
        text,
      },
    }));
  };

  const toggleOption = (qId: string, label: string, allowMultiple: boolean) => {
    setDrafts((prev) => {
      const cur = prev[qId] ?? { selected: [], text: '' };
      let nextSelected: string[];
      if (allowMultiple) {
        nextSelected = cur.selected.includes(label)
          ? cur.selected.filter((x) => x !== label)
          : [...cur.selected, label];
      } else {
        nextSelected = cur.selected.includes(label) ? [] : [label];
      }
      return {
        ...prev,
        [qId]: { ...cur, selected: nextSelected },
      };
    });
  };

  const toggleHint = (qId: string) => {
    setRevealedHints((prev) => ({ ...prev, [qId]: !prev[qId] }));
  };

  const handleJumpToQuestion = (idx: number, qId: string) => {
    setFocusedIdx(idx);
    if (viewLayout === 'all') {
      cardRefs.current[qId]?.scrollIntoView({ behavior: prefersReducedMotion() ? 'instant' : 'smooth', block: 'nearest' });
    }
  };

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      if (pendingQuestion) {
        const answers = buildAskUserQuestionAnswers(items, drafts);
        const first = answers[0];
        await respondAskUser({
          selected: first?.selected ?? [],
          customText:
            items.length === 1
              ? first?.customText ?? null
              : answers
                  .map((a, idx) => {
                    const parts: string[] = [];
                    if (a.selected.length > 0) parts.push(`已选：${a.selected.join('、')}`);
                    if (a.customText) parts.push(a.customText);
                    return `Q${idx + 1}: ${parts.join(' / ') || '（未填）'}`;
                  })
                  .join('\n'),
          dismissed: false,
          answers,
        });
      } else if (isHandover) {
        const formatted = formatHandoverAnswersForPrompt(handoverTitle, items, drafts);
        setSocraticModalOpen(false);
        setDrafts({});
        if (stepMode && activeStepIndex > 0) {
          await sendStepFollowup(formatted);
        } else {
          await sendPrompt(formatted, false, null);
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDismissPending = async () => {
    if (!pendingQuestion) {
      setSocraticModalOpen(false);
      return;
    }
    setSubmitting(true);
    try {
      await respondAskUser({
        selected: [],
        customText: null,
        dismissed: true,
        answers: [],
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (canSubmit) {
        void handleSubmit();
      }
    }
  };

  if (!hasActivePrompt || items.length === 0) return null;

  const visibleItems =
    viewLayout === 'focus' && items.length > 1
      ? [{ item: items[Math.min(focusedIdx, items.length - 1)], idx: Math.min(focusedIdx, items.length - 1) }]
      : items.map((item, idx) => ({ item, idx }));

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        // Closing via backdrop / Esc minimizes without losing drafts!
        setSocraticModalOpen(nextOpen);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-[var(--md-sys-color-scrim)]/55 z-[75]" />
        <Dialog.Content data-slot="dialog-content"
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[76] w-[min(740px,95vw)] max-h-[90dvh] rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-tertiary)]/45 shadow-2xl flex flex-col overflow-hidden outline-none"
        >
          {/* Header */}
          <div className="px-4 md:px-6 py-3.5 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]/70 flex items-start justify-between gap-3 shrink-0">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-9 h-9 rounded-2xl bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] flex items-center justify-center shrink-0 mt-0.5">
                <Sparkles className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Dialog.Title className="text-sm md:text-base font-semibold text-[var(--md-sys-color-on-surface)] truncate">
                    {modalTitle}
                  </Dialog.Title>
                  <span
                    className={`px-2 py-0.5 rounded-full text-jj-11 font-medium shrink-0 ${
                      answeredCount === items.length
                        ? 'bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)]'
                        : 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)]'
                    }`}
                  >
                    已作答 {answeredCount} / {items.length} 题
                  </span>
                </div>
                <Dialog.Description className="text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                  支持多行推理输入与公式书写；随时可点「暂收看画布」对照板书后再回来继续作答。
                </Dialog.Description>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {items.length > 1 && (
                <div className="hidden sm:flex items-center p-0.5 rounded-full bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] text-jj-11">
                  <button
                    type="button"
                    onClick={() => setViewLayout('all')}
                    className={`jj-btn-sm inline-flex items-center gap-1 px-2.5 rounded-full transition-colors ${
                      viewLayout === 'all'
                        ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] font-medium'
                        : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                    }`}
                  >
                    <LayoutList className="w-3 h-3" />
                    <span>全部展开</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewLayout('focus')}
                    className={`jj-btn-sm inline-flex items-center gap-1 px-2.5 rounded-full transition-colors ${
                      viewLayout === 'focus'
                        ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] font-medium'
                        : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                    }`}
                  >
                    <SquareStack className="w-3 h-3" />
                    <span>逐题专注</span>
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setSocraticModalOpen(false)}
                className="jj-btn-sm inline-flex items-center gap-1 px-2.5 rounded-full text-xs text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)]"
                title="收起弹窗查看画布（保留已写内容）"
              >
                <Eye className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">暂收看画布</span>
              </button>

              <button
                type="button"
                onClick={() => setSocraticModalOpen(false)}
                className="jj-btn-sm jj-btn-icon p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                title="收起弹窗"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Multi-question Navigator Pills */}
          {items.length > 1 && (
            <div className="px-4 md:px-6 py-2 border-b border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container-low)] flex items-center gap-1.5 overflow-x-auto shrink-0">
              {items.map((q, idx) => {
                const done = isQuestionAnswered(drafts[q.id]);
                const active = viewLayout === 'focus' && focusedIdx === idx;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => handleJumpToQuestion(idx, q.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition shrink-0 border ${
                      active
                        ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] border-[var(--md-sys-color-primary)]'
                        : done
                          ? 'bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)] border-[var(--md-sys-color-mastery)]/40'
                          : 'bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)]/50'
                    }`}
                  >
                    <span>Q{idx + 1}</span>
                    {done && <Check className="w-3 h-3" />}
                  </button>
                );
              })}
            </div>
          )}

          {/* Scrollable Questions List */}
          <div className="flex-1 overflow-y-auto px-4 md:px-6 py-4 space-y-4">
            {visibleItems.map(({ item: q, idx }) => {
              const draft = drafts[q.id] ?? { selected: [], text: '' };
              const done = isQuestionAnswered(draft);
              const hintVisible = Boolean(revealedHints[q.id]);
              return (
                <div
                  key={q.id}
                  ref={(el) => {
                    cardRefs.current[q.id] = el;
                  }}
                  className={`rounded-2xl p-4 border transition-colors space-y-3 ${
                    done
                      ? 'bg-[var(--md-sys-color-surface-container)] border-[var(--md-sys-color-mastery)]/45'
                      : 'bg-[var(--md-sys-color-surface-container)]/90 border-[var(--md-sys-color-outline-variant)]'
                  }`}
                >
                  {/* Question Stem Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-0.5 rounded-full text-jj-11 font-semibold bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                        问题 {idx + 1}
                        {items.length > 1 ? ` / ${items.length}` : ''}
                      </span>
                      {q.options.length > 0 && (
                        <span className="px-2 py-0.5 rounded-full text-jj-10-5 bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]">
                          {q.allowMultiple ? '多选 + 推理' : '单选 / 自由作答'}
                        </span>
                      )}
                      {done && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-jj-10-5 font-medium bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)]">
                          <Check className="w-3 h-3" />
                          <span>已填写</span>
                        </span>
                      )}
                    </div>

                    {q.hint && (
                      <button
                        type="button"
                        onClick={() => toggleHint(q.id)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-jj-11 font-medium transition-colors shrink-0 ${
                          hintVisible
                            ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)]'
                            : 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-tertiary)]'
                        }`}
                      >
                        <Lightbulb className="w-3 h-3" />
                        <span>{hintVisible ? '收起线索' : '思考线索'}</span>
                      </button>
                    )}
                  </div>

                  {/* Question Content (Markdown + LaTeX) */}
                  <div className="text-jj-13-5 leading-relaxed text-[var(--md-sys-color-on-surface)]">
                    <MathMarkdown content={q.question} />
                  </div>

                  {/* Collapsible Hint */}
                  {q.hint && hintVisible && (
                    <div className="px-3.5 py-2.5 rounded-xl bg-[var(--md-sys-color-tertiary-container)]/45 border border-[var(--md-sys-color-tertiary)]/35 text-xs text-[var(--md-sys-color-on-surface)] leading-relaxed">
                      <div className="font-semibold text-[var(--md-sys-color-tertiary)] mb-1 flex items-center gap-1">
                        <Lightbulb className="w-3.5 h-3.5" />
                        <span>小鲸鱼提示</span>
                      </div>
                      <MathMarkdown content={q.hint} />
                    </div>
                  )}

                  {/* Optional Clickable Choices */}
                  {q.options.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {q.options.map((opt, optIdx) => {
                        const active = draft.selected.includes(opt.label);
                        return (
                          <button
                            key={`${opt.label}-${optIdx}`}
                            type="button"
                            onClick={() => toggleOption(q.id, opt.label, q.allowMultiple)}
                            className={`text-left px-3 py-2.5 rounded-xl border transition flex items-start gap-2.5 text-xs ${
                              active
                                ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium shadow-xs'
                                : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:border-[var(--md-sys-color-primary)]/60 text-[var(--md-sys-color-on-surface)]'
                            }`}
                          >
                            <span
                              className={`mt-0.5 w-4.5 h-4.5 rounded-full border flex items-center justify-center shrink-0 text-jj-10 font-mono ${
                                active
                                  ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                                  : 'border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)]'
                              }`}
                            >
                              {active ? (
                                <Check className="w-2.5 h-2.5" />
                              ) : (
                                String.fromCharCode(65 + optIdx)
                              )}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="leading-snug">
                                <InlineMath text={opt.label} />
                              </div>
                              {opt.description && (
                                <div className="text-jj-11 opacity-75 mt-0.5 leading-snug">
                                  <InlineMath text={opt.description} />
                                </div>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Multiline Textarea Input */}
                  {(q.allowCustom !== false || q.options.length === 0) && (
                    <div className="space-y-1.5">
                      <textarea
                        rows={items.length === 1 ? 6 : 3}
                        value={draft.text}
                        onChange={(e) => updateText(q.id, e.target.value)}
                        onKeyDown={handleTextareaKeyDown}
                        autoFocus={idx === 0}
                        placeholder={
                          q.placeholder?.trim() ||
                          (q.options.length > 0
                            ? '可在此补充你的推理过程、理由或反例（支持多行，Enter 换行，Ctrl+Enter 提交）...'
                            : '写下你的推理步骤、直觉猜想或完整解答（支持多行，Enter 换行，Ctrl+Enter 提交）...')
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] text-jj-13 leading-relaxed text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-variant)]/65 outline-none focus:border-[var(--md-sys-color-tertiary)] focus:ring-2 focus:ring-[var(--md-sys-color-tertiary)]/20 resize-y min-h-[84px]"
                      />
                      <div className="flex items-center justify-between text-jj-11 text-[var(--md-sys-color-on-surface-variant)] px-0.5">
                        <span>
                          {draft.text.trim().length > 0
                            ? `已输入 ${draft.text.trim().length} 字 · ${draft.text.split('\n').length} 行`
                            : '支持分点、多行推导与 $LaTeX$ 公式'}
                        </span>
                        {draft.text.length > 0 && (
                          <button
                            type="button"
                            onClick={() => updateText(q.id, '')}
                            className="hover:text-[var(--md-sys-color-on-surface)] underline-offset-2 hover:underline"
                          >
                            清空本题
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Sticky Footer */}
          <div className="px-4 md:px-6 py-3 border-t border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]/75 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-3 text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
              <span className="hidden sm:inline">Enter 换行 · Ctrl+Enter 全部提交</span>
              {isAskUser && (
                <button
                  type="button"
                  onClick={() => void handleDismissPending()}
                  disabled={submitting}
                  className="jj-btn-md text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-error)] underline-offset-2 hover:underline"
                >
                  跳过本轮提问
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              {viewLayout === 'focus' && items.length > 1 && (
                <>
                  <button
                    type="button"
                    disabled={focusedIdx <= 0}
                    onClick={() => setFocusedIdx((i) => Math.max(0, i - 1))}
                    className="jj-btn-md inline-flex items-center gap-1 px-3 rounded-full text-xs border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-40"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>上一题</span>
                  </button>
                  {focusedIdx < items.length - 1 && (
                    <button
                      type="button"
                      onClick={() => setFocusedIdx((i) => Math.min(items.length - 1, i + 1))}
                      className="jj-btn-md inline-flex items-center gap-1 px-3 rounded-full text-xs border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                    >
                      <span>下一题</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </>
              )}

              <button
                type="button"
                onClick={() => setSocraticModalOpen(false)}
                className="jj-btn-md px-3.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
              >
                暂收看画布
              </button>

              <button
                type="button"
                disabled={!canSubmit}
                onClick={() => void handleSubmit()}
                className="jj-btn-md inline-flex items-center gap-1.5 px-4 rounded-full text-xs font-semibold bg-[var(--md-sys-color-tertiary)] text-jj-amber-ink hover:opacity-90 disabled:opacity-40 shadow-sm transition-opacity"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {items.length > 1
                    ? `提交全部回答 (${answeredCount}/${items.length})`
                    : '提交回答'}
                </span>
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
