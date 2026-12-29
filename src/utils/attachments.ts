import type {
  ComposerAttachment,
  MessageAttachmentPreview,
  NotebookSource,
  TurnImageInput,
} from '@/types/models';
import { compressImageFile } from '@/utils/imageCompress';
import * as api from '@/api/kernel';
import { attachmentError, attachmentKind, ATTACHMENT_PREVIEW_MAX_BYTES } from './attachmentPolicy';

export function readFileAsBase64(file: File): Promise<string> {
  if (file.size === 0) return Promise.resolve('');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      const marker = ';base64,';
      const separator = raw.indexOf(marker);
      if (separator < 0 || separator + marker.length === raw.length) return reject(new Error(`读取文件失败：${file.name}`));
      resolve(raw.slice(separator + marker.length));
    };
    reader.onerror = () => reject(new Error(`读取文件失败：${file.name}`));
    reader.readAsDataURL(file);
  });
}

/** Keep non-image originals as File handles. Only image previews need base64 in the draft. */
export async function processFileToComposerAttachment(
  file: File,
  forceImage = false,
): Promise<ComposerAttachment> {
  const name = file.name?.trim() || (forceImage ? `photo-${Date.now().toString(36)}.jpg` : `file-${Date.now().toString(36)}`);
  const kind = attachmentKind(file, forceImage);
  const id = `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const base = { id, name, sizeBytes: file.size };
  if (kind === 'image' && file.size <= ATTACHMENT_PREVIEW_MAX_BYTES) {
    const image = await compressImageFile(file, name, 1440, 0.86).catch(() => null);
    if (image) {
      return {
        ...base, kind: 'image', mediaType: image.mediaType,
        dataUrl: image.dataUrl, base64Data: image.base64Data,
      };
    }
  }

  let textContent: string | undefined;
  if (kind === 'text') {
    // Only the preview is shortened. Save the original File without slicing it.
    const preview = file.size > 192_000 ? file.slice(0, 192_000) : file;
    textContent = (await preview.text()).slice(0, 48_000);
  } else if (kind === 'document' && api.isTauriRuntime() && file.size <= ATTACHMENT_PREVIEW_MAX_BYTES) {
    const bytes = await readFileAsBase64(file);
    const extracted = await api.extractUploadedFile(name, bytes).catch(() => '');
    if (extracted) textContent = extracted.slice(0, 48_000);
  }

  return {
    ...base, kind: 'file', originalFile: file,
    mediaType: file.type || (kind === 'text' ? 'text/plain' : name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream'),
    sourceKind: textContent == null ? 'file' : undefined,
    textContent,
  };
}

export function isLocalAttachment(att: ComposerAttachment) {
  return !att.existingSourceId && (att.originalFile != null || att.base64Data != null);
}

/** Empty base64 represents a valid zero-byte file. Undefined means the original is missing. */
export async function saveLocalAttachment(notebookId: string, att: ComposerAttachment) {
  const original = att.originalFile;
  if (!api.isTauriRuntime()) {
    const bytes = original ? await readFileAsBase64(original) : att.base64Data;
    if (bytes == null || att.existingSourceId) throw new Error('请重新选择本地文件');
    const mime = original && att.kind === 'image' ? original.type : att.mediaType;
    const saved = await api.saveUploadedStudyMaterial(notebookId, att.name, mime || null, bytes);
    saved.content = original && attachmentKind(original) === 'text' ? await original.text() : att.textContent ?? '';
    return saved;
  }
  if (original) {
    const mime = original && att.kind === 'image' ? original.type : att.mediaType;
    // Desktop streams raw IPC chunks and Android streams bounded per-chunk
    // base64 JSON over postMessage; no whole-file base64 copy is ever built.
    return api.saveUploadedStudyMaterialFromFile(notebookId, att.name, mime || null, original);
  }
  const bytes = att.base64Data;
  if (bytes == null || att.existingSourceId) throw new Error('请重新选择本地文件');
  return api.saveUploadedStudyMaterial(notebookId, att.name, att.mediaType || null, bytes);
}

/** Upload one file at a time. References already belong to this notebook. */
export async function saveLocalAttachments(notebookId: string, attachments: readonly ComposerAttachment[]) {
  const saved: NotebookSource[] = [];
  for (const att of attachments) {
    if (att.existingSourceId) continue;
    try {
      saved.push(await saveLocalAttachment(notebookId, att));
    } catch (cause) {
      throw new Error(`保存「${att.name}」失败：${attachmentError(cause)}`);
    }
  }
  return saved;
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
      source.mimeType || (source.kind === 'file' ? 'application/octet-stream' : source.kind === 'pdf' ? 'application/pdf' : 'text/plain'),
    textContent: (source.content || '').slice(0, 48_000),
  };
}

/**
 * A referenced library attachment is only valid in the notebook that owns the
 * source id. Drop stale/foreign references before building a turn payload so
 * switching notebooks with a composer selection can never send another
 * notebook's file text or image to the model.
 */
export function prepareTurnAttachmentsForNotebook(
  attachments: readonly ComposerAttachment[] = [],
  sources: readonly NotebookSource[] = [],
) {
  const reusedSources: NotebookSource[] = [];
  if (!attachments.some(att => att.existingSourceId)) {
    return { attachments: [...attachments], reusedSources, droppedCount: 0 };
  }
  const byId = new Map(sources.map(source => [source.id, source]));
  const filtered = attachments.filter(att => {
    if (!att.existingSourceId) return true;
    const source = byId.get(att.existingSourceId);
    if (!source) return false;
    reusedSources.push(source);
    return true;
  });
  return { attachments: filtered, reusedSources, droppedCount: attachments.length - filtered.length };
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

  const escapeAttr = (value: string) =>
    value
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  const neutralizeAttachedFileTag = (value: string) =>
    value.replace(/<(\s*\/?\s*attached_file\b)/gi, '&lt;$1');

  const fileBlocks = fileAttachments.map((f) => {
    const body = (f.textContent ?? '').trim();
    const excerpt =
      body.length > 18_000 ? `${body.slice(0, 18_000)}\n...(已截断，全文已保存在学习资料中)` : body;
    const safeName = escapeAttr(f.name);
    const safeSourceId = f.existingSourceId ? escapeAttr(f.existingSourceId) : '';
    const sourceAttr = safeSourceId ? ` sourceId="${safeSourceId}"` : '';
    const pdfHint =
      safeSourceId && f.sourceKind !== 'file' && (f.sourceKind === 'pdf' || f.name.toLowerCase().endsWith('.pdf'))
        ? `\n[提示：此 PDF 已存于资料库，sourceId="${safeSourceId}"，如含公式、图表或扫描页请调用 read_pdf_pages 截图精读]`
        : '';
    return `<attached_file name="${safeName}"${sourceAttr}>\n${neutralizeAttachedFileTag(excerpt) || '(未能从该文件提取到纯文本内容)'}${pdfHint}\n</attached_file>`;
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
