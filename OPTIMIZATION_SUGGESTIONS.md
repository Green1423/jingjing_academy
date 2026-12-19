# 鲸鲸大学堂（jingjing_academy）全面优化审计报告

> **审计基准**：`2.0.0-rc.1`（commit `dbcf032`，含 `355f3c2` 重构；上一版审计基准为 `beta.14` / `4f1b91b`）
> **审计覆盖**：前端包体积与渲染、状态与流式更新、内存/事件泄漏、文档持久化与并发安全、Rust/Tauri 安全与 I/O、LLM Token 与 Prompt Caching、多端构建（Desktop/Android）、无障碍与代码卫生、测试/CI 与文档治理
> **配套文档**：动效与视觉规范见 `UI_MOTION_SUGGESTIONS.md`、`DESIGN_SYSTEM.md`；架构对比见 `DSH_COMPARISON.md`。本文聚焦 **稳定性、数据安全、性能、成本、安全加固与工程化**。

---

## 0. `beta.14 → rc.1` 复审进展对比

`rc.1`（`355f3c2`）已经落地了上一轮报告中多项高杠杆改进，实测效果非常显著：

| 指标 | `beta.14`（初审） | `rc.1`（复审） | 变化 |
| --- | ---: | ---: | --- |
| 主入口 JS（raw） | `3,309.2 KB` | **`1,178.6 KB`** | **-64.4%** |
| 主入口 JS（gzip） | `998.2 KB` | **`347.9 KB`** | **-65.1%** |
| 全局 CSS（raw） | `204.8 KB` | **`190.1 KB`** | **-7.2%**（已移出 XYFlow CSS） |
| `pdfEngine` 分包 | 污染主包 | **`1,690.9 KB` 独立异步 chunk** | 已隔离 |
| 无 selector 的 `useAcademyStore()` | 36 文件 / 38 处 | **仅剩 1 处** | **-97.4%** |
| 流式 Delta 合批 | 逐 token `set()` | **`rAF` 帧级合批已上线** | 已改善 |
| `save_document` 队列与报错 | 串行不合并、吞错 | **`documentSaveQueue` + `setSaveErrorListener`** | 已改善 |
| `set_document` 异步 I/O | 同步阻塞 + `let _ =` | **`spawn_blocking` + 错误透传** | 已改善 |
| `[profile.release]` | 缺失 | **已补齐 `opt-level=3 / thin LTO / strip`** | 已完成 |
| 单文件测试拆分 | `lib.rs` / `kernel-tools` 等偏胖 | `lib.rs` `97.7 → 76.1 KB`、`kernel-tools/lib.rs` `138.0 → 26.9 KB`、`sessions.rs` `71.8 → 37.1 KB` | 显著清爽 |

> **当前工作区提示**：审计时存在 3 个未提交修改：`src-tauri/Cargo.toml`（`crate-type` 切换）、`src-tauri/crates/kernel-speech/src/edge_tts.rs`、`src-tauri/gen/android/app/src/main/java/com/jingjing/academy/MainActivity.kt`。

---

## 1. 复审新发现的“高优先级清单”速览

| 优先级 | 分类 | 问题 | 精确位置 |
| --- | --- | --- | --- |
| **P0** | 并发/数据安全 | `set_document` 在 `spawn_blocking` 后存在 **TOCTOU 覆盖竞态** | `src-tauri/crates/kernel-runtime/src/documents.rs:19-67` |
| **P0** | 数据安全 | `flushDocumentSaves()` **全仓库 0 调用**（未挂载 `pagehide`/`visibilitychange`） | `src/api/kernel.ts:402` |
| **P0** | 异步阻塞/吞错 | `kernel-runtime` 仍有 **11+ 处同步 `let _ = self.vault.save_notebook(...)`** | `documents.rs:95`、`materials.rs:85,108`、`pin.rs:133,139`、`sessions.rs:680,685,821,826,888,893` |
| **P0** | 数据安全/磁盘 | `config.json` 与 `telemetry.json` 非原子写 + 吞错；`telemetry_log_path` 无轮转上限 | `src-tauri/crates/kernel-runtime/src/config.rs:74-85,126-133` |
| **P0** | 写放大/性能 | `VaultStore::save_notebook` 仍存在 **三重写放大**（全量 `.md` + 冗余 `canvas.json` + `notebooks.json`） | `src-tauri/crates/kernel-vault/src/persistence.rs:78-143` |
| **P1** | 内存/事件泄漏 | `SettingsView` 异步 Tauri `listen()` 存在**卸载竞态导致的永久监听泄漏** | `src/components/SettingsView.tsx:83-98` |
| **P1** | LLM 成本/延迟 | **未启用 Anthropic Prompt Caching**（`cache_control` 0 命中），工具 schema 高达 `71.4 KB` | `kernel-llm/src/anthropic.rs`、`kernel-tools/src/schemas.rs` |
| **P1** | 渲染性能 | 流式 `MathMarkdown` 仍对整条累积消息执行 `O(N²)` 全量解析与 KaTeX 渲染 | `src/components/MathMarkdown.tsx:46-47` |
| **P1** | 依赖/体积 | 未使用依赖 **`fflate`**（`src/`、`tests/`、`scripts/` 均为 0 引用） | `package.json` |
| **P1** | 内存 | `docUndoStack` / `docRedoStack` 仍各存 30 份完整 `CanvasDocument`（最多 60 份） | `src/store/actions/documentActions.ts:53,75,93` |
| **P1** | 安全加固 | Android 端 `.secrets.json` 为应用私有目录明文 JSON（无 Android Keystore 加密） | `src-tauri/crates/kernel-auth/src/secrets.rs` |
| **P1** | 工程化/CI | 无 `.github/workflows/`、无 Lint/Format/Clippy 配置、无 `typecheck`/`lint` 脚本 | 仓库根目录、`package.json` |

---

## 2. 已验证做得很好的部分（复审确认无需担忧）

避免后续改动误删这些成熟设计：

- **ZIP 导入防护扎实**（`src-tauri/src/lib.rs:777-1821`）：已有 `MAX_BUNDLE_BYTES`（128 MB）、`MAX_BUNDLE_UNCOMPRESSED_BYTES`（256 MB）、`MAX_BUNDLE_ENTRY_BYTES`（64 MB）、`MAX_BUNDLE_ENTRIES`（4096）、`MAX_CANVAS_JSON_BYTES`（16 MB）与 bounded 读取。
- **SSRF 防护完整**（`kernel-tools/src/web_search.rs:158-197,574-595`）：屏蔽 `localhost`/回环/内网/链路本地、禁跟重定向、每次重试均重新校验 DNS，并受硬总超时预算约束。
- **CSP 与富文本防护到位**：`MathMarkdown.tsx` 使用 `trust: false`；`MarkdownNotePreview.tsx` 设置 `html: false`；Mermaid 设置 `securityLevel: 'strict'` + `suppressErrorRendering: true`；`mathboard/engine.ts:1448` 已专门绕开 JSXGraph `functiongraph` 的 `eval`/`new Function` 以兼容无 `'unsafe-eval'` 的 CSP。
- **Blob URL 回收规范**：`audio.ts`、`imageCompress.ts`、`exportBoard.ts`、`MathBoardViewHelpers.ts` 均有对应的 `URL.revokeObjectURL`。
- **异常与类型卫生干净**：非测试 Rust 代码 `unwrap()`/`expect()` 合计仅 **10 处**（`src-tauri/src/lib.rs` 为 **0**）；前端 `@ts-ignore` / `@ts-expect-error` 为 **0**，空 `catch {}` 为 **0**。
- **无障碍基础良好**：全项目已有 **219 处** `aria-label`/`role=`；`src/styles/index.css:947` 已支持 `prefers-reduced-motion: reduce`。
- **`tauri-plugin-fs` 确实在使用**（`src-tauri/src/lib.rs:827,868,2071`，用于 Android `content://` URI 读写），**不要误删**。
- **Android Gradle 配置合理**（`src-tauri/gen/android/app/build.gradle.kts`）：`usesCleartextTraffic = "false"`（仅 debug 为 true）、release 开启 `optimization { enable = true }` 与 ProGuard、签名配置未入库。
- **测试基线健康**：`pnpm test` 运行 `tests/*.test.mts`，**46/46 通过（~170 ms）**（且 `rc.1` 新增了 `documentSaveQueue.test.mts`）。

---

## 3. P0：数据安全、并发竞态与磁盘可靠性

### 3.1 `set_document` 异步写盘后的 TOCTOU 覆盖竞态

**位置**：`src-tauri/crates/kernel-runtime/src/documents.rs:19-67`
**问题**：
1. 第 20 行读取 `live_rev` / `view_changed` 后释放读锁；
2. 第 62–63 行 `await spawn_blocking(...)`（在 Android 闪存上可能耗时数百毫秒）；
3. 第 66 行无条件执行 `*self.document.write().await = doc;`。

如果写盘期间刚好有 **AI Turn 提交了新 Step** 或 **切换了笔记本/会话**，旧的 `doc` 快照会在写完后覆盖内存里更新的 `self.document`！

**修复方案**：
- 给 `set_document` 加一层专用 `save_gate: tokio::sync::Mutex<()>` 串行化提交，或在写锁内二次校验：
  ```rust
  let mut live = self.document.write().await;
  let same_view = live.id == doc.id && live.active_session_id == doc.active_session_id;
  if same_view && doc.revision >= live.revision {
      *live = doc;
  }
  ```
- 如果并发期间 `live` 已经切换到别的视图或更新了 revision，甚至应避免把过期快照落盘覆盖新文件（通过 `save_gate` 在锁外仅序列化、持锁校验版本后落盘更彻底）。

### 3.2 `flushDocumentSaves()` 全仓库 0 调用 + 失败后无自动重试

**位置**：`src/api/kernel.ts:384-404`、`src/api/documentSaveQueue.ts:16-77`
**问题**：
1. `rc.1` 导出了 `flushDocumentSaves()`，但全 `src/` 没有任何 `pagehide`、`beforeunload`、`visibilitychange` 调用它；在 `delayMs: 40` 窗口内关闭窗口/切后台（Android 被杀进程）会丢最后一次修改。
2. `documentSaveQueue.ts` 在 `write` 抛错后，所有等待方返回 `false`，但不会把失败的 `job.value` 留在待重试槽位；如果用户看到错误提示后释放了空间却没有再做一次编辑，内存中修改不会自动重存。

**修复方案**：
1. 在 `App.tsx` 启动 effect 中注册 `pagehide`、`visibilitychange`（`document.visibilityState === 'hidden'`）与 `beforeunload`，调用 `void api.flushDocumentSaves()`；切笔记本/导出 ZIP/删除会话前也显式 `await api.flushDocumentSaves()`。
2. 为 `documentSaveQueue` 增加 `retryPending()` 或保留 `lastFailedValue`，配合 `RetryBanner`/Toast 提供“立即重试保存”按钮。
3. 考虑将交互编辑 `delayMs` 从 `40ms` 提高到 `200–300ms`（拖拽滑块/连续输入场景减少 Android 闪存写入频率），由 `flushDocumentSaves()` 兜底重要时机。

### 3.3 `kernel-runtime` 剩余 11+ 处同步阻塞写盘与 `let _ =` 吞错

`rc.1` 只迁移了 `documents.rs:62` 一处，以下路径仍在 Tokio 异步线程上执行同步 `save_notebook` 且丢弃错误：
- `src-tauri/crates/kernel-runtime/src/documents.rs:95`（`switch_notebook` 迁移保存）
- `src-tauri/crates/kernel-runtime/src/materials.rs:85, 108`
- `src-tauri/crates/kernel-runtime/src/pin.rs:133, 139`
- `src-tauri/crates/kernel-runtime/src/sessions.rs:680, 685, 821, 826, 888, 893`
- 此外 `documents.rs:84` 的 `self.remove_all_stored_session_states()` 也直接同步删文件。

**建议**：抽一个统一的 `AcademyRuntime::persist_notebook_blocking(&self, doc: CanvasDocument) -> Result<(), String>` 辅助方法，全部走 `spawn_blocking` 并至少用 `tracing::warn!` 记录失败（关键路径向上返回错误）。

### 3.4 `config.rs` 非原子写盘 + `telemetry_log_path` 无限增长

**位置**：`src-tauri/crates/kernel-runtime/src/config.rs:74-85, 126-133`
**问题**：
1. `telemetry_path` 和 `config_path` 直接使用 `std::fs::write(...)` 覆盖写（非临时文件 + rename）。进程崩溃/断电时可能导致配置文件截断损坏，重启后丢失设置。
2. `let _ =` 忽略所有写错。
3. `telemetry_log_path` 以 `append(true)` 持续追加 JSONL，**没有任何大小上限或轮转机制**，长期使用会无限膨胀。

**修复方案**：
- 复用 `kernel_vault::atomic_write`（或抽公共原子写函数）写入 `config.json` 与 `telemetry.json`。
- 给 `telemetry_log_path` 增加简易轮转（例如超过 5 MB 时 rename 为 `.1` 并截断新建），且仅保留最近 1–2 份。

### 3.5 `VaultStore::save_notebook` 三重写放大

**位置**：`src-tauri/crates/kernel-vault/src/persistence.rs:78-143`
**现状**：每次保存仍执行：
1. 重写 `doc.cards` 所有 `cards/<id>.md`；
2. 重写**所有会话**所有 `sessions/<sid>/cards/<cid>.md`；
3. 用 `serde_json::to_string_pretty(doc)` 写出内含完整 `card.markdown` 的 `canvas.json`（冗余存 2–3 份）；
4. 每次都读取并重写 `notebooks.json`。

**优化方案**：
1. 在 `VaultStore` 内存维护内容指纹缓存 `(PathBuf -> (len, hash))`，只对内容变更的 `.md` 调用 `atomic_write`；并清理已删除卡片的孤儿 `.md`。
2. `canvas.json` 在生产写入时改用紧凑 `serde_json::to_vec`（减少 25%–40% 体积与序列化 CPU），中长期消除 `canvas.json` 内嵌 `card.markdown` 的双写（加载时从 `.md` 水合）。
3. `notebooks.json` 仅在 `title` 变化、增删笔记本或距离上次写入 `updated_at` 超过阈值（如 10 秒）时才重写。

---

## 4. P1：性能、内存、泄漏与 LLM 成本

### 4.1 `SettingsView` 异步 Tauri `listen()` 监听泄漏竞态

**位置**：`src/components/SettingsView.tsx:83-98`
**现状**：
```ts
let unlisten: (() => void) | null = null;
void listen(...).then((fn) => { unlisten = fn; });
return () => { if (unlisten) unlisten(); };
```
若用户在 `listen()` Promise resolve 之前关闭设置页（或 React StrictMode 开发模式立即触发 cleanup），cleanup 时 `unlisten` 仍为 `null`，随后 `.then()` 挂上的监听器将**永久泄漏**并反复触发 `setOauthWaiting` / `refreshAuth` / `showToast`。

**修复**：
```ts
let cancelled = false;
let unlisten: (() => void) | null = null;
void listen<{ ok: boolean; message: string }>('auth-status-changed', handler).then((fn) => {
  if (cancelled) fn();
  else unlisten = fn;
});
return () => {
  cancelled = true;
  unlisten?.();
};
```

### 4.2 最后一处无 selector 的 `useAcademyStore()` 与 `composerDraft` 下沉

- **最后一处全量订阅**：`src/components/contextmenu/useAppContextMenuController.ts:23`（`const store = useAcademyStore();`）→ 改为 `useShallow` 选取实际字段或调用 `useAcademyStore.getState()` 读取一次性快照。
- **`composerDraft`**：仍在全局 store（`src/store/actions/documentActions.ts:124`）。即使其它组件使用了 selector，输入状态仍建议下沉到 `UnifiedComposer` 本地 state + 轻量外部草稿 Map（避免无关订阅器比对）。

### 4.3 流式 `MathMarkdown` 的 `O(N²)` 解析开销

**位置**：`src/components/MathMarkdown.tsx:46-47`
`rc.1` 已加入 `React.memo`、延迟动态导入 `diagram/hydration` 和 `rAF` 帧级合批，体验提升很大；但在生成长回复（数千字 + 多公式）时，每一帧仍会对**整条累积消息**重新执行正则切分与全部 `katex.renderToString(...)`。

**建议**：
- 增加流式分段缓存：按闭合的 `\n\n` 或代码块围栏把历史稳定块与“尾部正在增长块”切开；稳定块按内容字符串 memo（或简单 LRU cache 缓存 `renderKatex(expr, displayMode)` 输出），每次仅重算最后一块。

### 4.4 `docUndoStack` / `docRedoStack` 快照内存占用

**位置**：`src/store/actions/documentActions.ts:53, 75, 93`
最多保留 30 + 30 = **60 份完整 `CanvasDocument`**（含所有会话与 Step 历史）。在多会话大笔记本 / Android Pad WebView 下内存压力显著。

**建议**：仅入栈当前激活会话的可编辑切片（`stageData` + 共享元数据），或引入 `immer` patch / 估算字节预算动态截断栈深。

### 4.5 大文件 PDF Base64 跨 IPC 内存峰值

**位置**：`src-tauri/crates/kernel-vault/src/materials.rs:73-396`
上传/读取 PDF 时多次将整份文件 `std::fs::read` 进内存并做 Base64 编解码（体积膨胀 +33%，加 JS 字符串拷贝 + `atob` + `Uint8Array` 拷贝，一份 30 MB PDF 瞬时峰值可超过 150–200 MB，Android WebView 易 OOM）。

**建议**：
- 优先使用 Tauri 自定义协议（或本地临时受控 `asset` scope / 二进制 `tauri::ipc::Response` 返回 raw bytes 而非 Base64 JSON），避免 JSON 序列化和 Base64 膨胀；
- 校验并限制单次导入材料上限，给出友好提示。

### 4.6 未启用 Anthropic Prompt Caching（最大成本/TTFT 杠杆）

**实测**：`src-tauri/crates/kernel-llm/src/anthropic.rs` 与 `kernel-prompt/src/lib.rs` 中 `cache_control` / `ephemeral` 出现次数为 **0**，而 `kernel-tools/src/schemas.rs` 仅工具定义就高达 **71.4 KB**。

**建议**：
1. 在 `anthropic.rs` 为稳定的 `system` 前缀与最后一个 `tools` 定义加上 `cache_control: { "type": "ephemeral" }`（注意保持前缀绝对稳定，将时间戳、会话动态状态放到末尾非缓存块）。
2. 同时为工具 schema 做“按角色/当前舞台按需裁剪”（核对 beta.9/beta.10 角色边界是否已经同时裁减了发送给 LLM 的 schema，避免发送当前角色不可调用的工具定义）。
3. 预期收益：多轮教学会话输入 Token 成本与首 Token 延迟（TTFT）可下降 **50%–80%**。

### 4.7 清理未使用依赖与大体积资源

- **移除未使用依赖 `fflate`**：在 `package.json` 的 `dependencies` 中声明，但 `src/`、`tests/`、`scripts/` 均为 **0 引用**（ZIP 已完全由 Rust `zip` crate 处理）。
- **评估 `mathjs` 体积**：`scalarExpr-*.js` 独立 chunk 为 **658.3 KB raw**（已懒加载）。确认是否只使用了 `parse` / `compile` / `derivative` / `simplify`——必要时可用轻量表达式求值器替代热路径或确保 tree-shaking。
- **静态资源瘦身**：
  - `public/sprites/*.png`：8 张约 **710 KB**，且 `App.tsx` 首屏全量预热。转为 **WebP/AVIF** 可减重 50%–75%。
  - `src/assets/geo/world.json`：**986.6 KB**，改用简化 TopoJSON 可压至 100–250 KB。
  - `src-tauri/icons/app-icon-source.png`：**2,305.7 KB**，建议移出代码仓库或无损压缩。

---

## 5. P1/P2：安全加固与多端细节

### 5.1 Android 端密钥存储明文回退

**位置**：`src-tauri/crates/kernel-auth/src/secrets.rs:81-119`
Desktop 端使用系统 Keyring；Android 端回退到应用私有目录的 `.secrets.json`（权限 `0600`，但内容为明文 JSON）。在 Root 设备或系统备份场景下存在泄露风险。

**建议**：
- 在 `gen/android` 通过轻量 Kotlin bridge 接入 Android Keystore（AES-GCM 加密 `.secrets.json` 的 DEK）或 `EncryptedSharedPreferences`，并在 `AndroidManifest.xml` 中确认排除密钥文件出云端/ADB 自动备份（`data_extraction_rules.xml`）。

### 5.2 `embedded_python.rs` 超时后游离线程 CPU 空转

**位置**：`src-tauri/crates/kernel-tools/src/embedded_python.rs:34-47,154-164`
当前设计 `MAX_LIVE_EMBEDDED_PYTHON_WORKERS = 2` 很好地防止了无限派生线程；但若 LLM 生成的 Python 死循环（如 `while True: pass`）超时，旧 worker 线程被 detach 后会持续占用一个 CPU 核心直到进程退出（Android 手机/平板会明显发热耗电）。

**建议**：给 RustPython 评估周期性指令计数/协作中断钩子（若版本支持），或在 UI/日志侧提示并在连续两次超时后明确拒绝新 Python 调用以保护设备电量。

### 5.3 `web_search.rs` DNS Rebinding（P3 理论加固）

`web_search.rs` 已做完善的 SSRF 校验并禁用重定向。若需进一步消除 DNS 校验与实际连接之间的极短窗口，可在 `reqwest::Client::builder().resolve(host, validated_addr)` 上绑定已校验 IP。

### 5.4 `tauri.conf.json` 的 `--no-proxy-server`

**位置**：`src-tauri/tauri.conf.json:23`
`--no-proxy-server` 会使桌面端 WebView2 忽略系统代理（可能影响企业/校园代理下加载外部图片）。建议实测是否仅保留 `--proxy-bypass-list=<-loopback>;localhost;127.0.0.1;[::1];tauri.localhost;*.tauri.localhost;*.localhost;<local>` 即可稳定绕过本地 IPC 代理干扰。

---

## 6. P1/P2：多端构建、工程化、测试与文档治理

### 6.1 自动化 `crate-type` 切换与裁剪 `tokio` 特性

- `src-tauri/Cargo.toml:74-76` 仍需手工切换 `rlib`（MinGW debug 防 PE 65535 导出上限）与 `["staticlib", "cdylib", "rlib"]`（Android 构建）；当前工作区正存在该行的未提交变更。建议在 `scripts/tauri.mjs` 中根据命令自动处理，或通过独立包装 crate / 构建参数彻底消除手工改文件。
- `src-tauri/Cargo.toml:36` 的 `tokio = { version = "1", features = ["full"] }` 建议按实际使用的 feature 列表显式裁剪，缩小 Android `.so` 与编译时间。

### 6.2 补齐 Lint / Format / CI 与 Bundle Budget

仓库目前无 `.github/workflows/`、无 ESLint/Biome/Prettier、无 Clippy/rustfmt 配置；`package.json` 缺少 `typecheck` / `lint` 脚本。

建议落地最小闭环：
- `package.json` 增加：
  - `"typecheck": "tsc --noEmit"`
  - `"lint": "biome check src tests"`（或 ESLint）
  - `"check:rust": "cargo clippy --manifest-path src-tauri/Cargo.toml --workspace --all-targets"`
- GitHub Actions（PR/push）：
  - **Frontend**：`pnpm install --frozen-lockfile` → `pnpm typecheck` → `pnpm test` → `pnpm build` → 主 JS chunk 体积预算告警（例如 > `1.5 MB` raw / > `450 KB` gzip）
  - **Rust**：`cargo fmt --check` → `cargo clippy` → `cargo test --workspace`

### 6.3 补齐关键回归测试

在现有 46 个纯工具单测基础上，优先补：
1. **Concurrency/Vault**：并发 `set_document` + AI turn 不发生旧快照回滚；只改单卡时不重写其它会话 `.md`；写失败时正确透传且保留内存态。
2. **SaveQueue**：`flushDocumentSaves()` 与失败重试。
3. **SettingsView**：模拟快速开关弹窗，验证 `listen()` 不泄漏。
4. **Playwright E2E 冒烟**（仓库已装 `playwright-core`）：启动 → 建本 → 开会话 → 切舞台 → 开 PDF/数学画板 → 导出/导入 ZIP。

### 6.4 超大源码文件（`rc.1` 复审后最新榜单）

| 端 | 文件 | 大小 | 建议拆分方向 |
| --- | --- | ---: | --- |
| FE | `src/utils/diagram/chartOptions.ts` | 100.4 KB | 按图表类型拆分子模块 |
| FE | `src/utils/mathboard/engine.ts` | 72.1 KB | 拆分生命周期、图元、交互、主题、导出 |
| FE | `src/store/actions/sendPromptAction.ts` | 67.4 KB | 拆分事件处理、重试续写、副作用、收尾 |
| FE | `src/components/MathBoardView.tsx` | 63.5 KB | 拆分工具栏、宿主、快捷键/手势 hooks |
| FE | `src/utils/markdownCompletions.ts` | 52.6 KB | 词条数据与匹配逻辑分离 |
| FE | `src/store/actions/sessionActions.ts` | 51.2 KB | 拆分 CRUD、切换水合、分支同步 |
| FE | `src/utils/mathboard/equationInput.ts` | 50.5 KB | 拆分解析、分类、spec 生成 |
| FE | `src/components/MaterialViewerModal.tsx` | 47.2 KB | 拆分 PDF/Markdown 预览、批注、缩略图 |
| FE | `src/components/NoteEditorView.tsx` | 43.1 KB | 拆分 toolbar、大纲、滚动同步 hook |
| FE | `src/components/CreateResourceModal.tsx` | 40.6 KB | 拆分菜单面板与各类表单 |
| RS | `src-tauri/src/lib.rs` | 76.1 KB | 按域拆为 `commands/*.rs` |
| RS | `src-tauri/crates/kernel-tools/src/schemas.rs` | 71.4 KB | 按工具域拆分或改用内嵌 JSON |
| RS | `src-tauri/crates/kernel-tools/src/dispatch_stage.rs` | 64.1 KB | 按舞台类型拆分子模块 |
| RS | `src-tauri/crates/kernel-runtime/src/turn.rs` | 63.2 KB | 拆出执行循环、工具批处理、SSE 转发 |
| RS | `src-tauri/crates/kernel-tools/src/dispatch_mathboard.rs` | 55.7 KB | 拆出 2D / 3D / 校验 |
| RS | `src-tauri/crates/kernel-vault/src/models.rs` | 48.4 KB | 按领域拆分模型与迁移 |

> *备注：`rc.1` 已大幅瘦身 `kernel-tools/src/lib.rs`（138.0 → 26.9 KB）和 `kernel-runtime/src/sessions.rs`（71.8 → 37.1 KB），可作为其余文件拆分的样板。*

### 6.5 类型 Hygiene、A11y 与文档收敛

- **TS Hygiene**：逐步清除仅剩的 **12 处 `as any`**（`src/utils/mathboard/engine.ts` 9 处、`MarkdownNotePreview.tsx` 2 处、`diagram/hydration.ts` 1 处）。
- **A11y 巡检**：全量 `components/` 约有 244 个未显式带 `aria-label` 的 `<button>`，其中大部分有可见文本；建议专门筛查**纯图标按钮**补齐 `aria-label`/`title`，并核查弹窗键盘 Escape 与焦点归还。
- **文档体量收敛**：
  - `HANDOVER.md`（**755.6 KB**）→ 仅留当前版本 + 最近 2–3 个迭代，历史迁入 `docs/archive/`。
  - `AGENTS.md`（**107.0 KB**）→ 压至 **≤ 15–20 KB** 的硬规则与导航，减少 AI 上下文 token 消耗与过期规则干扰。
  - `README.md`（**98.6 KB**）→ 将更新日志迁入 `CHANGELOG.md`。

---

## 7. 推荐落地路线图与验收标准

### 第一阶段：防丢数据与止血（1–2 天）
1. 修复 `documents.rs` `set_document` TOCTOU 覆盖竞态，抽取 `persist_notebook_blocking` 清理剩余 11+ 处同步 `let _ = save_notebook(...)`。
2. 挂载 `pagehide` / `visibilitychange` / `beforeunload` 调用 `flushDocumentSaves()`，并补齐 `documentSaveQueue` 失败重试能力。
3. 修复 `SettingsView.tsx:83-98` 异步 `listen()` 泄漏竞态；迁移最后一处 `useAppContextMenuController.ts:23` 全量 store 订阅；移除未使用依赖 `fflate`。
4. 将 `config.rs` 的 `config.json` / `telemetry.json` 改为原子写，给 `telemetry_log_path` 加上轮转上限。

**验收标准**：模拟磁盘写失败 + 快速切视图/关窗 + 并发 AI Turn 回归测试全绿；`useAcademyStore()` 无 selector 调用清零。

### 第二阶段：成本与大文件体验跃升（3–5 天）
5. 为 `kernel-llm/src/anthropic.rs` 开启 Prompt Caching（`cache_control: ephemeral`），并核对工具 schema 是否按角色裁剪。
6. `VaultStore::save_notebook` 增加内容哈希脏检测、紧凑 `canvas.json` 写入与 `notebooks.json` 节流写入。
7. `MathMarkdown.tsx` 增加流式分段 memo 与 `renderKatex` 缓存；`docUndoStack` 改为仅存当前会话切片。
8. 改造大 PDF 读取为二进制响应/受控协议，减少 Base64 IPC 峰值内存。

**验收标准**：多轮对话实测 `cacheReadTokens > 0` 且命中率稳定；大笔记本单卡编辑写盘文件数从 `O(全量卡片)` 降至 `O(1)`。

### 第三阶段：长期稳健与工程化（1–2 周）
9. 接入 Biome/ESLint + Clippy + GitHub Actions CI + 主包体积守卫。
10. 自动化 `scripts/tauri.mjs` 的 Desktop/Android `crate-type` 切换，裁剪 `tokio` features。
11. Android Keystore 加密 `.secrets.json`、立绘转 WebP、拆分 `HANDOVER.md`/`AGENTS.md`/`README.md` 与剩余超大源码文件。
