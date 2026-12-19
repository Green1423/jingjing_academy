use kernel_auth::{AuthStartInfo, AuthStatusView, CredentialManager, CustomProviderConfig};
use kernel_export::{
    export_canvas_excalidraw, export_canvas_mermaid, export_canvas_svg, export_mindmap_freemind,
    export_mindmap_xmind, export_slide_deck_pptx_within,
};
use kernel_llm::types::ModelDescriptor;
use kernel_llm::LlmRegistry;
use kernel_runtime::{
    AcademyRuntime, CompactionReport, PinAskResult, PrefetchRecordEvent, RuntimeConfig,
    RuntimeEvent, TelemetryStats, TtsReadScript, TurnImageInput,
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
async fn get_session_telemetry(
    state: State<'_, AppState>,
    notebook_id: String,
    session_id: String,
) -> Result<TelemetryStats, String> {
    Ok(state.runtime.get_session_telemetry(&notebook_id, &session_id).await)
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
    require_step_commit: Option<bool>,
    branch_parent_step: Option<u32>,
    notebook_id: Option<String>,
    session_id: Option<String>,
    assistant_msg_id: Option<String>,
    images: Option<Vec<TurnImageInput>>,
    retry: Option<bool>,
    retry_context: Option<kernel_runtime::sessions::TurnRetryRequest>,
    on_event: Channel<RuntimeEvent>,
) -> Result<(), String> {
    validate_optional_storage_id("笔记本", notebook_id.as_deref())?;
    validate_optional_storage_id("会话", session_id.as_deref())?;
    let (tx, mut rx) = mpsc::channel::<RuntimeEvent>(64);
    let runtime = Arc::clone(&state.runtime);
    let retry = retry
        .unwrap_or(false)
        .then(|| retry_context.unwrap_or_default());
    tokio::spawn(async move {
        runtime
            .run_turn(
                prompt,
                is_next_step,
                require_step_commit.unwrap_or(false),
                branch_parent_step,
                notebook_id,
                session_id,
                assistant_msg_id,
                images,
                retry,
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
    retry: Option<bool>,
    retry_context: Option<kernel_runtime::sessions::TurnRetryRequest>,
    on_event: Channel<RuntimeEvent>,
) -> Result<(), String> {
    validate_optional_storage_id("笔记本", notebook_id.as_deref())?;
    validate_optional_storage_id("会话", concierge_session_id.as_deref())?;
    let (tx, mut rx) = mpsc::channel::<RuntimeEvent>(64);
    let runtime = Arc::clone(&state.runtime);
    let retry = retry
        .unwrap_or(false)
        .then(|| retry_context.unwrap_or_default());
    tokio::spawn(async move {
        runtime
            .run_concierge_turn(
                prompt,
                notebook_id,
                concierge_session_id,
                is_system.unwrap_or(false),
                assistant_msg_id,
                images,
                retry,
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
async fn convert_tts_read_script(
    state: State<'_, AppState>,
    text: String,
) -> Result<TtsReadScript, String> {
    state.runtime.convert_narration_for_tts(&text).await
}

#[tauri::command]
fn get_app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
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
const NOTEBOOK_BUNDLE_VERSION: u32 = 3;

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

fn zip_write_entry<W: std::io::Write + std::io::Seek>(
    zip: &mut zip::ZipWriter<W>,
    name: &str,
    bytes: &[u8],
    options: zip::write::SimpleFileOptions,
) -> Result<(), String> {
    use std::io::Write as _;
    zip.start_file(name, options).map_err(|e| e.to_string())?;
    zip.write_all(bytes).map_err(|e| e.to_string())
}

fn bundle_json(value: &serde_json::Value) -> Result<Vec<u8>, String> {
    serde_json::to_vec_pretty(value).map_err(|e| e.to_string())
}

fn audio_extension(mime: &str) -> &'static str {
    match mime.split(';').next().unwrap_or("").trim() {
        "audio/mpeg" | "audio/mp3" => "mp3",
        "audio/wav" | "audio/x-wav" => "wav",
        "audio/ogg" => "ogg",
        "audio/webm" => "webm",
        "audio/aac" => "aac",
        "audio/mp4" | "audio/m4a" => "m4a",
        _ => "bin",
    }
}

/// Clean narration text the same way the frontend speakText() path does before
/// chunking it into 96-char TTS requests. Only used to look up already-cached
/// audio for export; it never performs an API call.
fn clean_tts_text(raw: &str) -> String {
    let mut stripped = String::new();
    let mut chars = raw.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '<' {
            let mut tag = String::new();
            for next in chars.by_ref() {
                if next == '>' {
                    break;
                }
                tag.push(next);
            }
            if tag.trim().to_ascii_lowercase().starts_with("br") {
                stripped.push(' ');
            }
        } else {
            stripped.push(ch);
        }
    }
    stripped = stripped
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">");
    let src: Vec<char> = stripped.chars().collect();
    let mut out = String::new();
    let mut i = 0usize;
    while i < src.len() {
        if src[i] == '$' {
            if i + 1 < src.len() && src[i + 1] == '$' {
                if let Some(offset) = src[(i + 2)..]
                    .windows(2)
                    .position(|pair| pair[0] == '$' && pair[1] == '$')
                {
                    out.push_str(" 公式 ");
                    i += 2 + offset + 2;
                    continue;
                }
            } else if let Some(offset) = src[(i + 1)..].iter().position(|c| *c == '$' || *c == '\n') {
                if src[i + 1 + offset] == '$' {
                    out.push_str(" 公式 ");
                    i += 1 + offset + 1;
                    continue;
                }
            }
        }
        if matches!(src[i], '$' | '#' | '*' | '`' | '>') {
            i += 1;
            continue;
        }
        out.push(src[i]);
        i += 1;
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn split_tts_segments(text: &str, max_chars: usize) -> Vec<String> {
    let chars: Vec<char> = text.chars().collect();
    if chars.is_empty() {
        return Vec::new();
    }
    let limit = max_chars.max(24);
    let soft_limit = (limit * 55 / 100).max(16);
    let mut pieces = Vec::new();
    let mut start = 0usize;
    let mut index = 0usize;
    let mut shown = 0usize;
    let mut inline_math = false;
    let mut block_math = false;
    let mut bold = false;
    while index < chars.len() {
        let ch = chars[index];
        if ch == '$' {
            if index + 1 < chars.len() && chars[index + 1] == '$' {
                block_math = !block_math;
                index += 2;
            } else {
                if !block_math {
                    inline_math = !inline_math;
                }
                index += 1;
            }
            shown += 1;
            continue;
        }
        if !inline_math && !block_math && ch == '*' && chars.get(index + 1) == Some(&'*') {
            bold = !bold;
            index += 2;
            shown += 1;
            continue;
        }
        shown += 1;
        index += 1;
        let inside_math = inline_math || block_math;
        let soft_boundary = !inside_math
            && !bold
            && matches!(ch, '。' | '！' | '？' | '!' | '?' | '；' | ';' | '，' | ',' | '：' | ':' | '\n')
            && shown >= soft_limit;
        if soft_boundary || (!inside_math && !bold && shown >= limit) || shown >= limit * 2 {
            let piece: String = chars[start..index].iter().collect();
            let trimmed = piece.trim();
            if !trimmed.is_empty() {
                pieces.push(trimmed.to_string());
            }
            start = index;
            shown = 0;
            bold = false;
        }
    }
    if start < chars.len() {
        let piece: String = chars[start..].iter().collect();
        let trimmed = piece.trim();
        if !trimmed.is_empty() {
            pieces.push(trimmed.to_string());
        }
    }
    pieces
}

/// Collect exact TTS request strings for every narration bubble in this notebook
/// (current Step, per-file Step histories and saved viewState focus).
fn collect_narration_tts_texts(document: &CanvasDocument) -> Vec<String> {
    let mut bubbles: Vec<String> = Vec::new();
    let push_bubble = |bubble: &str, out: &mut Vec<String>| {
        let clean = clean_tts_text(bubble);
        if clean.is_empty() {
            return;
        }
        out.extend(split_tts_segments(&clean, 96));
    };
    let inspect_session = |session: &kernel_vault::StudySession, out: &mut Vec<String>| {
        if let Some(stage) = &session.stage_data {
            for step in &stage.steps {
                if let Some(bubble) = &step.focus.bubble {
                    push_bubble(bubble, out);
                }
            }
            if let Some(histories) = &stage.step_histories {
                for list in histories.values() {
                    for step in list {
                        if let Some(bubble) = &step.focus.bubble {
                            push_bubble(bubble, out);
                        }
                    }
                }
            }
            if let Some(files) = &stage.stage_files {
                for file in files {
                    for step in &file.steps {
                        if let Some(bubble) = &step.focus.bubble {
                            push_bubble(bubble, out);
                        }
                    }
                }
            }
        }
        if let Some(view) = &session.view_state {
            if let Some(bubble) = view.get("focusBubble").and_then(|v| v.as_str()) {
                push_bubble(bubble, out);
            }
        }
    };
    for session in &document.sessions {
        inspect_session(session, &mut bubbles);
    }
    for step in &document.steps {
        if let Some(bubble) = &step.focus.bubble {
            push_bubble(bubble, &mut bubbles);
        }
    }
    let mut seen = std::collections::HashSet::new();
    bubbles.retain(|text| !text.is_empty() && seen.insert(text.clone()));
    bubbles
}

#[cfg(test)]
fn notebook_export_bundle(
    document: &CanvasDocument,
    vault: &VaultStore,
) -> Result<Vec<u8>, String> {
    notebook_export_bundle_with_voice(document, vault, &[])
}

fn notebook_export_bundle_with_voice(
    document: &CanvasDocument,
    vault: &VaultStore,
    voice_files: &[(String, String, Vec<u8>)],
) -> Result<Vec<u8>, String> {
    let (doc, portable_files) = build_portable_export(document, vault)?;
    let mut entries: Vec<(String, Vec<u8>)> = Vec::new();
    let mut attachment_index: Vec<serde_json::Value> = Vec::new();
    let mut attachment_entries: Vec<(String, PathBuf)> = Vec::new();
    for (relative, absolute) in portable_files {
        let rel = relative.to_string_lossy().replace('\\', "/");
        let archive_path = format!("attachments/files/{rel}");
        let size = std::fs::metadata(&absolute)
            .map(|m| m.len())
            .unwrap_or(0);
        let name = relative
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("attachment");
        attachment_index.push(serde_json::json!({
            "file": archive_path,
            "originalPath": rel,
            "name": name,
            "sizeBytes": size,
        }));
        attachment_entries.push((archive_path, absolute));
    }

    let mut audio_index: Vec<serde_json::Value> = Vec::new();
    for (key, mime, bytes) in voice_files {
        let ext = audio_extension(mime);
        let archive_path = format!("audio/files/{key}.{ext}");
        audio_index.push(serde_json::json!({
            "file": archive_path,
            "key": key,
            "mimeType": mime,
            "sizeBytes": bytes.len(),
        }));
        entries.push((archive_path, bytes.clone()));
    }

    let home = serde_json::json!({
        "id": doc.id,
        "title": doc.title,
        "revision": doc.revision,
        "paperTheme": doc.paper_theme,
        "paperPattern": doc.paper_pattern,
        "topics": doc.topics,
        "focusLessons": doc.focus_lessons,
        "schedules": doc.schedules,
        "examPapers": doc.exam_papers,
        "sources": doc.sources,
        "activeSessionId": doc.active_session_id,
        "activeConciergeSessionId": doc.active_concierge_session_id,
        "conciergeMessages": doc.concierge_messages,
    });
    entries.push(("home.json".into(), bundle_json(&home)?));

    let working = serde_json::json!({
        "cards": doc.cards,
        "edges": doc.edges,
        "mindmap": doc.mindmap,
        "slideDeck": doc.slide_deck,
        "flashcardDeck": doc.flashcard_deck,
        "examPaper": doc.exam_paper,
        "notes": doc.notes,
        "activeNoteId": doc.active_note_id,
        "steps": doc.steps,
        "stepHistories": doc.step_histories,
        "branches": doc.branches,
        "pinTags": doc.pin_tags,
        "inkStrokes": doc.ink_strokes,
        "mathBoard": doc.math_board,
        "stageFiles": doc.stage_files,
        "stageFileActiveIds": doc.stage_file_active_ids,
        "stageFileActiveNames": doc.stage_file_active_names,
    });
    entries.push(("working.json".into(), bundle_json(&working)?));

    let mut study_index: Vec<serde_json::Value> = Vec::new();
    let mut study_session_count = 0usize;
    let mut step_count = 0usize;
    let mut note_count = 0usize;
    for session in &doc.sessions {
        study_session_count += 1;
        let sid = safe_archive_segment(&session.id, "session");
        let dir = format!("sessions/study/{sid}");
        let base = safe_archive_segment(&session.title, "讲义");
        let mut file_index: Vec<serde_json::Value> = Vec::new();
        let mut notes_index: Vec<serde_json::Value> = Vec::new();
        let mut legacy_exam_paper = serde_json::Value::Null;
        let has_stage = session.stage_data.is_some();

        if let Some(stage) = &session.stage_data {
            let canvas_path = format!("{dir}/files/canvas/{base}.canvas");
            entries.push((
                canvas_path.clone(),
                bundle_json(&serde_json::json!({
                    "kind": "canvas",
                    "cards": stage.cards,
                    "edges": stage.edges,
                    "pinTags": stage.pin_tags,
                    "inkStrokes": stage.ink_strokes,
                }))?,
            ));
            file_index.push(serde_json::json!({"kind": "canvas", "file": canvas_path}));

            let mindmap_path = format!("{dir}/files/mindmap/{base}.mindmap");
            entries.push((mindmap_path.clone(), bundle_json(&serde_json::to_value(&stage.mindmap).map_err(|e| e.to_string())?)?));
            file_index.push(serde_json::json!({"kind": "mindmap", "file": mindmap_path}));

            let slides_path = format!("{dir}/files/slides/{base}.slides");
            entries.push((slides_path.clone(), bundle_json(&serde_json::to_value(&stage.slide_deck).map_err(|e| e.to_string())?)?));
            file_index.push(serde_json::json!({"kind": "slides", "file": slides_path}));

            if let Some(deck) = &stage.flashcard_deck {
                let flashcards_path = format!("{dir}/files/flashcards/{base}.flashcards");
                entries.push((flashcards_path.clone(), bundle_json(&serde_json::to_value(deck).map_err(|e| e.to_string())?)?));
                file_index.push(serde_json::json!({"kind": "flashcards", "file": flashcards_path}));
            }
            if let Some(board) = &stage.math_board {
                let math_path = format!("{dir}/files/math/{base}.mathboard");
                entries.push((math_path.clone(), bundle_json(board)?));
                file_index.push(serde_json::json!({"kind": "mathboard", "file": math_path}));
            }
            legacy_exam_paper = serde_json::to_value(&stage.exam_paper)
                .map_err(|e| e.to_string())?;

            let steps_value = serde_json::json!({
                "activeStage": session.active_stage,
                "steps": stage.steps,
                "histories": stage.step_histories,
                "branches": stage.branches,
                "stageFiles": stage.stage_files,
                "stageFileActiveIds": stage.stage_file_active_ids,
                "stageFileActiveNames": stage.stage_file_active_names,
            });
            entries.push((
                format!("{dir}/steps.json"),
                bundle_json(&steps_value)?,
            ));
            let mut histories_steps = 0usize;
            if let Some(histories) = &stage.step_histories {
                for list in histories.values() {
                    histories_steps += list.len();
                }
            }
            let archived_steps = stage
                .stage_files
                .as_ref()
                .map(|files| files.iter().map(|file| file.steps.len()).sum::<usize>())
                .unwrap_or(0);
            step_count += stage.steps.len() + histories_steps + archived_steps;

            let mut used_note_paths = std::collections::HashSet::new();
            for (index, note) in stage.notes.iter().enumerate() {
                let safe_name = safe_archive_segment(&note.file_name, "note");
                let file_name = if safe_name.to_lowercase().ends_with(".md") {
                    safe_name
                } else {
                    format!("{safe_name}.md")
                };
                let mut note_path = format!("{dir}/files/notes/{file_name}");
                let mut bump = 1usize;
                while !used_note_paths.insert(note_path.clone()) {
                    bump += 1;
                    let stem = file_name.trim_end_matches(".md");
                    note_path = format!("{dir}/files/notes/{stem}-{index}-{bump}.md");
                }
                entries.push((note_path.clone(), note.markdown.as_bytes().to_vec()));
                notes_index.push(serde_json::json!({
                    "id": note.id,
                    "fileName": note.file_name,
                    "updatedAt": note.updated_at,
                    "file": note_path,
                }));
                note_count += 1;
            }
        }

        let meta = serde_json::json!({
            "id": session.id,
            "title": session.title,
            "teachingMode": session.teaching_mode,
            "activeStage": session.active_stage,
            "updatedAt": session.updated_at,
            "viewState": session.view_state,
            "hasStageData": has_stage,
            "files": file_index,
            "notes": notes_index,
            "activeNoteId": session.stage_data.as_ref().and_then(|s| s.active_note_id.clone()),
            "legacyExamPaper": legacy_exam_paper,
        });
        entries.push((format!("{dir}/session.json"), bundle_json(&meta)?));
        entries.push((
            format!("{dir}/messages.json"),
            bundle_json(&serde_json::to_value(&session.messages).map_err(|e| e.to_string())?)?,
        ));
        study_index.push(serde_json::json!({
            "id": session.id,
            "title": session.title,
            "path": format!("{dir}/session.json"),
        }));
    }

    let mut concierge_index: Vec<serde_json::Value> = Vec::new();
    let mut concierge_session_count = 0usize;
    for session in &doc.concierge_sessions {
        concierge_session_count += 1;
        let cid = safe_archive_segment(&session.id, "concierge");
        let dir = format!("sessions/concierge/{cid}");
        entries.push((
            format!("{dir}/session.json"),
            bundle_json(&serde_json::json!({
                "id": session.id,
                "title": session.title,
                "isSystem": session.is_system,
                "updatedAt": session.updated_at,
            }))?,
        ));
        entries.push((
            format!("{dir}/messages.json"),
            bundle_json(&serde_json::to_value(&session.messages).map_err(|e| e.to_string())?)?,
        ));
        concierge_index.push(serde_json::json!({
            "id": session.id,
            "title": session.title,
            "path": format!("{dir}/session.json"),
        }));
    }
    let _ = clean_tts_text;

    for (name, index) in [
        ("attachments/index.json", serde_json::json!({"entries": attachment_index})),
        ("audio/index.json", serde_json::json!({"entries": audio_index})),
    ] {
        entries.push((name.into(), bundle_json(&index)?));
    }

    let manifest = serde_json::json!({
        "format": NOTEBOOK_BUNDLE_FORMAT,
        "version": NOTEBOOK_BUNDLE_VERSION,
        "exportedAt": chrono::Utc::now().to_rfc3339(),
        "title": doc.title,
        "home": "home.json",
        "working": "working.json",
        "sessions": {
            "study": study_index,
            "concierge": concierge_index,
        },
        "attachmentsIndex": "attachments/index.json",
        "audioIndex": "audio/index.json",
        "counts": {
            "studySessions": study_session_count,
            "conciergeSessions": concierge_session_count,
            "steps": step_count,
            "notes": note_count,
            "attachments": attachment_entries.len(),
            "voiceFiles": voice_files.len(),
        },
    });
    let manifest_json = bundle_json(&manifest)?;

    let mut cursor = std::io::Cursor::new(Vec::new());
    {
        let mut zip = zip::ZipWriter::new(&mut cursor);
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        zip_write_entry(&mut zip, "manifest.json", &manifest_json, options)?;
        for (name, bytes) in &entries {
            zip_write_entry(&mut zip, name, bytes, options)?;
        }
        let mut attachment_entries = attachment_entries;
        attachment_entries.sort_by(|a, b| a.0.cmp(&b.0));
        for (archive_path, absolute) in attachment_entries {
            let bytes = std::fs::read(&absolute).map_err(|e| e.to_string())?;
            zip_write_entry(&mut zip, &archive_path, &bytes, options)?;
        }
        zip.finish().map_err(|e| e.to_string())?;
    }
    Ok(cursor.into_inner())
}

fn read_zip_entry_bytes<R: std::io::Read + std::io::Seek>(
    archive: &mut zip::ZipArchive<R>,
    name: &str,
    limit: u64,
) -> Result<Vec<u8>, String> {
    let entry = archive
        .by_name(name)
        .map_err(|_| format!("新版笔记本 ZIP 缺少条目：{name}"))?;
    if entry.size() > limit {
        return Err(format!("{name} 超出大小限制，已拒绝导入"));
    }
    read_bounded(entry, limit, name)
}

fn read_zip_entry_json<R: std::io::Read + std::io::Seek>(
    archive: &mut zip::ZipArchive<R>,
    name: &str,
) -> Result<serde_json::Value, String> {
    let bytes = read_zip_entry_bytes(archive, name, MAX_CANVAS_JSON_BYTES)?;
    serde_json::from_slice(&bytes).map_err(|e| format!("{name} 不是有效 JSON：{e}"))
}

fn zip_child_path(dir: &str, name: &str) -> String {
    format!("{}/{}", dir.trim_end_matches('/'), name)
}

fn zip_parent_path(path: &str) -> Result<&str, String> {
    path.rsplit_once('/')
        .map(|(dir, _)| dir)
        .ok_or_else(|| format!("导出索引路径无效：{path}"))
}

fn stable_json_slot<'a>(
    value: &'a serde_json::Value,
    field: &str,
) -> &'a serde_json::Value {
    value.get(field).unwrap_or(&serde_json::Value::Null)
}

fn build_bundle_stage_data<R: std::io::Read + std::io::Seek>(
    archive: &mut zip::ZipArchive<R>,
    dir: &str,
    meta: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let mut files: std::collections::BTreeMap<String, serde_json::Value> =
        std::collections::BTreeMap::new();
    if let Some(rows) = meta.get("files").and_then(|v| v.as_array()) {
        for row in rows {
            let kind = row.get("kind").and_then(|v| v.as_str()).unwrap_or("");
            let file = row.get("file").and_then(|v| v.as_str()).unwrap_or("");
            let parsed = read_zip_entry_json(archive, file)?;
            files.insert(kind.to_string(), parsed);
        }
    }
    let mindmap = files
        .remove("mindmap")
        .ok_or_else(|| "新版笔记本缺少 .mindmap 文件".to_string())?;
    let slides = files
        .remove("slides")
        .ok_or_else(|| "新版笔记本缺少 .slides 文件".to_string())?;
    let canvas = files.remove("canvas").unwrap_or_else(|| serde_json::json!({}));
    let mut notes = Vec::new();
    if let Some(rows) = meta.get("notes").and_then(|v| v.as_array()) {
        for row in rows {
            let file = row.get("file").and_then(|v| v.as_str()).unwrap_or("");
            let bytes = read_zip_entry_bytes(archive, file, MAX_BUNDLE_ENTRY_BYTES)?;
            let markdown = String::from_utf8(bytes)
                .map_err(|_| format!("笔记文件不是 UTF-8：{file}"))?;
            notes.push(serde_json::json!({
                "id": row.get("id").cloned().unwrap_or(serde_json::Value::Null),
                "fileName": row.get("fileName").cloned().unwrap_or(serde_json::Value::Null),
                "markdown": markdown,
                "updatedAt": row.get("updatedAt").cloned().unwrap_or(serde_json::Value::Null),
            }));
        }
    }
    let steps_value = read_zip_entry_json(archive, &zip_child_path(dir, "steps.json"))?;
    let mut sd = serde_json::json!({
        "cards": canvas.get("cards").cloned().unwrap_or_else(|| serde_json::json!([])),
        "edges": canvas.get("edges").cloned().unwrap_or_else(|| serde_json::json!([])),
        "mindmap": mindmap,
        "slideDeck": slides,
        "flashcardDeck": files.remove("flashcards").unwrap_or(serde_json::Value::Null),
        "notes": notes,
        "activeNoteId": meta.get("activeNoteId").cloned().unwrap_or(serde_json::Value::Null),
        "mathBoard": files.remove("mathboard").unwrap_or(serde_json::Value::Null),
        "steps": stable_json_slot(&steps_value, "steps").clone(),
        "stepHistories": stable_json_slot(&steps_value, "histories").clone(),
        "branches": stable_json_slot(&steps_value, "branches").clone(),
        "pinTags": canvas.get("pinTags").cloned().unwrap_or_else(|| serde_json::json!([])),
        "inkStrokes": canvas.get("inkStrokes").cloned().unwrap_or_else(|| serde_json::json!([])),
        "stageFiles": stable_json_slot(&steps_value, "stageFiles").clone(),
        "stageFileActiveIds": stable_json_slot(&steps_value, "stageFileActiveIds").clone(),
        "stageFileActiveNames": stable_json_slot(&steps_value, "stageFileActiveNames").clone(),
    });
    if let Some(legacy) = meta.get("legacyExamPaper") {
        if !legacy.is_null() {
            sd["examPaper"] = legacy.clone();
        }
    }
    Ok(sd)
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
    let manifest = read_zip_entry_json(&mut archive, "manifest.json")?;
    if manifest.get("format").and_then(|v| v.as_str()) != Some(NOTEBOOK_BUNDLE_FORMAT) {
        return Err("不是鲸鲸大学堂新版笔记本导出文件（manifest.format 不匹配）".into());
    }
    let version = manifest.get("version").and_then(|v| v.as_u64()).unwrap_or(0);
    if version != u64::from(NOTEBOOK_BUNDLE_VERSION) {
        return Err(format!(
            "不支持的笔记本导出版本 {version}；当前只接受 version {NOTEBOOK_BUNDLE_VERSION}，不提供旧版兼容导入"
        ));
    }
    let mut doc_value = read_zip_entry_json(&mut archive, "home.json")?;
    let working = read_zip_entry_json(&mut archive, "working.json")?;
    if let (Some(dst), Some(src)) = (doc_value.as_object_mut(), working.as_object()) {
        for (key, value) in src {
            dst.insert(key.clone(), value.clone());
        }
    }

    let mut study_sessions = Vec::new();
    if let Some(rows) = manifest
        .get("sessions")
        .and_then(|v| v.get("study"))
        .and_then(|v| v.as_array())
    {
        for row in rows {
            let path = row
                .get("path")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "导出索引缺少 study session 路径".to_string())?;
            if normalized_bundle_entry(path).is_none() {
                return Err(format!("导出索引含有不安全的路径：{path}"));
            }
            let meta = read_zip_entry_json(&mut archive, path)?;
            let dir = zip_parent_path(path)?;
            let messages = read_zip_entry_json(&mut archive, &zip_child_path(dir, "messages.json"))?;
            let mut session = serde_json::json!({
                "id": meta.get("id").cloned().unwrap_or(serde_json::Value::Null),
                "title": meta.get("title").cloned().unwrap_or(serde_json::Value::Null),
                "teachingMode": meta.get("teachingMode").cloned().unwrap_or(serde_json::Value::Null),
                "activeStage": meta.get("activeStage").cloned().unwrap_or(serde_json::Value::Null),
                "messages": messages,
                "updatedAt": meta.get("updatedAt").cloned().unwrap_or(serde_json::Value::Null),
                "viewState": meta.get("viewState").cloned().unwrap_or(serde_json::Value::Null),
            });
            if meta.get("hasStageData").and_then(|v| v.as_bool()) == Some(true) {
                let stage = build_bundle_stage_data(&mut archive, dir, &meta)?;
                session
                    .as_object_mut()
                    .unwrap()
                    .insert("stageData".into(), stage);
            }
            study_sessions.push(session);
        }
    }
    doc_value
        .as_object_mut()
        .ok_or_else(|| "home.json 不是对象".to_string())?
        .insert("sessions".into(), serde_json::Value::Array(study_sessions));

    let mut concierge_sessions = Vec::new();
    if let Some(rows) = manifest
        .get("sessions")
        .and_then(|v| v.get("concierge"))
        .and_then(|v| v.as_array())
    {
        for row in rows {
            let path = row
                .get("path")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "导出索引缺少 concierge session 路径".to_string())?;
            if normalized_bundle_entry(path).is_none() {
                return Err(format!("导出索引含有不安全的路径：{path}"));
            }
            let meta = read_zip_entry_json(&mut archive, path)?;
            let dir = zip_parent_path(path)?;
            let messages = read_zip_entry_json(&mut archive, &zip_child_path(dir, "messages.json"))?;
            concierge_sessions.push(serde_json::json!({
                "id": meta.get("id").cloned().unwrap_or(serde_json::Value::Null),
                "title": meta.get("title").cloned().unwrap_or(serde_json::Value::Null),
                "isSystem": meta.get("isSystem").cloned().unwrap_or(serde_json::Value::Bool(false)),
                "messages": messages,
                "updatedAt": meta.get("updatedAt").cloned().unwrap_or(serde_json::Value::Null),
            }));
        }
    }
    doc_value
        .as_object_mut()
        .unwrap()
        .insert("conciergeSessions".into(), serde_json::Value::Array(concierge_sessions));

    serde_json::from_value(doc_value).map_err(|e| format!("笔记本内容格式不匹配：{e}"))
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
        let (relative_raw, voice) = if let Some(rest) = entry_name.strip_prefix("attachments/files/") {
            (rest.to_string(), false)
        } else if let Some(rest) = entry_name.strip_prefix("audio/files/") {
            (rest.to_string(), true)
        } else {
            continue;
        };
        if entry.is_dir() {
            continue;
        }
        let Some(relative) = normalized_bundle_entry(&relative_raw) else {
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
        let destination = if voice {
            let name = relative
                .file_name()
                .ok_or_else(|| format!("无效的配音文件路径：{entry_name}"))?;
            workspace.join("voice").join(name)
        } else {
            workspace.join(relative)
        };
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
        let canonical_workspace = vault.confined_notebook_workspace(&doc.id);
        let display_workspace = vault.notebook_workspace_dir(&doc.id);
        for source in &mut doc.sources {
            source.file_path = source.file_path.as_deref().and_then(|raw| {
                let resolved = vault.confine_notebook_file(&doc.id, raw)?;
                let relative = resolved.strip_prefix(canonical_workspace.as_deref()?).ok()?;
                Some(display_workspace.join(relative).to_string_lossy().into_owned())
            });
        }
        vault.save_notebook(&doc).map_err(|e| e.to_string())
    })();
    if let Err(err) = written {
        let _ = vault.delete_notebook(&doc.id);
        return Err(err);
    }
    Ok(doc)
}

/// Export the active notebook as a v3 portable ZIP: home/working metadata,
/// per-session messages and steps, real .canvas/.mindmap/.slides/... files,
/// markdown notes, attachments, concierge sessions and cached narration audio.
#[tauri::command]
async fn export_notebook_file(
    app: AppHandle,
    state: State<'_, AppState>,
    document: CanvasDocument,
    output_path: String,
) -> Result<String, String> {
    let narration_texts = collect_narration_tts_texts(&document);
    let voice_files = state.speech.cached_tts_for_texts(&narration_texts).await;
    let bytes = notebook_export_bundle_with_voice(&document, &state.vault, &voice_files)?;
    write_export_bytes(&app, &output_path, &bytes)?;
    Ok(output_path)
}

/// Import a v3 ZIP bundle as a brand-new notebook. Deliberately no legacy
/// fallback: old JSON / old canvas.json-only ZIPs are rejected.
#[tauri::command]
async fn import_notebook_file(
    app: AppHandle,
    state: State<'_, AppState>,
    input_path: String,
) -> Result<CanvasDocument, String> {
    let bytes = read_notebook_input_bytes(&app, &input_path)?;
    if !(bytes.starts_with(b"PK\x03\x04") || bytes.starts_with(b"PK\x05\x06")) {
        return Err(
            "只支持新版 jingjing-notebook v3 ZIP；旧版 JSON / 旧 canvas.json 包不再兼容，请用新版重新导出"
                .into(),
        );
    }
    let doc = notebook_document_from_zip(&bytes)?;
    let doc = store_imported_notebook(&state.vault, doc, Some(&bytes))?;
    state.runtime.set_document(doc.clone()).await;
    Ok(doc)
}

#[cfg(test)]
mod notebook_transfer_tests {
    use super::*;

    fn transfer_root(label: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "jingjing-notebook-{label}-{}-{}",
            std::process::id(),
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or_default()
        ));
        let _ = std::fs::remove_dir_all(&root);
        root
    }

    fn message(id: &str, role: &str, text: &str) -> kernel_vault::SessionMessage {
        serde_json::from_value(serde_json::json!({
            "id": id,
            "role": role,
            "text": text,
            "createdAt": chrono::Utc::now(),
        }))
        .unwrap()
    }

    #[test]
    fn notebook_bundle_v3_roundtrips_structured_notebook() {
        let root = transfer_root("roundtrip");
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
        let mut stage = kernel_vault::SessionStageData {
            cards: original.cards.clone(),
            edges: original.edges.clone(),
            mindmap: original.mindmap.clone(),
            slide_deck: original.slide_deck.clone(),
            exam_paper: None,
            flashcard_deck: None,
            notes: original.notes.clone(),
            active_note_id: original.active_note_id.clone(),
            steps: vec![],
            step_histories: None,
            stage_files: None,
            stage_file_active_ids: None,
            stage_file_active_names: None,
            branches: vec![],
            pin_tags: vec![],
            ink_strokes: vec![],
            math_board: None,
        };
        // Same-type sibling files live inside the stage registry, not in the
        // public file index. They must still survive a ZIP v3 round-trip.
        let archived_sibling: kernel_vault::StageFileSnapshot =
            serde_json::from_value(serde_json::json!({
                "id": "sf-export-archived-canvas",
                "kind": "canvas",
                "fileName": "归档画布.canvas",
                "updatedAt": "2026-12-17T00:00:00Z",
                "cards": [],
                "edges": [],
                "pinTags": [],
                "inkStrokes": [],
                "steps": []
            }))
            .unwrap();
        stage.stage_files = Some(vec![archived_sibling.clone()]);
        stage.stage_file_active_ids = Some(std::collections::BTreeMap::from([(
            "canvas".to_string(),
            "sf-export-active-canvas".to_string(),
        )]));
        stage.stage_file_active_names = Some(std::collections::BTreeMap::from([(
            "canvas".to_string(),
            "导出画布.canvas".to_string(),
        )]));
        original.stage_files = Some(vec![archived_sibling]);
        original.stage_file_active_ids = Some(std::collections::BTreeMap::from([(
            "canvas".to_string(),
            "sf-export-active-canvas".to_string(),
        )]));
        original.stage_file_active_names = Some(std::collections::BTreeMap::from([(
            "canvas".to_string(),
            "导出画布.canvas".to_string(),
        )]));
        original.sessions.push(kernel_vault::StudySession {
            id: "sess-export".into(),
            title: "导出会话".into(),
            teaching_mode: kernel_vault::TeachingMode::CanvasStep,
            active_stage: kernel_vault::StageKind::Canvas,
            messages: vec![
                message("m-user", "user", "请给我讲这一节"),
                message("m-ai", "assistant", "好的，我们从定义开始。"),
            ],
            stage_data: Some(stage),
            view_state: Some(serde_json::json!({
                "stepMode": true,
                "activeStepIndex": 0,
                "focusBubble": "这段讲稿对应的配音文件应该随笔记本一起导出。",
            })),
            updated_at: chrono::Utc::now(),
        });
        original.concierge_sessions.push(kernel_vault::ConciergeSession {
            id: "concierge-academic".into(),
            title: "教务处".into(),
            is_system: false,
            messages: vec![message("c-1", "assistant", "已为你安排本周复习。")],
            updated_at: chrono::Utc::now(),
        });
        vault.save_notebook(&original).unwrap();

        let voice_files = vec![(
            "voice-roundtrip".to_string(),
            "audio/mpeg".to_string(),
            b"fake mp3 voice bytes".to_vec(),
        )];
        let bundle =
            notebook_export_bundle_with_voice(&original, &vault, &voice_files).unwrap();
        assert!(bundle.starts_with(b"PK\x03\x04"));
        {
            let mut archive =
                zip::ZipArchive::new(std::io::Cursor::new(bundle.as_slice())).unwrap();
            let names: Vec<String> = archive.file_names().map(String::from).collect();
            for expected in [
                "manifest.json",
                "home.json",
                "working.json",
                "attachments/index.json",
                "audio/index.json",
                "audio/files/voice-roundtrip.mp3",
                "sessions/study/sess-export/session.json",
                "sessions/study/sess-export/messages.json",
                "sessions/study/sess-export/steps.json",
                "sessions/study/sess-export/files/canvas/导出会话.canvas",
                "sessions/study/sess-export/files/mindmap/导出会话.mindmap",
                "sessions/study/sess-export/files/slides/导出会话.slides",
                "sessions/study/sess-export/files/notes/公式笔记.md",
                "attachments/files/sources/roundtrip-attachment.txt",
                "sessions/concierge/concierge-academic/session.json",
                "sessions/concierge/concierge-academic/messages.json",
            ] {
                assert!(
                    names.iter().any(|name| name == expected),
                    "missing archive entry {expected}; got {names:?}"
                );
            }
            assert!(!names.iter().any(|name| name == "canvas.json"));
            let manifest: serde_json::Value = read_zip_entry_json(&mut archive, "manifest.json").unwrap();
            assert_eq!(manifest["version"], 3);
            assert_eq!(manifest["counts"]["studySessions"], 1);
            assert_eq!(manifest["counts"]["conciergeSessions"], 1);
            assert_eq!(manifest["counts"]["notes"], 1);
            assert_eq!(manifest["counts"]["voiceFiles"], 1);
            let mut bundled_voice = Vec::new();
            {
                use std::io::Read;
                archive
                    .by_name("audio/files/voice-roundtrip.mp3")
                    .unwrap()
                    .read_to_end(&mut bundled_voice)
                    .unwrap();
            }
            assert_eq!(bundled_voice, b"fake mp3 voice bytes");
            let messages: serde_json::Value =
                read_zip_entry_json(&mut archive, "sessions/study/sess-export/messages.json").unwrap();
            assert_eq!(messages.as_array().unwrap().len(), 2);
            let mut bundle_note = String::new();
            {
                use std::io::Read;
                archive
                    .by_name("sessions/study/sess-export/files/notes/公式笔记.md")
                    .unwrap()
                    .read_to_string(&mut bundle_note)
                    .unwrap();
            }
            assert!(bundle_note.contains("\\frac13"));
        }

        let parsed = notebook_document_from_zip(&bundle).unwrap();
        assert_eq!(
            parsed.sources[0].file_path.as_deref(),
            Some("sources/roundtrip-attachment.txt")
        );
        assert_eq!(parsed.notes[0].file_name, "公式笔记.md");
        assert_eq!(parsed.sessions.len(), 1);
        assert_eq!(parsed.sessions[0].messages.len(), 2);
        assert_eq!(parsed.sessions[0].stage_data.as_ref().unwrap().notes[0].markdown, original.notes[0].markdown);
        let parsed_stage = parsed.sessions[0].stage_data.as_ref().unwrap();
        assert_eq!(
            parsed_stage.stage_files.as_ref().unwrap()[0].file_name,
            "归档画布.canvas"
        );
        assert_eq!(
            parsed_stage.stage_file_active_ids.as_ref().unwrap()["canvas"],
            "sf-export-active-canvas"
        );
        assert_eq!(
            parsed.stage_files.as_ref().unwrap()[0].id,
            "sf-export-archived-canvas"
        );
        assert_eq!(
            parsed.stage_file_active_names.as_ref().unwrap()["canvas"],
            "导出画布.canvas"
        );
        assert_eq!(parsed.concierge_sessions.len(), 1);
        assert_eq!(parsed.concierge_sessions[0].messages.len(), 1);

        let imported = store_imported_notebook(&vault, parsed, Some(&bundle)).unwrap();
        assert_ne!(imported.id, original.id);
        assert_eq!(imported.title, original.title);
        assert!(imported.active_session_id.is_none());
        assert_eq!(imported.notes[0].markdown, original.notes[0].markdown);
        assert_eq!(imported.sessions[0].title, "导出会话");
        assert_eq!(imported.sessions[0].messages.len(), 2);
        let imported_stage = imported.sessions[0].stage_data.as_ref().unwrap();
        assert_eq!(
            imported_stage.stage_files.as_ref().unwrap()[0].file_name,
            "归档画布.canvas"
        );
        assert_eq!(
            imported_stage.stage_file_active_ids.as_ref().unwrap()["canvas"],
            "sf-export-active-canvas"
        );
        let imported_source = imported.sources[0].file_path.as_deref().unwrap();
        assert!(imported_source.contains(&imported.id));
        assert_eq!(
            std::fs::read(imported_source).unwrap(),
            b"all attachments travel in the zip"
        );
        let loaded = vault.load_notebook(&imported.id).unwrap();
        assert_eq!(loaded.id, imported.id);
        assert_eq!(loaded.title, original.title);
        assert_eq!(loaded.sessions[0].messages.len(), 2);
        assert!(vault
            .list_notebooks()
            .unwrap()
            .iter()
            .any(|meta| meta.id == imported.id));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn notebook_import_rejects_invalid_and_old_bundles() {
        assert!(notebook_document_from_zip(b"{not-json").is_err());
        assert!(notebook_document_from_zip(b"not a zip").is_err());
        let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default();
        writer.start_file("manifest.json", options).unwrap();
        {
            use std::io::Write;
            writer
                .write_all(br#"{"format":"jingjing-academy-notebook","version":2}"#)
                .unwrap();
        }
        let old = writer.finish().unwrap().into_inner();
        let err = notebook_document_from_zip(&old).unwrap_err();
        assert!(err.contains("不支持的笔记本导出版本"), "unexpected error: {err}");

        let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default();
        writer.start_file("manifest.json", options).unwrap();
        {
            use std::io::Write;
            writer
                .write_all(br#"{"format":"jingjing-academy-notebook","version":3}"#)
                .unwrap();
        }
        let missing_home = writer.finish().unwrap().into_inner();
        assert!(notebook_document_from_zip(&missing_home)
            .unwrap_err()
            .contains("缺少条目"));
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
        let serialized = serde_json::to_string(&exported).unwrap();
        assert!(!serialized.contains("secret"));
        assert!(!serialized.contains(&root.to_string_lossy().to_string()));
        {
            let mut archive =
                zip::ZipArchive::new(std::io::Cursor::new(bundle.as_slice())).unwrap();
            let names: Vec<String> = archive.file_names().map(String::from).collect();
            assert!(names.iter().any(|name| name == "attachments/files/sources/inside.txt"));
            assert!(
                !names.iter().any(|name| name.contains("external") || name.contains("secret")),
                "unexpected archive entries: {names:?}"
            );
            let mut bundled = Vec::new();
            use std::io::Read;
            archive
                .by_name("attachments/files/sources/inside.txt")
                .unwrap()
                .read_to_end(&mut bundled)
                .unwrap();
            assert_eq!(bundled, b"inside bytes");
        }

        let imported = store_imported_notebook(&vault, exported, Some(&bundle)).unwrap();
        assert_ne!(imported.id, original.id);
        assert!(imported.sources[0].file_path.is_some());
        assert!(imported.sources[1..].iter().all(|source| source.file_path.is_none()));
        let imported_source = imported.sources[0].file_path.as_deref().unwrap();
        assert_eq!(std::fs::read(imported_source).unwrap(), b"inside bytes");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn failed_import_rolls_back_the_created_notebook() {
        let root = transfer_root("rollback");
        let vault = VaultStore::new(root.join("vault")).unwrap();
        let original = vault.create_notebook("原有笔记本").unwrap();
        let before = vault.list_notebooks().unwrap().len();

        let mut invalid = original.clone();
        invalid.id = "ignored".into();
        invalid.sessions.clear();
        invalid.sessions.push(kernel_vault::StudySession {
            id: "bad/session".into(),
            ..invalid_session_placeholder(&invalid)
        });
        assert!(store_imported_notebook(&vault, invalid, None).is_err());
        assert_eq!(vault.list_notebooks().unwrap().len(), before);

        // A malicious attachment path fails AFTER create_notebook and must roll back.
        let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default();
        writer.start_file("attachments/files/../../escape.txt", options).unwrap();
        {
            use std::io::Write;
            writer.write_all(b"must not be written").unwrap();
        }
        let bad_zip = writer.finish().unwrap().into_inner();
        let err = store_imported_notebook(&vault, original.clone(), Some(&bad_zip)).unwrap_err();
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

/// A Low-integrity process cannot write its Medium-integrity AppData and
/// WebView2 then fails before the frontend can show any error. The workspace's
/// inherited integrity label is outside the app's control, so production
/// Windows builds verify the real user-data location first and explain the
/// actionable fix (extract/run outside the Low workspace) instead of flashing.
#[cfg(all(target_os = "windows", not(debug_assertions)))]
fn guard_low_integrity_launch() {
    use std::io::ErrorKind;

    let Ok(local) = std::env::var("LOCALAPPDATA") else {
        return;
    };
    let app_dir = PathBuf::from(local).join("com.jingjing.academy");
    let probe = app_dir.join(format!(".launch-probe-{}", std::process::id()));
    let writable = std::fs::create_dir_all(&app_dir)
        .and_then(|_| std::fs::write(&probe, b"ok"))
        .map(|_| {
            let _ = std::fs::remove_file(&probe);
        });
    let blocked = matches!(
        &writable,
        Err(err) if err.kind() == ErrorKind::PermissionDenied
    );
    if !blocked {
        return;
    }

    use std::ffi::c_void;
    #[link(name = "user32")]
    unsafe extern "system" {
        fn MessageBoxW(hwnd: *mut c_void, text: *const u16, caption: *const u16, utype: u32) -> i32;
    }
    let text = "鲸鲸大学堂检测到当前程序正从低完整性目录直接运行（例如在工作区的 release 或 target 文件夹中双击 exe）。\n\nWindows 不允许它写入用户数据，WebView2 将闪退。\n\n请把便携 ZIP 完整解压到桌面或普通文件夹，再从解压后的文件夹启动 鲸鲸大学堂.exe；不要从工作区目录直接启动。\n\n错误代码：LOW_INTEGRITY_LAUNCH";
    let caption = "鲸鲸大学堂 · 请解压到普通文件夹后运行";
    let wide_text: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
    let wide_caption: Vec<u16> = caption.encode_utf16().chain(std::iter::once(0)).collect();
    // MB_OK | MB_ICONERROR | MB_TOPMOST | MB_SETFOREGROUND
    unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            wide_text.as_ptr(),
            wide_caption.as_ptr(),
            0x10 | 0x40000 | 0x10000,
        );
    }
    std::process::exit(1);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    kernel_auth::ensure_loopback_no_proxy();
    #[cfg(all(target_os = "windows", not(debug_assertions)))]
    guard_low_integrity_launch();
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
    get_session_telemetry,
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
            convert_tts_read_script,
            get_app_version,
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
