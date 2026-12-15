use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum SkillError {
    #[error("Skill not found: {0}")]
    NotFound(String),
    #[error("Skill cannot be invoked by model: {0}")]
    NotModelInvocable(String),
    #[error("Invalid skill definition: {0}")]
    InvalidDefinition(String),
    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillMetadata {
    pub name: String,
    pub description: String,
    pub source: String,
    pub rank: u32,
    pub model_invocable: bool,
    pub user_invocable: bool,
    pub base_dir: PathBuf,
    pub file_path: PathBuf,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillLoaded {
    pub meta: SkillMetadata,
    pub content: String,
}

#[derive(Debug, Deserialize)]
pub struct Frontmatter {
    name: String,
    description: String,
    #[serde(rename = "disable-model-invocation", default)]
    disable_model_invocation: bool,
    #[serde(rename = "user-invocable", default = "default_true")]
    user_invocable: bool,
}

fn default_true() -> bool {
    true
}

pub fn is_valid_skill_name(name: &str) -> bool {
    !name.is_empty()
        && name.split('-').all(|seg| {
            !seg.is_empty()
                && seg
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        })
}

pub fn parse_skill_markdown(raw: &str) -> Result<(Frontmatter, String), SkillError> {
    let trimmed = raw.trim_start_matches('\u{feff}');
    if !trimmed.starts_with("---") {
        return Err(SkillError::InvalidDefinition("Missing YAML frontmatter".into()));
    }
    let rest = &trimmed[3..];
    let rest = rest
        .strip_prefix("\r\n")
        .or_else(|| rest.strip_prefix('\n'))
        .ok_or_else(|| SkillError::InvalidDefinition("Malformed frontmatter opening".into()))?;
    let end_idx = rest
        .find("\n---")
        .ok_or_else(|| SkillError::InvalidDefinition("Missing closing ---".into()))?;
    let yaml_str = &rest[..end_idx];
    let body = rest[end_idx + 4..].trim().to_string();

    let fm: Frontmatter = serde_yaml::from_str(yaml_str)
        .map_err(|e| SkillError::InvalidDefinition(format!("YAML error: {e}")))?;
    if !is_valid_skill_name(&fm.name) {
        return Err(SkillError::InvalidDefinition(format!(
            "Skill name '{}' must be kebab-case",
            fm.name
        )));
    }
    if fm.description.trim().is_empty() {
        return Err(SkillError::InvalidDefinition("Description cannot be empty".into()));
    }
    Ok((fm, body))
}

/// 6-rank skill registry matching `dsh-skill` + `dsh-skill-filesystem`.
pub struct SkillRegistry {
    project_root: Option<PathBuf>,
    custom_dirs: Vec<PathBuf>,
    bundled_dir: Option<PathBuf>,
}

impl SkillRegistry {
    pub fn new(
        project_root: Option<PathBuf>,
        custom_dirs: Vec<PathBuf>,
        bundled_dir: Option<PathBuf>,
    ) -> Self {
        Self {
            project_root,
            custom_dirs,
            bundled_dir,
        }
    }

    fn candidate_roots(&self) -> Vec<(u32, String, PathBuf)> {
        let mut roots = Vec::new();
        if let Some(proj) = &self.project_root {
            roots.push((100, "project-dsh".into(), proj.join(".dsh").join("skills")));
            roots.push((200, "project-agents".into(), proj.join(".agents").join("skills")));
        }
        for dir in &self.custom_dirs {
            roots.push((300, "custom".into(), dir.clone()));
        }
        if let Some(home) = dirs::home_dir() {
            roots.push((400, "user-dsh".into(), home.join(".dsh").join("skills")));
            roots.push((500, "user-agents".into(), home.join(".agents").join("skills")));
        }
        if let Some(bundled) = &self.bundled_dir {
            roots.push((600, "bundled".into(), bundled.clone()));
        }
        roots
    }

    pub fn list(&self) -> Vec<SkillMetadata> {
        let mut by_name: BTreeMap<String, SkillMetadata> = BTreeMap::new();
        for (rank, source, root) in self.candidate_roots() {
            if !root.is_dir() {
                continue;
            }
            let Ok(entries) = std::fs::read_dir(&root) else {
                continue;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                let (file_path, base_dir) = if path.is_dir() {
                    if path.file_name().and_then(|n| n.to_str()) == Some(".system") {
                        continue;
                    }
                    let candidate = path.join("SKILL.md");
                    if candidate.is_file() {
                        (candidate, path)
                    } else {
                        continue;
                    }
                } else if path.extension().and_then(|e| e.to_str()) == Some("md") {
                    (path, root.clone())
                } else {
                    continue;
                };

                let Ok(raw) = std::fs::read_to_string(&file_path) else {
                    continue;
                };
                let Ok((fm, _)) = parse_skill_markdown(&raw) else {
                    continue;
                };

                // Lower rank wins (100 beats 600)
                let replace = match by_name.get(&fm.name) {
                    None => true,
                    Some(existing) => rank < existing.rank,
                };
                if replace {
                    by_name.insert(
                        fm.name.clone(),
                        SkillMetadata {
                            name: fm.name,
                            description: fm.description,
                            source: source.clone(),
                            rank,
                            model_invocable: !fm.disable_model_invocation,
                            user_invocable: fm.user_invocable,
                            base_dir,
                            file_path,
                        },
                    );
                }
            }
        }
        by_name.into_values().collect()
    }

    /// Re-reads the skill body live from disk (never cached, per `dsh-skill`).
    pub fn load(&self, name: &str, from_model: bool) -> Result<SkillLoaded, SkillError> {
        let all = self.list();
        let meta = all
            .into_iter()
            .find(|s| s.name == name)
            .ok_or_else(|| SkillError::NotFound(name.to_string()))?;
        if from_model && !meta.model_invocable {
            return Err(SkillError::NotModelInvocable(name.to_string()));
        }
        let raw = std::fs::read_to_string(&meta.file_path)?;
        let (_, content) = parse_skill_markdown(&raw)?;
        Ok(SkillLoaded { meta, content })
    }

    /// Progressive disclosure catalog message (SHA-256 deduplicated, injected as user `<system-reminder>`).
    pub fn render_catalog_delta(&self, last_hash: &mut Option<String>) -> Option<String> {
        let skills: Vec<SkillMetadata> = self
            .list()
            .into_iter()
            .filter(|s| s.model_invocable)
            .collect();
        if skills.is_empty() {
            return None;
        }
        let mut lines = Vec::new();
        for s in &skills {
            let desc: String = s.description.chars().take(500).collect();
            lines.push(format!("- `{}`: {}", s.name, desc));
        }
        let body = lines.join("\n");
        let digest = format!("{:x}", Sha256::digest(body.as_bytes()));
        if last_hash.as_deref() == Some(digest.as_str()) {
            return None;
        }
        *last_hash = Some(digest);
        Some(format!(
            "<system-reminder>\n<available_skills>\n{body}\n</available_skills>\n需要某项技能时请调用 `skill` 工具按需加载。\n</system-reminder>"
        ))
    }

    /// Formats canonical `<skill_content>` XML block matching `dsh-tool-skill`.
    pub fn render_skill_content(loaded: &SkillLoaded) -> String {
        format!(
            "<skill_content name=\"{}\">\n<skill_resources>\nBase directory for this skill: {}\n</skill_resources>\n\n<skill_instructions>\n{}\n</skill_instructions>\n</skill_content>",
            loaded.meta.name,
            loaded.meta.base_dir.display(),
            loaded.content
        )
    }

    /// Detects explicit `/<skill-name>` gestures in user messages.
    pub fn resolve_user_gestures(&self, user_text: &str) -> Vec<String> {
        let mut out = Vec::new();
        for token in user_text.split_whitespace() {
            if let Some(name) = token.strip_prefix('/') {
                if is_valid_skill_name(name) {
                    if let Ok(loaded) = self.load(name, false) {
                        if loaded.meta.user_invocable {
                            out.push(Self::render_skill_content(&loaded));
                        }
                    }
                }
            }
        }
        out
    }

    pub fn add_custom_dir(&mut self, dir: PathBuf) {
        if !self.custom_dirs.contains(&dir) {
            self.custom_dirs.push(dir);
        }
    }

    pub fn scan_roots_info(&self) -> Vec<(u32, String, String, bool)> {
        self.candidate_roots()
            .into_iter()
            .map(|(r, s, p)| {
                let exists = Path::new(&p).is_dir();
                (r, s, p.to_string_lossy().into_owned(), exists)
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_skill_frontmatter_and_dedups_catalog() {
        let tmp = std::env::temp_dir().join(format!("jj_skill_test_{}", std::process::id()));
        let sdir = tmp.join(".dsh/skills/math-proof");
        std::fs::create_dir_all(&sdir).unwrap();
        std::fs::write(
            sdir.join("SKILL.md"),
            "---\nname: math-proof\ndescription: Step-by-step rigorous math proof helper\n---\nAlways prove lemmas one step at a time.",
        )
        .unwrap();

        let reg = SkillRegistry::new(Some(tmp.clone()), vec![], None);
        let list = reg.list();
        assert!(list.iter().any(|s| s.name == "math-proof"));

        let mut hash = None;
        let cat1 = reg.render_catalog_delta(&mut hash);
        assert!(cat1.is_some());
        let cat2 = reg.render_catalog_delta(&mut hash);
        assert!(cat2.is_none());

        let loaded = reg.load("math-proof", true).unwrap();
        assert!(loaded.content.contains("one step at a time"));
        let _ = std::fs::remove_dir_all(tmp);
    }
}
