//! Ephemeral, one-shot conversion of displayed narration into a TTS-friendly read script.
//!
//! This is deliberately NOT part of the teaching conversation. Each call carries only
//! the converter instruction and the current script; it never reads or writes
//! `history`, `session_states`, prompt caches, compaction state, or a persistent chat.
//! Callers synthesize the returned text immediately and may keep only a small bounded
//! in-memory cache of derived read scripts for repeated playback.

use super::*;
use futures_util::StreamExt;
use kernel_llm::types::{FinishReason, GenerateRequest, LlmError, StreamChunk};

/// Longest narration accepted for conversion. TTS is paginated at ~96 chars by the
/// frontend, while a long displayed message can still be read as a whole.
pub(crate) const MAX_TTS_SCRIPT_INPUT_CHARS: usize = 12_000;
const TTS_SCRIPT_MAX_TOKENS: u32 = 8192;

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsReadScript {
    pub spoken_text: String,
    pub provider: String,
    pub model: String,
}

/// Instruction for the isolated read-script converter. It intentionally contains
/// no app persona, tool definitions, teaching history, or learner data.
pub(crate) const TTS_SCRIPT_SYSTEM_PROMPT: &str = r#"你是中文 TTS 读稿改写器。把输入讲稿改写成自然、准确、可直接朗读的纯文本。始终用人类能听懂的口语转写讲解，减少符号堆砌：先说清符号代表什么、关系是什么，不把一连串公式或字母记号直接当讲稿；输入若符号密集，也必须转成连贯的中文口语，而不是机械罗列符号。
- 数学与符号改成中文口语：`2^3`→`2的3次方`，`x^2`→`x的平方`，`sqrt(x)`→`根号x`，`a/b`→`b分之a`，`a_i`→`a下标i`；`≥ ≤ ≠ ≈ ± × ÷` 分别读作 `大于等于 小于等于 不等于 约等于 正负 乘 除以`。LaTeX、上下标、根号、分式、向量箭头、矩阵都要读出来，不能读成“公式”“表达式”或保留 `$ ^ _ \ { }`。
- 保留原意、事实、逻辑连接、句子边界和讲解顺序，不扩写、不润色、不缩写、不总结、不回答、不添加开场白或结束语。
- **短句必须短读**：原文只有一两个词、一个公式或很短的一句话时，只把其中的公式读出来，保持同样简短；禁止补主语、补背景、补解释、举例、接话、重复或改写成完整长句。不得输出原文没有的说明或评价。
- 代码标识符、英文缩写和专有名词若需要朗读，按其通常读法写；普通标点用逗号、句号、问号，删掉 Markdown、HTML、LaTeX 定界符与表情标签。
- 只输出读稿正文，不输出标题、列表编号、角色名、解释、引号或代码围栏。"#;

/// Strip wrappers a converter may add despite the instruction, while preserving
/// legitimate poetic quotation marks inside the narration as much as possible.
pub(crate) fn sanitize_tts_script_output(raw: &str) -> String {
    let mut text = raw.trim().replace("\r\n", "\n").replace('\r', "\n");
    if let Some(inner) = text.strip_prefix("```") {
        // A model sometimes wraps the answer in an unlabeled or `text` code fence.
        if let Some(nl) = inner.find('\n') {
            let first = &inner[..nl];
            if first.trim().chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | ' ')) {
                text = inner[nl + 1..].to_string();
                if let Some(body) = text.trim_end().strip_suffix("```") {
                    text = body.trim_end().to_string();
                }
            }
        }
    }
    for prefix in ["朗读稿：", "朗读稿:", "读稿：", "读稿:", "改写结果：", "改写结果:"] {
        if let Some(rest) = text.strip_prefix(prefix) {
            text = rest.trim_start().to_string();
            break;
        }
    }
    for quote in ['"', '“'] {
        let close = if quote == '“' { '”' } else { '"' };
        if text.starts_with(quote) && text.ends_with(close) && text.matches(quote).count() == 1 && text.matches(close).count() == 1 {
            text = text[quote.len_utf8()..text.len() - close.len_utf8()].trim().to_string();
            break;
        }
    }
    text.lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_string()
}

/// Frontend only invokes the model for formula pages. Enforce the same rule at
/// the command boundary so a prose-only request can never pay for a rewrite.
pub(crate) fn contains_math_formula(text: &str) -> bool {
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '\\' {
            if let Some(open @ ('(' | '[')) = chars.get(i + 1).copied() {
                let close = if open == '(' { ')' } else { ']' };
                let mut j = i + 3;
                let start = i + 2;
                while j < chars.len() {
                    if chars[j] == close && chars[j - 1] == '\\' {
                        if chars[start..j - 1].iter().any(|c| !c.is_whitespace()) {
                            return true;
                        }
                        break;
                    }
                    j += 1;
                }
            }
            i += 2;
            continue;
        }
        if chars[i] != '$' {
            i += 1;
            continue;
        }
        if chars.get(i + 1) == Some(&'$') {
            let mut j = i + 2;
            let mut closed = false;
            while j + 1 < chars.len() {
                if chars[j] == '$' && chars[j + 1] == '$' {
                    if chars[i + 2..j].iter().any(|c| !c.is_whitespace()) {
                        return true;
                    }
                    closed = true;
                    break;
                }
                j += 1;
            }
            i = if closed { j + 2 } else { i + 2 };
            continue;
        }
        let mut j = i + 1;
        let mut content = String::new();
        while j < chars.len() && !matches!(chars[j], '\n' | '\r') {
            if chars[j] == '$' {
                if !content.trim().is_empty() {
                    return true;
                }
                break;
            }
            content.push(chars[j]);
            j += 1;
        }
        i += 1;
    }
    false
}

/// Pure request builder: exactly two messages, no tools and no prior turns.
pub(crate) fn build_tts_script_request(
    source: &str,
    provider: &str,
    model: &str,
    effort: ReasoningEffort,
    ephemeral_session: &str,
) -> GenerateRequest {
    GenerateRequest {
        provider: provider.to_string(),
        model: model.to_string(),
        messages: vec![
            Message::system(TTS_SCRIPT_SYSTEM_PROMPT),
            Message::user(source.to_string()),
        ],
        tools: vec![],
        max_tokens: TTS_SCRIPT_MAX_TOKENS,
        reasoning_effort: effort,
        // Unique per invocation so providers requiring a routing header cannot
        // reuse a conversation. This id is never stored or sent to another call.
        session_id: Some(ephemeral_session.to_string()),
    }
}

async fn collect_read_script<S>(mut stream: S, source_chars: usize) -> Result<String, String>
where
    S: futures_util::Stream<Item = Result<StreamChunk, LlmError>> + Unpin,
{
    let mut acc = String::new();
    let mut finish: Option<FinishReason> = None;
    while let Some(item) = stream.next().await {
        match item {
            Ok(StreamChunk::TextDelta { delta, .. }) => acc.push_str(&delta),
            Ok(StreamChunk::Finish { reason }) => finish = Some(reason),
            Ok(_) => {} // reasoning/signature and tool deltas are not read aloud
            Err(e) => return Err(format!("读稿转换流中断：{e}")),
        }
    }
    if !matches!(finish, Some(FinishReason::Stop)) {
        return Err("读稿转换未正常结束".into());
    }
    let clean = sanitize_tts_script_output(&acc);
    if clean.is_empty() {
        return Err("读稿转换返回空文本".into());
    }
    // Spoken expansions like "x的平方" add a few characters, never a new clause.
    // Tight guard rejects essays/elaborate short sentences and falls back locally.
    let max_chars = source_chars.saturating_mul(2).saturating_add(12).min(24_000);
    if clean.chars().count() > max_chars {
        return Err("读稿转换结果异常过长".into());
    }
    Ok(clean)
}

impl AcademyRuntime {
    /// Convert one displayed script using a stateless background model call.
    ///
    /// Nothing from the teaching session is attached, and no output or model state
    /// is stored by the runtime. On any error the frontend falls back to reading
    /// the original text with its existing deterministic cleanup.
    pub async fn convert_narration_for_tts(&self, text: &str) -> Result<TtsReadScript, String> {
        let source = text.trim();
        let source_chars = source.chars().count();
        if source.is_empty() {
            return Err("朗读原文为空".into());
        }
        if source_chars > MAX_TTS_SCRIPT_INPUT_CHARS {
            return Err(format!("朗读原文过长（最多 {MAX_TTS_SCRIPT_INPUT_CHARS} 字符）"));
        }
        if !contains_math_formula(source) {
            return Err("无公式讲稿直接朗读原文，无需 AI 转写".into());
        }
        let cfg = self.config.read().await.clone();
        if cfg.tts_script_provider.trim().is_empty() || cfg.tts_script_model.trim().is_empty() {
            return Err("未配置读稿转换模型".into());
        }
        let ephemeral = format!("tts-read-script-{}", Uuid::new_v4());
        let req = build_tts_script_request(
            source,
            cfg.tts_script_provider.trim(),
            cfg.tts_script_model.trim(),
            cfg.tts_script_reasoning_effort,
            &ephemeral,
        );
        let stream = self
            .llm
            .stream(req, CancellationToken::new())
            .await
            .map_err(|e| format!("读稿转换请求失败：{e}"))?;
        let spoken_text = collect_read_script(stream, source_chars).await?;
        Ok(TtsReadScript {
            spoken_text,
            provider: cfg.tts_script_provider,
            model: cfg.tts_script_model,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use futures_util::stream;

    #[test]
    fn request_is_stateless_single_turn_with_only_converter_instruction() {
        let req = build_tts_script_request(
            "因为 $2^3 = 8$，且 $x^2 + y^2 = r^2$。",
            "deepseek-official",
            "deepseek-flash",
            ReasoningEffort::Low,
            "tts-read-script-one",
        );
        assert_eq!(req.messages.len(), 2);
        assert_eq!(req.messages[0].role, kernel_llm::types::MessageRole::System);
        assert_eq!(req.messages[0].plain_text(), TTS_SCRIPT_SYSTEM_PROMPT);
        assert_eq!(req.messages[1].role, kernel_llm::types::MessageRole::User);
        assert_eq!(req.messages[1].plain_text(), "因为 $2^3 = 8$，且 $x^2 + y^2 = r^2$。");
        assert!(req.tools.is_empty());
        assert_eq!(req.provider, "deepseek-official");
        assert_eq!(req.model, "deepseek-flash");
        assert_eq!(req.reasoning_effort, ReasoningEffort::Low);
        assert_eq!(req.session_id.as_deref(), Some("tts-read-script-one"));
        let combined = req.messages.iter().map(Message::plain_text).collect::<Vec<_>>().join("\n");
        for leaked in ["鲸鲸大学堂", "StepSnapshot", "image_url", "tool_use", "上次讲了"] {
            assert!(!combined.contains(leaked), "converter prompt leaked session context: {leaked}");
        }
        for rule in ["2^3", "2的3次方", "x^2", "x的平方", "不输出标题"] {
            assert!(TTS_SCRIPT_SYSTEM_PROMPT.contains(rule), "converter missing rule: {rule}");
        }
        assert!(TTS_SCRIPT_SYSTEM_PROMPT.contains("短句必须短读"));
        assert!(TTS_SCRIPT_SYSTEM_PROMPT.contains("禁止补主语"));
        assert!(TTS_SCRIPT_SYSTEM_PROMPT.contains("不扩写"));
    }

    #[test]
    fn formula_gate_accepts_latex_and_rejects_prose_or_escaped_currency() {
        assert!(contains_math_formula("当 $x^2>0$ 时成立"));
        assert!(contains_math_formula("结论：$$\\frac{a}{b}$$。"));
        assert!(contains_math_formula("行内 \\(a+b\\) 与 \\[c=d\\]"));
        assert!(!contains_math_formula("今天读线性代数第三章，注意句子节奏。"));
        assert!(!contains_math_formula("价格是 \\$5，不是数学公式。"));
        assert!(!contains_math_formula("空的 $$ 不是公式"));
    }

    #[test]
    fn output_sanitizer_unwraps_only_outer_wrappers_and_preserves_math_speech() {
        assert_eq!(
            sanitize_tts_script_output("```text\n因为2的3次方等于8，所以x的平方是正数。\n```"),
            "因为2的3次方等于8，所以x的平方是正数。"
        );
        assert_eq!(
            sanitize_tts_script_output("读稿：\n\n“根号a分之b大于等于0。”\n"),
            "根号a分之b大于等于0。"
        );
        assert_eq!(sanitize_tts_script_output("他说：“上课了。”"), "他说：“上课了。”");
        assert_eq!(sanitize_tts_script_output(" \n\t"), "");
    }

    #[tokio::test]
    async fn conversion_requires_normal_finish_and_rejects_empty_or_unbounded_output() {
        let stop = || Ok::<_, LlmError>(StreamChunk::Finish { reason: FinishReason::Stop });
        let delta = |s: &str| Ok::<_, LlmError>(StreamChunk::TextDelta { index: 0, delta: s.into() });
        let good = stream::iter(vec![delta("2的3次方等于8。"), stop()]);
        assert_eq!(collect_read_script(good, 10).await.unwrap(), "2的3次方等于8。");

        let partial_error = stream::iter(vec![
            delta("半句"),
            Err(LlmError::new(kernel_llm::types::LlmFailureCode::Transport, "reset")),
        ]);
        assert!(collect_read_script(partial_error, 10).await.unwrap_err().contains("流中断"));

        let truncated = stream::iter(vec![
            delta("2的3次方。"),
            Ok(StreamChunk::Finish { reason: FinishReason::MaxTokens }),
        ]);
        assert!(collect_read_script(truncated, 10).await.unwrap_err().contains("未正常结束"));

        let empty = stream::iter(vec![delta("  \n "), stop()]);
        assert!(collect_read_script(empty, 10).await.unwrap_err().contains("空文本"));

        let essay = "很长的扩写".repeat(500);
        let too_long = stream::iter(vec![delta(&essay), stop()]);
        assert!(collect_read_script(too_long, 10).await.unwrap_err().contains("异常过长"));

        let expanded = stream::iter(vec![
            delta("这里是在给原本很短的句子擅自补充背景、举例和完整解释。"),
            stop(),
        ]);
        assert!(collect_read_script(expanded, 4).await.unwrap_err().contains("异常过长"));
    }

    #[tokio::test]
    async fn unconfigured_or_unknown_provider_fails_closed_without_touching_session_state() {
        let tmp = std::env::temp_dir().join(format!("jj_tts_script_{}", Uuid::new_v4()));
        let auth = Arc::new(CredentialManager::new(tmp.clone()));
        let llm = Arc::new(LlmRegistry::new(Arc::clone(&auth)));
        let vault = Arc::new(VaultStore::new(tmp.join("vault")).unwrap());
        let doc = vault.create_notebook("读稿测试").unwrap();
        let skills = Arc::new(RwLock::new(SkillRegistry::new(None, vec![], None)));
        let rt = AcademyRuntime::new(tmp.clone(), auth, llm, vault, skills, doc);
        rt.config.write().await.tts_script_provider = "missing-tts-script-provider".into();
        let prose = rt.convert_narration_for_tts("这是一句没有公式的短句。").await.unwrap_err();
        assert!(prose.contains("无需 AI 转写"), "unexpected error: {prose}");
        let err = rt.convert_narration_for_tts("$2^3$ 等于 8").await.unwrap_err();
        assert!(err.contains("读稿转换请求失败"), "unexpected error: {err}");
        assert!(rt.history.read().await.is_empty());
        assert!(rt.session_states.read().await.is_empty());
        assert!(rt.committed_prompt.read().await.sections.is_empty());
        assert!(rt.last_runtime_ctx.read().await.is_none());
        let _ = std::fs::remove_dir_all(tmp);
    }
}
