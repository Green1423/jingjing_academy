import React from 'react';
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
  focused: boolean;
  masked: boolean;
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
  selected,
  focused,
  masked,
  dragging,
  onSelect,
  onDragStateChange,
}) => {
  return (
    <div
      data-ctx-slide-block-id={blk.id}
      onContextMenu={() => {
        onSelect(blk.id);
      }}
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary || dragging) return;
        e.stopPropagation();
        onSelect(blk.id);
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
        onSelect(blk.id);
      }}
      style={slideBlockFrameStyle(blk, theme)}
      className={`absolute touch-none rounded-3xl border transition-shadow ${slideBlockPaddingClass(blk)} ${dragging ? 'cursor-grabbing z-30' : 'cursor-grab'} ${
        selected
          ? 'ring-4 ring-jj-cobalt shadow-xl z-20'
          : focused
            ? 'ring-4 ring-jj-sky/90 z-10'
            : 'hover:ring-2 hover:ring-jj-cobalt/40'
      } ${masked ? 'opacity-20 border-4 border-dashed border-jj-gold' : ''}`}
    >
      {blk.revealOrder > 0 && (
        <span className="no-print absolute -top-4 right-5 px-4 py-1 rounded-full text-jj-18 font-semibold bg-jj-cobalt text-[var(--md-sys-color-on-dark)] shadow z-10">
          Step {blk.revealOrder}
        </span>
      )}

      {renderSlideBlockBody(blk, theme)}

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
