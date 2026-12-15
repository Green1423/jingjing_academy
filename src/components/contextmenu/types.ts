import type { AcademyStore } from '@/store/useAcademyStore';
import type { StageKind } from '@/types/models';

export type ContextViewMode = AcademyStore['viewMode'];

export type ContextTarget =
  | { kind: 'selection'; text: string; cardId: string | null }
  | { kind: 'canvas-card'; cardId: string; title: string; cardKind: string; markdown: string }
  | { kind: 'mindmap-node'; nodeId: string; text: string; isRoot: boolean }
  | { kind: 'slide-block'; blockId: string }
  | { kind: 'slide-frame'; frameIdx: number; title: string; totalFrames: number }
  | { kind: 'source'; sourceId: string; title: string; sourceKind: string }
  | { kind: 'session'; sessionId: string; title: string }
  | { kind: 'notebook'; notebookId: string; title: string }
  | { kind: 'focus-lesson'; lessonId: string; title: string; category: string; prompt: string }
  | { kind: 'topic'; title: string; prompt: string }
  | { kind: 'chat-message'; msgId: string; text: string }
  | { kind: 'stage-empty'; stage: Exclude<StageKind, 'none'> }
  | { kind: 'general' };

export type SelectionTarget = Extract<ContextTarget, { kind: 'selection' }>;
export type CanvasCardTarget = Extract<ContextTarget, { kind: 'canvas-card' }>;
export type MindmapNodeTarget = Extract<ContextTarget, { kind: 'mindmap-node' }>;
export type SlideBlockTarget = Extract<ContextTarget, { kind: 'slide-block' }>;
export type SlideFrameTarget = Extract<ContextTarget, { kind: 'slide-frame' }>;
export type SourceTarget = Extract<ContextTarget, { kind: 'source' }>;
export type SessionTarget = Extract<ContextTarget, { kind: 'session' }>;
export type NotebookTarget = Extract<ContextTarget, { kind: 'notebook' }>;
export type FocusLessonTarget = Extract<ContextTarget, { kind: 'focus-lesson' }>;
export type TopicTarget = Extract<ContextTarget, { kind: 'topic' }>;
export type ChatMessageTarget = Extract<ContextTarget, { kind: 'chat-message' }>;
export type StageEmptyTarget = Extract<ContextTarget, { kind: 'stage-empty' }>;

export interface ContextMenuState {
  x: number;
  y: number;
  target: ContextTarget;
}

export interface RenamingSessionState {
  id: string;
  draft: string;
  x: number;
  y: number;
}
