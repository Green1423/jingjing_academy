/** Each Next owns its own pre-IPC save. Stop must win even if cancel IPC returns later. */
const pending = new Map<string, symbol>();
export const nextLaunches = {
  reserve(key: string) {
    const owner = Symbol();
    pending.set(key, owner);
    return () => {
      if (pending.get(key) !== owner) return false;
      pending.delete(key);
      return true;
    };
  },
  cancel(key?: string | null) {
    if (key == null) pending.clear();
    else pending.delete(key);
  },
};

/** Tauri orders channel messages, but its invoke reply is a separate delivery path.
 * Keep the stream owner alive until all successfully sent events have arrived. */
export function createTurnDelivery<T>(onEvent: (event: T) => void) {
  let received = 0;
  let expected: number | undefined;
  let finish: (() => void) | undefined;
  let failed = false;
  return {
    receive(event: T) {
      try {
        onEvent(event);
      } catch {
        failed = true;
      } finally {
        received += 1;
        if (received === expected) finish?.();
      }
    },
    async drain(sent: number) {
      expected = sent;
      if (received < sent) await new Promise<void>((resolve) => { finish = resolve; });
      if (failed) throw new Error('教学事件处理失败，请重新打开当前会话核对进度');
    },
  };
}
