import React, { useEffect, useRef } from 'react';
import { trackPointerDrag } from '@/utils/pointerDrag';
import { asTextBlock } from '@/utils/slideHome';
import { sourceRange } from './slideTextDom';
import type { SlideHome } from './useSlideHome';
import type { SlideBlock } from '@/types/models';
import {
  renderSlideBlockBody,
  slideBlockPaddingClass,
  type DragState,
  type SlideThemeSpec,
} from './slidePresets';
import { slideBlockFrameStyle } from './slideBlockStyle';

interface SlideStageBlockProps {
  blk: SlideBlock;
  theme: SlideThemeSpec;
  selected: boolean;
  pageNumber: number;
  multi: boolean;
  onToggle: () => void;
  onSelectText: SlideHome['selectText'];
  focused: boolean;
  masked: boolean;
  badge?: number;
  dragging: boolean;
  onSelect: (id: string) => void;
  onDragStateChange: (state: DragState | null) => void;
}

/**
 * One editable block on the 1920×1080 editor stage: selection, drag-to-move,
 * resize handles (E/S/SE), step badge and the rendered block body.
 */
export const SlideStageBlock: React.FC<SlideStageBlockProps> = ({
  blk,
  theme,
  selected, multi, pageNumber, onToggle, onSelectText,
  focused,
  masked, badge,
  dragging,
  onSelect,
  onDragStateChange,
}) => {
  const release = useRef<() => void>(undefined);
  useEffect(() => () => release.current?.(), []);
  const beginText = (e: React.PointerEvent<HTMLDivElement>, source: string) => {
    const root = e.currentTarget;
    const selection = window.getSelection();
    if (!selection) return;
    const touch = e.pointerType !== 'mouse';
    const anchor = touch && document.caretRangeFromPoint?.(e.clientX, e.clientY);
    if (anchor) {
      e.preventDefault();
      root.setPointerCapture(e.pointerId);
      selection.collapse(anchor.startContainer, anchor.startOffset);
    }
    const extend = (event: PointerEvent) => {
      if (!anchor) return;
      const end = document.caretRangeFromPoint(event.clientX, event.clientY);
      if (end && root.contains(end.startContainer)) selection.setBaseAndExtent(
        anchor.startContainer, anchor.startOffset, end.startContainer, end.startOffset);
    };
    release.current?.();
    release.current = trackPointerDrag(window, e.pointerId, extend, event => {
      if (!event || !root.isConnected) {
        if (anchor && root.contains(selection.anchorNode)) selection.removeAllRanges();
        return;
      }
      extend(event);
      const span = sourceRange(root, source, selection);
      if (span) onSelectText(root, blk.id, source, span);
    });
  };
  return (
    <div
      data-ctx-slide-block-id={blk.id}
      data-slide-selected={selected}
      data-slide-editable={(blk.content.kind === 'text' || blk.content.kind === 'callout') && !blk.style?.pageNumber}
      data-slide-locked={!!blk.locked}
      onPointerDown={(e) => {
        if (blk.locked || e.button !== 0 || !e.isPrimary || dragging) return;
        e.stopPropagation();
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
          e.preventDefault();
          onToggle();
          return;
        }
        const { content } = asTextBlock(blk);
        if (content.kind === 'text' && !blk.style?.pageNumber && (e.target as Element).closest('.slide-run')) {
          onSelect(blk.id);
          beginText(e, content.markdown);
          return;
        }
        if (!selected || !multi) onSelect(blk.id);
        onDragStateChange({
          mode: 'move',
          pointerId: e.pointerId,
          blockId: blk.id,
          startClientX: e.clientX,
          startClientY: e.clientY,
          origX: blk.x,
          origY: blk.y,
          origW: blk.width,
          origH: blk.height,
        });
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (!blk.locked && e.detail === 0) onSelect(blk.id);
      }}
      style={slideBlockFrameStyle(blk, theme)}
      className={`absolute touch-none rounded-3xl border transition-shadow ${slideBlockPaddingClass(blk)} ${blk.locked ? 'cursor-default' : dragging ? 'cursor-grabbing z-30' : 'cursor-grab'} ${
        selected
          ? 'ring-4 ring-jj-cobalt shadow-xl'
          : blk.locked ? '' : focused
            ? 'ring-4 ring-jj-sky/90'
            : 'hover:ring-2 hover:ring-jj-cobalt/40'
      } ${masked ? 'opacity-20 border-4 border-dashed border-jj-gold' : ''}`}
    >
      {badge !== undefined && (
        <span className="no-print pointer-events-none absolute top-1.5 right-1.5 px-3 py-1 rounded-full text-jj-18 font-semibold bg-jj-cobalt text-[var(--md-sys-color-on-dark)] shadow z-10">
          动画 {badge}
        </span>
      )}

      {renderSlideBlockBody(blk, theme, pageNumber)}

      {/* Direct Manipulation Resize Handles when selected */}
      {selected && (
        <>
          {/* Right Edge Resize */}
          <div
            onPointerDown={(e) => {
              if (e.button !== 0 || !e.isPrimary || dragging) return;
              e.stopPropagation();
              onDragStateChange({
                mode: 'resize-e',
                pointerId: e.pointerId,
                blockId: blk.id,
                startClientX: e.clientX,
                startClientY: e.clientY,
                origX: blk.x,
                origY: blk.y,
                origW: blk.width,
                origH: blk.height,
              });
            }}
            className="no-print absolute top-1/2 -right-3 -translate-y-1/2 w-5 h-16 rounded-full bg-jj-cobalt border-2 border-jj-paper shadow cursor-ew-resize z-30"
            title="拖拽调节宽度"
          />
          {/* Bottom Edge Resize */}
          <div
            onPointerDown={(e) => {
              if (e.button !== 0 || !e.isPrimary || dragging) return;
              e.stopPropagation();
              onDragStateChange({
                mode: 'resize-s',
                pointerId: e.pointerId,
                blockId: blk.id,
                startClientX: e.clientX,
                startClientY: e.clientY,
                origX: blk.x,
                origY: blk.y,
                origW: blk.width,
                origH: blk.height,
              });
            }}
            className="no-print absolute left-1/2 -bottom-3 -translate-x-1/2 w-16 h-5 rounded-full bg-jj-cobalt border-2 border-jj-paper shadow cursor-ns-resize z-30"
            title="拖拽调节高度"
          />
          {/* Bottom-Right Corner Resize */}
          <div
            onPointerDown={(e) => {
              if (e.button !== 0 || !e.isPrimary || dragging) return;
              e.stopPropagation();
              onDragStateChange({
                mode: 'resize-se',
                pointerId: e.pointerId,
                blockId: blk.id,
                startClientX: e.clientX,
                startClientY: e.clientY,
                origX: blk.x,
                origY: blk.y,
                origW: blk.width,
                origH: blk.height,
              });
            }}
            className="no-print absolute -right-3.5 -bottom-3.5 w-8 h-8 rounded-full bg-jj-cobalt border-[3px] border-jj-paper shadow-lg cursor-nwse-resize z-30"
            title="拖拽自由缩放"
          />
        </>
      )}
    </div>
  );
};
