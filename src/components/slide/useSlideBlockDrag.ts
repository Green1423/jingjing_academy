import { useLayoutEffect, useState } from 'react';
import { prepareSlideMove, type SnapLines } from '@/utils/slideAlignment';
import type { SlideFrame } from '@/types/models';
import { trackPointerDrag } from '@/utils/pointerDrag';
import { clamp, snap10, type DragState } from './slidePresets';
import type { UpdateActiveFrameBlocks } from './slideEditorTypes';

export function useSlideBlockDrag(
  scale: number,
  activeFrame: SlideFrame | undefined,
  updateActiveFrameBlocks: UpdateActiveFrameBlocks,
  selectedIds: Set<string>,
  autoAlign: boolean,
) {
  const [gesture, setGesture] = useState<{ frame: SlideFrame; drag: DragState } | null>(null);
  const [preview, setPreview] = useState<{ frame: SlideFrame; lines?: SnapLines }>();
  const setDragState = (drag: DragState | null) => {
    if (!drag) setGesture(null);
    else if (activeFrame) setGesture(current => current ?? { frame: activeFrame, drag });
  };

  useLayoutEffect(() => {
    if (!gesture) return;
    const { frame, drag } = gesture;
    const block = frame.blocks.find(item => item.id === drag.blockId);
    if (frame !== activeFrame || !block || block.hidden || block.locked) {
      setGesture(null);
      setPreview(undefined);
      return;
    }
    const moving = selectedIds.has(block.id) ? selectedIds : new Set([block.id]);
    const align = drag.mode === 'move' ? prepareSlideMove(frame.blocks, moving, scale, autoAlign) : null;
    const project = (event: PointerEvent) => {
      const dx = (event.clientX - drag.startClientX) / Math.max(scale, 0.05);
      const dy = (event.clientY - drag.startClientY) / Math.max(scale, 0.05);
      if (dx === 0 && dy === 0) return;
      if (align) {
        const move = align(dx, dy, snap10(drag.origX + dx) - block.x, snap10(drag.origY + dy) - block.y);
        if (!move.dx && !move.dy) return;
        const blocks = frame.blocks.map(b => moving.has(b.id)
          ? { ...b, x: b.x + move.dx, y: b.y + move.dy } : b);
        return { frame: { ...frame, blocks }, lines: move.lines };
      }
      const width = drag.mode === 'resize-s' ? block.width : clamp(snap10(drag.origW + dx), 180, 1920 - block.x);
      const height = drag.mode === 'resize-e' ? block.height : clamp(snap10(drag.origH + dy), 80, 1080 - block.y);
      if (width === block.width && height === block.height) return;
      return { frame: { ...frame, blocks: frame.blocks.map(b => b === block ? { ...b, width, height } : b) } };
    };
    const release = trackPointerDrag(window, drag.pointerId, event => setPreview(project(event)), event => {
      setGesture(null);
      setPreview(undefined);
      const next = event && project(event);
      if (next) updateActiveFrameBlocks(() => next.frame.blocks);
    });
    return () => { release(); setPreview(undefined); };
  }, [gesture, activeFrame, scale, updateActiveFrameBlocks, selectedIds, autoAlign]);

  return { dragState: gesture?.drag ?? null, setDragState, preview: preview?.frame, snapLines: preview?.lines };
}
