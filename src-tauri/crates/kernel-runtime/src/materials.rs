//! Study material view, annotation, import and upload methods.

use super::*;
use kernel_vault::{CanvasDocument, MaterialAnnotationFile, MaterialViewPayload, NotebookSource};

impl AcademyRuntime {
    /// Attachments are private to the currently loaded notebook. Every material
    /// command is bound to that live notebook id; callers cannot pass another
    /// notebook's id/source id to read, annotate, import or overwrite its files.
    async fn active_material_notebook(&self, notebook_id: &str) -> Result<CanvasDocument, String> {
        let doc = self.document.read().await.clone();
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
        let doc = self.active_material_notebook(notebook_id).await?;
        let src = doc
            .sources
            .iter()
            .find(|s| s.id == source_id)
            .cloned()
            .ok_or_else(|| format!("未找到学习资料 `{source_id}`"))?;
        self.vault
            .load_material_view(notebook_id, &src)
            .map_err(|e| e.to_string())
    }

    pub async fn save_study_material_annotations(
        &self,
        notebook_id: &str,
        source_id: &str,
        annotations: MaterialAnnotationFile,
    ) -> Result<(), String> {
        let doc = self.active_material_notebook(notebook_id).await?;
        if !doc.sources.iter().any(|s| s.id == source_id) {
            return Err("学习资料访问被拒绝：该资料不属于当前笔记本".to_string());
        }
        self.vault
            .save_material_annotations(notebook_id, source_id, &annotations)
            .map_err(|e| e.to_string())
    }

    pub async fn delete_study_material(
        &self,
        notebook_id: &str,
        source_id: &str,
    ) -> Result<(), String> {
        let doc = self.active_material_notebook(notebook_id).await?;
        let src = doc
            .sources
            .iter()
            .find(|s| s.id == source_id)
            .ok_or_else(|| "学习资料访问被拒绝：该资料不属于当前笔记本".to_string())?;
        self.vault
            .delete_study_material_files(notebook_id, source_id, src.file_path.as_deref())
            .map_err(|e| e.to_string())
    }

    pub async fn import_study_files(
        &self,
        notebook_id: &str,
        paths: Vec<String>,
    ) -> Result<Vec<NotebookSource>, String> {
        self.active_material_notebook(notebook_id).await?;
        let mut imported = Vec::new();
        for p in paths {
            let src = self
                .vault
                .import_study_file(notebook_id, std::path::Path::new(&p))
                .map_err(|e| e.to_string())?;
            imported.push(src);
        }
        // If importing into the currently loaded notebook, append & save immediately
        let _serial = self.save_gate.lock().await;
        let mut live = self.document.write().await;
        if live.id == notebook_id {
            let mut next = live.clone();
            next.sources.extend(imported.clone());
            next.revision += 1;
            self.persist_vault_snapshot(next.clone())
                .await
                .map_err(|error| format!("保存导入资料失败：{error}"))?;
            *live = next;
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
        self.active_material_notebook(notebook_id).await?;
        let src = self
            .vault
            .save_uploaded_base64(notebook_id, file_name, mime_type.as_deref(), &bytes_base64)
            .map_err(|e| e.to_string())?;
        let _serial = self.save_gate.lock().await;
        let mut live = self.document.write().await;
        if live.id == notebook_id {
            let mut next = live.clone();
            next.sources.insert(0, src.clone());
            next.revision += 1;
            self.persist_vault_snapshot(next.clone())
                .await
                .map_err(|error| format!("保存上传资料失败：{error}"))?;
            *live = next;
        }
        Ok(src)
    }
}
