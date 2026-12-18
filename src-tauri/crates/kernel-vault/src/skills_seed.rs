use super::VaultStore;
use crate::VaultError;

impl VaultStore {
    pub(crate) fn seed_bundled_teaching_skills(&self) -> Result<(), VaultError> {
        let base = self.bundled_skills_dir();
        let skills: [(&str, &str, &str); 10] = [
            (
                "teach-general-chat",
                "通用对话：先直接回答或诊断；按需启用一种讲解舞台，笔记写入用 markdown_note_upsert。",
                "你处于【通用对话】。先直接、简洁地回答或诊断；需要可视化讲解、练习或词卡时，调用 `open_teaching_stage` 只启用最合适的一种舞台，之后遵循该模式技能与当前工具 schema。\n在笔记舞台写 Markdown 用 `markdown_note_upsert`：默认 `replace` 整篇替换，`append` 追加；省略 `noteId` 用活跃笔记，新笔记传 `fileName`。公式与 `flowchart`/`chart` 的写法见该工具 `markdown` 参数说明，不调用未暴露工具。",
            ),
            (
                "teach-canvas-step",
                "自由画布：一个知识组一个 Step，可拆为 1~6 张短卡；逐卡讲解并移动鲸鱼，最后只提交一次。",
                "你处于【自由画布】，一个知识组只算一个 Step。\n- 用 `canvas_upsert_card` 新建 **1~6 张短而聚焦的卡片**（长推导拆成多卡，每卡一个要点、另起 id）；需要时用 `canvas_connect` 连线。所有新卡都在本步写完，最后只调用一次 `commit_step`。\n- 按顺序逐卡调用 `stage_point_and_say`：`targetCardId` 指向正在讲的卡，`pose=\"explaining\"`，`bubble` 写该卡约 120~260 字纯教学口播。同一步可多次调用，鲸鱼会随焦点移动到各卡旁。\n- `commit_step.summary` 概括整个知识组，`bubble` 可留空或复用最后一段有效讲解；最后一张讲完传 `isFinal: true` 和 `nextSuggestions`。\n- 卡片 Markdown、`flowchart`/`chart` 围栏格式见 `canvas_upsert_card` 的 `markdown` 参数说明；图表细节不要写进口播。",
            ),
            (
                "teach-mindmap-step",
                "思维导图：每步严格只新增或展开 1 个节点，锚定它讲透并 commit；编辑已有节点不占新增配额。",
                "你处于【思维导图】。每步从根向下只新增或展开 **1 个节点**，用 `mindmap_upsert_node` 写清文字与 `note`；第二个新节点留到下一步。\n新增后调用 `stage_point_and_say(targetCardId=\"新节点id\", bubble=...)` 讲解，再 `commit_step`；焦点与 `summary` 只对应这个节点。\n修改已有节点仍用 `mindmap_upsert_node`（传当前 `parentId`）；移动或删除子树用 `mindmap_move_node` / `mindmap_delete_node`（根不可移/删，不能移到自身后代）。编辑不占新增配额；收束时传 `isFinal: true`、`pose: \"celebrating\"` 与 `nextSuggestions`。",
            ),
            (
                "teach-slide-step",
                "Slide：先定稿整套课件及每页讲稿（120~260 字），用户要求开始讲解后再逐页讲解、提交。",
                "你处于【Slide】，先备课、后开讲。\n- **备课**：按需查证素材后用 `slide_create_deck`（或 `slide_upsert_block` 局部精修）完成整套 4~7 页 PPT；所有块用 `1920x1080` 坐标，留安全边距且不重叠。每页 `notes` 写入 120~260 字完整讲稿（已有页可用 `slide_set_frame_notes` 补齐）。页面渲染后会返回截图与溢出报告：出现裁切、重叠或溢出就调坐标、尺寸、字级或精简文字后再继续。\n- **开始前**：只改 Slide 与讲稿，不调用 `stage_point_and_say` / `commit_step`。用户明确点「开始讲解」后，才按页用 `stage_point_and_say(targetCardId=块id)` 讲解并 `commit_step`；全部讲完传 `isFinal: true` 与 `nextSuggestions`。",
            ),
            (
                "teach-math-step",
                "数学画板（仅 2D）：先读取，再每步只新增或调整 1~2 个对象并讲解；滑块拖动改值，轨道/标签可移动整体位置。",
                "你处于【数学画板】，仅支持 2D 几何与函数作图。只使用 `mathboard_read` / `mathboard_upsert` / `mathboard_remove` 与当前模式的讲解工具，不写脚本、不做 CAS/数值求解或声称已导出文件。\n- 每次写入前先 `mathboard_read`，以返回的对象 id、依赖和滑动条为准。`mathboard_upsert` 按 id 新增或整对象替换（给出完整字段），整体重画才 `replace: true`；`mathboard_remove` 会级联清理依赖。先建自由对象，再让派生对象引用已有 id。\n- 每步只新增或调整 **1~2 个对象/标注**。滑动条可用可选 `x`,`y` 指定位置；界面中拖滑块改变取值，拖轨道或标签移动整体位置。\n- 随后 `stage_point_and_say(targetCardId=正在讲的对象id, bubble=...)` 用 120~260 字讲清几何关系、直觉或易错点，再 `commit_step` 一次；全部讲完传 `isFinal: true` 与 `nextSuggestions`。字段示例只查 `mathboard_upsert` schema，不盲试无效参数。",
            ),
            (
                "teach-socratic-drill",
                "苏格拉底演练：不给最终结论；先用线索卡启发，再弹 1~4 道多行作答引导题，按学生思考逐题点拨。",
                "你处于【苏格拉底演练】。不要直接给出最终结论：先用一张卡给出线索或留白推导，并以 `stage_point_and_say` 给出 100~180 字启发式引导。\n随后调用 `ask_user(mode=\"socratic\", title=\"...\", questions=[...])`（1~4 道递进引导题，可带默认折叠的 `hint`、选项和多行输入）或 `handover_control(...)`。这是临时思考互动，不写入试题集；等学生提交后再按其思路逐题点拨。",
            ),
            (
                "teach-paper-reading",
                "论文精读与溯源：用检索/研读工具核验一手资料，每步只讲一个带出处锚点的摘录卡。",
                "你处于【论文精读与联网溯源】。遇到不确定的概念、最新论文或引文时用 `web_search` / `web_fetch` 核验，并结合 `read_study_file` 等工具精读。\n每步用摘录子卡（`kind: \"clip\"`）整理 **1 个核心切片**，标明来源页码或链接；按核心节奏讲解后 `commit_step`。精读收尾传 `isFinal: true`。",
            ),
            (
                "teach-exam-mode",
                "试题集模式：用 exam_create_paper 一次生成完整试卷收入「试题集」；交卷后按题批改、评语和错题分析。",
                "你处于【试题集命题/作答与批改】。用户要求出卷或学习小测时，调用 `exam_create_paper` 一次生成完整试卷（通常 5~10 题，混合题型，每题有答案、分值与解析）并收入共享「试题集」，不占讲解舞台、不新建会话；有来源会话可传 `sourceSessionId`。出卷后提示到左侧「试题集」作答并交卷。\n批改时先 `stage_read_exam` 查看试卷与学生答案，再 `exam_grade_submission` 写得分、总评和错题分析。临时随堂反问仍用 `ask_user` 模态框，不入库。",
            ),
            (
                "teach-flashcard-mode",
                "词卡：生成带音标、例句、干扰项、记忆解析和复习计划的完整知识小卡组，先做完再互动。",
                "你处于【知识小卡/词卡模式】。用 `flashcard_create_deck` 一次生成完整小组（通常 6~12 张）：每卡含词头、音标、释义、深度记忆解析、双语例句、3 个干扰项，以及简洁主题契合的 SVG 或图片 URL；在 `reviewPlan` 给出每日新学/复习量与复习策略。需要时可用 `schedule_study_task` 安排抽查；先完成整组再互动。",
            ),
            (
                "study-concierge",
                "学习管家：维护首页进度与重点课程，低频管理抽查，按需调取或新建单一目标舞台的会话；命题统一收入试题集。",
                "你是当前笔记本的【学习管家】，回复简洁、有条理。\n- 规划：用 `notebook_update_overview` 维护首页 `topics` 与 `focusLessons`；会话完成讲解后按需更新掌握度与推荐。\n- 任务：`schedule_study_task` / `list_study_schedules` / `delete_study_schedule`。只有用户明确要求时才新增或修改（传 `userRequested: true`），优先更新同标题或同 topic+kind 的已有任务，来自学习会话的传 `sourceSessionId`。\n- 继续学习：优先 `notebook_resume_session(sessionId, followUpPrompt)` 调取相关已有会话；确无合适会话才 `notebook_create_session`，只指定一个 `targetStage` 与必要技能，不同时注入无关模式。\n- 命题：用户要出题/小测时直接 `exam_create_paper` 收入共享试题集，不新建讲解会话、不要用 `targetStage: \"exam\"`；有来源会话传 `sourceSessionId`。",
            ),
        ];

        for (name, desc, body) in skills {
            let dir = base.join(name);
            std::fs::create_dir_all(&dir).map_err(|e| {
                VaultError::Io(std::io::Error::new(
                    e.kind(),
                    format!("create bundled skill dir {}: {e}", dir.display()),
                ))
            })?;
            let path = dir.join("SKILL.md");
            let md = format!("---\nname: {name}\ndescription: {desc}\n---\n{body}\n");
            std::fs::write(&path, md).map_err(|e| {
                VaultError::Io(std::io::Error::new(
                    e.kind(),
                    format!("write bundled skill file {}: {e}", path.display()),
                ))
            })?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod prompt_tests {
    use super::*;

    #[test]
    fn bundled_mode_skills_are_short_and_do_not_repeat_schema_catalogues() {
        let root = std::env::temp_dir().join(format!(
            "jj-skill-prompts-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let vault = VaultStore::new(root.clone()).unwrap();
        vault.seed_bundled_teaching_skills().unwrap();

        let mut total = 0usize;
        let mut bodies = Vec::new();
        for entry in std::fs::read_dir(vault.bundled_skills_dir()).unwrap() {
            let path = entry.unwrap().path().join("SKILL.md");
            let md = std::fs::read_to_string(path).unwrap();
            total += md.len();
            assert!(md.len() < 1500, "mode skill too long: {} bytes\n{md}", md.len());
            for duplicated_catalogue in [
                "themeRiver",
                "pictorialBar",
                "custom-histogram",
                "custom-gantt",
                "CHART_CATEGORIES",
            ] {
                assert!(
                    !md.contains(duplicated_catalogue),
                    "format catalogue should live in the canonical schema, not mode skill: {duplicated_catalogue}"
                );
            }
            bodies.push(md);
        }
        assert_eq!(bodies.len(), 10);
        assert!(total < 10_000, "bundled mode skills total {total} bytes");
        let all = bodies.join("\n");
        for contract in [
            "1~6",
            "只调用一次 `commit_step`",
            "`x`,`y`",
            "拖轨道或标签",
            "临时随堂反问",
        ] {
            assert!(all.contains(contract), "mode skill contract missing: {contract}");
        }
        let _ = std::fs::remove_dir_all(root);
    }
}
