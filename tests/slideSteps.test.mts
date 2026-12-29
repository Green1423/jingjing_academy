import assert from 'node:assert/strict';
import test from 'node:test';
import type { CanvasDocument, SlideFrame, StepSnapshot } from '../src/types/models.ts';
import { reorderSlides, slideStepIds, syncSlideEdits } from '../src/utils/slideSteps.ts';
import { buildSlidePrepPrompt, slideReadiness } from '../src/utils/slideReadiness.ts';
import { isGraphStepStage, supportsStepMode } from '../src/utils/stepFlow.ts';
import { buildLessonCompletionSyncSummary } from '../src/utils/lessonCompletionSync.ts';
import { resolveSessionViewState } from '../src/store/sessionViewState.ts';
import fs from 'node:fs';

const frame = (id: string): SlideFrame => ({
  id, title: id,
  animations: [{ blockId: 'b-' + id, trigger: 'sentence', sentence: 2, effect: 'rise', delayMs: 0, durationMs: 100 }],
  blocks: [{ id: 'b-' + id, x: 0, y: 0, width: 100, height: 100, revealOrder: 0, content: { kind: 'text', markdown: id } }],
});
const step = (id: string, index: number): StepSnapshot => ({
  stepIndex: index + 1, summary: id, canvasRev: index, cards: [], edges: [],
  focus: { targetCardId: 'b-' + id, pose: 'explaining', bubble: id + '。第二句。', handover: false },
  createdAt: String(index),
});
const fixture = (taught = ['a','b','c']) => ({
  activeSessionId:'main', stageFileActiveIds: { slide: 'current' },
  slideDeck: { id:'deck', title:'标题', frames:['a','b','c','d'].map(frame) },
  steps:taught.map(step), branches:[], sessions:[], stepHistories:{ other:[step('z',0)] },
} as unknown as CanvasDocument);

test('Slide needs the entire ordered lesson, current scripts and only a final tail', () => {
  const doc = fixture(['a','b','c','d']);
  doc.steps[3].isFinal = true;
  assert.equal(slideReadiness(doc).ready, true);
  for (const change of [
    (d: CanvasDocument) => d.steps.pop(),
    (d: CanvasDocument) => { d.steps[1].slideFrameId = 'a'; },
    (d: CanvasDocument) => { d.steps[0].stepIndex = 2; },
    (d: CanvasDocument) => { d.steps[1].isFinal = true; },
    (d: CanvasDocument) => { d.steps[3].isFinal = false; },
    (d: CanvasDocument) => { d.steps[2].focus.bubble = ''; },
    (d: CanvasDocument) => { d.steps[0].focus.narrationBeats = [{pose:'explaining',bubble:'旧讲稿'}]; },
    (d: CanvasDocument) => { d.steps[3].focus.bubble = 'TODO'; },
    (d: CanvasDocument) => { d.slideDeck.frames[3].blocks = []; },
  ]) {
    const edited = structuredClone(doc);
    change(edited);
    assert.equal(slideReadiness(edited).ready, false, String(change));
  }
  doc.slideDeck.frames[0].notes = '与 Step 内容不同的旧备注';
  doc.slideDeck.frames[1].notes = 'TODO';
  assert.equal(slideReadiness(doc).ready, true);
  assert.doesNotMatch(buildSlidePrepPrompt(fixture()), /\bnotes\b|缺少讲稿|审阅/);
  assert.match(buildSlidePrepPrompt(fixture()), /slide_prepare_steps/);
  doc.slideDeck.frames = [];
  assert.match(buildSlidePrepPrompt(doc), /slide_create_deck/);
});

test('opening a Slide session never jumps to the last pre-generated Step or opens partial work', () => {
  const doc = fixture(['a','b','c','d']);
  doc.steps[3].isFinal = true;
  const reopen = (running = false) => resolveSessionViewState({activeStage:'slide'}, doc, {isRunning:running});
  assert.equal(reopen(true).stepMode, false);
  assert.equal(reopen().activeStepIndex, 1);
  assert.equal(reopen().lessonCompleted, false);
  const viewState = {...reopen(), activeStepIndex:2};
  assert.equal(resolveSessionViewState({activeStage:'slide',viewState}, doc, {}).focusBubble,doc.steps[1].focus.bubble);
  viewState.stepMode = false;
  assert.equal(resolveSessionViewState({activeStage:'slide',viewState}, doc, {}).stepMode,false);
  doc.steps.pop();
  assert.equal(reopen().stepMode,false);
  const fork = {...viewState,stepMode:true,branchParentSessionId:'parent',branchParentStepIndex:3,activeStepIndex:3};
  assert.equal(resolveSessionViewState({activeStage:'slide',viewState:fork},doc,{}).stepMode,true);
});

test('only graph stages allow incremental Steps, only Slide adds whole-deck playback', () => {
  const doc = fixture();
  for (const activeStage of ['note','exam','flashcard','none'] as const) {
    assert.equal(supportsStepMode(activeStage), false);
    assert.equal(resolveSessionViewState({activeStage},doc,{}).stepMode,false);
  }
  for (const stage of ['mindmap','canvas','math'] as const) {
    assert.equal(supportsStepMode(stage), true);
    assert.equal(isGraphStepStage(stage), true);
    assert.equal(resolveSessionViewState({activeStage:stage},doc,{}).activeStepIndex,3);
  }
  assert.equal(supportsStepMode('slide'), true);
  assert.equal(isGraphStepStage('slide'), false);
});

test('distant taught pages exchange snapshots, final status stays at the tail, unrelated files stay intact', () => {
  const doc = fixture();
  doc.steps[2].isFinal = true;
  doc.steps[2].nextSuggestions = ['拓展'];
  doc.steps[1].slideFrameId = 'b';
  doc.steps[1].focus.targetCardId = 'deleted';
  const before = structuredClone(doc);
  const result = syncSlideEdits(doc, reorderSlides(doc, 0, 2));
  assert.deepEqual(result.slideDeck.frames.map(f => f.id), ['c','b','a','d']);
  assert.deepEqual(slideStepIds(result.slideDeck.frames, result.steps), ['c','b','a']);
  assert.deepEqual(result.steps.map(s => s.summary), ['c','b','a']);
  assert.deepEqual(result.steps.map(s => s.stepIndex), [1,2,3]);
  assert.deepEqual(result.steps.map(s => Boolean(s.isFinal)), [false,false,true]);
  assert.deepEqual(result.steps[2].nextSuggestions,['拓展']);
  assert.equal(result.steps[2].focus,doc.steps[0].focus);
  assert.equal(result.slideDeck.frames[2],doc.slideDeck.frames[0]);
  assert.equal(result.stepHistories,doc.stepHistories);
  assert.deepEqual(doc,before);
  for (const dst of [-1,0,4]) assert.equal(reorderSlides(doc,0,dst),doc);
});

test('draft insertion requires full publication before narration can resume', () => {
  const doc = fixture();
  const result = syncSlideEdits(doc, reorderSlides(doc, 3, 1));
  assert.deepEqual(result.slideDeck.frames.map(f => f.id), ['a','d','b','c']);
  assert.deepEqual(result.steps.map(s => s.summary), ['a','b','c']);
  assert.equal(slideReadiness(result).status,'needs-steps');
  const full = {...result,steps:result.slideDeck.frames.map((f,i)=>({
    ...step(f.id,i),slideFrameId:f.id,isFinal:i===3,
  }))};
  assert.equal(slideReadiness(full).ready,true);
  assert.deepEqual(slideStepIds(full.slideDeck.frames,full.steps),['a','d','b','c']);
  const empty = fixture([]);
  assert.deepEqual(reorderSlides(empty,0,3).slideDeck.frames.map(f=>f.id),['b','c','d','a']);
});

test('legacy focusses resolve only a unique page and do not consume unrelated Steps', () => {
  const doc = fixture();
  const frames = doc.slideDeck.frames;
  frames[1].blocks[0].id = 'b-a';
  doc.steps[1].focus.narrationBeats = [{targetCardId:'b-c',pose:'explaining',bubble:'讲稿'}];
  doc.steps[2].focus.narrationBeats = [{targetCardId:'d',pose:'explaining',bubble:'跨页'}];
  assert.deepEqual(slideStepIds(frames,doc.steps),[undefined,'c',undefined]);
  const result = syncSlideEdits(doc,reorderSlides(doc,0,1));
  assert.equal(result.steps[0],doc.steps[0]);
  assert.equal(result.steps[2],doc.steps[2]);
});

test('legacy speaker notes never rewrite Step speech or its cache and deleted focus blocks retain the page anchor', () => {
  const doc=fixture();
  doc.steps[0].focus.ttsBubble='old';
  const edit = (f: SlideFrame) => syncSlideEdits(doc,{...doc,slideDeck:{...doc.slideDeck,frames:[f,...doc.slideDeck.frames.slice(1)]}});
  const result=edit({...doc.slideDeck.frames[0],notes:'修改后的讲稿。接着看第二句。'});
  assert.equal(result.steps,doc.steps);
  assert.equal(result.steps[0].focus.ttsBubble,'old');
  assert.equal(result.steps[0].focus.bubble,'a。第二句。');
  assert.equal(result.steps[1],doc.steps[1]);
  assert.equal(edit({...doc.slideDeck.frames[0],blocks:[]}).steps[0].focus.targetCardId,'a');
  assert.equal(edit({...doc.slideDeck.frames[0],animations:[]}).steps,doc.steps);
});

test('follow-up ownership moves with the Slide Step in this file only', () => {
  const doc=fixture();
  doc.sessions = ['current','other'].map(slide => ({
    id:slide,stageData:{stageFileActiveIds:{slide}},
    viewState:{branchParentSessionId:'main',branchParentStepIndex:1,branchOriginStage:'slide'},
  })) as CanvasDocument['sessions'];
  const next=syncSlideEdits(doc,reorderSlides(doc,0,2));
  assert.deepEqual(next.sessions?.map(s=>s.viewState?.branchParentStepIndex),[3,1]);
});

test('Slide whole-deck publication triggers Hub overview sync without marking Slide 1 completed', () => {
  assert.equal(
    buildLessonCompletionSyncSummary({ completed: false, slideDeckPublished: false }),
    null,
  );

  const slideSummary = buildLessonCompletionSyncSummary({
    completed: false,
    slideDeckPublished: true,
    sessionTitle: '第3章：基本控制结构',
    activeStage: 'slide',
    deckTitle: '分支与循环控制',
    slidePageCount: 4,
    steps: [
      { summary: 'if/else 分支' },
      { summary: 'switch 穿透' },
      { summary: 'for/while 循环' },
      { summary: '边界条件与总结' },
    ],
  });
  assert.ok(slideSummary);
  assert.match(slideSummary, /舞台：slide/);
  assert.match(slideSummary, /分支与循环控制/);
  assert.match(slideSummary, /共 4 页/);
  assert.match(slideSummary, /if\/else 分支、switch 穿透/);

  const graphSummary = buildLessonCompletionSyncSummary({
    completed: true,
    slideDeckPublished: false,
    sessionTitle: '极限与连续',
    activeStage: 'canvas',
    steps: [{ summary: '总结 ε-δ 语言' }],
  });
  assert.ok(graphSummary);
  assert.match(graphSummary, /舞台：canvas/);
  assert.match(graphSummary, /总结 ε-δ 语言/);

  const action = fs.readFileSync(
    new URL('../src/store/actions/sendPromptAction.ts', import.meta.url),
    'utf8',
  );
  assert.match(action, /const slideDeckPublished = Boolean\(\s*firstSlide && stage && !isMainlineWithBranches/);
  assert.match(action, /buildLessonCompletionSyncSummary\(\{[\s\S]*?slideDeckPublished,/);
});
