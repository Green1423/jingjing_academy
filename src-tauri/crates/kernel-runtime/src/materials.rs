//! Study material view, annotation, import and upload methods.

use super::*;
use kernel_vault::{MaterialAnnotationFile, MaterialViewPayload, NotebookSource};

impl AcademyRuntime {
    pub async fn load_study_material_view(
        &self,
        notebook_id: &str,
        source_id: &str,
    ) -> Result<MaterialViewPayload, String> {
        let doc = self.document.read().await.clone();
        let target_doc = if doc.id == notebook_id {
            doc
        } else {
            self.vault
                .load_notebook(notebook_id)
                .map_err(|e| e.to_string())?
        };
        let src = target_doc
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
        self.vault
            .save_material_annotations(notebook_id, source_id, &annotations)
            .map_err(|e| e.to_string())
    }

    pub async fn import_study_files(
        &self,
        notebook_id: &str,
        paths: Vec<String>,
    ) -> Result<Vec<NotebookSource>, String> {
        let mut imported = Vec::new();
        for p in paths {
            let src = self
                .vault
                .import_study_file(notebook_id, std::path::Path::new(&p))
                .map_err(|e| e.to_string())?;
            imported.push(src);
        }
        // If importing into the currently loaded notebook, append & save immediately
        let mut doc = self.document.write().await;
        if doc.id == notebook_id {
            doc.sources.extend(imported.clone());
            doc.revision += 1;
            let _ = self.vault.save_notebook(&doc);
        } else if let Ok(mut disk_doc) = self.vault.load_notebook(notebook_id) {
            disk_doc.sources.extend(imported.clone());
            disk_doc.revision += 1;
            let _ = self.vault.save_notebook(&disk_doc);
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
        let src = self
            .vault
            .save_uploaded_base64(notebook_id, file_name, mime_type.as_deref(), &bytes_base64)
            .map_err(|e| e.to_string())?;
        let mut doc = self.document.write().await;
        if doc.id == notebook_id {
            doc.sources.insert(0, src.clone());
            doc.revision += 1;
            let _ = self.vault.save_notebook(&doc);
        } else if let Ok(mut disk_doc) = self.vault.load_notebook(notebook_id) {
            disk_doc.sources.insert(0, src.clone());
            disk_doc.revision += 1;
            let _ = self.vault.save_notebook(&disk_doc);
        }
        Ok(src)
    }
}
