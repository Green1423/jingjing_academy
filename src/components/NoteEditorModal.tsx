import React, { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import { CheckCircle2, Image as ImageIcon, Sparkles, Trash2, X } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { MathMarkdown } from '@/components/MathMarkdown';
import { compressImageFile } from '@/utils/imageCompress';

/**
 * Dual-pane TipTap + KaTeX Note Card Editor Modal.
 * Saves straight back into open Markdown (`cards/<id>.md`) via VaultStore.
 */
export const NoteEditorModal: React.FC = () => {
  const { editingCardId, setEditingCardId, doc, mutateDocument, toggleCardDigestion } =
    useAcademyStore();

  const card = doc.cards.find((c) => c.id === editingCardId);
  const [title, setTitle] = useState('');
  const [rawMd, setRawMd] = useState('');
  const [imgSrc, setImgSrc] = useState('');
  const [imgCaption, setImgCaption] = useState('');
  const replaceImgRef = useRef<HTMLInputElement>(null);

  const editor = useEditor({
    extensions: [
      StarterKit,
      Placeholder.configure({ placeholder: '输入 Markdown 或 $LaTeX$ 公式...' }),
    ],
    content: '',
    onUpdate: ({ editor: ed }) => {
      setRawMd(ed.getText({ blockSeparator: '\n' }));
    },
  });

  useEffect(() => {
    if (card) {
      setTitle(card.title);
      if (card.kind === 'image') {
        const m = card.markdown.match(/!\[([^\]]*)\]\(([^)]+)\)/);
        setImgSrc(m?.[2] ?? '');
        setImgCaption(card.markdown.replace(/!\[[^\]]*\]\([^)]+\)/g, '').trim());
        setRawMd(card.markdown);
      } else {
        setImgSrc('');
        setImgCaption('');
        setRawMd(card.markdown);
        editor?.commands.setContent(card.markdown.replace(/\n/g, '<br/>'));
      }
    }
  }, [card?.id, editor]);

  if (!card) return null;

  const handleSave = () => {
    const finalTitle = title.trim() || card.title;
    const finalMd =
      card.kind === 'image'
        ? imgSrc
          ? `![${finalTitle}](${imgSrc})${imgCaption.trim() ? `\n\n${imgCaption.trim()}` : ''}`
          : imgCaption.trim()
        : rawMd;
    mutateDocument((d) => ({
      ...d,
      cards: d.cards.map((c) =>
        c.id === card.id ? { ...c, title: finalTitle, markdown: finalMd } : c,
      ),
    }));
    setEditingCardId(null);
  };

  const handleDelete = () => {
    mutateDocument((d) => ({
      ...d,
      cards: d.cards.filter((c) => c.id !== card.id),
      edges: d.edges.filter((e) => e.source !== card.id && e.target !== card.id),
    }));
    setEditingCardId(null);
  };

  return (
    <Dialog.Root open={Boolean(card)} onOpenChange={(o) => !o && handleSave()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/55 backdrop-blur-xs z-50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[min(900px,96vw)] h-[min(640px,90dvh)] rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl flex flex-col overflow-hidden">
          <div className="px-3.5 md:px-5 py-3 border-b border-[var(--md-sys-color-outline-variant)] flex items-center justify-between gap-2">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="flex-1 min-w-0 bg-transparent text-sm md:text-base font-semibold outline-none"
            />
            <button
              type="button"
              onClick={() => toggleCardDigestion(card.id)}
              className={`px-3 py-1 rounded-full text-xs font-medium flex items-center gap-1.5 ${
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
              className="p-2 rounded-full text-red-400 hover:bg-red-500/15"
              title="删除卡片"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="p-2 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {card.kind === 'image' ? (
            <div className="flex-1 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--md-sys-color-outline-variant)] overflow-hidden">
              <div className="p-4 flex flex-col items-center justify-center gap-3 bg-black/20 overflow-auto">
                <input
                  ref={replaceImgRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      const res = await compressImageFile(f, f.name, 1400, 0.85);
                      setImgSrc(res.dataUrl);
                    } catch {
                      // ignore
                    }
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
                <button
                  type="button"
                  onClick={() => replaceImgRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)] border border-[var(--md-sys-color-outline-variant)]"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>更换图片</span>
                </button>
              </div>
              <div className="p-4 flex flex-col gap-2 overflow-y-auto">
                <div className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)]">
                  图片说明 / 笔记备注（支持 Markdown 与 $LaTeX$）
                </div>
                <textarea
                  value={imgCaption}
                  onChange={(e) => setImgCaption(e.target.value)}
                  className="flex-1 w-full p-3 rounded-2xl bg-[var(--md-sys-color-surface-container)] text-[13.5px] leading-relaxed outline-none resize-none"
                  placeholder="为这张图片写下要点说明、公式推导或批注..."
                />
              </div>
            </div>
          ) : (
            <div className="flex-1 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--md-sys-color-outline-variant)] overflow-hidden">
              <div className="p-4 flex flex-col overflow-y-auto">
                <div className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)] mb-2">
                  Markdown / LaTeX 编辑（TipTap）
                </div>
                <textarea
                  value={rawMd}
                  onChange={(e) => setRawMd(e.target.value)}
                  className="flex-1 w-full bg-transparent text-[13.5px] font-mono leading-relaxed outline-none resize-none"
                  placeholder="支持 Markdown、$行内公式$ 与 $$块级公式$$"
                />
                <div className="hidden">
                  <EditorContent editor={editor} />
                </div>
              </div>
              <div className="p-4 overflow-y-auto bg-[var(--md-sys-color-surface)]/55">
                <div className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)] mb-2">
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
              onClick={handleSave}
              className="px-4 py-1.5 rounded-full font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
            >
              完成并保存
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
