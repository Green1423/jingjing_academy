import { flushNoteDraft } from '@/utils/noteDraft';
/** 笔记本与资料动作：Hub、创建向导、资料导入/删除、笔记本切换。（自 useAcademyStore.ts 原样拆分，动作体保持原逻辑） */
import type { CanvasDocument, NotebookSource } from '@/types/models';
import { buildTurnPayloadFromAttachments, isLocalAttachment, readFileAsBase64, saveLocalAttachments } from '@/utils/attachments';
import { attachmentError, duplicateAttachmentNotice, isLikelyTextAttachment } from '@/utils/attachmentPolicy';
import * as api from '@/api/kernel';
import {
  buildFallbackSampleDoc,
  emptyNotebookDocument,
  normalizeDoc,
  syncWorkingStageIntoSession,
} from '../documentHelpers';
import { forgetLastNotebookId, rememberLastNotebookId } from '../storeSettings';
import { hasClassroomPrefill } from '../prefillChat';
import { captureSessionViewState, withSessionViewState } from '../sessionViewState';
import { hasEarlyFinalTeachingBranchSteps } from '@/utils/teachingBranchSteps';
import { syncNotebookTitleInList } from '@/utils/overviewMerge';
import type { AcademyStore } from '../types';
import type { AcademyStoreState, StoreActionContext } from '../actionContext';

/** Clear every piece of notebook-bound ephemeral UI before replacing `doc`. */
export function resetTransientNotebookState(
  viewMode: AcademyStoreState['viewMode'] = 'hub',
): Partial<AcademyStoreState> {
  return {
    ...resetTransientSessionState(),
    viewMode,
    selectedExamPaperId: null,
    viewingMaterialId: null,
    dueSchedule: null,
    autoAdvanceStep: false,
    conciergeRunning: false,
    createModalOpen: false,
  };
}

export function resetTransientSessionState(): Partial<AcademyStoreState> {
  return {
    activeSessionId: null,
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
    pendingTextAsk: null,
    pendingApproval: null,
    pendingQuestion: null,
    socraticModalOpen: false,
    handoverActive: false,
    handoverTitle: null,
    handoverQuestions: [],
    activeSwarm: null,
    narrationRead: null,
    narrationResumeAnchor: null,
    lastSpeechCompletion: null,
    stepCandidate: null,
    pendingStepPrefetch: null,
    prefillChat: null,
    prefetchHold: false,
    ttsPlayback: null,
    lessonNarrationPending: false,
    autoCompleteSteps: false,
    autoAdvanceCountdownSec: null,
    autoAdvanceNarrationPage: null,
    docUndoStack: [],
    docRedoStack: [],
    isRunning: false,
    isThinking: false,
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
  };
}

// load_notebook also changes the native runtime's active notebook. Serialize
// selections on both sides of IPC and coalesce superseded queued clicks.
function serializeSelection(select: (id: string) => Promise<void>) {
  let pending: string | undefined;
  let running: Promise<void> | undefined;
  let current: string | undefined;
  async function drain() {
    try {
      while (pending !== undefined) {
        current = pending;
        pending = undefined;
        await select(current);
      }
    } finally {
      current = undefined;
      running = undefined;
    }
  }
  return (id: string) => {
    pending = id === current ? undefined : id;
    return running ??= drain();
  };
}

function materialRemover({ set, get }: StoreActionContext) {
  const removing = new Set<string>();
  return async (sourceId: string) => {
    const { id: notebookId, sources } = get().doc;
    const matches = sources?.filter(item => item.id === sourceId) ?? [];
    const source = matches[0];
    const key = JSON.stringify([notebookId, sourceId]);
    if (!source || removing.has(key)) return;
    if (!sourceId?.trim() || matches.length !== 1) {
      get().showToast('资料标识无效或重复，未删除资料');
      return;
    }
    removing.add(key);
    try {
      await api.flushBeforeNotebookChange(get().doc);
      const start = get().doc;
      if (start.id !== notebookId || !start.sources?.some(item =>
        item.id === sourceId && item.filePath === source.filePath)) return;
      await api.deleteStudyMaterial(notebookId, sourceId);
      const state = get();
      if (state.doc.id !== notebookId || !state.doc.sources?.some(item => item.id === sourceId)) return;
      const withoutSource = (doc: CanvasDocument) => doc.id === notebookId && doc.sources?.some(item => item.id === sourceId)
        ? { ...doc, sources: doc.sources.filter(item => item.id !== sourceId) } : doc;
      if (!source.filePath) {
        // Pasted text has no backing file and can still be restored by undo.
        state.mutateDocument(withoutSource);
      } else {
        // Rust committed the source list and both files together. Keep unrelated
        // edits undoable without resurrecting a pointer to the deleted copy.
        const doc = { ...withoutSource(state.doc), revision: state.doc.revision + 1 };
        set({ doc, docUndoStack: state.docUndoStack.map(withoutSource), docRedoStack: state.docRedoStack.map(withoutSource) });
        if (state.doc !== start) void api.saveDocument(doc);
      }
      if (state.viewingMaterialId === sourceId) state.closeMaterialViewer();
      state.showToast(`已移除资料「${source.title}」`);
    } catch (error) {
      if (get().doc.id === notebookId) get().showToast(`删除学习资料失败：${String(error)}`);
    } finally {
      removing.delete(key);
    }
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
  | 'renameNotebook'
  | 'deleteNotebook'
> => ({
  openNotebookHub: () => {
    flushNoteDraft();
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
      // Preserve the departure even if the next click immediately reopens
      // this classroom and would coalesce both views into the same save.
      if (hasClassroomPrefill(before)) void api.flushDocumentSaves();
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
    flushNoteDraft();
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
    attachments = [],
    requirement,
  }) => {
    if (attachments.some(att => !isLocalAttachment(att))) {
      throw new Error('请重新选择本地文件');
    }
    const resolvedAtt = buildTurnPayloadFromAttachments(requirement, attachments);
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

    const origin = get().doc.id;
    const stillCreating = () => get().viewMode === 'new-notebook' && get().doc.id === origin;
    const native = api.isTauriRuntime();
    get().stopSpeaking();
    await api.flushBeforeNotebookChange(get().doc);
    if (!stillCreating()) return;
    const raw = native ? await api.createNotebook(clean) : {
      ...emptyNotebookDocument(), id: `nb-${Date.now().toString(36)}`, title: clean,
    };
    let createdDoc: CanvasDocument;
    try {
      const imported = filePaths?.length ? await api.importStudyFiles(raw.id, filePaths) : [];
      if (imported.length !== (filePaths?.length ?? 0)) throw new Error('文件导入不完整');
      const saved = await saveLocalAttachments(raw.id, attachments);
      // Rust increments revision per upload and once per native import batch.
      // The final snapshot also contains pasted sources, so it must supersede those writes.
      createdDoc = normalizeDoc({
        ...raw,
        revision: raw.revision + saved.length + Number(imported.length > 0) + Number(nbSources.length > 0),
        sources: [...saved, ...imported, ...nbSources],
        sessions: [],
      });
      if (!stillCreating()) throw new Error('已离开新建页');
      const save = api.saveDocument(createdDoc);
      await api.flushDocumentSaves();
      if (!(await save)) throw new Error('笔记本保存失败');
    } catch (cause) {
      if (native) {
        try {
          const result = await api.deleteNotebook(raw.id);
          if (get().doc.id === origin && origin !== '__empty__' && result.nextDocument?.id !== origin) {
            await api.loadNotebook(origin);
          }
        } catch (cleanup) {
          throw new Error(`${attachmentError(cause)}。未能清理新笔记本或恢复原笔记本：${attachmentError(cleanup)}`);
        }
      }
      throw cause;
    }

    const allSources = createdDoc.sources ?? [];
    const req = resolvedAtt.modelPrompt.trim();
    const notebooks = [{ id: raw.id, title: clean, icon: 'book', updatedAt: nowIso }, ...get().notebooks];
    if (!stillCreating()) {
      set({ notebooks });
      return;
    }
    rememberLastNotebookId(createdDoc.id);
    set({
      ...resetTransientNotebookState('hub'),
      notebooks, chatItems: [], composerDraft: '', activeTab: 'canvas',
      doc: { ...createdDoc, activeConciergeSessionId: null },
    });

    if (req || resolvedAtt.images.length > 0 || (startMode === 'materials' && allSources.length > 0)) {
      const sourceBlock =
        allSources.length > 0
          ? `【已附加 ${allSources.length} 份学习资料】\n${allSources
              .map((s) => `- ${s.title}${s.content ? `：${s.content.slice(0, 600)}` : ''}`)
              .join('\n')}\n\n`
          : '';
      const initPrompt = req
        ? `${sourceBlock}【新建笔记本初始化】笔记本：《${clean}》\n用户目标与要求：${req}\n\n请立即调用 \`notebook_update_overview\` 初始化本笔记本首页的「学习进度模块」与「重点课程」，并把用户的教学需求与资料要求按需写入通用或分模块 \`teachingRequirements\`（点击进度模块开始学习时会自动追加在自动生成的提示词后面），完成后简洁汇报初始化结果。除非用户明确要求，不要自动新增定时学习任务，优先复用/更新已有任务。`
        : `${sourceBlock}【新建笔记本初始化】笔记本：《${clean}》\n用户刚导入了以上学习资料或图片，请先识别读取并立即调用 \`notebook_update_overview\` 初始化本笔记本首页的「学习进度模块」与「重点课程」（可按需在 \`teachingRequirements\` 中注明对应资料与学习要求），完成后简洁汇报初始化结果。`;
      void get().triggerSystemConciergeSync(initPrompt, {
        openInHub: true,
        userDisplayText: resolvedAtt.displayText
          ? `【初始化笔记本】${resolvedAtt.displayText}`
          : `【初始化笔记本】根据已导入的 ${allSources.length} 份资料规划首页内容`,
        toastOnDone: '系统学习管家已完成首页内容初始化 ✓',
        images: resolvedAtt.images.length > 0 ? resolvedAtt.images : undefined,
      }).catch(cause => get().showToast(`笔记本已创建，首页初始化失败：${attachmentError(cause)}`));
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
          id: `src-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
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
    const notice = duplicateAttachmentNotice(files);
    const messages = notice ? [notice] : [];
    for (const file of files) {
      try {
        const name = file.name || `study-${Date.now().toString(36)}`;
        const native = api.isTauriRuntime();
        const saved = native
          ? await api.saveUploadedStudyMaterialFromFile(nbId, name, file.type || null, file)
          : await api.saveUploadedStudyMaterial(nbId, name, file.type || null, await readFileAsBase64(file));
        if (!native) {
          saved.sizeBytes = file.size;
          if (isLikelyTextAttachment(file.name, file.type)) saved.content = await file.text();
          if (saved.kind === 'image') saved.content = `data:${file.type};base64,${await readFileAsBase64(file)}`;
        }
        imported.push(saved);
      } catch (e) {
        messages.push(`「${file.name}」：${attachmentError(e)}`);
      }
    }
    if (imported.length > 0 && nbId === get().doc.id) {
      set((s) => ({
        doc: {
          ...s.doc,
          revision: s.doc.revision + imported.length,
          sources: [...imported, ...(s.doc.sources ?? [])],
        },
      }));
      messages.unshift(`已上传 ${imported.length} 个学习资料文件`);
    }
    if (messages.length) get().showToast(messages.join('。'));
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

  deleteNotebookSource: materialRemover({ set, get }),

  selectNotebook: serializeSelection(async (id) => {
    flushNoteDraft();
    try {
      get().stopSpeaking();
      await api.flushBeforeNotebookChange(get().doc);
      const prevSid = get().activeSessionId;
      if (prevSid) {
        const flushed = withSessionViewState(
          syncWorkingStageIntoSession(get().doc, prevSid),
          prevSid,
          captureSessionViewState(get()),
        );
        const saving = api.saveDocument(flushed);
        await api.flushDocumentSaves();
        if (!(await saving)) {
          throw new Error('旧笔记本保存失败，已取消切换');
        }
      }
      if (api.isTauriRuntime()) {
        const rawLoaded = await api.loadNotebook(id);
        const loaded = normalizeDoc(rawLoaded);
        if (hasEarlyFinalTeachingBranchSteps(rawLoaded)) void api.saveDocument(loaded);
        rememberLastNotebookId(loaded.id);
        set((s) => ({
          ...resetTransientNotebookState('hub'),
          notebooks: syncNotebookTitleInList(s.notebooks, loaded.id, loaded.title) ?? s.notebooks,
          doc: { ...loaded, activeConciergeSessionId: null },
        }));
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
  }),

  createNewNotebook: async (title) => {
    flushNoteDraft();
    const clean = title.trim();
    if (!clean) return;
    get().stopSpeaking();
    await api.flushBeforeNotebookChange(get().doc);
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

  renameNotebook: async (notebookId, newTitle) => {
    const clean = newTitle.trim();
    if (!clean) return;
    const isActive = get().doc.id === notebookId;
    const existing = get().notebooks.find((n) => n.id === notebookId);
    const currentTitle = isActive ? get().doc.title : existing?.title;
    if (currentTitle === clean) return;
    try {
      if (isActive) {
        flushNoteDraft();
        await api.flushDocumentSaves();
      }
      if (api.isTauriRuntime()) {
        const res = await api.renameNotebook(notebookId, clean);
        set((s) => ({
          notebooks: res.notebooks,
          ...(s.doc.id === notebookId && res.document
            ? {
                doc: {
                  ...s.doc,
                  title: res.document.title,
                  revision: Math.max(s.doc.revision, res.document.revision),
                },
              }
            : {}),
        }));
      } else {
        set((s) => ({
          notebooks: syncNotebookTitleInList(s.notebooks, notebookId, clean) ?? s.notebooks,
          ...(s.doc.id === notebookId
            ? { doc: { ...s.doc, title: clean, revision: s.doc.revision + 1 } }
            : {}),
        }));
      }
      get().showToast(`笔记本已重命名为「${clean}」`);
    } catch (e) {
      get().showToast(`重命名笔记本失败：${String(e)}`);
    }
  },

  deleteNotebook: async (notebookId) => {
    flushNoteDraft();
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
        if (get().doc.id === notebookId) {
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
              doc: emptyNotebookDocument(),
              composerDraft: '',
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
          ...(isDeletingCurrent && remaining.length === 0
            ? { doc: emptyNotebookDocument(), composerDraft: '' }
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
