import React from 'react';
import { NodeResizer, type NodeProps } from '@xyflow/react';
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
import { MathBoardFence } from '@/components/MathBoardFence';
import { SHADOW_CLASSES } from '@/theme/palette';
import { CanvasCardHandles } from './CanvasCardHandles';
import type { StudyFlowNode } from './types';

export const StudyCardNode: React.FC<NodeProps<StudyFlowNode>> = ({ data }) => {
  const {
    card,
    isSelected,
    isFocused,
    isSearchMatch,
    stepMode,
    stepBadge,
    paperTheme,
    isFresh,
    onSelect,
    onEdit,
    onToggleDigestion,
    onOpenSubView,
    onResizeCard,
    mathFiles,
  } = data;
  const isLightPaper = paperTheme === 'light';
  const [draftSize, setDraftSize] = React.useState<{ width: number; height: number } | null>(null);
  React.useEffect(() => {
    setDraftSize(null);
  }, [card.id, card.width, card.height, card.manualHeight]);
  const displayWidth = draftSize?.width ?? card.width;
  const displayHeight = draftSize?.height ?? (card.manualHeight ? card.height : undefined);
  const sizeStyle: React.CSSProperties = {
    width: displayWidth,
    ...(displayHeight ? { height: displayHeight } : {}),
  };

  const cardSurface = isLightPaper
    ? `bg-[var(--md-sys-color-surface-container-lowest)] text-jj-ink border-jj-ink/10 ${SHADOW_CLASSES.cardLight}`
    : `bg-jj-slate text-jj-mist border-jj-paper/10 ${SHADOW_CLASSES.cardDark}`;

  const stripColor =
    card.digestion === 'internalized'
      ? 'bg-[var(--md-sys-color-mastery)]'
      : 'bg-[var(--md-sys-color-tertiary)]';

  const focusRing = isSearchMatch
    ? `ring-2 ring-[var(--md-sys-color-tertiary)] ${SHADOW_CLASSES.searchAmber}`
    : isSelected
      ? `ring-2 ring-[var(--md-sys-color-tertiary)] ${SHADOW_CLASSES.selectedAmber}`
      : isFocused
        ? `ring-2 ring-[var(--md-sys-color-primary)] ${SHADOW_CLASSES.focusBlue}`
        : '';

  const dimmed =
    stepMode && !isFocused && !isSearchMatch ? 'opacity-60 hover:opacity-95 transition-opacity' : '';

  const resizeControls = (
    <NodeResizer
      nodeId={card.id}
      isVisible={isSelected}
      minWidth={260}
      minHeight={140}
      maxWidth={1400}
      maxHeight={1400}
      color="var(--md-sys-color-primary)"
      lineClassName="!border-[var(--md-sys-color-primary)]"
      handleClassName="!h-2.5 !w-2.5 !rounded-full !border-2 !border-[var(--md-sys-color-surface)] !bg-[var(--md-sys-color-primary)]"
      onResize={(_event, params) =>
        setDraftSize({ width: Math.round(params.width), height: Math.round(params.height) })
      }
      onResizeEnd={(_event, params) => {
        const width = Math.round(params.width);
        const height = Math.round(params.height);
        setDraftSize({ width, height });
        onResizeCard(card.id, width, height);
      }}
    />
  );

  const referencedMathFile =
    card.kind === 'note' && card.refDocId && /\.mathboard$/i.test(card.refDocId.trim())
      ? card.refDocId.trim()
      : null;
  if (referencedMathFile) {
    const spec = mathFiles?.[referencedMathFile];
    return (
      <div
        data-ctx-card-id={card.id}
        data-math-card-ref={referencedMathFile}
        onClick={() => onSelect(card.id)}
        onContextMenu={() => onSelect(card.id)}
        style={{ ...sizeStyle, height: displayHeight ?? card.height }}
        className={`group relative rounded-2xl overflow-visible touch-none select-none transition-shadow duration-150 ${focusRing} ${dimmed}`}
      >
        {resizeControls}
        <div className="relative h-full w-full overflow-hidden rounded-2xl">
          <CanvasCardHandles />
          {spec ? (
            <MathBoardFence
              spec={spec}
              fill
              className="!h-full"
            />
          ) : (
            <div
              data-testid="canvas-math-file-missing"
              className={`flex h-full w-full flex-col items-center justify-center gap-1 rounded-2xl border px-4 text-center ${cardSurface}`}
            >
              <span className="text-jj-12-5 font-semibold">未找到数学画板文件</span>
              <span className="break-all text-jj-11 opacity-70">{referencedMathFile}</span>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Lightweight floating Text Box card
  if (card.kind === 'text') {
    const textBg = isLightPaper
      ? 'bg-[var(--md-sys-color-surface-container-lowest)]/75 text-jj-ink border-jj-ink/10'
      : 'bg-jj-slate/70 text-jj-mist border-jj-paper/10';
    return (
      <div
        data-ctx-card-id={card.id}
        onClick={() => onSelect(card.id)}
        onContextMenu={() => onSelect(card.id)}
        onDoubleClick={() => onEdit(card.id)}
        style={sizeStyle}
        className={`group relative rounded-2xl border overflow-visible px-4 py-3 touch-none select-none transition-shadow duration-150 ${isFresh ? 'jj-new-card' : ''} ${textBg} ${focusRing} ${dimmed}`}
      >
        {resizeControls}
        <div className="relative h-full overflow-hidden rounded-2xl">
        <CanvasCardHandles hoverReveal />

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onEdit(card.id);
          }}
          className="opacity-0 group-hover:opacity-100 absolute top-2 right-2 p-1 rounded-full bg-[var(--md-sys-color-scrim)]/20 hover:bg-[var(--md-sys-color-scrim)]/35 transition-opacity"
          title="编辑文本"
        >
          <Edit3 className="w-3 h-3" />
        </button>

        <div className="nodrag cursor-text">
        {card.title && card.title !== '文本' && (
          <div className="text-jj-13 font-semibold mb-1 pr-6 opacity-90">
            <InlineMath text={card.title} />
          </div>
        )}
        <MathMarkdown content={card.markdown} className="text-jj-13-5 leading-relaxed" />
        </div>
        </div>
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
        style={sizeStyle}
        className={`group relative rounded-2xl border overflow-visible touch-none select-none transition-shadow duration-150 ${isFresh ? 'jj-new-card' : ''} ${cardSurface} ${focusRing} ${dimmed}`}
      >
        {resizeControls}
        <div className="relative h-full overflow-hidden rounded-2xl">
        <CanvasCardHandles />

        {imgSrc ? (
          <img
            src={imgSrc}
            alt={card.title}
            className="w-full max-h-[340px] object-contain bg-[var(--md-sys-color-scrim)]/15 block select-none pointer-events-none"
          />
        ) : (
          <div className="h-36 flex items-center justify-center text-xs opacity-60">
            双击编辑图片内容
          </div>
        )}
        <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 border-t border-jj-paper/10">
          <div className="min-w-0">
            <div className="text-jj-12-5 font-medium truncate flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
              <span className="truncate">
                <InlineMath text={card.title} />
              </span>
            </div>
            {captionText && (
              <div className="text-jj-11-5 opacity-75 mt-0.5 line-clamp-2">
                <InlineMath text={captionText} />
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onEdit(card.id);
            }}
            className="p-1.5 rounded-full opacity-75 hover:opacity-100 hover:bg-[var(--md-sys-color-surface-container-lowest)]/10 shrink-0"
            title="编辑图片标题与说明"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>
        </div>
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
      style={sizeStyle}
      className={`relative rounded-2xl border overflow-visible touch-none select-none transition-shadow duration-150 ${isFresh ? 'jj-new-card' : ''} ${cardSurface} ${focusRing} ${dimmed}`}
    >
      {resizeControls}
      <div className="relative h-full overflow-hidden rounded-2xl">
      <div className={`absolute left-0 top-3 bottom-3 w-[3.5px] rounded-r-full ${stripColor}`} />

      <CanvasCardHandles />

      <div className="pl-4 pr-3.5 py-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-jj-11 opacity-80">
            {card.kind === 'note' && <FileText className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />}
            {card.kind === 'clip' && <Link2 className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />}
            {card.kind === 'live' && <HelpCircle className="w-3.5 h-3.5 text-[var(--md-sys-color-mastery)]" />}
            {card.kind === 'mindmap' && <GitFork className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />}
            {card.kind === 'slide-stage' && <Presentation className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)]" />}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleDigestion(card.id);
              }}
              className={`px-2 py-0.5 rounded-full text-jj-10-5 font-medium flex items-center gap-1 transition-colors ${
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
            {stepBadge ? (
              <span className="px-1.5 py-0.2 rounded-full text-jj-10 font-mono bg-[var(--md-sys-color-surface-container-lowest)]/8 text-[var(--md-sys-color-on-surface-variant)]">
                S{stepBadge}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5">
            {card.sourceAnchor && (
              <span className="px-2 py-0.5 rounded-full text-jj-10-5 bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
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
                className="p-1.5 rounded-full opacity-75 hover:opacity-100 hover:bg-[var(--md-sys-color-surface-container-lowest)]/10 transition-opacity"
                title="编辑笔记卡"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <h3 className="nodrag cursor-text text-jj-15 font-semibold tracking-tight leading-snug">
          <InlineMath text={card.title} />
        </h3>

        <div className="nodrag cursor-text">
          <MathMarkdown content={card.markdown} className="text-jj-12-5 opacity-90" />
        </div>

        {(card.kind === 'mindmap' || card.kind === 'slide-stage') && (
          <div className="pt-1 flex justify-end">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenSubView(card.kind);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-jj-11 font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>{card.kind === 'mindmap' ? '打开导图视图' : '编辑 / 导出 Slide'}</span>
            </button>
          </div>
        )}
      </div>
      </div>
    </div>
  );
};
