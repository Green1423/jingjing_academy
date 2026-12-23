import { useLayoutEffect, useState } from 'react';
import type { SlideBlock, SlideFrame } from '@/types/models';
import { trackPointerDrag } from '@/utils/pointerDrag';
import { clamp, snap10, type DragState } from './slidePresets';
import type { UpdateActiveFrameBlocks } from './slideEditorTypes';

function projectDrag(block: SlideBlock, drag: DragState, event: PointerEvent, scale: number) {
  const dx = (event.clientX - drag.startClientX) / Math.max(scale, 0.05);
  const dy = (event.clientY - drag.startClientY) / Math.max(scale, 0.05);
  if (dx === 0 && dy === 0) return block;
  const next = { ...block };
  if (drag.mode === 'move') {
    next.x = clamp(snap10(drag.origX + dx), 0, Math.max(0, 1920 - block.width));
    next.y = clamp(snap10(drag.origY + dy), 0, Math.max(0, 1080 - block.height));
  } else {
    if (drag.mode !== 'resize-s') next.width = clamp(snap10(drag.origW + dx), 180, 1920 - block.x);
    if (drag.mode !== 'resize-e') next.height = clamp(snap10(drag.origH + dy), 80, 1080 - block.y);
  }
  return next.x === block.x && next.y === block.y && next.width === block.width && next.height === block.height
    ? block : next;
}

export function useSlideBlockDrag(
  scale: number,
  activeFrame: SlideFrame | undefined,
  updateActiveFrameBlocks: UpdateActiveFrameBlocks,
) {
  const [gesture, setGesture] = useState<{ frame: SlideFrame; drag: DragState } | null>(null);
  const [preview, setPreview] = useState<SlideFrame>();
  const setDragState = (drag: DragState | null) => {
    if (!drag) setGesture(null);
    else if (activeFrame) setGesture(current => current ?? { frame: activeFrame, drag });
  };

  useLayoutEffect(() => {
    if (!gesture) return;
    const { frame, drag } = gesture;
    const block = frame.blocks.find(item => item.id === drag.blockId);
    if (frame !== activeFrame || !block) {
      setGesture(null);
      setPreview(undefined);
      return;
    }
    const replace = (next: SlideBlock) => frame.blocks.map(item => item === block ? next : item);
    return trackPointerDrag(window, drag.pointerId, event => {
      const next = projectDrag(block, drag, event, scale);
      setPreview(next === block ? undefined : { ...frame, blocks: replace(next) });
    }, event => {
      setGesture(null);
      setPreview(undefined);
      if (!event) return;
      const next = projectDrag(block, drag, event, scale);
      if (next !== block) updateActiveFrameBlocks(blocks =>
        blocks.map(item => item.id === block.id ? next : item));
    });
  }, [gesture, activeFrame, scale, updateActiveFrameBlocks]);

  return { dragState: gesture?.drag ?? null, setDragState, preview };
}
