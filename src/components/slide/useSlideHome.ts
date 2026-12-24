import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { setTypography, typographyEnvelope, type Typography } from '@/utils/markdownTypography';
import type { CanvasDocument, SlideAnimation, SlideBlock, SlideBlockStyle, SlideDeck, SlideShape, SlideTextFormat, SlideTextRange, SlideTone } from '@/types/models';
import { arrangeLayers } from '@/utils/slideLayers';
import { frameAnimations } from '@/utils/slideAnimations';
import { arrangeBlocks, asTextBlock, formatMarkdown, pasteSlideBlocks, type Arrange, type TextAction } from '@/utils/slideHome';
import { clearRunOverrides, formatAt, paragraphRange, patchRuns, rebaseRuns, withSlideText } from '@/utils/slideText';
import { restoreTextSelection } from './slideTextDom';
import { cloneSlideBlock, createSlideBlock, createSlideFrame } from './slideDeckFactory';
import type { UpdateActiveFrameBlocks } from './slideEditorTypes';
import { slideMarkdownHasDiagram } from './slideDiagramMarkdown';

interface Options {
  deck: SlideDeck;
  index: number;
  selected: SlideBlock | null;
  selectedIds: Set<string>;
  selectMany: (ids: string[]) => void;
  select: (id: string | null) => void;
  edit: UpdateActiveFrameBlocks;
  mutate: (fn: (d: CanvasDocument) => CanvasDocument) => void;
  openEditor: () => void;
}

interface Clipboard { blocks: SlideBlock[]; cues: SlideAnimation[] }
function editable(b: SlideBlock) {
  return b.content.kind === 'callout' || (b.content.kind === 'text' && !slideMarkdownHasDiagram(b.content.markdown));
}

export function useSlideHome({ deck, index, selected, selectedIds, selectMany, select, edit, mutate, openEditor }: Options) {
  const frame = deck.frames[index];
  const [clipboard, setClipboard] = useState<Clipboard>();
  const [searchOpen, setSearchOpen] = useState(false);
  const editor = useRef<HTMLTextAreaElement>(null);
  const [selection, setSelection] = useState<{ root: HTMLElement; id: string; source: string; span: SlideTextRange }>();
  const target = selected && editable(selected) ? selected : frame?.blocks.find(b => selectedIds.has(b.id) && editable(b));
  const block = target && asTextBlock(target);
  const md = block?.content.kind === 'text' ? block.content.markdown : '';
  const active = selection && selection.id === block?.id && selection.source === md &&
    selection.root.isConnected ? selection : undefined;
  const local = active ? { ...typographyEnvelope(md, active.span).values, ...formatAt(block?.style?.runs, active.span.start) } : {};
  const style = { ...block?.style, ...local };
  const size = local.size ?? Math.round(25 * (block?.fontScale ?? 1));
  useEffect(() => { setSearchOpen(false); }, [deck.id]);
  useLayoutEffect(() => {
    if (active) restoreTextSelection(active.root, md, active.span);
    else if (selection) setSelection(undefined);
  }, [active, selection, md, block?.style?.runs]);

  const clearTextRange = () => {
    if (selection?.root.contains(window.getSelection()?.anchorNode ?? null)) window.getSelection()?.removeAllRanges();
    setSelection(undefined);
  };
  const reset = () => {
    clearTextRange();
    editor.current?.setSelectionRange(0,0);
  };
  const onPick = (id: string | null) => { reset(); select(id); };
  const pickMany = (ids: string[]) => { reset(); selectMany(ids); };
  const selectText = (root: HTMLElement, id: string, source: string, span: SlideTextRange) => {
    select(id);
    setSelection({ root, id, source, span });
  };
  const change = (fn: (b: SlideBlock) => SlideBlock) => {
    if (block) edit(bs => bs.map(b => selectedIds.has(b.id) && editable(b) ? fn(asTextBlock(b)) : b));
  };
  // A range belongs to a single text box, even when its group is selected.
  const changeRange = (fn: (b: SlideBlock) => SlideBlock) => {
    if (block) edit(bs => bs.map(b => b.id === block.id ? fn(asTextBlock(b)) : b));
  };
  const textareaRange = () => {
    const el = editor.current;
    if (selected?.id === block?.id && el && el.value === md && el.selectionEnd > el.selectionStart) {
      return { start: el.selectionStart, end: el.selectionEnd };
    }
  };
  const applyRange = (span: SlideTextRange, attrs: SlideTextFormat | null) => {
    const runs = patchRuns(block?.style?.runs, span, attrs);
    changeRange(b => ({ ...b, style: { ...b.style, runs: runs.length ? runs : undefined } }));
  };
  const setType = (span: SlideTextRange, attrs: Typography | null) => {
    const text = md.slice(span.start, span.end);
    // Crossing a Markdown boundary, a code span or multiple paragraphs requires the existing non-destructive ranges.
    if (!text || /\n|\[\/?(?:font|size)[=\]]/.test(text) || (md.slice(0, span.start).match(/`/g)?.length ?? 0) % 2) {
      applyRange(span, attrs);
      return;
    }
    const cleared = patchRuns(block?.style?.runs, span, attrs ? { ...('font' in attrs ? {font: undefined} : {}),
      ...('size' in attrs ? {size: undefined} : {}) } : null);
    const result = setTypography(md, span, attrs, cleared);
    changeRange(b => ({ ...b, content: { kind: 'text', markdown: result.text },
      style: { ...b.style, runs: result.runs.length ? result.runs : undefined } }));
    if (active) setSelection({ ...active, source: result.text, span: { start: result.selectStart, end: result.selectEnd } });
    else requestAnimationFrame(() => {
      if (editor.current?.value === result.text) editor.current.setSelectionRange(result.selectStart, result.selectEnd);
    });
  };
  const patch = (attrs: SlideBlockStyle) => {
    const span = active?.span ?? textareaRange();
    if (span && attrs.font) { setType(span, {font: attrs.font}); return; }
    if (span && Object.keys(attrs).every(k => ['align','indent','shadow','font','ink','highlight','bold','italic','underline','strike'].includes(k))) {
      applyRange(attrs.align || attrs.indent !== undefined ? paragraphRange(md, span) : span, attrs);
      return;
    }
    change(b => ({ ...b, style: { ...clearRunOverrides(b, Object.keys(attrs)), ...attrs } }));
  };
  const replaceText = (span: SlideTextRange, part: string) => {
    const source = md.slice(0, span.start) + part + md.slice(span.end);
    if (source === md) return;
    changeRange(b => withSlideText(b, source));
    const end = span.start + part.length;
    if (active) {
      const mapped = rebaseRuns([active.span], md, source);
      setSelection({ ...active, source, span: { start: mapped[0]?.start ?? span.start, end: mapped.at(-1)?.end ?? end } });
    } else {
      const el = editor.current;
      if (el) requestAnimationFrame(() => {
        if (el.isConnected && el.value === source) el.setSelectionRange(span.start, end);
      });
    }
  };
  const format = (action: TextAction) => {
    if (!block) return;
    const span = active?.span ?? textareaRange();
    if (active || !span) {
      if (action === 'bold' || action === 'italic' || action === 'underline' || action === 'strike') {
        patch({ [action]: !style[action] });
        return;
      }
      if (action === 'clear') {
        if (active) setType(active.span, null);
        else change(b => {
          const { shape, rounded, border, fill, tone, pageNumber } = b.style ?? {};
          return { ...b, fontScale: 1, style: { shape, rounded, border, fill, tone, pageNumber },
            content: { kind: 'text', markdown: formatMarkdown(b.content.kind === 'text' ? b.content.markdown : '', 'clear') } };
        });
        return;
      }
    }
    if (!span) {
      change(b => b.content.kind === 'text' ? withSlideText(b, formatMarkdown(b.content.markdown, action)) : b);
      return;
    }
    const range = action === 'bullet' || action === 'number' ? paragraphRange(md, span) : span;
    replaceText(range, formatMarkdown(md.slice(range.start, range.end), action));
  };
  const color = (field: 'tone' | 'ink' | 'highlight', tone?: SlideTone) => {
    const range = textareaRange();
    if (active || field === 'tone' || !range) {
      patch({ [field]: tone });
      return;
    }
    const part = md.slice(range.start, range.end).split('\n').map(line => {
      const previous = line.match(/^\[(ink|highlight)=(amber|cobalt|emerald|rose)\](.+)\[\/\1\]$/);
      const plain = previous?.[1] === field ? previous[3] : line;
      return tone && plain ? '[' + field + '=' + tone + ']' + plain + '[/' + field + ']' : plain;
    }).join('\n');
    replaceText(range, part);
  };
  const insert = (newBlock: SlideBlock) => {
    if (frame) edit(bs => [...bs, newBlock]);
    else {
      const first = { ...createSlideFrame(0), blocks: [newBlock] };
      mutate(d => ({ ...d, slideDeck: { ...d.slideDeck, frames: [first] } }));
    }
    onPick(newBlock.id);
    openEditor();
  };
  const shape = (key: SlideShape) => insert({
    ...createSlideBlock('text', frame?.blocks.length ?? 0),
    width: 420, height: 240, content: { kind: 'text', markdown: '' },
    style: { shape: key, align: 'center', tone: 'cobalt', fill: true, border: true },
  });
  const remove = () => {
    if (!selected) return;
    edit(bs => bs.filter(b => !selectedIds.has(b.id)));
    onPick(null);
  };
  const snapshot = () => ({
    blocks: frame.blocks.filter(b => selectedIds.has(b.id)),
    cues: frameAnimations(frame).filter(a => selectedIds.has(a.blockId)),
  });
  const copy = (cut = false) => {
    if (!selected) return;
    setClipboard(structuredClone(snapshot()));
    if (cut) remove();
  };
  const paste = (data = clipboard) => {
    if (!data || !frame) return;
    const next = data.blocks.map(cloneSlideBlock);
    mutate(d => ({ ...d, slideDeck: { ...d.slideDeck,
      frames: d.slideDeck.frames.map((f, i) => i !== index ? f :
        pasteSlideBlocks(f, next, data.blocks, data.cues, frameAnimations(f))) } }));
    pickMany(next.map(b => b.id));
  };
  return {
    count: frame?.blocks.length ?? 0,
    number: index + 1,
    selected: !!selected, selectedIds, selectMany: pickMany, selectText, clearTextRange, hasRange: !!active,
    canPaste: !!clipboard && !!frame, hasFrame: !!frame, remove, duplicate: () => paste(snapshot()),
    editor, insert, color, isText: !!block, style, size, patch, format, shape, copy, paste: () => paste(), onPick, searchOpen, setSearchOpen,
    setSize: (n: number) => {
      if (!Number.isFinite(n)) return;
      const size = Math.min(200, Math.max(8, Math.round(n)));
      const span = active?.span ?? textareaRange();
      if (span) setType(span, { size });
      else change(b => ({ ...b, style: clearRunOverrides(b, ['size']), fontScale: size / 25 }));
    },
    setLayers: (ids: ReadonlySet<string>, patch: Partial<Pick<SlideBlock, 'hidden' | 'locked' | 'groupId'>>) => {
      edit(bs => bs.map(b => ids.has(b.id) ? { ...b, ...patch } : b));
      if ((patch.hidden || patch.locked) && [...ids].some(id => selectedIds.has(id))) onPick(null);
    },
    arrange: (order: Arrange) => {
      if (!selected) return;
      edit(bs => {
        if (order === 'front' || order === 'back' || order === 'forward' || order === 'backward') {
          return arrangeLayers(bs, selectedIds, order);
        }
        const ids = bs.filter(b => selectedIds.has(b.id)).map(b => b.id);
        return ids.reduce((result, id) => arrangeBlocks(result, id, order), bs);
      });
    },
  };
}

export type SlideHome = ReturnType<typeof useSlideHome>;
