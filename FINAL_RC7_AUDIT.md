# 鲸鲸大学堂：`rc.7`（`61b0a96`）终审补漏与待改进总清单

> **审计基准**：`2.0.0-rc.7`（commit `61b0a96`；工作区干净；`pnpm test` **76/76 通过 / 319.7 ms**）
> **口径**：仅列**当前 `61b0a96` 仍真实存在、逐行核验无误的待改进项**。第一部分为本轮新挖出的深层隐患；第二部分为历轮核实后**仍未落地**的遗留项汇总。

---

## 一、本轮新挖出的待改进项（深层边角审计）

### N1. 【HIGH】`oauth.rs` 单次 `accept()` 会被 `/favicon.ico` 预请求终止，且 `read()` 无超时
- **位置**：`src-tauri/crates/kernel-auth/src/oauth.rs:184-214`
- **问题**：
  1. `listener.accept()` 只接收 **1 条**连接；若浏览器顺带请求 `/favicon.ico` 或有本地探测率先连入，`full_url.path() != "/oauth/callback"` 会直接返回 404 并 `return Err(...)` **中断整次登录**；
  2. `socket.read(&mut buf)` 没有超时（建立连接不发数据将永久 hang 至进程退出）；
  3. 未检查 `n == 0`（空连接）；固定 `4096` 字节缓冲在长 cookie/header 下可能截断 `code` / `state`。
- **修复**：在 600s 总 deadline 内 `loop { accept }` 忽略非 `/oauth/callback`（如 `/favicon.ico`）返回 404 后继续等待；单条连接加 5s 读超时并循环读完请求头（上限 16 KB）。

### N2. 【HIGH】`svgSanitize.ts` 采用黑名单且漏掉 `<style>` 标签与 SVG DoS 防护
- **位置**：`src/utils/svgSanitize.ts:10-74`
- **问题**：
  1. `BLOCKED_TAGS` **未包含 `<style>`**！模型生成的 `<svg><style>body{display:none!important}</style>...</svg>` 会直接注入主文档并污染全局 CSS（界面劫持/隐身/遮挡按钮）；
  2. `xlink:href` 的 `data:` 未受同样校验（仅 `name === 'href'` 匹配 `SAFE_RASTER_DATA_URL`），未限制 `filter`/`clip-path`/`mask`/`marker-*` 属性中的外部 `url(...)`；
  3. 未限制 SVG 总字节数、节点数或 `<use>` 嵌套展开，存在 SVG Billion Laughs / GPU 渲染 DoS 风险。
- **修复**：改用**严格元素白名单**（仅保留静态几何与渐变/文字元素，剔除 `<style>`），同时校验所有 `url(...)` 仅允许 `#local-id`，并加节点数/字节数上限。

### N3. 【HIGH】`kernel-export/src/lib.rs` XML 控制符未剥离 + Mermaid 导出未防换行/指令注入
- **位置**：`src-tauri/crates/kernel-export/src/lib.rs:20-26, 723-740`
- **问题**：
  1. `xml_escape`（`lines 20-26`）未过滤 XML 1.0 非法控制字符（`\x00-\x08`, `\x0B`, `\x0C`, `\x0E-\x1F`）。从 PDF 或公式提取的字符一旦含 `\x0B` / `\x0C`，导出的 `.pptx` 会被 PowerPoint / WPS 判为「文件已损坏」；
  2. `export_canvas_mermaid`（`lines 723-740`）：`safe_id = c.id.replace('-', "_")` 未清理空白/标点/保留字（如 `end`、`subgraph`），`safe_title = c.title.replace('"', "'")` 与边标签 `lbl` 未过滤换行符 `\n`/`\r` 与 `]` / `-->`，可破坏 `.mmd` 语法甚至注入 Mermaid 指令（如 `click` / `style`）。
- **修复**：`xml_escape` 剔除非法 XML 1.0 控制字符；`export_canvas_mermaid` 将换行压成空格、转义引号/尖括号/方括号并使用安全前缀规范化节点 ID。

### N4. 【HIGH】`discovery/fetch.rs` 自定义 Provider `/models` 无响应体上限、无重定向保护
- **位置**：`src-tauri/crates/kernel-llm/src/discovery/fetch.rs:11-90`
- **问题**：
  1. `resp.text().await` 全量读入内存无字节上限（异常或恶意 URL 可触发 OOM）；
  2. 使用外部传入的 `http: &reqwest::Client`，若跟随跨源 3xx 重定向，可能将用户的 `Authorization` / `x-api-key` 头带出到第三方域名；且未校验 `base_url` scheme（仅应允许 `http://`/`https://`）。
- **修复**：限制响应体读取上限（如 2 MB），自定义 discover client 禁止跨源重定向或在 `Policy::none()` 下显式校验。

### N5. 【HIGH】`audio.ts` 录音用已废弃 `ScriptProcessorNode`、无时长上限且异常时泄漏麦克风
- **位置**：`src/utils/audio.ts:11-46`
- **问题**：
  1. `startWavRecording()` 若在 `new AudioContext()` / `createMediaStreamSource()` / `createScriptProcessor()` 阶段抛错，`stream.getTracks()` 不会被 `stop()`（麦克风权限灯常亮且设备被占）；
  2. `chunks.push(...)` 无最长录音时长/字节上限（48kHz float32 每分钟 ~11.5 MB，忘记关闭会导致 OOM，`merged` 与 `encodePcm16Wav` 还会再次成倍拷贝）；
  3. 使用已废弃的 `ScriptProcessorNode`（主线程回调易丢帧卡顿），且 `processor.connect(audioCtx.destination)` 在部分 Android WebView 上可能引发回声/异常输出；
  4. `stop()` 重复调用未做幂等防护。
- **修复**：补齐 `try/catch` 释放 `stream` + `audioCtx`；限制最大录音时长（如 5 分钟自动停止并提示）；迁移至 `AudioWorkletNode`（保留降级）且输出接静音 GainNode；`stop()` 加幂等守卫。

### N6. 【HIGH】`turn.rs` 达到 24 次工具迭代上限后静默结束回合
- **位置**：`src-tauri/crates/kernel-runtime/src/turn.rs:451`
- **问题**：`for _sub_step in 0..24` 跑满 24 轮仍未收到 `concludes_turn` 或最终正文时，循环直接结束，缺少给用户的明确说明（如「本次任务步骤过多，已暂停；你可以点击继续」）。
- **修复**：记录是否因触达上限退出循环，向 UI 发送清晰的 `assistant` 收尾提示与可继续入口。

### N7. 【MEDIUM】LLM SSE 流无缓冲字节上限、无空闲超时、`drain` 循环 `O(N²)`
- **位置**：`src-tauri/crates/kernel-llm/src/anthropic.rs:620-629`、`src-tauri/crates/kernel-llm/src/openai.rs:328-395`
- **问题**：
  1. `raw_buf` 与 `current_data` 无字节上限——异常服务端持续输出不含 `\n` 或超长 `data:` 行会导致 OOM；
  2. `byte_stream.next()` 无 read-idle 超时——移动网络 Wi-Fi ↔ 4G/5G 切换产生半开 TCP 连接时，UI 会永久卡在 `thinking`/`streaming`；
  3. 每次命中 `\n` 都执行 `raw_buf.drain(..=pos)`，大块多行数据下有不必要的内存搬移。
- **修复**：设置单行上限（如 2 MB）与总 `current_data` 上限、设置空闲读超时（如 60–90s）、改为游标遍历后再一次性 `drain(..consumed)`。

---

## 二、历轮核实后仍未落地的遗留项汇总

### A. 性能与构建
| 优先级 | 遗留项 | 精确位置 / 现状 |
| --- | --- | --- |
| **P1** | **主包与按需重资产瘦身** | `vite.config.ts` 无 `manualChunks`；`echarts` 未切 `echarts/core`；`world.json`（~987 KB）；`sprites/*.png`（~710 KB）；`scalarExpr`（~658 KB） |
| **P1** | **长列表无虚拟化** | 全 `src/` `content-visibility` 仅 **1** 处，虚拟化库 **0** |
| **P1** | **大 PDF Base64 跨 IPC 内存尖峰** | `src-tauri/crates/kernel-vault/src/materials.rs`（建议改 `tauri::ipc::Response` 二进制字节或 Range 协议） |
| **P1** | **Undo 栈存最多 60 份全量 `CanvasDocument`** | `src/store/actions/documentActions.ts:53,75,93` |
| **P1** | **`width`/`filter` 过渡动画** | `src/styles/index.css` 中 `.jj-drawer-desktop` / `.jj-math-sidebar`（`width`）、`.react-flow__node-companionFocus`（`filter`） |
| **P2** | **`composerDraft` 存于全局 store + `tokio = ["full"]`** | `documentActions.ts:124`、`src-tauri/Cargo.toml:36` |
| **P2** | **`prefetch.rs` 缺少命中率统计** | `src-tauri/crates/kernel-runtime/src/prefetch.rs` |

### B. 安全、工程化与功能
| 优先级 | 遗留项 | 精确位置 / 现状 |
| --- | --- | --- |
| **P1** | **3 处原生 `window.confirm()` 阻塞主线程** | `NoteEditorView.tsx:695`、`useAppContextMenuController.ts:259`、`AdditionalMenuItems.tsx:164` |
| **P1** | **Android `.secrets.json` 明文回退** | `src-tauri/crates/kernel-auth/src/secrets.rs`（未接 Android Keystore / `EncryptedSharedPreferences`） |
| **P1** | **`embedded_python.rs` 超时 detach 线程空转** | `src-tauri/crates/kernel-tools/src/embedded_python.rs` |
| **P1** | **PDF 阅读器缺检索 / 目录 / 旋转 / 续读** | `src/components/MaterialViewerModal.tsx` |
| **P1** | **题库与错题本缺筛选 / 重练 / 导出** | `src/components/ExamBankView.tsx`、`src/components/WrongBookView.tsx` |
| **P1** | **学习提醒离线无系统通知** | `src/store/actions/scheduleActions.ts`、`src/App.tsx:58-62` |
| **P1** | **用户视角心智负担（开发者信息默认可见 + 文案混杂 + 首启重）** | `TelemetryBar.tsx`、`UnifiedComposer.tsx`、`CommandApprovalCard.tsx`、`ExamBankView.tsx:48-53`、`NotebookHubView.tsx:121-125`、`OnboardingTour.tsx` |
| **P1** | **亮色对比度与微型中文字阶** | Light `tertiary` **3.39:1**、`mastery/container-high` **4.16:1**；`text-jj-10` ×208、`text-jj-9-5` ×34；3 处硬编码彩阶（`helpers.tsx:20`、`SlideFrameStrip.tsx:61`、`SlideOverview.tsx:81`）；缺 `env(safe-area-inset-*)` |
| **P2** | **CI / `crate-type` 自动化 / TS & 文档卫生** | 无 `.github/workflows/`；`Cargo.toml` 手动切换 `crate-type`；**12 处 `as any`**；`HANDOVER.md` / `AGENTS.md` / `README.md` 体积过大；缺 `playwright-core` 冒烟脚本 |
| **P3** | **`web_search.rs` DNS rebinding 固定 IP** | `src-tauri/crates/kernel-tools/src/web_search.rs` |

---

## 三、推荐先修顺序（本轮新增 Top 6）

1. **`N1`** `oauth.rs` 忽略 `/favicon.ico` + 单连接读超时 + 请求头大小上限（直接消除偶发登录失败）
2. **`N2`** `svgSanitize.ts` 改白名单并剔除 `<style>`（封堵 SVG CSS 注入与 DoS）
3. **`N3`** `kernel-export` 过滤 XML 1.0 非法控制符 + `export_canvas_mermaid` 转义换行/指令（避免导出的 PPTX 打不开或 `.mmd` 损坏）
4. **`N4`** `discovery/fetch.rs` 响应体字节上限 + 禁跨源重定向泄露 Key
5. **`N5`** `audio.ts` 麦克风异常释放 + 录音时长上限 + 幂等 `stop()`
6. **`N6 + N7`** `turn.rs` 达 24 轮明确告知用户 + LLM SSE 空闲读超时与缓冲上限
