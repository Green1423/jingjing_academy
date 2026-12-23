import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { normalizeScalarNotation } from '../src/utils/mathboard/scalarExpr.ts';

const read = (relative: string) => fs.readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');

test('audit round 28: worklet stop drains in-flight samples and flushes its partial batch before closing', () => {
  const audio = read('src/utils/audio.ts');
  const worklet = read('public/audio-capture-worklet.js');
  assert.match(worklet, /this\.port\.onmessage = \(event\) => \{/);
  assert.match(worklet, /if \(event\.data !== 'flush'\) return;/);
  assert.match(worklet, /this\.flushPartial\(\);\r?\n\s+this\.port\.postMessage\('flushed'\);/);
  assert.match(worklet, /const tail = this\.buffer\.slice\(0, this\.offset\);/);
  assert.match(audio, /if \(workletNode && !cleaned\) \{/);
  assert.match(audio, /port\.onmessage = \(ev: MessageEvent\) => \{/);
  assert.match(audio, /if \(ev\.data instanceof Float32Array\) acceptSamples\(ev\.data\);\r?\n\s+else if \(ev\.data === 'flushed'\) finish\(\);/);
  assert.match(audio, /try \{ port\.postMessage\('flush'\); \} catch \{ finish\(\); \}/);
  assert.match(audio, /window\.setTimeout\(finish, 120\)/);
  assert.match(audio, /cleanup\(\);\r?\n\s+return encodeRecorded\(srcRate\);/);
});

test('audit round 27: append-only markdown streaming preserves hydrated DOM and counts existing quota', () => {
  const markdown = read('src/components/MathMarkdown.tsx');
  const diagram = read('src/utils/diagram/hydration.ts');
  const mathboard = read('src/utils/mathboardEmbed.ts');
  const blockComponent = markdown.slice(
    markdown.indexOf('const MathMarkdownComponent'),
    markdown.indexOf('MathMarkdownComponent.displayName'),
  );
  assert.doesNotMatch(blockComponent, /dangerouslySetInnerHTML/);
  assert.match(markdown, /const appliedHtmlRef = useRef<string \| null>\(null\);/);
  assert.match(markdown, /if \(previous !== null && html\.startsWith\(previous\)\) \{/);
  assert.match(markdown, /container\.insertAdjacentHTML\('beforeend', html\.slice\(previous\.length\)\);/);
  assert.match(markdown, /morphHtmlIntoElement\(container, html\);/);
  assert.match(markdown, /appliedHtmlRef\.current = html;/);
  assert.match(diagram, /\[data-jj-diagram\]\[data-jj-state="ready"\], \[data-jj-diagram\]\[data-jj-state="rendering"\]/);
  assert.match(mathboard, /\[data-jj-mathboard\]\[data-jj-state="ready"\], \[data-jj-mathboard\]\[data-jj-state="rendering"\]/);
});

test('audit round 25: camera-only 3D frames reuse expression/grid resolution for the same objects array', () => {
  const render = read('src/utils/mathboard3d/render.ts');
  const canvas = read('src/components/mathboard3d/MathBoard3DCanvas.tsx');
  assert.match(render, /resolved\?: MathBoard3DResolvedScene;/);
  assert.match(render, /export function resolveMathBoard3DScene\(scene: MathBoard3DScene, draft = false\)/);
  assert.match(render, /const resolved = options\.resolved \?\? resolveScene\(scene, draft\);/);
  assert.match(canvas, /const geometryCacheRef = useRef\(new WeakMap<object, \{/);
  assert.match(canvas, /if \(cached && cached\.draft === draft\) return cached\.resolved;/);
  assert.match(canvas, /const resolved = resolveMathBoard3DScene\(renderScene, draft\);/);
  assert.match(canvas, /resolved: resolvedGeometry,/);
  assert.match(canvas, /\[renderScene, size\.width, size\.height, theme, selectedId, showSelection, draft, resolvedGeometry\]/);
});

test('audit round 26: sorted 3D primitives keep pre-sort identity keys for React DOM reuse', () => {
  const render = read('src/utils/mathboard3d/render.ts');
  const canvas = read('src/components/mathboard3d/MathBoard3DCanvas.tsx');
  assert.match(render, /keys: string\[\];/);
  assert.match(render, /const order = ctx\.primitives\.map\(\(_, index\) => index\);/);
  assert.match(render, /order\.sort\(\(a, b\) => \{\s+const pa = ctx\.primitives\[a\];\s+const pb = ctx\.primitives\[b\];\s+return pa\.layer - pb\.layer \|\| pb\.depth - pa\.depth \|\| a - b;\s+\}\);/);
  assert.match(render, /keys\[slot\] = `\$\{sourceIndex\}:\$\{primitive\.type\}`;/);
  assert.match(render, /const primitives = new Array\(order\.length\);\s+const keys = new Array\(order\.length\);/);
  assert.doesNotMatch(render, /\.map\(\(p, index\) => \(\{ p, index, key:/);
  assert.match(render, /return \{ width, height, primitives, keys, issues, extent \};/);
  assert.match(canvas, /<PrimitiveNode key=\{render\.keys\[index\] \?\? index\} primitive=\{primitive\} \/>/);
});

test('audit round 23: WAV capture prefers an AudioWorklet and keeps an explicit legacy fallback with cleanup', () => {
  const audio = read('src/utils/audio.ts');
  assert.match(audio, /if \(audioCtx\.audioWorklet && typeof AudioWorkletNode !== 'undefined'\)/);
  const worklet = read('public/audio-capture-worklet.js');
  assert.match(worklet, /registerProcessor\('jingjing-pcm-capture', JingjingPcmCapture\)/);
  assert.match(audio, /await audioCtx\.audioWorklet\.addModule\(workletModuleUrl\)/);
  assert.match(audio, /new URL\('\/audio-capture-worklet\.js', document\.baseURI\)\.href/);
  assert.doesNotMatch(audio, /URL\.createObjectURL\(new Blob\(\[workletSource\]/);
  assert.match(audio, /new AudioWorkletNode\(audioCtx, 'jingjing-pcm-capture'/);
  assert.match(audio, /if \(!workletNode\) processor = audioCtx\.createScriptProcessor\(4096, 1, 1\)/);
  assert.match(audio, /workletNode\.port\.onmessage = \(ev: MessageEvent\)/);
  assert.match(audio, /workletNode\.port\.onmessage = null;\r?\n\s+try \{ workletNode\.disconnect\(\); \}/);
  assert.match(audio, /processor\.onaudioprocess = null;\r?\n\s+try \{ processor\.disconnect\(\); \}/);
  assert.match(audio, /engine: workletNode \? 'AudioWorklet' : 'ScriptProcessor'/);
});

test('audit round 22: compact cached base64 is decoded without replacing the whole clip string', () => {
  const audio = read('src/utils/audio.ts');
  assert.match(audio, /const compact = \/\\s\/\.test\(base64\) \? base64\.replace\(\/\\s\+\/g, ''\) : base64;/);
  assert.match(audio, /const binary = atob\(compact\);/);
});

test('audit round 21: repeated wheel events wait for the animation frame instead of synchronously rendering', () => {
  const canvas = read('src/components/mathboard3d/MathBoard3DCanvas.tsx');
  const start = canvas.indexOf('const onWheel = (event: WheelEvent) => {');
  const end = canvas.indexOf('if (wheelTimerRef.current !== null)', start);
  const handler = canvas.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(handler, /pendingWheelViewRef\.current = \{ \.\.\.prevPending, zoom \};/);
  assert.match(handler, /pendingWheelViewRef\.current = \{ \.\.\.prevPending, yaw: orbited\.yaw, pitch: orbited\.pitch \};/);
  assert.doesNotMatch(handler, /applyOverride\(nextView\)/);
  assert.match(handler, /if \(rafRef\.current === null\) \{\r?\n\s+rafRef\.current = requestAnimationFrame/);
  assert.match(handler, /applyOverride\(\{/);
});

test('audit round 20: playback blobs reuse the dedicated decoded byte view without an extra copy', () => {
  const audio = read('src/utils/audio.ts');
  assert.match(audio, /const bytes = base64ToBytes\(base64\);/);
  assert.match(audio, /new Blob\(\[bytes\], \{ type: mimeType \|\| 'audio\/mpeg' \}\)/);
  assert.doesNotMatch(audio, /bytes\.buffer\.slice\(/);
});

test('audit round 19: sidebars and collapse regions do not animate layout properties or filter', () => {
  const css = read('src/styles/index.css');
  assert.doesNotMatch(css, /transition:\s*grid-template-rows/);
  assert.doesNotMatch(css, /transition:\s*\r?\n?\s*width\s/);
  assert.doesNotMatch(css, /border-(?:left|right)-width var\(--motion-jj-base\)/);
  assert.doesNotMatch(css, /filter 180ms/);
  assert.match(read('src/components/RetryBanner.tsx'), /data-panel="top"/);
  assert.match(css, /\[data-panel\], \.jj-scrim \{\s*transition-property: transform, opacity;/);
  assert.match(css, /\[data-panel\]\[data-state='closed'\][^{]*\{[^}]*pointer-events: none;[^}]*transition-duration: var\(--motion-jj-fast\);/);
  assert.doesNotMatch(css, /\.jj-math-sidebar\s*\{[^}]*transition:/);
});

test('audit round 18: 3D wheel paints transient picked view per frame but persists only when quiet', () => {
  const canvas = read('src/components/mathboard3d/MathBoard3DCanvas.tsx');
  const rafStart = canvas.indexOf('rafRef.current = requestAnimationFrame(() => {');
  const raf = canvas.slice(rafStart, canvas.indexOf('if (wheelTimerRef.current !== null)', rafStart));
  assert.match(raf, /applyOverride\(\{/);
  assert.doesNotMatch(raf, /commitScene\(/);
  assert.match(canvas, /const pending = pendingWheelViewRef\.current;\r?\n\s+pendingWheelViewRef\.current = null;\r?\n\s+if \(!gestureRef\.current && !pinchRef\.current && pending\) \{\r?\n\s+const viewNow = overrideRef\.current \?\? sceneRef\.current\.view;\r?\n\s+const committed: MathBoard3DView = \{[\s\S]*?\};\r?\n\s+commitScene\(/);
  assert.match(canvas, /\}, 260\);/);
});

test('audit round 17: next-step prefetch waits for quiet revision and releases cancelled reservation', () => {
  const controller = read('src/components/StepAutoController.tsx');
  assert.match(controller, /let fired = false;\r?\n\s+const timer = window\.setTimeout\(\(\) => \{\r?\n\s+fired = true;/);
  assert.match(controller, /\}, retries \? 0 : 450\);\r?\n\s+return \(\) => \{\r?\n\s+window\.clearTimeout\(timer\);/);
  assert.match(controller, /if \(!fired && prefetchKeyRef\.current === key\) prefetchKeyRef\.current = '';/);
  assert.match(controller, /if \(prefetchKeyRef\.current === key\) prefetchKeyRef\.current = '';\r?\n\s+console\.warn\('\[prefetch\] failed to arm next step'/);
});

test('audit round 16: switching mathboard tools updates interaction flags in place without rebuilding geometry', () => {
  const engine = read('src/utils/mathboard/engine.ts');
  assert.match(engine, /this\.tool = tool;\r?\n\s+this\.opts\.tool = tool;\r?\n\s+this\.applyToolMode\(\);/);
  assert.match(engine, /private applyToolMode\(\): void \{/);
  assert.match(engine, /board\.setAttribute\?\.\(\{\r?\n\s+pan: \{\r?\n\s+enabled: this\.interactive,\r?\n\s+needShift: false,\r?\n\s+needTwoFingers: this\.tool !== 'select',/);
  assert.match(engine, /attrs\.fixed = !\(selecting && isFreeDraggablePoint\(obj, sliderNames\)\)/);
  assert.match(engine, /el\.setAttribute\?\.\(attrs\)/);
  assert.match(engine, /try \{ board\.update\?\.\(\); \} catch/);
});

test('audit round 15: repeatedly typed mathjs identifiers are bounded by the scalar cache capacity', () => {
  const source = read('src/utils/mathboard/scalarExpr.ts');
  assert.match(
    source,
    /if \(mathjsIdentifierCache\.size >= MAX_CACHE_ENTRIES\) \{\r?\n\s+mathjsIdentifierCache\.clear\(\);\r?\n\s+\}\r?\n\s+mathjsIdentifierCache\.set\(name, builtin\);/,
  );
  assert.equal((source.match(/set\(name, builtin\)/g) ?? []).length, 1);
  const stepActions = read('src/store/actions/stepActions.ts');
  assert.match(
    stepActions,
    /if \(get\(\)\.autoAdvanceNarrationPage === autoAdvanceNarrationPage\) return;\r?\n\s+set\(\{ autoAdvanceNarrationPage \}\);/,
  );
});

test('audit round 14: note preview uses deferred draft and pasted images are compressed first', () => {
  const note = read('src/components/NoteEditorView.tsx');
  assert.match(note, /useDeferredValue\(draft\)/);
  assert.match(note, /extractMarkdownOutline\(deferredDraft\)/);
  assert.match(note, /<MarkdownNotePreview content=\{deferredDraft\} \/>/);
  assert.match(note, /const insertImageFile = async \(file: File \| undefined\)/);
  assert.match(note, /await compressImageFile\(file, file\.name \|\| 'note-image\.jpg', 1440, 0\.86\)/);
  assert.doesNotMatch(note, /reader\.readAsDataURL\(file\)/);
});

test('audit round 13: closed math-image picker stops normalizing all boards and fence scene is memoized', () => {
  const canvas = read('src/components/CanvasWorkspace.tsx');
  assert.match(canvas, /const sessionMathImages = useMemo\(/);
  assert.match(canvas, /mathImageModalOpen\r?\n\s+\? collectSessionMathImages\(doc, doc\.activeSessionId\)\r?\n\s+: \[\]/);
  assert.match(canvas, /images=\{sessionMathImages\}/);
  assert.doesNotMatch(canvas, /images=\{collectSessionMathImages\(doc, doc\.activeSessionId\)\}/);
  const fence = read('src/components/MathBoardFence.tsx');
  assert.match(fence, /const scene3d = useMemo\(/);
  assert.match(fence, /\[is3D, spec\.scene3d\]/);
});

test('audit round 12: instant microphone stop is rejected with a user-visible error instead of empty WAV', () => {
  const audio = read('src/utils/audio.ts');
  assert.match(audio, /MIN_RECORDING_SAMPLES = 1600/);
  assert.match(audio, /const minSamples = Math\.max\(MIN_RECORDING_SAMPLES, Math\.round\(srcRate \* 0\.1\)\);/);
  assert.match(audio, /if \(totalLen < minSamples\)/);
  assert.match(audio, /录音时间太短/);
  const composer = read('src/components/UnifiedComposer.tsx');
  assert.match(composer, /catch \(e\) \{\r?\n\s+showToast\(`语音识别未完成：\$\{String\(e\)\}`\);/);
});

test('audit round 10: background stop and concierge terminal cleanup are scoped to the foreground owner', () => {
  const step = read('src/store/actions/stepActions.ts');
  assert.match(step, /const stopsCurrentAuto = !explicitTurnKey \|\| explicitTurnKey === foregroundTurnKeyOf\(state\)/);
  assert.match(step, /const isStoppingSession = !targetKey \|\| targetKey === foregroundKey &&/);
  assert.match(step, /const isStoppingConcierge = !targetKey \|\| targetKey === foregroundKey &&/);
  const concierge = read('src/store/actions/conciergeActions.ts');
  assert.match(concierge, /target\.skills && target\.skills\.length > 0\) \{\r?\n\s+const previousSelectiveSkills/);
  assert.match(concierge, /finally \{\r?\n[\s\S]{0,360}if \(stillTemporary\) \{\r?\n\s+await get\(\)\.updateConfigPartial\(\{ selectiveSkills: previousSelectiveSkills \}\);/);
  assert.doesNotMatch(concierge, /set\(\{ pendingApproval: null, pendingQuestion: null, socraticModalOpen: false \}\);/);
});

test('audit round 9: both send paths reserve runningTurns before awaiting attachment uploads', () => {
  const send = read('src/store/actions/sendPromptAction.ts');
  assert.match(send, /const uploadReserved = !retryState[\s\S]{0,180}safeAttachments\.some/);
  assert.match(send, /if \(uploadReserved\) \{[\s\S]{0,350}runningTurns: \{ \.\.\.s\.runningTurns, \[turnKey\]: true \}/);
  assert.match(send, /附件上传失败，未发送本轮/);
  const concierge = read('src/store/actions/conciergeActions.ts');
  assert.match(concierge, /const cTurnKey = conciergeTurnKey\(originNotebookId, targetCid\);[\s\S]{0,360}uploadReserved/);
  assert.match(concierge, /附件上传失败，未发送本轮/);
});

test('audit beta2: √2.5 normalizes as one decimal radicand, not sqrt(2).5', () => {
  assert.equal(normalizeScalarNotation('√2.5'), 'sqrt(2.5)');
  assert.equal(normalizeScalarNotation('√(x + 1)'), 'sqrt(x + 1)');
  assert.equal(normalizeScalarNotation('√x'), 'sqrt(x)');
});

test('audit round 8: failed turns preserve partial prose, clear gates, cancel rAF, and ask_user expires', () => {
  const send = read('src/store/actions/sendPromptAction.ts');
  assert.match(send, /const deltas = createConciergeDeltaBatcher\(/);
  assert.match(send, /deltas\.flush\(\);\r?\n\s+finalizeThinkingIfNeeded\(\)/);
  assert.match(send, /case 'error':\s*finishFailedTurn\(ev\.message\)/);
  assert.match(send, /catch \(err\) \{\s*if \(ownsStream\(\)\) finishFailedTurn\(String\(err\)\)/);
  assert.match(send, /const finishFailedTurn[\s\S]*?if \(turnFailed\) return;[\s\S]*?finalizeAssistantPendingTools\(msgs, assistantId\)[\s\S]*?failAssistantMessage\(msgs, assistantId, message\)[\s\S]*?pendingApproval: null,\s*pendingQuestion: null,[\s\S]*?clearPersistedTurnGates\(false\)/);
  assert.match(send, /nextSuggestions: viewing\r?\n\s+\? s\.lessonNextSuggestions\r?\n\s+: \(s\.doc\.sessions/);
  const acts = read('src/store/actions/documentActions.ts');
  assert.match(acts, /isTerminalApprovalError\(e\) && get\(\)\.pendingQuestion\?\.requestId === req\.requestId/);
  assert.match(acts, /提问请求已超时或失效，窗口已自动收起/);
});

test('audit beta2: pure 3D fence accepts omitted 2D viewport while 2D still validates it', () => {
  const source = read('src/utils/mathboardEmbed.ts');
  assert.match(source, /record\.mode === '3d' && \(viewport === undefined \|\| viewport === null\)/);
  assert.match(source, /if \(!viewportOptional\)[\s\S]{0,500}viewport\.xMin/);
});

test('audit beta2: 3D tick marks emit projected screen polylines directly (no double projection)', () => {
  const source = read('src/utils/mathboard3d/render.ts');
  assert.match(source, /ctx\.primitives\.push\(\{[\s\S]{0,120}type: 'polyline',[\s\S]{0,180}p\.x \+ nx \* 3\.2, p\.y \+ ny \* 3\.2/);
  assert.doesNotMatch(source, /pushPolyline\(ctx, \[\s*v3\(p\.x \+ nx/);
});

test('audit beta2: 3D reserved/duplicate slider names are rejected or uniquified', () => {
  assert.match(read('src/utils/mathboard/spec.ts'), /'x', 'y', 'z', 'e', 'pi'/);
  const scene = read('src/utils/mathboard3d/scene.ts');
  assert.match(scene, /MATHBOARD_RESERVED_IDS\.has\(rawName\)/);
  assert.match(scene, /usedSliderNames\.has\(name\)/);
  assert.match(scene, /!usedNames\.has\(candidate\) && !MATHBOARD_RESERVED_IDS\.has\(candidate\)/);
});

test('audit beta2: SVG checks namespaced localName and scopes ids/url references per instance', () => {
  const svg = read('src/utils/svgSanitize.ts');
  assert.match(svg, /attr\.localName\.toLowerCase\(\)/);
  assert.match(svg, /function scopeSvgIds/);
  assert.match(svg, /scopeSvgIds\(root\)/);
  assert.match(svg, /jj-svg-\$\{\+\+svgScopeCounter\}-/);
});

test('audit beta2: pure prose narration skips converter; formula failures retry without fallback; Web speech has watchdog', () => {
  const speech = read('src/store/actions/speechActions.ts');
  assert.match(speech, /if \(!containsMathFormula\(page\.text\)\) \{[\s\S]*?mode: 'direct'/);
  assert.match(speech, /await convertReadScriptWithRetry\(/);
  assert.match(speech, /未回退原文朗读/);
  assert.match(speech, /speechSynthesis\.cancel\(\)/);
  assert.match(speech, /const watchdogMs =/);
  assert.match(speech, /const interrupt = \(\) => finish\(false, true\);[\s\S]*?window\.setTimeout\(interrupt, watchdogMs\);[\s\S]*?finishSystemSpeech = interrupt;/);
});

test('audit round 3: both LLM SSE readers reject premature EOF and non-2xx bodies are capped', () => {
  const openai = read('src-tauri/crates/kernel-llm/src/openai.rs');
  const anthropic = read('src-tauri/crates/kernel-llm/src/anthropic.rs');
  assert.match(openai, /classify_openai_http_failure/);
  assert.match(openai, /ContextWindowExceeded/);
  assert.match(openai, /OpenAI-compatible SSE 在收到 finish_reason\/\[DONE\] 前提前结束/);
  assert.doesNotMatch(openai, /resp\.text\(\)\.await/);
  assert.match(anthropic, /let mut finished = false/);
  assert.match(anthropic, /if !finished \{/);
  assert.match(anthropic, /Anthropic SSE 在收到 message_stop 前提前结束/);
  assert.doesNotMatch(anthropic, /resp\.text\(\)\.await/);
  const body = read('src-tauri/crates/kernel-llm/src/http_body.rs');
  assert.match(body, /MAX_ERROR_BODY_BYTES: usize = 64 \* 1024/);
  assert.match(body, /if bytes\.len\(\) >= max/);
});

test('audit round 5: mathjs numeric dependency graph is split from the main bundle', () => {
  const vite = read('vite.config.ts');
  assert.match(vite, /manualChunks\(id\)/);
  assert.match(vite, /mathjs\|typed-function\|fraction\\\.js\|complex\\\.js\|decimal\\\.js\|seedrandom\|tiny-emitter/);
  assert.match(vite, /return 'vendor-mathjs'/);
  assert.match(vite, /\/node_modules\//);
});

test('audit round 6: arbitrary binaries stay out of model text and composer unmount releases microphone', () => {
  const attachments = read('src/utils/attachmentPolicy.ts');
  const processor = read('src/utils/attachments.ts');
  assert.match(processor, /attachmentKind\(file, forceImage\)/);
  assert.match(processor, /kind === 'text'[\s\S]{0,240}\.text\(\)/);
  assert.match(attachments, /isLikelyTextAttachment\(file.name, file.type\) \? 'text' : 'file'/);
  assert.match(attachments, /TEXT_EXT_RE = new RegExp.*textExtensions/);
  assert.match(attachments, /'rs', 'java'/);
  assert.match(attachments, /TEXT_MIME_RE.*text\\\//);
  const composer = read('src/components/UnifiedComposer.tsx');
  assert.match(composer, /mountedRef\.current = false;[\s\S]{0,350}handle\.stop\(\)/);
  assert.match(composer, /const handle = await startWavRecording\(\);[\s\S]{0,180}if \(!mountedRef\.current\)/);
  const viewer = read('src/components/MaterialViewerModal.tsx');
  assert.match(viewer, /pendingAnnotationSaveRef = useRef/);
  assert.match(viewer, /flushPendingAnnotationSave\(\);\n    if \(!viewingMaterialId\)/);
  assert.match(viewer, /useEffect\(\(\) => \(\) => flushPendingAnnotationSave\(\), \[flushPendingAnnotationSave\]\)/);
});

test('audit round 7: normalization is pure, repairs preserve history and new IDs avoid same-ms collisions', () => {
  const helpers = read('src/store/documentHelpers.ts');
  assert.match(helpers, /normalizeDoc\(input: CanvasDocument\): CanvasDocument \{[\s\S]{0,220}structuredClone\(input\)/);
  assert.match(helpers, /case 'canvas_insert_math_image':/);
  assert.match(helpers, /case 'slide_set_frame_notes':/);
  assert.match(helpers, /case 'markdown_note_upsert':\r?\n\s+return 'note'/);
  const actions = read('src/store/actions/documentActions.ts');
  assert.match(actions, /if \(options\?\.preserveHistory\) \{\r?\n\s+set\(\{ doc: bumped \}\);/);
  const schedules = read('src/store/actions/scheduleActions.ts');
  assert.match(schedules, /id: `sched-\$\{Date\.now\(\)\.toString\(36\)\}-\$\{Math\.random\(\)\.toString\(36\)\.slice\(2, 8\)\}`/);
  assert.match(schedules, /\{ preserveHistory: true \}/);
  const math = read('src/store/actions/mathboardActions.ts');
  assert.match(math, /id = `sess-math-\$\{Date\.now\(\)\.toString\(36\)\}-\$\{Math\.random\(\)/);
});
