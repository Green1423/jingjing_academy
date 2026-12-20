# 鲸鲸大学堂（jingjing_academy）性能优化专项报告

> **测量基准**：`2.0.0-rc.3`（commit `5cebda7`）
> **代码规模**：前端 **76,565 行 TS/TSX** + Rust 后端 **38,288 行**（共 **114,853 行**）
> **测试基线**：`pnpm test` **55/55 通过（275.1 ms）**
> **配套报告**：[OPTIMIZATION_SUGGESTIONS.md](./OPTIMIZATION_SUGGESTIONS.md)、[M3_UI_AND_MOTION_AUDIT.md](./M3_UI_AND_MOTION_AUDIT.md)

---

## 1. 核心性能指标快照（实测）

### 1.1 构建产物总览（`dist/`）

| 目录 | 体积 | 文件数 | 说明 |
| --- | ---: | ---: | --- |
| `dist/assets/` | **14.09 MB** | 183 | Vite JS/CSS/JSON 分包（含大量按需 Mermaid/ECharts 子图 chunk） |
| `dist/pdfjs/` | **2.73 MB** | 190 | `cmaps/` **1,140.4 KB**（169 文件）、`wasm/` **871.1 KB**（5 文件）、`standard_fonts/` **779.3 KB**（16 文件） |
| `dist/sprites/` | **0.69 MB** | 8 | 8 张鲸鱼娘 PNG 立绘（**709.7 KB**，启动即全量预加载） |
| **合计** | **17.51 MB** | **381** | — |

### 1.2 最大分包清单（`dist/assets/` ≥ 100 KB，实测 Gzip）

| 分包 | Raw | Gzip | 加载时机 | 优化评估 |
| --- | ---: | ---: | --- | --- |
| `pdfEngine-DO6fHZS5.js` | **1,690.9 KB** | **524.7 KB** | 按需（开 PDF/视觉检查） | ✅ 已隔离出主包；内联 worker 以兼容 Android WebView |
| `elk-O5DQBFGD-Di9MF_uY.js` | **1,484.2 KB** | **454.4 KB** | 按需（Mermaid ELK 布局） | ✅ 懒加载，仅特定图表触发 |
| **`index-eOpJ2jjK.js`** | **1,185.4 KB** | **349.2 KB** | **首屏关键路径** | 🟡 较 `beta.14` 已降 **64.2%**，仍可下探至 **250 KB gzip** 以下 |
| `echarts-DBja_ZyM.js` | **1,108.9 KB** | **372.2 KB** | 按需（图表渲染） | 🟡 若只用部分图型，可评估按模块引入 (`echarts/core`) 减半 |
| `engine-CpI0EPKS.js` | **1,027.6 KB** | **266.8 KB** | 按需（JSXGraph 数学画板） | ✅ 懒加载 |
| `world-DXrcjxWg.json` | **986.6 KB** | **277.9 KB** | 按需（世界地图） | 🟡 简化为 TopoJSON 可压至 **100–250 KB raw** |
| `mermaid.core-C6uH6NDj.js` | **667.4 KB** | **164.2 KB** | 按需（流程图） | ✅ 懒加载 |
| `scalarExpr-57yoRz6g.js` | **658.3 KB** | **190.5 KB** | 按需（`mathjs` 表达式） | 🟡 体积偏大，可审视 `mathjs` 树摇与轻量化替代 |
| `cynefin-EF2NZ3EQ-DKwnusA7.js` | **642.2 KB** | **136.4 KB** | 按需（Mermaid 子图） | ✅ 懒加载 |
| `cytoscape.esm-DgDGWS3_.js` | **441.4 KB** | **140.8 KB** | 按需（Mermaid 子图） | ✅ 懒加载 |
| `slideInspectDom-DybAPZ-6.js` | **200.6 KB** | **61.8 KB** | 按需（视觉检查） | ✅ 懒加载 |
| **`index-BaYW4lfq.css`** | **189.8 KB** | **31.4 KB** | **首屏关键路径** | ✅ 较 `beta.14` 已降 15 KB（已移出 XYFlow CSS） |
| `usecaseDiagram-*.js` | 186.2 KB | 49.7 KB | 按需 | ✅ 懒加载 |
| `MathBoardStage-*.js` | 177.9 KB | 49.3 KB | 按需 | ✅ 懒加载 |
| `ChartBuilderModal-*.js` | 176.4 KB | 61.6 KB | 按需 | ✅ 懒加载 |
| `StageActionControls-*.js` | 168.0 KB | 53.1 KB | 按需 | ✅ 懒加载 |

### 1.3 `beta.14 → rc.3` 首屏关键路径演进

```text
beta.14  index-*.js:  █████████████████████████████████  3,309.2 KB raw  (998.2 KB gzip)
rc.3     index-*.js:  ████████████                       1,185.4 KB raw  (349.2 KB gzip)  [-64.2% raw / -65.0% gzip]
Target   index-*.js:  ████████                             ~800 KB raw   (~240 KB gzip)   [进一步拆 vendor + 按需图标]
```

---

## 2. 首屏启动与资源加载性能

### 2.1 主包进一步瘦身空间（`349.2 KB gzip` → 目标 `~240 KB gzip`）

1. **`vite.config.ts` 增加 `manualChunks`**：将稳定第三方依赖（`react-vendor`、`radix-vendor`、`katex`、`zustand`）与业务代码分离，应用小版本升级时 WebView 缓存命中率大幅提高，避免每次发版重解析 1.2 MB。
2. **首屏立绘压缩（`public/sprites/*.png`：709.7 KB）**：`App.tsx` 启动即预加载 8 张 PNG；转为 **WebP/AVIF** 通常可缩至 **160–280 KB**，解码时间与内存同步降低（尤其 Android 低内存平板）。
3. **非核心视图懒加载收口**：`App.tsx` 目前已懒加载 9 个低频视图/弹层；`NotebookHubView` 和 `SessionView` 中较重的子面板可继续保持按需加载。
4. **`echarts` 按需导入（省 ~150–220 KB gzip）**：当前 `import('echarts')` 全量引入了 1.1 MB；改用 `echarts/core` + 按实际用到的图型/组件注册，可显著降低图表首次打开延迟。
5. **`world.json`（986.6 KB raw / 277.9 KB gzip）**：地理图表使用简化 TopoJSON 或低精度 GeoJSON 可降 **70%+**。
6. **PDF.js 离线资产体积**：`dist/pdfjs/cmaps/` 占 1.14 MB（169 个 bcmap），仅影响安装包体积而非首屏加载；若主要面向简体中文/英文，可评估剔除罕见语种 CMap（如韩文/日文/古老扩展前先确认用户需求）。

---

## 3. 前端运行时、渲染与内存性能

### 3.1 已经做好的部分（`rc.3` 实测确认）

- 全项目 **`useAcademyStore()` 无 selector 订阅 = 0**；
- **`backdrop-blur` = 0**、**`transition-all` = 0**（Android WebView GPU 合成负担显著下降）；
- `sendPromptAction.ts` 已落地 **`rAF` 帧级流式 Delta 合批**；
- `MathMarkdown.tsx` 已加入 `React.memo`、按需动态加载 `diagram/hydration` 与 512 项 **`KATEX_CACHE`**；
- `pdfEngine.ts` 已实现 `MAX_CACHED_PDFS = 3` LRU 驱逐 + `destroy()` 释放，`targetScale` 限制在 `[1.0, 1.8]`。

### 3.2 剩余运行时热点与优化建议

| 优先级 | 热点 | 实测依据 / 影响 | 具体优化方案 |
| --- | --- | --- | --- |
| **P1** | **流式长回复 `MathMarkdown` 仍重跑整篇解析** | `MathMarkdown.tsx:46` 对完整 `content` 每帧重新正则切分；`KATEX_CACHE`（512 项）命中后未移至 MRU，实际为 FIFO 淘汰 | ① 按闭合 `\n\n` 与代码块围栏把历史稳定段落缓存/memo，只重算尾部增长块；② 将 `KATEX_CACHE` 命中时 `delete` + `set` 改为真正 LRU |
| **P1** | **`docUndoStack` / `docRedoStack` 内存膨胀** | `documentActions.ts:53,75,93` 各保存最多 **30 份完整 `CanvasDocument`**（总计最多 60 份，含全部会话与 Step 历史） | 改为仅入栈当前会话的 `stageData` 切片，或按序列化字节预算动态截断栈深，或改用 `immer` patches |
| **P1** | **长列表无虚拟化 / 无 `content-visibility`** | `package.json` 虚拟化库 = **0**；全 `src/` `content-visibility` = **0**。超长对话、大题库、多会话侧栏节点数随历史线性增长 | 短期对历史消息项 / 题库卡片加 `content-visibility: auto; contain-intrinsic-size: 0 96px;`（零依赖、立即降低布局与绘制耗时）；长期对超长对话/题库评估 `@tanstack/react-virtual` |
| **P1** | **侧栏/抽屉 `width` 过渡引发画布逐帧重排** | `index.css:745,813`（`.jj-drawer-desktop`、`.jj-math-sidebar`）过渡 `width`；右侧 ReactFlow/MathBoard/ECharts 每帧被迫 relayout | 窄屏改 `translateX` 浮层；宽屏锁定内容宽度并在 `transitionend` 后再通知画布 `resize()` |
| **P2** | **`composerDraft` 仍在全局 store** | `documentActions.ts:124` 每次击键更新全局 store 对象 | 下沉为 `UnifiedComposer` 本地 state + 轻量外部 Draft Map（防切会话丢失） |
| **P2** | **常驻 `animate-pulse`（29 处）持续触发重绘** | 多处空闲/状态指示点仍挂无限动画 | 仅保留给真正活跃的生成/思考态，空闲态静止渲染，降低移动端 GPU 唤醒与耗电 |

---

## 4. IPC、磁盘 I/O 与内存峰值（Rust / Tauri）

### 4.1 `VaultStore::save_notebook` 三重写放大

**位置**：`src-tauri/crates/kernel-vault/src/persistence.rs:78-143`
每次保存都执行：
1. 重写 `doc.cards` 的全部 `cards/<id>.md`（每次 temp 文件 + rename）；
2. 重写**所有会话**全部 `sessions/<sid>/cards/<cid>.md`；
3. 用 `serde_json::to_string_pretty(doc)` 写出内嵌完整 `card.markdown` 的 `canvas.json`（内容**冗余写 2–3 份**，pretty 缩进进一步膨胀 25%–40%）；
4. 每次读取并重写 `notebooks.json`。

**量化影响**：假设一个笔记本有 10 个会话 × 20 张卡，**修改 1 个字**也会引发 **200+ 次原子文件创建/rename** + 整本 pretty JSON 序列化。在 Android UFS/eMMC 闪存上延迟可达数百毫秒并加速闪存磨损。

**优化方案**：
- **脏检测缓存**：`VaultStore` 内存维护 `PathBuf -> (len, hash)`，只写内容真正变化的 `.md`（从 `O(全量卡片)` 降至 **`O(1)`**）；
- **紧凑 JSON**：生产路径 `canvas.json` 改用 `serde_json::to_vec`（预计减少 **25%–40%** 体积与序列化耗时）；
- **消除双写**：`canvas.json` 写出前清空 `card.markdown`，加载时从 `.md` 回填（保留旧文件兼容迁移）；
- **索引节流**：`notebooks.json` 仅在元数据变更或间隔 > 10s 时写入。

### 4.2 剩余 11 处同步阻塞写盘 + `config.rs` 日志膨胀

- `kernel-runtime` 除 `documents.rs:67` 外仍有 **11 处**未进 `spawn_blocking` 的同步 `save_notebook`（`documents.rs:100`、`materials.rs:85,108`、`pin.rs:133,139`、`sessions.rs:680,685,821,826,888,893`），可能短暂阻塞 Tokio worker 线程从而拉高 SSE 流式抖动；
- `config.rs:77` 的 `telemetry_log_path` 无大小上限/轮转机制，长期运行无限增长。

### 4.3 大 PDF Base64 跨 IPC 内存放大

**位置**：`src-tauri/crates/kernel-vault/src/materials.rs:73-396`
Base64 编解码会产生 **+33% 字符串膨胀**，叠加 Rust `Vec<u8>` → Base64 `String` → JSON IPC → JS `String` → `atob` → `Uint8Array` → pdfjs `dataCopy` 多份拷贝，一份 30 MB PDF 的瞬时峰值内存可达 **150–200 MB**。

**优化方案**：
- 使用 Tauri v2 原生二进制 IPC `tauri::ipc::Response` 直接传 raw bytes，或通过受控自定义协议按字节 Range 流式读取（pdf.js 原生支持 Range Request，大 PDF 首屏可只拉目录与第 1 页！）。

### 4.4 `documentSaveQueue` 的 `delayMs`

- `src/api/kernel.ts:388` 当前 `delayMs: 40ms`；对于快速输入/拖拽滑动条，建议调优至 **`200–300ms`**，由已挂载的 `pagehide` / `visibilitychange` `flushDocumentSaves()` 兜底不丢数据，可进一步把高频编辑写盘次数再砍掉 70%–85%。

---

## 5. LLM 延迟与 Token 成本优化（最大隐形 ROI）

### 5.1 静态 Tool Schema 惊人体量（实测）

- 文件：`src-tauri/crates/kernel-tools/src/schemas.rs`
- 工具定义数：**50 个**
- 体积：**71.4 KB UTF-8 / 56,241 字符**（含中文描述，估算约 **~15,622 tokens**）
- **Anthropic Prompt Caching（`cache_control`）命中数：`0`**

### 5.2 成本与 TTFT 估算（示例模型）

假设一节完整教学课包含 **10 轮对话 × 平均 2.5 次工具调用 = 25 次 LLM 请求**，静态前缀（50 个工具 schema ~15.6K + 系统提示词/技能 ~4K ≈ **19.6K tokens**）：

| 方案 | 单节课静态前缀计费输入 Token（估算） | 相对节省 | 对 TTFT 影响 |
| --- | ---: | ---: | --- |
| 当前（无缓存 + 全量 50 工具） | **~490,000 tokens** | 基准 | 高（每次重做 prefill） |
| 仅开启 Anthropic Prompt Caching | ~19.6K write + 24 × ~1.96K read ≈ **~66,600 等效 tokens** | **↓ ~86%** | 显著降低 |
| Prompt Caching + 按角色/舞台裁剪工具集（如 15–25 工具） | 更低的首次 prefill 与 KV 缓存占用 | **↓ ~90%+** | 首轮也明显加快 |

*(注：具体折算因模型供应商缓存单价、TTL 与实际中文 tokenizer 差异略有浮动，以上为按 `3.6 chars/token` 的工程估算。)*

### 5.3 实施要点

1. 在 `kernel-llm/src/anthropic.rs` 为稳定 `system` 块与 `tools` 末尾定义添加 `cache_control: { "type": "ephemeral" }`；
2. 保证前缀**字节级稳定**（严禁把当前时间戳、随机 ID、动态 Step 计数器插在缓存断点前）；
3. 校验发送给 LLM 的 `tools` 数组是否已经按角色（主线/支线/教务处）与当前活跃舞台裁剪，只发送当前允许调用的工具；
4. 监控 `telemetry` 中已记录的 `cacheReadTokens` / `cacheWriteTokens` / `cacheHitPct`（`config.rs:67-69` 已有字段！），在设置页或调试面板验证实际命中率 ≥ 75%。

### 5.4 预取（`prefetch.rs`）与压缩（`compaction.rs`）收益审计

- `prefetch.rs` 会后台提前 `tokio::spawn` 生成下一步教学内容，能大幅缩短用户点击“下一步”的等待，但若未命中会被 `invalidate_prefetch` 浪费 token。建议持续统计 **预取命中率（consumed / started）**；若某场景命中率 < 40%，可动态收紧预取触发条件。
- `compaction.rs` 已有 `SUMMARY_MAX_TOKENS = 1024` 与消息摘录上限 `MAX_EXCERPT_TOKENS = 1200`（设计合理），建议保证压缩触发后仍保留足够大的稳定 system 前缀以保住 prompt cache。

---

## 6. 性能预算与持续监控建议

建议将以下预算固化到 CI / 定期发布检查中：

| 指标 | 当前值 (`rc.3`) | 建议告警阈值 | 目标值 |
| --- | ---: | ---: | ---: |
| 主入口 JS（gzip） | `349.2 KB` | `> 450 KB` | `≤ 250 KB` |
| 主入口 CSS（gzip） | `31.4 KB` | `> 50 KB` | `≤ 35 KB` |
| 首屏 `public/sprites/` | `709.7 KB` | `> 500 KB` | `≤ 250 KB`（WebP） |
| 单卡编辑引发的 `.md` 写入数 | `O(全量卡片)` | `> 5` | **`1`** |
| 多轮教学 Prompt Cache 命中率 | `0%`（未启用） | `< 60%` | **`≥ 80%`** |
| 单元测试耗时 | `275.1 ms` | `> 2,000 ms` | `≤ 500 ms` |
| 主线程 `backdrop-blur` / `transition-all` | **`0 / 0`** | `> 0` | **`0`**（已有测试锁死） |

---

## 7. 按投入产出比（ROI）排序的行动清单

| 排名 | 优化项 | 工作量 | 收益维度 | 预期提升 |
| --- | --- | --- | --- | --- |
| **1** | `anthropic.rs` 开启 Prompt Caching + 工具裁剪 | 0.5–1 天 | Token 成本 + TTFT | 静态输入成本 **↓ 75%–90%**，首字明显变快 |
| **2** | `VaultStore` 脏检测 + 紧凑 `canvas.json` + 索引节流 | 1 天 | 写盘延迟 + Android 闪存 | 单卡编辑写文件数从数百降至 **1** |
| **3** | 剩余 11 处同步 `save_notebook` 迁入 `spawn_blocking` | 0.5 天 | 异步延迟 / 流式稳定性 | 消除 Tokio 线程阻塞抖动 |
| **4** | `MathMarkdown` 尾部增量分块 + 真 LRU `KATEX_CACHE` | 0.5 天 | 流式回复帧率 | 长回复告别 `O(N²)` 解析 |
| **5** | 历史消息/题库加 `content-visibility: auto` | 2 小时 | 滚动/渲染耗时 | 长列表初绘与回流显著加速 |
| **6** | `public/sprites/*.png` 转 WebP + `world.json` 转 TopoJSON | 0.5 天 | 首屏资源 + 包体积 | 静态资源合计 **↓ ~1.2 MB** |
| **7** | `vite.config.ts` `manualChunks` + `echarts/core` 按需 | 0.5–1 天 | 缓存命中 + 图表加载 | 升级免重下 vendor，ECharts 减半 |
| **8** | 大 PDF 改用二进制 IPC / Range 协议 | 2–3 天 | 内存峰值（Android） | 30 MB PDF 内存峰值 **↓ 60%–75%** |
| **9** | `docUndoStack` 改为会话切片 / 字节预算 | 1 天 | 内存 | 多会话笔记本内存显著下降 |
| **10** | 宽屏/窄屏侧栏抽屉减重 `width` 过渡 + 收敛 `animate-pulse` | 0.5 天 | 帧率 + 电量 | 开关面板不拖垮画布帧率 |
