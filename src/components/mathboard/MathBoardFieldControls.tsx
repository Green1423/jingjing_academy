import React, { useEffect, useRef, useState } from 'react';

// ---------------------------------------------------------------------------
// Shared 2D/3D field primitives. Extracted from the old per-board copies.
// ---------------------------------------------------------------------------

export type DraftCommitResult = string | null | void;

/**
 * Draft text input: commits on blur / Enter, not per keystroke. `onCommit` may
 * return a validation error string; it is displayed under the field and keeps
 * the draft focused so the user can correct it. Escape reverts without commit.
 */
export const DraftField: React.FC<{
  value: string;
  onCommit: (value: string) => DraftCommitResult;
  placeholder?: string;
  className?: string;
  mono?: boolean;
  ariaLabel?: string;
  testId?: string;
}> = ({ value, onCommit, placeholder, className = '', mono = false, ariaLabel, testId }) => {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const focusedRef = useRef(false);
  const skipCommitRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(value);
      setError(null);
    }
  }, [value]);

  const finish = () => {
    const next = draft.trim();
    if (next === value.trim()) {
      setDraft(value);
      setError(null);
      return;
    }
    const result = onCommit(next);
    if (typeof result === 'string' && result) {
      setError(result);
      return;
    }
    setError(null);
  };

  return (
    <span className="block min-w-0">
      <input
        type="text"
        value={draft}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${testId ?? 'mb-draft'}-error` : undefined}
        data-testid={testId}
        spellCheck={false}
        autoComplete="off"
        onFocus={() => { focusedRef.current = true; }}
        onChange={(e) => {
          setDraft(e.target.value);
          if (error) setError(null);
        }}
        onBlur={() => {
          focusedRef.current = false;
          if (skipCommitRef.current) {
            skipCommitRef.current = false;
            setDraft(value);
            setError(null);
            return;
          }
          finish();
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            finish();
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            skipCommitRef.current = true;
            setDraft(value);
            setError(null);
            (e.target as HTMLInputElement).blur();
          }
        }}
        className={`w-full min-w-0 rounded-xl border bg-[var(--md-sys-color-surface-container)] px-2.5 py-1.5 text-jj-11-5 text-[var(--md-sys-color-on-surface)] outline-none transition-colors focus:border-[var(--md-sys-color-primary)] ${
          error ? 'border-[var(--md-sys-color-error)]' : 'border-[var(--md-sys-color-outline)]'
        } ${mono ? 'font-mono' : ''} ${className}`}
      />
      {error && (
        <span
          id={`${testId ?? 'mb-draft'}-error`}
          role="alert"
          className="mb-0 mt-0.5 block text-xs text-[var(--md-sys-color-error)]"
        >
          {error}
        </span>
      )}
    </span>
  );
};

export const ToggleChip: React.FC<{
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  title?: string;
  testId?: string;
  label?: string;
}> = ({ active, onClick, children, title, testId, label }) => (
  <button
    type="button"
    title={title}
    aria-label={label}
    aria-pressed={active}
    data-testid={testId}
    onClick={onClick}
    className={`jj-press-scale inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1 text-jj-11 font-medium transition-colors ${
      active
        ? 'jj-chip-pop border-[var(--md-sys-color-primary)]/45 bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
        : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
    }`}
  >
    {children}
  </button>
);

/** Backwards-compatible name used by the 2D inspector; same component as ToggleChip. */
export const MiniToggle = ToggleChip;

export const FieldLabel: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="mb-1 block text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">{children}</span>
);
