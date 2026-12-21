export interface ParsedImageDataUrl {
  dataUrl: string;
  base64Data: string;
  mediaType: string;
}

/**
 * Keep the actual image MIME from a data URL (including +xml-style names).
 * A bare base64 payload has no metadata and retains the callers' PNG default.
 */
export function parseImageDataUrl(raw: string): ParsedImageDataUrl {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,/i.exec(raw);
  if (!match) return { dataUrl: raw, base64Data: raw, mediaType: 'image/png' };
  return {
    dataUrl: raw,
    base64Data: raw.slice(match[0].length),
    mediaType: match[1].toLowerCase(),
  };
}
