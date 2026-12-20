# 鲸鲸大学堂 Material Design 3（M3）UI 审核与动效建议

> **审计基准**：`2.0.0-rc.3`（commit `5cebda7`）
> **配套报告**：[OPTIMIZATION_SUGGESTIONS.md](./OPTIMIZATION_SUGGESTIONS.md)、[PERFORMANCE_REPORT.md](./PERFORMANCE_REPORT.md)
> **历史参考**：[DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md)、[UI_MOTION_SUGGESTIONS.md](./UI_MOTION_SUGGESTIONS.md)

---

## 0. `rc.1 → rc.3` M3 与动效整改复核

`rc.3`（`5cebda7`）完成了一次非常干净的 M3 大扫除，并把核心规则固化进了自动化单元测试（`tests/`）：

| 指标 | `rc.1` (`dbcf032`) | `rc.3` (`5cebda7`) | 状态 |
| --- | ---: | ---: | --- |
| 未定义 `--md-sys-color-*` 变量 | 7 个（51 处引用失效） | **`0`** | ✅ 已清零并加单测 |
| `backdrop-blur` 叠加 | 51 处 | **`0`** | ✅ 已清零并加单测 |
| `transition-all` | 41 处 | **`0`** | ✅ 已清零并加单测 |
| 硬编码状态彩阶 Tailwind 类 | 130+ 处 | **仅剩 `3` 处** | 🟡 差最后一公里 |
| `index.html` 全局禁用缩放 | `user-scalable=no` | **已移除 (`0`)** | ✅ 符合 WCAG |
| `MainActivity.kt` 主题与调试 | 写死深黑 + 常开 debug | **已接主题桥 + `BuildConfig.DEBUG`** | ✅ 已修复并加单测 |
| M3 Expressive 双轨缓动 | 缺失 | **已落地 `--ease-jj-spatial-*` / `effects-*`** | ✅ 已上线 |
| `.jj-state-layer` 状态层 | 缺失 | **已上线（8% / 10% / 12%）** | ✅ 已上线 |
| `jj-collapse-banner` 双重动画冲突 | 存在 | **已移除冲突动画，改纯过渡** | ✅ 已修复 |
| 语义地标 `<main>/<nav>/<aside>/<header>` | — | **18 处** | ✅ 良好 |
| `tabular-nums` 等宽数字 | — | **32 处** | ✅ 良好 |
| `aria-live` 动态播报区 | — | **6 处** | ✅ 良好 |

---

## 1. 当前 `rc.3` 实测 WCAG 2.1 对比度审核

对 `src/theme/m3Theme.ts` 与 `src/styles/index.css` 真实色值执行 WCAG 2.1 相对亮度计算后，结果如下：

| 配色组合（前景 / 背景） | 实测对比度 | WCAG 等级 | 结论 |
| --- | ---: | --- | --- |
| Dark `on-surface` `#e7e5e7` / `#131314` | **14.82 : 1** | AAA | ✅ 极佳 |
| Dark `on-surface-variant` `#9e9ea3` / `#131314` | **6.96 : 1** | AA | ✅ 合格 |
| Dark `on-surface-variant` `#9e9ea3` / `container-high` `#282a2c` | **5.40 : 1** | AA | ✅ 合格 |
| Dark `on-surface-variant` `#9e9ea3` / `container-highest` `#333537` | **4.62 : 1** | AA | ⚠️ 压线，勿再压暗 |
| Dark `primary` `#8ab4f8` / `#131314` | **8.81 : 1** | AAA | ✅ 极佳 |
| Dark `tertiary` `#f2b84b` / `#131314` | **10.37 : 1** | AAA | ✅ 极佳 |
| Dark `mastery` `#6dd58c` / `#131314` | **10.21 : 1** | AAA | ✅ 极佳 |
| Light `on-surface` `#1c1b1f` / `#faf9f6` | **16.27 : 1** | AAA | ✅ 极佳 |
| Light `on-surface-variant` `#5d605c` / `#faf9f6` | **6.06 : 1** | AA | ✅ 合格 |
| Light `on-surface-variant` `#5d605c` / `container-high` `#e7e9e4` | **5.22 : 1** | AA | ✅ 合格 |
| Light `on-surface-variant` `#5d605c` / `container-highest` `#e1e3de` | **4.93 : 1** | AA | ✅ 合格 |
| **Light `tertiary` `#b87b14` / `#faf9f6`** | **3.39 : 1** | **AA-Large/UI** | ❌ **小字/徽章不达 AA（需 ≥ 4.5:1）** |
| Light `mastery` `#3d7a5a` / `#faf9f6` | **4.83 : 1** | AA | ✅ 合格 |
| **Light `mastery` `#3d7a5a` / `container-high` `#e7e9e4`** | **4.16 : 1** | **AA-Large/UI** | ❌ **小字徽章略低于 AA** |

**具体调整建议**：
- 亮色模式 `--md-sys-color-tertiary` 从 `#b87b14` 压深至约 **`#8a5a00`**（对比度 ~5.6:1），或保留 `#b87b14` 仅作装饰/大图标，文字一律使用 `--md-sys-color-on-tertiary-container`；
- 亮色模式 `--md-sys-color-mastery` 在 `container-high` 上压深至 **`#2f6448`**（对比度 > 5.4:1）。

---

## 2. 剩余 M3 与排版细节（按优先级）

### 2.1 【P1】清零最后 3 处硬编码状态彩阶

- `src/components/helpers.tsx:20`：`text-purple-400`（URL 图标）→ 改为 `--md-sys-color-tertiary` 或 `--md-sys-color-secondary`；
- `src/components/slide/SlideFrameStrip.tsx:61`：`bg-blue-400/45` → 改为 `--md-sys-color-primary-container` 或 `color-mix`；
- `src/components/slide/SlideOverview.tsx:81`：`bg-blue-400/25 border-blue-500/35` → 改为 `--md-sys-color-primary-container` / `--md-sys-color-primary`。

顺便把这 3 处纳入已有的 M3 守卫测试白名单清零，防止后续回归。

### 2.2 【P1】收敛 244 处低于 M3 11sp 下限的微型 CJK 字阶

实测分布：**`text-jj-10` ×208、`text-jj-9-5` ×34、`text-jj-8` ×1、`text-jj-7` ×1**。
中文笔画密集，在平板/普通显示器 100% 缩放下 `<11px` 阅读疲劳明显。集中重灾区如下：

| 文件 | 命中数 | 建议 |
| --- | ---: | --- |
| `diagram/chartBuilder/ChartDataEditors.tsx` | 20 | 参数标签升至 `text-jj-11` |
| `mathboard3d/MathBoard3DPanels.tsx` | 16 | 坐标/材质标签升至 `text-jj-11` |
| `MainlineHall.tsx` | 16 | 支线状态/元数据徽章升至 `text-jj-11` |
| `mathboard/MathBoardInspector.tsx` | 13 | 检查器字段标签升至 `text-jj-11` |
| `NoteEditorView.tsx` | 10 | 大纲/状态栏文字升至 `text-jj-11` |
| `diagram/ChartBuilderModal.tsx` | 10 | 模板标签升至 `text-jj-11` |
| `mathboard/MathBoardSidebar.tsx` | 9 | 侧栏对象说明升至 `text-jj-11` |

> `text-jj-7` / `text-jj-8` 仅允许留在缩略图装饰 SVG 内；常规 UI 文本全面守住 `≥ 11px`。

### 2.3 【P1】收缩非必要的常驻 `animate-pulse`（当前 29 处）

Top 分布：`StepControlBar.tsx` (3)、`hub/ConciergeThread.tsx` (3)、`Sidebar.tsx` (2)、`SessionView.tsx` (2)、`StageMarqueeOverlay.tsx` (2)、`hub/SessionsCard.tsx` (2)、`MainlineHall.tsx` (2)、`ChatRecordParts.tsx` (2)。

**原则**：
- 无限呼吸/脉冲动画仅保留给 **“正在实时运行/思考/生成中”** 的指示器；
- 已完成的绿点、待命状态、静态占位点应改用静止 tonal 语义色，让界面更沉静、减少平板 WebView 持续重绘与耗电。

### 2.4 【P2】iOS / PWA 安全区兜底与触控热区

- Android 端已通过 `MainActivity.kt` 的 `WindowInsetsCompat` 正确避让系统栏与 IME；但 `src/` 中 `safe-area-inset` 为 **0**。若未来扩展 iPad/PWA/Safari，建议在 `TopBar`、`Sidebar`、`UnifiedComposer` 与 `Toast` 容器预留 `env(safe-area-inset-*)`。
- 继续排查 `p-0.5` / `p-1` 的纯图标按钮，通过透明 `before:-inset-2` 或扩大 padding 确保触控热区 ≥ 40×40px（核心操作 ≥ 48dp）。

---

## 3. 剩余动效与合成层精雕建议

### 3.1 仍触发 Layout/Paint 的 CSS 动画

1. `src/styles/index.css:745`（`.jj-drawer-desktop`）与 `813`（`.jj-math-sidebar`）仍以 `width` 过渡开关侧栏；在右侧挂有 `ReactFlow` / `MathBoard` / `ECharts` 的场景下会逐帧触发画布布局计算。
   - **优化方案**：在 `< 1024px` 平板/窄屏直接改为 `translateX` 覆盖抽屉；桌面宽屏若必须挤推布局，则在动画结束 `transitionend` 后再触发一次画布 `resize()`，过渡期间保持内部内容固定宽避免文字折行抖动。
2. `src/styles/index.css:852`（`.jj-settings-nav > span[data-testid='settings-nav-indicator']`）：如仍过渡 `width` / `height`，建议改为固定尺寸 + `transform: translate(...) scale(...)`。
3. `src/styles/index.css:799`（`.react-flow__node-companionFocus`）：检查并确保不包含 `filter` 过渡，改为 `opacity` / 预设高亮层。

### 3.2 分场景 M3 Expressive 精雕清单（高质感加分项）

| 场景 | 建议升级 | 预期效果 |
| --- | --- | --- |
| **闪卡 (`FlashcardStageView`)** | 3D `perspective(1200px) rotateY(180deg)` 翻转 + `backface-visibility: hidden`；评分后左右轻推离场 + 下一张上浮 | 训练节奏感与手势直觉 |
| **Step 步进 & 分支 (`StepControlBar`)** | 方向感知位移（Next `+12px → 0`，Prev `-12px → 0`）；分支胶囊滑块绑定 `--ease-jj-spatial-fast` | 强化前后历史空间心智 |
| **鲸鱼娘立绘 (`CompanionAvatar`)** | 双层 `<img>` cross-fade（退 140ms / 入 220ms），避免换姿瞬闪；`celebrating` 叠加轻盈 `jjHop` | 自然生动的伴学反馈 |
| **主线大厅 → 支线舞台 (`MainlineHall`)** | 淡出大厅列表 + 目标舞台 `scale(0.985 → 1)`；完成绿点 `scale(0 → 1.15 → 1)` 弹性点亮 | 层级切换清晰 |
| **命令审批 (`CommandApprovalCard`)** | 出现时单次琥珀 `jjGlowOnce` 提醒；批准/拒绝后平滑折叠为紧凑单行回执 | 既醒目又不打断阅读流 |
| **Radix 菜单/Popover** | 全部绑定 `transform-origin: var(--radix-popover-content-transform-origin)` | 严格“从触发点长出” |
| **移动端 Bottom Sheet** | `< 768px` 将 `CreateResourceModal`、`NoteEditorModal` 菜单改为底部滑入 Sheet（带拖拽把手） | 单手拇指可达 |
| **主题切换 (`switchThemeWithReveal`)** | 确保每次触发传入按钮的 `{ x: e.clientX, y: e.clientY }`（已接 Android 原生栏位同步，可进一步过渡状态栏颜色） | 完整跨端一体质感 |

---

## 4. 验收清单

1. WCAG 脚本复算：Light `tertiary` 与 `mastery` 在常用容器上的小字对比度均 **≥ 4.5:1**；
2. 硬编码状态彩阶扫描结果从 `3` 降至 **`0`**，并由 `tests/` 守卫测试锁死；
3. 主交互区 `text-jj-10` / `text-jj-9-5` 批量收口至 `text-jj-11`；
4. `animate-pulse` 仅保留在真实活跃态（目标降至 `≤ 10` 处）。
