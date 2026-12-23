use super::VaultStore;
use crate::VaultError;
use std::path::{Path, PathBuf};
use uuid::Uuid;

/// Write via a sibling temp file + rename so a crash or concurrent read never sees
/// a half-written canvas/index/annotation file.
pub(crate) fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), VaultError> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file");
    let stamp = &Uuid::new_v4().to_string()[..8];
    let tmp = path.with_file_name(format!(".{name}.tmp-{stamp}"));
    use std::io::Write;
    let mut file = std::fs::File::create_new(&tmp)?;
    let written = file.write_all(bytes).and_then(|_| file.sync_all());
    drop(file);
    if let Err(e) = written.and_then(|_| std::fs::rename(&tmp, path)) {
        let _ = std::fs::remove_file(&tmp);
        return Err(VaultError::Io(e));
    }
    Ok(())
}

/// Map an arbitrary document id to a single safe path component. Normal ids
/// (`nb-...`, `sess-...`, `card-...`, `src-...`) are unchanged; any separator,
/// `..`, whitespace or reserved character is replaced with `_`.
pub(crate) fn safe_file_stem(value: &str) -> String {
    let mut out: String = value
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .take(128)
        .collect();
    if out.is_empty() || out == "." || out == ".." {
        out = "item".into();
    }
    out
}

impl VaultStore {
    pub(crate) fn notebook_dir(&self, id: &str) -> PathBuf {
        self.root.join("notebooks").join(safe_file_stem(id))
    }
}
