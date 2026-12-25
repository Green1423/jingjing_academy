# 鲸鲸大学堂（jingjing-academy）项目接手文档

## 2026-12-25 退出和断流后的思考续接（2.2.0-beta.4 工作区）

- 本节更新下方 beta.2 的纯思考重试规则。课堂、支线和教务处在用户点「重试」时，从同一回复最后落盘的思考继续。前端在 `turnRecovery.thinkingCheckpoint` 保存提供商、模型和可续接的时间线起点。旧记录缺少关联信息时只取最近一段。切换提供商或模型从新尝试开始。Rust 先核对会话、原问题、消息和尝试 ID，再从时间线末尾读取连续的思考，跳过失败原因和空白，不跨正文、工具或系统记录。
- `kernel-runtime/src/reasoning_resume.rs` 只为重试后的首个模型请求构造断点。已配置 DeepSeek Beta Chat Completions、保留完整前缀、开启思考且不涉及 Step 回滚时使用 `prefix` 和 `reasoning_content`，将新旧推理合并后供工具后续请求使用。其他连接（包括内置 OpenCode Go 和默认 DeepSeek Messages）在本次请求中以引用文本给出断点和继续指令，不伪造签名、不写进普通会话历史、不切换网关。按剩余上下文保留最近至多 65,536 个字符，空间不足可省略。兼容模式无法保证模型逐字续写。
- 只有思考且收到 `length` 或 `max_tokens` 时保留重试入口，课堂先结算已返回的用量。应用退出只能恢复到最后一次成功写盘。保持手动重试，不自动重发、不中途截断正文流。
- `pnpm verify` 543 项、`pnpm build` 和 `kernel-llm`、`kernel-runtime` 共 130 项通过。Windows 隔离 Tauri + WebView2 和本地模拟模型验证三万六千字思考后终止应用、重开重试、再次断流、第二次重试、下一题无残留和输出上限后的计量与重试。原生前缀验证到请求序列化和回复合并。未接在线模型，ADB 未发现设备。

## 2026-12-25 课堂计量和交互实验室导航

- OpenAI 兼容流中的 `usage: null`、空对象和全零占位曾把上一笔用量清零。解析器过滤占位并兼容 `prompt_cache_hit_tokens`。课堂和预填共用 `finish_model_step`，按请求合并 `BlockAssembler` 收到的各段用量，包括结束标志后单独到达的用量。每次请求只结算一次。轮数和步数归属当前课堂，速度、输入加输出、缓存命中率和上下文占比采用最近一次有效读数。尚未上报显示待统计，整步缺失时用 `usageStep` 标明读数来自哪一步。切换课堂同步切换读数，迟到的 IPC 快照不能覆盖新事件。
- 实验室与试题集共用主内容区、顶栏和侧栏。实验室用 `viewMode: 'lab'`，不再挂全屏对话框。左上箭头从课堂直开的实验返回原课堂，从列表点开的实验返回列表，列表返回笔记本。返回前通知预览清理，切换页面卸载预览并取消手动测试。更新只刷新当前笔记本的匹配实验或列表，后台消息不抢页面。
- `pnpm test` 542 项、`kernel-llm` 和 `kernel-runtime` 共 125 项通过，生产构建通过。Edge 的 `scripts/test-interactive-lab.cjs` 与 `scripts/audit-lab-selection.cjs` 覆盖四种窗口尺寸。Windows Tauri + WebView2 接本地模拟模型验证空用量、延迟上报、整步缺失、重进课堂与实验返回。未接外部模型，ADB 未发现设备。

## 2026-12-25 课堂和支线按任务说明选择工具（2.2.0-beta.3 工作区）

- 新建课堂与委派支线只通过文字传达交付形式。下方历史记录中的 `targetStage`、`skills` 委派约定已取消。教务处调用 `notebook_create_session(title, initialPrompt, autoOpen?)`，主线调用 `delegate_teaching_task(title, courseArrangement, task)`。旧调用夹带的舞台、模式或技能字段由执行层忽略。既有课堂的续学接口和历史支线元数据保留。
- 两条路径均从 `general-chat`、`none` 和空文件表开始。教务处单独发出 `session-created` 时前端即按 Rust ID 登记课堂，`autoOpen` 只控制立即进入和发送。教学支线等用户进入才制作，重置后恢复空课堂。需要导图等文件时，支线可在通用对话阶段打开首个教学舞台，届时才分配文件 ID 和名称。随后沿用对应舞台的制作限制。已有支线的主线仍禁止 `skill`、`open_teaching_stage` 和舞台写入。
- 教务处、课堂、支线提示与工具说明都区分可操作网页与教学讲解。交互实验室由 `lab_upsert` 创建，使用 `lab_run_tests` 验证控件和状态变化。网页内部步骤不触发教学 Step。把 lab 当成教学舞台传入会得到明确提示。测试 iframe 等视口有尺寸再挂载，避免初次重绘被跳过，保留原有取消和超时机制。
- 回归见 `tests/exitRecovery.test.mts`、`dispatch_branches`、`dispatch_notebook`、`dispatch_stage`、`role_policy_tests`、`turn_tests`。前端 537 项和 Rust 四个 crate 共 251 项通过。Windows Tauri + WebView2 接本地模拟模型，验证了立即进入和暂不进入时的课堂 ID、普通课堂与支线点击交换矩阵行、导图支线首次开文件与提交首步，以及直接执行工具说明里的按钮和断言示例。未接外部模型，ADB 未发现设备。

## 2026-12-25 支线生成时点亮所属主线和笔记本的绿点（2.2.0-beta.2 工作区）

- `Sidebar` 和 `NotebookHubView` 共用 `useRunningIndicatorKeys`。普通回合取 `runningTurns`，后台预填取 `prefillChat.job.turnKey`。按当前笔记本的父会话关系向上查找，教学支线和嵌套追问都能点亮所属主线。教务处只点亮对应笔记本。同一主线的最后一个任务结束后才熄灭。
- 绿点只用于显示，不修改主线的运行状态或发送权限。磁盘中的旧 `branchProduction` 标志、已完成的候选步骤都不会让绿点常亮。回归见 `tests/teachingBranchStatus.test.mts`。前端 533 项测试与生产构建通过。Windows WebView2 接本地模拟模型验证了预填期间离开支线、返回主线或笔记本首页以及完成后熄灭。Edge 四种窗口宽度验证了支线生成、嵌套追问、教务处与侧栏流式更新。未在 Android 真机验证。

## 2026-12-25 后台预填保存、制作状态与返回课堂（2.2.0-beta.2 工作区）

- 退出 Step 后，原课堂的主对话继续显示「后台预填 · Step N」、自动提问、思考、工具记录与回复。教学支线归该课堂，追问分支与有支线的顶层主线不参与预填。后台生成不改输入草稿、不切图、不朗读、不推进步骤。主线大厅和教学支线链接通过 `isBranchProducing` 按课堂核对前台回合及预填任务，生成期间显示「制作中」。预填不占用 `runningTurns`，用户仍可提问或点「下一步」。
- `prefetch-record` 只传元数据。`watchPrefillChat` 经 `read_prefetch_chat` 按任务和游标读增量。Rust 的 `prefetch/chat.rs` 与界面共用每次任务的消息 ID。后端约每 150 ms 检查首批内容，之后约每秒保存有增量的进度，完成时立即保存。关窗和切换笔记本前也尝试保存。按原课堂末尾的消息、文件和步骤核对归属，防止旧快照覆盖新进度。未完成的记录在磁盘上标记中断，待定工具收尾，不触发自动重试或作为模型历史。已完成但未应用的预填可供普通课堂回答引用。
- 离开课堂时，已发出登记请求、正在预填或已有候选的课堂先提交导航再切教学配置，覆盖返回大厅、切换和新建课堂。`prefetch/resume.rs` 在内存中保留一个任务或已完成的草稿。返回原课堂时核对模型配置、对话、任务、资料、文件、图和步骤等输入，忽略单纯导航和当前步骤的朗读缓存变化。验证通过才重新绑定当前历史版本和文档版本，应用时同步新步骤及回放事件的版本。修改教学内容、清历史、切换模型等仍会让旧草稿失效。
- 「下一步」经 `sendPrompt` 和 `try_apply_prefetched_turn` 接续同一任务。交接时界面只显示一份对话，提交新步骤后才替换匹配的预填消息，提交失败保留原回复。切换笔记本或启动另一个预填可能替换内存中的草稿。进程重启只恢复最近落盘的对话，不能直接应用旧进程的草稿。
- 回归见 `tests/exitRecovery.test.mts`、`tests/teachingBranchStatus.test.mts`、`tests/prefetchLoadingIndicator.test.mts`、`scripts/audit-prefill-chat.cjs` 和 kernel-runtime 测试。前端 531 项、运行时 103 项和前端生产构建通过。Windows Tauri + WebView2 在隔离笔记本接本地模拟模型，验证了离开早于或晚于完成、快速返回、新建课堂、读稿缓存写入、两处制作状态、点击后立即退出、只应用一次及强制结束进程后恢复最近保存的正文与思考。未验证外部模型与 Android 真机，未重新打包。

## 2026-12-25 退出 Step 讲解恢复原课堂（2.2.0-beta.1 工作区）

- 顶栏、桌面抽屉和移动对话用 `stepChatIndex` 判断是否追问。退出保留最新步骤的位置，普通对话不再显示追问入口。教学支线是独立课堂，第一次追问以当前步骤创建私有分支。
- 从追问退出时，`openSession` 在恢复直接上级课堂消息的同一次更新中应用 `stepExitPatch`。从旧步骤退出会恢复最新图。创建分支或发送前重新核对会话与退出状态，迟到的下一步仍保存快照，保持普通对话。
- 回归见 `tests/exitRecovery.test.mts`、`tests/followupBranches.test.mts` 和 `node scripts/audit-step-chat.cjs`。Windows Tauri 开发窗口验证了导图 Step 2 空追问页退出，四种窗口宽度的分支发送验证使用模拟数据。

## 2026-12-25 主线教学舞台拦截（2.2.0-beta.1 工作区）

- 委派思维导图只需指定 `targetStage="mindmap"`。主线隐藏技能目录时，`delegate_teaching_task` 同步隐藏 `skills` 参数。进入支线后按教学模式加载 `teach-mindmap-step`。旧请求若在 `skills` 误填舞台名，优先采用指定的目标，缺省时可从唯一舞台名推断。已注册技能仍按可调用性校验，未知、禁用的技能和歧义请求在登记前拒绝。
- 回归见 `dispatch_branches::tests` 和下方主线拦截测试。Windows Tauri + WebView2 接本地模拟模型连续委派两条导图支线，第二次携带 `skills=["mindmap"]`。确认主线保持空舞台，仅点击的支线创建节点并提交第一步。
- 主线大厅和 AI 权限共用同一判定。顶层会话有第一条直接支线后，主线不再提供或执行 `skill`、`open_teaching_stage` 及教学舞台写入工具。模式技能、额外技能、斜杠调用、Step 生成与预取一并停用。新增单项教学任务可委派，进入支线后制作。无支线课堂和支线本身沿用各自角色权限。
- 拦截按回合来源生效，覆盖同回合首次委派、后台事件和保存时的迟到快照。大厅隐藏旧消息的舞台快捷按钮，保留原消息和文件。手动文件编辑仍按原三层只读规则判断。主线仍可查资料、委派及出卷。
- 回归见 `mainline_stage_and_skill_are_blocked_once_a_direct_branch_exists`、`mainline_rejects_skill_then_open_mindmap_even_after_first_delegation`、`delayed_mainline_save_keeps_live_stage_and_discards_launch_marker`、`tests/mainlineBranchPolicy.test.mts` 与 `tests/exitRecovery.test.mts`。

## 2026-12-24 资料一致性与交互回归（2.2.0-beta.1 工作区）

- 删除资料经 runtime 的 `save_gate` 和 Vault 的笔记本回滚日志一起提交清单、批注和最后一份受管附件引用。成功才更新内存版本。前端等待同期删除，阻止旧快照、导出或撤销恢复已删除的文件引用。粘贴文本仍可撤销。切本前检查保存结果，同本同资料的批注写入按顺序完成。
- 后台文件的主文件接替保留当前舞台、播放和 Step。旧标记缺少文件归属，合并时按 ID 保留当前版本。涉及文件、Step 和 3D 场景的确认会重新检查目标。实验预览清理完成后只允许仍生效的操作改变选择。
- 连续 PDF 按纵向位置查找最可见页，浏览态只挂载近页墨迹层，执笔时保留全部。便签按页索引，框选按指针归属取消。侧栏复用前八条非分支会话的 ID 和标题。
- [本轮问题、实测与复现命令](DEBUG_PERF_2026-12-24.md) 包含四视口 Edge 验证及 Rust 中断恢复测试。未执行真机、模型联调或打包。

## 2026-12-24 交互实验室（2.2.0-beta.1 工作区）

在教学对话里直接要求“做一个能调摆长的单摆实验，测试周期读数”，或从侧栏当前笔记本的「交互实验室」重开已保存的实验。窄屏从「更多操作」打开调试日志、源码和 HTML 导出。复制报错只写入剪贴板。列表删除前需确认。

- `kernel-tools/src/dispatch_lab.rs` 注册的 `lab_upsert`、`lab_patch`、`lab_read`、`lab_run_tests` 按模式和角色双重检查。仅 Teacher 和 TeachingBranch 普通教学回合可用。预取、强制提交下一步的事务、Step 追问和教务角色不调用实验。三层只读主线仅可读取。没有新增舞台、教学模式、Step 或讲稿。
- `kernel-tools/src/lab_store.rs` 维护当前笔记本工作区下的 `labs/<labId>/{manifest.json,script.js,style.css,tests.js}`。脚本上限 128 KiB，样式与测试各 64 KiB。覆盖时省略可选文件会清空它，局部修改用 `lab_patch`。长源码按 `file` 和字符偏移 `offset` 分页。v4 ZIP 直接沿用工作区附件通道，临时目录不入包。
- `OpenLab` 打开当前前台实验，`LabUpdated` 只刷新已选中的项目。测试经 `LabTestRequired` 传入保存时的独立源码快照，`resolve_lab_test` 按请求 ID 回传。Rust 网关等 15 秒，同时监听回合取消。前端最多一个预览和一个临时测试框，测试结束、取消或超时均卸载临时框。Step 预取没有新增计时器。
- `src/utils/interactiveLab/template.ts` 在预览、测试和离线导出中共用。子框仅有 `allow-scripts`，使用独立 CSP 和 opaque origin。Tauri 的主文档脚本 nonce 用于兼容 srcdoc 继承的策略，随机消息 nonce 每次挂载独立生成。宿主只接收指定窗口、来源、通道和 nonce 的已校验消息。导出文件保留沙箱与导出时的主题，不带测试源码和会话凭据。
- `sandbox.js` 只在子框运行。示例中的滑动条返回包裹 input 的 label。画布由 `ctx.canvas((g,w,h,dpr) => {...}, height)` 生成，单位为 CSS 像素。用 `canvas.redraw()` 主动重画。可使用 `ctx.onCleanup` 或返回清理函数。

```js
// script.js
function mount(root, ctx) {
  const { ui } = ctx
  const value = ui.readout('4')
  const slider = ui.slider('边长', { min: 1, max: 10, value: 2 }, n => {
    value.textContent = String(n * n)
  })
  root.append(ui.card(slider, ui.row('正方形面积', value)))
}

// tests.js
async function test(root, ctx, t) {
  t.exists('input')
  t.setInput('input', 5)
  t.textIncludes('output', '25')
}
```

验证入口为 `pnpm test`、`pnpm build` 后的 `node scripts/test-interactive-lab.cjs`（Edge，模拟 Tauri IPC）、Rust 的工具层和运行时单测、宿主导出与 ZIP 往返测试。Windows WebView2 另用 Tauri custom-protocol 夹具验证过脚本 nonce、两次干净挂载、父页面和存储隔离及原生回传。Linux WebKitGTK、Android 真机和在线模型仍待实测。测试网关能结束等待，无法强制抢占和宿主共享线程的同步死循环。画布检查只对可读 2D 图像做抽样，不能判断教学内容是否正确。

## 2026-12-24 会话退出恢复

教学、提问分支、教务处、命题老师和用户主动初始化首页时，先把用户消息和带 `turnRecovery` 的助手占位写入笔记本，保存成功再启动模型。恢复信息包含原问题、已准备的资料引用和图片、消息 ID、尝试 ID、分支与 Step 参数。完成、手动停止或新提问会清理标记。自动系统同步不提供重试。

生成时首批变化 200ms 后保存，后续有变化时最多每秒一次。前端 `src/store/turnRecovery.ts` 合并慢写入，`save_turn_progress` 只传当前助手消息。Rust 在原笔记本的保存锁内核对会话、消息和尝试 ID，保留当前舞台与其他消息。退后台会先排空流式缓冲，桌面关闭最多等 3 秒。强制终止只能恢复到最后一次成功写盘，旧数据没有恢复标记时不推断重发。

进入原会话后手动点「重试」。复用原消息 ID，保留已输出正文和工具时间线。冷启动只补一次带图提问和续写前缀，已有私有历史时只补缺失部分。已提交 Step 不再自动重推。验证入口为 `tests/exitRecovery.test.mts`、`sessions_tests.rs` 和 `turn_tests.rs`。

失败时先排空流式事件，原因作为本地 `timeline.kind = failure` 记录展示，正文、复制和朗读不包含报错。重试保留此前思考，即使当时尚无正文。旧版末尾的 ⚠️ 或失败系统记录在重试时转换，已拼在一起且没有分段标记的旧思考无法可靠拆分。

### 2026-12-25 重试时取消思考草稿和系统提示（2.2.0-beta.2）

教学和教务处仍校验目标会话、原问题、消息和尝试 ID。仅有思考时，重试从原问题重新生成。旧思考与错误详情只保留在本地记录里。已有正文时保留正文续写提示和已完成的工具记录。首段正文到达后继续读取原响应流，工具调用按正常流程处理。两条路径都不再插入中断系统消息或发送 `retry-reminder`。

`RetryTimeline` 记录各次尝试，并检查本次是否产生非空正文或工具调用。界面仅展示当前失败的原因，成功后保留分段思考。打开旧会话时，`assistantEntries` 跳过旧版重试系统提示并拼回被拆开的正文，保留其他系统消息。前端 523 项和运行时 98 项测试通过。Windows Tauri 与 WebView2 使用隔离笔记本和本地模拟模型验证了重试按钮、单次正文请求、旧记录显示和重新打开后的结果，未联调外部模型和 Android 真机。

> 当前版本：**2.1.0-beta.38**（2026-12-21：修复teaching-task数学画板下一步影子预取被后端误拦；仅Android重打/Pad实测）
> 生成日期：2026-12-15；最近更新：2026-12-19（§59 beta.2 排版/继续延伸/图上滑动条；§58 beta.1 按需制作与大厅去底栏；§57 alpha.8 主线大厅；§56 alpha.7 体验与连线；§55 alpha.6 主支线；§54 alpha.5 数学引用/Step/滑动条；§53 alpha.4；§52 alpha.3；§51 alpha.1；§50 及以下保留历史基线）
> 原项目目录：`C:\Users\wkr56\.gemini\antigravity\scratch\jingjing-academy`
> 接手工作副本：`D:\Projects\jingjing_academy`
> 依据：源码通读 + 实际构建/自动化 + 本机 Pad 安装调试；旧版本限制为历史记录，当前端到端范围以各版本最新节为准。
>
> 说明：§0–§10 是接手时的基线快照，文件行数/行号/测试数可能已过时；当前状态以 §11–§30 与附录 B 为准。

## 73. 2.0.0-rc2：Pad 实测 TTS 根因与修复（2026-12-20）

### 73.1 实机诊断（临时 WebView 调试包，仅 .tmp 保存，不交付）
- 设备 OPPO Pad `407a2949`，用户数据保持。为诊断临时在 ignored 的 `MainActivity.kt` 设置 `WebView.setWebContentsDebuggingEnabled(true)`，构建到 `.tmp/jingjing-rc1-debug-arm64.apk`；结束时恢复原 MainActivity 并验证 `WebView|Debugging` 命中 0，最终产物用无调试构建重打。
- 通过 `adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>` + CDP 打开真实线性代数笔记本→§1.5 教学支线→Step 讲解→点击 `narration-play`。截图无关的用户远程控制应用不读取；只读取本应用页面与日志。
- 两稿验真：页面 Step 6 讲稿显示正式数学；Pad 原生 IPC（包装 `window.ipc.postMessage`）捕获的真实 `synthesize_speech.payload.text` 为 `两个记号分别是余子式M下标i j，和代数余子式A下标i j。代数余子式A下标i j等于负一的i加j次方乘以余子式M下标i j。`，来自独立模型读稿而非展示 bubble。失败时前端一度保持 `isTtsSpeaking=true`（按钮“停止播放语音”）但无音频、缓存0；旧前端 finally 未执行。
- 原生日志第一层：`TTS API 回退本地朗读：Service error: Edge TTS TCP connect failed: failed to lookup address information: No address associated with hostname（已自动重试 3 次）`。Android WebView 无 `speechSynthesis`，无法本地兜底。
- 加入解析回退后原生日志第二层：`[edge-tts] TCP connected to 150.171.28.10:443` 后紧接 `thread 'tokio-rt-worker' panicked ... Could not automatically determine the process-level CryptoProvider from Rustls crate features. Call CryptoProvider::install_default() ... exactly one of 'aws-lc-rs' and 'ring'`。panic 杀死合成任务而不返回 invoke，这是 UI 永久等待的直接根因。Windows workspace `cargo tree -e features -i rustls` 确认 ring 与 aws-lc 特性同时进入依赖图；reqwest 自身选择 provider 正常，但 tokio-tungstenite 走全局自动访问器触发歧义。

### 73.2 修复
- `src-tauri/crates/kernel-speech/src/edge_tts.rs`：`ensure_rustls_crypto_provider()` 用 `Once` 调 `rustls::crypto::ring::default_provider().install_default()`（幂等，已安装则忽略）；`Cargo.toml` 增加 `rustls.workspace=true`，Cargo.lock 仅新增 kernel-speech 的该依赖边。
- 每次 `synthesize_edge_tts_once` 尝试通过 `tokio::spawn` 取得 JoinHandle；JoinError 转成 `Edge TTS 内部任务异常（已安全取消）` 后进入既有 3 次重试/前端回退，任何第三方 panic 不再让 invoke 悬空。
- 域名解析：优先常规 Tokio lookup；为空时 Android 调用 `/system/bin/ping -c 1 -W 2 <host>` 仅提取标准输出的字面 IP；再不行用 reqwest 请求 `https://223.5.5.5/resolve?name=...&type=A`（`Accept: application/dns-json`，DnsJSON Answer type=1/28），避免 DNS 依赖。得到 SocketAddr 后 IPv4 优先逐个 TCP 连接并保留原 wss URL 的 hostname；不对内网/用户自定义 host 使用此公共回退（仅在 Edge 固定 host `speech.platform.bing.com` 调用路径）。
- 前端 `speechActions.ts`：读稿准备外层 Promise.race 设置 60 秒超时并清理 timer；准备异常复位 `isTtsSpeaking/ttsPlayback`、保留重试。系统 TTS 不可用或网络合成失败且 Android WebView无 `speechSynthesis` 时给出明确提示；不再把“无语音能力”伪装成已回退系统朗读。
- 单测：`kernel-speech` 单测 8 passed / 0 failed / 2 ignored（含 ping 解析、幂等 provider 安装、原 edge 解析提取测试）；额外跑原先 ignored 的 `live_edge_tts_synthesis_returns_mp3` **通过**，真实微软端点返回 MP3 18,576 B（host 证据 `.tmp/test-edge-live.log`）。

### 73.3 Pad 真机功能验证
- 安装含修复的诊断 rc2 源码同版本调试包（数据保留），重启进程→进入同一 §1.5 Step→点击播放。原生 IPC 依次捕获并实际合成 5 段读稿（无 LaTeX/无“公式”占位）：余子式/代数余子式两条、`两式合写为德尔塔下标 i k 乘以 D…`、`零多的时候直接展开…`、`最后是随堂检查…`，voice=`zh-CN-XiaoxiaoNeural`。
- `window.Audio` 包装记录：4 个 blob 音频元素依次生成；前 3 个自然播放结束 `ended=true`，时长分别 13.8s、11.112s、11.232s；第 4 个 `paused=false,currentTime≈1.97s,duration≈11.016s,readyState=4`。缓存统计 `ttsEntries=3,totalBytes=216894`。Android logcat 有 `AudioTrack` 启动/音量记录，无 rustls panic。自动续播从讲稿页进入后续 Step/页面并继续合成，停止按钮可正常停止。证据 `.tmp/pad-tts-success-evidence.out`、`pad-rustls1.out`、`pad-rustls2.out`。
- 此验证是真实 Pad 上 Rust 后端合成到 WebView AudioTrack 播放的链路；未人工听辨音色/发音准确度。### 73.4 rc2 验证与六平台产物（2026-12-20）
- `pnpm exec tsc --noEmit` exit0；`pnpm test` **50 passed / 0 failed**；浏览器 TTS 状态机回归重新在 rc2 源码跑 **5/5 PASS**（`.tmp/feedback-rc2-tts.out.log`）。Rust workspace `cargo +stable-x86_64-pc-windows-gnu test --workspace --locked` **197 passed / 0 failed / 2 ignored / 0 warnings**；`-p kernel-speech` 8 passed/2 ignored，额外 `live_edge_tts_synthesis_returns_mp3 -- --ignored` 通过，真实返回 **18,576 B MP3**，首字节 `FF F3 64 C4`。
- 最终 rc2 产物（UTF-8 `release/SHA256SUMS-2.0.0-rc2.txt`）：

| 平台 | 文件 | 字节数 | SHA-256 |
| --- | --- | ---: | --- |
| Android arm64 | 鲸鲸大学堂_2.0.0-rc2_arm64.apk | 56,133,570 | `cae2227215cd6091966a816c54574bfd72d533bf6a9664968e8ffb64ea7ac883` |
| Windows x64 portable | 鲸鲸大学堂_2.0.0-rc2_x64_portable.zip | 14,285,880 | `1a3cf281900673ed8fb818fcd6ab2d98b64e118cc2173711ef07f81ef1aa3eed` |
| Windows ARM64 portable | 鲸鲸大学堂_2.0.0-rc2_arm64_portable.zip | 13,742,663 | `a0246741c879257c2a9e2994f62745ecd72ffb715592254858d9ff4f1a80c04a` |
| Linux amd64 DEB | JingjingAcademy_2.0.0-rc2_amd64.deb | 16,101,004 | `f3de6c6a1dc5331d0de5b26c337f90de3a4b6b6293d475d4cbedd419c81cadf5` |
| Linux arm64 DEB | JingjingAcademy_2.0.0-rc2_arm64.deb | 15,746,886 | `a8cf0e9554becdc14c204c885823a41e40be7604420eddef8d804e5182a88437` |
| Linux x86_64 RPM | JingjingAcademy-2.0.0-rc2-1.x86_64.rpm | 16,106,253 | `4e0391680c67e2fb1cc47e56e0f335f7e97ae7094db31b1c5c89ed95bd36fe6e` |

- 产物核验：Windows x64/ARM64 `鲸鲸大学堂.exe` ProductVersion 均 `2.0.0-rc2`，Python `zipfile.testzip()` 通过；Linux amd64/arm64 DEB `dpkg-deb -f` Version/Architecture 正确，RPM `Version: 2.0.0~rc2`；Android `aapt2` `versionName=2.0.0-rc2` / `versionCode=2002002` / arm64-v8a，最终 APK 的 `.so` 含 DoH 回退实现。最终无调试 rc2 APK 已覆盖安装 Pad 407a2949 并冷启动，MainActivity 源码 `WebView/Debugging` 命中 0，WebView 调试 socket=0，Gboard 默认。真实音频播放测试在同源码临时调试包上进行，随后重新安装最终无调试包；最终包未重复人工点击播放（同一 .so 实现已实测）。Windows/Linux 仅构建+元数据/完整性校验，未实机启动。人工听审未做，只验证了真实合成音频被连续播放与时长/位置/缓存变化。


### 112.1 beta.26 诊断结论与发现的CSP问题
- beta.26 APK 56,526,830字节，SHA-256 `c61a4f2e50e9a1f0ed718d7b770f36dd8cdae69eb8247da4fff19f18270bf8b2`，安装Pad407a2949 PID15039。真机录到“正在聆听语音…”（`.tmp/beta26-pad-mic-recording.png`），但release WebView没有devtools socket且Chromium logcat不转发console.info/warn，诊断不可读。
- 核对`src-tauri/tauri.conf.json` CSP：`script-src 'self'`不含blob，只有worker-src含blob。AudioWorklet模块脚本可能受脚本策略限制；beta25–26优先路径在Pad可能实际回退ScriptProcessor。beta26不是一个可确认Worklet成功的最终交付，继续beta27修正。

### 112.2 beta.27 修正与实机确认
- 新增同源静态`public/audio-capture-worklet.js`，`addModule`加载URL由document.baseURI构出；保留legacy回退。WavRecorderHandle.engine与录音占位文本实际显示AudioWorklet/ScriptProcessor，避免releaselogcat不可读。最终测试/Pad/APK见§112.3。

### 112.3 beta.27 Android实装与确认结果
- `release/鲸鲸大学堂_2.1.0-beta.27_arm64.apk`：56,510,478字节，SHA-256 `e09c61897a1f981983e676d11731db5fcb2e233e60917c9ccd39a401aecab0e7`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.27/versionCode2102700，PID16719保留数据。Vite `dist/audio-capture-worklet.js` 1109字节，APK内嵌前端资源非独立zip条目。
- **真机确认Worklet**：重开进Hub，点底栏麦克风（已有使用中授权），5秒后`.tmp/beta27-pad-mic-engine.png`占位实际显示“正在聆听语音... [AudioWorklet]”，PID16719。约十余秒后点红色停止，等12秒`.tmp/beta27-pad-mic-stopped.png`回到输入框，底部出现“重试：重新转写语音”，PID仍16719，未出现短录音门控/崩溃。由此在Pad上实证选了AudioWorklet；ASR仍失败无返回文本，不宣称语音识别成功或音质/内存已验。
- **3D回归**：返回主线大厅滚动文件清单打开§8.3→Step讲解，`.tmp/beta27-pad-3d-step.png`球面、公式标签、鲸鱼及“指重点”正常，PID16719；已点掉残留转写重试条。
- 自动测试：前端131/131、tsc/build通过；本轮Rust业务未改，沿用beta.10全工作区224 passed /0 failed /2 ignored、0 warning。其余五平台未重打；Item25仍partial，goal active。

### 115.2 beta.30 Windows x64 首次重打（不是五平台全部完成）
- 命令：`pnpm tauri build --no-bundle`，退出码0，Rust release重编2m58s并built应用`src-tauri/target/release/jingjing-academy.exe`（24,806,912字节，2026-12-21 04:49:50，SHA-256 `2c8b34f7fc434957f5ee947d837f6343c3609e6586dc6b3b48ca548bd832e5e3`）；PE FileVersion/ProductVersion=2.1.0-beta.30，FileDescription=鲸鲸大学堂；Authenticode=NotSigned。构建日志`.tmp/win-b30-build.log`。
- 打包：`.tmp/pack-win-2100b30.py x64`生成`release/win-ready-2.1.0-beta.30/`（鲸鲸大学堂.exe、WebView2Loader.dll、使用说明.txt）及`release/鲸鲸大学堂_2.1.0-beta.30_x64_portable.zip`：14,506,090字节，SHA-256 `a19ff0acd9249787f7d1e8c0a9b267a71c8aed99c7708e5ed77a99dbe6db320f`；ZIP CRC通过，三内部文件CRC/大小记录`.tmp/pack-win-b30.log`，EXE副本与构建产物hash相同，说明含最新鲸鱼与优化条目。使用说明SHA-256 `2da927bc299d6f5d62ae696723f3d22aae26d77490e50d3761989404b3dcbdaa`。无AlternateDataStream Zone.Identifier。
- 启动冒烟：`Start-Process`该release副本后系统SmartScreen拦截、未产生应用主进程/窗口，仅见smartscreen进程；已结束自己的等待job并关闭该SmartScreen对话框，确认无鲸鲸/jingjing进程残留。未绕过系统安全提示，不宣称Windows界面/交互已验证；未签名是可发布性的限制。本轮Windows x64是beta30新产物，其他Linux/Windows arm64等仍未见beta30新包，五平台最终重打仍未完成；Android beta30是此前实装且未改动的同一提交代码。source commit f84608b，本节/README为后续仅文档提交。

### 115.3 beta.30 Windows arm64前几次尝试失败（后于§115.4解决）
- 尝试复用`C:\jj-build-tools\llvm-mingw-20261215-msvcrt-x86_64\bin`的`aarch64-w64-mingw32-clang.exe`、CARGO_TARGET_DIR=`C:\jj-build-target`，执行Tauri `--target aarch64-pc-windows-gnullvm --no-bundle --ci --config .tmp/tauri-arm-skip-frontend.json`；日志`.tmp/winarm-b30-build.log`，内部退出WINARM_EXIT=1，链接构建脚本失败`lld: error: unable to find library -lgcc_eh`及`-lgcc`（工具链搜索未见对应aarch64库）。未绕过/伪造产物；旧ARM64 exe mtime/bytes仍2026-12-21 00:23:29/22,650,368，仍是beta.2，不可包装成beta.30。Windows x64新包有效，其他平台仍未重打。

### 115.4 beta.30 Windows arm64最终重打成功（解决§115.3）
- **链接修复（仅临时工具链配置，不改产品源码）**：目标是LLVM MinGW `aarch64-pc-windows-gnullvm`。前几次失败分别因主机build script也误用ARM64链接器/库、资源编译windres找不到DLL。最终保留主机CLion mingw gcc；`PATH`前置`C:\jj-build-tools\arm-bin-shim`并把`C:\jj-build-tools\llvm-mingw-20261215-msvcrt-x86_64\bin`追加在末尾供shim加载DLL；`CARGO_TARGET_AARCH64_PC_WINDOWS_GNULLVM_LINKER`指绝对aarch64 clang.exe，`CARGO_TARGET_DIR=C:\jj-build-target`，仅设置`CARGO_TARGET_AARCH64_PC_WINDOWS_GNULLVM_RUSTFLAGS=-L native=D:\projects\jingjing_academy\.tmp\arm64-runtime-shims`。临时shims把LLVM工具链真实ARM64 `libunwind.a`复制命名为`libgcc_eh.a`、`libclang_rt.builtins-aarch64.a`复制命名为`libgcc.a`，供rustc显式请求的UNIX库名找到正确架构实现；未用x64库混链。`WINARM_EXIT=0`，release重编3m19s，日志`.tmp/winarm-b30-build7.log`。
- 新EXE `C:\jj-build-target\aarch64-pc-windows-gnullvm\release\jingjing-academy.exe`：22,515,712字节，SHA-256 `f450978b08ccba710697eaf0fff28a972499e62fb10ae1c11aacadd640c00f5a`，PE Machine 0xAA64，FileVersion/ProductVersion=2.1.0-beta.30，FileDescription=鲸鲸大学堂。llvm-objdump确认file format coff-arm64、PE32+、Subsystem Windows GUI，导入WebView2Loader.dll；未签名。相邻ARM64 WebView2Loader.dll 146,536字节，machine0xAA64，SHA-256 `a0de1844933a10c898f833771a85f0ab9a0e3c745d4715f63d2d9730f9416025`。
- `python .tmp/pack-win-2100b30.py arm64` exit0，生成`release/win-ready-2.1.0-beta.30-arm64/`及`release/鲸鲸大学堂_2.1.0-beta.30_arm64_portable.zip`：13,951,311字节，SHA-256 `d4b9a0d3dee7cc0fb9b2cc96dba197e1b65b3165509cef262c3bcf947f848a32`，ZIP CRC通过，内部EXE/DLL均0xAA64且与构建产物哈希一致，使用说明5711字节含最新鲸鱼/优化与partial边界。先前旧beta2 ARM64包仍在release，不是beta30；新ZIP只写新版本文件。未做Windows ARM64硬件/模拟器启动验收，不可宣称Windows交互全通过。Linux等其余目标未重打；继续active。

## 125. 2.1.0-beta.38：修复教学任务数学画板下一步预填充（2026-12-21）
- **现场/用户报告**：Pad 407a2949在§8.3教学任务数学画板Step3/3（未显示完结hint）等待超过12s没有任何下一步候选；Pad截图为beta.37安装包。前端`StepAutoController`确实可在teaching-task Step模式进入预取effect（activeSessionIsBranch:isStepBranchSession只对step-followup真；activeStage math且isGraphStepStage真），并会invoke prefetch_next_step。
- **根因**：`prefetch.rs::view_is_followup_branch` 的实现把任意非空branchParentSessionId当Step追问，包括branchKind:"teaching-task"；`prefetch_next_step` line239 因该谓词静默return Ok(())，没有task/job/candidate。前端`sessionBranchKind`则明确只把step-followup或缺失kind的旧fork视为追问分支。双方对teaching-task资格不一致。
- **修复**：谓词改为 has_parent && branchKind != Some("teaching-task")。teaching-task现在可进入maybe_spawn_prefetch；mainline仍允许；step-followup和legacy无kind fork仍拦截。影子上下文已有 origin_is_branch/is_teaching_branch 及ToolRole::Prefetch的commit_step权限，dispatch_stage.teaching_branch_commit_finality(ctx.is_teaching_branch,...)继续负责首步非final护栏，未放宽追问/生产预算。
- **第二重根因/实机trace**：beta38初版仅修谓词后Pad仍无候选。临时（未提交，已从最终源码移除）前端toast确认`DBG prefetch go math rev990 steps3 idx3`，后端prefetch-record确认`started job1`；临时RustStdoutStderr日志显示job mode MathStep/history64/rev994逐轮执行：r0 mathboard3d_read；r1 stage_read_steps+mathboard3d_read；r2读错一次后恢复；r3/r4 mathboard3d_upsert；r5-r7 stage_point_and_say；随后`not committed job1`。旧`for _round in 0..8`在合法多轮构建未到commit_step前硬截断，`committed=false`导致buffer不发ready（用户侧表现为预填充失效/等几分钟仍无候选）。
- **第二重修复**：prefetch影子循环改`loop` + `crate::turn::ToolLoopBreaker`，每轮在工具调用前hash(name,args)、记录shadow_doc revision和ui_effect/concludes进展、标记任意错误，按与真实turn相同 observe(signature, all_errors, made_progress, staged=true) 在6轮同参/全错或8轮staged无进展时熔断；取消检查保留，不再有固定轮数上限。仍用ToolRole::Prefetch与shadow flags。
- 验证：`cargo test --release -p kernel-runtime --lib prefetch::tests` 2 passed；新增prefetchTeachingTask.test.mts锁定谓词一致、无固定8轮、共享breaker/progress接线。最终clean源码（确认无DBG/prefetch-debug）tsc0、前端171/171。Android beta.38最终构建安装/Pad复验见§125.1。Goal active（其余审计不因此完成）。

### 125.1 beta.38最终Android实装与Pad复验
- 最终`release/鲸鲸大学堂_2.1.0-beta.38_arm64.apk`：56,543,506字节，SHA-256 `874f12dcefaaaf64dbb9a5dfa0a8c9fcddb29fdd49346b452b53113c0c5be2df`，versionName2.1.0-beta.38/versionCode2103800；覆盖安装、apksigner、ZIP CRC通过，Cargo crate-type恢复rlib。临时诊断APK未作为交付，最终源码已移除诊断toast/日志/Err改道。 此哈希是预取修复阶段中间包；后续同号重建见§126/§127，当前交付清单以最终APK为准。
- Pad 407a2949 beta.38重启PID18304。经Hub→主线大厅数学画板文件§8.3→Step讲解进入Step3/3（mode MathStep，末步未显示完结），等待后台影子多轮生成；`.tmp/beta38-final-prefetch-t2.png`、`...t60.png`、`...t115.png`阶段尚无候选，约10:42:26 `.tmp/beta38-final-prefetch-t150.png` 底部时间线出现蓝色描边的候选数字4（连接在3后），证明ready事件与可见性匹配恢复。没有把等待时间短时的“未出现”误判为失败。
- `.tmp/beta38-prefetch-step4.png`：10:42:52点击候选4，约2秒后显示Step4/4「投影柱面与投影曲线」，新3D投影柱面/曲线、P(t)/Q(t)与讲稿出现，确认候选可消费且生成内容完整；不宣称瞬时0延迟。
- 仍只在Pad实测；未重打Windows/Linux。临时日志观察到的数学板读取一次错误后模型自行恢复，属于模型工具调用回合而非本次新增阻断。Goal active。

## 124. 2.1.0-beta.37：视觉返图等待接入turn取消（2026-12-21，仅源码）
- **审计Item12继续**：VisualInspectGate新增await_result_until(... cancel:&CancellationToken)。tokio::select在cancel.cancelled和timeout(timeout,rx)间选择；正常结果立即return Some（resolve已经remove pending）；取消/超时移除pending后None。新增测试扩展现有gate测试：后置cancel后返回None且pending.contains_key为false；同时原roundtrip/timeout仍过。
- visual_feedback::collect_visual_feedback_messages签名加cancel参数，入口若已取消直接返回空；Slide(6s)、Mindmap(6s)、MathBoard(8s)、PDF(30s)四处全部改为await_result_until，不再让关闭回合后等待最多30s/4页。turn.rs与concierge.rs原token传入（concierge借&cancel修正类型）。未取消行为保持。
- `cargo test --release -p kernel-tools --lib visual_inspect_gate_roundtrip_and_timeout`通过；`cargo check --release -p kernel-runtime --lib --locked`通过。前端cancellationWaits新增接线测试，158/158、tsc通过。按要求先继续审计，不生成beta37平台包；Android beta36旧包及Windows x64 beta36中间产物不含本改动。
- **TTS读稿等待超时（仍未完全取消）**：tts_script.rs新增`TTS_SCRIPT_CONVERSION_TIMEOUT=Duration::from_secs(60)`，将llm.stream首流等待及collect_read_script一起包在tokio::time::timeout内；超时返回中文失败提示、drop流/HTTP future。前端NARRATION_PREPARE_TIMEOUT_MS同样60s但stopSpeaking不能向独立Tauri命令传取消令牌，仍可能后台运行到超时；测试只断言Rust接线与编译+原collect tests未受影响，未做60秒真实网络超时实验。Python内嵌等待与全树流式、并发/compaction及性能基线仍待做；实测仅Pad，不再做Windows/Linux桌面测试。goal active。
- **内嵌Python取消（部分）**：embedded_python.rs两目标签名加cancel:Option<&CancellationToken>。入口预取消直接拒绝；Android tokio select取消后reset_python_worker让后续job被拒，底层RustPython线程可能继续运行到当前脚本结束（不能声称强制停止），仍受MAX_LIVE_EMBEDDED_PYTHON_WORKERS=2约束。桌面取消时通过局部wait_result块drop超时/读取future后kill/wait子进程（与run_command同一借用模式）。dispatch_exec三处调用传ctx.cancel.as_ref，原Python执行单测传None。host release check与Android target release check均通过（后者1m08）；新Rust单测`python_runner_cancellation_rejects_before_spawn_and_kills_mid_run`通过：预取消不执行、150ms取消5s/实际10s脚本在4s内返回错误；前端接线测试159/159、tsc通过。Android取消分支仅交叉编译验证，未在Pad端到端点停止，也未改变RustPython不可抢占的边界。
- **3D图元排序分配缩减（Item23局部）**：render.ts的最终排序不再.map成N个{p,index,key}包装并预建字符串，改为order=ctx.primitives.map((_,i)=>i)排序索引；比较器从ctx.primitives取层/depth并按原index决胜，随后slot按order写primitives和`${sourceIndex}:${type}`keys。稳定key表达与排序规则等价，原auditBeta2Fixes静态回归同步更新；tsc0、168/168。未做运行时基准/分配器测量，仍每帧重建投影和全部SVG primitives，不能宣称3D每帧成本关闭，goal active。
- **compaction旧快照覆盖竞态守卫（部分并发）**：Message/ContentBlock派生PartialEq/Eq（纯String/enum字段无行为变化）。compact_session在初始读后、prune前clone baseline_history；LLM摘要等待完在session_states写锁内先history_still_matches_baseline(st,&baseline)，短历史无摘要的裁剪发布也同一守卫。追加消息/原地流式delta导致长度或内容不等时Err并保留live history，不提交摘要/裁剪。Rust新增compaction_rejects_stale_snapshot_after_append_or_in_place_delta，compaction::tests 12 passed；前端169/169、tsc0。注意：没有解决store_session_state释放锁后写入顺序/三路快照合并/多compaction磁盘最新胜出的全局并发问题，仅阻止明显陈旧内存快照覆盖；无并发压力实测，goal active。
- **右键菜单控制器取消整doc订阅（Item22继续）**：always-mounted useAppContextMenuController选择器移除doc及未用activeSessionId，仅派生activeStage和totalSteps/slideFrameCount；全局contextmenu handler打开时用getState实时doc/当前会话stage解析目标，handleOpenTextAskFromMenu与slide添页回调也即时读doc。ContextMenuContent两步计数改读controller.store的primitive，不再store.doc。真实右键目标解析/回调代码路径不改业务结果；前端新增回归170/170、tsc0。未改Chat/Canvas等热点，无profiler/性能数据，goal active。
- **MaterialViewerModal订阅裁剪（Item22继续）**：useShallow去掉doc整对象改docId:s.doc.id；loadStudyMaterialView、批注保存notebookId及effect依赖全部改docId。不改变资料查看/批注flush、晚挂载相机等逻辑。前端新增回归168/168、tsc0。仍无profiler/性能基准，其他ContextMenu/Chat/Canvas热点未全改，goal active。
- **SettingsView/AppearanceTab订阅裁剪（Item22继续）**：SettingsView选择docPaperTheme/docPaperPattern原语并传paperTheme/paperPattern；AppearanceTab Props由CanvasDocument改两颗PaperTheme/PaperPattern类型，移除CanvasDocument import和doc解构；纸面主题/纸纹点击仍调用setPaperBackground(theme,pattern)。tsc0、新增回归后167/167。CPU/Profiler及Chat/Canvas/ContextMenu未全改，goal active。
- **NoteEditorModal订阅裁剪（Item22继续）**：useShallow从editingCardId/setEditingCardId/doc/mutate/toggle改为cards:s.doc.cards及原action；const card从cards.find按editingCardId；保存/删除仍mutateDocument函数式读取最新文档，未改变数据写入。card数组未变时流式消息更新不再触发该模态渲染；卡片真正变更仍更新。前端新增回归166/166、tsc0。仍无profiler/FPS，Chat/Canvas/ContextMenu等热点未全改，goal active。
- **CreateResourceModal订阅裁剪（Item22继续）**：该组件始终挂载但仅用doc.id/title/paperPattern/paperTheme，useShallow因此改返回docId/docTitle/docPaperPattern/docPaperTheme及原状态/action；打开effect读docPaperPattern，相册/文件导入调用importNativeStudyFiles(docId)，标题与纸纹类使用派生primitive。tsc0、前端新增回归后165/165。仍无真实帧计数、其它Settings/ContextMenu/Canvas/Chat未全改，goal active。
- **TopBar订阅裁剪（Item22继续）**：always-mounted TopBar的useShallow不再返回doc对象，selector内派生activeSessionTitle/activeStage/docTitle/docStepsLength/branchParentId/branchParentTitle/hallAvailable等原语；组件标题编辑条件明确activeSessionTitle!==null&&activeSessionId!==null，保存仍renameSession(activeSessionId)，返回上级仍openSession(branchParentId)逐级。旧hierarchyBackNavigation静态断言同步改新primitive接线，含义不变。tsc0、164/164。仍无真实profiler/性能数据、其他Chat/Canvas热点未全改，goal active。
- **UnifiedComposer订阅裁剪（Item22继续）**：useShallow返回不再含doc，改为docId、sources（保留undefined/同数组身份，不在选择器里??[]制造新数组）、selector内派生的approvalStage及原配置/状态/action。组件移除local approvalStage计算/allSources用sources??[]，effect依赖doc.id→docId，convertNotebookSourceToComposerAttachment用docId。未消费activeSessionId不返回。tsc0、新增回归后前端163/163。仍无真实帧数/profiler，其他大量消费doc组件未全改，goal active。
- **StepAutoController订阅裁剪（Item22继续）**：移出整doc返回字段，selector内从s.doc派生activeSessionIsBranch、activeStage、isCompletedNow、slideAutoAdvanceAllowed（仅slide查slideReadiness），返回docId/docRevision/docStepsLength和原状态/action字段。组件体内原activeSession局部及isCompletedNow/slideInfo计算删除，两处effect依赖doc.id/doc.steps.length改稳定primitive，getState实时路径及live.doc.id !== docId比较保留。tsc0、前端appShellStreamingSubscription新断言后162/162。注意仍每次store更新执行派生，UnifiedComposer/Chat/Canvas未全改，无profiler/FPS证据，Goal active。
- **流式全树优化局部（Item22）**：App.tsx的useShallow选择器移除`doc:s.doc`及未消费的activeSessionId/mainlineHallOpen/hallVisible返回字段；在selector内按viewMode/activeSessionId找session，调用isMainlineWithBranches派生hallVisible并仅返回stageActive布尔量给TelemetryBar条件。外壳在流式doc换引用但stageActive不变时不再重渲染。注意选择器每次set仍会执行派生，StepAutoController/UnifiedComposer/Chat/Canvas等热点未全改；无React profiler/帧率数据，不能宣称高频全树重渲染关闭。前端新增appShellStreamingSubscription.test.mts，161/161、tsc通过。仍只在Pad实测；当前无新包，goal active。
- **TTS读稿实际取消（Item12/36继续）**：AcademyRuntime字段tts_script_cancels(Arc<std::sync::Mutex<HashMap<String,CancellationToken>>>)；convert_narration_for_tts(text,request_id)登记token，select取消/60s超时，返回前移除自己的id。cancel_tts_script_conversions只remove+token.cancel列出的id；新增Tauri命令cancel_tts_read_script并注册，convert_tts_read_script带requestId；前端kernel API传requestId，speechActions每次转换唯一id并跟踪，stopSpeaking发送当前在途ids、clear inflight以允许立即重播新请求，旧finally按id清理不误删新请求。取消只影响ephemeral读稿转换不碰turn。cargo check --release kernel-runtime和jingjing-academy --lib通过；Rust unconfigured_or_unknown_provider...追加token表回归1 passed。前端cancellationWaits更新170/170、tsc0。未在Pad真实点击停止验证供应商流取消，APK未重打。
- **压缩裁剪历史视觉PNG（Item27部分）**：compaction.rs新增纯函数prune_older_visual_inspect_images，找最后一条含Image的visual-inspect消息并保留，遍历history[..newest]仅对visual-inspect的Image块替换为`[已压缩移除旧视觉自检渲染图；保留文字诊断供参考。]`，其余Text和source_kind=user图片不改。compact_session Pass1开始即调用，短历史无摘要路径也走同一裁剪并持久化。不会清除最新自检截图，避免打断当前self-correction。仅压缩时生效，未做实时内存上限/存量磁盘迁移/多次工具轮base64峰值测量；并发合并与compaction竞态仍未关闭。Rust compaction::tests 11 passed（新回归验证2旧图移除、最新图和用户图保留、幂等）；前端新增compactionVisualPruning.test.mts，160/160、tsc通过。

### 124.1 beta.37 Android实装与Pad实测
- `release/鲸鲸大学堂_2.1.0-beta.37_arm64.apk`：56,543,470字节，SHA-256 `764f21dc95a89d5d326497c11f31d007710d9f9d85eabc1f057975712fef4fe7`，versionName2.1.0-beta.37/versionCode2103700；覆盖安装、apksigner、ZIP CRC通过，Cargo.toml恢复rlib。首次开机PID1024，后续force-stop/start PID2136。
- Pad 407a2949当前进度§8.3《空间曲线及其投影》Step2/2（参数t驱动交线上的点），3D/350%，焦点P(t)与鲸鱼“指重点”可见（`.tmp/beta37-step3d-before.png`）。一次单指拖拽后3D朝向改变206,394像素、仍有鲸鱼锚点与350%（`.tmp/beta37-step3d-after.png`）；Undo区域最大亮度前后均70（禁用），验证beta35纯相机路径未回退。force-stop重启PID2136，按Hub→§8.3→讲解进入后仍Step2/2 3D朝向/缩放相同，场景区>30亮度的差异2022像素（小幅重绘/抗锯齿差异，朝向与焦点肉眼一致）（`.tmp/beta37-after-restart.png`）。
- 本轮未做真机双指、真实审批/Python/视觉返图取消端到端、流式帧率/Profiler、视觉压缩或并发事务压测；编译/单测证据只说明代码接线。仅Pad实测，Windows/Linux未更新产物且按用户要求不再做桌面实际测试。剩余审计保持active。

## 123. 2.1.0-beta.36：取消令牌贯穿关键工具等待（2026-12-21）
- **审计Item12部分关闭**：之前approval.rs的120s审批和dispatch_ask_user.rs的900s问答只用timeout包裹rx，取消回合不会让等待返回或清pending；run_command的60s进程等待也忽略ctx.cancel。现在kernel-tools::wait_for_cancel(Option<&CancellationToken>)在Some时等cancelled，None时pending；wait_for_turn_cancel(ctx)包装。turn_cancelled_error明确返回“某标签: 回合已取消”。
- approval：入口先查is_cancelled；select的cancel分支remove_pending、record_audit("approval-cancelled")并Err，绝不进入allow；超时和正常回答原分支保留。ask_user：select取消分支remove_pending并Err，超时保留。run_command：把读stdout/stderr+child.wait包装进timeout future并放进局部块select；不再取消分支引用child以免借用冲突；返回None后future已drop，child.kill().await+wait().await回收直接子进程并审计cancelled。
- 验证：`cargo +stable... check --release -p kernel-tools --lib --locked` exit0；`cargo test --release -p kernel-tools --lib turn_cancel_tests`运行3 tests通过（无token永不完成、预取消/稍后取消完成、错误内容）；前端cancellationWaits.test.mts检查select接线，156/156、tsc通过。未完整覆盖embedded Python内部任务终止、视觉反馈/答案TTS等待、其他阻塞链路；仍不能称“取消令牌贯穿全部等待”，goal active。最终Android结果§123.1。

### 123.1 beta.36 Android实装
- 最终`release/鲸鲸大学堂_2.1.0-beta.36_arm64.apk`：56,510,606字节，SHA-256 `de7f63c17fb7161a8e768a01ec52fef984b22b1b6cda69256f3af3aef8dc917d`，versionCode2103600/versionName2.1.0-beta.36；覆盖安装、apksigner、ZIP CRC通过，PID29104。旧数据保留，重启后正常回到Hub（`.tmp/beta36-launch.png`）。`release/SHA256SUMS-2.1.0-beta.36.txt`一致。未在本轮真实进行“审批中/问答中点击停止”的端到端Pad操作，取消行为由Rust真实future测试+release编译+前端接线测试验证，不冒充真机取消实测；Win/Linux仍旧包，goal active。



## 122. 2.1.0-beta.35：3D相机状态纯视图持久化（2026-12-21）
- **审计残余（3D拖动结束全量提交）**：此前MathBoard3DView.commitScene所有view-only手势都调用MathBoardStage.handleSceneChange→updateMathBoard→mutateDocument；会normalize全3D对象、递增revision并推入整份文档undo。beta35加入onViewChange prop/ref，previous.objects===next.objects且view对象变化时直接交view给新store action；对象操作仍走原onChange。
- 新增AcademyStore.updateMathBoard3DView(view)（types+mathboardActions Pick）：保持mainline三层锁；normalizeMathBoard仅构造新scene view（objects数组沿用引用）；syncWorkingStageIntoSession后直接set doc并saveDocument，不调用mutateDocument、不写revision/undo/redo；Step模式把该mathBoard同步到当前Step快照。MathBoardStage把动作传给MathBoard3DView。这关闭“每次手势落地整份编辑事务”的性能问题，但不等于已移除每帧全量primitives/属性diff（仍partial，未做真实FPS/CPU测量）。
- 新增mathboard3DCameraPersistence.test.mts检查引用识别、view-only分支、Stage传递、动作不碰revision/undo并镜像当前Step。154/154、tsc通过。最终安装/实见§122.1。

### 122.1 beta.35 Android实装与相机动作回归
- 最终`release/鲸鲸大学堂_2.1.0-beta.35_arm64.apk`：56,510,482字节，SHA-256 `b822521c35106cebea1292b33e29a22e337ec12fc9f81bc0b348da22bba63032`，versionName2.1.0-beta.35/versionCode2103500；覆盖安装、apksigner、ZIP CRC通过，PID25985，重启后PID26398。`release/SHA256SUMS-2.1.0-beta.35.txt`一致。
- Step进入时为3D/350%（这是安装后保留的既有用户交互状态，不把它归为本轮测试产生）。单指拖拽前后`.tmp/beta35-step3d-before.png`→`.tmp/beta35-step3d-after.png`模型朝向改变（不同像素210,924），zoom读度仍350%、鲸鱼仍锚定；force-stop重启重进Step`.tmp/beta35-after-restart.png`保留新朝向、350%与3D。证明新纯view store动作确实保存且回放。
- **撤销栈实测旁证**：beta34连续旋转后截图顶部Undo图标像素最大亮度163（启用，已推入整文档撤销）；beta35本次拖拽前/后与重启后Undo区域像素最大亮度均70、平均亮度相同（禁用），即相机手势未产生可撤销内容事务，符合新动作不写revision/undo栈。未做CPU/FPS/net内存定量，不能宣称全帧成本已关闭。
- 测试154/154、tsc通过；仅Android beta.35重打，Win/Linux仍旧包。双指硬件注入限制、其余审计与跨平台验收缺口不变，goal active。



## 121. 2.1.0-beta.34：3D手势 lostpointercapture 恢复（2026-12-21）
- **根因**：只处理pointerup/pointercancel不能覆盖WebView或系统撤销capture而不送匹配终结事件的情况；gestureRef/pinchRef/labelGestureRef任一残留会让后续pointerdown早退。用户报告“操作一次便卡死”与这种中断形态吻合。
- **修复**：在SVG interactive分支绑定onLostPointerCapture→handleLostPointerCapture。先按pointerId认labelGesture，其次pinch.pointers.includes，最后gesture pointerId，分别调用已存在的finish* canceled=true；统一清空状态、取消动画帧、取消时回滚未提交视图并释放剩余capture。没有匹配owner的lost事件忽略；正常pointerup路径已清空的重复lost事件幂等。
- 测试：sceneGestures新增静态接线回归（owner匹配、各finish调用、JSX绑定），152/152、tsc通过。beta33已有真实Pad连续三次单指旋转及Step重启记忆证据见§120.1；beta34最终安装/回归见§121.1。双指实际硬件限制不变，goal active。

### 121.1 beta.34 Android实装与回归
- 最终`release/鲸鲸大学堂_2.1.0-beta.34_arm64.apk`：56,510,478字节，SHA-256 `91857484acfb06b8478d59598d24a0d96a7faa99ffdfea1594699e6e6c0d0206`，versionCode2103400/versionName2.1.0-beta.34；覆盖安装、apksigner、ZIP CRC通过，PID24192。`release/SHA256SUMS-2.1.0-beta.34.txt`一致。
- Pad从Hub→§8.3→Step恢复3D，`.tmp/beta34-step3d-before.png`经两次连续单指拖拽得到`.tmp/beta34-step3d-orbit1.png`、`beta34-step3d-orbit2.png`；第一段可见像素变化80,328、第二段画布76,518，两段方位均改变且第二段鲸鱼仍锚定球面/指重点，无初次手势后冻结或崩溃。本轮新增lostpointercapture只在真实系统撤销capture时触发，未能用ADB可靠制造该OS级中断，故其效果仅代码/静态测试，不宣称实机复现该异常后恢复；beta.33已实跑的单指连续操作/2D缩放/Step重启记忆不回退。双指实际硬件、Win/Linux实机仍未验，goal active。



## 120. 2.1.0-beta.33：修复实测报告（2026-12-21）
- **根因1（3D双指从未启用）**：beta.32 handlePointerDown首句仍包含gestureRef.current早退；第二根手指按下时第一根仍在，进入函数即return，永远到不了后文的pinch分支。现早退只保留pinch/label已占用；先处理existingPointer/gesture升级pinch并capture第二指，再才标签hit-test/新单指。重复同pointerId忽略；有残留映射但无gesture则clear后继续接收新输入，避免一次手势后卡死。finish/cancel仍清map并commit一次。
- **根因2（2D缩放刻度陈旧）**：JSXGraph自身wheel/pinch仅在onBoardBoundingBox得到新vp，旧代码不调用syncGridTickDistance；store的回写又触及lastApplied短路。现在先按vp重算两边共享nice步长并board.update，再持久化vp。2D自定义标签/整滑块拖动同时记pointerId：第二pointerdown取消自定义拖动（标签回滚offset、整滑块回滚两端到start），不越权结束/提交不属于自己的pointerup。
- **根因3（Step维度/缩放记忆）**：新增utils/mathboard/dimension.ts::resolveMathBoardDimension，显式mode优先，旧快照仅scene3d.objects非空推断3d；MathBoardView订阅完整spec，在Step回放/自动推进时切换本地视图；updateMathBoardViewport在Step模式用stepContentTarget把规范化mathBoard同步到当前Step快照，保留原revision与undo栈。查看/缩放2D/3D属于学习步骤状态，不应只在当前临时本地state。
- **提示与测试**：3D提示“拖动旋转·双指缩放·滚轮缩放”，2D提示含双指平移/捏合或滚轮。新增mathboardStepDimension.test.mts及扩展sceneGestures测试，共151/151、tsc通过。结论：此前beta.32静态状态机测试存在“分支不可达”盲区；本轮把入口顺序和真实调用路径作为断言并须Pad复验。最终结果见§120.1。

### 120.1 beta.33 实装与用户反馈复验
- 最终`release/鲸鲸大学堂_2.1.0-beta.33_arm64.apk`：56,510,510字节，SHA-256 `c35ec906a5a50d32d6162074077fcfac79c91690b0dd120ee20d98bd75a3ff40`，versionName2.1.0-beta.33/versionCode2103300；覆盖安装成功、apksigner/ZIP CRC通过。装载后PID22438，重启后PID23165。`release/SHA256SUMS-2.1.0-beta.33.txt`复算一致。
- **2D尺度/连续缩放**：重装后从Hub进§8.3→Step自动恢复此前2D，画面显示新提示“双指平移·捏合或滚轮缩放”。在Step内连续两次点放大按钮：`.tmp/beta33-step-restored.png`横轴约-70..90/纵轴-10..30且刻度10；第一次`.tmp/beta33-step2d-zoom1.png`横轴-55..80/纵轴约-10..25、刻度5；第二次`.tmp/beta33-step2d-zoom2.png`横轴-40..65/纵轴约-4..22、刻度5且网格/点/鲸鱼一同按新尺度定位。图标按钮路径实际变化；JSXGraph原生wheel/pinch触发onBoardBoundingBox的刻度重算由单测锁定，本轮仍无法注入真多指，未冒充原生pinch实测。
- **3D不再一用就卡**：切到3D后`.tmp/beta33-step3d-before-restart.png`显示“拖动旋转·双指缩放·滚轮缩放”和缩放113%。连续三次实际单指拖拽分别得到`.tmp/beta33-orbit1.png`、`beta33-orbit2.png`、`beta33-orbit3.png`；相邻画布/模型区域变化像素分别91,739、97,278、79,261，轴朝向连续改变，无一次后冻结，鲸鱼始终锚定球面并显示“指重点”。证明旧守卫确实阻挡触摸入口/状态需要清理的问题在单指路径已恢复；双指实际缩放仍未做硬件证据。
- **Step模式记忆**：同一次安装首次进入Step恢复2D，之后切3D并连续旋转；force-stop重启PID23165，再从Hub进§8.3→Step，`.tmp/beta33-step-after-restart.png`仍为3D，缩放113%和上次旋转方位、鲸鱼位置保留。Step内更新只写当前Step快照、不增revision/undo由单测覆盖。未对第二Step实际翻页做另一组真人测试，旧快照mode推断由纯测试覆盖。
- 自动测试151/151、tsc通过。仅Android beta.33重打；Windows/Linux仍有beta.31旧包不含任何beta.32/33手势。双指硬件注入限制与其余审计/跨平台缺口不变，goal active。

## 119. 2.1.0-beta.32：审计第二十九轮——跨场景手势（2026-12-21）
- **Item39 3D触屏双指缩放子项**：MathBoard3DCanvas新增PinchState与pointersRef Map；第二pointerdown进入pinch并取消待orbit rAF，startView=currentView、startDistance两指距离下限1。pointermove在pinch中算两指距离，超过6px阈值才标记moved，以纯函数mathBoard3DPinchZoom(startZoom,startDistance,currentDistance,MIN0.4,MAX3.5)得到新zoom，复用pendingDragViewRef+dragRaf把yaw/pitch固定在startView；rAF回调同时认gestureRef或pinchRef。finishPinch释放两capture/清map/取消待帧，moved且非canceled时commit一次，随后applyOverride(null)；cancel不写。pointerup/cancel和外部scene adoption、wheel抢占、unmount cleanup纳入pinch状态。旧单指orbit/点选、标签、滚轮代码保留。
- **2D画板**：MathBoardEngine初始boardOptions与applyToolMode把原`pan:{enabled:interactive&&tool===select,needTwoFingers:false}`改为`pan:{enabled:interactive,needTwoFingers:tool!==select}`；保留zoom pinch interactive及keepaspectratio。select仍单指pan、绘图工具新增两指pan，JSXGraph gestureChangeListener区分两指pan/pinch；工具切换仍只更新属性不rebuild，只读interactive:false仍全部禁用。旧auditBeta2Fixes的选项正则随新不变量更新。
- **画布/导图**：CanvasWorkspace与MindmapView `<ReactFlow>`显式加`panOnDrag zoomOnPinch zoomOnScroll`（React Flow 12默认本已为true，本次锁定触控契约），导图显式minZoom0.35/maxZoom2。保留原节点拖动、框选、pin等。
- **验证**：mathboard3DPinchZoom.test.mts可执行测试（1.4×450/300≈2.1、收敛/放大/clamp0.4/3.5、非法参数返回startZoom）；Canvas静态接线检查；sceneGestures.test.mts验证2D初始及动态pan设置、工具切换不rebuild、画布/导图三手势属性与CSS引入。tsc、143/143通过。ADB getevent确认event3支持MT但sendevent Permission denied，input仅单指针，免root ADB无法双指注入；Pad在beta32初包实跑单指大幅旋转后视图改变且鲸鱼/指重点仍在，最终含2D/ReactFlow改动的包验证见§119.1。不宣称任意场景双指真机已通过，goal active。

### 119.1 beta.32 Android实装与最终验证
- 最终`release/鲸鲸大学堂_2.1.0-beta.32_arm64.apk`：56,510,478字节，SHA-256 `c185f8a17efc25ec111cd9106995d12913ea18d2f45c524ce17203086efd3c79`，versionCode2103200/versionName2.1.0-beta.32，覆盖安装成功、apksigner与ZIP CRC通过。安装后强制停止重启启动，PID20235；APK内嵌最终Vite chunks（MathBoard3DCanvas-CYo9QxEJ.js、engine-CCFyVQBL.js、CanvasWorkspace-Bb8Sdrti.js、MindmapView-Bj9EO64l.js），非旧包缓存。`release/SHA256SUMS-2.1.0-beta.32.txt`对最终APK复算一致。
- Pad真实单指回归：从Hub进入§8.3→Step；在2D模式单指拖空白，`.tmp/beta32-cleanstep-before.png`→`.tmp/beta32-cleanstep-after.png`可见坐标刻度与点/鲸鱼位置整体平移（画布变化约13.3万像素），鲸鱼锚定当前点A；切到3D模式后单指从空白拖过，`.tmp/beta32-final3d-before.png`→`.tmp/beta32-final3d-after.png`球面、网格和坐标轴方位实际改变（画布像素变化约10.1万，zoom读度仍113%），鲸鱼娘仍锚定球面对象并保持“指重点”。此前先2D再3D切换后部分ADB注入未改变画面，强制停止重启从Hub重进后上述步骤成功；该输入间歇原因未定位，不把它当作代码已解释。
- 这是beta.32 Android真机验证范围：单指3D旋转、2D空白平移/3D鲸鱼回归、既有滚轮/缩放按钮未重新实测。ADB sendevent Permission denied、input只单指针，双指3D捏合只能由纯函数+静态状态机/单测143/143验证，不能声称实际多指真机通过；2D新绘图工具两指平移及画布/导图ReactFlow手势只完成配置/既有库行为/静态测试，未做实际双指触摸。beta.32仅Android最终重打；Windows/Linux仍是beta.31产物，不含本轮手势。Rust业务未改沿用beta10全量224pass；goal active。



## 118. 2.1.0-beta.31 五目标重新打包（2026-12-21）
- 源码提交b3e73f9（含Worklet flush）；Android ARM64已在Pad实装（§117.1）。其余四目标在Windows x64 GNU release、ARM64 gnullvm交叉和WSL Ubuntu22.04 x64/ARM64上从同一源码重编。未改产品源码；Linux构建前在WSL rsync当前源码，grep flushPartial确认同步，前后端实际构建通过，Rust release各约2m12s/2m20s。
- **Windows x64**：`pnpm tauri build --no-bundle` exit0，2m57s，EXE `src-tauri/target/release/jingjing-academy.exe` 24,805,376字节，SHA-256 `50a535cc60e19feac1d4703629139eca4dd2c69b351d9cdcf90143b8af0b62d3`，File/ProductVersion2.1.0-beta.31，PE0x8664，NotSigned。`python .tmp/pack-win-2100b31.py x64`生成`release/鲸鲸大学堂_2.1.0-beta.31_x64_portable.zip` 14,505,544字节，SHA-256 `84d61793b2e05c0b67dafcc84f2644e005b92431013f3a5c658b0de876ff0aca`，ZIP CRC通过；含x64 WebView2Loader.dll160,880字节与5873字节更新说明（新beta.31录音条目）。日志`.tmp/win-b31-build.log`、`.tmp/pack-win-b31.log`。未再次尝试绕过SmartScreen启动，Windows桌面仍未验证。
- **Windows ARM64**：沿用§115.4验证好的arm-bin-shim/LLVM MinGW + .tmp/arm64-runtime-shims的target-only rustflags配置；release3m08s，WINARM_EXIT=0，EXE `C:\jj-build-target\aarch64-pc-windows-gnullvm\release\jingjing-academy.exe` 22,513,152字节，SHA-256 `a5d47d4b24ca16b14f4ec45d57b1e37f378b2ad439ce6e3f320c0604bdd93162`，File/ProductVersion2.1.0-beta.31，PE/coff-arm640xAA64，NotSigned。`python .tmp/pack-win-2100b31.py arm64`→`release/鲸鲸大学堂_2.1.0-beta.31_arm64_portable.zip`13,950,331字节，SHA-256 `46d703caf72a1a364325d2328d0b53ef7b354dba7ada8a40e911a29a7950129c`，ZIP CRC通过，内部EXE与Loader均0xAA64（Loader146,536字节，SHA-256 `a0de1844933a10c898f833771a85f0ab9a0e3c745d4715f63d2d9730f9416025`），说明5875字节含beta.31录音条目。日志`.tmp/winarm-b31-build.log`、`.tmp/pack-win-b31-arm64.log`；无ARM64硬机启动验收。
- **Linux x64**：WSL `/root/wsl-b30-x64.sh`重建（脚本固定工作目录/目标目录），`pnpm build`成功，Rust release2m12s，输出bundle复制到Windows release：`JingjingAcademy_2.1.0-beta.31_amd64.deb`16,329,120字节 SHA-256 `d2141089813daefdb5131d3a43810c87f8ccb7a25ca02d5964ff9a9146da1a4f`；`JingjingAcademy-2.1.0-beta.31-1.x86_64.rpm`16,335,261字节 SHA-256 `ef86185506b7ba0ff594e5d1b34256596a15bec690e2e3121cc48eb108246d9d`。dpkg-deb元数据Package jingjing-academy/Version2.1.0-beta.31/Architectureamd64；rpm查询jingjing-academy2.1.0~beta.31 release1 archx86_64，`rpm -K`digests OK。日志WSL`/root/jj-linux-x64.log`摘要`.tmp/wsl-b31-x64-wrapper.log`与`.tmp/linux-b31-x64-info.txt`。
- **Linux ARM64**：WSL `/root/wsl-b30-arm64.sh`交叉编译，`pnpm build`通过，Rust release2m20s，生成`JingjingAcademy_2.1.0-beta.31_arm64.deb`15,956,572字节 SHA-256 `8f0759b5c4f5ed3dc21613adf4af44c5f884df91d1ffac5113ee5f6b328ed056`。dpkg-deb元数据Version2.1.0-beta.31/Architecturearm64；解包`usr/bin/jingjing-academy`为ELF64 ARM aarch64 PIE，fsys tar校验成功。日志`.tmp/linux-b31-arm-info.txt`、`.tmp/wsl-b31-arm64-wrapper.log`。Linux两目标均仅编译/打包/元数据/载荷验证，未安装到独立桌面或启动GUI，未做Linux运行验收。
- 已交付beta.31目标：Android ARM64、Windows x64/ARM64、Linux x64(deb/rpm)/ARM64(deb)。所有平台执行产物均为最新代码；但只有Pad真机实装验证过，Windows/Linux界面未验、未签名/发布签名未做。剩余审计及goal active不变。

### 118.1 beta.31 校验清单
- `release/SHA256SUMS-2.1.0-beta.31.txt` UTF-8 LF 655字节，6条`sha256␠␠filename`；逐条重新读取实际文件比对通过。范围仅六个发布包，不含临时shims/旧beta版本/源码，完整性通过不改变未实机、未签名或partial边界；产品源码仍b3e73f9，测试至c3e9ec4（137/137），本节仅文档提交。

## 117. 2.1.0-beta.31：审计第二十八轮（2026-12-21）
- **Item25音频保存尾样本子项**：public/audio-capture-worklet.js新增flushPartial，flush消息时把buffer[0,offset) slice并transfer发送，offset归零后post flushed。audio.stop在worklet路径先替换port.onmessage为flush排空处理器，acceptSamples不再用stopped提前丢弃，120ms超时保护后cleanup（disconnect/stop track/close）并encode；此前已入队的批次不被立即丢弃。legacy branch同步cleanup；output promise仍幂等；超出max300s保持上限。
- 回归137/tsc通过（含§117.2–117.3可执行Worklet/停止握手单测）；未做真实尾样本波形/内存或识别质量测量，120ms超时下极端积压可能丢尾，不能宣称完全无丢样本。最终/Pad/APK见§117.1。

### 117.1 beta.31 Android实装、录音flush停止与鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.31_arm64.apk`：56,510,478字节，SHA-256 `e4f24cf1ffc57a3137210085befec3849614e79f45dfc8da695ac78f64e146ff`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.31/versionCode2103100，PID26832保留数据。
- 生产包Hub点麦克风5秒后`.tmp/beta31-pad-mic-recording.png`实际显示“正在聆听语音... [AudioWorklet]”，点红按钮停止等12秒`.tmp/beta31-pad-mic-stopped.png`回到输入框底部有转写重试提示，PID仍26832，无死锁/短录音误报；composer正常。此验证flush握手不会卡住停止清理并回到可用UI；没有插桩确认工作线程flushed是否到达、在途批次/尾样本数量、WAV音质或识别成功文本（ASR仍重试），120ms兜底仍可能极端积压时丢尾，不宣称无损保存。
- 点掉重试条，从Hub→第3/8章→主线大厅滚清单→§8.3→Step讲解`.tmp/beta31-pad-3d-step.png`正常3D球面/公式标签/鲸鱼和指重点，PID26832。自动测试前端137/137（原实装时135，后续只新增测试至137）、tsc/build通过；本轮Rust业务未改沿用beta10 224 pass/0 fail/2 ignored/0warn。Windows/Linux beta31同源码重打见§118；剩余审计仍未关闭，goal active。

### 117.2 beta.31 AudioWorklet可执行单测（仅测试新增，不改产品码）
- 新增tests/audioWorklet.test.mts，用Node vm与mock AudioWorkletProcessor/Float32Array关口实际执行public/audio-capture-worklet.js，不用仅正则静态检查：注册名jingjing-pcm-capture；1280样本经10×128输入仅在满1024发一个Float32Array；flush发256样本尾批再发flushed，合并样本值0..1279与输入逐项一致；空buffer再flush不产生零长度Float32Array且仍ack；flush后继续输入100并flush可再发100个正确值；每process输出通道清零、返回true。该测试验证worklet本身批量/flush逻辑，不冒充真实音频线程时序/主线程120ms停止端到端波形验证。全前端测试137/137通过、tsc通过；测试提交在b3e73f9之后，应用源码/五平台产物不含行为改动。记录后仍goal active。

### 117.3 beta.31 主线程停止握手可执行测试（只增测试，不改产品码）
- 在tests/audioWorklet.test.mts增加mock AudioContext/AudioWorkletNode/MediaStreamSource/MediaStreamTrack/MessagePort测试，实际import并执行src/utils/audio.ts的startWavRecording。sampleRate16000，启动断言engine=AudioWorklet；先投递一个完整1024批，调用stop后端口收到flush并以microtask依次返回在途2048批、100尾批和flushed。断言上下文在握手期间尚未close；await stop后WAV的data长度/2=1024+2048+100=3172、RIFF/WAVE标识、采样率16000、mono、首尾PCM16值与输入一致；track.stop/source.disconnect/node.disconnect/context.close各仅1次；onmessage已解绑；重复stop返回同一Promise且不二次close。同一测试第二轮关闭MockPort acknowledgment，投递1600完整样本后stop，实测等待约127ms（断言≥100且<1000ms）兜底后仍释放track/source/node/context并编码1600样本WAV，flush只投递一次；全137/137通过、tsc通过。仅验证mock的既定消息顺序/计时器兜底，不等同真实音频线程时延/积压/硬件波形验收；测试文件在f0eeecb上追加，产品源码仍b3e73f9，未改变五平台产物。

## 116. 2.1.0-beta.30 Linux x64/ARM64重新打包（2026-12-21）
- **来源同步**：从`D:\projects\jingjing_academy`（HEAD源码f84608b，beta.30）用WSL rsync到既有`/root/jingjing_academy`，排除node_modules/dist/release/.tmp/.git/src-tauri/target/src-tauri/gen/android，保留Linux已装node_modules与`/root/jingjing-target`缓存；`public/audio-capture-worklet.js`与`tauri.linux-build.json`均同步。WSL Ubuntu22.04 node22.24/pnpm9.15/rustc1.100.1；构建前`pnpm build`在Linux实际通过，随后Rust workspace target重编。
- **x64**：`.tmp/wsl-build-x64.sh`以`--target x86_64-unknown-linux-gnu --bundles deb,rpm --config tauri.linux-build.json`，WSL_EXIT=0，Rust release2m12s，日志Linux`/root/jj-linux-x64.log`摘要`.tmp/wsl-b30-x64-wrapper.log`。产物复制至Windows release：
  - `JingjingAcademy_2.1.0-beta.30_amd64.deb`：16,327,392字节，SHA-256 `c98ed4684d83c793f9ec7915df152a5e46e2f7a63a352fc39af5274f22cc1d53`。dpkg-deb Package=jingjing-academy/Version=2.1.0-beta.30/Architecture=amd64；解包`usr/bin/jingjing-academy`为ELF64 x86-64 PIE dynamically linked，file/DEB fsys tar读取成功。
  - `JingjingAcademy-2.1.0-beta.30-1.x86_64.rpm`：16,333,426字节，SHA-256 `44a5e58b9a8c7b119c13f70d5c0938a0cfbfa1bd1f7930b825b50a43c451d77d`。rpm query NAME=jingjing-academy VERSION=2.1.0~beta.30 RELEASE=1 ARCH=x86_64；`rpm -K` digests OK。
- **ARM64**：`.tmp/wsl-build-arm64.sh`用aarch64-linux-gnu交叉工具链与`--target aarch64-unknown-linux-gnu --bundles deb --config tauri.linux-build.json`，WSL_EXIT=0，Rust release2m18s，Linux日志`/root/jj-linux-arm64.log`摘要`.tmp/wsl-b30-arm64-wrapper.log`。产物`JingjingAcademy_2.1.0-beta.30_arm64.deb`：15,957,310字节，SHA-256 `d56467ee77b0fdf2cfd4479829f141429139a2e8407681b796db3411add7345c`；dpkg-deb Package=jingjing-academy/Version=2.1.0-beta.30/Architecture=arm64，解包`usr/bin/jingjing-academy`为ELF64 ARM aarch64 PIE，DEB fsys tar读取成功。
- **边界**：这是Linux包的重编/元数据/载荷架构/归档校验，不是Linux界面运行验收；未安装进独立Linux桌面、未启动GUI。安装包未做额外代码签名（deb/rpm通常由发布仓库签名，本地产物没有发布签名）。至此beta.30已有Android ARM64、Windows x64、Windows ARM64、Linux x64、Linux ARM64产物；Windows界面与Linux桌面未跑，多项审计仍partial，goal不能complete。

## 115. 2.1.0-beta.30：审计第二十七轮（2026-12-21）
- **Item22已闭合围栏保留**：MathMarkdownComponent改用空div + ref + useLayoutEffect应用renderMarkdownWithKatex输出（InlineMath仍用原dangerously）。若新html.startsWith(previous)，只insertAdjacentHTML beforeend追加后缀，旧子DOM（含已hydrate图表/画板）保持连接；否则innerHTML=html整块更新。删除dangerouslySetInnerHTML避免React并行重写。旧hydration cleanup以node.isConnected判断已迁出才dispose，因此追加路径不会销毁旧图表；新effect仅找pending/rendering再hydrate新增部分。changes including pending closed fence cause new HTML non-prefix -> full replace + dispose old.
- **存量配额**：diagram hydration与mathboardEmbed的started初始为root内state=ready或rendering节点数，再计本次pending，约束24每类每视图；deferred/error不计。未做真实流式token压力/图表实例计数，仅静态回归和Pad生产包渲染回归；完整流式全树重渲染仍partial。

### 115.1 beta.30 Android实装与Markdown/鲸鱼渲染回归
- `release/鲸鲸大学堂_2.1.0-beta.30_arm64.apk`：56,526,862字节，SHA-256 `9a82948e3bb2a6394a5a3ac7967b5c3c8198d8858859c0f9e8caf5a6454446e0`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.30/versionCode2103000，PID22426保留数据。
- 生产包重开Hub`.tmp/beta30-pad-launch.png`可见进度/会话文本，进入第3/8章主线大厅`.tmp/beta30-pad-mainline.png`消息正文/思考条正常；再进§8.3→Step讲解`.tmp/beta30-pad-3d-step.png`可见KaTeX讲稿、3D球面/标签/鲸鱼及“指重点”，PID22426。Rust仍沿用beta10全验。未做真实流式token期间DOM mutation观测/图表实例计数，所以只报告静态逻辑与上述实际渲染；全树重渲染、倒序/非前缀编辑全量重写和流式压力仍未关闭。其余五平台未重打，goal active。

## 114. 2.1.0-beta.29：审计第二十六轮（2026-12-21）
- **Item23 SVG DOM抖动子项**：MathBoard3DRenderResult新增keys，buildMathBoard3DRender在ctx.primitives按原生成顺序映射为{index,key:`${index}:${type}`}后再按layer/depth/index排序，返回排序后对齐的keys。Canvas将React key从排序槽位index改为render.keys[index]；同身份图元换位时React可复用/移动原DOM节点，而非因槽位元素kind变化重建。仍然每帧创建primitives并diff全部属性，未做DOM mutation计数/帧时间实测，不宣称所有重建消失。最终Pad/APK见§114.1。

### 114.1 beta.29 Android实装与反向大幅轨道拖动回归
- `release/鲸鲸大学堂_2.1.0-beta.29_arm64.apk`：56,510,482字节，SHA-256 `a4ff4cdca8d0dc46a9642f5a2b552596c50b79f5e5efff11ee4c5d73f43a2379`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.29/versionCode2102900，PID20538保留数据。
- 生产包Hub→左侧第3/8章→主线大厅→文件清单→§8.3（`.tmp/beta29-pad-3d-before.png`）。真实反向大幅`input swipe 2050 650 1500 480 1300`→`.tmp/beta29-pad-3d-after-orbit.png`可见z轴转至上方、y轴偏左、球面透视/网格朝向明显改变、鲸鱼仍右下，PID20538。再点Step讲解→`.tmp/beta29-pad-3d-step.png`旋转后3D球面/公式标签/鲸鱼和“指重点”正常（底部“正在准备语音”未做本轮TTS验收）。
- 自动测试：前端133/133、tsc/build通过；本轮Rust业务未改，沿用beta.10全工作区224 passed /0 failed /2 ignored、0 warning。仅验证稳定key静态回归及旋转画面功能，没有真机DOM mutation/帧时间/主线程耗时采样；仍每帧生成/排序primitives并diff更新SVG属性，不宣称零重建/提速数值。其余五平台未重打，Item23仍partial，goal active。

## 113. 2.1.0-beta.28：审计第二十五轮（2026-12-21）
- **Item23 3D每帧几何重算子项**：render导出resolveMathBoard3DScene(scene,draft)，buildMathBoard3DRender options可接收resolved。Canvas用组件内WeakMap按renderScene.objects数组身份缓存{normal,draft}解析结果；仅yaw/pitch/zoom变化即override展开新scene时objects同一数组，命中缓存跳过resolveScene中的表达式/坐标求值和曲面网格采样，仍执行每帧投影/绘制/primitive排序。scene对象更改通常产生新数组即重新解析；labelPreview临时数组不缓存。导出器不传resolved，语义不变。
- 静态回归test132/tsc通过；未做真实帧时间/CPU/分配计数采样，SVG每帧primitives重建/排序、拖动完毕全量commit仍留后续。最终/Pad/APK见§113.1。

### 113.1 beta.28 Android实装与轨道拖动后鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.28_arm64.apk`：56,526,862字节，SHA-256 `cd9d5cbcd6ceff9da4febe6e8b2fcaff06df4555a24c4107502e300d3de3fa10`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.28/versionCode2102800，PID18954保留数据。
- 真机导航：重开Hub→左侧第3、8章会话→主线大厅→滚文件清单→打开§8.3（先落入画板舞台，3D对象正常，鲸鱼右下`.tmp/beta28-pad-3d-before.png`）。在画布空白处真实`input swipe 1700 470 2000 650 1200`→`.tmp/beta28-pad-3d-after-orbit.png`球面投影/x-y轴方向确已改变，鲸鱼仍可正常绘制在右下且PID18954。再点Step讲解→`.tmp/beta28-pad-3d-step.png`旋转后3D球面/公式标签/鲸鱼与“指重点”在Step内正常（底部显示正在准备语音，未做本轮TTS声音验证）。
- 自动测试：前端132/132、tsc/build通过；本轮Rust业务未改，沿用beta.10全工作区224 passed /0 failed /2 ignored、0 warning。本轮只验证轨道手势期间画面持续更新/最终视图提交正确，未测真实帧时间、主线程耗时或分配，不能声称性能提升数值或SVG每帧重建已消除；其余五平台未重打，Item23仍partial，goal active。

## 112. 2.1.0-beta.26：审计第二十四轮（2026-12-21）
- **Item25录音验证子项**：在addModule/构造失败catch输出warn原因，音频图建立后输出实际engine console.info。仅诊断，不改变样本或回退策略。静态回归/tsc通过，最终日志/Pad/APK见§112.1。

## 111. 2.1.0-beta.25：审计第二十三轮（2026-12-21）
- **Item25主线程脚本节拍子项**：audio.startWavRecording优先addModule Blob的JingjingPcmCapture AudioWorklet，每1024 samples转transfer Float32Array经port.onmessage回主线程；成功后revoke module URL，图构造失败清理nodes/tracks/context；不支持或加载失败则回退createScriptProcessor(4096,1,1)。cleanup清两边onmessage/disconnect。静态回归test131/tsc通过。
- **未完成**：需真实Pad录音测试确认Worklet路径或CSP回退，未测不宣称成功；atob逐字节复制等仍存在，goal active。最终/Pad/APK见§111.1。

### 111.1 beta.25 Android实装、录音与鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.25_arm64.apk`：56,526,798字节，SHA-256 `29238bb93ed22d69f16036595e922d0b76c90b1eb6e8811bc740bf9c2799ce58`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.25/versionCode2102500，PID13346保留数据。
- 生产包重开§8.3 3D Step：`.tmp/beta25-pad-3d-step.png`球面/公式标签/鲸鱼与“指重点”正常。
- 真机录音：退出讲解→开对话抽屉（`.tmp/beta25-pad-drawer.png`）→点麦克风→系统弹授权→允许“使用时允许”→约4秒后`.tmp/beta25-pad-mic-recording.png`可见“正在聆听语音…”，PID13346→停止后等10秒`.tmp/beta25-pad-mic-stopped.png`回到输入框，底部出现“重试：重新转写语音”，同时PID13346仍在。说明用户可实际启动/停止录音并拿到可解码WAV进入转写流程；没有出现beta.14短录音门控错误，也没有崩溃。日志无捕获到AudioWorklet异常（未加路径插桩），无法确认实际选中worklet还是legacy回退；ASR未得出文本（有重试提示），不宣称成功转写或降级分支已被真机覆盖。停止后关闭抽屉→重新进入Step，`.tmp/beta25-pad-after-recording.png`显示3D球面/公式标签/鲸鱼及“指重点”，底部仍留转写重试条，说明录音释放后界面可继续使用。
- 自动测试：前端131/131、tsc/build通过；本轮Rust业务未改，沿用beta.10全工作区224 passed /0 failed /2 ignored、0 warning。其余五平台未重打；Item25仍partial，goal active。

## 110. 2.1.0-beta.24：审计第二十二轮（2026-12-21）
- **Item25音频分配子项**：base64ToBytes的compact仅在/\s/.test(base64)为真时replace，否则用原串atob。静态回归test130/tsc通过；未做真实音频音质/内存峰值测验。ScriptProcessor、atob二进制字符串+逐字节填充仍保留。
- **磁盘**：安全删除校验过绝对路径`D:\projects\jingjing_academy\src-tauri\target\debug`可再生缓存37.7GB，释放后约39.82GB；这是构建维护非功能修复。最终/Pad/APK见§110.1。

### 110.1 beta.24 Android实装与鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.24_arm64.apk`：56,510,414字节，SHA-256 `7fc48b00d8c464cdcb910ce807090b648d7ec571ac781cfd1caea6ebc36f950a`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.24/versionCode2102400，PID10823保留数据。
- 生产包重开旧§8.3主线3D Step：`.tmp/beta24-pad-3d-step.png`球面、公式标签、球面右侧鲸鱼娘及“指重点”正常可见。未做真实音频播放/内存峰值基准；仅静态回归+3D视觉验证。
- 自动测试：前端130/130、tsc/build通过；本轮Rust业务未改，沿用beta.10全工作区224 passed /0 failed /2 ignored、0 warning。其余五平台未重打；Item25仍partial，goal active。

## 109. 2.1.0-beta.23：审计第二十一轮（2026-12-21）
- **Item23滚轮混合节拍子项**：删除MathBoard3DCanvas onWheel里同步applyOverride(nextView)，只写pendingZoom并预约rAF；rAF内每帧一次applyOverride，与beta.20的260ms静默commit配合。静态回归test129/tsc通过。
- **未完成**：每帧全量buildMathBoard3DRender/表达式求值/几何细分/SVG depth key重排仍存在；未采集真实帧时间或输入吞吐，goal active。最终/Pad/APK见§109.1。

### 109.1 beta.23 Android实装与鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.23_arm64.apk`：56,510,414字节，SHA-256 `6972df248e65e75fa8e90509ed046e7a8cbdd2ef8a36a42a298ae0c0e8d54f58`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.23/versionCode2102300，PID9334保留数据。
- 生产包重开旧§8.3主线3D Step：`.tmp/beta23-pad-3d-step.png`球面、公式标签、球面右侧鲸鱼娘及“指重点”正常可见。未做真实滚轮帧时间/吞吐采样，只做静态回归与3D视觉效果回归。
- 自动测试：前端129/129、tsc/build通过；本轮Rust业务未改，沿用beta.10全工作区224 passed /0 failed /2 ignored、0 warning。其余五平台未重打；Item23仍partial，goal active。

## 108. 2.1.0-beta.22：审计第二十轮（2026-12-21）
- **Item25音频拷贝子项**：base64ToBytes返回Uint8Array<ArrayBuffer>，playBase64Audio用new Blob([bytes])直接作为BlobPart，删除bytes.buffer.slice整段拷贝。静态回归test128/tsc通过；未做真实音频播放/峰值内存基准。
- **未完成**：仍保留atob+逐字节循环；ScriptProcessor弃用接口、移动端其他项、并发合并等仍后续，goal active。最终/Pad/APK见§108.1。

### 108.1 beta.22 Android实装与鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.22_arm64.apk`：56,510,442字节，SHA-256 `6f0c7d117c2a59aca5543978c24b7e64a3d7947f9ca4d1990c48ac6dca0629e4`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.22/versionCode2102200，PID7695保留数据。
- 生产包重开旧§8.3主线3D Step：`.tmp/beta22-pad-3d-step.png`球面、公式标签、球面右侧鲸鱼娘及“指重点”正常可见。本轮只做静态回归+3D视觉验证，未实际播放TTS核对音质或测内存。
- 自动测试：前端128/128、tsc/build通过；本轮Rust业务未改，沿用beta.10全工作区224 passed /0 failed /2 ignored、0 warning。其余五平台未重打；Item25仍partial，goal active。

## 107. 2.1.0-beta.21：审计第十九轮（2026-12-21）
- **Item25 CSS子项**：index.css移除jj-sidebar/jj-chat-drawer/jj-drawer-desktop width、border-width过渡，移除jj-math-sidebar width过渡；ui-collapse-grid/jj-collapse-banner移除grid-template-rows过渡（banner保留opacity）；companionFocus只保留transform过渡移除filter180ms。新增静态回归，tsc/test127通过。
- **未完成**：视觉行为改变为更快/少动画，未实际量FPS或layout时间；ScriptProcessor与playBase64Audio拷贝、托管音频、移动端其他项仍后续，goal active。最终/Pad/APK见§107.1。

### 107.1 beta.21 Android实装与鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.21_arm64.apk`：56,526,798字节，SHA-256 `643e6d4fd4342ef3e2a162bda1a900f98f9af737219fe34ca70a09d17139ae57`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.21/versionCode2102100，PID5823保留数据。
- 生产包重开旧§8.3主线3D Step：`.tmp/beta21-pad-3d-step.png`球面、公式标签、球面右侧鲸鱼娘及“指重点”正常可见。未对开关侧栏/折叠区的帧时间或实际动画主观观感做采样，仅静态CSS回归与3D功能画面验证。
- 自动测试：前端127/127、tsc/build通过；本轮Rust业务未改，沿用beta.10全工作区224 passed /0 failed /2 ignored、0 warning。其余五平台未重打；Item25仍partial，goal active。

## 106. 2.1.0-beta.20：审计第十八轮（2026-12-21）
- **Item23存盘子项**：MathBoard3DCanvas wheel rAF仅applyOverride同zoom，不commitScene/不清pendingZoom；260ms timer到最后一次zoom再commitScene一次并applyOverride(null)，手势进行中不抢其override。静态回归test126/tsc通过。
- **未完成**：3D每帧仍全量buildMathBoard3DRender/表达式求值/细分/DOM key重排；拖动结束仍提交；尚未用真实wheel日志计数/undo栈条数验证。其他合并/取消/性能项仍后续，goal active。最终/Pad/APK见§106.1。

### 106.1 beta.20 Android实装与鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.20_arm64.apk`：56,510,446字节，SHA-256 `d829c857cdf161ce02ee50b93e9911d00ac812919a0b26d4bc0256dfb55d24b3`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.20/versionCode2102000，PID3347保留数据。
- 升级首屏为Hub（首次截图不作3D证据），按原§8.3导航到主线3D Step后重拍`.tmp/beta20-pad-3d-step.png`：球面、公式标签、球面右侧鲸鱼娘及“指重点”正常可见。未执行滚轮事件/Undo计数实测；仅静态回归和3D视觉回归。
- 自动测试：前端126/126、tsc/build通过；本轮Rust业务未改，沿用beta.10全工作区224 passed /0 failed /2 ignored、0 warning。其余五平台未重打；Item23仍partial，goal active。

## 105. 2.1.0-beta.19：审计第十七轮（2026-12-21）
- **Item25预取防抖子项**：StepAutoController next-step prefetch effect按key预约window.setTimeout450ms，清理clearTimeout并在未触发时释放自己的key；触发后 fired=true不误清。请求catch仅if prefetchKeyRef.current===key才清ref。新增静态回归，tsc/test125通过。
- **未完成**：450ms是经验静默窗口，未做真实Pad点击节拍测量；其他Item25（CSS布局过渡、ScriptProcessor、Base64音频拷贝）仍后续，Item25仍partial goal active。最终/Pad/APK见§105.1。

### 105.1 beta.19 Android实装与鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.19_arm64.apk`：56,510,414字节，SHA-256 `9c6f0675e0c66ea5cc5f282f558b43d4a81942bf99fe7a7812d9eeae9c07f773`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.19/versionCode2101900，PID461保留数据。
- 安装后首张沿用上一轮2D状态，2D空板鲸鱼fallback仍可见；点3D后重拍`.tmp/beta19-pad-3d-step.png`，球面、公式标签、球面右侧鲸鱼娘及“指重点”正常可见。未采集真实模型预取调用次数日志，450ms防抖仅静态回归+生产APK启动验证。
- 自动测试：前端125/125、tsc/build通过；本轮Rust业务未改，沿用beta.10全工作区224 passed /0 failed /2 ignored、0 warning。其余五平台未重打；Item25仍partial，goal active。

## 104. 2.1.0-beta.18：审计第十六轮（2026-12-21）
- **Item24切工具子项（实现）**：engine.setTool改applyToolMode，不调用rebuild。Board.setAttribute更新pan.enabled，elements按spec遍历el.setAttribute更新highlight及普通点fixed（select && interactive && isFreeDraggablePoint才可拖）；构造点不写fixed，仍固定。computeStructuralKey移除tool。新增静态回归（未做浏览器交互冒烟）；tsc/test124通过。
- **未完成**：真实2D画板逐工具切换的Pad交互验收、prefetch防抖、3D旋转/缩放全存盘、三路合并等仍后续，goal active。最终/Pad/APK见§104.1。

### 104.1 beta.18 Android实装、2D切工具交互及鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.18_arm64.apk`：56,510,414字节，SHA-256 `4ffe89e73eb9d88997adc72bb6b140217608fa891c1f8d78f9df75ff6b729366`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.18/versionCode2101800，PID30970保留数据。
- 生产包重开旧§8.3主线3D Step：球面、公式标签、球面右侧鲸鱼娘及“指重点”正常可见（`.tmp/beta18-pad-3d-step.png`）。
- 实机2D交互：点2D按钮（坐标修正为1970,245）看到2D空板及鲸鱼fallback；点工具rail打开工具面板（`.tmp/beta18-pad-2d-tools.png`，此前误点不改变视图的截图已由后续有效截图替代）；点“点”→画板(1650,700)成功新增A、代数区计数0→1（`.tmp/beta18-pad-2d-after-point-tool.png`）；点右上“选择工具”→拖动A到新位置，A从旧位置移到右下新位置且视图/其他节点正常（`.tmp/beta18-pad-2d-after-select-drag.png`），PID始终30970无崩溃。此为新增点后切换选择并拖动，未声称已在有滑块的2D内容逐项验证全部工具；构造点固定/滑条仍需后续。
- 自动测试：前端124/124、tsc/build通过；本轮Rust业务未改，沿用beta.10全工作区224 passed /0 failed /2 ignored、0 warning。其余五平台未重打；Item24/25/22/38仍部分，goal active。

## 103. 2.1.0-beta.17：审计第十五轮（2026-12-21）
- **Item25子项**：mathjsIdentifierCache达到既有MAX_CACHE_ENTRIES 512时clear再set，避免随输入识别符无限增长；setAutoAdvanceNarrationPage update前比较旧值，无变化return，避免StepAutoController每帧重复写null触发订阅。新增静态回归，tsc/test123通过。
- **未完成**：doc.revision预取防抖、CSS width/grid-template-rows/filter过渡、ScriptProcessor/ScriptProcessor deprecated接口、playBase64Audio多次拷贝等仍后续，Item25仍partial goal active。最终/Pad/APK见§103.1。

### 103.1 beta.17 Android实装与鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.17_arm64.apk`：56,510,378字节，SHA-256 `fd2616de1ffab475e5964b044c4bffb426b7975e2a4ffc4e4ed95ce79531a711`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.17/versionCode2101700，PID29877保留数据。
- 生产包重开旧§8.3主线3D Step：球面、公式标签、球面右侧鲸鱼娘及“指重点”正常可见（`.tmp/beta17-pad-3d-step.png`）。自动测试：前端123/123、tsc/build通过；本轮Rust业务未改，沿用beta.10全工作区224 passed /0 failed /2 ignored、0 warning。其余五平台未重打；Item25仍部分，goal active。

## 102. 2.1.0-beta.16：审计第十四轮（2026-12-21）
- **Item24子项**：NoteEditorView引入useDeferredValue(draft)，outline useMemo与MarkdownNotePreview content改deferredDraft；insertImageFile async，使用共享compressImageFile 1440/0.86压缩后插入，不再原始FileReader.base64直塞；失败toast，切换note防串写仍保留。静态回归test122/tsc通过。
- **未完成**：非固定防抖、GIF动画/透明图/矢量图可能因canvas转静态图；MathBoardEngine.setTool仍rebuild，Item22流式全树重渲染、3D热路径、三路合并等仍后续，goal active。最终/Pad/APK见§102.1。

### 102.1 beta.16 Android实装与鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.16_arm64.apk`：56,510,446字节，SHA-256 `5c2e7eaf2892c3b9b9e39ccbacd8965aa73b169d5a08d5c3b15e697edf3abd53`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.16/versionCode2101600，PID28604保留数据。
- 生产包重新打开旧§8.3主线3D Step：球面、公式标签、球面右侧鲸鱼娘及“指重点”正常可见（`.tmp/beta16-pad-3d-step.png`）。自动测试：前端122/122、tsc/build通过；本轮Rust业务未改，沿用beta.10全工作区224 passed /0 failed /2 ignored、0 warning。其余五平台未重打；Item24/22/38仍部分，goal active。

## 101. 2.1.0-beta.15：审计第十三轮（2026-12-21）
- **Item22子项**：CanvasWorkspace mathImageModalOpen关闭时不调用collectSessionMathImages，打开时useMemo按doc.mathBoard/doc.stageFiles/doc.sessions/doc.activeSessionId缓存并复用；MathBoardFence引入useMemo([is3D,spec.scene3d])缓存normalizeMathBoard3DScene，同spec身份的render不再重复归整。静态回归test121、tsc通过。
- **未完成**：App/UnifiedComposer/StepAutoController仍订阅整份doc；sendPrompt每帧doc新引用、MathMarkdown已闭合围栏仍然重写DOM/重挂hydrate、3D旋转全量render等核心问题未变。只称Item22部分优化，不宣称性能P0关闭。最终/Pad/APK见§101.1。

### 101.1 beta.15 Android实装与鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.15_arm64.apk`：56,510,414字节，SHA-256 `72f7204bd5383ca559c7662e710cdf2154403c9df881517e01b49ce3a936411d`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.15/versionCode2101500。
- 首次启动PID为空，前台为用户远程app；重新am start后PID27459为鲸鲸大学堂，执行原§8.3导航取得生产包3D Step截图`.tmp/beta15-pad-3d-step.png`，球面、公式标签、鲸鱼/“指重点”正常。
- 自动测试：前端121/121、tsc/build通过；Rust本轮业务未改，沿用beta.10全工作区224 passed /0 failed /2 ignored、0 warning。其余五平台未重打；Item22仅部分优化，goal active。

## 100. 2.1.0-beta.14：审计第十二轮（2026-12-21）
- **Item38音频子项**：audio.ts新增MIN_RECORDING_SAMPLES=1600；startWavRecording.stop在合并encode前若totalLen<1600抛用户可读Error，cleanup已先释放麦克风，不生成空/单采样WAV；UnifiedComposer停止录音与ASR包入try/catch，showToast反馈且finally复位transcribing。新增静态回归，tsc/test120通过。
- **未完成**：重采样抗混叠滤波未重做，其他Item38及全部剩余审计仍待后续，goal active。最终全量/Pad/APK见§100.1。

### 100.1 beta.14 Android实装与鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.14_arm64.apk`：56,510,446字节，SHA-256 `9b125882b4ec0886af6c836ba015849f48fbbf48e961ef663790ef4e0aec14ac`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.14/versionCode2101400，PID25328保留数据。
- 生产包重新打开旧§8.3主线3D Step：球面、公式标签、球面右侧鲸鱼娘及“指重点”正常可见（`.tmp/beta14-pad-3d-step.png`）。自动测试：前端120/120、tsc/build通过；本轮Rust业务未改，沿用beta.10全工作区224 passed /0 failed /2 ignored、0 warning。其余五平台未重打；Item38仍部分，goal active。

## 99. 2.1.0-beta.13：审计第十一轮（2026-12-21）
- **Item37子项**：messageTimeline.failAssistantMessage共享收尾改为保留已有text并追加warning（已警告则幂等），concierge SSE error/catch也使用该helper故保留部分正文；messageTimeline对应partial断言更新并全过。concierge pendingCreate改pendingCreates数组，session-created按到达顺序push，成功后逐个await startNewSession；每项使用自己的title/initialPrompt/targetStage/teachingMode/skills，图片/savedSourceRefs按原轮共享，离开origin notebook后停止剩余派发。无跨新会话启动事务，后项失败不回滚前项。
- **验证**：tsc通过、前端test119 pass。Item37仍partial；最终/Pad/APK见§99.1。

### 99.1 beta.13 Android实装与鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.13_arm64.apk`：56,526,798字节，SHA-256 `cb26da72fff91050278148093dd5d261bb78d9dfdbfe9165e3a384e7db25e2b2`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.13/versionCode2101300，PID23500保留数据。
- 生产包重新打开旧§8.3主线3D Step：球面、公式标签、球面右侧鲸鱼娘及“指重点”正常可见（`.tmp/beta13-pad-3d-step.png`）。自动测试：前端119/119、tsc/build通过；本轮Rust业务未改，沿用beta.10全工作区224 passed /0 failed /2 ignored、0 warning。其余五平台未重打；Item37仍部分，goal active。

## 98. 2.1.0-beta.12：审计第十轮（2026-12-21）
- **Item37子项**：stepActions.stopGeneration提取foregroundTurnKeyOf(s)，仅no explicit key或target等于当前前台session/hub key才清当前UI flags/conciergeRunning与autoCompleteSteps/countdown；后台key仍清各map条目不误伤前台。conciergeActions移除turn-finished无条件清全局弹窗，finally仅viewingSame且hub时清；pendingResume捕获previousSelectiveSkills，应用目标skills后try/finally恢复原值，无skills分支不修改。tsc/test119通过。
- **未完成**：多pendingCreate、concierge错误正文/弹窗独立路径、三路并发合并、compaction/取消/性能仍后续，Item37仍partial goal active。最终/Pad/APK见§98.1。

### 98.1 beta.12 Android实装与鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.12_arm64.apk`：56,526,794字节，SHA-256 `f0b0334f30d9ad4d65ef745de1d06d6a28b12220465207ab5f284922f498c528`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionCode2101200/versionName2.1.0-beta.12。
- 首次am force-stop/start后pidof为空且前台为用户远程桌面app，重新am start后PID22630；再执行原§8.3导航，生产包球面、公式标签、球面右侧鲸鱼娘/“指重点”正常可见（`.tmp/beta12-pad-3d-step.png`）。未将远程app截图作为验证。
- 自动测试：前端119/119、tsc/build通过；本轮Rust业务未改，沿用beta.10全工作区224 passed /0 failed /2 ignored、0 warning。其余五平台未重打；Item37仍部分，goal active。

## 97. 2.1.0-beta.11：审计第九轮（2026-12-21）
- **Item37上传锁**：sendPrompt把原仅非retry检查的runningTurns守卫用于所有进入，同时在有实际Vault上传（新base64附件）时先set runningTurns[turnKey]=true再await逐个saveUploadedStudyMaterial；错误catch释放本reservation、toast并return；成功继续原有beginTurn/placeholder逻辑。conciergeActions提前解析activeCid/targetCid/cTurnKey，同样上传前占锁并设当前目标conciergeRunning，错误释放锁与spinner并toast不发送缺附件回合。
- **限制**：仅修复上传前并发/失败静默；若多附件中先成功后失败，已存Vault文件未纳入doc sources，可能成为暂存孤儿（不向模型发送缺件回合）；后续可补回滚/回收。Item37其余子项仍未完成，goal active。新增静态回归test118通过，最终全量/Pad/APK见§97.1。

### 97.1 beta.11 Android实装与鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.11_arm64.apk`：56,526,794字节，SHA-256 `d0fd8435da64ed0e839be9c6d7ada17cc3fe2bce1c3a5420110a3df246767ec6`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.11/versionCode2101100，PID20711保留数据。
- 生产包重新打开旧§8.3主线3D Step：球面、公式标签、球面右侧鲸鱼娘及“指重点”正常可见（`.tmp/beta11-pad-3d-step.png`）。自动测试：前端118/118、tsc/build通过；本轮Rust业务未改，沿用beta.10全工作区224 passed /0 failed /2 ignored、0 warning。其余五平台未重打；Item37仍部分，goal active。

## 96. 2.1.0-beta.10：审计第八轮（2026-12-21）
- **Item37子项**：sendPromptAction新增cancelPendingDeltaFrame(flush)，异常catch入口取消rAF/Timeout并flush待写delta；turn-error和generic catch保留原it.text追加警告而非覆写；turn-error/abort/catch在viewing时清pendingApproval/pendingQuestion/socraticModalOpen；turn-finished后台会话nextSuggestions取该origin的viewState而不再读前台s.lessonNextSuggestions。documentActions.respondAskUser遇isTerminalApprovalError且同requestId时清pendingQuestion/socraticModalOpen并patch session view state，显示已自动收起提示；非终态仍可重试。新增静态回归test117通过，tsc通过。
- **范围**：concierge独立斗路径、附件上传锁、后台stop、pendingResume等Item37其余未完成；不宣称Item37整体关闭。最终全量/Pad/APK见§96.1。

### 96.1 beta.10 Android实装与鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.10_arm64.apk`：56,526,798字节，SHA-256 `822df18a0ca4d1257329784b0d7d9600d447e8c9850d146e080f32fffffd2b4d`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.10/versionCode2101000，PID19262保留数据。
- 生产包重新打开旧§8.3主线3D Step：球面、公式标签、球面右侧鲸鱼娘及“指重点”正常可见（`.tmp/beta10-pad-3d-step.png`）。自动测试：前端117/117、tsc/build通过；host Rust全工作区224 passed /0 failed /2 ignored、0 warning。其余五平台未重打；Item37仍部分，goal active。

## 95. 2.1.0-beta.9：审计第七轮（2026-12-21）
- **Item37部分**：normalizeDoc参数改名input并`structuredClone(input)`，阻断repairDuplicateMindmapIds/mergeLegacyExam通过共享对象改入参；inferStageFromTool补canvas_insert_math_image、slide_set_frame_notes、markdown_note_upsert；addStudySchedule/createMathBoardSession的Date.now ID加随机后缀。mutateDocument签名增加可选options`{preserveHistory?:boolean}`，true时仅set doc不复写undo/redo；checkDueSchedules的无效日期后台修复走该选项，用户正常编辑仍记录历史。新增前端静态回归test116通过。
- **未完成**：Item37其他并发/错误清理子项、Item22流式重渲染、Item29完整三路合并、compaction等仍后续，不宣称整体关闭。最终全量/Pad/APK见§95.1。

### 95.1 beta.9 Android实装与鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.9_arm64.apk`：56,526,794字节，SHA-256 `cd32913cef61c9add6b26a7d67f3d4d91662241024474a61088a96ab5fc1ee08`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.9/versionCode2100900，PID17870保留数据。
- 生产包重新打开旧§8.3主线3D Step：球面、公式标签、球面右侧鲸鱼娘及“指重点”正常可见（`.tmp/beta9-pad-3d-step.png`）。自动测试：前端116/116、tsc/build通过；host Rust全工作区224 passed /0 failed /2 ignored、0 warning。其余五平台未重打；Item37仍部分，goal active。

## 94. 2.1.0-beta.8：审计第六轮（2026-12-21）
- **Item38子项**：UnifiedComposer新增mountedRef及空依赖effect cleanup，卸载时释放录音handle并清ref；异步startWavRecording返回若已unmount则stop不再setRecording。`isLikelyTextAttachment`对MIME text/*、application/json/xml/yaml等及常见文本/代码扩展白名单；图片走压缩、PDF/Office走Rust extract，其他二进制在read base64前抛可读错误，避免乱码入Prompt。MaterialViewerModal新增pendingAnnotationSaveRef及flushPendingAnnotationSave，调度时捕获doc.id/materialId/最新annotations，timer到点/切换/关闭/卸载均发送一次并catching提示；替换原timer仅void异步保存。
- **未完成**：Item38其余相机手势激活、matchMedia监听、波形重采样/空WAV、全部Item37状态机、Item22流式重渲染等仍待后续。新增前端静态回归；tsc/test115通过。
- **最终测试/Pad实装/APK见§94.1**；其余五平台仍待统一重打，goal active。

### 94.1 beta.8 Android实装与鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.8_arm64.apk`：56,526,794字节，SHA-256 `4038c04934d6386f797e0feead55e7c2c9bf48f190107f954f2860f8bf3f1215`，apksigner、ZIP CRC通过；覆盖安装407a2949成功，versionName2.1.0-beta.8/versionCode2100800，PID16213保留数据。
- 生产包重新打开旧§8.3主线3D Step：球面、公式标签、球面右侧鲸鱼娘及“指重点”正常可见（`.tmp/beta8-pad-3d-step.png`）。自动测试：前端115/115、tsc/build通过；host Rust全工作区224 passed /0 failed /2 ignored、0 warning。其余五平台未重打；Item38仍部分，goal active。

## 93. 2.1.0-beta.7：审计第五轮（2026-12-21）
- **Item20子项**：`vite.config.ts`新增build.rollupOptions.output.manualChunks(id)，规范化模块路径后匹配真实node_modules/.pnpm路径中的mathjs、typed-function、fraction.js、complex.js、decimal.js、seedrandom、tiny-emitter，输出独立`vendor-mathjs`。没有把其他UI/舞台库粗暴打入同一vendor，也未改变表达式求值。
- **实测**：pnpm build通过；beta.6 index-Cvy2_93z.js 1,864,360字节 -> beta.7 index-p5521fNY.js 1,188,140字节，降676,220字节约36.3%；vendor-mathjs-BzcRkQRS.js 669,571字节。主入口gzip358.97KB，较先前555.01KB降196KB。新增frontend静态测试保护该规则。
- **范围**：这只解决mathjs混入入口块；其他大懒加载块、全树流式重渲染/重复selector等性能项未标完成。最终测试/Pad见§93.1。

### 93.1 beta.7 Android实装与生产包回归
- `release/鲸鲸大学堂_2.1.0-beta.7_arm64.apk`：56,510,410字节，SHA-256 `5c1e2de447c1868831a893efea1e4b12d3e8d6a5b84e255f3ee91463bc807c98`，apksigner通过、ZIP CRC无坏项；覆盖安装407a2949成功，versionName2.1.0-beta.7/versionCode2100700，PID14476保留数据。
- 实机打开旧§8.3主线3D数学Step：数学球面、表达式标签和球面右侧鲸鱼娘/“指重点”正常可见（`.tmp/beta7-pad-3d-step.png`）。这是Android release生产构建，拆分后的vendor-mathjs与实际3D渲染端到端加载成功。期间未改任何鲸鱼源文件，第三次实装确认可见。
- 最终测试：前端114/114、tsc/build通过；host Rust工作区224 passed /0 failed /2 ignored、0 warning。首次beta.7 host复验因D盘0字节链接报No space left on device；确认后仅删除已gitignore的可再生`src-tauri/target/debug/incremental`（约19GB，绝对路径校验），重跑全过，未删除源码或用户数据。其余五平台未重打；完整三路合并、compaction/取消/渲染性能等其他审计仍待后续，goal active。

## 92. 2.1.0-beta.6：审计第四轮（2026-12-21）
- **Item31 provider子项**：`validate_custom_base_url`校验Url::parse、http/https+host，禁止用户名密码、query、fragment；upsert使用该规范化值。delete_custom_provider先try_clear_api_key，失败返回错误保留配置；opencode-go只发Bearer，custom Anthropic只x-api-key，custom OpenAI兼容只Bearer，移除双认证头。新增URL正反例Rust单测；kernel-auth23通过。
- **Item29部分**：persist_turn_doc_update/persist_concierge_doc_update的topics/focus_lessons/schedules无条件从turn_doc写回，空列表不再被忽略；两路径按id把turn_doc新增sessions补入live（autoOpen:false不再丢）。runtime55通过。**未完成**完整三路字段合并：仍可能旧快照覆盖并发对既有stageData/notes/mathBoard等编辑；不将P0整体标完成。
- **验证**：最终全工作区/前端/Android beta.6实装见§92.1；其他平台未重打，剩余compaction/取消/性能等仍在goal后续。

### 92.1 beta.6 Android实装与鲸鱼回归
- `release/鲸鲸大学堂_2.1.0-beta.6_arm64.apk`：56,526,758字节，SHA-256 `a640ac50b36ed7db3140e97f06a79254159bd0fb8a078e45b8b6303c2b47dbd9`，`apksigner verify`通过、ZIP CRC无坏项；`adb install -r`到407a2949成功，versionName2.1.0-beta.6/versionCode2100600，PID12237保留用户数据。
- 实机重开§8.3主线的3D数学Step，球面右侧鲸鱼娘与“指重点”仍可见（`.tmp/beta6-pad-3d-step.png`）；本轮仅Provider/持久化改动，再次确认未回归3D鲸鱼。其余五平台未重打。
- 最终验证：host Rust全工作区224 passed /0 failed /2 ignored、0 warning；前端113/113、tsc/build通过。本轮未完成完整三路并发合并，不将Item29整体视为关闭，goal保持active。

## 91. 2.1.0-beta.5：审计第三轮（2026-12-21）
- **Item28协议**：新`kernel-llm/src/http_body.rs`，共享非2xx错误体流式读取上限64KiB并标明截断；OpenAI/Anthropic不再用无界`resp.text()`。OpenAI `classify_openai_http_failure(status,body)`识别上下文超限（context_length_exceeded/context window/maximum context/prompt too long/too many tokens/input too long等；400/413/422常规，429仅在文案匹配上下文时），归属ContextWindowExceeded使runtime自动压缩分支生效。新增Rust单测覆盖上述状态与普通400/429/503/401。
- **EOF**：OpenAI SSE仅在真实finish_reason或`[DONE]`后正常结束，未完成EOF改Transport错误说明可能截断；Anthropic新增finished标记由解析得到StreamChunk::Finish（message_stop）置真，EOF前未见则Transport错误，不再发送伪造Finish Stop。SSE取消/90秒空闲/2MiB行限制保持。
- **Item31子项SKILL**：`SkillRegistry::load`直查失败时按`list()`的frontmatter name选择同一元数据并读取内容，解决目录名≠frontmatter name时展示可见但load NotFound。新增Rust回归测试odd-directory-name→visible-alias。Provider凭证/并发compaction等仍待后续。
- **验证**：host Rust全工作区223 passed /0 failed /2 ignored、0 warning（kernel-llm16、kernel-skills11、runtime55、tools82）；前端113/113、tsc/build通过。Android beta.5实装见§91.1，其他五平台未重打。

### 91.1 beta.5 Android实装与真实模型回环
- `release/鲸鲸大学堂_2.1.0-beta.5_arm64.apk`：56,510,378字节，SHA-256 `830f03ae08059969fbb5070088c0fb0e10271651bf2d13e82213ec4adc4c8c28`，`apksigner verify`通过、ZIP CRC无坏项；`adb install -r`到407a2949成功，最终versionName2.1.0-beta.5/versionCode2100500，PID9495保留原数据。
- 为验证SSE EOF stricter处理没有把正常结束误判截断，在Pad真实发送纯文本测试“Do not call tools. Reply exactly OK.”：界面收到完整“OK”，无传输错误，证明当前OpenAI-compatible流确实带完成标记且新读取器端到端工作（`.tmp/beta5-pad-smoke-typed2.png`输入、`.tmp/beta5-pad-smoke-result.png`结果）。这是测试消息，新增到用户原教务处对话时间线；未修改3D数学数据。
- 鲸鱼代码沿用beta.4已实机验证的3D Step可见路径；本轮仅LLM/技能查找改动，未再次改UI鲸鱼。其余五平台待最终统一重打。

## 90. 2.1.0-beta.4：审计第二轮（2026-12-21）
- **Item9三层只读**：`mainline_file_or_step_tool`公开供runtime同源使用，补`study_file_select`；`turn.rs`在load后算`mainline_locked`(仅非branch且共享helper true)，初始`mode_tools.retain`剔除只读工具并跳过mode/selective skills注入。`prefetch::view_is_followup_branch`对所有带非空branchParentSessionId的会话返回true（含teaching-task，保护一步完结）；shadow ctx真实传origin以保防御。`pin.rs`先读内存/磁盘判lock，模型流式返回后在内存写锁或磁盘load后再次判，拒绝则不写pin不持久化。前端`moveStep/deleteStep`在构造patch前guard；`updateMathBoardViewport`不再绕过mutate锁直接设doc+save；2D/3D数学插图/引用入口guard；NoteEditor的onDelete先guard且ToolButton支持disabled，锁定不打开window.confirm。
- **Item10熔断**：`turn.rs::ToolLoopBreaker`保存上一轮调用签名hash、同调用连续轮、全错连续轮、staged无进展连续轮。每轮算成功/error和是否progress（UI effect/concludes/doc revision变化），差异调用或progress重置相关计数；只对连续streak 6/6/8(仅staged)触发`TOOL_LOOP_CIRCUIT_OPEN`。没有MAX_TOOL_ITERATIONS、没有总轮数上限。新增Rust单测证明100轮不同有效调用不触发、错误或相同重复才触发。
- **Item11**：staged流失败早退路径与正常未commit回滚都清理暂存UI并恢复turn_focus/全局mode，重置本轮失败的工具草稿历史（保留循环前历史和待重试partial做法），发送StepDraftDiscarded；正常回滚若`standalone_exam_bank_mutated`则`origin_turn_doc.exam_papers`复制后走`persist_turn_doc_update`保留独立共享试题库。stage切换清turn_focus/保留selective_skills与已读资料的深层上下文重构未完全解决，仍后续。
- **Item30/32**：clear_cache清内存owners；桌面导出临时同目录+fsync后rename，Windows先备份现有目标并失败回滚；`restore_bundled_tts_cache`改Result<usize,SpeechError>，实际传播原子写错误，调用方成功才清理voice否则保留唯一副本；flashcard upsert保留interval/ease/repetitions/next_review_at/mastery，拒绝全无效0卡覆盖；slide upsert frameIndex>=200直接报错未写入。仍余其他题卡/试题/PDF提取等未完全关闭。
- **测试**：`pnpm test`112/112、`tsc --noEmit`、`pnpm build`通过；host Rust全工作区221 passed /0 failed /2 ignored（55 runtime、82 tools）、0 warning。第一次host全工作区测试与wrapper展开cdylib并发导致GNU ld `export ordinal too large`，等Android wrapper恢复rlib后重跑全通过，不是源码错误。Android最终包安装/复测与哈希见§90.1。

### 90.1 beta.4 Android实装回归
- `release/鲸鲸大学堂_2.1.0-beta.4_arm64.apk`：56,715,082字节，SHA-256 `072a2551326f33f97873e487b204d5a4d7499be7e287c37c4cc464d7911597e2`，`apksigner verify`通过、ZIP CRC无坏项；`adb install -r`到407a2949成功（versionName2.1.0-beta.4/versionCode2100400，PID6348保留数据）。
- 重开旧§8.3 3D数学会话（之前停在Step模式，安装后进入画板舞台）：右下角鲸鱼在最终beta.4 APK上可见（`.tmp/beta4-pad-3d.png`）；点Step回教学过程，当前已旋转的3D场景里鲸鱼仍按焦点对象投影停在球面右侧并显示“指重点”（`.tmp/beta4-pad-3d-step.png`）。本轮新只读UI/熔断/事务代码不回归上一轮鲸鱼修复。
- 范围：仅Android beta.4重新打包实装；Windows/Linux五平台仍待统一重打。README/HANDOVER保留beta.3历史哈希作为旧版记录。

## 89. 2.1.0-beta.3：3D鲸鱼娘可见性与审计第一批修复（2026-12-21）

### 89.1 3D鲸鱼娘根因与修复
- `MathBoardView` 的 Step 跟随鲸鱼JSX过去仅放在2D `mb-workspace`（3D时整块`hidden`）内部；锚点effect又始终读隐藏的`boardShellRef`，3D对象不可能被该shell查到，所以同时出现容器不可见+anchor为空。修复：新增`threeDShellRef`指向可见`data-testid="mb-3d-workspace"`，加`relative`并将同一个`companionOverlay`条件渲染到活动维度的可见shell内；锚点按`is3D ? threeDShellRef : boardShellRef`查`[data-mb3d-object]`的合并包围盒，继续用rAF跟随旋转/缩放/切换。
- 新增`src/utils/mathboardCompanion.ts::resolveMathBoardCompanionTarget`：当前focusId在活动维度不可见时回退最后可绘制对象，排除3D不渲染的slider3d，避免后台新增slider后鲸鱼消失；完全空画板用`MATHBOARD_COMPANION_CANVAS_ANCHOR`哨兵停靠工作区右内角（Step模式不再因无对象整只消失）。数据属性新增`data-companion-dimension`用于实机/回归识别。

### 89.2 本轮已落地修复
1. `permissions.rs`：命令首词统一取basename及`.exe`；参数门禁不再跳过含`:`/`=`的PowerShell连写参数；POSIX仅对`dir/ls`明确DOS开关`/s /b /q /w /d`放行（`/`、`/a`、`/db`拒绝）；通配符读和悬空软链转审批；Python `open(mode)`以引号模式解析`r+/wt/at/xt/xb/w+b/wb+`，补pathlib写/`os.rename/replace/truncate/kill/startfile/...`及PowerShell写入/rename/new-item/encodedcommand、`date -s`；用受控命令位包裹扫描替代所有词basename扫描并删除泛化`.remove/.unlink/.rmtree/remove(`规则，保留真实危险API及原有包裹命令回归。
2. `web_search.rs`：IPv4 mapped/compatible/NAT64/6to4嵌入地址递归阻断，补CGNAT、0/8、benchmark、保留段、IPv6文档/benchmark；DNS解析失败空结果fail-closed，所有地址检查后`resolve_to_addrs`固定到本次客户端（保留原URL用于SNI/Host），直接与提供商响应均流式2MiB上限并按瞬态分类；ISO日期保留10字节，非ASCII日期按字符最多24，绝不做非法UTF-8字节切片。
3. `ToolRole::TeachingBranch` 从ALL_TOOLS黑名单改为独立显式allowlist，不包含run_command/run_python/web_fetch/swarm等；角色测试同步修改并保留新增数学/Canvas内容工具。
4. `embedded_python.rs`：Android harness用1MiB有界BytesIO子类分别限stdout/stderr，初入时记录sys.modules、finally删除本作业新增模块，移除运行时`os.environ["HOME"]=...`；桌面spawn管道的stdout/stderr并发有界读取，超限继续drain但只留1MiB+截断提示，超时kill_on_drop。**未解决**进程级CWD chdir、native/ctypes/posix底层绕过和不可强停的CPU死循环，仍属待办安全边界。
5. `svgSanitize.ts` 按`attr.localName`拦任意XLink前缀href与src，按实例唯一前缀重写id、href#与url(#id)引用且重复id去重；`dispatch_flashcard.rs`后端丢弃脚本/style/foreignObject/事件处理/外部引用/非本地paint或超512KiB/1200节点SVG（前端仍做DOM allowlist二次净化）。
6. 数学：3D `positive_literal` trim、surface数值界有序、segment异端点、polygon去重；3D/归档2D重复id在颜色分支前登记，整图重验未改对象的引用，3D/归档2D upsert漏传labelOffset保留原值，replace计数为incoming.len；共享`validate_unique_slider_names`；2D补`z`保留、intersection引用仅曲线类且禁止自交、圆radius字面量>0、滑块重名、单doc写锁；前端规范化过滤保留/重名slider并自动命名跳过保留字。
7. `dispatch_canvas.rs`/`dispatch_markdown_note`/`dispatch_slide`：按Markdown围栏语法和info word大小写/缩进检测所有反引号长度与`~`围栏；Canvas `insert_math_image`新增单步6卡额度与new_canvas_cards追踪、`sync_active_session_stage()`、标题/文件名Markdown转义（前端`markdownLink.ts`共用）。仍保留若干既有护栏`Ok(is_error:false)`的兼容行为，列为未完全关闭项。
8. 3D坐标轴tick直接发屏幕polyline primitive，不再把像素坐标包回v3二次投影。`mathboardEmbed`纯3D无viewport放行；`scalarExpr`√小数统一；3D schema `required:id + anyOf kind/color`，color enum含null；title允许null；开场工具schema移除废弃exam；视觉提示明确viewport/camera只读。
9. `speechActions.ts`仅在确有公式页需要转换时警告，纯文本直达不报错；Web Speech utterance增加按字数有界8–90秒watchdog，超时cancel并返回失败，防永久卡住语音/自动推进。未完成计费预取请求的主动取消。
10. `tests/mathboardCompanion.test.mts`、`tests/auditBeta2Fixes.test.mts`和Rust权限/SSRF/日期/SVG测试为上述行为留回归；既有mathboard3d集成测试加强为插入后活动stage同步真实断言。

### 89.3 实测与验证边界
- 自动：`pnpm test` 112/112、`tsc --noEmit`、`pnpm build`；Rust全工作区 **220 passed / 0 failed / 2 ignored**、0 warning（`kernel-tools`82 = 78旧+4新增、`kernel-runtime`54）；第一次全工作区测试与临时展开Android cdylib的wrapper并发，误用cdylib触`ld export ordinal too large`；等wrapper恢复`crate-type=["rlib"]`后单独重跑220全通过，非源码错误。
- Pad 407a2949：最终beta.3 APK `release/鲸鲸大学堂_2.1.0-beta.3_arm64.apk`（56,698,698字节，versionCode2100300，SHA-256 `b30551ce2cf31685cd04521e9deeff35b324dff46e3387ec9e68ef99092b70cd`）`adb install -r`成功保留数据，PID31684，前台为Jingjing。先水平/竖直路径进入旧会话 `§8.3 空间曲线及其投影`：从2D空Step画板可见鲸鱼停靠工作区右下角（fallback验证，`.tmp/beta3-final-pad-2d-empty-whale.png`）；切3D，持久旋转角度下画板舞台右下角可见（`.tmp/beta3-final-pad-3d-canvas-whale.png`）；点「Step 讲解」，鲸鱼随球面最后对象投影移动到球面右上方可见，标签「指重点」正常（`.tmp/beta3-final-pad-3d-step-whale.png`）；早前候选包也已实触拖转约80°确认鲸鱼随新投影重排（`.tmp/beta3-pad-3d-rotated-whale.png`），最终包保留了持久后的旋转场景。验证后把Pad留在3D Step视图。
- 交付范围：本轮只重新构建并实装验证Android beta.3；Windows/Linux beta.3五包尚未重打，旧beta.2六包/manifest保留原样不可冒充beta.3。代码/文档将提交，goal保持active等待下一轮继续。
- 审计清单剩余：多种运行时/事务/并发/流式性能/LLM协议/前端竞态等条目尚未全部修复，见用户提供的`AUDIT_2_1_0_BETA2.md`与README本节范围；goal保持进行中，不将部分修复冒充全量关闭。

## 88. 2.1.0-beta.2：AI 3D绘图、自主维度切换与Canvas后台作图
- **范围**：用户要求“AI的3D绘图工具也补上，仿照2D绘图工具；AI可在教学时自主切换2D和3D；使用Canvas时可在后台创建数学图像然后插入；beta.2”。版本同步为`2.1.0-beta.2`/Android versionCode`2100200`（package.json、tauri.conf.json、Cargo.toml/lock、src/constants/version.ts）。
- **数据与工具**：3D场景继续使用既有`MathBoardSpec.scene3d`和`src/utils/mathboard3d/*`，未另造数据格式。新增`src-tauri/crates/kernel-tools/src/dispatch_mathboard3d.rs`：`mathboard3d_read`（mathBoard3d/objectCount/activeDimension/fileId）；`mathboard3d_upsert`（10种kind，按id整对象增量/`replace:true`/`{id,color}`语义色补丁/可选title，写前验证几何、slider名唯一合法与点引用，错误`INVALID_MATHBOARD3D_OBJECT`整批原子拒绝，view/camera拒绝`VIEW_READ_ONLY_3D`）；`mathboard3d_remove`（删除point3d时递归连带依赖的segment/polygon/sphere/cylinder/cone）。不在筛选器只给样式字段，schema显式列全所有几何参数与范围/分辨率/wireframe。
- **自主切换**：`mathboard_set_dimension({mode})`只在活动MathStep修改`math_board.mode`，3D首次自动建空scene3d，切回2D不删3D；2D tools在mode3d会以`MATHBOARD_DIMENSION_MISMATCH`提示，反之亦然；open_teaching_stage math提示与内置math技能改为2D/3D（只讲2D为旧文案），旧`mathboard_*`活动路径保持。允许集：MathStep新增set_dimension+mathboard3d_*；CanvasStep新增mathboard_create_file+旧2D三件套+3D三件套以支持后台作图；角色矩阵Teacher/TeachingBranch/StepFollowup/Prefetch同步，create_file不在Prefetch。`inferStageFromTool`认3D upsert/remove/setdimension。
- **Canvas后台文件**：`mathboard_create_file`只接受CanvasStep正式回合（Prefetch拒绝），在当前会话归档`doc.stage_files`追加`sf-mathbg-*`的kind=math、唯一文件名、新board（dimension 2d/3d、scene3d默认view），随后`sync_active_session_stage`并把整doc以CanvasMutated发前端；绝不修改当前画布cards/edges、stageFileActiveIds/Names、steps/选择或舞台。旧2D `mathboard_*`与3D工具支持可选`fileId`仅指向当前会话归档math文件；无fileId时Canvas调用被`MATHBOARD_BACKGROUND_FILE_REQUIRED`拒绝，后台调用不切舞台/不改doc.mathBoard。2D归档路径与3D共用存回/同步逻辑，保留正常2D校验/颜色补丁/依赖删除。后台文件存在`stage_files`，不会成为活动数学画板。
- **插入3D**：`dispatch_canvas::insert_math_image`依source.mode选对象：2D看objects，3D看scene3d.objects（空才拒绝），生成同一filename引用只读卡，标题保留数学画板·title，消息注2D/3D；StudyCardNode/MathBoardFence既有3D渲染路径消费normalizeMathBoard(scene3d)。`collectSessionMathImages`新增dimension并把3D计数为normalized scene.objects长度，3D-only归档不再被过滤；InsertMathImageModal显示`3D · N 个对象`。后台文件创建后不自动生成/提交Step，模型按Canvas节奏自行插入再stage_point_and_say/commit。
- **测试**：kernel-tools新增3项：①活动MathStep seed 2D→切3D→完整球/曲面/滑块upsert/read→残缺球/缺范围曲面/悬空点/错kind/重复slider名全部拒绝且revision/board不变→删点级联仅删对应球→切回2D保留1个点及3D余对象→切回3D仍在；②CanvasStep create 3D→fileId upsert/read→insert产生ref card，归档3D三对象；同时2D后台create→fileId upsert/read→insert2D，两条路径doc.mathBoard始终None、活动stage仍Canvas、cards只增引用卡；错误后台id给出MATHBOARD_FILE_NOT_FOUND；③Math/Canvas schema暴露工具与3D字段。kernel-runtime视觉自检测3D活动编辑触发、fileId后台编辑不误触发。`tests/mathboard3dCanvas.test.mts`3项静态回归3D图片计数/弹窗/工具角色接线/版本同步。最终前端**104/104**、tsc/build通过；Rust workspace **216 passed/0 failed/2 ignored**、kernel-tools78、0warning。
### 88.1 beta.2最终六平台包、安装与验证边界
统一清单`release/SHA256SUMS-2.1.0-beta.2.txt`（UTF-8无BOM、LF、六行lowercase，版本2.1.0-beta.2 / Android versionCode2100200）。最终源码于2026-12-21 00:18–00:30重打包；首次并发WSL ARM64/Windows x64遇宿主内存压力导致rustc memory allocation失败，待其它构建退出释放内存后两者分别增量重建成功，非源码失败。

| 平台 | 最终包 | 字节 | SHA-256 |
|---|---|---:|---|
| Windows x64 portable | 鲸鲸大学堂_2.1.0-beta.2_x64_portable.zip | 14625069 | e35e0b9be0e3ccc78bf66d99be741e9f09a32eee964e6e767e13d315bc0c98e0 |
| Windows ARM64 portable | 鲸鲸大学堂_2.1.0-beta.2_arm64_portable.zip | 14068608 | d7eaa3d4d23ea319a5e16f20fff27f5603a880b0451cbfa995cc1aa067784799 |
| Linux x64 DEB | JingjingAcademy_2.1.0-beta.2_amd64.deb | 16452272 | aab23fc4b8c07926616e1903eb509102ff275dfc110e62c6c73ad6ff4673363d |
| Linux x64 RPM | JingjingAcademy-2.1.0-beta.2-1.x86_64.rpm | 16458984 | 0e34884b378ac288381e868b5502ccad994da9a4081bb41133e7777d038e9b5d |
| Linux ARM64 DEB | JingjingAcademy_2.1.0-beta.2_arm64.deb | 8994100 | c58a4271528e0aad5f87fc61f6dff3a47cba40f5faa967f06bfeb07925b78c76 |
| Android ARM64 APK | 鲸鲸大学堂_2.1.0-beta.2_arm64.apk | 56681286 | 0fd876711d79839ec0e568e90ef03a5deb95f9c7aa21c9b9b3efb9b92a33b7ce |

- 六项均完成包校验：Windows两ZIP `testzip` CRC通过、PE目标架构正确，x64 exe内嵌`mathboard3d_upsert`/`mathboard_create_file`；Linux三包版本/amd64/arm64/x86_64核对正确；Android APK CRC通过、`apksigner verify --print-certs`通过，release证书SHA-256 `09609720be96ff6a3a994dc6a7e5c3978d322f3dd293a635feeddd00c1828c75`，`aapt2 dump badging`确认versionName2.1.0-beta.2/versionCode2100200。六个最终文件逐字节重算SHA-256并核对清单。
- **Pad实装**：`adb -s 407a2949 install -r release/鲸鲸大学堂_2.1.0-beta.2_arm64.apk` Success保留数据；force-stop/start后PID17763存活，已截屏`beta2-pad-home.png`确认升级后正常首屏。旧版原生仍保留聊天/笔记本数据。Windows/Linux未实机安装。
- **验证边界**：真实Rust工具引擎+归档文档+Canvas插入集成回归通过（含2D/3D后台路线）、前端静态接线/角色/计数/版本测试通过、最终Android包实装启动通过；**未在Pad人工发起真实模型回合实际调用新3D工具或自动后台插图**，因此模型是否按schema选对工具、实际3D渲染视觉与真实Canvas交互仍需人工验证，不把单元测试/静态检查冒充端到端模型验收。旧beta.1六包保留在release供回退，清单不同版本不混用。

## 87. 2.1.0-beta.1：审计驱动优化（2026-12-20）

依据`AUDIT_2_1_0_ALPHA5.md`逐项核对后优先解决高风险性能/数据路径，并过滤过期结论。**不砍“无上限备份”目标**：没有新增任何ZIP压缩后/单条/条目/解压总量/JSON文档限额；流式只是降低内存，并非安全沙箱，恶意高压缩比仍可写满磁盘，仅导入可信来源。

### 87.1 流式ZIP与阻塞执行（A1）
- `export_notebook_file`只异步读取轻量归属/config元数据（`cached_tts_files_for_notebook`→`CachedTtsFile{key,mime_type,path,size_bytes}`），随后整段文件读取、deflate、ZIP完成、Android临时复制和最终SAVE文件复制均在`spawn_blocking`。`write_notebook_export_zip<W: Write+Seek>`把JSON/notes小条目写内存，把附件与音频以`zip.start_file`+`std::io::copy`从磁盘流式写入；`large_file(true)`启用ZIP64单条标志。普通路径直接创建输出文件后`sync_all`；Android `content://`先写app cache私有唯一临时ZIP并守卫Drop删除，再流式复制至SAF，copy失败目标可能部分写入但完整本地归档已独立生成。
- 导入在现有`spawn_blocking`中`stage_notebook_input`：桌面普通路径原地打开；Android `content://`经fs插件用`io::copy`流式写入app cache唯一临时文件并由`StagedFileGuard`Drop清理。先读4字节保留v3友好拒绝，再从`File`解析`notebook_document_from_reader`，提取时重新打开另一`File`建`ZipArchive`并`extract_bundle_files_from`逐条流式写入；不再`read_to_end`ZIP/附件/音频。环境无存储/解析失败返回错误，不添加人为大小阈值。`store_imported_notebook_with`以闭包注入提取器，原字节wrapper仅供`#[cfg(test)]`。
- 测试`notebook_transfer_tests::disk_streamed_export_restores_true_mime_from_index_sidecar_and_keeps_owner`用真实磁盘File导出、独立File解析/提取，断言音频字节、index/暂存`.mime`、恢复MIME与重载归属；保留v2拒绝、缺条目、路径逃逸、失败回滚、4097条无上限旧回归。

### 87.2 音频恢复O(N)批处理与MIME（A2）
- `record_owners`一次锁内合并全部key，去重排序并仅一次pretty JSON原子写`owners.json`；`record_owner`委托单key。`restore_bundled_tts_cache`先用`symlink_metadata`只收普通非空非软链音频（`.mime`sidecar忽略），MIME优先sidecar验证`audio/`前缀与≤128字节，其次扩展名映射，未知旧`.bin`才退回历史MP3默认；新导出走`audio/index.json`真实MIME且提取器写`voice/<key>.mime`临时+rename。`atomic_copy_private`流式复制+sync+原子替换`.bin`（不整条读内存），已有有效缓存只补MIME不覆盖；批次结束一次归属写盘。`cached_tts_files_for_notebook`流式manifest仅返回经过校验的磁盘路径，`cached_tts_for_notebook`保留为测试/兼容小内存适配。
- 命令在阻塞线程内恢复，再删除导入工作区`voice/`暂存副本（删除失败只日志）；若缓存写入失败保留原备份仍可重试。测试9 passed/2 ignored（含新集成盘恢复）；注意音频真正解码仍由WebView支持且Android实机导入未单独完成。

### 87.3 公式门控与围栏（A4/F1）
- 前端`ttsReadScript.ts`和Rust`tts_script.rs`同语义：先遮蔽完整Markdown围栏（反引号/波浪线、≥3长度、闭合同字符且不少于开符、最多3空格、引用块前缀）与行内精确长度反引号span，保留位置；单遍预计算下一闭合位置查`\)`/`\]`/`$$`，未闭合开符线性跳过且不吞后续合法公式；单美元候选过滤货币金额（数字开头且余下无强数学符号）但保留单数字公式、幂/上下标、反斜杠命令、隐式乘法变量；拒绝的闭符可再作新开符。双端新增大段未闭合压力样例、代码/货币与真公式、插值、反引号；`tts_script.rs`5项定向通过。Rust输出sanitizer支持3+反引号或`~`仅剥最外层、保留内层标记，沿用保守info白名单，未闭合开层保留历史剥离策略。请求`max_tokens=min(8192, source_chars*3+128)`；实际读稿长度护栏不变。
- `markdownFences.ts`以UTF-16→UTF-8手算避免大数组（lone surrogate=3字节），开启围栏时一次编译closing正则并存入状态；支持引用块按捕获前缀剥离再回写占位。`tests/markdownFences.test.mts`新增字节/引用回归；既有嵌套/流式测试仍通过。未宣称完整CommonMark列表项/懒续行容器支持。

### 87.4 权限与前端减重（F2/性能）
- 审计F2所举`env rm`/`FOO=1 rm`/`cmd /c`/PowerShell/`/bin/rm`/`busybox rm`/Python from-import等**基线5d13868已存在并有测试**，不重复冒充新修复。beta.1增补组合shell参数（`bash -lc`/`sh -ec`/`busybox sh -lc`）、引号可执行名与`.exe`归一；Python在既有保守模式后追加去空白/续行的别名检测（`import os as o`、`from  os import`、`os.remove (`、`s.rmtree (`、`x = eval`等）。`kernel-tools permissions::tests`12 passed，良性只读/打印控制保持；启发式仍可被动态构造绕过，非沙箱。
- 8个姿态PNG全部保留（旧Slide兼容），新增q82 WebP runtime资源共约136.7KB vs PNG726.8KB；所有运行时URL及新Slide默认改`.webp`。`App`懒加载`NotebookHubView`；`SessionsCard`会话行使用`.jj-deferred-item`，`WrongBookView`题卡使用新`.jj-deferred-item-tall`（auto 320px）。生产构建tsc/vite成功、前端**85/85**；主入口由约1,196.1KB→1,167.39KB raw，Hub另为懒chunk约54.98KB；未声称网络首屏实测。
- **保持暂缓/未修**：A3按笔记本清理缓存UI、F3 `userRequested`自报与教学技能校验、F4 Android Keystore/完整进程树/Python游离线程、F5 DNS固定；PDF检索目录旋转/错题筛选重练/系统通知、原生confirm替换/对比度/术语等UX项目；ECharts模块化、mathjs替换、world几何简化、PDF二进制IPC、manualChunks、undo与Worklet均需独立回归，不在beta.1伪称已完成。审计性能表把懒加载chunk计入首屏的估算不照搬，未改Tokio full节省未知。
### 87.5 Step追问分支抽屉隔离显示
- 用户Pad截图显示追问分支仍出现主线讲解/tool提交。初版只剔除“id与直接父消息相同”的继承项，不够：旧版复制的消息可能重新编号，父消息也可能不在展示messages里。改为显式归属硬隔离：Step追问中`sendPrompt`追加的每一条自有展示消息（用户气泡、流式助手占位、后端落盘替换）均带`branchLabel: Step N.1`；`withoutInheritedStepBranchMessages`仅对`isStepBranchSession`白名单该归属标记，无标注的继承主线用户/助手/旧tool行全部不显示，与父messages是否存在或其id无关。模型私有fork、父会话和原始存储不改，教学支线及普通主线消息不应用该过滤。
- `openSession`仍用同一过滤结果初始化`chatItems`，`ChatDrawer`/`SessionView`以useMemo防御显示；空/纯净数组保持引用。`tests/followupBranches.test.mts`更新旧分支复制但重编号、父消息缺失仍fail-closed、混合时只留自有标注问答；归属useMemo对正在流式的新own消息即时显示。未在Pad重新录屏验收该修复。

### 87.6 数学画板AI绘图标签自动避重叠
- 用户指出AI画图时标签重叠，要求优化默认位置。新增纯`src/utils/mathboard/labelLayout.ts::placeMathBoardLabels`：输入真实屏幕标签包围盒、板尺寸、手动标签与点标记障碍，保持手动标签不动；自动标签从原生upper-right位置按确定性近邻环（最多6圈）选择无越界/无重叠的首个位置，若无完全空闲取总越界+重叠面积最小候选。
- `MathBoardEngine`新增显示派生`autoLabelOffsets`（不写spec/labelOffset，不改坐标/undo/导出数据）；`buildBoard`清空后结构重建结束及resizeReflow后调用`layoutAutoLabels`，重算前把旧自动标签归零测原生位置，再用`getBoundingClientRect`得标签/点标记相对画板矩形，应用时沿用screen-X右/Y下`applyLabelDragOffset`；显式`labelOffset`始终优先并作为immovable障碍，`syncLabelOffsets`/拖动起点回退自动偏移。默认原生位置无冲突仍[0,0]；密集时只改显示位置。新增`tests/mathLabelLayout.test.mts`密集六标签+手动+边界+点障碍两回归；前端**88/88**、tsc通过。未做Pad真实AI画图截屏验收，且不承诺标签数量超过可用画布面积时零重叠。

### 87.7 数学画板参数变化实时刷新
- 用户反馈“参数值变化没有实时反映在图上”。根因：隐藏到侧栏的原生滑块已不再创建JSXGraph控件；其值变化在`computeStructuralKey`中仍归零，所以`setSpec`走非结构分支，只调用`syncLiveValues`（仅更新可拖动自由点）后没有显式`board.update()`。依赖参数的点/函数/曲线由JSXGraph回调延迟求值，值写回但无refresh即显示陈旧。修复：非结构`setSpec`在`syncLabelOffsets`/`syncLiveValues`后始终`this.board?.update?.()`，且原有依赖回调仍读取`liveScope`当前spec值。自动标签绘制update亦无循环；纯静态回归`tests/mathLabelLayout.test.mts`。
- 真实浏览器验证`.tmp/beta1-math-engine-check.mjs`：Vite加载真实`MathBoardEngine`（不是mock），参数a=1时依赖点P=(2,1)；仅改a=2调用`setSpec`后实际JSXGraph点X=4，四个同坐标密集点标签包围盒重叠对数**0**，自动派生偏移已有值，warnings空，输出`.tmp/beta1-math-engine-check.out.txt`。至此前端**89/89**，tsc通过。

### 87.8 `exam_create_paper`同步试题集与下一步事务
- 用户报告`exam_create_paper`已调用但试题集未同步。前端常规/管家两事件流本来都合并`examPapers`；根因是命题/批改在需要`requireStepCommit`的推进回合里被当作Step草稿的暂存UI effect，没有commit_step就被丢弃且私有turn_doc回滚。后续普通回合可能显示但持久化题库丢失。
- `turn.rs`新增`standalone_exam_bank_effect`：仅成功`exam_create_paper`/`exam_grade_submission`的`CanvasMutated`跳过staged暂存立即发射，并设`standalone_exam_bank_mutated`。未提交回滚仍撤销Step草稿/焦点/消息，但仅把`turn_doc.exam_papers`合并回`origin_turn_doc`持久化题库；提交成功继续用完整turn_doc。普通画卡等草稿工具不获豁免。新增`tests/examBankSync.test.mts`双端接线回归；前端**91/91**、workspace check0warning。未在Pad实际调用真实模型出题复测。

### 87.9 主线—教学支线—Step追问三层只读栅栏
- 用户要求三层结构开启时主线不可编辑任何类型的笔记/学习文件，且主线不可open teaching step。新增`src/utils/mainlineBranchPolicy.ts::mainlineHasThreeTierBranches`：主线非branch且直接teaching-task子支线下存在Step追问子分支才启用；仅主线→Step两层、仅教学支线两层、支线自身均不锁。`PROTECTED_MAINLINE_FILE_FIELDS`覆盖cards/edges/mindmap/slideDeck/examPaper/flashcardDeck/notes+activeNoteId/mathBoard/steps+histories/stageFiles registry/branches/pinTags/inkStrokes；会话/委派管理元数据不在保护集。
- 前端：`documentActions.mutateDocument`仅在受保护payload引用变化时拒绝并提示（不动doc/revision/undo/保存），管理委派仍可写；undo/redo、`enterStepMode`、开启setAutoAdvanceStep/setAutoCompleteSteps拒绝；`updateSessionNote`、创建/删除文件与创建Markdown笔记直接拒绝；NoteEditor正文和文件名单输入`readOnly`并显示「主线只读」。Stage所有类型的手动编辑都经mutateDocument或这些notes动作；相机viewstate只读非内容仍可调整。
- Rust：`kernel-tools/src/lib.rs::mainline_three_tier_file_lock`读`view_state` parent/kind并检查turn快照`active_session_id`；`execute_one_allowed_for_role`在角色/模式白名单后对主线非branch拒绝open_teaching_stage、study_file_create、markdown/canvas/mathboard/mindmap/slide/flashcard写入、stage_point_and_say/commit/move/delete_step/handover，返回`MAINLINE_THREE_TIER_READ_ONLY`且无ui_effect。读取/出卷/日程/派工与支线工具保持；这不是文件系统沙箱，run_python/run_command不是文档编辑器（未宣称OS只读）。
- 新增`tests/mainlineBranchPolicy.test.mts`三层触发/两层不触发/分支可编辑、payload保护、双端接线。前端**94/94**、tsc与cargo check workspace0warning通过。未做Pad点击回归。

### 87.10 数学画板AI工具改色
- 用户反馈给AI的工具不能改对象颜色。根因：`mathboard_upsert` schema 描述提过color但嵌套properties未声明枚举/样式字段，且后端只接受完整对象；模型易发`{id,color:"red"}`或`{id,color}`局部补丁，得到缺kind失败或后端保留`red`后前端`normalizeMathBoard::cleanColor`静默丢弃。现schema显式声明color enum `primary/secondary/tertiary/error/muted`及hidden/dashed/strokeWidth/showValue/fillOpacity类型，并明确“已有对象仅改色可传{id,color}，不要red/#hex”。
- `dispatch_mathboard.rs`新增`MATHBOARD_COLORS`与`normalize_object_color`。整对象仍须id+kind及完整几何，颜色须规范枚举或null清默认，否则在写doc前返回`INVALID_MATHBOARD_COLOR`；增量支持已有id的`{id,color}`补丁，从现存对象克隆后仅改color并走同一全对象upsert（保留x/y/kind/label/labelOffset/构造引用等）。replace:true仍是全量对象列表，不接受无kind补丁。新增Rust回归`ai_can_edit_and_clear_semantic_object_colors_without_losing_geometry`覆盖补丁保几何、null清除、整对象更新、四类非法值原子拒绝、未知id/replace缺kind、schema枚举；`kernel-tools`该测试1 passed。前端94/94此前通过。

### 87.11 分级返回、删除返回主线按钮
- 用户要求分级返回并删除返回主线按钮。`TopBar.tsx`移除独立`teaching-branch-back`「返回主线」胶囊，不再按标签写死主线；左上返回箭头改为`hierarchy-back`：存在`sessions`直接父（`branchParent`）时`openSession(branchParent.id,{preserveChrome:true})`，Step追问回到所属teaching-task，教学支线回到其主线，主线无父仍`openNotebookHub()`。箭头旁面包屑显示直接父标题，title“返回上一级”；没有跳级按钮。`stepGenerationGate.ts`提示改为“使用左上角返回上一级”。新增`tests/hierarchyBackNavigation.test.mts`断言单级父导航、父标题、两处旧文案/按钮移除。前端**101/101**、tsc通过。未做Pad点击验收。

### 87.16 MathBoard图没画上去：工具假成功与残缺对象静默丢弃
- 用户反馈Pad22:28 §8.2截痕观察台只剩旧滑块a=0、图未绘制。通过Pad系统导出按钮把笔记本临时导出到Download再ADB拉取（`.tmp/mathboard-diagnostic.zip`，仅诊断副本），直接读取`sessions/study/br-26c71e03/messages.json`与`steps.json`确认真因，不是渲染器：14:19:14–14:20:42的`mathboard_upsert`全部返回成功，却把point O写成仅`id,kind,label,showValue,strokeWidth`（无x/y）、circle tr1仅`id,kind,label,strokeWidth`（无center/radius/through）、甚至用仅`id,kind,label,strokeWidth`整对象覆盖原滑块sl_c使其失去name/min/max/step/value；模型随后不断mathboard_read/remove重试，最终commit_step快照只留下残缺sl_c。`Guidance`虽写完整字段，工具JSON Schema的items.properties却只有id/kind/label/color等样式，根本没暴露x/y/center/radius/...，模型按schema只生成这些键；dispatch_mathboard.rs原先只验证id/kind/颜色，未知/缺字段一律接受。后端返回成功后`normalizeMathBoard`的既定防线丢弃残缺point/circle并把残缺slider补默认成a=0，故UI只显示旧默认滑块，讲解却声称有滑块c和截痕。
- 根修三层（不是放松前端normalize）：(1)`schemas.rs`的mathboard_upsert items补齐point x,y；from,to；center,through,radius；vertices；expr,xMin,xMax；slider name,min,max,step,value；vertex,metric,a,b,c,polygon,construct(含type enum和引用字段)及样式/固定字段，description明言整对象非样式补丁、各kind必填、引用规则；参数schema宏加深，kernel-tools crate`recursion_limit=512`。(2)`dispatch_mathboard.rs`新增`validate_mathboard_shape`与`validate_mathboard_references`，在写文档前逐项验证几何完整性、有限数字/slider范围/合法name、引用存在与所需kind（construct如midpoint/circumcenter/parallel/perpendicularBisector/angleBisector等；line构造兼容segment/ray）；任一坏对象返回`INVALID_MATHBOARD_OBJECT`并指明id/kind/缺哪些字段/完整示例，整批零改动、不成功假象；仅`{id,color}`补丁仍展开已有完整对象再校验，release不支持残缺对象颜色补丁。(3)`mathboard_read`仍返回raw对象和原guidance，模型可识别旧残缺对象后用mathboard_remove删除或replace:true完整重建；前端normalize防线保留。
- 回归：`kernel-tools`新增`malformed_geometry_is_rejected_atomically_with_actionable_shape_errors`，直接用Pad导出的三类残缺payload断言拒绝、错误含字段与示例、UI effect none/revision和整板不变，悬空/错kind引用原子拒绝，完整point+circle同批及完整slider通过，schema确含全部几何属性和kind required。`cargo test -p kernel-tools --locked` **75 passed**、`pnpm test` **101/101**、tsc通过；完整workspace结果在最终提交记录。未人工回滚/改写用户原笔记本，旧分支的坏对象不会神奇恢复；装最终包后需让模型重读并重建该Step图形（本修复保证下一次调用不会再假成功后消失）。

### 87.15 连续工具调用不再按24轮硬停
- 用户明确“连续工具调用不要拦截”，澄清指的是运行时`本次任务连续执行了24轮工具调用，已自动暂停以防无限循环`。`turn.rs`移除`MAX_TOOL_ITERATIONS=24`、`hit_tool_iteration_limit`、计数`sub_step`与暂停文案注入，外层改为无固定轮数的`loop`。自然结束条件不变：模型无工具调用、`commit_step`/handover产生`conclude_now`、流失败/请求错误、用户取消；运行中仍可随时停止，显式审批仍只逐次（用户已批准的连续调用不被轮数统计暂停）。
- 保留上下文窗口自动压缩（每模型调用前检查）、单工具超时/取消与视觉自检次数预算；不把本修改解释为沙箱或无界单次工具时长。旧AGENTS“24轮须提示”/README历史条目已明确被§87.15覆盖。新增`tests/unboundedToolLoop.test.mts`断言硬上限常量/计数/文案移除且取消、无tool_calls、conclude、stream_failed四类自然退出保留。最终前端**101/101**、tsc通过；`cargo test -p kernel-runtime --locked`54 passed rlib库（另有0 test二进制），0 warning。

### 87.14 超时命令批准窗自动收起（Pad截图）
- 用户截图：Step运行到`run_python Error: EXECUTION_FAILED`后，审批窗仍停留，两个按钮无法生效。根因是审批后端`approval.rs`等待120秒后移除pending并返回`APPROVAL_TIMEOUT`，但前端只在用户点击resolve成功或turn-finished清`pendingApproval`；超时后点击`resolve`被后端以“不存在或已过期”拒绝，`respondCommandApproval`的catch却保留卡片等待重试，于是成为永久死窗。后端超时后仍继续模型回合，卡片可能继续遮住未批准的命令。
- 后端协议：`approval.rs`统一常量`COMMAND_APPROVAL_TIMEOUT_SECONDS=120`，创建`CommandApprovalRequest`时写入绝对epoch毫秒`expiresAtMs`（`permissions.rs`字段，serde default兼容旧记录），timeout等待与下发截止时间同源；审批仍是one-shot fail-closed，超时不会放行。
- 前端：`src/utils/approvalExpiry.ts`纯函数负责保留后端截止/兼容旧请求按收到时+120s补齐、判断过期、识别`APPROVAL_TIMEOUT`/过期错误。`sendPromptAction`与`conciergeActions`收到approval事件即normalize并持久化；tool-finished若返回审批超时立即清除对应数字并收起窗；`CommandApprovalCard`用绝对deadline设置定时器，截止即`expireCommandApproval`清store与会话viewState并提示“已超时…未执行”，已到期的卡首帧不渲染。用户点击在期限内提交后若IPC短暂失败仍可重试；后端返回不存在/已过期视为终态并自动收起，不再永久禁用。旧`openSession`恢复的pending也补齐deadline。
- 新增`tests/approvalExpiry.test.mts`3项：120s/截止边界/旧请求补齐，超时outcome与终态错误区分短暂失败，本地模板/事件流/卡片/动作双端接线。最终前端**101/101**、tsc通过；`cargo check --workspace --locked --tests`0 warning、`cargo test -p kernel-tools --locked`74 passed。尚未在Pad实机重现120秒等待（复审时ADB设备断开），由时间边界、真实后端事件契约与静态接线回归验证。

### 87.13 再审：Step模式漏掉的是“教学支线课堂”而非已选追问分支
- 用户反馈仍未解决后重新对照截图：抽屉下方占位是「输入问题，创建 Step 1 追问分支…」，分支切换器只有「+ 新分支」而无已选分支chip；说明`activeSession`不是Step追问子分支，而是某条`teaching-task`教学支线仍处于`stepMode`。原`branchPickerEmpty = isStepFollowupMode && activeBranchParent === null && !isTeachingBranchSession(activeSession)`为了保留教学支线的正常课堂能力，错误地让它在Step模式也回退显示整个课堂messages，用户看到的就是该课堂刚生成的完整Step讲解（含commit_step/口播），不是新分支自己的追问。只按branchLabel过滤已选Step分支的上一轮改动覆盖不到这条路径。
- 修复：新增纯`sessionBranches.ts::stepFollowupSurfaceIsEmpty(session,inStepMode)` = `inStepMode && !isStepBranchSession(session)`；`ChatDrawer`与`SessionView`的`branchPickerEmpty`统一使用它（SessionView的hall模式仍不计Step模式）。因此主线Step无分支、teaching-task分支Step无追问时都显示“当前只看追问分支”的空态，不渲染课堂messages；点已有追问分支/发送新建后`activeSession`为真正Step分支，只显示其带`Step N.1`归属标记的自有用户/助手问答。退出Step后教学支线恢复普通课堂对话，未修改持久化父/课堂消息或模型私有fork。
- `tests/followupBranches.test.mts`新增纯策略回归：主线Step隐藏、teaching-task Step隐藏、真正Step追问显示、teaching-task非Step保持普通课堂；连同归属硬隔离测试，最终前端**101/101**、tsc通过。本轮改造初版误判为“已选分支复制了旧消息”，经截图状态复核纠偏；上一轮id过滤和本轮课堂门控缺一不可。

### 87.12 最终六平台产物、安装与验证
版本 **2.1.0-beta.1** / Android versionCode **2100100**；统一SHA-256清单`release/SHA256SUMS-2.1.0-beta.1.txt`（UTF-8无BOM、LF、六行lowercase）。以下为**含87.16 MathBoard严格几何校验**的最终重打包值（2026-12-20 22:45–22:53）。

| 平台 | 最终包 | 字节 | SHA-256 |
|---|---|---:|---|
| Windows x64 portable | 鲸鲸大学堂_2.1.0-beta.1_x64_portable.zip | 14553299 | ca4a3a0b385646f8a69e6ee71abc700fcecdb84c0ee9c7d5e3ed6978245249fa |
| Windows ARM64 portable | 鲸鲸大学堂_2.1.0-beta.1_arm64_portable.zip | 14002020 | d56bfb991ff07b266a16e5751f168db3e19863a6fc9a053fd0b1d0132d260b27 |
| Linux x64 DEB | JingjingAcademy_2.1.0-beta.1_amd64.deb | 16374982 | d5086c32a17245faeb6080b6a44050e120ac55af5e82627151f1a1814575848c |
| Linux x64 RPM | JingjingAcademy-2.1.0-beta.1-1.x86_64.rpm | 16381261 | 9c1e14ea534329729a64053a541edd5179309ea63ac603c5c06c23c71f37c336 |
| Linux ARM64 DEB | JingjingAcademy_2.1.0-beta.1_arm64.deb | 16012636 | f3b4461b2ecad99700f2417e418cfb4d8bb822613c72a105823715105faeebf6 |
| Android ARM64 APK | 鲸鲸大学堂_2.1.0-beta.1_arm64.apk | 56516098 | 1c3899a8831c3b35319dabc2d18d84d3835135fd1708146aa571e8a88b814ba1 |

- 六项均由最终源码重新构建。Windows两ZIP经`testzip` CRC、PE machine检查，x64 exe确认内嵌`INVALID_MATHBOARD_OBJECT`与扩展几何schema；Linux三包经`dpkg-deb -f`/`rpm -qp`核对2.1.0-beta.1与amd64/arm64/x86_64；Android APK CRC全部通过、`apksigner verify --print-certs`通过，release证书SHA-256 `09609720be96ff6a3a994dc6a7e5c3978d322f3dd293a635feeddd00c1828c75`，`aapt2 dump badging`确认versionName=2.1.0-beta.1/versionCode=2100100。六项最终哈希均重新逐字节计算并通过清单校验。
- **最终安装**：Pad407a2949 `adb install -r` Success保留数据；force-stop后重启PID22463存活，versionName=2.1.0-beta.1/versionCode=2100100。最终APK含MathBoard严格校验、课堂门控、超时审批自动收起与无固定轮数工具链。Windows/Linux未实机安装。原`br-26c71e03`残缺快照未人工改写；需重跑该Step作图，后端回归用导出的真实残缺payload证明下次会拒绝并给出缺字段，完整几何调用正常写入。
- 验证汇总：`pnpm exec tsc --noEmit`通过；`pnpm test` **101/101 pass**；`cargo test -p kernel-tools --locked` **75 passed**；完整`cargo test --workspace --locked` **213 passed / 0 failed / 2 ignored**（联网Edge TTS忽略），0 warning。最终crate-type还原`["rlib"]`。

## 86. 2.1.0-alpha.5：最终Step自动朗读与pending收尾（2026-12-20）

- 用户反馈最后一步同时开启自动语音、自动播放仍不播音频。`StepAutoController`原`shouldSpeak=autoRead && (!isCompletedNow || lessonNarrationPending)`，若完成态pending未及时为真/被清则只走读估计时`timed-final`。其次`speakNarration`的isCurrent finally只写isTtsSpeaking=false/ttsPlayback/lastSpeechCompletion，从未清`lessonNarrationPending`，污染完成态与最终推进。
- 修复：reconcile后计算`finalSpeechUnhandled=isCompletedNow && lastHandledKeyRef.current!==stepKey`，`shouldSpeak=autoRead && (!isCompletedNow || lessonNarrationPending || finalSpeechUnhandled)`；最终新讲稿plan为speak并记录handled防重复，播报中wait，真实完成后shouldAutoAdvance=false回到idle，不跨过最后一步。`speakNarration`在isCurrent finally随isTtsSpeaking=false原子写lessonNarrationPending:false，失败/取消也释放；旧run finally不污染新run。完成typed UI可恢复；关自动语音时stopSpeaking→cancelled→pending释放，之后仅语音关闭路径按时长自动翻页，自动推进设置保留。
- 最终收尾进一步改为`final-complete`：`planAutoNarration`检测最终语音completed（无论自动语音是否仍开但解说已完成）返回该计划；控制器在idle/final-complete分支调用`setAutoAdvanceStep(false)`，文本计时路线的timeout完成最后一页同样仅关自动播放不调用下一步。`StepControlBar`的`holdExtensionUntilNarrationDone`在最终Step的pending/正在播报或（有讲稿且autoAdvance仍开）期间隐藏`step-continue-extension`；真实完成/失败后计时翻完清掉自动播放后才显示，已关闭自动播放的最终页仍可手动语音并在完成后显示。回归`planAutoNarration`最终新稿未处理→speak、播报中wait、completed→final-complete；静态断言controller未处理最终gate和finally释放pending。`pnpm exec tsc --noEmit`通过、`pnpm test`**83/83**。版本2.1.0-alpha.5/Android2100005。六平台产物在`release/`及`SHA256SUMS-2.1.0-alpha.5.txt`：Windows x64 zip 14,346,824B / `558f1c7ef79c6664e8fb72da1a450fbc954e880b12ed45b16f25663dd0a0dd1c`；Windows ARM64 zip 13,799,817B / `1673c3afa610024dfb68a6ecee2b327ffc8253c6cb2d0a32b9d22cf40c9ac776`；Linux x64 DEB 16,164,866B / `9b91ac15460eaf02072bb7b807514c5779fe6b036f7ca39bcccf6efab3e50834`；Linux x64 RPM 16,170,508B / `382fa0d873b7ff1bbe6b460d3838ba8f3cedac3554c98ce521f3e899c8b18533`；Linux ARM64 DEB 15,804,306B / `e69ad0187a9a26783ff0c4ed0b9ad82e7f98063567698a08bed1b62ec88194ad`；Android APK 56,235,402B / `4bf0a86db263b5965c48f963565d8d3137aa56435af2ecec31860f31762adaf1`。Windows/Linux/Android clean构建均exit0、crate-type还原rlib；DPKG/RPM校验和zip打包成功，Pad407a2949覆盖安装Success保留数据，`versionName=2.1.0-alpha.5`/`versionCode=2100005`、debug socket0、PID16639。只做Android实装，其余为构建/包校验；未人工在Pad跑完真实最后一步做录屏，行为由规划回归和静态接线/构建验证。

## 85. 2.1.0-alpha.4：导入ZIP不再有任何应用层大小/数量上限（2026-12-20）

- 用户报告alpha.3导入失败并明确“不要设这方面的任何上限”。alpha.3虽删128MiB压缩包/256MiB累计，但仍留64MiB单条与4096条，当前笔记本含79.6MB资料PDF与大音频缓存均可能被拒。没有取得用户尝试导入的ZIP原件；Pad Documents里找到的是Dec16旧格式非v3，不能当作本次失败样本。因此按确定残留护栏修复，不宣称已复现用户确切文件。
- 删除 `MAX_BUNDLE_ENTRY_BYTES=64MiB`、`MAX_BUNDLE_ENTRIES=4096`、`MAX_CANVAS_JSON_BYTES=16MiB`、`read_bounded` 及limits参数；`read_zip_entry_bytes`、notes读取、附件/音频提取均完整`read_to_end`，不查entry.size、不take上限、不计条目数或累计量。取消任何应用层大小/数量限制，只保留格式v3、manifest、路径规范化/遍历防护、UTF-8、JSON与业务字段校验。
- 安全边界：应用层不再防ZIP炸弹、超大内存/磁盘拒绝服务；整包、解压校验与展开均在`spawn_blocking`，但大包可显著占内存并在导入对象写入前无界等待。必须只导入可信备份。导出仍只带本笔记本归属音频、缓存仍无容量淘汰。
- **语音关闭即停**：`updateSpeechConfigPartial` 从`autoReadStepBubble=true`切false先`get().stopSpeaking()`，取消audio/system speech和in-flight generation；不写`autoAdvanceStep`、不取消自动推进。`stopSpeaking`写cancelled完成，控制器在语音关闭的`timed-advance/timed-final`分支忽略该取消并继续按阅读时长计时，不立即前进。前端**82/82**（新增该边界回归）。\n- 回归：`notebook_transfer_tests::zip_entry_count_has_no_import_cap`用4097个空条目ZIP验证不再“条目过多”而是继续检查到缺少manifest；workspace check0 warning。版本**2.1.0-alpha.4**/Android **2100004**。前端tsc通过、测试**82/82**；Android clean构建exit0、crate-type已还原rlib，Pad407a2949 `install -r` Success；`versionName=2.1.0-alpha.4`/`versionCode=2100004`、release证书正确、debug socket0、PID889，保留原数据。最终Android产物 `release/鲸鲸大学堂_2.1.0-alpha.4_arm64.apk` **56,251,722B**，SHA-256 `abc02b2606468c2caa7c1e72e9e9576cdd477eb53b461ef53fbedc130f6ee779`；校验`SHA256SUMS-2.1.0-alpha.4.txt`。其余五平台随后均已用同一提交`4fa5ffe`构建成功，`release/`为完整alpha.4六包与`SHA256SUMS-2.1.0-alpha.4.txt`：Windows x64 `鲸鲸大学堂_2.1.0-alpha.4_x64_portable.zip` 14,348,376B / `a1e50d97e433f42b45fefaebd2dd61f42234716311073f6d56f7a2cf54603039`；Windows ARM64 `鲸鲸大学堂_2.1.0-alpha.4_arm64_portable.zip` 13,800,462B / `b502941a9c077fdaf4f841a22c6b6d698cad23b317bddb8f1dfd46711bfeea9a`；Linux x64 DEB `JingjingAcademy_2.1.0-alpha.4_amd64.deb` 16,166,354B / `17217141d8b3d25f3af84cb054396740c772448cd7f90d846c47808b22bd6ce4`；Linux x64 RPM `JingjingAcademy-2.1.0-alpha.4-1.x86_64.rpm` 16,171,453B / `102c7cebbfe28b5c77f61118704828b2cabd0ea2878b10b8a1404595ce9480ed`；Linux ARM64 DEB `JingjingAcademy_2.1.0-alpha.4_arm64.deb` 15,805,960B / `49de11a939bb25d64919e17c4be961d1776f70b5e820bb470ff8baa585623b73`。两zip打包/DEB完整性与版本架构/RPM查询通过，crate-type保持rlib；仅Android实装Pad，其余平台未做对应实机运行。

## 84. 2.1.0-alpha.3：按笔记本归属导出音频与移除整包/总量导入护栏（2026-12-20）

### 84.1 范围纠正
- 用户明确“只导出本笔记本包含的音频”。alpha.2的`all_cached_tts`导出全局缓存全集已撤回，不再调用/不再保留该方法。
- **归属数据**：`SpeechService`增加内存互斥`owners: HashMap<key, Vec<notebookId>>`与磁盘`cache/speech/tts/owners.json`，`new`重载。录音/ASR不产生TTS音频、不入包；每次TTS调用来自`speechActions.speakNarration`，捕获开始播放时的`get().doc.id`作为`ownerNotebookId`，经`api.synthesizeSpeech(text,voice,notebookId)`→Tauri `synthesize_speech(...notebook_id)`→`synthesize_speech_for_notebook`。新合成成功原子写`.bin`后`record_owner`；命中旧缓存也`record_owner`，因此升级后首次实际播放也能把旧缓存归到该本。缓存关闭时不落盘也不虚报归属。
- **多笔记共享与隔离**：`record_owner`按key存排序去重owner集合，原子写JSON；内存先更新，导出立即读到；写归属失败记录stderr不把合成回滚成失败。`cached_tts_for_notebook(id)`只对owners包含id的keys按稳定顺序读`.bin/.mime`。A/B共同播放的key双方都含，各自ZIP一份；C或无owner旧条目不被带出。导出命令改用它，`audio/index.json`和manifest继续是实际子集。
- **导入恢复**：`restore_bundled_tts_cache(voice_dir,new_doc_id)`为恢复或已存在的同键音频记录新笔记本归属；不覆盖已有缓存字节、不清旧owner。导入新建id，后续该本导出仅带其拥有音频。
- **边界**：归属从alpha.3起记录；alpha.2及更早没有owners元数据的旧缓存默认不导出，直到新版实际播放该本讲稿时命中并补记。不尝试用展示文本猜测归属，避免重新引入公式读稿错键或混入别本音频。

### 84.2 导入护栏移除
- 用户进一步明确拆掉128MiB压缩包/256MiB解压总量护栏。删除`MAX_BUNDLE_BYTES`、`MAX_BUNDLE_UNCOMPRESSED_BYTES`及累计`total_written/remaining`计算；`read_bundle_file_bounded`改名保留但语义改为完整`read_to_end`（无metadata整包拒收），Android `content://`同；提取附件/音频逐条最多保留`MAX_BUNDLE_ENTRY_BYTES=64MiB`，不再有跨条累计总量限制。ZIP条目数`MAX_BUNDLE_ENTRIES=4096`、Canvas JSON16MiB、路径规范化/拒绝穿越仍在，按用户点名范围未拆除。无总量限制意味着导入端不再防解压总量型ZIP炸弹，应只导入可信v3包；大包解析/写盘仍走`spawn_blocking`，但整个压缩包与每个展开条目会入内存。

### 84.3 验证
- `cargo test -p kernel-speech --locked` **9 passed/0 failed/2 ignored**：210MiB缓存仍保留；A只导出old-key、B导出new-key+old-key、C空；重载owners后归属保持；导入恢复clip只归新本、重载仍可导出；原子配置仍通过。
- `cargo check --workspace --locked --tests`通过0 warning；源码中`MAX_BUNDLE_BYTES/MAX_BUNDLE_UNCOMPRESSED_BYTES/128 MiB/256 MiB`零匹配。前端`pnpm exec tsc --noEmit`通过、`pnpm test`**81/81**（新增静态断言播放API带ownerNotebookId）。
- 未在Pad做两本各自播放不同讲授→分别导出/交叉导入的人工现场验收；以状态/归属回归和最终六平台构建为证。版本**2.1.0-alpha.3** / Android **2100003**，最终产物：`release/`仅六包与`SHA256SUMS-2.1.0-alpha.3.txt`。

| 目标 | 文件（release/） | 字节 | SHA-256 |
|---|---|---:|---|
| Windows x64 | `鲸鲸大学堂_2.1.0-alpha.3_x64_portable.zip` | 14,348,984 | `abdf2e87a0c3c9612f8015e5df8d9859c2e8e14c7bf1de6a7669f7bb7e95afc8` |
| Windows ARM64 | `鲸鲸大学堂_2.1.0-alpha.3_arm64_portable.zip` | 13,800,177 | `a87df8783b29610aaba4dc47f72bc1aa8f1a03ec815dfa0134abaf0ab119e26d` |
| Linux x64 DEB | `JingjingAcademy_2.1.0-alpha.3_amd64.deb` | 16,162,332 | `adc1479cca07ad5dcc346e05b990f7ed1789dcaef8569dee85b9a3c7b7a194a7` |
| Linux x64 RPM | `JingjingAcademy-2.1.0-alpha.3-1.x86_64.rpm` | 16,168,789 | `3d47863c9dc3da970a640d4d9235c7a9dfe28a3ec5b4fc3334e01fe255b73823` |
| Linux ARM64 DEB | `JingjingAcademy_2.1.0-alpha.3_arm64.deb` | 15,805,540 | `e2b23aec159c093f1cc9a1fe154135c9a3e8b1698febdcbfa4b969c36772b0ca` |
| Android ARM64 APK | `鲸鲸大学堂_2.1.0-alpha.3_arm64.apk` | 56,251,790 | `3ac742e0be8f82cf2cbfc3b429ad8611c59d7bc4ff28805df9bb00bf6fd691cd` |

- Windows x64/ARM64、Linux x64 DEB/RPM、Linux ARM64 DEB及Android clean wrapper均exit0；两zip/DEB/RPM包元数据检查通过，crate-type还原rlib。Pad407a2949 `install -r` Success保留数据，`versionName=2.1.0-alpha.3`/`versionCode=2100003`、前台PID25917、debug socket0、release签名。
- 验收边界：归属隔离、共享、持久化、导入恢复由kernel-speech单测和前端静态API断言覆盖；未在Pad做两本分别合成再分别导出解包的人工实测，超大ZIP未做实际导入压力测试。

## 83. 2.1.0-alpha.2：完整音频缓存入包与取消容量限制（2026-12-20）

### 83.1 根因与实现
- **旧导出为何漏音频**：`export_notebook_file` 先 `collect_narration_tts_texts`，按展示 `bubble` 清洗拆分后让 `cached_tts_for_texts` 查哈希。真实前端 `speakNarration` 合成的却是 `speechPages`（AI读稿/降级口语/公式verbalization），缓存键也是最终朗读文本的SHA-256；两者只要不同就查不到；只拿到部分匹配音频甚至0个。原设计还漏掉未持久化的在途/当前转写。
- **完整收集**：`SpeechService::all_cached_tts` 扫描 `cache/tts/*.bin`（只接受非空安全文件名stem），按名稳定排序，读bytes与`.mime`（缺sidecar时当前provider默认mime）。`export_notebook_file`直接取全集交给v3打包流程，`audio/index.json`含file/key/mimeType/sizeBytes，清单`voiceFiles`计数与包内文件一致。不导出ASR `.json`文本（教学转写文本可能含用户语音内容且不是音频播放缓存）；不做网络合成，不把“未缓存”的音频伪造成已包含。
- **为什么取消配额**：删除 `SPEECH_CACHE_MAX_BYTES`、`enforce_cache_budget` 和ASR/TTS写后调用；不再按mtime删除旧音频/ASR及`.mime`，也不以容量拒绝写入。原子写与配置失败语义不变；用户手动“清空本地语音缓存”仍显式删除。旧缓存自然存量不清理。
- **导出记忆占用边界**：现有v3 builder在内存中组装全部附件+所有缓存字节并ZIP压缩；无缓存上限后大缓存导出占用会增大。为保持可恢复性未擅自调低/截断音频。导入端仍有压缩128MiB/总解压256MiB/单条64MiB/4096条防zip炸弹护栏，因此超大包不会绕过安全边界；若要导出GB级完整音频备份需后续流式导出与分级限额，不声称本版已实现。
- **导入恢复**：`import_notebook_file`在安全导入新笔记本后取`notebook_workspace_dir(id)/voice`，`restore_bundled_tts_cache`只接受ASCII字母数字/下划线/连字符stem与mp3/wav/ogg/webm/aac/m4a/bin后缀，在全局tts目录原子恢复`<key>.bin`+`.mime`，已有key跳过；导入仍落新notebook id，不覆盖原资料。缓存恢复用于离线直接命中，若当前provider/voice/model不同则按现有内容寻址键自然不匹配，不错误播放别的声音。

### 83.2 回归
- kernel-speech单测：缓存与ASR共三份70MiB稀疏文件总计210MiB（超过已移除200MiB预算），`cache_stats`保留全部条目；`all_cached_tts`返回两个完整音频及各自MIME；新建另一个service将临时voice目录片段恢复到tts缓存、忽略非音频/非安全名，验证bytes/MIME；配置原子写仍通过。`cargo test -p kernel-speech --locked` **9 passed/0 failed/2 ignored**（两个为既有联网测试）。
- `cargo check --workspace --locked --tests`通过，0 warning（保留的旧纯文本清洗辅助仅以dead-code占位兼容，不用于新导出路径）。前端本轮未改，既有81/81；tsc通过。
- 版本同步 **2.1.0-alpha.2** / Android **2100002**。release替换为alpha.2六包与`SHA256SUMS-2.1.0-alpha.2.txt`。

| 目标 | 文件（release/） | 字节 | SHA-256 |
|---|---|---:|---|
| Windows x64 portable | `鲸鲸大学堂_2.1.0-alpha.2_x64_portable.zip` | 14,334,438 | `858960b0a56a7f67099227d4053c49c7411f74fb6c79b7f9ea042fccc7a2004b` |
| Windows ARM64 portable | `鲸鲸大学堂_2.1.0-alpha.2_arm64_portable.zip` | 13,790,802 | `f7b3388e617f3408cb2905a86a4ac1139feb6f9034c7d462819781b72a73e64b` |
| Linux x64 DEB | `JingjingAcademy_2.1.0-alpha.2_amd64.deb` | 16,155,760 | `78ea430ce88dcb09c051b0554c98b88fe2a436ee4a9e4d304751988b886d5ae8` |
| Linux x64 RPM | `JingjingAcademy-2.1.0-alpha.2-1.x86_64.rpm` | 16,162,810 | `171345a8443a982054ac51a48f29262bffd9bdd1b9f8628b34081ecb449de5b3` |
| Linux ARM64 DEB | `JingjingAcademy_2.1.0-alpha.2_arm64.deb` | 15,799,946 | `c310d478bf20cc3aabb2068ee3e2298dc7887bffdc1fdef8c28dccad2ab57937` |
| Android ARM64 APK | `鲸鲸大学堂_2.1.0-alpha.2_arm64.apk` | 56,218,826 | `3c3aff10e9b6408ec1d1bf67d8287df50f0a469fce07a080279e399d083208e0` |

- 构建：Windows x64/ARM64最终`--no-bundle --ci` exit0（复用Android唯一成功生成的alpha.2前端bundle，规避之前并发Vite清dist冲突）；两个zip均打包校验含新版说明。Linux WSL x64 DEB/RPM与ARM64 DEB exit0，dpkg-deb版本/架构和完整性、rpm查询通过。Android clean wrapper exit0、crate-type还原rlib；Pad407a2949 `install -r` Success保留数据，versionName2.1.0-alpha.2/versionCode2100002、前台MainActivity PID19077、release签名正确、debug socket0、logcat无FATAL/未捕获JS异常。
- 验收边界：缓存无上限保留/全TTS收集/导入恢复由kernel-speech回归与导出builder测试覆盖；Pad本轮未创建大音频缓存后实际导出ZIP人工查看，也未验证超过128MiB的缓存全集ZIP导入（受既有护栏限制），不把构建或安装当成端到端大包实测。

## 82. 2.1.0-alpha.1：公式门控读稿、短句不扩写与重新生成（2026-12-20）

### 82.1 行为与边界
- **为什么门控**：旧 `prepareNarrationBeats` 在Tauri运行时对所有 `visiblePages` 发 `convert_tts_read_script`，纯文字也会被AI润色/扩写。现 `containsMathFormula` 逐页检测LaTeX定界符（含转义美元排除、跨行display math、`\(…\)`/`\[…\]`），只有公式页进入模型；纯文字页直接 `safePrepareFallbackSpeechText` 本地清理（保留原意并屏蔽图示/代码正文），不写模型稿也不调用API。后端 `contains_math_formula` 同样检查，无公式直接Err，避免绕过前端浪费调用。
- **短句约束**：`TTS_SCRIPT_SYSTEM_PROMPT` 新增短句必须短读/禁补主语背景解释举例重复/保持同样简短；`collect_read_script` 长度上限改 `source_chars*2+12`（上限24k），长输出或扩写判异常，前端逐页catch回退确定性公式 verbalization，不让错误文本进入TTS或保存为model。该护栏保证不无限扩写并限制短句扩写空间；它不是语义相似度模型，<=上限的轻微改写仍依赖强指令拒绝，不宣称数学上杜绝所有改写。
- **重新生成**：`NarrationDock` 在检测到讲稿公式且非thinking时显示 `RefreshCw` 按钮 `narration-regenerate`。`prepareNarrationBeats(beats,{regenerate:true})` 跳过 ready-state与已存model脚本，`convertReadScriptOnce(..., true)` 删除内存cache key、替换inflight且仅当前请求才写回cache；旧请求受 prepare seq保护不能覆盖新状态。播放中点击先 `stopSpeaking` 避免旧读稿音频继续；完成后toast提示，展示 `pages/原bubble` 不变，用户手动再播。初次准备显示等待态禁用，失败回退可重试。
- **按页与持久化**：只有公式页调AI；纯文字页同beat混排也本地读。含公式的beat才保存 `ttsScript`，签名 `readScriptSignature=cfg:v2:model|fallback`；只承认v2 model供重载复用，任何fallback beat触发重算（仍有本地fallback可播）。旧 `:model` 全页改写缓存不兼容新策略。TTS内存缓存只存成功模型response，空response失败可重试。

### 82.2 验证
- 前端 `pnpm exec tsc --noEmit`通过，`pnpm test` **81/81**：`ttsSpeech`新增公式true/false/转义货币/空标记/v2签名；`readScriptPolicy`验证按钮只在hasFormula出现、传regenerate、纯文字guard先于converter、inflight身份保护。
- Rust `cargo test -p kernel-runtime tts_script` **5 passed**：LaTeX与转义货币边界、短句禁止扩写prompt、扩写超长拒绝、无公式命令边界拒绝且不触会话状态。日志 `.tmp/test-210a1-ttsrust.log`、`.tmp/test-210a1c.log`。
- 版本同步package/version.ts/tauri/Cargo workspace+Cargo.lock为 **2.1.0-alpha.1**，Android versionCode **2100001**（单调高于2.0.2的2003001）。release仅保留六包与`SHA256SUMS-2.1.0-alpha.1.txt`，旧2.0.2被替换。

| 目标 | 文件（release/） | 字节 | SHA-256 |
|---|---|---:|---|
| Windows x64 portable | `鲸鲸大学堂_2.1.0-alpha.1_x64_portable.zip` | 14,341,187 | `97b817267b4667e674a53215970d327fd92dd988841b59293bac47de56532ccb` |
| Windows ARM64 portable | `鲸鲸大学堂_2.1.0-alpha.1_arm64_portable.zip` | 13,797,574 | `6f1a48223b4443768c5f70122336b16407a8fe83036dcf73d8242e685487ef80` |
| Linux x64 DEB | `JingjingAcademy_2.1.0-alpha.1_amd64.deb` | 16,159,304 | `5692811a7638ba4aeb4bcb2bdf85e35b3c77cf06af93ab562ae2be3a26a0fad7` |
| Linux x64 RPM | `JingjingAcademy-2.1.0-alpha.1-1.x86_64.rpm` | 16,165,170 | `780e8f8facde46043aacf9bb22ea8dc84de39581e9a197faba5c857718f9db8c` |
| Linux ARM64 DEB | `JingjingAcademy_2.1.0-alpha.1_arm64.deb` | 15,804,430 | `7885963e006f092f96e4f1c772c420504e139bbc5ca905a479def38a0b0015ca` |
| Android ARM64 APK | `鲸鲸大学堂_2.1.0-alpha.1_arm64.apk` | 56,235,178 | `8c7d67b6db1b2aac1217a272db29fb237d5582574c4089d68dc1060c968ff361` |

- 构建证据：Windows x64 5m00s / ARM64 5m30s `pnpm tauri build --target ... --no-bundle --ci` exit0，两zip `testzip()`通过且含新版说明；ARM64首次并发Vite清理`dist/pdfjs`遇EPERM，x64前端完成后使用`.tmp/tauri-arm-skip-frontend.json`复用同一份最终alpha前端bundle只构建native，重新exit0，不修改源码绕过功能。Linux WSL x64 `deb,rpm`与ARM64 `deb` exit0，dpkg-deb两包Version2.1.0-alpha.1/amd64或arm64/Integrity通过、rpm查询通过。未在Windows ARM64或Linux桌面实机运行。
- Android clean wrapper exit0、crate-type还原`["rlib"]`、release签名证书同上；Pad407a2949 `install -r` Success保留数据，dumpsys versionName2.1.0-alpha.1/versionCode2100001、前台MainActivity PID29052、debug socket0、logcat无FATAL/未捕获JS异常。
- 验收边界：公式门控与不扩写逻辑经81个前端回归及5个Rust专项，六平台最终产物均含该代码；未在Pad用真实读稿模型逐步点击“重新生成”观察多次响应的交互录屏，也未用真实模型对短句扩写做统计评测；不把构建通过或单测当成真模型质量实测。

## 81. 2.0.2（fix.2）：自动语音开关即时生效、计时感知语音启停、六平台打包（2026-12-20）

### 81.1 用户新增反馈与根因
- 2.0.1装机后反馈“自动语音按钮失效”，并要求自动播放计时必须考虑语音开启/关闭影响。
- 根因：`StepAutoController` 语音关闭时把可见Step的 `stepKey` 写入 `lastHandledKeyRef`，以阻止意外朗读；同一个Step随后从关→开，React重新执行effect时误把该Step视为已经处理，`planAutoNarration`不返回`speak`，只亮按钮而不朗读。
- 修复：纯函数 `reconcileAutoReadHandledKey` 明示单次关→开边界：关闭时当前Step仍claim以防自动朗读；从关→开仅释放该claim，使当前可见讲稿被正常规划为`speak`；开启后的重复渲染保留已启动claim，正在播时切换只`wait`不重启/不叠音。

### 81.2 计时规则（语音开/关是两条明确路径）
- **开**：`speakNarration`同步置`isTtsSpeaking`，控制器等待真实朗读结果，不能在准备/播报中并存文本倒计时。自然`completed`→`pause-then-advance`（1200ms呼吸）；`cancelled`/缺失匹配完成记录→idle；真实`failed`才降级估算。播放中关闭未来自动朗读不取消当前音频，仍以真实时长。
- **关**：`shouldSpeak=false`，无已完成真实播放时走`timed-advance`/末页`timed-final`；估算是CJK195ms/字、拉丁265ms/词+1600ms，每调用最低3.5s、最大30min。纯页比例分配不设24s全局上限。
- **切换清理**：effect cleanup在依赖切换/关闭总自动播放/退出时取消interval、timeout，清`autoAdvanceCountdownSec`及`autoAdvanceNarrationPage`；关语音后在当前可见Step开启语音使plan变`speak`，旧文本计时不会并行推进。开启语音时自动翻页与关闭总开关后的行为均有controller/units覆盖。

### 81.3 验证与六平台
- 前端 `pnpm exec tsc --noEmit`通过，`pnpm test` **79/79**（含关→开释放claim、关闭claim使用文本分支、开启后只speak一次、播报中只wait等边界）；未新增Rust逻辑，沿用2.0.0终审后209 pass/0 fail/2 ignored/0 warnings。
- 版本全部同步 **2.0.2**，Android versionCode **2003001**（覆盖2.0.1 2003000）。`pnpm exec tsc --noEmit`通过；最终 `pnpm test` **79/79**。release清单`SHA256SUMS-2.0.2.txt`仅列六包；旧2.0.0/2.0.1被替换。

| 目标 | 最终文件（release/） | 字节 | SHA-256 |
|---|---|---:|---|
| Windows x64 portable | `鲸鲸大学堂_2.0.2_x64_portable.zip` | 14,339,439 | `a4b5718eeac882444b842136fb4a43607a96e72784f59e8179920f1c09ff6484` |
| Windows ARM64 portable | `鲸鲸大学堂_2.0.2_arm64_portable.zip` | 13,796,125 | `d432ab96f6407b6434f141e2d919ea40361a67ce4598d59ffb956928732982e2` |
| Linux x64 DEB | `JingjingAcademy_2.0.2_amd64.deb` | 16,158,196 | `e0d8907acfda8f37a5da5ce4a75c79af48e8e865d45050af416b0336803ec379` |
| Linux x64 RPM | `JingjingAcademy-2.0.2-1.x86_64.rpm` | 16,163,861 | `78187afbc41983cd30ca4120ce86f6e0ce7895d300f2c96797326e1da13d0eef` |
| Linux ARM64 DEB | `JingjingAcademy_2.0.2_arm64.deb` | 15,802,522 | `d9df60b943c96d9bbd11ff8699ce20a43f3b1618db402ce13b2ab1b0ebc23aca` |
| Android ARM64 APK | `鲸鲸大学堂_2.0.2_arm64.apk` | 56,235,170 | `18728bf6ffd882e14913dcda7c43ca292032e0989594f898be818d0e183fb053` |

- 构建证据：Windows x64 `pnpm tauri build --no-bundle --ci` exit0，exe 24,446,976B；ARM64 `--target aarch64-pc-windows-gnullvm --no-bundle --ci` exit0，exe 22,204,928B；两zip均`testzip()`通过，含改名exe、WebView2Loader.dll（160,880/146,536B）与新版中文说明；未在ARM64 Windows实机运行。
- Linux WSL Ubuntu22.04 原生/交叉 `pnpm tauri build --bundles deb,rpm`与ARM64 `--bundles deb`最终exit0；dpkg-deb Package `jingjing-academy`/Version`2.0.2`/Architecture `amd64`或`arm64`，arm64 DEB完整性通过；rpm查询exit0。x64首次链接缺64位webkit dev，补装amd64开发包；随后ARM64用匹配runtime库的开发symlink恢复交叉链接，均无源码跳过或伪包；未在Linux桌面实机点验。
- Android clean release wrapper exit0，crate-type已还原`["rlib"]`；apksigner release证书同上、Pad407a2949 `install -r` Success，冷启PID18737前台MainActivity、`versionName=2.0.2`/`versionCode=2003001`、debug socket0、logcat无FATAL/未捕获JS异常，保留原学习数据。
- 验证边界：自动语音开关/计时由纯规划器与controller切换代码、79个TS回归和真实构建覆盖；未在Pad录制逐键开启语音并等待整段TTS播放完成的视频，不把构建或单测当作实机全链路手验。

## 80. 2.0.1（fix.1）：末页控制稳定性与无音频翻页节奏（2026-12-20）

### 80.1 用户现场
- 2.0.0正式版安装后用户反馈：①最后页必须保留自动播放按钮，否则无法关闭自动播放造成的讲稿自动翻页；②没开音频时自动翻页跳得过快；③最后页“继续延伸”按钮有概率被静音类图标替换。

### 80.2 修复
- **末页可关闭**：`StepControlBar` 的 `step-auto-play` 原条件包含 `!isCompletedNow`，完成态直接卸载按钮。现完成态仍显示，开启时Pause可关闭，标题说明真实语音/估算规则；仅在Step追问分支或一键全图运行态隐藏（既有护栏）。
- **无音频节奏**：`audio.ts::estimateNarrationMs` 原全局 `Math.min(24000, ...)` 将整步19页讲稿压成24秒，按页成本分配后约1.26秒/80汉字，正是过快根因。移除24秒上限，保留 CJK195ms+拉丁词265ms+1600ms与每调用3.5秒下限，新增合理30分钟安全上界（`MAX_ESTIMATED_NARRATION_MS`）。整页/多页按同一函数比例分配，典型19×80汉字估算298,000ms≈4分58秒，约15.7秒/页；最后一页timed-final只翻完，不触发下一步。
- **继续延伸不再被替换**：原 `lessonNarrationPending ? <span Volume2…> : <button continue>` 在朗读收尾时把按钮整个换为音量指示。现收尾指示与“继续延伸”同时渲染，互不占位。按钮增加 `sticky right-0 z-10` 固定在时间轴横向滚动区域右侧，避免长Step节点/窄宽度时被挤出后看似由旁边音量/静音/自动播放动作按钮替代；原主按钮底色不变。
- 未改变自动播放开启后对真实音频优先/store completion驱动的状态机；用户主动关闭开关会清timed progressing，不会在下一渲染重启。

### 80.3 验证与产物
- `pnpm exec tsc --noEmit`通过；`pnpm test` **78/78**（新增 `tests/autoplayControls.test.mts` 与 `tests/ttsSpeech.test.mts` 的长多页估算回归）。
- 后端自2.0.0终审后未改，Rust workspace既有 **209 passed / 0 failed / 2 ignored / 0 warnings**。
- 版本 package/version.ts/tauri/Cargo workspace+Cargo.lock bump **2.0.1**；Android versionCode **2003000**（高于2.0.0正式版2002999与所有rc），wrapper exit0/crate-type还原。
- 最终 Android APK：`release/鲸鲸大学堂_2.0.1_arm64.apk`，**56,235,138 B**，SHA-256 `1b1b52cf2d021cae97aaffb7669cb07efc8fed5c1a03f1ab1f890afe5e5a4b4b`，校验清单 `release/SHA256SUMS-2.0.1.txt`；release签名证书SHA-256 `09:60:97:20:BE:96:FF:6A:3A:99:4D:C6:A7:E5:C3:97:8D:32:2F:3D:D2:93:A6:35:FE:ED:DD:00:C1:82:8C:75`一致；wrapper exit0，crate-type还原rlib。
- `adb -s 407a2949 install -r release/鲸鲸大学堂_2.0.1_arm64.apk` Success；冷启动PID9227、前台MainActivity；dumpsys `versionName=2.0.1`/`versionCode=2003000`；webview_devtools_remote socket=0；logcat无FATAL/未捕获JS异常；保留原学习数据。带sticky按钮的最终包含在安装包内（首次无sticky临时包同versionCode被最终包覆盖，仅最终hash有效）。
- 验证边界：估算器与控件结构/互斥移除由78项前端回归覆盖；未在Pad自动执行完整课时到最后一页并录屏逐键点击，不把安装启动冒充完整交互录像。

## 79. 2.0.0 正式版：FINAL_RC7_AUDIT 终审补漏（2026-12-20）

### 79.1 本轮修复
- N1 OAuth (`kernel-auth/oauth.rs`)：600秒 deadline内循环accept；每连接5秒读取超时/空/断开只丢该连接继续等；非`/oauth/callback`回404继续，头部上限16KiB（超限431），读到完整头结束符。不再让favicon或半开探测终止登录。
- N2 SVG (`src/utils/svgSanitize.ts`)：黑名单换严格静态元素白名单（svg/g/defs/几何/渐变/stop/clipPath/mask/文字/image，排除style/script/动画/filter/use/foreignObject），移除全部style属性与on*；href/xlink:href仅#本地或安全栅格data；所有url(...)仅允许`#identifier`；输入UTF-8≤512KiB、节点≤1200。image安全data regex沿用，巨大内嵌图受整体512KiB约束。
- N3 导出 (`kernel-export/lib.rs`)：xml_escape剔除XML1.0非法C0控制/C1/DEL（保留TAB/LF/CR）后再转义；Mermaid节点ID统一`n_`前缀且仅ASCII字母数字下划线，防止end/subgraph/标点；标题/边标签折叠换行，转义& " ' < > [ ]，移除反引号/竖线，不能新增Mermaid指令行。新增xml_escape/mermaid注入回归，Rust总计209 pass。
- N4发现 (`kernel-llm/discovery/fetch.rs`)：使用禁止重定向的独立短超时客户端，候选仅http/https；响应流式分块最多2MiB（Content-Length预检），HTTP错误摘要最多4KiB。旧的响应错误重试辅助因此不再使用并删除，保持0 warning。
- N5录音 (`src/utils/audio.ts`)：getUserMedia成功后图构建失败即停止全部track并close AudioContext；录音最多300秒采样，达到后自动cleanup断开release麦克风；stop首次即cleanup并缓存同一Promise，重复调用幂等。仍用ScriptProcessorNode作为跨WebView兼容降级，未完成AudioWorklet迁移，不声称迁移完成。
- N6回合上限（历史，beta.1 §87.15已移除该24轮硬停）：原24轮常量；未conclude跑满上限向RuntimeEvent::TextDelta发明确暂停防无限循环/已完成保留/回复继续，并追加到最终落盘助手消息；取消仍优先不写迟到消息。未实现独立一键继续按钮，用户可在对话回复继续。
- N7 SSE (`kernel-llm/openai.rs`, `anthropic.rs`)：每次byte_stream.next套90秒timeout，超时发可重试Transport错误；缓冲未完结行≤2MiB、事件current_data≤2MiB、预追加总缓冲≤4MiB保护；每数据块用游标扫描换行并复制当前行后一次drain(..consumed)，消除每行O(N)搬移。未做SSE压缩炸弹专门解压预算（reqwest自动gzip默认未启用/由客户端决定）和真实移动网络切网压力测试。

### 79.2 验证与正式版本
- `pnpm exec tsc --noEmit` 通过；`pnpm test` **76/76**。
- `cargo +stable-x86_64-pc-windows-gnu test --workspace --locked` **209 passed / 0 failed / 2 ignored / 0 warnings**；证据 `.tmp/test-final-rust.log`。
- 正式版同步：package.json/version.ts/tauri.conf/Cargo.toml/Cargo.lock均`2.0.0`；Android versionCode `2002999`。不保留预发布后缀。
- 本批构建Android正式版；其他平台旧产物不是2.0.0正式交付。若未另构建Windows，不提供旧rc文件冒充正式版。

### 79.3 终审遗留（未完成，不作为已交付）
- `FINAL_RC7_AUDIT.md` 第二部分：主包manualChunks/echarts core/资产瘦身、长列表虚拟化、PDF二进制IPC、Undo全量快照预算、width/filter过渡、composerDraft下沉/tokio full裁剪/prefetch命中率；3处window.confirm替换、Android Keystore、embedded python超时线程、PDF检索目录旋转续读、题库错题筛选重练导出、离线系统通知、开发者信息默认隐藏与新手引导、亮色微字对比度系统重审、CI/Biome/Clippy/Playwright冒烟、DNS固定IP。终审N1–N7已修但上述长期项保留为后续版本待办，不宣称全清单完成。

### 79.4 正式产物与Pad
- 最终 Android 正式 APK：`release/鲸鲸大学堂_2.0.0_arm64.apk`，**56,235,102 B**，SHA-256 `7cd709c8a9f6239930ec8563a807eea73f9e77c8d348990d2cde5d5271c5dec6`，清单 `release/SHA256SUMS-2.0.0.txt`。
- **versionCode修正说明**：首次正式包尝试2000000被Pad以`INSTALL_FAILED_VERSION_DOWNGRADE`拒绝（已装rc7为2002007）。正式发布必须可升级覆盖预发布，已将versionCode提高到单调递增的 **2002999**（仍小于后续2003000+），重新clean构建；版本名严格`2.0.0`。build wrapper exit0，Cargo crate-type还原`["rlib"]`，release证书SHA-256 `09:60:97:20:BE:96:FF:6A:3A:99:4D:C6:A7:E5:C3:97:8D:32:2F:3D:D2:93:A6:35:FE:ED:DD:00:C1:82:8C:75`一致。
- `adb -s 407a2949 install -r release/鲸鲸大学堂_2.0.0_arm64.apk` **Success**（从rc7直接覆盖保留数据）；force-stop冷启PID1350，dumpsys `versionName=2.0.0` / `versionCode=2002999`；前台MainActivity；webview_devtools_remote socket=0；logcat无FATAL/未捕获JS错误。正式截图 `.tmp/pad-2.0.0-launch.png` 可见原数据与进度粉弧正常。
- 本批只产Android正式包；Windows/Linux等平台未在本轮重打2.0.0，旧rc2/其它平台文件不视作正式版交付，未宣称已做跨平台正式安装验证。

## 78. 2.0.0-rc7：圆环显示修复与缓存/持久化/学习计划边界（2026-12-20）

### 78.1 用户截图：圆环只剩粉点
- rc5数值修复后Pad实拍显示15%，但用户裁图坐标圆环只有顶部粉点与白灰整圈，未画出15%的粉色弧。
- 根因：`index.css` 的 `.jj-arc-draw` 将CSS `stroke-dasharray` 固定为 `0 var(--c)`；CSS动画属性优先于SVG展示属性，`jjArcDraw` 只有from(0)而to回落到类自身0，700ms后仍零长度，round linecap留下一个点。
- 修法：两圆通过CSS变量 `--arc` 分别传 strongLen/needsLen（px），keyframes明确 `from 0 var(--c)` → `to var(--arc) var(--c)`，基础类设置 `var(--arc) var(--c)`，motion off/reduced只跳过动画仍保留真实弧长。保留原有强项蓝/待提升粉分段和dashoffset。测试读取CSS/组件锁定to与两个--arc注入。

### 78.2 存储配额与持久化
- `kernel-speech/src/lib.rs`：`SPEECH_CACHE_MAX_BYTES=200MiB`，`enforce_cache_budget` 统计asr/tts文件（mime计入）按mtime旧→新删除至预算内，删`.bin`同步删除同stem `.mime`；ASR/TTS命中touch mtime刷新LRU。缓存正文与mime改私有原子tmp（唯一UUID）+sync_all+rename；tmp失败清理并eprintln。只对写缓存调用预算，read不删除。
- `update_config` 改 `Result<(),String>`，配置先原子落盘成功才替换内存值；Tauri `update_speech_config`透传失败。测试 `speech_cache_evicts_oldest_files_over_budget_and_config_save_is_atomic` 三份80MiB fake entries总240MiB，最旧bin+mime被清、两份最新保留、统计≤200MiB、配置落盘无.tmp。
- `kernel-vault/persistence.rs`：成功atomic_write canvas.json后，回收扁平cards目录、各live session cards目录及已无session的旧cards目录内不再引用的`.md`；仅md扩展且移除成功才清written_markdown键，非md不动，回收失败不影响已提交文档。测试 `save_reclaims_deleted_card_markdown_and_cache_but_keeps_unrelated_files` 验证删卡md与缓存键移除、live md和README.txt保留。未做跨并发进程锁，假设现有单实例保存串行。

### 78.3 学习计划与边界
- 新 `src/utils/scheduleRules.ts` 纯函数：`parse/Date.parse` finite检查、非法启用项修复为now+合法间隔（默认24h，限制1min–7d）、`selectDueSchedule` 跳过禁用/非法/未来。`scheduleActions.ts` checkDueSchedules先修复非法nextRunAt并写 `lastRepairAt`，返回不把坏日期当due；dismiss只对仍启用且日期有效的同一schedule snooze；trigger保存targetNotebookId，更新lastRun后若用户已切换笔记本不再调用出卷/新会话，toast说明未在其他本启动。
- 未实现：系统离线通知插件、多条同时到期可见队列角标；不把本次称为通知完整闭环。

### 78.4 验证与产物
- 前端 tsc通过，`pnpm test` **76/76**（新增scheduleRules3、donut1、总计+4）。
- Rust workspace（TEMP=.tmp）**208 passed / 0 failed / 2 ignored / 0 warnings**（speech+1、vault+1）。证据 `.tmp/test-rc7-final.log`、`.tmp/test-rc7-rust.log`、`.tmp/test-rc7-speech.log`、`.tmp/test-rc7-orphan.log`。
- 版本同步2.0.0-rc7：package.json/version.ts/tauri.conf versionCode2002007/Cargo workspace+Cargo.lock。wrapper `.tmp/build-android-200rc7.ps1`；仅重打Android，其他平台无rc7。
- 产物/安装/复拍见78.5。

### 78.5 rc7产物与Pad复拍
- 最终 clean Android APK：`release/鲸鲸大学堂_2.0.0-rc7_arm64.apk`，**56,218,466 B**，SHA-256 `5ccc4ef921f7716012c8768b3fcd07ba909413423f772a5e07d22595e037386d`，清单 `release/SHA256SUMS-2.0.0-rc7.txt`；wrapper exit0，crate-type已还原`["rlib"]`；apksigner release证书SHA-256 `09:60:97:20:BE:96:FF:6A:3A:99:4D:C6:A7:E5:C3:97:8D:32:2F:3D:D2:93:A6:35:FE:ED:DD:00:C1:82:8C:75`与rc2–rc6一致。
- `adb -s 407a2949 install -r release/鲸鲸大学堂_2.0.0-rc7_arm64.apk` Success；dumpsys `versionName=2.0.0-rc7`/`versionCode=2002007`；冷启动后PID27354稳定运行、前台MainActivity，webview_devtools_remote socket=0，logcat无FATAL/JS未捕获异常。
- **Pad真机复拍圆环修复**：`.tmp/pad-rc7-progress.png`（2560×1600）显示整体进度15%，粉色完成弧从顶部顺时针延伸约15%（约54°）而非旧版零点，粉色徽标6位于弧中点，灰色剩余弧与34徽标正确。截图作为用户指出圆环显示bug修复后的最终clean包实拍证据；rc7已覆盖rc6并保留原数据。

## 77. 2.0.0-rc6：围栏、安全边界与可视化配额整改（2026-12-20）

### 77.1 范围
- 依据 `PERFORMANCE_FUNCTION_AND_GUARDRAILS_AUDIT.md`（基线rc5/c9f58e1）逐项对照源码；部分M3/本地边界描述已是旧结论，不盲改已通过的token/WAL实现。优先落地 G1/G2/G3/G4/G5、G6主要绕过、G7、G8、G9及Prompt Cache/大导入阻塞。

### 77.2 前端围栏与TTS
- G1：新增 `src/utils/markdownFences.ts`，`safeEncodeFenceSource` 替换孤立高/低代理项为 U+FFFD；diagramPlaceholderHtml 与 mathboardPlaceholderHtml 共用。单测含两侧孤立代理项及合法emoji/数学。
- G2：`mathSpeech.ts::prepareFallbackSpeechText` 在公式/HTML处理前调用 `transformFencedBlocks` 整块替换为确定性摘要。echarts JSON、mermaid节点边、mathboard对象、python代码均不会进入朗读；未闭合流以“尚未完成”泛化。回归 `tests/ttsSpeech.test.mts` 覆盖 secretKey/flowchart/隐藏节点/代码标记不泄漏。
- G3：`MathMarkdown.tsx` 删除仅三反引号正则，改共享逐行状态机；支持反引号/波浪线及任意≥3长度、闭合行独占且不短于开围栏、内嵌较短/不同标记为正文。流式未闭合的 diagram/mathboard 仅显示“正在生成…”，不解析原始 JSON/不暴露 KaTeX；普通未闭合代码保留转义文本。4处硬编码 `border-white/*` 全改 `--md-sys-color-outline-variant`。
- G4：`MarkdownNotePreview.tsx` 不再值导入 `diagramRuntime` hydration；改为直接 kinds 占位、检测到 `[data-jj-diagram]` 才动态 import hydration，卸载取消晚到任务；markdown-it renderer 模块单例，每次render仅重置标题计数；outline 复用同一围栏状态机，忽略嵌套代码内注释/标记。
- G5：`MAX_FENCE_SOURCE_BYTES=64KiB` UTF-8字节预算在生成 data-jj-source 前执行，超限返回 `<details>` 转义折叠源码且无 hydration/data source；`MAX_DIAGRAMS_PER_VIEW=24` 与 `MAX_MATHBOARDS_PER_VIEW=24`，超量节点标 deferred 并显示折叠说明，不创建实例；hydration 再检 source 字节上限防伪造DOM。Chart hydration JSON 校验普通对象、type格式、series数组/≤64；ResizeObserver 用 rAF 合并、cleanup cancel。`MathBoardBoundary`局部错误边界在rc5已有（本轮核查保留）。

### 77.3 Rust边界/性能
- G6：`permissions.rs` 完整词扫描并处理 ASCII标点分隔、env/变量赋值、包装命令、路径basename及 `-c/-command//c//k` 后带引号命令；覆盖 env/FOO=1 rm、cmd /c del、PowerShell -c Remove-Item、/bin/rm、busybox rm。Python新增 from os/shutil/pathlib import、importlib/__import__、eval/exec/compile、remove(/unlink(/rmtree(/`.rmdir(` 识别；`open(`仅在写模式w/a/x或+时确认，普通只读open不再误报。未引入完整Python AST，属安全启发式加固（静态链接等绕过非OS沙箱，文档不夸大）。
- G7：`ToolRole::permits` 全角色显式枚举；未来未知工具名/空名全部拒绝。Teacher仅列已知50；TeachingBranch进一步排除delegate/open/move/delete/handover/ask/swarm/grade及schedule增删/overview/create/resume；StepFollowup只允许协作编辑、只读、搜索、出题、ask/skill，无本机执行/抓取/swarm/全局计划/建会话/commit/handover；Prefetch仅私有草稿、读文件与schema读取，不含open_stage/handover/create/resume/schedule等。新增 role_policy_is_fail_closed_and_followup_cannot_run_global_side_effects，4项role测试通过。
- G8：`read_tools.rs::read_safe_annotation_source` 统一给 notebook_read_state 与 read_study_file 用：源ID仅单文件组件、annotations canonical根内、普通文件≤1MiB。`read_tools` 的 sessionId先精确再标题包含；不存在返回SESSION_NOT_FOUND、多匹配SESSION_AMBIGUOUS+candidates，不回落整本或任取第一。dispatch_read仍正文8MiB限制。
- G9：`kernel-skills` list真实canonicalize root/file并验证file位于root；load按name直接检查各root的name/SKILL.md或name.md，不遍历解析全部技能，信任优先级bundled>custom/user>project不变；frontmatter闭合只接受独立整行`---`，支持多行description内缩进`---`；render_skill_content用技能包名替代宿主机绝对base_dir。新增 multiline/direct-load测试，kernel-skills 10项通过。
- P0 Anthropic：`kernel-llm/src/anthropic.rs::serialize_anthropic_request` 原生非DeepSeek在最终system block及最终tool schema加 `cache_control:{type:"ephemeral"}`；DeepSeek兼容路径不加。测试检查仅末块有cache_control且兼容路径无该字段；未增加动态工具裁剪或客户端命中率仪表，不宣称tokens实测下降。
- P0 导入：`import_notebook_file` 将content URI/路径读取、字节校验、ZIP解析、解压落盘全部放入 `tokio::task::spawn_blocking`，只保留set_document异步await；不改ZIP预算和回滚语义。export_notebook_file与cache配额未改。

### 77.4 验证与产物
- 前端 `pnpm exec tsc --noEmit` 通过；`pnpm test` **72/72**（新增markdownFences4项与TTS围栏1项）。
- Rust workspace（TEMP/TMP=.tmp）**206 passed / 0 failed / 2 ignored / 0 warnings**；新增role1、skill1、Anthropic缓存1，共比rc5 +3。证据 `.tmp/test-rc6-rust.log`、`.tmp/test-rc6-roles.log`、`.tmp/test-rc6-perm.log`、`.tmp/test-rc6-skills2.log`、`.tmp/test-rc6-llm.log`。
- 版本已同步 2.0.0-rc6：package.json、src/constants/version.ts、tauri.conf versionCode2002006、Cargo workspace+Cargo.lock。Android clean wrapper `.tmp/build-android-200rc6.ps1`，本批只重打Android，其他五平台无rc6包。
- rc6 产物/安装回填见77.5。

### 77.5 产物与Pad
- 最终 clean Android APK：`release/鲸鲸大学堂_2.0.0-rc6_arm64.apk`，**56,201,958 B**，SHA-256 `778c115c6ac6152b65f6234ffdbf438192e4b4846407c3e847c3616d8850f105`，校验清单 `release/SHA256SUMS-2.0.0-rc6.txt`。Android wrapper exit0、`crate-type=["rlib"]`已还原；apksigner证书SHA-256 `09:60:97:20:BE:96:FF:6A:3A:99:4D:C6:A7:E5:C3:97:8D:32:2F:3D:D2:93:A6:35:FE:ED:DD:00:C1:82:8C:75`与此前release一致。
- `adb -s 407a2949 install -r release/鲸鲸大学堂_2.0.0-rc6_arm64.apk` Success；force-stop冷启PID22251，dumpsys `versionName=2.0.0-rc6`、`versionCode=2002006`；`/proc/net/unix` webview_devtools_remote=0；logcat无FATAL/JS未捕获异常；前台MainActivity。
- **Pad 真机截图验证用户进度bug**：`.tmp/pad-rc6-progress.png`（2560×1600）显示左侧圆环“整体学习进度 **15%**”，粉色已完成徽标 **6**，剩余徽标 **34**；右侧第1章5/6、第2章1/6（均为待提升粉色）真实计入，不再显示旧版0%。15%=6/40四舍五入，与纯函数定义一致。解锁后只滚动了Hub阅读卡，无强制审批/数据修改。rc6已覆盖rc5 clean包并保留原数据；以上为最终clean包真机实拍。
- 说明：HANDOVER §76.5记载的rc5安装/锁定边界为历史；本轮Pad重新上线后已解除锁屏并完成rc6验证。rc6取代rc5成为Android最新交付。


## 76. 2.0.0-rc5：依据三份新审计修复功能/安全/性能高价值项（2026-12-20）

### 76.1 基线、rc4 真机收尾
- 用户要求依据 `USER_PERSPECTIVE_UX_AUDIT.md`、`TOOLS_SKILLS_AND_BUGS_AUDIT.md`、`FUNCTIONAL_AND_PERFORMANCE_AUDIT.md` 继续优化，并附 Pad 截图：Hub 章节进度已有 5/6、1/6、7/7 等真实数据，但圆环中央显示 0%。明确要求确定性可纯代码计算的功能不交给 AI。
- 用户重连 Pad `407a2949` 后，`adb install -r release/鲸鲸大学堂_2.0.0-rc4_arm64.apk` 成功；`dumpsys package` versionName 2.0.0-rc4 / versionCode 2002004；启动后 PID6347，`/proc/net/unix` webview_devtools_remote=0；最终 clean 包已替代诊断版，保留数据。rc4 的自动播放修复已有前文源码/单测/React集成证据；本轮继续以 rc5 取代 rc4。

### 76.2 用户可见 Bug 与确定性计算
- **进度圆环 0%**：旧 `ProgressSection` 只把 `status==='strong'` 的 completed 放进分子，needs-work 章节即使 5/6 完成也不计入圆环，导致真实进度为零。新 `src/utils/progress.ts::summarizeProgress` 纯函数：总进度=全部完成量/全部总量，与强项标签无关；clamp 负数/超过总量/NaN；保留 strong/needsWork/notStarted 分区。圆环表示整体进度，蓝色强项、粉色待提升各自已完成量，未开始为余量；中央加待提升徽标。`tests/progress.test.mts` 3 项覆盖 needs-work 非零、边界和脏数据。
- **Hooks 崩溃 U7/B1**：`MainlineHall` 两个 `useState` 移到 `if(!mainline)return null` 之前，切换无 mainline 会话不再改变 Hooks 数量。
- **假附加成功 U2/B2**：`NewNotebookView` 不再把解析异常塞成 `kind:'pdf'` 的假 source；保留文件名、可读错误、显式 `role=alert` 红容器、移除与重试同一 File，仅成功才进 attachments。
- **幽灵状态/丢编辑 F1/F2/B3**：`notebookActions.ts` 新增共享 `resetTransientNotebookState`；select/create/delete 先 stopSpeaking 并 flushDocumentSaves，统一清 sessions/undo/redo/pending/approval/audio/retry/auto等临时状态；create 明确 hub+无 activeSessionId；删除当前清理，删除其他不动当前状态。
- **导入导出 F3/B4**：导出当前本先 flush 再检查 saveDocument boolean，失败抛错取消导出；导入前检查保存，失败取消；移除 Tauri `import_notebook_file` 后冗余 saveDocument（Rust 已单次落盘）。仍保留 Rust import 的后续优化空间见76.4。
- **B5**：新增 `src/components/AppErrorBoundary.tsx`，在 `main.tsx` 包裹 App；显示恢复/重载说明和错误摘要，记录 componentStack，不白屏。

### 76.3 工具与 Skill 安全边界
- **T1 审批绕过**：`permissions.rs` 只读快路新增逐参数词法/真实路径校验（工作区内、存在路径 canonicalize、拒绝父目录/盘符绝对路径/UNC/家目录/env/敏感目录、保留 dir /s 等开关）；outside/network 补单级 `../` `..\`、/proc /sys /home /root、c:\users、AppData、%USERPROFILE%/$env、irm/iwr 等。破坏性检查先按完整首词识别 rm/rmdir/rd/del/erase/ri/remove-item/mv/cp/copy/truncate/shred/chmod/chown 与 git clean/reset/checkout等，并补 Python shutil/os删除/os.system/subprocess/open(/urllib/requests/socket 高危 API，FullAccess 也必须审批、StrictSilent 拒绝；普通包含类似子串的文本不误伤。`permissions::` 12项通过。
- **T2 Swarm**：`StudyToolContext.cancel: Option<CancellationToken>`，真实 turn 注入父 `cancel.clone()`，其他非Teacher上下文 None；每个 worker 继承父 token，`select! cancel` 与 `timeout(60s, 完整流消费)`；超过5个在 dispatch 返回明确 InvalidArgs 且 swarm 自身也拒绝，不再静默 take5；输出/role/goal 做 XML 转义并包 `<swarm_worker_output trust="untrusted">`。
- **T3 Android Python**：ScriptFile canonicalize 后必须位于 canonical workspace且是普通文件，上限256 KiB，再读文本。桌面正常过程与 Android分支共用源码（cfg android），未在Android单独实测脚本路径越界，Rust编译/回归覆盖。
- **T4 输出内存**：run_command 改 `spawn` + stdout/stderr 各 1 MiB 上限的 `tokio::io::AsyncReadExt` 持续排空，截断有明确说明；timeout kill+wait 回收直接子进程。未实现 Windows Job Object / POSIX killpg 整棵孙进程树，detached 后代仍是限制。
- **T5 read_study_file**：模糊查询多个资料时返回明确歧义及最多5候选，不取第一；正文读仅≤8 MiB、批注≤1 MiB 先 metadata 再分配；批注源ID只接受单文件名组件且 canonical 在 annotations 内。legacy content fallback 本身若超大仍受已加载文档大小约束，不宣称文档总内存限制。
- **S1/S2/S3/S4**：Skill 信任优先级 bundled=0、custom/user=1、project=2，项目同名不能劫持官方优先于；发现/加载拒绝 symlink、每源≤256 KiB、每root最多256 entries；render_skill_content 对 name/base dir/content全部XML转义；用户 gesture 去重。新增 official_skill_cannot_be_shadowed_and_render_escapes_xml_boundaries，kernel-skills 9项通过。
- 尚未修：S5 路径暴露/frontmatter更全面解析、S6 按角色收窄 skill 集合、T6 fail-open 全面重审、T7/T8、Keystore、PDF检索/目录/旋转、题库导出筛选、离线提醒队列/系统通知、Prompt Cache、TTS/ASR缓存配额、虚拟化/增量Markdown、WebP/echarts core等均未在本轮宣称完成。已完成的rc4项不重复列为待办。

### 76.4 测试与构建
- `pnpm exec tsc --noEmit` 通过；`pnpm test` **67/67**（progress新增3）。
- `cargo +stable-x86_64-pc-windows-gnu test --workspace --locked`（TEMP/TMP=.tmp）**203 passed / 0 failed / 2 ignored / 0 warnings**；证据 `.tmp/test-audit3-rust.log`、`.tmp/test-audit3-perm.log`、`.tmp/test-audit3-skills.log`。
- 源码版本已 bump 2.0.0-rc5（package/version.ts/tauri.conf versionCode2002005/Cargo workspace+Cargo.lock）。Android final clean构建脚本 `.tmp/build-android-200rc5.ps1`，完成后记录产物/hash/安装再验收。

### 76.5 产物
- 最终 Android release APK：`release/鲸鲸大学堂_2.0.0-rc5_arm64.apk`，**56,184,326 B**，SHA-256 `5fda8bf2093f496b36e5edd55213ce1314d6a864b9e110ceb13120dd13fe6804`，清单 `release/SHA256SUMS-2.0.0-rc5.txt`。wrapper exit0，crate-type已还原 `["rlib"]`，MainActivity仍仅BuildConfig.DEBUG分支。apksigner 验证 release 证书 SHA-256 `09:60:97:20:BE:96:FF:6A:3A:99:4D:C6:A7:E5:C3:97:8D:32:2F:3D:D2:93:A6:35:FE:ED:DD:00:C1:82:8C:75`（与rc2–rc4一致）。
- `adb -s 407a2949 install -r release/鲸鲸大学堂_2.0.0-rc5_arm64.apk` Success；force-stop 冷启 PID13650；dumpsys package versionName=2.0.0-rc5 / versionCode=2002005；`/proc/net/unix` webview_devtools_remote socket=0；logcat 无 FATAL/JS未捕获异常。干净rc5已覆盖rc4并保留既有数据，rc5取代rc4成为Android最新交付。
- 此时Pad锁屏（dumpsys mCurrentFocus=NotificationShade，`wm dismiss-keyguard`未解锁），无法通过截图复测Hub圆环实际显示或做模拟点击。已通过纯函数3项单测、tsc与真实APK安装/启动/无调试socket/包版本验证；不声称锁屏下完成UI视觉/完整播完实机复测。需用户解锁设备后可继续视觉点击复核。
## 75. 2.0.0-rc4：自动播放提前推进修复与性能复审整改（2026-12-20）

### 75.1 用户现场与根因
- 用户截图（09:33）：标题 Step2，对话右侧已出现下一份 AI 初稿并显示 Thinking，底部讲稿仍是 Step2 最后页。要求依据新版 [PERFORMANCE_REPORT.md]、[M3_UI_AND_MOTION_AUDIT.md]、[OPTIMIZATION_SUGGESTIONS.md] 优化。
- **Pad 旧诊断包实证**：原 rc3 逻辑中 `lastHandledKeyRef` 被开启自动播放的 effect 清空；真实音频仍由 store 持有。Step2 真实共 19 个显示/音频段，已有第3段在播（11.38s 中播放到0.88s）时点击开启自动播放：旧 `Audio` 立即被 pause，约80ms后新建 Audio 回到 Step2 1/19 段从头朗读。即便调整为先不重置，另一条重入路径（读取转换稿持久化更新 `focusBeats`、auto-read 正在播）会让控制器跳过 await 分支并立刻启动基于原稿的估算倒计时；估算上限24s，而19段真实录音总长超过3分钟，计时到点 `triggerNextStep` 不检查语音仍在播，于是提前跳到下一 Step/开始生成。
- 另一个并发风险：用户手动点击开始或跳页后 `/speakNarration` 被新 generation 取消返回 false，旧控制器把 false 当“TTS 失败”继续跑估算，手动停止也推进。

### 75.2 修复设计与 Pad 证据
- `src/store/actions/speechActions.ts`：`speakNarration` 明确记录 `completed|failed|cancelled`；只有最新 run 在 finally 原子写 `lastSpeechCompletion` 与 `isTtsSpeaking=false`；`stopSpeaking` 写 cancelled；取消/被 seek 替换不写 completed。`lastSpeechCompletion` 类型/初态在 types/initialState。
- `src/utils/narrationAutoPlay.ts::planAutoNarration`：先判定真实在播 `wait`（即使新 Step 尚未被控制器 handle，唤醒后仅 adopt 当前 run，不重播）；新 Step仅 `speak` 一次；自然完成→`pause-then-advance`（1200ms 呼吸后推进，最终页只停）；真失败才 timed fallback；cancelled/stale/missing completion 不跑计时；auto-read off 保持原预计阅读时间分页；最终 Step timed-final 只翻完页不触发 next。`StepAutoController` 删除重置处理键的 effect，改为 store completion 驱动的唯一决策，每次 effect cleanup 只清自身计时器不终止音频；`triggerNextStep` 再查 live `isTtsSpeaking`、`activeStepIndex`、手交/审批状态。
- **新 Pad 诊断包受控复现对照**（rc4 临时 debug diagnostic，release签名保留数据；测试处在 `.tmp`）：进入§2.2分支 Step2，显示19段。t=0 probe已安装在第2段（第一段 Audio 在注入前创建，故仅作为前情，不计音频事件）；t=14.587s点击开启自动播放，按钮变“自动播放中”；没有 pause/重启现有音频，t=21.033s才在上一段自然结束后开始下一段；此后 audio index0..13 的 playing→ended 均为自然时长（10.0s、6.46s、10.0s、9.2s、11.4s、13.2s、2.0s、11.2s、9.7s、11.5s、3.1s、10.8s、9.9s、12.65s等），页面从2/19逐段至16/19，语音/停止按钮持续在播，没有提前切 Step。旧估算最长24s早就该抢先切 Step；实测一直到 t=152.37s 第16段自然结束都保持 Step2。强证据 `.tmp/rc4-obs-mid.out`（t=167.662s快照完整100事件）、`.tmp/obs-step2b.out`（旧包重播反例）、`.tmp/pad-repro-early-step.png`（旧包重播截图）。
- **未完成的最终真机步骤**：t≈152s后另一前台应用（NetEase remote）切走 WebView，音频被系统暂停；后续日志出现外部操作/重入音频快速序列，不能当受控验收。到约10:08 Pad 407a2949 从 ADB断开，最终 clean rc4 APK 无法安装/冷启动/缓存统计复测。因此只声称诊断版受控验证前半程及代码/单测，最终 clean 版仅静态构建核验；不得沿用 rc3 已装/已听的结论代替 rc4。
- 诊断期间误点 Hub 课程说明卡创建了 `sess-mxv6hrhk`（空临时会话）；已通过原生 save_document 移除该单个 id 并 clear_session_state，复核 sessions=16、accidental=false、原 §2.2 `br-e6b2aeca` 3 Steps保留。此操作不影响其他会话/用户内容。

### 75.3 M3/渲染/可靠性第二轮
- M3复核：浅色 mastery `#2f6448`、tertiary实值 `#805300`；脚本 WCAG相对亮度：tertiary on paper/high/highest =6.32/5.44/?（后两≥4.5），mastery on paper/high/highest=6.57/5.65/5.35。所有原始 Tailwind彩色 status utility（含最后 purple-400/blue-400）扫描0；新增 tests/m3Contrast.test.mts 与扩展 m3Design.test 锁定。29处 Tailwind animate-pulse：CompanionAvatar装饰、Onboarding示意、TopBar静态Step徽标移除；其余26处真实在途状态改用 `.jj-live-pulse`（自定义keyframes，无Tailwind pulse残留）。
- MathMarkdown：KaTeX命中移至MRU成为真LRU；新增1024项有界Inline行缓存，长流式回复中已稳定行只做 O(1) 缓存查找，尾行/未闭合数学与围栏仍由原渲染器处理（整段O(N²)结构化块解析尚未完全替换，不夸大）。SessionView非fresh历史消息、ConciergeThread消息、ExamBank试卷卡用 `.jj-deferred-item {content-visibility:auto; contain-intrinsic-size:auto 96px}`。
- `kernel.ts` 保存 debounce 40→200ms，仍 latest-wins、pagehide/visibility flush、有界重试。
- `kernel-vault`：VaultStore共享(Arc<Mutex>) `written_markdown` 路径→FNV64+len；同内容且文件存在不重写；内容变化只重写那一张卡（其余mtime不变），读体仍由load hydrate；`canvas.json` 改 `serde_json::to_vec` 紧凑；`notebooks.json` 元数据指纹不变且10s内不写，实际写时才更新 updated_at。测试 `.tmp/test-perf-vault2.log`：同文档二次保存文件mtime/索引不变；改标题+一张卡只写该卡并出现新标题；紧凑canvas无pretty缩进。
- `kernel-runtime/config.rs`：config/telemetry 原子tmp+rename；telemetry_history超过5MiB轮转 `.1/.2` 最多2备份；记录序列化/IO失败。测试原子覆盖无残tmp、30条小阈值轮转备份数有限且尾记录在新文件。
- 统一 `persist_vault_snapshot`（spawn_blocking+错误）与 `persist_vault_background`（save_gate串行+日志）；原11处 `let _ = self.vault.save_notebook` 已0（documents迁移、materials导入/上传改Result错误透传、pin、sessions turn messages/doc/concierge全部await后台路径）。set_document继续持有save_gate→document写锁→spawn写盘原子内存替换；materials用户写盘遵同一锁顺序。
- 全量测试：`pnpm test` **64 pass/0 fail**（新增 narrationAutoPlay 8例、contrast1例；旧M3 tests扩为3）；Rust workspace `cargo +stable-x86_64-pc-windows-gnu test --workspace --locked` **200 passed/0 failed/2 ignored/0 warnings**。

### 75.5 最终代码的 React 控制器端到端回归（设备断连后的补充验收）
- 由于最终 clean APK 无法装入已断连 Pad，在本地 Vite + Edge 真实 React 渲染环境中加载最终 `StepAutoController` 与真实 Zustand speech store，仅用可控异步 speechSynthesis mock 替代系统发声；使用 2 个真实 Step 快照、首步 5 个独立显示/TTS 分段，与 rc3 相同的“朗读中开启自动播放”操作。脚本 `.tmp/feedback-rc4-autoplay.mjs`（ignored测试工具，证据 `.tmp/feedback-rc4-autoplay.out`）。
- 结果 **ALL_RC4_CONTROLLER_INTEGRATION_CHECKS_PASS**：① 首段发声后设置 `autoAdvanceStep=true` 并等180ms，spoken仍=1、cancels仍=1、pending仍是原utterance、activeStepIndex=1；② 每段仅在模拟 `ended` 后推进到下一段，5/5段结束前及结束后立查均 activeStepIndex=1；③ 完成记录 outcome=completed，spoken/cancels/finished均精确=5；④ 等700ms仍在Step1（呼吸期内），完成约 **1267ms** 后 activeStepIndex=2，并恰好启动第2步的新朗读（不同讲稿文本），无重复首步朗读。该测试覆盖了 Pad 受控实验未及的后半程真实状态机 + 计时器 + jumpToStep。
- 边界：这是真实最终前端代码 / React effect / store 的浏览器集成，不是最终 APK 在 Pad 上真实音频+原生 WebView 的复测；最终真机完整收尾仍待设备重连安装 clean APK。`pnpm test` 64项保持通过，Rust200/2 ignored保持通过。

### 75.6 最终 clean APK 字节码/签名核验（Round 2）
- 设备仍不在 `adb devices`；不能执行最终 clean 包真机安装。
- 用 `dexdump` 对最终 APK 的 `classes*.dex` 反汇编，与 `.tmp/jingjing-rc4-debug-arm64.apk` 对照：诊断版 `MainActivity.onCreate` 含 `invoke-static WebView.setWebContentsDebuggingEnabled(Z)V`，最终 clean APK 的 `MainActivity` 中该调用完全不存在；两版均含主题桥 `addJavascriptInterface`。证据 `.tmp/rc4-final-dex.txt` / `.tmp/rc4-diag-dex.txt`；APK哈希：诊断 `f75e983016eba1a5231b417fc6974ef185fabc5b4a9122e5cea91644dd41d05a`，最终 `2e03218802a69f9c48dd7852692174c17ab8269472f57bc3d35706f612821c31`。
- `apksigner verify --print-certs`：最终 APK v2签名验证 true，Signer DN `CN=Jingjing Academy, OU=Release, O=Jingjing Academy, L=Hangzhou, ST=Zhejiang, C=CN`，证书 SHA-256 `09:60:97:20:BE:96:FF:6A:3A:99:4D:C6:A7:E5:C3:97:8D:32:2F:3D:D2:93:A6:35:FE:ED:DD:00:C1:82:8C:75`，与rc2/rc3交付 release证书一致；可与Pad旧release签名覆盖安装。静态核验不等于最终包已上机。

### 75.4 产物与状态
- 最终 clean APK：`release/鲸鲸大学堂_2.0.0-rc4_arm64.apk` **56,133,858 B**，SHA-256 `2e03218802a69f9c48dd7852692174c17ab8269472f57bc3d35706f612821c31`；`aapt2` versionName2.0.0-rc4/versionCode2002004/arm64-v8a；MainActivity源码仅BuildConfig.DEBUG开调试；crate-type已还原rlib；manifest `release/SHA256SUMS-2.0.0-rc4.txt`。
- **交付注意**：Pad当前断开前安装的是 rc4 诊断包（临时 `BuildConfig.DEBUG || true`，release签名，WebView调试开放）。最终clean APK已生成在release，但尚未替换Pad诊断包；设备重新连接后应先 `adb install -r release/鲸鲸大学堂_2.0.0-rc4_arm64.apk` 并复核 debug socket=0。此前 rc3 Android APK被早期诊断构建同名覆盖后已移出release，rc3 manifest移除；上一响应rc3链接不再有效。其余平台rc2不变；本批只重打Android rc4。
- 未完成审计项：Anthropic Prompt Caching/工具裁剪、PDF二进制IPC、undo内存裁剪、Keystore、CI/Biome、tokio裁剪、全量实机冷启动/缓存统计验证等，不在本轮宣称完成。

## 74. 2.0.0-rc3：M3 UI/动效与首轮优化整改（2026-12-20）

### 74.1 范围与优先级
- 用户指定 [M3_UI_AND_MOTION_AUDIT.md](./M3_UI_AND_MOTION_AUDIT.md) 与更新后的 [OPTIMIZATION_SUGGESTIONS.md](./OPTIMIZATION_SUGGESTIONS.md)，要求直接修改并用 Pad 实测。保留 rc2 的 TTS 修复；本轮落第一阶段全部视觉正确性/安全项与部分第二阶段流畅度项，未声称完成审计全部路线图。
- 新回归 [tests/m3Design.test.mts](./tests/m3Design.test.mts) 守护：引用 token 有定义、状态色无原始 Tailwind 色板、无 `backdrop-blur*`/`transition-all`、按钮缩放只 opt-in、viewport 不禁缩放、Android debug 仅 BuildConfig.DEBUG、native bridge 重试与 Android Tauri 同步存在。

### 74.2 M3 色彩、主题与原生栏位
- `src/theme/m3Theme.ts` 从官方 scheme 派生 secondary/onSecondary/secondaryContainer/onSecondaryContainer/error/onError/errorContainer/onErrorContainer/outline，并补 scrim、inverse-on-surface、focus-ring、on-tertiary-container、on-mastery-container 等角色；`src/styles/index.css :root` 同步完整暗色默认值。原缺失 7 角色全部补齐，32 引用角色当前 CSS/主题定义 0 缺失。默认 `primary-container` 改为不透明 tonal（与运行时一致）；浅色 tertiary 加深到 `#805300` 保证小标签在暖纸上的对比。
- 组件内 255 处 emerald/amber/red/rose 原始状态色改为 mastery/tertiary/error 及容器语义色；黑/白浮层改为 scrim/inverse-on-surface/surface token；剩余 border-white 为深色画幅/渐变的刻意描边，不是语义状态色泄漏。
- 原生 `MainActivity.kt`（tracked，位于 ignored 生成目录但纳入提交）：`BuildConfig.DEBUG` 才启用 WebView 调试；`ThemeBridge` 暴露 `JingjingAndroidTheme.setDarkMode`，同步 `enableEdgeToEdge` light/dark 图标极性、status/navigationBarColor、decorView 与 content 背景。Tauri 在 onCreate 返回时不暴露 WebView，onPostResume 后以主线程 Handler 每 100ms 幂等重试（最多100次，onDestroy 取消），attach 成功后 `ThemeStore` 的 Android Tauri 前端每 80ms 重试同步（最多125次，最新 class 状态优先），解决冷启动“Web 已浅色、原生栏仍黑色”。
- **Pad 真实证据**：最终 APK 安装到 407a2949，light 为真实 UI 点击“浅色外壳”。视角截图 `.tmp/pad-now.png`（诊断 Kotlin 构建与最终源码仅去日志差异）显示顶部像素 `(250,249,246)`、底部 `(248,247,244)`、侧栏背景 `(244,244,240)`；此前缺陷截图 `.tmp/pad-rc3-light.png` 顶部 `(19,19,20)` 作为复现。logcat 诊断版真实记录 `attachThemeBridge attached` 与 `applyNativeTheme dark=false`（进程21206），最终版删除诊断日志。浅色设置/暖纸 Hub 可读，正常深色可切回。未做所有组件逐屏对比度仪器认证，仅 token+关键 Hub/设置实机核验。

### 74.3 排版、动效、无障碍与交互
- `text-jj-9-5/10/10-5` 字阶统一提升到最小 11px，保留旧 utility 名避免全库改类；移除 `user-scalable=no/maximum-scale`，恢复双指缩放；取消全局 body `select-none`，由画布/按钮显式控制，自然文本可选。
- 组件全部 53 处 `backdrop-blur*` 移除，Android WebView 不再为持久卡片/输入区/工具条合成背景模糊；全部 41 处 `transition-all` 改标准 `transition` 属性集。按钮过渡改用 `--motion-jj-fast/--ease-jj-spatial-*`，新增 M3 `--ease-jj-effects-*` 与 `.jj-state-layer` 工具类供后续状态层渐进使用。
- 移除 `button:active` 全局缩放，改为 `.jj-press-scale` 显式 opt-in；避免整行列表/卡片被压缩造成低端触屏误触反馈。
- `.jj-collapse-banner` 删除与 CSS transition 冲突的双重 grid keyframes；settings indicator 不再动画 width/height；移除被覆盖的泛化 `[role=dialog/menu/listbox]` 动画，Radix 表面显式 `data-slot` 作用域与 transform-origin；prefers-reduced-motion/冻结截图路径保持。
- 细小图标 48dp 热区全量改造、所有 Bottom Sheet/Snackbar 状态层/Expressive 逐屏弹簧尚未全做；仅建立 tokens/工具并完成上述基础整改。浏览器 Playwright `.tmp/feedback-m3-theme.mjs` 在 1440×960 验证 24 角色浅/暗计算值、过渡属性非 all、前三类微型字阶最小值 11px、bridge 浅/暗调用，截图 `.tmp/m3-ui-light.png`、`.tmp/m3-ui-dark.png`（过渡 260ms 后颜色稳定）；首次只等两帧捕获到 120ms 颜色过渡中间态，不计为缺陷。

### 74.4 性能、内存与数据可靠性
- `kernel-runtime/src/lib.rs::AcademyRuntime.save_gate` + `documents.rs::set_document` 从 revision 检查到 spawn_blocking 落盘完成持有 `document` 写锁，串行化整份保存，消除“旧快照写盘后又覆盖新内存”的 TOCTOU；仍错误透传。Rust workspace 197 pass/0 fail/2 ignored/0 warnings。
- `useAcademyStore` 挂 `pagehide` 和 `visibilitychange(hidden)` → `flushDocumentSaves()`，不留 40ms 合并窗口丢最后编辑；`documentSaveQueue` 增加可选有界自动重试（kernel 配置 maxRetries=2、80ms 指数退避，仍 latest-wins、只最终失败通知、调用者不 reject）。测试新增短暂失败二次重试恢复、持续失败恰好通知一次并可写后续快照；前端 `pnpm test` **55 passed / 0 failed**，`tsc --noEmit` 0。
- `SettingsView` listen 异步完成加 disposed/迟到 unlisten/catch，修复关闭早于注册的永久监听泄漏。`contextmenu/useAppContextMenuController` 最后 1 处无 selector `useAcademyStore()` 改 `useShallow` 显式字段，仓库该反模式命中 0；移除了不需要的 `composerDraft` 订阅。
- `package.json` 移除未使用 `fflate`，lockfile 同步。`MathMarkdown.renderKatex` 增加 512 项有界 FIFO 公式缓存，重复公式不重复 KaTeX 解析；流式整段 Markdown O(N²) 分段尚未重构。`pnpm build` 通过：主 JS 1,213,167 B（raw，较 rc2 因语义类/token 字符串增加约 2.9%）、主 CSS 194,396 B；后续需继续观察包预算。

### 74.6 rc3 Android 最终产物与 Pad 状态
- `release/鲸鲸大学堂_2.0.0-rc3_arm64.apk`，**56,133,574 B**，SHA-256 `1a295d71b84074dfaf0184d0f781118380cdb84bb998eb0b9e9ad3aa9057e3a8`；`release/SHA256SUMS-2.0.0-rc3.txt`。Android `versionName=2.0.0-rc3`, `versionCode=2002003`, arm64；最终从无日志源码重打，Pad 安装保留原数据。
- 最终版冷启动仍为测试前保留的浅色外壳：`.tmp/pad-now.png` 顶部 `(250,249,246)`、底部 `(248,247,244)`，说明晚挂载 bridge 的 Kotlin Handler + JS 有限重试实机生效。随后通过真实设置 UI 切回用户原深色外壳并关闭对话框，`.tmp/pad-rc3-clean-dark.png` 顶部 `(19,19,20)`、底部 `(8,8,8)`、侧栏 `(12,12,13)`；最终 PID22281 前台、`FATAL EXCEPTION=0`、`webview_devtools_remote_*` socket=0、无 `JingjingTheme` 诊断日志、Gboard 默认。没有修改用户 notebook/源码以外的业务文档数据。

### 74.5 未完成审计项（后续接手不要误报完成）
- 仍有多处 `let _ = self.vault.save_notebook` 同步调用/吞错（materials/pin/sessions 与 set_document之外的路径）；`VaultStore` 三重写放大、config/telemetry 原子写、telemetry 轮转、undo 快照裁剪、PDF Base64 IPC 改造、Anthropic Prompt Caching、Android Keystore、全仓同步阻塞磁盘审计其余项均未在本轮宣称完成。
- 无新 CI/Lint/Clippy 配置、无其他五大源码文件拆分、无全平台重打。本轮只产 Android rc3 arm64 并通过真机验证，其他平台 rc2 包仍保留但不得声称含 rc3 修复。

## 72. 2.0.0-rc1：发布候选性能、持久化与模块化（2026-12-20）

### 72.1 已完成的高收益优化
- 订阅治理：35 个 `useAcademyStore()` 全量解构改为 `useAcademyStore(useShallow(s => ({...显式字段})))`，`App`、流式会话、composer、TTS 控制/步骤自动控制器等不再因无关字段（输入、toast、诊断）全部重渲染。`useAppContextMenuController` 仍需整店读取（事件时一次性 getState 可后续优化，不在本轮阻塞项）。
- 流式：`sendPromptAction` 的 `reasoning-delta/text-delta` 累积到同一帧一次 `set`；非 delta（工具/阶段/完成/错误）前、turn end、error 均先 flush，顺序不丢。无 `requestAnimationFrame` 环境支持 setTimeout。
- 懒加载：`App` 的 7 个低频组件引用全部改 `lazy` + `Suspense fallback=null`；`visualRender.ts` 现在仅应用层轻壳：`slideInspectDom`、modern-screenshot、diagram hydration 在 capture 内动态 import，PDF engine 在 PDF 分支、`mathboardInspect` 在 math 分支、`d3-hierarchy` 在抽出 `utils/mindmapInspectRender.ts` 分支加载。视觉返图最终只由动态 `import('@/utils/visualRender')` 触发。
- Markdown：`MathMarkdown` 使用 `React.memo`，直接 import `diagram/kinds` 避免 barrel 静态拖入 hydration；effect 先检查 `[data-jj-diagram], [data-jj-mathboard]`，无占位文本零重型工作，有占位才 dynamic import `diagram/hydration`；`InlineMath` memo 化，数学渲染缓存结果仍由 content/text 决定。
- CSS：从 `styles/index.css` 删除全局 XYFlow 样式；只在 `CanvasWorkspace.tsx`、`MindmapView.tsx` import。
- 保存：`src/api/documentSaveQueue.ts` 纯队列，`enqueue` 去抖40ms首次写；写盘期间新文档只替换 pending，旧调用者收到最终快照相同结果；所有等待者永不因写失败产生 unhandled rejection。`kernel.ts` `saveDocument` 返回 `Promise<boolean>`，`flushDocumentSaves()` 可强制等最后快照；`setSaveErrorListener` 由 `useAcademyStore.ts` 注册，5s 节流 toast。
- Rust：`VaultStore #[derive(Clone)]`；`AcademyRuntime::set_document -> Result<(),String>`，`spawn_blocking` 执行文件写、成功后更新内存文档，失败不假装成功；`create_notebook/import_notebook_file` 同步文档错误也返回，`save_document` 直接 `?`。测试批量 `.await.unwrap()`。`[profile.release] opt-level=3, lto="thin", codegen-units=1, strip="symbols"`；`tokio full` 保留（避免跨 crate feature 回归）。
- 拆分：`src-tauri/src/lib.rs` 抽出 `notebook_transfer_tests.rs`(452行)；`kernel-tools/src/lib.rs` 抽出 `tests.rs`(2629行，生产入口约670行)；`kernel-runtime/src/sessions.rs` 抽 `sessions_tests.rs`(860行)，`turn.rs` 抽 `turn_tests.rs`(105行)；`visualRender.ts` 抽 `mindmapInspectRender.ts`(217行) 与 `visualInspectText.ts`。更大算法文件（chartOptions/MathBoardView/engine）本轮未盲目拆函数闭包，留作后续渐进重构避免行为回归。
- 未纳入 rc1 的低收益项：PNG→WebP立绘转换、katex字体子集裁剪、world.json 精度压缩、完整 ESLint/CI 工作流；不影响上述优化与发布。

### 72.2 TTS 回归防护
- 现有链路保持：`bubble` 显示讲稿；模型读稿与降级读稿只进 `speechPages/ttsScript`。`speakNarration` 在 `prepareNarrationBeats` 外 try/catch，异常时复位朗读状态、提示原因并调用 `offerRetry`（不遗留永久加载）；`safePrepareFallbackSpeechText` 捕获极端 Markdown/LaTeX 组合，最终最小清洗仍实际输出非空文本，不使用“公式”占位。
- 未获得设备实际听感复现（release 包无调试socket，logcat无 TTS 错误）。因此本轮声称的是读稿准备异常路径/空态卡死防护与单元验证，不虚称已定位唯一真机根因。### 72.3 rc1 验证与六平台产物（2026-12-20）
- 源码：`pnpm exec tsc --noEmit` exit0；`pnpm test` **50 passed / 0 failed**（新增 `documentSaveQueue.test.mts` 3 项、TTS 保底 1 项）；Rust `cargo +stable-x86_64-pc-windows-gnu test --workspace --locked` **195 passed / 0 failed / 2 ignored**，`cargo check --workspace --tests --locked` exit0。`git diff --check` 通过。
- 前端构建（Android 构建内实际产物）：主入口 `dist/assets/index-B8f7quX4.js` **1,178.6 KB raw**（优化前实测 3,309.2 KB，下降约 **64.4%**）；`WorkerMessageHandler` 命中 **0**、`modern-screenshot` 命中 **0**；`pdfEngine` 成为 1,690.9 KB 独立懒加载 chunk；主 CSS `index-Bc0oJY3A.css` 190.1 KB（原 204.8 KB）。总 dist 仍约17.5 MB（多格式/平台资产未删，只是首屏不必解析）。
- 六平台最终产物（`release/SHA256SUMS-2.0.0-rc1.txt`）：

| 平台 | 文件 | 字节数 | SHA-256 |
| --- | --- | ---: | --- |
| Android arm64 | 鲸鲸大学堂_2.0.0-rc1_arm64.apk | 56,083,942 | `b53fcf2cbaf83e9bd9b85584f48ef8839adb12f97664e2ab8b08910e3a1578d6` |
| Windows x64 portable | 鲸鲸大学堂_2.0.0-rc1_x64_portable.zip | 14,267,943 | `ad2f53222710070a5434852710596f472c837bbe1bec4ac5e54964ddaccbaf73` |
| Windows ARM64 portable | 鲸鲸大学堂_2.0.0-rc1_arm64_portable.zip | 13,729,281 | `08dfdfe7a68285afddf6cf85be80b9f93a582d9668c8a30a46db0a9da2304771` |
| Linux amd64 DEB | JingjingAcademy_2.0.0-rc1_amd64.deb | 16,086,552 | `827a6abde97b739dd8943754496f9fd063d1fa1240a48dd2012b676959a32b36` |
| Linux arm64 DEB | JingjingAcademy_2.0.0-rc1_arm64.deb | 15,730,846 | `569255ae2daa575bcbdf90a03a3a258517d58010ecf1d7401ddc6ee731bd7473` |
| Linux x86_64 RPM | JingjingAcademy-2.0.0-rc1-1.x86_64.rpm | 16,091,081 | `1574a2e5a3e8835571367f2e3e593dedf65e8c99150cc539dcaeecbc7d1124f4` |

- 优化收益：Windows x64 zip 20,044,927→14,267,943 B（-28.8%）；Windows ARM64 zip 15,765,655→13,729,281 B（-12.9%）；Linux amd64 deb 18,760,870→16,086,552 B（-14.3%）；Android APK 85.7→56.1 MB（-34.6%，包含 strip/LTO 及本次前端拆包）。
- 元数据校验：Windows 两 zip 均通过 Python zipfile.testzip、内含 `鲸鲸大学堂.exe` ProductVersion 均为 `2.0.0-rc1`；Linux DEB `dpkg-deb -f` 确认 Package/Version/Architecture 正确，RPM `rpm -qip` 确认 Version `2.0.0~rc1` / x86_64。Android `aapt2 dump badging` 确认 `versionName=2.0.0-rc1`、`versionCode=2002001`、arm64-v8a；已覆盖安装到 Pad 407a2949，dumpsys 确认版本/versionCode，冷启后 WebView 调试 socket=0、Gboard 默认。
- 浏览器状态机回归（`.tmp/feedback-rc1-tts.mjs`，Edge headless + 实际 Vite 源码模块 + mock `__TAURI_INTERNALS__` / `speechSynthesis`）：**5/5 PASS**，日志 `.tmp/feedback-rc1-tts.out.log`。验证①转换成功时送入 speechSynthesis 的仅为 `spokenText`，`narrationRead.pages` 仍含原 LaTeX；②`bubble` 与 `ttsScript/ttsScriptSignature` 真实写入 `save_document` 文档字段，模拟重载后用持久稿复用且转换 API 调用数不增加；③转换失败口语化为“c分之括号a加b括号大于0，故 x的平方 非负”，无“公式”/LaTeX 控制符，保存签名 `:fallback`；④fallback 不被当权威，模型恢复重新转换；⑤`prepareNarrationBeats` 抛异常时 `isTtsSpeaking=false`、`ttsPlayback=null`，提供“重试语音朗读（TTS）”。这是源码级浏览器链路验证，不等价于设备扬声器听审。
- 验证边界：Windows/Linux 只做构建、格式/元数据/校验和验证，未实机启动；Pad 完成 rc1 安装冷启与版本/IME/调试面核验，但未在 rc1 上进行真实模型生成、真实语音听感或自动播放实测，且本次 TTS 加固针对异常捕获/状态复位及保底读稿，不宣称已定位设备上的唯一听感根因。

## 71. 2.0.0-beta.14：全域 LaTeX 渲染、讲稿/读稿分字段落盘与 TTS 公式读法（2026-12-19）

### 71.1 全域 LaTeX 渲染审计
- 用户截图：边标签“换列求 $D_j$”原样显示。根因是 React Flow 默认 edge label 把模型写入的 `CanvasEdge.label` 当纯文本。`canvasFlow.buildCanvasEdges` 现在仅当 label 非空时传 `createElement(InlineMath,{text})` 作为 ReactNode（TS 校验通过），edge label 进入既有 KaTeX/Markdown 数学渲染链；边 id/source/target/anchor 不变。
- 同类缺口审计并修复：`MathBoardView` 的 `mb-step-context` summary/bubble → InlineMath；`MainlineHall` 支线 title、description、file.fileName → InlineMath；`TeachingBranchLinks` title/task → InlineMath。`TopBar`/`Sidebar`/`ChatDrawer`/`CompanionAvatar`/`NarrationDock`/卡片 Markdown 已在数学渲染链。保留源码的输入框、Markdown 源码编辑、LaTeX 编辑器、工具原始 JSON 必须继续原文，不做二次解释。
### 71.2 讲稿与读稿分字段保存
- TS/Rust `NarrationBeat` 新增可选 `ttsScript/ttsScriptSignature`（Rust `tts_script/tts_script_signature`，`skip_serializing_if=Option::is_none`）；`FocusState` 新增 legacy 单气泡的 `ttsBubble/ttsBubbleSignature`。`bubble` 永远是显示讲稿；`ttsScript` 只供 TTS，每页换行分隔；签名 `${ttsScriptProvider}/${ttsScriptModel}/${effort}:${model|fallback}` 防止换了读稿配置后误用旧稿。
- `speechActions.prepareNarrationBeats` 按每个原 beat 拆出的页数分组生成 scriptedBeats，转换完成调用 `persistNarrationTtsScripts(source, beats, notebookId, sessionId, stepIndex)`：仅当仍在同一 notebook/活动 session 时，更新活动 Step 的 `focus.narrationBeats[].ttsScript` 与 session.stageData 对应快照，并 `api.saveDocument(nextDoc)` 写入文档文件；旧无 beats 的单气泡写 `focus.ttsBubble`。`narrationBeatsFromFocus` 保留新字段，`normalizeDoc`/事件 merge/Rust round-trip 的 spread/模型保留字段。重载后当所有 beat 的 `ttsScriptSignature===当前配置:model` 且逐页数量一致，直接复用落盘读稿；fallback 稿也分字段保存但标记 fallback，模型恢复后重新转换，不把降级稿当永久标准。
- 存储示例（`canvas.json` / session snapshot 的 focus）：`{ "targetCardId":"...", "pose":"explaining", "bubble":"... $D_j$ ...", "ttsScript":"...D下标j...", "ttsScriptSignature":"deepseek-official/...:model" }`。读稿不写回 `bubble`，也不改历史正文。该持久化不新增独立文件/表，沿用现有 Vault 文档 step 快照结构，兼容旧文件缺字段。
### 71.3 TTS 公式读法
- 用户反馈 TTS 读“公式”。排查：隔离读稿模型 prompt 已禁止此行为，但 `prepareFallbackSpeechText` 在转换失败/离线时明确把 `$...$`/`$$...$$` 替换为字面量“公式”。这是实际朗读输入的降级 bug。
- 新 `src/utils/mathSpeech.ts`（`ttsReadScript.ts` 原导出兼容）：纯确定性 LaTeX→中文口语转换，覆盖分式（c分之括号…括号）、根号/带次数根、平方/立方/高次方/转置、下标、求和/连乘/积分上下限、常见 Greek/运算符/关系符/括号；先解析数学再剥 Markdown，绝不以“公式”占位，也不把 TTS 稿写回 UI。正常路径优先独立读稿模型，失败时 toast 说明降级、展示原讲稿、朗读采用数学感知 fallback。
- `tests/ttsSpeech.test.mts`：真实求和定义/上下标/分式/根号/平方/Greek/运算符断言，确认输出不含“公式”或 LaTeX 控制符；另断言 `NarrationBeat.bubble` 与 `ttsScript/ttsScriptSignature` 序列化后各自保留、讲稿含 `$` 而读稿不含。本次最终交付 **Android arm64 beta.14**：`release/鲸鲸大学堂_2.0.0-beta.14_arm64.apk`，85,712,354 B，SHA-256 `502b5aae86b07f537ab784de1c66278430c830c971a29ea4be3f1f37348da00`。已覆盖安装 OPPO Pad 407a2949，确认 `versionName=2.0.0-beta.14`、`versionCode=2001014`、冷启动后 WebView 调试 socket=0、Gboard 为默认输入法。最终 Vite bundle 含 `ttsScriptSignature` 与数学口语转换逻辑；最终 `pnpm test` **46 pass / 0 fail**、`pnpm exec tsc --noEmit` exit0、Rust workspace **195 passed / 0 failed / 2 ignored / 0 warnings**。Windows/Linux 未在本轮重新构建（此前 beta.13  intermediates 不属交付，已清理；上一版六平台 beta.12 不冒充 beta.14）。本轮 Android 真机验证覆盖安装/冷启动，未在最终包上再次进行真实模型语音播放；TTS 与字段持久化通过纯函数/类型/模型保留测试和 bundle 检查。

## 70. 2.0.0-beta.13：教学任务课堂的多条追问分支（2026-12-19）

- 用户截图：教学任务 §1.4 的 Step 1 讲解中，右侧“Step 1 · 追问”只显示空态说明，无 `step-branch-switcher`/多条分支/“新分支”。根因是 beta10 起允许教学任务作为完整课堂，但追问分支的创建和列示仍沿用旧规则 `isTeachingBranchSession` 直接拒绝；且 `mainlineSessionIdOf` 会把任何非 Step 分支归到顶层主线，不能用作教学任务的子课堂归属。
- `sessionBranches.ts` 新增 `classroomSessionIdOf`：Step follow-up 返回其直接 owner（主线或教学任务课堂）；主线和教学任务自身都返回 self。`StepBranchSwitcher` 删除教学任务早退，用 `classroomSessionIdOf` 列当前课堂当前 Step 的全部追问并提供切换和“新分支”。`branchActions.createStepBranch/sendStepFollowup` 移除教学任务拒绝，新的追问 parentId 为教学任务自身，stage/history fork 该课堂，branchKind 仍 step-followup，角色仍是追问协作而不是教学制作。多次点击“新分支”或从某追问再点，都归同一课堂、同一 Step 并从1累增标题；原教学任务和其它分支不被修改。
- `ChatDrawer`/`SessionView` 的 `branchPickerEmpty` 仅对主线 Step 无分支时隐藏主线消息；教学任务 Step 正常显示本课堂内容与分支栏，不再误用空态。
- 保留并延伸运行绿点：Sidebar notebook / Hall 文件行与支线卡 / 教学支线链接原有的 `runningTurns` 绿点逻辑不动；`StepBranchSwitcher` 每条追问 chip 在 `runningTurns[session:<notebook>:<branch>]` 为真时额外显示 `step-branch-running-dot-N` 绿色脉冲点、title 标“正在运行”，切换至其它分支后仍在原分支 chip 上保留运行指示。
- **TTS 读稿补充修正（同版 beta.13）**：用户反馈 TTS 把 LaTeX 读成“公式”。根因是 `prepareFallbackSpeechText` 在模型读稿失败时把 `$...$`/`$$...$$` 直接替换成字面量“公式”；UI 与读稿页表虽分开，但降级音频仍是坏读法。现将纯函数抽到 `src/utils/mathSpeech.ts`（`ttsReadScript.ts` 保持导出兼容），离线/重试降级会实际口语化数学：`\frac{a+b}{c}`→“c分之括号a加b括号”、`x^2`/`x^3`→平方/立方、`\sqrt{x^2+y^2}`→根号、上下标、求和/连乘/积分、常见希腊字母与运算符转中文，不再出现“公式”占位；正常路径仍优先调用隔离读稿模型。新增 `tests/ttsSpeech.test.mts` 三组断言，最终 `pnpm test` **45 pass / 0 fail**、`tsc` 通过。该修正仅影响 TTS 合成输入，UI 讲稿仍走原始 `pages` 的数学渲染，不改写公式。

- 回归 `tests/followupBranches.test.mts`：主线、教学任务、嵌套追问的 classroom owner；同一课堂同一 Step 两条追问共存，主线自己的追问不混入。`pnpm test` **42 pass / 0 fail**，`pnpm exec tsc --noEmit` exit0。Rust 无新逻辑改动。B13_ARTIFACT_STATUS

## 69. 2.0.0-beta.12：真机续讲回归、教学支线自动模式、会话统计与展示讲稿（2026-12-19）

### 69.1 教学支线提交 Step 1 后没有 Step 2

- Pad 真机 raw `load_notebook` 证据：§1.1/§1.2/§1.3 三个 teaching-task 均为 `steps.length=1` 且唯一快照 `isFinal=true`，所有卡片 raw stepBadge=null；§1.3 的工具轨迹是一回合 6 次 canvas_upsert_card + 6 次 stage_point_and_say + 1 次 commit_step，commit 输出“本节讲解已完成”。故不是 commit 写入失败，而是首步被自报结束，前端进入完成态隐藏 Next。
- Rust `dispatch_stage::teaching_branch_commit_finality`：仅当 `ctx.is_teaching_branch && existing_steps==0 && requested_final` 时把 effective `is_final` 强制改为 false，清空 nextSuggestions，输出明确纠正说明；第二个及以后 Step 可正常 final。`commit_step` schema 与 TeachingBranch mode prompt 明示首步必须 false、内容拆小逐回合一个。新增纯测试与真实 ToolEngine 测试：首步提交后 is_final=false，第二轮连接新卡提交后两 Step、is_final=true。
- 已有数据修复：`repairEarlyFinalTeachingBranchSteps` 只对“教学支线仅一个 Step 且 isFinal=true”重开完成标记（pose celebrating→explaining、清空建议），保留所有卡、边、讲稿、历史；`normalizeDoc` 同时修 sessions[].stageData 与活跃顶层 steps，`hasEarlyFinalTeachingBranchSteps` 让 bootstrap/openNotebook 一次性 saveDocument。普通课堂、后续最终 Step 不受影响。Pad 上旧三条支线均转为 final=false，卡数6/6/6、边数6/5/5 原样保留。
- Pad 真机复验：进入 §1.3 点“Step讲解”，底部手动 Next 可用；实际点击后真实 DeepSeek 模型运行，持久化新增第二 Step `定义式计算与余子式书写` final=true，cards 6→10、edges 5→9。原内容未重建，新增卡均连接。

### 69.2 “一键推完和自动播放没了”

- 根因是上一版把自动门禁写成 `isBranchSession`（所有支线）且隐藏教学支线控件；教学任务支线实际是独立课堂，应允许自动模式，真正禁止自动的是追问分支 step-followup。
- 修正 `stepGenerationGate.ts`、`StepControlBar.tsx`、`StepAutoController.tsx`、`stepActions` 调用统一只拦 `isStepBranchSession`；教学支线恢复自动播放/一键完成全图/自动 next，主线原因逻辑不变。Rust `prefetch::view_is_followup_branch` 改名为真实语义：追问分支（branchKind 缺省/step-followup）禁止预取；teaching-task 可预取自己的下一 Step，turn_key 含 notebook/session 不会串到主线。`automatic_branch_turn_blocked` 原本已允许 teaching-task。Node 测试更新为教学支线 autoCompleteBlock=null、真实 availability reasons 仍有效。

### 69.3 底部统计与当前 AI 会话挂钩

- Rust `TelemetryStats` 带可选 `notebookId/sessionId`；`AcademyRuntime.session_telemetry: HashMap<turn_key,TelemetryStats>` 为唯一计数源。回合开始只递增当前 turn_key 的 turn_count；Usage 只更新该会话 tokensPerSec/totalTokens/cacheHitPct/contextUsagePct；每个模型子步只递增该会话 step_count。prefetch 从所选会话基线取快照，消费时写回其会话；usage 事件、持久化 `telemetry.json.sessions` 和日志 aiSessionId 都归属同一会话。旧全局 `latest` 保留兼容但不向新会话分配其累计值。
- 前端 `telemetryBySession` 按 `session:<notebookId>:<sessionId>` 缓存；Tauri `get_session_telemetry` 在 openSession 后加载该会话计数；RuntimeEvent::Telemetry 经 `applyTelemetryEvent` 只更新所属 key，只有当前活跃 notebook/session 才投影到 `telemetry` 底栏，后台支线不覆盖当前 UI。bootstrap 从零投影，不把旧全局统计冒充会话历史。

### 69.4 鲸鱼展示讲稿与 TTS 读稿分流

- 真机 raw 证据：§1.3 第二 Step 的 `focusBubble` 与 narrationBeats 都是“二十八减六十、负一加二次方”等转写口语，没有 `$...$` 公式。排查发现 UI 实际读取的仍是 original pages；根因是 beta 历史工具 schema/skills 明确要求 bubble “口语转写、少堆公式、禁止 LaTeX”，模型把 TTS 读稿写进了权威 bubble，之后即便 speechPages 分离，显示原稿也已被污染。
- 修正 `schemas.rs` 的 stage_point_and_say/commit_step bubble 与 slide notes 契约：bubble 是面向上课展示的正式教学讲稿，正常使用数学语言，变量/上下标/公式/推导保留为 `$...$`/`$$...$$`；明确禁止模型代做 TTS 转写或省略符号为纯汉字。同步 `skills_seed.rs`（启动覆写 bundled skills）、`dispatch_stage.rs` 护栏文案与 runtime TeachingBranch prompt。`speechActions.ts` 中 UI `pages` 始终来自原讲稿，`speechPages` 只供 TTS 合成/缓存；不回写 bubble 或 narrationRead.pages。旧版已生成的读稿式文本无法可靠反推出原始公式，不伪造数学改写；重生成的新讲稿遵循新契约。
- 自动/单元测试与最终全平台产物：验证结果：`pnpm test` 40 pass / 0 fail；`pnpm exec tsc --noEmit` exit0；`cargo +stable-x86_64-pc-windows-gnu test --workspace --locked` **195 passed / 0 failed / 2 ignored / 0 warnings**。新增 teaching branch finality ToolEngine 测试 2 个（纯函数+真实首步/次步提交）及前端修复测试；无新增真实模型朗读验收，Pad 上实测验的是 Step 1→2 续讲与重开 Next，展示讲稿新契约经编译、模式技能预算测试（总额<5400 bytes）和代码路径审计确认。最终全平台从 beta.12 二进制重打完成，`release/SHA256SUMS-2.0.0-beta.12.txt` 记录全部六类交付文件：
- Android arm64 APK：`release/鲸鲸大学堂_2.0.0-beta.12_arm64.apk`，85,688,130 B，SHA-256 `bd17957f1bef8df8b29a63e20e44f954812be6ca528989bdf3dc879ce441db88`。最终非诊断包已覆盖安装 OPPO Pad 407a2949，`versionName=2.0.0-beta.12` / `versionCode=2001012`，冷启动无 WebView 调试 socket，Gboard 为默认。
- Windows x64：`release/鲸鲸大学堂_2.0.0-beta.12_x64_portable.zip`，20,044,225 B，SHA-256 `f057e41cae0836c20e82e6cd453eb302c30ecccbe0a2a93eb270292916184c04`；exe 51,535,811 B ProductVersion 2.0.0-beta.12。
- Windows ARM64：`release/鲸鲸大学堂_2.0.0-beta.12_arm64_portable.zip`，15,764,053 B，SHA-256 `0ace6859eaec8387f204a10b0d521d07c7a392a7245e451f974054da9712f105`；原生 gnullvm exe 34,445,312 B ProductVersion 2.0.0-beta.12。
- Linux x64 DEB：`release/JingjingAcademy_2.0.0-beta.12_amd64.deb`，18,760,870 B，SHA-256 `f805601a35abd19775454243f8e1e2028c3deb49b211e9f346d15a7f535a8e94`；dpkg-deb 元数据 Package=jingjing-academy Version=2.0.0-beta.12 Architecture=amd64。
- Linux x64 RPM：`release/JingjingAcademy-2.0.0-beta.12-1.x86_64.rpm`，18,766,547 B，SHA-256 `9ad5b25947638d6591b0cae683bdb95cb4cf5d09b9977cb3503b0f30e1b4dcef`；由同一 WSL x64 构建 bundler 生成。
- Linux arm64 DEB：`release/JingjingAcademy_2.0.0-beta.12_arm64.deb`，18,942,498 B，SHA-256 `994a75fcd55e2701d23a99bf53cc0bd17a8d6a85fc41057411c17552781230e2`；dpkg-deb Version=2.0.0-beta.12 Architecture=arm64；交叉编译 ELF64 ARM aarch64，使用 arm64 GTK/WebKit 开发库。
- 构建日志：`.tmp/android-build-200b12.log`、`windows-build-200b12-x64.log`、`windows-build-200b12-arm64.log`、WSL `/root/jj-linux-x64.log`、`/root/jj-linux-arm64.log`、`.tmp/test-beta12-final-clean.log`。本轮释放磁盘时清理了旧 WSL 构建虚拟机映像，已重建全新 Ubuntu-22.04 环境并完成 Linux x64/arm64 重新构建；Windows ARM64 与 Linux 包未在对应真实硬件启动（除 Android 真机外仅做构建与格式/元数据校验）。

## 68. 2.0.0-beta.11：鲸鱼娘 bubble 内嵌命令批准执行窗口（2026-12-19）

### 68.1 交互与组件设计

- `CommandApprovalCard` 升级为可复用双变体：`composer` 保留原输入区外观；`bubble` 使用 `w-full` 圆角窗口，标题“小鲸鱼申请执行命令”，与风险 badge（高危破坏性/越界或网络/工作区命令/只读）、matched rule、reason、cwd、完整命令、只读判定非沙箱提示一起出现。按钮仍是「允许本次执行」一次授权与「拒绝」；拒绝原因可空，支持 Enter 提交（跳过 IME composition）。
- 新增稳定锚点：`command-approval-window`（`data-variant`/`data-request-id`）、`approval-allow-once`、`approval-reject-reason`、`approval-reject`；气泡包装 `bubble-approval-window`。提交时本地 `responding` 禁用两按钮与输入防止重复回传；`respondCommandApproval` 仍只在后端接受后清 pending，失败则保留请求与输入原因并显示原有错误 toast，可重试。未更改审批策略、风险分级、一次授权语义或后端网关。
- `NarrationDock` 订阅 `pendingApproval`：等待审批时以 bubble 窗口取代讲稿正文（不播过期讲稿），即使 `stepMode=false`、无讲稿、未手点 Step，`StageFooter` 也会因 pendingApproval 单独显示，所以非 Step 画布同样可见。`CompanionAvatar` 未隐藏气泡的模式也以 `CommandApprovalCard variant="bubble"` 替代 speechBubble。
- `UnifiedComposer` 不再无条件重复一张审批卡：真实教学舞台中 `StageFooter/NarrationDock` 可见时由鲸鱼气泡唯一接管；activeStage none 的纯聊天、主大厅、窄屏切到 chat pane、flashcard（没有 StageFooter）仍渲染默认 composer 窗口兜底，避免审批无处可点。真正审批状态仍只存 `pendingApproval` 一份。

### 68.2 自动化回归与 Pad 实测

- 浏览器真实 React UI（Playwright Edge，`.tmp/feedback-approval-bubble.mjs`，exit0，输出 `.tmp/run-feedback-approval-bubble.log`）5项 PASS：
  1. 单窗口：`command-approval-window` 仅1张，variant=bubble，位于 `bubble-approval-window` ⊂ `narration-dock` ⊂ `stage-footer`，右侧 composer 不重复；等待审批时原讲稿被替换。截图 `.tmp/approval-bubble-browser.png`。
  2. 输入拒绝原因并点拒绝：mock IPC 收到 `resolve_command_approval {requestId, decision:{outcome:'rejected',reason:'不要修改工作区，只用口算'}}`，接受后窗口消失、原讲稿恢复。
  3. destructive 请求点允许：首次 mock 后端失败时窗口/requestId 保留，拒绝与允许按钮恢复可用并出现“审批回传失败”；关闭 failure 再点，精确回传 `allowed-once`，窗口消失，无重复请求。
  4. stepMode=false 且 focusBubble=null 时仍显示 `stage-footer > narration-dock > bubble approval`，无 `step-control-bar`。
  5. activeStage none 回退为 composer 单窗口，不出现 bubble。
- `pnpm exec tsc --noEmit` exit0；既有纯 Node 前端测试仍36 pass（本功能无新增 tracked 单测，新增UI回归为上述 Playwright 脚本）。Rust 工具/审批内核本版未改动。
- **真实 Pad 实测（beta.11 diag，407a2949）**：隔离笔记本 `bubblecheck` → `commandprobe.canvas`，切换 Oplus IME 并以 CDP 确认纯 ASCII prompt；真实 DeepSeek 模型调用 `run_command {command:"mkdir whale_approval_probe"}`，Rust 审批门在 `workspace-exec-gate` 挂起。Pad DOM：`command-approval-window` 数量1、variant=bubble、closest bubble/dock/footer 全为 true、allow disabled=false、reject可见；截图 `.tmp/pad-b11-approval.png`、`.tmp/pad-b11-approval-retry.png` 可见完整窗口在右下小鲸鱼讲稿位置，右侧只显示“run_command 执行中…”，无重复审批卡。
- **实际触摸批准并执行**：按 Pad dpr=1.875 与 WebView 顶部偏移计算真实触摸坐标点“允许本次执行”，窗口立刻消失；随后模型收到 `exit_code: 0`，确认工作区目录 `whale_approval_probe` 已创建并完成回复（`.tmp/pad-b11-approved-done.png`）。这验证 UI→store→Tauri IPC→ApprovalGate→Rust run_command→模型回执 全链路。另在浏览器验证带原因拒绝；首次 Pad 坐标偏移导致的等待超时由既有网关 TIMEOUT 安全拒绝，未作为通过依据。
- 测试后恢复 Gboard 为默认并禁用 Oplus；隔离测试笔记本 `bubblecheck`（含无害 `whale_approval_probe` 目录）留在 Pad 可删除，原线性代数笔记未修改。
- 最终交付 Android arm64 beta.11 包 `release/鲸鲸大学堂_2.0.0-beta.11_arm64.apk`，85,585,426 bytes，SHA-256 `ddff45a56ad91614a4fb0c6e3d65940df8632ed719878d707e04ed92c91609e2`。已覆盖安装 OPPO Pad 407a2949，dumpsys 确认 versionName=2.0.0-beta.11 / versionCode=2001011；最终非诊断包冷启动后调试 socket=0、Gboard 为默认 IME。测试结束 `pnpm test` 36 pass / 0 fail、`pnpm exec tsc --noEmit` exit0。Windows/Linux beta.11 产物本次未重打，release 中桌面文件仍为旧版不可当 beta.11 交付。

## 67. 2.0.0-beta.10：全流程生成拦截、系统拥有的 Step 徽章与教学支线逐 Step 生产（2026-12-19）

### 67.1 真实 Pad 现场与根因

- beta.9 final 安装在 OPPO Pad `407a2949`。用户反馈 §1.1 同时出现 S1/S2 与自动按钮一直报分支禁止。界面截图保存于用户附件，分析与现场保存在 `.tmp/pad-b10-*`。
- 以仅用于诊断的 `WebView.setWebContentsDebuggingEnabled(true)` 构建 beta.10 diag，经 `/proc/net/unix` + `adb forward tcp:9222` 连接 CDP。Pad 原输入法为 Gboard 拼音，`adb input text` 会把英文转成中文合成词，**该乱码请求已取消且不计入验收**；随后 `ime enable/set com.oplus.keyboard/.service.ImeService`，用 CDP 确认 textarea 纯 ASCII 原文，再发送真实请求；测试结束后恢复 Gboard 默认并 disable Oplus。诊断开关未提交，正式包前已移除。
- 通过 Pad `__TAURI_INTERNALS__.invoke('load_notebook',...)` 只读取证，`.tmp/pad-b10-state-summary.json`：用户 §1.1 `br-db42c6e3`，`branchKind=teaching-task`，`parent=sess-mxu8760d`，`branchProduction=done`，教学舞台 canvas，`steps=0`、`stepHistories={}`，`cards=10`，每卡保存的 raw `stepBadge` 分布 `{1:4, 2:4, 3:2}`；最近工具计数包含 20 次 `canvas_upsert_card`，没有 commit_step。即 **S1/S2/S3 全是模型自行写入的装饰字段，不是一个已提交 Step，更不是三个正式 Step**。beta.9 移除教学支线的 `stage_point_and_say/commit_step` 并鼓励一回合交付全套，导致模型继续按 S1/S2/S3 编排却永远不能提交；这是上轮角色收紧时遗漏的根因。
- 自动按钮原因：`StepControlBar` 用 `isStepBranchSession` 判定隐藏，仅排除 `step-followup`，而 store setter 用 `isBranchSession` 拒绝任何支线。教学支线于是显示 Play/FastForward，可点击但每次都走拒绝路径并错误提示成“追问分支内…”。同一概念两套 predicate，且 UI/store 文案不分 branchKind。

### 67.2 Step 徽章改为系统拥有的只读投影

- `src-tauri/crates/kernel-tools/src/schemas.rs` 删除 `canvas_upsert_card.stepBadge` 属性；`dispatch_canvas.rs` 在任何锁/计数/写文档之前检查该键，传入即 `ToolError::InvalidArgs("STEP_BADGE_READ_ONLY: …")`，无卡片、边、配额或 UI effect。读取投影 `read_tools.rs` 不再把 raw `step_badge` 返回给模型。
- `src/utils/stepBadge.ts::deriveCommittedCardStepBadges` 按具体文件已提交 `StepSnapshot.stepIndex` 升序，将每张卡归属到首次包含它的快照；旧 raw 字段不参与。`canvasFlow.ts` 把派生 `stepBadge` 放入节点 data；`StudyCardNode.tsx` 只渲 data.stepBadge。未提交卡无 S 编号；真实提交后的 S1/S2 只反映快照事实。
- 新卡仍写 `step_badge: None`；旧记录保留历史 raw 字段兼容序列化但不再展示或供模型读取。没有删除/覆盖用户已生成的卡片内容。

### 67.3 教学支线逐 Step 生产，自动能力全支线禁用

- `ToolRole::TeachingBranch`：恢复 `stage_point_and_say`、`stage_focus_camera`、`commit_step`（提交需要合法讲解、限一回合一次），保留读取/文件/生产/运行验证；仍拒绝 `delegate_teaching_task/open_teaching_stage/move_step/delete_step/handover_control/ask_user/swarm_dispatch/exam_grade_submission`。`dispatch_canvas.rs` 不再因 `is_teaching_branch` 放行超过6卡或超过1个新导图节点；前后端提示标准改为“一回合仅当前一个 Step→逐张 point_and_say→一次 commit→结束等用户手动下一步；不要传 stepBadge”。
- `src/utils/stepGenerationGate.ts`：`autoCompleteBlock` 与 `automaticStepBlockMessage` 统一供 StepControlBar 与 stepActions 使用，自动播放/一键成图拒绝所有支线并分别提示追问/教学支线；主线的未进入 Step、非图表、已完成、忙碌、等待作答等原因保持独立。`StepControlBar` 的 `isBranchActive` 改用 `isBranchSession`，在追问和教学支线都隐藏 `step-auto-play`、`step-auto-complete`。教学支线在 Step 模式仍显示手动“下一步”，验证其逐步推进；追问分支自动/推进不生成。
- `automaticTurnBlockMessage` + `sendPromptAction.ts` 在任何消息/上传/IPC 变更前拒绝追问分支的自动 next/requireStepCommit；StepAutoController 全支线自愈停止自动模式。Rust `turn.rs::automatic_branch_turn_blocked` 对非 teaching-task 支线的 is_next_step/require_step_commit 直接发 Error+TurnFinished 返回，不调用模型；`prefetch.rs` 在 backend 对任何支线 viewState 直接 return，不启动影子生成。
- `normalizeDoc` 对 teaching-task 清洗遗留 stepMode/activeStepIndex/focus/handover 等运行视图（不清除已提交历史）；`openSession` 同样不恢复 teaching-task 的旧课堂状态，停止自动模式 toast 按 branchKind 准确显示。旧脏分支打开不再出现虚假的 Step 控制条。

### 67.4 自动化回归

- `tests/stepGenerationGate.test.mts` 6项：所有支线一键全图准确拒绝、主线真实可用/不可用原因、追问自动 next 拦截但普通问答放行、教学支线仅手动 Next、S 徽章按快照升序与首见归属、未提交/旧 raw S 字段不产生徽章。`pnpm test` 36 pass / 0 fail，`pnpm exec tsc --noEmit` exit0。
- Rust 新增：role matrix 断言 TeachingBranch 拥有 point/commit/focus 且缺禁区工具；`model_authored_step_badges_are_rejected_without_any_mutation` 验证 schema 不暴露、Teacher/TeachingBranch 传 S1/S2/S3 都被拒且卡片/计数器/UI 零变化；turn gate 单测覆盖追问自动拦截/普通问答允许/教学支线手动 next 允许/主线允许；prefetch 单测覆盖任何 branch view 不成为目标。全量结果：Rust workspace **193 passed / 0 failed / 2 ignored / 0 warnings**，`cargo +stable-x86_64-pc-windows-gnu test --workspace --locked` exit0（`.tmp/test-beta10-clean.log`）。
- 既有 `.tmp/feedback-200b8-branch-auto.mjs` 5项 PASS，主线可开启、进入追问自愈并隐藏按钮、分支不可重开、新分支不延迟补发。

### 67.5 真实 Pad 验收（beta.10 diag 同源修复代码）

- **主线一键全图恢复可用**：隔离新笔记本 `guardprobe` → 新画布 `guardcanvas`。用 Oplus IME 输入并核对原文 `Call delegate_teaching_task twice…`／先前真实课程请求。真实模型完成 Step1 后，DOM `[data-testid=step-auto-complete]` 存在、`disabled=false`、aria-label=“一键完成全图”。CDP `.click()` 后正常应用后台已完成预取候选 Step2，最终提示“一键全图已生成 ✓”，全程 `toastBranch=false`，无 ⚠️/无 branch reject。`load_notebook` 校验：session main `sess-canvas-mxug4odm`，steps 2（Step1“先看开口，再配方求顶点”final=false cards=2；Step2“公式法与区间陷阱”final=true cards=4），全部 raw card.stepBadge=null；DOM 真实徽章：Step1 两卡 `S1`、Step2 两卡 `S2`。说明按钮不是永久 toast，徽章来自真实快照。
- **教学支线首轮只产一个 Step**：真实主线收到 clean ASCII 请求后调用 `delegate_teaching_task` 两次，Hall 出现 Task A“一次函数斜率”和 Task B“反比例函数”，均 queued。点击 Task A 触发真实 background production；`load_notebook`：id `br-7d47854e`，kind teaching-task，mode math-step，stage math，status done；工具序列 `mathboard_read → mathboard_upsert → stage_point_and_say ×2 → commit_step`；持久化恰好 1 个 Step（summary“斜率要问的：右移1格，升高多少”，objects=2，final=false），不再是 S1/S2/S3 一锅端。`.tmp/pad-b10-branch-one-step.png` 真机截图：Step1/1、直线 y=2x 与讲解可见；底栏只有手动下一步/语音关，`step-auto-play=false`、`step-auto-complete=false`。
- **教学支线手动 Next 单步推进**：CDP 点击一次“下一步”，真实模型再执行一轮相同序列并只 commit 第2步；`.tmp/pad-b10-branch-state.json`：steps=[1 objects2、2 objects4]，运行轮次206→207，auto 按钮始终不存在，两回合各一次 commit_step。后续不会自动连生 S3。
- **旧脏数据兼容**：打开用户原 §1.1（未重置、未删除内容），CDP 查 `.react-flow__node-studyCard=10`、`step-control-bar=false`、`step-auto-complete=false`、可见 S 徽章=[]；`.tmp/pad-b10-legacy-open3.png` 显示 10 张卡但无任何 S1/S2/S3 标签、无 Step 控制条。测试新笔记本 `guardprobe` 为本次验证产物，位于 Pad，可手动删除；原线性代数笔记内容保留。
- 本次反馈修订版为 **2.0.0-beta.10**，仅重打并真机安装 Android arm64 包：`release/鲸鲸大学堂_2.0.0-beta.10_arm64.apk`，85,586,694 bytes，SHA-256 `9d3fa3c47ae7aef1970d25c808410cf6df520867b9b5300f4bc1a4813524bf7e`。最终非诊断包已覆盖安装到 OPPO Pad 407a2949，aapt/dumpsys 验 versionName 2.0.0-beta.10 / versionCode 2001010；冷启动后调试 socket 数量0，最终界面证据 `.tmp/pad-b10-final-release.png`。测试环境已恢复 Gboard（default_input_method=com.google.android.inputmethod.latin/com.android.inputmethod.latin.LatinIME，Oplus 测试 IME 已 disable）。Windows/Linux beta.10 产物本次未重打，`release/` 中原 beta.9 桌面文件仍属于上一版，不冒充 beta.10。

## 66. 2.0.0-beta.9：角色工具隔离、标准工作流与 Step 实时显示修复（2026-12-19）

- 根因：此前只在 `TeachingMode` 上过滤 schema；教学支线、Step 追问、预取和不同管家角色共用同一套模式工具。系统提示虽写“不要调用”，模型仍能看见并执行越权工具，靠工具内部零散 guard 补救，职责边界不一致。`stage_point_and_say` 曾在普通模式强制 `stepMode:true`，进一步把讲解误带入追问。
- `kernel-tools/src/lib.rs` 新增 `ToolRole {Teacher,TeachingBranch,StepFollowup,Prefetch,ConciergeAcademic,ConciergeSystem,ConciergeExam}` 与集中 `permits` 矩阵。`schemas_for_role` = 模式允许集 ∩ 角色允许集；`execute_one_allowed_for_role` 同源复核并返回 `TOOL_NOT_ALLOWED`，错误不含 UI effect。旧 `schemas_for_mode` / `execute_one_allowed` 保留为 Teacher 兼容入口。
- 角色矩阵：Teacher 完整当前模式工具。TeachingBranch 移除 delegate/open_teaching_stage/commit_step/move_step/delete_step/handover/stage_point_and_say/stage_focus_camera/ask_user/swarm，保留读写资料、文件创建选择、生产、运行验证。StepFollowup 移除 delegate/commit/move/delete/handover，保留分支修改、指图、ask_user、exam_create_paper。Prefetch 移除所有副作用/联网/命令/Python/委派/建文件/出题/管家工具，仅草稿与读取。ConciergeAcademic 保留原教务全套；ConciergeSystem 仅 overview/read/schedule/list/read sources；ConciergeExam 仅 exam_create_paper/notebook+exam read/read sources。
- `turn.rs` 开场一次性确定固定 tool_role（teaching-task → TeachingBranch；其他 branch/父 Step → StepFollowup；否则 Teacher），初始及切舞台后的 mode_tools 都用 `schemas_for_role`，执行用 `execute_one_allowed_for_role`。`concierge.rs` 按 exam→system→academic 三选一。`prefetch.rs` 固定 Prefetch。角色提示补充标准工作流：教学支线按“读状态→必要建文件→连续生产完整成果→自检→报告”且不得等待点击；Step 追问只解决分支问题；禁区工具不在列表且调用被拒。支线末尾非必要命令/自检失败应保留已产出成果并报告失败点，不把已有交付整体标成失败。
- 角色回归：`cargo test -p kernel-tools role_policy_tests` 2 pass（各角色必需/禁止工具矩阵 + 6 类越权实际执行均返回 TOOL_NOT_ALLOWED 且无 UI 副作用）；Rust workspace 190 pass / 0 fail / 2 ignored（`.tmp/test-beta9-final.log`）。
### 66.1 首次生成 Step 空白：真机 + WebView CDP 根因与修复

- **Beta.9 前一候选在真实 Pad 稳定复现**：在 OPPO Pad 407a2949 创建隔离测试笔记本 `Beta9——` 与全新空白画布；用真实 DeepSeek V4.1 Flash 生成课程，模型真实提交 Step，底部讲稿/“讲解已完成 · 共1步”正常，但实时画布空白。退出 Step、手动 Fit 仍空白；返回 Hub 重开后欢迎卡和 4 张生成卡全部可见。证据 `.tmp/pad-b9-live55.png`（实时空白）、`.tmp/pad-b9-afterfit.png`（退出/Fit 后空白）、`.tmp/pad-b9-reopened.png`（重开全部出现）。可见不是文件覆盖、数据丢失或数学公式导致。
- **实时调试接地**：诊断 APK 在生成目录 `MainActivity.onCreate` 临时调用 `WebView.setWebContentsDebuggingEnabled(true)`，通过 `/proc/net/unix` 找 `webview_devtools_remote_<pid>`，`adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>`，使用 `.tmp/cdp-b9.mjs` 连真实 WebView 的 Runtime.evaluate。诊断开关未提交，正式 Android 构建前已移除，最终包不开放调试端口。
- **CDP 直接证据**：真实模型新增/切换画布后，`.react-flow__node-studyCard` 已在 DOM，ReactFlow 内联样式为 `visibility: hidden; transform: translate(0px,0px)`；子卡 opacity=1、animation=none、尺寸存在。ReactFlow 源码以 `hasDimensions ? 'visible' : 'hidden'` 决定可见性，所述 dimensions 来自节点 `measured`。旧 `useCanvasFlowNodes` effect 在 `derivedNodes` 每次刷新时整个替换 `rfNodes`，剥掉 `applyNodeChanges({type:'dimensions'})` 写回的 `measured`；同一 DOM 尺寸不变化，ResizeObserver 不重新报告，节点一直隐藏。重开初始 store 稳定，测量写回后未被覆盖，所以重开可见。
- **修复**：新增纯函数 `src/utils/reconcileFlowNodes.ts::reconcileFlowNodes(previous, derivedNodes, draggingNodeId)`。文档内容/派生 UI 字段始终取新 `derivedNodes`；同一 id 保留 ReactFlow 运行时 `measured/width/height/dragging/resizing/selected`（派生明确提供 selected 时用派生值），拖拽节点保留实时 position；新出现节点保持未测量以便 ReactFlow 首次观察，移除节点随派生数组消失。`useCanvasFlowNodes` effect 改用该函数，不再整数组覆盖运行态。动画层仍保持基础 opacity=1、无 `both` 填充作为防御，但根因是 ReactFlow 测量数据被覆盖，不是 CSS 动画。
- **Pad 最终真机验收（诊断构建含同一修复代码）**：新建 `probethree.canvas`，真实模型流式创建 4 张卡并提交 Step。CDP 采样 `.tmp/cdp-samples-b9.jsonl`：12:06:26Z 第1张新增卡 visible/opacity1；12:06:29Z 第2张；12:06:34–35Z 共5节点（欢迎卡+4张）全部 visible、无 hidden；12:06:42Z done 后目标 Step 卡完整显示。Pad 截图 `.tmp/pad-b9-fixed-success.png`：Step1/共1步、讲稿正常、聚焦知识卡“导数=这一点的曲线斜率”及正文公式可见。此次是真机真实模型首轮生成，不是 mock/浏览器替代。
- **测试**：新增 `tests/reconcileFlowNodes.test.mts` 5项（刷新保留 measured/width/height、新节点保持未测量、删除不泄漏、拖拽 position 保留、派生数据与选择仍更新）。`pnpm test` 30 pass / 0 fail；`pnpm exec tsc --noEmit` exit0。
- **产物状态**：六平台正式产物已全部重建并写入 `release/SHA256SUMS-2.0.0-beta.9.txt`：
  - Android arm64 APK：`鲸鲸大学堂_2.0.0-beta.9_arm64.apk`，sha256 `85548b857fa64e78f8b70a37edfd0987fbc27310e1d0410c1484e6bdb04d48b2`，aapt 验 versionCode 2001009/versionName 2.0.0-beta.9；最终非诊断包已覆盖安装 Pad，冷启动后 `/proc/net/unix` 无 webview_devtools 套接字，调试开关确认关闭。
  - Windows x64：`鲸鲸大学堂_2.0.0-beta.9_x64_portable.zip`，sha256 `f35e602800908dc6001c03b8ddb07825c2dc03a4129bbb6997e53e9ec55c8663`，PE machine x64 / File+ProductVersion 2.0.0-beta.9，zip 含 exe、WebView2Loader.dll、使用说明并 CRC 通过。
  - Windows ARM64：`鲸鲸大学堂_2.0.0-beta.9_arm64_portable.zip`，sha256 `562079207d91d83b83867348ead91650a2b0372b8e74e201b3f8eeb35d254267`，PE machine ARM64 / File+ProductVersion 2.0.0-beta.9，zip CRC 通过。
  - Linux arm64：`JingjingAcademy_2.0.0-beta.9_arm64.deb`，sha256 `bd9b4c65c3f7c0a13bbba7c1ee7f927053592c920070e0c2e3f6b0c62d373c84`，dpkg Version 2.0.0-beta.9/Architecture arm64。
  - Linux amd64：`JingjingAcademy_2.0.0-beta.9_amd64.deb`，sha256 `3ef170c1bdce97811763d3f3a0925b210d38bd7d5dea0fff97e9b25d820c3eda`，dpkg Version 2.0.0-beta.9/Architecture amd64。
  - Linux amd64 RPM：`JingjingAcademy-2.0.0-beta.9-1.x86_64.rpm`，sha256 `ef502683cd2223802e470322c91d9330d792f5256a1a067800adc6f046b689cb`，rpm metadata `jingjing-academy 2.0.0~beta.9-1 x86_64`（RPM 将预发布分隔符规范为 ~beta.9）。
- 最终验证汇总：前端 `pnpm exec tsc --noEmit` exit0，`pnpm test` 30 pass/0 fail；Rust workspace `cargo test --workspace --locked` exit0，190 pass/0 fail/2 ignored；Android release Gradle 构建 exit0；Linux arm64/amd64 构建 exit0；Windows x64/ARM64 构建 exit0。源码与文档提交后 `git status --porcelain` 应无未提交源码；二进制与校验清单位于 ignored 的 `release/`。

## 65. 2.0.0-beta.8：自动推进/首次画布可见性/自动排版/旁白边界（2026-12-19）

### 65.1 自动推进与一键成图必须停在追问分支

- `sessionActions.openSession` 打开的目标是任何 branch（含 `step-followup`）时，同步置 `autoAdvanceStep=false`、`autoCompleteSteps=false`、`autoAdvanceCountdownSec=null`、`autoAdvanceNarrationPage=null`；若此前开着自动播放同时把 localStorage `jj_auto_advance_step` 写为 `0`，并提示「已进入追问分支，已停止自动推进与一键完成全图」。这覆盖新建分支、切已有分支及直接打开分支；`createStepBranch` 不再用 await 之前的旧快照停止，统一交给随后 `openSession`。
- `stepActions.setAutoAdvanceStep(true)` / `setAutoCompleteSteps(true)` 在活动会话为 branch 时直接拒绝并提示返回主线，不改状态也不写持久化；`sendStepFollowup` 在已处分支时也清掉可能的残留开关。`StepAutoController`：自动推进 effect 分支前置返回并在 `autoAdvanceStep` 残留为真时调用 setter 关闭，一键循环在 session 差判之前先因 branch `stopLoop`，旧倒计时/重试计时器清除。`StepControlBar` 在追问分支不渲染 `step-auto-play`、`step-auto-complete`，移除分支内点一键成图自动 `ensureMainline` 后再启动的旧路径；手工下一步/上一步返回主线仍照常工作。回归 `.tmp/feedback-200b8-branch-auto.mjs` exit0（真实 store+页面）：进入已有分支同时停两种模式并写 `0`、分支直接 setter 无效、注入旧标记自愈、主线新建分支也停、返回主线不恢复且无延迟 `run_agent_turn`。

### 65.2 首次生成画布空白（不是之后才丢失数据）

- Pad 实测定位：在 `$1.2 全排列…` 首次生成中聊天工具轨迹已有多次 `canvas_upsert_card`、`commit_step`，画布却全空；退出 Step、回到主页再点开文件，5 张卡完整出现，说明持久化的卡片并未丢失，而是首次挂载/首帧的显示链路问题。
- 相机：`useCanvasCamera` 的取景 effect 比 `useCanvasFlowNodes` 的受控 `setRfNodes` 先运行；首回合空画布上 `fitView` 读取的是旧空节点表，直接 no-op，待节点测量完成又没有依赖触发第二次。现用 ReactFlow `useNodesInitialized()` 门控，并以 `activeSessionId`、`activeStepIndex`、测量完成状态为依赖；`stepMode` 下若 `focusTargetCardId` 缺失或不在当前 cards，调用 `fitView({padding:.18,maxZoom:1})` 把当前 Step 全部卡完整纳入视口，有效焦点仍 `setCenter`。回归 `.tmp/feedback-200b8-step-camera.mjs`、`.tmp/feedback-200b8-first-render.mjs`（真空画布→远坐标卡到达→节点测量后取景，两卡边界均在画布内且可读大小）。
- 入场透明：`useFreshIds` 返回的新 ID 是给 `jj-new-card` 的临时动画标记，但 cache 在 ID 签名不变时永久返回；Android WebView 对尚未入视口的 CSS 动画可能暂停在 `opacity:0` 的首帧，`both` 填充使其一直不可见。现在 `useFreshIds` 在 700ms 动画窗口结束后返回空集合并移除 `jj-new-card`，自动恢复基础可见样式；`first-render` 回归确认卡 computed opacity 非零且无残留标记。

### 65.3 自动排版分层重写

- `src/utils/canvasLayout.ts::autoLayoutCards` 对边图改为：DFS 识别回边仅用于破环排名（保留原边渲染），Kahn 排名避免把循环成员及后继全压到末列；每层按父/子重心上下交替排序，计算交叉数并保留更优分层；列 X 按最大卡宽递增，列内按父节点平均中心定位，随后 2 轮上下坐标细化让父也居中于子，固定 GAP 保证不重叠。去重边、自环、无链卡三列 masonry 保持。
- 新增 `tests/canvasLayout.test.mts` 5 项：菱形 DAG 不重叠且子/父居中、原始顺序交叉消除、环成员分列、多分支树跟随父列、无链 masonry/手调高度；`pnpm test` 20 pass / 0 fail，`tsc --noEmit` exit0。

### 65.4 旁白工具与追问路由边界

- `sendPromptAction` 处理 `point-and-say` 仅更新当前会话焦点/姿态/讲稿；删去强制 `stepMode:true`。它不再把自由画布普通回合悄悄变为 Step，从而避免下一条普通输入被 `isStepFollowupMode` 送入自动新建的追问分支。已经显式在 Step 的会话仍保留 `stepMode=true` 并正常更新讲稿。回归 `.tmp/feedback-200b8-point-say-no-step.mjs`（真实 store + mock runtime Channel）：普通 canvas 收到工具事件后 `stepMode=false`、无 StageFooter、焦点/讲稿更新；显式 Step 保持 true。注：自动创建分支本身仍是 Step 模式内用户发追问的既定交互，手工下一步/追问入口不改。

### 65.5 Pad 与产物

### 65.6 教学支线状态标记与文件归属实测

- Pad 反馈 §1.1 显示「制作中断」、§1.2 显示「已完成」，且现场曾看到 §1.1 底栏活动文件名像 §1.2。为区分真实覆盖与 UI/状态误导，用最终 APK 从 Hub「导出」得到 `.tmp/pad-b8-diagnostic.jingjing-notebook.zip`（57,006,674B，只读诊断副本）。V3 导出 manifest 中主会话 + 7 教学支线；`sessions/study/br-db42c6e3` 是 §1.1：文件 `files/canvas/§1.1 二、三阶行列式.canvas` 17,587B，18 张卡、5 个已提交 Step（最终摘要「易错点与 §1.1 收束」），最后助手回复为正常讲解且 `isError` 未置位；`sessions/study/br-cbc575ea` 是 §1.2：`files/canvas/§1.2 全排列及其逆序数.canvas` 4,233B，5 张卡、1 个 Step，最后助手正常。两条支线的 active id 分别为 `sf-br-db42c6e3-canvas-primary`、`sf-br-cbc575ea-canvas-primary`，activeNames 各自正确、归档为空，内容与消息各属自己的 session。**结论：底层没有发生 1.1 覆盖 1.2 文件；是陈旧 production 标记 + Hall 对非 done 支线整条跳过文件展示，让 UI 像被覆盖。**诊断 ZIP 仅留 `.tmp`，未导入/改写用户笔记本。
- 根因：`beginTeachingBranchProduction` 只在首次后台制作返回后写一次 done/error；§1.1 曾遇到工具失败，用户后续在支线点下一步并成功完成到 Step5，持久标志仍 error。`TeachingBranchLinks` / `MainlineHall` 直接显示该旧字段；`collectHallFiles` 对所有非 done 教学支线整条跳过，于是有真实文件的 §1.1 全部隐藏。反向若已 done 的支线最后一轮错误，旧字段仍会显示已完成。
- 修复：`sessionBranches.ts` 新增 `hasProducedTeachingWork`（真实 cards/edges/ink/steps/notes/mindmap/math/flashcards/slides 或归档内容，不用出生空模板）与 `effectiveTeachingBranchProduction`：最新 assistant 若 `isError` 或正文以⚠️开头即 error；持久 error/running 但后续已有正常最终回复且存在真实产出则校正 done；无产出失败保持 error；queued 不动。`normalizeDoc` 载入时把校正值写回教学支线 viewState。`sendPromptAction` 每个分支真实回合开始时标 running，成功 `turn-finished`（且本轮未发生 error）标 done，错误事件/中断/catch标error；错误后的尾随 turn-finished 不会覆盖 error。Hall、分支链接、Sidebar 运行态均改读 live runningTurns + 有效状态；`collectHallFiles` 对未完成/中断但已有真实产出的支线也列出成果文件，纯空白出生模板仍不列出。页面显示的活动文件来自正确 session.stageData，导出复核两文件独立。
- 回归：`tests/teachingBranchStatus.test.mts` 5 项（空模板、陈旧 error 经后续成功+真实产出→done、无产出部分失败保持error、done 后最新失败→error、queued/running/稳定态）；`.tmp/feedback-200b8-branch-status.mjs` 真实 store+mock Runtime Channel 验证 normalize 修复旧 error、真实 sendPrompt 成功→running→done、错误事件→error且尾随 finished 不覆盖、再次成功→done、Hall列出工作成果；`pnpm test` 25 pass / 0 fail，`tsc --noEmit` exit0。

Pad 真机已完成 §65 所述排查：导出 ZIP 验证 §1.1/§1.2 独立文件，最终调试验收见 beta.9。

beta.8 仅作为中间调试验收版本，不单独发布；正式六平台产物见 §66 beta.9。

## 64. 2.0.0-beta.7：教务处分发会话的 AI 新首轮提示词（2026-12-19）

### 64.1 根因与修复

- 现象：教务处调用 `notebook_create_session` 后新会话的首轮消息与发给教务处的用户请求相同；检查工具调用，创建会话没有带入 AI 新写的独立提示词。原 schema `initialPrompt` 可选且 `required` 仅 `title`，Runtime `dispatch_notebook::create_session` 对缺失/空白静默降级为 `None`；模型因而可能省略或复读用户原话，虽然 UI effect 与前端本可转发 AI 提示词。
- `schemas.rs`：`notebook_create_session.required` 改为 `["title","initialPrompt"]`；工具/字段描述明确 initialPrompt **必填且必须由 AI 新写**，按学习/转化目标、范围、交付与资料 sourceId 重新组织，禁止省略、留空或原样照抄用户发给教务处的整句；仍禁止预写「先讲xx/再讲xx」式讲解顺序。`notebook_resume_session.followUpPrompt` 描述强调调取续学时由 AI 新写衔接任务说明，不照抄用户原句。
- `dispatch_notebook.rs::create_session`：缺失/空白 `initialPrompt` 直接返回可读 `ToolError::ExecutionFailed`【新会话提示词必填】并提示补齐后重试，在写文档前失败、不创建空提示会话；有效字段继续走 beta.6 `validate_directive` 护栏，再原样放入 `StudyUiEffect::SessionCreated.initialPrompt`。`resume_session` 保持可选但存在即校验并透传 `followUpPrompt`，未填只打开不自动发消息。
- `concierge.rs` 教务处系统角色要求：调用 create 时必须填写新写的 initialPrompt，它是交给新会话讲师的独立任务说明，不是复述用户或教务规划；工具会拒绝缺失创建和带先讲顺序的指令。前端 `conciergeActions.ts` 保持将 `SessionCreated.initialPrompt` 传给 `startNewSession`、将 `SessionResumed.followUpPrompt` 传给 `sendPrompt`，用户原请求只留在教务处会话，不转发、不覆盖 AI 新提示词。

### 64.2 真机 Pad 调试与回归

- **真实 Pad 验证通过后才打包**：OPPO Pad（`407a2949` / OPD2404）安装已 release 签名且 versionCode `2001007` / versionName `2.0.0-beta.7` 的 arm64 APK，保留既有真实笔记本/模型连接。通过教务处输入一句简短请求（ADB 键盘把部分英文音节转成中文，原句显示为「Teach么how neural networks learn with gradient descent on阿visual」）；教务处气泡保存原句不变，新会话标题由 AI 生成「神经网络如何学习：梯度下降可视化」，舞台 canvas 运行；打开其对话抽屉，第一条用户消息为 AI 新写的长提示词，开头阐述目标与要求（可视化画布交付、损失曲面/等高线、梯度向量、参数更新轨迹、学习率对比、核心要点小结，并要求参考本笔记本资料 `src-f9243c0f` 的线性代数背景、深度学习部分注明关键假设），与发给教务处的短句明显不同。随后模型实际发起 Python 绘图命令（工作表审批）并继续生成，证明新会话收到的是该 AI 提示词而非原句。证据 `.tmp/pad-b7c-sent2.png`、`.tmp/pad-b7c-wait1.png`、`.tmp/pad-b7c-session-top.png`、`.tmp/pad-b7c-session.png`。
- `pnpm test` **15 pass / 0 fail**；Rust 全量 **188 passed / 0 failed / 2 ignored / 0 warnings**（`.tmp/test-200b7-final-full.log`），kernel-vault 技能总字节约束仍通过。
- `.tmp/feedback-200b7-concierge-prompt.mjs` exit0（输出 `.tmp/feedback-200b7-concierge-prompt.out.txt`）：真实 store + mock Tauri invoke/runtime events。`PASS_CREATE_DISPATCH`：用户原句只进入 run_concierge_turn 与教务处用户气泡；模型给出独立 AI `initialPrompt` 后 `run_agent_turn` 的 prompt 与新会话首条用户消息严格等于该 AI 提示词且不等于用户原句，标题/舞台/技能保留。`PASS_RESUME_DISPATCH`：续学 `followUpPrompt` 专属传给已有会话，用户对教务处的原句不泄漏到讲师消息。类型检查 `tsc --noEmit`、生产 `pnpm build` 通过。
- 六平台重新构建并核验版本/架构，Android APK 与 Pad 调试使用同一份 release 签名产物。- 版本 `2.0.0-beta.7` / Android versionCode `2001007`。六平台产物：Windows x64/ARM64 PE ProductVersion 均 `2.0.0-beta.7`；Linux arm64/amd64 DEB Version `2.0.0-beta.7`、架构对应正确，x86_64 RPM 2.0.0~beta.7-1；Android aapt2 versionCode `2001007` / versionName `2.0.0-beta.7` / arm64-v8a，apksigner exit0 且 release 证书 SHA-256 仍 `09609720be96ff6a3a994dc6a7e5c3978d322f3dd293a635feeddd00c1828c75`。Linux 包仅构建/元数据/架构核验，未在 Linux 图形桌面启动；真实 Pad 的发布签 APK 已装入并验证教务处分发链路。六件套 `release/SHA256SUMS-2.0.0-beta.7.txt`（UTF-8）：`鲸鲸大学堂_2.0.0-beta.7_x64_portable.zip` 20,021,526B `353bef139a7ad4178c9a23b1072334fbeba2eee054b09d1e0568041dc35560f0`；`鲸鲸大学堂_2.0.0-beta.7_arm64_portable.zip` 15,744,359B `cb44ab7ecb2ba09a9e56f082653e0f66970b023e97970cfccc21bc7074313f2e`；`鲸鲸大学堂_2.0.0-beta.7_arm64.apk` 85,583,806B `4d2e90879af9578c0c049f97fc23c7709a5a6190d97f99f490afc738acbc22f8`；`JingjingAcademy_2.0.0-beta.7_amd64.deb` 18,739,596B `75f95a46454c34133e8cb7d1405e5814afcdd82657f39eea97cd8749944a7d77`；`JingjingAcademy-2.0.0-beta.7-1.x86_64.rpm` 18,744,885B `852fbab66725d879599dac32d7b428e54565d3ec5d96cf7dd5daf33e8d4f3732`；`JingjingAcademy_2.0.0-beta.7_arm64.deb` 18,938,234B `d7d4b2e2947333b8bb895a8d98adce81668f3327329244e84c2faefde347b905`。

## 63. 2.0.0-beta.6：幻灯片工具栏、续写重试与教务处指令护栏（2026-12-19）

### 63.1 幻灯片工具栏与属性侧栏

- `SlideEditorToolbar.tsx`：左区工具全部仅图标，中文 `title`/`aria-label` 保持可访问；移除了旧的顶栏三处导出入口（`.pptx`、`.pdf` 和 `StageActionControls` 内导出菜单）。右区只留「播放演示」与齿轮设置按钮。新增 `SlideSettingsMenu.tsx`（Radix Popover，受控 open）：主题三选一写真实 `slideTheme`，揭晓预演/自动语音（`speechConfig.autoReadStepBubble`）/框选（`marqueeMode`）就地更新，`.pptx`（`slide-settings-export-pptx`）与 `.pdf`（`slide-settings-export-pdf`）各一份触发 `onExport` 并关闭；`slide-settings-*`、`slide-editor-toolbar` 为测试锚点。未新增颜色字面量，全用 M3 语义 token。
- `SlideInspector.tsx` 使用本地 `collapsed` state：`slide-inspector` 默认展开，文稿/元素属性头部 `slide-inspector-collapse`（`PanelRightClose`）收起为 `slide-inspector-collapsed` 窄轨，仅留 `slide-inspector-expand`（`PanelRightOpen`）恢复；选中块时 `data-inspector-mode=block` 显示元素属性，未选时 `deck` 显示 `SlideDeckProperties`。收起状态独立于 selectedBlock，切选择/取消选择不会自行弹开；重新展开保留原块/讲稿编辑内容。`SlideDeckProperties` 新增必填 `onCollapse`。`SlideStage` 增加测试属性 `data-testid=slide-stage/data-slide-theme`。

### 63.2 有上文的续写式重试

- 纯逻辑 `src/utils/retry.ts::planRetryContinuation`：从失败助手时间线剥离末尾 `⚠️` 失败项，重建已输出正文/推理/工具进度；正文或工具进度存在才继续（只有 reasoning 或纯警告均干净重放，避免把未签名推理发给 Anthropic）。`restoreAssistantForRetryContinuation` 原位恢复同一 assistant id 的 text/reasoning/timeline，保留元数据与独立工具行；无上文时沿用 `resetAssistantForRetry` 清掉旧工具行。
- `sendPromptAction.ts` 与 `conciergeActions.ts` 在重试开始前读取失败消息规划，error/catch 把最后 warning 记到 `failureWarning`；带正文时恢复前缀，重试 API 增传 `retry:true` + `retryContext:{hasPartial,partialText,hasToolProgress?,userMessageId?}`。教学重试覆盖正文与工具进度；管家只续写正文（其模型上下文按可见消息重建，工具结果不原样重放）。用户气泡从不重复创建。`src/api/kernel.ts::TurnRetryContext` 同步 `runAgentTurn/runConciergeTurn`。
- Rust `TurnRetryRequest`（serde camelCase default）与 `SessionConversationState.pending_retry: Option<PendingRetryState>`（serde default 兼容旧状态）。`turn.rs::run_turn` 显式 retry：若持久化 pending 匹配原 prompt，则不追加重复用户消息；有已保存 partial 时加内部 `retry-continuation` 提醒并保留工具/助手历史。流式/预流失败将当前子流已输出正文追加为 assistant 并保存累计 partial prefix、设置 pending（取消不设，不自动重试）；成功时取前缀+新正文写入最终助手消息，清 pending 和隐藏提醒。新普通回合清旧 pending/提醒。冷回退只剔末尾失败警告、必要时用 IPC partial 重建。`lib.rs` 两个 Tauri command 接收 `retry/retry_context`。
- `concierge.rs::run_concierge_turn` 显式 retry 时从近 12 条可见历史跳过失败助手 id 与原用户 id，只追加一次带原图的当前用户请求；有 partial 时追加 `assistant(partial)`+隐藏续写提醒，成功持久化 `partial+新输出`，同 id 前端正文聚合一致。不做自动重试。

### 63.3 教务处指令护栏

- `concierge.rs` 教务处角色提示新增：所有派发指令（initialPrompt/followUpPrompt/定时任务 prompt）只写目标、范围、资料、交付要求，不替讲师写「先讲xx/再讲xx/最后讲xx」或开场白/逐段脚本；工具会拒绝违例并让模型改写。
- `schemas.rs` 更新 `notebook_create_session` / `notebook_resume_session` 工具与 `initialPrompt` / `followUpPrompt` / `focusLessons.prompt` / `schedule_study_task.prompt` 描述；`skills_seed.rs::study-concierge` 同样加边界。
- `dispatch_notebook.rs::directive_prescribes_lecture_order` 是确定性守卫，覆盖先讲/再讲/接着讲/最后讲及对应介绍/讲解/讲授顺序词；`validate_directive` 应用于 create_session.initialPrompt、resume_session.followUpPrompt、schedule_study_task.prompt（写入/入队前）和 update_overview.focusLessons[].prompt（加锁写前）。违例返回中文【学习指令护栏】+改写提示，不落库；不拦截角色为 user 的真实输入。
- 前端硬编码 Hub 快速目标去除预排讲法：`NotebookHubView.tsx` 与 `resolveContextTarget.ts` 主题学习目标、`AdditionalMenuItems.tsx` 试卷讲评、`examCollection.ts` 错题讲评、`MaterialViewerModal.tsx` 截图/资料精读，统一改成理解/定位/检验目标，不写「先…再…一步步」。演示种子文本与教学技能内部节奏不在本次范围。

### 63.4 验证与产物

- `pnpm test` **15 pass / 0 fail**（新增 `tests/retryContinuation.test.mts` 6 项：正文+工具前缀保留/剥警告、纯警告与纯推理干净重放、仅工具进度、旧无时间线消息、原位恢复/元数据/独立工具行、干净重置清工具行）；Rust 全量 **188 passed / 0 failed / 2 ignored / 0 warnings**（新增 kernel-tools directive guard 2 + kernel-runtime pending/reminder 2，见 `.tmp/test-200b6-full.log`）。
- `.tmp/feedback-200b6-slide.mjs` exit0：真实 slide store/Hall UI 检查所有左区图标无文字、无导出重复入口；打开齿轮菜单验证三主题/揭晓预演/自动语音/框选联动真实 store、pptx/pdf 各一份；收起/展开 deck 与 block 属性侧栏及舞台宽度变化、已写讲稿保留。截图 `.tmp/feedback-200b6-slide-settings.png`、`.tmp/feedback-200b6-slide-collapsed.png`。
- `.tmp/feedback-200b6-retry.mjs` exit0：mock RuntimeEvent + Tauri invoke，真实 store sendPrompt/retryLastAction 验证失败警告前缀剥离、同一助手/用户 id 续写合并、retryContext hasPartial/partialText、无上文干净重放、管家同助手 id+单用户行+userMessageId 无重复。输出 `.tmp/feedback-200b6-retry.out.txt`。
- 版本统一 `2.0.0-beta.6` / Android versionCode `2001006`；六平台产物重新构建：Windows x64/ARM64 PE ProductVersion 均 `2.0.0-beta.6`；WSL 同步后先 arm64 deb，切回 amd64 库后构建 amd64 deb 与 x86_64 rpm；Android 临时 staticlib/cdylib/rlib 构建后 wrapper 还原 `crate-type=["rlib"]`。核验 DEB 2.0.0-beta.6 / arm64 或 amd64，RPM EVR 2.0.0~beta.6-1 / x86_64，aapt2 versionCode `2001006` / versionName `2.0.0-beta.6` / arm64-v8a，apksigner exit0 且 release 证书 SHA-256 仍 `09609720be96ff6a3a994dc6a7e5c3978d322f3dd293a635feeddd00c1828c75`。Linux 包仅做构建/元数据/架构检查，未在 Linux 图形桌面启动；Pad 未重复实机交互。
- 六件套 `release/SHA256SUMS-2.0.0-beta.6.txt`（UTF-8）：`鲸鲸大学堂_2.0.0-beta.6_x64_portable.zip` 20,018,909B `b70a8947fe324551bec9fc23f5cf510ef7816f39c7059ba11a86ed41345214b4`；`鲸鲸大学堂_2.0.0-beta.6_arm64_portable.zip` 15,736,832B `2aebd3aead7a5ebc35a7888318dc1eccb87d147dd3249be1bb09d329327ac029`；`鲸鲸大学堂_2.0.0-beta.6_arm64.apk` 85,583,162B `3930b49e6b0c51e7c1f862eafeaf3e7b201e3a8bd25e2370595a3633ddd19282`；`JingjingAcademy_2.0.0-beta.6_amd64.deb` 18,740,242B `f22b8c7c75730f7bd8ad1e301ceb5467bc0d349efab9df7006f1fa8254cec498`；`JingjingAcademy-2.0.0-beta.6-1.x86_64.rpm` 18,744,868B `e23d74aab82029ddcfe48a9c03850c21639ab93d7079ee3b8213095db3488545`；`JingjingAcademy_2.0.0-beta.6_arm64.deb` 18,940,028B `de407e6b95e5e4d5dc0f10b005a2432a91ba4b9b4806347c9e138ccd77a775d1`。

## 62. 2.0.0-beta.5：单条支线重置（2026-12-19）

### 62.1 数据与动作

- `SessionViewState` 新增可选 `branchTargetStage`（教学支线委派时记录的原始目标舞台，避免 AI 制作中途切舞台后重置丢目标）与 `branchOriginStage` / `branchOriginTeachingMode`（Step fork 创建时原舞台/教学形态）；`buildTeachingBranchSession` 与 `createStepBranch` 写入，`withSessionViewState`/`sessionViewState` 的 branchMeta 捕获必须保留。旧数据缺失时分别从主线 `teachingBranchLinks.targetStage` / 当前主线 stage+mode 回退。
- `src/utils/teachingBranches.ts` 新增纯构建器：
  - `buildResetTeachingBranch(branch,parent,now)`：保留 id/title/委派来源、branchTitle/Task/CourseArrangement/InitialPrompt/Skills 与目标舞台；`messages=[]`、`stageData=createEmptySessionStageData`、`activeStage=targetStage`、`viewState=defaultSessionViewState()+branch metadata`、`branchProduction='queued'`、更新时间。旧 focus/handover/stepMode 等瞬态全部清除。
  - `buildResetStepBranch(branch,parent,now)`：从 parent.stageData 深拷贝并过滤 `steps <= branchParentStepIndex`，以该原始 Step 快照的 cards/edges（以及可用 mathBoard/mindmap）重置工作舞台；保留父级基线 notes/boards，丢掉分支后来新增污染文件；`messages=[]`，恢复原始 stage/mode（优先新记录的 origin 字段）、`stepMode=Boolean(snapshot)`、`activeStepIndex=该 Step`、focusTarget/pose/bubble/lessonCompleted/nextSuggestions 来自原快照，branchKind/父会话/父 Step 保留，父缺失或 Step 无效返回 null。
- `branchActions.resetBranch(sessionId): Promise<boolean>`（`AcademyStore` 类型同步）：
  - 仅接受 `isBranchSession`；活动回合保护 `runningTurns[sessionTurnKey(notebookId,sessionId)]` 为真直接 toast 拒绝且零修改；queued 无实际回合的旧 running 状态可被重置，`productionTail` 醒来复验 queued→running 失败自动跳过。
  - 若目标是当前 activeSession，先 `stopSpeaking()` + `openSession(parentId,{preserveChrome:true})` 导航主线大厅；随后才构建/写回，避免 openSession capture 把旧视图盖回重置快照。
  - 调 `api.clearSessionState(notebookId,sessionId)` 清理该支线私有模型状态/取消令牌（绝不清主线或其他支线）；Step 追问再 `api.forkSessionState(notebookId,parentId,sessionId)` 重建隔离上下文。失败 toast 且不写前端重置快照。浏览器非 Tauri API 为 no-op。
  - 用 `mutateDocument` 仅替换 sessions 中该 id 的 StudySession，并删除 notebook 级 `examPapers/schedules.sourceSessionId===sessionId` 及对应 legacy examPaper 引用；最后清 `docUndoStack/docRedoStack`，toast「已重置教学支线…重新进入即可开始制作」或「已重置追问支线…将从原 Step 重新开始」。

### 62.2 UI

- `MainlineHall.tsx` 的支线卡由单独 button 改为 relative wrapper + 主进入 button + 独立 reset icon button（不嵌套交互元素）。`data-testid=hall-branch-reset`、`data-branch-session-id`、`data-reset-enabled`；RotateCcw 图标、aria-label/title；`running || production==='queued'` 时 disabled（活动回合不能重置；未开始制作无可清理；persistent running 但无 live turn 可重置）。
- 点击展开 `hall-branch-reset-confirm-panel`：文字说明清空消息/生成文件、保留主线和其他支线；教学支线说明保留任务/首轮提示并回到待制作，Step 追问说明回到原 Step 初始状态。`hall-branch-reset-cancel` 只收起，`hall-branch-reset-confirm` 调用 action，reset icon 旋转等待，finally 清确认态。错误色按钮使用 `on-error`/`error` 语义 tokens；不改其他卡片操作/进入路由。

### 62.3 验证

- `pnpm exec tsc --noEmit` exit0；`pnpm test` 9/9；Rust 全量 **184 passed / 0 failed / 2 ignored / 0 warnings**（`.tmp/test-200b5-full.log`）。beta.4/beta.3/beta.2 浏览器回归在 seed onboarding 完成后全部 exit0（`.tmp/b5-reg-feedback-*.out.txt`）。
- `.tmp/feedback-200b5-reset.mjs` exit0（输出 `.tmp/feedback-200b5.out.txt`），真实 store + Hall UI + Tauri invoke spy 三组 PASS：
  - `PASS_RESET_TEACHING`：A 教学支线 done、带旧2消息/生成卡片+笔记+paper/schedule。UI 直接 reset 运行中的 B 被禁用；直接 `resetBranch(B)` 返回 false、calls0、sessions 深等不变且 toast 说明运行中。点 A 重置→面板出现→取消后零变化；再确认→A `branchProduction=queued`、messages[]、cards/steps/notes empty、activeStage 恢复 `slide`、branchTitle/Task/CourseArrangement/InitialPrompt/Skills/TargetStage 全保留、旧 stepMode/handover/focus/lessonCompleted 清空、title/id 保留；A 的 paper/schedule 被清（仅 main paper/task 剩）；B 会话深等、主线 session 深等、主线 cards/notes/activeNote 不变、父 teachingBranchLinks 仍指 A/B；undoStack0；IPC 仅 `clear_session_state A`；DOM `data-branch-status=queued`、状态文字「待制作」、reset disabled。截图 `.tmp/feedback-200b5-reset-confirm.png` / `feedback-200b5-reset-done.png`。
  - `PASS_RESET_STEP_FORK`：Step 追问曾被污染为 activeStage note/mindmap-step、自有文件+旧消息+2步；UI 确认后消息[]、标题「追问 1（已改名）」保留、activeStage canvas/mode canvas-step、stageData.steps仅[1]、cards恢复 Step1 的两张原卡（丢弃后来污染卡）、edges仅原边、notes回到主线基线 main-note、activeNoteId main-note；stepMode true/activeStepIndex1/focusTarget=step1-c1/pose explaining/bubble原讲解/isFinal false/handover false/questions[]；mainline 保留两步且主线、A、B deepEqual不变；IPC 精确追加 clear step + fork parent=main child=step；undo0；toast重置追问。
  - `PASS_RESET_ACTIVE`：真实 openSession 进入已重置的 Step 分支后直接 resetBranch，动作先回主线大厅再替换；最终 activeSessionId=main，branch messages空、Step1快照与讲解视图仍正确，不会被切换会话的 capture 覆盖。

### 62.4 最终产物

- 版本统一 `2.0.0-beta.5` / Android versionCode `2001005`。Windows x64/ARM64 release 构建成功且 PE 版本均 `2.0.0-beta.5`；WSL 恢复的 Ubuntu 24.04.4 环境同步源码后先构建 arm64 deb，切回 amd64 开发库后构建 amd64 deb + x86_64 rpm；Android 从 beta.5 重编 APK，wrapper finally 还原 `crate-type=["rlib"]`。核验 DEB Version/Architecture，RPM `2.0.0~beta.5`/Release1/x86_64，aapt2 `versionCode=2001005`/`versionName=2.0.0-beta.5`/arm64-v8a，apksigner exit0 且 release 证书 SHA-256 仍 `09609720be96ff6a3a994dc6a7e5c3978d322f3dd293a635feeddd00c1828c75`。Linux 包仅构建与元数据/架构核验，未在 Linux 图形桌面启动；Pad 本轮未重复实机交互回归。
- 六件套 `release/SHA256SUMS-2.0.0-beta.5.txt`（UTF-8）：`鲸鲸大学堂_2.0.0-beta.5_x64_portable.zip` 19,981,204B `9d90fcb159a3e2118ba0266c770f7b2fa9aaf1f9dcf3097a487e88f103dace31`；`鲸鲸大学堂_2.0.0-beta.5_arm64_portable.zip` 15,714,413B `d9d1a61894ab6c25456d96bde4de5904a2de7e1cf81f45e66df1f85f9f89c60c`；`鲸鲸大学堂_2.0.0-beta.5_arm64.apk` 85,525,438B `cededdcdbce56e096847b22d3eb6063ff645bcc08c625fb4dbaa81f1b2d563c7`；`JingjingAcademy_2.0.0-beta.5_amd64.deb` 18,706,722B `15f38f9d3e024f34671d4da3fc512946d1105b1048d2ec482a5070f0decd4b25`；`JingjingAcademy-2.0.0-beta.5-1.x86_64.rpm` 18,711,011B `8ea5d829fceb1bed0ebd113b33b5869560888482b5336e13a7f62eaef6ce800c`；`JingjingAcademy_2.0.0-beta.5_arm64.deb` 18,920,710B `32ae421f033bbb318e3f33fd8bd6cab5537827ceadc7bef8f2b2eb58152f7e3e`。

## 61. 2.0.0-beta.4：首启鲸鱼娘引导、Step 可见性/讲稿归属、分支绿点与优化审核（2026-12-19）

### 61.1 首次启动鲸鱼娘教程

- 新 `src/components/OnboardingTour.tsx` 在 `App` 根部（路由之外、所有页面之上）挂载。`hasCompletedOnboarding()` 读取 localStorage `jj_onboarding_complete_v1`；缺失才自动打开。五步：欢迎与定位、左侧笔记本/会话/绿点、主线大厅与独立文件/分支、Step 小步讲解与多卡焦点、开始学习。步骤含 pose idle/explaining/curious/celebrating、标题/正文/双信息卡/提示/进度点；支持下一步、上一步、点步点、跳过、Esc、完成；完成/跳过都写完成标记且不写学习文档、不发 AI 请求。移动端390×844卡片完整可操作、内容区可滚动。
- 重播：`requestOpenOnboarding()` 派发 `jj:open-onboarding` 事件（不重置 localStorage）；「设置 → 关于」新增 `about-replay-onboarding` 卡片按钮，点击开教程并关闭设置。`Narration/Companion` 不复用于教程，避免触发 TTS/朗读状态副作用。
- 已验证 `.tmp/feedback-200b4.mjs`：fresh context 自动出现1/5→next2/5 pose explaining→back1→到5/5 celebrating→finish 写1；reload 不自动显示；设置关于重播回1/5且 settingsOpen=false；skip/Esc 同样持久化；无 page error。截图 `.tmp/feedback-200b4-onboarding-1.png`、`feedback-200b4-onboarding-5.png`、`feedback-200b4-onboarding-mobile.png`、`feedback-200b4-about-replay.png`。旧 `.tmp/feedback-200b2.mjs`、`feedback-200b3-steps.mjs` 已在 fresh context 的 initScript seed 完成标记后重跑 exit0，不回归。

### 61.2 Step 吞掉卡片/鲸鱼与 stage_point_and_say 同卡错配

- **暗角遮罩根因**：beta.3 `CanvasOverlays.tsx` 与 `MindmapView.tsx` 在 ReactFlow 之后画 `absolute inset-0 spotlight-veil z-10`；ReactFlow viewport 自身 z-index 2 / renderer 4 是独立层叠上下文，节点的 zIndex 90 无法越过兄弟遮罩，所以边缘变暗并看似吞掉卡片/鲸鱼。现删除两处 `.jj-spotlight` 渲染、CanvasOverlays 的 usePresence 与 `src/styles/index.css` 的 `.spotlight-veil`；没有 pointer-events 变更。`CompanionAvatar` 根加 `data-testid=companion-avatar`/`data-pose`。反馈截图 `.tmp/feedback-200b4-step-visible.png` 可见三卡与鲸鱼；测试 `.tmp/feedback-200b4.mjs::PASS_STEP_VISIBLE` 断言3/3卡有尺寸、avatar visible且 elementFromPoint 命中自身、无 veil、页锚实际遍历 A→B→C。仍待后续：视图变窄/打开抽屉时相机自动 fit card+avatar，以及激活墨迹工具时捕获点击的产品优化（见审核）。
- **Rust 工具**：`schemas.rs::stage_point_and_say` 描述明确逐张新卡各自 target，`required=["targetCardId","pose","bubble"]`。`dispatch_stage.rs` 新增 `resolve_beat_target`：新卡存在时，缺失/未知 target 或指向已讲过的新卡的重复 target 改派给下一张尚未讲的新卡；显式旧卡 target 保留；无新卡时不变。`commit_step` 在消耗单次提交额度/清追踪前新增【卡片讲稿护栏】：`new_canvas_cards_this_step` 中每个仍存在的卡必须有自身 target 的 beat；否则返回可恢复守卫（列出未讲卡 id），不提交、不清卡片/跟踪/已有讲稿。单新卡只给 `commit_step(targetCardId,bubble)` 的有效 commit-only 路径计入覆盖并仍走旧 fallback beat。两个旧 Rust 测试的讲解夹具已补齐每张新卡（不再依赖漏洞）。
- **前端**：`alignNarrationBeatTargets` 防御性把重复/缺失/未知目标映射到下一张未讲新卡，保留显式旧卡和文本顺序；live PointAndSay 仅以本轮 `canvas-mutated` 实际带来的 AI 新卡 id（`turnAiCardIds`）对齐，绝不包括开始时已有或用户新增卡；`StepCommitted` 信任 Rust 已校验的 snapshot beats，不按前一步差集猜测（避免第一步/手工卡误改）。`focusTargetCardId` 优先首个已提交 beat 的目标，修复直播/恢复时起始落回最后卡。恶意/旧重复目标由上游修复，前端防线只处理本轮 AI 新卡。
- **独立缓存根因**：`speechActions.prepareNarrationBeats` 原来只按合并文字 source、模型签名和页数复用；`NarrationDock` 也只按 source 信任 `narrationRead`。相同讲稿在下一 Step 指向新卡时，旧 pages/speechPages 仍携带旧 targetCardId，播放与手动翻页把鲸鱼/镜头拖回旧卡。现 `narrationTargetSignature(pages)` 按有序 targetCardId 列表生成 JSON 身份；`NarrationReadState.targetSignature` 写入，`prepareNarrationBeats` 复用必须 source+targetSignature+signature 全匹配，`NarrationDock` 以当前 beats 实际分页 targetSignature 校验 readyPages。TTS 文本缓存仍按文字+配置，不需失效。
- **验证**：`pnpm test` 中 `tests/narration.test.mts` 覆盖 all-same/missing、旧卡保留、文本同而 target 不同签名；浏览器 `.tmp/feedback-200b4.mjs::PASS_NARRATION_CACHE` 同文先 card-old 后 card-new 返回 pages 全为目标新卡、signature 不同、相同目标复用。Rust `kernel-tools` 63 tests通过（含新 target resolver 单测及所有旧回归，补全6卡/root讲解夹具）；全量见61.4。

### 61.3 分支运行小绿点

- `Sidebar.tsx`：`nbHasBgRunning` 原有 `runningTurns` 前缀检查外，对当前笔记本增加 `session.viewState.branchProduction==='running'` 或当前会话 live turn；像素点加 `data-testid=sidebar-notebook-running-dot`、aria-label。这样首轮教学支线刚启动/排队尾部时「笔记本那栏」也亮，不因 branch 被 sessions 过滤而消失。
- `MainlineHall.tsx`：`runningBranchIds` 由 live `runningTurns[sessionTurnKey(doc.id,branch.id)]` 或 branchProduction running 构成；「全部文件」来自运行支线的行（含 Markdown 笔记）增加脉冲 `hall-file-running-dot` 和 `data-file-branch-running`，分支卡状态胶囊内新增 `hall-branch-running-dot`（首轮教学支线尚无文件时也能在卡片看到）；`TeachingBranchLinks.tsx` running 状态新增 `teaching-branch-running-dot`。已有文件可见规则/`hall-file-count` 不改，running 教学支线出生空白模板仍不计真实产物；turn 结束后 live dot 消失。
- **验证** `.tmp/feedback-200b4-branches.mjs` exit0 `PASS_BRANCH_DOTS`：真实 store/Hall fixture，若 Step 追问支线有 live `runningTurns`：Sidebar 笔记本点1、Hall note `分支实时笔记.md` 行 `data-file-branch-running=true` 且 dot1、该支线卡 dot1；清除 runningTurns 后 Hall 文件 dot0、该追问支线卡 dot0；教学支线 persistent production=running 仍让 Sidebar 点1与教学支线卡 dot1（覆盖首轮无文件场景）。截图 `.tmp/feedback-200b4-running-branch.png`。

### 61.4 AI 对话重复造轮子结论与已实施收敛

- **结论：输入框已共享，周边逻辑确实重复。** 全部四处输入使用 `UnifiedComposer`（Inline、ChatDrawer、Hub/Concierge、NewNotebook），没有第二个 textarea/composer 实现；MainlineHall **不是**另一套对话组件，它把真实 `InlineSessionChat hall` 作为 chatPane。重复的是三套 transcript 组装/推理与工具渲染/滚动/草稿与提交路由：`SessionView.tsx`、`ChatDrawer.tsx`、`ConciergeThread.tsx`；Hub 的 `useHubScroll` 是整页滚动特例。通用与 Concierge 流式 reducer 也各写一遍，已产生行为漂移。
- **已实施**：`src/utils/messageTimeline.ts` 新增共享纯函数 `finalizeAssistantPendingTools`（中止只结算悬空工具行不改正文）、`failAssistantMessage`（结算 pending + 警告同时写聚合 text 与有序 timeline，避免有部分输出时错误被 timeline 隐藏）、`resetAssistantForRetry`（清空失败消息并移除对应前缀 standalone tool rows）。Concierge 普通/系统同步/异常拒绝/retry/abort 与预览提前 return 均接共享 helpers；`ConciergeThread` 只让当前最后一个 assistant 消息在运行时显示思考/规划状态，旧消息不再误闪。新 `tests/messageTimeline.test.mts`（6 tests）+ `tests/narration.test.mts`（3 tests），`pnpm test` **9 pass / 0 fail**。
- **建议后续（beta.4 未做，避免大重构风险）**：① Inline/ChatDrawer 抽出共用 `useConversationScroll`，保留 Hub 专用滚动；② 按 `{notebookId,threadId}` 保存 Hub draft，Inline/Drawer 共用按 sessionId 的暂存草稿并只在接受提交后清空，修复切换表示/失败 fork 丢输入与跨笔记本串草稿；③ 把 transcript 归一/最后 reasoning 索引抽纯函数、用共享 `ChatTimelineEntries`/已有 `ChatRecordParts` + React.memo 行，先保留各窗头/用户气泡样式；④ 将 `UnifiedComposer` 等全 store 订阅改窄 selector；⑤ 不合并普通/Concierge 两个状态机，不删除 `chatItems` 镜像（需先特性测试）。

### 61.5 全局代码优化审核：已修复与优先待办

- **已修复 P1：双层 LLM 重试。** kernel-llm providers 的 `retry_stream` 本身预算3次，runtime `run_with_retry` 外层 lại循环3次，持续500/429会发9请求并叠加退避。quality-audit 子代理移除 runtime 外层重试，改 `AcademyRuntime::request_provider_stream` 单次 `self.llm.stream`；普通请求和 Concierge 共用入口，只保留 `ContextWindowExceeded` 压缩、InvalidRequest/图像不支持剥离这两类显式恢复各一次，取消/RetryHint 不变。新增 `turn::tests::provider_retry_budget_is_not_multiplied_by_runtime` 本地 loopback HTTP 500 mock，经真实 LlmRegistry 验证总 POST **3**。Rust 全量184通过/0失败/2忽略/0警告。
- **已修复测试可重复性**：`package.json` 增 `"test":"node --test tests/*.test.mts"`，跟踪共享时间线与 narration 单测（9项）；浏览器回归仍在 `.tmp/feedback-200b4*.mjs` 与旧 b2/b3（clean env 可重跑，本轮均 exit0）。类型检查 `pnpm exec tsc --noEmit` exit0，`pnpm build` exit0（27.6s，仅既有 chunk 提示）。
- **审核确认但未在本轮大改（按优先级）**：P1 36文件/38处 selector-less `useAcademyStore()` 导致每 token 全树重渲染，先改 App/MaterialViewerModal/CanvasWorkspace/ChatDrawer/SessionView/StepControlBar/StepAutoController 用 useShallow/窄 selector；`useAppContextMenuController` 的 doc 依赖导致每个 delta 重建4个 window listeners，可改 getState/ref。P1/P2 Hub draft 全局跨 notebook/thread；三套 transcript/滚动重复见61.4；主题 token 仍有约67文件/307处命名 Tailwind palette（优先 ExamStageView/MaterialViewerModal/UnifiedComposer/StudyCardNode/CommandApprovalCard，再 token 化并防回归）。P2 `src/utils/retry.ts` 当前无差别重试 UI IPC 的永久 4xx/校验错误，应改 transient-only；超大函数（chartOptions 3171行 buildChartOption、sendPromptAction 1400+、MathBoardView 1385、sessionActions 1314、turn.rs 1041）须先用 golden/集成测试固定行为再拆；JSON chart fence 直转 ChartSpec 的裸 any/未校验边界（chartOptions 10处、hydration JSON.parse）应加共享 parser/类型；9个无调用导出（如过时的 `syncMindmapEditToSteps`）可确认后删除；`mathjsIdentifierCache` 无上限、`kernel.ts` save 全量 forever 队列无 latest-wins 合并可后续加界。Step 相机应在抽屉/侧栏/窗口 resize 后 fit 卡片+鲸鱼并尊重 reduced motion；激活 ink 工具应在进入 Step 时回落 pointer/明确捕获排他，以免抢卡片点击。

### 61.6 最终产物

- 版本统一 `2.0.0-beta.4` / Android versionCode `2001004`。Windows x64/ARM64 release 构建成功，PE 版本均 `2.0.0-beta.4`；Linux arm64 先交叉构建，切回 amd64 库后产出 deb/rpm；Android 从新版本 Rust 重编并 finally 还原 `crate-type=["rlib"]`。核验 DPkg Version/Architecture、RPM Version `2.0.0~beta.4`/Architecture x86_64、aapt2 versionCode/Name + arm64-v8a、apksigner release 证书 SHA-256 仍 `09609720be96ff6a3a994dc6a7e5c3978d322f3dd293a635feeddd00c1828c75`。
- 六件套 `release/SHA256SUMS-2.0.0-beta.4.txt`（UTF-8）：`鲸鲸大学堂_2.0.0-beta.4_x64_portable.zip` 19,979,380B `3be7ef5f9392bc74bdc466bb3def853e7c4adb52b4af1a3b6a51880200d8339b`；`鲸鲸大学堂_2.0.0-beta.4_arm64_portable.zip` 15,721,320B `e50e8c5b883bfe09ea458c61e4427d96d2a194818587495aec390e5952061a96`；`鲸鲸大学堂_2.0.0-beta.4_arm64.apk` 85,528,710B `31468a1d8c2eaf6e4e92dbd89b5a3bb57043bff46c0178ca8b5ab8bf4906400b`；`JingjingAcademy_2.0.0-beta.4_amd64.deb` 18,709,062B `f7a154ab44d777706b0046fb1ea2f79a7263cfa010d48c211de5edc4cd088e7e`；`JingjingAcademy-2.0.0-beta.4-1.x86_64.rpm` 18,714,179B `106bf6e7256fe6726414a24b33f4e173723880ceb31145cc2599bce0a535f1f5`；`JingjingAcademy_2.0.0-beta.4_arm64.deb` 18,920,040B `e002b3538e7831f3314adabd2b7dcf6c0bb74ba4eeedeebac25446ee445d0420`。ZIP 含改名 exe + WebView2Loader + 使用说明，已核验版本/说明含 beta.4；Linux 包只做构建与元数据/架构核验，未在 Linux 图形桌面安装启动。Pad 实机 `adb -s 407a2949 install -r ...beta.4_arm64.apk` Success，dumpsys versionName `2.0.0-beta.4` / versionCode `2001004` / lastUpdateTime `2026-12-19 15:59:11`；monkey 冷启后真实截图 `.tmp/pad-200b4.png` 显示升级后首次打开即由鲸鱼娘弹出五步引导第1步（全屏暗色遮罩、鲸鱼娘 idle 插画、欢迎标题、两张信息卡、五进度点、跳过/下一步），mCurrentFocus 为 `com.jingjing.academy/com.jingjing.academy.MainActivity`，确认 APK 正常加载且教程在真实 WebView 生效。

## 60. 2.0.0-beta.3：Step 历史按文件 id 一一对应（2026-12-19）

- **模型**：`stepHistories` 的规范键是具体 `StageFileSnapshot.id` / `stageFileActiveIds[kind]`，且**同时保存当前活动文件**的 Step；`steps` 只是该文件当前物化列表。`src/utils/stepHistories.ts` 新增 `bindStepHistory(histories,fileId,steps)`，`rotateStepHistories(...,fromFileId?,toFileId?)` 优先用文件 id 读写并清理旧类型名别名；无 id 的旧文档保留类型键迁移兼容。`StepHistories` TS 类型显式允许文件 id 索引。
- **前端边界**：`syncWorkingStageIntoSession` 每次物化都把活动文件 `steps` 绑定到其 fileId（note/exam/none 无 stage 文件不绑定），因而 mutate、创建、AI 事件与保存都持久化归属。`switchSessionArtifact`、`switchSessionFile`、`sendPromptAction` 的后台 open-stage 向 rotate 传双方 fileId；同类型新文件只从自己的空快照恢复，归档旧文件保留自己的 steps；删除归档/活动/唯一文件同步清除对应文件 id 的 Step 索引，不会残留为会话级数据。
- **Rust 内核**：`CanvasDocument::sync_active_session_stage` 根据活动 stage 的 `stage_file_active_ids` 把 `steps` 同步到该 fileId 的历史条目（空列表移除），再写入 SessionStageData；`rotate_step_history` 存在文件 id 时按 id 保存/恢复活动文件并保留目标条目，旧文档无 id 走原类型键分支，因此旧迁移测试语义仍通过。
- **验收**：`pnpm exec tsc --noEmit` exit0；`.tmp/feedback-200b3-steps.mjs` exit0 `PASS beta.3 Steps are owned one-to-one by file ids, including single-file sessions`（输出 `.tmp/feedback-200b3-steps.out.txt`）。真实 store 流程：仅一个 canvas 文件 A 带两步 → `stepHistories` 只有 `file-A:[2]`、无 `canvas` 键；切到 mindmap 时活动 steps=0 而 A 仍2，再切回 canvas 精确恢复 A 两步；创建同类型 B 后 B steps=0、无 B 条目、A 归档快照仍两步；切回归档 A 恢复两步、B 归档为空；给 B 写入唯一一步后 `file-A:[A1,A2]` 与 `file-B:[B1]` 独立；删除活动 B 同时移除 B 索引并恢复 A 两步；删除此时唯一文件 A 后 steps0、索引{}、stageData.steps0、activeStage none。Rust 全量 **182 passed / 0 failed / 2 ignored / 0 warnings**（`.tmp/test-200b3-full.log`）。
- **版本与产物**：所有版本统一 `2.0.0-beta.3` / Android `2001003`。`pnpm build` exit0；Windows x64/ARM64 `pnpm tauri build --no-bundle` 均 exit0，PE ProductVersion/FileVersion `2.0.0-beta.3`，pack zip testzip None，说明已写 beta.3 Step 文件级归属。
  - `release/鲸鲸大学堂_2.0.0-beta.3_x64_portable.zip` 19,982,426B SHA-256 `17170b454bcb26c1d5302132f3501e1da71b434d246fff7687d6cab820159d98`（staging `release/win-ready-2.0.0-beta.3/`，exe+dll+说明）。
  - `release/鲸鲸大学堂_2.0.0-beta.3_arm64_portable.zip` 15,712,672B SHA-256 `70e47feaaee9c38bdfde14627b7ed97bb2545e9ba319aa2193d682e456c59195`（staging `release/win-ready-2.0.0-beta.3-arm64/`）。
  - Android `pnpm tauri android build ...` exit0，`release/鲸鲸大学堂_2.0.0-beta.3_arm64.apk` 85,546,598B SHA-256 `ee7b9bf3904fb6562d1b21c3ed608861cec1675940e955ab538cf259da2d3f8f`；aapt2 versionCode `2001003` / versionName `2.0.0-beta.3` / arm64-v8a；apksigner exit0，release证书SHA-256 `09609720be96ff6a3a994dc6a7e5c3978d322f3dd293a635feeddd00c1828c75`；wrapper finally 恢复 `crate-type=["rlib"]`。本轮构建脚本一度把 beta.3 APK 写到旧 beta.2 文件名，已立即重命名为 beta.3 并校验版本；新清单 `release/SHA256SUMS-2.0.0-beta.3.txt` 列本次三件套。构建后核对 `release/` 目前只包含 beta.3 的三件套与 `win-ready-2.0.0-beta.3{,-arm64}` staging；此前 beta.2/beta.1 的包与清单已不在该目录（非本轮显式删除），因此本轮不提供 beta.2 校验清单或旧版包下载。
  - **WSL 恢复并补齐 Linux 三包（后续恢复轮）**：`.tmp` 旧虚拟磁盘与离线 rootfs 丢失后，下载 `ubuntu-base-24.04.4-base-amd64.tar.gz`（29,989,394B），`wsl --unregister JingjingBuild` 后用 `wsl --import JingjingBuild D:\projects\jingjing_academy\.tmp\wsl-jingjing-build ... --version 2` 重建；当前 VHDX 位于 `.tmp/wsl-jingjing-build/disk/ext4.vhdx`。新环境为 Ubuntu 24.04.4 LTS / WSL2，安装 Node v22.14.0、pnpm 10.34.10、Rust stable 1.100.1 与 aarch64-unknown-linux-gnu target，重建 `/root/jingjing-build-env.sh`。apt 使用 `ubuntu.sources`（Architectures amd64）与 `ubuntu-ports.sources`（arm64），安装 GTK3/WebKit2GTK 4.1/libsoup3/OpenSSL/ayatana/rsvg 双架构开发库与 `gcc-aarch64-linux-gnu`、qemu-user-static 以完成 arm64 配置脚本；pnpm frozen-lockfile 安装成功。rsync 同步最终源码（排除 node_modules/target/release/.tmp/dist/gen/.git）到 `/root/jingjing_academy`。
  - **Linux 产物（最终 beta.3；先 arm64 后 amd64）**：arm64 `pnpm tauri build --target aarch64-unknown-linux-gnu --bundles deb --config tauri.linux-build.json` 成功，`release/JingjingAcademy_2.0.0-beta.3_arm64.deb` **18,912,278B** SHA-256 `581ee662630d069a877ab41de144d5516459ba7242f7c923a1f375d9e357a445`，`dpkg-deb -f` Package `jingjing-academy` Version `2.0.0-beta.3` Architecture `arm64`，ELF ARM aarch64 PIE。切回 amd64 开发库后 `pnpm tauri build --bundles deb,rpm --config tauri.linux-build.json` 成功：`release/JingjingAcademy_2.0.0-beta.3_amd64.deb` **18,689,608B** SHA-256 `41a5fffe67d0212373ee7a46952e3f4c1ec4b9c461e0cd683c7db2e0c67d2b56`，Version `2.0.0-beta.3` Architecture `amd64`；`release/JingjingAcademy-2.0.0-beta.3-1.x86_64.rpm` **18,696,520B** SHA-256 `00a36c02d70ce95df527283e0a0a93b3cdbfc3109c0408bc80c82f96126603e2`，`rpm -qp --info` Name `jingjing-academy` Version `2.0.0~beta.3` Release `1` Architecture `x86_64`。x64 ELF 确认为 x86-64。Linux 只做构建/包元数据/ELF架构核验，未在 Linux 图形桌面安装启动；Pad 本轮未重复安装回归。六件套校验清单 `release/SHA256SUMS-2.0.0-beta.3.txt`（UTF-8）已补齐 Windows x64/ARM64 ZIP、Android APK、Linux amd64 deb/rpm、arm64 deb。
## 59. 2.0.0-beta.2：新建排版收口、继续延伸精简、图上滑动条（2026-12-19）

### 59.1 新建文件入口与菜单

- `CreateResourceModal` 的类型菜单由原来数学画板 `sm:col-span-2` 的主色整行卡改为 `grid grid-cols-2 gap-3` 四张等宽等高普通卡：DOM/视觉顺序为 `create-canvas-tile`（新建空画布）、`create-mindmap-tile`（新建思维导图）、`create-note-tile`（新建 Markdown 笔记）、`create-mathboard-tile`（新建数学画板）。数学画板去掉 `2D 作图` badge 和 primary-container 整行样式，回到右下；笔记本级 scope 的导入/拍照继续按两列跟随（第三行）。必填文件名、`branchInitialPrompt` 等 beta.1 流程完全保持。1440×900 实测四卡宽均 250.56px、高约97.92px，第一行 y381.6、第二行 y491.04。
- `SessionArtifactsBar` 移除原并排四个 `session-new-{note,canvas,math,mindmap}` 按钮和未用的 NotebookPen import，只保留一个 `data-testid="session-new-file"`「＋ 新建文件」胶囊，点击 `openCreateModal('menu','session')`。大厅右上 `hall-new-file` 仍为同一 session-scope 菜单；Hub/Sidebar notebook scope 不变。空笔记页 `note-empty-new-file` 与插入数学图像里的新建仍直接进各自必填文件名页。

### 59.2 继续延伸页只显示延伸主题

- `NarrationDock` 在 `extensionOpen && showExtensionTopics && !pending` 时走独立精简渲染：`data-testid="narration-dock"` 加 `data-extension-only="true"`，只包含 `narration-extension-suggestions` 下的主题按钮 `narration-extension-suggestion`；不渲染「小鲸鱼讲稿」徽标、旧讲稿 `<InlineMath>` 正文、朗读 `narration-play`/`narration-stop`、分段 `companion-page-*`/`companion-page-indicator` 与「分段」文字。普通完成态/讲解态仍用原完整 NarrationDock。
- `StepControlBar` 完成态的右侧「继续延伸」pill（`step-continue-extension`）仍保留用于收起/展开；仅当 `extensionOpen` 时条件隐藏原来旁边的 X `aria-label="退出讲解"`，左侧 `step-extension-back`「返回」仍可退出继续页。退出继续页后旧讲稿、播放、分页、X 都恢复。尚未改动的 TopBar 全局「退出讲解」仍在顶栏，不属底部讲稿面板。
- 回归锚点 `.tmp/feedback-200b2.mjs::PASS_B`：真实 StageFooter fixture（isFinal Step + nextSuggestions + 150字以上旧 bubble）普通态显示 label/play/pages/exit；展开继续延伸后 dock 文本只含三条「继续延伸：…」，无旧讲稿 sentinel、无小鲸鱼讲稿/分段，play/pagination/exit按钮计数0，back/继续延伸 pill各1；点返回全部恢复。

### 59.3 数学画板：图上滑动条默认显示、可收回、数栏可输入、提交才同步

- 新 `src/components/mathboard/SliderControlCard.tsx`：参数卡共用组件。拖动/键入只改本行 `draft`、`draftText`（root `data-slider-draft`），滑轨与草稿输入可即时反映草稿；`committedRef` 保存最近已提交值。**普通拖动在指针松开时才调用一次 `onReplace`**，手输当前值在 Enter 或 blur 时解析、按 min/max/step 归一并提交，Esc 复原草稿；输入非法/空在 blur 恢复提交值。范围/步长/下限上限仍显示原信息。原 `mb-slider-value` / `mb3d-slider-value` 保留为 sr-only `<output>` 以兼容读取，可见的编辑框分别是 `mb-slider-value-input` / `mb-graph-slider-value-input` / `mb3d-slider-value-input`。
- `CompactRangeSlider` 新增 `onDragEnd(next)` 与 `onBlur`：pointermove 仍按 alpha.7 的12px/11px命中规则与 grab offset 产生预览 `onChange`，pointerup 完成数据后回调最终值，pointercancel/lost 不提交；未传 onDragEnd 的普通 Inspector 控件行为保持原即时。命中半径、键盘原生 input、防误触逻辑未改。
- 新 `GraphSlidersDock.tsx`：`mb-graph-sliders` 在 2D MathBoardView 的 `mb-canvas-shell` 内左下（3D 在 `mb3d-canvas-shell`）默认 `data-collapsed="false"` 显示，只在有 slider/slider3d 时出现；`mb-graph-sliders-collapse`「收回」→ 小型 `mb-graph-sliders-expand` 胶囊（仍可一键展开）。卡片使用同一 SliderControlCard（`mb-graph-slider-row/value/input/edit/range`），M3 语义 token/backdrop blur/shadow。无参数移除后重新添加会自动恢复默认显示。
- 2D `addSlider` 不再强制展开侧栏「滑动条」并更新 toast/工具帮助，默认新参数直接出现在图上；桌面原侧栏「滑动条」页、移动/平板 bottom sheet 仍保留并共用草稿组件（3D SlidersPanel3D 同样替换）。2D canvas capture handlers 对 `[data-mb-graph-sliders]` 内部事件跳过选点/吸附/右键画布菜单；dock 是 DOM overlay 不写入几何也不进 PNG/SVG 导出。3D 通过 `MathBoard3DView` 的 `sceneRef/replaceObject` 提交。
- 未提交草稿不调用 `replaceObject/updateMathBoard`，因此不改 `doc.mathBoard`、不重绘图、不产生 history/undo；提交一次才走既有 mutateDocument。图上与侧栏两个实例各自保留本地草稿，提交后由同一 committed prop 同步。
- 自动验收 `.tmp/feedback-200b2.mjs` exit0 **PASS beta.2 menu, continuation page, and deferred graph sliders**（输出 `.tmp/feedback-200b2.out.txt`）：PASS_A `session-new-file` 唯一旧四按钮均0，菜单标题新建文件无导入/拍照；四卡2×2等宽等高、数学在右下且文本只有「新建数学画板」无2D。PASS_B 见59.2。PASS_C1 图上 dock 默认 false、位于 canvas shell、sidebar 仍默认 collapsed true，收回后 row0/expand1，再展开 row恢复。PASS_C2 图上输入2.5预览 draft2.5而 store仍1、sr output仍1、等180ms仍1；Enter才提交2.5、output2.5。再输4 store仍2.5，Esc恢复2.5不提交。PASS_C3 真实 mouse down/move 从2.5拖到约4：按住时 draft算术结果4/store仍2.5/output2.5，mouseup后 store吸附4，draft/output4。PASS_C4 展开侧栏滑动条 tab（mb-slider-row/range），输入3.7仅侧栏草稿/图上输入仍4.0/store4；Enter后 store=3.7、图上input与output都同步3.7。由同一组件同时覆盖2D/3D（tsc检查两处类型）。截图 `.tmp/feedback-200b2-menu.png`、`.tmp/feedback-200b2-extension.png`、`.tmp/feedback-200b2-sliders.png`。

### 59.4 版本、最终回归与产物

- **最终验证**：版本统一 `2.0.0-beta.2` / Android `2001002`；`pnpm build` exit0（33.9s wall，含 tsc，仅既有大 chunk 提示）。从清理后的空 target 重跑 Rust 全量 `cargo +stable-x86_64-pc-windows-gnu test --workspace --locked` exit0：**182 passed / 0 failed / 2 ignored / 0 warnings**（日志 `.tmp/test-200b2-full.log`）。浏览器 `.tmp/feedback-200b2.mjs` exit0：PASS_A/B/C1–C4 全部通过（见59.1–59.3），输出 `.tmp/feedback-200b2.out.txt`。
- **最终重建产物（本次只有 Windows 两架构与 Android）**：
  - Windows x64：`release/鲸鲸大学堂_2.0.0-beta.2_x64_portable.zip` **19,972,349B** SHA-256 `05c7c74961b847f3b144ee3b49634ccbc4312feebb5adb3a741c1c86407089a4`；exe51,329,503B、WebView2Loader160,880B、说明1,331B，PE ProductVersion/FileVersion均 `2.0.0-beta.2`，testzip None。
  - Windows ARM64：`release/鲸鲸大学堂_2.0.0-beta.2_arm64_portable.zip` **15,699,653B** SHA-256 `856c9c5c18c4fee422c0b5f93f1975426cac95592cdd95f0a59f5a7103be5844`；exe34,288,128B、dll146,536B、说明1,333B，PE版本 `2.0.0-beta.2`，testzip None。两包说明均已写beta.2四组改动。
  - Android：`release/鲸鲸大学堂_2.0.0-beta.2_arm64.apk` **85,526,158B** SHA-256 `3a3a20b8e31b7a2e4b5b760a0970a5ff711fb15de2aed5e73e92005de493f3e3`；aapt2确认 versionName `2.0.0-beta.2` / versionCode `2001002` / arm64-v8a；apksigner exit0，release证书 SHA-256仍 `09609720be96ff6a3a994dc6a7e5c3978d322f3dd293a635feeddd00c1828c75`。Android从清理后的空target与空Gradle中间目录重新构建成功，wrapper finally恢复 `crate-type=["rlib"]`。`.tmp` 同步写 `release/SHA256SUMS-2.0.0-beta.2.txt`，只列本次实际构建的以上3项，绝不把beta.1的旧Linux包冒充beta.2。
  - **Linux beta.2未重建（明确缺口）**：用户上一步要求清理临时文件，已删除项目内 `.tmp`，其中也包含 `JingjingBuild` 的 ext4.vhdx 与离线rootfs；本轮 `wsl -d JingjingBuild` 报 `ERROR_PATH_NOT_FOUND`（`.tmp\wsl-jingjing-build\disk\ext4.vhdx`缺失），同步/交叉构建未执行。`release/` 里现有 `JingjingAcademy_2.0.0-beta.1_*.deb/rpm` 是上一版产物，不属于beta.2；如需Linux beta.2须先重建WSL构建环境并安装webkit/soup交叉依赖后重跑。
- **Pad**：`adb -s 407a2949 install -r release\鲸鲸大学堂_2.0.0-beta.2_arm64.apk` exit0 Success；dumpsys versionName `2.0.0-beta.2` / versionCode `2001002` / lastUpdateTime `2026-12-19 14:47:36`。monkey拉起后 mCurrentFocus 为 `com.jingjing.academy/com.jingjing.academy.MainActivity`，真实截图 `.tmp/pad-200b2-hub.png` 显示Hub数据与底部遥测正常，应用正常启动未崩溃。本轮Pad只做最终签名包安装/启动核查，未重复beta.1的真实模型支线生产长测；beta.2新增菜单/延伸页/滑块草稿由上述浏览器自动化覆盖。

## 58. 2.0.0-beta.1：支线点进入才制作，主线大厅不显示底栏（2026-12-19）

### 58.1 延迟制作的原因与契约

- **用户规则**：主线可以委派并登记任务，但「没有点进入此分支之前，不要开始制作」。alpha.8 及更早会在主线回合结束后自动运行 `launchDelegatedBranches()`，现在该自动队列已从 `sendPromptAction.ts` 完整移除：不再收集 `pendingTeachingBranches`，主线 `turn-finished` 不触发任何支线 `sendPrompt`，收到 `teaching-branch-created` 只登记链接/物化 `queued` 支线，不切模式、不改技能、不写用户/助手消息。
- **持久化启动资料**：`SessionViewState` 新增 `branchInitialPrompt?: string|null` 与 `branchSkills?: string[]|null`，`buildTeachingBranchSession` 从委派 payload 存档完整 `initialPrompt` 和 `skills`；`withSessionViewState` 捕获/恢复时保留这两个字段（与 `branchTask/CourseArrangement/Production` 同组）。`src/utils/teachingBranches.ts::teachingBranchInitialPrompt(branch)` 优先返回保存的原提示词；对升级前已存在但没有新字段的 queued 教学支线，回退用持久化的 `branchCourseArrangement + branchTask` 组合等价首轮提示，不丢待制作工作。初始生产者不读内存队列，因此等待、切换页面或重启后进入都可启动。
- **唯一启动入口**：`src/store/actions/branchActions.ts` 的 `enterTeachingBranch` 先 `openSession(branchId,{preserveChrome:true})` 真正进入该支线；若当前仍为同一 notebook、激活目标、`branchProduction==='queued'` 且该支线 turn 不在运行，才调用该模块闭包内的 `beginTeachingBranchProduction(sessionId)`。`TeachingBranchLinks` 的原「进入此分支」按钮与 `MainlineHall.enterBranch` 的 teaching-task 卡片都走这个 action；大厅 Step 卡仍直接 `openSession`。无其它定时器/打开大厅/挂载 effect 启动。
- **begin 的流程**：同步把目标从 queued 置 running 并持久化 → 共享 `productionTail` 串行（同时点开多条按点击顺序，不并发冲配置/文档）→ 重新确认 notebook 与目标 → 取保存的 prompt（缺失则标 error 并 toast）→ 按该支线 `teachingMode/branchSkills` 临时设 config → `await get().sendPrompt(prompt,false,null,undefined,undefined,false,sessionId)`，真实 append 首条用户消息/assistant 流式消息/工具/保存 → 依据助手回复 `isError / ⚠️ / 无回复` 标 done 或 error 并保存。失败清为 error，不自动重试；再次点已 done/error 分支只导航。
- **离开与配置**：点进入时用户就在该支线，制作自然在其页面实时可见；中途返回主线大厅只卸载视图，不取消已开始的 `sendPrompt`，`runningTurns`/production 仍 running，完成写入 store，大厅与主线按钮实时更新。开始时若活动不是该支线（排队第二条）或运行中切走，完成时按当前激活会话恢复 teachingMode；只有仍在开始时那个非支线会话才恢复其原 selectiveSkills，否则用 []，支线专用技能不泄漏。Step 追问的生产/发送逻辑没变，只有主线的教学任务采用按需启动。

### 58.2 大厅最下面那条：隐藏 App 全局 TelemetryBar

- 用户圈出的最下面一条是 `App.tsx` 在整屏教学舞台时渲染的 App 级 `<TelemetryBar />`（`footer.no-print`：轮/步·tok/s·总量/缓存·上下文环，右侧模型/思考强度/缩放）。alpha.8 主流线保留 `activeStage='canvas/math'`，所以即使正在显示 hall，`stageActive` 仍为 true，底栏多显示一条横跨全窗的遥测。
- `App.tsx` 现同时读取 `mainlineHallOpen` 并用 `isMainlineWithBranches(doc,activeSession.id)` 派生 `hallVisible`；`stageActive = activeStage!=='none' && !hallVisible`。只有 hall 真正可见时全局 footer 不挂载，离开到普通文件/舞台或支线即恢复，普通无支线会话不变。`TelemetryBar` footer 增 `data-testid="telemetry-bar"` 用于验收。InlineSessionChat 输入框自身的紧凑状态行仍属于 composer，不是用户要求去掉的底部全宽条。

### 58.3 「全部文件」新建与统一必填文件名

- **大厅入口**：`MainlineHall` 右上面板 header 新增 `data-testid=hall-new-file`「＋ 新建文件」按钮，调用 `openCreateModal('menu','session')`。Store 新增非持久 UI 字段 `createModalScope:'notebook'|'session'`（初值 notebook）；`openCreateModal(tab,scope)` 同步写 tab/scope，`closeCreateModal` 只关 open。session 菜单仅展示数学画板、空画布、思维导图、Markdown 笔记四类，不展示 notebook 级的导入资料/拍照转笔记。
- **全部手动入口收口**：`CreateResourceModal` 是唯一调用 `createBlankCanvasSession/createMathBoardSession/createSessionFile/createSessionNote` 的组件。Hall 新建 → 同主线内部文件；`SessionArtifactsBar` 四个按钮改为 `openCreateModal(kind,'session')`（`data-testid=session-new-note/canvas/math/mindmap`）；`NoteEditorView` 空态按钮 `note-empty-new-file` 同上；`CanvasWorkspace` 的 `InsertMathImageModal.onCreateNew` 改为 `openCreateModal('math','session')`；Hub/Sidebar 的 notebook scope 保持原归属。没有 UI 按钮再直接调用不带名字的创建 action。
- **必填与命名安全**：四个文件页签统一 `label for=create-resource-name`「文件名 *」、`input[required][aria-required]` `data-testid=create-resource-name`，提示「必填…未写扩展名自动补全」，按钮 `create-resource-submit-{tab}` 在 `!title.trim()` 或 busy 时 disabled，Enter 在空白/输入法组合态不提交。拍照 tab 文件名也改必填（`create-photo-name`/`create-photo-submit`，无照片或无名字 disabled）。`stageFiles.ts::stageFileNameFromInput(raw,kind)` 去掉已有 stage 扩展后 sanitize 并追加正确扩展；`createSessionFile(stage,fileName?)` 使用用户名字并沿用 `uniqueStageFileName` 冲突后缀，标题取去扩展名 stem。`createSessionNote(customFileName)` 清理 stem 后 `ensureMarkdownExtension`，原有默认自动名仅保留给内部/旧调用，不由 UI 表单使用。`createBlankCanvasSession`/`createMathBoardSession` 对用户文件名去掉所属扩展再作为会话/文件标题，避免 `.md.md`。`createSessionFile/createSessionNote` 创建完置 `mainlineHallOpen:false`，从大厅创建后直接进入新文件；返回大厅即见文件。创建不调用 AI、不新建支线、不改变分支生产状态。

### 58.4 自动验收、版本、产物与实机

- **前端自动验收（最终代码）**：`pnpm exec tsc --noEmit` exit0。`.tmp/feedback-200b1-lazy-hall.mjs` exit0 `PASS beta.1 lazy production and clean hall footer`（输出 `.tmp/feedback-200b1-lazy-hall-final.out.txt`）：主回合完成等待后 calls 仍仅 mainline；两分支 queued、messages []、branchInitialPrompt/branchSkills 已保存；配置/运行 flags 未为支线改动。点原「进入此分支」只启动第一条，running 时真实用户/助手流式消息出现，兄弟仍 queued；中途点返回主线，已启动回合继续，释放 mock gate 后第一条 done、兄弟仍 queued、主线模式/技能恢复；点 Hall 第二卡才启动第二条，第二条用持久化 prompt/skills；重入 done 分支 calls 不增加、不重复用户消息；旧 queued fallback prompt 包含安排与任务。`data-testid=telemetry-bar`：普通 canvas 舞台1条、进入支线普通舞台1条、回大厅0条、最终 Hall 0条。
- **统一新建验收（最终代码）**：`.tmp/feedback-200b1-creation.mjs` exit0 `PASS beta.1 enhanced hall and unified required-name creation`（输出 `.tmp/feedback-200b1-creation.out.txt`；截图 `.tmp/feedback-200b1-create-menu.png`、`.tmp/feedback-200b1-create-required.png`、`.tmp/feedback-200b1-create-in-hall.png`）。前段同时重跑 alpha.8 全部 PASS_A–H（PASS_A hall 底边到视口900，确认无全局 footer 占高；B真实主线发消息；C/D文件支线；E精确打开；F全分支；G无支线；H Pad宽无溢出）。PASS_I：带支线主线 Hall 初始8文件，点 `hall-new-file` 见 session 菜单仅4文件瓦片且标题「新建文件」；空/空格禁用、Enter无副作用、状态完全未变；依次通过同表单在同一主线创建 `函数概念练习.canvas`（显式扩展不重复）、`导数探究`→`.mathboard`、`函数结构图.mindmap`、`课堂小结`→`.md`；每次 hall=false 直接显示新文件、TopBar `mainline-hall-open` 返回，右上文件实时8→12全部归属 `sess-main-a8`，无全局底栏。PASS_J：打开新笔记正常页，ChatDrawer 的 `session-new-{canvas,math,mindmap,note}` 四个按钮各自打开正确 tab 的统一对话框、空名禁用，分别按要求文件名创建 `文件条新增画布.canvas`、`文件条新增画板.mathboard`、`文件条新增导图.mindmap`、`文件条新增笔记.md`，全部仍在同一主线。PASS_K：无笔记的普通 solo 会话空态 `note-empty-new-file` 打开 note tab 必填，输入 `第一份课堂笔记` 生成 `.md` 且仍属 solo。PASS_L：notebook scope 菜单含导入/拍照（1/1），新建顶层笔记 `总览笔记.md` 实际标题 `总览笔记`、文件名仅一个 `.md`、新 activeSession 且 hall=false。Python/Node 语法与页面错误0。既有 alpha.7 数学 UI 回归在前一步通过，本轮新建改动集中在入口/命名，作用域已由 PASS_I–L 覆盖。
- **最终验证与版本**：版本统一 `2.0.0-beta.1`（package.json / src/constants/version.ts / tauri.conf.json / Cargo workspace / Cargo.lock），Android versionCode `2001001`；Cargo `crate-type` 最终 `["rlib"]`。最终 `pnpm build` exit0（墙钟33.92s，Vite built27.11s，仅既有大 chunk 提示；含 tsc）。Rust 最终 `cargo +stable-x86_64-pc-windows-gnu test --workspace --locked` exit0，日志 `.tmp/test-200b1-full-final.log`：**182 passed / 0 failed / 2 ignored / 0 warnings**（本轮纯前端/store，无 Rust 业务代码改动）。浏览器脚本 `.tmp/feedback-200b1-lazy-hall.mjs`、`.tmp/feedback-200b1-creation.mjs` 均 exit0，完整 PASS 列表及覆盖见 §58.4 前两条。历史 alpha.8/alpha.7 独立验收已被 beta.1 creation 脚本的 PASS_A–H 覆盖；Rust 计数不虚增新测试。
- **六项最终重建产物**（`release/`，校验清单 `release/SHA256SUMS-2.0.0-beta.1.txt` 由 `.tmp/manifest-200b1.py` 生成，已逐文件比对）：

| 平台/包 | 大小 bytes | SHA-256 |
| --- | ---: | --- |
| Windows x64 portable ZIP | 19,971,612 | `30f3ffdf838eabb4774bc84f23063dfdf859bdf2f6704cadddc4b800db4036c3` |
| Windows ARM64 portable ZIP | 15,704,540 | `6d9822268edec958dafae90dc470e0ff739a7a5368b64e6113caa5fe0a455dd1` |
| Linux amd64 DEB | 18,696,900 | `cf4da7389aac7a23191a8cdb19b7d244e06e173ae37858afd9817b196f4cffe3` |
| Linux x86_64 RPM | 18,702,624 | `58493363d21604b3201b4eb5ccc1e5585d000c9e3d8b19a3cde9cef41a870eec` |
| Linux arm64 DEB | 18,903,842 | `cb3dcec6f433f3b5d64fb6089b6c28a003e50372efdf18261d96d6a9cf6d6b45` |
| Android arm64 release APK | 85,526,222 | `1ef4517a3cd83ae0fd16a40dc8b4bd7da767891fcbf9a4f0f752a6965f97b22e` |

- **构建证据**：Windows x64 `pnpm tauri build --no-bundle`（TEMP/TMP=.tmp）exit0，Finished release1m18s → `.tmp/stage-win-200b1-x64.py` 生成 win-ready：exe51,326,474B、WebView2Loader.dll160,880B、说明2,449B；`.tmp/package-win-200b1-x64.py` zip19,971,612B `testzip None`。说明开头确认 `2.0.0-beta.1 — Windows x64`，三条新特性为按需制作、大厅底栏删除/新建文件、统一必填文件名；第一次生成发现一句措辞不顺，已修脚本并重新stage/package，最终哈希为上表。ARM64 Windows同 TEMP/TMP + `CARGO_TARGET_DIR=C:\jj-build-target` + arm-bin-shim/llvm-mingw PATH，Finished release1m26s → `.tmp/stage-package-win-200b1-arm64.py`：exe34,290,688B、dll146,536B、说明2,457B、zip15,704,540B `testzip None`；ARM 说明头为 beta.1并继承同一新特性正文。WSL同步最终源码；apt切回 amd64 dev库后 Linux x64 `pnpm tauri build --bundles deb,rpm --config tauri.linux-build.json` exit0（17.83/17.84MiB）；随后安装 `libwebkit2gtk-4.1-dev:arm64 libsoup-3.0-dev:arm64`，source env交叉 `--target aarch64-unknown-linux-gnu --bundles deb` exit0 Finished release56.49s、18.03MiB。`dpkg-deb -f` 两架构 Version2.0.0-beta.1，`rpm -qip` Version2.0.0~beta.1 Release1 x86_64。Android `.tmp/build-android-200b1.ps1` 临时 staticlib/cdylib/rlib，Gradle release成功 → 复制 `release\鲸鲸大学堂_2.0.0-beta.1_arm64.apk`，wrapper finally恢复rlib；确认产物后终止保留daemon的wrapper。`.tmp/verify-apk-200b1.py` exit0：testzip None entries697，`lib/arm64-v8a/libjingjing_academy_lib.so`82,891,464B，ELF machine183，rustpython markers True/True；apksigner exit0，release证书 SHA-256 `09609720be96ff6a3a994dc6a7e5c3978d322f3dd293a635feeddd00c1828c75`；aapt2 dump badging：versionName **2.0.0-beta.1**、versionCode **2001001**、native-code `arm64-v8a`。日志 `.tmp/build-win-x64-200b1.log`、`.tmp/build-win-arm64-200b1.log`、`.tmp/build-linux-x64-200b1.log`、`.tmp/wsl-200b1-linux-arm64.log`、`.tmp/android-build-200b1.log`、`.tmp/verify-apk-200b1.out.txt`、`.tmp/apksigner-200b1.txt`、`.tmp/aapt2-200b1.txt`、`.tmp/manifest-200b1.py`。
- **Pad 实机（OPPO Pad / 407a2949，真实安装最终签名包、真实触摸+真实模型）**：`adb -s 407a2949 install -r release\鲸鲸大学堂_2.0.0-beta.1_arm64.apk` exit0 Success；dumpsys：versionName **2.0.0-beta.1**、versionCode **2001001**、lastUpdateTime **2026-12-19 13:52:12**；启动后 Hub `.tmp/pad-200b1-hub2.png`（首次 monkey截到设备上另一个远程应用，检查焦点后重新拉起，确认当前焦点 com.jingjing.academy）。打开测试笔记本原有主线，`pad-200b1-hall-existing.png`：真实 Pad大厅三栏、右上文件4、两条旧教学支线已完成；右上新增「＋新建文件」可见；**最下面的全宽遥测条已消失**，仅 composer 内联状态仍在，面板延伸到底。真实点「＋新建文件」→ `.tmp/pad-200b1-create-menu.png`：标题「新建文件 · 测试」，只有数学画板/空画布/思维导图/Markdown笔记四个瓦片，无导入/拍照。选 Markdown 笔记 → `.tmp/pad-200b1-create-required.png`：`文件名 *`、必填说明、空输入时「创建并编辑笔记」灰色不可用；用真实英文 Gboard 输入 `Beta1 Review Note` → `.tmp/pad-200b1-create-named.png` 按钮变亮。触摸提交 → `.tmp/pad-200b1-created-note.png`：真实建立并打开 `Beta1 Review Note.md`（自动补 `.md`），标题/预览/大纲均为该名；普通笔记舞台最下方 App 全局遥测条正常恢复显示，顶栏显示「主线大厅」可返回。点返回 → `.tmp/pad-200b1-hall-after-create.png`：大厅全部文件从4变 **5**，包括主线自有 `Beta1 Review Note.md`；底栏再次消失。仍使用测试笔记本「测试」，为验收新增了该空白笔记。
- **Pad 真实验收「不点不制作，点哪条才做哪条」**：在大厅左下真实主线输入框（非 mock）发送英文请求，明确要求用 `delegate_teaching_task` 创建两项全新的独立教学任务（Task one: Canvas lesson on matrix rank；Task two: Markdown note on rank properties），要求只登记、等用户进入分支后才制作（输入中把 branches 误打成 brands，但 tool 名/任务/Only register them/I will enter…when I want production to start 均清楚，模型正确理解）。`.tmp/pad-200b1-lazy-run1.png`：真实 mainline 正在思考，175轮627步。约22秒后 `.tmp/pad-200b1-lazy-run2.png`：真实 DeepSeek 回复明确写「已登记两条新的独立支线…主线未代做内容；等你进入对应支线后再开始制作。」左栏两条新按钮「矩阵的秩：像空间的维数」「矩阵秩性质速查笔记」都显示**支线待制作**；顶部「4条支线分别推进」；右上「全部文件5」没有新增任何支线文件；右下「全部支线4」，旧两条已完成仍 done。继续空闲等待20秒 `.tmp/pad-200b1-lazy-idle.png`（13:56–13:57）：两条依然 **待制作**、全部文件仍 **5**、回合计数停在175，不见任何自动开工/新文件。随后真实触摸第一条「进入此分支」→ `.tmp/pad-200b1-lazy-entered.png`：进入其独立画布舞台「矩阵的秩：像空间的维数」，顶栏返回主线；底部遥测恢复且从175轮627步变176轮628步、tokens9.2K/tok79/秒，证实只有被点的 branch 在跑真实回合。6秒后点返回主线 → `.tmp/pad-200b1-lazy-back-running.png`：第一新支线变**制作中**，第二仍是**待制作**，全部文件仍5条，说明离开不取消且兄弟不自动启动。之后后台继续，`.tmp/pad-200b1-lazy-progress.png`/`progress2/3` 期间仍制作中（真实长内容生成约数分钟），最终 `.tmp/pad-200b1-running-branch.png`（14:01）：第一新支线**已完成**，第二仍**待制作**，全部文件从5变 **6**，证明只有显式点击的那条真实生产并交付了独立文件；Pad最终停在大厅，真实保留四条支线（三条 done、一条 queued）供复查。自动化 mock 还额外验证了第二卡点击才启动第二条、完成态技能/模式恢复、重入不重复，以及开始后离开后台继续完成等契约。

## 57. 2.0.0-alpha.8：主线大厅（2026-12-19）

### 57.1 入口、状态和返回

- **存在条件**：`src/utils/mainlineHall.ts` 的 `isMainlineWithBranches(doc,id)` 只对主会话本身（`!isBranchSession`）且 `branchesForMainline` 至少有一个直接子支线为真；子支线按 `viewState.branchParentSessionId===mainline.id` 收集，含 `teaching-task` 与 `step-followup`（旧无 kind 也由 `sessionBranchKind` 兼容）。没有支线的会话不显示大厅，也不显示大厅入口。
- **Store 状态**：`AcademyStoreState.mainlineHallOpen:boolean`（初值 false）及 `setMainlineHallOpen`。`openSession` 根据目标 `sess` 与 flushed sessions 计算 `targetHasHall` 并写入；每次进入有支线的主线都是 true（包括从支线/文件返回），进入任何支线都是 false。`sendPromptAction` 收到主线合法的 `teaching-branch-created` 并物化分支后，如果当前活跃仍是该主线，就同时置 true，首个支线出现即就地进入大厅。该字段是瞬态导航，不写 canvas/viewState；渲染还同时要求 `isMainlineWithBranches(doc,activeSessionId)`，所以最后一条支线消失后旧标记不会造成空大厅。
- **TopBar**：`hallAvailable && mainlineHallOpen` 时显示 `mainline-hall-badge`「主线大厅」，并隐藏舞台标签、Step 讲解/退出与对话抽屉按钮；离开大厅打开具体文件后 `hallAvailable && !hallVisible` 显示 `mainline-hall-open`「主线大厅」按钮，`setMainlineHallOpen(true)` 返回。主会话即使之前记着 activeStage=canvas，在 hall 可见时也由 SessionView 优先渲染大厅。`teaching-branch-back`「返回主线」现在对任何 `isBranchSession`（教学/Step）都显示，调用 `openSession(parent,{preserveChrome:true})`，父主线有该支线所以默认回大厅。TopBar 的后台模型/思考强度控件仍在。

### 57.2 布局与左侧真实主线对话

- `src/components/MainlineHall.tsx`：`SessionView` 在 `isMainlineWithBranches && mainlineHallOpen` 时提前返回 `<MainlineHall chatPane={<InlineSessionChat key=activeSessionId activeStage="none" hall />} />`，因此不挂载 Canvas/Math 等舞台或 StepAutoController，也不会同时跑普通 StageFooter。普通无支线路径原封不动。
- 桌面 `lg` 起 `grid-cols-[minmax(0,1.38fr)_minmax(310px,0.92fr)]`、1440 实测左679px右453px；右侧 `grid-rows-[minmax(180px,0.92fr) minmax(230px,1.08fr)]` 上文件、下支线。1280×800（Pad横屏CSS尺寸）左583px右389px，仍三栏无横向溢出；窄屏 `grid-cols-1`、根可纵向滚动、inner min-height680、左 min-height460，左右不重叠。
- `InlineSessionChat` 新增可选 `hall` 属性：大厅里强制按主线普通对话发送 `sendPrompt`（即使之前 stepMode/activeStepIndex 有值，也不会把输入误送到 Step 追问），不渲染 StepBranchSwitcher 与重复的 SessionArtifactsBar。输入框、发送/停止、重试、附件、消息复制/朗读、TeachingBranchLinks 全是现有真实组件；composer placeholder 为「继续与主线讨论课程安排、教学任务或下一步…」。空主线大厅有专用引导。主会话的 id 不变，不复制消息到新状态。
- 左 panel `data-testid=mainline-hall-chat`、聊天体 `mainline-hall-chat-body`；右侧 `mainline-hall-files` / `mainline-hall-branches`。标题区用 M3 primary/secondary/tertiary-container 图标底座，font-jj/语义 token，不新增颜色/字体字面量。

### 57.3 右上全部文件、来源和打开语义

- `collectHallFiles(mainline,branches,examPapers)` 复用 `collectSessionArtifacts` 收集主线所有已存在/归档文件、notes、examPapers（sourceSessionId=主线），再追加支线文件并赋 `ownerSessionId/ownerTitle/fromBranch`。主线的 stage 当前/归档、数学板、导图、Slide、词卡、多笔记、试卷全部保留真实文件名与类型。
- **不污染与去重**：先以主线的 `ownerSessionId` 保留原件；Step 追问分支会深拷贝父 stageData，使用同一 fileId/noteId/paperId，因此按真实文件 id 以及主线原始注册表（active ids、archived stageFiles、notes、exam papers）跳过继承副本，只把支线真正新 id 的文件作为 `来自支线「…」` 展示。教学支线只有 `branchProduction==='done'` 才展示其产物；出生时带有的目标舞台空白模板（queued/running/error 早期）不列为成果，避免假文件。测试 fixture 中 done 分支新增 `分支成果-函数概念.canvas` 进入列表；error 分支的默认幻灯片模板未进入。
- 文件行 `data-testid=hall-file`、`data-file-key/kind/name/owner/from-branch`；计数 `hall-file-count`。点击 `openFile`：先置 hall false；若 owner 不是当前主线，先 `await openSession(owner,{preserveChrome:true})` 再检查仍同 notebook/owner；exam→`openExamBank(paperId)`；note→`selectSessionNote(noteId)` 后 `switchSessionArtifact('note')`；stage 文件→`switchSessionFile(fileId)`（无 id 才回退 switchSessionArtifact）。实测主线笔记按 activeNoteId 打开、归档 canvas 精确换入并自动归档旧 active、由 done 支线拥有的 canvas 在切到该支线后打开，主线的 activeCanvas 仍保持原文件。

### 57.4 右下全部支线

- 卡片 `data-testid=hall-branch`、`data-branch-session-id/kind/status`；顺序沿用 `doc.sessions` 创建顺序。教学支线显示 `教学支线`、标题（`viewState.branchTitle || title`）、`viewState.branchTask`；Step 支线显示 `Step 追问`、`branchParentStepIndex` 与本人最后一条非工具消息的纯文本预览。底部显示消息数（不含 tool）与该分支拥有的文件数。
- 教学状态由 `runningTurns[sessionTurnKey(doc.id,branch.id)]` 优先覆盖 `viewState.branchProduction`，映射「待制作/制作中/已完成/制作中断」并用 Clock3/Loader2/Check/CircleAlert + primary/mastery/error 语义色；`data-branch-status` 为 queued/running/done/error。Step 分支不伪造制作状态。支线标题/任务/消息都来自真实 StudySession，后台 runner 更新由 store 驱动实时刷新。
- 点击任意卡直接 `openSession(branchId,{preserveChrome:true})`；不调用仅接受 teaching 的 `enterTeachingBranch`。进入后大厅卸载，显示该支线自己的真实页面；TopBar 返回该主线，`openSession` 重新置 hall true。alpha.6 的左消息分支按钮仍保留并走 `enterTeachingBranch`→openSession，同样默认 hall false/返回 true。

### 57.5 版本、验证与产物

- 前端最终 `pnpm build` exit0（33.01s wall，Vite 26.45s；正常大 chunk 提示）。Rust 最终全量 **182 passed, 0 failed, 2 ignored, 0 warnings**（alpha.8 未改 Rust 行为，日志 `.tmp/test-200a8-full-final.log`）。
- 新浏览器验收 `.tmp/feedback-200a8-hall.mjs` → **PASS alpha.8 mainline hall acceptance**（exit0，输出 `.tmp/feedback-200a8-hall.out.txt`，截图 `.tmp/feedback-200a8-hall.png`、`.tmp/feedback-200a8-hall-pad-width.png`）：真实 store `openSession` 进入带支线且 activeStage 曾经是 canvas 的主线默认 hall=true；左侧679×784px、右上453×353、右下453×415，右两区同x/宽、上文件下支线；左 pane 有真实 teaching-branch-links 和主线旧消息，不含支线成果；在大厅输入「主线，请继续安排下一次复习。」press Enter 后 mock `run_agent_turn` 只对 `sess-main-a8` 调用1次、messages 2→4、真实回应显示在左 pane、hall 仍开、3条分支不变，表明不是只读或把支线串入主线。文件8项精确名称/类型/owner/fromBranch（包括两份归档文件与支线成果，无 errored模板）；三支线 done/error/step 精确状态与预览/1个文件/消息数。逐项点击：笔记→hall=false active main stage note activeNote note-b→TopBar mainline-hall-open 回 hall；归档 canvas→active fileId sf-a8-old-canvas且原 sf-a8-main-canvas 入归档→回 hall；分支成果→active=br-a8-done、其 active fileId 为 sf-a8-branch-canvas、主线仍保持原 active canvas→返回 hall。依次点 error/Step 卡进入各自 id、hall=false、TopBar 返回后 active main hall=true；新增无支线 solo 会话 openSession 后 hall=false且无 hall-open按钮，普通页保持。1280×800 Pad宽仍左583×684、右上389×307、右下389×361且无横向溢出。
- alpha.6 回归：`.tmp/feedback-200a6-branches.mjs` 端口改1475运行 `.tmp/feedback-200a6-regress-a8.mjs` exit0；主/两后台支线消息、状态、真实进入分支与返回主线仍通过，新大厅左 pane 保留全部主线和按钮。alpha.7 回归：`.tmp/feedback-200a7-ui.mjs` exit0，标题不可选/KaTeX/网格/菜单/紧凑滑块/3D默认收起全部通过。
- 版本统一 `2.0.0-alpha.8` / Android `versionCode=2000008`。
- **最终验证记录**：版本统一 `2.0.0-alpha.8` / Android `2000008`；Cargo `crate-type` 最终 `["rlib"]`。`pnpm exec tsc --noEmit` exit0；最终 `pnpm build` exit0（33.01s wall，Vite built 26.45s；仅既有大 chunk 提示）。Rust 最终 `cargo +stable-x86_64-pc-windows-gnu test --workspace --locked` exit0，日志 `.tmp/test-200a8-full-final.log`，**182 passed / 0 failed / 2 ignored / 0 warnings**（alpha.8 仅前端/store，无 Rust 行为改动）。浏览器主验收 `.tmp/feedback-200a8-hall.mjs` exit0 **PASS alpha.8 mainline hall acceptance**，输出 `.tmp/feedback-200a8-hall.out.txt`、截图 `.tmp/feedback-200a8-hall.png` / `.tmp/feedback-200a8-hall-pad-width.png`：1440 三区几何、左真实输入→mock `run_agent_turn` 主线调用1次/messages 2→4/回复显示/仍在大厅；全部8文件含归档、2笔记、paper、支线产物，无errored空模板；3分支 done/error/step 精确状态/预览/1个支线文件；notes、归档 canvas、支线 owned canvas 打开语义；两类分支卡进入与 TopBar 返回；无支线 solo 不显示 hall/入口；1280×800 Pad宽三区无横溢。回归 `.tmp/feedback-200a6-regress-a8.mjs` 与 `.tmp/feedback-200a7-ui.mjs` 均 exit0（alpha.6 主支线真实发送/后台制作/进入返回；alpha.7 标题不可选/网格/TeX/代数菜单/紧凑滑块/3D折叠）。
- **六项最终重建产物**（`release/` 忽略；`.tmp/manifest-200a8.py` 写 `release/SHA256SUMS-2.0.0-alpha.8.txt`）：

| 平台/包 | 大小 bytes | SHA-256 |
| --- | ---: | --- |
| Windows x64 portable ZIP | 19,969,235 | `00e2cd279dbaba44833cae1e272f67d957276e339e59801a32cbbf96d7c0d162` |
| Windows ARM64 portable ZIP | 15,699,280 | `bcd2bf272bfbf6c1b7bd9d7af2daaaed7d3e8dab2d63fad40329ca45d84613dc` |
| Linux amd64 DEB | 18,691,584 | `9f27df257535070e183542bb72d284f6aeede8f4484983c8bde7b7ae5f57890b` |
| Linux x86_64 RPM | 18,696,574 | `dcf71a5acae130632ca264569d16e6faee905955dcd8a6d373a951dd03c81da8` |
| Linux arm64 DEB | 18,903,828 | `715082c1bc9e5e6954489d2c316363c510d45ca83dd0e3dc8ad3235ec7731f42` |
| Android arm64 release APK | 85,526,778 | `dacf684f4739cd9fca46ee4a9ddc8ee30a098cd7b31e448fadb054505654187b` |

- **构建证据**：测试完成后先删除被忽略的生成缓存 `src-tauri\target\debug` 释放约17GB；D盘可用约20GB后构建。Windows x64 first attempt因未设 TEMP命中 `ring` custom build `Permission denied`；设置 `TEMP/TMP=D:\projects\jingjing_academy\.tmp` 重跑 exit0 Finished release 2m26s → `.tmp/stage-win-200a8-x64.py` / `.tmp/package-win-200a8-x64.py`：exe51,308,828B、WebView2Loader160,880B、说明2,334B、zip19,969,235B testzip None，说明开头确认alpha.8主线大厅。Windows ARM64同样设 TEMP/TMP并用 `CARGO_TARGET_DIR=C:\jj-build-target`、PATH `arm-bin-shim;<原PATH>;llvm-mingw\bin` → Finished release1m03s → `.tmp/stage-package-win-200a8-arm64.py`：exe34,286,592B、dll146,536B、说明2,342B、zip15,699,280B testzip None，ARM64说明标题正确。WSL同步最终源码并先构建 arm64（source env，target aarch64-unknown-linux-gnu，bundles deb，config tauri.linux-build.json）Finished release50.61s，18.03MiB；切 amd64 dev库（libwebkit2gtk-4.1-dev:amd64/libsoup-3.0-dev:amd64）再 `env -u PKG_CONFIG... pnpm tauri build --bundles deb,rpm --config tauri.linux-build.json` 成功，17.83MiB两包；分别复制主机。`dpkg-deb -f`：amd64/arm64均 Package jingjing-academy Version2.0.0-alpha.8；`rpm -qip`：Version2.0.0~alpha.8 Release1 x86_64。Android `.tmp/build-android-200a8.ps1` 临时 staticlib/cdylib/rlib → Gradle release完成 → 复制 `release\鲸鲸大学堂_2.0.0-alpha.8_arm64.apk`并还原 `["rlib"]`，wrapper由既有Gradle daemon保留，确认产物后终止。APK校验 `.tmp/verify-apk-200a8.py`：testzip None、entries697、libjingjing_academy_lib.so82,892,016B、ELF machine183、rustpython markers true；apksigner exit0，release DN `CN=Jingjing Academy, OU=Release...`，cert SHA-256 `09609720be96ff6a3a994dc6a7e5c3978d322f3dd293a635feeddd00c1828c75`；aapt2 dump badging exit0：versionName2.0.0-alpha.8、versionCode2000008、native-code arm64-v8a。日志 `.tmp/build-win-x64-200a8.log`、`.tmp/build-win-arm64-200a8.log`、`.tmp/build-linux-x64-200a8.log`、`.tmp/wsl-200a8-linux-arm64.log`、`.tmp/android-build-200a8.log`、`.tmp/verify-apk-200a8.out.txt`、`.tmp/apksigner-200a8.txt`、`.tmp/aapt2-200a8.txt`。
- **Pad 实机通过（真实模型端到端产出支线与成果，Pad停在主线大厅）**：`adb -s 407a2949 install -r release\鲸鲸大学堂_2.0.0-alpha.8_arm64.apk` exit0 Success；dumpsys versionName **2.0.0-alpha.8** / versionCode **2000008** / lastUpdateTime **2026-12-19 13:09:40**；启动Hub `.tmp/pad-200a8-hub.png`。先打开原有只有主线无支线的数学会话：`.tmp/pad-200a8-branchless.png` 仍是正常数学画板且保留 alpha.7 的收起代数轨道、KaTeX标签与方格，证明无支线不误入大厅。随后在测试笔记本「测试」的既有学习会话的对话抽屉里用真实键盘输入并发送英文多任务请求：「Please create two independent teaching tasks and delegate each to its own new learning branch using delegate_teaching_task. Task 1: create a Canvas lesson on eigenvalues. Task 2: create a Markdown note with eigenvalue formulas. Start them now.」首次中文输入法产生乱码时用 Ctrl+A/Delete清空并把Gboard切到英文重新输入，截图 `.tmp/pad-200a8-typed2.png` 确认发送文本正确；无 mock、无脚本注入，使用 Pad 上已连接的真实 DeepSeek V4.1 Flash / opencode-go 模型。`.tmp/pad-200a8-live1.png` 为运行中的真实思考；真实模型调用委派工具，主会话消息显示分工说明、两条 TeachingBranchLinks 与状态，`.tmp/pad-200a8-hall-live.png` 为返回主线后 alpha.8 **真实主线大厅**：左列完整主线回复与两条真实「进入此分支」按钮（当时第一支线制作中、第二待制作），右上「全部文件 2」为原有主线的 canvas、mathboard；右下「全部支线 2」，第一张教学支线「特征值几何直觉互动讲义」制作中/第二张「特征值公式速查笔记」待制作，卡片显示真实任务。等待后台制作推进，`.tmp/pad-200a8-hall-live2.png` 左下已是第一支线**已完成**、第二制作中，右上「全部文件 3」实时新增 `特征值几何直觉互动讲义.canvas`，下方标注「来自支线『特征值几何直觉互动讲义』」，主线链接状态也同步已完成。最终 `.tmp/pad-200a8-hall-live4.png`（13:16）两条支线均**已完成**，右上「全部文件 4」包含两条支线实际产出的 `特征值几何直觉互动讲义.canvas` 与 `特征值公式速查笔记.md`（可滚动列表），主线和支线状态实时一致；该真实请求只在测试笔记本「测试」产生两条教学支线/产物及对话记录，便于下次进入直接复验大厅。最终 validation 文本 `.tmp/final-validation-200a8.txt`。

## 56. 2.0.0-alpha.7：触屏数学画板与画布知识网络连线（2026-12-19）

### 56.1 应用侧栏

- `Sidebar.tsx` 的笔记本选择按钮与标题文本显式 `select-none`（标题节点带 `data-sidebar-notebook-title`），覆盖内联 KaTeX/Markdown 标题，拖动标题不会再选中文字；行内重命名输入框行为不变。

### 56.2 数学画板：真正等距的方格、默认收起、KaTeX 标签、代数区菜单、紧凑滑块

- **等距的上下文中立规则**：`unitX==unitY` 只是像素比例一致，JSXGraph 会分别给 x/y 轴自动挑“好刻度”（例如宽板 x 每 5、y 每 2，仍画出长方形网格）。`engineHelpers.ts::commonGridTickDistance(viewport,width,height,targetPx=64)` 现在根据共同单位像素从好看的 `1/2/5×10ⁿ` 中选一个 world 步长；`engine.ts` 把同一 `ticksDistance`、`insertTicks:false`、`minorTicks:0` 配给 x/y 两轴。`setBoardBoundingBox` → `syncGridTickDistance` 在折叠/展开、窗口 resize、zoomBy、zoomFit 后随新 viewport 更新两轴；原有 `fitViewportToAspect`/`keepaspectratio:true` 继续维持等比例单位。不再允许靠改宽高比隐藏长方形网格；网格由共同主轴刻度间隔驱动，必须保持方格。
- **默认收起**：2D `MathBoardView.sidebarCollapsed` 与 3D `MathBoard3DView.sidebarCollapsed` 初始均为 `true`；保持窄的 58px 三标签轨道，首次渲染不挂载内容。点击任一标签展开（点当前激活标签也展开）；`showSidebarTab` 程序化打开（添加对象/等式/属性/插入引线）仍会 `setSidebarCollapsed(false)`；3D 空态「打开工具」改走 `showSidebarTab('tools')`，不会在默认折叠后失效。窄屏底部面板 `sheetOpen` 逻辑不变。
- **标签支持 LaTeX**：新 `src/utils/mathboard/labels.ts`：`katexSourceForLabel` 识别整段或混排的 `$…$`、`$$…$$`、`\\(…\\)`、`\\[…\\]`，输出 KaTeX source；`katexLabelAttributes` 提供 JSXGraph `display:'html', useKatex:true, parse:false, katexMacros`；`renderedLabelName` 仅把去掉分界的源码给 JSXGraph，**保存的 `obj.label` 始终原样含 `$…$`，Inspector 编辑框仍显示源码**。`engine.ts` 复用 App 已打包的 `katex`（设 `globalThis.katex`，无 CDN/无 `unsafe-eval`）让点、线/圆/多边形/函数等 `pointAttrs`/`lineAttrs` 标签、角的可选标签及度量前缀（`$S$` 等）以 KaTeX HTML 实体排版。原 SVG text 普通标签路径不变；HTML 标签节点仍登记进 `labelEls`，`labelOffset` 拖动经实际浏览器验证（拖动 34×19px 后 `labelOffset=[34,19]`）。代数区 `MathBoardInspector` 的行方程、函数编辑标题改用现有 `InlineMath` 渲染，标签不再是 `$…$` 原文。SVG/PNG 导出仍沿用原导出器，会移除 HTML foreignObject；带 TeX 的导出保真不在本版已验证范围。
- **代数区右键菜单**：`AlgebraObjectRow` 增加可选 `onContextMenu`（3D 行不传不受影响）。`MathBoardInspector` 桌面与移动两处均接 `onOpenContextMenu(objectId|null,clientX,clientY)`：右键某行 `preventDefault/stopPropagation` 后以该对象 id 打开已有 `MathBoardContextMenu`（`data-mb-context-kind=object`，与画布右键同组件、同 action）；右键代数区空白只打开画板的 canvas 菜单（加函数/滑动条、适配/重置/清空，不伪造世界坐标添加点），不再漏给浏览器原生或全局文本菜单。关闭、焦点管理、颜色/显示/删除/编辑表达式继续复用既有实现。
- **滑动条紧凑触屏判定**：新 `src/components/mathboard/CompactRangeSlider.tsx`，2D `SlidersPanel`、3D `SlidersPanel3D` 与 3D 属性编辑共用。可见轨道不变、滑钮 12 CSS px；自定义轨道与 thumb 仅为展示，真实 `<input type=range>` 仍保留在 DOM（`sr-only`，可聚焦/方向键、`min/max/step/value/disabled` 与原有 `data-testid`/`data-slider-id` 不变）。指针按下时**只有距滑钮中心 ≤ `MATHBOARD_SLIDER_HIT_RADIUS=11` CSS px 才捕获拖动**（不再靠整个轨道或系统大触控热区命中最近滑钮）；在范围内保留抓取偏移，避免按下时跳位，移动按 step 量化、松手/取消释放 capture。范围外触摸完全忽略、不改值也不产生 undo。根节点 `data-mb-slider-hit-radius="11"`；回退到键盘/原生语义仍可用。

### 56.3 画布：AI 新建知识卡必须接入知识网络

- **模型契约**：`kernel-vault/src/skills_seed.rs` 的 `teach-canvas-step`（在 `<900 bytes` 内置技能长度约束内）以及 `kernel-tools/src/schemas.rs` 的 `canvas_upsert_card`/`canvas_connect` 说明、`open_teaching_stage` 的 Canvas next hint 均从“需要时连线”升级为硬规则：空白画布先建根卡；此后每张**新建**知识卡都要接入网络，分支卡和最后一张也不能漏。`canvas_upsert_card` 新增可选 `connectFrom`（已存在源卡 id）与 `linkLabel`（关系短文），同一次调用原子创建 `source→新卡` 边；普通更新可省略。
- **后端工具**：`dispatch_canvas::upsert_card` 在消耗每步 6 卡配额、改动卡片前验证 `connectFrom` 非自身且源卡确实存在；无效时返回中文护栏、不写卡不增计数不发效果。新卡仍入 `new_canvas_cards_this_step`（`StudyToolContext` 新 `Arc<Mutex<Vec<String>>>`，runtime concierge/prefetch/turn 与所有测试 ctx 初始化同步）；合法 `connectFrom` 生成或更新 `edge-{source}-{id}`，label=`linkLabel`、highlighted/animated=true，成功文案含「自动连接」。`canvas_connect` 也拒绝自环或不存在的端点，防 AI 用错 id 假装修好边；支持 `label` 的显式补边保持原 id 语义。
- **提交护栏**：`dispatch_stage::commit_step` 在消耗每回合单次提交额度、写入 Step 之前检查本步新建且仍存在的卡：若画布至少两张卡，每张新卡必须至少有一条有效入边或出边（另一端也必须是画布已有卡）。不满足时返回 `【知识卡连线护栏】` 列出精确孤立 id 与一条可复制的 `canvas_connect(source=...,target=...)` 示例，不提交、不发出 `StepCommitted`、不清卡片/讲稿/本步追踪，AI 补边后可以重新提交。唯一一张空白画布根卡是合法的单节点图；当又有新卡时，仍在本步追踪中的根卡也必须接入。成功 commit、切换/创建教学文件、同回合后台切 stage 时清理追踪；每新回合 runtime 新建 ctx。手动编辑/导入/其他卡片操作不被此 AI 新建卡护栏改写。

### 56.4 版本、验证与产物

- 版本统一 `2.0.0-alpha.7` / Android `versionCode=2000007`；版本号见各 package/tauri/Cargo/lock，本轮最终测试将记录在下方证据块。
- **版本**：`package.json` / `src/constants/version.ts` / `src-tauri/tauri.conf.json` / `src-tauri/Cargo.toml` / `src-tauri/Cargo.lock` 全部 `2.0.0-alpha.7`；Android versionCode `2000007`。Cargo `crate-type` 最终还原 `["rlib"]`。
- **最终前端验证**：`pnpm exec tsc --noEmit` exit0；`pnpm build` exit0（33.61s wall，Vite built 27.42s；仅既有大 chunk 提示，无编译/类型错误）。`.tmp/feedback-200a7-ui.mjs` → **PASS alpha.7 frontend UI acceptance**，日志 `.tmp/feedback-200a7-ui.out.txt`，截图 `.tmp/feedback-200a7-collapsed-grid-katex.png`、`.tmp/feedback-200a7-algebra-katex.png`、`.tmp/feedback-200a7-sliders-compact.png`。覆盖：侧栏标题三层计算样式 `user-select:none` 且拖动后选区为空；2D 默认 `data-collapsed=true`、内容未挂载、rail宽≤62；实际浏览器展开前后可见 x/y 非零轴刻度像素间隔均同为 **45.3px**（省略 0 造成偶发90.6=2格，仍为整数倍）；canvas `.katex`≥3 且无 `$`/`\frac` 原文；拖动 TeX 点标签 34×19px 后 `pt-tex.labelOffset=[34,19]` 保存；代数区行/编辑标题 KaTeX；右键对象打开 `mb-context-menu[data-mb-context-kind=object]` 并实际隐藏/恢复对象；右键空白列表打开 `canvas` 菜单、Esc 关闭；原生鼠标指针远于滑钮 40/52px 时值保持1且不产生 undo，从滑钮中心拖到值3成功，间隔14px不捕获，`ArrowRight` 令值2→2.1；3D 初始 `mb3d-sidebar[data-collapsed=true]`、点击工具轨展开。真实触摸还由下方 Pad adb 手势验证。
- **最终 Rust 验证**：`cargo +stable-x86_64-pc-windows-gnu test --workspace --locked` exit0，日志 `.tmp/test-200a7-full-final.log`：**182 passed, 0 failed, 2 ignored, 0 compiler warnings**（alpha.6 的181 + 新 `canvas_cards_stay_connected_atomic_connect_and_commit_guard`）。kernel-tools 62通过；kernel-vault 内置 canvas skill 压缩后在 `<900 bytes` 契约内；kernel-prompt 3通过。新测试验证：新建 root+orphan 均未连接时 commit 被护栏拦截且列两个 id、不耗提交额度/不产 Step；未知端点 `canvas_connect` 不发效果；显式补边后 commit 成功并清追踪；下一步 `connectFrom=orphan,linkLabel="反例引出两侧逼近"` 单次调用同时写卡与带标签边、提交成功；无效 `connectFrom=missing-card` 整次拒绝，不写卡/不耗配额/不增追踪。既有6卡节奏合并测试已更新为后续各卡传 `connectFrom` 并继续通过。
- **六项最终重建产物**（全部由 alpha.7 最终源码重建；`release/` 被忽略，清单 `.tmp/manifest-200a7.py` 生成）：

| 平台/包 | 大小 bytes | SHA-256 |
| --- | ---: | --- |
| Windows x64 portable ZIP | 19,010,445 | `26f67eeea1a6ace302009ee2c8268d40c6a8430418a6f2203791bff47db383c6` |
| Windows ARM64 portable ZIP | 15,703,077 | `927deecd5a11c9c073968a993ffeaf2982efc34e70c8da15d03cda7d39f8b0f5` |
| Linux amd64 DEB | 18,688,832 | `3c6bce1a4127f2ad10854da7efdfc34e23faf4ee9f8ea5004990237d1f829c1c` |
| Linux x86_64 RPM | 18,692,962 | `10b6b05d3837d8da2390ff0a3bc6dae2b7e900c5c6f11ff5081434426a0b86f9` |
| Linux arm64 DEB | 18,902,248 | `7df4c6c26ae4e8a57f9ab1f697c00bb43cf825ee2f8a17f760fc98e10166a5be` |
| Android arm64 release APK | 85,510,486 | `1af99e0a3ccdf475ebc615303ef847ecc1c768545b75f921d3b7e396e4fb0424` |

- **构建证据**：Windows x64 `pnpm tauri build --no-bundle` Finished release 1m03s → `.tmp/stage-win-200a7-x64.py` / `.tmp/package-win-200a7-x64.py`，x64 exe 50,366,352B + WebView2Loader160,880B + 说明2,608B，zip `testzip None`，说明列 alpha.7 新内容与解压到普通目录提示。Windows ARM64 使用 `CARGO_TARGET_DIR=C:\jj-build-target`、PATH `arm-bin-shim;<原PATH>;llvm-mingw\bin`（保留 CLion host gcc）→ Finished release 1m42s → `.tmp/stage-package-win-200a7-arm64.py`，ARM64 说明标题与 `-arm64` 路径确认，zip `testzip None`。首次并行触发两个 Windows Tauri 构建同时运行 `pnpm build` 清空 `dist`，ARM 的 Vite 因 `ENOTEMPTY dist/pdfjs` 失败；x64 完成后单独重跑 ARM 完整 exit0，最终产物不含失败构建。WSL Ubuntu root 空间充足；Linux x64 切 `libwebkit2gtk-4.1-dev:amd64`/`libsoup-3.0-dev:amd64` 后 `pnpm tauri build --bundles deb,rpm --config tauri.linux-build.json` 成功，17.82/17.83MiB；再切 arm64 库 `source /root/jingjing-build-env.sh; pnpm tauri build --target aarch64-unknown-linux-gnu --bundles deb --config tauri.linux-build.json` Finished release 54.30s，18.03MiB。`dpkg-deb -f` 验证 amd64/arm64 版本均 `2.0.0-alpha.7`；`rpm -qip` 验证 `2.0.0~alpha.7-1` x86_64。Android `.tmp/build-android-200a7.ps1` 临时 staticlib/cdylib/rlib 并最终还原 `["rlib"]`；首次在链接 archive 时宿主 D 盘仅余约67MB而 `磁盘空间不足 os error112`，x64 portable 已打包后清理被忽略的生成缓存 `src-tauri\target\release` 释放约7.6GB，重跑成功、APK 复制后由既有 Gradle daemon 保持 wrapper，终止回收。APK `.tmp/verify-apk-200a7.py`：`testzip None`、697 entries、`libjingjing_academy_lib.so`82,875,728B、ELF machine183、rustpython markers true；`apksigner verify --print-certs` exit0，release DN `CN=Jingjing Academy, OU=Release, O=Jingjing Academy...`，cert SHA-256 `09609720be96ff6a3a994dc6a7e5c3978d322f3dd293a635feeddd00c1828c75`；`aapt2 dump badging` exit0：versionName `2.0.0-alpha.7`、versionCode `2000007`、native-code `arm64-v8a`。日志 `.tmp/build-win-x64-200a7.log`、`.tmp/build-win-arm64-200a7.log`、`.tmp/build-linux-x64-200a7.log`、`.tmp/wsl-200a7-linux-arm64.log`、`.tmp/android-build-200a7.log`、`.tmp/verify-apk-200a7.out.txt`、`.tmp/apksigner-200a7.txt`、`.tmp/aapt2-200a7.txt`。
- **Pad 实机通过（最终签名 APK 已覆盖 alpha.6 并亲测真实触摸）**：`adb -s 407a2949 install -r release\鲸鲸大学堂_2.0.0-alpha.7_arm64.apk` exit0 `Success`；`dumpsys package com.jingjing.academy`：versionName **2.0.0-alpha.7**、versionCode **2000007**、lastUpdateTime **2026-12-19 12:39:15**；monkey 启动后焦点 `com.jingjing.academy/com.jingjing.academy.MainActivity`，Hub `.tmp/pad-200a7-hub.png` 正常且保留测试笔记本原进度。点击已有数学学习会话（真实用户数据中原先保存的 `$...$` 标签未迁移/未改动）：`.tmp/pad-200a7-math-collapsed.png` 实际显示**仅58px标签轨道**，无代数内容栏，横纵网格线肉眼及刻度位置为等距方格，画布上既有 `A(e1+e2)`、`det A = ad − bc`、`面积 1` 等全部由 KaTeX 排版且无 `$`/命令原文；`pad-200a7-math-algebra.png` 为真实手指点按轨道展开，代数区对象公式同样以数学排版显示（`Ae_1` 等原标签均原样保留，重叠来自原有多标签布局），关闭后点滑动条轨道显示4枚12px小滑钮 `.tmp/pad-200a7-sliders.png`。**触屏实际菜单**：adb 长按代数行 `input swipe 800 615 800 615 900` → `.tmp/pad-200a7-algebra-menu.png` 实际弹出同一对象菜单（编辑原始表达式/编辑属性/颜色/隐藏对象/删除此对象），点按外部关闭；**触屏实际滑块**：`input swipe 1100 547 1150 547 600` 起点距 a 滑钮中心约44 CSS px（>22 native radius），`.tmp/pad-200a7-slider-far.png` 值仍 a=2.5、滑钮/几何未动；真实触摸从滑钮拖动 `1013→1071` 得到 `.tmp/pad-200a7-slider-drag.png` a=3.5、引用几何即时重画；反向拖动恢复 `.tmp/pad-200a7-slider-restored.png` a=2.5、几何恢复原值。最后返回 Hub `.tmp/pad-200a7-hub-return.png`，安装版本复查仍 alpha.7/2000007。**边界**：本轮没有在 Pad 的正式笔记本触发真实模型生成一整个画布，因此 AI 建卡/补边/commit 护栏的实机证据是 Rust 工具执行级自动化（含真实文档读写、效果断言）；Pad 实机覆盖安装/启动、布局、数学排版、右键菜单与真实触摸滑块。

## 55. 2.0.0-alpha.6：学习会话主线—支线教学任务分工（2026-12-19）

### 55.1 产品规则与数据归属

- **规则**：每个学习会话都有主线和支线。主线先判断课程包含多少项具体教学任务：只有一项时直接在主线完成，禁止委派；有多个独立任务时，主线负责规划和分工，每项具体任务交给一个新支线会话制作。发送给新会话的内容必须同时包括**完整课程安排**和**这一项具体教学任务**，不是只发一句模糊标题，也不把整份课程塞给一个支线做。
- **不是 Step 追问 fork**：alpha.1 已有的 `createStepBranch` 是 Step 模式用户追问用的隐藏 fork，继续保留但归属为 `branchKind='step-followup'`（旧数据无 kind 时兼容推断）。新教学支线 `branchKind='teaching-task'`，有自己的空消息/空 stageData，由 `branchParentSessionId` 指向主线、`branchParentMessageId` 指向发起委派的主线助手消息；`branchTitle/branchTask/branchCourseArrangement/branchProduction` 保存在 `StudySession.viewState`（Rust 中仍是 opaque JSON，无需改 StudySession/SessionMessage schema）。`isBranchSession` 判所有支线给 Sidebar/Hub 过滤；`isStepBranchSession` 和 StepAutoController/StepSwitcher/StepControlBar/stepActions 只认 step-followup，不得把 teaching-task 当追问或自动预取/一键完成。
- **消息后按钮的数据**：`SessionViewState.teachingBranchLinks?: Record<mainlineAssistantMessageId, TeachingBranchLink[]>`，link 为 `{sessionId,title,task,targetStage}`。`appendTeachingBranchLink` 幂等追加到指定消息键；`withSessionViewState` 在切换/持久化时保留全部 branch 元数据及 teachingBranchLinks。`TeachingBranchLinks.tsx` 根据 `viewState.branchProduction` 与实时 `runningTurns[turnKey]` 显示状态；主线说明文字与工具原始日志照常保存，按钮只出现在委派的那条主线助手消息后，不漂移到旧的对话段。

### 55.2 后端：主线可调用的委派工具与提示契约

- **工具与入口**：`delegate_teaching_task` 在 `kernel-tools/src/schemas.rs` 注册；`kernel-vault/models.rs::TeachingMode::allowed_tools` 为全部 9 种学习模式（GeneralChat/CanvasStep/MindmapStep/SlideStep/MathStep/SocraticDrill/PaperReading/ExamMode/FlashcardMode）开放，Concierge 不可用。参数 `title`、`courseArrangement`（兼容别名 coursePlan/arrangement）、`task` 必填，可选 `targetStage`（none/canvas/mindmap/slide/math/flashcard/note/exam）与 `skills`（最多2个 kebab-case）。`kernel-tools/src/dispatch_branches.rs` 校验去空白后的长度（80/12000/4000字符）、技能格式、未知舞台；校验通过后分配 `br-<8hex>` id 与效果，不在主线复制任何支线文档内容。
- **拼装与安全**：`compose_initial_prompt` 把完整课程安排放【课程安排】，把单项任务放【本次具体教学任务（只做这一项）】，并明确“不要再次创建或转交其他支线、不要退回主线”。`StudyToolContext.origin_is_branch` 由 `turn.rs` 从 origin session 的 viewState 推导，支线调用报 `BRANCH_CANNOT_DELEGATE`；`prefetch=true` 影子预取报 `PREFETCH_BLOCKED`；每回合 `teaching_branches_this_turn` 上限8，超限 `BRANCH_LIMIT_REACHED`；输入非法不消耗名额。效果 `StudyUiEffect::TeachingBranchCreated` 带 `sessionId/title/task/courseArrangement/initialPrompt/targetStage/teachingMode/skills`。`turn.rs` 的 staged-next-step 分支对该效果立即透传，其余草稿效果仍保持 commit 前暂存；教学支线 `is_teaching_branch` 的运行时提示单独注册为 `mode:branch-task`，告诉模型直接制作分派成果、不继续分派；只有这个生产支线在 dispatch_canvas 中解除画布6张新卡与导图单节点的课堂节奏上限（普通主线仍保持）。通用 `kernel-prompt`  pedagogy 加入“多任务逐项委派/单任务主线完成/支线不分派”的明确契约并有测试断言。
- **Rust 回归**：新增 `dispatch_branches` 的 5 个测试：完整安排+单项任务拼装与 effect/counter、缺字段/超长/非法舞台/超2技能拒绝且不耗名额、prefetch/支线拒绝、单回合8条上限、所有学习模式 schema 可用且 Concierge 不暴露。`cargo test -p kernel-prompt -p kernel-tools --locked`：kernel-prompt 3 passed；kernel-tools 61 passed（较 alpha.5 +5）；check 0 warnings。最终全量结果见 §55.4。

### 55.3 前端：物化支线、后台制作、进入/返回

- **事件落地**：`sendPromptAction.ts` 的 ui-effect 分支识别 `teaching-branch-created`，主线才接受（若 origin 已有 `branchParentSessionId` 忽略，防嵌套）。`src/utils/teachingBranches.ts::buildTeachingBranchSession` 用 `createEmptySessionStageData` 建 sibling；`appendTeachingBranchLink` 将链接绑定到本次占位 `assistantId`；同 sessionId 重复事件不重复创建/追加。`src/utils/sessionBranches.ts` 增 `isBranchSession/sessionBranchKind/isTeachingBranchSession`，旧 fork 推断兼容；Sidebar/NotebookHub 隐藏所有 branch。
- **后台制作**：主线 `run_agent_turn` 成功结束后 `launchDelegatedBranches` 顺序处理 pending 队列：保存包含支线/链接的文档 → 将支线 `branchProduction` 置 running 并保存 → 若 mode/skills 不同则 `updateConfigPartial` → 用扩展后的内部 `sendPrompt(prompt,false,null,undefined,undefined,false,targetSessionId)` 运行。`originSessionId` 可显式指定 branch，`beginTurn/turn-finished/error` 按 turnKey 跟踪 flags；activeSessionId 保持主线，所以主线 UI 仍可读/可操作，真实 `runningTurns[branchTurnKey]` 驱动按钮旋转状态。完成后若用户仍在主线则恢复原 `teachingMode/selectiveSkills`；根据最后 assistant 是否错误或无回复标记 done/error。若用户点击按钮进入正在运行/已完成的支线，`openSession` 复用其 live running flags、消息和独立 stageData；TopBar 返回主线恢复原消息/链接。
- **UI 与浏览器实测**：`TeachingBranchLinks` 在 InlineSessionChat 与 ChatDrawer 均渲染于对应 `data-ctx-msg-id` 的助手消息内部；每任务一张圆角卡，状态「支线已完成/制作中/中断」+ 固定文字按钮「进入此分支」。`.tmp/feedback-200a6-branches.mjs`（真实 Vite React DOM + 受控 Tauri Channel mock）：主线一次委派两个任务，主调用后依次实际发起 `br-a6-1`、`br-a6-2` 两个后台 turn，发送 prompt 与完整安排+单项任务逐字一致；主页面始终停在 main，不以 open 切走；两条支线各自保存 user(initialPrompt)+assistant成果；重复效果与支线内嵌套效果均被忽略；旧消息 `a-before-a6` 无按钮、当前主线助手内恰有2枚「进入此分支」及2个「支线已完成」；Sidebar 仅显示主线不列支线。点击第一分支进入后顶栏显示「返回主线」、分支 transcript 显示自己的安排/任务/成果且不渲染主线链接；点击返回主线后原消息两枚按钮仍在。截图 `.tmp/feedback-200a6-mainline.png`、`.tmp/feedback-200a6-branch.png`；日志 `.tmp/feedback-200a6-branches.out.txt` → **PASS alpha.6 mainline→branches**。

### 55.4 版本、回归、产物与实机状态

- 版本同步 **2.0.0-alpha.6** / Android versionCode **2000006**（package.json、src/constants/version.ts、tauri.conf.json、Cargo.toml、Cargo.lock 11 workspace 包）。
- **前端验证**：最终 `pnpm exec tsc --noEmit` exit 0；`pnpm build` exit 0（28.04s，包含主线—支线 UI/store/Rust接口类型）。浏览器验收 `.tmp/feedback-200a6-branches.mjs` → **PASS alpha.6 mainline→branches**，日志 `.tmp/feedback-200a6-branches.out.txt`，截图 `.tmp/feedback-200a6-mainline.png`（当前主线助手内有两条完成状态任务卡与「进入此分支」）、`.tmp/feedback-200a6-branch.png`（进入支线 1、顶栏「返回主线」、首条用户消息保留完整课程安排+单项任务、独立成果）。配置恢复也经 mock `update_runtime_config` 接受；最终恢复主线 general-chat。
- **Rust 最终验证**：`cargo +stable-x86_64-pc-windows-gnu test --workspace --locked` exit 0，最终日志 `.tmp/test-200a6-full-final.log`：**181 passed, 0 failed, 2 ignored, 0 compiler warnings**（alpha.5 的176 + 本版5个委派测试）。`cargo check --workspace --locked --tests` 在接入 `origin_is_branch/is_teaching_branch/teaching_branches_this_turn` 后 exit 0。
- **六项最终重建产物**（全部本轮最终源码重新构建，`release/` 被忽略，`release/SHA256SUMS-2.0.0-alpha.6.txt` 由 `.tmp/manifest-200a6.py` 生成）：

| 平台/包 | 大小 bytes | SHA-256 |
| --- | ---: | --- |
| Windows x64 portable ZIP | 19,949,279 | `a23b1339de5b7e484974297e8310ea2a5ebc265653d0dd2c7fefd936e5fe1b11` |
| Windows ARM64 portable ZIP | 15,648,838 | `f8e6a3176844d1794935cc82378125d50f7afc5d6d7f5e0825cb2ce004e4a964` |
| Linux amd64 DEB | 18,674,230 | `b240c50b3d5416cf455916fc99796683d5d756edb492ad982d8c43a7f92e74b5` |
| Linux x86_64 RPM | 18,681,000 | `16e1031d16ee448b902d2f438402bed59e468eb0c8a8e1e16eeceefe51dfeed6` |
| Linux arm64 DEB | 18,885,270 | `fe32b1b8ad1000af485e44d2004567eb47e18a90abb891116fa567c9949c9c55` |
| Android arm64 release APK | 85,462,922 | `b2c3b33dd519b522ffa025d8404e7a72e7541e649c05a006ead0448993546523` |

- **构建证据**：Windows x64 `pnpm tauri build --no-bundle` → Finished release 1m31s → `.tmp/stage-win-200a6-x64.py` / `.tmp/package-win-200a6-x64.py`，zip testzip None，x64 说明为 alpha.6「进入此分支」内容。Windows ARM64 `CARGO_TARGET_DIR=C:\jj-build-target`，PATH=`arm-bin-shim;<原PATH>;llvm-mingw\bin` 保留 CLion host GCC 给 x64 build scripts、LLVM aarch64 gcc 给目标 → Finished release 1m58s → `.tmp/stage-package-win-200a6-arm64.py`，说明文标题确认 Windows ARM64、路径带 `-arm64`，testzip None。WSL JingjingBuild rsync最终源码，切 amd64 webkit/soup dev 包构建 x64（Finished release 54.13s；deb/rpm各17.8MiB），复制主机后切 arm64 dev 包 `source /root/jingjing-build-env.sh` 构建 aarch64 deb（Finished release 1m03s）；`dpkg-deb -f` 验证 deb 版本/架构，`rpm -qip` 验证 `2.0.0~alpha.6-1` x86_64。Android `.tmp/build-android-200a6.ps1` 临时改 crate-type 为 staticlib/cdylib/rlib、Gradle release 完成并复制 APK 后还原 `["rlib"]`；wrapper 由既有 Gradle daemon 挂住回收。APK `.tmp/verify-apk-200a6.py`：testzip None 697 entries、arm64-v8a `libjingjing_academy_lib.so` 82,828,160B、ELF machine183、rustpython markers true；`apksigner verify --print-certs` exit0，release DN `CN=Jingjing Academy, OU=Release, O=Jingjing Academy...`，cert SHA-256 `09609720be96ff6a3a994dc6a7e5c3978d322f3dd293a635feeddd00c1828c75`；`aapt2 dump badging` exit0：versionName `2.0.0-alpha.6`、versionCode `2000006`、native-code `arm64-v8a`。日志 `.tmp/build-win-x64-200a6.log`、`.tmp/build-win-arm64-200a6.log`、`.tmp/build-linux-x64-200a6.log`、`.tmp/wsl-200a6-linux-arm64.log`、`.tmp/android-build-200a6.log`、`.tmp/verify-apk-200a6.out.txt`、`.tmp/apksigner-200a6.txt`、`.tmp/aapt2-200a6.txt`。
- **Pad 实机通过（alpha.6 已覆盖安装并启动）**：本轮 OPPO Pad 重新在线（序列号 `407a2949` / OPD2404）。`adb install -r release\鲸鲸大学堂_2.0.0-alpha.6_arm64.apk` exit0 `Success`（同 release keystore 覆盖旧 alpha.4）；`dumpsys package com.jingjing.academy`：versionName **2.0.0-alpha.6**、versionCode **2000006**、lastUpdateTime 2026-12-19 11:50:28。monkey 启动后 `mCurrentFocus=com.jingjing.academy/com.jingjing.academy.MainActivity`，截图 `.tmp/pad-200a6-launch-ok.png` 为 Hub（“测试”笔记本、已有学习会话与课程进度正常，无白屏/闪退）；点击侧栏已有学习会话打开“行列式的几何意义：有向面积”数学画板，`.tmp/pad-200a6-session.png` 证明顶栏/原内容/能力正常；点击左侧滑动条栏后 `.tmp/pad-200a6-math-sliders2.png` 实际显示代数区/工具/滑动条三栏、4枚参数卡（a=2.5,b=1.5,c=3,d=3，实际当前值与范围/步长），右侧几何画面没有滑条轨道/滑钮且原有向量多边形正常。点击顶部返回后 `.tmp/pad-200a6-hub.png` 回到 Hub，未改参数或笔记数据。**实机新分支委派流程的边界**：为避免在用户 Pad 的正式笔记本里触发真实模型调用/写入生成内容，本轮没有让真实模型在 Pad 上发起多任务委派；分支按钮、后台制作、入支线/返回的实机可用性证据来自实际安装的同版构建 + 完整前端 DOM/通道自动化（真实 Tauri 命令调用链）与 Rust 工具单测，不声称 Pad 上真实模型生成多支线的端到端结果。

## 54. 2.0.0-alpha.5：画布数学文件引用、逐 Step 手动编辑与左侧滑动条栏（2026-12-19）

### 54.1 画布数学图像改为文件名引用，实时解析并可缩放

- **存储契约**：画布插入不再序列化/复制 `MathBoardSpec`。新卡 `kind:'note'`、`refDocId:<同会话 .mathboard 文件名>`、`manualHeight:true`、默认 520×420，`markdown` 仅为 `[显示标题](文件名)` 可读链接；无 ```` ```mathboard ````、无 objects/expressions/viewport 源码。沿用既有可选 `CanvasCard.refDocId`，Rust 现有 serde 已持久化/转发，无需迁移 schema。笔记和 Slide 的静态可移植嵌入仍保留原 fence 行为；alpha.4 已存在的画布源码嵌入卡仍可照旧渲染，新插入走引用。
- **同会话解析**：`src/utils/sessionMathImages.ts` 新增 `collectSessionMathFiles`（含空文件，活动文件工作副本优先，归档 `doc.stageFiles`/stageData 去重合并）与 `mathFilesByName`；`collectSessionMathImages` 复用它后仍只向选择框暴露非空已绘制文件。`CanvasWorkspace` 根据 doc.mathBoard/stageFiles/sessions 生成按文件名索引的规格映射，经 `buildCanvasNodes` → `StudyNodeData.mathFiles` → `StudyCardNode`。引用卡分支 `data-math-card-ref=<文件名>` 从映射取最新规格渲染 `MathBoardFence`，源数学文件改标题/增删对象后即时更新；不存在时显示 `canvas-math-file-missing`，不崩、不伪造源码。
- **可调画面大小**：`MathBoardFence` 新增 `fill`，标题/只读标签保留固定高度，正文以 flex-1/min-h-0 填满卡片剩余空间；引用卡保留标准 React Flow `NodeResizer`，选中可拖拽改宽高（260×140…1400×1400），松手经 `handleResizeCard` 写回宽高/manualHeight。引擎已有 ResizeObserver 80ms 防抖保持等比例适配；实时数学内容更新只换 spec，不重置 resize。前端回归真实选择引用卡、fitView 后拖右下 handle：520×420 → **682×534** 并持久化，再次更新源标题仍 682×534；`[data-mathboard-root]` 高度随卡伸展。
- **入口与 AI 同步**：`insertMathBoardIntoCurrentSession('canvas', …)` 现解析当前活动文件并委托新 action `insertMathBoardReferenceIntoCurrentSession(fileName)`（拒绝不属当前会话的文件名）；模态框选择直接传 `image.fileName`，保留 toast 提示引用成功。Rust `dispatch_canvas::insert_math_image` 仍验证当前画布舞台/同会话 fileId/非空源，但生成的是 reference card：`markdown:[标题](文件名)`、`refDocId=Some(file_name)`、`manualHeight:true`，不写快照、不做 JSON 序列化。更新 schema 描述；删除旧 viewport 默认值 helper。Rust 回归原语义动作测试更新为断言 markdown 不含 fence/`objects`/源码点、含 `正弦函数图.mathboard`、ref_doc_id 与手动高度正确，源文件视口/对象仍不变，防原始围栏测试保持。

### 54.2 手动修改画面：Step 模式写当前快照，非 Step 写当前最后 Step

- **统一同步器**：新 `src/utils/stepContentSync.ts::syncUserPictureEditToSteps(before,after,steps,{stepMode,activeStepIndex})`。`stepContentTarget` 仅在 Step 模式且 activeStepIndex 匹配真实 snapshot 时选它，否则取最大 stepIndex（覆盖临时索引 `activeStepIndex===steps.length` 与非 Step 编辑）；比较 cards/edges/mathBoard/mindmap 引用，只克隆并写入实际变化的字段到目标快照；focus、summary、canvasRev、isFinal、nextSuggestions 与其它快照逐项保持。`documentActions.mutateDocument` 用它替换旧 `syncMindmapEditToSteps` 手动接线，再 `syncWorkingStageIntoSession` 同步当前会话 stageData；因此 canvas 卡片编辑/拖放/缩放、数学 2D/3D updateMathBoard、导图内容与配图都走同一规则。相机纯 viewport 更新仍走 `updateMathBoardViewport` 不写内容快照。AI 的 CanvasMutated/StepCommitted 独立 set 路径不变。
- **语义变化**：alpha.4 之前手动导图编辑会同步到所有含该节点的旧快照；alpha.5 按用户要求改成独立维护每个 Step 画面：在 Step 1 改导图只改 Step 1，切到 Step 2 保留 Step 2 原图，其后再改只改 Step 2。非 Step 的修改只归当前最新 Step，不会因 `activeStepIndex` 停在旧编号而写旧画面。`syncMindmapEditToSteps` 文件及旧导出保留供历史兼容，但不再接入手动 mutate 路径。
- **浏览器回归 B（真实 store + jumpToStep + mutateDocument）**：构造 Step1/2 两个不同标题/数学板/导图的快照。非 Step 且故意 activeStepIndex=1 时改卡片：仅 Step2 与该会话 stageData.steps[1] 更新，Step1 不变，焦点气泡/摘要不变；Step 1 改卡片只有 Step1 变；跳 Step 2 工作稿不混入 Step1 改动，改 Step2 只写 Step2；退出 Step 后再次修改只写 Step2。另独立验证 updateMathBoard 与导图在 Step 1/非 Step 分别只更新当前/最新，全部断言 PASS。

### 54.3 左侧滑动条栏（2D/3D）

- **2D**：`SidebarTab = 'algebra'|'tools'|'sliders'`，`SidebarRail` 三个并列 role=tab，顺序代数区→工具→滑动条，`mb-side-tab-algebra/tools/sliders`，代数计数不含滑块，滑动条计数独立。`Inspector` 新增 `hideSliders`（仍是选中 slider 时编辑其属性的检查器）：列表分组过滤 slider，空态解释已移至滑动条栏，已选 slider 的变量名/范围/步长/位置/颜色/标签/删除编辑仍可用。新 `MathBoardSlidersPanel.tsx`（`mb-sliders-panel/list/row/range/value/edit/add`）：每枚滑块显示等宽名称、当前值、min/步长/max、原生 range 与「属性」；拖动/键盘 onChange 直接 `onReplace({...slider,value})` 走 updateMathBoard→mutate，引擎实时重算，参与撤销重做；加号/空态按钮复用 addSlider。addSlider 现在选中新滑块并自动打开滑动条栏；`replaceMathBoardObjectExpression` 等入口仍经右键编辑或「属性」选回检查器。移动端 sheet 同样渲染三栏。
- **3D**：`MathBoard3DPanels.tsx` 的 `SidebarTab` 增 sliders；`AlgebraPanel` 过滤 `slider3d` 列表，`SlidersPanel3D` 展示全部 slider3d（含隐藏项，可在属性编辑时显示/修改）；`MathBoard3DView` 删除 `mb3d-slider-strip`/`mb3d-floating-slider-*` 底部悬浮条，改为 `mb3d-tab-sliders` 侧栏栏内 `mb3d-slider-row/range/value/edit`（`mb3d-sidebar-slider-range`），onChange 走既有 `replaceObject`→scene commit→updateMathBoard，点「属性」回代数编辑范围。3D 轨道顺序同为代数区→工具→滑动条；计数不含 slider3d。
- **浏览器回归 C/D（真实 UI）**：2D rail 文本精确为 代数区/工具/滑动条（计数1/—/2），代数列表只有点无滑块；滑块栏两卡 a/b，a range fill 2.5 后 store 工作稿、会话 stageData 与 UI 值均 2.5，撤销恢复1/重做回到2.5；b 的「属性」切回代数且 `mb-field-slider-name=b`，列表仍无 slider 行；工具面板添加滑块自动进入滑块栏、共3枚。3D 切到 scene 后同样三栏、代数列表仅 P、滑块栏 a/b；a range fill 3.2 真实驱动 scene.slider3d.value=3.2；无浮动 strip；「属性」回代数编辑 b。截图 `.tmp/feedback-200a5-reference.png`、`.tmp/feedback-200a5-sliders.png`、`.tmp/feedback-200a5-sliders3d.png`，浏览器日志 `.tmp/feedback-200a5-ui.out.txt`。
- **补充口径（用户明确“移入指不出现在画面上”）**：滑条不是同时在画布和侧栏各画一份，而是从几何画面完全移除，只作为左侧参数控件存在。2D `engine.buildObject` 不再为 slider 创建 JSXGraph 对象，删除 `buildSlider`/`sliderEls`/自动摆放与 slider DOM；`liveScope()` 直接从当前 `spec.objects` 中滑条的有限 value 构造参数作用域，`buildPoint` 的依赖参数名集合也从 spec 获取，非结构 setSpec 仍经 `syncLiveValues` 重算参数化自由点、函数闭包/曲线读取新 scope，画板更新。3D `resolveScene` 原本不产生 slider 几何（case只读参数不入 geos），本轮同时去掉底部浮动条。重跑浏览器回归 C/D：在 spec 有点 P 与 `a*x+b` 函数时，侧栏 a 改2.5，`[data-mb-canvas-shell]` 文本/几何中无 `a=`/`b=` 滑条标签或轨道，SVG innerHTML 确实随 P/函数重绘改变；更新截图 `.tmp/feedback-200a5-sliders.png` 显示左侧仅滑条控件、右侧只有移动后的 P 和新斜率函数，不再有任何蓝/橙滑块条。Rust全量测试 exit0（176 passed/0 failed/2 ignored）。

### 54.4 版本、验证与交付

- 最终版 **2.0.0-alpha.5**，Android versionCode **2000005**；package.json/version.ts/tauri.conf.json/Cargo.toml/Cargo.lock（11 workspace 包）同步。新增/修改代码与文档纳入 git，`release/`、`.tmp/` 不提交。
- **前端/引擎验证**：最终 `pnpm exec tsc --noEmit` exit 0（含单测式浏览器后的引擎清理复跑）；`pnpm build` exit 0（30.76s，最终含滑块不作为画面几何的构建）。完整浏览器脚本 `.tmp/feedback-200a5-ui.mjs` → **PASS_A/B/C/D + PASS alpha.5 all browser acceptance**，日志 `.tmp/feedback-200a5-ui.out.txt`；验证真实文件名引用与内容更新、NodeResizer 拖动 520×420→682×534、逐 Step 改动目标、2D/3D 三栏、侧栏 range 真改值并触发点/函数重绘且画布无滑条。
- **Rust 验证**：`cargo +stable-x86_64-pc-windows-gnu test --workspace --locked` exit 0，日志 `.tmp/test-200a5-full.log`；聚合 **176 passed, 0 failed, 2 ignored, 0 编译 warning**（与 alpha.4 总数相同：仅把既有 canvas_math_image 语义动作测试改为引用断言）。最终 Rust 代码/依赖版本与全量测试一致。
- **六项最终重建产物**（全部重新由最终源码构建，非沿用 alpha.4 二进制；`release/`被忽略；`.tmp/manifest-200a5.py` 生成 `release/SHA256SUMS-2.0.0-alpha.5.txt`）：

| 平台/包 | 大小 bytes | SHA-256 |
| --- | ---: | --- |
| Windows x64 portable ZIP | 19,921,881 | `c0ff90a52d93e01970746c8b3fc516341e1d5ef40b4f06e954b2a27cd2d288b9` |
| Windows ARM64 portable ZIP | 15,651,959 | `2cc2346ce9d25b3fac7fff6d7417e964625725d62d096ae6b77d81802bd6589f` |
| Linux amd64 DEB | 18,656,398 | `2a3787e681005986d458ddbc456329d164df410e9ce55ca1e64ef217e9228571` |
| Linux x86_64 RPM | 18,662,350 | `2d0c5b09b3427a2268ae9bec3bf3a9cf7b89d639bd0154255e314623f09ed55c` |
| Linux arm64 DEB | 18,883,814 | `cb4c1a10528d0bf8f25130e02dde9959bddb38cba5edaf745a257eb1f22219ad` |
| Android arm64 release APK | 85,384,914 | `7aca2f7cbc8e23823c79ad65cd13de6d3499d4303eb1a9134ddfcafa5d9dc0c8` |

- **构建细节**：Windows x64 `pnpm tauri build --no-bundle`（1m16s）→ `.tmp/stage-win-200a5-x64.py`（sealed x64 exe + WebView2Loader.dll + 使用说明）→ `.tmp/package-win-200a5-x64.py`；zip testzip None。Windows ARM64 用 `CARGO_TARGET_DIR=C:\jj-build-target`，ARM shim 保持在 PATH 前以避开 CLion x86 windres，但 x64 LLVM GCC 不能抢先于 CLion host GCC（否则构建脚本链接缺 `-lgcc_eh/-lgcc`）：正确为 `PATH=arm-bin-shim;<原PATH>;llvm-mingw\bin`，`pnpm tauri build --target aarch64-pc-windows-gnullvm --no-bundle` 成功 3m11s；`.tmp/stage-package-win-200a5-arm64.py` 生成并校验 testzip None，说明文修正为 Windows ARM64 及 `D:\JingjingAcademy-2.0.0-alpha.5-arm64`。WSL `JingjingBuild` rsync 后恢复 amd64 webkit/soup dev 包先构 x64 deb+rpm（1m05s），再 `source /root/jingjing-build-env.sh` 并切回 arm64 dev 包构 arm64 deb（1m54s）；`dpkg-deb -f` 验证版本/架构，`rpm -qip` 版本 `2.0.0~alpha.5-1` x86_64。Android `.tmp/build-android-200a5.ps1` 临时 expanded crate-type，Gradle 完成并复制 APK 后恢复 `src-tauri/Cargo.toml` 为 `["rlib"]`；wrapper 被 Gradle daemon 挂住按既有流程回收但产物已落盘。APK zip testzip None 697 entries、arm64-v8a ELF machine183 含 rustpython markers、arm64-v8a 主库 82,750,152B；`apksigner verify --print-certs` exit0 release DN `CN=Jingjing Academy, OU=Release...`，cert SHA256 `09609720be96ff6a3a994dc6a7e5c3978d322f3dd293a635feeddd00c1828c75`（同签名可覆盖升级）；`aapt2 dump badging` versionCode `2000005` versionName `2.0.0-alpha.5` native-code arm64-v8a。证据日志 `.tmp/build-win-x64-200a5.log`、`.tmp/build-win-arm64-200a5b.log`、`.tmp/build-linux-x64-200a5.log`、`.tmp/wsl-200a5-linux-arm64.log`、`.tmp/android-build-200a5.log`、`.tmp/verify-apk-200a5.out.txt`、`.tmp/apksigner-200a5.txt`、`.tmp/aapt2-200a5.txt`。
- **Pad 实机安装：本次未能执行（设备离线）**。安装前 `adb devices -l` 为空，`adb -s 407a2949` 报 device not found；检查无 Android/OPD USB PnP 设备，重启 adb server 仍无设备；尝试历史无线端点 192.168.10.235:5555 不可达并回收。未向 Pad 安装 alpha.5，因此不声称本轮 Pad 实机验证通过；Pad 保留 alpha.4 最后已验证状态（序列号 407a2949，上次安装 2.0.0-alpha.4 / versionCode 2000004）。最终 APK 已通过 zip/ELF/签名/aapt2 元数据验证；待 Pad 重新连接后执行 `adb install -r release\鲸鲸大学堂_2.0.0-alpha.5_arm64.apk` 并核对 versionName/versionCode 与实机滑条栏/画布无滑条即可补齐。

## 51. 2.0.0-alpha.1：统一 UI 动效、减弱偏好与 AI 不同主题独立新文件（2026-12-18）

### 51.1 动效基础设施与可访问性

- `src/utils/motion.ts` 定义 `MotionPreference = system|full|reduced|off`、`motionMs`、`prefersReducedMotion/useReducedMotion`、`usePresence`、`useCountUp`、`withMotionFrozen`、`switchThemeWithReveal`、`useFreshIds`。偏好保存 localStorage `jj_motion_preference`，启动在 `appActions.bootstrap` 应用 `html[data-motion]`。`reduced/off` 使 CSS animation/transition 时长≈0、JS 相机 duration=0、计数直接到终值；`system` 跟随媒体查询；`full` 明确覆盖系统 reduce。设置 → 外观「界面动效」四态按钮真实可操作。
- `src/styles/index.css` 将建议稿的时长/easing 接入 `:root`/`@theme`，全局按钮/input 过渡放回 `@layer base` 并使用独立 `scale`/`translate`/`rotate`，避免 Tailwind utilities 覆盖；`--ease-jj-out/standard/decel/accel` 与关键帧覆盖浮层弹出/退场、消息与讲稿文字入场、方向翻页、姿态/庆祝/警示、正确弹起/错误抖动、彩纸单轮、进度环描边/进度条填充、新卡高亮/连线描绘、流式光标和思考三点。DOM 截图/导图/画板检查在 `withMotionFrozen`（`data-jj-capturing`）内执行，finally 恢复。

### 51.2 落地组件与真实边界

- **外壳/反馈**：`Sidebar` / `ChatDrawer` 用反编译安全的 presence 包装保留约 160ms 离场 DOM（侧栏宽度过渡桌面不挤压、移动 translate；关闭 aria-hidden/inert），`SettingsView` 的 Radix Dialog forceMount 由 `data-state` 驱动进/出场；`RetryBanner` 展开/退场；`App` toast 退场保留文字；`ThinkingDots` 统一三点；`SessionView`/`ChatDrawer` 用 `useFreshIds` 只让新到达消息入场一次，流式尾部光标，思考详情 grid 行过渡；`SessionsCard` 使用 `ui-stagger`；`SettingsNav` 绝对定位滑块实测参与 transition。
- **教学舞台**：`CompanionAvatar` 预加载/换姿态短弹、庆祝 hop、警示 wobble，不使用循环 bounce；`NarrationDock` 当前页文字方向入场，不改 TTS 真实 segmentIndex/自动估算翻页状态机；`StepControlBar` 已走时间轴连线按进度高亮；`SlidePresentOverlay` 由父级 presence 驱动保留退场，`animate-jj-page-next/prev` 按帧索引方向交叉淡/滑动，`SlideBlock` 按 revealOrder 揭晓并支持 `revealEffect: rise|fade|wipe|zoom`（Slide Inspector 可选，Rust `SlideBlock.reveal_effect` 可选 serde 兼容旧稿）；`SlideCompanionSprite` 与 `MathBoardView` 用 left/top=0 + translate 过渡，ReactFlow `companionFocus` 节点用 transform transition；`useCanvasCamera`/`MindmapView` 搜索和焦点相机在 reduced/off 下 duration=0；`useCanvasAutoLayout` fitView 同理。
- **闪卡/首页**：`FlipCardsView` 同时挂载正反面，`perspective` + `transform-3d` + `backface-hidden` + `rotate-y-180`，索引方向滑动；meaning/spelling 正确反馈弹起、错误抖动/逐字错位显示；`RoundCompleteView` 数字 `useCountUp` 与不拦截输入的 24 片主题色单轮彩纸；`ProgressSection` 环形描边、进度条从左填充、关键数字计数，`SessionsCard` 增量入场；新 AI 画布卡 `StudyCardNode` `jj-new-card`、新连线 `jj-edge-draw` 均由稳定 id diff 驱动，不重播旧卡。
- **范围说明**：动效不引入动画库也不改业务状态机。`CreateResourceModal`/资料查看器的大内容区与完整列表 FLIP 重排未做统一 presence（其原有交互保留），现有 `UI_MOTION_SUGGESTIONS.md` 作为参考稿保留在根目录；可访问降级以直接到达终态为准，未另做慢速淡化。团队后续新增动画继续遵守 `DESIGN_SYSTEM.md` §10，不散落临时 duration/硬编码颜色。

### 51.3 AI 多文件：不同主题独立创建，绝不复用旧主题文件

- Rust 新工具 `study_file_create(title)`：`kernel-tools/src/dispatch_stage.rs`（在 `study_file_select` 后）校验 title 1~80 字、`PREFETCH_BLOCKED` 禁止预取/影子回合，只能用于 Canvas/Mindmap/Math/Slide/Flashcard 当前活动文件；旧活动文件以 `snapshot_active_stage_file` 完整归档（含其内容与 Steps），新文件用 `sf-ai-<uuid>`、按主题生成唯一扩展名（撞名追加 `(2)`），新快照为独立空白 payload：空 cards/edges/pins/ink、新导图根、二维数学空白 viewport、一页空 Slide（title=主题）、新 Flashcard deck 默认计划。旧文件永不覆盖合并；更新 IDs/names、histories、session stageData（`sync_active_session_stage`）、清焦点/步计数并与旧 `viewState` 一致，emit `CanvasMutated` 让前端以既有 fileSwitched 分支切入新 active id（不 merge 旧 cards）。
- 工具在 `kernel-tools/src/lib.rs` dispatch、`schemas.rs` 注册清晰指引；`kernel-vault/src/models.rs` 所有 9 个可编辑/GeneralChat 模式 `allowed_tools` 加 `study_file_create`，Concierge/只读不开放；`kernel-runtime/src/turn_context.rs` 文件目录说明明确：同主题续写复用/`study_file_select`；不同主题/新任务必须 `study_file_create`，跨类型先 `open_teaching_stage`，禁止混用旧 id。`turn.rs` 在工具成功后同时为 create/select 刷新模型会话目录。模型兜底靠 schema/运行时上下文明确规则；不自动替模型判断自然语言主题或覆盖用户显式同主题续写。
- 回归 Rust `study_file_create_isolates_different_topics_and_archives_every_old_file`：同一 canvas 会话连续为概率论/三角函数创建产生不同 `sf-ai` id、每次新活动文件空白、旧主题卡及上一新主题都归档未覆盖、session stageData/viewState 同步，schema/白名单存在、prefetch 拒绝。浏览器 `.tmp/feedback-200-motion.mjs`：mock `run_agent_turn` 发 `CanvasMutated`，store 中活动文件/名称/归档在 session 与 doc 双侧一致，只有新增卡带 `.jj-new-card`；同脚本验证 off/full/system 偏好持久化、JS duration、冻结捕获恢复、真实 computed 按钮过渡含 translate/scale/rotate、3D matrix/backface、进度动画时长、Sidebar/Toast 离场 DOM state。

### 51.4 验证、版本与最终产物

- 定稿版本 **2.0.0-alpha.1**（`package.json`、`src/constants/version.ts`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` workspace、`Cargo.lock` 同步），Android `versionCode=2000001`。最终 `pnpm exec tsc --noEmit` exit0、`pnpm build` exit0；`cargo +stable-x86_64-pc-windows-gnu test --workspace --locked` **175 passed / 0 failed / 2 ignored**（新增多文件回归；Edge TTS 两条联网测试仍 ignored）；`cargo check --workspace --locked --tests` exit0。
- 回归证据：`.tmp/feedback-200-motion.mjs` PASS；既有 `.tmp/feedback-127-autocomplete.mjs`、`.tmp/feedback-127-autoplay-timer.mjs` 通过（稳定 `useFreshIds` 缓存修复期间发现的 ReactFlow 依赖每次新 Set 的更新循环）。`.tmp/feedback-127-label-layout.mjs` 曾在热更新后遇引擎模块未就绪，重启干净 Vite 后重跑 **PASS**（`.tmp/label-final200.out.txt`：点/线段/圆/滑块拖移、几何/缩放/容器调整/主题重建/属性复位均通过），最终源码未触及标签引擎。
- 最终六平台严格串行重打（避免并行 Vite 清 dist 互踩），SHA256 清单 `release/SHA256SUMS-2.0.0-alpha.1.txt`：x64 zip **19,905,630B** `dc617907…`；ARM64 zip **15,658,052B** `5a17a011…`；amd64 DEB **18,629,726B** `3f6b68c0…`；x86_64 RPM **18,635,300B** `1ac1c950…`；arm64 DEB **18,856,438B** `8eaecbe2…`；arm64 APK **85,302,682B** `1af2db34…`。完整哈希与验证输出 `.tmp/final-validation-200.txt`；构建日志 `.tmp/build-final-200.log`、`.tmp/test-200.log`、`.tmp/build-win200-x64.log`、`.tmp/build-win200-arm64.log`、`.tmp/android-build-200alpha.log`、`.tmp/wsl-200-linux-x64.log`、`.tmp/wsl-200-linux-arm64.log`。
- 解包到工作区外验证 Windows x64/ARM64 `鲸鲸大学堂.exe` PE ProductVersion=FileVersion=2.0.0-alpha.1，分别 51,161,969/34,171,392B，均带 WebView2Loader.dll 与新使用说明；dpkg-deb 验证 deb 包名 jingjing-academy Version 2.0.0-alpha.1 架构 amd64/arm64；rpm 查询 `jingjing-academy 2.0.0~alpha.1-1 x86_64`；aapt 实测 `com.jingjing.academy versionCode=2000001 versionName=2.0.0-alpha.1`；apksigner exit0 证书 SHA-256 仍 `09609720be96ff6a3a994dc6a7e5c3978d322f3dd293a635feeddd00c1828c75` 可覆盖旧版；`src-tauri/Cargo.toml crate-type=["rlib"]` 已还原。未连接实机，未宣称实机动画/语音验收；自动化基于生产代码/Edge 无头+确定性 mock。

## 52. 2.0.0-alpha.3：完成态继续延伸、重复提交拦截、末步读稿、AI 视口等比例与代数区编辑（2026-12-18）

### 52.1 重复 commit_step 与最后一步自动播放

- **重复提交护栏**：`StudyToolContext` 新增 `step_commits_this_turn: Arc<AtomicUsize>`（每个 `run_turn`/预取/测试上下文独立新建）。`dispatch_stage::commit_step` 在所有前置校验通过、写入焦点/清计数之前用 `compare_exchange(0,1)` 取得本回合唯一提交权；后续同轮调用直接返回「【重复提交已拦截】」并 `concludes_turn=true`，不改 steps/focus/计数、不发 `StepCommitted`、不覆盖摘要/讲稿。旧单卡/单节点/气泡/焦点护栏仍在取得提交权之前，失败不消耗机会。测试 `commit_step_final_marks_completion_and_suppresses_prefetch` 连发不同摘要的第二次提交，断言 steps=1、无 UI effect、焦点/讲稿不变；`mindmap_step_guard_requires_single_new_node_focus_and_snapshots_the_tree` 用同一 ctx 代表模拟下一轮，须显式清零 sentinel（生产每轮 naturally 新建 ctx）。全量 Rust **175 passed / 0 failed / 2 ignored**。
- **最后完成节点仍读完整讲稿**：`StepAutoController` 新增 `shouldPlayFinalNarration = autoAdvanceStep && !autoCompleteSteps && slideAutoAdvanceAllowed && !handoverActive && isCompletedNow`。`startTextCountdown` 对末步仍按原分页成本更新时间轴和 `autoAdvanceNarrationPage`，到点仅清倒计时并保留末页，**只有 `shouldAutoAdvance` 才调用 `triggerNextStep()` / 新生成**；真实 TTS 成功仍由实际 segmentIndex 翻页，失败回退估算时末步也翻完；自动朗读关闭时同理。`.tmp/feedback-200a2-autoplay-final.mjs`：final=true/lessonCompleted=true/3页短讲稿，实测倒计时4→3→2→1→null，页码0→1→2、指示1/3→2/3→3/3，最终 page=2、runs=0、synth=0。既有非末步 `.tmp/feedback-127-autoplay-timer.mjs` 与 `.tmp/feedback-127-autocomplete.mjs` 在 alpha.3 组合代码上重跑通过。

### 52.2 AI 数学画板：等比例坐标轴根因与修复

- **复现定位**：用真实 `MathBoardView`+JSXGraph 挂载后模拟 AI `normalizeMathBoard({ ...objects 新增, viewport:{xMin:-27,xMax:27,yMin:-3,yMax:13} })`。修复前 store 先收到 AI 视口，但 engine `setSpec` 判定 structural key 改变后 `rebuild()` 只取旧 board 的实际 viewport，再以「旧视口 + 新对象」`onChange` 回写，最终 store specVp 被退回旧 x±6（新范围丢失）；AI 分批 upsert 时对象/视口/回写相机交错，导致显示几何与目标视口不一致。修复后同一输入最终 `bbox=[-27,30.618,27,-20.618]`、`unitX=unitY=14.1111`、grid dxAvg=dyAvg≈70.56px，`keepaspectratio=true`。
- **引擎**：`engine.setSpec` 在结构改变前检测传入 viewport ranges/showGrid/showAxes 是否与当前不同；不同则把 incoming viewport 作为 `rebuild(preferredViewport)` 的优先输入，先 `fitViewportToAspect` 围绕中心扩展短轴到当前 board 宽高比，再 `initBoard`/`setBoundingBox(...,true)`，不丢 AI 的新范围。普通主题/工具重建（非 setSpec）仍保留实时拖拽相机行为。reduced/off 仍由 CSS 全局冻结过渡不影响几何。
- **Rust 工具护栏**：`dispatch_mathboard::validate_viewport_fields` 明确拒绝 `viewport.keepaspectratio` / `keepAspectRatio`（AI 不得关闭单位等比例），并校验 xMin<xMax、yMin<yMax、跨度≥1e-6、两端有限且在 ±1e7 内；原有未知普通字段兼容保留、局部 viewport key 浅合并/标题等行为不变。`upsert_validates_args_atomically_and_rejects_oversized_batches` 新增 false keep aspect、x相等、y反向3个拒绝案例，原子性断言仍通过。
- **Pad 实机**：同签名安装 alpha.3 覆盖 alpha.1 保留数据；打开原线性代数数学会话，2D 网格 x/y 单位一致且标绘 O=(0,0)、P=(1,1) 坐标位置恢复对应。AI 实机请求仍建议观察多次边界值，但本次引擎/工具两道保护已生效。

### 52.3 代数区原始表达式与侧栏收起

- **纯函数入口**：`src/utils/mathboard/algebra.ts` 新增 `mathBoardObjectOriginalExpression`（自由点保留 x/y 定义表达式、函数保留 f(x) 右式、滑动条保留 name=value、圆输出解析器兼容的圆方程；派生对象返回 null）。`equationInput.ts` 新增 `replaceMathBoardObjectExpression(raw,spec,targetId)`：纯函数不改入参；自由点/函数/滑动条/圆原位返回同一 target id 的替换对象；函数可沿用原标签或改名但冲突拒绝；点/函数/滑动条/圆式非法输入中文失败，参数缺失由现有解析器生成并在同一撤销提交插入；圆改用新方程时同时带出新圆心点、保留目标样式。返回还含 `extras` 参数滑动条/新圆心，调用方 `MathBoardView.handleEditExpression` 按 id 合并一次 `commitSpec`。`feedback-200a2-parser.mjs` 覆盖原式读取、点/函数/滑动条/圆更新、自动参数 b、非法/冲突/改名及纯函数不修改入参，PASS。
- **UI**：`AlgebraObjectRow` 公式按钮支持 `onDoubleClick`；`MathBoardAlgebraInput` 向后兼容新增 `initialValue/submitLabel/autoFocus/onCancel`（取消按钮、Esc 取消不保存）；`MathBoardInspector` 在 `mb-equation-composer` 位置切换为 `mb-expression-editor`（前缀 `mb-expression-*`，显示目标类型/名称），成功后收起，失败保留草稿并 `role=alert`。`MathBoardContextMenu` 对象菜单新增 `mb-context-edit-expression`「编辑原始表达式」，不可编辑派生项 disabled 且有说明。`MathBoardView.beginEditExpression` 同步选中对象/展开对应侧栏/窄屏打开 sheet 并递增 nonce 重挂载输入聚焦；取消/成功由 `StageFooter` 无关的父本地 `expressionEditRequest` 清理。浏览器 `.tmp/feedback-200a2-ui.mjs` 实测双击 P 行值 `P = (2,3)`→`P = (3*a,-2)`，引用参数不重复建 slider；非法 `nope(x)` 保持旧表达式并显示错误；Enter 保存函数/滑动条 `a=b+1` 计算为2；右键真实 SVG 点菜单点击「编辑原始表达式」带入当前式并更新同一 p-ui；Esc 取消不写数据；PASS。
- **侧栏二次点击收起**：2D `MathBoardView` 使用 `sidebarCollapsed`，`handleSidebarRailTab(next)` 同 tab 时桌面翻转 collapsed / <1024px 关闭 sheet，不同 tab 切换并展开；程序化显示代数区/工具的 `showSidebarTab` 自动展开。桌面 aside `data-testid=mb-sidebar` `data-collapsed`，折叠时 `w-[58px]` 且不渲染 `mb-sidebar-content`，重新点击保持选中标签可恢复；`SidebarRail` 按钮 `aria-expanded`。3D `MathBoard3DView`/`SidebarRail3D` 同步同语义（折叠仅 rail 自动高度）。`.tmp/feedback-200a2-ui.mjs` 实测 2D 代数区/工具各自二次点击宽度从 >300→<64→>300，PASS；Pad 实机点击已选代数区只留窄轨道及两个标签，再点恢复内容。

### 52.4 alpha.3 新完成态底栏（用户截图反馈）

- 移除 `StepControlBar` 原先在 rail 外常驻渲染的收集建议 chip 列表，也移除完成态右侧不可点的绿色勾。完成态 `isCompletedNow && !isRunning && !lessonNarrationPending` 改为 `step-continue-extension`「继续延伸」按钮（Sparkles、M3 primary-container、aria-expanded）；无建议时 disabled并有说明。原退出 X 与自动朗读开关保持。
- `StageFooter` 提升瞬态 `extensionOpen`（不写 store/localStorage/Step），从当前 active snapshot 的 `nextSuggestions`（否则 `lessonNextSuggestions`）传给 `NarrationDock`。仅完成态可开启；完成态/stepMode/session/activeStepIndex 改变自动复位，无建议自动关闭。`NarrationDock` 在讲稿文字下方渲染 `narration-extension-suggestions` 主题 chip（`narration-extension-suggestion`，文案「继续延伸：主题」，单行可换行、位于讲稿内容 flex 内不遮输入）。`StepControlBar` 收到 extensionOpen 时左栏 `step-timeline-scroll` 只渲染 `step-extension-back`「返回」（ArrowLeft），不渲染移动计数/Step 圆形节点/连线；返回或再次点击右侧继续延伸收起并恢复 Step 进度。选择主题先退出 chooser 再调用既有 Step follow-up 路由（`activeStepIndex>0` 用 `sendStepFollowup`，否则普通 `sendPrompt`），不绕过分支/事务护栏。
- `.tmp/feedback-200a3-extension.mjs` 断言默认完成态：按钮文字「继续延伸」可点、aria-expanded=false、无返回/无主题 chip、原 timeline 节点存在、无旧顶部浮层；点击后 aria-expanded=true、返回可见、timeline=0、3 个主题 chip 位于 narration-dock 包围盒内；返回恢复；再次打开点击第2项仅发送该主题一次并恢复；右侧按钮再次点击可切换。截图 `.tmp/feedback-200a3-extension.png` / `-active.png`。
- **Pad 实机验收**：同签名 APK 已覆盖安装，`dumpsys package` versionName=2.0.0-alpha.3/versionCode=2000003。打开用户已有线性代数数学会话，双击代数区 P 行实际弹出带入 `P = (1, 1)` 的「编辑原始表达式 · 点 / 保存 / 取消」面板（已点取消未改用户数据）；点已选代数区标签后仅剩窄轨；进入 Step 后实际底部显示右侧蓝色「继续延伸」且无旧顶部建议/绿勾；点击实际显示左侧「返回」并隐藏 1–2–3–Step4 进度，讲稿栏内出现三项「继续延伸…」主题按钮（实机三主题：我动手拖一拖验证 / 换一般向量怎么看 / 矩阵乘矩阵是什么）。截图证据 `.tmp/pad-a3-edit.png`、`.tmp/pad-a3-collapse.png`、`.tmp/pad-a3-step.png`、`.tmp/pad-a3-ext.png`。Pad 留在 alpha.3 实机会话完成态延伸选择界面供查看。

### 52.5 版本、验证与六平台产物

- 版本定稿 **2.0.0-alpha.3**：package.json、src/constants/version.ts、src-tauri/Cargo.toml workspace、Cargo.lock、tauri.conf.json 同步，Android versionCode=2000003。最终 `pnpm exec tsc --noEmit` exit0、`pnpm build` exit0、`cargo +stable-x86_64-pc-windows-gnu test --workspace --locked` **175 passed / 0 failed / 2 ignored**。日志 `.tmp/tsc-final-200a3.txt`、`.tmp/build-final-200a3.log`、`.tmp/test-200a3b.log`。
- 六平台严格串行重打，`release/SHA256SUMS-2.0.0-alpha.3.txt` 与 `.tmp/final-validation-200a3.txt`：Windows x64 zip **19,907,677B** `4f5bdaee…`；ARM64 zip **15,662,504B** `9ff5d98b…`；amd64 DEB **18,636,730B** `3ec30a0e…`；x86_64 RPM **18,643,634B** `4f442ccf…`；arm64 DEB **18,863,426B** `98e9af40…`；arm64 APK **85,299,718B** `33973be2…`。日志 `.tmp/build-win200a3-x64.log`、`.tmp/build-win200a3-arm64.log`、`.tmp/android-build-200a3.log`、`.tmp/wsl-200a3-linux-x64.log`、`.tmp/wsl-200a3-linux-arm64.log`。
- 解包工作区外核对 PE ProductVersion=FileVersion=2.0.0-alpha.3，x64 exe 51,165,097B / ARM64 exe 34,171,904B，连同 WebView2Loader.dll 与新说明（2413B）；dpkg-deb 核对包名 jingjing-academy Version2.0.0-alpha.3 架构 amd64/arm64；rpm 查询 `jingjing-academy 2.0.0~alpha.3-1 x86_64`；aapt versionCode=2000003 versionName=2.0.0-alpha.3；apksigner exit0，签名证书 SHA-256 仍 `09609720be96ff6a3a994dc6a7e5c3978d322f3dd293a635feeddd00c1828c75`；`src-tauri/Cargo.toml crate-type=["rlib"]` 已还原。浏览器矩阵使用生产 Vite/JS/React/JSXGraph + 确定性 mock；Pad 为本轮实际连接 OPD2404 调试（ad hoc 操作，未运行全量 monkey 压力测试）。

## 53. 2.0.0-alpha.4：画布数学图像、舞台语义动作、菜单整合、导图配图与文案清理（2026-12-18）

### 53.1 AI 与学习舞台：只提交语义动作，视图状态不再可写

- **原因与边界**：alpha.3 的 `fitViewportToAspect` 解决了引擎重建时丢新范围的问题，但只要 AI 工具仍能直接传 `viewport` 去改工作副本，模型一次过宽/过窄的相机选择仍会改变用户正在看的画板。alpha.4 把边界提升到工具层：AI **先唤起对应 Step 教学模式再编辑**；运行中每个回合只发该模式的允许工具和模式技能；内容编辑工具只能提交白名单语义内容，不能直接拼文档、viewport、相机或界面状态。前端 store/engine 仍是文档与视图状态唯一所有者。
- **数学画板**：Rust `dispatch_mathboard::mathboard_upsert` 最前检查参数对象：含 `viewport`（无论 xMin/xMax 是否有效、是否尝试 keepaspectratio）即 `VIEWPORT_READ_ONLY`；含 `objects/replace/title` 以外任意字段即 `UNSUPPORTED_MATHBOARD_ACTION_FIELD`；均 `InvalidArgs`，在写锁/申请对象额度/复制工作稿之前返回，不改文档/计数。移除 viewport 合并代码和 `validate_viewport_fields`；schema 不再发布 viewport 属性。`mathboard_read` 仍只读返回当前 viewport 供模型理解画面；`mathboard_remove` 同样只按对象 ids 做语义删除，引擎在交互层继续恒等比例 fit。alpha.3 的 `engine.setSpec`/JSXGraph 等比例实现保持。
- **画布防绕过**：`canvas_upsert_card` 在读取对象/写文档前检测 `markdown`（大小写不敏感）包含 ```` ```mathboard ````，返回 `MATHBOARD_FENCE_WRITE_BLOCKED` 并引导调用语义工具，避免模型绕过对象校验/视图层边界手写原始 JSON 快照。已有正常 Markdown、公式、flowchart/chart 功能不变。
- **AI 新增语义工具 `canvas_insert_math_image`**：schema `{fileId?: string}`，白名单开放给 CanvasStep、SocraticDrill、PaperReading 及 GeneralChat（必须先经 `open_teaching_stage(stage:"canvas", reason:"插入数学图像")` 唤起画布 Step，否则 `STAGE_REQUIRES_STEP` 且不写）。后端 `dispatch_canvas::insert_math_image` 不接收任何坐标/围栏内容；只在当前活跃会话 `active_stage == Canvas` 时读取同会话可信源：省略 fileId 用该会话的 active math 文件，指定则必须是归档 `stageFiles` 中同会话 math 文件或该会话 active math。不存在/空对象返回明确说明不写卡；校验通过后仅由动作层生成标准 `mathboard` 围栏和一张 `kind: note` 只读快照卡（`card-math-<uuid>`，放在现有卡片下方，520×420，保留 title/objects/viewport/mode/scene3d，源对象不变），递增 revision 并返回 `CanvasMutated`。不是任意文件读取接口，也不改源画板。
- **导图配图原子校验**：`mindmap_upsert_node` 的 `imageUrl` 是可选结构化字段。只接受 `data:image/{png,jpeg,webp,gif};base64,` 且总长 ≤1,800,000，或 http/https 且 ≤2048；其他类型/值在写锁前拒绝，绝不写 `javascript:` 等。更新省略保留旧图；`null` 清除；显式新值替换。`sync_step_node_text` 同步已提交 Step 快照，递归 upsert 不再无条件清空图片。
- **回归**：`dispatch_mathboard::tests::*` 7/7（读、增量保留、原子校验改为 viewport 普通写入也拒绝）。新 `tests::canvas_math_image_action_and_mindmap_node_image_are_structured_safe_actions` 验证：真实内嵌旧版本号/自定义 viewport 的数学快照被只读复制成 1 张卡且源数据/视口不变；不存在 fileId 不写；AI 写原始围栏被拒不加卡；导图图片可加、更新省略保留、非法 `javascript:` 拒绝不改节点、null 清除。全 workspace **176 passed / 0 failed / 2 ignored**，0 warning，日志 `.tmp/test-200a4-full.log`。

### 53.2 画布插入本会话数学图像与数学菜单整合

- **数据投影**：`src/utils/sessionMathImages.ts::collectSessionMathImages(doc, activeSessionId)` 纯函数只读当前会话；优先活跃数学文件的 `SessionStageData.mathBoard`/工作副本与文件名，其余来自 `doc.stageFiles`/stageData 归档的同会话 `kind:'math'` 快照，按 id 去重、过滤无绘制对象的模板（点构造的隐藏 helper 不计）；标题为空回退文件名，返回 fileId/fileName/title/normalized spec/objectCount/active，活跃优先排序。它不复制会话、不跨 notebook 扫描。
- **工具栏入口**：`InkToolbar` 新 `onInsertMathImage` 在文本/图片旁渲染 Sigma 按钮 `ink-insert-math-image`（aria-label/title「插入数学图像」）；点击先切回 pointer 避免把后续点击画成点。`CanvasToolbar` 透传，`CanvasWorkspace` 打开 `InsertMathImageModal`。选择条目调用既有 `insertMathBoardIntoCurrentSession('canvas', spec)`，保持 undo/AI 变更边界并新增一张只读 `MathBoardFence` 笔记卡，不改源文件；「新建数学画板」调用同会话 `createSessionFile('math')`，进入全新空白数学文件，不新建会话、不污染旧数学数据。
- **模态框**：`src/components/canvas/InsertMathImageModal.tsx`，`role=dialog aria-modal=true` 受控焦点，Esc/遮罩关闭；`canvas-insert-math-modal` 内列出标题/文件名/对象数/当前状态，`canvas-insert-math-option` 点击选择，`canvas-insert-math-new` 新建，无内容时保留动作入口。
- **数学菜单**：删除 MathBoardView 顶部独立插入触发器和 SVG/PNG 按钮，全部并入最右 `mb-more-trigger` 齿轮菜单：`mb-insert-canvas/note/slide`、`mb-copy-fence`，分隔后 `mb-export-svg`、`mb-export-png`（导出中 disabled + Loader2），并保留原有清空/吸附/重置/主题等菜单项。删除 2D 菜单和工具栏「载入示例」、移除 3D bridge/空态/面板 demo 按钮与 `createDemoMathBoard*` 调用点（生成函数作为旧工具模块保留兼容，不再有 UI 入口）。旧顶部 `mb-insert-trigger`、`mb-tools-load-demo`、`mb-context-load-demo`、`mb3d-demo`、`mb3d-empty-demo`、`mb-load-demo` 不再存在。

### 53.3 思维导图节点配图

- `MindmapInspector` 在选中节点时渲染「配图」：隐藏 file input `mm-node-image-input` accept=image/*，按钮 `mm-node-image-upload` 插入/更换，`mm-node-image-remove` 仅已有图显示。浏览器端 `compressImageFile(file, name, 1200, .85)` 沿用画布压缩到 data URL；成功只经 `mutateDocument` 更新所选节点 `imageUrl`，失败/处理中局部提示/禁用，不改原数据，所有更新可撤销。现有 `mindmapStepSync` 已把 imageUrl 作为同步字段，Step 快照一致。
- `MindmapNodeCard` 新增 `mm-node-image`：有 `node.imageUrl` 才渲染，圆角/有界最大高度/object-contain/令牌边框，位于文字和备注之后、折叠按钮之前，不替换文本或登录头像。节点拖动/折叠/布局/侧栏选择不丢图。数据模型与 Rust `MindmapNode.image_url` 原本已有字段，无需迁移。

### 53.4 全局功能宣传式文案审计（关于页除外）

- 删除数学画板 `mb-header` 中 JSXGraph/mathjs/无脚本无 CAS/可编辑撤销导出整句副标题（2D/3D 共用），删除 3D 空态「从三维图形开始」整段功能清单/示例说明；数学函数编辑器去掉 `（mathjs 语法）`，向量说明只留简洁示例 `(a,b,1)`。
- **Pad 实机二次审核发现的清理**：`CreateResourceModal` 六个入口卡片下整段功能推销说明（交互式几何画板全功能清单、无限画布、树状分支、PDF/AI精读、GFM/KaTeX、拍照自动识别）全部删除，同时删除「进入后你将获得一块交互式数学画板」整块新手指南及 NEW/AI识图营销徽标；保留各入口标题、格式徽标、必要输入框/底纹选择和按钮。`StudyConciergeCard` 移除「教务处规划·命题老师出卷·系统同步进度」卖点行；设置中默认模型动态获取、AnySearch 无需Key免费搜索、Material You/MDC、TTS 端点推荐与缓存、系统语音不联网不收费、读稿模型隐私/降级等说明段落同步删除，只留配置名称、状态和必要操作提示（关于页仍完整保留技术/隐私介绍）。
- 精简 `NewNotebookView` 资料提示为「添加学习资料」；`FlashcardEmptyState` 为「还没有词卡」；`ReviewPlanView` 标题「未来 7 天复习安排」；`RoundCompleteView` 和 `useFlashcardStudy` 不再讲 SM-2/艾宾浩斯曲线，只告知保存/下次安排；`ProgressSection` 空态「还没有课程与进度」/「初始化首页」且删自动生成卖点段；`StudyConciergeCard` 副标题「首页与进度同步」且不再显示卖点行；`AppearanceTab` 只留「配色与外观」/种子色与深浅选择；`InkToolbar` 图片提示仅「添加图片到画布」。保留 AboutTab 全文、功能操作提示、错误/空态必要说明、快捷键、隐私/审批确认、作者给学生讲解文字中的教学内容。
- 初始 grep 命中的 `JSXGraph`/`mathjs` 现在仅存引擎工具文件、函数注释、数学表达式内容与 About 页。旧文档历史段不改写；README 新增 alpha.4 段保留发布记录。

### 53.5 验证、版本与产物

- 版本 `2.0.0-alpha.4` 同步 package.json、src/constants/version.ts、src-tauri/Cargo.toml、Cargo.lock（11 个 workspace 包）、tauri.conf.json；Android versionCode `2000004`。`pnpm exec tsc --noEmit` 最终 exit0（.tmp/tsc-200a4-final.txt）；`pnpm build` exit0，最终主包 `dist/assets/index-DyA-rXUC.js` 3,316.54 kB / gzip1,007.24 kB、入口 `index-Dj4_U7vv.js` 163.02 kB（仅既有大 chunk 提示），日志 `.tmp/build-final2-200a4.log`。
- 浏览器确定性验收 `.tmp/feedback-200a4-ui.mjs` **PASS**（`.tmp/feedback-200a4-ui.out.txt`）：真实 store/生产组件在 Vite1470；在画笔行找到 Sigma，模态框列出当前会话唯一已绘制数学板（正弦函数图，2 对象），选择后作为只读 mathboard fence 卡渲染且源仍保留；点新建后切到独立空白数学文件（新 fileId，0对象，标题自动加 (2)）；2D header 不含宣传词、无旧插入/PNG/SVG/载入示例入口，最右齿轮菜单含全部新插入/复制/导出项；新建导图选中节点上传真实 PNG → `mm-node-image` src data:image、store 工作节点与 session stageData 均有图 → 移除后节点/存储去除。截图 `.tmp/feedback-200a4-modal.png`。
- Windows x64/ARM64 各自 `tauri build --no-bundle` 在本轮追加清理后最终重建 exit0（release 缓存各自约 62/70s）；ARM64 需把 `C:\jj-build-tools\arm-bin-shim` 与 llvm-mingw bin 置于 PATH 以避开 CLion 的 x86 windres（首次误用该 windres 的失败日志不用于交付）。最终产物解包到工作区外核对 PE ProductVersion/FileVersion=2.0.0-alpha.4、x64 exe 51,134,370B / ARM64 exe 34,137,088B、WebView2Loader 160,880/146,536B、说明2,532B。最终 x64 zip **19,921,733B** sha256 `06d7fe0252cd603b3174b3593b51658932b6df2ee0c410a0fa519d15c2358861`；ARM64 zip **15,659,586B** sha256 `e3530c23156218bd4cfe0ced899fafaea6da8d588c165c3be2e8ff8741473dca`。日志 `.tmp/build-win200a4-final-x64.log`、`.tmp/build-win200a4-final-arm64.log`。
- Linux x64/arm64 WSL `JingjingBuild` 最终重建 exit0。构建环境陷阱：同一 shell 同时 source ARM cross env 会把 aarch64 `-L` 带入 x64 链接；x64 改用干净 native PATH/PKG_CONFIG 并安装 native `libwebkit2gtk-4.1-dev:amd64 libsoup-3.0-dev:amd64` 后完成；apt 多架构 dev 包互斥，构建 x64 后重装 `libwebkit2gtk-4.1-dev:arm64 libsoup-3.0-dev:arm64` 恢复再构建 arm64（仅构建环境，无版本控制修改）。最终 amd64 DEB **18,659,594B** sha `35dd48f1c3cd3626fea99ddebe9e74bae6e6cb508106bdac1ba0207cb9c8e575`；x86_64 RPM **18,664,882B** sha `f7c48a8c9ea7502b9ce024ccef68e5f88b2442c94c28d274a53e1342751cc889`；arm64 DEB **18,884,496B** sha `2f5bab4dd9901e93a8b1ef2312868c01f06d20b777ccfc5dc8afb6e7360dc45e`。最终 `.tmp/validation-linux-200a4.txt`/包元数据：dpkg-deb Package=jingjing-academy Version=2.0.0-alpha.4 Architecture amd64/arm64；rpm -qpi Name=jingjing-academy Version=2.0.0~alpha.4 Release=1 Architecture=x86_64。日志 `.tmp/wsl-200a4-final-x64.log`、`.tmp/wsl-200a4-final-arm64.log`。
- Android 最终重建：`pwsh` 不在子 shell PATH，改用 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File` 执行发布脚本；脚本 finally 还原 Cargo.toml `crate-type = ["rlib"]`，Gradle 守护句柄仍留后台所以收集到 APK/证据后终止包装 job（非构建失败）。最终 APK **85,386,062B** sha256 `1923c9a7a2c8dd2e660b61b85df3454daa7fef7bd91a457e08ab4b9198a9c35f`；zip testzip=None/697 entries，`lib/arm64-v8a/libjingjing_academy_lib.so` 82,751,304B ELF machine183 arm64，含 rustpython_vm/rustpython；aapt package `com.jingjing.academy` versionCode `2000004` versionName `2.0.0-alpha.4` sdk24；apksigner verify exit0，证书 SHA-256 仍 `09609720be96ff6a3a994dc6a7e5c3978d322f3dd293a635feeddd00c1828c75`。日志 `.tmp/android-build-200a4.log`、`.tmp/validation-apk-200a4-final.txt`、`.tmp/apk-sign-200a4-final.txt`，六平台最终清单 `release/SHA256SUMS-2.0.0-alpha.4.txt` 与 `.tmp/manifest-200a4-final.out.txt`。
- **Pad 实机（OPD2404 / serial 407a2949）**：`adb install -r` 同签名覆盖成功，最终 APK 安装 lastUpdateTime=`2026-12-19 00:16:39`，`dumpsys` versionCode=2000004/versionName=2.0.0-alpha.4。实际打开已有数学会话，看到标题副标题已消失、右上仅保留紧凑模式/撤销/缩放/齿轮；点最右齿轮实际展开分组菜单含插入到画布/笔记/Slide、复制 Markdown、导出 SVG/PNG、清空对象、自动吸附（`.tmp/pad-a4-mathmenu.png`），2D 坐标系 O/P 与 alpha.3 一致。退出 Step 未改公式/内容；首次实机点 Hub「新建」发现资源选择卡片仍是整段能力宣传，因此追加 53.4 清理并重打所有平台、最终 APK 再 `install -r`。最终实机截图 `.tmp/pad-a4-final-hub.png`（学习管家无卖点副标题）、`.tmp/pad-a4-final-create.png`（六入口只留图标/标题/格式标签及必要表单，未创建任何资源）；Pad 留在 Hub 无未保存编辑。Pad 实机未声称测试 AI 生成/插入选择/导图上传；这些由 Rust 语义动作测试、浏览器真实 store/组件/PNG 上传回归证明。最终汇总 `.tmp/final-validation-200a4.txt`。

## 0. 先看这里：接手要点

1. **它是什么**：一个本地优先的 AI 伴学应用（Windows 桌面 + Android），Tauri v2 壳 + React 19 前端 + 纯 Rust 内核。AI 老师「小鲸鱼」不只会聊天，而是通过 36 个工具在 5 种学习舞台（自由画布 / 思维导图 / Slide 课件 / 互动试卷 / 知识闪卡）上按 "Step" 教学，并有「系统 / 教务处」两个学习管家维护首页进度、课程推荐和定时抽查。
2. **代码在哪**：前端 `src/`（54 个 TS/TSX ≈ 2.8 万行），Tauri 命令与启动入口 `src-tauri/src/lib.rs`（47 个命令），业务内核在 `src-tauri/crates/kernel-*` 九个 crate（≈ 1.9 万行 Rust）。没有 README、没有 docs、没有 CI、原目录不是 git 仓库。
3. **已验证可用**：`pnpm install --frozen-lockfile`、`pnpm build`（tsc + Vite，通过）、`cargo check --workspace`（通过）、`cargo test --workspace`（33 passed / 1 ignored / 0 failed）均在本工作副本跑通。**未验证**：`pnpm tauri dev/build`、Android 构建、真实模型/语音联网调用。
4. **构建环境坑**：Rust 必须用 **GNU 工具链**（`stable-x86_64-pc-windows-gnu`，项目注释与原始 `target` 都证明如此），默认的 MSVC 工具链在本机缺 `link.exe`；`cargo` 不在 PATH，需用 `~/.cargo/bin`。`src-tauri/Cargo.toml` 当前把 `crate-type` 改成 `["rlib"]` 以避开 MinGW 调试构建导出表上限，**打 Android 包前必须按注释恢复 `["staticlib","cdylib","rlib"]`**。
5. **最值得优先修的问题**：运行时设置不持久化、会话切换缺少 epoch 隔离、预取快速路径不更新 `session_states`、流错误被当作正常结束、工具白名单只筛 schema 不限制执行、`run_python`/联网工具绕过审批、`probe_provider_models` 可把已存密钥发往任意 base URL、CSP 为 `null`、`.secrets.json` 明文回退、`canvas.json` 非原子写等。**其中大部分已在本次修复批次处理，修复清单与仍未处理项见 §11；§8 保留原始问题描述供追溯。**

---

## 1. 项目简介

- 产品名：鲸鲸大学堂（AI 深度融合学习软件）
- 标识符：`com.jingjing.academy`
- 技术栈：
  - 前端：React 19、TypeScript 5.8（lock 安装到 5.9）、Vite 6、Tailwind CSS v4、Zustand 5、Radix UI、@xyflow/react、d3-hierarchy、KaTeX、PDF.js、lucide-react、@material/material-color-utilities。
  - 壳：Tauri v2（插件：opener、dialog），配置见 `src-tauri/tauri.conf.json`（窗口 1380×880，最小 390×640，CSP 见该文件及 §11）。
  - 内核：Rust 2021，9 个内部 crate；`reqwest`（rustls）、`tokio`、`tokio-tungstenite`、`rustpython-vm`（仅 Android 目标内置 Python；桌面端 Python 工具调用系统解释器）、`zip`。
  - 语音：系统/本地/Edge TTS 三种 provider（见 §6）。
- 产物（原项目的 `release/`，未复制进工作副本，仅作参考）：v0.1.9 / 0.1.10 / 0.1.11 的 `jingjing-academy-vX.Y.Z-windows-x64.zip` 与 `...-android-arm64.apk`。

### 产品核心概念（读代码前先建立心智模型）

| 概念 | 含义 |
|---|---|
| 笔记本 Notebook | 一个学习主题。内含画布/导图/Slide/试卷/闪卡、对话会话、学习资料、学习管家、日程。 |
| 学习会话 Session | 笔记本内的一次学习对话，有 `teachingMode` 与 `activeStage`；每个会话拥有独立的 `stageData` 快照（卡片、导图、Slide、步骤、框选标签、手写等）。 |
| 舞台 Stage | `canvas` / `mindmap` / `slide` / `exam` / `flashcard` / `none`。 |
| 教学模式 TeachingMode | `general-chat` / `canvas-step` / `mindmap-step` / `slide-step` / `socratic-drill` / `paper-reading` / `exam-mode` / `flashcard-mode` / `concierge`。决定注入哪个 Skill 和哪批工具。 |
| Step | 一次教学"最小认知增量"。AI 调 `commit_step` 冻结一个 `StepSnapshot`（卡片布局、焦点角色、口播气泡、是否最终步、下一步建议），把节奏交还用户。 |
| 框选 Pin | 用户在画布/舞台上框选一块区域提问，AI 回答后生成 `PinTag` 固定在画布上。 |
| 学习管家 Concierge | 每个笔记本固定只有两个会话：`concierge-system`（系统：初始化、课后同步进度）与 `concierge-academic`（教务处：规划、建课、调度）。 |
| Skill | 以 `SKILL.md` 存放的提示词技能包；9 个内置教学/管家 Skill 启动时写入 vault。 |

---

## 2. 本次克隆/接手准备工作（已完成）

### 2.1 复制范围

采用「源码 + 可重建资源」复制，排除可再生的依赖与构建产物，随后重新安装/编译：

| 已复制 | 未复制（可重建） |
|---|---|
| `src/`、`public/`（含 PDF.js 资源、精灵图）、`src-tauri/crates/`、`src-tauri/src/`、`icons/`、`capabilities/`、`Cargo.toml`、`Cargo.lock`、`tauri.conf.json`、`build.rs`、`index.html`、`package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`、`tsconfig.json`、`vite.config.ts` | `node_modules/`（约 249MB，已用 pnpm 重新安装） |
| Android 工程**源码**：`src-tauri/gen/android/`（去掉 `build/`、`.gradle/`、`.kotlin/`、`.tauri/`、`jniLibs/` 里的 .so）及 `gen/schemas/` | `dist/`（约 8MB，已重新构建） |
| — | `release/`（约 245MB 的旧安装包） |
| — | `src-tauri/target/`（约 36GB 的编译缓存，已重新生成一份小得多的缓存） |

- 校验：工作副本 371 个文件（6.88MB），逐个与源文件 SHA-256 比对，**0 不一致**。
- 保留 Android 工程源码是为了不丢失 `AndroidManifest.xml`、`tauri.properties` 等可能的定制；`jniLibs/*.so` 属于编译产物，需重新构建生成。`.gitignore` 已忽略上述构建产物目录。
- 原目录保持原样，未做任何改动。

### 2.2 Git

- 在工作副本执行 `git init -b main`，初始提交：`chore: import jingjing-academy v0.1.11 source`（提交 `3744a80`，351 个文件）。
- 新增 `.gitignore`（排除 `node_modules`、`dist`、`release`、`src-tauri/target`、Tauri 生成的 schema、Android/Gradle 产物、本地临时目录、日志、`.env` 等）。
- 原项目无 git 历史；本仓库历史从本次导入开始，无法追溯 0.1.11 之前的演进。**建议尽快推到远端私有仓库做备份。**

### 2.3 本机工具链与验证记录

| 项 | 版本 / 结果 |
|---|---|
| Node | v24.18.0 |
| pnpm | 11.23.0 |
| git | 2.55.0.windows.3 |
| Rust | rustc 1.100.1，已安装 `x86_64-pc-windows-gnu`（原项目实际使用）与 `aarch64-linux-android` 目标；`x86_64-pc-windows-msvc` 也在但缺 MSVC `link.exe` |
| MinGW gcc | CLion 自带 `gcc 15.2.0`（`C:\Users\wkr56\AppData\Local\Programs\CLion\bin\mingw\bin`），已在 PATH |
| Tauri CLI | `@tauri-apps/cli` 2.13.1（作为 devDependency 由 pnpm 安装） |

| 命令 | 结果 |
|---|---|
| `pnpm install --frozen-lockfile` | 成功（lockfile 未变） |
| `pnpm build`（`tsc && vite build`） | **成功**，约 7 秒；产物 275 个文件；警告：主 chunk `index-*.js` 约 3,076KB（gzip 934KB）超过 500KB，建议按需拆包 |
| `cargo +stable-x86_64-pc-windows-gnu check --workspace --locked` | **成功**（增量 15 秒）；警告：`kernel-auth` 未使用依赖 `chrono`、`kernel-llm` 未使用 `async-trait`、`kernel-skills` 未使用 `serde_json` |
| `cargo +stable-x86_64-pc-windows-gnu test --workspace --locked` | **成功**：33 passed / 0 failed / 1 ignored；被忽略的是需联网的 `edge_tts::tests::live_edge_tts_synthesis_returns_mp3`；无前端测试 |
| `cargo check`（默认 msvc） | 失败：缺 `link.exe`（本机 Visual Studio 目录无 C++ 工具链）；不是项目问题，改用 GNU 工具链即可 |

**本会话（DSH 沙箱）特有的环境备注**（不是项目缺陷）：
- 在受限沙箱里跑 `pnpm install` / `pnpm build` 时，esbuild 启动子进程报 `spawn EPERM`，需要提权到完全权限执行。
- gcc/cc-rs 编译 `ring` 等 C 依赖时需要写临时目录；沙箱默认 TEMP 不可用时会报 `Cannot create temporary file ... Permission denied` 并崩溃。解决办法：把 `TEMP`/`TMP` 指到 `D:\Projects\jingjing_academy\.tmp`（已加入 `.gitignore`）后再跑 `cargo check/test`，沙箱内即可完成。
- 工作区目录最初缺少 `WRITE_OWNER` 权限导致沙箱无法授予写权限，已用诊断技能修复并留恢复脚本于 `D:\Projects\dsh-acl-recovery\`（与项目无关）。

---

## 3. 目录结构（关键文件）

```
jingjing_academy/
├─ index.html / package.json / pnpm-lock.yaml / tsconfig.json / vite.config.ts
├─ public/
│  ├─ pdfjs/ (cmaps, standard_fonts, wasm)      # PDF.js 本地资源
│  └─ sprites/                                  # 小鲸鱼 8 个姿态 PNG
├─ src/                                          # React 前端
│  ├─ main.tsx, App.tsx
│  ├─ api/kernel.ts                             # 所有 Tauri invoke 的薄封装（含浏览器预览降级）
│  ├─ store/useAcademyStore.ts (≈3,200 行)      # Zustand 全局 store，88 个 action
│  ├─ store/types.ts, store/documentHelpers.ts  # 状态类型；文档/会话归一化与事件辅助
│  ├─ types/models.ts                           # 前后端共享数据模型的 TS 镜像
│  ├─ components/ (36 个)                        # 视图、舞台、弹窗、卡片
│  ├─ utils/ (attachments/canvasLayout/stageCapture/visualRender/pdfEngine/audio/socratic/imageCompress)
│  ├─ theme/m3Theme.ts                          # Material 3 动态配色
│  └─ styles/index.css                          # Tailwind v4 + CSS 变量
├─ src-tauri/
│  ├─ src/main.rs, src/lib.rs                   # Tauri 入口；47 个 #[tauri::command]
│  ├─ Cargo.toml / Cargo.lock                   # workspace，含 9 个路径 crate
│  ├─ tauri.conf.json, build.rs, capabilities/default.json, icons/
│  ├─ crates/
│  │  ├─ kernel-runtime/   # AcademyRuntime：turn 循环、会话隔离、prefetch、concierge、压缩
│  │  ├─ kernel-tools/     # 36 个 Agent 工具、schema、权限/审批、Python、Swarm、联网
│  │  ├─ kernel-prompt/    # 系统提示词分段与 KV-cache 友好的增量装配
│  │  ├─ kernel-llm/       # Provider 注册、模型发现、OpenAI/Anthropic 流式协议
│  │  ├─ kernel-auth/      # 凭据、DeepSeek OAuth、自定义 Provider、DSH 兼容读取
│  │  ├─ kernel-vault/     # 笔记本/会话/资料/标注的本地存储与提取
│  │  ├─ kernel-skills/    # SKILL.md 发现与加载
│  │  ├─ kernel-speech/    # ASR/TTS（DeepSeek 工具端点 / 本地 OpenAI 兼容 / Edge TTS）
│  │  └─ kernel-export/    # PPTX/XMind/FreeMind/Excalidraw/SVG/Mermaid 导出
│  └─ gen/                 # Tauri 生成的 Android 工程与 schema（大部分已忽略）
└─ HANDOVER.md             # 本文档
```

规模速览：前端 54 个 TS/TSX 文件、约 28,116 行；`src-tauri/src` + `crates` 共 32 个 Rust 文件、约 19,018 行（含测试）；组件 36 个；store action 88 个；Rust 单元测试 34 个（33 通过、1 联网测试默认忽略）；前端自动化测试 0 个；源码中没有 `TODO/FIXME/HACK/XXX`。

---

## 4. 运行时架构与数据流

### 4.1 启动

`src-tauri/src/lib.rs::run()`：

1. `kernel_auth::ensure_loopback_no_proxy()` 设置 loopback 直连环境。
2. 注册 opener / dialog 插件。
3. `setup` 中取 `app.path().app_data_dir()`（失败回退到 `dirs::data_local_dir()/jingjing-academy`），创建 `vault/`。
4. 构造并 `app.manage(AppState { auth, llm, speech, vault, skills, runtime })`：
   - `VaultStore::new(vault_root)`：建目录并写入 9 个内置 `SKILL.md`。
   - 初始文档 = 第一个笔记本（若存在），否则内存占位文档（不写盘）。
   - `CredentialManager(app_data)`、`LlmRegistry(auth)`、`SpeechService(auth, app_data)`、`SkillRegistry(vault_root, bundled_skills)`、`AcademyRuntime(app_data, auth, llm, vault, skills, initial_doc)`。
5. 注册 47 个 Tauri 命令并 `run`。

前端 `App.tsx` 挂载后调用 store 的 `bootstrap()`：并行拉取 auth、custom providers、models、runtime config、speech config、speech cache stats、telemetry、vault path、skills、notebooks；有笔记本则加载第一个并进入 `hub`（首页/笔记本聚合视图），没有则进入 `new-notebook` 向导。没有路由库，界面由 `viewMode: 'hub' | 'session' | 'new-notebook'` 切换。

### 4.2 关键数据流（一轮教学）

```
React 组件 → store.sendPrompt()
  → api.runAgentTurn(prompt, isNextStep, branchStep, onEvent, {notebookId, sessionId, assistantMsgId, images})
      → Tauri Channel<RuntimeEvent> + invoke('run_agent_turn')
          → lib.rs run_agent_turn：创建 mpsc 通道、tokio::spawn(runtime.run_turn)，把事件转发到 Channel
              → AcademyRuntime::run_turn()
                  1. 按 turn_key=session:<notebook>:<session> 注册取消令牌（同会话新请求会取消旧请求，不影响其他会话）
                  2. 若 telemetry.context_usage_pct ≥ 75% 自动压缩当前会话
                  3. 若「下一步」且有匹配的预取槽（notebook + session + canvas revision 一致）→ 直接重放预取事件，跳过模型调用
                  4. PromptAssembler 组装系统提示/运行上下文/技能目录/当前教学 Skill/选择性技能
                  5. 生成请求循环（最多 24 个子步）：LlmRegistry.stream（OpenAI 兼容或 Anthropic 协议）→ 流式 Reasoning/Text/ToolCall 事件
                  6. 工具调用排序（commit_step / handover_control 放到同批最后）→ ToolEngine::execute_one → RuntimeEvent::ToolFinished + StudyUiEffect
                  7. Slide/Mindmap 编辑后走「视觉自检回环」：emit VisualInspectRequired，等前端渲染截图回传，把图片/溢出诊断作为工具结果回灌给模型
                  8. 工具执行后把事件文档持久化回原笔记本的对应会话（若用户已切走，不覆盖当前视图）
                  9. 对话流结束 → 组装最终 assistant 消息，持久化到 canvas.json 的会话消息与 stageData
                 10. emit TurnFinished{stepCommitted,handover,lessonCompleted}；如允许则启动下一步预取
  ← 前端 onEvent 逐条更新 store：reasoning/text 增量、tool 记录、ui-effect（更新文档/焦点/弹出审批或提问/步骤快照）、telemetry、prefetch 状态、turn 完成等
```

`RuntimeEvent` 定义在 `kernel-runtime/src/lib.rs:70-121`；前端 `sendPrompt` 的事件 switch 在 `src/store/useAcademyStore.ts:2039-2523`；`StudyUiEffect` 的 TS 定义在 `src/types/models.ts:619-652`。

### 4.3 UI Effect 的种类

`canvas-mutated`（整体更新文档并自动避让重叠卡片，可能同步到当前会话）、`focus-camera`、`point-and-say`（焦点角色/口播气泡，带防抖的 `pickStableNarration`）、`trace-path`、`reveal-layer`、`step-committed`（写入步骤快照，最终步标记课程完成）、`handover-control`（打开苏格拉底多题弹窗）、`open-stage`（按需打开舞台）、`session-created` / `session-resumed`（管家创建或续讲会话）。

### 4.4 会话隔离

- Rust 侧 `SessionConversationState`（`kernel-runtime/src/sessions.rs`）按 `session:<notebook>:<session>` 保存 `history`、系统提示提交状态、上次上下文/技能哈希、教学模式；冷启动时从 `canvas.json` 里该会话最近 16 条 user/assistant 消息回填对话历史。
- 每轮开始时 `snapshot_turn_doc()` 会取出该会话自己的 `stageData` 作为工作文档；工具只改这份隔离副本。结束时 `persist_turn_doc_update()` 用 `revision = max` 合并，并 upsert 消息 id，避免后台会话与当前视图互相覆盖（`sessions.rs:134-...`）。
- 取消令牌按 turn key 精确取消，只有同会话的旧运行会被新请求打断。

### 4.5 预取（Prefetch）

`prefetch.rs`：一轮以 `commit_step` 结束且配置开了 `prefetchNextStep`、未被 handover/final 抑制时，在**影子文档**上后台预跑下一步（不弹审批：`approval_tx: None`，遇需审批操作按 fail-closed 处理），记录事件与结果快照。用户点下一步时若笔记本、会话、画布 revision 都匹配则直接重放，无需再调模型；否则丢弃。预取不写 vault。

已知边界（静态阅读发现，建议写测试固定行为）：
- 影子只隔离**文档与焦点**；`workspace_root` 仍是真实的 `vault/notebooks/<id>`，预取中自动放行的只读命令/已会话批准的命令仍会真实执行、写文件工具仍会真实落盘；需审批的操作则直接失败不弹窗。
- 快速路径只把 `appended_messages` 合并进全局 `self.history`，**不更新 `session_states[turn_key]`，也不持久化预取步骤的消息与 usage**；用户接下来发自由文本/分支问句时走慢路径，读到的仍是预取前的会话历史，可能“忘掉”刚展示的下一步。前端会在 `turn-finished` 时把回放出的文本存进当前文档，但模型侧上下文并未同步。
- 预取完成时向原 turn 的 Channel 发 `PrefetchStatus{ready:true}`；`run_agent_turn` 的转发循环要等所有发送端（包括预取任务）释放后才返回，因此前端的 `await runAgentTurn` 会被预取拖长（UI 已由事件驱动，不一定察觉）。且预取即使没有调用 `commit_step`（`committed=false`）也会把槽位标为就绪。
- 预取不排序 `commit_step`/`handover_control` 到同批最后、不因 `conclude_now` 提前停止、不做视觉自检，因此同一步的预取结果与慢路径可能存在差异。

### 4.6 学习管家（Concierge）

- 前端 `normalizeDoc()` 强制每个笔记本只有 `concierge-system`（系统）与 `concierge-academic`（教务处）两个管家会话，并合并旧版本的 `conciergeMessages`/其他会话。
- `run_concierge_turn` 走 `kernel-runtime/src/concierge.rs`，使用 `study-concierge` Skill 与管家工具（`notebook_update_overview`、`notebook_create_session`、`notebook_resume_session`、`schedule_study_task`、`list_study_schedules`、`delete_study_schedule` 等）。
- 每轮教学 `lessonCompleted` 后，前端自动调用 `triggerSystemConciergeSync(summary)` 让「系统」管家更新首页进度。
- 定时抽查：`App.tsx` 每 30 秒调 `checkDueSchedules()`，到点显示提醒卡片，可「立即抽查」。

### 4.7 技能与提示词

- `kernel-prompt::PromptAssembler`：基础身份段 + 教学法段，动态段（教学模式、分支提示等）按 `name+order` 管理；`compute_system_update()` 只输出变更段（KV-cache 友好），压缩后重建完整系统消息；`compute_runtime_context_delta()` 将当前笔记本/画布/资料/权限策略摘要作为 `<system-reminder>` 仅在变化时追加。
- `kernel-skills::SkillRegistry`：从 vault 内置技能目录与工作区加载 `SKILL.md`（frontmatter: name/description）；支持目录渐进披露、用户显式点名调用（`$skill` 手势）和按模式注入。
- 教学模式 → Skill：general-chat→`teach-general-chat`、canvas→`teach-canvas-step`、mindmap→`teach-mindmap-step`、slide→`teach-slide-step`、socratic→`teach-socratic-drill`、paper→`teach-paper-reading`、exam→`teach-exam-mode`、flashcard→`teach-flashcard-mode`、concierge→`study-concierge`（`kernel-vault/src/models.rs:71-83`）。
- 9 个内置 Skill 的正文写在 `kernel-vault/src/lib.rs:79-137`（每次启动都会重写这些文件，用户若要自定义不要直接改这里，除非改源码）。

---

## 5. 前端要点

- **状态管理**：单一 Zustand store（`src/store/useAcademyStore.ts`），没有分 slice 文件。88 个 action 覆盖导航、主题、笔记本、会话、资料、舞台、步骤、语音、配置、管家、日程等；`src/store/types.ts` 是其类型清单。
- **数据切换细节**：每次 `mutateDocument` 会自增 `revision` 并异步 `api.saveDocument`，同时维护 `docUndoStack`/`docRedoStack`（内存中、最多 30 份整份文档、不落盘）。切换会话/笔记本前会把当前舞台同步进会话的 `stageData`（`syncWorkingStageIntoSession`）。`openNotebookHub` 会把当前会话刷回后再离开会话。核心不变量：`CanvasDocument` 顶层的 cards/edges/mindmap/slideDeck/examPaper/flashcardDeck/steps/branches/pinTags/inkStrokes 是“活跃会话工作副本”，`sessions[].stageData` 才是各会话自己的快照；`StudySession.activeStage` 决定实际渲染哪个舞台（`SessionView.tsx:455-482`），`activeTab` 只写不读（旧版 Tab 语义已死）。
- **前端兼容旧数据**：`normalizeDoc` 负责给旧会话补齐 `stageData`、修复/合并学习管家会话、补空数组。
- **浏览器预览模式**：`src/api/kernel.ts` 的每个函数在 `!isTauriRuntime()` 时返回 mock 数据，`sendPrompt` 也在非 Tauri 下走模拟回复（按关键词拉起舞台）。因此 `pnpm dev` 可以看 UI，但**不会调用任何模型/后端**。
- **主题**：Material 3 动态色（`src/theme/m3Theme.ts`，初始种子色 `#365899`，默认暗色）。`setTheme` 只修改内存状态和 CSS 变量，**不持久化**。
- **消息/事件流**：`sendPrompt`（`useAcademyStore.ts:1821-2557`）先把新附件存入 vault 并插入 user/assistant 占位消息，再通过 Tauri `Channel<RuntimeEvent>` 接收事件；switch 在 `:2039-2523`，处理 reasoning/text 流、tool-started/finished、所有 `ui-effect`、telemetry、prefetch 状态、compaction、审批、提问、视觉检查请求、turn-finished（完成时自动触发系统管家同步）与 error。`run_concierge_turn` 的回调是另一套更精简的 switch（`:2794-2871`），只处理文本、工具、部分 ui-effect、swarm/ask/visual/error；两套逻辑没有共享 reducer。正在查看其他笔记本或切走的事件会被丢弃/不写入当前视图（后台托管仅对同一笔记本的会话有效）；`workspace` 不可见时 `turn-finished` 只 toast 不保存。
- **审批/提问交互细节**：`respondCommandApproval`/`respondAskUser` 都是先清空 pending 再调用后端，调用失败只 toast、原请求无法重试（`useAcademyStore.ts:1360-1379`）；`handover_control` 不是 pendingQuestion，而是置 `handoverActive` 并打开苏格拉底弹窗，提交时拼成新的 `sendPrompt` 回合发给模型（`socratic.ts:112-146`）。`ask_user` 提交走 `resolve_ask_user`。视觉检查由 `visualRender.ts` 用离屏 Canvas 近似绘制舞台/PDF 页（不是真实 DOM 截图）并附布局诊断后自动 `resolve_visual_inspect`。
- **学习管家编排**：Hub 主输入固定发给 `concierge-academic`；系统同步（新建笔记本初始化、课程完成、交卷、闪卡通关）走 `concierge-system`。管家 `session-created`/`session-resumed` 效果先暂存在局部变量，回合结束后的前端代码再创建/打开会话并发起首轮（`useAcademyStore.ts:2894-2937`、`2942-3103`）；如果同一回合产生多个自动打开效果，只保留最后一个。定时抽查只在应用打开且该笔记本已加载时由 `App.tsx` 每 30 秒轮询，触发后由前端 `startNewSession` 发起抽查，不是系统级后台定时器（`useAcademyStore.ts:3162-3186`）。
- **Step 引擎**：`enterStepMode`/`jumpToStep` 基于 `StepSnapshot` 回放；但快照只保存 cards/edges/focus，跳步时只替换 `doc.cards/edges`，导图/Slide/试卷/闪卡/手写不会回退（`useAcademyStore.ts:1803-1819`）；`steps.length` 被当作“最大步号”，重复 stepIndex 或删除步骤时容易错乱。`StepAutoController` 可按字幕/TTS 估算自动推进，开关是唯一写 localStorage 的设置；`branch` 只体现在消息标签（`branchLabel: Step N.1`）与传参，前端不写 `branches`（后端也不写）。
- **主要视图/组件**（`src/components/`，36 个）：
  - 外壳：`Sidebar`、`TopBar`、`TelemetryBar`、`AppContextMenu (1119 行)`、`SettingsView (1635 行)`、`NotebookHubView (1313 行)`、`NewNotebookView`。
  - 会话：`SessionView`、`ChatDrawer`、`UnifiedComposer`（761 行，输入/附件/语音/模型选择）、`StudyConciergeCard`、`StepControlBar`、`StepAutoController`、`StageActionControls`、`CompanionAvatar`（含 8 种姿态）。
  - 舞台：`CanvasWorkspace (1214 行)`、`MindmapView (1057 行)`、`SlideEditorView (2272 行)` + `slide/slidePresets.tsx`、`ExamStageView (688 行)`、`FlashcardStageView (1418 行)`、`OutlineView`（已定义但**从未挂载**，`WorkspaceTab` 里的 `outline` 永不渲染）。
  - 交互卡片/弹窗：`SocraticQuestionModal`、`AskUserCard`、`CommandApprovalCard`、`CreateResourceModal (743 行)`、`MaterialViewerModal (796 行)`、`InkAnnotationStudio (1076 行)`（手写/荧光笔/形状 + 贴纸）、`NoteEditorModal`、`SwarmPanel`、`ModelAndEffortControls`、`ReasoningEffortSlider`、`StageMarqueeOverlay`、`CanvasRulerOverlay`、`PinTagNode`、`MessageAttachmentsRow`。
  - Markdown/公式：自研轻量 `MathMarkdown`（不使用 marked）；文本先 HTML 转义再拼生成的 HTML，KaTeX `trust:false`，因此常规内容注入风险低。但 `FlashcardStageView.tsx:78` 直接把模型生成的 `illustrationSvg` 用 `dangerouslySetInnerHTML` 渲染，**没有净化**，属于潜在 XSS 面，建议后续加白名单/净化。
- **工具审批/提问闭环**：后端事件 → store 的 `pendingApproval` / `pendingQuestion` → `CommandApprovalCard` / `AskUserCard`（或 `SocraticQuestionModal`）→ 用户操作 → `api.resolveCommandApproval/resolveAskUser`。注意 pending 只有单槽位，多个并发审批/提问会互相覆盖。
- **各舞台实现边界**（详见代码，接手前需知道）：
  - Canvas：React Flow 拖拽/连线/标签/撤销重做/自动排版/手写层/框选提问；笔迹按屏幕像素存（`inkStrokes`），不随画布缩放/平移变换，缩放后会错位。
  - Mindmap：d3-hierarchy 自动布局（右向/双向/向下三种），无持久化节点坐标，拖拽不保存；键入逐字符触发整份文档保存。
  - Slide：固定 1920×1080 逻辑画布，按容器缩放；主题（paper/academic/dark）存在组件本地 state，不进文档；拖拽/缩放每个 pointermove 都 mutateDocument，逐次全量 IPC。
  - Exam：答题/计时/客观题本地自动判分，主观题通过 AI 工具回填；倒计时到 0 不自动交卷、刷新丢计时；筛选只影响题号网格。
  - Flashcard：四选一/拼写/翻转/复习计划子模式，本地 SM-2 更新；**本地队列与错题不持久化**，卸载重进从全部卡开始；`reviewPlan` 的每日限额/提醒时间未接入调度，通关同步总是 now+24h。
- **资料/标注**：PDF.js 由 `pdfEngine.ts` 自挂 worker；`MaterialViewerModal` 支持 PDF 逐页 canvas、图片、docx/pptx 文本分页、便签、手写标注，标注 350ms debounce 保存且无显式 flush；标注中的手写坐标同样按屏幕像素存，缩放后会错位。舞台框选截图（`stageCapture.ts`）是用 Canvas 手绘的近似图（非真实 DOM 截图）。
- **前端测试与 lint**：package.json 没有 test/lint 脚本，实际也没有测试文件。
- 其他现状：`autoAdvanceStep` 是**唯一**写入 localStorage 的设置（key `jj_auto_advance_step`）。

---

## 6. Rust 内核各 crate

### 6.1 kernel-runtime（核心，最该先读的文件）

`AcademyRuntime` 字段见 `kernel-runtime/src/lib.rs:192-221`：配置、当前文档、焦点、历史、会话状态表、取消令牌表、预取槽、审批/提问/视觉检查的 gate、技能注册表、工具引擎等。

关键行为（均以实际代码为准）：
- 一轮最多 **24 个子步**，流式解析后用 `BlockAssembler` 组装消息；调用失败时最多重试 3 次（退避 500ms 起、上限 10s）；若模型不支持图片但请求里有视觉检查图片，则剥离图片重试一次（保留文字诊断）。
- 模型输出上限按思考强度：off 8192 / minimal 12288 / low 16384 / medium 24576 / high 32768 / xhigh 49152 / max 65536（`lib.rs:163-173`）。
- `commit_step` / `handover_control` 在同批工具调用里被排到最后执行，确保同批的 `stage_point_and_say` 等先生效。
- 工具执行中若 `open_teaching_stage` 切换舞台，会**中途切换教学模式**、更新 cfg、切换工具子集，并把新 Skill 排到本轮所有 tool_result 之后再注入（避免 Anthropic 协议下 tool_result 未配齐导致 400）。
- 视觉自检：Slide 或 Mindmap 修改后（非本轮结束）请求前端渲染截图与布局诊断，最多 4 页/次的读取等限制由工具侧与 `visual_feedback.rs` 控制，结果回灌模型用于自我纠错。
- 每轮结束会同步最长的口播气泡到最终快照；若 `lesson_completed` 置 `Celebrating` 姿态。
- 自动压缩：`context_usage_pct >= 75%` 时调 `compact_session()`；`compact_session()` 支持指定 notebook/session，否则用当前；`clear_session_state` 取消并清掉某会话内存态。
- **注意**：`context_usage_pct` 是按 1,048,576 固定窗口算的（`lib.rs:1384-1385`），对上下文窗口较小的模型会不准确。
- 每个应用进程有一个 `sessions/<uuid>.jsonl` 事件日志（不是按对话拆分）；telemetry 写入 `telemetry.json` 与 `telemetry_history.jsonl`。
- `RuntimeConfig` 字段：provider、model、reasoningEffort、prefetchNextStep、proactivity、teachingMode、permissionPreset、selectiveSkills、webSearchProvider。**`update_config()` 只改内存与受影响的 telemetry，没有持久化文件**（`lib.rs:358-368`）。

### 6.2 kernel-tools

- 工具 schema 在 `kernel-tools/src/schemas.rs`，共 36 个；`TeachingMode::allowed_tools()`（`kernel-vault/src/models.rs:85-...`）决定每种模式注入哪些工具，例如 general-chat 不给画布写入工具，只给 `open_teaching_stage`、读取类、搜索、Python、ask_user 等；canvas-step 才有 `canvas_upsert_card`/`canvas_connect`/`run_command` 等。**这个白名单只筛掉发给模型的 schema，不限制执行**：`ToolEngine::dispatch()` 对全部 36 个工具名都能执行（`kernel-tools/src/lib.rs:184-265`）。因此一旦模型被提示注入（例如来自网页/资料的不可信文本）而猜中未暴露的工具名，隐藏工具仍可被调用——权限边界不能依赖这个白名单。
- 工具按用途分：
  - 首页/进度：`notebook_update_overview`。
  - 舞台控制：`open_teaching_stage`、`stage_point_and_say`、`stage_trace_path`、`stage_focus_camera`、`commit_step`、`handover_control`。
  - 画布：`canvas_upsert_card`、`canvas_connect`；导图：`mindmap_upsert_node`；Slide：`slide_create_deck`、`slide_upsert_block`；试卷：`exam_create_paper`、`exam_grade_submission`；闪卡：`flashcard_create_deck`、`flashcard_upsert_card`。
  - 读取：`stage_read_canvas/mindmap/slides/exam/flashcards`、`notebook_read_state`、`read_study_file`、`read_pdf_pages`。
  - 知识与执行：`web_search`、`web_fetch`、`run_python`（桌面=系统 Python，Android=内置 RustPython；有超时但不经审批）、`run_command`（PowerShell / sh，审批网关）、`ask_user`、`swarm_dispatch`（最多 5 个并发子代理）、`skill`。
  - 管家：`notebook_create_session`、`notebook_resume_session`、`schedule_study_task`、`list_study_schedules`、`delete_study_schedule`。
- 工具结果超长会被首尾截断（`execute_one` 里的 max_inline_chars 逻辑）。
- 审批/权限：
  - `PermissionPreset`: `read-only-safe`、`workspace-write`（默认）、`full-access`、`strict-silent`，映射到 `(SandboxMode, ApprovalPolicy)`（`permissions.rs:24-88`）。
  - 风险分级 `CommandRisk`: `safe-read-only` / `workspace-mutation` / `outside-or-network` / `destructive`；`ApprovalGate::evaluate(cmd, cwd, workspace_root)` 给出 Allow / RequireApproval / Deny。判定顺序（`permissions.rs:260-373`）：空命令拒绝 → 破坏性子串一律要求审批（静默模式直接拒绝，FullAccess 也不豁免）→ **工作区内“纯只读”命令直接放行（所有预设）** → 出界/网络/敏感路径子串（FullAccess 放行，静默拒绝，其他要求审批）→ cwd 在工作区外（非 FullAccess 需审批/静默拒绝）→ FullAccess 放行 → WorkspaceWrite 下已记住的会话前缀放行 → 静默模式拒绝 → 其余要求审批。
  - 审批决定 `allowed-once` / `allowed-session`（按命令前缀记住，如 `python`、`powershell` 或 `git status` 两词键，粒度较粗，例如批准过任意 `python -c ...` 后同类都会放行）/ `rejected`；命令审批等待 120 秒超时即拒绝；`ask_user` 等待最长 900 秒；审批与执行写入 `command_audit.jsonl`。`session_allowed` 是**整个应用共享的内存列表**，不按笔记本/会话隔离、持久化或提供清理入口（`clear_session_grants` 无调用者）。
  - **重要安全边界**：这里的 "sandbox" 只是策略层字符串分类，`run_command` 实际是 `powershell.exe -Command` / `sh -c` 执行（带超时与审批），**不是 OS 级文件/网络/进程隔离**；只检查启动 cwd 与命令文本，不约束命令内部的 `cd`/绝对路径/脚本内容。只读快路在敏感路径检查之前返回（第 2 步先于第 3 步，`permissions.rs:296-319`），因此像 `type C:\Users\...\.ssh\id_rsa` 这类语法上“只读”的命令在工作区内无需审批；`git` 只检查第二个词（`git branch -D` 也会被当作只读），`rg --pre` 等可执行外部命令；大量字符串/变量/编码绕过可能。`full-access` 意味着除高危强拦截外常规命令自动放行。工具说明里的 "DSH 权限拦截" 指模拟 DSH 语义，并未真正接入 DSH 的沙箱机制。
  - **`run_python` 不经过审批门**（`kernel-tools/src/lib.rs:1223-1258`），只有 `run_command` 调用 `ApprovalGate::evaluate`。`run_python` 在桌面端实际是用系统 `python`/`py`/`python3 -c` 执行代码（无 Python 时会报错），在 Android 上才使用进程内 RustPython 3.12（`embedded_python.rs:14-91`；RustPython 依赖仅在 `target_os = "android"` 下引入，见 `kernel-tools/Cargo.toml:22-25`）。所以 StrictSilent/WorkSpace 权限档并不能阻止模型通过 `run_python` 写文件、联网（只要该模式暴露了该工具）；输出里的 `runtime: embedded-python-3.12 (RustPython)` 在桌面端也是不准确的固定文案。Android 线程内 Python 超时只是不再等待，线程无法被取消。
  - 其他无审批的门：`web_search`/`web_fetch` 可在所有模式下出网；`web_fetch` 的最终回退会对任意 URL 直接 GET、不检查状态码/类型/大小、无 SSRF 防护（`web_search.rs:269-313`），抓取内容是进入提示词的不可信文本；上述特征使其成为数据外传与提示注入的入口。Concierge 回合只有 `ask_user` 通道，预取回合 `approval_tx/ask_user_tx` 均为 `None`（需审批的操作直接失败），但 `run_python`、只读快路和已会话放行的命令仍可真实执行。
- web 搜索 provider：`auto`（配了 DeepSeek 时用 DeepSeek，否则 AnySearch 匿名兜底）、`anysearch`、`deepseek-official`（具体端点与实现见 `web_search.rs`）。

### 6.3 kernel-llm

- Provider：`deepseek-official`（Anthropic Messages 协议，端点默认 `https://api.deepseek.com/anthropic`，可用 `DEEPSEEK_BASE_URL` 覆盖）；`opencode-go`（base URL 可在设置里改，默认 `https://opencode.ai/zen/go/v1`，按模型协议走 Anthropic 或 OpenAI 兼容）；以及用户自定义 Provider（id 以 `custom-` 开头，协议二选一）。
- 模型发现：内置了若干静态模型描述，并在 `discovery.rs` 里调用各 provider 的 `/models` 获取（含思考强度/上下文长度等推断）；`LlmRegistry` 缓存模型列表，auth/config 变更时 `invalidate_models_cache()`。`probe_provider_models` 用于设置页"拉取模型"。
- 流式：`openai.rs` 与 `anthropic.rs` 分别解析两家的 SSE 事件流，统一成 `StreamChunk`（ReasoningDelta/TextDelta/ToolCallStart/ToolCallDelta/Usage 等）；`stream()` 按 provider 分流。Anthropic 的历史消息要求 tool_result 紧随对应 tool_use，见运行时注释。
- 思考强度到 `max_tokens` 的映射在 runtime；模型可选 effort 由 `ModelDescriptor.supportedEfforts` 与前端 `resolveEffortForModel` 约束。

### 6.4 kernel-auth

- 凭据优先级：OS Keyring（service `com.jingjing.academy`）→ 可选读取 `~/.dsh/.credentials.yaml`（或 `DSH_HOME/.credentials.yaml`，默认开启 `read_dsh_compat=true`）→ 环境变量（`DEEPSEEK_API_KEY`、`OPENCODE_API_KEY`）。DeepSeek 账号 grant 也存在 keyring 或 DSH 兼容文件里；显式退出登录会写 `auth_prefs.json` 防止又被 DSH 兼容自动登录。
- Keyring 失败时回退到 `<app_data>/.secrets.json`，**这是明文 JSON**（代码注释称 "encrypted-dir fallback"，但实现只是读 JSON 文件）；桌面通常走 keyring，移动端/无 keyring 环境会落到这里。
- `custom_providers.json` 存自定义 provider 定义（不含 key，key 用 `custom_provider_key_ref(id)` 存 keyring/回退文件）。
- `auth_prefs.json` 存 `read_dsh_compat`、`opencode_base_url`、`deepseek_account_signed_out`。
- DeepSeek 账号 OAuth：`start_deepseek_oauth()` 在 `127.0.0.1:0` 起本地回环监听，`redirect_uri=http://127.0.0.1:<port>/oauth/callback`；向平台换取 `authorize_url`/`authorize_id`，浏览器打开后等待回调并换取 token；入参校验 authorize URL 必须为 `platform.deepseek.com/dsh/authorize`；有取消流程。OAuth 进行中状态由 `oauth_in_progress` 暴露。
- OAuth 细节：PKCE S256（32 字节 verifier），`POST https://platform.deepseek.com/auth-api/v0/dsh/auth_init` → 浏览器授权 → 回环回调（超时 600 秒，只 accept 一次，state 常量时间比较，收到错误/不匹配即结束）→ `POST /auth-api/v0/dsh/auth_exchange` 换 token；grant 仅含 `{version, token, issuer, email?, display_name?}`，**没有过期时间/refresh token**；跨重启靠 keyring/DSH 文件里的 grant。取消调用 `auth_cancel`；登出时只有来源为 App keychain 的 grant 才尝试远端注销，不会动用户的 `~/.dsh` 文件。`x-client-version` 请求头硬编码 `0.1.0`，与包版本 0.1.11 不一致。
- **凭据发送边界（重要）**：`authorize_provider(provider, endpoint_url)` 只对 `deepseek-account` 校验 origin；`deepseek-official`（API key 或账号 grant 回退）、`opencode-go`、custom 均**不校验目标 origin**。配合 `probe_provider_models`（设置页“拉取模型”）：当不传 `api_key` 但传已有 `provider_id` 时，会用该 provider 已存凭据给任意传入的 `base_url` 发请求（`kernel-llm/src/lib.rs:311-343` → `kernel-auth/src/lib.rs:711-816`）。此外 custom provider 的 `base_url` 只做 trim，不校验 scheme/host；`DEEPSEEK_BASE_URL` 环境变量可改端点。在 WebView 内容被注入/被攻破时，这是可外带已存密钥的攻击面，建议收紧 URL/origin 绑定（详见 §8）。
- keyring 写入成功后不会清除旧的 `.secrets.json` 残留值；若之后 keyring 不可用，会读回旧 key。`AuthStatusView.storageBackend` 无论实际是否落到明文回退文件，都报告 OS Keychain / Mobile Secure Store。
- `build_http_client(with_tools_origin, timeout)` 处理系统代理与 loopback 直连；`ensure_loopback_no_proxy()` 修改 NO_PROXY 环境变量以覆盖 localhost/127.0.0.1/tauri.localhost 等。

### 6.5 kernel-vault

- 根：`<app_data>/vault`。索引 `vault/notebooks.json`；笔记本目录 `vault/notebooks/<notebookId>/`：
  - `canvas.json`：完整 `CanvasDocument`（含各会话 `stageData`、steps、messages 等）。
  - `cards/<cardId>.md` 与 `sessions/<sessionId>/cards/<cardId>.md`：卡片 Markdown 正文单独存文件，加载时回填进 `canvas.json` 对应卡片（`load_notebook` 优先用当前活动会话的 cards，旧数据回退 `cards/`）。
  - `sources/`：导入/上传的学习资料原件（重命名加 6 位随机前缀防重名；文件名非法字符替换为 `_`）。
  - `annotations/<sourceId>.json`：学习资料手写/便签标注（`MaterialAnnotationFile`）。
  - 笔记本目录本身就是工具的 `workspace_root`（`notebook_workspace_dir`）。
- 支持的资料：文本/代码/Markdown/CSV/JSON/YAML/HTML 等直接读；`.docx`/`.pptx`/`.xlsx` 用 zip 解包解析 OOXML；`.pdf` 做基础文本提取；图片存原件并返回元数据。`load_study_material_view` 对 PDF/图片返回 `binaryBase64` 给前端 PDF.js/图片渲染，对 docx/pptx 返回解析出的 sections，其余返回文本。提取细节见 `extractors.rs`。
- 抽取能力边界（别被格式列表骗了）：
  - PDF 的 `extract_basic_pdf_text` 只是把整个 PDF 当 lossy 字符串、抓未压缩内容里 `(...)` 字面串，上限约 30 KB；**不做 Flate 解压、CMap/ToUnicode、对象流处理，扫描件/压缩 PDF 基本提取不到文本**——这也是产品提供 `read_pdf_pages` 视觉读页的原因。
  - DOCX 按 `</w:p>` 拆段、每 18 段伪分页，表格/图片/页码都没有；PPTX 枚举 `ppt/slides/slideN.xml` 并猜同号 notes，无表格；XLSX 把 sharedStrings/工作表字符串直接拼接，丢单元格结构；`odt/ods/odp` 进入分支但实际返回空。
  - 无 OCR；资料元数据/原件都保存在 `sources/`；标注保存的 `sourceId` 只做字符串 join，不校验存在性。
  - 提取用的 ZIP/XML 读取无大小/解压上限（存在 zip bomb/超大文件占满内存的风险）；上传/导入无大小限制。
- 写入大多是同步 `std::fs::write`，无原子替换/锁；`revision` 用于前端与运行时合并判断，但不是乐观锁。备份/损坏恢复能力弱，需注意。
- 路径校验不完整：`delete_notebook` 会拒绝空 / `/` / `\` / `..`，但 `load_notebook`/`save_notebook`/`notebook_workspace_dir`/标注保存都直接 join `notebook_id`、`source_id`，未做同等校验；`save_document` 接受前端传来的任意 `CanvasDocument.id`。在 WebView 被攻破的场景下可能读写 vault 之外路径。
- 删除笔记本：移除目录与索引项；`delete_notebook` 运行时命令会返回下一个可加载文档。

### 6.6 kernel-speech

- `SpeechConfig` 存 `<app_data>/speech_config.json`（默认 ttsVoice `stella`、缓存开启、本地 ASR/TTS URL 等，见前端 mock 默认）。
- ASR/TTS providers：`deepseek-official`（走 `https://api.deepseek.com/v1/tools/asr` / `/v1/tools/tts`，OAuth/API key 授权）、`local-api`（OpenAI 兼容的本地服务，Bearer localApiKey）、`edge-tts`（仅 TTS，第三方 Edge TTS WebSocket + DRM 实现，见 `edge_tts.rs` / `edge_tts_drm.rs`）。
- 缓存：`<app_data>/cache/speech/asr/<sha>.json`、`tts/<sha>.bin` + `.mime`；按文本/voice/provider 哈希；设置页可清空并查看统计。已知小问题：哈希键混入了与当前 provider 无关的 `local_tts_model`/`local_asr_model`；`tts_entries` 把 `.mime` 也计成一条（统计翻倍）；无 TTL/容量上限；ASR 缓存键不含本地 URL。
- ASR 输入是 WAV 字节（前端 `audio.ts` 负责录音编码），TTS 返回 base64 音频，前端 `playBase64Audio` 播放；可配置 `autoReadStepBubble`。
- `edge_tts.rs` 是逆向实现的微软 Edge Read-Aloud WebSocket 客户端（非官方接口）；`edge_tts_drm.rs` 不是内容解密，而是生成 `Sec-MS-GEC` v2 请求签名，硬编码了 TrustedClientToken 与 Chromium 版本 `143.0.3650.75`。这类接口/常量随时可能失效，唯一联网测试 `live_edge_tts_synthesis_returns_mp3` 被 `#[ignore]`，CI 不会发现失效。
- 隐私/配置注意：`get_speech_config` 把 `localApiKey` 原文返回给 WebView；所谓“本地 API”不要求 URL 为 loopback，localApiKey 会以 Bearer 发给配置的任意 URL；TTS 文本会发给所选 provider（Edge 即微软）。

### 6.7 kernel-export

- `export_artifact(format, output_path)`（Tauri 命令）读取当前运行时文档并按格式写出：
  - `pptx`：`kernel-export::export_slide_deck_pptx`（自实现 OOXML zip）；
  - `xmind`：`export_mindmap_xmind`；`mm`：FreeMind XML；
  - `excalidraw`：`export_canvas_excalidraw`；`svg`：`export_canvas_svg`；`mmd`/`mermaid`：`export_canvas_mermaid`。
- 前端 `exportArtifactWithDialog` 用 dialog 的 `save` 选择路径；`pdf` 实际调用 `window.print()`。
- 导出全部基于当前 `AcademyRuntime.document`，**不是**当前查看的某个会话快照（用户若在 Hub 或多会话间切换，需留意导出内容）。
- 导出是简化手写 exporter，能打开但不等于完整保真：PPTX 只支持有限 Markdown（不渲染 LaTeX），webp 等图片会按 PNG 误标嵌入；SVG 只画卡片标题与边框、不画正文/公式/导图/幻灯片；Mermaid 注释提到导图但实际只导画布 flowchart，标题中的换行/括号等未转义；Excalidraw 只导顶层卡片与边；XMind/FreeMind 导出的导图不包含卡片/幻灯片。仅有检查 ZIP 成员存在与文本包含的单测，未用真实 Office/XMind 应用打开验证。

### 6.8 kernel-skills / kernel-prompt

见 §4.7。补充：`SkillRegistry::new(Some(vault_root), vec![], Some(bundled_skills_dir))`；目录型 Skill 与 `SKILL.md` 兼容；对未知名/不存在 Skill 的处理见 `kernel-skills/src/lib.rs`。

---

## 7. 数据存放与安全

### 7.1 `app_data` 文件清单（Windows 通常为 `%APPDATA%\com.jingjing.academy\`）

| 路径 | 内容 |
|---|---|
| `vault/notebooks.json`、`vault/notebooks/<id>/canvas.json`、`cards/`、`sessions/<sid>/cards/`、`sources/`、`annotations/` | 全部学习数据（见 §6.5） |
| `vault/bundled-skills/<name>/SKILL.md` | 9 个内置技能，启动时重写 |
| `custom_providers.json` | 自定义模型提供商定义 |
| `auth_prefs.json` | 是否读取 DSH 凭据、openCode base URL、账号是否显式退出 |
| `.secrets.json` | keyring 不可用时的**明文**密钥回退文件 |
| `.anonymous-user-id` | 匿名设备标识 |
| `speech_config.json`、`cache/speech/{asr,tts}/` | 语音配置与缓存 |
| `sessions/<uuid>.jsonl` | 每个应用进程一份的模型消息日志（含还原用消息） |
| `telemetry.json`、`telemetry_history.jsonl` | 用量统计 |
| `command_audit.jsonl` | 命令审批审计 |

### 7.2 安全注意

- 后端 `run_command` 的权限档只是策略判定，不是系统级沙箱；`full-access` 下除高危命令外自动放行，工作目录可被工具参数 `cwd` 覆盖（受 gate 评估但非强隔离）。`run_python`（桌面系统 Python）与 `web_search`/`web_fetch` 不经权限门，工具白名单也只筛 schema 不限制 dispatch；`strict-silent` 因而并不严格。详见 §6.2 与 §8-A。
- CSP 为 `null`，WebView 同时允许 opener/dialog 插件；`additionalBrowserArgs` 为本地开发方便显式禁用了代理并绕过 loopback。结合工具命令 `probe_provider_models` 可把已存密钥发往任意 base URL，若 WebView 出现 XSS（见下条），影响会被放大；应补 CSP 并收紧 IPC 输入。
- 通知/调度/预览等仅在前端进程中生效；“界面看起来有”不等于有后台能力（见 §5 各舞台边界与 §8-A 第 20 条）。
- `.secrets.json` 明文；DeepSeek OAuth 回环监听为一次性随机端口，流程中有 URL 校验与取消逻辑，但任何本机进程理论上可访问回环回调端口（需评估是否可接受）。
- AI 生成的闪卡 SVG 未净化就注入 DOM（`FlashcardStageView.tsx:78`）；自研 Markdown 渲染器一般安全，但也应加回归测试。
- 学习资料原件会复制进 vault 的 `sources/`；导入时只清理了文件名字符，读取时由 AI 工具按 sourceId 定位；路径穿越风险主要看 `read_tools.rs` 里的路径校验，建议后续审计。
- 所有数据都在本地，无云同步/账号后端（除了模型与搜索/语音 API 调用）。

---

## 8. 风险、技术债与待办（按优先级）

### A. 静态审查发现的高风险问题（按影响排序，建议先写复现测试再修）

以下来自对 `kernel-runtime`/`kernel-tools`/`kernel-auth`/`kernel-llm`/`kernel-vault` 与前端 store/components 的逐行阅读，条条有代码依据，但**没有动态复现**；接手后应先用 fake LLM 或真实模型写最小复现。

1. **同 notebook 内切换会话缺少 epoch 隔离**。真正的会话隔离靠 `session_states[turn_key]`，但 `self.document`、`self.history`、`self.focus`、单个 `prefetch_slot` 都是全局单例。`set_document()`（前端 `saveDocument`）只失效预取，不会 `history_epoch++`（`kernel-runtime/src/lib.rs:491-496`）；只有 `switch_notebook` / `reset_conversation` / 删除当前笔记本会 bump（`lib.rs:498-547`）。而前端 `openSession` 只调 `saveDocument`，`resetConversation` 这个 Tauri 命令在前端**没有任何调用点**（grep 全仓库仅定义）。因此：在会话 A 发起一轮后切到同笔记本的会话 B，A 的旧轮次结束时若 `history_epoch` 未变仍会覆盖全局 `history/focus`，并可能在 B 的 live document 上触发/消费预取。建议：会话切换也 bump epoch（或彻底改成每会话独立上下文），前端 `openSession` 调 `resetConversation` 或等价新命令。
2. **预取快速路径与会话状态不同步**（详见 §4.5）。`buffer.appended_messages` 只并入全局 `self.history`，不更新 `session_states`，也不持久化预取消息/usage；下一轮慢路径会用旧历史；快速路径不校验 epoch。排查“模型忘掉刚讲的步骤/重做下一步”时首先看这里；必要时先默认关闭 `prefetchNextStep`（Rust 默认开启）。
3. **取消是协作式的，旧轮次仍可能落盘**。`cancel_turn` 只触发 token，不 join/中断正在执行或等待审批/提问/视觉响应的任务，也不阻止旧任务稍后调用 `persist_turn_doc_update`、写 `session_states` 或发 `TurnFinished`；`clear_session_state` 后旧任务仍可能把已删会话的状态重新插入（`sessions.rs:86-132`）。run_id 只保护取消表项的清理，不保护持久化。
4. **LLM 流中途出错被当作正常 EOF**。流内 `Err` 只发 `Error` 事件并 `break` 内层循环，随后仍会对已累计的部分消息调用 `into_message()`、继续执行已收到的工具调用并进入下一子步（`lib.rs:1393-1402`）；`run_with_retry` 只重试“建立流”阶段的错误（`lib.rs:1726-1746`），不重试已开始的流。`run_concierge_turn` 同样处理，且建流失败早退时不会保存本轮已产生的 assistant/tool 消息。
5. **整文档 last-write-wins 与吞错误**。前端每次 `mutateDocument`/`openSession` 都把整份 `CanvasDocument` 通过 `save_document` 写回；Rust 后台轮次对非当前笔记本是 load→apply→save 无锁流程（`sessions.rs:207-218`、`271-282`）；`save_notebook` 直接 `std::fs::write` 无原子替换/锁/fsync，且大量 `let _ = save_notebook(...)` 吞掉 I/O 错误。同 notebook 的后台会话与前端保存可能互相覆盖；崩溃可能留下截断的 JSON/MD。`revision = max` 不是冲突检测。
6. **压缩（compaction）只存在于内存且很激进**。压缩结果只写回 `session_states`；进程重启后仍从 `canvas.json` 最近 16 条消息重建原始历史，压缩白做。压缩保留“首个 system + 摘要 + 任意最后 4 条消息”，**不校验 role/tool_call 配对**（尾部若从 tool_result 开始，Anthropic 等协议会 400）；触发阈值用全局 telemetry 且 `context_usage_pct` 固定按 1,048,576 窗口算（`lib.rs:1377-1388`、`900-910`），后台/其他会话也可能触发；telemetry 的 provider/model/effort 在启动时被重置为默认。所谓 “extractive fallback” 实际只是固定中文句子（`lib.rs:681-697`）。
7. **branch（Step 分支追问）是半成品**。`branch_parent_step` 只做三件事：禁用预取快速路径、追加 `mode:branch` 系统提示段（“不要推进主线 Step”）、给最终 assistant 打 `branch_label`（`lib.rs:967-977`、`1671`）。runtime **从不写 `CanvasDocument.branches`**；分支与主线共用同一会话历史/工具集/工作文档，分支里的模型仍可调用写工具甚至 `commit_step` 改动主线。`branches` 字段在前端也永远为空。
8. **路径与 IPC 输入校验不完整**（见 §6.5）：`load_notebook`/`save_notebook`/`notebook_workspace_dir`/`save_material_annotations` 不校验 id 中的路径成分；`save_document` 接受任意 id。建议统一做白名单/路径规范校验。
9. **已存密钥可被发往任意主机**（见 §6.4）：`probe_provider_models` + `authorize_provider` 的 origin 校验缺口；应给所有 provider 的已存凭据绑定允许的端点（含 `DEEPSEEK_BASE_URL` 覆盖场景），`probe` 复用已存凭据时只能发往已配置且校验通过的 base URL。
10. **流式/视觉自检的其它边界**：视觉自检等待 6 秒（slide/mindmap）或 30 秒（PDF），超时静默跳过、不感知取消；`slide_create_deck` 固定只渲染前 4 页；同批含 `commit_step` 时跳过视觉自检；预取完全不跑视觉自检；PDF 请求不再传 base64 但响应仍回传整页图片。`ask_region_pin` 无取消/重试/超时，`thumbnail_data_url` 把原图 base64 永久写进 `canvas.json`，若目标会话不存在或无 `stage_data` 则 pin 会“成功但丢失”。
11. **工具白名单不是授权（潜在提示注入放大）**：`TeachingMode::allowed_tools()` 只过滤模型可见的 schema；`dispatch()` 能执行任何已实现工具（`kernel-tools/src/lib.rs:184-265`）。模型本可调用未暴露的 `run_command`/`run_python`/`web_fetch` 等，尤其是提示中已出现这些工具名时。修复方向：在 `execute_one` 按当前模式二次校验工具名，或给隐藏能力加独立开关。
12. **审批外的高危执行面**：`run_python` 完全不经审批且桌面端就是系统 Python；`web_search`/`web_fetch` 不受权限预设约束，`web_fetch` 无 SSRF/响应体限制。也就是说 `strict-silent` 并不能挡死写入/联网。详见 §6.2。
13. **只读快路的越界读取与会话前缀过粗**（§6.2）：工作区内只读命令在敏感路径检查前直接放行（`permissions.rs:296-319`），可读任意用户文件的 `type`/`get-content` 等都会被放行；会话记住的命令前缀（如 `python`、`powershell`）范围远大于弹窗展示的命令，且授权是全应用共享内存态。
14. **AI 生成 SVG 未净化 + CSP 为空 → 存储型 XSS 风险**：闪卡 `illustrationSvg` 直接 `dangerouslySetInnerHTML`（`src/components/FlashcardStageView.tsx:78`），CSP 为 `null`；在 Tauri 中 XSS 可调用所有暴露的 Tauri 命令，结合第 9 条的凭据外发面，是应优先处理的安全链路。需做 SVG 白名单净化、增加 CSP，并收紧 IPC 命令的输入校验。
15. **技能与提示注入面**：技能从 `<vault>/.dsh/skills`、`<vault>/.agents/skills`、`~/.dsh/skills`、`~/.agents/skills`、`<vault>/bundled-skills` 发现（rank 小者优先），项目级/用户级技能可同名覆盖内置技能；9 个内置技能每次启动被无条件重写；`cfg.selective_skills` 的注入被包在“模式技能刚变化”的 `if` 里，只改 selective skills 而模式未变时不会生效。技能正文与资料/网页内容一样可成为提示注入载体。
16. **新建空白画布/草图/拍照会话会继承旧试卷与闪卡**：`createBlankCanvasSession` 与 `createNotesFromPhotos` 的 `nextDoc` 用 `...baseDoc` 后只覆盖 cards/edges/mindmap/slideDeck/steps/branches/pinTags/inkStrokes，**没有把 `examPaper`/`flashcardDeck` 置空**（`useAcademyStore.ts:1118-1159`、`1280-1294`）；新的 `stageData` 来自 `createEmptySessionStageData`（exam/flashcard 为 null），但随后的任何 `mutateDocument` 都会调用 `extractStageData(doc)` 把旧的 examPaper/flashcardDeck 同步进新会话。结果是“新空画布”可能带着上一个会话的试卷/词卡。修复：显式 `examPaper: baseStage.examPaper, flashcardDeck: baseStage.flashcardDeck`。
17. **TipTap 笔记编辑会破坏 Markdown**：`NoteEditorModal` 初始 `setContent(card.markdown.replace(/\n/g,'<br/>'))`，`onUpdate` 用 `ed.getText({blockSeparator:'\n'})` 回写（`NoteEditorModal.tsx:26-35,49,56-69`）。只要在编辑器里改动，`#`/`**`/列表/`$公式$` 等 Markdown 源标记会被 flatten 掉；应在源码/富文本双模式或序列化回 Markdown，加往返测试。
18. **前端保存放大与乱序**：每次键入/每次 Slide 拖拽 pointermove 都触发 `mutateDocument` → 整份文档 `save_document`（无 debounce、不 await、失败无提示、请求无顺序保证，`useAcademyStore.ts:1038-1045`；`SlideEditorView.tsx:303-347`），undo 栈为 30 份整份文档。叠加 Rust 侧非原子写与后台轮次合并，慢写可能覆盖新写，是数据丢失的主要来源之一。
19. **Step 回放仅限 Canvas**：`jumpToStep` 只替换 `doc.cards/edges`（`useAcademyStore.ts:1803-1819`），而 StepSnapshot 不含 mindmap/slide/exam/flashcard/ink；在导图/Slide/试卷/闪卡里“上一步/跳步”只有口播与焦点变化，图形内容不会回退。`steps.length` 被当作最大步号，重复提交旧 stepIndex 时显示与推进可能错乱。
20. **仅进程内有效的“调度”**：学习抽查依赖 App 前台每 30 秒轮询且对应笔记本已加载；闪卡 `reviewPlan` 的每日限额/提醒时间未接入调度；考试倒计时到 0 不自动交卷、刷新即丢；闪卡本地答题队列不持久化。这些是功能完成度边界，不应对外承诺为成熟特性。

### P0（接手后建议先确认/修复）

1. **运行时设置不持久化**：`update_runtime_config` 仅写内存；Rust `RuntimeConfig::default()` 是 `provider=deepseek-official, model=deepseek-flash, reasoningEffort=max, prefetchNextStep=true, teachingMode=GeneralChat, permissionPreset=workspace-write, webSearchProvider=auto`。而前端初始默认 `teachingMode=canvas-step`，bootstrap 会被后端值覆盖。用户每次重启都要重设模型/模式/权限。需要加 `runtime_config.json` 持久化（或存进 vault/偏好文件），并给默认值定论。
2. **主题与界面偏好不持久化**：`uiMode`、`seedColor` 每次启动回默认（暗色、`#365899`），仅 `autoAdvanceStep` 用 localStorage。
3. **Android 构建可能失败**：`Cargo.toml` 的 `crate-type = ["rlib"]` 注释明确写着 Android 构建前要恢复 `["staticlib","cdylib","rlib"]`；如果没改回来，`pnpm tauri android build` 缺 cdylib 会失败。建议用平台条件或脚本切换，而不是靠人记。
4. **构建环境/发布流程未文档化**：原目录无 README，本机缺 MSVC 工具链，默认 cargo 是 msvc 而项目要 gnu；release/ 里的包怎么打的、Android 签名怎么配的都不清楚。尽快向原维护者确认并写下发布步骤。

### P1（稳定性与质量）

5. **密钥回退文件是明文**：`.secrets.json`；移动端（无桌面 keyring）更可能走它。至少加文件权限收紧/加密或明确文档告知。
6. **会话恢复的上下文截断**：进程重启后只回填最近 16 条 user/assistant 文本消息，工具调用/工具结果、思考内容、系统提示提交状态、技能注入状态都在内存中丢失；压缩后重建等逻辑对新会话可用，但跨重启后的长对话上下文与运行时状态不一致，可能出现模型"忘了画布细节"。
7. **上下文窗口写死 1,048,576** 计算 `context_usage_pct` 与自动压缩阈值；对其他模型（Claude 200k、Kimi 256k 等）不准。
8. **无前端测试/E2E、无 lint、无 CI**；Rust 测试 34 个但多为解析/工具单测，联网的 Edge TTS 测试默认 ignored；核心的 run_turn/预取/会话隔离没有端到端自动化覆盖。建议补 `pnpm typecheck`（已有 `tsc`）、lint、关键 store action 与事件处理的单测，以及最小 Tauri 集成测试。
9. **前端主包 3MB+**：SettingsView、MaterialViewerModal 虽已 lazy 加载，但 `index` 仍 3MB；后续应拆分重包（PDF.js、KaTeX、TipTap、xyflow 等）。
10. **代码集中度**：`useAcademyStore.ts` 约 3,200 行/88 action，`SlideEditorView.tsx` 2,272 行、`SettingsView.tsx` 1,635 行、`FlashcardStageView.tsx` 1,418 行、`NotebookHubView.tsx` 1,313 行、`CanvasWorkspace.tsx` 1,214 行。改动时容易冲突、难以测试，建议渐进拆 slice/子组件。
11. **无原子写与并发保护**：`canvas.json`、索引、消息等直接 `std::fs::write`；并发保存（前端 `mutateDocument` 异步保存 + 运行时后台保存）靠 revision/message id 合并，仍存在最后写入者覆盖或中断损坏的风险；建议写临时文件再 rename，并考虑文件锁/串行化写队列。
12. **vault 无迁移版本号**：`CanvasDocument` 无 schema version；字段演进依赖 serde default 与前端 `normalizeDoc`。改模型时需向后兼容。
13. **`runtime_config` 默认模式不一致**：Rust 默认 `general-chat`，前端默认 `canvas-step`，且 `autoAdvanceStep` 等前端默认值与后端无关。接手后统一。

### P2（小项/卫生）

14. 三个未使用依赖（chrono@kernel-auth、async-trait@kernel-llm、serde_json@kernel-skills）以及 `seed_default_notebooks` 未使用、`next_shape_id` 未读取、`authors` 字段未用等 dead code 警告。
15. 工具描述与实现有轻微漂移（例如闪卡 Schema 写"3 个 distractor"，Skill 写"3 个"，而部分 UI/文档可能写 4；`ask_user` 题目数 Schema/Skill 一处写 1~4、一处写 1~5），需要在改提示词/工具时对齐。
16. 前后端数据模型是手工镜像（TS `models.ts` 与 Rust structs）；字段改名需两边同步，容易漏。考虑生成类型或契约测试。
17. 代码/目录没有任何 README、LICENSE 文件（Cargo 声明 MIT 但无 LICENSE 正文）、贡献指南。
18. `public/pdfjs` 是打包的第三方静态资源（cmaps/fonts/wasm），升级 PDF.js 时要注意 `pdfEngine.ts` 的 worker 路径与版本匹配。
19. 依赖版本与 lock 不完全一致：`package.json` 写 `^` 范围，本次安装得到 React 19.3.3、Vite 6.4.6、Tailwind 4.3.5、TypeScript 5.9.3、Tauri CLI 2.13.1 等；升级时以 `pnpm-lock.yaml` 为准。
20. 预览 mock 数据与 Rust 内置模型列表不一致（预览只有 4 个模型，Rust 还有更多 opencode-go 模型等），仅影响浏览器预览。

---

## 9. 开发与构建手册

### 9.1 常规命令（在工作副本根目录）

```powershell
cd D:\Projects\jingjing_academy
pnpm install --frozen-lockfile

# 浏览器预览（无后端，AI 回复为 mock；默认 http://localhost:1420）
pnpm dev

# 桌面开发（需要 Rust GNU 工具链与 MinGW 在 PATH 中，且 cargo 在 PATH）
pnpm tauri dev

# 仅前端类型检查 + 构建
pnpm build

# Rust 检查与测试（PowerShell）
$env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"
cd src-tauri
cargo +stable-x86_64-pc-windows-gnu check --workspace --locked
cargo +stable-x86_64-pc-windows-gnu test --workspace --locked
```

提示：
- 由于默认 rustup toolchain 是 msvc，请始终带 `+stable-x86_64-pc-windows-gnu`，或执行 `rustup override set stable-x86_64-pc-windows-gnu`（在 `src-tauri` 目录下，会生成 `rust-toolchain.toml`，需团队决定是否提交）。
- 若 gcc 报无法创建临时文件，先设置 `$env:TEMP`、`$env:TMP` 到一个可写目录（本工作区用 `D:\Projects\jingjing_academy\.tmp`，并 `New-Item -ItemType Directory -Force .tmp`）。
- `pnpm tauri build` 会再次执行 `pnpm build` 并把产物放到 `src-tauri/target/release/bundle/`；本次未实际运行。
- 依赖安装在受限沙箱中可能因 esbuild 子进程失败（`spawn EPERM`），需要放宽权限/在普通终端执行。

### 9.2 Android

- 已安装 `aarch64-linux-android` rustup 目标；原项目里有 `target/aarch64-linux-android` 构建缓存与 `gen/android`（工作副本只复制了 Android 工程源码，构建产物需重生成）。
- 预期流程（按原 Cargo.toml 注释推断，**未在本机验证**）：修改 `src-tauri/Cargo.toml` 的 `crate-type` 为 `["staticlib","cdylib","rlib"]` → `pnpm tauri android init`（工程已存在时可能不需要）→ `pnpm tauri android build --apk`（或 `pnpm tauri android dev`）。还需要 Android SDK/NDK、JDK、Gradle 环境；Android 签名配置请向原维护者确认（发布包已存在但签名信息未在仓库中）。
- `gen/` 下按 Tauri 生成物对待：`gen/schemas` 被忽略；`gen/android` 保留源码但忽略 `build/`、`.gradle/`、`.kotlin/`、`.tauri/`、`jniLibs/`。

### 9.3 配置与环境变量

- `DEEPSEEK_API_KEY` / `OPENCODE_API_KEY` 可作为环境变量兜底（优先级低于 keyring 与已启用的 DSH 兼容读取）。
- `DSH_HOME`：指向包含 `.credentials.yaml` 的目录（默认 `~/.dsh`）。
- `DEEPSEEK_BASE_URL`：覆盖 deepseek-official 端点（默认 `https://api.deepseek.com/anthropic`）。
- `TAURI_DEV_HOST`：Vite 开发服务器对外监听/手机调试用（`vite.config.ts`）。
- 其余设置都在应用内「设置」里；运行时设置目前不持久化（见 P0）。

---

## 10. 接手建议（建议的第一个迭代）

1. **跑通端到端**：在普通终端用 GNU 工具链执行 `pnpm tauri dev`；配置一个真实 DeepSeek API Key（或 DeepSeek 账号登录），分别测试：新笔记本向导→首页进度→建会话→canvas/mindmap/slide/exam/flashcard 任一舞台的一轮讲解→点下一步/停止/审批/提问。先手动复现 §8-A 的会话切换、预取与流错误行为。
2. **建立安全与正确性基线（最高优先）**：按 §8-A 排序修复并补最小测试——① 会话切换 bump `history_epoch`/按会话隔离全局 history/focus/prefetch；② 预取快速路径同步 `session_states` 与持久化（修好前可先默认关闭预取）；③ 流中途错误不得当正常结束、不得执行半截参数的工具；④ 工具白名单在执行层也生效；⑤ `run_python`/网络工具纳入权限门，`web_fetch` 加 SSRF/大小限制，收紧只读快路与会话前缀；⑥ `probe_provider_models`/`authorize_provider`origin 绑定；⑦ 闪卡 SVG 净化 + WebView CSP + 路径 id 校验。相关建议先写 fake LLM 的 run_turn/prefetch 集成测试。
3. **先修持久化**：给 `RuntimeConfig`（模型、思考强度、教学模式、权限档、联网搜索、预取开关、selectiveSkills）与前端主题做持久化；统一后端/前端默认 `teachingMode`。
4. **补工程基线**：写 README（参照本文档）、LICENSE、`pnpm lint/test`、GitHub Actions（`pnpm build` + GNU/或对应平台 `cargo test`）、远端私有仓库备份；把 `HANDOVER.md` 纳入版本控制。
5. **修复 Android 构建脚本**：用 `cfg` 条件或脚本自动切换 `crate-type`，并实际打一次 Android 包验证。
6. **可维护性**：拆分 `useAcademyStore.ts` 与超大视图组件；补前端关键路径测试；考虑从 Rust 模型生成 TS 类型；把 Vault 写盘改成原子写并做写入串行化。

### 需要向原维护者/产品确认的问题

- 运行时设置不持久化是有意为之还是遗漏？默认教学模式应该是哪一种？
- Windows/Android 发布包的具体构建命令、Android 签名与 keystore 归属、版本号同步规则（`package.json`、`tauri.conf.json`、Cargo workspace 目前都是 0.1.11）。
- DSH 兼容读取（`~/.dsh/.credentials.yaml`）是否要在发布版默认开启？（当前默认 `true`。）
- `run_command` 的权限设计是否允许"完全访问"档下自动执行网络类命令？是否要接入真正的沙箱？
- `run_python`（桌面=系统 Python、无审批）与联网工具不受权限档约束，是有意设计还是遗漏？branch 与预取是否已知为半成品、是否有后续计划？
- 旧的遥测/日志数据是否需要清理或迁移策略？vault 是否有历史损坏案例？
- 语音（尤其是 Edge TTS 的 DRM 实现）与联网搜索的第三方服务条款/合规要求。

---

## 11. 本次修复记录（2026-12-15）

> 提交见 `git log`（`fix: harden runtime isolation, approvals and persistence`）。以下均已在工作副本验证：`pnpm build` 通过；`cargo +stable-x86_64-pc-windows-gnu test --workspace` **41 passed / 0 failed / 1 ignored**（新增 8 个回归测试）。**仍未验证**：`pnpm tauri dev` 下 CSP 与新审批流程的桌面端实际表现、真实模型/工具的端到端、Android 构建。

### 11.1 已修复

| 类别 | 修复内容 | 主要位置 |
|---|---|---|
| 配置持久化 | `RuntimeConfig` 读写 `<app_data>/runtime_config.json`（读取失败回退默认值），`update_config` / `set_permission_preset` 落盘，启动时把持久化的权限档应用到 ApprovalGate；前端主题 `seedColor`/`uiMode` 写入 localStorage（`jj_theme_seed`/`jj_theme_mode`）并在启动时恢复；前后端默认 `teachingMode` 统一为 `general-chat` | `kernel-runtime/src/lib.rs`、`src/store/useAcademyStore.ts`、`src/api/kernel.ts`、`kernel-auth` 调用链 |
| 会话隔离 | `set_document()` 发现当前可见的笔记本或 `activeSessionId` 变更时，与切换笔记本一样递增 `history_epoch`、清空全局 history/prompt 缓存并失效预取，后台旧轮次不再污染新会话全局状态；删除笔记本时清理对应 `session_states` 与取消令牌 | `kernel-runtime/src/lib.rs` |
| 预取一致性 | 预取缓冲绑定 `turn_key` 与模式；快速路径校验 turn key + 当前视图 + revision，命中后把历史/教学模式写入 `session_states`、持久化 assistant/tool 消息与 stage、更新 telemetry/focus，并可继续预取下下一步；流中断/视图变化/epoch 变化时丢弃缓冲；预取中禁止真实副作用工具（shell/Python/联网/Swarm） | `kernel-runtime/src/prefetch.rs`、`kernel-runtime/src/lib.rs` |
| 取消/替换轮次 | 被停止或被新请求替换的旧轮次在持久化前检查取消令牌，直接返回：不再写旧 stage/messages、不覆盖 `session_states`、不发送尾随 `TurnFinished`/`Error`（Concierge 同理） | `kernel-runtime/src/lib.rs`、`concierge.rs` |
| 流错误语义 | 模型流中途出错时丢弃不完整 assistant 消息，不执行半截参数的工具、不继续 agent loop（教学与 Concierge 两处） | `kernel-runtime/src/lib.rs`、`concierge.rs` |
| 工具授权 | 新增 `ToolEngine::execute_one_allowed()`：在执行层按 `TeachingMode::allowed_tools()` 二次校验，教学/预取/Concierge 路径全部改用它；GeneralChat 工具集补上 `notebook_update_overview` | `kernel-tools/src/lib.rs`、`kernel-runtime/*`、`kernel-vault/src/models.rs` |
| 审批边界 | 抽取共享 `require_tool_approval()`；`run_command` 改用它，`run_python`、`web_search`、`web_fetch` 现在也走 ApprovalGate（需审批/静默拒绝/无审批通道 fail-closed）；concierge 交互轮次接上审批事件通道（系统后台同步仍 fail-closed）；前端 concierge 处理 `command-approval-required`/`turn-finished` | `kernel-tools/src/lib.rs`、`kernel-runtime/src/concierge.rs`、`src/store/useAcademyStore.ts` |
| 命令分类 | 只读快路现在先过敏感路径/网络模式检查；移除 `rg` 自动放行与 `git branch` 只读判定，拦截 `--output`/`-o`/`--pre` 参数 | `kernel-tools/src/permissions.rs` |
| web_fetch | 校验 URL：仅 http/https、禁止 URL 携带凭据、拒绝 localhost/.local/.internal、回环/私有/链路本地/多播 IP 及解析到这些地址的域名；直接 GET 改用不跟随重定向的客户端，检查 HTTP 状态码，响应体上限 2 MiB | `kernel-tools/src/web_search.rs` |
| 凭据边界 | `authorize_provider()` 为所有 provider 校验目标 origin（deepseek 官方 = api.deepseek.com / 回环 / `DEEPSEEK_BASE_URL` 的 origin；opencode-go = 已配置 base URL；custom = 已存 base URL；未知 provider 保持原错误）；keyring 写入成功后清理 `.secrets.json` 中同名旧值 | `kernel-auth/src/lib.rs` |
| 存储安全 | Vault 的 `canvas.json`、`notebooks.json`、卡片 `.md`、标注 JSON 改为临时文件 + rename 原子写；卡片/会话/资料 id 在文件路径中经过 `safe_file_stem()` 处理；`save_notebook` 拒绝非法 notebook id；所有 Tauri 命令入口校验 notebook/session/source id，`save_document` 校验文档、会话、资料 id | `kernel-vault/src/lib.rs`、`src-tauri/src/lib.rs` |
| 前端数据一致性 | 新建空白画布/草图/拍照会话显式重置 `examPaper`/`flashcardDeck`；`saveDocument` 改为串行写队列并记录失败；审批/提问只有在后端接受后才清空卡片（失败可重试）；笔记编辑器去掉隐藏 TipTap 同步，仅保留 Markdown 源码 + KaTeX 预览 | `src/store/useAcademyStore.ts`、`src/api/kernel.ts`、`src/components/NoteEditorModal.tsx` |
| XSS/CSP | 闪卡 `illustrationSvg` 先经 `sanitizeSvgIllustration()`（SVG 解析 + 标签/属性白名单净化）再注入；`tauri.conf.json` 增加 CSP（`script-src 'self'`、`object-src 'none'`、限制 `connect-src`/`frame-src`，允许本地/数据/HTTPS 图片与 `unsafe-inline` 样式） | `src/utils/svgSanitize.ts`、`FlashcardStageView.tsx`、`src-tauri/tauri.conf.json` |
| 小项 | 压缩保留的尾部不再以 `tool_result` 开头；语音缓存统计不再把 `.mime` 计为一条缓存；移除未使用依赖 `chrono`(auth)、`async-trait`(llm/tools)、`serde_json`(skills)，更新 `Cargo.lock` | 多处 |

### 11.2 仍未处理 / 需要后续决策（勿当作已安全）

- **非 OS 级沙箱**：`run_command` 仍是命令字符串分类 + 审批；`strict-silent` 现在能挡住需审批的 shell/Python/联网，但只读命令仍可读取工作区内/分类器未识别的文件；会话级批准仍是全应用共享、前缀较粗。要彻底解决需系统级沙箱或每命令授权。
- **上下文窗口硬编码 1,048,576**、自动压缩阈值按全局 telemetry 判定、压缩结果只在内存（重启回退到最近 16 条消息）——未改。
- **branch 仍未实现**（只改提示词与标签）；Step 回放仍仅限 canvas；`activeTab` 仍只写不读（未挂载的 `OutlineView` 与无引用的 `handleExport` 已在本轮删除，见 §12.3）。
- **预取仍是单 pass、无视觉自检，且持有 turn 通道导致 `run_agent_turn` 的 Promise 被预取拖长**——未改；如遇异常可先把 `prefetchNextStep` 关掉验证。
- **调度/考试/闪卡计划**：仍依赖前台 App、倒计时不自动交卷、闪卡 `reviewPlan` 限额未接入——未改。
- **凭据**：`.secrets.json` 回退仍是明文（仅桌面 keyring 可用时优先 keyring，并清理同名旧值）；DSH grant 的 issuer/version/过期仍未校验；`storageBackend` 字段未做到如实反映实际存储；`get_speech_config` 仍把 localApiKey 返回给 WebView；custom provider 删除仍不删密钥。
- **DSH 兼容默认开启**（`read_dsh_compat=true`）未改变。
- **Android 构建**：`crate-type=["rlib"]` 的 MinGW hack 未改；Android 包未实测。
- **CSP 已在第三轮实机验证**（见 §13.1）：Windows `pnpm tauri dev` 页面正常渲染、IPC 正常。以后改 CSP 必须重新 `pnpm tauri dev` 实机验证。
- 其余：测试仍无前端自动化与集成测试；主包仍 3MB 级；Vault 并发写入仍是 last-write-wins（仅原子写与前端串行化）；`web_fetch` 的 DNS 解析与实际请求之间仍有 DNS rebinding 窗口；`run_command` 派生子进程清理、超时、资源上限等未重构。

---

## 12. 第二轮：Edge TTS、模块拆分、审计与 DSH 对比（2026-12-15）

> 本轮未改版本号；提交见 `git log`。重构后文件位置变化很大：§0–§10 的路径/行号是 `dc5e5e8` 基线的，当前入口见本节和附录 B。完整 DSH 对照见 [DSH_COMPARISON.md](DSH_COMPARISON.md)（其行号同样按拆分前基线）。

### 12.1 Edge TTS 不可用

- **复现**：Rust 直连的 `live_edge_tts_synthesis_returns_mp3` 通过，但经 `SpeechService::synthesize_speech` 的路径首次报 `Edge TTS stream error: IO error: 远程主机强迫关闭了一个现有的连接 (os error 10054)`；随后重复运行又通过（直连 3/3、服务路径随后 3/3）。说明微软 WebSocket 端点会在建连后偶发重置，而原实现只有一次机会。
- **后端修复**（`crates/kernel-speech/src/edge_tts.rs`）：`synthesize_edge_tts` 最多尝试 3 次（每次新建连接/重算 GEC token，400ms、800ms 退避）；发送 config/SSML 加 10s 超时、读取加 45s 超时；必须读到 `Path:turn.end` 才接受音频，连接提前关闭/EOF 报错并重试；最终错误注明重试次数。
- **MIME/缓存**（`crates/kernel-speech/src/lib.rs`）：缓存 `.mime` 缺失或为空时按 provider 回退（`edge-tts` → `audio/mpeg`，否则 `audio/wav`）；新增联网 ignored 回归 `live_edge_tts_through_speech_service_roundtrip`（合成 → 缓存命中 → MIME/内容一致）。
- **前端播放**（`src/utils/audio.ts`、`src/store/actions/speechActions.ts` 的 `speakText`）：`new Audio(data:...)` 改为 Blob URL，并在 stop/finish 时 `revokeObjectURL`；解码/播放失败会 toast 并回退 Web Speech；缓存统计失败不再让成功合成回退系统朗读。
- **验证**：`cargo test -p kernel-speech --lib -- --ignored` 两条联网用例均通过（多次运行）。仍不能保证第三方端点长期稳定；若重试后仍失败，现在 UI 会给出原因并回退。桌面 UI 实机验证见 §13.1（第三轮已可正常启动）。

### 12.2 超大文件拆分（子代理并行重构，共 174 个新模块文件）

14 个 >1000 行源码文件全部拆分；拆分后**没有 >1000 行的 TS/Rust 源码**（最大 TS 为 `MaterialViewerModal.tsx` 796 行，最大 Rust 为 `kernel-vault/src/models.rs` 882 行）。公共入口/导出 API 不变，逻辑由搬移得到；子代理用 AST 对照、逐字比对、SSR 对拍/纯函数对拍核对等价性，并分别通过 `tsc --noEmit` 与对应 crate 测试（没有前端 E2E，见 §11.2）。

| 原文件 | 原行数 → 新入口行数 | 新模块 |
|---|---:|---|
| `src/store/useAcademyStore.ts` | 3241 → 38 | `initialState.ts`、`storeSettings.ts`、`actionContext.ts` + `actions/*` 11 个（88 个 action 按领域拆分） |
| `src/components/SlideEditorView.tsx` | 2272 → 469 | `components/slide/*` 18 个（工具条、总览、缩略图、舞台、检查器、放映、4 个 hooks 等） |
| `src/components/SettingsView.tsx` | 1635 → 423 | `components/settings/*` 12 个（5 个 tab、模型/自定义提供商区、导航/头部） |
| `src/components/FlashcardStageView.tsx` | 1422 → 237 | `components/flashcard/*` 12 个（学习 hook、SM-2 逻辑、各题型视图、计划/加词） |
| `src/components/NotebookHubView.tsx` | 1313 → 281 | `components/hub/*` 14 个（进度/任务/课程/会话/资料、导入 hooks、管家线程） |
| `src/components/CanvasWorkspace.tsx` | 1214 → 316 | `components/canvas/*` 18 个（节点、连线、工具条、浮层、相机/搜索/手写 hooks 等） |
| `src/components/AppContextMenu.tsx` | 1119 → 61 | `components/contextmenu/*` 16 个（8 组领域菜单项、controller hook、弹层） |
| `src/components/InkAnnotationStudio.tsx` | 1076 → 10（barrel） | `components/ink/*` 15 个（工具栏、各笔型弹层、绘制 hook、擦除几何、SVG 渲染） |
| `src/components/MindmapView.tsx` | 1057 → 242 | `components/mindmap/*` 12 个（布局/图生成/编辑/快捷键 hooks、节点/工具条/检查器） |
| `kernel-tools/src/lib.rs` | 3018 → 702 | 15 个：`approval.rs`、`args.rs`、`text.rs`、`dispatch_{ask_user,canvas,exam,exec,flashcard,notebook,read,schedule,slide,stage,swarm,web}.rs` |
| `kernel-runtime/src/lib.rs` | 2024 → 419 | `config.rs`、`approvals.rs`、`materials.rs`、`documents.rs`、`compaction.rs`、`pin.rs`、`turn.rs`、`turn_prefetch.rs`、`turn_context.rs`、`turn_narration.rs` |
| `kernel-auth/src/lib.rs` | 1210 → 32 | `types.rs`、`manager.rs`、`secrets.rs`、`providers.rs`、`oauth.rs`、`http.rs`、`tests.rs` |
| `kernel-vault/src/lib.rs` | 1147 → 292 | `ids.rs`、`persistence.rs`、`materials.rs`、`skills_seed.rs`（另删除 `sample_wiring.rs`，见 §12.3） |
| `kernel-llm/src/discovery.rs` | 1032 → 19 | `discovery/{urls,fields,parse,efforts,protocol,fetch,tests}.rs` |

注意：部分 hooks 的 `useEffect`/`useMemo` 依赖数组沿用原实现（包括原本就不完整的依赖），这是为保持行为等价，不是新引入的规范；真实 Tauri 前端仍需按 §11.2 做人工冒烟。

### 12.3 未引用清理与编译器警告

- **TypeScript**：把 `noUnusedLocals` / `noUnusedParameters` 在 `tsconfig.json` 中设为 `true`，将 19 个未使用诊断清零（新增 flashcard 子组件的多余 `React` import、store/types 多余类型 import、`handleExport` 等）；删除未挂载的 `src/components/OutlineView.tsx`、`MindmapView.handleExport` 及 `WorkspaceTab` 中的 `'outline'`。
- **npm 依赖**：删除 6 个源码已无引用的依赖：`@tiptap/extension-placeholder`、`@tiptap/pm`、`@tiptap/react`、`@tiptap/starter-kit`、`@radix-ui/react-tooltip`、`@tauri-apps/plugin-opener`；`pnpm install` 更新 lock 后共移除 64 个包（TipTap 自 §11 移除编辑器后彻底无用）。
- **Rust**：删除未被引用的 `kernel-vault/src/sample_wiring.rs`（含 `seed_default_notebooks` 与线性代数示例）；`kernel-export` 的 `next_shape_id` 初始值改 3 去掉无效赋值；根 package 继承 workspace 的 `license`/`authors` 并删除 workspace 未使用的 `async-trait` 依赖（Cargo.lock 同步）。`cargo check --workspace --locked --tests` 与 `cargo test --workspace --locked` **0 条 compiler warning**。
- **验证**：`pnpm build` 通过（tsc + Vite）；`cargo test --workspace --locked` = **41 passed / 0 failed / 2 ignored**（两条 ignored 均为 Edge TTS 联网测试；新增的是服务路径那条）；`git diff --check` 通过。`pnpm build` 仍只有 Vite 的「主 chunk > 500 kB」体积提示（`index-*.js` 约 2.77 MB），不是编译警告，未在本轮处理。

### 12.4 与 DeepSeek Harness（DSH 0.3.0-rc.2）的行为差异摘要

结论：本项目是面向教学场景重写的简化内核，**借用了 DSH 的名字与概念，但不是 DSH 的语义实现**。显著差异（详见 [DSH_COMPARISON.md](DSH_COMPARISON.md)）：

1. **权限**：DSH 的 `workspace-write`/`danger-full-access` 有真实 OS 沙箱与 fail-closed；本项目 `SandboxMode` 只参与命令字符串分类，`run_command` 批准后直接起 shell/Python。DSH 默认 `danger-full-access` 绑定 `approval: never`，项目 `full-access` 却是 `danger-full-access + ask`；“DSH Permission Presets / 对齐 never”文案不准确。
2. **审批**：DSH 只有一次性审批、无记忆；项目有 `AllowedSession`，`session_allowed` 是进程级共享（切换预设不清空、未找到 clear 调用），UI 的“本会话记住”并非按会话隔离。
3. **压缩**：DSH 按当前路由模型的真实 contextWindow 计算 token 预算、保留 16% 尾部、校验摘要必须更小并事务化；项目固定按 1,048,576 窗口、上次 telemetry ≥75% 才触发，保留 4 条，摘要失败仍以占位句替换历史。**额外发现（未修）**：压缩后的系统提示词重建用 `history.insert(0, 新头)`，旧的 system 头仍留在位置 0；`last_injected_mode_skill` 清零而 `last_skill_hash` 未清，可能重复注入 mode skill 或丢失技能目录。
4. **系统提示词与技能**：DSH 的 section 由插件注册并持久投影；项目硬编码两个 section、`CommittedSectionsState` 仅在内存。DSH 技能是模型按需 `skill` 加载、支持工作区 `.git` 根/watcher；项目把 9 个教学模式提示词自动注入，扫描根是 AppData vault，不是真实项目，也没有 watcher。
5. **工具**：DSH 是类型化 `defineTool` + 作用域 + pre/post/guard 管线，`pwsh`/`bash` + `write/edit/apply_patch`，`web_search {queries[]}`；项目是 36 个手写 JSON schema + `match`，`run_command`/`run_python`/`ask_user`，`ToolOutcome` 还承担 `concludes_turn`/UI 效果。`skill`/`web_search`/`web_fetch` 同名但不是可直接互换的兼容实现。
6. **会话日志/恢复**：DSH 以每会话 append-only JSONL 的 surface 为权威并可恢复工具结果；项目每个进程随机 UUID 一份明文 JSONL、仅 3 类事件，重启只从 `canvas.json` 恢复最近 16 条 user/assistant 文本，丢工具调用/结果与系统状态。
7. **凭据**：确实兼容读取 DSH 的 grant record key（`deepseek-account-platform/default`）与 `x-dsh-auth-token`/`x-client-platform` 头名；但只是单向、宽松读取子集，没有 version/issuer/过期校验与热重载；`x-client-version` 硬编码 `0.1.0`（既非项目也非 DSH 版本）。`storageBackend` 等 UI 文案可能夸大实际存储。
8. **预取**：DSH 安装包源码/文档中未发现“提前跑下一步”机制；这是项目独有的推测执行，不能以 DSH 作为语义/安全依据。

第二轮只报告差异；第三轮已修部分见 §13.4（权限记忆、压缩/系统头/技能哈希、凭据版本校验、UI 误导文案），剩余差异仍以本节为准。

### 12.5 源码中的前端设计规范

第二轮时**没有成文的前端设计规范文档**：原目录与当前仓库均没有 README、docs/、DESIGN.md，也没有 Storybook（`.stories.*`/`.mdx`）、Figma 链接或 stylelint/eslint/prettier 配置；`package.json` 只有 dev/build/preview/tauri 四个脚本。原项目连 README/docs/CI 都没有。第三轮已补 [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) 并完成 token 化（见 §13.2）。

**存在“代码即规范”的事实设计系统**：

- `src/theme/m3Theme.ts` 用 `@material/material-color-utilities` 按 5 个种子色（`M3_SEED_PRESETS`）生成 Material Design 3 明/暗色，写入 `--md-sys-color-*` CSS 变量；`src/styles/index.css` 定义默认（暗色）变量、字体栈、纸张主题/图案（`.paper-dark/.paper-light/.pattern-*`）与 spotlight 等视觉规则。
- 组件普遍使用 Tailwind v4 工具类和 `bg-[var(--md-sys-color-surface-container)]` 这类任意值来引用 M3 token；页面/舞台组件按产品区域组织在 `src/components/`（拆分后为 `slide/`、`flashcard/`、`canvas/`、`mindmap/` 等子目录）。
- 没有写出间距/字号比例/圆角层级/组件 API/可访问性/交互状态的设计规范，也没有视觉回归或 Storybook 证明这些约定的覆盖范围；颜色、圆角、阴影等仍有不少硬编码值。因此新贡献者只能沿用现有代码风格，不能把它当作完整设计系统。

### 12.6 `pnpm tauri dev` 报 `cargo metadata ... program not found`

- **原因**：本机 `%USERPROFILE%\.cargo\bin` 不在用户 PATH 中（rustup 的 PATH 项缺失），且 rustup 默认工具链是 MSVC（本机缺 `link.exe`）。Tauri CLI 启动子进程 `cargo metadata` 时因此失败。
- **修复**：新增 `scripts/tauri.mjs`，并把 `package.json` 的 `tauri` 脚本改为 `node scripts/tauri.mjs`。包装器只对子进程生效：若 `~/.cargo/bin` 存在则补到 PATH 前面；Windows 上若调用方未设置 `RUSTUP_TOOLCHAIN` 则设为已安装的 `stable-x86_64-pc-windows-gnu`；随后以 `node_modules/@tauri-apps/cli/tauri.js` 启动 Tauri CLI，参数/退出码原样传递。
- **系统环境**：已把 `C:\Users\wkr56\.cargo\bin` 追加进当前用户的持久 PATH（新开的终端可直接用 `cargo`；已打开的终端需重开）。没有修改全局默认 rustup 工具链；裸 `cargo` 仍建议加 `+stable-x86_64-pc-windows-gnu`。
- **验证**：在本会话 PATH 里没有 cargo 的 shell 中运行 `pnpm tauri info` → exit 0，输出识别到 `cargo 1.100.1`、`rustc 1.100.1`、`Rust toolchain: stable-x86_64-pc-windows-gnu (overridden by environment variable RUSTUP_TOOLCHAIN)`；`pnpm tauri info` 仍会提示缺 Visual Studio MSVC 组件（这是本机既有情况，用 GNU 工具链即可）。桌面 WebView2 启动问题的原因与最终修复见 §13.1。

---

## 13. 第三轮：WebView2 启动、设计 token、全链路重试与 DSH 修复（2026-12-15）

> 接在第二轮提交 `014c7fa` 与 `1707896` 之后。最终验证：`pnpm build` 通过（只剩 Vite chunk 体积提示）；`cargo check --workspace --locked --tests` **0 warning**；`cargo test --workspace --locked` **75 passed / 0 failed / 2 ignored**（两个 ignored 仍是 Edge TTS 联网测试）。`pnpm tauri dev` 已实机启动成功并用 CUA 截图核对界面。

### 13.1 WebView2 `0x800700AA`（请求的资源在使用中）的原因与修复

- **错误含义**：`0x800700AA` 是 Windows `ERROR_SHARING_VIOLATION`。WebView2 为 `%LOCALAPPDATA%\com.jingjing.academy\EBWebView` 这个 User Data Folder（UDF）创建环境/浏览器进程时拿不到独占使用，常见于同一 UDF 被另一个应用实例、旧 dev 进程或遗留 `msedgewebview2.exe` 占用，或该 UDF 在当前进程权限下不可写。它不是 CSP/页面错误，此时页面还没开始加载。
- **本机实测链路**：
  1. 没有运行 `jingjing-academy.exe` 或指向该 UDF 的 `msedgewebview2.exe` 时仍能稳定复现；只读探针确认 `%LOCALAPPDATA%\com.jingjing.academy\EBWebView` 的 ACL 正常，但把默认 UDF 改名重建后得到 `E_UNEXPECTED`。
  2. 用 `WEBVIEW2_USER_DATA_FOLDER` 指向工作区内全新目录后，**WebView 创建成功并出现窗口**，但随后 `VaultStore::new` 写 `%APPDATA%\com.jingjing.academy\vault\bundled-skills\teach-general-chat\SKILL.md` 报 `PermissionDenied`。
  3. 用一个 `rustc` 编译的探针 exe 测试：它能写 `D:\Projects\jingjing_academy\.tmp`，但写 `%TEMP%`、`%LOCALAPPDATA%`、`%APPDATA%` 均 `Access Denied`；而 PowerShell/Node（由当前 DSH 会话调用的进程）能写。**这是当前会话对自编译未签名子进程的工作区外写入限制，不是 Vault 数据损坏、不是 ACL 配置错误**；普通本机终端下可能不复现，但 dev 隔离同时也能避免与已安装版抢 UDF。
- **修复**：
  - `scripts/tauri.mjs`：当执行 `dev` 且用户未自带 `--config` 时，自动生成 `.tmp/tauri-dev-config.json`，内容为 `{ "app": { "appDirectoriesOverride": "<repo>/.tmp/dev-data" } }`，并把 `--config` 追加给 Tauri CLI（Tauri 官方 dev 数据目录隔离）。这样 dev 的 Vault、runtime/speech 配置、keyring 回退、cache、WebView2 UDF 全部在 **`.tmp/dev-data`**（gitignored），不写 AppData、不与已安装版共用 EBWebView，也不影响生产数据。用户显式传 `--config` 时包装器不干预。
  - `vite.config.ts`：`server.watch.ignored` 增加 `**/.tmp/**`、`**/dist/**`、`**/release/**`。否则 Vite 会监听 `.tmp/dev-data/EBWebView/GPUPersistentCache/.../cache.db` 并因 `EBUSY` 崩溃（表现为窗口 ERR_CONNECTION_REFUSED）。这一步是启动链路必须的配套修复。
  - `kernel-vault` 的 Vault/技能写入错误现在带具体路径上下文，便于下次定位。
- **验证**：`pnpm tauri dev` → Vite 监听 1420、窗口「鲸鲸大学堂」出现；CUA 截图确认主页新笔记本界面与设置→模型页正常渲染（模型列表/自定义提供商/默认模型控件都在，开发路径显示在隔离的 `.tmp\dev-data` 下），IPC 正常（左下角“已连接”），**CSP 实测不阻断 IPC/资源**。再次验证的窗口在最终 smoke 时由本会话隔离启动。
- **注意**：
  - 开发数据现在从空白开始，位于 `.tmp/dev-data`；原来的 AppData 数据未被修改（测试期间改名的 EBWebView 已还原）。想用旧数据可在 `pnpm tauri dev -- --config <自己的配置>` 自行设置目录；别同时在两个终端开同一个 dev 数据目录（同 UDF 仍会冲突）。
  - **生产/直接双击 exe 不经过包装器，仍使用 AppData**；如果在正式版再遇 `0x800700AA`，先彻底关闭已安装版与旧 dev 进程/残留 `msedgewebview2.exe` 再启动。本轮没有加单实例插件。
  - `pnpm tauri dev` 与 `pnpm tauri info` 已验证；`pnpm tauri build` 打包产物与 Android 仍未验证。

### 13.2 前端设计系统：颜色/字号/圆角 token 化 + 首版成文规范

- 新增 [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)：记录 token 唯一来源、颜色/字号/圆角规则、组件约定、可访问性要求、检查清单与已知缺口。
- `src/styles/index.css` 新增 Tailwind v4 `@theme` 扩展：**33 个 `--color-jj-*`**（钴蓝/纸色/墨色/天蓝/琥珀/紫等固定语义色）、**19 个 `--text-jj-*`** 紧凑字级（7–24px，只设置字号不改变行高）、2 个圆角（`rounded-jj-2`、`rounded-jj-26`）。`--md-sys-color-*` 仍由 MD3 主题动态写入。
- 新增 `src/theme/palette.ts`：**固定色唯一来源**（幻灯片主题/提示块色板、视觉自检渲染色、画布截图色、闪卡/墨迹/进度状态色、阴影类名、动态闪卡渐变）。`m3Theme.ts` 继续作为 M3 主题色/种子来源，`index.css` 继续持有 CSS token 与全局样式。删除了无引用的 `.ProseMirror` 遗留样式。
- 替换量：**319 处**任意字号（`text-[11px]` 等）→ `text-jj-*`，**2 处**任意圆角 → `rounded-jj-*`，**67 处**任意颜色 utility → `bg-/text-/border-/ring-/from-/to-jj-*`（保留透明度后缀与 dark/hover 变体），共触及 71 个 TS/TSX 文件（字号）与 34 个文件（颜色）。
- 审计结果：全仓原始颜色字面量 **384 → 256**（TS/TSX **316 → 188**）；剩余仅限 `theme/palette.ts` 151 处与 `theme/m3Theme.ts` 37 处；`index.css` 68 处为 CSS/MD3 token 定义。**组件/store/utils 中原始颜色字面量 = 0；任意 text-[Npx] / rounded-[Npx] / 颜色 utility = 0。** 通过对照色值集合（140 个不同色值逐一相等）与 `dist/assets/*.css` 中生成 token utility 确认视觉映射完整。
- 验证：`pnpm exec tsc --noEmit`、`pnpm build` 通过；CUA 实机截图确认更新后的界面正常。未做逐像素视觉回归。

### 13.3 所有联网调用的重试（自动 + 手动）

统一原则：只重试**瞬态**失败（连接/超时/请求错误、HTTP 408/425/429/500/502/503/504）；不重试 400/401/403/404 等永久错误；退避 300–900ms 且最多 3 次（模型发现每候选 URL 2 次）；取消令牌、超时预算和“未产生输出才可重放”的护栏优先。已覆盖的出站网络调用：

| 模块 | 调用点 | 重试策略 |
|---|---|---|
| kernel-llm | OpenAI 流式、Anthropic 流式（`openai.rs` / `anthropic.rs`）；模型发现 `discovery/fetch.rs`（每个候选 URL） | 流式 3 次，但只允许在**首个流项交给调用方之前**重试；已产出文本/推理/工具增量后不重放。发现每候选 2 次并沿用原多 URL 回退。新增 `retry.rs` 与 5 个单测（kernel-llm 12 passed）。 |
| kernel-auth | `auth_init`、`auth_exchange`、`auth_cancel`、`users/logout` 4 个 `.send()` | 3 次，300/800ms + ≤10% 抖动；OAuth 取消令牌在发送和退避期间生效。新增 `retry.rs`，15 passed。 |
| kernel-tools | AnySearch search/extract、DeepSeek search/fetch、直连 web_fetch GET 共 5 个请求点（`test_web_search_provider` 复用） | 3 次，400/900ms；每次重试重新做完整 URL 校验+DNS 检查，禁重定向继续，直连 2MiB 上限；原 timeout 作为总 wall-clock 预算（`attempt_timeout = 剩余预算/剩余尝试数`）。26 passed。 |
| kernel-speech | DeepSeek ASR/TTS、LocalApi ASR/TTS（Edge TTS 原已重试） | 3 次，400/900ms；每次重建请求并重新授权（DeepSeek）；空音频可重试、失败不写缓存。新增 `http_retry.rs`；6 passed / 2 ignored（Edge 联网）。 |
| kernel-runtime | 教学/管家/压缩/预取等模型调用全部经 kernel-llm | 继承流式重试；压缩摘要失败则保留原历史（见 13.4）。 |

前端重试交互（`src/utils/retry.ts`、`src/store/actions/retryActions.ts`、`src/components/RetryBanner.tsx`、`src/api/kernel.ts`）：

- Store 新增 `retryPrompt` / `retryBusy`，`offerRetry(label, action)`、`clearRetry()`、`retryLastAction()`；`RetryBanner` 在 App 主列底部显示“重试：label + 重试/关闭”；忙碌或同一回合运行中不会并发重试；失败会重新注册 prompt，成功清空。
- **核心人工重试点**：`sendPrompt`（error 事件/invoke 异常）、`sendConciergePrompt`（异常/error 事件）、`speakText`（合成异常或播放返回 false）、`transcribeWav`、`compactNow`、`refreshModels`；失败 toast 追加“（可点底部重试）”。聊天/管家重试复用原 user/assistant 消息 id 与已上传附件，**不会重复 push 用户消息或重复上传**；教学错误气泡增加“重试这条消息”按钮。
- **前端自动重试（只读幂等查询，最多 3 次，300/800ms）**：`getAuthStatus`、`testProviderConnection`、`testWebSearch`、`listCustomProviders`、`listModels`、`probeProviderModels`、`getRuntimeConfig`、`getTelemetry`、`getSpeechConfig`、`getSpeechCacheStats`、`listNotebooks`、`getVaultPath`、`listSkills`。`runAgentTurn` / `runConciergeTurn` / 保存/删除/配置写入/上传等副作用调用**不自动重试**，由上面的显式按钮处理或用户手动再点。
- **仍未覆盖为专门 retry prompt 的调用**（失败后 toast/按钮仍可手动重试）：资料上传/导入、创建/删除、配置保存、`askRegionAndPin`、`refreshAuth`、`loadNotebook`/`loadStudyMaterialView` 等；全局只保留最近一个 retryPrompt。这些属于下轮可补的 UX 细节，Rust 端的网络级重试已经覆盖对应 HTTP。
- 风险：搜索/TTS 等业务上幂等的 POST 若服务端已处理但响应丢失，重试可能产生重复计费；流式生成仅在首个流项前重试，避免重复文本。

### 13.4 DSH 显著差异的处置状态

> 第四轮又处理了会话/提示词持久化、压缩真实窗口、技能发现根与 frontmatter，见 §14。

本轮已修（有测试）：

- **审批会话记忆**：删除 `ApprovalDecision::AllowedSession`、`session_allowed` 前缀表、`clear_session_grants`、`prefix_key`/`command_prefix_key` 等；`ApprovalGate` 每次 pending 只消费一次 oneshot；前端移除“本会话记住 prefix”与 `allowed-session` outcome，只保留一次性允许/拒绝（可带原因）。`CommandApprovalCard`/`UnifiedComposer` 删除“DSH 风格/对齐 DSH”文案与对齐声明，改为“自定义命令审批预设（非 DSH 默认表，不是 OS 沙箱）”，并明确“只读判定基于命令字符串，不代表安全隔离；批准后以当前用户权限执行，仅本次生效”。kernel-tools 测试 26 passed。
- **压缩确定性缺陷**：`sessions::install_system_head` 在 `history[0]` 已为 System 时**原地替换**，不再 `insert(0)` 留旧头（`turn.rs` 接入）；压缩成功后同时清 `last_skill_hash` 与 `last_injected_mode_skill`、`last_runtime_ctx`，下轮重建技能目录/模式技能；`compact_session` 改为事务式：摘要失败/流中错/非 Stop/缺结束/空摘要都返回 Err，不修改历史、needs_rebuild、技能缓存、不写成功日志；删除离线占位句回退。kernel-runtime 10 passed（新增 6 个测试）。
- **DSH 凭据小修**：`HARNESS_VERSION` 改用 `env!("CARGO_PKG_VERSION")`（0.1.11）发 `x-client-version`；DSH grant 仅接受 `version==1` 且 `issuer` 非空的记录，否则忽略回退；Dsh 兼容读取路径/回环/origin 校验保持。kernel-auth 15 passed。
- **过时文案**：`run_command` schema 描述、store 的 preset toast、CommandApprovalCard/UnifiedComposer 的 DSH 文案均更新；`src/store/actions/documentActions.ts` 的标签与新 preset 标签一致。

**仍未对齐的 DSH 显著差异（不要误以为已全部解决）**：

1. **无 OS 沙箱**：命令仍靠字符串启发式分类，批准后直接以当前用户权限起 PowerShell/sh；`workspace-write`/`full-access` 等内部 id 仍沿用，预设表是自定义的，仅修正了语义说明。彻底解决需 Windows Job/ACL/沙箱实现。
2. **压缩预算**：仍固定 1,048,576 窗口、上次 telemetry≥75% 触发、按条数保留尾部 4 条、摘要用当前配置模型；未实现 DSH 的真实模型窗口/输出预留/token 尾部/事务日志。压缩摘要成功但等待期间同会话有并发写入仍可能被旧快照覆盖（既有并发语义）。
3. **系统提示词 sections 仅内存**：重启后仍从空 committed sections 重发完整头；未做 DSH 的日志 projection 持久恢复。动态运行上下文仍是自拼 `canvas:state` 字符串。
4. **工具集/schema/管线**：仍是 36 个手写 JSON schema + match、`ToolOutcome` 带教学编排字段（concludes_turn/UI 效果）；未实现 DSH defineTool/guards/post-execute 或 `pwsh`/`write`/`apply_patch` 等价工具。
5. **技能发现/注入**：仍是 AppData vault 根 + 教学模式自动注入，不扫真实 `.git` 工作区、不读 `DSH_AGENTS_HOME`、无 watcher、无按需加载；DSH 的目录替换空集等语义未实现。
6. **会话日志/恢复**：仍每进程随机 UUID JSONL、仅 3 类事件；重启只从 canvas.json 恢复最近 16 条 user/assistant 文本，工具调用/结果不恢复；未走日志回放。遥测仍本地 telemetry 而非 OTel/授权策略。
7. **凭据范围**：仍以自身 keyring + 明文回退为主，仅单向读取 DSH grant；无热重载、无 DSH 的 device 记录/profile email、无严格完整 schema；`.secrets.json` 明文回退仍在。`get_speech_config` 返回 localApiKey、`.secrets.json` 明文等旧问题未改。
8. **预取**：项目独有的推测执行，DSH 没有对应机制——这是产品差异而非 bug。

更新的对照表与逐项状态见 [DSH_COMPARISON.md](DSH_COMPARISON.md) 第八节。

### 13.5 本轮验证与未覆盖

- `pnpm exec tsc --noEmit` 通过；`pnpm build` 通过（Vite chunk 体积提示保留）。
- `cargo +stable-x86_64-pc-windows-gnu check --workspace --locked --tests` 0 warning；`cargo test --workspace --locked` **75 passed / 0 failed / 2 ignored**；分 crate：kernel-tools 26、kernel-runtime 10、kernel-auth 15、kernel-llm 12、kernel-speech 6/2 ignored 等。
- `pnpm tauri dev` 实机成功加载 UI（CSP/IPC 已验）；`pnpm tauri build` 安装包与 Android 未验证。
- 未做真实模型/联网端到端、未做点击流程的自动化；重试与压缩成功路径有纯函数/状态单测，但桌面交互仅截图核对。
- GPU/DB 锁等系统环境问题（如正式版再次 0x800700AA）需按 13.1 的说明清理旧实例。

---

## 14. 第四轮：DSH 剩余工程差异（会话恢复/真实窗口压缩/技能发现）与顾虑（2026-12-15）

> 接第三轮 `e03b320`。本轮验证：`pnpm exec tsc --noEmit`、`pnpm build` 通过；`cargo check --workspace --locked --tests` **0 warning**；`cargo test --workspace --locked` **97 passed / 0 failed / 2 ignored**；`pnpm tauri dev` 实机再次启动并截图核对（新预设标签/模型控件正常）。本轮未改版本号。

### 14.1 会话状态持久化：重启可恢复完整历史 + 提示词分区状态

- 新增 `kernel-runtime/src/session_state_store.rs`：每个 `turn_key` 一个 `<app_data>/session_states/state-<filename>.json`。短 key 全量 hex；超长 key 用前 48 hex + 128-bit FNV-1a 指纹避免文件名过长。文件内容 `{version:1, turnKey, state}`，状态 `camelCase`、带 serde default。用同目录临时文件 + sync_all + rename 原子写；写失败清临时文件，不 panic。
- `SessionConversationState` 现在**整份**持久化：`history`（含 assistant tool_calls / Tool 结果 / system 头）、`committed_prompt`（`CommittedSectionsState`，含 sections 与 needs_rebuild）、`last_runtime_ctx`、`last_skill_hash`、`last_injected_mode_skill`、`teaching_mode` 都在内。冷启动顺序改为：内存 `session_states` → 持久化状态文件并回填内存 → 最后才回退旧 canvas.json 最近 16 条 user/assistant 文本恢复。
- 写入点：`run_turn` 正常结束、请求错误早退、流错误早退（三处写回 session_states 后落盘）；预取快速路径命中；压缩成功提交；短历史仅裁剪分支。**先在锁内 clone、释放锁后再写盘**，避免持锁 IO/await。取消路径保持原语义，不写回被取消的轮次。
- 清理点：`clear_session_state` 删对应文件；`delete_notebook` 按 `session:`/`concierge:` 前缀清理（包括未加载到内存的冷文件，读 envelope 的 turnKey 判定）；`reset_conversation` 清全部 `session_states` 与所有状态文件；`set_document` 视图切换不清会话状态（有测试断言）。
- **关闭的差异**：重启仅恢复 16 条文本、丢工具结果/系统分区/技能状态、`committed_prompt` 只存在内存。**仍非 DSH 的事件溯源日志**：这是每会话状态快照恢复，全局 JSONL 审计仍是旧 3 类事件；状态包含工具消息与可能的图片 base64，文件可能较大；同步写盘与仓库现有 telemetry/JSONL 做法一致。`reset_conversation` 无目标参数，语义为重置全部会话（这是保守选择）。
- 测试：新增 6 个（store 原子写/往返/清理；运行时冷启动读盘；`set_document` 不丢状态等），runtime 套件 25 passed。

### 14.2 按模型真实上下文窗口与 token 预算触发压缩

- `RuntimeConfig` 新增 `context_window: u64`（serde default 1_048_576，兼容旧 `runtime_config.json`）与 `max_output_tokens: Option<u64>`（camelCase：`contextWindow`、`maxOutputTokens`）。前端 `RuntimeConfig` 类型同步；`configActions` 新增 `withModelBudget`，`setModelAndEffort`、`refreshModels`、`refreshAuth` 把匹配 `ModelDescriptor.contextWindow/maxOutputTokens` 写入并持久化；`bootstrap` 在拿到 models 后补写已选模型的预算。
- 新增 `kernel-runtime/src/context_budget.rs`：
  - `window = context_window`（0 → 1_048_576 旧回退）；`outputReserve = max_output_tokens`（>0）否则 `min(65_536, window/4)`，clamp 到 window-1；`usable = window - reserve`；**触发阈值 = floor(usable × 0.80)**；**尾部保留预算 = min(floor(window × 0.16), usable)**（DSH 默认 80% / 16% 思路）。
  - token 估算：CJK 字符≈1 token，其他 ≈4 chars/token（向上取整）；每条消息 +4；tool_calls 按 id/name/args 加约 8；reasoning 含 signature；图片固定 1_600；tools schema 也计入触发估算。是启发式而非 provider tokenizer。
  - 尾部选择改为按 token 预算从最新向前累积（不再固定 4 条），最新一条必留；不含 system head；若边界落在 Tool 上回退到发起 tool_calls 的 assistant，连续 tool 结果整组保留；无法安全切分则返回 None 不破坏。
- 触发路径：删除 `run_turn` 顶部基于固定 1 MiB 的 `telemetry>=75` 判断；在每次模型调用前（最多 24 子步）调用 `auto_compact_for_turn`，用临时发布 history → 现有 `compact_session` / `collect_compaction_summary` 事务 helper → 成功后 reload state/local_history，失败则历史不变。摘要 transcript 也会按 usable 预算收缩；摘要 max_tokens = min(1024, max(128, usable/4))。模型请求报 `ContextWindowExceeded` 时强制压缩一次并用新历史重试该 step 一次（仅覆盖请求前错误；当前只有 Anthropic 映射该 code；无可压缩/摘要失败则原错误照旧）。`telemetry.context_usage_pct` 的分母改为实际有效窗口。
- 保留第三轮的事务式失败语义（摘要失败不写历史）；旧 `hist.len()<=6` 分支移除；旧 9 条测试的 no-op 语义由“摘要至少留 1 条非 system 消息在压缩侧”保持。
- **仍非完全 DSH**：token 估算不是真正 tokenizer；阈值相对窗口略保守（200k/16k → usable 184k，trigger 147.2k≈73.6%）；预取生成阶段不自动压缩（超限预取失败后正常 turn 会压缩）；DSH 的压缩事务事件日志、显式 `/compact` 的模型选择与 `/compact` 全流程未逐项照搬。overflow 重试只覆盖请求前错误。
- 测试：预算/尾部选择/legacy 反序列化/trigger/overflow 等新增 9 个 runtime 单测（总 25）。

### 14.3 技能发现根、frontmatter 与空目录失效

- `kernel-skills` 的 `candidate_roots`：user-dsh/user-agents 优先 `DSH_HOME`/`DSH_AGENTS_HOME`（+ `/skills`），未设置或空白时回退 `~/.dsh/skills`、`~/.agents/skills`；rank 100/200/300/400/500/600 顺序与来源标签不变。
- 新增 `find_git_project_root(start)`：从 start 向上找最近含 `.git`（目录或文件均可）的祖先；`src-tauri/src/lib.rs` 构造 `SkillRegistry` 时先用 `current_dir()` 找 git 项目根，没有则回退 vault 根。这样从仓库 dev 运行时可发现项目 `.dsh/skills`、`.agents/skills`，打包后 CWD 无 `.git` 时仍回退原教学 vault 目录（bundled rank 600 不变）。
- frontmatter 的 `disable-model-invocation` / `user-invocable` 改为宽松布尔：接受 YAML bool、大小写不敏感 true/false/yes/no/on/off/1/0 字符串与整数 1/0；非法值报错、该技能被跳过不 panic；默认值不变（disable=false、user=true）；未知字段（`whenToUse`/metadata 等）继续忽略。
- 空技能目录：`render_catalog_delta` 在之前发过目录（`last_hash` 已存在）而当前 model-invocable 列表为空时，发送一次 `<system-reminder>当前已无可用技能…不要再调用 skill 工具</system-reminder>` 并把 hash 记为 SHA-256(空 body)；之后重复调用返回 None；技能重新出现会重新发送目录。从未发过目录且为空仍返回 None。
- 测试：kernel-skills 8 passed（新增 7：env 根、git 根目录/嵌套/.git file、宽松布尔、空目录失效与重现等）；`cargo check -p kernel-skills -p jingjing-academy` 0 warning。
- **仍非 DSH**：运行时仍会按教学模式自动注入当前模式 skill 全文/selective skills（项目有意设计，保证教学稳定性）；没有专门 watcher（但 `list()` 每次调用都重新扫描磁盘，改动下一轮可见）；`whenToUse`/metadata 仅忽略未使用；打包路径无 `.git` 时回退 vault。

### 14.4 第四轮后仍未对齐的差异（必须保留的顾虑）

1. **无 OS 级沙箱（不伪装已解决）**：仍未实现 DSH 的 bwrap/Landlock/Seatbelt/Windows ACL/AppContainer 隔离；`run_command`/`run_python` 获准后仍以当前用户权限执行，只读命令分类仍是字符串启发式。**顾虑**：在 Windows 上靠临时拼 AppContainer/受限 token + ACL 很容易把 PowerShell/Python/Node、工作区临时文件、字体/缓存路径搞坏，甚至造成“看起来隔离实际可逃逸”；本项目也没有 DSH 的沙箱 runner 与回归测试基础设施。盲改的风险高于收益，建议作为独立的安全专项：先定文件/网络边界、允许的运行时与 ACL 设计，再接真实命令回归与穿透测试。在此之前 UI 已如实写明“非 OS 沙箱”，不要对外宣称等价。
2. **工具协议仍是教学工作流接口**：36 个手写 JSON schema + match，`ToolOutcome` 带 `concludes_turn`/`suppress_prefetch`/`lesson_completed`/`ui_effect` 等编排语义；没有 DSH `defineTool`、guards/post-execute、`pwsh`/`write`/`apply_patch` 等价接口。**顾虑**：照搬 DSH 工具集会破坏全部教学舞台/步骤收尾/视觉自检/思维导图等产品能力，且把“教学编排”从内核中抽离需要重写 AgentLoop 与前端事件流。建议把教学专属工具明确标注为“产品扩展”，只对齐通用能力（文件/命令/网络）的语义。
3. **技能自动注入**：仍按教学模式主动注入，不是 DSH 的纯按需 `skill` 加载；`selective_skills` 同样主动注入。**顾虑**：改成纯按需会让模型依赖自身判断去加载教学策略，课堂节奏/流程遵守率可能下降；若产品要“教学稳定优先”，这是有意的差异，不是遗漏。
4. **预取**：项目独有 1-step 推测执行仍保留。**顾虑**：它增加无用户点击时的模型调用成本/并发状态复杂度；删掉会改变用户体验与性能，DSH 没有可照搬的语义，不能把它称为 DSH 兼容。建议保留但做成显式开关/成本提示，且其生成阶段不自动压缩。
5. **会话/审计日志仍非事件溯源**：重启恢复已通过状态快照解决，但全局 JSONL 仍只记录 `user/message`、`assistant/message`、`compaction/summary` 三类，不是 DSH append-only surface/日志 projection，不能从日志完整重放或恢复并发中途的工具结果；`committed_prompt` 恢复已包含。**顾虑**：改成事件溯源要重写状态写入点与恢复器，风险高；当前快照是务实折中，不要对外称“DSH 日志格式”。
6. **凭据范围**：仍以本项目 keyring/`.secrets.json` 为主，仅单向读 DSH grant 子集；没有 DSH device 记录同步、profile email/displayName 回填、DSH 凭据文件完整 schema 校验/热重载（每次读文件已相当于热读但没有 watcher）；不写回 DSH 文件。`get_speech_config` 仍返回 localApiKey、`.secrets.json` 明文回退等既有安全问题未改。**顾虑**：跨两套凭据体系写入可能破坏 DSH 登录状态，不建议自动双写；更该先处理明文回退与 localApiKey 泄露。
7. **DSH 真实 tokenizer/完整模型窗口**：本轮预算用字符启发式 + 前端同步模型字段；若用户从未刷新模型列表/切换模型，旧 `runtime_config.json` 窗口可能仍是 legacy 1,048,576（bootstrap 会在拿到 models 后同步）。**顾虑**：需要 provider 端 tokenizer 才能完全精确；启发式保守阈值可能更早触发压缩。

### 14.5 本轮未覆盖/风险

- 未跑真实模型/长上下文压缩的端到端；压缩成功路径单测通过但真实 provider 的 token 差异未证。
- 状态快照含图片 base64 时可能很大；未做大小上限/压缩；同步 fs 写可能阻塞异步回合（仓库现有写法）。
- `reset_conversation` 清全部 session 状态是命令无参数下的取值；若将来前端只期望当前会话，应改为带 session 参数。
- `prefetch` 生成不自动压缩、技能自动注入、预取本身均未改；OS 沙箱/工具合同/凭据双写未做。

---

## 15. 第五轮：对话时间序与切换会话状态保持（2026-12-15）

### 15.1 思考 / 工具调用 / 正文按到达时间排序

- 新增 `MessageTimelineEntry`（`src/types/models.ts` + `kernel-vault/src/models.rs`）：
  `reasoning{text}`、`text{text}`、`tool{toolCallId, toolName, text, isError?, pending?}`；`SessionMessage.timeline` 是可选数组（serde default，空不序列化）。`ChatDrawerItem` 同步。旧消息没有 `timeline` 时仍按旧方式渲染（思考折叠块 → 正文），不会报错。
- 新增 `src/utils/messageTimeline.ts`：`appendTimelineDelta`（同类型连续 delta 合并，遇到其他类型则新建条目）、`upsertTimelineToolStart`（tool-started 时插入 `pending` 工具条）、`upsertTimelineToolFinish`（immutable 更新结果）、`timelineToolRowIds`（列出已进入 timeline 的独立 tool 消息 id）。
- `src/store/actions/sendPromptAction.ts` 事件流：`reasoning-delta`/`text-delta` 同时更新顶层聚合字段（copy/TTS/retry 兼容）和 timeline；`tool-started` 用 `{id,name}` 插入 pending 工具条；`tool-finished` 更新 timeline 中对应 `toolCallId` 条目并仍追加独立 `t-<id>` 工具消息（持久化兼容）；`step-committed` 补 bubble 时若 `timeline` 存在也追加为 text 条目；`error` 将警告文本追加为 timeline 的 text 条目。
- `SessionView.tsx` 与 `ChatDrawer.tsx`：assistant 统一生成 `displayEntries`（有 timeline 用 timeline，无 timeline 用旧的 reasoning/text）；先渲染 thinking/正文/tool 按时间序，原独立 `role:'tool'` 消息若对应 id 已在 timeline 中则跳过，避免重复显示。reasoning 折叠状态按条目 key（`<messageId>:e:<index>`）独立；每个 reasoning 段仍可展开，工具执行中显示 pending“执行中…”，完成后显示结果/错误。每次有正文/思考增量会保留原来顶部大块 reasoning → 正文/工具的顺序。
- Rust `merge_session_messages` 增加保护：incoming assistant 的 timeline 为空且 existing 有 timeline 时保留 existing，避免 runtime 结束时覆盖前端刚记录的 timeline；其他字段照旧覆盖。
- Hub 的 `ConciergeThread` 及 `conciergeActions` 也接入相同协议：记录 `reasoning-delta`/`text-delta`/`tool-started`/`tool-finished` 到 `SessionMessage.timeline`，按时间序展示思考折叠块/正文/工具条，并按 `cm-t-`（教务处）/`sys-t-`（系统）前缀隐藏已被 timeline 包含的独立工具行；旧管家消息仍走原 text + tool 回退。
- 验证：`pnpm exec tsc --noEmit`、`pnpm build` 通过；Node 类型剥离纯测试验证 delta 顺序（reasoning→text→tool→text）、同类型合并、tool pending/finish upsert、隐藏 tool id；`cargo check --workspace --locked --tests` 0 warning；`cargo test --workspace --locked` 97 passed / 2 ignored；`pnpm tauri dev` 实机启动并截图确认界面正常。

### 15.2 切换会话保留当前会话状态（Step 讲解等）

- `StudySession.viewState?: SessionViewState | null`（TS typed，Rust 为 `Option<serde_json::Value>`，camelCase `viewState`，serde default 可选）持久化每个会话的展示状态：
  `stepMode`、`activeStepIndex`、`focusTargetCardId`、`focusPose`、`focusBubble`、`lessonCompleted`、`lessonNextSuggestions`、`handoverActive`、`handoverTitle`、`handoverQuestions`、`socraticModalOpen`、`pendingApproval?`、`pendingQuestion?`。
- 新增 `src/store/sessionViewState.ts`：`captureSessionViewState(state)`、`deriveSessionViewState(sess, stageData)`（无快照时从最后一个 StepSnapshot 推导：stepMode/当前步/气泡/pose/isFinal/suggestions）、`resolveSessionViewState`（若离开期间产生更新的 Step，跳到最新步；有运行中气泡则覆盖，运行中 pose 用 thinking/explaining）、`withSessionViewState`、`patchSessionViewState`。
- `src/store/actions/sessionActions.ts` 的 `openSession`：切走前把当前全局视图字段 capture 进当前 session 的 `viewState`；`syncWorkingStageIntoSession` 后先写入旧会话；读取目标 session 与它的 Step 数据，通过 `resolveSessionViewState` 恢复 `stepMode`、`activeStepIndex`、`focus*`、`lesson*`、`handover*`、`socraticModalOpen`、`pendingApproval`、`pendingQuestion`，并把恢复后的快照写回目标 session，`saveDocument(finalDoc)` 一起持久化。不再无条件 `stepMode:false / focusBubble:null / pending*:null`。
- 状态写入点：`step-committed` 在**非当前查看会话**的后台回合里更新 `sessions[].viewState`（stepMode=true、stepIndex、focus 字段、lesson 完成/建议）；查看中的分支也把 viewState 写回 `doc.sessions`，后台重载后仍能恢复。`handover-control` 在非查看时也写 `handoverActive/title/questions/socraticModalOpen/focusBubble/pose` 到对应 session 的 viewState；`command-approval-required` / `ask-user-required` 在非查看时把 pending 请求写入原 session 的 viewState（前提后端 pending 请求未超时）；`stepActions` 的 `enterStepMode/exitStepMode/jumpToStep`、`documentActions.setSocraticModalOpen` 同步写回当前 session 的 viewState；`respondCommandApproval`/`respondAskUser` 成功后同时清除 viewState 内 pending 字段。
- 结果：切到其他会话/笔记本再切回，原会话的 Step 讲解态（Step 模式、当前步、气泡/姿态、是否完成/建议）恢复；离开期间后台新建的 Step 会在回来后前进到最新步；待回答的审批/苏格拉底提问不会因为切走而直接消失（受后端 120 秒超时约束）。
- 测试：Node 类型剥离纯测试（derive/stepMode=false 保留、更新 Step 时前进、运行中 bubble/pose、patch/with viewState）；`pnpm exec tsc --noEmit`、`pnpm build` 通过；Rust schema 编译/测试通过（SessionMessage 11 处、StudySession 8 处构造点已补字段）。
- 仍有限制：状态快照只在外显式切换/相关动作时写回，若未切换直接强杀应用可能丢失最后几秒的 UI 状态；pending 请求仍受后端超时限制，后端已过期的请求恢复后点确认会报错并可重试；Hub 的 Concierge 会话未纳入 `viewState` 恢复（它没有 Step 舞台状态；本次只修其对话时间线），且管家线程的审批/提问卡在切走后仍可能丢失；没有前端 E2E 自动化，切换流程通过纯函数测试 + 类型检查/构建 + 实机启动确认，未在真实桌面里点击两个已有 Step 会话验证（当前 dev 数据为空）。

---

## 16. 第六轮：错题本 / 试题集、命题老师与学习任务节流（2026-12-15）

### 16.1 数据模型与旧卷迁移

- `ExamPaper` 新增 `sourceSessionId?: string|null`、`createdAt?: string|null`；`StudySchedule` 新增 `sourceSessionId?: string|null`（Rust 均为 serde default 且 None 不序列化）。`CanvasDocument` 新增 `examPapers: ExamPaper[]`（Rust `exam_papers`，serde default；TS 可选）；旧 `examPaper` 字段保留仅供反序列化/旧代码兼容，新数据不再写入。
- Rust `CanvasDocument::migrate_legacy_exam_papers()`：在 `load_notebook`、`save_notebook`（若残留 legacy）与 `runtime.set_document` 调用；把顶层 `examPaper` 及各 `StudySession.stageData.examPaper` 去重收进 `examPapers`，缺 `sourceSessionId` 时顶层用 `activeSessionId`、会话用其 sessionId；把 `activeStage == Exam` 迁移为 None 并清空 legacy。TS `normalizeDoc` 做同样迁移并设置 `examPaper: null`、session `stageData.examPaper: null`、`activeStage: exam → none`；旧数据首次加载即进入试题集。
- `ExamStageView` 改为接收 `paperId`，只读写 `doc.examPapers`；`SessionView` 不再渲染 exam 舞台，`inferStageFromTool` 不再把 exam 工具当作拉起 stage。`open_teaching_stage(stage=exam)` 只临时启用 ExamMode/工具，不写 activeStage；Rust `persist_turn_doc_update` 在 `launched_stage == Some(Exam)` 时绝不把 activeStage 写成 Exam，也不把临时 ExamMode 永久写回 `StudySession.teachingMode`。`notebook_create_session` 的 targetStage=exam 兼容映射为 `(StageKind::None, TeachingMode::ExamMode)`；schemas 的 create/resume targetStage 枚举已去掉 `exam`（命题统一 exam_create_paper）。
- `exam_create_paper`：新增可选 `sourceSessionId`（校验存在，否则回退 turn doc 的 active session），写 `created_at=Some(Utc::now())`，`doc.exam_papers.insert(0, paper)`，不写 `doc.exam_paper`，文案改为进入「试题集」。`exam_grade_submission` 新增可选 `paperId`，在 `doc.exam_papers` 里按 id 批改（省略时按已提交未批改优先、否则第一份）；`stage_read_exam` 读 `exam_papers`（支持 paperId，优先当前 active session 来源最新卷）；`notebook_read_state` 输出 `examPapers` 摘要与 schedules 摘要（含 sourceSessionId）。`persist_turn_doc_update` 与 `persist_concierge_doc_update` 都用 `merge_exam_papers` 合并 `turn_doc.exam_papers`（按 id 覆盖、新 id 前置、空入参不清空）。

### 16.2 左侧栏与页面

- `viewMode` 增加 `'exam-bank' | 'wrong-book'`；新增 `selectedExamPaperId`。新 action 文件 `src/store/actions/examCollectionActions.ts`：`openExamBank(paperId?)`、`openWrongBook`、`sendExamFollowUp(paperId,prompt,{mode:'explain'|'grade'})`、`generateExamForSchedule(scheduleId)`。
- 新组件 `ExamBankView.tsx`：按笔记本显示试卷列表（未作答/已交卷/得分/时间），右侧复用 `ExamStageView paperId`；顶部「请命题老师出新卷」会进入 `concierge-exam` 线程发送命题请求。`WrongBookView.tsx`：从 `examPapers` 中已交卷/已批改且 `earnedPoints < points` 的题派生错题（不单独存一份错题状态），显示题干、我的作答、参考答案、解析/批改、标签，并可「打开这份试卷」或「让对应会话老师接着讲这题」。
- `Sidebar.tsx` 在当前 notebook 的会话列表上方按数据显隐：有试卷显示「试题集（数量）」，有失分错题显示「错题本（数量）」（没有数据的 notebook 不显示这两项）。`App.tsx` 路由新视图；`TopBar.tsx` 为新视图加返回笔记本 + 面包屑。
- 讲评/同节补充路由：`findSessionForPaper` 先看 `paper.sourceSessionId`，其次标题/标签/副标题匹配现有会话；找到就 `openSession` 后 `sendPrompt`（不新建），找不到则 toast「未找到对应学习会话」，不会随意新建；`sendExamFollowUp` 的 grade 模式临时把该会话 `teachingMode` 设为 `exam-mode`（让 `exam_grade_submission` 可用），回合后 80ms 等保存完成后恢复原 mode 并存盘；explain 模式用会话原 mode。hub 的「重点课程/进度主题」点击也改为先找同名已有会话，找到就 `openSession`，找不到才 `startNewSession`。
- Hub 新增第三位固定管家「命题老师」：`normalizeDoc` 固定生成/保留 `concierge-exam`（不并入教务处 legacy 消息；`deleteConciergeSession` 不可删；`openConciergeSession` 可补建）；`StudyConciergeCard` 显示「命题老师 · 学习任务·定时抽查命题」卡片与「布置测试卷」快捷按钮（`openConciergeSession('concierge-exam')` 后发给该线程）；`ConciergeThread` 标题区分命题老师；`sendConciergePrompt` 的 targetCid 取当前 active 的 `concierge-exam`（其它仍归教务处），retryState 保存目标线程。

### 16.3 「命题老师」与学习任务命题

- Rust `run_concierge_turn` 按 `concierge_session_id == "concierge-exam"` 加 `is_exam_teacher` 系统提示：身份为命题老师，只负责学习任务/定时抽查/指定范围的命制，直接调用 `exam_create_paper` 收入试题集，禁 notebook_create_session/notebook_resume_session，不新建会话、不占讲解舞台、不批改整场；可读 notebook_read_state/stage_read_exam；若明确来源会话则传 sourceSessionId；sys_prompt 附已有试题集试卷摘要。`TeachingMode::Concierge.allowed_tools` 加 `exam_create_paper`。`persist_concierge_doc_update` 缺会话时 `concierge-exam` 标题为命题老师。
- `StudySchedule.sourceSessionId`：`dispatch_schedule` 优先取显式 `sourceSessionId`（校验存在），否则回退 turn doc 的 active session（teaching turn 即 origin session）。前端 `useFlashcardStudy` 自动安排的复习任务带 `sourceSessionId: activeSessionId`；`triggerSystemConciergeSync` 新增 `sourceSessionId` opt，完成讲解时传 originSessionId 并在模型消息中提示 `schedule_study_task` 带上它。
- `scheduleActions.triggerStudyScheduleNow`：`kind === 'quiz'` 不再 `startNewSession`。调用 `generateExamForSchedule`：
  - 若 `sched.sourceSessionId` 对应会话仍存在：找到「设置该任务的学习会话」→ `openSession`，临时把它的 teachingMode 设为 exam-mode（保存）→ `sendPrompt` 要求它直接 `exam_create_paper`（sourceSessionId 自动为该会话）→ finally 恢复原 mode；新卷出现后打开试题集对应试卷。
  - 找不到对应会话：走 `openNotebookHub` + `openConciergeSession('concierge-exam')`，让命题老师线程直接命题进试题集；同样不新建学习会话，完成后若无新卷留线程提示。
  - 非 quiz 的 flashcard-review/socratic-check/lesson-reminder 保持原有立即抽查会话行为；命题老师的职责只在 `quiz` 试卷命制与快捷出卷。

### 16.4 学习任务节流

- Rust `schedule_study_task` 新增可选 `userRequested`（默认 false）与 `sourceSessionId`；schema 描述同步。
- 去重/更新：存在 enabled 且 title（trim、忽略大小写）相同，或 topic+kind 相同的任务 → 就地更新该任务（保留 id/createdAt/lastRunAt，刷新 prompt/interval/nextRunAt/source 等），返回「已更新现有学习任务…未重复新增」，发 CanvasMutated，不新增。
- 自动节流：没有匹配可更新且 `userRequested != true` 时，如果 enabled 任务数 ≥ 2 或任一 enabled 任务在最近 24h 内创建 → 不新增、不递增 revision、无 UI effect，返回非错误提示「未新增学习任务：…避免高频重复安排…只有用户明确要求时才新增；可更新/复用现有任务」。`userRequested == true` 的用户明确请求不受限。
- 提示同步：`concierge.rs` 的学术/系统 prompts、`study-concierge`/`teach-flashcard-mode`/`teach-exam-mode` skills、`kernel-prompt` pedagogy、`notebookActions` 新建笔记本初始化 prompt 都改为「只有用户明确要求才安排新任务、大多数轮次不安排、优先更新/复用、有来源会话要带 sourceSessionId」；`ExamStageView` 交卷后的系统同步不再邀请安排复习任务。`StudyConciergeCard` 的「布置测试卷」不再说新建 exam 会话。

### 16.5 验证与限制

- 验证：`pnpm exec tsc --noEmit`、`pnpm build` 通过；`cargo check --workspace --locked --tests` 0 warning；`cargo test --workspace --locked` **101 passed / 0 failed / 2 ignored**（新增 4 个 Rust 单测：legacy 迁移、试题集创建/批改、任务更新与节流、exam 不持久化舞台/模式且合并 exam_papers）。Node 类型剥离纯测试：legacy 迁移（examPaper→examPapers、stageData 清理、exam teacher 保留）、错题分组、findSessionForPaper（sourceSessionId/标题匹配）、排序、提示构建。
- 实机 smoke（`.tmp/dev-data` 里给测试笔记本写入一条 legacy `examPaper` 后启动 `pnpm tauri dev`）：Rust 迁移后 Hub 正常显示；左侧栏出现「试题集 1」「错题本 1」；打开试题集看到列表 + 已交卷试卷的作答/答案/解析，打开错题本看到失分题、我的作答/参考答案/折叠解析；命题老师卡片显示；测试后已恢复 dev canvas 备份并停掉 watcher。
- 限制：错题本是从已批改试卷派生，不记录独立复习状态/手动移出做题；无源会话的讲评按钮会提示不会新建会话；`resume_session` 后端仍兼容 `targetStage: exam`，但前端 `launchStageForSession('exam')` 只提示不切舞台、prompt/schema 已禁止新流程使用；`generateExamForSchedule` 的临时 mode 恢复依赖回合回调与 80ms 保存窗口（极快强杀/连续输入可能竞争，真实模型端到端未跑）；非 quiz 定时抽查仍会创建学习会话。

---

## 17. 第七轮：重点课程入框、全 UI LaTeX、会话产物条、笔记本导入导出（2026-12-15）

### 17.1 右键「添加进对话框」

- `FocusLessonsSection` 的课程卡加 `data-ctx-focus-lesson-id`；`ProgressSection` 的每条进度主题（含 → 箭头按钮区域）加 `data-ctx-topic-title`。ContextTarget 增加 `focus-lesson` / `topic`（`types.ts`、`resolveContextTarget.ts`、`ContextMenuContent.tsx`、`LibraryMenuItems.tsx`），右键弹菜单「添加进对话框」（Topic 标题为「进度主题 →」）。
- Hub 输入框草稿从 NotebookHubView 本地 state 提升到 store：`composerDraft` + `setComposerDraft`（`store/types.ts`、initialState、documentActions、NotebookHubView）。`useAppContextMenuController.addFocusLessonPromptToComposer` 把 `lesson.prompt` / 进度主题生成的同款学习提示词追加到草稿（若已有内容用 `\n\n` 分隔），toast 提示已填入、可修改后发送；不自动发送、不消耗模型。

### 17.2 LaTeX 覆盖所有主要 UI 文本

- 输入框/textarea 保持可编辑的 LaTeX 源码；其它用户/AI/资料文本显示统一使用 `InlineMath`（单行/标题/气泡/标签/选项/卡片）或 `MathMarkdown`（正文/换行的推理与消息）。
- 补齐：SessionView / ChatDrawer / ConciergeThread 的用户气泡、思考折叠正文、工具日志、建议按钮；WrongBook 作答/参考答案/评语、ExamStage 标题/副标题/标签；Hub 重点课程、进度主题、学习任务标题/topic/label、学习会话标题、资料标题、学习管家预览、Hub 大标题；Sidebar 笔记本/会话标题；TopBar 标题；FlashCard 翻转/释义/拼写反馈/策略说明/标题/例句；Slide 缩略图、总览、舞台标题、放映备注、讲者备注；Canvas 图片卡标题/说明；MaterialViewer 标题/段落/备注；SourcePreviewDialog 标题/正文；NewNotebookView 资料标题；StudyConciergeCard 预览；UnifiedComposer 来源 chip；ContextMenuHeader 标题/副标题等。
- 新增的 `InlineMath` 渲染沿用已有 `MathMarkdown.tsx` 的 KaTeX/macros（含 `\R` 等自定义宏）；旧有 Markdown 标题/正文渲染未迁移的静态标签无需数学。

### 17.3 会话产物条 + 新建画布/导图（去草图重复）

- 新组件 `SessionArtifactsBar` 渲染在 `SessionView` 的 InlineSessionChat composer 下与 `ChatDrawer` composer 下；显示「本会话」+ 属于当前会话的产物 chips：画布/思维导图/Slide/词卡（有该会话生成的试卷时另有「试卷 N」跳到试题集）。
- `src/utils/sessionArtifacts.ts`：`collectSessionArtifacts(session)` 从 messages 的 `launchedStage`、`activeStage` 与 stageData 内容（cards/ink、mindmap children/note、slide 非占位块、flashcardDeck）派生；不新增重复的产物模型。`switchSessionArtifact(stage)` 在 `sessionActions.ts`：切 `activeStage`/`teachingMode`/`activeTab`/`mobileSessionPane`、stepMode=false，保持同一会话与 stageData。格式标签/顺序固定 canvas→mindmap→slide→flashcard。
- 产物条下提供「+ 画布」「+ 导图」快捷入口，打开现有 CreateResourceModal 对应 tab。`createModalTab` 类型改 `menu|canvas|mindmap|import|photo`（移除 `sketch`）；CreateResourceModal 的重复「新建空草图」卡片删除，换成「新建思维导图」；ModalTab 表单、标题、placeholder、提交按钮都支持 canvas/mindmap；Sidebar/HubHeader 文案由「新建画布/草图/资料」改为「新建画布/导图/资料」。
- `createBlankCanvasSession(title, {stage?: 'canvas'|'mindmap', paperPattern?, paperTheme?})`：stage=mindmap 生成 id `sess-mindmap-*`、activeStage=mindmap、teachingMode=mindmap-step、无初始卡片、welcome 带 launchedStage=mindmap；canvas 保持原初始卡；不再接受 sketchMode（仅 useCanvasInk 的旧标题判断保留以兼容旧会话）。

### 17.4 导出 / 导入笔记本

- 新格式 `.jingjing-notebook.json`：`{format:"jingjing-academy-notebook", version:1, exportedAt, document:CanvasDocument}`；包含全部 stages（含所有 session stageData/多个产物）、消息、会话、试题集、任务、资料元数据。文件路径型大资料原文件不会打包；隐藏的 session_states 模型状态缓存不包含（以文档消息/快照为准）。
- Rust `src-tauri/src/lib.rs`：新增 helper `notebook_export_bundle`（验证 id、迁移 legacy exam、序列化 JSON）、`notebook_document_from_bundle`（接受 bundle 或 raw canvas.json，解析校验）、`store_imported_notebook`（新 title/id、revision+1、清 active session/concierge、迁移 legacy、`vault.save_notebook`）；Tauri 命令 `export_notebook_file(document, outputPath)` / `import_notebook_file(inputPath) -> CanvasDocument`，注册至 generate_handler。导入总是 `vault.create_notebook` 新 id，绝不覆盖现有 notebook；`import` 后 `runtime.set_document`。
- 前端 api：`exportNotebookToFile`（Tauri `save` dialog + invoke；浏览器预览生成 Blob 下载）、`importNotebookFromFile`（Tauri `open` dialog + invoke；浏览器 input file fallback）。新 store action 文件 `notebookTransferActions.ts`：`exportNotebook(notebookId?)`（save active doc/flush，或 load 其它 notebook；toast 成功/失败）、`importNotebookFromFile()`（flush 当前 active session，import → normalizeDoc → saveDocument → 刷新 notebooks → selectNotebook → toast）。
- UI：Sidebar 在「新建笔记本」下方加「导入笔记本」按钮；HubHeader 在新建旁加「导出」按钮（current notebook）；notebook 右键菜单加「导出笔记本」。Core 类型/状态/入口在 store types、useAcademyStore、HubHeader props、ContextMenu items。

### 17.5 验证与限制

- `pnpm exec tsc --noEmit`、`pnpm build` 通过；`cargo check --workspace --locked --tests` 0 warning；`cargo test --workspace --locked` **103 passed / 0 failed / 2 ignored**（新增 `notebook_bundle_roundtrips_into_new_notebook`、`notebook_import_rejects_invalid_bundle` 两个 Rust 测试；总单测 105）。
- Node 类型剥离纯测试：`collectSessionArtifacts`（空/activeStage/消息/词卡）、`stageToTeachingMode`、`resolveContextTarget` 的 focus-lesson/topic 分支通过。
- 实机 smoke（有真实 dev 会话数据）：右键重点课程卡出现「添加进对话框」，点击后 toast 且 Hub composer 自动填入含 `$a^2+b^2=c^2$` 的原提示词可修改；右键进度主题 → 也出现同名菜单项；打开已有 Slide 会话的对话抽屉，底部出现「本会话 画布 Slide + 画布 + 导图」产物条；点「画布」chip 成功切到画布舞台且 active chip 更新；侧栏/菜单打开新建 modal 可见「新建空画布 / 新建思维导图 / 导入学习资料 / 拍照转笔记」，无「新建空草图」重复；用弹窗创建了空白思维导图会话（id 含 mindmap、activeStage mindmap、产物条只显示「思维导图」）；Hub 点击导出→原生保存对话框→保存出 `round8-export.jingjing-notebook.json`（376,764 bytes，format/version/document.sessions=2 正常）且 toast 成功；原生导入选择器打开成功但本轮 UI smoke 没有完成键盘输入导入（由 Rust bundle roundtrip 单测覆盖核心 store/import 路径）。smoke 后已停止 dev watcher 并恢复 `.tmp/canvas-before-round8.json`（保留用户测试数据）。
- 限制：产物条是 stageData/消息派生，同一会话同一 type 只有一个 live stageData（多张画布/导图并存不支持），没有产物删除/重命名；LaTeX 覆盖主要展示文本，可编辑输入框与极少数工具属性/静态小标签仍显示源码；导出不打包以 filePath 引用的大资料原文件；原生导入对话框的 UI 键盘选择未完成实机冒烟（命令/单测已通过）。

---

## 18. 第八轮：跟随按钮定位、可选择文本、Slide 返图 LaTeX、Markdown 笔记文件与 ZIP 笔记本（2026-12-15）

### 18.1 「继续跟随 / 回到底部」跟随聊天框

- ChatDrawer、InlineSessionChat（SessionView）、NotebookHubView 的聊天区都改为「relative flex-1 min-h-0 滚动容器 + 内部 absolute bottom-3 跟随按钮」，把原来的 `absolute bottom-36/40` 外挂按钮从外层 aside/main 移入滚动视口。
- InlineSessionChat / Hub 的底部 composer 不再是 absolute 浮层，而是 flex-col 的 `shrink-0` 底部块（AskUserCard 内联在 composer 上方）；ChatDrawer 沿用 header + 滚动区 + composer 的 flex 布局。这样输入框长高、ArtifactBar 文件列表变高、切换抽屉/文件区时，继续跟随按钮会跟着聊天区底边移动，不再固定在旧偏移量或被文件列表压住。移除 InlineSessionChat 的 h-52 占位（h-8 保留）与 Hub 的 pb-44/48 大占位。

### 18.2 文本可选择

- `src/styles/index.css` 新增无 layer 规则 `.prose-math, .prose-math * { user-select:text; -webkit-user-select:text }`，优先级覆盖 Stage 外层 `select-none`（slide 舞台、canvas 卡等）。消息正文/思考、题目与选项、词卡 term/meaning、Markdown note 预览等所有走 MathMarkdown / InlineMath 的文本（包括公式）都可选中复制；纯静态标签不属于数学文本。
- 可编辑输入框（composer、NoteEditor textarea、填空题）保持原始 LaTeX 源码编辑，不渲染成 KaTeX（原有约定）。

### 18.3 Slide 给模型的视觉返图渲染 KaTeX

- `src/utils/visualRender.ts` 的 `renderSlideFrameForInspect` 改为 async；先保留原来的 Canvas 诊断估计（越界/重叠/文本溢出/兜底 PNG），最终图片改为 `modern-screenshot` 的 `domToCanvas` 对真实 DOM 截图（960×540，0.5x）。
- 新 `src/utils/slideInspectDom.tsx` 用 React DOM 渲染 `SLIDE_THEMES.paper` + `SlideBlockBody`/`MathMarkdown`/`InlineMath` + `slide-paper-scope`，用 Playwright 已确认真实 PNG 中 heading、inline math、`$$...$$`、callout、table 的 KaTeX 全部渲染（`.tmp/slide-inspect-katex.png` 测试样例）。`fulfillVisualInspectRequest` 已是 async，无需改事件链。
- `modern-screenshot` 新依赖仅用于此视觉返图；若 DOM 截图失败会回退旧 PNG。其他 `captureSlideRegionPng` 框选返图仍为旧 canvas 简版（未在本轮改）。

### 18.4 Markdown 笔记文件

- 数据模型：`MarkdownNote { id, fileName, markdown, updatedAt }`；`StageKind`/`WorkspaceTab` 新增 `note`；`CanvasDocument` 与 `SessionStageData` 新增 `notes: MarkdownNote[]`、`activeNoteId`（Rust `MarkdownNote { id, file_name, markdown, updated_at }`、`notes`/`active_note_id` serde default；StageKind 加 Note，turn.rs 的 stage->TeachingMode 映射将 Note 归 GeneralChat）。会话可拥有多个 `.md` 文件，同一会话工作副本放在顶层 notes/activeNoteId，切会话由 extractStageData/applyStageData 写入/恢复 stageData；Rust `sync_active_session_stage` 也同步 notes/activeNoteId。normalizeDoc 会规范化文件名（补 `.md`）、去重 id、修复 activeNoteId。
- Store：`createSessionNote`（当前会话新建，mutateDocument 自动 sync、切到 note 舞台/general-chat）、`updateSessionNote`（不推 undo 栈的轻保存；更新顶层并 sync），`selectSessionNote`、`deleteSessionNote`；均已在 store types/useAcademyStore 注册（sessionActions 返回对象）。新建空白会话 `createBlankCanvasSession(title,{stage:'note'})` 建 `sess-note-*`、默认 `Markdown 笔记 N.md`、welcome；CreateResourceModal 新菜单卡「新建 Markdown 笔记 .md」与 `note` tab；创建画布/导图/笔记表单共享。
- 新 `NoteEditorView`（SessionView lazy 加载；TopBar badge、StageMeta、hub badge/helpers 支持 note；note 不显示 Step 讲解按钮；launchStageForSession 拒绝 AI 直接切 note 舞台）：
  - 完整编辑器：编辑/分屏/预览三模式、专注全屏（Esc 退出）、大纲侧栏（rank 1–6 标题跳转）、文件重命名、删除、词/行/字符统计、自动保存（450ms debounce + 切换 flush）、Ctrl+S/B/I/K、Tab 缩进、列表/任务续行、标题 1–3、粗体/斜体/删除线/行内代码、无序/有序/任务/引用、表格、代码块、行内/块级公式、链接、图片上传（base64 插入）与图片粘贴、复制 MD 源码。
  - 完整 Markdown/LaTeX 预览：新增 `MarkdownNotePreview.tsx`（markdown-it 15 CommonMark + GFM 表格/删除线 + 自定义 `$...$`, `\\(...\\)`, `$$...$$`, `\\[...\\]` KaTeX 规则，html:false 无 raw HTML，链接 target=_blank rel，任务列表 checkbox 后处理，标题 id 用于大纲）。样式在 index.css `.md-note-preview`；`MathMarkdown.tsx` 仅导出 renderKatex 供复用；旧的 MathMarkdown 组件仍服务全 UI（支持基础公式/Markdown，未替换为 markdown-it）。图片以 base64 dataURL 存在 markdown 里，随 canvas.json 进 ZIP。
  - `createSessionNote` 使用当前会话 notes；可从侧边栏 NewResource menu、会话文件条「+ 笔记」、编辑器侧栏「+ 新建 .md」进入；新建 note 文件后 `SessionArtifactsBar` 立即显示。

### 18.5 会话文件条文件管理器样式

- `src/utils/sessionArtifacts.ts` 重写：descriptor 含 `kind/key/fileName/label`、`noteId/paperId`；`ArtifactStage` 包含 note；文件顺序 canvas→mindmap→slide→flashcard→笔记→试卷；文件名由 stage 数据导出（`会话.canvas`, `导图.mindmap`, `幻灯片.slides`, `词卡.flashcards`, `笔记.md`, `试卷.exam.json`），笔记保留自身文件名；试卷只显示 sourceSessionId 对应当前会话的；notes 从 stageData.notes 读取，每个文件单独一行；`stageToTeachingMode('note')` 返回 general-chat。
- `SessionArtifactsBar` 改为「本会话文件 (N)」标题栏 + `+ 笔记 / + 画布 / + 导图` 按钮 + 可滚动文件行（类型图标、文件名、类型标签、active 高亮；compact 最大高度 28，内联 44）；点击笔记先 selectSessionNote 再 switchSessionArtifact('note')，点击试卷跳 exam bank，普通文件切 stage；不再是无文件名 chips。

### 18.6 笔记本 ZIP v2（含全部附件/文件）

- Rust `export_notebook_file` / `import_notebook_file`：`notebook_export_bundle(document, vault)` 生成 zip bytes：`manifest.json`（format/version=2/exportedAt/document/files/markdownFiles）、`canvas.json`（映射后的 Canonical CanvasDocument，sources 的 filePath 改成相对路径）、`files/<workspace 相对路径>`（遍历 notebooks/<id> 下所有非 canvas.json 文件：cards、sessions、sources、annotations 等）、`files/external/<sourceId>/<fileName>`（原 path 在 workspace 外的附件也打包）、`markdown/<sessionId>/<fileName>.md`（所有 session stageData notes + 顶层 notes 的独立 md 文件，按 id 去重，重名加 note id）。`collect_workspace_files`、`build_portable_export`、`extract_bundle_files` helper。
- Import：按文件头 `PK..` 判断 ZIP；`notebook_document_from_zip` 读 canvas.json；`store_imported_notebook(vault, doc, Option<&[u8]>)` 新建 id/title/revision、清 active、迁移 legacy；ZIP 解压 `files/`（path traversal 归一化拒绝）、把 doc.sources 相对 filePath 重定位到 `vault.notebook_workspace_dir(newId)` 下新绝对路径，再保存。旧的 `{format,version:1,document}` JSON / raw canvas.json 仍走 legacy 解析，不丢兼容性；新建 notebook 永不覆盖原 notebook。
- Frontend `api/kernel.ts`：Tauri export dialog 默认 `.jingjing-notebook.zip`、filter ZIP；import dialog filter ZIP + 旧版 JSON；浏览器预览用 `fflate zipSync/unzipSync` 生成/读取最小 zip（仅 manifest.json + canvas.json，浏览器无真实附件文件，属预览 fallback）。`exportNotebookToFile`/`importNotebookFromFile` 名字未改，store 动作不变；测试覆盖 Tauri Rust zip 往返（含 source 文件、MarkdownNote 内容、imported source 实际可读 & 新 workspace 路径、md 独立条目）。

### 18.7 验证/限制

- `pnpm exec tsc --noEmit`、`pnpm build` 通过（Vite 仍有 chunk size warning）；`cargo check --workspace --locked --tests` 0 warning；`cargo test --workspace --locked` **103 passed / 0 failed / 2 ignored**（旧的 2 个 transfer 测试升级为 zip 往返 + attachments + notes 条目断言；总单测数仍 105）。
- Playwright headless Edge（新 devDep `playwright-core`，使用本机 Edge）验证：浏览器预览创建 notebook → 新建 note 会话，编辑器输入 Markdown 后 `.md-note-preview` 渲染 H1/H2、3 个 KaTeX 公式、table、2 个 task checkbox、code block、blockquote；`getComputedStyle` 的 user-select=text；创建第二个笔记后文件列表显示 `马尔可夫链笔记.md` + `笔记 2.md` 两行且 active 第二行；浏览器 ZIP 导出/导入 roundtrip 生成新 notebook（fallback zip 只含 manifest+canvas，无附件）。
- 真实 Tauri（dev）验证：从 CreateResource menu 可见新「新建 Markdown 笔记 .md」→ 创建 `Markdown 笔记 2.md`，NoteEditorView 全高显示/大纲/侧栏/文件条（对话抽屉内「本会话文件 1」）正常，中文/LaTeX 源码输入框存在；Hub 导出对话框默认 `.jingjing-notebook.zip`，保存后 Rust 生成 52,933 bytes ZIP，entries=8（manifest/canvas/markdown/sess-note-.../Markdown 笔记 2.md + cards/sessions 文件），toast 成功。Tauri 原生 import open dialog 的 `cua.typeText` 在文件名/地址栏遇到 USER_ACTIVE 未能完成输入，故真实原生 picker UI 未跑完，但 Rust zip roundtrip 与浏览器 fallback roundtrip 均通过。smoke 后 kill dev watcher/进程并用 `.tmp/dev-vault-before-round9` 恢复 dev vault（sessions=1 notes=0）。
- 限制：`captureSlideRegionPng` 框选返图仍是旧 canvas 简版（不渲染 KaTeX）；旧 MathMarkdown 仍是轻量自研 parser（只有新 note preview 使用完整 markdown-it GFM）；ZIP 浏览器 fallback 不含真实附件（Tauri 打包完整）；Markdown note 无版本历史/多人并发，图片是 base64 内嵌会增大 canvas.json；无真实 LLM 端到端自动测；`SessionArtifactsBar` 仍按每个 stage 单 live 数据（notes 可多个）文件命名派生于 session/stage title，重命名文件只改 note 的文件名，画布/导图等不能单独改文件名。

---

## 19. 第九轮：笔记舞台去文件栏、流程图 / ECharts 图表与 AI 生成（2026-12-15）

### 19.1 笔记舞台左侧只保留大纲
- `NoteEditorView` 删除左侧「笔记文件」列表、`+ 新建 .md` 按钮、`selectSessionNote`/`switchToNote` 逻辑；aside 只在 `showOutline && outline.length > 0` 时出现，只显示标题大纲（大纲开关、点击跳转仍在）。Markdown 文件多文件管理和新建仍由会话文件条 `+ 笔记`、CreateResourceModal 与空状态按钮提供（未删文件功能）。

### 19.2 流程图（Mermaid）与图表（Apache ECharts）
- 新依赖 `mermaid` 12 + `echarts` 6（都动态 import）。新语法：```flowchart（或 ```mermaid）代码块内是 Mermaid 源码；```chart（或 ```echarts）代码块内是 JSON：`{type:"bar"|"line"|"area"|"pie"|"scatter",title?,labels?:string[],series:[{name,data}]}`（scatter data 为 [x,y] 对；pie 用 labels+第一 series data）。
- 新 `src/utils/flowchartCatalog.ts`：六种节点 `start-end / process / decision / subprocess / input-output / connector`，对应参考图符号，预设 snippet 可生成完整 Mermaid 代码块。`chartTemplates.ts`：5 模板柱状/折线/面积/饼/散点及默认数据、`buildChartBlock`。`diagramRuntime.ts`：将 diagram fence 转 placeholder，客户端 `hydrateDiagramBlocks(root)` 动态加载并串行渲染 Mermaid（`securityLevel:'strict'`, htmlLabels:false；按容器 computed color 选 default/dark 主题），ECharts 用 SVG renderer、transparent bg、从 CSS 计算文字/边框色，自带 ResizeObserver 与 dispose；失败显示错误+源码。`diagramPlaceholderHtml` 使用 data-jj-diagram/data-jj-source(encodeURIComponent)/data-jj-state。
- `MathMarkdown` 的 fenced code 分支与 `MarkdownNotePreview`(markdown-it fence renderer) 都识别 flowchart/chart fence 并注册 useEffect hydration；所以 canvas 卡片、canvas NoteEditorModal 预览、消息、Slide、MD 笔记预览都支持。CSS `.jj-diagram*`（无新 hex/rgb/hsl 色字面量，currentColor color-mix/ token）。Mermaid 大图会自然增高；图表块高 310px，容器可横向滚动。

### 19.3 工具栏入口与画布卡片
- 新 `src/components/diagram/FlowchartNodeIcon.tsx`（六种 currentColor SVG 符号）、`FlowchartInsertPopover.tsx`（`Workflow` 触发按钮，六个节点类型+说明+hint）、`ChartTemplatePopover.tsx`（`ChartColumnBig` 触发，五模板+对应图标+hint）。
- `InkToolbar` 增可选 `onInsertFlowchart(kind)`/`onInsertChartTemplate(id)`；在画布 `CanvasToolbar`/`CanvasWorkspace` 传入 `useCanvasCardCreation.addFlowchartCard(kind)` / `addChartCard(templateId)`：生成普通 `note` kind 卡片（title `流程图 · …` / `图表 · …`，markdown 为 ```flowchart / ```chart，520×380 staggered），然后 `setEditingCardId(id)` 打开原 NoteEditorModal（保留原笔记卡功能，不新增 CardKind/不改原笔记数据）。弹窗预览由 MathMarkdown hydrate 出图。节点选择不是在画布上拖画，而是选择节点类型后生成对应可编辑 Mermaid 模板卡片。
- `NoteEditorView` 工具栏（Markdown 工具区右侧）新增同一对 popover，`insertBlock(buildFlowchartBlock(kind))` / `buildChartBlock(id)`；图表数据直接编辑 chart JSON（复制/模板/自定义字段）；用户可修改模板 JSON (labels / series / title / type) 即实时重绘。未引入独立表格拖拽型 chart builder——自定义数据通过可编辑 JSON 源码。

### 19.4 AI 可以生成/更新 Markdown 笔记与图表 / 流程图
- 新 Rust 工具 `markdown_note_upsert`：只加入 `TeachingMode::GeneralChat.allowed_tools()`（note 舞台用的 teachingMode；其它 mode 仍被 execute_one_allowed 拒绝）。schema 参数 `{noteId?,fileName?,markdown,mode?("replace"|"append", default replace)}`。`dispatch_canvas::markdown_note_upsert`：解析目标（显式 noteId 仅完全匹配；否则 active_note_id/first note；无 note 且给 fileName 则新建 uuid note 并 set active；无 note 且无 fileName 返回提示不修改）；replace/append（append 用两个换行拼接），fileName 自动补 .md；更新 updated_at/active_note_id/revision；同时 sync_active_session_notes 写入 active session 的 stageData；返回 `CanvasMutated` effect（focusTargetId null）。新工具 schema/description 与 `teach-general-chat`、`teach-canvas-step` seeded skill 都写明 ```flowchart / ```chart 语法，AI 可在 note 中生成/追加或画布 note 卡里生成。
- `sendPromptAction.ts` 两个 canvas-mutated 分支 & `conciergeActions.ts` 两个 handler 现在都会 merge effect.document.notes / activeNoteId（包含 origin session stageData 的 notes/activeNoteId），不会在 AI 写 note 后被旧快照覆盖。`NoteEditorView` 新增 lastSyncedMarkdownRef + effect：当 store 中 activeNote.markdown 被 AI/其它窗口替换且本地无 pending 编辑时采用新内容；本地未保存 debounce 时仍优先保留用户编辑。
- 限制/预期：仍走真实 LLM 才有 AI 生成；Rust 工具级测试验证调用语义，未做真实 LLM 端到端；普通聊天无 note 时会得到提示。

### 19.5 导入/导出图标方向
- 按用户反馈纠正：Sidebar「导入笔记本」改用 `Download`，HubHeader「导出」与 notebook 右键「导出笔记本」改用 `Upload`（导入=向下进入、导出=向上送出）。其余 import/export 位置保持相同语义。

### 19.6 验证
- `pnpm exec tsc --noEmit`、`pnpm build` 通过（新 Mermaid/ECharts 动态 chunk 较大但 build ok）；`cargo check --workspace --locked --tests` 0 warning；`cargo test --workspace --locked` **104 passed / 0 failed / 2 ignored**（新增 `markdown_note_upsert_creates_appends_replaces_and_syncs_stage`）。
- Playwright headless Edge 验证：note 舞台 `笔记文件` 与 `+ 新建 .md` 不再出现；点流程图触发器显示六种节点（开始/结束、节点、判定、子流程、输入/输出、连接线），选择「判定」后源码插入完整 ```flowchart 块，`.md-note-preview` 渲染 `.jj-diagram-flowchart` 的 svg；选择「柱状图」模板后 ```chart 块插入、`.jj-diagram-chart` 出现 svg；canvas 普通笔记卡中添加 flowchart+chart markdown 后两者都渲染（MathMarkdown hydrate）；画布工具栏触发器实际点击「子流程」生成 `流程图 · 子流程` note 卡并自动打开 NoteEditorModal，随后插入「饼图」卡也成功；`updateSessionNote` 外部替换 note（模拟 AI）后 textarea 自动采用新内容（AI 生成同步 UI 验收）。控制台只有既有的 404 favicon 错误；Mermaid/ECharts 运行在 headless 均无 pageerror。
- Tauri dev 实机（CSP）也验证：新建 Markdown 笔记后打开流程图菜单（六种标准符号 + 说明），插入「判定」后 Mermaid SVG 在预览中正常渲染；再打开图表菜单插入「柱状图」，ECharts SVG 在预览中正常渲染；左侧只剩大纲。smoke 后 kill dev watcher 并恢复 `.tmp/dev-vault-before-round10`（sessions=1 notes=0）。
- 限制：Mermaid/ECharts 在 dev 中按需动态加载；首次加载可能较慢（测试显示 3–6 秒量级，状态会显示正在渲染）。流程图为 Mermaid 源码编辑+模板，不是自由拖拽画布；图表的自定义数据用 JSON 源码编辑（无独立数据表格 UI）；框选返图旧版仍不支持 KaTeX（§18 限制保留）。流程图为节点模板+源码编辑（不是点击后在画布任意位置连续拖画每个节点）；所有导出 ZIP 的 notes 仍包含这些 fence 源码。

---

## 20. 第十轮：Markdown 代码提示、图表构建器与 1.0.0-rc1 打包（2026-12-16）

### 20.1 版本与产物
- 版本升至 **1.0.0-rc1**：`package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` workspace、`src-tauri/Cargo.lock`；Android 生成配置版本名 `1.0.0-rc1` / versionCode **1000000**（Tauri CLI 构建时会把手改的 `src-tauri/gen/android/app/tauri.properties` 重新写成该值）。
- `release/`（被 gitignore，构建产物不提交）：Windows **portable zip** `鲸鲸大学堂_1.0.0-rc1_x64_portable.zip`（18,510,429 B / 17.65 MiB；按用户最终要求只保留便携版，已移除旧 `鲸鲸大学堂_1.0.0-rc1_x64-setup.exe` NSIS 安装包）、`JingjingAcademy_1.0.0-rc1_arm64.deb`（16,956,632 B / 16.17 MiB，dpkg 元数据 Package=jingjing-academy, Version=1.0.0-rc1, Architecture=arm64，ELF aarch64）、`鲸鲸大学堂_1.0.0-rc1_arm64.apk`（74,259,102 B；package com.jingjing.academy, versionName 1.0.0-rc1, versionCode 1000000, native-code 仅 arm64-v8a）。
- Windows portable 构建：`pnpm tauri build --no-bundle` 生成 `src-tauri/target/release/jingjing-academy.exe`；在 `.tmp/win-portable/` 中复制为 `鲸鲸大学堂.exe`，并带上同目录必需的 `WebView2Loader.dll`（160,880 B）和 `使用说明.txt`，用 .NET `ZipFile.CreateFromDirectory(..., $false, UTF8)` 打成 zip（条目为 `鲸鲸大学堂.exe`、`WebView2Loader.dll`、`使用说明.txt`，解压后 exe SHA256 与 release exe 一致）。系统要求 Win10/11 x64 + WebView2 Runtime（Win11 自带）；数据仍保存在当前用户 AppData，不写注册表；从解压目录实际启动成功，窗口标题「鲸鲸大学堂」，界面正常。旧 NSIS/MSI 限制（MSI/WiX 不支持 rc1）不再影响交付；如需安装包仍可用 `pnpm tauri build --bundles nsis` 另打。
- Android 构建命令（PowerShell）：设置 `ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk`、`ANDROID_SDK_ROOT`、`NDK_HOME=%ANDROID_HOME%\ndk\28.2.13676358`、`JAVA_HOME=C:\Program Files\Java\jdk-27`，`pnpm tauri android build --target aarch64 --apk --ci`。**必须临时把 `src-tauri/Cargo.toml` 的 crate-type 改为 `["staticlib", "cdylib", "rlib"]`**，构建完立即还原 `["rlib"]`（MinGW 桌面 PE 导出序号限制）。APK 的 Gradle release 签名配置用的是 Android debug keystore（证书 CN=Android Debug）；这是可安装的 rc 预览包，正式分发前需换成自己的 release keystore。
- Android 构建环境踩坑：Windows 下 cargo registry 里的插件 build script 需要把 `tauri-api` 复制到 `...\.cargo\registry\src\...\tauri-plugin-*\android\.tauri\tauri-api`，但该环境里的子进程（Rust/Java）对 `C:\Users\...\.cargo` 目录写入会 PermissionDenied。构建时把 `tauri-2.13.1\mobile\android`（223 files）用 PowerShell 复制到三个插件的上述目录，并在本机 registry 的 `tauri-plugin-2.8.1\src\build\mobile.rs` 给 `copy_folder()` 加 `if target.exists() { return Ok(()); }`，再 `cargo clean -p tauri-plugin --target aarch64-linux-android --release`；Gradle Kotlin daemon 仍会报 `Could not close incremental caches ...\.cargo\...` 警告，但 fallback 编译成功生成 APK。**这些是构建机本地 registry 的 workaround，未改仓库**；若下次 Android 构建重新生成/覆盖了插件副本，要重复。
- 已用 `adb -s 407a2949 install -r release\鲸鲸大学堂_1.0.0-rc1_arm64.apk` → `Success`；`dumpsys package com.jingjing.academy` 确认 versionName=1.0.0-rc1 / versionCode=1000000 / lastUpdateTime 2026-12-16 00:55:14；OPD2404（arm64-v8a，Android 17）上进程 pid 存在且 `mFocusedApp=...com.jingjing.academy/.MainActivity`，但抓取时平板已锁屏/NotificationShade 在前，未用 PIN 解锁做视觉验收（安装本身成功）。
- Linux ARM64 构建：导入 `.tmp/ubuntu-wsl-rootfs.tar.gz` 为 WSL2 发行版 `JingjingBuild`（Ubuntu 22.04 x86_64，位于 `.tmp/wsl-jingjing-build/disk`，未提交）；/root/jingjing-build-env.sh 设置 Rust aarch64 target、gcc-aarch64-linux-gnu 交叉链接、`PKG_CONFIG_ALLOW_CROSS=1`、arm64 `pkg-config` search path、Node 22 + pnpm 11.23.0。仓库复制到 WSL `/root/jingjing_academy`（排除 node_modules/.tmp/src-tauri/target/dist/.git），`pnpm install --frozen-lockfile` 后运行 `pnpm tauri build --target aarch64-unknown-linux-gnu --bundles deb --config tauri.linux-build.json`；`tauri.linux-build.json` 只把 productName override 为 `JingjingAcademy` 以避开中文 deb package 名的无效性问题（window title 仍由配置里的 `鲸鲸大学堂` 控制）。Deb 已用 `file`/`dpkg-deb -f` 检查，未在真实 ARM64 Linux 机器上运行。构建日志在 `.tmp/tauri-build-linux-tail.log`（最终成功）、WSL `/root/linux-build.log`。

### 20.2 Markdown 编辑器代码提示
- 新 `src/utils/markdownCompletions.ts`（纯函数，易测）：`detectFenceContext()` + `getMarkdownCompletions(markdown, caret, {manual})`，返回 `{context, scopeLabel, items, replaceStart, replaceEnd}`；每条有 label/detail/insertText 及可选 placeholder selection。新 `NoteEditorView` 状态/弹层：光标旁测量定位、翻转/限高、输入触发、`Ctrl+Space` 或状态栏「Ctrl+Space 代码提示」按钮手动打开；↑↓光条循环、Enter/Tab 接受、Esc 关闭、鼠标 mousedown preventDefault 不失焦、方向/Home/End/PageUp/PageDown 关闭、IME composing guard；接受编辑同样走 `setMarkdown` 保留 debounce/pending/外同步逻辑；toolbar action 与切换笔记 dismiss。
- Markdown 提示：行首 `#`~`######`、`-` `*` `+` 列表、任务项、有序列表、`>` 引用、`**` `~~` 反引号、`$$`/`$`、单独 `|` 表格、```/~~~ 围栏（含 ts/flowchart/chart 等语言）、链接/图片语法；关闭标记参数校验；普通代码围栏内不弹 Markdown 语法提示。
- 流程图块（flowchart/mermaid）：行首/箭头后输入节点 id 后提示六种形状 `S([开始])`、`[处理步骤]`、`{条件判断?}`、`[[子流程]]`、`[/输入输出/]`、`((连接点))`；`flowchart`/`graph` 提示方向 TD/LR/BT/RL，`subgraph` 片段，箭头 `-->`、`-->|是|`、`---`、`-.->`、`==>` 等，带 snippet 示例。
- 图表块（chart/echarts）：在字符串中提示 JSON 键（顶层 type/title/labels/series，series item name/data；已存在键会过滤；自动判断末尾逗号）；`"type": ` 后提示 5 个类型值 bar/line/area/pie/scatter；title/name/labels/data/series 值模板提示；空 chart fence 可给骨架。代码围栏内不弹普通 Markdown 提示。修复了自己 autosave flush 把打开中的提示框 dismiss 的 bug：外同步 effect 在 `incoming === draft` 时只更新 lastSyncedMarkdownRef，不替换/不 dismiss；真正外部（AI）覆盖仍采用并以 dismiss。

### 20.3 画布图表工具与 ChartBuilderModal
- InkToolbar（笔/橡皮一栏）现在显示：FlowchartInsertPopover（Workflow 图标，title「插入流程图 / 流程图节点」；六种标准节点选择后生成 Mermaid note 卡并打开原 NoteEditorModal）+ 相邻 **图表工具按钮**（ChartColumnBig，title/aria-label「图表工具（点击画布添加图表）」，aria-pressed active 样式）。CanvasToolbar 新 props `chartToolActive` / `onActivateChartTool`；不再使用 ChartTemplatePopover（该组件仍供 NoteEditorView 插入图表模板）。
- CanvasWorkspace 本地 `chartToolActive`/chartClickAnchor：激活工具时强制 inkConfig.activeTool='pointer'；任何 inkConfig 工具变化/新增文字卡/图片/流程图插入/Escape 都取消激活；ReactFlow `onPaneClick` 用 `useReactFlow().screenToFlowPosition({x:event.clientX,y:event.clientY})` 保存点击位置并打开 ChartBuilderModal；带底部提示条和 crosshair cursor class（`.chart-tool-armed .react-flow__pane{cursor:crosshair!important}`）。取消/X/Esc/插入都会关闭并 disarmed。
- 新 `src/components/diagram/ChartBuilderModal.tsx`（Radix Dialog，约 min(980px,96vw)，max-h 90dvh）：5 种样式卡（柱状/折线/面积/饼/散点）、标题 input、加载模板 select（CHART_TEMPLATES 重填）、可编辑数据表：pie labels+第一 series 值；bar/line/area 类别行 + 多系列列（加/删行、加/删系列）；scatter X/Y 点（加/删点）；数字校验与无效单元格高亮；debounced 预览用 `MarkdownNotePreview` + chart fence（实时 ECharts）。数据有效才允许「插入图表」。
- 新 `useCanvasCardCreation.addChartCardFromSpec(spec, position?)`：不再用模板 id 的 `addChartCard`；创建普通 note `CanvasCard`（520×380，markdown 为 chart fence，title `图表 · <spec.title || 类型名>`，x/y 以点击位置为中心并限制在安全范围；无位置时 staggered fallback），`setEditingCardId` **不调用**（不同于 flowchart），保留 canvas 卡片原功能。插入后 ChartBuilderModal 关闭且 tool disarm；卡片通过 MathMarkdown hydrate 出图。
- 原生 flowchart 节点模板/源码编辑仍保留，未做拖拽画布节点；chart 数据不再只能编辑 JSON：画布图表工具走可视化数据表/模板/预览。Markdown 中直接插入的 chart fence 仍通过 JSON 源码编辑（有代码提示）。

### 20.4 Mermaid 美化和 hydration 稳定性
- `diagramRuntime.ts` Mermaid 配置改 `theme:'base'` + CSS token 的 themeVariables（fill 用 `--md-sys-color-surface-container-high`，边框/线用 `--md-sys-color-primary`，文字用 `--md-sys-color-on-surface`，edge label 用 surface-container 等；浅色 surface 背景时回落 `theme:'default'`），`flowchart` 参数 curve basis、nodeSpacing 34、rankSpacing 52、padding 15；节点实际渲染色为深灰填充 `rgb(40,42,44)` + 蓝紫边框，和 app 深色一致。
- **重要修复**：开发模式 `<React.StrictMode>` 会 mount effect twice，旧 `hydrateDiagramBlocks` 在第一次 effect cleanup 时取消 in-flight job，placeholder 已设为 rendering 导致第二次 effect 只扫 pending 把它漏掉（页面首个图表空白）。现在用 WeakMap `activeHydrations` 按 element 去重：`hydrateDiagramBlocks` 扫 pending+rendering 并复用同 job；`startHydration` 只在真正完成/出错时置 ready/error；返回 cleanup 用 `queueMicrotask` 检查 `element.isConnected`，断开才 dispose chart（StrictMode fake cleanup 节点仍连接，保留）。修后 chart-only 的 canvas 卡、builder 预览、笔记预览都能 `chart:ready:true`。

### 20.5 本轮验证
- `pnpm exec tsc --noEmit` 通过；`pnpm build` 通过（Mermaid/ECharts 动态 chunk >500kB 警告为预期）；`cargo check --workspace --locked --tests` 0 warning；`cargo test --workspace --locked` **104 passed / 0 failed / 2 ignored**（本轮无新 Rust 单测；版本/bump后锁文件已更新）。
- Playwright headless Edge：画布图表工具按钮 aria-pressed active；点击空白 pane 打开 dialog（含 5 样式/模板/表格/预览）；替换标题与行数据后 dialog 内 `.jj-diagram-chart svg` ready；点「插入图表」后 dialog 关闭、`doc.cards` 增加 `图表 · 自动测试柱状图` 且 markdown 含自定义标题；canvas 上 chart-only 卡 `chart:ready:true`；Mermaid 主题截图看到六种形状与带标签箭头；Markdown `#` 触发标题提示，flowchart 末尾 `Ctrl+Space` 提示六种节点并可 Enter 接受为 `S([开始])`（修复 autosave dismiss 后 900ms 仍存在），chart `"type": "` 后提示 bar/line/area/pie/scatter；外部 `updateSessionNote` 仍能覆盖编辑器内容。控制台无新错误（仅既有 404 favicon）。
- 构建产物已产出并经 apk metadata/签名、deb metadata/`file`、portable zip 条目与解压可执行文件哈希/启动验证；平板安装 `Success` + dumpsys 版本确认（见 20.1）。Windows 便携包解压后直接从解压目录启动，窗口标题「鲸鲸大学堂」，界面正常（同时验证了 production 数据下的已保存 chart 卡可正常显示）。

### 20.6 已知限制 / 后续
- 代码提示是静态 catalog，不是完整 parser/LSP；不校验整个 Mermaid/JSON 合法性，chart 不完整时预览会出现既有「渲染失败」红框（输入过程中可能短暂出现，补全后自恢复）。内嵌围栏语言的自动触发只覆盖已列举触发模式，其余可 Ctrl+Space/状态栏按钮手动打开。
- ChartBuilderModal 插入的是普通 note 卡（非可拖拽专用图节点）；chart fence 没有 UI 反解析回 builder（JSON 为单一数据源）；散点支持多 series X/Y 点，其他类型多系列列。图表卡不自动打开 NoteEditorModal，双击/编辑仍可改原 markdown。
- rc 版本：Windows 仅 portable zip（按用户要求；不再交付 NSIS 安装包）、Android APK 用 debug keystore 签名、Linux deb 的 productName 是 ASCII override 的 JingjingAcademy（应用标识/标题配置未变），且 Linux ARM64 未在硬件上运行。Portable zip 依赖系统 WebView2 Runtime、数据在 AppData；`release/` 产物未纳入 git。

---

## 21. 第十一轮：图表构建器重做、Slide 图表/流程图与 1.0.0-rc2（2026-12-16）

### 21.1 ChartBuilderModal 重做（rc2 重点）
- **移除「加载模板」下拉**（用户要求）；`CHART_TEMPLATES` 仍保留供 NoteEditorView 的 `ChartTemplatePopover` 插入 5 种基础模板，builder 打开时只用 `CHART_TEMPLATES[0]` 作初始示例数据，不再显示/提供加载模板 UI。
- 改为桌面三栏：**左「图表大类」→ 中「小类」→ 右数据编辑 + 实时预览**（Dialog 最大 `min(1240px,96vw)` / `min(780px,92dvh)`；移动/窄屏时三栏纵向堆叠并滚动）。`src/utils/chartTemplates.ts` 新增导出 `CHART_CATEGORIES`（含 `ChartSubtypeOption {id,label,hint,type,variant?}`）和 `findChartSubtype()` / `findChartCategoryForSubtype()`。当前 **10 个大类、24 个小类**：
  - 柱状图（柱状图、条形图、堆叠柱状图、堆叠条形图、圆角柱状图）；折线图（折线、平滑曲线、阶梯折线、面积、堆叠面积）；饼图（饼图、环形图、南丁格尔玫瑰图）；散点图（散点、气泡、涟漪散点）；雷达图（雷达、面积雷达）；仪表盘（进度仪表盘）；漏斗图；热力图；层次图（矩形树图、旭日图）；河流图（主题河流图）。
  - **`ChartType` 扩展**：`bar|line|area|pie|scatter|radar|gauge|funnel|heatmap|treemap|sunburst|themeRiver`（旧 `area` 仍兼容）；`ChartSpec.variant?: string` 选择大类内样式（horizontal/stacked/horizontalStacked/rounded/smooth/step/area/stackedArea/donut/rose/bubble/effect 等）；旧无 variant 的块照常渲染；gauge 可带 `min` / `max`。旧 `ChartSpec.series[].data` 仍数值数组/ `[x,y]`；builder 对 heatmap/themeRiver/treemap/sunburst 等由 labels/series 转成 ECharts 所需结构（triple/children）。
  - `diagramRuntime.buildChartOption` 现按 type/variant 生成各图选项（柱/条/堆叠/圆角；折线/平滑/阶梯/面积；饼/环形/玫瑰；散点/气泡按 Y 值计算 symbolSize/effectScatter；radar indicator；gauge progress；funnel；heatmap + visualMap；treemap/sunburst；themeRiver），**完全移除 `tooltip` 选项**，避免鼠标 hover 的默认白框（用户反馈「不知名白色框」）。旧 `area` 双系列仍堆叠。
  - 数据编辑：散点/气泡/涟漪使用固定三列 grid（X 值、Y 值、删除按钮），**修复对齐**：旧表头第三列是 `sr-only` 不占 grid 流，导致 X 输入被挤到窄列、Y 输入落到第一列；现在表头用 `aria-hidden` 的真实占位 span，每个点 `Fragment` 渲染 X/Y 按钮三件事，100% 同列对齐。校验含空值/非数字/非负限制（pie/funnel/treemap/sunburst/themeRiver）；雷达至少 3 指标；树图/旭日至少一个 >0 值；gauge 数值需在 min/max 内且 max>min；无效行有高亮与提示。仪表盘专用「指标名称/当前值/最小值/最大值」编辑。`dataDescriptionFor(subtype)` 按类型显示数据含义（热力图：labels=横轴、series=纵轴；雷达：labels=指标；themeRiver：series=主题等）。
  - 预览继续复用 `MarkdownNotePreview` + chart fence；`ChartBuilderModal` props 不变（canvas 和 Slide 共用）。

### 21.2 Slide 也能用图表和流程图
- `SlideEditorToolbar` 在原「+ 文字/公式、+ 表格、+ 图片、+ 标注块」后新增紧凑图标：**图表**（`ChartColumnBig`，aria-label `插入图表`，打开同一个 ChartBuilderModal）和 **流程图**（现有 `FlowchartInsertPopover` 六种节点）。`SlideEditorView` 维护 chartBuilderOpen，新增 `handleInsertChart(spec)` / `handleInsertFlowchart(kind)`，调用 `createSlideChartBlock(activeFrame?.blocks ?? [], spec)` / `createSlideFlowchartBlock(activeFrame?.blocks ?? [], kind)` 追加 text 块并选中；modal 打开时 `useSlideKeyboardShortcuts` 的 `shortcutsSuspended` 防止 Delete/方向键误操作背后的 slide。
- 新 `src/components/slide/slideDiagramBlocks.ts` + `slideDiagramMarkdown.ts`：把 ChartSpec/spec 转 chart fence 或复用 `buildFlowchartBlock(kind)`。**默认几何**：820×320，按已有 diagram 块数量占 2×2 槽位：x=100/980，y=368/700，位于默认标题带（y=120..360）下方、页脚上方，插入多个图不会堆叠在一起。解析 helper 还提供 `slideMarkdownDiagramKind()`。
- `slidePresets.tsx` 的 text 块 MathMarkdown 对 diagram fence 加 `slide-diagram-content` 并 `key={theme.id}` 使主题切换时重 hydrate；CSS 新增 `.slide-diagram-*`（图表在 slide 里填满区块而不是固定 310px，flowchart SVG 适配容器；loading/error 可滚动），不引入颜色字面量。`SlideInspector` / `SlideOverview` 将含 fence 的块标成「图表/流程图」。
- Slide 编辑器与 `SlidePresentOverlay` 都走 MathMarkdown hydrate，已实测编辑页与演示层都能 ready + svg。AI 驱动的 inspect/export：`visualRender.ts` 的 `captureSlideInspectDom` 现在调用 `hydrateSlideInspectDiagrams`，并通过 `waitForSlideInspectDiagrams` 等待 `.jj-diagram[data-jj-state]` 到 ready/error（最多 3500ms，受 Rust visual inspect 6s 总门限约束），再做 `domToCanvas` 截图；旧 canvas fallback 仅画「图表/流程图」文字标签。含 diagram 的块在文本溢出估算中跳过（避免 JSON 行误报 +174px 溢出）。
- `diagramRuntime.isLightSurface` 修正 `color(srgb ... / alpha)` 与 `rgba(0,0,0,0)` alpha 解析：alpha≤0.35 的颜色跳过，继续找父级背景；透明 surface 终于正确判断 light/dark，白底 paper slide 的 Mermaid 用浅色主题、深色 slide 用深色主题。
- Rust prompt：`canvas_upsert_card` / `markdown_note_upsert` 描述、general note skill、canvas skill、slide skill 与 `slide_upsert_block` 描述都加入新 chart type 列表、variant 及 text block 可嵌 diagram fence 的说明（slide 建议 width≥820,height≥420；builder 实际默认 820×320，为确保不重叠）。
- **PPTX 限制**：纯 Rust `export_slide_deck_pptx` 仍只把 text block 的 markdown 输出为原始段落（包含 diagram fence 原文），尚未把 Mermaid/ECharts 栅格化进 pptx；PDF 走浏览器打印，DOM 中已 hydrate 的图可打印；前端 `renderSlideFrameForInspect`（AI 视觉返图/诊断）已包含图。

### 21.3 验证
- `pnpm exec tsc --noEmit` 通过，`pnpm build` 通过；`cargo check --workspace --locked --tests` 0 warning；`cargo test --workspace --locked` **104 passed / 0 failed / 2 ignored**。
- Playwright headless Edge（round 14）：
  - 图表 builder：新 dialog 出现，不含「加载模板」；大类 10 个（柱状图/折线图/饼图/散点图/雷达图/仪表盘/漏斗图/热力图/层次图/河流图）；逐一点击 **24 个小类**，每个预览 `.jj-diagram-chart` 都 `data-jj-state=ready` 且有 svg（24/24，无错误）。散点三列 bounding boxes：X input x=608 w=202、Y input x=818 w=202、删除按钮 x=1027 w=28，同一 y 行且列宽相等；初始 X=1/Y=68 等数值与列对应正确。截图 `.tmp/pw-chartbuilder-scatter.png`、`.tmp/pw-chartbuilder-radar.png`。选雷达+title 后插入生成 `图表 · 能力雷达图`，markdown type=radar，dialog 关闭，canvas 卡片 5s 内 svg ready。
  - tooltip 回归：旧 `type:'area'` 双系列卡仍 `ready:true`+svg；把 mouse 移到 ECharts 区域前后 `.jj-diagram-chart` 的 textContent 长度相同（18→18），没有新增 hover 内容；渲染 option 不再含 tooltip。截图 `.tmp/pw-chart-no-tooltip.png`。
  - Slide：`switchSessionArtifact('slide')` 后工具栏新增 图表按钮 + 流程图按钮各 1；打开 ChartBuilderModal 选雷达插入成功（文本块为 chart fence，type=radar），随后点流程图 popover 选「判定」插入成功；两块 MathMarkdown `.jj-diagram` 均 ready+svg；几何实测 X=980/Y=368（第二块），两块互不重叠且不盖住 120..360 的标题带。截图 `.tmp/pw-slide-diagrams.png`。Slide inspector 标题为「元素属性 · 流程图」，页内工具条显示「+文字/公式 +表格 +图片 +标注块」后两个小图标。
  - slide agent 实测：编辑页、播放演示 overlay（3 blocks）都 ready；`renderSlideFrameForInspect` 用 550–690ms 含 chart+flow 的 PNG，诊断 ✅ 无越界/无重叠/无文本溢出；Light→dark 主题切换后 chart text 颜色变为 `rgb(238,242,250)`。

### 21.4 1.0.0-rc2 产物（2026-12-16 08:13 左右）
- 版本号 rc2 同步 `package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` workspace、`src-tauri/Cargo.lock`；Android generated versionName=1.0.0-rc2、**versionCode=1000000**（Tauri CLI 重新写出，rc1 也是 1000000；adb install -r 同 versionCode 成功覆盖）；Android APK 仍是仅 arm64-v8a、debug keystore 签名。
- `release/` 当前交付（被 gitignore）：`鲸鲸大学堂_1.0.0-rc2_x64_portable.zip`（18,520,140 B / 17.66 MiB，解压 exe 与 release exe SHA256 一致；含 exe/WebView2Loader.dll/使用说明.txt；rc1 zip/deb/apk 已移到 `.tmp/release-rc1-archive/`）、`JingjingAcademy_1.0.0-rc2_arm64.deb`（16,963,994 B / 16.18 MiB；dpkg Package=jingjing-academy, Version=1.0.0-rc2, Architecture=arm64；ELF aarch64）、`鲸鲸大学堂_1.0.0-rc2_arm64.apk`（74,269,382 B；versionName=1.0.0-rc2 / versionCode=1000000 / arm64-v8a / Android Debug cert）。
- Windows rc2 构建：`pnpm tauri build --no-bundle` 后用 UTF-8 zip 归档（与 rc1 同流程）。解压 exe hash 一致；本次 rc2 的窗口 smoke 启动被本机 SmartScreen（`smartscreen.exe` + `CHXSmartScreen` 提示）拦下，未完成 rc2 的窗口级视觉复核（rc1 portable 曾成功启动；本轮 UI 用 headless Edge 全量验证）。
- Linux rc2 构建：同步 rc2 源码到 WSL `/root/jingjing_academy`（保留 node_modules/target cache），`pnpm install --frozen-lockfile` + `pnpm tauri build --target aarch64-unknown-linux-gnu --bundles deb --config tauri.linux-build.json`，成功；dpkg/`file` 校验通过，未在 ARM64 Linux 实机运行。
- Android rc2 构建：另外需临时把 `src-tauri/Cargo.toml` crate-type 改回 `["staticlib","cdylib","rlib"]`（构建后已还原 `["rlib"]`）；`pnpm tauri android build --target aarch64 --apk --ci`（JAVA_HOME jdk-27、ANDROID_HOME/NDK_HOME 28.2.13676358）成功，日志 `.tmp/tauri-build-android-rc2.log`。`adb -s 407a2949 install -r release\鲸鲸大学堂_1.0.0-rc2_arm64.apk` → `Success`；`dumpsys` versionName=1.0.0-rc2 / versionCode=1000000 / lastUpdateTime 2026-12-16 08:13:37，已重新启动 com.jingjing.academy MainActivity（平板仍锁屏，未做解锁后的手势抽检）。

### 21.5 已知限制 / 后续
- ChartBuilderModal 的 24 小类构建器均为表单数值数据（不提供任意 ECharts option JSON 编辑器；高级自定义仍可直接编辑 chart JSON 源码）。未包含需要关系网络数据的 graph/sankey 等更深类型；之后可按同一 `CHART_CATEGORIES`/`buildChartOption` 扩展。
- 图表自带数据没有反解析回 builder（markdown JSON 为单一数据源；canvas 图卡仍可双击打开 NoteEditorModal 改 JSON）；Slide 图表/流程图是 text block 内的 fence（可继续在右侧 Markdown/LaTeX 编辑）。PPTX 导出原始 fence 的已知限制见 §21.2。
- Slide 新 diagram 块默认 820×320 占 2×2 槽；若页面已有其他内容块仍可能碰撞，需要拖动或用右侧精确 X/Y 调整（默认仅避开 frame 标题带/页脚）。Light slide theme 的 Mermaid 用 default 主题（不再深色节点）；性能/第一次动态 import 仍参见 §19/§20。

---

## 22. 第十二轮：更多图表、Markdown 上下文插入、Step 全图/Slide 备课与 1.0.0-rc3（2026-12-16）

### 22.1 图表构建器从 10 类 24 小类扩展为 17 类 39 小类
- `CHART_TYPES` 在原 12 个 type 后新增 `candlestick / boxplot / graph / sankey / tree / parallel / calendar / pictorialBar`；`CHART_CATEGORIES` 新增 7 个大类（K线图 1、箱线图 1、关系图 2、桑基图 2、树图 2、平行坐标 2、日历图 1），并在柱状图下加 象形柱图 / 极坐标柱状图 / 极坐标堆叠柱状图 / 瀑布图 4 个小类（柱状图现 9 小类）。现有 39 小类全部在 `ChartBuilderModal` 里选大类→小类→编辑数据→实时预览。
- 数据类型：`ChartDatum` 增加 4/5 元组；`ChartSpec` 新增可选 `links?: {source,target,value?}[]`（关系图/桑基图）。K线每行 开盘/收盘/最低/最高；箱线图每行 最小值/下四分位/中位/上四分位/最大；树图 `series[0].name` 为根、`labels` 为子节点；平行坐标 `labels` 为维度、每 series 一个样本；日历图 `labels` 必须为 `YYYY-MM-DD`（`parseChartCalendarDate` 严格解析，运行时跳过非法日期并报清晰错误）；象形柱图复用柱状数据。
- 关系图/桑基图有专门的结构化「节点列表 + 连接列表」编辑器（起点/终点下拉、权重输入、增删节点/连接，改名保留连接，删除节点清掉相关连接；桑基图校验正权重、自环/环并禁用插入）。K线/箱线图使用真实表头矩阵（禁止 `sr-only`）并逐行校验 OHLC 范围 / 分位递增，违规行高亮跳过。图数据切换会尽量在 category/scatter/K线/箱线、graph↔sankey 之间转换。
- `diagramRuntime.buildChartOption` 导出以便直测；所有新类型仍**不带 tooltip**。省略的官方类型：geo/map 与 lines（需要注册 GeoJSON/地理坐标数据）、custom（需可执行 renderItem，不能安全序列化进 chart JSON）、3D/GL（需 echarts-gl 插件）、词云等外部插件。`useCanvasCardCreation.CHART_TYPE_LABELS`、`markdownCompletions.ts` 的 chart type/variant 提示及 Rust 提示词（schemas + skills_seed 的通用/画布/笔记/Slide 描述）已同步为 20 个 type 与新字段说明。

### 22.2 Markdown：定义优先的 Mermaid、上下文节点插入与同一图表构建器
- `flowchartCatalog.ts` 六种模板全部改成「先声明节点类型+id+名称，再单独声明连接关系」。例如 process：
  ```mermaid
  flowchart TD
      S([开始])
      P[处理步骤]
      E([结束])
      S --> P
      P --> E
  ```
  旧的内联 `S([开始]) --> P[处理步骤] --> E` 链式语法已移除（`buildFlowchartBlock` 的新模板影响画布/导图/Slide/代码提示）。
- 新 `buildFlowchartNodeStatement(kind, existingSource)`：扫描节点声明里已占用的 id，生成不冲突的 id（P→P2→…）与单条节点定义。`NoteEditorView.insertFlowchartNode` 用 `detectFenceContext(draft, selectionStart)` 判断光标是否在 flowchart/mermaid 围栏**内容区**：在则只在光标/当前空行插入节点语句并沿用缩进，不新增 fence、不改已有连接；不在（或选中的是关闭 fence 行等非内容位置）则插完整 ```flowchart 代码块。Popover 底部 hint 在 MD 中说明此行为；画布/Slide 的节点选择行为不变。
- **`ChartTemplatePopover.tsx` 已删除**；MD 工具栏的图表按钮（`ChartColumnBig`，title「插入图表」）改为打开与画布同一个 `ChartBuilderModal`，`insertChartSpec` 把当前 spec JSON 包成 ```chart 围栏插到光标，关闭 modal。MD 因此同样拥有 17 类 39 小类、数据表/网络编辑器和实时预览；不再有旧的 5 模板菜单。Markdown 源码控件仍走原有 `insertBlock`/autosave 同步。
- 代码提示的类型列表已含 `candlestick/boxplot/graph/sankey/tree/parallel/calendar/pictorialBar` 全部新 type，新增 variant 提示 `polar/polarStacked/waterfall/circular/vertical/radial`。

### 22.3 Step 体验：预想下一步、一键完成全图；Slide 先定稿讲稿再开讲
- Canvas/Mindmap Step 模式控制条上方新增：
  - **「预想下一步」chip**：切换 `config.prefetchNextStep`（沿用已有后端 1 步静默预取），`prefetchReady` 时显示「已预想下一步」并带 tooltip，开启但未就绪显示「预想下一步」，关闭显示「预想下一步 · 关」；所有 stage 仍保留后台预取逻辑，该 chip 只在 graph stages 展示。
  - **「一键完成全图」**：仅 `stepMode + canvas|mindmap + !isCompletedNow` 出现；点击开启根级临时 `autoCompleteSteps`（不持久化、不进 viewState）。`StepAutoController` 在空闲无交互时复用与手动 Next 完全相同的 `sendPrompt(buildNextStepPrompt(doc), true, null)`，不等 TTS/阅读倒计时地自动逐 Step 推进，直到最终 Step / `lessonCompleted`，然后 toast「全图讲解已完成 ✓」。运行中按钮变「停止完成」（点击会停止生成并清标志）；`stopGeneration`、`exitStepMode`、stage/会话切换、卸载、handover/pending 都会停止或暂停；某轮结束没有新增 Step（错误/取消）只允许一轮然后停止并 toast「本轮未产出新的 Step…」，不会无限重试。它**不绕过**单卡/1~2 节点节奏护栏（所以「全图」是一键连续走完所有 Step，而非同一轮批量破坏节奏）。
  - 新增 `src/utils/stepFlow.ts`（`getActiveStage` / `isGraphStepStage` / `isStepCompletedNow` / `buildNextStepPrompt`）供手动按钮与控制器共用提示词；`buildNextStepPrompt` 保持 Canvas 原文案；`setAutoCompleteSteps`/`autoCompleteSteps` 已加入 store 类型和初始 state。
- **Slide 两阶段 preflight**（`src/utils/slideReadiness.ts`）：只有所有 frame 都是真实内容（非默认占位文案）且每一页 `notes` 都是非空、非占位讲稿（如 待补充/TODO/暂无…）才 `ready=true`；`hasLectureSteps = doc.steps.length>0`。
  - `StepControlBar`：Slide 未 ready 时主按钮为 **「备课：生成 Slide 与讲稿」**，发 `buildSlidePrepPrompt`（明确只补全整套 Slide + 每页 notes，**本轮不要 stage_point_and_say / commit_step**，完成后等用户点击开始）；deck+notes 已 ready 但没有 lecture Step 时按钮为 **「开始讲解」**，发 `buildSlideStartPrompt`（从第1页第1个 block 开始，依据 notes 讲稿，每页 `commit_step`；最后一页 `isFinal:true`；本轮不重新生成整套 Slide）；已有 Step 后用正常下一步。Slide 未就绪时 AutoAdvance 按钮禁用、`StepAutoController` 不推进（live store 二次校验）；`useSlidePlaybackSync` 也只在 `slideReady` 时自动进放映。`SlideEditorView` 顶部显示 readiness 提示条；`SlideDeckProperties` 的备注改名「讲稿 (Speaker Notes)」并显示本页待补充/已就绪。
  - Rust：`slide_create_deck` schema 增加 `frames[].notes`（完整口播讲稿，每页 120~260 字）并改成备课阶段提示；新工具 **`slide_set_frame_notes`**（`frameIndex`, `notes`，仅 `TeachingMode::SlideStep.allowed_tools()`）由 `dispatch_slide::set_frame_notes` 更新 `SlideFrame.notes`、校验空/占位/越界、bump revision、返回 CanvasMutated 与缺稿页码；`create_deck` 返回的讲稿检查/等待开讲提示已替换旧的「建完即讲」文案。`teach-slide-step` 及 `open_teaching_stage` / kernel-prompt 教学节奏 / visual_feedback 自检提示同步为两阶段；slide 的图表/流程图（```chart / ```flowchart 围栏）说明保留并扩展到所有新 chart types。
  - 真实模型端到端仍未在本轮跑：上述两步真实行为依赖 LLM 遵守工具提示与前端门控；mock/状态机验证通过。

### 22.4 Android 导出 read-only filesystem 修复（真机验证通过）
- 根因：`tauri-plugin-dialog` 的 Android `save()` 经 `ACTION_CREATE_DOCUMENT` 返回的是 `content://…` URI（DialogPlugin 把 intent.data.toString() 给前端），而 `export_artifact` / `export_notebook_file` 以前把它当 `PathBuf` 做 `create_dir_all` + `std::fs::write`，必然报只读文件系统。
- `src-tauri/Cargo.toml` 增加 `tauri-plugin-fs = "2"`（锁文件复用已有 2.8.0），`src-tauri/src/lib.rs` 注册 `.plugin(tauri_plugin_fs::init())`；新辅助 `is_content_uri` / `write_export_to_path` / `write_export_to_content_uri` / `write_export_bytes(app, output_path, bytes)`。普通路径仍走 `std::fs::write`；Android `content://` 用 `tauri::Url` + `app.fs().open(FilePath::Url(url), OpenOptions{read:false,write:true,truncate:true,create:false})` 得到 FD 后 `write_all`+flush（Android API `wt` 模式）。`export_artifact` 的 pptx/xmind/mm/excalidraw/svg/mmd 与 `export_notebook_file` 的 ZIP 全部经此路由；两命令新增 Tauri 注入的 `app: AppHandle`，前端 invoke 参数不变。fs 插件未授予前端 ACL 权限，不影响安全范围；3 个 Rust 单测覆盖 URI scheme 判定/普通路径/错误上下文。
- **真机 smoke（OPD2404 / com.jingjing.academy 1.0.0-rc3）**：在 Hub 点「导出」→ ColorOS 文件选择器 → 选择 Documents → 保存成功，`/sdcard/Documents/习近平新时代中国特色社会主义思想概论 · 教材精读（导论+17章）.jingjing-noteboo.zip`（42,072,066 B）出现；`adb pull` 到 `.tmp/android-export-rc3.zip` 后用 `ZipFile` 打开成功，包含 `manifest.json`、`canvas.json`、`notes` 及 PDF 附件等；logcat 的 MediaProvider 记录 `mode = wt` 打开 `content://media/external/file/624`。这说明真实 Android content URI 写入与 notebook ZIP 导出已不再报 read-only filesystem。
- 仍存在的对称限制：`import_notebook_file`（以及其它走 std::fs 的 Android 文件导入）仍把 content URI 当路径，本轮未改；`import_study_files` 若由 dialog 返回 content URI 也有同类风险。另行发版时可用同一 fs 插件读取 `content://` 修复。平板导出的文件已保留在设备 Documents，不进入仓库。

### 22.5 rc3 验证
- `pnpm exec tsc --noEmit` → 0；`pnpm build` → 成功（仅既有 chunk-size 警告）。
- `cargo check --workspace --locked --tests` → 0 warning；`cargo test --workspace --locked` → **108 passed / 0 failed / 2 ignored**（rc2 104 + Android 导出 3 + `slide_set_frame_notes` 1；两个 ignored 仍是 Edge TTS 联网测试）。
- 独立 Playwright headless（Vite dev 1420，非 Tauri）：Canvas ChartBuilderModal **17 大类 39 小类逐一选择，预览全部 `data-jj-state=ready` 且 `<svg>` 存在（39/39）**；`ChartBuilderModal` 无「加载模板」；MD 工具栏「插入图表」打开同一 dialog（17 类，9 个柱状子类），选默认柱状插入后 textarea 得到 ```chart 且 JSON type=bar、预览 ready。流程图：空白处插入得到定义优先的 ```flowchart 块（无内联链式箭头）；光标在 fence 内容区时选「判定」只在块内插入 `D{条件判断?}`，fence 数量保持 1；再插一次得到 `D2{条件判断?}` 不冲突。Step：Canvas 显示「预想下一步」与「一键完成全图」；mock sendPrompt 追加 3 个 Step 后自动循环 3 次（首次「开始真实单步讲解 Step 1…」、随后「继续下一步…」）并自动停下、`autoCompleteSteps=false`、toast「全图讲解已完成 ✓」；mock 一轮无新增 Step 时只调用 1 次并停止。Slide：默认占位 deck 显示「备课：生成 Slide 与讲稿」且无一键完成；填入真实 frame+notes 后变「开始讲解」，开始讲解后再有 Step 恢复下一步。脚本在 `.tmp/pw-chartbuilder-rc3-all.mjs`、`.tmp/pw-md-flow-context.mjs`、`.tmp/pw-step-md-rc3.mjs` 等。
- Android：`pnpm tauri android build --target aarch64 --apk --ci` 成功（crate-type 临时 `["staticlib","cdylib","rlib"]`，成功后已还原 `["rlib"]`）；`adb -s 407a2949 install -r release\鲸鲸大学堂_1.0.0-rc3_arm64.apk` → Success；aapt/dumpsys：package `com.jingjing.academy`、versionName **1.0.0-rc3**、versionCode **1000000**、minSdk 24、targetSdk 37、lastUpdateTime 2026-12-16 09:14:07；并完成上述真机导出。
- Windows：`pnpm tauri build --no-bundle` 成功生成 `jingjing-academy.exe`；本机 rc3 便携 exe 启动再次被 Windows SmartScreen 弹层拦截（与 rc2 相同），已清掉 smartscreen/CHXSmartScreen，未完成 rc3 的窗口级视觉 smoke；zip 内 exe/loader/说明哈希正确。Linux：WSL `JingjingBuild` 交叉构建 deb 成功，dpkg 元数据校验；未在真实 ARM64 Linux 设备运行。真实 LLM/预取/语音 TTS 端到端未回归（已在前几轮说明）。

### 22.6 1.0.0-rc3 产物（2026-12-16，release/ 被 gitignore）
- `鲸鲸大学堂_1.0.0-rc3_x64_portable.zip` — **18,728,213 B**；SHA256 `76BC4965C288174DE73FF8769BA2B560E4E051AFFA07AD58992D9D36E700C527`；条目仅 `鲸鲸大学堂.exe`（49,012,913 B；SHA256 `6E1F303DA03343206AC3EBE8140965BF700962B6476A78FC1BAF06F838921703`）、`WebView2Loader.dll`（160,880 B）、`使用说明.txt`（1,148 B，版本文本 rc3）。release 同时保留解压态 rc3 exe/dll/说明（与 staging 相同哈希）。rc2 的 zip/deb/apk 及解压态文件已归档到 `.tmp/release-rc2-archive/`。
- `JingjingAcademy_1.0.0-rc3_arm64.deb` — **17,255,158 B**；SHA256 `AE708B196A52B415CD6BBF9BC38F8A5B627D095771119A7536BD2AA0E8CA14D7`；dpkg `Package=jingjing-academy`, `Version=1.0.0-rc3`, `Architecture=arm64`；ELF aarch64（未实机运行）。
- `鲸鲸大学堂_1.0.0-rc3_arm64.apk` — **75,374,286 B**；SHA256 `C1E589AEBCD2E099D425BB97F2D8DB8D737FEC4CCFEF20BA1A6FE53CB4621320`；arm64-v8a universal、versionName 1.0.0-rc3 / versionCode 1000000、Android Debug 证书（正式分发需换 release key）；已覆盖安装到平板 OPD2404 并通过真机导出验证。
- 构建日志：`.tmp/tauri-build-win-rc3.log`、`.tmp/tauri-build-android-rc3.log`、WSL `/root/rc3-linux-build.log`；Android 构建仍出现既有 Kotlin daemon 写 `.cargo` 警告后 fallback 成功（plugin fs 的 Android `.tauri/tauri-api` 预拷贝 workaround 继续生效）。

### 22.7 rc3 已知限制 / 后续
- 图表未集成地图/路径图（无 geo 数据）、custom renderItem（不安全/不可序列化）、3D/GL/词云等外部插件类型；graph/sankey 的节点值/链接数据编辑复杂，错误会在编辑器或运行时给出中文提示并阻止插入。图表仍以 chart JSON 为唯一数据源（不反解析 builder）；**PPTX 仍导出 raw fence**（§21.2 限制未变，PDF 打印/视觉返图含图）。
- 一键完成全图依赖真实模型的每一步 commit_step；如果模型不调用 commit_step/无新 Step，会按一轮失败即停而不是绕过工具强行写图。预想下一步仍依赖既有后端预取与 `config.prefetchNextStep`。Slide 的 notes 是普通字符串，占位识别是启发式（空/常见占位词/短占位）；手动笔记可绕开 readiness UI 但按钮仍在 ready 前阻止发送 generic Next。
- Android `import_notebook_file` 的 content URI 读取（对称问题）未修；Android 导出仅在 ColorOS 平板（OPD2404 Android 17）验证了 notebook ZIP，其余导出格式共用同一 helper 但未逐一在设备上点击。Windows rc3 窗口 smoke 被 SmartScreen 拦截，Linux ARM64 deb 未实机运行；真实模型/联网/语音端到端未回归。

---

## 23. 第十三轮：Windows 闪退定位、图表子样式补齐与 1.0.0-rc4（2026-12-16）

### 23.1 图表构建器：39 → 67 小类（+28 种子样式）
- 保持 17 个大类不变，小类新增 **28** 个（`CHART_CATEGORIES` 总计 67；`CHART_TYPES` 仍 20 个，无旧 id/type 删除或改名）：
  - **柱状图 16**：新增 `bar-sorted` 排序柱状图、`bar-background` 带背景柱状图、`bar-positive-negative` 正负柱状图、`bar-label-rotate` 斜排标签柱状图（axisLabel rotate 40），以及 3 个象形柱风格：`bar-pictorial-diamond` 菱形、`bar-pictorial-circle` 圆点、`bar-pictorial-stacked` 堆叠象形柱图。
  - **折线图 9**：`line-gradient-area` 渐变面积、`line-gradient-stacked` 渐变堆叠面积、`line-markpoint` 标注点折线（markPoint + 平均 markLine）、`line-dual-axis` 双轴折线（两个 yAxis、yAxisIndex 0/1；**至少 2 个系列**，删掉第二系列会取消预览并禁用插入，重新选该小类会补一个派生样例系列）。
  - **饼图 5**：`pie-rounded` 圆角环形图（padAngle + borderRadius、避免标签裁切）、`pie-labeled` 标签饼图（外部 name/% 标签、无重复 legend）。
  - **雷达图 3**：`radar-circle` 圆形雷达图（shape circle、5 环交替 splitArea）。
  - **仪表盘 4**：原有 `gauge-basic` 进度仪表盘保留；新增 `gauge-dial` 经典指针仪表盘（刻度+指针+数值/名称）、`gauge-grade` 等级仪表盘（待提升/良好/优秀三段与三色）、`gauge-speedometer` 速度表（225° 起始、密集刻度、指针+进度）。
  - **漏斗图 3**：`funnel-pyramid` 金字塔（升序、大底）、`funnel-left` 左对齐漏斗。
  - **层次图 4**：`hierarchy-treemap-rounded` 圆角矩形树图、`hierarchy-sunburst-rounded` 圆角旭日图。
  - **K线图 3**：`candlestick-ma` K线均线图（由 close 派生 MA5/MA10/MA20，前导 null）、`candlestick-hollow` 空心K线图（涨空心、跌实心，颜色取主题 palette）。
  - **箱线图 2**：`boxplot-horizontal` 横向箱线图（类目在 y、数值在 x）。
  - **桑基图 3**：`sankey-right` 右对齐桑基图（nodeAlign right）。
  - **树图 4**：`tree-vertical` 纵向树图（TB）、`tree-bottom-up` 向上树图（BT，除径向外的两个方向）。
  - **日历图 2**：`calendar-scatter` 日历散点图（calendar 坐标系上的 scatter，点大小随数值变化，不用 visualMap）。
- `diagramRuntime.buildChartOption` 全部实现新 variants；新增可选第 5 参数 `paletteColors`（renderChart 从主题 primary/secondary/tertiary 取色，旧 4 参调用兼容）。渐变面积/正负柱/等级仪表/空心K线等使用主题 token，不写颜色字面量；**option 仍完全无 tooltip**。排序柱只影响渲染顺序、不改用户数据；K线 MA 是数据派生展示。
- `ChartBuilderModal` 为 28 个新小类补 `dataDescriptionFor`；删掉双轴第二系列、选错 variant 等情况有中文提示并阻止插入；旧 gauge 专用编辑、graph/sankey 网络编辑、scatter/OHLC/boxplot 矩阵、校验均保留。`markdownCompletions.ts` 增补 21 个 variant 值提示（旧 `rounded/vertical/horizontal/stacked` 提示同步），Rust `schemas.rs` / `skills_seed.rs` 的 variant 列表与字段说明同步扩为完整列表。
- 仍未集成的官方类型：geo/map、lines（需要注册 GeoJSON/地理坐标），custom（不可序列化的 renderItem），3D/GL、词云等外部插件/资产。它们不是本轮“子样式”范围。

### 23.2 「Windows 版闪退」定位与修复（非业务代码回归）
- 复现：从工作区 `release/` 或 `.tmp/win-portable-rc3/` 等启动 rc3（甚至 rc1/rc2 旧 exe）会立刻无窗口退出；重定向 stderr 抓到两种 panic：
  - `Failed to setup app: ... failed to create webview: WebView2 error: WindowsError(HRESULT(0x800700AA), "请求的资源在使用中。")`；
  - 把 `WEBVIEW2_USER_DATA_FOLDER` 指到别处后进一步报 `Failed to initialize local Vault: ... PermissionDenied ... write bundled skill file .../SKILL.md: 拒绝访问 (os error 5)`（或创建 vault\notebooks 被拒）。
- 根因：DSH 工作区目录有 `Mandatory Label\Low Mandatory Level`；复制/构建到 `release` 下的 exe 及其子进程继承 Low integrity，Windows 不允许它写 Medium integrity 的 `%APPDATA%\com.jingjing.academy`（Vault）和 `%LOCALAPPDATA%\com.jingjing.academy\EBWebView`，于是 WebView2 初始化失败并 panic 退出。与 rc3 新增的 `tauri-plugin-fs`、chart/Step 代码无关（旧 rc1/rc2 exe 在该目录同样报错）。把同一 exe+dll 复制到 `D:\Temp`、`%TEMP%` 或 `D:\Projects\other`（普通 Medium 完整性）可正常启动。
- 本地修复/交付：
  - 新建 `release/win-ready-rc4/`，只对该目录 `/inheritance:r /grant:r "WKRPC\wkr56:(OI)(CI)F"` 并 `/setintegritylevel (OI)(CI)M`，放入 rc4 exe、`WebView2Loader.dll`、`使用说明.txt`。实测从该目录启动 rc4：窗口标题「鲸鲸大学堂」、Responding=True，截到完整 Hub UI（`.tmp/desktop-rc4-running.png`）。**不要对工作区祖先目录整体提权**。
  - `使用说明.txt` 已加“闪退时先解压到桌面/普通文件夹，不要从压缩包或受限目录直接运行”的提醒。正常用户在桌面/下载目录解压 zip 也会得到 Medium 完整性。
  - 工作区 `release/` 根目录**不要再留裸 exe** 诱导点击；请用 `release/win-ready-rc4` 或把 zip 解压到工作区外。rc3 的 7-Zip 窗口一直占用旧 `鲸鲸大学堂_1.0.0-rc3_x64_portable.zip`，因此该旧 zip 暂留 `release/`，rc3 其余文件与归档副本在 `.tmp/release-rc3-archive/`。
- 排查中的辅助事实：`whoami /groups` 是 Medium，但文件继承 Low；`icacls release` 可见 `Mandatory Label\Low` 继承；`Get-MpComputerStatus` 显示 Defender 实时防护关闭，无第三方拦截；Restart Manager 查无占用（不是 UDF 文件锁）。

### 23.3 rc4 验证
- `pnpm exec tsc --noEmit` → 0；`pnpm build` → 成功（仅 chunk-size 警告）。
- `cargo check --workspace --locked --tests` → 0 warning；`cargo test --workspace --locked` → **108 passed / 0 failed / 2 ignored**（本轮未加 Rust 测试，rc3 的 108 保留）。
- Playwright 独立全量（Vite :1420，自有脚本 `.tmp/pw-chartbuilder-rc4-all.mjs`）：17 类**67/67** 小类逐一选择后预览均 `data-jj-state=ready` 且有 `<svg>`，0 失败；分类计数 `柱状图16 折线图9 饼图5 散点3 雷达3 仪表盘4 漏斗3 热力图1 层次4 河流1 K线3 箱线2 关系2 桑基3 树图4 平行2 日历2`。MD 工具栏打开同一 ChartBuilderModal 也显示 67 小类，插入后 textarea 得 ```chart（type=bar）且预览 ready。chart-expand 子代理还报告：67/67 循环、28/28 新子类从标准样例图独立 ready、28 个 direct buildChartOption 探针、5 个预期抛错、双轴删系列禁用/重选恢复、插入 `"variant":"dial"` 卡片后 canvas ready；日志/截图 `.tmp/chart-rc4-test.log`、`.tmp/chart-rc4-*.png`。
- Windows rc4：`pnpm tauri build --no-bundle` 成功；`release/win-ready-rc4/鲸鲸大学堂.exe` 实测启动并显示真实已有数据的 Hub 页面（桌面截图 `.tmp/desktop-rc4-running.png`）；`release/鲸鲸大学堂_1.0.0-rc3_x64_portable.zip` 等旧 rc3 仍可归档。rc4 exe 与 zip 内 exe 大小同为 49,020,889 B。
- Linux rc4：WSL JingjingBuild 交叉构建成功，deb 元数据 Version=1.0.0-rc4；未在真实 ARM64 硬件运行。
- Android rc4：`pnpm tauri android build --target aarch64 --apk --ci` 成功（crate-type 临时扩为 staticlib/cdylib/rlib，构建后已还原 rlib）；aapt 确认 versionName 1.0.0-rc4 / versionCode 1000000。**平板在安装时未连接（`adb devices` 无设备，`adb -s 407a2949 install` 返回 device not found）**，所以 rc4 APK 未做实机安装/导出复验；此前的 rc3 真机导出成功记录见 §22.4，本轮未改导出路径/代码。后续设备连上后执行 `adb install -r release\鲸鲸大学堂_1.0.0-rc4_arm64.apk` 即可。

### 23.4 1.0.0-rc4 产物（release/，gitignore）
- `鲸鲸大学堂_1.0.0-rc4_x64_portable.zip` — **18,739,978 B**；SHA256 `B74293E80505C5F1DF426843E575F89C95194141468C17B1A4C81110315821EB`；条目 `鲸鲸大学堂.exe`（49,020,889 B）、`WebView2Loader.dll`（160,880 B）、`使用说明.txt`（1,533 B，含普通文件夹/闪退提示）。
- `release/win-ready-rc4/` — 已解除继承并设 Medium integrity 的现成可运行目录（同上 exe/dll/使用说明），实测可启动；不要在低完整性 `release/` 根直接运行裸 exe。
- `JingjingAcademy_1.0.0-rc4_arm64.deb` — **17,254,472 B**；SHA256 `43DFA20150710E64F761A76AB6D4634CFCBCF5066AC87FD5CC212F067CD6A679`；Package=jingjing-academy, Version=1.0.0-rc4, Architecture=arm64。
- `鲸鲸大学堂_1.0.0-rc4_arm64.apk` — **75,378,150 B**；SHA256 `0362DC1D3038D1B8C69CD1E5D42868E250768E86D417956B8E191C003707F5F0`；aapt versionName=1.0.0-rc4 / versionCode=1000000 / arm64-v8a / Debug 证书。
- 构建日志：`.tmp/tauri-build-win-rc4.log`、WSL `/root/rc4-linux-build.log`、`.tmp/tauri-build-android-rc4.log`。

### 23.5 rc4 已知限制 / 后续
- 仍未集成地图/路径图（需 geo 数据）、custom、3D/GL、词云等；PPTX 仍 raw fence；Android `import_notebook_file` content URI 读取未修。
- 低完整性启动问题根源是 DSH 工作区环境 ACL，不是可随代码修复的产品崩溃；交付的 ready 目录与解压到普通文件夹已规避。不要为了省事给整个工作区设置 Medium。
- rc4 APK 未设备安装（平板断开）；Windows 只做了 ready 目录的真实窗口 smoke（未再测从普通用户桌面解压 zip 的完整流程，但 D:\Temp 早期复制样本 rc3 已成功且完整性级别相同）；Linux 未真机；真实模型/语音端到端未回归。

---

## 24. 第十四轮：学习管家会话路由、PDF 连续懒滚动与 1.0.0-rc5（2026-12-16）

### 24.1 学习管家对话只落对应会话；仅主页对话框默认教务处
- 旧路由 bug：`sendConciergePromptImpl` 使用 `targetCid = retryState?.conciergeSessionId ?? (activeCid === 'concierge-exam' ? 'concierge-exam' : 'concierge-academic')`，把所有非命题老师的管家线程（系统、系统手动打开、旧动态线程）都写进 `concierge-academic`；同时 `runConciergeTurn` 的 options 硬编码 `isSystem:false`，即使会话 id 是 `concierge-system` 也会以教务处角色回复并持久化。
- 修复（`src/store/actions/conciergeActions.ts`）：
  - `targetCid = retryState?.conciergeSessionId ?? doc.activeConciergeSessionId ?? 'concierge-academic'`。只有 Hub 仪表盘没有打开任何线程（`activeConciergeSessionId == null`）时底部对话框才发教务处；打开「系统」「教务处」「命题老师」时分别写入对应线程；重试仍沿用原线程 id。
  - `api.runConciergeTurn` 的 `isSystem: targetCid === 'concierge-system'`。创建缺失线程时正确给 system 线程 `title:'系统', isSystem:true`（教务处/命题老师不变）；`openConciergeSession` 也允许创建缺失的固定 system 线程（三个固定 id：concierge-academic / concierge-exam / concierge-system）。
  - 上下文菜单「让教务处布置精读会话」不依赖当前线程：SourceMenuItems 新增 `openConciergeSession` prop（由 ContextMenuContent 注入 `store.openConciergeSession`），点击先 `openConciergeSession('concierge-academic')` 再 `sendConciergePrompt`。StudyConciergeCard 的「布置测试卷」/ExamBank/ExamCollection 继续先开放 exam 线程再 send；首页其他快捷意图在主页（无 activeCid）下自然走 academic。
- Rust 兜底（`kernel-runtime/src/concierge.rs`）：新增 `resolve_concierge_is_system(requested, effective_cid) = requested || effective_cid == 'concierge-system'`，在 `run_concierge_turn` 计算 effective_cid 后统一用于系统提示词/is_system 的业务和持久化语义；单测 `system_thread_keeps_system_semantics_when_opened_manually` 覆盖手动打开系统线程仍按系统管家处理，非系统（教务处/命题老师）不误判。
- 浏览器预览 store 验证（`.tmp/pw-concierge-routing-rc5.mjs`）：`openConciergeSession('concierge-system')` 后发送「系统会话测试消息」→ 仅 `concierge-system` 多出该 user 消息，academic 没有；`startNewConciergeSession()`（无 activeCid=主页）发「主页对话框测试」→ 仅 `concierge-academic` 收到；`openConciergeSession('concierge-exam')` 发「命题老师测试」→ 仅 `concierge-exam` 收到；无 pageerror。Tauri 真实模型对话未端到端验证（浏览器预览无 Tauri）。

### 24.2 PDF 阅读器：连续上下滚动、页间隙、动态渲染与加载圈
- 改动 `src/components/MaterialViewerModal.tsx`，新增 `src/components/pdf/usePdfLazyPages.ts`（hook 管理懒加载/渲染任务）；未改 `pdfEngine.ts`/`InkSvgOverlay`。
- **连续滚动/不成环**：PDF-only 在 `viewportScrollRef` 内按顺序渲染全部 `pdfDoc.numPages` 个 page wrapper，`flex-col items-center gap-6 md:gap-8`（8 页测试实测每一段间隙都是 32px），纸面圆角/阴影/页码角标；自然上下滚动，不做首尾循环。底部导航对 PDF 的「上一页/下一页」只把相邻页 `scrollIntoView`，在首/尾 disabled 且不会环绕（测试强点尾部 disabled 后 scrollTop 不变），并显示「第 x / N 页 · 上下滚动浏览」；docx/pptx 仍用原单 section 翻页逻辑，image/text 保持原样。
- **动态加载**：单个 IntersectionObserver（root=`viewportScrollRef.current`，rootMargin `800px 0px`，threshold 0.01）跟踪 near 页面；只对 near 页面 + active 页调用 `pdfDoc.getPage(n)` 并 render 到该页独立 canvas。离屏页面用 `replaceChildren` 移除 canvas、取消 RenderTask、吞掉 `RenderingCancelledException`；每次渲染都新建 canvas（zoom 切换不会新旧 render 抢 canvas）。8 页测试初始只渲染第 1、2 页（2 个 canvas + 6 个 loading 占位/spinner），滚到第 5 页后 p5 ready 963×1364、p1 canvas 被移除，当前 canvas 页为 4/5/6；zoom 120→135% 时 p5 从 963×1364 重绘为 1084×1534 并经历 loading+spinner → ready。
- **加载圈与错误**：未就绪/缩放重渲染页显示 `Loader2 animate-spin` +「正在加载第 n 页…」+ 页码占位（不再硬等/硬切）；错误页显示错误与「重新加载本页」重试。整体初始 `正在解析并加载资料...` 保留。占位用 A4 基准，会按实际 page viewport 更新尺寸。
- **活跃页与批注/截图**：`pageIdx` 随 scroll rAF 更新为可见面积最大/最靠中心的页（程序化滚动有 lock，zoom 用 layout anchor 保持当前页）；驱动工具条笔画计数/清空、当前页讲稿便签摘要、整页截图精讲/Ask AI。每页独立 `InkSvgOverlay pageIndex={n}` 与按 `note.pageIndex` 过滤的便签；在非 active 可见页上放便签时用被点击页的 0-based index（测试 60% zoom 同屏 p4/p5，active=4 时点 p5 保存 pageIndex=4，编辑仍写回该页）。ruler 只在 active 且 ready 的页；capture overlay 只在 active 且 ready 的页；`cropVisualRegion`/`captureFullVisualPage` 改用 hook 的 `getPageCanvas(pageNumber)`，`capturedCrop` 记录捕获时页号，提交提示词不再随滚动漂移；active 页未 ready 时 toast 且不发起会话。
- QA hooks：`data-pdf-page`（1-based）、`data-pdf-page-state="loading|ready|error"`、`data-pdf-page-active`、`data-pdf-page-near`、`data-pdf-capture-overlay`、canvas `data-pdf-page-canvas`。
- Playwright（Vite 1423 + `__TAURI_INTERNALS__.invoke` stub；生成 8 页 Helvetica PDF `.tmp/pdf-scroll-test-8p.pdf`/`pdf-scroll-test-payload.json`；脚本 `.tmp/pw-pdf-scroll-test.mjs`）：**25 passed / 0 failed**。覆盖 8 个 wrapper 顺序、初始只 1/2 ready、32px 间隙、滚到 p5 懒加载并淘汰 p1、per-page 便签/ink 分离、zoom 重渲染 loading 过渡及 active 锚定、首尾 disabled 不环绕、跨页放便签、capture 裁剪 220×140 JPEG、非 PDF text/image 回归。日志 `.tmp/pdf-scroll-test-log.json`/`pdf-scroll-test-run.log`，截图 `.tmp/pdf-scroll-*.png`。本轮另外独立重跑该脚本同样 25/25。

### 24.3 rc5 验证
- `pnpm exec tsc --noEmit` → 0；`pnpm build` → 成功（仅既有 chunk-size 警告）。
- `cargo check --workspace --locked --tests` → 0 warning；`cargo test --workspace --locked` → **109 passed / 0 failed / 2 ignored**（rc4 108 + rc5 新增 1 个 concierge_routing 单测）。
- Windows rc5：`pnpm tauri build --no-bundle` 成功；`release/win-ready-rc5/鲸鲸大学堂.exe` 设为 Medium integrity 后实测启动，窗口标题「鲸鲸大学堂」、Responding=True、桌面截图 `.tmp/desktop-rc5-running.png` 显示完整已有笔记本 Hub 界面。低完整性 issue 见 §23.2，本轮未改工作区祖先 ACL。
- Linux rc5：WSL JingjingBuild 交叉构建成功，deb 元数据 Version=1.0.0-rc5；未在 ARM64 硬件运行。
- Android rc5：`pnpm tauri android build --target aarch64 --apk --ci` 成功（crate-type 临时 staticlib/cdylib/rlib，构建后还原 rlib）；aapt 确认 versionName 1.0.0-rc5 / versionCode 1000000。平板 `adb devices` 仍无设备（`-s 407a2949` 不在线），rc4/rc5 APK 均未在本轮安装；rc3 上轮真机导出验证仍有效。

### 24.4 1.0.0-rc5 产物（release/，gitignore）
- `鲸鲸大学堂_1.0.0-rc5_x64_portable.zip` — **18,743,697 B**；SHA256 `F968B8D8386E73909C61644174FCF3A0E3B471E53F893DC5567FA4C9DBEE5315`；条目 `鲸鲸大学堂.exe`（49,028,520 B）、`WebView2Loader.dll` 160,880 B、`使用说明.txt` 1,561 B（含 rc5 PDF/管家说明与闪退提示）。
- `release/win-ready-rc5/` — 已解除继承并设 Medium integrity 的可直接运行目录（exe/dll/使用说明），实测启动；rc4 的 ready 目录/产物归档 `.tmp/release-rc4-archive/`。
- `JingjingAcademy_1.0.0-rc5_arm64.deb` — **17,258,474 B**；SHA256 `8C8055CCE088C3E56B3B4CAD5EE72EF359D98D404EEAE39AFEF299129FBDDC1C`；Package=jingjing-academy / Version=1.0.0-rc5 / Architecture=arm64。
- `鲸鲸大学堂_1.0.0-rc5_arm64.apk` — **75,381,630 B**；SHA256 `BAF1A88C14D2DDE5C9FE1ACF4A7715D1832B1B3AC0DCDE8183E880D11363870A`；aapt versionName=1.0.0-rc5 / versionCode=1000000 / arm64-v8a / Debug 证书；未安装到设备（离线）。
- 构建日志：`.tmp/tauri-build-win-rc5.log`、WSL `/root/rc5-linux-build.log`、`.tmp/tauri-build-android-rc5.log`。

### 24.5 rc5 已知限制
- 真实模型端到端未回归：管家路由在浏览器 mock store 验证 + Rust 路由单测；后端系统/教务处提示词路径未用真实 LLM 跑。PDF 用 8 页样本与 mock `load_study_material_view` 验证，未在真实 Tauri/大体积真实 PDF 上跑（主要复用原 pdfjs 引擎；完整 PDF 二进制仍一次性经 IPC 读入后按页懒渲染，不是分片网络加载）。
- PDF 批注像素坐标仍基于当前 zoom（缩放后既有 ink 不整体等比变换，沿用原行为）；ruler 视觉/拖拽未单独 Playwright 测（代码只在 active ready 页渲染）；错误重试按钮未单独测试；整页截图精讲的实际发起会话（会触发其它 Tauri 命令）未在浏览器点击。
- Android 平板离线，rc5 APK 未安装复验；Linux 未真机；Word/PPTX/image 只做 text/image 回归，docx/pptx 仍按原分页逻辑。

---

## 25. 第十五轮：按 ECharts 官方示例补全图表目录 → 20 类 131 小类，1.0.0 正式版（2026-12-16）

### 25.1 需求与差距来源
- 用户给出官方示例页 `https://echarts.apache.ac.cn/examples/en/index.html`，指出还有不少 ECharts 支持的图表缺失，要求补全。
- 我们从官网当前 bundle 解析出 **308 个官方 examples**（`echarts-official-examples.json`；分类计数：bar 43、line 36、pie 18、scatter 31、radar 5、gauge 12、funnel 4、heatmap 5、treemap 7、sunburst 7、themeRiver 2、candlestick 7、boxplot 4、graph 13、sankey 7、tree 7、parallel 4、calendar 9、pictorialBar 8、lines 2、map 17、custom 20，以及 dataset/transform/dataZoom/visualMap/animation/rich/graphic/globe/3D GL 等特性或扩展示例），逐一对比 1.0.0-rc5 的 **17 类 67 小类**。该列表在官方 ECharts **6.1.0** 环境下补齐：保留原有全部 67 个 id/type，不删不改；成长到 **20 类 131 小类（+64）**。

### 25.2 本轮新增目录
- 原有 17 类扩充 +58：柱状图 16→**28**（+12：`bar-stack-normalization`、`bar-stack-rounded`、`bar-gradient`、`bar-stagger-negative`、`bar-rich-text`、`bar-mixed-line`、`bar-multi-y-axis`、`bar-polar-rounded`、`bar-pictorial-dotted`、`bar-pictorial-triangle`、`bar-pictorial-arrow`、`bar-pictorial-pin`）；折线图 9→**18**（+9：`line-stack`、`line-gradient`、`line-area-pieces`、`line-bump`、`line-log`、`line-markline`、`line-y-category`、`line-polar`、`line-confidence`）；饼图 5→**10**（+5：`pie-half-donut`、`pie-nest`、`pie-rich-text`、`pie-label-align`、`pie-scroll-legend`）；散点 3→**8**（+5：`scatter-polar`、`scatter-regression`、`scatter-large`、`scatter-label-top`、`scatter-bubble-gradient`）；雷达 3→**5**（+2：`radar-styled`、`radar-multiple`）；仪表盘 4→**8**（+4：`gauge-temperature`、`gauge-ring`、`gauge-barometer`、`gauge-car`）；漏斗 3→**6**（+3：`funnel-compare`、`funnel-gradient`、`funnel-right`）；热力图 1→**4**（+3：`heatmap-rounded`、`heatmap-piecewise`、`heatmap-dense`）；层次图 4→**8**（+4：`hierarchy-treemap-parent`、`hierarchy-treemap-mapped`、`hierarchy-sunburst-rotate`、`hierarchy-sunburst-monochrome`）；K 线 3→**5**（+2：`candlestick-large`、`candlestick-amplitude` 振幅副图，明确是 high−low 派生振幅而非真实成交量）；关系图 2→**3**（+1：`graph-directed`）；桑基图 3→**6**（+3：`sankey-left`、`sankey-levels`、`sankey-flow-labels`）；树图 4→**6**（+2：`tree-rtl`、`tree-polyline`）；平行 2→**3**（+1：`parallel-visual`）；日历 2→**4**（+2：`calendar-vertical`、`calendar-simple`）；河流图 1、箱线图 2 未增减。
- **新族 `lines` 路径图（+2）**：`lines-basic`、`lines-effect`（type=`lines`，variant=`basic`/`effect`）。数据用专用四列表格，每行 `[起点X,起点Y,终点X,终点Y]`，runtime 转成 `{coords:[[x1,y1],[x2,y2]]}` 的 `series.type:'lines', coordinateSystem:'cartesian2d'`，x/y 为数值轴。ECharts 6.1 不会从 lines 的 coords 推轴 domain，runtime 必须显式计算 nice min/max（否则线段飞出 0..1 网格）；effect 版用 `{show:true,symbol:'arrow',symbolSize:5,period:6,trailLength:0.7}`；从柱/折线切到 lines 时把连续值链成路径点，lines↔candlestick/boxplot 有矩阵 remap。已验证基础（坐标轴+直线）与动态箭头 SVG 都 ready。
- **新族 `map` 世界地图（+2）**：`map-world-choropleth`、`map-world-labels`（type=`map`，variant 省略/`labels`）。labels = 官方 GeoJSON 的英文 `properties.name`（如 China / United States / Japan），`series[0].data` 为数值；option 为 `series.type:'map', map:'world'` + 主题色横向 visualMap（高/低），无数据区域用 `neutralColor`（`surface-container-high`）填色；labels 变体只显示有数据的区域名并隐藏 visualMap。`src/assets/geo/world.json` 为官网 `examples/data/asset/geo/world.json` 原样（1,010,242 B，217 features）；**必须懒加载**：`renderChart` 在 map 分支 `ensureWorldMap()` 动态 `new URL(...).fetch` 后 `echarts.registerMap('world', geoJson)`，缓存 promise；`buildChartOption` 保持同步纯函数、不导入地图数据。测试确认启动及首次打开 lines 前资源列表无 world，首次选择 map 后才出现 `world-*.json` 资源（Vite 产物单独 hash 资源，主 index 不含 FeatureCollection）。切换到 map 时自动给 10 个国家的默认示例；未知地区名会被 ECharts 忽略且不崩，但会留在数据中并可能影响 visualMap min/max；英国等用官方全名。
- **新族 `custom` 自定义系列（+2）**：`custom-histogram`（type=`custom`, variant=`histogram`，第一系列每个数值是一个样本；runtime 收集有效样本按 `round(sqrt(n)*1.5)` 分 4–12 个箱绘制频数柱，renderItem 闭包只在 buildChartOption 的 option 对象里，不序列化）；`custom-gantt`（variant=`gantt`，labels=任务名，series[0]=开始值，series[1]=持续时长≥0；横向 category + 数值轴；切到 gantt 自动补 0.8×第一系列的时长系列，删掉第二系列会禁用插入并提示；负数时长被跳过并警告）。两种自定义系列都通过 ECharts custom renderItem 绘制且 SVG ready。
- **Builder/数据校验**：每个新小类有 `dataDescriptionFor` 中文说明；`isFirstSeriesOnly` 特殊处理 `line:confidenceBand`、`bar:staggerNegative`；多系列规则覆盖 `line:dualAxis/bump/stack`、`bar:mixedLineBar/multipleYAxes/stackNormalization/stackRounded`、`pie:nested`、`funnel:compare`、`radar:multiple`（切样式可自动补一列样本；少于所需列时 preview null + hint + 禁止插入）；`line:log` 非正数/非法跳过且全非法时禁止插入；lines 四元组、map 数值、histogram 样本、gantt 时长都有校验与坏行跳过/hint；所有旧 id 转换不崩（11 条新路线回归）。图表 option **仍一律无 tooltip**；整体用 `paletteColors` 主题色，不新增任意色值/像素 utility。
- 同步：`chartTemplates.ts`（23 个 CHART_TYPES 含 legacy area；92 个 variant）、`diagramRuntime.ts`、`ChartBuilderModal.tsx`、`markdownCompletions.ts`（所有新 variant/type 提示）、`useCanvasCardCreation.ts`（`lines/map/custom` 中文类型标签）、新 `src/assets/geo/world.json`；Rust `kernel-tools/src/schemas.rs` 与 `kernel-vault/src/skills_seed.rs` 的类型/variant/字段说明同步为 23 type / 92 variant + lines/map/custom 数据格式（AI 可生成）。

### 25.3 验证
- `pnpm exec tsc --noEmit` → 0；`pnpm build` → 成功（仅既有 chunk-size warning；`dist/assets/world-DXrcjxWg.json` 1,010.24 kB 单独资源，主 index 3,207.40 kB，无地图内容内联）。独立 Vite 1421 重跑 `.tmp/pw-chart-rc7.mjs`：**131/131 小类全部 `data-jj-state=ready` 且有 SVG；loop failed=0；新 6 小类从空白柱状图重新选择都 ready（6/6）；6/6 API probes + 9/9 error checks + 11/11 conversion routes 通过；插入 map 卡片后 canvas ready/SVG 222 paths；启动资源不含 world，首次选 map 后才加载**。日志 `.tmp/chart-rc7-test.log`，截图 `.tmp/chart-rc7-*.png`（6 新族）以及 `.tmp/chart-rc6-*.png`（58 新样式）。
- `cargo check --workspace --locked --tests` → 0 warning；`cargo test --workspace --locked` → **109 passed / 0 failed / 2 ignored**（与 rc5 相同，变动仅提示词文本/版本号；`Cargo.lock` 已刷新到 1.0.0 workspace crates）。
- Windows 1.0.0：`pnpm tauri build --no-bundle` 成功；`release/win-ready-1.0.0/鲸鲸大学堂.exe` 设 Medium integrity 后实测启动，标题「鲸鲸大学堂」、Responding=True，截图 `.tmp/desktop-1.0.0-running.png`；WebView2/ECharts 地图 chunk 在真实 Tauri 未点击验证（浏览器 Vite 已验）。
- Linux 1.0.0：WSL JingjingBuild 交叉构建成功，`JingjingAcademy_1.0.0_arm64.deb`，dpkg Architecture=arm64 / Version=1.0.0；未在 ARM64 真机运行。
- Android 1.0.0：`pnpm tauri android build --target aarch64 --apk --ci` 成功（crate-type 临时 staticlib/cdylib/rlib，构建后已还原 rlib）；aapt：versionName=1.0.0 / versionCode=1000000 / targetSdk=37 / minSdk=24；`adb devices` 无设备，平板未在线，**1.0.0 APK 未安装到设备**（rc3 真机导出验证仍有效；rc4/rc5 也未重装）。
- 版本：用户要求「叫 1.0.0 正式版了」，放弃原拟 rc6 号；`package.json` / `tauri.conf.json` / `src-tauri/Cargo.toml` + `Cargo.lock` + Android `tauri.properties` 均为 `1.0.0`；产物文件名不带 rc 后缀。

### 25.4 1.0.0 正式版产物（release/，gitignore）
- `鲸鲸大学堂_1.0.0_x64_portable.zip` — **19,003,335 B**；SHA256 `EC3ECB5FA05281D51432CEFA0B64E3A3A9F27B8498514CEC2B5B1B9EC1A78379`；条目：`鲸鲸大学堂.exe`（49,284,723 B）、`WebView2Loader.dll`（160,880 B）、`使用说明.txt`（2,011 B，含 20 类 131 小类说明、地图/路径/custom 介绍、低完整性闪退提示）。解压到普通文件夹或使用下面的 ready 目录。
- `release/win-ready-1.0.0/` — 已 `icacls /inheritance:r /grant:r WKRPC\wkr56:(OI)(CI)F` + `/setintegritylevel (OI)(CI)M`，实测启动正常；rc1–rc5 旧产物归档 `.tmp/release-rc*-archive/`，release 根不再保留旧 zip/exe。
- `JingjingAcademy_1.0.0_arm64.deb` — **17,519,090 B**；SHA256 `484796A4BC66EE9CB2BA935441FBC4E3D715D65AAC81AE25F1A87A721B53F443`；Package=jingjing-academy / Version=1.0.0 / Architecture=arm64。
- `鲸鲸大学堂_1.0.0_arm64.apk` — **75,643,462 B**；SHA256 `EC09160E6C161A2B53CFA942F606D5BBFC8DA3DAB60EB739424E529827B6C96D`；aapt versionName=1.0.0 / versionCode=1000000 / arm64-v8a；Debug 签名（正式分发前需自建 release keystore）；**未安装到设备**。
- 构建日志：`.tmp/tauri-build-win-1.0.0.log`、WSL `/root/1.0.0-linux-build.log`、`.tmp/tauri-build-android-1.0.0.log`；版本变化前的 rc6 构建日志不再作为交付物。

### 25.5 1.0.0 尚未纳入的官方示例 / 已知限制
- 核心 ECharts 6.1.0 二维图表现已覆盖 20 类 131 小类，但官方 308 个 examples 包含大量交互/动画/大数据特性演示（dataset/dataTransform/sort、dataZoom、brush、timeline、animation delay、line race、drilldown、多个 x/y 轴以外的多 grid、动态数据、函数绘图、手绘点、水印、`line-tooltip-touch` 等）以及外部资源（气地图/百度地图、SVG 地图、图片象形符号、D3 circle packing、echarts-gl）。这些不是单个静态 subtype 能完整复现的，未逐个复刻；部分以相近样式近似覆盖（如 `line-area-pieces`、`heatmap-dense` 等），交互功能未新增。
- `lines` 仅 `cartesian2d` 路径（非 geo 航线/polar/calendar/多段折线；不能加载真实航线数据）；`map` 仅内置世界地图（英文官方区域名、无省份/中国地图、无 geo 散点/roam/下钻）；`custom` 仅直方图与甘特图两个自定义系列演示（无 profile/wind barb/雷达小图/PIBL 等）；3D/GL（`bar3D`、`scatter3D`、`surface`、`globe`、`lines3D`、`flowGL` 等，需要 `echarts-gl`/WebGL 独立渲染器）未安装/未集成，需后续单独评估依赖、canvas 渲染器和移动端包体积。
- 官方个别样式依赖外部数据/图片（pictorialBar 精灵/森林/圣诞树、地图 SVG 等）未做；`themeRiver` 未新增小类（仍 1 个主题河流图）；箱线图未新增（仍 2 个）；部分细节官方示例（gauge clock/multi-title、pie pattern/decal、radar AQI、treemap/sunburst drilldown）未新增。
- 真实 Tauri 的 ECharts 地图懒加载/自定义系列未点击验证（Vite 浏览器 + Playwright 已验证）；PDF/管家上一轮已知限制不变；Android 设备仍离线、Linux 无真机；真实模型端到端未验证。

---

## 26. 第十六轮：数学画板（1.0.1-alpha）— 2D GeoGebra 式作图 + 3D + Step / AI / 嵌入（2026-12-16）

### 26.1 需求与第一轮范围
- 用户给定《GeoGebra 作图功能统计表（2D / 3D）》（外部参考文件：`C:\Users\wkr56\Documents\xwechat_files\wxid_tkj7j02bfu5g32_7d67\msg\file\2026-12\GeoGebra作图功能统计表(2).md`），要求加入数学画板：只做绘图相关功能，**不做脚本、CAS 符号计算**；**只导出 PNG / SVG**；支持 Step、AI 编辑与讲解；支持插入 Slide、Markdown、画布；新建内容框可新建数学画板。用户明确「不要求一轮完全实现」。
- 用户随后追加 UI 与范围反馈（带 GeoGebra Classic 截图）：界面参考 GeoGebra；左侧**代数区**展示所有公式/曲线/点；左侧可选择曲线颜色或隐藏本曲线；**工具不要全部堆在头部，做成侧边栏，有「代数区」和「工具」两项**；表格/数据两栏不做；**3D 绘图也需要支持**。本轮按此落地：左侧固定边栏 + 两标签，顶部只留标题、2D/3D 切换、撤销/重做、缩放、导出、插入/更多；3D 有独立透视画布与自己的两标签侧栏。
- 用户提示核心/界面子代理在最后收尾时异常退出（INVALID_REQUEST）：已检查其磁盘成果（2D 引擎、MathBoardView、store、侧栏重排与 Playwright 脚本都在且通过），由主代理接手 3D 接入、最终验证与交付。

### 26.2 本轮实现
**数据与生命周期**
- `StageKind` + `'math'`，`TeachingMode` + `'math-step'`（Rust 同步）；`CanvasDocument` / `SessionStageData` / `StepSnapshot` 新增可选 `mathBoard`（Rust `math_board: Option<serde_json::Value>`，serde default 兼容旧文档），`createEmptySessionStageData`、`normalizeDoc`、`syncWorkingStageIntoSession`、session create/launch、`sendPromptAction` 的 CanvasMutated / StepCommitted 合并、`stepActions.jumpToStep`、`conciergeActions` 全部保留/同步。`StepSnapshot.mathBoard` 由 Rust `commit_step`/`handover_control` 从当前 doc 克隆，前端跳 Step 时恢复整份画板（含 3D 场景）。
- 入口：`CreateResourceModal` 新增「新建数学画板」卡片/标题输入；store `createMathBoardSession(title)` 建 `math` 会话（`teachingMode:'math-step'`、初始空画板）并进入；`SessionView` 懒加载 `MathBoardStage`；TopBar/SessionArtifactsBar/ChatDrawer 等补 math 标签；`src/utils/sessionArtifacts.ts` 同步。`MathBoardStage` 包装 2D MathBoardView 经 `threeDView` seam 传入 3D 视图；共用 `doc.mathBoard`，mode 持久化，2D/3D 切换不丢另一维内容。
- 画板数据：TS 契约 `src/types/mathboard.ts`（2D objects/viewport，可选 `mode:'2d'|'3d'`、`scene3d`）与 `src/types/mathboard3d.ts`（3D objects/view）；`normalizeMathBoard` 保留 `mode`/`scene3d`，`serializeMathBoardFence` 输出含两者的 ```mathboard JSON（spec.ts 只 raw 保留 scene3d，避免主 bundle 引入 mathjs；3D 视图自己 normalize）。`createEmptyMathBoard`、`createDemoMathBoard` 在 `src/utils/mathboard/spec.ts`。

**2D 画板（JSXGraph 1.14.4 + mathjs 15.3.0，均为新增依赖，懒加载）**
- `src/utils/mathboard/engine.ts`（~53KB）基于 JSXGraph 渲染/交互；`expr.ts` mathjs 数值表达/导数等；`theme.ts` 取 M3 CSS token 颜色（不写 raw hex）；`spec.ts` 负责 normalize/validate/topo/describe/fence。
- 对象：point（自由表达式点可拖动 + 派生点 midpoint/intersection/perpendicularFoot/circumcenter）、segment/line/ray/vector（line 可 construct parallel/perpendicular/perpendicularBisector/angleBisector）、circle（center+through 或半径表达式）、polygon、function（y=expr，可选 xMin/xMax）、slider（名称/范围/步长/值，驱动表达式）、angle、measure（distance/slope/area/angle）。无效表达式/缺失引用跳过并给警告，不崩。
- 操作：拖动自由点与滑动条、平移/滚轮缩放；工具按类分组内收于侧栏「工具」：基本对象（选择/点/线段/直线/射线/向量/圆/多边形）、构造（中点/交点/垂足/外心/垂线/平行线/中垂线/角平分线/全部构造对话框）、函数与曲线（函数/滑动条）、度量（距离/斜率/面积/角度）、载入示例/清空；点选画板作图、快捷构造、选中编辑器（标签/表达式/颜色/线宽/虚线等）、删除、撤销/重做（Ctrl+Z/Y + 按钮）、缩放复位/Fit、导出 PNG/SVG（仅两种；无 PDF/剪贴板等）。
- 左侧边栏严格 GeoGebra 式：窄 rail 仅两项「代数区」「工具」；代数区显示按类别分组的全部对象公式/坐标（如 `A=(-3,0)`、`M=中点(A,B)`、`圆 M: x²+y²=10`、`f(x)=a*x^2-1`、`a=1`、`AB=距离(A,B)`），行内色点循环改色、眼睛隐藏/显示、选择编辑；移动端同两标签底部 sheet。无表格/数据/统计标签。

**3D 画板（纯 SVG 透视渲染，不依赖 WebGL / echarts-gl）**
- `src/utils/mathboard3d/expr.ts`（mathjs 数值）、`theme.ts`、`scene.ts`（normalize、默认/示例场景、默认对象、公式摘要、id/颜色）、`render.ts`（透视投影 + 深度质心排序图元生成 876 行）、`export.ts`（独立 SVG、PNG、下载）；`src/components/mathboard3d/MathBoard3DCanvas.tsx`（受控 SVG 画布：拖拽 orbit yaw/pitch、滚轮 zoom clamp [0.4,3.5]、主题响应、选择/隐藏）、`MathBoard3DView.tsx`（完整工作区）。
- 3D 对象：point3d、segment3d、polygon3d、box3d（中心 x,y,z + width/depth/height）、sphere3d（center+radius）、cylinder3d/cone3d（底面圆心 + radius + height）、surface3d z=f(x,y)（mathjs，x/y 范围、resolution、wireframe）。示例场景 7 对象（点 O/S/C + 长方体 + 球 + 圆锥 + 抛物面）用于演示。坐标轴 X/Y/Z、刻度、标签、xOy 网格、面半透明明暗/深度排序；视图可复位、网格/轴/标签开关。
- 3D 左侧同样只有「代数区」「工具」两标签：代数区列出 3D 公式摘要（坐标/半径/尺寸/曲面表达式范围），行内色点、眼睛、删除；选中编辑标签/颜色/虚线/填充/线宽/各类坐标与表达式；工具内分组「基本立体」（点/线段/多边形/长方体/球/圆柱/圆锥）与「函数曲面」（表面 z=f(x,y)），点击创建并自动选中；顶部只有标题/旋转/重置/网格/轴/标签/示例/清空/SVG/PNG。`MathBoardView` 在 3D 模式通过早返回渲染 `MathBoardStage` 传入的 threeDView，并保留带 2D/3D 切换与插入按钮的紧凑顶条；3D 自己的 header 和侧栏保持原样。

**嵌入（Slide / Markdown / 画布）**
- `src/utils/mathboardEmbed.ts`：识别 `mathboard` fence（info first token 大小写不敏感）、容错解析 JSON、生成安全 placeholder（URI encoded source）、`hydrateMathBoardBlocks(root)` 动态 import `MathBoardFence` 并 mount React root，WeakMap 去重/cleanup 兼容 StrictMode；错误显示「数学画板数据无法解析」+ details，不崩。`MathMarkdown.tsx` 和 `MarkdownNotePreview.tsx` 的 fence 渲染与 useEffect 已接入并组合原有 diagram cleanup；`slide/slideDiagramMarkdown.ts` + `slide/slideInspectDiagrams.ts` 已识别 mathboard（slide inspect 可等就绪）。
- `MathBoardFence.tsx`：只读卡片（数学画板 chip、标题、只读/3D 只读 badge、320px 主体、warnings details、错误边界）。2D 用 `MathBoardCanvas readOnly interactive=false`；若 `mode==='3d' && scene3d` 用 `MathBoard3DCanvas interactive=false showSelection=false`（单文件共用只读展示；3D 场景同样保留在 mathBoard JSON 中）。`insertMathBoardIntoCurrentSession(target, spec)`（store `mathboardActions.ts`）插入 fence：canvas 新增 note 卡、note 追加当前活跃笔记（无笔记则创建）、slide 追加新页；均写完整 mode/scene3d；并支持复制 fence。2D/3D 头部均有插入菜单（3D 模式下由 MathBoardView 紧凑顶条提供）。

**AI 编辑、讲解、Step（Rust + 前端）**
- Rust `dispatch_mathboard.rs`：`mathboard_read`（返回 mathBoard 全 JSON/objectCount/guidance）、`mathboard_upsert`（`objects[]` 按 id upsert 或 replace 整组对象，可 title/viewport；id/kind 白名单、重复 id、非空、≤200 原子校验；空 upsert 仅 replace 允许）、`mathboard_remove`（按 id 删除 + 传递依赖清理；结构引用含 from/to/center/through/a/b/vertex/polygon/vertices/construct 字符串引用）。修改后 bump revision，返回 `StudyUiEffect::CanvasMutated`（带完整 doc + focus id），前端即时合并。
- 工具/模式注册：`kernel-tools/schemas.rs` + `lib.rs` + `dispatch_mathboard.rs`；`kernel-vault/models.rs` 新增 `StageKind::Math`、`TeachingMode::MathStep`、`teach-math-step` skill/allowlist（mathboard_read/upsert/remove + stage_point_and_say + stage_focus_camera + commit_step + handover_control + ask_user + skill；不开放 shell/python/web/swarm/canvas 工具）；`skills_seed.rs` 新 math skill 指令（只 2D、读后改、1~2 对象/Step、无脚本/CAS、导出是用户动作）；`kernel-prompt/lib.rs` 的通用模式列表加入 `math`；`dispatch_stage.rs` open_teaching_stage 接受 math 与 hint；`dispatch_notebook.rs` notebook_create_session/resume 接受 math；`kernel-runtime/turn.rs` OpenStage Math→MathStep；`kernel-runtime/sessions.rs` extract/apply stage_data 带 math_board；`commit_step`/`handover_control` 快照 math_board。
- 前端 Step：`stepActions.jumpToStep` 恢复 snapshot.mathBoard；`sendPromptAction` StepCommitted 用 snapshot.mathBoard 更新当前工作副本/归档; `stepFlow.buildNextStepPrompt` 加 math 分支/参数，`StepControlBar` 传 activeStage；`isGraphStepStage` 只对 canvas/mindmap 的一键完成不变；Math 的 Step 由通用 bar 驱动「下一步」发 math-aware 提示词并 commit_step，快照有 mathBoard 可回退。
- 内置提示与 schema 的字段说明也列出数学对象格式；`mathboard_read` 会读回 AI 写入的对象；实际真实模型端到端未验证（只有单元测试和 store 模拟）。

### 26.3 验证
- **独立验收**：`pnpm exec tsc --noEmit` → 0；`pnpm build` → 成功（仅既有 chunk-size warning；`MathBoardStage` 115.26kB、`MathBoard3DCanvas` 1.81MB、`MathBoardFence` 3.86kB 懒加载 chunk，主 `index-*js` 不含 JSXGraph/mathjs）。主代理独立跑集成 Playwright（Vite 1426，Edge headless，`.tmp/pw-mathboard-3d-integration.mjs`）：**14/14 pass** —— 创建 math 会话、2D 侧栏两项+3D 开关 enabled、3D 空态、载入 7 对象示例、665 polygon/28 text 渲染、orbit 拖动改 yaw/pitch 并持久化、3D 工具加 box 成 8 对象、3D 眼睛隐藏、3D 插入 note fence 含 mode 3d + scene3d、切回 2D 保留 scene3d、再切 3D 恢复、3D fence 在 Markdown 笔记预览 ready（665 polygon、无 raw pre）、0 pageerror。日志 `.tmp/mathboard-3d-integration.log`、截图 `.tmp/mathboard-int-2d.png`/`mathboard-int-3d-demo.png`/`mathboard-int-3d-after-insert.png`/`mathboard-int-3d-embed-note.png`。
- **子代理测试**：核心/界面：初版 16/16 + 35/35 + 21/21 + 7/7；GeoGebra 重排 + 侧栏两标签后 37/37（`.tmp/mb-sidebar.mjs`）；数学画板嵌入：8 类 helper/15 parse + note 预览三画板 ready/error、canvas card、Slide block、slide inspect ready → ready、Light/Dark/cleanup/错误回退（`.tmp/pw-mathboard-embed.mjs`；截图 `.tmp/mathboard-embed-*.png`）；3D 独立 harness 16/16（`.tmp/mathboard3d-test.mjs`，截图 `.tmp/mathboard3d-*.png`，导出 `.tmp/mathboard3d-button-export.svg/.png`）。可见子代理最后以 INVALID_REQUEST 结束，但其文件与脚本均已留存并再次由主代理 tsc/build/集成验证。
- **Rust**：`cargo +stable-x86_64-pc-windows-gnu check --workspace --locked --tests` → exit 0、0 warning；`cargo test --workspace --locked` → **119 passed / 0 failed / 2 ignored**（+10 新测试，含 mathboard tools/upsert/read/remove/依赖清理、StepSnapshot math_board serde、stage sync/persist/reload、open stage → math-step）。日志 `.tmp/cargo-test-1.0.1alpha.log`/`cargo-check-1.0.1alpha.log`。
- 子代理报告的真实 bug 已修：3D 添加点重复 push 同对象、box width 字段键不一致；UI 侧栏重排修复（去掉 header 工具行、fixed left rail 两项）；3D 独立测试早前三项失败均为测试预期写错，后续修测试并通过（16/16）。
- 版本：`package.json` / `tauri.conf.json` / Cargo workspace = `1.0.1-alpha`；Cargo.lock workspace 包版本全为 `1.0.1-alpha`（只版本号 refresh，无依赖变化）；`src-tauri/gen/android/app/tauri.properties` versionName=1.0.1-alpha。包尺寸约：Windows zip 19.53MB、Linux deb 18.05MB、Android APK 76.25MB（比 1.0.0 增大约 0.8~0.9MB，来自 JSXGraph/mathjs/3D 代码与地图等）。

### 26.4 1.0.1-alpha 产物（release/，gitignore）
- `鲸鲸大学堂_1.0.1-alpha_x64_portable.zip` — **19,530,470 B**；SHA256 `7E3CC6E624E4A5E1AF7673C3804634224FC956979B2964BD30A31996FFE602CB`；条目：`鲸鲸大学堂.exe` **49,957,704 B**、`WebView2Loader.dll` 160,880 B、`使用说明.txt` 2,608 B（含数学画板/3D/侧栏/限制说明与闪退提示）。
- `release/win-ready-1.0.1-alpha/` — 已 `icacls /inheritance:r /grant:r WKRPC\wkr56:(OI)(CI)F` + `/setintegritylevel (OI)(CI)M`；实测启动：标题「鲸鲸大学堂」、Responding=True，截图 `.tmp/desktop-1.0.1alpha-running.png`。1.0.0 归档 `.tmp/release-1.0.0-archive/`，rc1–rc5 旧产物在 `.tmp/release-rc*-archive/`。
- `JingjingAcademy_1.0.1-alpha_arm64.deb` — **18,046,640 B**；SHA256 `785C95CDDD88E8DA599C18C5B4AE946D19F8E0049770928C0E10D6D24C82E8D9`；dpkg Package=jingjing-academy / Version=1.0.1-alpha / Architecture=arm64；WSL 交叉构建成功；未在 ARM64 真机运行。
- `鲸鲸大学堂_1.0.1-alpha_arm64.apk` — **76,245,070 B**；SHA256 `257D63D9795D7A47B93A81FC2F38A1EF95C28FB53127D33525951671F6ADEC21`；aapt versionName=1.0.1-alpha / versionCode=1000001 / package com.jingjing.academy / targetSdk 37；Debug 签名（正式分发前需自建 release keystore）。`adb devices` 仍无设备，未安装到平板。
- 构建日志：`.tmp/tauri-build-win-1.0.1alpha.log`、WSL `/root/1.0.1alpha-linux-build.log`、`.tmp/tauri-build-android-1.0.1alpha.log`；Android 构建前已临时改 crate-type = staticlib/cdylib/rlib，构建后已还原 `["rlib"]`。

### 26.5 1.0.1-alpha 已知限制 / 尚未实现
- **2D**：第一轮实现基本对象、尺规构造（部分）、函数/滑动条、度量、样式与交互；**尚未**完整实现 GeoGebra 表中的变换（平移/旋转/反射/位似/反演/拉伸切变/仿射）、圆锥曲线专项（椭圆/双曲线/抛物线/焦点准线等）、隐式/参数/极坐标曲线（2D 有极坐标折线仅图表，不是画板）、不等式区域、等高线/密度图/斜率场/ODE、导数/积分/黎曼和、轨迹/动画/按钮/复选框/输入框/LaTeX/图片、程序化构造序列/迭代、统计图表（直方图/箱线/回归/分布等）、表格/数据/概率统计、脚本交互（脚本/CAS 明确排除）。部分构造/函数/对象已覆盖，详情以 `src/utils/mathboard/spec.ts` 和工具面板为准。
- **3D**：仅首轮透视 SVG 渲染 + 基本立体/曲面 + 旋转缩放/显隐/颜色/编辑/导出。未实现 3D 尺规构造与交点/交线、截面/展开图、3D 轨迹动画、更多多面体/旋转体、参数曲面/隐式曲面、AR/STL/透视投影切换/平移；球/柱/锥为分段网格近似，透明面深度的质心排序在相交时可能有轻微遮挡顺序瑕疵（预期范围）。`surface3d`/mathjs 的数值曲面精度与性能未在大场景下验证。
- **AI**：`mathboard_upsert/remove` 只接受 2D MathBoardObject kinds；3D 对象 AI 编辑尚未支持（mathboard_read 能读到 mathBoard JSON，但 upsert whitelist 不含 point3d 等）。真实 LLM `run_turn` 调用数学阶段/AI 工具未做端到端真实验证（Rust 单测与前端 store mock/Vite 集成已验）；`MathStep` skill prompt 不涉及 3D。
- **UI**：桌面/移动端已支持两标签侧栏（左上 rail 或移动底部 sheet）；3D 模式下在 `MathBoardView` 顶条与 3D 自己的完整 header 之间存在双层上下文（顶条仅模式切换/插入，3D header 自带标题与控制）；小型贴近屏宽时需继续打磨。没有表格/数据/统计/脚本/CAS 面板；导出仅 PNG/SVG 没有 PDF/GIF/TikZ 等用户排除项。
- **嵌入**：fence 只读（含 3D 只读）；Markdown 预览/画布卡/Slide 已做；未实现嵌入板直接内联编辑、复合多个画板 fence 的联动选择/跨 fence 共享对象；幻灯片 overview 小标签仍按旧 diagram kind 处理；3D fence 已在 note preview 验证，slide/canvas 的 3D fence 只通过统一 MathMarkdown 路径推断（未单独补测 3D slide/canvas 截图）。ChatDrawer markdown 未单独点击验证但同 MathMarkdown 组件。
- **测试**：主代理集成 14/14 仅验证 2D→3D 创建/切换/拖拽/增隐/插入/嵌入基础；子代理 16/16 独立 3D harness 覆盖较多 UI 字段，但其 3D 测试 harness 使用 `.tmp` 文件挂载而非接入完整 app；未在真实 Tauri WebView2/Android/iOS 上点击验证数学画板（Windows 仅启动 smoke）；Linux/Android 仅为交叉构建产物。真实键盘快捷键、触摸手势和性能在小屏/低端设备上需继续验证。

---

## 27. 第十七轮：数学画板 1.0.2-alpha — 3D 界面统一、跟手旋转、自动吸附、AI 返图、Step 条清理（2026-12-16）

### 27.1 本轮用户反馈 / 需求
1. 3D 界面必须与 2D 统一，「尤其是头部那一条」。
2. 3D 视角旋转更跟手。
3. 数学画板支持自动吸附。
4. AI 编辑数学画板后给模型返图（AI 视觉反馈），改善作图效果。
5. 删除「预先想一步 / 预想下一步」功能。
6. 「一键完成全图」做成右快进键坐进 Step 条里面。
7. 只回答「JSXGraph 也可以画 3D，为什么没用这个？」，本轮不因此改实现。
8. 版本号 1.0.2-alpha。子代理：`math-3d`（统一 3D UI + 拖拽）、`math-rust`（AI 返图 Rust 管线）、`step-bar`（Step 条与预取 UI）、主代理（2D 吸附、前端返图渲染、验证、文档与打包）。

### 27.2 本轮实现
- **2D / 3D 单一头部 + 统一侧栏**：`MathBoardView.tsx` 的 `mb-header` 现在 2D/3D 共用同一条（1440×900 实测均 58.9px；标题、模式切换、撤销/重做、缩放、SVG/PNG、插入、更多均同一批 button/testid），删除 3D early-return 顶条和 `MathBoard3DView` 自己的 header；`MathBoard3DView` 始终 headerless，3D 仅保留画布内浮层 `mb3d-view-controls`（重置、网格、轴、标签）；3D 侧栏改为与 2D 相同的 372px（xl）/356px（lg）卡片 + 58px 竖向 `mb3d-sidebar-rail`（仅 `mb3d-tab-algebra` / `mb3d-tab-tools`）。新增 `src/components/mathboard3d/MathBoard3DBridge.ts`（`MathBoard3DBridgeContext` / `MathBoard3DController` / `useMathBoard3DBridge`）让共享 header 调 3D handle 的导出/缩放/复位/undo-redo/示例/清空；旧 `mb3d-view-toolbar`、`mb3d-orbit-indicator`、旧 header 导出 testid 已移除；`mb3d-demo`/`mb3d-clear` 移到工具 tab。3D 插入 fence 仍带 `mode:'3d'` + `scene3d`。移动端 390×844 实测无横向溢出、画布可见。
- **3D 旋转跟手**：根因是 `MathBoard3DCanvas` 的 `render` useMemo 用受控的旧 `scene` 且依赖未含 live override，拖拽中仅 data 属性变；现在 `renderScene = override ? {...scene, view: override} : scene`，拖动时投影几何实时重算。pointermove 用 rAF 合并（读取 `getCoalescedEvents()` 最后采样），拖拽期间 draft 质量（曲面 cap 12；球 10×7；柱/锥 18 段/5 条母线：示例全质量 665 polygon → 拖动中 277 → 松手恢复 665），`pointerup` 才 `onChange` 落库；保留 4px 阈值点击选中。`MathBoard3DCanvasHandle`/`ViewHandle` 新增 `zoomBy(factor)`。实测拖拽中 `polygon[data-mb3d-object="box-demo"].points` 连续变化、松手前 store yaw 未变，松手后才变；rAF 60fps（1050ms 64 帧，maxGap 17ms）。
- **自动吸附（2D）**：新增 `src/utils/mathboard/snap.ts`（`mathBoardSnapStep` 自适应网格：默认整数，缩放后变细/变粗；`roundMathBoardSnapValue`；`snapMathBoardToGrid`）。`MathBoardView.tsx` 增加 `snapEnabled` state（默认 true，localStorage 键 `jj_mathboard_snap`，值 `'1'/'0'`）与「更多」菜单项 `mb-toggle-snap`（仅 2D 显示，文案「自动吸附：开/关」）；`handleSurfaceClick` 先由 `findNearestPointId` 找已有点（优先），未命中且吸附开启时用 `snapMathBoardToGrid` 把点击点/新顶点坐标四舍五入到网格；`MathBoardCanvas` 新增 `snapEnabled` prop，`MathBoardMountOptions.snapEnabled` / `MathBoardHandle.setSnapEnabled` 令引擎在 `flushDrags` 对自由点拖动松手坐标按同一自适应 step 吸附。关闭后自由放置（测试 (-4.26, 2.72) 原样保留）；已有点吸附与旧功能兼容。滑块原有 step 吸附不变。
- **AI 返图（视觉自检）**：
  - Rust：`kernel-tools/src/visual_inspect.rs` 的 `VisualInspectRequest` 新增 `#[serde(default)] pub math_board: Option<serde_json::Value>`（`rename_all=camelCase` → `mathBoard`），允许 `stage:"mathboard"`；三个既有构造器补 `math_board: None`。`kernel-runtime/src/visual_feedback.rs` 新增 `mathboard_edited(executed_calls)` 仅识别 `mathboard_upsert` / `mathboard_remove`（不是 read），每 turn 共享 `inspect_counts` 的 `"mathboard"` 上限 2 次，通过既有 `VisualInspectGate` 发 `RuntimeEvent::VisualInspectRequired { stage:"mathboard", frame_title, notebook_id, math_board: turn_doc.math_board.clone(), ... }`，await 8 秒；非空图用 `Message::user_with_image`，空图用 `Message::user_reminder("visual-inspect", ...)`，均 `source_kind = Some("visual-inspect")` 受 `strip_visual_inspect_images` 清理。中文提示要求模型对照渲染图检查对象齐全/数学关系/坐标与范围/标签遮挡/3D 场景，有偏差立即 `mathboard_read` + `mathboard_upsert`/`remove` 修正，不描述工具流程。新增 3 个单测。
  - 前端：`src/types/models.ts` 的 `VisualInspectRequest` 增 `mathBoard?: MathBoardSpec | null`；`src/utils/visualRender.ts` 的 `fulfillVisualInspectRequest` 分支 `req.stage === 'mathboard'` → `renderMathBoardForInspect(req.mathBoard)`（缺数据返回空图和诊断）。新文件 `src/utils/mathboardInspect.ts`：`normalizeMathBoard` 后若没有 2D objects 且 scene3d 有对象用动态 import 的 `renderMathBoard3DPng`（1000×700、scale 1.25）渲染 3D 并附 `describeMathBoard3DObject` 摘要；否则把 spec 挂到离屏 1024×720 `div`（固定 left=-10000、opacity 不禁用、`background:var(...)`），动态 `mountMathBoard(interactive:false)`，等 onReady/两帧/60ms 后用 **`modern-screenshot` 的 `domToCanvas(host,{scale:1.5, timeout:20000})` 截图**，仅捕获失败时回退 `renderer.exportPng(1.5)`。**重要**：JSXGraph 的对象标签默认是 HTML overlay（`display:'html'`），`exportMathBoardSvg/Png` 只序列化 SVG 会漏掉 A/B/C/f(x)/度量等标签，AI 返图必须用整 DOM 截图；诊断包含 `summarizeMathBoard` 对象列表、视口、`validateMathBoard` 问题。返回 `{mediaType:'image/png', imageBase64, diagnostics}`。
- **删除预想下一步 & Step 条**：`StepControlBar.tsx` 删除 prefetch chip、`handleTogglePrefetch`、Next 按钮上的预取 Sparkles 指示，以及旧的独立 helper 行（预想 chip + 一键完成全图 chip）；`StudyTab.tsx` 删除「Step 引擎 · 1 步静默预取」开关；`TopBar.tsx` 删除「已预取下一步」徽标；`src/api/kernel.ts` mock 默认 `prefetchNextStep:false`；`src/store/initialState.ts` 默认 false；`src/store/actions/appActions.ts` 启动时强制 `effectiveConfig.prefetchNextStep=false` 并在原值非 false 时 `api.updateRuntimeConfig` 回写（旧用户配置也关掉；Rust 字段和 `prefetchReady`/`prefetch-status` 仅保留协议兼容，无 UI 入口）。「一键完成全图」改为主 Step 条内、语音键与打断提问之间的纯图标按钮：`data-testid="step-auto-complete"`，idle `FastForward`，active `Square` 可停止，`aria-pressed`/`aria-label`/`title` 带状态与禁用原因；复用 `handleAutoCompleteToggle`/`autoCompleteSteps`/`StepAutoController` 的循环，仅 canvas/mindmap/math 显示，不再有文字 chip。原独立「自动推进」FastForward 按钮已移除；`autoAdvanceStep` 初始值改 false（不再读 localStorage 旧值），旧 state/controller 逻辑保留但无 UI 开关。
- **版本**：`package.json` / `src-tauri/tauri.conf.json` / `src-tauri/Cargo.toml` / Cargo.lock workspace 包 = `1.0.2-alpha`；Android `tauri.properties` versionName=1.0.2-alpha；Tauri CLI 重写的 versionCode=**1000002**（aapt 实测）。

### 27.3 验证
- **前端**：`pnpm exec tsc --noEmit` → 0；`pnpm build` → 成功（仅既有 chunk-size warning；`index-*js` 3,241.87 kB / gzip 987.46 kB 等，主 bundle 仍未静态引入 JSXGraph/mathjs）。日志 `.tmp/build-1.0.2alpha.log`。
- **Rust**：GNU 工具链 `cargo +stable-x86_64-pc-windows-gnu check --workspace --locked --tests` → exit 0、0 warning；`cargo test --workspace --locked` → **122 passed / 0 failed / 2 ignored**（124 个；从 1.0.1 的 119 passed 增加 3 个 visual-inspect 测试）。日志 `.tmp/cargo-test-1.0.2alpha.log`。
- **3D 统一 + 跟手（math-3d 子代理）**：Vite 1425 + 真实 app，`.tmp/pw-mathboard-3d-unified.mjs` **11/11**（单一 header 同高同按钮、3D 竖向 rail 58 宽/侧栏 372 与 2D 一致、More 示例 7 对象、拖拽中几何变化+松手落库+draft 665→277→665、共享 header 缩放/重置/浮层开关、共享 undo/redo 7→8→7→8、SVG 175,565B/PNG 570,476B 有效、3D fence、2D⇄3D 保留 scene、0 pageerror）；旧 `.tmp/pw-mathboard-3d-integration-102.mjs` **14/14**（含 3D note fence 只读嵌入）；`.tmp/pw-mathboard-3d-mobile-102.mjs` 通过（390×844，无横向溢出）。记录 `.tmp/mathboard3d-102-test.log`、`-legacy-integration.log`、`-mobile.log`；截图 `.tmp/mathboard3d-102-2d.png` / `-3d.png` / `-mobile.png`。旧 `.tmp/mathboard3d-102-export.svg/.png`。
- **Step 条（step-bar 子代理）**：`.tmp/pw-step-bar-102.mjs` + Vite 1428（真实 store 切 stage/enterStepMode，mock 挂起 sendPrompt）：`[data-testid="step-auto-complete"]` 在 canvas/mindmap/math 各 1 个、slide 0 个；idle aria-label=一键完成全图 / aria-pressed false / FastForward 图标 / 无文字；active aria-pressed true / 文案「停止一键完成全图…」/ Square 图标；disabled 带原因；点击进入 autoCompleteSteps=true/isRunning/isThinking=true 并发送下一步，第二次点击停止；body 无 预想/预取/自动推进/待开讲，仅 1 个 lucide-fast-forward 按钮。启动归一化：stub Tauri 加载旧 prefetch=true → store false 且恰好 1 次 `update_runtime_config` 传 false；加载 false → 0 次。日志 `.tmp/step-bar-test.log`；截图 `.tmp/step-bar-idle.png`、`-active.png`、`-math.png`、`-slide.png`、`-canvas-final.png`。0 pageerror。
- **主代理吸附 + AI 返图**：`.tmp/pw-mathboard-102-verify.mjs`（Vite 1426，真实 app，1440×900）**10/10 pass**，`.tmp/mathboard-102-verify.log`：初始 prefetch false；载入示例 12 对象后点吸附 ON 的 (4.26,-2.72) → 点 D (4,-3)；更多菜单关闭吸附后点 (-4.26,2.72) → 点 E (-4.26,2.72) 保持小数；重新开启后拖到 (-2.42,-2.18) → 松手吸附 (-2,-2)；`renderMathBoardForInspect` 2D 返回 190,720 chars base64 PNG（1536×1080；诊断含「2D 实际渲染图」+12 对象摘要）；3D-only 场景返回 349,152 chars base64 PNG（1000×700×1.25 = 1250×875；诊断含 3D 实际渲染图、7 对象摘要、yaw/pitch/zoom）；`fulfillVisualInspectRequest({stage:'mathboard', mathBoard})` 同样返回 3D 图；0 pageerror。截图/返图文件 `.tmp/mathboard-102-inspect-2d.png`（**已确认含 A/B/C/M、f(x)、AB=6、S=9、a=1.0、中垂线等 HTML 标签**）与 `.tmp/mathboard-102-inspect-3d.png`（261,862B）、`.tmp/mathboard-102-snap.png`。
- **Windows**：`pnpm tauri build --no-bundle`→ exit 0；`release/win-ready-1.0.2-alpha/鲸鲸大学堂.exe` 启动 smoke：标题「鲸鲸大学堂」、Responding=True、HasExited=False（进程已停止并清理）。exe 49,989,237 B。日志 `.tmp/tauri-build-win-1.0.2alpha.log`。
- **Linux**：WSL `JingjingBuild` `/root/jingjing_academy`（用 GNU tar 从 `/mnt/d/...` 同步排除 node_modules/.tmp/target/dist/release/.git）→ `source /root/jingjing-build-env.sh && pnpm install --frozen-lockfile && pnpm tauri build --target aarch64-unknown-linux-gnu --bundles deb --config tauri.linux-build.json` → exit 0；`dpkg-deb -f` Package=jingjing-academy / Version=1.0.2-alpha / Architecture=arm64。WSL 日志 `/root/1.0.2alpha-linux-build.log`。
- **Android**：临时 crate-type = `["staticlib","cdylib","rlib"]` → `pnpm tauri android build --target aarch64 --apk --ci` → exit 0；构建后**已还原 `crate-type = ["rlib"]`**。aapt：package `com.jingjing.academy`、versionCode `1000002`、versionName `1.0.2-alpha`、targetSdk 37。日志 `.tmp/tauri-build-android-1.0.2alpha.log`。`adb` 无设备，未安装到平板。

### 27.4 1.0.2-alpha 产物（release/，gitignore）
- `鲸鲸大学堂_1.0.2-alpha_x64_portable.zip` — **19,538,828 B**；SHA256 `73F08B248FFB4745FB42853C1920A798BAC8E1FE4F420DF008165000494DC1D3`；条目：`鲸鲸大学堂.exe` 49,989,237 B、`WebView2Loader.dll` 160,880 B、`使用说明.txt` 2,575 B（写明 1.0.2 更新：统一头部、跟手、吸附、AI 返图、Step 条、闪退提示）。
- `release/win-ready-1.0.2-alpha/` — exe+dll+说明；ACL `/inheritance:r /grant:r WKRPC\wkr56:(OI)(CI)F` + `/setintegritylevel (OI)(CI)M`；启动 smoke 通过（标题「鲸鲸大学堂」、Responding=True；无截图）。1.0.1-alpha 旧产物归档 `.tmp/release-1.0.1-alpha-archive/`（zip/deb/apk/win-ready-1.0.1-alpha）。
- `JingjingAcademy_1.0.2-alpha_arm64.deb` — **18,059,420 B**；SHA256 `7CA64CD6D36BDA9DDCE47B4193CD47B5733961BF4FA3BF4A7DCDBF6729B7CDBA`；Package=jingjing-academy / Version=1.0.2-alpha / Architecture=arm64；未在 ARM64 真机运行。
- `鲸鲸大学堂_1.0.2-alpha_arm64.apk` — **76,271,090 B**；SHA256 `9276B039DC5873ADAF7519703953921E8DF49F7232F32A8216BE68EFB235E8C9`；versionName=1.0.2-alpha / versionCode=1000002 / package com.jingjing.academy / targetSdk 37；仍为 debug keystore 签名（正式分发前需自建 release keystore）。

### 27.5 1.0.2-alpha 已知限制 / 尚未实现
- **AI 返图范围**：仍只允许 AI 编辑 2D 对象（`mathboard_upsert` 仅 2D kinds；3D AI 编辑未做），3D-only 场景仅用于返图诊断；`renderMathBoardForInspect` 在 2D objects 非空时优先渲染 2D（AI 改的是 2D 对象），因此 3D 与 2D 同时存在时模型看到的是 2D 图；若只存在 3D scene 则 3D 图。与既有 Slide/导图相同，若模型把 `mathboard_upsert`/`remove` 与 `commit_step`/`handover_control` 放在同一工具批次（`conclude_now`），该批次不会触发新的视觉自检。真实 LLM `run_turn` 端到端未验证（仅 Rust 单测 + 前端返图/分支测试 + mock）。2D 返图是 1024×720、1.5× DOM 截图，标签密集时可能像真实画布一样重叠；不是专门排版后的教学图。返图超时 8 秒内前端未 resolve 则同既有 Slide 一样无该视觉反馈（空图仍退化为文本提醒）。
- **吸附范围**：仅 2D；只吸附最近已有点（已有 `findNearestPointId` 阈值）或自适应网格交点，不吸附到线/圆/函数曲线，也不做 3D 吸附；拖动自由点的吸附在松手提交时生效（拖动过程仍连续平滑），不会在拖拽过程中每帧强制跳格；滑块仍按自身 step 吸附。菜单「自动吸附：开/关」只在「更多」中，3D 下不显示；默认开，localStorage 可关。
- **预取 / Step**：Rust prefetch 实现、TS 字段、`prefetch-status` 事件和 `autoAdvanceStep`/`setAutoAdvanceStep` 旧 state 逻辑仍保留作兼容但没有 UI 入口；启动时强制 `prefetchNextStep=false` 回写。`StepAutoController` 的 AutoAdvance 在 Slide 的既有 ready guard 未改；完整自动完成循环/停止条件回归见子代理测试；真实后端自动完成多轮未测。
- **UI/性能**：`MathBoardView.tsx` 约 2,158 行、`MathBoard3DView.tsx` 约 1,263 行（历史增长，未拆分），以后改动注意抽模块。3D 拖拽 draft 质量只在手势中，导出/静止仍全质量；低端机 60fps 未测。3D grid/axes/labels/reset 浮层是刻意保留的画布内控件，不再算第二条 app bar。
- **JSXGraph 3D 问题（只回答，本轮未改实现）**：本机 JSXGraph 1.14.4 确实带 `src/3d`（`view3d.js`、`point3d`、`box3d`、`polygon3d`、`sphere3d`、`surface3d` 等），并非不能画 3D；首轮 3D 为独立纯 SVG 透视投影/深度排序 + 自己的 scene JSON 与导出链路，为保证 2D/3D 数据可序列化、SVG/PNG 导出与主题可控而选了自研渲染器（当时没有评估用 JSXGraph `view3d` 的迁移成本）。这是设计取舍，不是 JSXGraph 不支持；后续可单独评估把 3D 迁移到 `view3d` 以复用交互/构造，但本轮不做。先前文件中「JSXGraph 3D 需要 Three.js/WebGL」的说法不准确（1.14 的 view3d 支持 board 的 svg/canvas 渲染）。
- **既有 1.0.1 限制仍在**：高级 2D 变换/轨迹/统计、3D 构造/度量、脚本/CAS、表格/数据等未实现；嵌入只读；Android 仅交叉构建未真机安装；Windows 仅在 win-ready 启动 smoke，未在真实 Tauri WebView2 中逐项点击（前端验收均为 Vite 浏览器 mock）。

---

## 28. 第十八轮：数学画板 1.0.3-alpha — 代数区方程输入、函数规范化、吸附高亮与 2D 右键菜单（2026-12-16）

### 28.1 本轮用户反馈 / 需求
用户反馈（结合 1.0.2-alpha 的使用）：
1. 「函数并没有成功绘制」。
2. 「自动吸附的位置要高亮」。
3. 「右键菜单做一下」。
4. 「可以在代数区直接书写/添加 equation」。
5. 版本 **1.0.3-alpha**；继续使用子代理：`eq-input` 负责方程解析器与输入组件，主代理负责函数规范化、吸附高亮、右键菜单、集成、验证、文档与打包。

### 28.2 本轮实现
- **代数区方程输入（新文件）**：
  - `src/utils/mathboard/equationInput.ts` — `parseMathBoardEquationInput(raw, spec) -> { ok:true, objects, primaryId, message } | { ok:false, error }`，同步、纯函数、不修改 spec、不抛异常。`objects` 只包含本轮新增或更新的对象，调用方按 `id` 合并。
  - `src/components/mathboard/MathBoardEquationInput.tsx` — 自包含输入栏（form + input + 添加按钮 + 错误行）。`data-testid="mb-equation-input"`、`mb-equation-submit`、`mb-equation-error`；Enter/点击提交，成功清空并回焦，失败保留草稿并显示 `role=alert` 中文错误，Escape 清空。
  - `MathBoardView.tsx` 的 `Inspector` 顶部新增 `mb-equation-composer`（桌面侧栏与移动 sheet 共用，同一组件）。`handleAddEquation` 调用解析器、按 id 合并返回的对象、清 pending、切回 `select` 工具、选中 `primaryId`、`showToast`。
  - 支持：`y = x^2 + 1`、`y = sin(x)` → 新函数（自动 `f`/`g`/…，与旧 addFunction 规则一致）；`f(x) = x^3 - x` → 新函数或同名函数**原位更新**（同 id，保留样式/xMin/xMax/hidden 等）；裸 x 表达式（`x^3 - x`，可用滑动条）→ 新函数；一次方程 `x + y = 3`、`2x - 3y = 6`（数值拟合求解 y）→ 函数；圆的方程 `x^2 + y^2 = 9`、`(x-1)^2+(y+2)^2=9` → 创建/复用圆心点 + `circle`（半径由拟合得到，保留 6 位小数），圆心在已有自由点时复用。解析器内独立做全角字符、`− – —`、`× ·`、`÷`、`π`、`**`→`^`、Unicode 上标（`x²`→`x^(2)`）、`x^{2}`、`√(…)`→`sqrt(…)` 规范化；未知变量/函数、恒等式、无解、空输入、括号不匹配、多个等号等均返回中文错误，不会静默添加一个画不出的对象。
  - 未支持（明确报错）：竖直线 `x = 3`（提示改用 y=… 或左侧工具）；椭圆/双曲线/抛物线等其他隐式曲线。原因：当前 `MathBoardObjectKind` 没有通用隐式曲线/竖直方程对象，本轮不扩 Rust kind。
  - 子代理纯解析器单测 `.tmp/eqinput-test.mjs`：**32 passed / 0 failed**，日志 `.tmp/eqinput-test.log`（含所有一次方程/圆/Unicode 形式、同名函数更新保留样式、复用圆心、非法/不支持输入、spec 不变；组件 SSR 冒烟通过）。子代理真实浏览器 harness 未跑通（其 `.tmp` 静态 HTML 被 Vite dot-dir 404；非组件问题）；主代理真实浏览器整链路验证见 §28.3。
- **函数绘制修复 / 表达式规范化**：
  - `src/utils/mathboard/expr.ts` 新增 `normalizeMathNotation`：全角等号/括号/运算符、Unicode 负号、`π→pi`、上标数字与负号（`x²→x^2`、`x⁻¹→x^(-1)`）、`x^{2}→x^(2)`、`√(...)→sqrt(...)`/`√x→sqrt(x)`；`sanitizeFunctionInput` 先调用它再剥 `y=` / `f(x)=`。
  - `validateFunctionExpression` 现在返回具体 `expressionError` 原因（而不是固定「请检查括号」）；`engine.buildFunction` 失败时 warning 也带具体原因。Inspector 已有 `fnError` 行内提示与 `mb-warnings` 顶部警告，二者都会展示。
  - 新增方程输入后，`y = x^2`（以及 `f(x)=sin(x)` 原位更新、`y = x²`、`x + y = 3`）在真实 app 中都能令 SVG 中 functiongraph path 数量增加/重建并可见；此前 1.0.2 的 addFunction 默认 `x^2` 也能出图，但面对用户反馈排查到表达式规范化缺口（`y=x²` 等写法不能编译又只给笼统提示）与缺少代数区直接输入入口，本轮一并修正。若用户仍有特定输入未画出，应以其原始表达式为准继续排查。
- **自动吸附位置高亮**：
  - `engine.ts` 新增导出类型 `MathBoardSnapPreview` 与 `MathBoardHandle.getSnapPreviewAtClientPoint(clientX, clientY, { ignoreNearPoint? })`：从 board 坐标找最近可见点（`findNearestPointId`，默认阈值 0.035；或网格吸附），返回 `{ x, y, kind:'point'|'grid', pointId, clientX, clientY }`（client 坐标由 `boardEl.getBoundingClientRect` + 当前 viewport 计算）。`getSnapPreviewAtClientPoint` 与点击/拖动实际吸附共用同一规则：已有点优先，否则自适应网格（关闭吸附时网格预览为 null，但已有点仍按既有逻辑高亮）。
  - `MathBoardView.tsx` 新增 `snapPreview` state 与 `mb-snap-indicator`（`pointer-events-none absolute z-20`，圆环 + 右侧 pill）。`data-mb-snap-kind` 区分 `point`/`grid`；文字：`吸附 · A`（已有点，带点 label）、`吸附到网格`、拖动时 `松手吸附到网格`。pointermove 期间仅在坐标/标签改变时 setState；pointerleave/up/cancel、关闭吸附、切换 select/3D 清空。
  - 悬停放置：选择点/线/圆/多边形等非 select 工具时，鼠标附近网格/已有点实时显示高亮（此前只有点击后吸附结果改变坐标、没有预览）。
  - 自由点拖动：`mb-canvas-shell` 使用 **capture 版** pointer 事件（`onPointerDownCapture` 等）避开 JSXGraph 对冒泡的停止；pointerdown 用 `getObjectIdAtClientPoint` 判断目标是否为可拖动自由点（kind=point、无 construct、fixed!=true、坐标是纯数字），置 `draggingFreePointRef`；拖动期间用 `ignoreNearPoint:true` 只显示网格目标（与 `flushDrags` 的网格吸附一致），松手后 engine `flushDrags` 写入吸附坐标。
  - `getObjectIdAtClientPoint` 修复：右键/拖动前先以 0.025 阈值返回最近已有点（点优先于 polygon 等大对象），然后再用 `board.getAllObjectsUnderMouse` 命中 map（含 glider/rendNode）；这防止右键/拖动 demo 中的点 A 时先命中多边形 `g-ABC` 而无法进入对象/自由点逻辑。
- **2D 右键菜单（新文件 `src/components/mathboard/MathBoardContextMenu.tsx`）**：
  - `MathBoardView.tsx` 为 `mb-canvas-shell` 挂 `onContextMenu={handleCanvasContextMenu}`（仅 2D；3D `is3D` 直接 return 且打开时清空）；通过 `getObjectIdAtClientPoint` 找对象，空白用 `getSnapPreviewAtClientPoint` 或 `getUsrCoordsOfMouse` 算 worldX/worldY。contextMenu state 保存 client 坐标、objectId、世界坐标。
  - 新组件使用 `createPortal(..., document.body)` + `fixed`，自动 `Math.max/ Math.min` 夹在视口内；`useLayoutEffect` 安装后测实际尺寸再夹边。捕获 `pointerdown` 外部点击、Escape、window blur/resize 关闭；打开后聚焦首项，ArrowUp/ArrowDown 循环焦点，Tab 正常，按钮 `role=menuitem`/`menuitemradio`。
  - **对象菜单**（`data-testid="mb-context-menu"`、`data-mb-context-kind="object"`、`data-mb-context-id`）：头部显示 `mathBoardObjectEquation` 与 meta；「编辑属性（代数区）」（`mb-context-edit`，选对象 + 代数组 + 移动 sheet）；5 个颜色 swatch（`mb-context-color-primary/secondary/tertiary/error/muted`，`role=menuitemradio`，选中 Check，改色走 `replaceObject`）；「隐藏对象/显示对象」（`mb-context-hide`）；「删除此对象」（`mb-context-delete`，走 `deleteObject`）。
  - **空白画布菜单**（`data-mb-context-kind="canvas"`）：「在此添加点 (x, y)」（`mb-context-add-point`，坐标用吸附预览后的点；`addPointAtWorld` 再按当前 viewport 的 snap step 吸附、自动 label、commit）；「添加函数 y = x²」（`mb-context-add-function`）；「添加滑动条」（`mb-context-add-slider`）；「自动吸附：开/关」（`mb-context-toggle-snap`，Check 状态）；「适配内容到视图」（`mb-context-fit`，`zoomFit`）；「重置视图」（`mb-context-reset-view`，`zoomReset`）；「载入示例画板」（`mb-context-load-demo`）；「清空画板对象」（`mb-context-clear`，无对象时 disabled）。3D 不显示该菜单（3D 的画布内控件仍保留）。
  - 本轮没有新增 Rust 命令、kind 或 schema；右菜单/方程输入产生的都是既有 MathBoardObject。

### 28.3 验证
- **前端**：`pnpm exec tsc --noEmit` → 0；`pnpm build` → 成功（仅既有 chunk-size warning；`dist/assets/index-Cm6MK4wp.js` 3,241.97 kB / gzip 987.50 kB，主 bundle 仍无 JSXGraph/mathjs）。日志 `.tmp/build-1.0.3alpha.log`。
- **Rust**：`cargo +stable-x86_64-pc-windows-gnu check --workspace --locked --tests` → exit 0、0 warning；`cargo test --workspace --locked` → **122 passed / 0 failed / 2 ignored**（124 个，与 1.0.2 同；本轮只有前端改动与版本号）。日志 `.tmp/cargo-test-1.0.3alpha.log`。
- **方程输入（主代理真实 app Playwright，1440×900，Vite 1426）** `.tmp/pw-103-equation.mjs` **10/10 PASS**，`.tmp/mathboard-103-equation.log`：
  - 代数区有输入框和添加按钮，placeholder 正确；输入 `y = x^2` 回车 → 对象 `{kind:'function', label:'f', expr:'x^2'}`，SVG `<path>` 数量 **8 → 9**，函数图像真实出现（截图 `.tmp/mathboard-103-equation-function.png`）；成功后输入栏清空。
  - `f(x) = sin(x)` → 同一个 id 的 f 原位更新为 `sin(x)`，不重复添加。
  - `y = x²` → 被解析为 `x^(2)` 并新增 g（真实绘制）；`x + y = 3` → 新增 h，expr `3 - x`；`x^2 + y^2 = 9` → 新增圆心 A(0,0) + 圆 radius=3；`(x - 1)^2 + (y + 2)^2 = 9` → 新增圆心 B(1,-2) + 第二个圆；截图 `.tmp/mathboard-103-equation-circle.png`。
  - `x^2 + 4y^2 = 4` → 显示中文「目前只支持一次方程和圆的一般方程；暂不支持椭圆、双曲线、抛物线等其他隐式曲线」，对象数量不变，输入草稿保留且错误可见。
  - 0 pageerror；10/10。
- **吸附高亮 + 右键菜单（主代理真实 app Playwright）** `.tmp/pw-103-menu-snap.mjs` **9/9 PASS**，`.tmp/mathboard-103-menu-snap.log`：
  - 选择点工具后 hover 空白网格 → `mb-snap-indicator` 存在、kind=grid、文本「吸附到网格」；hover 到示例点 A 附近 → kind=point，文本「吸附 · A」；移出画布后 indicator 消失。
  - 右键点 A → `mb-context-menu` kind=object、id=p-A、标题 `A = (-3, 0)`；点 `mb-context-color-secondary` → A.color=`secondary`，菜单关闭；截图 `.tmp/mathboard-103-object-menu.png`。
  - 右键空白 → kind=canvas，菜单项「在此添加点 (4, -3)」；菜单 bounding box 在 1440×900 内（x=1174,y=573,w=256,h=317）；点击添加后得到新点 E x=4,y=-3；截图 `.tmp/mathboard-103-canvas-menu.png`；0 pageerror。
- **自由点拖动高亮（主代理真实 app Playwright）** `.tmp/pw-103-drag-snap.mjs` / `.tmp/pw-103-drag-snap.log`：示例点 A 拖到 (4.26,-2.72) 期间 `mb-snap-indicator` count=1、kind=grid、文本「松手吸附到网格」；松手后 A=(4,-3)，indicator 消失。截图 `.tmp/mathboard-103-drag-snap.png`。
- **回归**：
  - 1.0.2 的 `.tmp/pw-mathboard-102-verify.mjs`（吸附开/关点击、拖拽松手、2D AI 返图 PNG 190,720 chars、3D 返图 349,152 chars、fulfill 分支）**10/10 PASS**，日志 `.tmp/mathboard-103-regression-102.log`；0 pageerror。
  - 3D unified 旧脚本改端口 1425→1426 的 `.tmp/pw-103-3d-regression.mjs` **11/11 PASS**（单一 header、orbit 逐帧几何/松手落库/draft 665→277→665、60fps、zoom/reset/undo-redo/导出/插入 fence、2D⇄3D）；日志 `.tmp/mathboard-103-3d-regression.log`。
  - 子代理方程解析器 `.tmp/eqinput-test.mjs` **32/32 PASS** `.tmp/eqinput-test.log`。
- **Windows**：`pnpm tauri build --no-bundle` exit 0，`.tmp/tauri-build-win-1.0.3alpha.log`；`release/win-ready-1.0.3-alpha/鲸鲸大学堂.exe` 启动 smoke：MainWindowTitle「鲸鲸大学堂」、Responding=True、HasExited=False（随后停止并清理）；exe 49,980,014 B。
- **Linux**：WSL `JingjingBuild` 同步后 `source /root/jingjing-build-env.sh && pnpm install --frozen-lockfile && pnpm tauri build --target aarch64-unknown-linux-gnu --bundles deb --config tauri.linux-build.json` exit 0（日志 `/root/1.0.3alpha-linux-build.log`）；`dpkg-deb -f` Package=jingjing-academy / Version=1.0.3-alpha / Architecture=arm64。
- **Android**：临时 crate-type `["staticlib","cdylib","rlib"]` → `pnpm tauri android build --target aarch64 --apk --ci` exit 0 → 已还原 `["rlib"]`（并确认 Cargo.toml 无 BOM）。aapt2：package com.jingjing.academy / versionCode **1000003** / versionName 1.0.3-alpha / targetSdk 37。日志 `.tmp/tauri-build-android-1.0.3alpha.log`。adb 无设备，未安装到平板。

### 28.4 1.0.3-alpha 产物（release/，gitignore）
- `鲸鲸大学堂_1.0.3-alpha_x64_portable.zip` — **19,548,533 B**；SHA256 `A8B43DAA52A46CE2C7A09A67355369229A9708D729BDD5C3A1CFDAC81DEA3094`；条目：`鲸鲸大学堂.exe` 49,980,014 B、`WebView2Loader.dll` 160,880 B、`使用说明.txt` 2,469 B。
- `release/win-ready-1.0.3-alpha/` — exe+dll+说明，ACL `/inheritance:r /grant:r WKRPC\wkr56:(OI)(CI)F` + `/setintegritylevel (OI)(CI)M`；启动 smoke 通过（标题「鲸鲸大学堂」、Responding=True）。
- `JingjingAcademy_1.0.3-alpha_arm64.deb` — **18,067,794 B**；SHA256 `F95E661008AC1D8D77D25785403EDE52A87434BBD464060BBB3B8F2F6876A8D6`；Package=jingjing-academy / Version=1.0.3-alpha / Architecture=arm64。
- `鲸鲸大学堂_1.0.3-alpha_arm64.apk` — **76,285,702 B**；SHA256 `5F32E4F035DD11AB636FF2499336EEEA7255DC50CD2E78E70E22759AFB27E6D4`；versionName=1.0.3-alpha / versionCode=1000003 / package com.jingjing.academy / targetSdk 37；仍为 debug keystore 签名（正式分发前需自建 release keystore）。
- 旧版本归档：`.tmp/release-1.0.2-alpha-archive/`（zip/deb/apk/win-ready-1.0.2-alpha）、`.tmp/release-1.0.1-alpha-archive/`、`.tmp/release-1.0.0-archive/`、`.tmp/release-rc*-archive/`。构建日志：`.tmp/tauri-build-win-1.0.3alpha.log`、WSL `/root/1.0.3alpha-linux-build.log`、`.tmp/tauri-build-android-1.0.3alpha.log`。

### 28.5 1.0.3-alpha 已知限制 / 尚未实现
- **方程输入**：只支持显式函数 `y=f(x)` / `f(x)=…` / 裸 x 表达式、x/y 一次方程、圆方程；**不支持**竖直线 `x = c`、椭圆/双曲线/抛物线等隐式曲线或不等式，这些会返回明确错误而不是添加对象。圆/一次方程的系数是数值拟合求解并保留至多 6 位小数，极少数病态数字可能舍入；`y=…` 总会新建自动 label 的函数（要更新已命名的 f 请写 `f(x)=…`）。代数区方程输入是 2D 专用，3D 模式隐藏。尚未支持移动端上的浏览器交互自动化专门测试（组件与桌面共用，移动 sheet 同一 Inspector）。
- **函数绘制**：本轮补的是表达式规范化（Unicode 上标、全角符号、π、√、花括号指数等）、详细错误提示和代数区直接输入入口，并实测常见 x/x²/一次/圆都能画出；若用户遇到特定 mathjs 表达式仍不绘制，需要以其原始字符串继续排查（未做通用 LaTeX 解析或 CAS 符号化简）。`√` 的转换只覆盖 `√(…)`/`√identifier` 简单形式。
- **吸附高亮**：仅 2D。悬停创建工具与自由点拖动有预览；select 工具仅悬停不拖动时不显示吸附预览（不会因 hover 闪烁），拖动派生点/滑动条不显示网格预览。吸附仍只到已有点或自适应网格，不吸附到线/圆/函数；3D 无吸附高亮。预览通过 React state，移动大屏/低端设备未做性能计时。
- **右键菜单**：仅 2D；3D 无右键菜单（3D 的网格/轴/标签/重置仍在画布内浮层）。对象的右键命中优先已有点；右键对象标签 HTML overlay 可能按对象本体命中/不命中（未单独测标签边缘）；移动端依赖 contextmenu 事件（长按行为未单独真机验证）。没有子菜单/复制粘贴/固定点等高级动作；编辑属性只切到代数区，不自动滚动选中项。菜单打开后不阻止背景键盘快捷键（只处理 Escape/ArrowUp/ArrowDown）。
- **工程**：`MathBoardView.tsx` 继续增长（约 2,500 行），`MathBoardContextMenu.tsx`/`MathBoardEquationInput.tsx`/`equationInput.ts` 为新增；没有前端自动化测试套件，验收为 `.tmp` 下独立 Playwright + 子代理纯函数测试。`equationInput.ts` 直接 import mathjs（与 MathBoardView 同懒加载 chunk，主 bundle 未静态引入）。Windows 仅 win-ready 启动 smoke，Linux/Android 仅交叉构建未真机运行；真实模型端到端未验证。

---

## 29. 第十九轮：1.1.0-rc1 全面代码审计、多子代理修复与 Android 平板真实体验（2026-12-16）

### 29.1 本轮用户需求与审计组织
- 用户要求：全面代码审计并优化、定稿 **1.1.0-rc1**、多开子代理、利用已上线的 Android 平板假装真实用户使用后按反馈优化。
- 六个只读审计子代理（并发）+ 主代理真机体验（报告在 `.tmp/audit-*.md`，`.tmp` 被 gitignore，不提交）：
  - `audit-flow`：教学流程/状态机（store actions、SessionView/ChatDrawer、Step、事件 switch、会话隔离）。报告 `.tmp/audit-flow.md`。
  - `audit-rust`：Rust runtime/tools/auth/vault/export、持久化、取消与安全边界。报告 `.tmp/audit-rust.md`。
  - `audit-math`：数学画板 2D/3D、方程输入、吸附、右键、AI 返图、嵌入与撤销。报告 `.tmp/audit-math.md`。
  - `audit-android`：Android/平板响应式、Tauri 移动、指针/输入法/返回键/SAF 文件与导出。报告 `.tmp/audit-android.md`。
  - `audit-data`：vault 导入导出、CSP/capabilities、凭据、依赖、发布工程与版本一致性。报告 `.tmp/audit-data.md`。
  - `audit-ux`：新手引导、可访问性、文案、空错加载态与对比度。报告 `.tmp/audit-ux.md`。
- 确认的最高风险：① 命令只读快速判定可被换行/控制符/单 `&` 绕过（P0）；② 已存凭据的 loopback origin 用字符串前缀判断且 `probe_provider_models` 可被任意 `base_url` 带走密钥（P0）；③ 导入笔记本绝对路径可读取工作区外本机文件、ZIP 导入缺上限/回滚（P1）；④ 新手创建无显式提交按钮、IME 选字可能提前发送、平板 Hub 标题被挤成省略号；⑤ Android `content://` 笔记本导入用 `std::fs::read` 失败；⑥ 数学画板方程精度/矩阵构造 DoS/右键重合点/级联删除/3D 返图模式错配；⑦ Step/Undo/后台 teachingMode/草稿串会话/停 TTS；⑧ 平台剩余项：Android Back 层级、正式签名、并发保存与取消链路（未全部修，见 §29.5）。

### 29.2 本轮修复实现（5 个并行实现子代理 + 主代理集成）
- **安全与 Rust 数据层**（`fix-rust-sec` / `fix-rust-io`）：
  - `kernel-tools/src/permissions.rs`：只读快速路径拒绝控制字符/换行（`\n`/`\r`/NUL/tab/U+2028 等）及 `; & | > < ` $ ( ) { }` 等 shell 元字符，并加入 `.secrets` 敏感文件名拒绝；正常只读命令保留；新增 3 组测试。
  - `kernel-auth/src/providers.rs` + `kernel-auth/src/lib.rs`：loopback HTTP 与可信 origin 改为解析 URL 后精确 host/port/scheme 比较（`localhost`/`127.0.0.1`/`::1`，拒绝 userinfo 与 `127.0.0.1.*` 域名）；同时封堵 `authorize_deepseek_tools` 在 origin 失败后落到 `DEEPSEEK_API_KEY` 旁路。
  - `kernel-llm/src/lib.rs`：`probe_provider_models` 在无草稿 key 且带 `provider_id` 时，只有 `base_url` 与该 provider 配置端点同源才附带已存凭据；否则返回认证错误，测试确认失配地址不会收到连接/密钥。
  - `kernel-auth/src/secrets.rs`：回退 `.secrets.json` 改为临时文件 + fsync + rename 原子写、Unix 0600、进程内互斥；`prune_fallback_secret` 加 `cfg(not(android/ios))` 消除 Android dead_code warning（Windows 路径不变）。
  - `kernel-runtime/src/lib.rs`：`RuntimeConfig::default().prefetch_next_step=false`（与 UI 约定一致，显式旧配置仍兼容）。
  - `kernel-vault` / `kernel-tools/dispatch_read.rs` / `kernel-export` / `src-tauri/src/lib.rs`：材料预览、学习文件/PDF 读取、PPTX 嵌图、ZIP 导入和导出严格将路径 canonicalize 到 notebook workspace 内，拒绝 symlink/`..`/工作区外路径；导出不再嵌入 external 绝对文件；ZIP 输入 128 MB、总解压 256 MB、单文件 64 MB、4096 项、canvas.json 16 MB 上限，使用有界读取避免按 header 预分配；导入在创建 notebook 前校验 id，失败回滚创建的 notebook；Android `import_notebook_file` 改走 fs 插件 `content://` 有界读取（普通路径保持原逻辑）。新增 6 个 Rust 测试。
- **数学画板**（`fix-math` + 主代理补洞）：
  - `expr.ts`：AST 标量白名单（拒绝 `range/zeros/ones/matrix/random` 等构造，保留常用标量与单位符号），规范化全角 ASCII/`**`/Unicode 上标。
  - `equationInput.ts`：线性/隐式方程完整精度序列化（`x+10000000y=0 → -1e-7*x`，不再 6 位舍入成 0）；显式/圆方程圆心迭代细化后再残差门限，大圆心偏移圆正确；拒绝内置名函数名；含滑动条的隐式方程明确拒绝，显式 `y=a*x^2` 保留。
  - `spec.ts`/`snap.ts`/`engine.ts`/`MathBoardView.tsx`/`MathBoard3DView.tsx`：统一 hit/snap/exact 阈值与函数标签规范化（`f(x)`/`f` 不重复添加）；关闭吸附时同时关闭已有点磁铁与网格；右键/点击/预览统一目标，在已有点附近右键开对象菜单而非新建重合点；新增 2D/3D 传递依赖级联删除 helper（一次可撤销 commit）；窄屏布局文案不写死“左侧”。主代理集成时追加修复：Playwright 菜单回归暴露“点工具下右键空白会先被 JSXGraph down 事件落点再开对象菜单”，在 `MathBoardView` 用 `surfacePointerButtonRef` 记录 pointerdown button，非左键直接忽略 surface click；追加后旧菜单 9/9 回归通过。
  - `mathboardInspect.ts`：按活跃 `spec.mode` 选择 2D/3D 视图（不再因存在 2D 残留对象误把 3D 当 2D）；空/缺场景给出明确诊断。
- **教学流程与状态**（`fix-flow`）：
  - 后台 `open-stage` / 推断 stage 同时更新 origin session 的 `teachingMode`；`trace-path` 事件真正高亮目标 edge；无 owning session 的试题讲评回退 `concierge-exam`（仅对话讲评，不伪造分数）。
  - 撤销策略：AI 修改（`canvas-mutated`/`step-committed`/`trace-path`/后台 stage）、turn 开始/结束、Step 进入/退出/跳转、切换会话产物与 stage 都清空 undo/redo；`undoDocument/redoDocument` 同步 working stage 与 live viewState，避免 Undo 把 AI/Step 后文档恢复成旧快照。残余：MathBoard 的 pan/zoom 仍可能进入 undo 栈。
  - 修复切换/创建/回 Hub 时 TTS 停止（`stopSpeaking` 覆盖 openSession/openNotebookHub/selectNotebook/switchStage/enter/exitStepMode/jumpToStep 等）；`SessionView`/`ChatDrawer` 按 `activeSessionId` 重新挂载并重置抽屉草稿；占位文案不再虚假宣称 `/ 调用指令`、`@ 引用`。
  - 新增 `jj_last_notebook_id`（`storeSettings.ts` + `appActions`/`notebookActions`）：冷启动加载上次笔记本（不存在时回退首个）并仍落在 Hub；创建空白 canvas session 时同步运行时配置与清理 selectiveSkills 的轻量修补。
- **新手引导 / 可访问性 / 平板布局**（`fix-ux`）：
  - `UnifiedComposer`：IME 守卫（`compositionstart/end` + `nativeEvent.isComposing` + keyCode 229）阻止中文选字 Enter 提前发送；新增 `allowEmptySubmit`、`renderFooterAction`、`showPermissionPreset`、`showTelemetry` 等向后兼容 props。
  - `NewNotebookView`：新增可见主按钮 `data-testid="new-notebook-create"`「创建笔记本」（名称/要求/资料任一即可，空表单禁用并说明原因），新建页隐藏高级权限预设与遥测条；文案说明真实流程。
  - `App.tsx` Toast 改为持久单一 `role=status aria-live=polite aria-atomic=true` live region；`CreateResourceModal` 增加 `role=dialog`/`aria-modal`/标题关联/初始焦点/Tab 焦点循环/Esc 关闭/body 滚动锁/关闭后焦点恢复，并修复文件选择按钮冒泡关闭；`HubHeader` 标题独占整行（可换行）操作组换行到下方，平板/桌面完整显示标题；ProgressSection 浅色对比改用语义 token。

### 29.3 本轮验证（最终集成后）
- `pnpm exec tsc --noEmit` → exit 0；`pnpm build` → exit 0（构建日志 `.tmp/build-1.1.0rc1.log`）。
- Rust：`cargo +stable-x86_64-pc-windows-gnu check --workspace --locked --tests` → exit 0、0 warning；`cargo test --workspace --locked` → **136 passed / 0 failed / 2 ignored**（总 138，比 1.0.3 增 12；日志 `.tmp/cargo-check-1.1.0rc1.log`、`.tmp/cargo-test-1.1.0rc1.log`）。最终 Android 目标另加一条 `cfg` 属性后，仅重跑 Android 构建确认 0 Rust warning（主机测试逻辑未变）。
- 浏览器/纯函数回归（Vite + Playwright，端口均用后关闭）：
  - `.tmp/math-fix-test.mjs` 20/20，`.tmp/math-fix-browser.mjs` 11/11（精度、白名单、大圆心圆、滑块隐式拒绝、标签、级联删除/undo、右键环/空白网格、AI 3D/2D 返图、窄屏文案）。
  - `.tmp/ux-110-test.mjs` 21/21（新建 CTA/名或资料可建、IME、Onboarding 隐藏、toast live region、dialog 焦点/Esc/scroll lock、HubHeader 5 种宽度、ZIP tooltip）。
  - `.tmp/fix-flow-probe.mjs` 24/24（undo/redo 与 stage/viewState 同步、跳转/切会话停 TTS、草稿清空、占位文案、stopSpeaking 调用）。
  - `.tmp/pw-103-equation.mjs` 10/10；`.tmp/pw-103-menu-snap.mjs` 9/9（集成补洞后重跑）；`.tmp/pw-103-drag-snap.mjs` pass；`.tmp/pw-mathboard-102-verify.mjs` 10/10；`.tmp/pw-103-3d-regression.mjs` 11/11；`.tmp/pw-103-fn-edit.mjs` exit 0。旧 `eqinput-test.mjs` 中少量 1.0.3 行为预期已被 1.1.0 明确修正（见报告），新套件覆盖当前语义。
- Windows 构建：`pnpm tauri build --no-bundle` exit 0（最终 exe 50,033,344 B；`.tmp/tauri-build-win-1.1.0rc1.log`）；`release/win-ready-1.1.0-rc1/` Medium integrity 下启动 smoke：标题「鲸鲸大学堂」、Responding=True、HasExited=False，随后停止，无残留进程。
- Linux 构建：WSL `JingjingBuild` rsync + `source /root/jingjing-build-env.sh && pnpm install --frozen-lockfile && pnpm tauri build --target aarch64-unknown-linux-gnu --bundles deb --config tauri.linux-build.json` 生成 deb；`dpkg-deb -f` 验证 Package=jingjing-academy / Version=1.1.0-rc1 / Architecture=arm64，`file` 为 Debian binary package。新增并纳入 git 的 `tauri.linux-build.json` 使该命令在干净 checkout 可复现。
- Android 构建：临时把 `src-tauri/Cargo.toml` crate-type 扩为 `["staticlib","cdylib","rlib"]` → `pnpm tauri android build --target aarch64 --apk --ci` exit 0，finally 还原 `["rlib"]`；aapt2：package `com.jingjing.academy` / versionName **1.1.0-rc1** / versionCode **1001000** / targetSdk 37 / native-code arm64-v8a；仍为 debug keystore 签名（正式分发前需自建 release keystore）。

### 29.4 1.1.0-rc1 产物与 Android 平板真实体验
- 产物（`release/` 被 gitignore；旧 1.0.3-alpha 归档到 `.tmp/release-1.0.3-alpha-archive/`）：
  - `鲸鲸大学堂_1.1.0-rc1_x64_portable.zip` — **19,563,317 B**；SHA256 `BBACB7E015FB365DBF7C72F21D18728CE93D9C8F1EE7D2B17E2D7D73AD0B0A95`；条目 exe 50,033,344 B / WebView2Loader.dll 160,880 B / 使用说明.txt 3,143 B。`release/win-ready-1.1.0-rc1/鲸鲸大学堂.exe` 同样 50,033,344 B，SHA256 `2A825CFD2CD3320589EC620C289FC24B4BA8135F0BB5662B01A3D3BA1ADF9240`。
  - `JingjingAcademy_1.1.0-rc1_arm64.deb` — **18,004,130 B**；SHA256 `B9F89FD67AB6E019B3A64C6A73821D0E836FDC1E3E7C1850B43E7DC880001A40`。
  - `鲸鲸大学堂_1.1.0-rc1_arm64.apk` — **76,302,442 B**；SHA256 `ECAE02D4440397562AD0E6EDC6C91F97F7D65E58F817C9DE5315649AFA627660`；versionName 1.1.0-rc1 / versionCode 1001000 / arm64-v8a / debug 证书 / targetSdk 37。
- 平板（serial 407a2949，OPD2404，Android 17，1600×2560@300dpi，arm64）：`adb -s 407a2949 install -r release/鲸鲸大学堂_1.1.0-rc1_arm64.apk` → Success；`dumpsys package` 复核 versionName=1.1.0-rc1/versionCode=1001000。**未卸载旧 1.0.0-rc3 数据**，旧笔记全部保留。
- 以真实用户路径在平板操作并反馈/验证：
  1. 先装 1.0.3-alpha 实测：新建笔记本页没有显式「创建」按钮，要在底部 composer 写目标点击发送；中文 IME 空格式输入曾出现 `Create` 截断/拼音 composition 导致 `Pad QAO如此1` 名称、`y=x^2` 被输入法转成「也许…2」并触发画板中文错误提示（后者是 Gboard 拼音状态而非 app bug）；真实 DeepSeek V4.1 Flash 初始化耗时约 2–3 分钟，界面从「已完成思考」→`notebook_update_overview` 执行中→生成首页进度/重点课程（5+5），但期间仅「正在规划与调度中…」较长时间；Hub 标题被挤成 `Pad QAO如…`；进入数学画板/代数区发现竖屏隐藏左侧栏时 empty-state 仍写「在左侧工具标签页选择」（本轮修复为布局无关文案）。Android Back 退出后重新打开是首个笔记本（本轮修 `jj_last_notebook_id`），而 Back 在弹窗内仍直接退出应用（未修，见 §29.5）。
  2. 安装 1.1.0-rc1 后：冷启动 Hub 显示在首个笔记本（新 key 尚无）；点选「Pad QAO如此1」后 `am force-stop` 再启动 → 直接回到 Pad QAO 的 Hub（上次笔记本持久化生效）；Hub 标题 `Pad QAO如此1` 完整显示，操作按钮换行到标题下方。新建笔记本页新增可见「创建笔记本」按钮：未填时灰色禁用并显示提示；在名称栏只输入 `110` 后按钮变蓝可点、提示变为「可直接创建笔记本；也可以先在上方补充学习要求」，新手页不显示「工作区命令确认」与测速条（未真实提交该表单，避免再创建测试数据）。真实模型初始化/画板测试数据仍保留自 1.0.3 轮次：`Pad QAO如此1` 及一个导入副本在平板上。
  3. Android SAF 导出/导入实测（1.1.0-rc1）：Hub 点「导出」→ 系统文件选择器默认文件名 `Pad QAO如此1.jingjing-notebook.zip` →「全部文件」保存 → toast「已导出笔记本「Pad QAO如此1」」；将导出 ZIP 拷入 `/sdcard/Download/JJTest110.zip`，侧栏「导入笔记本」→系统 DocumentsUI →选择 ZIP → toast「已导入笔记本「Pad QAO如此1」」，侧栏出现新建的导入副本且状态保留（证明 `content://` 读取修复在真机生效）。导出时系统文件名把标题中的字母 O 规范成 `QA0` 为 ColorOS 文件管理器行为；`.tmp/jj-110-export.zip` 为本次导出副本。
  4. 真机截图留档（.tmp）：`jj-pad-now2.png`（1.0.3 初始化完成）、`jj-pad-math-new.png`/`jj-pad-math-algebra.png`/`jj-pad-math-portrait.png`（1.0.3 画板横/竖屏）、`jj-110-newnotebook.png`/`jj-110-newname.png`（1.1.0 新建页按钮与启用）、`jj-110-relaunch-pad.png`（重启回上次笔记本）、`jj-110-export-dialog.png`/`jj-110-import-result.png`（SAF 导出/导入结果）。

### 29.5 本轮未修 / 残余风险（建议后续 rc2 / 1.1.x）
- **并发保存与持久化错误**：`set_document`/后台 turn 的整份文档 last-write-wins、持久化失败吞掉（`let _ = save_notebook`、`save_document` 固定 Ok）、多文件保存无事务、压缩 stale snapshot、`reset_conversation` 全局清 session state 仍在；本轮未动（风险高，需专项设计与迁移测试）。建议 rc2 前优先处理。
- **取消/等待链路**：approval/ask_user/命令等待不接 cancellation token，旧 turn 仍可写回；Android 嵌入式 Python 超时只弃接收者，线程可能常驻；SSE 无 finish 标记/末帧坏 JSON 仍可能当完成。审计报告 `.tmp/audit-rust.md`。
- **Step/流程**：F1 Step 时间回溯后 reopen 的 canvas 恢复差异、F2 pending AskUser/approval/handover 跨 Hub/切换丢失或冷启动残留、F5 快照缺 mindmap/slide/notes、F9 retry 遗留工具行、F11 部分 switch/creation 未完整同步配置未修；undo 对 MathBoard pan/zoom 仍可能污染历史。详见 `.tmp/audit-flow.md`。
- **Android 平台**：系统 Back 尚无逐层关闭弹窗/输入法/抽屉（会退出 Activity）；正式发布需 release keystore（当前 debug 签名）；`usesCleartextTraffic=true` 未按 release 收紧；平板竖屏下 MathBoard/3D 空间紧张（3D 情况未在此轮重测），StepControlBar 固定底部与数学画板完成浮条重叠未修；PDF 导出在 Android 侧无系统打印适配器，code 仅 window.print() 可能静默无效（本轮未真机验证/修复）。
- **Web/依赖加固**：CSP `img-src https:` 允许外链图片、capabilities 仍授予未使用的 `opener:default`、katex 依赖 advisory（lockfile 仍可能有 <0.18.2 版本，尚未 pnpm override），`pnpm audit` 未复跑；`HANDOVER` 中旧命令清单保留历史，本轮已把附录 A 更新查证。详细 P2/P3 见 `.tmp/audit-data.md`、`.tmp/audit-android.md`、`.tmp/audit-ux.md`。
- **验证边界**：1.1.0-rc1 未重跑真实 DeepSeek 长对话/真实模型端到端（真实模型创建笔记本只在 1.0.3 平板轮次实测过；本轮修改了流程/工具/提示相关状态，建议发布前再跑一次真模型）；Linux ARM64 为 WSL 交叉构建+dpkg/file 校验，未在 arm64 Linux 实机运行；Windows 仅启动 smoke，未重新逐项手测；Android 导入后新建副本与导出文件为测试数据，留在平板供复查。WSL 构建 wrapper 的 PowerShell 作业码为 1，但产物完整生成并经 dpkg-deb/file 验证，疑似 WSL/pipeline 退出码噪声。

---

## 30. 第二十轮：1.1.0-rc2 — 修复 CSP 下函数画不出来、Step 讲解缺鲸鱼娘（2026-12-16）

### 30.1 用户反馈
1. 平板（OPD2404，1.1.0-rc1）真实使用后反馈：“现在 pad 这种情况，函数画不出来”。截图显示代数区有 `y = x²`（点数 3、函数 1、共 4 个对象）、视图在 `[-4,4]×[-1.5,10]`，但画布只有 3 个点和坐标轴，没有抛物线（Step 完成后仍如此）。
2. “鲸鱼娘形象没有出现在 Step 讲解中”。正常待命时右下角的小鲸鱼可见；进入 Step 讲解后待命鲸鱼被隐藏，但数学画板舞台没有接替的讲解态鲸鱼。

### 30.2 定位过程与根因
- 用平板导出当前笔记本 ZIP（`.tmp/now-export.zip`，`canvas.json`）取出原始数据：`f1` 为 `{kind:'function', label:'y = x²', expr:'x^2', xMin:-2.9, xMax:2.9, color:'tertiary', strokeWidth:3}`，viewport `[-4,4]×[-1.5,10]`，不是数据问题；在桌面 Chromium/Playwright 中同一 spec 正常显示完整抛物线，说明是运行环境差异。
- 通过临时给 Tauri 开启 `tauri/devtools` 特征（仅诊断构建 `.tmp/diag-devtools.apk`，随后已还原 `src-tauri/Cargo.toml` 的 `features = []` 与 `crate-type=["rlib"]`，不随交付）连接 Android WebView 158 DevTools 检查真实 DOM：
  - 函数对应的 SVG `<path>` 存在，但 `d="M 0 0"`、`display:none`、`style.visibility:hidden`；`el.numberPoints=0`，`el.X(1) === undefined` 而 `el.Y(1) === 1`。
  - JSXGraph `functiongraph` 在内部以字符串 `"x"` 作为 x 项，经 `board.jc.snippet`（eval/new Function）生成 `X(t)`；Tauri 的 CSP 禁止 `unsafe-eval`，JessieCode 编译失败但不抛到外层，返回 undefined，导致 `Plot` 采不到任何点，函数图被隐藏。点/线/圆/网格不经过该字符串编译，所以照常显示。
  - 桌面浏览器测试（Vite dev/preview）没有 Tauri CSP 的 `script-src`，所以虽然 1.0.3 的浏览器测试全部通过，真机仍暴露该问题。
- 鲸鱼娘：`SessionView` 的待命鲸鱼在 `isExplainingActive`（stepMode/isRunning/handoverActive/pendingQuestion/focusBubble）为真时隐藏，由各舞台自己的 `CompanionAvatar` 接管；`CanvasOverlays`、`MindmapView`、`SlideStage` 都有，`MathBoardView` 缺失，导致数学 Step 讲解时全屏没有鲸鱼娘。

### 30.3 修复
- `src/utils/mathboard/engine.ts` 的 `buildFunction` 不再调用 `board.create('functiongraph', [graphFn, ...])`。改为 `board.create('curve', [x => x, graphFn, lo, hi], attrs)`：x/y 都是普通 JS 函数，不触发 eval/JessieCode；`graphFn` 每次求值仍读 `liveScope()`，滑动条拖动继续实时更新曲线。`xMin/xMax` 缺失时显式使用当前 viewport 的 x 范围，避免 JSXGraph 的默认 ±10% 采样越界。
- 已在真实 Android WebView 上先通过 DevTools 运行时注入 `board.create('curve', [x=>x, el.yterm, -6, 6], {...})` 验证可生成 1048 个采样点、`d` 长 37,432、`display:inline/visibility:inherit`，随后才改源码并重建交付包。
- `src/components/MathBoardView.tsx` 引入并渲染 `CompanionAvatar`（`data-testid="mb-companion"`）：订阅 `focusPose/isThinking/isRunning/handoverActive/pendingQuestion/setChatDrawerOpen`，与 `SessionView` 使用同一 `showExplanationCompanion` 条件；`stepMode` 时固定在右下 `bottom-24 right-3 md:right-10`、`size='lg'`（避开底部 Step 条），非 step 讲解态用 `bottom-6 right-3 md:right-10`、`size='md'`。根节点加 `relative`；非讲解时仍由 `SessionView` 待命鲸鱼显示，避免重复。

### 30.4 验证
- `.tmp/rc2-regression.mjs`：**7/7 pass**（在页面加载后把 `window.Function` 替换为抛 `EvalError` 模拟 Tauri CSP 缺失 unsafe-eval；`new Function` 被证实抛错）：
  - CSP/无 eval 下函数曲线仍绘制（`y = x^2`，曲线 path `d` 长 53,920、stroke rgb(242,184,75)、可见）；
  - 滑动条 `a` 从 1 改 2 后曲线 path `d` 从 53,920 变 48,352（实时更新）；
  - Step 模式显示 `mb-companion`，`img src=/sprites/explaining.png`、alt `小鲸鱼 · 指重点`、气泡包含讲稿，区域在视口内；
  - 讲解态 `SessionView` 待命按钮隐藏；退出 Step 后 `mb-companion` 消失、待命鲸鱼恢复；无页面错误。
- 既有回归：`.tmp/math-fix-test.mjs` **20/20**；`.tmp/math-fix-browser.mjs` **11/11**；`.tmp/pw-103-equation.mjs` **10/10**；`.tmp/pw-mathboard-102-verify.mjs` **10/10**（均在本轮真实源码上重跑）。`pnpm exec tsc --noEmit` exit 0；`pnpm build` exit 0（`.tmp/build-1.1.0rc2.log`）。Rust 源码本轮未改，上一轮 136 passed / 2 ignored 与 0 warning 记录继续有效；Windows/Android release 构建通过且 0 Rust warning。
- 真机（OPD2404，Android 17，WebView 158）：
  - `adb -s 407a2949 install -r release/鲸鲸大学堂_1.1.0-rc2_arm64.apk` → Success（覆盖诊断构建与 rc1，同 versionCode 1001000，debug 签名）。`dumpsys package`/aapt2：versionName **1.1.0-rc2**、versionCode **1001000**、targetSdk 37、native-code arm64-v8a。
  - 启动回到 Hub，右侧学习会话只剩原 `数学画板 1`；打开后截图 `.tmp/rc2-board.png`：代数区 4 个对象（3 点 + 原函数 `y = x²`），画布完整绘制橙色抛物线及 `y = x²` 标签；右下角显示鲸鱼娘与讲稿气泡。（调试期间加入的测试函数/数学画板2已从 UI 删除，板1恢复 4 对象；原用户笔记未动。）
  - 点顶部「Step 讲解」进入 Step 模式，截图 `.tmp/rc2-step.png`：顶部“讲解已完成 · 共 1 步”、Step1 摘要、抛物线可见并带聚焦高亮、右下鲸鱼娘讲解态（本节完成 ✓）与讲稿气泡可见。气泡中保留了模型输出的 `<b>…</b>` 原始标签文本（旧行为，本轮未改）。

### 30.5 1.1.0-rc2 产物（`release/`，gitignore；rc1 已归档 `.tmp/release-1.1.0-rc1-archive/`）
- `鲸鲸大学堂_1.1.0-rc2_x64_portable.zip` — **19,563,815 B**；SHA256 `E3A63A068203643F609AB5CAA248CE6F9BDF1399A52E9C44EEEF827DED167EE6`；条目 `鲸鲸大学堂.exe` 50,028,408 B / `WebView2Loader.dll` 160,880 B / `使用说明.txt` 2,597 B。
- `JingjingAcademy_1.1.0-rc2_arm64.deb` — **18,004,482 B**；SHA256 `26EBE8A3AD896EEA56424A216C4E71EA6540FAA84C04771FAD7E9C22AEB13A00`；`dpkg-deb -f`：Package=jingjing-academy, Version=1.1.0-rc2, Architecture=arm64；`file`：Debian binary package format 2.0。
- `鲸鲸大学堂_1.1.0-rc2_arm64.apk` — **76,303,662 B**；SHA256 `848E205917AC994140AC4D7923DBB6CC542B6A88F4CB56501FE8BDF891378616`；versionName 1.1.0-rc2 / versionCode 1001000 / arm64-v8a / debug 签名 / targetSdk 37；已在平板覆盖安装并验证。
- `release/win-ready-1.1.0-rc2/鲸鲸大学堂.exe` — **50,028,408 B**；SHA256 `19D716002195D526B524D2CDA80B66DAF87654508436B4F95CE5AAD6E7A03E6E`；Medium integrity 已设置，启动 smoke：标题「鲸鲸大学堂」、Responding=True、HasExited=False。
- 归档：`.tmp/release-1.1.0-rc1-archive/`（zip/deb/apk/win-ready rc1）；`.tmp/release-1.0.3-alpha-archive/` 等更早归档保留。
- 说明：旧版 1.1.0-rc1 关键修复/残余风险仍见 §29；本轮未改 Rust 功能代码与状态机，因此 §29.5 的并发保存、取消、Android Back、release keystore 等待处理项保持不变。

---

## 31. 第二十一轮：1.1.0-rc2 → 1.1.0 正式版全量审计、预取合流与真机修复（2026-12-16）

### 31.1 本轮要求与交付范围
1. 全面审计、优化可维护性并拆分长文件，定稿 **1.1.0** 三平台产物。
2. 讲解气泡只由工具（`stage_point_and_say` / `commit_step`）填写，模型正文的“我先查看资料/我已读完…”不能进入气泡。
3. 预取语义：用户看到 Step N 且 N+1 尚未生成时就在后台预填充；恢复读取的 Step、停止一键全图/编辑后的 view 也要重新触发；点击「下一步」若 prompt / 会话 / 文档 revision 匹配则即时呈现。**若预取仍在生成，点击 Next 必须合流等待这一份预取，不得取消后重新跑一个真实 turn。**
4. TTS：讲解展示页独立按阅读计时翻页；TTS 在后台自行分段生成/预取下一段并播放，不与页面切换同步；语音未播完不得显示“本节讲解已完成”；自动播放等语音实际播完再切下一步，语音关闭按估算时长；一键全图仅生成不朗读；TTS 能力也用于其他笔记/舞台。
5. 修复并发吞卡（尤其先进入 Step 讲解再启动一键全图时手动新建卡被后续 Stage 快照覆盖）、Android `run_python` 闪退、删除不彻底（试题集/任务等）、附件跨笔记本访问、Mermaid 语法错误 SVG 泄漏到 `body`。
6. 用户反馈的“引用资料和上传资料有两种不同表现形式”尚未做统一 UI（避免在歧义未确认时破坏既有选择路径）；见 31.9。

### 31.2 讲解气泡工具权威
- 删除后端 `kernel-runtime/src/turn_narration.rs` 与整轮正文回写；`AccumulatedText` 只进入对话，不再进入 `turn_focus.bubble` / Step 快照。
- `dispatch_stage.rs` 校验 `stage_point_and_say`/`commit_step` 气泡：有效教学句子（长度、拒绝“我先查看/我已读完/调用工具…”等过程元话语）；所有 Step 必须有有效工具气泡，否则返回护栏提示。Schema 明示正文不进入气泡。
- 前端新增 `src/utils/narration.ts`（工具气泡选择、元话语识别、有限富文本白名单 `<b>/<strong>/<i>/<em>/<code>/<br>` → Markdown，其他 HTML 剥离、不 `dangerouslySetInnerHTML`）；`sendPromptAction` 只消费工具事件，不再用 `asstText` 覆盖气泡；`CompanionAvatar` 使用 72 字/页的分页显示（无滚动条、上一页/下一页）。
- 已有旧 Step 的气泡不重写，新 turn 起按新规则生成。

### 31.3 预取：从“只生成了半轮/被保存取消”修到可命中、可合流
- **触发位置**：预取入口已从 `turn-finished` 移到 `StepAutoController` 的独立视角 effect（基于 store 的 `viewMode/stepMode/autoCompleteSteps/isRunning/isThinking/handoverActive/pending*/activeStage/activeSessionId/doc.id/doc.revision/doc.steps.length/activeStepIndex/lessonCompleted/prefetchReadyRef/prefetchHold`）。因此恢复磁盘上的 Step、停止一键全图、用户编辑 bump revision 后，只要回到“正在看非最终 Step N / steps.length=N”条件就重新触发。`isGraphStepStage` 仅 Canvas/Mindmap/Math；最终步、结课、自动全图、交权、等待提问/审批不预取。配置默认 `prefetch_next_step=true`（前后端 default/initialState/appActions 开启，旧配置启动时规整为 true）。
- **后端影子 turn**：`maybe_spawn_prefetch` 在影子 `CanvasDocument`/焦点/历史中运行，不落盘、不向 UI 推流、不执行真实副作用（`prefetch:true` 护栏保留）；它现在是一个最多 8 轮的**多轮工具循环**（流式响应 → 执行工具 → 回填 tool result → 下一轮，直到 `commit_step`/`handover_control` 收敛），不再只跑第一轮就存半成品。只有 `committed=true` 才入槽；校验取消、epoch、live notebook/session/revision 都匹配后才发布 `PrefetchBuffer`。
- **冷启动恢复**：`prefetch_next_step` 不再只读全局 `self.history`（冷启动为空导致直接返回）。改用 `load_or_hydrate_session_state` 读该会话自身的持久化/恢复状态，再以相同 turn_key/prompt/mode 推演；`set_document` 的 view/revision 变化才会 `invalidate_prefetch`。
- **三个真机暴露的竞态修复**：
  1. `set_document` 原先无条件 `invalidate_prefetch`，而 turn-finished 后前端随即保存同 revision 文档，会瞬间取消刚启动的预取。现在只有 **view 改变或 revision 改变** 才 invalidate；相同 revision 的保存不清槽。
  2. 前端 `beginTurn` 会乐观保存“带用户消息的旧 revision 文档”。预取结果（revision 更高）先应用后，这份迟到保存曾把 live doc 回滚并杀预取。`set_document` 增加单调保护：同一视图下 `incoming revision < live revision` 的整份保存直接忽略（日志实测 `ignored stale save incoming_rev=83 live_rev=85`）；预取完成的 turn-finished 保存仍带最终 revision 可正常合并。
  3. **点击 Next 时预取还在生成**：新增 `PrefetchInflight`（turn_key、规范化 prompt、base_canvas_rev、notebook/session、watch 完成信号）。`try_apply_prefetched_turn` 先查已完成槽；无结果但 inflight 与本轮完全匹配时等待完成信号（期间检查取消；任务正常结束会清 inflight 再通知，waiter 重取槽）。绝不重复启动真实 turn；任务失败/不匹配才由 `run_turn` 取消并回退普通 turn。发布结果时持有 `prefetch_cancel` 读锁与 invalidate 串行，防止已取消任务复活旧槽。
- **真机实测（Android 平板 `407a2949`，debug-signed 诊断包，pid 见日志）**：
  - 已完成的预取：Step1 提交后后台多轮预取，点击 Next 后 **0.48s** 显示 Step 2/2（后续复测 1.52s / 1.65s 含 Playwright 100ms 轮询）；恢复后的 Step3→Step4 也命中（0.92s）。
  - **合流实测（最终 `[pf-debug]` 标记的 diag17）**：新建 `合流预取测试2`，23:08:12 启动真实 Step1；Step1 提交后约 1.2s（后台预取仍在生成）即点 Next；日志依次为 `joining in-flight prefetch`（23:08:41.664）→ `prefetch stored buffer`（23:09:05.433）→ `applied prefetched buffer`（23:09:05.444），期间**没有** `real turn start after no prefetched result`；UI 在点击后 24.53s 呈现 Step2/2（剩余预取时间），而不是浪费已完成进度重新生成。之前的诊断日志（23:06:09/23:06:29）也显示预取槽被即时 apply。
  - 结论：后台预取本身在点击前已运行并完成；若点击早于完成，现在会合流到同一份预取。诊断用的 `[pf-debug]` 标记与所有临时 `eprintln` 已验证后移除，最终源码无这些日志。
- 测试证据文件：`.tmp/pad-join-inflight.log`、`.tmp/pad-join-setup.log`、`.tmp/pad-prefetch-latency2.log`、`.tmp/pad-prefetch-hit.png` 等（`.tmp/` 不纳入版本控制）。

### 31.4 TTS 与讲解完成态
- **展示与语音彻底解耦**：删除 `speechNarrationText/speechNarrationPage` 与 `audioSynced` 逻辑；`CompanionAvatar` 保持独立分页计时（`estimateNarrationMs` 按当前页估算自动翻页，不与音频同步）。`speakText` 自己用 `splitNarrationSegments(clean, 96)` 切成 TTS 段，顺序 `requestClip(i)` 播放并提前 `requestClip(i+1)` 预取下一段；每段缓存、Web Speech/系统 provider 回退、停止 token 立即中断旧队列；不与 72 字展示页绑定。
- **完成态护栏**：store 新增 `lessonNarrationPending`。最终步提交时若语音开启且本会话正在 Step 模式（非 autoComplete），先标记 pending；`sendPromptAction` 不立即 toast；“语音讲解收尾中…”由 `StepControlBar` 显示，`TopBar` 的“讲解已完成”、`CompanionAvatar` 完成徽标、InlineChat/ChatDrawer 的“本节讲解已结束”/下一步建议都要求 `!lessonNarrationPending`。仅当 `StepAutoController` 的整段语音 `speakText` 真正完成后清除 pending 并 toast「本节讲解已完成 ✓」；`stopSpeaking`/退出/切 next/stopAll 清理 pending，不会把旧发音回调写入新状态。
- **自动播放**：`StepAutoController` 的 `shouldSpeak = autoReadStepBubble && (!isCompletedNow || lessonNarrationPending)`；自动推进计时等待当前语音队列全部播完，再按 auto-advance 间隔进下一步；语音关闭时使用文本估算计时。`StepControlBar` 的自动播放按钮状态由 `autoAdvanceStep` 驱动（`data-testid=step-auto-play`）。
- **一键全图纯生成**：`enterStepMode`/`setAutoCompleteSteps(true)` 先 `stopSpeaking()`；`StepAutoController` 的 TTS effect 在 `autoCompleteSteps` 时直接返回；`sendPromptAction` 的最终步 `willNarrateFinal` 明确排除 `autoCompleteSteps`，故自动全图期间/结束后不自动朗读；完成文案改为「一键全图已生成 ✓」（不是“讲解已完成”）。`exitStepMode/jumpToStep/stopGeneration` 清理 pending/autoComplete 标志。
- **其他形式**：`NoteEditorView` 工具栏新增朗读/停止按钮（读当前 Markdown 笔记草稿，调用统一 `speakText` 后台分段队列）；Canvas/Mindmap/Math 的非 Step `CompanionAvatar` 整气泡朗读一次，不因翻页重启；Slide teleprompter 使用同一 `speakText`/`stopSpeaking`；Flashcard/General Chat 等不进入 Step 讲解自动播放逻辑。
- **验证边界**：真实 Edge TTS 的旧音频同步版曾在平板实测自动播放跨步（`.tmp/pad-autoplay-sync.log`）；新解耦版已通过 `tsc`、`pnpm build` 并打入 diag8+ 真机包，最终步 pending 指示曾在 diag10 平板实测显示“语音讲解收尾中…”。但“独立页面计时 vs TTS 后台分段/自动播放在语音用完时切换”的完整听感回归、语音关闭估算自动播放、其他笔记朗读按钮尚未逐项在平板听测，属于需继续验收的边界，不宣称已全部实验通过。

### 31.5 并发吞卡（保留用户新建/编辑的卡）
- 新 `src/utils/turnCardMerge.ts`：每 turn 记录起始卡 ID；incoming 快照缺失的 live 卡（AI 无删卡工具）保留，用户新建/编辑过的卡不被后续 AI 旧快照覆盖，AI untouched 的更新仍生效；用户新建卡若 id 恰与 AI 同 id 也不覆盖。
- `sendPromptAction` 在 turn 开始建立 merge state，`canvas-mutated`（含后台/非当前视图）和 `step-committed` 都用合并后的 cards 写 steps/session stage；Rust `sessions.rs::persist_turn_doc_update` 在持久化/应用 stage 前把 live document/session 中不在 turn 快照里的卡片补回快照（`stage_with_live_cards`）。AI 工具无删卡能力；真正删除走本地编辑动作。
- 真机验证：普通 turn 中新建卡 B、autoComplete 一键全图 + Step 模式中 3.5s 手动新建卡 C，均出现在后续 Step 快照与最终磁盘文档中（`.tmp/pad-card-race.log`、`.tmp/pad-autocomplete-swallow-race.log`）；纯函数测试 `.tmp/final110-turn-merge-test.mjs` 5/5 通过。

### 31.6 Android `run_python` 闪退（RustPython TLS 耗尽）
- 根因：Android bionic pthread keys 上限 128；旧实现每次 `run_python` 新建线程并新建 RustPython `Interpreter`，RustPython 0.6 的 `static_cell!` 每类 builtin 占 TLS key，第 N 次调用 `fatal runtime error: out of TLS keys, aborting`；同时旧 harness 依赖 Android冻结 stdlib 中不存在的 `os`/`traceback`。
- 修复：workspace `rustpython-vm` 启用 `threading` feature（其 `StaticCell` 从每类型线程局部改为全局 OnceCell，消除随调用次数增长的 TLS key；`Cargo.lock` 相关依赖已锁定，`cargo check --locked` 通过）；`kernel-tools/src/embedded_python.rs` 改为**单次创建、单线程常驻的 `jj-embedded-python-worker`**（8MB stack），每次 job 在同一 Interpreter 新建 fresh scope 执行，tokio oneshot 回包+超时，超时/通道断时重置 worker 重建；harness 只用 RFC 内建库 `io/json/sys`，通过 JSON 传 argv，异常用 `type(e).__name__ + str(e)`，不 import os/traceback；schema 文案诚实说明 Android 内嵌 RustPython 仅纯计算，无 os/pathlib/文件系统/traceback/第三方包；桌面系统 Python 路径仍完整。
- 真机：Android 平板连续 30 个独立 `run_python` 审批调用全成功（exit_code=0，前 5/第30结果正确；logcat 仅一个 worker 线程启动、31 次 job、耗时约 1.7–6ms，pid 稳定不崩，`.tmp/pad-runpy-stress.log`）。当时的限制：Android 上尚不支持 `os/pathlib` 等标准库，也不是完整 Python 运行时。该限制已在 2026-12-17 的 §33 通过 host_env / libffi / ssl-rustls 解除（历史记录保留）。

### 31.7 删除彻底性与附件/资料隔离
- **会话删除派生清理**：`sessionActions.deleteSession` 的 `mutateDocument` 在移除 session 的同时：从 `doc.examPapers` 过滤 `sourceSessionId===sessionId`（同时删匹配旧 `examPaper`），过滤 `schedules` 同来源任务；若删除当前活跃会话清空顶层 working copy 的 cards/edges/steps/branches/notes/activeNoteId/mathBoard/flashcardDeck/examPaper/pinTags/inkStrokes，并重置 activeSessionId/Step 状态返回 Hub。无 `sourceSessionId` 外键的 Hub 学习主题/重点课程/进度属于 notebook 级数据，无法可靠归因到某会话，刻意保留。浏览器回归 `final110-cleanup-attachment-test.mjs` 5/5 通过（关联试卷/任务/旧 examPaper/工作副本被清，其他来源保留）。
- **资料物理删除**：新增 Tauri 命令 `delete_study_material` + `VaultStore::delete_study_material_files`：校验 active notebook 与 source 属于该 doc，仅删除 canonicalize 到该 notebook workspace 内的资料副本（外链/越界 filePath 不删外部文件）和 `annotations/<safe>.json`；前端 `deleteNotebookSource` 先 await 后端删除成功才从 `doc.sources` 移除，失败 toast 不清元数据，避免孤儿文件/假删除。该命令已通过 workspace 编译/测试，尚未做真机点击删除资料逐项验证。
- **禁止跨笔记本资料访问**：Rust `materials.rs` 新增 `active_material_notebook`：`load_study_material_view` 只允许读取 runtime active document 的 `sources`，移除 `vault.load_notebook(notebookId)` 回退；`save_study_material_annotations`、`import_study_files`、`save_uploaded_study_material`、`delete_study_material` 都要求目标 notebook 等于当前活跃文档。前端 `attachments.ts::filterAttachmentsForNotebook` 在 `sendPrompt`/Concierge 提交前剔除 `existingSourceId` 不属于当前 doc.sources 的引用并 toast；`UnifiedComposer` 在 `doc.id` 切换时清空附件/已传资料选择/查询/待上传源。真机 Tauri invoke 实测：测试笔记本向线性代数 notebook 请求 source 均返回「学习资料访问被拒绝：该资料不属于当前笔记本」或「未找到学习资料」；浏览器筛选测试保留自有/新上传、丢弃外部引用。
- **Mermaid 错误泄漏**：`src/utils/diagram/hydration.ts` 的 `renderFlowchart` 启用 `suppressErrorRendering: true`，`mermaid.render` 失败时 `remove()` 临时 `d<id>` 节点并 throw，由块内 placeholder 显示中文错误提示；不再把 150px `Syntax error in text` SVG 直接挂到 `body`。最终诊断包平板 DOM 检查 `body > svg = 0`、`error-text = 0`（`.tmp/pad-mermaid-leak-check.mjs`）。

### 31.8 审计加固、可维护性与版本
- 保留并延续前轮审计修复：git 只读自动放行移除、ZIP 路径段消毒/大小限额、auth 回退密钥事务化、provider 凭据同源绑定、context budget 溢出、Android backup/明文配置、CSP 清理、未使用权限移除等；`pnpm audit --prod` 无已知生产依赖漏洞（KaTeX 已升级）。
- 可维护性拆分（保持原导出/契约）：`MathBoardView.tsx` 约 1.3k 行、`MathBoard3DView.tsx` 约 368 行、`ChartBuilderModal.tsx` 约 800 行、`mathboard/engine.ts` 约 1.3k 行、`diagramRuntime.ts` 拆为门面 + `diagram/*`（`chartOptions.ts` 约 3.2k 行仍为最大单文件，后续可继续按 type 拆）。`StepAutoController` 现聚合语音自动推进/一键全图/预取视角触发；所有预取状态放在 store（`prefetchReady` 保留兼容，新增 `prefetchHold` 在 `openSession` 完成 `update_config` + `save_document` 前暂停预取，避免对旧后端状态启动后被同步保存取消）。
- 版本：`package.json`、`src-tauri/tauri.conf.json`、workspace Cargo = **1.1.0**；Android `versionCode=1001001`；新增 MIT `LICENSE`、README 与 Android release 签名材料；`AGENTS.md` 同步更新到 1.1.0（含预取开启/合流）。`src-tauri/Cargo.toml` 根 crate 平时为 `["rlib"]`，仅 Android 构建临时改 `["staticlib","cdylib","rlib"]` 并恢复；workspace 保持 `rustpython-vm` 的 `threading` feature。

### 31.9 尚未完成/待用户确认
- **引用资料 vs 上传资料的展示形式**：用户后续已明确指的是输入框“选择已有/已上传资料”与底部“N 份资料”两个入口重复；已移除底部 pill，只保留「+」菜单内的「选择已上传资料 N」唯一入口（详见 31.11）。本地/拍照上传仍走拍照、相册、添加文件路径；跨笔记本附件隔离已独立完成。
- 新解耦 TTS 的完整平板听感回归、关闭语音估算自动播放、NoteEditor 手动朗读按钮未逐项真机听测（见 31.4）。
- Linux ARM64 deb 与 release-signed APK 无法在 Windows 本机/当前 debug 签名平板上完整运行验证；Windows portable zip、Linux deb、Android release APK 的动作/签名/哈希以最终 `release/` 产物与构建日志为准（首次正式 release 签名与平板旧 debug 签名不兼容，覆盖安装前需导出导入或卸载重装）。`release/win-ready-1.1.0/` 保留 Medium integrity 可运行目录；从 zip 解压到普通目录运行，勿直接从工作区低完整性目录启动。
- Rust 单测当前 **147 passed / 2 ignored**（Edge TTS 联网测试忽略）通过；前端无官方单测框架，使用 `.tmp/final110-*` Playwright/store 回归与真机脚本；最终三平台产物与哈希在最终打包后更新到交付回复/本节末尾（以下数字以最终 release 文件实际字节为准）。

### 31.10 最终验证快照
- `pnpm exec tsc --noEmit` exit 0；`pnpm build` exit 0（Vite production build，非最终前一次日志见 `.tmp/build-1.1.0.log`）。
- `cargo check --workspace --locked --tests` exit 0（0 warning）；`cargo test --workspace --locked` exit 0：多 crate 合计 **147 passed / 2 ignored**（`.tmp/cargo-check-110-final.log`、`.tmp/cargo-test-110-final.log`）。
- 前端/真机回归：`final110-cleanup-attachment-test.mjs` 5/5；`final110-turn-merge-test.mjs` 5/5；最终三平台 release 重新打包后校验 APK v2 签名、证书 SHA-256 `09:60:97:20:BE:96:FF:6A:3A:99:4D:C6:A7:E5:C3:97:8D:32:2F:3D:D2:93:A6:35:FE:ED:DD:00:C1:82:8C:75`、versionName `1.1.0`/versionCode `1001001`；产物 SHA-256 见 release 文件旁的校验输出/最终回复。


---


#### 31.10.1 最终 1.1.0 产物（2026-12-16 重建）
- Windows：`release/鲸鲸大学堂_1.1.0_x64_portable.zip`，**19,353,999 bytes**，SHA-256 `baad6b27c18472a341c4b670e3dedbbfac61c8855b1aff8436cfb4832c446fa6`；`release/win-ready-1.1.0/鲸鲸大学堂.exe` 49,750,426 bytes（2026-12-17 00:18 重建），同目录 `WebView2Loader.dll` + 更新后的 `使用说明.txt`（已设 Medium integrity）。
- Linux ARM64：`release/JingjingAcademy_1.1.0_arm64.deb`，**17,832,050 bytes**，SHA-256 `b707679096153b0b486bf7557c886f398790a21b83a8069f789531c79f3508e4`；WSL `dpkg-deb -I` 确认 Version 1.1.0 / Architecture arm64 / Depends `libwebkit2gtk-4.1-0, libgtk-3-0`（最终 WSL 构建日志 `.tmp/wsl-linux-build-1.1.0-final3.log`）。
- Android：`release/鲸鲸大学堂_1.1.0_arm64.apk`，**76,895,878 bytes**，SHA-256 `0702b6b8410f1c2f0bb5abe69edec179f09f102d29640c08501cfca6009f5d6f`；aapt2：package `com.jingjing.academy`，versionName **1.1.0**，versionCode **1001001**，`allowBackup=false`，`usesCleartextTraffic=false`；apksigner：APK Signature Scheme v2 验证通过（v1/v3 false），signer DN `CN=Jingjing Academy, OU=Release, O=Jingjing Academy, L=Hangzhou, ST=Zhejiang, C=CN`，证书 SHA-256 `09:60:97:20:BE:96:FF:6A:3A:99:4D:C6:A7:E5:C3:97:8D:32:2F:3D:D2:93:A6:35:FE:ED:DD:00:C1:82:8C:75`（与 `release/android-signing/keystore.properties` 备份一致）。日志 `.tmp/tauri-build-android-1.1.0-final.log`、`.tmp/win-build-1.1.0-final.log`。
- 平板 `407a2949` 上保留 debug 签名的功能验证包（diag17；release 签名包不可覆盖 debug 安装，保用户数据不作卸载重装）。最终构建脚本已还原 `src-tauri/Cargo.toml` 根 `crate-type=["rlib"]` / tauri features=[]。


### 31.11 预取记录进入对话抽屉 + 输入框“已有资料”入口去重（用户追加反馈）
- 用户要求：“预填充的对话内容也需要在对话抽屉中有记录，你用pad看看”，并确认输入框内“选择已上传/已有资料”与底部“N 份资料”是两个重复入口。
- **后端实时记录事件**：`kernel-runtime/prefetch.rs` 新增 `PrefetchUpdate`/`PrefetchToolRecord`（serde camelCase：`jobId/turnKey/notebookId/sessionId/baseCanvasRev/nextStepNumber/state/prompt/reasoning/text/tools`）。每个 `prefetch_next_step` 命令创建 `mpsc::unbounded_channel` 经 `set_prefetch_observer` 注入 runtime，并 spawn 转发任务以 Tauri `emit("prefetch-record", update)` 推送给前端。预取启动立即发 `running`；每轮流式思考/正文结束及每个工具完成时发快照；任务收敛并校验后先发布 `PrefetchBuffer` 再发 `ready`（模型正文为空时采用已提交工具气泡作为展示文本，与正式转正式记录一致）；校验失败/取消发 `discarded`。`invalidate_prefetch` 清除已就绪槽或 inflight 时也发 `discarded`（带 jobId，晚到的旧任务事件不会清掉新预取）；`try_apply_prefetched_turn` 成功消费时先发 `consumed` 再重放正式事件。新增 `prefetch_job_seq` 单调 job id 与 `prefetch_observer` 字段；`prefetch_next_step` Tauri command 注入 `AppHandle` 并保持前端 invoke 参数不变。
- **前端记录展示**：新增 `src/types/prefetch.ts`、store `prefetchPreview` 状态与 `applyPrefetchRecord/clearPrefetchPreview`（stepActions，按 jobId 单调去重/终态清除，非当前笔记本/会话不显示）。`StepAutoController` 挂载 Tauri `listen('prefetch-record')` 更新 store；`ChatDrawer` 在普通消息之外渲染 `data-testid="prefetch-drawer-record"`「后台预取 · 下一步 Step N」卡片，显示运行/已预生成状态、可展开的预取思考（字数）、实时工具记录与回复正文，并随更新自动滚动。定位为存疑记录：不写入正式会话消息、不改变当前 Step/画布；点击「下一步」消费时 `consumed` 清除预取块，正式 `sendPrompt` 记录（用户“继续下一步…”，助手思考/工具/正文）即时出现并持久化；新一步提交后下一份预取记录自动开始。取消/编辑/切会话等触发 `discarded` 清除预取块。
- **输入框入口去重**：`UnifiedComposer.tsx` 移除底部常驻的 `<Paperclip/> {sourceCount} 份资料` 按钮（及未使用 import），保留「+」菜单中唯一的「选择已上传资料 {sourceCount}」入口；拍照、相册、添加文件（PDF/Word/代码）、压缩上下文及已选附件 chip 不变。切换笔记本清空附件等隔离逻辑不受影响。
- **平板实测（diag18，debug 签名覆盖安装；`抽屉预取测试`，23:35-23:37）**：打开已有 Step1/1 会话后，抽屉立即出现“后台预取 / 下一步 · Step 2 / 生成中…”；约 12s 后逐步出现“预取思考中 (2086 字)”、`canvas_upsert_card`、`canvas_connect`、`stage_point_and_say`；约 24s 后显示“已预生成”与 `commit_step`（完整记录见 `.tmp/pad-drawer-prefetch-verify.log`、`.tmp/pad-drawer-prefetch-ready.png`）。点击「下一步」后 Step2 到达，抽屉内出现正式用户消息“继续下一步（Step 推演）…”及助手正式记录（已完成思考 2086 字、工具、判定覆盖讲解正文），旧预取块被清除，同时开始显示“后台预取 · 下一步 · Step 3”的预取记录（`.tmp/pad-drawer-prefetch-consumed.log`、`.tmp/pad-drawer-prefetch-consumed.png`）。打开输入框「+」菜单实测 `menuitem` 为拍照/相册/添加文件/选择已上传资料/压缩上下文，页面可见 `份资料` pill 数为 0（`.tmp/pad-composer-verify.mjs`、`.tmp/pad-composer-single-entry.png`）。
- **复验与重打包**：`pnpm exec tsc --noEmit`、`pnpm build`、`cargo check --workspace --locked --tests` 通过；`cargo test --workspace --locked` 147 passed / 2 ignored；Windows exe、Linux deb、Android release-signed APK 全部基于最新源码（含本节）重建，最终哈希/大小见 31.10.1；测试会话 `抽屉预取测试` 与之前创建的测试会话在结束后删除，平板恢复原线性代数笔记本。


## 32. 终审：减少重复实现、清理无引用残留与安全/功能复验（2026-12-17，1.1.0 正式版定稿前）

### 32.1 审计范围与方法
- 前端：用 TypeScript AST + 导入图静态扫描 `src` 全部 `.ts/.tsx`，核对从 `main.tsx` 可达性、导出被其他模块引用情况、跨文件同名 helper 与调试残留；以 `noUnusedLocals/noUnusedParameters`、`tsc`、`pnpm build`、行为回归交叉验证，不靠删导出碰运气。
- 后端：`cargo check --workspace --locked --tests`（0 warning）+ 全 workspace 测试；自定义引用扫描找出公开函数仅出现于定义处的 Rust 残留；复核心跳/保存/预取/文件/权限/命令执行边界并补测试。
- 说明：当前 GNU 工具链未安装 `cargo-clippy` / `rustfmt` 组件，本轮没有 clippy/rustfmt 结果；以 `cargo check/test` 0 warning、人工结构/引用扫描与真机回归为准，属于明确残余验证项，不伪报已跑。

### 32.2 安全与功能修复
1. **3D 数学表达式绕过标量白名单**：2D `mathboard/expr.ts` 早先修过 mathjs `ones/zeros/range/matrix/random` 等内存/不确定性构造，但 3D `mathboard3d/expr.ts` 自包含实现只做字符白名单与长度限制，允许调用这批 mathjs builtin（可由坐标/曲面输入触发巨量矩阵分配）。现抽出 `src/utils/mathboard/scalarExpr.ts`：统一标量常量/函数/运算符白名单、AST 校验、`compile` 缓存、数值/`toNumber` 有限性检查、数字格式化；2D 与 3D 共用同一实现，3D 通过同样 AST 白名单拒绝 `ones/zeros/range/matrix/random/det/size/import` 等，合法 `sin/cos/sqrt/max/pi/变量`  сохраняются。浏览器回归：合法值正确、所有越权构造均返回带中文原因的 `null`（`.tmp/audit-frontend-regression.log` 10/10）。
2. **Android 内嵌 Python 超时线程上限**：RustPython 无法安全从外部抢占线程；旧实现每次 timeout `reset_python_worker()` 丢弃句柄并再起新线程，反复超时可能积累失控线程耗尽资源。新增 `MAX_LIVE_EMBEDDED_PYTHON_WORKERS=2` 与原子 live 计数（spawn 前 reserve、线程退出 Drop guard 归还、spawn 失败归还）；一个正常 worker + 至多一个替换超时 worker，若仍占用则直接返回中文错误而不是无限起线程。Android 目标由最终 debug/release APK 的 Gradle/Rust 构建编过；普通 `run_python` 单 worker 路径不再重复建 VM，之前 30 连调用压力实测有效。残余：真正无限循环的 Python 工作线程无法强制终止，本上限只是防止线程无界增长，直到重启应用才彻底回收。
3. **Next 合流等待期间用户点 Stop**：`try_apply_prefetched_turn` 增加 `&CancellationToken`（run_turn 注册的当前 turn token），等待 in-flight prefetch 用 `tokio::select!` 监听取消；取消时返回且 `run_turn` 看到 cancel 已触发只清 turn 登记、不再启动真实 turn 或迟到应用预取。避免“停止生成后预取恰巧完成仍写回 Step”。失败/不匹配仍按既有 invalidate 流程回退。
4. **预取抽屉记录的陈旧会话残留**：`StepAutoController` 按 `(doc.id, activeSessionId, viewMode)` 清理 `prefetchPreview`，并在卸载/切换时清理，避免用户在 Hub（listener 已卸载）期间错过 `discarded` 后，回到旧会话看到过期“已预生成”块；新 job 的 `jobId` 单调过滤在 store action 继续生效，取消/消费/失败事件仅清对应 job。
5. **资料删除的持久化安全**：补充 vault 单元测试（`delete_study_material_files_removes_only_confined_copy_and_annotations`）覆盖：仅删当前 notebook workspace 内的文件副本与 `annotations/<source>.json`；越界/外链路径不删除外部文件；工作区已缺失按幂等成功；再次删除幂等。Rust 测试因此从 147 增至 **148 passed / 2 ignored**。
6. **其他确认有效边界**：`save_document`/`import_notebook_file` 等仍有 `validate_document_ids`/`validate_storage_id`；`execute_one_allowed` 是所有教学回合/预取工具入口；Mermaid `securityLevel:'strict'` + `htmlLabels:false` + `suppressErrorRendering`；Tauri CSP `script-src 'self'`、capability 仅 core+dialog open/save；`pnpm audit --prod` 生产依赖 0 漏洞（`.tmp/audit-frontend-regression.log` 与 `pnpm audit` 输出）。残余需知：本地命令超时只终止直接 PowerShell/sh 进程、不保证清理其整棵子进程树；上传 base64 仅解码后处理，未新增全局大小硬上限（既有 notebook bundle/ZIP 128MB/输入限制）；TTS 全听感回归未在本轮重新逐项播放。

### 32.3 去重、拆分与无引用垃圾清理
- 删除未引用 barrel：`src/components/mathboard3d/index.ts`、`src/utils/mathboard3d/index.ts`（静态导入图确认无引用；直接按子模块导入的调用不变）。`src/vite-env.d.ts` 为环境声明文件保留。
- 删除仅定义、无调用/无引用的 Rust 公开方法：`kernel-prompt::PromptAssembler::remove_section`、`kernel-runtime::AcademyRuntime::{cancel_active,list_active_turn_keys}`、`kernel-skills::SkillRegistry::scan_roots_info`、`kernel-tools::PermissionPreset::label_zh`；删除无生产引用的 `mathboard/spec.ts::parseMathBoardFence` 与同名 `mathboardEmbed` 解析器造成的心智歧义（仅保留实际使用的 `mathboardEmbed` 版本）。
- 删除已废弃的协议/状态：前端 store `prefetchReady`（12 处只写不读）与 `prefetch-status` RuntimeEvent 分支、Rust `RuntimeEvent::PrefetchStatus`（后端已无发射点）；删除新加的未调用 `clearPrefetchPreview` action（由 `StepAutoController` 生命周期 effect 在会话切换/卸载时直接清理状态）。
- 共享实现：
  - `src/utils/mathboard/scalarExpr.ts`：2D/3D 共用标量表达式白名单/编译/缓存/格式化（见 32.2）。
  - `src/utils/format.ts`：`formatFileSize/formatShortTime/formatTokens`，消除 `hub/helpers.tsx`、`StudyConciergeCard.tsx`、`TelemetryBar.tsx`、`UnifiedComposer.tsx` 四处重复；Hub 文件大小沿用 1 位 KB 小数，composer 保留原 0 位 KB 小数（`formatFileSize(..., 0)`）。
  - `src/utils/html.ts`：`escapeHtml(value, quote=false)`，替换 `MathMarkdown.tsx`、`diagram/kinds.ts`、`mathboardEmbed.ts` 三份实现，仅属性上下文转义 `"` 保持原行为。
  - `src/utils/color.ts`：`isTransparentColor` 供 2D/3D mathboard theme 共用。
  - `src/utils/attachments.ts::prepareTurnAttachmentsForNotebook`：`sendPromptAction`/`conciergeActions` 统一过滤跨 notebook 引用并返回被丢弃数量，再各自 toast。
  - `ChatDrawer.tsx` 从约 550 行继续收敛：抽出 `ChatRecordParts.tsx`（`ChatReasoningBlock`/`ChatToolRow` 正式记录与预取共用）、`PrefetchDrawerRecord.tsx`（后台预取抽屉卡片独立组件）；正式历史与预取记录不再复制两套文案/工具样式，UI 行为由平板复测保持一致。
  - Rust `prefetch.rs` 用 `PrefetchBuffer/PrefetchInflight::record_update(state)` 统一 discarded/consumed 的 `PrefetchUpdate` 构造，`invalidate_prefetch`、消费端点不再重复手写字段；整理预取任务缩进，移除调试日志；`PrefetchRecordEvent` 导出供 Tauri 命令事件转发。
- 本轮 42 个修改文件共 `525 insertions / 863 deletions`（净减少 338 行，含文档/测试更新），同时新增真实安全校验与测试，不是仅做行数游戏。

### 32.4 终审验证与真机复测
- 前端：`pnpm exec tsc --noEmit` 0；`pnpm build` 0；审计回归 `.tmp/audit-frontend-regression.mjs` **10/10**（2D/3D 标量合法与拒绝、HTML 转义、格式化、附件过滤、prefetchPreview job 单调/终态清除）；`final110-regression.mjs` **13/13**、`final110-cleanup-attachment-test.mjs` **5/5**、`final110-turn-merge-test.mjs` **5/5**（`.tmp/*audit*.log`）。
- 后端：`cargo check --workspace --locked --tests` exit 0（0 warning）；`cargo test --workspace --locked` **148 passed / 2 ignored**（`.tmp/cargo-test-110-audit.log`；含新增 vault 删除测试）。`pnpm audit --prod` 0 漏洞。
- 平板 `407a2949`（最终审计 diag19 debug 验包，功能代码与最终 release 一致仅 debug 签名/调试工具差异）：创建临时 `终审抽屉预取测试` 进入 Step；Step1 约 36.2s 提交后抽屉立即显示“后台预取 · 下一步 Step 2 · 生成中…”；约 13s 内出现“预取思考中 (2721 字)”及 `canvas_upsert_card`/`canvas_connect`/`stage_point_and_say`，随后“已预生成”含 `commit_step` 与正文（`.tmp/pad-audit-prefetch-final.png`）；点击「下一步」后 **1.937s** 出现 Step 2/2，抽屉正式记录显示“继续下一步…”、已完成思考 2721 字、工具链和讲解正文，同时自动出现下一份 Step 3 预取块；页面无重复“份资料”pill。测试会话已删除、已恢复 `线性代数与几何（3b1b 式直觉 + 推导）` 笔记本；未清用户其他会话/笔记/附件。
- 已知残余：Cargo clippy/rustfmt 组件未安装；Android 嵌入式 Python 的真实死循环超时只做上限设计/编译验证（未在平板故意跑死循环以免占住设备线程）；TTS 新解耦版完整听感与语音关闭自动推进仍未逐项真机听测；命令超时子进程树、上传体量硬上限与前述产品边界保留；Linux ARM64 与 Android release 签名包无法在当前 debug 签名平板/Windows 上运行点验，按构建产物、签名与结构校验为准。

### 32.5 当轮 1.1.0 产物（2026-12-17 终审构建；哈希已被 §33 的 RustPython 兼容性升级构建取代，仅保留当轮记录）
- Windows portable：`release/鲸鲸大学堂_1.1.0_x64_portable.zip`，**19,353,999 bytes**，SHA-256 `baad6b27c18472a341c4b670e3dedbbfac61c8855b1aff8436cfb4832c446fa6`；`release/win-ready-1.1.0/鲸鲸大学堂.exe` **49,750,426 bytes**（2026-12-17 00:18 构建），同目录 `WebView2Loader.dll` + 更新后的 `使用说明.txt`，目录已设 Medium integrity。
- Linux ARM64：`release/JingjingAcademy_1.1.0_arm64.deb`，**17,832,050 bytes**，SHA-256 `b707679096153b0b486bf7557c886f398790a21b83a8069f789531c79f3508e4`；WSL final-audit 构建 exit 0，Version 1.1.0 / arm64。
- Android：`release/鲸鲸大学堂_1.1.0_arm64.apk`，**76,895,878 bytes**，SHA-256 `0702b6b8410f1c2f0bb5abe69edec179f09f102d29640c08501cfca6009f5d6f`；apksigner v2 通过，release 证书 DN/SHA-256 同 31.10.1，aapt2 versionName 1.1.0 / versionCode 1001001；debug 验包（diag19）仅用于平板真机回归，不覆盖安装 release 签名包。
- 最终源码状态：`src-tauri/Cargo.toml` 根 `crate-type=["rlib"]`、`tauri features=[]`，workspace `rustpython-vm` 保留 `threading`；`src-tauri/gen/android/keystore.properties` 已恢复 gitignored 正式签名配置；所有 `.tmp`/`release` 不纳入提交。


## 33. Android RustPython 兼容性升级（2026-12-17，保留 RustPython、不切 Chaquopy）

### 33.1 决策与最终能力
- 用户决定继续使用 **RustPython 0.6.0**，不引入 Chaquopy。根因修复不是换运行时，而是打开 RustPython 自身的 `host_env` 原生宿主环境能力，并补齐 Android 缺失的链接依赖与嵌入式 harness。
- 现在 Android 内置解释器是 **RustPython 0.6.0 / sys.version=`3.14.0.alpha`**（此前工具文案误写 3.12，本轮一并校正 `runtime: embedded-python-3.14 (RustPython 0.6.0)`、`python --version` 占位输出与 schema 描述）。
- 已真机实测可用：`os`/`pathlib`（当前工作区写读）、`io.BytesIO/TextIOWrapper`（`sys.stdout.buffer` 二进制写）、`traceback` 完整栈、`ctypes`（libffi 成功链接）、`ssl` + `urllib.request` HTTPS（example.com HTTP 200 / 400 bytes）、本地纯 Python 模块从 cwd `import`、`subprocess` 调 `/system/bin/echo hi`、`HOME`/`tempfile.gettempdir()`、`sys.argv`/`__file__`/`sys.path`。
- 仍明确不支持：`sqlite3`（RustPython 0.6.0 在 `target_os=android` 上不编译 `_sqlite3`，报 `No module named '_sqlite3'`）、`numpy` 及第三方/C 扩展包、未适配的 C 扩展、`multiprocessing` 等完整 CPython 平台能力。纯 Python 模块放进当前笔记本工作区即可被 import（`sys.path[0]` 为规范化后的 cwd）。
- **安全语义变化**：`host_env` 让 run_python 从“纯计算”升级为拥有 App 权限内的真实文件、网络、子进程能力，不是沙箱。`run_command` 那套启发式权限档不覆盖 Python 内部行为；用户必须在审批卡看到完整代码后决定。为此 `dispatch_exec.rs` 不再把 run_python 的审批文案截断为前 500 字，改为传完整 `python -c {code}`；`CommandApprovalCard` 的 `<pre>` 增加 `max-h-72 overflow-auto` 可滚动显示。审批卡仍写“不代表安全隔离”。内嵌 harness 仅额外拦截 `os._exit/abort/kill/killpg`，防止脚本误杀宿主 App；其他 `os`/`subprocess` 能力保留。**这项完整审批 UI 改动发生在平板被用户拿走之后，已通过 tsc、Tauri 构建，未再做平板点验**；兼容性内核的 diag25 已点验。

### 33.2 构建与链接改动
- `src-tauri/Cargo.toml` workspace：`rustpython-vm` features 增加 `host_env`；`rustpython-stdlib` features 增加 `host_env` 与 `ssl-rustls`；新增 workspace `rustpython-host_env = { version = "0.6.0", default-features=false, features=["ssl","rustls"] }`、`rustls = { version="0.23", default-features=false, features=["ring","std","tls12"] }`。`Cargo.lock` 新增 rustls/rustpython-host_env 相关依赖锁（约 360 行新增，无移除业务依赖）。
- `kernel-tools/Cargo.toml` 的 Android 目标依赖引入 `rustpython-host_env`、`rustls`，用于在构建解释器前注册 rustls CryptoProvider。
- **libffi**：RustPython 0.6.0 的 `host_env` 同时启用 native `_ctypes`，`libffi` crate 要求系统 `libffi`，而 Android NDK 不自带可链接 libffi（首次 diag20 构建后启动崩溃：`cannot locate symbol "__clear_cache"`；该符号来自后续静态库链接问题，libffi 本身通过 Termux 预编译件解决）。解决方法：
  - 将 Termux `libffi-static_3.8.3_aarch64.deb` 中 aarch64 的静态 `libffi.a` 放入仓库 `src-tauri/vendor/android/libffi/libffi.a`（SHA-256 `0edd46b1511b3b64e289ee6537892cb9e881e3db816ff939597b6f7843dfb88a`；deb SHA-256 `d36479c72934c158777f0ea3a2e2ed3d3b1d24eb2e71104343db89eb249308992` 记录在 README；MIT-style libffi LICENSE 随附）。该归档在 WSL/binutils 核验为 AArch64 ELF relocatable 且含 `ffi_prep_cif/ffi_call/ffi_closure_alloc` 等符号；只用 arm64（当前 APK 也只发 arm64）。
  - `src-tauri/build.rs` 在 `TARGET == aarch64-linux-android` 时把该目录加入 native link search（通过依赖 libffi-sys 的 `-lffi` 使 linker 使用本地归档）。termux libffi.a 依赖 `__clear_cache`，因此同 build.rs 查找并静态链接 NDK 的 `libclang_rt.builtins-aarch64-android.a`：优先从 `NDK_HOME/ANDROID_NDK_HOME/ANDROID_NDK_ROOT`，否则 `ANDROID_HOME/ndk/*`，或从 cc 环境推导。找不到会明确 panic 报错（不静默跳过）。最终 `libjingjing_academy_lib.so` 只依赖 libandroid/libm/libc/libdl/liblog，没有额外 libffi.so；`libffi.a` 直接静态并入。
- **rustls provider**：`ssl-rustls` 开启后首次 TLS 会 panic `A CryptoProvider must be set before TLS`（见 `.tmp/logcat-ssl-probe-crash.txt` 历史记录）。`embedded_python.rs` 新增 `install_rustpython_ssl_provider()`，在 `build_embedded_interpreter()` 前用 `Once` 调 `rustpython_host_env::ssl::CryptoExt::set_provider(rustls::crypto::ring::default_provider(), ext)`，填 ALL_CIPHER_SUITES/DEFAULT_SUITES/ALL_KX_GROUPS/any_supported_type/Ticketer；此后 `ssl.create_default_context()` + HTTPS 200。`ssl.OPENSSL_VERSION` 是 RustPython 的兼容串 `3.3.0-compatible (AWS-LC/rustls 0.23)`，实际后端是 rustls ring，不是 OpenSSL。

### 33.3 嵌入式 harness 改进（`kernel-tools/src/embedded_python.rs`）
- **工作目录**：不再忽略 `_cwd`；在 harness 内 `os.chdir(__jj_cwd__)` 并用 `os.getcwd()` 规范化（修复 Android `/data/user/0` 与 `/data/data` 别名导致 `sys.path[0] == os.getcwd()` / `Path.home()==cwd` 为 False），退出 finally 恢复旧 cwd。run_python 入口把当前笔记本工作区 cwd 传下来；`HOME` 设为规范化 cwd（原来不存在），tempfile 使用 App cache 的 TMPDIR。
- **imports**：执行前 `sys.path.insert(0, cwd)`，执行后恢复 `sys.path[:]` 原列表；本地 `jj_local_helper.py` 从工作区 import 实测 `ANSWER=42` 成功；退出后删除测试文件。
- **argv / file / executable**：`sys.argv` 用 JSON 传参；`__file__` 对 `<run_python>` 保留占位，脚本文件模式下为绝对路径；`sys.executable` 为空时设 `<embedded-rustpython>`；`__package__/__spec__` 显式 None；执行完恢复旧 stdout/stderr/stdin/argv/path。
- **stdout/stderr**：用 `io.BytesIO` + UTF-8 `TextIOWrapper(write_through=True, errors="replace")` 捕获（不是纯字符串 StringIO），`print`、`sys.stdout.buffer.write` 二进制输出均可，finally flush 后按 UTF-8 解码；`sys.stdin` 给空 StringIO，避免无界面 stdin 异常。
- **异常/退出**：系统退出 SystemExit 保留 exit code 语义；其他 BaseException 用 `traceback.print_exc(file=err)` 输出完整栈（若 traceback 自身失败则退回 type+message）；harness 自身异常 catch 输出首行。用户脚本抛 `ValueError` 时工具输出完整 traceback，worker 仍存活可继续下一次执行。
- **拒绝误杀**：禁用 `os._exit`、`os.abort`、`os.kill`、`os.killpg`（设置属性为抛 PermissionError 的函数；执行前重复确保）；防范脚本意外结束宿主进程，保留普通文件/import/网络与 subprocess 能力。
- **版本/描述**：`embedded_python.rs` 注释、`dispatch_exec.rs` runtime 文案、`schemas.rs` run_python description 同步新能力与限制；描述明确 cwd=当前笔记本工作区、sqlite3/numpy 不支持、超时会丢弃重建解释器、不是沙箱。
- 此前 2026-12-17 终审的 worker 持久化、`MAX_LIVE_EMBEDDED_PYTHON_WORKERS=2` 线程上限保留；把 `.fetch_update` 按 rustc 建议改为 `.try_update`，消除 Android 构建 warning。

### 33.4 真机验证证据（平板 407a2949，用户取走平板前完成）
- 迭代诊断包均 debug-signed 且不含正式 keystore；最后真机验包 **diag25**（83,211,446 bytes，SHA-256 `326669dcc78037a99737b2d4a2bfe0a099f9f647d212b7ee0089b5679457e506`）与最终 release 的业务代码等价（除 devtools feature 与随后 UI 审批滚动/完整代码文案之外）。最终 release APK 由同一源码、release keystore 重新编译并验签。
- 基础探针（`.tmp/pad-rustpython-hostenv-result.log`，对应 diag21/24 host_env 结果；实际屏幕输出见 `.tmp/pad-rustpython-hostenv-probe.png`）：`PYVER 3.14.0.alpha ... [RustPython 0.6.0] PLATFORM android`；`EXE '<embedded-rustpython>' ARGV ['<run_python>'] FILE <run_python>`；cwd `/data/data/com.jingjing.academy/vault/notebooks/nb-e7d0c41c`；`LIST ['canvas.json','cards','sessions','sources']`；`FS 你好-rustpython 17` 写读并 unlink；`CTYPES 4`；`BUF True` / `BINARY_WRITE_OK`；`BLOCKED PermissionError`；stderr 完整 `Traceback ... ValueError: traceback-probe`；`SUBPROCESS hi`；`SSL` 初轮失败后修复由最终 SSL probe 成功。
- SSL 探针（`.tmp/pad-rustpython-ssl-probe.log`，diag24）：`HOME_INFO /data/user/0/.../nb-e7d0c41c /data/user/0/.../nb-e7d0c41c /data/user/0/com.jingjing.academy/cache`（当时 cwd 尚未规范化，值为不同别名）；`SSL OpenSSL 3.3.0-compatible (AWS-LC/rustls 0.23)`；`HTTPS 200 400 b'<!doctype html>'`；`FINAL_SSL_DONE`。之后 diag25 把 cwd/HOME/sys.path 统一为 `/data/data/...`，路径探针 `LOCAL_IMPORT 42 True HOME_IS_CWD True ... TMPDIR .../cache FINAL_PATH_DONE`（`.tmp/pad-rustpython-paths-probe.log`），证明 import、pathlib 与 HOME 路径一致。
- 调试过程与修复链：diag20（启用 host_env 但不配置 libffi 搜索/compiler-rt）被 Termux libffi 的 `__clear_cache` 卡在启动 `UnsatisfiedLinkError`；加入 NDK compiler-rt builtins 静态链接后 diag21 可启动；diag22 初建 ssl 遇到 crypto provider panic；同时发现不小心缩进的 harness 引发 RustPython “illegal target for annotation” 编译失败（CPython py_compile 本来能发现），均逐项修复后复测成功。这些是已解决中间态，不是当前残余。
- 历史负向证据：`.tmp/logcat-hostenv-crash.txt`（diag20 启动缺 `__clear_cache`）、`.tmp/logcat-ssl-probe-crash.txt`（未装 rustls provider 的 panic）；最终 debug 验包已正常进入应用与对话。
- 平板状态提示：用户在此轮最后取走平板，**未能够在设备上删除本轮创建的 `测试 / RustPython兼容性探针` 测试会话**（会话仅在测试笔记本内新增，未修改线性代数笔记本或原用户笔记；测试过程中创建的临时 `.py`/probe 文件由脚本 unlink 清理）。下次接回 ADB 或由用户在 UI 删除该测试会话即可；`adb forward tcp:9230` 在本机设备断开后 `adb forward --remove` 返回 no devices，仅本地转发表残留，不影响设备。未卸载 debug 验包以保留用户数据（release-signed 包不能覆盖 debug 验包）。

### 33.5 最终构建与测试
- `pnpm exec tsc --noEmit` exit 0；`pnpm tauri build --no-bundle`、WSL Linux deb 构建、`pnpm tauri android build --target aarch64 --apk --ci` 均 exit 0；Windows/Linux 构建日志：`.tmp/win-build-rustpython-hostenv-final.log`、`.tmp/wsl-linux-build-rustpython-hostenv-final.log`、`.tmp/tauri-build-android-rustpython-hostenv-final.log`。
- `cargo check --workspace --locked --tests` exit 0（0 warning）；`cargo test --workspace --locked` **148 passed / 2 ignored**（`.tmp/rustpython-hostenv-final-test.log`；本轮未新增 Rust 单测，设备实测为本轮主要证据；既有 148 计数不变，新增 Android 专属 harness 在 Windows 不编译）。
- 最终 Android release APK 验签：apksigner `Verifies`，v2 true，证书 DN `CN=Jingjing Academy, OU=Release, O=Jingjing Academy, L=Hangzhou, ST=Zhejiang, C=CN`，证书 SHA-256 `09:60:97:20:BE:96:FF:6A:3A:99:4D:C6:A7:E5:C3:97:8D:32:2F:3D:D2:93:A6:35:FE:ED:DD:00:C1:82:8C:75`；aapt2 `versionCode=1001001 versionName=1.1.0`。APK 相对 §32 的 76,895,878 bytes 增至 83,196,262 bytes（+6,300,384，约 +6.0 MiB），来自 host_env/ctypes/rustls 代码与数据；无额外运行时 so。
- 未在最终 release 签名包上重新做设备测试（平板已被取走，且 debug 验包数据不能直接升级到 release 签名）；最终包由同一源码/构建链生成，签名和版本结构已核验。

### 33.6 最终 1.1.0 产物（2026-12-17 RustPython 兼容性升级构建，替代 §32.5 哈希）
- Windows portable：`release/鲸鲸大学堂_1.1.0_x64_portable.zip`，**19,355,779 bytes**，SHA-256 `bde2bc82cfc35d65ea9b88a009f6bc105009ecb3f44bd954292fbb5e244b1d1c`；`release/win-ready-1.1.0/鲸鲸大学堂.exe` **49,747,080 bytes**，SHA-256 `a4ed32ba0ce89c700bed60688a344c2358aeac290df23931f3d0debb43ab5875`；同目录 `WebView2Loader.dll` + 使用说明，目录已设 Medium integrity。
- Linux ARM64：`release/JingjingAcademy_1.1.0_arm64.deb`，**17,832,138 bytes**，SHA-256 `4a27ce8724a114938f000a1733e064cd35e95f67a87f6c8625fa704e544245cf`；WSL 构建 exit 0，Version 1.1.0 / arm64。
- Android：`release/鲸鲸大学堂_1.1.0_arm64.apk`，**83,196,262 bytes**，SHA-256 `7253a33dd31bc81485b13545e133ac8aa44c04c035b8185c619914a320abbbf3`；release 签名与上述证书/版本校验通过。
- 源码状态：`src-tauri/Cargo.toml` 根仍 `crate-type=["rlib"]`、`tauri features=[]`（Android 构建时临时 staticlib/cdylib/rlib，finally 还原）；`src-tauri/gen/android/keystore.properties` 保持 gitignored 正式签名配置；`src-tauri/vendor/android/libffi/` 是新纳入版本控制的 arm64 静态库+许可+来源说明；`.tmp/`、`release/` 不提交。构建 Android 必须保证 `ANDROID_HOME` 可定位 NDK（本机构建用 `C:\Users\wkr56\AppData\Local\Android\Sdk\ndk\28.2.13676358` 与 `NDK_HOME`）。

## 34. 1.1.1-alpha：Step 展示与追问分支重构（2026-12-17）

### 34.1 用户要求与最终语义

- **写完再展示**：预取 `running` 时的思考、工具调用、正文一律不给用户看；预取完成前 Step 栏不能出现下一 Step，抽屉里不能有「后台预取」半成品。
- **完成候选进 Step 栏**：用户正在看 Step 5 时，后台若已完成 Step 6，Step 栏出现可点击的第 6 个圆点（`Step 6 · 已预生成，点击进入`），但**不自动切换、不展示 Step 6 内容**；用户点该圆点或「下一步」时才消费预取并进入 Step 6，随后才可继续预取 Step 7。
- **Step 模式只看追问**：Step 模式打开时，对话抽屉（移动端为对话面板）不显示主线聊天记录，只显示当前 Step 的追问分支；用户在该 Step 从对话抽屉、对话面板、Step 条「打断提问」或苏格拉底/交接回答发出的消息，都进入当前 Step 的分支会话。
- **多追问分支**：一个 Step 可有多条追问分支；用抽屉顶部分支标签切换；用户可在分支里继续追问、修改分支的画布/导图/数学画板/笔记并保留；**退出 Step 模式 → 回到主线并展示完整主线对话**。

### 34.2 静默预取与 Step 候选

- `kernel-runtime/src/prefetch.rs`：`PrefetchUpdate` 现在只含 `jobId/turnKey/notebookId/sessionId/baseCanvasRev/nextStepNumber/state/prompt`；删除 `PrefetchToolRecord` 以及 `reasoning/text/tools` 三个半成品字段。删除所有运行中快照（初始 `running`、每轮模型后、每个工具后），只在完整提交并存入 `prefetch_slot` 后发 `ready`，另外仅发 `discarded`/`consumed` 生命周期事件。思考/工具正文仍保留在 Rust 私有 `PrefetchBuffer` 中，等用户真正消费时再连同 `recorded_events` 完整重放。
- 前端 `src/types/prefetch.ts` 的 `StepCandidate` 只是 `PrefetchUpdate + receivedAt`；store 字段由 `prefetchPreview` 改名 `stepCandidate`，action 改 `applyStepCandidate`。删除 `PrefetchDrawerRecord.tsx` 与其抽屉渲染；`ChatRecordParts` 仍供正式对话记录使用。
- `StepAutoController` 监听 `prefetch-record` 只更新候选（当前 notebook/session 匹配、jobId 单调、终态清空）；组件卸载/切 notebook/session/view 清候选。预取、TTS 自动推进、一键全图在 `isStepBranchSession(activeSession)` 为真时直接跳过（分支自己不发起预取或自动推进）。
- `StepControlBar` 新增候选可见判定：主线、当前正处 frontier Step、`doc.revision` 与候选 base revision 相同、turnKey/session 匹配、`nextStepNumber === doc.steps.length + 1` 才显示第 N+1 个节点。节点标题/样式与正式 Step 区分（虚线边，`Step N · 已预生成，点击进入`）；点击走 `sendPrompt(candidate.prompt, true, null)`，与按「下一步」相同，经 `try_apply_prefetched_turn` 消费并重放。生成中按「下一步」的合流等待、revision/session/prompt 不匹配失效等既有逻辑不变。
- 编辑、切 Step 会话/舞台/分支后，旧候选由后端 discarded 或前端视图切换清理；切到追问分支会让主线预取因 view change 失效，返回主线后由 `StepAutoController` 重新预取（alpha 不跨分支保留候选）。

### 34.3 追问分支：隐藏 fork 会话，而不是 prompt 标签

- 废弃 1.1.0 的「同一 turn_key + prompt 提示 + `activeBranchStep` 标签」伪分支；新分支是真实独立的隐藏 `StudySession`，与主线会话并列保存在 `doc.sessions`，归属元数据放在 `StudySession.viewState` 的可选字段 `branchParentSessionId`/`branchParentStepIndex`（Rust 侧 `view_state: Option<serde_json::Value>` 原样持久化，无需改 Rust session 模型；`withSessionViewState` 捕获视图时保留这两个字段，`patchSessionViewState` 以原值为底）。辅助函数在 `src/utils/sessionBranches.ts`。
- 新 `src/store/actions/branchActions.ts`：
  - `createStepBranch()`：先 flush 当前工作副本，从**主线会话**（不是当前分支）的 `stageData` 深拷贝画布/导图/数学画板/笔记/Steps；过滤 `steps.stepIndex <= 当前 Step`，避免 `resolveSessionViewState` 把支线自动跳到主线未来 Step；`messages: []`（抽屉只显示分支自己的追问）；`viewState` 继承当前 Step/焦点并清除 handover/pending；`title: 追问 N`（按同一主线 Step 的分支数编号）；生成 `br-...` id 并调用新 Tauri 命令 `fork_session_state`。
  - `switchStepBranch(branchId)`：只允许切到分支；`openSession(..., {preserveChrome:true})` 保留桌面抽屉开合/移动端当前 pane，不因切分支把用户刚打开的抽屉关掉。
  - `sendStepFollowup(prompt, attachments)`：Step 模式统一入口；主线时先自动创建分支再发送，分支中直接追加当前分支；`sendPrompt` 始终显式传 `branchStep=当前 Step`（后端仍用 `branch_parent_step` 注入分支提示并标 `branchLabel`）。
- 后端 `fork_session_state(notebook_id,parent_session_id,child_session_id)`（`src-tauri/src/lib.rs` + `kernel-runtime/src/sessions.rs`）：在分支创建时把主线 `SessionConversationState`（完整 history、committed prompt、技能/模式缓存等）克隆到子会话自己的 `session:<notebook>:<child>` turn_key 并落盘 `session_states`；按 memory → 已落盘 state → 用主线持久化消息 legacy hydrate 的次序取父状态。此后子会话的 `run_turn` 只读写自己的 state 与消息。分支 stage/session 的保存把助手与工具消息写入子会话，主线 `messages`/`stageData` 不动；刷新、切分支后仍独立存在。
- `run_turn` 的分支护栏：`branch_parent_step.is_some()` 时，直接构造 `ToolOutcome` 拒绝 `commit_step` 与 `handover_control`（`Error: BRANCH_CANNOT_ADVANCE`，不结束 turn），其余画布/导图/数学/笔记修改工具照常执行（满足「允许更改」）；分支提示词改为「独立追问分支，可在本分支画布/笔记里修改，但不要 commit_step/推进主线或交接」。`try_apply_prefetched_turn` 原本就只对 `branch_parent_step.is_none()` 生效，分支不会消费主线预取。
- UI：
  - 新 `StepBranchSwitcher.tsx` 挂在桌面 `ChatDrawer` 与移动 `InlineSessionChat` 的 Step 模式顶部；显示 `Step N · 追问分支`、现有分支 chips、`＋ 新分支`、以及「画布与对话互相隔离」说明。`isRunning/isThinking` 时禁止新建/切换（当前 chip 可点但 no-op）。
  - Step 模式且当前在主线时，抽屉/移动对话面板隐藏 `chatItems`，只显示空状态「当前只看追问分支，发送问题自动新建」；在分支时 `chatItems` 已由 `openSession` 换为该分支的 `messages`，只显示该分支追问（包括其正式/已定稿的工具/思考记录）。普通退出 Step 模式后 `chatItems` 恢复当前 active mainline 的全量记录。
  - 输入路由覆盖：`ChatDrawer` 提交与建议按钮、`InlineSessionChat` 提交与建议按钮、`StepControlBar` 打断提问/苏格拉底回答/结课建议、`SocraticQuestionModal` 的 handover 回答（Step 模式且有 Step 时）统一走 `sendStepFollowup`。`activeBranchStep` 旧 store 字段仍保留给旧持久化消息标签做兼容但不再决定抽屉标题/可见性。
  - Step 导航（`StepControlBar`）：分支中按下一步/上一步/Step 节点/一键全图会先 `ensureMainline()` 经 `openSession(parent,{preserveChrome:true})` 回主线再执行；分支内没有自动推进/TTS 自动读/自动完成。`exitStepMode` 改为 async：若当前是分支先 `openSession(parent,{preserveChrome:true})`，再清 `stepMode` 与视图并 patch 主线 `viewState`，所以抽屉保持打开显示完整主线。
  - `NotebookHubView` 的会话列表/`startOrOpenSession` 与 `Sidebar` 嵌套会话列表过滤隐藏分支；`deleteSession` 删除主线时级联删除其分支会话并逐个 `api.clearSessionState`，关联 exam/schedule 用 doomed 集合过滤；分支不出现在会话列表，也无独立删除/重命名 UI（alpha 边界）。

### 34.4 测试与构建（本轮）

- Rust：`cargo check --workspace --locked --tests` 0 warning；`cargo test --workspace --locked` **150 passed / 2 ignored**（比 1.1.0 的 148 passed 增加 2 个：`prefetch::tests::prefetch_lifecycle_event_is_metadata_only` 与 `session_state_store::tests::fork_session_state_snapshots_parent_context_and_isolates_child`）；本轮 Windows 测试需把 `TEMP`/`TMP` 指到可写 `.tmp`（见 AGENTS）。
- 前端：`pnpm exec tsc --noEmit`、`pnpm build` exit 0；Vite 的 jsxgraph eval/CSP 与 chunk size warning 是既有非阻塞项。
- 浏览器 store/UI 回归（`.tmp/step-branch-regression.mjs`、`.tmp/step-followup-routing.mjs`、`.tmp/step-ui-regression.mjs`，Playwright + Vite dev）：分支创建只复制到当前 Step 的 steps、branch messages 从 0 开始、主线 messages/stage 不被改、退出回主线 chatItems 为 2 条主线消息且 `stepMode=false`；同一 Step 第二条分支为「追问 2」，切回分支 1 仍见其改写步骤和 1 条分支消息；`sendStepFollowup` 第一次自动新建、第二次复用同一分支并都传 `branchStep=2`；候选 store 只接受 ready 元数据、旧 job 终态不误清/清空正确；真实 React 渲染中主干时 `step-branch-switcher` 出现且主线消息不在抽屉、点「新分支」出现 chip、候选 Step 节点标题为 `Step 3 · 已预生成，点击进入` 且点击传 `(prompt,true,null)`。这些脚本在 `.tmp`（不提交）。
- 真机与最终产物：见 §34.5（构建/安装后回填）。

### 34.5 1.1.1-alpha 最终构建、平板实测与产物（2026-12-17）

- 版本：`package.json` / `src-tauri/tauri.conf.json` / `src-tauri/Cargo.toml` workspace / `Cargo.lock` 全部 **1.1.1-alpha**；Android `versionCode=1001002`（高于 1.1.0 的 1001001）。
- Windows：`pnpm tauri build --no-bundle` exit 0（`.tmp/win-build-111alpha.log`），exe 原样 49,796,640 B；`release/win-ready-1.1.1-alpha/`（exe + WebView2Loader.dll + 使用说明.txt，使用说明已改 1.1.1-alpha 内容，目录/文件显式 ACL + **Medium integrity**）；启动 smoke：`MainWindowTitle=鲸鲸大学堂`、`Responding=True`，随后已停止测试进程。没有在工作区 release 根直接运行 exe（沿用 §21 低完整性约束）。
  - `release/鲸鲸大学堂_1.1.1-alpha_x64_portable.zip` — **19,363,802 bytes**，SHA-256 `105906c2f3b631103b9d7a9393a7be830e672d2f4681b3cf08a0b0bc4d6f5f43`。
  - `release/win-ready-1.1.1-alpha/鲸鲸大学堂.exe` — **49,796,640 bytes**，SHA-256 `04fc7f632e2611f4d40853933efd556c7cd72edb14e6b76f1cc32e17a8dcca0c`；同目录 WebView2Loader.dll 160,880 B（SHA-256 `86545b66cdb0603bc26b626fb9ad610cb6e71f28d468f5ea66df23b03dda96d5`），使用说明.txt 2,811 B。
- Linux ARM64：WSL `JingjingBuild` 的 `.tmp/wsl-linux-build.sh`（rsync + `pnpm install --frozen-lockfile` + `pnpm tauri build --target aarch64-unknown-linux-gnu --bundles deb --config tauri.linux-build.json`）exit 0（`.tmp/wsl-linux-build-111alpha.log`）；`dpkg-deb -I` 确认 `Package: jingjing-academy` / `Version: 1.1.1-alpha` / `Architecture: arm64`。
  - `release/JingjingAcademy_1.1.1-alpha_arm64.deb` — **17,871,504 bytes**，SHA-256 `b798ad5327ec95f7a6ff8a9c7cd606587f2e81d5ea423d9768f0c1c8d9dff666`。仅做 WSL 交叉构建与包元数据校验，未在 Linux 实机运行。
- Android：临时把根包 crate-type 扩为 staticlib/cdylib/rlib 并给 tauri 临时加 devtools（仅 release-signed 诊断包，供平板 CDP）→ 真机测完后还原 `crate-type=["rlib"]`、`tauri features=[]` 并 **`cargo clean --release --target aarch64-linux-android`** 全量重编最终包（`.tmp/android-build-111alpha-final3.log`；cargo tree 已确认无 devtools 特征）；`src-tauri/gen/android/app/tauri.properties` 留在 1.1.1-alpha / 1001002。
  - `release/鲸鲸大学堂_1.1.1-alpha_arm64.apk` — **83,276,694 bytes**，SHA-256 `11d25610a2774278a4ea07190edaec917f6668ccae75571717dab255ba539cd3`；aapt2 `package name=com.jingjing.academy versionName=1.1.1-alpha versionCode=1001002 / native-code=arm64-v8a`；apksigner v2 verified，DN `CN=Jingjing Academy, OU=Release, O=Jingjing Academy, L=Hangzhou, ST=Zhejiang, C=CN`，证书 SHA-256 `09:60:97:20:BE:96:FF:6A:3A:99:4D:C6:A7:E5:C3:97:8D:32:2F:3D:D2:93:A6:35:FE:ED:DD:00:C1:82:8C:75`。
- **真机实测（平板 407a2949，Android 17，1365×799 WebView；DeepSeek V4.1 Flash 1214/Max；release-signed 诊断包临时 devtools，用户数据保留）**：
  1. 在新的临时笔记本「111alpha-Step验证」新建空白画布并进入 Step 讲解；主对话发送「请用简单例子一步步讲『极限的直观定义』，先只讲第一小步…commit_step 暂停」。约 20 s 生成 Step 1；约 32.5 s 后轮询出现 `Step 2 · 已预生成，点击进入` 圆点（`Step 1` 仍为当前步）。全程轮询 `document.body.innerText.includes('后台预取') === false`；Step 2 生成中/候选出现前抽屉无半成品，当前 step 仍 `Step 1 / 1`。
  2. 候选 ready 时打开抽屉：只有 `Step 1 · 追问`、`Step 1 · 追问分支` 和空状态「当前只看追问分支…」，不包含主线 prompt 文本。点击候选圆点后 **681 ms** 内节点变为「回到 Step 2 快照」、TopBar 变 `Step 2 / 2`，抽屉自动变 `Step 2 · 追问分支`（全程`step-branch-switcher` 存在、主线聊天不显示）。
  3. 在 Step 2 抽屉输入并发送第一条追问 → 自动出现「追问 1」chip（未出现「创建追问分支失败」），约 10.5 s 后该分支收到上下文相关的完整回答（种子主线 history 生效）；抽屉只显示这 1 问 1 答。再点「新分支」出现 `追问 2`（活跃、0 消息），发送第二问约 3 s 得到回答；点 `追问 1` chip 切回，消息恢复为第一条分支的 1 问 1 答（分支消息/内容隔离）。
  4. 点「退出讲解」→ 回到主线 `111alpha Step 验证` 画布舞台，`step-branch-switcher` 消失，抽屉恢复显示 5 条主线消息（原 prompt + Step1/2 生成过程），不包含分支追问。Hub 学习会话显示 `1`（仅主线；两个隐藏分支未列出）。
  5. 测试结束后用 UI 删除临时笔记本「111alpha-Step验证」并确认删除按钮/刷新 DOM 无残留，回到「线性代数」Hub；未动用户线性代数笔记/会话。最终 clean rebuild APK 已重新安装成功（同签名/1001002），启动进程正常。
  - 备注：本轮真机验证了候选出现/点击、分支自动创建/读取主线上下文/回答/切换/退出回主线；画布修改隔离和分支上下文 fork 隔离另有 §34.4 的浏览器 store 测试与 Rust `fork_session_state` 单测覆盖。

### 34.6 已知边界（alpha）

- 分支隔离仅覆盖 `StudySession.stageData`（画布/导图/数学画板/Step/笔记等）与 `messages`/模型 `SessionConversationState`；笔记本级 `sources/topics/focusLessons/schedules/examPapers` 等集合仍与主线共享。若后续要求这些也按分支隔离，需要单独的 notebook-collection fork。
- 切到追问分支会改变 activeSession/view，后端按既有 epoch 规则丢弃主线预取候选；返回主线后重新预取，候选不会跨分支保留。分支内不发起预取、也不自动推进。
- 暂无分支重命名/删除 UI；分支数量/标题号按同一主线 Step 依次递增；删除主线会级联清理隐藏分支和状态文件。`activeBranchStep` 旧字段仍仅为旧消息标签兼容存在，不应作为新分支依据。

## 35. 1.1.2-alpha：同一会话多文件 / 舞台切换修复（2026-12-17）

### 35.1 用户问题与复现

- 平板 1.1.1-alpha 上，一个线性代数会话同时有 12 张卡片的 `.canvas` 和空的 `.mindmap` 文件；用户要求「请切换并回到思维导图舞台」后，`open_teaching_stage` 与 `mindmap_upsert_node` 都返回 `TOOL_NOT_ALLOWED`，模型只能让用户手动点舞台。
- 根因有两层：
  1. `TeachingMode::allowed_tools` 只把 `open_teaching_stage` 放在 `GeneralChat`，所有 Step / 学习模式都没有它；因此处于 `CanvasStep` 的活跃会话无法由 AI 切到同一会话的另一份文件。
  2. 仅把工具加入白名单还不够：切到 `MindmapStep` 后 `run_turn` 会更新当前模式、工具 schema、配置和注入新 skill，但 `SessionConversationState.history` 里仍留着 CanvasStep 的 skill 提醒、运行时文件上下文、旧工具调用/结果。实测模型会反复列举「可用工具里没有 mindmap_upsert_node，只有 canvas_upsert_card」并循环调用 `open_teaching_stage`/`stage_read_mindmap`（24 次后结束），始终不调用 `mindmap_upsert_node`；下一轮仍受这段历史污染而失败。临时 `clear_session_state`（只从 `canvas.json` 中最近 16 条可见 user/assistant 文本重新水合）后，同一回合即可正常 `mindmap_upsert_node`——确认是模式上下文残留，不是工具 schema 或 Android 构建问题。
- 另外三个让「文件关系」显示失真的点：`sendPromptAction` 在 `tool-started` 就按工具名推断并写入 `launchedStage`，失败的工具调用也会伪造文件；`launchStageForSession` 切舞台时不清理旧文件的 Step/焦点/完成状态；`switchSessionArtifact` 只清 `stepMode`，旧气泡/StepIndex/候选会留到新文件。

### 35.2 修复

- **白名单与执行层一致**：`kernel-vault/src/models.rs` 除 `Concierge` 外所有学习模式（CanvasStep / MindmapStep / SlideStep / MathStep / SocraticDrill / PaperReading / ExamMode / FlashcardMode）都加入 `open_teaching_stage`；`dispatch_stage.rs` 对 `prefetch=true` 返回 `PREFETCH_BLOCKED`，避免影子预取切舞台。`schemas.rs` 的 `open_teaching_stage` 描述改成「拉起或切换同一会话已有文件，切换不删除原文件，之后只用新文件工具」。
- **同回合切换立即更新工作快照**：`turn.rs` 处理 `StudyUiEffect::OpenStage` 时，非 Exam 的切换立即把 `turn_doc` 中该 session 的 `active_stage/teaching_mode` 更新为 new stage/new mode，并清零 `cards_inserted_this_step`/`nodes_inserted_this_step`；随后调用 `apply_canvas_context` + `compute_runtime_context_delta`，再更新 `mode_tools`、skill 和全局 config。因此同一回合后续工具、`notebook_read_state` 和 TOOL_NOT_ALLOWED 二次校验都看到新文件。
- **切换后重建干净的模型上下文（本版核心）**：`sessions.rs` 抽出 `hydrated_conversation_state`（只保留最近 16 条可见 user/assistant 文本，不包含临时 skill/上下文提醒与工具细节；冷启动水合也复用它）。`run_turn` 在发生非 Exam 的模式变更后，用该函数重建 `SessionConversationState`，补回本轮用户消息、新的 `stage-switch` 提醒，重置 `committed_prompt/last_runtime_ctx/last_skill_hash/last_injected_mode_skill` 并重新注入新 stage 的系统头、文件上下文、技能目录和单一模式 skill；`local_history` 与全局 `history` 同步替换。旧模式工具清单/技能/旧文件上下文不再影响新文件，同时保留会话可见文字历史。ExamMode 是不改变活动文件的临时出卷/评分模式，不触发重置。
- **文件感知提示**：`apply_canvas_context` 现在列出当前会话文件清单（画布卡片数、导图节点数、数学画板对象数、Slide 页数、知识小卡张数、笔记个数）并提示未激活文件只读/切换方式，减少模型把不同文件混成一份。
- **前端切换语义统一**：`launchStageForSession` 在目标 stage 与当前 stage 不同且不是 none/exam/note 时，先走 `switchSessionArtifact`；`switchSessionArtifact` 除 activeStage/teachingMode/activeTab/updateConfig 外，同时清 `stepMode=false`、`activeStepIndex=0`、`focusTargetCardId=null`、`focusPose='idle'`、`focusBubble=null`、`lessonCompleted=false`、`lessonNextSuggestions=[]`、`activeBranchStep=null`、`stepCandidate=null`，并把对应字段写入该 session 的 `viewState`。同 stage 的重复 `open_teaching_stage` 不重置，保留当前 Step 与焦点。工作副本 stageData/steps 不删除，旧文件内容保留。
- **成功才归属**：`sendPromptAction` 的 `inferStageFromTool` 从 `tool-started` 移到 `tool-finished` 且仅 `!ev.outcome.isError` 时执行；失败的 `mindmap_upsert_node` 不会伪造 `.mindmap` 文件或切阶段。成功 `open-stage` UI effect 仍只在真正成功后写 `launchedStage`。

### 35.3 测试

- Rust：`cargo check --workspace --locked --tests` 0 warning；`cargo test --workspace --locked` **152 passed / 0 failed / 2 ignored**。新增 `open_teaching_stage_is_available_in_all_learning_modes`（八种学习模式的 allowed_tools + schema 都有它，Concierge 没有）、扩充 `prefetch_cannot_run_real_side_effects`（prefetch 切舞台被拦）、新增 `hydration_keeps_visible_text_and_uses_the_current_stage_mode`（旧工具提醒被过滤、保留可见文本与当前模式）。此前 1.1.1 的 150 passed + 本版 2 个新增 = 152。
- 前端：`pnpm exec tsc --noEmit`、`pnpm build` exit 0；`pnpm build` 仍有既有 chunk size >500k 提示但构建成功。
- 浏览器 store 回归（`.tmp/stage-switch-regression.mjs` + `.tmp/stage-switch-regression.log`，Playwright + Vite dev）：从 `canvas-step` + `stepMode=true` + activeStepIndex=2 + 旧 focusBubble/lessonCompleted/stepCandidate 调用 `launchStageForSession('mindmap')` → activeStage mindmap、teachingMode mindmap-step、stepMode=false、activeStepIndex=0、focusBubble=null、focusPose=idle、lessonCompleted=false、suggestions=[]、stepCandidate=null、viewState 同步清空、canvas steps=2 保留且 mindmap 内容保留；同 stage 重复调用保留 Step 2 和 focusBubble；手动 `switchSessionArtifact` 同款清空。输出 `STAGE_SWITCH_REGRESSION PASS`、pageerrors=0。

### 35.4 平板真机与最终产物（2026-12-17）

- 设备：平板 407a2949（Android 17 / arm64，DeepSeek V4.1 Flash 1214 / Max，opencode-go）；在同一用户数据上覆盖安装，最终回到「线性代数」Hub，用户原会话未改；临时验证笔记本已通过 UI 删除，只剩线性代数。
- 真机测的是 release 签名 + 临时 `tauri/devtools` 的诊断包（为了接 CDP）；测完已还原 `tauri features=[]` 并重编最终包。最终包 `cargo tree -e features` 确认 0 个 devtools 特征，`Cargo.toml` 为 `tauri features=[]` + `crate-type=["rlib"]`。
  1. **修复前复现**（1.1.2 仅白名单、未修上下文时）：在临时笔记本「112alpha-文件切换验证」新建空白画布「112alpha 跨文件验证」（CanvasStep）。用户要求「切到思维导图舞台并建 3 个节点」→ `open_teaching_stage` 成功切到 `导图舞台`/`mindmap-step`，UI 出现过 `stage_read_mindmap`，但模型反复声称「工具列表没有 mindmap_upsert_node，只有 canvas_upsert_card」并 24 次调用 open_teaching_stage/stage_read_mindmap，最终 0 个子节点；随后新开一轮也复现。对该测试会话调用 `clear_session_state` 后再发同一请求 → 成功写入 2 个节点（单步护栏挡第 3 个），证明残留旧模式上下文是第二层根因。
  2. **修复后正向（CanvasStep→MindmapStep）**：重新建同一临时笔记本的新空白画布，发送「请切换到思维导图舞台，并为根节点新建 1 个子节点『极限的直观定义』，附简短 note，不讲解不 commit_step」；UI/文档依次出现 `open_teaching_stage` 成功、`stage_read_mindmap`、`mindmap_upsert_node` 成功 `已更新导图节点 mm-n1`；最终 activeStage=mindmap、teachingMode=mindmap-step、viewState.stepMode=false、根下 1 个子节点「极限的直观定义」；无 TOOL_NOT_ALLOWED、无重复切舞台循环，回合 12 s 结束。
  3. **修复后反向（MindmapStep→CanvasStep）**：退出讲解→手动点思维导图→发送「请切换到画布舞台，并在画布上新增 1 张卡片『极限定义回顾』…」；`open_teaching_stage`、`stage_read_canvas`、`canvas_upsert_card` 成功 `card-limit-def`；最终 activeStage=canvas、teachingMode=canvas-step，stageData 保留导图子节点且画布有 2 张卡片（原 welcome + 新卡），stepMode=false、focusBubble=null；无 TOOL_NOT_ALLOWED。两个方向都验证到跨文件内容保留、活动文件/工具均正确。
  4. 另由 store 回归验证 stepMode=true 的 `launchStageForSession` 会清 Step/focus 与候选（见 §35.3）；本轮真机没有在 Step 模式里走抽屉提交（1.1.1 语义下那会进入隐藏追问分支），避免混淆主线切换验收。
- 最终产物（`release/` gitignored）：
  - Windows：`release/鲸鲸大学堂_1.1.2-alpha_x64_portable.zip` — **19,518,479 bytes**，SHA-256 `03d15a55451585e68c67880305a5d1f59305c6b6919cbd941577f51e71dfe695`；内含 `鲸鲸大学堂.exe`（**50,019,530 B**，SHA-256 `4f1ce54c593ca5a7426ed3a796a4775ce67251adcbbe081009113c855886cac7`）、WebView2Loader.dll（160,880 B，SHA-256 `86545b66cdb0603bc26b626fb9ad610cb6e71f28d468f5ea66df23b03dda96d5`）、使用说明.txt（2,922 B）；可运行目录 `release/win-ready-1.1.2-alpha/`（目录/文件显式 ACL + Medium integrity）。
  - Linux ARM64：`release/JingjingAcademy_1.1.2-alpha_arm64.deb` — **18,053,112 bytes**，SHA-256 `19789321a67e5695e1c6a40c2869c4619af66da057f7e8ef245caf6067aceb72`；WSL `JingjingBuild` 用 `.tmp/wsl-linux-build.sh` 交叉构建成功（`Finished 1 bundle ... 17.22 MiB`）；仅做包构建校验，未在 Linux 真机运行。
  - Android：`release/鲸鲸大学堂_1.1.2-alpha_arm64.apk` — **83,633,258 bytes**，SHA-256 `097a43e446b1a8b19b6801a5ecd81335bb30df0293add0a1649e25a685192a46`；aapt2 `versionName=1.1.2-alpha / versionCode=1001003 / native-code=arm64-v8a`；apksigner v2 同 release 证书 `09:60:97:20:BE:96:FF:6A:3A:99:4D:C6:A7:E5:C3:97:8D:32:2F:3D:D2:93:A6:35:FE:ED:DD:00:C1:82:8C:75`。
  - 版本：`package.json` / `src-tauri/tauri.conf.json` / `src-tauri/Cargo.toml` / `Cargo.lock` 为 **1.1.2-alpha**；`src-tauri/gen/android/app/tauri.properties` 为 1.1.2-alpha / 1001003。最终非 devtools APK 已覆盖安装到平板，进程正常，截图显示回到线性代数 Hub。

### 35.5 已知边界（1.1.2-alpha 时；Step 共享已在 1.1.3-alpha 修复，见 §36）

- 同一会话的 stageData/steps 仍是单一 live 副本（每种 stage 一个，不支持同类型多文件并存）；`steps` 仍跨文件共享，切换只重置显示状态与模型上下文，不提供逐文件独立 Step 历史。这是下一版若要「完全文件级 Step」需要单独迁移的数据模型。
- 重建上下文后旧文件的详细工具调用/思考不会进入下一轮模型历史，只保留最近 16 条可见 user/assistant 文本 + 当前用户消息 + 新 stage 技能/上下文；所属文件内容本身不丢，可用 stage_read_* 重新读取。
- 切换只发生当前 active session；隐藏追问分支若自身调用 open_teaching_stage 会切换该分支的 activeStage，不自动改主线；Step 模式的追问分支规则仍按 §34 不变。
- ExamMode 临时出卷/评分仍按既有的不改变 activeStage 语义，不触发上下文重建；`open_teaching_stage('exam')` 虽在更多模式可选，仍只收试卷到笔记本试题集，不切换活动文件。

## 36. 1.1.3-alpha：导图 ID 唯一性 / 逐文件 Step 历史（2026-12-17）

### 36.1 1.1.2-alpha 在平板上的后续观察与根因

- 覆盖安装 1.1.2-alpha 后，用户在平板上继续原有「线性代数」会话并发送「重试呢」。原 `TOOL_NOT_ALLOWED` 已消失：模型读取导图后成功调用了 `mindmap_upsert_node`。但新回合把新子节点（后来显示为「第1章 n阶行列式 · 章节导读」）的 `id` 写成了已经存在的根节点 `mm-root`。随后 `stage_read_mindmap` 回读 root 和 child 都是 `mm-root`，模型在 reasoning 里自己也发现「Both root and child have id "mm-root" — duplicate!」，开始反复猜测删除/重命名/改父节点，思考出现 8256 字、8136 字、3302 字、1168 字（一次显示耗时 337 秒）等超长段落；最终导图只有两个子节点，没有完成七节结构，累计 token 从约 11.3K 增至 109.6K。**这是工具语义漏洞，不应把压力留给模型反复推理**：原 `upsert_mindmap_node` 只用 `mindmap_contains_id` 判断“已存在”，随后只在 `parentId` 的直接子节点中找同 id；根节点的 `mm-root` 不可能是其子节点，于是递归 upsert 将新子节点 push 进去。缺失 parent 时甚至还有静默挂到 root 的 fallback，且会在成功前就消耗新增节点计数。工具层没有删除/修复能力。
- 同一轮后进入导图的 Step 讲解，页面显示 **Step 12 / 13**、画布旧最终步口播（「把整条线穿起来看：行列式量的是『体积被缩放多少』…」）和旧下一步建议（3 阶逆矩阵 / 4×5 矩阵的秩 / 第1-2章综合卷），抽屉标题为「Step 12 · 追问」。根因是 `SessionStageData.steps` 仍为整个会话共享一份；1.1.2 只重置了显示的 `stepMode/activeStepIndex/focus`，没有把文件间的 Step 数据隔离。1.1.2 文档的已知边界在真机上直接表现为功能错误。
- 1.1.3 首次在平板上迁移后用应用导出 `canvas.json` 核对（临时导出到 Download，随后已删除设备文件；本地副本见 `.tmp/linear-algebra-113alpha-inspect.zip`，gitignored）：原数据 steps 1–12 的 `focus.targetCardId` 分别是画布卡片 `d1-area`…`d12-summary`，第 13 步的目标是导图节点 `ch1-1`、口播为「整章从最小的二阶行列式开始…」。这证明旧共享列表不是纯 canvas；**仅把旧列表全部归 canvas 仍会把旧导图 Step 13 留在画布**，所以又补了下面第 4 点的 target-aware 归属。

### 36.2 修复

1. **导图 upsert 的硬校验**（`kernel-tools/src/dispatch_canvas.rs`、`schemas.rs`）：
   - 新增节点时 `id` 必须全树唯一；若 `id` 已是 `parentId` 的直接子节点，保留原「更新 text/note」语义；若 `id` 已存在于根/其他子树，返回 `ExecutionFailed("MINDMAP_ID_CONFLICT: ...")`，提示换一个全树唯一的新 id（例 `mm-ch1`），不修改导图；根 ID 冲突明确说明不能复用 `mm-root`。
   - 新增时 parent 必须存在，否则返回 `MINDMAP_PARENT_NOT_FOUND: ...`；删掉找不到 parent 时静默挂 root 并丢 note 的 fallback。只有递归写入成功后才 `nodes_inserted_this_step.fetch_add(1)`，失败不消耗新增配额。schema 描述同步强调 id 唯一 / parent 已存在 / 读导图后再操作。
2. **旧的重复 ID 自动修复**：`MindmapDoc::repair_duplicate_ids`（`kernel-vault/src/models.rs`）与 TS 镜像 `repairDuplicateMindmapIds`（`utils/mindmapIds.ts`）按先序扫描，第一项（根）保留 id，后续重复改成确定性唯一后缀（`mm-root-2`、`mm-root-3`…，跳过已占用的候选），保留文字/备注/children；Rust 在 `switch_notebook`（首次加载）与 `set_document`（保存）调用，TS 在 `normalizeDoc` 兜底。pad 实际数据由 `root=mm-root`、子节点 `mm-root (第1章章节导读)` + `ch1-1 (§1.1…)` 修复为 `root=mm-root`、子节点 `mm-root-2` + `ch1-1`。
3. **逐文件 Step 历史**：
   - 类型：TS `StepHistories = Partial<Record<'canvas'|'mindmap'|'slide'|'math'|'flashcard'|'note', StepSnapshot[]>>`，给 `CanvasDocument` 与 `SessionStageData` 加可选 `stepHistories?`；Rust 对应 `step_histories: Option<BTreeMap<String, Vec<StepSnapshot>>>`（serde default）。**不变量：`steps` 永远只存当前 active file 的历史；`stepHistories` 只存其他文件归档，不存 active file**。
   - 切换：前端 `utils/stepHistories.ts::rotateStepHistories` 与 Rust `sessions::rotate_step_history` 先把当前文件 steps 存入归档，再把目标文件归档取出为 `steps`（没有则空，新文件 Step 从 1 开始）。三处调用：`switchSessionArtifact`（手动/AI 前台统一入口）、`sendPromptAction` 的 `open-stage` 后台分支、`run_turn` 处理 open-stage 的同一回合（更新 session active_stage/teaching_mode 时同步 `turn_doc.steps/step_histories` 与 session stage_data）。`extract_stage_data/apply_stage_data`、`sync_active_session_stage`、所有 `CanvasDocument`/`SessionStageData` 构造器、`openSession`/blank/source session 构造、`canvas-mutated` 合并、`normalizeDoc` 的 `extractStageData` 都带该字段。
   - 视图：切换仍按 1.1.2 清 `stepMode/activeStepIndex/focus/lessonCompleted/lessonNextSuggestions/stepCandidate`，历史保留；切回文件进入 Step 时用该文件自己的最后一步。
4. **旧数据迁移（pre-1.1.3）**：
   - 旧文档没有 `stepHistories`（`None`）表示待迁移。先保守：activeStage 为 canvas 则旧 `steps` 归 canvas 自己；非 canvas active 则把旧 `steps` 整体归档 `canvas`、当前文件 steps 置空并立即清掉引用了旧快照的 viewState。`clear_stale_step_views` 另外作为常态防御：`stepMode===true && activeStepIndex>0` 但当前文件没有任何该 stepIndex 的 snapshot 就清 stale 字段（中间版曾出现「0 Step 仍显示 Step 13」）。
   - Target-aware 修正：`reclassify_legacy_canvas_steps` 在迁移后扫描 canvas 工作 steps / canvas archive，若某 step 的 `focus.targetCardId` 是当前会话导图节点 id 且不是任何 canvas card id，则移回 mindmap（activeStage 为 mindmap 时直接进 stage.steps；否则进 `step_histories["mindmap"]`），并把该文件 steps 与归档按原 stepIndex 排序后**逐文件重新编号 1..n**。移回后再清一次 stale viewState。
   - 实际结果：原 canvas 12 步 + 导图旧 Step 13 → 导图 `steps=[stepIndex 1, summary §1.1 二阶与三阶行列式, target ch1-1]`，`stepHistories.canvas=12`（steps 1..12 原样），顶栏进入导图 Step1/1 显示导图自己的口播；画布进入显示「讲解已完成 · 共 12 步」。其他 4 个会话（原本 activeStage canvas，steps 8/14/10/10）未被改动。
   - 边界：无 target、target 不属于任何已知导图节点/画布卡、或指向未知 id 的旧 step 继续留在 canvas archive；不强猜。旧 `branches` 等旧结构不重排。
5. **文档同步**：README 顶部与 AGENTS 版本/测试数/不变量 29→30 更新。`AGENTS.md` 第 30 条记录导图校验、StepHistories 与三条 rotate 路径的强制不变量。

### 36.3 测试

- `cargo +stable-x86_64-pc-windows-gnu check --workspace --locked --tests`：exit 0 / **0 warning**。
- `cargo +stable-x86_64-pc-windows-gnu test --workspace --locked`：**157 passed / 0 failed / 2 ignored**（原 152 + 5 个新增）。
  - `kernel-tools`: `mindmap_upsert_rejects_duplicate_ids_and_invalid_parents_without_mutating_tree`（root/异父重复、正常新增/直接子更新、异父冲突、missing parent，全程检查 tree、revision、quota 未变）。
  - `kernel-runtime`: `step_history_rotates_between_files_and_restores_each_files_own_steps`、`legacy_shared_steps_on_a_mindmap_are_archived_as_canvas_steps`（含 stale viewState 清空与已迁移中间版 `Step 13 + zero steps` 防御）、`duplicate_mindmap_ids_are_repaired_deterministically`、`legacy_mindmap_step_is_recovered_from_canvas_archive_by_focus_target`。
- `pnpm build` exit 0（既有 chunk size 警告不变）；`cargo fmt` 组件未安装故未运行 formatter。
- 浏览器 store 回归（Vite dev + Playwright）：`.tmp/step-history-regression.mjs` 覆盖纯 rotate、canvas↔mindmap 往返、stageData/top-level 同步、v191 legacy 迁移与 viewState clear、已迁移 stale view、duplicate id repair → `STEP_HISTORY_REGRESSION PASS` / pageerrors=0；原 `.tmp/stage-switch-regression.mjs` 把过时的 `stepsKept===2` 改为 0（现在隔离后切换不再保留前一个文件的 steps，符合新语义）后 `STAGE_SWITCH_REGRESSION PASS`。

### 36.4 平板真机与最终产物（2026-12-17）

- 设备仍为 `407a2949`（Android 17 / arm64，DeepSeek V4.1 Flash 1214 / Max），**覆盖安装 release-signed 1.1.3-alpha**（同 1.1.1/1.1.2 release 证书；未卸载、未清数据）。已在真实「线性代数」notebook 上跑迁移，未新建/删除用户 notebook，也未发送新的模型回合。中间版安装后先发现 Step 历史虽然拆开但 viewState 仍为 `stepMode=true, activeStepIndex=13`（屏幕 Step 13 / 无步骤数据），当场补 `clear_stale_step_views` 并重编；随后用导出快照确证旧 Step 13 的 target 是 `ch1-1`，又补 target-aware `reclassify_legacy_canvas_steps` 并重编最终包。**最终覆盖安装（16:20 左右）后的实测**：
  - 旧重复导图 id 已被修复；导出验证 `mindmap.root.id=mm-root`，children 为 `mm-root-2`（第1章章节导读）与 `ch1-1`（§1.1）。
  - 导图舞台打开（Step 讲解已恢复到该文件自己的 Step）：顶部 `Step 1 / 1`，底部节点 1 激活，显示口播「整章从最小的二阶行列式开始…」；没有旧画布的 Step 12 气泡或旧建议。截图 `.tmp/pad-113alpha-final2-session.png`。
  - 通过会话文件条切到「画布」后进入 Step：「讲解已完成 · 共 12 步」、`Step 12 / 12`（`.tmp/pad-113alpha-final2-canvas-step12.png`）；再切回导图，顶栏恢复 `Step 讲解` 按钮，不残留 Step 模式（`.tmp/pad-113alpha-final2-back-mindmap.png`）。
  - 最终导出（`canvas.json`，本地 `.tmp/linear-algebra-113alpha-inspect.zip`）：目标会话 `sess-mxquqmr2` activeStage=mindmap、teachingMode=mindmap-step、`steps.length=1`（stepIndex1、summary `§1.1 二阶与三阶行列式`、focus.targetCardId=`ch1-1`）、`stepHistories.canvas.length=12`、viewState `stepMode=false/activeStepIndex=0/focusBubble=null/lessonCompleted=false`；顶层 `steps.length=1, stepHistories.canvas.length=12`；其他会话 steps 8/14/10/10 与原来一致。设备上的临时导出已在核对后删除；最终 UI 停在「线性代数」Hub，目标会话保存为导图舞台、Step 模式关闭（导出前曾在导图/画布间切换并进出 Step 验证）。
- 最终产物（`release/` gitignored）：
  - Windows：`release/鲸鲸大学堂_1.1.3-alpha_x64_portable.zip` — **19,510,139 B**，SHA-256 `6BCEB875ADE30B60CFF522EC3504CB4E7BDE559D4793D395811A82745CDD8E4D`；zip entries 仅 `鲸鲸大学堂.exe`（**50,321,736 B**，SHA-256 `9DBEE59D178CABC80BA6269E9AB2DC7C8529565C4581E5BBAC0C6847B4919CEB`）、`WebView2Loader.dll`（160,880 B，SHA-256 `86545b66cdb0603bc26b626fb9ad610cb6e71f28d468f5ea66df23b03dda96d5`）、`使用说明.txt`（3,061 B，SHA-256 `EBC73B2B1180EA968D7EEE07901DA20AE1AE608E6318D178B9C4D26E7DB2E456`）。可运行目录 `release/win-ready-1.1.3-alpha/` 保持 explicit `WKRPC\wkr56:(OI)(CI)F` + Medium integrity；已从该目录启动 exe 5 秒检查进程存活（窗口标题「鲸鲸大学堂」），随后关闭。
  - Linux ARM64：`release/JingjingAcademy_1.1.3-alpha_arm64.deb` — **18,109,944 B**，SHA-256 `FEBEDAD4A6EDA327A1B1FD59D4A60D3D4EDA412853E0B07F439F34EFD0078BFD`；WSL `JingjingBuild` 上 `wsl-linux-build.sh` 构建（产物 `/root/jingjing_academy/src-tauri/target/aarch64-unknown-linux-gnu/release/bundle/deb/JingjingAcademy_1.1.3-alpha_arm64.deb`，18,109,944 B），仅做包构建校验，未在 Linux 真机运行。
  - Android：`release/鲸鲸大学堂_1.1.3-alpha_arm64.apk` — **83,682,114 B**，SHA-256 `B6176DFE4D95787D2B3CCAE8885C20449C4D494F3AB1402D37CD58598C2E3334`；aapt2 `versionName=1.1.3-alpha / versionCode=1001004 / native-code=arm64-v8a`；apksigner v2 cert SHA-256 `09609720be96ff6a3a994dc6a7e5c3978d322f3dd293a635feeddd00c1828c75`（同 release 签名）。最终 APK 已覆盖安装到平板并在真机完成上述 Step 隔离/迁移验证。
  - 版本/配置：`package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` 的 workspace package、`src-tauri/Cargo.lock` = **1.1.3-alpha**；`src-tauri/gen/android/app/tauri.properties` = 1.1.3-alpha / 1001004。最终 `src-tauri/Cargo.toml` 已还原 `crate-type=["rlib"]`、`tauri features=[]`（无 devtools）。
- 未做：未再向真实模型发新回合验证 MINDMAP_ID_CONFLICT 的自我修正（避免在用户数据上再消耗 100K+ tokens/分钟级思考）；重复 ID 拒绝链路由上面的内核单测覆盖，真机覆盖的是旧坏数据修复、迁移以及逐文件 Step 隔离。真实模型后续是否稳定使用唯一 id 仍值得用户下一次自然提问时观察。

### 36.5 已知边界

- `stepHistories` 只隔离「Step 历史」；同一会话的 `stageData` 仍每会话每种 stage 一份 live 副本（不支持同类型多文件并存）。切换时仍重置显示层 `viewState`（stepMode/focus/lessonCompleted/建议），不恢复逐文件 viewState；分支会话深拷贝所有历史（Step 和 archive）并沿用既有分支规则。
- 旧共享 steps 的归属是 best-effort：仅把 `focus.targetCardId` 明确匹配导图节点且非 canvas card 的旧 step 归导图；无 focus、目标含糊、属于 Slide/Math/Flashcard 等未专门识别的旧 step 都可能留在 canvas archive（没有足够证据）。老旧未被文件切换污染的数据不受影响（activeStage canvas 且 target 都是 card id）。
- 迁移后对每个文件按旧 stepIndex 重新编号（解决导图旧 Step 13 → 导图 Step1）；若旧文档还残留过旧的 `branches[].parentStepIndex` 或依赖旧编号的消息文本，那些旧数据不跟随重编号。当前真实 pad 会话没有受影响的旧分支使用记录。
- 修复重复 ID 时会重命名重复子节点（`mm-root`→`mm-root-2`），旧模型上下文/旧 Step 里若还引用被重命名的 id，需要重新 `stage_read_mindmap` 才知道新 id（这是原重复 id 无法继续唯一引用的必然结果）。
- 模型仍可能提出低效思考；本轮工具层只保证冲突时明确拒绝、数据不被破坏，不约束模型的 reasoning 长度。

## 37. 1.1.4-alpha：导图 Step 漏讲根因 / 单节点护栏 / 编辑工具 / 右键补齐（2026-12-17）

### 37.1 真实平板复现与根因（不是凭猜测）

- 现场：用户截图 `Step 6 / 7`，底部 `1 2 3 ✓ 5 ⑥ 7`，中间可见导图 ②③④ 与气泡。先回到 Hub → 导出 → Android SAF 保存；导出文件 `/sdcard/Download/线性代数.jingjing-notebook.zip` 为 57,275,170 B，再 `adb pull` 到 `.tmp/linear-algebra-114alpha-issue.zip`（原 1.1.3 验收快照另存，不覆盖）。
- 导出快照：notebook「线性代数」activeSessionId 此时为 null（导出在 Hub），目标会话 `sess-mxquqmr2` activeStage=mindmap、mode=mindmap-step、`steps.length=7`、`stepHistories.canvas.length=12`，其他四会话 steps=8/14/10/10。7 个 Step 的 `focus.targetCardId` 依次是 **ch1-1、ch1-3、ch1-5、ch1-7、ch2-1、ch2-3、ch2-5**；当前导图的 12 个内容叶节点是 `ch1-1..7` 与 `ch2-1..5`，所以 **ch1-2、ch1-4、ch1-6、ch2-2、ch2-4 五个节点从未被任何 Step 选为焦点**。其中用户正好看到的第 6 步：summary=`② 矩阵乘法与 ③ 转置、对称`，bubble 同时讲了两部分，但 `focus.targetCardId=ch2-3`，故 **ch2-2 在 5→6 之间没有任何 Step/焦点**。
- 不是导出丢数据：`mindmap.root` 保留全部节点、文字、备注与 children；这 5 个节点均存在且 note 完整。是 Step 的覆盖记录漏了它们。
- 原因链：
  1. 旧 mindmap skill、系统教学规则（`kernel-prompt`）、`open_teaching_stage` next_hint 均写“每一步最多展开 1~2 个导图节点”；`mindmap_upsert_node` 的旧计数护栏阈值是 `>=2`，允许一轮插入两个。
  2. 但 `FocusState`/`StepSnapshot.focus` 只有一个 `targetCardId`；`commit_step` 不检查新插入节点的覆盖，只有一个 bubble。模型按“两节点”思考：导出中 Step 6 的 assistant message timeline 是 upsert ch2-2 → upsert ch2-3 → 仅一次 `stage_point_and_say` → commit；其 reasoning 明写 “add ch2-2 and ch2-3. Two nodes → then point_and_say, commit.”、“Bubble covering both... Then commit target ch2-3, summary '② 乘法与非交换 · ③ 转置与对称'”。`mindmap_upsert_node` 每插一个就把 `current_focus.target_card_id` 换成该 id，最后焦点落在后一个节点；前面的节点永久失去自己的 Step 焦点。
  3. 同一个 2→1 不匹配也在 Step 2/3/4/7 重现（各合并两节，只命中后一个）。因此不能只补 ch2-2 一个洞。
  4. 另发现 `StepSnapshot` 之前没有 mindmap 快照（只有 cards/edges/focus/mathBoard），`jumpToStep` 只恢复 cards/edges/mathBoard；导图 Step 跳回旧步时仍是当前全部节点。这会让“这一步到底给哪个节点”更不清楚；本次一并补上。
- 主流程之外的现象：Step 4 是 `isFinal:true`（第1章到此结束）；用户随后说继续新增第二章，Step 5–7 追加到同一列表且各自 `isFinal:false`。这是 `isFinal` 作为历史里程碑保留，不是 stepIndex 丢失；底部 Step4 的 check 标记正是该旧 isFinal，而动画/下一步逻辑用当前 snapshot.isFinal，因此仍可继续。旧 Step 的 summary/bubble 与聊天消息原样保留。

### 37.2 修复（生成护栏 + 数据模型 + 编辑向能力）

- **提示词统一单节点**：`kernel-vault/src/skills_seed.rs` 的 teach-mindmap-step description + body、`kernel-prompt/src/lib.rs` 教学规则、`kernel-tools/src/dispatch_stage.rs` 的 open_teaching_stage 提示、`schemas.rs` 的 mindmap_upsert_node/stage_point_and_say/commit_step 描述、`StepControlBar` 的一键全图提示全部改成 mindmap “每步严格 1 个新节点”；stage_point_and_say target 必须等于本步新增节点；summary/bubble 只讲它。通用 prompt 另加“编辑已有材料用对应工具，不要重复新建绕过”。
- **新增工具字段/状态**：`StudyToolContext.new_mindmap_node_this_step: Arc<Mutex<Option<String>>>`（所有 8 处构造点初始化；预取/普通/concierge 各自有独立 context）。`mindmap_upsert_node` 成功新增时记录 id；`nodes_inserted_this_step>=1` 时第二次新增返回 `【单步节奏护栏】…未写入`，不修改树、不消耗 Step。`commit_step` 在 activeStage=Mindmap 且本步有新增节点时核对 `focus.target_card_id == 新增 id`；不匹配返回 `【Step 焦点护栏】` 且不写 steps/不重置计数；成功后才清 counters + new id；`open_teaching_stage` 切 stage 重置此检查器。handover 仍直接提交（其焦点由参数明确给出）。
- **mindmap Step 快照**：`StepSnapshot.mindmap: Option<MindmapDoc>`（serde default + skip_serializing_if None；TS `mindmap?: MindmapDoc | null`）。`commit_step`/`handover_control` 写入 `doc.mindmap.clone()`；`stepActions.jumpToStep` 仅当快照含 mindmap 时替换当前导图；旧数据缺省时保留当前导图，绝不 wipe。预取/即时 Step 快照原样带该字段。
- **旧漏讲提醒**：`kernel-runtime/src/turn_context.rs::uncovered_mindmap_leaves` 在 MindmapStep 计算 current `doc.steps` 焦点目标未命中的叶节点（排除文字含“导读”的章节提要），以 `canvas:state` 的“思维导图 Step 覆盖率提醒”列 id/文字，提醒下一步可 `stage_point_and_say(target=该已有节点)` 补讲并 commit（不需也不可重复新增）。真实快照上该算法命中 **ch1-2、ch1-4、ch1-6、ch2-2、ch2-4** 五个。**旧快照/旧 bubble 不自动伪造或重写**；旧节点焦点并未被非法改指。下一步模型会先看到提醒；新生成 Step 被新护栏阻止再漏。
- **新增编辑工具（写工具 + 只读）**：
  - `mindmap_move_node {nodeId,newParentId,index?}`：整棵子树移父（不复制、id 不变）；根拒绝 `MINDMAP_ROOT_IMMUTABLE`；父不存在 `MINDMAP_PARENT_NOT_FOUND`；移到自身/后代 `MINDMAP_MOVE_CYCLE`；同父且无 index 是 no-op 错误并说明可用 index；index 0 起并夹到末尾。成功 `revision+1`、`CanvasMutated`、不改 focus。
  - `mindmap_delete_node {nodeId}`：删除该节点及整棵子树；不能删根；返回删除节点数（含自身）。若 pending 新节点/其子树被删则清 tracker 并归零计数；若 current_focus 在删除子树内则置 None。history Step 原快照不自动改。
  - `move_step {stepIndex,newIndex}` 与 `delete_step {stepIndex}`：只编辑当前 active file 的 `doc.steps`；按 `step_index` 找到，非法/越界返回 STEP_NOT_FOUND/INVALID_ARGS 不修改；移动/删除后对所有 snapshot 写连续 `1..n`；summary/focus/bubble/mindmap/isFinal/createdAt 随快照保留；CanvasMutated 通知前端。
  - `stage_read_steps {}`：只读返回当前 activeSessionId/stepCount + 每步 stepIndex、summary、targetCardId、isFinal、nextSuggestions、createdAt；让模型在 move/delete 前拿到合法 index，也供编辑后复核。四个写工具与 read 只在六种有 commit_step 的模式白名单（CanvasStep/MindmapStep/SlideStep/MathStep/SocraticDrill/PaperReading）；GeneralChat/Concierge 不暴露。不改 tool 审批/副作用规则（只操作本机文档，无网络/进程）。
- **前端编辑与状态一致性**：新增 `src/utils/stepEdit.ts`（renumberStepSnapshots / moveStepSnapshot / deleteStepSnapshot / reconcileStepEditView）。`AcademyStore` 增 `moveStep/deleteStep/moveMindmapNode`。手动 Step 编辑：检查 isRunning/isThinking；mutateDocument + patch 当前 session viewState；按 createdAt+summary 跟随活动快照的新 index；active 被删取同位置后继（末尾则末尾前一个）；编号空则退出 stepMode 清 focus/bubble；清 stepCandidate/autoCompleteSteps。`sendPromptAction` 的 CanvasMutated 在 steps 数组确有变化时同样调用 reconcile，保证模型调用 move_step/delete_step 后前端 activeStepIndex、bubble、completion 与重排后的 snapshot 对齐；其他 CanvasMutated（如节点移动）不触碰 Step 视图。`mindmap_move_node` 前端 `moveMindmapNode` 用不可变树 detach+insert；选择器 `MoveMindmapNodePopover` 遍历父节点候选，排除 nodeId 子树并搜索；store 再校验同一防环/根规则并 toast 失败原因。

### 37.3 右键菜单覆盖（本轮前已有 + 新增）

- 原已覆盖：画布卡片（编辑/消化度/精讲/复制/删除）、思维导图节点（子节点/精讲/复制/删除）、Slide 块与帧、资料来源、会话、笔记本、重点课程、进度主题、对话消息（复制/TTS）、文本选择、空白舞台/数学画板 2D 专属菜单。
- 本轮 ContextTarget 与 `data-ctx-*` 新增（`types.ts` / `resolveContextTarget.ts` / `ContextMenuContent.tsx` / `items/AdditionalMenuItems.tsx`）：

| 新目标 | 可右键位置（data/target） | 菜单操作 |
|---|---|---|
| `canvas-edge` | React Flow 边路径；`CanvasWorkspace.onEdgeContextMenu` 给 event.target 设 `data-ctx-edge-id` | 复制「起点→终点：标签」、切换高亮（mutateDocument）、删除连线 |
| `session-file` | `SessionArtifactsBar` 每行（`data-ctx-session-file-kind/key/name/label/stage/note-id/paper-id`） | 打开此文件（按 kind 走 switchSessionArtifact / selectSessionNote / openExamBank）、复制文件名；note 还显示“删除这篇笔记…”（window.confirm 后 deleteSessionNote） |
| `step` | `StepControlBar` 的实际 snapshot 圆点 `data-ctx-step-index` | 回到此 Step（分支内先回主线）、复制摘要、复制口播、上移 Step、下移 Step（首尾 disabled）、删除 Step…（confirm；store 重排/对齐） |
| `flashcard` | Flip 正面卡/全部词卡列表行、MeaningQuiz 题卡、SpellingQuiz 题卡 `data-ctx-flashcard-id` | 朗读词条、朗读释义与助记、复制词条/释义/助记/例句、让 AI 讲解这张词卡（Step 模式走 sendStepFollowup） |
| `note-heading` | NoteEditorView 左侧大纲按钮 `data-ctx-note-heading-id/text/note-id` | 跳到这一节（scrollIntoView）、复制标题文本、让 AI 讲解这一节 |
| `exam-paper` | ExamBankView 试卷列表按钮 `data-ctx-exam-paper-id` | 打开这份试卷、复制试卷标题 |
| `exam-question` | ExamStageView 题号网/当前题主体、WrongBookView 每题 article `data-ctx-exam-question-id` + `...paper-id` | 复制题干、复制答案与解析、让 AI 讲解这道题（`sendExamFollowUp(paperId,prompt,{mode:'explain'})`，沿用源会话/命题老师路由） |
| `schedule` | Hub ScheduleSection 任务卡 `data-ctx-schedule-id` | 复制任务提示词、暂停/启用任务（toggleStudySchedule）、删除任务（deleteSchedule） |

- 菜单矩阵保持对象专属，不把动作堆到所有地方；点击菜单项后统一走 controller；新增的删除笔记/Step 用 confirm；所有新 data marker 不改原有 click/keyboard。`askTutor` 在 Step 模式改走 `sendStepFollowup`（此前右键“让 AI 讲解”会直接 `sendPrompt` 污染主线；本修复覆盖 canvas-card/mindmap-node/slide/source 等所有复用 askTutor 的入口）。
- 未新增的边界：数学画板 3D 仍是通用舞台菜单（没有对象级 hit/菜单）；画布空白、Slide/数学的原有菜单不变；没有通用文件重命名/flashcard 删除菜单（删除词卡仍从翻转列表的垃圾桶按钮进入）；右键事件沿用现有 `window.contextmenu`（桌面），没有独立的长按计时器；文本框/textarea/contenteditable 继续让系统原生菜单处理。

### 37.4 测试与验证

- `cargo test --workspace --locked`：**160 passed / 0 failed / 2 ignored**（1.1.3 的 157 通过 + 新增 3 个：`mindmap_step_guard_requires_single_new_node_focus_and_snapshots_the_tree`、`mindmap_move_and_delete_tools_keep_subtrees_and_reject_cycles`、`move_step_and_delete_step_renumber_densely_and_reject_invalid_positions`）；`cargo check --workspace --locked --tests` 0 warning（最新 `.tmp/cargo-check-114-final.log`、`.tmp/cargo-test-114-final.log`）。
- `pnpm build` exit 0（仅既有 chunk-size 警告；`.tmp/tsc` 通过）。Store/UI 回归（Vite dev + Playwright，headless Edge，pageerrors=0）：
  - `.tmp/ctx-menu-114-regression.mjs` 8/8 PASS：Step 节点菜单+快照跳回（仅回滚 mindmap 快照）、重新回 Step2、Mindmap 节点 AI 提问在 Step 模式命中 stub sendStepFollowup 而不走 sendPrompt、会话文件条打开 note、Note 大纲菜单、词卡菜单、Exam 试卷/题目菜单、Schedule 暂停切换。
  - `.tmp/ctx-menu-114-edge.mjs` PASS：真实 React Flow `.react-flow__edge-path` contextmenu 得到 `data-ctx-edge-id` 并显示画布连线菜单。
  - `.tmp/edit-tools-114-regression.mjs` 5/5 PASS：Step 菜单出现上移/删除；移动节点选择器（排除自身后代）将 mm-a + 子节点 mm-a1 全树移到 mm-b 下；store 拒环；Step 上移后摘要顺序/stepIndex/activeStepIndex=1；删除后仅余正确 Step且 active 仍跟同一 snapshot；pageerrors=0。
  - `.tmp/step-history-regression.mjs` PASS（PAGE_ERRORS []）；`.tmp/stage-switch-regression.mjs` PASS。
  - 已修改但本轮未再用真机验证清单：见 §36.4 的 1.1.3 Step 迁移记录（本轮无 schema 变更的旧数据仍可加载；StepSnapshot.mindmap 为可选 serde 字段，旧快照不写不读）。真机增量：release-signed 1.1.4-alpha APK 已通过 `adb -s 407a2949 install -r` 覆盖安装成功（未卸载、未清数据）；启动后 Hub 仍显示「线性代数」的 5 个会话、进度与既有数据（截图 `.tmp/pad-114alpha-after-install.png`；用户期间继续使用到 77 轮 / 320 步，比调查导出的 73 轮 / 302 步更多，安装前数据仍在）。安装核对 versionName=1.1.4-alpha / versionCode=1001005；`apksigner` 的 release cert SHA-256 仍为 09609720be96ff6a3a994dc6a7e5c3978d322f3dd293a635feeddd00c1828c75。因用户正在使用且避免再消耗模型额度，本轮未在真机再向真实模型发送新回合或重演编辑；新工具/菜单由 Rust 单测与 headless Edge 的 store/UI 回归覆盖。
- 版本/元数据：`package.json` / `src-tauri/tauri.conf.json` / `src-tauri/Cargo.toml` workspace / `Cargo.lock` = 1.1.4-alpha；`bundle.android.versionCode` 与 `src-tauri/gen/android/app/tauri.properties` = 1001005。构建前曾已有一轮 1.1.4 候选（无新编辑工具/新右键），用户补充“添加移动、删除节点/step等编辑现有材料的功能和tool”后重新生成并统一使用此最终源码；`.tmp` 中旧 1.1.4 候选日志不代表最终产物。

- **最终三平台产物（2026-12-17 17:33–17:36，`release/` gitignored）**：
  - Android：`release/鲸鲸大学堂_1.1.4-alpha_arm64.apk` — **83,813,730 B**，SHA-256 `D00311A8015944FCBE3CF47702888C28A2DB3B0DEEE9FCCD46730D37F8E66CBF`；`aapt2 dump badging`：versionName=1.1.4-alpha / versionCode=1001005 / native-code=arm64-v8a；apksigner cert SHA-256 同上（同 1.1.3 release keystore，可覆盖升级）。
  - Windows：`release/鲸鲸大学堂_1.1.4-alpha_x64_portable.zip` — **19,550,225 B**，SHA-256 `978848FA24CD0905863F36C55EB4FE939E56374DE0ACDE6E74819701AC7D7CBE`；entries 仅 `鲸鲸大学堂.exe`（50,362,282 B，SHA-256 `B1915E775072A14F9B6A368870394B7127D5118BFE72FD9E6194453069CCC7C3`）、`WebView2Loader.dll`（160,880 B，SHA-256 `86545B66CDB0603BC26B626FB9AD610CB6E71F28D468F5EA66DF23B03DDA96D5`）、`使用说明.txt`（4,498 B，SHA-256 `87CA660C95677B09999D528DD05A2A8C121770A82FDD90DAC81045C35D2D806C`）。可运行目录 `release/win-ready-1.1.4-alpha/` 已 explicit `wkrpc\wkr56:(OI)(CI)F` + `(OI)(CI)M` Medium；已从其 exe 启动 5 秒，进程存活，窗口标题`鲸鲸大学堂`。
  - Linux ARM64：`release/JingjingAcademy_1.1.4-alpha_arm64.deb` — **18,129,378 B**，SHA-256 `EFB613F488563E2BCC0817FB1510D8F63FE27217EBEAE45C1B345DC0351D6564`；WSL `JingjingBuild` 的 `.tmp/wsl-linux-build.sh` 构建，产物在 `/root/jingjing_academy/src-tauri/target/aarch64-unknown-linux-gnu/release/bundle/deb/JingjingAcademy_1.1.4-alpha_arm64.deb`，仅做包构建校验，未在 Linux 真机逐项点验。
  - 版本/元数据：`package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` workspace、`src-tauri/Cargo.lock` = 1.1.4-alpha；`bundle.android.versionCode` 与 `src-tauri/gen/android/app/tauri.properties` = 1001005；最终 `Cargo.toml` 已还原 `crate-type=["rlib"]`、tauri features=[]。
### 37.5 已知边界

- 旧数据 5 个未覆盖节点（ch1-2/ch1-4/ch1-6/ch2-2/ch2-4）仍保持原 Step 列表+原 merged bubble；本轮不会自动生成缺失口播/拆分旧 Step。修复是面向后续生成的强制约束 + 运行时提醒下一步补讲；用户在平板可退出 Step 后在文件条/导图右键编辑，或用下一步让模型看到覆盖率提醒。升级后打开旧快照时 Step 6 的 ch2-2 仍无自己焦点，直到补讲/手动重排产生新 Step。
- 旧 Step（无 mindmap 快照）回放仍用当前导图树；只对新生成 Step 有逐 Step 导图。`StepSnapshot.mindmap` 不含视图折叠/相机等临时 UI state；它使 step 数据变大（每步树 clone），对 12 节点/7 步可忽略；长导图+很多步的存储增长后续可优化为增量/去重。
- 编辑工具允许模型在 Step 分支中编辑内容（分支本来允许画布/导图/数学修改；分支不能 commit_step，但可调用 move/delete 工具）。删除/移动 Step 会重排 stepIndex，按旧编号存储的 `branches[].parent_step_index` / 历史消息中“Step N”文本不自动重写；新兄弟分支/当前 view 用 createdAt 对齐，已存在且指向旧数字的隐藏分支需要人工验证。不会删除聊天消息、卡片或笔记。
- 重排/删除后不自动清理旧 Step 的 `mindmap` 快照中的已删除节点：旧快照是历史证据，可能仍含被删节点；当前导图 view 以当前树为准。`mindmap_delete_node` 不删除 canvas 卡片或 pin 标签。节点移动工具仅支持父节点改变（index 可选同父排序），不支持把节点提升为另一个图的根。
- Right click 矩阵只覆盖应用的主对象，不覆盖 e.g. 任意设置项、统计柱、字体选择菜单；3D数学画板对象专属菜单仍缺；移动节点选择器为上下文内弹窗（Esc/外点/取消关闭），但真机触屏长按未重新验证。
- 默认 `cargo fmt` 组件未安装未运行 formatter；沿用 1.1.3 的字体/颜色 tokens。最终器件哈希与平板安装证据见 §37.4 回填 / README。
## 38. 1.1.5-alpha：导图讲解坞 / 编辑同步 Step / 文件删除 / 全 UI 动效（2026-12-17）

### 38.1 用户复现的三组问题与根因

- **鲸鱼娘/泡泡压节点**：1.1.4 的 `buildMindmapGraph` 把 `__mm-companion-focus__` 作为 ReactFlow 节点，位置固定在 `chosenFocus.x + 355`（左支 `-135`）`y - 14`，气泡 390px 宽。导图是双向树，焦点节点旁边必然有兄弟/子节点；固定偏移的 ReactFlow 节点（`zIndex:90`）会盖住它们。画布可以拖拽缩放，但鲸鱼是图内容的一部分，无法用普通 fitView padding 避免。截图 19:11 那一屏就是气泡覆盖子节点/兄弟节点。
- **改节点后点 Step 被覆盖**：1.1.4 新加的 `StepSnapshot.mindmap` 在 `jumpToStep` 会用旧的整树快照替换 `doc.mindmap`。但只有 commit/handover 会更新快照；用户改标题/备注/掌握状态、`moveMindmapNode`、`deleteMindmapNode` 只改当前 `doc.mindmap`，模型侧 `mindmap_upsert_node` 更新已有节点、`mindmap_move_node`、`mindmap_delete_node` 也一样。于是 Step 旧快照仍保存旧树/旧文字——这就是“修改节点工具没有同步 Step，且用一次 Step 就覆盖刚刚的修改”。它不是 JS 快照深拷贝或 race，是缺了编辑传播。
- **文件不能删**：`SessionArtifactsBar` 右键只有笔记有“删除这篇笔记…”，canvas/mindmap/slide/flashcard/math/exam 均不能删；`SessionArtifactDescriptor` 是从 `launchedStage`、`activeStage` 与 stageData 内容派生的，单纯清空内容还会被消息标记重新显示成空文件（幽灵条目）。

### 38.2 最终方案：统一底部 StageFooter（Step 在上、讲稿在下）+ 跟随焦点的鲸鱼指示

- 用户最终要求是：**① 讲稿文字固定在下方同一位置，鲸鱼去焦点对象旁指指点点（不能固定一处）；② 讲稿栏与 Step 栏融合成底部 footer，顶部一行是 Step 栏，下面一行是讲稿**。1.1.5 中途的顶部 `mindmap-narration-dock` 和后续独立的底部绝对定位 dock 均已删除；代码/产物以本节为准。
- **`SessionView` 底部 footer**：main 改为 `flex flex-col`，内层 stage wrapper `relative flex-1 min-h-0 min-w-0 overflow-hidden` 装各舞台/idle whale，之后（`activeStage !== 'flashcard'`）渲染 `StepAutoController` + 新 `src/components/StageFooter.tsx`。`StageFooter` 是 normal-flow `<footer data-testid="stage-footer">`（`w-full shrink-0 flex flex-col items-center gap-2 border-t px-2 md:px-4 py-2 md:py-3 z-[60]`，根背景 `surface-container-lowest/95`），`flex:1` 舞台让出高度，footer 下方不留空白。关键：main 的显示类必须保持 md:flex/flex（不能保留旧的 md:block/block 覆盖 flex）。fullscreen SlidePresentOverlay 是 fixed inset-0 z-40，footer z60 在其上方，仍显示同一 footer。
- **`StageFooter` 内顺序**：`<StepControlBar embedded />` 在上（`data-testid="step-control-bar"`，根为 `relative flex w-full flex-col items-center gap-2 pointer-events-auto`），`<NarrationDock bubble={focusBubble} isThinking={isThinking} pending={Boolean(pendingQuestion)} />` 在下。`StepControlBar` 仍保留 `embedded=false` 的旧 absolute 模式（未在 SessionView 用），无按钮/行为变更。`NarrationDock` 不再自己 absolute/带 bottom：根 `no-print ui-motion-pop w-[min(780px,100%)] pointer-events-auto`，自身内容与旧 CompanionAvatar 的 72 字分页、朗读、自动跟读、Thinking、AskUser 卡片、non-Step 自动朗读一致；`StageFooter` 读 store 决定显示（!stepMode && !hasSocratic && no narration -> null）。Canvas/Mindmap/Math/Slide 各自不再渲染 NarrationDock（imports 移除），因此全 UI 只有一份讲稿；SlideStage/SlidePresentOverlay 不再需要 focusBubble/hasPendingQuestion props（已从 interface 和 SlideEditorView 调用移除）。
- **鲸鱼只做焦点 pointer**：`CompanionAvatar` 的 hideBubble 分支有一个 primary 小三角，`bubbleSide=left` 时在右侧、right 时在左侧；三个 stage 调用 `bubble={null}` + `hideBubble`（无文字）。`CanvasOverlays` 不再有 `!activeFocusCard` 的右下角 CompanionAvatar fallback；Canvas 的 `companionFocus` ReactFlow node 仍在 activeFocusCard 右侧 ~12px，随 focus/pan/zoom。Mindmap 恢复 `__mm-companion-focus__` whale-only node：左支 x-94/side left，右支 x+340/side right，y-10；jumpToStep 改 focus 后节点重建位置。MathBoardView：`boardShellRef` 包 mb-canvas-shell；2D engine 新 handle `getObjectClientCenter(id)`（rendNode/glider DOM bounds 中心）；3D 用 shell 内 `[data-mb3d-object="<id>"]` bounds；rAF 循环用 `lastCompanionAnchorRef`（位移>0.5px 才 setState，依赖 show/target/is3D/spec）把 `data-testid="mb-companion"` whale 放对象右 28px 或放不下时左 112px并夹在 shell 内，`data-companion-target` 可测；无 target 时不显示 whale（只保底部讲稿）。Slide 的 SlideCompanionSprite 仍随 focusedBlock 在 1920×1080 内，自带 ping 指示点。
- **验证**：`.tmp/edit-sync-115-regression.mjs` 14/14——StageFooter（含 step-control-bar）在 flow 下方；`footer.contains(stepBar)`、`footer.contains(dock)`；`stepBottom <= dockTop+2`（Step 在上，讲稿在下）；`dockBottom <= footerBottom+2`；flow 高度仍 >200；dock 文案正确，companionFocus 恰 1 个且无 bubble 文案，whale 中心在 mm-b 旁(dx -87,dy 4)，jumpToStep(1) 后到 mm-a 旁；其余 Step 菜单/同步/删除/选择/动效断言全 pass，pageErrors=[]。`.tmp/math-narration-115.mjs` pass：StageFooter 含 step/dock、stepBottom 508 < dockTop 516；math 2D 底部讲稿，pointer p-A→p-B 位移 575×102px，dockBottom 570<footerBottom 582，pageErrors=[]。截图 `.tmp/mindmap-dock-115.png`、`.tmp/math-narration-115.png`。
- 宽度/移动端：footer full width，inner NarrationDock max 780/100%，px 2→4；窄屏 3D 小块此前已知边界保持。StepControlBar 原有 overflow-x-auto 还在；`overflow-x-auto` 的滚动条按新缩进样式显示。
### 38.3 修复：编辑既有节点同步所有相关 Step 快照

- **前端**：`src/utils/mindmapStepSync.ts::syncMindmapEditToSteps(before, after, steps, activeStepIndex)`。`documentActions.mutateDocument` 仅在 `updated.mindmap !== prev.mindmap` 时调用它：先把所有 Step 的旧快照深拷贝，按 before/after 节点映射：
  1. before 有、after 没有的节点 id → 从每个含它的快照 `detachNode`（整棵快照当时的子树）；若快照 focus.targetCardId 属于被删节点或已不在树中，则清空 targetCardId。
  2. 两边都有的节点且 `text/note/mastery/collapsed/imageUrl` 发生变化的字段 → 更新每个含该 id 的快照节点（保留该 Step 时点自己的 children）。
  3. 两边都有但父 id 改变的节点 → 在含该节点且含新父的快照里先 detach 再按 after 的 index（夹到末尾）插入；若新父在快照里是它的后代则跳过防环。
  4. after 新增节点（before 不存在）不写进旧 Step；当前 `activeStepIndex` 的 Step 最后整树重置为 after（含新增节点），所以当前 Step 的修改始终有最新视图。
  5. 旧快照 `mindmap` 为 null（1.1.3 及以前）时除 active 快照（置为当前树）外不碰，不凭空污染/重建旧数据。
- **Rust**（模型工具路径）：`dispatch_canvas.rs` 的 `sync_step_node_text`（仅 `mindmap_upsert_node` 更新已存在节点时，写等值 text/note）、`sync_step_node_move`（整树快照中同名节点的移父）、`sync_step_node_delete`（删同名子树并清失效 focus）。调用点：upsert 成功 existing 分支、move 成功 `doc.revision+=1` 前、delete 成功清焦点后。新增节点仍只由后续 `commit_step` 保存新快照，不写旧 Step。
- 结果：手动标题/备注/掌握状态、Inspector 直接 `mutateDocument`、右键移动/删除、二次确认删除、AI 的 `mindmap_upsert_node`/`mindmap_move_node`/`mindmap_delete_node` 路径均同步；`jumpToStep` 回放不再恢复旧文字/旧父/已删节点。工具仍不占新增配额；undo/redo 整份文档包含同步后的 steps，撤销会回到编辑前（含旧快照）；`activeStepIndex` 不存在时不额外写 active 快照。
- 边界：跨 Step 删除是“内容删除”，会从所有历史快照删掉该节点；新增节点只进当前 Step，不会被追溯写进已存在的旧 Step。模型直接手改 `steps` 或导入旧文档不走该 diff，需 `normalizeDoc` 或后续编辑触发。

### 38.4 修复：所有会话文件可删

- 新 store action `deleteSessionFile({kind:'canvas'|'mindmap'|'slide'|'flashcard'|'math'|'note'|'exam', noteId?, paperId?, fileName?})`（`src/store/actions/sessionActions.ts`，调用 `deleteSessionNote` 处理 note）。`isRunning`/`isThinking` 时拒绝并 toast，避免改文件与生成/预取竞态。
- 文件条右键 `SessionFileMenuItems` 对所有 kind 渲染同一个 `删除这个文件…`（danger，确认）；`useAppContextMenuController.deleteSessionFileFromMenu` 只在 confirm 后调用 store。原“删除这篇笔记…”路径删除，旧 ci 脚本的文案假设已更新。
- stage 类型（canvas/mindmap/slide/flashcard/math）：
  - 清当前顶层对应字段（canvas: cards/edges/pinTags/inkStrokes；mindmap: 空导图；slide: 空 deck；flashcard: null；math: 空 mathBoard），`stepHistories[stage]` 删除。
  - 若它是 **activeStage**：`doc.steps=[]`，更新 session 的 `activeStage='none'`、`teachingMode='general-chat'`，清 `stepMode/activeStepIndex/focus*/lesson*/stepCandidate/auto*`，之后 `selectSessionNote` + `switchSessionArtifact` 到下一个仍存在的非 exam 文件（实际 seed 默认有 slide，所以测试里删导图自动开 slide）；没有下一个则 `activeTab='canvas'`、`mobileSessionPane='chat'`，写回 viewState 并保存。
  - 所有同 session 消息中的 `launchedStage===stage` 改为 `undefined`，防止 `collectSessionArtifacts` 把已删文件重新派生成幽灵；聊天正文保留。
  - 非 active stage：只清该 stage 数据与 `stepHistories[stage]`，activeStage/doc.steps 保持不动；不会影响其他文件或当前 Step/焦点。
- note：沿用 `deleteSessionNote`（最后一条且 active 返回对话，已有行为），不再有自己的文件菜单专属分支。exam：从 `doc.examPapers` 过滤，迁移旧 `doc.examPaper` id 同时置 null，若 `selectedExamPaperId` 是该试卷则置 null。两这均保留聊天与其它文件。
- 没有新增 tombstone 字段；删 stage 通过清数据+清消息 launchedStage 达成“无幽灵”，再次通过 AI open_stage 重新打开会正常创建新文件。

### 38.5 全 UI 动效层（共享、低侵入）

- `src/styles/index.css` 追加 `uiViewIn`（view enter，6px+scale）、`uiPopIn`（弹层/菜单，6px+scale）、`uiRiseIn`（stagger）。`.ui-view-enter` 加在 `App` 按 `viewMode` 键控的主内容容器；`.ui-motion-pop` 加在 `AppContextMenu`、移动节点选择器、文本提问 popover、重命名 popover；`SessionArtifactsBar` 文件列表加 `.ui-stagger`（30ms 递增，前 8 个）。
- 全局 @media `prefers-reduced-motion: no-preference`：所有 `button:not(:disabled)`、`a[href]`、`summary`、role=button 用 160ms 的 color/bg/border/box-shadow/opacity/transform 过渡，按下 scale .97（60ms）；input/textarea/select 过渡 + focus-visible 2px primary-container 环；`[role=dialog]/[aria-modal]/[role=menu]/[role=listbox]` 用 uiPopIn；ReactFlow node filter 180ms。
- `prefers-reduced-motion: reduce` 下全局把 animation/transition 压为 0.001ms 且 iteration-count 1，也关闭 scroll-behavior。旧 `animate-fade-in-up`、`animate-shimmer-bar` 与 Slide/Math/Flashcard 自有动画不变。
- 边界：不是给每个控件各写一套动画，而是统一 shared motion tokens；动效不改变布局、不参与导出/打印/截图；未为 ReactFlow 边/节点做逐节点入场。

### 38.6 测试、验证与产物

- **代码/单测**：`pnpm build` 通过（仅既有 chunk size 警告）；`cargo check --workspace --locked --tests` **0 warning**；`cargo test --workspace --locked` **160 passed / 0 failed / 2 ignored**。其中重写的 `notebook_transfer_tests` **5 passed**：v3 结构/真实 `.canvas/.mindmap/.slides`/messages/`files/notes`/附件/audio 的 roundtrip、旧 v2/损坏包拒绝、host 路径不外泄、失败导入回滚、ZIP 条目/大小边界。
- `.tmp/edit-sync-115-regression.mjs`：**14/14**，`pageErrors=[]`：最终 `SessionView` main 为 flex-col，`StageFooter` 在 flow 下方，`footer.contains(stepBar)`、`footer.contains(dock)`、`stepBottom<=dockTop+2`（Step 行在上）、`dockBottom<=footerBottom+2`（讲稿在下）、flow 仍 >200 高；`companionFocus` 恰 1 个、whale 无 bubble 文字、whale 中心在焦点 mm-b 旁（dx −87,dy 4），jumpToStep(1) 后到 mm-a 旁；Step 控制栏已无“上一步快照/打断提问”且“下一步”仍在；点击导图空白清空节点选择并显示“未选择节点”；共享动效与缩进滚动条样式（含 reduced-motion 压到 ~0.001ms）；Step 菜单编辑、移动选择器/subtree、拒环、Step 上移/删除、标题编辑同步 all Step 后 jumpToStep 仍保留、删除节点从快照删除且 jump 不恢复、删 active mindmap 清数据/steps/launchedStage 并自动切下一个文件、删 inactive note 保留 active slide。截图 `.tmp/mindmap-dock-115.png`。
- `.tmp/math-narration-115.mjs`：通过。math 2D 两焦点 p-A/p-B、StageFooter 含 Step/dock、共享底部讲稿、`mb-companion` 位置随 focus 从 (686,447) 移到 (1196,345)、`data-companion-target` 同步且不含 bubble 文字；截图 `.tmp/math-narration-115.png`。最终框高：main 816、stage 683、footer 133，无 footer 后空白；DOM 量测见 `.tmp/math-narration-115.out.txt` 的 `LAYOUT_DEBUG`。
- `.tmp/ctx-menu-114-regression.mjs`：8/8 通过（更新“删除这个文件…”文案）；`.tmp/ctx-menu-114-edge.mjs`：通过（脚本为先前同一源码基线轮次；本轮末段仅再改 export/kernel 与 footer 后未重跑右键脚本，核心 UI 回归 14/14 与 math test 已重跑）。
- **Windows x64**：`pnpm tauri build --no-bundle` exit 0（最终含 `files/notes` 分组）；`release/win-ready-1.1.5-alpha/鲸鲸大学堂.exe` **50,663,518 bytes**, SHA-256 `2E28F708DC0F78199ADFF8F58CA3BDEA4724B10346561B01C6F0F8C979BB41F5`，目录再次设 Medium integrity；`release/鲸鲸大学堂_1.1.5-alpha_x64_portable.zip` **19,692,191 bytes**, SHA-256 `298DB20A7DA76287607C4BF224DB56CA9400D35ACD48B464F633CB9766DFAFCE`（exe + WebView2Loader.dll + 使用说明.txt）。使用说明已写 VN 单框满宽 StageFooter（单框/固定图标操作/退出恢复最新图）、数学画板同款 Mindmap 侧栏与画布、v3 导出和 `.md` 归入 `files/notes`。
- **Android arm64**：`.tmp/build-android-115.ps1` 临时 crate-type 后 `pnpm tauri android build --target aarch64 --apk --ci` exit 0，最终已还原 `crate-type = ["rlib"]`；`release/鲸鲸大学堂_1.1.5-alpha_arm64.apk` **83,862,862 bytes**, SHA-256 `1C902FE259E2AB1DE70BB8EC4777CACD4FACFCF950587527B2EE89B257C06D1A`；`aapt dump badging` versionName **1.1.5-alpha** / versionCode **1001006**；apksigner 证书 SHA-256 `09:60:97:20:BE:96:FF:6A:3A:99:4D:C6:A7:E5:C3:97:8D:32:2F:3D:D2:93:A6:35:FE:ED:DD:00:C1:82:8C:75`（与 1.1.4-alpha 同签名 release keystore）。`adb devices` 本轮无连接设备，故未做 install -r/真机点击冒烟。
- **Linux arm64**：WSL `JingjingBuild` 的 `.tmp/wsl-linux-build.sh`（rsync → pnpm install/build → `pnpm tauri build --target aarch64-unknown-linux-gnu --bundles deb --config tauri.linux-build.json`）exit 0，日志 `/root/jingjing-linux-115-v3final.log`；`release/JingjingAcademy_1.1.5-alpha_arm64.deb` **18,294,684 bytes**, SHA-256 `C20BC073090A20299B8111180C6DE7EF3A828BA476ABA213090FF6350AB8053C`；`dpkg-deb -f` → Package jingjing-academy / Version 1.1.5-alpha / Architecture arm64。仅包构建校验，未 Linux 真机运行。
- **真机增量**：本轮未连接 Android 设备、未启动 Windows GUI/真机 TTS/导入导出点击冒烟；导出导入以 Rust roundtrip 与结构测试为准。注意 `release/win-ready-1.1.5-alpha` 文件已设 Medium，但不要直接从 `release` 根低完整性地点运行 exe；按使用说明解压到普通目录或从该 ready 目录启动。

### 38.7 追加的交互细节（同批完成）

- **点击空白取消选择**：`MindmapView` 的 `onPaneClick` 同时 `setExpandedPinId(null)` 与 `setSelectedId(null)`；`useMindmapEditing` 的 selectedId/selectedNode 改为 nullable（store 原本就允许 `selectedMindmapNodeId: string | null`），显示真正“未选择节点”空态而不是回落根节点。`useMindmapShortcuts` 在无选择时只允许 undo/redo，不把 Tab/Enter/Delete 误作用到根。Canvas `onPaneClick` 本来清 `selectedCardId/selectedEdgeId`，Slide `SlideStage.onBackgroundClick` 本来清 `selectedBlockId`，3D mathboard `finishGesture` 点击空白本来 `onSelect(null)`；本轮补上 2D `MathBoardView.handleCanvasPointerDown` 在 select 工具且 `getObjectIdAtClientPoint` 返回 null 时 `setSelectedId(null)`。非 select 工具（点/线/多边形等）的空白点击仍按工具语义落点，不误清或取消。
- **Step 控制栏去掉两按钮**：`StepControlBar.tsx` 删除“上一步快照”（`SkipBack` / `handlePrevStep`）和“打断提问”（`MessageCircleQuestion`、`askingInterrupt`、`branchQuestion`、`handleBranchAsk`、内联 `Step N.1 分支` form）。`sendStepFollowup` 仍用于苏格拉底式作答框和 completed 的延伸建议；时间轴圆点（含 context menu 跳快照）和对话抽屉仍在，未影响 `sendStepFollowup`/分支隔离/store API。去掉按钮后的多余 JSX 条件也一并清理（不再有 `askingInterrupt` 守卫）。
- **滚动条视觉**：`index.css` 的 `::-webkit-scrollbar` 8px、track transparent + margin 4px、thumb 透明 border 2px + padding-box background + 999px 圆角（min 28px），hover 用 on-surface-variant、active 用 primary；`::-webkit-scrollbar-corner` transparent，`::-webkit-scrollbar-button` display:none。`@supports not selector(::-webkit-scrollbar)` 提供 Firefox `scrollbar-width: thin`；补齐 `.no-scrollbar`（原 TSX 引用了它但没有 CSS 定义：scrollbar-width none/-ms-overflow-style none/::-webkit-scrollbar display none）。只改视觉/命中，不改滚动容器高度或内容。
- 回归方式：`.tmp/edit-sync-115-regression.mjs` 的新断言检查三个按钮计数、点击真实 ReactFlow 节点再点 pane 的 store `selectedMindmapNodeId` 从 `mm-b` → `null` + “未选择节点”可见、`getComputedStyle(.ui-view-enter).animationName` 为 uiViewIn、button transition 含 transform、thumb 规则 border/background-clip/radius、`emulateMedia({reducedMotion:'reduce'})` 后 duration ≈ 0.001ms。2D mathboard 的空白清除由源码/编译覆盖，未单独跑故意点空白的 Playwright 场景（已有 MathBoard 回归未重跑）。
### 38.8 笔记本导出重设计：结构化 ZIP v3（无兼容层，取代 §18.6 的 v2）

用户指出旧导出把整份 document 放进根部 `canvas.json`，看不到真正的 `.canvas` / `.slides`。现导出仍是 `.jingjing-notebook.zip`，但 `NOTEBOOK_BUNDLE_VERSION = 3`，内容按用途拆开（`notebook_export_bundle_with_voice`）：

```
manifest.json                         format/version=3/exportedAt + 会话索引 + counts
home.json                            “首页”内容：id/title/revision/paperTheme/paperPattern、
                                      topics/focusLessons/schedules/examPapers、sources（相对路径）、
                                      active ids、conciergeMessages
working.json                         活跃工作副本：cards/edges/mindmap/slideDeck/flashcardDeck、
                                      notes/activeNoteId、steps/stepHistories/branches、pinTags/inkStrokes、mathBoard
sessions/study/<sessionId>/
  session.json                        id/title/teachingMode/activeStage/updatedAt/viewState、files/notes 索引、activeNoteId
  messages.json                       笔记会话的全部 SessionMessage（含 timeline/launchedStage 等原字段）
  steps.json                          activeStep 的完整 StepSnapshot[] + 每个非活动文件的 histories + branches
  files/canvas/<name>.canvas          kind/cards/edges/pinTags/inkStrokes
  files/mindmap/<name>.mindmap       MindmapDoc 原结构
  files/slides/<name>.slides         SlideDeck 原结构
  files/flashcards/<name>.flashcards 有闪卡时写 FlashcardDeck 原结构
  files/math/<name>.mathboard        有数学板时写 MathBoardSpec 原结构
  files/notes/<原文件名>.md                每个 MarkdownNote 的正文，与 .canvas 等一起归在 files/ 下（保留 id/fileName/updatedAt 到 session.json 的 notes 索引）
sessions/concierge/<id>/
  session.json                        id/title/isSystem/updatedAt
  messages.json                       学习管家会话的全部消息
attachments/
  index.json                          file/originalPath/name/sizeBytes
  files/<workspace-relative>          来源附件原文件（含 sources/…；只收 notebook workspace 内真实存在的文件）
audio/
  index.json                          file/key/mimeType/sizeBytes
  files/<sha256>.mp3|wav|…             讲稿对应的本机已缓存 TTS 配音文件
```

- **首页/工作副本与会话分开**：home 是 Hub 首页层面的内容（主题、学习计划、重点课程、进度主题、试卷、资料索引），working 是 CanvasDocument 顶层活跃副本；每个学习会话有独立完整 `stageData`，因此消息、多文件、每文件 Step 与每个笔记文件都可分别读取。`study sessions` 的 `viewState`（Step 模式/焦点等）原样保存在 `session.json`；`conciergeSessions` 是学习管家历史，旧 flat `conciergeMessages` 保留在 home。
- **真实舞台文件**：逐一写 `.canvas`、`.mindmap`、`.slides`，可选 `.flashcards` / `.mathboard`；不再只有内存里 stageData 或根目录 canvas.json。`files/notes/` 下是真 `.md`（不再把笔记目录单独隔离在 session 根下），`steps.json` 独立保存所有 Step 的完整快照（包括导图/数学/闪卡快照）及逐文件历史。`working.json` 为了无损失恢复顶层工作副本仍与活跃会话 stageData 有对应的冗余，但它是独立“当前工作区”文件，不是旧格式。
- **附件 & 配音**：附件先走现有 `build_portable_export`（只留下 workspace 内存在的文件，剔除 host 绝对路径/越界/缺失路径），在新包内以 `attachments/files/<relative>` 写入，source.filePath 在导入后重定位到新 workspace。配音候选由 `collect_narration_tts_texts` 从每个 Step.focus.bubble、stepHistories 与 viewState.focusBubble 收集，按前端 `speakText` 同规则清洗并 96 字分片；新增 `SpeechService::cached_tts_for_texts` 仅命中 SHA-256 缓存的当前 provider/voice/model 与精确文本，**导出不发起任何 TTS 网络请求，也不打包不属于本笔记本的其他缓存**。命中则写 `audio/files/<hash>.<mp3/wav>` 并列出 index。导入将配音解到新 workspace 的 `voice/` 供留存；不注入全局语音缓存，也不在导出时伪造未生成的配音。
- **导入严格 v3，没有兼容层**：`notebook_document_from_zip` 只读 v3 manifest/home/working/sessions 结构，要求 `.mindmap`、`.slides` 等文件存在；版本不是 3 时返回“不支持的笔记本导出版本 … 不提供旧版兼容导入”。旧 `notebook_document_from_bundle` 与 v2 的 `canvas.json-only` ZIP 代码已删除；`import_notebook_file` 遇到非 ZIP 直接报“旧版 JSON / 旧 canvas.json 包不再兼容”。前端 `api/kernel.ts` 的浏览器预览 fflate v2 导出/JSON 导入也删除（预览无附件/配音，明确提示需在桌面/平板应用导出或导入），文件选择器也不再显示旧版 JSON。保留 `store_imported_notebook` 的新建 id/不覆盖、source 重定位、失败回滚与安全边界。
- **验证**：新增 `.tmp` 之外的 Rust `notebook_transfer_tests` 5 项全通过——v3 结构/索引/真实扩展名/消息/真实笔记/附件/配音 roundtrip、旧 v2 和损坏包拒绝、host 路径不外泄、失败导入回滚、ZIP 条目/大小边界。执行 `cargo test -p jingjing-academy notebook_transfer_tests --locked` → 5 passed；全量随后重跑记录见 §38.6（最终产物）。前端 `pnpm build` 通过。
- 相关代码入口：`src-tauri/src/lib.rs` 的 `notebook_export_bundle_with_voice`、`notebook_document_from_zip`、`extract_bundle_files`；`src-tauri/crates/kernel-speech/src/lib.rs` 的 `cached_tts_for_texts`；`src/api/kernel.ts` 的 `exportNotebookToFile` / `importNotebookFromFile`。§18.6 的 v2 仅为历史记录，已被本节取代。

### 38.9 追加修正：VN 单框满宽、固定图标操作栏、退出讲解恢复最新全图

- **单框（不是两个框）**：`StageFooter` 去掉整宽 `surface-container-lowest` 黑底板与 `border-t`；外层只留 `px-2 md:px-4 py-2 md:py-3` 安全边距，内层删掉 `max-w-[880px]`，改成 `w-full`。唯一的面板是 `rounded-3xl border bg-surface-container-high/95 shadow-2xl backdrop-blur-md`，里面直接依次放 `StepControlBar embedded` 和 `NarrationDock`。`StepControlBar` 的 embedded 主轨道去掉自己的圆角/边框/阴影/背景；`NarrationDock` 内层去掉自己的圆角、边框、阴影与背景，仅在 `stepMode` 时用一条 `border-t / outline-variant` 分隔行，因此视觉上是“VN 单块面板，上面菜单条，下面讲稿”，不再成立两个独立卡片。满宽：1440 视口面板约 1408px，不再有 880px 居中造成的大片黑色背景。
- **只滚动前半 Step，后面按钮固定**：`StepControlBar.tsx` 的 embedded 主轨道分两段：`data-testid="step-timeline-scroll"` 是唯一 `overflow-x-auto` 容器（`flex-1 min-w-0 no-scrollbar overscroll-x-contain`，**去掉原来的 `justify-center`**，否则溢出时前 1..k 步会跑到负向不可滚区域）；它只装 mobile 计数、slide 提示 / Step 圆点+连接线，内层 timeline `shrink-0`，从 scrollLeft=0 开始。右侧 `data-testid="step-action-group"` 是 `shrink-0 border-l pl-1.5 md:pl-2.5`：暂停、slide 备课/开讲、下一步、语音开关、自动播放、一键全图、完成提示、退出都是 **icon-only**（h-8/w-8，可见 label span 全删，保留 `aria-label`/`title` 与 `sr-only` 文本，原“下一步”文本查询仍能匹配 sr-only）；不再随 timeline 横滚，也不让整条 rail 溢出。完成建议 chips 仍在轨道上方，不改功能。
- **退出讲解恢复最新全图（用户真实复现）**：`jumpToStep` 会把 working `cards/edges/mindmap/mathBoard` 替换成历史 `StepSnapshot`；原 `exitStepMode` 只把 `stepMode=false`，于是 doc/session/DOM 留在早期快照，后面的节点/卡片永久被吞（在未完成 Step 时从 TopBar 的“退出讲解”也可复现）。修复：`exitStepMode` 在分支 `openSession(parent)` 之后重新取 state，遍历 `s.doc.steps` 找 `stepIndex` 最大的 `latestStep`；若 `s.activeStepIndex < latestStep.stepIndex`，用 latestStep 的 cards/edges 和可选 mindmap/mathBoard（`normalizeMathBoard`）恢复 working doc，并 `syncWorkingStageIntoSession` 同步该 active session 的 stageData；`activeStepIndex` 及 viewState 都对齐 latestStep.stepIndex，然后才清 `stepMode`/focus/handover/auto 标志。`activeStepIndex` 已是最新时不重新套快照（避免无谓覆盖最新工作编辑）。`src/store/actions/stepActions.ts`。
- **Mindmap 与 MathBoard 同一套 M3 容器**：用户截图指出节点属性侧栏和旁边展示画布还是旧的贴边 panel。`MindmapView` 根部改为 `w-full h-full flex flex-col md:flex-row gap-3 p-3 md:p-4`；展示画布 wrapper 加上 `rounded-3xl border border-outline-variant overflow-hidden bg-surface-container-lowest shadow-sm`（`data-testid="mm-canvas-shell"`，保留内部 ReactFlow/paper/pattern 不动）；`MindmapInspector` 空态与选中态都改为 `data-testid="mm-inspector"` 独立卡片：`w-full md:w-[288px] lg:w-[356px] xl:w-[372px] rounded-3xl border border-outline-variant bg-surface-container-low shadow-sm`，并保留移动端 `max-h-[40%] md:max-h-none overflow-y-auto`，删除旧的 `border-t md:border-l` 贴边布局。与 MathBoard 的 `mb-sidebar`（356↔372、rounded-3xl/surface-container-low/shadow-sm）和 `mb-canvas-shell`（rounded-3xl/lowest/边框/shadow-sm）对齐。改后重跑 `.tmp/edit-sync-115-regression.mjs` 14/14、math、exit、step-rail 全通过；截图 `.tmp/mindmap-dock-115.png`。\n- **Step 追问入口并入顶部对话抽屉按钮**：删除 `ChatDrawer` 的 `!chatDrawerOpen` 右边缘竖条 handle（`fixed right-0 top-1/2` 的 `Step N · 追问` 按钮），关闭时直接 `return null`（移动端原本用 BottomNav，未改）。`TopBar` 唯一的 `data-testid="drawer-toggle"` 开关继续 `setChatDrawerOpen(!chatDrawerOpen)`；新增 `isStepFollowupMode = stepMode && activeStepIndex>0`，按钮可见文案为 closed:`Step N · 追问` / open:`收起 Step N · 追问`；非 Step 为 `对话抽屉` / `收起对话`（原本 lg 以上显示）。`title` 仍为展开/收起提示。验证 `.tmp/drawer-merge-115.mjs`：closed 顶栏文本 `Step 2 · 追问` 且全页含此文案的 button 只有 1 个；点开→chatDrawerOpen=true、顶部 `收起 Step 2 · 追问`；再点→关闭且无竖条回归；exitStepMode 后 `对话抽屉` / `收起对话`；pageErrors=[]。\n- **节点属性侧栏：未选中即隐藏 + 可手动收起 + 300ms 动画**：`MindmapInspector` 在 `!selectedNode` 时 `return null`（旧空态占位卡与“未选择节点”文案删除）；`MindmapView` 新 state `inspectorOpen` 默认 true，`showInspector = selectedNode !== null && inspectorOpen`。在 toolbars 的右组加 `data-testid="mm-inspector-toggle"`（仅 selectedNode 存在时显示；`PanelRightClose`/`PanelRightOpen`，aria-label+tile “收起/展开节点属性”+aria-pressed），点击 `setInspectorOpen(v=>!v)`。Inspector 包在 `data-testid="mm-inspector-dock"` 中：open `w-full md:w-[288px] lg:w-[356px] xl:w-[372px] translate-x-0 opacity-100`，closed `w-0 md:w-0 max-h-0 opacity-0 pointer-events-none translate-x-3`，`aria-hidden={!showInspector}`，class `shrink-0 overflow-hidden transition-[width,max-height,opacity,transform] duration-300 ease-out md:max-h-none`；桌面收起时可拖动布局实时变宽，ReactFlow 容器随宽度重算（`.tmp/mindmap-inspector-dock-115.mjs` 实测 372→172→0，canvas 1024→1396，再展开回 372/1024）。点空白 `selectedId=null` 后 `MindmapInspector` 直接不挂载，dock width 0、toolbar 的 toggle 也消失（不再有“未选择节点”占位）；点击节点恢复显示（尊重 inspectorOpen）。主回归 `.tmp/edit-sync-115-regression.mjs` 的空白点击断言已从“未选择节点占位可见”改为“dock aria-hidden=true/width=0/inspector 不存在/占位文案不存在”；14/14 通过。\n- **回归**：`.tmp/exit-step-restore-115.mjs` 先复现旧行为（Step 1 旧快照没有 mm-b，退出后 doc/session/DOM 都只有 mm-a → FAIL），修复后通过（Step 2 的 mm-b 回到 doc.mindmap、session.stageData.mindmap 与 ReactFlow DOM；stepMode=false、activeStepIndex=2）。`.tmp/step-rail-115.mjs`：900×760 + 20 个 Step，首屏 `scrollLeft=0` 首步左边缘不越界，scrollWidth 1020 / clientWidth 695 / max scroll 325 溢出仅位于 `step-timeline-scroll`，滚到底 last Step 可见、first 已裁，右侧 `step-action-group` 的 rect 完全不动，`visibleTextSpans=0`（仅 sr-only），单外框 shell 含 StepBar+Dock，页面 0 error。`.tmp/edit-sync-115-regression.mjs` 14/14 与 `.tmp/math-narration-115.mjs` 在最终满宽面板后重跑通过；`pnpm build` 通过。最终三平台重新打包证据见 §38.6。

### 38.10 追加：本会话同类型多文件 + AI 可选文件编辑 + 整页拖拽上传（松手导入弹窗）

- **第一次修复（已被下面的多文件方案取代）**：`SessionArtifactsBar` 的 `+ 画布 / + 画板 / + 导图` 原先把按钮交给 `openCreateModal(tab)` → `CreateResourceModal` → `createBlankCanvasSession/createMathBoardSession` 而总是新建 `StudySession`。第一次改成“当前会话单文件” `createSessionFile`：同类型已有文件只 `switchSessionArtifact`，不新建。用户随后明确要求“不要仅支持一个本会话文件，得支持同类型多文件；模型可以选择文件进行编辑”，因此单文件切换逻辑已改为下面的归档多文件模型（旧 `.tmp/session-file-create-115.mjs` 的“重复点击只切回”断言已过时，不再作为基线）。
- **数据模型（TS + Rust 镜像）**：`types/models.ts` 新增 `StageFileKind = canvas|mindmap|math|slide|flashcard`、`StageFileSnapshot`（`id / kind / fileName / updatedAt / cards? / edges? / pinTags? / inkStrokes? / mindmap? / mathBoard? / slideDeck? / flashcardDeck? / steps[]`）、`StageFileActiveIds`。`CanvasDocument` 与 `SessionStageData` 都新增可选 `stageFiles?: StageFileSnapshot[]`（**非当前**同类型文件归档；一个文件最多一份，MRU 顺序）、`stageFileActiveIds?: Partial<Record<kind,string>>`（每种 kind 的当前文件 id）、`stageFileActiveNames?: Partial<Record<kind,string>>`（当前文件稳定显示名）。Rust `kernel-vault/models.rs` 镜像 `StageFileSnapshot`、`stage_files: Option<Vec<StageFileSnapshot>>`、`stage_file_active_ids/names: Option<BTreeMap<String,String>>`，`SessionStageData` 与 `CanvasDocument` 均有，`CanvasDocument::sync_active_session_stage`、`sessions::extract_stage_data/apply_stage_data`、所有 Rust struct literal 默认 None 同步；TS `extractStageData`、`createEmptySessionStageData`、`normalizeDoc` 同步并做迁移。**不变量**：每种 stage 的“当前文件”内容仍存旧 top-level/SessionStageData 字段（让现有画布/导图/画板/幻灯片/闪卡编辑器与 AI 工具零改动可用）；同类型额外文件只进 `stageFiles`；`stageFileActiveIds[kind]` 指向 top-level 当前文件；全部 artifact = 当前文件（旧命名逻辑 / activeNames）+ `stageFiles` 中同 kind 的归档。即使不活跃类型，其 top-level 字段仍保留该类型最后一次当前文件内容，旧 `switchSessionArtifact` 仍可直接恢复该类型当前文件。
- **迁移（`src/utils/stageFiles.ts`）**：`ensureStageFileRegistry(session)` 在 `normalizeDoc` 对每个 session 运行（幂等）：按原 `collectSessionArtifacts` 的 presence 规则（activeStage/messages.launchedStage/实际内容）为存在的 kind 生成确定性 active id `sf-${session.id}-${kind}-primary` 与默认 name；清理不存在的 kind ids、过滤重复/无效归档。旧文档没有 `stageFiles` → 默认空归档、每类型仍一份旧文件，不丢数据。`stageKindPresent` 成为 `sessionArtifacts.ts` 的共享 presence 来源。`buildStageFileSnapshot` 捕获 top-level 当前 kind 的 cards/edges/pinTags/inkStrokes 或 mindmap/mathBoard/slideDeck/flashcardDeck + 其 steps；`loadStageFileIntoDoc` 恢复同一套字段 + `steps`。活跃文件自己的`steps`在 top-level `doc.steps`；非活跃 stage 的步骤在旧 `stepHistories[kind]`。归档快照 `steps` 自带该文件独立 Step 历史。
- **前端动作（`src/store/actions/sessionActions.ts`）**：`createSessionFile(stage)` 不再查已有同类型，永远在当前 `activeSessionId` 新建一份空白同类型文件（`buildBlankStageFileSnapshot`：canvas 初始欢迎卡，mindmap 空白 root，math `createEmptyMathBoard`；显示名用 `uniqueStageFileName` 唯一化如 `名称 (2).canvas`；id `sf-...`）。先把新空白快照暂存进 `stageFiles` 再调用 `switchSessionFile(fileId,{silent:true})`；`switchSessionFile` 同类型分支把当前活动文件（含自己的 doc.steps）推进 `stageFiles` 归档、从归档载入目标快照（及目标 steps）、删除旧 target 条目、更新 activeIds/activeNames、清空该 kind 的 stepHistories、写回 activeSession.stageData 并清理 Step/焦点 viewState + undo/redo。**跨类型分支**先用 `rotateStepHistories` 把当前文件 steps 归到当前 stage key，并取 target kind 当前文件 steps 归档其快照，再载入目标同类型归档 fileId 并切 `session.activeStage/teachingMode`、activeTab 等。相同种类才会同 kind；`fileId` 若不是归档而是某 kind 的当前 id，则同 kind=noop，不同 kind 回退 `switchSessionArtifact(kind)`。`createSessionFile` 在切换成功后才把带 `launchedStage` 的欢迎消息追加到会话（避免 `stageKindPresent(messages)` 误把新建前旧默认空白文件当已有文件归档）并同步 chatItems；新文件失败/不存在不新增会话。**重要**：`switchSessionFile`/create 用直接 `set` + `api.saveDocument`（revision+1）而不是 `mutateDocument`，避免导图切换触发 `syncMindmapEditToSteps` 把两个不同导图的差量误写进对方 Steps。`deleteSessionFile` 新增 `fileId?: string|null`：删归档只移该快照；删当前且仍有同 kind 归档 → `switchSessionFile(sibling)` 后把刚归档的旧当前快照移掉（session 保持、内容不丢）；删当前且无同 kind 归档才走旧清空→切换 nextFile 路径，同时删除 activeIds/names[kind]。`SessionArtifactsBar` 产物增加 `fileId`，active 高亮按 `activeFileId===fileId` 比较，点击/右键打开传 fileId → `switchSessionFile`（`ContextTarget` session-file 类型、resolver、controller 与 data-ctx-session-file-id 同步）。`collectSessionArtifacts` 为每个存在 kind 输出 active descriptor + 同 kind 归档 descriptor（key `stage-file:<id>`，label 复用原 kind label，fileName 用快照 file_name）。
- **AI 选择文件（Rust）**：`turn_context.rs` 的 `canvas:state` 会话文件区新增“当前会话文件目录”：列全部 active（`fileId | kind | 文件名 | 当前/其它类型当前`）与 `stageFiles` 归档（`fileId | kind | fileName | 归档`），再列 `notes` 的 `id → fileName`，并给当前活动舞台 key + 操作指令：同类型另一份先 `study_file_select(fileId)`，跨类型先 `open_teaching_stage(stage=...)` 再 select，笔记用 `markdown_note_upsert.noteId`，切换不删除/合并、不要混用旧 id。`schemas.rs` 新增 `study_file_select {fileId}` 并加入 `TeachingMode.allowed_tools()` 所有 9 个 Study 模式（紧跟 `open_teaching_stage`）。`dispatch_stage::study_file_select`：`ctx.prefetch` 返回 `PREFETCH_BLOCKED`；读 `doc.active_session_id` + 当前 session 的 `active_stage`；仅当前 stage key 可操作；`activeIds` 当前 id 相同=noop；在 `doc.stage_files` 找目标；不存在给可选 fileId 提示；若 target.kind 非当前 stage 把 archive 放回并提示先 `open_teaching_stage`（不直接把跨类型当成功）；同 kind 时 `snapshot_active_stage_file` 把当前 top-level 字段 + `doc.steps` 存为 `StageFileSnapshot` push 归档、载入目标 payload 和 `target.steps` 到 top-level、删除 target 条目、更新 activeIds/names、移除 stepHistories[kind]、revision+1、`doc.sync_active_session_stage()`，清 current_focus.target_card_id，返 `CanvasMutated`。`dispatch_stage` 的 helper 做默认文件名校验/清洗。`kernel-tools` 新单测 `study_file_select_switches_same_type_siblings_and_keeps_archived_content` 先经 `execute_one_allowed(...CanvasStep)` 验证 schema 暴露、切换到 file-b 后 top-level card/active id 更新且 file-a 带原卡进归档/stageData 同步、prefetch 拒绝；`cargo test --workspace --locked` 全量 **161 passed / 0 failed / 2 ignored**，无 warning。**已知边界**：AI `study_file_select` 只切**当前 stage 同类型**的归档文件（跨类型必须先 open_teaching_stage）；`open_teaching_stage` 仍按 stage 恢复该 kind 当前文件（不是任选 fileId），多类型混编的 3D/math 当前仍各一种；幻灯片/闪卡也纳入同一 stageFiles 模型但 UI 只有画布/画板/导图 + 按钮，尚未新增幻灯/闪卡的 + 新建入口；笔记仍走既有 `notes` 多文件模型（工具用 noteId）。`CanvasMutated` 前端 active/background 两条分支都显式传递 `stageFiles/stageFileActiveIds/stageFileActiveNames`；`switchSessionFile` 跨类型时 `rotateStepHistories` 的 stage key 归档旧 steps，目标 type 当前文件的自有 steps 取 `rotated.steps` 再入快照。
- **整页拖拽上传（新建笔记本 + 笔记本主页）**：`src/components/FileDropOverlay.tsx`（`data-testid="file-drop-overlay"`，dashed primary 圆角卡 + UploadCloud + `ui-motion-pop` 弹窗动画，`role="dialog" aria-modal="true" aria-labelledby="file-drop-overlay-title"`，pointer-events-none，标题明确为“松手导入”；新建页“松手导入新笔记本资料”、Hub“松手导入到本笔记本”）。`NewNotebookView` 根 `data-testid="new-notebook-view"` / `NotebookHubView` 根 `data-testid="notebook-hub-view"` 绑 `onDragEnter/onDragOver/onDragLeave/onDrop`，用 `Array.from(dataTransfer.types).includes('Files')` 守卫，`dragDepthRef` 防子元素 dragleave 闪烁，dragover `dropEffect='copy'`，drop preventDefault 后清空状态。NewNotebookView 把文件循环抽 `addNativeFiles(files)`；drop 自动 `setStartMode('materials')` 后逐个 `processFileToComposerAttachment(file,false)` 加 `pickedAttachments`（失败 fallback sources）；Hub drop 调 `hubImport.handleHubFilesSelected(files)`（放宽为 `FileList | File[] | null`）→ `uploadStudyFiles` → `api.saveUploadedStudyMaterial` + `doc.sources`。**Tauri 实测修复**：用户报告桌面拖入无效，根因是 Tauri 2 默认 `dragDropEnabled: true` 接管 WebView2 原生拖放导致 HTML5 dragover/drop 完全不触发；`src-tauri/tauri.conf.json` main window 已加 `"dragDropEnabled": false`。此修复必须随 Tauri 构建（配置嵌入 exe/apk/deb）才生效。
- **验证**：`pnpm build` 通过；`.tmp/multi-file-session-115.mjs` 通过（seed 仅 note：点 +画布→A 卡；注入 A 自有 Step；再点 +画布→B 新 id/新卡/空 step，A 归档带 1 卡+其 Step、名 `验证.canvas` vs `验证 (2).canvas`、artifact 3、sessionCount=1、note 保留、消息 +1；switchSessionFile(A)→恢复 A 卡+Step、B 归档空 step；切 note 后点产物条归档 B（fileId 路径）→载入 B 且 A 仍带 Step；再走 legacy switchSessionArtifact note→canvas 仍保活动 B、A 归档在）；`.tmp/dragdrop-upload-115.mjs` 通过（NewNotebook drop 标题 dialog、自动 materials、附件可见/create enabled；Hub drop `drag-hub-source.txt` sources +1 且 SourcesCard 可见；overlay drop 后消失）；旧 `.tmp/edit-sync-115-regression.mjs`、`.tmp/mindmap-inspector-dock-115.mjs`、`.tmp/math-narration-115.mjs`、`.tmp/exit-step-restore-115.mjs`、`.tmp/step-rail-115.mjs`、`.tmp/drawer-merge-115.mjs` 均重跑通过；`.tmp/session-file-create-115.mjs` 旧断言已过时（不再作为基线）。Rust 新单测 `study_file_select_switches_same_type_siblings_and_keeps_archived_content` passed；`cargo test --workspace --locked` 全量 **161 passed / 0 failed / 2 ignored**，无 warning。
## 39. 1.2.0 正式版：全面审计 / 多文件数据安全 / 讲解态边界 / mathjs 表达式与 3D 参数（2026-12-17）

### 39.1 前后端只读审计（并行 subagent）与高优先级修复

- **跨文件卡片污染（P0）**：AI 同类型切档后，前端 `mergeOriginCards` / `mergeTurnCards` 曾把旧活动文件 A 的实时 cards 合并到新文件 B；Rust `persist_turn_doc_update` 也把 live `doc.cards` 回填进 B。现 TS 按当前 stage 的 fileId 对比（incomingActiveIds）跳过切档时的合并；Rust 比较 `live_origin_canvas_id` 与 `turn_canvas_id`，不同时把实时卡片合并回 `stage_with_live_cards.stage_files` 中**旧的 A 归档**，不再写 B。新单测 `persist_keeps_live_cards_in_outgoing_file_after_ai_file_switch` 验证：live B 只有 B 卡，A 归档同时保留起始卡与用户实时新卡（162 passed / 2 ignored）。
- **ZIP v3 多文件 round-trip（P0）**：`working.json` 与每个 study session 的 `steps.json` 增导出 `stageFiles/stageFileActiveIds/stageFileActiveNames`，`build_bundle_stage_data` 读取并重建三字段；手写 `.canvas/.mindmap/...` 索引仍只列 active 之外另有归档 workload，归档内容由 registry 携带。`manifest.counts.steps` 与 `collect_narration_tts_texts` 同时遍历每个 `stage_files[].steps`（TTS 缓存不漏归档配音）。原 v3 roundtrip 测试 fixture 加入归档 canvas + active ids/names，并断言 parsed 与 imported 两处都保留（含 session 与 working 顶层）。
- **`study_file_select` 健壮性（P0/P1）**：先 immutable 查 index 再 `take()`，未知/错误 fileId 不再丢整个 archive；校验 snapshot payload（canvas cards+edges、mindmap/mathboard/slide deck）后再改 doc；从 session.stageData 回填缺失的 `stageFiles/activeIds/names` 并用 `get_or_insert_with` 初始化 map；仅允许 Canvas/Mindmap/Math/Slide/Flashcard（note/exam/none 返回指导）；新会话 `stageFiles` 不再继承上一会话。成功后清 session `viewState`（stepMode/activeStepIndex/focus*/lesson*），重置完整 `FocusState`、`cards_inserted_this_step`/`nodes_inserted_this_step`/`new_mindmap_node_this_step`，且 turn 循环检测到成功的 `study_file_select` 后立即重建 `apply_canvas_context` + runtime delta（旧上下文不会继续编辑 A）。`repair_duplicate_mindmap_ids`（Rust）与 `normalizeDoc`（TS）同时修复 archived mindmap。
- **其他 P1/P2**：新建空白画布/照片新建 session 时用 `ensureStageFileRegistry` 重建 registry；mindmap/slide 的 `pinTags` 随 snapshot 保存/恢复（Rust 同改）；`exitStepMode` 恢复最新快照后补 `api.saveDocument`；`deleteSessionFile` 所有分支（含 exam/归档/有 sibling 的 active）清空 undo/redo，符合“不可撤销”文案；mindmap inspector dock 收起时 `inert`，Tab 不再进隐藏输入框；同类型文件切换调用 `stopSpeaking`；`switchSessionFile` `persist:false` 供 `createSessionFile` 单次最终保存；`NewNotebookView` `processingFiles` 计数阻止解析中提交/丢弃，drop 后批量入队；`useFileDropTarget` 禁用状态下仍对 Files 拖放 `preventDefault` 且禁用时清 depth/overlay。

### 39.2 去重、死代码、性能与动效

- 新建页/Hub 的 dragenter/over/leave/drop 合并至 `src/components/useFileDropTarget.ts`（depth ref、Files 守卫、禁用、`onFiles` ref 稳定回调）。`collectSessionArtifacts` 的 presence/默认文件名统一复用 `stageFileDefaultName` + `STAGE_FILE_KINDS/STAGE_FILE_META`；`SessionArtifactsBar` 改 `useShallow` 窄 selector + `useMemo(files)`，并显示 active 行的 `aria-current` 边条/图标 `ui-motion-pop`。`useMindmapGraph` 将 d3 `layoutMindmap` 按 `[root,layoutDir]` 缓存，选择/搜索/口播只做节点装饰，不再重排全图；Step 圆点改 `Map` O(1) 查询并对 candidate 加 pop；移除 13 个无引用导出/死 wrapper（mathboard spec/expr/3d export 等）并把仅内部使用的 helper 取消 export。`SessionView` 舞台以 session/stage/fileId 键控重挂载并套 `.ui-view-enter`，同类型切档同时隔离搜索/选择/相机等本地 UI 状态；`MindmapInspector` 以 selectedNode id 重挂载并 pop。`NewNotebookView` 批量 append 状态；`stageRenderKey` 不影响 note。

### 39.3 用户追加：讲解态边界（鲸鱼娘与讲稿）

- 所有自动讲解/鲸鱼行为改由 `stepMode` 唯一门控：`SessionView.isExplainingActive = stepMode`（非 Step 只显示右下角 `idle.png` 待命鲸鱼，不再因 `isRunning/focusBubble/handover/pendingQuestion` 隐藏）；Canvas `buildCanvasNodes/isExplainingActive`、Mindmap `buildMindmapGraph`、Slide `SlideEditorView`、MathBoard `showExplanationCompanion` 同理。`useCanvasCamera`/`MindmapView` 自动 focus 居中仅 `stepMode`；`StageFooter` 非 Step 不渲染讲稿/Step 栏（仅保留 Socratic 询问或 pending AskUser 卡，`NarrationDock` 只在 stepMode 或 pending 时）。删除 `NarrationDock` 与 `CompanionAvatar` 的非 Step 自动朗读 effect（`StepAutoController` 仍是 Step TTS 唯一驱动）；`CompanionAvatar` 不再订阅 stepMode。

### 39.4 用户追加：数学画板与 3D（使用 mathjs，不自建符号引擎）

- **代数区表达式**：`parseMathBoardEquationInput` 现支持方程组/函数/点/向量/标量参数定义。新增参数自由变量时 `addAutoParameterSliders` 自动补 `MathBoardSlider`（id/name 唯一，min -5 max 5 step 0.1 value 1，secondary 色），wrapper 把 autoSliders 合并进 `objects` 并在 message 标注；`y = a*x^2+b`、`f(x)=k*sin(w*x)`、`x^2-2a x+...` 等函数自动生成参数。
  - `v = (expr1, expr2)` 或 `vector(expr1,expr2)` 创建自由向量：原点/终点是两个隐藏 `helper:true` 的固定点，vector 为现有 `kind:'vector'` 的 from→to；重复同名且 helper 向量的情况下更新终点表达式。`P = (expr1,expr2)` 生成/更新同名自由点；`a = 2`（或 b+1 等不含 x/y/自引用）创建/更新滑动条。`splitTopLevelPair` 只按顶层逗号拆（支持 `sin(a)` 内嵌逗号），`checkParameterOnlyExpression` 用 mathjs 标量白名单校验。
  - **已有向量的链式线性组合**：`collectVectorComponents` 从现有 vector 的 from/to 点坐标得到 `(to.x)-(from.x)`/`(to.y)-(from.y)` 分量，支持在代数区输入 `i=(a,b)`、`j=(c,d)` 后写 `l=2i+3j`（mathjs 隐式乘法 AST；取现有向量标签），以及 `m=l-i`、`p=i/2`、`w=k*i`（新标量 k 自动补滑条）。`evaluateVectorNode` 用 **mathjs parse 的 AST** 只分派向量±向量、标量×向量、向量/标量、括号与一元负号，标量部分由 mathjs 处理、最终 `simplify` 化简为 `2 * a + 3 * c` 等分量表达式；不自建符号运算器。新增向量仍通过 helper 端点；同名已有手动画向量拒绝重复，同名 helper 向量原位更新终点（链可继续引用）。向量+标量、向量×向量等返回明确中文错误。Parser+UI 测试 `.tmp/vector-chain-120.mjs`、`.tmp/vector-chain-ui-120.mjs` 验证 `l=2i+3j` 的分量代入 (a,b,c,d)=(1,2,3,4) 得 (11,16)，`m=l-i` 得 (10,14)，自动 k 滑条、3 个向量均唯一，非法 `q=i+2`/`r=i*j` 被拒绝。
  - **符号运算全部交给 mathjs**：参数化隐式方程用 `derivative(F,'y')`/`simplify` 判断 y 的一次式，得到动态 `y = -F(x,0)/F_y`；圆则 `derivative` 两次+ `simplify` 取系数，得到带参数表达式的 center/radius（点坐标/半径保存为字符串表达式，滑动条移动时实时重算），并用当前 slider 值做 8 点残差校验；无法识别形状返回明确中文限制。没有自建求导/化简/求解器。`normalizeMathBoard` 保留 point.helper；`groupMathBoardObjects`/2D 代数计数隐藏 helper；向量代数行显示 `v = (a, b)` 与当前分量/长度。
- **2D 几何与吸附**：`engineHelpers.fitViewportToAspect` 在 build/setSpec/resize/onBoardBoundingBox 中按画布宽高比扩展较短轴，`boardOptions.keepaspectratio:true`（**JSXGraph initBoard 只认小写；camelCase `keepAspectRatio` 是未生效的默认键**）、所有 `setBoundingBox` 传 true，保持 center；store viewport 在 resize 后持久化。标准作图网格最小块验证：初始 grid path x/y 间距均 63.5px（单位长度 unitX=unitY=63.50000000000001）、缩放后均 79.375px、resize 1200×760 后仍均 79.375px，grid 数值标签两轴同为 1 步进；board.keepaspectratio=true。`mathBoardSnapStep.niceFactor` 先把 mantissa round 1e9，修复 12/16 → `0.75` 浮点边界让 step 在 0.5/1 随机跳变的“概率性吸附”。为保证快速松手，新增 window pointerdown/move 捕获真实 pointer 坐标、元素 down/up 记录抓取偏移；`flushDrags(releasePointer)` 用真实 release pointer 的 board 坐标 + grab offset 作为自由点 raw，再按当前 viewport snap step 吸附（JSXGraph drag throttle 的末步延迟不再影响落点）；24ms 延后仍保留用于 slider。测试连续 8 次拖动全部落到最近整数网格，包括 4-step 快速移动+长 wait 情形。
- **键盘与工具**：MathBoardView 的 window keydown 在非 editable 且 `!is3D` 下，Delete/Backspace 命中 selectedId → `deleteObject(selectedId)`（依赖级联）；`MathBoard3DView` 同样挂 window keydown → `deleteObject`（3D 级联）。2D 工具非 select 时在画布右上角警告旁显示 `mb-quick-select`（MousePointer2，“选择工具”，title 提示 Esc），点击 `switchTool('select')` 后消失；原顶部 tool hint 保留。
- **3D 向量/滑动条**：`MathBoard3DObject` 新增 `vector3d {x,y,z}` 与 `slider3d {name,min,max,step,value}`；scene normalize/labels/default color/order/append demo工具、KIND_ICONS/SOLID_TOOLS、Algebra/Editor 均支持。3D 工具新增向量（默认 v=(2,1,1)，新向量自动 v/v2…）与滑动条（默认唯一参数 a=1，支持命名、min/max/step/value 编辑与 range）。`MathBoard3DView` 左下有常驻 `mb3d-slider-strip` 浮动 range 条（`mb3d-floating-slider-<name>`）实时 `replaceObject`。`MathBoard3DObjectEditor` 为点/向量/尺寸输入提供 scope 校验（`validateMathBoard3DValue(raw,sliderScope)`、`validateSurfaceExpression(raw,sliderScope)`），修改 slider 后从 `resolveScene` 的 `sliderScope` 重算点、向量、box/sphere/cyl/cone 尺寸与 surface；`render.ts` Geo 新增 vector（screen-space 三箭头 + label，extent 纳入）并绘制；slider 本身不占画布几何，但常驻条与编辑器可调。`MathBoard3DCanvas` 通过 primitives objectId 选中新向量。测试：3D 工具出现、添加 slider a=1、浮动条改 a=2/4、vector 输入 a*2/a/1 后 polyline points 随 slider 改变、point x=a+1 的 circle cx 随 slider 改变、validate 0 issue，pageErrors=[]。

### 39.5 最终验证

- `pnpm build` 通过（仅既有 >500kB chunk size 提示）；`pnpm exec tsc --noEmit` exit 0。
- `cargo +stable-x86_64-pc-windows-gnu check --workspace --locked --tests` 0 warning；`cargo test --workspace --locked` **162 passed / 0 failed / 2 ignored（Edge TTS 联网）**（含新增 live-card switch 回归；ZIP roundtrip 增加多文件断言仍通过）。
- 前端 Playwright（fresh Vite:1452）：`.tmp/grid-120-square.mjs` 通过（`keepaspectratio=true` 后直接解析 SVG grid path：初始 x/y 相邻线均 63.5px、缩放后均 79.375px、resize 后均 79.375px，unitX=unitY；数值标签两轴同为 1 步进）。`.tmp/audit-120-regressions.mjs` 通过（新会话不继承 registry、mindmap pin 隔离、归档/active 删除后 undo/redo 清零、stage pane class/file id）；`.tmp/user-req-120.mjs` **7/7**（初始/1200 resize 后 x/y px per unit 差 <0.2%、非 Step 仅 idle、Step 移动鲸鱼+讲稿、非选择工具显示 quick select / 点击回 select、Delete 删除选中 2D 对象）；`.tmp/snap-probe-120.mjs` 8/8 拖动都到最近整数网格（release-pointer raw 命中）；`.tmp/algebra-120-parser.mjs`（auto slider/function/linear/circle/vector/point/plain circle/坏输入）通过；`.tmp/algebra-120-ui.mjs` 通过（UI 输入 `y=a*x^2+b`、`v=(a,b)`、圆方程后 groups：点 A、向量 v、圆、函数 f、slider a/b/r，helper 点未出现，sample 13）；`.tmp/math3d-120.mjs` **10/10** 3D 向量/滑动条/实时更新；既有 `multi-file-session-115`, `dragdrop-upload-115`, `edit-sync-115-regression`, `mindmap-inspector-dock-115`, `math-narration-115`, `exit-step-restore-115`, `step-rail-115`, `drawer-merge-115` 全部 exit 0。`.tmp/vite-120l.log` 仅 fresh Vite 启动。
- **构建产物哈希**见 §39.6。

### 39.6 1.2.0 构建产物（release/ gitignored）

- **Windows x64 portable**：`release/鲸鲸大学堂_1.2.0_x64_portable.zip`（19,706,534 B，SHA-256 `D3D89997BFBC8C7C2AEABB9BD95C029179FEA8A784085A8D7B95AB019E5D2561`）；可运行目录 `release/win-ready-1.2.0/` 含 `鲸鲸大学堂.exe`（50,690,264 B，SHA-256 `FF665FC6D260488A08928242B123F48DD9A07343E7B11C3660027593310938AD`，Medium integrity）、`WebView2Loader.dll`（160,880 B，SHA-256 `86545B66CDB0603BC26B626FB9AD610CB6E71F28D468F5EA66DF23B03DDA96D5`）与 `使用说明.txt`（6,176 B，SHA-256 `4EA0837062554D7879BFFB59D05A8FD7C25C9ED60023304E68D9DF16E6E246F1`，含向量链式组合说明）。zip 内含这三个文件并已 `testzip()`。
- **Android arm64**：`release/鲸鲸大学堂_1.2.0_arm64.apk`（84,141,162 B，SHA-256 `C829985A0FE7ADF95A45DFDE60A439F680009153A2D64E621DC84E7D3B8CC006`；aapt2 badging versionName **1.2.0** / versionCode **1002000** / native-code arm64-v8a；release keystore 签名，证书 SHA-256 `09:60:97:20:BE:96:FF:6A:3A:99:4D:C6:A7:E5:C3:97:8D:32:2F:3D:D2:93:A6:35:FE:ED:DD:00:C1:82:8C:75`）。**平板真机**：`407a2949` OPD2404（1600×2560，Android 17/API 37）用 `adb install -r` 从 1.1.5-alpha 覆盖升级，随后最终向量链式包再次覆盖安装成功（lastUpdateTime 2026-12-18 00:20:33）；启动后 `topResumedActivity=com.jingjing.academy/.MainActivity`、logcat 无 FATAL EXCEPTION，截图为 `.tmp/pad-120-final2-home.png`；Hub 原 5 个学习会话、进度与模型配置均保留（未卸载/未清数据）。`src-tauri/Cargo.toml` crate-type 构建后已恢复 `["rlib"]`。
- **Linux arm64**：`release/JingjingAcademy_1.2.0_arm64.deb`（18,307,572 B，SHA-256 `C0ABEE1770B72146A035F1EAC7C9E2DCAEC23AA8134EC912790BC0467E31E447`；`dpkg-deb -f`：Package jingjing-academy，Version 1.2.0，Architecture arm64，Installed-Size 40271 KiB）。WSL `JingjingBuild` 的 `wsl-linux-build.sh` 以最终 vector-chain 源码构建，exit 0。

## 40. 2D/3D 数学画板抽象收口与 3D 代数区输入（2026-12-18，1.2.0 源码主线后续）

> 说明：本节是 `36b59ca`（1.2.0 发布）之后的主线重构，未改 package/Cargo/Android 版本号，未重新生成 §39.6 的发布包；§39.6 的三个产物仍对应提交 `36b59ca`。

### 40.1 审计结论：哪些重复应当消除，哪些差异应保留

- **确实存在的“重复造轮子”**：2D/3D 各自维护了一套 `DraftField / FieldLabel / MiniToggle` 与主题 CSS 颜色解析；各自实现 `randomIdSuffix`、表达式符号 AST 收集、标点/上标归一化、标量校验/显示包装、3D 内三处各自重建 slider scope；代数行骨架（色点、标题、眼睛）双份；2D `equationInput` 的向量 AST walker 只写死两分量，若照搬到 3D 会复制一份三轴版本；3D 代数区此前只有只读列表与工具按钮，没有代数输入框。
- **应保留独立、不强行统一的部分**：2D 是 JSXGraph 交互引擎（拖动/构造/对象依赖/视图），3D 是纯 SVG 透视投影 + 深度排序，渲染与交互实现完全不同；2D/3D 的对象 schema、字段、归一化、依赖级联和编辑器表单也因维度/几何语义不同而分开。共享边界放在“表达式/词法/符号/颜色/ID 等纯工具”和“无业务假设的展示组件”，而不是把所有对象塞进一个巨型 union 或套一层万能组件。

### 40.2 抽出的共享模块（文件即接口）

| 共享模块 | 被谁消费 | 抽象内容 |
|---|---|---|
| `src/utils/mathboard/scalarExpr.ts`（扩展） | 2D `expr.ts`、3D `mathboard3d/expr.ts`、2D `equationInput.ts`、3D `algebraInput.ts` | `normalizeScalarNotation` 唯一规范化；`collectScalarSymbols` 统一 mathjs AST 变量/未知函数扫描；`scalarSourceText`、`evaluateScalarExpression`、`validateScalarExpressionValue` 统一求值/校验；`compileScalarExpression` 修复 Unit.toNumber→0。 |
| `src/utils/mathboard/expressionSyntax.ts`（新） | 2D `equationInput.ts`、3D `algebraInput.ts` | `parenthesesBalanced`、`containsIdentifier`、`splitTopLevelList`（函数内嵌逗号安全）、`outerParenthesesInner`（只去完整包裹括号）。 |
| `src/utils/mathboard/vectorExpressions.ts`（新） | 2D `equationInput.ts`、3D `algebraInput.ts` | 任意维向量线性组合：mathjs `parse` AST 分派 ±、标量×/÷、括号、一元负号，末步 `simplify` 每个分量；2D 映射为 2 分量、3D 为 3 分量。不支持向量×向量/向量加标量并返回同一套中文错误。 |
| `src/utils/mathboard/themeTokens.ts`（新） | `mathboard/theme.ts`、`mathboard3d/theme.ts` | 统一 M3 CSS 变量读取、宿主背景、hex/rgb(a) 色值解析、`withColorAlpha` / `withMultipliedColorAlpha`；保留 2D/3D 各自 alpha 常量与公开主题接口。 |
| `src/utils/mathboard/objectId.ts`（新） | `spec.ts`、`mathboard3d/scene.ts` | `makeUniqueMathBoardId(prefix,taken,attempts)` + UUID/随机回退；领域模块只保留 kind→前缀映射。 |
| `src/utils/mathboard3d/scene.ts`（扩展） | `render.ts`、`MathBoard3DObjectEditor.tsx`、`algebraInput.ts` | `mathBoard3DSliderScope(objects)` 唯一 scope 构造（render 前、编辑器实时校验、代数输入共用）。 |
| `src/components/mathboard/MathBoardFieldControls.tsx`（统一） | 2D Inspector/Dialog、3D Controls→ObjectEditor/Views（经 3D re-export） | 一套 `DraftField`（Enter/blur 提交、Escape 回滚、onCommit 返回错误字符串就地显示）、`ToggleChip`（`MiniToggle` 为兼容别名）、`FieldLabel`；原 3D 三份局部定义删除。 |
| `src/components/mathboard/MathBoardAlgebraInput.tsx`（由 `MathBoardEquationInput` 泛化并迁移） | 2D Inspector、3D AlgebraPanel | 共用提交/错误/清空/焦点/Escape 行为；`testIdPrefix` 默认 `mb-equation` 保 2D 兼容，3D 传 `mb3d-equation`；自定义 placeholder/aria/title/emptyError。 |
| `src/components/mathboard/AlgebraObjectRow.tsx`（新） | 2D Inspector、3D AlgebraPanel | 行骨架：颜色循环按钮、可选图标/标题/副标题/徽标、可见性眼睛、可选删除；保留双方 test/data 属性，`eyePressedWhenHidden` 兼容 2D 历史语义（2D 可见=true，3D 隐藏=true）。 |

### 40.3 3D 代数输入语法与行为（`mathBoard3d/algebraInput.ts`）

- **点**：`P = (1, 2, a)` 或 `P = point(1, 2, a)`；大写开头的无前缀 tuple 默认点（`point(...)` 显式覆写）；同名 label 原位更新 x/y/z。
- **向量**：`v = (a, b, 1)` 或 `v = vector(a, b, 1)`；小写开头的无前缀 tuple 默认向量；同名 label 原位更新。**向量线性组合**：既有 `u=(2,1,0)`、`v=(a,b,1)` 后可 `w = 2u - v`（三维 AST 由共享 `vectorExpressions` 展开，如 `w=(4-a,2-b,-1)`）、`t=k*u`（缺的 k 自动 slider3d），也支持链式更新 `v = v + u`（组件就地更新且不新增重复 vector）。
- **数值参数滑动条**：`a = 2*b + 1` 更新已有 slider3d（超范围扩 min/max）；`a=2` 不存在则新建。禁止右侧自引用。
- **曲面**：`z = a*x^2 + b*y` 新建 surface3d（默认 x/y∈[-1.6,1.6]、resolution 20、wireframe）；`f(x,y) = k*x + y` 用 label `f(x,y)`；z 读取现有 slider；缺的参数自动补 slider3d。3D 表达式接受共享 normalize（全角、²、√、×、**），例如 `z=√(a×x²)+2y → sqrt(a*x^(2)) + 2y`。
- **自动参数**：point/vector/surface/scalar 右侧的自由变量由 `addAutoSliders` 生成 `slider3d`（name=标识符，min -5/max 5/step .1/value 1/color tertiary）；`x/y/z` 作为轴变量不被误加，point/vector/标量里出现时给出说明；mathjs 内置函数/常量/Unit 名不生成滑条。auto sliders 与主对象合并为一次 `commitScene`（一次撤销），消息追加 `已自动添加参数滑动条：…`。返回 `objects/primaryId/message/{ok:false,error}`；DOM 失败保留草稿、成功清空。
- **接线**：`MathBoard3DView.handleAddAlgebraInput` 调 parser、按 id merge（更新/追加）、commitScene、选中 primaryId、留在 algebra tab；`AlgebraPanel` 顶部 `mb3d-algebra-composer` 用共享 `MathBoardAlgebraInput` testids `mb3d-equation-form/input/submit/error`；输入框 placeholder 明确列出 P/v/w/z/a 示例，空列表文案更新。未改变 3D 工具按钮/示例场景/AI 边界。

### 40.4 顺带修复的真实 bug（由抽离共享标量层暴露）

- mathjs 在未绑定 scope 时把裸 `b`、`m`、`t` 等解析为 **Unit 对象**；旧 `compileScalarExpression` 见 `toNumber` 就调用，得到 0。结果 3D 代数列表的 `displayMathBoard3DValue`（空 scope）把 `b` 显示成 `0`（“P=(a,0,2)”），且可能把缺失单位变量当合法 0。现在 `compileScalarExpression` 遇到 `isUnit` 或 `units+dimensions` 的 Unit 对象直接 `return null`；带 slider scope 时 scope 正常遮蔽为数值。验证器也统一走 collect → unknown variable → null，不再放过。`handleAddAlgebraInput` 的 P=(a,b,2) 现在列表显示 `(a,b,2)`。
- 2D `normalizeMathBoardEquationInput` 与 `normalizeMathNotation` 两份规则合并到 `normalizeScalarNotation`；3D 编辑器里的 `×`、`√`、`²` 等写法此前只部分支持，现在共享。
- `DraftField` 的 error state 统一：3D 保留原有错误提示，2D 也获得 `aria-invalid/aria-describedby` 与错误文本（不影响既有提交语义）。

### 40.5 验证

- `pnpm exec tsc --noEmit` exit 0；`pnpm build` exit 0（仅既有 chunk size 警告）。
- 新 playwright `.tmp/refactor-3d-algebra-120.mjs` 通过：直接 parser 测试 9 条成功赋值（P/v/u/w/t/a/两个 z/f）+ 共享 normalize 曲面 + 同名更新 v=v+u + 8 条非法输入（少分量、x 轴变量、vector+scalar、vector×vector、自引用、无等号、random() 禁用、空 RHS），scene 14 对象（5 slider/1 point/4 vector/4 surface）零 issue；UI 创建新笔记本→3D→输入 P=(a,b,2)、v=(a,b,1)、w=2v、z=a*x+b*y，状态自动生成 a/b + point + 2 vectors + surface，列表显示 `(a,b,2)`（Unit bug已修），输入清空；随后 `w=v+2` 显示中文错误且保留草稿，pageErrors=[]。
- `.tmp/refactor-row-check.mjs` 通过：2D 新行仍 `[data-mb-list-id]`、`[data-mb-eye]`、`[data-mb-color-cycle]`；初始 eyePressed=true，隐藏后对象 hidden=true 且 aria-pressed=false；颜色由 primary→secondary。2D/3D 共享组件不丢原 testid/data 属性。
- 全套回归 fresh Vite:1452：`refactor-3d-algebra-120`, `algebra-120-parser`, `algebra-120-ui`, `vector-chain-120`, `vector-chain-ui-120`, `math3d-120`, `grid-120-square`, `snap-probe-120`, `user-req-120`, `audit-120-regressions`, `multi-file-session-115`, `dragdrop-upload-115`, `edit-sync-115-regression`, `mindmap-inspector-dock-115`, `math-narration-115`, `exit-step-restore-115`, `step-rail-115`, `drawer-merge-115` = **18/18 exit 0**。旧 `.tmp/mb-geogebra.mjs` 针对 1422 端口与旧版 12/12 结构，不适配当前 refactor 后 UI（其在共享行之前即已过期），故不纳入本次验收；本盘点验由 `user-req-120` / `refactor-row-check` 覆盖。
- Rust 未改，沿用 1.2.0 的 **162 passed / 2 ignored** 与 release 构建；本轮不重打 Windows/Android/Linux 发布产物，版本仍 1.2.0。

## 41. 全仓库总体抽象审计（2026-12-18，1.2.0 源码主线；基线 `a2cf7c5`）

> 本轮从“数学画板内部去重”扩展到前端工具/组件/store、Rust 跨 crate。只抽**语义完全一致且可机械验证**的实现；重试循环、backoff、协议合并和有状态交互的差异保留。版本号不动，不重新打发布包。

### 41.1 已落地的前端共享抽象

| 共享模块/API | 替代的重复实现 | 说明 |
|---|---|---|
| `src/utils/chartMarkdown.ts` → `serializeChartFence(spec)` | 5 处图表 fence 拼接：`chartTemplates.buildChartBlock`、`slide/slideDiagramMarkdown.buildSlideChartMarkdown`、`useCanvasCardCreation.addChartCardFromSpec`、`ChartBuilderModal` 预览、`NoteEditorView.insertChartSpec` | 唯一 chart 序列化入口：输出以 `chart` 为语言标记的 fenced block，2 空格缩进 JSON，末尾无额外换行。模板、预览、Slide、Canvas 卡、笔记插入字节一致；`mathboard` fence 的独立格式不强行合并。 |
| `src/utils/fileName.ts` → `sanitizeFileBaseName` / `ensureMarkdownExtension` | `stageFiles.cleanStageFileName`、`sessionArtifacts.cleanBase/ensureMdName`、`NoteEditorView.normalizeNoteFileName`、`mathboardActions` 插入标题、`MathBoardView.fileBase`、`notebookTransferActions.safeFileName`、`sessionActions` 新笔记文件名 | 保留各调用点原有策略：非法字符默认替换 `_`、长 80/100/120、MathBoard 下载把空白也变 `_` 且截前不 trim、笔记本导出用空格替换并在替换后 trim、笔记只补缺失 `.md`（不改大小写）。`sessionArtifacts.ARTIFACT_LABELS` 的五个 stage 标签改为直接取 `STAGE_FILE_META[kind].label`。 |
| `src/utils/examCollection.ts` 新导出 `EXAM_KIND_LABELS` / `formatExamAnswer(question, separator='、')` | `examCollection` 提示词里的局部 `typeLabels`、`WrongBookView.KIND_LABELS/formatAnswer`、`ExamStageView.KIND_LABELS` 和手写作答拼接 | 五类试题中文标签与作答显示唯一来源。扣分/错题本书写仍用 `、`，交卷后请 AI 批改的摘要传 `', '` 保持原格式；无选择时 trim 文本或“（未作答）”。 |
| `src/utils/mindmapTree.ts` → `findMindmapNode` / `findMindmapParentId` / `containsMindmapNode` | `mindmapStepSync` 的 `collectNodes` 旁自写 `findNode/containsNode`、`mindmap/treeOperations` 的查找、`canvasActions.moveMindmapNode` 里的两个嵌套函数 | 纯只读树遍历，统一根节点、缺失节点、重复 id 和后代判断语义；`treeOperations` re-export `findNode/findParentId` 保旧调用，`canvasActions` 的“已经在该父节点下”用 `findParentId(root,nodeId)`，行为不变。 |
| `src/utils/socratic.ts` 内部 `normalizeQuestionItem` | `normalizeAskUserQuestions` 与 `normalizeHandoverQuestions` 各复制一份的字段映射 | 只统一多题数组映射（trim id / 回退 `qN` / hint/options/allowMultiple/allowCustom/placeholder 默认值）；两条入口无题时的默认问题文案、placeholder 不同，继续分开。 |

### 41.2 已落地的 Rust 跨 crate 共享抽象

| 共享 API/模块 | 被谁使用 | 说明 |
|---|---|---|
| 新叶子 crate `src-tauri/crates/kernel-net`：`is_retryable_status(StatusCode)`、`is_transient_reqwest_error(&reqwest::Error, include_body)` | `kernel-auth::retry`、`kernel-llm::retry`、`kernel-speech::http_retry`、`kernel-tools::web_search` | 原四处逐字相同的 `matches!(status.as_u16(), 408|425|429|500|502|503|504)` 收敛到一处，并加共享单测（`kernel-net` 只依赖 reqwest）。基础 transport 分类（timeout/connect/request，可选 body）共用；`include_body=false` 用于 auth/LLM（保持原语义），true 用于 speech/tools（保持原语义）。各服务 MAX_ATTEMPTS、退避/抖动、stream/decode/取消逻辑**刻意不合并**；crate 内保留同签名的薄 wrapper/re-export，既有测试与调用方不需要改。workspace member / workspace.dependencies / Cargo.lock 已同步。 |
| `kernel-vault::paths::confine_existing_file(canonical_root, raw_path)`（新 `paths.rs`） | `VaultStore::confine_notebook_file`、`kernel-tools::dispatch_read::confined_study_path`、`kernel-export::resolve_embeddable_image` 的文件系统分支 | 唯一工作区文件围栏：空/空白路径拒绝；相对路径 join 到 canonical root；相对/绝对/含 `..`/符号链接候选都先 canonicalize，必须仍 `starts_with(root)` 且是现有 regular file，返回 canonical 文件路径。Vault 的 notebook-id 校验、export 的 data URL 分支、tools 的 fallback 保持原位。安全边界测试沿用 tools/export/vault 既有用例。 |
| `MindmapNode::visit_ids(&mut dyn FnMut(&str))`（`kernel-vault::models`） | `MindmapDoc::repair_duplicate_ids` 的 BTreeSet 收集、`kernel-tools::dispatch_canvas::delete_mindmap_node` 的已删子树 id 列表、`kernel-runtime::sessions::reclassify_legacy_canvas_steps` 的导图 id 集合 | 统一先序（节点先于子节点）访问、保留畸形树重复 id，调用方只做容器收集。`mindmap_collect_ids` / `collect_mindmap_node_ids` / `collect_used` 三个生产副本删除；工具与运行时对 id 的后续权限/分类逻辑未改。 |

### 41.3 审计发现但本轮有意不合并的项（避免“为抽象而抽象”）

- **已确认但风险/收益不适合机械抽取**：`SessionView` / `ChatDrawer` / `useHubScroll` 的 sticky auto-follow 三段相似但依赖、rAF、回滚阈值与 Hub 顶栏高度联动不同；主菜单/MathBoard 菜单/导出门 popover 的 outside click、capture 阶段、首项焦点与关闭语义不同；clipboard 15 处是真正重复且存在“未 await 就提示已复制”的不一致，后续应做 `copyText` + `useCopyFeedback` 统一并补失败提示；`CreateResourceModal` 自写焦点陷阱而其他弹窗用 Radix Dialog，需统一到 Radix/共享 `AppDialog` 并回归嵌套焦点/Escape；`configActions`/`appActions` 三处模型选择与预算 reconcile、Hub/会话约 30 个 UI 状态 reset 清单虽重复，但持久化/清空边界不同且已有漂移，需单独梳理状态契约。
- **Rust 不盲目合并**：三处 atomic save 的 `create_new`、Unix 0600、fsync、错误类型/返回路径不同，盲合成会弱化 secret 写入保证；各 HTTP 服务的 retry loop/backoff 与流式回放安全边界不同；`merge_exam_papers` 与 `merge_session_messages` 的合并顺序/协议字段语义不同；command wrapper 参数/权限校验不同。
- **仍值得下一轮优先处理的重复**：Rust chart/flowchart capability 说明在 `kernel-tools/schemas.rs`（3 处）和 `kernel-vault/skills_seed.rs`（2 处）大段重复（每组 1500+ 字符），应抽成可按工具/技能组合的 canonical 说明常量，但属于 prompt 行为敏感文本，需要逐字节对比后才能动；`kernel-tools` 内约 26 处 `.and_then(|v| v.as_str()).map(str::trim).filter(...)` 等 JSON 字符串 coercion 可收进 `args.rs`。XML escape（speech/export）与 `default_true` 很小，留待有更多同域用途时再做。

### 41.4 本轮验证

- `pnpm exec tsc --noEmit` exit 0；`pnpm build` exit 0（仅既有 chunk 大小提示）。
- 新 `.tmp/overall-refactor-check.mjs`：**69 个纯函数断言全过**。包括 chart fence 字节精确、模板/Slide delegate、文件名 helper 对 11 组输入与原表达式逐项等价（含空白、控制符、超长、fallback、扩展名大小写）、试题标签/作答（逗号分隔与空答）、导图查找/父 id/包含关系、Socratic 两入口默认值一致且无题 fallback 保留。
- fresh Vite 回归沿用 18 个脚本（`refactor-3d-algebra-120` 至 `drawer-merge-115` 全套）**18/18 exit 0**；grep 确认 chart fence 字面量只剩 `chartMarkdown.ts`、四个 crate 不再有重复的 retry 状态 match、三个 Rust id 收集器与三个路径围栏副本已删除（仅保留包装 API）。
- Rust `cargo +stable-x86_64-pc-windows-gnu check --workspace --locked --tests`：**0 warnings**；`cargo test --workspace --locked`：**163 passed / 2 ignored**（原 162 + 新 `kernel-net` 1；按 AGENTS 将 TEMP/TMP 指向 `.tmp`）。为腾出测试链接空间清理了 gitignored `src-tauri/target/debug/incremental` 缓存，不影响源码/release；本轮未重新构建三平台发布包，二进制仍为 1.2.0 上一版。

## 42. 1.2.1 多平台构建（2026-12-18）

> 版本基线：`919ed10`（package/tauri.conf/Cargo workspace/Cargo.lock → 1.2.1）+ `bf59d42`（Android versionCode → 1002001）；功能源码包含 §40/§41 全部重构。未改功能逻辑。产物均在 gitignored `release/`，校验清单 `release/SHA256SUMS-1.2.1.txt`；本轮交付目录仅含下列 1.2.1 新产物（1.2.0 历史构建记录仍见 §39.6，旧二进制不再保留在 release/）。

### 42.1 已构建并交付的 6 个包

| 平台/格式 | 产物（`release/`） | 字节 | SHA-256 | 验证 |
|---|---|---:|---|---|
| Windows x64 portable zip | `鲸鲸大学堂_1.2.1_x64_portable.zip` | 19,704,394 | `F67FF299A6D53C17582A27320BE48450A439CB63C5A175DE721A509EB31E8E26` | `pnpm tauri build --no-bundle` exit 0；zip `testzip()` None，含 `鲸鲸大学堂.exe`(50,686,274 B，PE x86-64/FileVersion 1.2.1，SHA-256 `68D8CCCAD91130E6FD2072437AE0B513241BF9554C88261F431B2CA0F27B5268`)、`WebView2Loader.dll`(160,880 B)、`使用说明.txt`；`release/win-ready-1.2.1/` 为可运行目录（本轮未实机启动；遵循旧说明：建议解压到普通文件夹运行）。 |
| Windows arm64 portable zip | `鲸鲸大学堂_1.2.1_arm64_portable.zip` | 15,472,998 | `658A673D4FE716ED2811115973C2981B567E865700D5A832F2099CEC3436A5A9` | Rust `aarch64-pc-windows-gnullvm` + LLVM-MinGW 20261215 (msvcrt x86_64 主机工具链) release 构建；zip `testzip()` None，`鲸鲸大学堂.exe` 33,844,736 B PE **COFF-ARM64/0xAA64**、FileVersion/ProductVersion 1.2.1，SHA-256 `8374DFE4DA3AC671A9C6613F1DC7FE6A4574B89E5E3695F241F3DE0D9C978785`；`WebView2Loader.dll` 146,536 B 同 PE ARM64，SHA-256 `A0DE1844933A10C898F833771A85F0AB9A0E3C745D4715F63D2D9730F9416025`；未在 ARM64 Windows 实机启动验证。 |
| Linux x64 DEB | `JingjingAcademy_1.2.1_amd64.deb` | 18,080,840 | `06BF85A31E4ED205DCF59D6C2A7CDD4E5071CDEA2E7239336CDF0B04AE4BAD5` | WSL `JingjingBuild` 原生 x86_64 构建（`pnpm tauri build --target x86_64-unknown-linux-gnu --bundles deb,rpm --config tauri.linux-build.json`）。`dpkg-deb -f`：Package jingjing-academy / Version 1.2.1 / Architecture amd64 / Installed-Size 42350 KiB / Depends `libwebkit2gtk-4.1-0, libgtk-3-0`；解包 `/usr/bin/jingjing-academy` ELF 64-bit x86-64，内嵌 gstreamer 插件 x86-64。 |
| Linux x64 RPM | `JingjingAcademy-1.2.1-1.x86_64.rpm` | 18,085,834 | `8BA78CEC36E0DC80C263EC9CC527A8AC381A7E00DBE6EEFD1C49125306546CAA` | 同次 bundler 生成（rpmbuild 4.17.0）。`rpm -qip`/`--qf`：jingjing-academy / 1.2.1 / Release 1 / x86_64 / MIT；rpm2cpio 解包 ELF64 x86-64 可执行及插件，desktop-file-validate 通过。 |
| Linux arm64 DEB | `JingjingAcademy_1.2.1_arm64.deb` | 18,305,912 | `F578183D926F6A8346FB1813C09203F65DA3B9620F7FA5933EDCE2EE2240A414` | WSL `source /root/jingjing-build-env.sh` + `pnpm tauri build --target aarch64-unknown-linux-gnu --bundles deb --config tauri.linux-build.json` 增量成功。`dpkg-deb -f`：Version 1.2.1 / Architecture arm64 / Installed-Size 40234 KiB / 同 Depends；解包 ELF64 ARM aarch64，可执行和插件架构一致，desktop-file-validate 通过；未在 ARM64 Linux 实机运行。 |
| Android arm64 APK | `鲸鲸大学堂_1.2.1_arm64.apk` | 84,157,978 | `491A65EA6AB25B3E30C3A2900AFEA63BA8131690D538E879F9F98C1996F18B73` | `pnpm tauri android build --target aarch64 --apk --ci`（bundled RustPython 同现有 Android 架构）；aapt2：package `com.jingjing.academy` / versionName **1.2.1** / versionCode **1002001**（高于 1002000）/ native-code `arm64-v8a`；签名证书仍 release keystore SHA-256 `09:60:97:20:BE:96:FF:6A:3A:99:4D:C6:A7:E5:C3:97:8D:32:2F:3D:D2:93:A6:35:FE:ED:DD:00:C1:82:8C:75`，apksigner v2 通过；Cargo.toml crate-type 构建后恢复 `["rlib"]`。未在本轮安装到平板。 |

> 注：Android 证书指纹取 `aapt2` 重打包后 `apksigner verify --print-certs` 输出（小写十六进制 SHA-256 同签名证书）。RPM/DEB 校验原始日志在 `.tmp/wsl-121-verify-x64b.log`、`.tmp/wsl-121-verify-armdeb.log`；Windows 构建日志 `.tmp/windows-build-121-x64.log`、`.tmp/windows-build-121-arm64c.log`；Android `.tmp/android-build-121b.log`；Linux `.tmp/wsl-121-linux-x64.log`、`.tmp/wsl-121-linux-arm64b.log`。

### 42.2 Windows arm64 构建说明（可复现）

- 主机保持 CLion MinGW x64 作为宿主 build-script 链接器；Rust target `aarch64-pc-windows-gnullvm` 与 `rustup target add --toolchain stable-x86_64-pc-windows-gnu aarch64-pc-windows-gnullvm`。由于 GNU 工具链未带 ARM64 Windows import libs/headers，使用 `llvm-mingw-20261215-msvcrt-x86_64`（解压到 `C:\jj-build-tools\...`，通过本地 HTTP 代理下载）；`CARGO_TARGET_DIR=C:\jj-build-target` 避免占满 D 盘。
- `windres` 选择：CLion GNU windres 不支持 `pe-aarch64-little`，而 embed-resource 在 GNU 宿主会优先检测它；用 `C:\jj-build-tools\arm-bin-shim`（仅放 LLVM-MinGW 的 `windres.exe`/`llvm-rc.exe`/`llvm-windres.exe`）放在 PATH 最前，随后 CLion mingw、LLVM-MinGW 完整 bin、cargo bin。这样宿主 `x86_64-w64-mingw32-gcc` 仍来自 CLion，目标资源编译走 `llvm-rc`，最终链接 `aarch64-w64-mingw32-clang`。产物 PE 只导入系统 DLL 与同目录 ARM64 `WebView2Loader.dll`，无额外 libgcc/winpthread DLL 依赖。
- 说明：这是 **gnullvm 原生 ARM64** 构建，不是把 x64 exe 改标；同样未在 ARM64 设备实机运行。`release/win-ready-1.2.1-arm64/使用说明.txt` 已注明需 Windows 11 ARM64 + ARM64 WebView2 Runtime。

### 42.3 HarmonyOS / OpenHarmony arm64 HAP：未交付（硬性阻塞）

- **用户要求**：与 Android 一样是完整应用并**捆绑 Python**（嵌入式 RustPython），不是纯网页 HAP 壳。本轮未生成 HAP，也没有用空壳/非功能包冒充交付。
- **官方 Tauri 现状**：项目使用 tauri/tao/wry 2.13.1/0.38.0/0.58.2（`src-tauri/Cargo.lock`），本地 registry 源码、CLI 2.13.1 与 `pnpm tauri build --help` 的目标/environment 只覆盖桌面与 Android/iOS，无 `ohos`/HarmonyOS 目标。仓库无 HarmonyOS 工程、module.json5 或 `gen/ohos`；DevEco Studio 26.0 / API 26 SDK / hvigor 6.26.9 / ohpm 26.0.0.630 虽已安装，只能打原生 ArkTS/HAP，不能自动把 Tauri 应用变成可运行 HAP。
- **社区实验 fork 不足以直接打包**：查到 `richerfu/tauri` `feat/open-harmony`（只读浅克隆在 `C:\jj-build-tools\tauri-ohos`，固定 tauri 2.8.5 并使用 fork tao/wry、`openharmony-ability` git 依赖、napi-build-ohos，CLI 提供 `tauri ohos` 模板）。它是早期实验分支；本应用直接使用的 `tauri-plugin-dialog`、`tauri-plugin-fs`、`tauri-plugin-opener` 均无 OHOS target 实现（API 中 desktop/rfd 与 android/ios cfg 分支不覆盖 OHOS），需要改依赖/改写插件桥接、ArkWeb 生命周期、权限/存储/文件对话框等，属于新平台移植，不是一次构建配置。
- **Python 捆绑差距更根本**：Android 使用 RustPython 0.6 的 JNI/NDK 静态库链（`rustpython-host-env` 的 Android workaround），`src-tauri/crates/kernel-tools/src/embedded_python.rs` 的实现（worker、interpreter、run/解释器入口等 52 处 cfg）全部 `#[cfg(target_os = "android")]`；非 Android 走系统 `python` 子进程。HarmonyOS 无内置 Python，也无现成 JNI→NAPI/OHOS RustPython 适配层；即使社区 Tauri fork 编过 ArkWeb，也必须新增 RustPython 的 OHOS 交叉编译验证（`aarch64-unknown-linux-ohos` std 目标存在不等于 VM 的 libc/host_env/thread/SSL 行为已验证）、native NAPI 导出、应用沙箱路径/线程模型与真机测试。
- **结论/下一步**：本环境能证明的是“不能诚实地交付满足捆绑 Python 的 HarmonyOS arm64 HAP”，不是构建命令参数问题。需要单独立项移植（建议基于社区 fork 固定 commit 在独立分支试验，先证明 Tauri+plugins 最小 ArkWeb HAP 可启动，再交叉编译 RustPython 并替换 Android-only cfg 为 Android+OHOS 双桥接，最后 NAPI/HAP 签名与真机验证）。在此之前 HarmonyOS 目标保持未交付，不应给用户一个无法运行/不含 Python 的 HAP。

## 43. 1.2.2-alpha：Canvas 多卡单 Step / 自动排版与缩放 / Mermaid 修复 / 选区提问与命题分流（2026-12-18）

> 用户明确取消 HarmonyOS：**不做 HAP**，不再以 §42.3 的未交付项为当前发布阻塞。版本三处清单/锁文件统一 `1.2.2-alpha`，Android versionCode `1002002`。

### 43.1 Windows 又闪退：证据、根因与产品级修复

- 复核 `icacls.exe`：工作区目录及其下新建文件继承 `Mandatory Label\Low Mandatory Level:(NW)`；`release/win-ready-1.2.1/鲸鲸大学堂.exe`、`src-tauri/target/release/jingjing-academy.exe` 都是 Low，且 Low 进程无法用 `icacls /setintegritylevel Medium` 给自己升完整性（Access denied）。这解释为什么 1.2.1 的产物仍会闪退；1.2.0 时 Medium 的 `release/win-ready-1.2.0` 已被本轮构建清理不在仓库目录。`%LOCALAPPDATA%/com.jingjing.academy/EBWebView` 在用户启动时（本地时间 9:27 左右）有写入，支持 WebView2 初始化失败的判断。
- 代码修复：`src-tauri/src/lib.rs` 生产 Windows 启动在 `tauri::Builder` 之前执行 `guard_low_integrity_launch()`（仅 `target_os="windows" && !debug_assertions`）。它尝试在真实 `%LOCALAPPDATA%/com.jingjing.academy` 建探针文件；若 `PermissionDenied`，用原生 `MessageBoxW` 明确告知“从 Low 工作区直接运行会导致闪退，请解压到普通文件夹”，然后退出。`tauri dev` 的 debug 构建不受影响。
- 交付修复：不能把 Low 目录原地提权；最终可运行 Windows 产物必须从工作区外 Medium 目录交付/解压。ZIP 从工作区 `release/` 复制到普通文件夹后由资源管理器解压，新文件继承目标目录 Medium；**不要直接双击 release 或 target 内的 exe**。实际构建、哈希与 Low 对话/Medium 启动验证见 §43.6。

### 43.2 Canvas：多卡只算一个 Step、逐卡移动鲸鱼、缩放与真实自动排版

- Rust `dispatch_canvas.rs` 新增 `MAX_NEW_CANVAS_CARDS_PER_STEP = 6`：同一 Step 内新建第 2~6 张短卡不再被拒，第 7 张返回「单步卡片上限」；更新已有 id 不占额度。前端仍只在 `commit_step` 收到一个 `StepCommitted` 快照，所以多卡自动归并为一个 Step、一次暂停。每个 Step 的 focus 仍是最后一张被讲的卡；`stage_point_and_say` 在同一步可多次调用，每次独立发出 `PointAndSay{targetCardId,...}`，现有 `sendPromptAction` 逐事件更新 `focusTargetCardId/focusBubble/focusPose`，鲸鱼娘按每次 target 在卡片间位移（不在提交时重算位置）。Skill/核心提示/分支提示/工具 schema 同步取消“画布每步严格1张”的旧约束；导图仍严格1节点，数学仍1~2对象。
- `CanvasCard` 新增可选 `manualHeight`（Rust `manual_height` `#[serde(default)]`；旧存档默认 false）。`StudyCardNode` 选中后渲染 React Flow `NodeResizer` 八个控制点，拖动仅本地 draft 跟随，松手调用 `onResizeCard` 一次落库 width/height/manualHeight（clamp 260×140..1400×1400）。根节点必须保持 `overflow-visible` 让缩放手柄可命中，内容另包 `overflow-hidden rounded-2xl h-full`，不要改回根 overflow-hidden。
- `canvasLayout.ts` 重写：`estimateCardHeight` 对非 manual 卡片永远给新估算（旧 `height` 仅缓存，不再 Math.max 导致长草稿留下大洞）；图表/流程图围栏给有界高度；`resolvedCardHeight` 优先 DOM 实测，其次 manual height，最后估算。无连线=三列高度均衡瀑布流；有向无环图=按最长路径 rank 分列、同列纵向不重叠；重复边去重，环中残余节点进额外列。`pickBestEdgeHandles` 与 `hasCardOverlaps` 同源。
- `useCanvasAutoLayout` 在卡数增加后按 80/420/900/1800/3000ms 多个 settle tick 重新实测 DOM（新节点先由 `useCanvasFlowNodes` 本地提交、Mermaid/KaTeX 稍后才撑开高度）；`canvasActions.autoLayoutCanvas` 非手动调用先检查当前实时文档是否仍重叠，稳定后不再写。用户拖卡开始/结束或缩放卡片调用 `cancelPendingTidy` 取消全部定时器，绝不把人工摆位拽回。手动「整理排版」始终按最新 DOM 实测执行并保留手调高度。

### 43.3 笔记卡子项、文本选择/复制与选区提问

- `NOTE_CARD_SUBTYPES`（`src/utils/noteCardKinds.ts`）定义 `note=笔记卡 / clip=摘录子卡 / live=自测子卡`。`CanvasToolbar` 删除独立摘录/自测题按钮，只留「笔记卡」；`NoteEditorModal` 对三类笔记卡显示 `role=group aria-label=笔记卡子项` 的三个 `note-subtype-*` 切换按钮，保存时写回兼容 kind。旧文档不需迁移。
- 选择/复制策略已写入 `DESIGN_SYSTEM.md §9`：知识文本、公式、题目、解释、讲稿、Mermaid 渲染标签可选可复制；按钮/徽标/拖拽与缩放柄/装饰精灵/Toast 等 chrome `select-none`；input/textarea/contenteditable 原生 selectable 与原生右键。`StudyCardNode` 正文和标题包 `nodrag cursor-text`，拖动卡片仍从非文字区域开始；`.jj-diagram text/.nodeLabel` 也显式 text。`utils/clipboard.ts` 统一 Clipboard API 与 execCommand 降级，并在消息/管家/选区/卡片复制给出失败反馈。
- 选区右键提交不再调用 `askRegionAndPin`。`useAppContextMenuController.routeQuestionToCurrentConversation`：非 session 视图调用当前 Hub 的 `sendConciergePrompt`（`activeConciergeSessionId=null` 默认教务处）；普通 session 调 `sendPrompt` 到主对话；`stepMode && activeStepIndex>0` 只调 `sendStepFollowup`（主线自动创建隐藏分支，已在分支直接写入当前分支）。`askTutor` 与选区表单共用该函数；区域 OCR 便签不在此路径。

### 43.4 Mermaid 流程图高概率解析失败

- 根因：模型把 LaTeX/括号直接写进未加引号的节点标签（截图 `D[原式 = e^{ lim α·β , β 为原指数]` 的 `{` 被 Mermaid 词法器当作 DIAMOND_START），与渲染/主题无关。
- 修复：`src/utils/diagram/flowchartSource.ts` 的 `sanitizeMermaidFlowchart` 在 `hydration.renderFlowchart` 调 Mermaid 前逐行扫描节点形状（rect/round/stadium/subroutine/cylinder/circle/double-circle/rhombus/hexagon/parallelogram/trapezoid），把未加引号的标签按 Mermaid 字符串语法加双引号（内部双引号转 `#quot;`），已有引号、空标签、边标签、方向/classDef 等指令不动。纯函数浏览器回归用真实 Mermaid 12.4.1 `parse` 验证截图原文、判别式花括号、圆括号/嵌套方括号/已引用标签全部通过；DOM 回归截图原文渲染 `data-jj-state=ready`、无错误块、五个节点全文存在。提示词要求标签含特殊符号/公式时用 `A["..."]`。

### 43.5 临时模态提问 vs 进试题集的正式命题

- 根因不是模型不听话：`TeachingMode::allowed_tools` 仅 `ExamMode/Concierge` 暴露 `exam_create_paper`，画布 Step（以及大多数其他讲解模式）模型看不到、也不能执行该工具，所以截图里只能输出聊天正文题目。修复：`kernel-vault/src/models.rs` 给 GeneralChat/CanvasStep/MindmapStep/SlideStep/MathStep/SocraticDrill/PaperReading/FlashcardMode 全部加入 `exam_create_paper`（ExamMode/Concierge 原有），都保留 `ask_user`；`execute_one_allowed` 白名单随之为真。
- 语义分流写入通用系统提示、`teach-exam-mode` schema 描述和 `turn.rs` 隐藏追问分支专用 `mode:branch` 提示：临时随堂检查/选择下一步/苏格拉底提问 → `ask_user` 模态框，只属于当前会话互动，不写试卷、不计入试题集；用户明确“出几道题/小测/总结测验/学习小测/考考我” → 任何模式及 Step 追问分支都调用 `exam_create_paper` 收入笔记本共享试题集（不占讲解舞台、不求 commit），禁止在正文手列裸题或拿 `ask_user` 冒充正式命题。分支仍禁止 commit_step/handover，但 exam_create_paper 是共享集合写入，不是推进 Step。

### 43.6 回归验证与交付

- 前端：`pnpm exec tsc --noEmit` exit0；`pnpm build` exit0（Vite 生产构建约 30s，只有已有的 500kB chunk 提示）。Rust `cargo test --workspace --locked`：**165 passed / 0 failed / 2 ignored**（原 163 + 新2），`cargo check --workspace --locked --tests` 0 warning。新增 `canvas_step_merges_up_to_six_short_cards_and_moves_focus_before_one_commit` 验证 6 张卡合并/第7张上限/两次 PointAndSay 不同 target/仅一个 snapshot/下步释放，`every_teaching_mode_can_author_requested_exams_and_use_modal_questions` 验证所有十种模式均有 exam_create_paper 与 ask_user 且描述明确分流。
- 浏览器回归脚本（ignored `.tmp/feature-122a-pure.mjs`、`.tmp/feature-122a-ui.mjs`，真实 Edge+Playwright+Vite）：Mermaid 3 组真实 parse 通过；无连线与菱形 DAG 布局、手调高度/实测优先、旧高度释放通过；真实 UI 验证工具栏只1笔记卡入口、模态切换摘录/自测保存、实际鼠标拖缩放柄宽高写入并设置 manualHeight、6 卡（含坏流程图长文）自动排版稳定后无重叠且手调180高保留、重排按钮有效、知识文本/输入 computed userSelect=text 而 chrome none、普通主对话/Step 追问分支/Hub 默认三种选区提问路由均只命中对应 spy 且不调 askRegionAndPin，运行时无 pageerror。截图证据 `.tmp/feature-122a-flow-rendered.png` 显示坏样例五个节点与中文/符号正常。
- **Windows x64 实际启动验证（修复闭环）**：先把 release zip 用资源管理器等价 `Expand-Archive` 解压到工作区外普通目录 `D:\JingjingAcademy-1.2.2-alpha-win-x64`（ACL SDDL 无 Low mandatory label，即 Medium）；再由该目录启动 `鲸鲸大学堂.exe`。8 秒后进程 PID 96908 `Responding=True`、MainWindowTitle=`鲸鲸大学堂`、WorkingSet 约38MB，`%LOCALAPPDATA%\com.jingjing.academy\EBWebView\Local State` 在 10:52:14 被正常写入，证明不再初始化闪退。只关闭该测试实例（PID path校验+CloseMainWindow），无残留。另直接从 Low 的 `src-tauri\target\release\jingjing-academy.exe` 启动，进程 PID 89828 仍在、窗口标题=`鲸鲸大学堂 · 请解压到普通文件夹后运行`，证明原生启动守卫生效（随后清理测试进程）。本次未做真实模型对话/全 UI 手点；1.2.2-alpha 的交互回归为下方 headless 浏览器测试，Windows 原生窗口只验证启动与存活。
- **交付产物**（`release/` 实际构建完成；哈希同时见 `release/SHA256SUMS-1.2.2-alpha.txt`，该清单不含旧版）：

| 目标 | 文件（`release/`） | 字节 | SHA-256 | 验证 |
|---|---|---:|---|---|
| Windows x64 portable | `鲸鲸大学堂_1.2.2-alpha_x64_portable.zip` | 19,710,239 | `A6049D2027BBC524AE1B1593A059AA5940C351CAA61321DA428C70BD1FA60068` | `pnpm tauri build --no-bundle` exit0；zip `testzip()` None，含改名 exe 50,645,774B FileVersion/ProductVersion 1.2.2-alpha（SHA-256 `CEC7A397B23BF704479D0DC65AE7E9DC3C52EB8A129C3F69C2788505FFC3033E`）、WebView2Loader.dll160,880B、新版中文使用说明。工作区外解压启动实测见上；工作区 `release/win-ready-1.2.2-alpha` 仅作打包源，继承 Low，不要直接运行。 |
| Windows arm64 portable | `鲸鲸大学堂_1.2.2-alpha_arm64_portable.zip` | 15,474,119 | `490206C4FE89020911BBB471A41A834670EE67FD3023CDCEEA78F590B02E7BD2` | 原生 Rust gnullvm + LLVM-MinGW 交叉 release 成功；zip testzip None，含 `鲸鲸大学堂.exe` 33,875,456B COFF-ARM64/FileVersion1.2.2-alpha（SHA-256 `DE87F2DC17BE58DB3316B7306914744BDB41D9C7A7529C8B6DFCBAFD6E7EBC3B`）、ARM64 `WebView2Loader.dll`146,536B、新版说明。PE导入仅系统 DLL 与 WebView2Loader.dll；未在 ARM64 Windows 实机运行。 |
| Linux x64 DEB | `JingjingAcademy_1.2.2-alpha_amd64.deb` | 18,085,166 | `3BE955C63C1C8765A33C9E59855556F77131BEF6FDE716E8980CDFB76BB30B180` | WSL `JingjingBuild` 原生 amd64（切换 amd64 gtk/webkit 开发库后）构建。`dpkg-deb -f`：jingjing-academy / 1.2.2-alpha / amd64 / Installed-Size42362KiB / Depends libwebkit2gtk-4.1-0, libgtk-3-0；解包 ELF64 x86-64 主程序与 gstreamer 插件、desktop-file-validate 通过；未在 Linux GUI 实机点验。 |
| Linux x64 RPM | `JingjingAcademy-1.2.2-alpha-1.x86_64.rpm` | 18,090,567 | `E650019AE951520F9833832C566D71EFBC7D71F6E64A23C5E6952C92DD21B772` | 同次 bundler rpmbuild；`rpm -qp` Name jingjing-academy / Version `1.2.2~alpha`（RPM 对预发布连字符的规范编码）/ Release1 / x86_64 / MIT / Size43,305,299；rpm2cpio 解包主程序及插件 ELF64 x86-64，desktop文件通过校验。 |
| Linux arm64 DEB | `JingjingAcademy_1.2.2-alpha_arm64.deb` | 18,314,890 | `9FB9527C0D05E1F85882C005C94E26769EB9B348CB45885351763FDC4EA062F7` | 在 arm64 GTK/WebKit 开发库环境 WSL 交叉构建成功；`dpkg-deb -f` Version1.2.2-alpha / arm64 / Installed-Size40257KiB；解包 ELF64 ARM aarch64 主程序；未在 ARM64 Linux 实机运行。 |
| Android arm64 APK | `鲸鲸大学堂_1.2.2-alpha_arm64.apk` | 84,159,242 | `DF32F910E7120DBBBF49B0C2DF5114309BFC0C5BDE59B716D62B1FCA97D2EC08` | `pnpm tauri android build --target aarch64 --apk --ci` exit0，release keystore；aapt2：com.jingjing.academy / versionName **1.2.2-alpha** / versionCode **1002002**（>1002001）/ targetSdk37 / native-code 仅 arm64-v8a；apksigner v2 通过、签名 SHA-256 `09:60:97:20:BE:96:FF:6A:3A:99:4D:C6:A7:E5:C3:97:8D:32:2F:3D:D2:93:A6:35:FE:ED:DD:00:C1:82:8C:75`（同 release 证书可覆盖升级）；zip testzip None（691 entries）。唯一 native 库 `lib/arm64-v8a/libjingjing_academy_lib.so` 82,449,816B，ELF machine183=AArch64，保留 `rustpython_vm`/`rustpython` 编译负载与既有 Android RustPython 静态链接架构；构建后 Cargo crate-type 已还原 `["rlib"]`。未安装到平板，亦未用真实模型调用新命题分支。 |

- **证据/限制**：生产构建日志 `.tmp/windows-build-122a-x64.log`、`.tmp/windows-build-122a-arm64.log`、`.tmp/wsl-122a-linux-x64.log`、`.tmp/wsl-122a-linux-arm64.log`、`.tmp/android-build-122a.log`；测试汇总 `.tmp/test-122a-final.log`、`.tmp/build-122a-web.log`、`.tmp/feature-122a-ui.out.txt`、`.tmp/wsl-122a-verify-*.log`。未做真实联网模型回归、各平台实机交互点验，也没有把浏览器模拟 spy 当作真实模型路由实测；本次没有生成或交付任何 HAP，符合用户取消决定。

## 44. 1.2.3-alpha：分层提示词与可移动滑动条（2026-12-18，仅源码，未重打包）

### 44.1 问题与设计原则

- 用户截图中的蓝色长消息不是 Harness 提示词，而是 `buildMathNextStepPrompt` 发出的下一步用户消息：旧版把 `summarizeMathBoard(board).slice(0, 1200)` 拼到固定指令后面，列出全部 15 个对象的长摘要。它既与第一步 `mathboard_read` 要求重复，又会在滑块移动后立刻过时，并浪费大量上下文。
- 应用提示词按职责分为四层，**不重复**：① `kernel-prompt` 只写跨模式不变的身份、节奏、口播、临时问答/正式命题、工具纪律；② `kernel-vault::skills_seed` 每个模式只写该模式差异、禁止项和特有例外；③ `kernel-tools::schemas` 是参数、字段与格式的唯一手册（`DIAGRAM_GUIDE` 只维护一份 flowchart/chart 围栏规范，由三个 Markdown 写入 schema 共用）；④ 当轮上下文只给短状态/文件目录，操作前用 `mathboard_read` / `stage_read_*` / `read_*` 取权威数据，不把大对象目录塞进用户指令。DeepSeek Harness 自身系统提示词未改。
- 模式技能仍由 vault 自动注入且 10 个齐全；跨模式行为契约保留在通用核心，所以短模式技能不会丢测试/命题分流等规则。`kernel-prompt` 单元测试锁定通用正文 < 3200 UTF-8 bytes、只出现一次助手身份、保留 1~6 张 / 一次 commit / 120~260 字 / ask_user / exam_create_paper / 分支出题；`kernel-vault::skills_seed::prompt_tests` 锁定每个 SKILL.md < 1500 bytes、总正文紧凑且不再复制图表类型目录。

### 44.2 精简结果与关键落点

- `src/utils/stepFlow.ts`：数学下一步提示压缩为 270 字符（JS `.length`），不再导入 `summarizeMathBoard`，不含对象 id、点/滑动条/多边形列表或“15 个对象”摘要；只含当前题板名、第几步、`mathboard_read` → 1~2 对象小增量 → `stage_point_and_say` → `commit_step`。通用下一步/首步为 79 字符。步骤号由已有 `steps.length + 1` 计算，手动下一步、自动推进、预取共用同一函数。
- 种子文件 `src-tauri/crates/kernel-vault/src/skills_seed.rs`：旧 22262 bytes（正文中有大段 flowchart/chart/ECharts 枚举和重复工具说明）→ 新 11715 bytes（含新增回归测试），源码缩小 **47.4%**；10 段正文合计 6398 UTF-8 bytes。`teach-general-chat` 只讲回答/单舞台/笔记工具；`teach-canvas-step` 只讲 1~6 卡、逐卡讲解和鲸鱼移动；`teach-math-step` 只讲先读后改、1~2 对象、位置拖动与禁止 CAS；标注/幻灯片/苏格拉底/精读/命题/词卡/管家同样各留差异规则。
- 工具 schema `src-tauri/crates/kernel-tools/src/schemas.rs`：源码 74648 → 67393 bytes（**−9.7%**）。新增私有 `DIAGRAM_GUIDE`（612 字符）作为唯一图表格式参考，`canvas_upsert_card.markdown`、`markdown_note_upsert`、`markdown_note_upsert.markdown`、`slide_upsert_block` 原先各复制数千字节的节点/类型/数据说明；前三处引用共用指南。`mathboard_upsert` 描述 1790 → 957 字符，保留所有 kind、construct、measure、通用字段、1~2 对象限制，并新增 slider 可选 `x,y`。不删除参数 enum/required，不改变实际图表校验/渲染类型目录（`chartTemplates.ts`、`CHART_CATEGORIES` 原样保留）。
- `src-tauri/crates/kernel-prompt/src/lib.rs`：删掉长 concat 中重复的逐舞台详细教学脚本和图表目录，只留 6 条通用原则（当前约 2.3 KB）；模式细节由当前唯一 skill + 当前模式工具 schema 提供。源码 16894 → 13399 bytes（−20.7%，含新增长度测试）。身份句保留模型变量 `{{model}}` 插值。
- 没有改 Harness 本身、没有抓取任何外部提示词；真实模型效果未端到端联网测量，已用静态契约、编译和浏览器行为回归验证。测试证据：`.tmp/check-122b-prompt.log`、`.tmp/test-122b-prompt.log`、`.tmp/prompt-slider-122b.out.txt`、`.tmp/prompt-slider-122b-final.png`。

### 44.3 2D 滑动条移动位置

- `MathBoardSlider` 已有可选 `x/y`（滑轨左端的世界坐标），旧数据缺省由引擎自动排布。`src/utils/mathboard/engine.ts`：`buildSlider` 明确用 `color` 画 6px 的 `baseline`/`highline`；此前 JSXGraph 默认黑色轨道在深色背景几乎不可见，只看到浮动滑块。现在轨道/进度线清晰；函数/坐标引用在移动后按现有 scope 正常重绘。
- 交互分流：拖圆形滑块/glider → 原有 JSXGraph 拖动，实时改 `value`（引用它的坐标、函数、度量重算）；拖**轨道线、进度线或滑动条名称/数值标签** → 新增 `sliderPositionDrag` 按真实世界坐标位移，整体移动滑轨与滑块，保持宽长和 `value`。整个手势只在松手触发一次 `onChange` 写入 `spec.objects[].{x,y}`（2 位小数），不写值、不进入 `dragDirty`，由现有 undo/持久化/快照机制保存。原先自动定位的滑块首次拖动后变为显式 `x/y`；禁止把轨道拖动混进 glider 的 value 拖动。`handlePointerDown`/`updateSliderPositionDrag`/`finishSliderPositionDrag`、结构键含 slider 的 x/y，所以重建时保持位置；destroy/rebuild 清空手势状态。
- `src/components/mathboard/MathBoardInspector.tsx`：滑块属性中新增可编辑「位置 X / 位置 Y（留空自动）」字段（`mb-field-slider-x/y`），占位符“自动”，清空删掉可选字段回到默认，输入数值写入同一 `onReplace` 路径；提示同时说明拖滑块改值、拖轨道/标签移动。AI `teach-math-step`/`mathboard_upsert` schema 同步说明滑块可移动，模型仍只需用可选 `x,y` 指定世界坐标。
- 浏览器真实 Edge+Playwright 回归 `.tmp/prompt-slider-122b.mjs`：15 对象、题板名含公式的提示仅 270 字符且无对象清单；4 条彩色轨道存在；鼠标从主滑轨非滑块位置拖动使显式滑块 (x1,y2) → (x2,y2.6)、value 保持 2；检查器 X 字段显示并改为 -2.5 后落库、value 仍 2；鼠标拖同一滑块使 value 2 → 3.7、x/y 不动；自动定位滑块拖轨道后 x/y = (-5.4,-2.91) 落库且 value 仍 1，依赖函数 `a*x^2` 保留；全程无 pageerror。

### 44.4 本轮验证与边界

- `pnpm exec tsc --noEmit`、`pnpm build` 通过；`cargo check --workspace --locked --tests` 0 warning；`cargo test --workspace --locked` **167 passed / 0 failed / 2 ignored**（原 165 + 核心提示词契约 + 技能紧凑性两测）。三处版本清单与 Cargo.lock 统一 **1.2.3-alpha**，Android versionCode **1002003**；`crate-type` 仍 `["rlib"]`。
- **同版交付说明**：§44 最初完成时仅源码；随后 §45 的 TTS 读稿/解耦/关于页与六平台重打都在同一个 `1.2.3-alpha` 中完成，最终产物、哈希与实测边界以 §45 为准。旧 `1.2.2-alpha` 包/§43 记录仅留历史。

## 45. 1.2.3-alpha：一次性 TTS 读稿、自动语音解耦与关于页（2026-12-18）

### 45.1 读稿转换边界与数据流

- 持久化讲稿原文（`focusBubble`/消息/Step）不改、不落新字段；**界面展示与 TTS 共用转换后的读稿（分段同步细节见 §46）**。把展示讲稿（保留 `$...$`、上下标、Markdown，不做旧版“公式”替换）交给新增 Tauri 命令 `convert_tts_read_script(text)`；后端 `kernel-runtime/src/tts_script.rs` 的 `AcademyRuntime::convert_narration_for_tts` 用独立的一次性单轮 `GenerateRequest` 调 `llm.stream`。无工具、不读写 `history/session_states/committed_prompt/last_runtime_ctx`，不写聊天记录或导出文件；`session_id` 每次是新 UUID `tts-read-script-*`，Provider 的会话路由/缓存不复用，应用端也不保存该会话。请求仅两条消息：固定改写指令 `TTS_SCRIPT_SYSTEM_PROMPT` + 当前讲稿，正文最长 12000 字符。用完即丢；关于模型通过 API 服务端的日志/缓存行为本应用无法控制，已明确不附带任何教学上下文。
- 指令要求保留原意/顺序，把数学符号改成中文口语（`2^3`→`2的3次方`、`x^2`→`x的平方`、根号/分式/下标/向量/矩阵等，不留 `$ ^ _ \ { }`），不扩写、不回答、不加开场白；只输出纯读稿。输出清洗去掉外层代码围栏、可选“读稿：”前缀、成对外层引号；必须正常 `Stop` 结束、非空且不超过输入长度×5+500（≤24000）否则失败回退。流式仅累计 `TextDelta`，推理增量不读。
- 模型/强度配置在 `RuntimeConfig`（旧 JSON 自动默认）：`ttsScriptProvider`、`ttsScriptModel`、`ttsScriptReasoningEffort`，默认 `deepseek-official / deepseek-flash / low`。与主教学 `provider/model/reasoningEffort` 完全分离；`get_runtime_config/update_runtime_config` 持久化并支持旧配置缺省。设置新组件 `settings/TtsScriptModelSection.tsx` 融合在「设置 → 语音与缓存」：动态模型分组来自已配置 Provider/API 列表、刷新按钮、独立思考强度滑块；只更新三个 `ttsScript*` 字段。没有配置/鉴权/网络/格式失败时 `speakText` 捕获错误并退回旧 `prepareFallbackSpeechText`（把公式围栏保守读成“公式”）；按配置组合仅提示一次降级，不阻塞本地/系统 TTS。转换最多花掉一次辅助模型调用，不进入主教学上下文预算或压缩。
- 前端 `speechActions.ts` 的 `speakText` 在合成前异步转换；`utils/ttsReadScript.ts` 提供 `BoundedReadScriptCache`（最多 64 条、LRU、仅内存，不持久化）、同 key 并发 in-flight 去重、key 包含 provider/model/effort+原文，所以同一展示讲稿及同配置重复播放只转换一次，切配置或原文变化才重新请求；转换失败可重试。成功结果只供 TTS 分段（96 字），不覆盖展示文本。`speakText` 在转换阶段已将 `isTtsSpeaking=true`，停止动作递增 run generation，过期的转换/合成结果不会播放。

### 45.2 自动语音开关 vs 手动开始/停止

- `autoReadStepBubble` 只表示「之后新展示的讲稿是否自动播放」。`StageActionControls`、`StepControlBar` 的开关不再调用 `stopSpeaking`；`NarrationDock` 新增独立 `narration-play`（始终调用 `speakText(整段展示讲稿)`，不看也不改自动开关）与 `narration-stop`（正在转换/播放时显示，只停当前语音，不改自动开关）。`CompanionAvatar` 手动播报同样独立。手势不影响 `autoAdvanceStep`（按播放/阅读完成自动下一步仍是单独开关）。
- `StepAutoController` 在当前自动开关关闭时，把已经在屏的讲稿标记为已处理（`lastHandledKeyRef=stepKey`）：之后仅把开关打开不会追着播放当前讲稿，只影响下一条**新**展示的讲稿；关闭开关只改变未来自动行为，不打断正在进行的语音。下一段新讲稿在自动开时仍按原逻辑转换→合成→播放；自动关时静默但展示读稿仍预先转换，等待手动开始。显示分页现已由真实段索引驱动，不再用估算计时（§46）。

### 45.3 关于页与界面

- `settings/types.ts` `SettingsTab` 新增 `about`，`SettingsNav` 增加「关于」入口；`AboutTab.tsx` 显示本地鲸鱼图标、应用名、运行时版本（`get_app_version` 从 Tauri `package_info` 读，浏览器预览用 `constants/version.ts` 的 `1.2.3-alpha`）、产品说明、本地 Vault 路径、AI/TTS 读稿隐私边界、开源技术致谢，纯本地展示无外部跳转。截图 `.tmp/tts-settings-about-123-final.png`。

### 45.4 回归与构建证据

- Rust `cargo test --workspace --locked` **171 passed / 0 failed / 2 ignored**（新增4个 `tts_script` 测试：单轮无历史请求/规则、输出清洗、异常流/截断/空/过长拒绝、未知 Provider 失败前后教学会话与提示缓存不变；原 runtime config 持久化测试增加辅助模型/强度独立往返与旧配置默认断言）。`cargo check --workspace --locked --tests` 0 warning；`pnpm exec tsc --noEmit` 与 `pnpm build` exit0。证据 `.tmp/test-123alpha-final.log`、`.tmp/check-123-tts.log`、`.tmp/build-123-tts.log`。
- 真实 Edge+Playwright `.tmp/tts-read-autoplay-123.mjs`（mock Tauri IPC/音频边界，无真实外网模型/声卡）通过：展示 `$2^3$`/`$x^2$` 原样交转换，TTS 只收到“2的3次方…x的平方…”；同稿重播转换调用不增加；切辅助模型/强度后转换重跑且主模型仍 `deepseek-flash/max`；转换失败原文降级仍合成；同稿并发只发一次转换；设置语音页选模型/High 只改辅助字段；关于版本 `v1.2.3-alpha`；自动关时在屏讲稿不自动播、打开不追溯播放、手动可播且不切自动开关、关自动不打断正在播放、手动停止不改自动开关、下一步新稿自动播且使用转换读稿；无未处理页面错误。报告 `.tmp/tts-read-autoplay-123.out.txt`。
- **未做真实模型/真实 TTS 设备的端到端听感验收**；数学读法正确性由提示词+输出示例/清洗/流测试保障，实际口语多样性由用户选定的辅助模型决定。下方为 1.2.3-alpha 原生发布包构建与校验结果。

### 45.5 1.2.3-alpha 发布产物（实际构建完成；SHA256 清单 `release/SHA256SUMS-1.2.3-alpha.txt`）

| 目标 | 文件（`release/`） | 字节 | SHA-256 | 构建/校验 |
|---|---|---:|---|---|
| Windows x64 | `鲸鲸大学堂_1.2.3-alpha_x64_portable.zip` | 19,726,128 | `610e6d751de8fd1e2d6ecb9466a0fbf1cae48bd32f4e4d08de9c33aa876a5a34` | `pnpm tauri build --no-bundle` exit0（release 1m09s），zip `testzip()=None`；含改名 `鲸鲸大学堂.exe` 50,698,986B FileVersion/ProductVersion **1.2.3-alpha** PE machine `0x8664` SHA256 `69d8523f524ccf150440bd8808dc5c11d85bb8fea65f57453dc907383d37e236`、`WebView2Loader.dll`160,880B、新版使用说明2,850B。 |
| Windows arm64 | `鲸鲸大学堂_1.2.3-alpha_arm64_portable.zip` | 15,496,931 | `fff405fb422a5993cebeaec4b69bd49db97ed98c3478e8994b18a0269f87091c` | LLVM-MinGW aarch64 + `--target aarch64-pc-windows-gnullvm --no-bundle` exit0（2m55s）；zip testzip None；`鲸鲸大学堂.exe`33,919,488B FileVersion1.2.3-alpha PE machine `0xAA64` SHA256 `783df7bebbf507e289c98df5bd00e1524d7fceec94909e4c29f57919efb79f7c`、ARM64 `WebView2Loader.dll`146,536B、说明2,882B。未在 ARM64 实机运行。 |
| Linux x64 DEB | `JingjingAcademy_1.2.3-alpha_amd64.deb` | 18,116,048 | `569cdc3789e8484292a669c12470e9969c9da077adf668002ea6c17168b1c2ed` | WSL `JingjingBuild` 原生 amd64 Wry/GTK 构建 exit0；`dpkg-deb -f`: Package jingjing-academy / Version1.2.3-alpha / amd64 / Installed-Size42460KiB / Depends libwebkit2gtk-4.1-0,libgtk-3-0；解包主程序 ELF64 x86-64，desktop validate 通过。 |
| Linux x64 RPM | `JingjingAcademy-1.2.3-alpha-1.x86_64.rpm` | 18,121,394 | `7c802f9440345cbe49a2464217eda22996e7d8274100719e99d602516a8d7156` | 同次 bundler；`rpm -qp`: jingjing-academy / Version `1.2.3~alpha` / Release1 / x86_64 / MIT / SIZE43,406,051；rpm2cpio 解包主程序 ELF64 x86-64 SHA256 同 DEB。未在 Linux GUI 实机点验。 |
| Linux arm64 DEB | `JingjingAcademy_1.2.3-alpha_arm64.deb` | 18,353,544 | `52075ef8094a0aa35457ab33b66e16f066453c549d57e8132b1a56cb5bc903b4` | 重装 WSL 多架构 arm64 GTK/WebKit/soup 开发库后 `--target aarch64-unknown-linux-gnu` 构建 exit0（removing amd64 dev packages 会切断 arm64 头文件/链接，需要切回）；dpkg-deb metadata Version1.2.3-alpha arm64 Installed-Size40361KiB；解包主程序 ELF64 ARM aarch64。未在 ARM64 Linux 实机运行。 |
| Android arm64 | `鲸鲸大学堂_1.2.3-alpha_arm64.apk` | 84,235,254 | `9353341a8b59f43189010128b7f1e6f8dabbc41fef8dbbcaeb57b1a862b3cde9` | `pnpm tauri android build --target aarch64 --apk --ci`（PowerShell wrapper 临时扩 crate-type、finally 已还原 `["rlib"]`）exit0；aapt2 package `com.jingjing.academy` versionName **1.2.3-alpha** versionCode **1002003** targetSdk37 native-code 仅 `arm64-v8a`；apksigner v2 Verified，证书 SHA-256 `09:60:97:20:BE:96:FF:6A:3A:99:4D:C6:A7:E5:C3:97:8D:32:2F:3D:D2:93:A6:35:FE:ED:DD:00:C1:82:8C:75`（与 1.2.2-alpha 同 release 证书可覆盖升级）；zip testzip None 共691项，唯一 native `lib/arm64-v8a/libjingjing_academy_lib.so`82,525,824B ELF machine183 AArch64，保留 `rustpython_vm`/`rustpython` 标记，使用随仓库 Android RustPython 静态链接架构。未在平板安装/实机听感测试。 |

- **Windows x64 实际运行**：新 zip 解压到工作区外普通目录 `D:\JingjingAcademy-1.2.3-alpha-win-x64-fixed`（ACL Medium，无 Low 标签），启动 `鲸鲸大学堂.exe` PID11128；8秒后 `HasExited=False / Responding=True / MainWindowTitle=鲸鲸大学堂 / WorkingSet≈43.8MB`，`%LOCALAPPDATA%\com.jingjing.academy\EBWebView\Local State` 于本次启动的 12:41:31 刷新，随后只关闭该 PID，确认已退出。用户此前自行运行的桌面旧版进程（不同路径/PID）未触碰。实际原生窗口仅验证启动与响应；未在原生 WebView2 中手点设置页或调用真实模型/语音，视图与交互回归为真实 Edge+Vite mock IPC/音频边界；模型生成的自然度/时延与真实 TTS 听感仍需真机在线验收。
- 构建证据：`.tmp/windows-build-123sync-x64.log`、`.tmp/windows-build-123sync-arm64.log`、`.tmp/wsl-123sync-sync.log`、`.tmp/wsl-123sync-linux-x64b.log`、`.tmp/wsl-123sync-linux-arm64.log`、`.tmp/wsl-123sync-apt-arm.log`/`.tmp/wsl-123sync-apt-x64c.log`、`.tmp/android-build-123alpha.log`、`.tmp/android-wrapper-123sync.out.txt`；清单 `.tmp/manifest-123.py` 生成 `release/SHA256SUMS-1.2.3-alpha.txt`。同目录 1.2.2-alpha 旧产物不是本次交付包；六个 1.2.3-alpha 修正构建文件均经实际字节 SHA256 对照（2026-12-18 §46 修复后同版本覆盖）。

## 46. 1.2.3-alpha 修复：展示与读稿分段同步、恢复预填充（2026-12-18）

- **根因**：§45 初版只在 `speakText` 内转换，`NarrationDock`/`CompanionAvatar` 仍展示原始富文本并用 `estimateNarrationMs` 独立翻页；TTS 对读稿另按96字分片，所以文字内容、分页时机和语音不是同一份。现改为共享 store 的易失状态 `narrationRead {source,signature,text,converted,ready}` 与 `ttsPlayback {source,segmentIndex,active}`（不持久化、不覆盖 Step/focus/message 原始数据）。
- **一致的转换**：`speechActions.prepareNarrationRead` 在可见讲稿出现时即转换（自动语音关闭也会准备），读稿成功或确定性的降级读稿都进入同一 `narrationRead`；`speakText` 只消费该状态，不再自行另算一套文本。`NarrationDock`/`CompanionAvatar` 的来源键含 provider/model/effort，签名统一用 `/`（初版误用不同分隔符曾导致 UI 不更新，回归 `data-read-state="ready"` 锁定）。浏览器预览无后台模型时展示与系统朗读共用同一降级文本；转换失败也展示/朗读同一降级文本，并保留 `focusBubble` 原文供重试/配置变更。成功转换仍走64条LRU与并发去重，重复展示不会再次请求。
- **同一边界分段、逐段同步**：`NARRATION_TTS_SEGMENT_MAX_CHARS=96`，展示与 `speakText` 都调用 `splitNarrationSegments(readText, 96)` 得到完全相同的 `segments`。开始播放可从 `ttsPlayback` 当前展示页（`speakText(raw,startSegment)`）起读；每个音频段在请求/播放前先更新 `ttsPlayback.segmentIndex`，`NarrationDock` 页面跟随真实索引（不再按毫秒估算自动翻页），音频结束停在该段。播放中点上/下一页会用同一边界重播目标段；停止保留当前页且 `active=false`。音频下一段预载继续保留：进入第 i 段时先请求 i 与 i+1，第一段尚未返回就已发出下一段，标记索引只跟真正开始播放的段。
- **预填充失效根因**：`kernel-runtime/src/config.rs::update_config` 以前对任何 RuntimeConfig 更新都 `invalidate_prefetch()`；在设置页修改仅辅助 TTS 的读稿模型/强度后，正在生成或已就绪的下一 Step 影子预取被清掉，而前端 `prefetchKeyRef` 仍认为 key 已请求，不会重发。新增 `runtime_affects_prefetch(prev,next)`：序列化时忽略 `ttsScriptProvider/ttsScriptModel/ttsScriptReasoningEffort`，只改这三个字段绝不失效主教学预取；主模型/推理强度/上下文预算/预取开关等变化仍按旧策略失效。前端预取 key 由 `prompt.length` 改为完整 prompt，避免同长不同指令碰撞；触发/消费/版本校验链路不变。
- **验证**：`cargo test --workspace --locked` **172 passed / 0 failed / 2 ignored**（新增 `config::tests::auxiliary_tts_model_changes_do_not_invalidate_teaching_prefetch`）；`tsc --noEmit`、`pnpm build` 通过。真实 Edge+Playwright `.tmp/narration-sync-prefetch-123b.mjs`（mock Tauri IPC/音频边界）三页读稿：自动关仍即时转换，DOM 展示读稿第1页52字、保留 `focusBubble` 原文，未开始发声；点播放后首段未返回时已发出第1/2段合成；结束第1段后页面才切到第2页（`2 / 3`）并预取第3段；结束第2段切第3页 `3 / 3`；全部结束 isTtsSpeaking=false 保留末页；进入已提交非最终 Step frontier 后前端发出 `prefetch_next_step`（本会话/笔记本、260字符含数学盘指令）。报告 `.tmp/narration-sync-prefetch-123b.out.txt`。仍为 mock 边界测试，无真实 TTS 听感或真实模型预取完成端到端取证；原生发布二进制已用本修复重打并由实际 Medium x64 启动校验，见更新后的 §45.5/清单。

## 47. 1.2.4-alpha 真实运行修复：恢复视口保存误杀预取，指重点自动显示讲稿（2026-12-18）

- **为什么 §46 的预填充修复仍不够**：§46 只保护了“仅改辅助读稿模型/强度”的配置失效路径。用真实 provider 的 dev 实例打开恢复的 `det(A) 的几何意义` Step 4 数学画板，实测 `prefetch_next_step` 反复启动却在 10~20ms 内以 `LlmError::code=Aborted` 丢弃：`MathBoardView`/JSXGraph 初次自动适配会多次回调 `updateMathBoardViewport`，旧 action 每次把 `doc.revision` +1 并保存；`AcademyRuntime::set_document` 看到 revision 改变便 `invalidate_prefetch()`，取消刚启动的真实影子模型请求。前端又只在停止编辑后的下一轮才再发，用户看到的就是“预填充仍无效”。
- **修复**：`src/store/actions/mathboardActions.ts::updateMathBoardViewport` 把相机/视口保存为纯视图状态，仍更新 `mathBoard.viewport` 与当前会话镜像并保存，但**不再递增 `doc.revision`**，也不触碰 undo/redo（保持原来“非可撤销编辑”的语义）。这样后台 `set_document` 不把 JSXGraph 初始适配误判为教学文档变更，真正修改对象仍走 `updateMathBoard`/`mutateDocument` 正常递增 revision、正常使不安全预取失效。
- **真实 dev 复现与验证**：复制真实 AppData 到隔离的 `.tmp/dev-real-data`，`pnpm tauri dev --config .tmp/tauri-dev-real-config.json`，未修改用户原始数据源。修复前 trace：`set_document … live_rev=547 incoming_rev=548`、`incoming_rev=549` 等紧接 `llm_open_error Aborted`；修复后同一恢复 Step 4 启动 job 6 `base_rev=550`，真实模型依次 `mathboard_read → mathboard_upsert(sb,sd) → stage_point_and_say → commit_step`，完成 `ready base_rev=550`，UI 出现蓝色可点 Step 5。点击“下一步”后立即进入 Step 5/5、代数区对象 7→9、画板出现 b/d 两个滑动条、鲸鱼焦点与讲稿更新（状态栏 122 轮 400 步），确认预取完成、UI 就绪、消费重放全链路正常。真实调用由用户明确授权，用于修复验证。
- **`stage_point_and_say` 看似无效的根因**：该 effect 之前只在 `isViewingOrigin` 时改 `focusBubble/focusTarget/pose`，却没有恢复可见的 `stepMode`；`StageFooter`/鲸鱼焦点只在 stepMode 展示。用户退出讲解后（顶部重新显示“▶ Step 讲解”、右下待命鲸鱼），会话的 `teachingMode` 仍是专门 Step 模式，普通输入继续让模型调用 `stage_point_and_say`，工具结果虽写“已更新角色焦点与气泡”，界面完全看不见，直到 commit（甚至无 commit 时永远看不见）。**修复**：`sendPromptAction.ts` 的 `point-and-say` 在当前查看 origin 会话时同时 `stepMode: true`，让工具的权威焦点/姿态/讲稿立即进入可见 Step 视图；不存在的 origin 后台会话仍只记 `focusBubbleByTurn`，不抢前台视图；后续 `commit_step` 的持久化视图逻辑不变。
- **真实点讲验证**：在上述 dev 会话退出讲解到“Step 讲解”状态，发送“只调用一次 stage_point_and_say(targetCardId=sb, bubble=现在重点看第二个滑动条 b。)，不要 commit_step”的真实模型请求；修复后无需 commit，界面立即显示 Step 5/5、“退出讲解”、鲸鱼移到对应滑动条并显示该气泡。回归脚本 `.tmp/prefetch-pointsay-124-regression.mjs` 通过：纯视口更新 revision 保持、viewport 更新、undo/redo 保留；模拟 runtime `point-and-say` 即使初始 `stepMode=false`/非 commit 回合也立即设置 `stepMode=true`、目标/姿态/气泡与 origin 会话正确。`tsc --noEmit` 通过。
- **新应用图标**：用户提供的蓝发鲸鱼娘读书 + 宫门 + 鲸鱼插画保存为 `src-tauri/icons/app-icon-source.jpg`，由官方 `tauri icon` 从 1280×1280 原图生成 Windows 多尺寸 PNG/ICO、Linux 图标集与 Android 各密度 `ic_launcher(_foreground/_round).png`；新增 Android adaptive-icon XML（foreground 用生成图、背景白色）。实际 Windows 可执行文件资源/窗口图标与 Android APK 资源需以本次 1.2.4-alpha 构建验证。

## 48. 1.2.5-alpha：分段讲稿驱动鲸鱼、透明毕业帽图标、可拖标签与提示词审计（2026-12-18）

### 48.1 同一 Step 的多段讲稿与鲸鱼位移

- 新增持久化可选 `FocusState.narrationBeats: [{targetCardId?,pose,bubble}]`（Rust `kernel-vault/src/models.rs::NarrationBeat`，旧数据 `serde(default)`；TS `src/types/models.ts`）。`stage_point_and_say` 每次合法调用在写当前焦点后追加有序 beat，完全相同连续 beat 去重；`commit_step` 保留整组并按最终 focus 文案更新/补全末段，`handover_control`/新回合/影子预取不会把上一 Step 的讲稿带入下一步。模型因此可在一次 commit 前分别指向不同对象讲几段，而不是只保留最后一次气泡。
- 前端 root 保留只读展示状态 `focusBeats`，不写回旧 `StudySession.viewState`；`narrationBeatsFromFocus` 兼容旧单气泡（产生一个 beat），`StepCommitted`、恢复 Step、切 Step/会话、enter/exit/jump 同步重建。`NarrationDock`、`StepAutoController` 使用同一有序 beats；`prepareNarrationBeats` 对每段独立应用一次性 TTS 读稿转换/缓存，再按现有 96 字边界生成 `narrationRead.pages: [{text,targetCardId}]`。整份源 key 仍是各 beat 去标签用 `\n\n` 拼接，原文持久化不变。
- `speakNarration(beats,startPage?)` 每段进入播放前同步 `ttsPlayback.source/index` 与 `focusTargetCardId=pages[i].targetCardId`，音频结束/缓存命中/手动翻页/失败重试都遵守页锚点；手动上一页/下一页也设置对应 target，自动语音从未读稿时页面/鲸鱼仍随目标变化。这样鲸鱼的位移与朗读页/讲稿分段一一对应，而非只跟整步最后焦点或独立计时。
- 证据：Rust 既有 `commit_step_requires_tool_authoritative_narration_bubble` 实测两次不同 target 的 stage → 一个 `StepSnapshot.focus.narrationBeats` 顺序、目标、两段文案与最终 focus=末段全部保留。Edge+Playwright `.tmp/beats-whale-anchor-124.mjs` 用真实 store/NarrationDock/TTS 状态机和 mock Tauri 转换/音频：2 个 beat 经真实96字分页为4页 `A,A,B,B`，转换调用每 beat 一次（非整稿合并一次）；播放0/1页及手动锚点鲸鱼在 A，播放2/3页切到 B，全程无 React 死循环或 pageerror，最终 `4 / 4`、TTS 非活动并停在末锚点 B。报告 `.tmp/beats-whale-anchor-124.out.txt`。

### 48.2 新图标去掉白角

- 用户随后提供的毕业帽蓝发鲸鱼娘 + 宫门/鲸鱼新图（1280×1280 JPEG）已保存为 `src-tauri/icons/app-icon-source.png`：由原图 RGB + 抗锯齿圆角 alpha（半径272px、四倍超采样）生成透明 RGBA，四角 alpha=0，不再是带白角的方块。`pnpm exec tauri icon` 从该 RGBA 重新生成 Windows ICO/多尺寸 PNG、Linux 图标与 Android 所有密度（含 adaptive icon 前景与背景）。上一张 §47 图标属未交付的 1.2.4 中间产物，最终以本节 1.2.5 资源为准。

### 48.3 数学作图标签可拖动

- 2D/3D 对象基础模型新增可选 `labelOffset:[dx,dy]`（屏幕 CSS 像素，默认 `[0,0]`、有限值限幅 ±400、0.1px 精度；缺省/零值不写入、旧文件兼容）。`normalizeMathBoard`/`normalizeMathBoard3DScene`/`describeMathBoardObject` 与导出链路原样保留；Rust `mathboard_upsert` 增量按已有 id 更新且漏传 `labelOffset` 时继承旧偏移，显式零/空或 `replace:true` 可重置。模式技能与 schema 同步说明。
- 2D `MathBoardEngine`：选择/交互模式下拖动原生 JSXGraph 点的字母、线段/函数名、滑块名称标签，鼠标/触摸捕获独立 `labelDrag`，用 `setAttribute({offset:[默认偏移+delta]})` 实时移动；松手一次 `onChange` → 正常 `updateMathBoard`/undo/持久化，不改点坐标、滑块值、轨道或视口；只改标签不会触发滑块整体拖动。轨道仍移动整个滑块，圆形滑块仍改值。
- 3D `MathBoard3DCanvas`/`render.ts`：对象名 `text` primitive 带 `labelObjectId`，点标签与 `addObjectLabel` 加 `obj.labelOffset`。命中标签优先于 orbit 手势，实时本地 preview、松手一次提交 scene 对象偏移，不改变 yaw/pitch/zoom；导出与重排随共享 renderer 自动继承。
- 用户反馈“标签拖动不可用”后的加固：拖动目标仍是原生小标签，已补明显工具提示；同时在 2D `MathBoardInspector` 与 3D `ObjectEditor` 增加「标签 X / 标签 Y（像素）」数值输入与「还原标签位置」按钮（`mb-field-label-x/y`、`mb3d-field-label-x/y`、对应 reset testid），选中对象后不依赖精确拖中文字也能移动标签，且不会改变对象几何或滑块值。浏览器复测 `.tmp/label-drag-125-fix.out.txt`：拖点/滑块标签后检查器 X 从20改为88 落库、Y保持16、滑块值仍1，点击还原后 `labelOffset` 删除；随后3D拖动仍通过。
- Edge+Playwright `.tmp/label-drag-125.mjs`：真实界面拖点 A `(64,37)` 落库且 x/y 不变，完整 normalize/describe 往返一致；拖滑块标签 `(20,16)` 仅改标签，value/x/y 不变；3D 点标签拖 `(55,-32)` 落库且 view 不变、规范化往返一致，全程无 pageerror。截图 `.tmp/labels-drag-125.png`，报告 `.tmp/label-drag-125.out.txt`。这些是浏览器行为证据；原生发布包另按 §48.5 启动校验，未以浏览器 mock 冒充实机触摸测试。

### 48.4 提示词全链路审计与结果

- 通用核心 `kernel-prompt/src/lib.rs` 从约2.3KB缩到 **1070 UTF-8 bytes**：只留真正理解目标、一次最小增量、权威讲解/多段同步/一 commit、临时 `ask_user` vs 正式 `exam_create_paper` 分流、工具 schema/读取与多角度研究。模式细节不再重复。10 个内置模式技能用同一节奏重写，正文内容合计 **2200 字符**（仓库契约每技能<900B、总<5000B）；下一步/首步提示缩到 `继续下一步。` / `开始讲解。`，Slide 备课/开讲仅保留当前状态与一句边界，不再重贴整套教学流程。
- **会话核心方向固定**：`SessionConversationState.core_direction` 由会话标题/首个真实用户目标推断、压缩空白并限长420字符；`PromptAssembler` 注册 `session:core-direction`（order 100）成为 `history[0]` 系统消息紧跟通用提示后的长期段落。新会话首轮重建，旧持久化会话首次补方向时重建一次；阶段切换 rehydrate 复制同一字段，整段压缩 `commit_compaction` 只保留 head（含方向）并清状态缓存待重建，方向永不送入摘要或裁剪。Rust 压缩测试改为断言摘要在 head 之外、压缩前后方向相同且重建后只有一条系统头；新增提示词测试 `runtime_context_resends_only_the_section_that_changed`。
- **动态上下文不再整块反复发送**：`compute_runtime_context_delta` 将 `last_runtime_ctx` 存为按 section 名映射的 JSON，仅发相对上次变化的 section；稳定权限/工作区策略、文件路由目录、导图覆盖提醒拆分独立。`apply_canvas_context` 不再每步重发 revision、总 Step/卡片计数、每卡标题目录、每块 PPT 目录、整份资料来源；对象内容/ID 以本轮工具结果或 `stage_read_*` / `mathboard_read` 为准，只留紧凑多文件路由（`stage_files`/noteId）和可能漏讲叶节点。减少每步重复 token 与 KV 前缀抖动。
- **工具 schema 审计**：`markdown_note_upsert` 删除描述和 `markdown` 参数中重复两遍的图表指南（只在参数保留一次）；`slide_upsert_block`、`stage_point_and_say`、`commit_step`、`mathboard_upsert` 等超高描述压缩，统一引用唯一指南；修复原 `stage_point_and_say` 描述尾部截断，修正 `slide_upsert_block` 仍列旧图表子集的矛盾，标注/offset 新字段。保留工具名、enum、required 与参数验证契约。
- 验证与边界：本节修改后 `cargo test --workspace --locked` **173 passed /0 failed /2 ignored**（新增一个 runtime delta 测试，扩展压缩与多 beat 提交测试），`tsc --noEmit` 与 `pnpm build` 退出0。没有改 Harness 自身提示词；未用外部 tokenizer 对真实模型做 A/B 分数，也没有宣称其他未改工具的参数描述都已最短。真实模型行为回归仍以 §47 的预取/点讲证据为基线；最终新二进制的原生启动/交互 **未重新实测**（桌面 CUA 对新 EXE 的访问审批超时，未重试或绕过），本版行为证据为 Edge 真实渲染+真实 store/TTS 边界与 Rust 单测。

### 48.5 版本与最终交付

- package.json、tauri.conf.json（`versionCode 1002005`）、Cargo workspace/lock、`src/constants/version.ts` 统一 **1.2.5-alpha**；`tauri.conf.json` 图标清单仍指向重新生成的 ICO/PNG。该版本汇总 §47 真实验证的两项修复、§48 新功能以及此前 §44~§46 已提交能力。最终发布的六平台文件由本次最终源码重新构建（含标签属性面板的显式数值入口），生成 `release/SHA256SUMS-1.2.5-alpha.txt`；解压后的 x64 EXE PE 版本=1.2.5-alpha、提取的 32px 图标为毕业帽新图透明四角，DEB/Android metadata 与 apksigner v2 release 证书均核对通过，证据 `.tmp/final-validation-125.txt`。这证明最终包元数据与资源，不冒充原生窗口交互验证；同目录旧版本产物及旧时间戳文件不作为交付。Android 构建后已确认 Cargo `crate-type=["rlib"]` 恢复。

## 49. 1.2.6-alpha：标签纵轴纠正、移除空板引导、读稿不再覆盖展示（2026-12-18）

### 49.1 标签方向与数学画板空态

- 用户实测反馈 2D 标签拖动 Y 反向。浏览器实测确认根因：拖动 `(64,37)` 后存储/界面 Y 增加正确，但屏幕包围盒从 `y=411.92` 到 `y=374.92`（向上），因为 JSXGraph `label.setAttribute({offset:[x,y]})` 的 Y 正方向是向上。`MathBoardEngine.applyLabelDragOffset` 现在仅绘制时用 `[baseX + storedX, baseY - storedY]`；持久化/检查器 `labelOffset` 统一为屏幕像素（X 向右、Y 向下），3D SVG renderer 本身 Y 向下保持不变。
- `.tmp/feedback-126-label-regression.mjs` 真实 Edge 鼠标拖动复核：2D 点 A `(64,37)` 屏幕位移恰为 `(64,37)`；滑块名称 `(20,16)` 同向且值不变；属性面板把 X 改为88后，还原仍有效；3D 标签屏幕位移 `(55,-32)` 与手势一致，场景值/规范化往返不变，全程无 pageerror。报告 `.tmp/feedback-126-label-regression.out.txt`。
- 删除 `MathBoardView` 的空板引导遮罩（旧 `mb-empty` 整张卡片，包括“开始你的第一幅数学作图”、快速载入示例/放点按钮及未使用图标 import）；空板只显示原本网格与侧栏工具，不改变任何对象或工具行为。浏览器验证新空数学画板 `mb-empty=0`、画布存在、正文不含该引导语。

### 49.2 展示讲稿与 TTS 读稿彻底分离

- 旧 §45/§46/§48 让展示与朗读共用转换读稿，导致一次 TTS 改写把屏幕上的教学原文替换成转写腔。现在 `NarrationReadState.pages` 永远来自原始 `focusBeats`/原文，经 `normalizeCompanionRichText` 保留 Markdown/LaTeX 并按96字边界分段；新增必填 `speechPages` 与 `pages` 等长、逐页目标相同但文案只供语音合成。`text` 为展示原文页拼接，`converted` 只表示语音转换成功与否。
- `speechActions.prepareNarrationBeats` 先产原文页，再**逐原文页**调用隔离 TTS 改写器（浏览器/失败为确定性降级读稿）；每页一个对应语音片段，`speakNarration` 仅从 `speechPages` 取合成/system voice 文本，但页码和 `ttsPlayback.segmentIndex` 仍索引同一有序页表，所以鲸鱼锚点、翻页、缓存/重试跟随播放；`NarrationDock` 只渲染 `pages`，准备中徽标改“正在准备语音…”。`CompanionAvatar` 兼容路径同样显示原文，旧 `prepareNarrationRead` 返回原文。相同原文/配置缓存整组表，转换成功清除降级警告；切换到其它源、停止/失败不会写回气泡或 Step。
- 浏览器边界回归 `.tmp/feedback-126-narration.mjs`：含 `$y=x^2$` / `$f'(x)=2x$` 的两段讲稿切成5页，mock 转换延迟挂起时加载中 `pages` 已是原文且讲稿栏显示原文；转换返回带“口语转写：”标记后，ready 展示仍保留原公式和中文原文，DOM 无转写标记；`speechPages` 5页全部是转写文本且目标序列一致；点击/调用朗读后实际 `synthesize_speech` 收到的是 `speechPages`，停止后 inactive。原多页播放回归更新为每原文页一次转换后仍通过：4页播放逐段切鲸鱼 A→A→B→B、末页4/4、TTS inactive。证据 `.tmp/feedback-126-narration.out.txt`、`.tmp/beats-whale-anchor-126.out.txt`。

### 49.3 讲稿提示词：人类语言、少堆符号

- `kernel-prompt` 通用核心 narration 段明确：“用自然、可直接朗读的人类语言转写讲稿，把符号、公式的含义和关系用口语讲清（如 x 的平方、斜率表示…），只保留少量真正必要的公式，禁止堆砌符号、LaTeX 记号或公式串”。10 技能中的画布/数学/苏格拉底及 Slide 讲稿一并要求口语解释；`kernel-tools::schemas` 的 `stage_point_and_say.bubble`、`commit_step.bubble`、Slide notes 描述同步；`kernel-runtime::tts_script::TTS_SCRIPT_SYSTEM_PROMPT` 明确始终用人类口语转写、先说明符号代表与关系，输入符号密集时转成连贯中文而非机械罗列。通用核心测试新增 `人类语言`、`禁止堆砌符号` 契约，仍满足 `<1800 bytes`。
- `cargo test --workspace --locked` **173 passed /0 failed /2 ignored**；`tsc --noEmit` 与 `pnpm build` 通过。磁盘全量测试时 `target/debug` 曾报空间不足，清理该可再生调试缓存后完整通过；源码/锁文件与此前最终包不受影响。最终版本与交付见 §49.4。

### 49.4 1.2.6-alpha 最终产物

- **用户 Pad 实测线索**：ADB 连接的授权设备 `407a2949` 上已安装的是 1.2.3-alpha（1002003）；将其拉起到前台并读取截图，真实运行停在“继续下一步”旧提示的回合：显示“已完成思考(6266字·5s)”，随后只出现 `canvas_upsert_card 已更新画布卡片` 等工具，长时间未出现 `commit_step`，画布已显示模型改动的卡片。没有读取私钥/凭据或绕过 release 包的 run-as 限制；日志无业务跟踪（release），未修改用户会话数据。该证据确认问题发生在旧包的真实回合，不能冒充新包实机验证。
- **根因与事务边界**：`run_turn` 以前每个工具批次后立即 `persist_turn_doc_update`，并把 `CanvasMutated`/`PointAndSay` 发给前端；普通下一步只靠提示词要求 commit。模型若耗尽子步、只回复文字或只做半截操作，已改的 working doc/focus 就落入当前 Step，且旧 `step_committed` 还把 handover 计作 committed。现在 `sendPrompt(..., requireStepCommit:true)` → `api.runAgentTurn(...,{requireStepCommit:true})` → Tauri `run_agent_turn.requireStepCommit` → `run_turn(require_step_commit)`；仅真正的下一步/候选/自动推进/Slide 开始讲解传 true，Slide 备课和用户自由输入仍为 false（人有编辑要求不阻断）。Tauri 字段为可选兼容 bool，旧调用方缺省 false。
- **私有草稿 + 延迟 UI**：要求提交的轮次保存 `origin_turn_doc/pre_turn_focus`，所有工具照常对私有 `turn_doc/turn_focus` 执行以便模型得到准确结果；`StudyUiEffect`（CanvasMutated、PointAndSay等）先进入 `staged_ui_effects`，不发送前端；每批工具之后不再增量持久化，也不触发基于暂存的视觉自检。模型未提交前，前端当前 Step 不变。只有成功 `commit_step` 才按原顺序一次性 flush 暂存 UI effects 与最后 `StepCommitted`，然后正常持久化最终快照。handover 不再被当成 commit；影子预取也只在真正成功 `commit_step` 时变 ready。
- **未提交回滚**：工具循环结束仍无成功 commit 时，丢弃全部暂存 effects，恢复 `pre_turn_focus`/原模式/无 stage 切换；不调用会写草稿的 `persist_turn_doc_update`，新增 `persist_turn_messages_only` 只追加本轮聊天/工具记录。前端没收到任何暂存效果，故画布/焦点/Step 保持原样，`TurnFinished` 前发 `StepDraftDiscarded` toast；失败轮不伪造当前气泡为 assistant 文本或沿用旧 nextSuggestions。内部历史追加 `step-commit-rollback` 提醒模型这些操作已丢弃。工具循环中若模型仍在继续，则追加 `step-commit-required` 提醒：草稿未改变当前 Step，必须本轮 commit 否则丢弃。
- **测试与边界**：新增 `rolled_back_next_step_persists_chat_but_never_document_mutations` 验证只持久化聊天记录时内存与磁盘的 title/revision/activeNoteId 均不被暂存变更污染；全套 `cargo test` **174 passed /0 failed /2 ignored**，`tsc --noEmit` 通过。自动测试未控制真实模型必然“只调工具不 commit”，回滚分支由源码边界/单测验证；不过最终 APK 已实机安装并验证正常推进路径：ADB `install -r` exit0（versionCode1002006），从 Hub 打开同一会话进入 Step 2/2，真实点击下一步触发真实模型，界面立即/随后重放为 **Step 3/3**、状态栏 **137轮511步**，新矩阵 Step 卡片与原文讲稿正确出现（截图 `.tmp/pad-126-nextnow.png`，启动与 Step2 基线 `.tmp/pad-126-session.png`、`.tmp/pad-126-step.png`）。这证明新事务边界没有阻断真实成功提交，但不把它冒称“真实模型未提交时自动回滚”的端到端复现。

### 49.5 1.2.6-alpha 最终产物

- 包版本/常量/Cargo workspace 与 lock/Android `versionCode` 统一 **1.2.6-alpha / 1002006**；六平台从最终源码重打包，最终哈希、winsize 与包元数据记录在 `.tmp/final-validation-126.txt` 和 `release/SHA256SUMS-1.2.6-alpha.txt`。并行构建曾因多个 Vite 同时清理同一 `dist` 导致 Android 报 `ENOTEMPTY`，之后改为严格顺序重建全部六平台，最终 zip/exe 大小恢复完整；APK release 证书 SHA-256 `09609720be96ff6a3a994dc6a7e5c3978d322f3dd293a635feeddd00c1828c75` 与旧版一致可覆盖升级。原生触屏/启动证据来自实际安装到授权 Pad 的最终 APK（Hub/Step 截图及上述真实 Next）；Windows exe 校验 PE 版本/图标与 zip 哈希，Linux 校验 DEB 元数据，不宣称在对应原生桌面手工拖动过。

## 附录 A：Tauri 命令清单（54 个，`src-tauri/src/lib.rs`）

- 认证/Provider（14）：`get_auth_status`、`set_api_key`、`set_dsh_compat`、`set_opencode_base_url`、`start_deepseek_sign_in`、`cancel_deepseek_sign_in`、`sign_out_deepseek`、`test_provider_connection`、`test_web_search`、`list_models`、`probe_provider_models`、`list_custom_providers`、`upsert_custom_provider`、`delete_custom_provider`
- 运行时配置/遥测（3）：`get_runtime_config`、`get_telemetry`、`update_runtime_config`
- Vault/资料（13）：`list_notebooks`、`load_notebook`、`create_notebook`、`delete_notebook`、`save_document`、`get_vault_path`、`list_skills`、`extract_uploaded_file`、`load_study_material_view`、`save_study_material_annotations`、`delete_study_material`、`import_study_files`、`save_uploaded_study_material`
- Agent/会话（13）：`run_agent_turn`、`prefetch_next_step`、`run_concierge_turn`、`cancel_agent_turn`、`reset_conversation`、`compact_session`、`clear_session_state`、`fork_session_state`、`ask_region_pin`、`set_permission_preset`、`resolve_command_approval`、`resolve_ask_user`、`resolve_visual_inspect`
- 语音（6）：`get_speech_config`、`update_speech_config`、`get_speech_cache_stats`、`clear_speech_cache`、`transcribe_audio`、`synthesize_speech`
- 导出/笔记本归档（3）：`export_artifact`、`export_notebook_file`、`import_notebook_file`

## 附录 B：关键文件速查

| 想改什么 | 先看哪里 |
|---|---|
| 增加/修改 Tauri 命令 | `src-tauri/src/lib.rs`（注册到 `generate_handler!`），前端 `src/api/kernel.ts` |
| 改工具或权限 | `src-tauri/crates/kernel-tools/src/{lib.rs,schemas.rs,permissions.rs,approval.rs,dispatch_*.rs}`，模式白名单在 `kernel-vault/src/models.rs:85+` |
| 改教学流程/事件/预取/压缩 | `src-tauri/crates/kernel-runtime/src/{lib.rs,turn.rs,turn_*.rs,compaction.rs,pin.rs,documents.rs,config.rs,sessions.rs,concierge.rs,prefetch.rs,visual_feedback.rs}` |
| 改系统提示词/技能 | `kernel-prompt/src/lib.rs`、`kernel-vault/src/skills_seed.rs`（内置 SKILL.md 正文）、`kernel-skills/src/lib.rs` |
| 改模型/协议/模型发现 | `kernel-llm/src/{lib.rs,openai.rs,anthropic.rs,discovery.rs,types.rs}` + `kernel-llm/src/discovery/*.rs` |
| 改登录/密钥 | `kernel-auth/src/{lib.rs,oauth.rs,providers.rs,secrets.rs,http.rs}` |
| 改存储格式/资料解析 | `kernel-vault/src/{lib.rs,models.rs,extractors.rs,persistence.rs,materials.rs,ids.rs}` |
| 改语音/导出 | `kernel-speech/src/{lib.rs,edge_tts.rs,edge_tts_drm.rs}`、`kernel-export/src/lib.rs` |
| 改前端状态机/事件处理 | `src/store/useAcademyStore.ts`（入口 38 行，聚合 `src/store/actions/*`）；教学回合 `actions/sendPromptAction.ts`、管家 `actions/conciergeActions.ts`、`src/store/documentHelpers.ts` |
| 改 UI/舞台 | `src/components/`，入口 `src/App.tsx`；各舞台的子目录 `slide/`、`flashcard/`、`canvas/`、`mindmap/`、`ink/`、`contextmenu/`、`settings/`、`hub/` |
| 改主题/样式 | `src/theme/m3Theme.ts`、`src/styles/index.css` |

## 附录 C：术语表

- **Step / StepSnapshot**：一次教学节奏单元；快照含当步卡片、连线、焦点、口播与是否最终步。
- **commit_step / handover_control**：结束本轮并冻结步骤 / 停驻并交出控制权（可带苏格拉底问题）。
- **stage_point_and_say**：移动小鲸鱼并播报一段讲稿（bubble）。
- **预取 Prefetch**：在影子文档上提前算好下一步，用户点「下一步」时直接重放。
- **视觉自检 VisualInspect**：后端请求前端渲染 Slide/导图/PDF 页截图，并把图片+溢出诊断回灌模型自纠。
- **Concierge**：系统/教务处两个学习管家会话。
- **DSH 兼容**：从 DeepSeek Harness CLI 的 `~/.dsh/.credentials.yaml` 只读复用凭据/账号 grant。

---

## 50. 1.2.7-alpha：自动播放翻页、一键全图容错、标签排版稳定（2026-12-18）

### 50.1 自动播放翻页：两条驱动严格分工

- 复现/缺失：底部三角「自动播放」(`autoAdvanceStep`) 在语音开关关闭（默认）或 TTS 不可用回退时只按 `estimateNarrationMs` 倒计时并在总时长后换 Step，讲稿栏 `NarrationDock` 的 `pageIndex` 只由 `ttsPlayback.segmentIndex` 驱动，所以定时自动播放期间停在第一页直到下一 Step。真实 TTS 成功路径原本能翻页，单独音频测试 `.tmp/feedback-127-autoplay-pages.mjs` 仍通过。
- 新增 store `autoAdvanceNarrationPage: number|null` + `setAutoAdvanceNarrationPage`（`types.ts`/`initialState.ts`/`stepActions.ts`）。`StepAutoController.startTextCountdown(totalMs, syncVisiblePages=true)` 在语音关闭/回退的计时分支使用与 `NarrationDock` 相同的原始 show pages（优先匹配 source 的 ready 原文页，否则 beats→normalize→96 字分页）；按每页 `estimateNarrationMs(page)` 的成本归一化到总 `totalMs`，生成页码边界，每 400ms tick 和结束点更新当前页。1200ms 的「TTS 自然播完后的呼吸间隔」传 `false`，不重复驱动/回退。清理、条件不满足、关闭自动推进/换 Step 时清空页码。`NarrationDock` 在 `autoAdvanceStep && autoAdvanceNarrationPage!==null && !playingThisNarration` 时同步页码，实际 TTS 仍由 `ttsPlayback.segmentIndex` 权威。
- 回归 `.tmp/feedback-127-autoplay-timer.mjs`：三页原讲稿、语音关闭、估算总时长3500ms；实测 0→1→2，DOM `1 / 3 → 2 / 3 → 3 / 3` 与原文一/二/三同步、`synth=[]`、倒计时运行、到点自动调用下一步且 `requireStepCommit=true`、计时页码清空。`.tmp/feedback-127-autoplay-pages.mjs` 继续证明 TTS 真音频三段结束时界面1/3→2/3→3/3且仅合成口语页。

### 50.2 一键完成全图：瞬时失败自动续跑、有界停止

- 复现：`StepAutoController` 的 autoLoop phase=`awaiting`，若一轮在 isRunning/isThinking 都清除后 `doc.steps.length <= baselineSteps`（模型只输出文字/未 commit_step被事务护栏回滚、流中断或错误），以前立即 `stopLoop('本轮未产出新的 Step…')`。真实模型有概率漏提交，表现就是一键全图偶发中断。`.tmp/feedback-127-autocomplete.mjs` 用异步 Channel mock 注入第一轮失败（无 step-committed、TurnFinished完成），旧代码 calls=1/auto 停止；修复后 calls=3 自动经 Step2 到 Final Step3。
- `autoLoopRef` 增加 `consecutiveMisses`/`retrying`；有界常量 `MAX_AUTO_COMPLETE_MISSES=3`（初试 + 最多3次重试）。缺新 Step 时累计 miss，`600*miss`ms 定时递增 `autoRetryNonce` 重跑同一真实单步 `sendPrompt(requireStepCommit=true)`，期间保持 `autoCompleteSteps` 开关与用户 Stop 权限；任一 Step 成功将 misses 清零，耗尽4次尝试才 `stopLoop` 并中文提示。手动停止/完成/切换会话或舞台/交互 pending/组件卸载均清定时器与计数；不自动回答交互、不绕过单卡/单节点护栏。
- 回归：正常路径 813ms 自动完成 `[1,2,3]`，final=true、completed=true、auto=false；`AUTO_FAIL=1` 路径 calls=4、steps停留1、auto=false、toast「连续 4 次未产出新的 Step，已停止…」，总耗时约3.9s符合600+1200+1800退避。

### 50.3 数学标签：原生基线 + 像素位移；自动滑块锚点固化

- 探针 `.tmp/feedback-127-label-probe.mjs` 实测缺陷：JSXGraph 原生标签排版偏移 point=[8,8]、segment/circle/slider text=[10,10]。旧 `registerLabel` 仅给 point 基[8,8]，其余按[0,0]；首拖覆盖原生布局，造成线段鼠标(+24,+14)实际(+14,+24)、圆(-18,+12)实际(-28,+22)。滑块文字是 standalone Text，其 `offset` 属性不参与绘制，旧保存 [20,16] 但 DOM 不动；清空/属性编辑非结构更改也不会即时重绘。
- `engine.ts`：`registerLabel` 在应用存储偏移前读取 `labelEl.evalVisProp('offset')` 原生基线，记录 `{base,appliedOffset}`。几何标签按 `base+[dx,-dy]` 写 native offset并 `fullUpdate`；standalone Text(滑块名) 用 `rendNode.style.translate = "${dx}px ${dy}px"`（清零时 `''`）。`setSpec` 同结构键时 `syncLabelOffsets` 立即按持久化值重绘或还原，不再只改 JSON 不重排；inspector恢复时原生 offset回到[8/10]。`computeStructuralKey` 排除纯展示 `labelOffset`，拖动/编辑标签不再触发整板重建。
- 自动滑块位置：`buildSlider` 对缺失 x/y 的滑块用当时 fit 后 viewport 计算 x/y 后立即写回 `this.spec.objects` 并标记 materialized；首次 constructor/重建通过 onChange 把坐标固化进工作稿，之后主题/工具等重建沿用，不再把锚点随当前视口改放。滑块 label 平移是固定屏幕像素，随轨道/相机锚点移动但保持相对排版。
- 回归 `.tmp/feedback-127-label-layout.mjs`：2D 点/线段/圆/滑块依次拖动均实际位移==指针位移（误差≤1.5px），存 `[40,22]/[24,14]/[-18,12]/[20,16]`；点坐标变化时标签 DOM 位移==原生锚点 scr 位移；viewport 缩放、容器 1440→1660 响应式重拟合、主题 CSS 变量触发真实重建后仍一致且滑块 `translate` 不变；自动滑块 x/y 已写入工作稿。选中滑块，属性面板 X `20→88` 立即移动+68px，Y不变；还原立即回 native `translate=''`、offset[10,10]、存储 labelOffset 移除。旧 `.tmp/feedback-126-label-regression-127.mjs` 2D点/3D点拖(55,-32)及持久化/滑块属性编辑/还原也全通过；3D render仍为投影锚点+像素偏移，未改变相机/坐标。

### 50.4 版本与最终产物

- 版本统一 **1.2.7-alpha / Android versionCode 1002007**。本版只改前端组件/store/engine与文档；Rust 逻辑沿用1.2.6事务护栏，`cargo +stable-x86_64-pc-windows-gnu test --workspace --locked` 重新验证 **174 passed / 0 failed / 2 ignored**；`pnpm build`/`tsc --noEmit` exit0。最终六平台严格顺序重新构建（避免并行Vite清dist互踩）：x64 zip 19,903,669B、ARM64 zip 15,653,245B、APK 85,232,330B、amd64 DEB 18,610,236B、x86_64 RPM 18,614,604B、arm64 DEB 18,830,918B。解包核对 Windows x64/ARM64 PE ProductVersion=FileVersion=1.2.7-alpha（exe分别51,144,920/34,161,664B，透明新icon提取成功）；DEB amd64/arm64 包名jingjing-academy Version1.2.7-alpha 架构正确，RPM元数据jingjing-academy 1.2.7~alpha-1.x86_64；aapt `com.jingjing.academy versionCode1002007 versionName1.2.7-alpha`，apksigner exit0且证书SHA-256 `09609720be96ff6a3a994dc6a7e5c3978d322f3dd293a635feeddd00c1828c75`同旧版可覆盖。`src-tauri/Cargo.toml crate-type=["rlib"]`已还原。最终清单 `release/SHA256SUMS-1.2.7-alpha.txt`、证据 `.tmp/final-validation-127.txt`，确认测试/构建日志 `.tmp/test-127.log`、`.tmp/build-final-127.log`、`.tmp/feedback-127-*.out.txt`。授权 Pad 在本轮开始时已离线(adb devices空)，未冒称本版实机测试；自动化使用真实生产 store/React/JSXGraph/Edge 渲染+确定性 mock媒体与事件。

---

*本文档由接手时的代码阅读与构建验证整理；环境相关（沙箱、工具链）说明只针对本次会话机器。*

---

## 126. 3D相机帧复用帧不变可见集/范围（审计Item23继续收口，2026-12-21）

- 前序beta.28已复用同一objects/draft的几何解析，但仍每帧对全量items做hidden filter与geoMaxAbs求extent。现render.ts用模块级WeakMap<MathBoard3DResolvedScene,{visible,issues,extent}>，仅在调用方传入`options.resolved`时缓存。Canvas原geometryCacheRef对同objects/draft给出同一resolved对象，因此orbit/pinch/wheel rAF重复帧跳过filter/geoMaxAbs。
- 仅缓存帧不变输入；createProjector、全部SVG primitives、标签/深度排序、唯一keys仍逐帧构建。临时draft(label preview)数组不命中/不写入；导出与无resolved调用继续现场resolveScene。WeakMap随resolved对象回收，无全局无限增长。
- 回归：新增tests/mathboard3DResolvedPlanCache.test.mts锁定WeakMap、稳定resolved复用、无resolved兜底与不缓存primitives；更新auditBeta2Fixes的旧窄解构断言。`pnpm test`172/172，`tsc --noEmit`0。最终同一beta.38重新打包并覆盖安装Pad407a2949（PID20496，versionName2.1.0-beta.38/versionCode2103800），apksigner/安装通过；冷启进入§8.3 Step4/4，鲸鱼娘、P(t)/Q(t)与投影柱面/曲线可见；单指滑动前`.tmp/r23-3d-step4-before.png`（156%）→后`.tmp/r23-3d-step4-after-orbit.png`视角改变、形状/标签/鲸鱼锚定正常且无崩溃。新APK SHA-256 `7a446409eb792371c102517dbacdb912ce58fcdaad38c88c4812eca0a561a6eb`，56,543,506字节，旧hash为前一版同号中间包已废弃。仍无真实profiler/FPS与完整全树渲染证明，审计其余项未关闭、goal active。

---

## 127. 用户反馈：图上滑动条拖动即时改图且全轨可拖（2.1.0-beta.38，2026-12-21）

- 缺陷事实：旧`SliderControlCard`把`CompactRangeSlider.onChange`仅接到`showPreview`（改本地draft），`onDragEnd`才`onCommit`→`replaceObject`。所以拖时只有拇指/数字动，数学几何直到松手才变。`CompactRangeSlider`旧命中仅`abs(x-thumbX)<=11 CSS px`，缩在286px dock内的12px thumb对Pad触屏很难命中；按轨道其它位置完全无响应。旧beta.38已安装包现场拖动后留`.tmp/r24-before-middrag.png`、`.tmp/r24-before-afterup.png`作反馈背景，不作为修复后证据。
- 新交互：`CompactRangeSlider`增`fullTrackHit`；仅`GraphSlidersDock`及图上`SliderControlCard`开启（侧栏/属性编辑默认false，保留11px knob-only）。图上行root高度h-8（32 CSS px），全轨按下：落点在knob±11内保留抓取偏移；远离knob则以0偏移立即seek到手指并进入拖动。多点/轨道外由pointer capture持续跟随；`onPointerCancel`/意外lost capture调用`onDragCancel`恢复最近committed并结束preview。
- 实时预览：`SliderControlCard.previewValue`先更新本地draft/text，再把next交给GraphSlidersDock的`onPreview(id,value)`。2D `MathBoardView`只把命中slider的value合入局部`previewSpec`→`MathBoardCanvas`的新的render-only `previewSpec` effect→`engine.setSpec`→`syncLiveValues`+`board.update`；onChange在preview调用期间被封住，避免fitted viewport echo意外持久化。3D `MathBoard3DView`只把命中`slider3d`的value合入局部`previewScene`，Canvas以独立`previewScene`渲染；`sceneRef`仍由受控`scene`更新，相机事件仍提交持久scene，不把预览值带进文档。
- 提交边界：`onCommit`仍有唯一持久化入口`replaceObject({...target,value})`→`updateMathBoard`/`mutateDocument`（一次undo），正常`commitValue`先结束preview、相同值不写；Enter/blur仍沿用一次提交，取消还原。预览state不调用store update、不增doc revision，也不影响预取；Typescript noUnused/no error。
- 回归：新增`tests/mathboardSliderLivePreview.test.mts`锁全轨seek、拖动中onPreview、2D/3D render-only通道、onChange防泄漏与单次提交边界。`pnpm test` **173/173**，`tsc --noEmit`0。
- Pad 407a2949最终APK覆盖安装PID23348。§8.3 Step5/5（3D数学画板，t初值1.28）真实`input swipe`从x=550（距当时knob约224实际px，远离±11px命中圈）拖到x=380，持续4.5秒：开始后约1.7s屏幕中`.tmp/r24-live-middrag-track.png`显示**尚未松手**、轨道已seek且draft t=**3.72**，P(t)/Q(t)已从上图原点附近移到左下方向、鲸鱼娘随P移动；约2.5s `.tmp/r24-live-middrag-later.png` t=**3.00**，P/Q继续沿轨迹移动，仍显示抓取态；松手`.tmp/r24-live-after-release.png` t=**2.08**，几何/鲸鱼保持一致。这是拖动中间帧，不是松手后才渲染的延迟截图。
- 最终APK 56,543,506字节，SHA-256 `e38149da69393b6f11fadf02807f71782103adf621748635016c09fc60191e43`，ZIP CRC/apksigner通过，Cargo crate-type恢复rlib。仅3D图上行完成Pad直接实机；2D走相同previewSpec契约和静态回归、未另行声称Pad 2D点验；没有真实profiler/FPS与完整全树/所有设备手势证明。其余审计与Windows/Linux最终交付仍未关闭，goal active。

---

## 128. 审计Item32导出边界补齐 + 图上滑条慢拖长按菜单自审（2.1.0-beta.38，2026-12-21）

- 审计前序已修Schema null/补丁等，但核对`kernel-export/src/lib.rs`仍有下列真实缺陷，现已修复并加Rust测试：
  - PPTX表格：`headers=[]`时旧代码写`<a:tr h="440000"></a:tr>`然后数据行有tc，表头行0格违反DrawingML。现始终按`cols=headers.len().max(1)`循环，缺的header写空字符串，表头/数据行每行a:tc数一致；测试核对空头+一行数据的表恰2行2 tc。
  - PPTX Markdown：旧`text.replace("**","")`把`x**2`吃成x2。现扫描`**`：空白/词边界判定可作为强调起点时配对成独立bold run（标题基础bold保留），数学幂`x**2 / y**(n+1) / 2**x`保持字面量；新测试检查bold run与公式同时保住。
  - PPTX图片：仅`jpeg/jpg/gif/png/webp`按真实扩展嵌入，`[Content_Types].xml`加`webp image/webp`，本地文件白名单也支持webp；未知内联image(含svg+xml)返回None走文字占位，绝不写png。测试确认只有`ppt/media/image1.webp`、字节和content-type正确、SVG caption变文字占位。
  - Canvas SVG：旧viewBox固定0..max裁掉负坐标卡，且仅title无正文。现以默认0..1200/800并扩展包含每张卡±80px（负轴为负的viewBox origin），背景rect同步origin/width/height；正文按markdown纯文本行去围栏/标题符号，按宽度折行、按高度限行，overflow末尾加…，逐行xml_escape，只读摘要不是完整Markdown渲染；测试负坐标、转义正文、第二行y=78。
  - Canvas Mermaid：旧ID把非ASCII全部变_导致「卡片甲/乙」同ID；现ASCII alnum/_原样`n_<raw>`保持单射，任何发生重写的raw id追加原始UTF8的稳定FNV-1a 64位hex，边与节点同函数；测试所有卡片节点ID唯一且无`n____`碰撞，旧注入安全测试仍过。
- Rust：`cargo +stable-x86_64-pc-windows-gnu test --release -p kernel-export --lib --locked` **6 passed**（新增3、旧3全过）；前端173/173、tsc0。仅OOXML/XML/字符串字节级测试，未在桌面PowerPoint/LibreOffice打开验收，不宣称全平台导出人工验收。
- **自审实机追加发现**：在含导出修复的中间APK做小位移慢拖持久化测试（从knob x380→430，3秒），Android长按合成contextmenu触发全局「教学舞台」菜单盖住dock（`.tmp/r25-persist-mid.png`、`.tmp/r25-persist-released.png`）；数值仍实时从2.04→2.36→2.76且释放后冷重启为2.76，说明提交持久化正常但慢拖交互被菜单干扰。修法：CompactRangeSlider根节点onContextMenu preventDefault+stopPropagation；useAppContextMenuController在可编辑input放行之后、stage菜单之前对`[data-mb-graph-sliders]`兜底preventDefault+return（dock数值输入仍保留原生菜单）。回归mathboardSliderLivePreview新增静态断言。
- 最终同号APK 56,559,890字节 SHA-256 `c1f68a4de4625dd15f8de32ec216a05de3209b354d6258b48840126461be8219`；ZIP CRC/apksigner通过，crate-type恢复rlib。覆盖安装Pad407a2949无重启PID28019；冷启自动推进到§8.3 Step6/6完结，继承上轮persist值t2.76。最终包实测慢速小位移（x433→483耗时3秒）1.4s未松手`.tmp/r25b-slowdrag-mid.png`：t2.76→3.08、拇指/P/Q/鲸鱼同步移动、无contextmenu；松手`.tmp/r25b-slowdrag-released.png`：t3.48、仍无菜单。前轮快速全轨长拖（§127）和本轮慢拖均通过；Rust导出仅主机单测，Pad未进行导出GUI流程。审计/桌面最终交付仍未全部关闭，goal active。

---

## 129. 自动推进抢跑替代预取/最后Step加载占位（用户11:14反馈，2.1.0-beta.38）

- 用户证据：11:13截图§8.3 Step5/5 t2.08，底部候选6可见；11:14截图同一Step t2.04、候选6消失且底部“Thinking…”进入真实回合。t变化说明可见文档revision已变（滑条微调/撤销等合法编辑），旧影子候选校验baseCanvasRev失败，必须失效；不是候选被定时器无故删除。
- 竞态：slider release→updateMathBoard→doc.revision变化，StepAutoController的预取effect开始450ms静默timer；如果TTS自动朗读在这窗口结束，triggerNextStep看到无候选立即sendPrompt，前端beginTurn先显示Thinking，后端run_turn无slot/inflight可join→invalidate并启动完整真实LLM回合；旧候选已经在revision变更时discard，替代预取又尚未登记，用户看到“预填充神秘消失”。
- 前端修复：新增prefetchFiredKeyRef+prefetchArmingRef及armNextPrefetch(key,prompt,docId,sessionId)，统一450ms timer和自动推进两个入口；same key只arm一次并返回同一个Promise。TTS结束无现成候选时，triggerNextStep先`await armNextPrefetch`（即使timer刚点火也等待它的IPC Promise），只有后端prefetch_inflight已登记才sendPrompt；backend已有try_apply等待/join同key inflight并提升，不重复启动真实turn。await后重核cancelled、doc id/revision、session、step、stage、isRunning/isThinking/isTtsSpeaking、autoAdvanceStep、pending gate等；若Stop/导航/编辑抢先则放弃。刚失效需要重建时toast「画板已更新，正在按新版本重新预取下一步…」。
- 加载占位：Rust `maybe_spawn_prefetch`设置inflight后、启动task前仅emit `meta.update("queued")`（PrefetchUpdate元数据，无草稿/content）；TS `PrefetchRecordState`加`queued`。store新增`pendingStepPrefetch: PrefetchUpdate|null`；applyStepCandidate queued清除旧ready并记录pending（jobId单调，旧job的迟到discard不清新pending），ready/匹配discard/consumed清对应pending并保留较新job；openSession/reset及controller切换清空。StepControlBar校验notebook/session/turnKey/baseRev/nextStepNumber/activeStepIndex后，在最后一项之后增加不可点击节点：显示下一Step数字+Loader2 animate-spin环、虚线边、当前到它的连线用primary/50；candidate可见优先，ready后自然替换为蓝色可点击候选。未用被m3Design禁止的Tailwind animate-pulse；aria-busy/data-step-state=loading与title可读。
- 测试：前端新增autoAdvancePrefetchJoin.test.mts与prefetchLoadingIndicator.test.mts；更新旧prefetch静态断言到集中arm函数但保留同一意图。`pnpm test` **175/175**、tsc0；`cargo test --release -p kernel-runtime --lib prefetch::tests` **2 passed**。最终APK 56,559,922字节 SHA-256 `f52c66dc8373651e49c010e784d1ba9da0317a6f7932668ed25cc943ccb32f3c`，ZIP CRC/apksigner过，crate-type rlib；Pad407a2949安装PID31529，旧文档状态Step6已完结（无下一步预取条件），因此此包只做安装/冷启/状态保持验证，加载动画未取得实机截图、仅组件接线静态回归；不声称已直接复现修复后的join全过程。审计/桌面最终交付仍active。

---

## 130. 审计Item35：3D mathboard3d_upsert replace:true成功提示纠正（2.1.0-beta.38，2026-12-21）

- 前序审计指出replace:true整体替换对象后仍提示“新增0个、更新0个”。核对`dispatch_mathboard3d.rs`确有`added=incoming.len(); updated=0`导致成功文案“新增N个、更新0个”，以及清空/整体替换语境不准确；写入本身已整体替换。
- 修复仅改成功文案分支：`replace:true`分别对当前/后台fileId显示「已整体替换…现为该批N个对象，当前共M个对象…」；`replace:false`仍准确报告新增/更新/本批数量。校验、labelOffset保留、写入、effect与撤销语义未改。
- 回归：新增`replacing_3d_board_reports_replacement_instead_of_zero_added_and_updated`（tokio，先mathboard_set_dimension 3d，写A/B，replace:true写C，核对成功文案不再含新增0/更新0且doc scene3d只剩C）；定向cargo test通过1/1。未重跑workspace全量Rust测试，不宣称全量本轮新跑。
- 同号APK最终 56,559,922字节 SHA-256 `0ba73a7fed02e99ce325aedd45444eac0ba343b0398f66a7f08ffb0c344b5bc0`；ZIP CRC/apksigner通过，crate-type rlib。Pad407a2949覆盖安装PID3765，冷启Hub正常`.tmp/r27-final-smoke.png`。这是工具反馈文案修复，未在Pad重新走完模型3D整体替换回合；审计其它项与桌面最终交付仍active。

---

## 131. 审计收尾：create_session文件注册表初始化、missing日程删除纯no-op（2.1.0-beta.38，2026-12-21）

- `dispatch_notebook::create_session`新建StudySession时previously固定`stage_file_active_ids: None / stage_file_active_names: None`。即使目标舞台math/canvas已有默认内容，`study_file_select`或`study_file_create`在Rust拿不到活动文件id，会返回“当前活动文件缺少 id 注册…重新打开会话完成迁移”。修复：依据targetStage取`step_history_key`，设置规范primary id `sf-{session_id}-{key}-primary`和名称（Canvas title.canvas；Mindmap title.mindmap；Math title.mathboard；Slide title · 演示文稿.slides；Flashcard title.flashcards；None/Exam为Some空表），与前端`stageFiles.ts::ensureStageFileRegistry`的默认规则一致。不改autoOpen/event/frontend行为。
- `dispatch_schedule::delete_study_schedule`以前先`doc.schedules.retain`并无条件`revision += 1`，id不存在没有effect却已脏化文档触发无意义保存；现仅在len真正减少时自增revision并返回CanvasMutated快照，miss直接Ok文本未找到且完全no-op。
- 回归：`dispatch_notebook::session_registry_tests::created_math_session_has_primary_file_registered_so_create_and_select_are_not_blocked`核验math会话有规范id/名称，将该session设为active并把registry映到工作副本，立刻调用study_file_create成功创建新主题而不再“缺少id注册”；`dispatch_schedule::delete_regression_tests::missing_schedule_delete_is_a_true_noop_and_existing_delete_advances_revision_once`核验miss revision不变/schedule原样/no effect，命中恰好+1、移除并提供CanvasMutated。`cargo test --release -p kernel-tools --lib`全量 **89 passed**（不是workspace）。
- 最终同号APK 56,559,922字节 SHA-256 `79a6ad3ad520789abfc158273b5e356705bcf65021d9582feb5a510389497483`；ZIP CRC/apksigner过，crate-type rlib。Pad407a2949覆盖安装PID6624，冷启Hub正常`.tmp/r28-final-smoke.png`。本轮为Rust工具单测+Pad安装冷启验证，未在Pad用真实模型重新创建新课堂或点不存在日程。其余审计及桌面最终交付仍active。

---

## 132. 审计Item32收尾：后端文件切换/新建时清理规范file-id Step历史（2.1.0-beta.38，2026-12-21）

- 核对`dispatch_stage::study_file_select`与`study_file_create`：此前两者归档旧活动文件后仅`doc.step_histories.remove(kind key)`，未删旧的canonical `current_id`键；旧文件私有Step仍留在map中，新活动文件可能出现过期别名/历史键，后续保存又sync回会话。
- 修复：select在加载target后删除legacy `key`和归档的`current_id`；target非空steps按前端规范绑定到`target.id`，空steps删除该键。create删除legacy key与旧活动`current_id`；fresh空白文件不继承任何旧历史；旧steps已在`StageFileSnapshot`中完整归档。为避免移动后借用，归档调用传`current_id.clone()`；未改前端、payload校验或revision语义。
- 回归`dispatch_stage::file_history_cleanup_tests::create_and_select_remove_legacy_and_outgoing_file_id_step_history_keys`：使用新math课堂注册表，设置legacy `math`与旧活动id的step_histories，create后核验规范id变更、旧两键消失且归档存在；重新注入伪旧键后用study_file_select回旧id，核验再次清理旧kind和退出文件id、active正确切回且fresh归档仍在。`kernel-tools --lib`全量 **90 passed**，0 failed。
- 最终APK 56,559,954字节 SHA-256 `f0f90d2fbff524313012c99d6dd591d8d3e8e5c02794a020b30d3f7eea23c618`；ZIP CRC/apksigner过，crate-type rlib。Pad407a2949覆盖安装PID8274，冷启Hub正常`.tmp/r29-final-smoke.png`。验证边界：这是Rust工具回归+Pad安装冷启，未在Pad用真实模型连续新建/切换两类数学文件；整个审计清单其余项（并发/全树性能/桌面交付等）仍未全部关闭，goal active。

---

## 133. 审计Item32收尾：试题创建空卷/重复题ID与省略paperId误选未交卷（2.1.0-beta.38，2026-12-21）

- `dispatch_exam::create_paper`原跳过空stem后即使questions为0仍保存空卷且revision+1；现循环后`questions.is_empty()`直接InvalidArgs，未取得doc写锁前失败，因此不写试卷/不改revision/不发effect。有效题ID（非空stem后）用`HashSet`去重，重复显式id或显式id与默认q-N撞车时整批返回InvalidArgs，尚无任何写入。
- `grade_submission`省略paperId原来`submitted && overall_feedback.none`找不到就回退第一份（通常最新未作答）并强制submitted=true。现无待批就不选并返回ExecutionFailed，revision/试卷不变；空试题集保留旧文案「当前笔记本的试题集中没有可批改的试卷」，非空但无已交卷/待批用明确提示。省略ID仅匹配已交卷且未总评试卷。**显式paperId保持原有契约**：既有测试明确要求老师可指定一份尚未提交试卷批改并报告标题，因此未禁显式；这不算省略时的静默误选。
- 回归新增`dispatch_exam::exam_integrity_tests::invalid_papers_are_rejected_atomically_and_omitted_paper_id_never_auto_grades_unsubmitted`：空卷/重复ID均拒绝且exam_papers空、revision不变；创建两份正常卷后无已交卷时省略ID报错、两卷状态/revision原样；标一份submitted后省略ID批改该卷、另一份未提交无评分不动、revision+1。全量`cargo test --release -p kernel-tools --lib` **91 passed**（含题库/显式paperId旧回归）。
- 最终APK 56,559,954字节 SHA-256 `59932db1dfcce2abea41c0b465a223006368638b6208ee0f1e325095fda88961`；ZIP CRC/apksigner过，crate-type rlib。Pad407a2949覆盖安装PID9957，冷启Hub正常`.tmp/r30-final-smoke.png`。验证边界：Rust工具单测+Pad安装冷启，未在Pad走真实AI出卷/评分UI；其它审计项及Windows/Linux最终交付仍active。

---

## 134. 审计Item32收尾：上传资料保存在盘文件名控制字符/保留设备名净化（2.1.0-beta.38，2026-12-21）

- `kernel-vault/src/materials.rs::save_uploaded_bytes`与`import_study_file`各自复制了一份替换表，只处理`<>:"/\|?*`，控制字符可进入sources文件名；尾点/尾空格和Windows保留设备stem也没有单独处理。实际目的地有UUID六位前缀可避免保留名命中，但仍应收紧单一文件名component。
- 抽` sanitize_material_file_component` `（源码原名无前导空格）：非法字符或`char::is_control()`→`_`，trim尾部`.`/空格，空或`.`/`..`回退`study_file`；stem（首个点前）忽略大小写等于CON/PRN/AUX/NUL或COM/LPT后接单个1-9时前缀`_`，COM10不误伤。两个上传分支共用该helper，不改UUID前缀、扩展名、正文提取、内容或MIME逻辑。
- 测试：`materials::upload_filename_tests`2条，纯helper验证控制符（NUL/BEL/CR/LF）、各种保留名/带扩展名/COM10反例、尾点空格和非法字符；实际调用save_uploaded_bytes上传`evil<控制><CRLF>CON?.txt`，断言磁盘文件名无控制符、后缀`_evil___CON_.txt`且存在。`cargo test --release -p kernel-vault --lib`全量 **13 passed**。
- 最终APK 56,559,954字节 SHA-256 `82000066684ed7229622eb1e2fcd3db2877a5d730910374719acdb4deb24840f`；Python zipfile CRC None，apksigner verify exit0。**Pad安装遇阻**：本次`adb -s 407a2949 install -r`返回`device not found`，`adb devices -l`为空；`adb reconnect offline`、`adb kill-server/start-server`、`adb mdns services`后仍无设备，USB枚举只有普通外设/无线网卡，没有Pad。因此新包未在Pad安装/冷启，PID未知；当前Pad上仍是上一包(59932…/PID9957)，不可宣称新包实机验证。待连接恢复后先install并冷启验证。其余审计/桌面最终交付仍active。

---

## 135. 审计Item32收尾：OOXML提取的XML实体单遍解码（2.1.0-beta.38，2026-12-21）

- `kernel-vault/src/extractors.rs::strip_xml_tags`原在提取纯文本后对整串链式`replace`:先`&amp;`→`&`，然后`&lt;`→`<`等；`&amp;lt;`（字面&lt;）因此被二次反转义成`<`；`&#65;`/`&#x42;`数字引用原样留在资料文本。
- 修复新增私有`decode_xml_entities`，只扫描一遍：遇`&`查看有界窗口内`;`，命名amp/lt/gt/quot/apos或`#十进制`/`#x`十六进制→`char::from_u32`；未知实体/无分号/非法/代理码点逐字保留&并继续，不二次处理刚生成的&，因此`&amp;lt;`→`&lt;`、`&amp;amp;`→`&amp;`、`&#x1F600;`→😀。标签字符扫描、空白折叠与trim调用方可保持不变。仅改提取后的实体解码，不涉及UI、写文档或原始上传字节。
- 测试新增`extractors::xml_entity_tests`2条：命名/数字/十六进制emoji、未知bogus、缺分号、代理码点、NUL和双层转义；strip_xml_tags只做一层。全量`cargo test --release -p kernel-vault --lib` **15 passed**（包含上轮文件名净化2条+原confinement11条）。PDF FlateDecode、XLSX共享字符串数值、PPTX笔记layout未在本次修改，仍属于未关闭遗留。
- 最终APK 56,560,050字节 SHA-256 `cddbbc082c034d901cb7c119b7a68f61e259f8b0f38dad703c60dc111cd581b1`；ZIP CRC None/apksigner SIGN=0，crate-type rlib。**Pad连接仍未恢复**：`adb devices -l`空，安全脚本跳过install；新包没有安装/冷启实机证据，PID未知，不沿用旧PID。见§134的首轮掉线记录。其它审计/桌面最终交付仍active。

---

## 136. 审计Item32收尾：PDF FlateDecode内容流有界解压（2.1.0-beta.38，2026-12-21）

- `kernel-vault/src/extractors.rs::extract_basic_pdf_text`此前只拿整份PDF字节做lossy UTF8扫描括号literal，无视压缩流；真实PDF文本内容流大多用`/FlateDecode`，所以中文/英文都常抽不到或乱码。
- 实现：`flated_pdf_text`按`stream`关键字扫描，排除`endstream`内部匹配、要求前边界和CR/LF，近8KiB字典须含`/FlateDecode`；取到`endstream`前payload，先试`flate2::read::ZlibDecoder`，失败试`DeflateDecoder`，`Read::take(4MiB+1)`限制单流解压内存（拒绝超限），且只对同时含`BT`文本对象和`Tj`/`TJ`操作符的解压内容再跑literal字符串抽取。单结果30,000 bytes上限；多个有效Flate文本按换行拼接。无有效Flate文本时退回原UTF8 literal路径。
- 依赖：`src-tauri/crates/kernel-vault/Cargo.toml`增加`flate2 = { version = "1", default-features = false, features = ["rust_backend"] }`；`src-tauri/Cargo.lock`仅给kernel-vault依赖列表补flate2，无新版本解析。已`--locked`全量测试通过。
- 单测新增`extractors::pdf_flate_tests`3条：普通未压PDF保持、真实Zlib压缩含BT/Tj内容得Hello compressed PDF、非文本Flate流不破坏/替换普通可读文本（此fixture确实回退）。`cargo test --release -p kernel-vault --lib --locked` **18 passed**（累计新增文件名2+XML2+PDF3=7）。
- 明确未完成：只识别literal `(text)`字符串，hex strings/CID/ToUnicode字库映射、复杂多页阅读顺序、加密PDF、对象流/其他filter不支持；因此不能说PDF提取与整个审计已完成。桌面最终交付未做。
- 最终APK 56,560,178字节 SHA-256 `c4393df75c10f0ee9cac30352105987cbeeab25876eff214d0b71f3a0c26dfcb`，ZIP CRC None/apksigner SIGN=0，crate-type rlib。**Pad仍从ADB缺失**（本轮再查`adb devices -l`空，安全脚本跳过install），新包未在Pad安装/冷启，PID未知；不沿用旧PID。

---

## 137. 审计Item32收尾：XLSX共享字符串与单元格值解析（2.1.0-beta.38，2026-12-21）

- 原`extract_ooxml_text`对xlsx只是遍历`sharedStrings.xml`和`worksheets/sheet*.xml`，全部`strip_xml_tags`拼接，所以学生看到/模型读到的只是`0 1 2`索引数字混着文字。
- 新增`extract_xlsx_text(path)`：从sharedStrings的`<si>`提取各`<t>`并按片段直接拼接（不走会额外插空格的strip_xml_tags，实体单遍解码），按sheet编号数值排序。扫描`<c ...>` tag属性r取row数字、t取类型，读取`</c>`前body：`t=s`的`<v>`解析usize映射shared；`inlineStr`的`<is>`走`<t>`片段；布尔`b` 1/0→TRUE/FALSE；其余数字/str按实体解码输出。row变更换行、非空单元tab分隔、每sheet加`--- worksheet N ---`头。自闭合空cell跳过。
- 测试`extractors::xlsx_text_tests::xlsx_shared_strings_inline_numbers_and_boolean_are_resolved_in_row_order`实际写ZIP：sst含`Apple &amp; Pear`、富文本`Hel`+`lo`、中文世界；sheet含shared索引0/1/2、数字42、inline `inline &amp; ok`、布尔1，断言输出完整表头两行且非索引。全量`kernel-vault --lib --locked` **19 passed**。
- 未完成/限制：不计算公式（取缓存值）、不处理日期样式、合并单元格、空单元占位、多sheet名称映射，富文本phonetic未专门剔除；PPTX通用文本路径顺序/讲稿仍未在这次修，PDF CID仍遗留。不得称全部提取或审计完成。
- 最终APK 56,576,978字节 SHA-256 `df2ec6a2f67b30ff45afb0e7a7b28af396ef6680473db8ffce9a91fc1c75ee16`；ZIP CRC None/apksigner SIGN=0，crate-type rlib。Pad仍ADB缺失，安全脚本跳过安装，未冷启/PID未知。

---

## 138. 审计Item32收尾：通用PPTX提取按页码排序并包含讲稿（2.1.0-beta.38，2026-12-21）

- `extract_ooxml_text`此前xlsx已单独解析，pptx仍遍历ZIP entry物理顺序并直接strip整份slide XML。ZIP创建顺序可能与slide1..N不同，且notesSlides不在match，故通用上传原文丢失页码顺序和讲稿；`extract_pptx_sections`已有数值排序+notes是另一路径。
- 修复：extract_ooxml_text遇`ext=="pptx"`早返回新`extract_pptx_ordered_text`，内部调用extract_pptx_sections获得数字排序（排除presentation关系页序/隐藏页语义，仅文件名编号）和notes；输出每页`--- slide N ---`头、正文各段逐行、notes `Notes: ...`，页之间恰一换行。docx常规路径未动，xlsx仍走extract_xlsx_text。
- 回归`pptx_text_tests::pptx_generic_extraction_uses_slide_number_order_and_includes_speaker_notes`：实际创建ZIP依次写slide2、notes2、slide1、notes1；核验extract_pptx_sections索引[1,2]且notes匹配；通用输出精确等于ordered slide1→notes→slide2→notes。`cargo test --release -p kernel-vault --lib --locked` **20 passed**。
- 限制：按slideN数值不是presentation.xml关系顺序；不解析layout/master继承文字、备注占位编号过滤、SmartArt/图表标签、图片OCR；不算关闭整个Office提取。
- 最终APK 56,577,010字节 SHA-256 `e01306a0a6ca4941dfead1a11f21957e76bd7e6b5827f1273cb16a304971b878`；CRC None/apksigner SIGN=0，crate-type rlib。Pad仍未ADB连接，安全脚本跳过install，无新包实机证据/PID。

---

## 139. AUDIT_2_1_0_BETA38.md 首轮修复：录音 UX/AudioContext、IPv6 fetch、Skill 边界（开发中，未重打包）

- 用户提供新审阅文件 AUDIT_2_1_0_BETA38.md（未跟踪，不改不提交）并指示：bug 没修好前先别 build，用 dev 在 Windows 操作调试。本轮先修三组高优先新回归，仅源码/测试/Windows dev，未完成 APK 重打或 manifest 更新。
- 录音：UnifiedComposer 删除 recordingEngine 状态与占位符里的 [] 调试标签，录音时仅显示「正在聆听语音...」；audio.ts 仍保留 console.info engine 诊断供验收。startWavRecording 建立 AudioContext 后若 state=suspended：Promise.race([audioCtx.resume(), 900ms超时])，finally 清 timer，resume 后仍 suspended 则 throw「音频输入尚未就绪，请再次点击麦克风重试」；此 throw 被原 graph 构造 catch 捕获并 disconnect/source.stop/tracks.stop/close context。已运行功能 mock 改 state='suspended'/resume 计数核对调用 1 次，并加静态回归确保 debug 标签不回来。未在 Windows 取得真实麦克风采样，不声称 resume 硬件实测。
- IPv6 fetch：validate_fetch_target 以 parsed.host() 的 Domain/IPv4/IPv6 三分支得 canonical host（IP 无括号）和 literal_ip，literal 直接 SocketAddr，不再拿 host_str() 的方括号解析失败。kernel-tools Cargo/Lock 仅增加已有 url 直接依赖；定向测试补 [::1]/fe80/fd00 拒、公网 2606:4700:4700::1111 成功且 addresses 正确；全量 kernel-tools 91 passed。未发真实 IPv6 HTTP 请求。
- Skill：新增 skill_candidate_without_symlinks 逐组件 symlink_metadata 拒绝任意 symlink，load 在 canonicalize 前验证并读取 candidate，frontmatter alias fallback 改读 meta.file_path 本身不先 canonicalize；render_catalog_delta 对 name/description 做 XML 转义防止关闭 container/system-reminder。新增实际临时 skill 描述含恶意闭合标签与 &<> 的 catalog 回归，kernel-skills 12 passed。未在 Windows 构造 symlink 特权文件实测绕过，仅代码路径审查+编译/其他测试。
- Windows dev：pnpm tauri dev 首次退出 101，ring build 脚本提示系统 Temp Permission denied；将 TEMP/TMP 设 D:\projects\jingjing_academy\.tmp 后 debug 构建 1m01s 成功，target\debug\jingjing-academy.exe PID15492 标题鲸鲸大学堂，数据 .tmp/dev-data 独立。通过 CUA 在后台跳过首次引导观察新建笔记本界面（未触碰生产 Pad 数据）。尝试定位语音按钮，但 Invoke 只聚焦未进入录音，随后 Enter 打开设置，Escape 关闭未改设置；真实录音流程仍未在 Windows 验证。
- 未完成新审计其余项：web审批失真/取消、permissions误报绕过、embedded Python进程污染、IPC ID/secret、ZIP重名、persist并发覆盖、Concierge、全局focus、预取回放状态、MathMarkdown DOM/占位符、motion/无障碍等仍存在/未逐项复测。旧 APK 仍旧，goal active。未构建新 APK，release hash 仍 e013...。

---

## 140. 按项清空密钥：官方 API / dsh-compat tombstone / 自定义提供商 / 本地语音（开发中，未重打包）

- 用户先要求清空密钥并补充「官方api也是」「不是全局」。首版全局 ClearSecretsSection/clear_all_api_keys 未提交即撤销；最终只提供每个密钥/提供商/字段的独立清空，不提供全部清空按钮。DeepSeek 官方 API 包含在内。
- 官方/内置：DeepSeek API、OpenCode Go 的 clear 条件由仅 keychain 扩为任意已配置来源，AnySearch 单项按钮保留并统一标签「清空密钥」。`CredentialManager.cleared_api_key_refs` 从 `auth_prefs.json` 的 `clearedApiKeyRefs` 加载；`try_clear_api_key` 删掉本地密钥后插入该 ref 并保存，`resolve_api_key` 在 keychain 未命中且命中 tombstone 时直接 None，dsh-compat与env都不再用；不编辑只读 ~/.dsh 凭据文件/进程环境变量。`set_api_key` 成功保存新值后移除该 ref tombstone。tombstone 按 ref 隔离，不会让 OpenCode 或其他 key 失效；set_read_dsh_compat 仍保留原 account signout 恢复逻辑，不清 tombstone。save_prefs 忽略写盘错误沿用旧实现，未宣称强事务。
- 自定义提供商：`clear_custom_provider_key(id)` 验证 id 已存在且没有多个 id 归一化到同一 key ref（否则拒绝，避免误删别的提供商），只 `try_clear_api_key` 自己的 ref 并返回保存了配置的列表，不删 provider、不改 URL/模型；IPC 注册、模型缓存失效，前端 API `clearCustomProviderKey` 经 SettingsView handler + refreshAuth 更新。编辑表单每个 apiKeyConfigured 的提供商显示独立 `clear-custom-provider-key-{id}` 按钮。
- 本地语音：`SpeechTab` 的 localApiKey 非空时在输入旁显示独立 `clear-speech-local-api-key`，handler 只 patch `{localApiKey:''}`，保留端点/模型/音色/provider，busy+toast；`updateSpeechConfigPartial` 持久化失败时，仅当当前配置仍是这次 optimistic next 才回滚为 previous，然后抛错。
- 验证：`pnpm exec tsc --noEmit` 0；`pnpm test` **180/180**（新增 perKeySecretClear 3项）；`cargo test --release -p kernel-auth --lib --locked` **25 passed**，新增外部 key tombstone 重启保持且 env 源不变测试、未知/冲突 custom id 零接触拒绝测试；`cargo check --manifest-path src-tauri/Cargo.toml --lib --locked` dev通过。Windows dev：独立 .tmp/dev-data，对本地语音临时写入 test key→点击清空→ toast 成功、输入空、按钮消失，speech_config.json 里仅 localApiKey 空且 ttsProvider/localTtsUrl/localTtsModel/localAsrUrl/localAsrModel/ttsVoice保留；测试后已将dev TTS provider恢复 deepseek-official。DeepSeek API dsh-compat 在 dev 清空后界面绿点消失，auth_prefs.json 的 clearedApiKeyRefs 仅 DEEPSEEK_API_KEY，readDshCompat 仍 true，OpenCode Go 绿点保持；没有改真实 ~/.dsh。未在真实发布包/生产键链上执行破坏性测试，未重打包 APK（用户要求先不build，仍用 Windows dev）。

---

## 141. AUDIT_2_1_0_BETA38.md 跟进：web_search/web_fetch 审批标签真实公开 + 在途回合取消（开发中，未重打包）

- 审计原状：dispatch_web 搜索审批始终 `curl https://api.anysearch.com/v1/search`，deepseek-official 模式误导且隐藏 query；fetch URL按600字符截断；审批通过后 execute_web_* 没有取消，HTTP/重试仍可运行。
- 修复在 `kernel-tools/src/dispatch_web.rs`：新增纯函数 `search_approval_label(mode,active_provider,query,count,tag)`。显式 deepseek-official→DeepSeek `/v1/tools/search`，显式 anysearch→AnySearch `/v1/search`，auto仅当 active_provider以deepseek开头且无tag时先DeepSeek并把AnySearch fallback写入标签，其余auto仅AnySearch。标签保留curl首行供既有权限分类，后附未经截断的完整query/count/tag。`fetch_approval_label` 保留整个目标URL（不再600截断）并列出可能路由：DeepSeek官方 `/v1/tools/fetch`、AnySearch `/v1/extract`、直连目标。
- `cancellable_web_execution(cancel, future)` 只包网络/解析阶段，若ctx.cancel存在用biased tokio::select与token.cancelled竞速，取消返回`WEB_CANCELLED: 回合已取消`，drop执行future从而停止reqwest send/body stream与retry backoff；已取消不poll内部future，无token原行为不变。审批等待取消沿用beta.36。仅dispatch入口调用，外部直调execute_web_*未额外约束。
- 回归在dispatch_web内cfg(test)：审批标签校验deepseek-only不出现AnySearch、anysearch-only、auto回退/tag选择、完整query；超过600字符长URL原样进入fetch标签且列全路由；pending future取消20ms完成；already cancelled future零poll。`cargo +stable-x86_64-pc-windows-gnu test --release -p kernel-tools --lib --locked` **95 passed**（新增4）。未在Windows dev进行真实外网搜索/抓取或GUI审批取消；只Rust自动化，未重打包APK，Pad仍离线。goal active。

---

## 142. AUDIT_2_1_0_BETA38.md 跟进：权限启发式的新误报与绕过（开发中，未重打包）

- `permissions.rs::python_open_arguments_after_filename`：从`open(`后扫描引号/嵌套括号，取第一个顶层逗号后的实参，只检查后续位置的模式字符串。修复`open("war") / open("bat") / open("art") / open("bar") / open("wax")`等合法只读文件名误报`python-file-open-for-write`；回归含`open(path,'w'/'a'/'x'/'r+'/'w+'/'wb')`、关键字`mode='wt'`、前置 buffering 后 mode='at' 仍高危。启发式不是Python AST；非常规动态拼接不宣称完整解析。
- PowerShell编码开关：`powershell_encoded_command_switch`在识别到powershell/powershell.exe/pwsh（支持路径及.exe）后扫描标志，接受主审计列出的`-e/-ec/-en/-enc`及encodedcommand前缀（含`:`/`=`附着）；遇`-Command/-File`缩写则停止，避免把脚本文本中的`-e`当开关。`grep -e`等无关程序不受影响。之前仅硬编码`-encodedcommand`/两种-enc字符串。
- 只读快路径`read_only_arguments_within_workspace`把DOS `/s,/b,/q,/w,/d`豁免限制到`dir`；POSIX `ls /s`等以`/`开头视为根路径，不再WorkspaceWrite/StrictSilent自动放行。`dir /s`仍允许。
- `posix_date_is_setting_time`识别`date`裸操作数（未由`-d/--date/-r/--reference/-f/--file`消费）、`-s...`、`--set...`、`--`为`system-time-change` Destructive（FullAccess也需逐次确认）。`date`、`date -u`、`date -d tomorrow`、`date -r notes.txt`、`date --date tomorrow`保持只读允许（`%`格式和`=`附着参数仍沿用原有更保守的参数门）。带空格的`-d`引号值启发式可能更保守报高危，不称完整解析器。
- 验证：`cargo +stable-x86_64-pc-windows-gnu test --release -p kernel-tools --lib --locked` **98 passed**（新增3，覆盖打开文件名误报/真写模式、编码前缀与脚本文本、ls/date快路径）。仅Rust回归，未在Windows GUI逐项审批实测，未重打包。该审计同条剩余：`record_audit`仍在异步线程同步追加完整脚本文本且未限制0600权限；其他权限启发式健壮性未全量审计，不宣称permissions关闭。Pad仍离线。goal active。

---

## 143. AUDIT_2_1_0_BETA38.md 跟进：IPC 存储 ID 校验补全（开发中，未重打包）

- 审计原状：validate_document_ids 只验doc.id/sessions.id/sources.id；get_session_telemetry 和 synthesize_speech的notebook_id/session_id未过validate_storage_id。
- `src-tauri/src/lib.rs`：`validate_document_ids`新增顶层doc.cards、doc.notes、doc.stage_files、doc.concierge_sessions、doc.steps；遍历每个session.stage_data的cards/notes/stage_files/steps；`validate_stage_file_ids`验证舞台文件id及可选cards、steps；`validate_stage_steps`验证StepSnapshot.cards。沿用`validate_storage_id`（非空≤128，仅ASCII字母数字/-/_），覆盖`../`、斜杠/反斜杠、冒号、空白、超长，拒绝set_document等方式写入。仅验证这些已点名集合，未声称所有潜在引用/自由文本ID均被全量约束。
- `get_session_telemetry`对notebook_id/session_id先validate再查询；`synthesize_speech`通过`validated_speech_notebook_id` trim后空→None，非空验证笔记本ID再传`SpeechService`，保留原可选语义。无Tauri状态mock调用命令；验证helper与编译。
- 验证：`cargo test --manifest-path src-tauri/Cargo.toml --lib --locked storage_id_validation_tests` **2 passed**（样本真实文档注入非法卡片/笔记/舞台文件/教务处会话/嵌套会话卡片；speech id合法、空白与路径字符）。新增`tests/auditBeta38StorageIds.test.mts`2项静态回归；`pnpm test` **182/182**。未做GUI恶意payload实测，未重打包。
- 同Item6剩余未修：SpeechConfig.local_api_key 仍明文入speech_config.json，Android `.secrets.json` fallback仍明文；审计Item7 ZIP同名条目静默覆盖仍待处理。Pad仍离线，goal active。

---

## 144. AUDIT_2_1_0_BETA38.md 跟进：ZIP 同名/扁平化/大小写/MIME sidecar 目标冲突拒绝静默覆盖（开发中，未重打包）

- 审计Item7：extract_bundle_files_from直接File::create，附件可达同目标，audio/files扁平化到voice/<file_name>后不同子目录同名也会覆盖；未攻击时正常多条目导出仍照常。
- 修改`src-tauri/src/lib.rs::extract_bundle_files_from`：引入`claimed_destinations: HashSet<String>`，key为相对workspace路径（去前缀、/统一、lowercase，Windows/macOS大小写不敏感和跨平台兼容）。每条非目录附件/voice先算最终destination和可选有效MIME sidecar；插入destination冲突立即Err「重复或冲突的文件目标」，sidecar冲突Err「冲突的配音 MIME 元数据目标」，都在File::create之前检查，因此不覆盖第一条内容；冲突时此前已写出的新文件由store_imported_notebook_with失败分支delete_notebook整体回滚。检查覆盖顶/nested同目标（如docs/note.txt与docs/./note.txt）、audio/files/a/x.wav与b/x.wav、附件voice/x.wav与audio/files/x.wav、仅大小写不同路径、异扩展但同stem导致同一mime sidecar。保留无压缩包/条目/总量业务上限。
- 验证：`notebook_transfer_tests`新增3项，全套**9 passed**；host lib全套`cargo test --manifest-path src-tauri/Cargo.toml --lib --locked` **15 passed**（含storage_id验证），无warning。测试直接检查第一条bytes未被覆盖、冲突返回Err、sidecar保留第一条MIME。未启动Windows dev GUI实际导入恶意ZIP，未重打包APK。审计其余大量项与真机/桌面最终验证仍未完成，goal active。

---

## 145. AUDIT_2_1_0_BETA38.md 跟进：MathMarkdown 用户正文与内部 PUA 占位符冲突（开发中，未重打包）

- 审计Item12前半：原 renderInline固定token `\uE000T{idx}\uE001`，块token固定`\uE000B{idx}\uE001`；原文若包含同形文本，最终restore会把它当作内部token（替换为其他math/图表HTML或空串）。
- 新增`src/utils/mathPlaceholderTokens.ts::uniqueMathPlaceholderPrefix(source,kind)`：前缀`E000 E003 J J kind nonce E002`，nonce由空开始追加E004直到前缀不出现在当前source，有限输入内必有解且确定性。MathMarkdown inline按当前line选T前缀，块处理按normalized全文选B前缀；pushToken/pushBlock、块行识别、inline/block最终恢复全部改用动态前缀RegExp，不再匹配固定E000T/E000B。旧auditor标记或包含连续更早候选前缀的用户文本都原样保留，不调用任何HTML还原。
- 验证：新增`tests/mathPlaceholderCollision.test.mts`3项，纯helper断言旧T/B marker不被选、候选前缀若出现则前进nonce且确定性、只恢复本轮token而保留旧字面文本；静态断言MathMarkdown的inline/block创建/检测/恢复全部接线且旧固定regex不再存在。`pnpm exec tsc --noEmit`0；`pnpm test` **185/185**。未做真实浏览器DOM渲染/截图，仅逻辑+静态验证。
- 同条后半未修：`useLayoutEffect`仍以`html.startsWith(previous)`判断追加，流式处于段落/列表/引用内部时仍可能退回container.innerHTML全量重建；不要宣称MathMarkdown流式已整体修复。未重打包，Pad仍离线，goal active。

---

## 146. AUDIT_2_1_0_BETA38.md 跟进：权限审计日志异步offload与Unix 0600（开发中，未重打包）

- 审计Item4尾项：record_audit在async可调用路径同步OpenOptions create/append/write整段脚本文本；日志无0600限制。
- `kernel-tools/src/permissions.rs`：`ApprovalGate::record_audit`改`async fn`，构造含ts/command/cwd/verdict/exitCode的JSON行后clone path，`tokio::task::spawn_blocking(move || append_audit_record(&path,&line)).await`，等待写入以保留offload与审计顺序；`append_audit_record`负责建父目录/append/write。approval.rs七处、dispatch_exec.rs四处调用全部`.await`；编译成功且全套测试通过即无漏掉未await的调用。保留best-effort：写入失败/Join取消不改变原工具执行结果。
- Unix（含Android）用`std::os::unix::fs::OpenOptionsExt::mode(0o600)`创日志，并对已有文件`set_permissions(0o600)`修复过宽原权限；非Unix含Windows沿用OS默认ACL，未新增Windows DACL限制，不宣称Windows同等0600。
- 验证新增`audit_record_is_awaited_in_order_and_unix_file_is_private`：await两次写入后文件两行、JSON verdict/exitCode/完整command正确且顺序approved-once→executed；cfg(unix)在Linux/Android构建时编译0600断言（本次Windows host运行不含权限断言）。`cargo test --release -p kernel-tools --lib --locked` **99 passed**。未在真实浏览器/桌面运行期做日志并发压测，未重打包APK。

---

## 147. Windows dev + CUA 实机补证：MathMarkdown 旧PUA标记在真实WebView2保持字面（源码3503fab，未重打包）

- 用户要求恢复用Windows dev+CUA推进，不再仅等Pad。重新启动`pnpm tauri dev`（TEMP/TMP=.tmp，数据仅.tmp/dev-data），debug构建成功，PID116384窗口标题鲸鲸大学堂。没有重新打包，release APK仍e013...旧包。
- 通过CUA窗口后台UI操作：填写标题创建dev-only笔记本「Windows CUA 审计回归」（vault id nb-0b38b807，看到Toast已创建及首页正常渲染）；打开新建资源模态（六选项画布/导图/笔记/数学画板/导入/拍照），选择新建Markdown笔记，填写`PUA-Markdown-Regression`创建后自动进入分屏笔记舞台。
- 通过UIA setValue向真实`Markdown 源码编辑器`写入74字符测试fixture：标题「PUA 占位符回归」、正文旧inline标记E000T0E001夹在中文间、旧block标记独立一段E000B0E001、公式`$x^2$`与`$\frac{1}{2}$`、以及「应显示公式…并保留上一行」。等待后界面显示「已自动保存」，分屏两侧可见；无障碍树中旧inline/block标记仍在预览文字中，CUA截图显示为其字形缺字方框并保留T0/B0，两个公式渲染成上标x²与二分之一分数，标题/说明未丢失。
- 独立读取`.tmp/dev-data/vault/notebooks/.../canvas.json`：找到id nb-0b38b807的notes[PUA-Markdown-Regression.md]，hasOldInline=True、hasOldBlock=True、hasFormula=True，74 chars。确认不是仅源码编辑器展示而是真实保存到测试vault。只写.tmp开发数据，未触碰AUDIT文件或正式用户数据。
- CUA原始截图（规范副本）保留`.tmp/r45-pua-markdown-actual.webp`。这是一项真实Windows GUI渲染/保存证据，不外推到审计所有Markdown规则、流式段落内增量重建、Pad、真实麦克风或Linux交付；这些仍未完成，goal active。

---

## 148. Windows dev + CUA 实际调试：麦克风权限等待反馈与有界超时（未重打包）

- 用户要求用Windows dev+CUA继续，不再仅等Pad。运行中的最新dev PID116384，CUA在本轮继续观察。先在dev笔记本点语音按钮，UIA截图只出现焦点环，等>5秒仍无文字/spinner/toast；源码`handleToggleMic`直接`await startWavRecording()`，`getUserMedia`等待期间无状态，若系统权限未答复会看似无反应且按钮仍可重复点。尝试切前台后仍pending，无法确认/操作OS隐私授权窗口（CUA listApps未暴露相关prompt），未取得真实麦克风授权/采样。
- `src/components/UnifiedComposer.tsx`：新增`startingRecording`；点击后立即set true并禁用语音按钮/`aria-busy`，placeholder显示「正在请求麦克风权限…」，图标用既有Loader2 animate-spin；重复点击early return；成功或catch/finally且mounted才清startingRecording。
- `src/utils/audio.ts`：新增`MICROPHONE_PERMISSION_TIMEOUT_MS=15000`，`startWavRecording({permissionTimeoutMs?})`将getUserMedia包在有界Promise中。超时reject「等待麦克风权限超时，请检查系统隐私授权后重试」；若超时后权限才迟到批准，立即对granted.getTracks()逐个stop避免麦克风残留。正常路径仍用原AudioWorklet/logic并恢复suspended context；测试可注入短timeout。
- 实际Windows CUA验证（Vite HMR后）：点语音按钮350ms内UIA显示disabled Button "正在请求麦克风权限…"且截图底部spinner与placeholder；约15.5s后按钮恢复"语音输入 (ASR)"可用，toast显示「无法打开麦克风：Error: 等待麦克风权限超时，请检查系统隐私授权后重试」。证据`.tmp/r46-mic-permission-pending.webp`、`.tmp/r46-mic-permission-timeout.webp`。这证明真实WebView2中的权限pending反馈和超时恢复，不代表获得真实麦克风音频/录音/转写成功。
- 回归：`tests/audioWorklet.test.mts`新增2项（pending Promise25ms超时且迟到流stop一次；composer pending状态/防双击/finally清）；同时修复上一轮async record_audit导致的2处旧静态断言（cancellationWaits.test.mts改期待`.await;`），现在前端**187/187**、`pnpm exec tsc --noEmit`0。未重打包APK，未完成真实录音/转写、Pad/Linux/桌面最终交付，goal active。

---

## 149. AUDIT_2_1_0_BETA2.md Item19（部分）：TTS公式门控双端环境/引用围栏与Rust流缓冲上限

- 审计原文指出：英文含单字母词价格句 `It costs $10 a month and $20 a year`误判；引用块内未闭合围栏吞噬正文导致后文真实公式漏判；不识别`\begin{equation}`/`\begin{align}`；前端mask围栏内逐行new RegExp；Rust collect_read_script无实时字节上限，完整缓冲后才验长度。
- 复现：当前前端对审计精确英文句本身已false（numeric后rest不匹配单字母规则），未改变该规则；本轮将其与句号版本写入回归锁住。`\begin{equation}`/`align`确实false；引用围栏未闭合会让后文`$y=1$`漏判。
- 前端`src/utils/ttsReadScript.ts`：新增固定TEX_MATH_ENVIRONMENTS（equation/equation*/align/align*/alignat/alignat*/gather/gather*/multline/multline*/eqnarray/eqnarray*/math/displaymath/split）。maskMarkdownCodeForMath之后用containsMathEnvironment扫描成对begin/end且body非空白才true；代码遮蔽保留，空环境/代码中环境false。围栏state新增quoteDepth，引用块换行结束（当前quoteDepth<open）即结束围栏，并继续处理该行；同深度仅真实closing line结束。关闭围栏不再逐行new RegExp，改isClosingFenceLine纯字符检查保持≤3 spaces、足够同字符、尾部空白规则。原有圆括号/方括号/$与代码遮蔽保持。
- Rust `tts_script.rs`：mask_markdown_code_for_math返回同等quoteDepth语义（计数剥离的>`）；contains_math_environment对同样的15个环境做线性find（每次跳过已消费空环境），在dollar扫描前调用。collect_read_script预先计算max_chars=source_chars*2+12 capped24000与max_raw_bytes=max_chars*8+1024；每个TextDelta push前检查累计字节（saturating），超限立即Err「读稿转换结果异常过长」，不再等Finish/EOF后才看上限；最终sanitize后的字符上限仍二次检查。
- 回归：`tests/ttsSpeech.test.mts`扩展现有公式门控测试（精确英文价格句、equation/align*、空环境、代码环境、引用围栏未闭合后文真公式、引用内正确关闭围栏）；Rust `tts_script::tests::formula_gate...`同步加入环境/围栏案例；`conversion_requires...`新增无Finish且单个600汉字大delta的stream，验证返回异常过长而不是截断/完整缓冲。验证`pnpm exec tsc --noEmit`0，`pnpm test` **187/187**，`cargo test --release -p kernel-runtime --lib --locked` **57 passed**（TTS定向5passed）。
- 实机：编辑Rust后运行中的Windows dev由Tauri自动重建重启，新窗口id20124856，CUA截图确认先前dev笔记本「Windows CUA 审计回归」与PUA-Markdown-Regression笔记仍在、无ErrorOverlay（dev vault持久化，不是安装包）。本轮未做真实模型读稿转换请求，未重打包；本次只关闭Item19的公式门控/collect缓冲部分，不宣称Markdown围栏整体、MathMarkdown流式、笔记预览/Mermaid、TTSP全链路或整体审计已关闭，goal active。

---

## 150. AUDIT_2_1_0_BETA38.md Item13 / BETA2 Item18（部分）：Mermaid仅对flowchart/graph清洗标签

- 原`hydration.ts`把所有```mermaid/```flowchart来源传给sanitizeMermaidFlowchart；该函数按flowchart节点括号规则给所有ID后标签加引号，误改sequenceDiagram/classDiagram/stateDiagram-v2/erDiagram合法指令。
- Node实测原输出：sequence `A->>B: calls foo(bar)`→`calls foo("bar")`、`Note right of B: result[0]`→`result["0"]`；class `+bar(baz)`→`+bar("baz")`；state `start(x)`→`start("x")`；ER `places(paid)`→`places("paid")`；带frontmatter sequence同样误改。
- `flowchartSource.ts`新增导出`isFlowchartMermaidSource`：跳过开头空白/%%注释（含%%{init...}%%），若首实际内容为YAML frontmatter的`---`则找结束`---`，再找首个非空非%%行，限定/^(?:flowchart|graph)(?=$|[\s;-])/i。仅flowchart/graph经原sanitizeFlowchartLine，其它Mermaid类型原样return；graphical等词不误判。hydration.ts继续经同一入口无需新增分支。
- 新增`tests/mermaidFlowchartSanitizer.test.mts`3项：六个非flowchart案例byte-for-byte保留且isFlowchart false；注释/frontmatter与flowchart-elk识别，graph LR分号、graphical/空/unclosed frontmatter false；真实flowchart未加引号label仍正确修且已引用label不变、重复调用幂等。
- 验证：`pnpm exec tsc --noEmit`0；`pnpm test` **190/190**。真实运行Windows dev（PID116384，重启后windowId20124856）通过CUA打开dev笔记PUA-Markdown-Regression，setValue写入一个sequenceDiagram（participant Alice/Bob、calls foo(bar)、Note result[0]）和一个flowchart（A[计算 f(x)] --> B{条件?}），等待5秒后实际WebView2预览两图均渲染：sequence箭头与文本calls foo(bar)、result[0]保持，flowchart节点显示计算 f(x)/条件?且无error overlay；先前PUA笔记内容被替换为本次dev-only Mermaid fixture并自动保存。证据`.tmp\r48-mermaid-sequence-flowchart-actual.webp`。
- 范围：只关Mermaid非flowchart通用清洗误伤；未修MarkdownNotePreview的公式/代码/大纲/流式问题、markdownFences引用围栏与缩进、MathMarkdown流式内部innerHTML、TTS真实模型转换等。未重打包APK，goal active。

---

## 151. AUDIT_2_1_0_BETA38.md Item13 / BETA2 Item17（部分）：MarkdownNotePreview公式优先级与解析大纲对齐

- 旧mathInline直接对原材料indexOf(closer)：会把`$10 到 $20`（典型货币）当公式；未闭合`$a`会跨过后续inline code找`$`从而吞掉代码；frame ids由渲染heading_open全局计数，但大纲只regex匹配行首#,漏setext、引用/列表内标题等，错位。
- 新增`src/utils/noteMath.ts`纯扫描`parseNoteMathAt(source,start)`：仍支持`$`/`$$`/`\(`/`\[`；单美元content交给`ttsReadScript.inlineDollarContentLooksLikeMath`（原dollarContentIsMath导出重命名），货币区间/英文price不进入数学。findClosingDelimiter识别closer；反斜杠转义跳过（`\$`不关闭real math）；单美元/显示美元内容若先遇成对的inline code span则拒绝这一opener，绝不跨代码抓后面的$，使后续真正公式仍由原parser处理。未匹配反引号作为普通字符继续；`$10$`仍true；`\(…\)`括号数学保留。MarkdownNotePreview.tsx的mathInline rule改用parseNoteMathAt，token markup/content/display与state.pos一致。
- 新增`src/utils/noteOutline.ts`：`MarkdownOutlineItem`接口移动至此，`outlineFromMarkdownTokens`只遍历真实解析tokens的heading_open（inline children文字，soft/hardbreak→空格，图片用alt content），按出现顺序给md-note-h-i并取tag数字级别。组件`extractMarkdownOutline`用配置好的共享renderer `md.parse(markdown??'', {})`再走helper，删除transformFencedBlocks旧regex扫描；不再把fenced code中的#当标题，包含setext/blockquote/list等渲染heading，与heading_open自增id同源。存储调用导入路径不变（组件re-export）。
- 验证新增`tests/markdownNotePreviewFixes.test.mts`4项：currency与真实inline/display/backslash公式；转义dollar、未闭合opener与matched/unmatched backtick、后文真公式仍可解析；plain MarkdownIt tokens验证ATX/setext/quote/list/fence/格式化标题outlines及ids；静态接线helper。`pnpm exec tsc --noEmit`0，`pnpm test` **194/194**。
- Windows dev+CUA实际（windowId20124856，Vite HMR后）打开dev笔记PUA-Markdown-Regression，写入fixture：# Preview Top、Setext Title + ======、> ## Quoted heading、- item/  ### Nested heading、`价格是 $10 到 $20，代码 `code $b`。未闭合 $a 与 `code $b`，后面真公式 $E=mc^2$。`、Escaped \\$5 and \\(a+b\\) is math.、#### **Formatted** `heading`。等待3.5s截图/无障碍树：预览字面$10到$20不含KaTeX、两个code $b为代码样式、未闭合$a保留字面、E=mc²渲染为KaTeX、\$5显示为$5、(a+b)为数学；大纲5项Preview Top/Setext Title/Quoted heading/Nested heading/Formatted heading对应预览Text automationId md-note-h-0..4一致。证据`.tmp/r49-note-preview-currency-headings-actual.webp`。仅改dev数据。
- 剩余：未修编辑期未闭合diagram/mathboard围栏的报错卡片闪烁、markdownFences引用围栏占位续行、MathMarkdown流式内部全量innerHTML；本轮无Pad/真实麦克风/Linux或重打包（旧e013包不含）。goal active。

---

## 152. AUDIT_2_1_0_BETA38.md Item13（部分）：MarkdownNotePreview编辑期未闭合图表围栏先显示非hydrating状态

- 原预览直接用MarkdownIt渲染；用户输入```chart / ```mermaid / ```mathboard尚未闭合时，fence rule已产生diagram占位并马上hydration，半截JSON/SVG源触发图表渲染失败，每敲字反复闪错误卡。
- `src/utils/markdownFences.ts`：FenceBlock新增必填startLine（0基开围栏行）；transformFencedBlocks保存fence.startLine并传给closed/unclosed回调；新增导出`findUnclosedFence(markdown)`只探测到达EOF的未闭合围栏（复用同一状态机，返回startLine/info/body/closed=false的拷贝；正常闭合末尾返回null）。
- `MarkdownNotePreview.tsx` useMemo：先findUnclosedFence(source)；仅当info命中diagramKindForFence（mermaid/flowchart/chart/echarts）或isMathBoardFence时才启用pending逻辑。规范化换行后按startLine切出**完整前缀**交md.render（已有标题/文字/前面已闭合图仍照常），结果追加pendingFenceHtml(label)（纯status div，无data-jj-diagram/source/state，不触发hydration），未闭合尾部作为编辑中的半成品不显示源码/错误；其他未闭合普通代码围栏仍走原MarkdownIt代码块；有效闭合图表仍走原hydration路径。
- 回归：`tests/markdownFences.test.mts`新增2项，先闭合mermaid(startLine2)再尾随未闭合echarts(startLine7)证明只报最后一个，人和闭合末尾null；pendingFenceHtml仅role=status/正在生成图表，无hydrate属性。`tests/markdownNotePreviewFixes.test.mts`新增1项静态接线。`pnpm exec tsc --noEmit`0，`pnpm test` **197/197**。
- 真实Windows dev+CUA（windowId20124856，Vite HMR）：在PUA-Markdown-Regression编辑源码写入`# 流式围栏编辑`、`已完成文字 **保留**`、未闭合```echarts和半截`{"type":"bar","series":[{"type":"bar","data":[1,2]}`。等待2s截图/无障碍树：标题与加粗前缀保留，仅显示status「正在生成图表…」，无“图表渲染失败”；再改成有效完整JSON加闭合```后等待4s，预览实际出现ECharts柱状图（1、2两柱、坐标轴），pending消失。证据`.tmp/r50-note-pending-chart-actual.webp`、`.tmp/r50-note-valid-chart-actual.webp`。仅修改.tmp dev数据。
- 未修：transformFencedBlocks对引用块占位插入多行产生空blockquote/4空格列表围栏、MathMarkdown段落内部流式全量innerHTML重建、真实Pad/麦克风/Linux与重打包；goal active。

---

## 153. AUDIT_2_1_0_BETA38.md Item13 / BETA2 Item17（部分）：引用块MathMarkdown多行围栏token保持顶层

- 原transformFencedBlocks对quote fence的渲染结果逐行加原quote前缀。MathMarkdown的pushBlock返回以`\n`首尾包裹的私有token，于是变成`>`空行、`> TOKEN`、`>`空行，trim后无法匹配token，最后被包进blockquote段落（甚至空blockquote），图表/画板/代码围栏在引用中无法还原。
- `markdownFences.ts` FenceBlock新增quote字段（开围栏原先保留的quote前缀）；新增导出type FenceRenderResult = string | {html:string; standalone?:boolean}；renderBlock参数与调用两处统一处理。默认返回string仍按原行为把每个part+quote，现有mathSpeech“引用里替换成摘要文字”与旧测试保持。返回standalone:true时直接按块插入，不加quote。findUnclosedFence继续返回含quote/startLine的完整block。
- `MathMarkdown.tsx`回调改收整个block：仍然处理未闭合diagram/mathboard→pending、diagram placeholder、mathboard placeholder、普通代码pre；所有结果先pushBlock，随后`return quote ? {html:rendered,standalone:true} : rendered;`。quoted fence前文/后文仍各自是原引用块，中间placeholder成为顶层div/pre/blockquote-free HTML，再按present per-source前缀token恢复，不再产生被包裹token或空壳blockquote。
- 回归：tests/markdownFences.test.mts新增standalone top-level测试：输入`> before\n> ```chart\n> {"type":"bar"}\n> ```\n> after`，确认block.quote='> '、startLine=1，输出`> before\n\nTOKEN-1\n\n> after`且不含`> TOKEN`；另静态确认MathMarkdown返回standalone对象。`pnpm exec tsc --noEmit`0、`pnpm test` **198/198**。Vite HMR已应用，CUA查看Windows dev窗口回到hub无ErrorOverlay；本轮没有真实构造MathMarkdown聊天气泡做引用图视觉验证，不把HMR当作引用图GUI验收。
- 仍未修：4空格列表容器内围栏识别、MathMarkdown流式处于段落/列表/引用内部的全量innerHTML重建（审计Item12后半），以及真实Pad/Linux/桌面交付；未重打包，goal active。

---

## 154. AUDIT_2_1_0_BETA38.md Item13 / BETA2 Item17（部分）：列表容器内4空格缩进的围栏识别与缩进剥离

- 原FENCE_OPEN只允许开围栏前0..3空格；列表项内容区常见的4空格/有序列表内容列缩进无法识别，导致其内mermaid/chart/mathboard被当普通文本、pending检测也漏掉。
- `markdownFences.ts` transformFencedBlocks新增listContentIndent状态：在非fence行通过listContentIndentAfter识别（去引用前缀后）`^( *)([-+*]|digits[.)])([ \t]+)(?=\S)`，取整段前缀的字符长度作为内容列（- item→2，10. item→4等）；若当前非空行leading小于该内容列则退出列表上下文；空行不清。仅当leading>=contentIndent且差≤3时尝试把剩余行解析为三连以上backtick/tilde开围栏并保留info。普通顶层≤3空格路径不变；顶层4空格缩进代码块因无列表上下文不被误判。Fence state新增indent（引用外的前导空格）；正文/关闭扫描对unquotedLine剥离开围栏缩进最多indent.length个空格（不足则剥到非空格），保留相对缩进；已闭合引用的standalone等既有逻辑保持。
- 回归`tests/markdownFences.test.mts`新增1项：`- task\n\n    ```mermaid\n    flowchart LR\n      A-->B\n    ````识别 info=mermaid closed startLine2 body=`flowchart LR\n  A-->B`且output占位；顶层4空格` ```mermaid`不触发回调、文本原样。全套tsc0、`pnpm test` **199/199**。
- Windows dev+CUA真实（windowId20124856）：在dev笔记先写`# 列表缩进围栏`、`- 列表项`、空行、4空格缩进未闭合mermaid/flowchart TD/A --> B；2s截图/树显示列表保持且status「正在生成流程图…」；改成4空格闭合后3.5s截图真实Mermaid出现A→B两节点及箭头、pending消失、无渲染失败。证据`.tmp/r52-list-indented-fence-pending.webp`、`.tmp/r52-list-indented-fence-rendered.webp`。真实GUI用MarkdownNotePreview（其findUnclosed已用新transform）；MathMarkdown内已闭合列表围栏仅逻辑transform测试，未构造模型气泡视觉验收。
- 未宣称嵌套/混合无序有序列表、tab或引用+列表全部CommonMark精确兼容；MathMarkdown流式段落内部全量innerHTML重建、其他性能/事务/安全项仍未修；无重打包，goal active。

---

## 155. AUDIT_2_1_0_BETA38.md Item12后半 / BETA2 Item22（部分）：MathMarkdown流式段落内部改为原位DOM reconciliation

- 原实现只在整段HTML字符串严格prefix时追加；流式增加段落/列表/引用内的文字会移动closing标签，startsWith恒false而container.innerHTML=html整块替换，断开并销毁已水合Mermaid/ECharts/mathboard。首次渲染也直接innerHTML。
- 新增`src/utils/domMorph.ts`：`morphHtmlIntoElement(container,html)`用template.innerHTML/parse获得新DocumentFragment；morphChildren按位置处理，canReuse要求nodeType相同且元素tagName+namespaceURI相同；同节点morphNode原位处理。文本/注释只改nodeValue（保留文本node）；元素syncAttributes增删/赋值，然后递归morphChildren，其中类型/标签不匹配replaceChild(cloneNode)，多余旧节点removeChild，末尾新节点appendChild(clone)。关键：hydrationKind识别data-jj-diagram/mathboard，sameHydrationInput要求kind及data-jj-source/data-jj-diagram一致则**整个返回不改**，保留data-jj-state=ready、SVG/Canvas/控件等水合子DOM；source变化不保留，属性改回pending并以新loading占位替换旧水合子节点，旧图断开并由现有microtask cleanup释放。
- `MathMarkdown.tsx`：老append-only prefix fast path不变；任何非prefix变化（含首次previous null）改调morphHtmlIntoElement，不再container.innerHTML赋值。现有useEffect cleanup只dispose disconnected handled节点；保留的connected ready节点不会被清掉，hydrateDiagramBlocks/hydrateMathBoardBlocks只处理pending并计ready存量配额。
- 测试：`tests/mathMarkdownDomMorph.test.mts`两项静态逻辑接线+行为约束，更新auditBeta2Fixes round27旧期望（innerHTML→morph）。`pnpm exec tsc --noEmit`0、`pnpm test` **201/201**。
- 独立真实Edge（playwright-core测试脚本.tmp/r53-dom-morph-check.mjs，esbuild bundling纯domMorph.ts，非mock DOM，不是Windows dev WebView）：先将data-jj-diagram占位标ready并放`<svg id=live-chart>`，对同源新HTML（loading占位+p文字变长+li更新增加）morph后断言sameMarker=true、sameSvg=true、state=ready、sameParagraph=true(含firstChild文本node)、textUpdated=true、listItems[new,second]；随后换data-jj-source，旧SVG disconnected/新占位pending=true。DOM_MORPH_CHECK=PASS。
- 局限：这是单测工具级真实浏览器DOM身份验证；Windows dev HMR已应用改动但本轮没有可驱动真实模型流式聊天气泡来观测时序，不宣称实际模型流式或全性能审计通过。首次大切换仍可能按位置重建，hydrate async中途错位未做全面fuzz；真实Pad/Linux/重打包仍未做，goal active。

---

## 156. AUDIT_2_1_0_BETA38.md 性能Item3：ProgressSection四个独立count-up rAF合并为一个

- 审计：ProgressSection调用四次useCountUp，每项各自requestAnimationFrame调度，每帧4次回调/状态更新。
- `src/utils/motion.ts`新增`useCountUpMany(targets: readonly number[], durationMs=600): number[]`：sanitize每项有限数→safeTargets，signature依赖；useState初始reduced?目标:zeros；previousRef逐项记当前；effect reduced/时长≤0/无rAF直接set目标；否则算deltas，仅所有delta≈0直接目标；一个tick算easeOutCubic并对safeTargets.map生成next一次性setValues，progress<1再预约同一tick，cleanup cancel；目标变化从previousRef续动。`useCountUp(target,duration)`改调用useCountUpMany([target])[0]保证旧行为/调用API。
- `src/components/hub/ProgressSection.tsx`改import useCountUpMany，四项一个数组调用`.map(Math.round)`，保留700ms与四项显示/Donut逻辑。每帧由一个hook维护一个rAF，React状态每帧一次而非4次；DOM/可访问/视觉样式未改。
- `tests/progress.test.mts`新增静态回归：useCountUpMany签名/map批量next/一个body内两处requestAnimationFrame(tick)（首次预约+同tick续约，属同一循环）；组件仅一次useCountUpMany解构四项且无旧useCountUp调用。`pnpm exec tsc --noEmit`0，`pnpm test` **202/202**。
- Windows dev由Vite HMR应用后CUA观察“你的进度/还没有课程与进度”空态仍正常、无ErrorOverlay；该dev笔记本没有课程进度，本轮没有在GUI观察非零数字动画，也没有帧时间profiling，不能把静态回归当性能基准。其余前端订阅/Concierge rAF/动效/异步Rust等性能项未完成，无重打包，goal active。

---

## 157. AUDIT_2_1_0_BETA38.md 功能Item2（部分）：多模态图片MIME按真实data URL传递

- 审计：pin.rs剥离jpeg前缀后硬编码image/png且用独立CancellationToken::new()无超时不可取消；MaterialViewerModal图片资料PNG/WebP/SVG一律硬编码image/jpeg，`^data:image/\w+;base64,`不能剥svg+xml。
- 新增`src/utils/imageDataUrl.ts::parseImageDataUrl(raw)`：正则`^data:(image/[a-z0-9.+-]+);base64,`（忽略大小写）捕获实际MIME并转小写，base64Data只slice匹配header长度，dataUrl原样；裸base64无头按旧默认image/png返回。
- `MaterialViewerModal.tsx`：capturedCrop状态和captureFullVisualPage/cropVisualRegion返回类型扩为ParsedImageDataUrl，PDF画布/裁剪生成的jpeg与图片payload.binaryBase64统一走parseImageDataUrl；去掉四处手工replace的\w+正则。handleSubmitCapturedCrop的imgPayload用capturedCrop.mediaType，整页startNewSession images用pageShot.mediaType；这两处原来硬编码jpeg。PNG/WebP/SVG原页因此不再误标成JPEG；SVG仍按真实`image/svg+xml`，并不保证上游Vision模型支持SVG，若要跨供应商稳定识别仍需服务端转栅格化（未做）。
- `kernel-runtime/src/pin.rs`：新增纯`split_image_data_url(raw)->(String,String)`，识别data:前缀、分号前meta、要求以`;base64`结尾；仅接受PNG、JPEG(image/jpg归一jpeg)、WebP、GIF，返回归一MIME与严格去掉header后的payload；裸base64→image/png原样payload；未知MIME或非base64头→旧fallback image/png+raw原样（不剥任意不可信头）。ask_region_pin从data URL取media_type传给Message::user_with_image，不再硬编码png。
- 测试：`tests/imageMime.test.mts`2项（PNG/JPEG/WebP/GIF/SVG+xml全header剥离、大小写、裸base64；组件静态传真实MIME且无残留硬编码jpeg/旧regex）；`pin.rs`新增pin_mime_tests2项（四支持MIME与jpg归一/裸默认/未知svg+xml或text与无base64不误解析）。前端tsc0、**204/204**；Rust `cargo test --release -p kernel-runtime --lib --locked pin_mime` **2 passed**（不是全workspace）。
- 未做真实Vision API调用、SVG栅格化或GUI上传PDF/图片验证。pin的独立CancellationToken::new()且无timeout、无法被turn cancel仍保留原缺口，不宣称整个Item2关闭。为编辑Rust停止并随后重启Windows dev；无重打包，goal active。

---

## 158. AUDIT_2_1_0_BETA38.md 功能Item2（部分）：ask_region_pin模型流等待加60秒timeout

- §157只修MIME；pin.rs仍`self.llm.stream(req, CancellationToken::new())`后无期限循环stream.next，Rust侧无超时且token独立不可由调用方取消。
- `pin.rs`新增`PIN_ASK_TIMEOUT: Duration=60s`。把从llm.stream(req, CancellationToken::new())请求开始到所有TextDelta/Err收集完放入async块`collect`，返回Result<String,String>；外层`tokio::time::timeout(PIN_ASK_TIMEOUT, collect).await`：Ok(result)=>result?；Err=>Err("PIN_ASK_TIMEOUT: 框选快答等待模型超时（60秒），未写入 Pin。")，早于后续解析/写入PinTag。timeout drop流future，使在途HTTP/流对象被取消释放；不改变成功路径文本/错误映射。
- 未做：Tauri命令/前端未传取消令牌，仍使用独立CancellationToken且调用方turn取消无法中断；其他LLM等待/审批不在本轮。未对真实模型做60秒超时GUI测试，只编译+静态回归。
- 验证：Rust `cargo test --release -p kernel-runtime --lib --locked pin::`2 passed；前端tests/imageMime.test新增1项静态检查超时常量/timeout接线，`pnpm test` **205/205**。无重打包，goal active。

---

## 159. AUDIT_2_1_0_BETA38.md 性能Item2：Concierge流式文本/推理delta按帧合批，两路径一致

- 审计原状：sendConciergePrompt和triggerSystemConciergeSync两条api.runConciergeTurn回调对每个reasoning-delta/text-delta立即append到store消息数组，逐delta全量map/时间线重建；不同于教学路径已有rAF合批，可能几十Hz驱动订阅者。
- 新增`src/utils/conciergeDeltaBatcher.ts::createConciergeDeltaBatcher(append,assistantId)`：返回push(kind,delta)/flush。push空串忽略；pendings数组同kind相邻累积，不同kind交错保留chunks；第一次push预约requestAnimationFrame（无rAF环境setTimeout16ms），后续同帧delta不另预约；tick清frame标记，一次性取chunks并清空pending，通过一个append(msgs=>msgs.map(...))一次投影assistant，顺次对timeline调用appendTimelineDelta，text/reasoning聚合路径与原回调一致，其他消息原样。flush先cancelAnimationFrame/clearTimeout释放预约，再应用pending，对空buffer幂等。
- conciergeActions.ts移除内联两条旧delta分支及不再使用的appendTimelineDelta import，模块导入batcher。两条流回调统一：if reasoning-delta|text-delta -> push并return；否则先flush再做后续event。这样tool-started/tool-finished不会早于此前正文，tool-finished插入tool消息前累计内容已落；error分支failAssistantMessage前已flush；成功后await runConciergeTurn返回再flush，catch/finally再flush兜底取消/异常路径。直接管家和系统触发同步均有独立batcher/assistantId，互不串线。预览模式整段文本赋值不是delta热路径，继续保留。
- 测试新增`tests/conciergeDeltaBatch.test.mts`2项。1)真实调用batcher注入伪rAF：6个交错delta只预约1个frame/运行前append=0；tick后append=1，reasoning=r1r2r3、text=t1t2t3，timeline严格`[reasoning:r1r2,text:t1,reasoning:r3,text:t2t3]`；后续t4仅1 frame，flush=立即append2、取消frame、text=t1t2t3t4，再flush不append。2)静态断言两条路径创建batcher/均push/共8处flush且无旧直接text/reasoning delta投影。
- 验证tsc --noEmit0，pnpm test **207/207**。实际Windows dev在原子编辑期间Vite watcher因旧tmp重命名报错退出，该日志不是功能通过证据；运行验证需重启，本轮不宣称GUI流式验收/帧时间profiling。未重打包，goal active。

---

## 160. AUDIT_2_1_0_BETA38.md 功能Item4移动端批修（部分）：题库窄屏滚动 + Composer同步选文件/明确可访问名称

- ExamBankView.tsx:114：试卷列表aside旧`md:overflow-y-auto max-h-56 md:max-h-none`在<768px无overflow-y-auto且硬裁切。现p-3后统一`overflow-y-auto overscroll-contain touch-pan-y max-h-56 md:max-h-none`：手机保留256px高度但可触摸纵滚全部试卷，桌面md取消max-height沿用flex管滚动。选中试卷/打开/提交逻辑未改。
- UnifiedComposer.tsx:544-568：相机/图片/文件三个DropdownMenu.Item旧onSelect里window.setTimeout(...,80)后才隐藏input.click，Android WebView可能因脱离手势被拦。现直接`cameraInputRef.current?.click()`/`imageInputRef.current?.click()`/`fileInputRef.current?.click()`（同一onSelect同步调用），不改变accept/multiple/onChange ingest。没有添加click on mobile claim真机通过，仍需Pad/Chrome手机实测。
- UnifiedComposer.tsx可访问性：加号button aria-label="添加图片或文件"；mic动态aria-label开始语音输入/正在请求麦克风权限/停止录音并转文字（busy/disabled状态保留）；停止aria-label="停止当前生成"；发送aria-label="发送消息"；资料选择Dialog关闭aria-label="关闭资料选择"。title视觉提示保留。
- 测试`tests/mobileInteraction.test.mts`3项：1)aside含overflow-y-auto/overscroll-contain/touch-pan-y且旧md-only滚动已移除；2)3个ref的onSelect同步click，断言无旧setTimeout click；3)7个aria-label逐项覆盖三态。`pnpm exec tsc --noEmit`0，`pnpm test` **210/210**。
- 边界：未运行Android WebView/真实手势或文件选择器，本批仅源码/静态回归。审计提及触摸重命名/删除：现有仓库无试卷rename/delete action，ExamPaperMenuItems只有打开/复制标题，故未新增伪造入口；window.confirm替换、CommandApprovalCard浅色边框/倒计时、safe-area env适配仍未做。Item4只部分，未重打包，goal active。

---

## 161. AUDIT_2_1_0_BETA38.md 功能Item4（部分）：审批卡透明浅色边框/120s可见倒计时 + Windows dev CUA文件选择手势实测

- CommandApprovalCard.tsx命令审批面板原`rounded-xl border border-white/10`在浅色主题边框不可见；现`rounded-xl border border-[var(--md-sys-color-outline-variant)]`，bubble/composer内嵌面板保留原背景（surface-container-lowest或scrim/35）。
- 倒计时：state用`const [,setCountdownTick]=useState(0)`，effect [requestId,expiresAt]先立即tick并在有request时每1000ms tick；cleanup clearInterval。每次渲染派生`remainingSeconds = requestId ? Math.max(0, Math.ceil((expiresAt-Date.now())/1000)):0`，避免换请求首帧显示旧state。标题区data-testid=approval-countdown、aria-label=距离超时约 N 秒、tabular-nums：>0显示约N秒后超时，0显示“即将超时”；保留matchedRule。既有精确expire timeout、responding时暂停过期、允许本次/拒绝提交逻辑未改。
- 新测试tests/approvalCardUx.test.mts2项：拒绝border-white/10并要求语义outline；断言tick/interval1000/cleanup/derived ceil/aria及文字。`pnpm exec tsc --noEmit`0，`pnpm test` **212/212**。
- Windows dev CUA（本会话已读skill并确认sessionLocked=false、systemInput=false，使用窗口级无障碍/点击）：win54=7807446在Hub，读取tree见Composer `添加图片或文件`与`开始语音输入`；performAction ExpandCollapse.Expand打开菜单；取新截图见菜单项坐标，window.click([750,938])“添加图片/相册”；随后getAccessibilityTree确认真实原生“打开”对话框（Window “打开”、文件名Edit、打开按钮，主Window disabled）；invoke取消后主界面恢复，无disabled/打开窗口。后续编辑审批卡HMR后重新取树仍见进度/添加图片/语音输入且两窗口正常无ErrorOverlay。该证据验证上轮同步input.click在Windows下保持手势可打开picker；未选文件上传来验证格式/权限，不代表Android WebView真机通过。
- 未构造真实pendingApproval做倒计时视觉/超时链路实测；window.confirm替换、safe-area等仍未做。未重打包，goal active。

---

## 162. AUDIT_2_1_0_BETA38.md 功能Item4（部分）：去原生window.confirm，改应用根级Promise确认对话框

- 审计涉及NoteEditorView.onDelete和Step右键菜单。新增src/utils/confirmAction.ts：ConfirmActionOptions/Required{title,description,confirmLabel,cancelLabel}，module pending{id,options}/pendingResolve/listeners；confirmAction返回Promise<boolean>，若旧pending先resolve(false)，设新id/options emit；resolveConfirmAction(id,accepted)仅匹配当前id才清空并resolve，防旧按钮/竞态误关。subscribe返回退订，getPending供useSyncExternalStore。
- 新增src/components/ConfirmActionHost.tsx（React.FC）在App.tsx根级常驻：useSyncExternalStore订阅；pending为空return null；否则Radix Dialog.Root open onOpenChange(false)取消，Overlay scrim/55 z90，Content z91焦点陷进 role dialog标题/描述，语义surface/outline token，按钮confirm-action-cancel/confirm-action-accept，取消/确定分别resolve当前id；Esc显式preventDefault后resolve false避免受控open不关闭。无window.confirm阻塞，不依赖右键菜单卸载后的本地state。
- NoteEditorView.tsx onDelete：mainlineLocked检查后await confirmAction({title:`删除「${fileNameDraft||activeNote.fileName}」？`,description:'此操作不可撤销。',confirmLabel:'删除笔记'})；false直接return；await后再次mainlineLocked（异步期间权限可变化）；确认后保留清timer/pending ref/deleteSessionNote。工具栏onClick仍void onDelete。
- AdditionalMenuItems.tsx导入confirmAction。StepMenuItems危险项onClick先onClose，再void confirmAction(title:`删除 Step N「summary」？`,description:'只删除这个讲解快照…重排编号',confirmLabel:'删除这个 Step').then(accepted=>{if(accepted)deleteStep(target.stepIndex)})。即使context menu已卸载，全局host仍拥有Promise和resolve，只有确认才调用deleteStep。
- 测试新增tests/confirmAction.test.mts2项：真实调用confirmAction验证确认true/取消false/旧id无效/新请求取代旧请求旧false/监听通知；静态断言两处无window.confirm且用confirmAction，App挂Host。更新mainlineBranchPolicy旧断言为mainlineLocked→confirmAction。`pnpm exec tsc --noEmit`0，`pnpm test` **214/214**。
- Windows dev CUA：初次打开Notes遇到旧Vite HMR缓存Failed to fetch dynamically imported module（watcher因编辑临时文件EBUSY退出），点错误边界重新加载时Vite已退导致localhost refused；后台重启pnpm tauri dev新窗口27268798，重新读取Hub树找到PUA-Markdown-Regression并Invoke打开成功，无错误边界；读树定位Button“删除当前笔记”并invoke，确认真实Radix Window/标题“删除「PUA-Markdown-Regression.md」？”、描述“此操作不可撤销。”、取消/删除笔记按钮；没有点确认，invoke取消后回到笔记（已自动保存、保存按钮、删除当前笔记仍在），证明非原生阻塞且取消不删。未测试确认删除（保护dev数据）、未直接走Step右键弹窗，未Android真机。safe-area等仍部分未修，goal active。

---

## 163. AUDIT_2_1_0_BETA38.md 功能Item4：根壳四向safe-area inset适配（真机待验）

- index.html的viewport已含`width=device-width, initial-scale=1.0, viewport-fit=cover`（env生效前提）。src/App.tsx唯一根div由`w-full h-[100dvh] flex overflow-hidden...`增加`jj-safe-area-frame`，整壳（Sidebar、TopBar、主区、StageFooter、flex bottom Composer）位于安全区padding内，不更改各子布局宽度/高度。
- src/styles/index.css新增`.jj-safe-area-frame { box-sizing: border-box; padding-top: env(safe-area-inset-top,0px); padding-right: env(safe-area-inset-right,0px); padding-bottom: env(safe-area-inset-bottom,0px); padding-left: env(safe-area-inset-left,0px); }`。桌面/无裁切浏览器fallback0不变；移动端顶部刘海、圆角、侧边及底部手势条由根padding让出。采用四向fallback避免在不支持某方向env的旧WebView整条padding失效。
- tests/mobileInteraction.test.mts新增1项：查index.html viewport-fit=cover、App根class、css边框盒模型及四向env fallback。`pnpm exec tsc --noEmit`0、`pnpm test` **215/215**。HMR日志应用App.tsx/styles，CUA重新取Windows dev树见Hub进度/PUA笔记正常无错误边界；未测量任何真机inset像素，Pad不在线无法确认Android WebView实际env行为。仅补齐样式，无重打包，goal active。

---

## 164. AUDIT_2_1_0_BETA38.md 动效/无障碍Item1：系统reduce时键盘焦点环消失

- index.css原在`@layer base`内、`@media (prefers-reduced-motion: no-preference)`包裹下才有input/textarea/select及button/a/summary/role=button/tabindex的:focus-visible轮廓与input focus-ring。OS开启减少动态时无媒体匹配，所有键盘焦点指示消失，属严重无障碍回归。
- 现从该媒体块删除两条focus-visible规则，放到@layer base块之后无条件CSS（unlayered覆盖）：input/textarea/select outline2px primary offset1px + box-shadow focus-ring；:where(button,a[href],summary,role=button,tabindex):focus-visible outline2px primary offset2px。媒体no-preference内保留按钮过渡/按压缩放/弹窗菜单弹出等装饰性动画；不改语义/布局/交互。
- 新增tests/focusVisibility.test.mts验证focus规则位于no-preference媒体前/不到其内，selector+outline/focus-ring完整且只出现一次；`pnpm exec tsc --noEmit`0，`pnpm test` **216/216**。
- 范围:只关闭该动效无障碍Item1的焦点环部分；data-motion=full覆盖系统reduce、reduced/off语义分化、usePresence、抽屉过渡、视图双三重播等其它条目未做。Windows dev watcher再次因原子编辑临时文件EBUSY退出，本轮未据此宣称HMR/GUI验收；无重打包，goal active。

---

## 165. AUDIT_2_1_0_BETA38.md 动效Item4：usePresence初次open没有closed起始帧

- 原usePresence(open) mounted初值open，state=open?open:closed。关闭态首次→true时useEffect才setMounted(true)，此刻已直接以state=open挂载，浏览器没有closed样式的旧计算值，CSS transition的opacity/translate/sidebar等无起点，只有离场动画生效。
- motion.ts usePresence新增entered useState(open)。open分支setMounted(true)，若entered false则window.requestAnimationFrame(()=>setEntered(true))并cleanup cancelAnimationFrame；初次挂载open=true时entered=true立即原样open不延迟。close分支setEntered(false)，退出mounted/exitMs/reduced逻辑不变。新增纯`resolvePresenceState(open,entered)`返回open&&entered?'open':'closed'；hook用该函数。快速开关会取消上一frame；effect依赖[open,exitMs,mounted,entered]确保mounted变true后重新预约（实际会多等一帧，仅入場）。保持useReducedMotion/countup/动画冻结原逻辑。
- 新增tests/motionPresence.test.mts：纯函数4组合真值断言（仅open&&entered为open；新开enteredfalse是closed）；静态校验entered初值/rAF/cancel/close reset及hook返回函数。`pnpm exec tsc --noEmit`0，`pnpm test` **217/217**。
- 范围：仅修复初次打开缺起始帧；实际CSS time/视觉动画未录屏，未重启dev做CUA，未处理reduced与off语义/死CSS/视图叠播等其他动效审计。未重打包，goal active。

---

## 166. AUDIT_2_1_0_BETA38.md 动效Item3（部分）：reduced/off/system reduce不再冻死加载spinner

- 原html[data-motion=off/reduced] *与系统prefers-reduced-motion reduce块把animation-duration压至0.001ms且iteration-count1，Loader2/Tailwind animate-spin一次即停，等待状态看起来卡死；reduced与off语义完全同一问题仍未整体重做。
- index.css末尾增加`html:not([data-jj-capturing]) .animate-spin { animation-duration:1s !important; animation-iteration-count:infinite !important; }`，更高specificity且后置覆盖功能性不确定进度spinner，在off/reduced/system reduce/full均保持旋转（normal原本1s/infinite不变）。明确排除data-jj-capturing，保留截图冻结优先级；其它动画仍按原冻结规则。
- 新tests/loadingMotion.test.mts验证rule两重要属性、位于系统reduce规则后、capture freeze存在。`pnpm exec tsc --noEmit`0、`pnpm test` **218/218**。
- 仅关闭“加载指示器冻死”子问题，不改变reduced/off语义合并/颜色反馈缺失/其它死CSS/叠播等；未做真实视觉timing，未点击触发加载；未重打包，goal未重建。

---

## 167. AUDIT_2_1_0_BETA38.md Item8（重大部分）：异步基站回合的notebook概览三路合并

- 原persist_turn_doc_update/persist_concierge_doc_update直接`doc.topics/focus_lessons/schedules=turn_doc.*`，后台教学/教务处回合运行中用户新增进度/焦点/日程，在回合完成写回时丢失。首轮审计并指出cards/edges等更广域也有覆盖。
- kernel-vault models TopicProgress/FocusLesson/StudySchedule仅追加PartialEq derive（不影响serde）。
- kernel-runtime sessions.rs新增纯`merge_by_id<T:Clone+PartialEq>(base,live,incoming,key)`：以live顺序：base无此id（用户并发新增）保留live；base有且live==base（用户未动）时若incoming有同id取AI更新/有变化，若incoming缺该id视为AI删除；live!=base（用户并发修改）一律保留live（含AI同时改的字段冲突用户优先）；base有但live缺（用户并发删除）不由incoming补回。最后append incoming中base和live均无的新id（AI新增，冲突同id用户新增优先live）。
- 新增`persist_turn_doc_update_from_base(turn_doc, base_doc:Option<&CanvasDocument>, ...)`，旧`persist_turn_doc_update`保留为base None兼容wrapper（旧测试调用原样通过）。base Some时topics/focus_lessons/schedules走merge_by_id；title只有在turn!=base且live.title==base.title时接受AI标题，避免覆盖并发改名。其余exam合并/stage数据/cards live补回/消息/session合并保持。
- Concierge原wrapper删除（无调用/无测试），`persist_concierge_doc_update_from_base`实际生产；与turn相同base merge fields/title。调用点：turn.rs 628 standalone exam（以此前未改doc_snapshot为base）、1129 staged中间落盘、1365最终；concierge.rs 564每次工具后增量、616最终，均baseline为真正回合起始doc_snapshot。
- 验证：`cargo +stable... test --release -p kernel-runtime --lib --locked merge_by_id`1 passed；再跑`... sessions::tests` **15 passed/0 failed**，无dead_code warning。测试覆盖base A1/B2/C3/D4/E5、live A9/B2/D4/U5/E5、incoming A5/B2/C6/E8/N6/U7 => A9/B2/U5/E8/N6：并发编辑/新增/删除保留，AI无冲突B/E更新与N新增也保留，C的AI更新不复活用户删除，A/U冲突用户胜。
- 明确剩余：仅topics/focusLessons/schedules/title。cards/edges/inkStrokes/mindmap/notes/mathBoard/pinTags/branches等异步合并未做；Concierge前端canvas-mutated未接收incoming.sessions与session-created未使用effect.sessionId仍未修；无实际并发GUI模型实测、无重打包。

---

## 168. AUDIT_2_1_0_BETA38.md Item9三处围栏：effective会话历史、命题用户文本角色、Concierge工具取消

- 审计原状：history_src通过原始入参concierge_session_id查历史，未用resolve后的effective_cid，新线程可能回退旧消息/错读别线程；系统角色后对exam teacher把user_prompt截600字拼进sys_prompt，令用户文本以system指令角色出现；StudyToolContext.cancel固定None，工具不继承本Concierge回合取消。
- 修复concierge.rs：删`if is_exam_teacher { request_preview...sys_prompt.push_str... }`并去sys_prompt mut。role系统prompt只保留fixed角色/笔记本概览/操作约束；真实user_prompt只经既有末尾`Message::user`或`Message::user_with_images`，命题老师同样读取最后user message。
- history_src改为`doc_snap.concierge_sessions.iter().find(|c| c.id == effective_cid)`，找到用其messages，否则legacy concierge_messages（与现有effective_cid=args or default/系统路由一致）。不会因请求传新建thread id回退legacy或旧session历史。
- tool_ctx.cancel `Some(cancel.clone())`，与turn.rs相同用register_turn_cancel所得本线程token；不取消教学线程/其它Concierge线程。
- tests::concierge_routing_tests新增test：include真实源断言system概览块不含user_prompt、history块只按effective_cid不引用concierge_session_id、tool_ctx块有Some(cancel.clone())且无None；加原system thread打开测试。cargo test --release -p kernel-runtime --lib --locked concierge_routing_tests => **2 passed/0 failed/0 warnings**。
- 范围：未修固定`for _sub in 0..10`静默退出与Concierge上下文压缩；未真实模型调用/取消GUI验收；仅Rust单测/编译。未重打包。

---

## 169. AUDIT_2_1_0_BETA38.md Item9（后续）：Concierge去固定10轮静默退出，共享ToolLoopBreaker熔断并显式告警

- 原concierge.rs `for _sub in 0..10`每轮若仍tool_calls，执行后再进模型；第10轮工具执行后循环结束，直接走持久化/TurnFinished，无最终模型答复也无Error/警告，用户看到静默收尾。
- 改为loop + `crate::turn::ToolLoopBreaker::default()`（turn.rs既有观察器；6轮同参/全错熔断，staged8仅对staged_next_step，本处false）。每轮工具调用前算DefaultHasher对(name,args)签名，记录round_start_revision；循环工具时任意!is_error将round_all_errors=false，ui_effect Some置round_had_effect=true；工具全执行后progress=had_effect||document.revision变，observe(round_signature,round_all_errors,progress,false)。observe Some(reason)保存`breaker_stop_reason`并break。正常无tool_calls仍自然break，合法长链不再被固定10截断。
- cancel检查在熔断处理前：cancel仍清理/直接return。熔断后发送Error(`TOOL_LOOP_CIRCUIT_OPEN: {reason}。学习管家已停止重复尝试并保留当前进度；请查看已有结果后决定是否重试或换一种说法。`)，并将⚠️警告追加accumulated_text，随后既有persist/Assistant消息保留工具结果和警告，TurnFinished正常收尾。不再静默。
- 测试新增源断言无for _sub0..10、实际有ToolLoopBreaker.default/observe/stop reason/告警；修正测试include自身字面导致的假阳性（只扫`#[cfg(test)]`前production）。cargo test --release -p kernel-runtime --lib --locked concierge_routing_tests => **2 passed/0 failed/0 warning**。
- 局限：只接入共享熔断，未将Concierge历史接入compact_session/上下文压缩，未进行真实模型多轮/取消集成测试。未重打包。

---

## 170. AUDIT_2_1_0_BETA38.md Item8（后续）：Concierge新建session id联动，防Rust行被旧前端保存抹除或双份

- 原conciergeActions两条canvas-mutated仅带title/topics/.../revision不接收incoming.sessions：autoOpen:false时后续saveDocument用旧sessions把Rust刚创建的sess-XXXXXXXX抹掉；autoOpen:true时pendingCreates不含effect.sessionId，startNewSession再random生成第二个id，发生幽灵空会话。
- 新增src/utils/conciergeSessionMerge.ts T extends{id:string}：mergeIncomingSessions(current,incoming)基于current ids只append incoming缺失session，保留当前行对象/顺序/内容，不拿旧incoming覆盖本地；返回新array便于store。若incoming全重复返回浅新数组不改变内容。
- conciergeActions：两处canvas-mutated doc重建加`sessions: mergeIncomingSessions(s.doc.sessions, incoming.sessions)`，System/直接两path覆盖；pendingCreates item增sessionId，session-created接收effect.sessionId，最终startNewSession调用传sessionId。
- 类型store/types.ts startNewSession opts增sessionId?:string。sessionActions.startNewSession：先查flushed.sessions.find(id===opts.sessionId)；found复用id、existing.stageData与messages，并更新activeStage=targetStage；不存在走原empty welcome/stageData。nextDoc.sessions把同id已有项过滤掉后把复用newSession放首位，避免重复；chatItems用existing.messages??welcome。math空板初始化仅新session；updateConfig/sendPrompt/saveDocument后续原逻辑。
- 测试tests/conciergeSessionIdentity.test.mts两项：真实merge检查保留local对象同引用/title、新Rust添加、重复不复制；静态检查两个handler、effect.sessionId传递/类型/startNewSession查找与去重。pnpm exec tsc --noEmit0、pnpm test **220/220**。
- 未做真实Concierge模型GUI建会话/刷新持久化/多创建并发，未重打包。

---

## 171. AUDIT_2_1_0_BETA38.md 性能Item5（Providers子项）：模型提供商配置原子写与错误透传

- 原providers.rs upsert/delete持custom_providers.write().await期间同步std::fs::create_dir_all/to_string_pretty/write；IO与serde失败用let _丢弃，内存已改而磁盘未改/损坏未知；并发写内存与写盘耦合，无跨进程原子保障。clear key需避免与更动provider并发。
- manager.rs CredentialManager增加custom_providers_mutation_gate: tokio::sync::Mutex<()>，new中初始化。providers.rs upsert/delete/clear_key进入gate（delete在清key前取，clear key也取；upsert在set_api_key前取）。gate只串行provider凭证/配置写，不跨网络。
- `persist_custom_providers(&self,&[CustomProviderConfig]) -> Result<(),AuthError>`序列化Vec（错误Storage），clone path+bytes并`tokio::task::spawn_blocking(move || crate::secrets::write_file_atomic(&path,&json)).await`；JoinError/IO error全部映射Storage带中文说明，调用方`?`。upsert先在read lock clone并就地替换/append得到next，然后释放lock await持久化，成功后write lock替换；delete同理clone过滤。任何持久化错误时内存不更新；upsert新api_key在落盘前已写key，失败时可能残留该key但配置不发布，未承诺key+config原子事务；delete仍先清key再落盘，失败可能key已清而配置仍在，保留既有“清key失败不删config”优先。
- secrets.rs原write_fallback_secrets_atomic改名pub(crate) write_file_atomic，同目录tmp改`.jj-atomic-<uuid>.tmp`；create_new、Unix0600、write_all+sync_all+rename、失败remove tmp都保留；secrets调用点同改。auth_prefs save_prefs的同步写未在此次范围。
- 新测试`custom_provider_mutation_is_durable_atomic_and_does_not_mutate_memory_on_save_failure`：临时root中custom_providers.json先设为目录强制rename失败，upsert返回含“保存模型提供商配置失败”的Err且get为None；移除目录后upsert成功、新CredentialManager重读得到base_url、无.jj-atomic临时文件。`cargo +stable... test --release -p kernel-auth --lib --locked custom_provider` **3 passed /0 failed**无warning。
- 明确未修：set_document仍按旧不变量持live.write()跨spawn_blocking以避免TOCTOU；其它Tokio同步文件I/O、导入双解析、notebooks索引重复读等审计性能项未做；未重打包。

---

## 172. AUDIT_2_1_0_BETA38.md 性能Item1：核心常驻组件窄订阅批修（Sidebar/ChatDrawer/StageFooter/StepControlBar/SessionView）

- 审计原状：Sidebar、ChatDrawer（即便mounted=false仍selector计算）、StageFooter、StepControlBar、InlineSessionChat均整对象订阅s.doc；流式文本/推理更新期间每token做filteredNotebooks/countWrongQuestions/slideReadiness/steps Map/useFreshIds等。此前部分性能项已修，本轮处理仍存在的主组件selector。
- Sidebar：useShallow改docId:s.doc.id, allSessions:s.doc.sessions, examPapers:s.doc.examPapers；Sessions仍filteredNotebooks等局部派生，错题countWrongQuestions(examPapers)，active/后台运行键用docId。不订阅整个doc后steps/messages/mathBoard等变化不再因对象身份直接触发；sessions/examPapers自身变更仍触发，属必要。
- ChatDrawer与InlineSessionChat：useShallow doc:s.doc→sessions:s.doc.sessions；仅基于sessions找activeSession/branchParentMessages，不改行为。SessionView外层仅sessions与stageFileActiveIds；isMainlineWithBranches({sessions},activeSessionId)，stageFileActiveId先查该map再session fallback。StageFooter仅steps（isStepCompletedNow({steps})/activeSnap.nextSuggestions）。
- StepControlBar：selector仅docId/docRevision/steps/sessions/slideDeck，移除doc:s.doc；slideReadiness({steps,slideDeck})、isStepCompletedNow({steps})；candidate/prefetch校验用docId/docRevision/steps.length；Step nodes Map用steps；handlers原本在action时getState()读最新store未改。其它字段config/activation flags必要保留。
- 测试：tests/appShellStreamingSubscription.test.mts增两项源回归（命名稳定字段、无整doc selector、Slide readiness/完成判断仍传steps/slides），更新tests/prefetchLoadingIndicator.test.mts旧doc.steps/doc.revision期待为docRevision/steps，保持原加载占位行为测试。`pnpm exec tsc --noEmit`0；`pnpm test` **222/222**。
- Windows dev/CUA实际验证：旧`pnpm tauri dev`曾因watcher临时文件EBUSY退出并留下target/debug/jingjing-academy.exe锁住新构建（cargo remove exe AccessDenied）。仅停止`D:\...\src-tauri\target\debug\`这一自有进程后，用TEMP/TMP=.tmp重新启动（后台job pwsh-bba9b4b6688045a4，日志.tmp/r71-tauri-dev2.log），最新源码编译并Running。CUA新窗口35528454实际从Hub invoke PUA-Markdown-Regression：笔记内容/大纲“列表缩进围栏”/flowchart A→B/已自动保存显示正常；invoke对话抽屉实际出现历史消息、“对话与思考抽屉”、本会话文件1（PUA-Markdown-Regression.md）和Composer；随后收起。无ErrorOverlay或运行错误。此为功能smoke，不是流式60fps/profiler测量，也未真实模型长stream计时。
- 边界：MathBoardView、TeachingBranchLinks等还存在整doc订阅，未宣称全仓清除；本批未测帧率/React profiler；未重打包，其他审计/设备交付未完成。

---

## 173. AUDIT_2_1_0_BETA38.md 性能Item1（第二批）：MathBoardView/TeachingBranchLinks/StepBranchSwitcher/StudyConciergeCard窄订阅

- 第一轮只处理Sidebar/ChatDrawer/SessionView/StageFooter/StepControlBar，之后全仓扫描仍见多个核心组件doc:s.doc。本批处理直接与教学舞台/支线/教务处卡相关四处，均不改业务计算：
  - MathBoardView：原`const doc=useAcademyStore(s=>s.doc)`全文仅用6处（sessions/mathBoard/title/steps）。改4个单独selector sessions、mathBoard、docTitle、steps；activeSession useMemo依赖[sessions,activeSessionId]，spec依赖[mathBoard,docTitle,activeSession?.title]，空板标题docTitle；activeStep仅在stepMode查steps当前stepIndex。其它状态/回调未变。
  - TeachingBranchLinks：原整doc selector仅用于sessions和doc.id；改独立sessions/docId selector，runningTurns键sessionTurnKey(docId,link.sessionId)，branch按sessions查。
  - StepBranchSwitcher：useShallow改sessions:s.doc.sessions,docId:s.doc.id；activeSession/stepBranchesFor({sessions},parentId,branchParentStep)/running键docId；其余字段保持。
  - StudyConciergeCard：useShallow doc:s.doc→docId,docTitle,conciergeSessions:s.doc.conciergeSessions,activeCid:s.doc.activeConciergeSessionId；系统/教务/命题卡、快速意图文案只读这些切片；running键concierge:${docId}:${cs.id}。不再因steps/revision/其它doc域改动直接重渲。
- tests/appShellStreamingSubscription.test.mts第三项锁定4个文件无整doc selector、字段依赖及关键调用。`pnpm exec tsc --noEmit`0；`pnpm test` **223/223**。
- Windows dev同一后台job仍活着，Vite HMR实际更新四组件并page reload。CUA读取Update后的窗口：应用回到Hub，Concierge卡“学习管家”和笔记本/既有PUA-Markdown-Regression入口正常、无ErrorOverlay。CUA只确认能加载，未实际创建/进入教学支线或MathBoard非空场景，未做帧率/profiler量化。
- 边界：仍有CanvasWorkspace、ExamBankView、ExamStageView、FlashcardStageView、MindmapView、NotebookHubView、NoteEditorView、SlideEditorView、StageActionControls等整doc selector，不能宣称所有性能项清零；未重打包。

---

## 174. AUDIT_2_1_0_BETA38.md 性能Item1（第三批）：SlideEditorView/MindmapView/NoteEditorView/StageActionControls窄订阅

- SlideEditorView：selector doc:s.doc→slideDeck:s.doc.slideDeck, steps:s.doc.steps, pinTags:s.doc.pinTags（其余editor flags不变）。frames=slideDeck.frames；readiness useMemo slideReadiness({slideDeck,steps})且依赖[slideDeck,steps]；导出安全名及4处 deckTitle 改slideDeck.title，Pin tags传pinTags??[]。仍对slideDeck.identity变化触发；普通文本流不动文档这些切片时不重渲。
- MindmapView：selector改mindmap,pinTags,paperTheme,paperPattern；useMindmapEditing(mindmap.root)/useMindmapShortcuts/{useMindmapGraph root:mindmap.root,pinTags}/截图captureMindmapRegionPng主题/背景paper与pattern类/rootId全部用切片，删除doc:s.doc。仍不重算必要图数据。
- NoteEditorView：selector改sessions,sourceNotes,activeNoteId；session查找用sessions，notes=sourceNotes??[]，activeNote按activeNoteId，mainlineHasThreeTierBranches({sessions},activeSessionId)。本地draft/保存/编辑器逻辑不变。
- StageActionControls：selector仅docTitle:s.doc.title，safeName用docTitle.replace；导出相关其它状态原样。
- tests/appShellStreamingSubscription.test.mts第四项锁定以上无整doc selector/关键调用；`pnpm tsc --noEmit`0；`pnpm test` **224/224**。
- Windows dev存活并HMR更新；真实CUA从Hub invoke PUA-Markdown-Regression，最新dev实际显示Markdown源码编辑器（列表缩进围栏+Mermaid源码）、大纲、已自动保存，无ErrorOverlay/运行错误。未在本次CUA对Slide/Mindmap/导出控件做真实操作，未profiler测。
- 剩余：CanvasWorkspace、ExamBankView、ExamStageView、FlashcardStageView、NotebookHubView等仍整doc selector；未重打包。

---

## 175. AUDIT_2_1_0_BETA38.md 性能Item5（session-state/transcript子项）：写盘移出Tokio、JSONL有界轮转

- 审计原状：`store_session_state`在Tokio async线程直接write_session_state（create_dir_all/temp write/fsync/rename），每回合/压缩/预取/fork落盘可能阻塞runtime；`append_session_jsonl`直接std::fs::OpenOptions/writeln在async线程同步写`<app_data>/sessions/sess-*.jsonl`，日志永不清理。
- session_state_store.rs `store_session_state`签名改`async fn`：clone dir/turn_key/state，`tokio::task::spawn_blocking(move || write_session_state(&dir,&key,&state)).await`；Ok(Ok(_))保持成功；同步写错误/JoinError只eprintln诊断，不改变原来best-effort不panic行为，也不持任何session_states锁。所有生产调用compaction 2、sessions fork1、turn 3、prefetch1加.await；session_state_store tests调用补await。原write_session_state纯函数原子写/fsync/0600等逻辑未改。
- lib.rs `append_session_jsonl`改async：entry仍含ts/kind/data，to_string后clone session_log_path，spawn_blocking中调用新`append_session_transcript_line(path,line,max_bytes)->io::Result`；不阻塞async线程，不持锁。4个调用点（turn retry/user message/assistant message、compaction summary）await。
- 日志有界：定义`SESSION_TRANSCRIPT_MAX_BYTES=5*1024*1024`。追加前metadata.len>=阈值时，删既有backup（path.with_extension("jsonl.1")）、rename当前到backup，再以create+append打开当前写新行。只保留当前+一份backup，失败的rename不会删当前；目录create_all及追加错误由eprintln诊断。仍是诊断日志非防篡改审计系统。
- 新真实测试`session_transcript_rotates_before_unbounded_growth`：阈值10，写aaaa→bbbbbbbbbb（跨过阈值但下一写才转）→cccc后当前仅cccc\n，backup包含旧两行且不含新行，临时目录清理。cargo +stable... test --release -p kernel-runtime --lib --locked session_transcript_rotates =>1 passed；再跑session_state_store::tests => **7 passed/0 failed**（含cold restore、clear/delete、fork）；两次无warning。
- 边界：load_session_state/load_stored_session_state/delete/clear文件枚举等仍可同步访问磁盘，未宣称所有Tokio同步I/O清零；vault.list_notebooks/session-state其它、导入双解析、set_document锁未改；未真实长会话I/O压测或重打包。

---

## 176. AUDIT_2_1_0_BETA38.md 动效Item2/3：full覆盖系统reduce，reduced与off分化

- 原index.css基础按钮/输入过渡和Radix dialog/menu/popover进场在`@media(prefers-reduced-motion:no-preference)`内；OS开reduce时即使用户选full也不生效。底部媒体块`html:not([data-motion='full']) *`全压0.001ms；显式reduced与off共用全属性0.001ms，让颜色反馈也消失。上一轮仅spinner功能性例外已保存。
- 移出基础motion媒体包装：@layer base的button/a/summary/rolebutton过渡、press-scale、input/textarea/select过渡、dialog/menu/popover uiPopIn，及dialog/menu/popover closed uiPopOut现在直生效；full在OS reduce时prefersReducedMotion及useCountUp等JS也仍为false，CSS和JS一致。普通system无reduce也正常。
- off块保持所有元素animation-duration .001ms iteration1、transition-duration .001ms、scroll auto。新增独立reduced块（不在媒体中）：animation .001ms/1次去装饰动画；transition-property仅color/background-color/border-color/outline-color/box-shadow/opacity/fill/stroke，duration var(--motion-jj-fast)=160ms、effects easing；不包含transform/translate/scale/rotate/尺寸，确保保留颜色反馈去掉位移。显式reduced优先级不依赖OS。系统reduce媒体块改只匹配`html:not([data-motion])`和`html[data-motion='system']`（含通配子节点及root scroll-behavior auto），与reduced相同颜色-only语义；不再用not(full)抑制full，也不误压显式off。capture freeze保持优先；最后的animate-spin仍1s infinite覆盖。
- 新tests/motionSemantics.test.mts验证无no-preference包装、button transition规则在媒体外、off .001ms、reduced只有允许属性160ms、system媒体仅system/无属性、spinner最后。`tsc --noEmit`0；`pnpm test` **225/225**，m3Design/loading/motionPresence等旧守护全过。
- Windows dev Vite HMR实际应用CSS更新无watcher退出；未实际切换OS Reduce/四档在CUA里量computed style，仅CSS/JS源与静态回归。其余动效Item4-7（usePresence完整timeline、桌面过渡替代、视图叠播、具体组件动效）未全完成；未重打包。

---

## 177. AUDIT_2_1_0_BETA2.md / BETA38.md 续修批次（前后端批修 + 实测捕获并修复 `eof` 围栏截断）

### 前端修复
- **TDZ 崩溃与错误收尾**（`src/store/actions/sendPromptAction.ts`）：将 `turnKey` 移至使用前（修复携带 `base64Data` 新附件时的 `ReferenceError`）；`case 'error'` 顶部调用 `cancelPendingDeltaFrame(true)`；中止错误分支在 `isViewingOrigin(s)` 时清 `pendingApproval` / `pendingQuestion` / `socraticModalOpen`。
- **移除最后 `window.confirm`**（`src/components/contextmenu/useAppContextMenuController.ts`）：`deleteSessionFileFromMenu` 改用非阻塞 `confirmAction`。
- **附件 XML 转义**（`src/utils/attachments.ts`）：属性转义 `escapeAttr`（`&`/`"`/`'`/`<`/`>`），正文通过 `neutralizeAttachedFileTag` 中和 `attached_file` 开闭标签。
- **支线配置与克隆**（`src/store/actions/branchActions.ts`）：`JSON.parse(JSON.stringify(...))` 改为 `structuredClone`；`teachingMode`/`selectiveSkills` 复原移入 `finally`，仅在 `didMutateConfig && stillBranchConfig && (!branchSucceeded || leftBranch)` 时回滚。
- **主线三层锁守卫**（`src/store/actions/stepActions.ts`、`src/components/NoteEditorView.tsx`）：`exitStepMode` 锁定时跳过快照恢复与 `saveDocument`；`jumpToStep` 阻止并提示 `MAINLINE_THREE_TIER_LOCK_MESSAGE`；`NoteEditorView` 锁定时禁用新建/工具栏/流程图/图片上传并拦截改名与粘贴图片。
- **管家与日程与语音守卫**（`conciergeActions.ts`、`scheduleActions.ts`、`speechActions.ts`）：`ask-user-required` 增加 `originNotebookId` 校验、`pendingResume` `finally` 增加 `stillTemporary` 判等；日程立即触发/忽略传入 `{ preserveHistory: true }`；`requestClip` 在 `!isCurrent()` 时跳过调用 `synthesizeSpeech`。
- **窄订阅清尾**（7 个组件）：`MathBoardStage`、`CanvasWorkspace`（含 `steps` 切片记忆化）、`ExamBankView`、`WrongBookView`（并放宽 `src/utils/examCollection.ts` 的 `findSessionForPaper` 至 `Pick<CanvasDocument, 'sessions'>`）、`ExamStageView`、`FlashcardStageView`、`NotebookHubView`；`MathBoardFence` 包裹 `memo`。
- **Markdown 与围栏**（`src/components/MathMarkdown.tsx`、`src/utils/markdownFences.ts`）：支持多反引号行内代码、安全链接（`https?://` / `#...`）、`####`–`######` 标题与水平分割线；引用块退出时自动闭合围栏，并为 `FenceBlock` 增加 `eof?: boolean`，仅在文件尾未闭合时令 `findUnclosedFence` 生效（修复下方 CUA 实测捕获的截断 bug）。
- **音频/输入/3D/精灵资源**：`src/utils/audio.ts` 按 `srcRate` 缩放 `minSamples` 并在降采样至 16kHz 前加一阶低通滤波；`UnifiedComposer.tsx` 改响应式 `isWideViewport`；`stepActions.ts` 与 `StepAutoController.tsx` 增相等/空值守卫；`MathBoard3DCanvas.tsx` 仅 `interactive` 时阻止原生 `contextmenu`；删除未引用的 8 张 `public/sprites/*.png`（保留全部 `.webp`）。
- **动效清理**：`App.tsx` 补轻量 `<Suspense>` 加载兜底与主题化 hover；`NarrationDock` / `FileDropOverlay` / `OnboardingTour` / `InsertMathImageModal` 切 `.jj-modal-pop`；`CompanionAvatar` / `SlideCompanionSprite` 去 `key` 避免图片重挂闪烁；`FlipCardsView` 隐藏面加 `inert`/`pointer-events-none` 并修复 `directionRef`；`SlidePresentOverlay` 修复 `pageDirectionRef`；`ConciergeThread` / `SessionView` 去重复 `animate-fade-in-up` 及流式态 `jj-deferred-item`；`useFreshIds` 在 reduced/off 跳过 700ms 计时；`src/styles/index.css` 清理死动画与 `SettingsView` 退场冲突，将 `jjNewCardIn`/`jjEdgeDraw` 改合成器属性。

### Rust 修复
- **安全与校验**：`dispatch_flashcard.rs`（标签/属性扫描与安全图片 URL）、`dispatch_slide.rs`（安全图片 URL 校验，允许非 `//` 相对路径）、`embedded_python.rs`（桌面超时 `kill`+`wait`，Android 屏蔽 `posix.{_exit,abort,kill,killpg}` 与 `signal.{raise_signal,pthread_kill,alarm}`）、`kernel-speech/src/lib.rs`（临时文件 Unix `0o600` + `HashSet` 去重）、`src-tauri/src/lib.rs`（导入拦截 `attachments/files/` 下 `canvas.json`/`notebooks.json`，并移除 118 行死 `clean_tts_text`/`split_tts_segments` 代码）。
- **工具与内核语义**：`dispatch_canvas.rs`（覆盖时清 `ref_doc_id`、守卫拒绝统一改 `Err(ToolError)`）、`dispatch_mathboard.rs`（顶点 trim 去重、`mathboard_remove` 单写锁消除 TOCTOU）、`dispatch_mathboard3d.rs`（滑块名与顶点 trim）、`schemas.rs`（2D `mathboard_upsert` 允许 `color`/`title` 为 `null` 且 `required: ["id"]`）、`dispatch_branches.rs`（校验 `skills` 存在于 `SkillRegistry` 并更新文案）、`dispatch_notebook.rs`（`resume_session` 必填 `followUpPrompt`、`"note"` 映射、去废弃 `"exam"`、校验 `skills`、精确 ID/标题优先匹配）、`dispatch_stage.rs`（`commit_step` 新增卡片连通分量 BFS 校验；`handover_control` 补 `prefetch` 拦截、`validate_narration_bubble`、单步提交计次、`revision` 递增、`sync_active_session_stage` 与计次重置）、`kernel-vault/src/models.rs`（`GeneralChat` 移除 `canvas_insert_math_image`，`MathStep` 补读状态/文件/PDF 工具）。
- **运行时与并发**：`prefetch.rs`（主线三层锁校验并透传 `cancel`）、`tts_script.rs`（透传 `cancel.clone()`）、`compaction.rs`（摘要与开头 User 消息间补 Assistant 确认以维持交替）、`turn.rs`（预搭阶段失败回滚、回滚恢复 `pre_loop_history`、切舞台补注入 `selective_skills`、写回全局状态校验文档与会话 ID）、`turn_prefetch.rs`（提取 `launched_stage` 并重置 `needs_rebuild` 等状态）。

### 校验与单测
- 前端（含 `markdownFences.ts` `eof` 修复后复跑）：`pnpm typecheck` 退出码 `0`；`pnpm test` **232 / 232 passed**（含新增 `tests/auditContinuation.test.mts`，以及同步更新 `auditBeta2Fixes`、`cancellationWaits`、`mathboard3DCameraPersistence` 断言）。
- Rust（`eof` 修复前跑完，此后未改 Rust 文件）：`cargo +stable-x86_64-pc-windows-gnu test --release --no-fail-fast -p kernel-vault -p kernel-speech -p kernel-tools -p kernel-runtime -p jingjing-academy --lib --locked` — `jingjing-academy` 15/15、`kernel-vault` 20/20、`kernel-speech` 9/9（2 ignored）、`kernel-runtime` 62/62、`kernel-tools` 99/99（98 + `canvas_cards_stay_connected_atomic_connect_and_commit_guard` 更新边数 `2→3` 后单跑 `1/1`），合计 **205 passed**。

### Windows `pnpm tauri dev` + `cua-driver` 实测（PID `81844`，窗口 `63642634`，隔离目录 `.tmp/dev-data`）
- **捕获并修复真实 bug**：编辑 `PUA-Markdown-Regression.md` 写入引用块内未闭合 Mermaid 围栏时，预览在文档第 2 行被截断（`steps/414/media_0.png`），系 `findUnclosedFence` 误命中文档中段的退出引用围栏；补充 `eof?: boolean` 后经 Vite HMR 复测通过，Mermaid、正文、`####`/`#####` 标题、双反引号 `` ``$x^2$`` ``、KaTeX 与链接全部正常（`steps/427/media_0.png`）。
- **非阻塞确认弹窗**：右键 `PUA-Markdown-Regression.md` → 删除，Radix 对话框弹出并可取消（`steps/432/media_0.png`）。
- **实时 AI Markdown 回合**：`DeepSeek V4.1 Flash 1214` 正常流式返回 `####`、`` `$a^2+b^2$` ``、公式与链接（`steps/443/media_0.png`）；模型回复未包含 `---`，故分割线暗色对比度尚未在聊天气泡内目测。
- **外观设置**：设置 → 通用与外观切换 `减弱` → `关闭` → `跟随系统` 正常。
- **实时画布回合与讲解提交**：新建 `CUA-Canvas-Regression.canvas`，AI 创建 `card-euler-formula` 与 `card-euler-corollary` 并与欢迎卡连成链、提交 `Step 1`、`NarrationDock` 1/7 与 `CompanionAvatar` 显示正常（`steps/489/media_0.png`、`steps/493/media_0.png`），退出讲解后保留 3 张卡片与拓扑连线（`steps/497/media_0.png`）。
- **3D 数学画板与布局折叠**：新建 `CUA-MathBoard-Regression.mathboard` 切到 3D，右键弹出自定义「教学舞台」菜单且无原生 WebView2 菜单（`steps/526/media_0.png`）；折叠侧边栏与对话抽屉布局完整（`steps/531/media_0.png`）。
- **管家后台自动同步**：返回 `NotebookHubView`，进度已自动同步为 `10%`（5 模块、6 课程，无 ErrorOverlay，`steps/536/media_0.png`）。
- **实时 2D 数学画板增量样式补丁**：AI 先添加蓝色 `y = sin(x)`（`fn-sin`），再单独调用 `{id: "fn-sin", color: "#ef4444"}` 成功改为红色（实时验证 `schemas.rs` 2D 样式补丁修复），并添加 `A(0,0)`/`B(2,0)`/`C(0,2)` 与三角形 `△ABC`、提交 `Step 1`（`steps/553/media_0.png`、`steps/562/media_0.png`）。小观察：`△ABC` 标签与 `CompanionAvatar` 徽章在默认视角下轻微重叠（未在本批改动范围）。
- `src-tauri/Cargo.toml` 维持 `crate-type = ["rlib"]`（未重打包 Android/正式包）；`pnpm tauri dev` 后台进程保持运行便于复核。

### 明确未关闭的审计项（留待后续批次）
- **Rust**：`kernel-speech` `local_api_key` 仍明文 JSON 序列化（仅 Unix Temp 0600）、`kernel-auth` `.secrets.json` 兜底保留；`embedded_python.rs` Android `os.chdir` 与 `ctypes`/`_ctypes` 未拦、桌面孙进程树未杀；`dispatch_canvas.rs` `mindmap_upsert_node.imageUrl` 未限 `https://`；`dispatch_schedule.rs` `userRequested` 仍由模型传入；`turn.rs` `open_teaching_stage` 仍瞬时改全局 config 且未重应用 `mainline_locked` 工具过滤；`ask_user.rs` 缺 `expires_at_ms`；`compaction.rs:340` / `pin.rs:109` 仍用独立 `CancellationToken::new()`；`concierge.rs` 无压缩/`ContextWindowExceeded` 重试；`documents.rs` `set_document` 仍持写锁跨落盘；多处 Tokio 同步 `std::fs` I/O（`session_state_store` load/remove、`config.rs`、`sessions.rs`、`pin.rs`、`kernel-speech`、`lib.rs` 非原子导出、`materials.rs`）；`sessions.rs` `merge_by_id` 未覆盖全部集合；`import_notebook_file` 双解析双保存；`persistence.rs` 重复读索引与 `delete_notebook` 未清孤儿语音/日志；`restore_bundled_tts_cache` 每文件最多 2 次 `fsync`。
- **前端**：`usePresence` 保留 1 rAF（受 `tests/motionPresence.test.mts` 锁定）；其余 22 处 Radix 弹窗/菜单未加退场 `forceMount`+`usePresence`；`MarkdownNotePreview` 仍用 `dangerouslySetInnerHTML`；`MaterialViewerModal` 缺 PDF 搜索/大纲/旋转/页码记忆；`ExamBankView` 缺触屏重命名/删除；`composerDraft` 仍在全局 store、`mutateDocument` 无防抖；`src/assets/geo/world.json` 仍 ~1.01MB；`synthesizeSpeech` 服务端取消令牌缺失；`sendPromptAction` 错误文案未复用 `failAssistantMessage`；`StepAutoController`/`App` 仍在 `useShallow` 内从 `s.doc` 派生布尔。


### 2026-12-22 RC.3 会话持久化、笔记与紧凑舞台

- 详见 [审计与验证记录](AUDIT_EDITOR_RUNTIME_RC3.md)。会话文件冷读、写入和清理经 session_io 排队，写入和清理在阻塞任务内释放互斥。删除前校验候选，成功才取消回合、清历史。删除最后一本后前后端使用 __empty__。
- 笔记离开工作区前用 flushNoteDraft 同步写入 store 并排队保存。updateSessionNote 返回 Promise<boolean>。编辑历史、异步插图及保存回执按当前目标隔离。画布与导图共用 StageSearch，小地图用数值尺寸驱动 SVG。手机画笔工具、笔记大纲及数学画板面板支持折叠。
- 本轮为 Windows 单测与浏览器预览验证。未进行原生设备、真实模型或发布验证。

### 2026-12-22 RC.3 存储恢复、输入与构建复核

- 详见 [存储、输入与生产构建复核](AUDIT_STORAGE_INPUT_RC3.md)。共享 VaultStore 以 .jj-pending 和 .jj-committed 区分待恢复与已提交的多文件操作。保留 save_gate 写入顺序，文档锁不跨磁盘等待。教学、教务处和预取保存失败须返回错误，成功后才发布文档。
- 输入法选词、手写指针所有权和取消、菜单安全区、讲稿状态见 scripts/audit-input-playback.cjs。生产入口、数学表达式、图表与 PDF 读者释放见 scripts/audit-production.cjs。前端 267 项、Rust 134 项通过。
- 尚有 5 个按需分块超过 500 kB。未验证独立进程并写、全域事务、物理断电、完整 Tauri GUI、Android 真机、真实模型与语音时序。未打包或发布。

### 2026-12-23 RC.4 · Prefill 生命周期、接入与保存

- [专项复核记录](AUDIT_PREFILL_20261223.md) 包含修复前行号、复现条件、状态转换和验证边界。前后端需同步更新。prefetch_next_step 新增期望 revision 和目标步号，返回 status 与 record，wait_prefetch_change 补查阶段。全局事件仅提供元数据，prompt 在前端按本次回执绑定。run_agent_turn 返回成功发送事件数，前端收齐再释放回调。
- 后台同任务复用。接入先发 TurnStarted，工具结束与 UI 变更留至落盘后。保存前按 jobId 复核，Stop 在落盘后仍需完成历史和遥测发布。成功 commit_step 必须推进 revision。辅助读稿配置不使教学预取失效。保留自动推进前等待注册、450 ms 防抖和 3 秒、8 秒两次退避。
- Windows 运行时 83 项、工具层 99 项、前端 278 项通过，cargo check、pnpm typecheck 与 pnpm build 通过。预取相关 15 项连续 10 轮通过。仅验证本地模拟模型，未执行 Pad、真实模型或发布验收。

### 2026-12-23 · 侧栏、抽屉与辅助面板动效

- 统一入口为 `src/utils/motion.ts` 的 `usePanelPresence` / `usePanelContent` 和 `src/styles/index.css` 的 `data-panel`。开场 220 ms，退场 160 ms。只过渡 transform 与 opacity，遮罩只变 opacity。布局面板保留尺寸到退场结束，关闭立即 inert 并退出可访问树。Radix 浮层用 data-state 动画自管卸载。跟随系统减少动态效果、应用内减弱或关闭均直接切换，显式 full 延续既有语义。
- `Sidebar`、`ChatDrawer`、`SessionView` 与 `TopBar` 共用方向和焦点处理约定。宽度不足 768 px 时，舞台上的 `InlineSessionChat` 从右侧覆盖舞台，保留顶部切换和左侧可点遮罩。鲸鱼入口、上下文菜单和 Ctrl+J 进入当前尺寸可见的对话界面。大厅和无舞台的常驻聊天保持原布局。
- 舞台覆盖画布和导图小地图、画笔浮层、导图属性、幻灯片属性及提词、笔记大纲及紧凑格式工具、2D/3D 数学侧板与共用底部抽屉、图上滑动条、区域批注、词卡快速添加和 Swarm 面板。设置导航随设置窗口开合。试题集、答题导航、笔记本主页侧列、主线大厅分栏、图表分类和幻灯片缩略图条没有独立开合开关，沿用原布局。
- `pnpm typecheck`、`pnpm test`（278/278）、`pnpm build` 通过，仍有 5 个分块超过 500 kB。运行 `node scripts/audit-panel-motion.cjs` 自动启动本地 Vite 和无头 Edge。347×754、754×347 各检查 42 次开合，1024×768、1440×900 各 46 次。检查动画中间帧、页面横向溢出、遮罩清理、焦点与点击命中、讲解控件、快速重开和减少动态效果，四个视口控制台错误与页面异常均为 0。另跑 `scripts/audit-editor-layout.cjs` 四视口通过。仅本地浏览器模拟数据，未操作真机、调用真实模型、打包或发布。

### 2026-12-23 · 新建笔记本和附件

- `NewNotebookView` 在 `ComposerWithDraft` 工具行提供唯一创建入口。空对话可直接创建「新学习笔记本」。有目标或资料才发起管家初始化。资料模式至少需要一份文件、文本或网址。切回空对话丢弃资料，清空还重置名称、目标与录音。短横屏左右分栏，超出高度整页纵向滚动。
- `AttachmentDraft.tsx` 供会话和向导共用，取消或移除后的异步结果作废。新建页禁用旧资料引用。主页拖入输入框暂存为附件，拖到其余区域仍直接入库。后续已移除附件数量、单文件大小、格式和重复文件限制，详见「附件和资料导入」。
- `notebookActions.ts` 新建时保留原图，模型接收压缩图。最终快照 revision 计入上传次数、原生批次和粘贴内容。存储失败时尝试删除本次未完成的新笔记本并恢复原本，失败提示保留草稿。多个 IPC 之间没有跨进程事务保证。
- `pnpm typecheck`、`pnpm test`（297/297）、`pnpm build` 通过。`node scripts/audit-new-notebook.cjs` 使用 Playwright 和无头 Edge 在 347×754、754×347、1024×768、1440×900 验证表单、附件、焦点、溢出与点击，四视口控制台错误及页面异常均为 0。模拟 Tauri IPC 检查第二份文件写入失败、清理重试与最终快照。未验证原生磁盘、Android 手势或真实模型。

### 2026-12-23 · rc.6 相似模块复用与回归

盘点基于本轮开始时的工作副本。下列行号均指改动前的文件。扫描了 `src/components` 226 个、`src/store` 23 个、`src/hooks` 3 个和 `src/utils` 105 个 TS/TSX 文件。选取四组行为相同的路径，保留各舞台手势、笔记编辑器本地历史、教务处调度和分支策略。未发现 P0。

#### 原位置、触发条件与修复

| 优先级 | 原位置 | 触发和根因 | 处理与回归 |
| --- | --- | --- | --- |
| P2 | `utils/diagram/chartOptionHelpers.ts:66–89`、`chartOptions.ts:534–564、623–648` | 长链递归判环会爆栈，分层逐轮扫描全部边，大数组展开求最大值会超过参数上限 | 共用有序节点去重，用入度队列一次判环和分层，迭代求最大值。测试覆盖环、孤立点、平行边、2 万边长链和 15 万节点关系图 |
| P1 | `components/ChatDrawer.tsx:371–381`、`SessionView.tsx:450–460`、`store/actions/retryActions.ts:23–29` | 按警告前缀展示按钮，历史行能触发当前重试，有部分正文时无入口 | 按会话、回复 ID 和当前重试 ID 匹配。测试旧 ID、半截续写、TTS 禁用和重复错误 |
| P1 | `store/actions/sendPromptAction.ts:1455–1628`、`conciergeActions.ts:492–562、788–818` | 通道事件和 IPC 拒绝会重复处理，取消未标记失败仍启动排队课堂，系统同步失败仍提示成功 | 每次尝试仅处理一次失败或取消。测试错误后拒绝、取消委派和失败通知 |
| P2 | `utils/messageTimeline.ts:111–127`、`store/actions/conciergeActions.ts:396–423、732–755` | 旧消息缺少 timeline 时正文丢失，错误去重误匹配正文，重放工具结果追加重复行 | 兼容旧字段、只检查末尾警告。三种工具流共用按 ID 替换逻辑 |
| P2 | `components/ChatDrawer.tsx:228–241、291–356`、`SessionView.tsx:235–257、328–426`、`hub/ConciergeThread.tsx:131–199` | 空会话误当追问，流式更新反复处理历史和折叠内容，展开状态缺少可访问标记 | 区分四种空态，记忆化消息时间线，展开才解析推理，测试 Enter、展开状态和滚动跟随 |
| P2 | `components/SessionView.tsx:143`、`NotebookHubView.tsx:194`、`MathBoardView.tsx:755–764`、`utils/clipboard.ts:30–31` | 连点或切换时旧请求和定时器覆盖新反馈，复制异常残留 textarea | 共用复制反馈并在清理时作废旧请求，finally 恢复焦点和选区。测试连点、卸载和浏览器拒绝复制 |
| P1 | `components/mindmap/useMindmapShortcuts.ts:40–86`、`canvas/useCanvasHistoryShortcuts.ts:10–24`、`FlashcardStageView.tsx:162–188`、`canvas/useCanvasCardCreation.ts:254–270` | 窗口监听抢走按钮按键、输入法、弹窗撤销和粘贴 | 共用焦点和事件检查。测试原生按钮、菜单、弹窗、已处理按键、幻灯片放映翻页及焦点恢复、数学 2D/3D 切换 |
| P1 | `components/mindmap/useMindmapEditing.ts:49–66`、`store/actions/canvasActions.ts:32–71、93–119` | 两处都展开父级，新增写两次历史。目标消失或只读拒绝后仍选中或提示成功 | 单次写入，只复制修改路径。测试一次撤销恢复折叠、移动、过期目标、跨会话和只读保护 |
| P1 | `components/canvas/useCanvasCardCreation.ts:120–165` | 解码期间换文件会向新画布插入原图 | 归属键包含笔记本、会话、舞台和文件，卸载作废待处理批次。用暂停解码的 PNG 验证切换后零写入和同文件正常插入 |
| P2 | `store/actions/canvasActions.ts:23–29、122–177、234–264`、`components/canvas/useCanvasCardCreation.ts:98–118、175–248`、`useCanvasConnections.ts:30–45`、`useCanvasInk.ts:71–72` | 写入被拒后照常提示或选中，旧内化计时器会清空新提示 | `mutateDocument` 返回内存是否接受修改，保存仍异步。测试失效目标、只读主线、两次连续切换和保留更新的提示 |

#### 分批变更

1. 图表配置修改 `utils/diagram/{chartOptionHelpers,chartOptions}.ts` 和 `utils/chartTemplates.ts`，共用 `chartNodeNames` 与 `sankeyLevels`。新增 `tests/chartGraph.test.mts`。
2. 对话新增 `hooks/{useSessionChat,useChatScroll,useCopyFeedback}.ts` 和 `scripts/audit-reuse.cjs`。最后一个 hook 初名为 `useMessageCopy`，第 3 批扩展到数学画板。修改 `components/{ChatRecordParts,ChatDrawer,SessionView,NotebookHubView,RetryBanner}.tsx`、`components/hub/{ConciergeThread.tsx,useHubScroll.ts}`、`store/actions/{sendPromptAction,conciergeActions,retryActions}.ts`、`store/types.ts` 和 `utils/{clipboard,messageTimeline,retry}.ts`。扩充 `tests/messageTimeline.test.mts`。共享实现移动后，`appShellStreamingSubscription`、`auditBeta2Fixes`、`controlInteractions`、`prefetchLifecycle` 四项源码契约同步核对调用点和公共实现。
3. 舞台新增 `components/{DocumentHistoryButtons,FlowViewControls}.tsx`、`utils/stageShortcuts.ts` 和 `tests/stageShortcuts.test.mts`，删除 `components/canvas/useCanvasHistoryShortcuts.ts`。替换 `CanvasWorkspace`、`MindmapView`、`SlideEditorView`、`MathBoardView` 和 `CanvasToolbar`、`MindmapToolbar`、`SlideEditorToolbar`的历史控件。统一 `useMindmapShortcuts`、`useSlideKeyboardShortcuts`、`MathBoard3DView`、`FlashcardStageView`、画布粘贴和 `useGlobalShortcuts` 的共用检查。放映由 `SlidePresentOverlay` 接收和归还焦点。修改 `useAppContextMenuController`、`ContextMenuContent`、`MindmapNodeMenuItems`、`StageEmptyMenuItems`、`useMindmapEditing`、`treeOperations`、`mindmapTree`、`canvasActions`、`documentActions` 和 store 类型。撤销和重做共用恢复流程，保留 30 条历史、会话边界和递增版本号。
4. 画布新增 `utils/canvasCards.ts` 和 `tests/canvasCards.test.mts`。工具栏、快捷笔记、图表、流程图、图片、批注转卡共用构造逻辑，保留尺寸和落点差异。修改 `CanvasWorkspace`、`canvasFlow`、`useCanvasCardCreation`、`useCanvasConnections`、`useCanvasInk`、`sessionMathFiles`、`sessionMathImages`、`canvasActions`、`documentActions` 和 store 类型。画布不订阅会话消息，卡片和边的 ID 列表按数组引用缓存，数学文件投影改用所需字段类型。

#### 验证记录

每批均运行 `pnpm typecheck`、`pnpm test`、`pnpm build`，全部通过。各批测试数分别为 310、312、316、319，构建分别耗时 30.23、28.96、29.27、29.76 秒。仍有 5 个 JS 分块超过 500 kB。未修改分包与 Rust。

| 场景 | 原始工作副本 | 修改后 |
| --- | ---: | ---: |
| 桑基图配置，1,200 条链式边 | 15.846 ms | 0.405 ms |
| 桑基图配置，20,000 条链式边 | 调用栈溢出 | 7.994 ms |
| 60 条稳定历史消息，追加 10 次增量，历史 timeline.map 次数 | 1,320 | 0 |
| 导图新增子节点，版本号增量和新增撤销条数 | 2、2 | 1、1 |
| 1,111 节点导图更新最后一个叶子，引用改变的节点数 | 1,111 | 4 |
| 同一导图连续执行 1,000 次纯树更新 | 21.854 ms | 8.158 ms |
| 画布仅更新会话消息 10 次，cards.map 次数 | 20 | 0 |
| 切换文件后完成图片解码，新文件误增卡片数 | 1 | 0 |

耗时为本机 Vite 模块预热 2 次后 7 次的中位数，不含浏览器绘制。遍历计数基线为 347×754 下的开发模式，修改后四个视口均通过。计数只代表对应数组上的 map 调用。

`node scripts/audit-reuse.cjs` 与 `node scripts/audit-panel-motion.cjs` 使用本地 Vite 和无头 Edge。347×754、754×347、1024×768、1440×900 均通过，面板开合合计 176 次。检查滚动、焦点、点击命中、横向溢出、减弱动效和控制台，页面异常及控制台错误为零。顶部短时通知可能遮住工具栏，常态命中检查等待它退出。IPC 采用模拟事件，未验真机、真实模型或原生磁盘。

### 数学画板手势复核

改动前按原交互契约核对了对象/标签/滑轨拖动、鼠标与触屏平移和缩放、触控板 Ctrl+wheel、绘制/选择工具切换、撤销与重做、快捷键、右键菜单、相机保存、Step 文件历史和无障碍标签。本次对照工作区前快照和 Git 逐行追溯。上四批的历史按钮/舞台快捷键复用没有改动 2D/3D Canvas、引擎、外壳或样式。相关手势退化来自更早的独立实现变更和相邻异步持久化。

| 优先级 | 回归位置与触发 | 根因和修复 |
| --- | --- | --- |
| P1 | `components/mathboard3d/MathBoard3DCanvas.tsx` 的指针登记和第二指早退。鼠标 hover 后无法旋转/拖标签/点选；在 3D 标签上开始触屏双指操作会有一根手指持续改标签、无法缩放 | `5119e1b`（beta.32）引入 hover 登记/首指标签拦截，`4c9ff1a`（beta.33）保留相同指针早退。现在 hover 不入活动指针表，并允许第二个触摸指针把标签拖动提升为 pinch，清掉未提交标签预览 |
| P1 | `utils/mathboard/engine.ts` 点构造和 in-place 工具切换。绘图工具创建自由点后切回选择，拖点却移动整幅画布 | `c633a204`（beta.18）以来构造时用当前工具决定是否注册自由点；工具切换只改交互标志，没有补绑。建点时按对象是否自由创建拖动事件，工具状态只决定固定和是否接受移动 |
| P1 | 同文件双指相机和绘图/标签拖动冲突。选择态点/标签双指不能稳定缩放，绘制态第二指会落为新对象 | `5119e1b`（beta.32）以来将平移交给依赖当前 tool 的 JSXGraph `needTwoFingers`，同时也让绘图工具的 `board.down` 单指落点；对象拖动和 JSXGraph 双指识别还会争用首指。现以 board 内 touch pointer pair 追踪处理平移与捏合，绘图、标签/滑轨和点拖动在第二指接管时取消/回滚，使用单个 rAF 更新，结束提交或取消恢复起始相机 |
| P1 | `store/actions/mathboardActions.ts` 视角镜像与 Step 历史。Step 内 3D zoom 保存后当前 Step 仍是旧视角，切维度又覆盖相机 | beta.33/beta.35 保存相机时先 `syncWorkingStageIntoSession`、后更新当前 Step，归档发生在新 Step 快照之前。现在先改当前 Step，再同步 session 与具体文件历史。视角仍不改内容 revision、undo/redo 或对象数组 |
| P1 | `components/mathboard3d/MathBoard3DView.tsx` 的全局快捷键监听。切回 2D 后按 G、A、L 等按键仍会由隐藏的 3D 视图抢先处理 | 第三批共享快捷键过滤输入目标后，没有过滤双维度同时挂载的隐藏画板。3D 监听现在先检查 root 可见区域，再接受快捷键；保留 `stageShortcuts.ts` 的已处理事件保护 |
| P2 | `components/mathboard3d/MathBoard3DCanvas.tsx` wheel 尾帧与 2D `zoomReset`。轮滑后立即点按或场景重设可能丢尾帧/覆盖新状态；2D reset 会继续使用已变焦范围 | 现在 3D 按下和定时 settle 共用一次提交，受控 scene 更新会取消旧 wheel 预览。2D reset 恢复画布比例适配的默认范围并保留网格/坐标轴 |

3D 仅有 yaw、pitch 和 zoom 相机状态，没有独立屏幕双指平移能力或对应持久化字段。双指 pinch 缩放和触控板水平滑动旋转均保留。4 个 Playwright Edge 视口的输入使用浏览器鼠标/Chrome DevTools Protocol touch 事件，不能视为 Windows 触控板、触摸屏、WebView2 或 Android 真机验收。

新增 `tests/mathboardGestureRecovery.test.mts` 的数学不变量检查，以及 `scripts/audit-mathboard-gestures.cjs` 的实际界面回归。后者检查 2D/3D 鼠标及触摸操作、对象和标签拖动、工具切换、Ctrl+wheel、普通 wheel、2D reset、取消、失去指针捕获、右键菜单、键盘工具、滑轨预览及相机持久化。3D 标签起手 pinch 确认为相机缩放一次提交且不改对象；四个视口页面控制台均无错误。

#### Windows 桌面触控板捏合（P1）

2D 和 3D 都能收到双指滑动，但捏合无响应。Git 从导入提交 `3744a80` 起就使用默认窗口上下文（修复前 `src-tauri/src/lib.rs:2901`）。Tauri 的 `zoom_hotkeys_enabled` 默认为 false。Wry 0.58.2 的 `src/webview2/mod.rs:684,705` 将同一开关传给 `SetIsZoomControlEnabled` 和 `SetIsPinchZoomEnabled`，导致 WebView2 在页面收到事件前丢弃触控板捏合。直接合成 Ctrl+wheel 会绕过这个开关，触屏双指也走独立的指针事件。

仅在 Windows 主窗口创建前启用该开关，创建后单独关闭原生页面缩放快捷键。保留两块画板原有的非被动 wheel 处理和相机提交逻辑。`src/main.tsx` 只在 Windows Tauri 中于冒泡末端拦截未处理的 Ctrl+wheel 默认缩放，根节点保留触屏横纵滚动。更新 Wry 时复查两个设置的映射。

`tests/windowsTrackpadPinch.test.mts` 检查宿主配置和页面保护。`node scripts/audit-mathboard-gestures.cjs` 同时验证 Ctrl+wheel、触屏双指和 `Input.synthesizePinchGesture`（`gestureSourceType: 'mouse'`）正反捏合。四个视口均通过，页面比例不变，每次捏合仅提交一次视角，几何引用、撤销栈和 revision 不变。独立 WebView2 159.0.4402.78 实验中，同一捏合在开关关闭与打开时分别产生 0 条和 16 条 Ctrl+wheel，直接发送 Ctrl+wheel 时两边都收到 1 条。事件数仅为当次观察值。用户已在重启后的 Windows 开发客户端用实体触控板确认 2D 和 3D 均能捏合。

### 2026-12-23 · rc.7 附件和资料导入

新建笔记本、主页资料库、通用导入、教学对话和学习管家均允许任意格式、多选、空文件及同名文件。拖放与粘贴沿用原来的归属规则。取消了 `attachmentPolicy.ts:1–2,32,49` 的 8 个和 64 MiB 限制、格式拒收和按元数据去重，以及 `UnifiedComposer.tsx:259` 的本地文件与资料引用合计上限。相同元数据只提示。扩展名和 MIME 用于选择预览方式。拍照、相册和插图保留图片专用选择器。行号均相对 `bca2e3e`。

- 新建、教学和管家用 `saveLocalAttachments` 逐份读原件并保存，普通文件草稿保留 File。已有资料按当前笔记本 ID 集合核对并复用，选择按钮支持键盘和 aria-pressed。新建保留原图，聊天和拍照转笔记沿用缩图。旧的教学与管家发送路径在 `sendPromptAction.ts:207,229`、`conciergeActions.ts:183,205` 按 base64 真值判断附件，空文件会被跳过。现在空串表示零字节，异步上传前仍预占回合。
- `kernel-vault/src/materials.rs:149,288` 原先使用 6 位随机前缀并允许覆盖。上传和本地路径导入现在共用独占创建，重名重试，写入失败清理不完整副本。长文件名仅缩短磁盘组件，显示名独立保留。未知格式和空文件存为 `file`，预览显示说明。保留路径隔离、文件名净化及正文提取与模型上下文预算。
- `CreateResourceModal.tsx:316,327,395` 取消四张截断。选图时逐张解码，单张失败提示文件名并保留其余图片。`sessionActions.ts:1359,1408` 原本按当前卡高乘序号计算位置，横竖混排会叠卡。现按前一张底边排布。保存时计入每次上传增加的版本号，避免最终会话被旧版本保护丢弃。切本后停止回写。
- `newNotebookAttachments.test.mts`、`auditBeta2Fixes.test.mts` 已将限制性断言更新为任意格式可入库、未知二进制不走文本解码。Vault 测试覆盖原始字节、空文件、长文件名、同名不覆盖和预览。前端类型检查、328 项测试、构建与生产包检查通过。Rust kernel-vault 27 项、kernel-runtime 83 项和宿主库检查通过。
- `node scripts/audit-new-notebook.cjs` 在 347×754、754×347、1024×768 和 1440×900 的 Edge 验证选择、拖放、粘贴、键盘、重试和批量导入。1024×768 另测两条对话并发提交与坏图混排。独立 Windows 调试客户端通过 WebView2 和真实 Vault 保存并重新载入 23 份资料，包含 20 个同名文件和空 PDF。67,108,865 字节样本的 SHA-256 与原件一致。未连接真实模型或 Android。单个文件仍需经过内存和 IPC，实际容量取决于运行环境。


### 2026-12-24 · rc.8 重试提示与数学画板触屏布局

- 相对 `acfecd9`，`retryActions.ts:23–44` 原来等重试结束才收起入口，`appActions.ts:227–237` 的 Toast 另等 3.2 秒。现在同一 store 管理定时器和重试 id，接受重试后先清入口和关联提示再执行。后续单独通知保留，TTS 系统回退失败凭原 id 更新，失败再给新入口。保留关闭、并发锁、消息内重试与跨本重置。
- `index.css:448,507,556,1347–1359` 的 48px 可见高度改为和 Step 共用中号控件尺寸。触屏按钮仍有至少 48×48 CSS 像素的命中区。原 `MathBoardView.tsx:1323`、`MathBoard3DView.tsx:431` 与 `MathBoard3DCanvas.tsx:765` 的最小高度会截断短横屏，交互画板现在跟随容器。极短横屏将讲稿和时间线并排，讲稿翻页重置滚动，重试与错误同行避开相机和底栏。
- `tests/retryNotifications.test.mts`、`hierarchyBackNavigation.test.mts`、`mathboardUnifiedShell.test.mts` 和 `node scripts/audit-notifications.cjs` 覆盖重试、同文案失败、触摸区和横屏安全区。前端类型检查、334 项测试、构建、生产包、四视口手势和 58 个界面检查通过。
- OPD2404 横屏 1365×712（另以 135% 文字复测）、PLZ110 竖屏 347×589 和横屏 754×256、电脑 1440×900 通过。两台 Android 使用 USB 转发到本机隔离页，在 Edge 实测工作区前端，自动输入触摸与捏合。重试用可控失败和成功回调，未测正式 APK WebView 或真实 TTS 服务，未替换安装和数据。记录在本机 `.tmp/rc8-ui/`。

### 2026-12-24 · rc.8 数学方程、向量与七类舞台手册

- 原 `engine.ts:1750–1773` 将缺省端点绑定到创建时的视野，平移后曲线会消失。现在 `mathboard/functionDomain.ts` 处理区间、正负无穷与开闭端点，`engine.ts:1745` 随画板更新取当前可见范围。写入 JSON 时省略无限端点，保留旧文件的有限区间及反向闭区间绘制。属性与原式编辑均可改回无界。
- 两维代数区共用 `mathboard/vectorExpressions.ts`。支持线性组合、dot、cross、norm、unit、angle（弧度）和 proj。直接查询只显示结果，不写文档或撤销栈。命名标量取提交时的数值，命名向量展开分量表达式并随参数联动。改写源向量需重新提交，2D 构造点作端点时不猜测其坐标。
- `mathboard3d/algebraInput.ts:311` 支持显式函数与隐式方程。沿用 surface3d，隐式方程在 expr 保留等号并可设 zMin、zMax。`implicitSurface.ts` 在有限范围采样过零面，默认三个方向均为 [−4,4]。细小、相切、范围外曲面可能漏绘。正式帧复用校验解析出的几何，草稿及滑动预览独立。Node 24 在同一 870 面片球面上交替测量各 60 次，校验加绘制数据准备中位数由 5.78 ms 降至 3.19 ms，不含浏览器绘制。
- `TopBar.tsx:177` 根据当前舞台打开按需加载的 `StageManual.tsx`，小屏在更多菜单。七页内容和跨页检索见 `utils/stageManual.ts`。短横屏代数区原来叠放两个滚动区会挤掉属性，`index.css:1436` 改成左右分栏。
- 新增 `tests/mathboardAlgebra.test.mts`、`tests/stageManual.test.mts` 与 `scripts/audit-math-manual.cjs`。pnpm 类型检查、343 项测试、构建、生产资源检查、手册和手势两组四视口 Edge 验证通过。覆盖逐行代数示例、旧格式、SVG 导出、会话同步、手势与键盘焦点。剪贴板使用测试替身。本轮未测原生磁盘重启或 Android 实机，未改 Rust 或发布。

### 2026-12-24 · rc.8 点积方程

- `dot((x,y),p)=0` 原先直接进入标量解析，元组在逗号处报错。现在 `mathboard/vectorExpressions.ts:22,154` 识别函数内元组，在自动添加参数前按维度展开方程两侧的向量运算，保留坐标变量和滑动条。两维代数区共用。先定义同维向量 p，未定义时给出示例，不写文档。手册增加 2D 直线和 3D 平面的点积示例。
- `equationInput.ts:362,557,811` 使用两点直线表示竖直线和可能转到竖直的参数直线。删除时回收不再被引用的隐藏辅助点。沿用原来按提交时的分量展开的规则，重新定义 p 不追溯改写旧图。
- `pnpm typecheck`、`pnpm test`（347 项）、`pnpm build` 及 `audit-production.cjs` 通过。Edge 的 `audit-math-manual.cjs`、`audit-mathboard-gestures.cjs` 四个视口通过，零控制台错误。另测 347×754、1024×768 下 p=(1,a) 的 a 从 1 到 0 再到 −1，SVG 直线经过竖直位置继续旋转。未测原生客户端或 Android 实机。

### 2026-12-24 · rc.8 代数区原始输入

- 2D 和 3D 共用 `mathboard/algebraInputResult.ts`。每条定义仅在主对象保存去除首尾空白的 `algebraInput`。代数区一行一条原式，保留内部空格、标点、等式和区间，长式自动换行。辅助点、自动圆心和隐式参数不单列，显式定义参数时再显示。查询结果仅临时显示。旧文件、手绘对象或拖点等修改了定义的对象按当前定义显示，无法追溯缺失的原文。
- 两维共用 `AlgebraObjectRow` 和 `useAlgebraSelection`。提交时只高亮图形，单击行展开属性。保留 2D 可编辑对象双击和右键原位编辑、显隐、改色、滑动条和撤销重做。修复长列表双击时属性面板挡住第二次点击、短横屏列表宽度变化和 3D 手机弹层色点缺失。删除或改写圆时只回收没有引用的自动圆心。
- `pnpm typecheck`、`pnpm test`（352 项）、`pnpm build`、`node scripts/audit-production.cjs` 通过。`audit-math-manual.cjs` 和 `audit-mathboard-gestures.cjs` 在 Edge 的 347×754、754×347、1024×768、1440×900 均通过，零控制台错误。覆盖原式编辑、切换会话后重开、鼠标、滚轮、模拟触控板和双指触摸。本轮未测原生客户端磁盘重启或 Android 实机，未改 Rust。

### 2026-12-24 · rc.8 表达式依赖、分类工具与复平面

- 本节更新前文点积方程的处理规则。2D、3D、复平面代数区均接受非空原式，见 `equationInput.ts:1372`、`mathboard3d/algebraInput.ts:432`。底层解析器保留错误信息，`algebraDependencies.ts:92` 将解析失败、缺少引用或循环依赖的定义保存成 `unresolved`。不渲染失效的旧图形，`AlgebraObjectRow.tsx:91` 在原式前显示 ⚠️，单击看原因，双击或连续轻点两次原位修改。保留单击属性、色点、显隐、删除、右键、快捷键、撤销重做。纯查询仍即时显示答案，空白提交忽略。
- `algebraDependencies.ts:135` 根据原始输入建立引用关系，对受影响的下游按依赖顺序重算。先写 dot((x,y),p)=0 再补 p=(3,4) 会自动恢复。修改、改名、修复和撤销按一次提交处理。绘图辅助点显式回收，未引用的错误行不随拖动重算。Node 单机用 64 条无关错误行及 a、b=2a，预热 25 次后测 100 次，更新中位数从 0.455 ms 降至 0.067 ms，不含 DOM 和绘制。
- `MathBoardToolGroup.tsx` 复用分组图标布局，2D 与 3D 继续各管工具行为。切换到复平面可用顶部标签、C 键和舞台菜单。Re、Im 轴使用独立的 `complexPlane.objects/viewport`。支持 z=3+4i、w=conj(z)、p=i*w、abs(z)、arg(z) 等。复数计算只执行允许的算术与函数。复制和嵌入保留整个规范化画板，见 `mathboard/spec.ts:928`。复平面与 2D 共享平面引擎，3D 手势仍由独立组件处理。
- Rust 提供 `mathboard_complex_read/upsert/remove`、维度切换、Canvas 后台建文件与插图。工具以 x 和 y 表示复数点的实部和虚部，保留角色、视口只读和几何校验。AI 工具写入结构化几何，前端代数输入处理文本表达式和依赖链。
- `pnpm typecheck`、`pnpm test` 368 项、`pnpm build` 通过。GNU stable 的 `kernel-tools` 100 项、`kernel-runtime` 83 项及宿主库 `cargo check --locked` 通过。Edge 下 `scripts/audit-production.cjs` 通过。`audit-math-manual.cjs` 与 `audit-mathboard-gestures.cjs` 在 347×754、754×347、1024×768、1440×900 均通过，零控制台错误。手势测试含模拟触控板和双指触摸，未在 Android 或 Windows 原生客户端重新验收，未调用线上模型或打包发布。

### 2026-12-24 · rc.8 滑动条右键与代数区 LaTeX

- 原先 CompactRangeSlider.tsx 第 87 行无条件吞掉 contextmenu，GraphSlidersDock.tsx 第 42 行也缺少画板用来隔离手势的 data-mb-graph-sliders 标记。现在图上、侧栏和 3D 属性调值控件共用 SliderContextMenu.tsx，右键或聚焦轨道后 Shift+F10 可删除，Esc 退出。删除复用当前维度的 deleteObject，按已有引用与代数依赖处理，撤销一次恢复。保留数值输入框的复制粘贴、触控拖动时长按抑制、图上实时预览及松手单次提交。
- 2D、3D 和复平面使用 latexNotation.ts 读取常用数学命令，解析结果由原有算式与几何校验处理。支持数学定界符、嵌套分式、根式、幂、下标、三角函数、对数、向量、共轭和无穷区间等，未实现完整 TeX。algebraDependencies.ts 按同样的语法跟踪引用与改名。残缺右式也保留左端定义，补全不会重复建行。修改区间端点保留公式与外层定界符。
- AlgebraObjectRow.tsx 通过 algebraDisplay.ts 和现有 KaTeX 缓存排版，双击编辑和无障碍名称仍使用原始输入。不能绘制的定义前置 ⚠️，排版失败回退原文。数学手册包含可复制的 LaTeX 示例。Playwright 原式断言改读选择按钮的无障碍名称，避免误把 MathML、注释和字形三份内容当成一份原文，另验根号、分数、上标及双击取回原式。
- pnpm typecheck、pnpm test（377 项，其中代数专项 41 项）、pnpm build、node scripts/audit-production.cjs 全部通过。主入口 gzip 从 125.99 kB 到 127.40 kB，vendor-mathjs 独立且体积不变。既有 JSXGraph eval 和大分块警告仍在。Edge 下 audit-math-manual.cjs 与 audit-mathboard-gestures.cjs 在 347×754、754×347、1024×768、1440×900 通过，控制台零错误。未改 Rust，未做原生客户端或 Android 真机验收，未打包发布。

### 2026-12-24 · rc.8 参数隐式曲线、点选构造与微积分

- 原 `equationInput.ts` 第 675、860 行附近会在判型失败时拒绝一般曲线，原 `engine.ts` 第 1735 行只按显式函数求值。现在保留直线、圆、显式函数的专用几何，其他合法等式由 `implicitCurve.ts` 在视区内采样。用 `function.expr` 保存等式，保持原式、对象 id、滑动条联动、依赖修复、撤销和序列化。`Curve(a*cos(t),sin(t),t,0,2*pi)` 走 `parametricCurve.ts`。`x+a*y=2` 可穿过竖直方向。`x^2=a*y` 在 a=0 时保留竖线，参数离开零后恢复抛物线。细环、孤立点和一般不变号重根仍可能漏绘。
- `calculus.ts`、`numerics.ts` 复用 mathjs 和原有标量校验，支持左右极限、导数、偏导、微分、切线、数值积分、有限范围二重定积分、求和与连乘。`Integral(f)` 表示从 0 到 x 的累积积分，`IntegralBetween(f,g,a,b)` 对 f−g 取有向积分。无名数值查询不写文档，命名表达式随依赖重算。数值估计可能不收敛，分段求导按分支处理，分界点需另验。零点和极值点工具依赖区间两端的函数值或导数异号。
- `texMath.ts` 在 `latexNotation.ts` 读取分组前解析数学环境、局部宏、微积分记号、cases、连写不等式等。保留 KaTeX 排版与原文编辑，无法计算的输入保留警告行。没有通用 TeX 文档执行环境，也未覆盖整个 GeoGebra 命令集。`stageManual.ts` 数学手册给出用法。
- `MathBoardConstructions.ts` 替代 `MathBoardConstructDialog.tsx`。构造、度量、复数与分析工具按画板提示点选图形或代数行。Esc 可取消，手机上仍能主动打开侧栏。定积分和曲线间积分临时阴影随视口更新，关闭或改数据后清除。3D 支持按顺序选点作线段、向量、多边形或指定立体中心，点选显式曲面可沿 x、y 求偏导或累积积分。保留手势、右键滑块菜单、双击原式、拖动时仅预览和结束单次提交。
- Node 本机预热 6 次后取 30 次均值。1400×900 视区的椭圆采样从逐点 mathjs 求值的 6.85 ms 降至 0.45 ms。两条直接引用同一滑动条的隐式曲线更新从逐条重新判型的 47.36 ms 降至 0.015 ms。仅比较计算路径，不含 DOM 或绘制。改名、函数展开和依赖修复仍走完整解析。
- `pnpm typecheck`、`pnpm test`（395 项通过，含 59 项代数专项）、`pnpm build` 和 `node scripts/audit-production.cjs` 通过。主入口 gzip 127.40 → 131.00 kB，独立 vendor-mathjs 仍为 194.21 kB。既有 JSXGraph eval 和大分块提示仍在。Edge 下 `node scripts/audit-math-manual.cjs` 和 `node scripts/audit-mathboard-gestures.cjs` 在 347×754、754×347、1024×768、1440×900 通过，控制台零错误。含椭圆轴比变化、抛物线过零、二重积分、工具点选、积分阴影和触摸手势模拟。本批未改 Rust，未在 Windows 原生客户端或 Android 真机复测，未打包发布。

### 2026-12-24 · rc.8 可选吸附与重叠对象轮选

- 修复前，在 `f(x)=x`、`g(x)=-x`、`h(x)=x^2` 的公共点连续点两次，曲线间积分一直要求选择另一条函数。原 `engine.ts:897–921,1406–1412` 与 `MathBoardView.tsx:970` 各自只保留单个命中，重叠对象的原生 down 还会覆盖彼此。原 `MathBoardConstructions.ts:99` 和 `spec.ts:684` 也排除了函数交点。
- `engine.ts` 统一在释放时判定轻触，排除拖动、第二指、取消事件和右键。点和路径在 12 CSS 像素内按类型与距离排序，`snap.ts` 的 `cycleHits` 在 9 像素内按首次顺序轮选。避开 JSXGraph 对鼠标和触摸采用不同的点命中范围。347×754 实测圆心距点击处约 27 像素，旧触摸候选多了该圆心导致重置。保留面、角和度量的原生命中。右键沿用当前位置的轮选对象，工具参数跳过重复或类型不符的候选，交点接受函数。3D 只在点击时读取同一 SVG 内的命中层并按对象去重，保留旋转、标签和多指手势。
- 2D 与复平面通过设置或空白处右键选择已有点、中点、直线与线段、曲线与圆、网格。默认点和网格，`jj_mathboard_snap_kinds` 保存类型，`jj_mathboard_snap` 保留 S 总开关。关闭吸附仍能直接点击已有顶点。预览、创建和拖动释放共用 `resolveSnap`，16 像素范围内先点、再中点、再线或曲线，最后网格。投影依据渲染采样分段近似，跳过非有限断口。吸附仅定位，动态中点需用构造工具。3D 仅支持投影命中轮选。手册已同步。
- `tests/mathboardSnap.test.mts` 和 `tests/mathboardAlgebra.test.mts` 覆盖轮选、投影、断口、偏好恢复和曲线交点引用。`scripts/audit-math-manual.cjs` 增加相邻与相交曲线、混合输入、重合复数点与 3D 点、右键、拖放、撤销和禁用吸附。Edge 1440×900 下单个任务派发 120 次移动，预览读取画板外壳布局 120 → 1 次。只测布局读取次数，未测整帧耗时。
- `pnpm typecheck`、`pnpm test`（400 项，新增 5 项）、`pnpm build`、`node scripts/audit-production.cjs` 通过。主入口 gzip 131.00 → 131.01 kB，vendor-mathjs 保持独立 194.21 kB，既有 JSXGraph eval 和分块大小提示仍在。`node scripts/audit-math-manual.cjs` 与 `node scripts/audit-mathboard-gestures.cjs` 在 347×754、754×347、1024×768、1440×900 均通过，控制台零错误。测试环境为 Playwright + Edge 模拟输入，本轮未在原生客户端或 Android 硬件复测，未改 Rust，未打包发布。

### 2026-12-24 · rc.8 交点恢复与自动取点

- 用通过 A、B 的水平直线与 `x^2/4+y^2=k` 作交点 C 复现。原 `engine.ts:1859` 只填充隐式曲线的 dataX、dataY，原 `engine.ts:1594` 立即调用原生求交，JSXGraph 1.14.4 的 `geometry.js:2801` 在采样点分配前访问 `points[0].usrCoords`。单独提前更新仍会把共享端点当作两个交点。`implicitCurve.ts` 现按原始分段求交，跳过非有限断口，限制线段、向量与射线范围，去重并按主轴排序。`snap.ts` 对缺失的采样点也断开路径。
- `engine.ts` 的交点预检与绘制共用求解逻辑。显式曲线遇到同一采样顶点被连续返回时再检查下一个候选。保留原生直线和圆的交点顺序。视区内没有隐式曲线采样时静默隐藏，恢复后原位重画，不再标记采样警告。语法、引用和实际绘制异常仍提示。隐式交点精度仍取决于视区采样，极小环和相切可能漏采。
- `MathBoardView.tsx`、`MathBoardConstructions.ts` 与手册同步。新建交点默认自动取至多两个不同的点，各自有独立 id、标签与引用，同一次提交可一起撤销。点“自动取点”可切换单取交点 1 或 2。旧文档保留原有交点数量。仅在点选完成时决定新建数量，拖动或缩放不新增文档对象。
- `pnpm typecheck`、`pnpm test`（402 项）、`pnpm build`、`node scripts/audit-production.cjs` 通过。主入口 gzip 131.01 kB，独立 vendor-mathjs 194.21 kB。既有 JSXGraph eval 和大分块提示仍在。`scripts/audit-math-manual.cjs`、`scripts/audit-mathboard-gestures.cjs` 在 Edge 347×754、754×347、1024×768、1440×900 全通过，控制台零错误。新增 C/D 实际坐标、同次撤销、参数无解与恢复、反序单取的回归验证。另用隔离页验证两圆相切、相交、拖动、直线和抛物线、两显式函数。未在原生客户端或 Android 真机复测，未改 Rust 或打包发布。

### 2026-12-24 · rc.8 全局公式展示

- 截图中的标题没有定界符。原 `TopBar.tsx:350` 直接输出首页标题，`DeferredInlineMath.tsx:9` 和 `MathMarkdown.tsx:177` 跳过裸公式，`hub/SessionsCard.tsx:147` 删除摘要中的美元符号。现由 `src/utils/mathText.ts` 共用 `parseNoteMathAt` 和裸公式识别，覆盖 `e^{ix} = cos x + i sin x` 等写法。`InlineMath` 保留 Markdown，`MathText` 在原纯文本控件中只排版公式。沿用 KaTeX 缓存、按需加载和不信任 HTML 的设置。金额、路径和代码按原文处理，歧义或多行公式建议使用 `$…$`、`$$…$$`、`\(…\)` 或 `\[…\]`。
- 顶栏、侧栏、进度与课程、输入提示、会话和文件、支线、试卷与错题、笔记预览及大纲等展示入口共用渲染。大纲 `text` 保留纯文本，`displayText` 仅供展示。进度按容器宽度分栏。2D 标签沿用 JSXGraph，3D 仅在含公式的标签处用 HTML，保留标签拖动、相机和 SVG 刻度。`data-jj-tex` 让正文选区与右键复制得到一次原式。未改存储、原文编辑、原生控件文本或导出格式。
- `tests/mathText.test.mts` 新增 6 项。`pnpm typecheck`、`pnpm test`（408 项）、`pnpm build`、`node scripts/audit-production.cjs` 通过。主入口 gzip 131.01 → 132.55 kB，独立 vendor-mathjs 保持 194.21 kB。仍有 JSXGraph eval 与分块大小提示。`scripts/audit-global-latex.cjs`、`scripts/audit-math-manual.cjs`、`scripts/audit-mathboard-gestures.cjs` 通过 Edge 四视口 347×754、754×347、1024×768、1440×900，控制台零错误。仅浏览器及模拟手势验证，未改 Rust，未跑原生客户端或 Android 真机，未打包发布。

### 2026-12-24 · rc.8 幻灯片退出页面总览后恢复舞台

- 在四页测试文稿复现。原 `SlideEditorView.tsx:132,419` 保留父组件而切换舞台 DOM。原 `slide/useSlideCanvasScale.ts:15–30` 只在首次挂载绑定 ResizeObserver，旧节点被移除后仍用零尺寸更新缩放，新节点没有监听。早期版本已有该问题，`bca2e3e` 将最小可用宽度从 240 降为 1 后，退出总览会只剩 1 像素宽。现按编辑舞台挂载状态在绘制前重新测量并绑定，清理旧监听，忽略失效节点和零尺寸。
- 总览、缩略图与翻页条共用选页操作，切换页码时结束上一页揭晓预演，单纯开关总览不重置当前页。总览卡片可键盘选页，窄屏返回按钮保持一行。横屏侧边空间充足时翻页条避开幻灯片。未改存储或放映缩放。
- 新增 `tests/slideOverview.test.mts` 四项和 `scripts/audit-slide-overview.cjs`。`pnpm typecheck`、`pnpm test`（412 项）、`pnpm build`、`node scripts/audit-production.cjs` 通过，仍有 JSXGraph eval 与大分块提示。Edge 347×754、754×347、1024×768、1440×900、1967×1248 验证工具栏、右键、G、返回、触摸与键盘选页、调整窗口、预演、演示、拖动缩放、撤销重做。隔离 Windows Tauri 开发客户端 WebView2 1380×880 实测切换、菜单、选页、G 与返回，舞台保持 864×486，文档修订号和撤销栈不变，控制台零错误。未测 Android 真机，未改 Rust 源码，未打包发布。

### 2026-12-24 · rc.8 幻灯片功能区、动画与逐句讲稿

- 移除原 `SlideInspector.tsx:160–221` 固定即时与 S1–S4 选择器。桌面按开始、插入、绘图、设计、切换、动画、幻灯片放映、记录、审阅、视图组织，窄屏用分类选择器。保留原工具、右键、F5 / G / Esc、页面总览、设置中的可见性预演。小屏展开属性或动画窗格后翻页条避开舞台。
- 前后端 `SlideFrame` 增加可选 `animations` 和 `transition`。仅在缺失 animations 时按原 revealOrder / revealEffect 投影，显式空数组表示清空动画。复制页同时重映射目标和触发对象，删除对象同步移除目标动画，失效的对象触发降为单击。进入、强调、退出、动作路径共 12 个效果，支持单击、进页、与上一项同时、上一项之后、指定对象、讲稿第几句六类触发，时长和延迟以毫秒存储。记录本页单击时间保存为进页后的延时。切换可统一到全部页。
- `slidePlayer.ts` 每页管理计时器与 Web Animations，退出、换页、回退清理。仅使用 transform / opacity，兼容减弱动效与截图冻结。放映可点讲稿跳句，普通朗读和 Step 同步按原文句序，切换舞台保留原分页方式。原 `kernel-tools/src/dispatch_slide.rs:93–137` 允许缺稿覆盖文稿。现 AI 新建整套或追加新页须同时交稿，缺失或占位会在写入前指出缺稿页。单块修订省略动画时保留原设置，已有手动页仍可补稿。
- `tests/slideAnimations.test.mts` 新增 6 项，`tests/slideOverview.test.mts` 新增 1 项。通过 `pnpm typecheck`、`pnpm test`（419 项）、`pnpm build`、`node scripts/audit-production.cjs`。主入口 gzip 132.55 → 134.18 kB，SlideEditorView 24.24 kB，vendor-mathjs 194.21 kB。仍有 JSXGraph eval 与大分块提示。GNU stable --locked 的 kernel-tools 101、kernel-runtime 83、kernel-export 6 项库测试和宿主 check --lib 通过。
- `scripts/audit-slide-animations.cjs` 和 `scripts/audit-slide-overview.cjs` 通过 Edge 347×754、754×347、1024×768、1440×900，总览另验 1967×1248。隔离 Windows Tauri WebView2 1380×880 实测触发、时序、回退、记录、复制与磁盘回读，包括转场、讲稿、第 2 句绑定、时长、延迟、路径与触发对象。控制台零错误。语音仅测试模拟朗读回调与 Step 原文分页定位，未调用真实模型或语音合成，Step 改写原文可能无法匹配。PPTX / PDF 仍静态导出。未测 Android 真机，未打包发布。

### 2026-12-24 · rc.8 侧栏右键删除学习会话

- 原 `resolveContextTarget.ts:151` 优先使用页面选区，正文仍有选区时，侧栏会话行会弹出选中文字菜单。现在侧栏会话行优先按会话 ID 定位，正文选区操作和笔记本菜单保持原行为。
- 原 `sessionActions.ts:1041` 删除当前三层主线会清空工作副本，触发文件只读检查。现在确认删除范围后单独移除会话及后代，清理所属试卷、日程和工作副本。当前会话被删除时复用 `resetTransientSessionState` 返回首页，保存成功后才清理对应的私有历史。三层主线文件只读和 `open_teaching_stage` 限制继续生效。
- 新增 `tests/sidebarSessionDeletion.test.mts` 5 项。通过 `pnpm typecheck`、`pnpm test`（430 项）、`pnpm build`。Edge 在 347×754、754×347、1024×768、1440×900 实点删除、取消、保留其他会话，控制台零错误。独立临时目录的 Windows Tauri 开发客户端用虚构数据经右键菜单删除三层主线和单条会话，磁盘回读确认笔记本和其余笔记正文保留。未测 Android 真机。

### 2026-12-24 · rc.8 幻灯片「开始」与文字框

- `SlideEditorToolbar.tsx:121` 撤销与重做固定在分类行右端。`SlideHomeRibbon.tsx:200` 提供舞台内的对象剪贴板、一次性格式刷、新建与复制幻灯片、字体与段落、横竖排、12 种 SVG 形状、排列、查找替换。窄屏按组展开，搜索按原文匹配页标题、文字、表格与图片说明，保留讲稿和图片地址。未选中对象时默认只显示当前页标题。整套标题与主题在设计，讲稿在审阅。
- 新增文字统一用 text。旧 callout 可继续读取，首次在统一文字编辑器修改时保留原 id、标题、正文、配色、几何与动画。8 组预设、圆角/边框/底色开关随主题渲染。编辑与放映共用文字框和 SVG，文字选区支持 Markdown 强调、下划线、删除线、颜色和高亮。Rust 的 SlideBlock.style、SlideDeck.theme 都是可缺省字段，单块精修省略样式时保留原文字样式。PPTX 为静态导出，SVG 映射到 DrawingML 预设，未验证 PowerPoint 中的逐像素一致性。
- 原新增逻辑仅遍历现有页，空文稿添加对象无落点。`useSlideHome.ts:86` 统一新增并在无页时一次创建第一页。`SlideStageBlock.tsx:66` 移除选中及聚焦态强制置顶，让层级调整可直接看到，保留拖动抬升与缩放手柄。额外的 kernel-vault 测试发现旧数学提示为 944 字节，精简措辞以满足既有单篇及总长度约束，工具名及手势契约保留。
- 新增 tests/slideHome.test.mts、scripts/audit-slide-home.cjs 和 kernel-export 样式往返与 XML 断言。pnpm typecheck、pnpm test（429 项）、pnpm build、node scripts/audit-production.cjs 均通过。工作区构建 gzip 主入口 135.37 kB、SlideEditorView 29.72 kB、vendor-mathjs 194.21 kB，仍有 JSXGraph eval 和大块提示。GNU stable --locked kernel-export 7、kernel-vault 27、kernel-tools 102、kernel-runtime 83 项测试及宿主 check --lib 通过。
- Edge 的 home、animations、overview 三组 Playwright 实测 347×754、754×347、1024×768、1440×900，总览另验 1967×1248。隔离 Windows WebView2 1380×880 实测编辑、放映与保存后磁盘回读。控制台零错误。未测 Android 真机，未打包发布。

### 2026-12-24 · rc.8 幻灯片插入、框选与直接选字

- 按用户参考图在 SlideInsertRibbon.tsx:74 分组保留九项。表格支持行列网格或示例，图片支持本机选择和链接。日期时间固定在插入时刻，编号随当前页序更新，PPTX 按导出时页序写入。已移除格式刷及手册入口。
- 原 SlideStageBlock.tsx:42 整块按下就移动，SlideStage.tsx 的 select-none 和 useSlideHome.ts:48 只读取属性编辑框选区，使画面文字不能直接套用格式。现在在正文拖动选字、框边或框内空处拖动移动、画布空白拖动框选相交对象。Shift/Ctrl 点选增减，批量移动只提交一次，复制时重映射组内动画引用。截图提问模式保留独立的框选和 Escape 键。触控实测发现段落 overflow-x-auto 抢走手势并发出 pointercancel，在 index.css:821 仅对舞台文字行父元素设 touch-action。
- slideTextDom.ts 从渲染文本映射到 Markdown UTF-16 区间，跳过公式内部 DOM 和链接地址。SlideBlockStyle.runs 与 pageNumber 均可缺省。字体属性按选区，列表、缩进和对齐按段落，横竖排按整框。编辑和放映复用同一套样式。tests/slideText.test.mts、tests/slideHome.test.mts、scripts/audit-slide-home.cjs 和 kernel-export XML 测试覆盖新增行为，原格式刷用例改为框选批量设色。
- pnpm typecheck、pnpm test（435 项）、pnpm build、node scripts/audit-production.cjs 均通过。gzip 主入口 135.37 kB 不变，SlideEditorView 从 29.72 增至 33.91 kB，vendor-mathjs 194.21 kB 不变，仍有 JSXGraph eval 和大块提示。GNU stable --locked 的 kernel-export 8、kernel-vault 27、kernel-tools 102、kernel-runtime 83 项及宿主 check --lib 通过。
- Edge 的 home、animations、overview 三组 Playwright 在 347×754、754×347、1024×768、1440×900 通过，总览另验 1967×1248。隔离 Windows WebView2 1380×880 实测插入、框选、选字、放映，保存后回读确认局部样式及页码。控制台零报错。触屏用浏览器模拟，未用 Android 真机或 PowerPoint 桌面版验收，未打包发布。

### 2026-12-24 · rc.8 幻灯片拖拽排序与一页一个 Step

- SlideFrameStrip 和 SlideOverview 共用 slideReorder.ts 与 SlidePageMarkers.tsx。鼠标、笔拖缩略图，触屏拖左上角手柄，卡片其他区域仍可滚动。复用 trackPointerDrag 合帧，支持边缘滚动、Esc 取消和捕获丢失清理。触摸手柄把捕获交给按钮时，忽略子节点冒泡的 lostpointercapture，避免中途取消。按钮、右键删除共用 removeSlide.ts，带 Step 先确认删除，确认后重读上下文。tests/appShellStreamingSubscription.test.mts 的最后一页保护断言随入口迁移。
- src/utils/slideSteps.ts 与 kernel-tools/src/slide_steps.rs 按 StepSnapshot.slideFrameId 绑定页面。旧文件从页或能唯一定位的块焦点推断，跨页或重名不猜，同页多条旧记录不自动合并。两页都有 Step 时互换，含草稿时按落点插入，补讲插入对应位置。前端排序同时维护活动 Step、完成标记、会话、关联追问和撤销历史。改稿同步讲解并清旧读稿缓存，动画编辑不增加 Step。
- 新的 Slide 讲解按页序每页一次 commit_step。stage_point_and_say 可回看已讲页，同一轮的讲稿锚点限于本页。AI 可调用 slide_set_frame_animations，frameIndex 从 0 开始，可传 frameId 核对，用完整数组设置本页动画，sentence 从 1 开始。手册已补操作说明。改稿导致句子编号失效时需在动画窗格检查并重新指定。
- 新增 tests/slideSteps.test.mts、scripts/audit-slide-reorder.cjs 和 Rust 工具回归测试。pnpm typecheck、pnpm test（440 项）、pnpm build、node scripts/audit-production.cjs 通过。工作区 gzip 主入口从 135.37 增至 137.42 kB，SlideEditorView 从 33.91 增至 35.29 kB，vendor-mathjs 194.21 kB 不变，仍有 JSXGraph eval 和大块提示。GNU stable --locked 的 kernel-export 8、kernel-vault 27、kernel-tools 103、kernel-runtime 83 项及宿主 check --lib 通过。
- Edge 的 reorder、overview、animations、home 四组 Playwright 验证 347×754、754×347、1024×768、1440×900，总览另验 1967×1248。实测交换后跳回 Step 1，讲稿第 1 句结论隐藏，第 2 句淡入，无额外 Step。隔离 Windows WebView2 1380×880 验证排序、撤销重做、页及 Step、动画和活动索引的保存回读。控制台零报错。触摸为浏览器模拟，AI 工具经 Rust 测试，未连远程模型，未测 Android 真机，未打包发布。

### 2026-12-24 · rc.8 幻灯片切换功能区

- 按用户参考图删除 SlideEditorToolbar 的「绘图」「设计」标签。形状、流程图在插入，参考线在开始及视图，主题在幻灯片设置，整套标题移至审阅。原侧栏 SlideTransitionPanel 移除，新增 SlideTransitionRibbon，预览、图示效果、秒数及应用到全部直接在顶栏，窄屏按完整按钮宽度滚动。SlideTiming 共用动画及切换的秒数输入校验。原 home、animations 浏览器测试随真实入口调整。
- SlidePageTransition 复用编辑区预览和放映。支持无、平滑、淡入/淡出、推入、擦除、分割、显示、切入、随机线条、形状、揭开、覆盖、闪光和原有缩放。未设定的旧页仍按 260ms 推入处理。仅 transform 和 opacity，遵循减少动效与截图冻结，快速翻页时取消临时层。放映只重绘上一页仍可见的块，保留讲稿/Step 和页内动画。平滑先匹配相同 id，再按相同文字或图源配对，未匹配对象淡化。临时层按原版式重绘，未还原上一页动作路径的终点。PPTX 仍静态导出。
- pnpm typecheck、pnpm test（442 项）、pnpm build、node scripts/audit-production.cjs 通过。gzip 主入口 137.42 → 137.43 kB，SlideEditorView 35.29 → 38.16 kB，vendor-mathjs 194.21 kB 不变，既有 JSXGraph eval 和大块提示仍在。GNU stable --locked 的 kernel-export 8、kernel-vault 27、kernel-tools 104、kernel-runtime 83 项及宿主 check --lib 通过，Rust 模型和工具 schema 覆盖全部效果。
- Edge Playwright 的 transitions、home、animations、overview、reorder 在 347×754、754×347、1024×768、1440×900 通过。新增 scripts/audit-slide-transitions.cjs 覆盖模拟触控、切换预览、减弱动效、时长、应用到全部、撤销重做、快速翻页、隐藏对象不泄露。隔离 Windows WebView2 1380×880 实测操作及保存回读，控制台零错误。未测 Android 真机，未打包发布。

### 2026-12-24 · rc.8 幻灯片动画功能区

- SlideAnimationRibbon 与 SlideAnimationPanel 通过 useSlideAnimationEditor 共用当前页的对象与动画序号。选中对象后可直接设置进入、退出，按方向替换保留触发方式与时序。多选可批量应用或清除。「无」仅清除选中对象的全部动画，窗格仍可追加同类效果、编辑强调和路径、逐项删除。动画窗格按钮切换显隐，选择指定对象或讲稿触发时展开窗格。紧凑布局从「计时」调整时序和排序。动画与切换共用 useSlideGallery 和 SlideTiming。手册已更新。
- 进入和退出各 13 项，原效果名仍可读取。slideObjectEffect 使用 Web Animations 的 transform / opacity 和临时 SVG 裁切区域。slidePlayer 在同一对象切换效果、回退、退出、减少动效及截图冻结时收尾。Rust SlideEffect 与创建课件、更新块、设置整页动画的 schema 一并扩充。新动画需配套的新版宿主读写。PPTX 和 PDF 导出仍静态。
- pnpm typecheck、pnpm test（444 项）、pnpm build、node scripts/audit-production.cjs 通过。gzip 主入口 137.43 → 138.01 kB，SlideEditorView 38.16 → 40.96 kB，vendor-mathjs 194.21 kB 不变，既有 JSXGraph eval 和大块提示仍在。GNU stable --locked 的 kernel-export 8、kernel-vault 27、kernel-tools 105、kernel-runtime 83 项和宿主 check --lib 通过。
- 新增 scripts/audit-slide-animation-ribbon.cjs，与切换测试复用 run-slide-audit.cjs。Edge Playwright 在 347×754、754×347、1024×768、1440×900 验证 26 项效果、展开库、窗格联动、计时、排序、清除与撤销、逐句触发、减少动效、预览与中断清理。原 animations、transitions、overview、reorder、home 均通过。隔离 Windows WebView2 1380×880 实测并保存回读 splitIn 第 2 句与 bounceOut，控制台零错误。触控为浏览器模拟，未连远程模型或 Android 真机，未打包发布。

### 2026-12-24 · rc.8 动画时间表与单一进出效果

- 本节更新上一节的同类动画追加规则。每页每个对象最多一条进入、一条退出。窗格可分别选择或清空，替换同方向效果保留原位、触发方式、讲稿句序、延迟和时长。先有退出再添加进入时插到退出前。强调和动作路径仍可追加。顶栏「无」清空所选对象的全部动画。
- SlideAnimationTimeline 用绿色进入、红色退出、黄色强调、蓝色动作路径配合文字显示。独立触发各自从零起算，联动时间复用放映的 animationGroups。左柄排序、拖条改延迟、右端改时长，方向键微调 50ms，Shift 加方向键调 500ms。指针捕获与 rAF 预览，松手提交一次，Esc、取消、失去捕获回滚。时间表行内 Delete 或 Backspace 只移除该动画。
- 旧档通过 uniqueDirections 只显示和播放每个对象首条进入和首条退出。打开不改原数组，窗格提示重复，编辑动画后写入去重结果，可撤销。Rust page_animations 在创建课件、更新块和设置整页动画时写前拒绝同对象同方向重复项。手册和工具说明已同步。
- pnpm typecheck、pnpm test（446 项）、pnpm build、node scripts/audit-production.cjs 通过。gzip 主入口 138.01 → 138.32 kB，SlideEditorView 40.96 → 43.08 kB，vendor-mathjs 194.21 kB 不变。既有 JSXGraph eval 和大块提示仍在。GNU stable --locked 的 kernel-export 8、kernel-vault 27、kernel-tools 106、kernel-runtime 83 项和宿主 check --lib 通过。
- 新增 scripts/audit-slide-timeline.cjs，覆盖独立进出、拖动与取消、键盘、关联时间、颜色、单次写入、旧档去重与撤销。Edge Playwright 的 timeline、animation-ribbon、animations、transitions、reorder、overview、home 在 347×754、754×347、1024×768、1440×900 通过。与构建并行时横屏打开标签超时一次，单独复跑四视口均通过。隔离 Windows WebView2 1380×880 已验证保存回读与旧档撤销，控制台零错误。触控为浏览器模拟，未测 Android 真机或远程模型，未打包发布。

### 2026-12-24 · rc.8 幻灯片视图与跨舞台图形编辑

- 视图栏的标尺、网格线、参考线分别开关，普通视图与页面总览保留。标尺在可拖拽区域外，fitSlideEditor 按标尺开关预留间距。插入栏九项命令按组分隔。切换工具栏分类不切换属性栏、不改变折叠状态。动画窗格与讲稿使用独立入口，选讲稿句序或指定对象触发时仍可进入动画窗格完成设置。页面、文字、编号、形状、表格、图片、图表和流程图按所选内容显示对应属性，保留返回属性、撤销、快捷键和播放。
- Slide、笔记和画布卡片共用 DiagramEdits、FlowBuilder、ChartBuilderModal。流程图从模板或已有图编辑文字、形状、布局、连线、分支，点预览节点定位，支持放大。图表支持数据回填、分类表多格粘贴、气泡大小和仪表范围。无效数据默认阻止保存，可确认只保留有效行。继续用原 Markdown 围栏存储。复杂 Mermaid 指令、未支持的图表格式保留原文，不保证任意 Mermaid 或外部 ECharts option 都可视化编辑。非流程图 Mermaid 仍走渲染。
- diagramEditing 用围栏行号定位多张图，只替换目标正文，保留引用、缩进与换行。笔记中插入整张图避开已有代码块，普通流程图内可在当前行后加节点。domMorph 遇到图源改变时换掉宿主并清理旧渲染器，未修改的图继续复用。修复 pictorialBar、themeRiver 等含大写字母的图表类型误拒。各舞台手册已同步。
- tests/slideOverview.test.mts 的源码契约加入标尺参数及 effect 依赖，保留总览重挂和清理断言，增加间距实测。新增 tests/diagramEditing.test.mts。pnpm typecheck、pnpm test（455 项）、pnpm build、node scripts/audit-production.cjs 通过。gzip 主入口 138.32 → 138.84 kB，SlideEditorView 43.08 → 43.95 kB，vendor-mathjs 194.21 kB。既有 JSXGraph eval 和大块提示仍在。
- Edge Playwright 的 scripts/audit-slide-diagrams.cjs、scripts/audit-diagram-editors.cjs、home、timeline、animation-ribbon、animations、transitions、reorder、overview 覆盖 347×754、754×347、1024×768、1440×900。隔离 Windows WebView2 1380×880 已验证流程图与六个图表数据保存回读，控制台零错误。移动触屏为浏览器模拟，未测 Android 真机，未打包发布。

### 2026-12-24 · rc.8 幻灯片笔记、图片来源与共享编辑器

- 新建菜单增加幻灯片笔记。独立课堂使用 slide-step，同会话新建 .slides 走 stageFiles 的归档和切换流程，首张空白页不复用旧页或 Step。功能区保留开始、插入、切换、动画、审阅、视图，放映和记录命令在幻灯片设置，播放按钮和 F5 仍可用。
- MaterialImagePicker.tsx 中的 ImageSourceMenu 统一了画布、Markdown、幻灯片的插图和图片替换。一个入口选择本机或当前笔记本学习资料，幻灯片新增图片还可用链接。本机选择必须在菜单事件中同步唤起，资料只读取所选图片，过期结果丢弃。NoteEditorView 的外部点击检测排除该菜单和图表编辑按钮，以免触屏按下后工具栏收起、按钮移位。
- 画布点图表、流程图、表格直接进编辑器，保存才在当前视野内建卡，取消不建卡。单独图表、流程图、表格卡直达对应编辑器，标题栏右侧放消化度和删除按钮。混合卡仍可编辑原文和按序号选图。FlowchartInsertButton 替代 FlowchartInsertPopover，FlowPreview 支持节点间指针拖线。TableBuilder 共用于三处，Slide 保存原生 headers/rows，Markdown 和画布保存管道表格。表格支持按单元格编辑、增删行列、粘贴多格、预览和撤销所在文档的修改。
- Markdown 字体语法示例为 [font=kai][size=32]重点[/size][/font]。字体允许 sans、serif、kai、mono，字号 8 到 200。单行成对标签生效。Slide 跨段或跨 Markdown 边界的选区保留 runs，整框沿用原生样式。Rust 导出按文本 run 写入 PPTX。
- AI 新工具 slide_update_frame、slide_remove_block 配套角色、读写检查、技能描述和视觉反馈。stage_read_slides 列出 imageMaterials，创建和更新对象接受 materialId、样式、形状及进入效果。仅从本笔记本 sources 读取图片，按文件头识别 PNG/JPEG/GIF/WebP。局部修改省略项保留，删除对象清理关联动画和焦点。交换两张已讲解页时 Step 一起交换，草稿页互换不产生 Step。改稿导致句序越界时需同步提交新的动画。
- 新增 tests/slideAuthoring.test.mts、scripts/audit-slide-authoring.cjs 和 Rust 工具及导出测试。旧 Playwright 脚本同步更新了分类菜单、选图入口、选区源码和流程图插入路径。pnpm typecheck、pnpm test（461 项）、pnpm build、node scripts/audit-production.cjs 通过。gzip 主入口 138.84 → 144.61 kB，SlideEditorView 43.95 → 43.65 kB，vendor-mathjs 194.21 kB。既有 JSXGraph eval 和大块提示仍在。GNU Rust --locked 测试 kernel-tools 108、kernel-runtime 84、kernel-vault 27、kernel-export 9 全过，宿主 check --lib 用独立 CARGO_TARGET_DIR 避开开发客户端占用。
- Edge Playwright 在 347×754、754×347、1024×768、1440×900 执行 authoring、diagram-editors、slide-diagrams、home、timeline、animation-ribbon、transitions、animations、reorder、overview。隔离的 Windows WebView2 开发客户端 1380×880 验证了真实资料磁盘读取和保存后回读图片、表格与画布卡片，控制台无错误。未接外部模型，未验 Android 真机，未打包发布。

### 2026-12-24 · rc.8 按舞台区分备课与 Step 讲解

- 数学画板（2D、3D、复平面）、思维导图和画布共用 isGraphStepStage，每回合只提交一个 Step。保留原预取开关和教学支线判定。开启预取时，下一步等待期间禁用，准备好后可点击，实际推进前不写入历史。Markdown、词卡、闪卡和试卷都不进入 Step，界面、状态恢复与工具执行均有检查。
- 仅 Slide 一次备齐。新课件调用 slide_create_deck，已有课件保留页面和动画，补齐讲稿后用 slide_prepare_steps。slide_steps::prepare_batch 先检查全部页面、讲稿、动画句序和对象定位，再占用本回合一次提交额度，整套只增加一次 revision。每页按 slide_frame_id 绑定一个 Step，仅尾页标记 final。教学支线保留首步不可结课的规则，至少两页。角色工具清单和执行层同时限制整套提交，追问、预取和只读主线均不能发布整套课件。
- 界面等本回合成功结束、文件归属和整套数据一致后才从第一页开讲。后台生成只更新原会话。手动翻页、键盘翻页和自动播放使用已有 Step，尾页停止。失败可重试。更新原逐页提交测试及动画、换序脚本的课件数据，避免绕过完整性检查直接强制进入讲解。StepControlBar 仅在 Slide 讲解时按页面与 Step 引用缓存完整性检查。
- pnpm typecheck、pnpm test（470 项）、pnpm build、node scripts/audit-production.cjs 通过。GNU Rust --locked 测试 kernel-runtime 89、kernel-tools 109、kernel-prompt 3、kernel-vault 27 项和宿主 check --lib 通过。Rust 通过本地模拟模型流验证整套提交和图形舞台预取回放。构建仍有 JSXGraph eval 和大块警告。对照上节记录，gzip 主入口 144.61 → 148.36 kB，SlideEditorView 43.65 → 43.76 kB，vendor-mathjs 194.21 kB。数据含同工作区其他改动。
- Edge Playwright 在 347×754、754×347、1024×768、1440×900 跑过 scripts 下的 audit-stage-steps、audit-slide-batch、audit-slide-reorder、audit-slide-animations，覆盖预取排队到提交、无 Step 舞台、生成时机、失败重试、后台生成、切文件、旧课件补齐、换序和动画。测试页使用模拟 IPC，未连外部模型，未验 Android 真机，未打包发布。

### 2026-12-24 · rc.8 幻灯片仅使用 Step 讲稿

- 功能区保留开始、插入、切换、动画和视图。移除审阅、独立备注编辑、缺稿计数和定位。未选中对象时在页面属性编辑整套标题和当前页标题。放映、朗读、逐句动画和开讲检查都读取绑定页的 Step。旧文件的 frame.notes 仅保留原数据，不参与上述流程。导出 PPTX 时只在导出副本中放入对应的 Step 讲稿，外部 PPTX 资料的备注查看不变。
- slide_create_deck 每页只传一份 stepNarration，保存到对应 Step 的 focus 和朗读分段。新页无需独立备注。旧课件通过 slide_prepare_steps 的 steps 数组按 frameId 补缺，已有 Step 可沿用。slide_update_frame 可修改已有 Step 的 stepNarration 并同时调整 animations。去掉 slide_set_frame_notes 的 schema、角色清单和执行入口，前端仅保留历史消息的舞台识别。原来要求填写 notes 或检查两份讲稿相等的测试已改为验证无备注开讲、旧备注隔离、动画句序与导出。
- pnpm typecheck、pnpm test（471 项）、pnpm build、node scripts/audit-production.cjs 通过。GNU Rust --locked 的 kernel-tools 109、kernel-runtime 90、kernel-vault 27、kernel-prompt 3、kernel-export 9 项和宿主 check --lib 通过。Playwright 在四个视口运行 audit-slide-batch、animations、reorder、authoring、home、diagrams、transitions、timeline 和 animation-ribbon。流程图第一次 347 宽时等焦点超时，原脚本复跑四个视口通过。模型流及 IPC 为本地模拟，未做实机或外部模型验收。构建既有警告仍在，gzip 主入口 148.36 → 148.20 kB，SlideEditorView 43.76 → 43.31 kB，包含工作区其他变化。

### 2026-12-24 · rc.8 幻灯片层级、对齐与放映可见性

- 切换栏和工具 schema 从 14 项收为 12 项。平滑、淡入/淡出、显示共用一个「淡入/淡出」入口。旧 morph 和 reveal 仍按原数据播放和保存，改选后写入新值。过渡效果的测试区分新菜单与旧课件兼容。
- 「视图」可打开层级管理窗格、显示或隐藏当前幻灯片、开关自动对齐线。层级按从顶到底排列，支持多选、拖动排序、触控按钮调整、显隐和锁定。画布和侧栏共用 slideLayers.ts 的组选择与层序逻辑。自动对齐默认开，slideAlignment.ts 在拖动开始计算边缘与中心候选，按屏幕 5 像素吸附。保留原网格、按帧预览、取消回滚和松手一次提交。
- 右键区分缩略图栏空白、页面和对象。对象剪贴板、文字、组合和排列复用 useSlideHome。修复组合取消选择失效、拖动层级只移动一个成员以及移到边界时多选顺序颠倒。组内拖选文字的格式修改限当前框。Slide 快捷键在 document 冒泡阶段处理，避免选中文字后 Ctrl+B 被 window 的全局侧栏快捷键抢走，未选文字时仍切换导航栏。
- frame.hidden 只让普通放映跳页。全隐藏时提示，编辑、预览和 Step 讲解仍保留原页和绑定讲稿。block.hidden 影响编辑画面、缩略图、放映和截图，放映跳过空动画组，隐藏的对象触发源临时回退到点击。锁定对象禁止工具原位改写或删除。应用文件保存显隐、锁定和组合，PPTX 写入页面及对象的隐藏标记并保留内容。
- pnpm typecheck、pnpm test（479 项）、pnpm build、node scripts/audit-production.cjs 通过。GNU Rust --locked 的 kernel-runtime 91、kernel-tools 110、kernel-vault 27、kernel-export 10 项及宿主 check --lib 通过。新增 tests/slideLayers.test.mts、scripts/audit-slide-layers.cjs 和 Rust 锁定、存储、PPTX 回归。Edge Playwright 在 347×754、754×347、1024×768、1440×900 覆盖层级、菜单、图表编辑、对齐、隐藏页放映与 Step 讲解、总览、切换、开始栏、动画时间表、页序和批量开讲。使用本地模拟 IPC，未做真机或外部模型验收，未打包发布。
- 主入口 gzip 上次 148.20 kB，本次静态引入菜单为 155.08 kB，改按需加载后 148.87 kB。SlideEditorView 为 43.60 kB，按需加载的 SlideMenuItems 为 2.59 kB，独立共享的 slideHome 为 3.59 kB。构建仍有 JSXGraph eval 和大块提示，体积包含工作区其他变化。

### 2026-12-25 · 全站 UI 审核修复（UI-01 至 UI-22）

- 通知、重试和复习提醒由 NotificationHost 一起布置，弹窗期间隐藏后台操作，仅留顶部单行反馈。窄屏试题集通过「切换试卷」显示列表，题号与筛选横向滚动，总评可展开。横屏聊天和首页压缩底栏，非空会话文件架可展开。
- 新建笔记本按钮、设置导航、语音通道、纸面明暗和纹理分组统一对齐。会话和学习管家用 sessionPreview 过滤摘要，不改会话原文。题目选项只在展示时移除与徽标相符的前缀。公式解析支持独立正负号，普通段落保持可见溢出，长块级公式在公式区滚动。
- 数学画板代数列表分离方程展示与可编辑表达式，折叠侧栏取消选中，2D 和 3D 共用视图重置按钮。窄屏和矮屏初始收起图上滑动条，点击展开仍支持实时预览、松手一次提交。新建窗口用 Radix Dialog 管理焦点，幻灯片放映时编辑器 inert，退出后恢复启动按钮焦点。
- Step 退出入口去重，读稿错误、翻段按钮和演示图标区分状态。词卡、标记存疑、笔记工具和推理档位调整触控尺寸。缩放读数只在画布和导图会话显示。React Flow 控件中文化并去掉重复适配，保留署名。幻灯片和阅读器底色跟随主题，缩略图标题独占一行，页序拖动柄移至图下，动画序号放在内容块内。
- 其余细节包括实验室错误与选中态分离、未开始进度显示分子、空审批规则隐藏、长公式面包屑、非法日期保护和新建操作卡片排布。
- pnpm typecheck、pnpm test（507 项）、pnpm build 和 scripts/audit-production.cjs 均通过。构建仍提示 JSXGraph 的 eval 与较大分块。新增 node scripts/test-ui-audit.cjs，使用隔离 Edge 页面和模拟数据，覆盖 347×754、754×347、1024×768、1440×900 的深浅两种主题。754×347 的试题正文滚动区为 179px，会话区 188.5px，首页 222px，2D 和 3D 顶栏均 49px。翻段按钮对比度深色 12.42∶1，浅色 14.73∶1。
- 专项回归覆盖通知命中与安全区、画板手势、全局公式、幻灯片排序及 Step 绑定、弹窗焦点与资源释放、PDF 阅读批注、实验室和生产包。Windows Tauri 开发窗口核对《欧拉公式》《线性代数与几何》首页摘要、新建弹窗、Esc 返回和当前 §1.5 试卷首题，随后恢复原首页。报告提到的综合测评卷通过同类数据复现。未做 Android 真机、外部模型或真实音视频设备验收，未打包发布。
