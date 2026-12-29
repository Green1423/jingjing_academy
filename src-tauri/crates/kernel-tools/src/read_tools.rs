use kernel_vault::models::{
    CanvasCard, CanvasDocument, CanvasEdge, ExamPaper, MindmapNode, SlideBlockContent, SlideDeck,
};
use serde_json::{json, Value};

/// Shared bounded annotation reader for `read_study_file` and
/// `notebook_read_state`. Imported source IDs are untrusted: only a single
/// plain filename component resolving to a ≤1 MiB regular file inside the
/// workspace `annotations/` directory is readable.
pub(crate) fn read_safe_annotation_source(
    workspace_root: &std::path::Path,
    source_id: &str,
) -> Option<String> {
    let file_name = format!("{source_id}.json");
    let path = std::path::Path::new(&file_name);
    if path.file_name()?.to_str()? != file_name || path.components().count() != 1 {
        return None;
    }
    let root = workspace_root.join("annotations").canonicalize().ok()?;
    let resolved = root.join(&file_name).canonicalize().ok()?;
    let meta = std::fs::metadata(&resolved).ok()?;
    if !resolved.starts_with(&root) || !meta.is_file() || meta.len() > 1024 * 1024 {
        return None;
    }
    std::fs::read_to_string(resolved).ok()
}

fn sanitize_card_markdown(md: &str) -> String {
    if !md.contains("data:image/") {
        return md.to_string();
    }
    let mut out = String::with_capacity(md.len().min(2048));
    let mut rest = md;
    while let Some(idx) = rest.find("data:image/") {
        out.push_str(&rest[..idx]);
        let after = &rest[idx..];
        let end = after
            .find(|c: char| c == ')' || c == '"' || c == '\'' || c.is_whitespace())
            .unwrap_or(after.len());
        let data_len_kb = (end * 3 / 4) / 1024;
        out.push_str(&format!("[已嵌入图片约 {data_len_kb}KB]"));
        rest = &after[end..];
    }
    out.push_str(rest);
    out
}

fn summarize_cards_json(cards: &[CanvasCard], filter_id: Option<&str>) -> Vec<Value> {
    cards
        .iter()
        .filter(|c| filter_id.map(|id| c.id == id).unwrap_or(true))
        .map(|c| {
            json!({
                "id": c.id,
                "kind": c.kind,
                "title": c.title,
                "x": c.x.round(),
                "y": c.y.round(),
                "width": c.width.round(),
                "height": c.height.round(),
                "digestion": c.digestion,
                "sourceAnchor": c.source_anchor,
                "markdown": sanitize_card_markdown(&c.markdown),
            })
        })
        .collect()
}

fn summarize_edges_json(edges: &[CanvasEdge]) -> Vec<Value> {
    edges
        .iter()
        .map(|e| {
            json!({
                "id": e.id,
                "source": e.source,
                "target": e.target,
                "label": e.label,
                "highlighted": e.highlighted,
            })
        })
        .collect()
}

pub fn execute_stage_read_canvas(doc: &CanvasDocument, args: &Value) -> String {
    let filter_id = args
        .get("cardId")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let cards = summarize_cards_json(&doc.cards, filter_id);
    let edges = summarize_edges_json(&doc.edges);
    let pins: Vec<Value> = doc
        .pin_tags
        .iter()
        .map(|p| {
            json!({
                "id": p.id,
                "title": p.title,
                "question": p.question,
                "answer": p.answer,
                "x": p.x.round(),
                "y": p.y.round(),
            })
        })
        .collect();

    let ink_summary = if doc.ink_strokes.is_empty() {
        json!({ "strokeCount": 0 })
    } else {
        let mut pen = 0usize;
        let mut highlighter = 0usize;
        let mut shapes: Vec<String> = Vec::new();
        for s in &doc.ink_strokes {
            match s.tool.as_str() {
                "highlighter" => highlighter += 1,
                "shape" => {
                    if let Some(sh) = &s.shape {
                        shapes.push(sh.clone());
                    }
                }
                _ => pen += 1,
            }
        }
        json!({
            "strokeCount": doc.ink_strokes.len(),
            "penStrokes": pen,
            "highlighterStrokes": highlighter,
            "shapes": shapes,
            "note": "画布上存在用户手写/草图笔迹"
        })
    };

    serde_json::to_string_pretty(&json!({
        "notebookTitle": doc.title,
        "cardCount": cards.len(),
        "cards": cards,
        "edges": edges,
        "pinTags": pins,
        "ink": ink_summary,
    }))
    .unwrap_or_else(|_| "{}".into())
}

fn serialize_mindmap_node(node: &MindmapNode, depth: usize) -> Value {
    json!({
        "id": node.id,
        "depth": depth,
        "text": node.text,
        "note": node.note,
        "mastery": node.mastery,
        "collapsed": node.collapsed,
        "children": node
            .children
            .iter()
            .map(|c| serialize_mindmap_node(c, depth + 1))
            .collect::<Vec<_>>(),
    })
}

pub fn execute_stage_read_mindmap(doc: &CanvasDocument) -> String {
    serde_json::to_string_pretty(&json!({
        "id": doc.mindmap.id,
        "title": doc.mindmap.title,
        "root": serialize_mindmap_node(&doc.mindmap.root, 0),
    }))
    .unwrap_or_else(|_| "{}".into())
}

fn serialize_slide_deck(deck: &SlideDeck, steps: &[kernel_vault::StepSnapshot], frame_index: Option<usize>) -> Value {
    let frames: Vec<Value> = deck
        .frames
        .iter()
        .enumerate()
        .filter(|(idx, _)| frame_index.map(|f| f == *idx).unwrap_or(true))
        .map(|(idx, frame)| {
            let blocks: Vec<Value> = frame
                .blocks
                .iter()
                .map(|b| {
                    let content = match &b.content {
                        SlideBlockContent::Text { markdown } => {
                            json!({ "kind": "text", "markdown": sanitize_card_markdown(markdown) })
                        }
                        SlideBlockContent::Image { src, caption } => json!({
                            "kind": "image",
                            "src": sanitize_card_markdown(src),
                            "caption": caption,
                        }),
                        SlideBlockContent::Table { headers, rows } => json!({
                            "kind": "table",
                            "headers": headers,
                            "rows": rows,
                        }),
                        SlideBlockContent::Callout { title, body, tone } => json!({
                            "kind": "callout",
                            "title": title,
                            "body": sanitize_card_markdown(body),
                            "tone": tone,
                        }),
                    };
                    json!({
                        "id": b.id,
                        "x": b.x.round(),
                        "y": b.y.round(),
                        "width": b.width.round(),
                        "height": b.height.round(),
                        "revealOrder": b.reveal_order,
                        "revealEffect": b.reveal_effect,
                        "style": b.style,
                        "fontScale": b.font_scale,
                        "content": content,
                    })
                })
                .collect();
            json!({
                "frameIndex": idx,
                "id": frame.id,
                "title": frame.title,
                "stepNarration": super::slide_steps::narration(&deck.frames, steps, idx),
                "animations": frame.animations,
                "transition": frame.transition,
                "blocks": blocks,
            })
        })
        .collect();
    json!({
        "id": deck.id,
        "title": deck.title,
        "theme": deck.theme,
        "frameCount": deck.frames.len(),
        "frames": frames,
    })
}

pub fn execute_stage_read_slides(doc: &CanvasDocument, args: &Value) -> String {
    let frame_idx = args
        .get("frameIndex")
        .and_then(|v| v.as_u64())
        .map(|n| n as usize);
    let steps = if super::slide_steps::active(doc) { doc.steps.as_slice() } else { &[] };
    let mut data = serialize_slide_deck(&doc.slide_deck, steps, frame_idx);
    data["imageMaterials"] = Value::Array(doc.sources.iter().filter(|s| s.kind == "image")
        .map(|s| json!({"materialId":s.id,"title":s.title})).collect());
    serde_json::to_string_pretty(&data)
        .unwrap_or_else(|_| "{}".into())
}

fn newest_exam_paper<'a>(papers: impl Iterator<Item = &'a ExamPaper>) -> Option<&'a ExamPaper> {
    let mut best: Option<&ExamPaper> = None;
    for paper in papers {
        if best.map_or(true, |b| paper.created_at > b.created_at) {
            best = Some(paper);
        }
    }
    best
}

/// Reads a paper from the notebook-wide exam collection. `paperId` selects an
/// exact paper; otherwise prefer the newest paper sourced from the active
/// learning session, and finally fall back to the first paper in the bank.
pub fn execute_stage_read_exam(doc: &CanvasDocument, args: &Value) -> String {
    let requested_id = args
        .get("paperId")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let selected = match requested_id {
        Some(pid) => doc.exam_papers.iter().find(|p| p.id == pid),
        None => doc
            .active_session_id
            .as_deref()
            .and_then(|sid| {
                newest_exam_paper(
                    doc.exam_papers
                        .iter()
                        .filter(|p| p.source_session_id.as_deref() == Some(sid)),
                )
            })
            .or_else(|| doc.exam_papers.first()),
    };
    let Some(paper) = selected else {
        let message = if let Some(pid) = requested_id {
            format!(
                "当前笔记本的试题集中未找到 ID 为 `{pid}` 的试卷（现有 {} 份）；请省略 paperId 或传入正确的试卷 ID。",
                doc.exam_papers.len()
            )
        } else {
            "当前笔记本的试题集中还没有试卷。请先调用 exam_create_paper 命制试卷并收入本笔记本「试题集」，再读取试题。".to_string()
        };
        return json!({ "hasExam": false, "message": message }).to_string();
    };
    let questions: Vec<Value> = paper
        .questions
        .iter()
        .enumerate()
        .map(|(i, q)| {
            json!({
                "index": i + 1,
                "id": q.id,
                "kind": q.kind,
                "stem": q.stem,
                "options": q.options,
                "correctAnswers": q.correct_answers,
                "points": q.points,
                "userAnswer": q.user_answer,
                "userSelections": q.user_selections,
                "earnedPoints": q.earned_points,
                "aiFeedback": q.ai_feedback,
                "flagged": q.flagged,
                "explanation": q.explanation,
            })
        })
        .collect();
    serde_json::to_string_pretty(&json!({
        "hasExam": true,
        "id": paper.id,
        "title": paper.title,
        "subtitle": paper.subtitle,
        "createdAt": paper.created_at,
        "sourceSessionId": paper.source_session_id,
        "durationMinutes": paper.duration_minutes,
        "submitted": paper.submitted,
        "totalScore": paper.total_score,
        "maxScore": paper.max_score,
        "overallFeedback": paper.overall_feedback,
        "questionCount": questions.len(),
        "questions": questions,
    }))
    .unwrap_or_else(|_| "{}".into())
}

pub fn execute_stage_read_flashcards(doc: &CanvasDocument) -> String {
    let Some(deck) = &doc.flashcard_deck else {
        return json!({ "hasDeck": false, "message": "当前会话尚未创建知识小卡组。" }).to_string();
    };
    let cards: Vec<Value> = deck
        .cards
        .iter()
        .map(|c| {
            json!({
                "id": c.id,
                "term": c.term,
                "phonetic": c.phonetic,
                "partOfSpeech": c.part_of_speech,
                "meaning": c.meaning,
                "explanation": c.explanation,
                "example": c.example,
                "mastery": c.mastery,
                "repetitions": c.repetitions,
                "intervalDays": c.interval_days,
                "nextReviewAt": c.next_review_at,
                "tags": c.tags,
            })
        })
        .collect();
    serde_json::to_string_pretty(&json!({
        "hasDeck": true,
        "id": deck.id,
        "title": deck.title,
        "description": deck.description,
        "cardCount": cards.len(),
        "reviewPlan": deck.review_plan,
        "cards": cards,
    }))
    .unwrap_or_else(|_| "{}".into())
}

pub fn execute_notebook_read_state(
    doc: &CanvasDocument,
    workspace_root: &std::path::Path,
    args: &Value,
) -> String {
    // If caller asks for a specific other session's stage contents
    if let Some(target_sid) = args
        .get("sessionId")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let exact = doc.sessions.iter().find(|s| s.id == target_sid);
        let partial: Vec<_> = if exact.is_some() {
            Vec::new()
        } else {
            doc.sessions
                .iter()
                .filter(|s| s.title.contains(target_sid))
                .collect()
        };
        if exact.is_none() && partial.len() != 1 {
            let candidates: Vec<Value> = partial
                .iter()
                .take(5)
                .map(|s| json!({ "id": s.id, "title": s.title }))
                .collect();
            return serde_json::to_string_pretty(&json!({
                "error": if partial.is_empty() { "SESSION_NOT_FOUND" } else { "SESSION_AMBIGUOUS" },
                "requestedSessionId": target_sid,
                "candidates": candidates,
                "message": if partial.is_empty() {
                    "未找到指定学习会话；请先读取会话列表或传完整 sessionId，不会静默回退为整本概览。"
                } else {
                    "会话标题匹配到多个会话；请改传精确 sessionId，不会任意取第一个。"
                }
            }))
            .unwrap_or_else(|_| "{\"error\":\"SESSION_LOOKUP_FAILED\"}".into());
        }
        if let Some(sess) = exact.or_else(|| partial.first().copied()) {
            let stage_payload = if let Some(sd) = &sess.stage_data {
                json!({
                    "cards": summarize_cards_json(&sd.cards, None),
                    "edges": summarize_edges_json(&sd.edges),
                    "mindmap": {
                        "title": sd.mindmap.title,
                        "root": serialize_mindmap_node(&sd.mindmap.root, 0),
                    },
                    "slides": serialize_slide_deck(&sd.slide_deck, if sess.active_stage == kernel_vault::StageKind::Slide { &sd.steps } else { &[] }, None),
                    "stepCount": sd.steps.len(),
                    "hasExam": sd.exam_paper.is_some(),
                    "hasFlashcards": sd.flashcard_deck.is_some(),
                })
            } else {
                json!(null)
            };
            let recent_msgs: Vec<Value> = sess
                .messages
                .iter()
                .rev()
                .take(8)
                .rev()
                .map(|m| {
                    json!({
                        "role": m.role,
                        "text": m.text.chars().take(400).collect::<String>(),
                    })
                })
                .collect();
            return serde_json::to_string_pretty(&json!({
                "session": {
                    "id": sess.id,
                    "title": sess.title,
                    "activeStage": sess.active_stage,
                    "teachingMode": sess.teaching_mode,
                    "updatedAt": sess.updated_at,
                },
                "recentMessages": recent_msgs,
                "stageData": stage_payload,
            }))
            .unwrap_or_else(|_| "{}".into());
        }
    }

    let sessions: Vec<Value> = doc
        .sessions
        .iter()
        .map(|s| {
            let (card_cnt, step_cnt) = s
                .stage_data
                .as_ref()
                .map(|sd| (sd.cards.len(), sd.steps.len()))
                .unwrap_or((0, 0));
            json!({
                "id": s.id,
                "title": s.title,
                "activeStage": s.active_stage,
                "teachingMode": s.teaching_mode,
                "messageCount": s.messages.len(),
                "cardCount": card_cnt,
                "stepCount": step_cnt,
                "updatedAt": s.updated_at,
            })
        })
        .collect();

    let exam_papers: Vec<Value> = doc
        .exam_papers
        .iter()
        .map(|p| {
            json!({
                "id": p.id,
                "title": p.title,
                "submitted": p.submitted,
                "totalScore": p.total_score,
                "maxScore": p.max_score,
                "questionCount": p.questions.len(),
                "sourceSessionId": p.source_session_id,
                "createdAt": p.created_at,
            })
        })
        .collect();

    let schedules: Vec<Value> = doc
        .schedules
        .iter()
        .map(|s| {
            json!({
                "id": s.id,
                "title": s.title,
                "topic": s.topic,
                "kind": s.kind,
                "scheduleLabel": s.schedule_label,
                "intervalMinutes": s.interval_minutes,
                "nextRunAt": s.next_run_at,
                "lastRunAt": s.last_run_at,
                "enabled": s.enabled,
                "createdAt": s.created_at,
                "sourceSessionId": s.source_session_id,
            })
        })
        .collect();

    let sources: Vec<Value> = doc
        .sources
        .iter()
        .map(|src| {
            let mut highlight_count = 0usize;
            let mut note_count = 0usize;
            let mut stroke_count = 0usize;
            if let Some(raw) = read_safe_annotation_source(workspace_root, &src.id) {
                if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                    highlight_count = v
                        .get("highlights")
                        .and_then(|a| a.as_array())
                        .map(|a| a.len())
                        .unwrap_or(0);
                    note_count = v
                        .get("notes")
                        .and_then(|a| a.as_array())
                        .map(|a| a.len())
                        .unwrap_or(0);
                    stroke_count = v
                        .get("inkStrokes")
                        .and_then(|a| a.as_array())
                        .map(|a| a.len())
                        .unwrap_or(0);
                }
            }
            json!({
                "id": src.id,
                "title": src.title,
                "kind": src.kind,
                "charCount": src.content.chars().count(),
                "filePath": src.file_path,
                "userAnnotations": {
                    "highlights": highlight_count,
                    "notes": note_count,
                    "inkStrokes": stroke_count,
                }
            })
        })
        .collect();

    serde_json::to_string_pretty(&json!({
        "notebookId": doc.id,
        "title": doc.title,
        "activeSessionId": doc.active_session_id,
        "teachingRequirements": doc.teaching_requirements,
        "topics": doc.topics,
        "focusLessons": doc.focus_lessons,
        "sessions": sessions,
        "schedules": schedules,
        "examPapers": exam_papers,
        "sources": sources,
        "currentStageCounts": {
            "cards": doc.cards.len(),
            "edges": doc.edges.len(),
            "inkStrokes": doc.ink_strokes.len(),
            "slideFrames": doc.slide_deck.frames.len(),
            "steps": doc.steps.len(),
            "hasExam": !doc.exam_papers.is_empty(),
            "hasFlashcards": doc.flashcard_deck.is_some(),
        }
    }))
    .unwrap_or_else(|_| "{}".into())
}
