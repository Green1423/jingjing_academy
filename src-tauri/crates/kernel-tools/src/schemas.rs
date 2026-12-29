use kernel_llm::types::ToolSchema;
use serde_json::json;

/// Single canonical diagram-fence reference shared by Markdown-writing tools.
const DIAGRAM_GUIDE: &str = r#"可嵌入 ```flowchart 或 ```chart 围栏块。flowchart 用 `flowchart TD`：A([开始])、B[矩形]、C{判断}、D[[子流程]]、E[/输入输出/]、F((圆))；连线 A --> B、C -->|是| B；含公式、括号或标点的标签用双引号字符串。chart 是严格 JSON：含 type、title、labels、series:[{name,data}]；type 支持 bar/line/area/pie/scatter/radar/gauge/funnel/heatmap/treemap/sunburst/themeRiver/candlestick/boxplot/graph/sankey/tree/parallel/calendar/pictorialBar/lines/map/custom，variant 可选且不确定时省略。数据：bar/line/area 为数值，pie 单系列，scatter 为 [x,y]，candlestick 为 [开,收,低,高]，boxplot 为 [最小,Q1,中位,Q3,最大]，lines 为 [x1,y1,x2,y2]；graph/sankey 需 links:[{source,target,value}]；calendar labels 为 YYYY-MM-DD；tree/custom 等复杂类型见图表编辑器。"#;

fn slide_transition_schema() -> serde_json::Value {
    json!({
        "type":"object", "required":["effect","durationMs"],
        "properties":{
            "effect":{"type":"string","enum":["none","fade","push","wipe","split","cut","randomBars","shape","uncover","cover","flash","zoom"]},
            "durationMs":{"type":"integer","minimum":0}
        }
    })
}

fn slide_animations_schema() -> serde_json::Value {
    json!({
        "type":"array",
        "description":"按播放顺序排列。每个 blockId 最多一个进入和一个退出动画。进入可选 appear、fade、flyIn、rise、splitIn、wipe、shapeIn、wheelIn、randomBarsIn、flipIn、zoom、rotateIn、bounceIn。退出可选 disappear、fadeOut、flyOut、sink、splitOut、wipeOut、shapeOut、wheelOut、randomBarsOut、shrinkSpin、shrink、rotateOut、bounceOut。讲解内容建议用 sentence 对应 Step 讲稿第几句，按句末标点或换行计数。with 与前项同时，after 在前项结束后，load 入页，click 单击，object 单击本页 sourceId。时间用毫秒，路径位移用画布像素。",
        "items":{
            "type":"object","required":["blockId","trigger","effect","durationMs","delayMs"],
            "properties":{
                "blockId":{"type":"string"},
                "effect":{"type":"string","enum":[
                "appear", "fade", "flyIn", "rise", "splitIn", "wipe", "shapeIn",
                "wheelIn", "randomBarsIn", "flipIn", "zoom", "rotateIn", "bounceIn",
                "disappear", "fadeOut", "flyOut", "sink", "splitOut", "wipeOut", "shapeOut",
                "wheelOut", "randomBarsOut", "shrinkSpin", "shrink", "rotateOut", "bounceOut",
                "pulse", "rock", "spin", "move", "arc"
                ]},
                "trigger":{"type":"string","enum":["click","with","after","load","sentence","object"]},
                "durationMs":{"type":"integer","minimum":0},
                "delayMs":{"type":"integer","minimum":0},
                "sentence":{"type":"integer","minimum":1},
                "sourceId":{"type":"string"},
                "dx":{"type":"number"},"dy":{"type":"number"}
            }
        }
    })
}

pub(super) fn slide_style_schema() -> serde_json::Value {
    let tone = json!({"type":"string","enum":["amber","cobalt","emerald","rose"]});
    json!({
        "type":"object","additionalProperties":false,
        "description":"只传需要修改的属性。形状和页码使用 text 块。局部字体、字号用 [font=kai][size=32]重点[/size][/font]，字号 8~200。",
        "properties":{
            "font":{"type":"string","enum":["sans","serif","kai","mono"]},
            "shape":{"type":"string","enum":["rect","roundRect","ellipse","triangle","diamond","rightArrow","line","arrow","bentConnector3","arc","wave","bracePair"]},
            "tone":tone,"ink":tone,"highlight":tone,
            "align":{"type":"string","enum":["left","center","right","justify","distribute"]},
            "indent":{"type":"integer","minimum":0,"maximum":8},
            "rounded":{"type":"boolean"},"border":{"type":"boolean"},"fill":{"type":"boolean"},
            "bold":{"type":"boolean"},"italic":{"type":"boolean"},"underline":{"type":"boolean"},
            "strike":{"type":"boolean"},"vertical":{"type":"boolean"},"shadow":{"type":"boolean"},
            "pageNumber":{"type":"boolean"}
        }
    })
}

fn theme_schema() -> serde_json::Value {
    json!({"type":"string","enum":["paper","academic","dark"]})
}

pub fn all_tool_schemas() -> Vec<ToolSchema> {
        vec![
            ToolSchema {
                name: "lab_upsert".into(),
                description: concat!(
                    "交互网页、可点击演示和仿真用交互实验室（Lab），不用教学舞台或 Step。新建时确定一个核心操作及可见结果就立即调用，避免长时间推演整套代码。首版能运行、有真实交互和断言，如点击行变换就更新增广矩阵。",
                    "省略 labId 新建并默认打开。拿到返回的 labId 后，同一回合用 lab_patch 分段补齐功能，每段保持可运行，用 lab_run_tests 验证。修改已有实验先 lab_read。指定已有 labId 会全量覆盖，省略的 style 和 tests 会清空。"
                ).into(),
                parameters: json!({"type":"object","additionalProperties":false,"required":["title","script"],"properties":{
                    "labId":{"type":"string","pattern":"^[A-Za-z0-9_-]{1,64}$"},"title":{"type":"string"},"description":{"type":"string"},
                    "script":{"type":"string","description":concat!(
                        "≤128 KiB。普通 JS，定义 async function mount(root,ctx){...}，挂载 DOM，可返回清理函数。禁联网、外部库、浏览器存储和宿主接口。例：",
                        "async function mount(root,ctx){const {ui}=ctx;const n=ui.readout('');const show=v=>n.value='边长 '+v+' cm，面积 '+v*v+' cm²';const s=ui.slider('边长（cm）',{min:1,max:8,value:2},show);const reset=ui.button('复位',()=>{s.querySelector('input').value=2;show(2)},'tonal');root.append(ui.card(n,s,reset));show(2);/*controls*/} ",
                        "UI 优先用 ctx.ui。首屏放观察对象、带标签的控件和实时读数（含单位），提供复位。窄屏单列换行，无整页横向滚动。图形辅以文字，不只靠颜色。不重复宿主标题、返回或运行栏。",
                        "ctx.ui 提供 col/row/card(...children)、text/readout(text)、button(label,onClick,variant='filled'|'tonal'|'outlined')、slider(label,{min,max,step,value},onNumber)、toggle(label,checked,onBool)、select(label,字符串数组,value,onValue)。后三种返回 label，内部为 input 或 select。",
                        "ctx.canvas((g,w,h,dpr)=>{},height=240) 返回自适应 canvas，canvas.redraw() 重绘。ctx.pointer(el,({type,x,y,event})=>{})。ctx.theme.isDark、ctx.theme.vars、ctx.theme.onChange(fn)、ctx.raf(fn)、ctx.setTimeout、ctx.setInterval、ctx.onCleanup(fn)。ctx.storage 是本次运行的内存 Map。"
                    )},
                    "style":{"type":"string","description":"CSS ≤64 KiB。沿用内置间距和焦点环，触控高度至少 44px，明暗主题用 var(--md-sys-color-*) 语义色。计划后补样式时先写 /*layout*/ 供精确替换。"},
                    "tests":{"type":"string","description":concat!(
                        "≤64 KiB。在干净页面中操作实际控件并断言变化。对应上例：async function test(root,ctx,t){t.setInput('input',3);t.textIncludes('output','面积 9 cm²');t.click('button');t.textIncludes('output','面积 4 cm²');/*checks*/} ",
                        "还可用 t.ok(value,msg)、t.eq(a,b,msg)、t.approx(a,b,eps,msg)、t.exists(selector)、t.setInput(selector,value)、await t.waitFrames(n)、await t.waitMs(ms)。"
                    )},
                    "open":{"type":"boolean"}
                }}),
            },
            ToolSchema {
                name: "lab_patch".into(),
                description: "沿用同一 labId 分段提交，每次只改一个文件中的一项功能、样式或测试，等上次保存成功再继续。oldText 须为非空原文，优先唯一片段或预留注释（如 /*controls*/），newText 写完整片段并可保留注释供下次追加。未命中用 lab_read 核对，命中多处补上下文，确需全部替换才用 replaceAll。仅刷新正在预览的同一实验。".into(),
                parameters: json!({"type":"object","additionalProperties":false,"required":["labId","file","oldText","newText"],"properties":{
                    "labId":{"type":"string"},"file":{"type":"string","enum":["script","style","tests"]},
                    "oldText":{"type":"string","minLength":1},"newText":{"type":"string"},"replaceAll":{"type":"boolean"}
                }}),
            },
            ToolSchema {
                name: "lab_read".into(),
                description: "列出本笔记本实验摘要，指定 labId 读清单与源码。过长时带 file 和 offset（字符偏移，列表为条目偏移）按 nextOffset 续读。".into(),
                parameters: json!({"type":"object","additionalProperties":false,"properties":{
                    "labId":{"type":"string"},"file":{"type":"string","enum":["script","style","tests"]},"offset":{"type":"integer","minimum":0}
                }}),
            },
            ToolSchema {
                name: "lab_run_tests".into(),
                description: "首版保存后和功能补齐后，用同一 labId 在独立干净沙箱验证。检查断言、运行错误、日志、布局与画布自检，失败用 lab_patch 修正后复测。无 tests 时仅自检，不能据此声称交互通过。".into(),
                parameters: json!({"type":"object","additionalProperties":false,"required":["labId"],"properties":{"labId":{"type":"string"}}}),
            },
            ToolSchema {
                name: "notebook_update_overview".into(),
                description: "编写或更新当前笔记本首页的「学习进度模块 (topics)」、「教学需求 (teachingRequirements)」与「重点课程 (focusLessons)」。`topics` 默认按 id/title 增量合并更新，未传入的既有模块会自动保留（日常同步进度只需传变动模块，切勿用 replaceTopics 覆盖删除未涉及章节）；填写入 `teachingRequirements`（全局或各 topic 专属）的教学需求会自动追加到用户点击进度模块时自动生成的学习提示词后面。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "title": { "type": "string", "description": "可选：更新笔记本标题" },
                        "teachingRequirements": {
                            "type": "string",
                            "description": "可选：本笔记本通用的教务处教学需求（如指定教材与 sourceId、难度风格、实操/交互实验室要求、检验重点等），会自动加在用户点击进度模块自动生成的提示词后面；省略则保留原值，传空字符串可清空；只写目标、范围、要求与资料，不得预设开场白或讲授顺序"
                        },
                        "topics": {
                            "type": "array",
                            "description": "学习进度主题模块列表（默认按 id/title 增量合并，未传入的既有模块自动保留；已有模块中省略的 completed/total/status/teachingRequirements 也会保留原值）",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "id": { "type": "string", "description": "已有模块的原始 id（优先沿用，避免重编）" },
                                    "title": { "type": "string" },
                                    "completed": { "type": "integer" },
                                    "total": { "type": "integer" },
                                    "status": { "type": "string", "enum": ["strong", "needs-work", "not-started"] },
                                    "teachingRequirements": {
                                        "type": "string",
                                        "description": "可选：该进度模块的专属教务处教学需求（如对应章节/页码/sourceId、重难点、交付或检验要求），点击该模块学习时会自动加在自动生成的提示词后面；省略则保留该模块原有需求，传空字符串可清空；不得预设开场白或讲授顺序"
                                    }
                                },
                                "required": ["title"]
                            }
                        },
                        "replaceTopics": {
                            "type": "boolean",
                            "description": "可选：仅当用户明确要求重写/重构整本课程大纲时设为 true 才整表替换 topics；默认 false（增量合并，永不因漏传而删减章节）"
                        },
                        "removeTopicIds": {
                            "type": "array",
                            "description": "可选：仅当用户明确要求删除特定章节时，传入要移除的进度模块 id 列表",
                            "items": { "type": "string" }
                        },
                        "focusLessons": {
                            "type": "array",
                            "description": "重点课程推荐列表（建议 3~6 项）",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "id": { "type": "string" },
                                    "category": { "type": "string" },
                                    "title": { "type": "string" },
                                    "prompt": { "type": "string", "description": "用户点击该课程卡片时发送的学习目标/任务提示词：只写想学什么、范围或成果，不预设开场白、先讲什么或讲解顺序/节奏" }
                                },
                                "required": ["category", "title", "prompt"]
                            }
                        }
                    }
                }),
            },
            ToolSchema {
                name: "open_teaching_stage".into(),
                description: "严禁在聊天对话框正文直接讲解知识点。交互网页、可操作演示或仿真请直接用 lab_upsert；其余系统讲解、概念推导与例题演示必须调用本工具拉起或切换活动板块（canvas 自由画布 / mindmap 思维导图 / slide 分镜 / math 数学画板 / flashcard 百词斩风格知识小卡）。【按需工具解锁】未进入舞台前，各舞台的写入与 Step 工具暂不出现在当前工具列表中属正常设计；调用本工具后，系统会在同一回合的下一步自动切换模式、注入对应技能并立即解锁该舞台的全部写入工具（canvas→canvas_upsert_card/canvas_connect/stage_point_and_say/commit_step；mindmap→mindmap_upsert_node/stage_point_and_say/commit_step；slide→slide_create_deck/slide_upsert_block/slide_update_frame 等；math→mathboard_upsert/mathboard3d_upsert/stage_point_and_say/commit_step；flashcard→flashcard_create_deck），请直接先调用本工具再继续制作，切勿因当前工具列表暂缺写入工具而放弃开舞台。同一会话已有多份文件时，用户要求“回到/切换到某个舞台或文件”就调用它切换活动文件；切换不会删除原文件，原文件仍保留在会话文件中。`math` 是同时支持 2D 平面、3D 空间和复平面的数学画板：拉起后默认2D，用 mathboard_read / mathboard_upsert / mathboard_remove；需要空间图时 AI 可自主调用 mathboard_set_dimension(mode=\"3d\") 再 mathboard3d_read / mathboard3d_upsert / mathboard3d_remove，并可随时切回2D，两个维度内容分别保留。注意 math 只指数学画板，和 canvas 自由画布不同；不要在 Canvas 里用本工具切换离开画布来画数学图，后台作图用 mathboard_create_file。互动试题仍用专用出题工具并走 exam_create_paper，不要从本工具拉起。切勿在一次新内容里同时生成多种讲解板块。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "stage": { "type": "string", "enum": ["canvas", "mindmap", "slide", "math", "flashcard"], "description": "要拉起的单一讲解板块类型；数学作图/函数图像讲解放选择 math" },
                        "title": { "type": "string", "description": "讲解舞台简短标题（6-16字）" },
                        "reason": { "type": "string", "description": "简短说明为什么选择这种讲解形态" }
                    },
                    "required": ["stage", "reason"]
                }),
            },
            ToolSchema {
                name: "mathboard_read".into(),
                description: "读取当前 2D 数学画板的只读 JSON 摘要：mathBoard.version / title / viewport、objectCount 与 objects（每个对象的 id、kind、label 及全部几何参数）。activeDimension 显示当前舞台维度；复平面用 mathboard_complex_read；当前若是3D请改用 mathboard3d_read 或 mathboard_set_dimension。Canvas后台文件可传 fileId 读取该会话归档画板。任何写入前先用本工具确认已有对象 id 与参数；它不修改任何内容，2D新增/修改用 mathboard_upsert、删除用 mathboard_remove。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "fileId": { "type": "string", "description": "可选：mathboard_create_file 返回的当前会话后台数学文件 id；省略读取活动数学画板。" }
                    }
                }),
            },
            ToolSchema {
                name: "mathboard_upsert".into(),
                description: "仅编辑当前 2D 数学画板的语义内容：新增或按 id 整对象替换 objects（最多200项）。**每项必须是完整几何对象，不是只改样式**：已有 id 也要重传该 kind 的全部几何；唯一例外是 {id,color} 单字段颜色补丁。缺坐标/引用/半径会被后端以 INVALID_MATHBOARD_OBJECT 拒绝（整批不写入），不会假成功。各 kind 必填：point=x,y（有限数字或表达式如 \"a+1\"）或 construct{type,a,b,...}；segment/ray/vector=from,to；line=from,to 或 construct{type,through,line,...}；circle=center 且 radius 或 through（center/through 都填已有点的 id）；polygon=vertices（至少3个点id）；function=expr；slider=name,min,max,step,value；angle=from,vertex,to；measure=metric（distance/slope 用 a,b；area 用 polygon；angle 用 a,vertex,b）。construct.type：point 用 midpoint/intersection/perpendicularFoot/circumcenter；line 用 parallel/perpendicular/perpendicularBisector/angleBisector。引用必须指向已存在或同批新增对象。replace:true 才整体替换数组（空数组清空）。color 取 primary蓝/secondary橙/tertiary黄/error红/muted灰，null清除；不要 red/#hex。先 open_teaching_stage(stage=\"math\")，写入前先 mathboard_read（读回的对象可原样修改后整对象传回）。未改动的旧残缺对象可 mathboard_remove 后重建。viewport/相机/选区/主题不可写，会被拒绝。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "objects": {
                            "type": "array",
                            "maxItems": 200,
                            "description": "要按 id upsert 的 MathBoard 对象数组；每项必须有非空字符串 id 与 kind，其余几何/样式字段见工具描述。",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "id": { "type": "string", "description": "非空且唯一的对象 id。" },
                                    "kind": { "type": "string", "enum": ["point", "segment", "line", "ray", "vector", "circle", "polygon", "function", "slider", "angle", "measure"], "description": "对象类型。新增或整对象更新必填；已有对象仅改 color 可省略（{id,color} 颜色补丁）。" },
                                    "label": { "type": "string" },
                                    "color": { "anyOf": [{ "type": "string", "enum": ["primary", "secondary", "tertiary", "error", "muted"] }, { "type": "null" }], "description": "对象语义色：primary蓝、secondary橙、tertiary黄、error红/警示、muted灰；null可清除恢复默认。" },
                                    "hidden": { "type": "boolean" },
                                    "dashed": { "type": "boolean" },
                                    "strokeWidth": { "type": "number" },
                                    "showValue": { "type": "boolean" },
                                    "fillOpacity": { "type": "number" },
                                    "labelOffset": { "type": "array", "items": { "type": "number" }, "minItems": 2, "maxItems": 2 },
                                    "x": { "anyOf": [{ "type": "number" }, { "type": "string" }], "description": "point 必填：自由点横坐标（数字或表达式）；slider 可选：手柄横坐标数字。" },
                                    "y": { "anyOf": [{ "type": "number" }, { "type": "string" }], "description": "point 必填：自由点纵坐标（数字或表达式）；slider 可选：手柄纵坐标数字。" },
                                    "from": { "type": "string", "description": "segment/ray/vector/line/angle 必填：起点的对象 id。" },
                                    "to": { "type": "string", "description": "segment/ray/vector/line/angle 必填：终点或角的另一边的点 id。" },
                                    "center": { "type": "string", "description": "circle 必填：圆心的点 id。" },
                                    "through": { "type": "string", "description": "circle：圆上一点的 id；与 radius 二选一。" },
                                    "radius": { "anyOf": [{ "type": "number" }, { "type": "string" }], "description": "circle：半径数字或表达式；与 through 二选一。" },
                                    "vertices": { "type": "array", "items": { "type": "string" }, "minItems": 3, "description": "polygon 必填：至少3个顶点的对象 id，按环绕顺序。" },
                                    "expr": { "type": "string", "description": "function 必填：y = f(x) 的右侧表达式，如 \"x^2-1\"。" },
                                    "xMin": { "anyOf": [{ "type": "number" }, { "type": "string" }], "description": "function 可选绘图区左界。" },
                                    "xMax": { "anyOf": [{ "type": "number" }, { "type": "string" }], "description": "function 可选绘图区右界。" },
                                    "name": { "type": "string", "description": "slider 必填：表达式里引用的变量名（字母/下划线开头，不能是 x、y、sin 等保留名）；同一画板不可重名。" },
                                    "min": { "type": "number", "description": "slider 必填最小值。" },
                                    "max": { "type": "number", "description": "slider 必填最大值，须大于 min。" },
                                    "step": { "type": "number", "description": "slider 必填正步长。" },
                                    "value": { "type": "number", "description": "slider 必填当前值，须在 min..max。" },
                                    "vertex": { "type": "string", "description": "angle：角的顶点 id；measure(angle)：顶点 id。" },
                                    "metric": { "type": "string", "enum": ["distance", "slope", "area", "angle"], "description": "measure 必填；按 metric 同时提供相应引用。" },
                                    "a": { "type": "string", "description": "measure/construct 的引用对象 id。" },
                                    "b": { "type": "string", "description": "measure/construct 的引用对象 id。" },
                                    "c": { "type": "string", "description": "circumcenter 的第三个点 id。" },
                                    "polygon": { "type": "string", "description": "measure(metric=area) 必填：被测量的 polygon id。" },
                                    "fixed": { "type": "boolean", "description": "point 可选：固定坐标。" },
                                    "helper": { "type": "boolean", "description": "point 可选：内部辅助点。" },
                                    "construct": {
                                        "type": "object",
                                        "description": "point 的派生构造，或 line 的平行/垂直等构造。对象必须用 type 指定且给齐引用。",
                                        "properties": {
                                            "type": { "type": "string", "enum": ["midpoint", "intersection", "perpendicularFoot", "circumcenter", "parallel", "perpendicular", "perpendicularBisector", "angleBisector"] },
                                            "a": { "type": "string" }, "b": { "type": "string" }, "c": { "type": "string" },
                                            "point": { "type": "string" }, "line": { "type": "string" },
                                            "through": { "type": "string" }, "vertex": { "type": "string" },
                                            "from": { "type": "string" }, "to": { "type": "string" },
                                            "index": { "type": "number" }
                                        },
                                        "required": ["type"]
                                    }
                                },
                                "required": ["id"]
                            }
                        },
                        "replace": { "type": "boolean", "default": false, "description": "true 时用本次 objects 整体替换 objects 数组（可传空数组清空）；false/省略为按 id 增量 upsert。" },
                        "title": { "anyOf": [{ "type": "string" }, { "type": "null" }], "description": "可选：设置数学画板标题（传 null 清除）" },
                        "fileId": { "type": "string", "description": "可选：在 Canvas 中用 mathboard_create_file 创建的后台数学文件 id。带 fileId 时只修改该后台文件，不切换当前舞台；用 mathboard_read(fileId) 先确认对象。" }
                    },
                    "required": ["objects"]
                }),
            },
            ToolSchema {
                name: "mathboard_create_file".into(),
                description: "在 Canvas 舞台为当前会话在后台创建一个不切换舞台的空白 .mathboard 文件（dimension=2d、3d 或 complex），返回 fileId。它不会改变当前画布、活动文件、步骤或选择。随后用 mathboard_upsert（2D）或 mathboard3d_upsert（3D）或 mathboard_complex_upsert（复平面）并传同一 fileId 绘制，完成后调用 canvas_insert_math_image(fileId=...) 把只读数学图插到当前画布。适合边讲画布/知识卡、边在后台生成数学图再嵌入；不要用 study_file_create 切换离开当前画布。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "title": { "type": "string", "description": "1~80字图像标题，也用作唯一 .mathboard 文件名。" },
                        "dimension": { "type": "string", "enum": ["2d","3d","complex"], "default": "2d", "description": "后台数学图维度。" }
                    },
                    "required": ["title"]
                }),
            },
            ToolSchema {
                name: "mathboard_set_dimension".into(),
                description: "复平面用 mode=\"complex\"，切换后用 mathboard_complex_read / mathboard_complex_upsert / mathboard_complex_remove。支持在当前 MathStep 教学中自主切换数学画板的维度（\"2d\" 平面或 \"3d\" 空间）。只改 MathBoardSpec.mode，2D 对象/3D 场景各自保留，不丢内容；3D 首次切换自动建空 scene3d。切到3D后必须用 mathboard3d_read / mathboard3d_upsert / mathboard3d_remove，切回2D用 mathboard_read / mathboard_upsert / mathboard_remove。仅在活动数学画板舞台使用；Canvas后台作图改用 mathboard_create_file。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "mode": { "type": "string", "enum": ["2d","3d","complex"], "description": "目标维度。" }
                    },
                    "required": ["mode"]
                }),
            },
            ToolSchema {
                name: "mathboard_complex_read".into(),
                description: "读取复平面中的对象和视口。先调用 mathboard_set_dimension(mode=\"complex\")，或传同会话 Canvas 后台复平面文件的 fileId。".into(),
                parameters: json!({"type":"object","properties":{"fileId":{"type":"string"}}}),
            },
            ToolSchema {
                name: "mathboard_complex_upsert".into(),
                description: "按 id 写入复平面。复数用 point，x 是实部，y 是虚部，例如 {id:'p',kind:'point',label:'z',x:3,y:4}。用两个点的 id 作 from/to 可画 vector、segment 或 line。圆为 circle，center 是点 id，radius 是半径。其它几何同 mathboard_upsert。已有对象可以仅传 id 和 color 改色。视口只读，replace:true 整体替换，Canvas 后台文件传 fileId。".into(),
                parameters: json!({"type":"object","properties":{
                    "fileId":{"type":"string"},"replace":{"type":"boolean"},
                    "objects":{"type":"array","maxItems":200,"items":{"type":"object","required":["id"],"properties":{
                        "id":{"type":"string"},"kind":{"type":"string"},"label":{"type":"string"},
                        "x":{"type":"number"},"y":{"type":"number"},"from":{"type":"string"},"to":{"type":"string"},
                        "center":{"type":"string"},"radius":{"type":"number"},"color":{"type":"string","enum":["primary","secondary","tertiary","error","muted"]}
                    }}}
                },"required":["objects"]}),
            },
            ToolSchema {
                name: "mathboard_complex_remove".into(),
                description: "从复平面按 id 删除对象和依赖的几何图形。Canvas 后台文件传 fileId。".into(),
                parameters: json!({"type":"object","properties":{"fileId":{"type":"string"},"ids":{"type":"array","items":{"type":"string"},"maxItems":200}},"required":["ids"]}),
            },
            ToolSchema {
                name: "mathboard3d_read".into(),
                description: "读取当前3D数学画板的只读JSON：mathBoard3d.version/title/objects/view、objectCount、activeDimension。先切换 mathboard_set_dimension(mode=\"3d\")，或对 Canvas 后台3D文件传 fileId。view/相机/缩放只读；任何写入前先读，新增/修改用 mathboard3d_upsert、删除用 mathboard3d_remove。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": { "fileId": { "type": "string", "description": "可选：Canvas后台3D数学文件id；省略读取当前活动的3D场景。" } }
                }),
            },
            ToolSchema {
                name: "mathboard3d_upsert".into(),
                description: "仅编辑3D数学画板scene3d.objects（仿照2D的整对象upsert）。objects最多200项；每项必须给完整几何（不能只给label/color等样式；唯一例外 {id,color} 颜色补丁）。point3d/vector3d 必填 x,y,z（数字或表达式）；segment3d 必填 from,to（point3d的id）；slider3d 必填唯一合法变量名name和min,max,step,value；polygon3d 必填vertices（≥3个point3d id）；box3d 必填中心x,y,z与width,depth,height；sphere3d 必填center（点id）与radius；cylinder3d/cone3d 必填center,radius,height；surface3d 必填 z=expr（含x,y的表达式）与xMin,xMax,yMin,yMax（可选resolution 6..48、wireframe）。引用必须存在且是point3d。缺字段/错误引用会以 INVALID_MATHBOARD3D_OBJECT 拒绝整批，不会假成功。replace:true 才整体替换 objects；空数组与 replace:true 清空。color 取 primary/secondary/tertiary/error/muted，null清除。view/相机不可写。教学时先 set_dimension 3d，再每步少量对象、stage_point_and_say、commit_step；Canvas后台文件必须带 fileId 并使用 mathboard_create_file 创建的文件。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "objects": {
                            "type": "array", "maxItems": 200,
                            "description": "要按id整对象upsert的3D对象；每项必须完整。",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "id": { "type": "string" }, "kind": { "type": "string", "enum": ["point3d","segment3d","vector3d","slider3d","polygon3d","box3d","sphere3d","cylinder3d","cone3d","surface3d"] },
                                    "label": { "type": "string" }, "color": { "type": ["string","null"], "enum": ["primary","secondary","tertiary","error","muted",null] },
                                    "hidden": { "type": "boolean" }, "dashed": { "type": "boolean" }, "strokeWidth": { "type": "number" }, "fillOpacity": { "type": "number" },
                                    "labelOffset": { "type": "array", "items": { "type": "number" }, "minItems": 2, "maxItems": 2 },
                                    "x": { "anyOf": [{ "type": "number" }, { "type": "string" }], "description": "point3d/vector3d必填x；box3d必填中心x。" },
                                    "y": { "anyOf": [{ "type": "number" }, { "type": "string" }], "description": "point3d/vector3d必填y；box3d必填中心y。" },
                                    "z": { "anyOf": [{ "type": "number" }, { "type": "string" }], "description": "point3d/vector3d必填z；box3d必填中心z。" },
                                    "from": { "type": "string", "description": "segment3d必填：起点point3d id。" }, "to": { "type": "string", "description": "segment3d必填：终点point3d id。" },
                                    "name": { "type": "string", "description": "slider3d必填：表达式变量名，不可是数学保留名，不能与其它slider重名。" },
                                    "min": { "type": "number" }, "max": { "type": "number" }, "step": { "type": "number" }, "value": { "type": "number" },
                                    "vertices": { "type": "array", "items": { "type": "string" }, "minItems": 3, "description": "polygon3d必填：≥3个point3d id。" },
                                    "width": { "anyOf": [{ "type": "number" }, { "type": "string" }], "description": "box3d必填宽（正值/表达式）。" },
                                    "depth": { "anyOf": [{ "type": "number" }, { "type": "string" }], "description": "box3d必填深。" }, "height": { "anyOf": [{ "type": "number" }, { "type": "string" }], "description": "box3d/cylinder3d/cone3d必填高。" },
                                    "center": { "type": "string", "description": "sphere3d/cylinder3d/cone3d必填：中心或底面圆心的point3d id。" },
                                    "radius": { "anyOf": [{ "type": "number" }, { "type": "string" }], "description": "sphere3d/cylinder3d/cone3d必填半径（正值/表达式）。" },
                                    "expr": { "type": "string", "description": "surface3d必填：z=f(x,y)右侧表达式，如 \"x^2-y^2\"；可用数学函数与 slider 参数。" },
                                    "xMin": { "anyOf": [{ "type": "number" }, { "type": "string" }], "description": "surface3d必填x下界。" }, "xMax": { "anyOf": [{ "type": "number" }, { "type": "string" }], "description": "surface3d必填x上界。" },
                                    "yMin": { "anyOf": [{ "type": "number" }, { "type": "string" }], "description": "surface3d必填y下界。" }, "yMax": { "anyOf": [{ "type": "number" }, { "type": "string" }], "description": "surface3d必填y上界。" },
                                    "resolution": { "type": "integer", "minimum": 6, "maximum": 48, "description": "surface3d可选网格分辨率。" }, "wireframe": { "type": "boolean", "description": "surface3d可选线框。" }
                                },
                                "required": ["id"],
                                "anyOf": [{ "required": ["kind"] }, { "required": ["color"] }]
                            }
                        },
                        "replace": { "type": "boolean", "default": false, "description": "true整体替换；false按id增量。" },
                        "title": { "type": ["string","null"], "description": "可选设置画板标题；null清除。" },
                        "fileId": { "type": "string", "description": "可选：Canvas后台3D文件id；带此字段不会切舞台，完成后 canvas_insert_math_image(fileId)。" }
                    },
                    "required": ["objects"]
                }),
            },
            ToolSchema {
                name: "mathboard3d_remove".into(),
                description: "从3D数学画板删除ids指定的对象（单次≤200）。会自动连带删除直接/间接引用被删point3d的segment3d、polygon3d、sphere3d、cylinder3d、cone3d，返回连带id和剩余对象；不存在的id忽略并说明。不修改2D对象。教学时切到3D并先mathboard3d_read；Canvas后台文件传同一fileId。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "ids": { "type": "array", "items": { "type": "string" }, "maxItems": 200 },
                        "fileId": { "type": "string", "description": "可选：Canvas后台3D数学文件id。" }
                    },
                    "required": ["ids"]
                }),
            },
            ToolSchema {
                name: "mathboard_remove".into(),
                description: "从数学画板删除指定 id 的对象（ids 为非空字符串数组，单次最多 200 个）。删除会自动连带删除所有直接或间接引用被删对象的依赖对象（如引用了被删点的线、圆、多边形、角），避免悬空引用；返回内容会列明连带删除的 id 与剩余对象。找不到的 id 会被忽略并在结果中说明。删除后前端立即刷新；之后修改前请重新 mathboard_read，并按单步节奏讲解/commit_step。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "ids": {
                            "type": "array",
                            "items": { "type": "string" },
                            "maxItems": 200,
                            "description": "要删除的对象 id 列表"
                        },
                        "fileId": { "type": "string", "description": "可选：Canvas后台2D数学文件id（来自 mathboard_create_file）；只删除该后台文件内的对象。" }
                    },
                    "required": ["ids"]
                }),
            },
            ToolSchema {
                name: "canvas_upsert_card".into(),
                description: "在自由画布上创建或更新一张知识卡（note 普通笔记；clip 摘录与 live 自测都是笔记卡的子卡类型，仍沿用兼容 kind，不另设独立创建入口）/mindmap/slide-stage。每个 Step 围绕一个知识组可新建 1~6 张短而聚焦的卡片，内容长就拆成多张（每次用不同 id）。**连线是知识卡创建的必需部分**：每张新建卡（除空白画布的第一张根卡外）都必须在同一次调用传 `connectFrom=已存在的源卡id`（建议同时传 `linkLabel` 简述关系），自动生成 source→新卡 的边；如需其他方向/多条关系再用 `canvas_connect` 补边。只在更新标题/正文时省略 connectFrom。全部卡都连接并用 stage_point_and_say 逐张讲完后，只调用一次 commit_step；任何新卡仍孤立会被【知识卡连线护栏】拒绝提交。传已有 id 是更新，不占新增名额。`markdown` 支持完整 Markdown 与 `$LaTeX$` 公式，并可内嵌 ```flowchart（Mermaid 流程图）或 ```chart（JSON 图表）围栏块直接渲染图形。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "id": { "type": "string", "description": "卡片唯一 ID（如 step-node-4）" },
                        "kind": { "type": "string", "enum": ["note", "clip", "mindmap", "slide-stage", "live", "text", "image"] },
                        "title": { "type": "string" },
                        "markdown": { "type": "string", "description": format!("卡片正文，支持 Markdown、$行内$ 与 $$块级$$。{DIAGRAM_GUIDE}") },
                        "x": { "type": "number" },
                        "y": { "type": "number" },
                        "connectFrom": { "type": "string", "description": "必填（新建卡且画布已有卡时）：已存在的源卡 id。写卡的同时原子创建 source→本卡 的有向边；源卡不存在则整次写入被拒绝，不消耗卡片额度。更新已有卡时可省略。" },
                        "linkLabel": { "type": "string", "description": "可选：与 connectFrom 同时使用，写在这条关系边上的简短推演关系（如“由定义推出”“特例”“逆否”）。" }
                    },
                    "required": ["id", "title", "markdown"]
                }),
            },
            ToolSchema {
                name: "markdown_note_upsert".into(),
                description: "创建或更新当前会话的 Markdown 笔记（GFM、$...$、$$...$$），默认整体替换或 mode=\"append\" 追加；写入后即时刷新。仅用于沉淀讲义与笔记，严禁写完笔记后在聊天正文替代讲解舞台直接授课。图表围栏格式见 markdown 参数说明。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "noteId": { "type": "string", "description": "可选：要更新的笔记 ID。省略时依次使用当前活跃笔记（activeNoteId）或当前会话的第一篇笔记；传入不存在的 ID 时不改动其他笔记。" },
                        "fileName": { "type": "string", "description": "可选：笔记文件名（自动补全 .md 后缀）。当前会话没有可更新的笔记时会用它在笔记舞台新建一篇；更新已有笔记时传入则重命名该笔记。" },
                        "markdown": { "type": "string", "description": format!("要写入的完整 Markdown 正文，支持 GFM 与 $...$ / $$...$$。{DIAGRAM_GUIDE}") },
                        "mode": { "type": "string", "enum": ["replace", "append"], "default": "replace", "description": "写入方式：replace（默认，用 markdown 整体替换原笔记正文）或 append（在原文末尾追加，使用空行分隔段落）。" }
                    },
                    "required": ["markdown"]
                }),
            },
            ToolSchema {
                name: "canvas_insert_math_image".into(),
                description: "把当前学习会话中已经绘制好的2D、3D 或复平面数学画板以文件名引用方式插入当前画布，卡片只保存引用、不复制源码，3D卡显示只读空间图并支持调整大小。必须先处于画布舞台（open_teaching_stage(stage=\"canvas\")或已在Canvas）。推荐流程：Canvas中 mathboard_create_file(title,dimension:\"2d\"|\"3d\") → 用 mathboard_upsert 或 mathboard3d_upsert 带 fileId 在后台绘制（期间不切换画布）→ 本工具带 fileId 插入。也可省略fileId使用当前会话活动数学文件。由舞台动作层校验，不要手写 mathboard fence、viewport、view 或坐标JSON。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "fileId": { "type": "string", "description": "可选：同一会话的数学画板文件 id；省略使用当前数学画板" }
                    },
                    "additionalProperties": false
                }),
            },
            ToolSchema {
                name: "canvas_connect".into(),
                description: "在画布两张已存在知识卡之间绘制/更新有向推演连线 source→target。每张新知识卡都必须至少接入一条边；创建时若漏传 canvas_upsert_card.connectFrom，请在 commit_step 前调用本工具补齐（按讲解顺序连接，可用 label 写明关系，分支卡连到它依据的卡）。source=target 或任一端不存在时拒绝且不写边；commit_step 的【知识卡连线护栏】会列出仍未连接的新卡。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "id": { "type": "string" },
                        "source": { "type": "string" },
                        "target": { "type": "string" },
                        "label": { "type": "string" },
                        "highlighted": { "type": "boolean" }
                    },
                    "required": ["source", "target"]
                }),
            },
            ToolSchema {
                name: "mindmap_upsert_node".into(),
                description: "向当前思维导图新增或更新一个子节点。新增时 id 必须是全树唯一的新 id（绝不能复用根节点 id 如 mm-root）；已有 id 只有在它是 parentId 的直接子节点时才可更新。id 冲突或父节点不存在会报错且不修改导图。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "parentId": { "type": "string", "description": "已存在的父节点 ID（根节点通常为 mm-root；不确定时先 stage_read_mindmap）" },
                        "id": { "type": "string", "description": "节点 ID。新增时必须与根和所有已有节点都不同（如 mm-ch1）；仅当是本父节点的直接子节点时用于更新，不能把已有 id 挪到另一个父节点下" },
                        "text": { "type": "string" },
                        "note": { "type": "string" },
                        "imageUrl": { "type": ["string", "null"], "description": "可选配图：http(s) 图片地址或 png/jpeg/webp/gif data URL；省略保留原图，传 null 移除" }
                    },
                    "required": ["parentId", "id", "text"]
                }),
            },
            ToolSchema {
                name: "mindmap_move_node".into(),
                description: "移动思维导图里已有的节点及其整个子树到另一个父节点下面（不复制节点、id 不变、原有内容与子节点全保留）。不能移动根节点，也不能移到自身或自身后代下面形成环。可选 index 指定插入到新父节点的第几个子节点（0 起，省略=末尾；越界会夹到末尾）。这是编辑不是新增，不占本步“只新增 1 个节点”的配额，也不允许用来绕过已有节点更新限制。移动后请用 stage_read_mindmap 查看新结构再继续讲解。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "nodeId": { "type": "string", "description": "要移动的已有节点 id（不能是根节点）" },
                        "newParentId": { "type": "string", "description": "新父节点 id，必须存在且不能是 nodeId 自身或它的后代" },
                        "index": { "type": "integer", "minimum": 0, "description": "可选：移动到新父节点的 children 的 0 起位置；省略则追加到末尾" }
                    },
                    "required": ["nodeId", "newParentId"]
                }),
            },
            ToolSchema {
                name: "mindmap_delete_node".into(),
                description: "删除思维导图里已有的一个节点及其整个子树（不会把子节点上提）。不能删除根节点；只影响当前导图的节点树，不会删除聊天消息、笔记或历史 Step。删除后会重新读取导图，不要重复删除同一个 id。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "nodeId": { "type": "string", "description": "要删除的已有节点 id（不能是根节点）；其后代一起删除" }
                    },
                    "required": ["nodeId"]
                }),
            },
            ToolSchema {
                name: "slide_create_deck".into(),
                description: "备课阶段一次性设计并保存整套多页 PPT，每页仅用 frames[].stepNarration 提供对应的 Step 讲稿。系统不会自动重排坐标，请亲自精确规划每页 1920x1080 逻辑画布内所有元素块的 x、y、width、height（严禁重叠，留足安全边距）。一次提交全部页面，系统从每页标题和 stepNarration 建立对应 Step，全部检查完毕后从第一页开讲。不逐页提交，不再调用 slide_prepare_steps。用 animations 按 Step 讲稿句序让文字进入，禁止为逐条显示拆分 Step。页 id 和块 id 在整套内保持唯一。文字、形状和标注用 text + style，表格用 table 的 headers/rows，学习资料插图用 image 的 materialId。图表和流程图用 text.markdown 的 chart 和 flowchart 围栏。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "theme": theme_schema(),
                        "title": { "type": "string", "description": "整套 PPT 演示文稿标题" },
                        "nextSuggestions": {"type":"array","items":{"type":"string"},"maxItems":3,"description":"最后一页的延伸主题"},
                        "frames": {
                            "type": "array",
                            "description": "完整的幻灯片页面列表（建议 4~7 页：封面/目标、核心概念/公式、对比表格/直觉、例题演练、总结）",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "id": { "type": "string", "description": "页面唯一 ID（如 frame-1）" },
                                    "title": { "type": "string", "description": "本页标题" },
                                    "stepSummary": {"type":"string","description":"本页 Step 摘要，默认使用页标题"},
                                    "targetBlockId": {"type":"string","description":"本页 Step 的焦点块 id，省略时聚焦整页"},
                                    "transition": slide_transition_schema(),
                                    "animations": slide_animations_schema(),
                                    "stepNarration": { "type": "string", "description": "本页唯一的 Step 讲稿（建议 120~260 字；面向上课展示，数学符号/公式用标准 `$...$`/`$$...$$` 保留，不做 TTS 口语转写；写清逻辑、直觉与易错点，勿留空或占位）" },
                                    "blocks": {
                                        "type": "array",
                                        "items": {
                                            "type": "object",
                                            "properties": {
                                                "id": { "type": "string", "description": "元素块唯一 ID，可用本页 targetBlockId 指向它" },
                                                "kind": { "type": "string", "enum": ["text", "table", "callout", "image"] },
                                                "style": slide_style_schema(),
                                                "fontScale":{"type":"number","minimum":0.7,"maximum":1.5},
                                                "revealOrder":{"type":"integer","minimum":0},
                                                "revealEffect":{"type":"string","enum":["fade","rise","wipe","zoom"]},
                                                "caption":{"type":"string"},
                                                "materialId":{"type":"string","description":"当前笔记本学习资料中图片的精确 id，替代 src。由 stage_read_slides 返回。"},
                                                "x": { "type": "number", "description": "1920x1080 左上角 X（建议 >= 72）" },
                                                "y": { "type": "number", "description": "1920x1080 左上角 Y（建议 >= 48）" },
                                                "width": { "type": "number", "description": "宽度（x + width <= 1848）" },
                                                "height": { "type": "number", "description": "高度（y + height <= 1020）" },
                                                "markdown": { "type": "string", "description": "kind=text 时的 Markdown / LaTeX 正文" },
                                                "headers": { "type": "array", "items": { "type": "string" }, "description": "kind=table 时的表头" },
                                                "rows": { "type": "array", "items": { "type": "array", "items": { "type": "string" } }, "description": "kind=table 时的行数据" },
                                                "title": { "type": "string", "description": "kind=callout 的标题或 kind=image 的图注" },
                                                "body": { "type": "string", "description": "kind=callout 的 Markdown/LaTeX 正文" },
                                                "tone": { "type": "string", "enum": ["amber", "cobalt", "emerald", "rose"] },
                                                "src": { "type": "string", "description": "kind=image 的图片 URL" }
                                            },
                                            "required": ["id", "kind", "x", "y", "width", "height"]
                                        }
                                    }
                                },
                                "required": ["title", "blocks", "stepNarration"]
                            }
                        }
                    },
                    "required": ["title", "frames"]
                }),
            },
            ToolSchema {
                name: "slide_prepare_steps".into(),
                description: "仅用于已有课件。先 stage_read_slides，按 frameId 一次提供缺少的 Step 讲稿。已有 Step 省略时沿用原稿。系统按页序建立全部 Step，保留页面和动画。slide_create_deck 已含此功能。".into(),
                parameters: json!({"type":"object","properties":{
                    "steps":{"type":"array","items":{"type":"object","properties":{
                        "frameId":{"type":"string"},"stepNarration":{"type":"string","description":"对应页面的 Step 讲稿"}
                    },"required":["frameId","stepNarration"],"additionalProperties":false}}
                },"additionalProperties":false}),
            },
            ToolSchema {
                name: "slide_upsert_block".into(),
                description: format!("对已定稿 Slide 的单个块新增或精修（text/table/callout/image），严格执行传入的 x/y/width/height，新增须给完整字段并避免重叠。先 stage_read_slides 查 id，修改同类块时省略的几何、样式和正文保持不变。传入 animations 将替换本页全部动画，空数组清空，省略保留。transition 控制转场。text.markdown 支持 GFM、$LaTeX$；图表块建议至少 820×420。{DIAGRAM_GUIDE}"),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "frameIndex": { "type": "integer", "description": "从 0 开始的幻灯片页索引" },
                        "frameId": {"type":"string"},
                        "frameTitle": { "type": "string", "description": "可选：更新当前页标题" },
                        "blockId": { "type": "string" },
                        "kind": { "type": "string", "enum": ["text", "table", "callout", "image"] },
                        "style": slide_style_schema(),
                        "fontScale":{"type":"number","minimum":0.7,"maximum":1.5},
                        "revealOrder":{"type":"integer","minimum":0},
                        "revealEffect":{"type":"string","enum":["fade","rise","wipe","zoom"]},
                        "caption":{"type":"string"},
                        "materialId":{"type":"string","description":"当前笔记本学习资料中图片的精确 id，替代 src。由 stage_read_slides 返回。"},
                        "x": { "type": "number" },
                        "y": { "type": "number" },
                        "width": { "type": "number" },
                        "height": { "type": "number" },
                        "animations": slide_animations_schema(),
                        "transition": slide_transition_schema(),
                        "markdown": { "type": "string" },
                        "headers": { "type": "array", "items": { "type": "string" } },
                        "rows": { "type": "array", "items": { "type": "array", "items": { "type": "string" } } },
                        "title": { "type": "string" },
                        "body": { "type": "string" },
                        "tone": { "type": "string", "enum": ["amber", "cobalt", "emerald", "rose"] },
                        "src": { "type": "string" }
                    },
                    "required": ["blockId", "kind"]
                }),
            },
            ToolSchema {
                name: "slide_update_frame".into(),
                description: "修改现有幻灯片的页面标题、整套标题、主题、切换效果或已有 Step 的讲稿。改稿用 stepNarration，若影响动画句序可同时传完整 animations。blockOrder 按底层到顶层传本页全部块 id。swapWithFrameId 交换两张草稿页或两张已讲解页，已有 Step 随页互换。先 stage_read_slides 核对页 id 和从 0 开始的索引。".into(),
                parameters: json!({"type":"object","required":["frameIndex","frameId"],"properties":{
                    "frameIndex":{"type":"integer","minimum":0},"frameId":{"type":"string"},
                    "frameTitle":{"type":"string"},"deckTitle":{"type":"string"},"theme":theme_schema(),
                    "transition":slide_transition_schema(),"swapWithFrameId":{"type":"string"},
                    "stepNarration":{"type":"string","description":"修改本页已有 Step 的讲稿，省略则保留"},
                    "animations":slide_animations_schema(),
                    "blockOrder":{"type":"array","items":{"type":"string"}}
                }}),
            },
            ToolSchema {
                name: "slide_remove_block".into(),
                description: "从指定幻灯片删除一个对象及其关联动画，保留页面和讲稿。先 stage_read_slides 核对 frameId、frameIndex 和 blockId。".into(),
                parameters: json!({"type":"object","required":["frameIndex","frameId","blockId"],"properties":{
                    "frameIndex":{"type":"integer","minimum":0},"frameId":{"type":"string"},"blockId":{"type":"string"}
                }}),
            },
            ToolSchema {
                name: "slide_set_frame_animations".into(),
                description: "只修改一页的动画顺序和触发方式。先用 stage_read_slides 查当前页与块 id。按播放顺序传完整 animations 数组，空数组清空。文字分批进入请用 sentence 绑定本页 Step 讲稿的第几句，每页始终只有一个 Step。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "frameIndex": { "type": "integer", "minimum": 0, "description":"从 0 开始的页索引" },
                        "frameId": { "type": "string", "description":"可选，核对重排后的页面 id" },
                        "animations": slide_animations_schema()
                    },
                    "required": ["frameIndex", "animations"]
                }),
            },
            ToolSchema {
                name: "stage_point_and_say".into(),
                description: "设置鲸鱼焦点与讲解气泡的唯一入口：targetCardId 必填，指当前对象，bubble 写 120~260 字面向学生的正式教学讲稿（供界面展示，不是给 TTS 的读稿）。正常使用数学语言、符号、公式和推导，变量/运算/上下标/等式等必须写成标准 Markdown/LaTeX 行内 `$...$` 或块级 `$$...$$`，例如 `$a_{ij}$`、`$(-1)^{i+j}M_{ij}$`、`$\\sum_{p\\in S_n}\\operatorname{sgn}(p)a_{1p_1}\\cdots a_{np_n}$`；用中文书面讲解含义、直觉、因果与易错点。绝对不要为了朗读把公式改写成纯汉字、把数字写成汉字或省略符号，也不要输出 TTS 读稿。系统会在展示之外单独把原讲稿转换成朗读稿，模型不要代做。同一步可按讲稿分段多次调用，每次指向对应对象；画布本步新建多张卡时，每张新卡都必须至少有一次 targetCardId=该卡id 的讲解，绝不可全部填同一个 id；最后只提交一次 commit_step，提交前必须有有效 bubble。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "targetCardId": { "type": "string", "description": "必填焦点对象 id：卡/导图节点/数学对象/Slide blockId；多张新卡逐张填写各自 id" },
                        "pose": {
                            "type": "string",
                            "enum": ["explaining", "thinking", "caution", "celebrating", "idle", "writing", "handover", "curious"]
                        },
                        "bubble": { "type": "string", "description": "该段 120~260 字正式教学讲稿（UI 展示）：数学内容用标准 `$...$`/`$$...$$`，保留符号与公式，不做 TTS 口语转写，不含过程铺垫/HTML" }
                    },
                    "required": ["targetCardId", "pose", "bubble"]
                }),
            },
            ToolSchema {
                name: "stage_trace_path".into(),
                description: "高亮并播放指定有向连线的动态流动路径。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "edgeId": { "type": "string" }
                    },
                    "required": ["edgeId"]
                }),
            },
            ToolSchema {
                name: "stage_focus_camera".into(),
                description: "平滑推拉镜头聚焦到画布上的某张卡片。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "targetCardId": { "type": "string" }
                    },
                    "required": ["targetCardId"]
                }),
            },
            ToolSchema {
                name: "commit_step".into(),
                description: "提交当前 Step 快照并暂停；提交前须经 stage_point_and_say 或可选 bubble 提供有效讲解。导图新增节点时焦点与 summary/bubble 只能对应那一个节点。本节全部讲完传 isFinal: true 并给 nextSuggestions；每步只提交一次，由本工具还回控制权。教学支线每回合只提交一个 Step，且第一个 Step 必须 isFinal:false（至少还需一个后续 Step；首步提前传 true 也会被系统纠正且建议清空），之后再按学习者手动下一步逐步提交。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "summary": { "type": "string", "description": "本步的简短标题（6~16字）；导图只概括本步唯一节点，不要写「A与B」式合并标题" },
                        "targetCardId": { "type": "string", "description": "焦点锚定目标 ID：画布卡片 id / 导图节点 id / Slide 页 id 或本页唯一 blockId" },
                        "bubble": { "type": "string", "description": "可选：本步 120~260 字正式教学讲稿（UI 展示）；数学公式/符号保留标准 `$...$`/`$$...$$`，不要写成 TTS 读稿或纯汉字转写，不含过程铺垫/工具汇报；若本轮已调用 stage_point_and_say，则以其充实的 bubble 为准" },
                        "pose": {
                            "type": "string",
                            "enum": ["explaining", "caution", "celebrating", "writing", "curious"]
                        },
                        "isFinal": {
                            "type": "boolean",
                            "description": "本节是否已全部讲完并结束；还有后续则 false（默认 false）。教学支线首步必须 false，至少经过一个后续 Step 才可结束；首个 true 会被系统纠正。"
                        },
                        "nextSuggestions": {
                            "type": "array",
                            "items": { "type": "string" },
                            "description": "isFinal 时可选建议 1~3 条（每条 ≤16 字）。"
                        }
                    },
                    "required": ["summary"]
                }),
            },
            ToolSchema {
                name: "move_step".into(),
                description: "移动当前文件（active file）中已有的一个 Step 快照到新位置，并把所有 stepIndex 重排为连续的 1..n。原 Step 的 summary、focus/口播、mindmap 快照与 isFinal 随快照一起移动；不产生新 Step，也不改聊天消息。用于重排教学顺序。要移动时用现有 stepIndex（1 起）和 newIndex（1 起，当前文件范围内）；不存在的 Step 会报错且不修改。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "stepIndex": { "type": "integer", "minimum": 1, "description": "要移动的已有 Step 的 stepIndex（1 起）" },
                        "newIndex": { "type": "integer", "minimum": 1, "description": "目标位置（1 起，必须在当前文件现有 Step 范围内）；移动后其余 Step 自动重排" }
                    },
                    "required": ["stepIndex", "newIndex"]
                }),
            },
            ToolSchema {
                name: "delete_step".into(),
                description: "删除当前文件（active file）中已有的一个 Step 快照，并把剩余 stepIndex 重排为连续的 1..n。不会删除聊天消息、画布卡片、导图节点或笔记；如果需要保留内容，请先确认删的是正确的 stepIndex。不存在或 index 非法会报错且不修改。此操作会留下其他步骤与当前活动 Step 的编号变化，可能影响当前显示的 Step，操作后请重新读取状态。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "stepIndex": { "type": "integer", "minimum": 1, "description": "要删除的已有 Step 的 stepIndex（1 起）" }
                    },
                    "required": ["stepIndex"]
                }),
            },
            ToolSchema {
                name: "stage_read_steps".into(),
                description: "只读：列出当前 active file 的全部已提交 Step（stepIndex、summary、targetCardId、isFinal、nextSuggestions、createdAt）。在调用 move_step / delete_step 前先用本工具确认要编辑的 stepIndex；编辑后也用它复核重排结果。不要用它修改内容。".into(),
                parameters: json!({ "type": "object", "properties": {}, "additionalProperties": false }),
            },
            ToolSchema {
                name: "study_file_create".into(),
                description: "为不同主题在当前学习会话中新建并切换到一份同类型独立空白文件（画布/导图/数学画板/幻灯片/知识小卡；沿用当前活动舞台类型）。同一主题补充/修改才复用原文件；若用户要求的是不同主题、并且现有文件的主题不同，绝不复用旧文件，调用本工具并传入清晰 title。原文件含其 Step 会完整归档，绝不会删除、覆盖或合并；新文件有全新 fileId，后续写工具只作用于它。要新建其它类型，先用 open_teaching_stage 进入对应类型。Markdown 笔记用 markdown_note_upsert(noteId=...) 并按主题新建 noteId。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "title": { "type": "string", "description": "新文件的独立主题名（1~80字），用于文件名和初始导图根/幻灯片标题；不要写成“继续下一步”" }
                    },
                    "required": ["title"],
                    "additionalProperties": false
                }),
            },
            ToolSchema {
                name: "study_file_select".into(),
                description: "切换当前活跃舞台中的活动文件到同一会话的另一份同类型文件（同类型可有多份画布/导图/画板/幻灯片/知识小卡，均不删除）。必须先阅读上下文“当前会话文件目录”的 fileId：当前舞台是 canvas 时只能选 canvas 文件；要编辑另一类型的文件，先调用 open_teaching_stage 切到该类型，再调用本工具选具体文件。Markdown 笔记不用本工具，改用 markdown_note_upsert 的 noteId。切换不会改变当前舞台类型，后续该类文件工具只作用于新文件；不要混用旧文件 id。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "fileId": { "type": "string", "description": "要从“当前会话文件目录”选择的同类型文件 id（例如 sf-...）" }
                    },
                    "required": ["fileId"],
                    "additionalProperties": false
                }),
            },
            ToolSchema {
                name: "handover_control".into(),
                description: "在关键推导/苏格拉底反问演练节点停驻并交出控制权，暂停预取；可附带多道引导问题（questions）自动弹出多行作答模态框，等待学生提交思考后再追问点拨。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "summary": { "type": "string" },
                        "title": { "type": "string", "description": "可选：苏格拉底作答模态框标题" },
                        "targetCardId": { "type": "string" },
                        "prompt": { "type": "string", "description": "给用户的总引导说明或单道核心反问" },
                        "questions": {
                            "type": "array",
                            "description": "可选：1~5 道递进式苏格拉底思考题（将弹出多题多行作答模态框）",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "id": { "type": "string" },
                                    "question": { "type": "string", "description": "题干（支持 $LaTeX$）" },
                                    "hint": { "type": "string", "description": "可选：默认折叠的启发线索" },
                                    "placeholder": { "type": "string", "description": "可选：多行输入框提示语" },
                                    "options": {
                                        "type": "array",
                                        "items": {
                                            "type": "object",
                                            "properties": {
                                                "label": { "type": "string" },
                                                "description": { "type": "string" }
                                            },
                                            "required": ["label"]
                                        }
                                    },
                                    "allowMultiple": { "type": "boolean" }
                                },
                                "required": ["question"]
                            }
                        }
                    },
                    "required": ["summary", "prompt"]
                }),
            },
            ToolSchema {
                name: "skill".into(),
                description: "按需读取可用 Skill 技能的完整指令内容（渐进披露）。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "name": { "type": "string", "description": "kebab-case 技能名称" }
                    },
                    "required": ["name"]
                }),
            },
            ToolSchema {
                name: "web_search".into(),
                description: "联网检索权威资料、论文、技术文档与最新知识（支持 DeepSeek Search 与 AnySearch 免 Key 匿名搜索，始终可用），返回标题、摘要与链接。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "query": { "type": "string", "description": "精准搜索关键词" },
                        "maxResults": { "type": "integer", "description": "返回条数（1~10，默认 6）" },
                        "tag": { "type": "string", "description": "可选：AnySearch 垂类标签（如 code.doc、academic、finance.quote）" }
                    },
                    "required": ["query"]
                }),
            },
            ToolSchema {
                name: "web_fetch".into(),
                description: "抓取指定公开网页的 Markdown/纯文本正文内容用于核查与摘录。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "url": { "type": "string", "description": "要抓取的 HTTP(S) 完整 URL" }
                    },
                    "required": ["url"]
                }),
            },
            ToolSchema {
                name: "read_study_file".into(),
                description: "读取当前笔记本已导入的学习资料文件（支持按 sourceId 或文件名读取完整文本或指定行范围；若目标为 PDF 会同时返回总页数，含公式、图表或扫描图片时请搭配 `read_pdf_pages` 截图视觉精读）。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "sourceId": { "type": "string", "description": "资料 ID 或文件名关键词" },
                        "offsetLine": { "type": "integer", "description": "起始行号（从 1 开始，默认 1）" },
                        "limitLines": { "type": "integer", "description": "最多读取行数（默认 200，最大 600）" }
                    },
                    "required": ["sourceId"]
                }),
            },
            ToolSchema {
                name: "read_pdf_pages".into(),
                description: "将笔记本中已导入的 PDF 学习资料按指定页码渲染为高清截图并返回给模型直接识图阅读（完美解决扫描件、数学公式、图表、电路图、多栏论文排版无法纯文本提取的问题，每次最多读取 4 页）。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "sourceId": { "type": "string", "description": "PDF 资料的 sourceId 或文件名关键词" },
                        "pages": {
                            "type": "array",
                            "items": { "type": "integer", "minimum": 1 },
                            "description": "要截图读取的 1-based 页码列表（例如 [1, 2]，单次最多 4 页，默认 [1]）"
                        }
                    },
                    "required": ["sourceId"]
                }),
            },
            ToolSchema {
                name: "run_python".into(),
        description: "执行 Python 3 代码：桌面端调用系统 Python（标准库完整）；Android 端使用应用内置 RustPython 0.6（Python 3.14 alpha，提供 math/statistics/json/re/itertools/collections/datetime、os/pathlib/文件读写、traceback、ssl 等大部分标准库）。Android 当前工作目录是当前笔记本工作区，可用相对路径读写文件；sqlite3、numpy 及其他第三方/C 扩展包仍不支持。请用 print() 输出结果；单次超时会丢弃并重建解释器；内置运行不是沙箱，文件与网络访问仍受 App 权限限制。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "code": { "type": "string", "description": "要执行的 Python 3 代码（使用 print() 输出结果）" },
                        "timeoutSecs": { "type": "integer", "description": "超时秒数（2~60，默认 20）" }
                    },
                    "required": ["code"]
                }),
            },
            ToolSchema {
                name: "run_command".into(),
                description: "在当前笔记本本地工作区内执行 shell 命令（如运行 Python/Node 数值验证、统计分析或检索本地学习文件）。命令会经过基于命令字符串的启发式审批策略检查（不是 OS 沙箱）；破坏性、越界或策略要求确认的命令将被拦截并等待用户逐次确认。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "command": { "type": "string", "description": "要执行的 shell 命令（Windows 下由 PowerShell 执行，Unix 下由 sh 执行）" },
                        "cwd": { "type": "string", "description": "可选：工作目录路径（留空默认在当前笔记本 Vault 工作区内执行）" },
                        "timeoutSecs": { "type": "integer", "description": "超时秒数（5~60，默认 25）" }
                    },
                    "required": ["command"]
                }),
            },
            ToolSchema {
                name: "ask_user".into(),
                description: "向学习者发起临时随堂提问/检查理解（单题或多题模态框，支持多行推理输入），并暂停等待学习者当场作答；这类临时提问只用于当前会话互动，不写入也不计入「试题集」。苏格拉底演练、选择下一步、临时诊断优先传 `mode: \"socratic\"` 与 `questions: [...]`。如果用户明确要求正式出题/出卷/学习小测/总结测验，绝不能拿本工具代替，应改调 `exam_create_paper` 收入「试题集」。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "title": { "type": "string", "description": "可选：弹窗标题（如：特征值直觉三连问）" },
                        "mode": { "type": "string", "enum": ["socratic", "choice"], "description": "socratic 强制弹出多行苏格拉底模态框；choice 为单题轻量选项" },
                        "question": { "type": "string", "description": "单题提问文本（支持 $LaTeX$；若已传 questions 可省略）" },
                        "options": {
                            "type": "array",
                            "description": "单题模式的 2~4 个可点击选项（苏格拉底开放题可留空）",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "label": { "type": "string", "description": "选项主标题（简短有力）" },
                                    "description": { "type": "string", "description": "可选：补充说明" }
                                },
                                "required": ["label"]
                            }
                        },
                        "questions": {
                            "type": "array",
                            "description": "多题列表（1~6 题），每题支持独立题干、可选启发提示 hint、可选选项 options 与多行推理输入框",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "id": { "type": "string" },
                                    "question": { "type": "string", "description": "本题题干（支持 $LaTeX$）" },
                                    "hint": { "type": "string", "description": "可选：默认折叠的启发式提示，学生卡壳时可点开" },
                                    "placeholder": { "type": "string", "description": "可选：多行作答框占位提示" },
                                    "options": {
                                        "type": "array",
                                        "items": {
                                            "type": "object",
                                            "properties": {
                                                "label": { "type": "string" },
                                                "description": { "type": "string" }
                                            },
                                            "required": ["label"]
                                        }
                                    },
                                    "allowMultiple": { "type": "boolean" },
                                    "allowCustom": { "type": "boolean" }
                                },
                                "required": ["question"]
                            }
                        },
                        "allowMultiple": { "type": "boolean", "description": "单题模式是否允许多选（默认 false）" },
                        "allowCustom": { "type": "boolean", "description": "是否允许用户输入自定义多行答案（默认 true）" },
                        "targetCardId": { "type": "string", "description": "可选：讲解舞台中需要锚定的卡片/节点/Slide 块 ID" }
                    }
                }),
            },
            ToolSchema {
                name: "exam_create_paper".into(),
                description: "命制一套完整可互动的测验/考试试卷并收入本笔记本共享的「试题集」（不占用讲解舞台；支持 single-choice 单选、multi-choice 多选、true-false 判断、fill-blank 填空、short-answer 简答/证明，全部支持 Markdown 与 $LaTeX$）。只要用户明确要求出题/小测/考考我，或要求总结题、章节/知识点学习小测、巩固测验，就调用本工具生成完整试卷并进「试题集」；任何讲解模式及 Step 追问分支都可用。临时随堂检查才用 ask_user 模态框，不计入试题集；不要在正文里用 Markdown 列表代替本工具正式命题。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "title": { "type": "string", "description": "试卷标题" },
                        "subtitle": { "type": "string", "description": "试卷副标题/考察范围说明" },
                        "durationMinutes": { "type": "integer", "description": "建议作答时长（分钟，默认 30）" },
                        "sourceSessionId": { "type": "string", "description": "可选：若试卷来源于已有学习会话则传入对应 sessionId；学习管家出卷不要新建会话" },
                        "questions": {
                            "type": "array",
                            "description": "完整试题列表（建议 5~10 题）",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "id": { "type": "string" },
                                    "kind": { "type": "string", "enum": ["single-choice", "multi-choice", "true-false", "fill-blank", "short-answer"] },
                                    "stem": { "type": "string", "description": "题干（支持 Markdown / $LaTeX$）" },
                                    "options": { "type": "array", "items": { "type": "string" }, "description": "选择/判断题选项列表（如 [\"A. ...\", \"B. ...\"]）" },
                                    "correctAnswers": { "type": "array", "items": { "type": "string" }, "description": "标准答案（单选/多选填选项前缀如 \"A\" 或完整文本；判断填 \"正确\"/\"错误\"；填空/简答填参考答案要点）" },
                                    "points": { "type": "integer", "description": "本题分值（如 10 或 20）" },
                                    "explanation": { "type": "string", "description": "详尽的逐题解析与易错点提示" },
                                    "tags": { "type": "array", "items": { "type": "string" } }
                                },
                                "required": ["kind", "stem", "correctAnswers", "points", "explanation"]
                            }
                        }
                    },
                    "required": ["title", "questions"]
                }),
            },
            ToolSchema {
                name: "exam_grade_submission".into(),
                description: "对用户已提交的试题集试卷主观题（填空/简答）逐题打分并写入评语与总评。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "paperId": { "type": "string", "description": "可选：要批改的试卷 ID（位于本笔记本「试题集」）；省略时优先选择已提交待批改的最新试卷" },
                        "overallFeedback": { "type": "string", "description": "整份试卷的综合诊断与薄弱点建议" },
                        "grades": {
                            "type": "array",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "questionId": { "type": "string" },
                                    "earnedPoints": { "type": "number" },
                                    "feedback": { "type": "string" }
                                },
                                "required": ["questionId", "earnedPoints", "feedback"]
                            }
                        }
                    },
                    "required": ["overallFeedback", "grades"]
                }),
            },
            ToolSchema {
                name: "flashcard_create_deck".into(),
                description: "创建百词斩风格的知识小卡/单词卡组（配音标、配图 SVG/URL、核心释义、深度记忆解析、例句、四选一干扰项与间隔重复复习计划）。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "title": { "type": "string", "description": "词卡组标题" },
                        "description": { "type": "string", "description": "适用主题与学习目标" },
                        "cards": {
                            "type": "array",
                            "description": "词卡列表（建议 6~12 张）",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "id": { "type": "string" },
                                    "term": { "type": "string", "description": "单词/术语/概念词头" },
                                    "phonetic": { "type": "string", "description": "国际音标或读音标注（如 /ˈeɪɡənˌvæljuː/）" },
                                    "partOfSpeech": { "type": "string", "description": "词性或分类（如 n. / v. / 定理 / 概念）" },
                                    "meaning": { "type": "string", "description": "简明核心释义（用于四选一考释义）" },
                                    "explanation": { "type": "string", "description": "深度解释、词根词缀或形象记忆助记" },
                                    "example": { "type": "string", "description": "典型例句或应用场景" },
                                    "exampleTranslation": { "type": "string", "description": "例句中文翻译" },
                                    "distractors": { "type": "array", "items": { "type": "string" }, "description": "3 个易混淆的错误释义（用于百词斩四选一）" },
                                    "imageUrl": { "type": "string", "description": "可选：配图 URL" },
                                    "illustrationSvg": { "type": "string", "description": "推荐：简洁美观的内联 <svg viewBox=\"0 0 240 150\" ...>...</svg> 记忆场景配图" },
                                    "tags": { "type": "array", "items": { "type": "string" } }
                                },
                                "required": ["term", "meaning", "explanation"]
                            }
                        },
                        "reviewPlan": {
                            "type": "object",
                            "properties": {
                                "dailyNewLimit": { "type": "integer" },
                                "dailyReviewLimit": { "type": "integer" },
                                "targetDate": { "type": "string" },
                                "reminderTime": { "type": "string" },
                                "strategyNote": { "type": "string" }
                            }
                        }
                    },
                    "required": ["title", "cards"]
                }),
            },
            ToolSchema {
                name: "flashcard_upsert_card".into(),
                description: "向当前知识小卡组新增或更新单张词卡。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "id": { "type": "string" },
                        "term": { "type": "string" },
                        "phonetic": { "type": "string" },
                        "partOfSpeech": { "type": "string" },
                        "meaning": { "type": "string" },
                        "explanation": { "type": "string" },
                        "example": { "type": "string" },
                        "exampleTranslation": { "type": "string" },
                        "distractors": { "type": "array", "items": { "type": "string" } },
                        "imageUrl": { "type": "string" },
                        "illustrationSvg": { "type": "string" },
                        "tags": { "type": "array", "items": { "type": "string" } }
                    },
                    "required": ["term", "meaning"]
                }),
            },
            ToolSchema {
                name: "delegate_teaching_task".into(),
                description: "已有支线的主线只协调课程，新增一项也委派。无支线且只有一项时直接完成。多个独立任务逐项委派，每回合最多 8 项。每次只登记一条待制作支线，用户进入后由支线选择工具。交互网页、可点击演示、仿真在 task 写明用交互实验室（Lab）和操作要求，不要改写成自由画布或卡片。".into(),
                parameters: json!({
                    "type": "object",
                    "additionalProperties": false,
                    "properties": {
                        "title": { "type": "string", "description": "这条支线任务的简短标题" },
                        "courseArrangement": { "type": "string", "description": "完整课程安排，含目标、各任务的关系与共同背景，原样发送给支线" },
                        "task": { "type": "string", "description": "只写本支线的一项任务、范围、资料和交付要求。用户指定的成果形式写在这里，由接收课堂选择工具。" }
                    },
                    "required": ["title", "courseArrangement", "task"]
                }),
            },
            ToolSchema {
                name: "notebook_create_session".into(),
                description: "由教务处新建空白学习会话，不创建文件。已有同一节课优先续学，命题直接用 exam_create_paper。交付形式只写入 initialPrompt，由接收课堂选择工具。交互网页、可点击演示、仿真写明用交互实验室（Lab）和操作要求，不要改写成自由画布或卡片。".into(),
                parameters: json!({
                    "type": "object",
                    "additionalProperties": false,
                    "properties": {
                        "title": { "type": "string", "description": "新学习会话的简短标题" },
                        "initialPrompt": { "type": "string", "description": "必填。根据用户需求新写给讲师的独立任务说明，交代主题、范围、目标、交付要求与资料 sourceId。不得留空或照抄用户整句，不预写开场白和「先讲xx」「再讲xx」「最后讲xx」式授课顺序。" },
                        "autoOpen": { "type": "boolean", "description": "创建后是否立即进入会话并发送任务说明（默认 true）" }
                    },
                    "required": ["title", "initialPrompt"]
                }),
            },
            ToolSchema {
                name: "notebook_resume_session".into(),
                description: "由学习管家调取当前笔记本内已有的学习会话继续深入讲解、追问或巩固，可附带新的任务衔接说明（followUpPrompt）并按需切换或保持舞台。followUpPrompt 只说明本次要补充/继续的目标与资料，不得写「先讲xx/再讲xx」式步骤（会被拒绝）。同一节知识点的补充优先用本工具；若只是出卷/命题则不要调取会话来新建考场，直接调用 exam_create_paper。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "sessionId": { "type": "string", "description": "已有学习会话的 ID（或标题关键词）" },
                        "followUpPrompt": { "type": "string", "description": "调取已有会话继续学习时，由你新写给 AI 讲师的衔接任务说明（不要照抄用户原句）：交代要继续/补充什么、范围与资料；不要替讲师规定「先讲xx/再讲xx」式顺序或开场白" },
                        "targetStage": {
                            "type": "string",
                            "enum": ["none", "canvas", "mindmap", "slide", "math", "flashcard", "socratic"],
                            "description": "可选：若需要定向切换舞台与对应工具则传入"
                        },
                        "skills": {
                            "type": "array",
                            "items": { "type": "string" },
                            "description": "可选：按需定向注入的技能名（最多 2 个）"
                        },
                        "autoOpen": { "type": "boolean", "description": "是否立即跳转打开该会话（默认 true）" }
                    },
                    "required": ["sessionId"]
                }),
            },
            ToolSchema {
                name: "schedule_study_task".into(),
                description: "安排或更新一条笔记本定时学习/抽查任务（支持周期性抽查、背词复习、随堂小测）。仅当用户明确要求安排/修改任务时调用；大多数轮次不要安排。已有相同标题（忽略大小写和首尾空白）或相同 topic+kind 的启用任务会就地更新而非重复新增；自动建议（userRequested=false）在本笔记本已有 2 个及以上启用任务、或任何启用任务在最近 24 小时内新增过时会节流而不新增（只有用户明确要求 userRequested=true 才不受限）。到点后应用会自动弹窗提醒并支持一键开考。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "title": { "type": "string", "description": "定时任务名称（如：特征值概念晚间抽查）" },
                        "topic": { "type": "string", "description": "抽查知识点主题" },
                        "prompt": { "type": "string", "description": "到点点击「立即抽查」时自动执行的任务目标（抽查范围、题型/要求）；只写要达成什么，不要预写「先讲xx/再讲xx」式讲解步骤" },
                        "kind": { "type": "string", "enum": ["quiz", "flashcard-review", "socratic-check", "lesson-reminder"] },
                        "scheduleLabel": { "type": "string", "description": "可读周期说明（如：每 2 小时、每天 20:30、30 分钟后）" },
                        "delayMinutes": { "type": "integer", "description": "距离下一次触发的分钟数（如 30 表示 30 分钟后，1440 表示明天此时）" },
                        "intervalMinutes": { "type": "integer", "description": "可选：循环间隔分钟数（如 1440 表示每天循环）" },
                        "userRequested": { "type": "boolean", "description": "仅当用户在当前消息中明确要求安排/修改学习任务时为 true；AI 自动建议/系统同步应为 false（默认 false）" },
                        "sourceSessionId": { "type": "string", "description": "可选：设置该任务的学习会话 id（若来自某个学习会话）；后端会校验该会话存在，否则回退当前活跃会话" }
                    },
                    "required": ["title", "topic", "prompt", "scheduleLabel"]
                }),
            },
            ToolSchema {
                name: "list_study_schedules".into(),
                description: "列出当前笔记本已安排的全部定时抽查与复习任务。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {}
                }),
            },
            ToolSchema {
                name: "delete_study_schedule".into(),
                description: "删除或取消指定 ID 的定时抽查任务。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "scheduleId": { "type": "string" }
                    },
                    "required": ["scheduleId"]
                }),
            },
            ToolSchema {
                name: "stage_read_canvas".into(),
                description: "读取当前自由画布/草图上的全部内容（所有笔记卡/文本框/图片卡的完整 Markdown 与坐标、推演连线、框选批注标签、以及手写草图笔迹统计）。需要基于用户已有画布内容续写、批改、整理或回答问题时请主动调用。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "cardId": { "type": "string", "description": "可选：仅读取指定 ID 的单张卡片详情" }
                    }
                }),
            },
            ToolSchema {
                name: "stage_read_mindmap".into(),
                description: "读取当前会话的完整思维导图树结构（所有节点 ID、文本、备注、掌握度与层级关系），便于在此基础上增量扩展或优化。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {}
                }),
            },
            ToolSchema {
                name: "stage_read_slides".into(),
                description: "读取课件的主题、页与块 ID、几何、样式、内容、动画、切换和 Step 讲稿 stepNarration。imageMaterials 列出当前笔记本可供插图的图片资料 id 和标题。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "frameIndex": { "type": "integer", "description": "可选：仅读取从 0 开始的指定页" }
                    }
                }),
            },
            ToolSchema {
                name: "stage_read_exam".into(),
                description: "读取本笔记本「试题集」中一份试卷的全部题目、用户作答内容、客观题得分、标记与解析，用于批改主观题或针对错题精讲。省略 paperId 时优先读取当前学习会话来源的最新试卷，其次试题集中的第一份。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "paperId": { "type": "string", "description": "可选：指定要读取的试卷 ID（位于本笔记本「试题集」）" }
                    }
                }),
            },
            ToolSchema {
                name: "stage_read_flashcards".into(),
                description: "读取当前知识小卡/单词卡组的全部卡片、掌握状态、复习进度与复习计划。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {}
                }),
            },
            ToolSchema {
                name: "notebook_read_state".into(),
                description: "读取当前笔记本全景信息（进度主题、重点课程、全部会话列表、已导入学习资料及用户批注数量）。传入 sessionId 还可跨会话读取该会话下的画布/导图/Slide 与近期对话内容。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "sessionId": { "type": "string", "description": "可选：指定要读取详细内容的会话 ID 或标题关键词" }
                    }
                }),
            },
            ToolSchema {
                name: "swarm_dispatch".into(),
                description: "启动 Swarm 并行子代理团队（最多 5 个子代理并发执行，如资料研究员、出题专家、几何直觉设计师、错题剖析师等），并行收集多视角专业成果后汇总回传给主代理。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "goal": { "type": "string", "description": "本次 Swarm 协作的总体目标" },
                        "workers": {
                            "type": "array",
                            "description": "1~5 个并行子代理分工列表",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "role": { "type": "string", "description": "子代理角色名称（如：公式推导校验员、直觉类比设计师、真题命制专家）" },
                                    "task": { "type": "string", "description": "分配给该子代理的具体独立任务" },
                                    "focus": { "type": "string", "description": "可选：需特别强调的输出要求" }
                                },
                                "required": ["role", "task"]
                            }
                        }
                    },
                    "required": ["goal", "workers"]
                }),
            },
        ]
}
