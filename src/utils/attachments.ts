import type {
  ComposerAttachment,
  MessageAttachmentPreview,
  NotebookSource,
  TurnImageInput,
} from '@/types/models';
import { compressImageFile } from '@/utils/imageCompress';
import * as api from '@/api/kernel';

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i;
const BINARY_DOC_EXT_RE = /\.(pdf|docx|pptx|xlsx|odt|ods|odp)$/i;
const TEXT_EXT_RE = /\.(txt|text|md|markdown|json|jsonc|csv|tsv|log|xml|ya?ml|toml|ini|cfg|conf|css|scss|less|html?|jsx?|tsx?|mjs|cjs|py|rs|java|kt|kts|swift|go|rb|php|c|cc|cpp|h|hpp|cs|sh|bash|zsh|ps1|bat|cmd|sql|tex|latex|gradle|properties|rst|adoc)$/i;
const TEXT_MIME_RE = /^(text\/|application\/(json|xml|ya?ml|javascript|ecmascript|x-javascript|x-httpd-php|x-sh|sql|toml|x-tex|rtf))/i;

/** Only decode known text formats; arbitrary binary code pages must not enter model context. */
export function isLikelyTextAttachment(name: string, mime: string): boolean {
  const normalizedMime = (mime || '').trim().toLowerCase();
  if (normalizedMime.startsWith('image/') || BINARY_DOC_EXT_RE.test(name)) return false;
  return TEXT_MIME_RE.test(normalizedMime) || TEXT_EXT_RE.test(name);
}

function looksLikeImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  if (IMAGE_EXT_RE.test(file.name || '')) return true;
  return false;
}

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      const [, b64 = ''] = raw.split(';base64,');
      resolve(b64);
    };
    reader.onerror = () => reject(new Error(`读取文件失败：${file.name}`));
    reader.readAsDataURL(file);
  });
}

/**
 * Converts a picked/captured File into a Harness-style ComposerAttachment:
 * - Images (including Android camera content:// URIs with empty MIME) -> compressed thumbnail + base64
 * - PDF / DOCX / PPTX / XLSX -> extracted via Rust `extract_uploaded_file`
 * - Markdown / TXT / Code -> decoded directly as UTF-8 text
 */
export async function processFileToComposerAttachment(
  file: File,
  forceImage = false,
): Promise<ComposerAttachment> {
  const name = file.name?.trim() || (forceImage ? `photo-${Date.now().toString(36)}.jpg` : `file-${Date.now().toString(36)}`);
  const isImage =
    forceImage ||
    looksLikeImageFile(file) ||
    (!file.type && !BINARY_DOC_EXT_RE.test(name) && IMAGE_EXT_RE.test(name));

  if (isImage) {
    const compressed = await compressImageFile(file, name, 1440, 0.86);
    return {
      id: `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      kind: 'image',
      name,
      sizeBytes: file.size,
      mediaType: compressed.mediaType,
      dataUrl: compressed.dataUrl,
      base64Data: compressed.base64Data,
    };
  }

  if (!BINARY_DOC_EXT_RE.test(name) && !isLikelyTextAttachment(name, file.type)) {
    throw new Error(`暂不支持直接读取此文件格式：${name}。请上传图片、PDF/Office 文档或纯文本/代码文件。`);
  }
  const rawBase64 = await readFileAsBase64(file);
  let textContent = '';
  if (BINARY_DOC_EXT_RE.test(name)) {
    textContent = await api.extractUploadedFile(name, rawBase64);
  } else {
    textContent = await file.text();
  }

  return {
    id: `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    kind: 'file',
    name,
    sizeBytes: file.size,
    mediaType: file.type || (name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'text/plain'),
    base64Data: rawBase64,
    textContent: textContent.slice(0, 48_000),
  };
}

/**
 * Converts an already-uploaded `NotebookSource` in the current notebook's Vault
 * into a reusable `ComposerAttachment` without duplicating it in `doc.sources`.
 * For image materials, loads binary base64 via `loadMaterialForView` so multimodal models can see it.
 */
export async function convertNotebookSourceToComposerAttachment(
  notebookId: string,
  source: NotebookSource,
): Promise<ComposerAttachment> {
  if (source.kind === 'image') {
    try {
      const payload = await api.loadStudyMaterialView(notebookId, source.id);
      if (payload.binaryBase64) {
        const mime = source.mimeType || 'image/png';
        const raw = payload.binaryBase64;
        const hasPrefix = raw.startsWith('data:');
        const dataUrl = hasPrefix ? raw : `data:${mime};base64,${raw}`;
        const base64Data = hasPrefix ? raw.split(';base64,')[1] ?? '' : raw;
        return {
          id: `existing-${source.id}`,
          existingSourceId: source.id,
          sourceKind: source.kind,
          kind: 'image',
          name: source.title,
          sizeBytes: source.sizeBytes ?? undefined,
          mediaType: mime,
          dataUrl,
          base64Data,
        };
      }
    } catch {
      // Fall back to text/file representation if binary unavailable (e.g. preview mode)
    }
  }

  return {
    id: `existing-${source.id}`,
    existingSourceId: source.id,
    sourceKind: source.kind,
    kind: 'file',
    name: source.title,
    sizeBytes: source.sizeBytes ?? undefined,
    mediaType:
      source.mimeType || (source.kind === 'pdf' ? 'application/pdf' : 'text/plain'),
    textContent: (source.content || '').slice(0, 48_000),
  };
}

/**
 * A referenced library attachment is only valid in the notebook that owns the
 * source id. Drop stale/foreign references before building a turn payload so
 * switching notebooks with a composer selection can never send another
 * notebook's file text or image to the model.
 */
export function filterAttachmentsForNotebook(
  attachments: readonly ComposerAttachment[],
  sources: readonly NotebookSource[] | undefined,
): ComposerAttachment[] {
  const ids = new Set((sources ?? []).map((source) => source.id));
  return attachments.filter((att) => !att.existingSourceId || ids.has(att.existingSourceId));
}

/** Filter before sending and report how many stale/cross-notebook references were dropped. */
export function prepareTurnAttachmentsForNotebook(
  attachments: readonly ComposerAttachment[] | undefined,
  sources: readonly NotebookSource[] | undefined,
): { attachments: ComposerAttachment[]; droppedCount: number } {
  const input = attachments ?? [];
  const filtered = filterAttachmentsForNotebook(input, sources);
  return { attachments: filtered, droppedCount: input.length - filtered.length };
}

export interface ResolvedTurnAttachments {
  displayText: string;
  modelPrompt: string;
  images: TurnImageInput[];
  previews: MessageAttachmentPreview[];
  fileAttachments: ComposerAttachment[];
}

export function buildTurnPayloadFromAttachments(
  rawText: string,
  attachments: ComposerAttachment[] = [],
): ResolvedTurnAttachments {
  const trimmed = rawText.trim();
  const images: TurnImageInput[] = [];
  const fileAttachments: ComposerAttachment[] = [];
  const previews: MessageAttachmentPreview[] = [];

  for (const att of attachments) {
    if (att.kind === 'image' && att.base64Data) {
      images.push({ mediaType: att.mediaType || 'image/jpeg', base64Data: att.base64Data });
      previews.push({ kind: 'image', name: att.name, dataUrl: att.dataUrl });
    } else if (att.kind === 'file') {
      fileAttachments.push(att);
      previews.push({ kind: 'file', name: att.name });
    }
  }

  const defaultPrompt =
    images.length > 0 && fileAttachments.length > 0
      ? '请结合我附加的图片和文件内容，帮我提炼要点、公式并整理成清晰笔记。'
      : images.length > 0
        ? '请仔细识别我附加的图片内容（包括文字、板书、公式与图示），帮我整理成结构化笔记或解答问题。'
        : fileAttachments.length > 0
          ? '请阅读我附加的学习文件内容，提炼核心框架、关键公式与重点笔记。'
          : '';

  const displayText = trimmed || defaultPrompt;

  if (fileAttachments.length === 0) {
    return {
      displayText,
      modelPrompt: displayText,
      images,
      previews,
      fileAttachments,
    };
  }

  const fileBlocks = fileAttachments.map((f) => {
    const body = (f.textContent ?? '').trim();
    const excerpt =
      body.length > 18_000 ? `${body.slice(0, 18_000)}\n...(已截断，全文已保存在学习资料中)` : body;
    const sourceAttr = f.existingSourceId ? ` sourceId="${f.existingSourceId}"` : '';
    const pdfHint =
      f.existingSourceId && (f.sourceKind === 'pdf' || f.name.toLowerCase().endsWith('.pdf'))
        ? `\n[提示：此 PDF 已存于资料库，sourceId="${f.existingSourceId}"，如含公式、图表或扫描页请调用 read_pdf_pages 截图精读]`
        : '';
    return `<attached_file name="${f.name}"${sourceAttr}>\n${excerpt || '(未能从该文件提取到纯文本内容)'}${pdfHint}\n</attached_file>`;
  });

  const modelPrompt = `${displayText}\n\n${fileBlocks.join('\n\n')}`;
  return {
    displayText,
    modelPrompt,
    images,
    previews,
    fileAttachments,
  };
}
