import { SafePopoverContent } from '@/components/ui/SafeMenuContent';
import { useEffect, useState, type FC } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Eraser, Trash2 } from 'lucide-react';
import { onInkDrawStart } from './inkDrawEvents';
import type { InkToolConfig } from './inkTypes';

interface InkEraserPopoverProps {
  config: InkToolConfig;
  onChange: (next: InkToolConfig) => void;
  onClearAll: () => void;
  strokeCount: number;
}

export const InkEraserPopover: FC<InkEraserPopoverProps> = ({
  config,
  onChange,
  onClearAll,
  strokeCount,
}) => {
  const [open, setOpen] = useState(false);
  const active = config.activeTool === 'eraser';
  useEffect(() => (open ? onInkDrawStart(() => setOpen(false)) : undefined), [open]);
  return (
  <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Trigger asChild>
      <button
        type="button"
        onClick={(e) => {
          if (!active) {
            e.preventDefault();
            onChange({ ...config, activeTool: 'eraser' });
            setOpen(false);
          }
        }}
        className={`p-1.5 rounded-full transition-colors ${
          active
            ? 'bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-error)]'
            : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
        }`}
        aria-pressed={active}
        title="橡皮擦（选中后直接擦除，再次点击切换笔画/精细/全部擦除）"
      >
        <Eraser className="w-3.5 h-3.5" />
      </button>
    </Popover.Trigger>
    <Popover.Portal>
      <SafePopoverContent data-slot="popover-content"
        side="bottom"
        align="start"
        sideOffset={8}
        className="z-50 max-w-[calc(100vw-1rem)] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto overscroll-contain w-60 p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl space-y-3 text-xs"
      >
        <div className="text-center font-semibold">橡皮擦</div>
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            aria-pressed={config.eraser.mode === 'stroke'}
            onClick={() =>
              onChange({
                ...config,
                activeTool: 'eraser',
                eraser: { ...config.eraser, mode: 'stroke' },
              })
            }
            className={`py-1.5 rounded-xl text-jj-11 font-medium ${
              config.eraser.mode === 'stroke'
                ? 'bg-[var(--md-sys-color-tertiary)]/25 text-[var(--md-sys-color-tertiary)] ring-1 ring-[var(--md-sys-color-tertiary)]/60'
                : 'bg-[var(--md-sys-color-surface-container)]'
            }`}
          >
            笔画擦除
          </button>
          <button
            type="button"
            aria-pressed={config.eraser.mode === 'precision'}
            onClick={() =>
              onChange({
                ...config,
                activeTool: 'eraser',
                eraser: { ...config.eraser, mode: 'precision' },
              })
            }
            className={`py-1.5 rounded-xl text-jj-11 font-medium ${
              config.eraser.mode === 'precision'
                ? 'bg-[var(--md-sys-color-tertiary)]/25 text-[var(--md-sys-color-tertiary)] ring-1 ring-[var(--md-sys-color-tertiary)]/60'
                : 'bg-[var(--md-sys-color-surface-container)]'
            }`}
          >
            精细擦除
          </button>
          <button
            type="button"
            disabled={strokeCount === 0}
            onClick={onClearAll}
            className="py-1.5 rounded-xl text-jj-11 font-medium bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)] disabled:opacity-35 inline-flex items-center justify-center gap-0.5"
          >
            <Trash2 className="w-3 h-3" />
            <span>全擦</span>
          </button>
        </div>
      </SafePopoverContent>
    </Popover.Portal>
  </Popover.Root>
  );
};
