//! HTML file drops expose a File, not a native path. Stage bounded IPC chunks
//! under a WebView resource and hand the closed file to the normal ZIP reader.
use super::{ipc_chunk, staging_file_path, StagedFileGuard};
use std::fs::File;
use std::io::Write;
use std::sync::Mutex;
use tauri::{ipc::Request, Manager, ResourceId, Webview};

const MAX_NOTEBOOK_DROP_CHUNK_BYTES: usize = 1024 * 1024;

struct Upload {
    // Close the handle before deleting the staging file on cancellation.
    file: File,
    guard: StagedFileGuard,
    written: u64,
    size: u64,
}

pub(super) struct NotebookDrop(Mutex<Option<Upload>>);
impl tauri::Resource for NotebookDrop {}

impl NotebookDrop {
    fn new(dir: &std::path::Path, size: u64) -> Result<Self, String> {
        let path = staging_file_path(dir, "drop")?;
        let file = File::create_new(&path).map_err(|e| format!("无法暂存笔记本：{e}"))?;
        Ok(Self(Mutex::new(Some(Upload {
            file, guard: StagedFileGuard { path }, written: 0, size,
        }))))
    }

    fn append(&self, offset: u64, bytes: &[u8]) -> Result<(), String> {
        let mut pending = self.0.lock().map_err(|_| "笔记本暂存失败")?;
        let upload = pending.as_mut().ok_or("笔记本暂存已结束")?;
        if offset != upload.written || bytes.len() as u64 > upload.size - upload.written {
            return Err("笔记本数据顺序或长度不正确，请重新拖入".into());
        }
        upload.file.write_all(bytes).map_err(|e| format!("暂存笔记本失败：{e}"))?;
        upload.written += bytes.len() as u64;
        Ok(())
    }

    pub(super) fn finish(&self) -> Result<StagedFileGuard, String> {
        let upload = self.0.lock().map_err(|_| "笔记本暂存失败")?.take().ok_or("笔记本暂存已结束")?;
        if upload.written != upload.size {
            return Err("笔记本文件不完整，请重新拖入".into());
        }
        drop(upload.file);
        Ok(upload.guard)
    }
}

#[tauri::command]
pub(super) async fn begin_notebook_drop(webview: Webview, size: u64) -> Result<ResourceId, String> {
    let dir = webview.path().app_cache_dir().map_err(|e| e.to_string())?;
    let pending = tokio::task::spawn_blocking(move || NotebookDrop::new(&dir, size))
        .await.map_err(|e| e.to_string())??;
    Ok(webview.resources_table().add(pending))
}

#[tauri::command]
pub(super) async fn write_notebook_drop(webview: Webview, request: Request<'_>) -> Result<(), String> {
    let header = |name: &str| request.headers().get(name)
        .and_then(|v| v.to_str().ok()).ok_or("缺少笔记本分块参数");
    let id = header("x-drop-id")?.parse().map_err(|_| "无效的笔记本暂存标识")?;
    let offset = header("x-drop-offset")?.parse().map_err(|_| "无效的笔记本分块位置")?;
    let pending = webview.resources_table().get::<NotebookDrop>(id).map_err(|e| e.to_string())?;
    let bytes = ipc_chunk::decode_ipc_chunk(request.body(), MAX_NOTEBOOK_DROP_CHUNK_BYTES, "笔记本")?;
    tokio::task::spawn_blocking(move || pending.append(offset, &bytes))
        .await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ordered_chunks_are_consumed_once_and_cleaned_up() {
        let dir = std::env::temp_dir();
        let pending = NotebookDrop::new(&dir, 4).unwrap();
        pending.append(0, b"PK").unwrap();
        assert!(pending.append(0, b"PK").is_err());
        assert!(pending.append(2, b"123").is_err());
        pending.append(2, b"12").unwrap();
        let guard = pending.finish().unwrap();
        let path = guard.path.clone();
        assert_eq!(std::fs::read(&path).unwrap(), b"PK12");
        assert!(pending.finish().is_err());
        assert!(pending.append(4, b"").is_err());
        drop(guard);
        assert!(!path.exists());
    }

    #[test]
    fn abandoned_and_incomplete_drops_remove_partial_files() {
        for finish in [false, true] {
            let pending = NotebookDrop::new(&std::env::temp_dir(), 4).unwrap();
            pending.append(0, b"PK").unwrap();
            let path = pending.0.lock().unwrap().as_ref().unwrap().guard.path.clone();
            if finish {
                assert!(pending.finish().is_err());
            }
            drop(pending);
            assert!(!path.exists());
        }
    }
}
