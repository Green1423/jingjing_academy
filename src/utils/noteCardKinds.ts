import type { CanvasCard } from '@/types/models';

export type NoteCardSubtypeKind = 'note' | 'clip' | 'live';

/**
 * Excerpt and self-test cards are subtypes of the single note-card family.
 * Legacy `clip` / `live` slugs stay in saved documents for compatibility, but
 * they are never separate creation entries.
 */
export const NOTE_CARD_SUBTYPES: ReadonlyArray<{
  kind: NoteCardSubtypeKind;
  label: string;
  hint: string;
  placeholder: string;
}> = [
  {
    kind: 'note',
    label: '笔记卡',
    hint: '概念、推导与知识整理',
    placeholder: '支持 Markdown、$行内公式$ 与 $$块级公式$$',
  },
  {
    kind: 'clip',
    label: '摘录子卡',
    hint: '资料原文、结论与出处',
    placeholder: '> 摘录原文…\n\n**出处 / 要点**：…',
  },
  {
    kind: 'live',
    label: '自测子卡',
    hint: '随手自测题、提示与解析',
    placeholder: '**题目**：…\n\n**我的思路**：…\n\n**解析**：…',
  },
];

export function isNoteCardKind(kind: CanvasCard['kind']): kind is NoteCardSubtypeKind {
  return kind === 'note' || kind === 'clip' || kind === 'live';
}

export function noteSubtypeLabel(kind: CanvasCard['kind']): string {
  return NOTE_CARD_SUBTYPES.find((item) => item.kind === kind)?.label ?? '笔记卡';
}
