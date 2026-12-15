import type { FC } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Eraser, Trash2 } from 'lucide-react';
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
}) => (
  <Popover.Root>
    <Popover.Trigger asChild>
      <button
        type="button"
        onClick={() => onChange({ ...config, activeTool: 'eraser' })}
        className={`p-1.5 rounded-full transition-colors ${
          config.activeTool === 'eraser'
            ? 'bg-red-500/20 text-red-300'
            : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
        }`}
        title="橡皮擦（笔画擦除 / 精细擦除 / 全部擦除）"
      >
        <Eraser className="w-3.5 h-3.5" />
      </button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content
        side="bottom"
        align="start"
        sideOffset={8}
        className="z-50 w-60 p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl space-y-3 text-xs"
      >
        <div className="text-center font-semibold">橡皮擦</div>
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() =>
              onChange({
                ...config,
                activeTool: 'eraser',
                eraser: { ...config.eraser, mode: 'stroke' },
              })
            }
            className={`py-1.5 rounded-xl text-[11px] font-medium ${
              config.eraser.mode === 'stroke'
                ? 'bg-amber-400/25 text-amber-300 ring-1 ring-amber-400/60'
                : 'bg-[var(--md-sys-color-surface-container)]'
            }`}
          >
            笔画擦除
          </button>
          <button
            type="button"
            onClick={() =>
              onChange({
                ...config,
                activeTool: 'eraser',
                eraser: { ...config.eraser, mode: 'precision' },
              })
            }
            className={`py-1.5 rounded-xl text-[11px] font-medium ${
              config.eraser.mode === 'precision'
                ? 'bg-amber-400/25 text-amber-300 ring-1 ring-amber-400/60'
                : 'bg-[var(--md-sys-color-surface-container)]'
            }`}
          >
            精细擦除
          </button>
          <button
            type="button"
            disabled={strokeCount === 0}
            onClick={onClearAll}
            className="py-1.5 rounded-xl text-[11px] font-medium bg-red-500/15 text-red-300 hover:bg-red-500/25 disabled:opacity-35 inline-flex items-center justify-center gap-0.5"
          >
            <Trash2 className="w-3 h-3" />
            <span>全擦</span>
          </button>
        </div>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
);
