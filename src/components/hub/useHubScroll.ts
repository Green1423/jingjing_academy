import { useCallback, useEffect, useRef, useState } from 'react';
import type { ConciergeSession } from '@/types/models';

/**
 * Scroll ownership for the Hub: auto-follow while a Concierge thread streams,
 * the "back to bottom" affordance, and the divider between dashboard/thread.
 */
export function useHubScroll(
  activeConcierge: ConciergeSession | null,
  conciergeRunning: boolean,
) {
  const hubScrollRef = useRef<HTMLDivElement>(null);
  const dividerRef = useRef<HTMLDivElement>(null);
  const autoFollowRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [isAtTop, setIsAtTop] = useState(true);

  const scrollToDivider = useCallback(() => {
    window.requestAnimationFrame(() => {
      dividerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, []);

  const handleHubScroll = useCallback(() => {
    const el = hubScrollRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    const scrolledUp = el.scrollTop < lastScrollTopRef.current - 2;
    lastScrollTopRef.current = el.scrollTop;
    const atBottom = dist <= 28;
    setIsAtTop(el.scrollTop <= 28);
    if (scrolledUp && !atBottom) {
      autoFollowRef.current = false;
    } else if (atBottom) {
      autoFollowRef.current = true;
    }
    setShowScrollDown(Boolean(activeConcierge) && !atBottom);
  }, [activeConcierge]);

  const scrollHubToBottom = useCallback(() => {
    autoFollowRef.current = true;
    setShowScrollDown(false);
    const el = hubScrollRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      lastScrollTopRef.current = el.scrollHeight;
    }
  }, []);

  const lastConciergeTextLen =
    activeConcierge?.messages[activeConcierge.messages.length - 1]?.text.length ?? 0;

  // When opening a Concierge thread, lift cleanly to dedicated full-page thread view & auto-follow streaming
  useEffect(() => {
    if (!activeConcierge) {
      setShowScrollDown(false);
      setIsAtTop(true);
      return;
    }
    const el = hubScrollRef.current;
    if (!el) return;
    if (autoFollowRef.current) {
      window.requestAnimationFrame(() => {
        if (!hubScrollRef.current) return;
        hubScrollRef.current.scrollTop = hubScrollRef.current.scrollHeight;
        lastScrollTopRef.current = hubScrollRef.current.scrollTop;
        setIsAtTop(hubScrollRef.current.scrollTop <= 28);
      });
    } else {
      const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
      setShowScrollDown(dist > 28);
      setIsAtTop(el.scrollTop <= 28);
    }
  }, [activeConcierge?.id, activeConcierge?.messages.length, lastConciergeTextLen, conciergeRunning]);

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
