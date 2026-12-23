/** getUserMedia cannot be aborted by the browser. Dispose of late grants. */
export function requestCamera(open: () => Promise<MediaStream>, signal: AbortSignal, timeoutMs = 15_000) {
  return new Promise<MediaStream>((resolve, reject) => {
    signal.throwIfAborted();
    const pending = open();
    let waiting = true;
    function finish() {
      waiting = false;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
    }
    function cancel() {
      finish();
      reject(signal.reason);
    }
    const timer = setTimeout(() => {
      finish();
      reject(new Error('等待相机授权超时，请重试或从相册选择'));
    }, timeoutMs);
    signal.addEventListener('abort', cancel, { once: true });
    pending.then(stream => {
      if (!waiting) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      finish();
      resolve(stream);
    }, error => {
      finish();
      reject(error);
    });
  });
}
