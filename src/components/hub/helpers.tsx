import React from 'react';
import {
  DraftingCompass,
  FileCheck2,
  FileCode2,
  FileImage,
  FileText,
  GitFork,
  Globe,
  Layers,
  LayoutGrid,
  NotebookPen,
  Presentation,
} from 'lucide-react';
import type { NotebookSource, StageKind } from '@/types/models';

export function formatFileSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function sourceIcon(kind: NotebookSource['kind']): React.ReactNode {
  if (kind === 'image') return <FileImage className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
  if (kind === 'code') return <FileCode2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />;
  if (kind === 'url') return <Globe className="w-3.5 h-3.5 text-purple-400 shrink-0" />;
  return <FileText className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />;
}

export function stageBadge(stage: StageKind): { label: string; icon: React.ReactNode } | null {
  if (stage === 'canvas') {
    return { label: '画布', icon: <LayoutGrid className="w-3 h-3" /> };
  }
  if (stage === 'mindmap') {
    return { label: '导图', icon: <GitFork className="w-3 h-3" /> };
  }
  if (stage === 'slide') {
    return { label: 'Slide', icon: <Presentation className="w-3 h-3" /> };
  }
  if (stage === 'exam') {
    return { label: '试卷', icon: <FileCheck2 className="w-3 h-3" /> };
  }
  if (stage === 'flashcard') {
    return { label: '词卡', icon: <Layers className="w-3 h-3" /> };
  }
  if (stage === 'note') {
    return { label: 'Markdown', icon: <NotebookPen className="w-3 h-3" /> };
  }
  if (stage === 'math') {
    return { label: '画板', icon: <DraftingCompass className="w-3 h-3" /> };
  }
  return null;
}

export function formatNextRun(iso: string): string {
  try {
    const d = new Date(iso);
    const diffMs = d.getTime() - Date.now();
    if (diffMs <= 0) return '已到点';
    const mins = Math.round(diffMs / 60_000);
    if (mins < 60) return `${mins} 分钟后`;
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return `${hrs} 小时后`;
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch {
    return '';
  }
}

export function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
  } catch {
    return '';
  }
}
