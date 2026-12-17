//! Local code and command execution tools (prefetch-guarded and approval gated).

use super::approval::require_tool_approval;
use super::{DispatchOutput, StudyToolContext, ToolError};
use crate::args::req_str;
use crate::embedded_python;
use serde_json::Value;
use std::path::PathBuf;

pub(super) async fn run_python(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    if ctx.prefetch {
        return Err(ToolError::ExecutionFailed(
            "PREFETCH_BLOCKED: 预取回合不执行 Python 代码，请在正式回合调用。".into(),
        ));
    }
    let code = req_str(args, "code")?;
    let timeout_secs = args
        .get("timeoutSecs")
        .and_then(|v| v.as_u64())
        .unwrap_or(20)
        .clamp(2, 60);
    // host_env gives the embedded interpreter filesystem, network and
    // subprocess capabilities. The approver must see the complete script, not
    // just a prefix that a prompt-injected model could make look harmless.
    require_tool_approval(
        ctx,
        &format!("python -c {code}"),
        &ctx.workspace_root,
    )
    .await?;
    let _ = std::fs::create_dir_all(&ctx.workspace_root);
    let out = embedded_python::run_embedded_python(
        code,
        vec!["<run_python>".into()],
        ctx.workspace_root.clone(),
        timeout_secs,
    )
    .await
    .map_err(ToolError::ExecutionFailed)?;
    let mut rendered = format!(
        "exit_code: {}\nruntime: embedded-python-3.14 (RustPython 0.6.0)\ncwd: {}\n",
        out.exit_code,
        ctx.workspace_root.display()
    );
    if !out.stdout.trim().is_empty() {
        let s: String = out.stdout.chars().take(14_000).collect();
        rendered.push_str("\n--- stdout ---\n");
        rendered.push_str(&s);
    }
    if !out.stderr.trim().is_empty() {
        let e: String = out.stderr.chars().take(4_000).collect();
        rendered.push_str("\n--- stderr ---\n");
        rendered.push_str(&e);
    }
    if out.stdout.trim().is_empty() && out.stderr.trim().is_empty() {
        rendered.push_str("\n(无输出)");
    }
    Ok(DispatchOutput::step(rendered, None))
}

pub(super) async fn run_command(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    if ctx.prefetch {
        return Err(ToolError::ExecutionFailed(
            "PREFETCH_BLOCKED: 预取回合不执行本地命令，请在正式回合调用。".into(),
        ));
    }
    let command = req_str(args, "command")?;
    let timeout_secs = args
        .get("timeoutSecs")
        .and_then(|v| v.as_u64())
        .unwrap_or(25)
        .clamp(5, 60);
    let cwd = args
        .get("cwd")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| ctx.workspace_root.clone());
    let _ = std::fs::create_dir_all(&ctx.workspace_root);

    require_tool_approval(ctx, &command, &cwd).await?;

    // On Android (where system python does not exist and SELinux blocks execve from data dir),
    // transparently execute python/python3 commands in our embedded in-process Python 3 VM!
    if cfg!(target_os = "android") {
        if let Some(parsed_py) = embedded_python::try_parse_python_shell_command(&command) {
            let py_out = match parsed_py {
                embedded_python::ParsedPythonCommand::Version => Ok(
                    embedded_python::EmbeddedPythonOutput {
                        exit_code: 0,
                        stdout: "Python 3.14.0 (JingJing Embedded RustPython 0.6.0)\n".into(),
                        stderr: String::new(),
                    },
                ),
                embedded_python::ParsedPythonCommand::InlineCode { code, args } => {
                    embedded_python::run_embedded_python(code, args, cwd.clone(), timeout_secs).await
                }
                embedded_python::ParsedPythonCommand::ScriptFile { path, args } => {
                    let full_path = if PathBuf::from(&path).is_absolute() {
                        PathBuf::from(&path)
                    } else {
                        cwd.join(&path)
                    };
                    match std::fs::read_to_string(&full_path) {
                        Ok(code) => {
                            embedded_python::run_embedded_python(code, args, cwd.clone(), timeout_secs).await
                        }
                        Err(e) => Err(format!("无法读取 Python 脚本 `{}`: {e}", full_path.display())),
                    }
                }
            };
            return match py_out {
                Ok(output) => {
                    ctx.approval_gate
                        .record_audit(&command, &cwd, "executed-embedded-python", Some(output.exit_code));
                    let mut rendered = format!(
                        "exit_code: {}\nruntime: embedded-python-3.14 (RustPython 0.6.0)\ncwd: {}\n",
                        output.exit_code,
                        cwd.display()
                    );
                    if !output.stdout.trim().is_empty() {
                        let s: String = output.stdout.chars().take(14_000).collect();
                        rendered.push_str("\n--- stdout ---\n");
                        rendered.push_str(&s);
                    }
                    if !output.stderr.trim().is_empty() {
                        let e: String = output.stderr.chars().take(4_000).collect();
                        rendered.push_str("\n--- stderr ---\n");
                        rendered.push_str(&e);
                    }
                    Ok(DispatchOutput::step(rendered, None))
                }
                Err(e) => Err(ToolError::ExecutionFailed(e)),
            };
        }
    }

    // Execute command with strict timeout & output capture
    let mut cmd = if cfg!(target_os = "windows") {
        let mut c = tokio::process::Command::new("powershell.exe");
        c.args(["-NoProfile", "-NonInteractive", "-Command", &command]);
        #[cfg(target_os = "windows")]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            c.creation_flags(CREATE_NO_WINDOW);
        }
        c
    } else {
        let mut c = tokio::process::Command::new("sh");
        c.args(["-c", &command]);
        c
    };
    cmd.current_dir(&cwd);
    cmd.kill_on_drop(true);

    let out_res = tokio::time::timeout(
        std::time::Duration::from_secs(timeout_secs),
        cmd.output(),
    )
    .await;

    match out_res {
        Ok(Ok(output)) => {
            let code = output.status.code().unwrap_or(-1);
            let stdout = String::from_utf8_lossy(&output.stdout).into_owned();
            let stderr = String::from_utf8_lossy(&output.stderr).into_owned();
            ctx.approval_gate
                .record_audit(&command, &cwd, "executed", Some(code));
            let mut rendered = format!("exit_code: {code}\ncwd: {}\n", cwd.display());
            if !stdout.trim().is_empty() {
                let s: String = stdout.chars().take(14_000).collect();
                rendered.push_str("\n--- stdout ---\n");
                rendered.push_str(&s);
            }
            if !stderr.trim().is_empty() {
                let e: String = stderr.chars().take(4_000).collect();
                rendered.push_str("\n--- stderr ---\n");
                rendered.push_str(&e);
            }
            if stdout.trim().is_empty() && stderr.trim().is_empty() {
                rendered.push_str("\n(无标准输出)");
            }
            Ok(DispatchOutput::step(rendered, None))
        }
        Ok(Err(e)) => Err(ToolError::ExecutionFailed(format!("启动进程失败：{e}"))),
        Err(_) => {
            ctx.approval_gate.record_audit(&command, &cwd, "timeout", None);
            Err(ToolError::ExecutionFailed(format!(
                "命令执行超过 {timeout_secs} 秒已自动终止"
            )))
        }
    }
}
