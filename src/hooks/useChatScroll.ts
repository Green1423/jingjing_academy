import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from '@/utils/motion';
import type { SessionMessage } from '@/types/models';

const EDGE = 28;

/** Follow the active conversation. Reading older messages pauses follow until the bottom is reached. */
export function useChatScroll(
  thread: string | null,
  messages: readonly SessionMessage[] | undefined,
  busy: boolean,
) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const autoFollowRef = useRef(true);
  const lastTop = useRef(0);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [isAtTop, setIsAtTop] = useState(true);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el || thread === null) return;
    const top = el.scrollTop;
    const atBottom = el.scrollHeight - top - el.clientHeight <= EDGE;
    // Pause synchronously so a queued frame cannot undo an upward scroll.
    if (atBottom) autoFollowRef.current = true;
    else if (top < lastTop.current - 2) autoFollowRef.current = false;
    lastTop.current = top;
    setShowScrollDown(!atBottom);
    setIsAtTop(top <= EDGE);
  }, [thread]);

  const resumeAutoFollow = useCallback(() => {
    autoFollowRef.current = true;
    setShowScrollDown(false);
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
    lastTop.current = el.scrollTop;
  }, []);

  const frame = useRef<number | null>(null);
  useLayoutEffect(() => {
    autoFollowRef.current = true;
    lastTop.current = 0;
    setShowScrollDown(false);
    setIsAtTop(true);
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, [thread]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (thread === null || !el || frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      if (scrollRef.current !== el) return;
      if (autoFollowRef.current) el.scrollTop = el.scrollHeight;
      handleScroll();
    });
  }, [thread, messages, busy, handleScroll]);

  return { scrollRef, handleScroll, resumeAutoFollow, autoFollowRef, showScrollDown, isAtTop };
}
