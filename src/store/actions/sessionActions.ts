import { flushNoteDraft } from '@/utils/noteDraft';
import { sessionTelemetry } from '../sessionTelemetry';
import { offerTurnRetry, reopenTurn } from '../turnRecovery';
/** 会话与舞台动作：打开/新建/删除会话、空白画布与拍照转笔记。（自 useAcademyStore.ts 原样拆分，动作体保持原逻辑） */
import type {
  CanvasCard,
  CanvasDocument,
  ChatDrawerItem,
  NotebookSource,
  RuntimeConfig,
  SessionMessage,
  SessionStageData,
  StageKind,
  StudySession,
  TeachingMode,
  WorkspaceTab,
} from '@/types/models';
import * as api from '@/api/kernel';
import { confirmAction } from '@/utils/confirmAction';
import { normalizeCommandApprovalRequest } from '@/utils/approvalExpiry';
import {
  createEmptySessionStageData,
  sessionTurnKey,
  syncWorkingStageIntoSession,
} from '../documentHelpers';
import {
  captureSessionViewState,
  patchSessionViewState,
  resolveSessionViewState,
  withSessionViewState,
} from '../sessionViewState';
import { collectSessionArtifacts, stageToTeachingMode } from '@/utils/sessionArtifacts';
import { bindStepHistory, rotateStepHistories } from '@/utils/stepHistories';
import {
  STAGE_FILE_META,
  blankSlideDeck,
  buildBlankStageFileSnapshot,
  buildStageFileSnapshot,
  ensureStageFileRegistry,
  isStageFileKind,
  loadStageFileIntoDoc,
  stageFileDefaultName,
  stageFileNameFromInput,
  uniqueStageFileName,
  withoutStageSteps,
} from '@/utils/stageFiles';
import {
  isBranchSession,
  isStepBranchSession,
  isTeachingBranchSession,
  sessionBranchParentId,
  sessionSubtreeIds,
  withoutInheritedStepBranchMessages,
} from '@/utils/sessionBranches';
import { createEmptyMathBoard, normalizeMathBoard } from '@/utils/mathboard/spec';
import { narrationBeatsFromFocus } from '@/utils/narration';
import { ensureMarkdownExtension, sanitizeFileBaseName } from '@/utils/fileName';
import { isMainlineWithBranches } from '@/utils/mainlineHall';
import {
  MAINLINE_TEACHING_STAGE_LOCK_MESSAGE,
  MAINLINE_THREE_TIER_LOCK_MESSAGE,
  mainlineHasThreeTierBranches,
} from '@/utils/mainlineBranchPolicy';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';
import { resetTransientSessionState } from './notebookActions';
import { stepExitPatch } from '../stepExit';
import { hasClassroomPrefill } from '../prefillChat';

// Returning to A via B must not let the first A release the second A's hold.
const openingSession = new WeakMap<StoreActionContext['get'], symbol>();

// Notify the runtime before changing teaching mode. Flush immediately so a
// quick return cannot coalesce the departure and arrival into a single save.
async function savePrefillDeparture(doc: CanvasDocument) {
  const saved = api.saveDocument(doc);
  await api.flushDocumentSaves();
  return saved;
}

export const createSessionActions = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  | 'setMobileSessionPane'
  | 'setMainlineHallOpen'
  | 'openSession'
  | 'switchSessionArtifact'
  | 'createSessionNote'
  | 'createSessionFile'
  | 'switchSessionFile'
  | 'updateSessionNote'
  | 'selectSessionNote'
  | 'deleteSessionNote'
  | 'deleteSessionFile'
  | 'startNewSession'
  | 'deleteSession'
  | 'launchStageForSession'
  | 'createBlankCanvasSession'
  | 'createNotesFromPhotos'
  | 'renameSession'
> => ({
  setMobileSessionPane: (mobileSessionPane) => set({ mobileSessionPane }),
  setMainlineHallOpen: (mainlineHallOpen) => set({ mainlineHallOpen }),

  openSession: async (sessionId, options) => {
    flushNoteDraft();
    const before = get();
    const previousSessionId = before.activeSessionId;
    const previousViewState = previousSessionId ? captureSessionViewState(before) : null;
    let flushed = syncWorkingStageIntoSession(before.doc, previousSessionId);
    if (previousSessionId && previousViewState) {
      flushed = withSessionViewState(flushed, previousSessionId, previousViewState);
    }
    const sess = (flushed.sessions ?? []).find((s) => s.id === sessionId);
    if (!sess) return;
    const targetIsBranch = isBranchSession(sess);
    const stoppedAutoOnBranchEntry =
      targetIsBranch && (before.autoAdvanceStep || before.autoCompleteSteps);
    if (targetIsBranch && before.autoAdvanceStep) {
      try {
        window.localStorage.setItem('jj_auto_advance_step', '0');
      } catch {
        // ignore storage failure
      }
    }
    // Never let narration from the previous session keep playing in the background.
    get().stopSpeaking();
    const targetStage = {
      ...(sess.stageData ?? createEmptySessionStageData(sess.id, sess.title)),
      mathBoard: normalizeMathBoard(sess.stageData?.mathBoard, sess.title),
    };
    const nextDoc: CanvasDocument = {
      ...flushed,
      revision: flushed.revision + 1,
      activeSessionId: sess.id,
      ...targetStage,
      mathBoard: targetStage.mathBoard,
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
              : sess.activeStage === 'note'
                ? 'note'
                : sess.activeStage === 'math'
                  ? 'math'
                  : 'canvas';
    const targetTurnKey = sessionTurnKey(nextDoc.id, sess.id);
    // Entering a mainline that has delegated branches always lands in its hall,
    // including when returning from a branch. The hall itself is derived from
    // live branches, so a stale flag can never hide a branchless session.
    const targetHasHall = isMainlineWithBranches(flushed, sess.id);
    const isRunningTarget = Boolean(get().runningTurns[targetTurnKey]);
    const isThinkingTarget = Boolean(get().thinkingTurns[targetTurnKey]);
    const targetStreamMsgId = get().streamingMsgByTurn[targetTurnKey] ?? null;
    const targetFocusBubble = get().focusBubbleByTurn[targetTurnKey] ?? null;
    let restoredView = resolveSessionViewState(sess, targetStage, {
      runningBubble: targetFocusBubble,
      isRunning: isRunningTarget,
      isThinking: isThinkingTarget,
    });
    if (isTeachingBranchSession(sess) && sess.activeStage !== 'slide') {
      // A production branch may run headlessly in the background while the
      // learner returns to it later. It must never reopen in Step mode or
      // resurrect a Socratic handover inherited from older snapshots.
      restoredView = {
        ...restoredView,
        stepMode: false,
        activeStepIndex: 0,
        focusTargetCardId: null,
        focusPose: 'idle',
        focusBubble: null,
        lessonCompleted: false,
        lessonNextSuggestions: [],
        handoverActive: false,
        handoverTitle: null,
        handoverQuestions: [],
      };
    }
    // Pending question/approval gates belong to a live turn. A persisted gate from a
    // background turn that already ended (or from before a cold start) must never
    // reappear as an unanswerable modal; an unanswered handover prompt intentionally
    // survives until the learner submits it (beginTurn clears the persisted flag).
    const restoredPendingQuestion = isRunningTarget ? restoredView.pendingQuestion ?? null : null;
    const restoredPendingApproval = isRunningTarget
      ? normalizeCommandApprovalRequest(restoredView.pendingApproval ?? null, Date.now())
      : null;
    const restoredSocraticModalOpen =
      isRunningTarget || Boolean(restoredView.handoverActive);
    let finalDoc = withSessionViewState(nextDoc, sess.id, restoredView);
    const branchParent = isStepBranchSession(sess)
      ? (flushed.sessions ?? []).find((candidate) => candidate.id === sessionBranchParentId(sess))
      : undefined;
    const visible = withoutInheritedStepBranchMessages(
      sess,
      sess.messages,
      branchParent?.messages,
    );
    const recovery = !isRunningTarget ? reopenTurn(visible, targetTurnKey, targetStage.steps?.length) : undefined;
    const visibleBranchMessages = recovery?.messages ?? visible;
    if (recovery) {
      finalDoc = { ...finalDoc, sessions: finalDoc.sessions.map(item =>
        item.id === sessionId ? { ...item, messages: recovery.messages } : item) };
    }
    const restoredStepIndex = restoredView.activeStepIndex;
    const restoredSnapshot = (targetStage.steps ?? []).find(
      (step) => step.stepIndex === restoredStepIndex,
    );
    const restoredBeats =
      restoredView.stepMode && restoredStepIndex > 0
        ? narrationBeatsFromFocus(restoredSnapshot?.focus, {
            targetCardId: restoredView.focusTargetCardId,
            pose: restoredView.focusPose,
            bubble: restoredView.focusBubble ?? '',
          })
        : [];
    const opening = Symbol();
    openingSession.set(get, opening);
    set({
      doc: finalDoc,
      viewMode: 'session',
      activeSessionId: sess.id,
      telemetry: sessionTelemetry(get(), finalDoc.id, sess.id),
      activeTab: stageTab,
      chatItems: visibleBranchMessages.length > 0 ? [...visibleBranchMessages] : [],
      mobileSessionPane: options?.preserveChrome
        ? before.mobileSessionPane
        : sess.activeStage === 'none'
          ? 'chat'
          : 'stage',
      activeStepIndex: restoredView.activeStepIndex,
      focusTargetCardId: restoredView.focusTargetCardId,
      chatDrawerOpen: options?.preserveChrome ? before.chatDrawerOpen : false,
      mainlineHallOpen: targetHasHall,
      stepMode: restoredView.stepMode,
      prefetchHold: true,
      stepCandidate: null,
      pendingStepPrefetch: null,
      marqueeMode: false,
      selectedCardId: null,
      selectedMindmapNodeId: null,
      selectedSlideBlockId: null,
      editingCardId: null,
      pendingTextAsk: null,
      focusManualOffset: { dx: 0, dy: 0 },
      handoverActive: restoredView.handoverActive,
      handoverTitle: restoredView.handoverTitle,
      handoverQuestions: restoredView.handoverQuestions,
      socraticModalOpen: restoredSocraticModalOpen,
      activeBranchStep: null,
      pendingQuestion: restoredPendingQuestion,
      pendingApproval: restoredPendingApproval,
      activeSwarm: null,
      docUndoStack: [],
      docRedoStack: [],
      isRunning: isRunningTarget,
      isThinking: isThinkingTarget,
      streamingAssistantId: isRunningTarget ? targetStreamMsgId : null,
      focusPose: restoredView.focusPose,
      focusBubble: restoredView.focusBubble,
      focusBeats: restoredBeats,
      lessonCompleted: restoredView.lessonCompleted,
      lessonNextSuggestions: restoredView.lessonNextSuggestions,
      ...(targetIsBranch || recovery?.turn
        ? {
            autoAdvanceStep: false,
            autoCompleteSteps: false,
            autoAdvanceCountdownSec: null,
            autoAdvanceNarrationPage: null,
          }
        : {}),
      // Publish the classroom transcript and the end of Step mode together.
      // Configuration and persistence may finish after the next navigation.
      ...(options?.exitStepMode ? stepExitPatch({
        doc: finalDoc, activeSessionId: sess.id,
        // resolveSessionViewState may advance the index while the persisted graph
        // still shows the older snapshot from which the learner opened the fork.
        activeStepIndex: sess.viewState?.activeStepIndex ?? restoredStepIndex,
        stepExitVersion: before.stepExitVersion,
      }) : {}),
    });
    if (recovery?.turn) offerTurnRetry(get, recovery.turn);
    void get().refreshSessionTelemetry(sess.id, get().doc.id);
    if (stoppedAutoOnBranchEntry) {
      get().showToast(
        isTeachingBranchSession(sess)
          ? '已进入教学支线，已停止自动推进与一键完成全图'
          : '已进入追问分支，已停止自动推进与一键完成全图',
      );
    }

    try {
      const leavingPrefill = previousSessionId !== sessionId && hasClassroomPrefill(before);
      if (leavingPrefill) {
        if (!(await savePrefillDeparture(get().doc))) return;
        if (openingSession.get(get) !== opening || get().doc.id !== finalDoc.id || get().activeSessionId !== sess.id) return;
      }
      if (!isRunningTarget) {
        await get().updateConfigPartial({
          teachingMode:
            sess.activeStage === 'none'
              ? 'general-chat'
              : sess.teachingMode || 'canvas-step',
          selectiveSkills: [],
        });
      }
      const latest = get();
      if (openingSession.get(get) !== opening || latest.doc.id !== finalDoc.id || latest.activeSessionId !== sess.id) return;
      if (!leavingPrefill) await api.saveDocument(latest.doc);
    } finally {
      // update_config + save_document both invalidate any prefetch started while
      // they were in flight. Release the hold only after both reached the backend,
      // then StepAutoController starts speculation against the synced revision.
      if (openingSession.get(get) === opening && get().doc.id === finalDoc.id && get().activeSessionId === sess.id) {
        openingSession.delete(get);
        set({ prefetchHold: false });
      }
    }
  },

  switchSessionArtifact: (stage) => {
    flushNoteDraft();
    const sid = get().activeSessionId;
    if (!sid) return;
    const session = (get().doc.sessions ?? []).find((s) => s.id === sid);
    if (!session || session.activeStage === stage) return;
    get().stopSpeaking();
    const nextMode = stageToTeachingMode(stage);
    get().mutateDocument((d) => {
      const fromId = d.stageFileActiveIds?.[session.activeStage as keyof typeof d.stageFileActiveIds] ?? session.stageData?.stageFileActiveIds?.[session.activeStage as keyof typeof d.stageFileActiveIds];
      const toId = d.stageFileActiveIds?.[stage as keyof typeof d.stageFileActiveIds] ?? session.stageData?.stageFileActiveIds?.[stage as keyof typeof d.stageFileActiveIds];
      const steps = rotateStepHistories(d.steps ?? [], d.stepHistories, session.activeStage, stage, fromId, toId);
      return {
        ...d,
        steps: steps.steps,
        stepHistories: steps.stepHistories,
        sessions: (d.sessions ?? []).map((s) =>
          s.id === sid
            ? {
                ...s,
                activeStage: stage,
                teachingMode: nextMode,
                updatedAt: new Date().toISOString(),
              }
            : s,
        ),
      };
    });
    set((s) => ({
      activeTab: stage,
      mobileSessionPane: 'stage',
      stepMode: false,
      activeStepIndex: 0,
      focusTargetCardId: null,
      focusPose: 'idle',
      focusBubble: null,
      focusBeats: [],
      lessonCompleted: false,
      lessonNextSuggestions: [],
      activeBranchStep: null,
      stepCandidate: null,
      pendingStepPrefetch: null,
      docUndoStack: [],
      docRedoStack: [],
      ...(s.activeSessionId
        ? {
            doc: patchSessionViewState(s.doc, s.activeSessionId, {
              // Each file has its own visual state. Never carry the previous
              // file's Step/focus/completion state into the newly opened one.
              stepMode: false,
              activeStepIndex: 0,
              focusTargetCardId: null,
              focusPose: 'idle',
              focusBubble: null,
              lessonCompleted: false,
              lessonNextSuggestions: [],
            }),
          }
        : {}),
    }));
    void get().updateConfigPartial({ teachingMode: nextMode });
  },

  createSessionNote: async (customFileName) => {
    flushNoteDraft();
    const sid = get().activeSessionId;
    if (!sid) return null;
    const cur = get().doc;
    if (mainlineHasThreeTierBranches(cur, sid)) {
      get().showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
      return null;
    }
    const session = (cur.sessions ?? []).find((s) => s.id === sid);
    if (!session) return null;
    get().stopSpeaking();
    const existing = cur.notes ?? [];
    const now = new Date().toISOString();
    const titleNumber = existing.length + 1;
    let fileName = (customFileName ?? '').trim();
    if (!fileName) {
      let n = titleNumber;
      do {
        fileName = `笔记 ${n}.md`;
        n += 1;
      } while (existing.some((note) => note.fileName === fileName));
    } else {
      const stem = sanitizeFileBaseName(fileName.replace(/\.md$/i, ''), {
        fallback: '笔记',
        maxLength: 120,
      });
      fileName = ensureMarkdownExtension(stem);
    }
    const noteId = `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const note = {
      id: noteId,
      fileName,
      markdown: `# ${fileName.replace(/\.md$/i, '')}\n\n`,
      updatedAt: now,
    };
    get().mutateDocument((d) => ({
      ...d,
      notes: [...(d.notes ?? []), note],
      activeNoteId: noteId,
      sessions: (d.sessions ?? []).map((s) =>
        s.id === sid
          ? {
              ...s,
              activeStage: 'note' as const,
              teachingMode: 'general-chat' as const,
              updatedAt: now,
            }
          : s,
      ),
    }));
    set({
      activeTab: 'note',
      mobileSessionPane: 'stage',
      stepMode: false,
      chatDrawerOpen: false,
      mainlineHallOpen: false,
      docUndoStack: [],
      docRedoStack: [],
    });
    void get().updateConfigPartial({ teachingMode: 'general-chat', selectiveSkills: [] });
    get().showToast(`已新建 Markdown 笔记「${fileName}」`);
    return noteId;
  },

  updateSessionNote: async (noteId, patch) => {
    const prev = get().doc;
    if (mainlineHasThreeTierBranches(prev, get().activeSessionId)) {
      get().showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
      return false;
    }
    const current = prev.notes?.find((note) => note.id === noteId);
    if (!current) return false;
    if ((patch.markdown === undefined || patch.markdown === current.markdown)
        && (patch.fileName === undefined || patch.fileName === current.fileName)) {
      // Explicit retry after a failed write reuses the existing revision.
      return api.saveDocument(prev);
    }
    const now = new Date().toISOString();
    const next = {
      ...prev,
      revision: prev.revision + 1,
      notes: (prev.notes ?? []).map((note) =>
        note.id === noteId ? { ...note, ...patch, updatedAt: now } : note,
      ),
    };
    const synced = syncWorkingStageIntoSession(next, get().activeSessionId);
    set({ doc: synced, docUndoStack: [], docRedoStack: [] });
    return api.saveDocument(synced);
  },

  switchSessionFile: (fileId, options) => {
    flushNoteDraft();
    const before = get();
    const sid = before.activeSessionId;
    if (!sid) return;
    const synced = syncWorkingStageIntoSession(before.doc, sid);
    const rawSession = (synced.sessions ?? []).find((s) => s.id === sid);
    if (!rawSession) return;
    const ensured = ensureStageFileRegistry(rawSession);
    const knownIds = ensured.stageData?.stageFileActiveIds ?? {};
    const activeMatch = Object.entries(knownIds).find(([, id]) => id === fileId);
    let baseDoc: CanvasDocument = {
      ...synced,
      stageFiles: ensured.stageData?.stageFiles ?? [],
      stageFileActiveIds: knownIds,
      stageFileActiveNames: ensured.stageData?.stageFileActiveNames ?? {},
      sessions: (synced.sessions ?? []).map((s) => (s.id === sid ? ensured : s)),
    };
    let archive = [...(baseDoc.stageFiles ?? [])];
    const targetIndex = archive.findIndex((file) => file.id === fileId);
    if (targetIndex < 0) {
      if (activeMatch) {
        const activeKind = activeMatch[0];
        if (!isStageFileKind(activeKind)) return;
        if (activeKind === rawSession.activeStage) return;
        get().switchSessionArtifact(activeKind);
      }
      return;
    }
    const target = archive[targetIndex];
    get().stopSpeaking();
    const targetKind = target.kind;
    const currentKind = isStageFileKind(rawSession.activeStage) ? rawSession.activeStage : null;
    let histories = { ...(baseDoc.stepHistories ?? {}) };
    let nextDoc: CanvasDocument = baseDoc;
    let nextStage = rawSession.activeStage;
    let nextMode = rawSession.teachingMode;
    const now = new Date().toISOString();
    if (currentKind === targetKind) {
      const activeId = knownIds[targetKind];
      if (activeId) {
        archive.push(
          buildStageFileSnapshot(baseDoc, rawSession.title, targetKind, activeId, baseDoc.steps ?? []),
        );
      }
      archive = archive.filter((file) => file.id !== target.id);
      nextDoc = loadStageFileIntoDoc(baseDoc, target);
      histories = withoutStageSteps(histories, targetKind);
      histories = bindStepHistory(histories, target.id, target.steps ?? []);
    } else {
      // Archive the outgoing active file's Steps by the existing stage key,
      // while grabbing the target kind's current active Steps for its snapshot.
      const rotated = rotateStepHistories(
        baseDoc.steps ?? [],
        histories,
        rawSession.activeStage,
        targetKind,
        currentKind ? knownIds[currentKind] : undefined,
        knownIds[targetKind],
      );
      histories = rotated.stepHistories;
      const oldTargetId = knownIds[targetKind];
      if (oldTargetId) {
        archive.push(
          buildStageFileSnapshot(baseDoc, rawSession.title, targetKind, oldTargetId, rotated.steps),
        );
      }
      archive = archive.filter((file) => file.id !== target.id);
      nextDoc = loadStageFileIntoDoc(baseDoc, target);
      nextStage = targetKind;
      nextMode = stageToTeachingMode(targetKind);
    }
    const ids = { ...knownIds, [targetKind]: target.id };
    const names = {
      ...(baseDoc.stageFileActiveNames ?? {}),
      [targetKind]: target.fileName || stageFileDefaultName(rawSession.title, baseDoc, targetKind),
    };
    let updatedDoc: CanvasDocument = {
      ...nextDoc,
      revision: baseDoc.revision + 1,
      stageFiles: archive,
      stageFileActiveIds: ids,
      stageFileActiveNames: names,
      stepHistories: histories,
      sessions: (nextDoc.sessions ?? []).map((s) =>
        s.id === sid
          ? { ...s, activeStage: nextStage, teachingMode: nextMode, updatedAt: now }
          : s,
      ),
    };
    updatedDoc = syncWorkingStageIntoSession(updatedDoc, sid);
    updatedDoc = patchSessionViewState(updatedDoc, sid, {
      stepMode: false,
      activeStepIndex: 0,
      focusTargetCardId: null,
      focusPose: 'idle',
      focusBubble: null,
      lessonCompleted: false,
      lessonNextSuggestions: [],
    });
    set({
      doc: updatedDoc,
      activeTab: targetKind,
      mobileSessionPane: 'stage',
      stepMode: false,
      activeStepIndex: 0,
      focusTargetCardId: null,
      focusPose: 'idle',
      focusBubble: null,
      focusBeats: [],
      lessonCompleted: false,
      lessonNextSuggestions: [],
      activeBranchStep: null,
      stepCandidate: null,
      pendingStepPrefetch: null,
      docUndoStack: [],
      docRedoStack: [],
    });
    if (options?.persist !== false) void api.saveDocument(updatedDoc);
    void get().updateConfigPartial({ teachingMode: nextMode });
    if (!options?.silent) get().showToast(`已切换到文件「${target.fileName}」`);
  },

  createSessionFile: async (stage, customFileName) => {
    flushNoteDraft();
    const sid = get().activeSessionId;
    if (!sid) return;
    const before = get();
    if (mainlineHasThreeTierBranches(before.doc, sid)) {
      get().showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
      return;
    }
    const baseDoc = syncWorkingStageIntoSession(before.doc, sid);
    const rawSession = (baseDoc.sessions ?? []).find((s) => s.id === sid);
    if (!rawSession) return;
    get().stopSpeaking();
    const ensured = ensureStageFileRegistry(rawSession);
    const registryDoc: CanvasDocument = {
      ...baseDoc,
      stageFiles: ensured.stageData?.stageFiles ?? [],
      stageFileActiveIds: ensured.stageData?.stageFileActiveIds ?? {},
      stageFileActiveNames: ensured.stageData?.stageFileActiveNames ?? {},
      sessions: (baseDoc.sessions ?? []).map((s) => (s.id === sid ? ensured : s)),
    };
    const now = new Date().toISOString();
    const meta = STAGE_FILE_META[stage];
    const title = ensured.title.trim() || meta.label;
    const usedNames = [
      ...Object.values(registryDoc.stageFileActiveNames ?? {}).filter(Boolean),
      ...(registryDoc.stageFiles ?? []).map((file) => file.fileName),
    ] as string[];
    const requestedName = customFileName?.trim();
    const fileName = uniqueStageFileName(
      requestedName
        ? stageFileNameFromInput(requestedName, stage)
        : stageFileDefaultName(title, registryDoc, stage),
      usedNames,
    );
    const displayTitle = fileName.replace(/\.[^.]+$/, '');
    const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const fileId = `sf-${stamp}`;
    const snapshot = buildBlankStageFileSnapshot(sid, displayTitle, stage, fileId, fileName);
    if (!snapshot) return;
    const welcomeMessage: SessionMessage = {
      id: `m-${stamp}`,
      role: 'assistant',
      text:
        stage === 'slide' ? '已在当前会话中新建幻灯片笔记「' + fileName + '」。' : stage === 'canvas'
          ? `已在当前会话中新建空白自由画布「**${fileName}**」。可以直接添加笔记卡、文字、图片或手写推导。`
          : stage === 'mindmap'
            ? `已在当前会话中新建空白思维导图「**${fileName}**」。可以直接添加分支节点或编辑节点说明。`
            : `已在当前会话中新建数学画板「**${fileName}**」。可以拖动自由点、滑动条，或从工具区添加几何对象。`,
      launchedStage: stage,
      createdAt: now,
    };
    const nextDoc: CanvasDocument = {
      ...registryDoc,
      stageFiles: [...(registryDoc.stageFiles ?? []), snapshot],
    };
    // The new blank file is inserted into the archive, then the shared file
    // switcher archives the previously active same-kind file and loads this one.
    // This keeps names/ids/Steps and all other files completely isolated.
    set({ doc: nextDoc });
    get().switchSessionFile(fileId, { silent: true, persist: false });
    const afterSwitch = get();
    const withWelcome = syncWorkingStageIntoSession(
      {
        ...afterSwitch.doc,
        sessions: (afterSwitch.doc.sessions ?? []).map((s) =>
          s.id === sid
            ? { ...s, messages: [...s.messages, welcomeMessage], updatedAt: now }
            : s,
        ),
      },
      sid,
    );
    set({ doc: withWelcome });
    void api.saveDocument(withWelcome);
    set((s) => ({
      mainlineHallOpen: false,
      chatItems: [
        ...s.chatItems,
        {
          id: welcomeMessage.id,
          role: welcomeMessage.role,
          text: welcomeMessage.text,
          launchedStage: stage,
          createdAt: now,
        },
      ],
    }));
    get().showToast(`已在本会话新建${meta.label}「${fileName}」`);
  },

  selectSessionNote: (noteId) => {
    flushNoteDraft();
    const prev = get().doc;
    if (!(prev.notes ?? []).some((note) => note.id === noteId)) return;
    const next = syncWorkingStageIntoSession(
      { ...prev, activeNoteId: noteId },
      get().activeSessionId,
    );
    set({ doc: next, docUndoStack: [], docRedoStack: [] });
    void api.saveDocument(next);
  },

  deleteSessionNote: (noteId) => {
    const prev = get().doc;
    if (mainlineHasThreeTierBranches(prev, get().activeSessionId)) {
      get().showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
      return;
    }
    const notes = prev.notes ?? [];
    if (!notes.some((note) => note.id === noteId)) return;
    const remaining = notes.filter((note) => note.id !== noteId);
    const nextActive =
      prev.activeNoteId === noteId ? remaining[0]?.id ?? null : prev.activeNoteId ?? null;
    const current = (prev.sessions ?? []).find((s) => s.id === get().activeSessionId);
    const leavingNoteStage = Boolean(
      current && current.activeStage === 'note' && remaining.length === 0,
    );
    const now = new Date().toISOString();
    const next = {
      ...prev,
      revision: prev.revision + 1,
      notes: remaining,
      activeNoteId: nextActive,
      sessions: (prev.sessions ?? []).map((s) =>
        s.id === get().activeSessionId && leavingNoteStage
          ? {
              ...s,
              activeStage: 'none' as const,
              teachingMode: 'general-chat' as const,
              updatedAt: now,
            }
          : s,
      ),
    };
    const synced = syncWorkingStageIntoSession(next, get().activeSessionId);
    set({
      doc: synced,
      docUndoStack: [],
      docRedoStack: [],
      ...(leavingNoteStage ? { activeTab: 'canvas' as WorkspaceTab, mobileSessionPane: 'chat' as const } : {}),
    });
    void api.saveDocument(synced);
    get().showToast(leavingNoteStage ? '已删除最后一个 Markdown 笔记，返回会话对话' : '已删除 Markdown 笔记');
  },

  deleteSessionFile: (file) => {
    const state = get();
    const sid = state.activeSessionId;
    if (!sid) return false;
    if (mainlineHasThreeTierBranches(state.doc, sid)) {
      state.showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
      return false;
    }
    if (state.isRunning || state.isThinking) {
      state.showToast('正在生成回复，请稍候再删除文件');
      return false;
    }
    if (file.kind === 'note') {
      if (!file.noteId || !(state.doc.notes ?? []).some((note) => note.id === file.noteId)) {
        state.showToast('没有找到这篇笔记');
        return false;
      }
      state.deleteSessionNote(file.noteId);
      return true;
    }
    if (file.kind === 'exam') {
      if (!file.paperId || !(state.doc.examPapers ?? []).some((paper) => paper.id === file.paperId)) {
        state.showToast('没有找到这份试卷文件');
        return false;
      }
      get().stopSpeaking();
      get().mutateDocument((doc) => ({
        ...doc,
        examPapers: (doc.examPapers ?? []).filter((paper) => paper.id !== file.paperId),
        ...(doc.examPaper?.id === file.paperId ? { examPaper: null } : {}),
      }));
      set((s) => ({
        ...(s.selectedExamPaperId === file.paperId ? { selectedExamPaperId: null } : {}),
        docUndoStack: [],
        docRedoStack: [],
      }));
      get().showToast(`已删除试卷文件「${file.fileName ?? '试卷'}」`);
      return true;
    }
    if (!isStageFileKind(file.kind)) return false;
    const stageKind = file.kind;
    const session = (state.doc.sessions ?? []).find((item) => item.id === sid);
    if (!session) return false;
    const workingDoc = syncWorkingStageIntoSession(state.doc, sid);
    const stageFiles = workingDoc.stageFiles ?? [];
    const activeIds = workingDoc.stageFileActiveIds ?? session.stageData?.stageFileActiveIds ?? {};
    const visible = session.activeStage === stageKind;
    const isActive = file.fileId != null ? activeIds[stageKind] === file.fileId : visible;
    const archivedTarget = file.fileId
      ? stageFiles.find((item) => item.id === file.fileId && item.kind === stageKind)
      : undefined;
    if (file.fileId != null && (!file.fileId.trim() || (!isActive && !archivedTarget))) {
      state.showToast('文件已变更，请重新选择');
      return false;
    }
    if (archivedTarget && !isActive) {
      get().mutateDocument((doc) => ({
        ...doc,
        stageFiles: (doc.stageFiles ?? []).filter((item) => item !== archivedTarget),
        stepHistories: bindStepHistory(doc.stepHistories, archivedTarget.id, []),
      }));
      set({ docUndoStack: [], docRedoStack: [] });
      get().showToast(`已删除文件「${file.fileName ?? archivedTarget.fileName ?? stageKind}」`);
      return true;
    }
    const sameKindSibling = isActive
      ? stageFiles.find((item) => item.kind === stageKind)
      : undefined;
    if (sameKindSibling && !visible) {
      const sibling = sameKindSibling;
      get().mutateDocument((doc) => {
        const histories = withoutStageSteps(doc.stepHistories, stageKind);
        const oldId = activeIds[stageKind];
        if (oldId) delete histories[oldId];
        // The working stage uses one pin list across kinds. Preserve live
        // answers and restore only previously unseen pins from the archive.
        const pins = doc.pinTags ?? [];
        const pinIds = new Set(pins.map(pin => pin.id));
        const restoredPins = sibling.pinTags?.filter(pin => !pinIds.has(pin.id));
        return {
          ...loadStageFileIntoDoc(doc, sibling),
          steps: doc.steps,
          pinTags: restoredPins?.length ? [...pins, ...restoredPins] : pins,
          stageFiles: stageFiles.filter((item) => item !== sibling),
          stageFileActiveIds: { ...activeIds, [stageKind]: sibling.id },
          stageFileActiveNames: { ...doc.stageFileActiveNames, [stageKind]: sibling.fileName },
          stepHistories: bindStepHistory(histories, sibling.id, sibling.steps ?? []),
        };
      }, { backgroundFileChange: true });
      set({ docUndoStack: [], docRedoStack: [] });
      get().showToast(`已删除文件「${file.fileName ?? stageKind}」`);
      return true;
    }
    if (sameKindSibling) {
      const oldActiveId = activeIds[stageKind];
      get().switchSessionFile(sameKindSibling.id);
      if (oldActiveId) {
        get().mutateDocument((doc) => ({
          ...doc,
          stageFiles: (doc.stageFiles ?? []).filter((item) => item.id !== oldActiveId),
          stepHistories: bindStepHistory(doc.stepHistories, oldActiveId, []),
        }));
      }
      set({ docUndoStack: [], docRedoStack: [] });
      get().showToast(`已删除文件「${file.fileName ?? stageKind}」`);
      return true;
    }
    const nextFile = collectSessionArtifacts(session, state.doc.examPapers).find(
      (item) => item.kind !== stageKind && item.kind !== 'exam' && item.stage,
    );
    if (visible) get().stopSpeaking();
    const fresh = createEmptySessionStageData(sid, session.title);
    const now = new Date().toISOString();
    get().mutateDocument((doc) => {
      const stepHistories = { ...(doc.stepHistories ?? {}) };
      delete stepHistories[stageKind];
      if (isActive && activeIds[stageKind]) delete stepHistories[activeIds[stageKind]];
      const nextActiveIds = { ...(doc.stageFileActiveIds ?? {}) };
      delete nextActiveIds[stageKind];
      const nextActiveNames = { ...(doc.stageFileActiveNames ?? {}) };
      delete nextActiveNames[stageKind];
      const cleared =
        stageKind === 'canvas'
          ? { cards: [] as CanvasDocument['cards'], edges: [] as CanvasDocument['edges'], pinTags: visible ? [] : doc.pinTags, inkStrokes: [] }
          : stageKind === 'mindmap'
            ? { mindmap: fresh.mindmap }
            : stageKind === 'slide'
              ? { slideDeck: fresh.slideDeck }
              : stageKind === 'flashcard'
                ? { flashcardDeck: null }
                : { mathBoard: fresh.mathBoard ?? null };
      return {
        ...doc,
        ...cleared,
        steps: visible ? [] : doc.steps,
        stepHistories,
        stageFileActiveIds: nextActiveIds,
        stageFileActiveNames: nextActiveNames,
        sessions: (doc.sessions ?? []).map((item) =>
          item.id === sid
            ? {
                ...item,
                updatedAt: now,
                ...(visible
                  ? { activeStage: 'none' as StageKind, teachingMode: 'general-chat' as TeachingMode }
                  : {}),
                messages: (item.messages ?? []).map((message) =>
                  message.launchedStage === stageKind
                    ? { ...message, launchedStage: undefined }
                    : message,
                ),
              }
            : item,
        ),
      };
    }, { backgroundFileChange: !visible });
    set({ docUndoStack: [], docRedoStack: [] });
    if (visible) {
      set({
        stepMode: false,
        activeStepIndex: 0,
        focusTargetCardId: null,
        focusPose: 'idle',
        focusBubble: null,
        focusBeats: [],
        lessonCompleted: false,
        lessonNextSuggestions: [],
        stepCandidate: null,
        pendingStepPrefetch: null,
        lessonNarrationPending: false,
        autoCompleteSteps: false,
        autoAdvanceCountdownSec: null,
      });
      if (nextFile?.stage) {
        if (nextFile.kind === 'note' && nextFile.noteId) get().selectSessionNote(nextFile.noteId);
        get().switchSessionArtifact(nextFile.stage);
      } else {
        set({ activeTab: 'canvas', mobileSessionPane: 'chat' });
        const activeId = get().activeSessionId;
        if (activeId) {
          set((s) => ({
            doc: patchSessionViewState(s.doc, activeId, {
              stepMode: false,
              activeStepIndex: 0,
              focusTargetCardId: null,
              focusPose: 'idle',
              focusBubble: null,
              lessonCompleted: false,
              lessonNextSuggestions: [],
            }),
          }));
          void api.saveDocument(get().doc);
        }
      }
    }
    get().showToast(`已删除文件「${file.fileName ?? stageKind}」`);
    return true;
  },

  startNewSession: async (initialPrompt, customTitle, opts) => {
    flushNoteDraft();
    get().stopSpeaking();
    const before = get();
    const flushed = syncWorkingStageIntoSession(before.doc, before.activeSessionId);
    const trimmed = initialPrompt?.trim() ?? '';
    const title =
      customTitle?.trim() ||
      (trimmed ? trimmed.slice(0, 22) : `新学习会话 ${(flushed.sessions?.length ?? 0) + 1}`);
    const existingSession = opts?.sessionId
      ? (flushed.sessions ?? []).find((session) => session.id === opts.sessionId)
      : undefined;
    const id = existingSession?.id ?? `sess-${Date.now().toString(36)}`;
    const leavingPrefill = id !== before.activeSessionId && hasClassroomPrefill(before);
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
                : targetStage === 'math'
                  ? 'math-step'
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
              : targetStage === 'note'
                ? 'note'
                : targetStage === 'math'
                  ? 'math'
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
    const freshStage = existingSession?.stageData ?? createEmptySessionStageData(id, title);
    if (!existingSession && targetStage === 'math') freshStage.mathBoard = createEmptyMathBoard(title);
    const newSession: StudySession = existingSession
      ? { ...existingSession, activeStage: targetStage, messages: existingSession.messages ?? welcome }
      : {
          id,
          title,
          teachingMode,
          activeStage: targetStage,
          messages: welcome,
          stageData: freshStage,
          updatedAt: nowIso,
        };
    const chatItems = existingSession?.messages ?? welcome;
    const nextDoc: CanvasDocument = {
      ...flushed,
      revision: flushed.revision + 1,
      activeSessionId: id,
      ...freshStage,
      // Rust may omit these fields. Don't inherit them from the previous classroom.
      mathBoard: freshStage.mathBoard ?? createEmptyMathBoard(title),
      stageFiles: freshStage.stageFiles ?? [],
      stageFileActiveIds: freshStage.stageFileActiveIds ?? {},
      stageFileActiveNames: freshStage.stageFileActiveNames ?? {},
      inkStrokes: [],
      sessions: [newSession, ...(flushed.sessions ?? []).filter((session) => session.id !== id)],
    };

    set({
      doc: nextDoc,
      viewMode: 'session',
      activeSessionId: id,
      telemetry: sessionTelemetry(get(), nextDoc.id, id),
      prefetchHold: false,
      stepCandidate: null,
      pendingStepPrefetch: null,
      activeTab: stageTab,
      chatItems,
      mobileSessionPane: targetStage === 'none' ? 'chat' : 'stage',
      activeStepIndex: 0,
      focusTargetCardId: null,
      chatDrawerOpen: false,
      stepMode: false,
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
      mainlineHallOpen: false,
      focusBeats: [],
      lessonCompleted: false,
      lessonNextSuggestions: [],
    });

    if (leavingPrefill) {
      if (!(await savePrefillDeparture(get().doc))) return;
      if (get().doc.id !== nextDoc.id || get().activeSessionId !== id) return;
    }
    await get().updateConfigPartial({
      teachingMode,
      selectiveSkills: opts?.skills ?? [],
    });
    if (get().doc.id !== nextDoc.id || get().activeSessionId !== id) return;
    if (!leavingPrefill && !(await api.saveDocument(get().doc))) return;
    if (get().doc.id !== nextDoc.id || get().activeSessionId !== id) return;

    if (trimmed || (opts?.images && opts.images.length > 0)) {
      await get().sendPrompt(trimmed || '请结合我附带的资料开始讲解或整理笔记。', false, null,
        opts?.images, undefined, targetStage === 'slide');
    }
  },

  deleteSession: async (sessionId) => {
    const { id: nbId, sessions = [] } = get().doc;
    const target = sessions.find((s) => s.id === sessionId);
    if (!target) return;
    const doomed = sessionSubtreeIds(sessions, sessionId);
    if (doomed.size > 1) {
      const accepted = await confirmAction({
        title: '删除「' + target.title + '」及其支线？',
        description: '将同时删除 ' + (doomed.size - 1) + ' 条支线和追问记录，此操作不可撤销。',
        confirmLabel: '删除会话及支线',
      });
      if (!accepted || get().doc.id !== nbId) return;
      const live = get().doc.sessions ?? [];
      if (!live.some((s) => s.id === sessionId)) return;
      const current = sessionSubtreeIds(live, sessionId);
      if (current.size !== doomed.size || [...current].some((id) => !doomed.has(id))) {
        get().showToast('支线已变化，请重新确认删除范围');
        return;
      }
    }
    const { doc, activeSessionId } = get();
    const workingSessionId = activeSessionId ?? doc.activeSessionId;
    const removeWorkingCopy = workingSessionId != null && doomed.has(workingSessionId);
    const isCurrent = removeWorkingCopy && activeSessionId != null;
    if (isCurrent) get().stopSpeaking();
    const next: CanvasDocument = {
      ...doc,
      revision: doc.revision + 1,
      sessions: (doc.sessions ?? []).filter((session) => !doomed.has(session.id)),
      // Session-owned artifacts live in notebook-level collections too. Remove
      // linked exam papers (试题集 / 错题 / 成绩) and scheduled tasks so deleting a
      // learning session does not leave orphaned exams or reminders behind.
      examPapers: (doc.examPapers ?? []).filter(
        (paper) => !paper.sourceSessionId || !doomed.has(paper.sourceSessionId),
      ),
      ...(doc.examPaper?.sourceSessionId && doomed.has(doc.examPaper.sourceSessionId)
        ? { examPaper: null }
        : {}),
      schedules: (doc.schedules ?? []).filter(
        (task) => !task.sourceSessionId || !doomed.has(task.sourceSessionId),
      ),
      // If this was the active session, clear the working copy as well; otherwise
      // the deleted session's cards/notes/board would linger at document top level.
      ...(removeWorkingCopy
        ? { ...createEmptySessionStageData(nbId, doc.title), activeSessionId: null, mathBoard: null }
        : {}),
    };
    set({
      ...(isCurrent
        ? { ...resetTransientSessionState(), viewMode: 'hub' as const, chatItems: [], runningSessionId: null }
        : { docUndoStack: [], docRedoStack: [] }),
      doc: next,
    });
    if (!(await api.saveDocument(next))) return;
    for (const id of doomed) {
      void api.clearSessionState(nbId, id).catch(() => get().showToast('会话历史清理失败'));
    }
  },

  launchStageForSession: (stage, reason) => {
    const sid = get().activeSessionId;
    if (isMainlineWithBranches(get().doc, sid)) {
      get().showToast(MAINLINE_TEACHING_STAGE_LOCK_MESSAGE);
      return;
    }
    if (stage === 'exam') {
      // Papers live in the notebook's 试题集; refreshing the exam tool mode
      // must not replace the current teaching stage or create a session.
      void get().updateConfigPartial({ teachingMode: 'exam-mode' });
      get().showToast(
        reason
          ? `试卷统一收入「试题集」：${reason}`
          : '试卷统一收入左侧「试题集」，不占用笔记舞台',
      );
      return;
    }
    if (stage === 'note') {
      get().showToast('Markdown 笔记是手动编辑文件，不会作为 AI 讲解舞台拉起');
      return;
    }
    const nextTab: WorkspaceTab =
      stage === 'mindmap'
        ? 'mindmap'
        : stage === 'slide'
          ? 'slide'
          : stage === 'flashcard'
            ? 'flashcard'
            : stage === 'math'
              ? 'math'
              : 'canvas';
    const nextMode: TeachingMode =
      stage === 'mindmap'
        ? 'mindmap-step'
        : stage === 'slide'
          ? 'slide-step'
          : stage === 'flashcard'
            ? 'flashcard-mode'
            : stage === 'math'
              ? 'math-step'
              : 'canvas-step';

    get().stopSpeaking();
    const previousSession = (get().doc.sessions ?? []).find((s) => s.id === sid);
    if (
      previousSession &&
      previousSession.activeStage !== stage &&
      previousSession.activeStage !== 'none' &&
      stage !== 'none'
    ) {
      // Route AI-driven file switches through the same view-state reset as
      // the manual session-file picker (clear the old file's Step/focus).
      get().switchSessionArtifact(stage);
    }
    if (sid) {
      get().mutateDocument((d) => ({
        ...d,
        ...(stage === 'math' ? { mathBoard: normalizeMathBoard(d.mathBoard ?? createEmptyMathBoard(d.title), d.title) } : {}),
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
      docUndoStack: [],
      docRedoStack: [],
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
              : stage === 'math'
                ? '数学画板'
                : '知识小卡';
      get().showToast(reason ? `AI 已拉起「${label}」：${reason}` : `AI 已拉起「${label}」讲解板块`);
    }
  },

  createBlankCanvasSession: async (customTitle, opts) => {
    flushNoteDraft();
    get().stopSpeaking();
    const targetStage = opts?.stage ?? 'canvas';
    const isSlide = targetStage === 'slide';
    const isMindmap = targetStage === 'mindmap';
    const isNote = targetStage === 'note';
    const id = `sess-${targetStage}-${Date.now().toString(36)}`;
    const now = new Date().toISOString();
    const count = (get().doc.sessions ?? []).length + 1;
    const rawCustomTitle = customTitle?.trim().replace(
      isSlide ? /\.slides$/i : isNote ? /\.md$/i : isMindmap ? /\.mindmap$/i : /\.canvas$/i,
      '',
    ).trim();
    const title =
      rawCustomTitle ||
      (isSlide ? '幻灯片笔记 ' + count : isNote ? `Markdown 笔记 ${count}` : isMindmap ? `思维导图 ${count}` : `自由画布 ${count}`);
    if (get().notebooks.length === 0 || get().doc.id === '__empty__') {
      await get().createNewNotebook(title);
    }
    const baseStage = createEmptySessionStageData(id, title);
    const noteId = `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const noteFileName = `${sanitizeFileBaseName(title, { fallback: '未命名笔记', maxLength: 100 })}.md`;
    const initialNote = isNote
      ? {
          id: noteId,
          fileName: noteFileName,
          markdown: `# ${title.replace(/\.md$/i, '')}\n\n`,
          updatedAt: now,
        }
      : null;
    const initialCards: CanvasCard[] = isSlide || isMindmap || isNote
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
      slideDeck: isSlide ? blankSlideDeck(id, title) : baseStage.slideDeck,
      notes: initialNote ? [initialNote] : [],
      activeNoteId: initialNote?.id ?? null,
    };
    const newSession: StudySession = ensureStageFileRegistry({
      id,
      title,
      teachingMode: isSlide ? 'slide-step' : isNote ? 'general-chat' : isMindmap ? 'mindmap-step' : 'canvas-step',
      activeStage: targetStage,
      messages: [
        {
          id: `m-${Date.now().toString(36)}`,
          role: 'assistant',
          text: isSlide ? '已新建幻灯片笔记「' + title + '」。' : isNote
            ? `已为你新建 Markdown 笔记「**${title}**」。可以在主区域使用完整 Markdown / LaTeX 编辑器，支持分屏预览、工具栏与大纲；笔记文件会出现在本会话的文件列表里。`
            : isMindmap
            ? `已为你新建空白思维导图「**${title}**」。你可以直接添加分支节点、编辑节点说明，也可以展开右侧抽屉让小鲸鱼读取导图并协助扩展。`
            : `已为你新建空白自由画布「**${title}**」。你可以直接添加笔记卡、自由文本、图片或手写推导，也可以展开右侧抽屉随时让小鲸鱼读取画布并协助讲解。`,
          launchedStage: targetStage,
          createdAt: now,
        },
      ],
      stageData,
      updatedAt: now,
    });

    const prevSid = get().activeSessionId;
    const baseDoc = prevSid ? syncWorkingStageIntoSession(get().doc, prevSid) : get().doc;
    const nextDoc: CanvasDocument = {
      ...baseDoc,
      revision: baseDoc.revision + 1,
      paperTheme: opts?.paperTheme ?? baseDoc.paperTheme,
      paperPattern: opts?.paperPattern ?? baseDoc.paperPattern,
      activeSessionId: id,
      cards: stageData.cards,
      edges: stageData.edges,
      mindmap: stageData.mindmap,
      slideDeck: stageData.slideDeck,
      examPaper: stageData.examPaper,
      flashcardDeck: stageData.flashcardDeck,
      notes: stageData.notes,
      activeNoteId: stageData.activeNoteId,
      mathBoard: stageData.mathBoard,
      steps: stageData.steps,
      stepHistories: stageData.stepHistories ?? {},
      stageFiles: newSession.stageData?.stageFiles ?? [],
      stageFileActiveIds: newSession.stageData?.stageFileActiveIds ?? {},
      stageFileActiveNames: newSession.stageData?.stageFileActiveNames ?? {},
      branches: stageData.branches,
      pinTags: stageData.pinTags,
      inkStrokes: [],
      sessions: [newSession, ...(baseDoc.sessions ?? [])],
    };

    set({
      doc: nextDoc,
      viewMode: 'session',
      activeSessionId: id,
      telemetry: sessionTelemetry(get(), nextDoc.id, id),
      activeTab: targetStage,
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
      focusBeats: [],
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
    if (!(await api.saveDocument(nextDoc))) return;
    if (get().doc.id !== nextDoc.id || get().activeSessionId !== nextDoc.activeSessionId) return;
    void get().updateConfigPartial({
      teachingMode: isSlide ? 'slide-step' : isNote ? 'general-chat' : isMindmap ? 'mindmap-step' : 'canvas-step',
      selectiveSkills: [],
    });
    get().showToast(
      isSlide ? '已新建幻灯片笔记「' + title + '」' : isNote
        ? `已新建 Markdown 笔记「${title}」`
        : isMindmap
          ? `已新建思维导图「${title}」`
          : `已新建自由画布「${title}」`,
    );
  },

  createNotesFromPhotos: async ({ title, photos, targetStage, instruction }) => {
    flushNoteDraft();
    if (photos.length === 0) return;
    get().stopSpeaking();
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
    let nextPhotoY = 90;
    const photoCards: CanvasCard[] = photos.map((p, idx) => {
      const aspect = p.width / Math.max(1, p.height);
      const cardW = Math.min(400, Math.max(260, Math.round(280 * Math.min(1.5, aspect))));
      const cardH = Math.min(340, Math.max(180, Math.round(cardW / Math.max(0.55, aspect)) + 52));
      const y = nextPhotoY;
      nextPhotoY += cardH + 36;
      return {
        id: `photo-card-${Date.now().toString(36)}-${idx}`,
        kind: 'image',
        title: photos.length > 1 ? `原始照片 #${idx + 1}` : `原始照片 · ${p.name.replace(/\.[^.]+$/, '')}`,
        x: 80,
        y,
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

    const newSession: StudySession = ensureStageFileRegistry({
      id,
      title: sessionTitle,
      teachingMode,
      activeStage: targetStage,
      messages: [],
      stageData,
      updatedAt: now,
    });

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

    if (get().doc.id !== nbIdForPhotos) return;
    const prevSid = get().activeSessionId;
    const baseDoc = prevSid ? syncWorkingStageIntoSession(get().doc, prevSid) : get().doc;
    const nextDoc: CanvasDocument = {
      ...baseDoc,
      // Native uploads advance the live document once per successfully saved photo.
      revision: baseDoc.revision + savedPhotoSources.length + 1,
      activeSessionId: id,
      cards: stageData.cards,
      edges: stageData.edges,
      mindmap: stageData.mindmap,
      slideDeck: stageData.slideDeck,
      examPaper: stageData.examPaper,
      flashcardDeck: stageData.flashcardDeck,
      notes: stageData.notes,
      activeNoteId: stageData.activeNoteId,
      mathBoard: stageData.mathBoard,
      steps: stageData.steps,
      stepHistories: stageData.stepHistories ?? {},
      stageFiles: newSession.stageData?.stageFiles ?? [],
      stageFileActiveIds: newSession.stageData?.stageFileActiveIds ?? {},
      stageFileActiveNames: newSession.stageData?.stageFileActiveNames ?? {},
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
      telemetry: sessionTelemetry(get(), nextDoc.id, id),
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
      focusBeats: [],
      lessonCompleted: false,
      lessonNextSuggestions: [],
      chatItems: [],
      createModalOpen: false,
    });
    if (!(await api.saveDocument(nextDoc))) return;
    if (get().doc.id !== nextDoc.id || get().activeSessionId !== nextDoc.activeSessionId) return;
    await api.updateRuntimeConfig(nextCfg);
    if (get().doc.id !== nextDoc.id || get().activeSessionId !== nextDoc.activeSessionId) return;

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
});
