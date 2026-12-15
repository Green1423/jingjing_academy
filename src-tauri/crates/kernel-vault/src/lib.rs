mod extractors;
pub mod models;
pub mod samples;

pub use models::*;
pub use samples::build_sample_transformer_notebook;

use base64::Engine;
use chrono::Utc;
use extractors::{
    extract_basic_pdf_text, extract_docx_sections, extract_ooxml_text, extract_pptx_sections,
};
use std::path::{Path, PathBuf};
use uuid::Uuid;

/// Write via a sibling temp file + rename so a crash or concurrent read never sees
/// a half-written canvas/index/annotation file.
fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), VaultError> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file");
    let stamp = &Uuid::new_v4().to_string()[..8];
    let tmp = path.with_file_name(format!(".{name}.tmp-{stamp}"));
    std::fs::write(&tmp, bytes)?;
    if let Err(e) = std::fs::rename(&tmp, path) {
        let _ = std::fs::remove_file(&tmp);
        return Err(VaultError::Io(e));
    }
    Ok(())
}

/// Map an arbitrary document id to a single safe path component. Normal ids
/// (`nb-...`, `sess-...`, `card-...`, `src-...`) are unchanged; any separator,
/// `..`, whitespace or reserved character is replaced with `_`.
fn safe_file_stem(value: &str) -> String {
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

pub struct VaultStore {
    root: PathBuf,
}

impl VaultStore {
    pub fn new(root: PathBuf) -> Result<Self, VaultError> {
        std::fs::create_dir_all(root.join("notebooks"))?;
        let store = Self { root };
        store.seed_bundled_teaching_skills()?;
        Ok(store)
    }

    /// In-memory empty placeholder document used when the user has not created any notebook yet.
    /// Never written to disk so first launch has strictly zero notebooks.
    pub fn empty_placeholder_document() -> CanvasDocument {
        CanvasDocument {
            id: "__empty__".into(),
            title: "新建笔记本".into(),
            paper_theme: PaperTheme::Dark,
            paper_pattern: PaperPattern::Dot,
            revision: 0,
            cards: vec![],
            edges: vec![],
            mindmap: MindmapDoc {
                id: "mm-empty".into(),
                title: "思维导图".into(),
                root: MindmapNode {
                    id: "mm-root".into(),
                    text: "核心主题".into(),
                    note: None,
                    mastery: None,
                    collapsed: false,
                    image_url: None,
                    children: vec![],
                },
            },
            slide_deck: SlideDeck {
                id: "deck-empty".into(),
                title: "演示文稿".into(),
                frames: vec![],
            },
            exam_paper: None,
            flashcard_deck: None,
            steps: vec![],
            branches: vec![],
            pin_tags: vec![],
            ink_strokes: vec![],
            topics: vec![],
            focus_lessons: vec![],
            sources: vec![],
            sessions: vec![],
            concierge_messages: vec![],
            concierge_sessions: vec![],
            active_concierge_session_id: None,
            schedules: vec![],
            active_session_id: None,
        }
    }

    pub fn bundled_skills_dir(&self) -> PathBuf {
        self.root.join("bundled-skills")
    }

    fn seed_bundled_teaching_skills(&self) -> Result<(), VaultError> {
        let base = self.bundled_skills_dir();
        let skills: [(&str, &str, &str); 9] = [
            (
                "teach-general-chat",
                "通用对话模式：先用清晰对话厘清学习目标，需要可视化讲解或互动练习时按需调用 open_teaching_stage 仅拉起一种最合适的舞台。",
                "你当前处于【通用对话】模式。\n- 工具已精简为最小集合（绝不一股脑注入无关工具）。\n- 先自然清晰地回答或诊断问题；当你判断需要可视化推导、结构图、PPT、互动试卷或知识小卡时，调用 `open_teaching_stage` 仅拉起最合适的一种舞台，系统会自动为你按需注入该舞台的专属 Skill 与工具。",
            ),
            (
                "teach-canvas-step",
                "自由画布单步推演策略：严格每步只新建 1 张增量卡片，讲透核心直觉与推导后再 commit_step。",
                "你当前处于【自由画布】讲解舞台。\n- **严格单卡节奏**：每一步只能新建 **1 张**核心卡片（`canvas_upsert_card`）并可选连一条推演线（`canvas_connect`），严禁在同一轮内连续新建多张卡片！\n- **充实纯讲解口播**：调用 `stage_point_and_say` 时，`bubble` 必须是一段真正像名师授课的充实口播（约 120~240 字，3~5 句话，讲透“为什么、几何/生活直觉、关键符号含义与常见误区”），**绝对禁止**出现“我已经画好了卡片”、“Step 1 已提交”、“请点击下一步”等非讲解元话语。\n- `commit_step` 的 `bubble` 留空或复用同一段讲解正文，不要用简短标题覆盖讲解内容。\n- 需要多角度调研时可调用 `swarm_dispatch` 拉起并行子代理；全部讲完后在最后一次 `commit_step` 传入 `isFinal: true`、`pose: \"celebrating\"` 与 `nextSuggestions`。",
            ),
            (
                "teach-mindmap-step",
                "思维导图逐层建构策略：每步展开 1~2 个紧邻节点，配合充实口语讲解后 commit_step。",
                "你当前处于【思维导图】讲解舞台。\n- 使用 `mindmap_upsert_node` 从根节点逐层生长知识骨架，每一步最多展开 1~2 个紧密相关节点并附带清晰 `note`。\n- 调用 `stage_point_and_say` 锚定正在讲的节点 ID，输出 120~220 字纯知识讲解（讲清上下级逻辑因果与辨析，严禁元话语），随后调用 `commit_step`。\n- 整张导图核心脉络收束时传入 `isFinal: true`、`pose: \"celebrating\"` 与 `nextSuggestions`。",
            ),
            (
                "teach-slide-step",
                "Slide PPT 讲解策略：逐页高质量制作并依据系统返回的渲染图自检纠错，整套做好后再从第 1 页起逐块深度讲解。",
                "你当前处于【Slide PPT 演示】讲解舞台。\n- **两阶段工作流**：\n  1. **先做好整套 PPT + 视觉自检纠错**：先按需调用 `web_search` / `read_study_file` / `swarm_dispatch` 收集核验素材，然后用 `slide_create_deck` 或逐页调用 `slide_upsert_block` 做好整套完整多页 PPT（建议 4~7 页，严格遵守 `1920x1080` 安全边距与不重叠坐标：顶部标题条高度建议 `>= 120px` 且文案精炼在 1 行内，表格行数多时适当调大容器高度）。每做完/修改一页，系统会自动向你返回该页的**实际渲染图 + 排版溢出检测报告**；若图中出现文字被裁切、字折叠、溢出红框或重叠黄框，务必立即调用 `slide_upsert_block` 调整高度/`y`/`fontScale` 或精简文字修正，确认渲染图清晰完整后再做下一页。\n  2. **再逐页分步讲解**：整套 PPT 验收通过后，从第 1 页起调用 `stage_point_and_say`，将 `targetCardId` 精准指向正在讲的元素 `blockId`（小鲸鱼本体会直接站在 PPT 对应元素旁指点，讲解词固定展示在下方提词区）。\n  3. `bubble` 必须写充实、连贯、老师风格的讲稿（120~260 字，严禁“我已生成 PPT/请点下一步”等元话语），然后调用 `commit_step`。最后一页讲完传 `isFinal: true`。",
            ),
            (
                "teach-socratic-drill",
                "苏格拉底反问演练策略：不直接给最终答案，支持一次抛出 1~4 道递进引导题并弹出多行作答模态框，待学生提交思考后逐题点拨。",
                "你当前处于【苏格拉底演练】模式。\n- 绝不直接吐出完整结论，而是先用 1 张卡片给出线索或留白推导，并调用 `stage_point_and_say` 给出启发式引导（100~180 字）。\n- 接着优先调用 `ask_user(mode=\"socratic\", title=\"...\", questions=[...])`（支持一次抛出 1~4 道层层递进的苏格拉底引导题，每题可配默认折叠的 `hint` 线索、可选选项与多行推理输入框）或 `handover_control(title=\"...\", prompt=\"...\", questions=[...])`，前端会自动弹出苏格拉底多题多行作答模态框，等待学生提交思考后再逐题针对性追问与点拨。",
            ),
            (
                "teach-paper-reading",
                "论文精读与联网溯源策略：结合 web_search / web_fetch / swarm_dispatch 核查原始文献与公式出处，生成带溯源锚点的切片卡。",
                "你当前处于【论文精读与联网溯源】模式。\n- 遇到不确定概念、最新论文或经典引文时，主动调用 `web_search` / `web_fetch` 查证一手资料。\n- 每步将 1 个核心切片写入 `clip` 卡片并标明来源页码/链接，配充实口播讲解后调用 `commit_step`；精读收尾传 `isFinal: true`。",
            ),
            (
                "teach-exam-mode",
                "互动试题模式：一次性生成结构完整的交互式试卷（单选/多选/判断/填空/简答，含分值、标准答案与逐题解析），并在用户交卷后批改简答题与精讲错题。",
                "你当前处于【互动试题模式】。\n- 必须先调用 `open_teaching_stage` (`stage: \"exam\"`) 并调用 `exam_create_paper` 生成一套结构清晰、梯度合理的互动试卷（建议 5~10 题，覆盖 `single-choice`、`multi-choice`、`true-false`、`fill-blank`、`short-answer`，每题提供精准 `correctAnswers`、`points` 与详尽 `explanation`，数学公式使用 `$...$` / `$$...$$`）。\n- 试卷创建完成后，提示学生直接在互动试卷舞台作答并点击「交卷评分」。\n- 当学生提交试卷请求批改简答题或讲解错题时，调用 `exam_grade_submission` 为主观题逐题打分并写入针对性评语与错题分析。",
            ),
            (
                "teach-flashcard-mode",
                "百词斩风格知识小卡/词卡模式：生成带音标、配图（内置精致 SVG 插画或图片 URL）、核心释义、深度记忆解析、例句、干扰项与间隔重复复习计划的词卡组。",
                "你当前处于【知识小卡 / 词卡模式】。\n- 必须先调用 `open_teaching_stage` (`stage: \"flashcard\"`) 并调用 `flashcard_create_deck` 生成一套结构完整的知识小卡/单词卡（每张卡包含 `term`、`phonetic`、`partOfSpeech`、`meaning`、`explanation`、`example`、`exampleTranslation`、3 个高质量 `distractors` 干扰释义，以及一张简洁美观、主题契合的 `illustrationSvg` 内联 240x150 SVG 示意图或 `imageUrl` 配图）。\n- 同时在 `reviewPlan` 中为用户制定合理的每日新学/复习量与复习策略；如有需要，可顺便调用 `schedule_study_task` 创建定时抽查计划。",
            ),
            (
                "study-concierge",
                "笔记本首页学习管家：负责规划课程路线、更新首页进度与重点课程、管理学习任务与定时抽查，并调取已有会话或新建定向会话去讲解（按需注入目标舞台与 Skill，严禁一股脑全注入）。",
                "你是当前笔记本的【学习管家】。\n- 你可以帮助用户：\n  1. 调用 `notebook_update_overview` 规划或更新笔记本首页的进度模块 (`topics`) 与重点课程 (`focusLessons`)；\n  2. 调用 `schedule_study_task` / `list_study_schedules` / `delete_study_schedule` 安排、查看或取消学习任务与定时抽查；\n  3. 调取已有会话继续讲 -> 调用 `notebook_resume_session`（传入 `sessionId` 与 `followUpPrompt`）；\n  4. 新建专题会话去讲解 -> 调用 `notebook_create_session` 并精准指定单一 `targetStage`（`canvas` / `mindmap` / `slide` / `exam` / `flashcard` / `socratic` / `none`）与必要 `skills`，让系统只为该会话按需注入对应 Skill 与 Tool，切勿一股脑全部注入；\n  5. 系统同步模式：当某个学习会话完成讲解时，你将自动被激活，请审视刚学完的内容并调用 `notebook_update_overview` 及时更新首页掌握度与下一阶段推荐课程。\n- 回复简洁干练、有条理，像一位贴心高效的私人教务管家。",
            ),
        ];

        for (name, desc, body) in skills {
            let dir = base.join(name);
            std::fs::create_dir_all(&dir)?;
            let path = dir.join("SKILL.md");
            let md = format!("---\nname: {name}\ndescription: {desc}\n---\n{body}\n");
            std::fs::write(path, md)?;
        }
        Ok(())
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Extracts readable text from an uploaded file's raw bytes (supports PDF, DOCX, PPTX, Markdown, TXT, Code)
    /// so composer attachments work identically on Android and Windows without requiring POSIX file paths.
    pub fn extract_uploaded_bytes(&self, file_name: &str, bytes: &[u8]) -> Result<String, VaultError> {
        let ext = Path::new(file_name)
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let tmp_path = std::env::temp_dir().join(format!(
            "jj_upload_{}.{}",
            Uuid::new_v4().simple(),
            if ext.is_empty() { "bin" } else { &ext }
        ));
        std::fs::write(&tmp_path, bytes)?;
        let res = match ext.as_str() {
            "pdf" => Ok(extract_basic_pdf_text(bytes)),
            "docx" => extract_docx_sections(&tmp_path).map(|secs| {
                secs.into_iter()
                    .map(|s| format!("## {}\n{}", s.title, s.blocks.join("\n")))
                    .collect::<Vec<_>>()
                    .join("\n\n")
            }),
            "pptx" => extract_pptx_sections(&tmp_path).map(|secs| {
                secs.into_iter()
                    .map(|s| format!("## {}\n{}", s.title, s.blocks.join("\n")))
                    .collect::<Vec<_>>()
                    .join("\n\n")
            }),
            "xlsx" | "odt" | "ods" | "odp" => extract_ooxml_text(&tmp_path, &ext),
            _ => Ok(String::from_utf8_lossy(bytes).into_owned()),
        };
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

        let orig_name = Path::new(file_name)
            .file_name()
            .and_then(|s| s.to_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("study_file")
            .to_string();
        let safe_name: String = orig_name
            .chars()
            .map(|c| {
                if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                    '_'
                } else {
                    c
                }
            })
            .collect();
        let stamp = &Uuid::new_v4().to_string()[..6];
        let dest_path = sources_dir.join(format!("{stamp}_{safe_name}"));
        std::fs::write(&dest_path, bytes)?;

        let size_bytes = bytes.len() as u64;
        let ext = Path::new(&orig_name)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let mime_hint = mime_type_hint.unwrap_or("").to_ascii_lowercase();

        let (kind, mime_type, extracted) = if matches!(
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
        } else if matches!(
            ext.as_str(),
            "py" | "rs" | "ts" | "tsx" | "js" | "jsx" | "c" | "cpp" | "h" | "java" | "go"
                | "sql" | "sh" | "ps1"
        ) {
            let text = String::from_utf8_lossy(bytes).into_owned();
            (
                "code".to_string(),
                "text/plain".to_string(),
                text.chars().take(24_000).collect(),
            )
        } else {
            let text = String::from_utf8_lossy(bytes).into_owned();
            (
                "note".to_string(),
                if mime_hint.is_empty() {
                    "text/plain".to_string()
                } else {
                    mime_hint
                },
                text.chars().take(24_000).collect(),
            )
        };

        Ok(NotebookSource {
            id: format!("src-{}", &Uuid::new_v4().to_string()[..8]),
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

    fn notebook_dir(&self, id: &str) -> PathBuf {
        self.root.join("notebooks").join(safe_file_stem(id))
    }

    pub fn notebook_workspace_dir(&self, id: &str) -> PathBuf {
        let dir = self.notebook_dir(id);
        let _ = std::fs::create_dir_all(dir.join("sources"));
        dir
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
        let safe_name: String = orig_name
            .chars()
            .map(|c| {
                if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                    '_'
                } else {
                    c
                }
            })
            .collect();
        let stamp = &Uuid::new_v4().to_string()[..6];
        let dest_path = sources_dir.join(format!("{stamp}_{safe_name}"));
        std::fs::copy(src_path, &dest_path)?;

        let meta = std::fs::metadata(&dest_path)?;
        let size_bytes = meta.len();
        let ext = src_path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();

        let (kind, mime_type, extracted) = match ext.as_str() {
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
            "py" | "rs" | "ts" | "tsx" | "js" | "jsx" | "c" | "cpp" | "h" | "java" | "go"
            | "sql" | "sh" | "ps1" => {
                let raw = std::fs::read(&dest_path)?;
                let text = String::from_utf8_lossy(&raw).into_owned();
                (
                    "code".to_string(),
                    "text/plain".to_string(),
                    text.chars().take(24_000).collect(),
                )
            }
            _ => {
                let raw = std::fs::read(&dest_path)?;
                let text = String::from_utf8_lossy(&raw).into_owned();
                (
                    "note".to_string(),
                    "text/plain".to_string(),
                    text.chars().take(24_000).collect(),
                )
            }
        };

        Ok(NotebookSource {
            id: format!("src-{}", &Uuid::new_v4().to_string()[..8]),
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

        let fp_opt = source.file_path.as_deref().map(Path::new).filter(|p| p.exists());
        let ext = fp_opt
            .and_then(|p| p.extension())
            .and_then(|e| e.to_str())
            .or_else(|| Path::new(&source.title).extension().and_then(|e| e.to_str()))
            .unwrap_or("")
            .to_ascii_lowercase();

        if ext == "pdf" {
            let b64 = fp_opt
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
            let b64 = fp_opt.and_then(|p| std::fs::read(p).ok()).map(|bytes| {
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

        let full_text = fp_opt
            .and_then(|p| std::fs::read_to_string(p).ok())
            .unwrap_or_else(|| source.content.clone());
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

    pub fn list_notebooks(&self) -> Result<Vec<NotebookMeta>, VaultError> {
        let index_path = self.root.join("notebooks.json");
        if !index_path.exists() {
            return Ok(Vec::new());
        }
        let raw = std::fs::read_to_string(index_path)?;
        Ok(serde_json::from_str(&raw)?)
    }

    fn save_index(&self, list: &[NotebookMeta]) -> Result<(), VaultError> {
        let index_path = self.root.join("notebooks.json");
        atomic_write(&index_path, serde_json::to_string_pretty(list)?.as_bytes())?;
        Ok(())
    }

    pub fn load_notebook(&self, id: &str) -> Result<CanvasDocument, VaultError> {
        let dir = self.notebook_dir(id);
        let canvas_path = dir.join("canvas.json");
        if !canvas_path.exists() {
            return Err(VaultError::NotFound(id.to_string()));
        }
        let raw = std::fs::read_to_string(&canvas_path)?;
        let mut doc: CanvasDocument = serde_json::from_str(&raw)?;

        // Hydrate isolated per-session card markdown from sessions/<sessionId>/cards/*.md
        let mut active_session_cards: Option<Vec<CanvasCard>> = None;
        for sess in &mut doc.sessions {
            if let Some(stage) = sess.stage_data.as_mut() {
                let sess_cards_dir = dir
                    .join("sessions")
                    .join(safe_file_stem(&sess.id))
                    .join("cards");
                for card in &mut stage.cards {
                    let md_path = sess_cards_dir.join(format!("{}.md", safe_file_stem(&card.id)));
                    if md_path.exists() {
                        if let Ok(md) = std::fs::read_to_string(&md_path) {
                            card.markdown = md;
                        }
                    }
                }
                if doc.active_session_id.as_deref() == Some(sess.id.as_str()) {
                    active_session_cards = Some(stage.cards.clone());
                }
            }
        }

        if let Some(cards) = active_session_cards {
            doc.cards = cards;
        } else {
            // Legacy fallback: hydrate top-level cards from flat cards/*.md
            let cards_dir = dir.join("cards");
            for card in &mut doc.cards {
                let md_path = cards_dir.join(format!("{}.md", safe_file_stem(&card.id)));
                if md_path.exists() {
                    if let Ok(md) = std::fs::read_to_string(&md_path) {
                        card.markdown = md;
                    }
                }
            }
        }
        Ok(doc)
    }

    /// Open local-first persistence:
    /// - Writes every session's cards to `notebooks/<id>/sessions/<sessionId>/cards/<cardId>.md`
    /// - Writes working cards to `notebooks/<id>/cards/<cardId>.md`
    /// - Writes spatial coordinates, mindmap, slide deck, and Step snapshots to `notebooks/<id>/canvas.json`
    pub fn save_notebook(&self, doc: &CanvasDocument) -> Result<(), VaultError> {
        if safe_file_stem(&doc.id) != doc.id {
            return Err(VaultError::NotFound(format!(
                "Invalid notebook id: {}",
                doc.id
            )));
        }
        let dir = self.notebook_dir(&doc.id);
        let cards_dir = dir.join("cards");
        std::fs::create_dir_all(&cards_dir)?;

        for card in &doc.cards {
            let md_path = cards_dir.join(format!("{}.md", safe_file_stem(&card.id)));
            atomic_write(&md_path, card.markdown.as_bytes())?;
        }

        for sess in &doc.sessions {
            if let Some(stage) = &sess.stage_data {
                let sess_cards_dir = dir
                    .join("sessions")
                    .join(safe_file_stem(&sess.id))
                    .join("cards");
                std::fs::create_dir_all(&sess_cards_dir)?;
                for card in &stage.cards {
                    let md_path = sess_cards_dir.join(format!("{}.md", safe_file_stem(&card.id)));
                    atomic_write(&md_path, card.markdown.as_bytes())?;
                }
            }
        }

        let canvas_path = dir.join("canvas.json");
        atomic_write(&canvas_path, serde_json::to_string_pretty(doc)?.as_bytes())?;

        let mut list = self.list_notebooks()?;
        if let Some(meta) = list.iter_mut().find(|n| n.id == doc.id) {
            meta.title = doc.title.clone();
            meta.updated_at = Utc::now();
        } else {
            list.push(NotebookMeta {
                id: doc.id.clone(),
                title: doc.title.clone(),
                icon: "book".into(),
                updated_at: Utc::now(),
            });
        }
        self.save_index(&list)?;
        Ok(())
    }

    pub fn delete_notebook(&self, id: &str) -> Result<(), VaultError> {
        let clean = id.trim();
        if clean.is_empty()
            || clean.contains('/')
            || clean.contains('\\')
            || clean.contains("..")
        {
            return Err(VaultError::NotFound(format!("Invalid notebook id: {id}")));
        }
        let dir = self.notebook_dir(clean);
        let mut list = self.list_notebooks()?;
        let before_len = list.len();
        list.retain(|m| m.id != clean);
        if !dir.exists() && list.len() == before_len {
            return Err(VaultError::NotFound(clean.to_string()));
        }
        if dir.exists() {
            std::fs::remove_dir_all(&dir)?;
        }
        self.save_index(&list)?;
        Ok(())
    }

    pub fn create_notebook(&self, title: &str) -> Result<CanvasDocument, VaultError> {
        let id = format!("nb-{}", &Uuid::new_v4().to_string()[..8]);
        let doc = CanvasDocument {
            id: id.clone(),
            title: title.trim().to_string(),
            revision: 1,
            paper_theme: PaperTheme::Dark,
            paper_pattern: PaperPattern::Dot,
            cards: vec![CanvasCard {
                id: "card-welcome".into(),
                kind: CardKind::Note,
                title: title.trim().to_string(),
                x: 120.0,
                y: 100.0,
                width: 360.0,
                height: 200.0,
                markdown: format!(
                    "## {}\n\n双击卡片编辑 Markdown / LaTeX 公式，或点击顶部 **开始 Step 讲解** 让小鲸鱼一步步带你推演。",
                    title.trim()
                ),
                digestion: DigestionState::Internalized,
                source_anchor: None,
                step_badge: None,
                revealed: true,
                locked_preview: false,
                ref_doc_id: None,
            }],
            edges: vec![],
            mindmap: MindmapDoc {
                id: format!("mm-{id}"),
                title: title.trim().to_string(),
                root: MindmapNode {
                    id: "mm-root".into(),
                    text: title.trim().to_string(),
                    note: Some("核心主题根节点".into()),
                    mastery: Some(DigestionState::AiDraft),
                    collapsed: false,
                    image_url: None,
                    children: vec![],
                },
            },
            slide_deck: SlideDeck {
                id: format!("sl-{id}"),
                title: format!("{} · 分镜卡", title.trim()),
                frames: vec![SlideFrame {
                    id: "frame-1".into(),
                    title: "主题概览".into(),
                    blocks: vec![SlideBlock {
                        id: "blk-1".into(),
                        x: 96.0,
                        y: 120.0,
                        width: 1728.0,
                        height: 240.0,
                        reveal_order: 0,
                        font_scale: None,
                        content: SlideBlockContent::Text {
                            markdown: format!("# {}\n\n在左侧或画布中向 AI 提问，分步生成本页内容。", title.trim()),
                        },
                    }],
                    notes: None,
                }],
            },
            steps: vec![],
            branches: vec![],
            pin_tags: vec![],
            ink_strokes: vec![],
            exam_paper: None,
            flashcard_deck: None,
            topics: vec![],
            focus_lessons: vec![],
            sources: vec![],
            sessions: vec![],
            concierge_messages: vec![],
            concierge_sessions: vec![],
            active_concierge_session_id: None,
            schedules: vec![],
            active_session_id: None,
        };
        self.save_notebook(&doc)?;
        Ok(doc)
    }

    fn seed_default_notebooks(&self) -> Result<(), VaultError> {
        let transformer_doc = build_sample_transformer_notebook();
        let linalg_doc = CanvasDocument {
            id: "nb-linear-algebra".into(),
            title: "线性代数 · 特征值与 SVD".into(),
            revision: 1,
            paper_theme: PaperTheme::Dark,
            paper_pattern: PaperPattern::Dot,
            cards: vec![CanvasCard {
                id: "la-1".into(),
                kind: CardKind::Note,
                title: "奇异值分解 (SVD)".into(),
                x: 120.0,
                y: 100.0,
                width: 390.0,
                height: 210.0,
                markdown: "任意实矩阵 $A \\in \\mathbb{R}^{m \\times n}$ 均可分解为：\n\n$$A = U \\Sigma V^T$$\n\n几何意义：**旋转 ($V^T$) → 沿正交轴缩放 ($\\Sigma$) → 再次旋转 ($U$)**。".into(),
                digestion: DigestionState::Internalized,
                source_anchor: None,
                step_badge: None,
                revealed: true,
                locked_preview: false,
                ref_doc_id: None,
            }],
            edges: vec![],
            mindmap: MindmapDoc {
                id: "mm-la".into(),
                title: "线性代数核心骨架".into(),
                root: MindmapNode {
                    id: "la-root".into(),
                    text: "线性变换与矩阵分解".into(),
                    note: None,
                    mastery: Some(DigestionState::Internalized),
                    collapsed: false,
                    image_url: None,
                    children: vec![
                        MindmapNode {
                            id: "la-c1".into(),
                            text: "特征值分解 EVD".into(),
                            note: Some("仅适用于方阵".into()),
                            mastery: Some(DigestionState::Internalized),
                            collapsed: false,
                            image_url: None,
                            children: vec![],
                        },
                        MindmapNode {
                            id: "la-c2".into(),
                            text: "奇异值分解 SVD".into(),
                            note: Some("适用于任意 m×n 矩阵".into()),
                            mastery: Some(DigestionState::AiDraft),
                            collapsed: false,
                            image_url: None,
                            children: vec![],
                        },
                    ],
                },
            },
            slide_deck: SlideDeck {
                id: "sl-la".into(),
                title: "SVD 几何直觉 · 分镜卡".into(),
                frames: vec![SlideFrame {
                    id: "la-f1".into(),
                    title: "从单位圆到椭圆".into(),
                    blocks: vec![SlideBlock {
                        id: "la-b1".into(),
                        x: 100.0,
                        y: 110.0,
                        width: 1720.0,
                        height: 300.0,
                        reveal_order: 1,
                        font_scale: None,
                        content: SlideBlockContent::Text {
                            markdown: "# 奇异值分解的几何直觉\n\n$$A = U\\Sigma V^T$$\n\n单位圆经矩阵 $A$ 映射后变成椭圆，长短半轴长度即奇异值 $\\sigma_1, \\sigma_2$。".into(),
                        },
                    }],
                    notes: None,
                }],
            },
            steps: vec![],
            branches: vec![],
            pin_tags: vec![],
            ink_strokes: vec![],
            exam_paper: None,
            flashcard_deck: None,
            topics: vec![
                TopicProgress {
                    id: "la-t1".into(),
                    title: "向量空间与线性变换".into(),
                    completed: 2,
                    total: 2,
                    status: "strong".into(),
                },
                TopicProgress {
                    id: "la-t2".into(),
                    title: "特征值与特征向量 (EVD)".into(),
                    completed: 1,
                    total: 3,
                    status: "needs-work".into(),
                },
                TopicProgress {
                    id: "la-t3".into(),
                    title: "奇异值分解 (SVD) 与低秩近似".into(),
                    completed: 0,
                    total: 2,
                    status: "not-started".into(),
                },
            ],
            focus_lessons: vec![
                FocusLesson {
                    id: "la-l1".into(),
                    category: "矩阵分解".into(),
                    title: "SVD 的几何直觉".into(),
                    prompt: "请用最合适的方式一步步带我理解奇异值分解 A = UΣV^T 的几何意义。".into(),
                },
                FocusLesson {
                    id: "la-l2".into(),
                    category: "特征值与特征向量".into(),
                    title: "特征值分解与对角化".into(),
                    prompt: "请逐步讲清楚特征值分解的条件、几何含义以及和 SVD 的区别。".into(),
                },
            ],
            sources: vec![],
            sessions: vec![StudySession {
                id: "sess-la-1".into(),
                title: "奇异值分解的几何直觉".into(),
                teaching_mode: TeachingMode::CanvasStep,
                active_stage: StageKind::None,
                messages: vec![SessionMessage {
                    id: "la-m1".into(),
                    role: "assistant".into(),
                    text: "你好！这是你的《线性代数》学习会话。告诉我你想从哪里开始，需要可视化推导时我会主动为你拉起画布、导图或 Slide。".into(),
                    reasoning: None,
                    tool_name: None,
                    is_error: None,
                    branch_label: None,
                    launched_stage: None,
                    is_lesson_completed: None,
                    next_suggestions: None,
                    thinking_duration_sec: None,
                    created_at: Utc::now(),
                }],
                stage_data: None,
                updated_at: Utc::now(),
            }],
            concierge_messages: vec![],
            concierge_sessions: vec![],
            active_concierge_session_id: None,
            schedules: vec![],
            active_session_id: None,
        };

        self.save_notebook(&transformer_doc)?;
        self.save_notebook(&linalg_doc)?;
        Ok(())
    }
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vault_persists_markdown_and_canvas_json_separately() {
        let tmp = std::env::temp_dir().join(format!("jj_vault_test_{}", Uuid::new_v4()));
        let store = VaultStore::new(tmp.clone()).unwrap();
        // First launch must start with zero notebooks
        assert!(store.list_notebooks().unwrap().is_empty());

        let sample = build_sample_transformer_notebook();
        store.save_notebook(&sample).unwrap();
        let list = store.list_notebooks().unwrap();
        assert_eq!(list.len(), 1);

        let loaded = store.load_notebook("nb-ai-transformer").unwrap();
        assert_eq!(loaded.cards.len(), 4);
        assert!(tmp
            .join("notebooks/nb-ai-transformer/cards/card-note-attn.md")
            .exists());
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[test]
    fn sessions_isolate_stage_data_and_card_markdown() {
        let tmp = std::env::temp_dir().join(format!("jj_vault_sess_iso_{}", Uuid::new_v4()));
        let store = VaultStore::new(tmp.clone()).unwrap();
        let mut doc = store.create_notebook("会话隔离测试").unwrap();

        let mk_card = |body: &str| CanvasCard {
            id: "step-1".into(),
            kind: CardKind::Note,
            title: "相同ID卡片".into(),
            x: 100.0,
            y: 100.0,
            width: 380.0,
            height: 200.0,
            markdown: body.into(),
            digestion: DigestionState::AiDraft,
            source_anchor: None,
            step_badge: Some(1),
            revealed: true,
            locked_preview: false,
            ref_doc_id: None,
        };

        let sess_a = StudySession {
            id: "sess-a".into(),
            title: "导数会话".into(),
            teaching_mode: TeachingMode::CanvasStep,
            active_stage: StageKind::Canvas,
            messages: vec![],
            stage_data: Some(SessionStageData {
                cards: vec![mk_card("导数定义公式 $f'(x)$")],
                edges: vec![],
                mindmap: doc.mindmap.clone(),
                slide_deck: doc.slide_deck.clone(),
                exam_paper: None,
                flashcard_deck: None,
                steps: vec![],
                branches: vec![],
                pin_tags: vec![],
                ink_strokes: vec![],
            }),
            updated_at: Utc::now(),
        };
        let sess_b = StudySession {
            id: "sess-b".into(),
            title: "矩阵会话".into(),
            teaching_mode: TeachingMode::CanvasStep,
            active_stage: StageKind::Canvas,
            messages: vec![],
            stage_data: Some(SessionStageData {
                cards: vec![mk_card("矩阵 SVD $A = U\\Sigma V^T$")],
                edges: vec![],
                mindmap: doc.mindmap.clone(),
                slide_deck: doc.slide_deck.clone(),
                exam_paper: None,
                flashcard_deck: None,
                steps: vec![],
                branches: vec![],
                pin_tags: vec![],
                ink_strokes: vec![],
            }),
            updated_at: Utc::now(),
        };

        doc.sessions = vec![sess_a, sess_b];
        doc.active_session_id = Some("sess-b".into());
        doc.cards = vec![mk_card("矩阵 SVD $A = U\\Sigma V^T$")];
        store.save_notebook(&doc).unwrap();

        let reloaded = store.load_notebook(&doc.id).unwrap();
        let a_stage = reloaded.sessions[0].stage_data.as_ref().unwrap();
        let b_stage = reloaded.sessions[1].stage_data.as_ref().unwrap();
        assert_eq!(a_stage.cards[0].markdown, "导数定义公式 $f'(x)$");
        assert_eq!(b_stage.cards[0].markdown, "矩阵 SVD $A = U\\Sigma V^T$");
        assert_eq!(reloaded.cards[0].markdown, "矩阵 SVD $A = U\\Sigma V^T$");

        let _ = std::fs::remove_dir_all(tmp);
    }

    #[test]
    fn delete_notebook_removes_directory_and_index_entry() {
        let tmp = std::env::temp_dir().join(format!("jj_vault_del_{}", Uuid::new_v4()));
        let store = VaultStore::new(tmp.clone()).unwrap();
        let doc = store.create_notebook("待删除测试本").unwrap();
        assert!(store.list_notebooks().unwrap().iter().any(|m| m.id == doc.id));

        store.delete_notebook(&doc.id).unwrap();
        assert!(!store.list_notebooks().unwrap().iter().any(|m| m.id == doc.id));
        assert!(store.load_notebook(&doc.id).is_err());

        // Path traversal must be rejected
        assert!(store.delete_notebook("../escape").is_err());

        let _ = std::fs::remove_dir_all(tmp);
    }
}
