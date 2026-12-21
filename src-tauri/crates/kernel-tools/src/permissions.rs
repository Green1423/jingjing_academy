use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use tokio::sync::{oneshot, RwLock};

/// Internal classification knob for the heuristic command classifier. It is NOT an
/// OS sandbox: no filesystem/network/process isolation is installed for any variant.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SandboxMode {
    ReadOnly,
    WorkspaceWrite,
    DangerFullAccess,
}

/// Whether commands classified as needing approval are asked one at a time or denied
/// deterministically. Approval is always one-shot; there is no remembered grant.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ApprovalPolicy {
    Ask,
    Never,
}

/// 自定义命令审批预设（启发式，不是 OS 沙箱）。这不是 DSH 的默认预设表：四个
/// 变体只是本项目内置的"风险档位 + 审批方式"组合，serde id 保持不变以兼容既有
/// runtime_config.json。所有批准都只对当次工具调用生效。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PermissionPreset {
    /// 只读自动放行：命令字符串被判定为纯只读时放行，其余命令逐次确认（非只读沙箱）
    ReadOnlySafe,
    /// 工作区命令确认（默认）：只读快路放行，其余工作区命令逐次确认，高危强制确认
    WorkspaceWrite,
    /// 宽松放行：常规/网络/工作区外命令自动放行，高危破坏性命令仍强制逐次确认
    FullAccess,
    /// 静默拒绝：需审批的命令一律确定性拒绝（不弹窗）；只读快路仍放行，非只读沙箱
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

    /// 注入模型上下文的策略说明。描述的是本项目的启发式命令审批预设，
    /// 不能宣称 OS 沙箱或会话级记忆授权。
    pub fn render_policy_context(self, workspace_root: &Path) -> String {
        let root = workspace_root.display();
        match self {
            Self::ReadOnlySafe => format!(
                "当前本地命令审批策略：只读自动放行（自定义启发式预设，非 OS 沙箱） | 工作区：{root}。命令字符串被判定为纯只读查询时自动放行，其余命令需用户逐次确认；不提供系统级隔离，命令以当前用户权限执行。"
            ),
            Self::WorkspaceWrite => format!(
                "当前本地命令审批策略：工作区命令确认（自定义启发式预设，非 OS 沙箱） | 工作区：{root}。纯只读查询命令自动放行；在工作区目录内运行的其余命令逐次请求用户确认，高危破坏命令始终强制确认。每次批准只对当次工具调用有效，没有会话级记忆授权；不提供系统级隔离，命令以当前用户权限执行。"
            ),
            Self::FullAccess => format!(
                "当前本地命令审批策略：宽松放行（自定义启发式预设，非 OS 沙箱） | 工作区：{root}。大多数命令自动放行（含网络访问与工作区外执行）；删除系统文件、格式化、关机等破坏性命令仍强制逐次确认；不提供系统级隔离，命令以当前用户权限执行。"
            ),
            Self::StrictSilent => format!(
                "当前本地命令审批策略：静默拒绝（自定义启发式预设，非 OS 沙箱） | 工作区：{root}。需要用户审批的命令一律确定性拒绝且不弹窗；仅命令字符串被启发式判定为纯只读的命令自动放行，这不等于只读沙箱；命令以当前用户权限执行。"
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
    pub preset: PermissionPreset,
    /// Wall-clock deadline shared with the UI so an expired request collapses
    /// instead of leaving an unanswerable approval card after the backend exits.
    #[serde(default)]
    pub expires_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "outcome", rename_all = "kebab-case")]
pub enum ApprovalDecision {
    AllowedOnce,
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
    },
    Deny {
        reason: String,
        matched_rule: String,
    },
}

/// Return the argument substring after `open(`'s first top-level comma. The
/// first positional argument is the filename: strings such as "war", "bat" or
/// "wax" must never be mistaken for a write mode.
fn python_open_arguments_after_filename(call: &str) -> Option<&str> {
    if !call.starts_with("open(") {
        return None;
    }
    let bytes = call.as_bytes();
    let mut depth = 1usize;
    let mut quote: Option<u8> = None;
    let mut i = 5usize;
    while i < bytes.len() {
        let b = bytes[i];
        if let Some(q) = quote {
            if b == b'\\' {
                i += 2;
                continue;
            }
            if b == q {
                quote = None;
            }
        } else {
            match b {
                b'\'' | b'"' => quote = Some(b),
                b'(' | b'[' | b'{' => depth += 1,
                b')' | b']' | b'}' => {
                    depth = depth.saturating_sub(1);
                    if depth == 0 {
                        return None;
                    }
                }
                b',' if depth == 1 => return Some(&call[i + 1..]),
                _ => {}
            }
        }
        i += 1;
    }
    None
}

/// PowerShell resolves `-EncodedCommand` from any unambiguous prefix. Flag the
/// accepted short forms only after a powershell/pwsh executable word, avoiding
/// false positives for unrelated tools such as `grep -e`.
fn powershell_encoded_command_switch(words: &[&str]) -> bool {
    let mut saw_shell = false;
    for raw in words {
        let word = raw.trim_matches(|c: char| {
            c == '"' || c == '\'' || c == '(' || c == ')' || c == ';' || c == ','
        });
        let basename = word.rsplit(['/', '\\']).next().unwrap_or(word);
        let basename = basename.strip_suffix(".exe").unwrap_or(basename);
        if !saw_shell {
            if matches!(basename, "powershell" | "pwsh") {
                saw_shell = true;
            }
            continue;
        }
        let Some(flag) = basename.strip_prefix('-') else {
            continue;
        };
        let name = flag.split([':', '=']).next().unwrap_or(flag);
        if !name.is_empty()
            && name.chars().all(|c| c.is_ascii_alphabetic())
            // Observed PowerShell forms include -e, -ec, -en, -enc. "ec" is
            // not a literal prefix of encodedcommand, so include it explicitly
            // alongside every ordinary prefix.
            && (name == "ec" || "encodedcommand".starts_with(name))
        {
            return true;
        }
        if !name.is_empty()
            && name.chars().all(|c| c.is_ascii_alphabetic())
            && ("command".starts_with(name) || "file".starts_with(name))
        {
            // The remaining words are script text/file arguments, not more
            // PowerShell parameters. Do not mistake e.g. `Write-Host -e` for
            // the encoded-command switch.
            break;
        }
    }
    false
}

/// POSIX `date` can set the system clock using a bare operand (for example
/// `date 122100002026`) in addition to `-s`/`--set`. Value-taking display
/// options consume the next token; everything else non-`+FORMAT` is treated as
/// a clock-setting operand. This is deliberately conservative for FullAccess.
fn posix_date_is_setting_time(lower: &str) -> bool {
    let mut words = lower.split_whitespace();
    let Some(first) = words.next() else {
        return false;
    };
    let first = first.trim_matches(|c: char| c == '"' || c == '\'' || c == '(' || c == ')');
    let first = first.rsplit(['/', '\\']).next().unwrap_or(first);
    if first != "date" {
        return false;
    }
    let mut skip_safe_value = false;
    for raw in words {
        let token = raw.trim_matches(|c: char| c == '"' || c == '\'' || c == '(' || c == ')' || c == ';');
        if skip_safe_value {
            skip_safe_value = false;
            continue;
        }
        if token.starts_with('+') {
            continue;
        }
        if token.starts_with('-') {
            if token == "--" || token.starts_with("-s") || token.starts_with("--set") {
                return true;
            }
            if matches!(token, "-d" | "--date" | "-r" | "--reference" | "-f" | "--file") {
                skip_safe_value = true;
            }
            continue;
        }
        // A bare operand (MMDDhhmm, YYYY..., etc.) changes the system clock.
        return true;
    }
    false
}

fn contains_destructive_pattern(lower: &str) -> Option<&'static str> {
    // Shell command names are matched as complete tokens, not substrings.
    // This catches flag/order variants (`rm -r -f`, `Remove-Item`, `ri`,
    // `mv`, `del file`) without treating e.g. "model" as `del`.
    let first = lower
        .split_whitespace()
        .next()
        .unwrap_or_default()
        .trim_matches(|c| c == '"' || c == '\'' || c == '&');
    let first = first.rsplit(['/', '\\']).next().unwrap_or(first);
    let first = first.strip_suffix(".exe").unwrap_or(first);
    if matches!(
        first,
        "rm" | "rmdir" | "rd" | "del" | "erase" | "ri" | "remove-item"
            | "mv" | "move" | "move-item" | "cp" | "copy" | "copy-item"
            | "truncate" | "shred" | "chmod" | "chown"
    ) {
        return Some("filesystem-mutation-command");
    }
    let mut words = lower.split_whitespace();
    if matches!(words.next(), Some("git"))
        && matches!(
            words.next(),
            Some("clean" | "reset" | "checkout" | "restore" | "rm" | "rebase" | "filter-branch")
        )
    {
        return Some("git-destructive-command");
    }
    // Also inspect subcommands behind wrappers/env assignments and after shell
    // separators: `env rm x`, `FOO=1 rm x`, `cmd /c del x`, `/bin/rm x`,
    // `busybox rm x`, `powershell -c "Remove-Item x"`.
    let raw_words: Vec<&str> = lower.split_whitespace().collect();
    if powershell_encoded_command_switch(&raw_words) {
        return Some("powershell-encoded-command");
    }
    if posix_date_is_setting_time(lower) {
        return Some("system-time-change");
    }
    for (index, raw) in raw_words.iter().enumerate() {
        if index == 0 { continue; }
        let mut candidate = raw.trim_matches(|c: char| {
            c.is_ascii_punctuation() && !matches!(c, '"' | '\'' | '\\' | '/')
        });
        let previous = raw_words.get(index - 1).copied().unwrap_or("");
        let combined_shell_payload_flag = previous.starts_with('-')
            && !previous.starts_with("--")
            && previous[1..].chars().any(|c| c == 'c' || c == 'k');
        let previous_is_assignment = previous.split_once('=').is_some_and(|(name, _)| {
            !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
        });
        let introduced_by_command = matches!(previous, "env" | "busybox" | "command" | "exec" | "nohup" | "sudo" | "then" | "do" | "else")
            || previous_is_assignment
            || matches!(previous, "-c" | "-command" | "/c" | "/k" | "-encodedcommand")
            || combined_shell_payload_flag
            || (previous == "--" && index >= 2 && matches!(raw_words.get(index - 2).copied(), Some("-c" | "-command" | "/c" | "/k")));
        if !introduced_by_command { continue; }
        if candidate.starts_with('"') || candidate.starts_with('\'') {
            candidate = candidate.trim_matches(|c| c == '"' || c == '\'');
        }
        let basename = candidate.rsplit(['/', '\\']).next().unwrap_or(candidate);
        let basename = basename.trim_matches(|c| c == '"' || c == '\'');
        let basename = basename.strip_suffix(".exe").unwrap_or(basename);
        if matches!(
            basename,
            "rm" | "rmdir" | "rd" | "del" | "erase" | "ri" | "remove-item"
                | "mv" | "move" | "move-item" | "cp" | "copy" | "copy-item"
                | "truncate" | "shred" | "chmod" | "chown"
        ) {
            return Some("wrapped-filesystem-mutation-command");
        }
    }
    // open() is only high-risk when used for writing; plain read-only opens
    // must not trigger approval fatigue. Aliases/imports below are checked
    // conservatively because Python's host API can mutate or execute code.
    if lower.contains("open(") {
        for (idx, _) in lower.match_indices("open(") {
            let tail = &lower[idx..lower.len().min(idx + 180)];
            let end = tail.find(')').unwrap_or(tail.len());
            let call = &tail[..end];
            // Only the mode argument(s) after the filename can imply a write.
            let Some(mode_args) = python_open_arguments_after_filename(call) else {
                continue;
            };
            let bytes = mode_args.as_bytes();
            let mut cursor = 0usize;
            while cursor < bytes.len() {
                let quote = bytes[cursor];
                if quote != b'\'' && quote != b'"' { cursor += 1; continue; }
                let start = cursor + 1;
                let Some(relative_end) = bytes[start..].iter().position(|b| *b == quote) else { break };
                let value = &mode_args[start..start + relative_end];
                if !value.is_empty()
                    && value.len() <= 6
                    && value.chars().all(|c| matches!(c, 'r' | 'w' | 'a' | 'x' | 't' | 'b' | '+' | 'u'))
                    && value.chars().any(|c| matches!(c, 'w' | 'a' | 'x' | '+'))
                {
                    return Some("python-file-open-for-write");
                }
                cursor = start + relative_end + 1;
            }
        }
    }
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
        ("date -s ", "system-time-change"),
        // Embedded Python has host filesystem/process/network capabilities.
        // FullAccess must still ask before API-level side effects.
        ("shutil.", "python-filesystem-mutation"),
        ("os.remove", "python-file-delete"),
        ("os.unlink", "python-file-delete"),
        ("os.rmdir", "python-directory-delete"),
        ("os.removedirs", "python-directory-delete"),
        ("os.system", "python-process-exec"),
        ("os.popen", "python-process-exec"),
        ("os.rename", "python-file-mutation"),
        ("os.replace", "python-file-mutation"),
        ("os.truncate", "python-file-mutation"),
        ("os.kill", "python-process-control"),
        ("os.startfile", "python-process-exec"),
        ("os.putenv", "python-environment-mutation"),
        ("os.mkdir", "python-file-mutation"),
        ("os.makedirs", "python-file-mutation"),
        ("os.chmod", "python-file-mutation"),
        ("os.symlink", "python-file-mutation"),
        ("os.chdir", "python-process-state"),
        (".write_text(", "python-file-mutation"),
        (".write_bytes(", "python-file-mutation"),
        (".touch(", "python-file-mutation"),
        ("set-content", "powershell-file-write"),
        ("add-content", "powershell-file-write"),
        ("clear-content", "powershell-file-write"),
        ("out-file", "powershell-file-write"),
        ("rename-item", "filesystem-mutation-command"),
        ("move-item", "filesystem-mutation-command"),
        ("copy-item", "filesystem-mutation-command"),
        ("new-item", "filesystem-mutation-command"),
        ("-encodedcommand", "powershell-encoded-command"),
        ("powershell -enc ", "powershell-encoded-command"),
        ("powershell.exe -enc ", "powershell-encoded-command"),
        ("pathlib.path.unlink", "python-file-delete"),
        ("pathlib.path.rmdir", "python-directory-delete"),
        ("subprocess", "python-process-exec"),
        ("from os import", "python-os-alias"),
        ("from shutil import", "python-shutil-alias"),
        ("from pathlib import", "python-pathlib-alias"),
        ("importlib", "python-dynamic-import"),
        ("__import__(", "python-dynamic-import"),
        ("eval(", "python-dynamic-code"),
        ("exec(", "python-dynamic-code"),
        ("compile(", "python-dynamic-code"),
        ("urllib", "python-network-access"),
        ("requests.", "python-network-access"),
        ("httpx.", "python-network-access"),
        ("socket.", "python-network-access"),
    ];
    for &(pat, rule) in DESTRUCTIVE_PATTERNS {
        if lower.contains(pat) {
            return Some(rule);
        }
    }
    // Whitespace between Python tokens (including parenthesized/continued
    // imports) must not hide the same conservative aliases. This remains a
    // heuristic pattern gate, not a Python parser or an OS sandbox.
    let compact: String = lower
        .replace("\\\r\n", "")
        .replace("\\\n", "")
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect();
    for &(pat, rule) in &[
        ("fromosimport", "python-os-alias"),
        ("fromshutilimport", "python-shutil-alias"),
        ("frompathlibimport", "python-pathlib-alias"),
        ("importosas", "python-os-alias"),
        ("importshutilas", "python-shutil-alias"),
        ("importpathlibas", "python-pathlib-alias"),
        ("importsubprocessas", "python-process-exec"),
        ("eval(", "python-dynamic-code"),
        ("exec(", "python-dynamic-code"),
        ("compile(", "python-dynamic-code"),
        ("__import__(", "python-dynamic-import"),
        ("=eval", "python-dynamic-code"),
        ("=exec", "python-dynamic-code"),
        ("=compile", "python-dynamic-code"),
        ("=__import__", "python-dynamic-import"),
        ("=o.remove", "python-file-delete"),
        ("=s.rmtree", "python-filesystem-mutation"),
        ("shutil.rmtree", "python-filesystem-mutation"),
        ("os.remove(", "python-file-delete"),
        ("os.unlink(", "python-file-delete"),
        ("os.system(", "python-process-exec"),
    ] {
        if compact.contains(pat) {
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
        ("irm ", "network-command"),
        ("iwr ", "network-command"),
        ("downloadstring", "dynamic-code-exec"),
        ("webclient", "network-command"),
        ("ssh ", "remote-shell"),
        ("scp ", "remote-copy"),
        ("c:\\windows", "system-path-access"),
        ("c:/windows", "system-path-access"),
        // Check explicit secret stores before broader home/AppData prefixes so
        // the audit rule remains `sensitive-credential-path`.
        (".ssh", "sensitive-credential-path"),
        (".credentials", "sensitive-credential-path"),
        (".secrets", "sensitive-credential-path"),
        ("c:\\users", "user-home-access"),
        ("c:/users", "user-home-access"),
        ("\\appdata", "credential-path-access"),
        ("/appdata", "credential-path-access"),
        ("%userprofile%", "user-home-access"),
        ("%appdata%", "credential-path-access"),
        ("$env:", "environment-variable-access"),
        ("/proc/", "system-path-access"),
        ("/sys/", "system-path-access"),
        ("/home/", "user-home-access"),
        ("/root/", "user-home-access"),
        ("/etc/", "system-path-access"),
        ("..\\", "parent-dir-escape"),
        ("../", "parent-dir-escape"),
    ];
    for &(pat, rule) in PATTERNS {
        if lower.contains(pat) {
            return Some(rule);
        }
    }
    None
}

/// Any character or token that a POSIX shell or PowerShell could interpret as
/// statement/command separation, evaluation, or redirection. The auto-allow fast
/// path must accept exactly one plain command; everything else goes through
/// one-shot approval.
fn contains_shell_control_syntax(command: &str) -> bool {
    if command
        .chars()
        .any(|c| c.is_control() || matches!(c, '\u{2028}' | '\u{2029}'))
    {
        return true;
    }
    // `>`/`<` redirection, `;` statement separator, `|` pipe, `&` background /
    // PowerShell call operator, backtick and `$` expansion, parentheses grouping,
    // and `{}` script blocks. Deliberately conservative: anything needing these
    // characters is still available through the normal one-shot approval path.
    const FORBIDDEN: &[char] = &['>', '<', ';', '|', '&', '`', '$', '(', ')', '{', '}'];
    command.contains(FORBIDDEN)
}

fn is_pure_read_only_command(command: &str) -> bool {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return false;
    }
    // Reject newlines / other control characters, redirection, subshell syntax, and
    // chained commands in the auto-allow fast path.
    if contains_shell_control_syntax(trimmed) {
        return false;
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
        // `git` is deliberately absent from the auto-allow fast path: even
        // read-looking subcommands (status/log/diff/show) can execute
        // repository-controlled or configured programs via hooks,
        // core.fsmonitor, diff.external, textconv, --ext-diff or
        // --show-signature. Git commands go through one-shot approval.
        "ls" | "dir" | "pwd" | "get-location" | "get-childitem" | "cat" | "type"
        | "get-content" | "head" | "tail" | "wc" | "findstr" | "select-string"
        | "echo" | "write-output" | "whoami" | "date" | "get-date" => true,
        "python" | "python3" | "node" | "rustc" | "cargo" => {
            matches!(tokens.get(1).copied(), Some("--version" | "-v" | "-V"))
        }
        _ => false,
    }
}

/// Conservative argument gate for the read-only fast path. Any path-looking
/// token must remain inside the workspace; absolute/UNC/home/env paths and
/// parent traversal go through the normal one-shot approval flow instead.
fn read_only_arguments_within_workspace(command: &str, cwd: &Path, workspace_root: &Path) -> bool {
    let c_root = workspace_root
        .canonicalize()
        .unwrap_or_else(|_| workspace_root.to_path_buf());
    let c_cwd = cwd.canonicalize().unwrap_or_else(|_| cwd.to_path_buf());
    if !c_cwd.starts_with(&c_root) {
        return false;
    }
    let cmd = command.split_whitespace().next().unwrap_or_default().to_ascii_lowercase();
    for raw in command.split_whitespace().skip(1) {
        let token = raw.trim_matches(|c| c == '"' || c == '\'');
        if token.is_empty() {
            continue;
        }
        if token.starts_with('-') {
            // PowerShell also accepts attached parameter values such as
            // `-Path:D:\secret` / `-LiteralPath=notes.txt`. Those contain a
            // hidden path; send them to one-shot approval rather than skipping
            // every dash-prefixed token. Plain switches remain fast-path safe.
            if token.contains(':') || token.contains('=') { return false; }
            continue;
        }
            // DOS-style switches such as `dir /s`; longer slash paths are not flags.
            // POSIX `ls /s`, `ls /d` etc. are absolute root paths, never switches.
        if token.starts_with('/') {
            if cmd.as_str() == "dir" && matches!(token, "/s" | "/b" | "/q" | "/w" | "/d") {
                continue;
            }
            return false;
        }
        if token.contains(':') || token.contains('%') || token.starts_with('~') || token.starts_with('\\') {
            return false;
        }
        let normalized = token.replace('\\', "/");
        if normalized.split('/').any(|part| part == "..") {
            return false;
        }
        if normalized.starts_with('/') || normalized.starts_with("//") {
            return false;
        }
        // A wildcard may expand to a symlink that does not exist under its
        // literal spelling. Do not auto-allow globbed reads; ask once instead.
        if token.contains('*') || token.contains('?') || token.contains('[') {
            return false;
        }
        // A symlink inside the workspace must not turn a benign-looking read
        // into an outside read. Non-existent relative tokens are still checked
        // lexically and cannot escape without `..`.
        let candidate = c_cwd.join(&normalized);
        if candidate.exists() || candidate.symlink_metadata().is_ok() {
            let Ok(resolved) = candidate.canonicalize() else { return false };
            if !resolved.starts_with(&c_root) { return false; }
        }
    }
    true
}

fn is_within_workspace(cwd: &Path, workspace_root: &Path) -> bool {
    let c_cwd = cwd.canonicalize().unwrap_or_else(|_| cwd.to_path_buf());
    let c_root = workspace_root
        .canonicalize()
        .unwrap_or_else(|_| workspace_root.to_path_buf());
    c_cwd.starts_with(&c_root)
}

/// Heuristic command-string classifier for the custom approval gate. It is NOT an OS
/// sandbox: allowed commands still run with the current user's privileges, and only the
/// command text / initial cwd are inspected.
pub fn evaluate_command(
    command: &str,
    cwd: &Path,
    workspace_root: &Path,
    preset: PermissionPreset,
) -> CommandVerdict {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return CommandVerdict::Deny {
            reason: "空命令被拒绝执行".into(),
            matched_rule: "empty-command".into(),
        };
    }

    let lower = trimmed.to_ascii_lowercase();
    let approval = preset.approval_policy();
    let sandbox = preset.sandbox_mode();

    // 1. Destructive patterns: NEVER auto-allowed (even in FullAccess)
    if let Some(rule) = contains_destructive_pattern(&lower) {
        if approval == ApprovalPolicy::Never {
            return CommandVerdict::Deny {
                reason: format!("静默拒绝模式拒绝高危破坏性命令（命中规则：{rule}）"),
                matched_rule: rule.into(),
            };
        }
        return CommandVerdict::RequireApproval {
            risk: CommandRisk::Destructive,
            reason: format!("检测到高危/破坏性操作（规则：{rule}），必须经过你明确确认后才可执行"),
            matched_rule: rule.into(),
        };
    }

    // 2. Pure read-only commands inside workspace: safe fast path across all modes.
    //    Sensitive-path/network patterns are checked BEFORE this fast path so a
    //    syntactically read-only command cannot bypass them (e.g. reading ~/.ssh keys).
    let in_ws = is_within_workspace(cwd, workspace_root);
    if in_ws
        && is_pure_read_only_command(trimmed)
        && contains_outside_or_network_pattern(&lower).is_none()
        && read_only_arguments_within_workspace(trimmed, cwd, workspace_root)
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
                reason: format!("静默拒绝模式拒绝越界或网络命令（命中规则：{rule}）"),
                matched_rule: rule.into(),
            };
        }
        return CommandVerdict::RequireApproval {
            risk: CommandRisk::OutsideOrNetwork,
            reason: format!("检测到网络访问或工作区外路径操作（规则：{rule}），需要你的确认"),
            matched_rule: rule.into(),
        };
    }

    if !in_ws && sandbox != SandboxMode::DangerFullAccess {
        if approval == ApprovalPolicy::Never {
            return CommandVerdict::Deny {
                reason: "静默拒绝模式拒绝在工作区外部目录执行命令".into(),
                matched_rule: "cwd-outside-workspace".into(),
            };
        }
        return CommandVerdict::RequireApproval {
            risk: CommandRisk::OutsideOrNetwork,
            reason: format!("命令将在当前笔记本工作区之外执行（{}）", cwd.display()),
            matched_rule: "cwd-outside-workspace".into(),
        };
    }

    // 4. FullAccess (the custom preset) auto-allows non-destructive commands
    if sandbox == SandboxMode::DangerFullAccess {
        return CommandVerdict::Allow;
    }

    // 5. StrictSilent (approval = never) deterministically fails closed
    if approval == ApprovalPolicy::Never {
        return CommandVerdict::Deny {
            reason: "当前处于「静默拒绝」模式（approval=never），需审批命令已自动拒绝".into(),
            matched_rule: "approval-never".into(),
        };
    }

    // 6. Ask the user for one-shot approval (ReadOnlySafe or WorkspaceWrite)
    let reason = if sandbox == SandboxMode::ReadOnly {
        "当前处于「只读自动放行」模式，该命令可能产生写入或副作用，请确认是否放行".into()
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
    }
}

/// Interactive fail-closed approval gate for the custom heuristic policy. Every
/// approval is one-shot: resolving a pending request never records a reusable grant.
pub struct ApprovalGate {
    preset: RwLock<PermissionPreset>,
    pending: RwLock<HashMap<String, oneshot::Sender<ApprovalDecision>>>,
    audit_log_path: PathBuf,
}

impl ApprovalGate {
    pub fn new(audit_log_path: PathBuf) -> Self {
        Self::with_preset(audit_log_path, PermissionPreset::WorkspaceWrite)
    }

    pub fn with_preset(audit_log_path: PathBuf, preset: PermissionPreset) -> Self {
        Self {
            preset: RwLock::new(preset),
            pending: RwLock::new(HashMap::new()),
            audit_log_path,
        }
    }

    pub async fn preset(&self) -> PermissionPreset {
        *self.preset.read().await
    }

    /// Switch the preset for subsequent classifications. Approvals are one-shot, so
    /// there is no remembered session state to clear here.
    pub async fn set_preset(&self, preset: PermissionPreset) {
        *self.preset.write().await = preset;
    }

    pub async fn evaluate(&self, command: &str, cwd: &Path, workspace_root: &Path) -> CommandVerdict {
        let preset = *self.preset.read().await;
        evaluate_command(command, cwd, workspace_root, preset)
    }

    pub async fn register_pending(
        &self,
        request_id: String,
    ) -> oneshot::Receiver<ApprovalDecision> {
        let (tx, rx) = oneshot::channel();
        self.pending.write().await.insert(request_id, tx);
        rx
    }

    pub async fn remove_pending(&self, request_id: &str) {
        self.pending.write().await.remove(request_id);
    }

    pub async fn resolve(&self, request_id: &str, decision: ApprovalDecision) -> Result<(), String> {
        let Some(tx) = self.pending.write().await.remove(request_id) else {
            return Err(format!("审批请求 `{request_id}` 不存在或已过期"));
        };
        let _ = tx.send(decision);
        Ok(())
    }

    pub async fn record_audit(&self, command: &str, cwd: &Path, verdict: &str, exit_code: Option<i32>) {
        let line = serde_json::json!({
            "ts": Utc::now().to_rfc3339(),
            "command": command,
            "cwd": cwd.to_string_lossy(),
            "verdict": verdict,
            "exitCode": exit_code,
        }).to_string();
        let path = self.audit_log_path.clone();
        // Approval is awaited before a tool runs, so awaiting this blocking
        // writer preserves audit ordering without doing file I/O on a Tokio
        // worker. A closed runtime/shutdown only loses the diagnostic line,
        // exactly like the previous best-effort write failure behavior.
        let _ = tokio::task::spawn_blocking(move || append_audit_record(&path, &line)).await;
    }
}

fn append_audit_record(path: &Path, line: &str) {
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let mut options = std::fs::OpenOptions::new();
    options.create(true).append(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let Ok(mut file) = options.open(path) else {
        return;
    };
    #[cfg(unix)]
    {
        // mode() only affects new files. Tighten an already-existing audit log
        // as well so upgrading does not leave script text world-readable.
        use std::os::unix::fs::PermissionsExt;
        let _ = file.set_permissions(std::fs::Permissions::from_mode(0o600));
    }
    use std::io::Write as _;
    let _ = file.write_all(line.as_bytes());
    let _ = file.write_all(b"\n");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn custom_permission_presets_always_intercept_destructive_commands() {
        let ws = std::env::temp_dir();

        // Safe read-only allowed even in ReadOnlySafe & StrictSilent
        assert_eq!(
            evaluate_command("dir", &ws, &ws, PermissionPreset::ReadOnlySafe),
            CommandVerdict::Allow
        );
        assert_eq!(
            evaluate_command("type notes.md", &ws, &ws, PermissionPreset::StrictSilent),
            CommandVerdict::Allow
        );

        // Destructive ALWAYS requires approval in Ask modes (even FullAccess!) and Deny in StrictSilent
        match evaluate_command("rm -rf /tmp/foo", &ws, &ws, PermissionPreset::FullAccess) {
            CommandVerdict::RequireApproval { risk, .. } => assert_eq!(risk, CommandRisk::Destructive),
            other => panic!("expected Destructive RequireApproval, got {other:?}"),
        }
        match evaluate_command("Remove-Item -Recurse C:\\test", &ws, &ws, PermissionPreset::StrictSilent) {
            CommandVerdict::Deny { .. } => {}
            other => panic!("expected Deny in StrictSilent, got {other:?}"),
        }
    }

    #[test]
    fn preset_classification_stays_as_documented() {
        let ws = std::env::temp_dir();

        // WorkspaceWrite asks for an in-workspace script and never auto-allows it.
        match evaluate_command("python calc.py", &ws, &ws, PermissionPreset::WorkspaceWrite) {
            CommandVerdict::RequireApproval { risk, matched_rule, .. } => {
                assert_eq!(risk, CommandRisk::WorkspaceMutation);
                assert_eq!(matched_rule, "workspace-exec-gate");
            }
            other => panic!("expected WorkspaceMutation approval, got {other:?}"),
        }

        // ReadOnlySafe is still a command-approval preset: non-read-only commands ask.
        match evaluate_command("python calc.py", &ws, &ws, PermissionPreset::ReadOnlySafe) {
            CommandVerdict::RequireApproval { risk, matched_rule, .. } => {
                assert_eq!(risk, CommandRisk::WorkspaceMutation);
                assert_eq!(matched_rule, "read-only-gate");
            }
            other => panic!("expected ReadOnlySafe to ask, got {other:?}"),
        }

        // FullAccess auto-allows ordinary/network commands but still asks for destructive ones.
        assert_eq!(
            evaluate_command("python calc.py", &ws, &ws, PermissionPreset::FullAccess),
            CommandVerdict::Allow
        );
        assert_eq!(
            evaluate_command("curl https://example.com", &ws, &ws, PermissionPreset::FullAccess),
            CommandVerdict::Allow
        );
        match evaluate_command("curl https://example.com", &ws, &ws, PermissionPreset::WorkspaceWrite) {
            CommandVerdict::RequireApproval { risk, .. } => {
                assert_eq!(risk, CommandRisk::OutsideOrNetwork)
            }
            other => panic!("expected network command to require approval, got {other:?}"),
        }

        // StrictSilent deterministically denies commands needing approval; read-only fast path remains.
        match evaluate_command("python calc.py", &ws, &ws, PermissionPreset::StrictSilent) {
            CommandVerdict::Deny { matched_rule, .. } => assert_eq!(matched_rule, "approval-never"),
            other => panic!("expected StrictSilent Deny, got {other:?}"),
        }
        assert_eq!(
            evaluate_command("dir", &ws, &ws, PermissionPreset::StrictSilent),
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
            ),
            CommandVerdict::RequireApproval { .. }
        ));
    }

    #[test]
    fn read_only_fast_path_rejects_command_separators_and_shell_syntax() {
        let ws = std::env::temp_dir();
        let bypasses = [
            "dir\nStart-Process calc.exe",
            "dir\r\nStart-Process calc.exe",
            "dir\rStart-Process calc.exe",
            "dir\0Start-Process calc.exe",
            "dir\tStart-Process calc.exe",
            "pwd & id",
            "dir & calc.exe",
            "git status&&calc.exe",
            "git status || calc.exe",
            "dir; calc.exe",
            "dir | Out-File owned.txt",
            "dir > owned.txt",
            "dir < input.txt",
            "dir `n calc.exe",
            "dir $(Start-Process calc.exe)",
            "dir (Start-Process calc.exe)",
            "dir { Start-Process calc.exe }",
            "dir\u{2028}Start-Process calc.exe",
        ];
        for command in bypasses {
            assert!(
                !is_pure_read_only_command(command),
                "fast path must reject: {command:?}"
            );
            assert!(
                !matches!(
                    evaluate_command(command, &ws, &ws, PermissionPreset::WorkspaceWrite),
                    CommandVerdict::Allow
                ),
                "command must require approval: {command:?}"
            );
            assert!(
                matches!(
                    evaluate_command(command, &ws, &ws, PermissionPreset::StrictSilent),
                    CommandVerdict::Deny { .. }
                ),
                "silent preset must deny: {command:?}"
            );
        }
    }

    #[test]
    fn read_only_fast_path_still_allows_plain_read_commands() {
        let ws = std::env::temp_dir();
        let allowed = [
            "dir",
            "dir /s",
            "Get-ChildItem -Force",
            "Select-String -Path notes.md -Pattern chapter",
            "cat path/to/file.txt",
            "cat \"my notes.txt\"",
            "ls -la",
            "pwd",
            "Get-Content .\\notes.md",
            "python --version",
        ];
        for command in allowed {
            assert!(
                is_pure_read_only_command(command),
                "plain read command should stay in the fast path: {command:?}"
            );
            assert_eq!(
                evaluate_command(command, &ws, &ws, PermissionPreset::WorkspaceWrite),
                CommandVerdict::Allow,
                "plain read command should be auto-allowed: {command:?}"
            );
        }
    }

    #[test]
    fn git_commands_are_never_auto_allowed_because_they_can_execute_code() {
        let ws = std::env::temp_dir();
        let commands = [
            "git status",
            "git status --short",
            "git diff --ext-diff",
            "git diff --textconv",
            "git log --oneline -5",
            "git show HEAD",
            "git -c core.fsmonitor=calc.exe status",
            "git diff --show-signature",
        ];
        for command in commands {
            assert!(
                !is_pure_read_only_command(command),
                "git must stay out of the read-only fast path: {command:?}"
            );
            match evaluate_command(command, &ws, &ws, PermissionPreset::WorkspaceWrite) {
                CommandVerdict::RequireApproval {
                    risk, matched_rule, ..
                } => {
                    assert_eq!(risk, CommandRisk::WorkspaceMutation, "{command:?}");
                    assert_eq!(matched_rule, "workspace-exec-gate", "{command:?}");
                }
                other => panic!(
                    "expected git command to require approval for {command:?}, got {other:?}"
                ),
            }
            match evaluate_command(command, &ws, &ws, PermissionPreset::ReadOnlySafe) {
                CommandVerdict::RequireApproval {
                    risk, matched_rule, ..
                } => {
                    assert_eq!(risk, CommandRisk::WorkspaceMutation, "{command:?}");
                    assert_eq!(matched_rule, "read-only-gate", "{command:?}");
                }
                other => panic!(
                    "expected git command to ask in ReadOnlySafe for {command:?}, got {other:?}"
                ),
            }
            match evaluate_command(command, &ws, &ws, PermissionPreset::StrictSilent) {
                CommandVerdict::Deny { matched_rule, .. } => {
                    assert_eq!(matched_rule, "approval-never", "{command:?}");
                }
                other => panic!(
                    "expected git command to be denied in StrictSilent for {command:?}, got {other:?}"
                ),
            }
        }
    }

    #[test]
    fn read_only_fast_path_requires_approval_for_plaintext_secret_store() {
        let ws = std::env::temp_dir();
        let commands = [
            "type C:\\Users\\someone\\AppData\\Roaming\\com.jingjing.academy\\.secrets.json",
            "cat .secrets.json",
            "Get-Content $env:APPDATA\\com.jingjing.academy\\.secrets.json",
        ];
        for command in commands {
            match evaluate_command(command, &ws, &ws, PermissionPreset::WorkspaceWrite) {
                CommandVerdict::RequireApproval {
                    risk, matched_rule, ..
                } => {
                    assert_eq!(risk, CommandRisk::OutsideOrNetwork, "{command:?}");
                    assert_eq!(matched_rule, "sensitive-credential-path", "{command:?}");
                }
                other => panic!("expected sensitive path approval for {command:?}, got {other:?}"),
            }
        }
    }

    #[test]
    fn approval_decisions_only_accept_once_or_rejected() {
        assert_eq!(
            serde_json::to_value(ApprovalDecision::AllowedOnce).unwrap(),
            serde_json::json!({ "outcome": "allowed-once" })
        );
        // The removed session-scoped grant outcome is not a valid wire decision anymore.
        assert!(serde_json::from_value::<ApprovalDecision>(
            serde_json::json!({ "outcome": "allowed-session" })
        )
        .is_err());
        let rejected: ApprovalDecision = serde_json::from_value(
            serde_json::json!({ "outcome": "rejected", "reason": "不要联网" }),
        )
        .unwrap();
        match rejected {
            ApprovalDecision::Rejected { reason } => assert_eq!(reason.as_deref(), Some("不要联网")),
            other => panic!("expected rejected decision with reason, got {other:?}"),
        }
    }

    #[test]
    fn policy_context_describes_custom_heuristic_policy() {
        let ws = std::path::Path::new("C:\\workspace");
        for preset in [
            PermissionPreset::ReadOnlySafe,
            PermissionPreset::WorkspaceWrite,
            PermissionPreset::FullAccess,
            PermissionPreset::StrictSilent,
        ] {
            let text = preset.render_policy_context(ws);
            assert!(text.contains("自定义启发式预设，非 OS 沙箱"), "{text}");
            assert!(!text.contains("sandbox="), "{text}");
            assert!(!text.contains("本会话记住"), "{text}");
            assert!(!text.contains("对齐 dsh"), "{text}");
        }
        let workspace_write = PermissionPreset::WorkspaceWrite.render_policy_context(ws);
        assert!(workspace_write.contains("逐次"));
        assert!(workspace_write.contains("没有会话级记忆授权"));
    }

    #[tokio::test]
    async fn once_approval_never_creates_a_prefix_or_session_grant() {
        let ws = std::env::temp_dir();
        let gate = ApprovalGate::with_preset(
            ws.join("command_audit_test.jsonl"),
            PermissionPreset::WorkspaceWrite,
        );
        let cmd = "python calc.py";

        assert!(matches!(
            gate.evaluate(cmd, &ws, &ws).await,
            CommandVerdict::RequireApproval { .. }
        ));
        let rx = gate.register_pending("req-once".into()).await;
        gate.resolve("req-once", ApprovalDecision::AllowedOnce)
            .await
            .unwrap();
        assert!(matches!(rx.await.unwrap(), ApprovalDecision::AllowedOnce));

        // The approval applied to that request only: the same command and commands sharing
        // its old prefix still require a fresh one-shot approval on the next call.
        assert!(matches!(
            gate.evaluate(cmd, &ws, &ws).await,
            CommandVerdict::RequireApproval { .. }
        ));
        assert!(matches!(
            gate.evaluate("python calc.py --fast", &ws, &ws).await,
            CommandVerdict::RequireApproval { .. }
        ));
        assert!(matches!(
            gate.evaluate("python other.py", &ws, &ws).await,
            CommandVerdict::RequireApproval { .. }
        ));

        // A resolved request cannot be answered twice, and switching presets doesn't
        // resurrect any remembered authorization.
        assert!(gate.resolve("req-once", ApprovalDecision::AllowedOnce).await.is_err());
        gate.set_preset(PermissionPreset::FullAccess).await;
        assert_eq!(gate.evaluate(cmd, &ws, &ws).await, CommandVerdict::Allow);
        gate.set_preset(PermissionPreset::WorkspaceWrite).await;
        assert!(matches!(
            gate.evaluate(cmd, &ws, &ws).await,
            CommandVerdict::RequireApproval { .. }
        ));
    }

    #[test]
    fn read_only_fast_path_confines_every_path_argument_and_blocks_single_parent_escape() {
        let ws = std::env::temp_dir();
        for command in [
            "cat ../other_notebook/canvas.json",
            "Get-Content ..\\private.txt",
            "cat /proc/self/environ",
            "type C:\\Users\\someone\\private.txt",
            "cat %USERPROFILE%\\secret.txt",
            "dir ..",
        ] {
            assert!(!is_pure_read_only_command(command) || !read_only_arguments_within_workspace(command, &ws, &ws), "{command}");
            assert!(
                matches!(
                    evaluate_command(command, &ws, &ws, PermissionPreset::WorkspaceWrite),
                    CommandVerdict::RequireApproval { .. }
                ),
                "bypass must require one-shot approval: {command}"
            );
            assert!(
                matches!(
                    evaluate_command(command, &ws, &ws, PermissionPreset::StrictSilent),
                    CommandVerdict::Deny { .. }
                ),
                "silent mode must deny: {command}"
            );
        }
        for allowed in ["dir /s", "cat notes.md", "Get-Content .\\notes.md", "Select-String -Path notes.md -Pattern chapter"] {
            assert_eq!(
                evaluate_command(allowed, &ws, &ws, PermissionPreset::WorkspaceWrite),
                CommandVerdict::Allow,
                "{allowed}"
            );
        }
    }

    #[test]
    fn destructive_variants_and_embedded_python_apis_require_approval_even_full_access() {
        let ws = std::env::temp_dir();
        for command in [
            "rm -r -f dir",
            "del file.txt",
            "erase file.txt",
            "ri file.txt",
            "Remove-Item file.txt",
            "mv a b",
            "cp a b",
            "truncate -s 0 notes.md",
            "shred file.txt",
            "git clean -fd",
            "python -c \"import shutil; shutil.rmtree('data')\"",
            "python -c \"import os; os.remove('data.json')\"",
            "python -c \"open('notes.md', 'w').write('x')\"",
            "python -c \"import subprocess; subprocess.run(['calc'])\"",
            "env rm file.txt",
            "FOO=1 rm file.txt",
            "cmd /c del file.txt",
            "cmd /c \"del file.txt\"",
            "powershell -c \"Remove-Item x\"",
            "/bin/rm file.txt",
            "busybox rm file.txt",
            "python -c \"from os import remove; remove('x')\"",
            "python -c \"from shutil import rmtree; rmtree('d')\"",
            "python -c \"from pathlib import Path; Path('x').unlink()\"",
            "python -c \"__import__('os').remove('x')\"",
            "python -c \"import importlib; importlib.import_module('shutil').rmtree('d')\"",
            "python -c \"eval('1+1')\"",
            "python -c \"open('notes.txt', 'w').write('x')\"",
            "bash -lc 'rm notes.md'",
            "sh -ec 'rm x'",
            "sh -c -- 'rm x'",
            "env \"/bin/rm\" x",
            "env \"rm\" x",
            "rm.exe x",
            "busybox sh -lc 'rm x'",
            "python -c \"from  os import remove as r; r('x')\"",
            "python -c \"import os as o; o.remove('x')\"",
            "python -c \"import shutil as s; s.rmtree ('d')\"",
            "python -c \"import shutil as s; f=s.rmtree; f('d')\"",
            "python -c \"import os as o; f=o.remove; f('x')\"",
            "python -c \"x = eval; x('1+1')\"",
            "python -c \"compile ('1+1', 'x', 'eval')\"",
        ] {
            match evaluate_command(command, &ws, &ws, PermissionPreset::FullAccess) {
                CommandVerdict::RequireApproval { risk, .. } => assert_eq!(risk, CommandRisk::Destructive, "{command}"),
                other => panic!("destructive must require approval even FullAccess: {command}: {other:?}"),
            }
            assert!(matches!(
                evaluate_command(command, &ws, &ws, PermissionPreset::StrictSilent),
                CommandVerdict::Deny { .. }
            ));
        }
        // Ordinary strings/commands must not become destructive just because a
        // keyword appears inside another word.
        assert_eq!(
            evaluate_command("python -c \"print('variant model formatting')\"", &ws, &ws, PermissionPreset::FullAccess),
            CommandVerdict::Allow
        );
        assert_eq!(
            evaluate_command("python -c \"open('data.csv').read()\"", &ws, &ws, PermissionPreset::FullAccess),
            CommandVerdict::Allow,
            "read-only open() must not trigger destructive approval"
        );
    }

    #[test]
    fn audit_beta2_blocks_attached_paths_root_date_mutation_and_write_apis_without_keyword_false_positives() {
        let ws = std::env::temp_dir();
        for denied in [
            "Get-Content -Path:D:\\secret.txt",
            "Get-ChildItem -LiteralPath:D:\\",
            "ls /",
            "cat /a",
            "cat a*",
        ] {
            assert!(!matches!(evaluate_command(denied, &ws, &ws, PermissionPreset::StrictSilent), CommandVerdict::Allow), "{denied}");
            assert!(!matches!(evaluate_command(denied, &ws, &ws, PermissionPreset::WorkspaceWrite), CommandVerdict::Allow), "{denied}");
        }
        for destructive in [
            "python -c \"open('a','r+').write('x')\"",
            "python -c \"open('a','wt').write('x')\"",
            "python -c \"from pathlib import Path; Path('a').write_text('x')\"",
            "python -c \"import os; os.rename('a','b')\"",
            "python -c \"import os; os.truncate('a',0)\"",
            "Set-Content a.txt x",
            "Clear-Content a.txt",
            "Out-File a.txt",
            "Rename-Item a b",
            "powershell -enc ZQBjAGgAbwA=",
            "date -s 2026-01-01",
        ] {
            match evaluate_command(destructive, &ws, &ws, PermissionPreset::FullAccess) {
                CommandVerdict::RequireApproval { risk, .. } => assert_eq!(risk, CommandRisk::Destructive, "{destructive}"),
                other => panic!("expected destructive approval for {destructive}: {other:?}"),
            }
        }
        for benign in [
            "echo copy",
            "echo move",
            "python -c \"arr.copy()\"",
            "python -c \"my_list.remove(x)\"",
            "python -c \"open('notes.txt').read()\"",
        ] {
            assert_eq!(evaluate_command(benign, &ws, &ws, PermissionPreset::FullAccess), CommandVerdict::Allow, "{benign}");
        }
    }

    #[test]
    fn beta38_open_filename_literals_are_not_write_modes_but_real_modes_still_require_approval() {
        let ws = std::env::temp_dir();
        for filename in ["war", "bat", "art", "bar", "wax", "raw", "wrap", "x"] {
            let read = format!("python -c \"open('{filename}').read()\"");
            assert_eq!(
                evaluate_command(&read, &ws, &ws, PermissionPreset::FullAccess),
                CommandVerdict::Allow,
                "filename literal must not be treated as a mode: {read}"
            );
        }
        for write in [
            "python -c \"open('war','w')\"",
            "python -c \"open('war','a')\"",
            "python -c \"open(path,'x')\"",
            "python -c \"open('war','r+')\"",
            "python -c \"open('war','w+')\"",
            "python -c \"open('war','wb')\"",
            "python -c \"open(path, mode='wt')\"",
            "python -c \"open('war', buffering=1, mode='at')\"",
        ] {
            match evaluate_command(write, &ws, &ws, PermissionPreset::FullAccess) {
                CommandVerdict::RequireApproval { risk, .. } => assert_eq!(risk, CommandRisk::Destructive, "{write}"),
                other => panic!("write mode must still be destructive: {write}: {other:?}"),
            }
        }
    }

    #[test]
    fn beta38_powershell_encoded_command_prefixes_are_destructive_but_script_text_is_not_a_flag() {
        let ws = std::env::temp_dir();
        for command in [
            "powershell -e ZQBjAGgAbwA=",
            "powershell.exe -ec ZQBjAGgAbwA=",
            "pwsh -en ZQBjAGgAbwA=",
            "pwsh -enc ZQBjAGgAbwA=",
            "pwsh -encodedcommand:ZQBjAGgAbwA=",
            "/usr/bin/pwsh -e ZQBjAGgAbwA=",
            "powershell -NoProfile -e ZQBjAGgAbwA=",
        ] {
            match evaluate_command(command, &ws, &ws, PermissionPreset::FullAccess) {
                CommandVerdict::RequireApproval { risk, .. } => assert_eq!(risk, CommandRisk::Destructive, "{command}"),
                other => panic!("encoded-command prefix must require approval: {command}: {other:?}"),
            }
        }
        assert_eq!(
            evaluate_command("grep -e pattern notes.txt", &ws, &ws, PermissionPreset::FullAccess),
            CommandVerdict::Allow,
            "unrelated -e flags must not be treated as PowerShell encoding"
        );
        assert!(contains_destructive_pattern("powershell -command \"write-host -e abc\"").is_none());
    }

    #[test]
    fn beta38_posix_ls_slash_flags_and_bare_date_clock_operands_cannot_use_the_read_only_fast_path() {
        let ws = std::env::temp_dir();
        for command in ["ls /s", "ls /d", "ls /b", "ls /q", "ls /w"] {
            assert!(!matches!(evaluate_command(command, &ws, &ws, PermissionPreset::WorkspaceWrite), CommandVerdict::Allow), "{command}");
            assert!(!matches!(evaluate_command(command, &ws, &ws, PermissionPreset::StrictSilent), CommandVerdict::Allow), "{command}");
        }
        assert_eq!(
            evaluate_command("dir /s", &ws, &ws, PermissionPreset::WorkspaceWrite),
            CommandVerdict::Allow,
            "Windows dir /s is a legitimate read-only switch"
        );
        for command in [
            "date 122100002026",
            "/bin/date 010100002026",
            "date -s2026-01-01",
            "date --set=2026-01-01",
        ] {
            match evaluate_command(command, &ws, &ws, PermissionPreset::FullAccess) {
                CommandVerdict::RequireApproval { risk, .. } => assert_eq!(risk, CommandRisk::Destructive, "{command}"),
                other => panic!("date clock-setting syntax must be destructive: {command}: {other:?}"),
            }
        }
        for command in ["date", "date -u", "date -d tomorrow", "date -r notes.txt", "date --date tomorrow"] {
            assert_eq!(
                evaluate_command(command, &ws, &ws, PermissionPreset::ReadOnlySafe),
                CommandVerdict::Allow,
                "non-setting date display should remain read-only: {command}"
            );
        }
    }

    #[tokio::test]
    async fn audit_record_is_awaited_in_order_and_unix_file_is_private() {
        let root = std::env::temp_dir().join(format!("jj-audit-{}", uuid::Uuid::new_v4()));
        let path = root.join("audit.jsonl");
        let gate = ApprovalGate::with_preset(path.clone(), PermissionPreset::WorkspaceWrite);
        #[cfg(unix)]
        {
            std::fs::create_dir_all(&root).unwrap();
            std::fs::write(&path, "").unwrap();
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        }
        gate.record_audit("python script with sensitive body", &root, "approved-once", None).await;
        gate.record_audit("python script finished", &root, "executed", Some(0)).await;
        let raw = std::fs::read_to_string(&path).unwrap();
        let lines: Vec<_> = raw.lines().collect();
        assert_eq!(lines.len(), 2);
        let first: serde_json::Value = serde_json::from_str(lines[0]).unwrap();
        let second: serde_json::Value = serde_json::from_str(lines[1]).unwrap();
        assert_eq!(first["verdict"], "approved-once");
        assert_eq!(second["verdict"], "executed");
        assert_eq!(second["exitCode"], 0);
        assert_eq!(first["command"], "python script with sensitive body");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
        }
        let _ = std::fs::remove_dir_all(root);
    }
}
