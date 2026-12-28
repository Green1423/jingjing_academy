const IMAGE_EXT_RE = /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i;
const documentExtensions = ['pdf', 'docx', 'pptx', 'xlsx', 'odt', 'ods', 'odp'];
const textExtensions = [
  'txt', 'text', 'md', 'markdown', 'json', 'jsonc', 'csv', 'tsv', 'log', 'xml',
  'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'css', 'scss', 'less', 'html', 'htm',
  'js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'py', 'rs', 'java', 'kt', 'kts', 'swift',
  'go', 'rb', 'php', 'c', 'cc', 'cpp', 'h', 'hpp', 'cs', 'sh', 'bash', 'zsh',
  'ps1', 'bat', 'cmd', 'sql', 'tex', 'latex', 'gradle', 'properties', 'rst', 'adoc',
];
const BINARY_DOC_EXT_RE = new RegExp(`\\.(${documentExtensions.join('|')})$`, 'i');
const TEXT_EXT_RE = new RegExp(`\\.(${textExtensions.join('|')})$`, 'i');
const TEXT_MIME_RE = /^(text\/|application\/(json|xml|ya?ml|javascript|ecmascript|x-javascript|x-httpd-php|x-sh|sql|toml|x-tex|rtf)(?:;|$))/i;

/**
 * Files are still accepted at any size and uploaded in bounded chunks. Only
 * these optional in-memory previews (image re-encode and text extraction) are
 * skipped for very large sources so Android never has to allocate the file
 * several times over just to display an attachment chip.
 * Keep in sync with UPLOAD_PREVIEW_MAX_BYTES in kernel-vault materials.rs.
 */
export const ATTACHMENT_PREVIEW_MAX_BYTES = 16 * 1024 * 1024;

/** Only decode known text formats; arbitrary binary code pages must not enter model context. */
export function isLikelyTextAttachment(name: string, mime: string): boolean {
  const normalizedMime = (mime || '').trim().toLowerCase();
  if (normalizedMime.startsWith('image/') || BINARY_DOC_EXT_RE.test(name)) return false;
  return TEXT_MIME_RE.test(normalizedMime) || TEXT_EXT_RE.test(name);
}

export function looksLikeImageFile(file: Pick<File, 'name' | 'type'>): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  if (IMAGE_EXT_RE.test(file.name || '')) return true;
  return false;
}

/** Decide how to preview a file. A missing decoder never prevents storing its bytes. */
export function attachmentKind(file: Pick<File, 'name' | 'size' | 'type'>, forceImage = false) {
  if (file.size === 0) return 'file';
  if (forceImage || looksLikeImageFile(file)) return 'image';
  if (BINARY_DOC_EXT_RE.test(file.name)) return 'document';
  return isLikelyTextAttachment(file.name, file.type) ? 'text' : 'file';
}

function attachmentKey(file: File) {
  return JSON.stringify([file.name, file.size, file.lastModified]);
}

/** A metadata match can be two different files from different directories. */
export function duplicateAttachmentNotice(files: File[], current: File[] = []) {
  const keys = new Set(current.map(attachmentKey));
  let duplicates = 0;
  for (const file of files) {
    const key = attachmentKey(file);
    if (keys.has(key)) duplicates++;
    keys.add(key);
  }
  return duplicates ? `有 ${duplicates} 个文件可能重复，已全部保留` : '';
}

export function attachmentError(error: unknown) {
  return (error instanceof Error ? error.message : String(error)) || '附件处理失败，请重试';
}
