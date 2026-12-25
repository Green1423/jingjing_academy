import type { AcademyStore } from '@/store/useAcademyStore';
import type { StageKind, SlideBlock, StepSnapshot } from '@/types/models';

export type ContextViewMode = AcademyStore['viewMode'];

export type SessionFileKind = 'canvas' | 'math' | 'mindmap' | 'slide' | 'flashcard' | 'note' | 'exam';
export type SessionFileStage = Exclude<SessionFileKind, 'exam'>;

export type ContextZone =
  | 'sidebar'
  | 'chat-drawer'
  | 'hub'
  | 'exam-bank'
  | 'wrong-book'
  | 'mathboard3d';

export type ContextTarget =
  | { kind: 'selection'; text: string; cardId: string | null }
  | {
      kind: 'mathboard3d-object';
      objectId: string;
      name: string;
      objectKind: string;
      hidden: boolean;
      summary: string;
    }
  | { kind: 'canvas-card'; cardId: string; title: string; cardKind: string; markdown: string }
  | {
      kind: 'canvas-edge';
      edgeId: string;
      label: string;
      sourceTitle: string;
      targetTitle: string;
      highlighted: boolean;
    }
  | { kind: 'mindmap-node'; nodeId: string; text: string; isRoot: boolean }
  | { kind: 'slide-block'; block: SlideBlock; frameId: string; canPaste: boolean; multi: boolean; grouped: boolean }
  | { kind: 'slide-frame'; frameId: string; frameIdx: number; title: string; totalFrames: number; hidden: boolean;
      canPaste: boolean; strip: boolean; aids: string[]; canLayout: boolean }
  | { kind: 'source'; sourceId: string; title: string; sourceKind: string }
  | { kind: 'session'; sessionId: string; title: string }
  | { kind: 'notebook'; notebookId: string; title: string }
  | { kind: 'focus-lesson'; lessonId: string; title: string; category: string; prompt: string }
  | { kind: 'topic'; title: string; prompt: string }
  | { kind: 'chat-message'; msgId: string; text: string }
  | {
      kind: 'session-file';
      fileKey: string;
      fileKind: SessionFileKind;
      label: string;
      fileName: string;
      stage: SessionFileStage | null;
      noteId: string | null;
      paperId: string | null;
      fileId: string | null;
    }
  | { kind: 'step'; snapshot: StepSnapshot; stepIndex: number; summary: string; bubble: string; isFinal: boolean }
  | {
      kind: 'flashcard';
      cardId: string;
      term: string;
      meaning: string;
      explanation: string;
      example: string | null;
      exampleTranslation: string | null;
    }
  | { kind: 'note-heading'; headingId: string; text: string; noteId: string; noteFileName: string }
  | { kind: 'exam-paper'; paperId: string; title: string; submitted: boolean }
  | {
      kind: 'exam-question';
      paperId: string;
      questionId: string;
      number: number;
      stem: string;
      correctAnswers: string[];
      explanation: string;
    }
  | {
      kind: 'schedule';
      scheduleId: string;
      title: string;
      topic: string;
      prompt: string;
      enabled: boolean;
    }
  | { kind: 'stage-empty'; stage: Exclude<StageKind, 'none'>; mathMode?: '2d' | '3d' | 'complex' }
  | { kind: 'general'; zone: ContextZone | null };

export type SelectionTarget = Extract<ContextTarget, { kind: 'selection' }>;
export type MathBoard3DObjectTarget = Extract<ContextTarget, { kind: 'mathboard3d-object' }>;
export type CanvasCardTarget = Extract<ContextTarget, { kind: 'canvas-card' }>;
export type CanvasEdgeTarget = Extract<ContextTarget, { kind: 'canvas-edge' }>;
export type MindmapNodeTarget = Extract<ContextTarget, { kind: 'mindmap-node' }>;
export type SlideBlockTarget = Extract<ContextTarget, { kind: 'slide-block' }>;
export type SlideFrameTarget = Extract<ContextTarget, { kind: 'slide-frame' }>;
export type SourceTarget = Extract<ContextTarget, { kind: 'source' }>;
export type SessionTarget = Extract<ContextTarget, { kind: 'session' }>;
export type NotebookTarget = Extract<ContextTarget, { kind: 'notebook' }>;
export type FocusLessonTarget = Extract<ContextTarget, { kind: 'focus-lesson' }>;
export type TopicTarget = Extract<ContextTarget, { kind: 'topic' }>;
export type ChatMessageTarget = Extract<ContextTarget, { kind: 'chat-message' }>;
export type SessionFileTarget = Extract<ContextTarget, { kind: 'session-file' }>;
export type StepTarget = Extract<ContextTarget, { kind: 'step' }>;
export type FlashcardTarget = Extract<ContextTarget, { kind: 'flashcard' }>;
export type NoteHeadingTarget = Extract<ContextTarget, { kind: 'note-heading' }>;
export type ExamPaperTarget = Extract<ContextTarget, { kind: 'exam-paper' }>;
export type ExamQuestionTarget = Extract<ContextTarget, { kind: 'exam-question' }>;
export type ScheduleTarget = Extract<ContextTarget, { kind: 'schedule' }>;
export type StageEmptyTarget = Extract<ContextTarget, { kind: 'stage-empty' }>;

export interface StageMenuSnapshot {
  math3dShowGrid: boolean;
  math3dShowAxes: boolean;
  math3dShowLabels: boolean;
  math3dObjectCount: number;
  flashcardCount: number;
  hasActiveFlashcard: boolean;
  activeFlashcardTerm: string;
  activeNoteTitle: string;
  rootMindmapId: string;
}

export interface ContextMenuState {
  x: number;
  y: number;
  rawX: number;
  rawY: number;
  target: ContextTarget;
  meta: StageMenuSnapshot;
}

export interface RenamingSessionState {
  id: string;
  draft: string;
  x: number;
  y: number;
}

export interface MovingMindmapNodeState {
  nodeId: string;
  text: string;
  x: number;
  y: number;
}
