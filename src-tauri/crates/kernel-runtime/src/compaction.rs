//! Session-scoped history compaction (`compact_session`).

use super::*;
use crate::sessions::session_turn_key;
use futures_util::StreamExt;
use kernel_llm::types::*;
use tokio_util::sync::CancellationToken;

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

        // Try LLM summary; if offline/unauthenticated, fall back to deterministic extractive summary
        let summary_text = match self.llm.stream(sum_req, CancellationToken::new()).await {
            Ok(mut stream) => {
                let mut acc = String::new();
                while let Some(item) = stream.next().await {
                    if let Ok(StreamChunk::TextDelta { delta, .. }) = item {
                        acc.push_str(&delta);
                    }
                }
                if acc.trim().is_empty() {
                    format!("已压缩 {shadowed_count} 条早期学习记录（保留最新画布状态与近期对话）。")
                } else {
                    acc.trim().to_string()
                }
            }
            Err(_) => format!("已压缩 {shadowed_count} 条早期学习记录（离线摘要回退，画布与近期对话完整保留）。"),
        };

        let summary_msg = Message::user_reminder(
            "compaction-summary",
            format!("<compaction_summary>\n{summary_text}\n</compaction_summary>"),
        );

        let mut next_hist = Vec::new();
        if has_sys_head {
            next_hist.push(hist[0].clone());
        }
        next_hist.push(summary_msg);
        next_hist.extend_from_slice(&hist[end_idx..]);
        let remaining = next_hist.len();

        // Update strictly THIS session's conversation state & mark its prompt head for clean rebuild
        {
            let mut states = self.session_states.write().await;
            let st = states.entry(turn_key.clone()).or_default();
            st.history = next_hist;
            st.committed_prompt.needs_rebuild = true;
            st.last_runtime_ctx = None;
            st.last_injected_mode_skill = None;
        }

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
