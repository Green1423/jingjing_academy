import type { ReactNode } from 'react';
import type { MarkdownCompletionResult } from '@/utils/markdownCompletions';
import { ensureMarkdownExtension, sanitizeFileBaseName } from '@/utils/fileName';

export type EditorMode = 'edit' | 'split' | 'preview';

export interface CompletionPlacement {
  left: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

export interface CompletionState extends MarkdownCompletionResult {
  index: number;
  caret: number;
  placement: CompletionPlacement;
}

export interface CaretPoint {
  top: number;
  bottom: number;
  left: number;
  height: number;
}

/**
 * Measure the caret with a hidden mirror that copies the textarea's font,
 * wrapping width and padding. Falls back to a monospace estimate if layout
 * metrics are unavailable. Coordinates are relative to the textarea's box.
 */
export function measureCaretPoint(textarea: HTMLTextAreaElement, value: string, caret: number): CaretPoint {
  const style = window.getComputedStyle(textarea);
  const lineHeight = Number.parseFloat(style.lineHeight) || 24.3;
  const paddingTop = Number.parseFloat(style.paddingTop) || 0;
  const paddingLeft = Number.parseFloat(style.paddingLeft) || 0;
  const paddingRight = Number.parseFloat(style.paddingRight) || 0;
  const pos = Math.max(0, Math.min(caret, value.length));
  const before = value.slice(0, pos);
  const newline = before.lastIndexOf('\n');
  const lineIndex = (before.match(/\n/g) ?? []).length;
  const column = before.length - newline - 1;
  const charWidth = (Number.parseFloat(style.fontSize) || 13.5) * 0.58;
  const fallback: CaretPoint = {
    top: paddingTop + lineIndex * lineHeight - textarea.scrollTop,
    bottom: paddingTop + (lineIndex + 1) * lineHeight - textarea.scrollTop,
    left: paddingLeft + column * charWidth - textarea.scrollLeft,
    height: lineHeight,
  };
  if (typeof document === 'undefined' || !textarea.isConnected) return fallback;
  let mirror: HTMLDivElement | null = null;
  try {
    mirror = document.createElement('div');
    const copy = [
      'font-family',
      'font-size',
      'font-weight',
      'font-style',
      'font-variant',
      'line-height',
      'letter-spacing',
      'word-spacing',
      'text-transform',
      'text-indent',
      'word-break',
      'overflow-wrap',
      'tab-size',
    ];
    for (const property of copy) mirror.style.setProperty(property, style.getPropertyValue(property));
    mirror.style.position = 'fixed';
    mirror.style.top = '0';
    mirror.style.left = '0';
    mirror.style.visibility = 'hidden';
    mirror.style.pointerEvents = 'none';
    mirror.style.boxSizing = 'content-box';
    mirror.style.padding = '0';
    mirror.style.margin = '0';
    mirror.style.border = '0';
    mirror.style.width = `${Math.max(0, textarea.clientWidth - paddingLeft - paddingRight)}px`;
    mirror.style.height = 'auto';
    mirror.style.whiteSpace = 'pre-wrap';
    mirror.style.overflowWrap = style.overflowWrap || 'break-word';
    mirror.appendChild(document.createTextNode(value.slice(0, pos)));
    const marker = document.createElement('span');
    marker.textContent = value.slice(pos) || '\u200b';
    mirror.appendChild(marker);
    document.body.appendChild(mirror);
    const top = paddingTop + marker.offsetTop - textarea.scrollTop;
    const left = paddingLeft + marker.offsetLeft - textarea.scrollLeft;
    const height = marker.offsetHeight || lineHeight;
    return { top, bottom: top + height, left, height };
  } catch {
    return fallback;
  } finally {
    mirror?.remove();
  }
}

export function computeCompletionPlacement(
  wrapper: HTMLElement,
  textarea: HTMLTextAreaElement,
  value: string,
  caret: number,
): CompletionPlacement {
  const width = wrapper.clientWidth;
  const height = wrapper.clientHeight;
  const point = measureCaretPoint(textarea, value, caret);
  const popupWidth = Math.min(320, Math.max(160, width - 16));
  const left = Math.max(8, Math.min(point.left - 4, Math.max(8, width - popupWidth - 8)));
  const gap = 4;
  const spaceBelow = height - point.bottom - gap;
  const spaceAbove = point.top - gap;
  const preferredHeight = 288;
  if (spaceBelow >= 160 || spaceBelow >= spaceAbove) {
    return {
      left,
      top: Math.max(8, point.bottom + gap),
      maxHeight: Math.max(96, Math.min(preferredHeight, spaceBelow)),
    };
  }
  return {
    left,
    bottom: Math.max(8, height - point.top + gap),
    maxHeight: Math.max(96, Math.min(preferredHeight, spaceAbove)),
  };
}

export function normalizeNoteFileName(raw: string, fallback: string): string {
  return ensureMarkdownExtension(sanitizeFileBaseName(raw, { fallback, maxLength: 120 }));
}

export function ToolButton({
  title,
  onClick,
  children,
  active,
  primary,
  copy,
  disabled = false,
}: {
  title: string;
  onClick: () => void;
  children: ReactNode;
  active?: boolean;
  primary?: boolean;
  copy?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      data-primary={primary || undefined}
      data-copy={copy || undefined}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`jj-touch-button jj-press-scale inline-flex items-center justify-center gap-1 rounded-lg px-2 text-jj-11 transition-colors ${
        disabled
          ? 'cursor-not-allowed opacity-45'
          : active
          ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
          : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]'
      }`}
    >
      {children}
    </button>
  );
}

/**
 * Session-owned Markdown note studio. The editor writes through the shared
 * note actions, so file names, content and the session snapshot survive stage
 * switching, restarts and notebook export.
 */
