import { SafePopoverContent } from '@/components/ui/SafeMenuContent';
import { useEffect, useState, type FC } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { SlidersHorizontal } from 'lucide-react';
import type { PaperPattern, PaperTheme } from '@/types/models';
import { INK_PAPER_BG } from '@/theme/palette';
import { onInkDrawStart } from './inkDrawEvents';

interface InkPaperPopoverProps {
  paperTheme: PaperTheme;
  paperPattern: PaperPattern;
  onPaperChange: (theme: PaperTheme, pattern: PaperPattern) => void;
}

export const InkPaperPopover: FC<InkPaperPopoverProps> = ({
  paperTheme,
  paperPattern,
  onPaperChange,
}) => {
  const [open, setOpen] = useState(false);
  useEffect(() => (open ? onInkDrawStart(() => setOpen(false)) : undefined), [open]);
  return (
  <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Trigger asChild>
      <button
        type="button"
        className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
        title="设置页面背景（浅色/深色 · 空白/横线/网格/点阵）"
      >
        <SlidersHorizontal className="w-3.5 h-3.5" />
      </button>
    </Popover.Trigger>
    <Popover.Portal>
      <SafePopoverContent data-slot="popover-content"
        side="bottom"
        align="start"
        sideOffset={8}
        className="z-50 max-w-[calc(100vw-1rem)] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto overscroll-contain w-72 p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl space-y-3 text-xs"
      >
        <div className="font-semibold">设置页面背景</div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 pr-3 border-r border-[var(--md-sys-color-outline-variant)]">
            {(
              [
                { id: 'light', label: '浅色', bg: INK_PAPER_BG.light },
                { id: 'dark', label: '深色', bg: INK_PAPER_BG.dark },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                aria-pressed={paperTheme === t.id}
                type="button"
                onClick={() => onPaperChange(t.id, paperPattern)}
                className="flex flex-col items-center gap-1"
              >
                <span
                  style={{ backgroundColor: t.bg }}
                  className={`w-7 h-7 rounded-full border ${
                    paperTheme === t.id ? 'ring-2 ring-[var(--md-sys-color-tertiary)] border-[var(--md-sys-color-tertiary)]' : 'border-jj-paper/25'
                  }`}
                />
                <span className="text-jj-10-5">{t.label}</span>
              </button>
            ))}
          </div>
          <div className="grid grid-cols-4 gap-1.5 flex-1">
            {(
              [
                { id: 'blank', label: '空白' },
                { id: 'lined', label: '横线' },
                { id: 'grid', label: '网格' },
                { id: 'dot', label: '点阵' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                aria-pressed={paperPattern === p.id}
                type="button"
                onClick={() => onPaperChange(paperTheme, p.id)}
                className={`py-1.5 rounded-xl border text-jj-10-5 ${
                  paperPattern === p.id
                    ? 'border-[var(--md-sys-color-tertiary)] bg-[var(--md-sys-color-tertiary)]/20 text-[var(--md-sys-color-tertiary)] font-medium'
                    : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </SafePopoverContent>
    </Popover.Portal>
  </Popover.Root>
  );
};
