import type { SlideTextRange, SlideTextRun } from '../types/models';

export const fonts = {
  sans: ['黑体', '"Microsoft YaHei", "PingFang SC", sans-serif'],
  serif: ['宋体', 'SimSun, "Songti SC", serif'],
  kai: ['楷体', 'KaiTi, STKaiti, cursive'],
  mono: ['等宽', 'Consolas, monospace'],
};
export type Typography = { font?: keyof typeof fonts; size?: number };
interface Tag { raw: string; html: string }

/** Match pairs on the same line. Values never become arbitrary CSS. */
export function typographyTags(text: string, slide = false) {
  const tags = new Map<number, Tag>();
  if (!text.includes('[/font]') && !text.includes('[/size]')) return tags;
  const stack: { key: string; at: number; raw: string; html: string }[] = [];
  for (const m of text.matchAll(/```[\s\S]*?```|~~~[\s\S]*?~~~|\$\$[\s\S]*?\$\$|\n|`+[^`\n]*`+|\$[^$\n]+\$|\\\([^\n]*?\\\)|\\\[[\s\S]*?\\\]|\\.|(?:\[(font)=(sans|serif|kai|mono)\]|\[(size)=(\d{1,3})\]|\[\/(font|size)\])(?!\()/g)) {
    const [raw, font, name, size, number, close] = m;
    if (raw.includes('\n')) stack.length = 0;
    if (close) {
      const open = stack.at(-1);
      if (!open || open.key !== close) continue;
      stack.pop();
      tags.set(open.at, { raw: open.raw, html: open.html });
      tags.set(m.index, { raw, html: '</span>' });
    } else if (font || size) {
      if (size && (+number < 8 || +number > 200)) continue;
      const style = font ? 'font-family:' + fonts[name as keyof typeof fonts][1].replaceAll('"', '&quot;')
        : 'font-size:' + (slide ? 'calc(1em * ' + Number(number) + ' / var(--slide-base))' : Number(number) + 'px');
      stack.push({ key: font || size, at: m.index, raw,
        html: '<span data-md-type="' + raw + '" style="' + style + '">' });
    }
  }
  return tags;
}

export function stripTypography(text: string) {
  const tags = typographyTags(text);
  return tags.size ? text.replace(/\[\/?(?:font|size)(?:=\w+)?\]/g, (raw, at) => tags.has(at) ? '' : raw) : text;
}

export function renderTypography(text: string, slide = false) {
  const tags = typographyTags(text, slide);
  return tags.size ? text.replace(/\[\/?(?:font|size)(?:=\w+)?\]/g, (raw, at) => tags.get(at)?.html ?? raw) : text;
}

export function typographyEnvelope(text: string, range: SlideTextRange) {
  let { start, end } = range;
  const values: Typography = {};
  for (;;) {
    const tag = text.slice(Math.max(0, start - 14), start).match(/\[(font|size)=(sans|serif|kai|mono|\d{1,3})\]$/);
    if (!tag || !text.startsWith('[/' + tag[1] + ']', end)) break;
    if (tag[1] === 'font' && Object.hasOwn(fonts, tag[2])) values.font ??= tag[2] as keyof typeof fonts;
    else if (tag[1] === 'size' && +tag[2] >= 8 && +tag[2] <= 200) values.size ??= +tag[2];
    else break;
    start -= tag[0].length;
    end += tag[1].length + 3;
  }
  return { start, end, values };
}

/** Keep the selected words and unrelated legacy formatting at their UTF-16 offsets. */
export function setTypography(text: string, range: SlideTextRange, patch: Typography | null, runs: SlideTextRun[] = []) {
  const old = typographyEnvelope(text, range);
  const { font, size } = patch ? { ...old.values, ...patch } : {};
  const prefix = (font ? '[font=' + font + ']' : '') + (size ? '[size=' + size + ']' : '');
  const suffix = (size ? '[/size]' : '') + (font ? '[/font]' : '');
  const selected = text.slice(range.start, range.end) || '文字';
  const lines = selected.split('\n');
  const body = lines.map(line => line ? prefix + line + suffix : '').join('\n');
  const next = text.slice(0, old.start) + body + text.slice(old.end);
  const selectStart = old.start + (lines[0] ? prefix.length : 0);
  const selectEnd = old.start + body.length - (lines.at(-1) ? suffix.length : 0);
  const map = (pos: number, left: boolean) => {
    if (pos <= old.start && (pos < old.start || !left)) return pos;
    if (pos >= old.end && (pos > old.end || left)) return pos + next.length - text.length;
    if (pos <= range.start) return selectStart;
    if (pos >= range.end) return selectEnd;
    return selectStart + pos - range.start;
  };
  return { text: next, selectStart, selectEnd,
    runs: runs.map(r => ({ ...r, start: map(r.start, true), end: map(r.end, false) })).filter(r => r.start < r.end) };
}
