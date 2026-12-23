import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { copyTextToClipboard } from '@/utils/clipboard';

/** Only the latest copy in this view may update its feedback. */
export function useCopyFeedback(scopeId: string | null | undefined, duration = 1500) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const request = useRef(0);
  const timer = useRef<number | undefined>(undefined);

  useLayoutEffect(() => {
    setCopiedId(null);
    return () => {
      request.current++;
      window.clearTimeout(timer.current);
    };
  }, [scopeId]);

  const handleCopy = useCallback(async (id: string, text: string) => {
    const current = ++request.current;
    const ok = await copyTextToClipboard(text);
    if (current !== request.current) return;
    if (!ok) return false;
    window.clearTimeout(timer.current);
    setCopiedId(id);
    timer.current = window.setTimeout(() => setCopiedId(null), duration);
    return true;
  }, [duration]);

  return { copiedId, handleCopy };
}
