/** Escape untrusted titles used as Markdown link text; destinations here are sanitized file names. */
export function escapeMarkdownLinkLabel(label: string): string {
  return label.replace(/\\/g, '\\\\').replace(/\[/g, '\\[').replace(/\]/g, '\\]');
}

export function markdownMathBoardReference(title: string, fileName: string): string {
  const destination = fileName.replace(/\\/g, '\\\\').replace(/\(/g, '%28').replace(/\)/g, '%29');
  return `[${escapeMarkdownLinkLabel(title)}](${destination})`;
}
