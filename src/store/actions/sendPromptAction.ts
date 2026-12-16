/** 教学回合 sendPrompt：附件持久化、RuntimeEvent 流处理与回合收尾。（自 useAcademyStore.ts 原样拆分，动作体保持原逻辑） */
import type {
  CanvasEdge,
  ChatDrawerItem,
  ComposerAttachment,
  NotebookSource,
  RuntimeEvent,
  StageKind,
  TeachingMode,
  TurnImageInput,
} from '@/types/models';
import { autoLayoutCards, hasCardOverlaps } from '@/utils/canvasLayout';
import { fulfillVisualInspectRequest } from '@/utils/visualRender';
import { shouldUseSocraticModal } from '@/utils/socratic';
import { normalizeMathBoard } from '@/utils/mathboard/spec';
import {
  buildTurnPayloadFromAttachments,
  type ResolvedTurnAttachments,
} from '@/utils/attachments';
import {
  RETRY_LABEL_NEXT_STEP,
  RETRY_LABEL_SEND_PROMPT,
  withRetryHint,
} from '@/utils/retry';
import {
  appendTimelineDelta,
  upsertTimelineToolFinish,
  upsertTimelineToolStart,
} from '@/utils/messageTimeline';
import * as api from '@/api/kernel';
import {
  inferStageFromTool,
  isAbortErrorMessage,
  pickStableNarration,
  sessionTurnKey,
  syncWorkingStageIntoSession,
} from '../documentHelpers';
import {
  captureSessionViewState,
  deriveSessionViewState,
  patchSessionViewState,
} from '../sessionViewState';
import { stageToTeachingMode } from '@/utils/sessionArtifacts';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';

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

/** Internal snapshot of an already-prepared failed turn; re-running it must not re-add bubbles. */
interface SendPromptRetryState {
  notebookId: string;
  sessionId: string | null;
  assistantId: string;
  preparedPrompt: string;
  isNextStep: boolean;
  branchStep: number | null;
  images: TurnImageInput[];
}

export const createSendPromptAction = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  | 'sendPrompt'
> => {
  const sendPrompt = async (
    prompt: string,
    isNextStep = false,
    branchStep: number | null = null,
    explicitImages?: TurnImageInput[],
    attachments?: ComposerAttachment[],
    retryState?: SendPromptRetryState,
  ): Promise<void> => {
    const resolved: ResolvedTurnAttachments = retryState
      ? {
          displayText: '',
          modelPrompt: retryState.preparedPrompt,
          images: [],
          previews: [],
          fileAttachments: [],
        }
      : buildTurnPayloadFromAttachments(prompt, attachments ?? []);
    const allImages: TurnImageInput[] = retryState
      ? retryState.images
      : [...(explicitImages ?? []), ...resolved.images];
    let trimmed = retryState ? retryState.preparedPrompt : resolved.modelPrompt.trim();
    if (!retryState && !trimmed && allImages.length === 0) return;

    const originSessionId = retryState ? retryState.sessionId : get().activeSessionId;
    const originNotebookId = retryState ? retryState.notebookId : get().doc.id;

    // Persist newly uploaded attachments (photos, images, PDFs, Office docs, Markdown, code)
    // into Vault & `doc.sources`; skip re-uploading attachments reused from existing `doc.sources`!
    if (!retryState && (attachments ?? []).length > 0) {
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
    const assistantId = retryState ? retryState.assistantId : `a-${Date.now() + 1}`;
    const assistantPlaceholder: ChatDrawerItem = {
      id: assistantId,
      role: 'assistant',
      text: '',
      reasoning: '',
      timeline: [],
      branchLabel: branchStep ? `Step ${branchStep}.1` : undefined,
      createdAt: new Date().toISOString(),
    };

    // On a retry, keep the original user bubble and assistant message id; otherwise the
    // failed placeholder would be duplicated. Only clear the failed reply for re-streaming.
    const beginTurn = (isRetry: boolean) =>
      set((s) => {
        // A retry can be clicked from Hub / another session in the same notebook. Keep
        // the turn flags scoped by turnKey and only touch global "currently viewing"
        // fields when the origin session is actually on screen (always true on first send).
        const viewing = isViewingOrigin(s);
        return {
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
                // Keep previous narration smoothly until the new step's `stage_point_and_say` arrives so captions never flash/disappear!
                focusBubble: s.stepMode ? s.focusBubble : null,
                handoverActive: false,
                handoverTitle: null,
                handoverQuestions: [],
                socraticModalOpen: false,
                lessonCompleted: false,
                lessonNextSuggestions: [],
                activeBranchStep: branchStep,
              }
            : {}),
          ...patchOriginMessages(s, (msgs) =>
            isRetry
              ? msgs.map((it) =>
                  it.id === assistantId
                    ? {
                        ...it,
                        text: '',
                        reasoning: '',
                        timeline: [],
                        thinkingDurationSec: undefined,
                        launchedStage: undefined,
                        isLessonCompleted: undefined,
                        nextSuggestions: undefined,
                      }
                    : it,
                )
              : [...msgs, userItem, assistantPlaceholder],
          ),
        };
      });

    beginTurn(Boolean(retryState));

    // Persist user message immediately so background persistence stays in sync if user navigates away
    void api.saveDocument(get().doc);

    if (!api.isTauriRuntime()) {
      // Clean preview simulation when running in pure Vite browser outside Tauri
      await new Promise((r) => setTimeout(r, 650));
      let simStage: StageKind | undefined;
      if (/导图|思维导图|mindmap|梳理/i.test(trimmed)) simStage = 'mindmap';
      else if (/slide|幻灯片|ppt|分镜/i.test(trimmed)) simStage = 'slide';
      else if (/数学画板|mathboard|作图|几何画板/i.test(trimmed)) simStage = 'math';
      else if (/画布|推导|公式|一步步|canvas/i.test(trimmed)) simStage = 'canvas';

      const replyText = simStage
        ? `好的！针对你的问题，我按需为你拉起了**${
            simStage === 'canvas' ? '自由画布' : simStage === 'mindmap' ? '思维导图' : simStage === 'math' ? '数学画板' : 'Slide 分镜'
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

    let turnFailed = false;
    let retryOffered = false;
    const retryLabel = isNextStep ? RETRY_LABEL_NEXT_STEP : RETRY_LABEL_SEND_PROMPT;
    const retryStateForNext: SendPromptRetryState = retryState ?? {
      notebookId: originNotebookId,
      sessionId: originSessionId,
      assistantId,
      preparedPrompt: trimmed,
      isNextStep,
      branchStep,
      images: allImages,
    };

    const offerSendRetry = () => {
      retryOffered = true;
      get().offerRetry(retryLabel, async () => {
        if (get().doc.id !== originNotebookId) {
          offerSendRetry();
          get().showToast('请先返回原笔记本，再重试这条消息');
          return;
        }
        if (get().runningTurns[turnKey]) {
          // Same session already has a turn in flight: never run concurrently; keep the
          // retry available for a later click instead of silently dropping it.
          offerSendRetry();
          return;
        }
        await sendPrompt(
          retryStateForNext.preparedPrompt,
          retryStateForNext.isNextStep,
          retryStateForNext.branchStep,
          undefined,
          undefined,
          retryStateForNext,
        );
      });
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
                    ? {
                        ...it,
                        reasoning: (it.reasoning ?? '') + ev.delta,
                        timeline: appendTimelineDelta(it.timeline, 'reasoning', ev.delta),
                      }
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
                  it.id === assistantId
                    ? {
                        ...it,
                        text: it.text + ev.delta,
                        timeline: appendTimelineDelta(it.timeline, 'text', ev.delta),
                      }
                    : it,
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
            set((s) =>
              patchOriginMessages(s, (msgs) =>
                msgs.map((it) =>
                  it.id === assistantId
                    ? {
                        ...it,
                        timeline: upsertTimelineToolStart(it.timeline, ev.id, ev.name),
                      }
                    : it,
                ),
              ),
            );
            break;
          }
          case 'tool-finished':
            set((s) =>
              patchOriginMessages(s, (msgs) => [
                ...msgs.map((it) =>
                  it.id === assistantId
                    ? { ...it, timeline: upsertTimelineToolFinish(it.timeline, ev.outcome) }
                    : it,
                ),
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
                    ...clearUndoForOrigin(s),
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
                  ...clearUndoForOrigin(s),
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
                    examPapers: eff.document.examPapers ?? s.doc.examPapers ?? [],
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
                            : mode === 'math-step'
                              ? 'math'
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
                    const fillBubble = !it.text.trim() && Boolean(stableBubble);
                    return {
                      ...it,
                      text: fillBubble ? stableBubble! : it.text,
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
                      ...(eff.snapshot.mathBoard
                        ? { mathBoard: normalizeMathBoard(eff.snapshot.mathBoard, patched.doc.title) }
                        : {}),
                      steps: [
                        ...patched.doc.steps.filter((x) => x.stepIndex !== eff.snapshot.stepIndex),
                        eff.snapshot,
                      ],
                    },
                    originSessionId,
                  );
                  const viewPatch = {
                    stepMode: true,
                    activeStepIndex: eff.snapshot.stepIndex,
                    focusTargetCardId: eff.snapshot.focus.targetCardId ?? s.focusTargetCardId,
                    focusPose: isFinal ? ('celebrating' as const) : eff.snapshot.focus.pose,
                    focusBubble: stableBubble,
                    lessonCompleted: isFinal,
                    lessonNextSuggestions: nextSuggestions,
                  };
                  return {
                    ...patched,
                    ...clearUndoForOrigin(s),
                    focusBubbleByTurn: { ...s.focusBubbleByTurn, [turnKey]: stableBubble },
                    isThinking: false,
                    ...viewPatch,
                    prefetchReady: isFinal ? false : s.prefetchReady,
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
                    sessions: (patched.doc.sessions ?? []).map((sess) => {
                      if (sess.id !== originSessionId || !sess.stageData) return sess;
                      const baseView = sess.viewState ?? deriveSessionViewState(sess, sess.stageData);
                      return {
                        ...sess,
                        stageData: {
                          ...sess.stageData,
                          ...(eff.snapshot.mathBoard
                            ? { mathBoard: normalizeMathBoard(eff.snapshot.mathBoard, sess.title) }
                            : {}),
                          steps: [
                            ...sess.stageData.steps.filter(
                              (x) => x.stepIndex !== eff.snapshot.stepIndex,
                            ),
                            eff.snapshot,
                          ],
                        },
                        viewState: {
                          ...baseView,
                          stepMode: true,
                          activeStepIndex: eff.snapshot.stepIndex,
                          focusTargetCardId:
                            eff.snapshot.focus.targetCardId ?? baseView.focusTargetCardId,
                          focusPose: isFinal ? 'celebrating' : eff.snapshot.focus.pose,
                          focusBubble: stableBubble,
                          lessonCompleted: isFinal,
                          lessonNextSuggestions: nextSuggestions,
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
              const isExamStage = eff.stage === 'exam';
              if (isViewingOrigin(get())) {
                get().launchStageForSession(eff.stage, eff.reason);
              } else if (!isExamStage && get().doc.id === originNotebookId && originSessionId) {
                const nextMode = teachingModeForStage(eff.stage);
                set((s) => ({
                  ...clearUndoForOrigin(s),
                  doc: {
                    ...s.doc,
                    sessions: (s.doc.sessions ?? []).map((sess) =>
                      sess.id === originSessionId
                        ? {
                            ...sess,
                            activeStage: eff.stage,
                            ...(nextMode ? { teachingMode: nextMode } : {}),
                          }
                        : sess,
                    ),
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
            set({ telemetry: ev.stats });
            break;
          case 'prefetch-status':
            set((s) => (isViewingOrigin(s) ? { prefetchReady: ev.ready } : {}));
            break;
          case 'compacted':
            get().showToast(`已自动压缩上下文（收拢 ${ev.report.shadowedMessages} 条历史）`);
            break;
          case 'command-approval-required':
            set((s) => {
              if (isViewingOrigin(s)) {
                return { pendingApproval: ev.request, isThinking: false, focusPose: 'caution' };
              }
              if (s.doc.id !== originNotebookId || !originSessionId) return {};
              return {
                doc: patchSessionViewState(s.doc, originSessionId, {
                  pendingApproval: ev.request,
                }),
              };
            });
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
                  { sourceSessionId: originSessionId },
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
                ...clearUndoForOrigin(s),
                ...(isViewingOrigin(s)
                  ? { isRunning: false, isThinking: false, streamingAssistantId: null }
                  : {}),
              }));
              break;
            }
            turnFailed = true;
            set((s) => {
              const patched = patchOriginMessages(s, (msgs) =>
                msgs.map((it) =>
                  it.id === assistantId
                    ? {
                        ...it,
                        text: `⚠️ ${ev.message}`,
                        timeline: [
                          ...(it.timeline ?? []),
                          { kind: 'text' as const, text: `⚠️ ${ev.message}` },
                        ],
                      }
                    : it,
                ),
              );
              return {
                ...patched,
                ...clearTurnFlags(s),
                ...clearUndoForOrigin(s),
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
            get().showToast(withRetryHint(ev.message));
            if (!retryOffered) offerSendRetry();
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
      if (turnFailed && !retryOffered) offerSendRetry();
    } catch (err) {
      finalizeThinkingIfNeeded();
      const msg = String(err);
      if (isAbortErrorMessage(msg)) {
        set((s) => ({
          ...clearTurnFlags(s),
          ...clearUndoForOrigin(s),
          ...(isViewingOrigin(s)
            ? { isRunning: false, isThinking: false, streamingAssistantId: null }
            : {}),
        }));
        return;
      }
      set((s) => {
        const patched = patchOriginMessages(s, (msgs) =>
          msgs.map((it) => (it.id === assistantId ? { ...it, text: `⚠️ ${msg}` } : it)),
        );
        return {
          ...patched,
          ...clearTurnFlags(s),
          ...clearUndoForOrigin(s),
          ...(isViewingOrigin(s)
            ? {
                isRunning: false,
                isThinking: false,
                streamingAssistantId: null,
                focusPose: 'caution' as const,
                focusBubble: msg,
              }
            : {}),
        };
      });
      get().showToast(withRetryHint(msg));
      if (!retryOffered) offerSendRetry();
    }
  };
  return { sendPrompt };
};
