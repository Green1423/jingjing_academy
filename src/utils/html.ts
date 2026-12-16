/** Escape text for HTML injection; pass `quote` when interpolating into attributes. */
export function escapeHtml(value: string, quote = false): string {
  let out = value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (quote) out = out.replace(/"/g, '&quot;');
  return out;
}
