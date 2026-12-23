import { usePanelPresence } from '@/utils/motion';
import React from 'react';
import { type Node, type NodeProps } from '@xyflow/react';
import { ArrowUpRight, Trash2, Volume2, X } from 'lucide-react';
import type { PinTag } from '@/types/models';
import { InlineMath, MathMarkdown } from '@/components/MathMarkdown';

export interface PinTagNodeData extends Record<string, unknown> {
  pin: PinTag;
  expanded: boolean;
  onToggleExpand: (id: string) => void;
  onSpeak: (text: string) => void;
  onConvert?: (id: string) => void;
  onDelete: (id: string) => void;
}

export const PinTagBadgeView: React.FC<{
  pin: PinTag;
  expanded: boolean;
  onToggleExpand: (id: string) => void;
  onSpeak: (text: string) => void;
  onConvert?: (id: string) => void;
  onDelete: (id: string) => void;
}> = ({ pin, expanded, onToggleExpand, onSpeak, onConvert, onDelete }) => {
  const panel = usePanelPresence(expanded);
  return (
    <div className="relative select-none">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggleExpand(pin.id);
        }}
        aria-expanded={expanded}
        data-testid={`pin-tag-${pin.id}`}
        className={`group flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full border text-jj-11-5 font-medium shadow-lg transition cursor-pointer ${
          expanded
            ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] border-transparent scale-[1.03]'
            : 'bg-[var(--md-sys-color-surface-container-high)]/95 text-[var(--md-sys-color-on-surface)] border-[var(--md-sys-color-primary)]/45 hover:border-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-primary-container)]'
        }`}
        title="点击展开/收起 AI 区域批注（可拖拽微调位置）"
      >
        <img
          src="/sprites/curious.webp"
          alt="pin"
          className="w-5 h-5 rounded-full object-contain bg-[var(--md-sys-color-surface)]/80 p-0.5 shrink-0"
          draggable={false}
        />
        <span className="max-w-[155px] truncate">
          <InlineMath text={pin.title} />
        </span>
        <span
          className={`px-1.5 py-0.5 rounded-full text-jj-9-5 font-semibold shrink-0 ${
            expanded
              ? 'bg-[var(--md-sys-color-scrim)]/20 text-current'
              : 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
          }`}
        >
          {pin.askMode === 'image' ? '图' : '文'}
        </span>
      </button>

      {panel.mounted && (
        <div {...panel.props} data-panel="top"
          onClick={(e) => e.stopPropagation()}
          className="nodrag nopan nowheel absolute left-0 top-9 w-[min(315px,82vw)] rounded-2xl bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface)] border border-[var(--md-sys-color-primary)]/40 shadow-2xl overflow-hidden z-50"
        >
          <div className="px-3 py-2 border-b border-[var(--md-sys-color-outline-variant)] flex items-center justify-between gap-2 bg-[var(--md-sys-color-surface-container)]">
            <div className="flex items-center gap-1.5 min-w-0">
              <img
                src="/sprites/explaining.webp"
                alt="whale"
                className="w-5 h-5 object-contain shrink-0"
                draggable={false}
              />
              <span className="text-xs font-semibold truncate">
                <InlineMath text={pin.title} />
              </span>
            </div>
            <button
              type="button"
              onClick={() => onToggleExpand(pin.id)}
              className="p-1 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
              title="收起标签"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-3 space-y-2.5">
            <div className="px-2.5 py-1.5 rounded-xl bg-[var(--md-sys-color-surface-container)] text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)]">
              <span className="font-medium text-[var(--md-sys-color-primary)]">问：</span>
              <InlineMath text={pin.question} />
            </div>

            {pin.thumbnailDataUrl && (
              <img
                src={pin.thumbnailDataUrl}
                alt="框选区域截图"
                className="w-full max-h-[110px] object-contain rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-scrim)]/20"
              />
            )}

            <div className="max-h-[210px] overflow-y-auto pr-1 text-jj-12 leading-relaxed">
              <MathMarkdown content={pin.answer} className="text-jj-12" />
            </div>

            <div className="pt-2 border-t border-[var(--md-sys-color-outline-variant)] flex items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={() => onSpeak(pin.answer)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-jj-11 bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-primary)] transition-colors"
                title="语音朗读解答"
              >
                <Volume2 className="w-3 h-3" />
                <span>朗读</span>
              </button>

              <div className="flex items-center gap-1">
                {onConvert && (
                  <button
                    type="button"
                    onClick={() => onConvert(pin.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-jj-11 font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90"
                    title="升级为正式画布笔记卡"
                  >
                    <ArrowUpRight className="w-3 h-3" />
                    <span>转为笔记卡</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onDelete(pin.id)}
                  className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-error-container)] hover:text-[var(--md-sys-color-error)] transition-colors"
                  title="删除小标签"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const PinTagNode: React.FC<NodeProps<Node<PinTagNodeData>>> = ({ data }) => (
  <PinTagBadgeView
    pin={data.pin}
    expanded={data.expanded}
    onToggleExpand={data.onToggleExpand}
    onSpeak={data.onSpeak}
    onConvert={data.onConvert}
    onDelete={data.onDelete}
  />
);
