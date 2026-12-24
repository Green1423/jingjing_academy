import type { SlideBlock, SlideTextFormat, SlideTextRange, SlideTextRun } from '../types/models';

export function paragraphRange(markdown: string, range: SlideTextRange) {
  const end = markdown.indexOf('\n', range.end - 1);
  return { start: markdown.lastIndexOf('\n', range.start - 1) + 1, end: end < 0 ? markdown.length : end };
}

function attributes(run?: SlideTextRun): SlideTextFormat {
  if (!run) return {};
  const { start: _start, end: _end, ...format } = run;
  return format;
}

export function formatAt(runs: SlideTextRun[] = [], offset: number) {
  return attributes(runs.find(r => r.start <= offset && r.end > offset));
}

/** Split only at style boundaries. Adjacent equal runs are coalesced after a toggle. */
export function patchRuns(runs: SlideTextRun[] = [], range: SlideTextRange, patch: SlideTextFormat | null) {
  const bounds = [...new Set([range.start, range.end, ...runs.flatMap(r => [r.start, r.end])])].sort((a,b) => a-b);
  const result: SlideTextRun[] = [];
  let index = 0;
  for (let i = 1; i < bounds.length; i++) {
    const start = bounds[i-1], end = bounds[i];
    while (index < runs.length && runs[index].end <= start) index++;
    let style = attributes(runs[index]?.start <= start ? runs[index] : undefined);
    if (start >= range.start && end <= range.end) {
      // Clearing a word must not change the alignment of the rest of its paragraph.
      style = patch ? { ...style, ...patch } : { align: style.align, indent: style.indent };
    }
    const keys = Object.keys(style) as (keyof SlideTextFormat)[];
    for (const key of keys) if (style[key] === undefined) delete style[key];
    if (!Object.keys(style).length) continue;
    const prev = result.at(-1);
    if (prev?.end === start && Object.keys(prev).length === Object.keys(style).length + 2 &&
      Object.keys(style).every(key => prev[key as keyof SlideTextFormat] === style[key as keyof SlideTextFormat])) prev.end = end;
    else result.push({ start, end, ...style });
  }
  return result;
}

/** Rebase spans when the source editor, lists or search change the text. */
export function rebaseRuns(runs: SlideTextRun[], before: string, after: string): SlideTextRun[] {
  if (!runs.length || before.length === after.length) return runs;
  // Numbering several paragraphs inserts a separate prefix on each line.
  // Map both endpoints per line instead of treating the middle lines as deleted.
  const oldLines = before.split('\n'), newLines = after.split('\n');
  if (oldLines.length > 1 && oldLines.length === newLines.length) {
    let from = 0, to = 0, index = 0;
    const result: SlideTextRun[] = [];
    for (let i = 0; i < oldLines.length; i++) {
      const end = from + oldLines[i].length;
      const line: SlideTextRun[] = [];
      while (index < runs.length && runs[index].end <= from) index++;
      for (let j = index; j < runs.length && runs[j].start < end; j++) {
        const r = runs[j];
        line.push({ ...r, start: Math.max(0, r.start - from), end: Math.min(end, r.end) - from });
      }
      for (const run of rebaseRuns(line, oldLines[i], newLines[i])) {
        result.push({ ...run, start: to + run.start, end: to + run.end });
      }
      from = end + 1;
      to += newLines[i].length + 1;
    }
    return result;
  }
  let left = 0, tail = 0;
  const max = Math.min(before.length, after.length);
  while (left < max && before[left] === after[left]) left++;
  while (tail < max - left && before.at(-1-tail) === after.at(-1-tail)) tail++;
  const right = before.length - tail;
  const delta = after.length - before.length;
  return runs.map(run => {
    if (run.end <= left) return run;
    if (run.start >= right) return { ...run, start: run.start + delta, end: run.end + delta };
    const start = run.start <= left ? run.start : right + delta;
    const end = run.end >= right ? run.end + delta : left;
    return { ...run, start, end };
  }).filter(r => r.start < r.end);
}

export function withSlideText(block: SlideBlock, markdown: string): SlideBlock {
  const previous = block.content.kind === 'text' ? block.content.markdown : '';
  const runs = block.style?.runs;
  return { ...block, content: { kind: 'text', markdown },
    ...(runs?.length ? { style: { ...block.style, runs: rebaseRuns(runs, previous, markdown) } } : {}) };
}

/** A whole-box command overrides that same property in previously formatted words. */
export function clearRunOverrides(block: SlideBlock, keys: string[]) {
  const runs = block.style?.runs;
  if (!runs?.length || block.content.kind !== 'text' || !runs.some(run => keys.some(k => k in run))) return block.style;
  const patch = Object.fromEntries(keys.map(k => [k, undefined]));
  const next = patchRuns(runs, { start: 0, end: block.content.markdown.length }, patch);
  return { ...block.style, runs: next.length ? next : undefined };
}

export function selectInRect(blocks: SlideBlock[], x1: number, y1: number, x2: number, y2: number) {
  return blocks.filter(b => b.x < Math.max(x1,x2) && b.x + b.width > Math.min(x1,x2)
    && b.y < Math.max(y1,y2) && b.y + b.height > Math.min(y1,y2)).map(b => b.id);
}
