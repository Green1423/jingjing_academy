# 鲸鲸大学堂 `2.1.0-alpha.5` 性能、功能与围栏设计终审

> **审计基准**：`2.1.0-alpha.5`（commit `5d13868`；工作区干净；`pnpm test` **83/83 通过 / 370.3 ms**）  
> **口径**：仅列**当前 `5d13868` 实测仍存在的待改进点**；重点深挖 `2.1.0-alpha.1 ~ alpha.5` 新引入的配音打包/导入/公式门控逻辑，以及性能、功能与双层围栏设计的遗留项。

---

## 一、`2.1.0-alpha.1 ~ alpha.5` 新引入的核心风险（最高优先）

### A1. 【CRITICAL — 性能/OOM】无上限 ZIP 导入导出全内存缓冲 + `export_notebook_file` 阻塞 Tokio
- **位置**：
  - `src-tauri/src/lib.rs:795, 818, 1505, 1720`（`import_notebook_file`）
  - `src-tauri/src/lib.rs:1789-1801`（`export_notebook_file`）
  - `src-tauri/crates/kernel-speech/src/lib.rs:366-403`（`cached_tts_for_notebook`）
- **问题**：
  1. `alpha.4` 移除了 ZIP 压缩总大小、单条目、条目数与解压总大小上限，**但底层仍全量走内存 `Vec<u8>`**：
     - 导入时 `file.read_to_end(&mut bytes)` 把完整 ZIP 读入 RAM，解压时 `entry.read_to_end(&mut buffer)` 再次整块驻留；
     - 导出时 `cached_tts_for_notebook` 把该本所有音频全读进 `Vec<Vec<u8>>`，`notebook_export_bundle_with_voice` 再把附件+音频压缩进单个 `Vec<u8>`（峰值内存可达备份体积的 **2×–3×**）；
  2. **`export_notebook_file` 三个重 I/O/CPU 步骤全部直接跑在 Tokio 异步线程上**（未进 `spawn_blocking`），导出含大量配音的笔记本会冻结并发请求；
  3. 缺乏解压炸弹兜底与磁盘剩余空间检查——在 Android 平板上导入 500 MB–1.5 GB 备份或恶意高压缩比 ZIP 会直接 **OOM 闪退或爆盘**。
- **不砍“无上限备份”目标的根治方案**：
  - **导入**：`content://` 流式 `copy` 到临时文件 → `ZipArchive<File>` 随机访问 → 逐条目 `std::io::copy` 流式落盘（按磁盘可用空间实时兜底）；
  - **导出**：整体放入 `spawn_blocking`，用 `ZipWriter<File>` 边读磁盘文件边流式写入目标文件/临时文件（峰值内存恒定 < 2 MB）。

### A2. 【HIGH — 写放大/磁盘翻倍/MIME 错误】`restore_bundled_tts_cache` 四重缺陷
- **位置**：`src-tauri/crates/kernel-speech/src/lib.rs:343-362, 407-448`、`src-tauri/src/lib.rs:1827-1828`
- **问题**：
  1. **`O(N²)` 写放大**：循环内每恢复 1 个音频就调用一次 `self.record_owner(key, notebook_id)`（`line 444`），每次都会 `owners.clone()` + `serde_json::to_vec_pretty` + `atomic_write_private(&self.owners_path)`！恢复 500 个配音片段 = **500 次全量序列化与原子 rename**；
  2. **阻塞 Tokio 线程**：`src-tauri/src/lib.rs:1828` 在 `import_notebook_file` 的 `spawn_blocking` **结束后**才调用 `restore_bundled_tts_cache`；
  3. **音频双份常驻磁盘**：解压落在 `notebook_workspace_dir(&doc.id)/voice/`，又复制进 `cache/speech/tts/*.bin`，导入后未清理暂存目录，磁盘占用直接 **200%**；
  4. **扩展名与 MIME 错配 / 软链风险**：`line 428` 把 `.bin` 硬编码写成 `audio/mpeg`（若原音频为 WAV/OGG/WebM，恢复后 WebView 可能解码失败）；`line 414` 用 `path.is_file()` 未用 `symlink_metadata` 拒绝软链；`line 436` 只判断 `.bin` 存在不校验 `.mime` 是否完好。
- **修复**：批量合并更新 `owners` 后单次原子落盘；移入 `spawn_blocking`；恢复成功后清理暂存 `voice/` 目录；随包携带或保留真实 MIME 元数据并检查 `symlink_metadata`。

### A3. 【HIGH — 磁盘无限增长】`2.1.0-alpha.2` 移除语音缓存配额后无任何容量治理
- **位置**：`src-tauri/crates/kernel-speech/src/lib.rs`
- **问题**：TTS/ASR 缓存已无上限、无淘汰、无清理提醒；长期学习积累数 GB 配音后，移动端存储空间被持续蚕食却无主动管理入口或预警（仅能靠用户手动清空全部缓存）。
- **改进**：保留“默认不悄悄删用户配音”的原则，但在设置页/缓存统计中提供 **按笔记本查看占用、单本一键清理、导出后可选清理本地副本、磁盘空间不足告警**。

### A4. 【HIGH — 围栏与成本】`containsMathFormula` 双端重复实现 + 货币/代码假阳性 + `O(N²)`
- **位置**：`src-tauri/crates/kernel-runtime/src/tts_script.rs:16, 39-49, 75-121`、`src/utils/ttsReadScript.ts:74-121`
- **问题**：
  1. **未排除代码围栏与行内代码**：包含 bash/JS `$PATH`、`${x}`、数学画板 JSON 的讲稿会触发假阳性，白白发起昂贵的 `tts_script` 模型改写调用；
  2. **货币金额假阳性**：`"价格是 $10 到 $20"` 会被误判为包含 LaTeX 公式；
  3. **`ttsReadScript.ts:82-88` 存在 `O(N²)` 扫描**：遇多个未闭合 `\(` / `\[` 时每次都会扫到文末；
  4. **`sanitize_tts_script_output`（`tts_script.rs:39-49`）**：只剥离单层 3 反引号围栏，漏掉 4+ 反引号或 `~~~` 围栏；
  5. **`TTS_SCRIPT_MAX_TOKENS = 8192`（`tts_script.rs:16`）**：对短公式没有按输入长度收紧输出预算。
- **改进**：先剥离围栏与行内代码，再用单遍状态机与货币启发式规则判定公式；按输入长度动态限制 `max_tokens`。

---

## 二、围栏设计审计（代码围栏 + 安全/权限/工作流围栏）

### F1. 【MEDIUM】`markdownFences.ts` 围栏工具的分配开销与容器嵌套缺口
- **位置**：`src/utils/markdownFences.ts:17, 26, 57, 70`
- **问题**：
  1. `fenceSourceBytes`（`line 17`）每次调用都 `new TextEncoder()`；
  2. `fenceQuotaOverflowHtml`（`line 26`）对超长输入先整段 UTF-8 编码分配大数组再判断是否超 `64 KB`（应先用 `source.length > MAX_FENCE_SOURCE_BYTES` 快速短路）；
  3. `transformFencedBlocks`（`line 70`）在围栏内每一行都重新 `new RegExp(...)`（应提到开启围栏时编译一次）；
  4. `line 57` 仅识别行首 0–3 空格缩进，未识别引用块（`> ```mathboard`）内嵌的围栏。

### F2. 【HIGH】`permissions.rs` 命令/Python 启发式围栏仍可被前缀/别名绕过
- **位置**：`src-tauri/crates/kernel-tools/src/permissions.rs`
- **问题**：
  1. Shell 首词检查可被 `env rm file`、`cmd /c del file`、`powershell -c "Remove-Item x"`、`/bin/rm`、`busybox rm`、`FOO=1 rm` 绕过（`FullAccess` 下直接放行）；
  2. Python 静默导入别名：`from os import remove`、`from shutil import rmtree`、`from pathlib import Path; Path("x").unlink()`、`importlib.import_module`、`__import__`、`eval`/`exec` 可绕过检查。
- **改进**：按管道/子命令段切分后再识别命令词；Python 增加 `from ... import ...` 与危险内置函数识别（并在 UI 中持续明确其仅属辅助提醒而非 OS 沙箱）。

### F3. 【MEDIUM】`dispatch_schedule.rs` 与 `dispatch_branches.rs` 业务围栏未闭环
- **位置**：`src-tauri/crates/kernel-tools/src/dispatch_schedule.rs:39-42, 105`、`src-tauri/crates/kernel-tools/src/dispatch_branches.rs`
- **问题**：
  1. `schedule_study_task` 的 `userRequested` 由模型自报，可绕过防骚扰限流；
  2. `delegate_teaching_task` 未校验传入的 `skills` 是否真实存在于 `SkillRegistry` 且允许 `model_invocable`。

### F4. 【HIGH】Android 端 API 密钥明文回退 & 进程树/游离线程边界
- **位置**：`src-tauri/crates/kernel-auth/src/secrets.rs`、`src-tauri/crates/kernel-tools/src/dispatch_exec.rs`、`src-tauri/crates/kernel-tools/src/embedded_python.rs`
- **问题**：
  1. Android `.secrets.json` 仍为应用私有目录明文 JSON（未接入 Android Keystore / `EncryptedSharedPreferences`）；
  2. `dispatch_exec.rs` 的 `kill_on_drop` 只杀直接子进程，超时后孙进程树仍可能残留；
  3. `embedded_python.rs` 超时 detach 后的死循环线程持续占满一个 CPU 核心直至进程退出。

### F5. 【LOW】`web_search.rs` DNS Rebinding 理论窗口
- **位置**：`src-tauri/crates/kernel-tools/src/web_search.rs`
- **问题**：校验 IP 与实际连接之间未通过 `.resolve(host, validated_addr)` 固定地址。

---

## 三、性能审计（实测最新基线）

当前 `dist/` 总计 **17.52 MB**：

| 指标 | 当前实测 (`2.1.0-alpha.5`) | 问题与改进方向 |
| --- | --- | --- |
| **`index-9pz9YFm9.js`** | **`1,196.1 KB raw / 353.0 KB gzip`** | 较 `rc.1` 慢涨 `+17.5 KB raw`；`vite.config.ts` 仍无 `manualChunks`（每次发版重解析整个主包） |
| **`echarts-DBja_ZyM.js`** | **`1,108.9 KB raw / 372.2 KB gzip`** | 仍全量引入 `echarts`；切换 `echarts/core` 按需注册预计可省 ~150–220 KB gzip |
| **`world-DXrcjxWg.json`** | **`986.6 KB raw / 277.9 KB gzip`** | 改用简化 TopoJSON 可压至 100–250 KB raw |
| **`scalarExpr-CoHmuwKT.js`** | **`658.3 KB raw / 190.5 KB gzip`** | `mathjs` 体积偏大，可评估热路径轻量求值器 |
| **`dist/sprites/*.png`** | **`709.7 KB`（8 张）** | 启动即全量预热；转 WebP/AVIF 可减重 50%–75% |
| **长列表渲染** | `content-visibility` = **1**；虚拟化库 = **0** | 历史消息、题库、错题、会话列表随数据线性膨胀 |
| **大 PDF IPC 内存** | `kernel-vault/src/materials.rs` | 仍走全量 Base64 跨 IPC（+33% 膨胀 + 多份拷贝），建议改 `tauri::ipc::Response` 二进制字节或 Range 协议 |
| **Undo 快照内存** | `documentActions.ts:53,75,93` | 最多存 **60 份**完整 `CanvasDocument`；改为会话切片或 patches |
| **布局/滤镜过渡** | `index.css` | `.jj-drawer-desktop` / `.jj-math-sidebar` 过渡 `width`，`.react-flow__node-companionFocus` 过渡 `filter` |
| **全局输入态 & Tokio** | `documentActions.ts:124`、`Cargo.toml:36` | `composerDraft` 仍在全局 store；`tokio` 仍使用 `features = ["full"]` |
| **音频录制线程** | `src/utils/audio.ts:15-22` | 仍使用已废弃的 `ScriptProcessorNode`（主线程易掉帧；注：超时/异常清理与幂等 `stop()` 已落地） |
| **预取命中观测** | `kernel-runtime/src/prefetch.rs` | 缺 `consumed / started` 命中率统计与低命中抑制 |

---

## 四、功能与体验遗留项

| 优先级 | 问题 | 精确位置 / 现状 |
| --- | --- | --- |
| **P1** | **3 处原生 `window.confirm()` 阻塞主线程** | `NoteEditorView.tsx:695`、`useAppContextMenuController.ts:259`、`AdditionalMenuItems.tsx:164`（建议统一换 M3 Radix 确认框） |
| **P1** | **PDF 阅读器缺检索 / 目录 / 旋转 / 页码续读** | `src/components/MaterialViewerModal.tsx` |
| **P1** | **题库与错题本缺筛选 / 重练 / 标掌握 / 导出打印** | `src/components/ExamBankView.tsx`、`src/components/WrongBookView.tsx` |
| **P1** | **学习提醒离线无系统通知、多条到期被压制** | `src/store/actions/scheduleActions.ts`、`src/App.tsx` |
| **P1** | **用户视角认知负担过重** | `TelemetryBar.tsx` 默认展示 `tok/s`/`缓存命中`；`UnifiedComposer.tsx` 默认暴露沙箱盾牌/`/compact`；`CommandApprovalCard.tsx` 缺白话摘要；`ExamBankView` / `NotebookHubView` 代用户在气泡里发送内部指令；`OnboardingTour.tsx` 术语重 |
| **P1** | **M3 亮色对比度与微型中文字阶** | Light `tertiary` **3.39:1**、`mastery/container-high` **4.16:1**；`text-jj-10`/`9-5`；3 处硬编码彩阶；缺 `env(safe-area-inset-*)` |
| **P2** | **CI / 构建自动化 / 代码卫生** | 无 `.github/workflows/`；`Cargo.toml` 手动切 `crate-type`；**12 处 `as any`**；`HANDOVER.md` / `AGENTS.md` / `README.md` 体积过大；缺 `playwright-core` 冒烟 |

---

## 五、本轮最先修的 Top 6

1. **A1**：`import_notebook_file` / `export_notebook_file` 改为**磁盘流式 `ZipArchive<File>` / `ZipWriter<File>` + `spawn_blocking`**（保住“无上限备份”，同时根除 Android OOM 与 Tokio 卡顿）
2. **A2**：`restore_bundled_tts_cache` 批量单次写 `owners.json`、移入 `spawn_blocking`、清理暂存 `voice/`（去 200% 双份占盘）、修正 `.bin` MIME 与 `symlink_metadata`
3. **A4**：统一 `containsMathFormula` 并先剥离代码围栏/行内代码 + 过滤货币金额，消除 `O(N²)` 与无效 AI 改写费用
4. **F1 + F2**：`markdownFences.ts` 短路字节统计与正则复用；`permissions.rs` 子命令与 Python `from ... import ...` 识别
5. **性能**：`vite.config.ts` `manualChunks` + `echarts/core` + WebP 立绘 + `content-visibility: auto` + 大 PDF 二进制 IPC
6. **体验**：替换 3 处 `window.confirm()`、语音缓存按本管理与清理、补齐 PDF 检索/目录/旋转与错题本筛选重练
