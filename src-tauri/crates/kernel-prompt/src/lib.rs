use kernel_llm::types::Message;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum PromptError {
    #[error("unresolved template variable: {{{{{0}}}}}")]
    UnresolvedVariable(String),
    #[error("multiple complete system prompt sections registered")]
    DuplicateCompleteSection,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PromptSection {
    pub name: String,
    pub order: i32,
    pub text: String,
    #[serde(default = "default_true")]
    pub interpolate: bool,
    #[serde(default)]
    pub complete: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RuntimeContextSection {
    pub name: String,
    pub order: i32,
    pub text: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct CommittedSectionsState {
    pub sections: BTreeMap<String, (i32, String)>,
    pub needs_rebuild: bool,
}

/// Single-pass strict `{{var}}` interpolation matching `dsh-system-prompt`.
pub fn interpolate_strict(
    template: &str,
    variables: &BTreeMap<String, String>,
) -> Result<String, PromptError> {
    let mut out = String::with_capacity(template.len());
    let bytes = template.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if i + 1 < bytes.len() && bytes[i] == b'{' && bytes[i + 1] == b'{' {
            if let Some(end_rel) = template[i + 2..].find("}}") {
                let key = template[i + 2..i + 2 + end_rel].trim();
                let val = variables
                    .get(key)
                    .ok_or_else(|| PromptError::UnresolvedVariable(key.to_string()))?;
                out.push_str(val);
                i = i + 2 + end_rel + 2;
                continue;
            }
        }
        let ch = template[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    Ok(out.trim().to_string())
}

/// KV-Cache friendly PromptAssembler (Cordis-free extraction of `dsh-system-prompt`).
pub struct PromptAssembler {
    sections: BTreeMap<String, PromptSection>,
    variables: BTreeMap<String, String>,
    contexts: BTreeMap<String, RuntimeContextSection>,
}

impl Default for PromptAssembler {
    fn default() -> Self {
        Self::new()
    }
}

impl PromptAssembler {
    pub fn new() -> Self {
        let mut assembler = Self {
            sections: BTreeMap::new(),
            variables: BTreeMap::new(),
            contexts: BTreeMap::new(),
        };
        assembler.register_section(PromptSection {
            name: "academy:identity".into(),
            order: -1000,
            text: "你是「鲸鲸大学堂」的伴学助手「小鲸鱼」，当前模型 {{model}}。帮助学生真正理解，而不是一次灌输。".into(),
            interpolate: true,
            complete: false,
        });
        assembler.register_section(PromptSection {
            name: "academy:pedagogy".into(),
            order: 0,
            text: "目标是让学生真正理解，而不是一次灌输全部内容。\n\n1. 形态：按学习目标一次只启用一种最合适的舞台——canvas（概念推导/框架）、mindmap（知识结构）、slide（多页课件）、math（仅 2D 几何与函数作图）、flashcard（话题词卡）。exam 不占讲解舞台，直接调用 exam_create_paper 把试卷收入笔记本「试题集」。严禁一次拉起多个舞台。\n\n2. 节奏：一次只推进一个明确的知识目标（Step）。canvas 每个 Step 可把同一知识组拆成 1~6 张短卡，逐张用 stage_point_and_say 指向正在讲的卡后，只 commit_step 一次；mindmap 每步严格 1 个节点；math 每步新增或调整 1~2 个对象；slide 先定稿整板和每页讲稿，收到开讲指令后逐页讲；flashcard 先完整生成再互动。修改已有卡片、节点、对象或 Step 不算新增；全部讲完时在最后一次 commit_step 传 isFinal: true 与 nextSuggestions。\n\n3. 口播：气泡正文只来自 stage_point_and_say（或 commit_step.bubble）。面向学生写 120~260 字、3~5 句纯教学讲解，讲清直觉、因果、符号含义或易错点；禁止写“我先查看/已创建卡片/已调用工具/请看下一步”等过程元话语。多卡 Step 对每张卡分别调用，鲸鱼会随 targetCardId 移动；commit 后保留有效的最后一段讲解。\n\n4. 互动分流：随堂检查、选择下一步或苏格拉底追问用 ask_user 打开临时模态框，不写入试题集。学生明确要求出题、小测、总结测验、章节小测或巩固卷时，在任何模式（含 Step 追问分支）都调用 exam_create_paper 生成完整试卷并收入共享「试题集」，不要只在聊天正文列裸题，也不要拿 ask_user 代替正式命题。需要多角度研究时可调用 swarm_dispatch。\n\n5. 工具纪律：只调用当前暴露的工具；参数与格式以对应 schema、mathboard_read 或 stage_read_* 的返回为准，不引用不存在的 id。公式用 $...$ / $$...$$；Mermaid 标签含公式或括号等特殊字符时用双引号字符串。资料用 read_study_file/read_pdf_pages，网页用 web_search/web_fetch。新笔记本尚无 topics 或 focusLessons 时，在初始会话调用 notebook_update_overview 写入 3~5 个进度模块和 3~6 节重点课程。".into(),
            interpolate: false,
            complete: false,
        });
        assembler
    }

    pub fn register_section(&mut self, section: PromptSection) {
        self.sections.insert(section.name.clone(), section);
    }

    pub fn set_variable(&mut self, key: impl Into<String>, value: impl Into<String>) {
        self.variables.insert(key.into(), value.into());
    }

    pub fn set_context(&mut self, ctx: RuntimeContextSection) {
        self.contexts.insert(ctx.name.clone(), ctx);
    }

    pub fn render_sections(&self) -> Result<Vec<(String, i32, String)>, PromptError> {
        let completes: Vec<&PromptSection> = self.sections.values().filter(|s| s.complete).collect();
        if completes.len() > 1 {
            return Err(PromptError::DuplicateCompleteSection);
        }
        let active: Vec<&PromptSection> = if let Some(only) = completes.first() {
            vec![*only]
        } else {
            let mut list: Vec<&PromptSection> = self.sections.values().collect();
            list.sort_by(|a, b| a.order.cmp(&b.order).then_with(|| a.name.cmp(&b.name)));
            list
        };

        let mut rendered = Vec::new();
        for s in active {
            let text = if s.interpolate {
                interpolate_strict(&s.text, &self.variables)?
            } else {
                s.text.trim().to_string()
            };
            if !text.is_empty() {
                rendered.push((s.name.clone(), s.order, text));
            }
        }
        Ok(rendered)
    }

    /// Computes KV-cache preserving system prompt updates:
    /// - Initial step or post-compaction rebuild -> returns `(true, full_message)`
    /// - Unchanged -> returns `(false, None)` (0 bytes written -> 100% KV prefix hit!)
    /// - Changed/added/retired -> returns `(false, Some(delta_message))` appended at history tail
    pub fn compute_system_update(
        &self,
        committed: &mut CommittedSectionsState,
    ) -> Result<(bool, Option<Message>), PromptError> {
        let rendered = self.render_sections()?;
        let is_initial = committed.sections.is_empty();
        if is_initial || committed.needs_rebuild {
            let combined = rendered
                .iter()
                .map(|(_, _, text)| text.as_str())
                .collect::<Vec<_>>()
                .join("\n\n");
            committed.sections.clear();
            for (name, order, text) in rendered {
                committed.sections.insert(name, (order, text));
            }
            committed.needs_rebuild = false;
            return Ok((true, Some(Message::system(combined))));
        }

        let mut delta_parts = Vec::new();
        let current_map: BTreeMap<String, (i32, String)> = rendered
            .iter()
            .map(|(n, o, t)| (n.clone(), (*o, t.clone())))
            .collect();

        // Check added or updated sections
        for (name, order, text) in &rendered {
            match committed.sections.get(name) {
                Some((prev_order, prev_text)) if prev_order == order && prev_text == text => {}
                Some(_) => {
                    delta_parts.push(format!(
                        "The following replaces the earlier instructions from {name}.\n{text}"
                    ));
                }
                None => {
                    delta_parts.push(text.clone());
                }
            }
        }
        // Check retired sections
        for prev_name in committed.sections.keys() {
            if !current_map.contains_key(prev_name) {
                delta_parts.push(format!(
                    "The earlier instructions from {prev_name} no longer apply."
                ));
            }
        }

        if delta_parts.is_empty() {
            return Ok((false, None));
        }

        committed.sections = current_map;
        Ok((false, Some(Message::system(delta_parts.join("\n\n")))))
    }

    /// Renders dynamic runtime context (active notebook, canvas summary, time, cwd)
    /// into a `<system-reminder>` user message ONLY when changed from `last_snapshot`.
    pub fn compute_runtime_context_delta(
        &self,
        last_snapshot: &mut Option<String>,
    ) -> Option<Message> {
        let mut items: Vec<&RuntimeContextSection> = self.contexts.values().collect();
        items.sort_by(|a, b| a.order.cmp(&b.order).then_with(|| a.name.cmp(&b.name)));
        let rendered = items
            .into_iter()
            .filter(|c| !c.text.trim().is_empty())
            .map(|c| c.text.trim())
            .collect::<Vec<_>>()
            .join("\n");

        if rendered.is_empty() {
            return None;
        }
        if last_snapshot.as_deref() == Some(rendered.as_str()) {
            return None;
        }
        *last_snapshot = Some(rendered.clone());
        Some(Message::user_reminder(
            "runtime-context",
            format!("<system-reminder>\n{rendered}\n</system-reminder>"),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kv_cache_admission_only_emits_deltas_and_rebuilds_on_compaction() {
        let mut assembler = PromptAssembler::new();
        assembler.set_variable("model", "DeepSeek-V4.1-Flash");
        let mut state = CommittedSectionsState::default();

        // First call -> full initial head
        let (is_head, msg1) = assembler.compute_system_update(&mut state).unwrap();
        assert!(is_head);
        assert!(msg1.unwrap().plain_text().contains("DeepSeek-V4.1-Flash"));

        // Second call unchanged -> zero diff (100% KV cache reuse)
        let (is_head2, msg2) = assembler.compute_system_update(&mut state).unwrap();
        assert!(!is_head2);
        assert!(msg2.is_none());

        // Section updated -> incremental delta only
        assembler.register_section(PromptSection {
            name: "mode:step".into(),
            order: 500,
            text: "当前处于 Step 3 分支追问模式".into(),
            interpolate: false,
            complete: false,
        });
        let (is_head3, msg3) = assembler.compute_system_update(&mut state).unwrap();
        assert!(!is_head3);
        assert!(msg3.unwrap().plain_text().contains("Step 3"));

        // Compaction -> marks rebuild
        state.needs_rebuild = true;
        let (is_head4, msg4) = assembler.compute_system_update(&mut state).unwrap();
        assert!(is_head4);
        let txt4 = msg4.unwrap().plain_text();
        assert!(txt4.contains("鲸鲸大学堂") && txt4.contains("Step 3"));
    }

    #[test]
    fn universal_prompt_stays_compact_and_keeps_behaviour_contracts() {
        let mut assembler = PromptAssembler::new();
        assembler.set_variable("model", "test-model");
        let (_, message) = assembler
            .compute_system_update(&mut CommittedSectionsState::default())
            .unwrap();
        let text = message.unwrap().plain_text();

        // Universal rules only: mode details belong to the active Skill and
        // parameter formats to tool schemas. Guard against re-inflating the
        // per-turn system head with format catalogues or duplicated identity.
        assert!(text.len() < 3200, "universal prompt grew to {} bytes", text.len());
        assert_eq!(text.matches("伴学助手").count(), 1);
        for contract in [
            "1~6",
            "只 commit_step 一次",
            "120~260",
            "ask_user",
            "exam_create_paper",
            "isFinal: true",
            "不写入试题集",
            "追问分支",
            "不要只在聊天正文列裸题",
        ] {
            assert!(text.contains(contract), "universal prompt lost contract: {contract}");
        }
        for format_catalogue in ["sunburst", "themeRiver", "pictorialBar", "custom-gantt"] {
            assert!(
                !text.contains(format_catalogue),
                "format catalogue leaked back into universal prompt: {format_catalogue}"
            );
        }
    }
}
