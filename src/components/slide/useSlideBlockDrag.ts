import { useEffect, useState } from 'react';
import { clamp, snap10, type DragState } from './slidePresets';
import type { StateSetter, UpdateActiveFrameBlocks } from './slideEditorTypes';

/**
 * Pointer drag & resize handling for the blocks on the active slide frame.
 * The drag starts in the stage block's pointerdown handler; this hook owns the
 * window-level pointermove/pointerup listeners while a drag is active.
 */
export function useSlideBlockDrag(
  scale: number,
  updateActiveFrameBlocks: UpdateActiveFrameBlocks,
): { dragState: DragState | null; setDragState: StateSetter<DragState | null> } {
  const [dragState, setDragState] = useState<DragState | null>(null);

  useEffect(() => {
    if (!dragState) return;
    const onMove = (e: PointerEvent) => {
      const dx = (e.clientX - dragState.startClientX) / Math.max(scale, 0.05);
      const dy = (e.clientY - dragState.startClientY) / Math.max(scale, 0.05);

      updateActiveFrameBlocks((bs) =>
        bs.map((b) => {
          if (b.id !== dragState.blockId) return b;
          if (dragState.mode === 'move') {
            return {
              ...b,
              x: clamp(snap10(dragState.origX + dx), 0, Math.max(0, 1920 - b.width)),
              y: clamp(snap10(dragState.origY + dy), 0, Math.max(0, 1080 - b.height)),
            };
          }
          if (dragState.mode === 'resize-e') {
            return {
              ...b,
              width: clamp(snap10(dragState.origW + dx), 180, 1920 - b.x),
            };
          }
          if (dragState.mode === 'resize-s') {
            return {
              ...b,
              height: clamp(snap10(dragState.origH + dy), 80, 1080 - b.y),
            };
          }
          return {
            ...b,
            width: clamp(snap10(dragState.origW + dx), 180, 1920 - b.x),
            height: clamp(snap10(dragState.origH + dy), 80, 1080 - b.y),
          };
        }),
      );
    };
    const onUp = () => setDragState(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragState, scale, updateActiveFrameBlocks]);

  return { dragState, setDragState };
}
