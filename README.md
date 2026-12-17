# 鲸鲸大学堂（Jingjing Academy）1.1.3-alpha

AI 深度融合学习软件：Tauri v2 + React 19 + TypeScript + 纯 Rust Kernel + Material Design 3。支持笔记本/资料精读、自由画布、思维导图、数学画板（2D JSXGraph + 3D SVG）、Slide 分镜、闪卡、Step 单步讲解与小鲸鱼助教语音。

## 1.1.3-alpha 重点（导图 ID 安全 / 逐文件 Step 历史）

- **`mindmap_upsert_node` 不再允许重复 ID**：新增节点必须使用全树唯一 ID（不能复用根节点 `mm-root`）；已有 ID 只有在是 `parentId` 的直接子节点时才可更新，换父节点复用会返回可操作的 `MINDMAP_ID_CONFLICT`，父节点不存在返回 `MINDMAP_PARENT_NOT_FOUND`，失败不修改导图也不消耗新增配额。旧版没有“把新节点静默挂到根”的回退分支。
- **旧的重复 ID 自动修复**：加载/保存文档时递归检查导图根和每个会话快照；重复出现时保留第一次（根），后续改为确定性唯一后缀（如 `mm-root-2`、`mm-root-3`，不覆盖已有 ID）。1.1.2-alpha 在 pad 上写坏的 `mm-root` 子节点会被修复，文字、备注、children 全保留。
- **每个文件有自己的 Step 历史**：`CanvasDocument` / `SessionStageData` 新增 `stepHistories`（Rust `step_histories`），`steps` 始终属于当前 active file，其他文件归档待切换；手动文件切换、`open_teaching_stage` 的 AI 切换、后台回合 open-stage 都会先归档当前文件再恢复目标文件历史。切换后导图不再显示旧画布的 `Step 12 / 13` 气泡和建议；切回画布会恢复它自己的 Step 列表；每个文件的 Step 从 1 重新编号。
- **旧数据迁移与防残留**：pre-1.1.3 只有一个共享 `steps` 列表且没有 per-Step 文件标记；加载时先保守地把旧列表视为 canvas 历史，再按 `focus.targetCardId` 做目标归属：明确指向导图节点、且不是任何 canvas 卡片 ID 的旧 Step 会归还导图（pad 上旧 Step 13 → 导图 Step 1，画布恢复自己的 12 步），并按文件重排 `stepIndex`；无目标/歧义的旧 Step 保留在 canvas 归档。若 active file 是导图/数学/Slide 等，则先把旧列表归档到 canvas 并清空当前文件 Step，同时清掉引用了不存在快照的旧 `viewState`（Step 模式、index、气泡、完成态、下一步建议）。即便文档已被中间版迁移过，失效的 “Step 13 with zero steps” 视图也会被修复。
- **验证**：Rust `cargo test --workspace --locked` **157 passed / 0 failed / 2 ignored**，`cargo check --workspace --locked --tests` 0 warning；`pnpm build` 通过；Playwright store 回归覆盖跨文件往返、旧数据迁移、失效 viewState 清理与重复 ID 修复（详见 [HANDOVER.md](./HANDOVER.md) §36）。

## 1.1.2-alpha 上版重点（同一会话多文件 / 舞台切换）

- **AI 可以在任意学习模式切换同一会话的文件**：`open_teaching_stage` 不再只在通用对话模式可用。CanvasStep、MindmapStep、SlideStep、MathStep、SocraticDrill、PaperReading、ExamMode、FlashcardMode 都能主动切换到同一会话已有的画布 / 思维导图 / 数学画板 / Slide / 知识小卡，切换不会删除原文件；Concierge 仍不可切换，预取回合调用会被 `PREFETCH_BLOCKED` 拦下。
- **切换后彻底换掉旧文件上下文**：修复了 `open_teaching_stage` 成功后模型仍拿着 CanvasStep 的 skill 提醒、工具清单与旧文件上下文，反复声称没有 `mindmap_upsert_node`、只肯调用 `canvas_upsert_card` 的问题。现在切换后会立即更新当前模式 / 工具 schema / 活动文件快照，并用可见对话文本重建干净的模型上下文，重新注入新 stage 的 skill 与文件清单；可见历史与文件内容保留。
- **正确清理文件间视图状态**：AI 或手动切换文件时，`stepMode`、`activeStepIndex`、焦点气泡/姿态、`lessonCompleted`、下一步建议、预取候选一并清理并写回 `viewState`，不把旧文件的 Step / 焦点带进新文件；重复切到同一 stage 则保留当前状态。文件上下文现在逐项列出当前会话的卡片 / 导图节点 / 画板对象 / Slide / 词卡 / 笔记数量。
- **失败的工具不再伪造文件**：只有成功执行的阶段工具才会推断并记录 `launchedStage` / 切换文件；失败的 `mindmap_upsert_node` 不再造出假 `.mindmap` 条目。`notebook_read_state` 与同回合后续工具也会立刻看到切换后的 activeStage / teachingMode。
- **验证**：Rust `152 passed / 0 failed / 2 ignored`，`pnpm build` 通过；真实平板（Android 17 / arm64，release 签名）已验证 CanvasStep→MindmapStep 与 MindmapStep→CanvasStep 双向切换，均成功调用目标文件工具并保留两份文件内容（详见 [HANDOVER.md](./HANDOVER.md) §35）。1.1.1-alpha 的静默预取 / 追问分支、Step 节奏、TTS 自动推进、Slide 先备课再开讲等既有能力保留。

## 1.1.0 稳定版基线（1.1.2-alpha 仍保留）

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

- Windows：`pnpm tauri build --no-bundle`，把 `src-tauri/target/release/jingjing-academy.exe` 改名 `鲸鲸大学堂.exe`，连同 `WebView2Loader.dll` 与 `使用说明.txt` 打 zip。直接运行请用 `release/win-ready-1.1.2-alpha/`（已设 Medium integrity）。
- Linux ARM64：WSL 中按 `.tmp/wsl-linux-build.sh`/`HANDOVER.md` 说明交叉构建 deb（使用 `tauri.linux-build.json` 覆盖 ASCII productName）。
- Android：临时把 `src-tauri/Cargo.toml` 根包 `crate-type` 改为 `["staticlib","cdylib","rlib"]`，`pnpm tauri android build --target aarch64 --apk --ci`，构建后还原 `["rlib"]`。正式 release 签名需在 `src-tauri/gen/android/keystore.properties`（gitignored）提供 `storeFile/storePassword/keyAlias/keyPassword`；缺少时仅回退 debug 签名用于本地调试，**不可作为正式发布包**。release 签名材料备份在 `release/android-signing/`。

## 1.1.2-alpha 交付产物（`release/`，gitignore）

- Windows x64 portable：`鲸鲸大学堂_1.1.2-alpha_x64_portable.zip`（19,518,479 B，SHA-256 `03d15a55451585e68c67880305a5d1f59305c6b6919cbd941577f51e71dfe695`）；可运行目录 `release/win-ready-1.1.2-alpha/`（exe + WebView2Loader.dll + 使用说明.txt，已设 Medium integrity；exe SHA-256 `4f1ce54c593ca5a7426ed3a796a4775ce67251adcbbe081009113c855886cac7`）。
- Linux ARM64：`JingjingAcademy_1.1.2-alpha_arm64.deb`（18,053,112 B，SHA-256 `19789321a67e5695e1c6a40c2869c4619af66da057f7e8ef245caf6067aceb72`）。
- Android arm64：`鲸鲸大学堂_1.1.2-alpha_arm64.apk`（83,633,258 B，SHA-256 `097a43e446b1a8b19b6801a5ecd81335bb30df0293add0a1649e25a685192a46`；versionName 1.1.2-alpha / versionCode 1001003，release keystore 签名）。真机验证、日志与边界见 [HANDOVER.md](./HANDOVER.md) §35。

## 发布与安全约定

- Android 1.1.2-alpha 沿用 release keystore 签名（证书 SHA-256 `09:60:97:20:BE:96:FF:6A:3A:99:4D:C6:A7:E5:C3:97:8D:32:2F:3D:D2:93:A6:35:FE:ED:DD:00:C1:82:8C:75`），versionName **1.1.2-alpha** / versionCode **1001003**（高于 1.1.1-alpha 的 1001002，可由同签名 1.1.1-alpha 直接覆盖升级）；与更早的 debug 签名 rc1/rc2 不能直接覆盖安装，升级前请用应用内「导出笔记本」备份，或保留测试机上的 debug 验证包。
- 密钥库与凭据在 `release/android-signing/`（gitignored）；请把它备份到安全位置，丢失后无法为已装机版本发布升级签名。
- `usesCleartextTraffic=false`（release），仅允许 `localhost` 域（含 `tauri.localhost`）走明文 WebView 资源；`allowBackup=false` 且禁用云备份/设备迁移；不授予前端 `fs` 或 `opener` 能力。
- 已知残余：Android 系统 Back 逐层关闭弹窗、Rust 整份文档并发保存/取消链路与 release 之外的通用签名校验等仍按 [HANDOVER.md](./HANDOVER.md) 中遗留项跟踪；Linux ARM64 与 release 签名 APK 未在对应真机逐项点验（功能相同的 debug 验证包已在平板真机通过）。

## 许可

MIT，见 [LICENSE](./LICENSE)。
