//! The teaching turn loop (`run_turn`). Provider adapters own the stream retry
//! budget. Context/image recovery and reasoning continuation are distinct from
//! transport retries and never replay a failed stream automatically.

use super::*;
use crate::reasoning_resume::ThinkingCheckpoint;
use crate::sessions::{
    hydrated_conversation_state, install_system_head, rotate_step_history, session_turn_key,
    strip_retry_continuation_reminders, PendingRetryState, TurnRetryRequest,
};
use crate::turn_context::build_user_turn_message;
use crate::visual_feedback::strip_visual_inspect_images;
use chrono::Utc;
use futures_util::StreamExt;
use kernel_llm::types::*;
use kernel_prompt::PromptAssembler;
use kernel_skills::SkillRegistry;
use kernel_tools::{
    mainline_file_or_step_tool, mainline_has_branches, mainline_teaching_tool,
    mainline_three_tier_file_lock, AskUserRequest,
    CommandApprovalRequest, StudyToolContext, StudyUiEffect, SwarmUpdateEvent, ToolOutcome,
    ToolRole,
};
use kernel_vault::{MessageTimelineEntry, SessionMessage, StageKind, TeachingMode};
use std::collections::HashMap;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Instant;
use tokio::sync::{mpsc, RwLock};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

/// Streak-based circuit breaker for the unbounded agent tool loop. Unlike the
/// removed fixed 24-round cap, progress or even a different call resets these
/// counters: long legitimate read/build/verify chains still run to natural
/// completion. Only repeated error/no-progress streaks open the circuit.
#[derive(Default)]
pub(crate) struct ToolLoopBreaker {
    last_signature: Option<u64>,
    same_signature_rounds: usize,
    consecutive_error_rounds: usize,
    no_progress_staged_rounds: usize,
}

impl ToolLoopBreaker {
    pub(crate) fn observe(
        &mut self,
        signature: u64,
        all_errors: bool,
        made_progress: bool,
        staged_next_step: bool,
    ) -> Option<&'static str> {
        if self.last_signature == Some(signature) {
            self.same_signature_rounds += 1;
        } else {
            self.last_signature = Some(signature);
            self.same_signature_rounds = 1;
        }
        self.consecutive_error_rounds = if all_errors { self.consecutive_error_rounds + 1 } else { 0 };
        if staged_next_step {
            self.no_progress_staged_rounds = if made_progress { 0 } else { self.no_progress_staged_rounds + 1 };
        } else {
            self.no_progress_staged_rounds = 0;
        }
        if self.consecutive_error_rounds >= 6 {
            Some("连续 6 轮工具调用全部报错，已熔断停止重试")
        } else if self.same_signature_rounds >= 6 {
            Some("连续 6 轮重复发送完全相同的工具及参数，已熔断避免死循环")
        } else if staged_next_step && self.no_progress_staged_rounds >= 8 {
            Some("下一步草稿连续 8 轮没有产生任何有效进展，已熔断并丢弃暂存草稿")
        } else {
            None
        }
    }
}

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

impl TelemetryStats {
    // The assembler merges split input/output reports within one request.
    // Publish once after the stream, including usage-only frames after finish_reason.
    pub(crate) fn finish_model_step(&mut self, usage: &TokenUsage, elapsed: f64, cfg: &RuntimeConfig) -> Option<TokenUsage> {
        if self.usage_step.is_none() && self.total_tokens > 0 {
            self.usage_step = Some(self.step_count);
        }
        self.step_count = self.step_count.saturating_add(1);
        if usage.total_tokens() == 0 {
            return None;
        }
        self.usage_step = Some(self.step_count);
        self.total_tokens = usage.total_tokens();
        self.tokens_per_sec = usage.output_tokens as f64 / elapsed.max(0.05);
        self.cache_hit_pct = usage.cache_hit_rate();
        let window = crate::context_budget::effective_context_window(cfg) as f64;
        self.context_usage_pct = (self.total_tokens as f64 / window.max(1.0) * 100.0).min(100.0);
        Some(usage.clone())
    }
}

/// A learner can ask about the visible prefill before entering that Step.
/// Keep its prose in the classroom conversation without claiming a graph
/// change, replaying speculative tools, or injecting it as instructions.
fn prefill_context(rows: &[SessionMessage]) -> Option<Message> {
    let [.., user, reply] = crate::sessions::prior_turns(rows) else { return None; };
    let pair = user.id.strip_suffix("-user")?;
    if !pair.starts_with("prefill-") || reply.id.strip_suffix("-assistant") != Some(pair)
        || user.role != "user" || reply.role != "assistant" || reply.text.trim().is_empty()
        || reply.is_error == Some(true)
    {
        return None;
    }
    Some(Message {
        role: MessageRole::Assistant,
        content: vec![ContentBlock::Text {
            text: format!("（后台预填的下一步讲解，尚未应用到课堂文件）\n{}", reply.text),
        }],
        tool_call_id: None,
        is_error: Some(false),
        source_kind: Some("prefill-chat".into()),
    })
}

pub(crate) fn append_turn_input(
    messages: &mut Vec<Message>,
    user: Message,
    pending: Option<&PendingRetryState>,
    retry: Option<&TurnRetryRequest>,
) -> String {
    if pending.is_none() {
        messages.push(user);
    }
    let Some(retry) = retry else { return String::new() };
    let previous = pending.map(|state| state.partial_text.as_str()).unwrap_or_default();
    let partial = retry.partial_text.as_deref()
        .filter(|text| retry.has_partial && text.starts_with(previous))
        .unwrap_or(previous);
    let suffix = &partial[previous.len()..];
    if !suffix.is_empty() {
        messages.push(Message {
            role: MessageRole::Assistant,
            content: vec![ContentBlock::Text { text: suffix.into() }],
            tool_call_id: None,
            is_error: Some(false),
            source_kind: None,
        });
    }
    if !partial.is_empty() {
        messages.push(Message::user_reminder(
            crate::sessions::RETRY_PREFIX_KIND, "请从已有正文末尾继续，不要重复已完成的内容。",
        ));
    }
    partial.to_owned()
}

/// Display history stays segmented even when the model resumes from a checkpoint.
#[derive(Default)]
pub(crate) struct RetryTimeline {
    timeline: Vec<MessageTimelineEntry>,
    has_new_output: bool,
    retry: bool,
}

impl RetryTimeline {
    pub(crate) fn new(previous: Option<&SessionMessage>, prefix: &str) -> Self {
        let mut timeline = previous.map(|row| row.timeline.clone()).unwrap_or_default();
        if timeline.is_empty() {
            if let Some(text) = previous.and_then(|row| row.reasoning.clone()) {
                timeline.push(MessageTimelineEntry::Reasoning { text });
            }
            if !prefix.is_empty() {
                timeline.push(MessageTimelineEntry::Text { text: prefix.into() });
            }
        }
        if !matches!(timeline.last(), Some(MessageTimelineEntry::Failure { .. })) {
            timeline.push(MessageTimelineEntry::Failure { text: "上次回复中断。".into() });
        }
        Self { timeline, has_new_output: false, retry: true }
    }

    pub(crate) fn record(&mut self, chunk: &StreamChunk) {
        use MessageTimelineEntry as Entry;
        match chunk {
            StreamChunk::ReasoningDelta { delta, .. } if !delta.is_empty() => {
                if let Some(Entry::Reasoning { text }) = self.timeline.last_mut() {
                    text.push_str(delta);
                } else {
                    self.timeline.push(Entry::Reasoning { text: delta.clone() });
                }
            }
            StreamChunk::TextDelta { delta, .. } if !delta.is_empty() => {
                if let Some(Entry::Text { text }) = self.timeline.last_mut() {
                    text.push_str(delta);
                } else {
                    self.timeline.push(Entry::Text { text: delta.clone() });
                }
                self.has_new_output |= !delta.trim().is_empty();
            }
            StreamChunk::ToolCallStart { id, name, .. } => {
                self.has_new_output = true;
                if self.timeline.iter().rev().take_while(|e| !matches!(e, Entry::Failure { .. }))
                    .any(|e| matches!(e, Entry::Tool { tool_call_id, pending: Some(true), .. } if tool_call_id == id))
                {
                    return;
                }
                self.timeline.push(Entry::Tool {
                    tool_call_id: id.clone(), tool_name: name.clone(), text: String::new(),
                    arguments: None, is_error: None, pending: Some(true),
                });
            }
            _ => {}
        }
    }

    pub(crate) fn missing_output(&self) -> bool {
        self.retry && !self.has_new_output
    }

    pub(crate) fn incomplete_response(&self, blocks: &BlockAssembler, checkpoint: &ThinkingCheckpoint<'_>) -> Option<RuntimeEvent> {
        let message = if blocks.thinking_cut_short() {
            checkpoint.limit_message()
        } else if checkpoint.continuing() && !blocks.has_answer_or_tool() {
            "自动续接未返回正文或工具调用，请重试。"
        } else if self.missing_output() {
            "重试未返回正文或工具调用，请重试。"
        } else {
            return None;
        };
        Some(RuntimeEvent::Error { message: message.into() })
    }

    pub(crate) fn finish_tool(&mut self, outcome: &ToolOutcome, args: &str) {
        for entry in self.timeline.iter_mut().rev() {
            if let MessageTimelineEntry::Tool { tool_call_id, arguments, text, is_error, pending, .. } = entry {
                if *pending == Some(true) && *tool_call_id == outcome.tool_call_id {
                    *arguments = Some(args.to_owned());
                    *text = outcome.content.clone();
                    *is_error = Some(outcome.is_error);
                    *pending = Some(false);
                    break;
                }
            }
        }
    }

    pub(crate) fn finalize(mut self, message: &mut SessionMessage) {
        // Keep tool arguments and their exact positions even if the origin UI
        // was closed before its first progress save.
        if !self.retry && !self.timeline.iter().any(|e| matches!(e, MessageTimelineEntry::Tool { .. })) {
            return;
        }
        let mut length = 0;
        let mut parts = Vec::new();
        for entry in &self.timeline {
            match entry {
                MessageTimelineEntry::Reasoning { text } => parts.push(text.as_str()),
                MessageTimelineEntry::Text { text } => length += text.len(),
                _ => {}
            }
        }
        if self.retry {
            message.reasoning = (!parts.is_empty()).then(|| parts.join("\n\n"));
        }
        if let Some(tail) = message.text.get(length..).filter(|tail| !tail.is_empty()) {
            self.timeline.push(MessageTimelineEntry::Text { text: tail.into() });
        }
        message.timeline = self.timeline;
    }
}

#[inline(never)]
fn materialize_teaching_branch(
    doc: &mut CanvasDocument,
    parent_sid: &str,
    parent_msg_id: &str,
    session_id: &str,
    title: &str,
    task: &str,
    course_arrangement: &str,
    initial_prompt: &str,
) {
    let parent_is_mainline = doc.sessions.iter().find(|s| s.id == parent_sid).is_some_and(|s| {
        s.view_state
            .as_ref()
            .and_then(|v| v.get("branchParentSessionId"))
            .and_then(serde_json::Value::as_str)
            .is_none_or(|p| p.trim().is_empty())
    });
    if !parent_is_mainline {
        return;
    }
    let clean_title = title.trim();
    let clean_title = if clean_title.is_empty() { "教学支线" } else { clean_title };
    let now = Utc::now();
    let mut mutated = false;
    if !doc.sessions.iter().any(|s| s.id == session_id) {
        let mindmap = kernel_vault::MindmapDoc {
            id: format!("mm-{session_id}"),
            title: clean_title.to_string(),
            root: kernel_vault::MindmapNode {
                id: "mm-root".into(),
                text: clean_title.to_string(),
                note: Some("核心主题根节点".into()),
                mastery: Some(kernel_vault::DigestionState::AiDraft),
                collapsed: false,
                image_url: None,
                children: vec![],
            },
        };
        let slide_deck = kernel_vault::SlideDeck {
            theme: None,
            id: format!("sl-{session_id}"),
            title: format!("{clean_title} · 演示文稿"),
            frames: vec![kernel_vault::SlideFrame {
                hidden: false,
                animations: None,
                transition: None,
                id: "frame-1".into(),
                title: clean_title.to_string(),
                blocks: vec![],
                notes: None,
            }],
        };
        doc.sessions.push(kernel_vault::StudySession {
            id: session_id.to_string(),
            title: clean_title.to_string(),
            teaching_mode: TeachingMode::GeneralChat,
            active_stage: StageKind::None,
            messages: vec![],
            stage_data: Some(kernel_vault::SessionStageData {
                cards: vec![],
                edges: vec![],
                mindmap,
                slide_deck,
                exam_paper: None,
                flashcard_deck: None,
                notes: vec![],
                active_note_id: None,
                steps: vec![],
                step_histories: Some(Default::default()),
                stage_files: Some(Vec::new()),
                stage_file_active_ids: Some(Default::default()),
                stage_file_active_names: Some(Default::default()),
                branches: vec![],
                pin_tags: vec![],
                ink_strokes: vec![],
                math_board: None,
            }),
            view_state: Some(serde_json::json!({
                "stepMode": false,
                "activeStepIndex": 0,
                "focusTargetCardId": null,
                "focusPose": "idle",
                "focusBubble": null,
                "lessonCompleted": false,
                "lessonNextSuggestions": [],
                "handoverActive": false,
                "handoverTitle": null,
                "handoverQuestions": [],
                "socraticModalOpen": false,
                "pendingApproval": null,
                "pendingQuestion": null,
                "branchKind": "teaching-task",
                "branchParentSessionId": parent_sid,
                "branchParentMessageId": parent_msg_id,
                "branchTitle": clean_title,
                "branchTask": task,
                "branchCourseArrangement": course_arrangement,
                "branchInitialPrompt": initial_prompt,
                "branchTargetStage": "none",
                "branchProduction": "queued",
            })),
            updated_at: now,
        });
        mutated = true;
    }
    if let Some(parent) = doc.sessions.iter_mut().find(|s| s.id == parent_sid) {
        let mut view = match parent.view_state.take() {
            Some(serde_json::Value::Object(map)) => map,
            _ => serde_json::Map::new(),
        };
        let links_entry = view
            .entry("teachingBranchLinks")
            .or_insert_with(|| serde_json::Value::Object(serde_json::Map::new()));
        if !links_entry.is_object() {
            *links_entry = serde_json::Value::Object(serde_json::Map::new());
        }
        if let Some(links_map) = links_entry.as_object_mut() {
            let arr_val = links_map
                .entry(parent_msg_id.to_string())
                .or_insert_with(|| serde_json::Value::Array(Vec::new()));
            if !arr_val.is_array() {
                *arr_val = serde_json::Value::Array(Vec::new());
            }
            if let Some(arr) = arr_val.as_array_mut() {
                let exists = arr.iter().any(|item| {
                    item.get("sessionId").and_then(serde_json::Value::as_str) == Some(session_id)
                });
                if !exists {
                    arr.push(serde_json::json!({
                        "sessionId": session_id,
                        "title": clean_title,
                        "task": task,
                    }));
                    mutated = true;
                }
            }
        }
        parent.view_state = Some(serde_json::Value::Object(view));
        if mutated {
            parent.updated_at = now;
        }
    }
    if mutated {
        doc.revision += 1;
    }
}

fn register_branch_task(assembler: &mut PromptAssembler, active_teaching_mode: TeachingMode) {
    assembler.register_section(kernel_prompt::PromptSection {
        name: "mode:branch-task".into(),
        order: 500,
        text: if active_teaching_mode == TeachingMode::SlideStep {
            "当前角色是幻灯片教学支线讲师。只完成分派任务，先读课件与资料，再用 slide_create_deck 一次提交整套页面和每页对应的 Step 讲稿 stepNarration，至少两页。系统同步生成一页一个 Step，最后一页收尾。旧课件补齐后用 slide_prepare_steps。检查后结束回合，勿逐步提交、切换舞台或委派。".into()
        } else if active_teaching_mode == TeachingMode::GeneralChat {
            "当前是教学支线，严禁在聊天对话框正文讲解知识点，必须按【本次具体教学任务】调用对应工具在舞台、交互实验室或工件中交付，不再委派，聊天只做简短汇报。交互网页、可点击的分步演示或仿真用交互实验室。新建时确定核心操作就用 lab_upsert 提交能看到变化的首版，已有实验先 lab_read。本回合继续用 lab_patch 分段补齐，lab_run_tests 验证。页面内步骤不提交教学 Step，不用自由画布。笔记和试卷用各自工具（写完笔记也不得在聊天正文代替舞台授课）。制作画布、导图、数学画板、幻灯片或词卡讲解时先调用一次 open_teaching_stage（未开舞台前写入/Step 工具暂不显示属正常按需加载，调用后本回合下一步即自动解锁对应写入工具与技能），随后按对应模式制作。".into()
        } else if matches!(active_teaching_mode, TeachingMode::ExamMode | TeachingMode::FlashcardMode) {
            "当前角色是教学支线制作讲师。只完成分派的笔记、词卡、闪卡或试卷任务。读取相关资料，使用当前舞台可用工具完成内容后结束，不创建 Step，不切换舞台或委派任务。".into()
        } else {
            "当前角色是教学支线制作讲师。用户消息已给出完整【课程安排】与【本次具体教学任务】。标准工作流：① 阅读目标舞台、已有文件和必要资料 → ② 本回合只制作系统分配的当前一个 Step，优先把当前知识组拆小，不要把整节内容都堆进首步 → ③ 画布新建的每张卡必须传 connectFrom=已有卡 id（系统自动连边），并用 stage_point_and_say 对本次新建/更新的每张卡逐张写正式教学讲稿（bubble 是界面展示：数学公式/符号用标准 $...$ / $$...$$，保留变量与推导；绝不为 TTS 改写成纯汉字口语稿） → ④ 只调用一次 commit_step 提交并结束本回合，等待学习者手动下一步；严禁在聊天对话框正文复述或展开讲解讲稿。**教学支线首步必须 isFinal:false**：首步不能结束整节，即使已写完一批内容，系统也会把提前填写的 isFinal/completed=true 纠正为 false；至少再用一个后续 Step（续篇、例题或小结）讲清后才能标记完成。之后按学习者手动 Next 继续一个 Step。禁止一次提交多个 Step、自行填写 stepBadge/S1/S2 或自行声明已完成后续 Step；不要把未连接的卡留给学习者。角色仅保留当前教学阶段的生产、讲解和提交工具：delegate_teaching_task、open_teaching_stage、move_step、delete_step、handover_control、ask_user、swarm_dispatch、exam_grade_submission 不在工具集中且会被 TOOL_NOT_ALLOWED 拒绝。不得委派或嵌套；每个模型回合仅交付一个完整 Step；若自检命令失败，保留已提交成果并报告失败点。".into()
        },
        interpolate: false,
        complete: false,
    });
}

impl AcademyRuntime {
    /// Both normal and speculative turns must rebuild the teaching context on
    /// cold hydration. Only mutate the caller's private conversation snapshot.
    #[allow(clippy::too_many_arguments)]
    pub(crate) async fn prepare_teaching_context(
        &self,
        cfg: &RuntimeConfig,
        doc_snapshot: &CanvasDocument,
        session_state: &mut SessionConversationState,
        user_prompt: &str,
        branch_parent_step: Option<u32>,
        is_teaching_branch: bool,
        mainline_teaching_blocked: bool,
    ) -> (PromptAssembler, PathBuf, Vec<Message>) {
        let origin_session_id = &doc_snapshot.active_session_id;
        let active_teaching_mode = session_state.teaching_mode;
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
            register_branch_task(&mut assembler, active_teaching_mode);
        }

        if session_state.core_direction.is_none() {
            if let Some(direction) = crate::sessions::derive_core_direction(
                doc_snapshot,
                origin_session_id.as_deref(),
                user_prompt,
            ) {
                session_state.core_direction = Some(direction);
                // Existing persisted sessions gain the pinned tail by rebuilding
                // their head once; new sessions already rebuild on first turn.
                session_state.committed_prompt.needs_rebuild = true;
            }
        }

        let workspace_root = self
            .apply_canvas_context(&mut assembler, doc_snapshot, active_teaching_mode)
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
        if !mainline_teaching_blocked {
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
            for invoked in reg.resolve_user_gestures(user_prompt) {
                new_msgs.push(Message::user_reminder("skill-invocation", invoked));
            }
        }

        (assembler, workspace_root, new_msgs)
    }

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
        // Capture ownership before hydration yields. A later switch cannot
        // grant a background turn permission to publish global state.
        let (origin_doc_id, my_epoch) = {
            let live = self.document.read().await;
            let id = notebook_id.unwrap_or_else(|| live.id.clone());
            let owns_view = live.id == id && session_id.as_ref().is_none_or(|sid| {
                live.active_session_id.as_ref() == Some(sid)
            });
            (id, owns_view.then(|| self.history_epoch.load(Ordering::SeqCst)))
        };
        let owns_view = || my_epoch == Some(self.history_epoch.load(Ordering::SeqCst));
        let doc_snapshot = match self.snapshot_turn_doc(&origin_doc_id, session_id.as_deref()).await {
            Ok(doc) => doc,
            Err(message) => {
                let _ = tx.send(RuntimeEvent::Error { message }).await;
                let _ = tx.send(RuntimeEvent::TurnFinished {
                    step_committed: false, handover: false, lesson_completed: false,
                }).await;
                return;
            }
        };
        let origin_session_id = doc_snapshot.active_session_id.clone();
        let turn_key = session_turn_key(&origin_doc_id, origin_session_id.as_deref());
        let origin_session = doc_snapshot
            .sessions
            .iter()
            .find(|session| Some(session.id.as_str()) == origin_session_id.as_deref());
        let previous = retry.as_ref().and_then(|request| {
            request.recovery_row(&origin_session?.messages, assistant_msg_id.as_deref()?, &user_prompt)
        });
        if retry.as_ref().is_some_and(|request| request.attempt_id.is_some()) && previous.is_none() {
            let _ = tx.send(RuntimeEvent::Error {
                message: "未找到匹配的恢复记录，请重新打开会话后重试。".into(),
            }).await;
            let _ = tx.send(RuntimeEvent::TurnFinished {
                step_committed: false, handover: false, lesson_completed: false,
            }).await;
            return;
        }
        let origin_view_state = origin_session.and_then(|session| session.view_state.as_ref());
        let origin_is_branch = origin_view_state
            .and_then(|view| view.get("branchParentSessionId"))
            .and_then(|value| value.as_str())
            .is_some_and(|parent| !parent.is_empty());
        let is_teaching_branch = origin_view_state
            .and_then(|view| view.get("branchKind"))
            .and_then(|value| value.as_str())
            == Some("teaching-task");
        let mut mainline_teaching_blocked = mainline_has_branches(&doc_snapshot, origin_session_id.as_deref());
        if mainline_teaching_blocked && (is_next_step || require_step_commit) {
            let _ = tx.send(RuntimeEvent::Error {
                message: "主线已有支线，请进入对应教学支线继续讲解。".into(),
            }).await;
            let _ = tx.send(RuntimeEvent::TurnFinished {
                step_committed: false, handover: false, lesson_completed: false,
            }).await;
            return;
        }
        if automatic_branch_turn_blocked(
            origin_is_branch,
            is_teaching_branch,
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

        // An explicit retry or image turn has a different model context even
        // when its visible prompt matches the speculative Next instruction.
        if owns_view() && retry.is_none() && images.as_ref().is_none_or(Vec::is_empty) {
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
            if matches!(
                prefetched,
                crate::turn_prefetch::PrefetchJoinOutcome::Handled
            ) {
                return;
            }
        }
        if cancel.is_cancelled() {
            // User pressed Stop while Next was waiting for an in-flight prefetch;
            // do not start a real turn or apply the speculative Step afterward.
            self.clear_turn_cancel(&turn_key, run_id).await;
            return;
        }

        if owns_view() {
            let mut owner = self.prefetch_cancel.write().await;
            if owns_view() && !self.has_detached_prefetch(Some(&turn_key)).await {
                self.retire_prefetch_locked(&mut owner, "invalidated").await;
            }
        }

        let cfg = self.config.read().await.clone();
        // Counters belong to THIS AI session only. Background branches update
        // their own row and never overwrite the active learner's bottom bar.
        self.session_telemetry_entry(&turn_key, &cfg, Some(&origin_doc_id), origin_session_id.as_deref()).await;
        let turn_stats = {
            let mut all = self.session_telemetry.write().await;
            let tel = all.get_mut(&turn_key).expect("session telemetry initialized");
            tel.turn_count += 1;
            tel.clone()
        };
        let turn_num = turn_stats.turn_count;
        let _ = tx.send(RuntimeEvent::TurnStarted { turn: turn_num }).await;
        let _ = tx.send(RuntimeEvent::Telemetry { stats: turn_stats }).await;

        // A teaching branch can choose its first stage, but never delegate.
        // Step follow-ups remain collaborators for the whole turn.
        let tool_role = if is_teaching_branch {
            ToolRole::TeachingBranch
        } else if origin_is_branch || branch_parent_step.is_some() {
            ToolRole::StepFollowup
        } else {
            ToolRole::Teacher
        };

        // Advancement turns are transactional: tools may draft the next Step on
        // this private copy, but neither UI nor persistence may publish those
        // edits unless commit_step succeeds. A failed/partial draft must never
        // mutate the Step the learner is currently reading.
        let mut origin_turn_doc = doc_snapshot.clone();
        // Three-tier mainlines coordinate read-only: never advertise tools that
        // the authoritative dispatcher will reject, and do not inject editing
        // skills that would keep tempting the model into a failure loop.
        let mut mainline_locked = !origin_is_branch
            && mainline_three_tier_file_lock(&doc_snapshot, origin_session_id.as_deref());
        let staged_next_step = require_step_commit && branch_parent_step.is_none();
        let mut staged_ui_effects: Vec<StudyUiEffect> = Vec::new();
        // Exam authoring/grading changes the notebook-wide shared bank, not the
        // next Step draft. Keep such effects live and persist their bank rows
        // even when a require_step_commit advancement fails to commit.
        let mut standalone_exam_bank_mutated = false;
        let mut config_mode_changed_by_turn = false;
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
        let (mut assembler, workspace_root, mut new_msgs) = self.prepare_teaching_context(
            &cfg, &doc_snapshot, &mut session_state, &user_prompt,
            branch_parent_step, is_teaching_branch, mainline_teaching_blocked,
        ).await;

        let retry_requested = retry.is_some();
        strip_retry_continuation_reminders(&mut session_state.history);
        let pending_retry = session_state.pending_retry.take().filter(|pending| {
            retry_requested && pending.prompt == user_prompt
                && pending.assistant_msg_id == assistant_msg_id
        });
        if !is_next_step && !require_step_commit && branch_parent_step.is_none()
            && (!origin_is_branch || is_teaching_branch) && pending_retry.is_none()
        {
            if let Some(preview) = origin_session.and_then(|session| prefill_context(&session.messages)) {
                new_msgs.push(preview);
            }
        }
        let user_turn_message = build_user_turn_message(&user_prompt, images);
        let retry_prefix = append_turn_input(
            &mut new_msgs, user_turn_message.clone(), pending_retry.as_ref(), retry.as_ref(),
        );
        if retry_requested {
            self.append_session_jsonl("user/retry", &serde_json::json!({ "retry": true })).await;
        } else {
            self.append_session_jsonl("user/message", &serde_json::json!({ "text": user_prompt })).await;
        }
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
            lab: (!staged_next_step).then(|| {
                let send = tx.clone();
                let close = tx.clone();
                kernel_tools::LabSession {
                    gate: Arc::clone(&self.lab_test_gate),
                    send: Box::new(move |request| send.try_send(RuntimeEvent::LabTestRequired { request }).is_ok()),
                    close: Box::new(move |request_id| { let _ = close.try_send(RuntimeEvent::LabTestClosed { request_id }); }),
                }
            }),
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
            cancel: Some(cancel.clone()),
        };

        let tool_ctx = Arc::new(tool_ctx);
        // Proactive Mode-Aware Tool Injection: pass curated tool subset for active TeachingMode
        let mut mode_tools = self.tools.schemas_for_role(active_teaching_mode, tool_role);
        if staged_next_step {
            mode_tools.retain(|schema| !schema.name.starts_with("lab_"));
        }
        if mainline_locked {
            mode_tools.retain(|schema| !mainline_file_or_step_tool(&schema.name));
        }
        let mut applied_mainline_policy = false;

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
        let mut retry_timeline = retry.as_ref()
            .map(|_| RetryTimeline::new(previous, &retry_prefix))
            .unwrap_or_default();
        let mut checkpoint = ThinkingCheckpoint::from_retry(
            &self.llm, retry.as_ref(), previous, &cfg, staged_next_step,
        ).await.unwrap_or_default();
        let mut thinking_started_at: Option<Instant> = None;
        let mut thinking_duration_sec: Option<f64> = None;
        let mut visual_inspect_counts: HashMap<String, u8> = HashMap::new();
        let mut tool_loop_breaker = ToolLoopBreaker::default();
        // Used only when a staged draft fails: retry/conversation state must not
        // retain tool calls that were rolled back and never became visible.
        let pre_loop_history = local_history.clone();

        // Tool chains run until the model naturally concludes (no tool calls,
        // commit_step/handover), a stream/request fails, or the user cancels.
        // There is deliberately NO fixed per-turn tool-round cap: long legitimate
        // read/build/verify chains must not be interrupted after an arbitrary
        // count. Cancellation and visual-inspection budgets remain independent.
        loop {
            let mut substream_text = String::new();
            if cancel.is_cancelled() {
                break;
            }
            // The first delegation can happen midway through a batch. Remove
            // the old classroom's private skill reminders before the next request.
            if mainline_teaching_blocked && !applied_mainline_policy {
                mode_tools.retain(|schema| !mainline_teaching_tool(&schema.name));
                local_history.retain(|msg| !matches!(msg.source_kind.as_deref(),
                    Some("skill-catalog" | "teaching-mode-skill" | "skill-invocation"
                        | "concierge-selective-skill" | "selective-skill")));
                session_state.last_injected_mode_skill = None;
                session_state.last_skill_hash = None;
                applied_mainline_policy = true;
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
            let reasoning_start = accumulated_reasoning.len();
            let mut build_request = |history: &[Message]|
                checkpoint.build_request(&cfg, history, &mode_tools, &turn_key);

            let started = Instant::now();
            let mut stream_res = self.request_provider_stream(build_request(&local_history), cancel.clone()).await;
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
                        let retry_req = build_request(&local_history);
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
                    let retry_req = build_request(&local_history);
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
                    if staged_next_step && !step_committed {
                        staged_ui_effects.clear();
                        if standalone_exam_bank_mutated {
                            origin_turn_doc.exam_papers = turn_doc.read().await.exam_papers.clone();
                            if let Err(message) = self.persist_turn_doc_update_from_base(
                                &origin_turn_doc,
                                Some(&doc_snapshot),
                                &origin_doc_id,
                                origin_session_id.as_deref(),
                                None,
                                Some(active_teaching_mode),
                                &[],
                            ).await {
                                let _ = tx.send(RuntimeEvent::Error { message }).await;
                            }
                        }
                        *turn_focus.write().await = pre_turn_focus.clone();
                        current_mode = active_teaching_mode;
                        local_history = pre_loop_history.clone();
                        substream_text.clone_from(&accumulated_text);
                        if config_mode_changed_by_turn && owns_view() {
                            self.config.write().await.teaching_mode = active_teaching_mode;
                        }
                        let _ = tx.send(RuntimeEvent::StepDraftDiscarded {
                            message: "本轮在提交下一步前中断：暂存工具调用与焦点已丢弃，当前 Step 保持不变。".into(),
                        }).await;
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
                    session_state.pending_retry = Some(PendingRetryState {
                        prompt: user_prompt.clone(),
                        assistant_msg_id: Some(asst_msg_id.clone()),
                        partial_text: format!("{retry_prefix}{accumulated_text}"),
                    });
                    session_state.history = local_history;
                    session_state.teaching_mode = current_mode;
                    if !self.publish_turn_state(&turn_key, session_state, &cancel).await {
                        self.clear_turn_cancel(&turn_key, run_id).await;
                        return;
                    }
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
            let mut announced_thinking = checkpoint.continuing();
            let mut stream_failed = false;

            while let Some(item) = stream.next().await {
                match item {
                    Ok(chunk) => {
                        assembler_blk.push(&chunk);
                        retry_timeline.record(&chunk);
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
                                if let Some(start) = thinking_started_at.take() {
                                    thinking_duration_sec = Some(start.elapsed().as_secs_f64().max(1.0).round());
                                }
                                let _ = tx
                                    .send(RuntimeEvent::ToolPreparing {
                                        id: id.clone(),
                                        name: name.clone(),
                                    })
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

            drop(stream);
            if !stream_failed && !cancel.is_cancelled() {
                // A provider can report valid usage even if the output budget
                // ran out during reasoning. Settle before surfacing that failure.
                let mut all = self.session_telemetry.write().await;
                let (stats_snapshot, last_usage) = {
                    let tel = all.get_mut(&turn_key).expect("session telemetry initialized");
                    let usage = tel.finish_model_step(&assembler_blk.usage, started.elapsed().as_secs_f64(), &cfg);
                    (tel.clone(), usage)
                };
                drop(all);
                let _ = tx.send(RuntimeEvent::Telemetry { stats: stats_snapshot.clone() }).await;
                self.persist_telemetry(&turn_key, &stats_snapshot, last_usage.as_ref(), Some(&origin_doc_id)).await;
                if assembler_blk.thinking_cut_short() && !cancel.is_cancelled()
                    && checkpoint.extend_once(&self.llm, &cfg, &local_history, &mode_tools, &assembler_blk.usage,
                        &accumulated_reasoning[reasoning_start..]).await
                {
                    continue;
                }
                if let Some(error) = retry_timeline.incomplete_response(&assembler_blk, &checkpoint) {
                    stream_failed = true;
                    if !cancel.is_cancelled() { let _ = tx.send(error).await; }
                }
            }
            if stream_failed {
                if cancel.is_cancelled() {
                    self.clear_turn_cancel(&turn_key, run_id).await;
                    return;
                }
                if staged_next_step && !step_committed {
                    staged_ui_effects.clear();
                    if standalone_exam_bank_mutated {
                        origin_turn_doc.exam_papers = turn_doc.read().await.exam_papers.clone();
                        if let Err(message) = self.persist_turn_doc_update_from_base(
                            &origin_turn_doc,
                            Some(&doc_snapshot),
                            &origin_doc_id,
                            origin_session_id.as_deref(),
                            None,
                            Some(active_teaching_mode),
                            &[],
                        ).await {
                            let _ = tx.send(RuntimeEvent::Error { message }).await;
                        }
                    }
                    *turn_focus.write().await = pre_turn_focus.clone();
                    current_mode = active_teaching_mode;
                    local_history = pre_loop_history.clone();
                    substream_text.clone_from(&accumulated_text);
                    if config_mode_changed_by_turn && owns_view() {
                        self.config.write().await.teaching_mode = active_teaching_mode;
                    }
                    let _ = tx.send(RuntimeEvent::StepDraftDiscarded {
                        message: "本轮在提交下一步前中断：暂存工具调用与焦点已丢弃，当前 Step 保持不变。".into(),
                    }).await;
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
                session_state.pending_retry = Some(PendingRetryState {
                    prompt: user_prompt.clone(),
                    assistant_msg_id: Some(asst_msg_id.clone()),
                    partial_text: format!("{retry_prefix}{accumulated_text}"),
                });
                session_state.history = local_history;
                session_state.teaching_mode = current_mode;
                if !self.publish_turn_state(&turn_key, session_state, &cancel).await {
                    self.clear_turn_cancel(&turn_key, run_id).await;
                    return;
                }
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

            let mut assistant_msg = assembler_blk.into_message();
            checkpoint.complete(&mut assistant_msg);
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
            ).await;
            local_history.push(assistant_msg.clone());
            if owns_view() {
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
            let round_signature = {
                let mut hasher = DefaultHasher::new();
                for (_, name, args) in &tool_calls {
                    name.hash(&mut hasher);
                    args.hash(&mut hasher);
                }
                hasher.finish()
            };
            let round_start_revision = tool_ctx.document.read().await.revision;
            let mut round_had_effect = false;
            let mut round_all_errors = true;
            let mut batch = crate::tool_batch::ToolBatch::new(
                tool_calls, &self.tools, &tool_ctx, tool_role, crate::tool_batch::Events::Turn(&tx),
            ).await;
            while let Some(((tc_id, tc_name, tc_args), read)) = batch.next(current_mode, &cancel).await {
                if cancel.is_cancelled() {
                    let aborted_res = Message::tool_result(
                        &tc_id,
                        "已由用户中止，跳过该工具调用。",
                        true,
                    );
                    local_history.push(aborted_res.clone());
                    if owns_view() {
                        self.history.write().await.push(aborted_res);
                    }
                    continue;
                }
                let slide_batch = matches!(tc_name.as_str(), "slide_create_deck" | "slide_prepare_steps");
                let branch_blocks_step = branch_parent_step.is_some()
                    && (slide_batch || matches!(tc_name.as_str(), "commit_step" | "handover_control"));
                // A child may have been added while the model was streaming.
                // A view switch never changes whose permissions this turn uses.
                if tool_role == ToolRole::Teacher && !mainline_locked
                    && (tc_name == "skill" || mainline_file_or_step_tool(&tc_name))
                {
                    let live = self.document.read().await;
                    if live.id == origin_doc_id {
                        mainline_teaching_blocked |= mainline_has_branches(&live, origin_session_id.as_deref());
                        if mainline_three_tier_file_lock(&live, origin_session_id.as_deref()) {
                            mainline_locked = true;
                            mode_tools.retain(|schema| !mainline_file_or_step_tool(&schema.name));
                        }
                    }
                }
                let reported = read.is_some();
                let outcome = if let Some(outcome) = read {
                    outcome
                } else if mainline_locked && mainline_file_or_step_tool(&tc_name) {
                    ToolOutcome::mainline_read_only(&tc_id, &tc_name)
                } else if mainline_teaching_blocked && mainline_teaching_tool(&tc_name) {
                    ToolOutcome::mainline_teaching_read_only(&tc_id, &tc_name)
                } else if branch_blocks_step {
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
                    round_all_errors = false;
                    if outcome.ui_effect.is_some() || outcome.concludes_turn {
                        round_had_effect = true;
                    }
                }
                // A complete deck is one atomic publication. Keep the tool loop open for
                // visual inspection and local edits; no StepCommitted event per page.
                if slide_batch && !outcome.is_error && matches!(outcome.ui_effect, Some(StudyUiEffect::CanvasMutated { .. })) {
                    step_committed = true;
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
                    if let StudyUiEffect::TeachingBranchCreated {
                        session_id,
                        title,
                        task,
                        course_arrangement,
                        initial_prompt,
                    } = effect
                    {
                        mainline_teaching_blocked = true;
                        // Persist delegated branches directly in Rust so background mainline
                        // runs (even when the user switched notebooks or closed the view)
                        // always commit both the child session and `teachingBranchLinks`.
                        if !origin_is_branch {
                            if let Some(parent_sid) = origin_session_id.as_deref() {
                                let mut doc_w = turn_doc.write().await;
                                materialize_teaching_branch(
                                    &mut doc_w,
                                    parent_sid,
                                    &asst_msg_id,
                                    session_id,
                                    title,
                                    task,
                                    course_arrangement,
                                    initial_prompt,
                                );
                            }
                        }
                    }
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
                                kernel_tools::ensure_opened_stage_file(&mut doc_w, session_id, *stage);
                                rotate_step_history(&mut doc_w, previous_stage, *stage);
                                let rotated_steps = doc_w.steps.clone();
                                let rotated_histories = doc_w.step_histories.clone();
                                let active_ids = doc_w.stage_file_active_ids.clone();
                                let active_names = doc_w.stage_file_active_names.clone();
                                if let Some(stage_data) = doc_w
                                    .sessions
                                    .iter_mut()
                                    .find(|s| s.id == session_id)
                                    .and_then(|s| s.stage_data.as_mut())
                                {
                                    stage_data.steps = rotated_steps;
                                    stage_data.step_histories = rotated_histories;
                                    stage_data.stage_file_active_ids = active_ids;
                                    stage_data.stage_file_active_names = active_names;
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
                        if owns_view() {
                            let mut cfg_w = self.config.write().await;
                            cfg_w.teaching_mode = new_mode;
                            config_mode_changed_by_turn = true;
                        }
                        mode_tools = self.tools.schemas_for_role(new_mode, tool_role);
                        if staged_next_step {
                            mode_tools.retain(|schema| !schema.name.starts_with("lab_"));
                        }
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
                    let standalone_exam_bank_effect = matches!(
                        outcome.tool_name.as_str(),
                        "exam_create_paper" | "exam_grade_submission"
                    ) && matches!(effect, StudyUiEffect::CanvasMutated { .. });
                    if standalone_exam_bank_effect {
                        standalone_exam_bank_mutated = true;
                    }
                    if staged_next_step
                        && !matches!(effect, StudyUiEffect::TeachingBranchCreated { .. })
                        && !standalone_exam_bank_effect
                    {
                        // The completed slide deck supersedes intermediate draft snapshots.
                        // Keep routing effects, and allow visual fixes after publication.
                        if step_committed && (outcome.tool_name == "commit_step" || current_mode == TeachingMode::SlideStep) {
                            for staged in staged_ui_effects.drain(..) {
                                if slide_batch && matches!(staged, StudyUiEffect::CanvasMutated { .. }) {
                                    continue;
                                }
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
                    turn_recovery: None,
                    attachments: Vec::new(),
                    created_at: Utc::now(),
                });
                let tool_res_msg = Message::tool_result(
                    &outcome.tool_call_id,
                    &outcome.content,
                    outcome.is_error,
                );
                local_history.push(tool_res_msg.clone());
                if owns_view() {
                    self.history.write().await.push(tool_res_msg);
                }
                retry_timeline.finish_tool(&outcome, &tc_args);
                if !reported {
                    let _ = tx.send(RuntimeEvent::ToolFinished { outcome }).await;
                }
            }
            if !deferred_reminders.is_empty() {
                local_history.extend(deferred_reminders.clone());
                if owns_view() {
                    self.history.write().await.extend(deferred_reminders);
                }
            }

            // Persist incremental stage progress back to originating notebook & session.
            // A commit-required turn stays private until successful commit_step.
            let tdoc_snap = turn_doc.read().await.clone();
            if !staged_next_step || step_committed {
                if let Err(message) = self.persist_turn_doc_update_from_base(
                    &tdoc_snap,
                    Some(&doc_snapshot),
                    &origin_doc_id,
                    origin_session_id.as_deref(),
                    launched_stage,
                    Some(current_mode),
                    &[],
                )
                .await {
                    if config_mode_changed_by_turn && owns_view() && !cancel.is_cancelled() {
                        self.config.write().await.teaching_mode = active_teaching_mode;
                    }
                    self.finish_unsaved_turn(&turn_key, run_id, &cancel, &tx, message).await;
                    return;
                }
            }

            if reset_context_after_stage_switch && !mainline_teaching_blocked {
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
                        "系统已切换到新的活动文件（教学模式 {:?}），该舞台的写入/Step 工具现已解锁。旧模式的技能说明、工具清单和旧文件上下文全部失效；请严格以最新系统提示、最新技能说明和当前 tools 定义为准，继续完成用户刚才的请求。",
                        current_mode
                    ),
                ));
                if is_teaching_branch {
                    register_branch_task(&mut assembler, current_mode);
                }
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
                    for skill_name in &cfg.selective_skills {
                        let trimmed = skill_name.trim();
                        if trimmed.is_empty() || trimmed == current_mode.skill_name() {
                            continue;
                        }
                        if let Ok(loaded) = reg.load(trimmed, true) {
                            fresh_msgs.push(Message::user_reminder(
                                "selective-skill",
                                SkillRegistry::render_skill_content(&loaded),
                            ));
                        }
                    }
                }
                fresh.history.extend(fresh_msgs);
                session_state = fresh;
                local_history = session_state.history.clone();
                if owns_view() {
                    *self.history.write().await = local_history.clone();
                }
            }

            let round_made_progress = round_had_effect
                || tool_ctx.document.read().await.revision != round_start_revision;
            if let Some(reason) = tool_loop_breaker.observe(
                round_signature,
                round_all_errors,
                round_made_progress,
                staged_next_step,
            ) {
                if !conclude_now {
                    let _ = tx
                        .send(RuntimeEvent::Error {
                            message: format!(
                                "TOOL_LOOP_CIRCUIT_OPEN: {reason}。本回合未提交的暂存改动会按事务规则丢弃；请查看已有结果后由用户决定是否重试或换一种做法。"
                            ),
                        })
                        .await;
                    break;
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
                        &cancel,
                    )
                    .await;
                if !visual_msgs.is_empty() {
                    local_history.extend(visual_msgs.clone());
                    if owns_view() {
                        self.history.write().await.extend(visual_msgs);
                    }
                }
            }

            if conclude_now {
                break;
            }
            if staged_next_step && !step_committed && !mainline_teaching_blocked {
                let reminder = Message::user_reminder(
                    "step-commit-required",
                    if current_mode == TeachingMode::SlideStep {
                        "【幻灯片提交护栏】新课件用 slide_create_deck 一次提交全部页面与 Step 讲稿 stepNarration。旧课件补齐后调用 slide_prepare_steps，完整提交前改动暂存。"
                    } else {
                        "【下一步提交护栏】本轮只负责把下一 Step 作为独立新快照推进。刚才的工具改动仍暂存在私有草稿中，尚未修改学习者正在看的当前 Step。请在同一轮内完成本步并成功调用 commit_step；若本轮未成功提交，所有暂存改动与焦点更新都会被丢弃，不能把操作留在当前 Step。"
                    },
                );
                local_history.push(reminder.clone());
                if owns_view() {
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
        let rolled_back = staged_next_step && !step_committed;
        if rolled_back {
            // No successful commit_step: discard every staged edit/focus change.
            // The persisted live document and all already-sent UI remain untouched.
            staged_ui_effects.clear();
            if standalone_exam_bank_mutated {
                // Roll back the private Step draft while retaining only the
                // independent shared exam-bank mutation emitted above.
                origin_turn_doc.exam_papers = turn_doc.read().await.exam_papers.clone();
            }
            *turn_focus.write().await = pre_turn_focus.clone();
            current_mode = active_teaching_mode;
            launched_stage = None;
            handover = false;
            lesson_completed = false;
            local_history = pre_loop_history.clone();
            if config_mode_changed_by_turn && owns_view() {
                self.config.write().await.teaching_mode = active_teaching_mode;
            }
            let reminder = Message::user_reminder(
                "step-commit-rollback",
                if active_teaching_mode == TeachingMode::SlideStep {
                    "上一轮未提交完整课件，暂存改动已丢弃。下次请用 slide_create_deck 一次提交整套页面与 Step 讲稿 stepNarration，或在补齐旧课件后用 slide_prepare_steps 提交全部步骤。"
                } else {
                    "上一轮未成功调用 commit_step，所有暂存工具改动均已丢弃，没有修改当前 Step。不要假设那些改动已经生效；以后收到下一步指令时，请在一个回合内生成并 commit_step 收尾。"
                },
            );
            local_history.push(reminder);
            let _ = tx
                .send(RuntimeEvent::StepDraftDiscarded {
                    message: if active_teaching_mode == TeachingMode::SlideStep {
                        "整套幻灯片和讲解步骤未提交，已保留原课件。".into()
                    } else {
                        "未提交下一 Step：本轮暂存改动与焦点已丢弃，当前 Step 保持不变。".into()
                    },
                })
                .await;
        }

        strip_retry_continuation_reminders(&mut local_history);

        // Persist final turn messages + stage snapshot durably (survives switching sessions OR notebooks!)
        let mut final_persisted_msgs = Vec::new();
        let mut final_tdoc = if rolled_back {
            origin_turn_doc.clone()
        } else {
            turn_doc.read().await.clone()
        };
        // Persist teaching-branch completion status directly in Rust so branches
        // running in the background while another notebook is open also record `done`.
        if is_teaching_branch && !rolled_back {
            if let Some(sid) = origin_session_id.as_deref() {
                if let Some(sess) = final_tdoc.sessions.iter_mut().find(|s| s.id == sid) {
                    if let Some(serde_json::Value::Object(view)) = sess.view_state.as_mut() {
                        if view.get("branchKind").and_then(serde_json::Value::as_str) == Some("teaching-task") {
                            view.insert("branchProduction".into(), serde_json::Value::String("done".into()));
                        }
                    }
                }
            }
        }

        let fallback_bubble = if rolled_back || mainline_teaching_blocked {
            String::new()
        } else if step_committed && current_mode == TeachingMode::SlideStep {
            format!("已生成 {} 页幻灯片和对应的讲解步骤。", final_tdoc.steps.len())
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
                next_suggestions: if rolled_back || mainline_teaching_blocked {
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
                turn_recovery: None,
                attachments: Vec::new(),
                created_at: Utc::now(),
            });
            retry_timeline.finalize(&mut final_persisted_msgs[0]);
            final_persisted_msgs.extend(tool_session_msgs);
        }

        let saved = if rolled_back && !standalone_exam_bank_mutated {
            self.persist_turn_messages_only(
                &origin_doc_id,
                origin_session_id.as_deref(),
                &final_persisted_msgs,
            )
            .await
        } else {
            self.persist_turn_doc_update_from_base(
                &final_tdoc,
                Some(&doc_snapshot),
                &origin_doc_id,
                origin_session_id.as_deref(),
                launched_stage,
                Some(current_mode),
                &final_persisted_msgs,
            )
            .await
        };
        if let Err(message) = saved {
            self.finish_unsaved_turn(&turn_key, run_id, &cancel, &tx, message).await;
            return;
        }

        // Save per-session LLM conversation state for future turns on this session
        session_state.history = local_history.clone();
        session_state.teaching_mode = current_mode;
        if !self.publish_turn_state(&turn_key, session_state, &cancel).await {
            self.clear_turn_cancel(&turn_key, run_id).await;
            return;
        }
        if owns_view() {
            let still_active_view = {
                let live = self.document.read().await;
                live.id == origin_doc_id && live.active_session_id == origin_session_id
            };
            if still_active_view {
                *self.history.write().await = local_history.clone();
                *self.focus.write().await = turn_focus.read().await.clone();
            }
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
    /// budget and stacks both backoffs. A length continuation follows a completed
    /// stream and carries new progress, independently of transport retries.
    pub(crate) async fn request_provider_stream(
        &self,
        req: GenerateRequest,
        cancel: CancellationToken,
    ) -> Result<kernel_llm::ChunkStream, LlmError> {
        self.llm.stream(req, cancel).await
    }
}

#[cfg(test)]
#[path = "turn_tests.rs"]
mod tests;
