# AGENTS.md — 鲸鲸大学堂工作区须知

先读 `HANDOVER.md`（项目全貌、架构、数据流、风险清单）。它是本仓库接手时的权威说明。

## 工作区

- 本目录是 v0.1.11 源码的接手副本；原项目位于 `C:\Users\wkr56\.gemini\antigravity\scratch\jingjing-academy`，**不要修改原目录**。
- `node_modules/`、`dist/`、`release/`、`src-tauri/target/`、Android/Gradle 产物不纳入版本控制；详见 `.gitignore`。
- 每次改动前先 `git status`；完成后跑验证并提交。版本号需同步三处：`package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` workspace。
- 2026-12-15 第二轮拆分后，前端 store 入口为 `src/store/useAcademyStore.ts`（38 行）+ `src/store/actions/*`；各舞台组件在 `src/components/{slide,flashcard,canvas,mindmap,ink,contextmenu,settings,hub}/`；Rust 大文件拆为 `kernel-tools/src/dispatch_*.rs`、`kernel-runtime/src/turn*.rs` 等同级模块。当前没有 >1000 行的 TS/Rust 源文件；先用附录 B 的模块地图定位，不要按旧文档行号跳转。

## 构建与验证

```powershell
pnpm install --frozen-lockfile
pnpm build                                                       # tsc + vite build（当前通过）

$env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"
cd src-tauri
cargo +stable-x86_64-pc-windows-gnu check --workspace --locked   # 当前通过
cargo +stable-x86_64-pc-windows-gnu test --workspace --locked    # 108 passed, 2 ignored (Edge TTS 联网测试)
```

- 必须用 GNU 工具链（默认 MSVC 缺 `link.exe`；原项目也使用 `x86_64-pc-windows-gnu`）。
- gcc 编译 C 依赖时需要可写的 TEMP；在 DSH 沙箱中把 `TEMP`/`TMP` 指向 `D:\Projects\jingjing_academy\.tmp`（已忽略）。
- `pnpm install` / `pnpm build` 在受限沙箱中可能因 esbuild 启动子进程报 `spawn EPERM`，需要放宽权限。
- `pnpm tauri ...` 通过 `scripts/tauri.mjs` 启动 Tauri CLI：会自动把 `%USERPROFILE%\.cargo\bin` 补进子进程 PATH，并在 Windows 上默认设 `RUSTUP_TOOLCHAIN=stable-x86_64-pc-windows-gnu`（调用方已设值时不覆盖）。`pnpm tauri info` 已验证能找到 cargo；直接运行裸 `cargo` 仍按 AGENTS 下方命令显式加 `+stable-x86_64-pc-windows-gnu`。
- `pnpm tauri dev` 已在第三轮实机验证可启动并正常渲染（CSP/IPC 正常，见 HANDOVER §13.1）；当前 **1.0.0-rc3** 的 Windows portable zip / Linux ARM64 deb / Android APK 构建见 §22.6（APK 已安装到平板），真实模型端到端仍未验证。Android 构建前按 `src-tauri/Cargo.toml` 注释把 `crate-type` 临时改为 `["staticlib", "cdylib", "rlib"]`，构建后还原 `["rlib"]`。
- `tsconfig.json` 已启用 `noUnusedLocals`/`noUnusedParameters`；`pnpm build` 会因为未使用符号失败。Rust 的 `cargo check --workspace --locked --tests` 当前应保持 **0 warning**，不要重新引入未使用字段/依赖。
- `pnpm tauri dev` 会自动生成 `.tmp/tauri-dev-config.json` 并通过 Tauri `appDirectoriesOverride` 把**开发数据**放到 `.tmp/dev-data`（Vault/runtime 配置/keyring 回退/WebView2 UDF）；不要和已安装版共用 UDF，也别同时开两个 dev 实例。Vite 的 `server.watch.ignored` 必须包含 `.tmp/`，否则会监听 WebView2 缓存 EBUSY 崩溃。生产版仍使用 AppData；用户自行传 `--config` 时包装器不会覆盖。
- 前端设计规则见 `DESIGN_SYSTEM.md`：组件/store/utils 不得写 `#hex`/`rgb()`/`hsl()` 字面量——主题色用 `--md-sys-color-*`，固定色用 `@theme` 的 `jj-*` 工具类或 `src/theme/palette.ts`；字号用 `text-jj-*`，禁止新增 `text-[Npx]`/`rounded-[Npx]`/任意颜色 utility。token 唯一来源是 `index.css` 的 `@theme`/`:root`、`theme/m3Theme.ts`、`theme/palette.ts`。
- 联网重试约定（HANDOVER §13.3）：只重试瞬态（连接/超时/reqwest 请求错误、HTTP 408/425/429/500/502/503/504），最多 3 次带退避；不重试 400/401/403/404；流式 LLM 只在**首个流项交给调用方前**重试（一旦产出增量不重放）；副作用 invoke 不自动重试，走 `RetryBanner` / `offerRetry` / chat 错误气泡的重试按钮。新增联网调用必须复用这些规则。
- 会话状态（HANDOVER §14.1）：`SessionConversationState` 整份持久化在 `<app_data>/session_states/state-*.json`；run_turn 写回/预取命中/压缩成功后必须调用 `store_session_state` 一类的落盘 helper，清理会话/删除 notebook 时要删对应文件；不要把磁盘 IO 放在持有 `session_states` 锁或 await 中。新写回的 `RuntimeConfig.contextWindow/maxOutputTokens` 从 `ModelDescriptor` 同步（`withModelBudget`），压缩在每次模型调用前按 `context_budget.rs` 的 80%/16% 预算自动检查；改字段需保留 serde default 兼容旧配置。
- 技能发现根已支持 `DSH_HOME`/`DSH_AGENTS_HOME` 与 `.git` 祖先项目根（找不到才回退 vault）；frontmatter 布尔支持 true/false/yes/no/on/off/1/0；空 catalog 会发失效提醒。运行时仍自动注入模式 skill（有意产品行为）。

## 改代码前必须知道的不变量

1. `CanvasDocument` 顶层舞台字段是**活跃会话工作副本**；`StudySession.stageData` 才是各会话快照。`StudySession.activeStage` 决定渲染哪个舞台；`activeTab` 当前只写不读。
2. 所有编辑走 `mutateDocument`（整份文档异步保存、无 debounce/无确认）；前端 store 与 Rust 侧都会写 `canvas.json`，存在 last-write-wins 风险。
3. 后端会话隔离按 `turn_key = session:<notebookId>:<sessionId>`；`document/history/focus/prefetch_slot` 是全局单例。`set_document()` 在可见 notebook/activeSessionId 变化时会 bump `history_epoch` 并清全局缓存/预取；预取缓冲绑定 turn_key，命中时会把历史写入 `session_states` 并持久化消息。改动这部分逻辑必须同时检查 epoch、session_states 与预取槽（HANDOVER §8-A、§11）。
4. 教学回合事件流是 `RuntimeEvent`（Rust）→ Tauri `Channel` → `sendPrompt` 的 switch；Concierge 走另一个精简 switch。改事件必须两边都查。
5. StepSnapshot 只含 cards/edges/focus；branch 目前只是提示词标签，不写 `branches`。
6. 运行时设置（RuntimeConfig）持久化在 `<app_data>/runtime_config.json`，主题在 localStorage（`jj_theme_mode`/`jj_theme_seed`）。新增配置字段请同步 `RuntimeConfig` 类型与持久化测试。
7. 对话的展示顺序以 `SessionMessage.timeline` / `ChatDrawerItem.timeline` 为准（思考/正文/工具按到达顺序）；顶层 `text`/`reasoning` 仍是聚合字段。新增流式事件必须同步维护 timeline（`src/utils/messageTimeline.ts` 的 helpers）；`SessionView`/`ChatDrawer` 会隐藏 timeline 已包含的独立 `t-<toolCallId>` 工具行，避免重复。
8. 每个会话的 Step/焦点/交接/pending 等展示状态保存在 `StudySession.viewState`（`SessionViewState`，Rust 为 `Option<serde_json::Value>`）。切换会话 `openSession` 会 capture 当前状态、restore 目标状态；新增会话级 UI 状态字段时同步 `src/store/sessionViewState.ts` 与 `sendPromptAction`/`stepActions` 的写回。`timeline` 与 `viewState` 虽是可选的，但后端合并时不要丢掉它们（见 `merge_session_messages`）。
9. 试卷统一在 `CanvasDocument.examPapers`（Rust `exam_papers`），旧 `examPaper`/stageData.examPaper 只在 load/save/set_document/normalizeDoc 迁移；不要再写旧单卷字段或渲染 `activeStage === 'exam'` 的笔记舞台。`ExamPaper.sourceSessionId` / `StudySchedule.sourceSessionId` 是讲评与定时抽查路由到「设置该任务/来源学习会话」的依据（找不到才用固定 `concierge-exam` 命题老师线程，不新建学习会话）。`schedule_study_task` 有 enabled 同标题或 topic+kind 去重更新 + 非 userRequested 节流（enabled≥2 或 24h 内有新任务则不新增），改任务/触发逻辑要保留 `persist_*_doc_update` 的 `merge_exam_papers` 和 exam 的 activeStage/teachingMode 保护。
10. Hub 输入框草稿在 `composerDraft`（`setComposerDraft`），重点课程/进度主题右键菜单用 `data-ctx-focus-lesson-id` / `data-ctx-topic-title` 识别并「添加进对话框」；改这些 DOM 标记或草稿状态要同步 contextmenu 与 NotebookHubView。会话产物条（`SessionArtifactsBar`）从消息 `launchedStage`、`activeStage` 与 stageData 内容派生（无额外产物模型），`switchSessionArtifact` 只切 activeStage/teachingMode；新建画布/导图/笔记共用 `createBlankCanvasSession({stage})`，`createModalTab` 已移除 sketch（不要再恢复草图入口）。UI 数据文本优先用 `InlineMath`/`MathMarkdown`，可编辑输入框保留 LaTeX 源码。笔记本导出/导入现为 ZIP v2（§18.6，旧 JSON 仅兼容读取），导入必须新建 id 绝不覆盖现有 notebook。
11. Markdown 笔记是 `MarkdownNote {id,fileName,markdown,updatedAt}` 文件，可在同一 session 多个：顶层 `doc.notes/activeNoteId` 是活跃会话工作副本，必须随 `SessionStageData.notes/activeNoteId` 一起同步（Rust `notes/active_note_id`、`sync_active_session_stage`、runtime extract/apply、normalizeDoc）。`StageKind`/`WorkspaceTab` 含 `note`（TeachingMode 仍走 general-chat，不新增 AI 讲解 stage）；`NoteEditorView` 用 `updateSessionNote` 轻量保存（无 undo 栈），不要绕过 syncWorkingStageIntoSession。新笔记预览用 `MarkdownNotePreview`（markdown-it+KaTeX），旧 `MathMarkdown` 仍是全 UI 轻量渲染。`.prose-math/.prose-math *` 必须保持 user-select:text（文本可选择）；不要把 `select-none` 加回整块内容。跟随按钮必须位于聊天滚动视口的 relative wrapper 内（absolute bottom-3），Inline/Hub composer 是 flex 的底部块，不要退回 `absolute bottom-36/40` 外挂。Slide 给模型的视觉返图由 `renderSlideFrameForInspect`（async）使用 `slideInspectDom.tsx` + `modern-screenshot` DOM 截图；旧 canvas 仅诊断估计/兜底。ZIP v2 格式见 §18.6：`manifest.json` + `canvas.json` + `files/` + `markdown/`；import 要重定位 source.filePath 到新 workspace 且继续兼容旧 JSON；`notebook_export_bundle(document, vault)`/`store_imported_notebook(vault, doc, Option<&[u8]>)` 签名已变，测试要带附件与 notes。
12. 笔记舞台左侧只留大纲（不要再加回笔记文件列表）；新建多笔记从会话文件条 `+ 笔记`/CreateResourceModal。Mermaid 流程图 / ECharts 图表是 Markdown 的 ```flowchart（或 mermaid）/```chart（或 echarts）fence，由 `diagramRuntime.ts` 的 `hydrateDiagramBlocks` 在 `MathMarkdown` 与 `MarkdownNotePreview` 容器 effect 中 hydrate；图表 JSON 结构见 `chartTemplates.ts`。六种节点模板在 `flowchartCatalog.ts`；AI 可在 note 用仅 GeneralChat 允许的 `markdown_note_upsert` 工具更新，或 canvas_upsert_card 的 markdown 嵌 diagram fence。AI 写 note 后前端所有 canvas-mutated merge 必须包含 notes/activeNoteId，且 `NoteEditorView` 要在本地无 pending 时采用外部 markdown 更新（lastSyncedMarkdownRef）。导入用 `Download`、导出用 `Upload`（用户纠正后的方向）。
13. Markdown 编辑器有静态代码提示（`src/utils/markdownCompletions.ts` + NoteEditorView 的列表弹层）：打字触发、`Ctrl+Space`/状态栏按钮手动打开、↑↓ Enter/Tab Esc；Markdown 通用语法、flowchart/mermaid 的六种节点/箭头/方向、chart/echarts 的 JSON 键与 type 值。接受提示必须走 `setMarkdown`。外部 note 同步 effect 遇到 autosave 自己写回（incoming === draft）时只更新 lastSyncedMarkdownRef，不能 setDraft/dismiss completion（否则提示框约 450ms 后消失）；真正的 AI 外部更新才替换草稿并 dismiss。画布 Chart 是工具而非菜单：`InkToolbar` 的图表按钮激活 `chartToolActive`，点击 pane 打开 `ChartBuilderModal`（样式/标题/模板/可编辑数据表/实时预览）并调用 `addChartCardFromSpec(spec, flowPosition)` 生成 note 卡（不打开 NoteEditorModal）；FlowchartInsertPopover 仍是六节点菜单→Mermaid note 卡+打开原编辑器。Hydration 必须按 element 去重且容忍 React StrictMode 双 effect（WeakMap activeHydrations；pending+rendering；cleanup 用 queueMicrotask 检查 isConnected）；不要把 First Effect 的取消逻辑改回一次性 canceled flag。Mermaid 用 base theme + CSS tokens 以匹配深色 app。
14. 1.0.0-rc1 打包：Windows 按用户最终要求只交付 **portable zip**——`pnpm tauri build --no-bundle` 后把 `jingjing-academy.exe` 改名 `鲸鲸大学堂.exe`，必须连同 `WebView2Loader.dll` 与 `使用说明.txt` 一起打包（产生 `release/鲸鲸大学堂_1.0.0-rc1_x64_portable.zip`；不要只给裸 exe 或 NSIS 安装包）；Linux ARM64 用 WSL `JingjingBuild` 的 `/root/jingjing-build-env.sh` 交叉构建 deb（ASCII productName override JingjingAcademy），Android 用 `pnpm tauri android build --target aarch64 --apk --ci` 并**临时**把 src-tauri/Cargo.toml crate-type 改为 `["staticlib","cdylib","rlib"]`、构建后还原 `["rlib"]`；release/ 产物被 gitignore（exe/deb/apk/zip 文件名见 HANDOVER §20.1）。Android Gradle release 默认使用 debug keystore 签名，正式分发前要配置自己的 release keystore；下次 Android 构建注意 HANDOVER §20.1 的 cargo registry 写入 workaround。
15. **1.0.0-rc3 图表构建器**：`ChartBuilderModal` 禁止加回「加载模板」下拉；必须保持左大类/中小类/右数据+预览三栏与 `CHART_CATEGORIES`（当前 **17 类 39 小类**：原 10 类 24 小类 + 柱状图极坐标/极坐标堆叠/瀑布/象形柱 + K线/箱线/关系图/桑基/树图/平行坐标/日历）。`ChartSpec` 用 `type` + 可选 `variant`（旧 `area` 兼容），可选 `links?: {source,target,value?}[]`（graph/sankey 专用）；candlestick 为 `[open,close,low,high]`，boxplot 为 `[min,Q1,median,Q3,max]`，calendar labels 为 `YYYY-MM-DD`。`buildChartOption` 现为导出（测试可直查），仍必须同步 `CHART_TYPES`、`CHART_CATEGORIES`、`diagramRuntime.buildChartOption`、`useCanvasCardCreation` 的 `CHART_TYPE_LABELS` 和 markdownCompletions 的 type/variant 值提示。**图表 option 不能带 tooltip**（用户要求去掉 hover 白色框）。散点数据表必须保留真实占位的第三列表头（不要用 `sr-only` header）并让每个点三格 X/Y/删除严格固定列；新多列矩阵（K线/箱线）也须真实表头与严格同 grid 对齐。校验与 hint 使用按类型的非负/雷达≥3指标/仪表盘 min/max/OHLC 范围/箱线递增/日历日期/桑基正数无环 规则。仪表盘专用编辑器与 graph/sankey 网络编辑器不能丢。
16. **Slide 图表/流程图**：工具栏 `SlideEditorToolbar` 的「插入图表」（ChartBuilderModal）和 FlowchartInsertPopover 会新建 chart/flowchart text block；`slideDiagramBlocks.ts` 的默认几何是 820×320、按已有 diagram 数排 2×2 槽（x=100/980, y=368/700，避免默认标题带 y120..360 与页脚）；新增其他块请保持该布局或改槽位。`slideDiagramMarkdown.ts` 负责 fence 序列化/检测；`slideDiagram` CSS 在 slide 内让图表/流程图填满块；`visualRender.ts` 的 `captureSlideInspectDom` 必须 hydrateSlideInspectDiagrams 并 waitForSlideInspectDiagrams（≤3500ms，Rust visual inspect 总共 6s）；主题切换 `key={theme.id}` 重 hydrate。`diagramRuntime.isLightSurface` 必须解析 rgb/rgba 与 color(srgb / alpha)，跳过透明背景（否则白底 slide 用深色 Mermaid 节点）。PPTX 导出仍输出原始 fence 的限制记录在 HANDOVER §21.2。
17. 当前版本 1.0.0-rc3 产物在 `release/`（gitignore）：`鲸鲸大学堂_1.0.0-rc3_x64_portable.zip`、`JingjingAcademy_1.0.0-rc3_arm64.deb`、`鲸鲸大学堂_1.0.0-rc3_arm64.apk`。rc1/rc2 归档在 `.tmp/release-rc1-archive/` / `.tmp/release-rc2-archive/`。Windows 打包仍只做 portable zip（`--no-bundle` + WebView2Loader.dll + 使用说明.txt）；Android 构建时 Tauri CLI 会把手改 versionCode 重写为 1000000（与 rc1 相同，adb install -r 可覆盖）；APK 仍 debug keystore 签名；release/ 不要提交。
18. **MD 流程图与图表入口（rc3）**：`flowchartCatalog.ts` 的 Mermaid 模板必须保持「先集中声明节点形状+id+名称，再逐行声明连接关系」（如 `S([开始])`、`P[处理步骤]`、`S --> P`，禁止回退到旧的内联 `S([开始]) --> P[...]` 链式）；`buildFlowchartNodeStatement(kind, existingSource)` 返回带未占用 id 的单条节点定义。`NoteEditorView` 的 `FlowchartInsertPopover` 必须传 `insertFlowchartNode`：用 `detectFenceContext(draft, caret)` 判定在 flowchart/mermaid fence **内容区** 时只插入该节点语句并沿用缩进（不改其他线路）；不在块内插完整 fence 块。`ChartTemplatePopover` 已删除；MD 工具栏改用与画布同一个 `ChartBuilderModal`（`insertChartSpec` 把 ChartSpec JSON 包成 ```chart fence），不要恢复旧模板菜单。相关 `markdownCompletions` 的 type/variant 列表必须跟 `CHART_TYPES` 同步。
19. **Step 流程（rc3）**：Canvas/Mindmap Step 条有「预想下一步」chip（切换 `config.prefetchNextStep`，`prefetchReady` 就绪显示已预想）与「一键完成全图」；后者是根级临时状态 `autoCompleteSteps`，由 `StepAutoController` 复用每步 `sendPrompt(buildNextStepPrompt(doc), true, null)`，不绕过单卡/1~2 节点节奏护栏，不等待 TTS；必须在完成、非 graph stage、切换会话/阶段、handover/pending、生成错误无新 Step 时停止；`stopGeneration`/exitStepMode 必须同步清掉该标志。Slide 先备课再开讲：`src/utils/slideReadiness.ts` 以「每页为真实帧 + 每页 `notes` 非空非占位」判定 ready；`StepControlBar` 在 Slide 未 ready 时只发 `buildSlidePrepPrompt`（要求补全 Slide 与每页 notes，不要 point_and_say/commit_step），ready 且 `doc.steps.length===0` 时发 `buildSlideStartPrompt`（从第1页开始讲），有 lecture step 后才正常下一步。`StepAutoController` 的 AutoAdvance 在 Slide 必须 `ready && doc.steps.length > 0` 才允许；`useSlidePlaybackSync` 也不能提前进放映。Rust 侧对应 `slide_create_deck.frames[].notes`、新工具 `slide_set_frame_notes`（仅 SlideStep 白名单）与 `teach-slide-step` 两阶段提示词，不要回退成建完 deck 立即开讲。
20. **Android 导出（rc3）**：Tauri dialog 的 `save()` 在 Android 返回 `content://` URI（不是文件路径）；`src-tauri/src/lib.rs` 的 `write_export_bytes(app, output_path, bytes)` 对所有格式（pptx/xmind/mm/excalidraw/svg/mmd/notebook zip）负责路由：普通路径继续 `std::fs::write`，`content://` 走 `tauri_plugin_fs` 的 `app.fs().open(FilePath::Url(url), OpenOptions read=false/write=true/truncate=true)` 以 ParcelFileDescriptor `wt` 写入。`tauri-plugin-fs` 插件已注册（能力 ACL 没给前端 fs 权限，不需要）；不要退回到 `PathBuf`/`std::fs` 写 content URI，否则 Android 又报 read-only filesystem。`export_artifact` / `export_notebook_file` 命令新增 Tauri 注入的 `app: AppHandle`，前端 invoke 参数不变。Android 的 `import_notebook_file` 仍用 `std::fs::read`（content URI 读取未修，已知限制）。

## 安全红线（详见 HANDOVER §8-A）

- 工具白名单在 `ToolEngine::execute_one_allowed()` 里做了执行层二次校验；**新增工具执行路径必须调用它**，不要直接 `execute_one()`。`run_python`、`web_search`、`web_fetch`、`run_command` 都会过 `ApprovalGate`；预取通过 `StudyToolContext.prefetch=true` 禁止真实副作用工具。
- `authorize_provider()` 已按 provider 配置绑定凭据允许的 origin；修改 provider/端点/模型探测相关代码时不要删掉这层校验。
- 闪卡 SVG 经 `sanitizeSvgIllustration()` 白名单净化，Tauri CSP 已收紧；**CSP 已在第三轮 `pnpm tauri dev` 实机验证**（页面渲染、IPC 正常，见 HANDOVER §13.1），改动 CSP 后必须重新实机验证 IPC/资源加载。
- 密钥回退文件 `.secrets.json` 仍为明文（移动端/无 keyring 时使用）；不要把新秘密直接写进别的明文文件。
- 命令权限分类器非 OS 沙箱；只读快路仍可能被误判。审批只有一次性 `allowed-once`/拒绝，**不做会话记忆或前缀放行**（第三轮已删除 AllowedSession）；UI 已去掉 DSH 对齐误导文案并明示非沙箱，见 HANDOVER §13.4。
- 不要在没有备份/测试的情况下改 `kernel-runtime` 的取消、持久化、预取逻辑。

## 文档与测试

- 无前端自动化测试与 lint；Rust 现有 110 个单测（108 通过、2 个 Edge TTS 联网 ignored），但仍缺少 `run_turn`/预取/真实 LLM 的端到端测试。改核心逻辑请先补测试。
- Edge TTS 对微软 WebSocket 偶发重置最多重试 3 次（每次新连接/新 token，必须收到 `Path:turn.end`）；前端用 Blob URL 播放（不再用 `data:` URL），失败会 toast 并回退 Web Speech。改语音链路不要退回单次尝试或静默失败。
- 与 DSH 的差异：第三轮修了权限会话记忆、压缩系统头/技能哈希/失败事务化、凭据版本校验、误导文案；第四轮修了会话状态/提示词 sections 持久恢复、按真实模型窗口+token 预算压缩、技能发现根/frontmatter/空目录失效（§14）。**仍显著未对齐**：无 OS 沙箱、非事件溯源日志（仅状态快照）、工具 schema/管线与教学编排、技能自动注入、凭据仅单向读 DSH/明文回退、预取为项目独有、token 估算非真实 tokenizer——见 `HANDOVER.md` §14.4 与 `DSH_COMPARISON.md` 第九节，不要当作已完全对齐。
- `pnpm dev` 是浏览器预览（AI 回复与后端均为 mock）；验收必须在 Tauri 桌面/移动端进行。
- `HANDOVER.md` 是接手文档（原始风险见 §8；第一轮修复 §11；第二轮拆分/审计 §12；第三轮启动修复、设计 token、重试与 DSH 修复 §13）；如架构或流程有变，请同步更新它。
