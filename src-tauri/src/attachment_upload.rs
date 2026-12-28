//! Large HTML file-picker attachments are streamed as bounded raw IPC chunks
//! into a private per-WebView resource. Finishing hands the complete file to
//! the Vault without ever materialising a multi-hundred-megabyte base64 string.
use super::{staging_file_path, AppState, StagedFileGuard};
use std::fs::File;
use std::io::Write;
use std::path::Path;
use std::sync::{Arc, Mutex};
use tauri::ipc::{InvokeBody, Request};
use tauri::{Manager, ResourceId, State, Webview};

/// Each raw IPC body is capped independently of the (unbounded) total file size.
const MAX_ATTACHMENT_CHUNK_BYTES: usize = 1024 * 1024;

struct Upload {
    // Close the staging handle before removing the temporary file.
    file: File,
    guard: StagedFileGuard,
    written: u64,
    size: u64,
    notebook_id: String,
    file_name: String,
    mime_type: Option<String>,
}

struct FinishedAttachment {
    guard: StagedFileGuard,
    notebook_id: String,
    file_name: String,
    mime_type: Option<String>,
}

pub(super) struct AttachmentUpload(Mutex<Option<Upload>>);

impl tauri::Resource for AttachmentUpload {}

impl AttachmentUpload {
    fn new(
        dir: &Path,
        notebook_id: String,
        file_name: String,
        mime_type: Option<String>,
        size: u64,
    ) -> Result<Self, String> {
        let path = staging_file_path(dir, "attachment")?;
        let file = File::create_new(&path).map_err(|e| format!("无法创建附件暂存文件：{e}"))?;
        Ok(Self(Mutex::new(Some(Upload {
            file,
            guard: StagedFileGuard { path },
            written: 0,
            size,
            notebook_id,
            file_name,
            mime_type,
        }))))
    }

    fn append(&self, offset: u64, bytes: &[u8]) -> Result<(), String> {
        let mut pending = self.0.lock().map_err(|_| "附件暂存失败")?;
        let upload = pending.as_mut().ok_or("附件暂存已结束")?;
        if bytes.is_empty() {
            return Err("附件分块不能为空".into());
        }
        if bytes.len() > MAX_ATTACHMENT_CHUNK_BYTES {
            return Err(format!("附件分块过大（上限 {MAX_ATTACHMENT_CHUNK_BYTES} 字节）"));
        }
        if offset != upload.written {
            return Err(format!(
                "附件分块顺序错误：期望偏移 {}，收到 {offset}",
                upload.written
            ));
        }
        if bytes.len() as u64 > upload.size.saturating_sub(upload.written) {
            return Err("附件分块超过声明大小，请重新选择文件".into());
        }
        upload
            .file
            .write_all(bytes)
            .map_err(|e| format!("写入附件暂存文件失败：{e}"))?;
        upload.written += bytes.len() as u64;
        Ok(())
    }

    fn finish(&self) -> Result<FinishedAttachment, String> {
        let mut pending = self.0.lock().map_err(|_| "附件暂存失败")?;
        let upload = pending.as_mut().ok_or("附件暂存已结束")?;
        if upload.written != upload.size {
            return Err("附件尚未上传完整，请重新选择文件".into());
        }
        upload.file.flush().map_err(|e| format!("写入附件暂存文件失败：{e}"))?;
        let Upload { file, guard, notebook_id, file_name, mime_type, .. } =
            pending.take().expect("pending upload checked above");
        drop(file);
        Ok(FinishedAttachment { guard, notebook_id, file_name, mime_type })
    }
}

/// Allocate a private staging file for one file-picker attachment. Total size
/// is unbounded; every incoming raw chunk is validated and capped separately.
#[tauri::command]
pub(super) async fn begin_attachment_upload(
    webview: Webview,
    notebook_id: String,
    file_name: String,
    mime_type: Option<String>,
    size: u64,
) -> Result<ResourceId, String> {
    super::validate_storage_id("笔记本", &notebook_id)?;
    if file_name.trim().is_empty() {
        return Err("附件文件名不能为空".into());
    }
    let dir = webview.path().app_cache_dir().map_err(|e| e.to_string())?;
    let pending = tokio::task::spawn_blocking(move || {
        AttachmentUpload::new(&dir, notebook_id, file_name, mime_type, size)
    })
    .await
    .map_err(|e| format!("创建附件暂存任务失败：{e}"))??;
    Ok(webview.resources_table().add(pending))
}

/// Append one raw body chunk (ArrayBuffer from the WebView). The resource path
/// avoids JSON/base64 inflation and holds only this chunk in memory.
#[tauri::command]
pub(super) async fn write_attachment_upload(
    webview: Webview,
    request: Request<'_>,
) -> Result<(), String> {
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .ok_or("缺少附件分块参数")
    };
    let id = header("x-attachment-id")?.parse().map_err(|_| "无效的附件暂存标识")?;
    let offset = header("x-attachment-offset")?.parse().map_err(|_| "无效的附件分块位置")?;
    let pending = webview
        .resources_table()
        .get::<AttachmentUpload>(id)
        .map_err(|e| e.to_string())?;
    let InvokeBody::Raw(chunk) = request.body() else {
        return Err("缺少附件分块".into());
    };
    let bytes = chunk.clone();
    tokio::task::spawn_blocking(move || pending.append(offset, &bytes))
        .await
        .map_err(|e| format!("写入附件暂存任务失败：{e}"))?
}

/// Finish the ordered stream, persist the file via the normal Vault upload
/// path, then let the resource guard remove the staging copy.
#[tauri::command]
pub(super) async fn finish_attachment_upload(
    webview: Webview,
    state: State<'_, AppState>,
    upload_id: ResourceId,
) -> Result<kernel_vault::NotebookSource, String> {
    let pending = webview
        .resources_table()
        .get::<AttachmentUpload>(upload_id)
        .map_err(|e| e.to_string())?;
    let finished = pending.finish()?;
    let path = finished.guard.path.clone();
    let FinishedAttachment { guard, notebook_id, file_name, mime_type } = finished;
    let runtime = Arc::clone(&state.runtime);
    let saved = runtime
        .save_uploaded_staged_study_material(&notebook_id, &file_name, mime_type, path)
        .await;
    drop(guard);
    saved
}

#[cfg(test)]
mod tests {
    use super::*;

    fn upload(size: u64) -> AttachmentUpload {
        AttachmentUpload::new(
            &std::env::temp_dir(),
            "nb-test".into(),
            "large.bin".into(),
            Some("application/octet-stream".into()),
            size,
        )
        .unwrap()
    }

    fn stage_path(upload: &AttachmentUpload) -> std::path::PathBuf {
        upload.0.lock().unwrap().as_ref().unwrap().guard.path.clone()
    }

    #[test]
    fn ordered_chunks_are_consumed_once_and_cleaned_up() {
        let pending = upload(4);
        let path = stage_path(&pending);
        pending.append(0, b"PK").unwrap();
        assert!(pending.append(0, b"PK").is_err());
        assert!(pending.append(3, b"123").is_err());
        pending.append(2, b"12").unwrap();
        let finished = pending.finish().unwrap();
        assert_eq!(finished.notebook_id, "nb-test");
        assert_eq!(finished.file_name, "large.bin");
        assert_eq!(finished.mime_type.as_deref(), Some("application/octet-stream"));
        assert_eq!(std::fs::read(&path).unwrap(), b"PK12");
        assert!(pending.finish().is_err());
        assert!(pending.append(4, b"!").is_err());
        drop(finished.guard);
        assert!(!path.exists());
    }

    #[test]
    fn incomplete_upload_is_rejected_but_can_be_continued_before_retry() {
        let pending = upload(5);
        let path = stage_path(&pending);
        pending.append(0, b"abc").unwrap();
        assert!(pending.finish().is_err());
        pending.append(3, b"de").unwrap();
        let finished = pending.finish().unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"abcde");
        drop(finished.guard);
        assert!(!path.exists());
    }

    #[test]
    fn abandoned_upload_removes_partial_file() {
        let pending = upload(8);
        let path = stage_path(&pending);
        pending.append(0, b"abc").unwrap();
        drop(pending);
        assert!(!path.exists());
    }

    #[test]
    fn oversized_or_empty_chunks_do_not_advance_the_stream() {
        let pending = upload((MAX_ATTACHMENT_CHUNK_BYTES as u64) + 2);
        let path = stage_path(&pending);
        assert!(pending.append(0, &[]).is_err());
        assert!(pending.append(0, &vec![1u8; MAX_ATTACHMENT_CHUNK_BYTES + 1]).is_err());
        assert_eq!(pending.0.lock().unwrap().as_ref().unwrap().written, 0);
        pending.append(0, &vec![1u8; MAX_ATTACHMENT_CHUNK_BYTES]).unwrap();
        pending.append(MAX_ATTACHMENT_CHUNK_BYTES as u64, b"ok").unwrap();
        let finished = pending.finish().unwrap();
        assert_eq!(std::fs::metadata(&path).unwrap().len() as usize, MAX_ATTACHMENT_CHUNK_BYTES + 2);
        drop(finished.guard);
        assert!(!path.exists());
    }
}
