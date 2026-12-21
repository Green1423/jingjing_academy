export interface MarkdownOutlineItem {
  id: string;
  level: number;
  text: string;
}

type OutlineToken = {
  type: string;
  tag?: string;
  content?: string;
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
    if (inline?.type === 'inline') {
      if (Array.isArray(inline.children) && inline.children.length > 0) {
        text = inline.children
          .map((child) => {
            if (child.type === 'softbreak' || child.type === 'hardbreak') return ' ';
            return typeof child.content === 'string' ? child.content : '';
          })
          .join('');
      } else {
        text = inline.content ?? '';
      }
    }
    items.push({
      id: `md-note-h-${items.length}`,
      level: Number(heading.tag?.slice(1) ?? 1),
      text: text.replace(/\s+/g, ' ').trim(),
    });
  }
  return items;
}
