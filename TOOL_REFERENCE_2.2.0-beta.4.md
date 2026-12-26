# 鲸鲸大学堂 Tool 全量报告

> 源码基线：**2.2.0-beta.4**，Git 提交 `7de7186bcab381ddf7313853fbb1c1e9655cc91c`（`release: 2.2.0-beta.4`）。  
> 统计口径：`kernel-tools` 中 `ToolEngine::default().schemas()` 的实际注册表，共 **65** 个工具（含 4 个交互实验室 Lab 工具）。本报告只记录 AI 可调用工具，不把界面按钮、前端命令或 Tauri IPC 命令列为 tool。  
> 可机读附件：[`TOOL_SCHEMAS_2.2.0-beta.4.json`](./TOOL_SCHEMAS_2.2.0-beta.4.json) 包含 65 份完整 JSON Schema 原文与 10 个模式 × 7 个角色的有效可用性矩阵。

## 阅读说明：先看公共返回合同与围栏

### 统一返回对象 `ToolOutcome`

后端 `ToolEngine::execute_one*` 返回的不是任意业务 JSON，而是统一的 `ToolOutcome`：

| 字段 | 含义 |
|---|---|
| `tool_call_id` / `tool_name` | 本次调用的标识与工具名，原样回传。 |
| `content` | 给模型的正文。成功工具一般是中文确认文本；只读工具通常是 pretty JSON；Lab 工具是 JSON 文本。 |
| `is_error` | 失败为 `true`；失败正文以 `Error: ` 开头。 |
| `concludes_turn` | 只有 `commit_step`（含重复提交的 no-op 响应）与 `handover_control` 为 `true`，结束该模型回合并交还控制权。 |
| `suppress_prefetch` | `commit_step(isFinal:true)` 或 `handover_control` 为 `true`，抑制下一步影子预取。 |
| `lesson_completed` | 仅最终 `commit_step` 为 `true`。 |
| `ui_effect` | 可选结构化 UI 事件（见下表）。普通纯文本工具为 `null`。 |

### UI effect 类型

- `CanvasMutated { document, focus_targetId? }`：把变更后的完整文档快照发到前端（不是模型返回值，但属于工具执行结果）。
- `OpenStage { stage,title,reason }`；`OpenLab { labId,title,reason }`；`LabUpdated { labId }`。
- `PointAndSay { targetCardId?,pose,bubble }`；`TracePath { edgeId }`；`FocusCamera { targetCardId }`。
- `StepCommitted { snapshot }`；`HandoverControl { targetCardId?,prompt,title?,questions }`。
- `SessionCreated { sessionId,title,initialPrompt,autoOpen }`；`SessionResumed { sessionId,title,followUpPrompt,targetStage?,skills,autoOpen }`；`TeachingBranchCreated { sessionId,title,task,courseArrangement,initialPrompt }`。
- `RevealLayer { upToStep }` 为保留的 UI 事件类型；当前 65 个工具不直接返回它。

### 公共围栏 G1–G6（每个工具条目都适用）

- **G1 角色与阶段双重白名单，暴露与执行同源。** `schemas_for_role(mode, role)` 只返回 `mode.allowed_tools()` 与 `role.permits(name)` 的交集；执行前 `execute_one_allowed_for_role` 再以 `permits_in_mode(mode, name)` 校验，越权直接返回 `Error: TOOL_NOT_ALLOWED…`，不产生 UI effect。未列在角色 allowlist 的新工具默认拒绝。每个工具条目上方列出了当前矩阵中实际可见的组合，不是“理论上所有角色”。注意 `Teacher` 是教学主讲角色；教务处三种角色只承担各自范围。`TeachingBranch` 在 GeneralChat 阶段若 `open_teaching_stage` 由模式给出，有专门放行分支（仅该组合）。
- **G2 主线分支 / 三层只读围栏。** 若当前是主线且已有任何直接支线，`skill` 与除 `lab_*` 外的文件/Step 工具会触发 `MAINLINE_TEACHING_STAGE_READ_ONLY`（引导进入支线或继续委派）。若主线形成“主线→teaching-task→step-followup”三层，`mainline_file_or_step_tool`（含 `lab_upsert/lab_patch/lab_run_tests`，不含只读 `lab_read`）返回 `MAINLINE_THREE_TIER_READ_ONLY`。分支会话自身不必经过主线锁。只读查询不在此守卫内。
- **G3 影子预取。** `ToolRole::Prefetch` 本身只看到模式∩角色的子集；即使某个工具在预取角色中可见，带显式副作用的处理器还会用 `PREFETCH_BLOCKED`/`LAB_PREFETCH_DENIED` 拒绝（本报告在各工具栏点明）。预取草稿只允许在隔离文档上下文做教学草稿编辑，不能出网、起进程/子代理、切舞台、建/切文件、交权或开 Lab。
- **G4 参数解析。** 原始参数不是 JSON object、缺必填字段、类型/枚举/范围违反 schema 或后端额外校验，均按 `ToolError` 返回 `Error: INVALID_ARGS: …` / `Error: EXECUTION_FAILED: …`（部分工具返回带具体代码如 `INVALID_MATHBOARD_OBJECT`）。`req_str` 对空字符串也视为缺失；未知字段并非全局统一忽略——`Lab`、数学画板、动画 schema 等有各自的严格拒绝；以各条目和原始 schema 为准。参数规范中 `默认` 为 schema 默认；后端代码里的 clamp（例如 maxResults、timeoutSecs）另在围栏注明，因为 schema 有时只写了建议范围。
- **G5 模型上下文预算。** 成功 `content` 若超过 `max_inline_chars`（默认 **24,000 字符**），保留开头 `max_inline_chars/2` = 12,000 字符，插入一行 `[... 已按预算截断过长输出 ...]`，再保留末尾 2,048 字符（标记前后各有两个换行）。因此读大 JSON 后模型看到的可能是截断文本；Lab 的 run result 自行按 24,000 字符预算裁剪并保持合法 JSON。读工具应利用分页/过滤参数。失败正文不套成功截断流程。
- **G6 失败原子性 / 失败结果。** 参数/围栏/权限拒绝按 `ToolError` 路径返回 `is_error:true`、`concludes_turn:false`、`suppress_prefetch:false`、`lesson_completed:false`、`ui_effect:null`。并非所有“没做成”都走 `ToolError`：`commit_step` 的若干教学节奏护栏及重复提交、缺失定时任务删除等返回 `is_error:false` 的指导/提示文本且无 UI effect（各条目有说明）。多数写工具在写锁内先校验后提交，报错时不改文档；各条目列出其特有原子性。所有工具执行都在固定 Turn 角色/模式内进行，工具不能自行提升角色。

### 角色与模式说明

**角色**：Teacher（教学主讲/主线教师）、TeachingBranch（委派教学制作支线）、StepFollowup（Step 追问分支）、Prefetch（影子下一步预取）、ConciergeAcademic（教务处·学术）、ConciergeSystem（教务处·系统）、ConciergeExam（教务处·命题）。  
**模式**：GeneralChat（通用对话）、CanvasStep、MindmapStep、SlideStep、MathStep（数学画板讲解，可含 2D/3D/复平面）、SocraticDrill、PaperReading、ExamMode、FlashcardMode、Concierge。

有效可见工具数（`schemas_for_role` 实际结果；不含运行时隐藏/拒绝）：

| 模式 | Teacher | TeachingBranch | StepFollowup | Prefetch | ConciergeAcademic | ConciergeSystem | ConciergeExam |
|---|---:|---:|---:|---:|---:|---:|---:|
| GeneralChat 通用对话 | 24 | 19 | 15 | 9 | 14 | 9 | 5 |
| CanvasStep 画布讲解 | 41 | 31 | 27 | 23 | 9 | 4 | 4 |
| MindmapStep 导图讲解 | 28 | 19 | 15 | 12 | 9 | 4 | 4 |
| SlideStep 幻灯片讲解 | 29 | 21 | 16 | 12 | 9 | 4 | 4 |
| MathStep 数学画板讲解 | 31 | 25 | 21 | 19 | 6 | 3 | 4 |
| SocraticDrill 苏格拉底演练 | 25 | 18 | 14 | 11 | 8 | 4 | 4 |
| PaperReading 资料/论文精读 | 28 | 20 | 16 | 13 | 9 | 4 | 4 |
| ExamMode 试题/考试 | 19 | 14 | 12 | 5 | 8 | 4 | 5 |
| FlashcardMode 知识小卡 | 19 | 15 | 12 | 6 | 9 | 5 | 4 |
| Concierge 学习管家 | 19 | 12 | 12 | 8 | 19 | 11 | 5 |

各角色在“所有模式并集”中的工具名单（仅说明最大可见集合；仍按当前模式取交集）：

- **Teacher（主讲/主线教师）**（65）：`lab_upsert`, `lab_patch`, `lab_read`, `lab_run_tests`, `notebook_update_overview`, `open_teaching_stage`, `mathboard_read`, `mathboard_upsert`, `mathboard_create_file`, `mathboard_set_dimension`, `mathboard_complex_read`, `mathboard_complex_upsert`, `mathboard_complex_remove`, `mathboard3d_read`, `mathboard3d_upsert`, `mathboard3d_remove`, `mathboard_remove`, `canvas_upsert_card`, `markdown_note_upsert`, `canvas_insert_math_image`, `canvas_connect`, `mindmap_upsert_node`, `mindmap_move_node`, `mindmap_delete_node`, `slide_create_deck`, `slide_prepare_steps`, `slide_upsert_block`, `slide_update_frame`, `slide_remove_block`, `slide_set_frame_animations`, `stage_point_and_say`, `stage_trace_path`, `stage_focus_camera`, `commit_step`, `move_step`, `delete_step`, `stage_read_steps`, `study_file_create`, `study_file_select`, `handover_control`, `skill`, `web_search`, `web_fetch`, `read_study_file`, `read_pdf_pages`, `run_python`, `run_command`, `ask_user`, `exam_create_paper`, `exam_grade_submission`, `flashcard_create_deck`, `flashcard_upsert_card`, `delegate_teaching_task`, `notebook_create_session`, `notebook_resume_session`, `schedule_study_task`, `list_study_schedules`, `delete_study_schedule`, `stage_read_canvas`, `stage_read_mindmap`, `stage_read_slides`, `stage_read_exam`, `stage_read_flashcards`, `notebook_read_state`, `swarm_dispatch`
- **TeachingBranch（教学任务支线）**（50）：`lab_upsert`, `lab_patch`, `lab_read`, `lab_run_tests`, `open_teaching_stage`, `mathboard_read`, `mathboard_upsert`, `mathboard_create_file`, `mathboard_set_dimension`, `mathboard_complex_read`, `mathboard_complex_upsert`, `mathboard_complex_remove`, `mathboard3d_read`, `mathboard3d_upsert`, `mathboard3d_remove`, `mathboard_remove`, `canvas_upsert_card`, `markdown_note_upsert`, `canvas_insert_math_image`, `canvas_connect`, `mindmap_upsert_node`, `mindmap_move_node`, `mindmap_delete_node`, `slide_create_deck`, `slide_prepare_steps`, `slide_upsert_block`, `slide_update_frame`, `slide_remove_block`, `slide_set_frame_animations`, `stage_point_and_say`, `stage_trace_path`, `stage_focus_camera`, `commit_step`, `stage_read_steps`, `study_file_create`, `study_file_select`, `skill`, `web_search`, `read_study_file`, `read_pdf_pages`, `exam_create_paper`, `flashcard_create_deck`, `flashcard_upsert_card`, `list_study_schedules`, `stage_read_canvas`, `stage_read_mindmap`, `stage_read_slides`, `stage_read_exam`, `stage_read_flashcards`, `notebook_read_state`
- **StepFollowup（Step 追问）**（43）：`mathboard_read`, `mathboard_upsert`, `mathboard_create_file`, `mathboard_set_dimension`, `mathboard_complex_read`, `mathboard_complex_upsert`, `mathboard_complex_remove`, `mathboard3d_read`, `mathboard3d_upsert`, `mathboard3d_remove`, `mathboard_remove`, `canvas_upsert_card`, `markdown_note_upsert`, `canvas_insert_math_image`, `canvas_connect`, `mindmap_upsert_node`, `mindmap_move_node`, `mindmap_delete_node`, `slide_upsert_block`, `slide_update_frame`, `slide_remove_block`, `slide_set_frame_animations`, `stage_point_and_say`, `stage_trace_path`, `stage_focus_camera`, `stage_read_steps`, `study_file_create`, `study_file_select`, `skill`, `web_search`, `read_study_file`, `read_pdf_pages`, `ask_user`, `exam_create_paper`, `exam_grade_submission`, `flashcard_create_deck`, `flashcard_upsert_card`, `stage_read_canvas`, `stage_read_mindmap`, `stage_read_slides`, `stage_read_exam`, `stage_read_flashcards`, `notebook_read_state`
- **Prefetch（影子预取）**（38）：`mathboard_read`, `mathboard_upsert`, `mathboard_set_dimension`, `mathboard_complex_read`, `mathboard_complex_upsert`, `mathboard_complex_remove`, `mathboard3d_read`, `mathboard3d_upsert`, `mathboard3d_remove`, `mathboard_remove`, `canvas_upsert_card`, `markdown_note_upsert`, `canvas_insert_math_image`, `canvas_connect`, `mindmap_upsert_node`, `mindmap_move_node`, `mindmap_delete_node`, `slide_upsert_block`, `slide_update_frame`, `slide_remove_block`, `slide_set_frame_animations`, `stage_point_and_say`, `stage_trace_path`, `stage_focus_camera`, `commit_step`, `move_step`, `delete_step`, `stage_read_steps`, `read_study_file`, `read_pdf_pages`, `flashcard_create_deck`, `flashcard_upsert_card`, `stage_read_canvas`, `stage_read_mindmap`, `stage_read_slides`, `stage_read_exam`, `stage_read_flashcards`, `notebook_read_state`
- **ConciergeAcademic（教务处·学术）**（19）：`notebook_update_overview`, `skill`, `web_search`, `web_fetch`, `read_study_file`, `read_pdf_pages`, `ask_user`, `exam_create_paper`, `notebook_create_session`, `notebook_resume_session`, `schedule_study_task`, `list_study_schedules`, `delete_study_schedule`, `stage_read_canvas`, `stage_read_mindmap`, `stage_read_slides`, `stage_read_exam`, `stage_read_flashcards`, `notebook_read_state`
- **ConciergeSystem（教务处·系统）**（11）：`notebook_update_overview`, `read_study_file`, `read_pdf_pages`, `schedule_study_task`, `list_study_schedules`, `stage_read_canvas`, `stage_read_mindmap`, `stage_read_slides`, `stage_read_exam`, `stage_read_flashcards`, `notebook_read_state`
- **ConciergeExam（教务处·命题）**（5）：`read_study_file`, `read_pdf_pages`, `exam_create_paper`, `stage_read_exam`, `notebook_read_state`

### 工具目录（按用途分组；编号为 schema 注册顺序）

**交互实验室（Lab）（4）**：01. `lab_upsert`、02. `lab_patch`、03. `lab_read`、04. `lab_run_tests`

**学习管理、会话编排与定时任务（7）**：05. `notebook_update_overview`、54. `notebook_create_session`、55. `notebook_resume_session`、53. `delegate_teaching_task`、56. `schedule_study_task`、57. `list_study_schedules`、58. `delete_study_schedule`

**舞台控制、Step 与文件生命周期（11）**：06. `open_teaching_stage`、31. `stage_point_and_say`、32. `stage_trace_path`、33. `stage_focus_camera`、34. `commit_step`、35. `move_step`、36. `delete_step`、37. `stage_read_steps`、38. `study_file_create`、39. `study_file_select`、40. `handover_control`

**数学画板（2D / 3D / 复平面）（11）**：07. `mathboard_read`、08. `mathboard_upsert`、09. `mathboard_create_file`、10. `mathboard_set_dimension`、11. `mathboard_complex_read`、12. `mathboard_complex_upsert`、13. `mathboard_complex_remove`、14. `mathboard3d_read`、15. `mathboard3d_upsert`、16. `mathboard3d_remove`、17. `mathboard_remove`

**画布、导图与 Markdown 笔记（7）**：18. `canvas_upsert_card`、19. `markdown_note_upsert`、20. `canvas_insert_math_image`、21. `canvas_connect`、22. `mindmap_upsert_node`、23. `mindmap_move_node`、24. `mindmap_delete_node`

**幻灯片（Slide）（6）**：25. `slide_create_deck`、26. `slide_prepare_steps`、27. `slide_upsert_block`、28. `slide_update_frame`、29. `slide_remove_block`、30. `slide_set_frame_animations`

**正式试题与知识小卡（4）**：49. `exam_create_paper`、50. `exam_grade_submission`、51. `flashcard_create_deck`、52. `flashcard_upsert_card`

**只读观察与资料检索（8）**：59. `stage_read_canvas`、60. `stage_read_mindmap`、61. `stage_read_slides`、62. `stage_read_exam`、63. `stage_read_flashcards`、64. `notebook_read_state`、44. `read_study_file`、45. `read_pdf_pages`

**研究、执行、提问与代理协作（7）**：41. `skill`、42. `web_search`、43. `web_fetch`、46. `run_python`、47. `run_command`、48. `ask_user`、65. `swarm_dispatch`

---

## 交互实验室（Lab）

本组 4 个工具。

### 01. `lab_upsert`

**用途**：直接制作/整份覆盖交互实验室（可点击演示、模拟器、仿真网页），不占用讲解舞台或 Step。

**定义（schema.description 原文）**：交互网页、可点击的分步演示、模拟器或仿真用交互实验室（Lab），例如点击行变换后立即更新增广矩阵。直接制作可操作的页面，不用自由画布、教学文件或 Step。省略 labId 新建，指定则全量覆盖，默认打开。保存后用返回的 labId 调用 lab_run_tests，自检失败用 lab_patch 修正后复测。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode] · TeachingBranch[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `description` | string | 否 | — |  |
| `labId` | string | 否 | 正则 `^[A-Za-z0-9_-]{1,64}$` |  |
| `open` | boolean | 否 | — |  |
| `script` | string | 是 | — | ≤128 KiB。普通 JS，定义 async function mount(root,ctx){...}，挂载 DOM，可返回清理函数。禁联网、外部库、浏览器存储和宿主接口。例：async function mount(root,ctx){const {ui}=ctx;let i=0;const n=ui.readout('0');root.append(ui.card(n,ui.button('下一步',()=>n.textContent=String(++i))))} ctx.ui 提供 col/row/card(...children)、text/readout(text)、button(label,onClick,variant='filled'&#124;'tonal'&#124;'outlined')、slider(label,{min,max,step,value},onNumber)、toggle(label,checked,onBool)、select(label,字符串数组,value,onValue)。后三种返回 label，内部为 input 或 select。ctx.canvas((g,w,h,dpr)=>{},height=240) 返回自适应 canvas，canvas.redraw() 重绘。ctx.pointer(el,({type,x,y,event})=>{})。ctx.theme.isDark、ctx.theme.vars、ctx.theme.onChange(fn)、ctx.raf(fn)、ctx.setTimeout、ctx.setInterval、ctx.onCleanup(fn)。ctx.storage 是本次运行的内存 Map。 |
| `style` | string | 否 | — | CSS ≤64 KiB |
| `tests` | string | 否 | — | ≤64 KiB。在干净页面中操作实际控件并断言变化。对应上例：async function test(root,ctx,t){t.click('button');t.textIncludes('output','1')} 还可用 t.ok(value,msg)、t.eq(a,b,msg)、t.approx(a,b,eps,msg)、t.exists(selector)、t.setInput(selector,value)、await t.waitFrames(n)、await t.waitMs(ms)。 |
| `title` | string | 是 | — |  |

参数围栏补充：顶层对象禁止未知字段（`additionalProperties:false`）。

**返回**：纯文本 JSON：更新后的 `LabManifest`（`labId,title,description,updatedAt`）。`open` 默认 true，成功且 open=true 时通过 `ui_effect=OpenLab{labId,title,reason}` 让前端打开；不产生 `CanvasMutated`，不改文件/Step。

**围栏**：

- `prefetch=true` 直接拒绝 `LAB_PREFETCH_DENIED`；没有绑定 `LabSession` 返回 `LAB_UNAVAILABLE`，未知字段由 `deny_unknown_fields` 拒绝。
- `labId` 1–64 位 ASCII 字母/数字/`_`/`-`，避开 `CON/PRN/AUX/NUL/COM1–9/LPT1–9`；`title` 非空且≤512 B、`description`≤4096 B、`script` 非空≤128 KiB、`style/tests` 各≤64 KiB。
- 只接收本工具四类实验文件（manifest/script/style/tests）；目录含陌生文件、符号链接或重解析点拒绝；写入走临时目录+回滚备份替换，失败恢复旧目录。
- schema 约定：Lab 在受限浏览器沙箱运行，禁联网、外部库、浏览器存储和宿主接口；这是测试/实验运行约束，不是对任意本机脚本的通用隔离。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 02. `lab_patch`

**用途**：对已保存实验室的 script/style/tests 做精确字符串替换并自检修订。

**定义（schema.description 原文）**：精确替换一处非空 oldText，命中多处须指定 replaceAll 或补充上下文。仅刷新正在预览的同一实验。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode] · TeachingBranch[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `file` | string | 是 | 枚举：`script` / `style` / `tests` |  |
| `labId` | string | 是 | — |  |
| `newText` | string | 是 | — |  |
| `oldText` | string | 是 | 最短 1 |  |
| `replaceAll` | boolean | 否 | — |  |

参数围栏补充：顶层对象禁止未知字段（`additionalProperties:false`）。

**返回**：纯文本 JSON：更新后的 `LabManifest`；`ui_effect=LabUpdated{labId}`（仅当前正预览同一实验时刷新）。

**围栏**：

- `prefetch=true` / 无 LabSession 拒绝；未知字段拒绝。`file` 仅 `script|style|tests`，`oldText` 非空。
- `LAB_NOT_FOUND`：无命中；`LAB_AMBIGUOUS`：多处命中且未 `replaceAll:true`；替换后超 script 128KiB 或 style/tests 64KiB 拒绝（`LAB_TOO_LARGE`）。
- 成功后原子重写并把 `ui_effect` 限制为 `LabUpdated{labId}`，不切换舞台。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 03. `lab_read`

**用途**：列出本笔记本实验室，或分页读取 labId 对应的清单、源码。

**定义（schema.description 原文）**：列出本笔记本实验摘要，指定 labId 读清单与源码。过长时带 file 和 offset（字符偏移，列表为条目偏移）按 nextOffset 续读。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode] · TeachingBranch[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode]

**参数**

顶层无必填字段。

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `file` | string | 否 | 枚举：`script` / `style` / `tests` |  |
| `labId` | string | 否 | — |  |
| `offset` | integer | 否 | 最小 0 |  |

参数围栏补充：顶层对象禁止未知字段（`additionalProperties:false`）。

**返回**：JSON。无 labId：`{labs:[LabManifest...],nextOffset:number|null}`；带 labId 无 file：完整 `{manifest,script,style,tests}`，超过内联预算时改为 `{manifest,readByFile}`；带 file：`{file,text,nextOffset}`，每次最多 3800 字符。

**围栏**：

- 全部 Lab 工具先经过统一 `prefetch` 检查（`LAB_PREFETCH_DENIED`）并要求 LabSession（`LAB_UNAVAILABLE`）；`Read` 结构拒绝未知字段。
- `file` 仅 `script|style|tests`，且只在给 `labId` 时有效；`offset` 必须为 ≥0 整数。
- 单文件分段每次最多 3800 字符并给 `nextOffset`；列表按内联预算返回 `nextOffset`；只读不写盘。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 04. `lab_run_tests`

**用途**：在干净隔离页面运行实验室测试并返回断言、日志与布局/画布自检结果。

**定义（schema.description 原文）**：在独立干净沙箱执行本实验测试，返回断言、运行错误、日志、布局与画布自检。无 tests 时仅自检。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode] · TeachingBranch[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `labId` | string | 是 | — |  |

参数围栏补充：顶层对象禁止未知字段（`additionalProperties:false`）。

**返回**：JSON `LabTestResult`：`ok,passed,failed,assertions[{ok,message}],runtimeErrors[],consoleLogs[{level,message}],layoutIssues[],canvasChecks[{ok,message}],durationMs`。失败断言排在前面；超预算循环减半日志/断言/画布检查/布局/运行错误列表，保持 JSON 可解析。

**围栏**：

- `prefetch=true` / 无 LabSession 拒绝；测试请求超时 15 秒；用户取消返回 `LAB_CANCELLED`。
- 没有 `tests` 时仅执行布局/画布自检；测试在干净页面（独立于当前预览状态）执行，运行时错误/布局/断言/画布检查任一失败使 `ok=false`（普通 consoleLogs 仅作诊断，不单独判失败）。
- 结果按 24,000 字符预算裁剪并保持合法 JSON；超时返回 `ok=false` 且 `runtimeErrors` 含 `LAB_TEST_TIMEOUT`，不是静默成功。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

---

## 学习管理、会话编排与定时任务

本组 7 个工具。

### 05. `notebook_update_overview`

**用途**：维护首页的学习进度主题（topics）、重点课程（focusLessons）与笔记本标题。

**定义（schema.description 原文）**：编写或更新当前笔记本首页的「学习进度模块 (topics)」与「重点课程 (focusLessons)」。在新建笔记本的初始会话中，应根据用户学习目标与已附加资料调用此工具规划首页内容。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, Concierge] · ConciergeAcademic[GeneralChat, Concierge] · ConciergeSystem[GeneralChat, Concierge]

**参数**

顶层无必填字段。

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `focusLessons` | object[] | 否 | — | 重点课程推荐列表（建议 3~6 项） |
| `focusLessons[].category` | string | 父级必填 | — |  |
| `focusLessons[].id` | string | 否 | — |  |
| `focusLessons[].prompt` | string | 父级必填 | — | 用户点击该课程卡片时发送的学习目标/任务提示词：只写想学什么、范围或成果，不预设开场白、先讲什么或讲解顺序/节奏 |
| `focusLessons[].title` | string | 父级必填 | — |  |
| `title` | string | 否 | — | 可选：更新笔记本标题 |
| `topics` | object[] | 否 | — | 学习进度主题模块列表（建议 3~5 项） |
| `topics[].completed` | integer | 否 | — |  |
| `topics[].id` | string | 否 | — |  |
| `topics[].status` | string | 否 | 枚举：`strong` / `needs-work` / `not-started` |  |
| `topics[].title` | string | 父级必填 | — |  |
| `topics[].total` | integer | 否 | — |  |

**返回**：文本确认「已更新笔记本首页（进度模块 X 项，重点课程 Y 门）」；`ui_effect=CanvasMutated`（整文档快照）。

**围栏**：

- 仅传入的 `title/topics/focusLessons` 被更新；空标题跳过；每个 topic 的 `total` 最小 1，`completed` 夹到 `0..total`，非法 status 回退 `not-started`；`title/prompt` 必有非空文本。
- `focusLessons[].prompt` 先经 `validate_directive`：不得写“先讲/再讲/最后讲”等授课顺序，违规拒绝且不写入。
- 成功后 revision+1、`ui_effect=CanvasMutated`；`topics/focusLessons` 空数组是清空对应列表，而非忽略。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 54. `notebook_create_session`

**用途**：教务处新建专题学习会话/空白课堂，并传递首轮任务说明。

**定义（schema.description 原文）**：由教务处新建空白学习会话，不创建文件。已有同一节课优先续学，命题直接用 exam_create_paper。交付形式只写入 initialPrompt，由接收课堂选择工具。交互网页、可点击演示、仿真写明用交互实验室（Lab）和操作要求，不要改写成自由画布或卡片。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[Concierge] · ConciergeAcademic[Concierge]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `autoOpen` | boolean | 否 | — | 创建后是否立即进入会话并发送任务说明（默认 true） |
| `initialPrompt` | string | 是 | — | 必填。根据用户需求新写给讲师的独立任务说明，交代主题、范围、目标、交付要求与资料 sourceId。不得留空或照抄用户整句，不预写开场白和「先讲xx」「再讲xx」「最后讲xx」式授课顺序。 |
| `title` | string | 是 | — | 新学习会话的简短标题 |

参数围栏补充：顶层对象禁止未知字段（`additionalProperties:false`）。

**返回**：确认文本含新会话标题、sessionId 及是否自动进入；`ui_effect=SessionCreated{sessionId,title,initialPrompt:Some(...),autoOpen}`。

**围栏**：

- `title/initialPrompt` 必填且非空；`initialPrompt` 必须为新写的任务说明，禁止“先讲/再讲/最后讲/先介绍…”等指令式和照抄用户整句；`autoOpen` 默认 true。由教务处角色/Concierge 模式门控；只建空白会话，不创建任何 stage 文件、不替出卷；成功 `SessionCreated`。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 55. `notebook_resume_session`

**用途**：教务处调取已有学习会话继续学习，可附带衔接任务/技能/目标舞台。

**定义（schema.description 原文）**：由学习管家调取当前笔记本内已有的学习会话继续深入讲解、追问或巩固，可附带新的任务衔接说明（followUpPrompt）并按需切换或保持舞台。followUpPrompt 只说明本次要补充/继续的目标与资料，不得写「先讲xx/再讲xx」式步骤（会被拒绝）。同一节知识点的补充优先用本工具；若只是出卷/命题则不要调取会话来新建考场，直接调用 exam_create_paper。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[Concierge] · ConciergeAcademic[Concierge]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `autoOpen` | boolean | 否 | — | 是否立即跳转打开该会话（默认 true） |
| `followUpPrompt` | string | 否 | — | 调取已有会话继续学习时，由你新写给 AI 讲师的衔接任务说明（不要照抄用户原句）：交代要继续/补充什么、范围与资料；不要替讲师规定「先讲xx/再讲xx」式顺序或开场白 |
| `sessionId` | string | 是 | — | 已有学习会话的 ID（或标题关键词） |
| `skills` | string[] | 否 | — | 可选：按需定向注入的技能名（最多 2 个） |
| `targetStage` | string | 否 | 枚举：`none` / `canvas` / `mindmap` / `slide` / `math` / `flashcard` / `socratic` | 可选：若需要定向切换舞台与对应工具则传入 |

**返回**：确认文本「已调取已有学习会话…」；`ui_effect=SessionResumed{sessionId,title,followUpPrompt,targetStage,skills,autoOpen}`。

**围栏**：

- `sessionId` 必填，可按 id 或标题关键词在会话列表定位；找不到/歧义应报错不猜；`followUpPrompt` 只在提供时校验，不能写“先讲/再讲/最后讲”等顺序；`skills` 最多2个，`targetStage` 枚举（含 none）；不得借新建考场。成功 `SessionResumed` 并只更新指定会话范围，不改内容/不新建文件。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 53. `delegate_teaching_task`

**用途**：主线把多个独立教学任务逐项委派为待制作的子会话。

**定义（schema.description 原文）**：已有支线的主线只协调课程，新增一项也委派。无支线且只有一项时直接完成。多个独立任务逐项委派，每回合最多 8 项。每次只登记一条待制作支线，用户进入后由支线选择工具。交互网页、可点击演示、仿真在 task 写明用交互实验室（Lab）和操作要求，不要改写成自由画布或卡片。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `courseArrangement` | string | 是 | — | 完整课程安排，含目标、各任务的关系与共同背景，原样发送给支线 |
| `task` | string | 是 | — | 只写本支线的一项任务、范围、资料和交付要求。用户指定的成果形式写在这里，由接收课堂选择工具。 |
| `title` | string | 是 | — | 这条支线任务的简短标题 |

参数围栏补充：顶层对象禁止未知字段（`additionalProperties:false`）。

**返回**：确认文本含支线标题、ID、需用户进入后才制作；`ui_effect=TeachingBranchCreated{sessionId,title,task,courseArrangement,initialPrompt}`；不在主线直接制作。

**围栏**：

- `prefetch=true` 拒绝；任何分支/已有教学任务内禁止再次委派：`BRANCH_CANNOT_DELEGATE`；单回合最多 8 条，`BRANCH_LIMIT_REACHED` 时回滚名额不登记。
- `title/task/courseArrangement` 必填且非空，上限分别 80 / 4,000 / 12,000 字符（trim）；旧 stage/skill 等额外参数不进入子课堂。委派只登记空待制作支线，不自动启动、不代做交付物；`task` 内可指定 Lab 等交付形式，由接收课堂选择工具。成功 `ui_effect=TeachingBranchCreated`，不在主线创建文件/Step。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 56. `schedule_study_task`

**用途**：安排/更新定时学习任务（周期性抽查、背词复习、随堂小测、课程提醒）。

**定义（schema.description 原文）**：安排或更新一条笔记本定时学习/抽查任务（支持周期性抽查、背词复习、随堂小测）。仅当用户明确要求安排/修改任务时调用；大多数轮次不要安排。已有相同标题（忽略大小写和首尾空白）或相同 topic+kind 的启用任务会就地更新而非重复新增；自动建议（userRequested=false）在本笔记本已有 2 个及以上启用任务、或任何启用任务在最近 24 小时内新增过时会节流而不新增（只有用户明确要求 userRequested=true 才不受限）。到点后应用会自动弹窗提醒并支持一键开考。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[FlashcardMode, Concierge] · ConciergeAcademic[FlashcardMode, Concierge] · ConciergeSystem[FlashcardMode, Concierge]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `delayMinutes` | integer | 否 | — | 距离下一次触发的分钟数（如 30 表示 30 分钟后，1440 表示明天此时） |
| `intervalMinutes` | integer | 否 | — | 可选：循环间隔分钟数（如 1440 表示每天循环） |
| `kind` | string | 否 | 枚举：`quiz` / `flashcard-review` / `socratic-check` / `lesson-reminder` |  |
| `prompt` | string | 是 | — | 到点点击「立即抽查」时自动执行的任务目标（抽查范围、题型/要求）；只写要达成什么，不要预写「先讲xx/再讲xx」式讲解步骤 |
| `scheduleLabel` | string | 是 | — | 可读周期说明（如：每 2 小时、每天 20:30、30 分钟后） |
| `sourceSessionId` | string | 否 | — | 可选：设置该任务的学习会话 id（若来自某个学习会话）；后端会校验该会话存在，否则回退当前活跃会话 |
| `title` | string | 是 | — | 定时任务名称（如：特征值概念晚间抽查） |
| `topic` | string | 是 | — | 抽查知识点主题 |
| `userRequested` | boolean | 否 | — | 仅当用户在当前消息中明确要求安排/修改学习任务时为 true；AI 自动建议/系统同步应为 false（默认 false） |

**返回**：确认文本：更新了既有任务/新建任务的标题、周期、首提醒时间、ID；节流不新增时返回说明且 `ui_effect=null`；更新/新增成功为 `CanvasMutated`。

**围栏**：

- `title/topic/prompt/scheduleLabel` 必填；仅在用户明确要求时调用；`userRequested` 默认 false，自动建议在本笔记本已启用≥2 个或最近24h新建过任务时被节流（返回不新增且无 UI effect）。
- 标题（忽略大小写/首尾空白）相同或 topic+kind 相同的启用任务就地更新不重复；`delayMinutes`/`intervalMinutes` 须合法，`sourceSessionId` 需存在否则回退当前活跃；到点由应用提醒，不直接发消息。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 57. `list_study_schedules`

**用途**：列出当前笔记本的全部定时学习/抽查任务。

**定义（schema.description 原文）**：列出当前笔记本已安排的全部定时抽查与复习任务。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[Concierge] · TeachingBranch[Concierge] · ConciergeAcademic[Concierge] · ConciergeSystem[Concierge]

**参数**

无参数。

**返回**：无任务：文本「当前笔记本暂无定时抽查任务。」；否则逐行列出任务字段/来源会话的文本；只读。

**围栏**：

- 只读；返回当前笔记本任务清单，无写入无 UI effect。无任务返回固定提示文本。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 58. `delete_study_schedule`

**用途**：取消指定 ID 的定时学习任务。

**定义（schema.description 原文）**：删除或取消指定 ID 的定时抽查任务。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[Concierge] · ConciergeAcademic[Concierge]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `scheduleId` | string | 是 | — |  |

**返回**：找到并删除：文本「已取消定时任务 `sid`」+ `ui_effect=CanvasMutated`；找不到：文本「未找到定时任务 `sid`」且 `ui_effect=null`（纯 no-op、rev 不变）。

**围栏**：

- `scheduleId` 必填；不存在时返回「未找到」文本且为纯 no-op（不增 revision、不保存、不发 CanvasMutated）；真实移除才 revision+1 并 `CanvasMutated`。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

---

## 舞台控制、Step 与文件生命周期

本组 11 个工具。

### 06. `open_teaching_stage`

**用途**：按需拉起或切换讲解舞台；不负责交互实验室，也不承担正式出卷。

**定义（schema.description 原文）**：交互网页、可操作演示或仿真请直接用 lab_upsert。仅讲解文件需要按需拉起或切换活动板块（canvas 自由画布 / mindmap 思维导图 / slide 分镜 / math 数学画板 / flashcard 百词斩风格知识小卡）。同一会话已有多份文件时，用户要求“回到/切换到某个舞台或文件”就调用它切换活动文件；切换不会删除原文件，原文件仍保留在会话文件中。`math` 是同时支持 2D 平面、3D 空间和复平面的数学画板：拉起后默认2D，用 mathboard_read / mathboard_upsert / mathboard_remove；需要空间图时 AI 可自主调用 mathboard_set_dimension(mode="3d") 再 mathboard3d_read / mathboard3d_upsert / mathboard3d_remove，并可随时切回2D，两个维度内容分别保留。注意 math 只指数学画板，和 canvas 自由画布不同；不要在 Canvas 里用本工具切换离开画布来画数学图，后台作图用 mathboard_create_file。互动试题仍用专用出题工具并走 exam_create_paper，不要从本工具拉起。切勿在一次新内容里同时生成多种讲解板块。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode] · TeachingBranch[GeneralChat]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `reason` | string | 是 | — | 简短说明为什么选择这种讲解形态 |
| `stage` | string | 是 | 枚举：`canvas` / `mindmap` / `slide` / `math` / `flashcard` | 要拉起的单一讲解板块类型；数学作图/函数图像讲解放选择 math |
| `title` | string | 否 | — | 讲解舞台简短标题（6-16字） |

**返回**：确认文本（已拉起哪一个舞台、标题、后续建议）；`ui_effect=OpenStage{stage,title,reason}`，不改 `concludes_turn` 等标志。

**围栏**：

- `prefetch=true` 返回 `PREFETCH_BLOCKED`；主线已有分支时属于主线教学围栏，拒绝 `MAINLINE_TEACHING_STAGE_READ_ONLY`。
- `stage` 必须是 schema 枚举的单一舞台类型；`reason` 必填；`title` 省略默认「互动讲解舞台」。未知舞台拒绝，交互网页要求用 Lab 而非本工具。
- 只发 UI `OpenStage`；schema 的 stage 枚举只有 canvas/mindmap/slide/math/flashcard（处理器另有 exam 分支但未向模型暴露）；正式出卷应走 `exam_create_paper`；它不删除旧文件。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 31. `stage_point_and_say`

**用途**：设置鲸鱼讲解焦点/姿态与正式教学讲稿气泡；也是锚定新卡/节点的护栏入口。

**定义（schema.description 原文）**：设置鲸鱼焦点与讲解气泡的唯一入口：targetCardId 必填，指当前对象，bubble 写 120~260 字面向学生的正式教学讲稿（供界面展示，不是给 TTS 的读稿）。正常使用数学语言、符号、公式和推导，变量/运算/上下标/等式等必须写成标准 Markdown/LaTeX 行内 `$...$` 或块级 `$$...$$`，例如 `$a_{ij}$`、`$(-1)^{i+j}M_{ij}$`、`$\sum_{p\in S_n}\operatorname{sgn}(p)a_{1p_1}\cdots a_{np_n}$`；用中文书面讲解含义、直觉、因果与易错点。绝对不要为了朗读把公式改写成纯汉字、把数字写成汉字或省略符号，也不要输出 TTS 读稿。系统会在展示之外单独把原讲稿转换成朗读稿，模型不要代做。同一步可按讲稿分段多次调用，每次指向对应对象；画布本步新建多张卡时，每张新卡都必须至少有一次 targetCardId=该卡id 的讲解，绝不可全部填同一个 id；最后只提交一次 commit_step，提交前必须有有效 bubble。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode] · TeachingBranch[CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode] · StepFollowup[CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode] · Prefetch[CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `bubble` | string | 是 | — | 该段 120~260 字正式教学讲稿（UI 展示）：数学内容用标准 `$...$`/`$$...$$`，保留符号与公式，不做 TTS 口语转写，不含过程铺垫/HTML |
| `pose` | string | 是 | 枚举：`explaining` / `thinking` / `caution` / `celebrating` / `idle` / `writing` / `handover` / `curious` |  |
| `targetCardId` | string | 是 | — | 必填焦点对象 id：卡/导图节点/数学对象/Slide blockId；多张新卡逐张填写各自 id |

**返回**：确认讲稿/焦点设置文本；`ui_effect=PointAndSay{targetCardId,pose,bubble}`，不提交 Step、不改文档快照。

**围栏**：

- `targetCardId/pose/bubble` 必填（schema）；`bubble` 12–1200 字符且不能是「我先查看资料/已调用工具」等过程性元话语；是展示讲稿而非 TTS 读稿。
- 逐卡/逐节点锚点：一个 Step 新画布卡每张必须各自有专属 beat；导图新节点必须聚焦该新节点且一 Step 仅一个。仅发 `PointAndSay` UI effect，不提交 Step。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 32. `stage_trace_path`

**用途**：高亮并播放指定有向边的流动路径。

**定义（schema.description 原文）**：高亮并播放指定有向连线的动态流动路径。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep] · TeachingBranch[CanvasStep] · StepFollowup[CanvasStep] · Prefetch[CanvasStep]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `edgeId` | string | 是 | — |  |

**返回**：确认文本「已高亮路径 `edgeId`」；把当前文档所有边中匹配 edgeId 的边设为 `highlighted=true,animated=true`（其他边清掉高亮）并增加 revision，同时更新 `current_focus.highlighted_edge_id`；`ui_effect=TracePath{edgeId}`。

**围栏**：

- `edgeId` 必填且非空；实现不做边存在性校验：直接清除所有边高亮，仅匹配 id 的边高亮/动画，即使无匹配也增加 revision 并返回成功文本 + `TracePath{edgeId}`。调用方应先 `stage_read_canvas` 确认边 id；对无效 id 不提供回滚或错误提示。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 33. `stage_focus_camera`

**用途**：将画布镜头聚焦到指定卡片。

**定义（schema.description 原文）**：平滑推拉镜头聚焦到画布上的某张卡片。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep, MathStep, PaperReading] · TeachingBranch[CanvasStep, MathStep, PaperReading] · StepFollowup[CanvasStep, MathStep, PaperReading] · Prefetch[CanvasStep, MathStep, PaperReading]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `targetCardId` | string | 是 | — |  |

**返回**：确认文本「镜头已聚焦 `targetCardId`」；更新 `current_focus.target_card_id` 并发送 `ui_effect=FocusCamera{targetCardId}`，不改文档 revision 或 Step。

**围栏**：

- `targetCardId` 必填且非空；实现把该字符串写入 `current_focus.target_card_id` 并发送 `FocusCamera{targetCardId}`，不校验卡片/节点是否存在，不改文档 revision 或 Step。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 34. `commit_step`

**用途**：封存当前文件状态为本回合的 Step 快照并结束本回合，等待学习者继续。

**定义（schema.description 原文）**：提交当前 Step 快照并暂停；提交前须经 stage_point_and_say 或可选 bubble 提供有效讲解。导图新增节点时焦点与 summary/bubble 只能对应那一个节点。本节全部讲完传 isFinal: true 并给 nextSuggestions；每步只提交一次，由本工具还回控制权。教学支线每回合只提交一个 Step，且第一个 Step 必须 isFinal:false（至少还需一个后续 Step；首步提前传 true 也会被系统纠正且建议清空），之后再按学习者手动下一步逐步提交。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep, MindmapStep, MathStep, SocraticDrill, PaperReading] · TeachingBranch[CanvasStep, MindmapStep, MathStep, SocraticDrill, PaperReading] · Prefetch[CanvasStep, MindmapStep, MathStep, SocraticDrill, PaperReading]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `bubble` | string | 否 | — | 可选：本步 120~260 字正式教学讲稿（UI 展示）；数学公式/符号保留标准 `$...$`/`$$...$$`，不要写成 TTS 读稿或纯汉字转写，不含过程铺垫/工具汇报；若本轮已调用 stage_point_and_say，则以其充实的 bubble 为准 |
| `isFinal` | boolean | 否 | — | 本节是否已全部讲完并结束；还有后续则 false（默认 false）。教学支线首步必须 false，至少经过一个后续 Step 才可结束；首个 true 会被系统纠正。 |
| `nextSuggestions` | string[] | 否 | — | isFinal 时可选建议 1~3 条（每条 ≤16 字）。 |
| `pose` | string | 否 | 枚举：`explaining` / `caution` / `celebrating` / `writing` / `curious` |  |
| `summary` | string | 是 | — | 本步的简短标题（6~16字）；导图只概括本步唯一节点，不要写「A与B」式合并标题 |
| `targetCardId` | string | 否 | — | 焦点锚定目标 ID：画布卡片 id / 导图节点 id / Slide 页 id 或本页唯一 blockId |

**返回**：确认文本「Step N 已提交（summary）…」，末尾 completed 注释若终态；`concludes_turn=true`，`ui_effect=StepCommitted{snapshot}`；`isFinal=true` 时 `lesson_completed=true,suppress_prefetch=true`，否则 false。重复提交返回「重复提交已拦截」且 `ui_effect=null`、不追加 Step，但仍 `concludes_turn=true,is_error=false`。缺讲解气泡/卡片讲稿/连线/焦点等护栏也以 `is_error=false` 的指导文本返回，无 StepCommitted。

**围栏**：

- 必须先有有效讲解气泡（`stage_point_and_say` 或可选 `commit_step.bubble`，12–1200字且非过程性）、`summary` 非空；否则返回【讲解气泡护栏】提示，不提交。每个新 canvas 卡必须各自有 beat、每个新卡须有入/出边；导图新节点必须被锚定；仍不满足时返回护栏提示并保留卡片/计数器以便补。
- 同一模型回合只允许一次成功 `commit_step`；后续重复调用返回 no-op 提示，不再追加或覆盖快照。教学支线首步 `isFinal/completed` 被强制纠正为 false，至少两步；成功写 StepSnapshot + bump revision并 `ui_effect=StepCommitted`；`concludes_turn=true`，仅最终 Step `lesson_completed=true` 且 `suppress_prefetch=true`。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 35. `move_step`

**用途**：重排当前活动文件已有 Step，保持快照随行并重编号。

**定义（schema.description 原文）**：移动当前文件（active file）中已有的一个 Step 快照到新位置，并把所有 stepIndex 重排为连续的 1..n。原 Step 的 summary、focus/口播、mindmap 快照与 isFinal 随快照一起移动；不产生新 Step，也不改聊天消息。用于重排教学顺序。要移动时用现有 stepIndex（1 起）和 newIndex（1 起，当前文件范围内）；不存在的 Step 会报错且不修改。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading] · Prefetch[CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `newIndex` | integer | 是 | 最小 1 | 目标位置（1 起，必须在当前文件现有 Step 范围内）；移动后其余 Step 自动重排 |
| `stepIndex` | integer | 是 | 最小 1 | 要移动的已有 Step 的 stepIndex（1 起） |

**返回**：确认文本含原位置、新位置、总 Step 数/重编号；原地返回「无需移动」且无 UI effect；正常 `ui_effect=CanvasMutated`。

**围栏**：

- `stepIndex/newIndex` 均 1 起；`stepIndex` 必须已存在（`STEP_NOT_FOUND`），`newIndex` 必须 1..当前 Step 总数；相同位置是纯 no-op 文本，无 UI effect。重排同步对应幻灯片交换/快照与连续 stepIndex、bump revision；成功 `CanvasMutated`；预取角色可在其私有草稿应用该操作。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 36. `delete_step`

**用途**：删除当前活动文件中的一个 Step 快照并重编号。

**定义（schema.description 原文）**：删除当前文件（active file）中已有的一个 Step 快照，并把剩余 stepIndex 重排为连续的 1..n。不会删除聊天消息、画布卡片、导图节点或笔记；如果需要保留内容，请先确认删的是正确的 stepIndex。不存在或 index 非法会报错且不修改。此操作会留下其他步骤与当前活动 Step 的编号变化，可能影响当前显示的 Step，操作后请重新读取状态。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading] · Prefetch[CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `stepIndex` | integer | 是 | 最小 1 | 要删除的已有 Step 的 stepIndex（1 起） |

**返回**：确认文本含删除的 Step 序号/summary、剩余数量与重编号；`ui_effect=CanvasMutated`。

**围栏**：

- `stepIndex` 1 起且必须存在，否则 `STEP_NOT_FOUND` 不修改；删除指定快照并密集重编号，不删除原聊天/卡片/笔记；成功 bump revision、`CanvasMutated`。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 37. `stage_read_steps`

**用途**：只读列出当前活动文件的全部已提交 Step 元数据。

**定义（schema.description 原文）**：只读：列出当前 active file 的全部已提交 Step（stepIndex、summary、targetCardId、isFinal、nextSuggestions、createdAt）。在调用 move_step / delete_step 前先用本工具确认要编辑的 stepIndex；编辑后也用它复核重排结果。不要用它修改内容。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading] · TeachingBranch[CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading] · StepFollowup[CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading] · Prefetch[CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading]

**参数**

无参数。

**返回**：pretty JSON：`{activeSessionId,stepCount,steps:[{stepIndex,slideFrameId,summary,targetCardId,isFinal,nextSuggestions,createdAt}]}`；只读。

**围栏**：

- 只读当前活动文件 Steps，无写入/无 revision/无 UI effect；也允许影子预取读取。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 38. `study_file_create`

**用途**：为不同主题在当前会话中新建同舞台类型的独立空白文件并切换过去。

**定义（schema.description 原文）**：为不同主题在当前学习会话中新建并切换到一份同类型独立空白文件（画布/导图/数学画板/幻灯片/知识小卡；沿用当前活动舞台类型）。同一主题补充/修改才复用原文件；若用户要求的是不同主题、并且现有文件的主题不同，绝不复用旧文件，调用本工具并传入清晰 title。原文件含其 Step 会完整归档，绝不会删除、覆盖或合并；新文件有全新 fileId，后续写工具只作用于它。要新建其它类型，先用 open_teaching_stage 进入对应类型。Markdown 笔记用 markdown_note_upsert(noteId=...) 并按主题新建 noteId。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode] · TeachingBranch[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode] · StepFollowup[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `title` | string | 是 | — | 新文件的独立主题名（1~80字），用于文件名和初始导图根/幻灯片标题；不要写成“继续下一步” |

参数围栏补充：顶层对象禁止未知字段（`additionalProperties:false`）。

**返回**：确认文本含新 `fileId`/标题/舞台，旧文件归档且历史不丢；`ui_effect=CanvasMutated`（切到新文件）。无活跃会话/舞台时可用普通文本提示返回。

**围栏**：

- `prefetch=true` 拒绝；`title` 1–80 字符且必须为非空主题名；无活跃会话、会话不存在、当前舞台不是 canvas/mindmap/math/slide/flashcard 或缺少活动文件 id 注册时返回 `Ok` 普通提示且不写。只允许当前活动舞台的编辑类型；新建空白文件并切换、旧文件完整归档、不继承旧 Step 历史；`CanvasMutated`。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 39. `study_file_select`

**用途**：在当前会话当前舞台类型内切换到另一份已有文件。

**定义（schema.description 原文）**：切换当前活跃舞台中的活动文件到同一会话的另一份同类型文件（同类型可有多份画布/导图/画板/幻灯片/知识小卡，均不删除）。必须先阅读上下文“当前会话文件目录”的 fileId：当前舞台是 canvas 时只能选 canvas 文件；要编辑另一类型的文件，先调用 open_teaching_stage 切到该类型，再调用本工具选具体文件。Markdown 笔记不用本工具，改用 markdown_note_upsert 的 noteId。切换不会改变当前舞台类型，后续该类文件工具只作用于新文件；不要混用旧文件 id。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode] · TeachingBranch[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode] · StepFollowup[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `fileId` | string | 是 | — | 要从“当前会话文件目录”选择的同类型文件 id（例如 sf-...） |

参数围栏补充：顶层对象禁止未知字段（`additionalProperties:false`）。

**返回**：确认文本含目标类型、文件名、fileId、旧文件已归档；`ui_effect=CanvasMutated`（切活动文件）。无会话时普通文本提示，不写文档。

**围栏**：

- `prefetch=true` 拒绝；`fileId` 必须属于当前会话、当前活动舞台且处于可编辑状态；缺失/不匹配/数学后台/受保护文件拒绝（普通缺失会返回不写提示）。切换时 backfill 文件注册表、归档旧活动文件、清理旧 canonical Step 历史并绑定目标文件 Steps；成功 `CanvasMutated`。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 40. `handover_control`

**用途**：暂停自动讲解，将控制权交给学生并显示引导问题/交互框，生成一个交权 Step。

**定义（schema.description 原文）**：在关键推导/苏格拉底反问演练节点停驻并交出控制权，暂停预取；可附带多道引导问题（questions）自动弹出多行作答模态框，等待学生提交思考后再追问点拨。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep, MindmapStep, MathStep, SocraticDrill]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `prompt` | string | 是 | — | 给用户的总引导说明或单道核心反问 |
| `questions` | object[] | 否 | — | 可选：1~5 道递进式苏格拉底思考题（将弹出多题多行作答模态框） |
| `questions[].allowMultiple` | boolean | 否 | — |  |
| `questions[].hint` | string | 否 | — | 可选：默认折叠的启发线索 |
| `questions[].id` | string | 否 | — |  |
| `questions[].options` | object[] | 否 | — |  |
| `questions[].options[].description` | string | 否 | — |  |
| `questions[].options[].label` | string | 父级必填 | — |  |
| `questions[].placeholder` | string | 否 | — | 可选：多行输入框提示语 |
| `questions[].question` | string | 父级必填 | — | 题干（支持 $LaTeX$） |
| `summary` | string | 是 | — |  |
| `targetCardId` | string | 否 | — |  |
| `title` | string | 否 | — | 可选：苏格拉底作答模态框标题 |

**返回**：确认文本「已交权给用户：prompt」或「已弹出苏格拉底多题思辨框（共 N 题）：prompt」；`ui_effect=HandoverControl{targetCardId,prompt,title,questions}`，`concludes_turn=true,suppress_prefetch=true,lesson_completed=false`；该交权 Step 以 `is_final:false` 写入快照。

**围栏**：

- `prefetch=true` 拒绝；`summary` 必填，`prompt` 省略用 summary，必须 12–1200 字且非过程性。同一回合已有成功 `commit_step` 或交权时再调用报 `ONE_STEP_PER_TURN`，不写。
- 写入一个 `is_final:false` 的交权 Step、更新 focus.handover/bubble，清本步计数；成功 `ui_effect=HandoverControl`、`concludes_turn=true,suppress_prefetch=true,lesson_completed=false`；questions 若存在随事件弹多题框。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

---

## 数学画板（2D / 3D / 复平面）

本组 11 个工具。

### 07. `mathboard_read`

**用途**：只读读取当前 2D 数学画板或同会话 Canvas 后台 2D 数学文件。

**定义（schema.description 原文）**：读取当前 2D 数学画板的只读 JSON 摘要：mathBoard.version / title / viewport、objectCount 与 objects（每个对象的 id、kind、label 及全部几何参数）。activeDimension 显示当前舞台维度；复平面用 mathboard_complex_read；当前若是3D请改用 mathboard3d_read 或 mathboard_set_dimension。Canvas后台文件可传 fileId 读取该会话归档画板。任何写入前先用本工具确认已有对象 id 与参数；它不修改任何内容，2D新增/修改用 mathboard_upsert、删除用 mathboard_remove。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep, MathStep] · TeachingBranch[CanvasStep, MathStep] · StepFollowup[CanvasStep, MathStep] · Prefetch[CanvasStep, MathStep]

**参数**

顶层无必填字段。

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `fileId` | string | 否 | — | 可选：mathboard_create_file 返回的当前会话后台数学文件 id；省略读取活动数学画板。 |

**返回**：JSON 文本：`mathBoard`（version/title/viewport 等）、`objectCount`、`objects`（id/kind/label/几何/样式）、`activeDimension`、可用时 `fileId`、`guidance`、下一步提示；只读，`ui_effect=null`。

**围栏**：

- `fileId` 可选，但只指向同会话 Canvas 后台数学文件；无 fileId 时需要当前活动数学舞台，维度不符会被维度错配围栏拒绝。
- 只读：返回模型可见的 JSON 摘要，不写锁/不增 revision/无 UI effect；不返回隐藏的 view/相机写入能力。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 08. `mathboard_upsert`

**用途**：按 id/整批写入 2D 数学画板对象、标题或整批替换。

**定义（schema.description 原文）**：仅编辑当前 2D 数学画板的语义内容：新增或按 id 整对象替换 objects（最多200项）。**每项必须是完整几何对象，不是只改样式**：已有 id 也要重传该 kind 的全部几何；唯一例外是 {id,color} 单字段颜色补丁。缺坐标/引用/半径会被后端以 INVALID_MATHBOARD_OBJECT 拒绝（整批不写入），不会假成功。各 kind 必填：point=x,y（有限数字或表达式如 "a+1"）或 construct{type,a,b,...}；segment/ray/vector=from,to；line=from,to 或 construct{type,through,line,...}；circle=center 且 radius 或 through（center/through 都填已有点的 id）；polygon=vertices（至少3个点id）；function=expr；slider=name,min,max,step,value；angle=from,vertex,to；measure=metric（distance/slope 用 a,b；area 用 polygon；angle 用 a,vertex,b）。construct.type：point 用 midpoint/intersection/perpendicularFoot/circumcenter；line 用 parallel/perpendicular/perpendicularBisector/angleBisector。引用必须指向已存在或同批新增对象。replace:true 才整体替换数组（空数组清空）。color 取 primary蓝/secondary橙/tertiary黄/error红/muted灰，null清除；不要 red/#hex。先 open_teaching_stage(stage="math")，写入前先 mathboard_read（读回的对象可原样修改后整对象传回）。未改动的旧残缺对象可 mathboard_remove 后重建。viewport/相机/选区/主题不可写，会被拒绝。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep, MathStep] · TeachingBranch[CanvasStep, MathStep] · StepFollowup[CanvasStep, MathStep] · Prefetch[CanvasStep, MathStep]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `fileId` | string | 否 | — | 可选：在 Canvas 中用 mathboard_create_file 创建的后台数学文件 id。带 fileId 时只修改该后台文件，不切换当前舞台；用 mathboard_read(fileId) 先确认对象。 |
| `objects` | object[] | 是 | 最多项 200 | 要按 id upsert 的 MathBoard 对象数组；每项必须有非空字符串 id 与 kind，其余几何/样式字段见工具描述。 |
| `objects[].a` | string | 否 | — | measure/construct 的引用对象 id。 |
| `objects[].b` | string | 否 | — | measure/construct 的引用对象 id。 |
| `objects[].c` | string | 否 | — | circumcenter 的第三个点 id。 |
| `objects[].center` | string | 否 | — | circle 必填：圆心的点 id。 |
| `objects[].color` | string &#124; null | 否 | 枚举：`primary` / `secondary` / `tertiary` / `error` / `muted` | 对象语义色：primary蓝、secondary橙、tertiary黄、error红/警示、muted灰；null可清除恢复默认。 |
| `objects[].construct` | object | 否 | — | point 的派生构造，或 line 的平行/垂直等构造。对象必须用 type 指定且给齐引用。 |
| `objects[].construct.a` | string | 否 | — |  |
| `objects[].construct.b` | string | 否 | — |  |
| `objects[].construct.c` | string | 否 | — |  |
| `objects[].construct.from` | string | 否 | — |  |
| `objects[].construct.index` | number | 否 | — |  |
| `objects[].construct.line` | string | 否 | — |  |
| `objects[].construct.point` | string | 否 | — |  |
| `objects[].construct.through` | string | 否 | — |  |
| `objects[].construct.to` | string | 否 | — |  |
| `objects[].construct.type` | string | 父级必填 | 枚举：`midpoint` / `intersection` / `perpendicularFoot` / `circumcenter` / `parallel` / `perpendicular` / `perpendicularBisector` / `angleBisector` |  |
| `objects[].construct.vertex` | string | 否 | — |  |
| `objects[].dashed` | boolean | 否 | — |  |
| `objects[].expr` | string | 否 | — | function 必填：y = f(x) 的右侧表达式，如 "x^2-1"。 |
| `objects[].fillOpacity` | number | 否 | — |  |
| `objects[].fixed` | boolean | 否 | — | point 可选：固定坐标。 |
| `objects[].from` | string | 否 | — | segment/ray/vector/line/angle 必填：起点的对象 id。 |
| `objects[].helper` | boolean | 否 | — | point 可选：内部辅助点。 |
| `objects[].hidden` | boolean | 否 | — |  |
| `objects[].id` | string | 父级必填 | — | 非空且唯一的对象 id。 |
| `objects[].kind` | string | 否 | 枚举：`point` / `segment` / `line` / `ray` / `vector` / `circle` / `polygon` / `function` / `slider` / `angle` / `measure` | 对象类型。新增或整对象更新必填；已有对象仅改 color 可省略（{id,color} 颜色补丁）。 |
| `objects[].label` | string | 否 | — |  |
| `objects[].labelOffset` | number[] | 否 | 最少项 2；最多项 2 |  |
| `objects[].max` | number | 否 | — | slider 必填最大值，须大于 min。 |
| `objects[].metric` | string | 否 | 枚举：`distance` / `slope` / `area` / `angle` | measure 必填；按 metric 同时提供相应引用。 |
| `objects[].min` | number | 否 | — | slider 必填最小值。 |
| `objects[].name` | string | 否 | — | slider 必填：表达式里引用的变量名（字母/下划线开头，不能是 x、y、sin 等保留名）；同一画板不可重名。 |
| `objects[].polygon` | string | 否 | — | measure(metric=area) 必填：被测量的 polygon id。 |
| `objects[].radius` | number &#124; string | 否 | — | circle：半径数字或表达式；与 through 二选一。 |
| `objects[].showValue` | boolean | 否 | — |  |
| `objects[].step` | number | 否 | — | slider 必填正步长。 |
| `objects[].strokeWidth` | number | 否 | — |  |
| `objects[].through` | string | 否 | — | circle：圆上一点的 id；与 radius 二选一。 |
| `objects[].to` | string | 否 | — | segment/ray/vector/line/angle 必填：终点或角的另一边的点 id。 |
| `objects[].value` | number | 否 | — | slider 必填当前值，须在 min..max。 |
| `objects[].vertex` | string | 否 | — | angle：角的顶点 id；measure(angle)：顶点 id。 |
| `objects[].vertices` | string[] | 否 | 最少项 3 | polygon 必填：至少3个顶点的对象 id，按环绕顺序。 |
| `objects[].x` | number &#124; string | 否 | — | point 必填：自由点横坐标（数字或表达式）；slider 可选：手柄横坐标数字。 |
| `objects[].xMax` | number &#124; string | 否 | — | function 可选绘图区右界。 |
| `objects[].xMin` | number &#124; string | 否 | — | function 可选绘图区左界。 |
| `objects[].y` | number &#124; string | 否 | — | point 必填：自由点纵坐标（数字或表达式）；slider 可选：手柄纵坐标数字。 |
| `replace` | boolean | 否 | 默认 `false` | true 时用本次 objects 整体替换 objects 数组（可传空数组清空）；false/省略为按 id 增量 upsert。 |
| `title` | string &#124; null | 否 | — | 可选：设置数学画板标题（传 null 清除） |

**返回**：确认文本：新增 N/更新 N（或整体替换）、本批改动对象、当前对象摘要、下一步提示；`ui_effect=CanvasMutated`，`focus_target_id` 指向本批最后/首个有效对象。

**围栏**：

- 单批 `objects` 最多 200 项；每项必须有非空唯一 id 和合法 kind。整对象写入时必须提供该 kind 的完整几何；唯一可局部补丁是 `{id,color}`。缺字段/引用类型错误/重复 id 整批原子拒绝（`INVALID_MATHBOARD_OBJECT`）。
- `viewport` 与未支持动作字段只读/拒绝（`VIEWPORT_READ_ONLY`、`UNSUPPORTED_MATHBOARD_ACTION_FIELD`）；不得借本工具写任意画布 JSON 或手写 mathboard 围栏；颜色只准 primary/secondary/tertiary/error/muted/null。
- `replace` 默认 false（按 id upsert）；true 整体替换 objects 但保留视图/标题/未知画板字段，可传空数组清空。带 `fileId` 只改同会话后台归档，不切舞台；成功才 revision+1 并 `CanvasMutated`。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 09. `mathboard_create_file`

**用途**：在 Canvas 会话后台创建一个不切换当前舞台的 2D/3D/复平面数学画板文件。

**定义（schema.description 原文）**：在 Canvas 舞台为当前会话在后台创建一个不切换舞台的空白 .mathboard 文件（dimension=2d、3d 或 complex），返回 fileId。它不会改变当前画布、活动文件、步骤或选择。随后用 mathboard_upsert（2D）或 mathboard3d_upsert（3D）或 mathboard_complex_upsert（复平面）并传同一 fileId 绘制，完成后调用 canvas_insert_math_image(fileId=...) 把只读数学图插到当前画布。适合边讲画布/知识卡、边在后台生成数学图再嵌入；不要用 study_file_create 切换离开当前画布。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep] · TeachingBranch[CanvasStep] · StepFollowup[CanvasStep]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `dimension` | string | 否 | 枚举：`2d` / `3d` / `complex`；默认 `2d` | 后台数学图维度。 |
| `title` | string | 是 | — | 1~80字图像标题，也用作唯一 .mathboard 文件名。 |

**返回**：确认文本含 dimension、标题、`fileId`、文件名及后续读写建议；`ui_effect=CanvasMutated`（新增归档文件，不聚焦、不切换活动舞台/文件/Step）。

**围栏**：

- `prefetch=true` 拒绝（不在私有预取草稿中建后台文件）；必须当前是 Canvas 舞台，否则 `MATHBOARD_BACKGROUND_ONLY_IN_CANVAS`/`STAGE_REQUIRES_STEP`。
- `title` 必填且 1–80 字由后端清理为合法文件名；`dimension` 默认/枚举见参数表。新文件 id 为 `sf-mathbg-*`，初始为空画板；不改当前舞台、活动文件、卡片或 Step。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 10. `mathboard_set_dimension`

**用途**：在当前数学画板中切换 2D、3D、复平面显示维度并保留各维度内容。

**定义（schema.description 原文）**：复平面用 mode="complex"，切换后用 mathboard_complex_read / mathboard_complex_upsert / mathboard_complex_remove。支持在当前 MathStep 教学中自主切换数学画板的维度（"2d" 平面或 "3d" 空间）。只改 MathBoardSpec.mode，2D 对象/3D 场景各自保留，不丢内容；3D 首次切换自动建空 scene3d。切到3D后必须用 mathboard3d_read / mathboard3d_upsert / mathboard3d_remove，切回2D用 mathboard_read / mathboard_upsert / mathboard_remove。仅在活动数学画板舞台使用；Canvas后台作图改用 mathboard_create_file。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[MathStep] · TeachingBranch[MathStep] · StepFollowup[MathStep] · Prefetch[MathStep]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `mode` | string | 是 | 枚举：`2d` / `3d` / `complex` | 目标维度。 |

**返回**：确认文本说明新维度及下一步工具；`ui_effect=CanvasMutated`、不聚焦。

**围栏**：

- 仅当前活动数学舞台可用；`mode` 只允许 `2d|3d|complex`，未知字段拒绝（`UNSUPPORTED_MATHBOARD_ACTION_FIELD`）。没有专门的 `ctx.prefetch` 拦截，因此在 Prefetch 角色允许时只在隔离预取草稿上切换。
- 只改 `MathBoardSpec.mode`，保留 2D 对象、3D scene3d、复平面对象；同时写回活动 Step 快照并 `CanvasMutated`，不丢内容。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 11. `mathboard_complex_read`

**用途**：读取复平面对象、视口和维度状态。

**定义（schema.description 原文）**：读取复平面中的对象和视口。先调用 mathboard_set_dimension(mode="complex")，或传同会话 Canvas 后台复平面文件的 fileId。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep, MathStep] · TeachingBranch[CanvasStep, MathStep] · StepFollowup[CanvasStep, MathStep] · Prefetch[CanvasStep, MathStep]

**参数**

顶层无必填字段。

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `fileId` | string | 否 | — |  |

**返回**：JSON 文本：`mathBoard`（复平面 objects/viewport 等）、`objectCount`、`activeDimension:"complex"`、`fileId`（后台文件时）、`guidance`/下一步提示；只读。

**围栏**：

- 省略 fileId 需活动数学舞台且维度必须是 complex；fileId 必须同会话 Canvas 后台文件。维度不符返回 `MATHBOARD_DIMENSION_MISMATCH`。只读无副作用。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 12. `mathboard_complex_upsert`

**用途**：向复平面按 id 新增或替换对象，默认增量、可整批替换。

**定义（schema.description 原文）**：按 id 写入复平面。复数用 point，x 是实部，y 是虚部，例如 {id:'p',kind:'point',label:'z',x:3,y:4}。用两个点的 id 作 from/to 可画 vector、segment 或 line。圆为 circle，center 是点 id，radius 是半径。其它几何同 mathboard_upsert。已有对象可以仅传 id 和 color 改色。视口只读，replace:true 整体替换，Canvas 后台文件传 fileId。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep, MathStep] · TeachingBranch[CanvasStep, MathStep] · StepFollowup[CanvasStep, MathStep] · Prefetch[CanvasStep, MathStep]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `fileId` | string | 否 | — |  |
| `objects` | object[] | 是 | 最多项 200 |  |
| `objects[].center` | string | 否 | — |  |
| `objects[].color` | string | 否 | 枚举：`primary` / `secondary` / `tertiary` / `error` / `muted` |  |
| `objects[].from` | string | 否 | — |  |
| `objects[].id` | string | 父级必填 | — |  |
| `objects[].kind` | string | 否 | — |  |
| `objects[].label` | string | 否 | — |  |
| `objects[].radius` | number | 否 | — |  |
| `objects[].to` | string | 否 | — |  |
| `objects[].x` | number | 否 | — |  |
| `objects[].y` | number | 否 | — |  |
| `replace` | boolean | 否 | — |  |

**返回**：确认文本：新增/更新计数、本批对象与当前对象摘要（或整体替换）；`ui_effect=CanvasMutated`，按对象 id 聚焦末/首项。

**围栏**：

- 与 2D upsert 同一套严格校验：单批≤200、id 唯一、完整几何或 `{id,color}` 补丁、颜色/引用类型/表达式合法、拒绝 viewport 等未知字段；整批原子拒绝。
- `fileId` 省略时需活动复平面；带 fileId 时只改同会话后台文件。`replace:true` 可清空；成功 `CanvasMutated` 并聚焦对象。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 13. `mathboard_complex_remove`

**用途**：从复平面按 id 删除对象及其依赖图元。

**定义（schema.description 原文）**：从复平面按 id 删除对象和依赖的几何图形。Canvas 后台文件传 fileId。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep, MathStep] · TeachingBranch[CanvasStep, MathStep] · StepFollowup[CanvasStep, MathStep] · Prefetch[CanvasStep, MathStep]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `fileId` | string | 否 | — |  |
| `ids` | string[] | 是 | 最多项 200 |  |

**返回**：确认文本：已删除 id、自动级联删除的依赖对象、剩余对象摘要；未有匹配时返回「未找到」说明且不写；有改动时 `ui_effect=CanvasMutated`。

**围栏**：

- `ids` 非空字符串且单次≤200；省略 fileId 需活动复平面；只改目标后台文件。按 id 级联删除所有直接/间接依赖对象；找不到的 id 忽略并说明，无匹配不写。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 14. `mathboard3d_read`

**用途**：只读读取 3D 数学场景对象、相机视图和维度状态。

**定义（schema.description 原文）**：读取当前3D数学画板的只读JSON：mathBoard3d.version/title/objects/view、objectCount、activeDimension。先切换 mathboard_set_dimension(mode="3d")，或对 Canvas 后台3D文件传 fileId。view/相机/缩放只读；任何写入前先读，新增/修改用 mathboard3d_upsert、删除用 mathboard3d_remove。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep, MathStep] · TeachingBranch[CanvasStep, MathStep] · StepFollowup[CanvasStep, MathStep] · Prefetch[CanvasStep, MathStep]

**参数**

顶层无必填字段。

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `fileId` | string | 否 | — | 可选：Canvas后台3D数学文件id；省略读取当前活动的3D场景。 |

**返回**：JSON 文本：`mathBoard3d`（version/title/objects/view）、`objectCount`、`activeDimension:"3d"`、`fileId`、`guidance`、下一步提示；只读。

**围栏**：

- 省略 fileId 需活动数学舞台且模式 3d；带 fileId 需同会话 Canvas 后台 3D 文件；维度不符 `MATHBOARD_DIMENSION_MISMATCH`，归档不存在 `MATHBOARD_FILE_NOT_FOUND`。
- 只读返回 JSON；view/相机/缩放只读，不可写。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 15. `mathboard3d_upsert`

**用途**：向 3D 场景按 id 新增/替换对象、标题或整批替换。

**定义（schema.description 原文）**：仅编辑3D数学画板scene3d.objects（仿照2D的整对象upsert）。objects最多200项；每项必须给完整几何（不能只给label/color等样式；唯一例外 {id,color} 颜色补丁）。point3d/vector3d 必填 x,y,z（数字或表达式）；segment3d 必填 from,to（point3d的id）；slider3d 必填唯一合法变量名name和min,max,step,value；polygon3d 必填vertices（≥3个point3d id）；box3d 必填中心x,y,z与width,depth,height；sphere3d 必填center（点id）与radius；cylinder3d/cone3d 必填center,radius,height；surface3d 必填 z=expr（含x,y的表达式）与xMin,xMax,yMin,yMax（可选resolution 6..48、wireframe）。引用必须存在且是point3d。缺字段/错误引用会以 INVALID_MATHBOARD3D_OBJECT 拒绝整批，不会假成功。replace:true 才整体替换 objects；空数组与 replace:true 清空。color 取 primary/secondary/tertiary/error/muted，null清除。view/相机不可写。教学时先 set_dimension 3d，再每步少量对象、stage_point_and_say、commit_step；Canvas后台文件必须带 fileId 并使用 mathboard_create_file 创建的文件。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep, MathStep] · TeachingBranch[CanvasStep, MathStep] · StepFollowup[CanvasStep, MathStep] · Prefetch[CanvasStep, MathStep]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `fileId` | string | 否 | — | 可选：Canvas后台3D文件id；带此字段不会切舞台，完成后 canvas_insert_math_image(fileId)。 |
| `objects` | any[] | 是 | 最多项 200 | 要按id整对象upsert的3D对象；每项必须完整。 |
| `objects[].center` | string | 否 | — | sphere3d/cylinder3d/cone3d必填：中心或底面圆心的point3d id。 |
| `objects[].color` | string &#124; null | 否 | 枚举：`primary` / `secondary` / `tertiary` / `error` / `muted` / `null` |  |
| `objects[].dashed` | boolean | 否 | — |  |
| `objects[].depth` | number &#124; string | 否 | — | box3d必填深。 |
| `objects[].expr` | string | 否 | — | surface3d必填：z=f(x,y)右侧表达式，如 "x^2-y^2"；可用数学函数与 slider 参数。 |
| `objects[].fillOpacity` | number | 否 | — |  |
| `objects[].from` | string | 否 | — | segment3d必填：起点point3d id。 |
| `objects[].height` | number &#124; string | 否 | — | box3d/cylinder3d/cone3d必填高。 |
| `objects[].hidden` | boolean | 否 | — |  |
| `objects[].id` | string | 父级必填 | — |  |
| `objects[].kind` | string | 否 | 枚举：`point3d` / `segment3d` / `vector3d` / `slider3d` / `polygon3d` / `box3d` / `sphere3d` / `cylinder3d` / `cone3d` / `surface3d` |  |
| `objects[].label` | string | 否 | — |  |
| `objects[].labelOffset` | number[] | 否 | 最少项 2；最多项 2 |  |
| `objects[].max` | number | 否 | — |  |
| `objects[].min` | number | 否 | — |  |
| `objects[].name` | string | 否 | — | slider3d必填：表达式变量名，不可是数学保留名，不能与其它slider重名。 |
| `objects[].radius` | number &#124; string | 否 | — | sphere3d/cylinder3d/cone3d必填半径（正值/表达式）。 |
| `objects[].resolution` | integer | 否 | 最小 6；最大 48 | surface3d可选网格分辨率。 |
| `objects[].step` | number | 否 | — |  |
| `objects[].strokeWidth` | number | 否 | — |  |
| `objects[].to` | string | 否 | — | segment3d必填：终点point3d id。 |
| `objects[].value` | number | 否 | — |  |
| `objects[].vertices` | string[] | 否 | 最少项 3 | polygon3d必填：≥3个point3d id。 |
| `objects[].width` | number &#124; string | 否 | — | box3d必填宽（正值/表达式）。 |
| `objects[].wireframe` | boolean | 否 | — | surface3d可选线框。 |
| `objects[].x` | number &#124; string | 否 | — | point3d/vector3d必填x；box3d必填中心x。 |
| `objects[].xMax` | number &#124; string | 否 | — | surface3d必填x上界。 |
| `objects[].xMin` | number &#124; string | 否 | — | surface3d必填x下界。 |
| `objects[].y` | number &#124; string | 否 | — | point3d/vector3d必填y；box3d必填中心y。 |
| `objects[].yMax` | number &#124; string | 否 | — | surface3d必填y上界。 |
| `objects[].yMin` | number &#124; string | 否 | — | surface3d必填y下界。 |
| `objects[].z` | number &#124; string | 否 | — | point3d/vector3d必填z；box3d必填中心z。 |
| `replace` | boolean | 否 | 默认 `false` | true整体替换；false按id增量。 |
| `title` | string &#124; null | 否 | — | 可选设置画板标题；null清除。 |

**返回**：确认文本：新增/更新或整体替换计数、改动与当前对象摘要；`ui_effect=CanvasMutated`，聚焦最后/首个对象。

**围栏**：

- 单批 objects≤200、id 非空唯一；整对象必须完整几何（唯一例外 `{id,color}`），引用必须指向存在的相应 kind；任何对象/引用/字段错整批不写（`INVALID_MATHBOARD3D_OBJECT`、`INVALID_MATHBOARD_COLOR` 等）。
- view/相机/缩放只读：出现 `view` 等拒绝 `VIEW_READ_ONLY_3D`；未知顶层/动作字段拒绝；颜色语义同 2D。`replace:true` 反馈必须显示整体替换后的总数，不伪装增量。
- `fileId` 只能指向同会话后台 3D 文件；带 fileId 不影响活动舞台。无 fileId 时要求当前活动数学舞台且为 3D；成功原子写并 `CanvasMutated`。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 16. `mathboard3d_remove`

**用途**：从 3D 场景按 id 删除对象及依赖图元。

**定义（schema.description 原文）**：从3D数学画板删除ids指定的对象（单次≤200）。会自动连带删除直接/间接引用被删point3d的segment3d、polygon3d、sphere3d、cylinder3d、cone3d，返回连带id和剩余对象；不存在的id忽略并说明。不修改2D对象。教学时切到3D并先mathboard3d_read；Canvas后台文件传同一fileId。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep, MathStep] · TeachingBranch[CanvasStep, MathStep] · StepFollowup[CanvasStep, MathStep] · Prefetch[CanvasStep, MathStep]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `fileId` | string | 否 | — | 可选：Canvas后台3D数学文件id。 |
| `ids` | string[] | 是 | 最多项 200 |  |

**返回**：确认文本：移除 id、级联依赖 id、剩余对象摘要；无匹配时返回未找到提示且不写；有改动时 `ui_effect=CanvasMutated`。

**围栏**：

- `ids` 非空≤200；只允许在 3D 维度/3D 后台文件删除，不修改 2D/复平面；级联删依赖被删 point3d 的图元；无匹配只说明不写。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 17. `mathboard_remove`

**用途**：从 2D 数学画板按 id 删除对象并级联删除依赖图元。

**定义（schema.description 原文）**：从数学画板删除指定 id 的对象（ids 为非空字符串数组，单次最多 200 个）。删除会自动连带删除所有直接或间接引用被删对象的依赖对象（如引用了被删点的线、圆、多边形、角），避免悬空引用；返回内容会列明连带删除的 id 与剩余对象。找不到的 id 会被忽略并在结果中说明。删除后前端立即刷新；之后修改前请重新 mathboard_read，并按单步节奏讲解/commit_step。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep, MathStep] · TeachingBranch[CanvasStep, MathStep] · StepFollowup[CanvasStep, MathStep] · Prefetch[CanvasStep, MathStep]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `fileId` | string | 否 | — | 可选：Canvas后台2D数学文件id（来自 mathboard_create_file）；只删除该后台文件内的对象。 |
| `ids` | string[] | 是 | 最多项 200 | 要删除的对象 id 列表 |

**返回**：确认文本：显式删除与级联依赖 id、忽略的不存在 id、剩余对象摘要；有改动时 `ui_effect=CanvasMutated`。

**围栏**：

- `ids` 非空字符串、单次≤200；省略 fileId 需活动 2D 数学舞台，fileId 只指向同会话 Canvas 后台 2D 文件。级联删除直接/间接依赖；不存在 id 忽略并明示；成功 `CanvasMutated`。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

---

## 画布、导图与 Markdown 笔记

本组 7 个工具。

### 18. `canvas_upsert_card`

**用途**：在自由画布新增/更新知识卡，可原子附带一条来源→新卡的推演边。

**定义（schema.description 原文）**：在自由画布上创建或更新一张知识卡（note 普通笔记；clip 摘录与 live 自测都是笔记卡的子卡类型，仍沿用兼容 kind，不另设独立创建入口）/mindmap/slide-stage。每个 Step 围绕一个知识组可新建 1~6 张短而聚焦的卡片，内容长就拆成多张（每次用不同 id）。**连线是知识卡创建的必需部分**：每张新建卡（除空白画布的第一张根卡外）都必须在同一次调用传 `connectFrom=已存在的源卡id`（建议同时传 `linkLabel` 简述关系），自动生成 source→新卡 的边；如需其他方向/多条关系再用 `canvas_connect` 补边。只在更新标题/正文时省略 connectFrom。全部卡都连接并用 stage_point_and_say 逐张讲完后，只调用一次 commit_step；任何新卡仍孤立会被【知识卡连线护栏】拒绝提交。传已有 id 是更新，不占新增名额。`markdown` 支持完整 Markdown 与 `$LaTeX$` 公式，并可内嵌 ```flowchart（Mermaid 流程图）或 ```chart（JSON 图表）围栏块直接渲染图形。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep, SocraticDrill, PaperReading] · TeachingBranch[CanvasStep, SocraticDrill, PaperReading] · StepFollowup[CanvasStep, SocraticDrill, PaperReading] · Prefetch[CanvasStep, SocraticDrill, PaperReading]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `connectFrom` | string | 否 | — | 必填（新建卡且画布已有卡时）：已存在的源卡 id。写卡的同时原子创建 source→本卡 的有向边；源卡不存在则整次写入被拒绝，不消耗卡片额度。更新已有卡时可省略。 |
| `id` | string | 是 | — | 卡片唯一 ID（如 step-node-4） |
| `kind` | string | 否 | 枚举：`note` / `clip` / `mindmap` / `slide-stage` / `live` / `text` / `image` |  |
| `linkLabel` | string | 否 | — | 可选：与 connectFrom 同时使用，写在这条关系边上的简短推演关系（如“由定义推出”“特例”“逆否”）。 |
| `markdown` | string | 是 | — | 卡片正文，支持 Markdown、$行内$ 与 $$块级$$。可嵌入 ```flowchart 或 ```chart 围栏块。flowchart 用 `flowchart TD`：A([开始])、B[矩形]、C{判断}、D[[子流程]]、E[/输入输出/]、F((圆))；连线 A --> B、C -->&#124;是&#124; B；含公式、括号或标点的标签用双引号字符串。chart 是严格 JSON：含 type、title、labels、series:[{name,data}]；type 支持 bar/line/area/pie/scatter/radar/gauge/funnel/heatmap/treemap/sunburst/themeRiver/candlestick/boxplot/graph/sankey/tree/parallel/calendar/pictorialBar/lines/map/custom，variant 可选且不确定时省略。数据：bar/line/area 为数值，pie 单系列，scatter 为 [x,y]，candlestick 为 [开,收,低,高]，boxplot 为 [最小,Q1,中位,Q3,最大]，lines 为 [x1,y1,x2,y2]；graph/sankey 需 links:[{source,target,value}]；calendar labels 为 YYYY-MM-DD；tree/custom 等复杂类型见图表编辑器。 |
| `title` | string | 是 | — |  |
| `x` | number | 否 | — |  |
| `y` | number | 否 | — |  |

**返回**：确认文本（更新/新建卡片标题与自动连接来源）；`ui_effect=CanvasMutated`，`focus_target_id=该卡 id`。

**围栏**：

- `id/title/markdown` 必填；含 `stepBadge` 任何值一律拒绝 `STEP_BADGE_READ_ONLY`；正文出现 mathboard/波浪线 mathboard 围栏拒绝 `MATHBOARD_FENCE_WRITE_BLOCKED`。kind 仅枚举值（未知值后端落为 note，不应用于模型协议）。
- `connectFrom` 若给出必须是当前画布另一张已存在的卡（非自身），否则整次不写且不占额度；`linkLabel` 随该边保存。新卡每 Step 最多 6 张；第 1 张与单卡合法，其余由 `connectFrom`/`canvas_connect` 接入，commit_step 再检查孤立。
- 新卡初始化 `digestion=aiDraft`、`stepBadge=null`；更新已有 id 不占新增额度并保留来源行。成功 bump revision 并通过 `CanvasMutated` 发给前端。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 19. `markdown_note_upsert`

**用途**：创建、重命名或更新当前会话的 Markdown 笔记，支持 replace/append。

**定义（schema.description 原文）**：创建或更新当前会话的 Markdown 笔记（GFM、$...$、$$...$$），默认整体替换或 mode="append" 追加；写入后即时刷新。图表围栏格式见 markdown 参数说明。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat] · TeachingBranch[GeneralChat] · StepFollowup[GeneralChat] · Prefetch[GeneralChat]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `fileName` | string | 否 | — | 可选：笔记文件名（自动补全 .md 后缀）。当前会话没有可更新的笔记时会用它在笔记舞台新建一篇；更新已有笔记时传入则重命名该笔记。 |
| `markdown` | string | 是 | — | 要写入的完整 Markdown 正文，支持 GFM 与 $...$ / $$...$$。可嵌入 ```flowchart 或 ```chart 围栏块。flowchart 用 `flowchart TD`：A([开始])、B[矩形]、C{判断}、D[[子流程]]、E[/输入输出/]、F((圆))；连线 A --> B、C -->&#124;是&#124; B；含公式、括号或标点的标签用双引号字符串。chart 是严格 JSON：含 type、title、labels、series:[{name,data}]；type 支持 bar/line/area/pie/scatter/radar/gauge/funnel/heatmap/treemap/sunburst/themeRiver/candlestick/boxplot/graph/sankey/tree/parallel/calendar/pictorialBar/lines/map/custom，variant 可选且不确定时省略。数据：bar/line/area 为数值，pie 单系列，scatter 为 [x,y]，candlestick 为 [开,收,低,高]，boxplot 为 [最小,Q1,中位,Q3,最大]，lines 为 [x1,y1,x2,y2]；graph/sankey 需 links:[{source,target,value}]；calendar labels 为 YYYY-MM-DD；tree/custom 等复杂类型见图表编辑器。 |
| `mode` | string | 否 | 枚举：`replace` / `append`；默认 `replace` | 写入方式：replace（默认，用 markdown 整体替换原笔记正文）或 append（在原文末尾追加，使用空行分隔段落）。 |
| `noteId` | string | 否 | — | 可选：要更新的笔记 ID。省略时依次使用当前活跃笔记（activeNoteId）或当前会话的第一篇笔记；传入不存在的 ID 时不改动其他笔记。 |

**返回**：确认文本（已更新/追加/新建、文件名、id、字符数及舞台同步）；`ui_effect=CanvasMutated`。缺目标且无 fileName 时返回普通文本提示，不是异常。

**围栏**：

- `markdown` 必填；替换/追加不可手写 mathboard 围栏（`MATHBOARD_FENCE_WRITE_BLOCKED`），须用 `canvas_insert_math_image`。`mode` 默认 replace；append 用空行分隔。
- 目标解析顺序：显式 `noteId` → 当前 `activeNoteId` → 第一笔记；不存在的 noteId 不修改其他笔记而返回提示；无目标且给 `fileName` 才新建，文件名经净化补 `.md` 且避免冲突；给 fileName 可重命名当前目标。
- 成功后同步活动会话 notes、bump revision、`CanvasMutated`；不写聊天/Step。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 20. `canvas_insert_math_image`

**用途**：把同会话的数学画板以只读文件引用卡插入当前画布，不复制源码。

**定义（schema.description 原文）**：把当前学习会话中已经绘制好的2D、3D 或复平面数学画板以文件名引用方式插入当前画布，卡片只保存引用、不复制源码，3D卡显示只读空间图并支持调整大小。必须先处于画布舞台（open_teaching_stage(stage="canvas")或已在Canvas）。推荐流程：Canvas中 mathboard_create_file(title,dimension:"2d"|"3d") → 用 mathboard_upsert 或 mathboard3d_upsert 带 fileId 在后台绘制（期间不切换画布）→ 本工具带 fileId 插入。也可省略fileId使用当前会话活动数学文件。由舞台动作层校验，不要手写 mathboard fence、viewport、view 或坐标JSON。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep, SocraticDrill, PaperReading] · TeachingBranch[CanvasStep, SocraticDrill, PaperReading] · StepFollowup[CanvasStep, SocraticDrill, PaperReading] · Prefetch[CanvasStep, SocraticDrill, PaperReading]

**参数**

顶层无必填字段。

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `fileId` | string | 否 | — | 可选：同一会话的数学画板文件 id；省略使用当前数学画板 |

参数围栏补充：顶层对象禁止未知字段（`additionalProperties:false`）。

**返回**：确认文本说明已插入只读引用卡 id、fileId/文件名与维度；`ui_effect=CanvasMutated`，聚焦新卡。

**围栏**：

- `prefetch=true` 拒绝「预取回合不插入卡片」；只允许 Canvas 舞台，`fileId` 可省略取目标数学文件；必须同会话已存在可用快照，否则拒绝（不跨会话/不伪造）。
- 只读引用卡：kind=note、默认 520×420、`manualHeight:true`、`refDocId` 指向文件名、`stepBadge=null`；不复制数学源码、不改源文件/不切舞台。受每 Step 6 张新卡额度限制；成功 `CanvasMutated`。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 21. `canvas_connect`

**用途**：在两张已存在画布卡片之间新建或更新有向推演路径。

**定义（schema.description 原文）**：在画布两张已存在知识卡之间绘制/更新有向推演连线 source→target。每张新知识卡都必须至少接入一条边；创建时若漏传 canvas_upsert_card.connectFrom，请在 commit_step 前调用本工具补齐（按讲解顺序连接，可用 label 写明关系，分支卡连到它依据的卡）。source=target 或任一端不存在时拒绝且不写边；commit_step 的【知识卡连线护栏】会列出仍未连接的新卡。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep, PaperReading] · TeachingBranch[CanvasStep, PaperReading] · StepFollowup[CanvasStep, PaperReading] · Prefetch[CanvasStep, PaperReading]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `highlighted` | boolean | 否 | — |  |
| `id` | string | 否 | — |  |
| `label` | string | 否 | — |  |
| `source` | string | 是 | — |  |
| `target` | string | 是 | — |  |

**返回**：确认文本「已连接推演路径 `id`」；`ui_effect=CanvasMutated`（新/更新边并高亮动画）。

**围栏**：

- `source/target` 必填；自环、任一端不存在均拒绝且不建边；重复 id 只更新已有边。默认 `highlighted=true` 且动画同步；`id` 省略为 `edge-source-target`。
- `source/target` 是否存在在写锁内验证；成功 revision+1、`CanvasMutated`。commit_step 对新知识卡的入/出边做最终护栏。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 22. `mindmap_upsert_node`

**用途**：向思维导图新增单个节点或更新某个父节点下的直接子节点。

**定义（schema.description 原文）**：向当前思维导图新增或更新一个子节点。新增时 id 必须是全树唯一的新 id（绝不能复用根节点 id 如 mm-root）；已有 id 只有在它是 parentId 的直接子节点时才可更新。id 冲突或父节点不存在会报错且不修改导图。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[MindmapStep] · TeachingBranch[MindmapStep] · StepFollowup[MindmapStep] · Prefetch[MindmapStep]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `id` | string | 是 | — | 节点 ID。新增时必须与根和所有已有节点都不同（如 mm-ch1）；仅当是本父节点的直接子节点时用于更新，不能把已有 id 挪到另一个父节点下 |
| `imageUrl` | string &#124; null | 否 | — | 可选配图：http(s) 图片地址或 png/jpeg/webp/gif data URL；省略保留原图，传 null 移除 |
| `note` | string | 否 | — |  |
| `parentId` | string | 是 | — | 已存在的父节点 ID（根节点通常为 mm-root；不确定时先 stage_read_mindmap） |
| `text` | string | 是 | — |  |

**返回**：确认文本「已更新导图节点 id: text」或新节点成功信息；`ui_effect=CanvasMutated`，聚焦该节点。

**围栏**：

- `id/parentId/text` 必填。新 id 必须全树唯一；复用根节点或别处已有 id 返回 `MINDMAP_ID_CONFLICT`；父不存在 `MINDMAP_PARENT_NOT_FOUND`，均不修改。已有 id 仅能作为该父节点的直接子节点更新，不能借机换父。
- 普通模式每 Step 只能新增 1 个导图节点（计数 `nodes_inserted_this_step`）；超限返回【单步节奏护栏】不写。`imageUrl` 仅接受 png/jpeg/webp/gif data URL（≤1,800,000 字符串）或 http(s) URL（≤2048）及 null；省略保留原图、null 清除。
- 新增/更新节点并同步相关 Step 快照的节点文本/备注/图片；成功 `CanvasMutated` 聚焦节点 id。`commit_step` 还会校验本步唯一新节点是否被讲解焦点锚定。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 23. `mindmap_move_node`

**用途**：连同整棵子树移动已有导图节点到新父节点/位置。

**定义（schema.description 原文）**：移动思维导图里已有的节点及其整个子树到另一个父节点下面（不复制节点、id 不变、原有内容与子节点全保留）。不能移动根节点，也不能移到自身或自身后代下面形成环。可选 index 指定插入到新父节点的第几个子节点（0 起，省略=末尾；越界会夹到末尾）。这是编辑不是新增，不占本步“只新增 1 个节点”的配额，也不允许用来绕过已有节点更新限制。移动后请用 stage_read_mindmap 查看新结构再继续讲解。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[MindmapStep] · TeachingBranch[MindmapStep] · StepFollowup[MindmapStep] · Prefetch[MindmapStep]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `index` | integer | 否 | 最小 0 | 可选：移动到新父节点的 children 的 0 起位置；省略则追加到末尾 |
| `newParentId` | string | 是 | — | 新父节点 id，必须存在且不能是 nodeId 自身或它的后代 |
| `nodeId` | string | 是 | — | 要移动的已有节点 id（不能是根节点） |

**返回**：确认文本：移动节点、后代数量、新父节点与第几个子位置；`ui_effect=CanvasMutated`。

**围栏**：

- `nodeId/newParentId` 必填；根节点不可动（`MINDMAP_ROOT_IMMUTABLE`）；源/目标不存在或非某节点（`MINDMAP_NODE_NOT_FOUND`/`MINDMAP_PARENT_NOT_FOUND`）、移到自身或后代（`MINDMAP_MOVE_CYCLE`）、已在目标位置（`MINDMAP_MOVE_NOOP`）均拒绝。
- 移动仅编辑结构、不复制节点/不改 id、不占新增节点配额；`index` 省略末尾、越界夹紧；同步已有 Step 快照节点与数组和 revision；成功 `CanvasMutated`。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 24. `mindmap_delete_node`

**用途**：删除导图节点及其整个子树。

**定义（schema.description 原文）**：删除思维导图里已有的一个节点及其整个子树（不会把子节点上提）。不能删除根节点；只影响当前导图的节点树，不会删除聊天消息、笔记或历史 Step。删除后会重新读取导图，不要重复删除同一个 id。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[MindmapStep] · TeachingBranch[MindmapStep] · StepFollowup[MindmapStep] · Prefetch[MindmapStep]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `nodeId` | string | 是 | — | 要删除的已有节点 id（不能是根节点）；其后代一起删除 |

**返回**：确认文本：删除节点 id 与含自身/后代的子树数、剩余节点保留 id、历史 Step 不自动删；`ui_effect=CanvasMutated`。

**围栏**：

- 根节点不可删（`MINDMAP_ROOT_IMMUTABLE`）；找不到 `MINDMAP_NODE_NOT_FOUND`；删除连同整个子树，不上提子节点；只影响导图（及同步已有 Step 快照节点），不删聊天、笔记、历史 Step。成功 `CanvasMutated`。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

---

## 幻灯片（Slide）

本组 6 个工具。

### 25. `slide_create_deck`

**用途**：一次创建整套幻灯片、页面块、动画、转场和每页对应 Step 讲稿。

**定义（schema.description 原文）**：备课阶段一次性设计并保存整套多页 PPT，每页仅用 frames[].stepNarration 提供对应的 Step 讲稿。系统不会自动重排坐标，请亲自精确规划每页 1920x1080 逻辑画布内所有元素块的 x、y、width、height（严禁重叠，留足安全边距）。一次提交全部页面，系统从每页标题和 stepNarration 建立对应 Step，全部检查完毕后从第一页开讲。不逐页提交，不再调用 slide_prepare_steps。用 animations 按 Step 讲稿句序让文字进入，禁止为逐条显示拆分 Step。页 id 和块 id 在整套内保持唯一。文字、形状和标注用 text + style，表格用 table 的 headers/rows，学习资料插图用 image 的 materialId。图表和流程图用 text.markdown 的 chart 和 flowchart 围栏。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[SlideStep] · TeachingBranch[SlideStep]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `frames` | object[] | 是 | — | 完整的幻灯片页面列表（建议 4~7 页：封面/目标、核心概念/公式、对比表格/直觉、例题演练、总结） |
| `frames[].animations` | object[] | 否 | — | 按播放顺序排列。每个 blockId 最多一个进入和一个退出动画。进入可选 appear、fade、flyIn、rise、splitIn、wipe、shapeIn、wheelIn、randomBarsIn、flipIn、zoom、rotateIn、bounceIn。退出可选 disappear、fadeOut、flyOut、sink、splitOut、wipeOut、shapeOut、wheelOut、randomBarsOut、shrinkSpin、shrink、rotateOut、bounceOut。讲解内容建议用 sentence 对应 Step 讲稿第几句，按句末标点或换行计数。with 与前项同时，after 在前项结束后，load 入页，click 单击，object 单击本页 sourceId。时间用毫秒，路径位移用画布像素。 |
| `frames[].animations[].blockId` | string | 父级必填 | — |  |
| `frames[].animations[].delayMs` | integer | 父级必填 | 最小 0 |  |
| `frames[].animations[].durationMs` | integer | 父级必填 | 最小 0 |  |
| `frames[].animations[].dx` | number | 否 | — |  |
| `frames[].animations[].dy` | number | 否 | — |  |
| `frames[].animations[].effect` | string | 父级必填 | 枚举：`appear` / `fade` / `flyIn` / `rise` / `splitIn` / `wipe` / `shapeIn` / `wheelIn` / `randomBarsIn` / `flipIn` / `zoom` / `rotateIn` / `bounceIn` / `disappear` / `fadeOut` / `flyOut` / `sink` / `splitOut` / `wipeOut` / `shapeOut` / `wheelOut` / `randomBarsOut` / `shrinkSpin` / `shrink` / `rotateOut` / `bounceOut` / `pulse` / `rock` / `spin` / `move` / `arc` |  |
| `frames[].animations[].sentence` | integer | 否 | 最小 1 |  |
| `frames[].animations[].sourceId` | string | 否 | — |  |
| `frames[].animations[].trigger` | string | 父级必填 | 枚举：`click` / `with` / `after` / `load` / `sentence` / `object` |  |
| `frames[].blocks` | object[] | 父级必填 | — |  |
| `frames[].blocks[].body` | string | 否 | — | kind=callout 的 Markdown/LaTeX 正文 |
| `frames[].blocks[].caption` | string | 否 | — |  |
| `frames[].blocks[].fontScale` | number | 否 | 最小 0.7；最大 1.5 |  |
| `frames[].blocks[].headers` | string[] | 否 | — | kind=table 时的表头 |
| `frames[].blocks[].height` | number | 父级必填 | — | 高度（y + height <= 1020） |
| `frames[].blocks[].id` | string | 父级必填 | — | 元素块唯一 ID，可用本页 targetBlockId 指向它 |
| `frames[].blocks[].kind` | string | 父级必填 | 枚举：`text` / `table` / `callout` / `image` |  |
| `frames[].blocks[].markdown` | string | 否 | — | kind=text 时的 Markdown / LaTeX 正文 |
| `frames[].blocks[].materialId` | string | 否 | — | 当前笔记本学习资料中图片的精确 id，替代 src。由 stage_read_slides 返回。 |
| `frames[].blocks[].revealEffect` | string | 否 | 枚举：`fade` / `rise` / `wipe` / `zoom` |  |
| `frames[].blocks[].revealOrder` | integer | 否 | 最小 0 |  |
| `frames[].blocks[].rows` | string[][] | 否 | — | kind=table 时的行数据 |
| `frames[].blocks[].src` | string | 否 | — | kind=image 的图片 URL |
| `frames[].blocks[].style` | object | 否 | 对象内禁止未知字段 | 只传需要修改的属性。形状和页码使用 text 块。局部字体、字号用 [font=kai][size=32]重点[/size][/font]，字号 8~200。 |
| `frames[].blocks[].style.align` | string | 否 | 枚举：`left` / `center` / `right` / `justify` / `distribute` |  |
| `frames[].blocks[].style.bold` | boolean | 否 | — |  |
| `frames[].blocks[].style.border` | boolean | 否 | — |  |
| `frames[].blocks[].style.fill` | boolean | 否 | — |  |
| `frames[].blocks[].style.font` | string | 否 | 枚举：`sans` / `serif` / `kai` / `mono` |  |
| `frames[].blocks[].style.highlight` | string | 否 | 枚举：`amber` / `cobalt` / `emerald` / `rose` |  |
| `frames[].blocks[].style.indent` | integer | 否 | 最小 0；最大 8 |  |
| `frames[].blocks[].style.ink` | string | 否 | 枚举：`amber` / `cobalt` / `emerald` / `rose` |  |
| `frames[].blocks[].style.italic` | boolean | 否 | — |  |
| `frames[].blocks[].style.pageNumber` | boolean | 否 | — |  |
| `frames[].blocks[].style.rounded` | boolean | 否 | — |  |
| `frames[].blocks[].style.shadow` | boolean | 否 | — |  |
| `frames[].blocks[].style.shape` | string | 否 | 枚举：`rect` / `roundRect` / `ellipse` / `triangle` / `diamond` / `rightArrow` / `line` / `arrow` / `bentConnector3` / `arc` / `wave` / `bracePair` |  |
| `frames[].blocks[].style.strike` | boolean | 否 | — |  |
| `frames[].blocks[].style.tone` | string | 否 | 枚举：`amber` / `cobalt` / `emerald` / `rose` |  |
| `frames[].blocks[].style.underline` | boolean | 否 | — |  |
| `frames[].blocks[].style.vertical` | boolean | 否 | — |  |
| `frames[].blocks[].title` | string | 否 | — | kind=callout 的标题或 kind=image 的图注 |
| `frames[].blocks[].tone` | string | 否 | 枚举：`amber` / `cobalt` / `emerald` / `rose` |  |
| `frames[].blocks[].width` | number | 父级必填 | — | 宽度（x + width <= 1848） |
| `frames[].blocks[].x` | number | 父级必填 | — | 1920x1080 左上角 X（建议 >= 72） |
| `frames[].blocks[].y` | number | 父级必填 | — | 1920x1080 左上角 Y（建议 >= 48） |
| `frames[].id` | string | 否 | — | 页面唯一 ID（如 frame-1） |
| `frames[].stepNarration` | string | 父级必填 | — | 本页唯一的 Step 讲稿（建议 120~260 字；面向上课展示，数学符号/公式用标准 `$...$`/`$$...$$` 保留，不做 TTS 口语转写；写清逻辑、直觉与易错点，勿留空或占位） |
| `frames[].stepSummary` | string | 否 | — | 本页 Step 摘要，默认使用页标题 |
| `frames[].targetBlockId` | string | 否 | — | 本页 Step 的焦点块 id，省略时聚焦整页 |
| `frames[].title` | string | 父级必填 | — | 本页标题 |
| `frames[].transition` | object | 否 | — |  |
| `frames[].transition.durationMs` | integer | 父级必填 | 最小 0 |  |
| `frames[].transition.effect` | string | 父级必填 | 枚举：`none` / `fade` / `push` / `wipe` / `split` / `cut` / `randomBars` / `shape` / `uncover` / `cover` / `flash` / `zoom` |  |
| `nextSuggestions` | string[] | 否 | 最多项 3 | 最后一页的延伸主题 |
| `theme` | string | 否 | 枚举：`paper` / `academic` / `dark` |  |
| `title` | string | 是 | — | 整套 PPT 演示文稿标题 |

**返回**：确认文本含标题、页数、每页 Step 摘要、版式线框/OVERLAP 诊断与「每页一个 Step 已保存」；`ui_effect=CanvasMutated`，聚焦首个块（若存在）。

**围栏**：

- `title/frames` 必填；frames 必须为非空数组，页面/块解析默认补齐缺省并校验每页 `stepNarration`（不能为空/占位/过程性文字）；动画引用本页块 id/触发源并校验讲稿句序，重复进入或退出动画拒绝。
- 任何位置不得手写 mathboard 围栏（`MATHBOARD_FENCE_WRITE_BLOCKED`）；`OVERLAP`/版式线框在成功返回中作为诊断提示。坐标要求（建议安全边距、宽高下限夹紧）是模型填写和前端显示约束，后端并不因所有重叠/建议边距自动拒绝。
- 先用局部变量构造整批 frames 与 steps，待校验通过后一次性替换 deck.steps 并 `CanvasMutated` 聚焦首块；模型应按一次调用提交整 deck，不逐页 `commit_step`。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 26. `slide_prepare_steps`

**用途**：为已有课件按页补齐缺失的 Step 讲稿并重建/对齐页面 Steps。

**定义（schema.description 原文）**：仅用于已有课件。先 stage_read_slides，按 frameId 一次提供缺少的 Step 讲稿。已有 Step 省略时沿用原稿。系统按页序建立全部 Step，保留页面和动画。slide_create_deck 已含此功能。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[SlideStep] · TeachingBranch[SlideStep]

**参数**

顶层无必填字段。

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `steps` | object[] | 否 | — |  |
| `steps[].frameId` | string | 父级必填 | — |  |
| `steps[].stepNarration` | string | 父级必填 | — | 对应页面的 Step 讲稿 |

参数围栏补充：顶层对象禁止未知字段（`additionalProperties:false`）。

**返回**：确认文本含补齐 Step 数/按页序可开讲提示；`ui_effect=CanvasMutated`。

**围栏**：

- 仅已有课件使用；`steps` 各项按 frameId 定位，省略已有 Step 的文本沿用原稿；只为缺稿页补齐、保持页面和动画；每页讲稿同样禁止占位/过程说明。成功后一次写好全部 Step、`CanvasMutated`。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 27. `slide_upsert_block`

**用途**：在已有幻灯片中新增或局部精修单个块（文字、表格、标注框、图片）。

**定义（schema.description 原文）**：对已定稿 Slide 的单个块新增或精修（text/table/callout/image），严格执行传入的 x/y/width/height，新增须给完整字段并避免重叠。先 stage_read_slides 查 id，修改同类块时省略的几何、样式和正文保持不变。传入 animations 将替换本页全部动画，空数组清空，省略保留。transition 控制转场。text.markdown 支持 GFM、$LaTeX$；图表块建议至少 820×420。可嵌入 ```flowchart 或 ```chart 围栏块。flowchart 用 `flowchart TD`：A([开始])、B[矩形]、C{判断}、D[[子流程]]、E[/输入输出/]、F((圆))；连线 A --> B、C -->|是| B；含公式、括号或标点的标签用双引号字符串。chart 是严格 JSON：含 type、title、labels、series:[{name,data}]；type 支持 bar/line/area/pie/scatter/radar/gauge/funnel/heatmap/treemap/sunburst/themeRiver/candlestick/boxplot/graph/sankey/tree/parallel/calendar/pictorialBar/lines/map/custom，variant 可选且不确定时省略。数据：bar/line/area 为数值，pie 单系列，scatter 为 [x,y]，candlestick 为 [开,收,低,高]，boxplot 为 [最小,Q1,中位,Q3,最大]，lines 为 [x1,y1,x2,y2]；graph/sankey 需 links:[{source,target,value}]；calendar labels 为 YYYY-MM-DD；tree/custom 等复杂类型见图表编辑器。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[SlideStep] · TeachingBranch[SlideStep] · StepFollowup[SlideStep] · Prefetch[SlideStep]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `animations` | object[] | 否 | — | 按播放顺序排列。每个 blockId 最多一个进入和一个退出动画。进入可选 appear、fade、flyIn、rise、splitIn、wipe、shapeIn、wheelIn、randomBarsIn、flipIn、zoom、rotateIn、bounceIn。退出可选 disappear、fadeOut、flyOut、sink、splitOut、wipeOut、shapeOut、wheelOut、randomBarsOut、shrinkSpin、shrink、rotateOut、bounceOut。讲解内容建议用 sentence 对应 Step 讲稿第几句，按句末标点或换行计数。with 与前项同时，after 在前项结束后，load 入页，click 单击，object 单击本页 sourceId。时间用毫秒，路径位移用画布像素。 |
| `animations[].blockId` | string | 父级必填 | — |  |
| `animations[].delayMs` | integer | 父级必填 | 最小 0 |  |
| `animations[].durationMs` | integer | 父级必填 | 最小 0 |  |
| `animations[].dx` | number | 否 | — |  |
| `animations[].dy` | number | 否 | — |  |
| `animations[].effect` | string | 父级必填 | 枚举：`appear` / `fade` / `flyIn` / `rise` / `splitIn` / `wipe` / `shapeIn` / `wheelIn` / `randomBarsIn` / `flipIn` / `zoom` / `rotateIn` / `bounceIn` / `disappear` / `fadeOut` / `flyOut` / `sink` / `splitOut` / `wipeOut` / `shapeOut` / `wheelOut` / `randomBarsOut` / `shrinkSpin` / `shrink` / `rotateOut` / `bounceOut` / `pulse` / `rock` / `spin` / `move` / `arc` |  |
| `animations[].sentence` | integer | 否 | 最小 1 |  |
| `animations[].sourceId` | string | 否 | — |  |
| `animations[].trigger` | string | 父级必填 | 枚举：`click` / `with` / `after` / `load` / `sentence` / `object` |  |
| `blockId` | string | 是 | — |  |
| `body` | string | 否 | — |  |
| `caption` | string | 否 | — |  |
| `fontScale` | number | 否 | 最小 0.7；最大 1.5 |  |
| `frameId` | string | 否 | — |  |
| `frameIndex` | integer | 否 | — | 从 0 开始的幻灯片页索引 |
| `frameTitle` | string | 否 | — | 可选：更新当前页标题 |
| `headers` | string[] | 否 | — |  |
| `height` | number | 否 | — |  |
| `kind` | string | 是 | 枚举：`text` / `table` / `callout` / `image` |  |
| `markdown` | string | 否 | — |  |
| `materialId` | string | 否 | — | 当前笔记本学习资料中图片的精确 id，替代 src。由 stage_read_slides 返回。 |
| `revealEffect` | string | 否 | 枚举：`fade` / `rise` / `wipe` / `zoom` |  |
| `revealOrder` | integer | 否 | 最小 0 |  |
| `rows` | string[][] | 否 | — |  |
| `src` | string | 否 | — |  |
| `style` | object | 否 | 对象内禁止未知字段 | 只传需要修改的属性。形状和页码使用 text 块。局部字体、字号用 [font=kai][size=32]重点[/size][/font]，字号 8~200。 |
| `style.align` | string | 否 | 枚举：`left` / `center` / `right` / `justify` / `distribute` |  |
| `style.bold` | boolean | 否 | — |  |
| `style.border` | boolean | 否 | — |  |
| `style.fill` | boolean | 否 | — |  |
| `style.font` | string | 否 | 枚举：`sans` / `serif` / `kai` / `mono` |  |
| `style.highlight` | string | 否 | 枚举：`amber` / `cobalt` / `emerald` / `rose` |  |
| `style.indent` | integer | 否 | 最小 0；最大 8 |  |
| `style.ink` | string | 否 | 枚举：`amber` / `cobalt` / `emerald` / `rose` |  |
| `style.italic` | boolean | 否 | — |  |
| `style.pageNumber` | boolean | 否 | — |  |
| `style.rounded` | boolean | 否 | — |  |
| `style.shadow` | boolean | 否 | — |  |
| `style.shape` | string | 否 | 枚举：`rect` / `roundRect` / `ellipse` / `triangle` / `diamond` / `rightArrow` / `line` / `arrow` / `bentConnector3` / `arc` / `wave` / `bracePair` |  |
| `style.strike` | boolean | 否 | — |  |
| `style.tone` | string | 否 | 枚举：`amber` / `cobalt` / `emerald` / `rose` |  |
| `style.underline` | boolean | 否 | — |  |
| `style.vertical` | boolean | 否 | — |  |
| `title` | string | 否 | — |  |
| `tone` | string | 否 | 枚举：`amber` / `cobalt` / `emerald` / `rose` |  |
| `transition` | object | 否 | — |  |
| `transition.durationMs` | integer | 父级必填 | 最小 0 |  |
| `transition.effect` | string | 父级必填 | 枚举：`none` / `fade` / `push` / `wipe` / `split` / `cut` / `randomBars` / `shape` / `uncover` / `cover` / `flash` / `zoom` |  |
| `width` | number | 否 | — |  |
| `x` | number | 否 | — |  |
| `y` | number | 否 | — |  |

**返回**：确认文本含页号、blockId、当前页版式线框与 OVERLAP 诊断；`ui_effect=CanvasMutated`，聚焦该块。

**围栏**：

- `blockId/kind` 必填；`frameIndex` 省略为0、必须为非负整数且<200；提供 `frameId` 时必须匹配该页。已有块按 `kind` 与 `content_patch` 局部更新并保留省略字段；新增须提供该 kind 的完整内容。宽度默认870且后端下限夹紧160、高度默认420且下限夹紧80。
- 锁定对象拒绝编辑；`animations` 若给出按新完整数组替换本页动画（空数组清空），省略保留；`transition/style` 局部处理。成功返回当前页版式线框并 `CanvasMutated` 聚焦该块；删除块走 `slide_remove_block`。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 28. `slide_update_frame`

**用途**：更新已有页面的标题、整套标题、主题、转场、动画、层级顺序，或交换页面。

**定义（schema.description 原文）**：修改现有幻灯片的页面标题、整套标题、主题、切换效果或已有 Step 的讲稿。改稿用 stepNarration，若影响动画句序可同时传完整 animations。blockOrder 按底层到顶层传本页全部块 id。swapWithFrameId 交换两张草稿页或两张已讲解页，已有 Step 随页互换。先 stage_read_slides 核对页 id 和从 0 开始的索引。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[SlideStep] · TeachingBranch[SlideStep] · StepFollowup[SlideStep] · Prefetch[SlideStep]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `animations` | object[] | 否 | — | 按播放顺序排列。每个 blockId 最多一个进入和一个退出动画。进入可选 appear、fade、flyIn、rise、splitIn、wipe、shapeIn、wheelIn、randomBarsIn、flipIn、zoom、rotateIn、bounceIn。退出可选 disappear、fadeOut、flyOut、sink、splitOut、wipeOut、shapeOut、wheelOut、randomBarsOut、shrinkSpin、shrink、rotateOut、bounceOut。讲解内容建议用 sentence 对应 Step 讲稿第几句，按句末标点或换行计数。with 与前项同时，after 在前项结束后，load 入页，click 单击，object 单击本页 sourceId。时间用毫秒，路径位移用画布像素。 |
| `animations[].blockId` | string | 父级必填 | — |  |
| `animations[].delayMs` | integer | 父级必填 | 最小 0 |  |
| `animations[].durationMs` | integer | 父级必填 | 最小 0 |  |
| `animations[].dx` | number | 否 | — |  |
| `animations[].dy` | number | 否 | — |  |
| `animations[].effect` | string | 父级必填 | 枚举：`appear` / `fade` / `flyIn` / `rise` / `splitIn` / `wipe` / `shapeIn` / `wheelIn` / `randomBarsIn` / `flipIn` / `zoom` / `rotateIn` / `bounceIn` / `disappear` / `fadeOut` / `flyOut` / `sink` / `splitOut` / `wipeOut` / `shapeOut` / `wheelOut` / `randomBarsOut` / `shrinkSpin` / `shrink` / `rotateOut` / `bounceOut` / `pulse` / `rock` / `spin` / `move` / `arc` |  |
| `animations[].sentence` | integer | 否 | 最小 1 |  |
| `animations[].sourceId` | string | 否 | — |  |
| `animations[].trigger` | string | 父级必填 | 枚举：`click` / `with` / `after` / `load` / `sentence` / `object` |  |
| `blockOrder` | string[] | 否 | — |  |
| `deckTitle` | string | 否 | — |  |
| `frameId` | string | 是 | — |  |
| `frameIndex` | integer | 是 | 最小 0 |  |
| `frameTitle` | string | 否 | — |  |
| `stepNarration` | string | 否 | — | 修改本页已有 Step 的讲稿，省略则保留 |
| `swapWithFrameId` | string | 否 | — |  |
| `theme` | string | 否 | 枚举：`paper` / `academic` / `dark` |  |
| `transition` | object | 否 | — |  |
| `transition.durationMs` | integer | 父级必填 | 最小 0 |  |
| `transition.effect` | string | 父级必填 | 枚举：`none` / `fade` / `push` / `wipe` / `split` / `cut` / `randomBars` / `shape` / `uncover` / `cover` / `flash` / `zoom` |  |

**返回**：确认文本含页码（交换时为交换后的页）；`ui_effect=CanvasMutated`，聚焦该页 id。

**围栏**：

- `frameId/frameIndex` 必填且必须指向同一现有页面，越界/不匹配拒绝；可改整套题名、页标题、主题、转场、stepNarration、动画、blockOrder；`animations` 只能与 `stepNarration` 同传（只改动画用 `slide_set_frame_animations`）；`swapWithFrameId` 仅允许两张已讲解页或两张草稿页交换，Step 随页走。
- `blockOrder` 必须正是本页全部块 id 的排列；讲稿、动画、句序约束同其他 slide 工具；至少提供一项修改；保存后 `CanvasMutated`。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 29. `slide_remove_block`

**用途**：从指定幻灯片页面删除一个块及其关联动画。

**定义（schema.description 原文）**：从指定幻灯片删除一个对象及其关联动画，保留页面和讲稿。先 stage_read_slides 核对 frameId、frameIndex 和 blockId。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[SlideStep] · TeachingBranch[SlideStep] · StepFollowup[SlideStep] · Prefetch[SlideStep]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `blockId` | string | 是 | — |  |
| `frameId` | string | 是 | — |  |
| `frameIndex` | integer | 是 | 最小 0 |  |

**返回**：确认文本：从幻灯片 id 删除对象 blockId 及关联动画；`ui_effect=CanvasMutated`，聚焦该页 id。

**围栏**：

- `frameId/frameIndex/blockId` 必填，目标页存在；块必须属于该页；锁定块拒绝，提示先在层级管理解锁；删除同时清理关联动画，保留页面/讲稿；成功 `CanvasMutated`。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 30. `slide_set_frame_animations`

**用途**：整体替换某一页的动画顺序与触发方式。

**定义（schema.description 原文）**：只修改一页的动画顺序和触发方式。先用 stage_read_slides 查当前页与块 id。按播放顺序传完整 animations 数组，空数组清空。文字分批进入请用 sentence 绑定本页 Step 讲稿的第几句，每页始终只有一个 Step。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[SlideStep] · TeachingBranch[SlideStep] · StepFollowup[SlideStep] · Prefetch[SlideStep]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `animations` | object[] | 是 | — | 按播放顺序排列。每个 blockId 最多一个进入和一个退出动画。进入可选 appear、fade、flyIn、rise、splitIn、wipe、shapeIn、wheelIn、randomBarsIn、flipIn、zoom、rotateIn、bounceIn。退出可选 disappear、fadeOut、flyOut、sink、splitOut、wipeOut、shapeOut、wheelOut、randomBarsOut、shrinkSpin、shrink、rotateOut、bounceOut。讲解内容建议用 sentence 对应 Step 讲稿第几句，按句末标点或换行计数。with 与前项同时，after 在前项结束后，load 入页，click 单击，object 单击本页 sourceId。时间用毫秒，路径位移用画布像素。 |
| `animations[].blockId` | string | 父级必填 | — |  |
| `animations[].delayMs` | integer | 父级必填 | 最小 0 |  |
| `animations[].durationMs` | integer | 父级必填 | 最小 0 |  |
| `animations[].dx` | number | 否 | — |  |
| `animations[].dy` | number | 否 | — |  |
| `animations[].effect` | string | 父级必填 | 枚举：`appear` / `fade` / `flyIn` / `rise` / `splitIn` / `wipe` / `shapeIn` / `wheelIn` / `randomBarsIn` / `flipIn` / `zoom` / `rotateIn` / `bounceIn` / `disappear` / `fadeOut` / `flyOut` / `sink` / `splitOut` / `wipeOut` / `shapeOut` / `wheelOut` / `randomBarsOut` / `shrinkSpin` / `shrink` / `rotateOut` / `bounceOut` / `pulse` / `rock` / `spin` / `move` / `arc` |  |
| `animations[].sentence` | integer | 否 | 最小 1 |  |
| `animations[].sourceId` | string | 否 | — |  |
| `animations[].trigger` | string | 父级必填 | 枚举：`click` / `with` / `after` / `load` / `sentence` / `object` |  |
| `frameId` | string | 否 | — | 可选，核对重排后的页面 id |
| `frameIndex` | integer | 是 | 最小 0 | 从 0 开始的页索引 |

**返回**：确认文本：第 N 页已更新为 count 个动画，讲稿/版式/Step 保持；`ui_effect=CanvasMutated`。

**围栏**：

- `frameIndex/animations` 必填；`frameIndex` 不存在或 `frameId` 不匹配给错误；整套 animations 替换（空数组清空）；blockId/sourceId 必须在当前页、sentence 触发句序必须在 1..当前页讲稿句数；每个 blockId 最多一个进入和一个退出动画（移动/强调类效果不按该方向去重）。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

---

## 正式试题与知识小卡

本组 4 个工具。

### 49. `exam_create_paper`

**用途**：命制正式互动试卷并收入共享试题集。

**定义（schema.description 原文）**：命制一套完整可互动的测验/考试试卷并收入本笔记本共享的「试题集」（不占用讲解舞台；支持 single-choice 单选、multi-choice 多选、true-false 判断、fill-blank 填空、short-answer 简答/证明，全部支持 Markdown 与 $LaTeX$）。只要用户明确要求出题/小测/考考我，或要求总结题、章节/知识点学习小测、巩固测验，就调用本工具生成完整试卷并进「试题集」；任何讲解模式及 Step 追问分支都可用。临时随堂检查才用 ask_user 模态框，不计入试题集；不要在正文里用 Markdown 列表代替本工具正式命题。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · TeachingBranch[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · StepFollowup[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · ConciergeAcademic[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · ConciergeExam[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `durationMinutes` | integer | 否 | — | 建议作答时长（分钟，默认 30） |
| `questions` | object[] | 是 | — | 完整试题列表（建议 5~10 题） |
| `questions[].correctAnswers` | string[] | 父级必填 | — | 标准答案（单选/多选填选项前缀如 "A" 或完整文本；判断填 "正确"/"错误"；填空/简答填参考答案要点） |
| `questions[].explanation` | string | 父级必填 | — | 详尽的逐题解析与易错点提示 |
| `questions[].id` | string | 否 | — |  |
| `questions[].kind` | string | 父级必填 | 枚举：`single-choice` / `multi-choice` / `true-false` / `fill-blank` / `short-answer` |  |
| `questions[].options` | string[] | 否 | — | 选择/判断题选项列表（如 ["A. ...", "B. ..."]） |
| `questions[].points` | integer | 父级必填 | — | 本题分值（如 10 或 20） |
| `questions[].stem` | string | 父级必填 | — | 题干（支持 Markdown / $LaTeX$） |
| `questions[].tags` | string[] | 否 | — |  |
| `sourceSessionId` | string | 否 | — | 可选：若试卷来源于已有学习会话则传入对应 sessionId；学习管家出卷不要新建会话 |
| `subtitle` | string | 否 | — | 试卷副标题/考察范围说明 |
| `title` | string | 是 | — | 试卷标题 |

**返回**：确认文本：试卷标题、题目数量、满分、建议用时；`ui_effect=CanvasMutated`（收入试题集，不占舞台）。

**围栏**：

- `title/questions` 必填；有效题 0 条、任一题 id 重复、type/选项/分值/答案非法等均整批拒绝（`InvalidArgs`/相关错误码），零写入、不耗额度；不占舞台。
- 支持 single-choice/multi-choice/true-false/fill-blank/short-answer；支持 Markdown/$LaTeX$；成功写 papers 会 bump revision+同步快照、`CanvasMutated`。所有学习模式与 Step 追问可用（受角色表）。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 50. `exam_grade_submission`

**用途**：批改已提交试卷的主观题，写入逐题得分/评语和整卷总评。

**定义（schema.description 原文）**：对用户已提交的试题集试卷主观题（填空/简答）逐题打分并写入评语与总评。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[ExamMode] · StepFollowup[ExamMode]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `grades` | object[] | 是 | — |  |
| `grades[].earnedPoints` | number | 父级必填 | — |  |
| `grades[].feedback` | string | 父级必填 | — |  |
| `grades[].questionId` | string | 父级必填 | — |  |
| `overallFeedback` | string | 是 | — | 整份试卷的综合诊断与薄弱点建议 |
| `paperId` | string | 否 | — | 可选：要批改的试卷 ID（位于本笔记本「试题集」）；省略时优先选择已提交待批改的最新试卷 |

**返回**：确认文本：试卷名、主观题批改后最终得分/满分、整卷总评；`ui_effect=CanvasMutated`。

**围栏**：

- 只批改已提交试卷、不修改客观选择题；`grades` 逐主观题分数/评语须匹配题目/范围；`overallFeedback` 必填。省略 `paperId` 时只能选 `submitted` 且 `overall_feedback` 为空的最新待批试卷，找不到报错，不能回退未交卷或重改；显式 paperId 保留指定批改。成功写回评分/总评并 `CanvasMutated`。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 51. `flashcard_create_deck`

**用途**：创建带配图、释义、例句、四选一干扰项与间隔复习计划的完整知识小卡组。

**定义（schema.description 原文）**：创建百词斩风格的知识小卡/单词卡组（配音标、配图 SVG/URL、核心释义、深度记忆解析、例句、四选一干扰项与间隔重复复习计划）。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[FlashcardMode] · TeachingBranch[FlashcardMode] · StepFollowup[FlashcardMode] · Prefetch[FlashcardMode]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `cards` | object[] | 是 | — | 词卡列表（建议 6~12 张） |
| `cards[].distractors` | string[] | 否 | — | 3 个易混淆的错误释义（用于百词斩四选一） |
| `cards[].example` | string | 否 | — | 典型例句或应用场景 |
| `cards[].exampleTranslation` | string | 否 | — | 例句中文翻译 |
| `cards[].explanation` | string | 父级必填 | — | 深度解释、词根词缀或形象记忆助记 |
| `cards[].id` | string | 否 | — |  |
| `cards[].illustrationSvg` | string | 否 | — | 推荐：简洁美观的内联 <svg viewBox="0 0 240 150" ...>...</svg> 记忆场景配图 |
| `cards[].imageUrl` | string | 否 | — | 可选：配图 URL |
| `cards[].meaning` | string | 父级必填 | — | 简明核心释义（用于四选一考释义） |
| `cards[].partOfSpeech` | string | 否 | — | 词性或分类（如 n. / v. / 定理 / 概念） |
| `cards[].phonetic` | string | 否 | — | 国际音标或读音标注（如 /ˈeɪɡənˌvæljuː/） |
| `cards[].tags` | string[] | 否 | — |  |
| `cards[].term` | string | 父级必填 | — | 单词/术语/概念词头 |
| `description` | string | 否 | — | 适用主题与学习目标 |
| `reviewPlan` | object | 否 | — |  |
| `reviewPlan.dailyNewLimit` | integer | 否 | — |  |
| `reviewPlan.dailyReviewLimit` | integer | 否 | — |  |
| `reviewPlan.reminderTime` | string | 否 | — |  |
| `reviewPlan.strategyNote` | string | 否 | — |  |
| `reviewPlan.targetDate` | string | 否 | — |  |
| `title` | string | 是 | — | 词卡组标题 |

**返回**：确认文本：卡组标题、配图词卡数量、复习计划已建、可用模式；`ui_effect=CanvasMutated`。

**围栏**：

- `title/cards` 必填；cards 必须非空数组，逐张解析（缺非空 term/meaning 等不合法的单卡被跳过，不报错）；若过滤后无任何合法卡则拒绝且不覆盖原卡组。`illustrationSvg` 经后端白名单清洗（禁脚本/外链 SVG/事件属性）；`imageUrl` 仅受限 http(s)/安全图片。
- `distractors` 用于四选一干扰项；`reviewPlan` 等字段由 schema/后端 clamp 处理；整体替换当前词卡组并 `CanvasMutated`，不保留旧卡组进度。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 52. `flashcard_upsert_card`

**用途**：向当前知识小卡组新增或更新一张词卡。

**定义（schema.description 原文）**：向当前知识小卡组新增或更新单张词卡。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[FlashcardMode] · TeachingBranch[FlashcardMode] · StepFollowup[FlashcardMode] · Prefetch[FlashcardMode]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `distractors` | string[] | 否 | — |  |
| `example` | string | 否 | — |  |
| `exampleTranslation` | string | 否 | — |  |
| `explanation` | string | 否 | — |  |
| `id` | string | 否 | — |  |
| `illustrationSvg` | string | 否 | — |  |
| `imageUrl` | string | 否 | — |  |
| `meaning` | string | 是 | — |  |
| `partOfSpeech` | string | 否 | — |  |
| `phonetic` | string | 否 | — |  |
| `tags` | string[] | 否 | — |  |
| `term` | string | 是 | — |  |

**返回**：确认文本「已更新知识小卡「term」」；`ui_effect=CanvasMutated`。

**围栏**：

- `term/meaning` 必填；当前没有词卡组时自动新建默认卡组。按 `id` 匹配已有卡时更新并保留 intervalDays/easeFactor/repetitions/nextReviewAt/mastery 等复习进度；不按 term 自动合并，省略 id 会生成新卡。配图 SVG/URL 必须过白名单/安全清洗；成功 `CanvasMutated`。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

---

## 只读观察与资料检索

本组 8 个工具。

### 59. `stage_read_canvas`

**用途**：读取当前画布：卡片、边、批注标签、手写笔迹统计。

**定义（schema.description 原文）**：读取当前自由画布/草图上的全部内容（所有笔记卡/文本框/图片卡的完整 Markdown 与坐标、推演连线、框选批注标签、以及手写草图笔迹统计）。需要基于用户已有画布内容续写、批改、整理或回答问题时请主动调用。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, CanvasStep, SocraticDrill, PaperReading, Concierge] · TeachingBranch[GeneralChat, CanvasStep, SocraticDrill, PaperReading, Concierge] · StepFollowup[GeneralChat, CanvasStep, SocraticDrill, PaperReading, Concierge] · Prefetch[GeneralChat, CanvasStep, SocraticDrill, PaperReading, Concierge] · ConciergeAcademic[GeneralChat, CanvasStep, SocraticDrill, PaperReading, Concierge] · ConciergeSystem[GeneralChat, CanvasStep, SocraticDrill, PaperReading, Concierge]

**参数**

顶层无必填字段。

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `cardId` | string | 否 | — | 可选：仅读取指定 ID 的单张卡片详情 |

**返回**：pretty JSON：`{notebookTitle,cardCount,cards[...],edges[...],pinTags[...],ink{...}}`；可按 cardId 过滤卡片；只读。

**围栏**：

- 只读；`cardId` 可过滤到指定卡，不传读取全部；忽略不存在的 card filter 返回空列表而非改文档。`ui_effect=null`。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 60. `stage_read_mindmap`

**用途**：读取当前会话完整思维导图树。

**定义（schema.description 原文）**：读取当前会话的完整思维导图树结构（所有节点 ID、文本、备注、掌握度与层级关系），便于在此基础上增量扩展或优化。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, MindmapStep, Concierge] · TeachingBranch[GeneralChat, MindmapStep, Concierge] · StepFollowup[GeneralChat, MindmapStep, Concierge] · Prefetch[GeneralChat, MindmapStep, Concierge] · ConciergeAcademic[GeneralChat, MindmapStep, Concierge] · ConciergeSystem[GeneralChat, MindmapStep, Concierge]

**参数**

无参数。

**返回**：pretty JSON：`{id,title,root}`，`root` 递归含节点 id/text/note/mastery/collapsed/image 等结构；只读。

**围栏**：

- 只读；读取当前会话完整树及掌握度/备注/配图结构，无 UI effect/无 revision。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 61. `stage_read_slides`

**用途**：读取当前课件的页、块、样式、动画、转场、Step 讲稿与可用图片资料。

**定义（schema.description 原文）**：读取课件的主题、页与块 ID、几何、样式、内容、动画、切换和 Step 讲稿 stepNarration。imageMaterials 列出当前笔记本可供插图的图片资料 id 和标题。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, SlideStep, Concierge] · TeachingBranch[GeneralChat, SlideStep, Concierge] · StepFollowup[GeneralChat, SlideStep, Concierge] · Prefetch[GeneralChat, SlideStep, Concierge] · ConciergeAcademic[GeneralChat, SlideStep, Concierge] · ConciergeSystem[GeneralChat, SlideStep, Concierge]

**参数**

顶层无必填字段。

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `frameIndex` | integer | 否 | — | 可选：仅读取从 0 开始的指定页 |

**返回**：pretty JSON：主题、帧和块 ID/几何/样式/内容/动画/转场/stepNarration 等，另加 `imageMaterials:[{materialId,title}]`；可 frameIndex 限定单页；只读。

**围栏**：

- 只读；可 frameIndex 限定页，返回所有块几何/动画/讲稿与图片资料；不修改文档；无 UI effect。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 62. `stage_read_exam`

**用途**：读取试题集中指定/默认试卷的题目、作答、得分、标记与解析。

**定义（schema.description 原文）**：读取本笔记本「试题集」中一份试卷的全部题目、用户作答内容、客观题得分、标记与解析，用于批改主观题或针对错题精讲。省略 paperId 时优先读取当前学习会话来源的最新试卷，其次试题集中的第一份。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, ExamMode, Concierge] · TeachingBranch[GeneralChat, ExamMode, Concierge] · StepFollowup[GeneralChat, ExamMode, Concierge] · Prefetch[GeneralChat, ExamMode, Concierge] · ConciergeAcademic[GeneralChat, ExamMode, Concierge] · ConciergeSystem[GeneralChat, ExamMode, Concierge] · ConciergeExam[GeneralChat, ExamMode, Concierge]

**参数**

顶层无必填字段。

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `paperId` | string | 否 | — | 可选：指定要读取的试卷 ID（位于本笔记本「试题集」） |

**返回**：pretty JSON：试卷题目/作答/客观得分/标记/解析等；或文本说明未找到 ID/尚无试卷；只读。

**围栏**：

- 只读；显式 paperId 不存在返回带说明文本不修改；省略时优先当前会话来源最新试卷否则第一份，无试卷给提示。不改变作答或评分。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 63. `stage_read_flashcards`

**用途**：读取当前知识小卡组的学习状态、复习进度与复习计划。

**定义（schema.description 原文）**：读取当前知识小卡/单词卡组的全部卡片、掌握状态、复习进度与复习计划。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, FlashcardMode, Concierge] · TeachingBranch[GeneralChat, FlashcardMode, Concierge] · StepFollowup[GeneralChat, FlashcardMode, Concierge] · Prefetch[GeneralChat, FlashcardMode, Concierge] · ConciergeAcademic[GeneralChat, FlashcardMode, Concierge] · ConciergeSystem[GeneralChat, FlashcardMode, Concierge]

**参数**

无参数。

**返回**：pretty JSON：词卡组、每卡内容/掌握状态/复习进度与复习计划；无卡组时返回说明文本；只读。

**围栏**：

- 只读；返回当前小卡组全部卡片与复习状态/计划；无卡组时只说明，不创建。无 UI effect。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 64. `notebook_read_state`

**用途**：读取当前笔记本全景：进度、课程、会话、资料、批注等，也可按 sessionId 跨会话读取。

**定义（schema.description 原文）**：读取当前笔记本全景信息（进度主题、重点课程、全部会话列表、已导入学习资料及用户批注数量）。传入 sessionId 还可跨会话读取该会话下的画布/导图/Slide 与近期对话内容。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · TeachingBranch[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · StepFollowup[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · Prefetch[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · ConciergeAcademic[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · ConciergeSystem[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · ConciergeExam[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge]

**参数**

顶层无必填字段。

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `sessionId` | string | 否 | — | 可选：指定要读取详细内容的会话 ID 或标题关键词 |

**返回**：pretty JSON：notebookId/title/activeSessionId、topics/focusLessons、sessions、schedules、examPapers、sources 与当前舞台 counts；传入 sessionId 时返回该会话详情（找不到/标题歧义返回带 error 的 JSON，不静默回退）；只读。

**围栏**：

- 只读；传 `sessionId` 时只返回该会话详情，找不到或标题歧义会在 JSON 中返回 `SESSION_NOT_FOUND`/`SESSION_AMBIGUOUS` 错误，不静默回退整本；不写文档。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 44. `read_study_file`

**用途**：读取当前笔记本已导入资料全文或指定行范围。

**定义（schema.description 原文）**：读取当前笔记本已导入的学习资料文件（支持按 sourceId 或文件名读取完整文本或指定行范围；若目标为 PDF 且含公式、图表或扫描图片，请优先搭配 `read_pdf_pages` 截图视觉精读）。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · TeachingBranch[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · StepFollowup[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · Prefetch[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · ConciergeAcademic[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · ConciergeSystem[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · ConciergeExam[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `limitLines` | integer | 否 | — | 最多读取行数（默认 200，最大 600） |
| `offsetLine` | integer | 否 | — | 起始行号（从 1 开始，默认 1） |
| `sourceId` | string | 是 | — | 资料 ID 或文件名关键词 |

**返回**：文本头 `文件：《…》(id,类型,总行数,显示行范围)` + 路径/提示 + 指定行内容/截断提示；只读。

**围栏**：

- 只读当前笔记本已导入 `sourceId`；路径经 confined study path 限定，拒绝越界/不存在；`offsetLine` 1 起、`limitLines` 受服务端限制；PDF 也可读取文本提取，但扫描/公式/图表视觉精读走 `read_pdf_pages`。输出超内部预算会截断/提示分段。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 45. `read_pdf_pages`

**用途**：把已导入 PDF 指定页渲染成高清图片并交给模型视觉精读。

**定义（schema.description 原文）**：将笔记本中已导入的 PDF 学习资料按指定页码渲染为高清截图并返回给模型直接识图阅读（完美解决扫描件、数学公式、图表、电路图、多栏论文排版无法纯文本提取的问题，每次最多读取 4 页）。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · TeachingBranch[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · StepFollowup[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · Prefetch[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · ConciergeAcademic[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · ConciergeSystem[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · ConciergeExam[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `pages` | integer[] | 否 | 数组元素：最小 1 | 要截图读取的 1-based 页码列表（例如 [1, 2]，单次最多 4 页，默认 [1]） |
| `sourceId` | string | 是 | — | PDF 资料的 sourceId 或文件名关键词 |

**返回**：确认文本含 PDF 标题/id/页码列表；随后由视觉检查通道向模型注入对应高清图片消息。只读，不写文档。

**围栏**：

- 只读；`sourceId` 定位当前笔记本已导入资料且必须有本地 Vault PDF 路径，找不到/路径越界返回 `Error`；`pages` 省略或空默认 [1]，条目按 u64 取数并下限钳为 ≥1，只保留前 4 个（多于 4 个静默截断），未做 schema minItems/maxItems 强校验。渲染请求走视觉检查门，turn cancel 会取消 pending，迟到回复不得唤醒；不改文档。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

---

## 研究、执行、提问与代理协作

本组 7 个工具。

### 41. `skill`

**用途**：按名称渐进加载可用 Skill 的完整说明正文。

**定义（schema.description 原文）**：按需读取可用 Skill 技能的完整指令内容（渐进披露）。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · TeachingBranch[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · StepFollowup[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · ConciergeAcademic[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `name` | string | 是 | — | kebab-case 技能名称 |

**返回**：纯文本：渲染后的 Skill 指令正文；只读，`ui_effect=null`。

**围栏**：

- `name` 必填，只按注册表/定向技能文件加载完整说明；不存在/越界/无效格式拒绝；不把任意本机文件当技能读取。只读、无文档 mutation；ConciergeAcademic 对该工具走独立技能注册表分支；ConciergeSystem/Exam 无权。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 42. `web_search`

**用途**：联网搜索权威资料、论文、文档与最新知识。

**定义（schema.description 原文）**：联网检索权威资料、论文、技术文档与最新知识（支持 DeepSeek Search 与 AnySearch 免 Key 匿名搜索，始终可用），返回标题、摘要与链接。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, CanvasStep, MindmapStep, SlideStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · TeachingBranch[GeneralChat, CanvasStep, MindmapStep, SlideStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · StepFollowup[GeneralChat, CanvasStep, MindmapStep, SlideStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · ConciergeAcademic[GeneralChat, CanvasStep, MindmapStep, SlideStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `maxResults` | integer | 否 | — | 返回条数（1~10，默认 6） |
| `query` | string | 是 | — | 精准搜索关键词 |
| `tag` | string | 否 | — | 可选：AnySearch 垂类标签（如 code.doc、academic、finance.quote） |

**返回**：纯文本搜索结果（标题、摘要、链接、提供商等格式化信息），具体由当前 web_search provider（如 DeepSeek Search/AnySearch）返回；只读，`ui_effect=null`。

**围栏**：

- `prefetch=true` 拒绝 `PREFETCH_BLOCKED`；查询非空；`maxResults` 省略6，后端夹 1..10；`tag` 仅用于支持垂类的 AnySearch。
- 每次执行先过审批门；审批标签公开实际 provider、完整 query、count、tag，不把用户 query 改成其他搜索参数；审批通过后执行与 turn cancel 竞速，取消返回 `WEB_CANCELLED` 并丢弃在途请求/重试。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 43. `web_fetch`

**用途**：抓取公开 HTTP(S) 网页的正文用于核查与摘录。

**定义（schema.description 原文）**：抓取指定公开网页的 Markdown/纯文本正文内容用于核查与摘录。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, CanvasStep, MindmapStep, SlideStep, PaperReading, Concierge] · ConciergeAcademic[GeneralChat, CanvasStep, MindmapStep, SlideStep, PaperReading, Concierge]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `url` | string | 是 | — | 要抓取的 HTTP(S) 完整 URL |

**返回**：纯文本抓取正文（Markdown/纯文本）；只读，`ui_effect=null`。

**围栏**：

- `prefetch=true` 拒绝 `PREFETCH_BLOCKED`；`url` 必须 HTTP(S) 完整 URL，只允许公网内容；先过审批，标签不得截断 URL 并说明可能路由；执行与 turn cancel 竞速，取消 `WEB_CANCELLED`。只读无文档写。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 46. `run_python`

**用途**：执行 Python 3 代码；桌面与 Android 使用各自可用的 Python 运行时。

**定义（schema.description 原文）**：执行 Python 3 代码：桌面端调用系统 Python（标准库完整）；Android 端使用应用内置 RustPython 0.6（Python 3.14 alpha，提供 math/statistics/json/re/itertools/collections/datetime、os/pathlib/文件读写、traceback、ssl 等大部分标准库）。Android 当前工作目录是当前笔记本工作区，可用相对路径读写文件；sqlite3、numpy 及其他第三方/C 扩展包仍不支持。请用 print() 输出结果；单次超时会丢弃并重建解释器；内置运行不是沙箱，文件与网络访问仍受 App 权限限制。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, CanvasStep, MindmapStep, SlideStep, SocraticDrill, PaperReading, ExamMode]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `code` | string | 是 | — | 要执行的 Python 3 代码（使用 print() 输出结果） |
| `timeoutSecs` | integer | 否 | — | 超时秒数（2~60，默认 20） |

**返回**：文本：`exit_code`、`runtime`、`cwd`，随后 `--- stdout ---`（最多前 14,000 字符）、`--- stderr ---`（最多前 4,000 字符）或无输出提示；`ui_effect=null`。

**围栏**：

- `prefetch=true` 拒绝；代码非空；`timeoutSecs` 省略20秒，代码夹到 2..60；每次先按完整脚本 `python -c {code}` 申请逐次审批（审批标签不截断脚本）。
- Android 为内置 RustPython（无 sqlite3/numpy/C 扩展），桌面可用系统 Python 标准库；两者都不是系统级安全沙箱。取消/超时会丢弃并重建解释器；stdout 只取前14000字符、stderr前4000字符。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 47. `run_command`

**用途**：在笔记本本地工作区执行 shell 命令。

**定义（schema.description 原文）**：在当前笔记本本地工作区内执行 shell 命令（如运行 Python/Node 数值验证、统计分析或检索本地学习文件）。命令会经过基于命令字符串的启发式审批策略检查（不是 OS 沙箱）；破坏性、越界或策略要求确认的命令将被拦截并等待用户逐次确认。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `command` | string | 是 | — | 要执行的 shell 命令（Windows 下由 PowerShell 执行，Unix 下由 sh 执行） |
| `cwd` | string | 否 | — | 可选：工作目录路径（留空默认在当前笔记本 Vault 工作区内执行） |
| `timeoutSecs` | integer | 否 | — | 超时秒数（5~60，默认 25） |

**返回**：文本：exit code/运行环境等头信息、stdout/stderr（各硬上限 1 MiB，超出在完整消费管道后标注截断）与无输出提示；`ui_effect=null`。

**围栏**：

- `prefetch=true` 拒绝；`command` 必填；Windows 由 PowerShell，Unix 由 sh；`cwd` 默认当前笔记本 Vault 工作区并经规范路径/存在校验，越界拒绝；`timeoutSecs` 省略25、夹到5..60。
- 命令先过启发式风险策略与逐次审批（不是 OS 沙箱，启发式漏判不是权限保证）；取消时 drop future 后 kill+wait 直接子进程；超时 kill+wait 并写审计；stdout/stderr 各最多 1MiB 且持续消费管道避免死锁；解释器直跑 Python 文件仅允许工作区内普通文件且≤256KiB。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 48. `ask_user`

**用途**：随堂提问/检查理解并等待学生作答；不等于正式入试题集的出卷。

**定义（schema.description 原文）**：向学习者发起临时随堂提问/检查理解（单题或多题模态框，支持多行推理输入），并暂停等待学习者当场作答；这类临时提问只用于当前会话互动，不写入也不计入「试题集」。苏格拉底演练、选择下一步、临时诊断优先传 `mode: "socratic"` 与 `questions: [...]`。如果用户明确要求正式出题/出卷/学习小测/总结测验，绝不能拿本工具代替，应改调 `exam_create_paper` 收入「试题集」。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · StepFollowup[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge] · ConciergeAcademic[GeneralChat, CanvasStep, MindmapStep, SlideStep, MathStep, SocraticDrill, PaperReading, ExamMode, FlashcardMode, Concierge]

**参数**

顶层无必填字段。

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `allowCustom` | boolean | 否 | — | 是否允许用户输入自定义多行答案（默认 true） |
| `allowMultiple` | boolean | 否 | — | 单题模式是否允许多选（默认 false） |
| `mode` | string | 否 | 枚举：`socratic` / `choice` | socratic 强制弹出多行苏格拉底模态框；choice 为单题轻量选项 |
| `options` | object[] | 否 | — | 单题模式的 2~4 个可点击选项（苏格拉底开放题可留空） |
| `options[].description` | string | 否 | — | 可选：补充说明 |
| `options[].label` | string | 父级必填 | — | 选项主标题（简短有力） |
| `question` | string | 否 | — | 单题提问文本（支持 $LaTeX$；若已传 questions 可省略） |
| `questions` | object[] | 否 | — | 多题列表（1~6 题），每题支持独立题干、可选启发提示 hint、可选选项 options 与多行推理输入框 |
| `questions[].allowCustom` | boolean | 否 | — |  |
| `questions[].allowMultiple` | boolean | 否 | — |  |
| `questions[].hint` | string | 否 | — | 可选：默认折叠的启发式提示，学生卡壳时可点开 |
| `questions[].id` | string | 否 | — |  |
| `questions[].options` | object[] | 否 | — |  |
| `questions[].options[].description` | string | 否 | — |  |
| `questions[].options[].label` | string | 父级必填 | — |  |
| `questions[].placeholder` | string | 否 | — | 可选：多行作答框占位提示 |
| `questions[].question` | string | 父级必填 | — | 本题题干（支持 $LaTeX$） |
| `targetCardId` | string | 否 | — | 可选：讲解舞台中需要锚定的卡片/节点/Slide 块 ID |
| `title` | string | 否 | — | 可选：弹窗标题（如：特征值直觉三连问） |

**返回**：文本：学习者所选选项/自定义作答/多题逐题结果/跳过提示（「学习者跳过了本次提问，请继续自然推进讲解。」）；答案为空时「学习者已确认继续」；不是试题集记录，`ui_effect=null`。

**围栏**：

- 需提供 `question` 或非空 `questions`（1–6 题）；单题选项/文本等解析会过滤；需绑定交互通道与 ask_user_gate，缺失返回 `ASK_USER_UNAVAILABLE`。
- 等待与 turn cancel 竞速：取消清 pending 并返回 `ASK_USER_CANCELLED`；最长等待 900 秒，超时清 pending 返回错误；非交互通道不能调用。临时提问不进试题集，不写文档；若给 targetCardId 只更新当前焦点目标。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

### 65. `swarm_dispatch`

**用途**：启动最多 5 个并行 Swarm 子代理分工研究/分析并汇总报告。

**定义（schema.description 原文）**：启动 Swarm 并行子代理团队（最多 5 个子代理并发执行，如资料研究员、出题专家、几何直觉设计师、错题剖析师等），并行收集多视角专业成果后汇总回传给主代理。

**有效可用性（当前提交的实际 `schemas_for_role` 结果）**：Teacher[CanvasStep, MindmapStep, SlideStep, PaperReading]

**参数**

| 参数路径 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `goal` | string | 是 | — | 本次 Swarm 协作的总体目标 |
| `workers` | object[] | 是 | — | 1~5 个并行子代理分工列表 |
| `workers[].focus` | string | 否 | — | 可选：需特别强调的输出要求 |
| `workers[].role` | string | 父级必填 | — | 子代理角色名称（如：公式推导校验员、直觉类比设计师、真题命制专家） |
| `workers[].task` | string | 父级必填 | — | 分配给该子代理的具体独立任务 |

**返回**：纯文本：各 Swarm worker 的结果/错误与汇总综合报告；只读，`ui_effect=null`。

**围栏**：

- `prefetch=true` 拒绝；`goal` 非空；`workers` 必须为非空数组且原始条数≤5（多于5直接报错不截断）；其中缺少非空字符串 `role` 或 `task` 的条目会被 filter_map 静默过滤，调用方必须自行提供完整分工。须绑定 LLM registry（`SWARM_UNAVAILABLE`）。
- 子代理继承父取消令牌且各自 60 秒超时（超时仅对应 worker 报错，不伪装成功）；最多5并行；只读汇总，不写文档/Step；失败 worker 报告在返回文本中说明。
- 公共围栏 G1–G6 同样适用（见报告开头）；任意拒绝路径均不产生成功的 UI effect。

---

## 附：机器可读原文与来源

- 配套 [`TOOL_SCHEMAS_2.2.0-beta.4.json`](./TOOL_SCHEMAS_2.2.0-beta.4.json)：由当前 Rust `ToolEngine::default().schemas()` 与 `schemas_for_role` 实际导出；`schemas` 为 65 份原始 schema（name/description/parameters），`availability` 为 10 模式 × 7 角色的有效工具名数组。报告里的参数表由此 JSON 自动展开，人工撰写了用途/返回/围栏摘要。
- 源实现位置（仓库内）：`src-tauri/crates/kernel-tools/src/schemas.rs`（65 个工具定义）；`src-tauri/crates/kernel-tools/src/lib.rs`（ToolRole / ToolEngine / execute_one / ToolOutcome / StudyUiEffect / 主线分支围栏）；`src-tauri/crates/kernel-vault/src/models.rs`（TeachingMode::allowed_tools / 教学阶段与模型）；`dispatch_*.rs`、`read_tools.rs`、`permissions.rs`、`dispatch_lab.rs`、`lab_store.rs`、`swarm.rs`、`web_search.rs`（各工具实现、限制、返回与审核）。
- 本报告描述当前源码行为，不是新增工具的规范设计；新增工具必须同步 `ALL_TOOLS`/角色 allowlist、模式 allowlist、schema 与回归测试。  
- 验证边界：本轮实际编译并运行了临时 schema 导出器，读取的是当前提交编译后的参数 JSON 与真实 `schemas_for_role` 过滤结果；没有逐一调用 65 个工具，也没有进行真实模型、平台真机、外部网络或审批 GUI 的端到端验收。“返回/围栏”来自 schema 原文与 Rust 实现静态核对，不表述为端到端实测。
