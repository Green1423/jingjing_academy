import test from 'node:test';
import assert from 'node:assert/strict';
import type { SlideBlock, SlideFrame } from '../src/types/models.ts';
import { clearRunOverrides, formatAt, paragraphRange, patchRuns, rebaseRuns, selectInRect, withSlideText } from '../src/utils/slideText.ts';
import { formatMarkdown, pasteSlideBlocks } from '../src/utils/slideHome.ts';

const text: SlideBlock = { id: 'a', x: 10, y: 10, width: 80, height: 30, revealOrder: 0,
  content: { kind: 'text', markdown: 'Hello $x^2$' } };
const frame: SlideFrame = { id:'f', title:'p', blocks:[text, { ...text, id:'b', x:100 }] };

test('dragging in any direction selects intersections in stacking order and excludes touching edges', () => {
  assert.deepEqual(selectInRect(frame.blocks, 0,0,100,40),['a']);
  assert.deepEqual(selectInRect(frame.blocks, 101,11,0,0),['a','b']);
  assert.deepEqual(selectInRect(frame.blocks, 90,15,99,37),[]);
});

test('copying a selection remaps object triggers between its children, including forward references', () => {
  const copies = frame.blocks.map(b => ({...b,id:b.id+'2'}));
  const cue = {blockId:'a', sourceId:'b', trigger:'object', effect:'fade', delayMs:0, durationMs:300} as const;
  const next = pasteSlideBlocks(frame,copies,frame.blocks,[cue],[cue]);
  assert.deepEqual(next.animations,[cue,{ ...cue, blockId:'a2', sourceId:'b2' }]);
  assert.equal(next.blocks.length,4);
});

test('overlapping ranges merge compatible styles without affecting the surrounding text', () => {
  const first = patchRuns([], {start:0,end:5}, {bold:true,font:'kai'});
  const second = patchRuns(first,{start:1,end:3},{ink:'cobalt',size:36});
  assert.equal(second.length,3);
  assert.deepEqual(formatAt(second,2),{bold:true,font:'kai',ink:'cobalt',size:36});
  assert.deepEqual(formatAt(second,4),{bold:true,font:'kai'});
  assert.deepEqual(formatAt(second,5),{});
  assert.deepEqual(patchRuns(second,{start:1,end:3},{ink:undefined,size:undefined}),first);
  assert.deepEqual(patchRuns(second,{start:0,end:5},null),[]);
  const aligned = patchRuns(second,{start:0,end:5},{align:'center'});
  assert.deepEqual(patchRuns(aligned,{start:0,end:5},null),[{start:0,end:5,align:'center'}]);
  assert.deepEqual(clearRunOverrides({...text,style:{runs:second}},['size','ink'])?.runs,first);
});

test('source edits move local styles with UTF-16 text and remove orphaned ranges', () => {
  const runs = [{start:0,end:5,highlight:'rose' as const}];
  const moved = withSlideText({...text, style:{runs}},'😀 Hello $x^2$');
  assert.deepEqual(moved.style?.runs,[{...runs[0],start:3,end:8}]);
  assert.deepEqual(withSlideText(moved, '😀  $x^2$').style?.runs,[]);
  assert.deepEqual(runs[0],{start:0,end:5,highlight:'rose'});
});

test('paragraph selection expands to line boundaries and retains separate highlights through numbering', () => {
  const base = 'ABC\nDEF\nGHI';
  assert.deepEqual(paragraphRange(base,{start:1,end:4}),{start:0,end:3});
  assert.deepEqual(paragraphRange(base,{start:1,end:6}),{start:0,end:7});
  const runs = [{start:0,end:2,bold:true},{start:5,end:7,italic:true}];
  const numbered = formatMarkdown(base,'number');
  const next = rebaseRuns(runs,base,numbered);
  assert.deepEqual(next.map(r=>numbered.slice(r.start,r.end)),['AB','EF']);
  assert.deepEqual(rebaseRuns(next,numbered,base),runs);
  assert.equal(formatMarkdown('[ink=rose]ab[/ink] $x$','upper'),'[ink=rose]AB[/ink] $x$');
});
