use kernel_llm::types::ToolSchema;
use serde_json::json;

pub fn all_tool_schemas() -> Vec<ToolSchema> {
        vec![
            ToolSchema {
                name: "notebook_update_overview".into(),
                description: "编写或更新当前笔记本首页的「学习进度模块 (topics)」与「重点课程 (focusLessons)」。在新建笔记本的初始会话中，应根据用户学习目标与已附加资料调用此工具规划首页内容。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "title": { "type": "string", "description": "可选：更新笔记本标题" },
                        "topics": {
                            "type": "array",
                            "description": "学习进度主题模块列表（建议 3~5 项）",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "id": { "type": "string" },
                                    "title": { "type": "string" },
                                    "completed": { "type": "integer" },
                                    "total": { "type": "integer" },
                                    "status": { "type": "string", "enum": ["strong", "needs-work", "not-started"] }
                                },
                                "required": ["title"]
                            }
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
                                    "prompt": { "type": "string", "description": "用户点击该课程卡片时向你发送的开讲提示词" }
                                },
                                "required": ["category", "title", "prompt"]
                            }
                        }
                    }
                }),
            },
            ToolSchema {
                name: "open_teaching_stage".into(),
                description: "在对话中按需拉起或切换当前会话的活动讲解板块/文件（canvas 自由画布 / mindmap 思维导图 / slide 分镜 / math 数学画板 / exam 互动试题 / flashcard 百词斩风格知识小卡）。同一会话已有多份文件时，用户要求“回到/切换到某个舞台或文件”就调用它切换活动文件；切换不会删除原文件，原文件仍保留在会话文件中。`math` 是仅 2D 的数学作图/函数图像舞台，拉起后用 mathboard_read / mathboard_upsert / mathboard_remove 逐对象增量作图。切勿在一次新内容里同时生成多种讲解板块；只切换或拉起当前最适合用户学习需求的那一种，之后仅使用该文件的工具。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "stage": { "type": "string", "enum": ["canvas", "mindmap", "slide", "math", "exam", "flashcard"], "description": "要拉起的单一讲解板块类型；数学作图/函数图像讲解放选择 math" },
                        "title": { "type": "string", "description": "讲解舞台简短标题（6-16字）" },
                        "reason": { "type": "string", "description": "简短说明为什么选择这种讲解形态" }
                    },
                    "required": ["stage", "reason"]
                }),
            },
            ToolSchema {
                name: "mathboard_read".into(),
                description: "读取当前数学画板（仅 2D 的数学作图板）的只读 JSON 摘要：mathBoard.version / title / viewport、objectCount 与 objects（每个对象的 id、kind、label 及全部几何参数）。尚未创建画板时返回 \"mathBoard\": null。任何写入前先用本工具确认已有对象 id 与参数；本工具不修改任何内容，所有新增/修改必须调用 mathboard_upsert、删除调用 mathboard_remove。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {}
                }),
            },
            ToolSchema {
                name: "mathboard_upsert".into(),
                description: "在数学画板（仅 2D）新增或按 id 整对象替换几何/函数对象。必须传 objects 数组：每项含非空字符串 id 与 kind。已存在的 id 会被整对象替换（需给出该对象的完整字段），新 id 追加到末尾；replace:true 时用本次 objects 整体替换全部对象（可传空数组清空），其余画板字段保留。可选传 title 与 viewport（{xMin,xMax,yMin,yMax,showGrid,showAxes}，只更新传入的键）。每步只做 1~2 个对象的小增量，改完配合 stage_point_and_say 讲解再 commit_step。\n可用 kind 与示例（引用其他对象时写其 id）：\n- 自由点 {\"kind\":\"point\",\"id\":\"p1\",\"x\":1,\"y\":2}（x/y 可为数字或表达式字符串如 \"a+1\"，a 为 slider 的 name）；\n- 派生点 {\"kind\":\"point\",\"id\":\"m\",\"construct\":{\"type\":\"midpoint\",\"a\":\"p1\",\"b\":\"p2\"}}；construct.type 还可为 intersection{a,b,index?}、perpendicularFoot{point,line}、circumcenter{a,b,c}；\n- 线段/直线/射线/向量：{\"kind\":\"line\",\"id\":\"l1\",\"from\":\"p1\",\"to\":\"p2\"}，kind 也可为 segment / ray / vector；line 还可用 construct：parallel{through,line}、perpendicular{through,line}、perpendicularBisector{a,b}、angleBisector{from,vertex,to}；\n- 圆 {\"kind\":\"circle\",\"id\":\"c1\",\"center\":\"p1\",\"through\":\"p2\"} 或 radius:\"2\"（数字/表达式）；\n- 多边形 {\"kind\":\"polygon\",\"id\":\"poly1\",\"vertices\":[\"p1\",\"p2\",\"p3\"]}；\n- 函数 {\"kind\":\"function\",\"id\":\"f1\",\"expr\":\"x^2\",\"xMin\":-3,\"xMax\":3}（mathjs 语法：sin、cos、exp、sqrt、x^2 等）；\n- 滑动条 {\"kind\":\"slider\",\"id\":\"sl_a\",\"name\":\"a\",\"min\":0,\"max\":5,\"step\":0.1,\"value\":1}（用 name 在坐标/函数表达式中引用，如 x:\"a\"、expr:\"a*x^2\"）；\n- 角 {\"kind\":\"angle\",\"id\":\"ang1\",\"from\":\"p1\",\"vertex\":\"p2\",\"to\":\"p3\"}；\n- 度量 {\"kind\":\"measure\",\"id\":\"m1\",\"metric\":\"distance\"}：metric 可为 distance / slope / area / angle；distance 与 slope 传 a,b，area 传 polygon（多边形 id），angle 传 a,vertex,b。\n通用可选字段：label、color（primary|secondary|tertiary|error|muted）、hidden；线/圆/多边形/函数还支持 dashed、strokeWidth、showValue，polygon 支持 fillOpacity。单次最多 200 个对象；仅 2D，不做 3D、脚本、CAS 或数值求解。".into(),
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
                                    "id": { "type": "string" },
                                    "kind": { "type": "string", "enum": ["point", "segment", "line", "ray", "vector", "circle", "polygon", "function", "slider", "angle", "measure"] },
                                    "label": { "type": "string" }
                                },
                                "required": ["id", "kind"]
                            }
                        },
                        "replace": { "type": "boolean", "default": false, "description": "true 时用本次 objects 整体替换 objects 数组（可传空数组清空）；false/省略为按 id 增量 upsert。" },
                        "title": { "type": "string", "description": "可选：设置数学画板标题（传 null 清除）" },
                        "viewport": {
                            "type": "object",
                            "description": "可选：只更新传入的视口字段，未传字段保持不变",
                            "properties": {
                                "xMin": { "type": "number" },
                                "xMax": { "type": "number" },
                                "yMin": { "type": "number" },
                                "yMax": { "type": "number" },
                                "showGrid": { "type": "boolean" },
                                "showAxes": { "type": "boolean" }
                            }
                        }
                    },
                    "required": ["objects"]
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
                        }
                    },
                    "required": ["ids"]
                }),
            },
            ToolSchema {
                name: "canvas_upsert_card".into(),
                description: "在自由画布上创建或更新一张笔记卡（note 普通笔记；clip 摘录与 live 自测都是笔记卡的子卡类型，仍沿用兼容 kind，不另设独立创建入口）/mindmap/slide-stage。每个 Step 围绕一个知识组可新建 1~6 张短而聚焦的卡片，内容长就拆成多张（每次用不同 id）；全部写完并逐张用 stage_point_and_say 讲完，最后只调用一次 commit_step，合并为同一个 Step。传已有 id 是更新，不占新增名额。`markdown` 支持完整 Markdown 与 `$LaTeX$` 公式，并可内嵌 ```flowchart（Mermaid 流程图）或 ```chart（JSON 图表）围栏块直接渲染图形。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "id": { "type": "string", "description": "卡片唯一 ID（如 step-node-4）" },
                        "kind": { "type": "string", "enum": ["note", "clip", "mindmap", "slide-stage", "live", "text", "image"] },
                        "title": { "type": "string" },
                        "markdown": { "type": "string", "description": "卡片正文，支持 Markdown 和 $LaTeX$ 公式；还可内嵌两种围栏块渲染图形：```flowchart（Mermaid flowchart：首行 `flowchart TD`；节点 `A([开始])`、`B[处理]`、`C{判断?}`、`D[[子流程]]`、`E[/输入输出/]`、`F((连接点))`；箭头 `A --> B`、带标签 `C -->|是| B`）与 ```chart（严格 JSON：{\"type\":\"bar\"|\"line\"|\"area\"|\"pie\"|\"scatter\"|\"radar\"|\"gauge\"|\"funnel\"|\"heatmap\"|\"treemap\"|\"sunburst\"|\"themeRiver\"|\"candlestick\"|\"boxplot\"|\"graph\"|\"sankey\"|\"tree\"|\"parallel\"|\"calendar\"|\"pictorialBar\"|\"lines\"|\"map\"|\"custom\"（可选 variant：horizontal/stacked/horizontalStacked/rounded/polar/polarStacked/waterfall/sorted/background/positiveNegative/rotateLabels/diamond/circle/stackNormalization/stackRounded/gradient/staggerNegative/richText/mixedLineBar/multipleYAxes/polarRounded/dotted/triangle/arrow/pin/smooth/step/area/stackedArea/gradientArea/gradientStackedArea/markPoint/dualAxis/stack/gradientLine/areaPieces/bump/log/markLine/yCategory/confidenceBand/donut/rose/labeled/halfDonut/nested/labelAlign/scrollLegend/bubble/effect/regression/large/labelTop/bubbleGradient/styled/multiple/dial/grade/speedometer/temperature/ring/barometer/car/pyramid/left/compare/right/piecewise/dense/parentLabels/mapped/monochrome/ma/hollow/amplitude/circular/directed/vertical/rightAligned/leftAligned/levels/flowLabels/radial/bottomUp/rtl/polyline/visualMap/scatter/simple/labels/histogram/gantt）；graph/sankey 需要 links:[{source,target,value}]；candlestick 的 data 每项 [开,收,低,高]；boxplot 为 [最小,Q1,中位,Q3,最大]；calendar labels 用 YYYY-MM-DD；tree 使用 series[0].name 为根、labels 为子节点；lines 的 data 每项为 [起点X,起点Y,终点X,终点Y]（variant basic/effect）；map 画世界地图，labels 用官方英文区域名（如 China、United States、Japan），series[0].data 为数值（variant 省略或 labels）；custom 的 histogram 用第一 series 数值作样本分箱，gantt 用 labels 作任务、series[0] 作开始、series[1] 作持续时长（不能为负）,\"title\":\"标题\",\"labels\":[\"类别1\",\"类别2\"],\"series\":[{\"name\":\"系列名\",\"data\":[10,20]}]}；pie 用单系列数值，scatter 的 data 为 [x,y] 坐标对）。" },
                        "x": { "type": "number" },
                        "y": { "type": "number" },
                        "stepBadge": { "type": "integer" }
                    },
                    "required": ["id", "title", "markdown"]
                }),
            },
            ToolSchema {
                name: "markdown_note_upsert".into(),
                description: "创建或更新当前学习会话的 Markdown 笔记文件（笔记舞台 / note 舞台中的 .md 笔记）。正文为完整 Markdown：支持 GFM（标题、列表、表格、任务清单、引用、代码块）与 `$行内$` / `$$块级$$` LaTeX 公式，还可内嵌两种特殊围栏代码块直接渲染图形：\n1. ```flowchart 围栏块（Mermaid flowchart 语法）：首行 `flowchart TD`；节点形状 `A([开始])` 圆角起止、`B[处理]` 矩形、`C{判断?}` 菱形、`D[[子流程]]`、`E[/输入输出/]` 平行四边形、`F((连接点))` 圆形；连线 `A --> B`，带标签 `C -->|是| B`。完整示例：\n```flowchart\nflowchart TD\n  A([开始]) --> B[处理]\n  B --> C{判断?}\n  C -->|是| D[[子流程]]\n  C -->|否| E[/输入输出/]\n  D --> F((连接点))\n```\n2. ```chart 围栏块（严格 JSON，不能写注释）：{\"type\":\"bar\"|\"line\"|\"area\"|\"pie\"|\"scatter\"|\"radar\"|\"gauge\"|\"funnel\"|\"heatmap\"|\"treemap\"|\"sunburst\"|\"themeRiver\"|\"candlestick\"|\"boxplot\"|\"graph\"|\"sankey\"|\"tree\"|\"parallel\"|\"calendar\"|\"pictorialBar\"|\"lines\"|\"map\"|\"custom\"（可选 variant：horizontal/stacked/horizontalStacked/rounded/polar/polarStacked/waterfall/sorted/background/positiveNegative/rotateLabels/diamond/circle/stackNormalization/stackRounded/gradient/staggerNegative/richText/mixedLineBar/multipleYAxes/polarRounded/dotted/triangle/arrow/pin/smooth/step/area/stackedArea/gradientArea/gradientStackedArea/markPoint/dualAxis/stack/gradientLine/areaPieces/bump/log/markLine/yCategory/confidenceBand/donut/rose/labeled/halfDonut/nested/labelAlign/scrollLegend/bubble/effect/regression/large/labelTop/bubbleGradient/styled/multiple/dial/grade/speedometer/temperature/ring/barometer/car/pyramid/left/compare/right/piecewise/dense/parentLabels/mapped/monochrome/ma/hollow/amplitude/circular/directed/vertical/rightAligned/leftAligned/levels/flowLabels/radial/bottomUp/rtl/polyline/visualMap/scatter/simple/labels/histogram/gantt）；graph/sankey 需要 links:[{source,target,value}]；candlestick 的 data 每项 [开,收,低,高]；boxplot 为 [最小,Q1,中位,Q3,最大]；calendar labels 用 YYYY-MM-DD；tree 使用 series[0].name 为根、labels 为子节点；lines 的 data 每项为 [起点X,起点Y,终点X,终点Y]（variant basic/effect）；map 画世界地图，labels 用官方英文区域名（如 China、United States、Japan），series[0].data 为数值（variant 省略或 labels）；custom 的 histogram 用第一 series 数值作样本分箱，gantt 用 labels 作任务、series[0] 作开始、series[1] 作持续时长（不能为负）,\"title\":\"标题\",\"labels\":[\"类别1\",\"类别2\"],\"series\":[{\"name\":\"系列名\",\"data\":[10,20]}]}；bar/line/area 的 data 为数值数组，pie 用单系列数值（与 labels 对应），scatter 的 data 用 [x,y] 坐标对。完整示例：\n```chart\n{\"type\":\"bar\",\"title\":\"两次成绩\",\"labels\":[\"第一次\",\"第二次\"],\"series\":[{\"name\":\"分数\",\"data\":[78,92]}]}\n```\n写入后笔记舞台会实时刷新；默认整体替换正文，可传 mode=\"append\" 在原文末尾另起一段追加。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "noteId": { "type": "string", "description": "可选：要更新的笔记 ID。省略时依次使用当前活跃笔记（activeNoteId）或当前会话的第一篇笔记；传入不存在的 ID 时不改动其他笔记。" },
                        "fileName": { "type": "string", "description": "可选：笔记文件名（自动补全 .md 后缀）。当前会话没有可更新的笔记时会用它在笔记舞台新建一篇；更新已有笔记时传入则重命名该笔记。" },
                        "markdown": { "type": "string", "description": "要写入的完整 Markdown 正文。支持 GFM 与 $LaTeX$ / $$LaTeX$$，并可用 ```flowchart（Mermaid：`A([开始])`、`B[处理]`、`C{判断?}`、`D[[子流程]]`、`E[/输入输出/]`、`F((连接点))`、`A --> B`、`C -->|是| B`）与 ```chart（JSON：{\"type\":\"bar\"|\"line\"|\"area\"|\"pie\"|\"scatter\"|\"radar\"|\"gauge\"|\"funnel\"|\"heatmap\"|\"treemap\"|\"sunburst\"|\"themeRiver\"|\"candlestick\"|\"boxplot\"|\"graph\"|\"sankey\"|\"tree\"|\"parallel\"|\"calendar\"|\"pictorialBar\"|\"lines\"|\"map\"|\"custom\"（可选 variant：horizontal/stacked/horizontalStacked/rounded/polar/polarStacked/waterfall/sorted/background/positiveNegative/rotateLabels/diamond/circle/stackNormalization/stackRounded/gradient/staggerNegative/richText/mixedLineBar/multipleYAxes/polarRounded/dotted/triangle/arrow/pin/smooth/step/area/stackedArea/gradientArea/gradientStackedArea/markPoint/dualAxis/stack/gradientLine/areaPieces/bump/log/markLine/yCategory/confidenceBand/donut/rose/labeled/halfDonut/nested/labelAlign/scrollLegend/bubble/effect/regression/large/labelTop/bubbleGradient/styled/multiple/dial/grade/speedometer/temperature/ring/barometer/car/pyramid/left/compare/right/piecewise/dense/parentLabels/mapped/monochrome/ma/hollow/amplitude/circular/directed/vertical/rightAligned/leftAligned/levels/flowLabels/radial/bottomUp/rtl/polyline/visualMap/scatter/simple/labels/histogram/gantt）；graph/sankey 需要 links:[{source,target,value}]；candlestick 的 data 每项 [开,收,低,高]；boxplot 为 [最小,Q1,中位,Q3,最大]；calendar labels 用 YYYY-MM-DD；tree 使用 series[0].name 为根、labels 为子节点；lines 的 data 每项为 [起点X,起点Y,终点X,终点Y]（variant basic/effect）；map 画世界地图，labels 用官方英文区域名（如 China、United States、Japan），series[0].data 为数值（variant 省略或 labels）；custom 的 histogram 用第一 series 数值作样本分箱，gantt 用 labels 作任务、series[0] 作开始、series[1] 作持续时长（不能为负）,\"title\":\"...\",\"labels\":[...],\"series\":[{\"name\":\"...\",\"data\":[...]}]}）围栏块嵌入流程图/图表。" },
                        "mode": { "type": "string", "enum": ["replace", "append"], "default": "replace", "description": "写入方式：replace（默认，用 markdown 整体替换原笔记正文）或 append（在原文末尾追加，使用空行分隔段落）。" }
                    },
                    "required": ["markdown"]
                }),
            },
            ToolSchema {
                name: "canvas_connect".into(),
                description: "在画布两张卡片之间绘制有向推演连线。".into(),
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
                        "note": { "type": "string" }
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
                description: "备课阶段一次性设计并保存整套多页 PPT，同时为每一页写好完整口播讲稿（frames[].notes，每页 120~260 字）。系统不会自动重排坐标，请亲自精确规划每页 1920x1080 逻辑画布内所有元素块的 x、y、width、height（严禁重叠，留足安全边距）。备课时只定稿 Slide 与讲稿，不要调用 stage_point_and_say / commit_step；等用户明确点击「开始讲解」后再按每页 notes 逐页分步讲解。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "title": { "type": "string", "description": "整套 PPT 演示文稿标题" },
                        "frames": {
                            "type": "array",
                            "description": "完整的幻灯片页面列表（建议 4~7 页：封面/目标、核心概念/公式、对比表格/直觉、例题演练、总结）",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "id": { "type": "string", "description": "页面唯一 ID（如 frame-1）" },
                                    "title": { "type": "string", "description": "本页标题" },
                                    "notes": { "type": "string", "description": "本页完整口播讲稿（Speaker Notes，每页必填 120~260 字；写清本页讲解逻辑、直觉与易错点，不要留空或写“待补充”等占位词。讲解时依据它逐页口播）" },
                                    "blocks": {
                                        "type": "array",
                                        "items": {
                                            "type": "object",
                                            "properties": {
                                                "id": { "type": "string", "description": "元素块唯一 ID（讲解时用 stage_point_and_say.targetCardId 指向它）" },
                                                "kind": { "type": "string", "enum": ["text", "table", "callout", "image"] },
                                                "x": { "type": "number", "description": "1920x1080 左上角 X（建议 >= 72）" },
                                                "y": { "type": "number", "description": "1920x1080 左上角 Y（建议 >= 48）" },
                                                "width": { "type": "number", "description": "宽度（x + width <= 1848）" },
                                                "height": { "type": "number", "description": "高度（y + height <= 1020）" },
                                                "revealOrder": { "type": "integer", "description": "0=整页直接显示，1..N=演示模式分步揭晓序号" },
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
                                "required": ["title", "blocks", "notes"]
                            }
                        }
                    },
                    "required": ["title", "frames"]
                }),
            },
            ToolSchema {
                name: "slide_upsert_block".into(),
                description: "对已制作好的 PPT 某一页中的单个元素块进行局部新增或精修（仅支持 text/table/callout/image）。系统严格保留你传入的 x/y/width/height，不做自动排版。text 类型的 markdown 支持 GFM 与 $LaTeX$，还可内嵌 ```flowchart（Mermaid）或 ```chart（ECharts JSON：type 支持 bar/line/area/pie/scatter/radar/gauge/funnel/heatmap/treemap/sunburst/themeRiver，可带 variant）围栏；图表块建议 width≥820、height≥420 并留出空间。备课时先完善幻灯片与每页讲稿（讲稿用 slide_set_frame_notes 写入），等用户点击「开始讲解」后再逐页 stage_point_and_say + commit_step。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "frameIndex": { "type": "integer", "description": "从 0 开始的幻灯片页索引" },
                        "frameTitle": { "type": "string", "description": "可选：更新当前页标题" },
                        "blockId": { "type": "string" },
                        "kind": { "type": "string", "enum": ["text", "table", "callout", "image"] },
                        "x": { "type": "number" },
                        "y": { "type": "number" },
                        "width": { "type": "number" },
                        "height": { "type": "number" },
                        "revealOrder": { "type": "integer", "description": "0=即时显示，1..N=演示揭晓顺序" },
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
                name: "slide_set_frame_notes".into(),
                description: "备课阶段为 Slide 的某一页写入或更新完整口播讲稿（Speaker Notes，120~260 字）。请为每一页补齐讲稿；在用户明确点击「开始讲解」之前，只做 Slide 与讲稿备课，绝不调用 stage_point_and_say / commit_step。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "frameIndex": { "type": "integer", "description": "从 0 开始的幻灯片页索引（0 = 第 1 页）" },
                        "notes": { "type": "string", "description": "本页完整口播讲稿（120~260 字，3~5 句，写清本页讲解逻辑、直觉与易错点；不要留空或写“待补充”等占位词）" }
                    },
                    "required": ["frameIndex", "notes"]
                }),
            },
            ToolSchema {
                name: "stage_point_and_say".into(),
                description: "设置小鲸鱼讲解气泡的唯一权威入口：移动角色到指定卡片/节点/数学对象/Slide块旁，并把本步纯教学口播写入 bubble。模型正文只显示在对话里，不会成为气泡；因此必须在本工具里填写 120~260 字（3~5 句）讲透直觉、因果与易错点的内容，严禁写“我先查看资料/我已读完/接下来开始/已创建卡片/已调用工具/Step完成/请点击下一步”等铺垫、过程汇报或元话语。每次 commit_step 之前必须先用本工具或 commit_step.bubble 提供有效讲解，否则提交会被护栏拒绝。画布的一个 Step 可包含本步新建的多张短卡：按讲解顺序对正在讲的卡多次调用本工具，每次传该卡的 targetCardId 与对应口播，鲸鱼娘会随焦点移动；最后只 commit_step 一次。导图 Step 仍只能讲一个节点：".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "targetCardId": { "type": "string", "description": "焦点锚定目标 ID：画布传卡片 id、导图传本步新增或本步唯一要讲的那个节点 id、Slide 传元素块 blockId（小鲸鱼会出现在该元素旁边）；不要用后一个节点代表两个节点" },
                        "pose": {
                            "type": "string",
                            "enum": ["explaining", "thinking", "caution", "celebrating", "idle", "writing", "handover", "curious"]
                        },
                        "bubble": { "type": "string", "description": "本步面向学生的纯教学口播讲稿（120~260 字，支持 $LaTeX$）；只讲知识本身，不写查看资料、阅读进度、工具调用等过程铺垫，也不要写 HTML 标签" }
                    },
                    "required": ["pose", "bubble"]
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
                description: "提交当前教学 Step 快照并结束本轮，将节奏控制权交还用户（用户点「下一步」时再继续生成下一轮）。提交前必须已有有效的讲解气泡：优先先调用 stage_point_and_say 填入纯教学 bubble（或在本工具的可选 bubble 中直接填写）；没有有效气泡时提交会被护栏拒绝。导图一个 Step 只提交一个节点：若本步新增了导图节点，targetCardId 必须等于本步新增节点 id（stage_point_and_say 的焦点也必须是它），summary/bubble 只概括这一个节点；把两个节点合并在同一个 summary/bubble 会被单步护栏拒绝。每完成一个最小认知增量后必须调用此工具；当本节核心推导、例题与总结全部讲完时，务必传入 isFinal: true 给出结束标识。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "summary": { "type": "string", "description": "本步的简短标题（6~16字）；导图只概括本步唯一节点，不要写「A与B」式合并标题" },
                        "targetCardId": { "type": "string", "description": "焦点锚定目标 ID：画布卡片 id / 导图节点 id / Slide 元素块 blockId" },
                        "bubble": { "type": "string", "description": "可选：直接提供本步纯教学口播（120~260 字，不含过程铺垫/工具汇报）；若本轮已调用 stage_point_and_say，则以其充实的 bubble 为准" },
                        "pose": {
                            "type": "string",
                            "enum": ["explaining", "caution", "celebrating", "writing", "curious"]
                        },
                        "isFinal": {
                            "type": "boolean",
                            "description": "本主题/本节讲解是否已全部结束。当本节核心推导、例题与总结全部讲完时必须设为 true（界面会展示「本节讲解已完成」结束标识并停止继续推进）；若后面还有步骤则设为 false（默认 false）。"
                        },
                        "nextSuggestions": {
                            "type": "array",
                            "items": { "type": "string" },
                            "description": "当 isFinal 为 true 时可选填 1~3 个下一步延伸方向或练习建议（每条 <= 16字）。"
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
                description: "读取当前笔记本已导入的学习资料文件（支持按 sourceId 或文件名读取完整文本或指定行范围；若目标为 PDF 且含公式、图表或扫描图片，请优先搭配 `read_pdf_pages` 截图视觉精读）。".into(),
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
                name: "notebook_create_session".into(),
                description: "由学习管家在当前笔记本内新建一个专题学习会话，并按需精准指定单一目标舞台（targetStage）与需注入的专属技能（skills），严禁一股脑注入无关工具与技能。同一节知识点的补充优先调取已有会话；出卷/命题不要新建学习会话，直接调用 exam_create_paper 收入试题集。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "title": { "type": "string", "description": "新学习会话的简短标题" },
                        "initialPrompt": { "type": "string", "description": "进入该会话后自动发给 AI 讲师的开讲要求" },
                        "targetStage": {
                            "type": "string",
                            "enum": ["none", "canvas", "mindmap", "slide", "math", "flashcard", "socratic"],
                            "description": "该会话定向激活的单一讲解形态（仅注入此形态所需的 Skill 和 Tool；默认为 none 通用对话）"
                        },
                        "skills": {
                            "type": "array",
                            "items": { "type": "string" },
                            "description": "可选：按需额外注入的精准技能名（kebab-case），最多 2 个，切勿全量注入"
                        },
                        "autoOpen": { "type": "boolean", "description": "创建后是否立即跳转打开该会话（默认 true）" }
                    },
                    "required": ["title"]
                }),
            },
            ToolSchema {
                name: "notebook_resume_session".into(),
                description: "由学习管家调取当前笔记本内已有的学习会话继续深入讲解、追问或巩固，可附带新的衔接指令（followUpPrompt）并按需切换或保持舞台。同一节知识点的补充优先用本工具；若只是出卷/命题则不要调取会话来新建考场，直接调用 exam_create_paper。".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "sessionId": { "type": "string", "description": "已有学习会话的 ID（或标题关键词）" },
                        "followUpPrompt": { "type": "string", "description": "调取打开该会话后继续向 AI 讲师发出的衔接讲解指令" },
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
                        "prompt": { "type": "string", "description": "到点点击「立即抽查」时自动执行的提问/出题指令" },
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
                description: "读取当前会话的完整 PPT Slide 课件内容（每页标题、元素块 ID、坐标尺寸、文本/表格/要点块与讲稿备注）。".into(),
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
