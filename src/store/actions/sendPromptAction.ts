/** 教学回合 sendPrompt：附件持久化、RuntimeEvent 流处理与回合收尾。（自 useAcademyStore.ts 原样拆分，动作体保持原逻辑） */
import type {
  CanvasCard,
  CanvasDocument,
  CanvasEdge,
  ChatDrawerItem,
  ComposerAttachment,
  NotebookSource,
  RuntimeEvent,
  SendPromptRetryState,
  SessionViewState,
  StageKind,
  TeachingMode,
  TurnImageInput,
} from '@/types/models';
import { autoLayoutCards, hasCardOverlaps } from '@/utils/canvasLayout';
import { shouldUseSocraticModal } from '@/utils/socratic';
import { isApprovalTimeoutOutcome, normalizeCommandApprovalRequest } from '@/utils/approvalExpiry';
import { normalizeMathBoard } from '@/utils/mathboard/spec';
import { alignNarrationBeatTargets, narrationBeatsFromFocus, stripCompanionTags } from '@/utils/narration';
import { rotateStepHistories } from '@/utils/stepHistories';
import { slideReadiness } from '@/utils/slideReadiness';
import {
  buildLessonCompletionSyncSummary,
  type FlashcardDeckSummary,
  type GradedExamSummary,
  type LabDeliverableSummary,
  type NoteDeliverableSummary,
} from '@/utils/lessonCompletionSync';
import { isStepBranchSession } from '@/utils/sessionBranches';
import { isGraphStepStage } from '@/utils/stepFlow';
import { reconcileStepEditView } from '@/utils/stepEdit';
import { isStageFileKind } from '@/utils/stageFiles';
import {
  buildTurnPayloadFromAttachments,
  isLocalAttachment, prepareTurnAttachmentsForNotebook, saveLocalAttachments,
  type ResolvedTurnAttachments,
} from '@/utils/attachments';
import {
  planRetryContinuation,
  restoreAssistantForRetryContinuation,
  thinkingCheckpoint,
  withRetryHint,
} from '@/utils/retry';
import { createConciergeDeltaBatcher } from '@/utils/conciergeDeltaBatcher';
import {
  applyToolEvent,
  failAssistantMessage,
  finalizeAssistantPendingTools,
  resetAssistantForRetry,
} from '@/utils/messageTimeline';
import * as api from '@/api/kernel';
import { nextLaunches } from '@/api/turnDelivery';
import {
  inferStageFromTool,
  isAbortErrorMessage,
  sessionTurnKey,
  syncWorkingStageIntoSession,
} from '../documentHelpers';
import { pickToolNarration } from '@/utils/narration';
import { createTurnCardMergeState, mergeTurnCards } from '@/utils/turnCardMerge';
import {
  captureSessionViewState,
  deriveSessionViewState,
  patchSessionViewState,
} from '../sessionViewState';
import { stageToTeachingMode } from '@/utils/sessionArtifacts';
import { isMainlineWithBranches } from '@/utils/mainlineHall';
import { mergeNextPrefill, prefillPairPrefix } from '../prefillChat';
import { MAINLINE_TEACHING_STAGE_LOCK_MESSAGE } from '@/utils/mainlineBranchPolicy';
import { automaticTurnBlockMessage } from '@/utils/stepGenerationGate';
import {
  appendTeachingBranchLink,
  buildTeachingBranchSession,
  setTeachingBranchProduction,
  type TeachingBranchCreatedPayload,
} from '@/utils/teachingBranches';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';
import { clearRecovery, newAttemptId, offerTurnRetry, trackTurn, turnReply } from '../turnRecovery';

/** Stage → matching teaching mode, or null for stages that are not selectable teaching modes. */
const teachingModeForStage = (stage: StageKind): TeachingMode | null =>
  stage === 'none' || stage === 'exam' ? null : stageToTeachingMode(stage);

/** `stage_trace_path` highlights exactly one edge (animated); every other edge is cleared. */
const withHighlightedEdge = (edges: CanvasEdge[], edgeId: string): CanvasEdge[] =>
  edges.map((edge) => {
    const active = edge.id === edgeId;
    if (edge.highlighted === active && edge.animated === active) return edge;
    return { ...edge, highlighted: active, animated: active };
  });

export const createSendPromptAction = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  | 'sendPrompt'
> => {
  // A retry can reuse the same assistant row, so its stream needs a distinct owner.
  const streamOwners = new Map<string, symbol>();
  const sendPrompt = async (
    prompt: string,
    isNextStep = false,
    branchStep: number | null = null,
    explicitImages?: TurnImageInput[],
    attachments?: ComposerAttachment[],
    requireStepCommit?: boolean,
    targetSessionId?: string | null,
    retryState?: SendPromptRetryState,
  ): Promise<void> => {
    const guardStepCommit = retryState?.requireStepCommit ?? requireStepCommit === true;
    const { attachments: safeAttachments, reusedSources, droppedCount } =
      prepareTurnAttachmentsForNotebook(retryState ? undefined : attachments, get().doc.sources);
    if (droppedCount > 0) {
      get().showToast('已忽略不属于当前笔记本的引用资料');
    }
    const resolved: ResolvedTurnAttachments = retryState
      ? {
          displayText: '',
          modelPrompt: retryState.preparedPrompt,
          images: [],
          previews: [],
          fileAttachments: [],
        }
      : buildTurnPayloadFromAttachments(prompt, safeAttachments);
    const allImages: TurnImageInput[] = retryState
      ? retryState.images
      : [...(explicitImages ?? []), ...resolved.images];
    let trimmed = retryState ? retryState.preparedPrompt : resolved.modelPrompt.trim();
    if (!retryState && !trimmed && allImages.length === 0) return;

    const originSessionId = retryState
      ? retryState.sessionId
      : targetSessionId ?? get().activeSessionId;
    const originNotebookId = retryState ? retryState.notebookId : get().doc.id;
    const startedInStep = get().stepMode && get().activeSessionId === originSessionId;
    const exitVersionAtStart = get().stepExitVersion;
    const requestedOriginSession =
      get().doc.id === originNotebookId
        ? (get().doc.sessions ?? []).find((session) => session.id === originSessionId)
        : undefined;
    const automaticBranchBlock = (isNextStep || guardStepCommit) &&
      get().doc.id === originNotebookId && isMainlineWithBranches(get().doc, originSessionId)
      ? MAINLINE_TEACHING_STAGE_LOCK_MESSAGE
      : automaticTurnBlockMessage({
          session: requestedOriginSession,
          isNextStep,
          requireStepCommit: guardStepCommit,
        });
    if (automaticBranchBlock) {
      // Last frontend barrier before any message, upload or IPC mutation.
      // Free-form branch questions and production (`isNextStep=false`,
      // `requireStepCommit=false`) remain allowed.
      get().showToast(automaticBranchBlock);
      if (retryState?.requireStepCommit || (get().autoCompleteSteps && get().activeSessionId === originSessionId)) {
        get().setAutoCompleteSteps(false, { silent: true });
      }
      return;
    }
    const originCardsOf = (state: AcademyStore): CanvasCard[] => {
      if (!originSessionId || state.doc.id !== originNotebookId) return [];
      if (state.activeSessionId === originSessionId) return state.doc.cards ?? [];
      return (
        (state.doc.sessions ?? []).find((session) => session.id === originSessionId)?.stageData?.cards ??
        []
      );
    };
    // Snapshot live note cards before the turn starts. AI snapshots are merged
    // against this baseline so cards the learner creates/edits meanwhile survive.
    const turnStartCards = originCardsOf(get());
    const turnStartCardIds = new Set(turnStartCards.map((card) => card.id));
    const turnAiCardIds = new Set<string>();
    const turnCardMerge = createTurnCardMergeState(turnStartCards);
    const clearedStepView = {
      stepMode: false,
      activeStepIndex: 0,
      focusTargetCardId: null,
      focusPose: 'idle' as const,
      focusBubble: null,
      lessonCompleted: false,
      lessonNextSuggestions: [] as string[],
    };
    const mergeOriginCards = (
      incoming: readonly CanvasCard[],
      state: AcademyStore,
      incomingActiveIds: Record<string, string | undefined> | null | undefined,
    ): CanvasCard[] => {
      // A same-type file switch loads a different cards/edges payload. Never
      // backfill the old active file's cards into that target; the Rust
      // persist path applies the same file-id guard.
      const originSession = originSessionId
        ? (state.doc.sessions ?? []).find((session) => session.id === originSessionId)
        : null;
      const stage = originSession?.activeStage;
      if (stage && isStageFileKind(stage)) {
        const currentFileId =
          state.activeSessionId === originSessionId
            ? state.doc.stageFileActiveIds?.[stage]
            : originSession?.stageData?.stageFileActiveIds?.[stage];
        const incomingFileId = incomingActiveIds?.[stage];
        if (currentFileId && incomingFileId && currentFileId !== incomingFileId) return [...incoming];
      }
      return mergeTurnCards(incoming, originCardsOf(state), turnCardMerge);
    };
    const turnKey = sessionTurnKey(originNotebookId, originSessionId);
    // Fast double-submit guard before any attachment upload/turn state mutation.
    // A retry is only offered after its turn cleared; a speculative prefetch is not
    // in `runningTurns` and therefore never blocks the real next turn.
    if (get().runningTurns[turnKey]) {
      return;
    }
    const uploadReserved = !retryState
      && safeAttachments.some(isLocalAttachment);
    if (uploadReserved) {
      // Reserve the turn before awaiting Vault uploads. The placeholder
      // conversation is only appended after uploads; the runningTurns key is
      // enough to make a second click return instead of uploading twice.
      set((s) => ({
        runningTurns: { ...s.runningTurns, [turnKey]: true },
      }));
    }

    // Persist newly uploaded attachments (photos, images, PDFs, Office docs, Markdown, code)
    // into Vault & `doc.sources`; skip re-uploading attachments reused from existing `doc.sources`!
    if (!retryState && safeAttachments.length > 0) {
      let newlySaved: NotebookSource[] = [];
      try {
        if (uploadReserved) newlySaved = await saveLocalAttachments(originNotebookId, safeAttachments);
      } catch (e) {
        if (uploadReserved) {
          set((s) => {
            const nextRunning = { ...s.runningTurns };
            delete nextRunning[turnKey];
            return { runningTurns: nextRunning };
          });
        }
        get().showToast(`附件上传失败，未发送本轮：${String(e)}`);
        return;
      }
      if (newlySaved.length > 0) {
        set((s) => {
          if (s.doc.id !== originNotebookId) return {};
          return {
            doc: {
              ...s.doc,
              revision: s.doc.revision + newlySaved.length,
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
    if (get().doc.id !== originNotebookId || (originSessionId && !get().doc.sessions.some(session => session.id === originSessionId))) {
      if (uploadReserved) set(state => {
        const runningTurns = { ...state.runningTurns };
        delete runningTurns[turnKey];
        return { runningTurns };
      });
      return;
    }
    const originSessionTitle =
      (get().doc.sessions ?? []).find((s) => s.id === originSessionId)?.title ?? '学习会话';
    const isViewingOrigin = (s: AcademyStore) =>
      s.doc.id === originNotebookId && s.activeSessionId === originSessionId;

    // Undo safety policy: any AI-origin document change is an undo boundary. History is
    // cleared (both stacks) so Ctrl+Z can never replay a pre-AI whole-document snapshot
    // and silently delete the teacher's cards / notes / math construction. Only stacks
    // that belong to the same notebook are touched.
    const clearUndoForOrigin = (s: AcademyStore) =>
      s.doc.id === originNotebookId ? { docUndoStack: [], docRedoStack: [] } : {};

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

    const reply = turnReply();
    const patchOriginMessages = (
      s: AcademyStore,
      fn: (msgs: ChatDrawerItem[]) => ChatDrawerItem[],
    ): Pick<AcademyStore, 'chatItems' | 'doc'> => {
      const sameNb = s.doc.id === originNotebookId;
      const viewing = isViewingOrigin(s);
      const nextChatItems = viewing ? reply.update(s.chatItems, fn) : s.chatItems;
      if (!sameNb || !originSessionId) {
        if (!sameNb) reply.update(undefined, fn);
        return { chatItems: nextChatItems, doc: s.doc };
      }
      const nextSessions = (s.doc.sessions ?? []).map((sess) => {
        if (sess.id !== originSessionId) return sess;
        return {
          ...sess,
          messages: viewing ? nextChatItems : reply.update(sess.messages, fn),
          updatedAt: new Date().toISOString(),
        };
      });
      return {
        chatItems: nextChatItems,
        doc: { ...s.doc, sessions: nextSessions },
      };
    };

    /**
     * Clear persisted pending-question/approval/handover gates that belong to the
     * finishing or newly-started turn. Without this a background-ended request
     * could reappear after returning from Hub or a cold restart. `keepHandover`
     * retains an unanswered handover box produced by this turn (turn-finished with
     * handover), while still clearing pending AskUser/approval gates.
     */
    const clearPersistedTurnGates = (keepHandover: boolean) => {
      if (!originSessionId) return;
      const st = get();
      if (st.doc.id !== originNotebookId) return;
      const patch = keepHandover
        ? {
            ...(st.activeSessionId === originSessionId ? captureSessionViewState(st) : {}),
            pendingQuestion: null,
            pendingApproval: null,
          }
        : {
            pendingQuestion: null,
            pendingApproval: null,
            handoverActive: false,
            handoverTitle: null,
            handoverQuestions: [],
            socraticModalOpen: false,
          };
      set({ doc: patchSessionViewState(st.doc, originSessionId, patch) });
    };

    const userItem: ChatDrawerItem = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: resolved.displayText || trimmed,
      branchLabel: branchStep ? `Step ${branchStep}.1` : undefined,
      attachments: resolved.previews.length > 0 ? resolved.previews : undefined,
      createdAt: new Date().toISOString(),
    };
    const assistantId = retryState ? retryState.assistantId : `a-${Date.now() + 1}`;
    const recovery: SendPromptRetryState = {
      attemptId: newAttemptId(),
      notebookId: originNotebookId, sessionId: originSessionId, assistantId,
      userMessageId: retryState?.userMessageId ?? userItem.id,
      preparedPrompt: trimmed, isNextStep, branchStep, images: allImages,
      requireStepCommit: guardStepCommit,
      initialStepCount: isViewingOrigin(get()) ? get().doc.steps?.length ?? 0
        : requestedOriginSession?.stageData?.steps?.length ?? 0,
    };
    const assistantPlaceholder: ChatDrawerItem = {
      id: assistantId,
      role: 'assistant',
      text: '',
      reasoning: '',
      timeline: [],
      turnRecovery: api.isTauriRuntime() ? recovery : undefined,
      branchLabel: branchStep ? `Step ${branchStep}.1` : undefined,
      createdAt: new Date().toISOString(),
    };

    const retryOriginMessages = (() => {
      const s = get();
      if (originSessionId) {
        const stored = (s.doc.sessions ?? []).find((sess) => sess.id === originSessionId)?.messages;
        if (stored) return stored;
      }
      return isViewingOrigin(s) ? s.chatItems : [];
    })();
    const retryPlan = retryState
      ? planRetryContinuation(
          retryOriginMessages.find((it) => it.id === assistantId),
          retryState.failureWarning,
        )
      : null;
    recovery.thinkingCheckpoint = thinkingCheckpoint(get().config, retryState, retryPlan);

    // Keep the prepared pair durable while Next is starting or streaming.
    // Only a matching committed Step replaces it with the foreground turn.
    const preparedPrefix = isViewingOrigin(get()) && isNextStep && !branchStep && !allImages.length
      ? prefillPairPrefix(get()) : null;
    const consumePrepared = (rows: ChatDrawerItem[]) =>
      preparedPrefix ? mergeNextPrefill(rows, assistantId, preparedPrefix) : rows;

    const beginTurn = () =>
      set((s) => {
        // A retry can be clicked from Hub / another session in the same notebook. Keep
        // the turn flags scoped by turnKey and only touch global "currently viewing"
        // fields when the origin session is actually on screen (always true on first send).
        const viewing = isViewingOrigin(s);
        return {
          ...(s.prefillChat?.job.turnKey === turnKey ? { prefillChat: null } : {}),
          runningTurns: { ...s.runningTurns, [turnKey]: true },
          thinkingTurns: { ...s.thinkingTurns, [turnKey]: true },
          streamingMsgByTurn: { ...s.streamingMsgByTurn, [turnKey]: assistantId },
          // Reset per-turn bubble tracker so the new step's narration is NEVER blocked by Step N-1's bubble!
          focusBubbleByTurn: { ...s.focusBubbleByTurn, [turnKey]: null },
          ...clearUndoForOrigin(s),
          ...(viewing
            ? {
                isRunning: true,
                runningSessionId: originSessionId,
                isThinking: true,
                streamingAssistantId: assistantId,
                focusPose: 'thinking' as const,
                focusBeats: [],
                // Keep previous narration smoothly until the new step's `stage_point_and_say` arrives so captions never flash/disappear!
                focusBubble: s.stepMode ? s.focusBubble : null,
                handoverActive: false,
                handoverTitle: null,
                handoverQuestions: [],
                socraticModalOpen: false,
                lessonCompleted: false,
                lessonNarrationPending: false,
                lessonNextSuggestions: [],
                activeBranchStep: branchStep,
              }
            : {}),
          ...patchOriginMessages(s, (msgs) => {
            if (!retryPlan) {
              return [...clearRecovery(msgs), userItem, assistantPlaceholder];
            }
            const base = retryPlan.continuation ? msgs : resetAssistantForRetry(msgs, assistantId);
            const resumed = restoreAssistantForRetryContinuation(base, assistantId, retryPlan);
            return resumed.map(row => row.id === assistantId ? { ...row, turnRecovery: recovery } : row);
          }),
        };
      });

    // A new turn answers/replaces any previous handover or pending gate on this session.
    clearPersistedTurnGates(false);
    const owner = Symbol();
    if (api.isTauriRuntime()) streamOwners.set(turnKey, owner);
    const ownsStream = () => streamOwners.get(turnKey) === owner;
    if (get().retryPrompt?.chat?.turnKey === turnKey) get().clearRetry();
    beginTurn();

    // Persist user message immediately so background persistence stays in sync if user navigates away
    const userSaved = api.saveDocument(get().doc);

    if (!api.isTauriRuntime()) {
      // Clean preview simulation when running in pure Vite browser outside Tauri
      await new Promise((r) => setTimeout(r, 650));
      let simStage: StageKind | undefined;
      if (/导图|思维导图|mindmap|梳理/i.test(trimmed)) simStage = 'mindmap';
      else if (/slide|幻灯片|ppt|分镜/i.test(trimmed)) simStage = 'slide';
      else if (/数学画板|mathboard|作图|几何画板/i.test(trimmed)) simStage = 'math';
      else if (/画布|推导|公式|一步步|canvas/i.test(trimmed)) simStage = 'canvas';

      const stageBlocked = isMainlineWithBranches(get().doc, originSessionId);
      if (stageBlocked) simStage = undefined;
      const replyText = stageBlocked ? MAINLINE_TEACHING_STAGE_LOCK_MESSAGE
        : simStage === 'slide' ? '已打开幻灯片。请在桌面端或 Android 端连接模型，整套页面和 Step 讲稿生成完毕后将从第一页开讲。'
        : simStage
        ? `好的！针对你的问题，我按需为你拉起了**${
            simStage === 'canvas' ? '自由画布' : simStage === 'mindmap' ? '思维导图' : '数学画板'
          }**单一讲解板块（不会一次性堆叠其他未请求的板块）。在桌面端或 Android 端接入 DeepSeek / opencode-go 后，我会在此板块里逐步为你推演！`
        : '收到！我们可以在当前对话里先梳理清楚思路；如果你希望我用**自由画布**、**思维导图**、**数学画板**或 **Slide** 中的某一种方式带你一步步可视化讲解，随时告诉我，我会在对话中按需拉起对应的单一板块！';

      if (simStage && isViewingOrigin(get())) {
        get().launchStageForSession(simStage, '根据当前对话需求按需拉起');
      }

      set((s) => {
        const patched = patchOriginMessages(s, (msgs) =>
          msgs.map((it) =>
            it.id === assistantId
              ? {
                  ...it,
                  reasoning: stageBlocked ? undefined : '分析用户提问意图 → 决定是否按需拉起单一讲解板块（严禁一次生成多种板块）。',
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
    // SSE chunks arrive much faster than a display frame. Coalesce all text and
    // reasoning deltas into at most one store projection per animation frame;
    // every non-delta event and turn end flushes immediately to keep ordering.
    const deltas = createConciergeDeltaBatcher((update, lastKind) => {
      if (!ownsStream()) return;
      if (get().streamingMsgByTurn[turnKey] !== assistantId) return;
      const thinking = lastKind === 'reasoning';
      set((s) => ({
        ...patchOriginMessages(s, update),
        thinkingTurns: { ...s.thinkingTurns, [turnKey]: thinking },
        ...(isViewingOrigin(s)
          ? {
              isThinking: thinking,
              focusPose: thinking ? 'thinking' as const
                : s.focusPose === 'thinking' ? 'explaining' as const : s.focusPose,
            }
          : {}),
      }));
    }, assistantId);
    const finalizeThinkingIfNeeded = () => {
      if (thinkingStartedAt !== null) {
        const durationSec = Math.max(1, Math.round((Date.now() - thinkingStartedAt) / 1000));
        thinkingStartedAt = null;
        set((s) =>
          patchOriginMessages(s, (msgs) =>
            msgs.map((it) =>
              it.id === assistantId ? { ...it, thinkingDurationSec: durationSec } : it,
            ),
          ),
        );
      }
    };

    let turnFailed = false;
    // Track Hub overview fields from turn start so concurrent System/Academic
    // Concierge updates cannot be rolled back by a stale teaching-turn snapshot.
    const snapshotOverviewBaseline = (d: CanvasDocument) => ({
      title: d.title,
      topicsSig: JSON.stringify(d.topics ?? []),
      teachingRequirements: d.teachingRequirements ?? null,
      focusLessonsSig: JSON.stringify(d.focusLessons ?? []),
      schedulesSig: JSON.stringify(d.schedules ?? []),
    });
    const turnOverviewBase = snapshotOverviewBaseline(get().doc);
    const mergeTurnOverviewFields = (liveDoc: CanvasDocument, incoming: CanvasDocument) => {
      const nextTopicsSig = JSON.stringify(incoming.topics ?? []);
      const nextFocusSig = JSON.stringify(incoming.focusLessons ?? []);
      const nextSchedSig = JSON.stringify(incoming.schedules ?? []);
      const nextTeachingReq = incoming.teachingRequirements ?? null;
      const titleChanged = Boolean(incoming.title) && incoming.title !== turnOverviewBase.title;
      const topicsChanged = nextTopicsSig !== turnOverviewBase.topicsSig;
      const focusChanged = nextFocusSig !== turnOverviewBase.focusLessonsSig;
      const schedChanged = nextSchedSig !== turnOverviewBase.schedulesSig;
      const reqChanged = nextTeachingReq !== turnOverviewBase.teachingRequirements;
      if (titleChanged) turnOverviewBase.title = incoming.title;
      if (topicsChanged) turnOverviewBase.topicsSig = nextTopicsSig;
      if (focusChanged) turnOverviewBase.focusLessonsSig = nextFocusSig;
      if (schedChanged) turnOverviewBase.schedulesSig = nextSchedSig;
      if (reqChanged) turnOverviewBase.teachingRequirements = nextTeachingReq;
      return {
        title: titleChanged ? incoming.title : liveDoc.title,
        topics: topicsChanged ? (incoming.topics ?? liveDoc.topics) : liveDoc.topics,
        teachingRequirements: reqChanged ? nextTeachingReq : (liveDoc.teachingRequirements ?? null),
        focusLessons: focusChanged ? (incoming.focusLessons ?? liveDoc.focusLessons) : liveDoc.focusLessons,
        schedules: schedChanged ? (incoming.schedules ?? liveDoc.schedules) : liveDoc.schedules,
      };
    };

    // Track non-Step learning deliverables produced during this turn so Lab,
    // Slide, Note, Flashcard deck creation, and AI Exam grading all trigger a
    // System Concierge Hub overview refresh at turn end.
    let overviewUpdatedInTurn = false;
    const publishedLabs = new Map<string, LabDeliverableSummary>();
    let lastTouchedLabId: string | null = null;
    const publishedNotes: NoteDeliverableSummary[] = [];
    let publishedFlashcardDeck: FlashcardDeckSummary | null = null;
    const gradedExams: GradedExamSummary[] = [];
    const recordLabDeliverable = (
      labId: string,
      title: string | null | undefined,
      action: 'created' | 'updated',
    ) => {
      if (!labId) return;
      const existing = publishedLabs.get(labId);
      publishedLabs.set(labId, {
        labId,
        title: title?.trim() || existing?.title || null,
        action: existing?.action === 'created' ? 'created' : action,
        testPassed: existing?.testPassed ?? null,
      });
      lastTouchedLabId = labId;
    };

    // CanvasMutated arrives before ToolFinished. Remember the specific published file,
    // but don't enter playback during tool calls or visual self-correction.
    let lastMutationSlideFile: string | undefined;
    let publishedSlideFile: string | undefined;
    const originSlides = () => {
      const state = get();
      if (state.doc.id !== originNotebookId) return;
      const session = state.doc.sessions?.find(s => s.id === originSessionId);
      if (session?.activeStage !== 'slide' || isStepBranchSession(session)) return;
      return isViewingOrigin(state) ? state.doc : session.stageData;
    };
    const saveProgress = () => {
      if (originSessionId && get().doc.id === originNotebookId && ownsStream()) void api.saveDocument(get().doc);
    };
    const progress = trackTurn(turnKey, deltas.flush, () => reply.save(recovery), () => {
      set(state => patchOriginMessages(state, messages =>
        clearRecovery(finalizeAssistantPendingTools(messages, assistantId), assistantId)));
      if (get().doc.id === originNotebookId) saveProgress();
      else reply.save(recovery, true);
      streamOwners.delete(turnKey);
    });

    // Production status is a property of the branch's latest real turn, not
    // just the first auto-started run. Manual "继续下一步"/retries and later
    // edits must reconcile a stale error (or a completion invalidated by error).
    const markTeachingBranchStatus = (
      production: NonNullable<SessionViewState['branchProduction']>,
    ) => {
      if (!originSessionId) return;
      set((s) => {
        if (s.doc.id !== originNotebookId) return {};
        const branch = (s.doc.sessions ?? []).find((session) => session.id === originSessionId);
        if (
          branch?.viewState?.branchKind !== 'teaching-task' ||
          branch.viewState.branchProduction === production
        ) {
          return {};
        }
        return { doc: setTeachingBranchProduction(s.doc, originSessionId, production) };
      });
    };

    // A channel error may also reject the IPC. Settle this attempt exactly once.
    const finishFailedTurn = (message: string) => {
      if (turnFailed) return;
      turnFailed = true;
      progress.dispose();
      deltas.flush();
      finalizeThinkingIfNeeded();
      const aborted = isAbortErrorMessage(message);
      set((s) => ({
        ...patchOriginMessages(s, msgs => aborted
          ? clearRecovery(finalizeAssistantPendingTools(msgs, assistantId), assistantId)
          : failAssistantMessage(msgs, assistantId, message)),
        ...clearTurnFlags(s),
        ...clearUndoForOrigin(s),
        ...(isViewingOrigin(s) ? {
          isRunning: false,
          isThinking: false,
          streamingAssistantId: null,
          pendingApproval: null,
          pendingQuestion: null,
          socraticModalOpen: false,
          ...(isNextStep ? {
            autoAdvanceStep: false, autoAdvanceCountdownSec: null, autoAdvanceNarrationPage: null,
          } : {}),
          ...(aborted ? {} : { focusPose: 'caution' as const, focusBubble: message }),
        } : {}),
      }));
      clearPersistedTurnGates(false);
      markTeachingBranchStatus('error');
      if (!aborted) {
        get().showToast(withRetryHint(message));
        offerTurnRetry(get, { ...recovery, failureWarning: message });
      }
      if (get().doc.id === originNotebookId) saveProgress();
      else reply.save(recovery, aborted);
    };

    const labTests = new Map<string, AbortController>();
    try {
      const claim = nextLaunches.reserve(turnKey);
      let saved: boolean;
      try {
        if (isNextStep) {
          [saved] = await Promise.all([userSaved, api.flushDocumentSaves(), api.flushRuntimeConfig()]);
        } else {
          [saved] = await Promise.all([userSaved, api.flushDocumentSaves()]);
        }
      } catch (error) {
        if (!claim()) return;
        throw error;
      }
      if (!claim() || !ownsStream() || get().streamingMsgByTurn[turnKey] !== assistantId) return;
      if (!saved) throw new Error('消息保存失败，未启动本轮，请重试');
      markTeachingBranchStatus('running');
      await api.runAgentTurn(
        trimmed,
        isNextStep,
        branchStep,
        (ev: RuntimeEvent) => {
          if (!ownsStream()) return;
          if (ev.type === 'lab-test-closed') {
            labTests.get(ev.requestId)?.abort();
            return;
          }
          if (turnFailed && ev.type !== 'turn-finished') return;
          if (ev.type === 'text-delta' || ev.type === 'reasoning-delta' ||
              ev.type === 'tool-preparing' || ev.type === 'tool-started' || ev.type === 'tool-finished') progress.schedule();
          if (ev.type !== 'reasoning-delta' && ev.type !== 'text-delta') {
            deltas.flush();
          }
          switch (ev.type) {
          case 'thinking-started':
            if (get().streamingMsgByTurn[turnKey] !== assistantId) return;
            if (thinkingStartedAt === null) thinkingStartedAt = Date.now();
            set((s) => ({
              thinkingTurns: { ...s.thinkingTurns, [turnKey]: true },
              ...(isViewingOrigin(s) ? { isThinking: true, focusPose: 'thinking' } : {}),
            }));
            break;
          case 'reasoning-delta':
            if (thinkingStartedAt === null) thinkingStartedAt = Date.now();
            deltas.push('reasoning', ev.delta);
            break;
          case 'text-delta':
            finalizeThinkingIfNeeded();
            deltas.push('text', ev.delta);
            break;
          case 'tool-preparing':
          case 'tool-started': {
            finalizeThinkingIfNeeded();
            set(state => ({
              ...patchOriginMessages(state, rows => applyToolEvent(rows, assistantId, ev, 't-')),
              thinkingTurns: { ...state.thinkingTurns, [turnKey]: false },
              ...(isViewingOrigin(state) ? { isThinking: false, focusPose: 'writing' as const } : {}),
            }));
            break;
          }
          case 'tool-finished':
            set(s => patchOriginMessages(s, msgs => applyToolEvent(msgs, assistantId, ev, 't-')));
            if (isApprovalTimeoutOutcome(ev.outcome)) {
              const pending = get().pendingApproval;
              if (pending) get().expireCommandApproval(pending.requestId);
            }
            // Track completion/deliverable tools across ALL sessions (including
            // Lab creation/patching inside a mainline session with branches).
            if (!ev.outcome.isError && get().doc.id === originNotebookId) {
              const tName = ev.outcome.toolName;
              const tContent = ev.outcome.content ?? '';
              if (tName === 'notebook_update_overview') {
                overviewUpdatedInTurn = true;
              } else if (tName === 'lab_upsert' || tName === 'lab_patch') {
                try {
                  const parsed = JSON.parse(tContent) as { labId?: string; title?: string };
                  if (parsed?.labId) {
                    recordLabDeliverable(
                      parsed.labId,
                      parsed.title,
                      tName === 'lab_upsert' ? 'created' : 'updated',
                    );
                  }
                } catch {
                  // Fallback: open-lab / lab-updated ui-effect also records the lab.
                }
              } else if (tName === 'lab_run_tests' && lastTouchedLabId) {
                try {
                  const parsed = JSON.parse(tContent) as { ok?: boolean };
                  const entry = publishedLabs.get(lastTouchedLabId);
                  if (entry && typeof parsed?.ok === 'boolean') {
                    publishedLabs.set(lastTouchedLabId, { ...entry, testPassed: parsed.ok });
                  }
                } catch {
                  // ignore non-JSON test report
                }
              } else if (tName === 'markdown_note_upsert') {
                const match = tContent.match(/《([^》]+)》/);
                const liveState = get();
                const activeSess = (liveState.doc.sessions ?? []).find((s) => s.id === originSessionId);
                const notesList = isViewingOrigin(liveState)
                  ? liveState.doc.notes ?? []
                  : activeSess?.stageData?.notes ?? [];
                const activeNoteId = isViewingOrigin(liveState)
                  ? liveState.doc.activeNoteId
                  : activeSess?.stageData?.activeNoteId;
                const fallbackTitle = notesList.find((n) => n.id === activeNoteId)?.fileName ?? null;
                publishedNotes.push({
                  title: match?.[1] ?? fallbackTitle,
                  updated: tContent.includes('已更新'),
                });
              } else if (tName === 'flashcard_create_deck') {
                const liveState = get();
                const activeSess = (liveState.doc.sessions ?? []).find((s) => s.id === originSessionId);
                const deck = isViewingOrigin(liveState)
                  ? liveState.doc.flashcardDeck
                  : activeSess?.stageData?.flashcardDeck;
                const titleMatch = tContent.match(/《([^》]+)》/);
                const countMatch = tContent.match(/共\s*(\d+)\s*张/);
                publishedFlashcardDeck = {
                  title: deck?.title ?? titleMatch?.[1] ?? null,
                  cardCount: deck?.cards?.length ?? (countMatch ? Number(countMatch[1]) : null),
                };
              } else if (tName === 'exam_grade_submission') {
                const titleMatch = tContent.match(/《([^》]+)》/);
                const scoreMatch = tContent.match(/最终得分[：:]\s*([0-9.]+)\s*\/\s*([0-9.]+)/);
                gradedExams.push({
                  title: titleMatch?.[1] ?? null,
                  totalScore: scoreMatch ? Number(scoreMatch[1]) : null,
                  maxScore: scoreMatch ? Number(scoreMatch[2]) : null,
                });
              }
            }
            // Only a successfully executed stage tool may infer or open an
            // artifact. Failed calls (for example mindmap_upsert_node while
            // still in CanvasStep) must not fabricate a file entry or switch
            // the active file. Failed writes are retried through open_teaching_stage.
            if (!ev.outcome.isError && get().doc.id === originNotebookId && !isMainlineWithBranches(get().doc, originSessionId)) {
              if (ev.outcome.toolName === 'slide_create_deck' || ev.outcome.toolName === 'slide_prepare_steps') {
                publishedSlideFile = lastMutationSlideFile;
              }
              const inferred = inferStageFromTool(ev.outcome.toolName);
              if (inferred) {
                const inferredMode = teachingModeForStage(inferred);
                if (isViewingOrigin(get())) {
                  const sess = (get().doc.sessions ?? []).find((s) => s.id === originSessionId);
                  if (!sess || sess.activeStage === 'none') {
                    get().launchStageForSession(inferred);
                  }
                } else if (get().doc.id === originNotebookId && originSessionId) {
                  // Background turn: keep activeStage AND teachingMode in lockstep on the
                  // origin session so the later full-doc save cannot overwrite the backend's
                  // persisted launched mode and leave the session with the wrong tools/skill.
                  set((s) => ({
                    ...clearUndoForOrigin(s),
                    doc: {
                      ...s.doc,
                      sessions: (s.doc.sessions ?? []).map((sess) => {
                        if (sess.id !== originSessionId) return sess;
                        if (sess.activeStage === 'none') {
                          return {
                            ...sess,
                            activeStage: inferred,
                            ...(inferredMode ? { teachingMode: inferredMode } : {}),
                          };
                        }
                        if (
                          sess.activeStage === inferred &&
                          inferredMode &&
                          sess.teachingMode !== inferredMode
                        ) {
                          return { ...sess, teachingMode: inferredMode };
                        }
                        return sess;
                      }),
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
            }
            break;
          case 'ui-effect': {
            const eff = ev.effect;
            // Late events can arrive after the first delegation or a view switch.
            // Keep notebook-wide updates (including exams) separate from stage data.
            if (get().doc.id === originNotebookId && isMainlineWithBranches(get().doc, originSessionId)) {
              if (eff.kind === 'canvas-mutated') {
                const incoming = eff.document;
                set(s => {
                  const overview = mergeTurnOverviewFields(s.doc, incoming);
                  return {
                    notebooks: s.notebooks.map(n => n.id === originNotebookId ? { ...n, title: overview.title || n.title } : n),
                    doc: {
                      ...s.doc,
                      ...overview,
                      revision: Math.max(s.doc.revision, incoming.revision),
                      examPapers: incoming.examPapers ?? s.doc.examPapers,
                    },
                  };
                });
                break;
              }
              if (eff.kind !== 'teaching-branch-created' && eff.kind !== 'open-lab' && eff.kind !== 'lab-updated') break;
            }
            if (eff.kind === 'teaching-branch-created') {
              const payload: TeachingBranchCreatedPayload = eff;
              if (originSessionId) {
                const parentAtReceipt = (get().doc.sessions ?? []).find(
                  (session) => session.id === originSessionId,
                );
                // Only a mainline can delegate; never materialize a nested branch.
                if (parentAtReceipt && !parentAtReceipt.viewState?.branchParentSessionId) {
                  set((s) => {
                    if (s.doc.id !== originNotebookId || !originSessionId) return {};
                    const link = {
                      sessionId: payload.sessionId,
                      title: payload.title,
                      task: payload.task,
                    };
                    let nextDoc = appendTeachingBranchLink(s.doc, originSessionId, assistantId, link);
                    if (!(nextDoc.sessions ?? []).some((session) => session.id === payload.sessionId)) {
                      const branch = buildTeachingBranchSession(payload, originSessionId, assistantId);
                      nextDoc = {
                        ...nextDoc,
                        revision: nextDoc.revision + 1,
                        sessions: [...(nextDoc.sessions ?? []), branch],
                      };
                    }
                    return {
                      doc: nextDoc,
                      // A mainline view that just acquired its first branch
                      // becomes the overview in place; background branch runs
                      // target a child and never trigger this branch of code.
                      ...(s.activeSessionId === originSessionId ? { mainlineHallOpen: true } : {}),
                    };
                  });
                }
              }
            } else if (eff.kind === 'canvas-mutated') {
              lastMutationSlideFile = eff.document.stageFileActiveIds?.slide ?? eff.document.slideDeck.id;
              const incomingCards = hasCardOverlaps(eff.document.cards)
                ? autoLayoutCards(eff.document.cards, eff.document.edges)
                : eff.document.cards;
              for (const card of incomingCards) {
                if (!turnStartCardIds.has(card.id)) turnAiCardIds.add(card.id);
              }
              set((s) => {
                if (s.doc.id !== originNotebookId) return {};
                const overview = mergeTurnOverviewFields(s.doc, eff.document);
                const updatedTitle = overview.title || s.doc.title;
                const originSessionNow = (s.doc.sessions ?? []).find(
                  (session) => session.id === originSessionId,
                );
                const originStageNow = originSessionNow?.activeStage;
                const currentFileId =
                  originStageNow && isStageFileKind(originStageNow)
                    ? s.activeSessionId === originSessionId
                      ? s.doc.stageFileActiveIds?.[originStageNow]
                      : originSessionNow?.stageData?.stageFileActiveIds?.[originStageNow]
                    : undefined;
                const incomingFileId =
                  originStageNow && isStageFileKind(originStageNow)
                    ? eff.document.stageFileActiveIds?.[originStageNow]
                    : undefined;
                const fileSwitched = Boolean(
                  currentFileId && incomingFileId && currentFileId !== incomingFileId,
                );
                const mergedCards = fileSwitched
                  ? incomingCards
                  : mergeOriginCards(incomingCards, s, eff.document.stageFileActiveIds);
                if (s.activeSessionId === originSessionId) {
                  const stepsChanged =
                    fileSwitched ||
                    s.doc.steps.length !== eff.document.steps.length ||
                    s.doc.steps.some((step, index) => {
                      const next = eff.document.steps[index];
                      return (
                        !next ||
                        next.createdAt !== step.createdAt ||
                        next.summary !== step.summary ||
                        (next.slideFrameId && (next.slideFrameId !== step.slideFrameId ||
                          next.focus.bubble !== step.focus.bubble || next.focus.targetCardId !== step.focus.targetCardId)) ||
                        next.stepIndex !== step.stepIndex
                      );
                    });
                  const stepPatch = stepsChanged
                    ? fileSwitched
                      ? clearedStepView
                      : reconcileStepEditView(s.doc.steps, eff.document.steps, {
                          stepMode: s.stepMode,
                          activeStepIndex: s.activeStepIndex,
                          focusTargetCardId: s.focusTargetCardId,
                          focusPose: s.focusPose,
                          focusBubble: s.focusBubble,
                          lessonCompleted: s.lessonCompleted,
                          lessonNextSuggestions: s.lessonNextSuggestions,
                        })
                    : null;
                  const syncedDoc = syncWorkingStageIntoSession(
                    {
                      ...s.doc,
                      title: updatedTitle,
                      revision: Math.max(s.doc.revision, eff.document.revision),
                      cards: mergedCards,
                      edges: eff.document.edges,
                      mindmap: eff.document.mindmap,
                      slideDeck: eff.document.slideDeck,
                      examPaper: null,
                      examPapers: eff.document.examPapers ?? s.doc.examPapers ?? [],
                      flashcardDeck: eff.document.flashcardDeck ?? s.doc.flashcardDeck,
                      notes: eff.document.notes ?? s.doc.notes ?? [],
                      activeNoteId: eff.document.activeNoteId ?? s.doc.activeNoteId ?? null,
                      mathBoard: normalizeMathBoard(
                        eff.document.mathBoard ?? s.doc.mathBoard,
                        eff.document.title || s.doc.title,
                      ),
                      steps: eff.document.steps,
                      stepHistories: eff.document.stepHistories ?? s.doc.stepHistories ?? {},
                      stageFiles: eff.document.stageFiles ?? s.doc.stageFiles ?? [],
                      stageFileActiveIds:
                        eff.document.stageFileActiveIds ?? s.doc.stageFileActiveIds ?? {},
                      stageFileActiveNames:
                        eff.document.stageFileActiveNames ?? s.doc.stageFileActiveNames ?? {},
                      branches: eff.document.branches,
                      pinTags: eff.document.pinTags ?? s.doc.pinTags,
                      inkStrokes: eff.document.inkStrokes ?? s.doc.inkStrokes ?? [],
                      topics: overview.topics,
                      teachingRequirements: overview.teachingRequirements,
                      focusLessons: overview.focusLessons,
                      schedules: overview.schedules,
                    },
                    originSessionId,
                  );
                  return {
                    ...clearUndoForOrigin(s),
                    ...(stepPatch ?? {}),
                    ...(stepPatch?.stepMode && eff.document.steps[stepPatch.activeStepIndex - 1]?.slideFrameId
                      ? { focusBeats: narrationBeatsFromFocus(eff.document.steps[stepPatch.activeStepIndex - 1].focus) } : {}),
                    focusTargetCardId: stepPatch
                      ? stepPatch.focusTargetCardId
                      : eff.focusTargetId || s.focusTargetCardId,
                    notebooks: s.notebooks.map((n) =>
                      n.id === s.doc.id ? { ...n, title: updatedTitle } : n,
                    ),
                    doc: stepPatch && originSessionId
                      ? patchSessionViewState(syncedDoc, originSessionId, stepPatch)
                      : syncedDoc,
                  };
                }
                // User navigated to Hub or another session in the same notebook:
                // persist the stage snapshot directly inside originSessionId without clobbering current view!
                let backgroundDoc: CanvasDocument = {
                    ...s.doc,
                    title: updatedTitle,
                    revision: Math.max(s.doc.revision, eff.document.revision),
                    topics: overview.topics,
                    teachingRequirements: overview.teachingRequirements,
                    focusLessons: overview.focusLessons,
                    schedules: overview.schedules,
                    examPapers: eff.document.examPapers ?? s.doc.examPapers ?? [],
                    sessions: (s.doc.sessions ?? []).map((sess) =>
                      sess.id === originSessionId
                        ? {
                            ...sess,
                            updatedAt: new Date().toISOString(),
                            stageData: {
                              cards: mergedCards,
                              edges: eff.document.edges,
                              mindmap: eff.document.mindmap,
                              slideDeck: eff.document.slideDeck,
                              examPaper: null,
                              flashcardDeck:
                                eff.document.flashcardDeck ?? sess.stageData?.flashcardDeck ?? null,
                              notes: eff.document.notes ?? sess.stageData?.notes ?? [],
                              activeNoteId:
                                eff.document.activeNoteId ?? sess.stageData?.activeNoteId ?? null,
                              mathBoard: normalizeMathBoard(
                                eff.document.mathBoard ?? sess.stageData?.mathBoard ?? s.doc.mathBoard,
                                eff.document.title || s.doc.title,
                              ),
                              steps: eff.document.steps,
                              stepHistories:
                                eff.document.stepHistories ??
                                sess.stageData?.stepHistories ??
                                {},
                              stageFiles: eff.document.stageFiles ?? sess.stageData?.stageFiles ?? [],
                              stageFileActiveIds:
                                eff.document.stageFileActiveIds ??
                                sess.stageData?.stageFileActiveIds ??
                                {},
                              stageFileActiveNames:
                                eff.document.stageFileActiveNames ??
                                sess.stageData?.stageFileActiveNames ??
                                {},
                              branches: eff.document.branches,
                              pinTags: eff.document.pinTags ?? sess.stageData?.pinTags ?? [],
                              inkStrokes:
                                eff.document.inkStrokes ?? sess.stageData?.inkStrokes ?? [],
                            },
                          }
                        : sess,
                    ),
                };
                if (fileSwitched && originSessionId) {
                  backgroundDoc = patchSessionViewState(
                    backgroundDoc,
                    originSessionId,
                    clearedStepView,
                  );
                }
                return {
                  ...clearUndoForOrigin(s),
                  notebooks: s.notebooks.map((n) =>
                    n.id === s.doc.id ? { ...n, title: updatedTitle } : n,
                  ),
                  doc: backgroundDoc,
                };
              });
            } else if (eff.kind === 'point-and-say') {
              set((s) => {
                // Bubble comes only from authoritative tool arguments (never assistant prose
                // and never the previous Step's bubble unless this tool value is unusable).
                const nextBubble = pickToolNarration(
                  s.focusBubbleByTurn[turnKey] ?? null,
                  eff.bubble,
                );
                const bubbleText = stripCompanionTags(nextBubble ?? '').trim();
                const previousBeat = s.focusBeats[s.focusBeats.length - 1];
                const liveCards = originCardsOf(s);
                const liveNewCardIds = liveCards
                  .filter((card) => turnAiCardIds.has(card.id))
                  .map((card) => card.id);
                const isSameBeat =
                  Boolean(bubbleText) &&
                  previousBeat?.bubble === bubbleText &&
                  (previousBeat?.targetCardId ?? null) === (eff.targetCardId ?? null) &&
                  previousBeat?.pose === eff.pose;
                const alignedBeats = bubbleText && !isSameBeat
                  ? alignNarrationBeatTargets(
                      [
                        ...s.focusBeats,
                        {
                          targetCardId: eff.targetCardId ?? null,
                          pose: eff.pose,
                          bubble: bubbleText,
                        },
                      ],
                      liveNewCardIds,
                      liveCards.map((card) => card.id),
                    )
                  : s.focusBeats;
                const targetCardId = alignedBeats[alignedBeats.length - 1]?.targetCardId ?? null;
                const nextBeats = alignedBeats;
                return {
                  focusBubbleByTurn: { ...s.focusBubbleByTurn, [turnKey]: nextBubble },
                  ...(isViewingOrigin(s)
                    ? {
                        isThinking: false,
                        focusBeats: nextBeats,
                        // `stage_point_and_say` only focuses/narrates the current
                        // object. It must never pull the learner back into Step mode
                        // (e.g. after exiting Step teaching or during ordinary canvas work);
                        // only an explicit enterStepMode/commit flow controls that UI.
                        focusTargetCardId: targetCardId ?? eff.targetCardId ?? s.focusTargetCardId,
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
            } else if (eff.kind === 'trace-path') {
              // Backend `stage_trace_path` sets exactly one edge highlighted+animated and
              // emits only this effect (no CanvasMutated), so mirror it into the store's
              // working copy / origin session stageData or the next full-doc save wipes it.
              set((s) => {
                if (s.doc.id !== originNotebookId) return {};
                if (isViewingOrigin(s)) {
                  const nextDoc = syncWorkingStageIntoSession(
                    {
                      ...s.doc,
                      revision: s.doc.revision + 1,
                      edges: withHighlightedEdge(s.doc.edges, eff.edgeId),
                    },
                    originSessionId,
                  );
                  return {
                    ...clearUndoForOrigin(s),
                    doc:
                      originSessionId && s.viewMode === 'session'
                        ? patchSessionViewState(
                            nextDoc,
                            originSessionId,
                            captureSessionViewState(s),
                          )
                        : nextDoc,
                  };
                }
                if (!originSessionId) return {};
                return {
                  ...clearUndoForOrigin(s),
                  doc: {
                    ...s.doc,
                    sessions: (s.doc.sessions ?? []).map((sess) =>
                      sess.id === originSessionId && sess.stageData
                        ? {
                            ...sess,
                            stageData: {
                              ...sess.stageData,
                              edges: withHighlightedEdge(sess.stageData.edges, eff.edgeId),
                            },
                          }
                        : sess,
                    ),
                  },
                };
              });
            } else if (eff.kind === 'step-committed') {
              // Stale single-page events must never bypass whole-deck admission.
              const session = get().doc.sessions?.find(s => s.id === originSessionId);
              if (eff.snapshot.slideFrameId || (session && session.activeStage !== 'none' && !isGraphStepStage(session.activeStage))) break;
              if (isViewingOrigin(get()) && (!session || session.activeStage === 'none')) {
                const mode = get().config.teachingMode;
                if (mode === 'slide-step' || mode === 'exam-mode' || mode === 'flashcard-mode') break;
                get().launchStageForSession(mode === 'mindmap-step' ? 'mindmap' : mode === 'math-step' ? 'math' : 'canvas');
              }
              const isFinal = Boolean(eff.snapshot.isFinal);
              const nextSuggestions = eff.snapshot.nextSuggestions ?? [];
              const finalBubble = pickToolNarration(
                get().focusBubbleByTurn[turnKey] ?? null,
                eff.snapshot.focus.bubble ?? null,
              );
              const preCommit = get();
              // A Next requested before exit still owns its snapshot. Bookmark it
              // without putting the classroom back into the follow-up picker.
              const exited = startedInStep && exitVersionAtStart !== preCommit.stepExitVersion &&
                !(isViewingOrigin(preCommit) ? preCommit.stepMode : session?.viewState?.stepMode);
              const bookmark = { ...clearedStepView, activeStepIndex: eff.snapshot.stepIndex };
              // With auto-read on, a foreground final Step must not show "completed"
              // or toast until its TTS playback actually finishes. Auto-complete
              // (one-click full graph) is generation-only and never starts narration.
              const willNarrateFinal =
                isFinal &&
                Boolean(finalBubble) &&
                Boolean(preCommit.speechConfig.autoReadStepBubble) &&
                !preCommit.autoCompleteSteps &&
                preCommit.viewMode === 'session' &&
                preCommit.stepMode &&
                preCommit.doc.id === originNotebookId &&
                preCommit.activeSessionId === originSessionId;
              set((s) => {
                if (s.doc.id !== originNotebookId) return {};
                const viewing = isViewingOrigin(s);
                // `eff.snapshot.focus.bubble` was set by stage_point_and_say / commit_step
                // tool arguments before commit_step froze this snapshot. Never fall back to
                // the model's streamed prose or to the short step summary title.
                const stableBubble = pickToolNarration(
                  s.focusBubbleByTurn[turnKey] ?? null,
                  eff.snapshot.focus.bubble,
                );
                // Prefetched or concurrent AI snapshots may predate a note card the
                // learner created/edited while reading; merge it before persisting.
                const mergedSnapshot = {
                  ...eff.snapshot,
                  cards: mergeOriginCards(
                    eff.snapshot.cards,
                    s,
                    s.activeSessionId === originSessionId
                      ? s.doc.stageFileActiveIds
                      : (s.doc.sessions ?? []).find((session) => session.id === originSessionId)
                          ?.stageData?.stageFileActiveIds,
                  ),
                };
                const withSnapshot = (steps: CanvasDocument['steps']) =>
                  [...steps.filter(s => s.stepIndex !== mergedSnapshot.stepIndex), mergedSnapshot];
                // The committed snapshot already carries Rust-validated per-beat
                // targets. Never guess "new cards" by diffing snapshots here:
                // Step 1 on an existing board (or a card the learner added mid-turn)
                // would be misclassified and legitimate emphasis on one card remapped.
                const committedBeats = narrationBeatsFromFocus(
                  { ...eff.snapshot.focus, bubble: stableBubble },
                  {
                    targetCardId: eff.snapshot.focus.targetCardId ?? null,
                    pose: eff.snapshot.focus.pose,
                    bubble: stableBubble ?? '',
                  },
                );
                const patched = patchOriginMessages(s, (msgs) =>
                  consumePrepared(msgs).map((it) => {
                    if (it.id !== assistantId) return it;
                    const fillBubble = !it.text.trim() && Boolean(stableBubble);
                    return {
                      ...it,
                      text: fillBubble ? stableBubble! : it.text,
                      turnRecovery: undefined,
                      ...(fillBubble && it.timeline
                        ? { timeline: [...it.timeline, { kind: 'text' as const, text: stableBubble! }] }
                        : {}),
                      ...(isFinal ? { isLessonCompleted: true, nextSuggestions } : {}),
                    };
                  }),
                );
                if (viewing) {
                  const syncedStage = syncWorkingStageIntoSession(
                    {
                      ...patched.doc,
                      revision: Math.max(patched.doc.revision, mergedSnapshot.canvasRev),
                      ...(mergedSnapshot.mathBoard
                        ? { mathBoard: normalizeMathBoard(mergedSnapshot.mathBoard, patched.doc.title) }
                        : {}),
                      steps: withSnapshot(patched.doc.steps),
                    },
                    originSessionId,
                  );
                  const viewPatch = exited ? bookmark : {
                    stepMode: true,
                    activeStepIndex: eff.snapshot.stepIndex,
                    focusTargetCardId:
                      committedBeats[0]?.targetCardId ??
                      eff.snapshot.focus.targetCardId ??
                      s.focusTargetCardId,
                    focusPose: isFinal ? ('celebrating' as const) : eff.snapshot.focus.pose,
                    focusBubble: stableBubble,
                    lessonCompleted: isFinal,
                    lessonNextSuggestions: nextSuggestions,
                  };
                  return {
                    ...patched,
                    ...clearUndoForOrigin(s),
                    focusBubbleByTurn: { ...s.focusBubbleByTurn, [turnKey]: stableBubble },
                    focusBeats: exited ? [] : committedBeats,
                    isThinking: false,
                    lessonNarrationPending: isFinal ? willNarrateFinal : false,
                    ...viewPatch,
                    doc: originSessionId
                      ? patchSessionViewState(syncedStage, originSessionId, viewPatch)
                      : syncedStage,
                  };
                }
                return {
                  ...patched,
                  ...clearUndoForOrigin(s),
                  doc: {
                    ...patched.doc,
                    revision: Math.max(patched.doc.revision, mergedSnapshot.canvasRev),
                    sessions: (patched.doc.sessions ?? []).map((sess) => {
                      if (sess.id !== originSessionId || !sess.stageData) return sess;
                      const baseView = sess.viewState ?? deriveSessionViewState(sess, sess.stageData);
                      return {
                        ...sess,
                        stageData: {
                          ...sess.stageData,
                          ...(mergedSnapshot.mathBoard
                            ? { mathBoard: normalizeMathBoard(mergedSnapshot.mathBoard, sess.title) }
                            : {}),
                          steps: withSnapshot(sess.stageData.steps),
                        },
                        viewState: {
                          ...baseView,
                          ...(exited ? bookmark : {
                            stepMode: true,
                            activeStepIndex: eff.snapshot.stepIndex,
                            focusTargetCardId:
                              eff.snapshot.focus.targetCardId ?? baseView.focusTargetCardId,
                            focusPose: isFinal ? 'celebrating' : eff.snapshot.focus.pose,
                            focusBubble: stableBubble,
                            lessonCompleted: isFinal,
                            lessonNextSuggestions: nextSuggestions,
                          }),
                        },
                      };
                    }),
                  },
                };
              });
              if (isFinal && !willNarrateFinal) {
                get().showToast('本节讲解已完成 ✓');
              }
            } else if (eff.kind === 'open-lab') {
              recordLabDeliverable(eff.labId, eff.title, 'created');
              if (isViewingOrigin(get()) && get().viewMode === 'session') get().openLab(eff.labId);
              else if (get().viewMode === 'lab') get().refreshLab(originNotebookId, eff.labId);
            } else if (eff.kind === 'lab-updated') {
              recordLabDeliverable(eff.labId, null, 'updated');
              get().refreshLab(originNotebookId, eff.labId);
            } else if (eff.kind === 'open-stage') {
              const { doc } = get();
              if (doc.id !== originNotebookId) break;
              const isExamStage = eff.stage === 'exam';
              if (isViewingOrigin(get())) {
                get().launchStageForSession(eff.stage, eff.reason);
              } else if (!isExamStage && get().doc.id === originNotebookId && originSessionId) {
                const nextMode = teachingModeForStage(eff.stage);
                set((s) => ({
                  ...clearUndoForOrigin(s),
                  doc: {
                    ...s.doc,
                    sessions: (s.doc.sessions ?? []).map((sess) => {
                      if (sess.id !== originSessionId) return sess;
                      if (!sess.stageData || sess.activeStage === eff.stage) {
                        return {
                          ...sess,
                          activeStage: eff.stage,
                          ...(nextMode ? { teachingMode: nextMode } : {}),
                        };
                      }
                      const rotated = rotateStepHistories(
                        sess.stageData.steps ?? [],
                        sess.stageData.stepHistories,
                        sess.activeStage,
                        eff.stage,
                        (sess.stageData.stageFileActiveIds as Record<string, string | undefined> | undefined)?.[sess.activeStage],
                        (sess.stageData.stageFileActiveIds as Record<string, string | undefined> | undefined)?.[eff.stage],
                      );
                      return {
                        ...sess,
                        activeStage: eff.stage,
                        ...(nextMode ? { teachingMode: nextMode } : {}),
                        stageData: { ...sess.stageData, ...rotated },
                      };
                    }),
                  },
                }));
              }
              if (!isExamStage) {
                set((s) =>
                  patchOriginMessages(s, (msgs) =>
                    msgs.map((it) =>
                      it.id === assistantId ? { ...it, launchedStage: eff.stage } : it,
                    ),
                  ),
                );
              }
            } else if (eff.kind === 'handover-control') {
              set((s) => {
                if (isViewingOrigin(s)) {
                  return {
                    isThinking: false,
                    focusTargetCardId: eff.targetCardId ?? s.focusTargetCardId,
                    focusPose: 'handover',
                    focusBubble: eff.prompt,
                    handoverActive: true,
                    handoverTitle: eff.title ?? null,
                    handoverQuestions: eff.questions ?? [],
                    socraticModalOpen: true,
                  };
                }
                if (s.doc.id !== originNotebookId || !originSessionId) return {};
                return {
                  doc: patchSessionViewState(s.doc, originSessionId, {
                    handoverActive: true,
                    handoverTitle: eff.title ?? null,
                    handoverQuestions: eff.questions ?? [],
                    socraticModalOpen: true,
                    focusPose: 'handover',
                    focusBubble: eff.prompt,
                    ...(eff.targetCardId ? { focusTargetCardId: eff.targetCardId } : {}),
                  }),
                };
              });
            }
            break;
          }
          case 'swarm-update':
            set((s) => (isViewingOrigin(s) ? { activeSwarm: ev.update } : {}));
            break;
          case 'telemetry':
            get().applyTelemetryEvent(ev.stats);
            break;
          case 'compacted':
            get().showToast(`已自动压缩上下文（收拢 ${ev.report.shadowedMessages} 条历史）`);
            break;
          case 'command-approval-required':
            {
            const deadlineRequest = normalizeCommandApprovalRequest(ev.request, Date.now())!;
            set((s) => {
              if (isViewingOrigin(s)) {
                return { pendingApproval: deadlineRequest, isThinking: false, focusPose: 'caution' };
              }
              if (s.doc.id !== originNotebookId || !originSessionId) return {};
              return {
                doc: patchSessionViewState(s.doc, originSessionId, {
                  pendingApproval: deadlineRequest,
                }),
              };
            });
            }
            break;
          case 'ask-user-required':
            set((s) => {
              if (isViewingOrigin(s)) {
                return {
                    pendingQuestion: ev.request,
                    socraticModalOpen: shouldUseSocraticModal(ev.request, s.config.teachingMode),
                    isThinking: false,
                    focusPose: 'curious',
                    focusTargetCardId: ev.request.targetCardId ?? s.focusTargetCardId,
                };
              }
              if (s.doc.id !== originNotebookId || !originSessionId) return {};
              const originSess = (s.doc.sessions ?? []).find((sess) => sess.id === originSessionId);
              return {
                doc: patchSessionViewState(s.doc, originSessionId, {
                  pendingQuestion: ev.request,
                  socraticModalOpen: shouldUseSocraticModal(
                    ev.request,
                    originSess?.teachingMode ?? s.config.teachingMode,
                  ),
                  ...(ev.request.targetCardId
                    ? { focusTargetCardId: ev.request.targetCardId }
                    : {}),
                }),
              };
            });
            break;
          case 'lab-test-required': {
            const {requestId, notebookId, lab} = ev.request;
            if (notebookId !== originNotebookId) break;
            const controller = new AbortController();
            labTests.set(requestId, controller);
            void import('@/utils/interactiveLab/bridge').then(async ({runLabTests, failedLabTest}) => {
              const result = await runLabTests(lab, controller.signal).catch(e => failedLabTest(String(e)));
              if (controller.signal.aborted || !ownsStream()) return;
              const {viewMode, labSelection: selection} = get();
              if (viewMode === 'lab' && selection?.notebookId === notebookId && selection.labId === lab.manifest.labId) {
                set({labReport:{labId:selection.labId, updatedAt:lab.manifest.updatedAt, result}});
              }
              await api.resolveLabTest(requestId, result);
            }).catch(e => {
              if (!controller.signal.aborted && ownsStream() && isViewingOrigin(get())) get().showToast(String(e));
            }).finally(() => labTests.delete(requestId));
            break;
          }
          case 'visual-inspect-required': {
            void import('@/utils/visualRender')
              .then(({ fulfillVisualInspectRequest }) => fulfillVisualInspectRequest(ev.request))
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
          case 'step-draft-discarded': {
            if (guardStepCommit && requestedOriginSession?.activeStage === 'slide') {
              finishFailedTurn(ev.message);
            } else {
              get().showToast(ev.message);
            }
            break;
          }
          case 'turn-finished': {
            if (turnFailed) {
              if (originSessionId && get().doc.id === originNotebookId) void api.saveDocument(get().doc);
              break;
            }
            progress.dispose();
            finalizeThinkingIfNeeded();
            const wasViewing = isViewingOrigin(get());
            const stage = publishedSlideFile && ev.stepCommitted && !ev.handover ? originSlides() : null;
            const firstSlide = stage && (stage.stageFileActiveIds?.slide ?? stage.slideDeck.id) === publishedSlideFile
              && slideReadiness(stage).ready ? stage.steps[0] : null;
            const completed = !firstSlide && (Boolean(ev.lessonCompleted) || (wasViewing && get().lessonCompleted));
            set((s) => {
              const viewing = isViewingOrigin(s);
              // Do NOT sync streamed assistant text into the narration bubble: model prose
              // includes investigation lead-ins and final summaries. Only tool effects above
              // may update narration.
              const syncedBubble = s.focusBubbleByTurn[turnKey] ?? null;

              const patched = patchOriginMessages(s, (msgs) => msgs.map((item) => {
                if (item.id !== assistantId) return item;
                const reply = { ...item, turnRecovery: undefined };
                if (!completed || item.isLessonCompleted) return reply;
                return {
                  ...reply,
                  isLessonCompleted: true,
                  nextSuggestions: viewing
                    ? s.lessonNextSuggestions
                    : (s.doc.sessions ?? []).find((sess) => sess.id === originSessionId)?.viewState?.lessonNextSuggestions ?? [],
                };
              }));
              return {
                ...patched,
                ...clearTurnFlags(s),
                ...clearUndoForOrigin(s),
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
            if (firstSlide && originSessionId && !isMainlineWithBranches(get().doc, originSessionId)) {
              if (wasViewing && get().viewMode === 'session') {
                get().enterStepMode();
              } else {
                set(s => ({ doc: patchSessionViewState(s.doc, originSessionId, {
                  stepMode: true, activeStepIndex: 1,
                  focusTargetCardId: firstSlide.focus.targetCardId ?? null,
                  focusPose: firstSlide.focus.pose, focusBubble: firstSlide.focus.bubble ?? null,
                  lessonCompleted: Boolean(firstSlide.isFinal), lessonNextSuggestions: firstSlide.nextSuggestions ?? [],
                }) }));
              }
            }
            markTeachingBranchStatus('done');
            if (!wasViewing) {
              get().showToast(`后台会话「${originSessionTitle}」已完成 ✓`);
            }
            clearPersistedTurnGates(Boolean(ev.handover));
            if (originSessionId && get().doc.id === originNotebookId) {
              void api.saveDocument(get().doc);
              // Auto-activate System Concierge whenever a teaching session finishes a lesson
              // or delivers a complete artifact (Slide whole-deck, Interactive Lab, Markdown
              // Note, Flashcard deck, or AI-graded Exam).
              const slideDeckPublished = Boolean(
                firstSlide && stage && !isMainlineWithBranches(get().doc, originSessionId),
              );
              const sess = (get().doc.sessions ?? []).find((s) => s.id === originSessionId);
              const sessSteps = slideDeckPublished
                ? stage!.steps
                : (sess?.stageData?.steps ?? get().doc.steps);
              const syncSummary = buildLessonCompletionSyncSummary({
                overviewUpdatedInTurn,
                completed,
                slideDeckPublished,
                labs: Array.from(publishedLabs.values()),
                notes: publishedNotes,
                flashcardDeck: publishedFlashcardDeck,
                gradedExams,
                sessionTitle: sess?.title,
                activeStage: sess?.activeStage,
                deckTitle: stage?.slideDeck.title,
                slidePageCount: stage?.slideDeck.frames.length,
                steps: sessSteps,
                fallbackBubble: wasViewing ? get().focusBubble : (sess?.viewState?.focusBubble ?? null),
              });
              if (syncSummary) {
                void get().triggerSystemConciergeSync(syncSummary, {
                  sourceSessionId: originSessionId,
                });
              }
            }
            break;
          }
          case 'error':
            finishFailedTurn(ev.message);
            break;
        }
        },
        {
          notebookId: originNotebookId,
          sessionId: originSessionId,
          assistantMsgId: assistantId,
          images: allImages.length > 0 ? allImages : null,
          requireStepCommit: guardStepCommit,
          retry: Boolean(retryState),
          retryContext: retryState
            ? {
                hasPartial: Boolean(retryPlan?.continuation),
                partialText: retryPlan?.text ?? '',
                hasToolProgress: Boolean(retryPlan?.hasToolProgress),
                userMessageId: recovery.userMessageId,
                attemptId: recovery.attemptId,
              }
            : null,
        },
      );
      if (!ownsStream()) return;
      deltas.flush();
      if (!turnFailed && get().streamingMsgByTurn[turnKey] === assistantId) {
        finishFailedTurn('回复中断，未收到结束事件');
      }
    } catch (err) {
      if (ownsStream()) finishFailedTurn(String(err));
    } finally {
      progress.dispose();
      for (const controller of labTests.values()) controller.abort();
      if (ownsStream()) streamOwners.delete(turnKey);
    }
  };
  return { sendPrompt };
};
