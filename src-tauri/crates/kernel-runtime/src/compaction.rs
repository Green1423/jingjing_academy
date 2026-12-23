//! Session-scoped history compaction (`compact_session`).

use super::*;
use crate::context_budget::{
    compaction_tail_budget_tokens, estimate_message_tokens, estimate_text_tokens,
    usable_prompt_tokens,
};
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
    if tail.first().is_some_and(|m| m.role == MessageRole::User) {
        // Keep strict user/assistant alternation for OpenAI-compatible chat templates.
        next_hist.push(Message {
            role: MessageRole::Assistant,
            content: vec![ContentBlock::Text {
                text: "已记录以上历史学习摘要，继续当前对话。".into(),
            }],
            tool_call_id: None,
            is_error: Some(false),
            source_kind: None,
        });
    }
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

/// Compare-before-commit guard for compaction. Pruning and the summary request
/// operate on a local snapshot while other turn work may update live history.
fn history_still_matches_baseline(
    state: &SessionConversationState,
    baseline_history: &[Message],
) -> Result<(), String> {
    if state.history != baseline_history {
        return Err("会话历史在压缩期间已更新，已放弃写回旧结果，请重试。".into());
    }
    Ok(())
}

/// Number of leading messages that form the protected system head.
fn system_head_len(history: &[Message]) -> usize {
    usize::from(
        history
            .first()
            .is_some_and(|m| m.role == MessageRole::System),
    )
}

/// Chooses the first index of the trailing messages kept verbatim by compaction.
///
/// The tail is bounded by `tail_budget_tokens` (the newest message is always kept,
/// even if it alone exceeds the budget), never includes the system head, never
/// starts with an orphaned `Tool` result, and always leaves at least one
/// non-system message on the summarized side so an explicit `compact_session`
/// on a short history still produces a summary instead of silently doing nothing.
/// `None` means there is no valid split to compact.
pub(crate) fn select_compaction_tail(
    history: &[Message],
    tail_budget_tokens: u64,
) -> Option<usize> {
    let head = system_head_len(history);
    if history.len() <= head + 1 {
        return None;
    }
    let mut start = history.len() - 1;
    let mut used = estimate_message_tokens(&history[start]);
    while start > head {
        let previous = estimate_message_tokens(&history[start - 1]);
        if used.saturating_add(previous) > tail_budget_tokens {
            break;
        }
        used = used.saturating_add(previous);
        start -= 1;
    }
    if start <= head {
        start = head + 1;
    }
    // Never start the kept tail at a tool_result: an orphaned tool result without
    // its preceding assistant tool_use gets rejected by Anthropic/OpenAI. Walk the
    // boundary back to the assistant message that issued those tool calls.
    while start > head && history[start].role == MessageRole::Tool {
        start -= 1;
    }
    if start <= head || start >= history.len() {
        return None;
    }
    Some(start)
}

/// Tokens reserved for the structured summary response.
fn summary_output_tokens(cfg: &RuntimeConfig) -> u32 {
    const SUMMARY_MAX_TOKENS: u64 = 1024;
    SUMMARY_MAX_TOKENS.min((usable_prompt_tokens(cfg) / 4).max(128)) as u32
}

fn render_transcript(messages: &[Message], per_message_chars: usize) -> String {
    messages
        .iter()
        .map(|m| {
            let role = format!("{:?}", m.role);
            let txt: String = m.plain_text().chars().take(per_message_chars).collect();
            format!("[{role}]: {txt}")
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// Renders the summarized slice into a transcript that fits the selected model's
/// usable prompt budget (leaving room for the system instruction and the summary
/// output). Long histories shrink their per-message excerpt cap; as a last resort
/// the transcript is cut to the remaining budget (at most one token per char).
fn build_compaction_transcript(to_summarize: &[Message], cfg: &RuntimeConfig) -> String {
    const SYSTEM_INSTRUCTION_TOKENS: u64 = 192;
    const MIN_EXCERPT_TOKENS: u64 = 24;
    const MAX_EXCERPT_TOKENS: u64 = 1200;
    let budget = usable_prompt_tokens(cfg)
        .saturating_sub(SYSTEM_INSTRUCTION_TOKENS + summary_output_tokens(cfg) as u64)
        .max(MIN_EXCERPT_TOKENS);
    let count = to_summarize.len().max(1) as u64;
    let mut per_message = (budget / count).clamp(MIN_EXCERPT_TOKENS, MAX_EXCERPT_TOKENS);
    loop {
        let transcript = render_transcript(to_summarize, per_message as usize);
        if estimate_text_tokens(&transcript) <= budget {
            return transcript;
        }
        if per_message <= MIN_EXCERPT_TOKENS {
            return transcript.chars().take(budget as usize).collect();
        }
        per_message = (per_message * 3 / 4).max(MIN_EXCERPT_TOKENS);
    }
}

/// Rendered visual-inspection images are ephemeral model input, not lesson
/// content. Keep the newest screenshot for the active self-correction loop but
/// replace every earlier one before compaction persists history, so repeated
/// tool rounds cannot accumulate base64 PNGs indefinitely in session state.
fn prune_older_visual_inspect_images(history: &mut [Message]) -> usize {
    let Some(newest) = history
        .iter()
        .rposition(|m| {
            m.source_kind.as_deref() == Some("visual-inspect")
                && m.content.iter().any(|b| matches!(b, ContentBlock::Image { .. }))
        })
    else {
        return 0;
    };
    let mut removed = 0usize;
    for msg in history[..newest].iter_mut() {
        if msg.source_kind.as_deref() != Some("visual-inspect") {
            continue;
        }
        for block in &mut msg.content {
            if matches!(block, ContentBlock::Image { .. }) {
                *block = ContentBlock::Text {
                    text: "[已压缩移除旧视觉自检渲染图；保留文字诊断供参考。]".into(),
                };
                removed += 1;
            }
        }
    }
    removed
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
        // Capture the exact pre-compaction history before any optimistic pruning.
        // Summarization awaits the provider, so another turn/compaction may append
        // or rewrite this session meanwhile. Publication below is compare-before-
        // commit: a stale local snapshot must never replace a newer live history.
        let baseline_history = hist.clone();

        // Pass 1: Model-free pruning. Old visual-inspect PNGs can be hundreds
        // of KiB each; retain only the most recent screenshot for the current
        // self-correction loop, and keep the textual diagnostics unchanged.
        prune_older_visual_inspect_images(&mut hist);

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

        let cfg = self.config.read().await.clone();
        // Tail selection is token-budget based (retain 16% of the real window),
        // not a fixed message count, and respects the system head / tool pairing.
        let Some(end_idx) = select_compaction_tail(&hist, compaction_tail_budget_tokens(&cfg))
        else {
            // Nothing to summarize (only system head + newest message, or an
            // unbreakable tool sequence): still commit the pruned tool outputs.
            {
                let _serial = self.save_gate.lock().await;
                let mut states = self.session_states.write().await;
                let st = states.get_mut(&turn_key)
                    .ok_or_else(|| "会话状态已不存在，已放弃写回压缩结果。".to_string())?;
                history_still_matches_baseline(st, &baseline_history)?;
                st.history = hist.clone();
                drop(states);
                if hist != baseline_history {
                    self.retire_session_prefetch(&turn_key, "history-changed").await;
                }
            }
            self.store_session_state(&turn_key).await;
            return Ok(CompactionReport {
                shadowed_messages: 0,
                remaining_messages: hist.len(),
                summary_preview: "当前无更多可压缩历史区间，仅完成工具输出裁剪。".into(),
            });
        };

        let start_idx = system_head_len(&hist);
        let to_summarize = hist[start_idx..end_idx].to_vec();
        let shadowed_count = to_summarize.len();
        let transcript = build_compaction_transcript(&to_summarize, &cfg);

        let sum_req = GenerateRequest {
            provider: cfg.provider.clone(),
            model: cfg.model.clone(),
            messages: vec![
                Message::system("你是上下文压缩器。请将以下学习对话与推演历史浓缩为结构化中文摘要（保留核心公式、已推演步骤、用户薄弱点与待继续问题，300字以内）。"),
                Message::user(transcript),
            ],
            tools: vec![],
            max_tokens: summary_output_tokens(&cfg),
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
            let _serial = self.save_gate.lock().await;
            let mut states = self.session_states.write().await;
            let st = states
                .get_mut(&turn_key)
                .ok_or_else(|| "会话状态已不存在，已放弃写回压缩结果。".to_string())?;
            history_still_matches_baseline(st, &baseline_history)?;
            let remaining = commit_compaction(st, &hist, end_idx, &summary_text)?.len();
            drop(states);
            self.retire_session_prefetch(&turn_key, "history-changed").await;
            remaining
        };
        self.store_session_state(&turn_key).await;

        self.append_session_jsonl(
            "compaction/summary",
            &serde_json::json!({
                "turnKey": turn_key,
                "shadowed": shadowed_count,
                "remaining": remaining,
                "summary": summary_text
            }),
        ).await;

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
        st.core_direction = Some("理解线性变换的几何意义".into());
        st.history[0] = Message::system(
            "旧系统头\n本会话核心方向（长期保持）：理解线性变换的几何意义",
        );
        let hist = st.history.clone();
        let old_sections = st.committed_prompt.sections.clone();

        let next = commit_compaction(&mut st, &hist, 3, "新的结构化摘要").unwrap();
        assert_eq!(next.len(), 5);
        assert_eq!(next[0].role, MessageRole::System);
        assert!(next[0].plain_text().contains("本会话核心方向（长期保持）：理解线性变换的几何意义"));
        assert_eq!(st.core_direction.as_deref(), Some("理解线性变换的几何意义"));
        assert_eq!(next[1].source_kind.as_deref(), Some("compaction-summary"));
        assert!(next[1].plain_text().contains("新的结构化摘要"));
        assert_eq!(next[2].role, MessageRole::Assistant);
        assert_eq!(next[3].plain_text(), "保留的近期消息1");
        assert_eq!(next[4].plain_text(), "保留的近期消息2");
        assert!(st.committed_prompt.needs_rebuild);
        assert_eq!(st.committed_prompt.sections, old_sections);
        assert!(st.last_runtime_ctx.is_none());
        assert!(st.last_skill_hash.is_none());
        assert!(st.last_injected_mode_skill.is_none());

        // Next turn: compute_system_update still has its section snapshot, returns a full
        // head, and the rebuilt head replaces (not duplicates) the retained old head.
        let mut assembler = PromptAssembler::new();
        assembler.set_variable("model", "test-model");
        assembler.register_section(kernel_prompt::PromptSection {
            name: "session:core-direction".into(),
            order: 100,
            text: "本会话核心方向（长期保持）：理解线性变换的几何意义".into(),
            interpolate: false,
            complete: false,
        });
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
        assert!(st.history[0].plain_text().contains("本会话核心方向（长期保持）：理解线性变换的几何意义"));
        assert!(!st.history[0].plain_text().contains("新的结构化摘要"));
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

    #[test]
    fn tail_is_selected_by_token_budget_not_fixed_message_count() {
        let mut cfg = RuntimeConfig::default();
        cfg.context_window = 100_000;
        // default reserve = 25_000, usable = 75_000, trigger = 60_000, tail budget = 16_000
        assert_eq!(compaction_tail_budget_tokens(&cfg), 16_000);
        assert_eq!(
            crate::context_budget::compaction_trigger_tokens(&cfg),
            60_000
        );

        let mut history = vec![Message::system("系统头")];
        for _ in 0..40 {
            // 1,996 CJK chars + 4 message-overhead tokens == 2,000 estimated tokens
            history.push(Message::user("知".repeat(1_996)));
        }
        let tokens = crate::context_budget::estimate_history_tokens(&history);
        assert!(tokens > crate::context_budget::compaction_trigger_tokens(&cfg));
        assert!(crate::context_budget::should_auto_compact(tokens, &cfg));

        let start =
            select_compaction_tail(&history, compaction_tail_budget_tokens(&cfg)).unwrap();
        // 16,000 / 2,000 == 8 retained messages, not the old fixed 4.
        assert_eq!(history.len() - start, 8);
        assert!(history[start..]
            .iter()
            .all(|m| m.role != MessageRole::System));

        // A larger real window keeps a larger tail from the same history.
        let mut big = cfg.clone();
        big.context_window = 200_000; // tail budget 32_000 -> 16 messages
        let big_start =
            select_compaction_tail(&history, compaction_tail_budget_tokens(&big)).unwrap();
        assert_eq!(history.len() - big_start, 16);
    }

    #[test]
    fn newest_message_is_always_kept_even_when_it_exceeds_tail_budget() {
        let mut history = vec![Message::system("sys"), Message::user("短")];
        history.push(Message::user("长".repeat(10_000)));
        let start = select_compaction_tail(&history, 16).unwrap();
        assert_eq!(start, history.len() - 1);
        assert_eq!(history[start].role, MessageRole::User);

        assert!(select_compaction_tail(&[], 16).is_none());
        assert!(select_compaction_tail(&history[..1], 16).is_none());
        assert!(select_compaction_tail(&history[..2], 16).is_none());
        assert!(select_compaction_tail(&[Message::user("a")], 16).is_none());
    }

    #[test]
    fn tail_never_starts_with_an_orphaned_tool_result() {
        let assistant = Message {
            role: MessageRole::Assistant,
            content: vec![
                ContentBlock::ToolCall {
                    id: "tc-1".into(),
                    name: "a".into(),
                    arguments: "{}".into(),
                },
                ContentBlock::ToolCall {
                    id: "tc-2".into(),
                    name: "b".into(),
                    arguments: "{}".into(),
                },
            ],
            tool_call_id: None,
            is_error: None,
            source_kind: Some("model".into()),
        };
        let history = vec![
            Message::system("sys"),
            Message::user("旧问题"),
            assistant,
            Message::tool_result("tc-1", "结果1", false),
            Message::tool_result("tc-2", "结果2", false),
        ];
        // Budget 1 makes the raw walk land on the last tool result; the boundary walk
        // must pull in the assistant that issued both tool calls.
        let start = select_compaction_tail(&history, 1).unwrap();
        assert_eq!(start, 2);
        assert_eq!(history[start].role, MessageRole::Assistant);

        // [system, assistant(tool_call), tool_result] cannot be split safely.
        let no_split = vec![history[0].clone(), history[2].clone(), history[3].clone()];
        assert!(select_compaction_tail(&no_split, 100_000).is_none());
        // [assistant(tool_call), tool_result] without a system head likewise.
        let no_head = vec![history[2].clone(), history[3].clone()];
        assert!(select_compaction_tail(&no_head, 100_000).is_none());
    }

    #[test]
    fn compaction_transcript_respects_small_window_budget() {
        let mut cfg = RuntimeConfig::default();
        cfg.context_window = 8_000;
        let messages: Vec<Message> = (0..60)
            .map(|i| Message::user(format!("第{i}条 {}", "长".repeat(500))))
            .collect();
        let transcript = build_compaction_transcript(&messages, &cfg);
        let budget = usable_prompt_tokens(&cfg)
            - 192
            - summary_output_tokens(&cfg) as u64;
        assert!(estimate_text_tokens(&transcript) <= budget);
        assert!(!transcript.is_empty());
    }

    #[tokio::test]
    async fn short_history_pruning_path_persists_state_file_too() {
        let history = vec![
            Message::system("旧系统头"),
            Message::tool_result("tc-1", "长".repeat(5_000), false),
        ];
        let before_len = history[1].plain_text().chars().count();
        let (rt, nb_id, key, tmp) = runtime_with_history(history).await;
        let report = rt
            .compact_session(Some(&nb_id), Some("sess-1"))
            .await
            .unwrap();
        assert_eq!(report.shadowed_messages, 0);
        assert_eq!(
            report.summary_preview,
            "当前无更多可压缩历史区间，仅完成工具输出裁剪。"
        );
        let live = rt.session_states.read().await.get(&key).unwrap().clone();
        let pruned = live.history[1].plain_text();
        assert!(pruned.chars().count() < before_len);
        assert!(pruned.contains("compact 已裁剪过长工具输出"));
        let loaded = crate::session_state_store::read_session_state(&rt.session_state_dir, &key)
            .expect("pruned state file must be persisted");
        assert_eq!(snapshot(&loaded.history), snapshot(&live.history));
        assert_eq!(loaded.last_skill_hash.as_deref(), Some("旧哈希"));
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[test]
    fn compaction_rejects_stale_snapshot_after_append_or_in_place_delta() {
        let state = state_with_cached_prompt();
        let baseline = state.history.clone();
        assert!(history_still_matches_baseline(&state, &baseline).is_ok());

        let mut appended = state.clone();
        appended.history.push(Message::user("并发到达的新消息"));
        let append_error = history_still_matches_baseline(&appended, &baseline).unwrap_err();
        assert!(append_error.contains("压缩期间已更新"));
        assert_eq!(appended.history.last().unwrap().plain_text(), "并发到达的新消息");

        let mut streamed = state.clone();
        if let ContentBlock::Text { text } = &mut streamed.history[1].content[0] {
            text.push_str("（流式续写）");
        } else {
            panic!("expected user text block");
        }
        assert_eq!(streamed.history.len(), baseline.len());
        assert!(history_still_matches_baseline(&streamed, &baseline).is_err());
    }

    #[test]
    fn compaction_keeps_only_newest_visual_diagnostic_image() {
        let mut old_a = Message::user_with_image(
            "幻灯片旧诊断：右侧文字溢出",
            "image/png",
            "b2xkLWE=",
        );
        old_a.source_kind = Some("visual-inspect".into());
        let mut old_b = Message::user_with_image(
            "画板旧诊断：标签重叠",
            "image/png",
            "b2xkLWI=",
        );
        old_b.source_kind = Some("visual-inspect".into());
        let mut newest = Message::user_with_image(
            "思维导图最新诊断：分支已对齐",
            "image/png",
            "bmV3ZXN0",
        );
        newest.source_kind = Some("visual-inspect".into());
        let user_upload = Message::user_with_image("用户上传", "image/png", "dXNlcg==");
        let mut history = vec![Message::system("sys"), old_a, old_b, user_upload, newest];
        let before_user_image = match &history[3].content[0] {
            ContentBlock::Image { base64_data, .. } => base64_data.clone(),
            _ => panic!("user image expected"),
        };

        assert_eq!(prune_older_visual_inspect_images(&mut history), 2);
        for index in [1usize, 2] {
            assert!(!history[index]
                .content
                .iter()
                .any(|b| matches!(b, ContentBlock::Image { .. })));
            assert!(history[index].plain_text().contains("旧诊断"));
            assert!(history[index].plain_text().contains("已压缩移除旧视觉自检渲染图"));
        }
        assert!(matches!(history[4].content[0], ContentBlock::Image { .. }));
        assert!(history[4].plain_text().contains("最新诊断"));
        assert!(matches!(&history[3].content[0], ContentBlock::Image { base64_data, .. } if base64_data == &before_user_image));
        // Idempotent once only the preserved newest diagnostic remains.
        assert_eq!(prune_older_visual_inspect_images(&mut history), 0);
    }
}
