//! Notebook-local files shared by the teaching tools and the desktop/mobile commands.
use crate::ToolError;
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};
use uuid::Uuid;

type Result<T> = std::result::Result<T, ToolError>;
const SCRIPT: usize = 128 * 1024;
const AUX: usize = 64 * 1024;
const FILES: [&str; 4] = ["manifest.json", "script.js", "style.css", "tests.js"];
static LAB_FILES: Mutex<()> = Mutex::new(());

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabManifest {
    pub lab_id: String,
    pub title: String,
    pub description: String,
    pub updated_at: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Lab {
    pub manifest: LabManifest,
    pub script: String,
    pub style: String,
    pub tests: String,
}

fn io(error: impl std::fmt::Display) -> ToolError {
    ToolError::ExecutionFailed(format!("LAB_IO: {error}"))
}

pub fn validate_lab_id(id: &str) -> Result<()> {
    let upper = id.to_ascii_uppercase();
    let reserved = matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || matches!(
            upper.as_bytes(),
            [b'C', b'O', b'M', b'1'..=b'9'] | [b'L', b'P', b'T', b'1'..=b'9']
        );
    if reserved
        || !(1..=64).contains(&id.len())
        || !id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
    {
        return Err(ToolError::InvalidArgs(
            "INVALID_LAB_ID: 仅允许 1~64 位字母、数字、下划线或连字符，避开设备保留名".into(),
        ));
    }
    Ok(())
}

// Inspect each component before reading, replacing or deleting an imported artifact.
fn check(path: &Path, directory: bool) -> Result<bool> {
    let meta = match fs::symlink_metadata(path) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(io(e)),
    };
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return Err(io("拒绝重解析点"));
        }
    }
    if meta.file_type().is_symlink()
        || (if directory {
            !meta.is_dir()
        } else {
            !meta.is_file()
        })
    {
        return Err(io("拒绝链接或异常文件类型"));
    }
    Ok(true)
}

fn load_text(path: &Path, max: usize) -> Result<String> {
    if !check(path, false)? {
        return Err(io("实验文件不存在"));
    }
    let mut s = String::new();
    fs::File::open(path)
        .map_err(io)?
        .take(max as u64 + 1)
        .read_to_string(&mut s)
        .map_err(io)?;
    if s.len() > max {
        return Err(io("实验文件过大"));
    }
    Ok(s)
}

fn manifest(dir: &Path, id: &str) -> Result<LabManifest> {
    validate_lab_id(id)?;
    if !check(dir, true)? {
        return Err(io("找不到实验"));
    }
    let m: LabManifest =
        serde_json::from_str(&load_text(&dir.join(FILES[0]), 32768)?).map_err(io)?;
    if m.lab_id != id
        || m.title.trim().is_empty()
        || m.title.len() > 512
        || m.description.len() > 4096
        || m.updated_at.len() > 64
    {
        return Err(io("实验清单无效或标识不匹配"));
    }
    Ok(m)
}

fn read(dir: &Path, id: &str) -> Result<Lab> {
    Ok(Lab {
        manifest: manifest(dir, id)?,
        script: load_text(&dir.join(FILES[1]), SCRIPT)?,
        style: load_text(&dir.join(FILES[2]), AUX)?,
        tests: load_text(&dir.join(FILES[3]), AUX)?,
    })
}

fn check_owned(dir: &Path, id: &str) -> Result<()> {
    manifest(dir, id)?;
    for entry in fs::read_dir(dir).map_err(io)? {
        let entry = entry.map_err(io)?;
        if !FILES.iter().any(|name| entry.file_name() == *name) {
            return Err(io("实验目录含其他文件，已保留"));
        }
        check(&entry.path(), false)?;
    }
    Ok(())
}

fn save(root: &Path, lab: &mut Lab) -> Result<()> {
    let m = &mut lab.manifest;
    validate_lab_id(&m.lab_id)?;
    if m.title.trim().is_empty()
        || m.title.len() > 512
        || m.description.len() > 4096
        || lab.script.trim().is_empty()
    {
        return Err(ToolError::InvalidArgs(
            "标题和 script 必填，标题最多 512 字节，说明最多 4096 字节".into(),
        ));
    }
    if lab.script.len() > SCRIPT || lab.style.len() > AUX || lab.tests.len() > AUX {
        return Err(ToolError::InvalidArgs(
            "LAB_TOO_LARGE: script ≤128 KiB，style/tests 各 ≤64 KiB".into(),
        ));
    }
    m.updated_at = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
    let dir = root.join(&m.lab_id);
    if !check(root, true)? {
        fs::create_dir(root).map_err(io)?;
    }
    let exists = check(&dir, true)?;
    if exists {
        check_owned(&dir, &m.lab_id)?;
    }
    let tmp = root.join(format!(".new-{}", Uuid::new_v4()));
    let backup = root.join(format!(".old-{}", Uuid::new_v4()));
    let json = serde_json::to_string_pretty(m).map_err(io)?;
    fs::create_dir(&tmp).map_err(io)?;
    let write = || -> Result<()> {
        for (name, text) in FILES
            .iter()
            .zip([&json, &lab.script, &lab.style, &lab.tests])
        {
            let mut file = fs::File::create_new(tmp.join(name)).map_err(io)?;
            file.write_all(text.as_bytes()).map_err(io)?;
            file.sync_all().map_err(io)?;
        }
        if exists {
            fs::rename(&dir, &backup).map_err(io)?;
        }
        if let Err(e) = fs::rename(&tmp, &dir) {
            if exists {
                fs::rename(&backup, &dir).map_err(io)?;
            }
            return Err(io(e));
        }
        if exists {
            let _ = fs::remove_dir_all(&backup);
        }
        Ok(())
    };
    let result = write();
    if result.is_err() {
        let _ = fs::remove_dir_all(&tmp);
    }
    result
}

async fn with_files<T: Send + 'static>(
    workspace: PathBuf,
    f: impl FnOnce(&Path) -> Result<T> + Send + 'static,
) -> Result<T> {
    tokio::task::spawn_blocking(move || {
        let _guard = LAB_FILES.lock().map_err(|_| io("实验存储忙"))?;
        if !check(&workspace, true)? {
            return Err(io("笔记本不存在"));
        }
        let root = workspace.join("labs");
        check(&root, true)?;
        f(&root)
    })
    .await
    .map_err(io)?
}

pub async fn lab_list(workspace: PathBuf) -> Result<Vec<LabManifest>> {
    with_files(workspace, |root| {
        if !check(root, true)? {
            return Ok(vec![]);
        }
        let mut out = vec![];
        for entry in fs::read_dir(root).map_err(io)? {
            let entry = entry.map_err(io)?;
            if let Some(id) = entry.file_name().to_str() {
                if let Ok(m) = manifest(&entry.path(), id) {
                    out.push(m);
                }
            }
        }
        out.sort_by(|a, b| {
            b.updated_at
                .cmp(&a.updated_at)
                .then(a.lab_id.cmp(&b.lab_id))
        });
        Ok(out)
    })
    .await
}

pub async fn lab_read(workspace: PathBuf, id: String) -> Result<Lab> {
    validate_lab_id(&id)?;
    with_files(workspace, move |root| read(&root.join(&id), &id)).await
}

pub async fn lab_delete(workspace: PathBuf, id: String) -> Result<()> {
    validate_lab_id(&id)?;
    with_files(workspace, move |root| {
        let dir = root.join(&id);
        check_owned(&dir, &id)?;
        fs::remove_dir_all(dir).map_err(io)
    })
    .await
}

pub(crate) async fn update(
    workspace: PathBuf,
    id: String,
    edit: impl FnOnce(&Path, &str) -> Result<Lab> + Send + 'static,
) -> Result<LabManifest> {
    validate_lab_id(&id)?;
    with_files(workspace, move |root| {
        let mut lab = edit(&root.join(&id), &id)?;
        save(root, &mut lab)?;
        Ok(lab.manifest)
    })
    .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Patch {
    pub lab_id: String,
    file: String,
    old_text: String,
    new_text: String,
    #[serde(default)]
    replace_all: bool,
}

pub(crate) async fn patch(workspace: PathBuf, patch: Patch) -> Result<LabManifest> {
    update(workspace, patch.lab_id, move |dir, id| {
        let mut lab = read(dir, id)?;
        let (target, limit) = match patch.file.as_str() {
            "script" => (&mut lab.script, SCRIPT),
            "style" => (&mut lab.style, AUX),
            "tests" => (&mut lab.tests, AUX),
            _ => {
                return Err(ToolError::InvalidArgs(
                    "file 仅允许 script/style/tests".into(),
                ))
            }
        };
        let old = patch.old_text;
        if old.is_empty() {
            return Err(ToolError::InvalidArgs("oldText 不可为空".into()));
        }
        let count = target.matches(&old).count();
        if count == 0 {
            return Err(ToolError::InvalidArgs(
                "LAB_NOT_FOUND: 找不到 oldText".into(),
            ));
        }
        if !patch.replace_all && target.find(&old) != target.rfind(&old) {
            return Err(ToolError::InvalidArgs(
                "LAB_AMBIGUOUS: 命中多处，请增加上下文或用 replaceAll".into(),
            ));
        }
        let size = target.len() - count * old.len();
        if patch.new_text.len() > (limit - size) / count {
            return Err(ToolError::InvalidArgs(
                "LAB_TOO_LARGE: 替换后超过文件上限".into(),
            ));
        }
        *target = target.replace(&old, &patch.new_text);
        Ok(lab)
    })
    .await
}
