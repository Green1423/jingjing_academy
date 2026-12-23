import { prefersReducedMotion } from '@/utils/motion';
import { useCallback, useLayoutEffect, useRef } from 'react';
import type { ConciergeSession } from '@/types/models';
import { useChatScroll } from '@/hooks/useChatScroll';

/**
 * Scroll ownership for the Hub: auto-follow while a Concierge thread streams,
 * the "back to bottom" affordance, and the divider between dashboard/thread.
 */
export function useHubScroll(
  activeConcierge: ConciergeSession | null,
  conciergeRunning: boolean,
) {
  const dividerRef = useRef<HTMLDivElement>(null);
  const { scrollRef: hubScrollRef, handleScroll: handleHubScroll, resumeAutoFollow: scrollHubToBottom,
    autoFollowRef, showScrollDown, isAtTop } = useChatScroll(
    activeConcierge?.id ?? null, activeConcierge?.messages, conciergeRunning,
  );

  const dividerFrame = useRef<number | null>(null);
  useLayoutEffect(() => () => {
    if (dividerFrame.current !== null) window.cancelAnimationFrame(dividerFrame.current);
  }, []);

  const scrollToDivider = useCallback(() => {
    if (dividerFrame.current !== null) window.cancelAnimationFrame(dividerFrame.current);
    dividerFrame.current = window.requestAnimationFrame(() => {
      dividerFrame.current = null;
      dividerRef.current?.scrollIntoView({ behavior: prefersReducedMotion() ? 'instant' : 'smooth', block: 'start' });
    });
  }, []);

  return {
    hubScrollRef,
    dividerRef,
    autoFollowRef,
    showScrollDown,
    isAtTop,
    scrollToDivider,
    handleHubScroll,
    scrollHubToBottom,
  };
}
