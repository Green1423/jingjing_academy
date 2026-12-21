# 鲸鲸大学堂（Jingjing Academy）2.1.0-beta.38

AI 深度融合学习软件：Tauri v2 + React 19 + TypeScript + 纯 Rust Kernel + Material Design 3。支持笔记本/资料精读、自由画布、思维导图、数学画板（2D JSXGraph + 3D SVG）、Slide 分镜、闪卡、Step 单步讲解与小鲸鱼助教语音。

- **Windows x64 首次重打**：`release/鲸鲸大学堂_2.1.0-beta.30_x64_portable.zip`（14,506,090字节，SHA-256 `a19ff0acd9249787f7d1e8c0a9b267a71c8aed99c7708e5ed77a99dbe6db320f`，ZIP CRC通过）含新编译的鲸鲸大学堂.exe（24,806,912字节，SHA-256 `2c8b34f7fc434957f5ee947d837f6343c3609e6586dc6b3b48ca548bd832e5e3`，PE ProductVersion=2.1.0-beta.30）、WebView2Loader.dll、刷新后的使用说明。`pnpm tauri build --no-bundle` exit0，2m58s；EXE未签名（NotSigned），本地启动被Windows SmartScreen拦截，未绕过安全提示、未完成Windows界面实机验收。Windows ARM64也已重打成功：`release/鲸鲸大学堂_2.1.0-beta.30_arm64_portable.zip`（13,951,311字节，SHA-256 `d4b9a0d3dee7cc0fb9b2cc96dba197e1b65b3165509cef262c3bcf947f848a32`，ZIP CRC通过），含ARM64 PE的鲸鲸大学堂.exe（22,515,712字节，File/ProductVersion=2.1.0-beta.30，SHA-256 `f450978b08ccba710697eaf0fff28a972499e62fb10ae1c11aacadd640c00f5a`）、ARM64 WebView2Loader.dll（146,536字节）及刷新说明。`llvm-objdump`确认coff-arm64/PE32+ Windows GUI、导入WebView2Loader.dll；未签名、无Windows ARM64真机或模拟器启动验收。Linux也已重打beta.30：WSL Ubuntu22.04同步当前工作树后，x86_64构建出`release/JingjingAcademy_2.1.0-beta.30_amd64.deb`（16,327,392字节，SHA-256 `c98ed4684d83c793f9ec7915df152a5e46e2f7a63a352fc39af5274f22cc1d53`）与`release/JingjingAcademy-2.1.0-beta.30-1.x86_64.rpm`（16,333,426字节，SHA-256 `44a5e58b9a8c7b119c13f70d5c0938a0cfbfa1bd1f7930b825b50a43c451d77d`），ARM64构建出`release/JingjingAcademy_2.1.0-beta.30_arm64.deb`（15,957,310字节，SHA-256 `d56467ee77b0fdf2cfd4479829f141429139a2e8407681b796db3411add7345c`）。dpkg-deb元数据分别amd64/arm64，解包ELF确认x86-64/ARM aarch64，DEB tar与RPM摘要通过；未做Linux桌面/真机界面启动验收。Windows x64/ARM64、Linux x64/ARM64与Android ARM64均已有beta.30产物，但Windows实机、Linux实机及未关闭审计项仍未验收，不宣称全平台全审计通过。

- **beta.31跨平台重打**：在Pad实装后重打同一b3e73f9源码的Windows与Linux包。Windows x64新的portable ZIP 14,505,544字节，SHA-256 `84d61793b2e05c0b67dafcc84f2644e005b92431013f3a5c658b0de876ff0aca`（EXE24,805,376字节，SHA-256 `50a535cc60e19feac1d4703629139eca4dd2c69b351d9cdcf90143b8af0b62d3`，File/ProductVersion=2.1.0-beta.31，0x8664）；Windows ARM64 ZIP 13,950,331字节，SHA-256 `46d703caf72a1a364325d2328d0b53ef7b354dba7ada8a40e911a29a7950129c`（EXE22,513,152字节，SHA-256 `a5d47d4b24ca16b14f4ec45d57b1e37f378b2ad439ce6e3f320c0604bdd93162`，版本beta.31，0xAA64，DLL0xAA64）。ZIP CRC/使用说明均含beta.31录音条目；两个EXE仍NotSigned且未做Windows桌面启动验收。Linux x64 deb16,329,120字节 SHA-256 `d2141089813daefdb5131d3a43810c87f8ccb7a25ca02d5964ff9a9146da1a4f`、rpm16,335,261字节 SHA-256 `ef86185506b7ba0ff594e5d1b34256596a15bec690e2e3121cc48eb108246d9d`，元数据2.1.0-beta.31 amd64/x86_64且rpm摘要OK；Linux ARM64 deb15,956,572字节 SHA-256 `8f0759b5c4f5ed3dc21613adf4af44c5f884df91d1ffac5113ee5f6b328ed056`，元数据arm64、解包ELF为ARM aarch64 PIE且tar校验通过。Linux WSL构建实际通过，但Windows/Linux均未桌面实机验收；详细结果见[HANDOVER §118](./HANDOVER.md)。

- **beta.32交付与实机边界**：最终Android beta.32 APK 56,510,478字节 SHA-256 `c185f8a17efc25ec111cd9106995d12913ea18d2f45c524ce17203086efd3c79`，覆盖安装Pad407a2949后重启PID20235；实测2D单指平移画面/坐标及鲸鱼锚点、3D单指旋转球面与鲸鱼指重点，测试143/143。双指3D/2D绘图工具及画布/导图触控仅数学/状态机/显式配置回归，未做真机多指；“等场景”中画布与导图是锁定ReactFlow原生手势，不冒充新增自定义多指实现。Windows/Linux仍是beta.31，不含本轮手势；详见[HANDOVER §119](./HANDOVER.md)。

- **校验清单**：`release/SHA256SUMS-2.1.0-beta.31.txt`（655字节，UTF-8 LF，6条）覆盖Android ARM64 APK、Windows x64/ARM64 portable ZIP、Linux x64 deb/rpm、Linux ARM64 deb；逐条重新读取六个实际文件核验digest一致。它只描述文件完整性，不代表各平台已运行验收或审计关闭。

## 2.1.0-beta.38：修复教学任务数学画板“下一步预填充”被后端误拦（2026-12-21）

- **根因**：前端`StepAutoController`用`isStepBranchSession`只排除Step追问，所以§8.3教学任务数学画板最后未完成Step仍会发预取请求；但后端`prefetch::view_is_followup_branch`按任意`branchParentSessionId`判真，对teaching-task也静默`Ok(())`直接返回，没有生成影子候选，造成数学画板预填充看似失效。
- **修复**：仅step-followup及无明确branchKind的旧fork被拦；明确`branchKind:"teaching-task"`允许进入原生预取，继续携带`origin_is_branch`/`is_teaching_branch`，由影子工具上下文保留教学任务单步/首步非final等护栏。主线和teaching-task教学数学画板恢复下一步候选；Step追问继续不预取。
- **第二重根因（实测诊断）**：仅放行teaching-task后Pad上后端已启动MathStep影子job，但临时Rust trace显示它跑满`for _round in 0..8`：阶段是读3D画板/更新对象/写讲稿，尚未轮到commit_step；第8轮结束直接`not committed`丢弃。这是固定轮数截断合法数学构建链，不是模型无输出。现移除固定8轮，影子循环复用真实turn的`ToolLoopBreaker`（同调用签名、全错误、progress观察）与取消检查；正常多轮读写/讲解不算无进展，只有6轮同参/全错或staged8轮无进展才停，允许数学板跑到commit_step。
- 验证：Rust prefetch::tests 2 passed；前端prefetchTeachingTask.test.mts增加无固定8轮/breaker接线断言，171/171、tsc通过。`release/鲸鲸大学堂_2.1.0-beta.38_arm64.apk` 56,543,506字节 SHA-256 `874f12dcefaaaf64dbb9a5dfa0a8c9fcddb29fdd49346b452b53113c0c5be2df`。Pad实测§8.3 Step3/3候选4出现，点击后Step4/4新3D画板/讲稿呈现（证据`.tmp/beta38-final-prefetch-t150.png`、`.tmp/beta38-prefetch-step4.png`）。仅Android/Pad；Windows/Linux未重打。之前beta.37安装包已保留，勿混用。（预取修复阶段中间包；后续同号加入渲染缓存/滑动条修复，当前清单见下条与SHA256SUMS。）
- **审计Item23继续收口（同beta.38源码，不另升版）**：`buildMathBoard3DRender` 新增 `resolvedPlanCache`（WeakMap仅在调用方传入稳定resolved几何时命中），缓存可见对象filter与世界范围extent；单指/滚轮/双指仅相机帧跳过重复filter/geoMaxAbs。投影、图元、稳定key、排序仍每帧现算，不缓存图元；无resolved的导出/独立调用仍从scene现场resolve。回归`mathboard3DResolvedPlanCache.test.mts`，前端172/172、tsc通过；未宣称所有3D每帧开销消除。
- **用户实机反馈修复：图上滑动条拖动实时改图（同beta.38源码）**：旧实现拖动只更新行内draft，pointerup才`replaceObject`，因此图上几何直到松手才变；且10px级轨道只允许12px knob中心±11px的触碰，Pad上很容易完全抓不到。现在`GraphSlidersDock`启用`fullTrackHit`：可按轨任意位置并立即seek到手指，轨道击中高度增至32 CSS px；拖动中通过render-only `previewSpec`/`previewScene`实时刷新2D引擎及3D投影，鲸鱼娘随预览后的焦点DOM移动；松手/Enter/blur才一次持久化并记一条undo，取消则还原不发提交。画布明确把preview与受控spec/sceneRef分离，预览帧不会经onChange写回文档/撤销栈；侧栏行保留knob-only 11px测试。前端173/173、tsc0；Pad 3D实机拖动中值3.72→3.00已见P/Q与鲸鱼移动，松手2.08；该轮同号APK（后继修复包已替代）SHA-256 `e38149da69393b6f11fadf02807f71782103adf621748635016c09fc60191e43`，见HANDOVER §127。
- **自审补缺：导出边界与慢速拖动长按菜单（同beta.38源码）**：修复审计Item32遗留的导出缺陷：PPTX空headers表格仍给表头行补足`<a:tc>`；Markdown强调改安全run解析，`x**2`/`2**x`等幂运算不再被盲删`**`；内联图片只按真实jpeg/gif/png/webp嵌入并注册webp ContentType，`svg+xml`等未知类型不再冒充png；Canvas SVG的viewBox包含负坐标卡片并把正文转义后按卡片宽高限行输出；Mermaid对发生字符重写的ID追加FNV指纹，中文卡片不再全部碰撞为`n____`。另自审慢速小位移拖动发现Android长按约0.5s触发全局「教学舞台」contextmenu盖住滑条，现`CompactRangeSlider`根节点取消/阻断contextmenu，全局菜单控制器加`data-mb-graph-sliders`兜底而dock数值输入仍保留原生菜单。Rust kernel-export 6/6（新增3项）、前端173/173、tsc0。该轮APK 56,559,890字节 SHA-256 `c1f68a4de4625dd15f8de32ec216a05de3209b354d6258b48840126461be8219`（后继修复包已替代），Pad407a2949当时PID28019，慢速拖动1.4s尚未松手t2.76→3.08、无菜单，松手3.48，鲸鱼/P/Q实时跟随；证据`.tmp/r25b-slowdrag-mid.png`/`r25b-slowdrag-released.png`，旧版长按问题对照`.tmp/r25-persist-mid.png`。见HANDOVER §128。
- **自动推进与预填充衔接/加载占位（同beta.38源码）**：你截图里候选出现后 t 又由2.08变2.04，旧候选因文档revision变更按一致性失效；新revision的450ms安静防抖尚未发请求时，TTS恰好结束会直接sendPrompt启动真实回合，抢在替代预取之前导致候选“神秘消失”。现自动推进在最后Step先集中`armNextPrefetch`并await IPC确认后端inflight已登记，再sendPrompt；后端`try_apply_prefetched_turn`原生的join逻辑会等待该替代影子任务并提升，不再重复烧一遍真实回合。已派出但尚未完成的promise也会被await，避免刚点火的450ms定时器竞态。新增Rust生命周期事件`queued`仅带jobId/turnKey/baseRev/nextStepNumber等元数据；前端store `pendingStepPrefetch`在最后Step之后显示不可点击的下一Step数字+Loader2旋转环+高亮连线，ready后换成蓝色候选，discard/消费/切换会话清除；自动重新预取时toast提示按新版本重建。前端175/175、tsc0；Rust prefetch::tests 2 passed。该轮APK 56,559,922字节 SHA-256 `f52c66dc8373651e49c010e784d1ba9da0317a6f7932668ed25cc943ccb32f3c`（后继3D文案修复包已替代），Pad407a2949当时PID31529；该轮实机保留已完结的Step6状态，加载环UI由静态回归覆盖，未伪造实机截图。见HANDOVER §129。
- **审计Item35小修：3D upsert replace:true 的成功提示（同beta.38源码）**：`mathboard3d_upsert`整体替换原先复用增量计数提示“新增N个、更新0个/新增0个”造成AI误判。现`replace:true`成功文案明确“已整体替换…现为该批N个对象，当前共M个对象…”，增量路径仍分别报新增/更新；不改任何写入语义。新增Rust tokio回归验证替换后文档确实只剩新批次并检查提示。测试定向通过；该轮APK 56,559,922字节 SHA-256 `0ba73a7fed02e99ce325aedd45444eac0ba343b0398f66a7f08ffb0c344b5bc0`（后继会话注册表/日程no-op修复包已替代），Pad407a2949当时PID3765并冷启到Hub截图`.tmp/r27-final-smoke.png`。见HANDOVER §130。
- **审计收尾：新会话文件注册表、删除不存在日程不再dirty（同beta.38源码）**：`notebook_create_session`插入的新课堂原先把`stage_file_active_ids/stage_file_active_names`留None，紧接创建/选择同类型文件会被“缺少 id 注册”拦住。现按前端`ensureStageFileRegistry`同一规范初始化目标舞台主文件id `sf-{sessionId}-{kind}-primary`及默认文件名（无文件舞台为Some空表），与`sel`/`file_create`读取约定一致。`delete_study_schedule`以前对不存在id也`revision+=1`且无UI effect导致无意义dirty/保存；现仅真实移除才自增revision并返回CanvasMutated，miss严格不改文档/不发保存。`kernel-tools --lib` **89 passed**（含2条新tokio回归）；该轮APK 56,559,922字节 SHA-256 `79a6ad3ad520789abfc158273b5e356705bcf65021d9582feb5a510389497483`（后继file-id历史清理包已替代），Pad407a2949当时PID6624、冷启Hub正常`.tmp/r28-final-smoke.png`。见HANDOVER §131。
- **审计Item32收尾：后端切换/新建同类型文件清理规范file-id Step历史（同beta.38源码）**：`study_file_select`与`study_file_create`原先只`step_histories.remove(旧kind key)`，旧活动文件的规范id键仍留着旧Step，可能被后续同一文件误认成私有历史。现select同时删除旧活动`current_id`键，并像前端`bindStepHistory`一样按新活动`target.id`绑定`target.steps`（空则删键）；create同时删除legacy kind键和归档的旧活动`current_id`键，新空白文件不带旧历史；`stage_files`归档快照中的旧Step保持完整无损。新增Rust tokio回归实际走create_session→study_file_create→study_file_select，核验两个阶段的键清理和归档保留；`kernel-tools --lib` **90 passed**。该轮APK 56,559,954字节 SHA-256 `f0f90d2fbff524313012c99d6dd591d8d3e8e5c02794a020b30d3f7eea23c618`（后继试题完整性修复包已替代），Pad407a2949当时覆盖安装PID8274、冷启Hub正常`.tmp/r29-final-smoke.png`。见HANDOVER §132。
- **审计Item32收尾：试题空卷/重复ID/省略paperId误批改（同beta.38源码）**：`exam_create_paper`现对过滤非空stem后的0题试卷直接`InvalidArgs`，不写试题集/revision/effect；每题有效ID用HashSet检查，重复返回错误并整批不写（空stem仍按旧语义跳过，不参与占ID）。`exam_grade_submission`省略paperId只选已交卷且无总评的待批试卷，没有就明确报错且不改状态；不再回退到最新未交卷试卷强制submitted=true。显式paperId仍保留原来的批改契约（允许老师指定批改，不改变既有测试行为），本次无待批的“非空试题集”错误有独立清晰提示，空库仍保留旧错误文本。新增tokio回归覆盖空卷、重复id的无副作用拒绝、无已交卷时省略paperId不改文档、真实已交卷目标被正确批改且另一份未交卷不动。`kernel-tools --lib` **91 passed**。该轮APK 56,559,954字节 SHA-256 `59932db1dfcce2abea41c0b465a223006368638b6208ee0f1e325095fda88961`（后继上传文件名净化包已替代），Pad407a2949当时覆盖安装PID9957、冷启Hub正常`.tmp/r30-final-smoke.png`。见HANDOVER §133。
- **审计Item32收尾：上传资料文件名控制字符/保留设备名净化（同beta.38源码）**：`kernel-vault/src/materials.rs`的两个上传落盘分支（bytes/base64共用、import_study_file）原只替换`<>:"/\|?*`，控制字符（含NUL/CR/LF）直入`sources/`文件名，且未按Win32语义处理保留设备名与尾部点/空格。现抽同一`sanitize_material_file_component`：所有Unicode control及非法字符→`_`，去尾部点和空格，空/./..回退`study_file`，CON/PRN/AUX/NUL/COM1-9/LPT1-9（忽略大小写、带扩展名仍识别stem）前加`_`；保留UUID前缀避开冲突。新增2个kernel-vault单测核验纯净化与实际save_uploaded_bytes落盘文件名；`kernel-vault --lib`全量 **13 passed**。该轮APK 56,559,954字节 SHA-256 `82000066684ed7229622eb1e2fcd3db2877a5d730910374719acdb4deb24840f`（后继XML实体单遍解码包已替代），ZIP CRC/apksigner/SIGN=0通过；当时Pad407a2949从ADB消失（`adb devices`空，重启ADB server与USB枚举后仍无设备，install/force-stop/PID检查均报device not found），因此新包尚未在Pad覆盖安装/冷启，不沿用前包PID证据。见HANDOVER §134。
- **审计Item32收尾：OOXML文本XML实体单遍解码（同beta.38源码）**：`kernel-vault/extractors.rs::strip_xml_tags`原先链式`replace("&amp;","&")`再替换`&lt;`等，导致`&amp;lt;`被二次解码成`<`，且完全忽略`&#65;`/`&#x42;`数字字符引用。现统一`decode_xml_entities`单次从左到右扫描：命名实体一层解码，十进制/十六进制数字引用（含emoji码点）转char，未知/畸形/非法码点原样保留不回退为二次展开；`&amp;lt;`得到字面`&lt;`，`&amp;amp;`得到`&amp;`；标签剥离后仍调用现有trim。新增2个kernel-vault单测覆盖命名/数字/emoji/未知畸形/双层转义与strip_xml_tags；`kernel-vault --lib`全量 **15 passed**。该轮APK 56,560,050字节 SHA-256 `cddbbc082c034d901cb7c119b7a68f61e259f8b0f38dad703c60dc111cd581b1`（后继PDF流解压包已替代），ZIP CRC/apksigner SIGN=0通过。当时Pad仍未连接，`adb devices -l`为空，本包未安装/未冷启，PID未知（Pad仍是上一可装包59932…的PID9957）。见HANDOVER §135。
- **审计Item32收尾：PDF `/FlateDecode`内容流有界解压提取（同beta.38源码）**：`kernel-vault/extractors.rs`原把整个PDF字节当UTF8按括号猜字符串，完全不解压Flate，真实压缩PDF基本抽不到或乱码。现扫描stream关键字（避开endstream、要求换行边界与近邻字典包含`/FlateDecode`），支持zlib及无头的raw DEFLATE回退，单stream解压上限4MiB（先take MAX+1，超限整流拒绝）；仅对解压后同时出现BT文本对象与Tj/TJ算子的内容流抽取literal strings，单结果仍限30,000字节，无有效Flate文本时保留原明文提取。新增`flate2` Rust后端直接依赖（lock仅给kernel-vault补flate2，已有同版依赖无需新下载）；未改原始PDF/缓存。新增3个单测：普通PDF行为、zlib Flate正文、非文本Flate流回退；`kernel-vault --lib` **18 passed**。边界：只支持literal字符串，hex/CID/ToUnicode字库、多页文本重排、加密PDF与复杂流对象仍不完整，不宣称PDF提取全部关闭。该轮APK 56,560,178字节 SHA-256 `c4393df75c10f0ee9cac30352105987cbeeab25876eff214d0b71f3a0c26dfcb`（后继XLSX提取包已替代），CRC/apksigner过；当时Pad仍未连接，adb devices空，本包未安装，PID未知。见HANDOVER §136。
- **审计Item32收尾：XLSX真实单元格值提取（同beta.38源码）**：`extract_ooxml_text("xlsx")`原把sharedStrings.xml和sheet XML都裸strip tags，只得到共享字符串索引数字+单元格标签混杂。现委派`extract_xlsx_text`：先读`xl/sharedStrings.xml`的`<si>`（`<t>`富文本片段无额外插空格并单遍解码实体）成表，再按`sheetN.xml`编号排序，逐`<c>`读取`t="s"`映射shared index、`inlineStr`取`<is>`文本、其他类型取`<v>`（b转TRUE/FALSE，数值保留，XML实体解码），按row切换行、非空单元tab分隔并带worksheet编号头；无sharedStrings/无效index不输出索引。新增1个实际写zip的XLSX单测覆盖共享字符串/富文本拼接/中文/数字/inline/布尔；`kernel-vault --lib` **19 passed**。边界：不解析公式本身、日期样式/合并单元格/多表名映射/空单元格占位不完整。该轮APK 56,576,978字节 SHA-256 `df2ec6a2f67b30ff45afb0e7a7b28af396ef6680473db8ffce9a91fc1c75ee16`（后继PPTX讲稿/顺序包已替代），CRC/apksigner过；当时Pad仍未连接（adb devices空），本包未安装/PID未知。见HANDOVER §137。
- **审计Item32收尾：通用PPTX上传提取按页码排序并带讲稿（同beta.38源码）**：`extract_ooxml_text(path,"pptx")`原按ZIP物理顺序拼接slide XML、文本可能乱页且丢notesSlide；材料阅读器的`extract_pptx_sections`已排序带notes，但上传原文/普通导入还走通用路径。现通用路径委派`extract_pptx_ordered_text`：复用已排序的sections，逐页输出`--- slide N ---`、正文段落，notes存在则`Notes: ...`，页间单换行。新增实际ZIP fixture按slide2先于slide1的乱序写入，断言sections索引[1,2]、notes各就各位和通用输出精确顺序；`kernel-vault --lib` **20 passed**。未解析母版/版式继承文本、备注母版占位、图片OCR等，不称PPTX提取完整。最终APK 56,577,010字节 SHA-256 `e01306a0a6ca4941dfead1a11f21957e76bd7e6b5827f1273cb16a304971b878`，CRC/apksigner过；**Pad仍无ADB连接**，新包未安装/PID未知。见HANDOVER §138。
- **AUDIT_2_1_0_BETA38.md 跟进（开发中，尚未重打包）**：①录音占位不再向用户暴露 AudioWorklet/ScriptProcessor 调试标签，开发诊断只留 audio.ts 的 console.info；startWavRecording 在创建 AudioContext 后如 suspended 则调用 resume（900ms race），仍未 running 就抛错走原有 cleanup（停轨/关context），避免零采样误报太短。②web_fetch 改用 typed parsed.host() 匹配 IPv4/IPv6/Domain，IPv6 字面量使用无括号规范 host+直接 SocketAddr，不再误走 lookup_host；私网/loopback拒绝继续。③Skill 直接 load 在 canonicalize 前逐组件检查 symlink，读取非规范化 candidate，frontmatter 别名回退也不再先 canonicalize；目录描述/name 进行 XML 转义防止提前关闭 available_skills/system-reminder。前端176/176、tsc0；kernel-tools 91 passed；kernel-skills 12 passed。按用户要求停止打包并用 Windows dev 调试：已在 .tmp/dev-data 启动 pnpm tauri dev（需 TEMP/TMP=.tmp 否则 ring 构建失败），窗口正常显示，跳过引导观察新笔记本界面；未完成真实麦克风采样或 IPv6 网络端到端。**未生成新APK，release仍是§138的 e013… 旧包**，不得称本轮修复已安装。见 HANDOVER §139。
- **按项清空密钥（仅作废对应密钥，不是全局清空；开发中未重打包）**：按用户澄清撤销全局清空方案。DeepSeek 官方 API、OpenCode Go 在已配置且任意来源（含 dsh-compat/env）下显示各自的「清空密钥」；官方 key 已保存到应用 keychain 时走原清理，若仍来自只读 ~/.dsh 或环境变量则在 `auth_prefs.json` 的 `clearedApiKeyRefs` 写入按 ref 的持久 tombstone，`resolve_api_key` 跳过该 ref 的外部回退，不修改 ~/.dsh 文件/环境变量，也不影响 OpenCode 或其他 key。重新保存该 ref 成功会移除 tombstone。AnySearch 的单项按钮统一文案。自定义提供商新增 `clear_custom_provider_key(id)`：保留名称/URL/协议/模型，只删自己的 keychain ref并失效模型缓存，未知 id/同 ref 冲突拒绝；编辑表单逐提供商显示清空按钮。本地语音 `localApiKey` 输入旁单独「清空密钥」，持久化失败回滚 store。前端180/180、tsc0；kernel-auth **25 passed**；cargo check host通过。Windows dev 实测本地语音清空后配置仅 localApiKey 变空（端点/模型/音色保留）；DeepSeek API 的 dsh-compat 项在 dev 已清除且仅 `DEEPSEEK_API_KEY` 留 tombstone，OpenCode Go仍保持。未重新打包 APK，release仍旧。见HANDOVER §140。
- **AUDIT_2_1_0_BETA38 跟进：web_search/web_fetch 审批信息与取消（开发中，未重打包）**：web_search 审批文本不再硬编码 AnySearch curl；按实际模式/active_provider/tag 生成首个真实 endpoint（DeepSeek 官方 search 或 AnySearch search），auto 的官方→AnySearch 回退也写明；包含完整 query、count、tag，不再隐藏外发关键词。web_fetch 不再截断到600字符，完整目标URL进入审批文本并说明可能走 DeepSeek fetch/AnySearch extract/直连的路由。审批之后的网络+重试阶段包在 `cancellable_web_execution(ctx.cancel, future)`：biased tokio::select 遇回合取消立即返回 `WEB_CANCELLED: 回合已取消` 并drop在途reqwest/stream/retry future。新增4个dispatch_web测试（来源/完整关键词、>600URL/路由、在途取消、已取消不poll），kernel-tools全套 **95 passed**。未做真实联网审批界面/取消实测，未重打包APK。见HANDOVER §141。
- **AUDIT_2_1_0_BETA38 跟进：命令权限误报与绕过（开发中，未重打包）**：Python `open()` 风险判断不再扫描第一个文件名参数里的引号字面量，仅检查顶层逗号之后的 mode 参数，`open("war")/...`不再误报为写入，`open(path,'w'/'a'/'x'/r+/w+/wb)`及`mode=`仍为高危。PowerShell在`powershell/powershell.exe/pwsh`后识别`-e/-ec/-en/-enc/...`编码命令缩写（`-Command/-File`后的脚本文本不再当开关），无关`grep -e`不误伤。只读快路径的`/s /b /q /w /d`仅豁免Windows `dir`，POSIX `ls /s`等按根路径拒绝自动放行。POSIX `date`裸时间操作数(`date 122100002026`)、`-s...`、`--set...`列入`system-time-change`高危，非设时显示仍可只读放行。`kernel-tools`全量 **98 passed**（+3）。未处理同审计的`record_audit`异步线程同步append/0600权限，不称 permissions 全关闭。见HANDOVER §142。
- **AUDIT_2_1_0_BETA38 跟进：IPC 存储 ID 校验补全（开发中，未重打包）**：`validate_document_ids`除文档/会话/资料外，现在校验顶层及会话stage_data内cards、notes，顶层和会话的stage_files id及其中嵌套cards，所有活动/舞台Step快照里的cards id，以及concierge_sessions id；非法路径字符、空值、超128字符直接拒绝文档保存。`get_session_telemetry`先校验notebook_id/session_id；`synthesize_speech`经`validated_speech_notebook_id`对非空notebook_id做同一边界校验。新增host Rust两测（样本文档注入`../escape`/`bad/session`/嵌套卡，以及安全/空/非法speech id）和前端静态回归2项；host lib过滤 **2 passed**，前端 **182/182**。未处理 SpeechConfig.localApiKey 明文/Android `.secrets.json` 明文及ZIP同名覆盖，不称Item6全关。见HANDOVER §143。
- **AUDIT_2_1_0_BETA38 跟进：笔记本 ZIP 同名目标不再静默覆盖（开发中，未重打包）**：`extract_bundle_files_from`逐条计算最终落盘路径，按工作区相对路径小写归一化登记全部附件目标、`audio/files`扁平化后的`voice/<file>`目标及配音`.mime` sidecar。后续条目命中同目标（大小写不敏感、附件与voice跨类别、不同目录音频扁平撞名、异扩展同stem的MIME sidecar）即报错fail-closed，不再File::create覆盖先前内容；导入外层删除刚创建笔记本回滚。仍不设应用层大小/条目上限。新增3个host传输回归（规范化同目标、嵌套/跨类别扁平冲突、大小写与sidecar冲突）；host lib全套 **15 passed**。未做GUI ZIP导入实测，未重打包。见HANDOVER §144。
- **AUDIT_2_1_0_BETA38 跟进：MathMarkdown PUA占位符冲突（开发中，未重打包）**：新增`uniqueMathPlaceholderPrefix(source, kind)`为每次inline/block渲染选择确定性的、在源中不会出现的E000/E003…E002私有前缀，取代固定`E000T{idx}E001`/`E000B{idx}E001`；替换、块识别与最终恢复均使用该次prefix。用户正文中的旧占位符或刻意构造的近似前缀保持字面文本，不再被替换为KaTeX/图表HTML或空串。前端185/185、tsc0；新增纯helper与源码接线3项回归。仅修占位符碰撞；审计同条“任意段落内部流式输出仍触发整块innerHTML重建”尚未解决。见HANDOVER §145。
- **AUDIT_2_1_0_BETA38 跟进：权限审计写入移出异步工作线程并收紧Unix权限（开发中，未重打包）**：`ApprovalGate::record_audit`改async，所有approval/dispatch_exec调用点await；JSON序列化后在工作区内`spawn_blocking`追加，保持批准→执行审计顺序而不再同步I/O阻塞Tokio线程。Unix（含Android）新建时OpenOptionsExt mode0600并对已有日志set_permissions0600；Windows未额外设置ACL。新测试验证两次await写入两行、JSON字段与顺序（Unix分支断言0600）；kernel-tools全套 **99 passed**。仍按原诊断需要记录完整脚本文本，未做脱敏/轮转/防篡改，不宣称整个审计日志功能完善。见HANDOVER §146。
- **Windows dev + CUA 补证（未重打包）**：恢复 Windows Tauri dev（PID116384，最新3503fab源码，TEMP/TMP=.tmp，数据.tmp/dev-data），用CUA在真实WebView2窗口新建dev-only笔记本「Windows CUA 审计回归」和Markdown笔记，向源码编辑器写入旧`E000T0E001`/`E000B0E001`私有标记与`$x^2$`/`$\frac{1}{2}$`，实际分屏预览中旧标记保持为字面缺字方框、公式正常排版，笔记本持久化文件确认原文两个标记和公式均在。没有修改正式数据或产生新APK；真实麦克风、Pad、Linux仍待验证。证据`.tmp/r45-pua-markdown-actual.webp`，见HANDOVER §147。
- **Windows dev + CUA 实际发现并修复：麦克风权限等待无反馈/可永久卡住（开发中，未重打包）**：点击语音按钮后原接口在getUserMedia awaited无任何UI状态，CUA实测超过5秒只聚焦、无提示且请求挂起。`UnifiedComposer`新增startingRecording：立即显示「正在请求麦克风权限…」与Loader2，aria-busy/disabled防重复点击，成功转录音/失败都finally清状态。`startWavRecording`将getUserMedia权限请求与15秒上限竞速；超时提示「等待麦克风权限超时，请检查系统隐私授权后重试」，若权限超时后才迟到批准则立即stop所有轨道防麦克风残留。CUA热更新后真实点击：立即出现pending spinner/按钮disabled，约15秒后变回可点击语音按钮并toast该超时错误。未获得真实麦克风授权或采样。同步更新因async record_audit变旧的2处静态断言；tsc0、前端**187/187**。证据`.tmp/r46-mic-permission-pending.webp`、`.tmp/r46-mic-permission-timeout.webp`。见HANDOVER §148。
- **AUDIT_2_1_0_BETA2 Item19 TTS门控/流缓冲（部分修复，未重打包）**：前后端公式门控识别equation/equation*/align/align*/…共15种顶级数学环境（代码围栏/行内代码遮蔽后检查，空环境不算）；TTS前端门控的引用块围栏记录quoteDepth，离开引用块的未闭合围栏不再吞掉后文公式，Rust masking同步；前端围栏关闭检查改线性字符比较，去掉围栏内逐行new RegExp。Rust collect_read_script按max_chars*8+1024字节限制增量缓冲，超限在流结束前即拒，最终清洗后字符上限保留。验证：tsc0、前端187/187、kernel-runtime lib **57 passed**（含TTS定向5项）。精确英文价格句已由现有numeric规则判false并新增回归，不声称本轮新修；Markdown围栏整体、mermaid/笔记预览等Item13及真实模型读稿转写仍未完成。见HANDOVER §149。
- **AUDIT_2_1_0_BETA38 Item13 / BETA2 Item18 Mermaid误清洗（部分修复，未重打包）**：`sanitizeMermaidFlowchart`复用同一函数前先由`isFlowchartMermaidSource`识别首个实际图类型（跳过空行/`%%`注释，支持首部YAML frontmatter）；只有flowchart/graph继续引用清洗，sequenceDiagram/classDiagram/stateDiagram/erDiagram等原样返回。Node复现原函数把`calls foo(bar)`改成`foo("bar")`、`result[0]`改成`result["0"]`；修复后实际Windows dev+CUA插入```mermaid sequenceDiagram与flowchart，WebView2两者均ready渲染、Alice/Bob调用文本`calls foo(bar)`、`result[0]`及流程节点`计算 f(x)`/`条件?`可见，无错误覆盖。前端**190/190**，tsc0；证据`.tmp\r48-mermaid-sequence-flowchart-actual.webp`。其它MarkdownNotePreview/markdownFences/MathMarkdown流式未完成。见HANDOVER §150。
- **AUDIT_2_1_0_BETA38 Item13 / BETA2 Item17 MarkdownNotePreview公式与大纲（部分修复，未重打包）**：新增纯`noteMath.parseNoteMathAt`：单`$`内容走与TTS相同currency判定，`$10 到 $20`不误判；扫描closer时跳过`\$`，遇到成对反引号inline code直接拒绝该opener，使未闭合`$a`不吞代码也不抢后面真公式，后续`$E=mc^2$`正常渲染；保留`$$…$$`/`\(…\)`/`\[…\]`。大纲改由与预览同一MarkdownIt实例`.parse()`产出的heading tokens经`noteOutline.outlineFromMarkdownTokens`生成，涵盖setext/引用/列表内标题，ids与渲染heading_open计数一致；删除仅匹配行首ATX的旧regex。纯函数tests4项（含tokens），tsc0、前端**194/194**；Windows dev+CUA真实WebView2输入货币/未闭合代码/转义美元/LaTeX定界符混合fixture，截图与无障碍树确认`$10 到 $20`字面、code span完整、后续E=mc²排版、\\$5显示为$5、\\(a+b\\)渲染，5个大纲项对应md-note-h-0..4且预览节点id一致。证据`.tmp\r49-note-preview-currency-headings-actual.webp`。流式未闭合围栏报错闪烁仍未修；见HANDOVER §151。
- **AUDIT_2_1_0_BETA38 Item13 编辑期未闭合图表围栏闪烁（部分修复，未重打包）**：`transformFencedBlocks`的FenceBlock新增零基startLine，新增纯`findUnclosedFence`只返回到达EOF的未闭合尾部；`MarkdownNotePreview`在渲染前识别未闭合mermaid/chart/mathboard，只渲染完整前缀HTML并追加非hydrating `pendingFenceHtml`（role=status「正在生成图表…」等），不再对半截JSON挂载图表渲染器显示错误卡。新增3项回归（startLine/closed边界、pending标无data attr、组件接线），tsc0、前端**197/197**。Windows dev+CUA真实输入`​``echarts`半截bar JSON：预览保留标题/粗体前缀并显示「正在生成图表…」，无渲染失败/data-jj；补成有效完整JSON并闭合后真实ECharts柱状图渲染、pending消失。证据`.tmp/r50-note-pending-chart-actual.webp`、`.tmp/r50-note-valid-chart-actual.webp`。markdownFences引用块占位续行/4空格列表、MathMarkdown流式全量重建等仍未修。见HANDOVER §152。
- **AUDIT_2_1_0_BETA38 Item13 / BETA2 Item17 引用块多行围栏占位（部分修复，未重打包）**：`transformFencedBlocks`的FenceBlock新增`quote`原始前缀，renderBlock可返回`{html,standalone:true}`；MathMarkdown对任何带quote的块（图表/画板/普通代码）返回standalone，多行私有token不再被逐行加`> `而变成blockquote内段落，留在顶层由恢复阶段替换为真实HTML。默认string回调仍沿用引用前缀round-trip（mathSpeech等不变）。新增回归：引用chart块startLine/quote保留，standalone输出为`> before`+空行+顶层TOKEN+空行+`> after`；组件接线断言。tsc0、前端**198/198**；Vite HMR已应用到Windows dev进程并回到dev hub无报错（本轮未在GUI构造MathMarkdown模型气泡，不宣称实际引用图视觉验收）。证据仅为逻辑/静态测试。4空格缩进列表围栏、MathMarkdown流式段落内部全量innerHTML仍未修；无重打包。见HANDOVER §153。
- **AUDIT_2_1_0_BETA38 Item13 / BETA2 Item17 4空格列表缩进围栏（部分修复，未重打包）**：`transformFencedBlocks`新增列表内容列状态（识别`-/+/*`与有序列表标记的contentIndent），仅在列表容器内允许额外缩进最多3列识别反引号/~围栏，开围栏总indent记录并在正文/关闭行剥离最多该列数；顶层4空格缩进代码块仍原样不误判。正文保留相对缩进（如`  A-->B`）。真实Windows dev+CUA在dev笔记输入`- 列表项`后4空格缩进未闭合mermaid：列表正常、显示「正在生成流程图…」；加4空格闭合后实际渲染A→B流程图。纯transform回归同步证实body缩进、startLine与反例。tsc0、前端**199/199**；证据`.tmp/r52-list-indented-fence-pending.webp`、`.tmp/r52-list-indented-fence-rendered.webp`。MathMarkdown流式段内innerHTML、多列表嵌套/制表缩进全兼容未宣称；无重打包。见HANDOVER §154。
- **AUDIT_2_1_0_BETA38 Item12 后半 / BETA2 Item22 流式段落内增量DOM（开发中，未重打包）**：`MathMarkdown`不再因closing标签移动退化成`container.innerHTML`全量替换；新增`utils/domMorph.ts::morphHtmlIntoElement`用template解析新HTML并原位reconcile节点（相同tag/namespace复用并同步attrs，文本/注释nodeValue原位改，子项差异增删）；同源`data-jj-source`的已水合diagram/mathboard占位节点整体保留（含ready状态、SVG/Canvas子DOM）。旧append-only startsWith快路径保留，首次渲染也走morph；hydration quota/cleanup仍计connected ready节点。真实Edge DOM测试：marker/SVG/段落/文本节点strict same，正文变长`hello→hello world`，列表旧项更新/新项追加；改源后旧SVG断开、新占位pending。新增静态回归+更新旧round27断言，tsc0、前端**201/201**。未在Windows dev构造MathMarkdown流式聊天气泡实测时序，不宣称真实模型流式验收。见HANDOVER §155。
- **AUDIT_2_1_0_BETA38 性能Item3：ProgressSection四个count-up rAF合并（开发中，未重打包）**：motion新增`useCountUpMany(targets,durationMs)`，以targetSignature依赖、previousRef逐项保留进度、一个rAF tick批量setValues完成全部数值，reduced/零时长/无rAF直接到目标；`useCountUp`变单值薄封装保持旧调用API。ProgressSection的pct/strong/needsWork/notStarted四项改一次useCountUpMany+map(Math.round)，从4个并行rAF循环减到1个。新增静态回归（单hook单初始rAF+同tick续约、组件只用many且无旧单值调用）；tsc0、前端**202/202**。CUA确认Windows dev HMR后进度空态正常显示无ErrorOverlay；dev无课程进度，未在GUI观察非零动画值，不宣称全性能审计通过。无重打包。见HANDOVER §156。
- **AUDIT_2_1_0_BETA38 功能Item2：多模态图片MIME错标（部分修复，未重打包）**：新增纯`imageDataUrl.parseImageDataUrl`：按`data:image/<token>;base64,`实际捕获MIME（支持`image/svg+xml`中的+号等），只裁真正header，裸base64默认PNG。`MaterialViewerModal`原图整页与PDF/图片捕获路径都保留真实mediaType，capturedCrop状态/两处startNewSession images用真实值，不再一律`image/jpeg`或`^data:image/\w+`误切SVG。Rust `pin.rs::split_image_data_url`保留PNG/JPEG(含image/jpg归一)/WebP/GIF并精确去header，裸payload默认PNG，未知/非base64保持旧fallback；ask_region_pin的Message::user_with_image用解析出的media_type。前端新增2项MIME/静态测试，全套**204/204**、tsc0；Rust新增2项pin_mime测试通过（kernel-runtime filter2passed）。注意SVG按真实image/svg+xml传递，Vision API是否接受仍未验证；该处当时未修；随后§158已为ask_region_pin模型等待加60秒timeout，但独立CancellationToken/调用方turn取消仍未接入。见HANDOVER §157。
- **AUDIT_2_1_0_BETA38 功能Item2 Pin等待有界（部分修复）**：`pin.rs`新增`PIN_ASK_TIMEOUT=60s`，将`llm.stream(req, CancellationToken::new())`及全部增量收集包进`tokio::time::timeout(PIN_ASK_TIMEOUT, collect).await`；超时返回`PIN_ASK_TIMEOUT`错误、不写PinTag；drop future可取消在途HTTP。仍无法由发起turn/用户取消（Tauri ask_region_pin无cancel参数、仍使用独立token），MIME/此超时之外不宣称整条完成。Rust pin tests2passed、前端新增静态断言后**205/205**；无真实模型超时GUI实测，无重打包。见HANDOVER §158。
- **AUDIT_2_1_0_BETA38 性能Item2：Concierge两条流式路径按帧合批（开发中，未重打包）**：新增`utils/conciergeDeltaBatcher.ts::createConciergeDeltaBatcher(append,assistantId)`：reasoning/text delta只进pending数组，同一帧只预约一次rAF（无rAF时setTimeout16ms），连续同kind合并、reasoning/text交错保持原时间线顺序（逐chunk应用appendTimelineDelta）；默认tick一次store projection；flush幂等取消待执行frame并立即应用。普通管家sendConciergePrompt与系统triggerSystemConciergeSync两条流均改用该batcher；所有非delta事件（tool-started/finished、ui-effect、审批/提问、error等）先flush再处理，成功后、catch、finally均flush，避免工具/错误/完成越过未显示正文。`useCountUpMany`等既有动效不回归。新增真实Node伪rAF单测验证同帧多delta仅1次append、合并结果/交错timeline顺序、flush取消frame/幂等；静态断言两条路径接线和8处flush。tsc0、前端**207/207**。仅真实函数单测与接线，未做真实模型流式GUI timing/profiler；无重打包。见HANDOVER §159。
- **AUDIT_2_1_0_BETA38 功能Item4移动端批修（部分，未重打包）**：ExamBankView试卷侧栏由`md:overflow-y-auto max-h-56`改为所有宽度可滚动`overflow-y-auto overscroll-contain touch-pan-y max-h-56 md:max-h-none`，窄屏多试卷不再裁死，桌面仍分栏内部滚动。UnifiedComposer拍照/相册/文件三个DropdownMenu.Item去掉脱离手势的setTimeout80ms，改为在同一次onSelect内同步隐藏input.click；为加号、麦克风各状态、停止、发送、关闭资料选择补显式aria-label（不再仅靠title）。新增`tests/mobileInteraction.test.mts`3项（窄屏滚动类、三触发器同步click且无旧timer、七态aria-label）；tsc0、前端**210/210**。未做Android真机触屏/文件选择器实测；assistant试卷管理并无既有rename/delete实现、contextmenu仅打开/复制，本轮未新增；window.confirm/CommandApprovalCard/safe-area仍未修，不宣称功能Item4关闭。见HANDOVER §160。
- **AUDIT_2_1_0_BETA38 功能Item4审批卡批修 + Windows dev CUA实测（部分，未重打包）**：CommandApprovalCard.confirm命令面板硬编码`border-white/10`→语义`border-[var(--md-sys-color-outline-variant)]`，浅深主题可见；新增`approval-countdown`按expiresAt每秒计算剩余秒（派生非陈旧state），0显示“即将超时”，`aria-label=距离超时约N秒`，interval cleanup；既有deadline精确timeout/响应防重入未动。新增2项approvalCardUx静态回归；tsc0、前端**212/212**。Windows dev经CUA实际展开Composer“添加图片或文件”菜单，观察无障碍项，用窗口截图坐标点击“添加图片/相册”，确认原生“打开”文件对话框出现（Windows窗口disabled/打开文件名输入/打开按钮），调用取消返回Hub无遮挡，后续HMR编辑后树/两窗口仍正常。此为先前同步input.click修复的真实Windows手势证据，不是Android真机；未构造pendingApproval作审批实际视觉验证。未改window.confirm/safe-area等，功能Item4仍部分。见HANDOVER §161。
- **AUDIT_2_1_0_BETA38 功能Item4去原生confirm + Windows dev CUA实调（部分，未重打包）**：新增app-root `ConfirmActionHost` + `utils/confirmAction.ts` Promise队列/同步外部store：confirmAction不阻塞JS线程，新请求会先resolve旧请求false并替换；resolve只认当前id，监听者更新Radix Dialog（Title/Description、取消/危险确认按钮），Esc/遮罩/取消resolve false。`NoteEditorView.onDelete`异步 await confirmAction，await后再次检查mainlineLocked，取消不清timer/不删笔记；StepMenuItems先关菜单再await全局确认，同意才deleteStep（解决菜单卸载丢本地state）。App根挂Host。新增真实Promise单测及静态回归，更新mainlineBranchPolicy旧window.confirm预期；tsc0、**214/214**。Windows dev经CUA：重启后打开PUA笔记→调用“删除当前笔记”→看到真实应用内Radix确认窗（标题/不可撤销/取消/删除笔记），保留原笔记不点确认→invoke取消→验证回到已自动保存笔记页且删除按钮仍在。曾因Vite FS watcher EBUSY/旧HMR动态导入缓存出现错误边界，重启dev后正常，是开发watcher问题非生产数据丢失。未在CUA实删/验证Step右键确认路径，未重打包。见HANDOVER §162。
- **AUDIT_2_1_0_BETA38 功能Item4 safe-area适配（实现完成，真机待验，未重打包）**：index.html已有viewport-fit=cover；App根`jj-safe-area-frame`包住整壳（含TopBar/StageFooter/UnifiedComposer真实flex底部）。index.css新增box-sizing border-box +四向env(safe-area-inset-top/right/bottom/left,0px) padding，桌面env=0保持画面；避免只给固定header/footer补导致重叠。mobileInteraction新增静态回归验证meta/根class/四向env/fallback；tsc0、前端**215/215**。HMR后CUA树确认Windows dev Hub仍正常无错误边界；未在带刘海真机或Android WebView看到实际inset pixels，不宣称真机验收。见HANDOVER §163。
- **AUDIT_2_1_0_BETA38 动效/无障碍Item1：减弱动态时键盘焦点环消失（修复，未重打包）**：index.css原`input/textarea/select:focus-visible`与`:where(button,a,summary,role=button,tabindex):focus-visible`规则错误放在`@media (prefers-reduced-motion: no-preference)`内，OS reduce时整块失效；现移出为无条件基础可访问性规则（语义primary outline、2px offset、input focus-ring），仍保留原no-preference过渡/按压/弹出动效。未改变reduced/off动画策略、usePresence、full覆盖等其它动效条目。新增focusVisibility测试；tsc0、前端**216/216**。见HANDOVER §164。
- **AUDIT_2_1_0_BETA38 动效Item4：usePresence首次挂载open状态跳过入场（修复，未重打包）**：usePresence新增entered状态（初值=open保留首屏已开），关闭/open再打开时mount true后第一帧仍返回state=closed，下一requestAnimationFrame才entered=true；取消frame防快速关闭泄漏，退出仍由mounted+closed控制；初始即open不延迟。这样Sidebar/ChatDrawer/Scrim/RetryBanner/Toast/Settings进入有closed→open CSS起值可过渡。新增resolvePresenceState真实状态单测+接线检查；tsc0、**217/217**。仅修入场起点，桌面抽屉宽度死过渡/off语义/动画叠播等仍未修；未做真实视觉timing。见HANDOVER §165。
- **AUDIT_2_1_0_BETA38 动效Item3残余：reduced/off/system reduce下加载spinner被冻死（部分修复，未重打包）**：index.css末尾新增`html:not([data-jj-capturing]) .animate-spin { animation-duration:1s!important; animation-iteration-count:infinite!important; }`，在全局动画压缩规则后用功能性例外保持未知进度旋转（包括系统reduce）；`data-jj-capturing`排除确保截图/导出仍冻结。reduced与off其余语义仍未分化，颜色/淡入等仍被压到0.001ms；不改off/描述。新增loadingMotion静态回归；tsc0、**218/218**。见HANDOVER §166。
- **AUDIT_2_1_0_BETA38 Item8：教学/Concierge异步回合三路合并notebook概览（高优先级核心修复，未重打包）**：新增Rust `sessions::merge_by_id(base,live,incoming,key)` 三路合并topics/focus_lessons/schedules；live并发新增/修改/删除优先保留，live未改项接受AI修改或删除，AI新增项无冲突才追加。`persist_turn_doc_update_from_base`/`persist_concierge_doc_update_from_base`从真实turn起始快照做base；turn三个阶段（standalone exam、中间stage增量、final）和Concierge两处增量/最终均传入`doc_snapshot`。标题仅在base→turn变化且live仍等base时接受AI更新；无base旧API维持旧行为为兼容测试调用。TopicProgress/FocusLesson/StudySchedule派生PartialEq。真实Rust三路合并单测（用户编辑/删除/新增与AI修改/删除/新增冲突）通过；kernel-runtime sessions全15项通过，无warning。**未**完成cards/edges/ink/mindmap/notes/mathBoard/pinTags/branches等所有文档域并发合并、Concierge建会话sessionId联动或工具围栏；见HANDOVER §167。
- **AUDIT_2_1_0_BETA38 Item9三处围栏（重大部分，未重打包）**：Concierge历史改为始终按`effective_cid`从`doc_snap.concierge_sessions`查找（缺则legacy `concierge_messages`），新线程不再误读原始session旧消息；命题老师不再把`user_prompt`前600字拼进system角色（用户文本只经末尾user/含图消息传入，防角色注入）；StudyToolContext.cancel由None改`Some(cancel.clone())`，回合cancel可到达Concierge工具。`sys_prompt`去mut。新增对照/去角色/取消接入测试，kernel-runtime concierge_routing_tests **2 passed**无warning。10轮静默退出/上下文压缩等仍未修；见HANDOVER §168。
- **AUDIT_2_1_0_BETA38 Item9：Concierge固定10轮静默退出改共享ToolLoopBreaker + 显式失败（修复，未重打包）**：concierge.rs `for _sub in 0..10`移除，改`loop`自然结束；每轮计算tool name+args签名/起始document.revision，统计all_errors与ui_effect/revision进展，调用turn::ToolLoopBreaker::observe(signature, all_errors, progress, false)，6轮同call/all-error熔断；未完成时记录reason，cancel仍优先return；熔断向RuntimeEvent::Error发`TOOL_LOOP_CIRCUIT_OPEN`并把警告追加accumulated_text/持久化，保留已经产生的工具消息/进度不再无声成功收尾。长合法链不再被10轮任意截断。新增静态锁定，concierge_routing_tests2 passed无warning。Concierge上下文压缩仍未接入；真实模型多轮工具集成未跑。见HANDOVER §169。
- **AUDIT_2_1_0_BETA38 Item8：Concierge建会话ID断裂/幽灵会话（修复，未重打包）**：新增`mergeIncomingSessions(current,incoming)`仅追加Rust新id、不替换已有本地行；conciergeActions两条canvas-mutated handler均合并`incoming.sessions`，避免autoOpen:false后续saveDocument抹掉Rust新session。`session-created`保留effect.sessionId，pendingCreates传递；`startNewSession` opts.sessionId存在且在flushed.sessions找到时复用该id/已有stageData/messages并去重，不再随机造第二ID；未找到仍原随机路径。新增真实merge单测+接线；tsc0、前端**220/220**。仍未做真实Concierge模型建会话GUI/并发保存测试；见HANDOVER §170。
- **AUDIT_2_1_0_BETA38性能Item5：自定义Provider配置原子写盘、错误透传、不再持RwLock跨磁盘I/O（修复，未重打包）**：CredentialManager新增`custom_providers_mutation_gate: tokio::sync::Mutex<()>`串行upsert/delete/clear-key；upsert/delete在gate内基于clone生成next，释放custom_providers读写lock后用`persist_custom_providers`经spawn_blocking + secrets::write_file_atomic（同目录唯一tmp、fsync、rename、失败清tmp）落盘，成功后才提交内存；序列化/spawn/join/IO错误均AuthError::Storage返回，不再`let _ = fs::write`。`set_api_key`仍在gate内、删除仍先清key；持久化失败内存不变。原secret writer改通用名`write_file_atomic`，secret行为/0600保留。真实Rust测试destination为目录强制rename失败：返回错误、内存不发布；移除后成功落盘、新manager重读可见、无tmp残留。kernel-auth custom_provider定向3passed/0failed。仍保留刷新/写盘时gate串行与原key+config非全有事务，set_document跨I/O写锁未改；见HANDOVER §171。
- **AUDIT_2_1_0_BETA38性能Item1：核心常驻组件窄订阅批修 + Windows dev实际验证**：Sidebar改仅订阅docId/allSessions/examPapers（错题统计用examPapers局部）；ChatDrawer与InlineSessionChat仅订阅doc.sessions；SessionView外层仅sessions/stageFileActiveIds；StageFooter仅doc.steps；StepControlBar仅doc.id/revision/steps/sessions/slideDeck（slideReadiness({steps,slideDeck})/isStepCompletedNow({steps})），所有useShallow不再doc:s.doc。新增静态回归更新旧prefetch断言；tsc0、pnpm test **222/222**。清除旧target/debug进程锁后用最新Rust重编并`pnpm tauri dev`运行；真实CUA打开PUA笔记、确认大纲/预览/已自动保存，打开对话抽屉显示历史消息/会话文件后收起，无ErrorOverlay/runtime error。未做profiler/60fps定量实测，MathBoardView/TeachingBranchLinks等其它整doc订阅未全清；见HANDOVER §172。
- **AUDIT_2_1_0_BETA38性能Item1后续：MathBoardView/教学支线链接/Step分支切换/Concierge卡去整doc订阅**：MathBoardView改四个单字段selector sessions/mathBoard/docTitle/steps，useMemo依赖与activeStep保持；TeachingBranchLinks仅sessions+docId；StepBranchSwitcher仅sessions/docId，stepBranchesFor({sessions})；StudyConciergeCard仅docId/docTitle/conciergeSessions/activeConciergeSessionId。新增静态回归；tsc0、pnpm test **223/223**。HMR后Windows dev实际CUA确认应用回到Hub、学习管家卡与既有笔记入口正常、无ErrorOverlay；未profiler量化、其它stage组件仍整doc。见HANDOVER §173。
- **AUDIT_2_1_0_BETA38性能Item1第三批：Slide/Mindmap/NoteEditor/StageActionControls去整doc订阅**：SlideEditorView仅slideDeck/steps/pinTags，readiness传{slideDeck,steps}；MindmapView仅mindmap/pinTags/paperTheme/paperPattern，编辑hook与图数据继续用这些切片；NoteEditorView仅sessions/notes/activeNoteId，三层只读判定传{sessions}，缺notes本地回退空数组；StageActionControls仅docTitle。新增静态回归；tsc0、pnpm test **224/224**。HMR后CUA实点笔记入口显示源码/大纲/已自动保存无ErrorOverlay；未对Slide/Mindmap/导出运行真实交互测试，未profiler量化。见HANDOVER §174。
- **AUDIT_2_1_0_BETA38性能Item5：session_state写盘与transcript追加移出Tokio线程、JSONL按5MiB轮转（修复，未重打包）**：`store_session_state`改async，clone key/state/dir后`tokio::task::spawn_blocking(write_session_state)`，完成/失败记录日志不阻塞runtime；compaction/turn/prefetch/fork所有生产调用await；session_state_store 7项全过。`append_session_jsonl`改async，entry序列化后spawn_blocking调用`append_session_transcript_line`，旧单日志达到`5*1024*1024`字节先将旧日志移到同名`.jsonl.1`（仅保留一份）再新建；真实单测验证轮转后新文件仅含新行、备份保留旧两行。定向测试transcript1 passed/state7 passed，无warning。load/remove/deletion与vault其它同步I/O、Concierge上下文压缩仍未改；见HANDOVER §175。
- **AUDIT_2_1_0_BETA38动效Item2/3：full覆盖系统reduce + reduced/off语义分化（重大修复，未重打包）**：按钮/输入/Radix dialog-menu-popover进场与关闭规则移出prefers-reduced-motion:no-preference，显式full在OS reduce仍生效；底部系统reduce媒体规则只命中data-motion=system或尚无属性，不再压explicit full。off保留0.001ms+iteration1停止动画；reduced独立规则动画0.001/1次但transition-property仅color/background/border/outline/box-shadow/opacity/fill/stroke，160ms effects easing保留颜色反馈，不保留位移/缩放/旋转；system+reduce使用相同reduced语义；捕获冻结优先，功能性spinner仍最后恢复1s infinite。新增motionSemantics.test；tsc0、pnpm test **225/225**。未实际切换OS Reduce/设置四档测computed style，动效Item4-7仍未完成；见HANDOVER §176。

## 2.1.0-beta.37：视觉返图等待取消、历史截图裁剪与流式订阅收敛（2026-12-21）

- **审计取消链路继续收口**：kernel-tools新增`VisualInspectGate::await_result_until(request_id,rx,timeout,&cancel)`，用select让cancelled与前端回图/超时竞争；取消或超时统一移除pending，迟到的前端回复不会唤醒已停止turn。旧`await_result`保留给非turn调用/测试。
- visual_feedback的Slide/Mindmap/MathBoard/PDF四类返图等待全部改用取消版本；collect入口预先检查取消并提前返回，两处调用点（turn、concierge）把原turn取消令牌传入。未取消时仍按原6/6/8/30秒超时与原反馈内容工作。
- 验证：kernel-tools release测试`visual_inspect_gate_roundtrip_and_timeout`加入稍后cancel场景并通过；kernel-runtime release check通过。前端新增静态接线断言，158/158通过。（这是打包前源码阶段记录，最终Android beta.37见本节末尾交付。）
- **内嵌Python等待**：`run_embedded_python`两个目标实现均接收`Option<&CancellationToken>`，`run_python`与Android shell内联/脚本入口传turn令牌。入口已取消不发job；Android取消后reset worker停止再排新job，但RustPython线程本身仍可能运行到脚本结束（有界worker数仍生效）；桌面回退取消时drop等待future并kill/wait直接子进程（取消实测只在宿主Python单测，不在桌面GUI）。
- **TTS读稿等待超时**：Rust `convert_narration_for_tts`原先把新建CancellationToken交给provider后不设等待上限；现用60秒`TTS_SCRIPT_CONVERSION_TIMEOUT`包住首流等待和collect_read_script，超时返回中文提示并丢弃stream/HTTP future。前端stopSpeaking仍只让Promise失效，没有把取消令牌传给该独立Tauri命令；因此这里是超时保护而非用户点停止即刻中止请求，不能将此子项说成完全关闭。
- **3D图元排序分配缩减**：`buildMathBoard3DRender`改用索引数组排序，避免每个orbit/zoom帧为每个primitive创建`{p,index,key}`包装对象；排序后按原生成索引写入稳定key，画家顺序与DOM身份规则不变。仅减少临时分配，未消除逐帧投影/图元构建，无FPS数据。168/168、tsc通过。
- **压缩前快照对比提交**：`compact_session`在裁剪前保存baseline_history，获取写锁发布裁剪结果或摘要结果前比较当前live history；追加新消息或原地流式delta都会使旧快照被拒并提示重试，不再用LLM等待期间的旧历史覆盖并发更新。仅覆盖compaction内存发布守卫，session_state磁盘写回串行和完整三路合并仍未关闭。Rust compaction 12 passed、前端169/169、tsc通过。
- **右键菜单控制器取消整doc订阅**：关闭状态也挂载的`useAppContextMenuController`只选activeStage与totalSteps/slideFrameCount原语；contextmenu事件发生时从`useAcademyStore.getState()`读取实时doc解析目标，文本提问/幻灯片添页回调同样即时取state，Menu内容读选择到的计数。170/170、tsc通过；无性能基准。
- **MaterialViewerModal订阅裁剪**：始终挂载的学习资料查看模态仅使用笔记本id，去掉整doc订阅，改为docId用于加载、批注保存与effect依赖。168/168、tsc通过；未改其它热点，无性能数据。
- **SettingsView外观订阅裁剪**：设置页原传整doc给AppearanceTab，但只用paperTheme/paperPattern。现在SettingsView只选docPaperTheme/docPaperPattern，AppearanceTab props改显式paperTheme/paperPattern；纸面选择setPaperBackground语义不变。167/167、tsc通过，仍无profiler/性能数据。
- **NoteEditorModal订阅裁剪**：关闭状态也挂载的笔记卡模态从整doc改为只选cards数组身份；查找editingCardId对应卡片不变，保存/删除仍经mutateDocument函数式读取最新状态。166/166、tsc通过；未改其它热点，无性能数据。
- **CreateResourceModal订阅裁剪**：始终挂载的新建对话框不再订阅整doc，只选docId/docTitle/docPaperPattern/docPaperTheme；相册/文件导入、标题显示、纸纹/主题按钮与打开重置effect均保持原值传递。165/165、tsc通过；未覆盖其它模态/Chat/Canvas热点，无性能基准。
- **TopBar订阅裁剪**：顶部栏的头像/标题/阶段/支线面包屑不再依赖整doc引用；selector选择docTitle、docStepsLength、activeSessionTitle、activeStage、branchParentId/Title、hallAvailable等primitive，标题编辑仍用activeSessionId，分支返回仍逐级取sessionBranchParentId。前端更新旧面包屑断言后164/164、tsc通过。其余热点未全改，无帧率数据。
- **UnifiedComposer订阅裁剪**：输入栏不再订阅整份doc，只选择docId、sources数组身份及派生的approvalStage；附件清理effect按docId，来源选择/转换用sources/docId。流式doc替换不改变这些字段时不重渲染输入栏；选择器仍每次store更新计算activeStage。未覆盖Chat/Canvas等热点，无性能数据。
- **StepAutoController订阅裁剪**：同一轮把该headless控制器的`doc:s.doc`订阅换成派生`activeSessionIsBranch`、`activeStage`、`isCompletedNow`、`slideAutoAdvanceAllowed`及`docId/docRevision/docStepsLength`；流式替换doc但步骤数/revision相关条件不变时不因整doc引用重渲染。异步effect仍通过`getState()`读实时文档，未改自动推进/预取语义；选择器每次set仍会计算派生值，未做性能基准。
- **App外壳订阅裁剪**：`App.tsx`不再把整个`doc`放进useShallow选择器，改为在selector里派生`stageActive`布尔量，仅用于底栏遥测挂载判断；流式替换doc但activeStage/支线关系未变时外壳不重渲染。UnifiedComposer与StepAutoController等仍可能因doc变化重渲染，尚未做真实帧计数或整树收口。
- **TTS读稿转换可按请求取消**：AcademyRuntime新增tts_script_cancels请求id→CancellationToken表；convert_tts_read_script接收requestId，转换select同时等待60s超时与取消，结束时移除自己的token；cancel_tts_read_script只取消并移除列出的id。前端每次转换生成独立id，stopSpeaking仅发当前在途id并清inflight，让立即重播开新请求；不会误杀随后新请求或教学turn。Rust runtime/app crate release check通过、TTS取消回归1 passed；前端170/170、tsc0。未做Pad端到端读稿中停止实测。
- **历史视觉自检图片裁剪**：compaction在Pass1之前调用`prune_older_visual_inspect_images`，保留最新一条visual-inspect截图供当前自检，旧visual-inspect的Image块改为文字占位，原文字诊断和用户上传图片不受影响；历史再次压缩幂等。仅压缩时清理，未改实时消息写入/内存上限，也未承诺全部视觉历史体积问题关闭。
- **beta.37 Android实装与Pad回归**：`release/鲸鲸大学堂_2.1.0-beta.37_arm64.apk` 56,543,470字节，SHA-256 `764f21dc95a89d5d326497c11f31d007710d9f9d85eabc1f057975712fef4fe7`，versionCode2103700；覆盖安装/apksigner/ZIP CRC通过，Cargo crate-type恢复rlib。Pad开机进度停在§8.3 Step2/2，3D 350%与指重点可见；单指旋转前后场景变化206,394像素，鲸鱼随P(t)焦点锚定，Undo区域最大亮度仍70（未新增可撤销事务）。force-stop重启PID2136后重进Step，相机朝向/350%/3D/鲸鱼焦点保持（`.tmp/beta37-step3d-before.png`、`beta37-step3d-after.png`、`beta37-after-restart.png`）。仅Pad测试；Windows/Linux未重打或实机。
- 实测范围：仅Pad真机；不再尝试Windows/Linux桌面运行或为桌面补装测试工具。Python内嵌任务终止、三路并发合并/compaction、流式全树、3D每帧成本等仍未关闭，goal active。

## 2.1.0-beta.36：回合取消现在结束审批/提问等待并终止命令（2026-12-21）

- **取消令牌接入**：`kernel-tools`新增`wait_for_turn_cancel`公共future，接入三项原本只看超时的等待。
  - Side-effecting工具审批：等待审批的`tokio::select!`同时监听turn cancel；取消时移除pending、审计记录`approval-cancelled`并返回失败，不会自动放行。进入审批前已有取消令牌时立即拒绝。
  - `ask_user`：等待学习者回答同轮select取消，移除pending提问并返回`ASK_USER_CANCELLED`，不再挂住900秒。
  - `run_command`：取消与超时竞争；取消时drop读取/等待future后kill并wait回收直接子进程，审计`cancelled`并返回`COMMAND_CANCELLED`。孙进程/分离进程仍属OS级残余，Python子进程和PDF视觉返图/答案TTS等待尚未全接入，不宣称取消令牌已贯穿全部链路。
- Rust release `cargo check -p kernel-tools --lib`通过；新增3个`turn_cancel_tests`在release profile实际执行通过；前端增加取消接线回归，156/156、tsc通过。详见[HANDOVER §123](./HANDOVER.md)。Android新包等实测。

## 2.1.0-beta.35：3D旋转/缩放收手改为纯相机状态，不再提交整份文档撤销项（2026-12-21）

- **性能/状态完整性**：MathBoard3DView可识别仅view变化的commit（objects数组身份不变）并走`onViewChange`；MathBoardStage接到store新增`updateMathBoard3DView(view)`。该动作保留3D对象数组、不调用mutateDocument、不增revision、不推撤销/清重做、不重复结构normalize全部对象；仍检查三层只读锁并同步当前Step快照的view/mode，随后保存工作文档。
- 单指orbit、pinch、滚轮、工具栏缩放/重置/网格轴标签开关走纯相机路径；新增/改对象仍原可撤销路径。测试154/154、tsc通过。最终Pad实见[HANDOVER §122](./HANDOVER.md)。仅Android新包。

## 2.1.0-beta.34：3D手势补齐 pointer capture 被系统撤销时的状态回收（2026-12-21）

- **问题**：Android/WebView 可能因掌缘误触、系统返回/分屏手势等直接撤销pointer capture而不送pointerup，原3D状态机会保留gesture/pinch/label所有者，之后触摸被自锁。
- **修复**：MathBoard3DCanvas新增onLostPointerCapture处理，按pointerId分别结束正在进行的手指拖动、pinch或单指orbit，统一释放剩余capture、清空指针表、取消挂起rAF并回滚未提交视图；正常pointerup主动releasePointerCapture时状态已清空，重复lost事件为幂等无操作。
- 可执行状态机/入口回归之外新增静态接线测试，前端152/152、tsc通过。最终Pad实测见[HANDOVER §121](./HANDOVER.md)。仅Android重打；Win/Linux仍旧包。

## 2.1.0-beta.33：修复3D双指入口不可达/手势后卡死、2D缩放刻度不刷新、Step维度与视口记忆（2026-12-21）

用户实测beta.32报告后立即修复，不将beta.32的静态测试当作通过。
- **3D再次输入与双指**：原pointerdown前置守卫仍检查`gestureRef.current`，第二指在到达pinch分支前就被return，故缩放从未真正启用，尝试双指还可能留下内部指针状态。现在第二指先于标签命中处理升级为pinch；释放/取消统一清gesture、pinch与全部pointer映射；重复pointerId忽略，只有陈留映射而无gesture时先清空再接受新输入，避免一次操作后卡死。单指轨道保留。
- **2D自定义拖动与原生手势仲裁**：标签/整滑块拖动记录所属pointerId，第二pointerdown出现时回滚尚未提交的自定义拖动并交给JSXGraph pinch/两指平移；抬起只结束所属pointer，避免第二指误提交。提示文案明确双指捏合/平移。
- **2D刻度**：JSXGraph自身wheel/pinch改包围盒走onBoardBoundingBox时，现在重新计算共享nice刻度间隔并board.update，修复放大缩小后网格与刻度标签仍留旧尺度；按钮zoomBy仍原路径。
- **Step维度与缩放记忆**：新增`resolveMathBoardDimension`，显式mode优先、旧快照按scene3d对象自动判断；MathBoardView在spec/步骤切换时同步本地维度。Step内纯视口缩放/平移也回写当前Step快照mathBoard，不增文档revision、不污染撤销栈；Step翻页继续用各步保存的mode/视口自动切换。
- 单测151/151、tsc通过。最终Pad实测见[HANDOVER §120](./HANDOVER.md)；此前beta.32产物已过时。

## 2.1.0-beta.32：审计第二十九轮——3D双指捏合、2D多指平移缩放、画布与导图触控契约（2026-12-21）

- **手势状态机**：interactive 3D SVG现在跟踪两个contact pointers。第二根手指按下时取消未提交的orbit帧、以当前视图和两指距离启动pinch；移动时用`max(startZoom * distance/startDistance, MIN..MAX)`生成`{...startView,zoom}`，yaw/pitch保持起始角度；同一rAF只渲染最新预览。任一参与指针抬起/取消即结束pinch、释放两个pointer capture并清空映射；正常结束有位移才一次commitScene写回view，取消不提交并还原override。单指轨道/点选、标签拖动、滚轮缩放仍是原路径；滚轮在pinch中不抢占。
- **2D数学画板手势**：保留JSXGraph原生比例pinch及滚轮；pan交互从“仅select且单指”改为select单指平移，尺规/描点等绘图工具也支持两指平移（`needTwoFingers: tool !== 'select'`），切工具只原位改属性、不重建几何，避免单指绘图被抢作平移。只读板仍禁用pan/zoom。Pad实测进入3D Step；2D触控手势本身仍仅配置/库行为/静态回归，未完成真实多指触控验证。
- **画布与导图**：React Flow 12本身已带触控pinch/拖拽平移，本轮把`panOnDrag`、`zoomOnPinch`、`zoomOnScroll`显式固定，避免库默认变化悄悄丢失手势；导图同时把缩放范围明确为0.35..2与画布一致。节点拖动、双方框/卡片点选沿用原逻辑。
- **纯函数与回归**：新增`src/utils/mathboard3d/pinchZoom.ts`、`sceneGestures.test.mts`及可执行单测验证放大/缩小/夹到0.4..3.5、零/负/NaN/Infinity等非法测量不改zoom，2D pan配置与两张ReactFlow显式属性均由测试锁定。共143/143测试通过、tsc通过。ADB getevent确认触屏支持MT但sendevent Permission denied，input仅单指针，无法在免root ADB上双指注入；Pad已实跑升级后3D单指轨道旋转、鲸鱼仍正常，不宣称任意场景双指真机已验。最终/Pad/APK见[HANDOVER §119](./HANDOVER.md)。

## 2.1.0-beta.31：审计第二十八轮——停止录音时先flush AudioWorklet尾批并排空在途样本，再关麦克风与编码（2026-12-21）

- **尾批保留与实机验证**：AudioWorklet每满1024采样才post，此前停止会丢掉不足1024的最后一段。现在worklet监听`flush`消息，把`buffer.slice(0,offset)`经transfer发出并回`flushed`确认；主线程停止时不再立刻解绑/关闭，而是设置新onmessage继续接收已入队Float32Array，收到flushed或120ms超时后再cleanup/close并encode。仍保留max300s采样上限及不够1600采样的短录音门控；回退ScriptProcessor保持同步cleanup路径。前端**137/137**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，沿用beta.10全量复验）。Android beta.31最终APK（56,510,478字节，versionCode2103100）SHA-256 `e4f24cf1ffc57a3137210085befec3849614e79f45dfc8da695ac78f64e146ff` 已覆盖安装Pad407a2949（PID26832，保留数据），签名与CRC通过。真机Hub点麦克风5秒后`.tmp/beta31-pad-mic-recording.png`显示“正在聆听语音... [AudioWorklet]”，停止等12秒`.tmp/beta31-pad-mic-stopped.png`回到输入框并出转写重试提示，PID26832不变、未死锁/崩溃；未做停后尾样本波形或丢样本计数，不能证明每个尾样本都保留，也未做识别文本成功/TTS。清理转写重试条后进§8.3 Step，`.tmp/beta31-pad-3d-step.png`显示正常3D球面/标签/鲸鱼与指重点。Windows/Linux beta31也已在同源码重打，产物校验见下条，但未做桌面实机。新增`tests/audioWorklet.test.mts`用VM mock实际执行WorkletProcessor，验证1024整批、256尾批、flush后100新尾批及输出静音/无空尾批；另用 mock AudioContext/MessagePort/MediaStream 实跑`startWavRecording().stop()`，验证在途2048+尾批100样本编码进WAV、关闭在flushed之后、track/node/context只释放一次；随后模拟flush无ack，约120ms兜底后仍cleanup并编码已收到的1600样本。详见[HANDOVER §117](./HANDOVER.md)。

## 2.1.0-beta.30：审计第二十七轮——流式Markdown仅在HTML纯追加时局部插入，已渲染围栏保持连接并修正每视图存量配额（2026-12-21）

- **避免已闭合围栏每帧被innerHTML重写**：MathMarkdown不再用dangerouslySetInnerHTML整块赋值；useLayoutEffect比较上次输出，若新HTML以旧HTML为前缀则仅`insertAdjacentHTML('beforeend',增量)`，保留已有Mermaid/ECharts/数学画板DOM和实例连接。若更早字节变化（未闭合围栏转为正式围栏、表格重排、编辑/切换内容等）仍整块innerHTML替换并走原清理/重新hydrate。这是局部纯追加优化，不宣称所有流式内容都前缀稳定。
- **存量也计配额**：hydrateDiagramBlocks/hydrateMathBoardBlocks原本每轮started从0；追加保留旧实例后可能让长回合越过24上限。现初始化时对当前根内ready/rendering实例计数，再计新增pending，保持每视图每类≤24；达到上限的新pending照旧deferred折叠。
- **验证与交付**：前端**134/134**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，沿用beta.10全量复验）。Android beta.30最终APK（56,526,862字节，versionCode2103000）SHA-256 `9a82948e3bb2a6394a5a3ac7967b5c3c8198d8858859c0f9e8caf5a6454446e0` 已覆盖安装Pad407a2949（PID22426，保留数据），签名与CRC通过。生产包重开Hub及主线大厅`.tmp/beta30-pad-launch.png`/`beta30-pad-mainline.png`正常显示，§8.3→Step讲解`.tmp/beta30-pad-3d-step.png`正常显示讲解文本/3D球面标签/鲸鱼和“指重点”。仅验证初始挂载、已有消息文本与Step更新后的视觉渲染；未做真实流式token期间DOM节点/SVG实例身份或性能计数，不宣称所有流式内容都走增量前缀路径或整树不再重渲染。静态测试见[HANDOVER §115](./HANDOVER.md)。

## 2.1.0-beta.29：审计第二十六轮——3D深度排序前分配SVG图元身份键，避免排序槽位跨kind复用DOM节点（2026-12-21）

- **问题**：之前SVG节点用排序后数组下标`key={index}`。视角变化引起深度排序换位后，同一槽位可能由polygon变成polyline/circle/text，React便销毁重建该槽位DOM，增加SVG节点抖动。
- **修复与实机验证**：buildMathBoard3DRender对未排序图元按原始生成顺序及kind生成`${index}:${type}`身份键，排序只移动(p,key)条目，结果同时返回与最终primitives对齐的keys；Canvas改用render.keys[index]作为React key。同一语义图元的节点在深度重排时可被React移动复用，不再因槽位类型变化销毁。前端**133/133**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，沿用beta.10全量复验）。Android beta.29最终APK（56,510,482字节，versionCode2102900）SHA-256 `a4ff4cdca8d0dc46a9642f5a2b552596c50b79f5e5efff11ee4c5d73f43a2379` 已覆盖安装Pad407a2949（PID20538，保留数据），签名与CRC通过。从Hub→第3/8章→主线大厅→§8.3，真实`input swipe 2050 650→1500 480`（1300ms）前后`.tmp/beta29-pad-3d-before.png`/`beta29-pad-3d-after-orbit.png`可见x/y/z布局与球面透视明显改变，鲸鱼仍在右下；随后Step讲解`.tmp/beta29-pad-3d-step.png`可见旋转后的球面/标签/鲸鱼和“指重点”，PID20538。仍每帧全量构建/排序primitives并更新SVG属性；未做DOM mutation计数/帧时间实测，不宣称零重建或帧率提升。详见[HANDOVER §114](./HANDOVER.md)。

## 2.1.0-beta.28：审计第二十五轮——3D轨道/缩放帧复用已解析几何，避免逐帧求值表达式与细分曲面（2026-12-21）

- **按objects数组身份缓存几何**：`resolveMathBoard3DScene(scene,draft)`导出已解析的点/线/面/曲面网格；Canvas按objects数组WeakMap缓存normal与draft两份结果。仅视图yaw/pitch/zoom变化时objects数组身份不变，后续动画帧直接复用几何，不再逐帧编译/求值表达式或重建曲面采样网格；仍每帧投影/着色/排序并生成SVG primitives。
- **验证与交付**：前端**132/132**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，沿用beta.10全量复验）。Android beta.28最终APK（56,526,862字节，versionCode2102800）SHA-256 `cd9d5cbcd6ceff9da4febe6e8b2fcaff06df4555a24c4107502e300d3de3fa10` 已覆盖安装Pad407a2949（PID18954，保留数据），签名与CRC通过。从Hub→第3/8章→主线大厅→§8.3，真实`input swipe 1700 470→2000 650`（1200ms）轨道旋转前后`.tmp/beta28-pad-3d-before.png`/`beta28-pad-3d-after-orbit.png`可见x/y轴与球面投影确已改变、鲸鱼仍在右下；随后点Step讲解，`.tmp/beta28-pad-3d-step.png`旋转后球面/标签/鲸鱼和“指重点”正常（PID18954）。未做真实帧时间/CPU/分配计数，不宣称SVG每帧重建或全部每帧开销消失；**安全性**：缓存按数组身份及draft区分，场景变更走新数组即失效，不跨Canvas实例，WeakMap不阻止旧数组回收；labelPreview临时数组不缓存；导出不传resolved。详见[HANDOVER §113](./HANDOVER.md)。

## 2.1.0-beta.27：审计第二十四轮续——Worklet改为同源静态JS绕过CSP对blob脚本的限制，录音界面显示实际引擎（2026-12-21）

- **修正beta.25默认可能回落**：release CSP的`script-src 'self'`不含`blob:`，虽然worker-src允许blob，但AudioWorklet模块可能按脚本策略被拒，导致beta.25在Pad实际走ScriptProcessor回退。beta.26的console诊断在release logcat不可见，故不能只靠日志确认。
- **同源静态AudioWorklet**：新增`public/audio-capture-worklet.js`（普通JS，AudioWorkletProcessor按1024批量传输Float32Array并输出静音），`startWavRecording`改为`audioWorklet.addModule(new URL('/audio-capture-worklet.js',document.baseURI).href)`，无需Blob URL或放宽脚本CSP。原ScriptProcessor回退仍保留。
- **验证与交付**：前端**131/131**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，沿用beta.10全量复验）。Android beta.27最终APK（56,510,478字节，versionCode2102700）SHA-256 `e09c61897a1f981983e676d11731db5fcb2e233e60917c9ccd39a401aecab0e7` 已覆盖安装Pad407a2949（PID16719，保留数据），签名与CRC通过。真机Hub点麦克风后界面实际显示“正在聆听语音... [AudioWorklet]”（`.tmp/beta27-pad-mic-engine.png`），停止后回到输入框并出现转写重试提示（`.tmp/beta27-pad-mic-stopped.png`），PID不变；说明Pad已命中AudioWorklet路径而不是legacy回退，但ASR仍未返回文本、未做质量/内存基准。随后从主线大厅打开§8.3→Step讲解，`.tmp/beta27-pad-3d-step.png`球面/公式标签/鲸鱼与“指重点”正常。详见[HANDOVER §112](./HANDOVER.md)。

## 2.1.0-beta.26：审计第二十四轮——录音采集路径可诊断日志与实机确认（2026-12-21）

- **采集路径可确认**：startWavRecording在音频图建立后输出`[audio] WAV capture engine: AudioWorklet|ScriptProcessor`的console.info；Worklet加载/构造失败在回退前console.warn原因。仅诊断日志，不改变音频样本、保留时长或回退策略。
- **目的**：上轮真实录音时仅能确认可录可停并进入转写，无法区分是否命中AudioWorklet；本轮用logcat核对实际分支。最终验证/Pad/APK见[HANDOVER §112](./HANDOVER.md)。

## 2.1.0-beta.25：审计第二十三轮——录音优先走AudioWorklet采集，保留ScriptProcessor降级（2026-12-21）

- **主线程ScriptProcessor降级为回退**：startWavRecording优先用Blob模块注册`jingjing-pcm-capture` AudioWorkletProcessor，按1024采样批量经port消息送到主线程并输出静音；音频图输出每样本0以继续采集。若audioWorklet缺失、module load/构造被CSP/安全上下文拒绝，则回退原ScriptProcessor(4096,1,1)路径。
- **清理**：成功加载后撤销worklet Blob URL；失败构造释放已建节点/source/轨道/context；正常cleanup同时清port.onmessage、断开worklet与legacy节点，保留stop幂等与瞬时短录音门控。捕获的是分批量，不宣称零拷贝或移除全部主线程消息。
- **验证与交付**：前端**131/131**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，沿用beta.10全量复验）。Android beta.25最终APK（56,526,798字节，versionCode2102500）SHA-256 `29238bb93ed22d69f16036595e922d0b76c90b1eb6e8811bc740bf9c2799ce58` 已覆盖安装Pad407a2949（PID13346，保留数据），签名与CRC通过。生产包重开§8.3 3D Step正常（`.tmp/beta25-pad-3d-step.png`）；随后退出讲解、开对话抽屉、点麦克风并授予“使用时允许”，界面进入“正在聆听语音…”并保持PID13346，数秒后停止回到输入框并出现“重试：重新转写语音”底部提示（`.tmp/beta25-pad-mic-recording.png`、`.tmp/beta25-pad-mic-stopped.png`），说明录音可启动/停止且未触发短录音门控；未插桩无法证明走的是AudioWorklet而非回退，也未得到转写成功或人体语音内容验收。停止后关闭抽屉并重新进入Step，`.tmp/beta25-pad-after-recording.png`仍显示3D球面/公式标签/鲸鱼与“指重点”，可继续讲解（底部仍有转写重试提示）。其余音频未完成项仍保留。详见[HANDOVER §111](./HANDOVER.md)。

## 2.1.0-beta.24：审计第二十二轮——紧凑base64不再整段replace复制；清理可再生主机debug缓存（2026-12-21）

- **紧凑音频payload少一次整串分配**：base64ToBytes先检测是否含空白，仅确有空白时replace(/\s+/g,'')；常见缓存/TTS紧凑base64直接atob，不再为原样归一化复制整段字符串。仍保留二进制字符串与逐字节Uint8Array写入，不宣称零拷贝；未做内存基准。
- **验证与交付**：前端**130/130**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，沿用beta.10全量复验）。Android beta.24最终APK（56,510,414字节，versionCode2102400）SHA-256 `7fc48b00d8c464cdcb910ce807090b648d7ec571ac781cfd1caea6ebc36f950a` 已覆盖安装Pad407a2949（PID10823，保留数据），签名与CRC通过；生产包重开§8.3 3D Step，`.tmp/beta24-pad-3d-step.png`球面/公式标签/鲸鱼与“指重点”正常。未做真实音频内存/音质基准。**构建磁盘维护**：多次Android打包后D盘余量紧张，经确认仅删除gitignored且可再生的`src-tauri/target/debug`（37.7GB主机debug缓存，含先前已清incremental）；D盘可用从约2.1GB恢复约39.82GB。未删除用户数据/最终APK/源码；后续host Rust测试会重新编译debug缓存。详见[HANDOVER §110](./HANDOVER.md)。

## 2.1.0-beta.23：审计第二十一轮——3D滚轮不再同步逐事件渲染，仅由rAF合并预览（2026-12-21）

- **移除每个wheel事件的同步state更新**：onWheel只累积pendingZoom并预约rAF，不再先applyOverride(nextView)再等下一帧；高频滚轮事件现在只由每帧一次rAF读取最新zoom并更新override。配合beta.20的260ms静默单次commit，预览与持久化均不再逐输入事件/逐帧落盘。
- **验证与交付**：前端**129/129**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，沿用beta.10全量复验）。Android beta.23最终APK（56,510,414字节，versionCode2102300）SHA-256 `6972df248e65e75fa8e90509ed046e7a8cbdd2ef8a36a42a298ae0c0e8d54f58` 已覆盖安装Pad407a2949（PID9334，保留数据），签名与CRC通过；生产包重开§8.3 3D Step，`.tmp/beta23-pad-3d-step.png`球面/公式标签/鲸鱼与“指重点”正常。未做真实FPS/滚轮事件频率基准，3D表达式求值/网格细分/SVG key重排与拖动全量提交仍后续；详见[HANDOVER §109](./HANDOVER.md)。

## 2.1.0-beta.22：审计第二十轮——音频Blob直接复用已解码的专用字节视图（2026-12-21）

- **少一次整段音频拷贝**：playBase64Audio在base64ToBytes后不再对bytes.buffer.slice(...)另建ArrayBuffer再放进Blob，直接把专属Uint8Array交给Blob；base64ToBytes返回类型明确为Uint8Array<ArrayBuffer>。atob二进制字符串及逐字节填充仍保留，因此只说消除一层冗余拷贝，不宣称全部零拷贝。
- **验证与交付**：前端**128/128**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，沿用beta.10全量复验）。Android beta.22最终APK（56,510,442字节，versionCode2102200）SHA-256 `6f0c7d117c2a59aca5543978c24b7e64a3d7947f9ca4d1990c48ac6dca0629e4` 已覆盖安装Pad407a2949（PID7695，保留数据），签名与CRC通过；生产包重开§8.3 3D Step，`.tmp/beta22-pad-3d-step.png`球面/公式标签/鲸鱼与“指重点”正常。未更换主线程ScriptProcessor，也未做真实音频播放/内存峰值基准；详见[HANDOVER §108](./HANDOVER.md)。

## 2.1.0-beta.21：审计第十九轮——侧栏/抽屉/折叠区不再逐帧动画布局属性（2026-12-21）

- **移除触发布局回流的过渡**：`.jj-sidebar`、`.jj-chat-drawer`、`.jj-drawer-desktop`、`.jj-math-sidebar`不再transition width/border-width；`.ui-collapse-grid`和`.jj-collapse-banner`不再transition grid-template-rows。抽屉/横幅保留opacity过渡，侧栏与折叠高度改为即时切换（少动画但避免每帧全页layout）。
- **移除filter动画**：companionFocus仅保留transform过渡，不再动画filter；其余平移/透明度过渡保持不变。
- **验证与交付**：前端**127/127**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，沿用beta.10全量复验）。Android beta.21最终APK（56,526,798字节，versionCode2102100）SHA-256 `643e6d4fd4342ef3e2a162bda1a900f98f9af737219fe34ca70a09d17139ae57` 已覆盖安装Pad407a2949（PID5823，保留数据），签名与CRC通过；生产包重开§8.3 3D Step，`.tmp/beta21-pad-3d-step.png`显示球面/公式标签/鲸鱼及“指重点”正常。未做真实FPS/layout回流量化，视觉动效改为更即时；ScriptProcessor、Base64音频拷贝仍未完成。详见[HANDOVER §107](./HANDOVER.md)。

## 2.1.0-beta.20：审计第十八轮——3D数学画板滚轮缩放仅在260ms静默后提交一次（2026-12-21）

- **滚轮只做瞬态预览**：MathBoard3DCanvas的wheel on rAF仅更新本地override缩放视图，不再每帧commitScene。轮事件重置260ms定时器，滚轮持续期间不写store、不产生Undo条目、不触发全文档落盘。
- **静默后一次提交**：最后一次滚动260ms后，取当前override视图的最终zoom，与sceneRef当前场景合并提交一次，再清override；若期间进入拖拽手势，则保留手势逻辑由finishGesture合并提交。取消rAF/定时器清理保留。
- **验证与交付**：前端**126/126**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，沿用beta.10全量复验）。Android beta.20最终APK（56,510,446字节，versionCode2102000）SHA-256 `d829c857cdf161ce02ee50b93e9911d00ac812919a0b26d4bc0256dfb55d24b3` 已覆盖安装Pad407a2949（PID3347，保留数据），签名与CRC通过；升级首屏在Hub，按原导航进§8.3 3D Step截图`.tmp/beta20-pad-3d-step.png`，球面/公式标签/鲸鱼与“指重点”正常。本轮未用真实滚轮日志/undo栈条数验证单次提交，仅静态回归+启动/3D视觉验证。仅处理Item23滚轮逐帧存盘子项；每帧表达式/网格重算、SVG key重排、拖动结束全量提交仍未关闭；详见[HANDOVER §106](./HANDOVER.md)。

## 2.1.0-beta.19：审计第十七轮——修订触发的下一步预取加450ms静默窗口（2026-12-21）

- **预取防抖**：StepAutoController的next-step shadow prefetch在revision/步数/舞台等key变化后等待450ms再调用`api.prefetchNextStep`；拖动、滑条移动、快速打字产生的连续revision只在前一次定时器取消后重新计时，静默期结束最多发一次。
- **取消预约正确释放**：effect清理会clearTimeout，若定时器尚未触发则仅清自己的prefetchKeyRef预约；已发出的预取不被误清，旧请求失败也仅当key仍匹配才清ref，避免干扰新请求。
- **验证与交付**：前端**125/125**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，沿用beta.10全量复验）。Android beta.19最终APK（56,510,414字节，versionCode2101900）SHA-256 `9c6f0675e0c66ea5cc5f282f558b43d4a81942bf99fe7a7812d9eeae9c07f773` 已覆盖安装Pad407a2949（PID461，保留数据），签名与CRC通过。升级后首个截图继承上次2D状态（鲸鱼仍在右下fallback）；点3D后重拍`.tmp/beta19-pad-3d-step.png`，球面、公式标签、鲸鱼与“指重点”正常。仍为Item25部分优化；doc.revision仍参与key、后台shadow逻辑未改，450ms暂未做实测I/O节拍验证，CSS布局过渡/ScriptProcessor/Base64音频拷贝等未完成。详见[HANDOVER §105](./HANDOVER.md)。

## 2.1.0-beta.18：审计第十六轮——2D数学画板切工具原位更新交互属性，不再整板重建（2026-12-21）

- **`MathBoardEngine.setTool`不再`rebuild()`**：新增`applyToolMode()`，保留当前JSXGraph board、SVG几何、编译表达式与标签节点；退出select工具时关闭`pan.enabled`、将可自由拖动点的`fixed`置true并关闭highlight；回到select时按同一`isFreeDraggablePoint`及interactive判断恢复可拖动/高亮。构造点/派生点仍保持固定。
- **结构键**：`computeStructuralKey`不再包含瞬时tool，避免后续setSpec只因切过工具触发整板重建；真正结构/interactive/theme变化仍走原重建路径。
- **实机验证与交付**：前端**124/124**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，沿用beta.10全量复验）。Android beta.18最终APK（56,510,414字节，versionCode2101800）SHA-256 `4ffe89e73eb9d88997adc72bb6b140217608fa891c1f8d78f9df75ff6b729366` 已覆盖安装Pad407a2949（PID30970，保留数据），签名与CRC通过。生产包先验3D Step球面/公式标签/鲸鱼与“指重点”正常（`.tmp/beta18-pad-3d-step.png`）；继而切2D→工具→点→点画板新增A（代数区0→1，`.tmp/beta18-pad-2d-after-point-tool.png`）→右上选择工具→拖动A到新位置（`.tmp/beta18-pad-2d-after-select-drag.png`），PID不变，原位工具切换后新增点/恢复选择/拖动正常。未逐个验证全部工具。prefetch去抖、3D热路径、流式全树/围栏重挂、三路并发合并等仍后续；详见[HANDOVER §104](./HANDOVER.md)。

## 2.1.0-beta.17：审计第十五轮——数学标识符缓存封顶、自动推进空写入不再通知订阅者（2026-12-21）

- **数学标识符缓存有界**：scalarExpr的`mathjsIdentifierCache`在新增前若达到`MAX_CACHE_ENTRIES=512`即清空，和编译AST/错误缓存容量一致；反复编辑不同标识符不再无界增长Map。
- **自动推进停止时不再每帧写store**：`setAutoAdvanceNarrationPage`先比较当前值，null→null等无变化调用直接return，不创建新state/触发订阅更新；真正翻页/null切换仍写入。**验证与交付**：前端**123/123**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，沿用beta.10全量复验）。Android beta.17最终APK（56,510,378字节，versionCode2101700）SHA-256 `fd2616de1ffab475e5964b044c4bffb426b7975e2a4ffc4e4ed95ce79531a711` 已覆盖安装Pad407a2949（PID29877，保留数据），签名与CRC通过；生产包重开3D Step，球面、公式标签、鲸鱼与“指重点”正常（`.tmp/beta17-pad-3d-step.png`）。只优化Item25部分子项；StepAutoController prefetch doc.revision防抖、CSS布局过渡、ScriptProcessor替代、Base64音频拷贝仍未关闭。详见[HANDOVER §103](./HANDOVER.md)。

## 2.1.0-beta.16：审计第十四轮——笔记预览延后重算、插图先压缩再入源码（2026-12-21）

- **笔记输入优先**：NoteEditorView使用`useDeferredValue(draft)`生成deferredDraft，大纲提取与完整MarkdownNotePreview（含KaTeX/图表hydration）从延后值渲染，输入框本身仍用即时draft，减少逐键同步重解析对输入的阻塞。
- **资料图片不再原始大图直塞Markdown**：`insertImageFile`改async，await `compressImageFile(file,name,1440,0.86)`后仅把压缩dataUrl插入；不再FileReader.readAsDataURL原文件。处理失败toast提示，不改变目标笔记/光标；保留原切换笔记防串写检查。**边界**：deferred为React调度让步，不是固定毫秒debounce；动图/GIF经canvas会静态化，超宽图降采样到1440px；仅Item24部分优化。
- **验证与交付**：前端**122/122**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，沿用beta.10全量复验）。Android beta.16最终APK（56,510,446字节，versionCode2101600）SHA-256 `5c2e7eaf2892c3b9b9e39ccbacd8965aa73b169d5a08d5c3b15e697edf3abd53` 已覆盖安装Pad407a2949（PID28604，保留数据），签名与CRC通过；生产包3D Step球面/公式标签/鲸鱼与“指重点”正常（`.tmp/beta16-pad-3d-step.png`）。详见[HANDOVER §102](./HANDOVER.md)。

## 2.1.0-beta.15：审计第十三轮——渲染热路径的重复数学归一化收敛（2026-12-21）

- **画布插图选择器空闲不再全量归一化数学文件**：CanvasWorkspace新增`sessionMathImages=useMemo`，弹窗关闭时为`[]`，打开时仅随`doc.mathBoard/stageFiles/sessions/activeSessionId`及open状态变化重算，不再每次父组件render直接执行`collectSessionMathImages`。
- **3D数学围栏场景归一化memo化**：MathBoardFence用`useMemo([is3D,spec.scene3d])`复用`normalizeMathBoard3DScene`结果，同一spec对象重渲染时不再反复扫描/归整场景。
- **验证与交付**：前端**121/121**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，沿用beta.10全量复验）。Android beta.15最终APK（56,510,414字节，versionCode2101500）SHA-256 `72f7204bd5383ca559c7662e710cdf2154403c9df881517e01b49ce3a936411d` 已覆盖安装Pad407a2949（保留数据），签名与CRC通过；首次启动前台被用户远程app占用，重新am start后PID27459，生产包3D Step球面/公式标签/鲸鱼与“指重点”正常（`.tmp/beta15-pad-3d-step.png`）。这是Item22里的两处重复计算优化，不等同关闭流式全树重渲染、MathMarkdown历史块复用或其他性能项；详见[HANDOVER §101](./HANDOVER.md)。

## 2.1.0-beta.14：审计第十二轮——阻止瞬间空录音WAV送ASR并提示用户（2026-12-21）

- **音频最小有效采样门控**：`startWavRecording.stop()`在重采样前检查总采样数，少于`MIN_RECORDING_SAMPLES=1600`（16kHz约0.1秒）直接抛用户可读错误“录音时间太短，请至少说一句完整的话后再结束录音”，不再把0/1采样的空WAV送往ASR。达到最小长度才保留原重采样和PCM16 WAV编码；麦克风清理仍先执行。
- **UI可恢复提示**：UnifiedComposer停止录音/转写外层catch将错误通过showToast反馈并finally复位transcribing，不再成为未处理的Promise拒绝；下一次可重新录音。
- **验证与交付**：前端**120/120**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，沿用beta.10全量复验）。Android beta.14最终APK（56,510,446字节，versionCode2101400）SHA-256 `9b125882b4ec0886af6c836ba015849f48fbbf48e961ef663790ef4e0aec14ac` 已覆盖安装Pad407a2949（PID25328，保留数据），签名与CRC通过；生产包重开§8.3 3D Step，球面、公式标签、鲸鱼与“指重点”仍正常（`.tmp/beta14-pad-3d-step.png`）。Item38仍partial；抗混叠重采样算法、相机手势激活、matchMedia监听、移动端其他项仍后续。详见[HANDOVER §100](./HANDOVER.md)。

## 2.1.0-beta.13：审计第十一轮——教务处保留部分正文、多个新建会话按序入队（2026-12-21）

- **共享失败收尾保留正文**：`failAssistantMessage`不再把已有`text`覆写为警告；有已输出正文时追加`\n\n⚠️ 错误`，timeilne保留部分文本/思维并结束挂起工具；无正文或已含同一警告时不重复拼接。
- **多个`notebook_create_session(autoOpen:true)`不再只留最后一个**：conciergeActions改为`pendingCreates`数组，按SSE到达顺序逐个`await startNewSession`，共享原附件/资料引用与各自targetStage/teachingMode/skills；切换笔记本后停止派发剩余项。若中途`startNewSession`抛错仍未事务回滚先前已启动会话，未保证全有或全无。
- **验证与交付**：前端**119/119**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，沿用beta.10全量复验）。Android beta.13最终APK（56,526,798字节，versionCode2101300）SHA-256 `cb26da72fff91050278148093dd5d261bb78d9dfdbfe9165e3a384e7db25e2b2` 已覆盖安装Pad407a2949（PID23500，保留数据），签名与CRC通过；生产包重开§8.3 3D Step，球面、公式标签、鲸鱼与“指重点”仍正常（`.tmp/beta13-pad-3d-step.png`）。Item37仍partial，其他剩余项继续后续；详见[HANDOVER §99](./HANDOVER.md)。

## 2.1.0-beta.12：审计第十轮——后台停止/管家收尾不再误伤前台，恢复选择性技能（2026-12-21）

- **停止后台不误停前台**：`stopGeneration(explicitTurnKey)`仅当目标等于当前前台会话/前台教务处线程（或明确全停无key）才清`isRunning/isThinking/streamingAssistantId/runningSessionId/focusPose`和`conciergeRunning`；同时仅该前台目标才取消一键全图/倒计时。后台目标仍从各自turnKey maps中取消并清其running/thinking/streaming。
- **教务处终态清弹窗按所有权**：移除`turn-finished`的无条件清；finally在仍查看同一教务处线程且`viewMode==='hub'`时才清全局`pendingApproval/pendingQuestion/socraticModalOpen`，不擦掉并发教学回合的弹窗。
- **pendingResume临时技能恢复**：教务处调取旧会话时先保存原`config.selectiveSkills`，应用目标skills执行随后的followUp发送，finally恢复原值，避免一次性恢复污染全局后续回合。
- **验证与交付**：前端**119/119**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，沿用beta.10全量复验）。Android beta.12最终APK（56,526,794字节，versionCode2101200）SHA-256 `f0b0334f30d9ad4d65ef745de1d06d6a28b12220465207ab5f284922f498c528` 已覆盖安装Pad407a2949（保留数据），签名与CRC通过。首次启动时Pad被用户远程桌面app占前台，重新拉起后PID22630；再次打开§8.3 3D Step截图`.tmp/beta12-pad-3d-step.png`，球面、公式标签、鲸鱼与“指重点”正常。Item37仍partial；多项pendingCreate排队、concierge错误文本保留等仍后续。详见[HANDOVER §98](./HANDOVER.md)。

## 2.1.0-beta.11：审计第九轮——附件上传前先占回合锁，失败不再静默缺附件发送（2026-12-21）

- **主教学`sendPrompt`**：`runningTurns[turnKey]`成为统一的未完成锁，纳入retry场景；存在新base64附件时，在第一个`await saveUploadedStudyMaterial`之前先置true，双击/连点第二次进入即return，不会重复上传和并发开两回合。上传抛错时只清本回合reservation并toast“附件上传失败，未发送本轮”，不再`console.warn`后带缺失附件继续。
- **教务处`sendConciergePrompt`**：将targetCid/cTurnKey计算前移，上传前同样按本concierge key检查并占锁；当前是该目标concierge时同步`conciergeRunning=true`，上传失败则清锁/停spinner并提示，不向后续回合发送缺材料prompt。
- **验证与交付**：前端**118/118**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，沿用beta.10全量复验）。Android beta.11最终APK（56,526,794字节，versionCode2101100）SHA-256 `d0fd8435da64ed0e839be9c6d7ada17cc3fe2bce1c3a5420110a3df246767ec6` 已覆盖安装Pad407a2949（PID20711，保留数据），签名与CRC通过；生产包重开§8.3 3D Step，球面、公式标签、鲸鱼与“指重点”仍正常（`.tmp/beta11-pad-3d-step.png`）。Item37仍是partial；concierge独立错误/审批恢复、pendingResume、后台停止误停前台、多项pendingCreate等仍后续。详见[HANDOVER §97](./HANDOVER.md)。

## 2.1.0-beta.10：审计第八轮——失败回合收尾与失效提问自动收起（2026-12-21）

- **失败不再吞已输出正文**：主教学回合`turn-error`及异常catch分支保留已有`it.text`，仅追加`⚠️ 错误`；时间线保留已flush的部分文本并结束未返回工具。异常catch入口取消挂起rAF（cancelAnimationFrame/clearTimeout）并flush剩余delta，避免终态后延迟回调。
- **失败不清前关不掉提问/审批**：主回合`turn-error`、取消、异常catch在仍查看原会话时同步清顶层`pendingApproval/pendingQuestion/socraticModalOpen`；持久gates继续清原会话状态。后台会话的lessonNextSuggestions改读该origin会话的viewState，不再把前台会话建议写入后台消息。
- **ask_user终态自动收起**：`respondAskUser`捕获后端超时/已失效（复用terminal分类）时，按requestId仍匹配清`pendingQuestion`、关socraticModalOpen并同步session viewState，提示窗口已收起；传输错误仍保留可重试。
- **验证与交付**：前端**117/117**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，随版本同步复验）。Android beta.10最终APK（56,526,798字节，versionCode2101000）SHA-256 `822df18a0ca4d1257329784b0d7d9600d447e8c9850d146e080f32fffffd2b4d` 已覆盖安装Pad407a2949（PID19262，保留数据），签名与CRC通过；生产包重开§8.3 3D Step，球面、公式标签、鲸鱼与“指重点”正常可见（`.tmp/beta10-pad-3d-step.png`）。Item37仍是partial；附件上传前锁、concierge独立错误路径、后台stop前台状态、pendingResume等仍后续。详见[HANDOVER §96](./HANDOVER.md)。

## 2.1.0-beta.9：审计第七轮——文档规范化纯度、维护不入撤销栈、工具推断与ID唯一（2026-12-21）

- **规范化不原地改入参**：`normalizeDoc`入口先`structuredClone(input)`，旧试题迁移补sourceSessionId、重复思维导图id修复只改副本，不再修改调用方仍持有的store/undo快照。
- **后台日程修复不破坏撤销栈**：`mutateDocument`新增可选`{preserveHistory:true}`；`checkDueSchedules`仅修复无效nextRunAt时持久化，不写docUndoStack、不清docRedoStack。用户新增/删除/启停等显式操作仍正常入栈可撤销。
- **工具推断补全**：`inferStageFromTool`补`canvas_insert_math_image`→canvas、`slide_set_frame_notes`→slide、`markdown_note_upsert`→note。
- **同毫秒ID唯一**：新增日程ID与createMathBoardSession会话ID由纯Date.now追加随机后缀，避免同一毫秒内两次创建碰撞。
- **验证与交付**：前端**116/116**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，随版本同步复验）。Android beta.9最终APK（56,526,794字节，versionCode2100900）SHA-256 `cd32913cef61c9add6b26a7d67f3d4d91662241024474a61088a96ab5fc1ee08` 已覆盖安装Pad407a2949（PID17870，保留数据），签名与CRC通过；重开§8.3 3D Step，鲸鱼与“指重点”仍在球面右侧可见（`.tmp/beta9-pad-3d-step.png`）。Item37仅关闭上述子项；附件上传锁、错误分支rAF/审批清理、ask_user终态等仍后续。详见[HANDOVER §95](./HANDOVER.md)。

## 2.1.0-beta.8：审计第六轮——麦克风释放、二进制附件门控、批注关闭落盘（2026-12-21）

- **录音卸载释放麦克风**：`UnifiedComposer`记录mountedRef；组件卸载（包括录音态切换视图）清除recorder ref并立刻`handle.stop()`释放stream/processor/AudioContext；`getUserMedia`异步返回时若已卸载也立即stop且不setState。重挂载/StrictMode下重新置mounted true，不受旧异步回调影响。
- **任意二进制不再乱码入Prompt**：`attachments.ts::isLikelyTextAttachment`按明确文本MIME/扩展名白名单允许纯文本/代码，PDF/Office继续走Rust提取；`.doc/.xls/.zip/.exe`等未知格式直接给用户可读错误，不再`file.text()`解码注入模型上下文。
- **资料批注关闭/切换不丢**：`MaterialViewerModal`用`pendingAnnotationSaveRef`保存捕获的notebookId/materialId/annotations；350ms防抖timer到点或关闭/切换/卸载时统一flush，清理旧timer并对保存失败提示。旧资料最后一笔不再因立即关闭而丢失。
- **验证与交付**：前端**115/115**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust未改，仍复验）。Android beta.8最终APK（56,526,794字节，versionCode2100800）SHA-256 `4038c04934d6386f797e0feead55e7c2c9bf48f190107f954f2860f8bf3f1215` 已覆盖安装Pad407a2949（PID16213，保留数据），签名与CRC通过；重开§8.3 3D Step，球面、公式标签、鲸鱼与“指重点”仍正常（`.tmp/beta8-pad-3d-step.png`）。Item38仅关闭上述代码路径；移动端相机手势激活、matchMedia监听、抗混叠重采样/瞬间空WAV以及Item37状态机等仍后续。详见[HANDOVER §94](./HANDOVER.md)。

## 2.1.0-beta.7：审计第五轮——mathjs从主包拆出（2026-12-21）

- **main bundle减重**：Vite `build.rollupOptions.output.manualChunks`将mathjs及其数值助手依赖（typed-function/fraction.js/complex.js/decimal.js/seedrandom/tiny-emitter）归到独立`vendor-mathjs`缓存块，不再混入主入口。
- **构建实测**：beta.6主入口`index-Cvy2_93z.js` 1,864,360字节；beta.7主入口`index-p5521fNY.js` 1,188,140字节（约-36%），`vendor-mathjs-BzcRkQRS.js` 669,571字节独立。新增静态回归保护manualChunks规则；其他懒加载大块（engine/echarts/pdfEngine等）不动，不改变数学表达式语义。
- **验证与交付**：前端**114/114**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（本轮Rust业务代码未改，仍随版本同步复验）。Android beta.7最终APK（56,510,410字节，versionCode2100700）SHA-256 `5c1e2de447c1868831a893efea1e4b12d3e8d6a5b84e255f3ee91463bc807c98` 已覆盖安装Pad407a2949（PID14476，保留数据），签名与CRC通过；生产包打开§8.3 3D Step，球面/函数标签/鲸鱼仍正确显示（`.tmp/beta7-pad-3d-step.png`），证明拆分后vendor-mathjs可被加载且不影响3D数学渲染。本轮不关闭其他剩余审计，其他五平台待最终统一重打。

## 2.1.0-beta.6：审计第四轮——供应商凭证/URL与持久化边界（2026-12-21）

- **供应商安全**：自定义Provider的Base URL必须是有效http(s)主机，拒绝内嵌用户名/密码及query/fragment；删除自定义Provider先调用可失败的`try_clear_api_key`，凭证删除失败时保留配置而不是留下孤儿密钥。`opencode-go`及自定义Provider不再同时发送Authorization与x-api-key：Anthropic messages协议仅x-api-key，其余仅Authorization Bearer。
- **删除最后日程与隐藏新会话**：round-turn/concierge持久化不再把空`topics`/`focus_lessons`/`schedules`当“没修改”忽略，删除最后一项可真实落盘；twice路径都按id把turn快照中尚不存在于live的新会话补入（含`notebook_create_session(autoOpen:false)`），且不回删并发新增。**仍为partial**：完整三路合并以防旧快照覆盖并发已有内容尚未完成，不能声称Item29整体关闭。
- **验证与交付**：前端**113/113**、tsc/build通过；Rust全工作区**224 passed / 0 failed / 2 ignored**、0 warning（kernel-auth23、kernel-runtime55）。Android beta.6最终APK（56,526,758字节，versionCode2100600）SHA-256 `a640ac50b36ed7db3140e97f06a79254159bd0fb8a078e45b8b6303c2b47dbd9` 已覆盖安装Pad407a2949（PID12237，保留数据），签名与CRC通过；重新打开§8.3 3D Step实机截图`.tmp/beta6-pad-3d-step.png`，鲸鱼仍按球面投影在右侧可见显示“指重点”。其余平台仍待最终统一重打，完整三路并发合并等剩余项后续继续。

## 2.1.0-beta.5：审计第三轮——LLM协议完整性与技能目录一致性（2026-12-21）

- **OpenAI兼容上下文超限分类**：新增`classify_openai_http_failure`，对400/413/422（及带上下文代码的429）中包含`context_length_exceeded`/context window/maximum context/prompt too long等识别的响应归入`ContextWindowExceeded`，恢复自动压缩重试；认证/额度/限流/服务器分类保持独立。
- **提前EOF不再伪装正常结束**：OpenAI兼容SSE在收到`finish_reason`/`[DONE]`前EOF改发Transport错误；Anthropic SSE用独立`finished`记录是否真正收到`message_stop`，提前EOF报错，不再合成Finish Stop。保留正常`[DONE]`/`message_stop`路径和90秒空闲超时。
- **错误体有界**：两协议非2xx错误体改走共享`read_error_body_capped`，最多读64KiB并标注截断，避免恶意/异常大错误响应耗尽内存。
- **技能目录/加载一致**：`SkillRegistry::load`先按旧直查，未命中时按`list()`的frontmatter name索引读取同一条元数据，目录展示的别名不再调用即NotFound；保留model_invocable/正文上限/非软链检查。
- **验证与交付**：前端**113/113**、`tsc --noEmit`、`pnpm build`通过；Rust全工作区**223 passed / 0 failed / 2 ignored**、0 warning（kernel-llm16、kernel-skills11）。Android beta.5最终APK（56,510,378字节，versionCode2100500）SHA-256 `830f03ae08059969fbb5070088c0fb0e10271651bf2d13e82213ec4adc4c8c28` 已覆盖安装Pad407a2949（保留数据，PID9495），签名与CRC通过；实际发送真实模型回合“Do not call tools. Reply exactly OK.”收到完整“OK”，更新后的SSE完成路径端到端可用（`.tmp/beta5-pad-smoke-result.png`）。其余平台仍待最终统一重打，其他审计条目（并发持久化合并、compaction竞态、流式性能/主包等）继续留在goal后续。

## 2.1.0-beta.4：审计第二轮——只读主线、循环熔断、回滚、缓存与边界（2026-12-21）

- **三层只读主线**：`study_file_select` 纳入Rust只读守卫；锁定主线初始不再注入编辑工具和模式/选择性编辑技能；教学支线（包括teaching-task）后端预取全部拒绝，影子上下文真实传播origin分支标记；Pin快答在模型调用前及写锁内再次检查，主线不再被写入；前端移动/删除Step、Markdown/Slide插图、数学画板viewport与引用插入都在改UI/保存前拒绝，笔记删除按钮禁用且不弹原生确认。
- **工具循环熔断**：保留“无固定24轮上限”，新增纯状态`ToolLoopBreaker`：连续6轮全报错、连续6轮完全相同工具+参数、或staged_next_step连续8轮无任何有效进展则发送`TOOL_LOOP_CIRCUIT_OPEN`并停止该回合；成功后计数重置，长而有效的不同调用链不受限。
- **staged事务**：失败/熔断的staged草稿现在清UI效果、恢复焦点/全局模式并重置到本轮循环前历史，不再让已回滚工具调用污染后续上下文，并发送`StepDraftDiscarded`；正常回滚若修改了独立共享试题库，改用持久化文档路径保留真实新卷，不再走只存消息而丢卷；全局teaching_mode只在本次实际写入且epoch仍匹配时恢复。
- **缓存/导出完整性**：`SpeechService::clear_cache`同时清内存owners，防止幽灵归属回写；桌面导出先写同目录临时文件、fsync后原子替换（Windows已有目标用可回滚备份交换），中途失败不再截断旧备份；导入恢复TTS改为Result传播，失败保留暂存voice，成功才清理。词卡编辑保留间隔重复进度/掌握度，空有效词卡不覆盖原组；Slide upsert限制frameIndex<200防大整数空帧分配。
- **验证与交付**：前端112/112、`tsc --noEmit`、`pnpm build`通过；Rust全工作区**221 passed / 0 failed / 2 ignored**、0 warning。Android beta.4最终APK（56,715,082字节，versionCode 2100400）SHA-256 `072a2551326f33f97873e487b204d5a4d7499be7e287c37c4cc464d7911597e2` 已覆盖安装Pad407a2949（保留数据），在3D画板舞台及3D Step再次看到鲸鱼随球面投影显示（`.tmp/beta4-pad-3d.png`、`.tmp/beta4-pad-3d-step.png`）。本轮只重打Android beta.4，其余五平台待后续统一重打；详细见[HANDOVER §90](./HANDOVER.md)。审计剩余项（并发快照合并、OpenAI/Anthropic EOF、compaction、大会话前端性能等）仍保留goal后续轮次，不声称全关闭。

## 2.1.0-beta.3：3D 鲸鱼娘修复与审计高危项第一批（2026-12-21）

- **3D 鲸鱼娘可见性**：根因是 Step 讲稿跟随鲸鱼只挂在 `is3D ? 'hidden' : 'flex'` 的 2D 工作区内，且锚点只轮询同样被隐藏的 2D shell（3D 对象即使存在也取不到包围盒）。现在独立在可见的 3D 工作区内叠放鲸鱼，并以 `data-mb3d-object` 的真实投影包围盒逐帧锚定；2D↔3D 切换时校验 focusId 是否属于当前维度，跳过不渲染的 slider3d，自动选最后一个可绘制对象。Step 空画板也会在可视工作区内停靠，不再因没有对象整只消失。3D 拖转视角时鲸鱼会随对象投影移动。
- **Pad 真实证据**：beta.3覆盖安装 Pad `407a2949`（versionCode 2100300），从主线大厅打开旧 `§8.3 空间曲线及其投影.mathboard`，3D 画板舞台右下角与 Step 讲解中球面上的鲸鱼均实际显示；拖转约 80° 后仍在新投影位置可见。证据 `.tmp/beta3-pad-3d-verified.png`、`.tmp/beta3-pad-3d-step-whale.png`、`.tmp/beta3-pad-3d-rotated-whale.png`（中间构建）。
- **审计直接修复（beta.3 第一批）**：收紧权限只读快路（PowerShell `-Path:X`、POSIX `/`与通配符/软链、`date -s`），补 Python 写文件/PowerShell写入为高危并消除 `echo copy`/`list.remove()`/`arr.copy()` 误杀；`web_fetch` 拒绝 IPv4-mapped/NAT64/6to4/CGNAT/保留段，DNS 失败闭合、直接请求固定已校验地址，响应流式≤2MiB，远端日期不再按UTF-8字节截断panic；`TeachingBranch` 改显式工具allowlist（不含本机命令/网络抓取）；Android Python 输出双向≤1MiB、清理跨作业新导入模块并移除运行时写`HOME`环境变量（进程级chdir/恶意native/死循环强停仍是剩余边界）。
- **3D/数学/音频**：修复3D坐标轴刻度二次投影飞出画布；3D/后台2D upsert 保留手工`labelOffset`、拒绝重复id与重复slider名、重验整图引用、校验surface范围/segment异端点/polygon不重复点/正数trim，2D补圆半径/滑块重名/intersection引用类型/单写锁；`z`保留且3D滑块自动命名跳过数学保留字；纯3D围栏允许无viewport、√2.5按单一小数处理、3D schema接受颜色/null补丁和title null；视觉自检不再诱导写只读viewport/相机；纯文本讲稿不误报模型转换失败，Web朗读加看门狗；Canvas后台插入数学图计入单步卡片/连线护栏、同步stage并转义Markdown；SVG按localName拦命名空间外链并按实例重写渐变/裁切id，后端也拒绝不安全SVG；数学图插入和后台作图继续遵守原只读引用语义。
- **验证**：前端 `pnpm test` **112/112**、`tsc --noEmit`、`pnpm build`通过；Rust全工作区 **220 passed / 0 failed / 2 ignored**、0 warning（`kernel-tools` **82**、`kernel-runtime` **54**）。Android beta.3最终APK（56,698,698字节，versionCode 2100300）SHA-256 `b30551ce2cf31685cd04521e9deeff35b324dff46e3387ec9e68ef99092b70cd` 已覆盖安装Pad并完成最终重取证；本轮只重打了Android beta.3，Windows/Linux其余五平台尚未用此提交重打包。**未宣称整个审计清单已全部关闭**：原生Python隔离/强停、三层只读全部穿透、死循环熔断、事务回滚、流式重渲染、主包mathjs减重、并发持久化、LLM协议、图像MIME、前端竞态/移动端等剩余项仍需后续轮次；本轮只关闭上述已验证条目。

## 2.1.0-beta.2：AI 3D数学绘图、2D/3D自主切换、Canvas后台数学图像（2026-12-21）

- **AI 3D绘图工具**：新增 `mathboard3d_read` / `mathboard3d_upsert` / `mathboard3d_remove`，覆盖 point3d、segment3d、vector3d、slider3d、polygon3d、box3d、sphere3d、cylinder3d、cone3d、surface3d，按2D的整对象增量upsert/颜色补丁/原子校验/引用连带删除规则工作。工具schema显式声明x/y/z、from/to、center、radius、尺寸、vertices、expr/范围等；残缺几何、错误点引用、重复slider变量名返回`INVALID_MATHBOARD3D_OBJECT`/维度不匹配，整批零改动。view/相机只读。
- **数学课自主切换2D↔3D**：`mathboard_set_dimension(mode:"2d"|"3d")` 设置当前数学画板模式并持久化；2D objects与3D scene3d分别保存，来回切换不丢内容；3D工具与维度切换仅在MathStep及有权限的教师/教学支线/追问/预取角色暴露。视觉自检识别活动3D的增删并引导正确工具；Canvas后台编辑不误触活动板自检。
- **Canvas后台作图+插入**：在CanvasStep中 `mathboard_create_file(title,dimension)` 仅向当前会话归档文件列表追加一个空白`.mathboard`，不切换Canvas舞台/活动文件/卡片/步骤；`mathboard_upsert`与`mathboard3d_upsert/remove`（以及read）可带`fileId`只改该后台文件，`canvas_insert_math_image(fileId)`把其以文件名引用卡插入Canvas。3D-only文件不再被`collectSessionMathImages`计为0对象而隐藏；插入弹窗/卡片显示3D只读空间图并随源文件引用解析。选择`open_teaching_stage("math")`继续讲时仍沿用原活动数学文件，不与后台文件混淆。
- 验证与交付：`pnpm test` **104/104**、`tsc --noEmit`、`pnpm build`通过；Rust workspace **216 passed / 0 failed / 2 ignored**，`kernel-tools` **78 passed**、0 warning。最终六平台beta.2产物已重打包并写入`release/SHA256SUMS-2.1.0-beta.2.txt`；Android版`2.1.0-beta.2`（versionCode2100200）已覆盖实装Pad407a2949并正常启动（PID17763），Windows/Linux仅包校验。详细大小/哈希/安装与验证边界见[HANDOVER §88](./HANDOVER.md)。未在Pad人工跑真实模型调用3D工具/Canvas后台插图，端到端模型行为仍需人工验收。

## 2.1.0-beta.1：审计驱动的流式备份、语音恢复与前端减重（2026-12-20）

- **磁盘流式 Notebook ZIP**：导出在`spawn_blocking`用`ZipWriter<File>`直接流式压缩附件与归属音频，Android `content://`先写私有临时ZIP再流式复制并清理；导入将SAF输入流式暂存为文件，再以`ZipArchive<File>`解析并逐条`io::copy`落盘。**不恢复任何压缩包/单条/条目数/总解压/JSON大小上限**；附件/音频不再整块驻留内存，仍须只导入可信来源。
- **音频恢复**：批次一次整理归属并单次原子写`owners.json`；从磁盘流式复制到缓存临时文件再发布；校验普通文件/拒绝软链；导出索引的真实MIME随暂存`.mime`恢复，未知类型不再误当MP3；成功后清理工作区`voice/`避免双份常驻。
- **公式与围栏**：双端公式门控先线性遮蔽Markdown围栏（含引用块、任意反引号/波浪线长度）与精确长度行内代码，再扫描真实公式；过滤`$10 到 $20`/`$10/$20`/`$10-$20`等货币，保留`$5$`/`$10^2$`/`$5 and $x$`，不把未闭合开符二次扫尾；读稿输出剥离可变长最外层围栏并按长度收紧生成预算。`markdownFences`无分配统计UTF-8、缓存关闭正则、支持引用块内围栏。
- **权限辅助**：基线已覆盖审计列举的`env rm`/`cmd /c del`/PowerShell别名/`from os import`等；beta.1再补组合shell参数（`bash -lc`）、引号可执行名、`.exe`后缀、Python空白/续行与常见模块/函数别名，仍只是审批启发式，绝非OS沙箱。
- **性能/体验**：8姿态图转WebP（727KB→137KB，保留PNG供旧Slide兼容）；会话与错题卡沿用`content-visibility`长列表延迟布局；`NotebookHubView`按需加载。主入口约1196KB→1167KB。未做高风险ECharts/mathjs/world全量拆分、PDF二进制IPC或undo重构。
- **Step模式只显示当前Step追问分支自己的问答**：复核截图发现当时没有已选分支（只有「新分支」、占位为「创建…追问分支」），实际是教学支线课堂本身处于Step模式，被旧条件当作普通课堂而显示了整段讲课。现在只要处于Step模式：主线或教学支线课堂一律显示空态，不显示课堂messages；只有真正进入Step追问分支才显示该分支带`Step N.1`归属标记的自有问答。教学支线退出Step模式仍是正常课堂，模型私有fork/父会话原数据不改。
- **数学画板AI绘图标签自动避重叠**：无显式`labelOffset`的标签仅作为显示派生偏移，在结构重建/容器尺寸变化后按真实DOM包围盒、屏幕边界、其他标签及点标记避让，优先最近候选；用户手动偏移固定不动，拖动从自动位置起算。纯布局回归2项，前端**88/88**。
- **数学画板AI改色可用**：`mathboard_upsert`对已有对象支持`{id,color}`样式补丁（保留几何/标签/手动偏移），语义色白名单`primary/secondary/tertiary/error/muted`，`null`清除；schema显式列出color枚举，非法`red/#hex`等被后端`INVALID_MATHBOARD_COLOR`明确拒绝而非假成功。
- **数学画板参数实时刷新**：侧栏参数值仅改变非结构性`spec`，`setSpec`更新值后显式`board.update()`让JSXGraph重新求值依赖滑块的点/函数/曲线；修复值已变但图上几何滞后的回归。
- **exam_create_paper同步试题集**：考试命题/批改的`CanvasMutated`不再被“下一步requireStepCommit事务”暂存后随未提交草稿丢弃；成功效果立即发往前端并记录标记，即使本轮未commit_step回滚，也只保留`exam_papers`题库变更，Step草稿/焦点仍回滚。
- **三层支线主线只读栅栏**：仅当主线→教学支线→该支线的Step追问子分支均存在时触发；主线不能创建/编辑/重命名/删除任何类型文件（Markdown/画布/导图/幻灯片/闪卡/数学画板/Step内容）也不能进入Step、开启自动推进/一键全图或调用`open_teaching_stage`。读写由store草稿变更检测、Note编辑器`readOnly`、Step动作、Rust派发`MAINLINE_THREE_TIER_READ_ONLY`多层拒绝；管理元数据、读取、出卷及在教学支线/Step分支正常操作不受影响；两层结构不触发。
- **MathBoard工具不再假成功**：`mathboard_upsert` 的 JSON Schema 补齐各kind几何属性/construct类型，后端写入前原子校验完整几何及引用存在/类型（`INVALID_MATHBOARD_OBJECT`指明缺失字段，失败零修改）；不再让缺x/y的point、缺center/radius的circle、只剩label的slider被前端静默丢弃。已有残缺旧对象用`mathboard_remove`或`replace:true`重建。详见HANDOVER §87.16。
- **连续工具调用不再被轮数拦截**：移除运行时`MAX_TOOL_ITERATIONS=24`及“连续执行了24轮工具调用，已自动暂停”的硬停提示。工具链持续执行到模型自然结束（无工具调用、commit_step/handover）、流/请求失败或用户取消；仍保留上下文自动压缩、单工具超时、显式审批与视觉检查独立预算。
- **超时审批自动收起**：后端继续以120秒为硬期限并随请求下发绝对`expiresAtMs`；批准卡按该期限自动清除`pendingApproval`及会话持久状态。工具返回`APPROVAL_TIMEOUT`时常规/管家两事件流也立即收起；后端已报“不存在或已过期”时点击不再留下死按钮，短暂IPC失败仍可重试。超时只表示本次命令未执行，不自动放行。
- **分级返回**：删除顶部显式「返回主线」按钮；分支中左上角原生返回箭头/面包屑按父会话逐级返回：Step追问→所属教学支线→主线大厅，主线再←返回笔记本入口。支线被禁自动推进提示也改为返回上一级；主线→Step两层同样回其直接主线，不跨级。
- 验证：前端**101/101**、TypeScript/build通过；Rust workspace测试**212 passed/0 failed/2 ignored**、check0warning；真实Edge无头引擎实测参数从1→2时依赖点`(2,1)→(4,2)`，密集标签包围盒0重叠。版本`2.1.0-beta.1` / Android versionCode `2100100`。

- **交付**：六个最终平台包已重新构建并写入`release/SHA256SUMS-2.1.0-beta.1.txt`（大小/哈希/实装证据见[HANDOVER §87.12](./HANDOVER.md)）。Windows x64/ARM64便携ZIP、Linux x64 DEB/RPM、Linux ARM64 DEB、Android ARM64 APK。最终六包已完成构建、CRC、签名/版本与哈希校验；Pad 407a2949已覆盖安装含MathBoard严格校验、无固定轮数工具链、Step课堂门控与超时审批自动收起的最终APK，重启后PID22463存活。Windows/Linux未实机安装；MathBoard修复由真实导出的残缺调用回归和实装二进制检查验证，旧残缺快照需重跑作图。

## 2.1.0-alpha.5：最后一步开启自动语音＋自动播放时正常朗读（2026-12-20）

- 修复最后一步开自动语音和自动播放仍不播：完成态`shouldSpeak`改认`finalSpeechUnhandled`（当前可见最终讲稿未处理），不再只依赖`lessonNarrationPending`；新最终Step先启动一次真实TTS，成功后不触发下一步。语音开→关停当前音频但保留自动推进的语义不变。
- **最后一步收尾顺序**：语音讲解收尾中、正在播报，或文本计时翻页尚未结束时，不显示「继续延伸」按钮；真实TTS播完或文本估算翻过最后一页后才显示。`planAutoNarration`新增`final-complete`，最终朗读完成时自动调用`setAutoAdvanceStep(false)`关闭自动播放，不会多推一步；语音关闭时沿最终页计时结束后同样关闭。
- 修复`speakNarration`权威收尾未清`lessonNarrationPending`：在isCurrent finally随isTtsSpeaking=false、完成记录一起原子释放，避免完成态永远收尾及最终计时卡住。新最终讲稿、已处理不重播、completed只结束不推进的回归覆盖。前端**83/83**通过。

- 六平台均已构建为alpha.5，最新总校验：`release/SHA256SUMS-2.1.0-alpha.5.txt`；Android已在Pad实装验证，其余五平台构建与包校验通过。

## 2.1.0-alpha.4：导入 Notebook ZIP 不再设置任何体积/数量上限（2026-12-20）

- 修复导入失败：上一版拆掉整包128MiB/累计256MiB后，仍遗留单条64MiB与ZIP条目4096限制，会拒绝含大PDF/大量音频片段的完整备份；现在一并移除。
- **导入Notebook ZIP不再设任何大小或数量护栏**：压缩包大小、单文件大小、ZIP条目数、累计解压总量、JSON文档/笔记条目大小全部不受应用层上限；完整读取并解析，仅保留格式版本、路径安全、UTF-8/JSON/文档结构与字段校验。须只导入可信来源备份，应用不再防解压炸弹/超大内存占用。
- **自动语音关闭语义**：从开启切到关闭立即 `stopSpeaking()`，停止当前合成音频、系统播报与待合成队列并保留已有内容；不关闭自动推进开关。之后由控制器按语音关闭路径继续文本阅读计时，不立即跳步；手动“停止播放”仍只停语音不改自动播放。
- 六平台均已构建为alpha.4（Windows x64/ARM64便携ZIP、Linux x64 DEB/RPM、Linux ARM64 DEB、Android ARM64 APK），总校验见`release/SHA256SUMS-2.1.0-alpha.4.txt`；仅Android实装Pad验证。
- 版本 **2.1.0-alpha.4**，Android versionCode **2100004**。

## 2.1.0-alpha.3：仅导出本笔记本音频，移除整包/解压总量导入上限（2026-12-20）

- **修正导出范围**：alpha.2把全局TTS缓存全集都放进导出包，现收回为**仅本笔记本的音频**。每次实际合成把`notebookId`传给Rust，缓存写入内容寻址音频后在同目录`tts/owners.json`记录归属；点击命中缓存也会补记归属。同一内容被A/B两本使用时两边都拥有，该音频各自导出一次；未归属任何笔记本的缓存不导出。
- **导入恢复归属**：v3包恢复音频时按新导入笔记本id记录归属，已存在同键音频也补记，不会带走或覆盖其他笔记本缓存。
- **去掉整包与解压总量限制**：移除导入端128 MiB压缩包上限和256 MiB累计解压上限，文件路径与`content://`均直接完整读入，分批附件/音频不再累计截断。单条附件64 MiB、ZIP条目数4096、Canvas JSON16 MiB等按点名校验保留，不再宣称防ZIP炸弹总量；这是用户明确要求，导入的包必须可信。取消容量上限的TTS/ASR保留缓存仍不自动淘汰。
- 验证：kernel-speech **9 passed/2 ignored**（归属隔离/共享/持久重载/导入恢复/无上限保留）、TS及Rust workspace编译检查通过，前端**81/81**。版本 **2.1.0-alpha.3**，Android versionCode **2100003**。

## 2.1.0-alpha.2：音频缓存随导出包携带且取消容量上限（2026-12-20）

- **导出包含完整音频缓存**：笔记本导出不再按原始展示讲稿猜测TTS键（公式页真正合成的是AI读稿或本地降级读稿），改为收录语音缓存中全部有效TTS音频`.bin`与MIME信息，写入`audio/files/<key>.<ext>`及`audio/index.json`。导出包不包含ASR文本记录（它不是音频）。
- **取消音频缓存容量上限**：移除TTS/ASR缓存200 MiB总预算及mtime淘汰，所有成功合成的音频和ASR缓存持续保留，直到用户主动清空缓存；原子写入、`.mime`伴随和命中touch保留，配置保存仍原子。
- **导入恢复**：导入v3包时除解压到新笔记本的`voice/`附件区外，也将安全文件名的音频片段恢复到本机TTS缓存（按音频文件头缓存的键/MIME对应），离线播放可直接命中；已有同键缓存不覆盖。
- 注意：导出包含的是本机语音缓存全集，因此可能大于单个笔记本正文；导入ZIP的128 MiB压缩/256 MiB解压安全护栏仍保留，防止不可信压缩炸弹，不因取消磁盘缓存上限而移除。版本 **2.1.0-alpha.2**，Android versionCode **2100002**。

## 2.1.0-alpha.1：公式门控口语读稿与重新生成（2026-12-20）

- **仅含公式的段落调用 AI**：同一讲稿中无公式的页直接做本地确定性朗读清理，不请求读稿转换模型；含 `$…$`/`$$…$$`/`\(…\)`/`\[…\]` 公式的页才转写口语。后端同样拒绝无公式的AI转换请求，双重门控。
- **短句不扩写**：读稿指令明确要求短句/短词/单公式保持简短，禁止补主语、补背景、举例、评价或改成完整长句；输出长度保护从5×+500收紧到2×+12，超长结果不保存、自动回退本地准确公式朗读，可手动重试。
- **重新生成读稿按钮**：含公式讲稿的讲稿栏右侧新增刷新按钮（`narration-regenerate`）。点击会停止旧朗读、绕过内存成功缓存和已保存模型稿，仅重跑公式页；成功后仍只更新TTS `speechPages/ttsScript`，展示用 `bubble` 原文/公式完全不变。普通纯文字讲稿不显示此按钮，因为没有AI转换步骤。
- 持久化签名升级为 `:v2:model|fallback`：旧版对所有页统一AI改写留下的读稿不再作为新策略缓存；无公式页不覆盖原讲稿。前端 `pnpm test` **81/81**，新增公式检测/签名及按钮门控回归；Rust `tts_script` 专项 **5/5**（含公式边界、短句禁止扩写、过长输出拒绝）。版本 **2.1.0-alpha.1**，Android versionCode **2100001**。

## 2.0.1-fix.2 / 2.0.2 修复版：自动语音开关即时生效、计时明确区分语音开关（2026-12-20）

- 修复自动语音开关在静音时已把当前Step标为“已处理”，导致点击开启只亮图标、当前讲稿不朗读：现在从关到开的单次边界释放该标记，立即走真实朗读；已开启的重复渲染和手动朗读在途保持去重，不会重播或叠音。
- **语音开启**：以实际 TTS 播放与完成记录计时；合成/播放期间只等待，不用文本倒计时并行。自然播完呼吸1200ms后推进；播放途中关闭开关不打断正在播的音频，沿用真实完成；取消不推进，真实失败才降级文本估算。
- **语音关闭**：按讲稿长度估算阅读时间并同步逐页，不启动 TTS；开启语音会立即清理文本计时并启动朗读，关闭总自动播放则立即清计时、稿页锚点并停下后续自动换页。典型19页×80汉字约4分58秒，平均每页约15–16秒。
- 回归前端 **79/79**、tsc通过；Android versionCode **2003001**（高于2.0.1的2003000）。六平台产物与校验见 HANDOVER §81。

## 2.0.1 修复版（fix.1）：末页控制与无音频自动翻页节奏（2026-12-20）

- 完成态（含最后一步）不再隐藏“自动播放”开关，Pause/Play 按钮可随时关闭由自动播放驱动的讲稿翻页。
- “语音讲解收尾中”指示改为**附加**显示，不再与“继续延伸”按钮二选一；继续延伸按钮固定在时间轴可滚动区右侧，避免长 Step 历史/横向溢出时被静音与自动播放图标挤掉或遮挡。
- 无音频自动播放移除全长24秒硬上限，按文本/公式估算并最大30分钟；典型19页×80汉字约4分58秒（每页约15–16秒），不再约1.2秒跳一页。真实语音完成仍由store结果驱动并保留1.2秒呼吸。
- 回归：前端 **78/78**、tsc通过；新增 `autoplayControls.test.mts` 与长讲稿估算断言。版本 **2.0.1**，Android versionCode **2003000**。

## 2.0.0 正式版（2026-12-20）：终审 N1–N7 修复

- OAuth 回调循环接收并忽略 favicon/探测请求，单连接5秒读超时、请求头≤16KiB，600秒总截止不变。
- SVG 改静态元素白名单（剔除 style/script/动画/filter/use 等），全部 url(...) 仅允许本地 #id，输入≤512KiB、节点≤1200。
- PPTX 等 OOXML 转义剔除非法 XML 1.0 控制符；Mermaid 节点 ID 加安全前缀规范化，标题/边标签折叠换行并转义引号、尖括号、方括号和反引号。
- 模型发现请求仅允许 http/https，禁跟随重定向，响应体≤2MiB（错误摘要≤4KiB）。
- 录音异常释放麦克风，最多300秒自动停止采集，`stop()` 幂等；保留 ScriptProcessor 兼容降级，AudioWorklet 迁移仍待做。
- （历史，beta.1已移除24轮暂停上限，见顶部与HANDOVER §87.15）工具迭代达到24轮时向用户显示暂停/继续说明并写入最终助手消息，不再静默停下。
- Anthropic/OpenAI SSE 读取增加90秒空闲超时、2MiB单行/事件上限，改为游标处理后一次性 drain。

正式版版本号 **2.0.0**，Android versionCode **2002999**。完整交付与验证见 HANDOVER §79；终审第二部分的长期项未全部实施，不作为本次已交付能力宣传。

## 2.0.0-rc7：圆环弧长修复、缓存配额与持久化可靠性（2026-12-20）

- **进度圆环只显示一个粉点**：`jjArcDraw` 动画的 CSS `stroke-dasharray` 覆盖了 SVG 展示属性，结束后仍为 `0 var(--c)`，圆头线帽只剩一个点。现用 `--arc` 传入真实弧长，keyframes 的 `to` 和基础规则均保留 `var(--arc) var(--c)`；强项蓝弧与待提升粉弧按总量比例绘制，数值仍由纯函数计算。回归 `progress.test.mts` 锁定CSS/参数。
- **语音缓存上限与原子配置**：TTS/ASR 磁盘缓存总预算 **200 MiB**，写入按 mtime 淘汰最旧项，淘汰 `.bin` 同时清理 `.mime`；命中刷新 mtime 支持 LRU；缓存/`speech_config.json` 写临时文件+sync+替换，配置保存失败向前端返回错误且不覆盖内存配置。
- **Vault 孤儿回收**：canvas 已提交后清理 `cards/` 与各会话 `cards/` 不再引用的 `.md`，同时移除 `written_markdown` 缓存；回收已删除会话的卡片正文；保留非 md 文件，删除失败不破坏已提交状态。
- **学习计划确定性边界**：非法 `nextRunAt` 的启用计划按间隔修复并记录，不再永久失效或被当作立即到期；禁用计划不会因稍后提醒重新排期；触发前保存 notebookId，切换后不再跨本启动；纯函数回归 `scheduleRules.test.mts`。系统级离线通知/多条到期队列仍属未完成体验项。

## 2.0.0-rc6：围栏/可视化治理、角色与 Skill 边界加固（2026-12-20）

- **Markdown/图表围栏**：公共 `safeEncodeFenceSource` 处理孤立 UTF-16 代理项，避免 `encodeURIComponent` 使整段回复崩溃；公共逐行围栏状态机支持反引号/波浪线与3个以上长度，4反引号内嵌3反引号不再提前关闭；未闭合图表/画板流显示“正在生成”占位；表格/代码边框改用主题 outline token；笔记预览复用单例 markdown-it、动态加载图表 hydration、同款围栏状态生成大纲。
- **TTS 降级朗读**：先整块摘要图表/Mermaid/画板/普通代码围栏，JSON 键、坐标数组、节点文本与代码不再被读出来；仅保留“此处是一幅数据图表/流程图/数学画板图示/一段代码示例”。数学/内联公式 verbalizer 与展示 bubble 语义不变。
- **可视化资源配额**：单围栏源码 ≤64 KiB（字节 UTF-8），超限降级为可展开、已转义源码且不进入 hydration；每视图每类最多24个实例，超过折叠后续实例；图表 JSON 校验纯对象、type 与 series 上限，ResizeObserver 改 rAF 合并。
- **Rust 角色/权限**：`ToolRole` 改已知工具与角色显式 allowlist，未知工具一律拒绝；Step 追问移除 run_command/run_python/swarm/web_fetch/计划增删/全局概览/建会话；教学支线移除计划增删/概览/建会话；Prefetch 仅保留私有草稿与只读工具。命令识别穿透 env/变量前缀、cmd/路径/busybox/PowerShell 包装；Python from-import 别名/动态 import/eval/exec/写模式 open 命中需审批，只读 open 不再误报。
- **批注/Skill/后台 IO**：`notebook_read_state` 与 `read_study_file` 共用规范路径+1 MiB 的批注读取；目标 sessionId 精确匹配优先，未找到/多匹配明确报错不回退全景。Skill canonical 根约束、单技能定向加载不扫描全部根、frontmatter 闭合仅认独立整行、技能提示不暴露宿主机绝对基目录。Anthropic 原生请求为最终 system 与 tool schema 添加 ephemeral cache_control（DeepSeek兼容端点不加）。`import_notebook_file` 读取ZIP、解包、校验与落盘整体迁入 spawn_blocking，set_document 仍 await 原子切换。
- 完整测试/产物见 HANDOVER §77；未做项（TTS/ASR缓存配额、Keystore、PDF/题库、confirm替换等）不宣称完成。

## 2.0.0-rc5：功能审计加固与确定性进度（2026-12-20）

- **Hub 进度圆环不再恒为 0%**：`summarizeProgress` 纯函数按所有章节的 `completed / total` 计算总体进度，`needs-work` 章节已完成的页数同样计入圆环且用粉色分区；异常计数夹紧，不依赖 AI 判定“强项”。新增 `tests/progress.test.mts`。
- **崩溃与状态修复**：修正 `MainlineHall` 条件 return 后调用 Hooks；根挂载新增可恢复的 `AppErrorBoundary`；新建/切换/删除/导入笔记本统一清理临时状态并 flush 待保存文档；导出检查保存返回值，移除导入二次冗余落盘；新笔记本不支持文件显示真实失败原因与重试，不再伪造“已附加”。
- **审批/工具边界**：只读快路逐参数限制在工作区并阻止单级父目录、绝对/UNC/环境变量路径；破坏性命令按完整命令词识别，Python 文件/进程/网络 API 在 FullAccess 仍需确认；Android Python 脚本经真实路径约束且 ≤256 KiB；命令输出管道各限 1 MiB 且持续排空；Swarm 继承父回合并有60秒超时，超5个明确拒绝，输出按不可信 XML 转义；Skill 官方优先于项目同名、禁止 symlink 跟随、256 KiB/目录256项上限与 XML 转义。
- 回归：前端 **67/67**；Rust **203 passed / 0 failed / 2 ignored / 0 warnings**。仍未完成的账户加密、离线系统通知、PDF/题库功能扩展、Prompt Cache/二进制 IPC/TTS 缓存配额等不宣称完成，详见 HANDOVER §76。

## 2.0.0-rc4 自动朗读竞态修复与第二轮性能优化（2026-12-20）

- **修复自动播放提前进入下一 Step**：控制器不再在 effect 重入时重置处理键/重启朗读，也不再在真实音频仍播放时并行跑估算倒计时。`speakNarration` 在关闭麦克风/完成/失败时原子写入 `lastSpeechCompletion`；`planAutoNarration` 纯决策表只在真实自然完成后留 1.2 秒呼吸再推进，用户停止/切换不复用为失败回退。时序证据与边界见 [HANDOVER.md](./HANDOVER.md) §75。
- **Pad 受控复现**：旧诊断包在 Step2 第 3 段中途开启自动播放会暂停当前音频并从第 1 段重播；rc4 诊断包同一操作后继续第 2 段队列，直至 t≈152s 已自然播完 14 个后续音频、推进到 16/19 段，期间没有提前跳 Step3。之后设备被外部远程工具切走并最终断连，最终无调试 APK 尚未安装到 Pad。
- **最终代码浏览器集成回归**：真实 `StepAutoController` + store + 2 Step / 5 段异步语音，播中开启自动播放不重播、5/5 完成前不推进、最后结束后约 1267ms 才进入 Step2；见 HANDOVER §75.5。
- **M3 最后一公里**：原始彩色 Tailwind 状态类全库 0；浅色 `mastery #2f6448`、`tertiary #805300` 在暖纸/高容器上 ≥4.5:1；装饰/空闲 glow/pulse 改为静止，仅真实在途状态使用 `.jj-live-pulse`。
- **I/O 与渲染**：Vault 卡片 Markdown 内容指纹跳过未变更写入、`canvas.json` 紧凑字节、`notebooks.json` 元数据不变时节流 10s；config/telemetry 原子写，5 MiB 遥测日志轮转最多两份；原 11 处同步写盘全部改阻塞池串行写入。保存 debounce 200ms（退出/隐藏 flush）；KaTeX 真 LRU、Inline 行缓存 1024 项，历史消息/题库启用 `content-visibility:auto`。
- 验证：`pnpm test` **64/64**，Rust workspace **200 passed / 0 failed / 2 ignored / 0 warnings**。本批只产 Android rc4 APK，其他五平台仍是 rc2 交付产物，不含这些改动。

## 2.0.0-rc3 M3 可读性/动效与可靠性整改（2026-12-20）

- 依据 [M3_UI_AND_MOTION_AUDIT.md](./M3_UI_AND_MOTION_AUDIT.md) 与新版 [OPTIMIZATION_SUGGESTIONS.md](./OPTIMIZATION_SUGGESTIONS.md) 完成第一批高优先级整改，详见 [HANDOVER.md](./HANDOVER.md) §74。
- 全部 32 个被引用的 M3 色彩角色在 CSS 与动态主题中定义；组件内原始状态色板迁移为语义 token，移除所有 `backdrop-blur*`、`transition-all`，全局按钮按压缩放改为紧凑控件显式启用。
- Android 原生状态栏/导航栏、窗口背景跟随暖纸浅色与沉静深色；主题桥等待 Tauri WebView 挂载后幂等附加，前端 Android Tauri 上重试同步；release 仅 `BuildConfig.DEBUG` 才允许 WebView 调试。
- 全球面排版最小 11sp、恢复缩放与文本选择；修复设置监听卸载泄漏、最后的整店订阅、文档保存 TOCTOU、隐藏/退出前 flush、保存短暂 I/O 失败退避重试与 KaTeX 渲染缓存。
- Pad 实测浅色外壳画面与原生上下栏均切换为浅色；`pnpm test` 55 pass、Rust workspace 197 pass / 2 ignored / 0 warnings。**本轮只重打 Android rc3 APK，其余五平台 release 产物仍是已交付 rc2，未包含本批 UI/性能改动。**

## 2.0.0-rc2 TTS 实机根因修复（2026-12-20）

- **实机实证**：Pad 407a2949 抓包证明讲稿/读稿未混：界面保留 LaTeX 原讲稿，`synthesize_speech.text` 收到的是口语化读稿；失败发生在 Edge TTS 后端。
- **根因一**：Tokio `TcpStream` 域名解析出现 `failed to lookup address information`；新增 Android 系统解析回退（ping 返回字面 IP）与 AliDNS JSON-over-HTTPS（固定 IP `223.5.5.5`，不依赖 DNS），按 IPv4 优先连接，WebSocket URL 保持原主机名以供 TLS SNI/Host 校验。
- **根因二**：连接成功后 `tokio-tungstenite` 在 rustls 0.23.49 获取进程级 CryptoProvider 时因 ring/aws-lc 特性歧义 panic，导致 invoke 永不返回、前端一直“停止播放语音”。`kernel-speech` 直接依赖 `rustls`，在 Edge 合成前幂等安装 ring provider；每次合成尝试放入 `tokio::spawn` JoinHandle 隔离第三方 panic，失败转为可重试错误而非卡死。
- **前端防线**：读稿准备 60 秒超时并复位朗读状态；Android WebView 无 `speechSynthesis` 时明确提示切换网络 TTS/检查网络，不再静默回到“开始播放语音”。详见 HANDOVER §73。

## 2.0.0-rc1 性能、可靠性与模块化定稿（2026-12-20）

本版以 `2.0.0-beta.14` 为基线，按 `OPTIMIZATION_SUGGESTIONS.md` 的高收益项完成发布候选优化；功能与文档数据格式保持向后兼容。

- **首屏减重**：`visualRender` 不再被 store 静态引入，仅真实 `visual-inspect-required` 时动态加载；pdf.js worker/PDF 渲染、modern-screenshot、导图返图（独立 `mindmapInspectRender.ts`）与数学画板返图按需拆包。`App.tsx` 低频视图/弹层（错题本、题库、新建笔记本、笔记编辑、资源创建、苏格拉底弹窗、首次引导）全部 `React.lazy`；XYFlow CSS 仅在画布/导图视图加载。
- **渲染与状态**：35 个组件/编辑钩子的整店订阅改为 `useShallow` 显式字段选择器；`MathMarkdown`/`InlineMath` 记忆化，普通正文不再执行图表/画板 hydration，出现占位块才异步加载重型运行时；流式正文与推理 delta 用 `requestAnimationFrame` 合批，工具事件/回合结束立即 flush。
- **文档持久化**：前端 `documentSaveQueue` 实现 40ms 合并 + in-flight 期间 latest-wins，避免每个 token/编辑都全量写盘；失败不再吞掉，经 `setSaveErrorListener` 统一提示用户并保留内存修改。Rust `set_document` 将 `VaultStore::save_notebook` 放入 `spawn_blocking` 并返回错误给 Tauri 命令；VaultStore 可克隆用于阻塞任务。
- **发布构建**：`[profile.release]` 启用 thin LTO、单 codegen unit、strip symbols；`package.json` 增加 `typecheck` 与 `verify`。`kernel-tools` 内联测试抽出为 `src/tests.rs`，`kernel-runtime` 的 session/turn 测试抽出为独立模块，Tauri 中转测试抽出为 `notebook_transfer_tests.rs`，生产源码外壳显著缩小。
- **TTS 稳定性加固**：读稿 fallback 增加不可抛出的 `safePrepareFallbackSpeechText`；`speakNarration` 在读稿准备阶段捕获异常、复位 `isTtsSpeaking/ttsPlayback`、提示并挂接单次重试，不再因异常读稿卡死在“正在朗读”。仍坚持讲稿 `bubble` 与纯朗读 `ttsScript` 分字段保存，正常优先隔离模型、降级实际口语化公式。新增队列与保底回归，最终 `pnpm test` **50/50**，`tsc`/`cargo check --workspace --tests` 通过。

## 2.0.0-beta.14 全域数学渲染、讲稿/读稿分字段落盘与数学 TTS 降级（2026-12-19）

- 修复画布连线标签 `$D_j$` 原样输出：React Flow 边 label 改由 `InlineMath` ReactNode 渲染；同时补齐数学画板 Step summary、主线大厅分支标题/说明/预览/文件名、教学支线链接标题与任务的数学渲染。可编辑输入、源代码、工具原始 JSON 保持源码；它们不属于展示渲染层。
- **教学讲稿与 TTS 读稿明确分字段保存进文档**：`NarrationBeat.bubble` 是展示讲稿（Markdown+数学），同一 beat 的 `ttsScript` 是逐页换行分隔的纯 TTS 读稿，`ttsScriptSignature` 记录转换器配置与 model/fallback 来源；旧单气泡 `FocusState` 用 `ttsBubble/ttsBubbleSignature`。Rust/TS 模型、Step 快照、阶段同步与保存均保留这些字段；隔离读稿模型成功后写回当前活动 Step 与 session.stageData 并保存，重载后签名匹配直接复用，不重新请求。
- **TTS 不再把公式读成“公式”占位**：新增纯函数 `mathSpeech.ts`，降级路径实际口语化公式（分式读“c分之…”、根号、平方/立方/次方、上下标、求和/连乘/积分、希腊字母与运算符）；正常路径仍优先使用隔离读稿模型，展示 pages 永远原讲稿。详见 HANDOVER §71。

## 2.0.0-beta.13 教学课堂的多条 Step 追问分支（2026-12-19）

- 修复独立教学任务支线进入 Step 讲解后右侧只出现空态、没有分支切换器和「新分支」的问题：教学任务支线现在是完整课堂，可像主线一样在同一个 Step 上创建、保留、切换多条追问分支；追问嵌套的父课堂是当前教学任务，而不会误挂到顶层主线。每个追问仍独立保存画布与对话，不修改原课堂及其它追问。

## 2.0.0-beta.12 会话级统计、教学支线 Step 续讲与数学讲稿（2026-12-19）

- 底部轮数/步数/tok/s/token/缓存命中/上下文占用改为按 AI 会话隔离保存和投影。教学支线后台运行只更新自己的统计，不再覆盖主线底栏；切换会话加载各自计数。旧版没有归属的全局累计数不会被冒充分配给任何会话。
- 教学任务支线是独立课堂：恢复自动播放、一键完成全图和自动下一步，只有 Step 追问分支继续拦截（前端 store/控件和 Rust preflight/prefetch 同步）。同时后端禁止教学支线首个 Step 自报 isFinal/completed 提前结课，旧版单步完结的教学支线载入时无损重开下一步。
- 小鲸鱼气泡只展示正式教学讲稿，数学符号/公式保留标准 `$...$`/`$$...$$` 由数学渲染器展示；TTS 读稿只在合成链路使用，不回写、不覆盖 UI。模型工具契约不再要求把 bubble 改写成少公式口语稿。完整设计与实测见 HANDOVER §69。

## 2.0.0-beta.11 鲸鱼气泡内的命令批准执行窗口（2026-12-19）

- 当模型调用本地命令触发审批门时，鲸鱼娘讲稿气泡现在直接显示 **「小鲸鱼申请执行命令」** 窗口：风险等级、规则、原因、工作目录、完整命令、安全边界说明，以及「允许本次执行」「拒绝原因（可选）+ 拒绝」。等待期间按钮禁用并显示正在提交；后端回传失败时请求保留在气泡内并 toast 错误，可重试，不静默取消。
- `CommandApprovalCard` 增加 `variant="composer" | "bubble"`；真实舞台由 `StageFooter → NarrationDock` 在气泡内渲染 bubble 变体（非 Step、无讲稿时也会单独出现），`CompanionAvatar` 直接显示的语音气泡也支持同款审批。气泡接管时 `UnifiedComposer` 不再重复显示同一请求，纯聊天/移动端聊天/闪卡等无鲸鱼气泡场景继续保留 input 上方兜底窗口。
- Pad 真实模型触发 `run_command("mkdir whale_approval_probe")`：界面只有 1 个批准窗口且位于 `narration-dock/stage-footer`，风险显示“工作区命令执行 / workspace-exec-gate”；实际点击「允许本次执行」后 Rust 命令完成 exit_code=0，模型确认目录创建且审批窗口消失。浏览器回归覆盖批准一次精确 IPC、带原因拒绝、失败后保留重试与兜底路径。详见 HANDOVER §68。

## 2.0.0-beta.10 全流程生成拦截与真实 Step 徽章（2026-12-19）

- **假 Step 徽章根因**：Pad 真机 RPC 取证显示教学支线 `br-db42c6e3`（teaching-task）实际只有 **0 个已提交 Step**，却有 10 张卡由模型自报 `stepBadge`：4 张 S1、4 张 S2、2 张 S3，同一生产回合调用 20 次 `canvas_upsert_card`。旧 schema 将 `stepBadge` 当可写整数，只用于装饰渲染，不关联真实 Step。现将其从 schema 删除；工具若收到该字段在访问文档/计数器前直接返回 `STEP_BADGE_READ_ONLY`、零修改。画布 S1/S2…只由前端 `deriveCommittedCardStepBadges` 从具体文件已提交快照投影；未提交卡不显示任何 S 编号，旧模型伪造值不再渲染或回传模型。
- **教学支线恢复逐 Step 生产**：修正 beta.9“一个教学支线回合连续交付整套成果”的过度放权。TeachingBranch 恢复 `stage_point_and_say`/`stage_focus_camera`/`commit_step`，仍禁止委派、乱切舞台、增删移 Step、交接、ask_user、swarm、评分。移除 `is_teaching_branch` 对画布 6 卡/导图 1 节点的配额豁免；系统提示改为一次只推进当前一个 Step，完成讲解→一次 commit→结束回合。自动播放与一键全图在所有支线隐藏并拒绝；教学支线仅允许用户显式手动“下一步”，每次只推进一个 Step。
- **所有自动入口统一拦截**：新增 [stepGenerationGate.ts](<D:/projects/jingjing_academy/src/utils/stepGenerationGate.ts>) 为 Step 栏、store 和 sendPrompt 共用；自动模式在任何支线以准确原因拒绝（追问分支/教学支线分开），主页无阻塞时一键全图正常可用。追问分支自动下一步在 sendPrompt 与 Rust run_turn 双层拒绝（`BRANCH_AUTO_BLOCKED`）；后端预取也拒绝任何带 `branchParentSessionId` 的会话。教学支线持久化的旧 stepMode/handover 在载入归一与 openSession 中清除。
- **Pad 实测**：切换原 Gboard 拼音到 Oplus 输入法发送纯 ASCII 后恢复 Gboard。真实模型主线生成 Step1 后，一键全图按钮 enabled，点击后正常完成 Step2并提示成功，没有误报分支；DOM 徽章为系统投影 S1×2、S2×2，持久化 raw card.stepBadge 全为 null。真实主线委派 Task A/B 后，进入教学支线 Task A 首轮生产仅提交 **1 个 Step/2 个数学对象**（read→upsert→point×2→commit），没有自动按钮；显式点一次手动下一步只新增 **1 个 Step**（累计2步、4对象），每回合一次 commit。用户原 §1.1 的旧脏数据在修复包中打开显示 10 张卡、无任何假 S 徽章、无 Step 控制条。证据见 HANDOVER §67。

## 2.0.0-beta.9 角色工具边界与标准工作流（2026-12-19） *(以下为历史设计记录；教学支线工具与一回合多步策略已由 §67 beta.10 修订)*

- **不同代理角色只暴露且只能执行本角色工具**：新增 `ToolRole` 七类策略（主线讲师、教学支线制作专员、Step 追问协作者、影子预取、教务处、系统管家、命题老师）。`ToolEngine::schemas_for_role` 同时按教学阶段与角色过滤；`execute_one_allowed_for_role` 在真正调度前再次校验，返回 `TOOL_NOT_ALLOWED`，拒绝时不产生任何 UI 效果或文档修改。避免只靠系统提示“请不要调用”而模型仍可见/可执行越权工具。
- **各角色标准工作流**：主线讲师可使用完整当前阶段工具及委派；教学支线制作专员只有阅读、独立文件、生产和自检工具，移除 delegate/open_teaching_stage/commit_step/Step增删移/交接/指图/ask_user/swarm，必须一次准备完整成果而非伪装 Step 课堂或等待点击；Step 追问协作者保留分支内修改、讲解、ask_user、正式出题，移除委派及推进/重排 Step/交接工具；影子预取仅保留只读与草稿工具，移除命令/Python/联网/问用户/建文件/委派等；教务处保留教务规划、建/续会话、定时任务、命题和阅读；系统管家仅维护进度/任务及读取，不得建会话/命题/删任务/联网/问用户；命题老师只可命题与读取。
- 教学支线与 Step 追问角色在整回合固定，切舞台后重新生成的工具模式仍按该角色过滤，不会恢复禁区工具。系统提示同步为标准流程，明确工具缺失即不得声称完成相应动作。
- **首次生成画布空白真正根因已用 Pad WebView CDP 定位**：ReactFlow 通过 `onNodesChange(dimensions)` 把可测量尺寸写入节点 `measured`，未测量节点以 `visibility:hidden` 挂载。旧节点同步 effect 每次文档刷新都整数组覆盖，删除 `measured`；DOM 尺寸未变时不重新报告，因此实时生成期间一直隐藏，重开才会出现。现使用 `reconcileFlowNodes` 合并派生文档字段与 ReactFlow 运行态（保留 measured/width/height/drag），新节点正常进入测量后可见。新增 5 项回归测试；真实 Pad 新建画布由真实模型生成 4 张卡、提交 Step，CDP 从首卡到完成均 visible，最终截图聚焦目标卡完整显示。
- 包含 beta.8 的追问分支停止自动推进/一键成图、首次生成取景与新卡标记过期、分层自动排版、`stage_point_and_say` 不自动进入 Step、教学支线真实状态与文件归属修复；详见 HANDOVER §65–§66。

## 2.0.0-beta.8 自动推进尊重追问分支、首次生成图纸可见、层次排版与讲解边界（2026-12-19）

- **追问分支内不再自动推进 / 一键成图**：打开或新建追问分支会立即停止 `autoAdvanceStep` 与 `autoCompleteSteps`，清掉倒计时并持久化关闭自动播放；控制器对恢复/注入的旧标记也会自愈清除。分支内 store 拒绝对两种自动模式的重新开启，Step 条隐藏自动播放与一键成图按钮；返回主线后它们保持关闭，不会延迟补发一轮。手工点「下一步」仍是显式主线操作。
- **首次生成的画布不再空白**：首个回合的画布从 0 张卡开始，卡片到达时相机在 React Flow 测量新节点之前调用 `fitView`（空节点表成了 no-op），叠加新卡入场动画在 WebView 中可能停在首帧透明状态，于是只有首次生成看起来“没有图”；重开文件或后续生成已测量/已去掉新卡标记后才正常。相机现在等待 `useNodesInitialized`，对无有效焦点目标/首次生成/切换到追问分支的 Step 执行适应视口的全卡取景；`useFreshIds` 的入场标记在动画窗口后自动失效，不再永久保留透明首帧。
- **自动排版重写为稳定的分层布局**：`canvasLayout.ts` 用 DFS 回边处理 + Kahn 最长路径分层，双向重心排序减少连线交叉并保留更优结果，列内节点按父/子平均位置迭代居中；循环论证不再把所有环节点与后继都堆到最后一列。新增 5 个纯函数排版回归与 5 个支线状态回归（共 25 项单测），覆盖菱形汇聚、交叉消减、环、分支树与手调高度。
- **`stage_point_and_say` 只指图讲解，不再唤起 Step 模式**：普通自由画布收到旁白/指向事件时只更新焦点、姿态与讲稿，不把 `stepMode` 置真，不会因隐蔽切换 Step 而让下一条普通输入被路由进追问分支。原本已显式处于 Step 模式时仍正常更新讲解。
- **教学支线「制作中断 / 已完成」标记按真实产出校正**：原标记只在首次后台制作结束时写一次；§1.1 首次工具失败后，用户在支线里继续「下一步」并完成 5 个 Step，旧 `error` 却永不更新；Hall 又因该旧标记把已有成果的文件从全部文件里隐藏，看起来像被 §1.2 覆盖。实际 Pad 导出 ZIP 验证两条支线文件独立存在：§1.1 拥有 18 卡 / 5 Step 的 `§1.1 二、三阶行列式.canvas`，§1.2 拥有 5 卡 / 1 Step 的 `§1.2 全排列及其逆序数.canvas`，文件 id 与字节均各自独立。现在有效状态融合最新助手结果、真实卡/Step/笔记等产出：后续成功继续把陈旧中断修复为已完成；最新回合报错/警告则不再错误显示已完成。每个真实回合的 running/done/error 都会更新该支线的持久状态，载入时也自动校正旧记录，Hall 不再隐藏有真实产出但标记曾中断的支线文件。回归 `.tmp/feedback-200b8-branch-status.mjs` 与 `tests/teachingBranchStatus.test.mts`。

- 六平台 `2.0.0-beta.8`（Android versionCode `2001008`）构建与 Pad 真机验证见 HANDOVER §65。

## 2.0.0-beta.7 教务处唤起会话必须使用 AI 新写的独立首轮提示词（2026-12-19）

- **修复 `notebook_create_session` 没有 AI 新提示词 / 新会话照搬发给教务处原句**：创建会话时 `initialPrompt` 现为**必填**，必须由教务处 AI 根据用户需求重新组织成交给新会话讲师的独立任务说明（学习/转化目标、范围、交付要求、资料 `sourceId`），不能省略、留空或原样照抄用户发给教务处的整句。工具 schema 列为 required；Runtime 对缺失/纯空白直接返回【新会话提示词必填】且不创建会话，模型可补齐后重试；继续保留 beta.6 的「先讲xx/再讲xx」顺序护栏。
- **新会话首轮实际发送 AI 新提示词**：前端严格采用 `session-created` UI effect 携带的 `initialPrompt` 来创建并启动新会话，教务处在自己会话里仍只显示用户原请求；工具产出的标题、目标舞台、教学模式、技能与附带图片照旧生效。续学 `notebook_resume_session` 时，AI 新写的 `followUpPrompt` 发送给已有会话，不会把用户对教务处说的原句转发给讲师。
- **Pad 真机先调通再打全平台包**：在 OPPO Pad（序列 407a2949，Android/ColorOS，已连接真实 DeepSeek V4.1 Flash）安装并调试 beta.7；在教务处发送请求后，教务处气泡仍是用户原话，而自动打开的新会话「神经网络如何学习：梯度下降可视化」首条用户消息是 AI 新写的长任务说明（可视化画布交付、损失曲面/梯度更新/学习率对比、参考本笔记本线性代数资料与关键假设），并继续调用 Python 绘图工具；确认修复后才构建其余平台产物。
- 保留 beta.6 的图标化幻灯片顶栏、统一设置菜单与续写式重试，以及 beta.5 单条支线安全重置。

## 2.0.0-beta.6 幻灯片工具栏精简、属性侧栏可收起、续写式重试与教务指令护栏（2026-12-19）

- **幻灯片头部只留高频图标**：文字/公式、表格、图片、标注块、图表、流程图、撤销/重做、参考线与总览都改为紧凑图标按钮，保留中文 `title`/`aria-label`，不再挤占横向空间。顶栏不再直接堆叠导出按钮。
- **统一「幻灯片设置」菜单**：右上一个齿轮按钮收纳视觉主题（纸感浅色/学术蓝白/深幽暗色）、揭晓预演、自动播放新讲稿开关、框选问 AI，以及整套幻灯片的导出。`.pptx` 与 `.pdf` 各只有一个入口，移除了原顶栏 `.pptx`/`.pdf` 与「更多舞台工具」导出菜单的重复；主题、语音与框选状态继续真实生效。
- **「幻灯片与文稿属性」可收起**：文稿属性/元素属性侧栏头部均有收起按钮（`slide-inspector-collapse`），收起后只留窄轨展开按钮（`slide-inspector-expand`），把宽度还给舞台；元素选择、已写讲稿和用户主动收起的状态不因重绘丢失，展开后回到对应属性内容。
- **有上文的重试接着写，不推翻重来**：普通教学/聊天与教务处管家的失败助手消息若有已输出正文（或教学回合已有工具进度），点重试会保留原用户消息、助手消息 id、已有推理/正文/工具时间线，去掉末尾失败警告后把已输出部分作为助手前缀发回模型继续生成；新增量继续写进同一条回答。纯连接失败且没有任何上文时仍从干净的空占位重新请求。Runtime 在显式重试时不再重复追加原用户输入，持久化并续接已输出片段，成功后合并完整文本并清除续写临时标记；不会自动重试已开始输出的请求。前端与 Rust 单测覆盖前缀恢复、仅警告清理、工具进度、取消/新回合清理与旧会话状态兼容。
- **教务处发指令只谈目标，不预写「先讲xx」**：教务处系统提示、学习管家技能及 `notebook_create_session.initialPrompt` / `notebook_resume_session.followUpPrompt` / 焦点课程与定时任务的工具描述明确要求只交代学习/转化目标、范围、交付物与资料 ID，由目标会话按教学模式自主展开。Runtime 工具侧另设确定性护栏：含「先讲xx/再讲xx/最后讲xx/先介绍…」式授课顺序的指令会被拒绝且不创建/修改会话或任务，并返回改写提示；用户自己输入的原始消息不受影响。Hub 主题/重点课程、试卷讲评与错题、资料截图/精读按钮中的硬编码固定讲解步骤也改成结果导向目标。
- 保留 beta.5 的单条教学/Step 支线独立安全重置，以及更早的首启鲸鱼娘引导、Step 讲稿护栏/逐图缓存归属、分支绿点与单层 LLM 重试。

## 2.0.0-beta.5 单条支线独立重置（2026-12-19）

- **只重置选中的那一条支线**：主线大厅「全部支线」每张支线卡右侧新增重置按钮（环形箭头，`hall-branch-reset`）。点击先展开就地确认面板，明确说明会清空该支线的消息与生成文件、保留主线和其他支线；点「取消」不产生任何修改，点「确认重置」只替换目标支线。重置后会清除编辑撤销栈，避免把旧支线误撤销回来，并提示下一步如何重新开始。
- **教学支线回到「待制作」**：清空该支线的全部消息、画布卡片/导图/画板/笔记等生成文件，以及归属该支线的试题集与定时任务；保留原始任务要求、课程安排、已保存的首轮完整提示词、技能与目标舞台，状态回到 `queued`。随后重新点击进入该支线会按原任务从干净状态制作，不会自动启动其他支线。
- **Step 追问支线回到原主线 Step**：保留追问自己的标题，但从所属主线同一 `branchParentStepIndex` 的原始快照重建——只留下该 Step 及更早的 Steps、该 Step 的卡片/连线/数学画板/思维导图与焦点，恢复原来的舞台/教学形态、Step 讲解视图和鲸鱼讲稿；清除后来追问的消息、文件与交接/题目状态。主线的后续 Steps 和文件不被回滚。同时清理旧支线的私有模型上下文并重新从主线 fork，避免旧推理污染重置后的对话。
- **运行中保护与当前支线处理**：真正有活动回合的支线重置按钮禁用，直接调用也拒绝并提示；已经在后台排队的支线可由用户主动重置回待制作，等待队列稍后会跳过它。若正在查看的正是要重置的支线，先返回所属主线大厅，再替换快照，避免切换会话时把旧视图写回。其他正在运行的支线、主线、共享文件与队列不受影响。
- 保留 beta.4 的首启鲸鱼娘教程、Step 可见性/逐卡讲稿与缓存目标修复、分支绿点、共享时间线与单层 LLM 重试优化。

## 2.0.0-beta.4 鲸鱼娘首启引导、Step 可见性修复、分支绿点与全局优化（2026-12-19）

- **第一次打开 App 由鲸鱼娘带路**：无完成记录时自动弹出五步全屏新手引导（欢迎、左侧笔记本与会话、主线大厅与文件、单步讲解、开始学习）；每步切换鲸鱼娘姿势与说明卡片、可上一步/下一步/点进度点/跳过/Esc/完成，移动端竖屏可滚动。完成或跳过后写本机界面偏好 `jj_onboarding_complete_v1`，后续启动不再自动弹；不发送消息、不改学习文档。随时可在「设置 → 关于 → 重新观看新手引导」重播，不重置已完成状态。
- **Step 卡片与鲸鱼娘可见性**：移除画布/思维导图上覆盖在节点之上的暗角遮罩（`spotlight-veil`），卡片与鲸鱼娘不再被压暗或遮挡；鲸鱼节点带稳定 `companion-avatar` 与姿势标记。底部讲稿正常占独立布局，不遮住画布。
- **stage_point_and_say 不再把多张新卡挤在一张上**：工具 schema 将 `targetCardId` 列为必填；Rust 在画布同一步新建多卡时把重复/缺失的讲解指向下一张尚未讲的新卡；`commit_step` 新增【卡片讲稿护栏】，任何新建卡尚无自己的讲解就拒绝提交并保留卡片/计数/已录讲稿；单卡只靠 `commit_step.bubble` 的旧路径继续兼容。前端只对本次回合 AI 新建卡做防御性对齐，提交时信任 Rust 已校正的逐段目标，不再用前后 Step 差集猜测。
- **讲稿缓存按焦点身份失效**：`NarrationReadState.targetSignature` 把每页 `targetCardId` 纳入复用键；不同 Step 即使讲稿文字完全相同，只要指向新卡就重新生成页面映射，朗读/手动翻页的鲸鱼与镜头不会回到上一张卡。
- **分支运行小绿点**：左侧「笔记本」行在对话或分支后台制作时亮起绿色脉冲点（`sidebar-notebook-running-dot`，含已标记 running 的排队/刚启动支线）；主线大厅中，运行中支线所属的 Markdown 笔记等文件行显示 `hall-file-running-dot`，支线卡状态胶囊与主线消息后的支线链接也带绿色运行点，首轮教学支线尚未产出文件时仍能在支线卡看到。运行结束后只按活动状态显示，不永久残留。
- **AI 对话重复造轮子审核与收敛**：所有输入框已共用 `UnifiedComposer`，但 Inline/Drawer/Hub-Concierge 三套 transcript、滚动和流式状态各自复制。beta.4 先把 Concierge 错误/重试时间线更新抽成 `messageTimeline` 共享纯函数并修复漂移：失败时结算 pending 工具、警告写入 timeline 不再被隐藏、重试移除失败工具行、预览提前返回清 running 标记、旧助手消息不误显示「思考中」。内联与抽屉的滚动/草稿及全量窗口统一仍列为后续（见 HANDOVER §61 审核）。
- **全局代码优化审核**：修复 LLM stream 双层重试导致的 3×3 最多 9 次请求，runtime 只保留上下文压缩/图像降级恢复，provider `retry_stream` 单层总预算 3 次（含真实 loopback HTTP 500 回归）。新增可跟踪 `pnpm test`（9 项）及消息时间线/讲稿目标单测；其余按严重度列出的性能、重试、主题 token、巨型文件、类型安全和死代码项见 HANDOVER §61，不在 beta.4 冒险大重构。

## 2.0.0-beta.3 Step 严格按文件归属（2026-12-19）

- 每个 Stage 文件的 Step 历史用**具体文件 id** 建索引并包含当前活动文件；不再把 Step 当作会话级/仅按类型归档的数据。即使会话只有一个文件，也始终属于该文件。
- 切到其他类型再回来、创建同类型新文件、切换归档文件、AI 后台开新舞台时只恢复目标文件自己的 Step。全新同类型文件为空；不同文件的 Step 不串用、不继承。
- 删除文件同时删除该文件的 Step 索引；删除唯一的活动文件不会把旧 Step 留在会话或后续新文件上。未带文件 id 的旧文档继续兼容旧类型键迁移；桌面与 Rust 内核均维护这一归属。
- 保留 beta.2 的 2×2 新建菜单/会话单一新建入口、继续延伸页精简、图上可收回滑动条及草稿提交语义。
- **恢复 Linux 构建并补齐三包（2026-12-19 后续）**：丢失的 WSL `JingjingBuild` 以全新 Ubuntu 24.04.4 rootfs 导入到 `.tmp/wsl-jingjing-build`，恢复 Node/pnpm/Rust 工具链及双架构 GTK/WebKit 开发库，重新同步最终源码并成功构建 `release/JingjingAcademy_2.0.0-beta.3_arm64.deb`、`JingjingAcademy_2.0.0-beta.3_amd64.deb`、`JingjingAcademy-2.0.0-beta.3-1.x86_64.rpm`；与 Windows x64/ARM64 ZIP、Android arm64 APK 共六件交付物，校验值见 `release/SHA256SUMS-2.0.0-beta.3.txt`，证据见 HANDOVER §60。

## 2.0.0-beta.2 排版收口、继续延伸页精简、图上滑动条（2026-12-19）

- **新建文件菜单改为规整的两列**：大厅「全部文件」与会话文件条打开的统一新建对话框，四个文件类型现在是等宽等高的 2×2：第一行「新建空画布｜新建思维导图」，第二行「新建 Markdown 笔记｜新建数学画板」。数学画板不再独占整行，去掉「2D 作图」角标；笔记本级新建的导入资料/拍照转笔记继续在后续一行排列。必填文件名流程、扩展名补全和创建后打开新文件的规则不变。
- **会话文件条只留一个「＋ 新建文件」**：去掉原来并排的「＋笔记 / ＋画布 / ＋画板 / ＋导图」，点击统一进入上述四宫格，再选类型、填文件名。大厅右上「新建文件」和会话文件条现在入口一致、排版一致。
- **继续延伸页面只保留延伸主题**：最终 Step 完成并点开「继续延伸」后，底部只显示可选的继续探究主题按钮和左侧「返回」、右侧当前「继续延伸」切换；不再显示上一步的「小鲸鱼讲稿」标签、旧讲稿正文、朗读按钮、分段页码/前后翻页，以及底部右侧的退出 X。点左侧「返回」或再次点「继续延伸」即回普通完成态，原讲稿/朗读/分页与退出按钮完整恢复。
- **数学画板滑动条默认放在图上**：有参数的 2D/3D 数学画板在画布左下显示浮动的滑动条控件，可点「收回」收成紧凑胶囊，再点胶囊展开；添加滑动条后默认直接出现在图上，不必先展开侧栏。侧边栏「滑动条」页及属性编辑仍保留，收起后也可在侧栏继续管理。
- **输入当前值，提交才同步画板**：图上卡片与侧边栏滑动条栏都提供可编辑的当前值输入框。拖动滑块只移动草稿滑块与草稿数值，输入数字也只更新草稿；**不会**在每次移动/每次按键时改文档或重绘图。普通拖动在**松开指针**时提交一次，手输数字在 **Enter 或失焦**时提交并吸附到范围/步长，Esc 取消草稿恢复已提交值；侧栏和图上控件在提交后同步为同一值，整个提交只产生一次可撤销修改。原生键盘方向键调滑块也需确认（Enter/失焦）后才写回画板。2D/3D 与普通数学面板的即时控件（如属性面板内部编辑）保持原行为。

## 2.0.0-beta.1 支线点进入才制作，主线大厅去掉底部遥测条（2026-12-19）

- **没有点「进入此分支」之前，支线只登记、不制作**：主线委派多个教学任务后，只在主线消息和右上/右下登记待制作支线；不向支线发送首轮提示词、不调用模型、不改写支线消息，也不切换到支线的教学形态/技能。等待多久、重启后仍保持「待制作」，不会在主线回合结束时偷偷启动。
- **点击即开始，只启动你点的那一条**：点主线消息里原来的「进入此分支」，或点主线大厅右下该支线卡片，就进入该支线自己的页面并立即开始制作。首轮提示词、完整课程安排与所需技能随待制作支线一起保存，哪怕隔一段时间/重启再进入也能按原分工开始。未点的其它支线继续保持「待制作」；同时点开多条时按点击顺序串行制作。制作开始后离开支线不会取消，后台继续推进，完成/中断实时显示在大厅和主线按钮上；再次进入已完成支线只是查看，不会重复制作。失败会明确标为「制作中断」，不会无限自动重试。
- **主线大厅不显示最下面的全宽遥测条**：底部「轮/步 · tok/s · 模型 · 缩放」整条状态栏在大厅不渲染，面板直接延伸到工作区底边；输入框自带的轻量上下文提示、顶部模型/思考强度控件仍保留。离开大厅进入普通舞台或支线后仍按原样显示，无支线的普通会话不受影响。
- **主页「全部文件」也能新建，所有手动新建统一先问文件名**：大厅右上「全部文件」标题栏新增「＋ 新建文件」，可选画布、数学画板、思维导图或 Markdown 笔记；它把新文件直接建在当前主线会话名下（不是另开一条会话/支线），提交后立即打开新文件，返回大厅就能在全部文件中看到。Hub 的「新建」、侧栏「新建画布 / 导图 / 资料」、会话文件条的统一「＋新建文件」（beta.2 起收口原四个分类型按钮）、空笔记页「新建 Markdown 笔记」、插入数学图像里的「新建数学画板」以及拍照转笔记，全部复用同一个新建对话框与必填文件名步骤。文件名留空或只有空格时确认按钮禁用、Enter 不创建；必填提示可见，扩展名 `.canvas / .mindmap / .mathboard / .md` 未写自动补全、写错大小写不重复追加，危险字符替换为安全字符，同会话同名画布等自动加序号避免覆盖。笔记本级新建仍是新学习会话，会话级新建仍是该会话的独立文件，只统一入口与命名，不改变各自归属；导入已有资料仍保留原文件名，AI 自己调用 `study_file_create(title)` 生成的文件继续使用模型给出的标题。
- alpha.8 的主线大厅三区布局、文件聚合与打开归属、全部支线预览、真实主线对话及 alpha.6/7 既有功能全部保留；版本 `2.0.0-beta.1`、Android versionCode `2001001`。验收与产物见 [HANDOVER §58](./HANDOVER.md)。

## 2.0.0-alpha.8 主线大厅：一边对话，一边统筹文件与支线（2026-12-19）

- **何时出现**：只要一个学习会话的主线拥有至少一条支线（主线分派的教学支线，或从它创建的 Step 追问支线），它就有「主线大厅」。从侧栏或其他入口进入该会话、以及从支线「返回主线」时，**默认先进入主线大厅**；没有支线的普通会话保持原来的对话/舞台页面。主线第一次产生支线时也会就地进入大厅，不必手动刷新或重新打开。
- **左侧：真实主线对话**：不是只读摘要，而是完整主线消息流与输入框。继续提问会真实发送给主线（保留教学分支按钮、复制/朗读等原有交互），主线的流式回应实时显示在这里；支线成果不会混入主线消息。大厅里隐藏底部重复的文件条，文件统一放在右上。
- **右上：全部文件**：汇总主线所有当前与归档文件（画布、数学画板、导图、Slide、知识小卡、多篇 Markdown 笔记、试卷），以及已完成的支线实际产出的独立文件；Step 追问继承的父文件副本不会重复出现，未完成/早期失败的支线空白模板也不冒充成果。文件显示名称、类型与来源，点击会离开大厅并打开该文件；支线名下文件会先切到所属支线再打开，绝不把支线文件误载入主线。普通主线舞台/文件页顶栏提供「主线大厅」按钮随时回来。
- **右下：全部支线**：教学支线与 Step 追问都列出，卡片展示类型、标题、任务或对话预览、消息数、产物数和教学支线的实时状态（待制作/制作中/已完成/制作中断）。点击任意支线进入它自己的独立页面，所有支线顶栏都可「返回主线」回到大厅；后台制作推进或重试会实时更新卡片状态与文件列表。
- **布局**：桌面与 Pad 横屏是左宽右窄双列——左侧主线对话，右侧上下分为文件、支线两区，各自在面板内滚动；窄屏纵向堆叠可整页滚动，不丢面板或挤压对话。
- **延续与验证**：alpha.7 的侧栏不可选、数学等距网格/默认折叠/TeX 标签/代数区菜单/紧凑滑块、画布强制连线与 alpha.6 主支线制作均保留；版本 `2.0.0-alpha.8`、Android versionCode `2000008`。证据见 [HANDOVER §57](./HANDOVER.md)。

## 2.0.0-alpha.7 触屏数学画板与画布知识网络（2026-12-19）

- **侧栏标题不可选中**：侧边栏笔记本标题（含内联数学标题）不参与文本选择，拖动标题不会出现选区；重命名仍可编辑。
- **方正的数学画板网格**：横纵轴现在不仅使用等比例单位，还强制共享同一个世界坐标刻度步长；初次打开、折叠/展开代数栏、旋转/改变窗口与缩放后，横纵主轴刻度间距一致，网格保持正方形，不再出现 x 轴每 5、y 轴每 2 的长方格。
- **代数区默认收起**：2D/3D 数学画板进入时默认只显示 58px 的三标签轨道，把空间留给几何画面；点击「代数区」「工具」或「滑动条」才展开，添加/编辑对象等程序化动作仍自动打开对应栏。
- **对象标签支持 LaTeX**：点、线、圆、多边形、函数、角与度量标签支持 `$…$`、`$$…$$`、`\(...\)`、`\[...\]` 与文字混排，画板和代数区均用 KaTeX 排版；编辑框仍保留原始 LaTeX 源码，手动拖动标签及位置保存继续可用。
- **代数区右键菜单**：右键代数区任意对象直接打开与画布一致的菜单（编辑原始表达式、换色、显示/隐藏、删除）；右键空白处打开画板菜单（添加函数/滑动条、适配、重置、清空），不再弹出浏览器/全局菜单。
- **滑动条更跟手**：滑钮保持 12px 的精巧外观，触屏只有落在滑钮中心 11px 范围内才捕获拖动，范围外触摸不跳值；2D/3D 共用，保留键盘方向键、撤销/重做与原生输入语义。
- **AI 不再漏连知识卡**：画布每张新建知识卡都必须接入知识网络。`canvas_upsert_card` 新增 `connectFrom` 与可选 `linkLabel`，建卡同一次调用自动画边；漏连时 `commit_step` 的【知识卡连线护栏】会列出孤立卡并拒绝提交，AI 用 `canvas_connect` 补齐后才能结束本步。单张根卡的空白画布仍可直接讲解，分支卡与最后一张卡同样必须连接。
- **验证与交付**：见 [HANDOVER §56](./HANDOVER.md)；版本 `2.0.0-alpha.7`、Android versionCode `2000007`。

## 2.0.0-alpha.6 学习会话主线—支线教学任务分工（2026-12-19）

- **主线与支线**：每个学习会话现在有清晰的主线与支线关系。只有一项具体教学任务时，主线直接完成，不创建支线；课程包含多项可独立完成的教学任务时，主线负责统筹，把**完整课程安排**（目标、范围、顺序、任务关系）和**其中一项具体教学任务**交给一个全新支线会话制作。支线拥有独立消息、模型上下文、舞台数据与 Step，不出现在侧栏/Hub 的独立会话清单中，也不能继续创建下级支线。
- **模型契约与工具**：新增 `delegate_teaching_task(title, courseArrangement, task, targetStage?, skills?)`，所有学习模式的主线可用（Concierge 不可用）。基础系统提示与 schema 明确“多任务才逐项委派、单任务主线完成、支线只完成分派任务”。工具校验必填文本、长度、目标形态、最多 2 个技能、单回合最多 8 条支线；预取影子运行禁止执行；派生的 `initialPrompt` 原样包含完整课程安排与具体任务，并声明只做这一项、不再转交。
- **后台制作与状态**：主线回合结束时，前端将每条委派物化为 `StudySession` 支线并保存。（**2.0.0-beta.1 起改为显式点击「进入此分支」或大厅支线卡才启动生产；主线结束不再自动运行，详见上方 beta.1。**）点击后制作中的支线使用独立教学形态和技能，完成/离开后恢复当前查看会话的配置；失败不伪造成功，也不会无限重试。主线的分支按钮实时显示「支线待制作 / 支线制作中… / 支线已完成 / 支线制作中断」。支线生产回合允许连续写入整份画布卡片或导图结构，不再被普通课堂节奏限制为单个节点；普通主线教学护栏保持不变。
- **对应对话后的进入按钮**：委派结果记录在主线的 `viewState.teachingBranchLinks`，键为发起委派的那条主线助手消息 `id`。对话页只在该条消息后面渲染支线任务卡与「进入此分支」按钮；同一回合委派多个任务时按顺序显示多个按钮。点击进入独立支线，顶栏提供「返回主线」，回来后原消息、按钮与支线成果仍在；重新进入或持久化不会串消息或丢按钮。
- **验证与交付**：见 [HANDOVER §55](./HANDOVER.md)；版本 `2.0.0-alpha.6`、Android versionCode `2000006`。

## 2.0.0-alpha.5 画布数学画板按文件引用、可编辑每个 Step 画面与左侧滑动条栏（2026-12-19）

- **按文件名引用，不复制源码**：画布中插入的本会话数学画板现在是引用卡：`refDocId` 保存 `.mathboard` 文件名，Markdown 仅是与画板文件的可读链接，不含 ```` ```mathboard ````、对象、viewport 或表达式源码。渲染时从当前会话活动数学文件及文件归档实时按名称解析，因此修改数学画板后卡片自动显示最新内容；源文件被删或移出会话时卡片显示明确的未找到文件提示而不崩。AI 的 `canvas_insert_math_image` 语义工具只生成同样的引用卡，Rust 测试确认不会写入源码；笔记/Slide 的静态嵌入方式保持兼容。
- **引用画板可调整大小**：引用卡默认 520×420、`manualHeight:true`，选中后通过 React Flow 节点缩放柄调整宽高（260×140 至 1400×1400）；画板正文填满标题栏下方的全部空间，卡片拖动缩放过程中实时适配（引擎 ResizeObserver 保持等比例单位），松手落库并保留手动尺寸。实时内容更新不重置用户调整后的尺寸。
- **用户可调整每个 Step 的画面**：`syncUserPictureEditToSteps` 将所有手动内容编辑镜像到目标 Step 快照：Step 模式下更新当前正在查看的 Step（异常/临时索引回退最新）；**不在 Step 模式时只更新当前最后一个 Step**，即使 `activeStepIndex` 停在较早编号也不会误写历史。支持画布卡片/连线/位置与尺寸、数学画板对象/表达式/滑块（2D/3D），以及思维导图内容/配图；只同步实际变更的字段，不改摘要、焦点、讲稿、完成态/候选或其它 Step。手动编辑仍可撤销/重做，撤销恢复旧工作稿与旧快照；AI 仍走自己的语义动作与持久化路径。
- **左侧专用滑动条栏，滑条不再出现在画面**：数学画板侧栏现为并列三栏：**代数区、工具、滑动条**。2D 代数区不再重复列出滑动条，新增的滑动条直接切到滑动条栏；每枚滑动条有当前值读数、范围端点、步长、可键盘操作的 range 控件及「属性」入口。**滑动条仅作为左侧参数控件存在，不在画布上绘制轨道、滑钮或标签**；拖动/键盘改变值即时更新引用它的函数、点和几何图形，参与撤销/重做；点「属性」回代数区选中检查器可编辑变量名、范围、步长、位置。3D 同样只保留滑动条栏并移除画布底部常驻浮动条；参数变化即时驱动点/向量/曲面和 Step 快照，隐藏/删除仍安全。
- **验证与交付**：见 [HANDOVER §54](./HANDOVER.md)；版本 `2.0.0-alpha.5`、Android versionCode `2000005`。

## 2.0.0-alpha.4 画布插入本会话数学图像、AI 语义动作与菜单整合（2026-12-18）

- **画布插入数学图像**：画笔/荧光笔工具栏新增数学图像入口。模态框只列出**当前学习会话**已经画好对象的数学画板（当前文件优先，其他同类型文件取自有会话文件归档；空白模板不列出），显示标题、文件名与对象数。选择后把该画板作为只读快照卡片插入画布，原画板数据不被修改；也可在模态框点「新建数学画板」直接切到同一会话的全新空白数学画板。AI 对应使用语义工具 `canvas_insert_math_image(fileId?)`，只能引用同会话可信快照，不能手写围栏、viewport 或底层 JSON。
- **AI 与学习舞台的写入边界**：AI 先唤起对应 Step 舞台，再提交语义动作。`mathboard_upsert` 只接受 `objects/replace/title` 内容字段，**viewport/相机/选区/主题归交互视图层，AI 传 `viewport` 或未知字段会被明确拒绝且不写文档**；`canvas_upsert_card` 拒绝手写 `mathboard` 原始围栏。插入只读快照走专门动作 `canvas_insert_math_image`，要求当前会话活动舞台为画布并由后端读取归档。这条边界优先于之前「AI 可写 viewport」的旧行为。
- **数学画板精简菜单**：删除全部「载入示例」入口及示例生成调用（2D 菜单、工具面板、3D 工具/空态/桥接）。顶部不再散放插入触发器和 SVG/PNG 按钮；最右侧齿轮菜单统一提供「插入到画布 / 插入到笔记 / 插入到 Slide / 复制为 Markdown」和「导出 SVG / 导出 PNG」。保留撤销重做、缩放、2D/3D 切换、代数区与工具面板。
- **思维导图节点配图**：选中节点后在属性侧栏「配图」中插入/更换/移除本地图片（沿用画布压缩，存为 data URL），节点卡显示圆角图片；节点文本、备注、折叠、侧栏变化不丢配图。`mindmap_upsert_node` 可带经过校验的 `imageUrl`（有限尺寸的 png/jpeg/webp/gif data URL 或 http(s) 链接）；更新时省略表示保留原图，`null` 才移除，非法地址拒绝且不修改节点，已有 Step 快照同步。
- **全局功能宣传式文案清理（关于页除外）**：删除数学画板标题下的 JSXGraph/mathjs/无脚本无 CAS/每个对象可编辑撤销导出等宣传副标题，以及 3D 空态示例说明；清掉「新建内容」模态框六类卡片下的整段功能推销与数学入门功能清单、NEW/AI识图徽标；精简首页空进度、新笔记本、闪卡空态/通关/复习计划、学习管家及设置中的技术/自动生成式说明。保留标题与格式徽标、实际操作提示、错误/空态含义、快捷键与「关于」页中的技术与隐私说明；数学编辑器标签去掉 `（mathjs 语法）` 这类实现细节。
- **延续与验证**：保留 alpha.3 全部修复，未单独发布 alpha.2；版本 `2.0.0-alpha.4`、Android versionCode `2000004`。自动化与实机证据见 [HANDOVER §53](./HANDOVER.md)。

## 2.0.0-alpha.3 讲解收尾体验、自动播放、AI 数学画板与代数区编辑（2026-12-18）

- **完成态底栏重排**：本节完成时不再常驻显示三枚「继续延伸：…」浮层，也不再只显示一个点不了的绿色对勾。右侧改为可点击的「继续延伸」按钮；点击后在鲸鱼讲稿栏内显示三个延伸主题按钮，同时底栏左侧 Step 进度隐藏并替换为「返回」。返回可恢复，选择主题或再次点击继续延伸可收起；发送仍走 Step 追问路径。
- **拦截连续重复 commit**：每次模型回合只接受一次成功的 `commit_step`。同一批/同一轮接续的重复调用返回「重复提交已拦截」，不追加重复 Step、不覆盖快照/焦点、不重复派发 `StepCommitted`。正在等待交互的旧护栏不变。
- **自动播放读完最后一步**：最初、最后节点完成时不再因 `isCompletedNow` 提前清空定时讲稿。自动播放仍按相同阅读时长从第1页翻到最后一页并保留末页，倒计时归零后停止；绝不触发下一次生成。真实 TTS 仍按实际音频分段翻页。
- **AI 数学画板等比例坐标轴**：修复结构性重建（如 AI 同时改对象与视口）丢弃新视口并回写旧相机的问题，新视口会先按画板实际宽高比扩展短边再应用，保持 `keepaspectratio=true` 与 `unitX==unitY`。Rust 侧拒绝工具写 `viewport.keepaspectratio/keepAspectRatio`，并校验各轴范围有限、递增且有界；未知普通视口字段兼容仍保留。
- **数学画板代数区编辑**：双击代数区对象（自由点、函数、滑动条、圆）打开带入当前原始表达式的编辑栏，右键画布对象菜单新增「编辑原始表达式」。保存原位更新同一对象 id 并保持单次可撤销提交，允许引用/自动补充参数滑动条；非法表达式给出中文错误且不改数据，Esc/取消不保存。圆心/半径或点坐标等表达值会即时重算；派生构造对象不提供独立表达式并有说明。
- **侧栏收起**：2D/3D 数学画板的「代数区」「工具」标签已选中时再次点击会收起内容栏，仅保留窄轨道；点击任一标签重新展开。窄屏同手势关闭底部面板。
- **验证与产物**：详见 [HANDOVER §52](./HANDOVER.md)；版本 `2.0.0-alpha.3`、Android versionCode `2000003`。

## 2.0.0-alpha.1 统一动效与不同主题独立文件（2026-12-18）

- **统一动效语言**：源自 `UI_MOTION_SUGGESTIONS.md` 的令牌（instant/fast/base/medium/slow、四条 easing）已并入设计系统 §10。按钮/输入过渡拆为独立 `scale` 属性，支持按压缩放且不被 Tailwind 分层覆盖；**外观设置新增「界面动效：跟随系统 / 完整 / 减弱 / 关闭」**并持久化，切换主题以点击原点执行 View Transition 圆形揭示（能力不可用自动回退）。
- **真实可感知的动效**：轻提示/底部重试条/侧栏、对话抽屉/设置弹窗有 presence 进出场并保留 DOM 离场；新对话消息与新卡片只入场一次，流式回答带光标，思考三点统一为无弹跳节奏点；首页进度环描边绘制、进度条依次填充、数字滚动，设置导航使用滑动指示器。
- **教学舞台**：小鲸鱼姿态切换有短促弹性、庆祝/警示有克制反馈，2D/3D/画布/导图/Slide 焦点跟随改使用独立 translate 过渡；放映层交叉翻页并按揭晓顺序以淡入/上浮/擦除/缩放入场（可在 Slide 属性面板选）；要点时间轴连线有方向高亮；闪卡真实 3D 翻转、前后主题方向滑动，答题正确弹起/错误抖动，通关显示数字滚动与克制彩纸。
- **动效可访问与导出**：系统 `prefers-reduced-motion` 或应用内减弱/关闭将 CSS 时长压到近零并让 JS 相机与数字滚动立即到终值；完整模式可显式覆盖系统减弱。DOM 截图/导图/画板检查统一进入 `withMotionFrozen`，不让截图与相机过渡竞态。
- **AI 可访问多文件且不同主题不复用**：新增 `study_file_create(title)` 工具（全部可编辑教学模式开放，预取禁止）。同一主题续写才可继续原文件或 `study_file_select` 切回；不同主题/新任务必须创建独立空白文件，当前旧文件（内容与 Steps）安全归档，新文件获全新 `fileId` 并自动成为活动文件，绝不覆盖或混入旧主题。运行时文件目录提示、schema 与模式白名单同步，前端事件自然同步归档/活动文件。
- **验证与交付**：`tsc --noEmit`、`pnpm build`、Rust workspace 测试与六平台包（Windows x64/ARM64 portable zip、Linux x64/ARM64 deb+rpm、Android arm64 APK）见 [HANDOVER §51](./HANDOVER.md)。

## 1.2.7-alpha 自动播放翻页、一键全图容错与标签排版稳定（2026-12-18）

- **自动播放按讲稿翻页**：底部「自动播放」在语音关闭或 TTS 不可用、按估算阅读时长推进时，现在会让讲稿栏随倒计时逐页翻页并同步鲸鱼锚点；每页时长按原讲稿各页阅读成本分配，和总阅读倒计时同一时钟。TTS 正常播放时仍严格以真实音频段落为准，不被估算定时器抢翻页。
- **一键完成全图容忍偶发未提交**：模型某一轮偶尔只输出文字、错误或结束而未产生新 Step 时，不再立刻中断整轮自动生成。事务护栏丢弃该轮暂存修改后，控制器按有界退避自动重试（最多 3 次重试，共 4 次尝试）；中途成功即清零连续失败计数继续生成，连续耗尽才停止并提示。保留停止按钮、完成判定，不绕过单卡/单节点节奏，也不会自动回答 AskUser/审批。
- **数学标签排版稳定**：手动拖动的 `labelOffset` 是相对原生标签锚点的屏幕位移。点默认 `[8,8]`，线段/圆与滑块文字默认 `[10,10]`，不再把非点标签的默认排版抹掉；滑块名使用独立文字节点，以像素平移绘制（属性编辑/清零/重建/缩放/容器尺寸变化后仍有效）。机器人布局变化、缩放、响应式重排不再把标签甩走；未填位置的自动滑块第一次绘制后把实际坐标写回工作稿，主题/工具重建不再随当前视口改放锚点。修正也为 2D 标签布局回归，3D 标签拖动/持久化保持通过。
- **验证**：`tsc --noEmit`、`pnpm build`、Rust workspace **174 passed / 0 failed / 2 ignored**；浏览器确定性回归覆盖 TTS 实际音频翻页、语音关闭定时翻页、计时结束自动进入下一步、一键全图瞬时失败自动续跑与有界停止、2D 点/线段/圆/滑块标签拖动和几何变化/缩放/容器调整/主题重建/属性编辑/还原后的相对布局。最终证据见 [HANDOVER §50](./HANDOVER.md)。

## 1.2.6-alpha 交互与讲稿反馈修复（2026-12-18）

- **2D 标签拖动方向修正**：JSXGraph 原生标签 offset 的 Y 轴向上，现在仅在绘制时转换回屏幕坐标；鼠标/手指向下拖、向右拖，标签同向移动，属性面板的 X/Y 也按屏幕像素方向生效。3D 方向回归保持正确。
- **移除数学画板空板引导**：不再覆盖显示“开始你的第一幅数学作图”整块引导卡；空白画板直接保留网格与工具栏。
- **转写只用于语音，不覆盖展示**：`narrationRead.pages` 始终是原始教学讲稿（保留 Markdown/LaTeX，由讲稿栏正常渲染），新增 `speechPages` 仅存放逐页转换后的 TTS 读稿；每页原文对应一段语音，页码、实际播放、鲸鱼锚点仍同步，朗读开关/计时/错误回退不写回原文或 Step。转换中或完成后，屏幕讲稿都不会变成“读稿腔”。
- **讲稿提示词明确说人话**：通用核心、模式技能、`stage_point_and_say`/`commit_step`/Slide 讲稿参数与 TTS 改写器均明确要求用自然、可直接朗读的人类语言解释符号的含义与关系，只留少量必要公式，禁止堆砌符号、LaTeX 或公式串。
- **下一步改为可回滚事务**：只有点击「下一步」、下一步候选或自动推进才带 `requireStepCommit`。模型在该轮对文档/焦点做的工具修改先留在私有 turn 草稿，前端看不到、也不写盘；同一轮成功 `commit_step` 才一次性发布新 Step。若模型只聊天/做工具却未提交，整轮暂存撤销、当前 Step 和鲸鱼焦点保持原样，提示“未提交下一 Step，暂存改动已丢弃”。Slide 备课不属于强制提交，正常编辑不被误伤。
- **验证与交付**：`tsc --noEmit`、`pnpm build`、Rust **174 passed / 0 failed / 2 ignored**；新增最终证据见 [HANDOVER §49](./HANDOVER.md)。

## 1.2.5-alpha 预填充修复、分段讲稿/鲸鱼联动、可拖标签与提示词精简（2026-12-18）

- **预填充真正恢复**：数学画板初次自动适配只保存视口，不再递增教学文档 revision、不再取消后台已启动的下一 Step 预取。真实模型已在恢复的 Step 4 上完成影子生成，界面出现可点击的预取 Step 5；点击后立即重放。仅修改辅助 TTS 设置也不会使预取失效。
- **`stage_point_and_say` 立即生效**：即使已退出 Step 视图，只要模型调用该工具，界面会自动进入可见 Step 讲解态并显示指定焦点、姿态和讲稿，不再把更新写进隐藏状态；后台会话不抢前台。
- **同一 Step 多段讲稿各归其位**：模型可在一次提交前多次 `stage_point_and_say` 指向不同对象；每段气泡是连续讲稿的一部分，鲸鱼焦点随展示页、TTS 实际播放页与手动翻页切换到对应目标，不再只保留最后一段/最后一个焦点。旧单气泡 Step 自动兼容。
- **毕业帽新图标去掉白角**：使用用户新提供的鲸鱼娘读书与宫门插画，四角以抗锯齿透明圆角裁切；重新生成 Windows ICO/PNG、Linux 图标集和 Android adaptive/各密度启动图标。
- **数学作图标签可拖动（2D/3D）**：点/对象名与滑块名称标签可独立拖动，保存屏幕像素 `labelOffset`，不改坐标、滑块值或相机；轨道仍移动整个滑块、圆形滑块仍改值，支持规范化/导出/撤销与 AI 增量编辑保留。选中对象后也可在属性面板直接填写「标签 X / 标签 Y」或一键还原，不依赖拖中细小文字。
- **提示词全链路精简**：通用核心缩到 1070 字节，10 个模式技能正文合计 2200 字符，下一步提示缩为“继续下一步。”；每个会话的核心方向固定紧跟系统提示且不参与压缩；动态上下文只发送有变化的段；删除 schema 重复图表指南并修复截断/过期描述。
- **版本与交付**：`1.2.5-alpha` / Android `versionCode 1002005`（允许覆盖升级上一版）。真实复现、根因、验证与发布产物见 [HANDOVER.md](./HANDOVER.md) §47（真实模型运行）与 §48（本版新增）。

## 1.2.3-alpha 提示词精简、滑动条、TTS 读稿与关于页（2026-12-18）

- **系统提示词分工重构**：精简应用自身的通用规则、10 个模式技能与冗长工具描述，消除重复的身份、操作流程、口播规范与图表类型目录。通用核心只留跨模式原则，模式技能只写差异，参数/格式以工具 schema 为唯一手册；Harness 自身系统提示词不在此列。
- **数学下一步提示不再贴整板摘要**：删除数百字至上千字对象清单，只保留简短步骤指令；实时对象、引用与取值由 `mathboard_read` 返回，避免重复、过时与上下文膨胀。
- **2D 滑动条可移动位置**：拖动圆形滑块仍改变当前值；拖动可见的彩色轨道或名称标签整体移动位置并持久化；代数区检查器新增位置 X/Y 字段（留空自动）。移动不改变当前值，依赖函数与几何对象正常联动。
- **一次性 TTS 读稿转换与分段同步**：讲稿展示后即交给独立后台模型改写为自然口语读稿（`2^3` →「2的3次方」、`x^2` →「x的平方」）；**页面展示和 TTS 朗读使用同一份读稿、同一边界（96 字）分段，画面跟随真实正在朗读的段**，不再按估算时间独立翻页。持久化的原始讲稿不改。每次请求仅含固定改写规则和当前讲稿，不携带教学历史、不写入会话或磁盘；派生读稿只在内存做 64 条有界 LRU 与并发去重。失败/截断/空输出时展示与朗读共同切换为降级读稿，不阻塞语音；音频继续下一段预载。
- **辅助模型可配置**：「设置 → 语音与缓存」新增「读稿转换模型」与思考强度选择，独立于主教学模型；配置持久化到 RuntimeConfig，旧设置自动采用 `deepseek-official / deepseek-flash / low`。切换主模型不会改动读稿模型，反之亦然。
- **自动播放语音与开始播放解耦**：自动开关只影响之后新展示的讲稿，打开不会追着播当前已经显示的讲稿，关闭也不会打断正在播放的语音；讲稿栏独立提供「开始播放语音」「停止当前语音」按钮，手动操作不改变自动开关，仍可配合独立的自动下一步开关。
- **设置「关于」页**：显示运行时应用版本、产品说明、本地 Vault 路径、数据/AI 读稿边界和开源技术致谢。
- **预填充修复**：修改辅助读稿模型/思考强度不再清空主教学的下一 Step 预取；前端预取 key 使用完整提示词避免碰撞。
- **版本与交付**：`1.2.3-alpha` / Android `versionCode 1002003`。详见 [HANDOVER.md](./HANDOVER.md) §44（提示词/滑动条）、§45（TTS/解耦/关于页及构建产物）与 §46（展示朗读同步/预取回归修复）。

## 1.2.2-alpha 功能与修复（2026-12-18）

- **Windows 闪退说明与防护**：1.2.1 的 x64/arm64 产物仍被工作区继承的 Low integrity 标签污染；直接从 `release/win-ready-1.2.1*/` 双击会因无法写入 AppData/初始化 WebView2 而闪退。1.2.2-alpha 的生产 Windows 启动会在创建 WebView2 之前探测真实用户数据目录，若被低完整性阻止就弹出明确的中文原生对话框并退出，不再静默闪退；可运行产物另行解压到普通文件夹（Medium integrity）后验证。
- **画布排版与多卡讲解**：自动整理改为按推导拓扑分层（无连线用三列高度均衡瀑布流）；读取 DOM 实际高度，等待 Mermaid/KaTeX 完成渲染后重新收敛，旧草稿高度不再留下永久空洞，手调高度保留。模型每个画布 Step 可生成 **1~6 张短卡**，所有卡只 `commit_step` 一次合并为一个 Step；逐卡多次调用 `stage_point_and_say(targetCardId=…)`，鲸鱼娘随讲解焦点在卡间移动。选中卡片后可拖拽八向缩放柄更改宽高（260×140 至 1400×1400，持久化 `manualHeight`）。
- **笔记卡子项**：工具栏只保留「笔记卡」一个创建入口；摘录卡与自测题卡作为「笔记卡子项」在卡片编辑模态框中切换（`笔记卡 / 摘录子卡 / 自测子卡`），旧 `clip`/`live` 字段仅作存档兼容，不再有独立入口。
- **Mermaid 稳定性**：流程图节点标签在 Mermaid 解析前自动加引号， LaTeX 花括号、嵌套方括号、圆括号与标点在标签中按字面显示，修复常见 `got DIAMOND_START` 解析失败；模型提示词也要求用双引号标签。
- **临时提问与正式命题分流**：随堂检查/苏格拉底追问用 `ask_user` 模态框，仅当前会话互动、不写入试题集；用户明确要求出题、小测、总结测验时，所有讲解模式及其 Step 追问分支均可调用 `exam_create_paper`，试卷进入笔记本共享的「试题集」，不再由模型在正文列出几个裸题应付。
- **文本选择/复制与选区提问**：正文、公式、卡片、讲稿、题目与 Mermaid 标签可选可复制；按钮/拖动柄/装饰/Toast 等界面 chrome 不参与选择；输入框保持原生可选与原生命令。完整清单见 [DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md) §9。选区右键「问小鲸鱼」将带引文的问题发送到当前上下文：主页默认教务处、普通会话主对话、Step 讲解当前追问分支（主线自动先建分支），不再误插画布便签。
- **版本**：`1.2.2-alpha`，Android `versionCode 1002002`（高于 1.2.1 的 1002001）。按用户明确要求**不再制作 HarmonyOS HAP**；1.2.1 关于其未交付的历史调研仅留档于 HANDOVER §42.3。

## 1.2.1 维护版（2026-12-18，多平台打包）

- 功能基线：§40 数学画板 2D/3D 去重与 **3D 代数区输入**；§41 全仓库前后端共享抽象（图表 fence、文件名、试题显示、导图遍历、HTTP 重试分类、工作区路径围栏等）。
- 已产出：Windows x64/arm64 portable zip、Linux x64 DEB+RPM、Linux arm64 DEB、Android arm64 APK（versionName 1.2.1/versionCode 1002001，仍捆绑 RustPython）。哈希、校验与构建方法见 [HANDOVER.md](./HANDOVER.md) §42；产物校验清单 `release/SHA256SUMS-1.2.1.txt`。
- **HarmonyOS/OpenHarmony arm64 HAP 未交付**：官方 Tauri 无 OHOS 目标，社区 fork 尚需移植插件；尤其用户要求与 Android 一样捆绑 Python，而当前 RustPython 嵌入实现与桥接是 Android-only。没有用不含 Python 的网页壳冒充，详见 HANDOVER §42.3。

## 1.2.0 正式版重点（全面审计 / 多文件数据安全 / 性能与动效收口）

- **前后端全量只读审计后的数据安全修复**：同类型文件切换不再把旧画布实时卡片回填进新文件（Rust 回合持久化与前端 `mergeTurnCards` 双侧按 fileId 守卫，旧文件并发编辑保留到原归档）；修复新会话继承上一会话 `stageFiles`、导图/Slide 的 `pinTags` 不随文件归档、退出 Step 后最新快照未落盘、删除文件后仍可被撤销恢复、拖放禁用态退化到浏览器默认打开等数据与交互问题。AI `study_file_select` 现在先定位再取归档，未知 fileId 不会清空归档；校验目标快照 payload、补齐缺失的活动 id/name map，切换成功后清 session `viewState`、完整焦点/Step 护栏计数，并在同一工具循环内刷新模型上下文。
- **ZIP v3 标题/计数/配音覆盖多文件**：`working.json` / `steps.json` 同步导出 `stageFiles/stageFileActiveIds/stageFileActiveNames`，导入重建；`manifest.counts.steps` 与 TTS 配音收集也遍历归档文件自己的 Steps。新增同类型多文件 round-trip 断言与「AI 切档后实时卡片归旧归档」Rust 回归。
- **去重、死代码与性能**：新建页/Hub 的拖拽逻辑合并为 `useFileDropTarget`（depth 计数、Files 守卫、禁用态 `preventDefault`）；产物名统一用 `stageFileDefaultName`，`SessionArtifactsBar` 改为窄 selector + `useShallow` + `useMemo`，新建页解析一批文件批量提交状态并在解析中阻止创建；导图 d3 布局按 `[root,layoutDir]` 单独缓存，选择/搜索/口播不再重排整张图；Step 圆点用 `Map` 查询避免 O(n²)；新增文件只最终保存一次，移除 13 个无引用导出/内部 wrapper，内部 helper 取消不必要导出，保留懒加载舞台组件。
- **动效与可访问性**：`SessionView` 舞台按 session + stage + active fileId 键控重挂载（同时隔离搜索/选择等暂态 UI），用共享 `.ui-view-enter` 动效；活动文件行加 `aria-current` + primary 边条 + 图标 pop；导图属性面板随节点切换 pop，折叠 dock 加 `inert` 离开 Tab 无障碍树；候选 Step 圆点、资料解析状态与文件删除反馈统一在既有 reduced-motion 体系下。
- **讲解态与普通对话严格分离**：鲸鱼娘移动、焦点跟随、镜头跟随与讲稿（`NarrationDock` / 气泡 / 自动朗读）只在 `stepMode === true` 时生效；普通对话即使 `isRunning`、`focusBubble` 或 handover/pending 有值，也只显示右下角待命鲸鱼，不自动朗读。AI 的待作答卡片仍作为交互卡独立显示，不属于鲸鱼讲稿。
- **数学画板表达式升级（mathjs 符号运算）**：代数区除方程/函数外，支持 `v = (a, b)` / `vector(a, b)` 向量、`P = (a, b)` 点及 `a = 2` 标量参数；已有向量可组成线性组合：`i=(a,b)`、`j=(c,d)` 后输入 `l = 2i + 3j` → 自动展开为 `l=(2a+3c, 2b+3d)`，也支持 `w = 2(l - i)`、`w = k*i`（缺的 k 自动成滑条）；**mathjs AST + simplify** 负责解析展开，向量与向量直接相乘等未支持形状给中文说明。自由变量自动生成 `-5..5`、步长 0.1、初值 1 的滑动条，并随同一次撤销保存。参数化函数（`y = a*x^2+b`、`f(x)=k*sin(w*x)`）动态联动；参数化一次方程与圆使用 **mathjs `derivative` / `simplify`** 推导，分别化为动态 `y=f(x)` 与带表达式圆心/半径的圆，不自建符号运算器。向量/点分量复用 mathjs 标量白名单校验，向量通过隐藏 helper 端点绘制并在代数区隐藏内部点。
- **画板几何与快捷操作**：2D 画板强制 x/y 单位长度 1:1（自动按画布宽高比扩展较短轴、resize/zoom 保持），修复 JSXGraph 浮点误差使自适应吸附步长在 0.5/1 之间跳变的“概率性吸附”；松手时用浏览器真实 release 指针 + 抓取偏移落点并参与网格吸附，不再受 JSXGraph 拖动节流影响。选中对象可按 `Delete` / `Backspace` 删除（2D 级联依赖、3D 自动级联依赖均可撤销）；2D 当前非选择工具时右上角显示一键「选择工具」按钮，切换后自动隐藏。
- **3D 画板补齐向量与参数滑动条**：3D 工具面板新增「向量」（`vector3d`，从原点出发、x/y/z 分量支持 mathjs 表达式）与「滑动条」（`slider3d`，可命名、编辑范围/步长/当前值，画布左下角有常驻浮动滑条）。点坐标、向量分量、几何尺寸与 `z=f(x,y)` 曲面都共享参数 scope，拖动滑动条实时重算投影/渲染；3D 代数列表与对象编辑器均支持新对象，`validateMathBoard3DScene` 无错误。
- **版本定稿**：统一 `1.2.0`，Android versionCode `1002000`（高于 1.1.5-alpha 的 1001006，可与同签名旧 release 覆盖升级）；交付 Windows x64 portable zip、Android arm64 APK、Linux arm64 deb。已知边界、完整审计发现与逐项测试见 [HANDOVER.md](./HANDOVER.md) §39。

## 1.2.0 后主线重构（已纳入 1.2.1）

- **2D/3D 共享层抽离（避免重复造轮子）**：`utils/mathboard/scalarExpr.ts` 统一表达式规范化、mathjs AST 符号收集、标量校验/求值；新增 `expressionSyntax.ts`（括号/顶层逗号/标识符）与 `vectorExpressions.ts`（**任意维**向量线性组合 AST：2D 2 分量、3D 3 分量共用，不再各写一套）。`themeTokens.ts` 统一 M3 颜色读取/alpha 计算；`objectId.ts` 统一随机唯一 ID。组件层 `MathBoardFieldControls`（DraftField/ToggleChip/FieldLabel）由 2D/3D 共用；`MathBoardAlgebraInput` 是两板共用的代数输入组件；`AlgebraObjectRow` 共用行骨架/颜色/可见性/删除按钮，2D/3D 只传公式文本、图标/徽标和 test/data hooks。
- **3D 代数区现在有输入框**：`utils/mathboard3d/algebraInput.ts` 支持 `P=(a,b,2)` / `point(...)` 点、`v=(a,b,1)` / `vector(...)` 向量、`w=2u-3v` 三维向量线性组合、`a=2*b+1` 参数滑动条（更新已有滑条或新建）、`z=a*x^2+b*y` / `f(x,y)=...` 曲面。缺失标量参数自动生成 slider3d 并与主对象一起一次提交、一次撤销；点/向量同名更新，错误保留草稿并显示原因。`MathBoard3DView` 走同一 `CommitScene`，共享 `MathBoardAlgebraInput`（testids `mb3d-equation-*`），`MathBoard3DPanels` 用分组不限的 3D 代数列表并展示自动滑条。
- **审计中顺带修复**：mathjs 会把未加 scope 的 `b/m/t` 解析成 Unit，`Unit.toNumber()` 返回 0；共享 `compileScalarExpression` 现在拒绝 Unit 结果，3D 代数列表不再把参数 `b` 显示成 `0`，验证也会正确报告缺失变量。2D `normalizeMathBoardEquationInput` 与 `normalizeMathNotation` 合并，3D 编辑器表达式也获得 Unicode 上标/根号/× 规范化。
- **保留独立的部分**：2D JSXGraph 交互引擎、3D 投影/SVG 渲染器和各自的几何对象/依赖/schema 归一化仍按维度分开（数据形状、交互/依赖语义不同，强行合类型反而增加条件分支）；该轮重构未改 Rust 后端与版本号，后续统一升为 1.2.1 并重打发布包；1.2.0 历史构建见 HANDOVER §39.6，本轮 release/ 只保留 1.2.1 新产物。

## 全仓库总体抽象审计（已纳入 1.2.1）

- **图表 Markdown fence 唯一序列化**：新增 `utils/chartMarkdown.ts` 的 `serializeChartFence(spec)`，模板、图表构造器预览、Canvas 图表卡、笔记插入、Slide 图表统一走它；字节格式仍是两空格 JSON、末尾无换行。
- **文件名清理统一但有策略**：新增 `utils/fileName.ts`（`sanitizeFileBaseName` / `ensureMarkdownExtension`），收口 stage/笔记/数学画板插入/下载/笔记本导出等 7 处分散正则；各入口原有长度、fallback、替换字符、空白处理保留。试题类型标签/作答显示抽到 `examCollection.ts`；导图纯遍历抽到 `utils/mindmapTree.ts`；`socratic.ts` 两个入口共用单题归一化。
- **Rust 跨 crate 抽象**：新增只依赖 reqwest 的 `kernel-net`（共享可重试 HTTP 状态码 + 基础 reqwest transport 分类；各服务重试循环/退避/流式边界保留）；新增 `kernel-vault::paths::confine_existing_file` 统一 Vault/tools/export 的工作区路径围栏；`MindmapNode::visit_ids` 统一三处先序 ID 收集。
- **验证**：纯函数断言 69/69、fresh Vite 既有 18/18 回归、`tsc`/`pnpm build`、Rust `check --locked --tests` 0 warnings、`cargo test --workspace --locked` 163 passed/2 ignored。审计发现但不宜机械合并的重复（sticky scroll、浮层 dismiss、clipboard fallback、Radix 焦点管理、Rust prompt 文本/atomic write 等）记录在 HANDOVER §41.3。

## 1.1.5-alpha 重点（VN 式底部 footer / 鲸鱼指示焦点 / 编辑同步 Step / 删除文件 / 结构化笔记本导出 v3）

- **统一底部 VN 单框 + 固定图标操作 + 选中旧 Step 退出不吞图**：`SessionView` 的舞台下方是共享 `StageFooter`：一个 `rounded-3xl` 外框把 `StepControlBar embedded` 与 `NarrationDock` 装在同一块 tonal surface 中（中间仅一条 hairline，不再是两个独立圆框）；footer 是 normal-flow，不遮舞台。MindmapView 的展示画布和节点属性侧栏也改成与数学画板一致的 M3 卡片：外层 `gap-3 p-3 md:p-4`，画布 `rounded-3xl border outline-variant bg-surface-container-lowest shadow-sm overflow-hidden`，`MindmapInspector` 是 `md:288 / lg:356 / xl:372px` 宽的独立 `rounded-3xl bg-surface-container-low shadow-sm` 卡片，不再贴右边贴边 `border-l`（空态同外框）。  **节点属性侧栏自动隐藏 + 可收起 + 动效**：未选中节点（`selectedNode=null`）时 `MindmapInspector` 返回 null，`mm-inspector-dock` 宽度为 0、`aria-hidden=true`，原来的“未选择节点”占位卡及占位文案不再展示；选中节点时才显示。MindmapToolbar 增加 `data-testid="mm-inspector-toggle"` 图标按钮（PanelRightClose / PanelRightOpen，aria-label “收起/展开节点属性”）可手动收起/展开（仅 selectedNode 存在时显示）。dock 使用 `transition-[width,max-height,opacity,transform] duration-300 ease-out` 做宽/位移/透明度动画，收起时 canvas shell 实时占回 372px 空间，展开再让出；movile 关闭时 `max-h-0`/w-0，避免磁盘留白。 **对话抽屉按钮合并**：`ChatDrawer` 收起时不再渲染右侧中部的竖条 handle，只保留 `TopBar` 的 `data-testid="drawer-toggle"` 开关；`stepMode && activeStepIndex>0` 时顶部按钮文案跟随原右条变为 `Step N · 追问`，打开后是 `收起 Step N · 追问`，退出讲解或非 Step 恢复 `对话抽屉` / `收起对话`。外层不再有 max-w-880 的黑色底板：单框 `w-full` 占满舞台可用宽度（只留左右 px-2 / md:px-4 安全边距），旧的整宽黑色背景带与 top border 已去掉。Step 轨道里**只有左侧 `step-timeline-scroll` 的 Step 时间轴可横向滚动**（从 scrollLeft=0 开始、左对齐，所以前面的 numbered Steps 不会被 justify-center 吞掉）；右侧 `step-action-group` 用 `shrink-0` 固定在后方，下一步/暂停/备课/语音/自动播放/一键全图/完成/退出都是图标按钮（可见文字全去掉，只保留 title、aria-label 与 sr-only 文本）。讲稿仍在同一个外框的下半部分，共用一个背景、保留分页、朗读、Thinking、AskUserCard 和 InlineMath；讲解文字彻底离开鲸鱼。鲸鱼只做焦点指示：Canvas/Mindmap 的 `companionFocus` 的 whale-only 节点跟随焦点（Mindmap 左支 x-94 / 右支 x+340），Math 2D 用 engine `getObjectClientCenter`、3D 用 `[data-mb3d-object]` 包围框在 `mb-canvas-shell` 内逐帧跟随，Slide 的 Sprite 跟随 focusedBlock。`exitStepMode` 现在若用户看过较早 Step，退出前会恢复最新 `StepSnapshot` 的 cards/edges/mindmap/mathBoard 并 `syncWorkingStageIntoSession`、`activeStepIndex` 对齐最新步，不再把后半张图留在旧快照里；已加 `.tmp/exit-step-restore-115.mjs` 回归。
- **笔记本导出重设计为 v3（无兼容层）**：出口仍是 `.jingjing-notebook.zip`，但不再把整份 document 塞进根目录 `canvas.json`，而是按内容拆成 `home.json`（首页/Hub 的标题、主题、进度主题、重点课程、计划、试卷、来源）、`working.json`（活跃工作副本）、`sessions/study/<sessionId>/`（每个笔记会话的 `session.json`/`messages.json`/`steps.json` 及真实 `files/.../*.canvas`、`*.mindmap`、`*.slides`、`*.flashcards`、`*.mathboard` 文件，`files/notes/*.md`）、`sessions/concierge/<id>/`（学习管家的会话与消息）、`attachments/index.json + attachments/files/...`（来源附件原文件）、`audio/index.json + audio/files/...`（按讲稿文本匹配出的本机已缓存 TTS 配音；不另发网络请求）、以及 `manifest.json`（version=3 和索引/计数）。导入只接受 version=3 ZIP 并完整重建；旧 JSON / 旧 ZIP v2 / 浏览器预览的最小 v2 导出代码已删除，旧文件会明确报“不支持旧版本”，不会静默降级。
- **编辑节点同步 Step，点 Step 不再覆盖修改**：`mutateDocument` 的导图变更会调用 `syncMindmapEditToSteps`：修改标题/备注/掌握状态的已有节点、移动父节点、删除子树的改动同步到所有含该节点的 `StepSnapshot.mindmap`；删除节点时还清理失效的 Step focus。新增节点只进入当前 Step 快照，不会追溯污染旧 Step。Rust 的 `mindmap_upsert_node`（更新已有节点文本/备注）、`mindmap_move_node`、`mindmap_delete_node` 同步执行相同规则。`jumpToStep` 回放旧快照不再把刚编辑的导图恢复成旧数据。
- **所有会话文件都能删除**：新增 `deleteSessionFile({kind,noteId?,paperId?,fileName?})`，文件条右键统一有“删除这个文件…”。可删 canvas / mindmap / slide / flashcard / math / note / exam；运行中禁止删。删活动舞台会清空该舞台内容、其 Step 与归档、移除对应消息 `launchedStage`（避免幽灵文件），自动切到下一个文件或返回对话；删非活动文件不影响当前文件。删笔记复用 `deleteSessionNote`，删试卷移出 `examPapers`。
- **全 UI 动效层**：`src/styles/index.css` 新增 `uiViewIn` / `uiPopIn` / `uiRiseIn`；视图切换、弹层/右键菜单、文件列表 stagger、所有启用按钮与链接的悬浮/按压、输入框聚焦环统一使用同一套 160–280ms 动效；`prefers-reduced-motion: reduce` 下全部禁用。各原有 `animate-fade-in-up`、Slide、素材查看器等保留自己的动效。
- **点击空白即取消选择**：导图 `onPaneClick` 现在会清空节点选择并收起/隐藏右侧属性（无占位提示），不再永远回退到根节点；数学画板 2D 的 select 工具点击空白也会清空对象选择（3D 与 Slide/Slide block、Canvas 卡/连线原本就会清空）。快捷键在无选择时不会误删根或新增节点。
- **Step 控制栏精简**：去掉“上一步快照”（SkipBack）和“打断提问”两个按钮及其内联分支输入框；仍可点击 Step 时间轴圆点/右键菜单跳回任意已存在 Step，也可从“对话抽屉”继续追问。无其他步骤生成逻辑改动。
- **滚动条缩进容器内**：全局 8px 透明轨（4px margin）+ 带 2px 透明边的 4px 胶囊滑块，`background-clip: padding-box`、圆角 `999px`，悬停/按下提亮，去箭头、透明 corner；补上原本引用的 `.no-scrollbar`；对不支持 WebKit 伪元素的浏览器用 `scrollbar-width: thin` 回退。滚动条始终在所属滚动框的 padding box 内，不压住圆角边框。
- **本会话同类型多文件（不新建会话）+ AI 可选文件编辑**：`SessionArtifactsBar` 的 `+ 画布/+ 画板/+ 导图` 走 `createSessionFile(stage)`，永远在当前 `activeSessionId` 里新增**一份独立空白文件**，不再开启新会话也不再因为同类型已有文件而只切回旧文件。数据模型新增 `StageFileSnapshot` / `stageFiles`（同类型非当前文件归档，含各自 cards/edges/pinTags/inkStrokes 或 mindmap/mathBoard/slideDeck/flashcardDeck **以及自己的 Step 列表**）、`stageFileActiveIds`、`stageFileActiveNames`，同时存在于 `CanvasDocument`、`SessionStageData`（TS 与 Rust 镜像 + extract/apply + CanvasMutated 传播）。每种 stage 仍有一份“当前”文件留在旧 top-level 字段里兼容现有编辑器/AI 工具，其余同类型兄弟在归档中；中途切走当前文件时它带自己的 Steps 进归档。`switchSessionFile(fileId)` 负责同类型切档（归档当前 + 载入目标 + 各自 Steps 隔离，activeId/name 更新，不丢其它笔记/文件）；跨类型仍用 `switchSessionArtifact`，只动当前 stage 的 Steps 历史指针与顶部字段，不会损失同类型归档。产物条 `collectSessionArtifacts` 现在列出全部 active+归档文件并带稳定 `fileId`，行点击/右键打开走 `switchSessionFile(fileId)`，活动高亮按 id 而非只按类型；删除归档文件只删该快照，删当前文件会优先载入同类型兄弟并丢弃被删文件，不再误清其它文件。新文件自动生成不重名（如 `名称 (2).canvas`）并追加带 `launchedStage` 的欢迎消息。**AI 可选文件编辑**：Rust 同步模型字段，`turn_context` 注入“当前会话文件目录”（每条 `fileId | kind | 文件名 | 当前/归档` + 当前舞台 + 笔记 noteIds）；新增工具 `study_file_select {fileId}`（9 个 Study 模式可用，prefetch 禁止）在 Rust 中按 fileId 归档当前同类型文件并载入目标及步骤后返回 `CanvasMutated`；目标为其它类型时提示先 `open_teaching_stage` 切到该舞台再选；笔记用 `markdown_note_upsert.noteId`。文件 bar 点击也改为 id 切换；单文件旧行为测试更新为 `.tmp/multi-file-session-115.mjs`（当前会话内连建两个 canvas，id/名称/card 内容各自独立，A 的高 Step 只回 A，B 为空；点归档文件 UI 能切到 B 并保留 A 的 Step；legacy switch 回 canvas 仍保持活动 B）。Rust 新单测 `study_file_select_switches_same_type_siblings_and_keeps_archived_content` 验证 AI 选档与归档内容保留。
- **整页拖拽上传附件（新建笔记本 + 笔记本主页）**：`NewNotebookView` 和 `NotebookHubView` 根容器都绑定 `dragenter/dragover/dragleave/drop`（depth 计数、`dataTransfer.types.includes('Files')` 守卫），拖入显示带 `ui-motion-pop` 的 `FileDropOverlay` 弹窗（data-testid=file-drop-overlay，role=dialog / aria-modal=true / aria-labelledby，标题“松手导入”；新建页“松手导入新笔记本资料”、Hub“松手导入到本笔记本”）。新建笔记本页 drop 自动切到“从已有资料开始”并走 `processFileToComposerAttachment` 加入附件列表（创建时随 wizard attachments 入库）；主页 drop 走 `handleHubFilesSelected → uploadStudyFiles` 上传到本笔记本 Sources，支持多文件并阻止浏览器直接打开文件。**关键 Tauri 修复**：`src-tauri/tauri.conf.json` 主窗口设置 `dragDropEnabled:false`——Tauri 2 默认 true 会在 Windows 接管 WebView2 原生拖放，HTML5 dragover/drop 完全不触发（用户实测拖入无效）；关闭后 HTML5 File drop 才能到上述处理器。`.tmp/dragdrop-upload-115.mjs` 验证弹窗标题、新建页附件、Hub sources +1。
- **验证**：Rust `161 passed / 0 failed / 2 ignored`，`cargo check --workspace --locked --tests` 0 warning；`pnpm build` 通过；`.tmp/edit-sync-115-regression.mjs` **14/14** 通过（StageFooter 在画布下方、Step 条在讲稿上方、鲸鱼在焦点节点旁且随 jumpToStep 从 B 移到 A、鲸鱼无气泡、Step 按钮已移除、点空白取消节点选择、动效/滚动条样式、节点编辑/移动/删除同步 Step、活动/非活动文件删除）；`.tmp/math-narration-115.mjs` 通过（math 2D 底部讲稿 + 从 p-A 到 p-B 的鲸鱼锚点位移 575,102px）；`.tmp/exit-step-restore-115.mjs` 通过（从 Step 1 退出后 doc/session/DOM 都恢复 Step 2 的完整导图，不再被旧快照吞掉后半张图）；`.tmp/step-rail-115.mjs` 通过（20 步窄屏：首步从 scrollLeft=0 可见，仅 `step-timeline-scroll` 滚动，右侧图标组坐标固定且无可见文字）；`.tmp/drawer-merge-115.mjs` 通过（顶部按钮 `Step 2 · 追问` ↔ `收起 Step 2 · 追问` 切换，右侧中条不存在，退出后恢复 `对话抽屉`）；`.tmp/mindmap-inspector-dock-115.mjs` 通过（选中→显示 372px，收起动画中途 172px→最终 0 且 canvas 1024→1396px；再展开恢复；点空白后无 `mm-inspector`/未选择占位/无 toggle，重新点节点恢复）；重写后的 Rust `notebook_transfer_tests` **5/5** 通过（v3 结构 roundtrip、消息/Step/附件/配音、旧版拒绝、路径安全与失败回滚）；`.tmp/multi-file-session-115.mjs` 通过（当前会话连建两份 canvas 仍 sessionCount=1；id/名称/card 各自独立；A 的自有 Step 不串到 B；点击归档 B 能切回并保留 A 的 Step；legacy switch 回 canvas 保持活动 B）；`.tmp/dragdrop-upload-115.mjs` 通过（新建页 drop 展示附件并启用创建、Hub drop 上传 `drag-hub-source.txt` 后 sources +1 且卡片可见）；旧右键 8/8 与画布连线回归重跑通过；详见 [HANDOVER.md](./HANDOVER.md) §38。

## 1.1.4-alpha 重点（Step 单节点护栏 / 编辑已有材料 / 右键菜单补齐）

- **确实漏了导图节点的 Step 讲解，根因是 Step 机制与提示词矛盾**：真实平板导出显示 `sess-mxquqmr2` 的 7 个 Step 只把 `ch1-1、ch1-3、ch1-5、ch1-7、ch2-1、ch2-3、ch2-5` 当作焦点，`ch1-2、ch1-4、ch1-6、ch2-2、ch2-4` 五个叶节点从未成为焦点。Step 6 的 summary 写“② 矩阵乘法与 ③ 转置、对称”，`focus.targetCardId` 却只有 `ch2-3`；消息时间线显示模型一次 upsert `ch2-2` 与 `ch2-3` 后只调用一次 `stage_point_and_say`。旧提示词允许导图每步“1~2 个紧邻节点”，而 `StageSnapshot.focus` 只有一个 target，`commit_step` 也不验证新增节点是否被锚定；这就是系统性的漏讲，不是单个模型偶然。
- **修复为每步严格 1 个导图节点**：mindmap skill / 系统提示 / 工具 schema 全部改为每步只新增或展开 1 个节点，`stage_point_and_say.targetCardId` 必须是它，summary/bubble 只讲它。`mindmap_upsert_node` 在同一回合新增第二个节点时返回“单步节奏护栏”且不写入；`commit_step` 在 MindmapStep 若焦点不等于本步新增节点则返回“Step 焦点护栏”，不提交也不清计数，修正后重试才通过。`StepSnapshot` 新增可选 `mindmap` 快照，新 Step 回放/跳转时恢复当时的导图树；旧快照没有该字段时保留当前导图。MindmapStep 上下文会列出未被任何 Step 选为焦点的叶节点（有“导读”的除外）提醒补讲，不伪造旧口播。
- **现在可以编辑已有节点和 Step（界面 + AI 工具）**：导图节点右键新增“移动节点到…”父节点选择器（可搜索、排除自身子树；整棵子树移父、id/内容不变，不能移根或形成环）；`mindmap_move_node {nodeId,newParentId,index?}`、`mindmap_delete_node {nodeId}`（删除整棵子树，根不可删），按下标/顺序移动的 `move_step {stepIndex,newIndex}`、`delete_step {stepIndex}`，以及 `stage_read_steps` 只读查看当前文件 Step 摘要。Step 右键新增上移、下移、删除（有确认）并自动将 `stepIndex` 重排为连续 1..n、保持当前活动快照对齐（`reconcileStepEditView`）；所有工具只暴露在对应 Step 教学模式的工具名单内。
- **右键菜单补齐到剩余主要对象**：会话文件条（打开/复制文件名/删笔记）、Step 节点（回快照/复制/上移下移/删除）、知识小卡（朗读/复制/让 AI 讲解）、笔记大纲标题（跳转/复制/让 AI）、试题集试卷（打开/复制标题）、试卷题目与错题本题目（复制题干/答案与解析/让 AI 讲解）、学习任务（复制提示词/暂停或启用/删除）、画布连线（复制关系/高亮/删除）均按对象类型注册到统一菜单。原有卡片、导图节点、Slide 帧/块、资料来源、会话、笔记本、重点课程/进度主题、对话消息、选择文本、空白舞台与数学画板 2D 菜单保留；文本框/textarea 保留原生复制粘贴。
- **修复右键 AI 在 Step 模式绕过追问分支**：`askTutor` 在 `stepMode` 且 activeStep > 0 时改用 `sendStepFollowup`，不再直接 `sendPrompt` 污染主线。
- **验证**：Rust `cargo test --workspace --locked` **160 passed / 0 failed / 2 ignored**，`cargo check --workspace --locked --tests` 0 warning；`pnpm build` 通过；Playwright 回归覆盖 8 个新增右键目标 + 画布连线、Step 快照跳转/焦点护栏、Step AI 路由、节点移动/环拒绝、Step 上移/删除重排与旧 store 回归（详见 [HANDOVER.md](./HANDOVER.md) §37）。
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

- Windows：`pnpm tauri build --no-bundle`，把 `src-tauri/target/release/jingjing-academy.exe` 改名 `鲸鲸大学堂.exe`，连同 `WebView2Loader.dll` 与 `使用说明.txt` 打 zip。工作区的 `release/`、`target/` 继承 Low integrity，构建源目录仅用于打包；必须先解压到普通 Medium 目录（本次已验证 `D:\JingjingAcademy-1.2.2-alpha-win-x64\鲸鲸大学堂.exe`）再运行。1.2.2-alpha 已带启动保护，直接点工作区 exe 会弹中文说明而不再静默闪退；仍不要把源目录 exe 当可运行交付。
- Linux ARM64：WSL 中按 `.tmp/wsl-linux-build.sh`/`HANDOVER.md` 说明交叉构建 deb（使用 `tauri.linux-build.json` 覆盖 ASCII productName）。
- Android：临时把 `src-tauri/Cargo.toml` 根包 `crate-type` 改为 `["staticlib","cdylib","rlib"]`，`pnpm tauri android build --target aarch64 --apk --ci`，构建后还原 `["rlib"]`。正式 release 签名需在 `src-tauri/gen/android/keystore.properties`（gitignored）提供 `storeFile/storePassword/keyAlias/keyPassword`；缺少时仅回退 debug 签名用于本地调试，**不可作为正式发布包**。release 签名材料备份在 `release/android-signing/`。

## 1.2.0 交付产物（`release/`，gitignore）

- Windows x64 portable：`鲸鲸大学堂_1.2.0_x64_portable.zip`（19,706,534 B，SHA-256 `D3D89997BFBC8C7C2AEABB9BD95C029179FEA8A784085A8D7B95AB019E5D2561`）；可运行目录 `release/win-ready-1.2.0/`（exe 50,690,264 B，SHA-256 `FF665FC6D260488A08928242B123F48DD9A07343E7B11C3660027593310938AD`；WebView2Loader.dll + 使用说明.txt，目录与三个文件均设 Medium integrity）。
- Android arm64：`鲸鲸大学堂_1.2.0_arm64.apk`（84,141,162 B，SHA-256 `C829985A0FE7ADF95A45DFDE60A439F680009153A2D64E621DC84E7D3B8CC006`；versionName 1.2.0 / versionCode 1002000，release keystore 签名，SHA-256 `09:60:97:20:BE:96:FF:6A:3A:99:4D:C6:A7:E5:C3:97:8D:32:2F:3D:D2:93:A6:35:FE:ED:DD:00:C1:82:8C:75`）。已用 `adb install -r` 覆盖安装到真实平板 **OPD2404（407a2949）** 并启动成功（topResumedActivity 正常、无 FATAL）；升级保留原有 Hub 5 个学习会话/进度/模型配置。详见 [HANDOVER.md](./HANDOVER.md) §39.6。
- Linux arm64：`JingjingAcademy_1.2.0_arm64.deb`（18,307,572 B，SHA-256 `C0ABEE1770B72146A035F1EAC7C9E2DCAEC23AA8134EC912790BC0467E31E447`；Package jingjing-academy / Version 1.2.0 / arm64）。

## 1.1.4-alpha 交付产物（`release/`，gitignore）

- Windows x64 portable：`鲸鲸大学堂_1.1.4-alpha_x64_portable.zip`（19,550,225 B，SHA-256 `978848FA24CD0905863F36C55EB4FE939E56374DE0ACDE6E74819701AC7D7CBE`）；可运行目录 `release/win-ready-1.1.4-alpha/`（exe 50,362,282 B，SHA-256 `B1915E775072A14F9B6A368870394B7127D5118BFE72FD9E6194453069CCC7C3`；WebView2Loader.dll + 使用说明.txt，Medium integrity）。
- Linux ARM64：`JingjingAcademy_1.1.4-alpha_arm64.deb`（18,129,378 B，SHA-256 `EFB613F488563E2BCC0817FB1510D8F63FE27217EBEAE45C1B345DC0351D6564`）。
- Android arm64：`鲸鲸大学堂_1.1.4-alpha_arm64.apk`（83,813,730 B，SHA-256 `D00311A8015944FCBE3CF47702888C28A2DB3B0DEEE9FCCD46730D37F8E66CBF`；versionName 1.1.4-alpha / versionCode 1001005，release keystore 签名，SHA-256 `09:60:97:20:BE:96:FF:6A:3A:99:4D:C6:A7:E5:C3:97:8D:32:2F:3D:D2:93:A6:35:FE:ED:DD:00:C1:82:8C:75`）。已覆盖安装到真实平板 407a2949，未卸载/未清数据；安装后 Hub 的 5 个学习会话与原进度仍在（详见 [HANDOVER.md](./HANDOVER.md) §37.4）。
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
