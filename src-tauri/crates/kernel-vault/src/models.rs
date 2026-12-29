use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum VaultError {
    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("Notebook not found: {0}")]
    NotFound(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PaperTheme {
    Dark,
    Light,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PaperPattern {
    Blank,
    Lined,
    Grid,
    Dot,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DigestionState {
    AiDraft,
    Internalized,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CardKind {
    Note,
    Clip,
    Mindmap,
    SlideStage,
    Live,
    Text,
    Image,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TeachingMode {
    GeneralChat,
    CanvasStep,
    MindmapStep,
    SlideStep,
    MathStep,
    SocraticDrill,
    PaperReading,
    ExamMode,
    FlashcardMode,
    Concierge,
}

impl Default for TeachingMode {
    fn default() -> Self {
        Self::GeneralChat
    }
}

impl TeachingMode {
    pub fn skill_name(&self) -> &'static str {
        match self {
            Self::GeneralChat => "teach-general-chat",
            Self::CanvasStep => "teach-canvas-step",
            Self::MindmapStep => "teach-mindmap-step",
            Self::SlideStep => "teach-slide-step",
            Self::MathStep => "teach-math-step",
            Self::SocraticDrill => "teach-socratic-drill",
            Self::PaperReading => "teach-paper-reading",
            Self::ExamMode => "teach-exam-mode",
            Self::FlashcardMode => "teach-flashcard-mode",
            Self::Concierge => "study-concierge",
        }
    }

    pub fn allowed_tools(&self) -> &'static [&'static str] {
        match self {
            // Minimal starter toolset BEFORE any stage is opened — includes read tools so AI can inspect user content!
            Self::GeneralChat => &[
                "open_teaching_stage",
                "lab_upsert", "lab_patch", "lab_read", "lab_run_tests",
                "exam_create_paper",
                "study_file_select",
                "study_file_create",
                "delegate_teaching_task",
                "notebook_update_overview",
                "markdown_note_upsert",
                "notebook_read_state",
                "stage_read_canvas",
                "stage_read_mindmap",
                "stage_read_slides",
                "stage_read_exam",
                "stage_read_flashcards",
                "web_search",
                "web_fetch",
                "read_study_file",
                "read_pdf_pages",
                "run_python",
                "ask_user",
                "skill",
            ],
            Self::CanvasStep => &[
                "open_teaching_stage",
                "lab_upsert", "lab_patch", "lab_read", "lab_run_tests",
                "exam_create_paper",
                "study_file_select",
                "study_file_create",
                "delegate_teaching_task",
                "canvas_upsert_card",
                "canvas_insert_math_image",
                "canvas_connect",
                "mathboard_create_file",
                "mathboard_read",
                "mathboard_upsert",
                "mathboard_remove",
                "mathboard3d_read",
                "mathboard3d_upsert",
                "mathboard3d_remove",
                "mathboard_complex_read",
                "mathboard_complex_upsert",
                "mathboard_complex_remove",
                "stage_read_canvas",
                "notebook_read_state",
                "stage_point_and_say",
                "stage_trace_path",
                "stage_focus_camera",
                "commit_step",
                "move_step",
                "delete_step",
                "stage_read_steps",
                "notebook_read_state",
                "read_study_file",
                "read_pdf_pages",
                "handover_control",
                "web_search",
                "web_fetch",
                "read_study_file",
                "read_pdf_pages",
                "run_python",
                "run_command",
                "ask_user",
                "swarm_dispatch",
                "skill",
            ],
            Self::MindmapStep => &[
                "open_teaching_stage",
                "lab_upsert", "lab_patch", "lab_read", "lab_run_tests",
                "exam_create_paper",
                "study_file_select",
                "study_file_create",
                "delegate_teaching_task",
                "mindmap_upsert_node",
                "mindmap_move_node",
                "mindmap_delete_node",
                "stage_read_mindmap",
                "notebook_read_state",
                "stage_point_and_say",
                "commit_step",
                "move_step",
                "delete_step",
                "stage_read_steps",
                "notebook_read_state",
                "read_study_file",
                "read_pdf_pages",
                "handover_control",
                "web_search",
                "web_fetch",
                "read_study_file",
                "read_pdf_pages",
                "run_python",
                "ask_user",
                "swarm_dispatch",
                "skill",
            ],
            Self::SlideStep => &[
                "open_teaching_stage",
                "lab_upsert", "lab_patch", "lab_read", "lab_run_tests",
                "exam_create_paper",
                "study_file_select",
                "study_file_create",
                "delegate_teaching_task",
                "slide_create_deck",
                "slide_prepare_steps",
                "slide_upsert_block",
                "slide_set_frame_animations",
                "slide_update_frame",
                "slide_remove_block",
                "stage_read_slides",
                "notebook_read_state",
                "stage_point_and_say",
                "move_step",
                "delete_step",
                "stage_read_steps",
                "notebook_read_state",
                "read_study_file",
                "read_pdf_pages",
                "web_search",
                "web_fetch",
                "read_study_file",
                "read_pdf_pages",
                "run_python",
                "ask_user",
                "swarm_dispatch",
                "skill",
            ],
            // 2D math board stage: the AI constructs geometry/function objects one
            // small increment at a time. No shell/Python/web/CAS tools are exposed.
            Self::MathStep => &[
                "open_teaching_stage",
                "lab_upsert", "lab_patch", "lab_read", "lab_run_tests",
                "exam_create_paper",
                "study_file_select",
                "study_file_create",
                "delegate_teaching_task",
                "mathboard_read",
                "mathboard_upsert",
                "mathboard_remove",
                "mathboard_set_dimension",
                "mathboard3d_read",
                "mathboard3d_upsert",
                "mathboard3d_remove",
                "mathboard_complex_read",
                "mathboard_complex_upsert",
                "mathboard_complex_remove",
                "stage_point_and_say",
                "stage_focus_camera",
                "commit_step",
                "move_step",
                "delete_step",
                "stage_read_steps",
                "notebook_read_state",
                "read_study_file",
                "read_pdf_pages",
                "handover_control",
                "ask_user",
                "skill",
            ],
            Self::SocraticDrill => &[
                "open_teaching_stage",
                "lab_upsert", "lab_patch", "lab_read", "lab_run_tests",
                "exam_create_paper",
                "study_file_select",
                "study_file_create",
                "delegate_teaching_task",
                "canvas_upsert_card",
                "canvas_insert_math_image",
                "stage_read_canvas",
                "notebook_read_state",
                "stage_point_and_say",
                "handover_control",
                "commit_step",
                "move_step",
                "delete_step",
                "stage_read_steps",
                "web_search",
                "read_study_file",
                "read_pdf_pages",
                "run_python",
                "ask_user",
                "skill",
            ],
            Self::PaperReading => &[
                "open_teaching_stage",
                "lab_upsert", "lab_patch", "lab_read", "lab_run_tests",
                "exam_create_paper",
                "study_file_select",
                "study_file_create",
                "delegate_teaching_task",
                "canvas_upsert_card",
                "canvas_insert_math_image",
                "canvas_connect",
                "stage_read_canvas",
                "notebook_read_state",
                "web_search",
                "web_fetch",
                "read_study_file",
                "read_pdf_pages",
                "run_python",
                "ask_user",
                "swarm_dispatch",
                "stage_point_and_say",
                "stage_focus_camera",
                "commit_step",
                "move_step",
                "delete_step",
                "stage_read_steps",
                "skill",
            ],
            Self::ExamMode => &[
                "open_teaching_stage",
                "lab_upsert", "lab_patch", "lab_read", "lab_run_tests",
                "study_file_select",
                "study_file_create",
                "delegate_teaching_task",
                "exam_create_paper",
                "exam_grade_submission",
                "stage_read_exam",
                "notebook_read_state",
                "stage_point_and_say",
                "web_search",
                "read_study_file",
                "read_pdf_pages",
                "run_python",
                "ask_user",
                "skill",
            ],
            Self::FlashcardMode => &[
                "open_teaching_stage",
                "lab_upsert", "lab_patch", "lab_read", "lab_run_tests",
                "exam_create_paper",
                "study_file_select",
                "study_file_create",
                "delegate_teaching_task",
                "flashcard_create_deck",
                "flashcard_upsert_card",
                "stage_read_flashcards",
                "notebook_read_state",
                "schedule_study_task",
                "web_search",
                "read_study_file",
                "read_pdf_pages",
                "ask_user",
                "skill",
            ],
            Self::Concierge => &[
                "notebook_update_overview",
                "notebook_read_state",
                "stage_read_canvas",
                "stage_read_mindmap",
                "stage_read_slides",
                "stage_read_exam",
                "stage_read_flashcards",
                "notebook_create_session",
                "notebook_resume_session",
                "schedule_study_task",
                "list_study_schedules",
                "delete_study_schedule",
                "exam_create_paper",
                "read_study_file",
                "read_pdf_pages",
                "web_search",
                "web_fetch",
                "ask_user",
                "skill",
            ],
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum StageKind {
    None,
    Canvas,
    Mindmap,
    Slide,
    Math,
    Exam,
    Flashcard,
    Note,
}

impl Default for StageKind {
    fn default() -> Self {
        Self::None
    }
}

impl StageKind {
    /// Key used by the per-file Step history archive. `exam` is the notebook
    /// exam bank (not a stage file) and `none` never owns a Step history.
    pub fn step_history_key(self) -> Option<&'static str> {
        match self {
            Self::Canvas => Some("canvas"),
            Self::Mindmap => Some("mindmap"),
            Self::Slide => Some("slide"),
            Self::Math => Some("math"),
            Self::Flashcard => Some("flashcard"),
            Self::Note => Some("note"),
            Self::None | Self::Exam => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopicProgress {
    pub id: String,
    pub title: String,
    pub completed: u32,
    pub total: u32,
    /// "strong" | "needs-work" | "not-started"
    pub status: String,
    /// Optional per-topic teaching requirements authored by 教务处 and appended
    /// after the auto-generated topic launch prompt.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub teaching_requirements: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusLesson {
    pub id: String,
    pub category: String,
    pub title: String,
    pub prompt: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotebookSource {
    pub id: String,
    pub title: String,
    /// "note" | "url" | "pdf" | "image" | "code" | "doc" | "file"
    pub kind: String,
    pub content: String,
    #[serde(default)]
    pub file_path: Option<String>,
    #[serde(default)]
    pub size_bytes: Option<u64>,
    #[serde(default)]
    pub mime_type: Option<String>,
    pub added_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum MessageTimelineEntry {
    Reasoning { text: String },
    Failure { text: String },
    System { text: String },
    Text { text: String },
    Tool {
        #[serde(rename = "toolCallId")]
        tool_call_id: String,
        #[serde(rename = "toolName")]
        tool_name: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        arguments: Option<String>,
        text: String,
        #[serde(default, rename = "isError", skip_serializing_if = "Option::is_none")]
        is_error: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pending: Option<bool>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionMessage {
    pub id: String,
    /// "user" | "assistant" | "tool"
    pub role: String,
    pub text: String,
    #[serde(default)]
    pub reasoning: Option<String>,
    #[serde(default)]
    pub tool_name: Option<String>,
    #[serde(default)]
    pub is_error: Option<bool>,
    #[serde(default)]
    pub branch_label: Option<String>,
    #[serde(default)]
    pub launched_stage: Option<StageKind>,
    #[serde(default)]
    pub is_lesson_completed: Option<bool>,
    #[serde(default)]
    pub next_suggestions: Option<Vec<String>>,
    #[serde(default)]
    pub thinking_duration_sec: Option<f64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub timeline: Vec<MessageTimelineEntry>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub turn_recovery: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub attachments: Vec<serde_json::Value>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExamQuestion {
    pub id: String,
    /// "single-choice" | "multi-choice" | "true-false" | "fill-blank" | "short-answer"
    pub kind: String,
    pub stem: String,
    #[serde(default)]
    pub options: Vec<String>,
    /// Canonical answers: for choice/true-false use option keys ("A","B",...) or exact text; for fill-blank/short-answer use reference answers
    #[serde(default)]
    pub correct_answers: Vec<String>,
    #[serde(default)]
    pub points: u32,
    #[serde(default)]
    pub explanation: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub user_answer: Option<String>,
    #[serde(default)]
    pub user_selections: Vec<String>,
    #[serde(default)]
    pub earned_points: Option<f32>,
    #[serde(default)]
    pub ai_feedback: Option<String>,
    #[serde(default)]
    pub flagged: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExamPaper {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub subtitle: Option<String>,
    #[serde(default = "default_exam_duration")]
    pub duration_minutes: u32,
    #[serde(default)]
    pub questions: Vec<ExamQuestion>,
    #[serde(default)]
    pub submitted: bool,
    #[serde(default)]
    pub submitted_at: Option<DateTime<Utc>>,
    #[serde(default)]
    pub total_score: Option<f32>,
    #[serde(default)]
    pub max_score: u32,
    #[serde(default)]
    pub overall_feedback: Option<String>,
    /// The learning session this paper was authored for, when known.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_session_id: Option<String>,
    /// ISO timestamp; legacy papers migrated from `exam_paper` may not have one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<DateTime<Utc>>,
}

fn default_exam_duration() -> u32 {
    30
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlashcardItem {
    pub id: String,
    /// Headword / term / concept name
    pub term: String,
    /// Phonetic notation (e.g. "/ˈeɪɡənˌvæljuː/") or reading guide
    #[serde(default)]
    pub phonetic: Option<String>,
    #[serde(default)]
    pub part_of_speech: Option<String>,
    /// Short core Chinese meaning (used in Baicizhan 4-choice quiz)
    pub meaning: String,
    /// Detailed explanation / mnemonic / root analysis
    #[serde(default)]
    pub explanation: String,
    #[serde(default)]
    pub example: Option<String>,
    #[serde(default)]
    pub example_translation: Option<String>,
    /// Optional 3 distractor meanings for 4-choice quiz
    #[serde(default)]
    pub distractors: Vec<String>,
    /// Optional external/data URL image
    #[serde(default)]
    pub image_url: Option<String>,
    /// Optional clean SVG illustration scene rendered directly on the card
    #[serde(default)]
    pub illustration_svg: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    /// SM-2 spaced repetition state
    #[serde(default)]
    pub interval_days: f64,
    #[serde(default = "default_ease")]
    pub ease_factor: f64,
    #[serde(default)]
    pub repetitions: u32,
    #[serde(default)]
    pub next_review_at: Option<DateTime<Utc>>,
    /// "new" | "learning" | "review" | "mastered"
    #[serde(default = "default_card_mastery")]
    pub mastery: String,
}

fn default_ease() -> f64 {
    2.5
}

fn default_card_mastery() -> String {
    "new".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlashcardReviewPlan {
    #[serde(default = "default_daily_new")]
    pub daily_new_limit: u32,
    #[serde(default = "default_daily_review")]
    pub daily_review_limit: u32,
    #[serde(default)]
    pub target_date: Option<String>,
    #[serde(default)]
    pub reminder_time: Option<String>,
    #[serde(default)]
    pub streak_days: u32,
    #[serde(default)]
    pub strategy_note: Option<String>,
}

fn default_daily_new() -> u32 {
    15
}

fn default_daily_review() -> u32 {
    30
}

impl Default for FlashcardReviewPlan {
    fn default() -> Self {
        Self {
            daily_new_limit: 15,
            daily_review_limit: 30,
            target_date: None,
            reminder_time: Some("20:30".into()),
            streak_days: 0,
            strategy_note: Some("基于艾宾浩斯遗忘曲线与 SM-2 间隔重复算法自动安排每日复习".into()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlashcardDeck {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub cards: Vec<FlashcardItem>,
    #[serde(default)]
    pub review_plan: FlashcardReviewPlan,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudySchedule {
    pub id: String,
    pub title: String,
    pub topic: String,
    pub prompt: String,
    /// "quiz" | "flashcard-review" | "socratic-check" | "lesson-reminder"
    pub kind: String,
    /// Human-readable cadence, e.g. "每天 20:30" or "每隔 2 小时"
    pub schedule_label: String,
    #[serde(default)]
    pub interval_minutes: Option<u32>,
    pub next_run_at: DateTime<Utc>,
    #[serde(default)]
    pub last_run_at: Option<DateTime<Utc>>,
    #[serde(default = "default_schedule_enabled")]
    pub enabled: bool,
    pub created_at: DateTime<Utc>,
    /// The learning session that created this task, if any.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_session_id: Option<String>,
}

fn default_schedule_enabled() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkdownNote {
    pub id: String,
    pub file_name: String,
    #[serde(default)]
    pub markdown: String,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionStageData {
    #[serde(default)]
    pub cards: Vec<CanvasCard>,
    #[serde(default)]
    pub edges: Vec<CanvasEdge>,
    pub mindmap: MindmapDoc,
    pub slide_deck: SlideDeck,
    #[serde(default)]
    pub exam_paper: Option<ExamPaper>,
    #[serde(default)]
    pub flashcard_deck: Option<FlashcardDeck>,
    #[serde(default)]
    pub notes: Vec<MarkdownNote>,
    #[serde(default)]
    pub active_note_id: Option<String>,
    #[serde(default)]
    pub steps: Vec<StepSnapshot>,
    /// Archived Step histories of this session's inactive files. The active
    /// file's history is `steps`; they swap when the active file changes.
    #[serde(default)]
    pub step_histories: Option<BTreeMap<String, Vec<StepSnapshot>>>,
    /// Additional inactive same-type stage files (canvas/mindmap/math/slide/flashcard).
    /// The per-kind active file uses the legacy fields above; its id lives in
    /// `stage_file_active_ids`. Archived files carry their own content and Steps so
    /// multiple same-type files never share or overwrite each other.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stage_files: Option<Vec<StageFileSnapshot>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stage_file_active_ids: Option<BTreeMap<String, String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stage_file_active_names: Option<BTreeMap<String, String>>,
    #[serde(default)]
    pub branches: Vec<StepBranch>,
    #[serde(default)]
    pub pin_tags: Vec<PinTag>,
    #[serde(default)]
    pub ink_strokes: Vec<InkStroke>,
    /// Untyped MathBoardSpec JSON (2D math drawing board), preserved verbatim.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub math_board: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageFileSnapshot {
    pub id: String,
    pub kind: StageKind,
    #[serde(default)]
    pub file_name: String,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cards: Option<Vec<CanvasCard>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub edges: Option<Vec<CanvasEdge>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pin_tags: Option<Vec<PinTag>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ink_strokes: Option<Vec<InkStroke>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mindmap: Option<MindmapDoc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub math_board: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slide_deck: Option<SlideDeck>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flashcard_deck: Option<FlashcardDeck>,
    #[serde(default)]
    pub steps: Vec<StepSnapshot>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConciergeSession {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub is_system: bool,
    #[serde(default)]
    pub messages: Vec<SessionMessage>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudySession {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub teaching_mode: TeachingMode,
    #[serde(default)]
    pub active_stage: StageKind,
    #[serde(default)]
    pub messages: Vec<SessionMessage>,
    #[serde(default)]
    pub stage_data: Option<SessionStageData>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub view_state: Option<serde_json::Value>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PinTag {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub title: String,
    pub question: String,
    pub answer: String,
    /// "text" | "image"
    pub ask_mode: String,
    #[serde(default)]
    pub thumbnail_data_url: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CompanionPose {
    Explaining,
    Thinking,
    Caution,
    Celebrating,
    Idle,
    Writing,
    Handover,
    Curious,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasCard {
    pub id: String,
    pub kind: CardKind,
    pub title: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    /// Explicit learner resize: automatic layout must preserve this height.
    #[serde(default)]
    pub manual_height: bool,
    pub markdown: String,
    pub digestion: DigestionState,
    #[serde(default)]
    pub source_anchor: Option<String>,
    #[serde(default)]
    pub step_badge: Option<u32>,
    #[serde(default)]
    pub revealed: bool,
    #[serde(default)]
    pub locked_preview: bool,
    #[serde(default)]
    pub ref_doc_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasEdge {
    pub id: String,
    pub source: String,
    pub target: String,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub highlighted: bool,
    #[serde(default)]
    pub animated: bool,
}

/// Unified Ink & Shape stroke schema matching reference toolbar (Ballpoint, Highlighter, 10 Shapes).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InkStroke {
    pub id: String,
    /// "ballpoint" | "highlighter" | "shape"
    pub tool: String,
    pub color: String,
    pub width_mm: f32,
    pub opacity: f32,
    pub points: Vec<[f64; 3]>,
    #[serde(default)]
    pub shape: Option<String>,
    #[serde(default)]
    pub page_index: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialStickyNote {
    pub id: String,
    pub page_index: u32,
    pub x_pct: f64,
    pub y_pct: f64,
    pub text: String,
    pub color: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialAnnotationFile {
    #[serde(default)]
    pub strokes: Vec<InkStroke>,
    #[serde(default)]
    pub sticky_notes: Vec<MaterialStickyNote>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialSection {
    pub index: u32,
    pub title: String,
    pub blocks: Vec<String>,
    #[serde(default)]
    pub tables: Vec<Vec<Vec<String>>>,
    #[serde(default)]
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialViewPayload {
    pub source: NotebookSource,
    /// "pdf" | "image" | "docx" | "pptx" | "text"
    pub render_kind: String,
    #[serde(default)]
    pub binary_base64: Option<String>,
    #[serde(default)]
    pub sections: Vec<MaterialSection>,
    pub annotations: MaterialAnnotationFile,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MindmapNode {
    pub id: String,
    pub text: String,
    #[serde(default)]
    pub note: Option<String>,
    #[serde(default)]
    pub mastery: Option<DigestionState>,
    #[serde(default)]
    pub collapsed: bool,
    #[serde(default)]
    pub image_url: Option<String>,
    #[serde(default)]
    pub children: Vec<MindmapNode>,
}

impl MindmapNode {
    /// Pre-order traversal of this subtree; duplicates are visited as present.
    pub fn visit_ids(&self, visitor: &mut dyn FnMut(&str)) {
        visitor(&self.id);
        for child in &self.children {
            child.visit_ids(visitor);
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MindmapDoc {
    pub id: String,
    pub title: String,
    pub root: MindmapNode,
}

impl MindmapDoc {
    /// Repairs duplicate node ids written by older upsert tools (1.1.2-alpha
    /// allowed a child to reuse `mm-root`). Pre-order keeps the first occurrence
    /// — always the real root — and gives later duplicates a deterministic,
    /// tree-wide-unique suffix. Returns the number of renamed nodes.
    pub fn repair_duplicate_ids(&mut self) -> usize {
        fn repair(
            node: &mut MindmapNode,
            seen: &mut BTreeSet<String>,
            used: &mut BTreeSet<String>,
        ) -> usize {
            let mut changed = 0;
            if !seen.insert(node.id.clone()) {
                let base = if node.id.trim().is_empty() {
                    "mm-node".to_string()
                } else {
                    node.id.clone()
                };
                let mut suffix = 2u32;
                loop {
                    let candidate = format!("{base}-{suffix}");
                    if used.insert(candidate.clone()) {
                        node.id = candidate.clone();
                        seen.insert(candidate);
                        changed += 1;
                        break;
                    }
                    suffix += 1;
                }
            }
            for child in &mut node.children {
                changed += repair(child, seen, used);
            }
            changed
        }
        let mut used = BTreeSet::new();
        self.root.visit_ids(&mut |id| {
            used.insert(id.to_string());
        });
        let mut seen = BTreeSet::new();
        repair(&mut self.root, &mut seen, &mut used)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum SlideBlockContent {
    Text {
        markdown: String,
    },
    Image {
        src: String,
        caption: Option<String>,
    },
    Table {
        headers: Vec<String>,
        rows: Vec<Vec<String>>,
    },
    Callout {
        title: String,
        body: String,
        tone: String,
    },
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlideTextRun {
    // Half-open UTF-16 offsets match the browser's Range and textarea.
    pub start: usize,
    pub end: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ink: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub highlight: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bold: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub italic: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub underline: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub strike: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shadow: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub align: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub indent: Option<u8>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlideBlockStyle {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub runs: Option<Vec<SlideTextRun>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_number: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rounded: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub border: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fill: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tone: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shape: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ink: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub highlight: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bold: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub italic: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub underline: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub strike: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shadow: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub align: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vertical: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub indent: Option<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlideBlock {
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hidden: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub locked: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style: Option<SlideBlockStyle>,
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    /// 0 = immediate, 1..N = revealed at Step k
    #[serde(default)]
    pub reveal_order: u32,
    /// Optional presentation reveal choreography: fade | rise | wipe | zoom.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reveal_effect: Option<String>,
    /// Optional font scale multiplier (e.g. 0.85, 1.0, 1.2)
    #[serde(default)]
    pub font_scale: Option<f32>,
    pub content: SlideBlockContent,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum SlideEffect {
    Appear, Fade, FlyIn, Rise, SplitIn, Wipe, ShapeIn,
    WheelIn, RandomBarsIn, FlipIn, Zoom, RotateIn, BounceIn,
    Disappear, FadeOut, FlyOut, Sink, SplitOut, WipeOut, ShapeOut,
    WheelOut, RandomBarsOut, ShrinkSpin, Shrink, RotateOut, BounceOut,
    Pulse, Rock, Spin, Move, Arc,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum SlideTrigger {
    Click, Load, With, After, Object, Sentence,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlideAnimation {
    pub block_id: String,
    pub effect: SlideEffect,
    pub trigger: SlideTrigger,
    pub duration_ms: u32,
    pub delay_ms: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sentence: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dx: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dy: Option<f64>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SlideTransitionEffect {
    None, Morph, Fade, Push, Wipe, Split, Reveal, Cut, RandomBars, Shape, Uncover, Cover, Flash, Zoom,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlideTransition {
    pub effect: SlideTransitionEffect,
    pub duration_ms: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlideFrame {
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hidden: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub animations: Option<Vec<SlideAnimation>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transition: Option<SlideTransition>,
    pub id: String,
    pub title: String,
    pub blocks: Vec<SlideBlock>,
    /// Legacy speaker notes and the transient PPTX export field. Step narration lives in focus.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlideDeck {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub theme: Option<String>,
    pub id: String,
    pub title: String,
    pub frames: Vec<SlideFrame>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NarrationBeat {
    pub target_card_id: Option<String>,
    pub pose: CompanionPose,
    /// Displayed teaching script (Markdown + math), never the spoken rewrite.
    pub bubble: String,
    /// Separate TTS read script for this beat, page-separated by newlines.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tts_script: Option<String>,
    /// Converter config signature + readiness marker for `tts_script`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tts_script_signature: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusState {
    pub target_card_id: Option<String>,
    pub pose: CompanionPose,
    pub bubble: Option<String>,
    pub highlighted_edge_id: Option<String>,
    pub handover: bool,
    /// TTS read script for legacy single-bubble snapshots without beats.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tts_bubble: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tts_bubble_signature: Option<String>,
    /// Ordered `stage_point_and_say` beats in the current Step. Each beat owns
    /// the whale anchor for its part of the visible/spoken read-script. Older
    /// snapshots omit it and fall back to the single final bubble/target.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub narration_beats: Vec<NarrationBeat>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StepSnapshot {
    /// The page survives reordering and changes to the highlighted text block.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slide_frame_id: Option<String>,
    pub step_index: u32,
    pub summary: String,
    pub canvas_rev: u64,
    pub cards: Vec<CanvasCard>,
    pub edges: Vec<CanvasEdge>,
    pub focus: FocusState,
    #[serde(default)]
    pub is_final: bool,
    #[serde(default)]
    pub next_suggestions: Vec<String>,
    pub created_at: DateTime<Utc>,
    /// Working-copy snapshot of the 2D math board at this Step, if any.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub math_board: Option<serde_json::Value>,
    /// Snapshot of the mindmap tree at this Step. Absent on pre-1.1.4
    /// snapshots (which only recorded focus + narration); new mindmap Steps
    /// include it so earlier Steps do not show nodes introduced by later Steps.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mindmap: Option<MindmapDoc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StepBranchMessage {
    pub role: String,
    pub text: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StepBranch {
    pub id: String,
    pub parent_step_index: u32,
    pub label: String,
    pub messages: Vec<StepBranchMessage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasDocument {
    pub id: String,
    pub title: String,
    pub revision: u64,
    pub paper_theme: PaperTheme,
    pub paper_pattern: PaperPattern,
    pub cards: Vec<CanvasCard>,
    pub edges: Vec<CanvasEdge>,
    pub mindmap: MindmapDoc,
    pub slide_deck: SlideDeck,
    #[serde(default)]
    pub exam_paper: Option<ExamPaper>,
    /// Per-notebook exam collection. Legacy `exam_paper` fields migrate here.
    #[serde(default)]
    pub exam_papers: Vec<ExamPaper>,
    #[serde(default)]
    pub flashcard_deck: Option<FlashcardDeck>,
    #[serde(default)]
    pub notes: Vec<MarkdownNote>,
    #[serde(default)]
    pub active_note_id: Option<String>,
    pub steps: Vec<StepSnapshot>,
    /// Archived Step histories of the session's inactive files (absent on
    /// documents created before 1.1.3-alpha; normalized on load).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub step_histories: Option<BTreeMap<String, Vec<StepSnapshot>>>,
    /// Additional inactive same-type stage files for the active session.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stage_files: Option<Vec<StageFileSnapshot>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stage_file_active_ids: Option<BTreeMap<String, String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stage_file_active_names: Option<BTreeMap<String, String>>,
    pub branches: Vec<StepBranch>,
    #[serde(default)]
    pub pin_tags: Vec<PinTag>,
    #[serde(default)]
    pub ink_strokes: Vec<InkStroke>,
    #[serde(default)]
    pub topics: Vec<TopicProgress>,
    /// Optional notebook-wide teaching requirements authored by 教务处 and
    /// appended after auto-generated topic launch prompts.
    #[serde(default)]
    pub teaching_requirements: Option<String>,
    #[serde(default)]
    pub focus_lessons: Vec<FocusLesson>,
    #[serde(default)]
    pub sources: Vec<NotebookSource>,
    #[serde(default)]
    pub sessions: Vec<StudySession>,
    #[serde(default)]
    pub concierge_messages: Vec<SessionMessage>,
    #[serde(default)]
    pub concierge_sessions: Vec<ConciergeSession>,
    #[serde(default)]
    pub active_concierge_session_id: Option<String>,
    #[serde(default)]
    pub schedules: Vec<StudySchedule>,
    #[serde(default)]
    pub active_session_id: Option<String>,
    /// Untyped MathBoardSpec JSON (2D math drawing board) for the active session.
    /// Stored as raw JSON so the backend never has to duplicate the board schema
    /// and unknown frontend fields round-trip untouched.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub math_board: Option<serde_json::Value>,
}

impl CanvasDocument {
    /// Upserts papers into the notebook-wide exam collection by id.
    /// Existing papers are replaced by the incoming version; new papers are
    /// prepended (newest-first). An empty slice never clears the collection.
    pub fn merge_exam_papers(&mut self, incoming: &[ExamPaper]) {
        if incoming.is_empty() {
            return;
        }
        let mut new_papers: Vec<ExamPaper> = Vec::new();
        for paper in incoming {
            if let Some(existing) = self.exam_papers.iter_mut().find(|p| p.id == paper.id) {
                *existing = paper.clone();
            } else if let Some(pending) = new_papers.iter_mut().find(|p| p.id == paper.id) {
                *pending = paper.clone();
            } else {
                new_papers.push(paper.clone());
            }
        }
        if !new_papers.is_empty() {
            new_papers.append(&mut self.exam_papers);
            self.exam_papers = new_papers;
        }
    }

    /// Moves legacy single-paper fields (`exam_paper` at the top level and in
    /// every session's `stage_data`) into the notebook-wide `exam_papers` bank.
    /// Existing bank entries win on content but may have their missing source
    /// session filled in. Legacy exam stages stop occupying the teaching stage.
    pub fn migrate_legacy_exam_papers(&mut self) {
        let active_sid = self
            .active_session_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from);
        let mut legacy: Vec<(Option<String>, ExamPaper)> = Vec::new();

        if let Some(paper) = self.exam_paper.take() {
            let hint = paper
                .source_session_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from)
                .or_else(|| active_sid.clone());
            legacy.push((hint, paper));
        }

        for sess in &mut self.sessions {
            if let Some(paper) = sess
                .stage_data
                .as_mut()
                .and_then(|stage| stage.exam_paper.take())
            {
                let hint = paper
                    .source_session_id
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from)
                    .or_else(|| Some(sess.id.clone()));
                legacy.push((hint, paper));
            }
            if sess.active_stage == StageKind::Exam {
                sess.active_stage = StageKind::None;
            }
        }

        for (source_hint, mut paper) in legacy {
            if paper
                .source_session_id
                .as_deref()
                .map(str::trim)
                .unwrap_or("")
                .is_empty()
            {
                paper.source_session_id = source_hint;
            }
            if let Some(existing) = self.exam_papers.iter_mut().find(|p| p.id == paper.id) {
                let existing_has_source = existing
                    .source_session_id
                    .as_deref()
                    .map(str::trim)
                    .map(|s| !s.is_empty())
                    .unwrap_or(false);
                if !existing_has_source {
                    existing.source_session_id = paper.source_session_id;
                }
            } else {
                self.exam_papers.push(paper);
            }
        }
    }

    /// Mirrors the working top-level stage fields into `sessions[active_session_id].stage_data`
    /// so every session owns an isolated snapshot on disk and in memory.
    pub fn sync_active_session_stage(&mut self) {
        let Some(sid) = self.active_session_id.as_deref() else {
            return;
        };
        // Step lists belong to concrete stage-file ids, including when this is
        // the session's only file. Keep the working list archived by that id.
        let active_file_owner = self
            .sessions
            .iter()
            .find(|s| s.id == sid)
            .and_then(|sess| {
                let key = sess.active_stage.step_history_key()?;
                let id = self
                    .stage_file_active_ids
                    .as_ref()?
                    .get(key)
                    .cloned()
                    .or_else(|| {
                        sess.stage_data
                            .as_ref()?
                            .stage_file_active_ids
                            .as_ref()?
                            .get(key)
                            .cloned()
                    })?;
                Some(id)
            });
        if let Some(file_id) = active_file_owner {
            let histories = self.step_histories.get_or_insert_with(BTreeMap::new);
            if self.steps.is_empty() {
                histories.remove(&file_id);
            } else {
                histories.insert(file_id, self.steps.clone());
            }
        }
        if let Some(sess) = self.sessions.iter_mut().find(|s| s.id == sid) {
            sess.stage_data = Some(SessionStageData {
                cards: self.cards.clone(),
                edges: self.edges.clone(),
                mindmap: self.mindmap.clone(),
                slide_deck: self.slide_deck.clone(),
                exam_paper: self.exam_paper.clone(),
                flashcard_deck: self.flashcard_deck.clone(),
                notes: self.notes.clone(),
                active_note_id: self.active_note_id.clone(),
                steps: self.steps.clone(),
                step_histories: self.step_histories.clone(),
                stage_files: self.stage_files.clone(),
                stage_file_active_ids: self.stage_file_active_ids.clone(),
                stage_file_active_names: self.stage_file_active_names.clone(),
                branches: self.branches.clone(),
                pin_tags: self.pin_tags.clone(),
                ink_strokes: self.ink_strokes.clone(),
                math_board: self.math_board.clone(),
            });
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotebookMeta {
    pub id: String,
    pub title: String,
    pub icon: String,
    pub updated_at: DateTime<Utc>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::VaultStore;
    use chrono::Utc;
    use serde_json::json;

    fn sample_math_board() -> serde_json::Value {
        json!({
            "version": 1,
            "title": "二次函数",
            "viewport": {
                "xMin": -6, "xMax": 6, "yMin": -4, "yMax": 4,
                "showGrid": true, "showAxes": true
            },
            "objects": [{
                "id": "p1", "kind": "point", "x": 1, "y": 2,
                "label": "A", "futureField": {"a": [1, 2]}
            }],
            "unknownTopLevel": "keep"
        })
    }

    fn sample_math_session() -> StudySession {
        StudySession {
            id: "sess-math".into(),
            title: "数学画板会话".into(),
            teaching_mode: TeachingMode::MathStep,
            active_stage: StageKind::Math,
            messages: vec![],
            stage_data: None,
            view_state: None,
            updated_at: Utc::now(),
        }
    }

    fn sample_math_step(board: serde_json::Value, revision: u64) -> StepSnapshot {
        StepSnapshot {
            slide_frame_id: None,
            step_index: 1,
            summary: "作出自由点".into(),
            canvas_rev: revision,
            cards: vec![],
            edges: vec![],
            focus: FocusState {
                target_card_id: Some("p1".into()),
                pose: CompanionPose::Explaining,
                bubble: Some("点 p1 位于 (1, 2)".into()),
                highlighted_edge_id: None,
                handover: false,
                tts_bubble: None,
                tts_bubble_signature: None,
                narration_beats: Vec::new(),
            },
            is_final: false,
            next_suggestions: vec![],
            created_at: Utc::now(),
            math_board: Some(board),
            mindmap: None,
        }
    }

    #[test]
    fn math_board_fields_roundtrip_as_camel_case_and_default_to_none() {
        let board = sample_math_board();
        let mut doc = VaultStore::empty_placeholder_document();
        doc.math_board = Some(board.clone());
        doc.active_session_id = Some("sess-math".into());
        doc.sessions.push(sample_math_session());
        doc.steps.push(sample_math_step(board.clone(), doc.revision));
        doc.sync_active_session_stage();

        // sync_active_session_stage mirrors the working math board into the session snapshot.
        let stage = doc.sessions[0].stage_data.as_ref().unwrap();
        assert_eq!(stage.math_board, Some(board.clone()));

        // Serialized JSON uses the camelCase fields and preserves unknown fields verbatim.
        let value = serde_json::to_value(&doc).unwrap();
        assert_eq!(value["mathBoard"], board);
        assert_eq!(value["sessions"][0]["stageData"]["mathBoard"], board);
        assert_eq!(value["steps"][0]["mathBoard"], board);
        assert!(value.get("math_board").is_none());
        assert!(value["sessions"][0]["stageData"].get("math_board").is_none());
        assert!(value["steps"][0].get("math_board").is_none());
        assert_eq!(value["mathBoard"]["unknownTopLevel"], "keep");
        assert_eq!(value["sessions"][0]["teachingMode"], "math-step");
        assert_eq!(value["sessions"][0]["activeStage"], "math");
        assert_eq!(value["mathBoard"]["objects"][0]["futureField"]["a"][1], 2);

        let parsed: CanvasDocument = serde_json::from_value(value).unwrap();
        assert_eq!(parsed.math_board, Some(board.clone()));
        assert_eq!(
            parsed.sessions[0].stage_data.as_ref().unwrap().math_board,
            Some(board.clone())
        );
        assert_eq!(parsed.steps[0].math_board, Some(board.clone()));
        assert_eq!(parsed.sessions[0].teaching_mode, TeachingMode::MathStep);
        assert_eq!(parsed.sessions[0].active_stage, StageKind::Math);

        // Old documents without the new fields still deserialize (serde default => None).
        let mut legacy = serde_json::to_value(&doc).unwrap();
        let root = legacy.as_object_mut().unwrap();
        assert!(root.remove("mathBoard").is_some());
        let sessions = root.get_mut("sessions").unwrap().as_array_mut().unwrap();
        let session_obj = sessions[0].as_object_mut().unwrap();
        let stage_obj = session_obj
            .get_mut("stageData")
            .unwrap()
            .as_object_mut()
            .unwrap();
        assert!(stage_obj.remove("mathBoard").is_some());
        let steps = root.get_mut("steps").unwrap().as_array_mut().unwrap();
        assert!(steps[0].as_object_mut().unwrap().remove("mathBoard").is_some());
        let old: CanvasDocument = serde_json::from_value(legacy).unwrap();
        assert!(old.math_board.is_none());
        assert!(old.sessions[0]
            .stage_data
            .as_ref()
            .unwrap()
            .math_board
            .is_none());
        assert!(old.steps[0].math_board.is_none());

        // Fresh notebooks start without a math board.
        assert!(VaultStore::empty_placeholder_document()
            .math_board
            .is_none());
    }

    #[test]
    fn math_board_survives_vault_save_and_reload() {
        let tmp = std::env::temp_dir().join(format!(
            "jj_vault_mathboard_roundtrip_{}",
            uuid::Uuid::new_v4()
        ));
        let store = VaultStore::new(tmp.clone()).unwrap();
        let mut doc = store.create_notebook("数学画板持久化").unwrap();
        let board = sample_math_board();
        doc.math_board = Some(board.clone());
        doc.active_session_id = Some("sess-math".into());
        doc.sessions.push(sample_math_session());
        doc.steps.push(sample_math_step(board.clone(), doc.revision));
        doc.sync_active_session_stage();
        store.save_notebook(&doc).unwrap();

        let raw = std::fs::read_to_string(
            tmp.join("notebooks")
                .join(&doc.id)
                .join("canvas.json"),
        )
        .unwrap();
        assert!(raw.contains("\"mathBoard\""));
        assert!(!raw.contains("\"math_board\""));

        let loaded = store.load_notebook(&doc.id).unwrap();
        assert_eq!(loaded.math_board, Some(board.clone()));
        assert_eq!(loaded.steps[0].math_board, Some(board.clone()));
        assert_eq!(
            loaded.sessions[0].stage_data.as_ref().unwrap().math_board,
            Some(board.clone())
        );
        assert_eq!(loaded.sessions[0].active_stage, StageKind::Math);
        assert_eq!(loaded.sessions[0].teaching_mode, TeachingMode::MathStep);
        // Unknown fields survive the full disk round-trip too.
        assert_eq!(
            loaded.math_board.as_ref().unwrap()["unknownTopLevel"],
            "keep"
        );
        assert_eq!(
            loaded.math_board.as_ref().unwrap()["objects"][0]["futureField"]["a"][0],
            1
        );
        let _ = std::fs::remove_dir_all(tmp);
    }
}
