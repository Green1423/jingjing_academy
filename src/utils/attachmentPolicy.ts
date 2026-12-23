export const MAX_ATTACHMENTS = 8;
export const MAX_ATTACHMENT_MIB = 64;
const IMAGE_EXT_RE = /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i;
const documentExtensions = ['pdf', 'docx', 'pptx', 'xlsx', 'odt', 'ods', 'odp'];
const textExtensions = [
  'txt', 'text', 'md', 'markdown', 'json', 'jsonc', 'csv', 'tsv', 'log', 'xml',
  'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'css', 'scss', 'less', 'html', 'htm',
  'js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'py', 'rs', 'java', 'kt', 'kts', 'swift',
  'go', 'rb', 'php', 'c', 'cc', 'cpp', 'h', 'hpp', 'cs', 'sh', 'bash', 'zsh',
  'ps1', 'bat', 'cmd', 'sql', 'tex', 'latex', 'gradle', 'properties', 'rst', 'adoc',
];
export const ATTACHMENT_ACCEPT = [
  'image/*', 'text/*', ...[...documentExtensions, ...textExtensions].map(ext => '.' + ext),
].join(',');
export const BINARY_DOC_EXT_RE = new RegExp(`\\.(${documentExtensions.join('|')})$`, 'i');
const TEXT_EXT_RE = new RegExp(`\\.(${textExtensions.join('|')})$`, 'i');
const TEXT_MIME_RE = /^(text\/|application\/(json|xml|ya?ml|javascript|ecmascript|x-javascript|x-httpd-php|x-sh|sql|toml|x-tex|rtf))/i;

/** Only decode known text formats; arbitrary binary code pages must not enter model context. */
export function isLikelyTextAttachment(name: string, mime: string): boolean {
  const normalizedMime = (mime || '').trim().toLowerCase();
  if (normalizedMime.startsWith('image/') || BINARY_DOC_EXT_RE.test(name)) return false;
  return TEXT_MIME_RE.test(normalizedMime) || TEXT_EXT_RE.test(name);
}

export function looksLikeImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  if (IMAGE_EXT_RE.test(file.name || '')) return true;
  return false;
}

export function validateAttachment(file: File, forceImage = false) {
  const name = file.name || '图片';
  if (!file.size) throw new Error('文件为空，请重新选择');
  if (file.size > MAX_ATTACHMENT_MIB * 1024 * 1024) {
    throw new Error(`单个文件不能超过 ${MAX_ATTACHMENT_MIB} MiB`);
  }
  if (forceImage || looksLikeImageFile(file) || BINARY_DOC_EXT_RE.test(name)) return;
  if (!isLikelyTextAttachment(name, file.type)) {
    throw new Error('暂不支持直接读取此文件格式，请选择图片、PDF、Office 文档、文本或代码');
  }
}

export function attachmentKey(file: File) {
  return JSON.stringify([file.name, file.size, file.lastModified]);
}

/** Reserve slots before reading any bytes, including files still being parsed. */
export function selectAttachments(files: File[], current: File[] = [], existingCount = 0) {
  const keys = new Set(current.map(attachmentKey));
  const accepted: File[] = [];
  let duplicates = 0;
  let excess = 0;
  for (const file of files) {
    const key = attachmentKey(file);
    if (keys.has(key)) {
      duplicates++;
    } else if (current.length + existingCount + accepted.length >= MAX_ATTACHMENTS) {
      excess++;
    } else {
      keys.add(key);
      accepted.push(file);
    }
  }
  const notice = [
    duplicates && `已跳过 ${duplicates} 个重复文件`,
    excess && `最多添加 ${MAX_ATTACHMENTS} 个附件，另有 ${excess} 个未添加`,
  ].filter(Boolean).join('，');
  return { accepted, notice };
}

export function attachmentError(error: unknown) {
  return (error instanceof Error ? error.message : String(error)) || '附件处理失败，请重试';
}
