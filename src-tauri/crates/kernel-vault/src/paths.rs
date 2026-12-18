//! Workspace path confinement shared by vault, tool and export readers.

use std::path::{Path, PathBuf};

/// Resolve a document-supplied path against an already-canonical workspace
/// root. Returns an existing regular file only when its canonical target stays
/// inside that root; empty paths, `..` escapes, outside absolute paths and
/// escaping symlinks all return `None`.
pub fn confine_existing_file(canonical_root: &Path, raw_path: &str) -> Option<PathBuf> {
    if raw_path.trim().is_empty() {
        return None;
    }
    let raw = Path::new(raw_path);
    let candidate = if raw.is_absolute() {
        raw.to_path_buf()
    } else {
        canonical_root.join(raw)
    };
    let resolved = candidate.canonicalize().ok()?;
    (resolved.starts_with(canonical_root) && resolved.is_file()).then_some(resolved)
}
