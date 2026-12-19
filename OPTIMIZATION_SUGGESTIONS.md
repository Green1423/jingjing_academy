# 鲸鲸大学堂（jingjing_academy）优化建议

> **审计基准**：`2.0.0-beta.14`（commit `4f1b91b`）  
> **范围**：前端包体积与渲染性能、状态管理与流式更新、文档持久化与 IPC、Rust Kernel 与 Tauri 配置、代码组织、测试/CI 与仓库卫生  
> **与现有文档的关系**：动效与视觉规范已在 `UI_MOTION_SUGGESTIONS.md`、`DESIGN_SYSTEM.md` 中覆盖，架构对比见 `DSH_COMPARISON.md`；本文档聚焦 **性能、稳定性、持久化、构建体积、可维护性与工程化**。

---

## 0. 执行摘要（TL;DR）

当前项目功能完整度高、模块化意识不错（Rust 已拆分为 10 个 `kernel-*` crate，生产代码 `unwrap()`/`expect()` 控制得非常干净，前端单元测试 46/46 全绿），但在 **2.0 快速迭代中积累了几个高杠杆瓶颈**，投入产出比最高的 5 项如下：

| 优先级 | 问题 | 实测证据 | 预期收益 |
| --- | --- | --- | --- |
| **P0** | 主 JS Bundle 被 `pdfjs-dist` + worker 等静态引入污染 | `dist/assets/index-BucilOlx.js` **3,309.2 KB raw / 998.2 KB gzip**，内含 `WorkerMessageHandler` ×4、`pdfjsWorker` ×4 | 首屏 JS 体积有望下降 **40%–60%**，冷启动解析显著提速 |
| **P0** | 36 个文件全量订阅 `useAcademyStore()` + 流式逐 token `set()` | 38 处无 selector 订阅；`sendPromptAction.ts` 每个 `text-delta`/`reasoning-delta` 直接触发全量 `set()` | 消除打字、流式回复、遥测刷新时的全树无效重渲染 |
| **P0** | `save_notebook` 全量重写 + 无防抖/合并 + 吞错 + 阻塞 Tokio 线程 | `src/api/kernel.ts` 仅串行不合并且吞错；`documents.rs:57` 用 `let _ =` 忽略写盘错误；全后端 `spawn_blocking` 为 **0** | 避免丢数据、卡 UI/异步运行时，减少 90%+ 冗余写盘（尤其保护 Android 闪存） |
| **P1** | 缺少 `[profile.release]`、`Cargo.toml` 手动切换 `crate-type`、`tokio` 全特性 | `src-tauri/Cargo.toml` 无 release 优化段；手动改 `rlib` / `["staticlib","cdylib","rlib"]` | 缩小多平台安装包、加快构建、避免 Android 打包漏改 |
| **P1** | 缺少 Lint / Format / CI 自动化门禁 | 无 `.github/`、无 ESLint/Biome/Prettier/Clippy 配置；`package.json` 无 `lint`/`typecheck` 脚本 | 降低 2.0 高频迭代回归风险 |

---

## 1. 现状亮点（建议保持）

在列问题前先确认已经做得很好的地方，避免重构时丢失：

- **Rust 生产代码异常安全控制良好**：`src-tauri/src/lib.rs` 非测试代码中 `unwrap()`/`expect()` 为 **0**；整个 `src-tauri/crates/` 生产代码合计仅 **10 处**（`turn.rs` 3、`dispatch_mathboard.rs` 3、`embedded_python.rs` 2、`web_search.rs` 1、`kernel-prompt/src/lib.rs` 1）。
- **XSS/富文本防护意识强**：`MathMarkdown.tsx` 的 KaTeX 使用 `trust: false`；`MarkdownNotePreview.tsx` 的 `markdown-it` 设置 `html: false`；`diagram/hydration.ts` 的 Mermaid 设置 `securityLevel: 'strict'` 与 `suppressErrorRendering: true`；SVG 有 `svgSanitize.ts`。
- **Mermaid / ECharts / Stage 视图已做部分懒加载**：`SessionView.tsx` 已对 6 个舞台组件使用 `React.lazy`；`mermaid`、`echarts` 与 `elk`/`cytoscape`/`cynefin` 等已拆成独立 chunk。
- **核心逻辑单测执行极快**：`pnpm test` 运行 `tests/*.test.mts`，**46/46 通过，耗时 170 ms**；`src-tauri/src/lib.rs` 有一半篇幅（line 1276 起）是集成测试。
- **多端兼容考虑周到**：例如 `rustpython-vm` 开启 `threading` 规避 Android bionic TLS key 上限；`pdfEngine.ts` 将 worker 内联以规避 Android WebView 对 `.mjs` MIME 的拒绝。

---

## 2. P0：首屏包体积与懒加载

### 2.1 断开 `visualRender.ts` 的静态重依赖链（最关键）

**实测数据**：
- `dist/` 总体积：**17.49 MB**（`assets/` 14.07 MB，`pdfjs/` 2.73 MB）
- 主入口 chunk `dist/assets/index-BucilOlx.js`：**3,309.2 KB raw / 998.2 KB gzip**
- 在主入口 JS 中直接命中：
  - `WorkerMessageHandler` ×4
  - `pdfjsWorker` ×4
  - `katex-mathml` ×1

**根因链路**：
```text
App.tsx
 └─ useAcademyStore.ts
     ├─ store/actions/sendPromptAction.ts:16  (静态 import fulfillVisualInspectRequest)
     └─ store/actions/conciergeActions.ts:12  (静态 import fulfillVisualInspectRequest)
         └─ utils/visualRender.ts:1-3,10
             ├─ import { hierarchy, tree } from 'd3-hierarchy'
             ├─ import { domToCanvas } from 'modern-screenshot'
             ├─ import { ... } from '@/utils/pdfEngine'
             │   ├─ import * as pdfjsLib from 'pdfjs-dist'
             │   └─ import * as pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs'
             └─ import { renderMathBoardForInspect } from '@/utils/mathboardInspect'
```

即使启动后完全不打开 PDF 或视觉检查，浏览器/WebView 也必须先下载并解析整套 PDF.js 引擎与 worker。

**优化方案**：
1. 在 `sendPromptAction.ts` 和 `conciergeActions.ts` 中，仅在真正处理 `visual-inspect` 请求时动态导入：
   ```ts
   const { fulfillVisualInspectRequest } = await import('@/utils/visualRender');
   ```
2. 在 `visualRender.ts` 内部，将 `pdfEngine`、`modern-screenshot`、`d3-hierarchy`、`mathboardInspect` 改为按分支动态 `import()`（保留 `pdfEngine.ts` 内部将 worker 挂载到 `globalThis.pdfjsWorker` 的逻辑，**不破坏 Android WebView 兼容性**）。
3. 在 `App.tsx` 中补齐低频视图/弹层的 `React.lazy`（目前只有 `MaterialViewerModal` 和 `SettingsView` 是懒加载）：
   - 视图：`ExamBankView`、`WrongBookView`、`NewNotebookView`
   - 弹层：`NoteEditorModal`、`CreateResourceModal`、`SocraticQuestionModal`、`OnboardingTour`
4. 检查 `vite.config.ts`：当前没有任何 `build.rollupOptions.output.manualChunks` 配置。建议将稳定大库拆为独立 chunk（如 `react`、`katex`、`xyflow`），提高增量更新时的缓存命中率，并在构建时输出 chunk 报告（可用 `rollup-plugin-visualizer` 定期体检）。

### 2.2 `src/styles/index.css` 拆分（204.8 KB）

**现状**：`src/styles/index.css` 顶部直接引入了：
```css
@import "tailwindcss";
@import "katex/dist/katex.min.css";
@import "@xyflow/react/dist/style.css";
```
导致 `dist/assets/index-*.css` 达到 **204.8 KB raw**（`katex` 563 处、`react-flow` 159 处、`md-sys-color` 661 处）。

**建议**：
- `@xyflow/react/dist/style.css` 仅在画布/导图视图（`CanvasWorkspace.tsx` / `MindmapView.tsx`）中引入，随着懒加载一起下沉。
- 若需优化 KaTeX CSS，可评估按需保留 `.woff2` 字体格式（移除旧浏览器 `.ttf`/`.woff` 冗余，确认目标 WebView 版本均支持 woff2）。

### 2.3 静态资源压缩

- `public/sprites/*.png`：8 张鲸鱼娘立绘合计约 **710 KB**（单张 87–91 KB），且在 `App.tsx:49-55` 启动时全量预热。转为 **WebP/AVIF** 通常可缩减 50%–75% 体积且不影响透明通道与帧切换速度。
- `src/assets/geo/world.json`：**986.6 KB**（已通过 URL 异步加载，未进主 JS）。若只需要粗略地理底图，可用 `topojson-client` 或简化几何精度压缩至 100–250 KB。
- `src-tauri/icons/app-icon-source.png`：**2,305.7 KB**。建议移出主源码包或仅保留压缩后的源文件，减小 git 克隆体积。

---

## 3. P0：React 渲染性能与 Zustand 订阅治理

### 3.1 全量订阅 `useAcademyStore()` 导致的重渲染雪崩

**实测**：全项目有 **36 个文件（38 处调用）** 使用无 selector 的 `useAcademyStore()`，包括：
- `App.tsx`、`TopBar.tsx`、`Sidebar.tsx`、`TelemetryBar.tsx`、`UnifiedComposer.tsx`
- `SessionView.tsx`（2 处）、`ModelAndEffortControls.tsx`（2 处）、`CanvasWorkspace.tsx`、`ChatDrawer.tsx`、`CompanionAvatar.tsx`
- `StepAutoController.tsx`、`StepControlBar.tsx`、`ExamStageView.tsx`、`FlashcardStageView.tsx`、`NoteEditorView.tsx`、`MaterialViewerModal.tsx`、`SettingsView.tsx` 等

这意味着：**composer 每输入一个字符（`setComposerDraft`）、流式每吐出一个 token、toast 弹出或任何无关字段变化，都会触发几乎整棵组件树的重渲染。**

**建议**：
1. 全面改用原子 selector 或 Zustand v5 的 `useShallow`：
   ```ts
   import { useShallow } from 'zustand/react/shallow';
   const { viewMode, activeSessionId } = useAcademyStore(
     useShallow((s) => ({ viewMode: s.viewMode, activeSessionId: s.activeSessionId })),
   );
   ```
2. 将高频易变状态从主 `doc` / 顶层 store 中隔离：
   - `composerDraft` 下沉为 `UnifiedComposer` 本地状态（或独立轻量 store / 按 sessionId 的 ref+debounce 同步）。
   - 流式输出中的临时文本缓冲（`streamingText` / `streamingReasoning`）与已落盘的 `doc.sessions[*].messages` 解耦。

### 3.2 流式 Delta 缺少帧级合批（`rAF` Batching）

**现状**：`src/store/actions/sendPromptAction.ts:581-629` 中，`reasoning-delta` 和 `text-delta` 每收到一个 SSE chunk 就立即调用 `set((s) => ...)`，并重建 `thinkingTurns`、`messages` 数组与 `timeline` 数组。

**叠加效应**：`MathMarkdown.tsx:50-51` 使用 `useMemo(() => renderMarkdownWithKatex(content ?? ''), [content])`，每个 token 都会对**整条累积消息**重跑全量正则解析 + `katex.renderToString`，流式长回复总复杂度呈 `O(N²)`。

**建议**：
1. **引入 `requestAnimationFrame`（或 32–50ms 节流）合批器**：将同一帧内到达的多个 `text-delta` / `reasoning-delta` 字符串拼接后只触发一次 `set()`，在 `tool-started` / `turn-completed` / `error` 时立即 flush。
2. **流式 Markdown 增量/分段渲染**：将已闭合的段落（按 `\n\n` 或代码块围栏切分）用 `React.memo` 固定住，只对最后一个“正在增长的块”重新调用 `renderMarkdownWithKatex` 与 KaTeX。
3. **抽离 `MathMarkdown` 的 `React.memo`**：同时检查 `MathMarkdown.tsx` 中的 `useEffect`（第 53–62 行），在流式阶段如果消息不含图/画板围栏，跳过 DOM 扫描 `hydrateDiagramBlocks` / `hydrateMathBoardBlocks`（或只在内容真正出现围栏标记时挂 effect）。

### 3.3 Undo/Redo 内存占用优化

**现状**：`src/store/actions/documentActions.ts:53,75,93` 中，`docUndoStack` 和 `docRedoStack` 各保留最多 **30 份完整 `CanvasDocument` 快照**（合计最多 60 份，包含所有会话、卡片、思维导图、幻灯片与 Step 历史）。

**风险**：在多会话大笔记本场景（尤其是 Android Pad WebView）下内存占用会迅速膨胀。

**建议**：
- 短期：将上限调低为按字节估算的预算，或只保存“当前激活会话的 `stageData` + 共享元数据”（而不是全量 `doc`），非活动会话不重复进栈。
- 长期：引入轻量 patch（如 `immer` `produceWithPatches`）或按操作类型记录逆操作。

---

## 4. P0：持久化、IPC 与数据安全

### 4.1 `save_document` 缺少防抖/合并且静默吞错

**现状链路**：
1. `src/store/actions/documentActions.ts:55,77,96`：每次 `mutateDocument` / `undo` / `redo` 都无防抖地调用 `void api.saveDocument(bumped)`。
2. `src/api/kernel.ts:377-391`：`saveDocument` 用 `saveDocumentChain` 严格串行化每一次 IPC 调用，**但没有“最新覆盖（coalescing）”**——快速编辑 30 次会排队发送 30 次整份文档 IPC 并执行 30 次全量写盘。
3. `src/api/kernel.ts:384-386`：`catch (err) { console.error(...) }` 静默吞掉保存失败。
4. `src-tauri/crates/kernel-runtime/src/documents.rs:57-58`：
   ```rust
   let _ = self.vault.save_notebook(&doc);
   *self.document.write().await = doc;
   ```
   **静默忽略写盘错误并继续更新内存态**！一旦遇到磁盘已满、权限异常或杀软锁文件，后端仍向前端返回 `Ok(())`，导致用户以为已保存、重启后内容丢失。

**建议**：
1. **前端合并写入调度器**：维护 `pendingDoc: CanvasDocument | null` 与定时器（如交互编辑 debounce 250ms，切视图/关闭窗口/`pagehide` 立即 flush），在途写入完成后如果 `pendingDoc` 存在，只写最新一份。
2. **错误向上透传**：`set_document` 返回 `Result<(), String>`，`save_document` 失败时前端显示非阻塞告警条（复用现有 `RetryBanner` 或 Toast），并标记“有未保存变更”状态，提供一键重试。

### 4.2 `VaultStore::save_notebook` 的三重写放大

**现状**：`src-tauri/crates/kernel-vault/src/persistence.rs:78-143` 每次保存都会：
1. 遍历 `doc.cards` 对每张卡片执行 `atomic_write`（临时文件 + rename）；
2. 遍历**所有会话**的 `stage_data.cards`，再次逐张 `atomic_write` 到 `sessions/<sid>/cards/<cid>.md`；
3. 用 `serde_json::to_string_pretty(doc)` 写出包含全部 `card.markdown` 的 `canvas.json`（内容**冗余存了 2–3 份**）；
4. 每次都读取并重写 `notebooks.json`。

当笔记本积累 10 个会话 × 20 张卡时，单次保存就是 **200+ 次临时文件创建与原子 rename**。

**建议**：
1. **脏检测 / 内容哈希缓存**：在 `VaultStore` 内存里维护 `(path -> blake3/sha256 或内容长度+hash)`，只对真正变化的 `.md` 文件执行 `atomic_write`；并清理已删除卡片对应的孤儿 `.md` 文件。
2. **消除 `canvas.json` 与 `.md` 的双写**：
   - 选项 A：写 `canvas.json` 时清空/跳过 `card.markdown`（保留结构与元数据），加载时从 `.md` 回填（需保留向后兼容迁移逻辑）。
   - 选项 B：正式版改用紧凑 JSON `serde_json::to_vec`（减少 25%–40% 体积与序列化耗时），仅在导出/调试时 pretty print。
3. **`notebooks.json` 仅在变更时写**：只有当 `title` 改变、新增笔记本或距离上次更新 `updated_at` 超过阈值（如 5–10 秒）时才重写索引。

### 4.3 全后端缺少 `tokio::task::spawn_blocking`

**实测**：整个 `src-tauri/` 中 `spawn_blocking` 出现次数为 **0**。  
所有 `std::fs::*`（全量保存、文件导入读取、目录遍历、ZIP 导出）以及 `serde_json` 大文档序列化均在 Tokio 异步 worker 线程上同步执行。

**建议**：
- 在 `kernel-runtime/src/documents.rs`、`src-tauri/src/lib.rs` 中将大文件 I/O、ZIP 打包/解压、全量 `save_notebook`/`load_notebook` 包装进 `tokio::task::spawn_blocking`。
- 同时避免在持有 `RwLock` 写锁期间执行磁盘 I/O。

---

## 5. P1：Rust Kernel、Tauri 配置与多端构建

### 5.1 补齐 `[profile.release]` 优化配置

**现状**：`src-tauri/Cargo.toml` 没有任何 `[profile.release]` 段，全部使用 Cargo 默认值（未开 LTO、未开 strip、未调 `codegen-units`）。

**建议**（可根据编译耗时与安装包体积权衡）：
```toml
[profile.release]
opt-level = "s"       # 或 3（偏重运行时性能）；移动/桌面安装包通常推荐 "s" 或 3
lto = "thin"          # 显著减小二进制体积并提升跨 crate 内联，编译开销远小于 "fat"
codegen-units = 1     # 提高优化质量
strip = "symbols"     # 剥离符号表，显著减小可执行文件/APK .so 体积
```

### 5.2 消除 `crate-type` 手动切换注释

**现状**：`src-tauri/Cargo.toml:74-76`：
```toml
# Desktop MinGW debug builds use `rlib` to stay within PE 65535 DLL export ordinal limit.
# Restore `["staticlib", "cdylib", "rlib"]` when running `pnpm tauri android build`.
crate-type = ["rlib"]
```
每次切换 Desktop 与 Android 构建都要手工改 `Cargo.toml`，极易忘记或误提交。

**建议**：
- 在 `scripts/tauri.mjs` 中根据参数（`android build` / `ios build` / `dev`）自动化处理，或使用 Cargo target / 单独的 wrapper crate（或 feature / build script / 独立 `Cargo.toml` override）消除手工改动。

### 5.3 裁剪 `tokio` 依赖特性

**现状**：`src-tauri/Cargo.toml:36` 使用 `tokio = { version = "1", features = ["full"] }`。  
`full` 会引入未必用到的 `io-std`、`signal`、`process`、`test-util`、`rt-multi-thread` 等特性，增加多平台（尤其 Android NDK）编译时间与体积。

**建议**：按实际使用的特性显式声明（如 `rt-multi-thread`, `macros`, `sync`, `time`, `fs`, `io-util`, `net`, `process`），逐步收缩验证。

### 5.4 审视 `tauri.conf.json` 中的 `--no-proxy-server`

**现状**：`src-tauri/tauri.conf.json:23` 配置了：
```json
"additionalBrowserArgs": "--no-proxy-server --proxy-bypass-list=<-loopback>;localhost;..."
```
虽然能避免本地 IPC 受异常系统代理干扰，但 `--no-proxy-server` 会强制 WebView2 **无视所有系统代理**（可能影响需走企业/校园代理加载外链图片的用户）。建议实测是否仅靠 `--proxy-bypass-list`（不加 `--no-proxy-server`）即可满足 `ipc.localhost` 与 `localhost` 绕过需求。

### 5.5 增强 `src-tauri/src/lib.rs` 错误/日志可观测性

- 55 个 IPC 命令集中注册且大部分逻辑内联在 `lib.rs`（2,628 行，生产代码 1,275 行 + 测试 1,352 行）。建议按域拆分 `src-tauri/src/commands/*.rs`（如 `auth.rs`、`vault.rs`、`materials.rs`、`export.rs`、`runtime.rs`），把集成测试移至 `src-tauri/tests/`，降低单文件认知负荷。
- 引入 `tracing-subscriber`（按 env/debug 分级，可选写滚动日志文件到应用数据目录）以便排查用户在桌面端/Android 上的问题。

---

## 6. P2：大文件拆分与代码可维护性

以下文件体积已明显偏大，建议在下次功能改动时顺手按职责拆分（遵循“改动时渐进拆解，不做大爆炸重写”）：

### 6.1 前端 Top 10 大文件

| 文件 | 大小 | 建议拆分方向 |
| --- | ---: | --- |
| `src/utils/diagram/chartOptions.ts` | 100.4 KB | 按图表类别拆分为 `cartesian.ts`、`distribution.ts`、`geo.ts`、`relation.ts`、`special.ts` 等 |
| `src/utils/mathboard/engine.ts` | 72.1 KB | 拆分板面生命周期、图元创建、交互/拖拽、主题应用、快照序列化 |
| `src/store/actions/sendPromptAction.ts` | 67.4 KB | 拆分流式事件处理器、重试/续写逻辑、工具副作用应用、Turn 收尾与统计 |
| `src/components/MathBoardView.tsx` | 63.5 KB | 拆分工具栏、画布宿主、快捷键/手势 hooks、导出对话框 |
| `src/utils/markdownCompletions.ts` | 52.6 KB | 将静态补全词条数据独立为 JSON/数据模块，保留匹配逻辑 |
| `src/store/actions/sessionActions.ts` | 51.2 KB | 拆分会话 CRUD、切换/水合、分支与教学任务同步 |
| `src/utils/mathboard/equationInput.ts` | 50.5 KB | 拆分词法/正则解析、方程分类、JSXGraph spec 生成 |
| `src/components/MaterialViewerModal.tsx` | 47.2 KB | 拆分 PDF 视图、文本/Markdown 预览、批注工具栏、侧边缩略图 |
| `src/components/NoteEditorView.tsx` | 43.1 KB | 拆分编辑器 toolbar、大纲侧栏、分屏滚动同步 hook |
| `src/components/CreateResourceModal.tsx` | 40.6 KB | 拆分 2×2 菜单面板、文件导入表单、各类型创建表单 |

### 6.2 Rust Top 7 大文件

| 文件 | 大小 | 建议拆分方向 |
| --- | ---: | --- |
| `src-tauri/crates/kernel-tools/src/lib.rs` | 138.0 KB | 拆出工具注册表、参数解析、公共响应构建、角色权限过滤 |
| `src-tauri/crates/kernel-runtime/src/sessions.rs` | 71.8 KB | 拆出会话状态迁移、Step 历史归属、思维导图 ID 修复 |
| `src-tauri/crates/kernel-tools/src/schemas.rs` | 71.4 KB | 按工具域拆分 schema 定义或改用 `serde`/JSON 文件内嵌 |
| `src-tauri/crates/kernel-runtime/src/turn.rs` | 67.5 KB | 拆出单步执行循环、工具批处理、SSE 转发、收尾持久化 |
| `src-tauri/crates/kernel-tools/src/dispatch_stage.rs` | 64.1 KB | 按舞台类型拆为 `canvas` / `mindmap` / `note` / `slide` 子模块 |
| `src-tauri/crates/kernel-tools/src/dispatch_mathboard.rs` | 55.7 KB | 拆出 2D 对象增删改、3D 场景指令、表达式校验 |
| `src-tauri/crates/kernel-vault/src/models.rs` | 48.4 KB | 按领域拆分 `notebook.rs`、`session.rs`、`stage.rs`、`exam.rs`、`migration.rs` |

---

## 7. P1/P2：工程化、测试与文档治理

### 7.1 补齐静态检查与 CI

目前仓库无 `.github/workflows/`，也无 ESLint / Biome / Prettier / Clippy 配置，`package.json` 只有 `dev` / `build` / `test` / `preview` / `tauri`。

建议新增最小闭环：
1. **`package.json` 脚本**：
   - `"typecheck": "tsc --noEmit"`
   - `"lint": "biome check src tests"`（或 ESLint，推荐 Biome：零配置、毫秒级、同时覆盖 lint + format）
   - `"check:rust": "cargo clippy --manifest-path src-tauri/Cargo.toml --workspace --all-targets"`
2. **GitHub Actions workflow**（PR / push 触发）：
   - Job 1（Frontend）：`pnpm install --frozen-lockfile` → `pnpm typecheck` → `pnpm test` → `pnpm build`
   - Job 2（Rust）：`cargo fmt --check` → `cargo clippy` → `cargo test --workspace`
   - 可选：在 CI 中加一条 bundle size 守卫（例如主 JS chunk > 1.5 MB raw 或 > 500 KB gzip 时告警/失败）。

### 7.2 补齐关键路径测试

目前 `tests/*.test.mts` 有 46 个纯工具函数单测（覆盖布局、分支、重试、TTS 降级等，质量不错），但缺少：
- **Store / 状态机集成测试**：`mutateDocument` / `undo` / `redo`、`saveDocument` 合并与失败回退、流式 `rAF` 批处理。
- **Vault 持久化回归测试**：验证只改单张卡片时不重写未变更文件、磁盘错误正确向上返回、损坏/半写入文件恢复。
- **组件冒烟 / E2E**：结合已安装的 `playwright-core`，固化 3–5 条关键用户流程（启动建本、打开会话、切换舞台、打开 PDF/数学画板、导出/导入 ZIP）。

### 7.3 文档体量收敛（仓库与 AI 上下文健康）

**现状**：
- `HANDOVER.md`：**755.6 KB**
- `AGENTS.md`：**107.0 KB**
- `README.md`：**98.6 KB**

超大根文档会导致：
- 人类开发者难以快速定位最新约定；
- AI 编程助手读取 `AGENTS.md` / `HANDOVER.md` 时消耗极高 token，容易混入已过期的历史设计决策（`README.md` 中甚至已出现 `*(以下为历史设计记录...)*` 标注）。

**建议**：
1. 拆分历史归档到 `docs/archive/`：
   - `HANDOVER.md` 仅保留当前版本状态与最近 2–3 个迭代；历史章节按版本迁入 `docs/archive/handover-2.0-alpha.md` 等。
   - `README.md` 精简为产品介绍、架构概览、快速开始、构建说明；更新日志迁入 `CHANGELOG.md`。
   - `AGENTS.md` 精简为 **<= 15–20 KB** 的硬规则、构建命令与目录导航，详细子系统约束下沉到对应目录的说明或 `docs/`。

---

## 8. 推荐落地路线图

### 第一阶段：快速止血（1–2 天，收益最大）
1. 断开 `visualRender.ts` 的静态重依赖链，将 `pdfEngine` 等改为动态 `import()`；补齐 `App.tsx` 低频视图/弹层 `React.lazy`；将 XYFlow CSS 移出全局 `index.css`。
2. 在 `src/api/kernel.ts` 为 `saveDocument` 增加 latest-wins 合并 + debounce + 错误透传；在 `documents.rs:57` 移除 `let _ =` 并改用 `tokio::task::spawn_blocking`。
3. 在 `src-tauri/Cargo.toml` 补齐 `[profile.release]`。

### 第二阶段：体验跃升（3–5 天）
4. `sendPromptAction.ts` 增加流式 `rAF` 批处理；`MathMarkdown.tsx` 加 `React.memo` 与流式分段渲染。
5. 将核心高频组件（`App`、`TopBar`、`Sidebar`、`SessionView`、`UnifiedComposer`、`TelemetryBar`、`ChatDrawer`、`CanvasWorkspace`）的 `useAcademyStore()` 迁移为原子 selector / `useShallow`，并将 `composerDraft` 下沉。
6. 为 `VaultStore::save_notebook` 增加脏检测、紧凑 JSON（或消除双写）与 `notebooks.json` 节流写入。

### 第三阶段：长期稳健（1–2 周）
7. 接入 Biome/ESLint + Clippy + GitHub Actions CI + bundle size 预算检查。
8. 自动化 `scripts/tauri.mjs` 的 Desktop/Android `crate-type` 切换，裁剪 `tokio` features。
9. 渐进拆分超大文档（`HANDOVER.md` / `AGENTS.md` / `README.md`）与 Top 超大源码文件，补充压缩后的 WebP 立绘与 Playwright 冒烟脚本。
