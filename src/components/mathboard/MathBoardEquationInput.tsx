import React, { useId, useRef, useState } from 'react';
import { Plus } from 'lucide-react';

export interface MathBoardEquationInputProps {
  /**
   * Called with the trimmed draft when the user submits a non-empty equation.
   * Return `{ ok: false, error }` to keep the draft and show the reason; on
   * success the component clears itself so the next equation can be typed.
   */
  onSubmit: (raw: string) => { ok: true; message?: string } | { ok: false; error: string };
  className?: string;
}

const EMPTY_SUBMIT_FALLBACK = '无法添加，请检查输入的方程、函数、点或向量表达式';

/**
 * Compact equation composer for the math-board algebra panel.
 * Self-contained: parent owns parsing/merging and reports failures back.
 */
export function MathBoardEquationInput({
  onSubmit,
  className = '',
}: MathBoardEquationInputProps): React.JSX.Element {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const errorId = useId();

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const raw = draft.trim();
    if (!raw) return;
    let result: { ok: true; message?: string } | { ok: false; error: string };
    try {
      result = onSubmit(raw);
    } catch (err) {
      result = {
        ok: false,
        error: err instanceof Error && err.message ? err.message : '添加失败，请检查输入',
      };
    }
    if (result.ok) {
      setDraft('');
      setError('');
      inputRef.current?.focus();
    } else {
      setError(result.error || EMPTY_SUBMIT_FALLBACK);
    }
  };

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      data-testid="mb-equation-form"
      className={`flex flex-col gap-1 min-w-0 ${className}`.trim()}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <input
          ref={inputRef}
          type="text"
          name="mathboard-equation"
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            if (error) setError('');
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              setDraft('');
              setError('');
            }
          }}
          placeholder="输入函数/方程/向量/点，如 y=a*x^2+b、v=(a,b)、P=(1,2)"
          aria-label="在代数区输入函数、方程、点或向量表达式"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          data-testid="mb-equation-input"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="done"
          className="flex-1 w-full min-w-0 px-2.5 py-1.5 rounded-xl text-jj-11-5 bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] focus:border-[var(--md-sys-color-primary)] outline-none placeholder:text-[var(--md-sys-color-on-surface-variant)]/60"
        />
        <button
          type="submit"
          data-testid="mb-equation-submit"
          title="添加函数/方程/点/向量（Enter）；缺少的参数滑动条自动创建"
          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-jj-11 font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 transition-opacity"
        >
          <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>添加</span>
        </button>
      </div>
      {error && (
        <p
          id={errorId}
          role="alert"
          data-testid="mb-equation-error"
          className="px-1 text-jj-10 text-jj-pink leading-snug break-words"
        >
          {error}
        </p>
      )}
    </form>
  );
}
