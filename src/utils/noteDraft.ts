// The editor owns the debounce. Navigation must enqueue it synchronously
// before taking a snapshot, even when React has not yet unmounted the editor.
let activeFlush: (() => void) | undefined;

export function registerNoteDraft(flush: () => void): () => void {
  activeFlush = flush;
  return () => {
    if (activeFlush === flush) activeFlush = undefined;
  };
}

export function flushNoteDraft(): void {
  activeFlush?.();
}
