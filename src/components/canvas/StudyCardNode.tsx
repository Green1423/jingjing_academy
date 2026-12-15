import React from 'react';
import { type NodeProps } from '@xyflow/react';
import {
  CheckCircle2,
  Edit3,
  FileText,
  GitFork,
  HelpCircle,
  Image as ImageIcon,
  Link2,
  Play,
  Presentation,
  Sparkles,
} from 'lucide-react';
import { InlineMath, MathMarkdown } from '@/components/MathMarkdown';
import { CanvasCardHandles } from './CanvasCardHandles';
import type { StudyFlowNode } from './types';

export const StudyCardNode: React.FC<NodeProps<StudyFlowNode>> = ({ data }) => {
  const {
    card,
    isSelected,
    isFocused,
    isSearchMatch,
    stepMode,
    paperTheme,
    onSelect,
    onEdit,
    onToggleDigestion,
    onOpenSubView,
  } = data;
  const isLightPaper = paperTheme === 'light';

  const cardSurface = isLightPaper
    ? 'bg-white text-[#1c1b1f] border-black/10 shadow-[0_6px_20px_rgba(0,0,0,0.06)]'
    : 'bg-[#1f2124] text-[#e7e5e7] border-white/10 shadow-[0_10px_28px_rgba(0,0,0,0.42)]';

  const stripColor =
    card.digestion === 'internalized'
      ? 'bg-[var(--md-sys-color-mastery)]'
      : 'bg-[var(--md-sys-color-tertiary)]';

  const focusRing = isSearchMatch
    ? 'ring-2 ring-amber-400 shadow-[0_0_28px_rgba(245,158,11,0.35)]'
    : isSelected
      ? 'ring-2 ring-[var(--md-sys-color-tertiary)] shadow-[0_0_26px_rgba(245,180,90,0.28)]'
      : isFocused
        ? 'ring-2 ring-[var(--md-sys-color-primary)] shadow-[0_0_32px_rgba(138,180,248,0.28)]'
        : '';

  const dimmed =
    stepMode && !isFocused && !isSearchMatch ? 'opacity-60 hover:opacity-95 transition-opacity' : '';

  // Lightweight floating Text Box card
  if (card.kind === 'text') {
    const textBg = isLightPaper
      ? 'bg-white/75 text-[#1c1b1f] border-black/10'
      : 'bg-[#1f2124]/70 text-[#e7e5e7] border-white/10';
    return (
      <div
        data-ctx-card-id={card.id}
        onClick={() => onSelect(card.id)}
        onContextMenu={() => onSelect(card.id)}
        onDoubleClick={() => onEdit(card.id)}
        style={{ width: card.width }}
        className={`group relative rounded-2xl border backdrop-blur-sm px-4 py-3 touch-none select-none transition-shadow duration-150 ${textBg} ${focusRing} ${dimmed}`}
      >
        <CanvasCardHandles hoverReveal />

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onEdit(card.id);
          }}
          className="opacity-0 group-hover:opacity-100 absolute top-2 right-2 p-1 rounded-full bg-black/20 hover:bg-black/35 transition-opacity"
          title="编辑文本"
        >
          <Edit3 className="w-3 h-3" />
        </button>

        {card.title && card.title !== '文本' && (
          <div className="text-[13px] font-semibold mb-1 pr-6 opacity-90">
            <InlineMath text={card.title} />
          </div>
        )}
        <MathMarkdown content={card.markdown} className="text-[13.5px] leading-relaxed" />
      </div>
    );
  }

  // Crisp Image Card (supports uploaded images & photo-to-notes originals)
  if (card.kind === 'image') {
    const imgMatch = card.markdown.match(/!\[([^\]]*)\]\(([^)]+)\)/);
    const imgSrc = imgMatch?.[2] ?? '';
    const captionText = card.markdown.replace(/!\[[^\]]*\]\([^)]+\)/g, '').trim();
    return (
      <div
        data-ctx-card-id={card.id}
        onClick={() => onSelect(card.id)}
        onContextMenu={() => onSelect(card.id)}
        onDoubleClick={() => onEdit(card.id)}
        style={{ width: card.width }}
        className={`group relative rounded-2xl border overflow-hidden touch-none select-none transition-shadow duration-150 ${cardSurface} ${focusRing} ${dimmed}`}
      >
        <CanvasCardHandles />

        {imgSrc ? (
          <img
            src={imgSrc}
            alt={card.title}
            className="w-full max-h-[340px] object-contain bg-black/15 block select-none pointer-events-none"
          />
        ) : (
          <div className="h-36 flex items-center justify-center text-xs opacity-60">
            双击编辑图片内容
          </div>
        )}
        <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 border-t border-white/10">
          <div className="min-w-0">
            <div className="text-[12.5px] font-medium truncate flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
              <span className="truncate">{card.title}</span>
            </div>
            {captionText && (
              <div className="text-[11.5px] opacity-75 mt-0.5 line-clamp-2">{captionText}</div>
            )}
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onEdit(card.id);
            }}
            className="p-1.5 rounded-full opacity-75 hover:opacity-100 hover:bg-white/10 shrink-0"
            title="编辑图片标题与说明"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-ctx-card-id={card.id}
      onClick={() => onSelect(card.id)}
      onContextMenu={() => onSelect(card.id)}
      onDoubleClick={() => {
        if (card.kind === 'mindmap' || card.kind === 'slide-stage') {
          onOpenSubView(card.kind);
        } else {
          onEdit(card.id);
        }
      }}
      style={{ width: card.width }}
      className={`relative rounded-2xl border overflow-hidden touch-none select-none transition-shadow duration-150 ${cardSurface} ${focusRing} ${dimmed}`}
    >
      <div className={`absolute left-0 top-3 bottom-3 w-[3.5px] rounded-r-full ${stripColor}`} />

      <CanvasCardHandles />

      <div className="pl-4 pr-3.5 py-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] opacity-80">
            {card.kind === 'note' && <FileText className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />}
            {card.kind === 'clip' && <Link2 className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />}
            {card.kind === 'live' && <HelpCircle className="w-3.5 h-3.5 text-emerald-400" />}
            {card.kind === 'mindmap' && <GitFork className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />}
            {card.kind === 'slide-stage' && <Presentation className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)]" />}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleDigestion(card.id);
              }}
              className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium flex items-center gap-1 transition-colors ${
                card.digestion === 'internalized'
                  ? 'bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)]'
                  : 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)]'
              }`}
              title="点击切换消化度（AI 初稿 ↔ 已内化）"
            >
              {card.digestion === 'internalized' ? (
                <CheckCircle2 className="w-3 h-3" />
              ) : (
                <Sparkles className="w-3 h-3" />
              )}
              <span>{card.digestion === 'internalized' ? '已内化' : 'AI 初稿'}</span>
            </button>
            {card.stepBadge ? (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-white/8 text-[var(--md-sys-color-on-surface-variant)]">
                S{card.stepBadge}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5">
            {card.sourceAnchor && (
              <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                {card.sourceAnchor}
              </span>
            )}
            {card.kind !== 'mindmap' && card.kind !== 'slide-stage' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEdit(card.id);
                }}
                className="p-1.5 rounded-full opacity-75 hover:opacity-100 hover:bg-white/10 transition-opacity"
                title="编辑笔记卡"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <h3 className="text-[15px] font-semibold tracking-tight leading-snug">
          <InlineMath text={card.title} />
        </h3>

        <MathMarkdown content={card.markdown} className="text-[12.5px] opacity-90" />

        {(card.kind === 'mindmap' || card.kind === 'slide-stage') && (
          <div className="pt-1 flex justify-end">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenSubView(card.kind);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>{card.kind === 'mindmap' ? '打开导图视图' : '编辑 / 导出 Slide'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
