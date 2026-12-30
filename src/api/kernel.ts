import type { Lab, LabManifest, LabResult } from '@/utils/interactiveLab/types';
import { attachmentKind } from '@/utils/attachmentPolicy';
import type { PrefetchChatProjection, PrefetchRecord, PrefetchRegistration } from '@/types/prefetch';
import { invoke, Channel, Resource } from '@tauri-apps/api/core';
import { streamNotebookZip } from '@/utils/notebookDrop';
import { buildIpcChunkPayload, streamFileChunks } from '@/utils/fileChunks';
import { open, save } from '@tauri-apps/plugin-dialog';
import { retryWithBackoff } from '@/utils/retry';
import { createTurnDelivery, nextLaunches } from './turnDelivery';
import { createLatestSaveQueue } from './documentSaveQueue';
import { APP_VERSION } from '@/constants/version';
import type {
  ApprovalDecision,
  AskUserAnswer,
  AsrResult,
  AuthStatusView,
  CanvasDocument,
  CompactionReport,
  CustomProviderConfig,
  MaterialAnnotationFile,
  MaterialViewPayload,
  ModelDescriptor,
  NotebookMeta,
  NotebookSource,
  PermissionPreset,
  PinAskResult,
  RuntimeConfig,
  RuntimeEvent,
  SessionMessage,
  SkillMetadata,
  SpeechCacheStats,
  SpeechConfig,
  TelemetryStats,
  TtsResult,
  TtsReadScript,
  TurnImageInput,
  TurnRecovery,
  VisualInspectResult,
} from '@/types/models';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/**
 * Automatic retry for small, idempotent, read-only invokes only (3 attempts total:
 * immediate, +300ms, +800ms). Re-throws the original error when the budget is spent.
 * NEVER use for turns, compaction, exports, saves, deletes, TTS/ASR or config writes.
 */
export function invokeWithRetry<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  return retryWithBackoff(() => invoke<T>(command, args));
}

export async function getAuthStatus(): Promise<AuthStatusView> {
  if (!isTauriRuntime()) {
    return {
      deepseekAccountSignedIn: false,
      deepseekApiKeyConfigured: false,
      opencodeGoConfigured: false,
      opencodeGoBaseUrl: 'https://opencode.ai/zen/go/v1',
      readDshCompat: true,
      storageBackend: 'Web Preview',
    };
  }
  return invokeWithRetry<AuthStatusView>('get_auth_status');
}

export async function setApiKey(refName: string, apiKey: string): Promise<AuthStatusView> {
  return invoke<AuthStatusView>('set_api_key', { refName, apiKey });
}

export async function setDshCompat(enabled: boolean): Promise<AuthStatusView> {
  return invoke<AuthStatusView>('set_dsh_compat', { enabled });
}

export async function setOpenCodeBaseUrl(baseUrl: string): Promise<AuthStatusView> {
  return invoke<AuthStatusView>('set_opencode_base_url', { baseUrl });
}

export async function startDeepSeekSignIn(): Promise<{
  attemptId: string;
  authorizeUrl: string;
  redirectUri: string;
}> {
  return invoke('start_deepseek_sign_in');
}

export async function signOutDeepSeek(): Promise<AuthStatusView> {
  return invoke<AuthStatusView>('sign_out_deepseek');
}

export async function cancelDeepSeekSignIn(): Promise<AuthStatusView> {
  return invoke<AuthStatusView>('cancel_deepseek_sign_in');
}

export async function testProviderConnection(provider: string): Promise<string> {
  return invokeWithRetry<string>('test_provider_connection', { provider });
}

export async function testWebSearch(providerMode?: string): Promise<string> {
  if (!isTauriRuntime()) return 'Web 预览模式：AnySearch 匿名搜索将在客户端运行';
  return invokeWithRetry<string>('test_web_search', { providerMode: providerMode ?? null });
}

export async function listCustomProviders(): Promise<CustomProviderConfig[]> {
  if (!isTauriRuntime()) return [];
  return invokeWithRetry<CustomProviderConfig[]>('list_custom_providers');
}

export async function upsertCustomProvider(
  config: CustomProviderConfig,
  apiKey?: string,
): Promise<CustomProviderConfig[]> {
  if (!isTauriRuntime()) return [config];
  return invoke<CustomProviderConfig[]>('upsert_custom_provider', {
    config,
    apiKey: apiKey && apiKey.trim().length > 0 ? apiKey.trim() : null,
  });
}

export async function deleteCustomProvider(id: string): Promise<CustomProviderConfig[]> {
  if (!isTauriRuntime()) return [];
  return invoke<CustomProviderConfig[]>('delete_custom_provider', { id });
}

/** Clear one custom provider's stored key without deleting its configuration. */
export async function clearCustomProviderKey(id: string): Promise<CustomProviderConfig[]> {
  return invoke<CustomProviderConfig[]>('clear_custom_provider_key', { id });
}

export async function listModels(forceRefresh = false): Promise<ModelDescriptor[]> {
  if (!isTauriRuntime()) {
    return [
      {
        provider: 'deepseek-official',
        id: 'deepseek-flash',
        name: 'DeepSeek-V4.1-Flash',
        contextWindow: 1_048_576,
        supportsReasoning: true,
        supportedEfforts: ['off', 'low', 'high', 'max'],
        defaultEffort: 'high',
        maxOutputTokens: 65_536,
        inputModalities: ['text', 'image'],
        supportsInHistorySystem: true,
        protocol: 'anthropic-messages',
        fromApi: false,
      },
      {
        provider: 'deepseek-official',
        id: 'deepseek-v4-pro',
        name: 'DeepSeek-V4-Pro',
        contextWindow: 1_048_576,
        supportsReasoning: true,
        supportedEfforts: ['off', 'low', 'high', 'max'],
        defaultEffort: 'high',
        maxOutputTokens: 65_536,
        inputModalities: ['text'],
        supportsInHistorySystem: true,
        protocol: 'anthropic-messages',
        fromApi: false,
      },
      {
        provider: 'opencode-go',
        id: 'claude-sonnet-4-5',
        name: 'Claude Sonnet 4.5 (opencode-go)',
        contextWindow: 200_000,
        supportsReasoning: true,
        supportedEfforts: ['off', 'low', 'medium', 'high', 'max'],
        defaultEffort: 'high',
        maxOutputTokens: 16_384,
        inputModalities: ['text', 'image'],
        supportsInHistorySystem: false,
        protocol: 'anthropic-messages',
        fromApi: false,
      },
      {
        provider: 'opencode-go',
        id: 'kimi-k2.5',
        name: 'Kimi K2.5 (opencode-go)',
        contextWindow: 256_000,
        supportsReasoning: true,
        supportedEfforts: ['off', 'low', 'medium', 'high'],
        defaultEffort: 'high',
        maxOutputTokens: 16_384,
        inputModalities: ['text'],
        supportsInHistorySystem: false,
        protocol: 'open-ai-completions',
        fromApi: false,
      },
    ];
  }
  return invokeWithRetry<ModelDescriptor[]>('list_models', { forceRefresh });
}

export async function probeProviderModels(args: {
  protocol: string;
  baseUrl: string;
  apiKey?: string | null;
  providerId?: string | null;
}): Promise<ModelDescriptor[]> {
  if (!isTauriRuntime()) return [];
  return invokeWithRetry<ModelDescriptor[]>('probe_provider_models', {
    protocol: args.protocol,
    baseUrl: args.baseUrl,
    apiKey: args.apiKey && args.apiKey.trim().length > 0 ? args.apiKey.trim() : null,
    providerId: args.providerId ?? null,
  });
}

export async function getRuntimeConfig(): Promise<RuntimeConfig> {
  if (!isTauriRuntime()) {
    return {
      provider: 'deepseek-official',
      model: 'deepseek-flash',
      reasoningEffort: 'max',
      prefetchNextStep: true,
      proactivity: 'gentle',
      teachingMode: 'general-chat',
      permissionPreset: 'workspace-write',
      ttsScriptProvider: 'deepseek-official',
      ttsScriptModel: 'deepseek-flash',
      ttsScriptReasoningEffort: 'low',
    };
  }
  return invokeWithRetry<RuntimeConfig>('get_runtime_config');
}

export async function getSessionTelemetry(notebookId: string, sessionId: string): Promise<TelemetryStats> {
  if (!isTauriRuntime()) return { turnCount: 0, stepCount: 0, tokensPerSec: 0, totalTokens: 0, cacheHitPct: 0, contextUsagePct: 0, provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'max', notebookId, sessionId };
  return invokeWithRetry<TelemetryStats>('get_session_telemetry', { notebookId, sessionId });
}

export async function getTelemetry(): Promise<TelemetryStats> {
  if (!isTauriRuntime()) {
    return {
      turnCount: 0,
      stepCount: 0,
      tokensPerSec: 0,
      totalTokens: 0,
      cacheHitPct: 0,
      contextUsagePct: 0,
      provider: 'deepseek-official',
      model: 'deepseek-flash',
      reasoningEffort: 'max',
    };
  }
  return invokeWithRetry<TelemetryStats>('get_telemetry');
}

export async function compactSession(
  notebookId?: string | null,
  sessionId?: string | null,
): Promise<CompactionReport> {
  if (!isTauriRuntime()) {
    return {
      shadowedMessages: 0,
      remainingMessages: 1,
      summaryPreview: '浏览器预览模式：桌面端运行将自动裁剪工具日志并调用模型浓缩历史。',
    };
  }
  return invoke<CompactionReport>('compact_session', {
    notebookId: notebookId ?? null,
    sessionId: sessionId ?? null,
  });
}

export async function clearSessionState(notebookId: string, sessionId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('clear_session_state', { notebookId, sessionId });
}

/** Fork the internal model context for a Step follow-up branch (snapshot at fork time). */
export async function forkSessionState(
  notebookId: string,
  parentSessionId: string,
  childSessionId: string,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('fork_session_state', {
    notebookId,
    parentSessionId,
    childSessionId,
  });
}

export async function askRegionPin(args: {
  x: number;
  y: number;
  question: string;
  askMode: 'text' | 'image';
  selectedText?: string;
  imageBase64?: string;
  notebookId?: string | null;
  sessionId?: string | null;
}): Promise<PinAskResult> {
  return invoke<PinAskResult>('ask_region_pin', {
    x: args.x,
    y: args.y,
    question: args.question,
    askMode: args.askMode,
    selectedText: args.selectedText ?? null,
    imageBase64: args.imageBase64 ?? null,
    notebookId: args.notebookId ?? null,
    sessionId: args.sessionId ?? null,
  });
}

export async function getSpeechConfig(): Promise<SpeechConfig> {
  if (!isTauriRuntime()) {
    return {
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
    };
  }
  return invokeWithRetry<SpeechConfig>('get_speech_config');
}

export async function updateSpeechConfig(config: SpeechConfig): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('update_speech_config', { config });
}

export async function getSpeechCacheStats(): Promise<SpeechCacheStats> {
  if (!isTauriRuntime()) {
    return { asrEntries: 0, ttsEntries: 0, totalBytes: 0 };
  }
  return invokeWithRetry<SpeechCacheStats>('get_speech_cache_stats');
}

export async function clearSpeechCache(): Promise<SpeechCacheStats> {
  if (!isTauriRuntime()) {
    return { asrEntries: 0, ttsEntries: 0, totalBytes: 0 };
  }
  return invoke<SpeechCacheStats>('clear_speech_cache');
}

export async function transcribeAudio(wavBytes: Uint8Array): Promise<AsrResult> {
  return invoke<AsrResult>('transcribe_audio', { wavBytes: Array.from(wavBytes) });
}

export async function synthesizeSpeech(text: string, voice?: string, notebookId?: string): Promise<TtsResult> {
  return invoke<TtsResult>('synthesize_speech', {
    text,
    voice: voice ?? null,
    notebookId: notebookId ?? null,
  });
}

/**
 * Convert a displayed script once in a fresh, stateless background model call.
 * No teaching history or model output is persisted; callers keep only bounded
 * in-memory derived text for repeated playback.
 */
export async function convertTtsReadScript(text: string, requestId: string): Promise<TtsReadScript> {
  if (!isTauriRuntime()) {
    return { spokenText: text, provider: 'browser-preview', model: '' };
  }
  return invoke<TtsReadScript>('convert_tts_read_script', { text, requestId });
}

/** Stop only these ephemeral read-script conversions; teaching turns stay alive. */
export async function cancelTtsReadScript(requestIds: string[]): Promise<void> {
  if (!isTauriRuntime() || requestIds.length === 0) return;
  await invoke('cancel_tts_read_script', { requestIds });
}

export async function getAppVersion(): Promise<string> {
  if (!isTauriRuntime()) return APP_VERSION;
  return invokeWithRetry<string>('get_app_version');
}

// Preserve UI order even when two settings changes race on the IPC bridge.
let configWrite = Promise.resolve();
export function flushRuntimeConfig(): Promise<void> {
  return configWrite;
}

export async function updateRuntimeConfig(config: RuntimeConfig): Promise<void> {
  if (!isTauriRuntime()) return;
  configWrite = configWrite.catch(() => undefined).then(() =>
    invoke<void>('update_runtime_config', { config }),
  );
  await configWrite;
}

export async function listNotebooks(): Promise<NotebookMeta[]> {
  if (!isTauriRuntime()) return [];
  return invokeWithRetry<NotebookMeta[]>('list_notebooks');
}

export async function loadNotebook(notebookId: string, options?: { snapshotOnly: boolean }): Promise<CanvasDocument> {
  return invoke<CanvasDocument>('load_notebook', { notebookId, snapshotOnly: options?.snapshotOnly ?? false });
}

export async function createNotebook(title: string): Promise<CanvasDocument> {
  return invoke<CanvasDocument>('create_notebook', { title });
}

// Serialize whole-document writes. Rapid edits (typing in a note, dragging a
// Slide block, streaming UI effects) fire many fire-and-forget save_document
// invokes; without ordering a slower earlier write could overwrite a newer one.
export type SaveErrorListener = (message: string, error: unknown) => void;
let saveErrorListener: SaveErrorListener | null = null;
export function setSaveErrorListener(listener: SaveErrorListener | null): void {
  saveErrorListener = listener;
}

// A snapshot taken during removal can have the same revision as the native
// commit. Carry its own dependencies through debounce and retries.
type Removal = { notebookId: string; sourceId: string; done: Promise<void> };
const materialRemovals = new Set<Removal>();
let failedSaveNotebook: string | undefined;
const documentSaveQueue = createLatestSaveQueue<{ document: CanvasDocument; removals?: Removal[] }>({
  write: async ({ document, removals }) => {
    if (removals?.length) {
      const results = await Promise.allSettled(removals.map(r => r.done));
      const deleted = new Set(removals.filter((_, i) => results[i].status === 'fulfilled').map(r => r.sourceId));
      if (deleted.size) document = { ...document, sources: document.sources?.filter(s => !deleted.has(s.id)) };
    }
    await invoke<void>('save_document', { document });
    if (failedSaveNotebook === document.id) failedSaveNotebook = undefined;
  },
  // Coalesce edits made in the same few frames; a failed write is surfaced
  // through the registered UI listener instead of being silently swallowed.
  // Coalesce rapid typing/slider drags while navigation and background/close
  // paths flush explicitly. This cuts repeated whole-document flash writes.
  delayMs: 200,
  // Filesystem writes are idempotent (whole snapshot). Retry transient I/O
  // failures with backoff; only the final failure reaches the UI listener.
  maxRetries: 2,
  retryDelayMs: 80,
  onError: (error, { document }) => {
    failedSaveNotebook = document.id;
    console.error('[save_document] 保存失败:', error);
    saveErrorListener?.(`文档保存失败：${String(error)}。当前修改仍在内存中，请检查存储空间后重试。`, error);
  },
});

/** Latest-wins coalesced document persistence; resolves to whether the write succeeded. */
export function saveDocument(document: CanvasDocument): Promise<boolean> {
  if (!isTauriRuntime()) return Promise.resolve(true);
  const removals = materialRemovals.size
    ? [...materialRemovals].filter(r => r.notebookId === document.id) : undefined;
  return documentSaveQueue.enqueue({ document, removals });
}

/** Await pending document persistence before destructive navigation/export. */
export async function flushDocumentSaves(): Promise<void> {
  if (materialRemovals.size) await Promise.allSettled([...materialRemovals].map(r => r.done));
  await Promise.all([documentSaveQueue.flush(), ...annotationWrites.values()]);
}

// Hub edits have no active session to save during navigation. If an earlier
// attempt failed, an explicit retry must use the current in-memory document.
export async function flushBeforeNotebookChange(document: CanvasDocument): Promise<void> {
  if (failedSaveNotebook === document.id && isTauriRuntime()) void saveDocument(document);
  await flushDocumentSaves();
  if (failedSaveNotebook === document.id) throw new Error('当前笔记本保存失败，修改仍在内存中，请重试');
}

export async function flushPrefetchChat(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>('flush_prefetch_chat');
}

export async function saveTurnProgress(turn: TurnRecovery, row: SessionMessage, stopped: boolean) {
  const sessionId = 'sessionId' in turn ? turn.sessionId : turn.conciergeSessionId;
  if (!sessionId || !isTauriRuntime()) return;
  try {
    await invoke('save_turn_progress', {
      notebookId: turn.notebookId, sessionId, concierge: 'conciergeSessionId' in turn,
      attemptId: turn.attemptId, assistant: { ...row, turnRecovery: undefined }, stopped,
    });
  } catch (error) {
    saveErrorListener?.(`保存回复进度失败：${String(error)}`, error);
  }
}

export async function deleteNotebook(notebookId: string): Promise<{
  notebooks: NotebookMeta[];
  nextDocument: CanvasDocument | null;
}> {
  if (!isTauriRuntime()) {
    return { notebooks: [], nextDocument: null };
  }
  return invoke<{ notebooks: NotebookMeta[]; nextDocument: CanvasDocument | null }>(
    'delete_notebook',
    { notebookId },
  );
}

export async function renameNotebook(
  notebookId: string,
  title: string,
): Promise<{
  notebooks: NotebookMeta[];
  document: CanvasDocument | null;
}> {
  if (!isTauriRuntime()) {
    return { notebooks: [], document: null };
  }
  return invoke<{ notebooks: NotebookMeta[]; document: CanvasDocument }>(
    'rename_notebook',
    { notebookId, title },
  );
}

export async function getVaultPath(): Promise<string> {
  if (!isTauriRuntime()) return '本地预览模式（未连接 Tauri 宿主）';
  return invokeWithRetry<string>('get_vault_path');
}

export async function listSkills(): Promise<SkillMetadata[]> {
  if (!isTauriRuntime()) return [];
  return invokeWithRetry<SkillMetadata[]>('list_skills');
}

export async function runAgentTurn(
  prompt: string,
  isNextStep: boolean,
  branchParentStep: number | null,
  onEvent: (event: RuntimeEvent) => void,
  options?: {
    notebookId?: string | null;
    sessionId?: string | null;
    assistantMsgId?: string | null;
    images?: TurnImageInput[] | null;
    /** Next-step transaction: publish staged edits only after successful commit_step. */
    requireStepCommit?: boolean;
    /** Explicit user retry: runtime resumes the failed turn without re-appending its prompt. */
    retry?: boolean;
    retryContext?: TurnRetryContext | null;
  },
): Promise<void> {
  const channel = new Channel<RuntimeEvent>();
  const delivery = createTurnDelivery(onEvent);
  channel.onmessage = delivery.receive;
  const sent = await invoke<number>('run_agent_turn', {
    prompt,
    isNextStep,
    branchParentStep,
    notebookId: options?.notebookId ?? null,
    sessionId: options?.sessionId ?? null,
    assistantMsgId: options?.assistantMsgId ?? null,
    images: options?.images ?? null,
    requireStepCommit: options?.requireStepCommit ?? false,
    retry: options?.retry ?? false,
    retryContext: options?.retry ? (options.retryContext ?? null) : null,
    onEvent: channel,
  });
  await delivery.drain(sent);
}

/** Partial turn facts sent only on an explicit retry; never used for automatic retries. */
export interface TurnRetryContext {
  hasPartial: boolean;
  partialText?: string;
  hasToolProgress?: boolean;
  userMessageId?: string;
  attemptId?: string;
}

// A mode change can race the native registration before the store has a job ID.
const registeringPrefetch = new Set<{ notebookId: string; sessionId: string }>();

export function isPrefetchRegistering(notebookId: string, sessionId: string) {
  for (const request of registeringPrefetch) {
    if (request.notebookId === notebookId && request.sessionId === sessionId) return true;
  }
  return false;
}

/**
 * Start (or reuse) speculative next-Step roll-out while the learner reads the current Step.
 * The acknowledgement pins the observer to a single job, including on reuse.
 */
export async function prefetchNextStep(
  prompt: string,
  notebookId: string,
  sessionId: string,
  expectedRevision: number,
  expectedNextStep: number,
): Promise<PrefetchRegistration> {
  if (!isTauriRuntime()) return { status: 'skipped:web', record: null };
  const request = { notebookId, sessionId };
  registeringPrefetch.add(request);
  try {
    return await invoke<PrefetchRegistration>('prefetch_next_step', {
      prompt, notebookId, sessionId, expectedRevision, expectedNextStep,
    });
  } finally {
    registeringPrefetch.delete(request);
  }
}

// One waiter per phase, even if the learner leaves and reopens the same Step.
const prefetchWaiters = new Map<string, Promise<PrefetchRecord | null>>();
export function waitPrefetchChange(jobId: number, phase: string): Promise<PrefetchRecord | null> {
  const key = `${jobId}:${phase}`;
  const existing = prefetchWaiters.get(key);
  if (existing) return existing;
  const wait = invoke<PrefetchRecord | null>('wait_prefetch_change', { jobId, phase })
    .finally(() => prefetchWaiters.delete(key));
  prefetchWaiters.set(key, wait);
  return wait;
}

export function readPrefetchChat(
  jobId: number,
  notebookId: string,
  sessionId: string,
  revision: number,
  nextStepNumber: number,
  cursor: number,
): Promise<PrefetchChatProjection | null> {
  if (!isTauriRuntime()) return Promise.resolve(null);
  return invoke<PrefetchChatProjection | null>('read_prefetch_chat', {
    jobId, notebookId, sessionId, revision, nextStepNumber, cursor,
  });
}

export async function runConciergeTurn(
  prompt: string,
  onEvent: (event: RuntimeEvent) => void,
  options?: {
    notebookId?: string | null;
    conciergeSessionId?: string | null;
    isSystem?: boolean;
    assistantMsgId?: string | null;
    images?: TurnImageInput[] | null;
    retry?: boolean;
    retryContext?: TurnRetryContext | null;
  },
): Promise<void> {
  const channel = new Channel<RuntimeEvent>();
  const delivery = createTurnDelivery(onEvent);
  channel.onmessage = delivery.receive;
  const sent = await invoke<number>('run_concierge_turn', {
    prompt,
    notebookId: options?.notebookId ?? null,
    conciergeSessionId: options?.conciergeSessionId ?? null,
    isSystem: options?.isSystem ?? false,
    assistantMsgId: options?.assistantMsgId ?? null,
    images: options?.images ?? null,
    retry: options?.retry ?? false,
    retryContext: options?.retry ? (options.retryContext ?? null) : null,
    onEvent: channel,
  });
  await delivery.drain(sent);
}

export async function extractUploadedFile(
  fileName: string,
  bytesBase64: string,
): Promise<string> {
  if (!isTauriRuntime()) return '';
  return invoke<string>('extract_uploaded_file', {
    fileName,
    bytesBase64,
  });
}

export async function cancelAgentTurn(turnKey?: string | null): Promise<void> {
  if (!isTauriRuntime()) return;
  nextLaunches.cancel(turnKey);
  await invoke('cancel_agent_turn', { turnKey: turnKey ?? null });
}

export async function setPermissionPreset(preset: PermissionPreset): Promise<void> {
  if (!isTauriRuntime()) return;
  configWrite = configWrite.catch(() => undefined).then(() =>
    invoke<void>('set_permission_preset', { preset }),
  );
  await configWrite;
}

export async function resolveCommandApproval(
  requestId: string,
  decision: ApprovalDecision,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('resolve_command_approval', { requestId, decision });
}

export async function resolveAskUser(requestId: string, answer: AskUserAnswer): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('resolve_ask_user', { requestId, answer });
}

export async function labList(notebookId: string): Promise<LabManifest[]> {
  if (!isTauriRuntime()) return [];
  return invokeWithRetry('lab_list', { notebookId });
}

export const labRead = (notebookId: string, labId: string) =>
  invokeWithRetry<Lab>('lab_read', { notebookId, labId });

export const labDelete = (notebookId: string, labId: string) =>
  invoke<void>('lab_delete', { notebookId, labId });

export const resolveLabTest = (requestId: string, result: LabResult) =>
  invoke<void>('resolve_lab_test', { requestId, result });

export async function resolveVisualInspect(
  requestId: string,
  result: VisualInspectResult,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('resolve_visual_inspect', { requestId, result });
}

// A viewer can close, reopen or switch notebooks during an annotation save.
// Serialize only matching writes, and let callers report their own failures.
const annotationWrites = new Map<string, Promise<void>>();

export async function loadStudyMaterialView(
  notebookId: string,
  sourceId: string,
): Promise<MaterialViewPayload> {
  const prior = annotationWrites.get(JSON.stringify([notebookId, sourceId]));
  if (prior) await prior;
  return invoke<MaterialViewPayload>('load_study_material_view', { notebookId, sourceId });
}

export async function saveStudyMaterialAnnotations(
  notebookId: string,
  sourceId: string,
  annotations: MaterialAnnotationFile,
): Promise<void> {
  if (!isTauriRuntime()) return;
  const key = JSON.stringify([notebookId, sourceId]);
  const prior = annotationWrites.get(key);
  const write = () => invoke<void>('save_study_material_annotations', { notebookId, sourceId, annotations });
  const task = prior ? prior.then(write) : write();
  const settled = task.catch(() => undefined);
  annotationWrites.set(key, settled);
  try {
    await task;
  } finally {
    if (annotationWrites.get(key) === settled) annotationWrites.delete(key);
  }
}

export async function deleteStudyMaterial(notebookId: string, sourceId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  const done = invoke<void>('delete_study_material', { notebookId, sourceId });
  const removal = { notebookId, sourceId, done };
  materialRemovals.add(removal);
  try {
    await done;
  } finally {
    materialRemovals.delete(removal);
  }
}

export async function importStudyFiles(
  notebookId: string,
  paths: string[],
): Promise<NotebookSource[]> {
  if (!isTauriRuntime()) return [];
  return invoke<NotebookSource[]>('import_study_files', { notebookId, paths });
}

export async function saveUploadedStudyMaterial(
  notebookId: string,
  fileName: string,
  mimeType: string | null,
  bytesBase64: string,
): Promise<NotebookSource> {
  if (!isTauriRuntime()) {
    const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
    const preview = attachmentKind({ name: fileName, type: mimeType ?? '', size: bytesBase64.length });
    const kind: NotebookSource['kind'] = preview === 'document' ? (ext === 'pdf' ? 'pdf' : 'doc')
      : preview === 'text' ? (/^(py|ts|tsx|js|rs|c|cpp|java|go)$/.test(ext) ? 'code' : 'note')
      : preview;
    return {
      id: `src-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      title: fileName,
      kind,
      content: '',
      filePath: null,
      sizeBytes: (bytesBase64.length / 4) * 3 - (bytesBase64.endsWith('==') ? 2 : bytesBase64.endsWith('=') ? 1 : 0),
      mimeType,
      addedAt: new Date().toISOString(),
    };
  }
  return invoke<NotebookSource>('save_uploaded_study_material', {
    notebookId,
    fileName,
    mimeType,
    bytesBase64,
  });
}

/**
 * Stream a large local attachment without materialising a whole-file base64
 * copy in JS. Chunks travel as raw IPC bodies on desktop and bounded per-chunk
 * base64 JSON on Android postMessage IPC; only one chunk is held in memory.
 */
export async function saveUploadedStudyMaterialFromFile(
  notebookId: string,
  fileName: string,
  mimeType: string | null,
  file: File,
): Promise<NotebookSource> {
  if (!isTauriRuntime()) throw new Error('此上传通道仅在桌面或 Android 应用中可用');
  const pending = new Resource(await invoke<number>('begin_attachment_upload', {
    notebookId,
    fileName,
    mimeType,
    size: file.size,
  }));
  try {
    await streamFileChunks(file, (chunk, offset) =>
      invoke<void>('write_attachment_upload', buildIpcChunkPayload(chunk), {
        headers: {
          'x-attachment-id': String(pending.rid),
          'x-attachment-offset': String(offset),
        },
      }),
    );
    return await invoke<NotebookSource>('finish_attachment_upload', { uploadId: pending.rid });
  } finally {
    await pending.close().catch(error => console.warn('释放附件暂存资源失败', error));
  }
}

/**
 * Cross-platform file picker using DOM `<input type="file" multiple>` so it works 100% reliably
 * on Windows, macOS, Linux, AND Android (natively handling Android SAF `content://` URIs without `std::fs` path errors).
 */
export function pickStudyFilesViaWebView(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.top = '-9999px';
    input.style.opacity = '0';
    document.body.appendChild(input);

    let settled = false;
    const finish = (files: File[]) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('focus', onWindowFocus);
      if (input.parentNode) input.parentNode.removeChild(input);
      resolve(files);
    };

    const onWindowFocus = () => {
      // Allow browser time to populate `input.files` after picker closes
      window.setTimeout(() => {
        if (!settled) {
          finish(input.files ? Array.from(input.files) : []);
        }
      }, 450);
    };

    input.addEventListener('change', () => {
      finish(input.files ? Array.from(input.files) : []);
    });
    input.addEventListener('cancel', () => finish([]));
    window.addEventListener('focus', onWindowFocus);
    input.click();
  });
}

const EXPORT_FILTERS: Record<string, { name: string; extensions: string[] }> = {
  html: { name: '离线交互实验', extensions: ['html'] },
  pptx: { name: 'PowerPoint 演示文稿', extensions: ['pptx'] },
  xmind: { name: 'XMind 思维导图', extensions: ['xmind'] },
  mm: { name: 'FreeMind 思维导图', extensions: ['mm'] },
  excalidraw: { name: 'Excalidraw 画布', extensions: ['excalidraw'] },
  svg: { name: 'SVG 矢量图', extensions: ['svg'] },
  mmd: { name: 'Mermaid 流程图', extensions: ['mmd'] },
};

export async function exportArtifactWithDialog(
  format: 'pptx' | 'xmind' | 'mm' | 'excalidraw' | 'svg' | 'mmd' | 'pdf' | 'html',
  defaultName: string,
  html?: string,
): Promise<string | null> {
  if (format === 'pdf') {
    window.print();
    return '已调用系统打印 / PDF 管线';
  }
  if (!isTauriRuntime()) {
    if (format === 'html' && html) {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
      link.download = defaultName + '.html';
      try { link.click(); } finally { window.setTimeout(() => URL.revokeObjectURL(link.href), 1000); }
      return link.download;
    }
    return `预览模式：将在桌面端导出 ${defaultName}.${format}`;
  }
  const safeBaseName =
    defaultName
      .trim()
      .replace(/[^\w\u4e00-\u9fa5-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 80) || (format === 'pptx' ? 'slide-deck' : 'export');
  const filter = EXPORT_FILTERS[format];
  const outputPath = await save({
    defaultPath: `${safeBaseName}.${format}`,
    filters: filter ? [filter] : undefined,
  });
  if (!outputPath) return null;
  if (format !== 'html') {
    await flushDocumentSaves();
  }
  return invoke<string>('export_artifact', { format, outputPath, html });
}

/**
 * Export the current notebook as a portable v4 `.jingjing-notebook.zip`.
 * The native Rust side builds the domain-organized archive (notebook, plan,
 * sources, exams, sessions with split timeline & standalone stage/ files,
 * markdown notes, annotations, attachments and voice clips).
 */
export async function exportNotebookToFile(
  document: CanvasDocument,
  defaultName: string,
): Promise<string | null> {
  if (!isTauriRuntime()) {
    throw new Error('浏览器预览无法读取附件、笔记与配音文件，请在桌面或平板应用内导出笔记本 ZIP');
  }
  const outputPath = await save({
    title: '导出笔记本',
    defaultPath: `${defaultName}.jingjing-notebook.zip`,
    filters: [{ name: '鲸鲸大学堂笔记本 ZIP', extensions: ['zip'] }],
  });
  if (!outputPath) return null;
  return invoke<string>('export_notebook_file', { document, outputPath });
}

/**
 * Import a dropped or picker-selected v4 notebook ZIP as a new
 * notebook. No legacy JSON/ZIP compatibility is provided; cancel returns null.
 */
export async function importNotebookFromFile(file?: File): Promise<CanvasDocument | null> {
  if (!isTauriRuntime()) {
    throw new Error('浏览器预览无法导入新版笔记本，请在桌面或平板应用内导入');
  }
  if (file) {
    const pending = new Resource(await invoke<number>('begin_notebook_drop', { size: file.size }));
    try {
      await streamNotebookZip(file, (chunk, offset) =>
        invoke<void>('write_notebook_drop', buildIpcChunkPayload(chunk), {
          headers: { 'x-drop-id': String(pending.rid), 'x-drop-offset': String(offset) },
        }),
      );
      return await invoke<CanvasDocument>('import_notebook_file', { dropId: pending.rid });
    } finally {
      // Also releases a partial file if reading the drag source or writing a chunk failed.
      await pending.close().catch(error => console.warn('释放笔记本暂存资源失败', error));
    }
  }
  const selected = await open({
    multiple: false,
    directory: false,
    title: '导入笔记本',
    filters: [
      { name: '鲸鲸大学堂笔记本 ZIP', extensions: ['zip'] },
      { name: '所有文件', extensions: ['*'] },
    ],
  });
  if (!selected) return null;
  const inputPath = Array.isArray(selected) ? selected[0] : selected;
  if (!inputPath) return null;
  return invoke<CanvasDocument>('import_notebook_file', { inputPath });
}
