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
/// The frontend gives a preparation a 60 second budget. Enforce the same bound
/// in Rust so dropping the invoke/Promise cannot leave the provider stream and
/// its HTTP task alive indefinitely.
const TTS_SCRIPT_CONVERSION_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(60);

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
- 尽量避免生硬地逐字念出“左括号”“右括号”“左方括号”“右方括号”“左花括号”“右花括号”等符号名，优先用自然语序和停顿表达结构；仅在嵌套较深、去掉分组会产生明显歧义时，才用简短的分组提示区分范围：
  - 函数与算子：`f(x)`→`f x`，`sin(x)`→`正弦x`，`sgn(p)`→`符号函数p`；
  - 坐标：`A(0,0)`→`点A，坐标0，0`；
  - 区间：`[0,2]`→`从0到2的闭区间`，`(0,1)`→`从0到1的开区间`，`[0,1)`→`0闭1开的区间`；
  - 运算分组：`(a+b)^2`→`a加b整体的平方`，`(a+b)c`→`a加b的和乘c`，`c/(a+b)`→`a加b分之c`（用“整体、的和、的差”与短停顿区分运算顺序，确实容易歧义时仅用“整体的”说明范围）；
  - 集合与枚举：`{1,2}`→`集合1，2`；
  - 行内注释括号：`（即…）`→`，即…，`，用逗号停顿替代。
- 保留原意、事实、逻辑连接、句子边界和讲解顺序，不扩写、不润色、不缩写、不总结、不回答、不添加开场白或结束语。
- **短句必须短读**：原文只有一两个词、一个公式或很短的一句话时，只把其中的公式读出来，保持同样简短；禁止补主语、补背景、补解释、举例、接话、重复或改写成完整长句。不得输出原文没有的说明或评价。
- 代码标识符、英文缩写和专有名词若需要朗读，按其通常读法写；普通标点用逗号、句号、问号，删掉 Markdown、HTML、LaTeX 定界符与表情标签。
- 只输出读稿正文，不输出标题、列表编号、角色名、解释、引号或代码围栏。"#;

/// Strip wrappers a converter may add despite the instruction, while preserving
/// legitimate poetic quotation marks inside the narration as much as possible.
pub(crate) fn sanitize_tts_script_output(raw: &str) -> String {
    let mut text = raw.trim().replace("\r\n", "\n").replace('\r', "\n");
    // Models sometimes wrap the answer in a text fence. Support the whole
    // CommonMark delimiter family (3+ backticks or tildes), not only one triple.
    let outer = text.trim_start_matches([' ', '\t']);
    let marker = outer.chars().next().unwrap_or(' ');
    let marker_len = outer.chars().take_while(|c| *c == marker).count();
    if matches!(marker, '`' | '~') && marker_len >= 3 {
        if let Some(first_nl) = outer.find('\n') {
            let info = &outer[marker_len..first_nl];
            let conservative_info = info.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | ' ' | '\t'));
            if conservative_info && (marker == '~' || !info.contains('`')) {
                let body = outer[first_nl + 1..].trim_end();
                let last_line_start = body.rfind('\n').map(|index| index + 1).unwrap_or(0);
                let last_line = body[last_line_start..].trim();
                let closes = last_line.chars().count() >= marker_len
                    && last_line.chars().all(|c| c == marker)
                    && last_line_start > 0;
                // Preserve historical behavior: remove a recognized outer
                // opener even if the model forgot its closing line.
                text = (if closes { &body[..last_line_start] } else { body }).trim_end().to_string();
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
fn inline_dollar_content_is_math(content: &[char]) -> bool {
    let trimmed: String = content.iter().collect::<String>().trim().to_string();
    if trimmed.is_empty() {
        return false;
    }
    let is_operator = |c: char| matches!(c, '\\' | '^' | '_' | '=' | '+' | '*' | '<' | '>' | '|');
    let mut chars = trimmed.chars();
    if chars.next().is_some_and(|c| c.is_ascii_digit()) {
        // "$10 到 $20" / "$10 and $20" are prices, not inline math.
        let rest: String = chars
            .skip_while(|c| c.is_ascii_digit() || matches!(c, ',' | '.'))
            .collect();
        let rest = rest.trim();
        if rest.is_empty() { return true; }
        if rest.chars().any(is_operator) {
            return true;
        }
        let mut rest_chars = rest.chars();
        return rest_chars.next().is_some_and(|c| c.is_ascii_alphabetic())
            && rest_chars.all(|c| c.is_ascii_digit());
    }
    trimmed.chars().any(|c| c.is_ascii_alphabetic() || ('\u{0370}'..='\u{03ff}').contains(&c) || is_operator(c))
}

/// Blank CommonMark fenced blocks and inline code spans while retaining layout.
/// This is deliberately a small linear masking pass, not a Markdown renderer.
fn mask_markdown_code_for_math(text: &str) -> String {
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    let mut fence: Option<(char, usize, usize)> = None;
    let mut out: Vec<String> = Vec::new();
    for line in normalized.split('\n') {
        let mut unquoted_line = line;
        let mut quote_depth = 0usize;
        loop {
            let spaces = unquoted_line.bytes().take_while(|b| *b == b' ').count();
            if spaces > 3 { break; }
            let Some(after) = unquoted_line[spaces..].strip_prefix('>') else { break };
            unquoted_line = after.strip_prefix(' ').unwrap_or(after);
            quote_depth += 1;
        }
        if let Some((marker, length, fence_depth)) = fence {
            if quote_depth < fence_depth {
                // A blockquote container ending also ends a fence opened inside it.
                fence = None;
            } else {
                let leading = unquoted_line.bytes().take_while(|b| *b == b' ').count();
                let trimmed = unquoted_line[leading..].trim_end_matches([' ', '\t']);
                if quote_depth == fence_depth
                    && leading <= 3
                    && trimmed.len() >= length
                    && trimmed.chars().all(|c| c == marker)
                {
                    fence = None;
                }
                out.push(" ".repeat(line.chars().count()));
                continue;
            }
        }
        let candidate = unquoted_line.trim_start_matches(' ');
        let indent = unquoted_line.chars().take_while(|c| *c == ' ').count();
        let marker_char = candidate.chars().next();
        let run = candidate.chars().take_while(|c| Some(*c) == marker_char).count();
        if indent <= 3 && run >= 3 && matches!(marker_char, Some('`' | '~')) {
            let marker = marker_char.unwrap();
            let info = &candidate[run..];
            if marker == '~' || !info.contains('`') {
                fence = Some((marker, run, quote_depth));
                out.push(" ".repeat(line.chars().count()));
                continue;
            }
        }
        let bytes = line.as_bytes();
        let mut masked = String::with_capacity(line.len());
        let mut at = 0usize;
        while at < bytes.len() {
            if bytes[at] != b'`' {
                let start = at;
                while at < bytes.len() && bytes[at] != b'`' { at += 1; }
                masked.push_str(&line[start..at]);
                continue;
            }
            let run = bytes[at..].iter().take_while(|b| **b == b'`').count();
            let mut cursor = at + run;
            let mut end = None;
            while cursor < bytes.len() {
                if bytes[cursor] != b'`' { cursor += 1; continue; }
                let closing = bytes[cursor..].iter().take_while(|b| **b == b'`').count();
                if closing == run { end = Some(cursor + closing); break; }
                cursor += closing;
            }
            if let Some(end) = end {
                masked.push_str(&" ".repeat(end - at));
                at = end;
            } else {
                masked.push_str(&line[at..at + run]);
                at += run;
            }
        }
        out.push(masked);
    }
    out.join("\n")
}

const TEX_MATH_ENVIRONMENTS: [&str; 15] = [
    "equation", "equation*", "align", "align*", "alignat", "alignat*",
    "gather", "gather*", "multline", "multline*", "eqnarray", "eqnarray*",
    "math", "displaymath", "split",
];

fn contains_math_environment(masked: &str) -> bool {
    for environment in TEX_MATH_ENVIRONMENTS {
        let open = format!("\\begin{{{environment}}}");
        let close = format!("\\end{{{environment}}}");
        let mut cursor = 0usize;
        while let Some(relative_start) = masked[cursor..].find(&open) {
            let body_start = cursor + relative_start + open.len();
            let Some(relative_end) = masked[body_start..].find(&close) else { break; };
            let body_end = body_start + relative_end;
            if masked[body_start..body_end].chars().any(|c| !c.is_whitespace()) {
                return true;
            }
            cursor = body_end + close.len();
        }
    }
    false
}

pub(crate) fn contains_math_formula(text: &str) -> bool {
    // Frontend performs the cheap pre-gate; this command-boundary check applies
    // the same code-exclusion and currency rules so prose can never pay for AI.
    let masked = mask_markdown_code_for_math(text);
    if contains_math_environment(&masked) {
        return true;
    }
    let chars: Vec<char> = masked.chars().collect();
    let n = chars.len();
    let mut next_round = vec![usize::MAX; n + 1];
    let mut next_square = vec![usize::MAX; n + 1];
    let mut next_double_dollar = vec![usize::MAX; n + 1];
    for k in (0..n.saturating_sub(1)).rev() {
        next_round[k] = next_round[k + 1];
        next_square[k] = next_square[k + 1];
        next_double_dollar[k] = next_double_dollar[k + 1];
        if chars[k] == '\\' && chars[k + 1] == ')' { next_round[k] = k; }
        if chars[k] == '\\' && chars[k + 1] == ']' { next_square[k] = k; }
        if chars[k] == '$' && chars[k + 1] == '$' { next_double_dollar[k] = k; }
    }
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '\\' {
            let mut next = i + 2;
            if let Some(open @ ('(' | '[')) = chars.get(i + 1).copied() {
                let start = i + 2;
                let close_at = (if open == '(' { &next_round } else { &next_square })[start];
                if close_at != usize::MAX {
                    if chars[start..close_at].iter().any(|c| !c.is_whitespace()) {
                            return true;
                    }
                    next = close_at + 2;
                }
            }
            i = next;
            continue;
        }
        if chars[i] != '$' {
            i += 1;
            continue;
        }
        if chars.get(i + 1) == Some(&'$') {
            let close_at = next_double_dollar[i + 2];
            if close_at == usize::MAX {
                // Not a display pair: let the second dollar try ordinary $…$.
            } else {
                if chars[i + 2..close_at].iter().any(|c| !c.is_whitespace()) {
                    return true;
                }
                i = close_at + 2;
                continue;
            }
        }
        let mut j = i + 1;
        while j < chars.len() && !matches!(chars[j], '\n' | '\r') {
            if chars[j] == '\\' && j + 1 < chars.len() {
                j += 2;
                continue;
            }
            if chars[j] == '$' { break; }
            j += 1;
        }
        if j < chars.len() && chars[j] == '$' && inline_dollar_content_is_math(&chars[i + 1..j]) {
            return true;
        }
        // This is a while loop (no automatic increment): move onto the rejected
        // closer so it can open a real math span, and always make progress.
        i = if j > i { j } else { i + 1 };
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
        // Reasoning models (e.g. DeepSeek V4.1 Flash on both official and OpenCode Go)
        // spend completion tokens on thinking inside `max_tokens`. Reserve full budget
        // whenever reasoning is enabled so short formula pages never truncate into
        // FinishReason::MaxTokens; `collect_read_script` still enforces the char cap.
        max_tokens: if effort == ReasoningEffort::Off {
            TTS_SCRIPT_MAX_TOKENS.min(
                u32::try_from(source.chars().count().saturating_mul(4).saturating_add(256))
                    .unwrap_or(TTS_SCRIPT_MAX_TOKENS)
                    .max(512),
            )
        } else {
            TTS_SCRIPT_MAX_TOKENS
        },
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
    // Natural spoken expansions for symbol-dense formulas (intervals, coordinates,
    // grouping hints, powers/roots) routinely reach ~2.5-3x source length.
    let max_chars = source_chars.saturating_mul(3).saturating_add(12).min(24_000);
    // The final bound is checked on the sanitized text below. Bound the raw
    // accumulation on every delta too (leaving room for temporary whitespace
    // and an outer code fence), so an oversized stream is dropped promptly.
    let max_raw_bytes = max_chars.saturating_mul(8).saturating_add(1024);
    let mut acc = String::new();
    let mut finish: Option<FinishReason> = None;
    while let Some(item) = stream.next().await {
        match item {
            Ok(StreamChunk::TextDelta { delta, .. }) => {
                if acc.len().saturating_add(delta.len()) > max_raw_bytes {
                    return Err(format!("读稿转换结果异常过长（原始输出超过 {max_raw_bytes} 字节）"));
                }
                acc.push_str(&delta);
            }
            Ok(StreamChunk::Finish { reason }) => finish = Some(reason),
            Ok(_) => {} // reasoning/signature and tool deltas are not read aloud
            Err(e) => return Err(format!("读稿转换流中断：{e}")),
        }
    }
    match finish {
        Some(FinishReason::Stop) => {}
        Some(reason) => {
            return Err(format!("读稿转换未正常结束（原因：{reason:?}）"));
        }
        None => {
            return Err("读稿转换未正常结束（缺少结束标记）".into());
        }
    }
    let clean = sanitize_tts_script_output(&acc);
    if clean.is_empty() {
        return Err("读稿转换返回空文本".into());
    }
    // Spoken expansions like "x的平方" add characters while still rejecting essays
    // or elaborated short sentences.
    let clean_chars = clean.chars().count();
    if clean_chars > max_chars {
        return Err(format!("读稿转换结果异常过长（{clean_chars}/{max_chars} 字符）"));
    }
    Ok(clean)
}

impl AcademyRuntime {
    /// Convert one displayed script using a stateless background model call.
    ///
    /// Nothing from the teaching session is attached, and no output or model state
    /// is stored by the runtime. On any error the frontend falls back to reading
    /// the original text with its existing deterministic cleanup.
    pub async fn convert_narration_for_tts(
        &self,
        text: &str,
        request_id: &str,
    ) -> Result<TtsReadScript, String> {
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
        let cancel = CancellationToken::new();
        if !request_id.is_empty() {
            self.tts_script_cancels
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .insert(request_id.to_string(), cancel.clone());
        }
        let req = build_tts_script_request(
            source,
            cfg.tts_script_provider.trim(),
            cfg.tts_script_model.trim(),
            cfg.tts_script_reasoning_effort,
            &ephemeral,
        );
        let conversion = async {
            let stream = self
                .llm
                .stream(req, cancel.clone())
                .await
                .map_err(|e| {
                    format!(
                        "读稿转换请求失败（{}/{}）：{e}",
                        cfg.tts_script_provider, cfg.tts_script_model
                    )
                })?;
            let spoken_text = collect_read_script(stream, source_chars).await.map_err(|reason| {
                format!("{reason}（{}/{}）", cfg.tts_script_provider, cfg.tts_script_model)
            })?;
            Ok(TtsReadScript {
                spoken_text,
                provider: cfg.tts_script_provider,
                model: cfg.tts_script_model,
            })
        };
        let result = tokio::select! {
            biased;
            _ = cancel.cancelled() => Err("读稿转换已取消".into()),
            timed = tokio::time::timeout(TTS_SCRIPT_CONVERSION_TIMEOUT, conversion) => match timed {
                Ok(result) => result,
                Err(_) => {
                    cancel.cancel();
                    Err("读稿转换超时，请稍后重试或检查模型设置。".into())
                }
            },
        };
        if !request_id.is_empty() {
            self.tts_script_cancels
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .remove(request_id);
        }
        result
    }

    /// Cancel only the listed in-flight conversions. New requests use distinct
    /// ids and stay runnable even if this IPC is delivered after they start.
    pub fn cancel_tts_script_conversions(&self, request_ids: &[String]) {
        let mut pending = self
            .tts_script_cancels
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        for request_id in request_ids {
            if let Some(token) = pending.remove(request_id) {
                token.cancel();
            }
        }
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
        assert_eq!(req.max_tokens, TTS_SCRIPT_MAX_TOKENS);
        let req_off = build_tts_script_request(
            "因为 $2^3 = 8$",
            "deepseek-official",
            "deepseek-flash",
            ReasoningEffort::Off,
            "tts-read-script-off",
        );
        assert_eq!(req_off.max_tokens, 512);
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
        assert!(TTS_SCRIPT_SYSTEM_PROMPT.contains("尽量避免生硬地逐字念出"));
        assert!(!TTS_SCRIPT_SYSTEM_PROMPT.contains("严禁念出括号名称"));
        assert!(TTS_SCRIPT_SYSTEM_PROMPT.contains("从0到2的闭区间"));
        assert!(TTS_SCRIPT_SYSTEM_PROMPT.contains("a加b整体的平方"));
    }

    #[test]
    fn formula_gate_accepts_latex_and_rejects_prose_or_escaped_currency() {
        assert!(contains_math_formula("当 $x^2>0$ 时成立"));
        assert!(contains_math_formula("结论：$$\\frac{a}{b}$$。"));
        assert!(contains_math_formula("行内 \\(a+b\\) 与 \\[c=d\\]"));
        assert!(!contains_math_formula("今天读线性代数第三章，注意句子节奏。"));
        assert!(!contains_math_formula("价格是 \\$5，不是数学公式。"));
        assert!(!contains_math_formula("空的 $$ 不是公式"));
        assert!(!contains_math_formula("环境变量 `$PATH` 和模板 `${name}` 都只是代码示例。"));
        assert!(!contains_math_formula("价格是 $10 到 $20，应用内显示原价。"));
        assert!(!contains_math_formula("It costs $10 and $20 respectively."));
        assert!(!contains_math_formula("```bash\necho $HOME ${USER} $(id)\n```\n结束。"));
        assert!(!contains_math_formula("~~~js\nconst price = $10 + $20;\n~~~"));
        assert!(!contains_math_formula("> ````md\n> $x^2$ 仍在代码围栏内\n> ````"));
        assert!(contains_math_formula("代码 `$x$` 之后，正文有 $y=\\frac12$。"));
        assert!(!contains_math_formula("``含反引号 ` 的代码 $x^2$``，没有公式。"));
        assert!(contains_math_formula("由 $2x+1$ 与 $a_1>0$ 可得。"));
        assert!(contains_math_formula("$10$"));
        assert!(!contains_math_formula("$10/$20 与 $10-$20"));
        assert!(contains_math_formula("$5 and $x$"));
        assert!(contains_math_formula("$$x$"));
        assert!(!contains_math_formula("It costs $10 a month and $20 a year."));
        assert!(contains_math_formula("\\begin{equation}\nx^2+1=0\n\\end{equation}"));
        assert!(contains_math_formula("前文\\begin{align*}a&=b\\end{align*}后文"));
        assert!(!contains_math_formula("\\begin{equation}   \\end{equation}"));
        assert!(!contains_math_formula("`\\begin{equation}x=1\\end{equation}`"));
        assert!(contains_math_formula("> ````md\n> $x^2$ 仍在代码围栏内\n正文有 $y=1$"));
        assert!(contains_math_formula("> ```md\n> $x^2$ 仍在代码围栏内\n> ```\n$y=1$"));
        let hostile = "\\[".repeat(12_000) + &"$ ".repeat(12_000);
        assert!(!contains_math_formula(&hostile));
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
        assert_eq!(sanitize_tts_script_output("~~~text\n根号二大于一。\n~~~"), "根号二大于一。");
        assert_eq!(sanitize_tts_script_output("````text\n负一的平方等于一。\n````"), "负一的平方等于一。");
        assert_eq!(sanitize_tts_script_output("```text\n正文包含 ``` 内层标记仍保留。\n```"), "正文包含 ``` 内层标记仍保留。");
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
        let truncated_err = collect_read_script(truncated, 10).await.unwrap_err();
        assert!(truncated_err.contains("未正常结束") && truncated_err.contains("MaxTokens"));

        // Symbol-dense formula natural speech expansion (~2.6x) must be accepted.
        let dense_spoken = "点A，坐标0，0，区间从0到2的闭区间，a加b整体的平方大于等于0，集合1，2。";
        let dense = stream::iter(vec![delta(dense_spoken), stop()]);
        assert_eq!(collect_read_script(dense, 15).await.unwrap(), dense_spoken);

        let empty = stream::iter(vec![delta("  \n "), stop()]);
        assert!(collect_read_script(empty, 10).await.unwrap_err().contains("空文本"));

        let essay = "很长的扩写".repeat(500);
        let too_long = stream::iter(vec![delta(&essay), stop()]);
        assert!(collect_read_script(too_long, 10).await.unwrap_err().contains("异常过长"));

        // Without a Finish chunk this used to be buffered to EOF and only then
        // reported as truncated. The raw accumulator must reject it while
        // reading deltas instead.
        let oversized_without_finish = stream::iter(vec![delta(&"长".repeat(600))]);
        assert!(collect_read_script(oversized_without_finish, 10).await.unwrap_err().contains("异常过长"));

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
        let prose = rt.convert_narration_for_tts("这是一句没有公式的短句。", "test-prose").await.unwrap_err();
        assert!(prose.contains("无需 AI 转写"), "unexpected error: {prose}");
        let err = rt.convert_narration_for_tts("$2^3$ 等于 8", "test-no-provider").await.unwrap_err();
        assert!(err.contains("读稿转换请求失败") && err.contains("missing-tts-script-provider"), "unexpected error: {err}");
        assert!(rt.history.read().await.is_empty());
        assert!(rt.session_states.read().await.is_empty());
        assert!(rt.committed_prompt.read().await.sections.is_empty());
        assert!(rt.last_runtime_ctx.read().await.is_none());
        // Stopping narration cancels exactly the registered read-script ids
        // and removes their tokens; other ids are never affected.
        let cancel_token = CancellationToken::new();
        rt.tts_script_cancels
            .lock()
            .unwrap()
            .insert("tts-live".into(), cancel_token.clone());
        rt.cancel_tts_script_conversions(&["tts-live".into(), "tts-other".into()]);
        assert!(cancel_token.is_cancelled());
        assert!(!rt.tts_script_cancels.lock().unwrap().contains_key("tts-live"));
        let _ = std::fs::remove_dir_all(tmp);
    }
}
