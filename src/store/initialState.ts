import type { AcademyStoreState } from './actionContext';
import { buildFallbackSampleDoc, normalizeDoc } from './documentHelpers';
import { initialSeedColor, initialUiMode } from './storeSettings';

const initialDoc = normalizeDoc(buildFallbackSampleDoc());

/** Store 的全部状态初值（不含动作）；每个字段与拆分前保持一致。 */
export const createInitialState = (): AcademyStoreState => ({
  viewMode: 'new-notebook',
  activeSessionId: null,
  selectedExamPaperId: null,
  composerDraft: '',
  mobileSessionPane: 'chat',
  sidebarOpen: typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  chatDrawerOpen: false, // 严格默认关闭
  settingsOpen: false,
  activeTab: 'canvas',
  stepMode: false,
  marqueeMode: false,
  editingCardId: null,
  selectedCardId: null,
  selectedMindmapNodeId: null,
  selectedSlideBlockId: null,
  zoomPct: 100,

  uiMode: initialUiMode,
  seedColor: initialSeedColor,

  notebooks: [],
  doc: initialDoc,
  vaultPath: '',
  skills: [],

  auth: null,
  customProviders: [],
  models: [],
  modelsRefreshing: false,
  config: {
    provider: 'deepseek-official',
    model: 'deepseek-flash',
    reasoningEffort: 'max',
    // 预取 UI 已移除：保留协议字段，但默认关闭预取。
    prefetchNextStep: false,
    proactivity: 'gentle',
    teachingMode: 'general-chat',
    permissionPreset: 'workspace-write',
  },
  speechConfig: {
    asrProvider: 'deepseek-official',
    ttsProvider: 'deepseek-official',
    ttsVoice: 'stella',
    localAsrUrl: 'http://127.0.0.1:8080/v1/audio/transcriptions',
    localAsrModel: 'whisper-1',
    localTtsUrl: 'http://127.0.0.1:8880/v1/audio/speech',
    localTtsModel: 'tts-1',
    localApiKey: '',
    autoReadStepBubble: false,
    cacheEnabled: true,
  },
  speechCacheStats: { asrEntries: 0, ttsEntries: 0, totalBytes: 0 },
  telemetry: {
    turnCount: 0,
    stepCount: 0,
    tokensPerSec: 0,
    totalTokens: 0,
    cacheHitPct: 0,
    contextUsagePct: 0,
    provider: 'deepseek-official',
    model: 'deepseek-flash',
    reasoningEffort: 'max',
  },

  isRunning: false,
  runningSessionId: null,
  runningTurns: {},
  thinkingTurns: {},
  streamingMsgByTurn: {},
  focusBubbleByTurn: {},
  isThinking: false,
  prefetchReady: false,
  activeStepIndex: 0,
  activeBranchStep: null,
  focusTargetCardId: 'card-note-attn',
  focusPose: 'idle',
  focusBubble: null,
  focusManualOffset: { dx: 0, dy: 0 },
  handoverActive: false,
  handoverTitle: null,
  handoverQuestions: [],
  socraticModalOpen: false,
  lessonCompleted: false,
  lessonNextSuggestions: [],
  // The auto-advance toggle is no longer shown; the FastForward slot now
  // belongs to the explicit one-click-complete action. Do not restore a
  // legacy localStorage true value without a visible way to stop it.
  autoAdvanceStep: false,
  autoAdvanceCountdownSec: null,
  autoCompleteSteps: false,
  isTtsSpeaking: false,
  pendingApproval: null,
  pendingQuestion: null,
  activeSwarm: null,
  conciergeRunning: false,
  dueSchedule: null,
  viewingMaterialId: null,
  createModalOpen: false,
  createModalTab: 'menu',
  docUndoStack: [],
  docRedoStack: [],

  chatItems: [
    {
      id: 'welcome-1',
      role: 'assistant',
      text: '欢迎来到 **鲸鲸大学堂**！点击顶部「开始 Step 讲解」让我一步步带你推演当前画布，或在下方随时提问；需要看完整对话与思考链时再展开本抽屉即可。',
      createdAt: new Date().toISOString(),
    },
  ],
  toastMessage: null,
  retryPrompt: null,
  retryBusy: false,
  streamingAssistantId: null,
  pendingTextAsk: null,
});
