# 鲸鲸大学堂（Jingjing Academy）1.1.1-alpha

AI 深度融合学习软件：Tauri v2 + React 19 + TypeScript + 纯 Rust Kernel + Material Design 3。支持笔记本/资料精读、自由画布、思维导图、数学画板（2D JSXGraph + 3D SVG）、Slide 分镜、闪卡、Step 单步讲解与小鲸鱼助教语音。

## 1.1.1-alpha 重点（Step 模式重构）

- **先写完，再展示**：异步预取只在影子缓冲里完成整套思考、工具调用和 Step 提交；运行中这些半成品不发送给前端，也不在抽屉/Step 栏露出下一 Step。失败或已失效的预取只静默清空。
- **完成候选进入 Step 栏**：预取完成只发一份最小就绪信号（job/turn/notebook/session、base revision、`nextStepNumber`、prompt），前端显示「Step N+1 · 已预生成」圆点。用户点候选或「下一步」时才把完整回合事件重放为正式对话并进入该 Step；当前 revision/session 不匹配、编辑、切会话或消费后候选立即消失。生成中点击下一步仍合流等待同一任务。
- **真正隔离的多追问分支**：Step 模式下对话抽屉（含移动端对话面板与 Step 条「打断提问」）只显示当前 Step 的追问分支，主线历史不再混入；在该 Step 发消息会自动新建并进入一条追问分支，也可先「新分支」再输入。每条分支是独立隐藏会话，独立保存自己的消息、模型上下文以及可修改的画布/导图/数学画板/笔记副本；可用分支标签切换多个追问，允许在分支里改画布，但不能 `commit_step` 或 `handover_control`，也不触发主线预取/自动推进。**退出 Step 模式会先切回主线并恢复完整主线对话**；分支不出现在 Hub/Sidebar 会话列表，删除主线会级联清理分支。
- **旧能力保留**：Canvas / 思维导图 / 数学画板继续自动预取；Next 合流、TTS 自动推进、一键全图、自动播放及 Slide 先备课再开讲均在主线行为不变（分支中禁用自动推进）。本轮后端新增 `fork_session_state`，Rust 全量单测 150 passed / 2 ignored（另新增候选事件元数据与分支上下文隔离单测）。

## 1.1.0 稳定版基线（1.1.1-alpha 仍保留）

- **讲解气泡只由工具填写**：`stage_point_and_say.bubble` / `commit_step.bubble` 是唯一讲解来源，模型正文里的“我先查看资料/我已读完…”等铺垫不再被误当作讲解；`commit_step` 内置讲解气泡护栏，前端也拒绝过程元话语。
- **预取改为静默生成（1.1.1-alpha 重构，取代此前的抽屉预览）**：1.1.0 曾把运行中的思考/工具/正文实时显示在对话抽屉；1.1.1-alpha 起预取运行中对用户完全不可见，只在完整提交后把下一步候选放进 Step 栏，详见上节与 [HANDOVER.md](./HANDOVER.md) §34。
- **阅读当前 Step 时预推演下一步**：用户看到非最终 Step 时，前端就在后台用与「下一步」完全相同的 prompt 做多轮影子推演；只有 prompt、笔记本/会话、文档 revision 全部匹配才在点击「下一步」时重放，任何编辑/切会话/其他提问都会丢弃或取消。**若点击时预取仍在生成，会合流等待同一份预取，而不是取消重跑**；仅在 Canvas / 思维导图 / 数学画板启用，不用于 Slide/分支/结课。
- **更长讲解不再出现滚动条**：小鲸鱼气泡按句子分页展示（约 72 字/页，保留公式与 Markdown 强调），翻页只按阅读计时；TTS 在后台按自己的 96 字分段顺序生成并预取下一段，不与页面切换同步。自动播放等语音实际播完再切下一步；语音未播完不显示“本节讲解已完成”；一键全图只生成不朗读。Markdown 笔记工具栏也提供朗读按钮。
- **更多更稳的 TTS 通道**：系统语音（离线 Web Speech）、DeepSeek 官方、OpenAI 兼容端点（本地 Kokoro、硅基流动 CosyVoice2、OpenAI `gpt-4o-mini-tts` 预设），Edge TTS 仅保留为免密钥备选且会在失败时回退系统朗读。
- **数学画板**：修复 CSP 下函数不绘制（不再经过 eval），函数与滑动条实时更新；2D 头部缩放持久化且不污染撤销栈；Step/讲解态小鲸鱼在数学舞台可见。
- **审计加固**：去除 git 只读自动放行与只读命令绕过；笔记本导出路径段彻底消毒；只读凭据缓存随自定义提供商变更清理；回退密钥文件损坏/读取失败不再被空存储覆盖；API Key 写入/删除持久化成功后才进入缓存；默认关闭 Android 自动备份、收紧 release 明文流量、移除未使用的前端 opener 权限与死 CSP token；KaTeX 升级至无生产依赖告警版本。
- **可维护性拆分**：`diagramRuntime.ts`、`ChartBuilderModal.tsx`、`MathBoardView.tsx`、`MathBoard3DView.tsx`、`mathboard/engine.ts` 已拆为职责清晰的模块并保留原导出；小鲸鱼气泡/消息时间线/步骤流程与存储动作的去重清理见 [HANDOVER.md](./HANDOVER.md)。
- **终审定稿优化**：3D 数学表达式与 2D 共用标量 AST 白名单/编译缓存，拒绝 `ones/zeros/range/matrix/random` 等矩阵与不确定构造；Android 内嵌 Python 工作线程设存活上限；Next 合流等待时点「停止」不再迟到应用；清理未引用 barrel/公开方法/旧 `prefetchReady` 协议状态，合并格式化、HTML 转义、透明色、附件过滤、预取事件构造与抽屉记录渲染等重复实现；新增资料删除边界单元测试与预取预览状态回归。
- **Android Python 兼容性升级与数据保护**：Android 内置 RustPython 0.6（Python 3.14 alpha）开启 `host_env` 与 `ssl-rustls`，支持 `os/pathlib` 文件读写、`traceback`、`ctypes`、`ssl/urllib` HTTPS、从当前笔记本工作区 import 本地纯 Python 模块等大部分标准库；以当前笔记本工作区为 cwd/HOME，并兼容 `sys.argv`、`sys.path`、`__file__`、UTF-8 `stdout.buffer` 与完整异常栈。通过随包 libffi 与 NDK compiler-rt 静态链接解决 Android 无系统 libffi 的问题；仍不支持 `sqlite3`、`numpy` 等第三方/C 扩展，且不是沙箱。修复多次执行触发 TLS 耗尽闪退（单常驻 worker + threading feature）；一键全图/普通 turn 期间手动新建的卡片不再被 AI 后续快照吞掉；删除会话会同步清理关联试题集/任务与活跃工作副本；学习资料读写/批注/删除均限制在当前活跃笔记本，切换笔记本清空附件选择；Mermaid 语法错误不再向页面 `body` 泄漏巨型错误 SVG。

## 构建与测试

要求 Node.js >= 22.13（实测 v24.18）、pnpm（实测 11.23）、Rust GNU 工具链（Windows：`x86_64-pc-windows-gnu`）与 Tauri 2 CLI。

```powershell
pnpm install --frozen-lockfile
pnpm exec tsc --noEmit
pnpm build
cd src-tauri
cargo +stable-x86_64-pc-windows-gnu check --workspace --locked --tests
cargo +stable-x86_64-pc-windows-gnu test --workspace --locked
```

- Windows：`pnpm tauri build --no-bundle`，把 `src-tauri/target/release/jingjing-academy.exe` 改名 `鲸鲸大学堂.exe`，连同 `WebView2Loader.dll` 与 `使用说明.txt` 打 zip。直接运行请用 `release/win-ready-1.1.1-alpha/`（已设 Medium integrity）。
- Linux ARM64：WSL 中按 `.tmp/wsl-linux-build.sh`/`HANDOVER.md` 说明交叉构建 deb（使用 `tauri.linux-build.json` 覆盖 ASCII productName）。
- Android：临时把 `src-tauri/Cargo.toml` 根包 `crate-type` 改为 `["staticlib","cdylib","rlib"]`，`pnpm tauri android build --target aarch64 --apk --ci`，构建后还原 `["rlib"]`。正式 release 签名需在 `src-tauri/gen/android/keystore.properties`（gitignored）提供 `storeFile/storePassword/keyAlias/keyPassword`；缺少时仅回退 debug 签名用于本地调试，**不可作为正式发布包**。release 签名材料备份在 `release/android-signing/`。

## 1.1.1-alpha 交付产物（`release/`，gitignore）

- Windows x64 portable：`鲸鲸大学堂_1.1.1-alpha_x64_portable.zip`（19,363,802 B，SHA-256 `105906c2f3b631103b9d7a9393a7be830e672d2f4681b3cf08a0b0bc4d6f5f43`）；可运行目录 `release/win-ready-1.1.1-alpha/`（exe + WebView2Loader.dll + 使用说明.txt，已设 Medium integrity）。
- Linux ARM64：`JingjingAcademy_1.1.1-alpha_arm64.deb`（17,871,504 B，SHA-256 `b798ad5327ec95f7a6ff8a9c7cd606587f2e81d5ea423d9768f0c1c8d9dff666`）。
- Android arm64：`鲸鲸大学堂_1.1.1-alpha_arm64.apk`（83,276,694 B，SHA-256 `11d25610a2774278a4ea07190edaec917f6668ccae75571717dab255ba539cd3`；versionName 1.1.1-alpha / versionCode 1001002，release keystore 签名）。真机验证、日志与边界见 [HANDOVER.md](./HANDOVER.md) §34。

## 发布与安全约定

- Android 1.1.1-alpha 沿用 release keystore 签名（证书 SHA-256 `09:60:97:20:BE:96:FF:6A:3A:99:4D:C6:A7:E5:C3:97:8D:32:2F:3D:D2:93:A6:35:FE:ED:DD:00:C1:82:8C:75`），versionName **1.1.1-alpha** / versionCode **1001002**（高于 1.1.0 的 1001001，可由同签名 1.1.0 直接覆盖升级）；与更早的 debug 签名 rc1/rc2 不能直接覆盖安装，升级前请用应用内「导出笔记本」备份，或保留测试机上的 debug 验证包。
- 密钥库与凭据在 `release/android-signing/`（gitignored）；请把它备份到安全位置，丢失后无法为已装机版本发布升级签名。
- `usesCleartextTraffic=false`（release），仅允许 `localhost` 域（含 `tauri.localhost`）走明文 WebView 资源；`allowBackup=false` 且禁用云备份/设备迁移；不授予前端 `fs` 或 `opener` 能力。
- 已知残余：Android 系统 Back 逐层关闭弹窗、Rust 整份文档并发保存/取消链路与 release 之外的通用签名校验等仍按 [HANDOVER.md](./HANDOVER.md) 中遗留项跟踪；Linux ARM64 与 release 签名 APK 未在对应真机逐项点验（功能相同的 debug 验证包已在平板真机通过）。

## 许可

MIT，见 [LICENSE](./LICENSE)。
