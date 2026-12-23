#[cfg(target_os = "android")]
use std::path::Path;
#[cfg(target_os = "android")]
use std::sync::mpsc as std_mpsc;
#[cfg(target_os = "android")]
use std::sync::atomic::{AtomicUsize, Ordering};
#[cfg(target_os = "android")]
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tokio_util::sync::CancellationToken;
#[cfg(not(target_os = "android"))]
use tokio::io::{AsyncRead, AsyncReadExt};

#[derive(Debug, Clone)]
pub struct EmbeddedPythonOutput {
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
}

/// Runs Python 3 code:
/// - On Android: executes inside the embedded in-process RustPython 0.6 VM (Python 3.14 alpha) with
///   host_env stdlib (os/pathlib/filesystem/traceback/ssl), frozen pure-Python stdlib and ctypes,
///   100% compatible with Android SELinux `noexec` sandbox without needing any external binary!
/// - On Desktop (Windows/macOS/Linux): invokes the system `python`/`python3` interpreter cleanly with `CREATE_NO_WINDOW`.
#[cfg(target_os = "android")]
struct EmbeddedPythonJob {
    code: String,
    args: Vec<String>,
    cwd: std::path::PathBuf,
    reply: tokio::sync::oneshot::Sender<EmbeddedPythonOutput>,
}

#[cfg(target_os = "android")]
struct EmbeddedPythonWorker {
    tx: std_mpsc::Sender<EmbeddedPythonJob>,
    // Kept only to keep ownership explicit; dropping it after a timeout detaches
    // the old worker, which exits as soon as its current job returns.
    _handle: std::thread::JoinHandle<()>,
}

#[cfg(target_os = "android")]
static EMBEDDED_PYTHON_WORKER: OnceLock<Mutex<Option<EmbeddedPythonWorker>>> = OnceLock::new();

/// RustPython cannot be safely pre-empted from another thread, so a timed-out
/// job keeps its worker thread until the Python call returns. Cap live workers
/// (one normal + one replacement after a timeout) so repeated infinite loops can
/// never spawn an unbounded number of runaway threads.
#[cfg(target_os = "android")]
const MAX_LIVE_EMBEDDED_PYTHON_WORKERS: usize = 2;

#[cfg(target_os = "android")]
static EMBEDDED_PYTHON_LIVE_WORKERS: AtomicUsize = AtomicUsize::new(0);

#[cfg(target_os = "android")]
struct EmbeddedPythonLiveGuard;

#[cfg(target_os = "android")]
impl Drop for EmbeddedPythonLiveGuard {
    fn drop(&mut self) {
        EMBEDDED_PYTHON_LIVE_WORKERS.fetch_sub(1, Ordering::AcqRel);
    }
}

#[cfg(target_os = "android")]
fn reserve_embedded_python_worker() -> Result<(), String> {
    EMBEDDED_PYTHON_LIVE_WORKERS
        .try_update(Ordering::AcqRel, Ordering::Acquire, |live| {
            (live < MAX_LIVE_EMBEDDED_PYTHON_WORKERS).then_some(live + 1)
        })
        .map(|_| ())
        .map_err(|_| {
            "内置 Python 之前超时的工作线程仍在运行，暂时无法执行新的计算；请稍后重试或重启应用"
                .to_string()
        })
}

#[cfg(target_os = "android")]
fn python_worker_cell() -> &'static Mutex<Option<EmbeddedPythonWorker>> {
    EMBEDDED_PYTHON_WORKER.get_or_init(|| Mutex::new(None))
}

#[cfg(target_os = "android")]
fn reset_python_worker() {
    if let Some(cell) = EMBEDDED_PYTHON_WORKER.get() {
        let mut guard = cell.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        *guard = None;
    }
}

#[cfg(target_os = "android")]
fn spawn_python_worker() -> Result<EmbeddedPythonWorker, String> {
    reserve_embedded_python_worker()?;
    let (tx, rx) = std_mpsc::channel::<EmbeddedPythonJob>();
    let spawn_result = std::thread::Builder::new()
        .name("jj-embedded-python-worker".into())
        .stack_size(8 * 1024 * 1024)
        .spawn(move || {
            let _live_guard = EmbeddedPythonLiveGuard;
            // Build the RustPython VM ONCE on this dedicated thread. Creating a
            // fresh thread + interpreter per run_python call exhausted Android's
            // process-wide bionic TLS keys ("out of TLS keys"), aborting the app
            // after enough tool calls. A persistent worker keeps one VM/thread
            // alive, reuses its frozen stdlib state, and releases it only when
            // the worker is replaced after a timeout or thread failure.
            let interpreter = build_embedded_interpreter();
            while let Ok(job) = rx.recv() {
                let out = run_embedded_python_on(&interpreter, &job.code, &job.args, &job.cwd);
                let _ = job.reply.send(out);
            }
        });
    let handle = match spawn_result {
        Ok(handle) => handle,
        Err(error) => {
            EMBEDDED_PYTHON_LIVE_WORKERS.fetch_sub(1, Ordering::AcqRel);
            return Err(format!("无法启动内置 Python 工作线程：{error}"));
        }
    };
    Ok(EmbeddedPythonWorker { tx, _handle: handle })
}

/// Runs Python 3 code on Android in a single persistent embedded RustPython worker.
/// Tool calls are serialized on that worker; the VM/heap/TLS state is never rebuilt
/// per call. If a call exceeds its timeout the whole worker is discarded (the old
/// thread exits after its current job returns) and the next call starts a fresh one.
#[cfg(target_os = "android")]
pub async fn run_embedded_python(
    code: String,
    args: Vec<String>,
    cwd: std::path::PathBuf,
    timeout_secs: u64,
    cancel: Option<&CancellationToken>,
) -> Result<EmbeddedPythonOutput, String> {
    if cancel.is_some_and(CancellationToken::is_cancelled) {
        return Err("Python 执行已取消".into());
    }
    let (reply, reply_rx) = tokio::sync::oneshot::channel();
    let mut pending = Some(EmbeddedPythonJob { code, args, cwd, reply });
    let mut send_attempts = 0u8;
    loop {
        let tx = {
            let cell = python_worker_cell();
            let mut guard = cell.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            if guard.is_none() {
                *guard = Some(spawn_python_worker()?);
            }
            guard.as_ref().expect("worker initialized above").tx.clone()
        };
        match tx.send(pending.take().expect("pending job")) {
            Ok(()) => break,
            Err(err) => {
                pending = Some(err.0);
                reset_python_worker();
                send_attempts += 1;
                if send_attempts >= 2 {
                    return Err("内置 Python 工作线程已退出".into());
                }
            }
        }
    }
    let deadline = Duration::from_secs(timeout_secs.clamp(2, 60));
    let wait = tokio::time::timeout(deadline, reply_rx);
    let result = match cancel {
        Some(token) => tokio::select! {
            _ = token.cancelled() => {
                // Stopping the wait must not allow another job onto this wedged
                // worker. RustPython itself is cooperative-only: a runaway
                // script may keep its accounted worker thread until it returns.
                reset_python_worker();
                return Err("Python 执行已取消".into());
            }
            result = wait => result,
        },
        None => wait.await,
    };
    match result {
        Ok(Ok(out)) => Ok(out),
        Ok(Err(_)) => {
            reset_python_worker();
            Err("内置 Python 工作线程异常退出".into())
        }
        Err(_) => {
            // Poison this worker: a wedged VM cannot be safely pre-empted in-process.
            reset_python_worker();
            Err(format!("内置 Python 执行超时（超过 {timeout_secs} 秒）"))
        }
    }
}

#[cfg(not(target_os = "android"))]
pub async fn run_embedded_python(
    code: String,
    args: Vec<String>,
    cwd: std::path::PathBuf,
    timeout_secs: u64,
    cancel: Option<&CancellationToken>,
) -> Result<EmbeddedPythonOutput, String> {
    if cancel.is_some_and(CancellationToken::is_cancelled) {
        return Err("Python 执行已取消".into());
    }
    async fn read_capped<R: AsyncRead + Unpin>(reader: &mut R) -> std::io::Result<(Vec<u8>, bool)> {
        const LIMIT: usize = 1024 * 1024;
        let mut data = Vec::new();
        let mut truncated = false;
        let mut chunk = [0u8; 8192];
        loop {
            let read = reader.read(&mut chunk).await?;
            if read == 0 { break; }
            if data.len() < LIMIT {
                let take = (LIMIT - data.len()).min(read);
                data.extend_from_slice(&chunk[..take]);
                if take < read { truncated = true; }
            } else {
                truncated = true;
            }
        }
        Ok((data, truncated))
    }
    let candidates: &[&str] = if cfg!(target_os = "windows") {
        &["python", "py", "python3"]
    } else {
        &["python3", "python"]
    };

    let mut last_err = String::from("未检测到系统 Python 解释器");
    for bin in candidates {
        let mut cmd = tokio::process::Command::new(bin);
        cmd.arg("-c").arg(&code);
        for a in args.iter().skip(1) {
            cmd.arg(a);
        }
        if cwd.is_dir() {
            cmd.current_dir(&cwd);
        }
        cmd.kill_on_drop(true);
        cmd.stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped());
        #[cfg(target_os = "windows")]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let spawned = cmd.spawn();
        match spawned {
            Ok(mut child) => {
                let mut stdout = child.stdout.take().expect("piped stdout");
                let mut stderr = child.stderr.take().expect("piped stderr");
                let wait = {
                    let collect = async {
                        let (out, err, status) = tokio::join!(
                            read_capped(&mut stdout),
                            read_capped(&mut stderr),
                            child.wait(),
                        );
                        (out, err, status)
                    };
                    let timed = tokio::time::timeout(Duration::from_secs(timeout_secs.clamp(2, 60)), collect);
                    match cancel {
                        Some(token) => tokio::select! {
                            _ = token.cancelled() => None,
                            result = timed => Some(result),
                        },
                        None => Some(timed.await),
                    }
                };
                let Some(result) = wait else {
                    let _ = child.kill().await;
                    let _ = child.wait().await;
                    return Err("Python 执行已取消".into());
                };
                let Ok((out, err, status)) = result else {
                    let _ = child.kill().await;
                    let _ = child.wait().await;
                    return Err(format!("Python 执行超时（超过 {timeout_secs} 秒）"));
                };
                let (stdout, stdout_truncated) = out.map_err(|e| format!("读取 Python 输出失败：{e}"))?;
                let (stderr, stderr_truncated) = err.map_err(|e| format!("读取 Python 错误输出失败：{e}"))?;
                let mut stdout = String::from_utf8_lossy(&stdout).into_owned();
                let mut stderr = String::from_utf8_lossy(&stderr).into_owned();
                if stdout_truncated { stdout.push_str("\n[输出超过 1 MiB，已截断]"); }
                if stderr_truncated { stderr.push_str("\n[错误输出超过 1 MiB，已截断]"); }
                let status = status.map_err(|e| format!("等待 Python 退出失败：{e}"))?;
                return Ok(EmbeddedPythonOutput {
                    exit_code: status.code().unwrap_or(-1),
                    stdout,
                    stderr,
                });
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                last_err = format!("未找到 `{bin}`");
                continue;
            }
            Err(e) => return Err(format!("Python 启动失败：{e}")),
        }
    }
    Err(last_err)
}

#[cfg(target_os = "android")]
fn build_embedded_interpreter() -> rustpython_vm::Interpreter {
    use rustpython_vm as vm;

    install_rustpython_ssl_provider();
    let builder = vm::Interpreter::builder(vm::Settings::default());
    let defs = rustpython_stdlib::stdlib_module_defs(&builder.ctx);
    builder
        .add_native_modules(&defs)
        .add_frozen_modules(rustpython_pylib::FROZEN_STDLIB)
        .build()
}

/// RustPython's `ssl-rustls` feature deliberately leaves the crypto provider
/// to its embedder (`rustls/custom-provider`). The rest of the app already
/// links rustls' ring backend, so install it once before the VM can import ssl.
#[cfg(target_os = "android")]
fn install_rustpython_ssl_provider() {
    use std::sync::Once;

    static PROVIDER: Once = Once::new();
    PROVIDER.call_once(|| {
        use rustls::crypto::ring;

        let ext = rustpython_host_env::ssl::CryptoExt {
            all_cipher_suites: Some(ring::ALL_CIPHER_SUITES),
            default_cipher_suites: Some(ring::DEFAULT_CIPHER_SUITES),
            all_kx_groups: Some(ring::ALL_KX_GROUPS),
            any_supported_key: Some(ring::sign::any_supported_type),
            ticketer: ring::Ticketer::new,
        };
        let _ = rustpython_host_env::ssl::CryptoExt::set_provider(ring::default_provider(), ext);
    });
}

#[cfg(target_os = "android")]
fn run_embedded_python_on(
    interp: &rustpython_vm::Interpreter,
    code: &str,
    args: &[String],
    cwd: &Path,
) -> EmbeddedPythonOutput {
    use rustpython_vm as vm;

    let args_list: Vec<String> = if args.is_empty() {
        vec!["<embedded>".into()]
    } else {
        args.to_vec()
    };
    let args_json = serde_json::to_string(&args_list).unwrap_or_else(|_| "[\"<embedded>\"]".into());
    let code_owned = code.to_string();
    let cwd_string = cwd.to_string_lossy().into_owned();

    interp.enter(|vm| {
        let scope = vm.new_scope_with_builtins();
        let _ = scope.globals.set_item("__jj_code__", vm.ctx.new_str(code_owned).into(), vm);
        let _ = scope.globals.set_item("__jj_args_json__", vm.ctx.new_str(args_json).into(), vm);
        let _ = scope.globals.set_item("__jj_cwd__", vm.ctx.new_str(cwd_string).into(), vm);

        let harness = r#"
import io, json, os, sys, traceback

__jj_exit__ = 0
class __JjBoundedBytesIO(io.BytesIO):
    __jj_limit__ = 1048576
    def write(self, __b):
        if self.tell() + len(__b) > self.__jj_limit__:
            raise MemoryError("Python 输出超过 1 MiB 安全上限，本次写入已中止")
        return super().write(__b)
__jj_out_raw__ = __JjBoundedBytesIO()
__jj_err_raw__ = __JjBoundedBytesIO()
__jj_out__ = io.TextIOWrapper(
    __jj_out_raw__, encoding="utf-8", errors="replace", newline="\n", write_through=True
)
__jj_err__ = io.TextIOWrapper(
    __jj_err_raw__, encoding="utf-8", errors="replace", newline="\n", write_through=True
)
__jj_old_out__, __jj_old_err__, __jj_old_in__ = sys.stdout, sys.stderr, sys.stdin
__jj_old_argv__ = list(sys.argv)
__jj_old_path__ = list(sys.path)
__jj_old_modules__ = set(sys.modules)
try:
    __jj_old_cwd__ = os.getcwd()
except OSError:
    __jj_old_cwd__ = None
# The interpreter is a long-lived worker inside the app process. Refuse the few
# os calls that could terminate the whole app by accident; ordinary file and
# process-inspection APIs remain available.
def __jj_forbidden_process_action__(*_args, **_kwargs):
    raise PermissionError("Android 内置 Python 不允许终止或向进程发送信号")
for __jj_name__ in ("_exit", "abort", "kill", "killpg"):
    try:
        if hasattr(os, __jj_name__):
            setattr(os, __jj_name__, __jj_forbidden_process_action__)
    except Exception:
        pass
try:
    import posix as __jj_posix__
    for __jj_name__ in ("_exit", "abort", "kill", "killpg"):
        if hasattr(__jj_posix__, __jj_name__):
            setattr(__jj_posix__, __jj_name__, __jj_forbidden_process_action__)
except Exception:
    pass
try:
    import signal as __jj_signal__
    for __jj_name__ in ("raise_signal", "pthread_kill", "alarm"):
        if hasattr(__jj_signal__, __jj_name__):
            setattr(__jj_signal__, __jj_name__, __jj_forbidden_process_action__)
except Exception:
    pass

__jj_ready__ = True
if __jj_cwd__:
    try:
        os.chdir(__jj_cwd__)
        # Canonicalize Android's /data/user/0 -> /data/data alias so cwd,
        # sys.path[0] and HOME compare equal for pathlib users.
        __jj_cwd__ = os.getcwd()
    except OSError as _cwd_error:
        __jj_ready__ = False
        __jj_exit__ = 2
        __jj_err__.write("无法进入工作目录 " + repr(__jj_cwd__) + ": " + str(_cwd_error) + "\n")

try:
    sys.stdout = __jj_out__
    sys.stderr = __jj_err__
    sys.stdin = io.StringIO("")
    sys.argv = json.loads(__jj_args_json__)
    if not getattr(sys, "executable", ""):
        sys.executable = "<embedded-rustpython>"
    if __jj_cwd__:
        sys.path.insert(0, __jj_cwd__)
    if __jj_ready__:
        __jj_argv0__ = sys.argv[0] if sys.argv else "<run_python>"
        __jj_file__ = (
            os.path.abspath(__jj_argv0__)
            if __jj_argv0__ and not __jj_argv0__.startswith("<")
            else "<run_python>"
        )
        __jj_ns__ = {
            "__name__": "__main__",
            "__file__": __jj_file__,
            "__package__": None,
            "__spec__": None,
        }
        try:
            exec(compile(__jj_code__, "<run_python>", "exec"), __jj_ns__, __jj_ns__)
        except SystemExit as _e:
            if isinstance(_e.code, int):
                __jj_exit__ = _e.code
            elif _e.code is not None:
                __jj_err__.write(str(_e.code) + "\n")
                __jj_exit__ = 1
        except BaseException as _e:
            __jj_exit__ = 1
            try:
                traceback.print_exc(file=__jj_err__)
            except BaseException:
                __jj_err__.write(type(_e).__name__ + ": " + str(_e) + "\n")
except BaseException as _e:
    __jj_exit__ = 1
    try:
        __jj_err__.write(type(_e).__name__ + ": " + str(_e) + "\n")
    except BaseException:
        pass
finally:
    try:
        __jj_out__.flush()
        __jj_err__.flush()
    except BaseException:
        pass
    sys.stdout, sys.stderr, sys.stdin = __jj_old_out__, __jj_old_err__, __jj_old_in__
    sys.argv = __jj_old_argv__
    try:
        sys.path[:] = __jj_old_path__
    except BaseException:
        pass
    try:
        for __jj_module_name__ in list(sys.modules):
            if __jj_module_name__ not in __jj_old_modules__:
                del sys.modules[__jj_module_name__]
    except BaseException:
        pass
    if __jj_old_cwd__:
        try:
            os.chdir(__jj_old_cwd__)
        except OSError:
            pass
__jj_stdout_val__ = __jj_out_raw__.getvalue().decode("utf-8", "replace")
__jj_stderr_val__ = __jj_err_raw__.getvalue().decode("utf-8", "replace")
"#;

        let compile_res = vm.compile(harness, vm::compiler::Mode::Exec, "<jj_harness>");
        match compile_res {
            Ok(code_obj) => {
                if let Err(exc) = vm.run_code_obj(code_obj, scope.clone()) {
                    let mut err_buf = String::new();
                    let _ = vm.write_exception(&mut err_buf, &exc);
                    return EmbeddedPythonOutput {
                        exit_code: 1,
                        stdout: String::new(),
                        stderr: err_buf,
                    };
                }
            }
            Err(err) => {
                return EmbeddedPythonOutput {
                    exit_code: 1,
                    stdout: String::new(),
                    stderr: format!("Harness compile error: {err}"),
                };
            }
        }

        let get_str = |name: &str| -> String {
            scope
                .globals
                .get_item(name, vm)
                .ok()
                .and_then(|o| o.str(vm).ok())
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_default()
        };
        let exit_code = scope
            .globals
            .get_item("__jj_exit__", vm)
            .ok()
            .and_then(|o| o.try_into_value::<i32>(vm).ok())
            .unwrap_or(0);

        EmbeddedPythonOutput {
            exit_code,
            stdout: get_str("__jj_stdout_val__"),
            stderr: get_str("__jj_stderr_val__"),
        }
    })
}

/// Parses common shell invocations like `python -c "..."`, `python3 -c '...'`,
/// `python --version`, `python script.py [args...]`, or `python3 << 'EOF'\n...\nEOF`.
pub enum ParsedPythonCommand {
    Version,
    InlineCode { code: String, args: Vec<String> },
    ScriptFile { path: String, args: Vec<String> },
}

pub fn try_parse_python_shell_command(command: &str) -> Option<ParsedPythonCommand> {
    let trimmed = command.trim();
    if let Some((first_line, rest)) = trimmed.split_once('\n') {
        let fl = first_line.trim();
        let is_py = fl.starts_with("python3 ")
            || fl.starts_with("python ")
            || fl.starts_with("py ");
        if is_py && fl.contains("<<") {
            let marker = fl
                .split("<<")
                .nth(1)?
                .trim()
                .trim_matches('\'')
                .trim_matches('"')
                .trim();
            if !marker.is_empty() {
                let mut body_lines = Vec::new();
                for line in rest.lines() {
                    if line.trim() == marker {
                        break;
                    }
                    body_lines.push(line);
                }
                return Some(ParsedPythonCommand::InlineCode {
                    code: body_lines.join("\n"),
                    args: vec!["<stdin>".into()],
                });
            }
        }
    }

    let tokens = shell_split_basic(trimmed);
    let head = tokens.first()?.as_str();
    if !matches!(head, "python" | "python3" | "py" | "python.exe" | "python3.exe") {
        return None;
    }
    if tokens.len() == 1 {
        return Some(ParsedPythonCommand::Version);
    }
    let second = tokens[1].as_str();
    if matches!(second, "--version" | "-V") {
        return Some(ParsedPythonCommand::Version);
    }
    if second == "-c" && tokens.len() >= 3 {
        let code = tokens[2].clone();
        let mut args = vec!["-c".to_string()];
        if tokens.len() > 3 {
            args.extend(tokens[3..].iter().cloned());
        }
        return Some(ParsedPythonCommand::InlineCode { code, args });
    }
    if !second.starts_with('-') {
        return Some(ParsedPythonCommand::ScriptFile {
            path: second.to_string(),
            args: tokens[1..].to_vec(),
        });
    }
    None
}

fn shell_split_basic(input: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut quote: Option<char> = None;
    let mut chars = input.chars().peekable();
    while let Some(c) = chars.next() {
        match quote {
            Some(q) => {
                if c == q {
                    quote = None;
                } else if c == '\\' && q == '"' {
                    if let Some(next) = chars.next() {
                        match next {
                            'n' => cur.push('\n'),
                            't' => cur.push('\t'),
                            '"' => cur.push('"'),
                            '\\' => cur.push('\\'),
                            other => {
                                cur.push('\\');
                                cur.push(other);
                            }
                        }
                    }
                } else {
                    cur.push(c);
                }
            }
            None => {
                if c == '\'' || c == '"' {
                    quote = Some(c);
                } else if c.is_whitespace() {
                    if !cur.is_empty() {
                        out.push(std::mem::take(&mut cur));
                    }
                } else {
                    cur.push(c);
                }
            }
        }
    }
    if !cur.is_empty() {
        out.push(cur);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn python_runner_executes_math_and_json_stdlib() {
        let code = r#"
import math, json, statistics
vals = [1, 2, 3, 4, 5]
print(json.dumps({"sqrt2": round(math.sqrt(2), 4), "mean": statistics.mean(vals)}))
"#;
        let out = run_embedded_python(
            code.into(),
            vec![],
            std::env::temp_dir(),
            15,
            None,
        )
        .await
        .expect("python runner should succeed");
        assert_eq!(out.exit_code, 0, "stderr: {}", out.stderr);
        assert!(out.stdout.contains("1.4142"));
        assert!(out.stdout.contains("\"mean\": 3"));
    }

    #[tokio::test]
    async fn python_runner_cancellation_rejects_before_spawn_and_kills_mid_run() {
        let pre_cancelled = CancellationToken::new();
        pre_cancelled.cancel();
        let error = run_embedded_python(
            "print('must not run')".into(),
            vec![],
            std::env::temp_dir(),
            15,
            Some(&pre_cancelled),
        )
        .await
        .expect_err("pre-cancelled python must not execute");
        assert_eq!(error, "Python 执行已取消");

        let later = CancellationToken::new();
        let canceller = later.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(150)).await;
            canceller.cancel();
        });
        let start = std::time::Instant::now();
        let error = run_embedded_python(
            "import time\ntime.sleep(10)\nprint('must not finish')".into(),
            vec![],
            std::env::temp_dir(),
            15,
            Some(&later),
        )
        .await
        .expect_err("cancelled python must not finish normally");
        assert_eq!(error, "Python 执行已取消");
        assert!(start.elapsed() < Duration::from_secs(4));
    }

    #[test]
    fn parses_python_cli_variants() {
        match try_parse_python_shell_command("python3 -c \"print(1+2)\"") {
            Some(ParsedPythonCommand::InlineCode { code, .. }) => assert_eq!(code, "print(1+2)"),
            _ => panic!("expected inline code"),
        }
        assert!(matches!(
            try_parse_python_shell_command("python --version"),
            Some(ParsedPythonCommand::Version)
        ));
    }
}
