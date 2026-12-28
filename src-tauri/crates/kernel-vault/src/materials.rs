use super::ids::{atomic_write, safe_file_stem};
use super::VaultStore;
use super::transaction::Target;
use crate::extractors::{
    extract_basic_pdf_text, extract_docx_sections, extract_ooxml_text, extract_pptx_sections,
};
use crate::models::{
    CanvasDocument, MaterialAnnotationFile, MaterialSection, MaterialViewPayload, NotebookSource,
};
use crate::paths::confine_existing_file;
use crate::VaultError;
use base64::Engine;
use chrono::Utc;
use std::path::{Path, PathBuf};
use uuid::Uuid;

/// Keep in sync with ATTACHMENT_PREVIEW_MAX_BYTES in src/utils/attachmentPolicy.ts.
/// This limits optional in-memory preview parsing only; the original file is
/// always stored in full and can be arbitrarily large.
const UPLOAD_PREVIEW_MAX_BYTES: u64 = 16 * 1024 * 1024;
const TEXT_PREVIEW_READ_BYTES: u64 = 4 * 24_000;

/// Encode a previously confined image for a slide, using its signature for the MIME type.
pub fn study_image_data_url(path: &std::path::Path) -> Option<String> {
    let bytes = std::fs::read(path).ok()?;
    let mime = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "png"
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        "jpeg"
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        "gif"
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        "webp"
    } else {
        return None;
    };
    Some(format!("data:image/{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

/// Make a single filename component safe for the workspace even when it came
/// from an uploaded/Drop filename. The UUID prefix at the call-site already
/// avoids most collisions and reserved device names, but sanitize the raw
/// component itself so diagnostics and future callers cannot reintroduce NUL,
/// CR/LF, trailing-dot or CON/NUL-style Win32 path surprises.
fn sanitize_material_file_component(raw: &str) -> String {
    let replaced: String = raw
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = replaced.trim_end_matches(|c| c == '.' || c == ' ');
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return "study_file".into();
    }
    let stem = trimmed.split('.').next().unwrap_or(trimmed).to_ascii_uppercase();
    let numbered_device = |rest: &str| {
        rest.len() == 1 && matches!(rest.as_bytes()[0], b'1'..=b'9')
    };
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || stem.strip_prefix("COM").is_some_and(numbered_device)
        || stem.strip_prefix("LPT").is_some_and(numbered_device);
    if reserved {
        format!("_{trimmed}")
    } else {
        trimmed.to_string()
    }
}

/// Use an exclusive destination for every selection, including repeated names.
/// Keep the display title intact even if the filesystem cannot fit a prefixed name.
fn store_material(
    dir: &Path,
    name: &str,
    mut input: impl std::io::Read,
) -> Result<(PathBuf, u64), VaultError> {
    // Reserve 32 hex digits and the underscore before the filename.
    const SUFFIX_BYTES: usize = 255 - 32 - 1;
    let safe_name = sanitize_material_file_component(name);
    let suffix = if safe_name.len() <= SUFFIX_BYTES {
        safe_name
    } else {
        match Path::new(&safe_name).extension().and_then(|s| s.to_str()) {
            Some(ext) if "file.".len() + ext.len() <= SUFFIX_BYTES => format!("file.{ext}"),
            _ => "file".to_owned(),
        }
    };
    loop {
        let path = dir.join(format!("{}_{suffix}", Uuid::new_v4().simple()));
        let mut output = match std::fs::File::create_new(&path) {
            Ok(file) => file,
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.into()),
        };
        let result = std::io::copy(&mut input, &mut output);
        drop(output);
        match result {
            Ok(size) => return Ok((path, size)),
            Err(e) => {
                let _ = std::fs::remove_file(path);
                return Err(e.into());
            }
        }
    }
}

// File type selects a decoder only. Unknown formats keep their original bytes and MIME.
fn text_kind(ext: &str, mime: &str) -> Option<&'static str> {
    match ext {
        "py" | "rs" | "ts" | "tsx" | "js" | "jsx" | "c" | "cpp" | "h" | "java" | "go"
        | "sql" | "sh" | "ps1" => Some("code"),
        "txt" | "text" | "md" | "markdown" | "json" | "jsonc" | "csv" | "tsv" | "log"
        | "xml" | "yaml" | "yml" | "toml" | "ini" | "cfg" | "conf" | "css" | "scss"
        | "less" | "html" | "htm" | "mjs" | "cjs" | "kt" | "kts" | "swift" | "rb"
        | "php" | "cc" | "hpp" | "cs" | "bash" | "zsh" | "bat" | "cmd" | "tex"
        | "latex" | "gradle" | "properties" | "rst" | "adoc" => Some("note"),
        _ if mime.starts_with("text/") || matches!(
            mime.split(';').next().unwrap_or(""),
            "application/json" | "application/xml" | "application/yaml" | "application/yml"
            | "application/javascript" | "application/ecmascript" | "application/x-javascript"
            | "application/x-httpd-php" | "application/x-sh" | "application/sql"
            | "application/toml" | "application/x-tex" | "application/rtf"
        ) => Some("note"),
        _ => None,
    }
}

fn file_metadata(mime: &str, size: u64) -> (String, String, String) {
    let mime = if mime.is_empty() { "application/octet-stream" } else { mime };
    let message = if size == 0 { "文件为空。" } else { "已保存原文件，暂时无法预览此格式。" };
    ("file".into(), mime.into(), message.into())
}

fn text_metadata(kind: &str, mime: &str, bytes: &[u8]) -> (String, String, String) {
    let mime = if mime.is_empty() { "text/plain" } else { mime };
    let preview = String::from_utf8_lossy(&bytes[..bytes.len().min(4 * 24_000)]);
    (kind.into(), mime.into(), preview.chars().take(24_000).collect())
}

fn uploaded_original_name(file_name: &str) -> String {
    Path::new(file_name)
        .file_name()
        .and_then(|s| s.to_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("study_file")
        .to_string()
}

/// Classify an upload whose bytes live in the Vault as a real file. Large PDFs
/// and Office archives skip only optional text pre-extraction; text previews
/// read a bounded prefix instead of pulling the whole source into memory.
fn uploaded_metadata_from_disk(
    dest_path: &Path,
    orig_name: &str,
    size_bytes: u64,
    mime_hint: &str,
) -> Result<(String, String, String), VaultError> {
    let ext = Path::new(orig_name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if size_bytes == 0 {
        return Ok(file_metadata(mime_hint, 0));
    }
    if matches!(
        ext.as_str(),
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp"
    ) || mime_hint.starts_with("image/")
    {
        let mime = if mime_hint.starts_with("image/") {
            mime_hint.to_string()
        } else {
            match ext.as_str() {
                "jpg" | "jpeg" => "image/jpeg".to_string(),
                "webp" => "image/webp".to_string(),
                "gif" => "image/gif".to_string(),
                "bmp" => "image/bmp".to_string(),
                _ => "image/png".to_string(),
            }
        };
        return Ok((
            "image".to_string(),
            mime,
            format!(
                "[学习图片资料] 文件名：{orig_name}（{size_bytes} 字节），可在应用内打开查看与批注。"
            ),
        ));
    }
    if ext == "pdf" || mime_hint == "application/pdf" {
        let body = if size_bytes > UPLOAD_PREVIEW_MAX_BYTES {
            format!(
                "[PDF 资料] {orig_name}（{size_bytes} 字节）。文件较大，已完整保存至本地 Vault；为降低内存占用，导入时未解析正文。"
            )
        } else {
            let bytes = std::fs::read(dest_path)?;
            let text = extract_basic_pdf_text(&bytes);
            if text.trim().is_empty() {
                format!(
                    "[PDF 资料] {orig_name}（{size_bytes} 字节）。该 PDF 含公式/图表或为扫描件，已保存至本地 Vault，请调用 `read_pdf_pages` 获取高清页面截图视觉精读。"
                )
            } else {
                text.chars().take(24_000).collect()
            }
        };
        return Ok(("pdf".to_string(), "application/pdf".to_string(), body));
    }
    if matches!(ext.as_str(), "docx" | "pptx" | "xlsx") {
        let (kind, mime, text) = if size_bytes > UPLOAD_PREVIEW_MAX_BYTES {
            (
                "doc".to_string(),
                "application/vnd.openxmlformats-officedocument".to_string(),
                format!(
                    "[Office 文档] {orig_name}（{size_bytes} 字节）。文件较大，已完整保存至本地 Vault；为降低内存占用，导入时未解析正文。"
                ),
            )
        } else {
            let text = extract_ooxml_text(dest_path, &ext).unwrap_or_else(|_| {
                format!(
                    "[Office 文档] {orig_name}（{size_bytes} 字节），路径：{}",
                    dest_path.display()
                )
            });
            (
                "doc".to_string(),
                "application/vnd.openxmlformats-officedocument".to_string(),
                text.chars().take(24_000).collect(),
            )
        };
        return Ok((kind, mime, text));
    }
    if let Some(kind) = text_kind(&ext, mime_hint) {
        use std::io::Read;
        let mut preview = Vec::new();
        std::fs::File::open(dest_path)?
            .take(TEXT_PREVIEW_READ_BYTES)
            .read_to_end(&mut preview)?;
        return Ok(text_metadata(kind, mime_hint, &preview));
    }
    Ok(file_metadata(mime_hint, size_bytes))
}

impl VaultStore {
    /// Canonical directory of an existing notebook workspace, or `None` when the
    /// notebook id is malformed or the workspace has not been created yet.
    pub fn confined_notebook_workspace(&self, notebook_id: &str) -> Option<PathBuf> {
        if notebook_id.is_empty() || safe_file_stem(notebook_id) != notebook_id {
            return None;
        }
        self.notebook_dir(notebook_id).canonicalize().ok()
    }

    /// Resolve a document-supplied path (absolute, or relative to the notebook
    /// workspace) and return it only when it canonicalizes to an existing
    /// regular file *inside* that workspace. `..`, absolute host paths and
    /// symlinks that escape the workspace are rejected.
    ///
    /// `NotebookSource.file_path` in an imported notebook is attacker-controlled
    /// metadata, so every consumer that opens it must go through this check.
    pub fn confine_notebook_file(&self, notebook_id: &str, raw_path: &str) -> Option<PathBuf> {
        let workspace = self.confined_notebook_workspace(notebook_id)?;
        confine_existing_file(&workspace, raw_path)
    }

    /// Extracts readable text from an uploaded file's raw bytes (supports PDF, DOCX, PPTX, Markdown, TXT, Code)
    /// so composer attachments work identically on Android and Windows without requiring POSIX file paths.
    pub fn extract_uploaded_bytes(&self, file_name: &str, bytes: &[u8]) -> Result<String, VaultError> {
        let ext = Path::new(file_name)
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        // Only the archive decoders need a seekable file.
        match ext.as_str() {
            "pdf" => return Ok(extract_basic_pdf_text(bytes)),
            "docx" | "pptx" | "xlsx" | "odt" | "ods" | "odp" => {}
            _ if text_kind(&ext, "").is_some() => return Ok(String::from_utf8_lossy(bytes).into_owned()),
            _ => return Ok(String::new()),
        }
        let tmp_path = std::env::temp_dir().join(format!("jj_upload_{}.{ext}", Uuid::new_v4().simple()));
        let mut file = std::fs::File::create_new(&tmp_path)?;
        let written = std::io::Write::write_all(&mut file, bytes);
        drop(file);
        let res = written.map_err(VaultError::Io).and_then(|_| match ext.as_str() {
            "docx" => extract_docx_sections(&tmp_path).map(|secs| {
                secs.into_iter()
                    .map(|s| format!("## {}\n{}", s.title, s.blocks.join("\n")))
                    .collect::<Vec<_>>()
                    .join("\n\n")
            }),
            "pptx" => extract_pptx_sections(&tmp_path).map(|secs| {
                secs.into_iter()
                    .map(|s| {
                        let mut slide = format!("## {}\n{}", s.title, s.blocks.join("\n"));
                        if let Some(notes) = s.notes {
                            slide.push_str("\nNotes: ");
                            slide.push_str(&notes);
                        }
                        slide
                    })
                    .collect::<Vec<_>>()
                    .join("\n\n")
            }),
            _ => extract_ooxml_text(&tmp_path, &ext),
        });
        let _ = std::fs::remove_file(&tmp_path);
        res
    }

    pub fn extract_uploaded_base64(
        &self,
        file_name: &str,
        base64_data: &str,
    ) -> Result<String, VaultError> {
        let cleaned = base64_data
            .split_once(";base64,")
            .map(|(_, b)| b)
            .unwrap_or(base64_data)
            .trim();
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(cleaned)
            .map_err(|e| {
                VaultError::Io(std::io::Error::new(
                    std::io::ErrorKind::InvalidData,
                    format!("Base64 decode failed: {e}"),
                ))
            })?;
        self.extract_uploaded_bytes(file_name, &bytes)
    }

    /// Saves raw uploaded bytes (from Hub file upload OR any composer photo/file attachment,
    /// including Android `content://` WebView reads) durably into `notebooks/<notebook_id>/sources/`,
    /// parses its readable text, and returns a full `NotebookSource` that can be opened in-app!
    pub fn save_uploaded_bytes(
        &self,
        notebook_id: &str,
        file_name: &str,
        mime_type_hint: Option<&str>,
        bytes: &[u8],
    ) -> Result<NotebookSource, VaultError> {
        let sources_dir = self.notebook_dir(notebook_id).join("sources");
        std::fs::create_dir_all(&sources_dir)?;

        let orig_name = uploaded_original_name(file_name);
        let (dest_path, size_bytes) = store_material(&sources_dir, &orig_name, bytes)?;
        let ext = Path::new(&orig_name)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let mime_hint = mime_type_hint.unwrap_or("").to_ascii_lowercase();

        let (kind, mime_type, extracted) = if bytes.is_empty() {
            file_metadata(&mime_hint, 0)
        } else if matches!(
            ext.as_str(),
            "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp"
        ) || mime_hint.starts_with("image/")
        {
            let mime = if mime_hint.starts_with("image/") {
                mime_hint
            } else {
                match ext.as_str() {
                    "jpg" | "jpeg" => "image/jpeg".to_string(),
                    "webp" => "image/webp".to_string(),
                    "gif" => "image/gif".to_string(),
                    "bmp" => "image/bmp".to_string(),
                    _ => "image/png".to_string(),
                }
            };
            (
                "image".to_string(),
                mime,
                format!(
                    "[学习图片资料] 文件名：{orig_name}（{size_bytes} 字节），可在应用内打开查看与批注。"
                ),
            )
        } else if ext == "pdf" || mime_hint == "application/pdf" {
            let text = extract_basic_pdf_text(bytes);
            let body = if text.trim().is_empty() {
                format!(
                    "[PDF 资料] {orig_name}（{size_bytes} 字节）。该 PDF 含公式/图表或为扫描件，已保存至本地 Vault，请调用 `read_pdf_pages` 获取高清页面截图视觉精读。"
                )
            } else {
                text.chars().take(24_000).collect()
            };
            ("pdf".to_string(), "application/pdf".to_string(), body)
        } else if matches!(ext.as_str(), "docx" | "pptx" | "xlsx") {
            let text = extract_ooxml_text(&dest_path, &ext).unwrap_or_else(|_| {
                format!(
                    "[Office 文档] {orig_name}（{size_bytes} 字节），路径：{}",
                    dest_path.display()
                )
            });
            (
                "doc".to_string(),
                "application/vnd.openxmlformats-officedocument".to_string(),
                text.chars().take(24_000).collect(),
            )
        } else if let Some(kind) = text_kind(&ext, &mime_hint) {
            text_metadata(kind, &mime_hint, bytes)
        } else {
            file_metadata(&mime_hint, size_bytes)
        };

        Ok(NotebookSource {
            id: format!("src-{}", Uuid::new_v4().simple()),
            title: orig_name,
            kind,
            content: extracted,
            file_path: Some(dest_path.to_string_lossy().into_owned()),
            size_bytes: Some(size_bytes),
            mime_type: Some(mime_type),
            added_at: Utc::now(),
        })
    }

    pub fn save_uploaded_base64(
        &self,
        notebook_id: &str,
        file_name: &str,
        mime_type_hint: Option<&str>,
        base64_data: &str,
    ) -> Result<NotebookSource, VaultError> {
        let cleaned = base64_data
            .split_once(";base64,")
            .map(|(_, b)| b)
            .unwrap_or(base64_data)
            .trim();
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(cleaned)
            .map_err(|e| {
                VaultError::Io(std::io::Error::new(
                    std::io::ErrorKind::InvalidData,
                    format!("Base64 decode failed: {e}"),
                ))
            })?;
        self.save_uploaded_bytes(notebook_id, file_name, mime_type_hint, &bytes)
    }

    /// Save a byte stream that the native upload resource already staged on
    /// disk. The file is copied with `std::io::copy`, never collected into a
    /// `Vec<u8>` or base64 string on this path.
    pub fn save_uploaded_staged_file(
        &self,
        notebook_id: &str,
        file_name: &str,
        mime_type_hint: Option<&str>,
        staged_path: &Path,
    ) -> Result<NotebookSource, VaultError> {
        let sources_dir = self.notebook_dir(notebook_id).join("sources");
        std::fs::create_dir_all(&sources_dir)?;
        let orig_name = uploaded_original_name(file_name);
        let (dest_path, size_bytes) = store_material(
            &sources_dir,
            &orig_name,
            std::fs::File::open(staged_path)?,
        )?;
        let mime_hint = mime_type_hint.unwrap_or("").to_ascii_lowercase();
        let (kind, mime_type, extracted) =
            uploaded_metadata_from_disk(&dest_path, &orig_name, size_bytes, &mime_hint)?;
        Ok(NotebookSource {
            id: format!("src-{}", Uuid::new_v4().simple()),
            title: orig_name,
            kind,
            content: extracted,
            file_path: Some(dest_path.to_string_lossy().into_owned()),
            size_bytes: Some(size_bytes),
            mime_type: Some(mime_type),
            added_at: Utc::now(),
        })
    }

    /// Import a local study file into `notebooks/<notebook_id>/sources/`, extracting
    /// readable text (UTF-8 text/code/markdown, OOXML `.docx`/`.pptx`/`.xlsx`, basic `.pdf` text,
    /// or image metadata) so the AI can immediately reference and inspect it.
    pub fn import_study_file(
        &self,
        notebook_id: &str,
        src_path: &Path,
    ) -> Result<NotebookSource, VaultError> {
        if !src_path.exists() {
            return Err(VaultError::NotFound(format!(
                "文件不存在：{}",
                src_path.display()
            )));
        }
        let sources_dir = self.notebook_dir(notebook_id).join("sources");
        std::fs::create_dir_all(&sources_dir)?;

        let orig_name = src_path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("study_file")
            .to_string();
        let (dest_path, size_bytes) = store_material(
            &sources_dir, &orig_name, std::fs::File::open(src_path)?,
        )?;
        let ext = src_path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();

        let (kind, mime_type, extracted) = match ext.as_str() {
            _ if size_bytes == 0 => file_metadata("", 0),
            "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" => {
                let mime = match ext.as_str() {
                    "jpg" | "jpeg" => "image/jpeg",
                    "webp" => "image/webp",
                    "gif" => "image/gif",
                    "bmp" => "image/bmp",
                    _ => "image/png",
                };
                (
                    "image".to_string(),
                    mime.to_string(),
                    format!(
                        "[本地图片资料] 文件名：{orig_name}（{size_bytes} 字节），保存路径：{}",
                        dest_path.display()
                    ),
                )
            }
            "pdf" => {
                let bytes = std::fs::read(&dest_path)?;
                let text = extract_basic_pdf_text(&bytes);
                let body = if text.trim().is_empty() {
                    format!(
                        "[PDF 资料] {orig_name}（{size_bytes} 字节）。该 PDF 可能为扫描件或压缩流，已保存至 `{}`，可结合本地脚本/工具解析。",
                        dest_path.display()
                    )
                } else {
                    text.chars().take(24_000).collect()
                };
                ("pdf".to_string(), "application/pdf".to_string(), body)
            }
            "docx" | "pptx" | "xlsx" => {
                let text = extract_ooxml_text(&dest_path, &ext).unwrap_or_else(|_| {
                    format!(
                        "[Office 文档] {orig_name}（{size_bytes} 字节），路径：{}",
                        dest_path.display()
                    )
                });
                (
                    "doc".to_string(),
                    "application/vnd.openxmlformats-officedocument".to_string(),
                    text.chars().take(24_000).collect(),
                )
            }
            _ => match text_kind(&ext, "") {
                Some(kind) => {
                    use std::io::Read;
                    let mut preview = Vec::new();
                    std::fs::File::open(&dest_path)?.take(4 * 24_000).read_to_end(&mut preview)?;
                    text_metadata(kind, "", &preview)
                }
                None => file_metadata("", size_bytes),
            },
        };

        Ok(NotebookSource {
            id: format!("src-{}", Uuid::new_v4().simple()),
            title: orig_name,
            kind,
            content: extracted,
            file_path: Some(dest_path.to_string_lossy().into_owned()),
            size_bytes: Some(size_bytes),
            mime_type: Some(mime_type),
            added_at: Utc::now(),
        })
    }

    pub fn load_material_view(
        &self,
        notebook_id: &str,
        source: &NotebookSource,
    ) -> Result<MaterialViewPayload, VaultError> {
        let ann_path = self
            .notebook_dir(notebook_id)
            .join("annotations")
            .join(format!("{}.json", safe_file_stem(&source.id)));
        let annotations: MaterialAnnotationFile = if ann_path.exists() {
            std::fs::read_to_string(&ann_path)
                .ok()
                .and_then(|s| serde_json::from_str(&s).ok())
                .unwrap_or_default()
        } else {
            MaterialAnnotationFile::default()
        };

        // Never open a raw document-supplied path: it must canonicalize to a
        // file within this notebook's workspace.
        let fp_opt = source
            .file_path
            .as_deref()
            .and_then(|fp| self.confine_notebook_file(notebook_id, fp));
        if source.kind == "file" {
            return Ok(MaterialViewPayload {
                source: source.clone(),
                render_kind: "text".into(),
                binary_base64: None,
                sections: vec![MaterialSection {
                    index: 1,
                    title: source.title.clone(),
                    blocks: vec![source.content.clone()],
                    tables: vec![],
                    notes: None,
                }],
                annotations,
            });
        }
        let ext = fp_opt
            .as_deref()
            .and_then(|p| p.extension())
            .and_then(|e| e.to_str())
            .or_else(|| Path::new(&source.title).extension().and_then(|e| e.to_str()))
            .unwrap_or("")
            .to_ascii_lowercase();
        let preview_bytes = fp_opt
            .as_deref()
            .and_then(|p| std::fs::metadata(p).ok())
            .map(|m| m.len())
            .unwrap_or(0);
        let oversized_preview = preview_bytes > UPLOAD_PREVIEW_MAX_BYTES;
        if oversized_preview
            && (ext == "pdf"
                || ext == "docx"
                || ext == "pptx"
                || source.kind == "image"
                || matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp"))
        {
            return Err(VaultError::Io(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                format!(
                    "此文件较大（{preview_bytes} 字节），已完整保存在学习资料库中；为避免内存不足，预览器不会整页载入。"
                ),
            )));
        }

        if ext == "pdf" {
            let b64 = fp_opt
                .as_deref()
                .and_then(|p| std::fs::read(p).ok())
                .map(|bytes| base64::engine::general_purpose::STANDARD.encode(bytes));
            return Ok(MaterialViewPayload {
                source: source.clone(),
                render_kind: "pdf".into(),
                binary_base64: b64,
                sections: vec![],
                annotations,
            });
        }

        if matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp")
            || source.kind == "image"
        {
            let mime = source.mime_type.as_deref().unwrap_or("image/png");
            let b64 = fp_opt
                .as_deref()
                .and_then(|p| std::fs::read(p).ok())
                .map(|bytes| {
                    format!(
                        "data:{mime};base64,{}",
                        base64::engine::general_purpose::STANDARD.encode(bytes)
                    )
                });
            return Ok(MaterialViewPayload {
                source: source.clone(),
                render_kind: "image".into(),
                binary_base64: b64,
                sections: vec![],
                annotations,
            });
        }

        if ext == "docx" {
            let sections = fp_opt
                .as_deref()
                .and_then(|p| extract_docx_sections(p).ok())
                .filter(|v| !v.is_empty())
                .unwrap_or_else(|| {
                    vec![MaterialSection {
                        index: 1,
                        title: source.title.clone(),
                        blocks: source.content.lines().map(String::from).collect(),
                        tables: vec![],
                        notes: None,
                    }]
                });
            return Ok(MaterialViewPayload {
                source: source.clone(),
                render_kind: "docx".into(),
                binary_base64: None,
                sections,
                annotations,
            });
        }

        if ext == "pptx" {
            let sections = fp_opt
                .as_deref()
                .and_then(|p| extract_pptx_sections(p).ok())
                .filter(|v| !v.is_empty())
                .unwrap_or_else(|| {
                    vec![MaterialSection {
                        index: 1,
                        title: source.title.clone(),
                        blocks: source.content.lines().map(String::from).collect(),
                        tables: vec![],
                        notes: None,
                    }]
                });
            return Ok(MaterialViewPayload {
                source: source.clone(),
                render_kind: "pptx".into(),
                binary_base64: None,
                sections,
                annotations,
            });
        }

        let full_text = if oversized_preview {
            use std::io::Read;
            fp_opt
                .as_deref()
                .and_then(|p| {
                    let mut preview = Vec::new();
                    std::fs::File::open(p)
                        .ok()?
                        .take(TEXT_PREVIEW_READ_BYTES * 4)
                        .read_to_end(&mut preview)
                        .ok()?;
                    let mut text = String::from_utf8_lossy(&preview).into_owned();
                    text.push_str("\n\n[文件较大，预览仅显示开头部分；完整文件已保存在学习资料库。]");
                    Some(text)
                })
                .unwrap_or_else(|| source.content.clone())
        } else {
            fp_opt
                .as_deref()
                .and_then(|p| std::fs::read_to_string(p).ok())
                .unwrap_or_else(|| source.content.clone())
        };
        Ok(MaterialViewPayload {
            source: source.clone(),
            render_kind: "text".into(),
            binary_base64: None,
            sections: vec![MaterialSection {
                index: 1,
                title: source.title.clone(),
                blocks: vec![full_text],
                tables: vec![],
                notes: None,
            }],
            annotations,
        })
    }

    pub fn save_material_annotations(
        &self,
        notebook_id: &str,
        source_id: &str,
        annotations: &MaterialAnnotationFile,
    ) -> Result<(), VaultError> {
        let dir = self.notebook_dir(notebook_id).join("annotations");
        std::fs::create_dir_all(&dir)?;
        let path = dir.join(format!("{}.json", safe_file_stem(source_id)));
        atomic_write(&path, serde_json::to_string_pretty(annotations)?.as_bytes())?;
        Ok(())
    }

    /// Journal metadata, annotations and the last reference to a managed copy
    /// together. Never turn an imported path into an arbitrary journal target.
    pub fn save_after_material_removal(
        &self,
        next: &CanvasDocument,
        removed: &NotebookSource,
    ) -> Result<(), VaultError> {
        let mut removals = Vec::new();
        let annotation = safe_file_stem(&removed.id);
        if !next.sources.iter().any(|other| {
            let key = safe_file_stem(&other.id);
            key == annotation || (cfg!(windows) && key.eq_ignore_ascii_case(&annotation))
        }) {
            removals.push(Target::RemoveAnnotations(removed.id.clone()));
        }
        let workspace = self.confined_notebook_workspace(&next.id)
            .ok_or_else(|| VaultError::NotFound(next.id.clone()))?;
        if let Some(path) = removed.file_path.as_deref().and_then(|p| confine_existing_file(&workspace, p)) {
            let sources = workspace.join("sources");
            if path.parent() == Some(sources.as_path()) && !next.sources.iter().any(|s| {
                s.file_path.as_deref().and_then(|p| confine_existing_file(&workspace, p)).as_ref() == Some(&path)
            }) {
                if let Some(name) = path.file_name().and_then(|s| s.to_str()) {
                    removals.push(Target::RemoveSource(name.into()));
                }
            }
        }
        self.save_with_removals(next, removals)
    }

    /// Removes a notebook-owned study material's workspace copy and its annotation
    /// file. Only paths canonicalizing inside this notebook workspace are touched;
    /// external/imported metadata paths are never deleted.
    pub fn delete_study_material_files(
        &self,
        notebook_id: &str,
        source_id: &str,
        file_path: Option<&str>,
    ) -> Result<(), VaultError> {
        if let Some(raw_path) = file_path {
            if let Some(confined) = self.confine_notebook_file(notebook_id, raw_path) {
                match std::fs::remove_file(&confined) {
                    Ok(()) => {}
                    Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
                    Err(err) => return Err(err.into()),
                }
            }
        }
        let annotations = self
            .notebook_dir(notebook_id)
            .join("annotations")
            .join(format!("{}.json", safe_file_stem(source_id)));
        match std::fs::remove_file(annotations) {
            Ok(()) => {}
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
            Err(err) => return Err(err.into()),
        }
        Ok(())
    }
}

#[cfg(test)]
mod confinement_tests {
    use crate::{NotebookSource, VaultStore};
    use chrono::Utc;
    use uuid::Uuid;

    fn source(path: Option<&str>, content: &str, kind: &str, title: &str) -> NotebookSource {
        NotebookSource {
            id: "src-test".into(),
            title: title.into(),
            kind: kind.into(),
            content: content.into(),
            file_path: path.map(String::from),
            size_bytes: None,
            mime_type: Some("text/plain".into()),
            added_at: Utc::now(),
        }
    }

    #[test]
    fn material_view_only_reads_files_inside_the_notebook_workspace() {
        let root = std::env::temp_dir().join(format!("jj_vault_confine_{}", Uuid::new_v4()));
        let vault = VaultStore::new(root.join("vault")).unwrap();
        let note = vault.create_notebook("路径约束").unwrap();
        let workspace = vault.notebook_workspace_dir(&note.id);
        std::fs::create_dir_all(workspace.join("sources")).unwrap();
        let inside = workspace.join("sources").join("inside.txt");
        std::fs::write(&inside, "workspace file").unwrap();
        let outside = root.join("vault").join("outside.txt");
        std::fs::write(&outside, "TOP SECRET").unwrap();
        let outside_png = root.join("vault").join("outside.png");
        std::fs::write(&outside_png, b"SECRETPNG").unwrap();

        // Absolute paths and `..` traversal to host files must be rejected by the helper.
        assert!(vault
            .confine_notebook_file(&note.id, inside.to_string_lossy().as_ref())
            .is_some());
        assert!(vault
            .confine_notebook_file(&note.id, outside.to_string_lossy().as_ref())
            .is_none());
        assert!(vault
            .confine_notebook_file(&note.id, "../../outside.txt")
            .is_none());
        assert!(vault.confine_notebook_file("nb/../other", "x").is_none());
        assert!(vault.confine_notebook_file(&note.id, "").is_none());

        // The in-workspace file is still readable.
        let ok = source(Some(inside.to_string_lossy().as_ref()), "embedded", "note", "inside.txt");
        let view = vault.load_material_view(&note.id, &ok).unwrap();
        assert_eq!(view.sections[0].blocks[0], "workspace file");

        // An absolute path outside the workspace falls back to the embedded text, not the host file.
        let hostile = source(
            Some(outside.to_string_lossy().as_ref()),
            "embedded safe copy",
            "note",
            "outside.txt",
        );
        let view = vault.load_material_view(&note.id, &hostile).unwrap();
        assert_eq!(view.sections[0].blocks[0], "embedded safe copy");
        assert!(!view.sections[0].blocks[0].contains("TOP SECRET"));

        // An outside image is never base64-encoded into the viewer payload.
        let hostile_img = source(
            Some(outside_png.to_string_lossy().as_ref()),
            "",
            "image",
            "outside.png",
        );
        let view = vault.load_material_view(&note.id, &hostile_img).unwrap();
        assert!(view.binary_base64.is_none());

        // Relative `../..` escape also falls back to embedded content.
        let hostile_rel = source(Some("../../outside.txt"), "embedded relative", "note", "outside.txt");
        let view = vault.load_material_view(&note.id, &hostile_rel).unwrap();
        assert_eq!(view.sections[0].blocks[0], "embedded relative");

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn delete_study_material_files_removes_only_confined_copy_and_annotations() {
        let root = std::env::temp_dir().join(format!("jj_vault_delete_material_{}", Uuid::new_v4()));
        let vault = VaultStore::new(root.join("vault")).unwrap();
        let note = vault.create_notebook("资料删除").unwrap();
        let workspace = vault.notebook_workspace_dir(&note.id);
        let sources = workspace.join("sources");
        let annotations = vault.notebook_dir(&note.id).join("annotations");
        std::fs::create_dir_all(&sources).unwrap();
        std::fs::create_dir_all(&annotations).unwrap();
        let inside = sources.join("lesson.txt");
        std::fs::write(&inside, "owned copy").unwrap();
        let annotation = annotations.join("src-del.json");
        std::fs::write(&annotation, "{}").unwrap();
        let outside = root.join("outside.txt");
        std::fs::write(&outside, "not owned").unwrap();

        vault
            .delete_study_material_files(&note.id, "src-del", Some(inside.to_string_lossy().as_ref()))
            .unwrap();
        assert!(!inside.exists());
        assert!(!annotation.exists());
        assert!(outside.exists());

        // A foreign/relative escape path is never deleted; only the annotation
        // file belonging to this notebook + source id is removed, and a missing
        // workspace copy is treated as already deleted.
        std::fs::write(&inside, "owned copy again").unwrap();
        std::fs::write(&annotation, "{}").unwrap();
        vault
            .delete_study_material_files(&note.id, "src-del", Some(outside.to_string_lossy().as_ref()))
            .unwrap();
        assert!(outside.exists());
        assert!(inside.exists());
        assert!(!annotation.exists());
        vault
            .delete_study_material_files(&note.id, "src-del", Some(inside.to_string_lossy().as_ref()))
            .unwrap();
        vault
            .delete_study_material_files(&note.id, "src-del", Some(inside.to_string_lossy().as_ref()))
            .unwrap();
        assert!(!inside.exists());

        let _ = std::fs::remove_dir_all(&root);
    }
}

#[cfg(test)]
mod upload_filename_tests {
    use super::*;

    #[test]
    fn repeated_and_long_filenames_use_distinct_files_without_changing_titles() {
        let root = std::env::temp_dir().join(format!("jj_names_{}", Uuid::new_v4()));
        let vault = VaultStore::new(root.clone()).unwrap();
        let note = vault.create_notebook("同名资料").unwrap();
        let name = format!("{}.txt", "长".repeat(128));
        let first = vault.save_uploaded_bytes(&note.id, &name, None, b"first").unwrap();
        let second = vault.save_uploaded_bytes(&note.id, &name, None, b"second").unwrap();
        assert_eq!(first.title, name);
        assert_eq!(second.title, name);
        assert_ne!(first.id, second.id);
        assert_ne!(first.file_path, second.file_path);
        assert_eq!(std::fs::read(first.file_path.unwrap()).unwrap(), b"first");
        assert_eq!(std::fs::read(second.file_path.unwrap()).unwrap(), b"second");
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn generic_uploads_preserve_bytes_without_exposing_binary_data_as_text() {
        let root = std::env::temp_dir().join(format!("jj_binary_{}", Uuid::new_v4()));
        let vault = VaultStore::new(root.clone()).unwrap();
        let note = vault.create_notebook("任意格式").unwrap();
        let raw = b"not model text\0\xff";
        let path = root.join("archive.custom");
        std::fs::write(&path, raw).unwrap();
        let encoded = base64::engine::general_purpose::STANDARD.encode(raw);
        let uploaded = vault.save_uploaded_base64(&note.id, "archive.custom", Some("application/zip"), &encoded).unwrap();
        assert_eq!(uploaded.mime_type.as_deref(), Some("application/zip"));
        for source in [uploaded, vault.import_study_file(&note.id, &path).unwrap()] {
            assert_eq!(source.kind, "file");
            assert_eq!(std::fs::read(source.file_path.as_ref().unwrap()).unwrap(), raw);
            assert!(!source.content.contains("not model text"));
            let view = vault.load_material_view(&note.id, &source).unwrap();
            assert_eq!(view.sections[0].blocks, vec![source.content]);
        }
        let empty = vault.save_uploaded_base64(&note.id, "empty.pdf", None, "").unwrap();
        assert_eq!(empty.size_bytes, Some(0));
        assert_eq!(vault.load_material_view(&note.id, &empty).unwrap().render_kind, "text");
        let plain = vault.save_uploaded_bytes(&note.id, "lesson.abc", Some("text/plain"), b"hello").unwrap();
        assert_eq!(plain.content, "hello");
        let unknown = vault.save_uploaded_bytes(&note.id, "no-extension", None, b"not model text").unwrap();
        assert_eq!(unknown.kind, "file");
        assert!(!unknown.content.contains("not model text"));
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn uploaded_filename_component_neutralizes_controls_reserved_devices_and_trailing_dots() {
        assert_eq!(sanitize_material_file_component("chap\u{0000}ter\u{0007}\r\n.txt"), "chap_ter___.txt");
        assert_eq!(sanitize_material_file_component("CON.txt"), "_CON.txt");
        assert_eq!(sanitize_material_file_component("nul"), "_nul");
        assert_eq!(sanitize_material_file_component("COM1.notes.md"), "_COM1.notes.md");
        assert_eq!(sanitize_material_file_component("LPT9"), "_LPT9");
        assert_eq!(sanitize_material_file_component("COM10.txt"), "COM10.txt");
        assert_eq!(sanitize_material_file_component("lesson... "), "lesson");
        assert_eq!(sanitize_material_file_component("   "), "study_file");
        assert_eq!(sanitize_material_file_component("a<b>c:d\"e/f\\g|h?i*j.pdf"), "a_b_c_d_e_f_g_h_i_j.pdf");
    }

    #[test]
    fn uploaded_material_on_disk_uses_sanitized_component() {
        let root = std::env::temp_dir().join(format!("jj_vault_upload_name_{}", Uuid::new_v4()));
        let vault = VaultStore::new(root.join("vault")).unwrap();
        let note = vault.create_notebook("上传文件名").unwrap();
        let saved = vault
            .save_uploaded_bytes(&note.id, "evil\u{0007}\r\nCON?.txt", Some("text/plain"), b"safe text")
            .unwrap();
        let saved_path = saved.file_path.as_deref().expect("uploaded source has a file_path");
        let path = Path::new(saved_path);
        let name = path.file_name().and_then(|s| s.to_str()).unwrap();
        assert_eq!(name, &name.chars().filter(|c| !c.is_control()).collect::<String>());
        assert!(name.ends_with("_evil___CON_.txt"), "{name}");
        assert!(path.exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn staged_uploads_copy_large_files_without_parsing_optional_previews() {
        let root = std::env::temp_dir().join(format!("jj_staged_upload_{}", Uuid::new_v4()));
        let vault = VaultStore::new(root.join("vault")).unwrap();
        let note = vault.create_notebook("大附件").unwrap();
        let staging = root.join("staging");
        std::fs::create_dir_all(&staging).unwrap();

        let pdf = staging.join("huge.pdf");
        let mut file = std::fs::File::create(&pdf).unwrap();
        std::io::Write::write_all(&mut file, b"%PDF-1.7\n").unwrap();
        file.set_len(UPLOAD_PREVIEW_MAX_BYTES + 64).unwrap();
        drop(file);
        let saved = vault
            .save_uploaded_staged_file(&note.id, "huge.pdf", Some("application/pdf"), &pdf)
            .unwrap();
        assert_eq!(saved.kind, "pdf");
        assert_eq!(saved.size_bytes, Some(UPLOAD_PREVIEW_MAX_BYTES + 64));
        assert!(saved.content.contains("文件较大"));
        let saved_path = saved.file_path.as_ref().unwrap();
        assert_eq!(std::fs::metadata(saved_path).unwrap().len(), UPLOAD_PREVIEW_MAX_BYTES + 64);
        assert_eq!(std::fs::read(saved_path).unwrap().get(..5), Some(&b"%PDF-"[..]));
        assert!(pdf.exists(), "Vault copy must not move or mutate the cached staging file");
        let preview_error = vault.load_material_view(&note.id, &saved).unwrap_err().to_string();
        assert!(preview_error.contains("文件较大"), "{preview_error}");

        let text = staging.join("huge.txt");
        let mut file = std::fs::File::create(&text).unwrap();
        std::io::Write::write_all(&mut file, b"hello\n").unwrap();
        file.set_len(UPLOAD_PREVIEW_MAX_BYTES + 100).unwrap();
        drop(file);
        let saved = vault
            .save_uploaded_staged_file(&note.id, "huge.txt", Some("text/plain"), &text)
            .unwrap();
        assert_eq!(saved.kind, "note");
        assert_eq!(saved.content.chars().count(), 24_000);
        assert!(saved.content.starts_with("hello\n"));
        assert_eq!(saved.size_bytes, Some(UPLOAD_PREVIEW_MAX_BYTES + 100));
        let text_view = vault.load_material_view(&note.id, &saved).unwrap();
        assert_eq!(text_view.render_kind, "text");
        assert!(text_view.sections[0].blocks[0].contains("预览仅显示开头部分"));

        let small = staging.join("small.py");
        std::fs::write(&small, b"print('ok')").unwrap();
        let saved = vault
            .save_uploaded_staged_file(&note.id, "small.py", Some("text/x-python"), &small)
            .unwrap();
        assert_eq!(saved.kind, "code");
        assert_eq!(saved.content, "print('ok')");

        let empty = staging.join("empty.bin");
        std::fs::write(&empty, b"").unwrap();
        let saved = vault
            .save_uploaded_staged_file(&note.id, "empty.bin", None, &empty)
            .unwrap();
        assert_eq!(saved.size_bytes, Some(0));
        assert_eq!(saved.kind, "file");
        assert_eq!(std::fs::metadata(saved.file_path.as_ref().unwrap()).unwrap().len(), 0);

        let _ = std::fs::remove_dir_all(&root);
    }
}
