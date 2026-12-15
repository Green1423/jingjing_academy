import { create } from 'zustand';
import type {
  CanvasCard,
  CanvasDocument,
  ChatDrawerItem,
  ConciergeSession,
  NotebookMeta,
  NotebookSource,
  PermissionPreset,
  PinTag,
  RuntimeConfig,
  RuntimeEvent,
  SessionMessage,
  SessionStageData,
  StageKind,
  StudySchedule,
  StudySession,
  TeachingMode,
  WorkspaceTab,
} from '@/types/models';
import { applyM3Theme } from '@/theme/m3Theme';
import { autoLayoutCards, hasCardOverlaps } from '@/utils/canvasLayout';
import { playBase64Audio, stopActiveAudio } from '@/utils/audio';
import { fulfillVisualInspectRequest } from '@/utils/visualRender';
import { shouldUseSocraticModal } from '@/utils/socratic';
import {
  buildTurnPayloadFromAttachments,
  readFileAsBase64,
} from '@/utils/attachments';
import * as api from '@/api/kernel';
import { resolveEffortForModel } from '@/components/ReasoningEffortSlider';
import {
  buildFallbackSampleDoc,
  conciergeTurnKey,
  createEmptySessionStageData,
  inferStageFromTool,
  isAbortErrorMessage,
  normalizeDoc,
  pickStableNarration,
  sessionTurnKey,
  syncWorkingStageIntoSession,
} from './documentHelpers';
import type { AcademyStore } from './types';

export type { AcademyStore };

const initialDoc = normalizeDoc(buildFallbackSampleDoc());

const THEME_MODE_KEY = 'jj_theme_mode';
const THEME_SEED_KEY = 'jj_theme_seed';

function readStoredSetting(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeStoredSetting(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, value);
  } catch {
    // localStorage can be unavailable in hardened WebViews; ignore.
  }
}

const initialUiMode: 'dark' | 'light' =
  readStoredSetting(THEME_MODE_KEY) === 'light' ? 'light' : 'dark';
const initialSeedColor = readStoredSetting(THEME_SEED_KEY) || '#365899';

export const useAcademyStore = create<AcademyStore>((set, get) => ({
  viewMode: 'new-notebook',
  activeSessionId: null,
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
    prefetchNextStep: true,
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
  autoAdvanceStep:
    typeof window !== 'undefined' && window.localStorage.getItem('jj_auto_advance_step') === '1',
  autoAdvanceCountdownSec: null,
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
  streamingAssistantId: null,
  pendingTextAsk: null,

  bootstrap: async () => {
    const { seedColor, uiMode } = get();
    applyM3Theme(seedColor, uiMode);

    try {
      const [
        auth,
        customProviders,
        models,
        config,
        speechConfig,
        speechCacheStats,
        savedTelemetry,
        vaultPath,
        skills,
        nbs,
      ] = await Promise.all([
        api.getAuthStatus(),
        api.listCustomProviders(),
        api.listModels(),
        api.getRuntimeConfig(),
        api.getSpeechConfig(),
        api.getSpeechCacheStats(),
        api.getTelemetry(),
        api.getVaultPath(),
        api.listSkills(),
        api.listNotebooks(),
      ]);

      const matchedModel = models.find(
        (m) => m.provider === config.provider && m.id === config.model,
      );
      const effectiveEffort = matchedModel
        ? resolveEffortForModel(matchedModel, config.reasoningEffort)
        : config.reasoningEffort;
      const effectiveConfig: RuntimeConfig =
        effectiveEffort !== config.reasoningEffort
          ? { ...config, reasoningEffort: effectiveEffort }
          : config;
      if (effectiveConfig !== config) {
        void api.updateRuntimeConfig(effectiveConfig);
      }

      set({
        auth,
        customProviders,
        models,
        config: effectiveConfig,
        speechConfig,
        speechCacheStats,
        vaultPath,
        skills,
        telemetry: {
          ...savedTelemetry,
          provider: effectiveConfig.provider,
          model: effectiveConfig.model,
          reasoningEffort: effectiveConfig.reasoningEffort,
        },
      });

      if (nbs.length > 0) {
        const first = nbs[0];
        const loaded = normalizeDoc(await api.loadNotebook(first.id));
        set({
          notebooks: nbs,
          doc: { ...loaded, activeConciergeSessionId: null },
          viewMode: 'hub',
          activeSessionId: null,
        });
      } else {
        set({
          notebooks: [],
          viewMode: 'new-notebook',
          activeSessionId: null,
        });
      }
    } catch (err) {
      console.warn('Bootstrap running in preview fallback:', err);
    }
  },

  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  setChatDrawerOpen: (chatDrawerOpen) => set({ chatDrawerOpen }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setActiveTab: (activeTab) => set({ activeTab }),
  setMarqueeMode: (marqueeMode) => set({ marqueeMode }),
  setEditingCardId: (editingCardId) => set({ editingCardId }),
  setSelectedCardId: (selectedCardId) => set({ selectedCardId }),
  setSelectedMindmapNodeId: (selectedMindmapNodeId) => set({ selectedMindmapNodeId }),
  setSelectedSlideBlockId: (selectedSlideBlockId) => set({ selectedSlideBlockId }),
  setZoomPct: (zoomPct) => set({ zoomPct }),

  setTheme: (seedColor, uiMode) => {
    applyM3Theme(seedColor, uiMode);
    writeStoredSetting(THEME_MODE_KEY, uiMode);
    writeStoredSetting(THEME_SEED_KEY, seedColor);
    set({ seedColor, uiMode });
  },

  setPaperBackground: (paperTheme, paperPattern) => {
    get().mutateDocument((d) => ({
      ...d,
      paperTheme,
      paperPattern,
    }));
  },

  openTextAsk: (pendingTextAsk) => set({ pendingTextAsk }),
  closeTextAsk: () => set({ pendingTextAsk: null }),

  deleteCanvasCard: (cardId) => {
    get().mutateDocument((d) => ({
      ...d,
      cards: d.cards.filter((c) => c.id !== cardId),
      edges: d.edges.filter((e) => e.source !== cardId && e.target !== cardId),
    }));
    get().showToast('已删除卡片');
  },

  addMindmapChild: (parentId) => {
    const newId = `mm-${Date.now().toString(36)}`;
    const insertChild = (n: CanvasDocument['mindmap']['root']): CanvasDocument['mindmap']['root'] => {
      if (n.id === parentId) {
        return {
          ...n,
          collapsed: false,
          children: [
            ...n.children,
            {
              id: newId,
              text: '新概念节点',
              note: '',
              mastery: 'ai-draft',
              collapsed: false,
              children: [],
            },
          ],
        };
      }
      return { ...n, children: n.children.map(insertChild) };
    };
    get().mutateDocument((d) => ({
      ...d,
      mindmap: { ...d.mindmap, root: insertChild(d.mindmap.root) },
    }));
    return newId;
  },

  deleteMindmapNode: (nodeId) => {
    if (get().doc.mindmap.root.id === nodeId) return;
    const removeNode = (n: CanvasDocument['mindmap']['root']): CanvasDocument['mindmap']['root'] => ({
      ...n,
      children: n.children.filter((c) => c.id !== nodeId).map(removeNode),
    });
    get().mutateDocument((d) => ({
      ...d,
      mindmap: { ...d.mindmap, root: removeNode(d.mindmap.root) },
    }));
    get().showToast('已删除导图节点');
  },

  showToast: (msg) => {
    set({ toastMessage: msg });
    window.setTimeout(() => {
      if (get().toastMessage === msg) {
        set({ toastMessage: null });
      }
    }, 3200);
  },

  openNotebookHub: () => {
    const prevSid = get().activeSessionId;
    if (prevSid) {
      const flushed: CanvasDocument = {
        ...syncWorkingStageIntoSession(get().doc, prevSid),
        activeSessionId: null,
        activeConciergeSessionId: null,
      };
      set({ doc: flushed });
      void api.saveDocument(flushed);
    } else {
      set((s) => ({ doc: { ...s.doc, activeConciergeSessionId: null } }));
    }
    set({
      viewMode: 'hub',
      activeSessionId: null,
      stepMode: false,
      marqueeMode: false,
      chatDrawerOpen: false,
      conciergeRunning: false,
      selectedCardId: null,
      selectedMindmapNodeId: null,
      selectedSlideBlockId: null,
      editingCardId: null,
      pendingTextAsk: null,
      focusManualOffset: { dx: 0, dy: 0 },
      handoverActive: false,
      handoverTitle: null,
      handoverQuestions: [],
      socraticModalOpen: false,
      activeBranchStep: null,
      pendingQuestion: null,
      pendingApproval: null,
      activeSwarm: null,
      docUndoStack: [],
      docRedoStack: [],
      lessonCompleted: false,
      lessonNextSuggestions: [],
    });
  },

  openNewNotebookWizard: () => {
    set({
      viewMode: 'new-notebook',
      activeSessionId: null,
      stepMode: false,
      marqueeMode: false,
      chatDrawerOpen: false,
      lessonCompleted: false,
      lessonNextSuggestions: [],
    });
  },

  createNotebookFromWizard: async ({
    title,
    startMode,
    sources,
    filePaths,
    attachments,
    requirement,
  }) => {
    const resolvedAtt = buildTurnPayloadFromAttachments(requirement, attachments ?? []);
    const clean =
      title.trim() ||
      (resolvedAtt.fileAttachments[0]?.name.replace(/\.[^.]+$/, '') ?? '') ||
      '新学习笔记本';
    const nowIso = new Date().toISOString();
    const nbSources: NotebookSource[] = sources.map((s, idx) => ({
      id: `src-${Date.now().toString(36)}-${idx}`,
      title: s.title,
      kind: s.kind,
      content: s.content,
      filePath: s.filePath ?? null,
      sizeBytes: s.sizeBytes ?? null,
      mimeType: s.mimeType ?? null,
      addedAt: nowIso,
    }));

    let createdDoc: CanvasDocument;
    if (api.isTauriRuntime()) {
      const raw = normalizeDoc(await api.createNotebook(clean));
      let importedNative: NotebookSource[] = [];
      if (filePaths && filePaths.length > 0) {
        try {
          importedNative = await api.importStudyFiles(raw.id, filePaths);
        } catch (e) {
          get().showToast(`部分文件导入失败：${String(e)}`);
        }
      }
      const savedAttachmentSources: NotebookSource[] = [];
      for (const att of attachments ?? []) {
        if (att.base64Data) {
          try {
            const saved = await api.saveUploadedStudyMaterial(
              raw.id,
              att.name,
              att.mediaType || null,
              att.base64Data,
            );
            savedAttachmentSources.push(saved);
          } catch (e) {
            console.warn('Persist wizard attachment failed:', e);
          }
        }
      }
      createdDoc = normalizeDoc({
        ...raw,
        sources: [...savedAttachmentSources, ...importedNative, ...nbSources],
        sessions: [],
      });
      await api.saveDocument(createdDoc);
      const list = await api.listNotebooks();
      set({ notebooks: list, doc: createdDoc });
    } else {
      const id = `nb-${Date.now().toString(36)}`;
      const fallbackAttSources: NotebookSource[] = (attachments ?? []).map((att, idx) => ({
        id: `src-att-${Date.now().toString(36)}-${idx}`,
        title: att.name,
        kind:
          att.kind === 'image'
            ? 'image'
            : att.name.toLowerCase().endsWith('.pdf')
              ? 'pdf'
              : /\.(py|ts|tsx|js|rs|c|cpp|java)$/i.test(att.name)
                ? 'code'
                : 'note',
        content: att.textContent ?? '',
        filePath: null,
        sizeBytes: att.sizeBytes ?? null,
        mimeType: att.mediaType,
        addedAt: nowIso,
      }));
      createdDoc = normalizeDoc({
        ...buildFallbackSampleDoc(),
        id,
        title: clean,
        cards: [],
        edges: [],
        pinTags: [],
        inkStrokes: [],
        steps: [],
        branches: [],
        topics: [],
        focusLessons: [],
        sources: [...fallbackAttSources, ...nbSources],
        sessions: [],
      });
      set((s) => ({
        notebooks: [{ id, title: clean, icon: 'book', updatedAt: nowIso }, ...s.notebooks],
        doc: createdDoc,
      }));
    }

    const allSources = createdDoc.sources ?? [];
    const req = resolvedAtt.modelPrompt.trim();

    // Always land on the new notebook's Hub; its initialization session IS the System Study Concierge!
    set({
      viewMode: 'hub',
      activeSessionId: null,
      chatItems: [],
      stepMode: false,
      marqueeMode: false,
      chatDrawerOpen: false,
      focusPose: 'idle',
      focusBubble: null,
      lessonCompleted: false,
      lessonNextSuggestions: [],
      doc: {
        ...createdDoc,
        activeConciergeSessionId: null,
      },
    });

    if (req || resolvedAtt.images.length > 0 || (startMode === 'materials' && allSources.length > 0)) {
      const sourceBlock =
        allSources.length > 0
          ? `【已附加 ${allSources.length} 份学习资料】\n${allSources
              .map((s) => `- ${s.title}${s.content ? `：${s.content.slice(0, 600)}` : ''}`)
              .join('\n')}\n\n`
          : '';
      const initPrompt = req
        ? `${sourceBlock}【新建笔记本初始化】笔记本：《${clean}》\n用户目标与要求：${req}\n\n请立即调用 \`notebook_update_overview\` 初始化本笔记本首页的「学习进度模块」与「重点课程」（若有需要也可安排定时学习任务），完成后简洁汇报初始化结果。`
        : `${sourceBlock}【新建笔记本初始化】笔记本：《${clean}》\n用户刚导入了以上学习资料或图片，请先识别读取并立即调用 \`notebook_update_overview\` 初始化本笔记本首页的「学习进度模块」与「重点课程」，完成后简洁汇报初始化结果。`;
      await get().triggerSystemConciergeSync(initPrompt, {
        openInHub: true,
        userDisplayText: resolvedAtt.displayText
          ? `【初始化笔记本】${resolvedAtt.displayText}`
          : `【初始化笔记本】根据已导入的 ${allSources.length} 份资料规划首页内容`,
        toastOnDone: '系统学习管家已完成首页内容初始化 ✓',
        images: resolvedAtt.images.length > 0 ? resolvedAtt.images : undefined,
      });
    } else {
      get().showToast(`已创建笔记本「${clean}」，在下方输入目标即可由学习管家为你规划`);
    }
  },

  setMobileSessionPane: (mobileSessionPane) => set({ mobileSessionPane }),

  openSession: async (sessionId) => {
    const flushed = syncWorkingStageIntoSession(get().doc, get().activeSessionId);
    const sess = (flushed.sessions ?? []).find((s) => s.id === sessionId);
    if (!sess) return;
    const targetStage = sess.stageData ?? createEmptySessionStageData(sess.id, sess.title);
    const nextDoc: CanvasDocument = {
      ...flushed,
      revision: flushed.revision + 1,
      activeSessionId: sess.id,
      ...targetStage,
      inkStrokes: targetStage.inkStrokes ?? [],
      sessions: (flushed.sessions ?? []).map((s) =>
        s.id === sess.id ? { ...s, stageData: { ...targetStage, inkStrokes: targetStage.inkStrokes ?? [] } } : s,
      ),
    };

    const stageTab: WorkspaceTab =
      sess.activeStage === 'mindmap'
        ? 'mindmap'
        : sess.activeStage === 'slide'
          ? 'slide'
          : sess.activeStage === 'exam'
            ? 'exam'
            : sess.activeStage === 'flashcard'
              ? 'flashcard'
              : 'canvas';
    const lastSnap =
      targetStage.steps.length > 0
        ? targetStage.steps[targetStage.steps.length - 1]
        : null;

    const targetTurnKey = sessionTurnKey(nextDoc.id, sess.id);
    const isRunningTarget = Boolean(get().runningTurns[targetTurnKey]);
    const isThinkingTarget = Boolean(get().thinkingTurns[targetTurnKey]);
    const targetStreamMsgId = get().streamingMsgByTurn[targetTurnKey] ?? null;
    const targetFocusBubble = get().focusBubbleByTurn[targetTurnKey] ?? null;
    set({
      doc: nextDoc,
      viewMode: 'session',
      activeSessionId: sess.id,
      activeTab: stageTab,
      chatItems: sess.messages.length > 0 ? sess.messages : [],
      mobileSessionPane: sess.activeStage === 'none' ? 'chat' : 'stage',
      activeStepIndex: targetStage.steps.length,
      focusTargetCardId: lastSnap?.focus.targetCardId ?? targetStage.cards[0]?.id ?? null,
      chatDrawerOpen: false,
      stepMode: false,
      prefetchReady: false,
      marqueeMode: false,
      selectedCardId: null,
      selectedMindmapNodeId: null,
      selectedSlideBlockId: null,
      editingCardId: null,
      pendingTextAsk: null,
      focusManualOffset: { dx: 0, dy: 0 },
      handoverActive: false,
      handoverTitle: null,
      handoverQuestions: [],
      socraticModalOpen: false,
      activeBranchStep: null,
      pendingQuestion: null,
      pendingApproval: null,
      activeSwarm: null,
      docUndoStack: [],
      docRedoStack: [],
      isRunning: isRunningTarget,
      isThinking: isThinkingTarget,
      streamingAssistantId: isRunningTarget ? targetStreamMsgId : null,
      focusPose: isRunningTarget ? (isThinkingTarget ? 'thinking' : 'explaining') : 'idle',
      focusBubble: isRunningTarget ? targetFocusBubble : null,
      lessonCompleted: Boolean(lastSnap?.isFinal),
      lessonNextSuggestions: lastSnap?.nextSuggestions ?? [],
    });

    if (!isRunningTarget) {
      await get().updateConfigPartial({
        teachingMode:
          sess.activeStage === 'none'
            ? 'general-chat'
            : sess.teachingMode || 'canvas-step',
        selectiveSkills: [],
      });
    }
    await api.saveDocument(nextDoc);
  },

  startNewSession: async (initialPrompt, customTitle, opts) => {
    const flushed = syncWorkingStageIntoSession(get().doc, get().activeSessionId);
    const trimmed = initialPrompt?.trim() ?? '';
    const title =
      customTitle?.trim() ||
      (trimmed ? trimmed.slice(0, 22) : `新学习会话 ${(flushed.sessions?.length ?? 0) + 1}`);
    const id = `sess-${Date.now().toString(36)}`;
    const nowIso = new Date().toISOString();
    const targetStage: StageKind = opts?.targetStage ?? 'none';
    const teachingMode: TeachingMode =
      opts?.teachingMode ??
      (targetStage === 'canvas'
        ? 'canvas-step'
        : targetStage === 'mindmap'
          ? 'mindmap-step'
          : targetStage === 'slide'
            ? 'slide-step'
            : targetStage === 'exam'
              ? 'exam-mode'
              : targetStage === 'flashcard'
                ? 'flashcard-mode'
                : 'general-chat');
    const stageTab: WorkspaceTab =
      targetStage === 'mindmap'
        ? 'mindmap'
        : targetStage === 'slide'
          ? 'slide'
          : targetStage === 'exam'
            ? 'exam'
            : targetStage === 'flashcard'
              ? 'flashcard'
              : 'canvas';
    const welcome: ChatDrawerItem[] = trimmed
      ? []
      : [
          {
            id: `w-${Date.now()}`,
            role: 'assistant',
            text: `你好！欢迎来到《${flushed.title}》的新会话。告诉我你想学什么，我会按需只拉起最合适的一种讲解板块（画布 / 导图 / Slide / 试卷 / 词卡）。`,
            createdAt: nowIso,
          },
        ];
    const freshStage = createEmptySessionStageData(id, title);
    const newSession: StudySession = {
      id,
      title,
      teachingMode,
      activeStage: targetStage,
      messages: welcome,
      stageData: freshStage,
      updatedAt: nowIso,
    };
    const nextDoc: CanvasDocument = {
      ...flushed,
      revision: flushed.revision + 1,
      activeSessionId: id,
      ...freshStage,
      inkStrokes: [],
      sessions: [newSession, ...(flushed.sessions ?? [])],
    };

    set({
      doc: nextDoc,
      viewMode: 'session',
      activeSessionId: id,
      activeTab: stageTab,
      chatItems: welcome,
      mobileSessionPane: targetStage === 'none' ? 'chat' : 'stage',
      activeStepIndex: 0,
      focusTargetCardId: null,
      chatDrawerOpen: false,
      stepMode: false,
      prefetchReady: false,
      marqueeMode: false,
      selectedCardId: null,
      selectedMindmapNodeId: null,
      selectedSlideBlockId: null,
      editingCardId: null,
      pendingTextAsk: null,
      focusManualOffset: { dx: 0, dy: 0 },
      handoverActive: false,
      handoverTitle: null,
      handoverQuestions: [],
      socraticModalOpen: false,
      activeBranchStep: null,
      pendingQuestion: null,
      pendingApproval: null,
      activeSwarm: null,
      docUndoStack: [],
      docRedoStack: [],
      isRunning: false,
      isThinking: false,
      streamingAssistantId: null,
      focusPose: 'idle',
      focusBubble: null,
      lessonCompleted: false,
      lessonNextSuggestions: [],
    });

    await get().updateConfigPartial({
      teachingMode,
      selectiveSkills: opts?.skills ?? [],
    });
    await api.saveDocument(nextDoc);

    if (trimmed || (opts?.images && opts.images.length > 0)) {
      await get().sendPrompt(trimmed || '请结合我附带的资料开始讲解或整理笔记。', false, null, opts?.images);
    }
  },

  deleteSession: (sessionId) => {
    const nbId = get().doc.id;
    const isCurrent = get().activeSessionId === sessionId;
    void api.clearSessionState(nbId, sessionId);
    get().mutateDocument((d) => ({
      ...d,
      activeSessionId: isCurrent ? null : d.activeSessionId,
      sessions: (d.sessions ?? []).filter((s) => s.id !== sessionId),
    }));
    if (isCurrent) {
      set({
        viewMode: 'hub',
        activeSessionId: null,
        stepMode: false,
        chatDrawerOpen: false,
        isRunning: false,
        isThinking: false,
        streamingAssistantId: null,
        docUndoStack: [],
        docRedoStack: [],
        lessonCompleted: false,
        lessonNextSuggestions: [],
      });
    }
  },

  addNotebookSource: (title, kind, content, extra) => {
    const cleanTitle = title.trim();
    const cleanContent = content.trim();
    if (!cleanTitle) return;
    get().mutateDocument((d) => ({
      ...d,
      sources: [
        {
          id: `src-${Date.now().toString(36)}`,
          title: cleanTitle,
          kind,
          content: cleanContent,
          filePath: extra?.filePath ?? null,
          sizeBytes: extra?.sizeBytes ?? null,
          mimeType: extra?.mimeType ?? null,
          addedAt: new Date().toISOString(),
        },
        ...(d.sources ?? []),
      ],
    }));
    get().showToast(`已添加学习资料「${cleanTitle}」`);
  },

  uploadStudyFiles: async (files, targetNotebookId) => {
    const nbId = targetNotebookId ?? get().doc.id;
    if (!files || files.length === 0) return [];
    const imported: NotebookSource[] = [];
    for (const file of files) {
      try {
        const b64 = await readFileAsBase64(file);
        const saved = await api.saveUploadedStudyMaterial(
          nbId,
          file.name || `study-${Date.now().toString(36)}`,
          file.type || null,
          b64,
        );
        imported.push(saved);
      } catch (e) {
        get().showToast(`上传「${file.name}」失败：${String(e)}`);
      }
    }
    if (imported.length > 0 && nbId === get().doc.id) {
      set((s) => ({
        doc: {
          ...s.doc,
          revision: s.doc.revision + 1,
          sources: [...imported, ...(s.doc.sources ?? [])],
        },
      }));
    }
    if (imported.length > 0) {
      get().showToast(`已上传 ${imported.length} 个学习资料文件（点击可应用内打开）`);
    }
    return imported;
  },

  importNativeStudyFiles: async (targetNotebookId) => {
    const nbId = targetNotebookId ?? get().doc.id;
    try {
      // Use cross-platform WebView file picker + Rust `save_uploaded_study_material`
      // so Windows AND Android (`content://` SAF URIs) both work reliably with zero path errors!
      const files = await api.pickStudyFilesViaWebView();
      if (files.length === 0) return [];
      return await get().uploadStudyFiles(files, nbId);
    } catch (e) {
      get().showToast(`导入文件失败：${String(e)}`);
      return [];
    }
  },

  deleteNotebookSource: (sourceId) => {
    get().mutateDocument((d) => ({
      ...d,
      sources: (d.sources ?? []).filter((s) => s.id !== sourceId),
    }));
  },

  launchStageForSession: (stage, reason) => {
    const sid = get().activeSessionId;
    const nextTab: WorkspaceTab =
      stage === 'mindmap'
        ? 'mindmap'
        : stage === 'slide'
          ? 'slide'
          : stage === 'exam'
            ? 'exam'
            : stage === 'flashcard'
              ? 'flashcard'
              : 'canvas';
    const nextMode: TeachingMode =
      stage === 'mindmap'
        ? 'mindmap-step'
        : stage === 'slide'
          ? 'slide-step'
          : stage === 'exam'
            ? 'exam-mode'
            : stage === 'flashcard'
              ? 'flashcard-mode'
              : 'canvas-step';

    if (sid) {
      get().mutateDocument((d) => ({
        ...d,
        sessions: (d.sessions ?? []).map((s) =>
          s.id === sid
            ? { ...s, activeStage: stage, teachingMode: nextMode, updatedAt: new Date().toISOString() }
            : s,
        ),
      }));
    }
    set({
      activeTab: nextTab,
      mobileSessionPane: stage === 'none' ? 'chat' : 'stage',
    });
    void get().updateConfigPartial({ teachingMode: nextMode });
    if (stage !== 'none') {
      const label =
        stage === 'canvas'
          ? '自由画布'
          : stage === 'mindmap'
            ? '思维导图'
            : stage === 'slide'
              ? 'Slide 演示'
              : stage === 'exam'
                ? '互动试题'
                : '知识小卡';
      get().showToast(reason ? `AI 已拉起「${label}」：${reason}` : `AI 已拉起「${label}」讲解板块`);
    }
  },

  selectNotebook: async (id) => {
    try {
      const prevSid = get().activeSessionId;
      if (prevSid) {
        const flushed = syncWorkingStageIntoSession(get().doc, prevSid);
        void api.saveDocument(flushed);
      }
      if (api.isTauriRuntime()) {
        const loaded = normalizeDoc(await api.loadNotebook(id));
        set({
          doc: { ...loaded, activeConciergeSessionId: null },
          viewMode: 'hub',
          activeSessionId: null,
          stepMode: false,
          marqueeMode: false,
          chatDrawerOpen: false,
          activeStepIndex: 0,
          prefetchReady: false,
          selectedCardId: null,
          selectedMindmapNodeId: null,
          selectedSlideBlockId: null,
          editingCardId: null,
          pendingTextAsk: null,
          focusManualOffset: { dx: 0, dy: 0 },
          handoverActive: false,
          handoverTitle: null,
          handoverQuestions: [],
          socraticModalOpen: false,
          activeBranchStep: null,
          pendingQuestion: null,
          pendingApproval: null,
          activeSwarm: null,
          docUndoStack: [],
          docRedoStack: [],
          isRunning: false,
          isThinking: false,
          conciergeRunning: false,
          streamingAssistantId: null,
          focusPose: 'idle',
          focusBubble: null,
          lessonCompleted: false,
          lessonNextSuggestions: [],
        });
      } else {
        set({
          viewMode: 'hub',
          activeSessionId: null,
          stepMode: false,
          marqueeMode: false,
          chatDrawerOpen: false,
          isRunning: false,
          isThinking: false,
        });
      }
    } catch (e) {
      get().showToast(`切换笔记本失败: ${String(e)}`);
    }
  },

  createNewNotebook: async (title) => {
    const clean = title.trim();
    if (!clean) return;
    if (api.isTauriRuntime()) {
      const created = await api.createNotebook(clean);
      const list = await api.listNotebooks();
      set({ notebooks: list, doc: created, activeTab: 'canvas', stepMode: false });
      get().showToast(`已创建笔记本「${clean}」`);
    } else {
      const id = `nb-${Date.now().toString(36)}`;
      const fresh: CanvasDocument = {
        ...buildFallbackSampleDoc(),
        id,
        title: clean,
        cards: [
          {
            id: `card-${Date.now()}`,
            kind: 'note',
            title: clean,
            x: 120,
            y: 100,
            width: 380,
            height: 200,
            markdown: `## ${clean}\n\n双击编辑 Markdown / LaTeX 笔记，或让小鲸鱼开始 Step 推演。`,
            digestion: 'internalized',
            revealed: true,
            lockedPreview: false,
          },
        ],
        edges: [],
      };
      set((s) => ({
        notebooks: [
          { id, title: clean, icon: 'book', updatedAt: new Date().toISOString() },
          ...s.notebooks,
        ],
        doc: fresh,
        activeTab: 'canvas',
      }));
    }
  },

  deleteNotebook: async (notebookId) => {
    const targetMeta = get().notebooks.find((n) => n.id === notebookId);
    const title = targetMeta?.title ?? notebookId;
    const isDeletingCurrent = get().doc.id === notebookId;
    try {
      if (api.isTauriRuntime()) {
        const res = await api.deleteNotebook(notebookId);
        if (isDeletingCurrent) {
          if (res.nextDocument) {
            const loaded = normalizeDoc(res.nextDocument);
            set({
              notebooks: res.notebooks,
              doc: loaded,
              viewMode: 'hub',
              activeSessionId: null,
              stepMode: false,
              marqueeMode: false,
              chatDrawerOpen: false,
              activeStepIndex: 0,
              prefetchReady: false,
              isRunning: false,
              isThinking: false,
              focusPose: 'idle',
              focusBubble: null,
              lessonCompleted: false,
              lessonNextSuggestions: [],
            });
          } else {
            set({
              notebooks: res.notebooks,
              viewMode: 'new-notebook',
              activeSessionId: null,
              stepMode: false,
              marqueeMode: false,
              chatDrawerOpen: false,
              isRunning: false,
              isThinking: false,
            });
          }
        } else {
          set({ notebooks: res.notebooks });
        }
      } else {
        const remaining = get().notebooks.filter((n) => n.id !== notebookId);
        set({
          notebooks: remaining,
          ...(isDeletingCurrent
            ? {
                viewMode: remaining.length === 0 ? 'new-notebook' : 'hub',
                activeSessionId: null,
              }
            : {}),
        });
      }
      get().showToast(`已删除笔记本「${title}」`);
    } catch (e) {
      get().showToast(`删除笔记本失败：${String(e)}`);
    }
  },

  mutateDocument: (updater) => {
    const prev = get().doc;
    const synced = syncWorkingStageIntoSession(updater(prev), get().activeSessionId);
    const bumped: CanvasDocument = { ...synced, revision: prev.revision + 1 };
    const nextUndo = [...get().docUndoStack.slice(-29), prev];
    set({ doc: bumped, docUndoStack: nextUndo, docRedoStack: [], prefetchReady: false });
    void api.saveDocument(bumped);
  },

  undoDocument: () => {
    const stack = get().docUndoStack;
    if (stack.length === 0) return;
    const prevDoc = stack[stack.length - 1];
    const current = get().doc;
    set({
      doc: prevDoc,
      docUndoStack: stack.slice(0, -1),
      docRedoStack: [...get().docRedoStack.slice(-29), current],
    });
    void api.saveDocument(prevDoc);
  },

  redoDocument: () => {
    const stack = get().docRedoStack;
    if (stack.length === 0) return;
    const nextDoc = stack[stack.length - 1];
    const current = get().doc;
    set({
      doc: nextDoc,
      docUndoStack: [...get().docUndoStack.slice(-29), current],
      docRedoStack: stack.slice(0, -1),
    });
    void api.saveDocument(nextDoc);
  },

  setFocusManualOffset: (focusManualOffset) => set({ focusManualOffset }),
  resetFocusManualOffset: () => set({ focusManualOffset: { dx: 0, dy: 0 } }),

  setPermissionPreset: async (permissionPreset) => {
    set((s) => ({ config: { ...s.config, permissionPreset } }));
    await api.setPermissionPreset(permissionPreset);
    const labels: Record<PermissionPreset, string> = {
      'read-only-safe': '只读安全',
      'workspace-write': '工作区内修改',
      'full-access': '完全访问',
      'strict-silent': '静默拦截',
    };
    get().showToast(`本地命令权限已切换为「${labels[permissionPreset]}」`);
  },

  openMaterialViewer: (sourceId) => set({ viewingMaterialId: sourceId }),
  closeMaterialViewer: () => set({ viewingMaterialId: null }),
  openCreateModal: (tab = 'menu') => set({ createModalOpen: true, createModalTab: tab }),
  closeCreateModal: () => set({ createModalOpen: false }),

  createBlankCanvasSession: async (customTitle, opts) => {
    const isSketch = Boolean(opts?.sketchMode);
    const id = `sess-${isSketch ? 'sketch' : 'canvas'}-${Date.now().toString(36)}`;
    const now = new Date().toISOString();
    const count = (get().doc.sessions ?? []).length + 1;
    const title = customTitle?.trim() || (isSketch ? `空白草图 ${count}` : `自由画布 ${count}`);
    const baseStage = createEmptySessionStageData(id, title);
    const initialCards: CanvasCard[] = isSketch
      ? []
      : [
          {
            id: `card-${Date.now().toString(36)}`,
            kind: 'note',
            title,
            x: 120,
            y: 100,
            width: 400,
            height: 200,
            markdown:
              '双击编辑 **Markdown** 与 $LaTeX$ 公式，或使用顶部工具栏添加**文本 / 图片**，以及**圆珠笔 / 荧光笔 / 直尺 / 形状**自由书写与批注。',
            digestion: 'internalized',
            revealed: true,
            lockedPreview: false,
          },
        ];
    const stageData: SessionStageData = {
      ...baseStage,
      cards: initialCards,
    };
    const newSession: StudySession = {
      id,
      title,
      teachingMode: 'canvas-step',
      activeStage: 'canvas',
      messages: [
        {
          id: `m-${Date.now().toString(36)}`,
          role: 'assistant',
          text: isSketch
            ? `已为你新建空白草图「**${title}**」，画笔已就绪！你可以直接手写推导、用直尺画几何图形、插入图片或文本框，也可以随时在抽屉里让小鲸鱼读取并整理你的草图。`
            : `已为你新建空白自由画布「**${title}**」。你可以直接添加笔记卡、自由文本、图片或手写推导，也可以展开右侧抽屉随时让小鲸鱼读取画布并协助讲解。`,
          launchedStage: 'canvas',
          createdAt: now,
        },
      ],
      stageData,
      updatedAt: now,
    };

    const prevSid = get().activeSessionId;
    const baseDoc = prevSid ? syncWorkingStageIntoSession(get().doc, prevSid) : get().doc;
    const nextDoc: CanvasDocument = {
      ...baseDoc,
      revision: baseDoc.revision + 1,
      paperTheme: opts?.paperTheme ?? baseDoc.paperTheme,
      paperPattern: opts?.paperPattern ?? (isSketch ? 'grid' : baseDoc.paperPattern),
      activeSessionId: id,
      cards: stageData.cards,
      edges: stageData.edges,
      mindmap: stageData.mindmap,
      slideDeck: stageData.slideDeck,
      examPaper: stageData.examPaper,
      flashcardDeck: stageData.flashcardDeck,
      steps: stageData.steps,
      branches: stageData.branches,
      pinTags: stageData.pinTags,
      inkStrokes: [],
      sessions: [newSession, ...(baseDoc.sessions ?? [])],
    };

    set({
      doc: nextDoc,
      viewMode: 'session',
      activeSessionId: id,
      activeTab: 'canvas',
      mobileSessionPane: 'stage',
      stepMode: false,
      chatDrawerOpen: false,
      selectedCardId: null,
      selectedMindmapNodeId: null,
      selectedSlideBlockId: null,
      editingCardId: null,
      pendingTextAsk: null,
      focusManualOffset: { dx: 0, dy: 0 },
      handoverActive: false,
      handoverTitle: null,
      handoverQuestions: [],
      socraticModalOpen: false,
      activeBranchStep: null,
      pendingQuestion: null,
      pendingApproval: null,
      activeSwarm: null,
      docUndoStack: [],
      docRedoStack: [],
      isRunning: false,
      isThinking: false,
      streamingAssistantId: null,
      focusTargetCardId: initialCards[0]?.id ?? null,
      focusPose: 'idle',
      focusBubble: null,
      lessonCompleted: false,
      lessonNextSuggestions: [],
      chatItems: newSession.messages.map((m) => ({
        id: m.id,
        role: m.role,
        text: m.text,
        launchedStage: m.launchedStage,
        createdAt: m.createdAt,
      })),
    });
    await api.saveDocument(nextDoc);
    get().showToast(isSketch ? `已新建空白草图「${title}」` : `已新建自由画布「${title}」`);
  },

  createNotesFromPhotos: async ({ title, photos, targetStage, instruction }) => {
    if (photos.length === 0) return;
    // If user triggers Photo-to-Notes before creating any notebook (fresh install), auto-create one first!
    if (get().notebooks.length === 0 || get().doc.id === '__empty__') {
      await get().createNewNotebook(title?.trim() || '拍照学习笔记');
    }
    const now = new Date().toISOString();
    const timeTag = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    const sessionTitle = title?.trim() || `拍照转笔记 (${timeTag})`;
    const id = `sess-photo-${Date.now().toString(36)}`;
    const baseStage = createEmptySessionStageData(id, sessionTitle);
    const teachingMode: TeachingMode =
      targetStage === 'mindmap'
        ? 'mindmap-step'
        : targetStage === 'flashcard'
          ? 'flashcard-mode'
          : 'canvas-step';

    // Embed original photo(s) as image cards on canvas so user can compare side-by-side with AI notes
    const photoCards: CanvasCard[] = photos.map((p, idx) => {
      const aspect = p.width / Math.max(1, p.height);
      const cardW = Math.min(400, Math.max(260, Math.round(280 * Math.min(1.5, aspect))));
      const cardH = Math.min(340, Math.max(180, Math.round(cardW / Math.max(0.55, aspect)) + 52));
      return {
        id: `photo-card-${Date.now().toString(36)}-${idx}`,
        kind: 'image',
        title: photos.length > 1 ? `原始照片 #${idx + 1}` : `原始照片 · ${p.name.replace(/\.[^.]+$/, '')}`,
        x: 80,
        y: 90 + idx * (cardH + 36),
        width: cardW,
        height: cardH,
        markdown: `![${p.name}](${p.dataUrl})`,
        digestion: 'internalized',
        sourceAnchor: '拍照原图',
        revealed: true,
        lockedPreview: false,
      };
    });

    const stageData: SessionStageData = {
      ...baseStage,
      cards: photoCards,
    };

    const newSession: StudySession = {
      id,
      title: sessionTitle,
      teachingMode,
      activeStage: targetStage,
      messages: [],
      stageData,
      updatedAt: now,
    };

    // Persist uploaded photos into `doc.sources` so they can also be opened & annotated in MaterialViewerModal
    const nbIdForPhotos = get().doc.id;
    const savedPhotoSources: NotebookSource[] = [];
    for (const p of photos) {
      if (p.base64Data) {
        try {
          const saved = await api.saveUploadedStudyMaterial(
            nbIdForPhotos,
            p.name,
            p.mediaType || 'image/jpeg',
            p.base64Data,
          );
          savedPhotoSources.push(saved);
        } catch {
          // non-fatal
        }
      }
    }

    const prevSid = get().activeSessionId;
    const baseDoc = prevSid ? syncWorkingStageIntoSession(get().doc, prevSid) : get().doc;
    const nextDoc: CanvasDocument = {
      ...baseDoc,
      revision: baseDoc.revision + 1,
      activeSessionId: id,
      cards: stageData.cards,
      edges: stageData.edges,
      mindmap: stageData.mindmap,
      slideDeck: stageData.slideDeck,
      examPaper: stageData.examPaper,
      flashcardDeck: stageData.flashcardDeck,
      steps: stageData.steps,
      branches: stageData.branches,
      pinTags: stageData.pinTags,
      inkStrokes: [],
      sources: [...savedPhotoSources, ...(baseDoc.sources ?? [])],
      sessions: [newSession, ...(baseDoc.sessions ?? [])],
    };

    const nextCfg: RuntimeConfig = { ...get().config, teachingMode, selectiveSkills: [] };
    set({
      doc: nextDoc,
      config: nextCfg,
      viewMode: 'session',
      activeSessionId: id,
      activeTab: targetStage,
      mobileSessionPane: 'stage',
      stepMode: false,
      chatDrawerOpen: true,
      selectedCardId: null,
      selectedMindmapNodeId: null,
      selectedSlideBlockId: null,
      editingCardId: null,
      docUndoStack: [],
      docRedoStack: [],
      focusTargetCardId: photoCards[0]?.id ?? null,
      focusPose: 'thinking',
      focusBubble: null,
      lessonCompleted: false,
      lessonNextSuggestions: [],
      chatItems: [],
      createModalOpen: false,
    });
    await api.saveDocument(nextDoc);
    await api.updateRuntimeConfig(nextCfg);

    const targetDesc =
      targetStage === 'mindmap'
        ? '思维导图（调用 mindmap_upsert_node 搭建结构化知识树）'
        : targetStage === 'flashcard'
          ? '知识小卡（调用 flashcard_create_deck 提取核心概念/词条/公式卡）'
          : '自由画布笔记卡（调用 canvas_upsert_card + canvas_connect 整理成结构化 Markdown + $LaTeX$ 笔记，并与左侧原始照片并排）';

    const extraNote = instruction?.trim() ? `\n用户额外要求：${instruction.trim()}` : '';
    const prompt = `我刚刚拍摄/上传了 ${photos.length} 张学习照片（可能是板书、书页、手写草稿或题目）。请仔细识别图片中的全部文字、数学公式（转为规范 LaTeX）和核心逻辑，帮我整理成「${targetDesc}」并给出重点提炼与易错提示。${extraNote}`;

    await get().sendPrompt(
      prompt,
      false,
      null,
      photos.map((p) => ({ mediaType: p.mediaType, base64Data: p.base64Data })),
    );
  },

  renameSession: (sessionId, newTitle) => {
    const clean = newTitle.trim();
    if (!clean) return;
    const now = new Date().toISOString();
    const cur = get().doc;
    const exists = (cur.sessions ?? []).some((s) => s.id === sessionId);
    if (!exists) return;
    const nextDoc: CanvasDocument = {
      ...cur,
      revision: cur.revision + 1,
      sessions: (cur.sessions ?? []).map((s) =>
        s.id === sessionId ? { ...s, title: clean, updatedAt: now } : s,
      ),
    };
    set({ doc: nextDoc });
    void api.saveDocument(nextDoc);
    get().showToast(`会话已重命名为「${clean}」`);
  },

  respondCommandApproval: async (decision) => {
    const req = get().pendingApproval;
    if (!req) return;
    try {
      await api.resolveCommandApproval(req.requestId, decision);
      // Only dismiss the card after the backend accepted the decision; on a failed
      // invoke the user can retry instead of silently cancelling the request.
      if (get().pendingApproval?.requestId === req.requestId) {
        set({ pendingApproval: null });
      }
    } catch (e) {
      get().showToast(`审批回传失败：${String(e)}`);
    }
  },

  respondAskUser: async (answer) => {
    const req = get().pendingQuestion;
    if (!req) return;
    try {
      await api.resolveAskUser(req.requestId, answer);
      if (get().pendingQuestion?.requestId === req.requestId) {
        set({ pendingQuestion: null, socraticModalOpen: false });
      }
    } catch (e) {
      get().showToast(`回答回传失败：${String(e)}`);
    }
  },

  setSocraticModalOpen: (open) => set({ socraticModalOpen: open }),

  autoLayoutCanvas: (measuredHeights, notify = false) => {
    get().mutateDocument((d) => ({
      ...d,
      cards: autoLayoutCards(d.cards, d.edges, measuredHeights),
    }));
    if (notify) {
      get().showToast('已按推导顺序自动整理画布排版');
    }
  },

  addQuickNoteCard: () => {
    const id = `card-${Date.now().toString(36)}`;
    get().mutateDocument((d) => {
      const n = d.cards.length;
      return {
        ...d,
        cards: [
          ...d.cards,
          {
            id,
            kind: 'note',
            title: `新笔记卡 #${n + 1}`,
            x: 140 + (n % 2) * 440,
            y: 120 + Math.floor(n / 2) * 260,
            width: 380,
            height: 200,
            markdown: '双击卡片进入专注编辑，支持 Markdown 与 $LaTeX$ 公式。',
            digestion: 'internalized',
            revealed: true,
            lockedPreview: false,
          },
        ],
      };
    });
    set({ editingCardId: id });
  },

  toggleCardDigestion: (cardId) => {
    get().mutateDocument((d) => ({
      ...d,
      cards: d.cards.map((c) =>
        c.id === cardId
          ? { ...c, digestion: c.digestion === 'internalized' ? 'ai-draft' : 'internalized' }
          : c,
      ),
    }));
    set({ focusPose: 'celebrating', focusBubble: '太棒啦！又内化了一张核心卡片！' });
    window.setTimeout(() => {
      if (!get().isRunning && !get().stepMode) {
        set({ focusPose: 'idle', focusBubble: null });
      }
    }, 2800);
  },

  askRegionAndPin: async (args) => {
    set({ isThinking: true, focusPose: 'curious' });
    try {
      if (!api.isTauriRuntime()) {
        const pin: PinTag = {
          id: `pin-${Date.now().toString(36)}`,
          x: args.x,
          y: args.y,
          title: args.question.slice(0, 14) || '区域批注',
          question: args.question,
          answer:
            args.askMode === 'image'
              ? '（预览模式）已捕获框选区域截图！在桌面端连接 DeepSeek / opencode-go 后，这里将显示多模态视觉模型的精准解析。'
              : `（预览模式）已提取框选文字上下文（${args.selectedText?.length ?? 0} 字）。桌面端将调用模型在此位置插上实时解答标签。`,
          askMode: args.askMode,
          thumbnailDataUrl: args.imageBase64 ?? null,
          createdAt: new Date().toISOString(),
        };
        get().mutateDocument((d) => ({ ...d, pinTags: [...(d.pinTags ?? []), pin] }));
        set({ isThinking: false, focusPose: 'explaining', marqueeMode: false });
        return pin;
      }

      const pinNotebookId = get().doc.id;
      const pinSessionId = get().activeSessionId;
      const res = await api.askRegionPin({
        ...args,
        notebookId: pinNotebookId,
        sessionId: pinSessionId,
      });
      set((s) => {
        if (s.doc.id !== pinNotebookId) return { isThinking: false, marqueeMode: false };
        if (s.activeSessionId === pinSessionId) {
          const merged = syncWorkingStageIntoSession(
            {
              ...s.doc,
              revision: res.document.revision,
              pinTags: [...(s.doc.pinTags ?? []), res.pin],
            },
            pinSessionId,
          );
          return {
            doc: merged,
            isThinking: false,
            focusPose: 'explaining',
            marqueeMode: false,
          };
        }
        return {
          doc: {
            ...s.doc,
            revision: res.document.revision,
            sessions: (s.doc.sessions ?? []).map((sess) =>
              sess.id === pinSessionId && sess.stageData
                ? {
                    ...sess,
                    stageData: {
                      ...sess.stageData,
                      pinTags: [...(sess.stageData.pinTags ?? []), res.pin],
                    },
                  }
                : sess,
            ),
          },
          isThinking: false,
          marqueeMode: false,
        };
      });
      get().showToast(`已在框选处插入批注标签「${res.pin.title}」`);
      return res.pin;
    } catch (err) {
      set({ isThinking: false, focusPose: 'caution' });
      get().showToast(`框选提问失败：${String(err)}`);
      return null;
    }
  },

  deletePinTag: (pinId) => {
    get().mutateDocument((d) => ({
      ...d,
      pinTags: (d.pinTags ?? []).filter((p) => p.id !== pinId),
    }));
  },

  convertPinToNoteCard: (pinId) => {
    const pin = (get().doc.pinTags ?? []).find((p) => p.id === pinId);
    if (!pin) return;
    get().mutateDocument((d) => ({
      ...d,
      cards: [
        ...d.cards,
        {
          id: `card-pin-${Date.now().toString(36)}`,
          kind: 'note',
          title: pin.title,
          x: pin.x + 24,
          y: pin.y + 24,
          width: 370,
          height: 210,
          markdown: `> 问：${pin.question}\n\n${pin.answer}`,
          digestion: 'ai-draft',
          revealed: true,
          lockedPreview: false,
        },
      ],
      pinTags: (d.pinTags ?? []).filter((p) => p.id !== pinId),
    }));
    get().showToast('已将小标签转为正式笔记卡');
  },

  setTeachingMode: async (teachingMode) => {
    await get().updateConfigPartial({ teachingMode });
    if (teachingMode === 'mindmap-step') set({ activeTab: 'mindmap' });
    else if (teachingMode === 'slide-step') set({ activeTab: 'slide' });
    else set({ activeTab: 'canvas' });
    get().showToast(`已切换讲解模式并主动注入对应 Skill 与 Tool：${teachingMode}`);
  },

  updateSpeechConfigPartial: async (patch) => {
    const next = { ...get().speechConfig, ...patch };
    set({ speechConfig: next });
    await api.updateSpeechConfig(next);
  },

  clearSpeechCacheNow: async () => {
    const stats = await api.clearSpeechCache();
    set({ speechCacheStats: stats });
    get().showToast('已清空本地语音缓存');
  },

  setAutoAdvanceStep: (enabled) => {
    try {
      window.localStorage.setItem('jj_auto_advance_step', enabled ? '1' : '0');
    } catch {
      // ignore storage failure
    }
    set({
      autoAdvanceStep: enabled,
      ...(enabled ? {} : { autoAdvanceCountdownSec: null }),
    });
    get().showToast(
      enabled
        ? '已开启 Step 自动推进（按语音播完或文本阅读时长自动下一步）'
        : '已关闭 Step 自动推进',
    );
  },

  setAutoAdvanceCountdownSec: (autoAdvanceCountdownSec) => set({ autoAdvanceCountdownSec }),

  stopSpeaking: () => {
    stopActiveAudio();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    set({ isTtsSpeaking: false });
  },

  speakText: async (text) => {
    const clean = text
      .replace(/\$\$[\s\S]*?\$\$/g, ' ')
      .replace(/\$[^$\n]+\$/g, ' ')
      .replace(/[$#*`>]/g, '')
      .trim();
    if (!clean) return false;

    const speakWebFallback = (): Promise<boolean> =>
      new Promise<boolean>((resolve) => {
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
          resolve(false);
          return;
        }
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(clean);
        u.lang = 'zh-CN';
        u.onend = () => resolve(true);
        u.onerror = () => resolve(false);
        window.speechSynthesis.speak(u);
      });

    set({ isTtsSpeaking: true });
    try {
      if (!api.isTauriRuntime()) {
        return await speakWebFallback();
      }
      try {
        const res = await api.synthesizeSpeech(clean, get().speechConfig.ttsVoice);
        const stats = await api.getSpeechCacheStats();
        set({ speechCacheStats: stats });
        return await playBase64Audio(res.audioBase64, res.mimeType);
      } catch (e) {
        get().showToast(`TTS API 回退本地朗读：${String(e)}`);
        return await speakWebFallback();
      }
    } finally {
      set({ isTtsSpeaking: false });
    }
  },

  transcribeWav: async (wav) => {
    if (!api.isTauriRuntime()) {
      get().showToast('浏览器预览模式暂不可调用 Rust ASR，请使用桌面端');
      return null;
    }
    try {
      const res = await api.transcribeAudio(wav);
      const stats = await api.getSpeechCacheStats();
      set({ speechCacheStats: stats });
      get().showToast(res.cached ? 'ASR 命中本地缓存' : `ASR 转写完成（${res.provider}）`);
      return res.text;
    } catch (e) {
      get().showToast(`语音识别失败：${String(e)}`);
      return null;
    }
  },

  compactNow: async () => {
    try {
      const report = await api.compactSession(get().doc.id, get().activeSessionId);
      get().showToast(
        report.shadowedMessages > 0
          ? `上下文已压缩（收拢 ${report.shadowedMessages} 条记录，剩余 ${report.remainingMessages} 条）`
          : report.summaryPreview,
      );
    } catch (e) {
      get().showToast(`压缩失败：${String(e)}`);
    }
  },

  setModelAndEffort: async (provider, model, reasoningEffort) => {
    const matched = get().models.find((m) => m.provider === provider && m.id === model);
    const clampedEffort = matched
      ? resolveEffortForModel(matched, reasoningEffort)
      : reasoningEffort;
    const next: RuntimeConfig = {
      ...get().config,
      provider,
      model,
      reasoningEffort: clampedEffort,
    };
    set({
      config: next,
      telemetry: { ...get().telemetry, provider, model, reasoningEffort: clampedEffort },
    });
    await api.updateRuntimeConfig(next);
  },

  updateConfigPartial: async (patch) => {
    const next: RuntimeConfig = { ...get().config, ...patch };
    set({
      config: next,
      telemetry: {
        ...get().telemetry,
        provider: next.provider,
        model: next.model,
        reasoningEffort: next.reasoningEffort,
      },
    });
    await api.updateRuntimeConfig(next);
  },

  refreshModels: async (force = true) => {
    if (get().modelsRefreshing) return;
    set({ modelsRefreshing: true });
    try {
      const models = await api.listModels(force);
      const cfg = get().config;
      const matched = models.find((m) => m.provider === cfg.provider && m.id === cfg.model);
      const clampedEffort = matched
        ? resolveEffortForModel(matched, cfg.reasoningEffort)
        : cfg.reasoningEffort;
      const nextCfg =
        clampedEffort !== cfg.reasoningEffort ? { ...cfg, reasoningEffort: clampedEffort } : cfg;
      set({
        models,
        config: nextCfg,
        telemetry: { ...get().telemetry, reasoningEffort: nextCfg.reasoningEffort },
      });
      if (nextCfg !== cfg) {
        await api.updateRuntimeConfig(nextCfg);
      }
      const apiCount = models.filter((m) => m.fromApi).length;
      get().showToast(
        apiCount > 0
          ? `已从 Provider API 同步 ${apiCount} 个模型与思考强度（共 ${models.length} 个可用）`
          : `已刷新模型列表（共 ${models.length} 个；未连接的服务商暂用离线预设）`,
      );
    } catch (e) {
      get().showToast(`刷新模型列表失败：${String(e)}`);
    } finally {
      set({ modelsRefreshing: false });
    }
  },

  refreshAuth: async () => {
    const [auth, customProviders, models] = await Promise.all([
      api.getAuthStatus(),
      api.listCustomProviders(),
      api.listModels(true),
    ]);
    const cfg = get().config;
    const matched = models.find((m) => m.provider === cfg.provider && m.id === cfg.model);
    const clampedEffort = matched
      ? resolveEffortForModel(matched, cfg.reasoningEffort)
      : cfg.reasoningEffort;
    const nextCfg =
      clampedEffort !== cfg.reasoningEffort ? { ...cfg, reasoningEffort: clampedEffort } : cfg;
    set({
      auth,
      customProviders,
      models,
      config: nextCfg,
      telemetry: { ...get().telemetry, reasoningEffort: nextCfg.reasoningEffort },
    });
    if (nextCfg !== cfg) {
      await api.updateRuntimeConfig(nextCfg);
    }
  },

  saveCustomProvider: async (cfg, apiKey) => {
    const customProviders = await api.upsertCustomProvider(cfg, apiKey);
    const models = await api.listModels(true);
    set({ customProviders, models });
  },

  removeCustomProvider: async (id) => {
    const customProviders = await api.deleteCustomProvider(id);
    const models = await api.listModels(true);
    set({ customProviders, models });
  },

  enterStepMode: () => {
    const { doc } = get();
    const lastSnap = doc.steps.length > 0 ? doc.steps[doc.steps.length - 1] : null;
    set({
      stepMode: true,
      sidebarOpen: false, // 聚光灯入场自动折叠左侧栏
      activeTab: 'canvas',
      focusPose: lastSnap?.focus.pose ?? 'explaining',
      focusTargetCardId: lastSnap?.focus.targetCardId ?? doc.cards[0]?.id ?? null,
      focusBubble:
        lastSnap
          ? lastSnap.focus.bubble ?? '点击「下一步」继续实时单步推演。'
          : '准备好了！点「下一步」我会一步步在画布上带你推导，不会一次性刷屏。',
      activeStepIndex: doc.steps.length,
      lessonCompleted: Boolean(lastSnap?.isFinal),
      lessonNextSuggestions: lastSnap?.nextSuggestions ?? [],
    });
  },

  exitStepMode: () => {
    set({
      stepMode: false,
      sidebarOpen: typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
      activeBranchStep: null,
      focusPose: 'idle',
      focusBubble: null,
      handoverActive: false,
      handoverTitle: null,
      handoverQuestions: [],
      socraticModalOpen: false,
      lessonCompleted: false,
      lessonNextSuggestions: [],
    });
  },

  jumpToStep: (stepIndex) => {
    const snap = get().doc.steps.find((s) => s.stepIndex === stepIndex);
    if (!snap) return;
    set((s) => ({
      activeStepIndex: stepIndex,
      focusTargetCardId: snap.focus.targetCardId ?? null,
      focusPose: snap.focus.pose,
      focusBubble: snap.focus.bubble ?? snap.summary,
      lessonCompleted: Boolean(snap.isFinal),
      lessonNextSuggestions: snap.nextSuggestions ?? [],
      doc: {
        ...s.doc,
        cards: snap.cards,
        edges: snap.edges,
      },
    }));
  },

  sendPrompt: async (prompt, isNextStep = false, branchStep = null, explicitImages, attachments) => {
    const resolved = buildTurnPayloadFromAttachments(prompt, attachments ?? []);
    const allImages = [...(explicitImages ?? []), ...resolved.images];
    let trimmed = resolved.modelPrompt.trim();
    if (!trimmed && allImages.length === 0) return;

    const originSessionId = get().activeSessionId;
    const originNotebookId = get().doc.id;

    // Persist newly uploaded attachments (photos, images, PDFs, Office docs, Markdown, code)
    // into Vault & `doc.sources`; skip re-uploading attachments reused from existing `doc.sources`!
    if ((attachments ?? []).length > 0) {
      const newlySaved: NotebookSource[] = [];
      const reusedSources: NotebookSource[] = [];
      for (const att of attachments ?? []) {
        if (att.existingSourceId) {
          const existing = (get().doc.sources ?? []).find((s) => s.id === att.existingSourceId);
          if (existing) reusedSources.push(existing);
          continue;
        }
        if (!att.base64Data) continue;
        try {
          const saved = await api.saveUploadedStudyMaterial(
            originNotebookId,
            att.name,
            att.mediaType || null,
            att.base64Data,
          );
          newlySaved.push(saved);
        } catch (e) {
          console.warn('Save uploaded attachment to sources failed:', e);
        }
      }
      if (newlySaved.length > 0) {
        set((s) => {
          if (s.doc.id !== originNotebookId) return {};
          return {
            doc: {
              ...s.doc,
              revision: s.doc.revision + 1,
              sources: [...newlySaved, ...(s.doc.sources ?? [])],
            },
          };
        });
      }
      const allAttachedSources = [...newlySaved, ...reusedSources];
      if (allAttachedSources.length > 0) {
        const refs = allAttachedSources
          .map((src) =>
            src.kind === 'pdf'
              ? `- 《${src.title}》（sourceId: \`${src.id}\`, PDF — 如含公式/图表/扫描页请调用 \`read_pdf_pages\` 截图视觉精读）`
              : `- 《${src.title}》（sourceId: \`${src.id}\`, ${src.kind}）`,
          )
          .join('\n');
        trimmed = `${trimmed}\n\n[本轮引用的学习资料库文件，可按 sourceId 读取：\n${refs}]`;
      }
    }
    const originSessionTitle =
      (get().doc.sessions ?? []).find((s) => s.id === originSessionId)?.title ?? '学习会话';
    const turnKey = sessionTurnKey(originNotebookId, originSessionId);
    const isViewingOrigin = (s: AcademyStore) =>
      s.doc.id === originNotebookId && s.activeSessionId === originSessionId;

    const clearTurnFlags = (s: AcademyStore) => {
      const nextRunning = { ...s.runningTurns };
      delete nextRunning[turnKey];
      const nextThinking = { ...s.thinkingTurns };
      delete nextThinking[turnKey];
      const nextStreaming = { ...s.streamingMsgByTurn };
      delete nextStreaming[turnKey];
      return {
        runningTurns: nextRunning,
        thinkingTurns: nextThinking,
        streamingMsgByTurn: nextStreaming,
        runningSessionId: s.runningSessionId === originSessionId ? null : s.runningSessionId,
      };
    };

    const patchOriginMessages = (
      s: AcademyStore,
      fn: (msgs: ChatDrawerItem[]) => ChatDrawerItem[],
    ): Pick<AcademyStore, 'chatItems' | 'doc'> => {
      const sameNb = s.doc.id === originNotebookId;
      const viewing = isViewingOrigin(s);
      const nextChatItems = viewing ? fn(s.chatItems) : s.chatItems;
      if (!sameNb || !originSessionId) {
        return { chatItems: nextChatItems, doc: s.doc };
      }
      const nextSessions = (s.doc.sessions ?? []).map((sess) => {
        if (sess.id !== originSessionId) return sess;
        const base = viewing ? s.chatItems : sess.messages;
        return {
          ...sess,
          messages: fn(base),
          updatedAt: new Date().toISOString(),
        };
      });
      return {
        chatItems: nextChatItems,
        doc: { ...s.doc, sessions: nextSessions },
      };
    };

    const userItem: ChatDrawerItem = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: resolved.displayText || trimmed,
      branchLabel: branchStep ? `Step ${branchStep}.1` : undefined,
      attachments: resolved.previews.length > 0 ? resolved.previews : undefined,
      createdAt: new Date().toISOString(),
    };
    const assistantId = `a-${Date.now() + 1}`;
    const assistantPlaceholder: ChatDrawerItem = {
      id: assistantId,
      role: 'assistant',
      text: '',
      reasoning: '',
      branchLabel: branchStep ? `Step ${branchStep}.1` : undefined,
      createdAt: new Date().toISOString(),
    };

    set((s) => ({
      isRunning: true,
      runningSessionId: originSessionId,
      runningTurns: { ...s.runningTurns, [turnKey]: true },
      thinkingTurns: { ...s.thinkingTurns, [turnKey]: true },
      streamingMsgByTurn: { ...s.streamingMsgByTurn, [turnKey]: assistantId },
      // Reset per-turn bubble tracker so the new step's narration is NEVER blocked by Step N-1's bubble!
      focusBubbleByTurn: { ...s.focusBubbleByTurn, [turnKey]: null },
      isThinking: true,
      streamingAssistantId: assistantId,
      focusPose: 'thinking',
      // Keep previous narration smoothly until the new step's `stage_point_and_say` arrives so captions never flash/disappear!
      focusBubble: s.stepMode ? s.focusBubble : null,
      handoverActive: false,
      handoverTitle: null,
      handoverQuestions: [],
      socraticModalOpen: false,
      lessonCompleted: false,
      lessonNextSuggestions: [],
      activeBranchStep: branchStep,
      ...patchOriginMessages(s, (msgs) => [...msgs, userItem, assistantPlaceholder]),
    }));

    // Persist user message immediately so background persistence stays in sync if user navigates away
    void api.saveDocument(get().doc);

    if (!api.isTauriRuntime()) {
      // Clean preview simulation when running in pure Vite browser outside Tauri
      await new Promise((r) => setTimeout(r, 650));
      let simStage: StageKind | undefined;
      if (/导图|思维导图|mindmap|梳理/i.test(trimmed)) simStage = 'mindmap';
      else if (/slide|幻灯片|ppt|分镜/i.test(trimmed)) simStage = 'slide';
      else if (/画布|推导|公式|一步步|canvas/i.test(trimmed)) simStage = 'canvas';

      const replyText = simStage
        ? `好的！针对你的问题，我按需为你拉起了**${
            simStage === 'canvas' ? '自由画布' : simStage === 'mindmap' ? '思维导图' : 'Slide 分镜'
          }**单一讲解板块（不会一次性堆叠其他未请求的板块）。在桌面端或 Android 端接入 DeepSeek / opencode-go 后，我会在此板块里逐步为你推演！`
        : '收到！我们可以在当前对话里先梳理清楚思路；如果你希望我用**自由画布**、**思维导图**或 **Slide** 中的某一种方式带你一步步可视化讲解，随时告诉我，我会在对话中按需拉起对应的单一板块！';

      if (simStage && isViewingOrigin(get())) {
        get().launchStageForSession(simStage, '根据当前对话需求按需拉起');
      }

      set((s) => {
        const patched = patchOriginMessages(s, (msgs) =>
          msgs.map((it) =>
            it.id === assistantId
              ? {
                  ...it,
                  reasoning: '分析用户提问意图 → 决定是否按需拉起单一讲解板块（严禁一次生成多种板块）。',
                  thinkingDurationSec: 1,
                  text: replyText,
                  launchedStage: simStage,
                }
              : it,
          ),
        );
        const viewing = isViewingOrigin(s);
        return {
          ...patched,
          ...clearTurnFlags(s),
          ...(viewing
            ? {
                isRunning: false,
                isThinking: false,
                streamingAssistantId: null,
                focusPose: 'explaining' as const,
                focusBubble: simStage ? '已为你拉起专属讲解舞台！' : null,
              }
            : {}),
        };
      });
      return;
    }

    let thinkingStartedAt: number | null = null;
    let thinkingFinalized = false;
    const finalizeThinkingIfNeeded = () => {
      if (thinkingStartedAt !== null && !thinkingFinalized) {
        thinkingFinalized = true;
        const durationSec = Math.max(1, Math.round((Date.now() - thinkingStartedAt) / 1000));
        set((s) =>
          patchOriginMessages(s, (msgs) =>
            msgs.map((it) =>
              it.id === assistantId ? { ...it, thinkingDurationSec: durationSec } : it,
            ),
          ),
        );
      }
    };

    try {
      await api.runAgentTurn(
        trimmed,
        isNextStep,
        branchStep,
        (ev: RuntimeEvent) => {
          switch (ev.type) {
          case 'thinking-started':
            if (thinkingStartedAt === null) thinkingStartedAt = Date.now();
            thinkingFinalized = false;
            set((s) => ({
              thinkingTurns: { ...s.thinkingTurns, [turnKey]: true },
              ...(isViewingOrigin(s) ? { isThinking: true, focusPose: 'thinking' } : {}),
            }));
            break;
          case 'reasoning-delta':
            if (thinkingStartedAt === null) thinkingStartedAt = Date.now();
            thinkingFinalized = false;
            set((s) => {
              const patched = patchOriginMessages(s, (msgs) =>
                msgs.map((it) =>
                  it.id === assistantId
                    ? { ...it, reasoning: (it.reasoning ?? '') + ev.delta }
                    : it,
                ),
              );
              return {
                ...patched,
                thinkingTurns: { ...s.thinkingTurns, [turnKey]: true },
                ...(isViewingOrigin(s) ? { isThinking: true, focusPose: 'thinking' } : {}),
              };
            });
            break;
          case 'text-delta':
            finalizeThinkingIfNeeded();
            set((s) => {
              const patched = patchOriginMessages(s, (msgs) =>
                msgs.map((it) =>
                  it.id === assistantId ? { ...it, text: it.text + ev.delta } : it,
                ),
              );
              const nextThinking = { ...s.thinkingTurns, [turnKey]: false };
              return {
                ...patched,
                thinkingTurns: nextThinking,
                ...(isViewingOrigin(s)
                  ? {
                      isThinking: false,
                      focusPose: s.focusPose === 'thinking' ? 'explaining' : s.focusPose,
                    }
                  : {}),
              };
            });
            break;
          case 'tool-started': {
            finalizeThinkingIfNeeded();
            if (isViewingOrigin(get())) {
              set({ isThinking: false, focusPose: 'writing' });
            }
            const inferred = inferStageFromTool(ev.name);
            if (inferred) {
              if (isViewingOrigin(get())) {
                const sess = (get().doc.sessions ?? []).find((s) => s.id === originSessionId);
                if (!sess || sess.activeStage === 'none') {
                  get().launchStageForSession(inferred);
                }
              } else if (get().doc.id === originNotebookId && originSessionId) {
                set((s) => ({
                  doc: {
                    ...s.doc,
                    sessions: (s.doc.sessions ?? []).map((sess) =>
                      sess.id === originSessionId && sess.activeStage === 'none'
                        ? { ...sess, activeStage: inferred }
                        : sess,
                    ),
                  },
                }));
              }
              set((s) =>
                patchOriginMessages(s, (msgs) =>
                  msgs.map((it) =>
                    it.id === assistantId ? { ...it, launchedStage: inferred } : it,
                  ),
                ),
              );
            }
            break;
          }
          case 'tool-finished':
            set((s) =>
              patchOriginMessages(s, (msgs) => [
                ...msgs,
                {
                  id: `t-${ev.outcome.toolCallId}`,
                  role: 'tool',
                  toolName: ev.outcome.toolName,
                  text: ev.outcome.content,
                  isError: ev.outcome.isError,
                  createdAt: new Date().toISOString(),
                },
              ]),
            );
            break;
          case 'ui-effect': {
            const eff = ev.effect;
            if (eff.kind === 'canvas-mutated') {
              const incomingCards = hasCardOverlaps(eff.document.cards)
                ? autoLayoutCards(eff.document.cards, eff.document.edges)
                : eff.document.cards;
              set((s) => {
                if (s.doc.id !== originNotebookId) return {};
                const updatedTitle = eff.document.title || s.doc.title;
                if (s.activeSessionId === originSessionId) {
                  return {
                    focusTargetCardId: eff.focusTargetId || s.focusTargetCardId,
                    notebooks: s.notebooks.map((n) =>
                      n.id === s.doc.id ? { ...n, title: updatedTitle } : n,
                    ),
                    doc: syncWorkingStageIntoSession(
                      {
                        ...s.doc,
                        title: updatedTitle,
                        revision: eff.document.revision,
                        cards: incomingCards,
                        edges: eff.document.edges,
                        mindmap: eff.document.mindmap,
                        slideDeck: eff.document.slideDeck,
                        examPaper: eff.document.examPaper ?? s.doc.examPaper,
                        flashcardDeck: eff.document.flashcardDeck ?? s.doc.flashcardDeck,
                        steps: eff.document.steps,
                        branches: eff.document.branches,
                        pinTags: eff.document.pinTags ?? s.doc.pinTags,
                        inkStrokes: eff.document.inkStrokes ?? s.doc.inkStrokes ?? [],
                        topics: eff.document.topics ?? s.doc.topics,
                        focusLessons: eff.document.focusLessons ?? s.doc.focusLessons,
                        schedules: eff.document.schedules ?? s.doc.schedules,
                      },
                      originSessionId,
                    ),
                  };
                }
                // User navigated to Hub or another session in the same notebook:
                // persist the stage snapshot directly inside originSessionId without clobbering current view!
                return {
                  notebooks: s.notebooks.map((n) =>
                    n.id === s.doc.id ? { ...n, title: updatedTitle } : n,
                  ),
                  doc: {
                    ...s.doc,
                    title: updatedTitle,
                    revision: eff.document.revision,
                    topics: eff.document.topics ?? s.doc.topics,
                    focusLessons: eff.document.focusLessons ?? s.doc.focusLessons,
                    schedules: eff.document.schedules ?? s.doc.schedules,
                    sessions: (s.doc.sessions ?? []).map((sess) =>
                      sess.id === originSessionId
                        ? {
                            ...sess,
                            updatedAt: new Date().toISOString(),
                            stageData: {
                              cards: incomingCards,
                              edges: eff.document.edges,
                              mindmap: eff.document.mindmap,
                              slideDeck: eff.document.slideDeck,
                              examPaper: eff.document.examPaper ?? sess.stageData?.examPaper ?? null,
                              flashcardDeck:
                                eff.document.flashcardDeck ?? sess.stageData?.flashcardDeck ?? null,
                              steps: eff.document.steps,
                              branches: eff.document.branches,
                              pinTags: eff.document.pinTags ?? sess.stageData?.pinTags ?? [],
                              inkStrokes:
                                eff.document.inkStrokes ?? sess.stageData?.inkStrokes ?? [],
                            },
                          }
                        : sess,
                    ),
                  },
                };
              });
            } else if (eff.kind === 'point-and-say') {
              set((s) => {
                // Compare ONLY against narrations from THIS turn (never stale Step N-1 bubble!)
                const nextBubble = pickStableNarration(
                  s.focusBubbleByTurn[turnKey] ?? null,
                  eff.bubble,
                  null,
                );
                return {
                  focusBubbleByTurn: { ...s.focusBubbleByTurn, [turnKey]: nextBubble },
                  ...(isViewingOrigin(s)
                    ? {
                        isThinking: false,
                        focusTargetCardId: eff.targetCardId ?? s.focusTargetCardId,
                        focusPose: eff.pose,
                        focusBubble: nextBubble,
                      }
                    : {}),
                };
              });
            } else if (eff.kind === 'focus-camera') {
              set((s) =>
                isViewingOrigin(s) ? { focusTargetCardId: eff.targetCardId } : {},
              );
            } else if (eff.kind === 'step-committed') {
              if (isViewingOrigin(get())) {
                const sess = (get().doc.sessions ?? []).find((s) => s.id === originSessionId);
                if (!sess || sess.activeStage === 'none') {
                  const mode = get().config.teachingMode;
                  const inferred: StageKind =
                    mode === 'mindmap-step'
                      ? 'mindmap'
                      : mode === 'slide-step'
                        ? 'slide'
                        : mode === 'exam-mode'
                          ? 'exam'
                          : mode === 'flashcard-mode'
                            ? 'flashcard'
                            : 'canvas';
                  get().launchStageForSession(inferred);
                }
              }
              const isFinal = Boolean(eff.snapshot.isFinal);
              const nextSuggestions = eff.snapshot.nextSuggestions ?? [];
              set((s) => {
                if (s.doc.id !== originNotebookId) return {};
                const viewing = isViewingOrigin(s);
                const stableBubble = pickStableNarration(
                  s.focusBubbleByTurn[turnKey] ?? null,
                  eff.snapshot.focus.bubble,
                  eff.snapshot.summary,
                );
                const patched = patchOriginMessages(s, (msgs) =>
                  msgs.map((it) => {
                    if (it.id !== assistantId) return it;
                    return {
                      ...it,
                      text:
                        !it.text.trim() && stableBubble
                          ? stableBubble
                          : it.text,
                      ...(isFinal ? { isLessonCompleted: true, nextSuggestions } : {}),
                    };
                  }),
                );
                if (viewing) {
                  return {
                    ...patched,
                    focusBubbleByTurn: { ...s.focusBubbleByTurn, [turnKey]: stableBubble },
                    isThinking: false,
                    stepMode: true,
                    activeStepIndex: eff.snapshot.stepIndex,
                    focusTargetCardId: eff.snapshot.focus.targetCardId ?? s.focusTargetCardId,
                    focusPose: isFinal ? 'celebrating' : eff.snapshot.focus.pose,
                    focusBubble: stableBubble,
                    prefetchReady: isFinal ? false : s.prefetchReady,
                    lessonCompleted: isFinal,
                    lessonNextSuggestions: nextSuggestions,
                    doc: syncWorkingStageIntoSession(
                      {
                        ...patched.doc,
                        steps: [
                          ...patched.doc.steps.filter((x) => x.stepIndex !== eff.snapshot.stepIndex),
                          eff.snapshot,
                        ],
                      },
                      originSessionId,
                    ),
                  };
                }
                return {
                  ...patched,
                  doc: {
                    ...patched.doc,
                    sessions: (patched.doc.sessions ?? []).map((sess) => {
                      if (sess.id !== originSessionId || !sess.stageData) return sess;
                      return {
                        ...sess,
                        stageData: {
                          ...sess.stageData,
                          steps: [
                            ...sess.stageData.steps.filter(
                              (x) => x.stepIndex !== eff.snapshot.stepIndex,
                            ),
                            eff.snapshot,
                          ],
                        },
                      };
                    }),
                  },
                };
              });
              if (isFinal) {
                get().showToast('本节讲解已完成 ✓');
              }
            } else if (eff.kind === 'open-stage') {
              if (isViewingOrigin(get())) {
                get().launchStageForSession(eff.stage, eff.reason);
              } else if (get().doc.id === originNotebookId && originSessionId) {
                set((s) => ({
                  doc: {
                    ...s.doc,
                    sessions: (s.doc.sessions ?? []).map((sess) =>
                      sess.id === originSessionId
                        ? { ...sess, activeStage: eff.stage }
                        : sess,
                    ),
                  },
                }));
              }
              set((s) =>
                patchOriginMessages(s, (msgs) =>
                  msgs.map((it) =>
                    it.id === assistantId ? { ...it, launchedStage: eff.stage } : it,
                  ),
                ),
              );
            } else if (eff.kind === 'handover-control') {
              set((s) =>
                isViewingOrigin(s)
                  ? {
                      isThinking: false,
                      focusTargetCardId: eff.targetCardId ?? s.focusTargetCardId,
                      focusPose: 'handover',
                      focusBubble: eff.prompt,
                      handoverActive: true,
                      handoverTitle: eff.title ?? null,
                      handoverQuestions: eff.questions ?? [],
                      socraticModalOpen: true,
                    }
                  : {},
              );
            }
            break;
          }
          case 'swarm-update':
            set((s) => (isViewingOrigin(s) ? { activeSwarm: ev.update } : {}));
            break;
          case 'telemetry':
            set({ telemetry: ev.stats });
            break;
          case 'prefetch-status':
            set((s) => (isViewingOrigin(s) ? { prefetchReady: ev.ready } : {}));
            break;
          case 'compacted':
            get().showToast(`已自动压缩上下文（收拢 ${ev.report.shadowedMessages} 条历史）`);
            break;
          case 'command-approval-required':
            set((s) =>
              isViewingOrigin(s)
                ? { pendingApproval: ev.request, isThinking: false, focusPose: 'caution' }
                : {},
            );
            break;
          case 'ask-user-required':
            set((s) =>
              isViewingOrigin(s)
                ? {
                    pendingQuestion: ev.request,
                    socraticModalOpen: shouldUseSocraticModal(ev.request, s.config.teachingMode),
                    isThinking: false,
                    focusPose: 'curious',
                    focusTargetCardId: ev.request.targetCardId ?? s.focusTargetCardId,
                  }
                : {},
            );
            break;
          case 'visual-inspect-required': {
            void fulfillVisualInspectRequest(ev.request)
              .then((result) => api.resolveVisualInspect(ev.request.requestId, result))
              .catch((e) =>
                api.resolveVisualInspect(ev.request.requestId, {
                  mediaType: 'image/png',
                  imageBase64: '',
                  diagnostics: `渲染失败：${String(e)}`,
                }),
              );
            break;
          }
          case 'turn-finished': {
            finalizeThinkingIfNeeded();
            const wasViewing = isViewingOrigin(get());
            const completed = Boolean(ev.lessonCompleted) || (wasViewing && get().lessonCompleted);
            set((s) => {
              const viewing = isViewingOrigin(s);
              const originSess = (s.doc.sessions ?? []).find((x) => x.id === originSessionId);
              const asstText = (
                originSess?.messages.find((m) => m.id === assistantId)?.text ??
                s.chatItems.find((m) => m.id === assistantId)?.text ??
                ''
              ).trim();
              const syncedBubble =
                asstText && (s.stepMode || (originSess && originSess.activeStage !== 'none'))
                  ? pickStableNarration(s.focusBubbleByTurn[turnKey] ?? null, asstText, null)
                  : s.focusBubbleByTurn[turnKey] ?? null;

              const patched = completed
                ? patchOriginMessages(s, (msgs) =>
                    msgs.map((it) =>
                      it.id === assistantId && !it.isLessonCompleted
                        ? { ...it, isLessonCompleted: true, nextSuggestions: s.lessonNextSuggestions }
                        : it,
                    ),
                  )
                : { chatItems: s.chatItems, doc: s.doc };
              return {
                ...patched,
                ...clearTurnFlags(s),
                ...(syncedBubble
                  ? { focusBubbleByTurn: { ...s.focusBubbleByTurn, [turnKey]: syncedBubble } }
                  : {}),
                ...(viewing
                  ? {
                      isRunning: false,
                      isThinking: false,
                      streamingAssistantId: null,
                      pendingApproval: null,
                      pendingQuestion: null,
                      handoverActive: Boolean(ev.handover) || s.handoverActive,
                      ...(Boolean(ev.handover) || s.handoverActive
                        ? {}
                        : {
                            handoverTitle: null,
                            handoverQuestions: [],
                            socraticModalOpen: false,
                          }),
                      lessonCompleted: completed,
                      ...(syncedBubble ? { focusBubble: syncedBubble } : {}),
                      ...(completed ? { focusPose: 'celebrating' as const } : {}),
                    }
                  : {}),
              };
            });
            if (!wasViewing) {
              get().showToast(`后台会话「${originSessionTitle}」已完成 ✓`);
            }
            if (originSessionId && get().doc.id === originNotebookId) {
              void api.saveDocument(get().doc);
              // Auto-activate System Concierge whenever a teaching session finishes a lesson!
              if (completed) {
                const sess = (get().doc.sessions ?? []).find((s) => s.id === originSessionId);
                const sessSteps = sess?.stageData?.steps ?? get().doc.steps;
                const lastSummary =
                  sessSteps[sessSteps.length - 1]?.summary ??
                  get().focusBubble?.slice(0, 80) ??
                  '已完成本节讲解';
                void get().triggerSystemConciergeSync(
                  `学习会话「${sess?.title ?? '专题讲解'}」（舞台：${sess?.activeStage ?? 'canvas'}）刚刚完成了本节全部讲解！收束摘要：${lastSummary}。请更新首页进度模块掌握状态与推荐课程。`,
                );
              }
            }
            break;
          }
          case 'error': {
            finalizeThinkingIfNeeded();
            if (isAbortErrorMessage(ev.message)) {
              set((s) => ({
                ...clearTurnFlags(s),
                ...(isViewingOrigin(s)
                  ? { isRunning: false, isThinking: false, streamingAssistantId: null }
                  : {}),
              }));
              break;
            }
            set((s) => {
              const patched = patchOriginMessages(s, (msgs) =>
                msgs.map((it) =>
                  it.id === assistantId
                    ? { ...it, text: `⚠️ ${ev.message}` }
                    : it,
                ),
              );
              return {
                ...patched,
                ...clearTurnFlags(s),
                ...(isViewingOrigin(s)
                  ? {
                      isRunning: false,
                      isThinking: false,
                      streamingAssistantId: null,
                      focusPose: 'caution' as const,
                      focusBubble: ev.message,
                    }
                  : {}),
              };
            });
            get().showToast(ev.message);
            break;
          }
        }
        },
        {
          notebookId: originNotebookId,
          sessionId: originSessionId,
          assistantMsgId: assistantId,
          images: allImages.length > 0 ? allImages : null,
        },
      );
    } catch (err) {
      finalizeThinkingIfNeeded();
      const msg = String(err);
      if (isAbortErrorMessage(msg)) {
        set((s) => ({
          ...clearTurnFlags(s),
          ...(isViewingOrigin(s)
            ? { isRunning: false, isThinking: false, streamingAssistantId: null }
            : {}),
        }));
        return;
      }
      set((s) => ({
        ...clearTurnFlags(s),
        ...(isViewingOrigin(s)
          ? {
              isRunning: false,
              isThinking: false,
              streamingAssistantId: null,
              focusPose: 'caution' as const,
              focusBubble: msg,
            }
          : {}),
      }));
      get().showToast(msg);
    }
  },

  stopGeneration: async (explicitTurnKey) => {
    const state = get();
    const targetKey =
      explicitTurnKey ??
      (state.viewMode === 'session' && state.activeSessionId
        ? sessionTurnKey(state.doc.id, state.activeSessionId)
        : state.viewMode === 'hub'
          ? conciergeTurnKey(state.doc.id, state.doc.activeConciergeSessionId)
          : null);
    await api.cancelAgentTurn(targetKey);
    set((s) => {
      const nextRunning = { ...s.runningTurns };
      const nextThinking = { ...s.thinkingTurns };
      const nextStreaming = { ...s.streamingMsgByTurn };
      if (targetKey) {
        delete nextRunning[targetKey];
        delete nextThinking[targetKey];
        delete nextStreaming[targetKey];
      } else {
        for (const k of Object.keys(nextRunning)) delete nextRunning[k];
        for (const k of Object.keys(nextThinking)) delete nextThinking[k];
        for (const k of Object.keys(nextStreaming)) delete nextStreaming[k];
      }
      const isStoppingSession = !targetKey || targetKey.startsWith('session:');
      const isStoppingConcierge = !targetKey || targetKey.startsWith('concierge:');
      return {
        runningTurns: nextRunning,
        thinkingTurns: nextThinking,
        streamingMsgByTurn: nextStreaming,
        ...(isStoppingSession
          ? {
              isRunning: false,
              runningSessionId: null,
              isThinking: false,
              streamingAssistantId: null,
              focusPose: 'idle' as const,
            }
          : {}),
        ...(isStoppingConcierge ? { conciergeRunning: false } : {}),
      };
    });
  },

  dismissSwarm: () => set({ activeSwarm: null }),

  startNewConciergeSession: () => {
    // Folds current active concierge thread into the concierge sessions list & prepares a fresh one
    set((s) => ({
      conciergeRunning: false,
      doc: {
        ...s.doc,
        activeConciergeSessionId: null,
      },
    }));
  },

  openConciergeSession: (id) => {
    set((s) => {
      const ck = conciergeTurnKey(s.doc.id, id);
      return {
        conciergeRunning: Boolean(s.runningTurns[ck]),
        doc: {
          ...s.doc,
          activeConciergeSessionId: id,
        },
      };
    });
  },

  deleteConciergeSession: (id) => {
    // Only two fixed Study Concierges exist (`concierge-system` & `concierge-academic`); never delete them!
    if (id === 'concierge-system' || id === 'concierge-academic') return;
    get().mutateDocument((d) => ({
      ...d,
      conciergeSessions: (d.conciergeSessions ?? []).filter((c) => c.id !== id),
      activeConciergeSessionId:
        d.activeConciergeSessionId === id ? null : d.activeConciergeSessionId,
    }));
  },

  sendConciergePrompt: async (prompt, attachments) => {
    const resolved = buildTurnPayloadFromAttachments(prompt, attachments ?? []);
    let trimmed = resolved.modelPrompt.trim();
    if ((!trimmed && resolved.images.length === 0) || get().conciergeRunning) return;
    const nowIso = new Date().toISOString();

    const originNotebookId = get().doc.id;
    // Persist newly uploaded attachments into Vault & `doc.sources`;
    // reuse existing `doc.sources` directly without duplicating!
    const savedSourceRefs: string[] = [];
    if ((attachments ?? []).length > 0) {
      const newlySaved: NotebookSource[] = [];
      const reusedSources: NotebookSource[] = [];
      for (const att of attachments ?? []) {
        if (att.existingSourceId) {
          const existing = (get().doc.sources ?? []).find((s) => s.id === att.existingSourceId);
          if (existing) reusedSources.push(existing);
          continue;
        }
        if (!att.base64Data) continue;
        try {
          const saved = await api.saveUploadedStudyMaterial(
            originNotebookId,
            att.name,
            att.mediaType || null,
            att.base64Data,
          );
          newlySaved.push(saved);
        } catch (e) {
          console.warn('Save concierge attachment to sources failed:', e);
        }
      }
      if (newlySaved.length > 0) {
        set((s) => {
          if (s.doc.id !== originNotebookId) return {};
          return {
            doc: {
              ...s.doc,
              revision: s.doc.revision + 1,
              sources: [...newlySaved, ...(s.doc.sources ?? [])],
            },
          };
        });
      }
      const allAttachedSources = [...newlySaved, ...reusedSources];
      if (allAttachedSources.length > 0) {
        for (const src of allAttachedSources) {
          savedSourceRefs.push(
            src.kind === 'pdf'
              ? `- 《${src.title}》（sourceId: \`${src.id}\`, PDF，可用 \`read_pdf_pages\` 截图视觉阅读）`
              : `- 《${src.title}》（sourceId: \`${src.id}\`, ${src.kind}）`,
          );
        }
        trimmed = `${trimmed}\n\n[用户本次附带的学习资料库文件：\n${savedSourceRefs.join('\n')}\n注意：如果你需要把讲解或转笔记任务派发给新会话，请在 notebook_create_session 的 initialPrompt 中带上这些 sourceId，系统也会自动把附带的图片一并转发给新会话！]`;
      }
    }

    // ALL Hub conversations strictly go to the fixed 「教务处」 Study Concierge (`concierge-academic`)!
    const targetCid = 'concierge-academic';
    set((s) => {
      if (s.doc.id !== originNotebookId) return {};
      const exists = (s.doc.conciergeSessions ?? []).some((c) => c.id === targetCid);
      const nextList: ConciergeSession[] = exists
        ? s.doc.conciergeSessions ?? []
        : [
            ...(s.doc.conciergeSessions ?? []),
            {
              id: targetCid,
              title: '教务处',
              isSystem: false,
              messages: [],
              updatedAt: nowIso,
            },
          ];
      return {
        doc: {
          ...s.doc,
          activeConciergeSessionId: targetCid,
          conciergeSessions: nextList,
        },
      };
    });

    const userMsg: SessionMessage = {
      id: `cm-u-${Date.now()}`,
      role: 'user',
      text: resolved.displayText,
      attachments: resolved.previews.length > 0 ? resolved.previews : undefined,
      createdAt: nowIso,
    };
    const assistantId = `cm-a-${Date.now() + 1}`;
    const assistantMsg: SessionMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
      createdAt: nowIso,
    };

    const appendToTarget = (fn: (msgs: SessionMessage[]) => SessionMessage[]) => {
      set((s) => {
        if (s.doc.id !== originNotebookId) return {};
        return {
          doc: {
            ...s.doc,
            activeConciergeSessionId: s.doc.activeConciergeSessionId ?? targetCid,
            conciergeSessions: (s.doc.conciergeSessions ?? []).map((c) =>
              c.id === targetCid
                ? { ...c, messages: fn(c.messages), updatedAt: new Date().toISOString() }
                : c,
            ),
          },
        };
      });
    };

    appendToTarget((msgs) => [...msgs, userMsg, assistantMsg]);
    const cTurnKey = conciergeTurnKey(originNotebookId, targetCid);
    set((s) => ({
      conciergeRunning: true,
      runningTurns: { ...s.runningTurns, [cTurnKey]: true },
    }));
    void api.saveDocument(get().doc);

    let pendingCreate: {
      title: string;
      initialPrompt?: string | null;
      targetStage?: StageKind;
      teachingMode?: TeachingMode;
      skills?: string[];
    } | null = null;
    let pendingResume: {
      sessionId: string;
      followUpPrompt?: string | null;
      targetStage?: StageKind | null;
      skills?: string[];
    } | null = null;

    if (!api.isTauriRuntime()) {
      await new Promise((r) => setTimeout(r, 450));
      appendToTarget((msgs) =>
        msgs.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                text: '（预览模式）学习管家已收到！在桌面端连接模型后，我可以直接为你更新课程规划、安排学习任务、调取已有会话或新建定向讲解会话。',
              }
            : m,
        ),
      );
      set({ conciergeRunning: false });
      return;
    }

    try {
      await api.runConciergeTurn(
        trimmed,
        (ev: RuntimeEvent) => {
          if (ev.type === 'text-delta') {
            appendToTarget((msgs) =>
              msgs.map((m) => (m.id === assistantId ? { ...m, text: m.text + ev.delta } : m)),
            );
          } else if (ev.type === 'tool-finished') {
            appendToTarget((msgs) => [
              ...msgs,
              {
                id: `cm-t-${ev.outcome.toolCallId}`,
                role: 'tool',
                toolName: ev.outcome.toolName,
                text: ev.outcome.content,
                isError: ev.outcome.isError,
                createdAt: new Date().toISOString(),
              },
            ]);
          } else if (ev.type === 'ui-effect') {
            if (ev.effect.kind === 'canvas-mutated') {
              const incoming = ev.effect.document;
              set((s) => {
                if (s.doc.id !== originNotebookId) return {};
                return {
                  doc: {
                    ...s.doc,
                    title: incoming.title || s.doc.title,
                    topics: incoming.topics ?? s.doc.topics,
                    focusLessons: incoming.focusLessons ?? s.doc.focusLessons,
                    schedules: incoming.schedules ?? s.doc.schedules,
                    revision: incoming.revision,
                  },
                };
              });
            } else if (ev.effect.kind === 'session-created') {
              if (ev.effect.autoOpen) {
                pendingCreate = {
                  title: ev.effect.title,
                  initialPrompt: ev.effect.initialPrompt,
                  targetStage: ev.effect.targetStage,
                  teachingMode: ev.effect.teachingMode,
                  skills: ev.effect.skills,
                };
              }
            } else if (ev.effect.kind === 'session-resumed') {
              if (ev.effect.autoOpen) {
                pendingResume = {
                  sessionId: ev.effect.sessionId,
                  followUpPrompt: ev.effect.followUpPrompt,
                  targetStage: ev.effect.targetStage,
                  skills: ev.effect.skills,
                };
              }
            }
          } else if (ev.type === 'swarm-update') {
            set({ activeSwarm: ev.update });
          } else if (ev.type === 'command-approval-required') {
            set((s) =>
              s.doc.id === originNotebookId
                ? { pendingApproval: ev.request, isThinking: false, focusPose: 'caution' as const }
                : {},
            );
          } else if (ev.type === 'ask-user-required') {
            set((s) => ({
              pendingQuestion: ev.request,
              socraticModalOpen: shouldUseSocraticModal(ev.request, s.config.teachingMode),
            }));
          } else if (ev.type === 'visual-inspect-required') {
            void fulfillVisualInspectRequest(ev.request)
              .then((result) => api.resolveVisualInspect(ev.request.requestId, result))
              .catch((e) =>
                api.resolveVisualInspect(ev.request.requestId, {
                  mediaType: 'image/png',
                  imageBase64: '',
                  diagnostics: `渲染失败：${String(e)}`,
                }),
              );
          } else if (ev.type === 'error') {
            if (!isAbortErrorMessage(ev.message)) {
              appendToTarget((msgs) =>
                msgs.map((m) => (m.id === assistantId ? { ...m, text: `⚠️ ${ev.message}` } : m)),
              );
            }
          } else if (ev.type === 'turn-finished') {
            // Approval/ask cards belong to this concierge turn; clear any request
            // that timed out or was superseded when the turn ends.
            set({ pendingApproval: null, pendingQuestion: null, socraticModalOpen: false });
          }
        },
        {
          notebookId: originNotebookId,
          conciergeSessionId: targetCid,
          isSystem: false,
          assistantMsgId: assistantId,
          images: resolved.images.length > 0 ? resolved.images : null,
        },
      );
    } finally {
      set((s) => {
        const nextRunning = { ...s.runningTurns };
        delete nextRunning[cTurnKey];
        const viewingSame =
          s.doc.id === originNotebookId && s.doc.activeConciergeSessionId === targetCid;
        return {
          runningTurns: nextRunning,
          ...(viewingSame ? { conciergeRunning: false } : {}),
        };
      });
      if (get().doc.id === originNotebookId) {
        await api.saveDocument(get().doc);
        if (pendingCreate) {
          const target = pendingCreate as {
            title: string;
            initialPrompt?: string | null;
            targetStage?: StageKind;
            teachingMode?: TeachingMode;
            skills?: string[];
          };
          // Fold back to Hub cleanly & jump into the newly dispatched study session (forwarding attached images!)
          set((s) => ({ doc: { ...s.doc, activeConciergeSessionId: null } }));
          const dispatchedPrompt =
            savedSourceRefs.length > 0 && target.initialPrompt
              ? `${target.initialPrompt}\n\n[关联学习资料：\n${savedSourceRefs.join('\n')}]`
              : target.initialPrompt ?? undefined;
          await get().startNewSession(dispatchedPrompt, target.title, {
            targetStage: target.targetStage,
            teachingMode: target.teachingMode,
            skills: target.skills,
            images: resolved.images.length > 0 ? resolved.images : undefined,
          });
        } else if (pendingResume) {
          const target = pendingResume as {
            sessionId: string;
            followUpPrompt?: string | null;
            targetStage?: StageKind | null;
            skills?: string[];
          };
          set((s) => ({ doc: { ...s.doc, activeConciergeSessionId: null } }));
          await get().openSession(target.sessionId);
          if (target.targetStage && target.targetStage !== 'none') {
            get().launchStageForSession(target.targetStage, '教务处学习管家已调取并定位讲解舞台');
          }
          if (target.skills && target.skills.length > 0) {
            await get().updateConfigPartial({ selectiveSkills: target.skills });
          }
          if (target.followUpPrompt || resolved.images.length > 0) {
            await get().sendPrompt(
              target.followUpPrompt ?? '请结合我新上传的资料继续讲解。',
              false,
              null,
              resolved.images.length > 0 ? resolved.images : undefined,
            );
          }
        }
      }
    }
  },

  triggerSystemConciergeSync: async (summary, opts) => {
    const originNotebookId = get().doc.id;
    const sysId = 'concierge-system';
    const nowIso = new Date().toISOString();
    const openInHub = Boolean(opts?.openInHub);

    const sysTurnKey = conciergeTurnKey(originNotebookId, sysId);

    // Ensure pinned System Concierge session exists inside `conciergeSessions` (never in left Sidebar!)
    set((s) => {
      if (s.doc.id !== originNotebookId) return {};
      const exists = (s.doc.conciergeSessions ?? []).some((c) => c.id === sysId);
      const nextList: ConciergeSession[] = exists
        ? s.doc.conciergeSessions ?? []
        : [
            {
              id: sysId,
              title: '系统',
              isSystem: true,
              messages: [],
              updatedAt: nowIso,
            },
            ...(s.doc.conciergeSessions ?? []),
          ];
      return {
        runningTurns: { ...s.runningTurns, [sysTurnKey]: true },
        doc: {
          ...s.doc,
          conciergeSessions: nextList,
          ...(openInHub ? { activeConciergeSessionId: sysId } : {}),
        },
        ...(openInHub ? { conciergeRunning: true } : {}),
      };
    });

    const userMsg: SessionMessage = {
      id: `sys-u-${Date.now()}`,
      role: 'user',
      text: opts?.userDisplayText ?? `【系统事件】${summary}`,
      createdAt: nowIso,
    };
    const assistantId = `sys-a-${Date.now() + 1}`;
    const assistantMsg: SessionMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
      createdAt: nowIso,
    };

    const appendSys = (fn: (msgs: SessionMessage[]) => SessionMessage[]) => {
      set((s) => {
        if (s.doc.id !== originNotebookId) return {};
        return {
          doc: {
            ...s.doc,
            conciergeSessions: (s.doc.conciergeSessions ?? []).map((c) =>
              c.id === sysId
                ? { ...c, messages: fn(c.messages), updatedAt: new Date().toISOString() }
                : c,
            ),
          },
        };
      });
    };
    appendSys((msgs) => [...msgs, userMsg, assistantMsg]);

    if (!api.isTauriRuntime()) {
      await new Promise((r) => setTimeout(r, 400));
      appendSys((msgs) =>
        msgs.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                text: '（预览模式）系统学习管家已记录初始化目标。连接桌面端模型后，将自动调用 `notebook_update_overview` 写入本笔记本的进度模块与重点课程。',
              }
            : m,
        ),
      );
      if (openInHub) set({ conciergeRunning: false });
      return;
    }

    try {
      await api.runConciergeTurn(
        summary,
        (ev: RuntimeEvent) => {
          if (ev.type === 'text-delta') {
            appendSys((msgs) =>
              msgs.map((m) => (m.id === assistantId ? { ...m, text: m.text + ev.delta } : m)),
            );
          } else if (ev.type === 'tool-finished') {
            appendSys((msgs) => [
              ...msgs,
              {
                id: `sys-t-${ev.outcome.toolCallId}`,
                role: 'tool',
                toolName: ev.outcome.toolName,
                text: ev.outcome.content,
                isError: ev.outcome.isError,
                createdAt: new Date().toISOString(),
              },
            ]);
          } else if (ev.type === 'ui-effect' && ev.effect.kind === 'canvas-mutated') {
            const incoming = ev.effect.document;
            set((s) => {
              if (s.doc.id !== originNotebookId) return {};
              return {
                doc: {
                  ...s.doc,
                  title: incoming.title || s.doc.title,
                  topics: incoming.topics ?? s.doc.topics,
                  focusLessons: incoming.focusLessons ?? s.doc.focusLessons,
                  schedules: incoming.schedules ?? s.doc.schedules,
                  revision: incoming.revision,
                },
              };
            });
          } else if (ev.type === 'visual-inspect-required') {
            void fulfillVisualInspectRequest(ev.request)
              .then((result) => api.resolveVisualInspect(ev.request.requestId, result))
              .catch((e) =>
                api.resolveVisualInspect(ev.request.requestId, {
                  mediaType: 'image/png',
                  imageBase64: '',
                  diagnostics: `渲染失败：${String(e)}`,
                }),
              );
          } else if (ev.type === 'error') {
            if (!isAbortErrorMessage(ev.message)) {
              appendSys((msgs) =>
                msgs.map((m) => (m.id === assistantId ? { ...m, text: `⚠️ ${ev.message}` } : m)),
              );
            }
          }
        },
        {
          notebookId: originNotebookId,
          conciergeSessionId: sysId,
          isSystem: true,
          assistantMsgId: assistantId,
          images: opts?.images && opts.images.length > 0 ? opts.images : null,
        },
      );
      if (get().doc.id === originNotebookId) {
        await api.saveDocument(get().doc);
        get().showToast(opts?.toastOnDone ?? '系统管家已自动同步更新首页进度 ✓');
      }
    } catch {
      // Non-blocking background sync
    } finally {
      set((s) => {
        const nextRunning = { ...s.runningTurns };
        delete nextRunning[sysTurnKey];
        const viewingSys =
          s.doc.id === originNotebookId && s.doc.activeConciergeSessionId === sysId;
        return {
          runningTurns: nextRunning,
          ...(openInHub || viewingSys ? { conciergeRunning: false } : {}),
        };
      });
    }
  },

  addStudySchedule: (sched) => {
    const item: StudySchedule = {
      ...sched,
      id: `sched-${Date.now().toString(36)}`,
      lastRunAt: null,
      createdAt: new Date().toISOString(),
    };
    get().mutateDocument((d) => ({
      ...d,
      schedules: [item, ...(d.schedules ?? [])],
    }));
    get().showToast(`已添加定时抽查「${item.title}」`);
  },

  toggleStudySchedule: (id) => {
    get().mutateDocument((d) => ({
      ...d,
      schedules: (d.schedules ?? []).map((s) =>
        s.id === id ? { ...s, enabled: !s.enabled } : s,
      ),
    }));
  },

  deleteStudySchedule: (id) => {
    get().mutateDocument((d) => ({
      ...d,
      schedules: (d.schedules ?? []).filter((s) => s.id !== id),
    }));
    if (get().dueSchedule?.id === id) {
      set({ dueSchedule: null });
    }
  },

  triggerStudyScheduleNow: async (id) => {
    const sched = (get().doc.schedules ?? []).find((s) => s.id === id);
    if (!sched) return;
    const now = new Date();
    const nextRun = sched.intervalMinutes
      ? new Date(now.getTime() + sched.intervalMinutes * 60_000).toISOString()
      : new Date(now.getTime() + 24 * 60 * 60_000).toISOString();
    get().mutateDocument((d) => ({
      ...d,
      schedules: (d.schedules ?? []).map((s) =>
        s.id === id
          ? {
              ...s,
              lastRunAt: now.toISOString(),
              nextRunAt: nextRun,
              enabled: Boolean(s.intervalMinutes),
            }
          : s,
      ),
    }));
    set({ dueSchedule: null });
    await get().startNewSession(sched.prompt, `抽查 · ${sched.title}`);
  },

  checkDueSchedules: () => {
    if (get().dueSchedule) return;
    const nowMs = Date.now();
    const due = (get().doc.schedules ?? []).find(
      (s) => s.enabled && new Date(s.nextRunAt).getTime() <= nowMs,
    );
    if (due) {
      set({ dueSchedule: due });
    }
  },

  dismissDueSchedule: () => {
    const due = get().dueSchedule;
    set({ dueSchedule: null });
    if (due) {
      // Snooze 15 minutes
      const snooze = new Date(Date.now() + 15 * 60_000).toISOString();
      get().mutateDocument((d) => ({
        ...d,
        schedules: (d.schedules ?? []).map((s) =>
          s.id === due.id ? { ...s, nextRunAt: snooze } : s,
        ),
      }));
    }
  },
}));
