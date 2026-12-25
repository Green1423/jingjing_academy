//! 2D math drawing board (`MathBoardSpec`) AI tools.
//!
//! The board is persisted as untyped JSON (`CanvasDocument.math_board`) so this
//! backend never duplicates the frontend schema. These tools validate only the
//! minimum structural contract (object ids/kinds/references), upsert whole
//! objects by id and preserve every other field (viewport, title, unknown
//! fields) untouched.

use super::{DispatchOutput, StudyToolContext, StudyUiEffect, ToolError};
use kernel_vault::CanvasDocument;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};

/// Upper bound on objects accepted in a single tool call. Keeps tool results bounded
/// and gently pushes the model toward the small-step teaching rhythm.
const MAX_OBJECTS_PER_CALL: usize = 200;
const MAX_REMOVE_IDS_PER_CALL: usize = 200;

/// Semantic palette understood by `MathBoardColor` / `normalizeMathBoard`.
const MATHBOARD_COLORS: [&str; 5] = ["primary", "secondary", "tertiary", "error", "muted"];

/// Object kinds in `MathBoardObjectKind` (`src/types/mathboard.ts`).
const MATHBOARD_OBJECT_KINDS: [&str; 11] = [
    "point",
    "segment",
    "line",
    "ray",
    "vector",
    "circle",
    "polygon",
    "function",
    "slider",
    "angle",
    "measure",
];

/// Fields whose string values are ids of other MathBoard objects. Slider names used
/// inside coordinate/function expressions are intentionally NOT references here.
const OBJECT_ID_REFERENCE_FIELDS: [&str; 8] = [
    "from", "to", "center", "through", "a", "b", "vertex", "polygon",
];

const NEXT_STEP_HINT: &str = "下一步：先调用 `stage_point_and_say`（targetCardId 可指向刚改动的对象 id）用 120~260 字讲清这一步的几何关系，再调用 `commit_step` 暂停；之后任何修改前都要先用 `mathboard_read` 查看当前对象 id 与参数。";

pub(super) fn invalid_color(id: &str, value: &Value) -> ToolError {
    ToolError::InvalidArgs(format!(
        "INVALID_MATHBOARD_COLOR: 对象 `{id}` 的 color={value} 无效。仅接受语义色 primary（蓝）、secondary（橙）、tertiary（黄）、error（红/警示）、muted（灰），或 null 清除颜色恢复默认。"
    ))
}

/// Validate before mutation so an unsupported CSS/color name cannot produce a
/// "successful" tool call that the frontend normalizer then silently drops.
pub(super) fn normalize_object_color(id: &str, object: &mut Map<String, Value>) -> Result<(), ToolError> {
    let Some(value) = object.get("color").cloned() else { return Ok(()) };
    if value.is_null() {
        object.remove("color");
        return Ok(());
    }
    let Some(color) = value.as_str().filter(|color| MATHBOARD_COLORS.contains(color)) else {
        return Err(invalid_color(id, &value));
    };
    object.insert("color".into(), Value::String(color.to_string()));
    Ok(())
}

fn invalid_shape(id: &str, kind: &str, detail: &str, example: &str) -> ToolError {
    ToolError::InvalidArgs(format!(
        "INVALID_MATHBOARD_OBJECT: 对象 `{id}` (kind={kind}) {detail}。前端无法绘制不完整对象，因此整批未写入；请按完整几何重传。示例：{example}"
    ))
}

fn nonempty_field(object: &Map<String, Value>, key: &str) -> bool {
    object
        .get(key)
        .and_then(Value::as_str)
        .is_some_and(|value| !value.trim().is_empty())
}

fn expression_field(object: &Map<String, Value>, key: &str) -> bool {
    match object.get(key) {
        Some(Value::Number(number)) => number.as_f64().is_some_and(f64::is_finite),
        Some(Value::String(value)) => !value.trim().is_empty(),
        _ => false,
    }
}

fn number_field(object: &Map<String, Value>, key: &str) -> Option<f64> {
    object
        .get(key)
        .and_then(Value::as_f64)
        .filter(|value| value.is_finite())
}

fn positive_radius_expression(object: &Map<String, Value>) -> bool {
    match object.get("radius") {
        Some(Value::Number(number)) => number.as_f64().is_some_and(|value| value.is_finite() && value > 0.0),
        Some(Value::String(text)) => {
            let trimmed = text.trim();
            if trimmed.is_empty() { return false; }
            trimmed.parse::<f64>().map(|value| value.is_finite() && value > 0.0).unwrap_or(true)
        }
        _ => false,
    }
}

pub(super) fn slider_name_is_valid(name: &str) -> bool {
    let mut chars = name.chars();
    let Some(first) = chars.next() else { return false };
    if !(first.is_ascii_alphabetic() || first == '_')
        || !chars.all(|ch| ch.is_ascii_alphanumeric() || ch == '_')
    {
        return false;
    }
    !matches!(
        name,
        "x" | "y" | "z" | "e" | "pi" | "tau" | "phi" | "i" | "Infinity" | "NaN" | "true" | "false"
            | "null" | "undefined" | "sin" | "cos" | "tan" | "asin" | "acos" | "atan" | "atan2"
            | "sinh" | "cosh" | "tanh" | "asinh" | "acosh" | "atanh" | "sqrt" | "cbrt" | "abs"
            | "log" | "log2" | "log10" | "exp" | "floor" | "ceil" | "round" | "min" | "max"
            | "pow" | "mod" | "sign" | "sec" | "csc" | "cot" | "random" | "gcd" | "lcm" | "re"
            | "im" | "arg" | "conj" | "and" | "or" | "not" | "xor" | "in" | "to" | "if" | "else"
            | "function" | "end" | "for" | "while" | "do" | "return" | "const" | "let" | "var"
            | "new" | "delete" | "typeof" | "void" | "instanceof" | "try" | "catch" | "throw"
            | "switch" | "case" | "break" | "continue" | "class" | "extends" | "super" | "this"
            | "import" | "export" | "default" | "yield" | "await" | "async" | "static" | "get"
            | "set"
    )
}

fn valid_point_construct(object: &Map<String, Value>) -> bool {
    let Some(construct) = object.get("construct").and_then(Value::as_object) else {
        return false;
    };
    match construct.get("type").and_then(Value::as_str) {
        Some("midpoint") => nonempty_field(construct, "a") && nonempty_field(construct, "b"),
        Some("intersection") => nonempty_field(construct, "a") && nonempty_field(construct, "b"),
        Some("perpendicularFoot") => {
            nonempty_field(construct, "point") && nonempty_field(construct, "line")
        }
        Some("circumcenter") => {
            nonempty_field(construct, "a")
                && nonempty_field(construct, "b")
                && nonempty_field(construct, "c")
        }
        _ => false,
    }
}

fn valid_line_construct(object: &Map<String, Value>) -> bool {
    let Some(construct) = object.get("construct").and_then(Value::as_object) else {
        return false;
    };
    match construct.get("type").and_then(Value::as_str) {
        Some("parallel") | Some("perpendicular") => {
            nonempty_field(construct, "through") && nonempty_field(construct, "line")
        }
        Some("perpendicularBisector") => {
            nonempty_field(construct, "a") && nonempty_field(construct, "b")
        }
        Some("angleBisector") => {
            nonempty_field(construct, "from")
                && nonempty_field(construct, "vertex")
                && nonempty_field(construct, "to")
        }
        _ => false,
    }
}

/// Reject objects the frontend would silently discard during normalizeMathBoard.
/// The model gets the exact kind, missing geometry and a complete example; the
/// document is never mutated until every object in the batch passes.
pub(super) fn validate_mathboard_shape(id: &str, kind: &str, object: &Map<String, Value>) -> Result<(), ToolError> {
    let ok = match kind {
        "point" => valid_point_construct(object) || (expression_field(object, "x") && expression_field(object, "y")),
        "segment" | "ray" | "vector" => nonempty_field(object, "from") && nonempty_field(object, "to")
            && object.get("from").and_then(Value::as_str).map(str::trim)
                != object.get("to").and_then(Value::as_str).map(str::trim),
        "line" => valid_line_construct(object) || (nonempty_field(object, "from") && nonempty_field(object, "to")),
        "circle" => {
            nonempty_field(object, "center")
                && (nonempty_field(object, "through") || positive_radius_expression(object))
        }
        "polygon" => object
            .get("vertices")
            .and_then(Value::as_array)
            .is_some_and(|vertices| {
                vertices.len() >= 3
                    && vertices
                        .iter()
                        .all(|vertex| vertex.as_str().is_some_and(|value| !value.trim().is_empty()))
                    && vertices.iter().filter_map(Value::as_str).map(str::trim).collect::<HashSet<_>>().len() == vertices.len()
            }),
        "function" => nonempty_field(object, "expr"),
        "slider" => {
            let Some(name) = object.get("name").and_then(Value::as_str).map(str::trim) else {
                return Err(invalid_shape(id, kind, "缺少字符串 `name`；同时必须给 `min`、`max`、`step`、`value`", r#"{"id":"s1","kind":"slider","name":"c","min":0,"max":2,"step":0.1,"value":1}"#));
            };
            if !slider_name_is_valid(name) {
                return Err(invalid_shape(id, kind, &format!("变量名 `{name}` 非法或为数学保留名；同时必须给 `min`、`max`、`step`、`value`"), r#"{"id":"s1","kind":"slider","name":"c","min":0,"max":2,"step":0.1,"value":1}"#));
            }
            let (Some(min), Some(max), Some(step), Some(value)) = (
                number_field(object, "min"),
                number_field(object, "max"),
                number_field(object, "step"),
                number_field(object, "value"),
            ) else {
                return Err(invalid_shape(id, kind, "缺少有限数字 `min`、`max`、`step`、`value` 中至少一项", r#"{"id":"s1","kind":"slider","name":"c","min":0,"max":2,"step":0.1,"value":1}"#));
            };
            if max <= min || step <= 0.0 || value < min || value > max {
                return Err(invalid_shape(id, kind, "数值范围非法：须 max>min、step>0、min≤value≤max", r#"{"id":"s1","kind":"slider","name":"c","min":0,"max":2,"step":0.1,"value":1}"#));
            }
            true
        }
        "angle" => nonempty_field(object, "from") && nonempty_field(object, "vertex") && nonempty_field(object, "to"),
        "measure" => match object.get("metric").and_then(Value::as_str) {
            Some("distance") | Some("slope") => nonempty_field(object, "a") && nonempty_field(object, "b"),
            Some("area") => nonempty_field(object, "polygon"),
            Some("angle") => nonempty_field(object, "a") && nonempty_field(object, "vertex") && nonempty_field(object, "b"),
            _ => false,
        },
        _ => true,
    };
    if ok {
        return Ok(());
    }
    let example = match kind {
        "point" => r#"{"id":"O","kind":"point","x":0,"y":0}"#,
        "segment" | "ray" | "vector" => r#"{"id":"s1","kind":"segment","from":"O","to":"P"}"#,
        "line" => r#"{"id":"l1","kind":"line","from":"O","to":"P"}"#,
        "circle" => r#"{"id":"c1","kind":"circle","center":"O","radius":"sqrt(9-c^2/4)"}"#,
        "polygon" => r#"{"id":"poly1","kind":"polygon","vertices":["A","B","C"]}"#,
        "function" => r#"{"id":"f1","kind":"function","expr":"x^2-1"}"#,
        "angle" => r#"{"id":"a1","kind":"angle","from":"O","vertex":"P","to":"Q"}"#,
        "measure" => r#"{"id":"m1","kind":"measure","metric":"distance","a":"O","b":"P"}"#,
        _ => r#"{"id":"s1","kind":"slider","name":"c","min":0,"max":2,"step":0.1,"value":1}"#,
    };
    let requirement = match kind {
        "point" => "缺少可用坐标：自由点必须同时给 `x`、`y`（有限数字或非空表达式），或给合法 construct",
        "segment" | "ray" | "vector" => "缺少 `from`、`to` 两个已有点 id",
        "line" => "缺少 `from`、`to` 两个已有点 id，或缺少合法 construct",
        "circle" => "缺少 `center`，或同时缺少 `radius` 与非空 `through`（三者必须齐全并给出半径来源）",
        "polygon" => "`vertices` 必须是至少3个非空点 id 的数组",
        "function" => "缺少非空字符串 `expr`",
        "angle" => "缺少 `from`、`vertex`、`to` 三个已有点 id",
        "measure" => "缺少合法 metric 或该度量所需引用（distance/slope: a,b；area: polygon；angle: a,vertex,b）",
        _ => "缺少必要字段",
    };
    Err(invalid_shape(id, kind, requirement, example))
}

fn check_ref_kind(
    id: &str,
    kind: &str,
    object: &Map<String, Value>,
    field: &str,
    expected: &[&str],
    available: &HashMap<String, String>,
) -> Result<(), ToolError> {
    let Some(reference) = object.get(field).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(());
    };
    let Some(actual) = available.get(reference) else {
        return Err(ToolError::InvalidArgs(format!(
            "INVALID_MATHBOARD_OBJECT: 对象 `{id}` (kind={kind}) 的 `{field}` 引用了不存在的对象 `{reference}`；整批未写入。引用必须指向已有对象或同一批新增对象。"
        )));
    };
    if !expected.contains(&actual.as_str()) {
        return Err(ToolError::InvalidArgs(format!(
            "INVALID_MATHBOARD_OBJECT: 对象 `{id}` (kind={kind}) 的 `{field}` 引用 `{reference}` 是 {actual}，这里需要 {}；整批未写入。",
            expected.join("/")
        )));
    }
    Ok(())
}

/// Check dangling and wrong-kind references after all incoming shapes passed.
pub(super) fn validate_mathboard_references(
    id: &str,
    kind: &str,
    object: &Map<String, Value>,
    available: &HashMap<String, String>,
) -> Result<(), ToolError> {
    for reference in referenced_ids(&Value::Object(object.clone())) {
        if !available.contains_key(&reference) {
            return Err(ToolError::InvalidArgs(format!(
                "INVALID_MATHBOARD_OBJECT: 对象 `{id}` (kind={kind}) 引用了不存在的对象 `{reference}`；整批未写入。引用必须指向已有对象或同一批新增对象。"
            )));
        }
    }
    let point = &["point"];
    match kind {
        "point" => {
            if let Some(construct) = object.get("construct").and_then(Value::as_object) {
                match construct.get("type").and_then(Value::as_str) {
                    Some("midpoint") => for field in ["a", "b"] { check_ref_kind(id, kind, construct, field, point, available)?; },
                    Some("intersection") => {
                        for field in ["a", "b"] {
                            check_ref_kind(id, kind, construct, field, &["line", "segment", "ray", "circle", "function"], available)?;
                        }
                        if construct.get("a").and_then(Value::as_str).map(str::trim)
                            == construct.get("b").and_then(Value::as_str).map(str::trim)
                        {
                            return Err(ToolError::InvalidArgs(format!(
                                "INVALID_MATHBOARD_OBJECT: intersection `{id}` 的 a、b 不能是同一对象；整批未写入。"
                            )));
                        }
                    }
                    Some("perpendicularFoot") => {
                        check_ref_kind(id, kind, construct, "point", point, available)?;
                        check_ref_kind(id, kind, construct, "line", &["line", "segment", "ray"], available)?;
                    }
                    Some("circumcenter") => for field in ["a", "b", "c"] { check_ref_kind(id, kind, construct, field, point, available)?; },
                    _ => {}
                }
            }
        }
        "segment" | "ray" | "vector" => for field in ["from", "to"] { check_ref_kind(id, kind, object, field, point, available)?; },
        "line" => {
            if valid_line_construct(object) {
                let construct = object["construct"].as_object().expect("validated construct");
                match construct.get("type").and_then(Value::as_str) {
                    Some("parallel") | Some("perpendicular") => {
                        check_ref_kind(id, kind, construct, "through", point, available)?;
                        check_ref_kind(id, kind, construct, "line", &["line", "segment", "ray"], available)?;
                    }
                    Some("perpendicularBisector") => for field in ["a", "b"] { check_ref_kind(id, kind, construct, field, point, available)?; },
                    Some("angleBisector") => for field in ["from", "vertex", "to"] { check_ref_kind(id, kind, construct, field, point, available)?; },
                    _ => {}
                }
            } else {
                for field in ["from", "to"] { check_ref_kind(id, kind, object, field, point, available)?; }
            }
        }
        "circle" => {
            check_ref_kind(id, kind, object, "center", point, available)?;
            check_ref_kind(id, kind, object, "through", point, available)?;
        }
        "polygon" => if let Some(vertices) = object.get("vertices").and_then(Value::as_array) {
            for vertex in vertices {
                if let Some(reference) = vertex.as_str() {
                    let actual = available.get(reference.trim()).map(String::as_str).unwrap_or("");
                    if actual != "point" {
                        return Err(ToolError::InvalidArgs(format!(
                            "INVALID_MATHBOARD_OBJECT: polygon `{id}` 的顶点 `{reference}` 是 {actual}，这里需要 point；整批未写入。"
                        )));
                    }
                }
            }
        },
        "angle" => for field in ["from", "vertex", "to"] { check_ref_kind(id, kind, object, field, point, available)?; },
        "measure" => match object.get("metric").and_then(Value::as_str) {
            Some("distance") | Some("slope") => for field in ["a", "b"] { check_ref_kind(id, kind, object, field, point, available)?; },
            Some("area") => check_ref_kind(id, kind, object, "polygon", &["polygon"], available)?,
            Some("angle") => for field in ["a", "vertex", "b"] { check_ref_kind(id, kind, object, field, point, available)?; },
            _ => {}
        },
        _ => {}
    }
    Ok(())
}

fn default_viewport() -> Value {
    json!({
        "xMin": -6.0,
        "xMax": 6.0,
        "yMin": -4.0,
        "yMax": 4.0,
        "showGrid": true,
        "showAxes": true,
    })
}

pub(super) fn new_math_board() -> Value {
    json!({
        "version": 1,
        "objects": [],
        "viewport": default_viewport(),
    })
}

/// Ensures the document carries a structurally usable board and returns its object map.
/// Existing top-level fields (title, viewport, unknown fields) are preserved; `version`
/// is always normalized to `1`. Missing viewport keys are filled with defaults without
/// overwriting values that are already present.
fn ensure_math_board(doc: &mut CanvasDocument) -> &mut Map<String, Value> {
    if !doc.math_board.as_ref().is_some_and(Value::is_object) {
        doc.math_board = Some(new_math_board());
    }
    let board = doc
        .math_board
        .as_mut()
        .and_then(Value::as_object_mut)
        .expect("math board was just normalized to an object");
    board.insert("version".to_string(), json!(1));
    if !board.get("objects").is_some_and(Value::is_array) {
        board.insert("objects".to_string(), Value::Array(Vec::new()));
    }
    if !board.get("viewport").is_some_and(Value::is_object) {
        board.insert("viewport".to_string(), default_viewport());
    } else if let (Some(Value::Object(viewport)), Value::Object(defaults)) =
        (board.get_mut("viewport"), default_viewport())
    {
        for (key, value) in defaults {
            viewport.entry(key).or_insert(value);
        }
    }
    board
}

pub(super) fn describe_objects(objects: &[Value], max_items: usize) -> String {
    let mut parts: Vec<String> = Vec::new();
    for object in objects.iter().take(max_items) {
        let id = object.get("id").and_then(Value::as_str).unwrap_or("?");
        let kind = object.get("kind").and_then(Value::as_str).unwrap_or("?");
        parts.push(format!("{id}({kind})"));
    }
    if objects.len() > max_items {
        parts.push(format!(
            "… 另有 {} 个（用 mathboard_read 查看完整清单）",
            objects.len() - max_items
        ));
    }
    parts.join(", ")
}

/// Collects the ids of other board objects referenced by one MathBoard object.
fn referenced_ids(object: &Value) -> Vec<String> {
    let Some(map) = object.as_object() else {
        return Vec::new();
    };
    let mut refs: Vec<String> = Vec::new();
    for key in OBJECT_ID_REFERENCE_FIELDS {
        if let Some(id) = map
            .get(key)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            refs.push(id.to_string());
        }
    }
    if let Some(Value::Array(vertices)) = map.get("vertices") {
        for vertex in vertices {
            if let Some(id) = vertex.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                refs.push(id.to_string());
            }
        }
    }
    if let Some(Value::Object(construct)) = map.get("construct") {
        for (key, value) in construct {
            if key == "type" {
                continue;
            }
            if let Some(id) = value.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                refs.push(id.to_string());
            }
        }
    }
    refs
}

/// Read-only summary used by `mathboard_read`. Id/kind/label are listed first, all
/// remaining fields (geometry parameters, styling, unknown fields) are kept as-is.
fn summarize_object(object: &Value) -> Value {
    let Some(map) = object.as_object() else {
        return object.clone();
    };
    let mut out = Map::new();
    if let Some(id) = map.get("id") {
        out.insert("id".to_string(), id.clone());
    }
    if let Some(kind) = map.get("kind") {
        out.insert("kind".to_string(), kind.clone());
    }
    if let Some(label) = map.get("label").filter(|label| !label.is_null()) {
        out.insert("label".to_string(), label.clone());
    }
    for (key, value) in map {
        if matches!(key.as_str(), "id" | "kind" | "label") {
            continue;
        }
        out.insert(key.clone(), value.clone());
    }
    Value::Object(out)
}

/// `mathboard_read` — returns a JSON summary of the current MathBoard. It never
/// creates a board: an unset/blank board is reported as `"mathBoard": null`.
pub(super) async fn mathboard_read(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    if let Some(file_id) = super::dispatch_mathboard3d::read_file_id(args)? {
        return super::dispatch_mathboard3d::read_2d_archived(&file_id, ctx).await;
    }
    const GUIDANCE: &str = "以上是当前数学画板（只读，不会修改任何内容）。新增或修改对象必须调用 `mathboard_upsert`：按 id 整对象 upsert（给出该对象的完整字段），只有 `replace:true` 才会整体替换 objects 数组；删除对象用 `mathboard_remove(ids)`。修改前请先调用 `mathboard_read` 确认对象 id、kind 与现有参数。";
    let doc = ctx.document.read().await;
    if super::dispatch_mathboard3d::active_session_is_canvas(&doc) {
        return Err(ToolError::InvalidArgs(
            "MATHBOARD_BACKGROUND_FILE_REQUIRED: 当前在 Canvas 舞台，不能在未指定 fileId 时读写活动数学画板。先用 mathboard_create_file 创建后台数学文件，再把返回的 fileId 传给本工具；或先 open_teaching_stage(stage=\"math\") 切换舞台。".into(),
        ));
    }
    let Some(board) = doc.math_board.as_ref().and_then(Value::as_object) else {
        let payload = json!({
            "mathBoard": null,
            "objectCount": 0,
            "activeDimension": doc.math_board.as_ref().and_then(|b| b.get("mode")).and_then(Value::as_str).unwrap_or("2d"),
            "guidance": GUIDANCE,
        });
        return Ok(DispatchOutput::step(payload.to_string(), None));
    };

    let objects = board
        .get("objects")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let mut summary = Map::new();
    summary.insert("version".to_string(), json!(1));
    if let Some(title) = board.get("title") {
        summary.insert("title".to_string(), title.clone());
    }
    if let Some(viewport) = board.get("viewport") {
        summary.insert("viewport".to_string(), viewport.clone());
    }
    // Keep any unknown board-level fields the frontend may have written.
    for (key, value) in board {
        if matches!(key.as_str(), "version" | "title" | "viewport" | "objects") {
            continue;
        }
        summary.insert(key.clone(), value.clone());
    }
    summary.insert("objectCount".to_string(), json!(objects.len()));
    summary.insert(
        "objects".to_string(),
        Value::Array(objects.iter().map(summarize_object).collect()),
    );
    let payload = json!({
        "mathBoard": Value::Object(summary),
        "objectCount": objects.len(),
        "activeDimension": board.get("mode").and_then(Value::as_str).unwrap_or("2d"),
        "guidance": GUIDANCE,
    });
    Ok(DispatchOutput::step(payload.to_string(), None))
}

/// `mathboard_upsert` — upserts MathBoard objects by id. New objects are appended,
/// existing ids are replaced in place (whole object), `replace:true` swaps the whole
/// `objects` array while keeping viewport/title/unknown board fields.
pub(super) async fn mathboard_upsert(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    // AI writes semantic board content only. Camera/viewport and presentation
    // state belong to the interactive view layer; reject instead of silently
    // accepting a tool argument that cannot be applied safely.
    let Some(action) = args.as_object() else {
        return Err(ToolError::InvalidArgs("mathboard_upsert 参数必须是对象".into()));
    };
    if action.contains_key("viewport") {
        return Err(ToolError::InvalidArgs(
            "VIEWPORT_READ_ONLY: viewport 属于数学画板的视图层，AI 只能通过 mathboard_upsert 编辑 objects/title，不能写入或覆盖视口。".into(),
        ));
    }
    if let Some(unknown) = action.keys().find(|key| !matches!(key.as_str(), "objects" | "replace" | "title" | "fileId")) {
        return Err(ToolError::InvalidArgs(format!(
            "UNSUPPORTED_MATHBOARD_ACTION_FIELD: `{unknown}` 不是可写入的画板动作字段；仅接受 objects、replace、title、fileId，其余状态由舞台交互层维护。"
        )));
    }
    let file_id = super::dispatch_mathboard3d::read_file_id(args)?;
    let Some(objects_raw) = args.get("objects") else {
        return Err(ToolError::InvalidArgs(
            "缺少 `objects` 数组；用法：mathboard_upsert({\"objects\":[{\"id\":\"p1\",\"kind\":\"point\",\"x\":1,\"y\":2}]})"
                .into(),
        ));
    };
    let Some(incoming_raw) = objects_raw.as_array() else {
        return Err(ToolError::InvalidArgs(
            "`objects` 必须是 JSON 数组（每个元素是一整个 MathBoardObject）".into(),
        ));
    };
    let replace = match args.get("replace") {
        None | Some(Value::Null) => false,
        Some(Value::Bool(value)) => *value,
        Some(_) => {
            return Err(ToolError::InvalidArgs(
                "`replace` 必须是布尔值 true/false".into(),
            ))
        }
    };
    if incoming_raw.len() > MAX_OBJECTS_PER_CALL {
        return Err(ToolError::InvalidArgs(format!(
            "单次 mathboard_upsert 最多接受 {MAX_OBJECTS_PER_CALL} 个对象（本次 {} 个）；请分步小批量作图。",
            incoming_raw.len()
        )));
    }
    if !replace && incoming_raw.is_empty() {
        return Err(ToolError::InvalidArgs(
            "`objects` 为空：增量 upsert 至少需要 1 个对象；若要清空全部对象请传 `replace: true`。".into(),
        ));
    }
    if let Some(id) = file_id {
        return super::dispatch_mathboard3d::upsert_2d_archived(&id, args, ctx).await;
    }
    // One write lock covers guard checks, existing-state snapshot and mutation.
    // Taking separate read locks here previously left a TOCTOU window against
    // concurrent 3D/dimension edits.
    let mut doc = ctx.document.write().await;
    if super::dispatch_mathboard3d::active_session_is_canvas(&doc) {
        return Err(ToolError::InvalidArgs(
            "MATHBOARD_BACKGROUND_FILE_REQUIRED: 当前在 Canvas 舞台，不能在未指定 fileId 时改写活动数学画板。先 mathboard_create_file 创建后台文件，再带返回的 fileId 调用 mathboard_upsert。".into(),
        ));
    }
    if doc.math_board.as_ref().and_then(|b| b.get("mode")).and_then(Value::as_str) == Some("complex") {
        return Err(ToolError::InvalidArgs("MATHBOARD_DIMENSION_MISMATCH: 当前是复平面，请用 mathboard_complex_read / mathboard_complex_upsert / mathboard_complex_remove".into()));
    }
    if doc.math_board.as_ref().and_then(|b| b.get("mode")).and_then(Value::as_str) == Some("3d") {
        return Err(ToolError::InvalidArgs(
            "MATHBOARD_DIMENSION_MISMATCH: 当前活动数学画板正显示 3D。请改用 mathboard3d_read / mathboard3d_upsert / mathboard3d_remove，或先 mathboard_set_dimension(mode=\"2d\") 回到平面画板再编辑。".into(),
        ));
    }

    // Validate every object before touching the document so a bad element can never
    // leave a half-applied board behind.
    let existing_objects: Vec<Value> = doc
        .math_board
        .as_ref()
        .and_then(|board| board.get("objects"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let mut incoming: Vec<Value> = Vec::with_capacity(incoming_raw.len());
    let mut seen_ids: HashSet<String> = HashSet::new();
    for (idx, raw) in incoming_raw.iter().enumerate() {
        let Some(object) = raw.as_object() else {
            return Err(ToolError::InvalidArgs(format!(
                "`objects[{idx}]` 必须是 JSON 对象，例如 {{\"id\":\"p1\",\"kind\":\"point\",\"x\":1,\"y\":2}}"
            )));
        };
        let Some(id) = object
            .get("id")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return Err(ToolError::InvalidArgs(format!(
                "`objects[{idx}]` 缺少非空字符串 `id`"
            )));
        };
        if !seen_ids.insert(id.to_string()) {
            return Err(ToolError::InvalidArgs(format!(
                "`objects` 中 id `{id}` 重复出现；同一批里每个 id 只能出现一次"
            )));
        }
        // Color-only patch is the convenient path for "make this red": it keeps
        // all geometry/label fields and updates just the existing object's style.
        // Any other partial edit still has to provide the complete object.
        if object.get("kind").is_none()
            && !replace
            && object.contains_key("color")
            && object.keys().all(|key| matches!(key.as_str(), "id" | "color"))
        {
            let existing = existing_objects
                .iter()
                .find(|existing| existing.get("id").and_then(Value::as_str) == Some(id))
                .and_then(Value::as_object)
                .cloned();
            if let Some(mut existing) = existing {
                if let Some(value) = object.get("color") {
                    if value.is_null() {
                        existing.remove("color");
                    } else if let Some(color) = value.as_str().filter(|color| MATHBOARD_COLORS.contains(color)) {
                        existing.insert("color".into(), Value::String(color.to_string()));
                    } else {
                        return Err(invalid_color(id, value));
                    }
                }
                incoming.push(Value::Object(existing));
                continue;
            }
        }
        let Some(kind) = object
            .get("kind")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return Err(ToolError::InvalidArgs(format!(
                "`objects[{idx}]` (id `{id}`) 缺少字符串 `kind`；整对象更新需完整字段，已有对象仅改颜色可传 {{\"id\":\"{id}\",\"color\":\"error\"}}"
            )));
        };
        if !MATHBOARD_OBJECT_KINDS.contains(&kind) {
            return Err(ToolError::InvalidArgs(format!(
                "对象 `{id}` 的 kind `{kind}` 不受支持；可用 kind：{}",
                MATHBOARD_OBJECT_KINDS.join(" / ")
            )));
        }
        // Keep unknown fields, only normalize the id/kind whitespace.
        let mut normalized = object.clone();
        normalized.insert("id".to_string(), Value::String(id.to_string()));
        normalized.insert("kind".to_string(), Value::String(kind.to_string()));
        normalize_object_color(id, &mut normalized)?;
        incoming.push(Value::Object(normalized));
    }

    // Optional board-level metadata validation (done before mutating the document).
    if let Some(title_raw) = args.get("title") {
        if !title_raw.is_string() && !title_raw.is_null() {
            return Err(ToolError::InvalidArgs(
                "`title` 必须是字符串（传 null 可清除标题）".into(),
            ));
        }
    }
    // The frontend deliberately drops objects with unusable geometry. Validate
    // the completed batch here instead of reporting a misleading success that
    // would later vanish from the rendered board. Existing ids count as
    // reference targets unless replace:true removes them.
    let mut available: HashMap<String, String> = HashMap::new();
    if !replace {
        for existing in &existing_objects {
            if let Some(id) = existing.get("id").and_then(Value::as_str) {
                available.insert(
                    id.trim().to_string(),
                    existing.get("kind").and_then(Value::as_str).unwrap_or("unknown").to_string(),
                );
            }
        }
    }
    for object in &incoming {
        if let (Some(id), Some(kind)) = (
            object.get("id").and_then(Value::as_str),
            object.get("kind").and_then(Value::as_str),
        ) {
            available.insert(id.to_string(), kind.to_string());
        }
    }
    for object in &incoming {
        let id = object.get("id").and_then(Value::as_str).unwrap_or_default();
        let kind = object.get("kind").and_then(Value::as_str).unwrap_or_default();
        let map = object.as_object().expect("incoming is normalized to an object");
        validate_mathboard_shape(id, kind, map)?;
        validate_mathboard_references(id, kind, map, &available)?;
    }
    if !replace {
        for existing in &existing_objects {
            let Some(id) = existing.get("id").and_then(Value::as_str) else { continue };
            if incoming.iter().any(|item| item.get("id").and_then(Value::as_str) == Some(id)) { continue; }
            let kind = existing.get("kind").and_then(Value::as_str).unwrap_or_default();
            let fields = existing.as_object().expect("existing object");
            validate_mathboard_references(id, kind, fields, &available)?;
        }
    }
    super::dispatch_mathboard3d::validate_unique_slider_names(&existing_objects, &incoming, replace, "slider")?;
    let (content, focus_target_id) = {
        let board = ensure_math_board(&mut doc);
        match args.get("title") {
            Some(Value::String(title)) => {
                let trimmed = title.trim();
                if trimmed.is_empty() {
                    board.remove("title");
                } else {
                    board.insert("title".to_string(), Value::String(trimmed.to_string()));
                }
            }
            Some(Value::Null) => {
                board.remove("title");
            }
            _ => {}
        }
        let objects = board
            .get_mut("objects")
            .and_then(Value::as_array_mut)
            .expect("ensure_math_board guarantees an objects array");
        let mut added = 0usize;
        let mut updated = 0usize;
        if replace {
            *objects = incoming.clone();
        } else {
            for object in &incoming {
                let id = object.get("id").and_then(Value::as_str).unwrap_or_default();
                if let Some(existing) = objects
                    .iter_mut()
                    .find(|existing| existing.get("id").and_then(Value::as_str) == Some(id))
                {
                    let mut replacement = object.clone();
                    // Label placement is a user drag preference, not geometry.
                    // Preserve it when an incremental AI edit omits the field;
                    // explicit null/[0,0] and replace:true still reset it.
                    if replacement.get("labelOffset").is_none() {
                        if let Some(previous) = existing.get("labelOffset") {
                            if let Some(map) = replacement.as_object_mut() {
                                map.insert("labelOffset".into(), previous.clone());
                            }
                        }
                    }
                    *existing = replacement;
                    updated += 1;
                } else {
                    objects.push(object.clone());
                    added += 1;
                }
            }
        }
        let total = objects.len();
        let focus_target_id = incoming
            .last()
            .and_then(|object| object.get("id").and_then(Value::as_str))
            .map(str::to_string)
            .or_else(|| {
                objects
                    .first()
                    .and_then(|object| object.get("id").and_then(Value::as_str))
                    .map(str::to_string)
            });
        let head = if replace {
            format!("已整体替换数学画板对象：当前共 {total} 个对象")
        } else {
            format!(
                "已更新数学画板：新增 {added} 个、更新 {updated} 个对象（本批 {} 个），当前共 {total} 个对象",
                incoming.len()
            )
        };
        let changed_desc = describe_objects(&incoming, 24);
        let all_desc = describe_objects(objects.as_slice(), 48);
        let content = format!(
            "{head}。本批改动：{}；当前对象：{}。{NEXT_STEP_HINT}",
            if changed_desc.is_empty() {
                "（已清空）".to_string()
            } else {
                changed_desc
            },
            if all_desc.is_empty() {
                "（空）".to_string()
            } else {
                all_desc
            }
        );
        (content, focus_target_id)
    };
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    drop(doc);
    Ok(DispatchOutput::step(
        content,
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id,
        }),
    ))
}

/// `mathboard_remove` — removes the matching objects and, transitively, any objects
/// that reference a removed object so no dangling id references are left behind.
pub(super) async fn mathboard_remove(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let Some(ids_raw) = args.get("ids") else {
        return Err(ToolError::InvalidArgs(
            "缺少 `ids` 数组；用法：mathboard_remove({\"ids\":[\"p1\",\"p2\"]})".into(),
        ));
    };
    let Some(ids_array) = ids_raw.as_array() else {
        return Err(ToolError::InvalidArgs("`ids` 必须是字符串数组".into()));
    };
    if ids_array.is_empty() {
        return Err(ToolError::InvalidArgs(
            "`ids` 不能为空，请至少传入一个要删除的对象 id".into(),
        ));
    }
    if ids_array.len() > MAX_REMOVE_IDS_PER_CALL {
        return Err(ToolError::InvalidArgs(format!(
            "单次 mathboard_remove 最多接受 {MAX_REMOVE_IDS_PER_CALL} 个 id"
        )));
    }
    let file_id = super::dispatch_mathboard3d::read_file_id(args)?;
    if let Some(id) = file_id {
        return super::dispatch_mathboard3d::remove_2d_archived(&id, args, ctx).await;
    }
    let mut requested: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for (idx, raw) in ids_array.iter().enumerate() {
        let Some(id) = raw.as_str().map(str::trim).filter(|s| !s.is_empty()) else {
            return Err(ToolError::InvalidArgs(format!(
                "`ids[{idx}]` 必须是非空字符串"
            )));
        };
        if seen.insert(id.to_string()) {
            requested.push(id.to_string());
        }
    }

    let mut doc = ctx.document.write().await;
    if super::dispatch_mathboard3d::active_session_is_canvas(&doc) {
        return Err(ToolError::InvalidArgs(
            "MATHBOARD_BACKGROUND_FILE_REQUIRED: 当前在 Canvas 舞台；删除后台数学对象必须带 mathboard_create_file 返回的 fileId。".into(),
        ));
    }
    if doc.math_board.as_ref().and_then(|b| b.get("mode")).and_then(Value::as_str) == Some("complex") {
        return Err(ToolError::InvalidArgs("MATHBOARD_DIMENSION_MISMATCH: 当前是复平面，请用 mathboard_complex_read / mathboard_complex_upsert / mathboard_complex_remove".into()));
    }
    if doc.math_board.as_ref().and_then(|b| b.get("mode")).and_then(Value::as_str) == Some("3d") {
        return Err(ToolError::InvalidArgs(
            "MATHBOARD_DIMENSION_MISMATCH: 当前活动数学画板正显示 3D。请用 mathboard3d_remove，或先 mathboard_set_dimension(mode=\"2d\") 切回2D。".into(),
        ));
    }
    let existing_objects: Vec<Value> = doc
        .math_board
        .as_ref()
        .and_then(Value::as_object)
        .and_then(|board| board.get("objects"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let existing_ids: HashSet<&str> = existing_objects
        .iter()
        .filter_map(|object| object.get("id").and_then(Value::as_str))
        .collect();
    let mut removed_ids: HashSet<String> = requested
        .iter()
        .filter(|id| existing_ids.contains(id.as_str()))
        .cloned()
        .collect();
    if removed_ids.is_empty() {
        let content = if existing_objects.is_empty() {
            "数学画板当前没有对象，未删除任何内容。".to_string()
        } else {
            format!(
                "未找到要删除的对象：{}。当前对象：{}。请先调用 `mathboard_read` 确认 id。",
                requested.join("、"),
                describe_objects(&existing_objects, 48)
            )
        };
        return Ok(DispatchOutput::step(content, None));
    }

    // Transitive dependent closure: any object referencing a removed id is removed
    // as well, repeating until the remaining board has no dangling references.
    let mut auto_removed: Vec<String> = Vec::new();
    loop {
        let mut changed = false;
        for object in &existing_objects {
            let Some(id) = object.get("id").and_then(Value::as_str) else {
                continue;
            };
            if removed_ids.contains(id) {
                continue;
            }
            if referenced_ids(object)
                .iter()
                .any(|reference| removed_ids.contains(reference))
            {
                removed_ids.insert(id.to_string());
                auto_removed.push(id.to_string());
                changed = true;
            }
        }
        if !changed {
            break;
        }
    }
    let requested_removed: Vec<&str> = requested
        .iter()
        .filter(|id| existing_ids.contains(id.as_str()))
        .map(String::as_str)
        .collect();
    let missing_requested: Vec<&str> = requested
        .iter()
        .filter(|id| !existing_ids.contains(id.as_str()))
        .map(String::as_str)
        .collect();

    let (content, focus_target_id) = {
        let board = ensure_math_board(&mut doc);
        let objects = board
            .get_mut("objects")
            .and_then(Value::as_array_mut)
            .expect("ensure_math_board guarantees an objects array");
        objects.retain(|object| {
            !object
                .get("id")
                .and_then(Value::as_str)
                .is_some_and(|id| removed_ids.contains(id))
        });
        let remaining = objects.len();
        let focus_target_id = objects
            .first()
            .and_then(|object| object.get("id").and_then(Value::as_str))
            .map(str::to_string);
        let mut content = format!(
            "已从数学画板删除 {} 个对象（请求命中：{}）。",
            removed_ids.len(),
            requested_removed.join(", ")
        );
        if !auto_removed.is_empty() {
            content.push_str(&format!(
                "为保持引用完整，已自动连带删除 {} 个依赖对象：{}。",
                auto_removed.len(),
                auto_removed.join(", ")
            ));
        }
        if !missing_requested.is_empty() {
            content.push_str(&format!(
                "以下 id 未找到，已忽略：{}。",
                missing_requested.join(", ")
            ));
        }
        content.push_str(&format!(
            "当前剩余 {remaining} 个对象：{}。{NEXT_STEP_HINT}",
            if remaining == 0 {
                "（空）".to_string()
            } else {
                describe_objects(objects.as_slice(), 48)
            }
        ));
        (content, focus_target_id)
    };
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    drop(doc);
    Ok(DispatchOutput::step(
        content,
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id,
        }),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{AskUserGate, ApprovalGate, StudyUiEffect, ToolEngine};
    use kernel_auth::CredentialManager;
    use kernel_skills::SkillRegistry;
    use kernel_vault::{CompanionPose, FocusState, StageKind, TeachingMode, VaultStore};
    use std::sync::atomic::AtomicUsize;
    use std::sync::Arc;
    use tokio::sync::RwLock;

    fn test_ctx(tmp: &std::path::Path) -> StudyToolContext {
        let vault = VaultStore::new(tmp.join("vault")).unwrap();
        let doc = vault.create_notebook("数学画板测试").unwrap();
        StudyToolContext {
            document: Arc::new(RwLock::new(doc)),
            skills: Arc::new(RwLock::new(SkillRegistry::new(None, vec![], None))),
            current_focus: Arc::new(RwLock::new(FocusState {
                tts_bubble: None,
                tts_bubble_signature: None,
                narration_beats: Vec::new(),
                target_card_id: None,
                pose: CompanionPose::Idle,
                bubble: None,
                highlighted_edge_id: None,
                handover: false,
            })),
            auth: Arc::new(CredentialManager::new(tmp.to_path_buf())),
            http: reqwest::Client::new(),
            workspace_root: tmp.to_path_buf(),
            approval_gate: Arc::new(ApprovalGate::new(tmp.join("audit.jsonl"))),
            approval_tx: None,
            ask_user_gate: Arc::new(AskUserGate::new()),
            ask_user_tx: None,
            lab: None,
            llm: None,
            active_provider: "deepseek-official".into(),
            active_model: "deepseek-flash".into(),
            web_search_provider: "auto".into(),
            swarm_tx: None,
            cards_inserted_this_step: Arc::new(AtomicUsize::new(0)),
            nodes_inserted_this_step: Arc::new(AtomicUsize::new(0)),
            step_commits_this_turn: Arc::new(AtomicUsize::new(0)),
            new_mindmap_node_this_step: Arc::new(std::sync::Mutex::new(None)),
            new_canvas_cards_this_step: Arc::new(std::sync::Mutex::new(Vec::new())),
            prefetch: false,
            origin_is_branch: false,
            is_teaching_branch: false,
            teaching_branches_this_turn: Arc::new(AtomicUsize::new(0)),
            cancel: None,
        }
    }

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        std::env::temp_dir().join(format!("jj_mathboard_{tag}_{}", uuid::Uuid::new_v4()))
    }

    async fn try_mathboard_upsert(
        engine: &ToolEngine,
        ctx: &StudyToolContext,
        call_id: &str,
        args: &str,
    ) -> crate::ToolOutcome {
        engine
            .execute_one_allowed(call_id, "mathboard_upsert", args, ctx, TeachingMode::MathStep)
            .await
    }

    fn object_ids(document: &CanvasDocument) -> Vec<String> {
        document
            .math_board
            .as_ref()
            .and_then(|board| board.get("objects"))
            .and_then(Value::as_array)
            .map(|objects| {
                objects
                    .iter()
                    .filter_map(|object| object.get("id").and_then(Value::as_str).map(str::to_string))
                    .collect()
            })
            .unwrap_or_default()
    }

    #[tokio::test]
    async fn upsert_into_empty_doc_creates_valid_mathboard_and_effect_carries_doc() {
        let tmp = temp_dir("boot");
        let ctx = test_ctx(&tmp);
        let engine = ToolEngine::default();

        // MathStep exposes the mathboard tools plus the minimal teaching companions.
        for tool in [
            "mathboard_read",
            "mathboard_upsert",
            "mathboard_remove",
            "stage_point_and_say",
            "stage_focus_camera",
            "commit_step",
            "handover_control",
            "ask_user",
        ] {
            assert!(
                TeachingMode::MathStep.allowed_tools().contains(&tool),
                "MathStep must allow {tool}"
            );
            assert!(
                engine
                    .schemas_for_mode(TeachingMode::MathStep)
                    .iter()
                    .any(|schema| schema.name == tool),
                "MathStep schemas missing {tool}"
            );
        }
        for tool in [
            "canvas_upsert_card",
            "markdown_note_upsert",
            "run_python",
            "run_command",
            "web_search",
            "web_fetch",
        ] {
            assert!(
                !TeachingMode::MathStep.allowed_tools().contains(&tool),
                "MathStep must not allow {tool}"
            );
        }
        assert!(engine
            .schemas_for_mode(TeachingMode::MathStep)
            .iter()
            .all(|schema| schema.name != "canvas_upsert_card"));

        // Modes without the math-board workflow still reject the tool at the
        // execution layer. CanvasStep is intentionally allowed for background
        // math files addressed by fileId, so use MindmapStep here.
        let denied = engine
            .execute_one_allowed(
                "tc-math-denied",
                "mathboard_upsert",
                r#"{"objects":[{"id":"p1","kind":"point","x":1,"y":2}]}"#,
                &ctx,
                TeachingMode::MindmapStep,
            )
            .await;
        assert!(denied.is_error);
        assert!(denied.content.contains("TOOL_NOT_ALLOWED"));
        assert!(ctx.document.read().await.math_board.is_none());

        let rev0 = ctx.document.read().await.revision;
        let out = engine
            .execute_one_allowed(
                "tc-math-upsert",
                "mathboard_upsert",
                r#"{"objects":[{"id":"p1","kind":"point","x":1,"y":2,"label":"A"},{"id":"p2","kind":"point","x":"3","y":"-1.5"}]}"#,
                &ctx,
                TeachingMode::MathStep,
            )
            .await;
        assert!(!out.is_error, "{}", out.content);
        assert!(out.content.contains("新增 2"));
        assert!(out.content.contains("p1(point)"));
        assert!(out.content.contains("mathboard_read"));

        let doc_after = ctx.document.read().await.clone();
        assert_eq!(doc_after.revision, rev0 + 1);
        let board = doc_after.math_board.as_ref().expect("mathBoard created");
        assert_eq!(board["version"], 1);
        assert_eq!(board["objects"].as_array().unwrap().len(), 2);
        assert_eq!(board["objects"][0]["id"], "p1");
        assert_eq!(board["objects"][0]["label"], "A");
        assert_eq!(board["objects"][1]["x"], "3");
        let viewport = &board["viewport"];
        assert_eq!(viewport["xMin"], -6.0);
        assert_eq!(viewport["xMax"], 6.0);
        assert_eq!(viewport["yMin"], -4.0);
        assert_eq!(viewport["yMax"], 4.0);
        assert_eq!(viewport["showGrid"], true);
        assert_eq!(viewport["showAxes"], true);

        // The CanvasMutated effect carries the whole mutated document immediately.
        match out.ui_effect.expect("CanvasMutated effect") {
            StudyUiEffect::CanvasMutated {
                document,
                focus_target_id,
            } => {
                assert_eq!(document.revision, rev0 + 1);
                assert_eq!(document.math_board, doc_after.math_board);
                assert_eq!(focus_target_id.as_deref(), Some("p2")); // last changed id
                assert_eq!(
                    document.math_board.as_ref().unwrap()["objects"]
                        .as_array()
                        .unwrap()
                        .len(),
                    2
                );
            }
            other => panic!("expected CanvasMutated, got {other:?}"),
        }
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn math_stage_and_mode_serialize_and_open_stage_hints_mathboard() {
        assert_eq!(
            serde_json::to_string(&StageKind::Math).unwrap(),
            "\"math\""
        );
        assert_eq!(
            serde_json::to_string(&TeachingMode::MathStep).unwrap(),
            "\"math-step\""
        );
        assert_eq!(TeachingMode::MathStep.skill_name(), "teach-math-step");

        let tmp = temp_dir("stage");
        let ctx = test_ctx(&tmp);
        let engine = ToolEngine::default();
        let out = engine
            .execute_one_allowed(
                "tc-open-math",
                "open_teaching_stage",
                r#"{"stage":"math","reason":"用图像理解二次函数","title":"抛物线"}"#,
                &ctx,
                TeachingMode::GeneralChat,
            )
            .await;
        assert!(!out.is_error, "{}", out.content);
        match out.ui_effect {
            Some(StudyUiEffect::OpenStage { stage, title, .. }) => {
                assert_eq!(stage, StageKind::Math);
                assert_eq!(title, "抛物线");
            }
            other => panic!("expected OpenStage, got {other:?}"),
        }
        assert!(out.content.contains("mathboard_read"));
        assert!(out.content.contains("mathboard_upsert"));
        assert!(out.content.contains("commit_step"));

        // The upsert schema documents the MathBoard object shapes.
        let schemas = engine.schemas_for_mode(TeachingMode::MathStep);
        let upsert = schemas
            .iter()
            .find(|schema| schema.name == "mathboard_upsert")
            .expect("mathboard_upsert schema");
        let params = upsert.parameters.to_string();
        for needle in ["objects", "replace", "title", "viewport", "midpoint", "vertices", "expr"] {
            assert!(
                upsert.description.contains(needle) || params.contains(needle),
                "upsert schema missing {needle}"
            );
        }
        assert!(params.contains("\"required\":[\"objects\"]"));
        assert!(params.contains("point") && params.contains("measure"));
        let read = schemas
            .iter()
            .find(|schema| schema.name == "mathboard_read")
            .expect("mathboard_read schema");
        assert!(read.description.contains("mathboard_upsert"));
        let remove = schemas
            .iter()
            .find(|schema| schema.name == "mathboard_remove")
            .expect("mathboard_remove schema");
        assert!(remove.description.contains("连带删除"));
        let open = engine
            .schemas()
            .into_iter()
            .find(|schema| schema.name == "open_teaching_stage")
            .expect("open_teaching_stage schema");
        assert!(open.parameters.to_string().contains("\"math\""));

        // The bundled math-mode skill is seeded for the vault.
        let skill_path = tmp
            .join("vault")
            .join("bundled-skills")
            .join("teach-math-step")
            .join("SKILL.md");
        let skill = std::fs::read_to_string(&skill_path).expect("teach-math-step skill seeded");
        assert!(skill.contains("mathboard_read"));
        assert!(skill.contains("mathboard_upsert"));
        assert!(skill.contains("commit_step"));
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn read_returns_null_board_then_objects_with_params_and_guidance() {
        let tmp = temp_dir("read");
        let ctx = test_ctx(&tmp);
        let engine = ToolEngine::default();

        let empty = engine
            .execute_one_allowed("tc-math-read-0", "mathboard_read", "{}", &ctx, TeachingMode::MathStep)
            .await;
        assert!(!empty.is_error, "{}", empty.content);
        let empty_json: Value = serde_json::from_str(&empty.content).expect("read content is JSON");
        assert!(empty_json["mathBoard"].is_null());
        assert_eq!(empty_json["objectCount"], 0);
        assert!(empty_json["guidance"]
            .as_str()
            .unwrap()
            .contains("mathboard_upsert"));
        assert!(empty.ui_effect.is_none());
        assert!(
            ctx.document.read().await.math_board.is_none(),
            "read must not create a board"
        );

        let up = engine
            .execute_one_allowed(
                "tc-math-read-up",
                "mathboard_upsert",
                &serde_json::json!({
                    "title": "二次函数",
                    "objects": [
                        {"id":"p1","kind":"point","x":1,"y":2,"label":"A","customFlag":"keep-me"},
                        {"id":"f1","kind":"function","expr":"x^2","xMin":-3,"xMax":3},
                        {"id":"sl","kind":"slider","name":"a","min":0,"max":5,"step":0.1,"value":1}
                    ]
                })
                .to_string(),
                &ctx,
                TeachingMode::MathStep,
            )
            .await;
        assert!(!up.is_error, "{}", up.content);

        let read = engine
            .execute_one_allowed("tc-math-read-1", "mathboard_read", "{}", &ctx, TeachingMode::MathStep)
            .await;
        assert!(!read.is_error, "{}", read.content);
        assert!(read.ui_effect.is_none());
        let payload: Value = serde_json::from_str(&read.content).expect("read content is JSON");
        assert_eq!(payload["objectCount"], 3);
        let board = &payload["mathBoard"];
        assert_eq!(board["version"], 1);
        assert_eq!(board["title"], "二次函数");
        // Viewport is owned by the interactive stage layer, never by the AI tool.
        assert_eq!(board["viewport"]["xMin"], -6.0);
        assert_eq!(board["viewport"]["xMax"], 6.0);
        assert_eq!(board["viewport"]["yMin"], -4.0);
        let objects = board["objects"].as_array().unwrap();
        assert_eq!(objects[0]["id"], "p1");
        assert_eq!(objects[0]["kind"], "point");
        assert_eq!(objects[0]["label"], "A");
        assert_eq!(objects[0]["x"], 1);
        assert_eq!(objects[0]["customFlag"], "keep-me");
        assert_eq!(objects[1]["expr"], "x^2");
        assert_eq!(objects[2]["name"], "a");
        assert!(payload["guidance"]
            .as_str()
            .unwrap()
            .contains("mathboard_upsert"));
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn incremental_upsert_updates_by_id_and_preserves_board_fields() {
        let tmp = temp_dir("incremental");
        let ctx = test_ctx(&tmp);
        let engine = ToolEngine::default();
        {
            let mut doc = ctx.document.write().await;
            doc.math_board = Some(serde_json::json!({
                "version": 9,
                "title": "原画板",
                "objects": [
                    {"id":"p1","kind":"point","x":"0","y":"0"},
                    {"id":"p2","kind":"point","x":"4","y":"0"}
                ],
                "viewport": {"xMin":-8,"xMax":8,"yMin":-5,"yMax":5,"showGrid":false,"showAxes":true,"customViewportField":"keep"},
                "customTopField": {"nested": true}
            }));
        }
        let rev0 = ctx.document.read().await.revision;
        let up = engine
            .execute_one_allowed(
                "tc-math-inc",
                "mathboard_upsert",
                r#"{"objects":[{"id":" p1 ","kind":"point","x":"2","y":"3","label":"A'"},{"id":"seg1","kind":"segment","from":"p1","to":"p2"}],"title":"新标题"}"#,
                &ctx,
                TeachingMode::MathStep,
            )
            .await;
        assert!(!up.is_error, "{}", up.content);
        assert!(up.content.contains("新增 1"));
        assert!(up.content.contains("更新 1"));
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.revision, rev0 + 1);
            let board = doc.math_board.as_ref().unwrap();
            assert_eq!(board["version"], 1, "version is always normalized to 1");
            assert_eq!(board["title"], "新标题");
            assert_eq!(board["customTopField"]["nested"], true);
            let objects = board["objects"].as_array().unwrap();
            assert_eq!(object_ids(&doc), vec!["p1", "p2", "seg1"]);
            assert_eq!(objects[0]["x"], "2");
            assert_eq!(objects[0]["y"], "3");
            assert_eq!(objects[0]["label"], "A'");
            assert_eq!(objects[1], serde_json::json!({"id":"p2","kind":"point","x":"4","y":"0"}));
            assert_eq!(objects[2]["from"], "p1");
            assert_eq!(objects[2]["to"], "p2");
            assert_eq!(board["viewport"]["xMin"], -8);
            assert_eq!(board["viewport"]["showGrid"], false);
            assert_eq!(board["viewport"]["customViewportField"], "keep");
            match up.ui_effect.clone().unwrap() {
                StudyUiEffect::CanvasMutated { focus_target_id, .. } => {
                    assert_eq!(focus_target_id.as_deref(), Some("seg1"));
                }
                other => panic!("expected CanvasMutated, got {other:?}"),
            }
        }

        // replace:true swaps the whole objects array while keeping camera/viewport,
        // title and unknown storage fields untouched.
        let replaced = engine
            .execute_one_allowed(
                "tc-math-replace",
                "mathboard_upsert",
                r#"{"objects":[{"id":"p3","kind":"point","x":0,"y":0}],"replace":true}"#,
                &ctx,
                TeachingMode::MathStep,
            )
            .await;
        assert!(!replaced.is_error, "{}", replaced.content);
        assert!(replaced.content.contains("整体替换"));
        {
            let doc = ctx.document.read().await;
            let board = doc.math_board.as_ref().unwrap();
            assert_eq!(object_ids(&doc), vec!["p3"]);
            assert_eq!(board["version"], 1);
            assert_eq!(board["title"], "新标题");
            assert_eq!(board["viewport"]["xMin"], -8);
            assert_eq!(board["viewport"]["xMax"], 8);
            assert_eq!(board["viewport"]["showGrid"], false);
            assert_eq!(board["viewport"]["customViewportField"], "keep");
            assert_eq!(board["customTopField"]["nested"], true);
            match replaced.ui_effect.clone().unwrap() {
                StudyUiEffect::CanvasMutated { document, focus_target_id } => {
                    assert_eq!(focus_target_id.as_deref(), Some("p3"));
                    assert_eq!(document.math_board, doc.math_board);
                }
                other => panic!("expected CanvasMutated, got {other:?}"),
            }
        }

        // replace:true with an empty array clears the objects but keeps the skeleton.
        let cleared = engine
            .execute_one_allowed(
                "tc-math-clear",
                "mathboard_upsert",
                r#"{"objects":[],"replace":true,"title":null}"#,
                &ctx,
                TeachingMode::MathStep,
            )
            .await;
        assert!(!cleared.is_error, "{}", cleared.content);
        {
            let doc = ctx.document.read().await;
            let board = doc.math_board.as_ref().unwrap();
            assert!(board["objects"].as_array().unwrap().is_empty());
            assert!(board.get("title").is_none());
            assert_eq!(board["version"], 1);
            assert_eq!(board["viewport"]["xMin"], -8);
            assert_eq!(board["customTopField"]["nested"], true);
            match cleared.ui_effect.unwrap() {
                StudyUiEffect::CanvasMutated { document, focus_target_id } => {
                    assert!(focus_target_id.is_none());
                    assert_eq!(document.math_board, doc.math_board);
                }
                other => panic!("expected CanvasMutated, got {other:?}"),
            }
        }
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn upsert_validates_args_atomically_and_rejects_oversized_batches() {
        let tmp = temp_dir("validate");
        let ctx = test_ctx(&tmp);
        let engine = ToolEngine::default();
        let rev0 = ctx.document.read().await.revision;
        let cases: [(&str, &str); 14] = [
            ("{}", "objects"),
            (r#"{"objects":"nope"}"#, "数组"),
            (r#"{"objects":[]}"#, "replace: true"),
            (r#"{"objects":[{"kind":"point"}]}"#, "id"),
            (r#"{"objects":[{"id":"  ","kind":"point"}]}"#, "id"),
            (r#"{"objects":[{"id":"p1"}]}"#, "kind"),
            (r#"{"objects":[{"id":"p1","kind":"hyperbola"}]}"#, "kind"),
            (
                r#"{"objects":[{"id":"p1","kind":"point"},{"id":" p1 ","kind":"point"}]}"#,
                "重复",
            ),
            (r#"{"objects":[{"id":"p1","kind":"point"}],"replace":"yes"}"#, "replace"),
            (r#"{"objects":[{"id":"p1","kind":"point"}],"title":123}"#, "title"),
            (
                r#"{"objects":[{"id":"p1","kind":"point"}],"viewport":{"xMin":"zero"}}"#,
                "VIEWPORT_READ_ONLY",
            ),
            (
                r#"{"objects":[{"id":"p1","kind":"point"}],"viewport":{"keepaspectratio":false}}"#,
                "VIEWPORT_READ_ONLY",
            ),
            (
                r#"{"objects":[{"id":"p1","kind":"point"}],"viewport":{"xMin":10,"xMax":10}}"#,
                "VIEWPORT_READ_ONLY",
            ),
            (
                r#"{"objects":[{"id":"p1","kind":"point"}],"viewport":{"yMin":9,"yMax":-2}}"#,
                "VIEWPORT_READ_ONLY",
            ),
        ];
        for (idx, (args, needle)) in cases.iter().enumerate() {
            let out = engine
                .execute_one_allowed(
                    &format!("tc-math-invalid-{idx}"),
                    "mathboard_upsert",
                    args,
                    &ctx,
                    TeachingMode::MathStep,
                )
                .await;
            assert!(out.is_error, "case {idx} should fail: {args}");
            assert!(
                out.content.contains("INVALID_ARGS"),
                "case {idx}: {}",
                out.content
            );
            assert!(
                out.content.contains(needle),
                "case {idx} missing {needle}: {}",
                out.content
            );
            assert!(out.ui_effect.is_none());
            let doc = ctx.document.read().await;
            assert!(doc.math_board.is_none(), "case {idx} must not create a board");
            assert_eq!(doc.revision, rev0, "case {idx} must not bump revision");
        }

        // A batch whose second element is invalid must not partially apply the first.
        let atomic = engine
            .execute_one_allowed(
                "tc-math-atomic",
                "mathboard_upsert",
                r#"{"objects":[{"id":"good","kind":"point","x":1,"y":1},{"id":"bad","kind":"nope"}]}"#,
                &ctx,
                TeachingMode::MathStep,
            )
            .await;
        assert!(atomic.is_error);
        assert!(ctx.document.read().await.math_board.is_none());

        // More than 200 objects in one call is rejected.
        let too_many: Vec<Value> = (0..201)
            .map(|i| serde_json::json!({"id": format!("p{i}"), "kind": "point", "x": i, "y": 0}))
            .collect();
        let oversized = engine
            .execute_one_allowed(
                "tc-math-too-many",
                "mathboard_upsert",
                &serde_json::json!({"objects": too_many}).to_string(),
                &ctx,
                TeachingMode::MathStep,
            )
            .await;
        assert!(oversized.is_error);
        assert!(oversized.content.contains("200"));
        assert!(ctx.document.read().await.math_board.is_none());

        // Once a board exists, an empty non-replace upsert is still rejected and
        // leaves the board/revision untouched; replace:true is the only way to clear.
        let seeded = engine
            .execute_one_allowed(
                "tc-math-seed",
                "mathboard_upsert",
                r#"{"objects":[{"id":"p1","kind":"point","x":1,"y":1}]}"#,
                &ctx,
                TeachingMode::MathStep,
            )
            .await;
        assert!(!seeded.is_error, "{}", seeded.content);
        let rev1 = ctx.document.read().await.revision;
        let empty_incremental = engine
            .execute_one_allowed("tc-math-empty-inc", "mathboard_upsert", r#"{"objects":[]}"#, &ctx, TeachingMode::MathStep)
            .await;
        assert!(empty_incremental.is_error);
        assert_eq!(ctx.document.read().await.revision, rev1);
        assert_eq!(object_ids(&*ctx.document.read().await), vec!["p1"]);

        let empty_replace = engine
            .execute_one_allowed(
                "tc-math-empty-replace",
                "mathboard_upsert",
                r#"{"objects":[],"replace":true}"#,
                &ctx,
                TeachingMode::MathStep,
            )
            .await;
        assert!(!empty_replace.is_error, "{}", empty_replace.content);
        let doc = ctx.document.read().await;
        assert!(doc.math_board.as_ref().unwrap()["objects"]
            .as_array()
            .unwrap()
            .is_empty());
        assert_eq!(doc.revision, rev1 + 1);
        drop(doc);
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn remove_deletes_dependents_transitively_and_returns_updated_document() {
        let tmp = temp_dir("remove");
        let ctx = test_ctx(&tmp);
        let engine = ToolEngine::default();
        let seed = serde_json::json!({"objects": [
            {"id":"p1","kind":"point","x":0,"y":0},
            {"id":"p2","kind":"point","x":4,"y":0},
            {"id":"p3","kind":"point","x":0,"y":3},
            {"id":"seg","kind":"segment","from":"p1","to":"p2"},
            {"id":"lin","kind":"line","construct":{"type":"parallel","through":"p2","line":"seg"}},
            {"id":"cir","kind":"circle","center":"p1","through":"p2"},
            {"id":"poly","kind":"polygon","vertices":["p1","p2","p3"]},
            {"id":"mid","kind":"point","construct":{"type":"midpoint","a":"p1","b":"p3"}},
            {"id":"ang","kind":"angle","from":"p2","vertex":"p1","to":"p3"},
            {"id":"fn","kind":"function","expr":"x^2"},
            {"id":"mea","kind":"measure","metric":"distance","a":"p2","b":"p3"},
            {"id":"area","kind":"measure","metric":"area","polygon":"poly"}
        ]});
        let seeded = engine
            .execute_one_allowed(
                "tc-math-remove-seed",
                "mathboard_upsert",
                &seed.to_string(),
                &ctx,
                TeachingMode::MathStep,
            )
            .await;
        assert!(!seeded.is_error, "{}", seeded.content);
        let rev_before = ctx.document.read().await.revision;

        let removed = engine
            .execute_one_allowed(
                "tc-math-remove-p1",
                "mathboard_remove",
                r#"{"ids":["p1"]}"#,
                &ctx,
                TeachingMode::MathStep,
            )
            .await;
        assert!(!removed.is_error, "{}", removed.content);
        assert!(removed.content.contains("连带删除 7 个依赖对象"), "{}", removed.content);
        for dependent in ["seg", "lin", "cir", "poly", "mid", "ang", "area"] {
            assert!(removed.content.contains(dependent), "content missing {dependent}");
        }
        let after = ctx.document.read().await.clone();
        assert_eq!(after.revision, rev_before + 1);
        assert_eq!(object_ids(&after), vec!["p2", "p3", "fn", "mea"]);
        match removed.ui_effect.expect("CanvasMutated effect") {
            StudyUiEffect::CanvasMutated {
                document,
                focus_target_id,
            } => {
                assert_eq!(document.revision, rev_before + 1);
                assert_eq!(document.math_board, after.math_board);
                assert_eq!(object_ids(&document), vec!["p2", "p3", "fn", "mea"]);
                assert_eq!(focus_target_id.as_deref(), Some("p2"));
            }
            other => panic!("expected CanvasMutated, got {other:?}"),
        }

        // Unknown ids are reported but do not mutate the board or bump revision.
        let rev_now = after.revision;
        let missing = engine
            .execute_one_allowed(
                "tc-math-remove-missing",
                "mathboard_remove",
                r#"{"ids":["not-there"]}"#,
                &ctx,
                TeachingMode::MathStep,
            )
            .await;
        assert!(!missing.is_error, "{}", missing.content);
        assert!(missing.content.contains("未找到"));
        assert!(missing.content.contains("not-there"));
        assert!(missing.ui_effect.is_none());
        assert_eq!(ctx.document.read().await.revision, rev_now);

        // Whitespace is trimmed; mixed missing + existing ids remove the existing
        // object plus its own dependents (measure `mea` references p2).
        let mixed = engine
            .execute_one_allowed(
                "tc-math-remove-mixed",
                "mathboard_remove",
                r#"{"ids":[" p2 ","not-there"]}"#,
                &ctx,
                TeachingMode::MathStep,
            )
            .await;
        assert!(!mixed.is_error, "{}", mixed.content);
        assert!(mixed.content.contains("not-there"));
        assert!(mixed.content.contains("mea"));
        {
            let doc = ctx.document.read().await;
            assert_eq!(object_ids(&doc), vec!["p3", "fn"]);
            match mixed.ui_effect.clone().unwrap() {
                StudyUiEffect::CanvasMutated { focus_target_id, .. } => {
                    assert_eq!(focus_target_id.as_deref(), Some("p3"));
                }
                other => panic!("expected CanvasMutated, got {other:?}"),
            }
        }

        // Removing the last objects keeps an empty valid board and emits the effect.
        let rev_last = ctx.document.read().await.revision;
        let emptied = engine
            .execute_one_allowed(
                "tc-math-remove-all",
                "mathboard_remove",
                r#"{"ids":["p3","fn"]}"#,
                &ctx,
                TeachingMode::MathStep,
            )
            .await;
        assert!(!emptied.is_error, "{}", emptied.content);
        assert!(emptied.content.contains("当前剩余 0 个对象"));
        let final_doc = ctx.document.read().await.clone();
        assert_eq!(final_doc.revision, rev_last + 1);
        assert!(object_ids(&final_doc).is_empty());
        assert_eq!(final_doc.math_board.as_ref().unwrap()["version"], 1);
        match emptied.ui_effect.unwrap() {
            StudyUiEffect::CanvasMutated {
                document,
                focus_target_id,
            } => {
                assert_eq!(document.math_board, final_doc.math_board);
                assert!(focus_target_id.is_none());
            }
            other => panic!("expected CanvasMutated, got {other:?}"),
        }

        // Argument validation never mutates the board.
        let rev_final = ctx.document.read().await.revision;
        for (idx, args) in [
            "{}",
            r#"{"ids":"p1"}"#,
            r#"{"ids":[]}"#,
            r#"{"ids":["  "]}"#,
            r#"{"ids":["p1", 2]}"#,
        ]
        .iter()
        .enumerate()
        {
            let out = engine
                .execute_one_allowed(
                    &format!("tc-math-remove-invalid-{idx}"),
                    "mathboard_remove",
                    args,
                    &ctx,
                    TeachingMode::MathStep,
                )
                .await;
            assert!(out.is_error, "remove invalid case {idx} should fail");
            assert!(out.content.contains("INVALID_ARGS"));
            assert!(out.ui_effect.is_none());
        }
        assert_eq!(ctx.document.read().await.revision, rev_final);
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn commit_step_and_handover_snapshots_clone_the_working_math_board() {
        let tmp = temp_dir("steps");
        let ctx = test_ctx(&tmp);
        let engine = ToolEngine::default();
        let up = engine
            .execute_one_allowed(
                "tc-m-board-1",
                "mathboard_upsert",
                r#"{"objects":[{"id":"p1","kind":"point","x":1,"y":2}]}"#,
                &ctx,
                TeachingMode::MathStep,
            )
            .await;
        assert!(!up.is_error, "{}", up.content);
        let say = engine
            .execute_one_allowed(
                "tc-m-say",
                "stage_point_and_say",
                r#"{"targetCardId":"p1","bubble":"点 p1 位于坐标 (1, 2)。我们先把它看作平面内的一个自由点，接下来观察它的变化。"}"#,
                &ctx,
                TeachingMode::MathStep,
            )
            .await;
        assert!(!say.is_error, "{}", say.content);
        let committed = engine
            .execute_one_allowed(
                "tc-m-commit",
                "commit_step",
                r#"{"summary":"建立自由点 p1"}"#,
                &ctx,
                TeachingMode::MathStep,
            )
            .await;
        assert!(!committed.is_error, "{}", committed.content);
        let snapshot = match committed.ui_effect.expect("StepCommitted effect") {
            StudyUiEffect::StepCommitted { snapshot } => snapshot,
            other => panic!("expected StepCommitted, got {other:?}"),
        };
        {
            let doc = ctx.document.read().await;
            assert!(snapshot.math_board.is_some());
            assert_eq!(snapshot.math_board, doc.math_board);
            assert_eq!(doc.steps.last().unwrap().math_board, doc.math_board);
        }

        // A later object must not retroactively alter the earlier snapshot.
        let up2 = engine
            .execute_one_allowed(
                "tc-m-board-2",
                "mathboard_upsert",
                r#"{"objects":[{"id":"p2","kind":"point","x":4,"y":2}]}"#,
                &ctx,
                TeachingMode::MathStep,
            )
            .await;
        assert!(!up2.is_error, "{}", up2.content);
        ctx.step_commits_this_turn.store(0, std::sync::atomic::Ordering::SeqCst);
        let handover = engine
            .execute_one_allowed(
                "tc-m-handover",
                "handover_control",
                r#"{"summary":"请学生判断两点距离","prompt":"请想一想 p1 与 p2 之间的距离是多少？"}"#,
                &ctx,
                TeachingMode::MathStep,
            )
            .await;
        assert!(!handover.is_error, "{}", handover.content);
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.steps.len(), 2);
            let first = &doc.steps[0];
            let last = &doc.steps[1];
            assert_eq!(first.math_board.as_ref().unwrap()["objects"].as_array().unwrap().len(), 1);
            assert_eq!(last.math_board, doc.math_board);
            assert_eq!(last.math_board.as_ref().unwrap()["objects"].as_array().unwrap().len(), 2);
        }
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn ai_can_edit_and_clear_semantic_object_colors_without_losing_geometry() {
        let tmp = temp_dir("colors");
        let ctx = test_ctx(&tmp);
        let engine = ToolEngine::default();
        {
            let mut doc = ctx.document.write().await;
            doc.math_board = Some(json!({
                "version": 1,
                "objects": [
                    {"id":"p1","kind":"point","x":"2","y":"3","label":"A","color":"primary","labelOffset":[12,-8]}
                ]
            }));
        }
        let color_only = engine.execute_one_allowed(
            "tc-color-patch", "mathboard_upsert", r#"{"objects":[{"id":"p1","color":"error"}]}"#,
            &ctx, TeachingMode::MathStep,
        ).await;
        assert!(!color_only.is_error, "{}", color_only.content);
        {
            let doc = ctx.document.read().await;
            let p = &doc.math_board.as_ref().unwrap()["objects"][0];
            assert_eq!(p["color"], "error");
            assert_eq!(p["kind"], "point");
            assert_eq!(p["x"], "2");
            assert_eq!(p["y"], "3");
            assert_eq!(p["label"], "A");
            assert_eq!(p["labelOffset"], json!([12, -8]));
        }
        let cleared = engine.execute_one_allowed(
            "tc-color-clear", "mathboard_upsert", r#"{"objects":[{"id":"p1","color":null}]}"#,
            &ctx, TeachingMode::MathStep,
        ).await;
        assert!(!cleared.is_error, "{}", cleared.content);
        assert!(ctx.document.read().await.math_board.as_ref().unwrap()["objects"][0].get("color").is_none());
        let full = engine.execute_one_allowed(
            "tc-color-full", "mathboard_upsert",
            r#"{"objects":[{"id":"p1","kind":"point","x":"2","y":"3","label":"A","color":"secondary"}]}"#,
            &ctx, TeachingMode::MathStep,
        ).await;
        assert!(!full.is_error, "{}", full.content);
        let rev = ctx.document.read().await.revision;
        for (index, invalid) in [r#""red""#, r##""#ff0000""##, "123", "true"].iter().enumerate() {
            let rejected = engine.execute_one_allowed(
                &format!("tc-color-invalid-{index}"), "mathboard_upsert",
                &format!(r#"{{"objects":[{{"id":"p1","color":{invalid}}}]}}"#),
                &ctx, TeachingMode::MathStep,
            ).await;
            assert!(rejected.is_error, "{invalid} must not report success");
            assert!(rejected.content.contains("INVALID_MATHBOARD_COLOR"), "{}", rejected.content);
            assert!(rejected.ui_effect.is_none());
            assert_eq!(ctx.document.read().await.revision, rev);
            assert_eq!(ctx.document.read().await.math_board.as_ref().unwrap()["objects"][0]["color"], "secondary");
        }
        let missing = engine.execute_one_allowed(
            "tc-color-missing", "mathboard_upsert", r#"{"objects":[{"id":"unknown","color":"error"}]}"#,
            &ctx, TeachingMode::MathStep,
        ).await;
        assert!(missing.is_error && missing.content.contains("kind"), "{}", missing.content);
        let replace_partial = engine.execute_one_allowed(
            "tc-color-replace-partial", "mathboard_upsert",
            r#"{"replace":true,"objects":[{"id":"p1","color":"error"}]}"#,
            &ctx, TeachingMode::MathStep,
        ).await;
        assert!(replace_partial.is_error && replace_partial.content.contains("kind"), "{}", replace_partial.content);
        let schema = engine.schemas_for_mode(TeachingMode::MathStep)
            .into_iter().find(|schema| schema.name == "mathboard_upsert").unwrap().parameters.to_string();
        for token in ["\"color\"", "\"primary\"", "\"error\"", "\"muted\""] {
            assert!(schema.contains(token), "mathboard_upsert schema missing {token}");
        }
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn malformed_geometry_is_rejected_atomically_with_actionable_shape_errors() {
        let tmp = temp_dir("shape-validation");
        let ctx = test_ctx(&tmp);
        let engine = ToolEngine::default();
        let seeded = engine
            .execute_one_allowed(
                "tc-shape-seed",
                "mathboard_upsert",
                r#"{"objects":[{"id":"sl_c","kind":"slider","name":"c","min":0,"max":2,"step":0.1,"value":1},{"id":"O","kind":"point","x":0,"y":0}]}"#,
                &ctx,
                TeachingMode::MathStep,
            )
            .await;
        assert!(!seeded.is_error, "{}", seeded.content);
        let before = ctx.document.read().await.clone();
        // Exact failure from the Pad export: a point with label/style only.
        let malformed_point = try_mathboard_upsert(&engine, &ctx, "tc-shape-bad-point", r#"{"objects":[{"id":"P","kind":"point","label":"P","showValue":false,"strokeWidth":1}]}"#).await;
        assert!(malformed_point.is_error, "incomplete point must not report success");
        for needle in ["INVALID_MATHBOARD_OBJECT", "kind=point", "`x`", "`y`", "O"] {
            assert!(malformed_point.content.contains(needle), "missing {needle}: {}", malformed_point.content);
        }
        assert!(malformed_point.ui_effect.is_none());
        // Exact failure from the Pad export: a circle with label/style only.
        let malformed_circle = try_mathboard_upsert(&engine, &ctx, "tc-shape-bad-circle", r#"{"objects":[{"id":"tr1","kind":"circle","label":"截痕","strokeWidth":2}]}"#).await;
        assert!(malformed_circle.is_error);
        for needle in ["INVALID_MATHBOARD_OBJECT", "kind=circle", "`center`", "`radius`", "`through`"] {
            assert!(malformed_circle.content.contains(needle), "missing {needle}: {}", malformed_circle.content);
        }
        // The Pad also overwrote a working slider with only kind/label/strokeWidth.
        let partial_slider = try_mathboard_upsert(&engine, &ctx, "tc-shape-bad-slider", r#"{"objects":[{"id":"sl_c","kind":"slider","label":"r = 3√(1−c²/4)","strokeWidth":2}]}"#).await;
        assert!(partial_slider.is_error);
        for needle in ["INVALID_MATHBOARD_OBJECT", "`min`", "`max`", "`step`", "`value`"] {
            assert!(partial_slider.content.contains(needle), "missing {needle}: {}", partial_slider.content);
        }
        // One bad object poisons the whole batch: the valid new point is not persisted.
        let mixed = try_mathboard_upsert(&engine, &ctx, "tc-shape-mixed", r#"{"objects":[{"id":"P","kind":"point","x":2,"y":1},{"id":"tr1","kind":"circle","label":"截痕"}]}"#).await;
        assert!(mixed.is_error);
        // Geometry-complete but dangling and wrong-kind references also fail closed.
        let dangling = try_mathboard_upsert(&engine, &ctx, "tc-shape-dangling", r#"{"objects":[{"id":"bad-circle","kind":"circle","center":"missing-center","radius":"sqrt(9-c^2/4)"}]}"#).await;
        assert!(dangling.is_error && dangling.content.contains("不存在"), "{}", dangling.content);
        let wrong_kind = try_mathboard_upsert(&engine, &ctx, "tc-shape-wrong-kind", r#"{"objects":[{"id":"bad-circle","kind":"circle","center":"sl_c","radius":2}]}"#).await;
        assert!(wrong_kind.is_error && wrong_kind.content.contains("point"), "{}", wrong_kind.content);
        let after_bad = ctx.document.read().await;
        assert_eq!(after_bad.revision, before.revision);
        assert_eq!(after_bad.math_board, before.math_board);
        drop(after_bad);
        // Complete geometry with valid existing references still applies normally.
        let good = try_mathboard_upsert(&engine, &ctx, "tc-shape-good", r#"{"objects":[{"id":"P","kind":"point","x":"2*cos(c)","y":0},{"id":"tr1","kind":"circle","center":"O","radius":"3*sqrt(1-c^2/4)"}]}"#).await;
        assert!(!good.is_error, "{}", good.content);
        assert!(good.ui_effect.is_some());
        let doc = ctx.document.read().await;
        assert_eq!(object_ids(&doc), vec!["sl_c", "O", "P", "tr1"]);
        let circle = doc.math_board.as_ref().unwrap()["objects"].as_array().unwrap().iter()
            .find(|o| o["id"] == "tr1").unwrap();
        assert_eq!(circle["center"], "O");
        assert_eq!(circle["radius"], "3*sqrt(1-c^2/4)");
        drop(doc);
        let schema = engine.schemas_for_mode(TeachingMode::MathStep)
            .into_iter().find(|schema| schema.name == "mathboard_upsert").unwrap().parameters;
        for field in ["x", "y", "center", "radius", "through", "vertices", "expr", "name", "min", "max", "step", "value", "metric", "construct"] {
            assert!(schema["properties"]["objects"]["items"]["properties"].get(field).is_some(), "schema missing geometry property {field}");
        }
        assert!(schema["properties"]["objects"]["items"]["required"].as_array().unwrap().contains(&json!("id")));
        assert!(!schema["properties"]["objects"]["items"]["required"].as_array().unwrap().contains(&json!("kind")));
        let _ = std::fs::remove_dir_all(tmp);
    }
}
