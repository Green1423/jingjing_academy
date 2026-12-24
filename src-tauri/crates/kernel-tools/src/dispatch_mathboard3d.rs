//! AI tools for the 3D MathBoard scene, dimension switching, and background
//! creation of math files that can be inserted on a Canvas without leaving it.
//!
//! The 3D scene shares `MathBoardSpec.scene3d` with the existing interactive
//! frontend. Geometry is validated structurally before mutation; a malformed
//! object must produce an actionable error rather than a silent frontend drop.

use super::dispatch_mathboard::{
    describe_objects, invalid_color, new_math_board, normalize_object_color,
    slider_name_is_valid, validate_mathboard_references, validate_mathboard_shape,
};
use super::dispatch_stage::clean_stage_file_base;
use super::{DispatchOutput, StudyToolContext, StudyUiEffect, ToolError};
use crate::args::req_str;
use chrono::Utc;
use kernel_vault::{CanvasDocument, StageFileSnapshot, StageKind};
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

const MAX_OBJECTS_PER_CALL: usize = 200;
const MAX_REMOVE_IDS_PER_CALL: usize = 200;
const MATHBOARD_COLORS: [&str; 5] = ["primary", "secondary", "tertiary", "error", "muted"];
const KINDS_3D: [&str; 10] = [
    "point3d", "segment3d", "vector3d", "slider3d", "polygon3d", "box3d", "sphere3d",
    "cylinder3d", "cone3d", "surface3d",
];

const NEXT_STEP_HINT_3D: &str = "下一步：先调用 `stage_point_and_say`（targetCardId 可指向刚改动的对象 id）讲清这一步的空间关系，再调用 `commit_step`；之后修改前先用 `mathboard3d_read` 确认当前场景。";
const READ_GUIDANCE_3D: &str = "以上是当前 3D 数学画板（只读）。写入前先读；`mathboard3d_upsert` 按 id 传完整3D对象，只有 `{id,color}` 可作颜色补丁；`mathboard3d_remove(ids)` 会连带删除引用已删点的线段/多边形/球/柱/锥。view/相机只读。切换维度用 `mathboard_set_dimension`。";

fn default_3d_view() -> Value {
    json!({"yaw": -0.72, "pitch": 0.52, "zoom": 1.0, "showAxes": true, "showGrid": true, "showLabels": true})
}

fn new_3d_scene() -> Value {
    json!({"version": 1, "objects": [], "view": default_3d_view()})
}

fn new_board_for_dimension(dimension: &str, title: &str) -> Value {
    let mut board = new_math_board();
    if let Some(map) = board.as_object_mut() {
        map.insert("title".into(), Value::String(title.to_string()));
        map.insert("mode".into(), Value::String(dimension.to_string()));
        if dimension == "complex" {
            map.insert("complexPlane".into(), new_math_board());
        } else if dimension == "3d" {
            map.insert("scene3d".into(), new_3d_scene());
        }
    }
    board
}

fn ensure_3d_scene(board: &mut Map<String, Value>) -> &mut Map<String, Value> {
    let raw = board.entry("scene3d").or_insert_with(new_3d_scene);
    if !raw.is_object() {
        *raw = new_3d_scene();
    }
    let scene = raw.as_object_mut().expect("scene is object");
    scene.entry("version").or_insert(json!(1));
    let view = scene.entry("view").or_insert_with(default_3d_view);
    if !view.is_object() {
        *view = default_3d_view();
    }
    let objects = scene.entry("objects").or_insert_with(|| json!([]));
    if !objects.is_array() {
        *objects = json!([]);
    }
    scene
}

fn board_mode(board: &Value) -> &str {
    board.get("mode").and_then(Value::as_str).unwrap_or("2d")
}

pub(super) fn read_file_id(args: &Value) -> Result<Option<String>, ToolError> {
    match args.get("fileId") {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(value)) if !value.trim().is_empty() => Ok(Some(value.trim().to_string())),
        Some(_) => Err(ToolError::InvalidArgs(
            "`fileId` 必须是非空字符串（当前会话的归档数学文件 id）或省略".into(),
        )),
    }
}

fn archived_index(doc: &CanvasDocument, file_id: &str) -> Result<usize, ToolError> {
    if let Some(index) = doc
        .stage_files
        .as_ref()
        .and_then(|files| files.iter().position(|file| file.kind == StageKind::Math && file.id == file_id))
    {
        return Ok(index);
    }
    Err(ToolError::InvalidArgs(format!(
        "MATHBOARD_FILE_NOT_FOUND: 当前会话没有 id 为 `{file_id}` 的后台数学画板文件。后台文件必须由 mathboard_create_file 创建并属于当前会话；不要传其它会话/其它类型的 id，也不要手写文档字段。"
    )))
}

pub(super) fn active_session_is_canvas(doc: &CanvasDocument) -> bool {
    doc.active_session_id
        .as_deref()
        .and_then(|sid| doc.sessions.iter().find(|session| session.id == sid))
        .is_some_and(|session| session.active_stage == StageKind::Canvas)
}

fn require_active_math_stage(doc: &CanvasDocument, tool: &str) -> Result<(), ToolError> {
    let session = doc
        .active_session_id
        .as_deref()
        .and_then(|sid| doc.sessions.iter().find(|session| session.id == sid))
        .ok_or_else(|| ToolError::InvalidArgs("当前没有活跃学习会话。".into()))?;
    if session.active_stage != StageKind::Math {
        return Err(ToolError::InvalidArgs(format!(
            "MATHBOARD_DIMENSION_TOOL_REQUIRES_MATH_STAGE: `{tool}` 未指定 fileId 时只编辑当前讲解中的数学画板。当前不在数学画板舞台；若在 Canvas 后台作图，请用 mathboard_create_file 创建文件并把返回的 fileId 传给 `{tool}`。"
        )));
    }
    Ok(())
}

fn board_must_be_dimension(board: &Value, expected: &str, tool: &str, file_id: Option<&str>) -> Result<(), ToolError> {
    if board_mode(board) == expected {
        return Ok(());
    }
    let switch = if expected == "complex" { "mathboard_set_dimension(mode=\"complex\")" } else if expected == "3d" { "mathboard_set_dimension(mode=\"3d\")" } else { "mathboard_set_dimension(mode=\"2d\")" };
    Err(ToolError::InvalidArgs(format!(
        "MATHBOARD_DIMENSION_MISMATCH: `{tool}` 只能编辑 {expected} 画板，但{}当前是 {} 画板。请切回对应维度或使用对应维度的工具{}（`{switch}` 仅用于当前活动数学画板；不要用错维度的对象 id）。",
        file_id.map(|id| format!("后台文件 `{id}` ")).unwrap_or_default(),
        board_mode(board),
        if expected == "3d" { "：2D 用 mathboard_*，3D 用 mathboard3d_*" } else { "" },
    )))
}

fn new_archived_file_id() -> String {
    format!("sf-mathbg-{}", Uuid::new_v4().simple())
}

/// Create an inactive same-session `.mathboard` file without changing the
/// active Canvas, active file ids, steps, or selection. It exists only as an
/// addressable background source until `canvas_insert_math_image` references it.
pub(super) async fn mathboard_create_file(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    if ctx.prefetch {
        return Err(ToolError::ExecutionFailed(
            "PREFETCH_BLOCKED: 不在私有预取草稿里创建后台文件；正式回合再调用 mathboard_create_file。".into(),
        ));
    }
    let action = args
        .as_object()
        .ok_or_else(|| ToolError::InvalidArgs("mathboard_create_file 参数必须是对象".into()))?;
    if let Some(unknown) = action.keys().find(|key| !matches!(key.as_str(), "title" | "dimension")) {
        return Err(ToolError::InvalidArgs(format!(
            "UNSUPPORTED_MATHBOARD_FILE_FIELD: `{unknown}` 不支持；仅接受 title、dimension。"
        )));
    }
    let title = req_str(args, "title")?;
    let title = title.trim();
    if title.is_empty() || title.chars().count() > 80 {
        return Err(ToolError::InvalidArgs("title 必须是 1~80 字的清晰图像标题。".into()));
    }
    let dimension = match args.get("dimension").and_then(Value::as_str).unwrap_or("2d") {
        "2d" => "2d",
        "3d" => "3d",
        "complex" => "complex",
        _ => return Err(ToolError::InvalidArgs("dimension 必须是 \"2d\"、\"3d\" 或 \"complex\"".into())),
    };
    let mut doc = ctx.document.write().await;
    let sid = doc
        .active_session_id
        .clone()
        .ok_or_else(|| ToolError::InvalidArgs("当前没有活跃学习会话，无法创建后台数学文件。".into()))?;
    let (session_stage, session_files, session_names) = {
        let session = doc
            .sessions
            .iter()
            .find(|session| session.id == sid)
            .ok_or_else(|| ToolError::InvalidArgs("当前学习会话不存在。".into()))?;
        (
            session.active_stage,
            session.stage_data.as_ref().and_then(|data| data.stage_files.clone()),
            session.stage_data.as_ref().and_then(|data| data.stage_file_active_names.clone()),
        )
    };
    if session_stage != StageKind::Canvas {
        return Err(ToolError::InvalidArgs(
            "MATHBOARD_BACKGROUND_ONLY_IN_CANVAS: 后台数学图像用于 Canvas 插图。请先在 Canvas 舞台使用；数学讲课中请用 mathboard_set_dimension 和 mathboard3d_upsert 直接编辑当前画板。".into(),
        ));
    }
    // Stage-file registries mirror the active session. Initialize from its
    // stageData if a legacy document has only the session-side copy.
    if doc.stage_files.is_none() {
        doc.stage_files = session_files;
    }
    if doc.stage_file_active_names.is_none() {
        doc.stage_file_active_names = session_names;
    }
    let mut used: Vec<String> = doc.stage_file_active_names.as_ref().map(|names| names.values().cloned().collect()).unwrap_or_default();
    if let Some(files) = doc.stage_files.as_ref() {
        used.extend(files.iter().map(|file| file.file_name.clone()));
    }
    let base = clean_stage_file_base(title, "数学图形");
    let mut file_name = format!("{base}.mathboard");
    let mut suffix = 2u32;
    while used.iter().any(|name| name == &file_name) {
        file_name = format!("{base} ({suffix}).mathboard");
        suffix += 1;
    }
    let file_id = new_archived_file_id();
    let now = Utc::now().to_rfc3339();
    let snapshot = StageFileSnapshot {
        id: file_id.clone(),
        kind: StageKind::Math,
        file_name: file_name.clone(),
        updated_at: now,
        cards: None,
        edges: None,
        pin_tags: None,
        ink_strokes: None,
        mindmap: None,
        math_board: Some(new_board_for_dimension(dimension, title)),
        slide_deck: None,
        flashcard_deck: None,
        steps: Vec::new(),
    };
    doc.stage_files.get_or_insert_with(Vec::new).push(snapshot);
    doc.revision += 1;
    doc.sync_active_session_stage();
    let snapshot_doc = doc.clone();
    drop(doc);
    let write_tool = if dimension == "complex" { "mathboard_complex_upsert" } else if dimension == "3d" { "mathboard3d_upsert" } else { "mathboard_upsert" };
    Ok(DispatchOutput::step(
        format!(
            "已为当前 Canvas 会话在后台创建 {dimension} 数学画板《{title}》（fileId `{file_id}`，文件名 `{file_name}`）。当前舞台、卡片、活动文件与步骤均未切换。下一步：调用 `{write_tool}` 时必须带 `fileId=\"{file_id}\"` 完成绘制（可多次增量），再用 `canvas_insert_math_image(fileId=\"{file_id}\")` 插入当前画布。"
        ),
        Some(StudyUiEffect::CanvasMutated { document: snapshot_doc, focus_target_id: None }),
    ))
}

pub(super) async fn mathboard_set_dimension(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let mode = req_str(args, "mode")?;
    if !matches!(mode.as_str(), "2d" | "3d" | "complex") {
        return Err(ToolError::InvalidArgs("mode 必须是 \"2d\"、\"3d\" 或 \"complex\"".into()));
    }
    let mut doc = ctx.document.write().await;
    require_active_math_stage(&doc, "mathboard_set_dimension")?;
    if let Some(unknown) = args.as_object().and_then(|map| map.keys().find(|key| key.as_str() != "mode")) {
        return Err(ToolError::InvalidArgs(format!("UNSUPPORTED_MATHBOARD_ACTION_FIELD: `{unknown}`；切换维度只接受 mode。")));
    }
    let raw = doc.math_board.get_or_insert_with(new_math_board);
    if !raw.is_object() {
        *raw = new_math_board();
    }
    let board = raw.as_object_mut().expect("board is object");
    board.insert("mode".into(), Value::String(mode.to_string()));
    if mode == "complex" {
        board.entry("complexPlane").or_insert_with(new_math_board);
    } else if mode == "3d" {
        ensure_3d_scene(board);
    }
    doc.revision += 1;
    doc.sync_active_session_stage();
    let snapshot_doc = doc.clone();
    drop(doc);
    let content = if mode == "complex" {
        "已切换到复平面。使用 mathboard_complex_read 查看，再用 mathboard_complex_upsert 或 mathboard_complex_remove 修改。x 为实部，y 为虚部。"
    } else if mode == "3d" {
        "已把当前数学画板切换到 3D。原有 2D 对象与 3D 场景分别保存，可随时切回。下一步先调用 `mathboard3d_read` 查看场景对象/id，再用 `mathboard3d_upsert` / `mathboard3d_remove` 修改；不要传 view/相机。讲解后用 `mathboard_set_dimension(mode=\"2d\")` 回到平面视图。"
    } else {
        "已把当前数学画板切换到 2D。3D 场景保留未删。下一步先调用 `mathboard_read` 查看平面对象/id，再用 `mathboard_upsert` / `mathboard_remove` 修改；需要空间视图时再 `mathboard_set_dimension(mode=\"3d\")`。"
    };
    Ok(DispatchOutput::step(
        content,
        Some(StudyUiEffect::CanvasMutated { document: snapshot_doc, focus_target_id: None }),
    ))
}

fn scene_root<'a>(board: &'a CanvasDocument, file_id: Option<&str>) -> Result<(&'a Value, Option<usize>), ToolError> {
    if let Some(id) = file_id {
        let index = archived_index(board, id)?;
        let raw = board.stage_files.as_ref().and_then(|files| files[index].math_board.as_ref())
            .ok_or_else(|| ToolError::InvalidArgs(format!("后台数学文件 `{id}` 缺少 mathBoard 快照。")))?;
        Ok((raw, Some(index)))
    } else {
        let raw = board.math_board.as_ref().ok_or_else(|| ToolError::InvalidArgs("当前数学画板尚未创建。".into()))?;
        Ok((raw, None))
    }
}

pub(super) async fn mathboard3d_read(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let file_id = read_file_id(args)?;
    let doc = ctx.document.read().await;
    if file_id.is_none() {
        require_active_math_stage(&doc, "mathboard3d_read")?;
    }
    let (board, _) = scene_root(&doc, file_id.as_deref())?;
    board_must_be_dimension(board, "3d", "mathboard3d_read", file_id.as_deref())?;
    let map = board.as_object().ok_or_else(|| ToolError::InvalidArgs("数学画板格式无效。".into()))?;
    let scene = map.get("scene3d").and_then(Value::as_object);
    let objects = scene.and_then(|s| s.get("objects")).and_then(Value::as_array).cloned().unwrap_or_default();
    let view = scene.and_then(|s| s.get("view")).cloned().unwrap_or_else(default_3d_view);
    let mut summary = Map::new();
    summary.insert("version".into(), json!(1));
    if let Some(title) = map.get("title") { summary.insert("title".into(), title.clone()); }
    summary.insert("objects".into(), Value::Array(objects.clone()));
    summary.insert("view".into(), view);
    let payload = json!({
        "mathBoard3d": Value::Object(summary),
        "objectCount": objects.len(),
        "activeDimension": "3d",
        "fileId": file_id,
        "guidance": READ_GUIDANCE_3D,
    });
    Ok(DispatchOutput::step(payload.to_string(), None))
}

fn invalid_3d(id: &str, kind: &str, detail: &str, example: &str) -> ToolError {
    ToolError::InvalidArgs(format!(
        "INVALID_MATHBOARD3D_OBJECT: 对象 `{id}` (kind={kind}) {detail}。3D 前端会丢弃不完整对象，因此整批未写入；请按完整几何重传。示例：{example}"
    ))
}

fn expr3d(object: &Map<String, Value>, key: &str) -> bool {
    match object.get(key) {
        Some(Value::Number(value)) => value.as_f64().is_some_and(f64::is_finite),
        Some(Value::String(value)) => !value.trim().is_empty(),
        _ => false,
    }
}

fn str3d(object: &Map<String, Value>, key: &str) -> bool {
    object.get(key).and_then(Value::as_str).is_some_and(|value| !value.trim().is_empty())
}

fn number3d(object: &Map<String, Value>, key: &str) -> Option<f64> {
    object.get(key).and_then(Value::as_f64).filter(|value| value.is_finite())
}

fn literal_number(value: &Value) -> Option<f64> {
    let parsed = match value {
        Value::Number(number) => number.as_f64(),
        Value::String(text) => text.trim().parse::<f64>().ok(),
        _ => None,
    }?;
    parsed.is_finite().then_some(parsed)
}

fn positive_literal(value: &Value) -> bool {
    match value {
        Value::Number(_) | Value::String(_) => literal_number(value).is_none_or(|value| value > 0.0),
        _ => false,
    }
}

fn ordered_literal_range(object: &Map<String, Value>, low: &str, high: &str) -> bool {
    match (object.get(low).and_then(literal_number), object.get(high).and_then(literal_number)) {
        (Some(low), Some(high)) => low < high,
        _ => true,
    }
}

fn validate_shape_3d(id: &str, kind: &str, object: &Map<String, Value>) -> Result<(), ToolError> {
    let ok = match kind {
        "point3d" | "vector3d" => ["x", "y", "z"].iter().all(|key| expr3d(object, key)),
        "segment3d" => str3d(object, "from") && str3d(object, "to")
            && object.get("from").and_then(Value::as_str).map(str::trim)
                != object.get("to").and_then(Value::as_str).map(str::trim),
        "slider3d" => {
            let name_ok = object.get("name").and_then(Value::as_str).map(str::trim).is_some_and(slider_name_is_valid);
            let vals = (number3d(object, "min"), number3d(object, "max"), number3d(object, "step"), number3d(object, "value"));
            name_ok && matches!(vals, (Some(min), Some(max), Some(step), Some(value)) if max > min && step > 0.0 && value >= min && value <= max)
        }
        "polygon3d" => object.get("vertices").and_then(Value::as_array).is_some_and(|vertices| {
            vertices.len() >= 3
                && vertices.iter().all(|v| v.as_str().is_some_and(|s| !s.trim().is_empty()))
                && vertices.iter().filter_map(Value::as_str).map(str::trim).collect::<HashSet<_>>().len() == vertices.len()
        }),
        "box3d" => ["x", "y", "z", "width", "depth", "height"].iter().all(|key| expr3d(object, key))
            && ["width", "depth", "height"].iter().all(|key| object.get(*key).is_none_or(positive_literal)),
        "sphere3d" => str3d(object, "center") && expr3d(object, "radius")
            && object.get("radius").is_none_or(positive_literal),
        "cylinder3d" | "cone3d" => str3d(object, "center") && expr3d(object, "radius") && expr3d(object, "height")
            && object.get("radius").is_none_or(positive_literal) && object.get("height").is_none_or(positive_literal),
        "surface3d" => str3d(object, "expr")
            && ["xMin", "xMax", "yMin", "yMax"].iter().all(|key| expr3d(object, key))
            && ordered_literal_range(object, "xMin", "xMax")
            && ordered_literal_range(object, "yMin", "yMax"),
        _ => true,
    };
    if ok {
        return Ok(());
    }
    let example = match kind {
        "point3d" => r#"{"id":"A","kind":"point3d","x":1,"y":2,"z":3}"#,
        "segment3d" => r#"{"id":"AB","kind":"segment3d","from":"A","to":"B"}"#,
        "vector3d" => r#"{"id":"v","kind":"vector3d","x":1,"y":0,"z":2}"#,
        "slider3d" => r#"{"id":"s-c","kind":"slider3d","name":"c","min":0,"max":2,"step":0.1,"value":1}"#,
        "polygon3d" => r#"{"id":"tri","kind":"polygon3d","vertices":["A","B","C"]}"#,
        "box3d" => r#"{"id":"box1","kind":"box3d","x":0,"y":0,"z":0,"width":2,"depth":2,"height":2}"#,
        "sphere3d" => r#"{"id":"S","kind":"sphere3d","center":"O","radius":2}"#,
        "cylinder3d" => r#"{"id":"C","kind":"cylinder3d","center":"O","radius":2,"height":3}"#,
        "cone3d" => r#"{"id":"K","kind":"cone3d","center":"O","radius":2,"height":3}"#,
        _ => r#"{"id":"surf1","kind":"surface3d","expr":"x^2-y^2","xMin":-3,"xMax":3,"yMin":-3,"yMax":3}"#,
    };
    Err(invalid_3d(id, kind, "缺少该 kind 必需的完整几何字段，或数值非法（滑块范围/正长度）", example))
}

fn refs_3d(object: &Value) -> Vec<String> {
    match object.get("kind").and_then(Value::as_str) {
        Some("segment3d") => ["from", "to"].iter().filter_map(|key| object.get(*key).and_then(Value::as_str).map(str::to_string)).collect(),
        Some("polygon3d") => object.get("vertices").and_then(Value::as_array).map(|vs| vs.iter().filter_map(Value::as_str).map(str::to_string).collect()).unwrap_or_default(),
        Some("sphere3d") | Some("cylinder3d") | Some("cone3d") => object.get("center").and_then(Value::as_str).map(|s| vec![s.to_string()]).unwrap_or_default(),
        _ => Vec::new(),
    }
}

fn validate_refs_3d(id: &str, kind: &str, object: &Map<String, Value>, available: &HashMap<String, String>) -> Result<(), ToolError> {
    for reference in refs_3d(&Value::Object(object.clone())) {
        match available.get(&reference) {
            Some(actual) if actual == "point3d" => {}
            Some(actual) => return Err(ToolError::InvalidArgs(format!(
                "INVALID_MATHBOARD3D_OBJECT: `{id}` (kind={kind}) 引用的 `{reference}` 是 {actual}，这里必须是 point3d；整批未写入。"
            ))),
            None => return Err(ToolError::InvalidArgs(format!(
                "INVALID_MATHBOARD3D_OBJECT: `{id}` (kind={kind}) 引用了不存在的对象 `{reference}`；整批未写入。引用必须指向已有对象或同一批新增对象。"
            ))),
        }
    }
    Ok(())
}

/// Slider names form one shared expression scope. Duplicate names would make
/// the later slider silently shadow the earlier one; reject before mutation.
pub(super) fn validate_unique_slider_names(
    existing: &[Value],
    incoming: &[Value],
    replace: bool,
    slider_kind: &str,
) -> Result<(), ToolError> {
    let incoming_ids: HashSet<&str> = incoming.iter().filter_map(|o| o.get("id").and_then(Value::as_str)).collect();
    let mut names: HashSet<String> = if replace {
        HashSet::new()
    } else {
        existing
            .iter()
            .filter(|o| o.get("kind").and_then(Value::as_str) == Some(slider_kind)
                && !incoming_ids.contains(o.get("id").and_then(Value::as_str).unwrap_or_default()))
            .filter_map(|o| o.get("name").and_then(Value::as_str).map(str::to_string))
            .collect()
    };
    for object in incoming {
        if object.get("kind").and_then(Value::as_str) == Some(slider_kind) {
            let name = object.get("name").and_then(Value::as_str).unwrap_or_default().to_string();
            if !names.insert(name.clone()) {
                return Err(ToolError::InvalidArgs(format!(
                    "INVALID_MATHBOARD_OBJECT: slider 的变量名 `{name}` 与另一个 slider 重名；整批未写入。"
                )));
            }
        }
    }
    Ok(())
}

fn write_board_back(doc: &mut CanvasDocument, archived: Option<usize>, board: Value) {
    if let Some(index) = archived {
        if let Some(snapshot) = doc.stage_files.as_mut().and_then(|files| files.get_mut(index)) {
            snapshot.math_board = Some(board);
            snapshot.updated_at = Utc::now().to_rfc3339();
        }
    } else {
        doc.math_board = Some(board);
    }
    doc.revision += 1;
    doc.sync_active_session_stage();
}

fn load_board(doc: &CanvasDocument, file_id: Option<&str>, archived: Option<usize>) -> Value {
    if let Some(index) = archived {
        doc.stage_files.as_ref().and_then(|f| f.get(index)).and_then(|s| s.math_board.clone()).unwrap_or_else(new_math_board)
    } else {
        let _ = file_id;
        doc.math_board.clone().unwrap_or_else(new_math_board)
    }
}

pub(super) async fn mathboard3d_upsert(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let Some(action) = args.as_object() else {
        return Err(ToolError::InvalidArgs("mathboard3d_upsert 参数必须是对象".into()));
    };
    if action.contains_key("view") || action.contains_key("camera") {
        return Err(ToolError::InvalidArgs(
            "VIEW_READ_ONLY_3D: view / 相机 / 缩放属于视图层，AI 只能编辑 objects/title，不能写入或覆盖视口。".into(),
        ));
    }
    if let Some(unknown) = action.keys().find(|key| !matches!(key.as_str(), "objects" | "replace" | "title" | "fileId")) {
        return Err(ToolError::InvalidArgs(format!(
            "UNSUPPORTED_MATHBOARD3D_ACTION_FIELD: `{unknown}` 不支持；仅接受 objects、replace、title、fileId。view/相机只读。"
        )));
    }
    let objects_raw = args.get("objects").ok_or_else(|| ToolError::InvalidArgs("缺少 `objects` 数组；用法：mathboard3d_upsert({\"objects\":[{\"id\":\"A\",\"kind\":\"point3d\",\"x\":1,\"y\":2,\"z\":3}]})".into()))?;
    let incoming_raw = objects_raw.as_array().ok_or_else(|| ToolError::InvalidArgs("`objects` 必须是 JSON 数组（每个元素是一个完整的3D对象）".into()))?;
    let replace = match args.get("replace") {
        None | Some(Value::Null) => false,
        Some(Value::Bool(value)) => *value,
        Some(_) => return Err(ToolError::InvalidArgs("`replace` 必须是布尔值 true/false".into())),
    };
    if incoming_raw.len() > MAX_OBJECTS_PER_CALL {
        return Err(ToolError::InvalidArgs(format!("单次最多 {MAX_OBJECTS_PER_CALL} 个对象（本次 {} 个）。", incoming_raw.len())));
    }
    if !replace && incoming_raw.is_empty() {
        return Err(ToolError::InvalidArgs("`objects` 为空：增量 upsert 至少 1 个对象；清空请传 replace:true。".into()));
    }
    if let Some(title) = args.get("title") {
        if !title.is_string() && !title.is_null() {
            return Err(ToolError::InvalidArgs("`title` 必须是字符串或 null".into()));
        }
    }
    let file_id = read_file_id(args)?;
    let mut doc = ctx.document.write().await;
    if file_id.is_none() {
        require_active_math_stage(&doc, "mathboard3d_upsert")?;
    }
    let archived = file_id.as_deref().map(|id| archived_index(&doc, id)).transpose()?;
    let mut board = load_board(&doc, file_id.as_deref(), archived);
    board_must_be_dimension(&board, "3d", "mathboard3d_upsert", file_id.as_deref())?;
    if !board.is_object() { board = new_board_for_dimension("3d", "3D 数学画板"); }
    let map = board.as_object_mut().expect("board is object");
    let existing_objects = ensure_3d_scene(map).get("objects").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut incoming: Vec<Value> = Vec::with_capacity(incoming_raw.len());
    let mut seen_ids: HashSet<String> = HashSet::new();
    for (idx, raw) in incoming_raw.iter().enumerate() {
        let object = raw.as_object().ok_or_else(|| ToolError::InvalidArgs(format!("`objects[{idx}]` 必须是对象")))?;
        let id = object.get("id").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).ok_or_else(|| ToolError::InvalidArgs(format!("`objects[{idx}]` 缺少非空字符串 `id`")))?;
        if !seen_ids.insert(id.to_string()) {
            return Err(ToolError::InvalidArgs(format!("`objects` 中 id `{id}` 重复；每个 id 每批只能一次")));
        }
        if object.get("kind").is_none() && !replace && object.contains_key("color") && object.keys().all(|key| matches!(key.as_str(), "id" | "color")) {
            if let Some(mut existing) = existing_objects.iter().find(|existing| existing.get("id").and_then(Value::as_str) == Some(id)).and_then(Value::as_object).cloned() {
                if let Some(color) = object.get("color") {
                    if color.is_null() { existing.remove("color"); }
                    else if let Some(value) = color.as_str().filter(|color| MATHBOARD_COLORS.contains(color)) { existing.insert("color".into(), Value::String(value.to_string())); }
                    else { return Err(invalid_color(id, color)); }
                }
                incoming.push(Value::Object(existing));
                continue;
            }
        }
        let kind = object.get("kind").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).ok_or_else(|| ToolError::InvalidArgs(format!("对象 `{id}` 缺少字符串 `kind`；整对象更新必须给完整字段，仅改颜色可传 {{\"id\":\"{id}\",\"color\":\"error\"}}")))?;
        if !KINDS_3D.contains(&kind) {
            return Err(ToolError::InvalidArgs(format!("对象 `{id}` 的 kind `{kind}` 不支持；可用：{}", KINDS_3D.join(" / "))));
        }
        let mut normalized = object.clone();
        normalized.insert("id".into(), Value::String(id.to_string()));
        normalized.insert("kind".into(), Value::String(kind.to_string()));
        normalize_object_color(id, &mut normalized)?;
        incoming.push(Value::Object(normalized));
    }
    let mut available: HashMap<String, String> = HashMap::new();
    if !replace {
        for existing in &existing_objects {
            if let Some(id) = existing.get("id").and_then(Value::as_str) {
                available.insert(id.to_string(), existing.get("kind").and_then(Value::as_str).unwrap_or("unknown").to_string());
            }
        }
    }
    for object in &incoming {
        if let (Some(id), Some(kind)) = (object.get("id").and_then(Value::as_str), object.get("kind").and_then(Value::as_str)) {
            available.insert(id.to_string(), kind.to_string());
        }
    }
    for object in &incoming {
        let id = object.get("id").and_then(Value::as_str).unwrap_or_default();
        let kind = object.get("kind").and_then(Value::as_str).unwrap_or_default();
        let fields = object.as_object().expect("normalized object");
        validate_shape_3d(id, kind, fields)?;
        validate_refs_3d(id, kind, fields, &available)?;
    }
    if !replace {
        // Changing an existing object's kind can invalidate references held by
        // OTHER untouched objects. Re-check the complete post-update graph
        // against the final id→kind map before committing anything.
        for existing in &existing_objects {
            let Some(id) = existing.get("id").and_then(Value::as_str) else { continue };
            if incoming.iter().any(|item| item.get("id").and_then(Value::as_str) == Some(id)) { continue; }
            let kind = existing.get("kind").and_then(Value::as_str).unwrap_or_default();
            let fields = existing.as_object().expect("existing object");
            validate_refs_3d(id, kind, fields, &available)?;
        }
    }
    // Slider names share one expression scope. Reject duplicate active names
    // rather than silently letting the last value shadow another parameter.
    validate_unique_slider_names(&existing_objects, &incoming, replace, "slider3d")?;
    let map = board.as_object_mut().expect("board is object");
    match args.get("title") {
        Some(Value::String(title)) if !title.trim().is_empty() => { map.insert("title".into(), Value::String(title.trim().to_string())); }
        Some(Value::Null) => { map.remove("title"); }
        _ => {}
    }
    let objects = ensure_3d_scene(map).get_mut("objects").and_then(Value::as_array_mut).expect("scene objects array");
    let mut added = 0usize;
    let mut updated = 0usize;
    if replace { *objects = incoming.clone(); }
    else {
        for object in &incoming {
            let id = object.get("id").and_then(Value::as_str).unwrap_or_default();
            if let Some(existing) = objects.iter_mut().find(|existing| existing.get("id").and_then(Value::as_str) == Some(id)) {
                let mut replacement = object.clone();
                // labelOffset is a user drag preference, not model geometry.
                // Incremental whole-object upserts preserve it when omitted;
                // explicit null/[0,0] or replace:true still resets it.
                if replacement.get("labelOffset").is_none() {
                    if let Some(previous) = existing.get("labelOffset") {
                        replacement.as_object_mut().expect("incoming object").insert("labelOffset".into(), previous.clone());
                    }
                }
                *existing = replacement;
                updated += 1;
            } else { objects.push(object.clone()); added += 1; }
        }
    }
    let total = objects.len();
    let focus_target_id = incoming.last().and_then(|o| o.get("id").and_then(Value::as_str)).map(str::to_string)
        .or_else(|| objects.first().and_then(|o| o.get("id").and_then(Value::as_str)).map(str::to_string));
    let all_desc = describe_3d(objects, 48);
    let content = match (replace, &file_id) {
        (true, Some(id)) => format!("已整体替换后台 3D 数学画板 `{id}`：现为该批 {} 个对象，当前共 {total} 个对象：{all_desc}。当前 Canvas 未被切换；完成后调用 `canvas_insert_math_image(fileId=\"{id}\")` 把只读 3D 图插入画布。", incoming.len()),
        (true, None) => format!("已整体替换 3D 数学画板：现为该批 {} 个对象，当前共 {total} 个对象：{all_desc}。{NEXT_STEP_HINT_3D}", incoming.len()),
        (false, Some(id)) => format!("已更新后台 3D 数学画板 `{id}`：新增 {added} 个、更新 {updated} 个对象，当前共 {total} 个对象：{all_desc}。当前 Canvas 未被切换；完成后调用 `canvas_insert_math_image(fileId=\"{id}\")` 把只读 3D 图插入画布。"),
        (false, None) => format!("已更新 3D 数学画板：新增 {added} 个、更新 {updated} 个对象（本批 {} 个），当前共 {total} 个对象：{all_desc}。{NEXT_STEP_HINT_3D}", incoming.len()),
    };
    write_board_back(&mut doc, archived, board);
    let snapshot_doc = doc.clone();
    drop(doc);
    Ok(DispatchOutput::step(content, Some(StudyUiEffect::CanvasMutated { document: snapshot_doc, focus_target_id })))
}

fn describe_3d(objects: &[Value], max_items: usize) -> String {
    let mut parts: Vec<String> = objects.iter().take(max_items).map(|o| {
        let id = o.get("id").and_then(Value::as_str).unwrap_or("?");
        let kind = o.get("kind").and_then(Value::as_str).unwrap_or("?");
        format!("{id}({kind})")
    }).collect();
    if objects.len() > max_items { parts.push(format!("… 另有 {} 个", objects.len() - max_items)); }
    parts.join(", ")
}

pub(super) async fn mathboard3d_remove(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let ids = args.get("ids").and_then(Value::as_array).ok_or_else(|| ToolError::InvalidArgs("缺少 `ids` 字符串数组".into()))?;
    if ids.is_empty() || ids.len() > MAX_REMOVE_IDS_PER_CALL {
        return Err(ToolError::InvalidArgs(format!("`ids` 须包含 1~{MAX_REMOVE_IDS_PER_CALL} 个对象 id")));
    }
    let mut requested: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for raw in ids {
        let id = raw.as_str().map(str::trim).filter(|s| !s.is_empty()).ok_or_else(|| ToolError::InvalidArgs("`ids` 每项必须是非空字符串".into()))?;
        if seen.insert(id.to_string()) { requested.push(id.to_string()); }
    }
    let file_id = read_file_id(args)?;
    let mut doc = ctx.document.write().await;
    if file_id.is_none() { require_active_math_stage(&doc, "mathboard3d_remove")?; }
    let archived = file_id.as_deref().map(|id| archived_index(&doc, id)).transpose()?;
    let mut board = load_board(&doc, file_id.as_deref(), archived);
    board_must_be_dimension(&board, "3d", "mathboard3d_remove", file_id.as_deref())?;
    if !board.is_object() { board = new_board_for_dimension("3d", "3D 数学画板"); }
    let map = board.as_object_mut().expect("board is object");
    let existing = ensure_3d_scene(map).get("objects").and_then(Value::as_array).cloned().unwrap_or_default();
    let existing_ids: HashSet<&str> = existing.iter().filter_map(|o| o.get("id").and_then(Value::as_str)).collect();
    let mut removed_ids: HashSet<String> = requested.iter().filter(|id| existing_ids.contains(id.as_str())).cloned().collect();
    if removed_ids.is_empty() {
        return Ok(DispatchOutput::step(format!("未找到要删除的对象：{}。当前对象：{}。请先 mathboard3d_read 确认 id。", requested.join("、"), describe_3d(&existing, 48)), None));
    }
    let mut auto_removed: Vec<String> = Vec::new();
    loop {
        let mut changed = false;
        for object in &existing {
            let Some(id) = object.get("id").and_then(Value::as_str) else { continue };
            if removed_ids.contains(id) { continue; }
            if refs_3d(object).iter().any(|reference| removed_ids.contains(reference)) {
                removed_ids.insert(id.to_string());
                auto_removed.push(id.to_string());
                changed = true;
            }
        }
        if !changed { break; }
    }
    let objects = ensure_3d_scene(map).get_mut("objects").and_then(Value::as_array_mut).expect("scene objects array");
    objects.retain(|o| !o.get("id").and_then(Value::as_str).is_some_and(|id| removed_ids.contains(id)));
    let remaining = objects.len();
    let focus_target_id = objects.first().and_then(|o| o.get("id").and_then(Value::as_str)).map(str::to_string);
    let mut content = format!("已从 3D 数学画板删除 {} 个对象（请求命中：{}）。", removed_ids.len(), requested.iter().filter(|id| existing_ids.contains(id.as_str())).cloned().collect::<Vec<_>>().join(", "));
    if !auto_removed.is_empty() { content.push_str(&format!("为保持引用完整，已自动连带删除 {} 个依赖对象：{}。", auto_removed.len(), auto_removed.join(", "))); }
    content.push_str(&format!("当前剩余 {remaining} 个对象：{}。{}", if remaining == 0 { "（空）".into() } else { describe_3d(objects, 48) }, if let Some(id) = &file_id { format!("继续用 mathboard3d_upsert(fileId=\"{id}\") 绘制后插入画布。") } else { NEXT_STEP_HINT_3D.into() }));
    write_board_back(&mut doc, archived, board);
    let snapshot_doc = doc.clone();
    drop(doc);
    Ok(DispatchOutput::step(content, Some(StudyUiEffect::CanvasMutated { document: snapshot_doc, focus_target_id })))
}

// ---------------------------------------------------------------------------
// 2D background-file variants. The active 2D path remains in dispatch_mathboard;
// these only run when a Canvas session addresses an archived math file.
// ---------------------------------------------------------------------------

pub(super) async fn read_2d_archived(
    file_id: &str,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let doc = ctx.document.read().await;
    let (board, _) = scene_root(&doc, Some(file_id))?;
    board_must_be_dimension(board, "2d", "mathboard_read", Some(file_id))?;
    let map = board.as_object().expect("board object");
    let objects = map.get("objects").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut summary = Map::new();
    summary.insert("version".into(), json!(1));
    if let Some(title) = map.get("title") { summary.insert("title".into(), title.clone()); }
    if let Some(viewport) = map.get("viewport") { summary.insert("viewport".into(), viewport.clone()); }
    summary.insert("objectCount".into(), json!(objects.len()));
    summary.insert("objects".into(), Value::Array(objects.iter().map(|o| o.clone()).collect()));
    let payload = json!({
        "mathBoard": Value::Object(summary),
        "objectCount": objects.len(),
        "activeDimension": "2d",
        "fileId": file_id,
        "guidance": "以上是当前 Canvas 会话后台 2D 数学画板（只读）。该文件未切换为活动舞台。用 mathboard_upsert / mathboard_remove 时必须带同一 fileId（整对象字段必须完整，仅 {id,color} 为颜色补丁），画完调用 canvas_insert_math_image(fileId=...) 插入。",
    });
    Ok(DispatchOutput::step(payload.to_string(), None))
}

fn planar_target(doc: &CanvasDocument, file_id: Option<&str>, dimension: &str, action: &str) -> Result<(Value, Option<usize>), ToolError> {
    let prefix = if dimension == "complex" { "mathboard_complex" } else { "mathboard" };
    let tool = format!("{prefix}_{action}");
    if file_id.is_none() { require_active_math_stage(doc, &tool)?; }
    let (board, index) = scene_root(doc, file_id)?;
    board_must_be_dimension(board, dimension, &tool, file_id)?;
    Ok((board.clone(), index))
}

fn plane_fields<'a>(board: &'a mut Value, dimension: &str) -> Result<&'a mut Map<String,Value>,ToolError> {
    let root = board.as_object_mut().ok_or_else(|| ToolError::InvalidArgs("画板数据无效".into()))?;
    if dimension == "complex" {
        return root.entry("complexPlane").or_insert_with(new_math_board).as_object_mut()
            .ok_or_else(|| ToolError::InvalidArgs("复平面数据无效".into()));
    }
    Ok(root)
}

pub(super) async fn mathboard_complex_read(args: &Value, ctx: &StudyToolContext) -> Result<DispatchOutput,ToolError> {
    let file_id = read_file_id(args)?;
    let doc = ctx.document.read().await;
    let (board, _) = planar_target(&doc, file_id.as_deref(), "complex", "read")?;
    let plane = &board["complexPlane"];
    Ok(DispatchOutput::step(json!({
        "mathBoard": plane, "activeDimension":"complex", "fileId":file_id,
        "objectCount":plane["objects"].as_array().map_or(0, Vec::len),
        "guidance":"x 是实部，y 是虚部。可用 mathboard_complex_upsert 和 mathboard_complex_remove，视口只读。"
    }).to_string(), None))
}

pub(super) async fn mathboard_complex_upsert(args: &Value, ctx: &StudyToolContext) -> Result<DispatchOutput, ToolError> {
    let file_id = read_file_id(args)?;
    let fields = args.as_object().ok_or_else(|| ToolError::InvalidArgs("参数必须是对象".into()))?;
    if fields.keys().any(|k| !matches!(k.as_str(), "objects" | "replace" | "fileId")) {
        return Err(ToolError::InvalidArgs("VIEWPORT_READ_ONLY: 复平面仅接受 objects、replace、fileId".into()));
    }
    let objects = args["objects"].as_array().ok_or_else(|| ToolError::InvalidArgs("缺少 objects 数组".into()))?;
    if objects.len() > MAX_OBJECTS_PER_CALL || objects.is_empty() && args["replace"] != true {
        return Err(ToolError::InvalidArgs("需提供 1 至 200 个几何对象，清空使用 replace:true".into()));
    }
    upsert_plane(file_id.as_deref(), "complex", args, ctx).await
}

pub(super) async fn mathboard_complex_remove(args: &Value, ctx: &StudyToolContext) -> Result<DispatchOutput, ToolError> {
    let file_id = read_file_id(args)?;
    let ids = args["ids"].as_array().ok_or_else(|| ToolError::InvalidArgs("缺少 ids 数组".into()))?;
    if ids.is_empty() || ids.len() > MAX_REMOVE_IDS_PER_CALL ||
        ids.iter().any(|id| id.as_str().is_none_or(|s| s.trim().is_empty())) {
        return Err(ToolError::InvalidArgs("ids 必须为 1 至 200 个非空字符串".into()));
    }
    remove_plane(file_id.as_deref(), "complex", args, ctx).await
}

pub(super) async fn upsert_2d_archived(file_id: &str, args: &Value, ctx: &StudyToolContext) -> Result<DispatchOutput,ToolError> {
    upsert_plane(Some(file_id), "2d", args, ctx).await
}
pub(super) async fn remove_2d_archived(file_id: &str, args: &Value, ctx: &StudyToolContext) -> Result<DispatchOutput,ToolError> {
    remove_plane(Some(file_id), "2d", args, ctx).await
}

async fn upsert_plane(
    file_id: Option<&str>,
    dimension: &str,
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let incoming_raw = args.get("objects").and_then(Value::as_array).expect("outer parser validated array");
    let replace = args.get("replace").and_then(Value::as_bool).unwrap_or(false);
    let mut doc = ctx.document.write().await;
    let (mut board, archived) = planar_target(&doc, file_id, dimension, "upsert")?;
    let label = file_id.map_or_else(|| "当前复平面".to_owned(), |id| format!("后台 {dimension} 数学画板 {id}"));
    let hint = file_id.map_or_else(|| "用 stage_point_and_say 讲解，随后 commit_step。".to_owned(),
        |id| format!("当前 Canvas 未切换。完成后调用 canvas_insert_math_image(fileId=\"{id}\")。"));
    let map = plane_fields(&mut board, dimension)?;
    let existing_objects = map.get("objects").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut incoming: Vec<Value> = Vec::new();
    let mut seen_ids: HashSet<String> = HashSet::new();
    for (idx, raw) in incoming_raw.iter().enumerate() {
        let object = raw.as_object().ok_or_else(|| ToolError::InvalidArgs(format!("`objects[{idx}]` 必须是对象")))?;
        let id = object.get("id").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).ok_or_else(|| ToolError::InvalidArgs(format!("`objects[{idx}]` 缺少字符串 id")))?;
        if !seen_ids.insert(id.to_string()) { return Err(ToolError::InvalidArgs(format!("`objects` 中 id `{id}` 重复"))); }
        if object.get("kind").is_none() && !replace && object.contains_key("color") && object.keys().all(|k| matches!(k.as_str(), "id" | "color")) {
            if let Some(mut existing) = existing_objects.iter().find(|o| o.get("id").and_then(Value::as_str) == Some(id)).and_then(Value::as_object).cloned() {
                if let Some(color) = object.get("color") {
                    if color.is_null() { existing.remove("color"); }
                    else if let Some(c) = color.as_str().filter(|c| MATHBOARD_COLORS.contains(c)) { existing.insert("color".into(), Value::String(c.to_string())); }
                    else { return Err(invalid_color(id, color)); }
                }
                incoming.push(Value::Object(existing));
                continue;
            }
        }
        let kind = object.get("kind").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).ok_or_else(|| ToolError::InvalidArgs(format!("对象 `{id}` 缺少 kind")))?;
        if !["point", "segment", "line", "ray", "vector", "circle", "polygon", "function", "slider", "angle", "measure"].contains(&kind) {
            return Err(ToolError::InvalidArgs(format!("对象 `{id}` 的 kind `{kind}` 不受支持")));
        }
        let mut normalized = object.clone();
        normalized.insert("id".into(), Value::String(id.to_string()));
        normalized.insert("kind".into(), Value::String(kind.to_string()));
        normalize_object_color(id, &mut normalized)?;
        incoming.push(Value::Object(normalized));
    }
    let mut available: HashMap<String, String> = HashMap::new();
    if !replace {
        for existing in &existing_objects {
            if let Some(id) = existing.get("id").and_then(Value::as_str) { available.insert(id.to_string(), existing.get("kind").and_then(Value::as_str).unwrap_or("unknown").to_string()); }
        }
    }
    for object in &incoming {
        if let (Some(id), Some(kind)) = (object.get("id").and_then(Value::as_str), object.get("kind").and_then(Value::as_str)) { available.insert(id.to_string(), kind.to_string()); }
    }
    for object in &incoming {
        let id = object.get("id").and_then(Value::as_str).unwrap_or_default();
        let kind = object.get("kind").and_then(Value::as_str).unwrap_or_default();
        let fields = object.as_object().expect("normalized object");
        validate_mathboard_shape(id, kind, fields)?;
        validate_mathboard_references(id, kind, fields, &available)?;
    }
    validate_unique_slider_names(&existing_objects, &incoming, replace, "slider")?;
    if !replace {
        for existing in &existing_objects {
            let Some(id) = existing.get("id").and_then(Value::as_str) else { continue };
            if incoming.iter().any(|item| item.get("id").and_then(Value::as_str) == Some(id)) { continue; }
            let kind = existing.get("kind").and_then(Value::as_str).unwrap_or_default();
            let fields = existing.as_object().ok_or_else(|| ToolError::InvalidArgs("对象格式无效".into()))?;
            validate_mathboard_references(id, kind, fields, &available)?;
        }
    }
    let map = plane_fields(&mut board, dimension)?;
    match args.get("title") {
        Some(Value::String(title)) if !title.trim().is_empty() => { map.insert("title".into(), Value::String(title.trim().to_string())); }
        Some(Value::Null) => { map.remove("title"); }
        _ => {}
    }
    let objects = map.get_mut("objects").and_then(Value::as_array_mut).ok_or_else(|| ToolError::InvalidArgs("对象列表无效".into()))?;
    let mut added = 0usize;
    let mut updated = 0usize;
    if replace { *objects = incoming.clone(); added = incoming.len(); }
    else {
        for object in &incoming {
            let id = object.get("id").and_then(Value::as_str).unwrap_or_default();
            if let Some(existing) = objects.iter_mut().find(|o| o.get("id").and_then(Value::as_str) == Some(id)) {
                let mut replacement = object.clone();
                if replacement.get("labelOffset").is_none() {
                    if let Some(previous) = existing.get("labelOffset") {
                        replacement.as_object_mut().expect("incoming object").insert("labelOffset".into(), previous.clone());
                    }
                }
                *existing = replacement;
                updated += 1;
            }
            else { objects.push(object.clone()); added += 1; }
        }
    }
    let total = objects.len();
    let desc = describe_objects(objects, 48);
    let focus_target_id = incoming.last().and_then(|o| o.get("id").and_then(Value::as_str)).map(str::to_string);
    let content = format!("已更新{label}：新增 {added} 个、更新 {updated} 个对象，当前共 {total} 个对象：{desc}。{hint}");
    write_board_back(&mut doc, archived, board);
    let snapshot_doc = doc.clone();
    drop(doc);
    Ok(DispatchOutput::step(content, Some(StudyUiEffect::CanvasMutated { document: snapshot_doc, focus_target_id })))
}

async fn remove_plane(
    file_id: Option<&str>,
    dimension: &str,
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let ids = args.get("ids").and_then(Value::as_array).expect("outer parser validated ids");
    let requested: Vec<String> = ids.iter().filter_map(Value::as_str).map(|s| s.trim().to_string()).collect();
    let mut doc = ctx.document.write().await;
    let (mut board, archived) = planar_target(&doc, file_id, dimension, "remove")?;
    let label = file_id.map_or_else(|| "当前复平面".to_owned(), |id| format!("后台 {dimension} 数学画板 {id}"));
    let hint = file_id.map_or_else(|| "用 stage_point_and_say 讲解，随后 commit_step。".to_owned(),
        |id| format!("当前 Canvas 未切换。完成后调用 canvas_insert_math_image(fileId=\"{id}\")。"));
    let map = plane_fields(&mut board, dimension)?;
    let existing = map.get("objects").and_then(Value::as_array).cloned().unwrap_or_default();
    let existing_ids: HashSet<&str> = existing.iter().filter_map(|o| o.get("id").and_then(Value::as_str)).collect();
    let mut removed_ids: HashSet<String> = requested.iter().filter(|id| existing_ids.contains(id.as_str())).cloned().collect();
    if removed_ids.is_empty() {
        return Ok(DispatchOutput::step(format!("未找到要删除的对象：{}。当前对象：{}。", requested.join("、"), describe_objects(&existing, 48)), None));
    }
    let mut auto_removed: Vec<String> = Vec::new();
    loop {
        let mut changed = false;
        for object in &existing {
            let Some(id) = object.get("id").and_then(Value::as_str) else { continue };
            if removed_ids.contains(id) { continue; }
            // 2D reference collection is recursive for point construct fields;
            // the active helper is private, so collect the known reference keys here.
            let mut refs: Vec<String> = Vec::new();
            if let Some(fields) = object.as_object() {
                for key in ["from", "to", "center", "through", "a", "b", "vertex", "polygon"] {
                    if let Some(value) = fields.get(key).and_then(Value::as_str).filter(|s| !s.is_empty()) { refs.push(value.to_string()); }
                }
                if let Some(vertices) = fields.get("vertices").and_then(Value::as_array) { refs.extend(vertices.iter().filter_map(Value::as_str).map(str::to_string)); }
                if let Some(construct) = fields.get("construct").and_then(Value::as_object) { refs.extend(construct.iter().filter(|(key, _)| key.as_str() != "type").filter_map(|(_, value)| value.as_str().map(str::to_string))); }
            }
            if refs.iter().any(|reference| removed_ids.contains(reference)) { removed_ids.insert(id.to_string()); auto_removed.push(id.to_string()); changed = true; }
        }
        if !changed { break; }
    }
    let objects = map.get_mut("objects").and_then(Value::as_array_mut).ok_or_else(|| ToolError::InvalidArgs("对象列表无效".into()))?;
    objects.retain(|o| !o.get("id").and_then(Value::as_str).is_some_and(|id| removed_ids.contains(id)));
    let remaining = objects.len();
    let focus_target_id = objects.first().and_then(|o| o.get("id").and_then(Value::as_str)).map(str::to_string);
    let mut content = format!("已从{label} 删除 {} 个对象。", removed_ids.len());
    if !auto_removed.is_empty() { content.push_str(&format!("自动连带删除依赖对象：{}。", auto_removed.join(", "))); }
    content.push_str(&format!("当前剩余 {remaining} 个对象：{}。{hint}", if remaining == 0 { "（空）".into() } else { describe_objects(objects, 48) }));
    write_board_back(&mut doc, archived, board);
    let snapshot_doc = doc.clone();
    drop(doc);
    Ok(DispatchOutput::step(content, Some(StudyUiEffect::CanvasMutated { document: snapshot_doc, focus_target_id })))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{test_ctx, ToolEngine};
    use kernel_vault::StudySession;

    async fn activate(ctx: &StudyToolContext, id: &str, stage: StageKind, mode: kernel_vault::TeachingMode) {
        let mut doc = ctx.document.write().await;
        doc.active_session_id = Some(id.to_string());
        doc.sessions.push(StudySession {
            id: id.to_string(),
            title: "beta2 测试课堂".into(),
            teaching_mode: mode,
            active_stage: stage,
            messages: Vec::new(),
            stage_data: None,
            view_state: None,
            updated_at: Utc::now(),
        });
    }

    async fn call(
        engine: &ToolEngine,
        ctx: &StudyToolContext,
        id: &str,
        name: &str,
        args: &str,
        mode: kernel_vault::TeachingMode,
    ) -> crate::ToolOutcome {
        engine.execute_one_allowed(id, name, args, ctx, mode).await
    }

    #[tokio::test]
    async fn ai_switches_2d_and_3d_without_losing_either_scene_and_rejects_incomplete_3d() {
        let tmp = std::env::temp_dir().join(format!("jj_math3d_switch_{}", Uuid::new_v4()));
        let ctx = test_ctx(&tmp, false);
        let engine = ToolEngine::default();
        let mode = kernel_vault::TeachingMode::MathStep;
        activate(&ctx, "sess-3d-switch", StageKind::Math, mode).await;
        let seed = call(&engine, &ctx, "m3d-seed2d", "mathboard_upsert",
            r#"{"objects":[{"id":"P","kind":"point","x":2,"y":1,"label":"P"}]}"#, mode).await;
        assert!(!seed.is_error, "{}", seed.content);
        let switched = call(&engine, &ctx, "m3d-enter", "mathboard_set_dimension", r#"{"mode":"3d"}"#, mode).await;
        assert!(!switched.is_error, "{}", switched.content);
        assert!(switched.ui_effect.is_some());
        {
            let doc = ctx.document.read().await;
            let board = doc.math_board.as_ref().unwrap();
            assert_eq!(board["mode"], "3d");
            assert_eq!(board["objects"].as_array().unwrap().len(), 1);
            assert_eq!(board["scene3d"]["objects"].as_array().unwrap().len(), 0);
        }
        let read0 = call(&engine, &ctx, "m3d-read0", "mathboard3d_read", r#"{}"#, mode).await;
        assert!(!read0.is_error && read0.content.contains("mathBoard3d") && read0.content.contains("objectCount\":0"), "{}", read0.content);
        let good = call(&engine, &ctx, "m3d-seed3d", "mathboard3d_upsert",
            r#"{"objects":[{"id":"O","kind":"point3d","x":0,"y":0,"z":0},{"id":"K","kind":"slider3d","name":"k","min":0,"max":2,"step":0.1,"value":1},{"id":"S","kind":"sphere3d","center":"O","radius":"2*k"},{"id":"F","kind":"surface3d","expr":"x^2-y^2","xMin":-2,"xMax":2,"yMin":-2,"yMax":2,"resolution":24,"wireframe":true}]}"#, mode).await;
        assert!(!good.is_error, "{}", good.content);
        let before = ctx.document.read().await.clone();
        for (tag, args, expected) in [
            ("sphere-no-center", r#"{"objects":[{"id":"bad","kind":"sphere3d","radius":2}]}"#, "INVALID_MATHBOARD3D_OBJECT"),
            ("surface-no-range", r#"{"objects":[{"id":"bad","kind":"surface3d","expr":"x^2+y^2"}]}"#, "INVALID_MATHBOARD3D_OBJECT"),
            ("dangling", r#"{"objects":[{"id":"bad","kind":"sphere3d","center":"missing","radius":2}]}"#, "不存在"),
            ("wrong-ref-kind", r#"{"objects":[{"id":"bad","kind":"sphere3d","center":"K","radius":2}]}"#, "point3d"),
            ("slider-name-duplicate", r#"{"objects":[{"id":"K2","kind":"slider3d","name":"k","min":0,"max":1,"step":0.1,"value":0.5}]}"#, "重名"),
        ] {
            let rejected = call(&engine, &ctx, tag, "mathboard3d_upsert", args, mode).await;
            assert!(rejected.is_error && rejected.content.contains(expected), "{tag}: {}", rejected.content);
            assert!(rejected.ui_effect.is_none());
        }
        let after = ctx.document.read().await;
        assert_eq!(after.revision, before.revision);
        assert_eq!(after.math_board, before.math_board);
        drop(after);
        let removed = call(&engine, &ctx, "m3d-rm-point", "mathboard3d_remove", r#"{"ids":["O"]}"#, mode).await;
        assert!(!removed.is_error, "{}", removed.content);
        assert!(removed.content.contains("连带删除 1") && removed.content.contains('S'), "{}", removed.content);
        let preserved = ctx.document.read().await.math_board.clone().unwrap();
        assert!(preserved["scene3d"]["objects"].as_array().unwrap().iter().any(|o| o["id"] == "K"));
        assert!(preserved["scene3d"]["objects"].as_array().unwrap().iter().any(|o| o["id"] == "F"));
        assert!(preserved["scene3d"]["objects"].as_array().unwrap().iter().all(|o| o["id"] != "O" && o["id"] != "S"));
        let back2d = call(&engine, &ctx, "m3d-back2d", "mathboard_set_dimension", r#"{"mode":"2d"}"#, mode).await;
        assert!(!back2d.is_error, "{}", back2d.content);
        let wrong = call(&engine, &ctx, "m3d-wrong-dim", "mathboard3d_upsert",
            r#"{"objects":[{"id":"A","kind":"point3d","x":1,"y":0,"z":0}]}"#, mode).await;
        assert!(wrong.is_error && wrong.content.contains("MATHBOARD_DIMENSION_MISMATCH"), "{}", wrong.content);
        let read2d = call(&engine, &ctx, "m3d-read2d", "mathboard_read", r#"{}"#, mode).await;
        assert!(read2d.content.contains("\"activeDimension\":\"2d\"") && read2d.content.contains("\"id\":\"P\""), "{}", read2d.content);
        let back3d = call(&engine, &ctx, "m3d-back3d", "mathboard_set_dimension", r#"{"mode":"3d"}"#, mode).await;
        assert!(!back3d.is_error, "{}", back3d.content);
        let doc = ctx.document.read().await;
        assert_eq!(doc.math_board.as_ref().unwrap()["objects"][0]["id"], "P");
        assert!(doc.math_board.as_ref().unwrap()["scene3d"]["objects"].as_array().unwrap().iter().any(|o| o["id"] == "K"));
        drop(doc);
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn canvas_creates_math_background_draws_both_dimensions_then_inserts_without_switching_stage() {
        let tmp = std::env::temp_dir().join(format!("jj_math3d_canvas_{}", Uuid::new_v4()));
        let ctx = test_ctx(&tmp, false);
        let engine = ToolEngine::default();
        let mode = kernel_vault::TeachingMode::CanvasStep;
        activate(&ctx, "sess-canvas-bg", StageKind::Canvas, mode).await;
        let baseline_cards = ctx.document.read().await.cards.len();
        let created3d = call(&engine, &ctx, "bg-create3d", "mathboard_create_file", r#"{"title":"椭球截痕","dimension":"3d"}"#, mode).await;
        assert!(!created3d.is_error, "{}", created3d.content);
        let (id3d, name3d) = {
            let doc = ctx.document.read().await;
            let file = doc.stage_files.as_ref().unwrap().last().unwrap();
            assert_eq!(file.kind, StageKind::Math);
            assert!(file.math_board.as_ref().unwrap()["scene3d"]["objects"].as_array().unwrap().is_empty());
            assert_eq!(doc.math_board, None, "background creation must not touch the Canvas working mathBoard");
            assert_eq!(doc.cards.len(), baseline_cards);
            (file.id.clone(), file.file_name.clone())
        };
        assert!(id3d.starts_with("sf-mathbg-") && name3d == "椭球截痕.mathboard");
        let bad_bg = call(&engine, &ctx, "bg-bad3d", "mathboard3d_upsert",
            &format!(r#"{{"fileId":"{id3d}","objects":[{{"id":"S","kind":"sphere3d","radius":2}}]}}"#), mode).await;
        assert!(bad_bg.is_error && bad_bg.content.contains("INVALID_MATHBOARD3D_OBJECT"), "{}", bad_bg.content);
        assert_eq!(ctx.document.read().await.stage_files.as_ref().unwrap().last().unwrap().math_board.as_ref().unwrap()["scene3d"]["objects"].as_array().unwrap().len(), 0);
        let draw3d = call(&engine, &ctx, "bg-draw3d", "mathboard3d_upsert",
            &format!(r#"{{"fileId":"{id3d}","objects":[{{"id":"O","kind":"point3d","x":0,"y":0,"z":0}},{{"id":"sph","kind":"sphere3d","center":"O","radius":2}},{{"id":"surf","kind":"surface3d","expr":"2*cos(x)*sin(y)","xMin":-2,"xMax":2,"yMin":-2,"yMax":2}}]}}"#), mode).await;
        assert!(!draw3d.is_error, "{}", draw3d.content);
        assert!(draw3d.content.contains("canvas_insert_math_image"), "{}", draw3d.content);
        let read3d = call(&engine, &ctx, "bg-read3d", "mathboard3d_read", &format!(r#"{{"fileId":"{id3d}"}}"#), mode).await;
        assert!(read3d.content.contains("mathBoard3d") && read3d.content.contains("objectCount\":3"), "{}", read3d.content);
        let insert3d = call(&engine, &ctx, "bg-insert3d", "canvas_insert_math_image", &format!(r#"{{"fileId":"{id3d}"}}"#), mode).await;
        assert!(!insert3d.is_error && insert3d.content.contains("3D") && insert3d.content.contains("只存引用"), "{}", insert3d.content);
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.cards.len(), baseline_cards + 1);
            assert_eq!(doc.cards.last().unwrap().ref_doc_id.as_deref(), Some(name3d.as_str()));
            assert_eq!(doc.math_board, None);
            assert!(doc.stage_file_active_ids.as_ref().and_then(|ids| ids.get("math")).is_none());
            assert_eq!(doc.sessions[0].active_stage, StageKind::Canvas);
            assert!(doc.stage_files.as_ref().unwrap().last().unwrap().math_board.as_ref().unwrap()["scene3d"]["objects"].as_array().unwrap().len() == 3);
        }
        // Same background workflow for 2D through the original mathboard_* tools.
        let created2d = call(&engine, &ctx, "bg-create2d", "mathboard_create_file", r#"{"title":"抛物线","dimension":"2d"}"#, mode).await;
        assert!(!created2d.is_error, "{}", created2d.content);
        let id2d = ctx.document.read().await.stage_files.as_ref().unwrap().last().unwrap().id.clone();
        let draw2d = call(&engine, &ctx, "bg-draw2d", "mathboard_upsert",
            &format!(r#"{{"fileId":"{id2d}","objects":[{{"id":"P","kind":"point","x":0,"y":0}},{{"id":"f","kind":"function","expr":"x^2","xMin":-2,"xMax":2}}]}}"#), mode).await;
        assert!(!draw2d.is_error, "{}", draw2d.content);
        let read2d = call(&engine, &ctx, "bg-read2d", "mathboard_read", &format!(r#"{{"fileId":"{id2d}"}}"#), mode).await;
        assert!(read2d.content.contains("mathBoard") && read2d.content.contains("objectCount\":2"), "{}", read2d.content);
        let insert2d = call(&engine, &ctx, "bg-insert2d", "canvas_insert_math_image", &format!(r#"{{"fileId":"{id2d}"}}"#), mode).await;
        assert!(!insert2d.is_error && insert2d.content.contains("2D"), "{}", insert2d.content);
        let doc = ctx.document.read().await;
        assert_eq!(doc.cards.len(), baseline_cards + 2);
        assert_eq!(doc.math_board, None);
        assert!(doc.stage_files.as_ref().unwrap().last().unwrap().math_board.as_ref().unwrap()["objects"].as_array().unwrap().len() == 2);
        drop(doc);
        let missing = call(&engine, &ctx, "bg-missing", "mathboard3d_upsert",
            r#"{"fileId":"not-this-session","objects":[{"id":"A","kind":"point3d","x":1,"y":0,"z":0}]}"#, mode).await;
        assert!(missing.is_error && missing.content.contains("MATHBOARD_FILE_NOT_FOUND"), "{}", missing.content);
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn replacing_3d_board_reports_replacement_instead_of_zero_added_and_updated() {
        let tmp = std::env::temp_dir().join(format!("jj_math3d_replace_msg_{}", Uuid::new_v4()));
        let ctx = test_ctx(&tmp, false);
        let engine = ToolEngine::default();
        let mode = kernel_vault::TeachingMode::MathStep;
        activate(&ctx, "sess-3d-replace", StageKind::Math, mode).await;
        let switched = call(
            &engine, &ctx, "m3d-replace-switch", "mathboard_set_dimension", r#"{"mode":"3d"}"#, mode,
        ).await;
        assert!(!switched.is_error, "{}", switched.content);
        let seed = call(
            &engine, &ctx, "m3d-replace-seed", "mathboard3d_upsert",
            r#"{"objects":[{"id":"A","kind":"point3d","x":0,"y":0,"z":0},{"id":"B","kind":"point3d","x":1,"y":0,"z":0}]}"#,
            mode,
        ).await;
        assert!(!seed.is_error, "{}", seed.content);
        let replaced = call(
            &engine, &ctx, "m3d-replace", "mathboard3d_upsert",
            r#"{"replace":true,"objects":[{"id":"C","kind":"point3d","x":2,"y":0,"z":0}]}"#,
            mode,
        ).await;
        assert!(!replaced.is_error, "{}", replaced.content);
        assert!(replaced.content.contains("已整体替换"), "{}", replaced.content);
        assert!(replaced.content.contains("当前共 1 个对象"), "{}", replaced.content);
        assert!(!replaced.content.contains("新增 0") && !replaced.content.contains("更新 0"), "{}", replaced.content);
        let doc = ctx.document.read().await;
        let objects = doc.math_board.as_ref().unwrap()["scene3d"]["objects"].as_array().unwrap();
        assert_eq!(objects.len(), 1);
        assert_eq!(objects[0]["id"], "C");
        drop(doc);
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[test]
    fn dimension_tools_are_exposed_only_to_eligible_roles_and_schema_declares_3d_geometry() {
        let engine = ToolEngine::default();
        for name in ["mathboard_set_dimension", "mathboard3d_read", "mathboard3d_upsert", "mathboard3d_remove"] {
            assert!(engine.schemas_for_mode(kernel_vault::TeachingMode::MathStep).iter().any(|s| s.name == name), "missing MathStep {name}");
        }
        for name in ["mathboard_create_file", "mathboard3d_read", "mathboard3d_upsert", "mathboard3d_remove", "mathboard_upsert"] {
            assert!(engine.schemas_for_mode(kernel_vault::TeachingMode::CanvasStep).iter().any(|s| s.name == name), "missing CanvasStep {name}");
        }
        let schema = engine.schemas_for_mode(kernel_vault::TeachingMode::MathStep).into_iter().find(|s| s.name == "mathboard3d_upsert").unwrap();
        let params = schema.parameters.to_string();
        for token in ["point3d", "sphere3d", "surface3d", "radius", "center", "vertices", "expr", "xMin", "resolution", "\"fileId\""] {
            assert!(schema.description.contains(token) || params.contains(token), "3D schema missing {token}");
        }
        let canvas = engine.schemas_for_mode(kernel_vault::TeachingMode::CanvasStep).into_iter().find(|s| s.name == "canvas_insert_math_image").unwrap();
        assert!(canvas.description.contains("3D") && canvas.description.contains("后台"));
    }

    #[tokio::test]
    async fn complex_tools_are_dimension_scoped_and_canvas_can_insert_complex_files() {
        for canvas in [false, true] {
            let tmp = std::env::temp_dir().join(format!("jj_complex_{}", Uuid::new_v4()));
            let ctx = test_ctx(&tmp, false);
            let engine = ToolEngine::default();
            let (mode, stage) = if canvas { (kernel_vault::TeachingMode::CanvasStep, StageKind::Canvas) }
                else { (kernel_vault::TeachingMode::MathStep, StageKind::Math) };
            activate(&ctx, "complex", stage, mode).await;
            let mut args = json!({});
            if canvas {
                let res = call(&engine,&ctx,"create","mathboard_create_file",r#"{"title":"复数图","dimension":"complex"}"#,mode).await;
                assert!(!res.is_error, "{}",res.content);
                args["fileId"] = json!(ctx.document.read().await.stage_files.as_ref().unwrap().last().unwrap().id);
            } else {
                let res = call(&engine,&ctx,"switch","mathboard_set_dimension",r#"{"mode":"complex"}"#,mode).await;
                assert!(!res.is_error, "{}",res.content);
            }
            let mut change = args.clone();
            change["objects"] = json!([{"id":"z","kind":"point","label":"z","x":3,"y":4},{"id":"w","kind":"point","x":3,"y":-4},{"id":"s","kind":"segment","from":"z","to":"w"}]);
            let wrong = call(&engine,&ctx,"wrong","mathboard_upsert",&change.to_string(),mode).await;
            assert!(wrong.is_error,"{}",wrong.content);
            let res = call(&engine,&ctx,"write","mathboard_complex_upsert",&change.to_string(),mode).await;
            assert!(!res.is_error, "{}",res.content);
            let read = call(&engine,&ctx,"read","mathboard_complex_read",&args.to_string(),mode).await;
            assert!(read.content.contains("\"objectCount\":3"),"{}",read.content);
            change["viewport"] = json!({});
            let bad = call(&engine,&ctx,"bad","mathboard_complex_upsert",&change.to_string(),mode).await;
            assert!(bad.is_error && bad.content.contains("VIEWPORT_READ_ONLY"));
            if canvas {
                let res = call(&engine,&ctx,"insert","canvas_insert_math_image",&args.to_string(),mode).await;
                assert!(!res.is_error,"{}",res.content);
                assert!(ctx.document.read().await.math_board.is_none());
            }
            args["ids"]=json!(["z"]);
            let remove = call(&engine,&ctx,"remove","mathboard_complex_remove",&args.to_string(),mode).await;
            assert!(!remove.is_error && remove.content.contains("剩余 1"),"{}",remove.content);
            let _ = std::fs::remove_dir_all(tmp);
        }
    }
}
