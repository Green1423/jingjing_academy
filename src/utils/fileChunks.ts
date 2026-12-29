/** Bounded IPC chunks stay small so a large File never becomes one whole-file base64 string. */
export const FILE_STREAM_CHUNK_BYTES = 512 * 1024;

/**
 * Tauri v2 on Android never uses custom-protocol fetch IPC (Android WebView
 * cannot read POST bodies in `shouldInterceptRequest`), so every `invoke`
 * travels via `window.ipc.postMessage(JSON.stringify(...))` and reaches Rust as
 * `InvokeBody::Json`, never `InvokeBody::Raw`. Encoding only the current bounded
 * chunk as base64 avoids serializing 512 KiB into a 524,288-element JSON number
 * array while keeping desktop on zero-copy raw `ArrayBuffer` IPC.
 */
export function usesPostMessageBinaryFallback(): boolean {
  if (typeof window !== 'undefined' && 'JingjingAndroidTheme' in window) return true;
  if (typeof navigator !== 'undefined' && /\bAndroid\b/i.test(navigator.userAgent || '')) return true;
  return false;
}

/** Encode one bounded chunk to standard base64 in 16 KiB slices without overflowing the call stack. */
export function encodeChunkBase64(chunk: ArrayBuffer | Uint8Array): string {
  const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
  if (bytes.byteLength === 0) return '';
  const sliceSize = 0x4000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.byteLength; i += sliceSize) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + sliceSize)));
  }
  return btoa(parts.join(''));
}

/** Build the IPC payload for one streamed chunk: bounded base64 JSON on Android, raw bytes on desktop. */
export function buildIpcChunkPayload(
  chunk: ArrayBuffer,
  useBase64Fallback = usesPostMessageBinaryFallback(),
): ArrayBuffer | { chunkBase64: string } {
  return useBase64Fallback ? { chunkBase64: encodeChunkBase64(chunk) } : chunk;
}

/** Read one slice at a time and wait for the receiver before advancing. */
export async function streamFileChunks(
  file: Blob,
  write: (chunk: ArrayBuffer, offset: number) => Promise<void>,
  chunkSize = FILE_STREAM_CHUNK_BYTES,
) {
  if (!Number.isSafeInteger(file.size) || file.size < 0) throw new Error('无法读取文件大小');
  if (!Number.isSafeInteger(chunkSize) || chunkSize <= 0) throw new Error('无效的分块大小');
  for (let offset = 0; offset < file.size; offset += chunkSize) {
    const chunk = await file.slice(offset, Math.min(file.size, offset + chunkSize)).arrayBuffer();
    if (chunk.byteLength === 0) throw new Error('读取文件分块失败，文件可能已被移动或截断');
    await write(chunk, offset);
  }
}
