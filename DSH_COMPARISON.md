# 鲸鲸大学堂 × DeepSeek Harness（DSH）行为对比审计

> 审计日期：2026-12-15  
> 项目快照：基线提交 `dc5e5e8` + 本轮未提交改动（文件拆分与 Edge TTS 修复，不改变下述 Harness 行为结论）。  
> DSH：本机安装版 **0.3.0-rc.2**（`@deepseek-ai/dsh`，Windows Desktop，`DSH_PROFILE=desktop`）。  
> 方法：只读检查项目源码，以及 DSH 安装包内的文档与源码（`app.asar`）。未运行真实模型调用或操作 UI。  
> 行号说明：表中“项目”的行号按拆分前基线 `dc5e5e8`；第二轮拆分后的模块位置见 `HANDOVER.md` §12.2 与附录 B。

## 结论

本项目有明确的 DSH 借鉴意图：复刻了若干名称、概念与少量协议细节（`skill`/`web_search`/`web_fetch` 工具名、技能发现优先级数字、`<skill_content>` 外壳、DSH grant record key 与 `x-dsh-auth-token` 请求头）。但它**不是 DSH 的内核移植，也不能视为语义级对齐**：权限、压缩、提示词持久化、工具执行、技能发现、会话恢复和凭据管理都有实质差异。

最需要关注的是：所谓“工作区修改/只读安全”没有 OS 沙箱；`full-access` 与 DSH 的 `danger-full-access` 审批语义相反；“本会话记住”实际是整个进程共享的授权；压缩后的系统提示词“重建”会保留旧头再插入新头。

## 一、DSH 实际版本与关键包

- 运行版本：`cordis_inspect` 的 Host `Runtime.getVersion` 返回 `0.3.0-rc.2`；安装清单 `@deepseek-ai/dsh/package.json` 同为 `0.3.0-rc.2`。
- 读取的源码/文档包包括：`dsh-system-prompt`、`dsh-tools`、`dsh-tool-bash`、`dsh-tool-user`（`ask_user`）、`dsh-tool-web`、`dsh-tool-skill`、`dsh-tool-registry-native/ptc`、`dsh-permission-presets`、`dsh-sandbox-policy`、`dsh-sandbox-local`、`dsh-user-approval`、`dsh-compaction`、`dsh-compaction-basic`、`dsh-skill-filesystem`、`dsh-credentials-local`、`dsh-deepseek-account`、`dsh-deepseek-auth`、`dsh-session-persistence-jsonl`、`dsh-session-telemetry-otel`、`dsh-client-modules`、`dsh-client-ui-chat`。
- 本次运行实例的 `Tool.listTools` 可见 `pwsh`、`ask_user_question`、`skill`、`web_search`、`web_fetch`、`read`/`write`/`edit` 等；未加载本项目的 `run_command`、`run_python`、`ask_user` 或教学舞台工具。工具随 profile/preset 组合，此列表只代表本次实例。

## 二、逐维度对照

| 维度 | DSH 实际行为 | 本项目行为 | 差异等级 |
|---|---|---|---|
| 系统提示词组织 | 固定身份模板 + 各插件按稳定 name/order 注册 section；同名按作用域覆盖，`complete` 可独占 | 硬编码 `academy:identity`、`academy:pedagogy`；分支时加 `mode:branch`；技能、工具 schema 在另一条链路注入 | 显著 |
| 系统增量、重建与持久化 | `source.sections` 写入会话日志，由 projection 恢复已提交 section；压缩后下一请求替换/重建 head | `CommittedSectionsState` 只在各会话内存中；重启从空状态重发完整头；压缩成功后 `history.insert(0, sys_msg)` 不替换旧 system 头，旧头仍留在历史中；部分组装错误被 `if let Ok` 吞掉 | 显著 |
| 动态运行上下文 | 各 owner 提供带来源的 user-role context snapshot；变化才追加，压缩后按当前事实重建 | 全部拼成一个 `canvas:state` 字符串，整串变化才发 `<system-reminder>`；字段是自拼中文画布/资料/策略摘要；压缩后置空迫使重发 | 显著 |
| 工具注册与执行管线 | `defineTool` 声明参数/规范输出，注册/作用域决定可见性；每步捕获可见定义；`pre-execute → guards → execute → post-execute → result` | 36 个手写 JSON schema + 单个 `dispatch` 字符串 `match`；`TeachingMode::allowed_tools()` 做暴露与二次白名单；没有 guard/包装器/后处理管线 | 显著 |
| ToolOutcome 语义 | 工具是能力调用：最终 content、结构化错误/呈现元数据；普通工具失败不会结束 turn；规范输出与渲染分离 | `ToolOutcome` 还带 `concludes_turn`、`suppress_prefetch`、`lesson_completed`、`ui_effect`，直接控制 AgentLoop、预取和前端 | 显著 |
| 同名/近名工具及 schema | `pwsh`/`bash`、持久 shell/后台 job，写作用 `write`/`edit`/`apply_patch`；`ask_user_question`；`web_search {queries:string[]}`；`web_fetch {url}`；`skill {name}` | `run_command {command,cwd,timeoutSecs}`、进程内 `run_python {code,timeoutSecs}`、`ask_user {title,mode,question,options,questions...}`；`web_search {query,maxResults,tag}`；只有 `skill {name}` 形态接近 | 显著 |
| 权限预设名称/默认语义 | 默认表只有 `workspace-write`（sandbox=workspace-write, approval=ask）与 `danger-full-access`（sandbox=danger-full-access, approval=never）；`auto` 可选，`custom` 派生 | 四个自定义组合：`read-only-safe`、`workspace-write`、`full-access`、`strict-silent`；`full-access` = danger-full-access + **ask**，并对破坏性字符串强制审批；与 DSH 同名概念语义相反/不等价 | 显著 |
| SandboxMode 是否真的限制文件/进程 | `sandbox-local` 在 Linux/macOS/Windows 用 bwrap/Landlock/Seatbelt/Windows ACL 限制命令及其后代；无法隔离时 fail closed；workspace-write 是真实文件效应边界 | `SandboxMode` 只参与命令分类分支；`run_command` 命中 Allow/获批准后直接启动 `powershell.exe` 或 `sh`，没有 OS 沙箱包装、ACL 或内核约束；读文件工具也不受该模式约束 | 显著 |
| 审批策略与记忆授权 | `ask` 每次交给 answerer；`never` 确定性拒绝需审批动作；只有 one-shot `allowed-once`，无 allow-always、规则记忆、撤销或授权存储；无 answerer 时 unavailable/fail closed | 有 `AllowedOnce`/`AllowedSession`；批准 session 后可按命令前缀自动放行，可填写拒绝原因；120 秒超时按失败处理 | 显著 |
| 压缩触发与预算 | 每次 pre-step 按当前路由模型的真实 contextWindow、输出预留和 headroom 计量；默认 thresholdRatio=0.8、retainRatio=0.16、headroom=65,536，可配置；支持 overflow 恢复 | 下一轮开头用上次 telemetry 的 `context_usage_pct >= 75` 触发；百分比固定按 1,048,576 窗口估算，与模型/provider 真实窗口无关；无 per-model 策略或 overflow 重试 | 显著 |
| 保留尾部与 tool_call 配对 | 从最新 surface 节点按 token 累加保留尾部；用全 surface 未闭合 tool-call 余额选边界，起点终点都要求 balanced；保护初始 system 节点；不拆 assistant/tool 单元 | 按条数固定保留尾部 4 条；仅从尾部起点遇 `Tool` 时向前退到 assistant；覆盖常见连续 tool-result 序列，但不是通用余额校验，不检查所有边界/开放 step | 显著 |
| 摘要生成与事务 | 重放原 system、工具定义和所选历史，末尾追加固定压缩指令；用回答过的最新模型或显式模型；日志记录 start/summary/replacement/end；要求 framed summary 更小、surface 稳定，失败保留原 surface | 只把所选消息文本逐条截到 1200 字，另起一个“中文压缩器”system 请求，最多 1024 输出；用当前配置模型而非最近作答模型；摘要或流为空/报错仍以占位句替换历史；无 shrink 校验、锁、重检和事务日志 | 显著 |
| 技能发现根与优先级 | rank 100 `project-dsh`、200 `project-agents`、300 custom、400 `user-dsh($DSH_HOME)`、500 `user-agents($DSH_AGENTS_HOME)`、600 bundled；项目根是工作目录最近的 `.git` 祖先；有 watcher/刷新 | 数字 rank 顺序相同，但 `project_root` 实际传入应用 `AppData/vault`；用户根直接用 `dirs::home_dir()/.dsh` 与 `~/.agents`；不按 `.git`，不读 `DSH_AGENTS_HOME`；无 watcher，每次全量重扫 | 显著 |
| 技能 frontmatter 约束 | `name`、`description` 必填，名字 kebab-case；可选 `whenToUse/metadata/disable-model-invocation/user-invocable`；调用开关接受 YAML 布尔及 true/false、yes/no、on/off、1/0；非法值跳过并告警 | 仅解析 name/description、`disable-model-invocation`、`user-invocable`；不保留元数据，不实现宽松布尔语法，无 discovery warning/complete 语义；其他字段默认忽略 | 轻微 |
| 技能注入与用户手势 | 模型目录是一次性 durable user-role 目录，变化才替换；技能只在模型调用 `skill` 或用户输入 `/name` 时加载；禁止重复加载；空目录替换会收回旧名字 | 每个教学模式自动注入对应内置技能全文；catalog 按 name/description 哈希去重；用户 `/name` 注入全文；删除全部技能时只返回 None，不发空替换；无防重复加载提示 | 显著 |
| 凭据文件格式/存储 | DSH 默认本地 provider 用版本化 `.credentials.yaml`（version:1、refs、records），严格解析字段/空值/记录种类，支持热重载；优先级为存储文件 > 启动环境 > 项目 `.env` > `$DSH_HOME/.env`；无内置 keychain provider | 自己的密钥/账号 grant 存 OS keyring，失败回退明文 `.secrets.json`；只读 `DSH_HOME` 或 `~/.dsh/.credentials.yaml` 的 refs/records；反序列化不含 version、无严格字段校验、无热重载、不读两份 `.env` | 显著 |
| grant 主字段与令牌头 | 账号记录 key 为 `deepseek-account-platform/default`，payload 为 `{version:1, token, issuer}`；请求头发 `x-dsh-auth-token`、`x-client-platform`、`x-client-version` | 使用同一 record key 与相同三主字段，可读出 DSH token；header 名相同，另带 `x-deepseek-harness-user-id` | **一致（真实兼容点）** |
| 账号 grant 附加语义 | grant 仅存 token/version/issuer；设备随机 UUID 另存同文件 `deepseek-account-platform/device`；资料卡 email/name 来自 profile API；`x-client-version` 用已安装 account 包版本 | grant 额外带可选 email/displayName；读 DSH grant 时这两项为空；忽略且从不写 DSH 的 device 记录，登录另用应用 keyring 的 device ID；`HARNESS_VERSION` 硬编码 `0.1.0`，既非项目 `0.1.11` 也非 DSH `0.3.0-rc.2` | 轻微 |
| 会话日志、恢复与事件流 | 每会话一个当前代 append-only 日志，默认 zstd 压缩帧、header/seq/surfaceOp、fsync、崩溃尾恢复、原子发布；日志是 surface/model history 的权威来源，可恢复调用中工具结果 | 每个应用进程一个随机 UUID 明文 JSONL，仅记录 `user/message`、`assistant/message`、`compaction/summary` 三类；聊天恢复靠 `canvas.json` 最近 16 条 user/assistant 文本，丢 tool 调用/结果/system/技能/提醒；没有从 JSONL 回放 | 显著 |
| 遥测 | 独立 OTel 会话日志管道；默认 `FEEDBACK_ONLY`，以明确反馈授权前缀，`DISABLED` 完全不发；与模型会话日志分离 | `telemetry.json` + `telemetry_history.jsonl` 是本地统计，记录 token/模型/上下文占用给 UI 与压缩阈值用；本次源码范围内未见 DSH 式 OTel/授权/关闭策略 | 显著 |
| 预取 | 安装包源码/文档的限定检索未发现“下一教学 Step”预取；命中都是客户端模块/HMR、页面历史预演、Office 后台任务，语义不同 | 项目独有 1-step speculative run：绑定 notebook/session/canvas rev/epoch，影子执行工具，重放事件；`commit_step` 后自动预跑下一步，用户点下一步直接消费 | 显著（项目独有） |
| 命名/UI 声称 | `dsh-user-approval` 是一次性审批 seam，没有风险等级、前缀规则或会话记忆；预设名与 knob 组合固定；`never` 是审批 knob，不等同“只读” | 卡片标“DSH-style/dsh-user-approval semantics”，却展示风险等级、前缀记忆、拒绝原因；选择器标“DSH Permission Presets”，4 个名字/组合不等同默认表；“静默拦截…对齐 dsh never 策略”把 never 简化成只读 | 显著 |

## 三、最显著的差异

1. **“工作区内修改/只读安全”不是沙箱，只是可绕过的命令分类。** DSH 用真实隔离 runner，无法隔离时返回 `SANDBOX_UNAVAILABLE`，不降级为无约束运行。项目 `SandboxMode` 只改变 `evaluate_command()` 分支，`run_command` 获准后直接起 `powershell.exe`/`sh`；一个被误判为只读或已批准的命令仍可按当前用户权限写工作区外文件、访问网络或启动任意子进程。证据：DSH `dsh-sandbox-local/README.md:12,55-61,75-85,135-138`；PRJ 基线 `kernel-tools/src/permissions.rs:155-256,268-385`、`dispatch_exec.rs:143-165`。
2. **预设名称/语义与 DSH 默认表不一致，`full-access` 尤其相反。** DSH `danger-full-access` 默认 `approval: never`（全文件访问且不弹审批），`workspace-write` 才是 `ask`。项目 `FullAccess = DangerFullAccess + Ask` 并强制破坏性审批；`ReadOnlySafe`/`StrictSilent` 是 DSH 没有的组合。证据：DSH `dsh-permission-presets/src/index.ts:160-174,200-215`；PRJ 基线 `kernel-tools/src/permissions.rs:28-59,288-301`。
3. **“本会话记住”实际是进程全局授权且无法主动撤销。** DSH 审批只有 one-shot，不提供 allow-always/规则记忆/撤销/grant store。项目的 `ApprovalGate` 在 runtime 只有一个实例，`session_allowed: Vec<String>` 按前缀写入；未找到 `clear_session_grants()` 调用，`set_preset()` 也不清空。一次勾选可影响其他笔记本/会话并跨 preset 切换继续生效。证据：DSH `dsh-user-approval/README.md:12,164`；PRJ 基线 `permissions.rs:388-455`、`approval.rs:88-109`、`kernel-runtime/src/lib.rs:281-284`。
4. **压缩后的系统提示词“重建”没有替换旧头，而且技能状态复位不一致。** `compact_session` 保留 `hist[0]` 旧 system head 并标记 `needs_rebuild=true`；下一轮 `compute_system_update()` 返回新完整头时执行 `history.insert(0, sys_msg)`，旧头仍在位置 1，后续请求带旧、新两份完整系统指令。压缩将 `last_injected_mode_skill` 置 None，却不清 `last_skill_hash`：mode skill 若在保留尾部可能重复注入；若 skill catalog 被摘要进旧区间，哈希仍匹配，模型却再也收不到目录。证据：PRJ 基线 `kernel-runtime/src/lib.rs:768-783,1255-1264,1271-1274`。这是静态代码推导的确定性分支，未抓取真实请求体观测。
5. **压缩触发、保留、摘要与失败处理都是固定启发式。** 固定按 1,048,576 窗口和上次 usage≥75%；先无条件裁剪所有超过 4000 字符的 Tool 文本；只保留最后 4 条；每条消息截到 1200 字；请求失败也生成占位摘要并丢弃旧历史。DSH 按当前路由模型真实窗口与输出预留计 token，默认 80% 压力、16% 尾部，先保护配对边界，再要求摘要更小，事务化写日志，失败保留原 surface，支持 `/compact`、模型切换与溢出恢复。证据：DSH `dsh-compaction-basic/src/{config.ts,region.ts,summarizer.ts}`；PRJ 基线 `kernel-runtime/src/lib.rs:661-799,1531-1539`。
6. **会话日志是部分诊断流，不是 DSH 式可重放权威存储。** `session_id` 是进程启动时生成 UUID，整个进程共用一份明文日志；只写 3 类事件。重启只从 `canvas.json` 恢复最近 16 条 user/assistant 文本，工具调用、工具结果、system 更新、技能提醒、运行上下文都不恢复。证据：PRJ 基线 `kernel-runtime/src/lib.rs:234-239,617-631,785-793,1149-1164,1328,1623-1626`。
7. **工具协议是应用内工作流接口，而非 DSH 通用能力接口。** `ToolOutcome` 额外承担结束本轮/抑制预取/课程完成/改 UI；`run_command` 最长 60 秒且超时直接终止，无后台 job；联网工具被伪装成 `curl` 标签送进本地命令分类器审批。同名 `web_search`、`web_fetch`、`skill` 不可当作 DSH 的直接替代。证据：PRJ 基线 `kernel-tools/src/lib.rs:64-79,282-305`、`dispatch_web.rs:13-48`、`dispatch_exec.rs:66-86,161-165`。
8. **Skill 是自动注入的教学提示词，不是 DSH 的按需能力发现。** 内置 9 个技能写到应用 vault，启动时无条件覆盖；Project 根指向 vault 不是真实工作区；按教学模式自动注入全文；目录只在哈希变化时追加，删除到空时不发替换；无 watcher。用户放在真实仓库 `.dsh/skills` 的技能不会被发现；改内置技能重启会被覆盖；改 body 不改 catalog 哈希，模型看不到变化。证据：PRJ 基线 `src-tauri/src/lib.rs:744-748`、`kernel-vault/src/lib.rs:116-176`、`kernel-skills/src/lib.rs:113-130,206-257`。
9. **DSH 凭据读取是单向、宽松、无热更新的子集；账号身份字段不完整。** 项目把 DSH 文件只当兼容读取备份，真正密钥/grant 存自己 keyring 或明文回退；解析不含 version 也不拒绝未知字段，读不了静默失败；不会写回 DSH，不读 DSH 的 email/name/device；`x-client-version` 是旧常量 `0.1.0`。证据：PRJ 基线 `kernel-auth/src/lib.rs:21,138-150,484-498,641-690,778-795,1130-1141`。
10. **预取是项目独有机制，不能从 DSH 找到行为依据。** DSH 的安装包源码/文档中未发现“Commit Step 后预跑下一教学回合”；项目会在前景完成后复制历史、追加固定的“继续下一步”用户消息、在影子文档上执行工具并缓冲 `RuntimeEvent`。这是额外模型调用成本与复杂状态；若用户不点下一步，token 已消耗。本次未运行验证其所有并发路径。证据：PRJ `kernel-runtime/src/prefetch.rs:14-32,36-102,258-286`。

## 四、真实重叠（部分对齐）

- `skill`、`web_search`、`web_fetch` 与 DSH 同名；`<skill_content>` 总体结构与技能基目录提示相近，但参数/语义并不全部相同。
- 技能发现优先级数字 100/200/300/400/500/600 与 DSH 表一致；实际根目录、环境变量解析和刷新机制不同。
- 使用 DSH 的 grant record key 且 `DeepSeekAccountGrant` 只需 version/token/issuer，能从 DSH payload 读出 token——这是最有实际价值的兼容点，但只覆盖读取。
- `x-dsh-auth-token`、`x-client-platform`、`x-api-key`、`x-deepseek-harness-user-id` 都能在 DSH 安装源码/文档找到依据；问题在于取值来源、版本、身份作用域与是否真正对齐。
- “压缩后重建 system prompt”方向正确（确实设置 `needs_rebuild`，也保留按哈希去重/按变化追加的意图），但落地的替换、持久化和状态复位不完整。

## 五、UI 文案核对

- `CommandApprovalCard` 的 “DSH-style interactive command approval … dsh-user-approval semantics”：会误导。DSH 包不内置该 human UI，且审批只有一-shot、无风险分级/前缀记忆。
- “DSH Permission Preset Selector / 对齐 DSH Permission Presets”：应称为“借鉴 DSH 的 sandbox/approval 概念的自定义预设”。4 个名称与默认表不一致。
- “静默拦截…对齐 dsh never 策略”：不准确。`never` 只决定需审批动作自动拒绝；它可以是 `danger-full-access + never`，不蕴含 read-only，也没有“只读安全”预设。
- `x-client-version: 0.1.0`：头名是 DSH 协议的一部分，但版本既不是当前鲸鲸版本也不是当前 DSH 版本。

## 六、未验证

- 未读取任何真实凭据文件内容，未验证本机有效 DSH grant、项目能否实际读出 token、真实 OAuth 或 DeepSeek API 调用。
- 未启动 Tauri 桌面/Android 应用，未复现 UI 选择器、审批卡片、压缩按钮或重启恢复；结论来自源码与已安装 DSH 文档/源码。
- 未验证项目在真实模型/provider 路由下的上下文窗口、token 计数、缓存效果与超窗行为；第 4、5 项的重复头/技能状态问题为静态代码推导，未抓取真实请求体。
- 未验证 Android 上的命令执行、嵌入 Python、技能路径与 keyring/secure-store 分支。
- DSH 实时工具列表只来自本次 delegated 普通 Agent 的 `Tool.listTools`；未逐一加载 Standard/Creator 或其他 preset。
- 预取的“DSH 未发现”只覆盖当前安装版 `@deepseek-ai/*` 源码/文档检索，未检查用户自加插件或本机第三方 bundle。
- DSH 默认文档说明 JSONL 持久化与 OTel 后端，但未核查当前 profile 实际启用的持久化/OTel 开关；不影响机制不同的判断。
- 未做安全渗透测试；未构造并执行命令分类器绕过。

## 七、建议优先级（尚未修改）

1. 先撤销误导性权限承诺：在实现真正 OS 沙箱前，把“工作区内修改/只读安全/DSH 对齐”文案降级为“命令审批策略”。
2. 调整预设与审批：重命名/移除不对应 DSH 的预设；取消或真正按会话隔离 remembered grants，并加撤销与审计。
3. 修压缩后的系统头替换与技能哈希复位；随后把压缩改成按真实模型窗口/token 预算、事务化，失败不替换历史。
4. 让会话日志成为可恢复真源：每逻辑会话独立事件日志，至少记录 tool 调用/结果/压缩/提示来源。
5. 明确工具兼容边界；若声称 DSH 兼容，需要逐项统一参数、超时、后台任务与审批语义。

## 八、第三轮处置状态（2026-12-15，追加）

> 以下状态晚于上文基线快照；上文表格保留作为审计记录。本轮具体实现与测试见 `HANDOVER.md` §13.4。

### 已处理

| 上文差异 | 处置 |
|---|---|
| 审批会话记忆（“本会话记住”= 进程级前缀授权） | **已移除整个会话授权语义**：删除 `AllowedSession`、`session_allowed`、前缀放行与 clear 接口；每次只消费一次 oneshot；前端去掉“本会话记住”按钮和 `allowed-session`，仅一次性允许/拒绝（可带原因）。Rust 权限测试更新并通过（kernel-tools 26 passed）。 |
| 预设/审批 UI 的 “DSH 风格、对齐 DSH、dsh-user-approval semantics” 声称 | **已改**：`CommandApprovalCard` 与 `UnifiedComposer` 全部去掉 DSH 对齐措辞，明确是“自定义命令审批预设（非 DSH 默认表，不是 OS 沙箱）”，并在审批卡/下拉常驻说明“只读判定基于命令字符串，不代表安全隔离；批准后以当前用户权限执行，仅本次生效”。`run_command` schema 描述、store 的 preset toast 同步更新。 |
| 压缩后 system head 旧、新并存 | **已修**：新增 `install_system_head`，`history[0]` 是 System 时原地替换；下一轮 `compute_system_update` 仍先更新 committed sections。runtime 新增系统头重建单测。 |
| 压缩后 mode skill 重复/技能目录丢失（`last_skill_hash` 未清） | **已修**：成功提交时清 `SessionConversationState.last_skill_hash`、`last_injected_mode_skill`、`last_runtime_ctx`，下轮重建目录。 |
| 压缩失败仍用占位摘要覆盖历史 | **已修**：`compact_session` 在请求/流失败、非 Stop、缺结束、空摘要时返回 Err 且不改历史、needs_rebuild、技能缓存、不写成功日志；成功路径先校验构造 next_hist 再一次性提交。 |
| `x-client-version` 硬编码旧版本 | **已修**：`HARNESS_VERSION = env!("CARGO_PKG_VERSION")`（当前 0.1.11）。 |
| DSH grant 未校验 version/issuer | **已修**：读取 DSH 兼容 grant 仅接受 `version == 1` 且 `issuer` 非空，否则忽略并回退正常认证状态；不写 DSH 文件。 |

### 仍未对齐（本轮未解决，详见 `HANDOVER.md` §13.4）

- **无 OS 沙箱**：只是字符串启发式命令审批，内建预设 id（`workspace-write`、`full-access` 等）仍是自定义表；没有 DSH 的 bwrap/Landlock/Seatbelt/Windows ACL 隔离，批准后直接以当前用户权限执行。无法在本地小改动内根治。
- **压缩预算/保留/摘要模型**：仍固定 1,048,576 窗口、上次 telemetry≥75% 触发、保留 4 条、当前配置模型做摘要；无 DSH 的真实 contextWindow/输出预留/token 尾部/事务事件日志/overflow 恢复。
- **系统提示词 sections 仅内存**：重启不恢复 committed sections；动态运行上下文仍是自拼字符串。
- **工具集与 schema/管线**：36 个手写 JSON schema + match，教学编排字段 `ToolOutcome`；未对齐 DSH defineTool/guards/post-execute 或 `pwsh`/`write`/`apply_patch`。
- **技能发现与注入**：vault 根 + 教学模式自动注入；不扫真实 `.git` 工作区、不读 `DSH_AGENTS_HOME`、无 watcher、无按需 `skill` 加载。
- **会话日志/恢复**：仍每进程随机 JSONL、仅 3 类事件，重启只从 canvas.json 恢复 16 条 user/assistant 文本；未实现 DSH 的日志 replay/surface/工具结果恢复。
- **凭据范围**：仍以自身 keyring + `.secrets.json` 明文回退为主，仅单向读 DSH grant 子集；无热重载、device 记录/profile 字段、严格全 schema。
- **预取**：项目独有（DSH 未见对应机制），属于产品设计差异。

另：本轮补了 `DESIGN_SYSTEM.md` 并完成前端颜色/字号/圆角 token 化；为所有外站 HTTP 调用加了瞬态自动重试与前端重试交互，详见 `HANDOVER.md` §13.2–§13.3。

## 九、第四轮追加（2026-12-15）：会话恢复、真实窗口压缩与技能发现

> 本节覆盖第八节中已被后续改动关闭的条目；未在本节列出的第八节未对齐项仍然有效。实现与测试细节见 `HANDOVER.md` §14。

### 已处理（功能层面对齐）

| 第八节未对齐项 | 第四轮处理 |
|---|---|
| 系统提示词 sections 仅内存、重启不恢复 | `SessionConversationState`（含 `committed_prompt`/`history`/技能 hash/运行上下文）整份持久化到 `<app_data>/session_states/state-*.json`；冷启动先读该快照，再回退旧的 16 条文本 hydration。重启后 system sections/needs_rebuild、工具调用/结果、技能状态都恢复。**仍非事件溯源日志**（见下）。 |
| 压缩固定 1,048,576 窗口、固定保留 4 条 | `RuntimeConfig.contextWindow/maxOutputTokens` 同步自 `ModelDescriptor`；预算采用 80% 可用窗口触发、16% 窗口 token 尾部保留（`context_budget.rs`），按工具配对边界回退；每次模型调用前自动检查；`ContextWindowExceeded` 时强制压缩并重试一次；telemetry 分母改为实际窗口。仍是启发式 token 估算而非 provider tokenizer，预取生成阶段不自动压缩。 |
| 技能发现根不读 `DSH_AGENTS_HOME`、项目根不是 `.git` 祖先 | `candidate_roots()` 支持 `DSH_HOME`/`DSH_AGENTS_HOME`（回退 `~/.dsh`、`~/.agents`）；新增 `find_git_project_root`，启动时从 current_dir 找最近 `.git` 祖先，找不到才回退 vault。 |
| 技能 frontmatter 布尔只接受 YAML bool | 接受 bool、true/false、yes/no、on/off、1/0 字符串及 1/0 整数；非法值跳过该技能。未知字段仍忽略。 |
| 删除技能到空目录不发送替换 | `render_catalog_delta` 在曾发过目录且当前为空时发送一次“当前已无可用技能”的失效提醒并更新 hash；技能重新出现时再次发送目录。 |

### 第四轮后仍未对齐（与 `HANDOVER.md` §14.4 一致）

- **无 OS 沙箱**：仍是字符串启发式审批；`full-access`/`workspace-write` 等内部 id 仍是自定义策略；批准后直接以当前用户权限运行。未尝试表面上的 AppContainer/ACL 改造。
- **工具协议/管线**：36 个手写 schema + match、教学编排型 ToolOutcome；未实现 DSH defineTool/guards/post-execute 或 `pwsh`/`write`/`apply_patch` 等价工具集（属于产品专属扩展）。
- **技能自动注入**：运行时仍按教学模式主动注入当前模式 skill 与 selective skills，不是纯按需 `skill`；无 watcher（但每次 list 重扫磁盘，相当于每轮发现变更）；`whenToUse`/metadata 仍忽略。
- **会话/审计日志**：重启恢复改用每会话**状态快照**，但全局 JSONL 仍只有 3 类事件，不是 DSH 的 append-only surface 日志/事件溯源，不能完整重放/恢复并发中途工具结果。
- **凭据范围**：仍以自身 keyring/`.secrets.json` 为主，单向读 DSH grant 子集（每次调用读文件，无显式热重载 watcher）；无 DSH device 记录/profile email 回填；`.secrets.json` 明文回退、`get_speech_config` 返回 localApiKey 等既有问题未改。
- **预取**：项目独有推测执行仍保留，与 DSH 没有对应项。
- 其他：token 估算并非真实 tokenizer；显式 `/compact` 选模型等细节未逐项照搬。

**第四轮验证**：`pnpm exec tsc --noEmit` / `pnpm build` 通过；`cargo check --workspace --locked --tests` 0 warning；`cargo test --workspace --locked` **97 passed / 0 failed / 2 ignored**；`pnpm tauri dev` 实机再次启动并截图确认。
