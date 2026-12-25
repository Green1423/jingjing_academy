import type { SessionMessage } from '@/types/models';

/** Pick a readable snippet without changing the transcript or model context. */
export function sessionPreview(messages: readonly SessionMessage[], stage?: string): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if ((m.role !== 'assistant' && m.role !== 'user') || m.toolName || m.isError || ('isInternal' in m && m.isInternal)) continue;
    const snippet = m.text.replace(/`{3}[\s\S]*?(?:`{3}|$)|~~~[\s\S]*?(?:~~~|$)/g, ' ').replace(/\s+/g, ' ').trim();
    if (!snippet || /\b(?:br|exam|l|s|p1)-[a-f0-9]{6,}\b|\bID[:：]\s*\w+-[\w-]+|请告知用户已在后台|当前页版式线框|主线只在正文/i.test(snippet)) continue;
    return snippet;
  }
  return stage ? '已创建「' + stage + '」学习内容' : '';
}
