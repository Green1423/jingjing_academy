import assert from 'node:assert/strict';
import test from 'node:test';
import { galleryEffect, morphPairs, sameTransition, transitionLabels, transitionOf } from '../src/utils/slideTransitions.ts';
import type { SlideAnimation, SlideFrame } from '../src/types/models.ts';
import { slideSentenceAt, slideSentences, splitNarrationSegments } from '../src/utils/narration.ts';
import {
  animationGroups, applyGalleryEffect, draggedTime, timelineSpan, cloneSlideFrame, effects, entrances, exits, frameAnimations, initiallyHidden, maskAtStep,
  recordedTimings, withSlideBlocks,
} from '../src/utils/slideAnimations.ts';

const frame: SlideFrame = {
  id: 'f', title: '速度', notes: '先看图。再计算。',
  blocks: [7, 0, 1, 7].map((revealOrder, i) => ({
    id: String(i), x: 0, y: 0, width: 300, height: 80, revealOrder, revealEffect: 'zoom',
    content: {kind: 'text', markdown: String(i)},
  })),
};

const item = (trigger: SlideAnimation['trigger'], delayMs = 0): SlideAnimation =>
  ({blockId:'0', trigger, effect:'rise', durationMs:400, delayMs});

test('page transitions retain legacy defaults and compare both effect and duration', () => {
  assert.deepEqual(transitionOf(frame), {effect:'push',durationMs:260});
  assert.equal(sameTransition(frame,{effect:'push',durationMs:260}),true);
  assert.equal(sameTransition(frame,{effect:'push',durationMs:265}),false);
  assert.equal(sameTransition(frame,{effect:'fade',durationMs:260}),false);
  assert.equal(Object.keys(transitionLabels).length,12);
  for (const effect of ['morph','reveal'] as const) {
    assert.equal(effect in transitionLabels, false);
    assert.equal(galleryEffect(effect), 'fade');
    assert.equal(transitionOf({...frame,transition:{effect,durationMs:500}}).effect, effect);
  }
  assert.equal(transitionOf({...frame,transition:{effect:'none',durationMs:0}}).durationMs,0);
});

test('morph matches exact ids before duplicate text and never reuses an outgoing block', () => {
  const [a,b,c] = frame.blocks;
  const old = {...frame,blocks:[a,{...b,content:a.content},c]};
  const next = {...frame,blocks:[{...a,id:'new'},a,{...a,id:'extra'},{...c,id:'copy'}]};
  const pairs = morphPairs(old,next);
  assert.equal(pairs.get(a.id),a);
  assert.equal(pairs.get('new')?.id,b.id);
  assert.equal(pairs.get('copy'),c);
  assert.ok(!pairs.has('extra'));
});

test('legacy reveals retain order, concurrent objects and effects until explicitly replaced', () => {
  const items = frameAnimations(frame);
  assert.deepEqual(items.map(a => [a.blockId, a.trigger, a.effect]),
    [['2','click','zoom'],['0','click','zoom'],['3','with','zoom']]);
  assert.deepEqual([...maskAtStep(animationGroups(items), 1)], ['0','3']);
  assert.deepEqual(frameAnimations({...frame, animations:[]}), []);
  assert.deepEqual(frame.blocks.map(b => b.revealOrder), [7,0,1,7]);
});

test('delays chain from the preceding start or finish, independent triggers restart the clock', () => {
  const groups = animationGroups([item('load',100),item('with',60),item('after',40),item('click',5),item('after',20)]);
  assert.deepEqual(groups.map(g => g.cues.map(c => c.start)), [[100,160,600],[5,425]]);
  assert.deepEqual(groups.map(g => g.end), [1000,825]);
  assert.equal(animationGroups([item('after')])[0].trigger, 'load');
});

test('a first emphasis or exit is visible, a later entrance restores visibility', () => {
  const cues = [{...item('click'),effect:'pulse' as const}, {...item('click'),effect:'sink' as const},item('click')];
  assert.equal(initiallyHidden(cues).size, 0);
  assert.ok(maskAtStep(animationGroups(cues), 2).has('0'));
  assert.equal(maskAtStep(animationGroups(cues), 3).size, 0);
});

test('all thirteen entrance and exit pairs preserve click visibility and reverse playback', () => {
  assert.equal(entrances.length, 13);
  assert.equal(exits.length, 13);
  assert.deepEqual(entrances.map(k => effects[k][2]), exits.map(k => effects[k][2]));
  for (const [i, effect] of entrances.entries()) {
    const groups = animationGroups([{...item('click'), effect}, {...item('click'), effect:exits[i]}]);
    assert.ok(maskAtStep(groups, 0).has('0'), effect);
    assert.ok(!maskAtStep(groups, 1).has('0'), effect);
    assert.ok(maskAtStep(groups, 2).has('0'), exits[i]);
  }
});

test('one entrance and exit per object, independent replacement, timing, removal and multiselect', () => {
  const target = new Set(['0']);
  const first = {...item('sentence', 200), sentence: 2};
  const other = {...item('object'), blockId:'1', sourceId:'0'};
  const src = [first, other];
  const out = applyGalleryEffect(src, target, 'wheelOut');
  assert.equal(out.index, 2);
  const next = applyGalleryEffect(out.animations, target, 'shapeIn');
  assert.deepEqual(next.animations[0], {...first, effect:'shapeIn'});
  assert.equal(next.animations[1], other);
  assert.equal(next.animations[2], out.animations[2]);
  assert.deepEqual(applyGalleryEffect(next.animations,target,'none','退出').animations, next.animations.slice(0,2));
  assert.deepEqual(applyGalleryEffect(next.animations,target,'none','进入').animations, next.animations.slice(1));
  assert.deepEqual(applyGalleryEffect(next.animations,target,'none').animations, [other]);
  const multi = applyGalleryEffect(next.animations, new Set(['1','0']), 'bounceOut');
  assert.deepEqual(multi.animations.map(a=>a.effect), ['shapeIn','rise','bounceOut','bounceOut']);
  assert.equal(multi.index, 2);
  const exitFirst = applyGalleryEffect([], target, 'sink');
  assert.deepEqual(applyGalleryEffect(exitFirst.animations,target,'fade').animations.map(a=>a.effect), ['fade','sink']);
  assert.equal(src[0].effect, 'rise');
});

test('legacy duplicates are projected once per direction without discarding extra tracks or mutating input', () => {
  const animations = (['fade','pulse','rise','move','pulse','sink','arc','flyOut'] as const)
    .map(effect => ({...item('click'),effect}));
  const projected = frameAnimations({...frame,animations});
  assert.deepEqual(projected.map(a => a.effect), ['fade','pulse','move','pulse','sink','arc']);
  assert.equal(animations.length, 8);
  assert.equal(frameAnimations({...frame,animations:projected}),projected);
});

test('timeline scale, linked offsets, independent clocks and snapped drag constraints', () => {
  const groups = animationGroups([item('click', 200),item('after', 300),item('with', 100),item('load', 50)]);
  assert.equal(timelineSpan(groups), 2000);
  assert.deepEqual(groups.flatMap(g=>g.cues.map(c=>[c.index,c.start])), [[0,200],[1,900],[2,1000],[3,50]]);
  assert.equal(draggedTime(125, 21, 200, 2000), 325);
  assert.equal(draggedTime(50, -20, 200, 2000), 0);
  assert.equal(draggedTime(100, 50, 0, 2000), 100);
  assert.equal(draggedTime(2147483640, 20, 200, 2000), 2147483647);
});

test('copy and delete handle both ends of an object trigger and keep notes and transitions', () => {
  const src: SlideFrame = {...frame, transition:{effect:'push',durationMs:450},
    animations:[{...item('object'),sourceId:'1'}, {...item('click'),blockId:'1'}]};
  const copy = cloneSlideFrame(src);
  assert.deepEqual(copy.transition, src.transition);
  assert.equal(copy.notes, src.notes);
  assert.notEqual(copy.blocks[0].id, '0');
  assert.equal(copy.animations![0].sourceId, copy.blocks[1].id);
  assert.equal(copy.animations![0].blockId, copy.blocks[0].id);
  const next = withSlideBlocks(src, src.blocks.filter(b => b.id !== '1'));
  assert.deepEqual(next.animations!.map(a => a.trigger), ['click']);
  assert.equal(src.animations![0].sourceId, '1');
});

test('slide script preserves math, decimals, quoted endings and repeated sentences across speech pages', () => {
  const notes = '看 $x!+3.14$，它是 3.14 吗？“再看！”\n再算。再算。';
  const sentences = slideSentences(notes);
  assert.deepEqual(sentences, ['看 $x!+3.14$，它是 3.14 吗？','“再看！”','再算。','再算。']);
  assert.equal(slideSentenceAt(sentences, sentences, 3), 4);
  assert.equal(slideSentenceAt(sentences, ['并非本页讲稿'], 0), 0);
  const long = '很长'.repeat(42) + '。下一句。';
  const pages = splitNarrationSegments(long, 32, true);
  assert.deepEqual(pages.map((_, i) => slideSentenceAt(slideSentences(long), pages, i)), [1,1,1,2]);
  assert.deepEqual(splitNarrationSegments('第一句。第二句。',96), ['第一句。第二句。']);
});

test('rehearsal timestamps change only recorded clicks and keep authored delay', () => {
  const src = [item('click',10),item('after'),item('sentence'),item('click')];
  const saved = recordedTimings(src, [900]);
  assert.deepEqual(saved.map(a => a.trigger), ['load','after','sentence','click']);
  assert.equal(saved[0].delayMs, 910);
  assert.equal(src[0].delayMs, 10);
});
