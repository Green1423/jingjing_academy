use crate::reasoning_resume::ThinkingCheckpoint;
use crate::sessions::{concierge_turn_key, TurnRetryRequest};
use crate::turn::{append_turn_input, RetryTimeline, ToolLoopBreaker};
use crate::turn_context::build_user_turn_message;
use crate::visual_feedback::strip_visual_inspect_images;
use crate::{AcademyRuntime, RuntimeEvent, TurnImageInput};
use chrono::Utc;
use futures_util::StreamExt;
use kernel_llm::types::*;
use kernel_tools::{
    AskUserRequest, CommandApprovalRequest, StudyToolContext, SwarmUpdateEvent, ToolRole,
};
use kernel_vault::{SessionMessage, TeachingMode};
use std::sync::atomic::AtomicUsize;
use std::sync::Arc;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use tokio::sync::{mpsc, RwLock};
use uuid::Uuid;

impl AcademyRuntime {
    /// Runs a dedicated Notebook Hub Study Concierge turn (isolated from teaching session history).
    /// Supports both interactive user Concierge threads AND background System Concierge auto-sync!
    pub async fn run_concierge_turn(
        self: &Arc<Self>,
        user_prompt: String,
        notebook_id: Option<String>,
        concierge_session_id: Option<String>,
        is_system: bool,
        assistant_msg_id: Option<String>,
        images: Option<Vec<TurnImageInput>>,
        retry: Option<TurnRetryRequest>,
        tx: mpsc::Sender<RuntimeEvent>,
    ) {
        let cfg = self.config.read().await.clone();
        let origin_doc_id = match notebook_id {
            Some(id) => id,
            None => self.document.read().await.id.clone(),
        };
        let effective_cid = concierge_session_id
            .clone()
            .unwrap_or_else(|| {
                if is_system {
                    "concierge-system".into()
                } else {
                    "concierge-academic".into()
                }
            });
        // The fixed 系统 thread is always a system-concierge turn, even when
        // a user opens it manually and sends a message from the Hub composer.
        // Keep the prompt, tool-approval policy and persistence semantics tied
        // to the thread itself instead of trusting only the caller's flag.
        let is_system = resolve_concierge_is_system(is_system, &effective_cid);
        let is_exam_teacher = effective_cid == "concierge-exam";
        let tool_role = if is_exam_teacher {
            ToolRole::ConciergeExam
        } else if is_system {
            ToolRole::ConciergeSystem
        } else {
            ToolRole::ConciergeAcademic
        };
        let turn_key = concierge_turn_key(&origin_doc_id, Some(&effective_cid));

        let doc_snap = match self.snapshot_turn_doc(&origin_doc_id, None).await {
            Ok(doc) => doc,
            Err(message) => {
                let _ = tx.send(RuntimeEvent::Error { message }).await;
                let _ = tx.send(RuntimeEvent::TurnFinished {
                    step_committed: false, handover: false, lesson_completed: false,
                }).await;
                return;
            }
        };
        let history_src: &[SessionMessage] = doc_snap
            .concierge_sessions
            .iter()
            .find(|c| c.id == effective_cid)
            .map(|c| c.messages.as_slice())
            .unwrap_or(&doc_snap.concierge_messages);
        let previous = retry.as_ref().and_then(|request|
            request.recovery_row(history_src, assistant_msg_id.as_deref()?, &user_prompt));
        if retry.as_ref().is_some_and(|request| request.attempt_id.is_some()) && previous.is_none() {
            let _ = tx.send(RuntimeEvent::Error {
                message: "未找到匹配的恢复记录，请重新打开会话后重试。".into(),
            }).await;
            let _ = tx.send(RuntimeEvent::TurnFinished {
                step_committed: false, handover: false, lesson_completed: false,
            }).await;
            return;
        }
        // Scoped cancellation: NEVER cancels any teaching session or any other concierge thread!
        let (run_id, cancel) = self.register_turn_cancel(&turn_key).await;

        let turn_doc = Arc::new(RwLock::new(doc_snap.clone()));
        let turn_focus = Arc::new(RwLock::new(self.focus.read().await.clone()));
        let workspace_root = self.vault.notebook_workspace_dir(&doc_snap.id);

        let topics_str = if doc_snap.topics.is_empty() {
            "暂无（可调用 notebook_update_overview 规划）".to_string()
        } else {
            let lines = doc_snap
                .topics
                .iter()
                .map(|t| {
                    let req = t
                        .teaching_requirements
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(|s| {
                            let preview: String = s.chars().take(60).collect();
                            if s.chars().count() > 60 {
                                format!(" [教学需求:{preview}…]")
                            } else {
                                format!(" [教学需求:{preview}]")
                            }
                        })
                        .unwrap_or_default();
                    format!(
                        "  - `{}` {} ({}/{}, {}){}",
                        t.id, t.title, t.completed, t.total, t.status, req
                    )
                })
                .collect::<Vec<_>>()
                .join("\n");
            format!("\n{lines}")
        };
        let teaching_req_str = doc_snap
            .teaching_requirements
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("暂无（可用 notebook_update_overview 的 teachingRequirements 填写）");
        let sessions_str = if doc_snap.sessions.is_empty() {
            "暂无已有讲解会话".to_string()
        } else {
            doc_snap
                .sessions
                .iter()
                .take(12)
                .map(|s| {
                    format!(
                        "`{}` 「{}」(舞台:{:?}, 消息:{}条)",
                        s.id,
                        s.title,
                        s.active_stage,
                        s.messages.len()
                    )
                })
                .collect::<Vec<_>>()
                .join("；")
        };
        let sched_str = if doc_snap.schedules.is_empty() {
            "暂无".to_string()
        } else {
            doc_snap
                .schedules
                .iter()
                .map(|s| {
                    format!(
                        "`{}` {}({}{}{})",
                        s.id,
                        s.title,
                        s.schedule_label,
                        if s.enabled { "" } else { ", 已暂停" },
                        s.source_session_id
                            .as_deref()
                            .map(|sid| format!(", 来源会话:{sid}"))
                            .unwrap_or_default()
                    )
                })
                .collect::<Vec<_>>()
                .join("、")
        };
        let papers_str = if doc_snap.exam_papers.is_empty() {
            "暂无".to_string()
        } else {
            let mut listed = doc_snap
                .exam_papers
                .iter()
                .take(6)
                .map(|p| {
                    let status = if p.submitted {
                        match p.total_score {
                            Some(score) => format!("已提交 {score:.0}/{}", p.max_score),
                            None => "已提交待批改".to_string(),
                        }
                    } else {
                        "未提交".to_string()
                    };
                    format!("`{}`《{}》（{}）", p.id, p.title, status)
                })
                .collect::<Vec<_>>()
                .join("；");
            if doc_snap.exam_papers.len() > 6 {
                listed.push_str(&format!("…等共 {} 份", doc_snap.exam_papers.len()));
            }
            listed
        };
        let labs_str = match kernel_tools::lab_list(workspace_root.clone()).await {
            Ok(labs) if !labs.is_empty() => {
                let mut listed = labs
                    .iter()
                    .take(10)
                    .map(|lab| format!("`{}`「{}」", lab.lab_id, lab.title))
                    .collect::<Vec<_>>()
                    .join("、");
                if labs.len() > 10 {
                    listed.push_str(&format!("…等共 {} 个", labs.len()));
                }
                listed
            }
            _ => "暂无".to_string(),
        };
        let sources_str = if doc_snap.sources.is_empty() {
            "暂无".to_string()
        } else {
            doc_snap
                .sources
                .iter()
                .map(|s| format!("`{}`({})", s.id, s.title))
                .collect::<Vec<_>>()
                .join("、")
        };

        let sys_role = if is_exam_teacher {
            "你是「鲸鲸大学堂」笔记本的【命题老师】。\n\
             【核心职责与铁律】\n\
             1. 你专职为学习任务、定时抽查与用户指定范围命制试卷：直接调用 `exam_create_paper`，把试卷收入本笔记本「试题集」。\n\
             2. **严禁调用 `notebook_create_session` / `notebook_resume_session`**：不新建学习会话，也不拉起或切换任何讲解舞台；不批改整场试卷。\n\
             3. 你可以调用 `notebook_read_state` / `stage_read_exam` 了解学习进度、已有学习任务与已有试卷，避免重复；需要时可用 `read_study_file` / `read_pdf_pages` 读取资料。\n\
             4. 若用户指明试卷来自某个已有学习会话，或本次命题与某个会话同主题，请尽量把该会话的 id 传入 `sourceSessionId`；如果用户只是要求为学习任务出题，直接调用 `exam_create_paper` 即可。\n\
             5. 题量按学习任务合理设置（一般 5~8 题，覆盖重点与易错点），给出参考答案、分值与逐题解析。出卷后用 1~2 句简洁中文告诉学生：试卷已收入本笔记本「试题集」，请到左侧「试题集」作答。\n\
             6. 不要擅自新增或修改定时学习任务；只有用户明确要求时才处理学习任务。"
        } else if is_system {
            if doc_snap.topics.is_empty() && doc_snap.focus_lessons.is_empty() {
                "你是【系统学习管家】，正在为刚新建的笔记本初始化首页展示内容。请结合用户的学习目标与已附加资料（若已附加文件可先调用 `read_study_file` 或 PDF 截图工具 `read_pdf_pages` 了解大纲），立即调用 `notebook_update_overview` 规划并写入结构清晰的「学习进度模块 (`topics`)」与「重点课程 (`focusLessons`)」；如用户给出了明确的教学要求、参考教材/资料或检验偏好，可填入通用或各模块的 `teachingRequirements`（点击对应进度模块时会自动加在自动生成的学习提示词后面）。学习任务：只有用户明确要求安排/修改时才调用 `schedule_study_task`（此时才传 `userRequested: true`），大多数轮次不要安排；优先用相同标题或相同 topic+kind 更新/复用已有任务，不重复新增（自动建议在已有任务时会被节流）。严禁主动拉起新讲解会话；完成后用 2~4 句简洁中文汇报首页已初始化的内容。"
            } else {
                "你是系统自动触发的【系统学习管家】，负责维护并同步本笔记本首页展示内容（进度模块、重点课程、学习任务）。请审视最新事件，立即调用 `notebook_update_overview` 更新对应主题的完成度 (`completed`/`status`) 与下一阶段推荐重点课程：`topics` 默认按原 `id`/`title` 增量合并（未传入的既有章节会自动保留），日常同步只需传入有变动的章节（带原 `id` 与 `title`，省略未改动的 `teachingRequirements` 自动保留原需求），切勿传 `replaceTopics: true` 或删减未涉及章节。学习任务：不要自动新增，只有用户明确要求时才调用 `schedule_study_task`（`userRequested: true`），大多数轮次不要安排；优先复用/更新已有任务，不重复新增；若本次事件来自某个学习会话且确需设置任务，请把该会话 id 传入 `sourceSessionId`。若同一节知识点要补充或出题，优先调取对应已有学习会话，确实没有相关会话才新建。最后用 2~3 句简洁中文汇报首页已更新的内容（不要调起新会话）。"
            }
        } else {
            "你是「鲸鲸大学堂」笔记本的【教务处学习管家】。\n\
             【核心职责与铁律】\n\
             1. 你只负责「教务规划、更新首页进度、教学需求与重点课程、安排定时学习任务/抽查、以及把讲解/转化任务布置派发下去」。当用户提出通用或分章节的教学要求（如指定资料/sourceId、重难点、难度风格、实操/交互实验或检验要求）时，调用 `notebook_update_overview` 填写通用或对应 `topics[].teachingRequirements`，它会自动加在点击进度模块自动生成的学习提示词后面；`topics` 默认按原 `id`/`title` 增量合并并保留未提及章节，仅在用户明确要求重写大纲或删减章节时才传 `replaceTopics: true` 或 `removeTopicIds`。\n\
             2. **严禁亲自讲解或亲自做转化任务！** 绝对不要在教务处对话框里长篇大论讲知识点、推导公式、写长笔记、或直接把用户上传的图片/PDF/文档转写整理成笔记。\n\
             3. 讲解、制作或资料转化交给学习会话。同一节已有合适课堂用 `notebook_resume_session`，否则用 `notebook_create_session` 新建空白课堂。仅通过新写的 `initialPrompt` 交代目标、范围、交付要求与资料 ID（sourceId），保留用户指定形式，未指定时让讲师选择。不要传舞台、文件或技能参数，不要照抄整句或编排授课顺序。\n\
             4. 用户要交互网页、模拟器、可点击操作并观察状态变化的演示时，在任务说明中明确要求使用交互实验室（Lab），写清可操作的控件和应看到的结果。例如矩阵求逆演示可要求点击行变换后同步显示增广矩阵。不要把网页交互改成自由画布、卡片或教学 Step。命题直接用 `exam_create_paper` 收入试题集，无需新建课堂。\n\
             5. 学习任务要低频：大多数轮次不要安排新任务；只有用户在当前消息中明确要求安排/修改时，才调用 `schedule_study_task` 并传 `userRequested: true`；自动建议/系统同步传 `userRequested: false`（已有任务时会被节流不新增）。已有相同标题或相同 topic+kind 的任务会被更新而非重复新增，优先复用/更新已有任务，不重复安排；若任务来自某个学习会话，请传该会话 id 作为 `sourceSessionId`。\n\
             6. 续学必须写 `followUpPrompt`。新建、续学、教学需求与定时任务均不得写「先讲xx」式指令、逐段讲稿或替讲师起开场白。\n\
             7. 布置后用一两句话告知会话名称及是否即将进入，勿把派发说成已经制作完成。"
        };

        let sys_prompt = format!(
            "{sys_role}\n当前笔记本：《{}》\n\
             - 通用教学需求：{}\n\
             - 进度模块：{}\n\
             - 已有学习会话（可用 notebook_resume_session 调取）：{}\n\
             - 已有交互实验：{}\n\
             - 学习任务/定时抽查：{}\n\
             - 已有试题集试卷：{}\n\
             - 学习资料：{}\n\
             请回复精炼干练、条理清晰。",
            doc_snap.title,
            teaching_req_str,
            topics_str,
            sessions_str,
            labs_str,
            sched_str,
            papers_str,
            sources_str
        );
        let mut messages: Vec<Message> = vec![Message::system(sys_prompt)];
        let history_src = crate::sessions::prior_turns(history_src);
        let recent_start = history_src.len().saturating_sub(12);
        for m in &history_src[recent_start..] {
            if let Some(retry_ctx) = &retry {
                if m.role == "assistant" && Some(m.id.as_str()) == assistant_msg_id.as_deref() {
                    continue;
                }
                if m.role == "user"
                    && (retry_ctx
                        .user_message_id
                        .as_deref()
                        .is_some_and(|id| m.id == id)
                        || (retry_ctx.user_message_id.is_none() && m.text == user_prompt))
                {
                    // The current request is appended below with its original images.
                    continue;
                }
            }
            if m.role == "user" {
                messages.push(Message::user(&m.text));
            } else if m.role == "assistant" && !m.text.trim().is_empty() {
                messages.push(Message {
                    role: MessageRole::Assistant,
                    content: vec![ContentBlock::Text {
                        text: m.text.clone(),
                    }],
                    tool_call_id: None,
                    is_error: Some(false),
                    source_kind: None,
                });
            }
        }
        let retry_prefix = append_turn_input(
            &mut messages, build_user_turn_message(&user_prompt, images), None, retry.as_ref(),
        );
        let mut retry_timeline = retry.as_ref()
            .map(|_| RetryTimeline::new(previous, &retry_prefix))
            .unwrap_or_default();
        let mut checkpoint = ThinkingCheckpoint::from_retry(
            &self.llm, retry.as_ref(), previous, &cfg, false,
        ).await.unwrap_or_default();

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

        // Concierge tools (web_search / web_fetch / ask_user, and any hidden dispatch
        // attempt) now go through the same approval gate as teaching turns.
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
            // Interactive Hub turns can ask the learner; automatic System Concierge
            // syncs must fail closed instead of blocking on an invisible prompt.
            approval_tx: if is_system { None } else { Some(approval_tx) },
            ask_user_gate: Arc::clone(&self.ask_user_gate),
            ask_user_tx: Some(ask_tx),
            lab: None,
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
            origin_is_branch: false,
            is_teaching_branch: false,
            teaching_branches_this_turn: Arc::new(AtomicUsize::new(0)),
            cancel: Some(cancel.clone()),
        };
        let tool_ctx = Arc::new(tool_ctx);
        let concierge_tools = self
            .tools
            .schemas_for_role(TeachingMode::Concierge, tool_role);
        let mut accumulated_text = String::new();
        let mut accumulated_reasoning = String::new();
        let mut tool_msgs: Vec<SessionMessage> = Vec::new();
        let mut visual_inspect_counts: std::collections::HashMap<String, u8> =
            std::collections::HashMap::new();
        let asst_msg_id = assistant_msg_id
            .unwrap_or_else(|| format!("cm-a-{}", &Uuid::new_v4().to_string()[..8]));

        let mut tool_loop_breaker = ToolLoopBreaker::default();
        let mut breaker_stop_reason: Option<&'static str> = None;
        loop {
            if cancel.is_cancelled() {
                break;
            }
            let reasoning_start = accumulated_reasoning.len();
            let mut build_request = |history: &[Message]|
                checkpoint.build_request(&cfg, history, &concierge_tools, &turn_key);
            let mut stream_res = self.request_provider_stream(build_request(&messages), cancel.clone()).await;
            if let Err(ref e) = stream_res {
                let err_lower = e.to_string().to_ascii_lowercase();
                if (err_lower.contains("image")
                    || err_lower.contains("vision")
                    || err_lower.contains("multimodal")
                    || err_lower.contains("unsupported"))
                    && strip_visual_inspect_images(&mut messages)
                {
                    let retry_req = build_request(&messages);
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

            let mut blk = BlockAssembler::default();
            let mut announced_thinking = checkpoint.continuing();
            let mut stream_failed = false;
            while let Some(item) = stream.next().await {
                match item {
                    Ok(chunk) => {
                        blk.push(&chunk);
                        retry_timeline.record(&chunk);
                        match &chunk {
                            StreamChunk::ReasoningDelta { delta, .. } => {
                                accumulated_reasoning.push_str(delta);
                                if !announced_thinking {
                                    announced_thinking = true;
                                    let _ = tx.send(RuntimeEvent::ThinkingStarted).await;
                                }
                                let _ = tx
                                    .send(RuntimeEvent::ReasoningDelta {
                                        delta: delta.clone(),
                                    })
                                    .await;
                            }
                            StreamChunk::TextDelta { delta, .. } => {
                                accumulated_text.push_str(delta);
                                let _ = tx
                                    .send(RuntimeEvent::TextDelta {
                                        delta: delta.clone(),
                                    })
                                    .await;
                            }
                            StreamChunk::ToolCallStart { id, name, .. } => {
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
                        stream_failed = true;
                        break;
                    }
                }
            }

            drop(stream);
            if !stream_failed && !cancel.is_cancelled() {
                if blk.thinking_cut_short()
                    && checkpoint.extend_once(&self.llm, &cfg, &messages, &concierge_tools, &blk.usage,
                        &accumulated_reasoning[reasoning_start..]).await
                {
                    continue;
                }
                if let Some(error) = retry_timeline.incomplete_response(&blk, &checkpoint) {
                    stream_failed = true;
                    let _ = tx.send(error).await;
                }
            }
            if stream_failed {
                if cancel.is_cancelled() {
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

            let mut assistant_msg = blk.into_message();
            checkpoint.complete(&mut assistant_msg);
            let tool_calls: Vec<(String, String, String)> = assistant_msg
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
            messages.push(assistant_msg);
            if tool_calls.is_empty() {
                break;
            }
            let round_signature = {
                let mut hasher = DefaultHasher::new();
                for (_, name, args) in &tool_calls {
                    name.hash(&mut hasher);
                    args.hash(&mut hasher);
                }
                hasher.finish()
            };
            let round_start_revision = tool_ctx.document.read().await.revision;
            let mut round_all_errors = true;
            let mut round_had_effect = false;
            let mut executed_for_visual: Vec<(String, String)> = Vec::new();
            let mut batch = crate::tool_batch::ToolBatch::new(
                tool_calls, &self.tools, &tool_ctx, tool_role, crate::tool_batch::Events::Turn(&tx),
            ).await;
            while let Some(((tc_id, tc_name, tc_args), read)) = batch.next(TeachingMode::Concierge, &cancel).await {
                if cancel.is_cancelled() {
                    break;
                }
                let reported = read.is_some();
                let outcome = match read {
                    Some(outcome) => outcome,
                    None => self.tools.execute_one_allowed_for_role(
                        &tc_id, &tc_name, &tc_args, &tool_ctx, TeachingMode::Concierge, tool_role,
                    ).await,
                };
                if !outcome.is_error {
                    executed_for_visual.push((tc_name.clone(), tc_args.clone()));
                    round_all_errors = false;
                }
                if let Some(effect) = &outcome.ui_effect {
                    round_had_effect = true;
                    let _ = tx
                        .send(RuntimeEvent::UiEffect {
                            effect: effect.clone(),
                        })
                        .await;
                }
                tool_msgs.push(SessionMessage {
                    id: format!("{}{}", if is_system { "sys-t-" } else { "cm-t-" }, outcome.tool_call_id),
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
                messages.push(Message::tool_result(
                    &outcome.tool_call_id,
                    &outcome.content,
                    outcome.is_error,
                ));
                retry_timeline.finish_tool(&outcome, &tc_args);
                if !reported {
                    let _ = tx.send(RuntimeEvent::ToolFinished { outcome }).await;
                }
            }
            let tdoc_snap = turn_doc.read().await.clone();
            if let Err(message) = self.persist_concierge_doc_update_from_base(
                &tdoc_snap,
                Some(&doc_snap),
                &origin_doc_id,
                Some(&effective_cid),
                is_system,
                &[],
            )
            .await {
                self.finish_unsaved_turn(&turn_key, run_id, &cancel, &tx, message).await;
                return;
            }
            if !cancel.is_cancelled() && !executed_for_visual.is_empty() {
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
                    messages.extend(visual_msgs);
                }
            }
            let round_made_progress = round_had_effect
                || tool_ctx.document.read().await.revision != round_start_revision;
            if let Some(reason) = tool_loop_breaker.observe(
                round_signature,
                round_all_errors,
                round_made_progress,
                false,
            ) {
                breaker_stop_reason = Some(reason);
                break;
            }
        }

        // Stopped/replaced concierge turns must not overwrite newer state or fire a late
        // TurnFinished (the Hub clears its running flags on cancel itself).
        if cancel.is_cancelled() {
            self.clear_turn_cancel(&turn_key, run_id).await;
            return;
        }
        if let Some(reason) = breaker_stop_reason {
            let warning = format!(
                "TOOL_LOOP_CIRCUIT_OPEN: {reason}。学习管家已停止重复尝试并保留当前进度；请查看已有结果后决定是否重试或换一种说法。"
            );
            if !accumulated_text.is_empty() {
                accumulated_text.push_str("\n\n");
            }
            accumulated_text.push_str("⚠️ ");
            accumulated_text.push_str(&warning);
            let _ = tx.send(RuntimeEvent::Error { message: warning }).await;
        }

        // Durably persist final concierge reply + overview updates even if user switched notebooks!
        let mut final_msgs = Vec::new();
        if !accumulated_text.trim().is_empty() || !accumulated_reasoning.is_empty() || !tool_msgs.is_empty() {
            final_msgs.push(SessionMessage {
                id: asst_msg_id,
                role: "assistant".into(),
                text: format!("{retry_prefix}{accumulated_text}"),
                reasoning: (!accumulated_reasoning.is_empty()).then_some(accumulated_reasoning),
                tool_name: None,
                is_error: None,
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
            retry_timeline.finalize(&mut final_msgs[0]);
            final_msgs.extend(tool_msgs);
        }
        let final_tdoc = turn_doc.read().await.clone();
        if let Err(message) = self.persist_concierge_doc_update_from_base(
            &final_tdoc,
            Some(&doc_snap),
            &origin_doc_id,
            Some(&effective_cid),
            is_system,
            &final_msgs,
        )
        .await {
            self.finish_unsaved_turn(&turn_key, run_id, &cancel, &tx, message).await;
            return;
        }
        self.clear_turn_cancel(&turn_key, run_id).await;
        if cancel.is_cancelled() {
            return;
        }

        let _ = tx
            .send(RuntimeEvent::TurnFinished {
                step_committed: false,
                handover: false,
                lesson_completed: false,
            })
            .await;
    }
}

/// The fixed 系统 thread must always use system-concierge semantics, even when
/// the user manually opens it instead of an automatic background sync.
fn resolve_concierge_is_system(requested_system: bool, effective_cid: &str) -> bool {
    requested_system || effective_cid == "concierge-system"
}

#[cfg(test)]
mod concierge_routing_tests {
    use super::resolve_concierge_is_system;

    #[test]
    fn system_thread_keeps_system_semantics_when_opened_manually() {
        assert!(resolve_concierge_is_system(false, "concierge-system"));
        assert!(!resolve_concierge_is_system(false, "concierge-academic"));
        assert!(!resolve_concierge_is_system(false, "concierge-exam"));
        assert!(resolve_concierge_is_system(true, "concierge-system"));
    }

    #[test]
    fn concierge_history_and_system_role_are_isolated_and_tools_receive_turn_cancel() {
        let source = include_str!("concierge.rs");
        let production = source.split("#[cfg(test)]").next().unwrap();
        let system_block = &source[source.find("let sys_prompt = format!(").unwrap()
            ..source.find("let mut messages: Vec<Message> = vec![Message::system(sys_prompt)];").unwrap()];
        assert!(!system_block.contains("user_prompt"), "user text must not be embedded into the system role");
        let history_block = &source[source.find("let history_src: &[SessionMessage]").unwrap()
            ..source.find("let recent_start = history_src.len()").unwrap()];
        assert!(history_block.contains("find(|c| c.id == effective_cid)"), "history must resolve the effective Concierge thread");
        assert!(!history_block.contains("concierge_session_id"), "raw requested thread id must not bypass new-thread isolation");
        let ctx_block = &source[source.find("let tool_ctx = StudyToolContext").unwrap()
            ..source.find("let concierge_tools = self").unwrap()];
        assert!(ctx_block.contains("cancel: Some(cancel.clone()),"));
        assert!(!ctx_block.contains("cancel: None,"));
        assert!(!production.contains("for _sub in 0..10"));
        assert!(production.contains("let mut tool_loop_breaker = ToolLoopBreaker::default();"));
        assert!(production.contains("tool_loop_breaker.observe("));
        assert!(production.contains("breaker_stop_reason = Some(reason);"));
        assert!(production.contains("TOOL_LOOP_CIRCUIT_OPEN: {reason}。学习管家已停止重复尝试并保留当前进度"));
        assert!(production.contains("`{}` {} ({}/{}, {})"), "concierge prompt must expose each topic id explicitly");
        assert!(production.contains("切勿传 `replaceTopics: true`"), "system concierge must be instructed not to replace-delete untouched topics");
    }
}
