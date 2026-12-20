# 鲸鲸大学堂（jingjing_academy）全面优化审计报告

> **审计基准**：`2.0.0-rc.3`（commit `5cebda7`；代码规模：**76,565 行 TS/TSX + 38,288 行 Rust = 114,853 行**）
> **配套报告**：[M3_UI_AND_MOTION_AUDIT.md](./M3_UI_AND_MOTION_AUDIT.md)（M3 视觉与动效）、[PERFORMANCE_REPORT.md](./PERFORMANCE_REPORT.md)（性能专项报告）
> **演进记录**：`beta.14` (`4f1b91b`) → `rc.1` (`355f3c2`) → `rc.2` (`ccb2a60`) → `rc.3` (`5cebda7`)

---

## 0. `beta.14 → rc.3` 已落地成果总览

三轮迭代已经清除了上一版报告中的绝大部分 P0/P1 隐患，且自动化守卫测试已提升至 **55/55 通过（275 ms）**：

| 检查项 | 初审 (`beta.14`) | 复审 (`rc.1`) | 当前 (`rc.3` / `5cebda7`) |
| --- | ---: | ---: | --- |
| 主 JS Bundle（raw / gzip） | `3,309.2 / 998.2 KB` | `1,178.6 / 347.9 KB` | **`1,185.4 / 349.2 KB`**（已隔离 `pdfEngine` `1,690.9 KB`） |
| 全局 CSS（raw / gzip） | `204.8 KB` | `190.1 KB` | **`189.8 / 31.4 KB`** |
| 无 selector `useAcademyStore()` | 38 处 / 36 文件 | 1 处 | **`0` 处** |
| 未使用依赖 `fflate` | 存在 | 存在 | **已移除** |
| `flushDocumentSaves()` 挂载 | 0 调用 | 0 调用 | **已挂 `pagehide` + `visibilitychange`** |
| `set_document` TOCTOU 竞态 | 存在 | 存在 | **已加 `save_gate` 串行化** |
| `SettingsView` `listen()` 泄漏 | 存在 | 存在 | **已加 `disposed` 守卫** |
| `package.json` 脚本 | 无 `typecheck`/`verify` | — | **已补齐 `typecheck` & `verify`** |
| `documentSaveQueue` 重试 | 无重试 | 无重试 | **已补有界重试 + 单测覆盖** |
| `[profile.release]` | 缺失 | 已补齐 | **`opt-level=3 / thin LTO / strip`** |
| `MainActivity.kt` 主题/调试 | 硬编码黑 + 常开 debug | 同左 | **已接主题桥 + `BuildConfig.DEBUG` 守卫** |
| 单元测试数量 | 46/46 | — | **`55/55`（含 M3 Token/动效/Android 回归测试）** |

---

## 1. 当前 `rc.3` 剩余高价值问题清单

| 优先级 | 分类 | 剩余问题 | 精确位置 / 实测证据 |
| --- | --- | --- | --- |
| **P0** | 异步阻塞 / 吞错 | `kernel-runtime` 仍有 **11 处**同步 `let _ = self.vault.save_notebook(...)` | `documents.rs:100`、`materials.rs:85,108`、`pin.rs:133,139`、`sessions.rs:680,685,821,826,888,893` |
| **P0** | 数据安全 / 磁盘 | `config.json` 与 `telemetry.json` 非原子写 + 吞错；`telemetry_log_path` 无限追加 | `src-tauri/crates/kernel-runtime/src/config.rs:74-85, 126-133` |
| **P0** | 写放大 / 闪存 | `VaultStore::save_notebook` 仍全量重写所有 `.md` + 冗余 pretty `canvas.json` + `notebooks.json` | `src-tauri/crates/kernel-vault/src/persistence.rs:78-143` |
| **P0** | LLM 成本 / TTFT | **未启用 Anthropic Prompt Caching**（`cache_control` = **0**），而 `schemas.rs` 达 **50 工具 / 56,241 字符 / ~15.6K tokens** | `kernel-llm/src/anthropic.rs`、`kernel-tools/src/schemas.rs` |
| **P1** | 内存 / IPC | 大 PDF 上传/读取仍走全量 Base64（`STANDARD.encode/decode`） | `src-tauri/crates/kernel-vault/src/materials.rs:73-396` |
| **P1** | 内存 | `docUndoStack` / `docRedoStack` 各保留 30 份完整 `CanvasDocument`（最多 60 份） | `src/store/actions/documentActions.ts:53,75,93` |
| **P1** | 安全加固 | Android `.secrets.json` 明文回退，未接入 Android Keystore / `EncryptedSharedPreferences` | `src-tauri/crates/kernel-auth/src/secrets.rs` |
| **P1** | 构建自动化 | `Cargo.toml` 仍靠注释手工切换 `crate-type`；`tokio` 仍使用 `features = ["full"]` | `src-tauri/Cargo.toml:36, 74-76` |
| **P1** | CI / 静态检查 | 无 `.github/workflows/`、无 Biome/ESLint、无 Clippy/rustfmt CI 门禁 | 仓库根目录 |
| **P2** | 设备电量 / 稳定性 | `embedded_python.rs` 超时后 detach 线程可能持续 CPU 空转 | `src-tauri/crates/kernel-tools/src/embedded_python.rs:34-47, 154-164` |
| **P2** | 代码卫生 / TS | 残留 **12 处 `as any`**（集中于 `engine.ts`、`MarkdownNotePreview.tsx`、`hydration.ts`） | 全 `src/`（`@ts-ignore` = 0，空 `catch {}` = 0） |
| **P2** | 可维护性 / 上下文 | `HANDOVER.md` **777.8 KB**、`AGENTS.md` **109.1 KB**、`README.md` **103.2 KB** | 仓库根目录 |
| **P3** | 网络安全 | `web_search.rs` DNS rebinding 理论上可通过 `reqwest::Client::builder().resolve()` 彻底消除 | `src-tauri/crates/kernel-tools/src/web_search.rs` |

---

## 2. 详细修复方案

### 2.1 【P0】统一收敛剩余 11 处同步 `let _ = save_notebook`

除 `documents.rs:67` 已迁移至 `spawn_blocking` 外，以下位置仍在 Tokio 异步线程上同步执行整本写盘且丢弃错误：
- `src-tauri/crates/kernel-runtime/src/documents.rs:100`
- `src-tauri/crates/kernel-runtime/src/materials.rs:85, 108`
- `src-tauri/crates/kernel-runtime/src/pin.rs:133, 139`
- `src-tauri/crates/kernel-runtime/src/sessions.rs:680, 685, 821, 826, 888, 893`

**建议**：在 `AcademyRuntime` 抽取单一入口：
```rust
pub(crate) async fn persist_notebook_blocking(&self, doc: CanvasDocument) -> Result<(), String> {
    let vault = self.vault.clone();
    tokio::task::spawn_blocking(move || vault.save_notebook(&doc))
        .await
        .map_err(|e| format!("保存任务异常：{e}"))?
        .map_err(|e| format!("保存失败：{e}"))
}
```
关键用户路径向上透传 `Result`，后台迁移路径至少通过 `tracing::warn!` 记录异常，并复用同一把 `save_gate` 防止与 `set_document` 交叉覆盖。

### 2.2 【P0】`config.rs` 原子写盘与日志轮转

**位置**：`src-tauri/crates/kernel-runtime/src/config.rs:74-85, 126-133`
1. `config_path` 与 `telemetry_path` 直接使用 `std::fs::write(...)` 覆盖写，崩溃/断电易产生半截 JSON 损坏。建议复用 `atomic_write`（临时文件 + rename）。
2. `telemetry_log_path` 以 `append(true)` 无限增长，长期运行会持续蚕食用户磁盘。建议加入简易轮转（超过 `5 MB` 时 rename 为 `.1` 并截断新建，最多保留 2 份）。

### 2.3 【P0】`VaultStore::save_notebook` 脏检测与去冗余

详见 [PERFORMANCE_REPORT.md §4.1](./PERFORMANCE_REPORT.md#41-vaultstoresave_notebook-三重写放大)：
- 内存维护 `(PathBuf -> (len, content_hash))`，未变化的 `.md` 跳过 `atomic_write`，并清理已删除卡片孤儿文件；
- `canvas.json` 改用紧凑 `serde_json::to_vec`（减少序列化 CPU 与体积），中长期消除 `card.markdown` 在 `canvas.json` 与 `.md` 间的双写；
- `notebooks.json` 仅在 `title`/数量变化或超过 10s 节流阈值时写。

### 2.4 【P0】Anthropic Prompt Caching + 工具 Schema 按角色/舞台裁剪

详见 [PERFORMANCE_REPORT.md §5](./PERFORMANCE_REPORT.md#5-llm-延迟与-token-成本优化)：
- `schemas.rs` 含 **50 个工具定义（71.4 KB UTF-8 / 56,241 字符 ≈ 15.6K tokens）**；
- `anthropic.rs` 当前 `cache_control` 命中为 **0**；
- 为稳定 `system` 前缀与最后一个 `tools` 定义加上 `cache_control: { "type": "ephemeral" }`，并确保发送给 LLM 的工具数组严格按当前角色与舞台裁剪。

### 2.5 【P1】安全、构建与工程化

1. **Android 密钥加密**（`kernel-auth/src/secrets.rs`）：接入 Android Keystore（AES-GCM 包装 DEK）或 `EncryptedSharedPreferences`，并在 `data_extraction_rules.xml` 中排除 `.secrets.json` 备份。
2. **自动化 `crate-type` 切换**（`src-tauri/Cargo.toml:74-76`）：在 `scripts/tauri.mjs` 按子命令（desktop debug vs android）注入或切换，杜绝手工改 `Cargo.toml` 漏提交/误提交。
3. **裁剪 `tokio` 特性**（`src-tauri/Cargo.toml:36`）：将 `features = ["full"]` 替换为实际需要的子集，减小编译开销与 Android `.so` 体积。
4. **CI 闭环**：新增 `.github/workflows/ci.yml`：
   - Frontend：`pnpm install --frozen-lockfile` → `pnpm verify`（`typecheck` + `test`）→ `pnpm build` → 主包 gzip 预算检查；
   - Rust：`cargo fmt --check` → `cargo clippy --workspace --all-targets` → `cargo test --workspace`；
   - 引入 Biome 统一 lint & format。
5. **E2E 冒烟**：利用已安装的 `playwright-core`，固化 4 条主路径（建本、会话流式、打开 PDF/数学画板、ZIP 导出导入）。

### 2.6 【P2】超大源码文件 & 文档收敛（`rc.3` 最新榜单）

- **Frontend Top 5**：`chartOptions.ts`（100.4 KB）、`engine.ts`（72.1 KB）、`sendPromptAction.ts`（68.3 KB）、`MathBoardView.tsx`（63.5 KB）、`markdownCompletions.ts`（52.6 KB）；其余：`sessionActions.ts`（51.2 KB）、`equationInput.ts`（50.5 KB）、`MaterialViewerModal.tsx`（48.0 KB）、`NoteEditorView.tsx`（43.4 KB）、`CreateResourceModal.tsx`（41.5 KB）。
- **Rust Top 5**：`src-tauri/src/lib.rs`（76.1 KB）、`schemas.rs`（71.4 KB）、`dispatch_stage.rs`（64.1 KB）、`turn.rs`（63.2 KB）、`dispatch_mathboard.rs`（55.7 KB）；其余：`models.rs`（48.4 KB）、`kernel-export/src/lib.rs`（39.0 KB）、`sessions.rs`（37.1 KB）。
- **根目录文档瘦身**：
  - `HANDOVER.md`（**777.8 KB**）→ 保留当前 + 最近 2 个版本，历史归档至 `docs/archive/`；
  - `AGENTS.md`（**109.1 KB**）→ 压缩至 **≤ 20 KB** 硬规则索引，避免 AI 上下文污染；
  - `README.md`（**103.2 KB**）→ 历史变更日志迁入 `CHANGELOG.md`。

---

## 3. 推荐执行顺序（两周收敛计划）

1. **Week 1（可靠性与成本）**：`persist_notebook_blocking` 收敛 11 处同步写盘 → `config.rs` 原子写 + 日志轮转 → `VaultStore` 脏检测 + 紧凑 `canvas.json` → `anthropic.rs` Prompt Caching 与工具 schema 裁剪。
2. **Week 2（工程化与长期健康）**：接入 GitHub Actions + Biome + Clippy → 自动化 `crate-type` + 裁剪 `tokio` → PDF 二进制 IPC 协议改造 → Android Keystore 加密 → 拆分 `HANDOVER.md` / `AGENTS.md` / `README.md` 与剩余 12 处 `as any`。
