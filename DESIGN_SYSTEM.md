# 鲸鲸大学堂前端设计系统（2026-12-15）

> 适用范围：`src/` 下的 React 19 + TypeScript + Tailwind CSS v4 前端。  
> 这份文档是第二轮审计发现“只有代码约定、没有成文规范”后补写的可执行规范。  
> 约束方式：`pnpm build` 会运行启用 `noUnusedLocals/noUnusedParameters` 的 `tsc` 与 Vite。

## 1. Token 的唯一来源

| 文件 | 放什么 | 不放什么 |
|---|---|---|
| `src/styles/index.css` | 全局 MD3 默认值（`:root` 的 `--md-sys-color-*`）、`@theme` 扩展 token（`--text-jj-*`、`--radius-jj-*`、`--color-jj-*`）、纸张/动效/滚动条等全局 CSS | 组件级样式 |
| `src/theme/m3Theme.ts` | `M3_SEED_PRESETS` 与 `applyM3Theme()`：Material Color Utilities 动态生成的明/暗主题色；这是 M3 主题色的运行时来源 | 业务固定色、组件色板 |
| `src/theme/palette.ts` | 不随主题变化的固定色：幻灯片主题/提示块、导出/截图渲染、闪卡/画布/墨迹色板、状态色、`SHADOW_CLASSES` | 可随 M3 主题变化的语义色 |

**硬规则：组件、store、utils 里不得新增 `#hex`、`rgb()`、`rgba()`、`hsl()` 字面量。** 需要新颜色时先加 token（`--color-jj-*` 或 `palette.ts`），再在组件中使用。2026-12-15 审计后，`src/` 中 TS/TSX 原始颜色字面量只允许出现在 `theme/palette.ts`（151 处）与 `theme/m3Theme.ts`（37 处）；`index.css` 中的 68 处为 MD3 默认值与 `@theme` 定义。

## 2. 颜色规则

### 2.1 跟随主题 → MD3 变量（优先）

- 表面/文字/主色/强调色使用既有 MD3 变量：
  `--md-sys-color-surface*`、`--md-sys-color-on-surface`、`--md-sys-color-on-surface-variant`、`--md-sys-color-primary*`、`--md-sys-color-tertiary*`、`--md-sys-color-mastery*`、`--md-sys-color-outline-variant`。
- Tailwind 写法：`bg-[var(--md-sys-color-surface-container)]`、`text-[var(--md-sys-color-on-surface-variant)]`、`border-[var(--md-sys-color-outline-variant)]`。
- 主题由 `applyM3Theme(seedHex, mode)` 写入根元素 CSS 变量，并有 `dark` 类切换；亮/暗模式默认值也写在 `src/styles/index.css` 的 `:root` 中。
- 不要在亮/暗主题组件里硬编码黑色/白色；透明遮罩、阴影等中性色放到 `palette.ts` 的命名 token 中。

### 2.2 固定品牌/内容色 → `jj-*` token

`@theme` 中的 `--color-jj-*` 会生成 Tailwind 工具类，支持 `/30` 等透明度后缀和 `hover:`/`dark:` 变体。示例：

| 旧写法（已清除） | 新写法 |
|---|---|
| `bg-[#365899]`、`border-[#365899]`、`ring-[#365899]` | `bg-jj-cobalt`、`border-jj-cobalt`、`ring-jj-cobalt` |
| `text-[#1C1B1F]` | `text-jj-ink` |
| `bg-[#FAF9F6]` / `text-[#575F72]` | `bg-jj-paper` / `text-jj-slate-text` |
| `bg-[#1C1E26]`、`bg-[#1f2124]`、`bg-[#242629]` | `bg-jj-navy`、`bg-jj-slate`、`bg-jj-graphite` |
| `from-[#8b6fd9] to-[#4c3a7d]` | `from-jj-violet to-jj-plum-deep` |

全部 token：`jj-cobalt`、`jj-cobalt-ink`、`jj-blue`、`jj-blue-mist`、`jj-sky`、`jj-ice`、`jj-navy`、`jj-midnight`、`jj-midnight-2`、`jj-graphite`、`jj-slate`、`jj-void`、`jj-obsidian`、`jj-ink`、`jj-paper`、`jj-paper-warm`、`jj-mist`、`jj-slate-text`、`jj-amber`、`jj-gold`、`jj-amber-ink`、`jj-amber-ink-deep`、`jj-brown-ink`、`jj-cream`、`jj-green-ink`、`jj-pink`、`jj-violet`、`jj-plum-deep`、`jj-abyss`。

**TS/内联样式/SVG/Canvas 渲染** 使用 `src/theme/palette.ts` 导出的命名常量/对象（如 `SLIDE_THEME_COLORS`、`CALLOUT_TONE_COLORS`、`VISUAL_INSPECT_COLORS`、`STAGE_CAPTURE_COLORS`、`FIXED_COLORS`）。不要在 `className` 里使用 palette 拼接。`SHADOW_CLASSES` 是完整 Tailwind 候选类名字符串，必须保留为静态字符串以便扫描（不要在运行时拼接 class）。

### 2.3 透明色/阴影

阴影/中性遮罩集中在 `palette.ts`；CSS 全局阴影（composer 浮层、滚动条等）写在 `index.css`。组件里不要新增随意 `shadow-[...]`；优先复用 `SHADOW_CLASSES` 中的语义 shadow。

## 3. 字体与字级

- 全局字体栈在 `index.css` 的 `body`：`"Google Sans", "Noto Sans SC", "Segoe UI", system-ui, -apple-system, sans-serif`。
- 紧凑 UI 的像素字级已有 token（**只设置 font-size，不改变行高**，因此替换后视觉与之前逐像素等价）：
  `text-jj-7`、`text-jj-8`、`text-jj-9-5`、`text-jj-10`、`text-jj-10-5`、`text-jj-11`、`text-jj-11-5`、`text-jj-12`、`text-jj-12-5`、`text-jj-13`、`text-jj-13-5`、`text-jj-14`、`text-jj-14-5`、`text-jj-15`、`text-jj-15-5`、`text-jj-18`、`text-jj-19`、`text-jj-22`、`text-jj-24`。
- 禁止再写 `text-[11px]` 这类任意像素字号；新增字级先加 `--text-jj-*` token。`text-xs`/`text-sm` 等 Tailwind 默认字级（自带行高）可继续用于常规正文。
- 加粗用 `font-medium`/`font-semibold`；数字/代码用 `font-mono`；等宽与正文混排按现有示例。

## 4. 圆角与间距

- 扩展圆角 token：`rounded-jj-2`（2px）、`rounded-jj-26`（26px）；其余使用 Tailwind 默认层级（`rounded-full`、`rounded-lg`、`rounded-xl`、`rounded-2xl`、`rounded-3xl`）。禁止新增 `rounded-[Npx]` 任意值。
- 间距/尺寸优先 Tailwind 尺度（`p-3`、`gap-2`、`w-4` 等）；仅组件特有的布局约束（如 `max-w-[260px]`、`w-[min(340px,92vw)]`、拖拽宽度）允许 arbitrary value。重复出现的布局尺寸再抽 token/class。
- 视觉层级：卡片/浮层用 surface container 阶梯 + 细 `outline-variant` 边框；阴影仅用于浮层层级，不要到处堆叠。

## 5. 组件与交互约定

- 组件按领域放在 `src/components/` 子目录：`slide/`、`flashcard/`、`canvas/`、`mindmap/`、`ink/`、`contextmenu/`、`settings/`、`hub/`。入口组件保留在原路径转发，业务子组件放领域目录。
- 可复用基础控件：`UnifiedComposer`、`CommandApprovalCard`、`AskUserCard`、`SocraticQuestionModal`、`RetryBanner` 等；不要复制一套平行实现。
- 按钮必须有 `type="button"`（除非是表单 submit）；图标按钮保留 `title` 或 `aria-label`；交互元素必须可键盘聚焦；已有键盘快捷键（画布撤销/重做、导图、幻灯片等）不要破坏。
- 错误/联网失败统一走 `RetryBanner`（全局，见 `src/components/RetryBanner.tsx`）或 chat 错误气泡的“重试这条消息”；不要静默吞掉网络失败，也不要自动重放已经产生部分输出的请求。
- 文本必须考虑暗/亮主题的对比度；使用 `--md-sys-color-*` 语义色，而不是在组件里写死灰/黑/白。

## 6. 动效与全局 CSS

`src/styles/index.css` 还拥有：纸张图案（`.paper-dark/.paper-light/.pattern-*`）、聚光遮罩（`.spotlight-veil`）、`thinkingPulse`、`fadeInUpSoft`、`shimmerSlide`、`.composer-float-shadow`、滚动条、React Flow 控件主题覆盖、打印规则、KaTeX 排版。不要把同类规则散落到组件里。

已移除：TipTap 的 `.ProseMirror` 遗留样式（TipTap 依赖与编辑器已删除）。

## 7. 变更检查清单

1. 新色值先进 token/palette（或证明只能放在 `m3Theme.ts`）；组件中出现 `#[0-9a-f]`/`rgb(`/`hsl(` 视为回归。
2. 新字号先查 `text-jj-*` 表；不要新增任意 `text-[Npx]`。
3. 新圆角先查 `rounded-jj-*` 或 Tailwind 默认层级。
4. `pnpm exec tsc --noEmit` 与 `pnpm build` 通过；确认新工具类在 `dist/assets/*.css` 中存在（Tailwind 只生成源码静态出现过的类）。
5. 修改颜色/主题后请在 `pnpm tauri dev` 中手动看暗色与亮色主题、主画布、设置、闪卡、幻灯片至少各一眼。
6. 不提交 `dist/`、`.tmp/` 与开发数据。

## 8. 已知缺口

- 本规范是代码 token 化后的首版，没有视觉回归/Storybook/设计稿链接，也没有逐组件截图基线。
- 没有独立的 spacing/typography 行高/阴影 elevation 全量表；仍存在一次性布局尺寸。
- 组件级可访问性（focus trap、ARIA 全面审计）未系统验证；当前仅要求保留已存在的 title/aria 与键盘能力。
- 主包约 2.77 MB（Vite 500 kB 体积提示仍在），属于打包拆包问题而非设计 token 问题。

## 9. 文本选择、复制与选区提问（1.2.2-alpha）

- **可选、可复制的知识文本**：会话消息正文、思考/工具结果中面向用户的文字、讲稿气泡、卡片标题与正文（笔记/摘录/自测子卡）、数学公式与文字、导图节点/备注、Slide 文字、试题题干/选项/答案/解析/评语、闪卡释义与例句、Markdown 笔记预览、资料摘录及渲染后的 Mermaid 流程图节点/边标签。浏览器标准拖选、双击选词、`Ctrl+C`、右键「复制选中文字」/消息复制按钮/卡片「复制 Markdown」均可用。`.prose-math`、其子元素及 `.jj-diagram text/.nodeLabel` 强制 `user-select:text`；画布卡片正文包在 `nodrag cursor-text` 区域内，拖选不会拖动卡片。
- **原生可编辑文本**：`input`、`textarea`、`contenteditable` 始终 `user-select:text`，保留系统原生右键菜单（剪切/复制/粘贴/全选）；应用的自定义右键菜单不接管这些元素。
- **不进入文本选择的部分**：按钮/标签页/菜单项与快捷键提示、徽标、拖拽柄与缩放控制点、装饰性鲸鱼精灵、状态栏数字、Toast、滚动条、遮罩及控件文字属于界面 chrome（外层可 `select-none`）；ECharts 是 Canvas 位图，图内文字不是 DOM 文本，不能拖选（可复制其原始 chart JSON/代码围栏，Mermaid 已渲染标签则可选）。编辑态输入控件仍遵循上一条。
- **选区右键「问小鲸鱼」**：不创建画布便签/不调用 `askRegionAndPin`，而是把「引用选中文字 + 问题」发往当前所在会话：① 主页/管家视图走当前管家线程，默认即「教务处」；② 普通教学会话（未进入 Step 讲解）发到该会话主对话；③ Step 模式发到当前隐藏追问分支；若仍站在主线 Step 上则由 `sendStepFollowup` 先创建分支，绝不覆盖主线回合。区域框选 OCR/画板便签仍保留独立 `askRegionAndPin`，不要与选区提问混用。
- **实现归属**：`src/utils/clipboard.ts` 统一异步 Clipboard + `execCommand('copy')` 降级（失败返回 false 由菜单提示，不静默假报成功）；`src/components/contextmenu/useAppContextMenuController.ts` 的 `routeQuestionToCurrentConversation` 是选区提问唯一路由入口。新增可选正文时复用 `.prose-math` 或列入 `index.css` 的选择契约并在本表说明。

## 10. 动效系统（2.0.0-alpha.1，源自 UI_MOTION_SUGGESTIONS）

- **时长令牌**：`:root` 的 `--motion-jj-instant/fast/base/medium/slow/camera` 分别覆盖按压、小反馈、常规进场、抽屉/翻转、焦点跟随与相机节奏；组件不再散落临时 duration。缓动为 `--ease-jj-out/standard/decel/accel`：进场用 out/decel，退场用 accel，连续布局用 standard。默认状态动效模块 `src/utils/motion.ts` 中的 `usePresence(open, exitMs)` 保留离场 DOM，`data-state=open|closed` 驱动进出场；`useCountUp` 以 rAF 到终值。
- **属性与分层**：全局 button/input 过渡放在 `@layer base`，覆盖 `scale/translate/rotate` 独立属性，不覆盖组件 `transition-colors`/`transition-shadow`；按压用 `scale` 而非 `transform: scale`，入场动画目标也优先 `translate/scale`，不和 React Flow 的 transform 定位冲突。状态揭示 `.ui-collapse-grid[data-open]` 以 grid 行高过渡；纯装饰动画 `aria-hidden`。
- **核心关键帧**：`uiPopIn/uiPopOut`（浮层/弹窗/Toast）、`jjTextIn`（新消息/讲稿页只进场一次，按消息 id diff，不重播历史）、`jjPageNext/Prev`（方向翻页）、`jjRevealRise/Zoom/Wipe/Fade`（Slide 按 `revealOrder` + 可选 `revealEffect`）、`jjPoseSwap/JHop/JWobble`（鲸鱼换装/庆祝/提醒）、`jjCorrectPop/JShake`（答对弹起/答错抖动）、`jjArcDraw/jjBarFill`（进度环/条）、`jjNewCardIn/jjEdgeDraw`（AI 新卡高亮与连线描绘）。彩纸/庆祝最多一轮、不循环，不遮输入；闪卡正反面同时保留 DOM 以支持 `backface-hidden` 的真实 `rotate-y-180` 3D 翻转。
- **焦点与舞台**：Sidebar/ChatDrawer 用 `jj-sidebar`/`jj-chat-drawer` 的 width/translate 过渡，桌面不挤压主区重排；MathBoard/Slide 鲸鱼用绝对定位 `left:0;top:0` + `translate` 过渡，画布/导图 ReactFlow 节点由 `.react-flow__node-companionFocus` 的 transform 过渡跟随。被折叠内容 `inert`/`aria-hidden`，遮罩不拦截离场输入。
- **主题揭示**：`setTheme(..., origin)` 通过 `switchThemeWithReveal` 在支持 View Transition 且未减弱时从点击原点圆形 `clip-path` 揭示；不支持或减弱时同步应用主题，绝不依赖动画回调才能完成切换。主题 token 唯一来源仍为 `theme/m3Theme.ts` / `index.css` / `palette.ts`，动效不新增硬编码色，彩纸只用主题 CSS 变量。
- **可访问性降级**：应用偏好 `jj_motion_preference` = `system|full|reduced|off`。`system` 跟随 `prefers-reduced-motion`，`full` 明确覆盖系统 reduce，`reduced/off` 设 `data-motion` 并使 CSS animation/transition 降到约 0ms、禁用 View Transition、`motionMs` 返回 0；JS 相机 duration 归零、数字直接终值。减弱模式不隐藏关键信息/完成态。
- **截图/导出冻结**：`withMotionFrozen(async task)` 给 html 挂 `data-jj-capturing`，CSS 全局停止 animation/transition，并在 finally 移除；`domToCanvas` / `mathboardInspect` 等 DOM 捕获路径使用它，避免相机、彩纸、翻页和字体/KaTeX 入场和截图竞态。只读导出不触发新卡入场或存档写回。
- **治理边界**：动效不引入动画库/外部字体，不替代真实 TTS/Timer 状态机；主交互必须仍可通过 DOM 与键盘完成。动效建议原稿保留在仓库根 `UI_MOTION_SUGGESTIONS.md` 供追溯；AI 多文件规则（同主题复用、不同主题新 `study_file_create`）属于教学数据不变量，详见 HANDOVER §51。

## 11. 完成态继续延伸与数学画板编辑交互（2.0.0-alpha.3）

- **完成态默认**：`StepControlBar` 不再在顶栏外堆叠三枚建议 chip，也不显示不可交互的绿色完成对勾。已完成时右侧使用带文字与图标的「继续延伸」按钮（`data-testid=step-continue-extension`，`aria-expanded` 表示展开），退出 X、自动朗读开关保持原位；点击后底栏仍为同一张圆角 M3 面板，不新增浮层遮挡输入或讲稿。
- **延伸主题选择**：进入后三枚主题按钮在 `NarrationDock` 的讲稿内容区显示，沿用主色容器 chip 与轻量图标；同时 `StepControlBar` 左侧 Step 编号/连接线全部隐藏，只保留带左箭头的「返回」（`step-extension-back`）。返回/再次点击继续延伸收起并恢复原 Step 进度；选择主题发送后收起。该状态是 `StageFooter` 局部瞬态，不写回 Step、viewState、localStorage；Step/会话/完成态变化自动清理。
- **代数区原始表达式**：双击代数区对象或右键画布对象选择「编辑原始表达式」，焦点进入顶部编辑器（`mb-expression-input`），带入未经四舍五入的定义式。保存原位更新目标 id、颜色/标签/样式尽量保留，新增依赖参数与圆心点与目标同一撤销批次；非法输入 `role=alert` 中文错误并保留草稿。Esc/取消不改数据；派生点/线/多边形等只有引用/构造关系，不提供假输入。
- **侧栏与坐标网格**：2D/3D 代数区/工具标签用 `aria-expanded` 表达内容栏状态，二次点击已选标签收起为 58px 轨道，再点展开；宽度过渡继承全局动效与 reduced 归零。数学坐标始终等比例单位（x/y 轴各自刻度间隔可不同但像素/单位一致），不把 `keepaspectratio` 暴露给 AI 工具覆盖。

## 12. 画布数学图像、舞台语义动作与收敛菜单（2.0.0-alpha.4）

- **画笔排插入入口**：`InkToolbar` 的 `onInsertMathImage` 使用 Sigma 图标，与文本、图片同排；激活时仍切回指针工具避免插卡后误画。`InsertMathImageModal` 是原生 dialog 语义的居中模态框（`canvas-insert-math-modal`，遮罩、圆角 surface-container-low、可 Esc 或点遮罩关闭，打开聚焦）。列表项 `canvas-insert-math-option` 仅展示本会话非空数学文件的标题、文件名、对象数、当前标记；主按钮 `canvas-insert-math-new` 沿用 M3 primary 胶囊，取消为文本按钮。卡片预览复用已发布的只读 MathBoardFence，不在弹窗内复制绘图引擎或复制画板数据。
- **AI 语义动作层**：视图状态（相机/viewport、选中对象、侧栏开合、焦点气泡、Step 进度）只由交互层改变；AI 工具只能提交白名单语义内容。数学内容动作 `mathboard_upsert` 拒绝 `viewport` 与未知动作字段；原始 Markdown 围栏不能作为绕过入口。跨舞台插图是显式 `canvas_insert_math_image(fileId?)`，先唤起画布 Step 再读取当前会话可信数学快照，只追加一张只读卡。导图配图是校验过的单个 `imageUrl` 字段：省略保留，`null` 清除，失败原子拒绝。
- **菜单组织与无示例**：数学画板右侧齿轮是插入/导出的唯一入口；`DropdownMenu.Label` 用小号 on-surface-variant 文本仅分组，不再出现主色 CTA 插页提示、顶部并列导出按钮或任何「载入示例」。画布内编辑依靠撤销/重做与代数区，不提供演示数据作为产品内容。
- **导图节点配图**：Inspector「配图」区提供 `mm-node-image-upload` 上传/更换与有图时的 `mm-node-image-remove`，压缩后封装成 data URL 存在节点，不新增独立附件系统。节点卡 `mm-node-image` 使用令牌边框、圆角、object-contain 与限高，不覆盖文字/备注/折叠把手，不替换节点文字。上传失败保留原图并用 role=alert 在局部说明。
- **文案风格**：功能通过控件本身与操作提示被理解；标题区不做技术栈/卖点长副标题，不列举不存在或实现方式细节的功能。关于页允许保留产品说明、隐私和开源致谢，工具提示/错误/快捷键允许保留必要操作说明。

## 13. 引用画板卡片、逐 Step 编辑与滑动条栏（2.0.0-alpha.5）

- **引用卡不呈现源码**：画布中的数学画板卡仍沿用 M3 surface-container-low / primary-container 标题条与 `只读` 标签，外观与静态嵌入一致，但数据只保留 `.mathboard` 文件名和可读 Markdown 链接。解析到的规格驱动实时画面；文件缺失时显示与引用卡同尺寸、同主题色的空态，不把文件名错当源码或自动生成替代画板。卡片默认 520×420、四角圆点与描边沿用选中主色；选中显示八向 NodeResizer，缩放时正文按剩余高度重新适配、维持等比例，标题栏不压缩，保存后实时更新不清除手动尺寸。
- **手动内容编辑的 Step 归属**：用户手动改的是“正在看的这张画面”。Step 模式内只写当前 Step 的卡片/连线/数学板/导图快照；非 Step 模式写最大编号的当前最后 Step（不是看 `activeStepIndex` 旧值）。焦点气泡、摘要、完成/候选等讲解元数据与其它 Step 保持原样。保存后同步会话 stageData；撤销/重做继续沿原文档历史，AI 的独立语义工具与 commit 路径不被当作手动编辑。滑块、画布移动缩放、数学对象/表达式、导图配图都经过同一 `mutateDocument` 入口。
- **左侧三栏与滑条控件**：数学画板左侧轨道为竖向三等宽标签「代数区 / 工具 / 滑动条」，顺序与图标（ListTree / DraftingCompass / SlidersHorizontal）稳定；计数分别只计代数对象（不含隐藏 helper 与滑条）和滑条。已选标签再点折叠行为保留。2D/3D 代数列表均不重复列滑条；选中后的属性编辑仍可用「属性」切回代数检查器。滑条卡用圆角 surface-container 卡、选中主色容器描边；变量名等宽加粗、当前值以主色等宽 pill 显示；原生 range 可用键盘，不引入自定义拖动状态。底部用弱化小号等宽字体展示 min、步长与 max，避免将技术或宣传说明堆在控件旁。**2D/3D 画布不绘制滑条轨道、滑钮、名称或数值**；数学表达式读取当前 spec 的滑条值，原生侧栏 range 是唯一调节界面。3D 底部浮动条移除，所有参数统一在这一栏调整。

## 14. 主线—支线教学任务（2.0.0-alpha.6）

- **结构隐藏而非复制导航**：支线是同 notebook `sessions` 内的兄弟会话，主线和支线各有自己的消息与 stageData；侧栏/Hub 只列主线。进入分支的唯一入口来自发出委派的主线助手消息，不在全局菜单堆叠支线条目。支线顶栏用低饱和 tertiary-container 的「返回主线」胶囊回主线，保留主线上下文。
- **消息后的任务卡**：主线助手气泡正文之后用紧凑的圆角 surface-container-low 卡呈现每个被委派的具体任务，左侧 tertiary-container 图标底座，中间是加粗支线标题 + 完成状态 + 两行内截断的任务摘要（完整任务在 title），右侧是 primary-container 胶囊按钮，文字固定为「进入此分支」，带向右箭头。多个任务用 `space-y-1.5` 纵向排列，整组与同一条助手消息绑定，不能漂移到上一条或下一条。状态色只用语义 token：进行中/待处理为 primary 并配旋转 loader，完成为 mastery + Check，中断为 error + CircleAlert；不靠仅颜色传达状态。
- **课程分工文案**：单任务主线直接完成；多任务主线明确说明课程包含哪些独立任务、每项交给哪个支线；不把技术工具名、内部会话 ID、超长课程安排或“已完成”假话写进主线可见正文。支线正文首条用户消息保留完整【课程安排】与【本次具体教学任务（只做这一项）】，让成果有确定范围且可追溯。

## 15. 触屏数学画板与知识网络（2.0.0-alpha.7）

- **不可选标题**：`Sidebar` 笔记本行按钮和标题 span 使用 `select-none`，即便标题是内联 KaTeX/Markdown 也不可拖选；标题的编辑态输入框不继承该限制。不要用整页 `user-select:none` 波及聊天或笔记正文。
- **网格是视觉契约**：画板每格必须等宽高。除 `unitX==unitY` 外，x/y 主轴必须共享 `commonGridTickDistance` 的同一 nice tick；resize/折叠/缩放后两个轴同步更新。不要恢复各轴独立自动选刻度，否则宽屏会退化为长方形网格。轴刻度可省 0，但相邻非零刻度像素间距应相等（或为漏掉 0 的整数倍）。
- **折叠优先**：2D/3D 数学侧栏初始 `sidebarCollapsed=true`，rail 58px 固定、图标/标签/计数可辨；内容按下才展开。`data-collapsed` 为状态依据，`showSidebarTab` 或空态显式打开操作必须同时展开。代数区标题、空态、Inspector 仅展开时存在。
- **TeX 标签与可编辑性**：存储始终是原始 label（含 `$…$`），渲染才通过 `katexLabelAttributes` 用 app 自带 KaTeX HTML 输出；不要在 store 中剥离分界。普通标签维持 JSXGraph SVG text，TeX 标签必须仍能被 `labelIdAtTarget`/`labelOffset` 拖动并保存。Inspector 输入保持 LaTeX 源码；代数行用 `InlineMath`。不要从 CDN 加载 KaTeX 或放开 CSP `unsafe-eval`。
- **行级菜单**：`AlgebraObjectRow` 可选 `onContextMenu` 只由 2D `Inspector` 接线，复用 `MathBoardContextMenu`（portal、z-90、键盘/边界夹紧一致）。对象菜单 `data-mb-context-kind=object`；空白列表 `canvas`，没有坐标不显示「在此添加点」。不要为代数区另造一套视觉或让事件冒泡到全局文本菜单。
- **紧凑滑块**：轨道细（6px）、滑钮小（12px）、命中半径 11px，只有靠近滑钮的触摸才拖动并保留 grab offset；远离滑钮点按不跳值。展示可自绘，但 DOM 必须保留真实 `input[type=range]`（sr-only 也可）供键盘/读屏，testid/data-slider-id 兼容。手柄的语义 token 用 primary 与 surface-container-highest；不要写 rgb/hex。
- **连线护栏文案**：工具错误/护栏用中文先说明发生了什么（未写入/未提交）、再列精确卡 id 与一个可照抄的 `canvas_connect` 调用；不要仅说“请连接所有卡片”。自动连线的边沿用既有 primary highlighted/animated 样式与关系 label，不引入新图形语言。

## 16. 主线大厅（2.0.0-alpha.8）

- **是真实工作台，不是只读仪表盘**：有支线的主线进入默认显示大厅。左侧直接复用 `InlineSessionChat`（hall variant）与真实主线 store/composer，不要复制一份假消息或把支线消息拼进来。大厅不挂舞台、不显示底部文件条和 Step 追问切换；即使 mainline 之前停在 canvas 或 stepMode，大厅输入仍发主线普通 `sendPrompt`。
- **三区布局**：桌面/Pad 横屏左宽右窄：左主线对话，右边同一列上「全部文件」、下「全部支线」，两个右面板各自内部滚动；`lg` 以下单列整页滚动，保留最小可用高度，不横向溢出。面板统一 rounded-3xl / surface-container-low / outline-variant 边框；标题底座按语义用 primary（对话）、secondary（文件）、tertiary（支线）。继续只用 `text-jj-*` 与语义 token；状态色 mastery/error/primary 必须同时配图标/文字。
- **文件归属与去重**：文件来自现有真实 session 数据，文件名保持不改写；已完成教学支线的独立产物在右上以 `来自支线「标题」` 小字注释，合法 owner 是支线时点击必须先进入 owner 再切文件，不能拷回主线。Step fork 继承的同 id 文件、未完成支线出生自带的空模板都不显示成新成果。不要给 `SessionArtifactsBar` 另存一套重复文件模型。
- **支线卡**：教学与 Step 追问都在列表中；显示真实标题、任务/消息预览、类型、消息/产物摘要。教学状态优先读 `runningTurns[turnKey]` 再读 `branchProduction`：待制作 Clock3 / 制作中 Loader2 spin / 已完成 Check / 制作中断 CircleAlert；`data-branch-status` 用原 queued|running|done|error。点击卡进独立支线，TopBar「返回主线」对两类分支都回到该主线的大厅；无支线会话绝不出现大厅或入口。
- **可访问锚点**：`mainline-hall`、`mainline-hall-chat/chat-body`、`mainline-hall-files`、`mainline-hall-branches`、`hall-file`（含 `data-file-owner/from-branch`）、`hall-branch`（含 `data-branch-kind/status`）、`mainline-hall-badge/open`。标题用 h2，区域带 aria-label，文件与支线都用真实 button、键盘可达，状态不只靠颜色。

### 16.1 beta.1 补充：按需制作与大厅底部留白

- **支线状态先诚实后行动**：委派结果只生成 `branchProduction='queued'` 的待制作卡/按钮，不显示「制作中」直到用户真的点「进入此分支」或大厅里的教学支线卡。不要用定时器、焦点、打开大厅或后台预热来提前发送首轮提示词。Step 追问不是教学制作队列，用户提交追问时本来就在进入/继续该会话，仍即时发送。
- **Spinner 只跟真实工作**：点击某条 queued 教学支线后该卡变 `running`（Loader2 +「制作中」），未点击的兄弟卡继续 Clock3 +「待制作」。点已完成的支线只导航；error 保留 CircleAlert +「制作中断」与入口可查看，不自动重试。
- **大厅没有 App 级底栏**：大厅可见时 App 不挂载全宽的 `TelemetryBar`（`data-testid=telemetry-bar`），圆角面板底部直接结束；InlineSessionChat composer 内的紧凑上下文信息是输入区的一部分，可保留。普通 canvas/math/slide 等舞台和无支线普通会话仍有原来的底栏；不要全局删除 `TelemetryBar` 或把它的样式破坏。

### 16.2 beta.1 补充：统一新建文件入口与必填文件名

- **一套对话框、两种归属**：`CreateResourceModal` + `createModalScope` 是所有手动新建文件入口的唯一 UI。`notebook` scope（Hub/Sidebar 的新建菜单）创建新的学习会话文件，仍展示导入资料/拍照转笔记；`session` scope（大厅「全部文件」的 `hall-new-file`、会话文件条 `session-new-{note,canvas,math,mindmap}`、空笔记 `note-empty-new-file`、画布插图弹窗的「新建数学画板」）把文件建在当前会话，不额外新建会话或支线，且菜单只显示四种可新建学习文件。不要在各按钮里直接调用 `createSessionFile`/`createSessionNote`/`createBlankCanvasSession`/`createMathBoardSession` 绕过命名。
- **必填表单**：四个文件页签使用同一个可见标签「文件名 *」（`label[for=create-resource-name]`）、同一 `input#create-resource-name[data-testid=create-resource-name][required][aria-required=true]` 与说明「必填…未写扩展名会自动补全」。空或纯空白时提交按钮 `disabled`，Enter 不提交；不静默回退到「自由画布 N / 笔记 N」默认名。提交按钮 `create-resource-submit-{canvas,mindmap,note,math}`。拍照转笔记的 `create-photo-name` 同样必填且无照片或无文件名不能提交。
- **文件名规范化与导航**：输入可带或不带扩展名，动作层统一 `stageFileNameFromInput` / `ensureMarkdownExtension`，不重复扩展、清理非法字符、保留用户可读文件名；同会话同名 stage 文件由 `uniqueStageFileName` 加安全序号。创建成功后关闭对话框并像打开文件一样进入新文件（大厅创建会离开 hall 显示新舞台，普通舞台保留底栏）；大厅右上面板头部新建按钮为 M3 secondary-container 小圆角 pill，`text-jj-10-5`，与标题块不挤压、可换行；失败（如无活动会话）不虚报成功。创建空白文件不自动呼出模型、不切换支线制作状态。

## 17. 2.0.0-beta.2：入口收口、继续延伸精简、图上滑动条

- **新建类型菜单**：`CreateResourceModal` 菜单固定 `grid grid-cols-2 gap-3`，四个 session 文件类型都是同尺寸普通 surface-container 卡（p-4 / rounded-2xl / 左侧 icon 底座10×10），顺序 空画布、思维导图、Markdown 笔记、数学画板（右下）。数学画板禁止恢复整行 primary hero 或 `2D 作图` 徽标。Notebook 额外的导入/拍照只在 notebook scope 接在第四张之后，不打断四宫格。
- **会话文件条**：`SessionArtifactsBar` header 右边只保留一个 `session-new-file`「＋ 新建文件」文字胶囊（text-jj-10 / primary），不再并排 Note/Canvas/Math/Mindmap 四个加号。点击和 Hall 的 `hall-new-file` 一样打开 session-scope 类型菜单；不在文件条直接创建。
- **继续延伸页**：`NarrationDock` 的 extension-only 状态只留主题 chips（保留 `narration-extension-suggestions`/`narration-extension-suggestion` 和「继续延伸：…」文案）；隐藏 label「小鲸鱼讲稿」、旧讲稿正文、播放/停止、分段导航。`StepControlBar` 在 extensionOpen 隐藏右侧 X（退出讲解），保留左 `step-extension-back`「返回」及右 `step-continue-extension` toggle。普通完成态完全保持；不要误删全局 TopBar。
- **图上滑动条**：默认浮层 `mb-graph-sliders` 位于画布左下 z-40，最大宽286px/视口内缩，卡片可滚动；M3 surface-container-low/95 + outline-variant + rounded-2xl + shadow-2xl + backdrop-blur。`收回` 变胶囊 `mb-graph-sliders-expand`；在 canvas shell 中必须对 dock 事件阻止/跳过 canvas 点选与 contextmenu。布局采用语义 token/尺寸，无新色字面量。
- **草稿与提交**：SliderControlCard 的可见当前值是可编辑 input（inputMode decimal、monospace小胶囊、focus border primary），不是只读 output；output 旧 testid 留 sr-only。拖动/键入只更新本行 draft/草稿文本与滑块位置，禁止调用 store；指针松开提交一次、手输 Enter/blur 提交并吸附，Esc 还原。不要在 onChange 写回导致每步重绘。
