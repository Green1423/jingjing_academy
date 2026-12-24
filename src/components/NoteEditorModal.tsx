import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import * as Dialog from '@radix-ui/react-dialog';
import { CheckCircle2, Image as ImageIcon, Sparkles, Trash2, X } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { MarkdownTypographyTools } from './MarkdownTypographyTools';
import { ImageSourceMenu } from './MaterialImagePicker';
import { DiagramEdits } from './diagram/DiagramEdits';
import { MathMarkdown } from '@/components/MathMarkdown';
import { compressImageFile } from '@/utils/imageCompress';
import {
  NOTE_CARD_SUBTYPES,
  isNoteCardKind,
  type NoteCardSubtypeKind,
} from '@/utils/noteCardKinds';

/**
 * Dual-pane TipTap + KaTeX Note Card Editor Modal.
 * Saves straight back into open Markdown (`cards/<id>.md`) via VaultStore.
 */
export const NoteEditorModal: React.FC = () => {
  const { editingCardId, setEditingCardId, cards, mutateDocument, toggleCardDigestion } = useAcademyStore(
    // The cards array keeps its identity
    // during message streaming unless the canvas actually changes.
    useShallow((s) => ({ editingCardId: s.editingCardId, setEditingCardId: s.setEditingCardId, cards: s.doc.cards, mutateDocument: s.mutateDocument, toggleCardDigestion: s.toggleCardDigestion })),
  );

  const card = cards.find((c) => c.id === editingCardId);
  const [title, setTitle] = useState('');
  const [rawMd, setRawMd] = useState('');
  const [imgSrc, setImgSrc] = useState('');
  const [imgCaption, setImgCaption] = useState('');
  const [subtypeKind, setSubtypeKind] = useState<NoteCardSubtypeKind>('note');
  const sourceInput = useRef<HTMLTextAreaElement>(null);
  const replaceImgRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (card) {
      setTitle(card.title);
      setSubtypeKind(isNoteCardKind(card.kind) ? card.kind : 'note');
      if (card.kind === 'image') {
        const m = card.markdown.match(/!\[([^\]]*)\]\(([^)]+)\)/);
        setImgSrc(m?.[2] ?? '');
        setImgCaption(card.markdown.replace(/!\[[^\]]*\]\([^)]+\)/g, '').trim());
        setRawMd(card.markdown);
      } else {
        setImgSrc('');
        setImgCaption('');
        setRawMd(card.markdown);
      }
    }
  }, [card?.id]);

  if (!card) return null;

  const handleSave = (source = rawMd) => {
    const finalTitle = title.trim() || card.title;
    const finalMd =
      card.kind === 'image'
        ? imgSrc
          ? `![${finalTitle}](${imgSrc})${imgCaption.trim() ? `\n\n${imgCaption.trim()}` : ''}`
          : imgCaption.trim()
        : source;
    mutateDocument((d) => ({
      ...d,
      cards: d.cards.map((c) =>
        c.id === card.id
          ? {
              ...c,
              kind: isNoteCardKind(card.kind) ? subtypeKind : c.kind,
              title: finalTitle,
              markdown: finalMd,
            }
          : c,
      ),
    }));
    setEditingCardId(null);
  };

  const replaceImage = async (file: File) => {
    try {
      const result = await compressImageFile(file, file.name, 1400, 0.85);
      if (useAcademyStore.getState().editingCardId === card.id) setImgSrc(result.dataUrl);
    } catch {
      useAcademyStore.getState().showToast('图片读取失败');
    }
  };

  const handleDelete = () => {
    mutateDocument((d) => ({
      ...d,
      cards: d.cards.filter((c) => c.id !== card.id),
      edges: d.edges.filter((e) => e.source !== card.id && e.target !== card.id),
    }));
    setEditingCardId(null);
  };

  const cardActions = <div className="ml-auto flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => toggleCardDigestion(card.id)}
              className={`jj-btn-md px-3 rounded-full text-xs font-medium flex items-center gap-1.5 ${
                card.digestion === 'internalized'
                  ? 'bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)]'
                  : 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)]'
              }`}
            >
              {card.digestion === 'internalized' ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>{card.digestion === 'internalized' ? '已内化' : 'AI 初稿'}</span>
            </button>
            <button
              type="button"
              onClick={handleDelete}
              className="jj-btn-md jj-btn-icon p-2 rounded-full text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]"
              aria-label="删除卡片" title="删除卡片"
            >
              <Trash2 className="w-4 h-4" />
            </button>
  </div>;
  const editor = (
    <Dialog.Root open={Boolean(card)} onOpenChange={(o) => !o && handleSave()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-[var(--md-sys-color-scrim)]/55 z-50" />
        <Dialog.Content data-slot="dialog-content" className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[min(900px,96vw)] h-[min(640px,90dvh)] rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl flex flex-col overflow-hidden">
          <Dialog.Title className="sr-only">编辑画布卡片</Dialog.Title>
          <Dialog.Description className="sr-only">编辑标题和内容后保存。</Dialog.Description>
          <div className="px-3.5 md:px-5 py-3 border-b border-[var(--md-sys-color-outline-variant)] flex items-center justify-between gap-2">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="flex-1 min-w-0 bg-transparent text-sm md:text-base font-semibold outline-none"
            />
            {cardActions}
            <button
              type="button"
              onClick={() => handleSave()}
              className="jj-btn-md jj-btn-icon p-2 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {isNoteCardKind(card.kind) && (
            <div
              role="group"
              aria-label="笔记卡子项"
              className="px-4 md:px-5 py-2 border-b border-[var(--md-sys-color-outline-variant)] flex flex-wrap items-center gap-1.5"
            >
              <span className="text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)] mr-1">
                笔记卡子项
              </span>
              {NOTE_CARD_SUBTYPES.map((item) => {
                const active = subtypeKind === item.kind;
                return (
                  <button
                    key={item.kind}
                    type="button"
                    aria-pressed={active}
                    data-testid={`note-subtype-${item.kind}`}
                    title={item.hint}
                    onClick={() => setSubtypeKind(item.kind)}
                    className={`px-3 py-1 rounded-full text-jj-11-5 font-medium transition-colors ${
                      active
                        ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                        : 'hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
              <span className="ml-auto text-jj-11 text-[var(--md-sys-color-on-surface-variant)] hidden sm:inline">
                {NOTE_CARD_SUBTYPES.find((item) => item.kind === subtypeKind)?.hint}
              </span>
            </div>
          )}

          {card.kind === 'image' ? (
            <div className="flex-1 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--md-sys-color-outline-variant)] overflow-hidden">
              <div className="p-4 flex flex-col items-center justify-center gap-3 bg-[var(--md-sys-color-scrim)]/20 overflow-auto">
                <input
                  ref={replaceImgRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={e => {
                    const file = e.target.files?.[0];
                    if (file) void replaceImage(file);
                    e.target.value = '';
                  }}
                />
                {imgSrc ? (
                  <img
                    src={imgSrc}
                    alt={title}
                    className="max-w-full max-h-[380px] object-contain rounded-xl shadow-lg"
                  />
                ) : (
                  <div className="text-xs text-[var(--md-sys-color-on-surface-variant)]">暂无图片</div>
                )}
                <ImageSourceMenu key={card.id} onLocal={() => replaceImgRef.current?.click()} onPick={replaceImage}>
                  <button type="button"
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)] border border-[var(--md-sys-color-outline-variant)]">
                    <ImageIcon className="size-3.5" />更换图片
                  </button>
                </ImageSourceMenu>
              </div>
              <div className="p-4 flex flex-col gap-2 overflow-y-auto">
                <div className="text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)]">
                  图片说明 / 笔记备注（支持 Markdown 与 $LaTeX$）
                </div>
                <textarea
                  value={imgCaption}
                  onChange={(e) => setImgCaption(e.target.value)}
                  className="flex-1 w-full p-3 rounded-2xl bg-[var(--md-sys-color-surface-container)] text-jj-13-5 leading-relaxed outline-none resize-none"
                  placeholder="为这张图片写下要点说明、公式推导或批注..."
                />
              </div>
            </div>
          ) : (
            <div className="flex-1 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--md-sys-color-outline-variant)] overflow-hidden">
              <div className="p-4 flex flex-col min-w-0 overflow-y-auto">
                <DiagramEdits key={card.id} markdown={rawMd} onChange={setRawMd}>
                <div className="text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)] mb-2">
                  Markdown / LaTeX 源码编辑
                </div>
                <MarkdownTypographyTools input={sourceInput} apply={({ text, selectStart, selectEnd }, el) => {
                  setRawMd(text);
                  requestAnimationFrame(() => { el.focus(); el.setSelectionRange(selectStart, selectEnd); });
                }} />
                <textarea ref={sourceInput}
                  value={rawMd}
                  onChange={(e) => setRawMd(e.target.value)}
                  className="flex-1 min-h-32 w-full bg-transparent text-jj-13-5 font-mono leading-relaxed outline-none resize-none"
                  placeholder={
                    NOTE_CARD_SUBTYPES.find((item) => item.kind === subtypeKind)?.placeholder
                  }
                />
                </DiagramEdits>
              </div>
              <div className="p-4 overflow-y-auto bg-[var(--md-sys-color-surface)]/55">
                <div className="text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)] mb-2">
                  实时 KaTeX 渲染预览
                </div>
                <MathMarkdown content={rawMd} />
              </div>
            </div>
          )}

          <div className="px-4 md:px-5 py-3 border-t border-[var(--md-sys-color-outline-variant)] flex items-center justify-between gap-2 text-xs">
            <span className="text-[var(--md-sys-color-on-surface-variant)] truncate">
              cards/{card.id}.md
            </span>
            <button
              type="button"
              onClick={() => handleSave()}
              className="jj-btn-md shrink-0 px-4 rounded-full font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
            >
              完成并保存
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
  if (card.kind === 'image') return editor;
  return <DiagramEdits key={card.id} markdown={card.markdown} onChange={source => handleSave(source)}
    direct={{ close: () => setEditingCardId(null), slot: <>
      <input aria-label="卡片标题" className="diagram-card-title min-w-0 w-24 flex-auto rounded-lg bg-transparent px-2 py-1 text-xs"
        value={title} onChange={e => setTitle(e.target.value)} />
      {cardActions}
    </> }}>
    {editor}
  </DiagramEdits>;
};
