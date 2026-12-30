import type { LabState } from './interactiveLab';
import type {
  ApprovalDecision,
  AskUserAnswer,
  AskUserQuestionItem,
  AskUserRequest,
  AuthStatusView,
  CanvasDocument,
  ChatDrawerItem,
  CommandApprovalRequest,
  CompanionPose,
  ComposerAttachment,
  ConciergePromptRetryState,
  SendPromptRetryState,
  CustomProviderConfig,
  ModelDescriptor,
  NotebookMeta,
  NotebookSource,
  PaperPattern,
  PaperTheme,
  MarkdownNote,
  PermissionPreset,
  PinTag,
  ReasoningEffort,
  RuntimeConfig,
  SkillMetadata,
  SpeechCacheStats,
  SpeechConfig,
  StageKind,
  StudySchedule,
  SwarmUpdateEvent,
  TeachingMode,
  TelemetryStats,
  TurnImageInput,
  WorkspaceTab,
} from '@/types/models';
import type { MathBoardSpec } from '@/types/mathboard';
import type { StepCandidate, PrefetchUpdate } from '@/types/prefetch';

export interface RetryPrompt {
  id: number;
  label: string;
  chat?: { turnKey: string; assistantId: string };
  run: () => Promise<void>;
}

/** Ephemeral converted narration shared by the on-screen script and TTS. */
export interface NarrationReadPage {
  text: string;
  targetCardId: string | null;
}

export interface NarrationReadState {
  source: string;
  /** Ordered targetCardId mapping of visible pages; part of the cache key. */
  targetSignature: string;
  signature: string;
  /** Original visible narration (raw teaching text), never the converted TTS script. */
  text: string;
  converted: boolean;
  ready: boolean;
  /** True when formula read-script generation failed after auto-retries (no degraded fallback). */
  failed?: boolean;
  error?: string | null;
  /** Visible pages cut from the original teaching script, each carrying its whale anchor. */
  pages: NarrationReadPage[];
  /** Converted TTS-only text aligned 1:1 with `pages`; never rendered as the lesson script. */
  speechPages: NarrationReadPage[];
}

/** One audio queue entry per original narration page. */
export interface TtsPlaybackState {
  source: string;
  segmentIndex: number;
  active: boolean;
}

export interface AcademyStore extends LabState {
  // Navigation & Layout
  viewMode: 'hub' | 'session' | 'new-notebook' | 'exam-bank' | 'wrong-book' | 'lab';
  activeSessionId: string | null;
  selectedExamPaperId: string | null;
  /** Hub composer draft: shared so context-menu actions can insert prompts. */
  composerDraft: string;
  setComposerDraft: (value: string) => void;
  mobileSessionPane: 'chat' | 'stage';
  sidebarOpen: boolean;
  chatDrawerOpen: boolean; // DEFAULT FALSE per user design!
  /** Mainline overview (dialogue + files + branches); entering a branched mainline defaults to it. */
  mainlineHallOpen: boolean;
  notebookTransfer: 'import' | 'export' | null;
  settingsOpen: boolean;
  activeTab: WorkspaceTab;
  stepMode: boolean;
  /** Transient. A pending fork cannot survive exit, even if the same Step is reopened. */
  stepExitVersion: number;
  marqueeMode: boolean;
  editingCardId: string | null;
  selectedCardId: string | null;
  selectedMindmapNodeId: string | null;
  selectedSlideBlockId: string | null;
  zoomPct: number;

  // Theme & Paper
  uiMode: 'dark' | 'light';
  seedColor: string;
  motionPreference: 'system' | 'full' | 'reduced' | 'off';

  // Vault & Documents
  notebooks: NotebookMeta[];
  doc: CanvasDocument;
  vaultPath: string;
  skills: SkillMetadata[];

  // Auth, Model & Speech Config
  auth: AuthStatusView | null;
  customProviders: CustomProviderConfig[];
  models: ModelDescriptor[];
  modelsRefreshing: boolean;
  config: RuntimeConfig;
  speechConfig: SpeechConfig;
  speechCacheStats: SpeechCacheStats;
  narrationRead: NarrationReadState | null;
  ttsPlayback: TtsPlaybackState | null;
  /**
   * Last finished narration run, written atomically with isTtsSpeaking=false.
   * Auto-play waits on this real outcome instead of starting a parallel
   * reading-time countdown while clips are still playing.
   */
  lastSpeechCompletion: {
    runId: number;
    source: string;
    outcome: 'completed' | 'failed' | 'cancelled';
    finishedAt: number;
  } | null;
  telemetry: TelemetryStats;
  /** Canonical `session:<notebookId>:<sessionId>` → counters owned by that AI session. */
  telemetryBySession: Record<string, TelemetryStats>;
  refreshSessionTelemetry: (sessionId: string, notebookId?: string) => Promise<void>;
  applyTelemetryEvent: (stats: TelemetryStats) => void;

  // Step Engine & Companion Focus
  isRunning: boolean;
  runningSessionId: string | null;
  runningTurns: Record<string, boolean>;
  thinkingTurns: Record<string, boolean>;
  streamingMsgByTurn: Record<string, string>;
  focusBubbleByTurn: Record<string, string | null>;
  /** Authoritative ordered point-and-say beats for the visible Step. */
  focusBeats: import('@/types/models').NarrationBeat[];
  isThinking: boolean;
  /** True while openSession is flushing config + save_document; prefetch waits for backend sync. */
  prefetchHold: boolean;
  /** Minimal "next Step is ready" signal; never carries prefetch reasoning/tools/prose. */
  stepCandidate: StepCandidate | null;
  /** Metadata-only in-flight shadow job for the loading placeholder after the last Step. */
  pendingStepPrefetch: PrefetchUpdate | null;
  activeStepIndex: number; // 0 = live canvas, 1..N = step snapshot index
  activeBranchStep: number | null;
  focusTargetCardId: string | null;
  focusPose: CompanionPose;
  focusBubble: string | null;
  focusManualOffset: { dx: number; dy: number };
  handoverActive: boolean;
  handoverTitle: string | null;
  handoverQuestions: AskUserQuestionItem[];
  socraticModalOpen: boolean;
  lessonCompleted: boolean;
  lessonNextSuggestions: string[];
  autoAdvanceStep: boolean;
  autoAdvanceCountdownSec: number | null;
  /** Timed auto-play (voice off/fallback) current visible narration page. */
  autoAdvanceNarrationPage: number | null;
  /** Currently visible narration segment anchor for resuming auto-play from where it paused. */
  narrationResumeAnchor: { source: string; pageIndex: number } | null;
  /** 一键完成全图：临时开关，按现有单步循环自动推进直到本节结束（不持久化）。 */
  autoCompleteSteps: boolean;
  isTtsSpeaking: boolean;
  /** Final Step was committed; its automatic TTS narration is still playing. */
  lessonNarrationPending: boolean;
  pendingApproval: CommandApprovalRequest | null;
  pendingQuestion: AskUserRequest | null;
  activeSwarm: SwarmUpdateEvent | null;
  conciergeRunning: boolean;
  dueSchedule: StudySchedule | null;
  viewingMaterialId: string | null;
  createModalOpen: boolean;
  createModalTab: 'menu' | 'canvas' | 'mindmap' | 'note' | 'math' | 'slide' | 'import' | 'photo';
  /** notebook creates a new top-level study session; session adds a file inside the active session. */
  createModalScope: 'notebook' | 'session';
  docUndoStack: CanvasDocument[];
  docRedoStack: CanvasDocument[];

  // Chat Drawer History
  chatItems: ChatDrawerItem[];
  prefillChat: import('./prefillChat').PrefillChat | null;
  toastMessage: string | null;
  /** 待重试的失败动作。接受重试时立即收起，失败时重新提供。 */
  retryPrompt: RetryPrompt | null;
  retryBusy: boolean;
  streamingAssistantId: string | null;
  pendingTextAsk: {
    screenX: number;
    screenY: number;
    selectedText: string;
    stageKind: StageKind;
    flowX?: number;
    flowY?: number;
  } | null;

  // Actions
  bootstrap: () => Promise<void>;
  setSidebarOpen: (v: boolean) => void;
  setChatDrawerOpen: (v: boolean) => void;
  setMainlineHallOpen: (open: boolean) => void;
  setSettingsOpen: (v: boolean) => void;
  setActiveTab: (t: WorkspaceTab) => void;
  setMarqueeMode: (v: boolean) => void;
  setEditingCardId: (id: string | null) => void;
  setSelectedCardId: (id: string | null) => void;
  setSelectedMindmapNodeId: (id: string | null) => void;
  setSelectedSlideBlockId: (id: string | null) => void;
  setZoomPct: (z: number) => void;
  setTheme: (seedHex: string, mode: 'dark' | 'light', origin?: { x: number; y: number }) => void;
  setMotionPreference: (preference: 'system' | 'full' | 'reduced' | 'off') => void;
  setPaperBackground: (theme: PaperTheme, pattern: PaperPattern) => void;
  /** 回退失败时传入原重试 id，只更新仍属于该操作的提示。 */
  showToast: (msg: string, retryId?: number) => void;
  offerRetry: (label: string, action: () => Promise<void>, chat?: RetryPrompt['chat']) => RetryPrompt;
  clearRetry: () => void;
  retryLastAction: (expectedId?: number) => Promise<void>;

  openTextAsk: (payload: NonNullable<AcademyStore['pendingTextAsk']>) => void;
  closeTextAsk: () => void;
deleteCanvasCard: (cardId: string) => void;
addMindmapChild: (parentId: string) => string | null;
deleteMindmapNode: (nodeId: string) => void;
/** Move an existing node (with its subtree) under another parent; false + toast on invalid/no-op. */
moveMindmapNode: (nodeId: string, newParentId: string) => boolean;

  // Notebook, Hub & Session actions
  openNotebookHub: () => void;
  exportNotebook: (notebookId?: string) => Promise<void>;
  importNotebookFromFile: (file?: File) => Promise<void>;
  openExamBank: (paperId?: string | null) => void;
  openWrongBook: () => void;
  sendExamFollowUp: (
    paperId: string,
    prompt: string,
    opts?: { mode?: 'explain' | 'grade' },
  ) => Promise<void>;
  generateExamForSchedule: (scheduleId: string) => Promise<void>;
  openNewNotebookWizard: () => void;
  createNotebookFromWizard: (args: {
    title: string;
    startMode: 'materials' | 'empty';
    sources: {
      title: string;
      kind: NotebookSource['kind'];
      content: string;
      filePath?: string | null;
      sizeBytes?: number | null;
      mimeType?: string | null;
    }[];
    filePaths?: string[];
    attachments?: ComposerAttachment[];
    requirement: string;
  }) => Promise<void>;
  setMobileSessionPane: (p: 'chat' | 'stage') => void;
  openSession: (sessionId: string, options?: { preserveChrome?: boolean; exitStepMode?: boolean }) => Promise<void>;
  switchSessionArtifact: (stage: 'canvas' | 'mindmap' | 'slide' | 'flashcard' | 'note' | 'math') => void;
  startNewSession: (
    initialPrompt?: string,
    customTitle?: string,
    opts?: {
      targetStage?: StageKind;
      teachingMode?: TeachingMode;
      skills?: string[];
      images?: TurnImageInput[];
      /** Reuse an existing Rust-created row instead of minting a second session id. */
      sessionId?: string;
    },
  ) => Promise<void>;
  createBlankCanvasSession: (
    customTitle?: string,
    opts?: {
      stage?: 'canvas' | 'mindmap' | 'note' | 'slide';
      paperPattern?: PaperPattern;
      paperTheme?: PaperTheme;
    },
  ) => Promise<void>;
  /** Create a new session with an empty 2D math board and activate it. */
  createMathBoardSession: (customTitle?: string) => Promise<void>;
  /**
   * Create a blank canvas / mindmap / math file in the CURRENT session.
   * Existing stage files of that kind are opened instead of overwritten.
   */
  createSessionFile: (stage: 'canvas' | 'mindmap' | 'math' | 'slide', fileName?: string) => Promise<void>;
  /** Switch to any stage-backed file by id, including archived same-type siblings. */
  switchSessionFile: (fileId: string, options?: { silent?: boolean; persist?: boolean }) => void;
  /** Replace the working math board spec (undoable, syncs session stageData). */
  updateMathBoard: (spec: MathBoardSpec) => void;
  /** Persist camera pan/zoom without pushing a whole-document undo entry. */
  updateMathBoardViewport: (viewport: MathBoardSpec['viewport']) => void;
  /** Persist 3D orbit/pinch/toolbar view changes without an undoable document revision. */
  updateMathBoard3DView: (view: import('@/types/mathboard3d').MathBoard3DView) => void;
  /**
   * Insert the current math board: canvas gets a live filename reference,
   * while Markdown notes / Slide frames receive a portable ```mathboard snapshot.
   */
  insertMathBoardIntoCurrentSession: (
    target: 'canvas' | 'note' | 'slide',
    spec?: MathBoardSpec,
  ) => void;
  /** Add a read-only canvas card that resolves a math file of this session by filename. */
  insertMathBoardReferenceIntoCurrentSession: (fileName: string) => void;
  createSessionNote: (fileName?: string) => Promise<string | null>;
  updateSessionNote: (
    noteId: string,
    patch: Partial<Pick<MarkdownNote, 'fileName' | 'markdown'>>,
  ) => Promise<boolean>;
  selectSessionNote: (noteId: string) => void;
  deleteSessionNote: (noteId: string) => void;
  /** Delete a session file (stage, note or exam). Returns false when missing or busy. */
  deleteSessionFile: (file: {
    kind: 'canvas' | 'math' | 'mindmap' | 'slide' | 'flashcard' | 'note' | 'exam';
  noteId?: string | null;
  paperId?: string | null;
  fileId?: string | null;
  fileName?: string;
  }) => boolean;
  openCreateModal: (
    tab?: 'menu' | 'canvas' | 'mindmap' | 'note' | 'math' | 'slide' | 'import' | 'photo',
    scope?: 'notebook' | 'session',
  ) => void;
  closeCreateModal: () => void;
  createNotesFromPhotos: (args: {
    title?: string;
    photos: {
      name: string;
      dataUrl: string;
      mediaType: string;
      base64Data: string;
      width: number;
      height: number;
    }[];
    targetStage: 'canvas' | 'mindmap' | 'flashcard';
    instruction?: string;
  }) => Promise<void>;
  renameSession: (sessionId: string, newTitle: string) => void;
  deleteSession: (sessionId: string) => void;
  openMaterialViewer: (sourceId: string) => void;
  closeMaterialViewer: () => void;
  addNotebookSource: (
    title: string,
    kind: NotebookSource['kind'],
    content: string,
    extra?: Partial<Pick<NotebookSource, 'filePath' | 'sizeBytes' | 'mimeType'>>,
  ) => void;
  importNativeStudyFiles: (notebookId?: string) => Promise<NotebookSource[]>;
  uploadStudyFiles: (files: File[], notebookId?: string) => Promise<NotebookSource[]>;
  deleteNotebookSource: (sourceId: string) => Promise<void>;
  launchStageForSession: (stage: StageKind, reason?: string) => void;
  selectNotebook: (id: string) => Promise<void>;
  createNewNotebook: (title: string) => Promise<void>;
  renameNotebook: (notebookId: string, newTitle: string) => Promise<void>;
  deleteNotebook: (notebookId: string) => Promise<void>;
  /** True when the edit was accepted in memory. Persistence is queued separately. */
  mutateDocument: (
    updater: (doc: CanvasDocument) => CanvasDocument,
    options?: { preserveHistory?: boolean; backgroundFileChange?: boolean },
  ) => boolean;
  undoDocument: () => void;
  redoDocument: () => void;
  setFocusManualOffset: (offset: { dx: number; dy: number }) => void;
  resetFocusManualOffset: () => void;
  setPermissionPreset: (preset: PermissionPreset) => Promise<void>;
  respondCommandApproval: (decision: ApprovalDecision) => Promise<void>;
  expireCommandApproval: (requestId: string) => void;
  respondAskUser: (answer: AskUserAnswer) => Promise<void>;
  setSocraticModalOpen: (open: boolean) => void;
  autoLayoutCanvas: (measuredHeights?: Record<string, number>, notify?: boolean) => void;
  addQuickNoteCard: () => void;
  toggleCardDigestion: (cardId: string) => void;
  askRegionAndPin: (args: {
    x: number;
    y: number;
    question: string;
    askMode: 'text' | 'image';
    selectedText?: string;
    imageBase64?: string;
  }) => Promise<PinTag | null>;
  deletePinTag: (pinId: string) => void;
  convertPinToNoteCard: (pinId: string) => void;

  // Model, Speech & Auth actions
  setModelAndEffort: (provider: string, model: string, effort: ReasoningEffort) => Promise<void>;
  setTeachingMode: (mode: TeachingMode) => Promise<void>;
  updateConfigPartial: (patch: Partial<RuntimeConfig>) => Promise<void>;
  updateSpeechConfigPartial: (patch: Partial<SpeechConfig>) => Promise<void>;
  clearSpeechCacheNow: () => Promise<void>;
  prepareNarrationRead: (text: string) => Promise<string>;
  prepareNarrationBeats: (
    beats: import('@/types/models').NarrationBeat[],
    options?: { regenerate?: boolean },
  ) => Promise<NarrationReadState | null>;
  persistNarrationTtsScripts: (
    source: string,
    scriptedBeats: import('@/types/models').NarrationBeat[],
    notebookId: string,
    sessionId: string | null,
    stepIndex: number,
    retry?: number,
  ) => void;
  speakNarration: (
    beats: import('@/types/models').NarrationBeat[],
    startSegment?: number,
  ) => Promise<boolean>;
  speakText: (text: string, startSegment?: number) => Promise<boolean>;
  setNarrationPageAnchor: (targetCardId: string | null) => void;
  stopSpeaking: () => void;
  setAutoAdvanceStep: (enabled: boolean, options?: { pauseSpeech?: boolean }) => void;
  applyStepCandidate: (update: PrefetchUpdate) => void;
  setAutoAdvanceCountdownSec: (sec: number | null) => void;
  setAutoAdvanceNarrationPage: (pageIndex: number | null) => void;
  setNarrationResumeAnchor: (source: string | null, pageIndex: number) => void;
  setAutoCompleteSteps: (enabled: boolean, options?: { silent?: boolean }) => void;
  transcribeWav: (wav: Uint8Array, isCurrent: () => boolean) => Promise<string | null>;
  compactNow: () => Promise<void>;
  refreshModels: (force?: boolean) => Promise<void>;
  refreshAuth: () => Promise<void>;
  saveCustomProvider: (cfg: CustomProviderConfig, apiKey?: string) => Promise<void>;
  removeCustomProvider: (id: string) => Promise<void>;

  // Step Engine & Agent Loop actions
  enterStepMode: () => void;
  exitStepMode: () => Promise<void>;
jumpToStep: (stepIndex: number) => void;
/** Move an existing Step snapshot and renumber densely; false + toast on invalid/no-op. */
moveStep: (stepIndex: number, newIndex: number) => boolean;
/** Delete an existing Step snapshot and renumber densely; false + toast on invalid. */
deleteStep: (stepIndex: number) => boolean;
  createStepBranch: () => Promise<string | null>;
  switchStepBranch: (branchId: string) => Promise<void>;
  sendStepFollowup: (prompt: string, attachments?: ComposerAttachment[]) => Promise<void>;
  /** Open a mainline-delegated teaching branch via the entry button after its source message. */
  enterTeachingBranch: (sessionId: string) => Promise<void>;
  /** Start a queued teaching branch directly in the background without leaving the current view. */
  startTeachingBranchInBackground: (sessionId: string) => void;
  /** Start all queued teaching branches of a mainline concurrently in the background. */
  startAllQueuedTeachingBranches: (mainlineSessionId: string) => void;
  /** Reset one branch (teaching task or Step fork) without touching its mainline or siblings. */
  resetBranch: (sessionId: string) => Promise<boolean>;
  sendPrompt: (
    prompt: string,
    isNextStep?: boolean,
    branchStep?: number | null,
    images?: TurnImageInput[],
    attachments?: ComposerAttachment[],
    /** True only for actual advancement commands: edits stay private until commit_step. */
    requireStepCommit?: boolean,
    /** Internal background runner target (mainline-delegated branch session). */
    targetSessionId?: string | null,
    retryState?: SendPromptRetryState,
  ) => Promise<void>;
  stopGeneration: (turnKey?: string) => Promise<void>;

  // Study Concierge, Schedules & Swarm
  sendConciergePrompt: (prompt: string, attachments?: ComposerAttachment[], retryState?: ConciergePromptRetryState) => Promise<void>;
  startNewConciergeSession: () => void;
  openConciergeSession: (id: string) => void;
  deleteConciergeSession: (id: string) => void;
  triggerSystemConciergeSync: (
    summary: string,
    opts?: {
      openInHub?: boolean;
      userDisplayText?: string;
      toastOnDone?: string;
      images?: TurnImageInput[];
      sourceSessionId?: string | null;
    },
  ) => Promise<void>;
  addStudySchedule: (sched: Omit<StudySchedule, 'id' | 'createdAt' | 'lastRunAt'>) => void;
  toggleStudySchedule: (id: string) => void;
  deleteStudySchedule: (id: string) => void;
  triggerStudyScheduleNow: (id: string) => Promise<void>;
  checkDueSchedules: () => void;
  dismissDueSchedule: () => void;
  dismissSwarm: () => void;
}
