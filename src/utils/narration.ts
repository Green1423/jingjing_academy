/**
 * Narration helpers for the companion speech bubble.
 *
 * The bubble is authoritative only from tool arguments (`stage_point_and_say.bubble`
 * / `commit_step.bubble`). Assistant prose is shown in the conversation but never
 * parsed into narration, so lead-ins such as "我先查看资料…" cannot overwrite it.
 */

import type { CompanionPose, FocusState, NarrationBeat } from '@/types/models';

/** Normalize persisted/live focus into ordered authoritative narration beats. */
export function narrationBeatsFromFocus(
  focus?: Pick<FocusState, 'targetCardId' | 'pose' | 'bubble' | 'narrationBeats' | 'ttsBubble' | 'ttsBubbleSignature'> | null,
  fallback?: NarrationBeat | null,
): NarrationBeat[] {
  const saved = (focus?.narrationBeats ?? [])
    .map((beat) => ({
      targetCardId: beat.targetCardId ?? null,
      pose: beat.pose ?? 'explaining',
      bubble: stripCompanionTags(beat.bubble).trim(),
      ...(beat.ttsScript ? { ttsScript: beat.ttsScript } : {}),
      ...(beat.ttsScriptSignature ? { ttsScriptSignature: beat.ttsScriptSignature } : {}),
    }))
    .filter((beat) => beat.bubble.length > 0);
  if (saved.length > 0) return saved;
  const bubble = stripCompanionTags(focus?.bubble ?? fallback?.bubble ?? '').trim();
  if (!bubble) return [];
  return [
    {
      targetCardId: focus?.targetCardId ?? fallback?.targetCardId ?? null,
      pose: (focus?.pose ?? fallback?.pose ?? 'explaining') as CompanionPose,
      bubble,
      ...(focus?.ttsBubble ? { ttsScript: focus.ttsBubble } : {}),
      ...(focus?.ttsBubbleSignature ? { ttsScriptSignature: focus.ttsBubbleSignature } : {}),
    },
  ];
}

/**
 * Defensive companion to the Rust target resolver for live/replayed snapshots:
 * a Step that introduced several cards must never attach every beat to the
 * same new card. Repeated, missing, or unknown targets are moved to the next
 * unrevealed new card in narration order. Beats explicitly pointing at a card
 * from an earlier Step remain untouched.
 */
export function alignNarrationBeatTargets(
  beats: readonly NarrationBeat[],
  newCardIds: readonly string[],
  existingCardIds: readonly string[] = [],
): NarrationBeat[] {
  if (beats.length === 0 || newCardIds.length === 0) return beats.map((beat) => ({ ...beat }));
  const targetedNew: string[] = [];
  const existing = new Set(existingCardIds);
  return beats.map((beat) => {
    const requested = beat.targetCardId ?? null;
    const isNew = Boolean(requested && newCardIds.includes(requested));
    const alreadyUsed = Boolean(requested && targetedNew.includes(requested));
    const exists = Boolean(requested && existing.has(requested));
    const needsCard = !requested || (!isNew && !exists) || (isNew && alreadyUsed);
    const resolved = needsCard
      ? newCardIds.find((id) => !targetedNew.includes(id)) ?? requested
      : requested;
    if (resolved && newCardIds.includes(resolved) && !targetedNew.includes(resolved)) {
      targetedNew.push(resolved);
    }
    return { ...beat, targetCardId: resolved ?? null };
  });
}

/** Stable source key for the complete visible read-script across its beats. */
export function narrationBeatsSource(beats: readonly NarrationBeat[]): string {
  return beats
    .map((beat) => stripCompanionTags(beat.bubble).trim())
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Visible-page anchor identity. Cached read-script pages are reusable only when
 * both text AND the ordered targetCardIds match; identical narration reused in
 * another Step must never drag the whale back to the previous Step's card.
 */
export function narrationTargetSignature(
  pages: readonly { targetCardId?: string | null }[],
): string {
  return JSON.stringify(pages.map((page) => page.targetCardId ?? null));
}

const NARRATION_META_PREFIXES = [
  'step ',
  '已提交',
  '落笔：',
  '落笔:',
  '等待用户',
  '等待学习者',
  '请点击下一步',
  '本步已',
  '继续下一步',
  '我已调用',
  '已调用',
  '我将调用',
  '现在调用',
  '接下来调用',
  '已更新画布',
  '已高亮路径',
  '已更新角色焦点',
  '已为你创建卡片',
  '已更新画布卡片',
  '已拉起',
  '已生成图片',
  '请看渲染图',
  '我先查看',
  '我先确认',
  '我先读取',
  '我先阅读',
  '我先检查',
  '我先打开',
  '我先梳理',
  '我先看看',
  '让我先',
  '我已读完',
  '我已查看',
  '我已阅读',
  '我已确认',
  '我已检查',
  '我已读取',
  '已读完',
  '已查看完',
  '好的，我先',
  '好的,我先',
  '收到，我先',
  '收到,我先',
  '接下来我先',
  '现在我先',
];

const NARRATION_META_PHRASES = [
  '已调用工具',
  '工具调用',
  '工具返回',
  '已生成图片',
  '请看渲染图',
  '当前笔记本的学习进度',
  '完整目录与正文结构',
];

const MIN_NARRATION_CHARS = 12;
const MAX_NARRATION_CHARS = 1200;

/** True for process/status narration or tool meta-chatter, not real teaching content. */
function isMetaNarrationText(text: string | null | undefined): boolean {
  const trimmed = (text ?? '').trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  if (NARRATION_META_PREFIXES.some((prefix) => lower.startsWith(prefix) || trimmed.startsWith(prefix))) {
    return true;
  }
  return NARRATION_META_PHRASES.some((phrase) => trimmed.includes(phrase));
}

/** A usable tool-provided bubble: meaningful length and not a preface/status report. */
function isValidToolNarration(text: string | null | undefined): text is string {
  const trimmed = (text ?? '').trim();
  const length = Array.from(trimmed).length;
  return (
    length >= MIN_NARRATION_CHARS &&
    length <= MAX_NARRATION_CHARS &&
    !isMetaNarrationText(trimmed)
  );
}

/**
 * Pick narration from tool-provided bubble values only.
 * The newest valid tool bubble wins (it reflects the current step/focus); existing
 * is retained only when the new value is missing/meta. Assistant prose must never
 * be passed here.
 */
export function pickToolNarration(
  existing: string | null | undefined,
  incoming?: string | null,
): string | null {
  const next = (incoming ?? '').trim();
  if (isValidToolNarration(next)) return next;
  const previous = (existing ?? '').trim();
  if (isValidToolNarration(previous)) return previous;
  return null;
}

/**
 * Convert a small whitelist of inline formatting tags from model narration into
 * Markdown understood by InlineMath/MathMarkdown, and strip every other tag. No
 * raw HTML from the model is ever injected into the DOM.
 */
export function normalizeCompanionRichText(text: string): string {
  return (text ?? '')
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\s*\/?\s*(b|strong)(?:\s[^<>]*)?\s*>/gi, '**')
    .replace(/<\s*\/?\s*(i|em)(?:\s[^<>]*)?\s*>/gi, '*')
    .replace(/<\s*\/?\s*code(?:\s[^<>]*)?\s*>/gi, '`')
    .replace(/<\/?\s*[a-zA-Z][a-zA-Z0-9-]*(?:\s[^<>]*)?\s*\/?>/g, '')
    .replace(/\*\*\s*\*\*/g, '')
    .replace(/`\s*`/g, '');
}

/** Strip all markup for speech/TTS and plain-text citations. Preserves math `<`. */
export function stripCompanionTags(text: string | null | undefined): string {
  return (text ?? '')
    .replace(/<\s*br\s*\/?\s*>/gi, ' ')
    .replace(/<\/?\s*[a-zA-Z][a-zA-Z0-9-]*(?:\s[^<>]*)?\s*\/?>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/** Slide sentence numbers are 1-based. Leave math, decimals and quoted endings intact. */
export function slideSentences(text?: string | null): string[] {
  const source = (text ?? '').trim();
  const result: string[] = [];
  const tokens = /\$\$[\s\S]*?\$\$|\$(?:\\.|[^$\n])+\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|`[^`\n]+`|(?:[。！？!?]+|\.{1,}(?=\s|$|["”’])|…{2,})[”’」』）)"']*|\r?\n/g;
  let start = 0;
  for (const match of source.matchAll(tokens)) {
    if (!/^[。！？!?.…\r\n]/.test(match[0])) continue;
    const end = match.index + match[0].length;
    const sentence = source.slice(start, end).trim();
    if (sentence) result.push(sentence);
    start = end;
  }
  if (source.slice(start).trim()) result.push(source.slice(start).trim());
  return result;
}

/** Locate an original display page in the script, including repeated and split sentences. */
export function slideSentenceAt(sentences: string[], pages: string[], page: number): number {
  if (!pages[page]) return 0;
  const plain = (s: string) => stripCompanionTags(normalizeCompanionRichText(s)).replace(/\s/g, '');
  const parts = sentences.map(plain);
  const script = parts.join('');
  let cursor = 0;
  for (let i = 0; i <= page; i++) {
    const part = plain(pages[i]);
    const index = part ? script.indexOf(part, cursor) : -1;
    if (i === page) {
      if (index === -1) return 0;
      let end = 0;
      return parts.findIndex(s => (end += s.length) > index) + 1;
    }
    if (index >= 0) cursor = index + part.length;
  }
  return 0;
}

/**
 * Split a long explanation into readable narration pages / TTS requests.
 *
 * Breaks prefer sentence punctuation, keep math (`$…$`, `$$…$$`) and Markdown bold
 * balanced, and bound each page so the companion bubble can show one short page at
 * a time without a vertical scrollbar. Long formulas stay intact; if a single
 * unbalanced span exceeds the hard limit we still cut at a safe point.
 */
export function splitNarrationSegments(text: string | null | undefined, maxChars = 72, bySentence = false): string[] {
  if (bySentence) return slideSentences(text).flatMap(s => splitNarrationSegments(s, maxChars));
  const source = (text ?? '').trim();
  if (!source) return [];
  const limit = Math.max(24, maxChars);
  const softLimit = Math.max(16, Math.floor(limit * 0.55));
  const pieces: string[] = [];
  let start = 0;
  let index = 0;
  let shown = 0;
  let inlineMath = false;
  let blockMath = false;
  let bold = false;

  const pushPiece = (end: number) => {
    const piece = source.slice(start, end).trim();
    if (piece) pieces.push(piece);
    start = end;
    shown = 0;
  };

  while (index < source.length) {
    const ch = source[index];
    if (ch === '$') {
      if (source[index + 1] === '$') {
        blockMath = !blockMath;
        index += 2;
      } else {
        if (!blockMath) inlineMath = !inlineMath;
        index += 1;
      }
      shown += 1;
      continue;
    }
    if (!inlineMath && !blockMath && ch === '*' && source[index + 1] === '*') {
      bold = !bold;
      index += 2;
      shown += 1;
      continue;
    }
    shown += 1;
    index += 1;
    const insideMath = inlineMath || blockMath;
    const softBoundary =
      !insideMath &&
      !bold &&
      /[。！？!?；;，,：:\n]/.test(ch) &&
      shown >= softLimit;
    if (softBoundary || (!insideMath && !bold && shown >= limit) || shown >= limit * 2) {
      pushPiece(index);
      bold = false;
    }
  }
  if (start < source.length) pushPiece(source.length);
  return pieces;
}
