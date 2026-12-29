import type { MathBoardSpec } from '@/types/mathboard';

export type PaperTheme = 'dark' | 'light';
export type PaperPattern = 'blank' | 'lined' | 'grid' | 'dot';
export type DigestionState = 'ai-draft' | 'internalized';
export type CardKind = 'note' | 'clip' | 'mindmap' | 'slide-stage' | 'live' | 'text' | 'image';

export interface TurnImageInput {
  mediaType: string;
  base64Data: string;
}

export interface ComposerAttachment {
  id: string;
  kind: 'image' | 'file';
  name: string;
  sizeBytes?: number;
  mediaType: string;
  dataUrl?: string;
  base64Data?: string;
  textContent?: string;
  /** In-memory only. Read one original at a time when archiving a batch. */
  originalFile?: File;
  /** Present when this attachment reuses an already-uploaded NotebookSource (prevents duplicate archiving). */
  existingSourceId?: string;
  sourceKind?: NotebookSource['kind'];
}

export interface MessageAttachmentPreview {
  kind: 'image' | 'file';
  name: string;
  dataUrl?: string;
}
export type ReasoningEffort = 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export type WorkspaceTab = 'canvas' | 'mindmap' | 'slide' | 'exam' | 'flashcard' | 'note' | 'math';
export type StageKind = 'none' | 'canvas' | 'mindmap' | 'slide' | 'exam' | 'flashcard' | 'note' | 'math';
export type TeachingMode =
  | 'general-chat'
  | 'canvas-step'
  | 'mindmap-step'
  | 'slide-step'
  | 'math-step'
  | 'socratic-drill'
  | 'paper-reading'
  | 'exam-mode'
  | 'flashcard-mode'
  | 'concierge';
export type PermissionPreset =
  | 'read-only-safe'
  | 'workspace-write'
  | 'full-access'
  | 'strict-silent';
export type CommandRisk =
  | 'safe-read-only'
  | 'workspace-mutation'
  | 'outside-or-network'
  | 'destructive';
export type SpeechProviderKind = 'deepseek-official' | 'local-api' | 'edge-tts' | 'system';
export type CompanionPose =
  | 'explaining'
  | 'thinking'
  | 'caution'
  | 'celebrating'
  | 'idle'
  | 'writing'
  | 'handover'
  | 'curious';

export interface CanvasCard {
  id: string;
  kind: CardKind;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** True when the learner explicitly resized the card's height; auto-layout preserves it. */
  manualHeight?: boolean;
  markdown: string;
  digestion: DigestionState;
  sourceAnchor?: string | null;
  stepBadge?: number | null;
  revealed: boolean;
  lockedPreview: boolean;
  refDocId?: string | null;
}

export interface CanvasEdge {
  id: string;
  source: string;
  target: string;
  label?: string | null;
  highlighted: boolean;
  animated: boolean;
}

export interface MindmapNode {
  id: string;
  text: string;
  note?: string | null;
  mastery?: DigestionState | null;
  collapsed: boolean;
  imageUrl?: string | null;
  children: MindmapNode[];
}

export interface MindmapDoc {
  id: string;
  title: string;
  root: MindmapNode;
}

export type SlideBlockContent =
  | { kind: 'text'; markdown: string }
  | { kind: 'image'; src: string; caption?: string | null }
  | { kind: 'table'; headers: string[]; rows: string[][] }
  | { kind: 'callout'; title: string; body: string; tone: string };

export type SlideTone = 'amber' | 'cobalt' | 'emerald' | 'rose';
export type SlideShape = 'rect' | 'roundRect' | 'ellipse' | 'triangle' | 'diamond' | 'rightArrow'
  | 'line' | 'arrow' | 'bentConnector3' | 'arc' | 'wave' | 'bracePair';
export interface SlideTextRange { start: number; end: number }
export type SlideTextFormat = Pick<SlideBlockStyle, 'font' | 'ink' | 'highlight' | 'bold' | 'italic' | 'underline' | 'strike' | 'shadow' | 'align' | 'indent'> & { size?: number };
export type SlideTextRun = SlideTextRange & SlideTextFormat;

export interface SlideBlockStyle {
  /** Non-overlapping UTF-16 ranges in the original Markdown. */
  runs?: SlideTextRun[];
  pageNumber?: boolean;
  rounded?: boolean;
  border?: boolean;
  fill?: boolean;
  tone?: SlideTone;
  shape?: SlideShape;
  font?: 'sans' | 'serif' | 'mono' | 'kai';
  ink?: SlideTone;
  highlight?: SlideTone;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  shadow?: boolean;
  align?: 'left' | 'center' | 'right' | 'justify' | 'distribute';
  vertical?: boolean;
  indent?: number;
}

export interface SlideBlock {
  hidden?: boolean;
  locked?: boolean;
  groupId?: string;
  style?: SlideBlockStyle;
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  revealOrder: number;
  /** Optional presentation reveal style; defaults to a gentle rise. */
  revealEffect?: 'fade' | 'rise' | 'wipe' | 'zoom';
  fontScale?: number | null;
  content: SlideBlockContent;
}

export type SlideEffect =
  | 'appear' | 'fade' | 'flyIn' | 'rise' | 'splitIn' | 'wipe' | 'shapeIn'
  | 'wheelIn' | 'randomBarsIn' | 'flipIn' | 'zoom' | 'rotateIn' | 'bounceIn'
  | 'disappear' | 'fadeOut' | 'flyOut' | 'sink' | 'splitOut' | 'wipeOut' | 'shapeOut'
  | 'wheelOut' | 'randomBarsOut' | 'shrinkSpin' | 'shrink' | 'rotateOut' | 'bounceOut'
  | 'pulse' | 'rock' | 'spin' | 'move' | 'arc';
export type SlideTrigger = 'click' | 'load' | 'with' | 'after' | 'object' | 'sentence';
export interface SlideAnimation {
  blockId: string;
  effect: SlideEffect;
  trigger: SlideTrigger;
  durationMs: number;
  delayMs: number;
  sourceId?: string;
  sentence?: number;
  dx?: number;
  dy?: number;
}

export interface SlideTransition {
  effect: 'none' | 'morph' | 'fade' | 'push' | 'wipe' | 'split' | 'reveal' | 'cut' |
    'randomBars' | 'shape' | 'uncover' | 'cover' | 'flash' | 'zoom';
  durationMs: number;
}

export interface SlideFrame {
  /** Skipped during a regular show. The bound Step and page number stay intact. */
  hidden?: boolean;
  /** Missing on legacy pages. An explicit empty list disables all reveals. */
  animations?: SlideAnimation[];
  transition?: SlideTransition;
  id: string;
  title: string;
  blocks: SlideBlock[];
  /** Legacy files only. The bound Step owns the narration. */
  notes?: string | null;
}

export interface SlideDeck {
  theme?: 'paper' | 'academic' | 'dark';
  id: string;
  title: string;
  frames: SlideFrame[];
}

/** One authoritative `stage_point_and_say` beat inside a Step. */
export interface NarrationBeat {
  targetCardId?: string | null;
  pose: CompanionPose;
  /** Authoritative displayed teaching script (Markdown + LaTeX); never TTS text. */
  bubble: string;
  /** Persisted TTS-only read script for this beat, one speech page per line. */
  ttsScript?: string | null;
  /** Converter config signature + `model`/`fallback` readiness marker. */
  ttsScriptSignature?: string | null;
}

export interface FocusState {
  targetCardId?: string | null;
  pose: CompanionPose;
  bubble?: string | null;
  /** Ordered narration beats; each page/anchor comes from the same beat. */
  narrationBeats?: NarrationBeat[];
  /** TTS-only read script for legacy single-bubble Steps (never displayed). */
  ttsBubble?: string | null;
  ttsBubbleSignature?: string | null;
  highlightedEdgeId?: string | null;
  handover: boolean;
}

export interface StepSnapshot {
  /** Stable page binding independent of the focused object and current page number. */
  slideFrameId?: string | null;
  stepIndex: number;
  summary: string;
  canvasRev: number;
  cards: CanvasCard[];
  edges: CanvasEdge[];
  focus: FocusState;
  isFinal?: boolean;
  nextSuggestions?: string[];
  createdAt: string;
  /** Math-board state at this Step (added in 1.0.1-alpha); absent on older snapshots. */
  mathBoard?: MathBoardSpec | null;
  /** Mindmap tree at this Step (1.1.4-alpha); absent on older snapshots. */
  mindmap?: MindmapDoc | null;
}

/** Stage-backed files that can own an independent Step history. */
export type StepHistoryStage = Exclude<StageKind, 'none' | 'exam'>;
/** Archived Step histories of the session's inactive files. The active file's
 * history stays in `steps`; the two are swapped when `switchSessionArtifact` runs. */
/** Keyed by concrete stage-file id (legacy documents may still use stage-kind aliases). */
export type StepHistories = Partial<Record<StepHistoryStage, StepSnapshot[]>> &
  Record<string, StepSnapshot[] | undefined>;
/** Stage-backed files that can have several siblings inside one study session. */
export type StageFileKind = 'canvas' | 'mindmap' | 'math' | 'slide' | 'flashcard';
/**
 * An inactive stage file archived beside the current per-kind active file. The
 * active file's content stays in the legacy top-level stage fields (and in the
 * matching SessionStageData fields) so existing stage editors and AI tools keep
 * working; this snapshot holds the rest of the same-type files + their Steps.
 */
export interface StageFileSnapshot {
  id: string;
  kind: StageFileKind;
  fileName: string;
  updatedAt: string;
  cards?: CanvasCard[] | null;
  edges?: CanvasEdge[] | null;
  pinTags?: PinTag[] | null;
  inkStrokes?: InkStroke[] | null;
  mindmap?: MindmapDoc | null;
  mathBoard?: MathBoardSpec | null;
  slideDeck?: SlideDeck | null;
  flashcardDeck?: FlashcardDeck | null;
  steps: StepSnapshot[];
}
export type StageFileActiveIds = Partial<Record<StageFileKind, string>>;

export interface StepBranchMessage {
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
}

export interface StepBranch {
  id: string;
  parentStepIndex: number;
  label: string;
  messages: StepBranchMessage[];
}

export interface PinTag {
  id: string;
  x: number;
  y: number;
  title: string;
  question: string;
  answer: string;
  askMode: 'text' | 'image';
  thumbnailDataUrl?: string | null;
  createdAt: string;
}

export interface TopicProgress {
  id: string;
  title: string;
  completed: number;
  total: number;
  status: 'strong' | 'needs-work' | 'not-started';
  /** Optional per-topic teaching requirements authored by 教务处, appended after auto-generated topic launch prompts. */
  teachingRequirements?: string | null;
}

export interface FocusLesson {
  id: string;
  category: string;
  title: string;
  prompt: string;
}

export interface NotebookSource {
  id: string;
  title: string;
  kind: 'note' | 'url' | 'pdf' | 'image' | 'code' | 'doc' | 'file';
  content: string;
  filePath?: string | null;
  sizeBytes?: number | null;
  mimeType?: string | null;
  addedAt: string;
}

interface TurnRetryState {
  attemptId: string;
  /** Earliest timeline entry from this model eligible for thinking continuation. */
  thinkingCheckpoint?: { provider: string; model: string; start: number };
  notebookId: string;
  assistantId: string;
  userMessageId: string;
  preparedPrompt: string;
  images: TurnImageInput[];
  failureWarning?: string;
}

export interface SendPromptRetryState extends TurnRetryState {
  sessionId: string | null;
  isNextStep: boolean;
  branchStep: number | null;
  requireStepCommit: boolean;
  initialStepCount: number;
}

export interface ConciergePromptRetryState extends TurnRetryState {
  conciergeSessionId: string;
  savedSourceRefs: string[];
}

export type TurnRecovery = SendPromptRetryState | ConciergePromptRetryState;

export interface SessionMessage {
  id: string;
  role: 'user' | 'assistant' | 'tool';
  text: string;
  reasoning?: string;
  toolName?: string;
  isError?: boolean;
  branchLabel?: string;
  launchedStage?: StageKind;
  isLessonCompleted?: boolean;
  nextSuggestions?: string[];
  thinkingDurationSec?: number;
  attachments?: MessageAttachmentPreview[];
  turnRecovery?: TurnRecovery;
  /** Chronological reasoning/text/tool segments for this assistant turn. */
  timeline?: MessageTimelineEntry[];
  createdAt: string;
}

/**
 * Ordered display segments of one assistant turn.  `reasoning` and `text`
 * entries are appended as deltas arrive; `tool` entries are inserted when a
 * tool starts (`pending: true`) and filled in when it finishes.  Legacy
 * messages have no timeline and fall back to the old aggregated rendering.
 */
export type MessageTimelineEntry =
  | { kind: 'reasoning'; text: string }
  | { kind: 'failure'; text: string }
  | { kind: 'system'; text: string }
  | { kind: 'text'; text: string }
  | {
      kind: 'tool';
      toolCallId: string;
      toolName: string;
      arguments?: string;
      text: string;
      isError?: boolean;
      pending?: boolean;
    };

export interface ExamQuestion {
  id: string;
  kind: 'single-choice' | 'multi-choice' | 'true-false' | 'fill-blank' | 'short-answer';
  stem: string;
  options: string[];
  correctAnswers: string[];
  points: number;
  explanation: string;
  tags: string[];
  userAnswer?: string | null;
  userSelections: string[];
  earnedPoints?: number | null;
  aiFeedback?: string | null;
  flagged?: boolean;
}

export interface ExamPaper {
  id: string;
  title: string;
  subtitle?: string | null;
  /** The learning session that generated/assigned this paper, when known. */
  sourceSessionId?: string | null;
  /** ISO timestamp; legacy papers migrated from examPaper may not have one. */
  createdAt?: string | null;
  durationMinutes: number;
  questions: ExamQuestion[];
  submitted: boolean;
  submittedAt?: string | null;
  totalScore?: number | null;
  maxScore: number;
  overallFeedback?: string | null;
}

export interface FlashcardItem {
  id: string;
  term: string;
  phonetic?: string | null;
  partOfSpeech?: string | null;
  meaning: string;
  explanation: string;
  example?: string | null;
  exampleTranslation?: string | null;
  distractors: string[];
  imageUrl?: string | null;
  illustrationSvg?: string | null;
  tags: string[];
  intervalDays: number;
  easeFactor: number;
  repetitions: number;
  nextReviewAt?: string | null;
  mastery: 'new' | 'learning' | 'review' | 'mastered' | string;
}

export interface FlashcardReviewPlan {
  dailyNewLimit: number;
  dailyReviewLimit: number;
  targetDate?: string | null;
  reminderTime?: string | null;
  streakDays: number;
  strategyNote?: string | null;
}

export interface FlashcardDeck {
  id: string;
  title: string;
  description?: string | null;
  cards: FlashcardItem[];
  reviewPlan: FlashcardReviewPlan;
}

/** User-authored Markdown note file owned by the active session. */
export interface MarkdownNote {
  id: string;
  fileName: string;
  markdown: string;
  updatedAt: string;
}

export interface StudySchedule {
  id: string;
  title: string;
  topic: string;
  prompt: string;
  kind: 'quiz' | 'flashcard-review' | 'socratic-check' | 'lesson-reminder' | string;
  scheduleLabel: string;
  intervalMinutes?: number | null;
  nextRunAt: string;
  lastRunAt?: string | null;
  enabled: boolean;
  createdAt: string;
  /** The learning session that created this task, if any. */
  sourceSessionId?: string | null;
}

export interface SwarmWorkerStatus {
  id: string;
  role: string;
  task: string;
  status: 'running' | 'done' | 'error';
  preview: string;
  output: string;
  elapsedMs: number;
}

export interface SwarmUpdateEvent {
  swarmId: string;
  goal: string;
  workers: SwarmWorkerStatus[];
  finished: boolean;
}

export interface SessionStageData {
  cards: CanvasCard[];
  edges: CanvasEdge[];
  mindmap: MindmapDoc;
  slideDeck: SlideDeck;
  examPaper?: ExamPaper | null;
  flashcardDeck?: FlashcardDeck | null;
  /** Markdown note files belonging to this session (multiple files per session). */
  notes?: MarkdownNote[] | null;
  activeNoteId?: string | null;
  /** Working copy of the session's math drawing board (math step stage). */
  mathBoard?: MathBoardSpec | null;
  steps: StepSnapshot[];
  /** Other file histories; `steps` above always belongs to the active file. */
  stepHistories?: StepHistories | null;
  /** Additional inactive same-type stage files (in MRU archive order). */
  stageFiles?: StageFileSnapshot[] | null;
  /** Current per-kind active file id; one top-level stage field is its content. */
  stageFileActiveIds?: StageFileActiveIds | null;
  /** Stable display filenames for the per-kind active files. */
  stageFileActiveNames?: Partial<Record<StageFileKind, string>> | null;
  branches: StepBranch[];
  pinTags: PinTag[];
  inkStrokes?: InkStroke[];
}

export interface ConciergeSession {
  id: string;
  title: string;
  isSystem?: boolean;
  messages: SessionMessage[];
  updatedAt: string;
}

/**
 * Per-session UI snapshot. Persisted as opaque JSON (`StudySession.viewState`)
 * so switching away and back restores an in-progress step explanation,
 * handover prompt and pending approval/question instead of resetting the view.
 */
export interface SessionViewState {
  stepMode: boolean;
  activeStepIndex: number;
  focusTargetCardId: string | null;
  focusPose: CompanionPose;
  focusBubble: string | null;
  lessonCompleted: boolean;
  lessonNextSuggestions: string[];
  handoverActive: boolean;
  handoverTitle: string | null;
  handoverQuestions: AskUserQuestionItem[];
  socraticModalOpen: boolean;
  pendingApproval?: CommandApprovalRequest | null;
  pendingQuestion?: AskUserRequest | null;
  /** Set only on hidden follow-up fork sessions that belong to a Step mode mainline session. */
  branchParentSessionId?: string | null;
  branchParentStepIndex?: number | null;
  /** Explicit ownership kind; legacy forks without it are Step follow-ups. */
  branchKind?: 'step-followup' | 'teaching-task' | null;
  /** Mainline assistant message whose "进入此分支" button opens this branch. */
  branchParentMessageId?: string | null;
  branchTitle?: string | null;
  branchTask?: string | null;
  branchCourseArrangement?: string | null;
  /** Exact composed user prompt saved at delegation time; sent only when the learner explicitly enters this branch. */
  branchInitialPrompt?: string | null;
  /** Compatibility with saved tasks from versions that assigned extra skills. */
  branchSkills?: string[] | null;
  /** Reset destination. Prompt-only tasks start with 'none' even after opening a file. */
  branchTargetStage?: StageKind | null;
  /** Original parent stage/mode captured at Step-fork creation for deterministic reset. */
  branchOriginStage?: StageKind | null;
  branchOriginTeachingMode?: TeachingMode | null;
  branchProduction?: 'queued' | 'running' | 'done' | 'error' | null;
  /**
   * Mainline-only links rendered immediately after the assistant message that
   * delegated each teaching task. Keyed by mainline message id.
   */
  teachingBranchLinks?: Record<string, TeachingBranchLink[]>;
}

/** A concrete teaching task delegated by the mainline to its own branch session. */
export interface TeachingBranchLink {
  sessionId: string;
  title: string;
  task: string;
  targetStage?: StageKind;
}

export interface StudySession {
  id: string;
  title: string;
  teachingMode: TeachingMode;
  activeStage: StageKind;
  messages: SessionMessage[];
  stageData?: SessionStageData | null;
  viewState?: SessionViewState | null;
  updatedAt: string;
}

export interface InkStroke {
  id: string;
  tool: 'ballpoint' | 'highlighter' | 'shape' | string;
  color: string;
  widthMm: number;
  opacity: number;
  points: [number, number, number][];
  shape?: string | null;
  pageIndex?: number | null;
}

export interface MaterialStickyNote {
  id: string;
  pageIndex: number;
  xPct: number;
  yPct: number;
  text: string;
  color: string;
  createdAt: string;
}

export interface MaterialAnnotationFile {
  strokes: InkStroke[];
  stickyNotes: MaterialStickyNote[];
}

export interface MaterialSection {
  index: number;
  title: string;
  blocks: string[];
  tables: string[][][];
  notes?: string | null;
}

export interface MaterialViewPayload {
  source: NotebookSource;
  renderKind: 'pdf' | 'image' | 'docx' | 'pptx' | 'text';
  binaryBase64?: string | null;
  sections: MaterialSection[];
  annotations: MaterialAnnotationFile;
}

export interface CanvasDocument {
  id: string;
  title: string;
  revision: number;
  paperTheme: PaperTheme;
  paperPattern: PaperPattern;
  cards: CanvasCard[];
  edges: CanvasEdge[];
  mindmap: MindmapDoc;
  slideDeck: SlideDeck;
  examPaper?: ExamPaper | null;
  /** Per-notebook exam collection. Legacy `examPaper` fields migrate here. */
  examPapers?: ExamPaper[];
  flashcardDeck?: FlashcardDeck | null;
  /** Working copies of the active session's Markdown note files. */
  notes?: MarkdownNote[] | null;
  activeNoteId?: string | null;
  /** Working copy of the active session's math drawing board. */
  mathBoard?: MathBoardSpec | null;
  steps: StepSnapshot[];
  /** Other file histories; `steps` above always belongs to the active file. */
  stepHistories?: StepHistories | null;
  /** Additional inactive same-type stage files (in MRU archive order). */
  stageFiles?: StageFileSnapshot[] | null;
  /** Current per-kind active file id; one top-level stage field is its content. */
  stageFileActiveIds?: StageFileActiveIds | null;
  /** Stable display filenames for the per-kind active files. */
  stageFileActiveNames?: Partial<Record<StageFileKind, string>> | null;
  branches: StepBranch[];
  pinTags: PinTag[];
  inkStrokes: InkStroke[];
  topics: TopicProgress[];
  /** Optional notebook-wide teaching requirements authored by 教务处, appended after auto-generated topic launch prompts. */
  teachingRequirements?: string | null;
  focusLessons: FocusLesson[];
  sources: NotebookSource[];
  sessions: StudySession[];
  conciergeMessages?: SessionMessage[];
  conciergeSessions?: ConciergeSession[];
  activeConciergeSessionId?: string | null;
  schedules?: StudySchedule[];
  activeSessionId?: string | null;
}

export interface NotebookMeta {
  id: string;
  title: string;
  icon: string;
  updatedAt: string;
}

export interface AuthStatusView {
  deepseekAccountSignedIn: boolean;
  deepseekAccountEmail?: string | null;
  deepseekAccountName?: string | null;
  deepseekAccountSource?: string | null;
  oauthInProgress?: boolean;
  deepseekApiKeyConfigured: boolean;
  deepseekApiKeySource?: string | null;
  opencodeGoConfigured: boolean;
  opencodeGoSource?: string | null;
  opencodeGoBaseUrl: string;
  readDshCompat: boolean;
  storageBackend: string;
}

export interface CustomProviderConfig {
  id: string;
  name: string;
  protocol: 'open-ai-completions' | 'anthropic-messages';
  baseUrl: string;
  models: string[];
  apiKeyConfigured: boolean;
}

export interface ModelDescriptor {
  provider: string;
  id: string;
  name: string;
  contextWindow: number;
  supportsReasoning: boolean;
  supportedEfforts?: ReasoningEffort[];
  defaultEffort?: ReasoningEffort | null;
  maxOutputTokens?: number | null;
  inputModalities?: string[];
  supportsInHistorySystem: boolean;
  protocol: 'anthropic-messages' | 'open-ai-completions';
  fromApi?: boolean;
}

export type WebSearchProvider = 'auto' | 'anysearch' | 'deepseek-official';

export interface RuntimeConfig {
  provider: string;
  model: string;
  reasoningEffort: ReasoningEffort;
  prefetchNextStep: boolean;
  proactivity: 'silent' | 'gentle' | 'exam';
  teachingMode: TeachingMode;
  permissionPreset?: PermissionPreset;
  selectiveSkills?: string[];
  webSearchProvider?: WebSearchProvider;
  /** Selected model's context window in tokens (Rust falls back to 1,048,576 for legacy configs). */
  contextWindow?: number;
  /** Selected model's max output tokens; null lets the runtime derive the output reserve. */
  maxOutputTokens?: number | null;
  /** Ephemeral read-script converter model, independent from the teaching model. */
  ttsScriptProvider: string;
  ttsScriptModel: string;
  ttsScriptReasoningEffort: ReasoningEffort;
}

export interface CommandApprovalRequest {
  requestId: string;
  command: string;
  cwd: string;
  risk: CommandRisk;
  reason: string;
  matchedRule: string;
  preset: PermissionPreset;
  /** Backend wall-clock deadline (epoch ms); absent only in legacy persisted requests. */
  expiresAtMs?: number;
}

export type ApprovalDecision =
  | { outcome: 'allowed-once' }
  | { outcome: 'rejected'; reason?: string | null };

export interface AskUserOption {
  label: string;
  description?: string | null;
}

export interface AskUserQuestionItem {
  id: string;
  question: string;
  hint?: string | null;
  options: AskUserOption[];
  allowMultiple: boolean;
  allowCustom: boolean;
  placeholder?: string | null;
}

export interface AskUserRequest {
  requestId: string;
  title?: string | null;
  mode?: 'socratic' | 'choice' | string | null;
  question: string;
  options: AskUserOption[];
  allowMultiple: boolean;
  allowCustom: boolean;
  targetCardId?: string | null;
  questions?: AskUserQuestionItem[];
}

export interface AskUserQuestionAnswer {
  id: string;
  question?: string;
  selected: string[];
  customText?: string | null;
}

export interface AskUserAnswer {
  selected: string[];
  customText?: string | null;
  dismissed: boolean;
  answers?: AskUserQuestionAnswer[];
}

export interface SpeechConfig {
  asrProvider: SpeechProviderKind;
  ttsProvider: SpeechProviderKind;
  ttsVoice: string;
  localAsrUrl: string;
  localAsrModel: string;
  localTtsUrl: string;
  localTtsModel: string;
  localApiKey: string;
  autoReadStepBubble: boolean;
  cacheEnabled: boolean;
}

export interface SpeechCacheStats {
  asrEntries: number;
  ttsEntries: number;
  totalBytes: number;
}

export interface AsrResult {
  text: string;
  cached: boolean;
  provider: string;
}

export interface TtsResult {
  audioBase64: string;
  mimeType: string;
  cached: boolean;
  provider: string;
}

/** One-shot result from the isolated background read-script converter. */
export interface TtsReadScript {
  spokenText: string;
  provider: string;
  model: string;
}

export interface CompactionReport {
  shadowedMessages: number;
  remainingMessages: number;
  summaryPreview: string;
}

export interface PinAskResult {
  pin: PinTag;
  document: CanvasDocument;
}

export interface TelemetryStats {
  turnCount: number;
  stepCount: number;
  usageStep?: number | null;
  tokensPerSec: number;
  totalTokens: number;
  cacheHitPct: number;
  contextUsagePct: number;
  provider: string;
  model: string;
  reasoningEffort: ReasoningEffort;
  notebookId?: string | null;
  sessionId?: string | null;
}

export interface SkillMetadata {
  name: string;
  description: string;
  source: string;
  rank: number;
  modelInvocable: boolean;
  userInvocable: boolean;
  baseDir: string;
  filePath: string;
}

export interface ChatDrawerItem {
  id: string;
  role: 'user' | 'assistant' | 'tool';
  text: string;
  reasoning?: string;
  toolName?: string;
  isError?: boolean;
  branchLabel?: string;
  launchedStage?: StageKind;
  isLessonCompleted?: boolean;
  nextSuggestions?: string[];
  thinkingDurationSec?: number;
  attachments?: MessageAttachmentPreview[];
  turnRecovery?: TurnRecovery;
  timeline?: MessageTimelineEntry[];
  createdAt: string;
}

export type StudyUiEffect =
  | { kind: 'canvas-mutated'; document: CanvasDocument; focusTargetId?: string | null }
  | { kind: 'focus-camera'; targetCardId: string }
  | { kind: 'point-and-say'; targetCardId?: string | null; pose: CompanionPose; bubble: string }
  | { kind: 'trace-path'; edgeId: string }
  | { kind: 'reveal-layer'; upToStep: number }
  | { kind: 'step-committed'; snapshot: StepSnapshot }
  | {
      kind: 'handover-control';
      targetCardId?: string | null;
      prompt: string;
      title?: string | null;
      questions?: AskUserQuestionItem[];
    }
  | { kind: 'open-lab'; labId: string; title: string; reason: string }
  | { kind: 'lab-updated'; labId: string }
  | { kind: 'open-stage'; stage: StageKind; title: string; reason: string }
  | {
      kind: 'session-created';
      sessionId: string;
      title: string;
      initialPrompt?: string | null;
      autoOpen: boolean;
    }
  | {
      kind: 'session-resumed';
      sessionId: string;
      title: string;
      followUpPrompt?: string | null;
      targetStage?: StageKind | null;
      skills?: string[];
      autoOpen: boolean;
    }
  | {
      kind: 'teaching-branch-created';
      sessionId: string;
      title: string;
      task: string;
      courseArrangement: string;
      initialPrompt: string;
    };

export interface VisualInspectRequest {
  requestId: string;
  stage: 'slide' | 'mindmap' | 'pdf-page' | string;
  frameIndex?: number | null;
  frameId?: string | null;
  frameTitle?: string | null;
  slideFrame?: SlideFrame | null;
  mindmap?: MindmapDoc | null;
  notebookId?: string | null;
  pdfBase64?: string | null;
  pageNumber?: number | null;
  sourceTitle?: string | null;
  /** MathBoardSpec snapshot rendered to an image for AI self-correction. */
  mathBoard?: MathBoardSpec | null;
}

export interface VisualInspectResult {
  mediaType: string;
  imageBase64: string;
  diagnostics: string;
}

export type RuntimeEvent =
  | { type: 'turn-started'; turn: number }
  | { type: 'thinking-started' }
  | { type: 'reasoning-delta'; delta: string }
  | { type: 'text-delta'; delta: string }
  | { type: 'tool-preparing' | 'tool-started'; id: string; name: string; arguments?: string }
  | { type: 'tool-finished'; outcome: { toolCallId: string; toolName: string; content: string; isError: boolean; lessonCompleted?: boolean } }
  | { type: 'ui-effect'; effect: StudyUiEffect }
  | { type: 'telemetry'; stats: TelemetryStats }
  | { type: 'compacted'; report: CompactionReport }
  | { type: 'command-approval-required'; request: CommandApprovalRequest }
  | { type: 'ask-user-required'; request: AskUserRequest }
  | { type: 'lab-test-required'; request: import('@/utils/interactiveLab/types').LabTestRequest }
  | { type: 'lab-test-closed'; requestId: string }
  | { type: 'visual-inspect-required'; request: VisualInspectRequest }
  | { type: 'swarm-update'; update: SwarmUpdateEvent }
  | { type: 'turn-finished'; stepCommitted: boolean; handover: boolean; lessonCompleted?: boolean }
  | { type: 'step-draft-discarded'; message: string }
  | { type: 'error'; message: string };
