/** A protected drag may expose only a MIME type until the actual drop. */
export function canPreviewNotebookZip(data: DataTransfer): boolean {
  if (data.files.length) return isNotebookZip(Array.from(data.files));
  const files = Array.from(data.items).filter(item => item.kind === 'file');
  if (!files.length) return true;
  return files.length === 1 && /^(?:application\/(?:zip|x-zip(?:-compressed)?|octet-stream))?$/i.test(files[0].type);
}

export function isNotebookZip(files: File[]): boolean {
  return files.length === 1 && /\.zip$/i.test(files[0].name);
}

/** Wait for each native write before reading the next chunk, regardless of ZIP size. */
export async function streamNotebookZip(file: Blob, write: (chunk: ArrayBuffer, offset: number) => Promise<void>) {
  const chunkSize = 1024 * 1024;
  for (let offset = 0; offset < file.size; offset += chunkSize) {
    const bytes = await file.slice(offset, offset + chunkSize).arrayBuffer();
    await write(bytes, offset);
  }
}
