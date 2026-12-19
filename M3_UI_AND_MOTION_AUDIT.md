# 鲸鲸大学堂 Material Design 3（M3）UI 审核与动效建议

> **审计基准**：`2.0.0-rc.1`（commit `dbcf032`）
> **与既有文档关系**：补充并刷新 [DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md) 与 [UI_MOTION_SUGGESTIONS.md](./UI_MOTION_SUGGESTIONS.md)（后者基于 `1.2.7-alpha`）。本文档基于 **`rc.1` 实际源码与 CSS 变量全量扫描**，给出可直接落地的 M3 合规修复与 M3 Expressive 动效升级建议。

---

## 0. 执行摘要（TL;DR）

项目已经具备不错的 M3 底座：引入了 `@material/material-color-utilities` 动态配色、分层 `surface-container-*`、统一 `text-jj-*` 字阶（**0 处**随意 `text-[...px]`）、[motion.ts](src/utils/motion.ts)（`usePresence`、`useReducedMotion`、`useCountUp`、`switchThemeWithReveal`）、`data-jj-capturing` 截图冻结与 `prefers-reduced-motion` 支持。

但本次实扫抓出了 **5 个影响视觉正确性、可读性与移动端帧率的实质问题**：

| 优先级 | 类别 | 核心问题 | 实测数据 / 位置 |
| --- | --- | --- | --- |
| **P0** | M3 Token 缺失 | **7 个被广泛引用的 `--md-sys-color-*` 变量完全未定义** | **51 处 live `var(...)` 失效**（含 `--md-sys-color-error` ×12、`on-tertiary-container` ×12、`secondary-container` ×10、`on-secondary-container` ×12、`outline` ×3） |
| **P0** | 亮色主题对比度 | **浅色暖纸模式大量文字对比度严重不足** | 组件硬编码暗色系 `emerald-400`、`amber-300`、`red-300` 等（`ExamStageView` 18 处、`MaterialViewerModal` 15 处、`UnifiedComposer` 13 处、`Sidebar` 10 处） |
| **P0** | Android 主题/安全 | **原生状态栏/导航栏/键盘背景写死深黑，且调试开关无条件开启** | `MainActivity.kt` 硬编码 `#131314` 与 `SystemBarStyle.dark(...)`；`WebView.setWebContentsDebuggingEnabled(true)` 未限定 `BuildConfig.DEBUG` |
| **P1** | M3 动效与 GPU | **大量布局/滤镜动画、`backdrop-blur` 叠加、`transition-all` 残留** | `51` 处 `backdrop-blur`、`41` 处 `transition-all`、`width`/`border-width`/`filter`/`grid-template-rows` 动画；`button:active { scale: 0.97 }` 误伤整行大卡片 |
| **P1** | M3 排版与触控 | **低于 M3 11sp 下限的微型中文字符 + 小于 48dp 的图标按钮** | `244` 处 `<11px`（`text-jj-10` ×208、`9-5` ×34、`8` ×1、`7` ×1）；`34` 处 `size-5/6` / `w-5/6` 紧凑控件；`index.html` 全局禁用缩放 |

---

## 1. M3 设计系统深度审核

### 1.1 【P0】7 个未定义的 `--md-sys-color-*` 变量（51 处失效引用）

全量对比 `src/styles/index.css`、`src/theme/m3Theme.ts` 的定义与 `src/` 中所有 `var(--md-sys-*)` 引用后，以下 **7 个变量完全未定义**：

| 缺失变量 | 引用次数 | 实际后果 |
| --- | ---: | --- |
| `--md-sys-color-error` | 12 | 错误文字/边框/图标色回退为无效值或继承色 |
| `--md-sys-color-on-secondary-container` | 12 | 次级徽章/胶囊内文字对比度失控 |
| `--md-sys-color-on-tertiary-container` | 12 | 琥珀/三级强调容器内文字对比度失控 |
| `--md-sys-color-secondary-container` | 10 | 次级按钮/筛选标签背景消失（透明） |
| `--md-sys-color-outline` | 3 | `index.css:208, 230` 滚动条拇指透明不可见 |
| `--md-sys-color-error-container` | 1 | 错误提示容器背景失效 |
| `--md-sys-color-on-error` | 1 | 错误按钮文字对比度失效 |

**附加隐患**：`index.css:95` 将默认 `--md-sys-color-primary-container` 设为半透明 `rgba(138, 180, 248, 0.16)`，而 `m3Theme.ts:51,70` 挂载后将其覆盖为 `scheme.primaryContainer`（**不透明 tonal Hex**）。这导致：
- `index.css:897` 的 `input:focus-visible { box-shadow: 0 0 0 2px var(--md-sys-color-primary-container) }` 在加载前/后视觉突跳且聚焦环对比度不够清晰；
- 首屏未执行 `applyM3Theme` 前与执行后容器色不一致。

**修复建议**：在 `index.css` `:root` 与 `m3Theme.ts` `applyM3Theme()` 中一次性补全全部 M3 角色（优先直接从 `@material/material-color-utilities` 的 `scheme` 派生）：

```ts
// m3Theme.ts 补全项（暗色/亮色对称）
const secondary = hexFromArgb(scheme.secondary);
const onSecondary = hexFromArgb(scheme.onSecondary);
const secondaryContainer = hexFromArgb(scheme.secondaryContainer);
const onSecondaryContainer = hexFromArgb(scheme.onSecondaryContainer);
const error = hexFromArgb(scheme.error);
const onError = hexFromArgb(scheme.onError);
const errorContainer = hexFromArgb(scheme.errorContainer);
const onErrorContainer = hexFromArgb(scheme.onErrorContainer);
const outline = hexFromArgb(scheme.outline);
const scrim = '#000000';
const inverseSurface = hexFromArgb(scheme.inverseSurface);
const inverseOnSurface = hexFromArgb(scheme.inverseOnSurface);
const inversePrimary = hexFromArgb(scheme.inversePrimary);

// 建议保留一个独立的半透明焦点环 / 容器 tint token，不与不透明 primaryContainer 混用：
// --md-sys-color-focus-ring: color-mix(in srgb, var(--md-sys-color-primary) 55%, transparent);
// --md-sys-color-on-tertiary-container: dark ? '#ffe0a3' : '#3b2600';
// --md-sys-color-on-mastery-container: dark ? '#b8f0c8' : '#0f3822';
```

### 1.2 【P0】硬编码 Tailwind 调色板导致浅色模式对比度崩坏

Top 文件（按 `bg/text/border-(white|black|gray|slate|red|amber|emerald|...)` 命中数）：

| 文件 | 命中数 | 典型问题 |
| --- | ---: | --- |
| `ExamStageView.tsx` | 18 | 正确/错误/警告色写死亮色 Tailwind shade |
| `MaterialViewerModal.tsx` | 15 | 浮层工具栏/遮罩硬编码黑白与彩阶 |
| `UnifiedComposer.tsx` | 13 | 权限盾牌 `text-emerald-400` / `text-amber-400` / `text-red-400` |
| `slide/SlidePresentOverlay.tsx` | 12 | 演示覆盖层（全屏深底可保留语义 token `--color-jj-*`） |
| `canvas/StudyCardNode.tsx` | 11 | 卡片状态色硬编码 |
| `Sidebar.tsx` | 10 | `bg-emerald-500/15 text-emerald-400`、`text-red-300` 在 `#faf9f6` 浅底上对比度极低（< 2.5:1，违反 WCAG AA 4.5:1） |
| `slide/SlideFrameStrip.tsx` | 10 | 缩略图高亮/标签硬编码 |
| `CommandApprovalCard.tsx` | 10 | 风险等级色硬编码 |

**修复方案**：
- 定义语义状态色 token：
  - 成功/掌握：`--md-sys-color-mastery` / `mastery-container` / `on-mastery-container`（已有前两者，补齐 `on-`）
  - 警告/待处理：`--md-sys-color-tertiary` / `tertiary-container` / `on-tertiary-container`
  - 危险/错误：`--md-sys-color-error` / `error-container` / `on-error-container`
- 将 `Sidebar.tsx`、`UnifiedComposer.tsx`、`ExamStageView.tsx`、`CommandApprovalCard.tsx` 的 `emerald-400`/`amber-300`/`red-300` 替换为上述 token，确保暗色与暖纸亮色均达到 WCAG AA（正文 ≥ 4.5:1，图标/大字 ≥ 3:1）。

### 1.3 【P0】Android 原生栏位未跟随浅色主题 + Debug 开关泄露

**位置**：`src-tauri/gen/android/app/src/main/java/com/jingjing/academy/MainActivity.kt`
**已验证做得好的部分**：已正确通过 `WindowInsetsCompat.Type.systemBars() | displayCutout() | ime()` 处理刘海屏、导航手势条与软键盘避让（解释了前端无需硬写 `env(safe-area-inset-*)`）。

**需修的 2 处问题**：
1. `root.setBackgroundColor(Color.parseColor("#131314"))` 与 `enableEdgeToEdge(statusBarStyle = SystemBarStyle.dark(...), navigationBarStyle = SystemBarStyle.dark(...))` **写死深色**。当用户切换到暖纸浅色主题（`#faf9f6`）时，顶部状态栏文字仍是白色、底部键盘与导航栏底色仍是纯黑，割裂感极强。
   - **建议**：通过轻量 JS→Kotlin bridge 在 `applyM3Theme` 时同步切换 `SystemBarStyle.light/dark` 与 `root` 背景色，并在 `index.css` 保留 `env(safe-area-inset-*)` 兜底以兼容未来 iOS/Safari/PWA。
2. `WebView.setWebContentsDebuggingEnabled(true)` **无条件开启**。Release 包应改为 `if (BuildConfig.DEBUG)`。

### 1.4 【P1】M3 排版（Typography）：244 处低于 11sp 下限的微型 CJK 字阶

**亮点**：全仓库 `text-[...px]` 任意字号为 **0**，严格收敛到了 `--text-jj-*` token。
**问题**：M3 最小可读字号为 `Label Small = 11sp`，且中文笔画密度高于拉丁字母；目前扫描到 **244 处 `<11px` 使用**：
- `text-jj-10`：**208 处**
- `text-jj-9-5`：**34 处**
- `text-jj-8`：**1 处**
- `text-jj-7`：**1 处**

**建议**：
1. 逐步把 UI 徽章、按钮副文案、时间戳、元数据从 `text-jj-9-5` / `text-jj-10` 提升至 `text-jj-11`（至少保持 `line-height >= 1.35`）。
2. `text-jj-7` / `text-jj-8` 仅允许用于 SVG 缩略图内部不可交互装饰，禁止用于正文或可操作标签。
3. 可引入 `tabular-nums` 类到所有计数器、TelemetryBar、计时器、Step 页码和测验分值，避免数字变动时横向抖动。

### 1.5 【P1】触控目标、M3 State Layer 与无障碍缩放

1. **禁止全局缩放**：`index.html:5` 设置了 `maximum-scale=1.0, user-scalable=no`，违反 WCAG 2.1 AA（SC 1.4.4）。建议移除 `maximum-scale=1.0, user-scalable=no`，仅在画布/数学画板/导图容器上设置 `touch-action: none`。
2. **小尺寸触控目标**：扫描到 **34 处** `w-5 h-5` / `w-6 h-6` / `size-5` / `size-6`，以及 `Sidebar.tsx:347,399` 的 `p-0.5` / `p-1` 行内操作按钮。Android Pad / 触控屏上建议保证可点击热区 **≥ 40×40px（关键操作 ≥ 48×48dp）**——视觉尺寸可保持 28–32px，通过透明 `before:absolute before:-inset-2` 或扩大 padding 撑开热区。
3. **缺少统一 M3 State Layer（状态层）**：目前组件各写各的 `hover:bg-black/15`、`hover:bg-white/10`，亮暗模式观感不一致。建议在 `index.css` 沉淀一套 M3 状态层工具类：
   ```css
   /* 基于 currentColor 的 M3 标准状态层：hover 8% / focus 10% / active 12% */
   .jj-state-layer {
     position: relative;
     isolation: isolate;
   }
   .jj-state-layer::after {
     content: "";
     position: absolute;
     inset: 0;
     border-radius: inherit;
     background: currentColor;
     opacity: 0;
     pointer-events: none;
     transition: opacity var(--motion-jj-fast) var(--ease-jj-standard);
   }
   .jj-state-layer:hover::after { opacity: 0.08; }
   .jj-state-layer:focus-visible::after { opacity: 0.10; }
   .jj-state-layer:active::after { opacity: 0.12; }
   ```
4. **M3 Tonal Elevation 取代重边框/重阴影**：暗色模式下 `surface-container-lowest → low → default → high → highest` 已有清晰层级；建议检查卡片与弹层，减少 `border + shadow-2xl + backdrop-blur` 三重叠加，改用更高一级的 tonal surface + 极淡 `outline-variant`（`1px`）。

### 1.6 【P1】GPU 负担：`51` 处 `backdrop-blur`

`src/components/` 中存在 **51 处 `backdrop-blur`**。在 Android WebView / 中低端平板上，对滚动列表、多浮层弹框或画布上方的悬浮条同时施加高斯模糊是最大的掉帧源。

**建议**：
- 保留给**顶层瞬态遮罩或 1–2 个小型悬浮 Dock**（如 `NarrationDock`、`Toast`）；
- 将弹窗背景、抽屉面板、列表项、常驻面板改为**高不透明度 tonal surface**（例如 `bg-[var(--md-sys-color-surface-container-high)]` 或 `/96` 无 blur），在移动设备上帧率提升与省电非常明显。

### 1.7 【P2】M3 组件规范一致性速查

| 组件 | 当前状况 | M3 对齐建议 |
| --- | --- | --- |
| **Top App Bar** (`TopBar.tsx`) | 紧凑、状态清晰 | 滚动时增加轻量 tonal 抬升（M3 `scrolled` container color），避免内容从透明标题栏下穿出 |
| **Navigation Drawer** (`Sidebar.tsx`) | 桌面固定 / 移动模态 | 激活项用 M3 Navigation Drawer 标准的 `rounded-full` `secondary-container` 药丸指示器，移除 `animate-pulse` 常驻呼吸点（易分散阅读注意力） |
| **Dialogs / Bottom Sheets** | 统一居中弹窗 + `uiPopIn` | 移动端（`< 768px`）的 `CreateResourceModal`、`NoteEditorModal`、`SettingsView` 菜单可演进为 **M3 Modal Bottom Sheet**（底部滑入 + 顶部拖拽把手），单手更舒适 |
| **Toast / Snackbar** (`App.tsx`) | 右上/居中浮动卡片 | 统一归口为 **M3 Snackbar** 规范（桌面左下或底部居中、移动底部贴合 composer 上方，带单一强调动作按钮与可暂停倒计时） |
| **Chips / Segmented Buttons** | 多处自绘圆角矩形 | 统一为 M3 `h-8` Filter Chip / Segmented Button 高度、圆角与 `secondary-container` 选中态 |
| **Focus Ring** (`index.css:894-898`) | 仅 `input/textarea/select` 且用 `primary-container` | 扩展至所有交互控件的 `:focus-visible`，改用高对比度 `outline: 2px solid var(--md-sys-color-primary); outline-offset: 2px;` |

---

## 2. 动效系统深度审核与 M3 Expressive 建议

### 2.1 先修的 6 个动效/渲染反模式

1. **【P1】全球 `button:active { scale: 0.97 }` 误伤大面积控件**（`index.css:879-883`）
   目前连整行会话条目、大型笔记本卡片、工具栏标题按钮被按下都会整体缩小 `3%`，视觉发飘且显得廉价。
   **修复**：限定仅对**紧凑按钮 / Chip / FAB / 图标按钮**（如 `.jj-press-scale` 或 `data-jj-press="scale"`）启用 `scale: 0.97`；列表行、大卡片统一改用 **M3 State Layer（opacity 0.12）**。

2. **【P1】41 处 `transition-all` 残留**
   Top：`CreateResourceModal.tsx`（7）、`ExamStageView.tsx`（3）、`hub/SessionsCard.tsx`（3）、`SocraticQuestionModal.tsx`（2）、`NewNotebookView.tsx`（2）。
   **修复**：全部改为精确属性（`transition-colors` / `transition-[opacity,transform]`），避免无意动画化 `width`、`height`、`padding`、`box-shadow` 触发回流。

3. **【P1】布局/滤镜属性动画（掉帧高发）**
   - `index.css:724-792`：`.jj-drawer-desktop`、`.jj-sidebar`、`.jj-chat-drawer`、`.jj-math-sidebar` 动画 **`width` 与 `border-*-width`**。每次开关侧栏都会在 220ms 内持续触发右侧 `ReactFlow` / `MathBoard` / `ECharts` 的布局重算！
     - **优化**：大画布场景下，可改用固定宽度 + `transform: translateX(...)` 浮层覆盖，或至少用 `will-change: transform` 配合动画结束后再通知画布 `resize()`（防每一帧都触发 canvas 重绘）。
   - `index.css:831-837`：`.jj-settings-nav > span[data-testid='settings-nav-indicator']` 动画 `width` 与 `height` → 改为固定尺寸 + `transform: translate(...) scale(...)`（或保留 `translate` + `scaleX/Y`）。
   - `index.css:779, 908`：`.react-flow__node { transition: filter 180ms ease }` → 改用 `opacity` 或预置 `box-shadow` 伪元素交叉淡入淡出，避免每节点离屏光栅化。

4. **【P1】`jj-collapse-banner` 冲突的双重动画**（`index.css:850-853`）
   同时声明了 `transition: grid-template-rows, opacity` **与** `data-state='open' { animation: jjExpandRows ... }`，过渡曲线与动画帧会相互抢控制权。
   **修复**：只保留其一（推荐纯 `transition: grid-template-rows var(--motion-jj-base) var(--ease-jj-out), opacity var(--motion-jj-fast) var(--ease-jj-out)`，支持中途平滑反向打断）。

5. **【P2】全局 `[role='dialog'] / [role='menu'] / [role='listbox']` 强制 `uiPopIn`**（`index.css:900-905`）
   会让侧边抽屉（本该滑入）或按定位动态翻转的 Radix 菜单发生错误缩放原点抖动。
   **修复**：改为显式 class / `data-slot`（如 `.jj-dialog-content`、`.jj-menu-content`），并给 Radix popover/menu 加上 `transform-origin: var(--radix-popover-content-transform-origin)`（或 dropdown 对应变量），让菜单严格**从触发按钮长出来**！

6. **【P2】全局 button transition 未复用自有 token**（`index.css:867-876`）
   写死了 `160ms ease` 与 `cubic-bezier(0.22, 1, 0.36, 1)`，未引用文件顶部定义的 `--motion-jj-fast` / `--ease-jj-standard` / `--ease-jj-out`，导致调参无法全局生效。

### 2.2 升级为 M3 Expressive“空间弹簧 vs 效果缓动”双轨体系

M3 Expressive 将所有动效划分为两类，推荐直接并入 `index.css` `@theme`：

- **Spatial（空间/位移/尺寸/缩放）**：允许极轻微弹性/过冲，营造有物理重量感的生命力。
  ```css
  /* M3 Expressive Spatial Springs（CSS linear() 近似，老 WebView 自动降级为 bezier） */
  --ease-jj-spatial-fast: cubic-bezier(0.38, 1.21, 0.22, 1);   /* 轻回弹：Chip、按钮、切换指示器 */
  --ease-jj-spatial-default: cubic-bezier(0.2, 0, 0, 1);       /* 稳重：抽屉、侧栏、视图切换 */
  --ease-jj-spatial-slow: cubic-bezier(0.05, 0.7, 0.1, 1);     /* 从容：全屏遮罩、相机运镜 */
  ```
- **Effects（透明度/颜色/模糊/描边）**：**绝不回弹**，干脆利落。
  ```css
  --ease-jj-effects-fast: cubic-bezier(0.31, 0.94, 0.34, 1);
  --ease-jj-effects-default: cubic-bezier(0.34, 0.8, 0.34, 1);
  ```

并把时长收敛为 4 档可预测节奏：`fast (150ms)`、`default (250ms)`、`slow (400ms)`、`camera (500ms)`。

### 2.3 分场景高价值动效升级建议

| 场景 | 现状 | 推荐 M3 Expressive 升级 | 预期体感 |
| --- | --- | --- | --- |
| **鲸鱼娘立绘切换 (`CompanionAvatar`)** | `jjPoseSwap` 220ms | 叠层 cross-fade（旧姿退 140ms / 新姿入 220ms + 轻微 `translateY(3px → 0)`），避免切换瞬间闪烁；`celebrating` 叠加一次轻盈 `jjHop` | 像活体伴学伙伴自然转身 |
| **主线大厅三栏 (`MainlineHall`)** | 面板硬切/width 动画 | 支线卡片点击进入制作时加 `Shared Element` 风格过渡（淡出大厅列表 + 新舞台微缩放 `0.985 → 1`）；支线完成绿点切换加一次 `scale(0 → 1.15 → 1)` | 主线—支线空间心智清晰 |
| **Step 步进与追问分支 (`StepControlBar` / `StepBranchSwitcher`)** | 切换文本更新 | 前进/后退 Step 采用**方向感知位移**（Next: `x +12px → 0`，Prev: `x -12px → 0`）；分支徽章采用 `spatial-fast` 胶囊滑动指示器 | 翻页方向与历史树一目了然 |
| **闪卡 (`FlashcardStageView`)** | 卡片切换 | 补齐真实 3D `perspective(1200px) rotateY(180deg)` 翻转（GPU 合成层，`backface-visibility: hidden`）；评分“会了/模糊/不会”附带左右轻推离场 + 下一张上浮补位 | 记忆训练仪式感与爽感 |
| **答题/苏格拉底弹窗 (`ExamStageView` / `SocraticQuestionModal`)** | 基础 `uiPopIn` / `jjCorrectPop` | 答对：选项边框高亮 + 对勾 `stroke-dashoffset` 绘出 + 一次轻盈缩放；答错：温和 `jjShake`（±4px，280ms）+ 解析区平滑 `grid-template-rows` 展开 | 即时、不刺眼的正负反馈 |
| **鲸鱼气泡内命令审批 (`CommandApprovalCard`)** | 直接出现 | 作为高风险中断动作，用微幅上升 + `outline` 琥珀色单次脉冲（`jjGlowOnce`），批准后平滑折叠为一行“已执行”紧凑摘要并保留高度过渡 | 醒目但不吓人，上下文不断裂 |
| **数学画板与滑动条 (`MathBoardView`)** | 侧栏 `width` 过渡 | 滑动条拖动时隐藏非关键阴影以保持 60fps；AI 新增曲线/点位时用短暂高亮光环（600ms 后自动消退）提示“刚画了这里” | AI 讲图指哪打哪 |
| **Radix 菜单与 Popover** | 全局 `uiPopIn` | 绑定 `transform-origin: var(--radix-popover-content-transform-origin)`，入场 `160ms` `scale(0.94 → 1) + opacity`，退场 `110ms` `opacity → 0` | 严格遵循空间来源原则 |
| **流式输出与等待态** | `animate-pulse` ×29 | 统一收敛：加载骨架用低对比度微光 shimmer；思考点复用 `jj-thinking-dot`；**移除常驻空闲按钮/状态点上的无限 `animate-pulse`**，把动效留给“正在发生的事” | 界面更沉静、省电、高级 |
| **主题切换 (`switchThemeWithReveal`)** | 已有 View Transitions 圆形扩散 | **继续保留！** 同时把触发点击坐标（`event.clientX/Y`）传给 `origin`，并同步触发 Android `MainActivity` 原生栏位变色 | 教科书级 M3 主题切换体验 |

---

## 3. 落地路线图

### 第一阶段：视觉正确性与 M3 底座修复（1 天）
1. 在 `index.css` 与 `m3Theme.ts` 补全全部 **7 个缺失的 `--md-sys-color-*` 变量**，并拆出独立的 `--md-sys-color-focus-ring`。
2. 清理 `Sidebar.tsx`、`UnifiedComposer.tsx`、`ExamStageView.tsx`、`CommandApprovalCard.tsx` 中的暗色专用硬编码调色板，保证暖纸亮色模式对比度达标。
3. 修复 `MainActivity.kt`：`setWebContentsDebuggingEnabled(BuildConfig.DEBUG)` + 主题变化同步状态栏/导航栏深浅色与根背景。
4. 修复 `index.css` 中 `jj-collapse-banner` 双重动画冲突、`.jj-settings-nav` 指示器 `width/height` 动画与全局 `button:active` 缩放范围。

### 第二阶段：质感与流畅度跃升（2–3 天）
5. 清理全部 **41 处 `transition-all`**，收缩非必要的 **`backdrop-blur`**（Android 帧率优先），移除空闲状态上的无限 `animate-pulse`。
6. 沉淀 `.jj-state-layer` 工具类，替换各组件散落的 `hover:bg-black/15`；统一 `:focus-visible` 焦点环。
7. 将 `[role='dialog']`/`[role='menu']` 迁移为显式 class 并绑定 Radix `transform-origin`；收敛 `<11px` CJK 微型字阶至 `text-jj-11`。
8. 移除 `index.html` 全局 `user-scalable=no`，补齐小于 40–48px 图标按钮的隐形触控热区。

### 第三阶段：M3 Expressive 精雕（3–5 天）
9. 落地 `spatial` / `effects` 双轨缓动 token，按 §2.3 逐屏打磨 3D 闪卡翻转、方向感知 Step 切换、命令审批折叠摘要与 AI 画板落点光环。
10. 为移动端（`< 768px`）核心弹层接入 Modal Bottom Sheet 交互与统一 M3 Snackbar 规范。
