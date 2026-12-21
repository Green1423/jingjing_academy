//! Interactive learner question tool and question parsing helpers.

use super::{
    AskUserOption, AskUserQuestionItem, AskUserRequest, DispatchOutput, StudyToolContext,
    ToolError,
};
use serde_json::Value;
use uuid::Uuid;

pub(super) async fn ask_user(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let title = args
        .get("title")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let mode = args
        .get("mode")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let questions = parse_ask_user_questions(args.get("questions"));
    let options = parse_ask_user_options(args.get("options"));
    let question = args
        .get("question")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .or_else(|| questions.first().map(|q| q.question.clone()))
        .ok_or_else(|| {
            ToolError::InvalidArgs(
                "ask_user 需要提供 `question` 或非空的 `questions` 列表".into(),
            )
        })?;
    let allow_multiple = args
        .get("allowMultiple")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let allow_custom = args
        .get("allowCustom")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let target_card_id = args
        .get("targetCardId")
        .and_then(|v| v.as_str())
        .map(String::from);

    if let Some(ref tid) = target_card_id {
        ctx.current_focus.write().await.target_card_id = Some(tid.clone());
    }

    let Some(ref tx) = ctx.ask_user_tx else {
        return Err(ToolError::ExecutionFailed(
            "ASK_USER_UNAVAILABLE: 当前非交互通道无法发起选项提问".into(),
        ));
    };

    let request_id = format!("ask-{}", &Uuid::new_v4().to_string()[..8]);
    let rx = ctx.ask_user_gate.register_pending(request_id.clone()).await;
    let req = AskUserRequest {
        request_id: request_id.clone(),
        title: title.clone(),
        mode: mode.clone(),
        question: question.clone(),
        options,
        allow_multiple,
        allow_custom,
        target_card_id,
        questions: questions.clone(),
    };
    if tx.send(req).await.is_err() {
        ctx.ask_user_gate.remove_pending(&request_id).await;
        return Err(ToolError::ExecutionFailed("提问通道已关闭".into()));
    }

    let answer = tokio::select! {
        _ = super::wait_for_turn_cancel(ctx) => {
            ctx.ask_user_gate.remove_pending(&request_id).await;
            return Err(super::turn_cancelled_error("ASK_USER_CANCELLED"));
        }
        result = tokio::time::timeout(std::time::Duration::from_secs(900), rx) => match result {
            Ok(Ok(ans)) => ans,
            _ => {
                ctx.ask_user_gate.remove_pending(&request_id).await;
                return Err(ToolError::ExecutionFailed("等待学习者回答超时".into()));
            }
        }
    };

    if answer.dismissed {
        Ok(DispatchOutput::step("学习者跳过了本次提问，请继续自然推进讲解。", None))
    } else if !answer.answers.is_empty() {
        let mut blocks = Vec::new();
        for (idx, qa) in answer.answers.iter().enumerate() {
            let q_text = if !qa.question.trim().is_empty() {
                qa.question.trim().to_string()
            } else {
                questions
                    .iter()
                    .find(|q| q.id == qa.id)
                    .map(|q| q.question.clone())
                    .unwrap_or_else(|| format!("第 {} 题", idx + 1))
            };
            let mut parts = Vec::new();
            if !qa.selected.is_empty() {
                parts.push(format!("已选选项：{}", qa.selected.join(" / ")));
            }
            if let Some(txt) = qa.custom_text.as_deref().filter(|s| !s.trim().is_empty()) {
                parts.push(format!("作答内容：\n{}", txt.trim()));
            }
            let ans_body = if parts.is_empty() {
                "（未填写）".to_string()
            } else {
                parts.join("\n")
            };
            blocks.push(format!("Q{}. {}\n{}", idx + 1, q_text, ans_body));
        }
        let heading = title.as_deref().unwrap_or("苏格拉底多题互动提问");
        Ok(DispatchOutput::step(
            format!(
                "学习者已完成「{}」（共 {} 题）：\n\n{}",
                heading,
                answer.answers.len(),
                blocks.join("\n\n")
            ),
            None,
        ))
    } else {
        let mut parts = Vec::new();
        if !answer.selected.is_empty() {
            parts.push(format!("已选选项：{}", answer.selected.join(" / ")));
        }
        if let Some(custom) = answer.custom_text.as_deref().filter(|s| !s.trim().is_empty()) {
            parts.push(format!("补充回答：\n{custom}"));
        }
        let summary = if parts.is_empty() {
            "学习者已确认继续".to_string()
        } else {
            parts.join("\n")
        };
        Ok(DispatchOutput::step(
            format!("学习者回答了你的提问「{question}」→\n{summary}"),
            None,
        ))
    }
}

pub(super) fn parse_ask_user_options(val: Option<&Value>) -> Vec<AskUserOption> {
    val.and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let label = item
                        .get("label")
                        .and_then(|s| s.as_str())
                        .or_else(|| item.as_str())?
                        .trim();
                    if label.is_empty() {
                        return None;
                    }
                    let description = item
                        .get("description")
                        .and_then(|s| s.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(String::from);
                    Some(AskUserOption {
                        label: label.to_string(),
                        description,
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

pub(super) fn parse_ask_user_questions(val: Option<&Value>) -> Vec<AskUserQuestionItem> {
    val.and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .enumerate()
                .filter_map(|(idx, item)| {
                    let question = item
                        .get("question")
                        .or_else(|| item.get("prompt"))
                        .and_then(|s| s.as_str())
                        .or_else(|| item.as_str())?
                        .trim();
                    if question.is_empty() {
                        return None;
                    }
                    let id = item
                        .get("id")
                        .and_then(|s| s.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(String::from)
                        .unwrap_or_else(|| format!("q-{}", idx + 1));
                    let hint = item
                        .get("hint")
                        .and_then(|s| s.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(String::from);
                    let placeholder = item
                        .get("placeholder")
                        .and_then(|s| s.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(String::from);
                    let options = parse_ask_user_options(item.get("options"));
                    let allow_multiple = item
                        .get("allowMultiple")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    let allow_custom = item
                        .get("allowCustom")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(true);
                    Some(AskUserQuestionItem {
                        id,
                        question: question.to_string(),
                        hint,
                        options,
                        allow_multiple,
                        allow_custom,
                        placeholder,
                    })
                })
                .take(8)
                .collect()
        })
        .unwrap_or_default()
}
