//! Session-scoped history compaction (`compact_session`).

use super::*;
use crate::sessions::session_turn_key;
use futures_util::StreamExt;
use kernel_llm::types::*;
use tokio_util::sync::CancellationToken;

/// Accumulates the compaction summary from the model stream. Any stream error, abnormal
/// finish, missing finish marker, or empty summary rejects the whole attempt, so callers
/// never commit a partial or placeholder summary over the live history.
async fn collect_compaction_summary<S>(mut stream: S) -> Result<String, String>
where
    S: futures_util::Stream<Item = Result<StreamChunk, LlmError>> + Unpin,
{
    let mut acc = String::new();
    let mut finish: Option<FinishReason> = None;
    while let Some(item) = stream.next().await {
        match item {
            Ok(StreamChunk::TextDelta { delta, .. }) => acc.push_str(&delta),
            Ok(StreamChunk::Finish { reason }) => finish = Some(reason),
            Ok(_) => {}
            Err(e) => return Err(format!("压缩摘要流中断，已保留原会话历史：{e}")),
        }
    }
    match finish {
        Some(FinishReason::Stop) => {}
        Some(reason) => {
            return Err(format!(
                "压缩摘要未正常结束（{reason:?}），已保留原会话历史。"
            ));
        }
        None => return Err("压缩摘要流缺少结束标记，已保留原会话历史。".into()),
    }
    let summary = acc.trim().to_string();
    if summary.is_empty() {
        return Err("压缩摘要为空，已保留原会话历史。".into());
    }
    Ok(summary)
}

/// Validates a successful summary and only then commits the compacted history plus the
/// session-scoped prompt/skill caches. On any validation failure the state is untouched.
fn commit_compaction(
    state: &mut SessionConversationState,
    history: &[Message],
    end_idx: usize,
    summary_text: &str,
) -> Result<Vec<Message>, String> {
    let summary_text = summary_text.trim();
    if summary_text.is_empty() {
        return Err("压缩摘要为空，已保留原会话历史。".into());
    }
    let tail = history
        .get(end_idx..)
        .ok_or_else(|| "压缩边界超出会话历史，已保留原会话历史。".to_string())?;
    if tail
        .first()
        .is_some_and(|m| m.role == MessageRole::Tool)
    {
        return Err("压缩尾部不能以孤立的工具结果开头，已保留原会话历史。".into());
    }

    // Only replace the summarized middle: keep the existing system head slot (replaced
    // again on the next rebuild) and the recent trailing messages.
    let mut next_hist = Vec::with_capacity(tail.len() + 2);
    if history
        .first()
        .is_some_and(|m| m.role == MessageRole::System)
    {
        next_hist.push(history[0].clone());
    }
    next_hist.push(Message::user_reminder(
        "compaction-summary",
        format!("<compaction_summary>\n{summary_text}\n</compaction_summary>"),
    ));
    next_hist.extend_from_slice(tail);

    // All fallible checks passed: publish the new history and invalidate the per-session
    // prompt caches so the next turn rebuilds the system head, skill catalog and mode skill.
    state.history = next_hist.clone();
    state.committed_prompt.needs_rebuild = true;
    state.last_runtime_ctx = None;
    state.last_skill_hash = None;
    state.last_injected_mode_skill = None;
    Ok(next_hist)
}

impl AcademyRuntime {
    /// Compacts session history strictly scoped to `(notebook_id, session_id)` following `dsh-compaction-basic`:
    /// 1. Prunes oversized historical tool outputs (model-free pass)
    /// 2. Summarizes middle history via LLM while keeping system head + trailing recent turns
    /// 3. Marks THAT session's `committed_prompt.needs_rebuild = true` so next step cleanly rebuilds system head.
    pub async fn compact_session(
        &self,
        notebook_id: Option<&str>,
        session_id: Option<&str>,
    ) -> Result<CompactionReport, String> {
        self.invalidate_prefetch().await;
        let (nb_id, sid) = {
            let doc = self.document.read().await;
            (
                notebook_id.map(str::to_string).unwrap_or_else(|| doc.id.clone()),
                session_id
                    .map(str::to_string)
                    .or_else(|| doc.active_session_id.clone()),
            )
        };
        let turn_key = session_turn_key(&nb_id, sid.as_deref());
        let mut hist = {
            let states = self.session_states.read().await;
            states
                .get(&turn_key)
                .map(|s| s.history.clone())
                .unwrap_or_default()
        };

        // Pass 1: Model-free tool-result pruning (> 4000 chars -> head + tail)
        for msg in hist.iter_mut() {
            if msg.role == MessageRole::Tool {
                for blk in &mut msg.content {
                    if let ContentBlock::Text { text } = blk {
                        if text.chars().count() > 4000 {
                            let head: String = text.chars().take(2000).collect();
                            let tail: String = text
                                .chars()
                                .rev()
                                .take(800)
                                .collect::<String>()
                                .chars()
                                .rev()
                                .collect();
                            *text = format!("{head}\n[... compact 已裁剪过长工具输出 ...]\n{tail}");
                        }
                    }
                }
            }
        }

        if hist.len() <= 6 {
            let mut states = self.session_states.write().await;
            if let Some(st) = states.get_mut(&turn_key) {
                st.history = hist.clone();
            }
            return Ok(CompactionReport {
                shadowed_messages: 0,
                remaining_messages: hist.len(),
                summary_preview: "历史较短，仅完成工具输出裁剪，无需摘要压缩。".into(),
            });
        }

        let has_sys_head = hist
            .first()
            .map(|m| m.role == MessageRole::System)
            .unwrap_or(false);
        let start_idx = if has_sys_head { 1 } else { 0 };
        let keep_tail = 4usize.min(hist.len().saturating_sub(start_idx));
        let mut end_idx = hist.len().saturating_sub(keep_tail);
        // Never start the kept tail at a tool_result: an orphaned tool result without
        // its preceding assistant tool_use gets rejected by Anthropic/OpenAI. Walk the
        // boundary back to the assistant message that issued those tool calls.
        while end_idx > start_idx && hist[end_idx].role == MessageRole::Tool {
            end_idx -= 1;
        }
        if end_idx <= start_idx {
            return Ok(CompactionReport {
                shadowed_messages: 0,
                remaining_messages: hist.len(),
                summary_preview: "当前无更多可压缩历史区间。".into(),
            });
        }

        let to_summarize = hist[start_idx..end_idx].to_vec();
        let shadowed_count = to_summarize.len();
        let cfg = self.config.read().await.clone();

        // Build summarization transcript preserving prefix where possible
        let transcript: String = to_summarize
            .iter()
            .map(|m| {
                let role = format!("{:?}", m.role);
                let txt: String = m.plain_text().chars().take(1200).collect();
                format!("[{role}]: {txt}")
            })
            .collect::<Vec<_>>()
            .join("\n");

        let sum_req = GenerateRequest {
            provider: cfg.provider.clone(),
            model: cfg.model.clone(),
            messages: vec![
                Message::system("你是上下文压缩器。请将以下学习对话与推演历史浓缩为结构化中文摘要（保留核心公式、已推演步骤、用户薄弱点与待继续问题，300字以内）。"),
                Message::user(transcript),
            ],
            tools: vec![],
            max_tokens: 1024,
            reasoning_effort: ReasoningEffort::Off,
            session_id: Some(turn_key.clone()),
        };

        // Summarize via LLM. Failure (request error, mid-stream error, abnormal finish,
        // empty summary) is fail-closed: return without touching the session state.
        let mut stream = self
            .llm
            .stream(sum_req, CancellationToken::new())
            .await
            .map_err(|e| format!("压缩摘要请求失败，已保留原会话历史：{e}"))?;
        let summary_text = collect_compaction_summary(&mut stream).await?;

        // Validate and build next_hist first; commit to the session only after that succeeds.
        let remaining = {
            let mut states = self.session_states.write().await;
            let st = states
                .get_mut(&turn_key)
                .ok_or_else(|| "会话状态已不存在，已放弃写回压缩结果。".to_string())?;
            commit_compaction(st, &hist, end_idx, &summary_text)?.len()
        };

        self.append_session_jsonl(
            "compaction/summary",
            &serde_json::json!({
                "turnKey": turn_key,
                "shadowed": shadowed_count,
                "remaining": remaining,
                "summary": summary_text
            }),
        );

        Ok(CompactionReport {
            shadowed_messages: shadowed_count,
            remaining_messages: remaining,
            summary_preview: summary_text,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use futures_util::stream;
    use kernel_auth::CredentialManager;
    use kernel_llm::LlmRegistry;
    use kernel_llm::types::{
        FinishReason, LlmError, LlmFailureCode, MessageRole, StreamChunk,
    };
    use kernel_prompt::PromptAssembler;
    use kernel_skills::SkillRegistry;
    use kernel_vault::VaultStore;
    use std::sync::Arc;
    use tokio::sync::RwLock;

    fn snapshot(history: &[Message]) -> Vec<(MessageRole, String)> {
        history
            .iter()
            .map(|m| (m.role, m.plain_text()))
            .collect()
    }

    fn state_with_cached_prompt() -> SessionConversationState {
        let mut st = SessionConversationState::default();
        st.history = vec![
            Message::system("旧系统头"),
            Message::user("被摘要的旧消息1"),
            Message::user("被摘要的旧消息2"),
            Message::user("保留的近期消息1"),
            Message::user("保留的近期消息2"),
        ];
        st.committed_prompt.sections.insert(
            "academy:identity".into(),
            (-1000, "旧身份".into()),
        );
        st.last_runtime_ctx = Some("旧运行时上下文".into());
        st.last_skill_hash = Some("旧技能目录哈希".into());
        st.last_injected_mode_skill = Some("general".into());
        st
    }

    async fn runtime_with_history(
        history: Vec<Message>,
    ) -> (Arc<AcademyRuntime>, String, String, std::path::PathBuf) {
        let tmp = std::env::temp_dir().join(format!(
            "jj_rt_compaction_{}",
            uuid::Uuid::new_v4()
        ));
        let vault = Arc::new(VaultStore::new(tmp.join("vault")).unwrap());
        let doc = vault.create_notebook("压缩测试").unwrap();
        let auth = Arc::new(CredentialManager::new(tmp.clone()));
        let llm = Arc::new(LlmRegistry::new(Arc::clone(&auth)));
        let skills = Arc::new(RwLock::new(SkillRegistry::new(None, vec![], None)));
        let rt = Arc::new(AcademyRuntime::new(
            tmp.clone(),
            auth,
            llm,
            vault,
            skills,
            doc.clone(),
        ));
        // An unknown provider makes the summary request fail before any network I/O.
        rt.config.write().await.provider = "missing-provider-for-compaction-test".into();
        let key = session_turn_key(&doc.id, Some("sess-1"));
        let mut st = SessionConversationState::default();
        st.history = history;
        st.committed_prompt
            .sections
            .insert("academy:identity".into(), (-1000, "旧身份".into()));
        st.last_runtime_ctx = Some("旧 ctx".into());
        st.last_skill_hash = Some("旧哈希".into());
        st.last_injected_mode_skill = Some("general".into());
        rt.session_states.write().await.insert(key.clone(), st);
        (rt, doc.id, key, tmp)
    }

    #[tokio::test]
    async fn summary_stream_must_finish_normally_and_be_non_empty() {
        let delta = |text: &str| {
            Ok::<_, LlmError>(StreamChunk::TextDelta {
                index: 0,
                delta: text.into(),
            })
        };
        let stop = || {
            Ok::<_, LlmError>(StreamChunk::Finish {
                reason: FinishReason::Stop,
            })
        };

        let ok = stream::iter(vec![
            Ok(StreamChunk::ReasoningDelta {
                index: 0,
                delta: "ignored".into(),
            }),
            delta("有效摘要"),
            stop(),
        ]);
        assert_eq!(
            collect_compaction_summary(ok).await.unwrap(),
            "有效摘要"
        );

        let partial_then_error = stream::iter(vec![
            delta("半截摘要"),
            Err(LlmError::new(LlmFailureCode::Transport, "connection reset")),
        ]);
        let err = collect_compaction_summary(partial_then_error)
            .await
            .unwrap_err();
        assert!(err.contains("流中断"));

        let empty = stream::iter(vec![delta(" \n\t "), stop()]);
        let err = collect_compaction_summary(empty).await.unwrap_err();
        assert!(err.contains("为空"));

        let truncated = stream::iter(vec![
            delta("半截摘要"),
            Ok(StreamChunk::Finish {
                reason: FinishReason::MaxTokens,
            }),
        ]);
        let err = collect_compaction_summary(truncated).await.unwrap_err();
        assert!(err.contains("未正常结束"));

        let missing_finish = stream::iter(vec![delta("半截摘要")]);
        let err = collect_compaction_summary(missing_finish)
            .await
            .unwrap_err();
        assert!(err.contains("缺少结束标记"));
    }

    #[test]
    fn empty_summary_does_not_touch_history_or_prompt_state() {
        let mut st = state_with_cached_prompt();
        let hist = st.history.clone();
        let before = snapshot(&st.history);
        let sections_before = st.committed_prompt.sections.clone();

        for summary in ["", "   \n\t "] {
            let err = commit_compaction(&mut st, &hist, 3, summary).unwrap_err();
            assert!(err.contains("摘要为空"));
            assert_eq!(snapshot(&st.history), before);
            assert!(!st.committed_prompt.needs_rebuild);
            assert_eq!(st.committed_prompt.sections, sections_before);
            assert_eq!(st.last_runtime_ctx.as_deref(), Some("旧运行时上下文"));
            assert_eq!(st.last_skill_hash.as_deref(), Some("旧技能目录哈希"));
            assert_eq!(st.last_injected_mode_skill.as_deref(), Some("general"));
        }
    }

    #[test]
    fn tool_result_tail_and_bad_boundary_do_not_touch_state() {
        let mut st = SessionConversationState::default();
        st.history = vec![
            Message::system("旧系统头"),
            Message::user("旧消息"),
            Message::tool_result("tc-1", "工具结果", false),
        ];
        st.last_skill_hash = Some("目录哈希".into());
        st.last_injected_mode_skill = Some("general".into());
        let hist = st.history.clone();
        let before = snapshot(&st.history);

        let err = commit_compaction(&mut st, &hist, 2, "非空摘要").unwrap_err();
        assert!(err.contains("工具结果"));
        assert_eq!(snapshot(&st.history), before);
        assert!(!st.committed_prompt.needs_rebuild);
        assert_eq!(st.last_skill_hash.as_deref(), Some("目录哈希"));
        assert_eq!(st.last_injected_mode_skill.as_deref(), Some("general"));

        let err = commit_compaction(&mut st, &hist, 99, "非空摘要").unwrap_err();
        assert!(err.contains("边界"));
        assert_eq!(snapshot(&st.history), before);
    }

    #[test]
    fn successful_compaction_resets_skill_caches_and_allows_single_head_rebuild() {
        let mut st = state_with_cached_prompt();
        let hist = st.history.clone();
        let old_sections = st.committed_prompt.sections.clone();

        let next = commit_compaction(&mut st, &hist, 3, "新的结构化摘要").unwrap();
        assert_eq!(next.len(), 4);
        assert_eq!(next[0].role, MessageRole::System);
        assert_eq!(next[0].plain_text(), "旧系统头");
        assert_eq!(next[1].source_kind.as_deref(), Some("compaction-summary"));
        assert!(next[1].plain_text().contains("新的结构化摘要"));
        assert_eq!(next[2].plain_text(), "保留的近期消息1");
        assert_eq!(next[3].plain_text(), "保留的近期消息2");
        assert!(st.committed_prompt.needs_rebuild);
        assert_eq!(st.committed_prompt.sections, old_sections);
        assert!(st.last_runtime_ctx.is_none());
        assert!(st.last_skill_hash.is_none());
        assert!(st.last_injected_mode_skill.is_none());

        // Next turn: compute_system_update still has its section snapshot, returns a full
        // head, and the rebuilt head replaces (not duplicates) the retained old head.
        let mut assembler = PromptAssembler::new();
        assembler.set_variable("model", "test-model");
        let (is_head, sys_msg) = assembler
            .compute_system_update(&mut st.committed_prompt)
            .unwrap();
        assert!(is_head);
        let sys_msg = sys_msg.unwrap();
        crate::sessions::install_system_head(&mut st.history, sys_msg);
        assert_eq!(
            st.history
                .iter()
                .filter(|m| m.role == MessageRole::System)
                .count(),
            1
        );
        assert_eq!(st.history[0].role, MessageRole::System);
        assert!(st.history[0].plain_text().contains("test-model"));
        assert_eq!(
            st.history[1].source_kind.as_deref(),
            Some("compaction-summary")
        );
        assert!(!st.committed_prompt.needs_rebuild);
        assert!(!st.committed_prompt.sections.is_empty());

        // No further full head while the prompt is unchanged.
        let (is_head, sys_msg) = assembler
            .compute_system_update(&mut st.committed_prompt)
            .unwrap();
        assert!(!is_head);
        assert!(sys_msg.is_none());
    }

    #[tokio::test]
    async fn failed_summary_request_leaves_live_session_state_and_log_untouched() {
        let mut history = vec![Message::system("旧系统头")];
        for i in 0..8 {
            history.push(Message::user(format!("旧消息{i}")));
        }
        let before = snapshot(&history);
        let (rt, nb_id, key, tmp) = runtime_with_history(history).await;

        let err = rt
            .compact_session(Some(&nb_id), Some("sess-1"))
            .await
            .unwrap_err();
        assert!(err.contains("压缩摘要请求失败"));

        let states = rt.session_states.read().await;
        let st = states.get(&key).unwrap();
        assert_eq!(snapshot(&st.history), before);
        assert!(!st.committed_prompt.needs_rebuild);
        assert_eq!(st.committed_prompt.sections.len(), 1);
        assert_eq!(st.last_runtime_ctx.as_deref(), Some("旧 ctx"));
        assert_eq!(st.last_skill_hash.as_deref(), Some("旧哈希"));
        assert_eq!(st.last_injected_mode_skill.as_deref(), Some("general"));
        drop(states);

        let log = std::fs::read_to_string(&rt.session_log_path).unwrap_or_default();
        assert!(!log.contains("compaction/summary"));
        let _ = std::fs::remove_dir_all(tmp);
    }
}
