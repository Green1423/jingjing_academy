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

fn validated_speech_notebook_id(value: Option<&str>) -> Result<Option<&str>, String> {
    let normalized = value.map(str::trim).filter(|id| !id.is_empty());
    if let Some(notebook_id) = normalized {
        validate_storage_id("笔记本", notebook_id)?;
    }
    Ok(normalized)
}

fn validate_document_ids(doc: &CanvasDocument) -> Result<(), String> {
    validate_storage_id("笔记本", &doc.id)?;
    for sess in &doc.sessions {
        validate_storage_id("会话", &sess.id)?;
        if let Some(stage) = &sess.stage_data {
            for card in &stage.cards {
                validate_storage_id("卡片", &card.id)?;
            }
            for note in &stage.notes {
                validate_storage_id("笔记", &note.id)?;
            }
            for stage_file in stage.stage_files.iter().flatten() {
                validate_stage_file_ids(stage_file)?;
            }
            validate_stage_steps(&stage.steps)?;
        }
    }
    for source in &doc.sources {
        validate_storage_id("资料", &source.id)?;
    }
    for card in &doc.cards {
        validate_storage_id("卡片", &card.id)?;
    }
    for note in &doc.notes {
        validate_storage_id("笔记", &note.id)?;
    }
    for stage_file in doc.stage_files.iter().flatten() {
        validate_stage_file_ids(stage_file)?;
    }
    validate_stage_steps(&doc.steps)?;
    for concierge in &doc.concierge_sessions {
        validate_storage_id("教务处会话", &concierge.id)?;
    }
    Ok(())
}

fn validate_stage_steps(steps: &[kernel_vault::StepSnapshot]) -> Result<(), String> {
    for step in steps {
        for card in &step.cards {
            validate_storage_id("步骤卡片", &card.id)?;
        }
    }
    Ok(())
}

fn validate_stage_file_ids(stage_file: &kernel_vault::StageFileSnapshot) -> Result<(), String> {
    validate_storage_id("舞台文件", &stage_file.id)?;
    if let Some(cards) = &stage_file.cards {
        for card in cards {
            validate_storage_id("舞台卡片", &card.id)?;
        }
    }
    validate_stage_steps(&stage_file.steps)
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
async fn clear_custom_provider_key(
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<CustomProviderConfig>, String> {
    let res = state
        .auth
        .clear_custom_provider_key(&id)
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
    validate_storage_id("笔记本", &notebook_id)?;
    validate_storage_id("会话", &session_id)?;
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
    let vault = Arc::clone(&state.vault);
    tokio::task::spawn_blocking(move || vault.list_notebooks())
        .await.map_err(|e| e.to_string())?.map_err(|e| e.to_string())
}

#[tauri::command]
async fn load_notebook(
    state: State<'_, AppState>,
    notebook_id: String,
    snapshot_only: Option<bool>,
) -> Result<CanvasDocument, String> {
    validate_storage_id("笔记本", &notebook_id)?;
    if snapshot_only == Some(true) {
        // Exporting an inactive notebook must never switch the live runtime.
        let vault = Arc::clone(&state.vault);
        return tokio::task::spawn_blocking(move || vault.load_notebook(&notebook_id))
            .await
            .map_err(|e| format!("读取导出快照失败：{e}"))?
            .map_err(|e| e.to_string());
    }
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

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct RenameNotebookResult {
    notebooks: Vec<NotebookMeta>,
    document: CanvasDocument,
}

#[tauri::command]
async fn create_notebook(
    state: State<'_, AppState>,
    title: String,
) -> Result<CanvasDocument, String> {
    let vault = Arc::clone(&state.vault);
    let doc = tokio::task::spawn_blocking(move || vault.create_notebook(&title))
        .await.map_err(|e| e.to_string())?.map_err(|e| e.to_string())?;
    state
        .runtime
        .set_document(doc.clone())
        .await
        .map_err(|e| format!("创建笔记本后同步文档失败：{e}"))?;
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
async fn rename_notebook(
    state: State<'_, AppState>,
    notebook_id: String,
    title: String,
) -> Result<RenameNotebookResult, String> {
    validate_storage_id("笔记本", &notebook_id)?;
    let (notebooks, document) = state
        .runtime
        .rename_notebook(&notebook_id, &title)
        .await?;
    Ok(RenameNotebookResult {
        notebooks,
        document,
    })
}

#[tauri::command]
async fn save_document(
    state: State<'_, AppState>,
    document: CanvasDocument,
) -> Result<(), String> {
    validate_document_ids(&document)?;
    state.runtime.set_document(document).await
}

#[tauri::command]
async fn save_turn_progress(
    state: State<'_, AppState>,
    notebook_id: String,
    session_id: String,
    concierge: bool,
    attempt_id: String,
    assistant: kernel_vault::SessionMessage,
    stopped: bool,
) -> Result<(), String> {
    validate_storage_id("笔记本", &notebook_id)?;
    validate_storage_id("会话", &session_id)?;
    state.runtime.save_turn_progress(
        &notebook_id, &session_id, concierge, &attempt_id, assistant, stopped,
    ).await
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
) -> Result<usize, String> {
    validate_optional_storage_id("笔记本", notebook_id.as_deref())?;
    validate_optional_storage_id("会话", session_id.as_deref())?;
    let (tx, mut rx) = mpsc::channel::<RuntimeEvent>(64);
    let runtime = Arc::clone(&state.runtime);
    let retry = retry
        .unwrap_or(false)
        .then(|| retry_context.unwrap_or_default());
    let task = tokio::spawn(async move {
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
    let mut sent = 0;
    while let Some(ev) = rx.recv().await {
        on_event.send(ev).map_err(|_| "教学事件通道已关闭".to_owned())?;
        sent += 1;
    }
    task.await.map_err(|_| "教学回合异常结束".to_owned())?;
    // WebView channel payloads may arrive after the invoke reply.
    Ok(sent)
}

#[tauri::command]
async fn wait_prefetch_change(
    state: State<'_, AppState>,
    job_id: u64,
    phase: String,
) -> Result<Option<PrefetchRecordEvent>, String> {
    Ok(state.runtime.wait_prefetch_change(job_id, &phase).await)
}

#[tauri::command]
async fn flush_prefetch_chat(state: State<'_, AppState>) -> Result<(), String> {
    state.runtime.flush_prefetch_chat().await
}

#[tauri::command]
async fn read_prefetch_chat(
    state: State<'_, AppState>,
    job_id: u64,
    notebook_id: String,
    session_id: String,
    revision: u64,
    next_step_number: u32,
    cursor: usize,
) -> Result<Option<kernel_runtime::PrefetchChatProjection>, String> {
    validate_storage_id("笔记本", &notebook_id)?;
    validate_storage_id("会话", &session_id)?;
    Ok(state.runtime
        .read_prefetch_chat(job_id, &notebook_id, &session_id, revision, next_step_number, cursor)
        .await)
}

#[tauri::command]
async fn prefetch_next_step(
    state: State<'_, AppState>,
    prompt: String,
    notebook_id: Option<String>,
    session_id: Option<String>,
    expected_revision: u64,
    expected_next_step: u32,
) -> Result<kernel_runtime::PrefetchRegistration, String> {
    validate_optional_storage_id("笔记本", notebook_id.as_deref())?;
    validate_optional_storage_id("会话", session_id.as_deref())?;
    state.runtime
        .prefetch_next_step(prompt, notebook_id, session_id, expected_revision, expected_next_step)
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
) -> Result<usize, String> {
    validate_optional_storage_id("笔记本", notebook_id.as_deref())?;
    validate_optional_storage_id("会话", concierge_session_id.as_deref())?;
    let (tx, mut rx) = mpsc::channel::<RuntimeEvent>(64);
    let runtime = Arc::clone(&state.runtime);
    let retry = retry
        .unwrap_or(false)
        .then(|| retry_context.unwrap_or_default());
    let task = tokio::spawn(async move {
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
    let mut sent = 0;
    while let Some(ev) = rx.recv().await {
        on_event.send(ev).map_err(|_| "管家事件通道已关闭".to_owned())?;
        sent += 1;
    }
    task.await.map_err(|_| "管家回合异常结束".to_owned())?;
    Ok(sent)
}

#[tauri::command]
async fn extract_uploaded_file(
    state: State<'_, AppState>,
    file_name: String,
    bytes_base64: String,
) -> Result<String, String> {
    let vault = state.vault.clone();
    tokio::task::spawn_blocking(move || vault.extract_uploaded_base64(&file_name, &bytes_base64))
        .await
        .map_err(|e| format!("读取附件任务异常：{e}"))?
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
    state.speech.update_config(config).await?;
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
    notebook_id: Option<String>,
) -> Result<TtsResult, String> {
    let notebook_id = validated_speech_notebook_id(notebook_id.as_deref())?;
    let result = match notebook_id {
        Some(notebook_id) => {
            state
                .speech
                .synthesize_speech_for_notebook(&text, voice.as_deref(), notebook_id)
                .await
        }
        None => state.speech.synthesize_speech(&text, voice.as_deref()).await,
    };
    result.map_err(|e| e.to_string())
}

#[tauri::command]
async fn convert_tts_read_script(
    state: State<'_, AppState>,
    text: String,
    request_id: String,
) -> Result<TtsReadScript, String> {
    state.runtime.convert_narration_for_tts(&text, &request_id).await
}

#[tauri::command]
fn cancel_tts_read_script(
    state: State<'_, AppState>,
    request_ids: Vec<String>,
) -> Result<(), String> {
    state.runtime.cancel_tts_script_conversions(&request_ids);
    Ok(())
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

async fn lab_workspace(state: &AppState, notebook_id: Option<String>) -> Result<PathBuf, String> {
    let id = match notebook_id {
        Some(id) => id,
        None => state.runtime.get_document().await.id,
    };
    validate_storage_id("笔记本", &id)?;
    Ok(state.vault.root().join("notebooks").join(id))
}

#[tauri::command]
async fn lab_list(state: State<'_, AppState>, notebook_id: Option<String>) -> Result<Vec<kernel_tools::LabManifest>, String> {
    kernel_tools::lab_list(lab_workspace(&state, notebook_id).await?).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn lab_read(state: State<'_, AppState>, notebook_id: Option<String>, lab_id: String) -> Result<kernel_tools::Lab, String> {
    kernel_tools::lab_read(lab_workspace(&state, notebook_id).await?, lab_id).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn lab_delete(state: State<'_, AppState>, notebook_id: Option<String>, lab_id: String) -> Result<(), String> {
    kernel_tools::lab_delete(lab_workspace(&state, notebook_id).await?, lab_id).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn resolve_lab_test(state: State<'_, AppState>, request_id: String, result: kernel_tools::LabTestResult) -> Result<(), String> {
    validate_storage_id("实验测试请求", &request_id)?;
    state.runtime.resolve_lab_test(&request_id, result)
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

// Notebook ZIP import has no compressed, per-entry, entry-count, JSON-document
// or extracted-total caps. Only format/version, path safety and schema validity
// are checked; operators accept the memory use of importing trusted backups.

/// Deletes a temporary staging file even when a transfer returns early.
struct StagedFileGuard {
    path: PathBuf,
}

impl Drop for StagedFileGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

fn staging_file_path(directory: &std::path::Path, label: &str) -> Result<PathBuf, String> {
    std::fs::create_dir_all(directory).map_err(|e| format!("无法创建临时目录：{e}"))?;
    Ok(directory.join(format!("jingjing-{label}-{}.tmp", uuid::Uuid::new_v4())))
}

/// Stage a user-picked bundle as a seekable disk file. Regular paths are used
/// in place; Android SAF content URIs are streamed into a private temp file.
/// No bundle-size limit is imposed here: streaming turns memory from backup-size
/// to a small copy buffer, while actual storage failures surface normally.
fn stage_notebook_input(
    app: &AppHandle,
    input_path: &str,
    staging_dir: &std::path::Path,
) -> Result<(PathBuf, Option<StagedFileGuard>), String> {
    if !is_content_uri(input_path) {
        let path = PathBuf::from(input_path);
        let meta = std::fs::metadata(&path).map_err(|e| format!("无法读取所选文件：{e}"))?;
        if !meta.is_file() {
            return Err("所选笔记本文件不是普通文件".to_string());
        }
        return Ok((path, None));
    }
    use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};
    let url = tauri::Url::parse(input_path).map_err(|e| format!("导入地址不是有效的 URI：{e}"))?;
    let mut options = OpenOptions::new();
    options.read(true).write(false).create(false).truncate(false);
    let mut source = app
        .fs()
        .open(FilePath::Url(url), options)
        .map_err(|e| format!("无法打开所选文件（{input_path}）：{e}"))?;
    let path = staging_file_path(staging_dir, "import")?;
    let guard = StagedFileGuard { path: path.clone() };
    let mut output = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|e| format!("无法创建导入临时文件：{e}"))?;
    std::io::copy(&mut source, &mut output).map_err(|e| format!("暂存导入文件失败：{e}"))?;
    use std::io::Write as _;
    output.flush().map_err(|e| format!("暂存导入文件失败：{e}"))?;
    drop(output);
    Ok((path, Some(guard)))
}

/// Write export bytes to a regular filesystem path (desktop, and Android paths
/// that are not document-provider URIs).
fn write_export_to_path(output_path: &str, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let path = std::path::Path::new(output_path);
    let parent = path.parent().ok_or("导出文件路径无效")?;
    let temp = staging_file_path(parent, "artifact")?;
    let mut file = std::fs::File::create_new(&temp)
        .map_err(|e| format!("无法创建导出临时文件：{e}"))?;
    let _cleanup = StagedFileGuard { path: temp.clone() };
    let written = file.write_all(bytes).and_then(|_| file.sync_all());
    drop(file);
    written.and_then(|_| std::fs::rename(&temp, path))
        .map_err(|e| format!("无法写入导出文件 {}：{e}", path.display()))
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

#[cfg(target_os = "android")]
fn write_staged_export_to_content_uri(app: &AppHandle, output_path: &str, archive_path: &std::path::Path) -> Result<(), String> {
    use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};
    let url = tauri::Url::parse(output_path).map_err(|e| format!("导出地址不是有效的 URI：{e}"))?;
    let mut options = OpenOptions::new();
    options.read(false).write(true).truncate(true).create(false);
    let mut destination = app.fs().open(FilePath::Url(url), options)
        .map_err(|e| format!("无法打开导出文件（{output_path}）：{e}"))?;
    let mut source = std::fs::File::open(archive_path).map_err(|e| format!("无法读取导出临时文件：{e}"))?;
    std::io::copy(&mut source, &mut destination).map_err(|e| format!("写入导出文件失败（{output_path}）：{e}"))?;
    use std::io::Write as _;
    destination.flush().map_err(|e| format!("写入导出文件失败（{output_path}）：{e}"))?;
    Ok(())
}

#[cfg(not(target_os = "android"))]
fn write_staged_export_to_content_uri(_app: &AppHandle, output_path: &str, _archive_path: &std::path::Path) -> Result<(), String> {
    Err(format!("当前平台不支持通过 content:// 地址导出：{output_path}"))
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
    html: Option<String>,
) -> Result<String, String> {
    if format == "html" {
        let html = html.filter(|s| s.starts_with("<!doctype html>") && s.len() <= 4 * 1024 * 1024)
            .ok_or("实验 HTML 无效")?;
        if !is_content_uri(&output_path) && !output_path.to_ascii_lowercase().ends_with(".html") {
            return Err("请使用 .html 扩展名".into());
        }
        return tokio::task::spawn_blocking(move || {
            write_export_bytes(&app, &output_path, html.as_bytes())?;
            Ok(output_path)
        }).await.map_err(|e| e.to_string())?;
    }
    let doc = state.runtime.get_document().await;
    let workspace = if format == "pptx" {
        state.vault.confined_notebook_workspace(&doc.id)
    } else {
        None
    };

    tokio::task::spawn_blocking(move || {
        match format.as_str() {
            "pptx" => {
                // Slide image `src` values may come from imported notebooks, so local
                // files are embedded only when they canonicalize inside this
                // notebook's workspace (inline data: URLs keep working).
                let deck = kernel_tools::slide_deck_for_export(doc);
                let bytes = export_slide_deck_pptx_within(&deck, workspace.as_deref())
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
    })
    .await
    .map_err(|e| e.to_string())?
}

const NOTEBOOK_BUNDLE_FORMAT: &str = "jingjing-academy-notebook";
const NOTEBOOK_BUNDLE_VERSION: u32 = 4;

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

/// Produce a case-insensitively unique archive path segment within one directory.
fn unique_archive_segment(
    used: &mut std::collections::HashSet<String>,
    raw: &str,
    fallback: &str,
) -> String {
    let base = safe_archive_segment(raw, fallback);
    let mut candidate = base.clone();
    let mut bump = 1usize;
    while !used.insert(candidate.to_ascii_lowercase()) {
        bump += 1;
        candidate = format!("{base}-{bump}");
    }
    candidate
}

fn study_session_dir_name(
    used: &mut std::collections::HashSet<String>,
    title: &str,
    id: &str,
) -> String {
    let slug: String = safe_archive_segment(title, "session").chars().take(40).collect();
    let id_clean = safe_archive_segment(id, "id");
    let id_short: String = id_clean
        .chars()
        .rev()
        .take(8)
        .collect::<String>()
        .chars()
        .rev()
        .collect();
    unique_archive_segment(used, &format!("{slug}-{id_short}"), "session")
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

/// Skip internal Vault persistence caches that already live inside structured
/// JSON/stage files (or leftover audio staging directories from failed imports).
fn is_internal_workspace_cache(rel: &std::path::Path) -> bool {
    let parts: Vec<String> = rel
        .components()
        .filter_map(|c| match c {
            std::path::Component::Normal(part) => Some(part.to_string_lossy().to_ascii_lowercase()),
            _ => None,
        })
        .collect();
    match parts.as_slice() {
        [first, second, ..] if first == "labs" && (second.starts_with(".new-") || second.starts_with(".old-")) => true,
        [first] if first == "canvas.json" || first == "cards" || first == "voice" => true,
        [first, ..] if first == "cards" || first == "voice" => true,
        [first, _, third, ..] if first == "sessions" && third == "cards" => true,
        _ => false,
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
        if is_internal_workspace_cache(rel) {
            continue;
        }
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
        } else if file_type.is_file() {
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
        if is_internal_workspace_cache(&clean) {
            source.file_path = None;
            continue;
        }
        source.file_path = Some(clean.to_string_lossy().replace('\\', "/"));
    }
    Ok((doc, files))
}

fn should_store_uncompressed(path: &str) -> bool {
    let ext = path.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    matches!(
        ext.as_str(),
        "pdf"
            | "png"
            | "jpg"
            | "jpeg"
            | "webp"
            | "gif"
            | "avif"
            | "mp4"
            | "webm"
            | "mov"
            | "mkv"
            | "mp3"
            | "ogg"
            | "opus"
            | "m4a"
            | "aac"
            | "flac"
            | "zip"
            | "gz"
            | "bz2"
            | "xz"
            | "7z"
            | "zst"
    )
}

fn zip_options_for_path(path: &str) -> zip::write::SimpleFileOptions {
    let method = if should_store_uncompressed(path) {
        zip::CompressionMethod::Stored
    } else {
        zip::CompressionMethod::Deflated
    };
    // ZIP64 entry flag avoids a 4 GiB per-file failure for uncapped attachments.
    zip::write::SimpleFileOptions::default()
        .compression_method(method)
        .large_file(true)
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

fn bundle_json_compact(value: &serde_json::Value) -> Result<Vec<u8>, String> {
    serde_json::to_vec(value).map_err(|e| e.to_string())
}

fn bundle_json_pretty(value: &serde_json::Value) -> Result<Vec<u8>, String> {
    serde_json::to_vec_pretty(value).map_err(|e| e.to_string())
}

fn workspace_json_of_doc(doc: &CanvasDocument) -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({
        "cards": doc.cards,
        "edges": doc.edges,
        "mindmap": doc.mindmap,
        "slideDeck": doc.slide_deck,
        "flashcardDeck": doc.flashcard_deck,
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
    }))
}

fn workspace_json_of_stage(stage: &kernel_vault::SessionStageData) -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({
        "cards": stage.cards,
        "edges": stage.edges,
        "mindmap": stage.mindmap,
        "slideDeck": stage.slide_deck,
        "flashcardDeck": stage.flashcard_deck,
        "notes": stage.notes,
        "activeNoteId": stage.active_note_id,
        "steps": stage.steps,
        "stepHistories": stage.step_histories,
        "branches": stage.branches,
        "pinTags": stage.pin_tags,
        "inkStrokes": stage.ink_strokes,
        "mathBoard": stage.math_board,
        "stageFiles": stage.stage_files,
        "stageFileActiveIds": stage.stage_file_active_ids,
        "stageFileActiveNames": stage.stage_file_active_names,
    }))
}

fn stage_kind_folder_and_ext(kind: &kernel_vault::StageKind) -> (&'static str, &'static str, &'static str) {
    match kind {
        kernel_vault::StageKind::Canvas => ("canvas", "canvas", "canvas"),
        kernel_vault::StageKind::Mindmap => ("mindmap", "mindmap", "mindmap"),
        kernel_vault::StageKind::Slide => ("slides", "slides", "slides"),
        kernel_vault::StageKind::Math => ("math", "mathboard", "mathboard"),
        kernel_vault::StageKind::Flashcard => ("flashcards", "flashcards", "flashcards"),
        _ => ("other", "json", "other"),
    }
}

fn build_bundle_readme(title: &str, exported_at: &str) -> String {
    format!(
        "# {title}\n\n\
         本归档由 **鲸鲸大学堂** 导出（格式 `{NOTEBOOK_BUNDLE_FORMAT}`，版本 `v{NOTEBOOK_BUNDLE_VERSION}`）。\n\
         导出时间：{exported_at}\n\n\
         ## 目录结构\n\
         - `manifest.json`：归档总清单与统计信息\n\
         - `notebook.json`：笔记本元信息（主题、纸纹、当前活动会话引用）\n\
         - `plan/`：课程进度（`topics.json`、`focus_lessons.json`、`schedules.json`）\n\
         - `sources/`：学习资料索引、`files/` 原始附件与 `extracted/` 提取正文\n\
         - `exams/`：本笔记本试题集（每套试卷独立 JSON）\n\
         - `sessions/study/`：各学习会话（元信息、消息、`timeline/` 时间线、`stage/` 独立阶段文件与 `.md` 笔记）\n\
         - `sessions/concierge/`：学习管家会话\n\
         - `annotations/`：批注文件（如存在）\n\
         - `attachments/`：其他非资料附件（如存在；不包含本地 `cards/` 与 `voice/` 缓存）\n\
         - `audio/`：随本笔记本导出的 TTS 语音缓存（`index.json` 与 `clips/`）\n\n\
         ## 恢复方式\n\
         在鲸鲸大学堂侧边栏点击「导入笔记本」，选择本 `.zip` 文件即可作为一本新笔记本完整恢复。\n"
    )
}

fn audio_extension(mime: &str) -> &'static str {
    match mime.split(';').next().unwrap_or("").trim() {
        "audio/mpeg" | "audio/mp3" => "mp3",
        "audio/wav" | "audio/x-wav" => "wav",
        "audio/ogg" => "ogg",
        "audio/webm" => "webm",
        "audio/aac" => "aac",
        "audio/opus" => "opus",
        "audio/flac" | "audio/x-flac" => "flac",
        "audio/mp4" | "audio/m4a" => "m4a",
        _ => "bin",
    }
}

#[cfg(test)]
fn notebook_export_bundle(
    document: &CanvasDocument,
    vault: &VaultStore,
) -> Result<Vec<u8>, String> {
    notebook_export_bundle_with_voice(document, vault, &[])
}

#[cfg(test)]
fn notebook_export_bundle_with_voice(
    document: &CanvasDocument,
    vault: &VaultStore,
    voice_files: &[(String, String, Vec<u8>)],
) -> Result<Vec<u8>, String> {
    let root = std::env::temp_dir().join(format!("jingjing-export-helper-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let mut cached = Vec::new();
    for (index, (key, mime, bytes)) in voice_files.iter().enumerate() {
        let path = root.join(format!("voice-{index}.bin"));
        std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
        cached.push(kernel_speech::CachedTtsFile {
            key: key.clone(), mime_type: mime.clone(), path, size_bytes: bytes.len() as u64,
        });
    }
    let result = (|| {
        let output = root.join("bundle.zip");
        let file = std::fs::File::create(&output).map_err(|e| e.to_string())?;
        write_notebook_export_zip(file, document, vault, &cached)?;
        std::fs::read(&output).map_err(|e| e.to_string())
    })();
    let _ = std::fs::remove_dir_all(&root);
    result
}

/// Stream all v4 archive entries to a seekable writer.
/// Metadata/notes/stage files are structured and deduplicated (no Vault `cards/`
/// or `voice/` caches, no redundant `working.json` when the active session owns
/// the workspace). Attachments and cached TTS clips stream straight from disk,
/// with already-compressed media stored uncompressed (`Stored`).
fn write_notebook_export_zip<W: std::io::Write + std::io::Seek>(
    writer: W,
    document: &CanvasDocument,
    vault: &VaultStore,
    voice_files: &[kernel_speech::CachedTtsFile],
) -> Result<W, String> {
    let (doc, portable_files) = build_portable_export(document, vault)?;
    let exported_at = chrono::Utc::now().to_rfc3339();
    let mut entries: Vec<(String, Vec<u8>)> = Vec::new();
    entries.push((
        "README.md".into(),
        build_bundle_readme(&doc.title, &exported_at).into_bytes(),
    ));

    // Classify workspace disk files cleanly into sources/files, annotations/files,
    // or attachments/files (internal caches were already filtered out).
    let mut source_file_index: Vec<serde_json::Value> = Vec::new();
    let mut annotation_index: Vec<serde_json::Value> = Vec::new();
    let mut attachment_index: Vec<serde_json::Value> = Vec::new();
    let mut disk_entries: Vec<(String, PathBuf)> = Vec::new();
    for (relative, absolute) in portable_files {
        let rel = relative.to_string_lossy().replace('\\', "/");
        let size = std::fs::metadata(&absolute).map(|m| m.len()).unwrap_or(0);
        let name = relative
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("file");
        let (archive_path, target_index) = if let Some(rest) = rel.strip_prefix("sources/") {
            (format!("sources/files/{rest}"), &mut source_file_index)
        } else if let Some(rest) = rel.strip_prefix("annotations/") {
            (format!("annotations/files/{rest}"), &mut annotation_index)
        } else {
            (format!("attachments/files/{rel}"), &mut attachment_index)
        };
        target_index.push(serde_json::json!({
            "file": archive_path,
            "originalPath": rel,
            "name": name,
            "sizeBytes": size,
        }));
        disk_entries.push((archive_path, absolute));
    }

    // Sources domain: metadata in sources/index.json, extracted text in sources/extracted/*.txt
    let mut sources_meta: Vec<serde_json::Value> = Vec::new();
    let mut used_source_ids = std::collections::HashSet::new();
    for source in &doc.sources {
        let extracted_file = if source.content.is_empty() {
            serde_json::Value::Null
        } else {
            let sid = unique_archive_segment(&mut used_source_ids, &source.id, "source");
            let path = format!("sources/extracted/{sid}.txt");
            entries.push((path.clone(), source.content.as_bytes().to_vec()));
            serde_json::Value::String(path)
        };
        sources_meta.push(serde_json::json!({
            "id": source.id,
            "title": source.title,
            "kind": source.kind,
            "filePath": source.file_path,
            "extractedFile": extracted_file,
            "sizeBytes": source.size_bytes,
            "mimeType": source.mime_type,
            "addedAt": source.added_at,
        }));
    }
    entries.push((
        "sources/index.json".into(),
        bundle_json_compact(&serde_json::json!({
            "entries": sources_meta,
            "files": source_file_index,
        }))?,
    ));

    // Plan domain: topics / focus lessons / schedules separated cleanly
    entries.push((
        "plan/topics.json".into(),
        bundle_json_compact(&serde_json::to_value(&doc.topics).map_err(|e| e.to_string())?)?,
    ));
    entries.push((
        "plan/focus_lessons.json".into(),
        bundle_json_compact(&serde_json::to_value(&doc.focus_lessons).map_err(|e| e.to_string())?)?,
    ));
    entries.push((
        "plan/schedules.json".into(),
        bundle_json_compact(&serde_json::to_value(&doc.schedules).map_err(|e| e.to_string())?)?,
    ));

    // Exams domain: one JSON per paper under exams/
    let mut exam_index: Vec<serde_json::Value> = Vec::new();
    let mut used_exam_ids = std::collections::HashSet::new();
    for paper in &doc.exam_papers {
        let eid = unique_archive_segment(&mut used_exam_ids, &paper.id, "exam");
        let path = format!("exams/{eid}.json");
        entries.push((
            path.clone(),
            bundle_json_compact(&serde_json::to_value(paper).map_err(|e| e.to_string())?)?,
        ));
        exam_index.push(serde_json::json!({
            "id": paper.id,
            "title": paper.title,
            "file": path,
        }));
    }
    entries.push((
        "exams/index.json".into(),
        bundle_json_compact(&serde_json::json!({ "entries": exam_index }))?,
    ));

    // Workspace projection: avoid duplicating the active session's stageData.
    let doc_workspace = workspace_json_of_doc(&doc)?;
    let matching_session_id = doc.active_session_id.as_deref().and_then(|active_id| {
        let sess = doc.sessions.iter().find(|s| s.id == active_id)?;
        let stage = sess.stage_data.as_ref()?;
        let stage_ws = workspace_json_of_stage(stage).ok()?;
        (stage_ws == doc_workspace).then(|| active_id.to_string())
    });
    let workspace_source = if let Some(ref sid) = matching_session_id {
        serde_json::json!({
            "mode": "session",
            "sessionId": sid,
        })
    } else {
        entries.push(("workspace.json".into(), bundle_json_compact(&doc_workspace)?));
        serde_json::json!({
            "mode": "standalone",
            "file": "workspace.json",
        })
    };

    // Lightweight notebook metadata
    let mut notebook_meta = serde_json::json!({
        "id": doc.id,
        "title": doc.title,
        "revision": doc.revision,
        "paperTheme": doc.paper_theme,
        "paperPattern": doc.paper_pattern,
        "activeSessionId": doc.active_session_id,
        "activeConciergeSessionId": doc.active_concierge_session_id,
        "workspaceSource": workspace_source,
    });
    if let Some(ref req) = doc.teaching_requirements {
        if !req.trim().is_empty() {
            notebook_meta.as_object_mut().unwrap().insert(
                "teachingRequirements".into(),
                serde_json::Value::String(req.clone()),
            );
        }
    }
    if !doc.concierge_messages.is_empty() {
        notebook_meta.as_object_mut().unwrap().insert(
            "conciergeMessages".into(),
            serde_json::to_value(&doc.concierge_messages).map_err(|e| e.to_string())?,
        );
    }
    entries.push(("notebook.json".into(), bundle_json_compact(&notebook_meta)?));

    // Study sessions: readable + collision-deduped folder names, split timeline/,
    // and standalone stage/ files (including every archived StageFileSnapshot).
    let mut study_index: Vec<serde_json::Value> = Vec::new();
    let mut used_study_dirs = std::collections::HashSet::new();
    let mut study_session_count = 0usize;
    let mut step_count = 0usize;
    let mut note_count = 0usize;
    for session in &doc.sessions {
        study_session_count += 1;
        let dir_name = study_session_dir_name(&mut used_study_dirs, &session.title, &session.id);
        let dir = format!("sessions/study/{dir_name}");
        let slug: String = safe_archive_segment(&session.title, "讲义").chars().take(40).collect();
        let mut active_files: Vec<serde_json::Value> = Vec::new();
        let mut archived_files: Vec<serde_json::Value> = Vec::new();
        let mut notes_index: Vec<serde_json::Value> = Vec::new();
        let mut timeline_meta = serde_json::Map::new();
        let mut stage_meta = serde_json::Map::new();
        let has_stage = session.stage_data.is_some();

        if let Some(stage) = &session.stage_data {
            let canvas_path = format!("{dir}/stage/canvas/active-{slug}.canvas");
            entries.push((
                canvas_path.clone(),
                bundle_json_compact(&serde_json::json!({
                    "kind": "canvas",
                    "cards": stage.cards,
                    "edges": stage.edges,
                    "pinTags": stage.pin_tags,
                    "inkStrokes": stage.ink_strokes,
                }))?,
            ));
            active_files.push(serde_json::json!({"kind": "canvas", "file": canvas_path}));

            let mindmap_path = format!("{dir}/stage/mindmap/active-{slug}.mindmap");
            entries.push((
                mindmap_path.clone(),
                bundle_json_compact(&serde_json::to_value(&stage.mindmap).map_err(|e| e.to_string())?)?,
            ));
            active_files.push(serde_json::json!({"kind": "mindmap", "file": mindmap_path}));

            let slides_path = format!("{dir}/stage/slides/active-{slug}.slides");
            entries.push((
                slides_path.clone(),
                bundle_json_compact(&serde_json::to_value(&stage.slide_deck).map_err(|e| e.to_string())?)?,
            ));
            active_files.push(serde_json::json!({"kind": "slides", "file": slides_path}));

            if let Some(deck) = &stage.flashcard_deck {
                let flashcards_path = format!("{dir}/stage/flashcards/active-{slug}.flashcards");
                entries.push((
                    flashcards_path.clone(),
                    bundle_json_compact(&serde_json::to_value(deck).map_err(|e| e.to_string())?)?,
                ));
                active_files.push(serde_json::json!({"kind": "flashcards", "file": flashcards_path}));
            }
            if let Some(board) = &stage.math_board {
                let math_path = format!("{dir}/stage/math/active-{slug}.mathboard");
                entries.push((math_path.clone(), bundle_json_compact(board)?));
                active_files.push(serde_json::json!({"kind": "mathboard", "file": math_path}));
            }

            // Expand archived StageFileSnapshots into real standalone files under stage/<kind>/
            if let Some(files) = &stage.stage_files {
                let mut used_archived = std::collections::HashSet::new();
                for sf in files {
                    let (folder, ext, kind_tag) = stage_kind_folder_and_ext(&sf.kind);
                    let id_seg = safe_archive_segment(&sf.id, "file");
                    let name_stem = sf
                        .file_name
                        .rsplit_once('.')
                        .map(|(s, _)| s)
                        .unwrap_or(&sf.file_name);
                    let stem: String = safe_archive_segment(name_stem, "file").chars().take(40).collect();
                    let unique_name = unique_archive_segment(
                        &mut used_archived,
                        &format!("{id_seg}-{stem}"),
                        "file",
                    );
                    let payload_path = format!("{dir}/stage/{folder}/{unique_name}.{ext}");
                    let mut wrote_payload = false;
                    let payload_value = match sf.kind {
                        kernel_vault::StageKind::Canvas => {
                            let mut obj = serde_json::Map::new();
                            obj.insert("kind".into(), serde_json::json!("canvas"));
                            if let Some(v) = &sf.cards {
                                obj.insert("cards".into(), serde_json::to_value(v).map_err(|e| e.to_string())?);
                            }
                            if let Some(v) = &sf.edges {
                                obj.insert("edges".into(), serde_json::to_value(v).map_err(|e| e.to_string())?);
                            }
                            if let Some(v) = &sf.pin_tags {
                                obj.insert("pinTags".into(), serde_json::to_value(v).map_err(|e| e.to_string())?);
                            }
                            if let Some(v) = &sf.ink_strokes {
                                obj.insert("inkStrokes".into(), serde_json::to_value(v).map_err(|e| e.to_string())?);
                            }
                            (!obj.is_empty()).then_some(serde_json::Value::Object(obj))
                        }
                        kernel_vault::StageKind::Mindmap => sf
                            .mindmap
                            .as_ref()
                            .map(serde_json::to_value)
                            .transpose()
                            .map_err(|e| e.to_string())?,
                        kernel_vault::StageKind::Slide => sf
                            .slide_deck
                            .as_ref()
                            .map(serde_json::to_value)
                            .transpose()
                            .map_err(|e| e.to_string())?,
                        kernel_vault::StageKind::Math => sf.math_board.clone(),
                        kernel_vault::StageKind::Flashcard => sf
                            .flashcard_deck
                            .as_ref()
                            .map(serde_json::to_value)
                            .transpose()
                            .map_err(|e| e.to_string())?,
                        _ => {
                            let mut full = serde_json::to_value(sf).map_err(|e| e.to_string())?;
                            if let Some(map) = full.as_object_mut() {
                                map.remove("steps");
                            }
                            Some(full)
                        }
                    };
                    if let Some(val) = payload_value {
                        entries.push((payload_path.clone(), bundle_json_compact(&val)?));
                        wrote_payload = true;
                    }
                    let steps_file = if sf.steps.is_empty() {
                        serde_json::Value::Null
                    } else {
                        let s_path = format!("{dir}/timeline/archived/{id_seg}.json");
                        entries.push((
                            s_path.clone(),
                            bundle_json_compact(&serde_json::to_value(&sf.steps).map_err(|e| e.to_string())?)?,
                        ));
                        serde_json::Value::String(s_path)
                    };
                    step_count += sf.steps.len();
                    archived_files.push(serde_json::json!({
                        "id": sf.id,
                        "kind": sf.kind,
                        "kindTag": kind_tag,
                        "fileName": sf.file_name,
                        "updatedAt": sf.updated_at,
                        "file": if wrote_payload { serde_json::Value::String(payload_path) } else { serde_json::Value::Null },
                        "stepsFile": steps_file,
                    }));
                }
            }
            if let Some(ids) = &stage.stage_file_active_ids {
                stage_meta.insert(
                    "stageFileActiveIds".into(),
                    serde_json::to_value(ids).map_err(|e| e.to_string())?,
                );
            }
            if let Some(names) = &stage.stage_file_active_names {
                stage_meta.insert(
                    "stageFileActiveNames".into(),
                    serde_json::to_value(names).map_err(|e| e.to_string())?,
                );
            }

            // Split timeline/ into active / histories / branches
            let active_steps_path = format!("{dir}/timeline/active.json");
            entries.push((
                active_steps_path.clone(),
                bundle_json_compact(&serde_json::to_value(&stage.steps).map_err(|e| e.to_string())?)?,
            ));
            timeline_meta.insert("active".into(), serde_json::Value::String(active_steps_path));
            step_count += stage.steps.len();

            if let Some(histories) = &stage.step_histories {
                let histories_path = format!("{dir}/timeline/histories.json");
                entries.push((
                    histories_path.clone(),
                    bundle_json_compact(&serde_json::to_value(histories).map_err(|e| e.to_string())?)?,
                ));
                timeline_meta.insert("histories".into(), serde_json::Value::String(histories_path));
                for list in histories.values() {
                    step_count += list.len();
                }
            }

            let branches_path = format!("{dir}/timeline/branches.json");
            entries.push((
                branches_path.clone(),
                bundle_json_compact(&serde_json::to_value(&stage.branches).map_err(|e| e.to_string())?)?,
            ));
            timeline_meta.insert("branches".into(), serde_json::Value::String(branches_path));

            // Real Markdown notes under stage/notes/
            let mut used_note_names = std::collections::HashSet::new();
            for note in &stage.notes {
                let raw_name = safe_archive_segment(&note.file_name, "note");
                let stem = raw_name
                    .strip_suffix(".md")
                    .or_else(|| raw_name.strip_suffix(".MD"))
                    .unwrap_or(&raw_name);
                let unique_stem = unique_archive_segment(&mut used_note_names, stem, "note");
                let note_path = format!("{dir}/stage/notes/{unique_stem}.md");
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
            "activeFiles": active_files,
            "archivedFiles": archived_files,
            "stageMeta": stage_meta,
            "timeline": timeline_meta,
            "notes": notes_index,
            "activeNoteId": session.stage_data.as_ref().and_then(|s| s.active_note_id.clone()),
        });
        entries.push((format!("{dir}/session.json"), bundle_json_compact(&meta)?));
        entries.push((
            format!("{dir}/messages.json"),
            bundle_json_compact(&serde_json::to_value(&session.messages).map_err(|e| e.to_string())?)?,
        ));
        study_index.push(serde_json::json!({
            "id": session.id,
            "title": session.title,
            "path": format!("{dir}/session.json"),
        }));
    }

    // Concierge sessions
    let mut concierge_index: Vec<serde_json::Value> = Vec::new();
    let mut used_concierge_dirs = std::collections::HashSet::new();
    let mut concierge_session_count = 0usize;
    for session in &doc.concierge_sessions {
        concierge_session_count += 1;
        let cid = unique_archive_segment(&mut used_concierge_dirs, &session.id, "concierge");
        let dir = format!("sessions/concierge/{cid}");
        entries.push((
            format!("{dir}/session.json"),
            bundle_json_compact(&serde_json::json!({
                "id": session.id,
                "title": session.title,
                "isSystem": session.is_system,
                "updatedAt": session.updated_at,
            }))?,
        ));
        entries.push((
            format!("{dir}/messages.json"),
            bundle_json_compact(&serde_json::to_value(&session.messages).map_err(|e| e.to_string())?)?,
        ));
        concierge_index.push(serde_json::json!({
            "id": session.id,
            "title": session.title,
            "path": format!("{dir}/session.json"),
        }));
    }

    let mut audio_index: Vec<serde_json::Value> = Vec::new();
    let mut audio_entries: Vec<(String, PathBuf)> = Vec::new();
    for clip in voice_files {
        let key = &clip.key;
        let ext = audio_extension(&clip.mime_type);
        let archive_path = format!("audio/clips/{key}.{ext}");
        audio_index.push(serde_json::json!({
            "file": archive_path,
            "key": key,
            "mimeType": clip.mime_type,
            "sizeBytes": clip.size_bytes,
        }));
        audio_entries.push((archive_path, clip.path.clone()));
    }

    if !annotation_index.is_empty() {
        entries.push((
            "annotations/index.json".into(),
            bundle_json_compact(&serde_json::json!({ "entries": annotation_index }))?,
        ));
    }
    if !attachment_index.is_empty() {
        entries.push((
            "attachments/index.json".into(),
            bundle_json_compact(&serde_json::json!({ "entries": attachment_index }))?,
        ));
    }
    entries.push((
        "audio/index.json".into(),
        bundle_json_compact(&serde_json::json!({ "entries": audio_index }))?,
    ));

    let manifest = serde_json::json!({
        "format": NOTEBOOK_BUNDLE_FORMAT,
        "version": NOTEBOOK_BUNDLE_VERSION,
        "exportedAt": exported_at,
        "title": doc.title,
        "notebook": "notebook.json",
        "readme": "README.md",
        "plan": {
            "topics": "plan/topics.json",
            "focusLessons": "plan/focus_lessons.json",
            "schedules": "plan/schedules.json",
        },
        "sourcesIndex": "sources/index.json",
        "examsIndex": "exams/index.json",
        "sessions": {
            "study": study_index,
            "concierge": concierge_index,
        },
        "annotationsIndex": if annotation_index.is_empty() { serde_json::Value::Null } else { serde_json::json!("annotations/index.json") },
        "attachmentsIndex": if attachment_index.is_empty() { serde_json::Value::Null } else { serde_json::json!("attachments/index.json") },
        "audioIndex": "audio/index.json",
        "counts": {
            "studySessions": study_session_count,
            "conciergeSessions": concierge_session_count,
            "steps": step_count,
            "notes": note_count,
            "examPapers": doc.exam_papers.len(),
            "sources": doc.sources.len(),
            "sourceFiles": source_file_index.len(),
            "annotations": annotation_index.len(),
            "attachments": attachment_index.len(),
            "voiceFiles": voice_files.len(),
        },
    });
    let manifest_json = bundle_json_pretty(&manifest)?;

    let mut zip = zip::ZipWriter::new(writer);
    zip_write_entry(&mut zip, "manifest.json", &manifest_json, zip_options_for_path("manifest.json"))?;
    for (name, bytes) in &entries {
        zip_write_entry(&mut zip, name, bytes, zip_options_for_path(name))?;
    }
    disk_entries.sort_by(|a, b| a.0.cmp(&b.0));
    for (archive_path, absolute) in disk_entries {
        let opts = zip_options_for_path(&archive_path);
        zip_write_disk_file(&mut zip, &archive_path, &absolute, opts)?;
    }
    for (archive_path, absolute) in audio_entries {
        let opts = zip_options_for_path(&archive_path);
        zip_write_disk_file(&mut zip, &archive_path, &absolute, opts)?;
    }
    let writer = zip.finish().map_err(|e| format!("写入笔记本 ZIP 失败：{e}"))?;
    Ok(writer)
}

fn zip_write_disk_file<W: std::io::Write + std::io::Seek>(
    zip: &mut zip::ZipWriter<W>,
    name: &str,
    source: &std::path::Path,
    options: zip::write::SimpleFileOptions,
) -> Result<(), String> {
    let mut file = std::fs::File::open(source)
        .map_err(|e| format!("无法读取待打包文件 {}：{e}", source.display()))?;
    zip.start_file(name, options).map_err(|e| format!("写入 ZIP 条目 {name} 失败：{e}"))?;
    std::io::copy(&mut file, zip).map_err(|e| format!("流式压缩 {name} 失败：{e}"))?;
    Ok(())
}

fn read_zip_entry_bytes<R: std::io::Read + std::io::Seek>(
    archive: &mut zip::ZipArchive<R>,
    name: &str,
) -> Result<Vec<u8>, String> {
    use std::io::Read as _;
    let mut entry = archive
        .by_name(name)
        .map_err(|_| format!("新版笔记本 ZIP 缺少条目：{name}"))?;
    let mut bytes = Vec::new();
    entry.read_to_end(&mut bytes).map_err(|e| format!("读取{name}失败：{e}"))?;
    Ok(bytes)
}

fn read_zip_entry_json<R: std::io::Read + std::io::Seek>(
    archive: &mut zip::ZipArchive<R>,
    name: &str,
) -> Result<serde_json::Value, String> {
    let bytes = read_zip_entry_bytes(archive, name)?;
    serde_json::from_slice(&bytes).map_err(|e| format!("{name} 不是有效 JSON：{e}"))
}

fn checked_bundle_path<'a>(path: &'a str, label: &str) -> Result<&'a str, String> {
    if normalized_bundle_entry(path).is_none() {
        return Err(format!("导出索引含有不安全的{label}路径：{path}"));
    }
    Ok(path)
}

fn zip_child_path(dir: &str, name: &str) -> String {
    format!("{}/{}", dir.trim_end_matches('/'), name)
}

fn zip_parent_path(path: &str) -> Result<&str, String> {
    path.rsplit_once('/')
        .map(|(dir, _)| dir)
        .ok_or_else(|| format!("导出索引路径无效：{path}"))
}

fn build_bundle_stage_data_v4<R: std::io::Read + std::io::Seek>(
    archive: &mut zip::ZipArchive<R>,
    meta: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let mut active_files: std::collections::BTreeMap<String, serde_json::Value> =
        std::collections::BTreeMap::new();
    if let Some(rows) = meta.get("activeFiles").and_then(|v| v.as_array()) {
        for row in rows {
            let kind = row.get("kind").and_then(|v| v.as_str()).unwrap_or("");
            let file = checked_bundle_path(
                row.get("file").and_then(|v| v.as_str()).unwrap_or(""),
                "阶段文件",
            )?;
            let parsed = read_zip_entry_json(archive, file)?;
            active_files.insert(kind.to_string(), parsed);
        }
    }
    let mindmap = active_files
        .remove("mindmap")
        .ok_or_else(|| "新版笔记本缺少 .mindmap 文件".to_string())?;
    let slides = active_files
        .remove("slides")
        .ok_or_else(|| "新版笔记本缺少 .slides 文件".to_string())?;
    let canvas = active_files.remove("canvas").unwrap_or_else(|| serde_json::json!({}));

    let mut notes = Vec::new();
    if let Some(rows) = meta.get("notes").and_then(|v| v.as_array()) {
        for row in rows {
            let file = checked_bundle_path(
                row.get("file").and_then(|v| v.as_str()).unwrap_or(""),
                "笔记",
            )?;
            let bytes = read_zip_entry_bytes(archive, file)?;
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

    let mut stage_files_out: Option<Vec<serde_json::Value>> = None;
    if let Some(rows) = meta.get("archivedFiles").and_then(|v| v.as_array()) {
        if !rows.is_empty() {
            let mut restored = Vec::with_capacity(rows.len());
            for row in rows {
                let kind_tag = row.get("kindTag").and_then(|v| v.as_str()).unwrap_or("other");
                let steps = if let Some(sf_path) = row.get("stepsFile").and_then(|v| v.as_str()) {
                    read_zip_entry_json(archive, checked_bundle_path(sf_path, "归档步骤")?)?
                } else {
                    serde_json::json!([])
                };
                let mut obj = if kind_tag == "other" {
                    if let Some(file) = row.get("file").and_then(|v| v.as_str()) {
                        read_zip_entry_json(archive, checked_bundle_path(file, "归档文件")?)?
                            .as_object()
                            .cloned()
                            .unwrap_or_default()
                    } else {
                        serde_json::Map::new()
                    }
                } else {
                    let mut m = serde_json::Map::new();
                    m.insert("id".into(), row.get("id").cloned().unwrap_or(serde_json::Value::Null));
                    m.insert("kind".into(), row.get("kind").cloned().unwrap_or(serde_json::Value::Null));
                    m.insert("fileName".into(), row.get("fileName").cloned().unwrap_or(serde_json::Value::String(String::new())));
                    m.insert("updatedAt".into(), row.get("updatedAt").cloned().unwrap_or(serde_json::Value::String(String::new())));
                    if let Some(file) = row.get("file").and_then(|v| v.as_str()) {
                        let payload = read_zip_entry_json(archive, checked_bundle_path(file, "归档文件")?)?;
                        match kind_tag {
                            "canvas" => {
                                if let Some(v) = payload.get("cards") { m.insert("cards".into(), v.clone()); }
                                if let Some(v) = payload.get("edges") { m.insert("edges".into(), v.clone()); }
                                if let Some(v) = payload.get("pinTags") { m.insert("pinTags".into(), v.clone()); }
                                if let Some(v) = payload.get("inkStrokes") { m.insert("inkStrokes".into(), v.clone()); }
                            }
                            "mindmap" => { m.insert("mindmap".into(), payload); }
                            "slides" => { m.insert("slideDeck".into(), payload); }
                            "mathboard" => { m.insert("mathBoard".into(), payload); }
                            "flashcards" => { m.insert("flashcardDeck".into(), payload); }
                            _ => {}
                        }
                    }
                    m
                };
                obj.insert("steps".into(), steps);
                restored.push(serde_json::Value::Object(obj));
            }
            stage_files_out = Some(restored);
        }
    }

    let timeline = meta.get("timeline").and_then(|v| v.as_object());
    let steps = if let Some(p) = timeline.and_then(|t| t.get("active")).and_then(|v| v.as_str()) {
        read_zip_entry_json(archive, checked_bundle_path(p, "步骤")?)?
    } else {
        serde_json::json!([])
    };
    let step_histories = if let Some(p) = timeline.and_then(|t| t.get("histories")).and_then(|v| v.as_str()) {
        read_zip_entry_json(archive, checked_bundle_path(p, "历史步骤")?)?
    } else {
        serde_json::Value::Null
    };
    let branches = if let Some(p) = timeline.and_then(|t| t.get("branches")).and_then(|v| v.as_str()) {
        read_zip_entry_json(archive, checked_bundle_path(p, "支线")?)?
    } else {
        serde_json::json!([])
    };

    let stage_meta = meta.get("stageMeta").and_then(|v| v.as_object());
    let active_ids = stage_meta
        .and_then(|m| m.get("stageFileActiveIds"))
        .cloned()
        .unwrap_or(serde_json::Value::Null);
    let active_names = stage_meta
        .and_then(|m| m.get("stageFileActiveNames"))
        .cloned()
        .unwrap_or(serde_json::Value::Null);

    Ok(serde_json::json!({
        "cards": canvas.get("cards").cloned().unwrap_or_else(|| serde_json::json!([])),
        "edges": canvas.get("edges").cloned().unwrap_or_else(|| serde_json::json!([])),
        "mindmap": mindmap,
        "slideDeck": slides,
        "flashcardDeck": active_files.remove("flashcards").unwrap_or(serde_json::Value::Null),
        "notes": notes,
        "activeNoteId": meta.get("activeNoteId").cloned().unwrap_or(serde_json::Value::Null),
        "mathBoard": active_files.remove("mathboard").unwrap_or(serde_json::Value::Null),
        "steps": steps,
        "stepHistories": step_histories,
        "branches": branches,
        "pinTags": canvas.get("pinTags").cloned().unwrap_or_else(|| serde_json::json!([])),
        "inkStrokes": canvas.get("inkStrokes").cloned().unwrap_or_else(|| serde_json::json!([])),
        "stageFiles": stage_files_out.map(serde_json::Value::Array).unwrap_or(serde_json::Value::Null),
        "stageFileActiveIds": active_ids,
        "stageFileActiveNames": active_names,
    }))
}

#[cfg(test)]
fn notebook_document_from_zip(bytes: &[u8]) -> Result<CanvasDocument, String> {
    notebook_document_from_reader(std::io::Cursor::new(bytes))
}

fn notebook_document_from_reader<R: std::io::Read + std::io::Seek>(
    reader: R,
) -> Result<CanvasDocument, String> {
    let mut archive = zip::ZipArchive::new(reader).map_err(|e| format!("不是有效的笔记本 ZIP：{e}"))?;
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

    let notebook_path = checked_bundle_path(
        manifest.get("notebook").and_then(|v| v.as_str()).unwrap_or("notebook.json"),
        "notebook",
    )?;
    let notebook_meta = read_zip_entry_json(&mut archive, notebook_path)?;
    let notebook_obj = notebook_meta
        .as_object()
        .ok_or_else(|| "notebook.json 不是对象".to_string())?;

    let mut doc_map = serde_json::Map::new();
    for key in [
        "id",
        "title",
        "teachingRequirements",
        "revision",
        "paperTheme",
        "paperPattern",
        "activeSessionId",
        "activeConciergeSessionId",
        "conciergeMessages",
    ] {
        if let Some(v) = notebook_obj.get(key) {
            doc_map.insert(key.into(), v.clone());
        }
    }

    // Plan domain
    if let Some(plan) = manifest.get("plan").and_then(|v| v.as_object()) {
        if let Some(p) = plan.get("topics").and_then(|v| v.as_str()) {
            doc_map.insert("topics".into(), read_zip_entry_json(&mut archive, checked_bundle_path(p, "topics")?)?);
        }
        if let Some(p) = plan.get("focusLessons").and_then(|v| v.as_str()) {
            doc_map.insert("focusLessons".into(), read_zip_entry_json(&mut archive, checked_bundle_path(p, "focusLessons")?)?);
        }
        if let Some(p) = plan.get("schedules").and_then(|v| v.as_str()) {
            doc_map.insert("schedules".into(), read_zip_entry_json(&mut archive, checked_bundle_path(p, "schedules")?)?);
        }
    }

    // Sources domain
    let mut sources_out = Vec::new();
    if let Some(src_idx_path) = manifest.get("sourcesIndex").and_then(|v| v.as_str()) {
        let src_idx = read_zip_entry_json(&mut archive, checked_bundle_path(src_idx_path, "sourcesIndex")?)?;
        if let Some(rows) = src_idx.get("entries").and_then(|v| v.as_array()) {
            for row in rows {
                let content = if let Some(ext_path) = row.get("extractedFile").and_then(|v| v.as_str()) {
                    let bytes = read_zip_entry_bytes(&mut archive, checked_bundle_path(ext_path, "资料正文")?)?;
                    String::from_utf8(bytes).map_err(|_| format!("资料正文不是 UTF-8：{ext_path}"))?
                } else {
                    String::new()
                };
                sources_out.push(serde_json::json!({
                    "id": row.get("id").cloned().unwrap_or(serde_json::Value::Null),
                    "title": row.get("title").cloned().unwrap_or(serde_json::Value::Null),
                    "kind": row.get("kind").cloned().unwrap_or(serde_json::Value::Null),
                    "content": content,
                    "filePath": row.get("filePath").cloned().unwrap_or(serde_json::Value::Null),
                    "sizeBytes": row.get("sizeBytes").cloned().unwrap_or(serde_json::Value::Null),
                    "mimeType": row.get("mimeType").cloned().unwrap_or(serde_json::Value::Null),
                    "addedAt": row.get("addedAt").cloned().unwrap_or(serde_json::Value::Null),
                }));
            }
        }
    }
    doc_map.insert("sources".into(), serde_json::Value::Array(sources_out));

    // Exams domain
    let mut exams_out = Vec::new();
    if let Some(exams_idx_path) = manifest.get("examsIndex").and_then(|v| v.as_str()) {
        let exams_idx = read_zip_entry_json(&mut archive, checked_bundle_path(exams_idx_path, "examsIndex")?)?;
        if let Some(rows) = exams_idx.get("entries").and_then(|v| v.as_array()) {
            for row in rows {
                let file = checked_bundle_path(
                    row.get("file").and_then(|v| v.as_str()).ok_or_else(|| "试卷索引缺少文件路径".to_string())?,
                    "试卷",
                )?;
                exams_out.push(read_zip_entry_json(&mut archive, file)?);
            }
        }
    }
    doc_map.insert("examPapers".into(), serde_json::Value::Array(exams_out));

    // Study sessions
    let mut study_sessions = Vec::new();
    if let Some(rows) = manifest
        .get("sessions")
        .and_then(|v| v.get("study"))
        .and_then(|v| v.as_array())
    {
        for row in rows {
            let path = checked_bundle_path(
                row.get("path").and_then(|v| v.as_str()).ok_or_else(|| "导出索引缺少 study session 路径".to_string())?,
                "study session",
            )?;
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
                let stage = build_bundle_stage_data_v4(&mut archive, &meta)?;
                session
                    .as_object_mut()
                    .unwrap()
                    .insert("stageData".into(), stage);
            }
            study_sessions.push(session);
        }
    }

    // Restore top-level workspace projection without redundant storage when owned by active session
    let ws_src = notebook_obj.get("workspaceSource").and_then(|v| v.as_object());
    let ws_value = match ws_src.and_then(|s| s.get("mode")).and_then(|v| v.as_str()) {
        Some("session") => {
            let target_sid = ws_src
                .and_then(|s| s.get("sessionId"))
                .and_then(|v| v.as_str())
                .ok_or_else(|| "workspaceSource 缺少 sessionId".to_string())?;
            study_sessions
                .iter()
                .find(|s| s.get("id").and_then(|v| v.as_str()) == Some(target_sid))
                .and_then(|s| s.get("stageData"))
                .cloned()
                .ok_or_else(|| format!("workspaceSource 引用的会话不存在或缺少舞台数据：{target_sid}"))?
        }
        _ => {
            let file = ws_src
                .and_then(|s| s.get("file"))
                .and_then(|v| v.as_str())
                .unwrap_or("workspace.json");
            read_zip_entry_json(&mut archive, checked_bundle_path(file, "workspace")?)?
        }
    };
    if let Some(ws_obj) = ws_value.as_object() {
        for (key, value) in ws_obj {
            doc_map.insert(key.clone(), value.clone());
        }
    }
    doc_map.insert("sessions".into(), serde_json::Value::Array(study_sessions));

    // Concierge sessions
    let mut concierge_sessions = Vec::new();
    if let Some(rows) = manifest
        .get("sessions")
        .and_then(|v| v.get("concierge"))
        .and_then(|v| v.as_array())
    {
        for row in rows {
            let path = checked_bundle_path(
                row.get("path").and_then(|v| v.as_str()).ok_or_else(|| "导出索引缺少 concierge session 路径".to_string())?,
                "concierge session",
            )?;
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
    doc_map.insert("conciergeSessions".into(), serde_json::Value::Array(concierge_sessions));

    serde_json::from_value(serde_json::Value::Object(doc_map))
        .map_err(|e| format!("笔记本内容格式不匹配：{e}"))
}

#[cfg(test)]
fn extract_bundle_files(bytes: &[u8], workspace: &std::path::Path) -> Result<(), String> {
    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(bytes))
        .map_err(|e| format!("笔记本 ZIP 无法打开：{e}"))?;
    extract_bundle_files_from(&mut archive, workspace)
}

fn extract_bundle_files_from<R: std::io::Read + std::io::Seek>(
    archive: &mut zip::ZipArchive<R>,
    workspace: &std::path::Path,
) -> Result<(), String> {
    // Audio is streamed to a temporary workspace-side voice directory. MIME
    // metadata from the export index is written beside it as a private sidecar
    // so the global cache restoration never guesses WAV/OGG/unknown types as MP3.
    let mut audio_mimes = std::collections::HashMap::new();
    if archive.file_names().any(|name| name == "audio/index.json") {
        let index = read_zip_entry_json(archive, "audio/index.json")?;
        let rows = index["entries"].as_array().ok_or("audio/index.json 缺少 entries 数组")?;
        for row in rows {
            let file = row["file"].as_str().ok_or("配音索引缺少文件名")?.replace('\\', "/");
            let mime = row["mimeType"].as_str().unwrap_or_default().trim();
            if !mime.starts_with("audio/") || mime.len() <= 6 || mime.len() > 128 {
                return Err(format!("无效的配音 MIME 类型：{file}"));
            }
            if audio_mimes.insert(file.to_lowercase(), mime.to_owned()).is_some() {
                return Err(format!("重复的配音索引：{file}"));
            }
        }
    }
    let mut claimed_destinations = std::collections::HashSet::<String>::new();
    let destination_key = |path: &std::path::Path| {
        path.strip_prefix(workspace)
            .unwrap_or(path)
            .to_string_lossy()
            .replace('\\', "/")
            .to_lowercase()
    };
    for index in 0..archive.len() {
        let mut entry = archive
            .by_index(index)
            .map_err(|e| format!("读取笔记本 ZIP 条目失败：{e}"))?;
        let entry_name = entry.name().replace('\\', "/");
        let (relative_raw, target_subdir, is_voice) =
            if let Some(rest) = entry_name.strip_prefix("sources/files/") {
                (rest.to_string(), Some("sources"), false)
            } else if let Some(rest) = entry_name.strip_prefix("annotations/files/") {
                (rest.to_string(), Some("annotations"), false)
            } else if let Some(rest) = entry_name.strip_prefix("attachments/files/") {
                (rest.to_string(), None, false)
            } else if let Some(rest) = entry_name.strip_prefix("audio/clips/") {
                (rest.to_string(), Some("voice"), true)
            } else {
                continue;
            };
        if entry.is_dir() {
            continue;
        }
        let Some(relative) = normalized_bundle_entry(&relative_raw) else {
            return Err(format!("笔记本 ZIP 含有不安全的文件路径：{entry_name}"));
        };
        if !is_voice && target_subdir.is_none() {
            let rel_norm = relative.to_string_lossy().replace('\\', "/").to_ascii_lowercase();
            if rel_norm == "canvas.json" || rel_norm == "notebooks.json" {
                return Err(format!("笔记本 ZIP 含有受保护的内部路径：{entry_name}"));
            }
        }
        let destination = if is_voice {
            let name = relative
                .file_name()
                .ok_or_else(|| format!("无效的配音文件路径：{entry_name}"))?;
            workspace.join("voice").join(name)
        } else if let Some(subdir) = target_subdir {
            workspace.join(subdir).join(relative)
        } else {
            workspace.join(relative)
        };
        let sidecar = if is_voice {
            audio_mimes.get(&entry_name.to_lowercase()).and_then(|mime| {
                let key = destination.file_stem().and_then(|stem| stem.to_str())?;
                if key.is_empty() || key.len() > 128
                    || !key.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
                {
                    return None;
                }
                Some((
                    workspace.join("voice").join(format!("{key}.mime")),
                    mime.clone(),
                ))
            })
        } else {
            None
        };
        let path_key = destination_key(&destination);
        if !claimed_destinations.insert(path_key) {
            return Err(format!(
                "笔记本 ZIP 含有重复或冲突的文件目标：{entry_name} -> {}",
                destination.display()
            ));
        }
        if let Some((sidecar_path, _)) = &sidecar {
            if !claimed_destinations.insert(destination_key(sidecar_path)) {
                return Err(format!(
                    "笔记本 ZIP 含有冲突的配音 MIME 元数据目标：{entry_name} -> {}",
                    sidecar_path.display()
                ));
            }
        }
        if let Some(parent) = destination.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        {
            use std::io::Write as _;
            let mut output = std::fs::File::create(&destination)
                .map_err(|e| format!("创建解压文件 {} 失败：{e}", destination.display()))?;
            std::io::copy(&mut entry, &mut output)
                .map_err(|e| format!("流式解压 {entry_name} 失败：{e}"))?;
            output.flush().map_err(|e| format!("落盘 {} 失败：{e}", destination.display()))?;
        }
        if let Some((sidecar_path, mime)) = sidecar {
            let tmp = sidecar_path.with_extension(format!("mime.tmp-{}", uuid::Uuid::new_v4()));
            if let Err(error) = std::fs::write(&tmp, mime.as_bytes())
                .and_then(|_| std::fs::rename(&tmp, &sidecar_path))
            {
                let _ = std::fs::remove_file(&tmp);
                return Err(format!("写入配音 MIME 元数据失败：{error}"));
            }
        }
    }
    Ok(())
}

#[cfg(test)]
fn store_imported_notebook(
    vault: &VaultStore,
    doc: CanvasDocument,
    bundle_zip: Option<&[u8]>,
) -> Result<CanvasDocument, String> {
    store_imported_notebook_with(vault, doc, |workspace| {
        if let Some(bytes) = bundle_zip {
            extract_bundle_files(bytes, workspace)?;
        }
        Ok(())
    })
}

fn store_imported_notebook_with<F>(
    vault: &VaultStore,
    mut doc: CanvasDocument,
    extract_files: F,
) -> Result<CanvasDocument, String>
where
    F: FnOnce(&std::path::Path) -> Result<(), String>,
{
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
        let workspace = vault.notebook_workspace_dir(&doc.id);
        extract_files(&workspace)?;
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

/// Export the active notebook as a v4 portable ZIP: domain-organized plan/,
/// sources/, exams/, readable sessions/study/<slug>-<id>/ with standalone stage/
/// files and split timeline/, concierge sessions, annotations/, attachments/
/// (excluding internal Vault caches) and cached narration audio.
#[tauri::command]
async fn export_notebook_file(
    app: AppHandle,
    state: State<'_, AppState>,
    document: CanvasDocument,
    output_path: String,
) -> Result<String, String> {
    // Only clips synthesized while playing this notebook, including AI/fallback
    // read scripts and audio shared with other notebooks that also claimed it.
    // This lightweight async call reads only ownership/config metadata; all
    // asset reads, compression and destination copies happen on a blocking thread.
    let voice_files = state.speech.cached_tts_files_for_notebook(&document.id).await;
    let vault = Arc::clone(&state.vault);
    let output_for_task = output_path.clone();
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        if is_content_uri(&output_for_task) {
            let cache_dir = app.path().app_cache_dir().unwrap_or_else(|_| std::env::temp_dir());
            let archive_path = staging_file_path(&cache_dir, "export")?;
            let _cleanup = StagedFileGuard { path: archive_path.clone() };
            let file = std::fs::File::create(&archive_path).map_err(|e| format!("无法创建导出临时文件：{e}"))?;
            let file = write_notebook_export_zip(file, &document, &vault, &voice_files)?;
            file.sync_all().map_err(|e| format!("写入导出临时文件失败：{e}"))?;
            drop(file);
            write_staged_export_to_content_uri(&app, &output_for_task, &archive_path)?;
        } else {
            let path = PathBuf::from(&output_for_task);
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent).map_err(|e| format!("无法创建导出目录 {}：{e}", parent.display()))?;
            }
            // Write beside the destination and only replace it after the whole
            // archive is closed + fsynced. A mid-export failure never truncates
            // an existing user backup. On Windows rename cannot replace, so use
            // a rollbackable same-directory backup swap.
            let temp = staging_file_path(path.parent().unwrap_or_else(|| std::path::Path::new(".")), "export-target")?;
            let _cleanup = StagedFileGuard { path: temp.clone() };
            let file = std::fs::File::create(&temp).map_err(|e| format!("无法写入导出文件 {}：{e}", temp.display()))?;
            let file = write_notebook_export_zip(file, &document, &vault, &voice_files)?;
            file.sync_all().map_err(|e| format!("写入导出文件失败：{e}"))?;
            drop(file);
            #[cfg(windows)]
            {
                if path.exists() {
                    let backup = staging_file_path(path.parent().unwrap_or_else(|| std::path::Path::new(".")), "export-backup")?;
                    std::fs::rename(&path, &backup).map_err(|e| format!("无法暂存已有导出文件：{e}"))?;
                    if let Err(error) = std::fs::rename(&temp, &path) {
                        let _ = std::fs::rename(&backup, &path);
                        return Err(format!("无法原子替换导出文件：{error}"));
                    }
                    let _ = std::fs::remove_file(&backup);
                } else {
                    std::fs::rename(&temp, &path).map_err(|e| format!("无法发布导出文件：{e}"))?;
                }
            }
            #[cfg(not(windows))]
            {
                std::fs::rename(&temp, &path).map_err(|e| format!("无法原子替换导出文件：{e}"))?;
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("导出任务异常终止：{e}"))??;
    Ok(output_path)
}

mod attachment_upload;
mod ipc_chunk;
mod notebook_drop;

/// Import a v4 ZIP bundle as a brand-new notebook. Deliberately no legacy
/// fallback: older v3/v2/JSON bundles are rejected.
#[tauri::command]
async fn import_notebook_file(
    app: AppHandle,
    webview: tauri::Webview,
    state: State<'_, AppState>,
    input_path: Option<String>,
    drop_id: Option<tauri::ResourceId>,
) -> Result<CanvasDocument, String> {
    let pending = match (&input_path, drop_id) {
        (Some(_), None) => None,
        (None, Some(id)) => Some(webview.resources_table().get::<notebook_drop::NotebookDrop>(id)
            .map_err(|e| e.to_string())?),
        _ => return Err("请选择或拖入笔记本文件".into()),
    };
    let vault = Arc::clone(&state.vault);
    let speech = Arc::clone(&state.speech);
    // Never parse/extract on the Tokio async worker or the desktop UI stalls
    // during large imports. Inputs are staged as real files and all archive I/O
    // is streaming; compressed/entry/total caps remain intentionally absent.
    let doc = tokio::task::spawn_blocking(move || -> Result<CanvasDocument, String> {
        let cache_dir = app.path().app_cache_dir().unwrap_or_else(|_| std::env::temp_dir());
        let (staged_path, _cleanup) = if let Some(drop) = pending {
            let guard = drop.finish()?;
            (guard.path.clone(), Some(guard))
        } else {
            stage_notebook_input(&app, input_path.as_deref().unwrap_or_default(), &cache_dir)?
        };
        let mut magic_file = std::fs::File::open(&staged_path).map_err(|e| format!("无法读取所选文件：{e}"))?;
        let mut magic = [0u8; 4];
        use std::io::Read as _;
        let magic_len = magic_file.read(&mut magic).map_err(|e| format!("读取笔记本文件失败：{e}"))?;
        drop(magic_file);
        if magic_len < 2 || !(magic.starts_with(b"PK\x03\x04") || magic.starts_with(b"PK\x05\x06")) {
            return Err(
                "只支持新版 jingjing-notebook v4 ZIP；旧版导出包不再兼容，请用新版重新导出"
                    .into(),
            );
        }
        let archive_file = std::fs::File::open(&staged_path).map_err(|e| format!("无法读取导入文件：{e}"))?;
        let doc = notebook_document_from_reader(archive_file)?;
        let extract_path = staged_path.clone();
        let doc = store_imported_notebook_with(&vault, doc, |workspace| {
            let file = std::fs::File::open(&extract_path).map_err(|e| format!("无法读取导入文件：{e}"))?;
            let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("笔记本 ZIP 无法打开：{e}"))?;
            extract_bundle_files_from(&mut archive, workspace)
        })?;
        let imported_voice_dir = vault.notebook_workspace_dir(&doc.id).join("voice");
        match speech.restore_bundled_tts_cache(&imported_voice_dir, &doc.id) {
            Ok(_) => {
                // Restored cache is now the single local copy. Remove temporary
                // workspace-side clips so imports do not permanently consume 2× disk.
                if imported_voice_dir.exists() {
                    if let Err(error) = std::fs::remove_dir_all(&imported_voice_dir) {
                        eprintln!("[notebook-import] 清理音频暂存目录失败：{error}");
                    }
                }
            }
            Err(error) => {
                // Never delete the only imported voice copy when restoration fails.
                eprintln!("[notebook-import] 恢复内置音频缓存失败，保留暂存目录：{error}");
            }
        }
        Ok(doc)
    })
    .await
    .map_err(|e| format!("导入任务异常终止：{e}"))??;
    state
        .runtime
        .set_document(doc.clone())
        .await
        .map_err(|e| format!("导入笔记本后同步文档失败：{e}"))?;
    Ok(doc)
}

#[cfg(test)]
mod notebook_transfer_tests;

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
    let context = tauri::generate_context!();
    #[cfg(target_os = "windows")]
    let context = {
        let mut context = context;
        // Wry 0.58 maps this flag to both IsPinchZoomEnabled and
        // IsZoomControlEnabled. Without the former, WebView2 drops precision
        // touchpad pinches before the board's wheel handler can see them.
        if let Some(main) = context
            .config_mut()
            .app
            .windows
            .iter_mut()
            .find(|window| window.label == "main")
        {
            main.zoom_hotkeys_enabled = true;
        }
        context
    };
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            #[cfg(target_os = "windows")]
            if let Some(main) = app.get_webview_window("main") {
                main.with_webview(|webview| {
                    // SAFETY: with_webview runs on the owning UI thread. Keep
                    // browser zoom shortcuts off without disabling pinch input.
                    let result = unsafe {
                        webview.controller().CoreWebView2()
                            .and_then(|core| core.Settings())
                            .and_then(|settings| settings.SetIsZoomControlEnabled(false))
                    };
                    if let Err(error) = result {
                        eprintln!("[webview] could not disable browser zoom: {error}");
                    }
                })?;
            }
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
            let (record_tx, mut record_rx) = mpsc::unbounded_channel::<PrefetchRecordEvent>();
            runtime.set_prefetch_observer_sync(Some(record_tx));
            let event_app = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                while let Some(update) = record_rx.recv().await {
                    let job_id = update.job_id;
                    if event_app.emit("prefetch-record", update).is_err() {
                        eprintln!("[prefetch:{job_id}] observer-delivery-failed");
                    }
                }
            });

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
            clear_custom_provider_key,
            get_runtime_config,
    get_telemetry,
    get_session_telemetry,
            update_runtime_config,
            list_notebooks,
            load_notebook,
            create_notebook,
            delete_notebook,
            rename_notebook,
            save_document,
            save_turn_progress,
            get_vault_path,
            list_skills,
            run_agent_turn,
            prefetch_next_step,
            wait_prefetch_change,
            read_prefetch_chat,
            flush_prefetch_chat,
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
            cancel_tts_read_script,
            get_app_version,
            set_permission_preset,
            resolve_command_approval,
            resolve_ask_user,
            lab_list,
            lab_read,
            lab_delete,
            resolve_lab_test,
            resolve_visual_inspect,
            load_study_material_view,
    save_study_material_annotations,
    delete_study_material,
            import_study_files,
            save_uploaded_study_material,
            attachment_upload::begin_attachment_upload,
            attachment_upload::write_attachment_upload,
            attachment_upload::finish_attachment_upload,
            extract_uploaded_file,
            export_artifact,
            export_notebook_file,
            notebook_drop::begin_notebook_drop,
            notebook_drop::write_notebook_drop,
            import_notebook_file,
        ])
        .run(context)
        .expect("error while running 鲸鲸大学堂");
}

#[cfg(test)]
mod storage_id_validation_tests {
    use super::*;
    use serde_json::json;

    fn invalid_document_with(field: &str, value: serde_json::Value) -> CanvasDocument {
        let base = kernel_vault::build_sample_transformer_notebook();
        assert!(validate_document_ids(&base).is_ok());
        let mut raw = serde_json::to_value(&base).unwrap();
        raw[field] = value;
        serde_json::from_value(raw).expect("mutated fixture remains a document")
    }

    #[test]
    fn document_validation_covers_cards_notes_stage_files_and_concierge_sessions() {
        let base = kernel_vault::build_sample_transformer_notebook();
        let mut bad_card = base.cards.first().expect("sample notebook has a card").clone();
        bad_card.id = "../escape".into();
        let mut with_card = base.clone();
        with_card.cards = vec![bad_card];
        assert!(validate_document_ids(&with_card).unwrap_err().contains("卡片"));

        let with_note = invalid_document_with(
            "notes",
            json!([{ "id": "../escape", "fileName": "note.md", "markdown": "", "updatedAt": "2026-01-01T00:00:00Z" }]),
        );
        assert!(validate_document_ids(&with_note).unwrap_err().contains("笔记"));

        let with_stage_file = invalid_document_with(
            "stageFiles",
            json!([{ "id": "..\\escape", "kind": "canvas" }]),
        );
        assert!(validate_document_ids(&with_stage_file).unwrap_err().contains("舞台文件"));

        let with_concierge = invalid_document_with(
            "conciergeSessions",
            json!([{ "id": "bad/session", "title": "bad", "updatedAt": "2026-01-01T00:00:00Z" }]),
        );
        assert!(validate_document_ids(&with_concierge).unwrap_err().contains("教务处会话"));

        let mut raw = serde_json::to_value(&base).unwrap();
        let mut card_json = serde_json::to_value(&base.cards[0]).unwrap();
        card_json["id"] = json!("../nested-card");
        raw["sessions"][0]["stageData"]["cards"] = json!([card_json]);
        let nested: CanvasDocument = serde_json::from_value(raw).expect("nested fixture remains a document");
        assert!(validate_document_ids(&nested).unwrap_err().contains("卡片"));
    }

    #[test]
    fn speech_notebook_id_allows_empty_or_safe_ids_and_rejects_path_material() {
        assert_eq!(validated_speech_notebook_id(None).unwrap(), None);
        assert_eq!(validated_speech_notebook_id(Some("   ")).unwrap(), None);
        assert_eq!(
            validated_speech_notebook_id(Some("  nb-beta38_ok  ")).unwrap(),
            Some("nb-beta38_ok")
        );
        for bad in ["../nb", "nb/child", "nb\\child", "nb:stream", "nb id", &"a".repeat(129)] {
            assert!(validated_speech_notebook_id(Some(bad)).is_err(), "{bad:?}");
        }
    }
}
