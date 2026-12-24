import { useLayoutEffect, useRef } from 'react';
import type { MouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { trackPointerDrag } from '@/utils/pointerDrag';
import type { SlideFrame } from '@/types/models';

/** Drag the whole thumbnail with a mouse or pen. On touch keep the main surface scrollable. */
export function useSlideReorder(frames: SlideFrame[], onReorder: (from: number, to: number) => void) {
  const cancel = useRef<(() => void) | null>(null);
  const dragged = useRef(false);
  useLayoutEffect(() => () => cancel.current?.(), [frames]);

  function start(event: ReactPointerEvent<HTMLButtonElement>, from: number) {
    if (event.button !== 0 || !event.isPrimary || cancel.current) return;
    dragged.current = false;
    if (frames.length < 2 || (event.pointerType === 'touch' &&
        !(event.target as Element).closest('[data-slide-grip]'))) return;
    const { pointerId, clientX, clientY, currentTarget: button } = event;
    const root = button.closest<HTMLElement>('[data-slide-pager]')!;
    const source = button.parentElement!;
    let over: HTMLElement | null = null;
    let scrollFrame = 0;
    let active = false;
    const hit = (e: PointerEvent) => {
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-ctx-slide-frame-idx]');
      return el && el !== source && root.contains(el) ? el : null;
    };
    function preview(e: PointerEvent) {
      cancelAnimationFrame(scrollFrame);
      if (!active && Math.hypot(e.clientX - clientX, e.clientY - clientY) < 6) return;
      if (!active) {
        dragged.current = active = true;
        source.dataset.slideDragging = 'true';
        if (button.isConnected) button.setPointerCapture(pointerId);
      }
      const target = hit(e);
      if (target !== over) {
        over?.removeAttribute('data-slide-drop');
        over = target;
        if (over) over.dataset.slideDrop = 'true';
      }
      const box = root.getBoundingClientRect();
      if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) return;
      const axis = root.scrollWidth > root.clientWidth + 1 ? 'scrollLeft' : 'scrollTop';
      const pos = axis === 'scrollLeft' ? e.clientX - box.left : e.clientY - box.top;
      const size = axis === 'scrollLeft' ? box.width : box.height;
      const delta = pos < 24 ? -10 : pos > size - 24 ? 10 : 0;
      if (!delta) return;
      const before = root[axis];
      root[axis] += delta;
      if (root[axis] !== before) scrollFrame = requestAnimationFrame(() => preview(e));
    }
    function key(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      finish(null);
    }
    function lost(e: PointerEvent) {
      // Touch initially captures the grip (or its SVG). Its lost event bubbles
      // when ownership moves to the button and must not cancel that transfer.
      if (e.target === button && e.pointerId === pointerId) finish(null);
    }
    function finish(e: PointerEvent | null) {
      release();
      cancel.current = null;
      window.removeEventListener('keydown', key, true);
      button.removeEventListener('lostpointercapture', lost);
      cancelAnimationFrame(scrollFrame);
      over?.removeAttribute('data-slide-drop');
      source.removeAttribute('data-slide-dragging');
      if (button.hasPointerCapture(pointerId)) button.releasePointerCapture(pointerId);
      if (!e || (!active && Math.hypot(e.clientX - clientX, e.clientY - clientY) < 6)) return;
      // Use the release coordinates, even if the final move's rAF hasn't run.
      dragged.current = true;
      const target = hit(e);
      if (target) onReorder(from, Number(target.dataset.ctxSlideFrameIdx));
    }
    const release = trackPointerDrag(window, pointerId, preview, finish);
    cancel.current = () => finish(null);
    button.addEventListener('lostpointercapture', lost);
    window.addEventListener('keydown', key, true);
  }

  function suppressDropClick(event: MouseEvent) {
    if (event.detail && dragged.current) {
      event.preventDefault();
      event.stopPropagation();
      dragged.current = false;
    }
  }
  return { start, suppressDropClick };
}
