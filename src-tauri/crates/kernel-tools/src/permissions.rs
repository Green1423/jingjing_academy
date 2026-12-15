use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use tokio::sync::{oneshot, RwLock};

/// Mirrors `deepseek-harness` `dsh-sandbox-policy` SandboxMode.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SandboxMode {
    ReadOnly,
    WorkspaceWrite,
    DangerFullAccess,
}

/// Mirrors `deepseek-harness` `dsh-user-approval` ApprovalPolicy.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ApprovalPolicy {
    Ask,
    Never,
}

/// Mirrors `deepseek-harness` `dsh-permission-presets`: user-facing presets over
/// the orthogonal `(SandboxMode, ApprovalPolicy)` knobs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PermissionPreset {
    /// 只读安全：只读命令放行，写入/网络/高危一律审批
    ReadOnlySafe,
    /// 工作区内修改（默认，对齐 dsh）：只读放行，工作区内可经一次确认/记忆执行，高危强拦截
    WorkspaceWrite,
    /// 完全访问：非破坏性命令放行，高危破坏性命令依然强制拦截确认
    FullAccess,
    /// 静默拦截：严格只读 + never 策略，所有需审批命令直接确定性拒绝（不弹窗）
    StrictSilent,
}

impl Default for PermissionPreset {
    fn default() -> Self {
        Self::WorkspaceWrite
    }
}

impl PermissionPreset {
    pub fn sandbox_mode(self) -> SandboxMode {
        match self {
            Self::ReadOnlySafe | Self::StrictSilent => SandboxMode::ReadOnly,
            Self::WorkspaceWrite => SandboxMode::WorkspaceWrite,
            Self::FullAccess => SandboxMode::DangerFullAccess,
        }
    }

    pub fn approval_policy(self) -> ApprovalPolicy {
        match self {
            Self::StrictSilent => ApprovalPolicy::Never,
            Self::ReadOnlySafe | Self::WorkspaceWrite | Self::FullAccess => ApprovalPolicy::Ask,
        }
    }

    pub fn label_zh(self) -> &'static str {
        match self {
            Self::ReadOnlySafe => "只读安全",
            Self::WorkspaceWrite => "工作区内修改",
            Self::FullAccess => "完全访问",
            Self::StrictSilent => "静默拦截",
        }
    }

    /// Cache-safe policy narration injected into runtime context (per `dsh-sandbox-policy`).
    pub fn render_policy_context(self, workspace_root: &Path) -> String {
        let root = workspace_root.display();
        match self {
            Self::ReadOnlySafe => format!(
                "当前本地命令权限策略：只读安全 (sandbox=read-only, approval=ask) | 工作区：{root}。纯只读查询命令直接放行；写入、脚本运行或网络操作会触发用户审批弹窗。"
            ),
            Self::WorkspaceWrite => format!(
                "当前本地命令权限策略：工作区内修改 (sandbox=workspace-write, approval=ask) | 工作区：{root}。纯只读查询命令直接放行；在工作区内运行计算/脚本或写文件会由权限网关拦截并请求用户确认（用户可选择本会话记住同类命令）；高危破坏命令始终强拦截。"
            ),
            Self::FullAccess => format!(
                "当前本地命令权限策略：完全访问 (sandbox=danger-full-access, approval=ask) | 工作区：{root}。常规命令自动放行；删除系统文件、格式化、关机等破坏性命令仍会强制拦截并请求确认。"
            ),
            Self::StrictSilent => format!(
                "当前本地命令权限策略：静默拦截 (sandbox=read-only, approval=never) | 工作区：{root}。仅允许只读命令；任何写入或高危命令都会被确定性自动拒绝，不会弹出审批。"
            ),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CommandRisk {
    SafeReadOnly,
    WorkspaceMutation,
    OutsideOrNetwork,
    Destructive,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandApprovalRequest {
    pub request_id: String,
    pub command: String,
    pub cwd: String,
    pub risk: CommandRisk,
    pub reason: String,
    pub matched_rule: String,
    pub prefix_key: String,
    pub preset: PermissionPreset,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "outcome", rename_all = "kebab-case")]
pub enum ApprovalDecision {
    AllowedOnce,
    AllowedSession,
    Rejected {
        #[serde(default)]
        reason: Option<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CommandVerdict {
    Allow,
    RequireApproval {
        risk: CommandRisk,
        reason: String,
        matched_rule: String,
        prefix_key: String,
    },
    Deny {
        reason: String,
        matched_rule: String,
    },
}

/// Extract a stable command prefix key (e.g. `python`, `node`, `git status`) for session-level grants.
pub fn command_prefix_key(command: &str) -> String {
    let tokens: Vec<&str> = command.split_whitespace().collect();
    if tokens.is_empty() {
        return String::new();
    }
    let first = tokens[0].to_ascii_lowercase();
    if matches!(first.as_str(), "git" | "cargo" | "pnpm" | "npm" | "pip" | "python" | "python3" | "uv")
        && tokens.len() >= 2
        && !tokens[1].starts_with('-')
    {
        format!("{} {}", first, tokens[1].to_ascii_lowercase())
    } else {
        first
    }
}

fn contains_destructive_pattern(lower: &str) -> Option<&'static str> {
    const DESTRUCTIVE_PATTERNS: &[(&str, &str)] = &[
        ("rm -rf", "recursive-force-delete"),
        ("rm -fr", "recursive-force-delete"),
        ("remove-item", "powershell-remove-item"),
        ("del /s", "windows-recursive-delete"),
        ("rmdir /s", "windows-rmdir-recursive"),
        ("rd /s", "windows-rd-recursive"),
        ("format ", "disk-format"),
        ("diskpart", "disk-partition"),
        ("mkfs", "filesystem-format"),
        ("shutdown", "system-shutdown"),
        ("reboot", "system-reboot"),
        ("stop-computer", "system-shutdown"),
        ("restart-computer", "system-reboot"),
        ("reg delete", "registry-delete"),
        ("reg add", "registry-modify"),
        ("bcdedit", "bootloader-modify"),
        ("set-executionpolicy", "execution-policy-change"),
        ("dd if=", "raw-disk-write"),
        ("chmod 777 /", "root-chmod"),
        ("chown -r /", "root-chown"),
        ("sudo ", "privilege-escalation"),
        ("runas ", "privilege-escalation"),
        (":(){:|:&};:", "fork-bomb"),
        ("taskkill /f", "force-kill-process"),
        ("stop-process -force", "force-kill-process"),
    ];
    for &(pat, rule) in DESTRUCTIVE_PATTERNS {
        if lower.contains(pat) {
            return Some(rule);
        }
    }
    None
}

fn contains_outside_or_network_pattern(lower: &str) -> Option<&'static str> {
    const PATTERNS: &[(&str, &str)] = &[
        ("invoke-expression", "dynamic-code-exec"),
        ("iex ", "dynamic-code-exec"),
        ("| iex", "pipe-to-shell"),
        ("| sh", "pipe-to-shell"),
        ("| bash", "pipe-to-shell"),
        ("curl ", "network-command"),
        ("wget ", "network-command"),
        ("invoke-webrequest", "network-command"),
        ("invoke-restmethod", "network-command"),
        ("ssh ", "remote-shell"),
        ("scp ", "remote-copy"),
        ("c:\\windows", "system-path-access"),
        ("c:/windows", "system-path-access"),
        ("/etc/", "system-path-access"),
        (".ssh", "sensitive-credential-path"),
        (".credentials", "sensitive-credential-path"),
        ("..\\..\\", "parent-dir-escape"),
        ("../../", "parent-dir-escape"),
    ];
    for &(pat, rule) in PATTERNS {
        if lower.contains(pat) {
            return Some(rule);
        }
    }
    None
}

fn is_pure_read_only_command(command: &str) -> bool {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return false;
    }
    // Reject output redirection, subshell injection, or chained commands in the auto-allow fast path
    for forbidden in [">", ">>", ";", "&&", "||", "`", "$(", "|"] {
        if trimmed.contains(forbidden) {
            return false;
        }
    }
    let lower = trimmed.to_ascii_lowercase();
    let tokens: Vec<&str> = lower.split_whitespace().collect();
    let Some(&cmd) = tokens.first() else {
        return false;
    };
    // `rg --pre` / `git diff --output=...` can execute programs or write files despite
    // the harmless-looking first token. Keep the auto-allow surface intentionally small.
    if tokens
        .iter()
        .any(|t| t.starts_with("--output") || *t == "-o" || *t == "--pre" || t.starts_with("--pre="))
    {
        return false;
    }
    match cmd {
        "ls" | "dir" | "pwd" | "get-location" | "get-childitem" | "cat" | "type"
        | "get-content" | "head" | "tail" | "wc" | "findstr" | "select-string"
        | "echo" | "write-output" | "whoami" | "date" | "get-date" => true,
        "git" => matches!(
            tokens.get(1).copied(),
            Some("status" | "log" | "diff" | "show")
        ),
        "python" | "python3" | "node" | "rustc" | "cargo" => {
            matches!(tokens.get(1).copied(), Some("--version" | "-v" | "-V"))
        }
        _ => false,
    }
}

fn is_within_workspace(cwd: &Path, workspace_root: &Path) -> bool {
    let c_cwd = cwd.canonicalize().unwrap_or_else(|_| cwd.to_path_buf());
    let c_root = workspace_root
        .canonicalize()
        .unwrap_or_else(|_| workspace_root.to_path_buf());
    c_cwd.starts_with(&c_root)
}

/// Deterministic command interceptor matching official `dsh` sandbox-policy + user-approval semantics.
pub fn evaluate_command(
    command: &str,
    cwd: &Path,
    workspace_root: &Path,
    preset: PermissionPreset,
    session_allowed_prefixes: &[String],
) -> CommandVerdict {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return CommandVerdict::Deny {
            reason: "空命令被拒绝执行".into(),
            matched_rule: "empty-command".into(),
        };
    }

    let lower = trimmed.to_ascii_lowercase();
    let prefix = command_prefix_key(trimmed);
    let approval = preset.approval_policy();
    let sandbox = preset.sandbox_mode();

    // 1. Destructive patterns: NEVER auto-allowed (even in FullAccess or session allowlist!)
    if let Some(rule) = contains_destructive_pattern(&lower) {
        if approval == ApprovalPolicy::Never {
            return CommandVerdict::Deny {
                reason: format!("静默拦截模式拒绝高危破坏性命令（命中规则：{rule}）"),
                matched_rule: rule.into(),
            };
        }
        return CommandVerdict::RequireApproval {
            risk: CommandRisk::Destructive,
            reason: format!("检测到高危/破坏性操作（规则：{rule}），必须经过你明确确认后才可执行"),
            matched_rule: rule.into(),
            prefix_key: prefix,
        };
    }

    // 2. Pure read-only commands inside workspace: safe fast path across all modes.
    //    Sensitive-path/network patterns are checked BEFORE this fast path so a
    //    syntactically read-only command cannot bypass them (e.g. reading ~/.ssh keys).
    let in_ws = is_within_workspace(cwd, workspace_root);
    if in_ws
        && is_pure_read_only_command(trimmed)
        && contains_outside_or_network_pattern(&lower).is_none()
    {
        return CommandVerdict::Allow;
    }

    // 3. Outside workspace or network / sensitive path patterns
    if let Some(rule) = contains_outside_or_network_pattern(&lower) {
        if sandbox == SandboxMode::DangerFullAccess {
            return CommandVerdict::Allow;
        }
        if approval == ApprovalPolicy::Never {
            return CommandVerdict::Deny {
                reason: format!("静默拦截模式拒绝越界或网络命令（命中规则：{rule}）"),
                matched_rule: rule.into(),
            };
        }
        return CommandVerdict::RequireApproval {
            risk: CommandRisk::OutsideOrNetwork,
            reason: format!("检测到网络访问或工作区外路径操作（规则：{rule}），需要你的确认"),
            matched_rule: rule.into(),
            prefix_key: prefix,
        };
    }

    if !in_ws && sandbox != SandboxMode::DangerFullAccess {
        if approval == ApprovalPolicy::Never {
            return CommandVerdict::Deny {
                reason: "静默拦截模式拒绝在工作区外部目录执行命令".into(),
                matched_rule: "cwd-outside-workspace".into(),
            };
        }
        return CommandVerdict::RequireApproval {
            risk: CommandRisk::OutsideOrNetwork,
            reason: format!("命令将在当前笔记本工作区之外执行（{}）", cwd.display()),
            matched_rule: "cwd-outside-workspace".into(),
            prefix_key: prefix,
        };
    }

    // 4. FullAccess allows non-destructive commands automatically
    if sandbox == SandboxMode::DangerFullAccess {
        return CommandVerdict::Allow;
    }

    // 5. Session allowlist (when user previously clicked "本会话允许此类命令" in WorkspaceWrite)
    if sandbox == SandboxMode::WorkspaceWrite
        && !prefix.is_empty()
        && session_allowed_prefixes.iter().any(|p| p == &prefix)
    {
        return CommandVerdict::Allow;
    }

    // 6. StrictSilent (approval = never) deterministically fails closed
    if approval == ApprovalPolicy::Never {
        return CommandVerdict::Deny {
            reason: "当前处于「静默拦截」模式（approval=never），非只读命令已自动拒绝".into(),
            matched_rule: "approval-never".into(),
        };
    }

    // 7. Ask user for approval (ReadOnlySafe or first-time WorkspaceWrite execution)
    let reason = if sandbox == SandboxMode::ReadOnly {
        "当前处于「只读安全」模式，该命令可能产生写入或副作用，请确认是否放行".into()
    } else {
        "该命令将在当前笔记本工作区内执行（如运行脚本或读写文件），请确认是否放行".into()
    };
    CommandVerdict::RequireApproval {
        risk: CommandRisk::WorkspaceMutation,
        reason,
        matched_rule: if sandbox == SandboxMode::ReadOnly {
            "read-only-gate".into()
        } else {
            "workspace-exec-gate".into()
        },
        prefix_key: prefix,
    }
}

/// Interactive fail-closed Approval Gate (mirrors `dsh-user-approval`).
pub struct ApprovalGate {
    preset: RwLock<PermissionPreset>,
    session_allowed: RwLock<Vec<String>>,
    pending: RwLock<HashMap<String, (String, oneshot::Sender<ApprovalDecision>)>>,
    audit_log_path: PathBuf,
}

impl ApprovalGate {
    pub fn new(audit_log_path: PathBuf) -> Self {
        Self::with_preset(audit_log_path, PermissionPreset::WorkspaceWrite)
    }

    pub fn with_preset(audit_log_path: PathBuf, preset: PermissionPreset) -> Self {
        Self {
            preset: RwLock::new(preset),
            session_allowed: RwLock::new(Vec::new()),
            pending: RwLock::new(HashMap::new()),
            audit_log_path,
        }
    }

    pub async fn preset(&self) -> PermissionPreset {
        *self.preset.read().await
    }

    pub async fn set_preset(&self, preset: PermissionPreset) {
        *self.preset.write().await = preset;
    }

    pub async fn clear_session_grants(&self) {
        self.session_allowed.write().await.clear();
    }

    pub async fn evaluate(&self, command: &str, cwd: &Path, workspace_root: &Path) -> CommandVerdict {
        let preset = *self.preset.read().await;
        let allowed = self.session_allowed.read().await.clone();
        evaluate_command(command, cwd, workspace_root, preset, &allowed)
    }

    pub async fn register_pending(
        &self,
        request_id: String,
        prefix_key: String,
    ) -> oneshot::Receiver<ApprovalDecision> {
        let (tx, rx) = oneshot::channel();
        self.pending.write().await.insert(request_id, (prefix_key, tx));
        rx
    }

    pub async fn remove_pending(&self, request_id: &str) {
        self.pending.write().await.remove(request_id);
    }

    pub async fn resolve(&self, request_id: &str, decision: ApprovalDecision) -> Result<(), String> {
        let entry = self.pending.write().await.remove(request_id);
        let Some((prefix_key, tx)) = entry else {
            return Err(format!("审批请求 `{request_id}` 不存在或已过期"));
        };
        if matches!(decision, ApprovalDecision::AllowedSession) && !prefix_key.is_empty() {
            let mut grants = self.session_allowed.write().await;
            if !grants.contains(&prefix_key) {
                grants.push(prefix_key);
            }
        }
        let _ = tx.send(decision);
        Ok(())
    }

    pub fn record_audit(&self, command: &str, cwd: &Path, verdict: &str, exit_code: Option<i32>) {
        if let Some(parent) = self.audit_log_path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let line = serde_json::json!({
            "ts": Utc::now().to_rfc3339(),
            "command": command,
            "cwd": cwd.to_string_lossy(),
            "verdict": verdict,
            "exitCode": exit_code,
        });
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.audit_log_path)
        {
            use std::io::Write;
            let _ = writeln!(f, "{line}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evaluates_dsh_permission_presets_and_intercepts_destructive() {
        let ws = std::env::temp_dir();

        // Safe read-only allowed even in ReadOnlySafe & StrictSilent
        assert_eq!(
            evaluate_command("dir", &ws, &ws, PermissionPreset::ReadOnlySafe, &[]),
            CommandVerdict::Allow
        );
        assert_eq!(
            evaluate_command("git status", &ws, &ws, PermissionPreset::StrictSilent, &[]),
            CommandVerdict::Allow
        );

        // Destructive ALWAYS requires approval in Ask modes (even FullAccess!) and Deny in StrictSilent
        match evaluate_command("rm -rf /tmp/foo", &ws, &ws, PermissionPreset::FullAccess, &["rm".into()]) {
            CommandVerdict::RequireApproval { risk, .. } => assert_eq!(risk, CommandRisk::Destructive),
            other => panic!("expected Destructive RequireApproval, got {other:?}"),
        }
        match evaluate_command("Remove-Item -Recurse C:\\test", &ws, &ws, PermissionPreset::StrictSilent, &[]) {
            CommandVerdict::Deny { .. } => {}
            other => panic!("expected Deny in StrictSilent, got {other:?}"),
        }

        // Workspace python script asks first time, then allowed when session-granted
        match evaluate_command("python calc.py", &ws, &ws, PermissionPreset::WorkspaceWrite, &[]) {
            CommandVerdict::RequireApproval { risk, prefix_key, .. } => {
                assert_eq!(risk, CommandRisk::WorkspaceMutation);
                assert_eq!(prefix_key, "python calc.py");
            }
            other => panic!("expected WorkspaceMutation approval, got {other:?}"),
        }
        assert_eq!(
            evaluate_command(
                "python calc.py",
                &ws,
                &ws,
                PermissionPreset::WorkspaceWrite,
                &["python calc.py".into()]
            ),
            CommandVerdict::Allow
        );
    }

    #[test]
    fn read_only_fast_path_does_not_bypass_sensitive_paths_or_git_branch() {
        let ws = std::env::temp_dir();
        match evaluate_command(
            "type C:\\Users\\someone\\.ssh\\id_rsa",
            &ws,
            &ws,
            PermissionPreset::WorkspaceWrite,
            &[],
        ) {
            CommandVerdict::RequireApproval { risk, .. } => {
                assert_eq!(risk, CommandRisk::OutsideOrNetwork)
            }
            other => panic!("expected sensitive path to require approval, got {other:?}"),
        }
        match evaluate_command(
            "git branch -D main",
            &ws,
            &ws,
            PermissionPreset::WorkspaceWrite,
            &[],
        ) {
            CommandVerdict::RequireApproval { .. } => {}
            other => panic!("expected git branch mutation to require approval, got {other:?}"),
        }
        assert!(matches!(
            evaluate_command(
                "rg --pre sh pattern",
                &ws,
                &ws,
                PermissionPreset::WorkspaceWrite,
                &[]
            ),
            CommandVerdict::RequireApproval { .. }
        ));
    }
}
