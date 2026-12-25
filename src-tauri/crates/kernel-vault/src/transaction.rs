//! Single-process rollback journal. Only generated notebook targets can be
//! replayed. Renaming the journal is the commit point, before orphan cleanup.
use super::{ids::{atomic_write, safe_file_stem}, VaultError, VaultStore};
use serde::{Deserialize, Serialize};
use std::{fs, io, path::{Path, PathBuf}, sync::MutexGuard};

#[derive(Serialize, Deserialize)]
pub(super) enum Target {
    Index,
    Canvas,
    Card(Option<String>, String),
    Delete,
    RemoveSource(String),
    RemoveAnnotations(String),
}

// Journal replay may happen after a restart. Accept only a single filename
// under a fixed directory that still belongs to the notebook.
fn material_target(dir: &Path, folder: &str, name: &str) -> Result<PathBuf, VaultError> {
    if name.contains(['/', '\\', ':', '\0']) || Path::new(name).file_name() != Some(name.as_ref()) {
        return Err(io::Error::other("无效的资料文件名").into());
    }
    let parent = dir.join(folder);
    if parent.try_exists()? && parent.canonicalize()? != dir.canonicalize()?.join(folder) {
        return Err(io::Error::other("资料目录已重定向").into());
    }
    Ok(parent.join(name))
}

impl Target {
    fn is_removal(&self) -> bool {
        matches!(self, Self::Delete | Self::RemoveSource(_) | Self::RemoveAnnotations(_))
    }

    pub(super) fn path(&self, store: &VaultStore, id: &str) -> Result<PathBuf, VaultError> {
        let dir = store.notebook_dir(id);
        Ok(match self {
            Self::Index => store.root.join("notebooks.json"),
            Self::Canvas => dir.join("canvas.json"),
            Self::Delete => dir,
            Self::RemoveSource(name) => material_target(&dir, "sources", name)?,
            Self::RemoveAnnotations(key) => {
                material_target(&dir, "annotations", &format!("{}.json", safe_file_stem(key)))?
            }
            Self::Card(session, card) => {
                let base = match session {
                    Some(s) => dir.join("sessions").join(safe_file_stem(s)),
                    None => dir,
                };
                base.join("cards").join(format!("{}.md", safe_file_stem(card)))
            }
        })
    }
}

#[derive(Serialize, Deserialize)]
struct Journal {
    notebook: String,
    entries: Vec<(Target, bool)>,
}

impl VaultStore {
    pub(super) fn notebook_guard(&self) -> Result<MutexGuard<'_, ()>, VaultError> {
        let guard = self.notebook_io.lock().unwrap_or_else(|p| p.into_inner());
        self.recover_notebook_write()?;
        Ok(guard)
    }

    pub(super) fn recover_notebook_write(&self) -> Result<(), VaultError> {
        let pending = self.root.join(".jj-pending");
        let manifest = pending.join("journal.json");
        if !manifest.try_exists()? { return Ok(()); }
        let journal: Journal = serde_json::from_slice(&fs::read(&manifest)?)?;
        self.written_markdown.lock().unwrap_or_else(|p| p.into_inner()).clear();
        *self.index_snapshot.lock().unwrap_or_else(|p| p.into_inner()) = None;
        for (i, (target, existed)) in journal.entries.iter().enumerate().rev() {
            let dest = target.path(self, &journal.notebook)?;
            let backup = pending.join(i.to_string());
            if backup.try_exists()? {
                // A missing backup on retry means the original is already in place.
                fs::rename(backup, dest)?;
            } else if !existed && !target.is_removal() && dest.try_exists()? {
                fs::remove_file(dest)?;
            }
        }
        fs::remove_file(manifest)?;
        let _ = fs::remove_dir(pending);
        Ok(())
    }

    // Remove the manifest last. A failed cleanup (e.g. an open attachment)
    // must remain recognizable after restart, including an empty directory.
    pub(super) fn clear_committed_backup(&self) -> Result<(), VaultError> {
        let dir = self.root.join(".jj-committed");
        let manifest = dir.join("journal.json");
        if manifest.try_exists()? {
            let journal: Journal = serde_json::from_slice(&fs::read(&manifest)?)?;
            for i in 0..journal.entries.len() {
                let path = dir.join(i.to_string());
                if path.is_dir() {
                    fs::remove_dir_all(path)?;
                } else if path.try_exists()? {
                    fs::remove_file(path)?;
                }
            }
            fs::remove_file(manifest)?;
        }
        if dir.try_exists()? { fs::remove_dir(dir)?; }
        Ok(())
    }

    pub(super) fn commit_notebook_write(
        &self, id: &str, writes: Vec<(Target, &[u8])>,
    ) -> Result<(), VaultError> {
        if let [(Target::Canvas, bytes)] = writes.as_slice() {
            return atomic_write(&Target::Canvas.path(self, id)?, bytes);
        }
        let pending = self.root.join(".jj-pending");
        let garbage = self.root.join(".jj-committed");
        if garbage.try_exists()? {
            self.clear_committed_backup()?;
        }
        let mut journal = Journal { notebook: id.to_owned(), entries: Vec::new() };
        let mut data = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for (target, bytes) in writes {
            let dest = target.path(self, id)?;
            let key = dest.to_string_lossy();
            if !seen.insert(if cfg!(windows) { key.to_ascii_lowercase() } else { key.into_owned() }) {
                return Err(io::Error::other("重复写入同一笔记本文件").into());
            }
            let existed = dest.try_exists()?;
            if existed && dest.is_dir() != matches!(target, Target::Delete) {
                return Err(io::Error::other(format!("Unexpected target type: {}", dest.display())).into());
            }
            journal.entries.push((target, existed));
            data.push(bytes);
        }
        atomic_write(&pending.join("journal.json"), &serde_json::to_vec(&journal)?)?;
        let apply = || -> Result<(), VaultError> {
            for (i, (target, existed)) in journal.entries.iter().enumerate() {
                let dest = target.path(self, id)?;
                if *existed {
                    fs::rename(&dest, pending.join(i.to_string()))?;
                }
                if !target.is_removal() {
                    atomic_write(&dest, data[i])?;
                }
                #[cfg(test)]
                if std::env::var_os("JJ_TEST_EXIT_AFTER_FIRST_WRITE").as_deref() == Some(self.root.as_os_str()) && i == 0 {
                    std::process::exit(67);
                }
                #[cfg(test)]
                if matches!(target, Target::RemoveSource(_)) && *existed &&
                    std::env::var_os("JJ_TEST_EXIT_AFTER_SOURCE_MOVE").as_deref() == Some(self.root.as_os_str()) {
                    std::process::exit(68);
                }
            }
            fs::rename(&pending, &garbage)?;
            Ok(())
        };
        if let Err(write) = apply() {
            self.recover_notebook_write().map_err(|rollback|
                io::Error::other(format!("保存失败 {write}，恢复失败 {rollback}")))?;
            return Err(write);
        }
        if let Err(error) = self.clear_committed_backup() {
            eprintln!("[vault] 已提交，待清理旧版本：{error}");
        }
        Ok(())
    }
}
