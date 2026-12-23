import { SafePopoverContent } from '@/components/ui/SafeMenuContent';
import * as Popover from '@radix-ui/react-popover';
import { Workflow } from 'lucide-react';
import { FLOWCHART_NODE_PRESETS, type FlowchartNodeKind } from '@/utils/flowchartCatalog';
import { FlowchartNodeIcon } from './FlowchartNodeIcon';

interface FlowchartInsertPopoverProps {
  onInsert: (kind: FlowchartNodeKind) => void;
  /** Optional context hint shown at the bottom of the node picker. */
  hint?: string;
}

export function FlowchartInsertPopover({ onInsert, hint }: FlowchartInsertPopoverProps) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          title="插入流程图 / 流程图节点"
          aria-label="插入流程图 / 流程图节点"
          className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors"
        >
          <Workflow className="w-3.5 h-3.5" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <SafePopoverContent data-slot="popover-content"
          side="bottom"
          align="start"
          sideOffset={8}
          aria-label="插入流程图"
          className="z-50 w-80 max-w-[calc(100vw-1rem)] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto p-3 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl space-y-2 text-xs"
        >
          <div className="px-1 pt-0.5">
            <div className="font-semibold text-[var(--md-sys-color-on-surface)]">插入流程图</div>
            <div className="mt-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              选用标准符号，生成可在源码中修改的 Mermaid 代码块
            </div>
          </div>
          <div className="space-y-0.5">
            {FLOWCHART_NODE_PRESETS.map((preset) => (
              <Popover.Close key={preset.kind} asChild>
                <button
                  type="button"
                  onClick={() => onInsert(preset.kind)}
                  title={preset.hint}
                  className="flex w-full items-start gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] focus-visible:outline-none focus-visible:bg-[var(--md-sys-color-surface-container-high)]"
                >
                  <span className="mt-0.5 flex h-7 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-primary)]">
                    <FlowchartNodeIcon kind={preset.kind} className="h-[18px] w-6" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-jj-12 font-medium text-[var(--md-sys-color-on-surface)]">
                      {preset.label}
                    </span>
                    <span className="block text-jj-10-5 leading-snug text-[var(--md-sys-color-on-surface-variant)]">
                      {preset.hint}
                    </span>
                  </span>
                </button>
              </Popover.Close>
            ))}
          </div>
          <div className="border-t border-[var(--md-sys-color-outline-variant)] px-1 pt-2 text-jj-10-5 leading-snug text-[var(--md-sys-color-on-surface-variant)]">
            {hint ?? '插入后在源码中编辑 Mermaid（节点文字可替换）'}
          </div>
        </SafePopoverContent>
      </Popover.Portal>
    </Popover.Root>
  );
}
