use super::VaultStore;
use crate::VaultError;

impl VaultStore {
    pub(crate) fn seed_bundled_teaching_skills(&self) -> Result<(), VaultError> {
        let base = self.bundled_skills_dir();
        let skills: [(&str, &str, &str); 10] = [
            (
                "teach-general-chat",
                "通用对话：严禁正文讲解，进舞台、交互实验室或委派支线。",
                "【通用对话】严禁在聊天对话框正文讲解知识点（含写完笔记后）。单项先 `open_teaching_stage`（下一步自动解锁该舞台写入/Step 工具与技能）；多节用 `delegate_teaching_task`；交互网页/仿真用 `lab_upsert`（不开舞台，先首版再补齐）；笔记用 `markdown_note_upsert`。聊天仅简短引导。",
            ),
            (
                "teach-canvas-step",
                "自由画布：每步1~6张短卡，按卡逐段讲解，最后只提交一次。",
                "当前【自由画布】。每步用 `canvas_upsert_card` 写 1~6 张短卡并入网：空画布先建首卡；此后新卡传 `connectFrom=已有源卡id`（可配 `linkLabel`）自动连边；补边用 `canvas_connect(source,target,label)`，分支和末卡也要连，勿留孤立卡。按序逐卡 `stage_point_and_say(targetCardId=卡id,bubble=120~260字)`，bubble 保留标准 `$...$`/`$$...$$` 正式讲稿，不做口语转写（TTS 单独转换）；最后只调用一次 `commit_step`。未连新卡会被护栏拦截，先补边再提交；完节传 `isFinal:true` 与 `nextSuggestions`。",
            ),
            (
                "teach-mindmap-step",
                "思维导图：每步只新增或展开1个节点，讲透后提交。",
                "当前【思维导图】。每步只新增或展开 1 个节点：`mindmap_upsert_node` 写文字与备注，再以该节点为 `targetCardId` 调用 `stage_point_and_say`，`summary` 只概括它，最后 `commit_step`。修改已有节点不占新增；结构编辑用 `mindmap_move_node` / `mindmap_delete_node`，根不可移删。",
            ),
            (
                "teach-slide-step",
                "Slide 一次提交整套课件和 Step。",
                "【Slide】主讲用 slide_create_deck 一次提交全部页面、动画和对应的 Step 讲稿 stepNarration，同步生成每页一个 Step，整套就绪才开讲。旧课件用 slide_prepare_steps 按 frameId 提交缺少的 Step 讲稿。文字进入用 sentence，修改用 slide_set_frame_animations。修改先 stage_read_slides，局部用 slide_upsert_block、slide_update_frame、slide_remove_block。",
            ),
            (
                "teach-math-step",
                "数学画板2D/3D：自主切换维度，小步作图讲解。",
                "复平面先 mathboard_set_dimension(mode=\"complex\")，再 mathboard_complex_read / mathboard_complex_upsert / mathboard_complex_remove。复数点(x实,y虚)。先读后写，每步1~2对象，不重画整板/脚本/CAS。平面用`mathboard_read`/`mathboard_upsert`/`mathboard_remove`，滑块可选`x`,`y`，可拖轨道或标签。空间用`mathboard_set_dimension(mode=\"3d\")`后`mathboard3d_read`/`mathboard3d_upsert`/`mathboard3d_remove`，可切回2D，内容独立保留；3D upsert传完整几何，引用point3d id。Canvas后台作图不切舞台：`mathboard_create_file(title,dimension)`→对应upsert/remove带fileId→`canvas_insert_math_image(fileId)`。讲清关系用`stage_point_and_say`再`commit_step`；完节`isFinal:true`与`nextSuggestions`。",
            ),
            (
                "teach-socratic-drill",
                "苏格拉底演练：先给线索，不直接给结论，用递进问题引导。",
                "当前【苏格拉底演练】。不要直接给最终结论：先用留白或线索卡启发，以 `stage_point_and_say` 给 100~180 字正式引导讲稿，公式用标准 `$...$` 保留（TTS 单独转写）；再调用 `ask_user(mode=\"socratic\",questions=1~4)` 提递进问题，学生提交后按其思路逐题点拨。",
            ),
            (
                "teach-paper-reading",
                "论文精读与溯源：核验一手资料，每步只整理一个带来源的摘录。",
                "当前【论文精读与联网溯源】。不确定的概念、论文或引文先用 `web_search` / `web_fetch` 核验，并用 `read_study_file` 等精读。每步只用一个带来源页码或链接的 `clip` 摘录卡讲清一个核心点，然后 `commit_step`。",
            ),
            (
                "teach-exam-mode",
                "试题集：用exam_create_paper正式命题，交卷后核对批改。",
                "当前【试题集命题/批改】。用户要题、小测或试卷时用 `exam_create_paper` 一次生成完整试卷并收入共享「试题集」，不占讲解舞台；批改先 `stage_read_exam` 再 `exam_grade_submission`。临时随堂反问用 `ask_user`（不计入试题集），不要用临时提问代替正式命题。",
            ),
            (
                "teach-flashcard-mode",
                "词卡：一次生成完整知识小卡组，再开始互动。",
                "当前【词卡】。用 `flashcard_create_deck` 一次生成完整小组（6~12 张）：每卡有词头、音标、释义、记忆解析、双语例句、3 个干扰项和 SVG 或图片 URL，并给 `reviewPlan`。先完成整组再互动。",
            ),
            (
                "study-concierge",
                "学习管家：维护进度与推荐，低频管理计划，按需续学或命题。",
                "当前【学习管家】。回复简洁：用 `notebook_update_overview` 维护 `topics`、`focusLessons` 与通用/分模块 `teachingRequirements`（自动附在点击进度模块生成的提示词后）；`schedule_study_task` 仅用户明确要求时调用（`userRequested:true`），优先更新同主题。续学先 `notebook_resume_session`，无合适才 `notebook_create_session`；出题用 `exam_create_paper`。交互演示注明交互实验室。只交代目标、范围、交付与资料，不预设开场、顺序或例题。",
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
            assert!(md.len() < 900, "mode skill too long: {} bytes\n{md}", md.len());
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
        assert!(total < 5400, "bundled mode skills total {total} bytes");
        let all = bodies.join("\n");
        for contract in [
            "严禁在聊天对话框正文讲解知识点",
            "1~6",
            "只调用一次 `commit_step`",
            "`x`,`y`",
            "拖轨道或标签",
            "临时随堂反问",
            "自动解锁该舞台写入/Step 工具",
        ] {
            assert!(all.contains(contract), "mode skill contract missing: {contract}");
        }
        let _ = std::fs::remove_dir_all(root);
    }
}
