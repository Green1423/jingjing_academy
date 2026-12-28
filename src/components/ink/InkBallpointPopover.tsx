import { SafePopoverContent } from '@/components/ui/SafeMenuContent';
import { useEffect, useState, type FC } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { PenTool } from 'lucide-react';
import { INK_PALETTES } from '@/theme/palette';
import { onInkDrawStart } from './inkDrawEvents';
import { BALLPOINT_WIDTHS, type InkToolConfig } from './inkTypes';
import { InkSteppedSlider } from './InkSteppedSlider';

interface InkBallpointPopoverProps {
  config: InkToolConfig;
  onChange: (next: InkToolConfig) => void;
}

export const InkBallpointPopover: FC<InkBallpointPopoverProps> = ({ config, onChange }) => {
  const [open, setOpen] = useState(false);
  const active = config.activeTool === 'ballpoint';
  useEffect(() => (open ? onInkDrawStart(() => setOpen(false)) : undefined), [open]);
  return (
  <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Trigger asChild>
      <button
        type="button"
        onClick={(e) => {
          if (!active) {
            e.preventDefault();
            onChange({ ...config, activeTool: 'ballpoint' });
            setOpen(false);
          }
        }}
        className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-full transition-colors ${
          active
            ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium'
            : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
        }`}
        aria-pressed={active}
        title="圆珠笔（选中后直接绘制，再次点击调粗细/透明度/颜色）"
      >
        <PenTool className="w-3.5 h-3.5" />
        <span
          style={{ backgroundColor: config.ballpoint.color }}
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
        <div className="text-center font-semibold">圆珠笔</div>
        <div className="h-12 rounded-xl bg-[var(--md-sys-color-surface-container)] flex items-center justify-center">
          <svg viewBox="0 0 180 40" className="w-40 h-9">
            <path
              d="M 12 22 Q 55 34, 95 20 T 168 20"
              fill="none"
              stroke={config.ballpoint.color}
              strokeWidth={Math.max(1.5, config.ballpoint.widthMm * 2.8)}
              strokeOpacity={config.ballpoint.opacity}
              strokeLinecap="round"
            />
          </svg>
        </div>
        <InkSteppedSlider
          values={BALLPOINT_WIDTHS}
          current={config.ballpoint.widthMm}
          unit="mm"
          onPick={(widthMm) =>
            onChange({
              ...config,
              activeTool: 'ballpoint',
              ballpoint: { ...config.ballpoint, widthMm },
            })
          }
        />
        <div className="space-y-1">
          <div className="flex justify-between text-jj-11">
            <span className="text-[var(--md-sys-color-on-surface-variant)]">不透明度</span>
            <span className="font-mono">{Math.round(config.ballpoint.opacity * 100)}%</span>
          </div>
          <input
            type="range"
            aria-label="不透明度"
            min={20}
            max={100}
            value={Math.round(config.ballpoint.opacity * 100)}
            onChange={(e) =>
              onChange({
                ...config,
                activeTool: 'ballpoint',
                ballpoint: { ...config.ballpoint, opacity: Number(e.target.value) / 100 },
              })
            }
            className="w-full accent-[var(--md-sys-color-tertiary)]"
          />
        </div>
        <div className="space-y-1">
          <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">颜色</div>
          <div className="flex items-center gap-2">
            {INK_PALETTES.ballpoint.map((hex) => (
              <button
                key={hex}
                aria-label={`颜色 ${hex}`}
                aria-pressed={config.ballpoint.color === hex}
                type="button"
                onClick={() =>
                  onChange({
                    ...config,
                    activeTool: 'ballpoint',
                    ballpoint: { ...config.ballpoint, color: hex },
                  })
                }
                style={{ backgroundColor: hex }}
                className={`w-6 h-6 rounded-full border border-jj-paper/25 ${
                  config.ballpoint.color === hex ? 'ring-2 ring-[var(--md-sys-color-tertiary)] scale-110' : ''
                }`}
              />
            ))}
            <input
              type="color"
              value={config.ballpoint.color}
              onChange={(e) =>
                onChange({
                  ...config,
                  activeTool: 'ballpoint',
                  ballpoint: { ...config.ballpoint, color: e.target.value },
                })
              }
              className="w-6 h-6 rounded-full overflow-hidden border-0 bg-transparent cursor-pointer"
              title="自定义颜色"
            />
          </div>
        </div>
      </SafePopoverContent>
    </Popover.Portal>
  </Popover.Root>
  );
};
