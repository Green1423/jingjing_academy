import type { SessionMessage } from '@/types/models';
import { appendTimelineDelta } from './messageTimeline.ts';

export type ConciergeDeltaKind = 'reasoning' | 'text';

/**
 * Coalesce teaching and Concierge deltas into one store projection per animation frame.
 * Adjacent same-kind chunks merge, while reasoning/text interleaving keeps its
 * exact timeline order. Any non-delta event calls flush() before it runs.
 */
export function createConciergeDeltaBatcher(
  append: (fn: (msgs: SessionMessage[]) => SessionMessage[], lastKind: ConciergeDeltaKind) => void,
  assistantId: string,
) {
  type Delta = { kind: ConciergeDeltaKind; delta: string };
  let pending: Delta[] = [];
  let frame: number | null = null;
  const flushPending = () => {
    const chunks = pending;
    pending = [];
    if (chunks.length === 0) return;
    append((msgs) =>
      msgs.map((message) => {
        if (message.id !== assistantId) return message;
        let next = message;
        for (const chunk of chunks) {
          const lastKind = next.timeline?.at(-1)?.kind;
          next = chunk.kind === 'reasoning'
            ? {
                ...next,
                reasoning: (next.reasoning ?? '') +
                  (next.reasoning && (lastKind === 'failure' || lastKind === 'system') ? '\n\n' : '') + chunk.delta,
                timeline: appendTimelineDelta(next.timeline, 'reasoning', chunk.delta),
              }
            : {
                ...next,
                text: next.text + chunk.delta,
                timeline: appendTimelineDelta(next.timeline, 'text', chunk.delta),
              };
        }
        return next;
      }),
      chunks[chunks.length - 1].kind,
    );
  };
  const cancelFrame = () => {
    if (frame === null) return;
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
    else clearTimeout(frame);
    frame = null;
  };
  const flush = () => {
    cancelFrame();
    flushPending();
  };
  const push = (kind: ConciergeDeltaKind, delta: string) => {
    if (!delta) return;
    const last = pending[pending.length - 1];
    if (last?.kind === kind) last.delta += delta;
    else pending.push({ kind, delta });
    if (frame !== null) return;
    const run = () => {
      frame = null;
      flushPending();
    };
    frame = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(run)
      : (setTimeout(run, 16) as unknown as number);
  };
  return { push, flush };
}
