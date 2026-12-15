//! Resolution entry points for the interactive approval / ask-user / visual-inspect gates.

use super::*;
use kernel_tools::{ApprovalDecision, AskUserAnswer, VisualInspectResult};

impl AcademyRuntime {
    pub async fn resolve_command_approval(
        &self,
        request_id: &str,
        decision: ApprovalDecision,
    ) -> Result<(), String> {
        self.approval_gate.resolve(request_id, decision).await
    }

    pub async fn resolve_ask_user(
        &self,
        request_id: &str,
        answer: AskUserAnswer,
    ) -> Result<(), String> {
        self.ask_user_gate.resolve(request_id, answer).await
    }

    pub async fn resolve_visual_inspect(
        &self,
        request_id: &str,
        result: VisualInspectResult,
    ) -> Result<(), String> {
        self.visual_inspect_gate.resolve(request_id, result).await
    }
}
