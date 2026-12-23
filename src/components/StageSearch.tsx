import { useRef } from 'react';
import { Search, X } from 'lucide-react';

interface StageSearchProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

/** Keep the clear target stationary between pointer-down, blur and click. */
export function StageSearch({ label, value, onChange }: StageSearchProps) {
  const input = useRef<HTMLInputElement>(null);
  const clear = () => {
    onChange('');
    input.current?.focus({ preventScroll: true });
  };
  return (
    <div className="jj-stage-search relative flex items-center min-w-0 w-32 sm:w-36">
      <Search aria-hidden className="pointer-events-none size-3.5 absolute left-2.5 text-[var(--md-sys-color-on-surface-variant)]" />
      <input
        ref={input}
        type="text"
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
          event.preventDefault();
          event.stopPropagation();
          if (value) clear();
          else event.currentTarget.blur();
        }}
        placeholder={label}
        className="w-full min-w-0 pl-8 pr-8 h-8 rounded-full text-xs placeholder:text-[var(--md-sys-color-on-surface-variant)] bg-[var(--md-sys-color-surface-container)]"
      />
      {value && (
        <button
          type="button"
          aria-label="清空搜索"
          title="清空搜索 (Esc)"
          onClick={clear}
          className="jj-press-scale absolute right-0 size-8 grid place-items-center rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
