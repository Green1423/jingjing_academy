import type { SlideBlock, SlideBlockStyle, SlideDeck, SlideFrame, SlideTone } from '../types/models';

import { arrangeLayers, remapLayerGroups } from './slideLayers.ts';
import { stripTypography } from './markdownTypography.ts';
import { withSlideText } from './slideText.ts';

export const boxPresets = [
  { label: '纯文字', style: { rounded: false, border: false, fill: false } },
  { label: '方角描边', style: { rounded: false, border: true, fill: false } },
  { label: '圆角描边', style: { rounded: true, border: true, fill: false } },
  { label: '主题卡片', style: { rounded: true, border: true, fill: true } },
  { label: '蓝色提示', style: { rounded: false, border: false, fill: true, tone: 'cobalt' } },
  { label: '琥珀要点', style: { rounded: true, border: true, fill: true, tone: 'amber' } },
  { label: '翠绿结论', style: { rounded: true, border: false, fill: true, tone: 'emerald' } },
  { label: '警示易错', style: { rounded: false, border: true, fill: true, tone: 'rose' } },
] satisfies { label: string; style: SlideBlockStyle }[];

/** Lazily expose legacy callouts through the text editor. Opening a deck never rewrites it. */
export function asTextBlock(block: SlideBlock): SlideBlock {
  const c = block.content;
  if (c.kind !== 'callout') return block;
  const tone = (['amber', 'emerald', 'cobalt', 'rose'] as SlideTone[]).find(t => t === c.tone) ?? 'amber';
  return { ...block, style: { tone, ...block.style },
    content: { kind: 'text', markdown: (c.title ? '### ' + c.title + '\n\n' : '') + c.body } };
}

export type Arrange = 'front' | 'back' | 'forward' | 'backward' | 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';
export function arrangeBlocks(blocks: SlideBlock[], id: string, order: Arrange): SlideBlock[] {
  const i = blocks.findIndex(b => b.id === id);
  if (i < 0) return blocks;
  const block = blocks[i];
  const next = blocks.slice();
  if (order === 'front' || order === 'back' || order === 'forward' || order === 'backward') {
    return arrangeLayers(blocks, new Set([id]), order);
  } else {
    const x = 1920 - block.width;
    const y = 1080 - block.height;
    const pos = { left: { x: 72 }, right: { x: Math.max(0, x - 72) }, center: { x: Math.round(x / 2) },
      top: { y: 48 }, bottom: { y: Math.max(0, y - 48) }, middle: { y: Math.round(y / 2) } };
    next[i] = { ...block, ...pos[order as keyof typeof pos] };
  }
  return next;
}

export type TextAction = 'upper' | 'lower' | 'bullet' | 'number' | 'bold' | 'italic' | 'underline' | 'strike' | 'mark' | 'clear';
export function formatMarkdown(text: string, action: TextAction) {
  if (action === 'upper' || action === 'lower') {
    // Keep math, code and link destinations case-sensitive.
    return text.replace(/(```[\s\S]*?```|`[^`]*`|\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\]\([^)]+\)|\[\/?(?:font|size)(?:=\w+)?\]|\[\/?(?:ink|highlight)(?:=(?:amber|cobalt|emerald|rose))?\])|[a-zA-Z]+/g,
      (word, literal) => literal ? word : action === 'upper' ? word.toUpperCase() : word.toLowerCase());
  }
  const lines = text.split('\n');
  if (action === 'bullet' || action === 'number') {
    const test = action === 'bullet' ? /^\s*[-*] / : /^\s*\d+\. /;
    const remove = lines.every(l => !l.trim() || test.test(l));
    let n = 0;
    return lines.map(l => {
      if (!l.trim()) return l;
      const body = l.replace(/^\s*(?:[-*]|\d+\.) /, '');
      return (remove ? '' : action === 'bullet' ? '- ' : ++n + '. ') + body;
    }).join('\n');
  }
  if (action === 'clear') {
    return stripTypography(text).replace(/(```[\s\S]*?```|`[^`]*`|\$\$[\s\S]*?\$\$|\$[^$\n]+\$)|(?<![a-zA-Z0-9*])\*\*(?!\s)(.+?)(?<!\s)\*\*|(~~|\+\+|==|(?<!\*)\*(?!\*))(?!\s)(.+?)(?<!\s)\3/g,
      (_, literal, strong, _token, body) => literal ?? strong ?? body)
      .replace(/\[(ink|highlight)=(?:amber|cobalt|emerald|rose)\](.+?)\[\/\1\]/g, '$2');
  }
  const marker = { bold: '**', italic: '*', underline: '++', strike: '~~', mark: '==' }[action];
  return lines.map(l => {
    if (!l.trim()) return l;
    const wrapped = l.length > marker.length * 2 && l.startsWith(marker) && l.endsWith(marker)
      && (marker !== '*' || !l.startsWith('**') || l.startsWith('***'));
    return wrapped ? l.slice(marker.length, -marker.length) : marker + l + marker;
  }).join('\n');
}

export interface SlideMatch { frame: number; block: string | null; field: string; start: number; value: string }
/** Use the same traversal for finding and replacing. Never scan image sources or ids. */
export function searchSlides(deck: SlideDeck, term: string, replacement?: string, only?: number) {
  const matches: SlideMatch[] = [];
  if (!term) return { deck, matches };
  const frames = deck.frames.map((f, frame) => {
    let changed = false;
    const visit = (value: string, field: string, block: string | null = null) => {
      let result = '', cursor = 0;
      for (let start = value.indexOf(term); start >= 0; start = value.indexOf(term, start + term.length)) {
        const i = matches.push({ frame, block, field, start, value }) - 1;
        if (replacement === undefined || (only !== undefined && only !== i)) continue;
        result += value.slice(cursor, start) + replacement;
        cursor = start + term.length;
        changed = true;
      }
      return cursor ? result + value.slice(cursor) : value;
    };
    const title = visit(f.title, '页标题');
    const blocks = f.blocks.map(b => {
      if (b.locked || b.hidden) return b;
      const c = b.content;
      switch (c.kind) {
        case 'text': return b.style?.pageNumber ? b : withSlideText(b, visit(c.markdown, '文字', b.id));
        case 'callout': return { ...b, content: { ...c, title: visit(c.title, '标题', b.id), body: visit(c.body, '正文', b.id) } };
        case 'image': return c.caption ? { ...b, content: { ...c, caption: visit(c.caption, '图片说明', b.id) } } : b;
        case 'table': {
          const cell = (s: string) => visit(s, '表格', b.id);
          return { ...b, content: { ...c, headers: c.headers.map(cell), rows: c.rows.map(row => row.map(cell)) } };
        }
      }
    });
    return changed ? { ...f, title, blocks } : f;
  });
  return { deck: replacement === undefined ? deck : { ...deck, frames }, matches };
}

export function pasteSlideBlocks(frame: SlideFrame, copies: SlideBlock[], sources: SlideBlock[], cues: NonNullable<SlideFrame['animations']>, existing: NonNullable<SlideFrame['animations']>): SlideFrame {
  const ids = new Map(sources.map((source, i) => [source.id, copies[i].id]));
  const added = cues.map(cue => {
    const a = { ...cue, blockId: ids.get(cue.blockId)! };
    if (a.sourceId && ids.has(a.sourceId)) a.sourceId = ids.get(a.sourceId);
    else if (a.trigger === 'object' && !frame.blocks.some(b => b.id === a.sourceId)) {
      a.trigger = 'click';
      delete a.sourceId;
    }
    return a;
  });
  return { ...frame, blocks: [...frame.blocks, ...remapLayerGroups(copies)],
    animations: frame.animations || added.length ? [...existing, ...added] : undefined };
}
