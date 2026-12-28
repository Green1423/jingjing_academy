/** Raw IPC chunks stay small so a large File never becomes one base64 string. */
export const FILE_STREAM_CHUNK_BYTES = 512 * 1024;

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
