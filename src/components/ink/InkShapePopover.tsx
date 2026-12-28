import { SafePopoverContent } from '@/components/ui/SafeMenuContent';
import { useEffect, useState, type FC } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Shapes } from 'lucide-react';
import { INK_PALETTES } from '@/theme/palette';
import { onInkDrawStart } from './inkDrawEvents';
import { SHAPE_LIST } from './inkShapeCatalog';
import { SHAPE_WIDTHS, type InkToolConfig } from './inkTypes';
import { InkSteppedSlider } from './InkSteppedSlider';

interface InkShapePopoverProps {
  config: InkToolConfig;
  onChange: (next: InkToolConfig) => void;
}

export const InkShapePopover: FC<InkShapePopoverProps> = ({ config, onChange }) => {
  const [open, setOpen] = useState(false);
  const active = config.activeTool === 'shape';
  useEffect(() => (open ? onInkDrawStart(() => setOpen(false)) : undefined), [open]);
  return (
  <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Trigger asChild>
      <button
        type="button"
        onClick={(e) => {
          if (!active) {
            e.preventDefault();
            onChange({ ...config, activeTool: 'shape' });
            setOpen(false);
          }
        }}
        className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-full transition-colors ${
          active
            ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium'
            : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
        }`}
        aria-pressed={active}
        title="形状绘制（选中后直接绘制，再次点击切换 10 种图形/粗细/颜色）"
      >
        <Shapes className="w-3.5 h-3.5" />
      </button>
    </Popover.Trigger>
    <Popover.Portal>
      <SafePopoverContent data-slot="popover-content"
        side="bottom"
        align="start"
        sideOffset={8}
        className="z-50 max-w-[calc(100vw-1rem)] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto overscroll-contain w-64 p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl space-y-3 text-xs"
      >
        <div className="text-center font-semibold">形状</div>
        <div className="grid grid-cols-4 gap-1.5">
          {SHAPE_LIST.map((sh) => (
            <button
              key={sh.id}
              aria-pressed={config.shape.kind === sh.id}
              type="button"
              onClick={() =>
                onChange({
                  ...config,
                  activeTool: 'shape',
                  shape: { ...config.shape, kind: sh.id },
                })
              }
              className={`p-2 rounded-xl flex items-center justify-center transition-colors ${
                config.shape.kind === sh.id
                  ? 'bg-[var(--md-sys-color-tertiary)]/25 text-[var(--md-sys-color-tertiary)] ring-1 ring-[var(--md-sys-color-tertiary)]/60'
                  : 'bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)]'
              }`}
              title={sh.label}
            >
              {sh.icon}
            </button>
          ))}
        </div>
        <InkSteppedSlider
          values={SHAPE_WIDTHS}
          current={config.shape.widthMm}
          unit="mm"
          onPick={(widthMm) =>
            onChange({
              ...config,
              activeTool: 'shape',
              shape: { ...config.shape, widthMm },
            })
          }
        />
        <div className="flex items-center gap-2">
          {INK_PALETTES.shape.map((hex) => (
            <button
              key={hex}
              aria-label={`颜色 ${hex}`}
              aria-pressed={config.shape.color === hex}
              type="button"
              onClick={() =>
                onChange({
                  ...config,
                  activeTool: 'shape',
                  shape: { ...config.shape, color: hex },
                })
              }
              style={{ backgroundColor: hex }}
              className={`w-5 h-5 rounded-full border border-jj-paper/25 ${
                config.shape.color === hex ? 'ring-2 ring-[var(--md-sys-color-tertiary)] scale-110' : ''
              }`}
            />
          ))}
        </div>
      </SafePopoverContent>
    </Popover.Portal>
  </Popover.Root>
  );
};
