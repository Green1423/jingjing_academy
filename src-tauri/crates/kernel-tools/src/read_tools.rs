use kernel_vault::models::{
    CanvasCard, CanvasDocument, CanvasEdge, MindmapNode, SlideBlockContent, SlideDeck,
};
use serde_json::{json, Value};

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
                "stepBadge": c.step_badge,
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

fn serialize_slide_deck(deck: &SlideDeck, frame_index: Option<usize>) -> Value {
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
                        "content": content,
                    })
                })
                .collect();
            json!({
                "frameIndex": idx,
                "id": frame.id,
                "title": frame.title,
                "notes": frame.notes,
                "blocks": blocks,
            })
        })
        .collect();
    json!({
        "id": deck.id,
        "title": deck.title,
        "frameCount": deck.frames.len(),
        "frames": frames,
    })
}

pub fn execute_stage_read_slides(doc: &CanvasDocument, args: &Value) -> String {
    let frame_idx = args
        .get("frameIndex")
        .and_then(|v| v.as_u64())
        .map(|n| n as usize);
    serde_json::to_string_pretty(&serialize_slide_deck(&doc.slide_deck, frame_idx))
        .unwrap_or_else(|_| "{}".into())
}

pub fn execute_stage_read_exam(doc: &CanvasDocument) -> String {
    let Some(paper) = &doc.exam_paper else {
        return json!({ "hasExam": false, "message": "当前会话尚未创建试卷。" }).to_string();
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
        if let Some(sess) = doc
            .sessions
            .iter()
            .find(|s| s.id == target_sid || s.title.contains(target_sid))
        {
            let stage_payload = if let Some(sd) = &sess.stage_data {
                json!({
                    "cards": summarize_cards_json(&sd.cards, None),
                    "edges": summarize_edges_json(&sd.edges),
                    "mindmap": {
                        "title": sd.mindmap.title,
                        "root": serialize_mindmap_node(&sd.mindmap.root, 0),
                    },
                    "slides": serialize_slide_deck(&sd.slide_deck, None),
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

    let ann_dir = workspace_root.join("annotations");
    let sources: Vec<Value> = doc
        .sources
        .iter()
        .map(|src| {
            let ann_path = ann_dir.join(format!("{}.json", src.id));
            let mut highlight_count = 0usize;
            let mut note_count = 0usize;
            let mut stroke_count = 0usize;
            if let Ok(raw) = std::fs::read_to_string(&ann_path) {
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
        "topics": doc.topics,
        "focusLessons": doc.focus_lessons,
        "sessions": sessions,
        "sources": sources,
        "currentStageCounts": {
            "cards": doc.cards.len(),
            "edges": doc.edges.len(),
            "inkStrokes": doc.ink_strokes.len(),
            "slideFrames": doc.slide_deck.frames.len(),
            "steps": doc.steps.len(),
            "hasExam": doc.exam_paper.is_some(),
            "hasFlashcards": doc.flashcard_deck.is_some(),
        }
    }))
    .unwrap_or_else(|_| "{}".into())
}
