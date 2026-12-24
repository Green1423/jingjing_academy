import React, { useId, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';

export type MathBoardAlgebraSubmitResult =
  | { ok: true; message?: string; answer?: string }
  | { ok: false; error: string };

export interface MathBoardAlgebraInputProps {
  /**
   * Called with the trimmed draft when the user submits a non-empty expression.
   * Return `{ ok: false, error }` to keep the draft and show the reason; on
   * success the input clears itself for the next expression.
   */
  onSubmit: (raw: string) => MathBoardAlgebraSubmitResult;
  className?: string;
  /** Test id prefix; defaults to the established 2D `mb-equation` ids. */
  testIdPrefix?: string;
  inputName?: string;
  placeholder?: string;
  ariaLabel?: string;
  submitTitle?: string;
  emptyError?: string;
  /** Initial draft for edit mode. Remount (key) when editing another object. */
  initialValue?: string;
  submitLabel?: string;
  autoFocus?: boolean;
  /** Present in edit mode: Esc or the cancel button leaves without saving. */
  onCancel?: () => void;
}

const DEFAULT_PLACEHOLDER = '输入函数/方程/向量/点，如 y=a*x^2+b、v=(a,b)、P=(1,2)';
const DEFAULT_ARIA_LABEL = '在代数区输入函数、方程、点或向量表达式';
const DEFAULT_SUBMIT_TITLE = '添加函数/方程/点/向量（Enter）；缺少的参数滑动条自动创建';
const DEFAULT_EMPTY_ERROR = '无法添加，请检查输入的方程、函数、点或向量表达式';

/**
 * Shared algebra-area expression composer for 2D and 3D. Self-contained:
 * parent owns parsing/merging and reports failures back through onSubmit().
 */
export function MathBoardAlgebraInput({
  onSubmit,
  className = '',
  testIdPrefix = 'mb-equation',
  inputName = 'mathboard-equation',
  placeholder = DEFAULT_PLACEHOLDER,
  ariaLabel = DEFAULT_ARIA_LABEL,
  submitTitle = DEFAULT_SUBMIT_TITLE,
  emptyError = DEFAULT_EMPTY_ERROR,
  initialValue = '',
  submitLabel = '添加',
  autoFocus = false,
  onCancel,
}: MathBoardAlgebraInputProps): React.JSX.Element {
  const [draft, setDraft] = useState(initialValue);
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const errorId = useId();

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const raw = draft.trim();
    if (!raw) return;
    let result: MathBoardAlgebraSubmitResult;
    try {
      result = onSubmit(raw);
    } catch (err) {
      result = {
        ok: false,
        error: err instanceof Error && err.message ? err.message : '添加失败，请检查输入',
      };
    }
    setAnswer(result.ok && result.answer ? raw + ' = ' + result.answer : '');
    if (result.ok) {
      setDraft('');
      setError('');
      inputRef.current?.focus();
    } else {
      setError(result.error || emptyError);
    }
  };

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      data-testid={`${testIdPrefix}-form`}
      className={`flex flex-col gap-1 min-w-0 ${className}`.trim()}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <input
          ref={inputRef}
          type="text"
          name={inputName}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            setAnswer('');
            if (error) setError('');
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              if (onCancel) {
                onCancel();
                return;
              }
              setDraft('');
              setAnswer('');
              setError('');
            }
          }}
          placeholder={placeholder}
          autoFocus={autoFocus}
          aria-label={ariaLabel}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          data-testid={`${testIdPrefix}-input`}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="done"
          className="flex-1 w-full min-w-0 px-2.5 py-1.5 rounded-xl text-jj-11-5 bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline)] aria-invalid:border-[var(--md-sys-color-error)] focus:border-[var(--md-sys-color-primary)] outline-none placeholder:text-[var(--md-sys-color-on-surface-variant)]"
        />
        <button
          type="submit"
          data-testid={`${testIdPrefix}-submit`}
          title={submitTitle}
          className="jj-btn-sm shrink-0 inline-flex items-center gap-1 px-2.5 rounded-xl text-jj-11 font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 transition-opacity"
        >
          <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{submitLabel}</span>
        </button>
        {onCancel && (
          <button
            type="button"
            data-testid={`${testIdPrefix}-cancel`}
            onClick={onCancel}
            title="取消编辑（Esc）"
            aria-label="取消编辑原始表达式"
            className="jj-btn-sm jj-btn-icon shrink-0 inline-flex items-center justify-center p-1.5 rounded-xl text-[var(--md-sys-color-on-surface-variant)] bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
      {answer && (
        <output data-testid={testIdPrefix + '-answer'} className="max-h-16 overflow-y-auto px-1 font-mono text-xs wrap-anywhere text-[var(--md-sys-color-primary)]">
          {answer}
        </output>
      )}
      {error && (
        <p
          id={errorId}
          role="alert"
          data-testid={`${testIdPrefix}-error`}
          className="px-1 text-xs text-[var(--md-sys-color-error)] break-words"
        >
          {error}
        </p>
      )}
    </form>
  );
}
