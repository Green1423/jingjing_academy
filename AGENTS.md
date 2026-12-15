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
cargo +stable-x86_64-pc-windows-gnu test --workspace --locked    # 41 passed, 2 ignored (Edge TTS 联网测试)
```

- 必须用 GNU 工具链（默认 MSVC 缺 `link.exe`；原项目也使用 `x86_64-pc-windows-gnu`）。
- gcc 编译 C 依赖时需要可写的 TEMP；在 DSH 沙箱中把 `TEMP`/`TMP` 指向 `D:\Projects\jingjing_academy\.tmp`（已忽略）。
- `pnpm install` / `pnpm build` 在受限沙箱中可能因 esbuild 启动子进程报 `spawn EPERM`，需要放宽权限。
- `pnpm tauri ...` 通过 `scripts/tauri.mjs` 启动 Tauri CLI：会自动把 `%USERPROFILE%\.cargo\bin` 补进子进程 PATH，并在 Windows 上默认设 `RUSTUP_TOOLCHAIN=stable-x86_64-pc-windows-gnu`（调用方已设值时不覆盖）。`pnpm tauri info` 已验证能找到 cargo；直接运行裸 `cargo` 仍按 AGENTS 下方命令显式加 `+stable-x86_64-pc-windows-gnu`。
- 本次未验证 `pnpm tauri dev/build`、Android 构建与真实模型调用。Android 构建前按 `src-tauri/Cargo.toml` 注释把 `crate-type` 恢复为 `["staticlib", "cdylib", "rlib"]`。
- `tsconfig.json` 已启用 `noUnusedLocals`/`noUnusedParameters`；`pnpm build` 会因为未使用符号失败。Rust 的 `cargo check --workspace --locked --tests` 当前应保持 **0 warning**，不要重新引入未使用字段/依赖。

## 改代码前必须知道的不变量

1. `CanvasDocument` 顶层舞台字段是**活跃会话工作副本**；`StudySession.stageData` 才是各会话快照。`StudySession.activeStage` 决定渲染哪个舞台；`activeTab` 当前只写不读。
2. 所有编辑走 `mutateDocument`（整份文档异步保存、无 debounce/无确认）；前端 store 与 Rust 侧都会写 `canvas.json`，存在 last-write-wins 风险。
3. 后端会话隔离按 `turn_key = session:<notebookId>:<sessionId>`；`document/history/focus/prefetch_slot` 是全局单例。`set_document()` 在可见 notebook/activeSessionId 变化时会 bump `history_epoch` 并清全局缓存/预取；预取缓冲绑定 turn_key，命中时会把历史写入 `session_states` 并持久化消息。改动这部分逻辑必须同时检查 epoch、session_states 与预取槽（HANDOVER §8-A、§11）。
4. 教学回合事件流是 `RuntimeEvent`（Rust）→ Tauri `Channel` → `sendPrompt` 的 switch；Concierge 走另一个精简 switch。改事件必须两边都查。
5. StepSnapshot 只含 cards/edges/focus；branch 目前只是提示词标签，不写 `branches`。
6. 运行时设置（RuntimeConfig）持久化在 `<app_data>/runtime_config.json`，主题在 localStorage（`jj_theme_mode`/`jj_theme_seed`）。新增配置字段请同步 `RuntimeConfig` 类型与持久化测试。

## 安全红线（详见 HANDOVER §8-A）

- 工具白名单在 `ToolEngine::execute_one_allowed()` 里做了执行层二次校验；**新增工具执行路径必须调用它**，不要直接 `execute_one()`。`run_python`、`web_search`、`web_fetch`、`run_command` 都会过 `ApprovalGate`；预取通过 `StudyToolContext.prefetch=true` 禁止真实副作用工具。
- `authorize_provider()` 已按 provider 配置绑定凭据允许的 origin；修改 provider/端点/模型探测相关代码时不要删掉这层校验。
- 闪卡 SVG 经 `sanitizeSvgIllustration()` 白名单净化，Tauri CSP 已收紧；**CSP 尚未在 `pnpm tauri dev` 桌面端实测**，改动 CSP 后必须验证 IPC/资源加载。
- 密钥回退文件 `.secrets.json` 仍为明文（移动端/无 keyring 时使用）；不要把新秘密直接写进别的明文文件。
- 命令权限分类器非 OS 沙箱；只读快路、会话级前缀授权仍有边界，见 HANDOVER §11.2。
- 不要在没有备份/测试的情况下改 `kernel-runtime` 的取消、持久化、预取逻辑。

## 文档与测试

- 无前端测试与 lint；Rust 现有 43 个单测（41 通过、2 个 Edge TTS 联网 ignored），但仍缺少 `run_turn`/预取/压缩的集成测试。改核心逻辑请先补测试。
- Edge TTS 对微软 WebSocket 偶发重置最多重试 3 次（每次新连接/新 token，必须收到 `Path:turn.end`）；前端用 Blob URL 播放（不再用 `data:` URL），失败会 toast 并回退 Web Speech。改语音链路不要退回单次尝试或静默失败。
- 与 DSH 的差异审计（权限非沙箱、压缩/系统头问题、技能/日志/凭据差异等）见 `HANDOVER.md` §12.4 与 `DSH_COMPARISON.md`；那些是未修事项，不要当作已对齐。
- `pnpm dev` 是浏览器预览（AI 回复与后端均为 mock）；验收必须在 Tauri 桌面/移动端进行。
- `HANDOVER.md` 是接手文档（原始风险见 §8，第一轮修复见 §11，第二轮拆分与 DSH/设计规范审计见 §12）；如架构或流程有变，请同步更新它。
