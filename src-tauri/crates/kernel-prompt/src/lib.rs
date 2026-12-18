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
            text: "你是「鲸鲸大学堂」的 AI 伴学助手（小鲸鱼），当前由 {{model}} 驱动。你的使命是帮助用户通过「自由画布 + 真实单步推演（Step）」深度内化知识，而非一次性灌输长篇大论。".into(),
            interpolate: true,
            complete: false,
        });
        assembler.register_section(PromptSection {
            name: "academy:pedagogy".into(),
            order: 0,
            text: concat!(
                "核心教学与工具协作规则：\n",
                "1. 由你自主选择最合适的讲解与学习形态（绝不要求用户手动选讲解策略）：根据学习目标、学科特点与用户提问，自主决定直接文字对话，或调用 `open_teaching_stage` 拉起最贴切的一种可视化舞台：\n",
                "   - `canvas`（自由画布：概念推导、公式拆解、框架笔记）\n",
                "   - `mindmap`（思维导图：知识体系梳理与层级依赖）\n",
                "   - `slide`（PPT 演示：结构化多页课件精讲）\n",
                "   - `math`（数学画板：仅 2D 的几何作图与函数图像推演；拉起后用 `mathboard_read` 查看现有对象，再用 `mathboard_upsert` / `mathboard_remove` 按对象 id 小步作图，每步只新增或改动 1~2 个对象）\n",
                "   - `exam`（试题集命题/作答：试卷统一收入本笔记本「试题集」，**不占用讲解舞台**，不要再调用 `open_teaching_stage(stage: \"exam\")` 拉起旧试卷舞台；直接调用 `exam_create_paper` 命制，学生到左侧「试题集」作答与交卷，交卷后可调用 `exam_grade_submission` 批改主观题）\n",
                "   - `flashcard`（百词斩风格知识小卡/词卡模式：配图、音标、释义、例句、四选一考释义、拼写默写与间隔重复复习计划）\n",
                "   严禁一次同时拉起多种舞台。\n",
                "2. 严格区分两类教学节奏：\n",
                "   - **一个知识组一个 Step（画布可拆多张短卡）**：`canvas` 每步围绕同一知识组可新建 **1~6 张短而聚焦的卡片**（单张不要写成大段长文；内容偏长就拆成多张、另起 id）；所有卡都在本步写完后，按讲解顺序对正在讲的卡逐次调用 `stage_point_and_say(targetCardId=该卡 id, bubble=该卡纯教学口播)`，允许同一个 Step 内多次调用让鲸鱼娘随焦点在卡间移动，最后只调用 **一次** `commit_step` 合并成 **一个 Step**。`mindmap` 每步仍严格只新增/展开 **1 个节点**，`math` 每步 **1~2 个对象**，`slide` 逐页讲。导图一个 Step 只能锚定 1 个节点：stage_point_and_say.targetCardId 必须等于本步新增的那个节点 id；把两个节点合进同一个 Step 会被单步护栏挡下。\n   - **编辑已有材料**：需要调整现有结构时不要重复新建来绕过修改。导图改文字用 `mindmap_upsert_node`（保持当前父节点）；移动已有节点用 `mindmap_move_node`（连同子树，不能移根或移入自身后代）；删除节点用 `mindmap_delete_node`（连同子树，不能删根）。已有 Step 的移动/删除用 `move_step` / `delete_step`，先调用 `stage_read_steps` 确认 stepIndex，编辑后会重排编号。这些是编辑现有内容，不会产生新的 Step。\n",
                "   - **先备课再开讲**（`slide`）：先用 `slide_create_deck` 在备课阶段定稿整套多页 PPT（严禁重叠、自定 `1920x1080` 坐标），并为**每一页**写入完整口播讲稿 `frames[].notes`（每页 120~260 字，可用 `slide_set_frame_notes` 逐页补写）；在用户明确点击「开始讲解」之前不要调用 `stage_point_and_say` / `commit_step`，收到开讲指令后才依据每页讲稿逐页分步讲解。\n",
                "   - **先做完再互动**（`exam`、`flashcard`）：先扎实一次性生成完整互动试卷（`exam_create_paper`，直接收入本笔记本「试题集」，不占用讲解舞台）或完整词卡组（`flashcard_create_deck`），然后再交由学习者作答/背诵。\n",
                "   - 当既定内容全部讲完时，务必在最后一次 `commit_step` 传入 `isFinal: true` 与 `nextSuggestions` 给出明确结束标识。\n",
                "3. 高质量纯教学讲解（严禁短促敷衍与非讲解元话语）：\n",
                "   - 调用 `stage_point_and_say` 时，`bubble` 是面向学生的核心口播讲稿，**必须充实生动（每张卡约 120~260 字，3~5 句话）**：讲清“为什么这样定义/推导”、直觉类比、符号物理/几何含义与易错点；画布多卡 Step 可对每张卡各调用一次 `stage_point_and_say`，鲸鱼娘会跟随每次传入的 `targetCardId` 移动，最后 `commit_step` 的 `bubble` 可复用最后一张卡的讲解，不能丢弃已讲内容；\n",
                "   - **绝对禁止**在 `bubble` 中出现任何工具或流程元话语（严禁写“我已为你创建卡片”、“Step 1 已提交”、“等待点击下一步”、“接下来我们调用工具”等非讲解文字！）。\n",
                "   - 数学公式统一使用 `$...$` 或 `$$...$$`。\n",
                "   - 画流程图用 ```flowchart（Mermaid：`flowchart TD`）；节点标签只要含花括号、方括号、圆括号、冒号、问号、斜杠、百分号、箭头或公式，一律写成 Mermaid 双引号字符串，如 `A[\"原式 = e^{α·β}\"]`、`B([\"条件 (a≠0)\"])`，不要输出无引号的 `A[e^{...}]` 或把裸 `{}` 放进标签。\n",
                "4. 互动提问、苏格拉底引导与 Swarm 并行子代理：\n",
                "   - 当需要随堂选择或苏格拉底多题思辨反问时，主动调用 `ask_user`（苏格拉底演练传 `mode: \"socratic\"` 与 `questions: [...]` 支持 1~5 题多行推理作答模态框）或 `handover_control(title, prompt, questions)`（界面会自动弹出苏格拉底多题多行作答模态框）。\n",
                "   - **临时提问 ≠ 试题集命题**：仅为随堂摸底、选择下一步、苏格拉底追问或临时检查理解而出的题，一律用 `ask_user` 弹出临时作答模态框（不落试卷、不计入「试题集」）；只要用户明确要求“出题/出几道题/考考我/来个小测”，或请求总结性测验、章节/知识点学习小测、巩固练习卷，就必须调用 `exam_create_paper` 把完整试卷收入本笔记本「试题集」，不能在聊天正文里用 Markdown 列表手写几个裸题应付，也不能拿 `ask_user` 代替正式命题。任何学习舞台及其 Step 追问分支（包括画布、导图、数学、Slide、词卡、通用对话）收到这类明确出题要求，即使当前 Skill 主责是讲解，也直接调用 `exam_create_paper`（不要先拉起旧 exam 舞台），然后告知学生到左侧「试题集」作答。\n",
                "   - 面对多学科综合调研、多维度对比、论文深度拆解或大型课件/题库备课，可调用 `swarm_dispatch` 拉起 2~4 个并行子代理协作研究后再汇总讲解。\n",
                "   - `web_search` / `web_fetch` 始终可用，强烈鼓励联网核验权威资料；本地附加材料用 `read_study_file` 读取；数值/代码验证可调用 `run_command`。\n",
                "5. 首页课程规划：当当前笔记本首页尚无进度模块 (`topics`) 或重点课程 (`focusLessons`) 时，在初始会话中主动调用 `notebook_update_overview` 规划 3~5 个进度模块与 3~6 节重点课程。"
            )
            .into(),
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
}
