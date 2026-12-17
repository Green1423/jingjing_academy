use kernel_auth::{AuthStartInfo, AuthStatusView, CredentialManager, CustomProviderConfig};
use kernel_export::{
    export_canvas_excalidraw, export_canvas_mermaid, export_canvas_svg, export_mindmap_freemind,
    export_mindmap_xmind, export_slide_deck_pptx_within,
};
use kernel_llm::types::ModelDescriptor;
use kernel_llm::LlmRegistry;
use kernel_runtime::{
    AcademyRuntime, CompactionReport, PinAskResult, PrefetchRecordEvent, RuntimeConfig,
    RuntimeEvent, TelemetryStats, TurnImageInput,
};
use kernel_skills::{find_git_project_root, SkillMetadata, SkillRegistry};
use kernel_speech::{AsrResult, SpeechCacheStats, SpeechConfig, SpeechService, TtsResult};
use kernel_tools::{ApprovalDecision, AskUserAnswer, PermissionPreset, VisualInspectResult};
use kernel_vault::{
    CanvasDocument, MaterialAnnotationFile, MaterialViewPayload, NotebookMeta, NotebookSource,
    VaultStore,
};
use std::path::PathBuf;
use std::sync::Arc;
use tauri::ipc::Channel;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::{mpsc, RwLock};

pub struct AppState {
    pub auth: Arc<CredentialManager>,
    pub llm: Arc<LlmRegistry>,
    pub speech: Arc<SpeechService>,
    pub vault: Arc<VaultStore>,
    pub skills: Arc<RwLock<SkillRegistry>>,
    pub runtime: Arc<AcademyRuntime>,
}

/// Storage ids are path components in the vault (`notebooks/<id>`,
/// `sessions/<session>/cards`, `annotations/<source>`). Reject anything that
/// could escape those directories when it crosses the IPC boundary.
fn validate_storage_id(kind: &str, value: &str) -> Result<(), String> {
    let ok = !value.is_empty()
        && value.len() <= 128
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if ok {
        Ok(())
    } else {
        Err(format!("非法的{kind}标识：{value}"))
    }
}

fn validate_optional_storage_id(kind: &str, value: Option<&str>) -> Result<(), String> {
    if let Some(v) = value {
        validate_storage_id(kind, v)?;
    }
    Ok(())
}

fn validate_document_ids(doc: &CanvasDocument) -> Result<(), String> {
    validate_storage_id("笔记本", &doc.id)?;
    for sess in &doc.sessions {
        validate_storage_id("会话", &sess.id)?;
    }
    for source in &doc.sources {
        validate_storage_id("资料", &source.id)?;
    }
    Ok(())
}

#[tauri::command]
async fn get_auth_status(state: State<'_, AppState>) -> Result<AuthStatusView, String> {
    Ok(state.auth.status().await)
}

#[tauri::command]
async fn set_api_key(
    state: State<'_, AppState>,
    ref_name: String,
    api_key: String,
) -> Result<AuthStatusView, String> {
    if api_key.trim().is_empty() {
        state.auth.clear_api_key(&ref_name).await;
    } else {
        state
            .auth
            .set_api_key(&ref_name, &api_key)
            .await
            .map_err(|e| e.to_string())?;
    }
    state.llm.invalidate_models_cache().await;
    Ok(state.auth.status().await)
}

#[tauri::command]
async fn set_dsh_compat(
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<AuthStatusView, String> {
    state.auth.set_read_dsh_compat(enabled).await;
    state.llm.invalidate_models_cache().await;
    Ok(state.auth.status().await)
}

#[tauri::command]
async fn set_opencode_base_url(
    state: State<'_, AppState>,
    base_url: String,
) -> Result<AuthStatusView, String> {
    state.auth.set_opencode_base_url(base_url).await;
    state.llm.invalidate_models_cache().await;
    Ok(state.auth.status().await)
}

#[tauri::command]
async fn start_deepseek_sign_in(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AuthStartInfo, String> {
    let (info, rx) = state
        .auth
        .start_deepseek_oauth()
        .await
        .map_err(|e| e.to_string())?;
    let _ = app.opener().open_url(&info.authorize_url, None::<&str>);
    let app_handle = app.clone();
    let llm_for_oauth = Arc::clone(&state.llm);
    tokio::spawn(async move {
        match rx.await {
            Ok(Ok(grant)) => {
                llm_for_oauth.invalidate_models_cache().await;
                let label = grant
                    .email
                    .or(grant.display_name)
                    .unwrap_or_else(|| "DeepSeek 账号".into());
                let _ = app_handle.emit(
                    "auth-status-changed",
                    serde_json::json!({
                        "ok": true,
                        "message": format!("DeepSeek 账号登录成功（{label}）")
                    }),
                );
            }
            Ok(Err(e)) => {
                let _ = app_handle.emit(
                    "auth-status-changed",
                    serde_json::json!({
                        "ok": false,
                        "message": format!("DeepSeek 登录未完成：{e}")
                    }),
                );
            }
            Err(_) => {
                let _ = app_handle.emit(
                    "auth-status-changed",
                    serde_json::json!({
                        "ok": false,
                        "message": "登录授权已中止"
                    }),
                );
            }
        }
    });
    Ok(info)
}

#[tauri::command]
async fn cancel_deepseek_sign_in(state: State<'_, AppState>) -> Result<AuthStatusView, String> {
    state.auth.cancel_active_oauth().await;
    Ok(state.auth.status().await)
}

#[tauri::command]
async fn sign_out_deepseek(state: State<'_, AppState>) -> Result<AuthStatusView, String> {
    state.auth.sign_out_deepseek_account().await;
    state.llm.invalidate_models_cache().await;
    Ok(state.auth.status().await)
}

#[tauri::command]
async fn test_provider_connection(
    state: State<'_, AppState>,
    provider: String,
) -> Result<String, String> {
    state
        .llm
        .test_connection(&provider)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn test_web_search(
    state: State<'_, AppState>,
    provider_mode: Option<String>,
) -> Result<String, String> {
    let mode = match provider_mode {
        Some(m) if !m.trim().is_empty() => m,
        _ => state.runtime.get_config().await.web_search_provider,
    };
    let http = kernel_auth::build_http_client(true, Some(std::time::Duration::from_secs(20)));
    kernel_tools::web_search::test_web_search_provider(&http, &state.auth, &mode).await
}

#[tauri::command]
async fn list_models(
    state: State<'_, AppState>,
    force_refresh: Option<bool>,
) -> Result<Vec<ModelDescriptor>, String> {
    Ok(state
        .llm
        .list_all_models(force_refresh.unwrap_or(false))
        .await)
}

#[tauri::command]
async fn probe_provider_models(
    state: State<'_, AppState>,
    protocol: String,
    base_url: String,
    api_key: Option<String>,
    provider_id: Option<String>,
) -> Result<Vec<ModelDescriptor>, String> {
    state
        .llm
        .probe_provider_models(
            &protocol,
            &base_url,
            api_key.as_deref(),
            provider_id.as_deref(),
        )
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_custom_providers(
    state: State<'_, AppState>,
) -> Result<Vec<CustomProviderConfig>, String> {
    Ok(state.auth.list_custom_providers().await)
}

#[tauri::command]
async fn upsert_custom_provider(
    state: State<'_, AppState>,
    config: CustomProviderConfig,
    api_key: Option<String>,
) -> Result<Vec<CustomProviderConfig>, String> {
    let res = state
        .auth
        .upsert_custom_provider(config, api_key)
        .await
        .map_err(|e| e.to_string())?;
    state.llm.invalidate_models_cache().await;
    Ok(res)
}

#[tauri::command]
async fn delete_custom_provider(
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<CustomProviderConfig>, String> {
    let res = state
        .auth
        .delete_custom_provider(&id)
        .await
        .map_err(|e| e.to_string())?;
    state.llm.invalidate_models_cache().await;
    Ok(res)
}

#[tauri::command]
async fn get_runtime_config(state: State<'_, AppState>) -> Result<RuntimeConfig, String> {
    Ok(state.runtime.get_config().await)
}

#[tauri::command]
async fn get_telemetry(state: State<'_, AppState>) -> Result<TelemetryStats, String> {
    Ok(state.runtime.get_telemetry().await)
}

#[tauri::command]
async fn update_runtime_config(
    state: State<'_, AppState>,
    config: RuntimeConfig,
) -> Result<(), String> {
    state.runtime.update_config(config).await;
    Ok(())
}

#[tauri::command]
async fn list_notebooks(state: State<'_, AppState>) -> Result<Vec<NotebookMeta>, String> {
    state.vault.list_notebooks().map_err(|e| e.to_string())
}

#[tauri::command]
async fn load_notebook(
    state: State<'_, AppState>,
    notebook_id: String,
) -> Result<CanvasDocument, String> {
    validate_storage_id("笔记本", &notebook_id)?;
    state
        .runtime
        .switch_notebook(&notebook_id)
        .await
        .map_err(|e| e.to_string())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DeleteNotebookResult {
    notebooks: Vec<NotebookMeta>,
    next_document: Option<CanvasDocument>,
}

#[tauri::command]
async fn create_notebook(
    state: State<'_, AppState>,
    title: String,
) -> Result<CanvasDocument, String> {
    let doc = state
        .vault
        .create_notebook(&title)
        .map_err(|e| e.to_string())?;
    state.runtime.set_document(doc.clone()).await;
    Ok(doc)
}

#[tauri::command]
async fn delete_notebook(
    state: State<'_, AppState>,
    notebook_id: String,
) -> Result<DeleteNotebookResult, String> {
    validate_storage_id("笔记本", &notebook_id)?;
    let (notebooks, next_document) = state
        .runtime
        .delete_notebook(&notebook_id)
        .await
        .map_err(|e| e.to_string())?;
    Ok(DeleteNotebookResult {
        notebooks,
        next_document,
    })
}

#[tauri::command]
async fn save_document(
    state: State<'_, AppState>,
    document: CanvasDocument,
) -> Result<(), String> {
    validate_document_ids(&document)?;
    state.runtime.set_document(document).await;
    Ok(())
}

#[tauri::command]
async fn get_vault_path(state: State<'_, AppState>) -> Result<String, String> {
    Ok(state.vault.root().to_string_lossy().into_owned())
}

#[tauri::command]
async fn list_skills(state: State<'_, AppState>) -> Result<Vec<SkillMetadata>, String> {
    Ok(state.skills.read().await.list())
}

#[tauri::command]
async fn run_agent_turn(
    state: State<'_, AppState>,
    prompt: String,
    is_next_step: bool,
    branch_parent_step: Option<u32>,
    notebook_id: Option<String>,
    session_id: Option<String>,
    assistant_msg_id: Option<String>,
    images: Option<Vec<TurnImageInput>>,
    on_event: Channel<RuntimeEvent>,
) -> Result<(), String> {
    validate_optional_storage_id("笔记本", notebook_id.as_deref())?;
    validate_optional_storage_id("会话", session_id.as_deref())?;
    let (tx, mut rx) = mpsc::channel::<RuntimeEvent>(64);
    let runtime = Arc::clone(&state.runtime);
    tokio::spawn(async move {
        runtime
            .run_turn(
                prompt,
                is_next_step,
                branch_parent_step,
                notebook_id,
                session_id,
                assistant_msg_id,
                images,
                tx,
            )
            .await;
    });
    while let Some(ev) = rx.recv().await {
        if on_event.send(ev).is_err() {
            break;
        }
    }
    Ok(())
}

  #[tauri::command]
async fn prefetch_next_step(
    state: State<'_, AppState>,
    app: AppHandle,
    prompt: String,
    notebook_id: Option<String>,
    session_id: Option<String>,
) -> Result<(), String> {
    validate_optional_storage_id("笔记本", notebook_id.as_deref())?;
    validate_optional_storage_id("会话", session_id.as_deref())?;
    let (record_tx, mut record_rx) = mpsc::unbounded_channel::<PrefetchRecordEvent>();
    state.runtime.set_prefetch_observer(Some(record_tx)).await;
    let event_app = app.clone();
    tauri::async_runtime::spawn(async move {
        while let Some(update) = record_rx.recv().await {
            let _ = event_app.emit("prefetch-record", update);
        }
    });
    state.runtime
        .prefetch_next_step(prompt, notebook_id, session_id)
        .await
}

  #[tauri::command]
  async fn run_concierge_turn(
    state: State<'_, AppState>,
    prompt: String,
    notebook_id: Option<String>,
    concierge_session_id: Option<String>,
    is_system: Option<bool>,
    assistant_msg_id: Option<String>,
    images: Option<Vec<TurnImageInput>>,
    on_event: Channel<RuntimeEvent>,
) -> Result<(), String> {
    validate_optional_storage_id("笔记本", notebook_id.as_deref())?;
    validate_optional_storage_id("会话", concierge_session_id.as_deref())?;
    let (tx, mut rx) = mpsc::channel::<RuntimeEvent>(64);
    let runtime = Arc::clone(&state.runtime);
    tokio::spawn(async move {
        runtime
            .run_concierge_turn(
                prompt,
                notebook_id,
                concierge_session_id,
                is_system.unwrap_or(false),
                assistant_msg_id,
                images,
                tx,
            )
            .await;
    });
    while let Some(ev) = rx.recv().await {
        if on_event.send(ev).is_err() {
            break;
        }
    }
    Ok(())
}

#[tauri::command]
async fn extract_uploaded_file(
    state: State<'_, AppState>,
    file_name: String,
    bytes_base64: String,
) -> Result<String, String> {
    state
        .vault
        .extract_uploaded_base64(&file_name, &bytes_base64)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn cancel_agent_turn(
    state: State<'_, AppState>,
    turn_key: Option<String>,
) -> Result<(), String> {
    state.runtime.cancel_turn(turn_key.as_deref()).await;
    Ok(())
}

#[tauri::command]
async fn reset_conversation(state: State<'_, AppState>) -> Result<(), String> {
    state.runtime.reset_conversation().await;
    Ok(())
}

#[tauri::command]
async fn compact_session(
    state: State<'_, AppState>,
    notebook_id: Option<String>,
    session_id: Option<String>,
) -> Result<CompactionReport, String> {
    validate_optional_storage_id("笔记本", notebook_id.as_deref())?;
    validate_optional_storage_id("会话", session_id.as_deref())?;
    state
        .runtime
        .compact_session(notebook_id.as_deref(), session_id.as_deref())
        .await
}

#[tauri::command]
async fn clear_session_state(
    state: State<'_, AppState>,
    notebook_id: String,
    session_id: String,
) -> Result<(), String> {
    validate_storage_id("笔记本", &notebook_id)?;
    validate_storage_id("会话", &session_id)?;
    state
        .runtime
        .clear_session_state(&notebook_id, &session_id)
        .await;
    Ok(())
}

#[tauri::command]
async fn fork_session_state(
    state: State<'_, AppState>,
    notebook_id: String,
    parent_session_id: String,
    child_session_id: String,
) -> Result<(), String> {
    validate_storage_id("笔记本", &notebook_id)?;
    validate_storage_id("会话", &parent_session_id)?;
    validate_storage_id("会话", &child_session_id)?;
    state
        .runtime
        .fork_session_state(&notebook_id, &parent_session_id, &child_session_id)
        .await
}

#[tauri::command]
async fn ask_region_pin(
    state: State<'_, AppState>,
    x: f64,
    y: f64,
    question: String,
    ask_mode: String,
    selected_text: Option<String>,
    image_base64: Option<String>,
    notebook_id: Option<String>,
    session_id: Option<String>,
) -> Result<PinAskResult, String> {
    validate_optional_storage_id("笔记本", notebook_id.as_deref())?;
    validate_optional_storage_id("会话", session_id.as_deref())?;
    state
        .runtime
        .ask_region_pin(
            x,
            y,
            question,
            ask_mode,
            selected_text,
            image_base64,
            notebook_id,
            session_id,
        )
        .await
}

#[tauri::command]
async fn get_speech_config(state: State<'_, AppState>) -> Result<SpeechConfig, String> {
    Ok(state.speech.get_config().await)
}

#[tauri::command]
async fn update_speech_config(
    state: State<'_, AppState>,
    config: SpeechConfig,
) -> Result<(), String> {
    state.speech.update_config(config).await;
    Ok(())
}

#[tauri::command]
async fn get_speech_cache_stats(state: State<'_, AppState>) -> Result<SpeechCacheStats, String> {
    Ok(state.speech.cache_stats())
}

#[tauri::command]
async fn clear_speech_cache(state: State<'_, AppState>) -> Result<SpeechCacheStats, String> {
    state.speech.clear_cache().map_err(|e| e.to_string())?;
    Ok(state.speech.cache_stats())
}

#[tauri::command]
async fn transcribe_audio(
    state: State<'_, AppState>,
    wav_bytes: Vec<u8>,
) -> Result<AsrResult, String> {
    state
        .speech
        .transcribe_wav(&wav_bytes)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn synthesize_speech(
    state: State<'_, AppState>,
    text: String,
    voice: Option<String>,
) -> Result<TtsResult, String> {
    state
        .speech
        .synthesize_speech(&text, voice.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_permission_preset(
    state: State<'_, AppState>,
    preset: PermissionPreset,
) -> Result<(), String> {
    state.runtime.set_permission_preset(preset).await;
    Ok(())
}

#[tauri::command]
async fn resolve_command_approval(
    state: State<'_, AppState>,
    request_id: String,
    decision: ApprovalDecision,
) -> Result<(), String> {
    state
        .runtime
        .resolve_command_approval(&request_id, decision)
        .await
}

#[tauri::command]
async fn resolve_ask_user(
    state: State<'_, AppState>,
    request_id: String,
    answer: AskUserAnswer,
) -> Result<(), String> {
    state.runtime.resolve_ask_user(&request_id, answer).await
}

#[tauri::command]
async fn resolve_visual_inspect(
    state: State<'_, AppState>,
    request_id: String,
    result: VisualInspectResult,
) -> Result<(), String> {
    state
        .runtime
        .resolve_visual_inspect(&request_id, result)
        .await
}

#[tauri::command]
async fn load_study_material_view(
    state: State<'_, AppState>,
    notebook_id: String,
    source_id: String,
) -> Result<MaterialViewPayload, String> {
    validate_storage_id("笔记本", &notebook_id)?;
    validate_storage_id("资料", &source_id)?;
    state
        .runtime
        .load_study_material_view(&notebook_id, &source_id)
        .await
}

#[tauri::command]
async fn save_study_material_annotations(
    state: State<'_, AppState>,
    notebook_id: String,
    source_id: String,
    annotations: MaterialAnnotationFile,
) -> Result<(), String> {
    validate_storage_id("笔记本", &notebook_id)?;
    validate_storage_id("资料", &source_id)?;
    state
        .runtime
        .save_study_material_annotations(&notebook_id, &source_id, annotations)
        .await
}

#[tauri::command]
async fn delete_study_material(
    state: State<'_, AppState>,
    notebook_id: String,
    source_id: String,
) -> Result<(), String> {
    validate_storage_id("笔记本", &notebook_id)?;
    validate_storage_id("资料", &source_id)?;
    state
        .runtime
        .delete_study_material(&notebook_id, &source_id)
        .await
}

#[tauri::command]
async fn import_study_files(
    state: State<'_, AppState>,
    notebook_id: String,
    paths: Vec<String>,
) -> Result<Vec<NotebookSource>, String> {
    validate_storage_id("笔记本", &notebook_id)?;
    state
        .runtime
        .import_study_files(&notebook_id, paths)
        .await
}

#[tauri::command]
async fn save_uploaded_study_material(
    state: State<'_, AppState>,
    notebook_id: String,
    file_name: String,
    mime_type: Option<String>,
    bytes_base64: String,
) -> Result<NotebookSource, String> {
    validate_storage_id("笔记本", &notebook_id)?;
    state
        .runtime
        .save_uploaded_study_material(&notebook_id, &file_name, mime_type, bytes_base64)
        .await
}

/// Android's save dialog (`ACTION_CREATE_DOCUMENT`) returns a Storage Access
/// Framework `content://` URI instead of a filesystem path. Those bytes cannot
/// be written with `std::fs`; they must go through the fs plugin, which resolves
/// the URI through Android's `ContentResolver` and returns a file descriptor.
fn is_content_uri(output_path: &str) -> bool {
    output_path
        .get(..10)
        .is_some_and(|scheme| scheme.eq_ignore_ascii_case("content://"))
}

/// Hard bounds for untrusted notebook bundles (ZIP v2 or legacy JSON). They are
/// generous for real study notebooks while keeping one crafted file from
/// exhausting memory on desktop or the Android tablet.
const MAX_BUNDLE_BYTES: u64 = 128 * 1024 * 1024;
const MAX_BUNDLE_UNCOMPRESSED_BYTES: u64 = 256 * 1024 * 1024;
const MAX_BUNDLE_ENTRY_BYTES: u64 = 64 * 1024 * 1024;
const MAX_BUNDLE_ENTRIES: usize = 4096;
const MAX_CANVAS_JSON_BYTES: u64 = 16 * 1024 * 1024;

/// Read at most `limit` bytes without trusting a size hint from the input. The
/// buffer starts empty and grows incrementally; reading up to `limit + 1`
/// bytes detects an oversized input without allocating more than that bound.
fn read_bounded<R: std::io::Read>(reader: R, limit: u64, what: &str) -> Result<Vec<u8>, String> {
    use std::io::Read as _;
    let mut buffer = Vec::new();
    reader
        .take(limit.saturating_add(1))
        .read_to_end(&mut buffer)
        .map_err(|e| format!("读取{what}失败：{e}"))?;
    if buffer.len() as u64 > limit {
        return Err(format!(
            "{what}超出大小限制（最大 {} MB），已拒绝导入",
            limit / (1024 * 1024)
        ));
    }
    Ok(buffer)
}

/// Read a user-picked notebook file from a regular filesystem path (desktop,
/// and Android paths that are not document-provider URIs) with a hard size cap.
fn read_bundle_file_bounded(input_path: &str) -> Result<Vec<u8>, String> {
    let path = PathBuf::from(input_path);
    let meta = std::fs::metadata(&path).map_err(|e| format!("无法读取所选文件：{e}"))?;
    if !meta.is_file() {
        return Err("所选笔记本文件不是普通文件".to_string());
    }
    if meta.len() > MAX_BUNDLE_BYTES {
        return Err(format!(
            "笔记本文件过大（最大 {} MB），已拒绝导入",
            MAX_BUNDLE_BYTES / (1024 * 1024)
        ));
    }
    let file = std::fs::File::open(&path).map_err(|e| format!("无法读取所选文件：{e}"))?;
    read_bounded(file, MAX_BUNDLE_BYTES, "笔记本文件")
}

/// Android's open dialog returns a Storage Access Framework `content://` URI
/// (not a filesystem path). Read it through the fs plugin so Android resolves
/// it via `ContentResolver` and returns a read-only file descriptor. The fs
/// plugin is compiled on every platform (on desktop it simply rejects
/// non-`file://` URLs, which are never produced by the desktop open dialog),
/// so the routing code is type-checked in host builds too.
fn read_notebook_content_uri(app: &AppHandle, input_path: &str) -> Result<Vec<u8>, String> {
    use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

    let url =
        tauri::Url::parse(input_path).map_err(|e| format!("导入地址不是有效的 URI：{e}"))?;
    let mut options = OpenOptions::new();
    options.read(true).write(false).create(false).truncate(false);
    let file = app
        .fs()
        .open(FilePath::Url(url), options)
        .map_err(|e| format!("无法打开所选文件（{input_path}）：{e}"))?;
    read_bounded(file, MAX_BUNDLE_BYTES, "笔记本文件")
}

fn read_notebook_input_bytes(app: &AppHandle, input_path: &str) -> Result<Vec<u8>, String> {
    if is_content_uri(input_path) {
        read_notebook_content_uri(app, input_path)
    } else {
        read_bundle_file_bounded(input_path)
    }
}

/// Write export bytes to a regular filesystem path (desktop, and Android paths
/// that are not document-provider URIs).
fn write_export_to_path(output_path: &str, bytes: &[u8]) -> Result<(), String> {
    let path = PathBuf::from(output_path);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("无法创建导出目录 {}：{e}", parent.display()))?;
    }
    std::fs::write(&path, bytes)
        .map_err(|e| format!("无法写入导出文件 {}：{e}", path.display()))?;
    Ok(())
}

#[cfg(target_os = "android")]
fn write_export_to_content_uri(
    app: &AppHandle,
    output_path: &str,
    bytes: &[u8],
) -> Result<(), String> {
    use std::io::Write;
    use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

    let url = tauri::Url::parse(output_path)
        .map_err(|e| format!("导出地址不是有效的 URI：{e}"))?;
    // Android maps write + truncate + no read to ParcelFileDescriptor mode "wt".
    let mut options = OpenOptions::new();
    options.read(false).write(true).truncate(true).create(false);
    let mut file = app
        .fs()
        .open(FilePath::Url(url), options)
        .map_err(|e| format!("无法打开导出文件（{output_path}）：{e}"))?;
    file.write_all(bytes)
        .map_err(|e| format!("写入导出文件失败（{output_path}）：{e}"))?;
    file.flush()
        .map_err(|e| format!("写入导出文件失败（{output_path}）：{e}"))?;
    Ok(())
}

#[cfg(not(target_os = "android"))]
fn write_export_to_content_uri(
    _app: &AppHandle,
    output_path: &str,
    _bytes: &[u8],
) -> Result<(), String> {
    Err(format!(
        "当前平台不支持通过 content:// 地址导出：{output_path}"
    ))
}

/// Persist export bytes to wherever the save dialog sent the user.
fn write_export_bytes(app: &AppHandle, output_path: &str, bytes: &[u8]) -> Result<(), String> {
    if is_content_uri(output_path) {
        write_export_to_content_uri(app, output_path, bytes)
    } else {
        write_export_to_path(output_path, bytes)
    }
}

#[tauri::command]
async fn export_artifact(
    app: AppHandle,
    state: State<'_, AppState>,
    format: String,
    output_path: String,
) -> Result<String, String> {
    let doc = state.runtime.get_document().await;

    match format.as_str() {
        "pptx" => {
            // Slide image `src` values may come from imported notebooks, so local
            // files are embedded only when they canonicalize inside this
            // notebook's workspace (inline data: URLs keep working).
            let workspace = state.vault.confined_notebook_workspace(&doc.id);
            let bytes = export_slide_deck_pptx_within(&doc.slide_deck, workspace.as_deref())
                .map_err(|e| e.to_string())?;
            write_export_bytes(&app, &output_path, &bytes)?;
        }
        "xmind" => {
            let bytes = export_mindmap_xmind(&doc.mindmap).map_err(|e| e.to_string())?;
            write_export_bytes(&app, &output_path, &bytes)?;
        }
        "mm" => {
            let xml = export_mindmap_freemind(&doc.mindmap);
            write_export_bytes(&app, &output_path, xml.as_bytes())?;
        }
        "excalidraw" => {
            let json_str = export_canvas_excalidraw(&doc).map_err(|e| e.to_string())?;
            write_export_bytes(&app, &output_path, json_str.as_bytes())?;
        }
        "svg" => {
            let svg = export_canvas_svg(&doc);
            write_export_bytes(&app, &output_path, svg.as_bytes())?;
        }
        "mmd" | "mermaid" => {
            let mmd = export_canvas_mermaid(&doc);
            write_export_bytes(&app, &output_path, mmd.as_bytes())?;
        }
        other => return Err(format!("Unsupported export format: {other}")),
    }

    Ok(output_path)
}

const NOTEBOOK_BUNDLE_FORMAT: &str = "jingjing-academy-notebook";
const NOTEBOOK_BUNDLE_VERSION: u32 = 2;

/// Sanitize a single archive path segment derived from user/AI-controlled ids.
/// Never allows separators, control characters, or dot-only traversal segments.
fn safe_archive_segment(raw: &str, fallback: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_control()
                || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\0')
            {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.to_string()
    }
}

fn normalized_bundle_entry(raw: &str) -> Option<PathBuf> {
    let cleaned = raw.replace('\\', "/");
    let mut out = PathBuf::new();
    for component in std::path::Path::new(&cleaned).components() {
        match component {
            std::path::Component::Normal(part) => out.push(part),
            _ => return None,
        }
    }
    if out.as_os_str().is_empty() {
        None
    } else {
        Some(out)
    }
}

fn collect_workspace_files(
    root: &std::path::Path,
    dir: &std::path::Path,
    out: &mut Vec<(PathBuf, PathBuf)>,
) -> Result<(), String> {
    let mut entries: Vec<_> = std::fs::read_dir(dir)
        .map_err(|e| format!("无法读取笔记本文件目录：{e}"))?
        .filter_map(Result::ok)
        .collect();
    entries.sort_by_key(|entry| entry.file_name());
    for entry in entries {
        let path = entry.path();
        let Ok(rel) = path.strip_prefix(root) else {
            continue;
        };
        // Do not follow symlinks/junctions out of the workspace when collecting
        // files for a portable export; only real files/directories are included.
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        if file_type.is_dir() {
            collect_workspace_files(root, &path, out)?;
        } else if file_type.is_file() && rel != std::path::Path::new("canvas.json") {
            out.push((rel.to_path_buf(), path));
        }
    }
    Ok(())
}

/// Makes an export self-contained using only files inside the notebook
/// workspace. Source paths are rewritten relative to the workspace (so the
/// export never carries absolute host paths); paths that do not canonicalize
/// inside the workspace are dropped (`file_path = None`).
fn build_portable_export(
    document: &CanvasDocument,
    vault: &VaultStore,
) -> Result<(CanvasDocument, Vec<(PathBuf, PathBuf)>), String> {
    validate_document_ids(document)?;
    let mut doc = document.clone();
    doc.migrate_legacy_exam_papers();
    let notebook_dir = vault.notebook_workspace_dir(&doc.id);
    let workspace = notebook_dir.canonicalize().ok();
    let mut files: Vec<(PathBuf, PathBuf)> = Vec::new();
    if let Some(workspace) = workspace.as_deref() {
        collect_workspace_files(workspace, workspace, &mut files)?;
    }

    for source in &mut doc.sources {
        let Some(raw_path) = source.file_path.clone() else {
            continue;
        };
        let Some(resolved) = vault.confine_notebook_file(&doc.id, &raw_path) else {
            // Absolute host paths, traversal, symlink escapes and missing files
            // must not be embedded or leaked into the portable JSON.
            source.file_path = None;
            continue;
        };
        let Some(workspace) = workspace.as_deref() else {
            source.file_path = None;
            continue;
        };
        let Ok(relative) = resolved.strip_prefix(workspace) else {
            source.file_path = None;
            continue;
        };
        let Some(clean) = normalized_bundle_entry(&relative.to_string_lossy()) else {
            source.file_path = None;
            continue;
        };
        if clean == std::path::Path::new("canvas.json") {
            source.file_path = None;
            continue;
        }
        source.file_path = Some(clean.to_string_lossy().replace('\\', "/"));
    }
    Ok((doc, files))
}

fn notebook_export_bundle(
    document: &CanvasDocument,
    vault: &VaultStore,
) -> Result<Vec<u8>, String> {
    let (doc, files) = build_portable_export(document, vault)?;
    let mut markdown_notes: Vec<(String, String)> = Vec::new();
    let mut seen_note_ids: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut seen_note_paths: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut push_note = |session_id: &str,
                         note: &kernel_vault::MarkdownNote,
                         target: &mut Vec<(String, String)>| {
        if !seen_note_ids.insert(note.id.clone()) {
            return;
        }
        let safe_note_id = safe_archive_segment(&note.id, "note");
        let safe_name = safe_archive_segment(&note.file_name, "note");
        let file_name = if safe_name.to_lowercase().ends_with(".md") {
            safe_name
        } else {
            format!("{safe_name}.md")
        };
        let safe_session = safe_archive_segment(session_id, "session");
        let base = format!("markdown/{safe_session}/{file_name}");
        let mut path = base.clone();
        let mut suffix = 0u32;
        while !seen_note_paths.insert(path.clone()) {
            suffix += 1;
            path = format!("markdown/{safe_session}/{safe_note_id}-{suffix}-{file_name}");
        }
        target.push((path, note.markdown.clone()));
    };
    for sess in &doc.sessions {
        if let Some(stage_data) = &sess.stage_data {
            for note in &stage_data.notes {
                push_note(&sess.id, note, &mut markdown_notes);
            }
        }
    }
    for note in &doc.notes {
        push_note(
            doc.active_session_id.as_deref().unwrap_or("notebook"),
            note,
            &mut markdown_notes,
        );
    }
    let manifest = serde_json::json!({
        "format": NOTEBOOK_BUNDLE_FORMAT,
        "version": NOTEBOOK_BUNDLE_VERSION,
        "exportedAt": chrono::Utc::now().to_rfc3339(),
        "document": "canvas.json",
        "files": files
            .iter()
            .map(|(rel, _)| format!("files/{}", rel.to_string_lossy().replace('\\', "/")))
            .collect::<Vec<_>>(),
        "markdownFiles": markdown_notes.iter().map(|(path, _)| path).collect::<Vec<_>>(),
    });
    let manifest_json = serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?;
    let canvas_json = serde_json::to_string_pretty(&doc).map_err(|e| e.to_string())?;

    use std::io::Write;
    let mut cursor = std::io::Cursor::new(Vec::new());
    {
        let mut zip = zip::ZipWriter::new(&mut cursor);
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        zip.start_file("manifest.json", options)
            .map_err(|e| e.to_string())?;
        zip.write_all(manifest_json.as_bytes())
            .map_err(|e| e.to_string())?;
        zip.start_file("canvas.json", options)
            .map_err(|e| e.to_string())?;
        zip.write_all(canvas_json.as_bytes())
            .map_err(|e| e.to_string())?;
        for (entry, markdown) in &markdown_notes {
            zip.start_file(entry.as_str(), options)
                .map_err(|e| e.to_string())?;
            zip.write_all(markdown.as_bytes())
                .map_err(|e| e.to_string())?;
        }
        for (relative, absolute) in files {
            let bytes = std::fs::read(&absolute).map_err(|e| e.to_string())?;
            let entry = format!("files/{}", relative.to_string_lossy().replace('\\', "/"));
            zip.start_file(entry, options)
                .map_err(|e| e.to_string())?;
            zip.write_all(&bytes).map_err(|e| e.to_string())?;
        }
        zip.finish().map_err(|e| e.to_string())?;
    }
    Ok(cursor.into_inner())
}

fn notebook_document_from_bundle(raw: &str) -> Result<CanvasDocument, String> {
    let parsed: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|e| format!("不是有效的笔记本导出文件：{e}"))?;
    let doc_value = parsed.get("document").cloned().unwrap_or(parsed);
    serde_json::from_value(doc_value).map_err(|e| format!("笔记本内容格式不匹配：{e}"))
}

fn notebook_document_from_zip(bytes: &[u8]) -> Result<CanvasDocument, String> {
    let cursor = std::io::Cursor::new(bytes);
    let mut archive =
        zip::ZipArchive::new(cursor).map_err(|e| format!("不是有效的笔记本 ZIP：{e}"))?;
    if archive.len() > MAX_BUNDLE_ENTRIES {
        return Err(format!(
            "笔记本 ZIP 条目过多（{} 个，最多 {MAX_BUNDLE_ENTRIES} 个），已拒绝导入",
            archive.len()
        ));
    }
    let canvas_bytes = {
        let entry = archive
        .by_name("canvas.json")
        .map_err(|_| "笔记本 ZIP 中缺少 canvas.json".to_string())?;
        if entry.size() > MAX_CANVAS_JSON_BYTES {
            return Err("canvas.json 超出大小限制，已拒绝导入".to_string());
        }
        read_bounded(entry, MAX_CANVAS_JSON_BYTES, "canvas.json")?
    };
    let canvas = String::from_utf8(canvas_bytes)
        .map_err(|_| "canvas.json 不是有效的 UTF-8 文本".to_string())?;
    notebook_document_from_bundle(&canvas)
}

fn extract_bundle_files(bytes: &[u8], workspace: &std::path::Path) -> Result<(), String> {
    use std::io::Read;
    let cursor = std::io::Cursor::new(bytes);
    let mut archive =
        zip::ZipArchive::new(cursor).map_err(|e| format!("笔记本 ZIP 无法打开：{e}"))?;
    if archive.len() > MAX_BUNDLE_ENTRIES {
        return Err(format!(
            "笔记本 ZIP 条目过多（{} 个，最多 {MAX_BUNDLE_ENTRIES} 个），已拒绝导入",
            archive.len()
        ));
    }
    let mut total_written: u64 = 0;
    for index in 0..archive.len() {
        let mut entry = archive
            .by_index(index)
            .map_err(|e| format!("读取笔记本 ZIP 条目失败：{e}"))?;
        let entry_name = entry.name().to_string();
        let Some(relative_raw) = entry_name.strip_prefix("files/") else {
            continue;
        };
        if entry.is_dir() {
            continue;
        }
        let Some(relative) = normalized_bundle_entry(relative_raw) else {
            return Err(format!("笔记本 ZIP 含有不安全的文件路径：{entry_name}"));
        };
        let remaining = MAX_BUNDLE_UNCOMPRESSED_BYTES.saturating_sub(total_written);
        let limit = remaining.min(MAX_BUNDLE_ENTRY_BYTES);
        let too_large = || {
            format!(
                "笔记本 ZIP 解压内容超出大小限制（单文件最多 {} MB、总计最多 {} MB）",
                MAX_BUNDLE_ENTRY_BYTES / (1024 * 1024),
                MAX_BUNDLE_UNCOMPRESSED_BYTES / (1024 * 1024)
            )
        };
        // Never preallocate from the untrusted header size. Read at most
        // `limit + 1` decompressed bytes so a lying header / zip bomb is caught.
        if entry.size() > limit {
            return Err(too_large());
        }
        let mut buffer = Vec::new();
        (&mut entry)
            .take(limit.saturating_add(1))
            .read_to_end(&mut buffer)
            .map_err(|e| format!("解压笔记本附件失败：{e}"))?;
        if buffer.len() as u64 > limit {
            return Err(too_large());
        }
        total_written += buffer.len() as u64;
        let destination = workspace.join(relative);
        if let Some(parent) = destination.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        std::fs::write(&destination, buffer).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn store_imported_notebook(
    vault: &VaultStore,
    mut doc: CanvasDocument,
    bundle_zip: Option<&[u8]>,
) -> Result<CanvasDocument, String> {
    let title: String = {
        let trimmed = doc.title.trim();
        if trimmed.is_empty() {
            "导入的笔记本".to_string()
        } else {
            trimmed.chars().take(120).collect()
        }
    };
    // Validate every attacker-supplied id before creating anything in the vault.
    doc.id = "import-pending".to_string();
    doc.title = title;
    doc.revision = doc.revision.saturating_add(1);
    doc.migrate_legacy_exam_papers();
    doc.active_session_id = None;
    doc.active_concierge_session_id = None;
    validate_document_ids(&doc)?;

    let created = vault
        .create_notebook(&doc.title)
        .map_err(|e| e.to_string())?;
    doc.id = created.id.clone();
    let written: Result<(), String> = (|| {
        if let Some(zip_bytes) = bundle_zip {
            let workspace = vault.notebook_workspace_dir(&doc.id);
            extract_bundle_files(zip_bytes, &workspace)?;
        }
        // Rewire only paths that canonicalize inside the freshly created
        // workspace. External absolute paths, traversal and missing files are
        // dropped so an imported notebook can never reference host files.
        let canonical_workspace = vault.confined_notebook_workspace(&doc.id);
        let display_workspace = vault.notebook_workspace_dir(&doc.id);
        for source in &mut doc.sources {
            source.file_path = source.file_path.as_deref().and_then(|raw| {
                let resolved = vault.confine_notebook_file(&doc.id, raw)?;
                let relative = resolved.strip_prefix(canonical_workspace.as_deref()?).ok()?;
                // Store the ordinary (non-`\\?\`) absolute path so the UI does
                // not show a Windows verbatim prefix; every read re-canonicalizes.
                Some(display_workspace.join(relative).to_string_lossy().into_owned())
            });
        }
        vault.save_notebook(&doc).map_err(|e| e.to_string())
    })();
    if let Err(err) = written {
        // Do not leave an empty or partially extracted imported notebook behind.
        let _ = vault.delete_notebook(&doc.id);
        return Err(err);
    }
    Ok(doc)
}

/// Export the active notebook as a portable ZIP bundle: canonical canvas.json,
/// manifest.json and every workspace / source attachment under files/.
#[tauri::command]
async fn export_notebook_file(
    app: AppHandle,
    state: State<'_, AppState>,
    document: CanvasDocument,
    output_path: String,
) -> Result<String, String> {
    let bytes = notebook_export_bundle(&document, &state.vault)?;
    write_export_bytes(&app, &output_path, &bytes)?;
    Ok(output_path)
}

/// Import a ZIP bundle (or legacy JSON) as a brand-new notebook, copying all
/// attachments under files/ and rewiring source paths to the new workspace.
#[tauri::command]
async fn import_notebook_file(
    app: AppHandle,
    state: State<'_, AppState>,
    input_path: String,
) -> Result<CanvasDocument, String> {
    let bytes = read_notebook_input_bytes(&app, &input_path)?;
    let is_zip = bytes.starts_with(b"PK\x03\x04") || bytes.starts_with(b"PK\x05\x06");
    let doc = if is_zip {
        let doc = notebook_document_from_zip(&bytes)?;
        store_imported_notebook(&state.vault, doc, Some(&bytes))?
    } else {
        let raw = String::from_utf8_lossy(&bytes);
        let doc = notebook_document_from_bundle(&raw)?;
        store_imported_notebook(&state.vault, doc, None)?
    };
    state.runtime.set_document(doc.clone()).await;
    Ok(doc)
}

#[cfg(test)]
mod notebook_transfer_tests {
    use super::*;

    #[test]
    fn notebook_bundle_roundtrips_into_new_notebook() {
        let root = std::env::temp_dir().join(format!(
            "jingjing-notebook-transfer-{}-{}",
            std::process::id(),
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or_default()
        ));
        let _ = std::fs::remove_dir_all(&root);
        let vault = VaultStore::new(root.join("vault")).unwrap();
        let mut original = vault.create_notebook("导出测试笔记本").unwrap();
        let workspace = vault.notebook_workspace_dir(&original.id);
        let source_path = workspace.join("sources").join("roundtrip-attachment.txt");
        std::fs::write(&source_path, b"all attachments travel in the zip").unwrap();
        original.sources.push(NotebookSource {
            id: "src-roundtrip".into(),
            title: "附件".into(),
            kind: "doc".into(),
            content: "附件正文".into(),
            file_path: Some(source_path.to_string_lossy().into_owned()),
            size_bytes: Some(33),
            mime_type: Some("text/plain".into()),
            added_at: chrono::Utc::now(),
        });
        original.notes.push(kernel_vault::MarkdownNote {
            id: "note-roundtrip".into(),
            file_name: "公式笔记.md".into(),
            markdown: "# 公式\n\n$\\int_0^1 x^2 dx = \\frac13$".into(),
            updated_at: chrono::Utc::now(),
        });
        original.active_note_id = Some("note-roundtrip".into());
        vault.save_notebook(&original).unwrap();

        let bundle = notebook_export_bundle(&original, &vault).unwrap();
        assert!(bundle.starts_with(b"PK\x03\x04"));
        let parsed = notebook_document_from_zip(&bundle).unwrap();
        assert_eq!(
            parsed.sources[0].file_path.as_deref(),
            Some("sources/roundtrip-attachment.txt")
        );
        assert_eq!(parsed.notes[0].file_name, "公式笔记.md");
        {
            let mut archive =
                zip::ZipArchive::new(std::io::Cursor::new(bundle.as_slice())).unwrap();
            let mut bundled_note = String::new();
            use std::io::Read;
            archive
                .by_name("markdown/notebook/公式笔记.md")
                .unwrap()
                .read_to_string(&mut bundled_note)
                .unwrap();
            assert!(bundled_note.contains("\\frac13"));
        }
        let imported = store_imported_notebook(&vault, parsed, Some(&bundle)).unwrap();
        assert_ne!(imported.id, original.id);
        assert_eq!(imported.title, original.title);
        assert!(imported.active_session_id.is_none());
        assert_eq!(imported.notes[0].markdown, original.notes[0].markdown);
        let imported_source = imported.sources[0].file_path.as_deref().unwrap();
        assert!(imported_source.contains(&imported.id));
        assert_eq!(
            std::fs::read(imported_source).unwrap(),
            b"all attachments travel in the zip"
        );
        let loaded = vault.load_notebook(&imported.id).unwrap();
        assert_eq!(loaded.id, imported.id);
        assert_eq!(loaded.title, original.title);
        assert!(vault
            .list_notebooks()
            .unwrap()
            .iter()
            .any(|meta| meta.id == imported.id));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn notebook_import_rejects_invalid_bundle() {
        assert!(notebook_document_from_bundle("{not-json").is_err());
        assert!(notebook_document_from_bundle("{}").is_err());
        assert!(notebook_document_from_zip(b"not a zip").is_err());
    }

    fn transfer_root(label: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "jingjing-notebook-{label}-{}-{}",
            std::process::id(),
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or_default()
        ));
        let _ = std::fs::remove_dir_all(&root);
        root
    }

    fn source_with_path(id: &str, path: String) -> NotebookSource {
        NotebookSource {
            id: id.into(),
            title: format!("{id}.txt"),
            kind: "note".into(),
            content: format!("embedded content for {id}"),
            file_path: Some(path),
            size_bytes: None,
            mime_type: Some("text/plain".into()),
            added_at: chrono::Utc::now(),
        }
    }

    #[test]
    fn portable_export_and_import_never_keep_host_file_paths() {
        let root = transfer_root("confine");
        let vault = VaultStore::new(root.join("vault")).unwrap();
        let mut original = vault.create_notebook("路径约束导出").unwrap();
        let workspace = vault.notebook_workspace_dir(&original.id);
        std::fs::create_dir_all(workspace.join("sources")).unwrap();
        let inside = workspace.join("sources").join("inside.txt");
        std::fs::write(&inside, b"inside bytes").unwrap();
        let host_secret = root.join("host-secret.txt");
        std::fs::write(&host_secret, b"TOP SECRET HOST FILE").unwrap();
        let sibling_secret = workspace.parent().unwrap().join("sibling-secret.txt");
        std::fs::write(&sibling_secret, b"SIBLING SECRET").unwrap();
        let missing_absolute = root.join("missing-host-file.txt");

        original.sources.push(source_with_path(
            "src-inside",
            inside.to_string_lossy().into_owned(),
        ));
        original.sources.push(source_with_path(
            "src-outside",
            host_secret.to_string_lossy().into_owned(),
        ));
        original.sources.push(source_with_path(
            "src-traversal",
            "../sibling-secret.txt".into(),
        ));
        original.sources.push(source_with_path(
            "src-missing",
            missing_absolute.to_string_lossy().into_owned(),
        ));
        vault.save_notebook(&original).unwrap();

        let bundle = notebook_export_bundle(&original, &vault).unwrap();
        let exported = notebook_document_from_zip(&bundle).unwrap();
        assert_eq!(
            exported.sources[0].file_path.as_deref(),
            Some("sources/inside.txt")
        );
        for source in &exported.sources[1..] {
            assert!(
                source.file_path.is_none(),
                "host/traversal/missing path leaked into export: {:?}",
                source.file_path
            );
        }
        let canvas_json = serde_json::to_string(&exported).unwrap();
        assert!(!canvas_json.contains("secret"));
        assert!(!canvas_json.contains(&root.to_string_lossy().to_string()));
        {
            let mut archive =
                zip::ZipArchive::new(std::io::Cursor::new(bundle.as_slice())).unwrap();
            let names: Vec<String> = archive
                .file_names()
                .map(String::from)
                .collect();
            assert!(names.iter().any(|name| name == "files/sources/inside.txt"));
            assert!(
                !names.iter().any(|name| name.contains("external") || name.contains("secret")),
                "unexpected archive entries: {names:?}"
            );
            let mut bundled = Vec::new();
            use std::io::Read;
            archive
                .by_name("files/sources/inside.txt")
                .unwrap()
                .read_to_end(&mut bundled)
                .unwrap();
            assert_eq!(bundled, b"inside bytes");
        }

        // A legacy JSON import (no bundle files) must drop every absolute or
        // escaping path, including paths that were valid in the original notebook.
        let legacy = original.clone();
        let imported = store_imported_notebook(&vault, legacy, None).unwrap();
        assert_ne!(imported.id, original.id);
        assert!(
            imported.sources.iter().all(|source| source.file_path.is_none()),
            "legacy import kept external paths: {:?}",
            imported.sources.iter().map(|s| &s.file_path).collect::<Vec<_>>()
        );
        let loaded = vault.load_notebook(&imported.id).unwrap();
        assert!(loaded.sources.iter().all(|source| source.file_path.is_none()));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn failed_import_rolls_back_the_created_notebook() {
        let root = transfer_root("rollback");
        let vault = VaultStore::new(root.join("vault")).unwrap();
        let original = vault.create_notebook("原有笔记本").unwrap();
        let before = vault.list_notebooks().unwrap().len();

        // Invalid ids are rejected before anything is created in the vault.
        let mut invalid = original.clone();
        invalid.id = "ignored".into();
        invalid.sessions.clear();
        invalid.sessions.push(kernel_vault::StudySession {
            id: "bad/session".into(),
            ..invalid_session_placeholder(&invalid)
        });
        assert!(store_imported_notebook(&vault, invalid, None).is_err());
        assert_eq!(vault.list_notebooks().unwrap().len(), before);

        // A bundle that fails extraction after create_notebook must be rolled back.
        let mut zip_doc = original.clone();
        zip_doc.id = "whatever".into();
        zip_doc.sessions.clear();
        let canvas = serde_json::to_string(&zip_doc).unwrap();
        let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        writer.start_file("canvas.json", options).unwrap();
        {
            use std::io::Write;
            writer.write_all(canvas.as_bytes()).unwrap();
        }
        writer.start_file("files/../../escape.txt", options).unwrap();
        {
            use std::io::Write;
            writer.write_all(b"must not be written").unwrap();
        }
        let bytes = writer.finish().unwrap().into_inner();
        let parsed = notebook_document_from_zip(&bytes).unwrap();
        let err = store_imported_notebook(&vault, parsed, Some(&bytes)).unwrap_err();
        assert!(err.contains("不安全的文件路径"), "unexpected error: {err}");
        assert_eq!(
            vault.list_notebooks().unwrap().len(),
            before,
            "failed import left an orphan index entry"
        );
        let notebooks_dir = root.join("vault").join("notebooks");
        let dirs: Vec<_> = std::fs::read_dir(&notebooks_dir)
            .unwrap()
            .filter_map(Result::ok)
            .collect();
        assert_eq!(dirs.len(), 1, "failed import left an orphan workspace directory");
        assert!(dirs[0].file_name().to_string_lossy().contains(original.id.as_str()));
        assert!(!root.join("escape.txt").exists());
        assert!(!root.join("vault").join("escape.txt").exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    fn invalid_session_placeholder(doc: &CanvasDocument) -> kernel_vault::StudySession {
        let _ = doc;
        kernel_vault::StudySession {
            id: "placeholder".into(),
            title: "占位".into(),
            teaching_mode: kernel_vault::TeachingMode::GeneralChat,
            active_stage: kernel_vault::StageKind::Canvas,
            messages: vec![],
            stage_data: None,
            view_state: None,
            updated_at: chrono::Utc::now(),
        }
    }

    #[test]
    fn bounded_reader_and_zip_entry_count_are_enforced() {
        let exact = read_bounded(std::io::Cursor::new(vec![7u8; 16]), 16, "测试").unwrap();
        assert_eq!(exact.len(), 16);
        let err = read_bounded(std::io::Cursor::new(vec![7u8; 17]), 16, "测试").unwrap_err();
        assert!(err.contains("超出大小限制"), "unexpected error: {err}");

        let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default();
        for index in 0..=MAX_BUNDLE_ENTRIES {
            writer.start_file(format!("f{index}.txt"), options).unwrap();
        }
        let too_many = writer.finish().unwrap().into_inner();
        let err = notebook_document_from_zip(&too_many).unwrap_err();
        assert!(err.contains("条目过多"), "unexpected error: {err}");
    }
}

#[cfg(test)]
mod export_output_tests {
    use super::*;

    fn unique_temp_root(label: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "jingjing-export-{label}-{}-{}",
            std::process::id(),
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or_default()
        ))
    }

    #[test]
    fn content_uris_are_routed_to_the_content_writer() {
        assert!(is_content_uri(
            "content://com.android.providers.downloads.documents/document/msf%3A1234"
        ));
        assert!(is_content_uri("CONTENT://com.example.provider/document/1"));
        assert!(is_content_uri("content://"));
        assert!(!is_content_uri("content:not-a-hierarchical-uri"));
        assert!(!is_content_uri("C:\\Users\\me\\exports\\deck.pptx"));
        assert!(!is_content_uri("/storage/emulated/0/Download/deck.pptx"));
        assert!(!is_content_uri(""));
        // Must not panic when the 10-byte prefix would split a UTF-8 character.
        assert!(!is_content_uri("中文中文中文中文中文"));
    }

    #[test]
    fn archive_segments_reject_traversal_and_preserve_valid_relative_entries() {
        let dot_segment = safe_archive_segment("../..", "note");
        assert!(!dot_segment.contains('/') && dot_segment != "." && dot_segment != "..");
        assert!(!dot_segment.is_empty());
        assert_eq!(safe_archive_segment("..", "session"), "session");
        assert_eq!(safe_archive_segment("  ", "note"), "note");
        for raw in [
            "../../escape",
            "..\\..\\escape",
            "C:\\Users\\me\\secret",
            "markdown/note\nhidden",
            "/absolute/path",
        ] {
            let segment = safe_archive_segment(raw, "note");
            assert!(!segment.contains('/') && !segment.contains('\\'), "unsafe segment: {segment}");
            assert!(!segment.contains('\n'), "control character survived: {segment:?}");
            let full = format!("markdown/{segment}/note.md");
            let normalized = normalized_bundle_entry(&full).expect("sanitized path must normalize");
            assert!(normalized.starts_with("markdown"));
            assert!(normalized.to_string_lossy().replace('\\', "/").starts_with("markdown/"));
        }
        assert_eq!(safe_archive_segment("note-1.md", "note"), "note-1.md");
        assert_eq!(safe_archive_segment("数学笔记", "note"), "数学笔记");
    }

    #[test]
    fn plain_path_export_creates_parent_directories_and_truncates() {
        let root = unique_temp_root("plain");
        let target = root.join("nested").join("deck.pptx");
        let target_str = target.to_string_lossy().into_owned();

        write_export_to_path(&target_str, b"first export").unwrap();
        assert_eq!(std::fs::read(&target).unwrap(), b"first export");

        write_export_to_path(&target_str, b"shorter").unwrap();
        assert_eq!(std::fs::read(&target).unwrap(), b"shorter");

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn plain_path_export_reports_write_errors_with_context() {
        let root = unique_temp_root("error");
        std::fs::create_dir_all(&root).unwrap();
        let root_str = root.to_string_lossy().into_owned();
        let err = write_export_to_path(&root_str, b"bytes").unwrap_err();
        assert!(err.contains("无法写入导出文件"), "unexpected error: {err}");
        assert!(err.contains(&root_str), "unexpected error: {err}");
        let _ = std::fs::remove_dir_all(&root);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    kernel_auth::ensure_loopback_no_proxy();
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let app_data = app.path().app_data_dir().unwrap_or_else(|_| {
                dirs::data_local_dir()
                    .unwrap_or_else(|| PathBuf::from("."))
                    .join("jingjing-academy")
            });
            let _ = std::fs::create_dir_all(&app_data);

            let vault_root = app_data.join("vault");
            let vault = Arc::new(
                VaultStore::new(vault_root.clone()).expect("Failed to initialize local Vault"),
            );
            let bundled_skills_dir = vault.bundled_skills_dir();

            let initial_doc = vault
                .list_notebooks()
                .ok()
                .and_then(|list| list.first().and_then(|n| vault.load_notebook(&n.id).ok()))
                .unwrap_or_else(VaultStore::empty_placeholder_document);

            let auth = Arc::new(CredentialManager::new(app_data.clone()));
            let llm = Arc::new(LlmRegistry::new(Arc::clone(&auth)));
            let speech = Arc::new(SpeechService::new(Arc::clone(&auth), app_data.clone()));
            let skill_project_root = std::env::current_dir()
                .ok()
                .and_then(|dir| find_git_project_root(&dir))
                .or(Some(vault_root));
            let skills = Arc::new(RwLock::new(SkillRegistry::new(
                skill_project_root,
                vec![],
                Some(bundled_skills_dir),
            )));
            let runtime = Arc::new(AcademyRuntime::new(
                app_data,
                Arc::clone(&auth),
                Arc::clone(&llm),
                Arc::clone(&vault),
                Arc::clone(&skills),
                initial_doc,
            ));

            app.manage(AppState {
                auth,
                llm,
                speech,
                vault,
                skills,
                runtime,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_auth_status,
            set_api_key,
            set_dsh_compat,
            set_opencode_base_url,
            start_deepseek_sign_in,
            cancel_deepseek_sign_in,
            sign_out_deepseek,
            test_provider_connection,
            test_web_search,
            list_models,
            probe_provider_models,
            list_custom_providers,
            upsert_custom_provider,
            delete_custom_provider,
            get_runtime_config,
            get_telemetry,
            update_runtime_config,
            list_notebooks,
            load_notebook,
            create_notebook,
            delete_notebook,
            save_document,
            get_vault_path,
            list_skills,
            run_agent_turn,
            prefetch_next_step,
            run_concierge_turn,
            cancel_agent_turn,
            reset_conversation,
            compact_session,
            clear_session_state,
            fork_session_state,
            ask_region_pin,
            get_speech_config,
            update_speech_config,
            get_speech_cache_stats,
            clear_speech_cache,
            transcribe_audio,
            synthesize_speech,
            set_permission_preset,
            resolve_command_approval,
            resolve_ask_user,
            resolve_visual_inspect,
            load_study_material_view,
    save_study_material_annotations,
    delete_study_material,
            import_study_files,
            save_uploaded_study_material,
            extract_uploaded_file,
            export_artifact,
            export_notebook_file,
            import_notebook_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running 鲸鲸大学堂");
}
