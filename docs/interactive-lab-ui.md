# 交互实验室 UI 规范

适用于鲸鲸大学堂的实验列表、预览页，以及模型用 Lab 工具生成的交互内容。

**打开就能动手，操作后能说清什么变了。** 以正方形为例，首屏显示边长、面积和滑块。把边长从 2 cm 调到 4 cm，面积从 4 cm² 变为 16 cm²，图形按同一比例尺放大。点「复位」后，控件、图形和读数一起回到初值。

## 1. 页面层级与导航

| 位置 | 应有行为 |
| --- | --- |
| 笔记本 | 交互实验室与试题集同级。保留应用顶栏和原有导航，不用全屏弹层。 |
| 左上角返回箭头 | 从课堂打开时回到来源课堂，从实验列表打开时回到列表，列表再返回笔记本入口。页面右上角不放退出实验的 ×。 |
| 实验列表 | 每项展示实验名称和简短说明。删除与打开分开，删除前确认。空列表给一句能直接尝试的任务。 |
| 预览工具栏 | 宿主显示实验名称、运行或重新运行、停止、运行测试和状态。窄屏将调试日志、源码、导出 HTML 收进「更多操作」。图标保留可访问名称。 |
| 实验内容 | 只在 `root` 内组织观察区、控件和说明。无需重复应用导航、实验大标题或运行工具栏。仿真自身可有「暂停」「单步」「复位」。 |

页面内的「下一步」只改变实验状态。实验不占用教学文件，不调用 `open_teaching_stage`、`study_file_create` 或 `commit_step`。学习管家和委派方只在任务文字中写清实验目标、操作和预期变化。

## 2. 首屏与布局

1. **观察区优先。** 默认值产生有意义的结果。图、矩阵或读数紧邻主控件。引导语用一句具体动作，例如「把边长调到 4 cm，面积变成了几倍？」。原理、推导和高级选项放在主操作之后。
2. **按预览区实际宽度排版。** 首选 `ui.col` 纵排和可换行的 `ui.row`。宽屏可左图右控，放不下就单列。子项允许收缩，按钮可换行。不要用固定桌面宽度、`100vw` 或整页横向滚动。宽矩阵确需横向滚动时，只让矩阵容器滚动。
3. **照顾矮屏和抽屉。** 横屏高度不足时先压缩图高和装饰留白，保留可触控尺寸。允许页面纵向滚动，避免固定底栏盖住最后一项。关闭日志或源码抽屉后仍能继续操作。
4. **一次突出一个动作。** 相关内容用一层 `ui.card` 归组。主动作使用 `filled`，复位等次要动作用 `tonal` 或 `outlined`。不加宣传副标题、装饰性统计卡或无关动效。

### 沿用沙箱默认值

| 元素 | 尺寸与样式 |
| --- | --- |
| 正文与标签 | 系统字体 16 px，行高 1.5。标签 0.9 rem，与输入控件相隔 4 px。 |
| 页面与分组 | 根内边距 `clamp(12px, 3vw, 32px)`。行、列和卡片间距 12 px。卡片内边距 16 px，圆角 20 px。 |
| 关键读数 | `ui.readout` 使用 1.35 rem、字重 600 和等宽数字。数值带名称与单位，精度与输入步长相符。 |
| 触控与键盘 | 内置按钮和输入最小宽 40 px、高 44 px。自定义点击目标优先留足 44 × 44 px。保留 2 px 可见焦点环和 2 px 偏移。 |
| 明暗主题 | 页面用 `surface` / `on-surface`，分组用 `surface-container`，边界用 `outline-variant`，强调用 `primary`，错误用 `error`。CSS 写成 `var(--md-sys-color-primary)` 等语义色。 |

## 3. 操作、反馈与无障碍

- **参数。** 用带可见标签的滑块、开关或选择框。说明范围、步长和单位，拖动时即时更新结果。用同一个更新函数处理初始值、输入和复位，避免读数与图形脱节。
- **边界。** 分步演示显示当前位置和可用操作。首尾禁用不可用方向。非法输入就地说明原因和修正办法，如「分母不能为 0，请换一个值」。不显示 `NaN`，也不让上一次的结果冒充新结果。
- **图表。** 标明坐标、单位和图例。对比前后变化时固定比例尺，必须变更时明确提示。曲线同时用文字、线型或标记区分。图旁保留可读的数字或结论，不能只靠颜色传递意义。
- **输入方式。** 支持触摸和键盘。拖拽操作配等效滑块、按钮或数值输入。按页面顺序移动焦点，局部更新保留当前控件。图标按钮有可访问名称，重要错误用可读文本提示。
- **动态过程。** 连续运动提供暂停与复位。尊重 `prefers-reduced-motion`，减少非必要运动，保留逐步观察的方式。复位不叠加计时器，停止后无需等待动画结束。

### 编写自定义图形

`ctx.canvas(draw, height)` 会适配宽度、像素密度和主题。在 `draw(g,w,h,dpr)` 中按 CSS 像素绘制，直接读取 `ctx.theme.vars['--md-sys-color-primary']`。无需再次按 dpr 缩放。参数改变后调用 `canvas.redraw()`。处理拖拽时通过 `ctx.pointer` 接收相对坐标，取消或丢失捕获时结束手势。

使用普通 JavaScript 和内置 `ctx.ui`，无需外部依赖。禁止联网、引用 CDN、调用宿主接口或浏览器持久存储。`ctx.storage` 是本次运行的内存 Map。动画和定时器用 `ctx.raf`、`ctx.setTimeout`、`ctx.setInterval`，额外资源用 `ctx.onCleanup` 释放。

## 4. 给 DeepSeek 的提交节奏

**确定一个核心操作和可见结果就提交。** 在同一个用户回合里分次调用工具，按反馈完成剩余需求。不要先长时间推演整页代码，不交空壳，也不要求用户每段回复「继续」。

| 时机 | 工具与动作 |
| --- | --- |
| 新建 | `lab_upsert` 省略 `labId`。先交完整的 `mount(root,ctx)`、一个真实交互和对应断言。保存返回的 `labId`。 |
| 修改已有实验 | 先用 `lab_read` 找到原实验和目标片段。源码较长时指定 `file`，用返回的 `nextOffset` 续读。 |
| 首版可运行 | 用 `lab_run_tests` 验证主要操作。已有明确失败时先修复。 |
| 继续制作 | 沿用同一 `labId`，用 `lab_patch` 每次补一项功能、样式或测试。等待前一次保存成功，每次刷新后都能运行。简单任务已完成就无需凑补丁。 |
| 交付 | 补齐用户要求后再次运行测试。失败时只修相关片段并复测。说明能做什么、如何操作、哪些检查仍未通过。 |

`lab_upsert` 指定已有 ID 会全量覆盖，遗漏的样式、测试也会清空。`lab_patch` 只改 `script`、`style`、`tests` 之一，`oldText` 必须是已有的非空原文。优先选唯一片段。预计以后会写的空文件，可先放合法注释作为替换位置。匹配失败先读回，避免盲目重试或误用 `replaceAll`。脚本最多 128 KiB，样式和测试各 64 KiB。

## 5. 可运行示例 · 边长和面积

### 首版先让读数随滑块变化

调用 `lab_upsert`，标题填「正方形的边长和面积」，将下面三段分别作为对应字段的字符串。工具返回后，用返回的 `labId` 调用 `lab_run_tests`。

**`script`**

```js
function mount(root, ctx) {
  const { ui } = ctx;
  const result = ui.readout('');
  let side = 2;
  let figure;

  function update(v) {
    side = v;
    result.value = '边长 ' + v + ' cm，面积 ' + v * v + ' cm²';
    figure?.redraw();
  }

  const slider = ui.slider('边长（cm）', { min: 1, max: 8, step: 1, value: side }, update);
  const reset = ui.button('复位', () => {
    slider.querySelector('input').value = '2';
    update(2);
  }, 'tonal');
  const prompt = ui.text('把边长调到 4 cm，面积变成了几倍？');
  const controls = ui.col(prompt, result, slider, ui.row(reset));
  const card = ui.card(controls);
  /*figure*/
  root.append(card);
  update(side);
}
```

**`style`**

```css
#root { max-width: 44rem; margin-inline: auto; }
@media (min-width: 38rem) {
  .with-figure {
    display: grid;
    grid-template-columns: 2fr 3fr;
    align-items: center;
  }
}
```

**`tests`**

```js
async function test(root, ctx, t) {
  t.textIncludes('output', '面积 4 cm²');
  t.setInput('input', 4);
  t.textIncludes('output', '面积 16 cm²');
  t.click('button');
  t.eq(root.querySelector('input').value, '2');
  t.textIncludes('output', '面积 4 cm²');
  /*checks*/
}
```

### 第二次写入加上等比例图形

调用 `lab_patch`，沿用原 `labId`，`file` 填 `script`，`oldText` 填 `/*figure*/`。将下列完整片段作为 `newText`。每次绘制都以最大边长 8 cm 确定比例尺。固定左下角，让学生数出面积包含多少个单位方格。

```js
figure = ctx.canvas((g, w, h) => {
  const unit = Math.floor(Math.min(w, h) / 8);
  if (unit < 3) return;
  const left = Math.floor((w - 8 * unit) / 2);
  const top = Math.floor((h - 8 * unit) / 2);
  g.fillStyle = ctx.theme.vars['--md-sys-color-primary'];
  g.strokeStyle = ctx.theme.vars['--md-sys-color-outline-variant'];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const a = left + x * unit + 1;
      const b = top + (7 - y) * unit + 1;
      if (x < side && y < side) g.fillRect(a, b, unit - 2, unit - 2);
      else g.strokeRect(a, b, unit - 2, unit - 2);
    }
  }
}, 200);
figure.setAttribute('aria-hidden', 'true');
card.classList.add('with-figure');
card.prepend(figure);
controls.append(ui.text('每个实心方格代表 1 cm²。'));
```

图形只重复相邻读数已经表达的信息，因此可对屏幕阅读器隐藏。若图形表达了额外趋势或位置，须提供相应文字。

### 第三次写入补测边界

再用 `lab_patch`，`file` 填 `tests`，`oldText` 填 `/*checks*/`，`newText` 使用下列片段。保存后调用 `lab_run_tests`。可预期七条断言通过，画布采样有内容。

```js
t.exists('canvas');
t.setInput('input', 1);
t.textIncludes('output', '面积 1 cm²');
t.setInput('input', 8);
t.textIncludes('output', '面积 64 cm²');
```

## 6. 交付检查

- [ ] 打开就有有效初值。实际操作后结果正确，复位同时还原控件、图形和读数。
- [ ] 在 347 × 754、754 × 347、1024 × 768、1440 × 900 四种窗口中检查布局。无页面横向溢出、遮挡和不可达控件。
- [ ] 浅色、深色均能识别关键结果。用键盘和触摸分别完成主操作，焦点可见，减少动效时仍能理解过程。
- [ ] 自定义断言覆盖初始值、操作、边界和复位。查看运行错误、布局问题和画布检查。只有自动自检时，不宣称交互已通过。
- [ ] 手动核对数学关系、单位、图形比例和文字说明。画布采样只能提示空白或单色等问题，无法证明绘制正确。

实现参考包括[实验室视图](../src/components/InteractiveLabView.tsx)、[宿主布局](../src/components/interactiveLab.css)、[沙箱样式](../src/utils/interactiveLab/sandbox.css)、[控件和测试 API](../src/utils/interactiveLab/sandbox.js) 与 [Lab 工具定义](../src-tauri/crates/kernel-tools/src/schemas.rs)。
