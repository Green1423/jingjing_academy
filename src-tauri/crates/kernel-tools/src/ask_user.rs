use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use tokio::sync::{oneshot, RwLock};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AskUserOption {
    pub label: String,
    #[serde(default)]
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AskUserQuestionItem {
    pub id: String,
    pub question: String,
    #[serde(default)]
    pub hint: Option<String>,
    #[serde(default)]
    pub options: Vec<AskUserOption>,
    #[serde(default)]
    pub allow_multiple: bool,
    #[serde(default = "default_true")]
    pub allow_custom: bool,
    #[serde(default)]
    pub placeholder: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AskUserRequest {
    pub request_id: String,
    #[serde(default)]
    pub title: Option<String>,
    /// Optional presentation hint: `"socratic"` (opens multi-line modal) or `"choice"`
    #[serde(default)]
    pub mode: Option<String>,
    pub question: String,
    #[serde(default)]
    pub options: Vec<AskUserOption>,
    #[serde(default)]
    pub allow_multiple: bool,
    #[serde(default = "default_true")]
    pub allow_custom: bool,
    #[serde(default)]
    pub target_card_id: Option<String>,
    /// Multi-question support (1..N progressive Socratic or interactive questions)
    #[serde(default)]
    pub questions: Vec<AskUserQuestionItem>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AskUserQuestionAnswer {
    pub id: String,
    #[serde(default)]
    pub question: String,
    #[serde(default)]
    pub selected: Vec<String>,
    #[serde(default)]
    pub custom_text: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AskUserAnswer {
    #[serde(default)]
    pub selected: Vec<String>,
    #[serde(default)]
    pub custom_text: Option<String>,
    #[serde(default)]
    pub dismissed: bool,
    #[serde(default)]
    pub answers: Vec<AskUserQuestionAnswer>,
}

/// Interactive oneshot gate for the `ask_user` tool (mirrors `dsh-tool-ask-user`).
pub struct AskUserGate {
    pending: RwLock<HashMap<String, oneshot::Sender<AskUserAnswer>>>,
}

impl Default for AskUserGate {
    fn default() -> Self {
        Self {
            pending: RwLock::new(HashMap::new()),
        }
    }
}

impl AskUserGate {
    pub fn new() -> Self {
        Self::default()
    }

    pub async fn register_pending(&self, request_id: String) -> oneshot::Receiver<AskUserAnswer> {
        let (tx, rx) = oneshot::channel();
        self.pending.write().await.insert(request_id, tx);
        rx
    }

    pub async fn remove_pending(&self, request_id: &str) {
        self.pending.write().await.remove(request_id);
    }

    pub async fn resolve(&self, request_id: &str, answer: AskUserAnswer) -> Result<(), String> {
        let tx = self.pending.write().await.remove(request_id);
        let Some(sender) = tx else {
            return Err(format!("提问请求 `{request_id}` 不存在或已过期"));
        };
        let _ = sender.send(answer);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn multi_question_ask_user_roundtrip() {
        let gate = AskUserGate::new();
        let rx = gate.register_pending("ask-multi-1".into()).await;
        gate.resolve(
            "ask-multi-1",
            AskUserAnswer {
                selected: vec![],
                custom_text: None,
                dismissed: false,
                answers: vec![
                    AskUserQuestionAnswer {
                        id: "q-1".into(),
                        question: "为什么矩阵特征值需要满足 det(A-λI)=0？".into(),
                        selected: vec!["存在非零解".into()],
                        custom_text: Some("第一行：齐次方程有非零解\n第二行：系数矩阵必须奇异".into()),
                    },
                    AskUserQuestionAnswer {
                        id: "q-2".into(),
                        question: "如果 λ=0 是特征值，说明矩阵什么性质？".into(),
                        selected: vec![],
                        custom_text: Some("矩阵不可逆，核空间非平凡".into()),
                    },
                ],
            },
        )
        .await
        .unwrap();

        let ans = rx.await.unwrap();
        assert!(!ans.dismissed);
        assert_eq!(ans.answers.len(), 2);
        assert!(ans.answers[0]
            .custom_text
            .as_deref()
            .unwrap()
            .contains('\n'));
    }
}
