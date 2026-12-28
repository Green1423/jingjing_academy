import { SafePopoverContent } from '@/components/ui/SafeMenuContent';
import { useEffect, useState, type FC } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Highlighter } from 'lucide-react';
import { INK_PALETTES } from '@/theme/palette';
import { onInkDrawStart } from './inkDrawEvents';
import { HIGHLIGHT_WIDTHS, type InkToolConfig } from './inkTypes';
import { InkSteppedSlider } from './InkSteppedSlider';

interface InkHighlighterPopoverProps {
  config: InkToolConfig;
  onChange: (next: InkToolConfig) => void;
}

export const InkHighlighterPopover: FC<InkHighlighterPopoverProps> = ({ config, onChange }) => {
  const [open, setOpen] = useState(false);
  const active = config.activeTool === 'highlighter';
  useEffect(() => (open ? onInkDrawStart(() => setOpen(false)) : undefined), [open]);
  return (
  <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Trigger asChild>
      <button
        type="button"
        onClick={(e) => {
          if (!active) {
            e.preventDefault();
            onChange({ ...config, activeTool: 'highlighter' });
            setOpen(false);
          }
        }}
        className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-full transition-colors ${
          active
            ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] font-medium'
            : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
        }`}
        aria-pressed={active}
        title="荧光笔（选中后直接绘制，再次点击调粗细/颜色/直线）"
      >
        <Highlighter className="w-3.5 h-3.5" />
        <span
          style={{ backgroundColor: config.highlighter.color }}
          className="w-2 h-2 rounded-full border border-jj-paper/40"
        />
      </button>
    </Popover.Trigger>
    <Popover.Portal>
      <SafePopoverContent data-slot="popover-content"
        side="bottom"
        align="start"
        sideOffset={8}
        className="z-50 max-w-[calc(100vw-1rem)] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto overscroll-contain w-60 p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl space-y-3 text-xs"
      >
        <div className="text-center font-semibold">荧光笔</div>
        <div className="h-11 rounded-xl bg-[var(--md-sys-color-surface-container)] flex items-center justify-center px-4">
          <div
            style={{
              backgroundColor: config.highlighter.color,
              opacity: config.highlighter.opacity,
              height: `${Math.min(28, config.highlighter.widthMm * 2.4)}px`,
            }}
            className="w-full rounded-sm"
          />
        </div>
        <InkSteppedSlider
          values={HIGHLIGHT_WIDTHS}
          current={config.highlighter.widthMm}
          unit="mm"
          onPick={(widthMm) =>
            onChange({
              ...config,
              activeTool: 'highlighter',
              highlighter: { ...config.highlighter, widthMm },
            })
          }
        />
        <div className="space-y-1">
          <div className="flex justify-between text-jj-11">
            <span className="text-[var(--md-sys-color-on-surface-variant)]">不透明度</span>
            <span className="font-mono">{Math.round(config.highlighter.opacity * 100)}%</span>
          </div>
          <input
            type="range"
            aria-label="不透明度"
            min={15}
            max={75}
            value={Math.round(config.highlighter.opacity * 100)}
            onChange={(e) =>
              onChange({
                ...config,
                activeTool: 'highlighter',
                highlighter: { ...config.highlighter, opacity: Number(e.target.value) / 100 },
              })
            }
            className="w-full accent-[var(--md-sys-color-tertiary)]"
          />
        </div>
        <div className="flex items-center gap-2">
          {INK_PALETTES.highlighter.map((hex) => (
            <button
              key={hex}
              aria-label={`颜色 ${hex}`}
              aria-pressed={config.highlighter.color === hex}
              type="button"
              onClick={() =>
                onChange({
                  ...config,
                  activeTool: 'highlighter',
                  highlighter: { ...config.highlighter, color: hex },
                })
              }
              style={{ backgroundColor: hex }}
              className={`w-6 h-6 rounded-full border border-jj-paper/25 ${
                config.highlighter.color === hex ? 'ring-2 ring-[var(--md-sys-color-tertiary)] scale-110' : ''
              }`}
            />
          ))}
          <input
            type="color"
            value={config.highlighter.color}
            onChange={(e) =>
              onChange({
                ...config,
                activeTool: 'highlighter',
                highlighter: { ...config.highlighter, color: e.target.value },
              })
            }
            className="w-6 h-6 rounded-full border-0 bg-transparent cursor-pointer"
          />
        </div>
        <label className="flex items-center justify-between pt-1.5 border-t border-[var(--md-sys-color-outline-variant)] cursor-pointer">
          <span>直线绘制</span>
          <input
            type="checkbox"
            checked={config.highlighter.straightLine}
            onChange={(e) =>
              onChange({
                ...config,
                activeTool: 'highlighter',
                highlighter: { ...config.highlighter, straightLine: e.target.checked },
              })
            }
            className="accent-[var(--md-sys-color-tertiary)] w-4 h-4"
          />
        </label>
      </SafePopoverContent>
    </Popover.Portal>
  </Popover.Root>
  );
};
