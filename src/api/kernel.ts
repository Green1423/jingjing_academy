import { invoke, Channel } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { retryWithBackoff } from '@/utils/retry';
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
  SkillMetadata,
  SpeechCacheStats,
  SpeechConfig,
  TelemetryStats,
  TtsResult,
  TurnImageInput,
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
    };
  }
  return invokeWithRetry<RuntimeConfig>('get_runtime_config');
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

export async function resetConversation(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('reset_conversation');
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

export async function synthesizeSpeech(text: string, voice?: string): Promise<TtsResult> {
  return invoke<TtsResult>('synthesize_speech', { text, voice: voice ?? null });
}

export async function updateRuntimeConfig(config: RuntimeConfig): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('update_runtime_config', { config });
}

export async function listNotebooks(): Promise<NotebookMeta[]> {
  if (!isTauriRuntime()) return [];
  return invokeWithRetry<NotebookMeta[]>('list_notebooks');
}

export async function loadNotebook(notebookId: string): Promise<CanvasDocument> {
  return invoke<CanvasDocument>('load_notebook', { notebookId });
}

export async function createNotebook(title: string): Promise<CanvasDocument> {
  return invoke<CanvasDocument>('create_notebook', { title });
}

// Serialize whole-document writes. Rapid edits (typing in a note, dragging a
// Slide block, streaming UI effects) fire many fire-and-forget save_document
// invokes; without ordering a slower earlier write could overwrite a newer one.
let saveDocumentChain: Promise<void> = Promise.resolve();

export async function saveDocument(document: CanvasDocument): Promise<void> {
  if (!isTauriRuntime()) return;
  const run = async () => {
    try {
      await invoke('save_document', { document });
    } catch (err) {
      console.error('[save_document] 保存失败:', err);
    }
  };
  const next = saveDocumentChain.then(run, run);
  saveDocumentChain = next.catch(() => undefined);
  await next;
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
  },
): Promise<void> {
  const channel = new Channel<RuntimeEvent>();
  channel.onmessage = onEvent;
  await invoke('run_agent_turn', {
    prompt,
    isNextStep,
    branchParentStep,
    notebookId: options?.notebookId ?? null,
    sessionId: options?.sessionId ?? null,
    assistantMsgId: options?.assistantMsgId ?? null,
    images: options?.images ?? null,
    onEvent: channel,
  });
}

/**
 * Start speculative next-Step roll-out while the learner reads the current Step.
 * Side-effecting fire-and-forget hint: never retried automatically. The backend
 * only consumes the shadow result when the Next button sends this exact prompt.
 */
export async function prefetchNextStep(
  prompt: string,
  notebookId?: string | null,
  sessionId?: string | null,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('prefetch_next_step', {
    prompt,
    notebookId: notebookId ?? null,
    sessionId: sessionId ?? null,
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
  },
): Promise<void> {
  const channel = new Channel<RuntimeEvent>();
  channel.onmessage = onEvent;
  await invoke('run_concierge_turn', {
    prompt,
    notebookId: options?.notebookId ?? null,
    conciergeSessionId: options?.conciergeSessionId ?? null,
    isSystem: options?.isSystem ?? false,
    assistantMsgId: options?.assistantMsgId ?? null,
    images: options?.images ?? null,
    onEvent: channel,
  });
}

export async function extractUploadedFile(
  fileName: string,
  bytesBase64: string,
): Promise<string> {
  if (!isTauriRuntime()) {
    try {
      return atob(bytesBase64);
    } catch {
      return '';
    }
  }
  return invoke<string>('extract_uploaded_file', {
    fileName,
    bytesBase64,
  });
}

export async function cancelAgentTurn(turnKey?: string | null): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('cancel_agent_turn', { turnKey: turnKey ?? null });
}

export async function setPermissionPreset(preset: PermissionPreset): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('set_permission_preset', { preset });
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

export async function resolveVisualInspect(
  requestId: string,
  result: VisualInspectResult,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('resolve_visual_inspect', { requestId, result });
}

export async function loadStudyMaterialView(
  notebookId: string,
  sourceId: string,
): Promise<MaterialViewPayload> {
  return invoke<MaterialViewPayload>('load_study_material_view', { notebookId, sourceId });
}

export async function saveStudyMaterialAnnotations(
  notebookId: string,
  sourceId: string,
  annotations: MaterialAnnotationFile,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('save_study_material_annotations', { notebookId, sourceId, annotations });
}

export async function deleteStudyMaterial(notebookId: string, sourceId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('delete_study_material', { notebookId, sourceId });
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
    const kind: NotebookSource['kind'] =
      mimeType?.startsWith('image/') || /^(png|jpe?g|webp|gif|bmp)$/.test(ext)
        ? 'image'
        : ext === 'pdf'
          ? 'pdf'
          : /^(docx|pptx|xlsx)$/.test(ext)
            ? 'doc'
            : /^(py|ts|tsx|js|rs|c|cpp|java|go)$/.test(ext)
              ? 'code'
              : 'note';
    return {
      id: `src-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      title: fileName,
      kind,
      content: '',
      filePath: null,
      sizeBytes: Math.round((bytesBase64.length * 3) / 4),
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
 * Cross-platform file picker using DOM `<input type="file" multiple>` so it works 100% reliably
 * on Windows, macOS, Linux, AND Android (natively handling Android SAF `content://` URIs without `std::fs` path errors).
 */
export function pickStudyFilesViaWebView(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept =
      '.pdf,.md,.markdown,.txt,.docx,.pptx,.xlsx,.csv,.json,.yaml,.yml,.py,.ts,.tsx,.js,.rs,.c,.cpp,.java,.html,image/*';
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

export async function pickStudyFilePaths(): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  const selected = await open({
    multiple: true,
    directory: false,
    title: '选择学习资料文件',
    filters: [
      {
        name: '学习资料（PDF / 文档 / 笔记 / 代码 / 图片）',
        extensions: [
          'pdf',
          'md',
          'markdown',
          'txt',
          'docx',
          'pptx',
          'xlsx',
          'csv',
          'json',
          'yaml',
          'yml',
          'py',
          'ts',
          'tsx',
          'js',
          'rs',
          'c',
          'cpp',
          'java',
          'html',
          'png',
          'jpg',
          'jpeg',
          'webp',
        ],
      },
      { name: '所有文件', extensions: ['*'] },
    ],
  });
  if (!selected) return [];
  return Array.isArray(selected) ? selected : [selected];
}

const EXPORT_FILTERS: Record<string, { name: string; extensions: string[] }> = {
  pptx: { name: 'PowerPoint 演示文稿', extensions: ['pptx'] },
  xmind: { name: 'XMind 思维导图', extensions: ['xmind'] },
  mm: { name: 'FreeMind 思维导图', extensions: ['mm'] },
  excalidraw: { name: 'Excalidraw 画布', extensions: ['excalidraw'] },
  svg: { name: 'SVG 矢量图', extensions: ['svg'] },
  mmd: { name: 'Mermaid 流程图', extensions: ['mmd'] },
};

export async function exportArtifactWithDialog(
  format: 'pptx' | 'xmind' | 'mm' | 'excalidraw' | 'svg' | 'mmd' | 'pdf',
  defaultName: string,
): Promise<string | null> {
  if (format === 'pdf') {
    window.print();
    return '已调用系统打印 / PDF 管线';
  }
  if (!isTauriRuntime()) {
    return `预览模式：将在桌面端导出 ${defaultName}.${format}`;
  }
  const filter = EXPORT_FILTERS[format];
  const outputPath = await save({
    defaultPath: `${defaultName}.${format}`,
    filters: filter ? [filter] : undefined,
  });
  if (!outputPath) return null;
  return invoke<string>('export_artifact', { format, outputPath });
}

/** Export the current notebook as a portable `.jingjing-notebook.json` file. */
export async function exportNotebookToFile(
  document: CanvasDocument,
  defaultName: string,
): Promise<string | null> {
  const manifest = {
    format: 'jingjing-academy-notebook',
    version: 2,
    exportedAt: new Date().toISOString(),
    document: 'canvas.json',
  };
  if (!isTauriRuntime()) {
    const zipped = zipSync(
      {
        'manifest.json': strToU8(JSON.stringify(manifest, null, 2)),
        'canvas.json': strToU8(JSON.stringify(document, null, 2)),
      },
      { level: 6 },
    );
    const blob = new Blob([zipped], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement('a');
    link.href = url;
    link.download = `${defaultName}.jingjing-notebook.zip`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return 'download';
  }
  const outputPath = await save({
    title: '导出笔记本',
    defaultPath: `${defaultName}.jingjing-notebook.zip`,
    filters: [{ name: '鲸鲸大学堂笔记本 ZIP', extensions: ['zip'] }],
  });
  if (!outputPath) return null;
  return invoke<string>('export_notebook_file', { document, outputPath });
}

function pickBrowserFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = window.document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.display = 'none';
    const finish = (file: File | null) => {
      if (input.parentNode) input.parentNode.removeChild(input);
      resolve(file);
    };
    input.addEventListener('change', () => finish(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => finish(null));
    window.document.body.appendChild(input);
    input.click();
  });
}

/**
 * Pick a notebook bundle with the native file dialog and import it as a new
 * notebook. Returns null when the user cancels.
 */
export async function importNotebookFromFile(): Promise<CanvasDocument | null> {
  if (!isTauriRuntime()) {
    const file = await pickBrowserFile('.zip,.json,application/zip,application/json');
    if (!file) return null;
    const bytes = new Uint8Array(await file.arrayBuffer());
    let parsed: ({ document?: CanvasDocument } & Partial<CanvasDocument>) | null = null;
    if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
      const entries = unzipSync(bytes);
      const canvas = entries['canvas.json'];
      if (!canvas) throw new Error('笔记本 ZIP 中缺少 canvas.json');
      parsed = JSON.parse(strFromU8(canvas)) as { document?: CanvasDocument } & Partial<CanvasDocument>;
    } else {
      parsed = JSON.parse(strFromU8(bytes)) as { document?: CanvasDocument } & Partial<CanvasDocument>;
    }
    const source = parsed.document ?? (parsed as CanvasDocument);
    if (!source || !source.id || !source.title) {
      throw new Error('不是有效的笔记本导出文件');
    }
    return {
      ...source,
      id: `nb-import-${Date.now().toString(36)}`,
      activeSessionId: null,
      activeConciergeSessionId: null,
    };
  }
  const selected = await open({
    multiple: false,
    directory: false,
    title: '导入笔记本',
    filters: [
      { name: '鲸鲸大学堂笔记本 ZIP', extensions: ['zip'] },
      { name: '旧版 JSON 笔记本', extensions: ['json'] },
      { name: '所有文件', extensions: ['*'] },
    ],
  });
  if (!selected) return null;
  const inputPath = Array.isArray(selected) ? selected[0] : selected;
  if (!inputPath) return null;
  return invoke<CanvasDocument>('import_notebook_file', { inputPath });
}
