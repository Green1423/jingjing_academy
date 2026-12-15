import * as Popover from '@radix-ui/react-popover';
import {
  ChartArea,
  ChartColumn,
  ChartColumnBig,
  ChartLine,
  ChartPie,
  ChartScatter,
} from 'lucide-react';
import { CHART_TEMPLATES, type ChartTemplateId } from '@/utils/chartTemplates';

const CHART_ICONS: Record<ChartTemplateId, typeof ChartColumn> = {
  'bar-score': ChartColumn,
  'line-trend': ChartLine,
  'area-stacked': ChartArea,
  'pie-share': ChartPie,
  'scatter-correlation': ChartScatter,
};

interface ChartTemplatePopoverProps {
  onInsert: (id: ChartTemplateId) => void;
}

export function ChartTemplatePopover({ onInsert }: ChartTemplatePopoverProps) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          title="插入图表 / 图表模板"
          aria-label="插入图表 / 图表模板"
          className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors"
        >
          <ChartColumnBig className="w-3.5 h-3.5" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={8}
          collisionPadding={8}
          aria-label="插入图表"
          className="z-50 w-80 max-w-[calc(100vw-1rem)] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto p-3 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl space-y-2 text-xs"
        >
          <div className="px-1 pt-0.5">
            <div className="font-semibold text-[var(--md-sys-color-on-surface)]">插入图表</div>
            <div className="mt-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              选择模板，生成可编辑的 chart JSON 代码块
            </div>
          </div>
          <div className="space-y-0.5">
            {CHART_TEMPLATES.map((template) => {
              const Icon = CHART_ICONS[template.id];
              return (
                <Popover.Close key={template.id} asChild>
                  <button
                    type="button"
                    onClick={() => onInsert(template.id)}
                    title={template.hint}
                    className="flex w-full items-start gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] focus-visible:outline-none focus-visible:bg-[var(--md-sys-color-surface-container-high)]"
                  >
                    <span className="mt-0.5 flex h-7 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-primary)]">
                      <Icon className="w-4 h-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-jj-12 font-medium text-[var(--md-sys-color-on-surface)]">
                        {template.label}
                      </span>
                      <span className="block text-jj-10-5 leading-snug text-[var(--md-sys-color-on-surface-variant)]">
                        {template.hint}
                      </span>
                    </span>
                  </button>
                </Popover.Close>
              );
            })}
          </div>
          <div className="border-t border-[var(--md-sys-color-outline-variant)] px-1 pt-2 text-jj-10-5 leading-snug text-[var(--md-sys-color-on-surface-variant)]">
            插入后直接修改 chart JSON 数据
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
