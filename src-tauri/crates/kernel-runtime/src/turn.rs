//! The teaching turn loop (`run_turn`). Provider adapters own the stream retry
//! budget; the runtime only issues explicit context-compaction/image recovery
//! requests and never wraps ordinary stream calls in a second retry loop.

use super::*;
use crate::sessions::{
    hydrated_conversation_state, install_system_head, rotate_step_history, session_turn_key,
    retry_continuation_reminder, strip_retry_continuation_reminders, PendingRetryState,
    TurnRetryRequest,
};
use crate::turn_context::build_user_turn_message;
use crate::visual_feedback::strip_visual_inspect_images;
use chrono::Utc;
use futures_util::StreamExt;
use kernel_llm::types::*;
use kernel_prompt::PromptAssembler;
use kernel_skills::SkillRegistry;
use kernel_tools::{
    AskUserRequest, CommandApprovalRequest, StudyToolContext, StudyUiEffect, SwarmUpdateEvent,
    ToolOutcome, ToolRole,
};
use kernel_vault::{SessionMessage, StageKind, TeachingMode};
use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Instant;
use tokio::sync::{mpsc, RwLock};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

/// Follow-up branches may answer/edit locally with ordinary prompts, but an
/// automatic next-Step/speculative generation request must never start a model
/// turn. Teaching-task branches are separate lessons and may advance only when
/// the learner explicitly triggers their manual Next.
pub(crate) fn automatic_branch_turn_blocked(
    is_branch: bool,
    is_teaching_task: bool,
    is_next_step: bool,
    require_step_commit: bool,
) -> bool {
    is_branch && !is_teaching_task && (is_next_step || require_step_commit)
}

impl AcademyRuntime {
    pub async fn run_turn(
        self: &Arc<Self>,
        user_prompt: String,
        is_next_step: bool,
        require_step_commit: bool,
        branch_parent_step: Option<u32>,
        notebook_id: Option<String>,
        session_id: Option<String>,
        assistant_msg_id: Option<String>,
        images: Option<Vec<TurnImageInput>>,
        retry: Option<TurnRetryRequest>,
        tx: mpsc::Sender<RuntimeEvent>,
    ) {
        let live_doc_snap = self.document.read().await.clone();
        let origin_doc_id = notebook_id.unwrap_or_else(|| live_doc_snap.id.clone());
        let origin_session_id = session_id.or_else(|| live_doc_snap.active_session_id.clone());
        let turn_key = session_turn_key(&origin_doc_id, origin_session_id.as_deref());
        let guard_view = live_doc_snap
            .sessions
            .iter()
            .find(|session| Some(session.id.as_str()) == origin_session_id.as_deref())
            .and_then(|session| session.view_state.as_ref());
        let guard_is_branch = guard_view
            .and_then(|view| view.get("branchParentSessionId"))
            .and_then(|value| value.as_str())
            .is_some_and(|parent| !parent.is_empty());
        let guard_is_teaching_task = guard_view
            .and_then(|view| view.get("branchKind"))
            .and_then(|value| value.as_str())
            == Some("teaching-task");
        if automatic_branch_turn_blocked(
            guard_is_branch,
            guard_is_teaching_task,
            is_next_step,
            require_step_commit,
        ) {
            let message = "BRANCH_AUTO_BLOCKED：追问分支只用于答疑和局部修改，后端已拦截自动生成下一步；请返回主线后手动继续。".to_string();
            let _ = tx.send(RuntimeEvent::Error { message }).await;
            let _ = tx
                .send(RuntimeEvent::TurnFinished {
                    step_committed: false,
                    handover: false,
                    lesson_completed: false,
                })
                .await;
            return;
        }

        // Only cancel a previous run of THIS EXACT session — NEVER interrupt other sessions or concierge!
        let (run_id, cancel) = self.register_turn_cancel(&turn_key).await;

        let prefetched = self
            .try_apply_prefetched_turn(
                is_next_step,
                branch_parent_step,
                &user_prompt,
                turn_key.clone(),
                origin_doc_id.clone(),
                origin_session_id.clone(),
                assistant_msg_id.clone(),
                &tx,
                run_id,
                &cancel,
            )
            .await;
        if prefetched {
            return;
        }
        if cancel.is_cancelled() {
            // User pressed Stop while Next was waiting for an in-flight prefetch;
            // do not start a real turn or apply the speculative Step afterward.
            self.clear_turn_cancel(&turn_key, run_id).await;
            return;
        }

        self.invalidate_prefetch().await;

        let cfg = self.config.read().await.clone();
        // Counters belong to THIS AI session only. Background branches update
        // their own row and never overwrite the active learner's bottom bar.
        self.session_telemetry_entry(&turn_key, &cfg, Some(&origin_doc_id), origin_session_id.as_deref()).await;
        let turn_num = {
            let mut all = self.session_telemetry.write().await;
            let tel = all.get_mut(&turn_key).expect("session telemetry initialized");
            tel.turn_count += 1;
            tel.turn_count
        };
        let _ = tx.send(RuntimeEvent::TurnStarted { turn: turn_num }).await;

        let origin_view_state = live_doc_snap
            .sessions
            .iter()
            .find(|session| Some(session.id.as_str()) == origin_session_id.as_deref())
            .and_then(|session| session.view_state.as_ref());
        let origin_is_branch = origin_view_state
            .and_then(|view| view.get("branchParentSessionId"))
            .and_then(|value| value.as_str())
            .is_some_and(|parent| !parent.is_empty());
        let is_teaching_branch = origin_view_state
            .and_then(|view| view.get("branchKind"))
            .and_then(|value| value.as_str())
            == Some("teaching-task");
        // Role is fixed for the whole turn. A branch may never become a teacher
        // or regain delegation/Step-commit tools after a stage switch.
        let tool_role = if is_teaching_branch {
            ToolRole::TeachingBranch
        } else if origin_is_branch || branch_parent_step.is_some() {
            ToolRole::StepFollowup
        } else {
            ToolRole::Teacher
        };

        let mut assembler = PromptAssembler::new();
        assembler.set_variable("model", &cfg.model);
        if let Some(parent_step) = branch_parent_step {
            assembler.register_section(kernel_prompt::PromptSection {
                name: "mode:branch".into(),
                order: 500,
                text: format!(
                    "当前角色是 Step {parent_step} 的独立追问协作者，不是主线讲师。标准流程：先准确回答用户卡点（附必要推导）→ 仅在当前分支内按需修改画布/导图/笔记等学习内容 → 用一两句确认结论。角色工具仅含当前模式的协作/阅读/出题工具；`delegate_teaching_task`、`commit_step`、`move_step`、`delete_step`、`handover_control` 已被严格移除，调用会被 TOOL_NOT_ALLOWED 拒绝，也绝不能声称已推进主线 Step。临时随堂检查可用 `ask_user`；明确要求正式小测时用 `exam_create_paper` 收入共享试题集，不要只列裸题。"
                ),
                interpolate: false,
                complete: false,
            });
        } else if is_teaching_branch {
            assembler.register_section(kernel_prompt::PromptSection {
                name: "mode:branch-task".into(),
                order: 500,
                text: "当前角色是教学支线制作讲师。用户消息已给出完整【课程安排】与【本次具体教学任务】。标准工作流：① 阅读目标舞台、已有文件和必要资料 → ② 本回合只制作系统分配的当前一个 Step，优先把当前知识组拆小，不要把整节内容都堆进首步 → ③ 画布新建的每张卡必须传 connectFrom=已有卡 id（系统自动连边），并用 stage_point_and_say 对本次新建/更新的每张卡逐张写正式教学讲稿（bubble 是界面展示：数学公式/符号用标准 $...$ / $$...$$，保留变量与推导；绝不为 TTS 改写成纯汉字口语稿） → ④ 只调用一次 commit_step 提交并结束本回合，等待学习者手动下一步。**教学支线首步必须 isFinal:false**：首步不能结束整节，即使已写完一批内容，系统也会把提前填写的 isFinal/completed=true 纠正为 false；至少再用一个后续 Step（续篇、例题或小结）讲清后才能标记完成。之后按学习者手动 Next 继续一个 Step。Slide 先完整备课再按开讲指令逐 Step。禁止一次提交多个 Step、自行填写 stepBadge/S1/S2 或自行声明已完成后续 Step；不要把未连接的卡留给学习者。角色仅保留当前教学阶段的生产、讲解和提交工具：delegate_teaching_task、open_teaching_stage、move_step、delete_step、handover_control、ask_user、swarm_dispatch、exam_grade_submission 不在工具集中且会被 TOOL_NOT_ALLOWED 拒绝。不得委派或嵌套；每个模型回合仅交付一个完整 Step；若自检命令失败，保留已提交成果并报告失败点。".into(),
                interpolate: false,
                complete: false,
            });
        }

        // Snapshot an isolated working document for THIS (notebook, session) so concurrent
        // background sessions never collide with the user navigating to another session or notebook!
        let doc_snapshot = self
            .snapshot_turn_doc(&origin_doc_id, origin_session_id.as_deref())
            .await;
        // Advancement turns are transactional: tools may draft the next Step on
        // this private copy, but neither UI nor persistence may publish those
        // edits unless commit_step succeeds. A failed/partial draft must never
        // mutate the Step the learner is currently reading.
        let origin_turn_doc = doc_snapshot.clone();
        let staged_next_step = require_step_commit && branch_parent_step.is_none();
        let mut staged_ui_effects: Vec<StudyUiEffect> = Vec::new();
        let turn_doc = Arc::new(RwLock::new(doc_snapshot.clone()));
        // Clear previous step's stale bubble at the start of every new turn so Step N's
        // narration (especially the final step!) is never blocked or shadowed by Step N-1.
        let mut initial_focus = self.focus.read().await.clone();
        let pre_turn_focus = initial_focus.clone();
        initial_focus.bubble = None;
        // Beats belong to one Step; a new real turn starts with a clean trail.
        initial_focus.narration_beats.clear();
        let turn_focus = Arc::new(RwLock::new(initial_focus));

        let mut session_state = self
            .load_or_hydrate_session_state(
                &turn_key,
                &doc_snapshot,
                origin_session_id.as_deref(),
                cfg.teaching_mode,
            )
            .await;
        // Always respect THIS session's own persisted teaching_mode so other sessions never bleed in!
        let active_teaching_mode = doc_snapshot
            .sessions
            .iter()
            .find(|s| Some(s.id.as_str()) == origin_session_id.as_deref())
            .map(|s| s.teaching_mode)
            .unwrap_or(session_state.teaching_mode);
        session_state.teaching_mode = active_teaching_mode;
        if session_state.core_direction.is_none() {
            if let Some(direction) = crate::sessions::derive_core_direction(
                &doc_snapshot,
                origin_session_id.as_deref(),
                &user_prompt,
            ) {
                session_state.core_direction = Some(direction);
                // Existing persisted sessions gain the pinned tail by rebuilding
                // their head once; new sessions already rebuild on first turn.
                session_state.committed_prompt.needs_rebuild = true;
            }
        }

        let workspace_root = self
            .apply_canvas_context(&mut assembler, &doc_snapshot, active_teaching_mode)
            .await;
        if let Some(direction) = session_state.core_direction.as_deref() {
            assembler.register_section(kernel_prompt::PromptSection {
                name: "session:core-direction".into(),
                // Immediately after the universal system prompt, before dynamic
                // branch/mode reminders; part of history[0], never compacted.
                order: 100,
                text: format!("本会话核心方向（长期保持）：{direction}"),
                interpolate: false,
                complete: false,
            });
        }

        let mut new_msgs: Vec<Message> = Vec::new();
        if let Ok((is_head, Some(sys_msg))) =
            assembler.compute_system_update(&mut session_state.committed_prompt)
        {
            if is_head {
                install_system_head(&mut session_state.history, sys_msg);
            } else {
                new_msgs.push(sys_msg);
            }
        }
        if let Some(ctx_msg) =
            assembler.compute_runtime_context_delta(&mut session_state.last_runtime_ctx)
        {
            new_msgs.push(ctx_msg);
        }
        {
            let reg = self.skills.read().await;
            if let Some(cat) = reg.render_catalog_delta(&mut session_state.last_skill_hash) {
                new_msgs.push(Message::user_reminder("skill-catalog", cat));
            }
            // Proactive Mode-Aware Skill Injection: ONLY inject the active mode's single skill
            // (plus any explicitly requested selective_skills from Study Concierge — never dump all!)
            let mode_skill_name = active_teaching_mode.skill_name();
            if session_state.last_injected_mode_skill.as_deref() != Some(mode_skill_name) {
                if let Ok(loaded) = reg.load(mode_skill_name, true) {
                    new_msgs.push(Message::user_reminder(
                        "teaching-mode-skill",
                        SkillRegistry::render_skill_content(&loaded),
                    ));
                    session_state.last_injected_mode_skill = Some(mode_skill_name.to_string());
                }
                for extra in &cfg.selective_skills {
                    if extra != mode_skill_name {
                        if let Ok(loaded) = reg.load(extra, true) {
                            new_msgs.push(Message::user_reminder(
                                "concierge-selective-skill",
                                SkillRegistry::render_skill_content(&loaded),
                            ));
                        }
                    }
                }
            }
            for invoked in reg.resolve_user_gestures(&user_prompt) {
                new_msgs.push(Message::user_reminder("skill-invocation", invoked));
            }
        }

        let retry_requested = retry.is_some();
        let retry_ctx = retry.unwrap_or_default();
        if !retry_requested {
            session_state.pending_retry = None;
        }
        strip_retry_continuation_reminders(&mut session_state.history);
        let pending_retry = session_state.pending_retry.clone();
        let resuming_pending = retry_requested
            && pending_retry
                .as_ref()
                .is_some_and(|pending| pending.prompt == user_prompt);
        let user_msg = build_user_turn_message(&user_prompt, images);
        let user_turn_message = user_msg.clone();
        if resuming_pending {
            // The failed turn's user prompt is already in durable history. Continue
            // from its saved partial assistant/tool context instead of appending it twice.
            if pending_retry
                .as_ref()
                .is_some_and(|pending| !pending.partial_text.trim().is_empty())
            {
                new_msgs.push(retry_continuation_reminder());
            }
            self.append_session_jsonl("user/retry", &serde_json::json!({ "retry": true }));
        } else if retry_requested {
            // Cold-restart compatibility (no live pending marker): remove only the
            // terminal warning placeholder, then reconstruct from explicit context.
            while session_state
                .history
                .last()
                .is_some_and(|last| {
                    last.role == MessageRole::Assistant
                        && last.plain_text().trim_start().starts_with('⚠')
                })
            {
                session_state.history.pop();
            }
            let partial = if retry_ctx.has_partial {
                retry_ctx.partial_text.clone().unwrap_or_default()
            } else {
                String::new()
            };
            if !partial.trim().is_empty() {
                let already_last = session_state.history.last().is_some_and(|last| {
                    last.role == MessageRole::Assistant && last.plain_text() == partial
                });
                if !already_last {
                    new_msgs.push(Message {
                        role: MessageRole::Assistant,
                        content: vec![ContentBlock::Text { text: partial }],
                        tool_call_id: None,
                        is_error: Some(false),
                        source_kind: None,
                    });
                }
                new_msgs.push(retry_continuation_reminder());
            } else if !session_state
                .history
                .last()
                .is_some_and(|last| last.role == MessageRole::User && last.plain_text() == user_prompt)
            {
                new_msgs.push(user_msg);
            }
            self.append_session_jsonl("user/retry", &serde_json::json!({ "retry": true }));
        } else {
            self.append_session_jsonl("user/message", &serde_json::json!({ "text": user_prompt }));
            new_msgs.push(user_msg);
        }
        let my_epoch = self.history_epoch.load(Ordering::SeqCst);
        session_state.history.extend(new_msgs);
        let mut local_history = session_state.history.clone();

        let (approval_tx, mut approval_rx) = mpsc::channel::<CommandApprovalRequest>(8);
        let tx_for_approvals = tx.clone();
        tokio::spawn(async move {
            while let Some(req) = approval_rx.recv().await {
                if tx_for_approvals
                    .send(RuntimeEvent::CommandApprovalRequired { request: req })
                    .await
                    .is_err()
                {
                    break;
                }
            }
        });

        let (ask_tx, mut ask_rx) = mpsc::channel::<AskUserRequest>(8);
        let tx_for_asks = tx.clone();
        tokio::spawn(async move {
            while let Some(req) = ask_rx.recv().await {
                if tx_for_asks
                    .send(RuntimeEvent::AskUserRequired { request: req })
                    .await
                    .is_err()
                {
                    break;
                }
            }
        });

        let (swarm_tx, mut swarm_rx) = mpsc::channel::<SwarmUpdateEvent>(16);
        let tx_for_swarm = tx.clone();
        tokio::spawn(async move {
            while let Some(update) = swarm_rx.recv().await {
                if tx_for_swarm
                    .send(RuntimeEvent::SwarmUpdate { update })
                    .await
                    .is_err()
                {
                    break;
                }
            }
        });

        let tool_ctx = StudyToolContext {
            document: Arc::clone(&turn_doc),
            skills: Arc::clone(&self.skills),
            current_focus: Arc::clone(&turn_focus),
            auth: Arc::clone(&self.auth),
            http: self.http.clone(),
            workspace_root,
            approval_gate: Arc::clone(&self.approval_gate),
            approval_tx: Some(approval_tx),
            ask_user_gate: Arc::clone(&self.ask_user_gate),
            ask_user_tx: Some(ask_tx),
            llm: Some(Arc::clone(&self.llm)),
            active_provider: cfg.provider.clone(),
            active_model: cfg.model.clone(),
            web_search_provider: cfg.web_search_provider.clone(),
            swarm_tx: Some(swarm_tx),
            cards_inserted_this_step: Arc::new(AtomicUsize::new(0)),
            nodes_inserted_this_step: Arc::new(AtomicUsize::new(0)),
            step_commits_this_turn: Arc::new(AtomicUsize::new(0)),
            new_mindmap_node_this_step: Arc::new(std::sync::Mutex::new(None)),
            new_canvas_cards_this_step: Arc::new(std::sync::Mutex::new(Vec::new())),
            prefetch: false,
            origin_is_branch,
            is_teaching_branch,
            teaching_branches_this_turn: Arc::new(AtomicUsize::new(0)),
        };

        // Proactive Mode-Aware Tool Injection: pass curated tool subset for active TeachingMode
        let mut mode_tools = self.tools.schemas_for_role(active_teaching_mode, tool_role);

        let mut step_committed = false;
        let mut handover = false;
        let mut lesson_completed = false;
        let mut launched_stage: Option<StageKind> = None;
        let mut current_mode = active_teaching_mode;
        let mut reset_context_after_stage_switch = false;
        let mut accumulated_text = String::new();
        let mut accumulated_reasoning = String::new();
        let mut tool_session_msgs: Vec<SessionMessage> = Vec::new();
        let asst_msg_id = assistant_msg_id
            .unwrap_or_else(|| format!("a-bg-{}", &Uuid::new_v4().to_string()[..8]));
        let mut thinking_started_at: Option<Instant> = None;
        let mut thinking_duration_sec: Option<f64> = None;
        let mut visual_inspect_counts: HashMap<String, u8> = HashMap::new();

        for _sub_step in 0..24 {
            let mut substream_text = String::new();
            if cancel.is_cancelled() {
                break;
            }
            // Automatic compaction is driven by the estimated prompt tokens against
            // THIS model's real window (minus output reserve), never by the global
            // telemetry percentage. Checked before every model call because tool
            // results appended earlier in this loop also count toward the window.
            if let Some(report) = self
                .auto_compact_for_turn(
                    &cfg,
                    &origin_doc_id,
                    origin_session_id.as_deref(),
                    &turn_key,
                    &mut session_state,
                    &mut local_history,
                    &mode_tools,
                    false,
                )
                .await
            {
                let _ = tx.send(RuntimeEvent::Compacted { report }).await;
            }
            let req = GenerateRequest {
                provider: cfg.provider.clone(),
                model: cfg.model.clone(),
                messages: local_history.clone(),
                tools: mode_tools.clone(),
                max_tokens: max_tokens_for_effort(cfg.reasoning_effort),
                reasoning_effort: cfg.reasoning_effort,
                session_id: Some(turn_key.clone()),
            };

            let started = Instant::now();
            let mut stream_res = self.request_provider_stream(req, cancel.clone()).await;
            // Provider rejected the prompt as too large: compact with the same
            // transactional helper once and retry this step exactly once. If there is
            // nothing to compact (or the summary fails) the original error surfaces.
            if let Err(err) = &stream_res {
                if err.code == LlmFailureCode::ContextWindowExceeded && !cancel.is_cancelled() {
                    if let Some(report) = self
                        .auto_compact_for_turn(
                            &cfg,
                            &origin_doc_id,
                            origin_session_id.as_deref(),
                            &turn_key,
                            &mut session_state,
                            &mut local_history,
                            &mode_tools,
                            true,
                        )
                        .await
                    {
                        let _ = tx.send(RuntimeEvent::Compacted { report }).await;
                        let retry_req = GenerateRequest {
                            provider: cfg.provider.clone(),
                            model: cfg.model.clone(),
                            messages: local_history.clone(),
                            tools: mode_tools.clone(),
                            max_tokens: max_tokens_for_effort(cfg.reasoning_effort),
                            reasoning_effort: cfg.reasoning_effort,
                            session_id: Some(turn_key.clone()),
                        };
                        stream_res = self.request_provider_stream(retry_req, cancel.clone()).await;
                    }
                }
            }
            // Graceful fallback for text-only models that reject visual-inspect image blocks:
            // strip images while keeping the programmatic overflow/overlap diagnostics text and retry once!
            if let Err(ref e) = stream_res {
                let err_lower = e.message.to_lowercase();
                if e.code == LlmFailureCode::InvalidRequest
                    && (err_lower.contains("image")
                        || err_lower.contains("vision")
                        || err_lower.contains("multimodal")
                        || err_lower.contains("unsupported"))
                    && strip_visual_inspect_images(&mut local_history)
                {
                    let retry_req = GenerateRequest {
                        provider: cfg.provider.clone(),
                        model: cfg.model.clone(),
                        messages: local_history.clone(),
                        tools: mode_tools.clone(),
                        max_tokens: max_tokens_for_effort(cfg.reasoning_effort),
                        reasoning_effort: cfg.reasoning_effort,
                        session_id: Some(turn_key.clone()),
                    };
                    stream_res = self.request_provider_stream(retry_req, cancel.clone()).await;
                }
            }
            let mut stream = match stream_res {
                Ok(s) => s,
                Err(e) => {
                    if cancel.is_cancelled() {
                        self.clear_turn_cancel(&turn_key, run_id).await;
                        return;
                    }
                    if e.code != LlmFailureCode::Aborted && !cancel.is_cancelled() {
                        let _ = tx
                            .send(RuntimeEvent::Error {
                                message: e.to_string(),
                            })
                            .await;
                    }
                    strip_retry_continuation_reminders(&mut local_history);
                    if !substream_text.trim().is_empty() {
                        local_history.push(Message {
                            role: MessageRole::Assistant,
                            content: vec![ContentBlock::Text {
                                text: substream_text.clone(),
                            }],
                            tool_call_id: None,
                            is_error: Some(false),
                            source_kind: None,
                        });
                    }
                    let previous_partial = session_state
                        .pending_retry
                        .as_ref()
                        .map(|pending| pending.partial_text.clone())
                        .unwrap_or_default();
                    session_state.pending_retry = Some(PendingRetryState {
                        prompt: user_prompt.clone(),
                        assistant_msg_id: Some(asst_msg_id.clone()),
                        partial_text: format!("{previous_partial}{substream_text}"),
                    });
                    session_state.history = local_history;
                    session_state.teaching_mode = current_mode;
                    self.session_states
                        .write()
                        .await
                        .insert(turn_key.clone(), session_state.clone());
                    self.store_session_state(&turn_key, &session_state);
                    self.clear_turn_cancel(&turn_key, run_id).await;
                    let _ = tx
                        .send(RuntimeEvent::TurnFinished {
                            step_committed: false,
                            handover: false,
                            lesson_completed: false,
                        })
                        .await;
                    return;
                }
            };

            let mut assembler_blk = BlockAssembler::default();
            let mut announced_thinking = false;
            let mut last_usage: Option<TokenUsage> = None;
            let mut stream_failed = false;

            while let Some(item) = stream.next().await {
                match item {
                    Ok(chunk) => {
                        assembler_blk.push(&chunk);
                        match &chunk {
                            StreamChunk::ReasoningDelta { delta, .. } => {
                                if !announced_thinking {
                                    announced_thinking = true;
                                    if thinking_started_at.is_none() {
                                        thinking_started_at = Some(Instant::now());
                                    }
                                    let _ = tx.send(RuntimeEvent::ThinkingStarted).await;
                                }
                                accumulated_reasoning.push_str(delta);
                                let _ = tx
                                    .send(RuntimeEvent::ReasoningDelta {
                                        delta: delta.clone(),
                                    })
                                    .await;
                            }
                            StreamChunk::TextDelta { delta, .. } => {
                                if let Some(st) = thinking_started_at.take() {
                                    thinking_duration_sec =
                                        Some(st.elapsed().as_secs_f64().max(1.0).round());
                                }
                                accumulated_text.push_str(delta);
                                substream_text.push_str(delta);
                                let _ = tx
                                    .send(RuntimeEvent::TextDelta {
                                        delta: delta.clone(),
                                    })
                                    .await;
                            }
                            StreamChunk::ToolCallStart { id, name, .. } => {
                                let _ = tx
                                    .send(RuntimeEvent::ToolStarted {
                                        id: id.clone(),
                                        name: name.clone(),
                                    })
                                    .await;
                            }
                            StreamChunk::Usage { usage } => {
                                last_usage = Some(usage.clone());
                                let elapsed = started.elapsed().as_secs_f64().max(0.05);
                                let mut all = self.session_telemetry.write().await;
                                let tel = all.get_mut(&turn_key).expect("session telemetry initialized");
                                tel.total_tokens = usage.total_tokens();
                                tel.tokens_per_sec = usage.output_tokens as f64 / elapsed;
                                tel.cache_hit_pct = usage.cache_hit_rate();
                                let window =
                                    crate::context_budget::effective_context_window(&cfg) as f64;
                                tel.context_usage_pct =
                                    ((usage.total_tokens() as f64 / window.max(1.0)) * 100.0)
                                        .min(100.0);
                                let stats_snapshot = tel.clone();
                                drop(all);
                                let _ = tx
                                    .send(RuntimeEvent::Telemetry { stats: stats_snapshot })
                                    .await;
                            }
                            _ => {}
                        }
                    }
                    Err(e) => {
                        if e.code != LlmFailureCode::Aborted && !cancel.is_cancelled() {
                            let _ = tx
                                .send(RuntimeEvent::Error {
                                    message: e.to_string(),
                                })
                                .await;
                        }
                        // A mid-stream failure is NOT a normal EOF: never turn a partial
                        // assistant message into tool calls or continue the agent loop.
                        stream_failed = true;
                        break;
                    }
                }
            }

            if stream_failed {
                if cancel.is_cancelled() {
                    self.clear_turn_cancel(&turn_key, run_id).await;
                    return;
                }
                strip_retry_continuation_reminders(&mut local_history);
                if !substream_text.trim().is_empty() {
                    local_history.push(Message {
                        role: MessageRole::Assistant,
                        content: vec![ContentBlock::Text {
                            text: substream_text.clone(),
                        }],
                        tool_call_id: None,
                        is_error: Some(false),
                        source_kind: None,
                    });
                }
                let previous_partial = session_state
                    .pending_retry
                    .as_ref()
                    .map(|pending| pending.partial_text.clone())
                    .unwrap_or_default();
                session_state.pending_retry = Some(PendingRetryState {
                    prompt: user_prompt.clone(),
                    assistant_msg_id: Some(asst_msg_id.clone()),
                    partial_text: format!("{previous_partial}{substream_text}"),
                });
                session_state.history = local_history;
                session_state.teaching_mode = current_mode;
                self.session_states
                    .write()
                    .await
                    .insert(turn_key.clone(), session_state.clone());
                self.store_session_state(&turn_key, &session_state);
                self.clear_turn_cancel(&turn_key, run_id).await;
                let _ = tx
                    .send(RuntimeEvent::TurnFinished {
                        step_committed: false,
                        handover: false,
                        lesson_completed: false,
                    })
                    .await;
                return;
            }

            {
                let mut all = self.session_telemetry.write().await;
                let stats_snapshot = {
                    let tel = all.get_mut(&turn_key).expect("session telemetry initialized");
                    tel.step_count += 1;
                    tel.clone()
                };
                drop(all);
                let _ = tx
                    .send(RuntimeEvent::Telemetry {
                        stats: stats_snapshot.clone(),
                    })
                    .await;
                self.persist_telemetry(&turn_key, &stats_snapshot, last_usage.as_ref(), Some(&origin_doc_id));
            }

            let assistant_msg = assembler_blk.into_message();
            let mut tool_calls: Vec<(String, String, String)> = assistant_msg
                .content
                .iter()
                .filter_map(|b| match b {
                    ContentBlock::ToolCall {
                        id,
                        name,
                        arguments,
                    } => Some((id.clone(), name.clone(), arguments.clone())),
                    _ => None,
                })
                .collect();
            // Stably order concluding tools (`commit_step`, `handover_control`) LAST within
            // a single tool batch so `stage_point_and_say` and stage edits always run first
            // and populate `turn_focus.bubble` BEFORE the final step snapshot is frozen!
            tool_calls.sort_by_key(|(_, name, _)| {
                if name == "commit_step" || name == "handover_control" {
                    1u8
                } else {
                    0u8
                }
            });

            self.append_session_jsonl(
                "assistant/message",
                &serde_json::to_value(&assistant_msg).unwrap_or_default(),
            );
            local_history.push(assistant_msg.clone());
            if self.history_epoch.load(Ordering::SeqCst) == my_epoch {
                self.history.write().await.push(assistant_msg);
            }

            if tool_calls.is_empty() {
                break;
            }

            let mut conclude_now = false;
            // CRITICAL (Fixes Anthropic HTTP 400): NEVER push user reminders into `self.history`
            // before ALL `tool_result` blocks for this assistant turn have been pushed!
            let mut deferred_reminders: Vec<Message> = Vec::new();
            let mut executed_for_visual: Vec<(String, String)> = Vec::new();
            for (tc_id, tc_name, tc_args) in tool_calls {
                if cancel.is_cancelled() {
                    let aborted_res = Message::tool_result(
                        &tc_id,
                        "已由用户中止，跳过该工具调用。",
                        true,
                    );
                    local_history.push(aborted_res.clone());
                    if self.history_epoch.load(Ordering::SeqCst) == my_epoch {
                        self.history.write().await.push(aborted_res);
                    }
                    continue;
                }
                let branch_blocks_step =
                    branch_parent_step.is_some() && matches!(tc_name.as_str(), "commit_step" | "handover_control");
                let outcome = if branch_blocks_step {
                    ToolOutcome {
                        tool_call_id: tc_id.clone(),
                        tool_name: tc_name.clone(),
                        content: format!(
                            "Error: BRANCH_CANNOT_ADVANCE — Step {} 的追问分支允许修改本分支画布/笔记、使用 ask_user 模态框及把明确要求的试卷写入共享试题集，但不能提交新 Step 或交接主线。请直接完成本次追问回答。",
                            branch_parent_step.unwrap_or(0)
                        ),
                        is_error: true,
                        concludes_turn: false,
                        suppress_prefetch: false,
                        lesson_completed: false,
                        ui_effect: None,
                    }
                } else {
                    self.tools
                        .execute_one_allowed_for_role(
                            &tc_id,
                            &tc_name,
                            &tc_args,
                            &tool_ctx,
                            current_mode,
                            tool_role,
                        )
                        .await
                };
                if !outcome.is_error {
                    executed_for_visual.push((tc_name.clone(), tc_args.clone()));
                }
                if outcome.concludes_turn {
                    conclude_now = true;
                    if outcome.tool_name == "commit_step" && !outcome.is_error {
                        step_committed = true;
                    }
                }
                if outcome.concludes_turn && outcome.suppress_prefetch && !outcome.lesson_completed {
                    handover = true;
                }
                if outcome.lesson_completed {
                    lesson_completed = true;
                }
                if let Some(effect) = &outcome.ui_effect {
                    // When AI invokes `open_teaching_stage`, dynamically switch TeachingMode,
                    // defer that stage's SKILL.md injection until AFTER all tool_results are pushed,
                    // and refresh the curated Tool subset mid-turn!
                    if let StudyUiEffect::OpenStage { stage, .. } = effect {
                        launched_stage = Some(*stage);
                        let new_mode = match stage {
                            StageKind::Mindmap => TeachingMode::MindmapStep,
                            StageKind::Slide => TeachingMode::SlideStep,
                            StageKind::Math => TeachingMode::MathStep,
                            StageKind::Exam => TeachingMode::ExamMode,
                            StageKind::Flashcard => TeachingMode::FlashcardMode,
                            StageKind::Canvas | StageKind::None | StageKind::Note => {
                                TeachingMode::CanvasStep
                            }
                        };
                        let previous_mode = current_mode;
                        current_mode = new_mode;
                        // A stage-specific teaching skill and its tool list must not
                        // leak into the newly activated file. ExamMode is a temporary
                        // authoring mode (no file switch), so leave its flow unchanged.
                        if previous_mode != new_mode && new_mode != TeachingMode::ExamMode {
                            reset_context_after_stage_switch = true;
                        }
                        // Switching to another file in the same session must update
                        // this turn's working snapshot immediately: later tool calls
                        // and notebook_read_state must see the new active file/mode,
                        // not the old one until persist_turn_doc_update runs at the end.
                        if *stage != StageKind::Exam && *stage != StageKind::None && *stage != StageKind::Note
                        {
                            if let Some(session_id) = origin_session_id.as_deref() {
                                let previous_stage = turn_doc
                                    .read()
                                    .await
                                    .sessions
                                    .iter()
                                    .find(|s| s.id == session_id)
                                    .map(|s| s.active_stage)
                                    .unwrap_or(StageKind::None);
                                let mut doc_w = turn_doc.write().await;
                                if let Some(sess) =
                                    doc_w.sessions.iter_mut().find(|s| s.id == session_id)
                                {
                                    sess.active_stage = *stage;
                                    sess.teaching_mode = new_mode;
                                    sess.updated_at = Utc::now();
                                }
                                rotate_step_history(&mut doc_w, previous_stage, *stage);
                                let rotated_steps = doc_w.steps.clone();
                                let rotated_histories = doc_w.step_histories.clone();
                                if let Some(stage_data) = doc_w
                                    .sessions
                                    .iter_mut()
                                    .find(|s| s.id == session_id)
                                    .and_then(|s| s.stage_data.as_mut())
                                {
                                    stage_data.steps = rotated_steps;
                                    stage_data.step_histories = rotated_histories;
                                }
                            }
                        }
                        // Counters are per-stage teaching rhythm guards; a freshly
                        // activated file starts with a clean step budget.
                        tool_ctx.cards_inserted_this_step.store(0, Ordering::SeqCst);
                        tool_ctx
                            .new_canvas_cards_this_step
                            .lock()
                            .unwrap_or_else(|e| e.into_inner())
                            .clear();
                        tool_ctx.nodes_inserted_this_step.store(0, Ordering::SeqCst);
                        *tool_ctx
                            .new_mindmap_node_this_step
                            .lock()
                            .unwrap_or_else(|e| e.into_inner()) = None;
                        {
                            let ctx_doc = turn_doc.read().await.clone();
                            self.apply_canvas_context(&mut assembler, &ctx_doc, current_mode).await;
                            if let Some(context_message) = assembler
                                .compute_runtime_context_delta(&mut session_state.last_runtime_ctx)
                            {
                                deferred_reminders.push(context_message);
                            }
                        }
                        if self.history_epoch.load(Ordering::SeqCst) == my_epoch {
                            let mut cfg_w = self.config.write().await;
                            cfg_w.teaching_mode = new_mode;
                        }
                        mode_tools = self.tools.schemas_for_role(new_mode, tool_role);
                        let reg = self.skills.read().await;
                        let skill_name = new_mode.skill_name();
                        if let Ok(loaded) = reg.load(skill_name, true) {
                            deferred_reminders.push(Message::user_reminder(
                                "teaching-mode-skill",
                                SkillRegistry::render_skill_content(&loaded),
                            ));
                            session_state.last_injected_mode_skill = Some(skill_name.to_string());
                        }
                    }
                    if !outcome.is_error && (outcome.tool_name == "study_file_select" || outcome.tool_name == "study_file_create") {
                        // Same-stage file selection changed the active file catalog
                        // and card/node directory. Rebuild the curated context now
                        // so the next model round cannot keep editing the old file.
                        let ctx_doc = turn_doc.read().await.clone();
                        self.apply_canvas_context(&mut assembler, &ctx_doc, current_mode).await;
                        if let Some(context_message) = assembler
                            .compute_runtime_context_delta(&mut session_state.last_runtime_ctx)
                        {
                            deferred_reminders.push(context_message);
                        }
                    }
                    if staged_next_step
                        && !matches!(effect, StudyUiEffect::TeachingBranchCreated { .. })
                    {
                        // The outcome is already authoritative here; the UI is only
                        // updated when commit_step seals the complete next Step.
                        if step_committed && outcome.tool_name == "commit_step" {
                            for staged in staged_ui_effects.drain(..) {
                                let _ = tx
                                    .send(RuntimeEvent::UiEffect { effect: staged })
                                    .await;
                            }
                            let _ = tx
                                .send(RuntimeEvent::UiEffect {
                                    effect: effect.clone(),
                                })
                                .await;
                        } else if !outcome.concludes_turn {
                            staged_ui_effects.push(effect.clone());
                        }
                    } else {
                        let _ = tx
                            .send(RuntimeEvent::UiEffect {
                                effect: effect.clone(),
                            })
                            .await;
                    }
                }
                tool_session_msgs.push(SessionMessage {
                    id: format!("t-{}", outcome.tool_call_id),
                    role: "tool".into(),
                    text: outcome.content.clone(),
                    reasoning: None,
                    tool_name: Some(outcome.tool_name.clone()),
                    is_error: Some(outcome.is_error),
                    branch_label: None,
                    launched_stage: None,
                    is_lesson_completed: None,
                    next_suggestions: None,
                    thinking_duration_sec: None,
                    timeline: Vec::new(),
                    created_at: Utc::now(),
                });
                let tool_res_msg = Message::tool_result(
                    &outcome.tool_call_id,
                    &outcome.content,
                    outcome.is_error,
                );
                local_history.push(tool_res_msg.clone());
                if self.history_epoch.load(Ordering::SeqCst) == my_epoch {
                    self.history.write().await.push(tool_res_msg);
                }
                let _ = tx.send(RuntimeEvent::ToolFinished { outcome }).await;
            }
            if !deferred_reminders.is_empty() {
                local_history.extend(deferred_reminders.clone());
                if self.history_epoch.load(Ordering::SeqCst) == my_epoch {
                    self.history.write().await.extend(deferred_reminders);
                }
            }

            // Persist incremental stage progress back to originating notebook & session.
            // A commit-required turn stays private until successful commit_step.
            let tdoc_snap = turn_doc.read().await.clone();
            if !staged_next_step || step_committed {
                self.persist_turn_doc_update(
                    &tdoc_snap,
                    &origin_doc_id,
                    origin_session_id.as_deref(),
                    launched_stage,
                    Some(current_mode),
                    &[],
                )
                .await;
            }

            if reset_context_after_stage_switch {
                reset_context_after_stage_switch = false;
                // The Chat Completions tool list is refreshed above, but the old
                // mode's skill reminder + file context are still in this session's
                // history and make the model keep using the previous file's tools
                // (e.g. CanvasStep) after switching to MindmapStep. Rebuild a
                // clean stage-switch context from visible conversation text only,
                // keeping the current user request, the new stage context and the
                // new mode skill. Old tool chatter is intentionally dropped.
                let rehydrate_doc = turn_doc.read().await.clone();
                let mut fresh = hydrated_conversation_state(
                    &rehydrate_doc,
                    origin_session_id.as_deref(),
                    current_mode,
                );
                // The durable direction is session-scoped, not tied to the old
                // stage's skill. Rebuild its pinned system tail in the fresh head.
                fresh.core_direction = session_state.core_direction.clone();
                fresh.history.push(user_turn_message.clone());
                fresh.history.push(Message::user_reminder(
                    "stage-switch",
                    format!(
                        "系统已切换到新的活动文件（教学模式 {:?}）。旧模式的技能说明、工具清单和旧文件上下文全部失效；请严格以最新系统提示、最新技能说明和当前 tools 定义为准，继续完成用户刚才的请求。",
                        current_mode
                    ),
                ));
                let mut fresh_msgs: Vec<Message> = Vec::new();
                if let Ok((is_head, Some(sys_msg))) =
                    assembler.compute_system_update(&mut fresh.committed_prompt)
                {
                    if is_head {
                        install_system_head(&mut fresh.history, sys_msg);
                    } else {
                        fresh_msgs.push(sys_msg);
                    }
                }
                if let Some(ctx_msg) =
                    assembler.compute_runtime_context_delta(&mut fresh.last_runtime_ctx)
                {
                    fresh_msgs.push(ctx_msg);
                }
                {
                    let reg = self.skills.read().await;
                    if let Some(cat) = reg.render_catalog_delta(&mut fresh.last_skill_hash) {
                        fresh_msgs.push(Message::user_reminder("skill-catalog", cat));
                    }
                    if let Ok(loaded) = reg.load(current_mode.skill_name(), true) {
                        fresh_msgs.push(Message::user_reminder(
                            "teaching-mode-skill",
                            SkillRegistry::render_skill_content(&loaded),
                        ));
                        fresh.last_injected_mode_skill =
                            Some(current_mode.skill_name().to_string());
                    }
                }
                fresh.history.extend(fresh_msgs);
                session_state = fresh;
                local_history = session_state.history.clone();
                if self.history_epoch.load(Ordering::SeqCst) == my_epoch {
                    *self.history.write().await = local_history.clone();
                }
            }

            // Visual self-correction feedback loop: right after building/editing a Slide page or Mindmap,
            // request a live rendered PNG + overflow diagnostics from the frontend and inject it for the model!
            if !conclude_now && !cancel.is_cancelled() && !executed_for_visual.is_empty()
                && (!staged_next_step || step_committed)
            {
                let visual_msgs = self
                    .collect_visual_feedback_messages(
                        &executed_for_visual,
                        &tdoc_snap,
                        &mut visual_inspect_counts,
                        &tx,
                    )
                    .await;
                if !visual_msgs.is_empty() {
                    local_history.extend(visual_msgs.clone());
                    if self.history_epoch.load(Ordering::SeqCst) == my_epoch {
                        self.history.write().await.extend(visual_msgs);
                    }
                }
            }

            if conclude_now {
                break;
            }
            if staged_next_step {
                let reminder = Message::user_reminder(
                    "step-commit-required",
                    "【下一步提交护栏】本轮只负责把下一 Step 作为独立新快照推进。刚才的工具改动仍暂存在私有草稿中，尚未修改学习者正在看的当前 Step。请在同一轮内完成本步并成功调用 commit_step；若本轮未成功提交，所有暂存改动与焦点更新都会被丢弃，不能把操作留在当前 Step。",
                );
                local_history.push(reminder.clone());
                if self.history_epoch.load(Ordering::SeqCst) == my_epoch {
                    self.history.write().await.push(reminder);
                }
            }
        }

        // A replaced/stopped run must not persist stale stage/messages or emit a late
        // TurnFinished (it would clear the newer run's UI flags).
        if cancel.is_cancelled() {
            self.clear_turn_cancel(&turn_key, run_id).await;
            return;
        }
        strip_retry_continuation_reminders(&mut local_history);
        let retry_prefix = session_state
            .pending_retry
            .take()
            .map(|pending| pending.partial_text)
            .unwrap_or_default();
        let rolled_back = staged_next_step && !step_committed;
        if rolled_back {
            // No successful commit_step: discard every staged edit/focus change.
            // The persisted live document and all already-sent UI remain untouched.
            staged_ui_effects.clear();
            *turn_focus.write().await = pre_turn_focus.clone();
            current_mode = active_teaching_mode;
            launched_stage = None;
            handover = false;
            lesson_completed = false;
            let reminder = Message::user_reminder(
                "step-commit-rollback",
                "上一轮未成功调用 commit_step，所有暂存工具改动均已丢弃，没有修改当前 Step。不要假设那些改动已经生效；以后收到下一步指令时，请在一个回合内生成并 commit_step 收尾。",
            );
            local_history.push(reminder);
            let _ = tx
                .send(RuntimeEvent::StepDraftDiscarded {
                    message: "未提交下一 Step：本轮暂存改动与焦点已丢弃，当前 Step 保持不变。".into(),
                })
                .await;
        }

        // Persist final turn messages + stage snapshot durably (survives switching sessions OR notebooks!)
        let mut final_persisted_msgs = Vec::new();
        let final_tdoc = if rolled_back {
            origin_turn_doc.clone()
        } else {
            turn_doc.read().await.clone()
        };

        let fallback_bubble = if rolled_back {
            String::new()
        } else {
            final_tdoc
                .steps
                .last()
                .and_then(|s| s.focus.bubble.clone())
                .unwrap_or_default()
        };
        let new_final_text = if accumulated_text.trim().is_empty() && !fallback_bubble.trim().is_empty() {
            fallback_bubble
        } else {
            accumulated_text
        };
        let final_text = format!("{retry_prefix}{new_final_text}");
        if !final_text.trim().is_empty() || !accumulated_reasoning.trim().is_empty() || !tool_session_msgs.is_empty() {
            final_persisted_msgs.push(SessionMessage {
                id: asst_msg_id,
                role: "assistant".into(),
                text: final_text,
                reasoning: if accumulated_reasoning.is_empty() {
                    None
                } else {
                    Some(accumulated_reasoning)
                },
                tool_name: None,
                is_error: None,
                branch_label: branch_parent_step.map(|s| format!("Step {s}.1")),
                launched_stage,
                is_lesson_completed: if lesson_completed { Some(true) } else { None },
                next_suggestions: if rolled_back {
                    None
                } else {
                    final_tdoc
                        .steps
                        .last()
                        .map(|s| s.next_suggestions.clone())
                        .filter(|v| !v.is_empty())
                },
                thinking_duration_sec,
                timeline: Vec::new(),
                created_at: Utc::now(),
            });
            final_persisted_msgs.extend(tool_session_msgs);
        }

        if rolled_back {
            self.persist_turn_messages_only(
                &origin_doc_id,
                origin_session_id.as_deref(),
                &final_persisted_msgs,
            )
            .await;
        } else {
            self.persist_turn_doc_update(
                &final_tdoc,
                &origin_doc_id,
                origin_session_id.as_deref(),
                launched_stage,
                Some(current_mode),
                &final_persisted_msgs,
            )
            .await;
        }

        // Save per-session LLM conversation state for future turns on this session
        session_state.history = local_history.clone();
        session_state.teaching_mode = current_mode;
        self.session_states
            .write()
            .await
            .insert(turn_key.clone(), session_state.clone());
        self.store_session_state(&turn_key, &session_state);
        if self.history_epoch.load(Ordering::SeqCst) == my_epoch {
            *self.history.write().await = local_history.clone();
            *self.focus.write().await = turn_focus.read().await.clone();
        }
        self.clear_turn_cancel(&turn_key, run_id).await;

        let _ = tx
            .send(RuntimeEvent::TurnFinished {
                step_committed,
                handover,
                lesson_completed,
            })
            .await;

        // Next-step speculation is requested explicitly by the frontend AFTER the
        // finalized step is committed and flushed (see `prefetch_next_step`). That
        // request carries the exact prompt the Next button would send, so the buffer
        // can only be consumed by that same prompt and never leaks into a branch,
        // new session, or a stale snapshot.
    }

    /// Token-budget driven auto compaction for the history a turn is about to send.
    ///
    /// `local_history` is published into `session_states` so the transactional
    /// `compact_session` helper compacts exactly what would be sent; on success the
    /// rewritten state and history are reloaded and a report is returned. A failed
    /// summary leaves the live history untouched (fail-closed, as before).
    #[allow(clippy::too_many_arguments)]
    async fn auto_compact_for_turn(
        &self,
        cfg: &RuntimeConfig,
        notebook_id: &str,
        session_id: Option<&str>,
        turn_key: &str,
        session_state: &mut SessionConversationState,
        local_history: &mut Vec<Message>,
        tools: &[ToolSchema],
        force: bool,
    ) -> Option<CompactionReport> {
        if !force {
            let prompt_tokens = crate::context_budget::estimate_history_tokens(local_history)
                .saturating_add(crate::context_budget::estimate_tools_tokens(tools));
            if !crate::context_budget::should_auto_compact(prompt_tokens, cfg) {
                return None;
            }
        }
        session_state.history = local_history.clone();
        {
            let mut states = self.session_states.write().await;
            states.insert(turn_key.to_string(), session_state.clone());
        }
        let report = match self.compact_session(Some(notebook_id), session_id).await {
            Ok(report) => report,
            Err(_) => return None, // fail-closed: live history is left unchanged
        };
        let reloaded = { self.session_states.read().await.get(turn_key).cloned() };
        let reloaded = reloaded?;
        *session_state = reloaded;
        *local_history = session_state.history.clone();
        (report.shadowed_messages > 0).then_some(report)
    }

    /// Issues exactly one provider stream request. Retry ownership lives in the
    /// provider adapters (`kernel-llm::retry::retry_stream`, three attempts
    /// total, first-item guard); adding an outer retry loop here multiplies the
    /// budget and stacks both backoffs. The only follow-up requests are the
    /// explicit context-compaction/image-strip recovery paths at the call sites.
    pub(crate) async fn request_provider_stream(
        &self,
        req: GenerateRequest,
        cancel: CancellationToken,
    ) -> Result<kernel_llm::ChunkStream, LlmError> {
        self.llm.stream(req, cancel).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kernel_auth::{CredentialManager, CustomProviderConfig};
    use kernel_llm::LlmRegistry;
    use kernel_skills::SkillRegistry;
    use kernel_vault::VaultStore;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;
    use tokio::sync::RwLock;

    /// A persistently retryable HTTP failure must consume the provider's
    /// three-attempt budget exactly once. Reintroducing a runtime-level retry
    /// wrapper around the provider would turn this into nine requests.
    #[tokio::test]
    async fn provider_retry_budget_is_not_multiplied_by_runtime() {
        let tmp = std::env::temp_dir().join(format!("jj_rt_stream_retry_{}", Uuid::new_v4()));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let attempts = Arc::new(AtomicUsize::new(0));
        let server_attempts = Arc::clone(&attempts);
        let server = tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    return;
                };
                let mut received = Vec::with_capacity(2048);
                let mut chunk = [0u8; 2048];
                while !received.windows(4).any(|window| window == b"\r\n\r\n") {
                    let Ok(read) = socket.read(&mut chunk).await else {
                        break;
                    };
                    if read == 0 {
                        break;
                    }
                    received.extend_from_slice(&chunk[..read]);
                }
                server_attempts.fetch_add(1, Ordering::SeqCst);
                let _ = socket
                    .write_all(
                        b"HTTP/1.1 500 Internal Server Error\r\nContent-Type: text/plain\r\nContent-Length: 4\r\nConnection: close\r\n\r\nfail",
                    )
                    .await;
                let _ = socket.shutdown().await;
            }
        });

        let auth = Arc::new(CredentialManager::new(tmp.clone()));
        auth.upsert_custom_provider(
            CustomProviderConfig {
                id: "custom-local-retry-test".into(),
                name: "Local Retry Test".into(),
                protocol: "open-ai-completions".into(),
                base_url: format!("http://{address}/v1"),
                models: vec!["mock-model".into()],
                api_key_configured: false,
            },
            None,
        )
        .await
        .unwrap();
        let runtime = AcademyRuntime::new(
            tmp.clone(),
            Arc::clone(&auth),
            Arc::new(LlmRegistry::new(auth)),
            Arc::new(VaultStore::new(tmp.join("vault")).unwrap()),
            Arc::new(RwLock::new(SkillRegistry::new(None, vec![], None))),
            VaultStore::empty_placeholder_document(),
        );
        let request = GenerateRequest {
            provider: "custom-local-retry-test".into(),
            model: "mock-model".into(),
            messages: vec![Message::user("ping")],
            tools: vec![],
            max_tokens: 32,
            reasoning_effort: ReasoningEffort::Off,
            session_id: None,
        };

        let error = runtime
            .request_provider_stream(request, CancellationToken::new())
            .await
            .err()
            .expect("the mock provider always returns HTTP 500");
        assert_eq!(error.code, LlmFailureCode::Server, "{error}");
        assert_eq!(
            attempts.load(Ordering::SeqCst),
            3,
            "one runtime stream request must use the provider's three-attempt budget, not multiply it"
        );

        server.abort();
        let _ = server.await;
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[test]
    fn automatic_generation_is_blocked_in_followup_but_manual_teaching_branch_next_is_allowed() {
        assert!(automatic_branch_turn_blocked(true, false, true, false));
        assert!(automatic_branch_turn_blocked(true, false, false, true));
        assert!(!automatic_branch_turn_blocked(true, false, false, false), "ordinary branch Q&A stays available");
        assert!(!automatic_branch_turn_blocked(true, true, true, true), "teaching branch manual Next continues one Step");
        assert!(!automatic_branch_turn_blocked(false, false, true, true), "mainline Next is allowed");
    }
}
