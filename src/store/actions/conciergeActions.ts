/** 学习管家 Concierge 动作：会话管理、管家回合与系统触发同步、Swarm 关闭。（自 useAcademyStore.ts 原样拆分，动作体保持原逻辑） */
import type {
  ComposerAttachment,
  ConciergePromptRetryState,
  ConciergeSession,
  NotebookSource,
  RuntimeEvent,
  SessionMessage,
  StageKind,
} from '@/types/models';
import { shouldUseSocraticModal } from '@/utils/socratic';
import { isApprovalTimeoutOutcome, normalizeCommandApprovalRequest } from '@/utils/approvalExpiry';
import { buildTurnPayloadFromAttachments, isLocalAttachment, prepareTurnAttachmentsForNotebook, saveLocalAttachments } from '@/utils/attachments';
import {
  planRetryContinuation,
  restoreAssistantForRetryContinuation,
  thinkingCheckpoint,
  withRetryHint,
} from '@/utils/retry';
import {
  failAssistantMessage,
  finalizeAssistantPendingTools,
  resetAssistantForRetry,
  applyToolEvent,
} from '@/utils/messageTimeline';
import * as api from '@/api/kernel';
import { conciergeTurnKey, createEmptySessionStageData, isAbortErrorMessage } from '../documentHelpers';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';
import { createConciergeDeltaBatcher } from '@/utils/conciergeDeltaBatcher';
import { mergeIncomingSessions } from '@/utils/conciergeSessionMerge';
import {
  mergeOverviewFromTurn,
  snapshotOverviewMergeBase,
  syncNotebookTitleInList,
} from '@/utils/overviewMerge';
import {
  coalesceQueuedSystemSyncs,
  type QueuedSystemSyncItem,
} from '@/utils/lessonCompletionSync';

import { nextLaunches } from '@/api/turnDelivery';
import { clearRecovery, newAttemptId, offerTurnRetry, reopenTurn, trackTurn, turnReply } from '../turnRecovery';

/** Bind updates to the original notebook and thread, even after the user navigates. */
function threadWriter(set: StoreActionContext['set'], notebookId: string, threadId: string, reply = turnReply()) {
  return (update: (msgs: SessionMessage[]) => SessionMessage[]) => {
    set((s) => {
      if (s.doc.id !== notebookId) {
        reply.update(undefined, update);
        return s;
      }
      return {
        doc: {
          ...s.doc,
          conciergeSessions: (s.doc.conciergeSessions ?? []).map(thread =>
            thread.id === threadId
              ? { ...thread, messages: reply.update(thread.messages, update), updatedAt: new Date().toISOString() }
              : thread,
          ),
        },
      };
    });
  };
}

/** An abort also ends the attempt, but has no warning or retry action. */
function conciergeFailure(
  append: ReturnType<typeof threadWriter>,
  assistantId: string,
  onError?: (message: string) => void,
) {
  let failed = false;
  return {
    get failed() { return failed; },
    finish(message: string) {
      if (failed) return;
      failed = true;
      if (isAbortErrorMessage(message)) {
        append(msgs => clearRecovery(finalizeAssistantPendingTools(msgs, assistantId), assistantId));
      } else {
        append(msgs => failAssistantMessage(msgs, assistantId, message));
        onError?.(message);
      }
    },
  };
}

export const createConciergeActions = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  | 'dismissSwarm'
  | 'startNewConciergeSession'
  | 'openConciergeSession'
  | 'deleteConciergeSession'
  | 'sendConciergePrompt'
  | 'triggerSystemConciergeSync'
> => {
  // Coalesce system sync requests that arrive while an earlier concierge-system
  // run is already active (e.g., multiple teaching branches or Lab + Exam finishing).
  const pendingSystemSyncs = new Map<string, QueuedSystemSyncItem[]>();

  return {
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
      const exists = (s.doc.conciergeSessions ?? []).some((c) => c.id === id);
      const isFixedConcierge =
        id === 'concierge-academic' || id === 'concierge-exam' || id === 'concierge-system';
      const nextList =
        exists || !isFixedConcierge
          ? s.doc.conciergeSessions
          : [
              ...(s.doc.conciergeSessions ?? []),
              {
                id,
                title:
                  id === 'concierge-exam'
                    ? '命题老师'
                    : id === 'concierge-system'
                      ? '系统'
                      : '教务处',
                isSystem: id === 'concierge-system',
                messages: [],
                updatedAt: new Date().toISOString(),
              },
            ];
      return {
        conciergeRunning: Boolean(s.runningTurns[ck]),
        doc: {
          ...s.doc,
          conciergeSessions: nextList,
          activeConciergeSessionId: id,
        },
      };
    });
    const state = get();
    const key = conciergeTurnKey(state.doc.id, id);
    const thread = state.doc.conciergeSessions?.find(item => item.id === id);
    if (!thread || state.runningTurns[key]) return;
    const recovery = reopenTurn(thread.messages, key);
    if (recovery?.turn) {
      threadWriter(set, state.doc.id, id)(() => recovery.messages);
      offerTurnRetry(get, recovery.turn);
      void api.saveDocument(get().doc);
    }
  },

  deleteConciergeSession: (id) => {
    // Fixed Study Concierges (`系统`, `教务处`, `命题老师`) are never deletable.
    if (id === 'concierge-system' || id === 'concierge-academic' || id === 'concierge-exam') return;
    get().mutateDocument((d) => ({
      ...d,
      conciergeSessions: (d.conciergeSessions ?? []).filter((c) => c.id !== id),
      activeConciergeSessionId:
        d.activeConciergeSessionId === id ? null : d.activeConciergeSessionId,
    }));
  },

  sendConciergePrompt: async function sendConciergePromptImpl(
    prompt: string,
    attachments?: ComposerAttachment[],
    retryState?: ConciergePromptRetryState,
  ): Promise<void> {
    const { attachments: safeAttachments, reusedSources, droppedCount } =
      prepareTurnAttachmentsForNotebook(retryState ? undefined : attachments, get().doc.sources);
    if (droppedCount > 0) {
      get().showToast('已忽略不属于当前笔记本的引用资料');
    }
    const resolved = retryState
      ? null
      : buildTurnPayloadFromAttachments(prompt, safeAttachments);
    let trimmed = retryState ? retryState.preparedPrompt : resolved!.modelPrompt.trim();
    const resolvedImages = retryState ? retryState.images : resolved!.images;
    if (!retryState && ((!trimmed && resolvedImages.length === 0) || get().conciergeRunning)) {
      return;
    }
    const nowIso = new Date().toISOString();

    const originNotebookId = retryState ? retryState.notebookId : get().doc.id;
    const activeCid = get().doc.activeConciergeSessionId;
    const targetCid = retryState?.conciergeSessionId ?? activeCid ?? 'concierge-academic';
    const targetIsSystem = targetCid === 'concierge-system';
    const cTurnKey = conciergeTurnKey(originNotebookId, targetCid);
    if (get().runningTurns[cTurnKey]) return;
    const uploadReserved = !retryState
      && safeAttachments.some(isLocalAttachment);
    if (uploadReserved) {
      set((s) => ({
        runningTurns: { ...s.runningTurns, [cTurnKey]: true },
        ...(s.doc.id === originNotebookId && s.doc.activeConciergeSessionId === targetCid
          ? { conciergeRunning: true }
          : {}),
      }));
    }
    // Persist newly uploaded attachments into Vault & `doc.sources`;
    // reuse existing `doc.sources` directly without duplicating!
    let savedSourceRefs: string[] = retryState ? retryState.savedSourceRefs : [];
    if (!retryState && safeAttachments.length > 0) {
      let newlySaved: NotebookSource[] = [];
      try {
        if (uploadReserved) newlySaved = await saveLocalAttachments(originNotebookId, safeAttachments);
      } catch (e) {
        if (uploadReserved) {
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

    if (get().doc.id !== originNotebookId) {
      if (uploadReserved) set(state => {
        const runningTurns = { ...state.runningTurns };
        delete runningTurns[cTurnKey];
        return { runningTurns };
      });
      return;
    }
    // Each visible concierge thread keeps its own conversation. The Hub
    // composer on the dashboard (no active concierge thread) is the only
    // entry point that defaults to 「教务处」; an open 系统 / 命题老师 thread
    // must send to that thread instead of being rerouted to 教务处.
    if (!retryState) {
      set((s) => {
        if (s.doc.id !== originNotebookId) return {};
        const exists = (s.doc.conciergeSessions ?? []).some((c) => c.id === targetCid);
        const nextList: ConciergeSession[] = exists
          ? s.doc.conciergeSessions ?? []
          : [
              ...(s.doc.conciergeSessions ?? []),
              {
                id: targetCid,
                title:
                  targetCid === 'concierge-exam'
                    ? '命题老师'
                    : targetIsSystem
                      ? '系统'
                      : '教务处',
                isSystem: targetIsSystem,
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
    }

    const userMsg: SessionMessage = {
      id: `cm-u-${Date.now()}`,
      role: 'user',
      text: resolved?.displayText ?? '',
      attachments: resolved && resolved.previews.length > 0 ? resolved.previews : undefined,
      createdAt: nowIso,
    };
    const assistantId = retryState ? retryState.assistantId : `cm-a-${Date.now() + 1}`;
    const recovery: ConciergePromptRetryState = {
      attemptId: newAttemptId(),
      notebookId: originNotebookId, conciergeSessionId: targetCid, assistantId,
      preparedPrompt: trimmed, images: resolvedImages, savedSourceRefs,
      userMessageId: retryState?.userMessageId ?? userMsg.id,
    };
    const assistantMsg: SessionMessage = {
      id: assistantId,
      turnRecovery: api.isTauriRuntime() ? recovery : undefined,
      role: 'assistant',
      text: '',
      timeline: [],
      createdAt: nowIso,
    };

    const reply = turnReply(assistantId);
    const appendToTarget = threadWriter(set, originNotebookId, targetCid, reply);

    const retryPlan = retryState
      ? planRetryContinuation(
          (() => {
            const currentDoc = get().doc;
            const thread = (currentDoc.conciergeSessions ?? []).find((c) => c.id === targetCid);
            return (thread?.messages ?? []).find((m) => m.id === assistantId);
          })(),
          retryState.failureWarning,
        )
      : null;
    recovery.thinkingCheckpoint = thinkingCheckpoint(get().config, retryState, retryPlan);
    const conciergeContinues = Boolean(retryPlan?.hasPartialText);
    if (get().retryPrompt?.chat?.turnKey === cTurnKey) get().clearRetry();
    if (retryPlan) {
      // Reuse the failed turn's message ids: never append another user bubble.
      appendToTarget((msgs) => {
        const base = retryPlan.continuation ? msgs
          : resetAssistantForRetry(msgs, assistantId, targetIsSystem ? 'sys-t-' : 'cm-t-');
        const resumed = restoreAssistantForRetryContinuation(base, assistantId, retryPlan);
        return resumed.map(row => row.id === assistantId ? { ...row, turnRecovery: recovery } : row);
      });
    } else {
      appendToTarget((msgs) => [...clearRecovery(msgs), userMsg, assistantMsg]);
    }
    set((s) => ({
      runningTurns: { ...s.runningTurns, [cTurnKey]: true },
      // Only reflect the "running" UI spinner when the target concierge is the one on
      // screen; a retry may be started from a session view or another hub thread.
      ...(s.doc.id === originNotebookId && s.doc.activeConciergeSessionId === targetCid
        ? { conciergeRunning: true }
        : {}),
    }));
    const userSaved = api.saveDocument(get().doc);

    const pendingCreates: Array<{
      sessionId: string;
      title: string;
      initialPrompt?: string | null;
    }> = [];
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
      return;
    }


    const initialIds = new Set(get().doc.sessions.map((s) => s.id));
    const deltaBatcher = createConciergeDeltaBatcher(appendToTarget, assistantId);
    let stopped = false;
    let finished = false;
    const progress = trackTurn(cTurnKey, deltaBatcher.flush, () => reply.save(recovery), () => {
      stopped = true;
      appendToTarget(messages => clearRecovery(finalizeAssistantPendingTools(messages, assistantId), assistantId));
      if (get().doc.id === originNotebookId) void api.saveDocument(get().doc);
      else reply.save(recovery, true);
    });
    const attempt = conciergeFailure(appendToTarget, assistantId, message => {
      get().showToast(withRetryHint(message));
      offerTurnRetry(get, { ...recovery, failureWarning: message });
    });
    const claim = nextLaunches.reserve(cTurnKey);
    try {
      const [saved] = await Promise.all([userSaved, api.flushDocumentSaves()]);
      if (!claim() || stopped) return;
      if (!saved) throw new Error('管家消息保存失败，未启动本轮，请重试');
      let turnOverviewBase =
        get().doc.id === originNotebookId ? snapshotOverviewMergeBase(get().doc) : null;
      await api.runConciergeTurn(
        trimmed,
        (ev: RuntimeEvent) => {
          if (attempt.failed || stopped) return;
          if (ev.type === 'text-delta' || ev.type === 'reasoning-delta' ||
              ev.type === 'tool-preparing' || ev.type === 'tool-started' || ev.type === 'tool-finished') progress.schedule();
          if (ev.type === 'reasoning-delta' || ev.type === 'text-delta') {
            deltaBatcher.push(ev.type === 'reasoning-delta' ? 'reasoning' : 'text', ev.delta);
            return;
          }
          deltaBatcher.flush();
          if (ev.type === 'tool-preparing' || ev.type === 'tool-started' || ev.type === 'tool-finished') {
            appendToTarget(msgs => applyToolEvent(msgs, assistantId, ev, targetIsSystem ? 'sys-t-' : 'cm-t-'));
            if (ev.type === 'tool-finished' && isApprovalTimeoutOutcome(ev.outcome)) {
              const pending = get().pendingApproval;
              if (pending) get().expireCommandApproval(pending.requestId);
            }
          } else if (ev.type === 'ui-effect') {
            if (ev.effect.kind === 'canvas-mutated') {
              const incoming = ev.effect.document;
              set((s) => {
                if (s.doc.id !== originNotebookId) {
                  const synced = syncNotebookTitleInList(s.notebooks, originNotebookId, incoming.title);
                  return synced && synced !== s.notebooks ? { notebooks: synced } : {};
                }
                const merged = turnOverviewBase
                  ? mergeOverviewFromTurn(turnOverviewBase, s.doc, incoming)
                  : null;
                if (merged) turnOverviewBase = merged.nextBase;
                const nextTitle = (merged ? merged.overview.title : incoming.title) || s.doc.title;
                const nextNotebooks = syncNotebookTitleInList(s.notebooks, originNotebookId, nextTitle);
                return {
                  ...(nextNotebooks ? { notebooks: nextNotebooks } : {}),
                  doc: {
                    ...s.doc,
                    title: nextTitle,
                    topics: merged ? merged.overview.topics : (incoming.topics ?? s.doc.topics),
                    teachingRequirements: merged
                      ? merged.overview.teachingRequirements
                      : (incoming.teachingRequirements ?? null),
                    focusLessons: merged
                      ? merged.overview.focusLessons
                      : (incoming.focusLessons ?? s.doc.focusLessons),
                    schedules: merged
                      ? merged.overview.schedules
                      : (incoming.schedules ?? s.doc.schedules),
                    examPapers: incoming.examPapers ?? s.doc.examPapers ?? [],
                    sessions: mergeIncomingSessions(s.doc.sessions, incoming.sessions, initialIds),
                    revision: Math.max(s.doc.revision, incoming.revision),
                  },
                };
              });
            } else if (ev.effect.kind === 'session-created') {
              // Creation emits only this effect. Register the Rust id immediately,
              // including when autoOpen is off and no overview update follows.
              const { sessionId, title } = ev.effect;
              set(s => {
                if (s.doc.id !== originNotebookId || s.doc.sessions.some(row => row.id === sessionId)) return s;
                const sessions = mergeIncomingSessions(s.doc.sessions, [{
                  id: sessionId,
                  title,
                  teachingMode: 'general-chat',
                  activeStage: 'none',
                  messages: [],
                  stageData: createEmptySessionStageData(sessionId, title),
                  updatedAt: new Date().toISOString(),
                }], initialIds);
                return { doc: { ...s.doc, sessions, revision: s.doc.revision + 1 } };
              });
              if (ev.effect.autoOpen) {
                pendingCreates.push({
                  sessionId: ev.effect.sessionId,
                  title: ev.effect.title,
                  initialPrompt: ev.effect.initialPrompt,
                });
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
            const deadlineRequest = normalizeCommandApprovalRequest(ev.request, Date.now())!;
            set((s) =>
              s.doc.id === originNotebookId
                ? { pendingApproval: deadlineRequest, isThinking: false, focusPose: 'caution' as const }
                : {},
            );
          } else if (ev.type === 'ask-user-required') {
            set((s) =>
              s.doc.id === originNotebookId
                ? {
                    pendingQuestion: ev.request,
                    socraticModalOpen: shouldUseSocraticModal(ev.request, s.config.teachingMode),
                  }
                : {},
            );
          } else if (ev.type === 'visual-inspect-required') {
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
          } else if (ev.type === 'error') {
            attempt.finish(ev.message);
          } else if (ev.type === 'turn-finished') {
            finished = true;
            appendToTarget(messages => clearRecovery(messages, assistantId));
            // Terminal clearing happens in finally only when this concierge
            // thread is on screen; a concurrent teaching session may own the
            // global approval/ask cards.
          }
        },
        {
          notebookId: originNotebookId,
          conciergeSessionId: targetCid,
          isSystem: targetIsSystem,
          assistantMsgId: assistantId,
          images: resolvedImages.length > 0 ? resolvedImages : null,
          retry: Boolean(retryState),
          retryContext: retryState
            ? {
                hasPartial: conciergeContinues,
                partialText: conciergeContinues ? (retryPlan?.text ?? '') : '',
                hasToolProgress: retryPlan?.hasToolProgress,
                userMessageId: retryState.userMessageId,
                attemptId: recovery.attemptId,
              }
            : null,
        },
      );
      deltaBatcher.flush();
      if (!finished && !stopped && !attempt.failed) attempt.finish('回复中断，未收到结束事件');
    } catch (err) {
      deltaBatcher.flush();
      if (!stopped) attempt.finish(String(err));
    } finally {
      progress.dispose();
      deltaBatcher.flush();
      if (stopped) return;
      if (attempt.failed && get().doc.id !== originNotebookId) reply.save(recovery);
      set((s) => {
        const nextRunning = { ...s.runningTurns };
        delete nextRunning[cTurnKey];
        const viewingSame =
          s.doc.id === originNotebookId && s.doc.activeConciergeSessionId === targetCid;
        return {
          runningTurns: nextRunning,
          ...(viewingSame
            ? {
                conciergeRunning: false,
                ...(s.viewMode === 'hub'
                  ? { pendingApproval: null, pendingQuestion: null, socraticModalOpen: false }
                  : {}),
              }
            : {}),
        };
      });
      if (get().doc.id === originNotebookId) {
        await api.saveDocument(get().doc);
        if (!attempt.failed && pendingCreates.length > 0) {
          // Fold back to Hub cleanly & jump into the newly dispatched study session (forwarding attached images!)
          set((s) => ({ doc: { ...s.doc, activeConciergeSessionId: null } }));
          for (const target of pendingCreates) {
            if (get().doc.id !== originNotebookId) break;
            if (!get().doc.sessions.some(row => row.id === target.sessionId)) continue;
            const dispatchedPrompt =
              savedSourceRefs.length > 0 && target.initialPrompt
                ? `${target.initialPrompt}\n\n[关联学习资料：\n${savedSourceRefs.join('\n')}]`
                : target.initialPrompt ?? undefined;
            await get().startNewSession(dispatchedPrompt, target.title, {
              images: resolvedImages.length > 0 ? resolvedImages : undefined,
              sessionId: target.sessionId,
            });
          }
        } else if (!attempt.failed && pendingResume) {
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
            const previousSelectiveSkills = [...(get().config.selectiveSkills ?? [])];
            const temporarySkills = [...target.skills];
            await get().updateConfigPartial({ selectiveSkills: temporarySkills });
            try {
              if (target.followUpPrompt || resolvedImages.length > 0) {
                await get().sendPrompt(
                  target.followUpPrompt ?? '请结合我新上传的资料继续讲解。',
                  false,
                  null,
                  resolvedImages.length > 0 ? resolvedImages : undefined,
                );
              }
            } finally {
              const liveSkills = get().config.selectiveSkills ?? [];
              const stillTemporary =
                liveSkills.length === temporarySkills.length &&
                liveSkills.every((skill, idx) => skill === temporarySkills[idx]);
              if (stillTemporary) {
                await get().updateConfigPartial({ selectiveSkills: previousSelectiveSkills });
              }
            }
          } else if (target.followUpPrompt || resolvedImages.length > 0) {
            await get().sendPrompt(
              target.followUpPrompt ?? '请结合我新上传的资料继续讲解。',
              false,
              null,
              resolvedImages.length > 0 ? resolvedImages : undefined,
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
    const summaryWithSource = opts?.sourceSessionId
      ? `${summary}\n\n【来源学习会话】${opts.sourceSessionId}。若本次确需安排学习任务或定时抽查，请调用 schedule_study_task 时把 sourceSessionId 传为该值，并复用已有任务、降低安排频率；同一节内容的后续补充优先 notebook_resume_session，不要新建会话。`
      : summary;

    const sysTurnKey = conciergeTurnKey(originNotebookId, sysId);
    if (get().runningTurns[sysTurnKey]) {
      const queue = pendingSystemSyncs.get(originNotebookId) ?? [];
      queue.push({
        summary,
        sourceSessionId: opts?.sourceSessionId ?? null,
        openInHub,
        userDisplayText: opts?.userDisplayText,
        toastOnDone: opts?.toastOnDone,
        images: opts?.images,
      });
      pendingSystemSyncs.set(originNotebookId, queue.slice(-8));
      return;
    }
    if (openInHub && get().retryPrompt?.chat?.turnKey === sysTurnKey) get().clearRetry();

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
    const recovery: ConciergePromptRetryState | undefined = openInHub && api.isTauriRuntime() ? {
      attemptId: newAttemptId(), notebookId: originNotebookId, conciergeSessionId: sysId,
      thinkingCheckpoint: thinkingCheckpoint(get().config),
      assistantId, userMessageId: userMsg.id, preparedPrompt: summaryWithSource,
      images: opts?.images ?? [], savedSourceRefs: [],
    } : undefined;
    const assistantMsg: SessionMessage = {
      id: assistantId,
      turnRecovery: recovery,
      role: 'assistant',
      text: '',
      timeline: [],
      createdAt: nowIso,
    };

    const reply = turnReply(assistantId);
    const appendSys = threadWriter(set, originNotebookId, sysId, reply);
    appendSys((msgs) => [...(openInHub ? clearRecovery(msgs) : msgs), userMsg, assistantMsg]);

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
      set((s) => {
        const nextRunning = { ...s.runningTurns };
        delete nextRunning[sysTurnKey];
        const viewingSys =
          s.doc.id === originNotebookId && s.doc.activeConciergeSessionId === sysId;
        return {
          runningTurns: nextRunning,
          ...(viewingSys ? { conciergeRunning: false } : {}),
        };
      });
      return;
    }

    const initialIds = new Set(get().doc.sessions.map((s) => s.id));
    const deltaBatcher = createConciergeDeltaBatcher(appendSys, assistantId);
    let stopped = false;
    let finished = false;
    const progress = recovery && trackTurn(sysTurnKey, deltaBatcher.flush, () => reply.save(recovery), () => {
      stopped = true;
      appendSys(messages => clearRecovery(finalizeAssistantPendingTools(messages, assistantId), assistantId));
      if (get().doc.id === originNotebookId) void api.saveDocument(get().doc);
      else reply.save(recovery, true);
    });
    const attempt = conciergeFailure(appendSys, assistantId, message => {
      if (recovery) offerTurnRetry(get, { ...recovery, failureWarning: message });
    });
    try {
      if (recovery) {
        const claim = nextLaunches.reserve(sysTurnKey);
        const [saved] = await Promise.all([api.saveDocument(get().doc), api.flushDocumentSaves()]);
        if (!claim() || stopped) return;
        if (!saved) throw new Error('初始化消息保存失败，请重试');
      } else {
        // Ensure debounced stage/exam/flashcard/session saves have reached Rust
        // before run_concierge_turn snapshots the notebook state.
        await api.flushDocumentSaves();
        if (stopped || get().doc.id !== originNotebookId) return;
      }
      let turnOverviewBase =
        get().doc.id === originNotebookId ? snapshotOverviewMergeBase(get().doc) : null;
      await api.runConciergeTurn(
        summaryWithSource,
        (ev: RuntimeEvent) => {
          if (attempt.failed || stopped) return;
          if (ev.type === 'text-delta' || ev.type === 'reasoning-delta' ||
              ev.type === 'tool-preparing' || ev.type === 'tool-started' || ev.type === 'tool-finished') progress?.schedule();
          if (ev.type === 'reasoning-delta' || ev.type === 'text-delta') {
            deltaBatcher.push(ev.type === 'reasoning-delta' ? 'reasoning' : 'text', ev.delta);
            return;
          }
          deltaBatcher.flush();
          if (ev.type === 'tool-preparing' || ev.type === 'tool-started' || ev.type === 'tool-finished') {
            appendSys(msgs => applyToolEvent(msgs, assistantId, ev, 'sys-t-'));
            if (ev.type === 'tool-finished' && isApprovalTimeoutOutcome(ev.outcome)) {
              const pending = get().pendingApproval;
              if (pending) get().expireCommandApproval(pending.requestId);
            }
          } else if (ev.type === 'ui-effect' && ev.effect.kind === 'canvas-mutated') {
            const incoming = ev.effect.document;
            set((s) => {
              if (s.doc.id !== originNotebookId) {
                const synced = syncNotebookTitleInList(s.notebooks, originNotebookId, incoming.title);
                return synced && synced !== s.notebooks ? { notebooks: synced } : {};
              }
              const merged = turnOverviewBase
                ? mergeOverviewFromTurn(turnOverviewBase, s.doc, incoming)
                : null;
              if (merged) turnOverviewBase = merged.nextBase;
              const nextTitle = (merged ? merged.overview.title : incoming.title) || s.doc.title;
              const nextNotebooks = syncNotebookTitleInList(s.notebooks, originNotebookId, nextTitle);
              return {
                ...(nextNotebooks ? { notebooks: nextNotebooks } : {}),
                doc: {
                  ...s.doc,
                  title: nextTitle,
                  topics: merged ? merged.overview.topics : (incoming.topics ?? s.doc.topics),
                  teachingRequirements: merged
                    ? merged.overview.teachingRequirements
                    : (incoming.teachingRequirements ?? null),
                  focusLessons: merged
                    ? merged.overview.focusLessons
                    : (incoming.focusLessons ?? s.doc.focusLessons),
                  schedules: merged
                    ? merged.overview.schedules
                    : (incoming.schedules ?? s.doc.schedules),
                  examPapers: incoming.examPapers ?? s.doc.examPapers ?? [],
                  sessions: mergeIncomingSessions(s.doc.sessions, incoming.sessions, initialIds),
                  revision: Math.max(s.doc.revision, incoming.revision),
                },
              };
            });
          } else if (ev.type === 'visual-inspect-required') {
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
          } else if (ev.type === 'error') {
            attempt.finish(ev.message);
          } else if (ev.type === 'turn-finished') {
            finished = true;
            if (recovery) appendSys(messages => clearRecovery(messages, assistantId));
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
      deltaBatcher.flush();
      if (stopped) return;
      if (!finished && !attempt.failed) attempt.finish('回复中断，未收到结束事件');
      if (get().doc.id === originNotebookId) {
        const saved = await api.saveDocument(get().doc);
        if (saved && !attempt.failed && get().doc.id === originNotebookId) {
          get().showToast(opts?.toastOnDone ?? '系统管家已自动同步更新首页进度 ✓');
        }
      }
    } catch (err) {
      deltaBatcher.flush();
      if (!stopped) attempt.finish(String(err));
    } finally {
      progress?.dispose();
      deltaBatcher.flush();
      if (stopped) {
        pendingSystemSyncs.delete(originNotebookId);
        return;
      }
      if (attempt.failed) {
        if (get().doc.id === originNotebookId) void api.saveDocument(get().doc);
        else if (recovery) reply.save(recovery);
      }
      set((s) => {
        const nextRunning = { ...s.runningTurns };
        delete nextRunning[sysTurnKey];
        const viewingSys =
          s.doc.id === originNotebookId && s.doc.activeConciergeSessionId === sysId;
        return {
          runningTurns: nextRunning,
          ...(viewingSys ? { conciergeRunning: false } : {}),
        };
      });
      const queued = pendingSystemSyncs.get(originNotebookId);
      if (queued && queued.length > 0) {
        pendingSystemSyncs.delete(originNotebookId);
        if (get().doc.id === originNotebookId) {
          const merged = coalesceQueuedSystemSyncs(queued);
          if (merged) {
            void get().triggerSystemConciergeSync(merged.summary, {
              sourceSessionId: merged.sourceSessionId,
              openInHub: merged.openInHub,
              userDisplayText: merged.userDisplayText,
              toastOnDone: merged.toastOnDone,
              images: merged.images,
            });
          }
        }
      }
    }
  },
  };
};
