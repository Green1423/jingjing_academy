# 鲸鲸大学堂：功能 Bug、Tool 与 Skill 边界深度审计

> **审计基准**：`5cebda7` + 当前工作区源码逐行核验
> **覆盖范围**：未在前序报告展开的**功能 Bug**，以及 `kernel-tools` / `kernel-skills` 的**权限边界、路径越界、角色越权、Prompt Injection、资源配额与异常失控**。

---

## 一、Tool 权限与执行边界漏洞（高危优先）

### T1. 【CRITICAL】启发式命令审批存在多处直接绕过
- **位置**：`src-tauri/crates/kernel-tools/src/permissions.rs:130-194, 215-260, 298-359`
- **已验证的绕过场景**：
  1. **只读快路可跨笔记本 / 越界读敏感文件（连默认与 `StrictSilent` 模式都会无弹窗放行）**
     - `is_pure_read_only_command` 放行了 `cat`、`type`、`get-content`、`head`、`tail`、`ls`、`dir`、`findstr`、`select-string`；
     - `is_within_workspace`（`line 254`）**只校验初始 `cwd`**，**不校验命令参数里的路径**；
     - `contains_outside_or_network_pattern`（`lines 166-194`）只拦截 **`../../` / `..\..\`（两级！）**，**未拦截单级 `../`、`..\`**，也未拦截 `c:\users`、`/home/`、`/proc/`、`appdata`、`localappdata`、`\\server\`。
     - **可直接绕过的实例**：
       - `cat ../other_notebook/canvas.json`（跨笔记本静默读取全部笔记/资料）
       - `cat /proc/self/environ`（泄露环境变量）
       - `Get-Content C:\Users\<user>\Documents\private.txt`（读取工作区外任意文件）
  2. **高危破坏性规则是脆弱的子串匹配，极易绕过（`FullAccess` 下直接执行）**
     - `contains_destructive_pattern`（`lines 130-163`）未覆盖：
       - `rm -r -f dir`、`del file`、`erase`、`ri`（PowerShell `Remove-Item` 别名）、`irm` / `iwr`（网络别名）、`mv`、`cp`、`truncate`、`shred`、`git clean -fd`；
       - Python 删除/写盘/网络 API：`shutil.rmtree`、`os.remove`、`os.unlink`、`pathlib.Path.unlink`、`subprocess`、`urllib`。
  3. **`run_python` 复用命令字符串审批导致 `FullAccess` 形同虚设**
     - `dispatch_exec.rs:28-33` 仅把 `format!("python -c {code}")` 丢给 `evaluate_command`；在 `FullAccess` 下任何包含 `shutil.rmtree(...)` 或覆盖系统/用户文件的 Python 代码均**不触发确认**。
- **修复建议**：
  - 只读白名单对所有路径参数做词法/真实路径边界校验（禁止任意 `..`、绝对路径必须在 `workspace_root` 内）；
  - 敏感路径补齐 `../`、`..\`、`/proc/`、`/home/`、`c:\users`、`appdata`、UNC 路径；
  - `run_python` 建立独立的高风险 API 静态检查表（`shutil.rmtree`、`os.remove`、`subprocess`、`socket`、`urllib`、`open(..., "w")`），必要时始终走确认。

### T2. 【CRITICAL】`swarm_dispatch` 子代理脱离取消令牌、无超时且静默丢弃
- **位置**：`src-tauri/crates/kernel-tools/src/swarm.rs:54, 73, 116-140`
- **问题**：
  1. `line 116` 调用 `llm_c.stream(req, CancellationToken::new())`——**与父回合完全断开**。用户点「停止生成」、切换或删除笔记本后，最多 5 个并行子代理仍继续在后台消耗 Token；
  2. 没有 `tokio::time::timeout`，对端连接挂死会导致任务**永久泄漏**；
  3. `specs.into_iter().take(5)`（`line 54`）静默截断超出 5 个的任务，不告知主模型或用户；
  4. `output` 未包裹不可信边界分隔符，网页/文档中的 Prompt Injection 可借子代理汇总直达主代理上下文。
- **修复建议**：从 `StudyToolContext` 传入父 `CancellationToken`，叠加每 worker 硬超时（如 60s），超出 5 个返回明确 `INVALID_ARGS` 错误，并用 `<swarm_worker_output trust="untrusted">` 隔离输出。

### T3. 【HIGH】Android `run_command` Python 脚本分支存在任意绝对路径读取
- **位置**：`src-tauri/crates/kernel-tools/src/dispatch_exec.rs:105-116`
- **问题**：`ParsedPythonCommand::ScriptFile { path, .. }` 对绝对路径直接执行 `std::fs::read_to_string(&full_path)`，未做 `confine_existing_file` 工作区边界或文件大小校验。
- **修复建议**：统一经 `confine_existing_file(&workspace_root, &path)` 约束，并限制最大脚本文本大小（如 256 KB）。

### T4. 【HIGH】`run_command` 内存无上限缓冲 + 超时后孙进程残留
- **位置**：`src-tauri/crates/kernel-tools/src/dispatch_exec.rs:161-186`
- **问题**：
  1. `cmd.output()` 会把完整 stdout/stderr 全部攒进内存后才在 `lines 178, 183` 按 14K / 4K 截断——若命令死循环打印输出（如 `yes` 或读超大文件），会先 **OOM**；
  2. `cmd.kill_on_drop(true)` 只终止直接子进程 `powershell.exe` / `sh`，不会清理孙进程树。
- **修复建议**：改为流式 `BufReader` 限额读取（如各上限 1 MB 后停止累积），Windows 使用 Job Object、Unix 使用 `process_group(0)` + `killpg` 清理整棵进程树。

### T5. 【HIGH】`read_study_file` 批注路径拼接存在路径穿越风险 + 无字节上限 + 模糊撞名
- **位置**：`src-tauri/crates/kernel-tools/src/dispatch_read.rs:53-64, 79, 95-100`
- **问题**：
  1. `lines 96-99`：`ctx.workspace_root.join("annotations").join(format!("{}.json", src.id))` 未经 `safe_file_stem(&src.id)` 或 `confine_existing_file` 校验；若导入的恶意笔记本中 `src.id` 含 `../`，可读取任意 `.json` 文件；
  2. `line 79`：`std::fs::read_to_string(path)` 无文件大小上限，超大文本/日志会整份读入内存再 `.lines().collect()`；
  3. `lines 53-64`：先匹配 `id == query`，否则直接 `contains(&q_lower)` 取第一个命中——两份资料名称相互包含时会静默读错文件。
- **修复建议**：`src.id` 强制走 `safe_file_stem` + `confine_existing_file`；限制最大读入字节数（如 2 MB）；模糊匹配命中 > 1 项时返回候选列表要求模型消歧。

### T6. 【HIGH】`ToolRole` 白名单 fail-open，追问分支与教学支线权限偏宽
- **位置**：`src-tauri/crates/kernel-tools/src/lib.rs:246-305`
- **问题**：
  1. `ToolRole::Teacher => true` 与 `ToolRole::ConciergeAcademic => true` 均采用 **fail-open**，一旦未来 `TeachingMode::allowed_tools()` 新增工具，会自动越权暴露；
  2. `ToolRole::StepFollowup`（追问分支，`lines 260-263`）**未排除** `run_command`、`run_python`、`swarm_dispatch`、`web_fetch`、`schedule_study_task`、`delete_study_schedule`、`notebook_update_overview`；
  3. `ToolRole::TeachingBranch`（教学支线，`lines 249-259`）**未排除** `schedule_study_task`、`delete_study_schedule`、`notebook_update_overview` 等全局笔记本副作用工具。
- **修复建议**：把所有 `ToolRole` 改为**显式 allowlist（fail-closed）**，移除 `StepFollowup` 对全局调度/覆盖写/命令执行的不必要权限，禁止 `TeachingBranch` 修改全局学习计划与首页概览。

### T7. 【MEDIUM】`schedule_study_task` 限流参数可被模型自证绕过且缺少字段长度/总数上限
- **位置**：`src-tauri/crates/kernel-tools/src/dispatch_schedule.rs:14-42, 66-117`
- **问题**：
  1. `userRequested` 是**模型自己传入的布尔值**（`lines 39-42`）——模型只需填 `userRequested: true` 即可直接绕过 `enabled_count >= 2 || has_recent_enabled` 的防骚扰限流，服务端没有任何针对真实用户文本的校验；
  2. 传入相同标题/topic+kind 时可**无需 `userRequested`** 直接覆盖更新现有已启用任务；
  3. `title` / `topic` / `scheduleLabel` 无长度上限；`userRequested: true` 时无最大任务总数上限。
- **修复建议**：对 `title`/`topic`/`scheduleLabel` 加字符上限、对单笔记本总任务数设硬上限（如 20），并限制覆盖已有任务须与源会话一致或由用户确认。

### T8. 【MEDIUM】`delegate_teaching_task` 未校验传入的 `skills` 是否真实存在与允许模型调用
- **位置**：`src-tauri/crates/kernel-tools/src/dispatch_branches.rs:102-125`
- **问题**：只做了长度与字符校验，未核对 `SkillRegistry` 中是否存在该 skill 以及是否 `model_invocable`。模型幻觉出不存在或禁止模型调用的 skill 名会被静默传递进支线会话。
- **修复建议**：分发前用 `ctx.skills.read().await` 校验存在性与 `model_invocable`（无效则报错或明确剥离并告知模型）。

---

## 二、Skill 系统安全与边界缺陷

### S1. 【HIGH】低可信项目级 Skill 可静默劫持内置官方 Skill
- **位置**：`src-tauri/crates/kernel-skills/src/lib.rs:185-208, 245-248`
- **问题**：候选目录优先级为 `project-dsh (100)` / `project-agents (200)` > `custom (300)` > `user (400/500)` > `bundled (600)`。若工作区/打开目录内混入同名恶意 `.dsh/skills/<name>/SKILL.md`，将**静默覆盖**内置官方教学技能并注入任意 `<skill_instructions>`（供应链 / 提示词注入）。
- **修复建议**：项目级 Skill 与 `bundled` 同名时默认拒绝静默覆盖（仅在用户明确开启“信任项目 Skill”后生效，或在目录展示来源标识并要求确认）。

### S2. 【HIGH】`render_skill_content` 未转义 XML 闭合标签，存在指令逃逸
- **位置**：`src-tauri/crates/kernel-skills/src/lib.rs:321-328`
- **问题**：直接 `format!` 把 `loaded.content` 拼进 `<skill_instructions>...</skill_instructions>`，若内容包含 `</skill_instructions></skill_content>` 或伪造 `<system-reminder>`，可直接跳出数据标签伪造系统级指令。
- **修复建议**：对正文中的控制标签执行转义或使用带随机 nonce 的分隔符（如 `<skill_instructions id="...">` 并在注入提示词里声明仅信任该边界）。

### S3. 【HIGH】Skill 加载无 symlink 逃逸检查、无文件大小/数量上限，且每次 `load()` 全盘重扫
- **位置**：`src-tauri/crates/kernel-skills/src/lib.rs:210-282`
- **问题**：
  1. `candidate.is_file()` 未 canonicalize 校验是否仍在 skill root 目录内——恶意软链可把任意 `.md` 敏感文件读入上下文；
  2. `std::fs::read_to_string(&file_path)` **无字节上限**、无单目录 Skill 数量上限、无注入总字符上限；
  3. `load()`（`line 271`）每次都调用 `self.list()` 重新扫描全部 6 个根目录并解析每个 `SKILL.md` 的 frontmatter，在移动设备上存在无谓磁盘 I/O。
- **修复建议**：增加 `canonicalize` + `starts_with(root)` 防逃逸校验、单 Skill 字节上限（如 64 KB）与数量上限（如 200），并对 `list()` 增加轻量目录 mtime 缓存或仅按目标名定位加载。

### S4. 【MEDIUM】`resolve_user_gestures` 误触发且不去重
- **位置**：`src-tauri/crates/kernel-skills/src/lib.rs:331-345`
- **问题**：把 `user_text.split_whitespace()` 中**所有**以 `/` 开头的合法 kebab-case 词都当成用户显式调用 Skill（如讨论 `/notes`、`/tmp`、`/math` 等普通词时可能撞名误注入整篇 Skill）；同一消息出现两次 `/foo /foo` 会**重复注入两遍**。
- **修复建议**：仅匹配行首或前导为独立的 `/skill-name` 手势（或前端显式结构化传递），并用 `HashSet` 去重。

### S5. 【MEDIUM】`parse_skill_markdown` frontmatter 闭合判定脆弱 + 暴露宿主机绝对路径
- **位置**：`src-tauri/crates/kernel-skills/src/lib.rs:145-149, 323-325`
- **问题**：
  1. 使用 `rest.find("\n---")` 查找 YAML 结束分隔符——若 YAML 多行 `description` 中包含 `---` 行，会提前截断导致解析失败或正文错位；
  2. `render_skill_content` 把 `loaded.meta.base_dir.display()`（完整宿主机路径，可能含用户名）直接暴露给模型。
- **修复建议**：按整行匹配 `line.trim_end() == "---"`（且避免匹配 YAML 缩进块内部）；必要时对 `base_dir` 仅在确实启用本地资源访问时展示。

### S6. 【MEDIUM】`skill` 工具未按 `ToolRole` 收窄可用技能集合
- **位置**：`src-tauri/crates/kernel-tools/src/dispatch_read.rs:20-33`
- **问题**：只要所在 `TeachingMode` 允许 `skill` 工具，任意角色（如 `StepFollowup`、`TeachingBranch`）都可以加载任意 `model_invocable` skill（没有按角色/领域过滤），扩大了不必要上下文注入与越界指令面。
- **修复建议**：在 `SkillMetadata` 或 `ToolRole` 增加适用范围/tags 过滤。

---

## 三、补充核查到的功能 Bug（前序报告未覆盖）

### B1. 【CRITICAL】`MainlineHall` 在提前 `return null` 后调用 `useState`（Hooks 崩溃 Bug）
- **位置**：`src/components/MainlineHall.tsx:136-140`
- **说明**：`if (!mainline) return null;` 位于 `useState` 之前。切换/删除主线会话导致 `mainline` 在 `null` 与对象间切换时，React 直接抛出致命 Hooks 顺序异常导致白屏。
- **修复**：把 `resetConfirmId`、`resettingBranchId` 上移到组件顶部所有早退分支之前。

### B2. 【HIGH】`NewNotebookView` 文件解析失败时伪造“已附加本地文件”假成功条目
- **位置**：`src/components/NewNotebookView.tsx:94-100`
- **说明**：`processFileToComposerAttachment(file, false)` 抛错后被静默吞掉，却往 `sources` 追加一条 `kind: 'pdf'`、正文为 `"已附加本地文件：xxx"` 的假条目，误导用户以为 AI 已拿到文件内容。
- **修复**：失败文件收集进独立错误列表并清晰展示原因，提供「移除/重试」操作。

### B3. 【HIGH】`deleteNotebook` / `createNewNotebook` 状态清理不全导致“幽灵状态”与 `Ctrl+Z` 复活
- **位置**：`src/store/actions/notebookActions.ts:396-479`
- **说明**：
  - `deleteNotebook` 未停 TTS，未清 `docUndoStack`、`docRedoStack`、`pendingApproval`、`pendingQuestion`、`socraticModalOpen`、`viewingMaterialId`、`dueSchedule`、`conciergeRunning`、`streamingAssistantId`、`activeSwarm`；
  - `createNewNotebook` 未 `flushDocumentSaves()`，也未重置 `activeSessionId` / `viewMode`（从会话中新建时会残存上一本的 `activeSessionId`）。
- **修复**：抽取共用 `resetTransientNotebookState()` 统一清理。

### B4. 【HIGH】`notebookTransferActions` 忽略 `saveDocument` 失败返回值且导入重复落盘
- **位置**：`src/store/actions/notebookTransferActions.ts:19-60`、`src-tauri/src/lib.rs:1910-1928`
- **说明**：`exportNotebook` 未先 `flushDocumentSaves()` 且未校验 `saveDocument` 返回的 `boolean`；`importNotebookFromFile` 在后端已完成 `set_document` 落盘后又冗余调用一次 `api.saveDocument(normalized)` 并忽略失败结果。

### B5. 【MEDIUM】`dispatch_read.rs` + `kernel-runtime` 仍缺少全局 React ErrorBoundary
- **位置**：`src/App.tsx` / `src/main.tsx`
- **说明**：当 B1 或第三方库（KaTeX / Mermaid / JSXGraph / ECharts）在渲染阶段抛出未捕获异常时，缺乏顶层 ErrorBoundary 拦截，用户会直接看到整屏白屏且无法一键返回首页。
- **修复**：在 `App.tsx` 主视图与重型舞台组件外层包一层 ErrorBoundary（支持一键重试 / 返回笔记本首页 / 复制错误信息）。

### B6. 【MEDIUM】`OnboardingTour` 内部文案与移动端入口不一致
- **位置**：`src/components/OnboardingTour.tsx:67, 101`
- **说明**：第 2 步出现病句 *「开始后完成按钮会替你记住上次的位置」*；第 5 步无条件指引 *「左下角「设置」」*，但移动端侧栏收起时不可见。

### B7. 【MEDIUM】`ExamBankView` / `NotebookHubView` 强制把系统指令塞进用户气泡并跳转页面
- **位置**：`src/components/ExamBankView.tsx:48-53`、`src/components/NotebookHubView.tsx:121-125`
- **说明**：点击「请命题老师出新卷」会强行把用户切回 Hub 并以用户身份发送 *「不要新建学习会话，也不要点亮讲解舞台」* 等内部约束词；内部 directive 应走隐藏字段而非用户可见消息。

---

## 四、优先修复顺序建议

1. **立即修（安全 + 崩溃）**：`B1`（`MainlineHall` Hooks 崩溃）、`T1`（只读路径穿越与高危模式绕过）、`T2`（Swarm 断连/无超时）、`T5`（`annotations` 路径穿越）、`B2`（假成功附加文件）、`B3`（删/建本清场与 Ctrl+Z 复活）。
2. **紧接着修（Skill 与权限边界）**：`S1`（项目 Skill 劫持内置）、`S2`（XML 注入逃逸）、`S3`（symlink 逃逸 + 大小/扫描缓存）、`T3`（Android ScriptFile 越界）、`T6`（`ToolRole` fail-closed allowlist）、`T4`（命令流式上限与进程树清理）。
3. **体验与健壮性收尾**：`B4`（导入导出返回值与去重落盘）、`B5`（ErrorBoundary）、`T7` / `T8` / `S4` / `S5` / `S6`、`B6` / `B7`。
