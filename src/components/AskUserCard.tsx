import React, { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Check, HelpCircle, Maximize2, Send, Sparkles, X } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { InlineMath } from '@/components/MathMarkdown';
import { normalizeAskUserQuestions, shouldUseSocraticModal } from '@/utils/socratic';

interface AskUserCardProps {
  /**
   * - `floating`: Compact card anchored right beside the Companion Focus during visual explanations.
   * - `inline`: Full-width card inside the chat conversation when not in a visual teaching stage.
   */
  variant: 'floating' | 'inline';
}

export const AskUserCard: React.FC<AskUserCardProps> = ({ variant }) => {
  const { pendingQuestion,
    respondAskUser,
    config,
    socraticModalOpen,
    setSocraticModalOpen, } = useAcademyStore(
    useShallow((s) => ({ pendingQuestion: s.pendingQuestion, respondAskUser: s.respondAskUser, config: s.config, socraticModalOpen: s.socraticModalOpen, setSocraticModalOpen: s.setSocraticModalOpen })),
  );
  const [selected, setSelected] = useState<string[]>([]);
  const [customText, setCustomText] = useState('');

  if (!pendingQuestion) return null;

  const useModal = shouldUseSocraticModal(pendingQuestion, config.teachingMode);
  const normalizedQuestions = normalizeAskUserQuestions(pendingQuestion);
  const questionCount = normalizedQuestions.length;

  // When the Socratic modal is open, don't duplicate the form on the canvas/chat!
  if (socraticModalOpen) return null;

  // When a Socratic/multi-question modal is minimized ("暂收看画布"), show a compact reopen pill
  if (useModal) {
    return (
      <div
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className={
          variant === 'floating'
            ? 'w-[min(320px,78vw)] p-3 rounded-2xl bg-[var(--md-sys-color-surface-container-low)]/98 border border-[var(--md-sys-color-tertiary)]/55 shadow-2xl space-y-2 text-xs'
            : 'rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-tertiary)]/50 p-3.5 shadow-xl space-y-2 text-xs'
        }
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-[var(--md-sys-color-tertiary)] min-w-0">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {pendingQuestion.title?.trim() ||
                (questionCount > 1 ? `苏格拉底多题思考（共 ${questionCount} 题）` : '苏格拉底反问作答')}
            </span>
          </div>
          <button
            type="button"
            onClick={() =>
              void respondAskUser({ selected: [], customText: null, dismissed: true, answers: [] })
            }
            className="p-1 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] shrink-0"
            title="跳过提问"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)] line-clamp-2 leading-snug">
          <InlineMath text={normalizedQuestions[0]?.question ?? pendingQuestion.question} />
        </div>

        <button
          type="button"
          onClick={() => setSocraticModalOpen(true)}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--md-sys-color-tertiary)] text-jj-amber-ink hover:opacity-90 transition-opacity"
        >
          <Maximize2 className="w-3.5 h-3.5" />
          <span>
            {questionCount > 1 ? `打开作答弹窗（共 ${questionCount} 题）` : '打开多行作答弹窗'}
          </span>
        </button>
      </div>
    );
  }

  const isMulti = pendingQuestion.allowMultiple;

  const toggleOption = (label: string) => {
    if (!isMulti) {
      setSelected([]);
      setCustomText('');
      void respondAskUser({
        selected: [label],
        customText: null,
        dismissed: false,
        answers: [
          {
            id: normalizedQuestions[0]?.id ?? 'q1',
            question: pendingQuestion.question,
            selected: [label],
            customText: null,
          },
        ],
      });
      return;
    }
    setSelected((prev) =>
      prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label],
    );
  };

  const handleConfirm = (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanCustom = customText.trim();
    if (selected.length === 0 && !cleanCustom) return;
    const ans = {
      selected: [...selected],
      customText: cleanCustom || null,
      dismissed: false,
      answers: [
        {
          id: normalizedQuestions[0]?.id ?? 'q1',
          question: pendingQuestion.question,
          selected: [...selected],
          customText: cleanCustom || null,
        },
      ],
    };
    setSelected([]);
    setCustomText('');
    void respondAskUser(ans);
  };

  const handleDismiss = () => {
    setSelected([]);
    setCustomText('');
    void respondAskUser({ selected: [], customText: null, dismissed: true, answers: [] });
  };

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className={
        variant === 'floating'
          ? 'w-[min(340px,80vw)] p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)]/98 border border-[var(--md-sys-color-primary)]/45 shadow-2xl space-y-2.5 text-xs'
          : 'rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-primary)]/40 p-4 shadow-xl space-y-3 text-xs'
      }
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <HelpCircle className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0 mt-0.5" />
          <div className="font-medium text-jj-13 leading-snug text-[var(--md-sys-color-on-surface)]">
            <InlineMath text={pendingQuestion.question} />
          </div>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setSocraticModalOpen(true)}
            className="p-1 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
            title="在多行弹窗中作答"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            className="p-1 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
            title="跳过提问"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Clickable Options */}
      {pendingQuestion.options.length > 0 && (
        <div className="space-y-1.5">
          {pendingQuestion.options.map((opt, idx) => {
            const active = selected.includes(opt.label);
            return (
              <button
                key={`${opt.label}-${idx}`}
                type="button"
                onClick={() => toggleOption(opt.label)}
                className={`w-full text-left px-3 py-2 rounded-xl border transition flex items-start gap-2 ${
                  active
                    ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium'
                    : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] hover:border-[var(--md-sys-color-primary)]/60 hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)]'
                }`}
              >
                <span
                  className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 text-jj-10 font-mono ${
                    active
                      ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                      : 'border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)]'
                  }`}
                >
                  {active ? <Check className="w-2.5 h-2.5" /> : String.fromCharCode(65 + idx)}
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

      {/* Always-available Multiline Socratic / Custom Answer Box */}
      <form onSubmit={handleConfirm} className="space-y-1.5 pt-0.5">
        <textarea
          rows={2}
          value={customText}
          onChange={(e) => setCustomText(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              handleConfirm();
            }
          }}
          placeholder={
            pendingQuestion.options.length === 0
              ? '输入你的推理或回答（Enter 换行，Ctrl+Enter 提交）...'
              : isMulti
                ? '补充想法或自填答案（Enter 换行，Ctrl+Enter 提交）...'
                : '或输入你自己的多行回答（Enter 换行，Ctrl+Enter 提交）...'
          }
          className="w-full px-3 py-2 rounded-xl text-xs leading-relaxed bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)] resize-y min-h-[56px]"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
            Enter 换行 · Ctrl+Enter 提交
          </span>
          <button
            type="submit"
            disabled={selected.length === 0 && !customText.trim()}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-40 shrink-0"
          >
            <Send className="w-3 h-3" />
            <span>提交</span>
          </button>
        </div>
      </form>
    </div>
  );
};
