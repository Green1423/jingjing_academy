import React, { useEffect, useRef, useState } from 'react';

// ---------------------------------------------------------------------------
// Draft input (commits on blur / Enter, avoids rebuilding the board per keystroke)
// ---------------------------------------------------------------------------

export const DraftField: React.FC<{
  value: string;
  onCommit: (value: string) => void;
  placeholder?: string;
  className?: string;
  mono?: boolean;
  ariaLabel?: string;
  testId?: string;
}> = ({ value, onCommit, placeholder, className = '', mono = false, ariaLabel, testId }) => {
  const [draft, setDraft] = useState(value);
  const focusedRef = useRef(false);
  const skipCommitRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setDraft(value);
  }, [value]);

  const finish = () => {
    const next = draft.trim();
    if (next !== value.trim()) onCommit(next);
    else setDraft(value);
  };

  return (
    <input
      type="text"
      value={draft}
      placeholder={placeholder}
      aria-label={ariaLabel}
      data-testid={testId}
      spellCheck={false}
      autoComplete="off"
      onFocus={() => { focusedRef.current = true; }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        focusedRef.current = false;
        if (skipCommitRef.current) {
          skipCommitRef.current = false;
          setDraft(value);
          return;
        }
        finish();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          finish();
        } else if (e.key === 'Escape') {
          e.stopPropagation();
          skipCommitRef.current = true;
          setDraft(value);
          (e.target as HTMLInputElement).blur();
        }
      }}
      className={`w-full min-w-0 px-2.5 py-1.5 rounded-xl text-jj-11-5 bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] focus:border-[var(--md-sys-color-primary)] outline-none ${mono ? 'font-mono' : ''} ${className}`}
    />
  );
};

export const MiniToggle: React.FC<{
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  title?: string;
  testId?: string;
}> = ({ active, onClick, children, title, testId }) => (
  <button
    type="button"
    title={title}
    data-testid={testId}
    aria-pressed={active}
    onClick={onClick}
    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-jj-11 font-medium border transition-colors ${
      active
        ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border-[var(--md-sys-color-primary)]/45'
        : 'bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] border-[var(--md-sys-color-outline-variant)] hover:text-[var(--md-sys-color-on-surface)]'
    }`}
  >
    {children}
  </button>
);

export const FieldLabel: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="block text-jj-10 text-[var(--md-sys-color-on-surface-variant)] mb-1">{children}</span>
);
