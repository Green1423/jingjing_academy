//! Study material view, annotation, import and upload methods.

use super::*;
use kernel_vault::{CanvasDocument, MaterialAnnotationFile, MaterialViewPayload, NotebookSource};

impl AcademyRuntime {
    /// Attachments are private to the currently loaded notebook. Every material
    /// command is bound to that live notebook id; callers cannot pass another
    /// notebook's id/source id to read, annotate, import or overwrite its files.
    async fn active_material_notebook(&self, notebook_id: &str) -> Result<tokio::sync::RwLockReadGuard<'_, CanvasDocument>, String> {
        let doc = self.document.read().await;
        if doc.id != notebook_id {
            return Err("学习资料访问被拒绝：该资料不属于当前笔记本".to_string());
        }
        Ok(doc)
    }

    pub async fn load_study_material_view(
        &self,
        notebook_id: &str,
        source_id: &str,
    ) -> Result<MaterialViewPayload, String> {
        let src = self.active_material_notebook(notebook_id).await?
            .sources
            .iter()
            .find(|s| s.id == source_id)
            .cloned()
            .ok_or_else(|| format!("未找到学习资料 `{source_id}`"))?;
        let vault = self.vault.clone();
        let id = notebook_id.to_owned();
        tokio::task::spawn_blocking(move || vault.load_material_view(&id, &src))
            .await.map_err(|e| e.to_string())?.map_err(|e| e.to_string())
    }

    pub async fn save_study_material_annotations(
        &self,
        notebook_id: &str,
        source_id: &str,
        annotations: MaterialAnnotationFile,
    ) -> Result<(), String> {
        let _serial = self.save_gate.lock().await;
        if !self.active_material_notebook(notebook_id).await?.sources.iter().any(|s| s.id == source_id) {
            return Err("学习资料访问被拒绝：该资料不属于当前笔记本".to_string());
        }
        let vault = self.vault.clone();
        let id = notebook_id.to_owned();
        let source = source_id.to_owned();
        tokio::task::spawn_blocking(move || vault.save_material_annotations(&id, &source, &annotations))
            .await.map_err(|e| e.to_string())?.map_err(|e| e.to_string())
    }

    pub async fn delete_study_material(
        &self,
        notebook_id: &str,
        source_id: &str,
    ) -> Result<(), String> {
        let _serial = self.save_gate.lock().await;
        let (mut next, index) = {
            let doc = self.active_material_notebook(notebook_id).await?;
            let mut matches = doc.sources.iter().enumerate().filter(|(_, s)| s.id == source_id);
            let (index, _) = matches.next()
                .ok_or_else(|| "学习资料访问被拒绝：该资料不属于当前笔记本".to_string())?;
            if source_id.trim().is_empty() || matches.next().is_some() {
                return Err("资料标识无效或重复，未删除资料".into());
            }
            (doc.clone(), index)
        };
        let removed = next.sources.remove(index);
        next.revision = next.revision.checked_add(1).ok_or("笔记本版本号已达上限")?;
        let vault = self.vault.clone();
        let saved = tokio::task::spawn_blocking(move || {
            vault.save_after_material_removal(&next, &removed).map(|_| next)
        }).await.map_err(|e| e.to_string())?.map_err(|e| e.to_string())?;
        self.invalidate_prefetch_with_reason("revision-changed").await;
        *self.document.write().await = saved;
        Ok(())
    }

    pub async fn import_study_files(
        &self,
        notebook_id: &str,
        paths: Vec<String>,
    ) -> Result<Vec<NotebookSource>, String> {
        let _serial = self.save_gate.lock().await;
        let mut next = self.active_material_notebook(notebook_id).await?.clone();
        let vault = self.vault.clone();
        let id = notebook_id.to_owned();
        let imported = tokio::task::spawn_blocking(move || {
            let mut imported = Vec::new();
            for p in paths {
                let src = vault
                    .import_study_file(&id, std::path::Path::new(&p))
                    .map_err(|e| e.to_string())?;
                imported.push(src);
            }
            Ok::<_, String>(imported)
        }).await.map_err(|e| e.to_string())??;
        if !imported.is_empty() {
            next.sources.extend(imported.clone());
            next.revision += 1;
            let next = self.persist_vault_snapshot(next)
                .await
                .map_err(|error| format!("保存导入资料失败：{error}"))?;
            self.invalidate_prefetch_with_reason("revision-changed").await;
            *self.document.write().await = next;
        }
        Ok(imported)
    }

    /// Saves a browser/WebView-uploaded file or photo (base64) into the notebook's Vault `sources/`
    /// directory and appends it to `doc.sources` so it can always be opened in-app!
    pub async fn save_uploaded_study_material(
        &self,
        notebook_id: &str,
        file_name: &str,
        mime_type: Option<String>,
        bytes_base64: String,
    ) -> Result<NotebookSource, String> {
        let _serial = self.save_gate.lock().await;
        let mut next = self.active_material_notebook(notebook_id).await?.clone();
        let vault = self.vault.clone();
        let id = notebook_id.to_owned();
        let name = file_name.to_owned();
        let src = tokio::task::spawn_blocking(move ||
            vault.save_uploaded_base64(&id, &name, mime_type.as_deref(), &bytes_base64)
        ).await.map_err(|e| e.to_string())?.map_err(|e| e.to_string())?;
        next.sources.insert(0, src.clone());
        next.revision += 1;
        let next = self.persist_vault_snapshot(next)
            .await
            .map_err(|error| format!("保存上传资料失败：{error}"))?;
        self.invalidate_prefetch_with_reason("revision-changed").await;
        *self.document.write().await = next;
        Ok(src)
    }

    /// Commit an attachment that was already streamed to a private staging
    /// file by the native upload resource. The large payload never traverses
    /// IPC as one string and is copied into the Vault in bounded chunks.
    pub async fn save_uploaded_staged_study_material(
        &self,
        notebook_id: &str,
        file_name: &str,
        mime_type: Option<String>,
        staged_path: std::path::PathBuf,
    ) -> Result<NotebookSource, String> {
        let _serial = self.save_gate.lock().await;
        let mut next = self.active_material_notebook(notebook_id).await?.clone();
        let vault = self.vault.clone();
        let id = notebook_id.to_owned();
        let name = file_name.to_owned();
        let src = tokio::task::spawn_blocking(move || {
            vault.save_uploaded_staged_file(&id, &name, mime_type.as_deref(), &staged_path)
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
        next.sources.insert(0, src.clone());
        next.revision += 1;
        let next = self
            .persist_vault_snapshot(next)
            .await
            .map_err(|error| format!("保存上传资料失败：{error}"))?;
        self.invalidate_prefetch_with_reason("revision-changed").await;
        *self.document.write().await = next;
        Ok(src)
    }
}
