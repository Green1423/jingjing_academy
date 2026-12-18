# 鲸鲸大学堂 UI 动效添加建议（基于 1.2.7-alpha）

> 审阅对象：`D:\Projects\jingjing_academy`（React 19 + Tailwind CSS v4 + Tauri v2 / WebView2）
> 对照产物：`C:\Users\wkr56\Desktop\win-ready-1.2.7-alpha\鲸鲸大学堂.exe`（已启动实机查看笔记本主页）
> 日期：2026-12-18
> 定位：这是一份**建议稿**，不改代码。落地后建议把第 3 节“动效 token 与规则”并入 `DESIGN_SYSTEM.md` 作为 §10。

---

## 0. 结论速览

现有动效层（1.1.5-alpha 起的 `uiViewIn / uiPopIn / uiRiseIn` + 全局按钮过渡 + reduced-motion 兜底）方向是对的：轻量、统一、不改布局。问题不在“动效太少”，而在三处：

1. **有一批已声明的过渡实际不生效**：全局按钮规则是未分层（unlayered）CSS，会盖掉所有 `<button>` 上的 Tailwind `transition-*` / `duration-*`；而且它的属性列表里没有 Tailwind v4 用的独立 `scale / translate / rotate` 属性，所以按钮上的 `hover:scale-105`、`scale-110` 等都会**直接跳变**。
2. **几乎所有面板只有“进场”，没有“退场”**：侧边栏、对话抽屉、设置/资源等弹窗、Step 聚光遮罩、Toast 都用 `if (!open) return null` 或 `{flag && …}` 卸载，写在上面的 `transition-all duration-200` / `transition-opacity duration-500` 根本没有机会播放。
3. **最该有动效的“教学叙事”时刻反而是硬切**：画布讲解时鲸鱼在焦点卡片之间瞬移、姿态贴图硬切、Slide 逐条揭示的块直接冒出来、翻页无过渡、闪卡“翻转”其实只是换了内容。

### Top 12 建议（按优先级）

| # | 优先级 | 场景 | 建议 | 工作量 |
|---|---|---|---|---|
| 1 | **P0** | 全局 | 修复按钮过渡覆盖问题：全局规则移入 `@layer base`，并补上 `translate, scale, rotate` | 0.5 天 |
| 2 | **P0** | 全局 | 新增 `usePresence`（延迟卸载）+ `useReducedMotion`，给所有“开/关”的面板加退场 | 1 天 |
| 3 | **P0** | Step 讲解 | 画布/导图鲸鱼在焦点之间平滑移动；姿态切换加“换装”微动效；聚光遮罩淡入淡出 | 1 天 |
| 4 | **P0** | Slide 放映 | 揭示块入场（淡入+上浮，可按块配置）、翻页交叉淡化、放映层进出场 | 1–1.5 天 |
| 5 | **P0** | 布局 | 侧边栏 / 对话抽屉展开收起（桌面宽度动画、移动端滑入+遮罩淡入） | 1 天 |
| 6 | P1 | 闪卡 | 真正的 3D 翻转；上一张/下一张方向滑动；答对/答错反馈；通关庆祝 | 1.5 天 |
| 7 | P1 | 主页 | 进度环描边绘制、进度条依次填充、百分比数字滚动 | 0.5 天 |
| 8 | P1 | 讲稿坞 | 讲稿分页切换的文字过渡（和 TTS 分段翻页同步）；Step 时间轴连线填充 | 0.5 天 |
| 9 | P1 | 对话 | 只给“新追加”的消息加入场；流式输出光标；统一 Thinking 指示器 | 1 天 |
| 10 | P1 | 设置 | “动效”选项：跟随系统 / 标准 / 减弱 / 关闭 | 0.5 天 |
| 11 | P2 | 画布/导图 | AI 新建卡片入场高亮；自动整理 / 导图展开时节点插值移动（JS 插值，连线跟随） | 2 天 |
| 12 | P2 | 主题 | 换主题色用 View Transitions 圆形揭示；视图切换可选共享元素过渡 | 1 天 |

---

## 1. 现状盘点

### 1.1 已有的动效基础设施（`src/styles/index.css`）

| 名称 | 用途 | 参数 |
|---|---|---|
| `thinkingPulse` → `.animate-companion-float` | 鲸鱼待机漂浮 | 2.8s 无限循环，translateY -2px |
| `fadeInUpSoft` → `.animate-fade-in-up` | 卡片/视图入场（老） | 240ms，`cubic-bezier(.22,1,.36,1)` |
| `shimmerSlide` → `.animate-shimmer-bar` | 舞台加载条 | 1.25s 无限循环 |
| `uiViewIn` → `.ui-view-enter` | `App` 按 `viewMode` 键控、舞台按 session+stage+file 键控 | 280ms |
| `uiPopIn` → `.ui-motion-pop` + 全局 `[role=dialog/menu/listbox]` | 弹层、右键菜单 | 200ms |
| `uiRiseIn` → `.ui-stagger > *` | 会话文件列表依次入场 | 260ms，每项 +30ms，上限 240ms |
| 全局 `button / a / summary / [role=button]` | 悬停/按压过渡，按下 `scale(.97)` | 160ms / 按下 60ms |
| `prefers-reduced-motion: reduce` | 全部 animation/transition 压到 0.001ms | — |

### 1.2 组件里的用法统计（grep `src/**/*.tsx`）

| 类名 | 次数 | 观察 |
|---|---|---|
| `transition-colors` | 96 | 正常 |
| `transition-all` | 31 | 偏多；多数只需要颜色/阴影，`all` 会让主题切换时边框/背景一起拖 300ms |
| `animate-pulse` | 24 | 无限循环偏多（运行中圆点、倒计时、账号徽标、语音图标…） |
| `animate-spin` | 22 | Loader 图标，正常 |
| `animate-fade-in-up` | 12 | 与 `ui-view-enter` 职能重叠 |
| `animate-bounce` | 9 | 3 处各自手写的 Thinking 三点 |
| `ui-motion-pop` | 9 | 正常 |
| `ui-stagger` | 1 | 只在 `SessionArtifactsBar` 用到 |

JS 驱动的动效：React Flow `setCenter / fitView`（`useCanvasCamera.ts` 380/500ms，`useCanvasAutoLayout.ts` 350ms，`MindmapView.tsx` 同类），这些**不受** CSS 的 reduced-motion 兜底约束。ECharts 在 `utils/diagram/chartOptions.ts` 里基本 `animation: false`（为了导出/截图稳定，合理）。

### 1.3 实机观察（exe 主页）

笔记本主页是“侧边栏 + 进度环 + 主题进度条 + 学习会话卡片 + 底部管家输入框”。进度环、进度条、会话卡片在进入时**一次性画到最终状态**，没有任何“数据到位”的反馈；这是成本最低、观感提升最明显的一块（见 §4.6）。

---

## 2. 先修的问题（不加新动效也该修）

### 2.1 全局按钮过渡盖掉了组件级过渡，且漏了 v4 的独立变换属性【P0】

**原因**

- Tailwind v4 的工具类都在 `@layer utilities` 里；`index.css` 末尾的 `@media (prefers-reduced-motion: no-preference) { button:not(:disabled) … { transition: … } }` 是**未分层**样式。按层叠规则，未分层的普通声明优先级高于任何层内声明，与选择器权重无关（已在 `dist/assets/index-*.css` 中确认该规则在所有 `@layer` 之外）。
- 结果：所有 `<button>` 上的 `transition-all / transition-transform / duration-300 / ease-out` 全部失效，统一变成 160ms 的 `color, background-color, border-color, box-shadow, opacity, transform`。
- Tailwind v4 的 `scale-105`、`-translate-x-1/2`、`rotate-45` 编译成独立的 CSS 属性 `scale:` / `translate:` / `rotate:`，**不是** `transform`；这些属性不在全局列表里，所以按钮上的缩放/位移是硬跳。
- 按下态的 `transform: scale(.97)` 会与 `active:scale-95`（`scale` 属性）**叠乘**成约 0.92。

**受影响的典型位置**

- `SessionView.tsx` 右下角待机鲸鱼按钮：`transition-transform hover:scale-105 active:scale-95` → 悬停硬跳，按下缩到约 0.92。
- `StepControlBar.tsx` 当前 Step 圆点：`transition-all … scale-105` → 切换 Step 时圆点放大是跳变。
- `settings/AppearanceTab.tsx` 主题色色块：`transition-transform … scale-110` → 选中硬跳。
- `ink/InkSteppedSlider.tsx` 档位点：`transition-transform … scale-125` → 同上。

**建议改法**

```css
/* index.css：放进 base 层，让组件上的 transition-* 工具类可以覆盖 */
@layer base {
  @media (prefers-reduced-motion: no-preference) {
    button:not(:disabled),
    a[href],
    summary,
    [role='button']:not([aria-disabled='true']) {
      transition-property: color, background-color, border-color, box-shadow, opacity,
        transform, translate, scale, rotate;
      transition-duration: var(--motion-jj-fast, 160ms);
      transition-timing-function: var(--ease-jj-out, cubic-bezier(0.22, 1, 0.36, 1));
    }
    button:not(:disabled):active,
    [role='button']:not([aria-disabled='true']):active {
      scale: 0.97;            /* 用 scale 属性：组件自己的 active:scale-* 会覆盖它，而不是叠乘 */
      transition-duration: 60ms;
    }
  }
}
```

> [!NOTE]
> 移入 `base` 层后，写了 `transition-colors` 的按钮会只过渡颜色（按压缩放不再有 60ms 过渡，但仍然生效）。这正是“组件声明优先”的预期行为。现有回归脚本 `.tmp/edit-sync-115-regression.mjs` 检查“button transition 含 transform”，改后仍满足。

### 2.2 条件卸载让退场动画和已写好的过渡全部失效【P0】

| 位置 | 现状 | 后果 |
|---|---|---|
| `Sidebar.tsx` | `if (!sidebarOpen) return null`，`<aside>` 上写了 `transition-all duration-200` | 开合硬切，`transition` 是死代码 |
| `ChatDrawer.tsx` | `if (!chatDrawerOpen) return null` | 抽屉开合硬切，舞台宽度突变（React Flow 会跳一次） |
| `CanvasOverlays.tsx` / `MindmapView.tsx` | `{stepMode && <div className="spotlight-veil transition-opacity duration-500" />}` | 进入/退出讲解时聚光遮罩“啪”地出现/消失 |
| `SettingsView.tsx`、`CreateResourceModal.tsx` 等 | 在 Radix `Dialog.Root` 外层先 `return null` | Radix 自带的 Presence（等 `data-state=closed` 动画结束再卸载）没机会工作 |
| `App.tsx` Toast / 定时抽查卡 | 状态清空即卸载 | 只有进场，没有退场 |
| `StepControlBar`、`NarrationDock`、`RetryBanner`、`AskUserCard`、`CommandApprovalCard` | `return null` | 同上；`RetryBanner` 还会让下方内容瞬间上移 |

**建议**：统一一个延迟卸载 hook（见附录 A.2），以及 Radix 弹层的 `data-state` 退场样式（附录 A.3）。原则是“**进场 200–280ms 减速曲线，退场 120–160ms 加速曲线**”。

### 2.3 JS 动效没有跟随减少动态效果【P0，顺手做】

`setCenter({ duration: 500 })`、`fitView({ duration: 350 })` 以及后文新增的 rAF 插值都不受 CSS 媒体查询约束。新增 `useReducedMotion()`（附录 A.1），所有 `duration` 写成 `reduced ? 0 : 500`。

> [!TIP]
> WebView2 的 `prefers-reduced-motion` 对应 Windows「设置 → 辅助功能 → 视觉效果 → 动画效果」。关掉它就能在 exe 里实测 reduce 分支。

### 2.4 动画了会触发重排的属性【P1】

- `MathBoardView.tsx` 鲸鱼：`transition-[left,top] duration-300`
- `slide/SlideCompanionSprite.tsx`：`style={{ left, top }}` + `transition-all duration-500`
- `MindmapView.tsx` 属性坞：`transition-[width,max-height,opacity,transform]`
- `hub/ProgressSection.tsx` 进度条：`width` + `transition-all`

建议：位置改为 `translate`（或 `transform: translate3d`）驱动，`left/top` 只给初始锚点；宽度类改为 `scale` 或 grid `0fr → 1fr`（附录 A.5）。Slide 的 1920×1080 舞台本身就是整体 `transform: scale()`，子元素用 `translate` 不会破坏坐标系。

### 2.5 无限循环动画过多【P2】

除了“正在工作”的状态（AI 生成中、TTS 播放中、加载中）之外，不应该有无限循环。建议：

- `ExamStageView.tsx` 倒计时 < 3 分钟时图标 `animate-pulse` 一直闪 → 改为颜色过渡到红色 + **每整分钟**脉冲一次（考试场景持续闪烁会制造焦虑）。
- `settings/AccountTab.tsx` 状态徽标 `animate-pulse` → 去掉或只在状态变化时闪一次。
- 3 处手写 Thinking 三点（`SessionView`、`CompanionAvatar` ×2）→ 抽成 `<ThinkingDots />`，用一个“波浪透明度”关键帧替代 `bounce`（`bounce` 位移 25%，在 1px 小点上显得抖）。

---

## 3. 动效 token 与规则（建议并入 DESIGN_SYSTEM.md §10）

### 3.1 时长与曲线

沿用 MD3 的语义，并保留项目现有的 `cubic-bezier(.22,1,.36,1)` 作为默认“出场”曲线：

```css
@theme {
  /* Tailwind v4 会生成 ease-jj-* 工具类 */
  --ease-jj-out: cubic-bezier(0.22, 1, 0.36, 1);          /* 现有默认，进场/展开 */
  --ease-jj-standard: cubic-bezier(0.2, 0, 0, 1);         /* MD3 standard，状态变化 */
  --ease-jj-decel: cubic-bezier(0.05, 0.7, 0.1, 1);       /* MD3 emphasized decelerate，大位移落位 */
  --ease-jj-accel: cubic-bezier(0.3, 0, 0.8, 0.15);       /* MD3 emphasized accelerate，退场 */

  /* Tailwind v4 会生成 animate-jj-* 工具类 */
  --animate-jj-pop-out: uiPopOut 140ms var(--ease-jj-accel) both;
  --animate-jj-text-in: jjTextIn 180ms var(--ease-jj-out) both;
  --animate-jj-shake: jjShake 320ms var(--ease-jj-standard) both;
  --animate-jj-pose: jjPoseSwap 220ms var(--ease-jj-out) both;
}

:root {
  --motion-jj-instant: 60ms;   /* 按压 */
  --motion-jj-fast: 160ms;     /* 悬停、颜色、退场 */
  --motion-jj-base: 220ms;     /* 弹层、文字切换 */
  --motion-jj-medium: 280ms;   /* 视图/面板进场 */
  --motion-jj-slow: 420ms;     /* 角色移动、翻牌 */
  --motion-jj-camera: 500ms;   /* 画布镜头 */
}
```

### 3.2 硬规则

1. **只动 `transform / translate / scale / rotate / opacity`**（以及 `clip-path`、SVG `stroke-dash*`）；不动 `width / height / left / top / margin`。确需高度变化用 grid `0fr ↔ 1fr`。
2. **时长上限**：控件 ≤ 200ms，面板/视图 ≤ 300ms，角色/镜头 ≤ 500ms，庆祝类一次性 ≤ 1.2s。
3. **退场比进场快**（约 0.6 倍），退场用加速曲线。
4. **无限循环只给“正在工作”的状态**；完成态必须停止。
5. **不改布局、不抢焦点、不挡选区**：动画元素不能改变文本选择契约（DESIGN_SYSTEM §9），装饰层一律 `pointer-events-none`。
6. **导出/打印/截图时冻结**：`visualRender.ts` 的 `domToCanvas`、`stageCapture.ts`、数学画板导出期间给 `<html>` 加 `data-jj-capturing`，全局禁用动画（附录 A.6），否则可能截到半透明或漂浮中途的帧。
7. **三档降级**：系统 reduce / 应用“减弱” → 位移类改为纯淡入淡出，时长减半；“关闭” → 全部 0ms。JS 动效统一读 `useReducedMotion()`。
8. 禁止新增组件内联 `@keyframes` 或 `style={{ transition: … }}` 魔法数；新动效先加 token。

---

## 4. 分场景建议

每条格式：**现状 → 建议 → 实现要点 → 验收**。

### 4.1 Step 讲解（核心教学叙事）【P0】

这是本产品区别于普通聊天工具的地方：鲸鱼在画布/导图/Slide 上“指着讲”。动效要服务于**注意力引导**。

**a) 鲸鱼在焦点之间移动**

- 现状：画布/导图里鲸鱼是 React Flow 节点（`type: 'companionFocus'`，`canvas/canvasFlow.ts`、`mindmap/mindmapGraph.ts`），焦点变化时节点位置直接跳到新卡片旁；镜头 `setCenter` 有 500ms 平移，于是出现“镜头在滑，鲸鱼先瞬移”的割裂。Slide 里鲸鱼用 `left/top` + `transition-all 500ms`，数学画板用 `transition-[left,top] 300ms`，三处不一致。
- 建议：三处统一为 **420ms `--ease-jj-decel`** 的平移，与镜头 500ms 基本同步，鲸鱼略先到位。
- 实现：

  ```css
  @media (prefers-reduced-motion: no-preference) {
    /* React Flow 节点外层用 transform 定位；鲸鱼节点没有连线，可以直接用 CSS 过渡 */
    .react-flow__node-companionFocus {
      transition: transform var(--motion-jj-slow) var(--ease-jj-decel), filter 180ms ease;
    }
  }
  ```

  Slide / 数学画板改为 `translate: ${x}px ${y}px`，过渡 `translate`。
- 注意：首次挂载如果出现从 (0,0) 飞入，就在第一帧之后再加类名。
- 验收：在画布讲解中 `jumpToStep` 从 A 跳到 B，鲸鱼连续移动、无闪烁；reduce 模式下直接到位。

**b) 姿态切换**

- 现状：`CompanionAvatar.tsx` 直接换 `src={/sprites/${pose}.png}`，8 张约 90KB 的 PNG 首次切换可能有一帧空白。
- 建议：
  1. `bootstrap` 时预加载 8 张 sprite（`new Image().src = …`，或 `<link rel="preload">`）。
  2. 给 `<img>` 加 `key={effectivePose}` + `animate-jj-pose`（`scale .9 → 1.04 → 1`，透明度 .6 → 1，220ms），像“换了个动作”。
  3. `celebrating` 姿态额外在外层按钮上播一次小跳（`translate: 0 -10px` 弹两下，600ms，只播一次）；`caution` 姿态播一次轻摇（`rotate ±4deg`）。
- 注意：漂浮动画 `animate-companion-float` 在 `<img>` 上，一次性动作要放在外层元素，避免两个 animation 抢同一个属性。

**c) 聚光遮罩与焦点卡片**

- 遮罩：保持挂载，用 `opacity-0 / opacity-100` 切换（或 `usePresence`），进入 400ms、退出 200ms。
- 焦点卡片：现在只有 `focusRing` 的静态描边。建议到达时播**一次**外发光扩散（`box-shadow` 从 0 扩到 8px 再收，600ms），之后保持静态描边。禁止无限呼吸。

**d) Step 时间轴（`StepControlBar.tsx`）**

- 圆点之间的连线 `<span class="w-3 h-px">` 在 `idx < activeStepIndex` 时改成 primary 色，配 `transition: background-color`，形成“走过的路”。
- 当前圆点放大依赖 §2.1 修复后才会平滑。
- 预生成的候选 Step（已有 `ui-motion-pop`）保持。

**e) 讲稿坞分页（`NarrationDock.tsx`）**

- 现状：自动播放 / TTS 分段翻页时文字硬换。
- 建议：讲稿 `<InlineMath>` 外包一层 `key={safePageIndex}` + `animate-jj-text-in`（透明度 0→1，`translate: 0 4px → 0`，180ms）。只在页码变化时触发，流式追加时不触发。
- 验收：1.2.7 的“倒计时逐页翻讲稿”过程中，每次翻页有轻微的切换感，`aria-live` 播报不受影响。

### 4.2 Slide 放映（`slide/SlidePresentOverlay.tsx`、`SlideStage.tsx`）【P0】

**a) 逐条揭示的块**

- 现状：`revealOrder` 未到的块 `return null`，到点后直接出现。
- 建议：块挂载时播入场动画（默认“淡入 + 上浮 12px”，280ms）。因为“挂载即揭示”，直接在块的根元素加类名即可。
- 进阶（P2）：`SlideBlock` 增加可选字段 `revealEffect: 'fade' | 'rise' | 'wipe' | 'zoom'`，属性面板提供下拉，AI 生成讲义时也能指定；`wipe` 用 `clip-path: inset(0 100% 0 0) → inset(0)`。
- 注意：块用 `left/top` 定位，入场动画用 `translate`，两者不冲突。

**b) 翻页**

- 外层舞台 `key={safeFrameIdx}` + 220ms 交叉淡化；或者记录翻页方向，前进时新页从右侧 24px 滑入、后退时从左侧滑入。
- 讲解模式（`stepMode`）下翻页由 TTS 驱动，动效要短（≤ 220ms），避免和语音错拍。

**c) 进入/退出放映**

- 进入：遮罩 `bg-jj-void/98` 淡入 200ms，幻灯片从 `scale .96` 到 1。
- 退出（Esc / 按钮）：反向 140ms，再卸载（`usePresence`）。

**d) 鲸鱼指点**：已有 `animate-ping` 圆点；移动方式见 4.1a。

### 4.3 侧边栏与对话抽屉【P0】

- 桌面：外层保持挂载，用宽度 `260px ↔ 0` + `overflow-hidden` + 关闭时 `inert`；**内部内容固定 260px 宽**，这样动画期间文字不会重排换行。时长 220ms `--ease-jj-standard`。
- 移动端：`translate: -100% 0 ↔ 0`，遮罩 `opacity` 0 ↔ 1；收起 160ms。
- `ChatDrawer` 同理（370px，从右侧）。
- 舞台宽度变化会触发 React Flow / JSXGraph / ECharts 的 resize。如果 220ms 内出现明显卡顿，可以改为“抽屉以覆盖层滑入，动画结束后再提交布局宽度”，或者用 View Transitions 做快照过渡。
- 验收：反复开合 10 次无闪烁；`Tab` 键在收起状态下进不到侧栏（`inert`）。

### 4.4 弹窗、菜单、Toast【P0/P2】

- Radix 弹窗：去掉外层 `if (!open) return null`（或改成 `usePresence(open).mounted`），加 `data-state=closed` 的退场样式（附录 A.3），遮罩同时淡出。
- 自定义 popover（`AppContextMenu`、`RenameSessionPopover`、`TextAskPopover`、`MoveMindmapNodePopover`）：`ui-motion-pop` 的 `transform-origin` 固定为 `top left`，建议按实际弹出方向设置（菜单被 `clampMenuPosition` 翻到上方时改为 `bottom left`）。
- Toast / 定时抽查卡：`usePresence` 保留最后一条文案，退场 140ms（上移 4px + 淡出）。
- `RetryBanner` / `AskUserCard` / `CommandApprovalCard`：用 grid `0fr → 1fr` 展开高度，避免下方 composer 突然被推开（附录 A.5）。

### 4.5 闪卡（`flashcard/*`）【P1】

**a) 翻转（`FlipCardsView.tsx`）**

- 现状：`flipped` 只是条件渲染正面或背面，没有翻转效果。
- 建议：真 3D 翻转，480ms `--ease-jj-decel`。Tailwind v4 自带 `perspective-*`、`transform-3d`、`backface-hidden`、`rotate-y-180`：

  ```tsx
  <div className="perspective-[1200px]">
    <div className={`grid transform-3d transition-transform duration-[480ms] ease-jj-decel ${flipped ? 'rotate-y-180' : ''}`}>
      <div className="[grid-area:1/1] backface-hidden">{/* 正面 */}</div>
      <div className="[grid-area:1/1] backface-hidden rotate-y-180">{/* 背面 */}</div>
    </div>
  </div>
  ```

  正反面用 grid 叠放在同一格，容器高度取两者较大值，避免背面释义更长时溢出。
- reduce / 减弱：改为 160ms 交叉淡化。
- 注意：背面文字在 3D 变换后仍需可选中、可复制（§9 契约）；`backface-hidden` 的面不能接收点击，按钮放在翻转容器外。

**b) 切卡**：记录方向，下一张从右侧 32px 滑入，上一张从左侧滑入，200ms。

**c) 测验反馈（`MeaningQuizView.tsx`、`SpellingQuizView.tsx`）**

- 答对：选项边框和背景过渡到绿色，并给一次 `scale 1 → 1.03 → 1`；可联动鲸鱼 `celebrating` 姿态。
- 答错：选项或输入框 `animate-jj-shake`（用 `translate` 横向抖动 6px → 0，320ms，只播一次）；reduce 模式只保留变色。
- 拼写纠错：逐字母着色加 20ms/字母的 stagger 入场，错误字母最后落位。

**d) 通关（`RoundCompleteView.tsx`）**

- 三个统计数字用 `useCountUp` 从 0 滚到目标值（600ms）。
- 轻量纸屑：纯 CSS，约 24 个粒子，1.2s 一次性，`pointer-events-none`；reduce 模式不播。不建议为此引入第三方库。

### 4.6 笔记本主页（`hub/*`）【P1】

- **进度环**（`ProgressSection.tsx` SVG）：挂载时描边从 0 画到目标值，700ms `--ease-jj-decel`，粉色段延迟 150ms 接续：

  ```css
  @keyframes jjArcDraw { from { stroke-dasharray: 0 var(--c); } }
  .jj-arc { animation: jjArcDraw 700ms var(--ease-jj-decel) both; }
  ```

  `style={{ '--c': circumference }}`。计数徽标在描边结束后 `ui-motion-pop`。
- **中心百分比**：`useCountUp(progress.pct)`。
- **主题进度条**：保留 `width` 作为最终值，入场时用 `scale: 0 1 → 1 1` 配合 `origin-left`，每条延迟 +40ms；之后数据变化再走 `transition`（改为 `transition-[width]` 或 `scale`）。
- **学习会话卡片**：外层容器加 `ui-stagger`。
- 只在**首次进入或数据变化**时播放，从别的视图切回不应每次都重画：可用 `sessionStorage` 记录本次会话已播放过，或比较上一次的 `pct`。

### 4.7 对话流（`SessionView` 内联聊天、`ChatDrawer`、`hub/ConciergeThread.tsx`）【P1】

- **新消息入场**：挂载时把当前所有消息 id 记进 `seenIdsRef`，只有之后新增的 id 才加 `animate-fade-in-up`。否则打开历史会话会整屏一起动。
- **流式输出**：正在流式输出的助手消息末尾加一个闪烁光标 `▍`（1s steps 闪烁），流结束即移除；不对每个 token 做淡入（成本高且干扰阅读）。
- **Thinking → 推理内容**：Thinking 胶囊被推理块替换时交叉淡化 160ms；推理折叠块的展开用 grid `0fr → 1fr`（Chromium 131+ 可用 `::details-content` + `interpolate-size`，作为渐进增强）。
- **复制成功**：`Copy → Check` 图标切换加 `ui-motion-pop`。
- **“回到底部”胶囊**：已有进场，补退场。

### 4.8 画布与导图（React Flow）【P2】

- **AI 新建卡片**：store 维护 `freshCardIds`（2 秒内新增），`StudyCardNode` 的**内层**容器加入场（`scale .94 → 1` + 透明度 + 一次性外发光）。不能给 `.react-flow__node` 外层加 transform 动画，外层的 transform 用于定位。
- **自动整理 / 导图展开收起**：不要用 CSS 过渡节点 transform，因为 React Flow 的连线根据 store 里的坐标实时计算，节点用 CSS 过渡会出现“节点在滑、连线已经到终点”的脱节。正确做法是在 JS 里用 rAF 对**展示用**节点坐标做 300ms 插值（不写回持久化 store），连线自然跟随；动画结束后再提交最终坐标。拖拽中的节点（`.dragging`）跳过。
- **新连线**：自定义 edge 的 `<path pathLength={1}>` + `stroke-dasharray: 1; stroke-dashoffset: 1 → 0` 描绘 400ms。
- **镜头**：`setCenter / fitView` 的 `duration` 统一引用 `--motion-jj-camera` 对应的常量，并接入 `useReducedMotion()`。

### 4.9 主题、视图与设置【P1/P2】

- **换主题色 / 明暗模式**（`AppearanceTab.tsx` → `applyM3Theme`）：用 View Transitions 从点击的色块位置圆形揭示（附录 A.4）。WebView2（Chromium）原生支持；其他平台用 `'startViewTransition' in document` 检测，不支持时直接切换。
- **viewMode 切换**：现在的 `key={viewMode}` + `ui-view-enter` 够用。可选增强：笔记本标题在侧边栏和主页标题之间做 `view-transition-name` 共享元素过渡。
- **设置导航**（`settings/SettingsNav.tsx`）：当前项背景改为一个绝对定位的滑块，`translate` 跟随选中项移动。
- **分段切换控件**（`mathboard/MathBoardModeSwitch.tsx`、闪卡模式切换等）同上。
- **新增“动效”设置**：跟随系统 / 标准 / 减弱 / 关闭，写入 `<html data-motion="…">`，CSS 与 `useReducedMotion()` 同时读取。

### 4.10 加载与空状态【P2】

- `StageLoadingFallback` 已有鲸鱼漂浮 + 进度条闪光，保持。
- `MaterialViewerModal` 的 PDF 页、`ChartBuilderModal` 预览：用骨架块（`animate-shimmer-bar` 复用）替代居中的 `Loader2`，减少加载完成时的布局跳动。
- 空状态（`flashcard/FlashcardEmptyState.tsx`、主页无课程）：鲸鱼 `idle` 漂浮 + 文案 `ui-stagger`。

---

## 5. 边界与禁忌

- **不要为了动效引入 `framer-motion` / `motion`**，除非后续确实需要大量布局动画（FLIP）。主包已约 2.77MB，本建议全部可以用 CSS + 两个小 hook 完成。
- **导出、打印、截图链路必须冻结动效**（§3.2 第 6 条），尤其是 `.ui-view-enter` 的前几帧透明度为 0。
- **TTS 同步场景**（讲稿翻页、Slide 讲解翻页、鲸鱼锚点）动效时长 ≤ 220ms，且以“状态先到位、动画只做表现”为原则，不能 `await` 动画结束再推进逻辑。
- **测试稳定性**：Playwright 回归脚本统一 `page.emulateMedia({ reducedMotion: 'reduce' })`，或在断言前等待 `document.getAnimations()` 全部 finished，避免引入时序抖动。
- **低端核显**：`backdrop-blur-md` 元素做透明度动画会逐帧重新模糊，弹层多时注意帧率；必要时动画期间先去掉模糊，结束后再加上。

---

## 6. 落地路线

| 阶段 | 内容 | 预估 | 验证 |
|---|---|---|---|
| 0 修复 | §2.1 按钮层级、§2.3 reduced-motion hook、§2.4 `left/top → translate` | 1 天 | 4 处受影响按钮悬停平滑；Windows 关闭“动画效果”后镜头不再平移 |
| 1 基础设施 | §3 token；`usePresence`、`useReducedMotion`、`useCountUp`、`<ThinkingDots/>`；捕获冻结；“动效”设置 | 1.5 天 | `pnpm build` 通过；新类出现在 `dist/assets/*.css` |
| 2 P0 场景 | 退场（侧栏/抽屉/弹窗/遮罩/Toast）、Step 讲解、Slide 放映 | 3 天 | `.tmp/edit-sync-115-regression.mjs` 继续 14/14；新增断言：鲸鱼节点 computed `transition-property` 含 transform、遮罩退出时仍挂载约 200ms |
| 3 P1 场景 | 闪卡、主页、讲稿分页、对话流 | 3 天 | 手测亮/暗主题各一遍；reduce 模式下无位移类动画 |
| 4 P2 场景 | 画布/导图插值、View Transitions、设置滑块、骨架屏 | 3 天 | WebView2 DevTools Performance：开合抽屉、整理画布期间 ≥ 55fps |

**每阶段通用检查**：

1. 不新增 `#hex` 和任意 `text-[Npx]`（DESIGN_SYSTEM 现有规则）。
2. 新动效只用 token；没有组件内 `@keyframes`。
3. 打开主页静置 10 秒：`document.getAnimations().filter(a => a.effect?.getTiming().iterations === Infinity).length` 只剩鲸鱼漂浮和“运行中”指示。
4. 导出 PNG / 打印 / 区域截图各一次，画面无半透明残影。

---

## 附录 A：参考实现片段

### A.1 `useReducedMotion`

```ts
// src/utils/motion.ts
import { useSyncExternalStore } from 'react';

const query = '(prefers-reduced-motion: reduce)';

function subscribe(cb: () => void) {
  const mq = window.matchMedia(query);
  const obs = new MutationObserver(cb);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
  mq.addEventListener('change', cb);
  return () => {
    mq.removeEventListener('change', cb);
    obs.disconnect();
  };
}

export function prefersReducedMotion(): boolean {
  const pref = document.documentElement.dataset.motion; // 'system' | 'full' | 'reduced' | 'off'
  if (pref === 'reduced' || pref === 'off') return true;
  if (pref === 'full') return false;
  return window.matchMedia(query).matches;
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, prefersReducedMotion, () => false);
}

/** 统一的 JS 动效时长：减少动态效果时返回 0。 */
export const motionMs = (ms: number) => (prefersReducedMotion() ? 0 : ms);
```

用法：`setCenter(x, y, { zoom: 1, duration: motionMs(500) })`。

### A.2 `usePresence`（延迟卸载）

```ts
import { useEffect, useState } from 'react';
import { prefersReducedMotion } from '@/utils/motion';

/** open=false 后保持挂载 exitMs，期间 state='closed'，用于播放退场动画。 */
export function usePresence(open: boolean, exitMs = 160) {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (prefersReducedMotion()) {
      setMounted(false);
      return;
    }
    const t = window.setTimeout(() => setMounted(false), exitMs);
    return () => window.clearTimeout(t);
  }, [open, exitMs]);
  return { mounted, state: open ? 'open' : 'closed' } as const;
}
```

```tsx
// 例：聚光遮罩
const veil = usePresence(stepMode, 200);
{veil.mounted && (
  <div
    data-state={veil.state}
    className="pointer-events-none absolute inset-0 spotlight-veil z-10 jj-fade"
  />
)}
```

```css
.jj-fade[data-state='open']   { animation: jjFadeIn 400ms var(--ease-jj-out) both; }
.jj-fade[data-state='closed'] { animation: jjFadeOut 200ms var(--ease-jj-accel) both; }
@keyframes jjFadeIn  { from { opacity: 0; } }
@keyframes jjFadeOut { to   { opacity: 0; } }
```

### A.3 Radix 弹层退场

```css
@keyframes uiPopOut {
  to { opacity: 0; transform: translateY(4px) scale(0.97); }
}
@media (prefers-reduced-motion: no-preference) {
  [role='dialog'][data-state='closed'],
  [role='menu'][data-state='closed'],
  [role='listbox'][data-state='closed'] {
    animation: uiPopOut 140ms var(--ease-jj-accel) both;
  }
  .jj-overlay[data-state='open']   { animation: jjFadeIn 200ms var(--ease-jj-out) both; }
  .jj-overlay[data-state='closed'] { animation: jjFadeOut 140ms var(--ease-jj-accel) both; }
}
```

`Dialog.Overlay` 加 `className="jj-overlay …"`。Radix 的 Presence 会等待 `data-state="closed"` 的动画结束再卸载，**前提是外层不要提前 `return null`**。

### A.4 主题切换圆形揭示

```ts
export function switchThemeWithReveal(apply: () => void, origin?: { x: number; y: number }) {
  if (!('startViewTransition' in document) || prefersReducedMotion()) {
    apply();
    return;
  }
  const { x = innerWidth / 2, y = innerHeight / 2 } = origin ?? {};
  const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const vt = document.startViewTransition(apply);
  void vt.ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
      { duration: 420, easing: 'cubic-bezier(0.2, 0, 0, 1)', pseudoElement: '::view-transition-new(root)' },
    );
  });
}
```

```css
::view-transition-old(root),
::view-transition-new(root) { animation: none; mix-blend-mode: normal; }
```

### A.5 高度展开（不动 height）

```tsx
<div className={`grid transition-[grid-template-rows] duration-200 ease-jj-standard ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
  <div className="min-h-0 overflow-hidden">{children}</div>
</div>
```

### A.6 捕获冻结

```css
html[data-jj-capturing] *,
html[data-jj-capturing] *::before,
html[data-jj-capturing] *::after {
  animation: none !important;
  transition: none !important;
}
```

```ts
document.documentElement.dataset.jjCapturing = '';
try {
  await domToCanvas(host, opts);
} finally {
  delete document.documentElement.dataset.jjCapturing;
}
```

### A.7 一次性关键帧

```css
@keyframes jjTextIn  { from { opacity: 0; translate: 0 4px; } }
@keyframes jjShake   { 20% { translate: -6px 0; } 40% { translate: 5px 0; } 60% { translate: -3px 0; } 80% { translate: 2px 0; } }
@keyframes jjPoseSwap { 0% { opacity: .6; scale: .9; } 60% { opacity: 1; scale: 1.04; } 100% { scale: 1; } }
@keyframes jjHop     { 0%, 100% { translate: 0 0; } 30% { translate: 0 -10px; } 55% { translate: 0 0; } 75% { translate: 0 -4px; } }
@keyframes jjGlowOnce {
  0%   { box-shadow: 0 0 0 0 var(--md-sys-color-primary-container); }
  60%  { box-shadow: 0 0 0 8px var(--md-sys-color-primary-container); }
  100% { box-shadow: 0 0 0 0 transparent; }
}
```

全部使用独立的 `translate / scale` 属性，避免和元素已有的 `transform` 或 Tailwind 工具类冲突。
