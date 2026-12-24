export interface MarkdownOutlineItem {
  id: string;
  level: number;
  text: string;
  displayText?: string;
}

type OutlineToken = {
  type: string;
  tag?: string;
  content?: string;
  markup?: string;
  meta?: Record<string, unknown> | null;
  children?: OutlineToken[] | null;
};

/** Walk the same parsed heading tokens that the preview renderer numbers. */
export function outlineFromMarkdownTokens(tokens: readonly OutlineToken[]): MarkdownOutlineItem[] {
  const items: MarkdownOutlineItem[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const heading = tokens[index];
    if (heading.type !== 'heading_open') continue;
    const inline = tokens[index + 1];
    let text = '';
    let displayText = '';
    if (inline?.type === 'inline') {
      // Keep the plain heading for navigation, copying and context actions.
      // Only the renderer needs delimiters to distinguish formulas from code.
      for (const child of inline.children ?? []) {
        const content = child.type === 'softbreak' || child.type === 'hardbreak' ? ' ' : child.content ?? '';
        text += content;
        if (child.type === 'jj_math_inline') {
          displayText += (child.markup ?? '') + content + (child.meta?.closer ?? '');
        } else if (child.type === 'code_inline' && child.markup) {
          displayText += child.markup + content + child.markup;
        } else {
          displayText += content;
        }
      }
      if (!inline.children?.length) text = displayText = inline.content ?? '';
    }
    items.push({
      id: `md-note-h-${items.length}`,
      level: Number(heading.tag?.slice(1) ?? 1),
      ...(displayText !== text && { displayText }),
      text: text.replace(/\s+/g, ' ').trim(),
    });
  }
  return items;
}
