# 鲸鲸大学堂 功能审计与性能审计（仅列待改进点）

> **审计基准**：`5cebda7` + 当前工作区源码逐行核验
> **口径**：仅保留**当前仍真实存在、可定位、可验收的待改进项**，不含已修复项与现状综述。

---

## 第一部分：功能审计（待改进点）

### F1. 【P0】`deleteNotebook` 遗漏关键状态清理，Undo 可“复活”已删笔记本
- **位置**：`src/store/actions/notebookActions.ts:440-479`
- **问题**：删除当前激活笔记本时，未调用 `stopSpeaking()`，也未清空 `docUndoStack`、`docRedoStack`、`pendingApproval`、`pendingQuestion`、`socraticModalOpen`、`pendingTextAsk`、`selectedCardId`、`editingCardId`、`viewingMaterialId`、`dueSchedule`、`conciergeRunning`、`streamingAssistantId`、`activeSwarm`。
- **后果**：
  - 删完笔记本后按 `Ctrl+Z`，会把已删除笔记本的旧快照重新写回状态并落盘；
  - 删除期间正在播放的 TTS 不会停止，旧弹窗/审批卡/PDF 查看器会悬空残留。
- **改进**：抽取 `resetTransientNotebookState()` 与 `selectNotebook` 共用，确保切换/删除/新建路径清理口径一致。

### F2. 【P0】`createNewNotebook` 未冲洗待保存数据且未重置会话上下文
- **位置**：`src/store/actions/notebookActions.ts:396-438`
- **问题**：
  1. 替换 `doc` 前未调用 `await api.flushDocumentSaves()`，前一本最后 200ms 内的编辑可能丢失或晚到；
  2. 未调用 `stopSpeaking()`，也未重置 `viewMode`、`activeSessionId`、`docUndoStack`、`docRedoStack`、`viewingMaterialId`、`pendingApproval`、`pendingQuestion`、`selectedCardId`、`editingCardId`、`handover*`、`activeSwarm`。
- **后果**：从某个学习会话内新建笔记本后，`activeSessionId` 仍指向**上一本的会话 ID**。
- **改进**：先 `await api.flushDocumentSaves()`，再复用 F1 的状态重置函数，明确设置 `viewMode: 'hub'`、`activeSessionId: null`。

### F3. 【P0】导入/导出笔记本忽略保存失败返回值且重复落盘
- **位置**：`src/store/actions/notebookTransferActions.ts:19-60`、`src-tauri/src/lib.rs:1910-1928`
- **问题**：
  1. `exportNotebook` 调用 `await api.saveDocument(doc)` 后未检查返回值 `boolean`，也未在导出前 `flushDocumentSaves()`；
  2. `importNotebookFromFile` 在 Rust 端 `import_notebook_file` 已执行过 `set_document` 落盘，前端第 47 行又冗余调用 `await api.saveDocument(normalized)` 并**忽略返回值 `false`**，失败时仍继续 `listNotebooks()` + `selectNotebook()`；
  3. 导入时若磁盘空间不足或校验失败，错误反馈不一致。
- **改进**：
  - `exportNotebook` 改为 `await api.flushDocumentSaves()` 并校验 `const ok = await api.saveDocument(doc); if (!ok) throw ...`；
  - `importNotebookFromFile` 移除冗余二次 `saveDocument`（由 Rust `import_notebook_file` 单次原子完成），并校验切换结果。

### F4. 【P1】3 处原生 `window.confirm()` 阻塞主线程且破坏 WebView/主题体验
- **位置**：
  - `src/components/NoteEditorView.tsx:695`
  - `src/components/contextmenu/useAppContextMenuController.ts:259`
  - `src/components/contextmenu/AdditionalMenuItems.tsx:164`
- **问题**：`window.confirm()` 会同步阻塞 JS 线程、呈现不可控的原生系统弹窗外观（与 M3 主题割裂），在部分 Android WebView 环境还存在行为异常或误拦截风险。
- **改进**：统一替换为基于 `@radix-ui/react-dialog` 的异步 `confirmDialog({ title, description, destructive })` Promise 组件。

### F5. 【P1】学习计划提醒（Study Schedule）离线漏触达与边界缺陷
- **位置**：`src/store/actions/scheduleActions.ts:48-101`、`src/App.tsx:58-62`
- **问题**：
  1. 仅靠 `App.tsx` 内 30s `setInterval` 检查，窗口关闭或 Android 退后台时无法系统级提醒；
  2. `checkDueSchedules()` 每次只弹出第一条到期任务，多条同时到期时其余被静默压住无角标/队列提示；
  3. `new Date(s.nextRunAt).getTime() <= nowMs` 对非法日期（`NaN`）静默失效，且未提供异常修复；
  4. `dismissDueSchedule()` 顺延 15 分钟时未校验 `enabled` 状态；
  5. `triggerStudyScheduleNow()` 执行 `await startNewSession(...)` / `generateExamForSchedule(...)` 前未绑定目标 `notebookId`，期间若切换笔记本会跨本错建。
- **改进**：增加到期队列计数与失效日期兜底；绑定触发时的 `notebookId`；桌面/Android 规划接入系统通知（`tauri-plugin-notification`）。

### F6. 【P1】`speech_config.json` 非原子写盘 + 忽略写错
- **位置**：`src-tauri/crates/kernel-speech/src/lib.rs:301-306`
- **问题**：`save_config` 直接 `let _ = std::fs::write(&self.config_path, raw);`，崩溃/断电时可能导致语音配置损坏，且写失败完全无日志。
- **改进**：复用原子写函数（临时文件 + rename）并至少记录 `tracing::warn!` 或向前端透传错误。

### F7. 【P1】`VaultStore::save_notebook` 不清理已删除卡片的孤儿 `.md` 文件
- **位置**：`src-tauri/crates/kernel-vault/src/persistence.rs:107-124`
- **问题**：卡片删除或重排后，增量保存不会移除 `cards/` 与 `sessions/<sid>/cards/` 下已不在文档中的旧 `.md` 文件，也不会清理缓存条目；长期编辑会使磁盘目录与缓存持续累积垃圾。
- **改进**：保存时记录当前有效文件集合，清理不再引用的 `.md` 及对应内存缓存键；删除笔记本/会话时同步淘汰缓存。

### F8. 【P1】PDF 阅读器缺少关键学习能力（检索 / 大纲 / 旋转）
- **位置**：`src/components/MaterialViewerModal.tsx`
- **问题**：当前检索 `getOutline`、`getTextContent`、`rotation`/`rotate`、`searchQuery`/`findText` 均为 **0 命中**。面对百页教材 PDF 时，用户无法全文检索关键词、无法通过书签目录跳章、无法旋转扫描方向错误的页面。
- **改进**：基于现有 `pdfjs-dist` 补齐 `getOutline()` 目录侧栏、页内/全文检索（按页异步增量，带取消 token）及 90° 页面旋转状态持久化。

### F9. 【P1】题库与错题本缺少搜索、筛选与导出能力
- **位置**：`src/components/ExamBankView.tsx`、`src/components/WrongBookView.tsx`
- **问题**：两视图中 `filter`/`search`/`export`/`delete`/`undo` 相关代码合计仅 2 处，题量与错题积累后难以按科目/难度/掌握度/时间筛选、批量复习或导出打印。
- **改进**：补齐关键词搜索、状态/来源筛选 chips、错题一键导出 Markdown/PDF 打印视图，以及批量删除带撤销。

### F10. 【P1】Android 端 API 密钥明文文件存储
- **位置**：`src-tauri/crates/kernel-auth/src/secrets.rs`
- **问题**：Android 端无系统 Keyring，回退为应用私有目录下明文 `.secrets.json`（仅靠文件权限保护）。在设备备份或 Root 环境下存在密钥泄露风险。
- **改进**：接入 Android Keystore（AES-GCM 封装 DEK）或 `EncryptedSharedPreferences`，并在 `data_extraction_rules.xml` 中排除密钥文件出云端/ADB 备份。

### F11. 【P1】`embedded_python.rs` 超时后游离线程持续空转
- **位置**：`src-tauri/crates/kernel-tools/src/embedded_python.rs:34-47, 154-164`
- **问题**：`MAX_LIVE_EMBEDDED_PYTHON_WORKERS = 2` 限制了并发上限，但遇到死循环（如 `while True: pass`）超时 detach 后，旧线程仍持续跑满一个 CPU 核直到进程退出（平板明显发热耗电，且两次超时后内嵌 Python 会永久不可用直到重启）。
- **改进**：评估接入字节码/指令计数协作中断机制；短期在连续超时后明确向 UI 提示“Python 执行器需要重启”并限制重试。

### F12. 【P2】缺少 CI 门禁、Lint/Format 与 E2E 冒烟
- **位置**：仓库根目录（无 `.github/workflows/`、无 Biome/ESLint 配置、无 Clippy CI）
- **问题**：无自动化 PR 检查与端到端回归测试，多平台重构易引入构建或交互回归；`src-tauri/Cargo.toml:76` 的 `crate-type` 仍需手工在 Desktop MinGW（`rlib`）与 Android（`["staticlib", "cdylib", "rlib"]`）之间切换。
- **改进**：
  1. 在 `scripts/tauri.mjs` 按命令自动切换 `crate-type`；
  2. 补齐 GitHub Actions（Frontend `pnpm verify && pnpm build` + 主包 gzip 预算；Rust `cargo fmt --check && cargo clippy && cargo test --workspace`）；
  3. 用已安装的 `playwright-core` 固化 4 条 E2E 冒烟流程（建本、流式会话、开 PDF/数学画板、ZIP 导入导出）。

### F13. 【P2】M3 与排版残留缺口
- **位置与实测**：
  1. **亮色对比度未达 AA（4.5:1）**：Light `tertiary` `#b87b14` / `#faf9f6` = **3.39:1**；Light `mastery` `#3d7a5a` / `container-high` `#e7e9e4` = **4.16:1**；
  2. **微型 CJK 字阶**：仍有 **`text-jj-10` ×208、`text-jj-9-5` ×34**（集中于 `ChartDataEditors.tsx` 20、`MathBoard3DPanels.tsx` 16、`MainlineHall.tsx` 16、`MathBoardInspector.tsx` 13、`NoteEditorView.tsx` 10、`ChartBuilderModal.tsx` 10）；
  3. **硬编码状态彩阶残留 3 处**：`src/components/helpers.tsx:20`、`src/components/slide/SlideFrameStrip.tsx:61`、`src/components/slide/SlideOverview.tsx:81`；
  4. **iOS / PWA 安全区未预留**：`src/` 中 `env(safe-area-inset-*)` 为 0（当前仅 Android `MainActivity.kt` 有原生 inset 避让）。

### F14. 【P2】代码卫生与文档体量
- **位置**：
  - 剩余 **12 处 `as any`**（集中于 `src/utils/mathboard/engine.ts`、`MarkdownNotePreview.tsx`、`diagram/hydration.ts`）；
  - `HANDOVER.md`（**777.8 KB**）、`AGENTS.md`（**109.1 KB**）、`README.md`（**103.2 KB**）过于庞大，检索与 AI 上下文成本高。
  - 多个超大源码文件亟待按职责拆解：前端 `chartOptions.ts`（100.4 KB）、`engine.ts`（72.1 KB）、`sendPromptAction.ts`（68.3 KB）、`MathBoardView.tsx`（63.5 KB）、`markdownCompletions.ts`（52.6 KB）、`sessionActions.ts`（51.2 KB）、`equationInput.ts`（50.5 KB）；Rust `src-tauri/src/lib.rs`（76.1 KB）、`schemas.rs`（71.4 KB）、`dispatch_stage.rs`（64.1 KB）、`turn.rs`（63.2 KB）、`dispatch_mathboard.rs`（55.7 KB）。

### F15. 【P3】DNS Rebinding 理论窗口
- **位置**：`src-tauri/crates/kernel-tools/src/web_search.rs`
- **问题**：DNS 校验与 `reqwest` 建连之间仍存在极短重绑定窗口。
- **改进**：通过 `reqwest::Client::builder().resolve(host, validated_addr)` 固定已校验 IP。

---

## 第二部分：性能审计（待改进点）

### P1. 【P0】未启用 Anthropic Prompt Caching + 全量 50 工具 Schema 成本爆炸
- **位置**：`src-tauri/crates/kernel-llm/src/anthropic.rs`、`src-tauri/crates/kernel-tools/src/schemas.rs`
- **实测证据**：
  - `anthropic.rs` 中 `cache_control` / `ephemeral` 出现次数：**`0`**；
  - `schemas.rs` 含 **50 个工具定义 / 71.4 KB UTF-8 / 56,241 字符**（估算约 **~15,622 tokens**）。
- **影响**：每次 LLM 请求（含同一回合内每次 tool call 循环）都重复发送 ~15.6K 工具 schema + ~3–5K system prompt/skills。一节 10 轮、每轮 2.5 次请求的课程约重复发送 **~490K 静态输入 tokens**，显著推高成本与 TTFT。
- **改进**：
  1. 在 `anthropic.rs` 给稳定 `system` 前缀与 `tools` 末尾加 `cache_control: { "type": "ephemeral" }`，严格保持前缀字节级稳定；
  2. 核对并按当前角色与活跃舞台裁剪实际发给 LLM 的 `tools` 数组；
  3. 用 `telemetry` 已有的 `cacheReadTokens` / `cacheHitPct` 验证多轮命中率 ≥ 75%。

### P2. 【P0】`import_notebook_file` 同步阻塞 Tokio 异步线程（最高 128 MB ZIP / 256 MB 解压）
- **位置**：`src-tauri/src/lib.rs:1910-1923`
- **问题**：`read_notebook_input_bytes`、`notebook_document_from_zip` 与 `store_imported_notebook` 全部在 `async fn` 内直接同步执行（无 `spawn_blocking`）。导入含大附件 PDF 的笔记本 ZIP 会长时间卡死 Tokio worker 线程，影响并发 SSE/TTS/IPC。
- **改进**：将读取、解压校验、落盘整体迁入 `tokio::task::spawn_blocking`。

### P3. 【P0】TTS/ASR 磁盘缓存无限增长 + 朗读段全量并发预合成
- **位置**：`src-tauri/crates/kernel-speech/src/lib.rs:313-354, 452, 587-588`、`src/store/actions/speechActions.ts:462-471`
- **问题**：
  1. `cache/speech/asr` 与 `cache/speech/tts` 只统计 `total_bytes`，**没有任何容量上限或 LRU/TTL 自动淘汰**；长期使用后缓存会在平板/桌面无限膨胀；
  2. `speechActions.ts` 的 `requestClip` 按需预合成若缺乏并发度上限，长讲稿连续触发时会产生多路并发 TTS 请求，用户中途跳过/暂停时造成带宽与配额浪费，且第 467 行静默吞错。
- **改进**：
  1. 给 `kernel-speech` 增加磁盘上限（如默认 200 MB，按 mtime/LRU 淘汰至 80%）；
  2. 前端对 TTS 预取限制并发窗口为 **最多提前 1–2 段**，并在 `stopSpeaking()` / 切页时用 `AbortController` 或 generation 标记放弃未播放段的排队请求。

### P4. 【P1】主 JS 包与按需重依赖仍有显著瘦身空间
- **实测产物**：
  - `dist/assets/index-eOpJ2jjK.js`：**1,185.4 KB raw / 349.2 KB gzip**（首屏关键路径，无 `manualChunks` 拆分）
  - `dist/assets/echarts-DBja_ZyM.js`：**1,108.9 KB raw / 372.2 KB gzip**（全量 `import('echarts')`）
  - `dist/assets/world-DXrcjxWg.json`：**986.6 KB raw / 277.9 KB gzip**
  - `dist/assets/scalarExpr-57yoRz6g.js`：**658.3 KB raw / 190.5 KB gzip**（`mathjs`）
  - `dist/sprites/*.png`：**709.7 KB**（8 张 PNG，启动即全量预加载）
  - `dist/pdfjs/cmaps/`：**1,140.4 KB**（169 个 bcmap）
- **改进**：
  1. `vite.config.ts` 配置 `manualChunks` 拆分稳定 vendor（`react`、`radix`、`katex`、`zustand`），避免小版本发版重解析 1.2 MB 主包；
  2. `echarts` 改用 `echarts/core` 按实际用到的图型/组件注册（预计省 ~150–220 KB gzip）；
  3. `public/sprites/*.png` 转为 WebP/AVIF（预计省 ~400–520 KB，降低首屏解码与内存）；
  4. `world.json` 替换为简化 TopoJSON（预计省 ~700 KB raw）；
  5. 审视 `mathjs` 是否可用轻量表达式求值器替代热路径，减小 `scalarExpr` chunk。

### P5. 【P1】长列表无虚拟化（`content-visibility` 仅 1 处，虚拟化库 0）
- **位置**：全 `src/`（对话记录、侧栏多会话、题库/错题本、图表数据编辑长表）
- **问题**：无虚拟滚动依赖，`content-visibility` 全项目仅 **1 处**；长会话与大题库 DOM 节点数随内容线性膨胀，引发滚动掉帧与切视图卡顿。
- **改进**：优先在历史消息项、题库/错题卡片、会话列表项增加 `content-visibility: auto; contain-intrinsic-size: 0 96px;`；超长列表进一步评估 `@tanstack/react-virtual`。

### P6. 【P1】大 PDF 跨 IPC 全量 Base64 编解码造成内存尖峰
- **位置**：`src-tauri/crates/kernel-vault/src/materials.rs:73-396`
- **问题**：Base64 膨胀 +33%，叠合 Rust `Vec<u8>` → Base64 `String` → JSON IPC → JS `String` → `atob` → `Uint8Array` → `pdfjs` `dataCopy` 多份拷贝，30 MB PDF 瞬时峰值可超过 150–200 MB（Android WebView 易 OOM）。
- **改进**：改为 Tauri v2 二进制 `tauri::ipc::Response` 返回 raw bytes，或通过受控自定义协议支持 Range Request，让 `pdf.js` 按页按需拉取。

### P7. 【P1】`docUndoStack` / `docRedoStack` 内存占用过高
- **位置**：`src/store/actions/documentActions.ts:53, 75, 93`
- **问题**：各保留最多 30 份完整 `CanvasDocument`（合计最多 **60 份**全量文档快照，包含全部会话与 Step 历史）。
- **改进**：改为仅入栈当前激活会话的可编辑切片（`stageData`），或增加序列化字节预算动态裁栈，长期改用 `immer` patches。

### P8. 【P1】侧栏 / 数学画板 `width` 过渡与 `.react-flow__node` `filter` 过渡
- **位置**：
  - `src/styles/index.css:755`（`.jj-drawer-desktop`）
  - `src/styles/index.css:823`（`.jj-math-sidebar`）
  - `src/styles/index.css:809-811`（`.react-flow__node-companionFocus { transition: transform ..., filter 180ms ease }`）
- **问题**：过渡 `width` 会在 220ms 内持续触发右侧画布（ReactFlow / MathBoard / ECharts）逐帧布局重算；`filter` 过渡迫使节点持续离屏光栅化。
- **改进**：窄屏改 `translateX` 覆盖抽屉；宽屏锁定内容宽度并在 `transitionend` 后再通知画布 `resize()`；将节点 `filter` 过渡改为 `opacity` / 预设阴影层。

### P9. 【P1】`MathMarkdown` 长回复流式解析仍重跑全文切分
- **位置**：`src/components/MathMarkdown.tsx`
- **问题**：虽已有 LRU 缓存，但每次流式刷新仍对完整 `content` 重新执行正则块切分、表格解析与 HTML 拼接（仅公式命中缓存，Markdown 扫描仍随长度线性累加）。
- **改进**：按已闭合的 `\n\n` 与代码块围栏将历史段落稳定化（仅对尾部正在增长的块重新调用 `renderMarkdownWithKatex`）。

### P10. 【P2】`composerDraft` 存于全局 store
- **位置**：`src/store/actions/documentActions.ts:124`
- **问题**：每次击键都会产生新的顶层 store 状态引用，造成所有相关 selector 每次输入都被唤醒比较。
- **改进**：将编辑态草稿下沉至 `UnifiedComposer` 本地 state + 模块级 `Map<sessionId, string>`（或按 session 防抖回写）。

### P11. 【P2】`tokio` 启用 `features = ["full"]` 冗余特性
- **位置**：`src-tauri/Cargo.toml:36`
- **问题**：拉入未使用的 Tokio 模块，拖慢跨平台构建并增大二进制与 Android `.so` 体积。
- **改进**：按实际使用的子集显式声明 feature。

### P12. 【P2】`config.rs` 缺少 `sync_all()` 与 `prefetch.rs` 缺少命中率观测
- **位置**：`src-tauri/crates/kernel-runtime/src/config.rs:144-161`、`src-tauri/crates/kernel-runtime/src/prefetch.rs`
- **问题**：
  1. `atomic_write_persistence` 未 `file.sync_all()`，极端掉电仍可能出现新旧状态不一致；
  2. 后台预取 `tokio::spawn` 若取消率高会静默浪费大量 token，但缺少 `consumed / started` 命中率统计与自适应退避。
- **改进**：在 `telemetry` 中记录预取命中率；若连续未命中则临时抑制投机预取。

---

## 执行优先级总表

| 优先级 | 编号 | 改进项 | 核心收益 |
| --- | --- | --- | --- |
| **P0** | P1 | `anthropic.rs` Prompt Caching + 按角色裁剪工具 Schema | 静态输入成本 ↓ 75%–90%，TTFT 显著下降 |
| **P0** | F1 + F2 | `deleteNotebook` / `createNewNotebook` 状态重置与 `flushDocumentSaves` | 消除 Ctrl+Z 复活已删笔记本与跨本会话串号 |
| **P0** | F3 + P2 | `import_notebook_file` 迁入 `spawn_blocking` + 去重复落盘 + 校验返回值 | 消除大 ZIP 卡死异步运行时与静默保存失败 |
| **P0** | P3 | TTS/ASR 缓存 LRU 上限 + 预合成窗口限流（1–2 段） | 防止平板磁盘爆满与并发请求浪费 |
| **P1** | F4 | 3 处 `window.confirm()` 替换为 M3 Radix 确认框 | 消除线程阻塞与 Android WebView 兼容隐患 |
| **P1** | F6 + F7 | `speech_config.json` 原子写 + `VaultStore` 孤儿 `.md` 清理 | 杜绝配置损坏与目录/缓存垃圾累积 |
| **P1** | P4 + P5 + P6 | `manualChunks` / `echarts/core` / WebP 立绘 / `content-visibility` / 二进制 PDF IPC | 降低首屏解析、滚动掉帧与 Android OOM 风险 |
| **P1** | P7 + P8 + P9 | Undo 切片化 + 去 `width`/`filter` 过渡 + 流式段落增量渲染 | 降低多会话内存与交互掉帧 |
| **P1** | F8 + F9 + F10 + F11 | PDF 检索/目录/旋转、题库/错题筛选导出、Android Keystore、Python 超时中断 | 补齐核心学习能力与移动端安全/耗电短板 |
| **P2** | F5 + F12 + F13 + F14 + P10–P12 | 提醒队列/通知、CI & `crate-type` 自动化、亮色 AA 对比度 & `<11px` 字阶、文档与大文件拆分、`tokio` 裁剪、`composerDraft` 下沉、预取命中率 | 工程长期稳定性与可维护性 |
| **P3** | F15 | `web_search.rs` 固定已校验 DNS IP | 封堵理论 DNS Rebinding 窗口 |
