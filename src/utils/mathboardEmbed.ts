/**
 * Embeddable ```mathboard fence support for Markdown surfaces.
 *
 * A fence body is pretty-printed JSON for a `MathBoardSpec`. Renderers use
 * `isMathBoardFence` + `mathboardPlaceholderHtml` to swap the code block for
 * a lightweight placeholder; `hydrateMathBoardBlocks` then lazily loads React
 * + the JSXGraph-backed MathBoardCanvas and mounts a read-only board in place.
 *
 * Keep this module light: it is imported by MathMarkdown / MarkdownNotePreview
 * (main bundle). Only the dynamic imports inside hydration may pull JSXGraph.
 */
import { createElement } from 'react';
import type { MathBoardSpec } from '@/types/mathboard';
import { normalizeMathBoard } from '@/utils/mathboard/spec';
import { escapeHtml } from '@/utils/html';
import {
  MAX_FENCE_SOURCE_BYTES,
  fenceQuotaOverflowHtml,
  fenceSourceBytes,
  safeEncodeFenceSource,
} from '@/utils/markdownFences';

const MAX_MATHBOARDS_PER_VIEW = 24;

export interface MathBoardFenceParseResult {
  spec?: MathBoardSpec;
  error?: string;
}

/** `true` when a fence info string starts with `mathboard` (case-insensitive, extra tokens ignored). */
export function isMathBoardFence(info: string): boolean {
  const language = (info ?? '').trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  return language === 'mathboard';
}

/**
 * Parse + minimally validate a mathboard fence body. Never throws: malformed
 * JSON / missing structural fields come back as `{ error }`. Objects are
 * normalized/sanitized by the shared spec helper before reaching JSXGraph.
 */
export function parseMathBoardFence(source: string): MathBoardFenceParseResult {
  const text = (source ?? '').replace(/^\uFEFF/, '').trim();
  if (!text) return { error: '数学画板内容为空' };

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return { error: `JSON 解析失败：${error instanceof Error ? error.message : String(error)}` };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: '数学画板数据格式无效' };
  }

  const record = raw as Record<string, unknown>;
  if (record.version !== 1) {
    return { error: '仅支持 version 为 1 的数学画板数据' };
  }
  if (!Array.isArray(record.objects)) {
    return { error: 'objects 必须是数组' };
  }

  const viewport = record.viewport;
  // Pure 3D fences deliberately have no 2D viewport. Only 2D boards require it.
  const viewportOptional = record.mode === '3d' && (viewport === undefined || viewport === null);
  if (!viewportOptional && (!viewport || typeof viewport !== 'object' || Array.isArray(viewport))) {
    return { error: 'viewport 缺失或格式无效' };
  }
  if (!viewportOptional) {
    const vp = viewport as Record<string, unknown>;
    const numbers = [vp.xMin, vp.xMax, vp.yMin, vp.yMax];
    if (numbers.some((value) => typeof value !== 'number' || !Number.isFinite(value))) {
      return { error: 'viewport.xMin、xMax、yMin、yMax 必须是有限数值' };
    }
    const [xMin, xMax, yMin, yMax] = numbers as number[];
    if (!(xMax - xMin > 1e-6) || !(yMax - yMin > 1e-6)) {
      return { error: 'viewport 范围无效：xMin 必须小于 xMax，yMin 必须小于 yMax' };
    }
    if (Math.max(Math.abs(xMin), Math.abs(xMax), Math.abs(yMin), Math.abs(yMax)) >= 1e7) {
      return { error: 'viewport 范围过大' };
    }
  }

  try {
    return { spec: normalizeMathBoard(raw) };
  } catch (error) {
    return { error: `数学画板数据无法解析：${error instanceof Error ? error.message : String(error)}` };
  }
}

const CARD_SHELL_CLASS =
  'flex w-full min-w-0 max-w-full flex-col overflow-hidden rounded-2xl border border-current/15 bg-[var(--md-sys-color-surface-container-low)] text-current [.slide-paper-scope_&]:bg-[var(--md-sys-color-surface-container-lowest)] [.slide-dark-scope_&]:bg-[var(--md-sys-color-surface-container-lowest)]';

const CHIP_CLASS =
  'inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--md-sys-color-primary-container)] px-2 py-1 text-jj-10-5 font-semibold leading-none text-[var(--md-sys-color-on-primary-container)]';

const READONLY_CLASS =
  'shrink-0 rounded-full border border-current/20 px-1.5 py-0.5 text-jj-10 leading-none opacity-60';

const MATHBOARD_ICON_SVG =
  '<svg viewBox="0 0 16 16" class="h-3 w-3 shrink-0" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 2v12h11" /><path d="M5 10.5c1.6-.2 2.3-5.5 4.2-5.5 1.6 0 1.6 4 3.8 3.4" /></svg>';

/**
 * Safe HTML placeholder for a ```mathboard fence. The JSON source is stored
 * URI-encoded in `data-jj-source` so it can never break out of the attribute
 * or surrounding HTML. A mount effect replaces the loading card with the
 * hydrated board (or a compact error box when the JSON is unusable).
 */
export function mathboardPlaceholderHtml(source: string): string {
  const body = source.replace(/\n$/, '');
  const overflow = fenceQuotaOverflowHtml('数学画板', body);
  if (overflow) return overflow;
  return (
    `<div class="jj-mathboard my-3 block w-full min-w-0 max-w-full" data-jj-mathboard="" data-jj-state="pending" data-jj-source="${safeEncodeFenceSource(body)}">` +
    `<div class="${CARD_SHELL_CLASS}" role="status" aria-live="polite" aria-busy="true">` +
    `<div class="flex min-w-0 items-center gap-2 px-3 py-2">` +
    `<span class="${CHIP_CLASS}">${MATHBOARD_ICON_SVG}数学画板</span>` +
    `<span class="min-w-0 flex-1"></span>` +
    `<span class="${READONLY_CLASS}">只读</span>` +
    `</div>` +
    `<div class="flex h-[320px] w-full items-center justify-center gap-2 border-t border-current/10 bg-[var(--md-sys-color-surface-container-lowest)] text-jj-12 opacity-70">` +
    `<span class="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent opacity-60" aria-hidden="true"></span>` +
    `<span>正在加载数学画板…</span>` +
    `</div>` +
    `</div>` +
    `</div>`
  );
}

function mathboardErrorHtml(error: string, source: string): string {
  const detail = (error || '数学画板数据无法解析').slice(0, 300);
  const raw = source.trim().slice(0, 4000);
  const rawBlock = raw
    ? `<details class="mt-2 opacity-80"><summary class="cursor-pointer select-none text-jj-11">查看源数据</summary>` +
    `<pre class="mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-current/10 p-2 font-mono text-jj-11 leading-relaxed">${escapeHtml(raw, true)}</pre></details>`
    : '';
  return (
    `<div class="jj-mathboard-error flex w-full min-w-0 max-w-full flex-col overflow-hidden rounded-2xl border border-current/20 bg-[var(--md-sys-color-surface-container-low)] p-3 text-current [.slide-paper-scope_&]:bg-[var(--md-sys-color-surface-container-lowest)] [.slide-dark-scope_&]:bg-[var(--md-sys-color-surface-container-lowest)]">` +
    `<div class="text-jj-12-5 font-semibold text-[var(--md-sys-color-primary)]">数学画板数据无法解析</div>` +
    `<div class="mt-1 break-words text-jj-11-5 leading-relaxed opacity-75">${escapeHtml(detail, true)}</div>` +
    rawBlock +
    `</div>`
  );
}

interface ActiveMathBoardHydration {
  cleanup: (() => void) | null;
  disposed: boolean;
}

// Hydration is idempotent per placeholder. React StrictMode runs mount effects
// twice in dev (mount -> cleanup -> mount again); sharing the active job per
// DOM element keeps the second mount attached to the same board instead of
// losing a placeholder that was already marked "rendering".
const activeHydrations = new WeakMap<HTMLElement, ActiveMathBoardHydration>();

function disposeActiveHydration(element: HTMLElement): void {
  const active = activeHydrations.get(element);
  if (!active) return;
  activeHydrations.delete(element);
  active.disposed = true;
  try {
    active.cleanup?.();
  } catch {
    // ignore React root disposal error
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function startHydration(element: HTMLElement, source: string): void {
  const active: ActiveMathBoardHydration = { cleanup: null, disposed: false };
  activeHydrations.set(element, active);
  element.dataset.jjState = 'rendering';

  const parsed = parseMathBoardFence(source);
  if (!parsed.spec) {
    active.disposed = true;
    activeHydrations.delete(element);
    element.dataset.jjState = 'error';
    element.innerHTML = mathboardErrorHtml(parsed.error ?? '', source);
    return;
  }
  const spec = parsed.spec;

  void (async () => {
    try {
      const [{ createRoot }, { MathBoardFence }] = await Promise.all([
        import('react-dom/client'),
        import('@/components/MathBoardFence'),
      ]);
      if (active.disposed || activeHydrations.get(element) !== active || !element.isConnected) return;

      const root = createRoot(element);
      active.cleanup = () => {
        root.unmount();
      };
      root.render(
        createElement(MathBoardFence, {
          spec,
          onReady: () => {
            if (active.disposed || activeHydrations.get(element) !== active) return;
            element.dataset.jjState = 'ready';
          },
          onError: (message: string) => {
            if (active.disposed || activeHydrations.get(element) !== active) return;
            element.dataset.jjState = 'error';
            element.title = message;
          },
        }),
      );
    } catch (error) {
      if (active.disposed || activeHydrations.get(element) !== active) return;
      active.disposed = true;
      activeHydrations.delete(element);
      try {
        active.cleanup?.();
      } catch {
        // ignore root disposal error while falling back
      }
      element.dataset.jjState = 'error';
      element.innerHTML = mathboardErrorHtml(`数学画板加载失败：${errorMessage(error)}`, source);
    }
  })();
}

/**
 * Hydrates math-board placeholders under `root`. The job survives React
 * StrictMode's immediate effect re-run; cleanup only unmounts boards once
 * their placeholder has actually left the document (or its html was replaced).
 * Always returns a cleanup function.
 */
export function hydrateMathBoardBlocks(root: HTMLElement): () => void {
  if (!root) return () => {};
  const nodes = Array.from(
    root.querySelectorAll<HTMLElement>(
      '[data-jj-mathboard][data-jj-state="pending"], [data-jj-mathboard][data-jj-state="rendering"]',
    ),
  );
  const handled: HTMLElement[] = [];
  // Existing live boards still count after a streaming append preserves them;
  // the quota is per view, not only for the placeholders added in this call.
  let started = root.querySelectorAll<HTMLElement>(
    '[data-jj-mathboard][data-jj-state="ready"], [data-jj-mathboard][data-jj-state="rendering"]',
  ).length;
  for (const element of nodes) {
    const existing = activeHydrations.get(element);
    if (existing) {
      // Another effect run already started this placeholder; just share it.
      handled.push(element);
      continue;
    }
    if (element.dataset.jjState !== 'pending') continue;
    if (started >= MAX_MATHBOARDS_PER_VIEW) {
      element.dataset.jjState = 'deferred';
      element.innerHTML = `<div class="${CARD_SHELL_CLASS} p-3 text-jj-12">本消息数学画板超过 ${MAX_MATHBOARDS_PER_VIEW} 个，后续内容已折叠以保持流畅</div>`;
      continue;
    }
    let source = '';
    try {
      source = decodeURIComponent(element.dataset.jjSource ?? '');
    } catch {
      source = element.dataset.jjSource ?? '';
    }
    if (fenceSourceBytes(source) > MAX_FENCE_SOURCE_BYTES) {
      elStateError(element, source);
      continue;
    }
    startHydration(element, source);
    started += 1;
    handled.push(element);
  }

  return () => {
    if (handled.length === 0) return;
    // Defer until after React has committed the DOM update. A dev StrictMode
    // fake cleanup keeps the element connected and must not unmount the board;
    // a real unmount / html replacement disconnects it and should release it.
    queueMicrotask(() => {
      for (const element of handled) {
        if (!element.isConnected) disposeActiveHydration(element);
      }
    });
  };
}

function elStateError(element: HTMLElement, source: string): void {
  element.dataset.jjState = 'error';
  element.innerHTML = mathboardErrorHtml(
    `数学画板源代码超过 ${MAX_FENCE_SOURCE_BYTES} B 上限，已停止渲染`,
    source.slice(0, 1000),
  );
}
