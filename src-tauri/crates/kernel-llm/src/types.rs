use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum WireProtocol {
    AnthropicMessages,
    OpenAiCompletions,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ReasoningEffort {
    Off,
    Minimal,
    Low,
    Medium,
    High,
    Xhigh,
    Max,
}

impl Default for ReasoningEffort {
    fn default() -> Self {
        Self::High
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelDescriptor {
    pub provider: String,
    pub id: String,
    pub name: String,
    pub context_window: u64,
    pub supports_reasoning: bool,
    #[serde(default)]
    pub supported_efforts: Vec<ReasoningEffort>,
    #[serde(default)]
    pub default_effort: Option<ReasoningEffort>,
    #[serde(default)]
    pub max_output_tokens: Option<u64>,
    #[serde(default)]
    pub input_modalities: Vec<String>,
    pub supports_in_history_system: bool,
    pub protocol: WireProtocol,
    #[serde(default)]
    pub from_api: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MessageRole {
    System,
    Developer,
    User,
    Assistant,
    Tool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum ContentBlock {
    Text {
        text: String,
    },
    Reasoning {
        text: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        signature: Option<String>,
    },
    ToolCall {
        id: String,
        name: String,
        arguments: String,
    },
    Image {
        media_type: String,
        base64_data: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub role: MessageRole,
    pub content: Vec<ContentBlock>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_call_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_error: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_kind: Option<String>,
}

impl Message {
    pub fn system(text: impl Into<String>) -> Self {
        Self {
            role: MessageRole::System,
            content: vec![ContentBlock::Text { text: text.into() }],
            tool_call_id: None,
            is_error: None,
            source_kind: Some("system-prompt".into()),
        }
    }

    pub fn user(text: impl Into<String>) -> Self {
        Self {
            role: MessageRole::User,
            content: vec![ContentBlock::Text { text: text.into() }],
            tool_call_id: None,
            is_error: None,
            source_kind: Some("user".into()),
        }
    }

    pub fn user_with_image(
        text: impl Into<String>,
        media_type: impl Into<String>,
        base64_data: impl Into<String>,
    ) -> Self {
        Self::user_with_images(text, vec![(media_type.into(), base64_data.into())])
    }

    pub fn user_with_images(
        text: impl Into<String>,
        images: Vec<(String, String)>,
    ) -> Self {
        let mut content: Vec<ContentBlock> = images
            .into_iter()
            .filter(|(_, data)| !data.trim().is_empty())
            .map(|(media_type, base64_data)| ContentBlock::Image {
                media_type,
                base64_data,
            })
            .collect();
        content.push(ContentBlock::Text { text: text.into() });
        Self {
            role: MessageRole::User,
            content,
            tool_call_id: None,
            is_error: None,
            source_kind: Some("user".into()),
        }
    }

    pub fn user_reminder(source_kind: impl Into<String>, text: impl Into<String>) -> Self {
        Self {
            role: MessageRole::User,
            content: vec![ContentBlock::Text { text: text.into() }],
            tool_call_id: None,
            is_error: None,
            source_kind: Some(source_kind.into()),
        }
    }

    pub fn tool_result(
        tool_call_id: impl Into<String>,
        text: impl Into<String>,
        is_error: bool,
    ) -> Self {
        Self {
            role: MessageRole::Tool,
            content: vec![ContentBlock::Text { text: text.into() }],
            tool_call_id: Some(tool_call_id.into()),
            is_error: Some(is_error),
            source_kind: Some("tool".into()),
        }
    }

    pub fn plain_text(&self) -> String {
        self.content
            .iter()
            .filter_map(|b| match b {
                ContentBlock::Text { text } => Some(text.as_str()),
                _ => None,
            })
            .collect::<Vec<_>>()
            .join("\n")
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolSchema {
    pub name: String,
    pub description: String,
    pub parameters: serde_json::Value,
}

#[derive(Debug, Clone)]
pub struct GenerateRequest {
    pub provider: String,
    pub model: String,
    pub messages: Vec<Message>,
    pub tools: Vec<ToolSchema>,
    pub max_tokens: u32,
    pub reasoning_effort: ReasoningEffort,
    pub session_id: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TokenUsage {
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cache_read_tokens: u64,
    pub cache_write_tokens: u64,
    pub reasoning_tokens: u64,
}

impl TokenUsage {
    pub fn total_tokens(&self) -> u64 {
        self.input_tokens + self.output_tokens + self.cache_read_tokens + self.cache_write_tokens
    }

    pub fn cache_hit_rate(&self) -> f64 {
        let prompt_total = self.input_tokens + self.cache_read_tokens + self.cache_write_tokens;
        if prompt_total == 0 {
            0.0
        } else {
            (self.cache_read_tokens as f64 / prompt_total as f64) * 100.0
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum FinishReason {
    Stop,
    ToolCalls,
    MaxTokens,
    Aborted,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum StreamChunk {
    TextDelta {
        index: usize,
        delta: String,
    },
    ReasoningDelta {
        index: usize,
        delta: String,
    },
    SignatureDelta {
        index: usize,
        signature: String,
    },
    ToolCallStart {
        index: usize,
        id: String,
        name: String,
    },
    ToolCallDelta {
        index: usize,
        arguments_delta: String,
    },
    Usage {
        usage: TokenUsage,
    },
    Finish {
        reason: FinishReason,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum LlmFailureCode {
    Auth,
    Quota,
    RateLimit,
    ContextWindowExceeded,
    InvalidRequest,
    Server,
    Timeout,
    Transport,
    EmptyResponse,
    InvalidToolArguments,
    Aborted,
}

impl LlmFailureCode {
    pub fn is_retryable(&self) -> bool {
        matches!(
            self,
            Self::RateLimit
                | Self::Server
                | Self::Timeout
                | Self::Transport
                | Self::EmptyResponse
                | Self::InvalidToolArguments
        )
    }
}

#[derive(Debug, Error, Clone)]
#[error("[{code:?}] {message}")]
pub struct LlmError {
    pub code: LlmFailureCode,
    pub message: String,
    pub retry_after_ms: Option<u64>,
}

impl LlmError {
    pub fn new(code: LlmFailureCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            retry_after_ms: None,
        }
    }
}

/// Folds streaming chunks into a deterministic AssistantMessage (preserving thinking signatures).
#[derive(Default)]
pub struct BlockAssembler {
    text_by_idx: std::collections::BTreeMap<usize, String>,
    reasoning_by_idx: std::collections::BTreeMap<usize, (String, Option<String>)>,
    tools_by_idx: std::collections::BTreeMap<usize, (String, String, String)>,
    pub usage: TokenUsage,
    pub finish_reason: Option<FinishReason>,
}

impl BlockAssembler {
    pub fn has_answer_or_tool(&self) -> bool {
        !self.tools_by_idx.is_empty() || self.text_by_idx.values().any(|text| !text.trim().is_empty())
    }

    /// A length-limited response can finish successfully at the transport layer
    /// without ever reaching the answer. Keep that turn recoverable.
    pub fn thinking_cut_short(&self) -> bool {
        matches!(self.finish_reason, Some(FinishReason::MaxTokens))
            && !self.has_answer_or_tool()
            && self.reasoning_by_idx.values().any(|(text, _)| !text.trim().is_empty())
    }

    pub fn push(&mut self, chunk: &StreamChunk) {
        match chunk {
            StreamChunk::TextDelta { index, delta } => {
                self.text_by_idx.entry(*index).or_default().push_str(delta);
            }
            StreamChunk::ReasoningDelta { index, delta } => {
                self.reasoning_by_idx
                    .entry(*index)
                    .or_default()
                    .0
                    .push_str(delta);
            }
            StreamChunk::SignatureDelta { index, signature } => {
                let entry = self.reasoning_by_idx.entry(*index).or_default();
                entry
                    .1
                    .get_or_insert_with(String::new)
                    .push_str(signature);
            }
            StreamChunk::ToolCallStart { index, id, name } => {
                // A gateway can repeat the call header with each fragment.
                if !self.tools_by_idx.get(index).is_some_and(|(prev, tool, _)| prev == id && tool == name) {
                    self.tools_by_idx.insert(*index, (id.clone(), name.clone(), String::new()));
                }
            }
            StreamChunk::ToolCallDelta {
                index,
                arguments_delta,
            } => {
                if let Some(entry) = self.tools_by_idx.get_mut(index) {
                    entry.2.push_str(arguments_delta);
                }
            }
            StreamChunk::Usage { usage } => {
                if usage.input_tokens > 0 {
                    self.usage.input_tokens = usage.input_tokens;
                }
                if usage.output_tokens > 0 {
                    self.usage.output_tokens = usage.output_tokens;
                }
                if usage.cache_read_tokens > 0 {
                    self.usage.cache_read_tokens = usage.cache_read_tokens;
                }
                if usage.cache_write_tokens > 0 {
                    self.usage.cache_write_tokens = usage.cache_write_tokens;
                }
                if usage.reasoning_tokens > 0 {
                    self.usage.reasoning_tokens = usage.reasoning_tokens;
                }
            }
            StreamChunk::Finish { reason } => {
                self.finish_reason = Some(reason.clone());
            }
        }
    }

    pub fn into_message(self) -> Message {
        let mut ordered: Vec<(usize, ContentBlock)> = Vec::new();
        for (idx, (text, sig)) in self.reasoning_by_idx {
            if !text.is_empty() {
                ordered.push((
                    idx,
                    ContentBlock::Reasoning {
                        text,
                        signature: sig,
                    },
                ));
            }
        }
        for (idx, text) in self.text_by_idx {
            if !text.is_empty() {
                ordered.push((idx, ContentBlock::Text { text }));
            }
        }
        for (idx, (id, name, arguments)) in self.tools_by_idx {
            ordered.push((
                idx,
                ContentBlock::ToolCall {
                    id,
                    name,
                    arguments: if arguments.trim().is_empty() {
                        "{}".into()
                    } else {
                        arguments
                    },
                },
            ));
        }
        ordered.sort_by_key(|(idx, _)| *idx);
        Message {
            role: MessageRole::Assistant,
            content: ordered.into_iter().map(|(_, b)| b).collect(),
            tool_call_id: None,
            is_error: None,
            source_kind: Some("model".into()),
        }
    }
}
