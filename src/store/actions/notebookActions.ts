/** 笔记本与资料动作：Hub、创建向导、资料导入/删除、笔记本切换。（自 useAcademyStore.ts 原样拆分，动作体保持原逻辑） */
import type { CanvasDocument, NotebookSource } from '@/types/models';
import { buildTurnPayloadFromAttachments, readFileAsBase64 } from '@/utils/attachments';
import * as api from '@/api/kernel';
import {
  buildFallbackSampleDoc,
  normalizeDoc,
  syncWorkingStageIntoSession,
} from '../documentHelpers';
import { forgetLastNotebookId, rememberLastNotebookId } from '../storeSettings';
import { captureSessionViewState, withSessionViewState } from '../sessionViewState';
import { hasEarlyFinalTeachingBranchSteps } from '@/utils/teachingBranchSteps';
import type { AcademyStore } from '../types';
import type { AcademyStoreState, StoreActionContext } from '../actionContext';

/** Clear every piece of notebook-bound ephemeral UI before replacing `doc`. */
export function resetTransientNotebookState(
  viewMode: AcademyStoreState['viewMode'] = 'hub',
): Partial<AcademyStoreState> {
  return {
    viewMode,
    activeSessionId: null,
    selectedExamPaperId: null,
    stepMode: false,
    marqueeMode: false,
    chatDrawerOpen: false,
    mainlineHallOpen: false,
    activeStepIndex: 0,
    activeBranchStep: null,
    selectedCardId: null,
    selectedMindmapNodeId: null,
    selectedSlideBlockId: null,
    editingCardId: null,
    viewingMaterialId: null,
    pendingTextAsk: null,
    dueSchedule: null,
    pendingApproval: null,
    pendingQuestion: null,
    socraticModalOpen: false,
    handoverActive: false,
    handoverTitle: null,
    handoverQuestions: [],
    activeSwarm: null,
    narrationRead: null,
    ttsPlayback: null,
    lessonNarrationPending: false,
    autoCompleteSteps: false,
    autoAdvanceStep: false,
    autoAdvanceCountdownSec: null,
    autoAdvanceNarrationPage: null,
    docUndoStack: [],
    docRedoStack: [],
    isRunning: false,
    isThinking: false,
    conciergeRunning: false,
    streamingAssistantId: null,
    focusPose: 'idle',
    focusBubble: null,
    focusBeats: [],
    focusTargetCardId: null,
    focusManualOffset: { dx: 0, dy: 0 },
    lessonCompleted: false,
    lessonNextSuggestions: [],
    retryPrompt: null,
    retryBusy: false,
    createModalOpen: false,
  };
}

export const createNotebookActions = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  | 'openNotebookHub'
  | 'openNewNotebookWizard'
  | 'createNotebookFromWizard'
  | 'addNotebookSource'
  | 'uploadStudyFiles'
  | 'importNativeStudyFiles'
  | 'deleteNotebookSource'
  | 'selectNotebook'
  | 'createNewNotebook'
  | 'deleteNotebook'
> => ({
  openNotebookHub: () => {
    get().stopSpeaking();
    const before = get();
    const prevSid = before.activeSessionId;
    if (prevSid) {
      const synced = withSessionViewState(
        syncWorkingStageIntoSession(before.doc, prevSid),
        prevSid,
        captureSessionViewState(before),
      );
      const flushed: CanvasDocument = {
        ...synced,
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
      // View-scoped mirrors must not stay stuck on the Hub when a background turn
      // later finishes (that handler only clears global flags while still viewing).
      isRunning: false,
      isThinking: false,
      runningSessionId: null,
      streamingAssistantId: null,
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
    rememberLastNotebookId(createdDoc.id);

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
        ? `${sourceBlock}【新建笔记本初始化】笔记本：《${clean}》\n用户目标与要求：${req}\n\n请立即调用 \`notebook_update_overview\` 初始化本笔记本首页的「学习进度模块」与「重点课程」，完成后简洁汇报初始化结果。除非用户明确要求，不要自动新增定时学习任务，优先复用/更新已有任务。`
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

  deleteNotebookSource: async (sourceId) => {
    const notebookId = get().doc.id;
    if (!(get().doc.sources ?? []).some((source) => source.id === sourceId)) return;
    try {
      // Remove the workspace file/annotations first; only drop the library entry
      // after persistence succeeded so a failed delete cannot orphan data.
      await api.deleteStudyMaterial(notebookId, sourceId);
    } catch (error) {
      get().showToast(`删除学习资料失败：${String(error)}`);
      return;
    }
    get().mutateDocument((d) => ({
      ...d,
      sources: (d.sources ?? []).filter((s) => s.id !== sourceId),
    }));
  },

  selectNotebook: async (id) => {
    try {
      get().stopSpeaking();
      await api.flushDocumentSaves();
      const prevSid = get().activeSessionId;
      if (prevSid) {
        const flushed = withSessionViewState(
          syncWorkingStageIntoSession(get().doc, prevSid),
          prevSid,
          captureSessionViewState(get()),
        );
        void api.saveDocument(flushed);
      }
      if (api.isTauriRuntime()) {
    const rawLoaded = await api.loadNotebook(id);
    const loaded = normalizeDoc(rawLoaded);
    // One-time migration for beta.10/11 branches that were marked complete on
    // their first Step: persist the reopened state so the real Next turn (and
    // the backend snapshot) sees the same continuing Step as the UI.
    if (hasEarlyFinalTeachingBranchSteps(rawLoaded)) void api.saveDocument(loaded);
        rememberLastNotebookId(loaded.id);
        set({
          ...resetTransientNotebookState('hub'),
          doc: { ...loaded, activeConciergeSessionId: null },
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
    get().stopSpeaking();
    await api.flushDocumentSaves();
    if (api.isTauriRuntime()) {
      const created = await api.createNotebook(clean);
      const list = await api.listNotebooks();
      rememberLastNotebookId(created.id);
      set({ ...resetTransientNotebookState('hub'), notebooks: list, doc: created, activeTab: 'canvas' });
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
      rememberLastNotebookId(id);
      set((s) => ({
        ...resetTransientNotebookState('hub'),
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
      if (isDeletingCurrent) {
        get().stopSpeaking();
        await api.flushDocumentSaves();
      }
      if (api.isTauriRuntime()) {
        const res = await api.deleteNotebook(notebookId);
        if (isDeletingCurrent) {
          if (res.nextDocument) {
            const loaded = normalizeDoc(res.nextDocument);
            rememberLastNotebookId(loaded.id);
            set({
              ...resetTransientNotebookState('hub'),
              notebooks: res.notebooks,
              doc: loaded,
            });
          } else {
            forgetLastNotebookId();
            set({
              ...resetTransientNotebookState('new-notebook'),
              notebooks: res.notebooks,
            });
          }
        } else {
          set({ notebooks: res.notebooks });
        }
      } else {
        const remaining = get().notebooks.filter((n) => n.id !== notebookId);
        if (isDeletingCurrent) {
          if (remaining.length > 0) rememberLastNotebookId(remaining[0].id);
          else forgetLastNotebookId();
        }
        set({
          ...(isDeletingCurrent
            ? resetTransientNotebookState(remaining.length === 0 ? 'new-notebook' : 'hub')
            : {}),
          notebooks: remaining,
        });
      }
      get().showToast(`已删除笔记本「${title}」`);
    } catch (e) {
      get().showToast(`删除笔记本失败：${String(e)}`);
    }
  },
});
