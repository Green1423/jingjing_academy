# 鲸鲸大学堂：性能、功能与围栏设计复审（`rc.5` / `c9f58e1`）

> **审计基准**：`2.0.0-rc.5`（commit `c9f58e1`；工作区干净；`pnpm test` **67/67 通过**）
> **口径**：仅列**当前 `c9f58e1` 仍真实存在且已逐行核验的待改进点**；“围栏设计”同时覆盖 **Markdown/图表/数学画板代码围栏** 与 **安全/权限/角色/工作流围栏**。

---

## 一、围栏设计审计

### A. Markdown / 图表 / 数学画板代码围栏

#### G1. 【HIGH】`diagram/kinds.ts` 裸调 `encodeURIComponent` 遇到孤立代理项直接崩溃
- **位置**：`src/utils/diagram/kinds.ts:25`
- **问题**：`mathboardEmbed.ts:79-89` 已用 `encodeSource()` 替换孤立 UTF-16 surrogate 防止 `URIError`，但 `diagramPlaceholderHtml()` 仍直接写 `encodeURIComponent(source)`。若模型输出或导入文本含孤立代理项，整个 `MathMarkdown` / `MarkdownNotePreview` 渲染将直接抛错崩溃。
- **改进**：抽公共 `safeEncodeFenceSource(source)` 复用至 `diagram/kinds.ts` 与 `mathboardEmbed.ts`。

#### G2. 【HIGH】TTS 降级正则只删了围栏标记，没删围栏正文（把 JSON/Mermaid 当讲稿念出）
- **位置**：`src/utils/mathSpeech.ts:131`
- **问题**：`.replace(/```[a-zA-Z0-9_-]*\n?/g, ' ')` 仅移除了反引号和语言标签，保留了整段 `mathboard` / `echarts` / `mermaid` JSON 正文，导致降级朗读时逐字播报花括号、引号、键名与坐标数组。
- **改进**：先按围栏类型整块替换/摘要（如 `mathboard` → 「此处是一幅数学画板图示」，`mermaid` → 「此处是一幅流程图」，`chart`/`echarts` → 「此处是一幅数据图表」，普通代码块 → 「此处是一段代码示例」），再处理剩余正文。

#### G3. 【HIGH】`MathMarkdown.tsx` 围栏正则与 CommonMark / `MarkdownNotePreview` 行为分裂
- **位置**：`src/components/MathMarkdown.tsx:290-304`
- **问题**：使用 `/```([^\n]*)\n([\s\S]*?)```/g`：
  1. 不支持 **4+ 反引号嵌套围栏** 与 **`~~~` 波浪线围栏**，也不要求闭合行独占行首——只要代码块正文里出现 ```` ``` ```` 就会被提前腰斩；
  2. **流式未闭合围栏裸露**：AI 正在输出 ` ```mathboard ` / ` ```echarts ` / ` ```mermaid ` 尚未闭合时，raw JSON/Mermaid 直接暴露在界面上，且正文里的 `$` 会被 KaTeX 错解析成乱码公式；
  3. 围栏代码块与表格仍硬编码 `border-white/10`、`border-white/15`（`lines 301, 359, 367, 375`），**浅色暖纸模式下边框几乎不可见**。
- **改进**：改用轻量逐行状态机解析围栏（记录围栏字符 `` ` `` / `~` 与开启长度 `>= 3`）；流式未闭合的 `mathboard`/`mermaid`/`chart` 围栏直接渲染为「正在生成图示…」占位卡而非 raw JSON；边框全部改为 `border-[var(--md-sys-color-outline-variant)]`。

#### G4. 【HIGH】`MarkdownNotePreview.tsx` 静态引入 Hydration、每击键重建实例、大纲与任务列表围栏缺陷
- **位置**：`src/components/MarkdownNotePreview.tsx:7, 171, 187-194, 202-216`
- **问题**：
  1. **静态引入 `hydrateDiagramBlocks`**（`line 7, 210`），未像 `MathMarkdown.tsx` 那样先检查 DOM 是否含 `[data-jj-diagram]` 再动态 `import()`；
  2. **每次 `content` 变化都重建 `createMarkdownRenderer()`**（`line 203`），笔记编辑器实时打字时反复初始化 `markdown-it` 插件与规则；
  3. `extractMarkdownOutline`（`line 171`）用 `/^\s*(```|~~~)/` 翻转 `inFence`，**未匹配围栏字符与反引号数量**；嵌套围栏（如 4 反引号包 3 反引号或 ```` ``` ```` 包 `~~~`）会导致大纲状态机反转，把正文吞掉、把代码注释 `# xxx` 错当标题；
  4. `enhanceTaskLists`（`lines 187-194`）用正则直接替换渲染后的 HTML 字符串，可能误伤 `<code>` / `<pre>` 内出现的字面 `<li>[x] `。
- **改进**：单例化 `markdown-it` renderer；`hydrateDiagramBlocks` 改为存在占位节点时动态导入；`extractMarkdownOutline` 改用同款逐行围栏长度状态机；任务列表改为 `markdown-it` core/token 规则而非 HTML 正则替换。

#### G5. 【MEDIUM】三类可视化围栏缺少字节/数量配额、Schema 校验与局部容错
- **位置**：`src/utils/diagram/hydration.ts:165, 192-198`、`src/utils/mathboardEmbed.ts:112, 194-211`、`src/utils/diagram/kinds.ts:25`
- **问题**：
  1. **无单块大小上限 & 无单文档/单消息最大实例数上限**：异常输出可把数百 KB JSON URI-encode 进 DOM 属性 `data-jj-source`，或一次挂载数十个 JSXGraph/ECharts/Mermaid 实例卡死 Android WebView；
  2. `hydration.ts:165` `JSON.parse(source)` 后未校验 `spec` 是否为非空普通对象、是否含有效 `spec.type`（对比 `mathboardEmbed.ts:43` 做了校验）；
  3. `hydration.ts:196` `new ResizeObserver(() => chart.resize())` **无 `rAF` 节流**，拖拽窗口/侧栏每帧同步重绘 SVG；
  4. `mathboardEmbed.ts:194-211` 的独立 `createRoot` 子树没有局部 ErrorBoundary。
- **改进**：统一设 `MAX_FENCE_SOURCE_BYTES`（如 64 KB）与单视图最大并发/总实例上限（超限降级为折叠源码/点击展开）；为 `hydration.ts` 补齐 `spec` 结构校验与 `rAF` 合并 resize；为 `MathBoardFence` 包裹局部 ErrorBoundary。

---

### B. 安全、权限、角色与工作流围栏

#### G6. 【HIGH】`permissions.rs`（`rc.5` 补丁后）仍残留绕过与高误报
- **位置**：`src-tauri/crates/kernel-tools/src/permissions.rs:134-156, 185-199, 244`
- **问题**：
  1. **Shell 首词检查可被前缀绕过**（`FullAccess` 下无确认放行）：`env rm file`、`cmd /c del file`、`powershell -c "Remove-Item x"`、`/bin/rm file`、`busybox rm file`、`FOO=1 rm file` 均绕过 `first` token 匹配；
  2. **Python 静态检查可被别名导入绕过**：`from os import remove; remove(...)`、`from shutil import rmtree; rmtree(...)`、`from pathlib import Path; Path("x").unlink()`、`importlib.import_module`、`__import__`、`eval`/`exec` 均未命中；
  3. **高误报导致审批疲劳**：`"open("` 子串匹配会误伤只读 `open("data.csv")` 甚至注释/字符串内的 `"open("`；`"\\\\"` 会误伤普通 Windows 转义路径字符串；`"../"` 也会误伤普通文本里的相对写法。
- **改进**：将启发式分类器明确降级定位为「辅助提示」，对 `run_python` 改用轻量 AST/import 识别（至少识别 `from X import Y` 与写模式 `open(..., "w"/"a"/"x")`）；将命令拆分至子命令/管道段后再判定首词。

#### G7. 【HIGH】`kernel-tools/src/lib.rs` `ToolRole` 策略仍为 fail-open
- **位置**：`src-tauri/crates/kernel-tools/src/lib.rs:251-284`
- **问题**：
  1. `ToolRole::Teacher => true` 与 `ToolRole::ConciergeAcademic => true` 均 fail-open，后续新增工具会自动越权暴露；
  2. `ToolRole::StepFollowup` 仍未禁用 `run_command`、`run_python`、`swarm_dispatch`、`web_fetch`、`schedule_study_task`、`delete_study_schedule`、`notebook_update_overview` 等全局副作用工具；
  3. `ToolRole::TeachingBranch` 仍未禁用 `schedule_study_task`、`delete_study_schedule`、`notebook_update_overview` 等全局笔记本状态工具。
- **改进**：全部角色切换为显式 allowlist（fail-closed），按最小权限收窄追问分支与教学支线。

#### G8. 【HIGH】`read_tools.rs:462`（`notebook_read_state`）漏修了批注路径穿越与大小上限
- **位置**：`src-tauri/crates/kernel-tools/src/read_tools.rs:343-353, 462-470`
- **问题**：`rc.5` 修复了 `dispatch_read.rs:126`，但漏掉了 `read_tools.rs:462` 同样直接拼接 `ann_dir.join(format!("{}.json", src.id))`（无文件名校验、无 `canonicalize` 边界检查、无字节上限）；此外 `target_sid` 找不到时静默回落全景模式，`s.title.contains(target_sid)` 在重名/包含时静默取第一个。
- **改进**：抽取公共 `read_source_annotations_safe()` 供 `dispatch_read.rs` 与 `read_tools.rs` 共用；`target_sid` 无匹配或多匹配时返回明确提示。

#### G9. 【HIGH】`kernel-skills/src/lib.rs` 残留 3 个边界问题
- **位置**：`src-tauri/crates/kernel-skills/src/lib.rs:145-149, 210-308`
- **问题**：
  1. `read_skill_source` 仅对最后一级 `file_path` 调用 `symlink_metadata`，未对 `root` 及祖先目录做 `canonicalize` + `starts_with` 约束；
  2. `load()` 每次都调用 `self.list()` **全盘重扫 6 个根目录**并解析全部 frontmatter；
  3. `parse_skill_markdown` 的 `rest.find("\n---")` 在 YAML 多行 `description` 含 `---` 行时会提前截断；`render_skill_content` 仍向模型暴露宿主机绝对路径 `base_dir`。
- **改进**：补齐规范化边界检查、目录扫描缓存（按 mtime 或定向加载）、整行分隔符解析。

#### G10. 【MEDIUM】`dispatch_schedule.rs` / `dispatch_branches.rs` / `dispatch_exec.rs` / `secrets.rs`
- `dispatch_schedule.rs:39-42, 66-117`：`userRequested` 仍由模型自证，可绕过防骚扰限流；无 `title`/`topic`/`scheduleLabel` 长度上限与单本总任务数上限；
- `dispatch_branches.rs:102-125`：未校验传入的 `skills` 是否真实存在于 `SkillRegistry` 且允许 `model_invocable`；
- `dispatch_exec.rs:161`：`kill_on_drop` 只杀直接子进程，超时后孙进程树仍可能残留；`embedded_python.rs` 超时 detach 线程仍可能空转耗电；
- `kernel-auth/src/secrets.rs`：Android 端 `.secrets.json` 仍为明文回退，未接入 Android Keystore / `EncryptedSharedPreferences`；
- `web_search.rs`：理论 DNS Rebinding 窗口（未 `.resolve()` 绑定已校验 IP）。

---

## 二、性能审计（`rc.5` 仍存在的待改进项）

| 优先级 | 问题 | 实测依据 / 位置 | 建议 |
| --- | --- | --- | --- |
| **P0** | **未启用 Anthropic Prompt Caching** + 50 工具 schema 重复计费 | `anthropic.rs` `cache_control` = **`0`**；`schemas.rs` **50 工具 / 56,241 字符 ≈ 15.6K tokens/次** | 为稳定 `system` 与 `tools` 末尾加 `cache_control: ephemeral`，按角色裁剪工具 schema |
| **P0** | **`import_notebook_file` 同步阻塞 Tokio 线程** | `src-tauri/src/lib.rs:1910-1923`（最高 128 MB ZIP / 256 MB 解压未进 `spawn_blocking`） | 整体迁入 `tokio::task::spawn_blocking` |
| **P0** | **TTS/ASR 磁盘缓存无上限 + 预合成无并发窗口限制** | `kernel-speech/src/lib.rs` 仅统计 `total_bytes`，无淘汰/上限；`speechActions.ts:462-471` 无窗口并发限制 | 增加 200 MB LRU/mtime 淘汰；预取限制提前 1–2 段并随 `stopSpeaking` 取消 |
| **P1** | **主包与按需重资产体积** | `index-*.js` **`1,189.4 KB raw / 350.5 KB gzip`**（无 `manualChunks`）；`echarts` **`1,108.9 / 372.2 KB`**（未切 `echarts/core`）；`world.json` **`986.6 / 277.9 KB`**；`scalarExpr` **`658.3 / 190.5 KB`**；`sprites/*.png` **`709.7 KB`** | 补 `manualChunks`、`echarts/core` 按需、TopoJSON、WebP 立绘 |
| **P1** | **长列表无虚拟化** | `content-visibility` 仅 **1 处**；虚拟化库 **0** | 历史消息/题库/错题/会话加 `content-visibility: auto; contain-intrinsic-size: 0 96px;` |
| **P1** | **大 PDF Base64 跨 IPC 内存尖峰** | `kernel-vault/src/materials.rs` | 改用 `tauri::ipc::Response` 二进制字节或自定义 Range 协议 |
| **P1** | **Undo 栈存最多 60 份全量 `CanvasDocument`** | `src/store/actions/documentActions.ts:53,75,93` | 改为会话切片 / 字节预算 / patches |
| **P1** | **布局/滤镜过渡动画** | `index.css:755,823`（`width`）、`index.css:809-811`（`filter`） | 窄屏改 `translateX`，宽屏 `transitionend` 后再 resize；去 `filter` 过渡 |
| **P2** | **`composerDraft` 全局 store + `tokio` `full` + `MarkdownNotePreview` 重复建实例** | `documentActions.ts:124`、`src-tauri/Cargo.toml:36`、`MarkdownNotePreview.tsx:203` | 草稿下沉本地、`tokio` 裁剪、`markdown-it` 单例 |
| **P2** | **`prefetch.rs` 缺少命中率统计** | `src-tauri/crates/kernel-runtime/src/prefetch.rs` | 记录 `consumed / started`，低命中时自动抑制 |

---

## 三、功能与体验审计（`rc.5` 仍存在的待改进项）

| 优先级 | 问题 | 精确位置 / 实测证据 | 建议 |
| --- | --- | --- | --- |
| **P1** | **3 处原生 `window.confirm()` 阻塞主线程** | `NoteEditorView.tsx:695`、`useAppContextMenuController.ts:259`、`AdditionalMenuItems.tsx:164` | 统一替换为 M3 Radix 异步确认弹窗 |
| **P1** | **`VaultStore` 不清理已删卡片的孤儿 `.md` 文件** | `kernel-vault/src/persistence.rs:107-124` | 保存时回收不再引用的 `.md` 及缓存键 |
| **P1** | **`speech_config.json` 与日志缺少统一失败感知** | `kernel-speech/src/lib.rs:301-306` | 检查错误记录与用户可见反馈（`atomic_write` 已部分落地） |
| **P1** | **学习计划提醒离线漏触达 + 多条压制 + `NaN` 静默 + 未绑 `notebookId`** | `scheduleActions.ts:48-101`、`App.tsx:58-62` | 接入系统通知、到期队列角标、非法日期修复、绑定触发 `notebookId` |
| **P1** | **PDF 阅读器缺检索 / 目录 / 旋转 / 页码续读** | `MaterialViewerModal.tsx` | 补 `getOutline`、分页异步检索、90° 旋转、续读位置 |
| **P1** | **题库与错题本缺筛选 / 搜索 / 重练 / 导出** | `ExamBankView.tsx`、`WrongBookView.tsx` | 补筛选 chips、隐藏答案重练、标掌握、导出打印 |
| **P1** | **开发者心智泄漏 + 系统指令代用户发言 + 首启引导重** | `TelemetryBar.tsx`、`UnifiedComposer.tsx`、`CommandApprovalCard.tsx`、`ExamBankView.tsx:48-53`、`NotebookHubView.tsx:121-125`、`OnboardingTour.tsx` | 默认隐藏 `tok/s`/沙箱盾牌/`/compact`；审批白话优先；内部指令移入隐藏字段；引导精简至 ≤ 3 步并加 AI 连通引导 |
| **P1** | **M3 亮色对比度与微型中文字阶** | Light `tertiary` **3.39:1**、`mastery/container-high` **4.16:1**；`text-jj-10` ×208、`text-jj-9-5` ×34；3 处硬编码彩阶（`helpers.tsx:20`、`SlideFrameStrip.tsx:61`、`SlideOverview.tsx:81`）；缺 `env(safe-area-inset-*)` | 压深亮色状态色、抬升 `<11px` CJK 字阶、清零最后 3 处彩阶、预留 safe-area |
| **P2** | **CI / `crate-type` 自动化 / 类型与文档卫生** | 无 `.github/workflows/`；`Cargo.toml:76` 手动切换 `crate-type`；**12 处 `as any`**；`HANDOVER.md` **777.8 KB** / `AGENTS.md` **109.1 KB** / `README.md` **103.2 KB** | 补 CI + Biome + Clippy + Playwright 冒烟；自动化 `crate-type`；文档归档拆分 |

---

## 四、建议立即优先处理的 Top 8

1. **`anthropic.rs` Prompt Caching + 按角色裁剪 50 工具 schema**（成本与 TTFT 最大杠杆）
2. **`G1 + G2 + G3 + G4` 围栏一体化治理**（修复 `diagram/kinds.ts` surrogate 崩溃、TTS 念 JSON、嵌套/未闭合流式围栏、`MarkdownNotePreview` 动态导入与单例）
3. **`G8` `read_tools.rs:462`** 补齐 `notebook_read_state` 批注路径边界与大小上限
4. **`G7` `ToolRole` 切换为 fail-closed allowlist**，收窄 `StepFollowup` 与 `TeachingBranch`
5. **`import_notebook_file` 迁入 `spawn_blocking`** + **TTS/ASR 缓存 LRU 上限与预取限流**
6. **G6 `permissions.rs` Python/Shell 绕过补强 + 降误报**（去掉 `"open("` 误报，识别 `from ... import ...` 与命令前缀包装）
7. **G5 围栏字节/实例上限 + `hydration.ts` Schema 校验 & `rAF` ResizeObserver + `MathBoardFence` 局部 ErrorBoundary**
8. **3 处 `window.confirm()` 替换** + **`VaultStore` 孤儿 `.md` 清理**
