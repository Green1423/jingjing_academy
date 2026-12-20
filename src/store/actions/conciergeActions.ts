/** 学习管家 Concierge 动作：会话管理、管家回合与系统触发同步、Swarm 关闭。（自 useAcademyStore.ts 原样拆分，动作体保持原逻辑） */
import type {
  ComposerAttachment,
  ConciergeSession,
  NotebookSource,
  RuntimeEvent,
  SessionMessage,
  StageKind,
  TeachingMode,
  TurnImageInput,
} from '@/types/models';
import { shouldUseSocraticModal } from '@/utils/socratic';
import { isApprovalTimeoutOutcome, normalizeCommandApprovalRequest } from '@/utils/approvalExpiry';
import { normalizeMathBoard } from '@/utils/mathboard/spec';
import { buildTurnPayloadFromAttachments, prepareTurnAttachmentsForNotebook } from '@/utils/attachments';
import {
  planRetryContinuation,
  restoreAssistantForRetryContinuation,
  withRetryHint,
} from '@/utils/retry';
import {
  appendTimelineDelta,
  failAssistantMessage,
  finalizeAssistantPendingTools,
  resetAssistantForRetry,
  upsertTimelineToolFinish,
  upsertTimelineToolStart,
} from '@/utils/messageTimeline';
import * as api from '@/api/kernel';
import { conciergeTurnKey, isAbortErrorMessage } from '../documentHelpers';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';

/** Prepared concierge request kept for a no-duplicate-bubble retry of the same turn. */
interface ConciergePromptRetryState {
  notebookId: string;
  conciergeSessionId: string;
  assistantId: string;
  preparedPrompt: string;
  images: TurnImageInput[];
  savedSourceRefs: string[];
  userMessageId: string;
  failureWarning?: string;
}

export const createConciergeActions = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  | 'dismissSwarm'
  | 'startNewConciergeSession'
  | 'openConciergeSession'
  | 'deleteConciergeSession'
  | 'sendConciergePrompt'
  | 'triggerSystemConciergeSync'
> => ({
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
    const preparedAttachments = retryState
      ? { attachments: [], droppedCount: 0 }
      : prepareTurnAttachmentsForNotebook(attachments, get().doc.sources);
    const safeAttachments = preparedAttachments.attachments;
    if (!retryState && preparedAttachments.droppedCount > 0) {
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
      && safeAttachments.some((att) => !att.existingSourceId && Boolean(att.base64Data));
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
      const newlySaved: NotebookSource[] = [];
      const reusedSources: NotebookSource[] = [];
      try {
      for (const att of safeAttachments) {
        if (att.existingSourceId) {
          const existing = (get().doc.sources ?? []).find((s) => s.id === att.existingSourceId);
          if (existing) reusedSources.push(existing);
          continue;
        }
        if (!att.base64Data) continue;
        const saved = await api.saveUploadedStudyMaterial(
          originNotebookId,
          att.name,
          att.mediaType || null,
          att.base64Data,
        );
        newlySaved.push(saved);
      }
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
    const assistantMsg: SessionMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
      timeline: [],
      createdAt: nowIso,
    };

    const appendToTarget = (fn: (msgs: SessionMessage[]) => SessionMessage[]) => {
      set((s) => {
        if (s.doc.id !== originNotebookId) return {};
        return {
          doc: {
            ...s.doc,
            conciergeSessions: (s.doc.conciergeSessions ?? []).map((c) =>
              c.id === targetCid
                ? { ...c, messages: fn(c.messages), updatedAt: new Date().toISOString() }
                : c,
            ),
          },
        };
      });
    };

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
    const conciergeContinues = Boolean(retryPlan?.hasPartialText);
    if (retryState) {
      // Reuse the failed turn's message ids: never append another user bubble.
      appendToTarget((msgs) =>
        conciergeContinues && retryPlan
          ? restoreAssistantForRetryContinuation(msgs, assistantId, retryPlan)
          : resetAssistantForRetry(msgs, assistantId, 'cm-t-'),
      );
    } else {
      appendToTarget((msgs) => [...msgs, userMsg, assistantMsg]);
    }
    set((s) => ({
      runningTurns: { ...s.runningTurns, [cTurnKey]: true },
      // Only reflect the "running" UI spinner when the target concierge is the one on
      // screen; a retry may be started from a session view or another hub thread.
      ...(s.doc.id === originNotebookId && s.doc.activeConciergeSessionId === targetCid
        ? { conciergeRunning: true }
        : {}),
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

    let attemptFailed = false;
    let retryOffered = false;
    const retryStateForNext: ConciergePromptRetryState = retryState ?? {
      notebookId: originNotebookId,
      conciergeSessionId: targetCid,
      assistantId,
      preparedPrompt: trimmed,
      images: resolvedImages,
      savedSourceRefs,
      userMessageId: userMsg.id,
    };
    const offerConciergeRetry = () => {
      retryOffered = true;
      get().offerRetry('重新发送管家消息', async () => {
        if (get().doc.id !== originNotebookId) {
          offerConciergeRetry();
          get().showToast('请先返回原笔记本，再重试这条管家消息');
          return;
        }
        if (get().runningTurns[cTurnKey] || get().conciergeRunning) {
          // Never overlap turns; keep the retry offered for a later click.
          offerConciergeRetry();
          return;
        }
        await sendConciergePromptImpl(
          retryStateForNext.preparedPrompt,
          undefined,
          retryStateForNext,
        );
      });
    };

    try {
      await api.runConciergeTurn(
        trimmed,
        (ev: RuntimeEvent) => {
          if (ev.type === 'reasoning-delta') {
            appendToTarget((msgs) =>
              msgs.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      reasoning: (m.reasoning ?? '') + ev.delta,
                      timeline: appendTimelineDelta(m.timeline, 'reasoning', ev.delta),
                    }
                  : m,
              ),
            );
          } else if (ev.type === 'text-delta') {
            appendToTarget((msgs) =>
              msgs.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      text: m.text + ev.delta,
                      timeline: appendTimelineDelta(m.timeline, 'text', ev.delta),
                    }
                  : m,
              ),
            );
          } else if (ev.type === 'tool-started') {
            appendToTarget((msgs) =>
              msgs.map((m) =>
                m.id === assistantId
                  ? { ...m, timeline: upsertTimelineToolStart(m.timeline, ev.id, ev.name) }
                  : m,
              ),
            );
          } else if (ev.type === 'tool-finished') {
            appendToTarget((msgs) => [
              ...msgs.map((m) =>
                m.id === assistantId
                  ? { ...m, timeline: upsertTimelineToolFinish(m.timeline, ev.outcome) }
                  : m,
              ),
              {
                id: `cm-t-${ev.outcome.toolCallId}`,
                role: 'tool',
                toolName: ev.outcome.toolName,
                text: ev.outcome.content,
                isError: ev.outcome.isError,
                createdAt: new Date().toISOString(),
              },
            ]);
            if (isApprovalTimeoutOutcome(ev.outcome)) {
              const pending = get().pendingApproval;
              if (pending) get().expireCommandApproval(pending.requestId);
            }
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
                    examPapers: incoming.examPapers ?? s.doc.examPapers ?? [],
                    notes: incoming.notes ?? s.doc.notes,
                    activeNoteId: incoming.activeNoteId ?? s.doc.activeNoteId,
                    mathBoard: normalizeMathBoard(incoming.mathBoard ?? s.doc.mathBoard, incoming.title || s.doc.title),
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
            const deadlineRequest = normalizeCommandApprovalRequest(ev.request, Date.now())!;
            set((s) =>
              s.doc.id === originNotebookId
                ? { pendingApproval: deadlineRequest, isThinking: false, focusPose: 'caution' as const }
                : {},
            );
          } else if (ev.type === 'ask-user-required') {
            set((s) => ({
              pendingQuestion: ev.request,
              socraticModalOpen: shouldUseSocraticModal(ev.request, s.config.teachingMode),
            }));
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
            if (!isAbortErrorMessage(ev.message)) {
              attemptFailed = true;
              retryStateForNext.failureWarning = ev.message;
              appendToTarget((msgs) => failAssistantMessage(msgs, assistantId, ev.message));
              get().showToast(withRetryHint(ev.message));
              if (!retryOffered) offerConciergeRetry();
            } else {
              appendToTarget((msgs) =>
                finalizeAssistantPendingTools(msgs, assistantId, '工具调用已中止，未返回结果。'),
              );
            }
          } else if (ev.type === 'turn-finished') {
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
                userMessageId: retryState.userMessageId,
              }
            : null,
        },
      );
    } catch (err) {
      const msg = String(err);
      if (!isAbortErrorMessage(msg)) {
        attemptFailed = true;
        retryStateForNext.failureWarning = msg;
        appendToTarget((msgs) => failAssistantMessage(msgs, assistantId, msg));
        get().showToast(withRetryHint(msg));
        if (!retryOffered) offerConciergeRetry();
      } else {
        appendToTarget((msgs) =>
          finalizeAssistantPendingTools(msgs, assistantId, '工具调用已中止，未返回结果。'),
        );
      }
    } finally {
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
        if (!attemptFailed && pendingCreate) {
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
            images: resolvedImages.length > 0 ? resolvedImages : undefined,
          });
        } else if (!attemptFailed && pendingResume) {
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
            const previousSelectiveSkills = get().config.selectiveSkills ?? [];
            await get().updateConfigPartial({ selectiveSkills: target.skills });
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
              await get().updateConfigPartial({ selectiveSkills: previousSelectiveSkills });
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
      timeline: [],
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
      return;
    }

    try {
      await api.runConciergeTurn(
        summaryWithSource,
        (ev: RuntimeEvent) => {
          if (ev.type === 'reasoning-delta') {
            appendSys((msgs) =>
              msgs.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      reasoning: (m.reasoning ?? '') + ev.delta,
                      timeline: appendTimelineDelta(m.timeline, 'reasoning', ev.delta),
                    }
                  : m,
              ),
            );
          } else if (ev.type === 'text-delta') {
            appendSys((msgs) =>
              msgs.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      text: m.text + ev.delta,
                      timeline: appendTimelineDelta(m.timeline, 'text', ev.delta),
                    }
                  : m,
              ),
            );
          } else if (ev.type === 'tool-started') {
            appendSys((msgs) =>
              msgs.map((m) =>
                m.id === assistantId
                  ? { ...m, timeline: upsertTimelineToolStart(m.timeline, ev.id, ev.name) }
                  : m,
              ),
            );
          } else if (ev.type === 'tool-finished') {
            appendSys((msgs) => [
              ...msgs.map((m) =>
                m.id === assistantId
                  ? { ...m, timeline: upsertTimelineToolFinish(m.timeline, ev.outcome) }
                  : m,
              ),
              {
                id: `sys-t-${ev.outcome.toolCallId}`,
                role: 'tool',
                toolName: ev.outcome.toolName,
                text: ev.outcome.content,
                isError: ev.outcome.isError,
                createdAt: new Date().toISOString(),
              },
            ]);
            if (isApprovalTimeoutOutcome(ev.outcome)) {
              const pending = get().pendingApproval;
              if (pending) get().expireCommandApproval(pending.requestId);
            }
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
                  examPapers: incoming.examPapers ?? s.doc.examPapers ?? [],
                  notes: incoming.notes ?? s.doc.notes,
                  activeNoteId: incoming.activeNoteId ?? s.doc.activeNoteId,
                  mathBoard: normalizeMathBoard(incoming.mathBoard ?? s.doc.mathBoard, incoming.title || s.doc.title),
                  revision: incoming.revision,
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
            if (!isAbortErrorMessage(ev.message)) {
              appendSys((msgs) => failAssistantMessage(msgs, assistantId, ev.message));
            } else {
              appendSys((msgs) =>
                finalizeAssistantPendingTools(msgs, assistantId, '工具调用已中止，未返回结果。'),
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
    } catch (err) {
      // Non-blocking background sync: settle the assistant row, but never toast.
      const msg = String(err);
      appendSys((msgs) =>
        isAbortErrorMessage(msg)
          ? finalizeAssistantPendingTools(msgs, assistantId, '工具调用已中止，未返回结果。')
          : failAssistantMessage(msgs, assistantId, msg),
      );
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
});
