import { FIXED_COLORS } from '@/theme/palette';

export interface CompressedImageResult {
  dataUrl: string;
  mediaType: string;
  base64Data: string;
  width: number;
  height: number;
  name: string;
}

/**
 * Loads an image File/Blob and downscales it cleanly to fit within `maxSide` px
 * while preserving crisp legibility for handwriting, formulas, and blackboard photos.
 */
export async function compressImageFile(
  file: File | Blob,
  name = 'image.jpg',
  maxSide = 1440,
  quality = 0.86,
): Promise<CompressedImageResult> {
  const objectUrl = URL.createObjectURL(file);
  let img: HTMLImageElement;
  try {
    img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('objectUrl decode failed'));
      el.src = objectUrl;
    });
  } catch {
    URL.revokeObjectURL(objectUrl);
    // Fallback via FileReader DataURL (fixing missing/octet-stream MIME on Android content:// URIs)
    const rawUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(new Error('读取图片失败'));
      reader.readAsDataURL(file);
    });
    if (!rawUrl) throw new Error('图片内容为空');
    const fixedUrl = rawUrl.startsWith('data:application/octet-stream;base64,')
      ? rawUrl.replace('data:application/octet-stream;base64,', 'data:image/jpeg;base64,')
      : rawUrl.startsWith('data:;base64,')
        ? rawUrl.replace('data:;base64,', 'data:image/jpeg;base64,')
        : rawUrl;
    img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法解码图片格式'));
      el.src = fixedUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  const srcW = img.naturalWidth || img.width || 800;
  const srcH = img.naturalHeight || img.height || 600;
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('无法初始化图片画布上下文');
  }

  // Keep transparent PNGs as PNG when small; otherwise encode as high-quality JPEG
  const keepPng = file.type === 'image/png' && targetW * targetH < 900_000;
  if (!keepPng) {
    ctx.fillStyle = FIXED_COLORS.whiteLower;
    ctx.fillRect(0, 0, targetW, targetH);
  }
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const mediaType = keepPng ? 'image/png' : 'image/jpeg';
  const dataUrl = keepPng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', quality);
  const [, base64Data = ''] = dataUrl.split(';base64,');
  return {
    dataUrl,
    mediaType,
    base64Data,
    width: targetW,
    height: targetH,
    name,
  };
}
