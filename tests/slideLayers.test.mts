import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareSlideMove } from '../src/utils/slideAlignment.ts';
import { arrangeLayers, dropLayers, layerSelection, layoutSlide, toggleLayerSelection, visiblePage } from '../src/utils/slideLayers.ts';
import { animationGroups, projectedGroups, recordedTimings } from '../src/utils/slideAnimations.ts';
import { pasteSlideBlocks } from '../src/utils/slideHome.ts';
import type { SlideAnimation, SlideBlock, SlideFrame } from '../src/types/models.ts';

const block = (id: string, x: number): SlideBlock => ({
  id, x, y: 30, width: 100, height: 80, content:{ kind:'text',markdown:id }, revealOrder:0,
});
const blocks = [block('a', 50), block('b', 280), block('c', 516), block('d', 940)];
const frame: SlideFrame = { id:'one', title:'One', blocks };
const ab = new Set(['a','b']);

test('snap to page or neighbour edges from the group bounds, ignoring its members and invisible targets', () => {
  const move = prepareSlideMove(blocks, ab, 0.5, true);
  assert.deepEqual(move(142, 4, 140, 0), {dx:136,dy:0,lines:{x:516,y:30}});
  assert.equal(move(149, 0, 150, 0).dx, 150);
  assert.equal(move(746, 0, 750, 0).dx, 745);
  assert.equal(move(-500, 2000, -500, 2000).dx, -50);
  assert.equal(move(-500, 2000, -500, 2000).dy, 970);
  assert.equal(prepareSlideMove(blocks, ab, 1, true)(142,0,140,0).dx,140);
  assert.equal(prepareSlideMove(blocks, ab, .5, false)(142,0,140,0).lines.x, undefined);
  assert.equal(prepareSlideMove(blocks.map(b => ({...b,hidden:b.id==='c'})), ab, .5, true)(142,0,140,0).dx,140);
});

test('moving a multi-selection keeps stack order even against an outer boundary', () => {
  const ids = (bs: SlideBlock[]) => bs.map(b => b.id).join('');
  assert.equal(ids(arrangeLayers(blocks,ab,'forward')), 'cabd');
  assert.equal(ids(arrangeLayers(blocks,ab,'backward')), 'abcd');
  assert.equal(ids(arrangeLayers(blocks,ab,'front')), 'cdab');
  assert.equal(ids(arrangeLayers(blocks,new Set(['a','c','d']),'forward')), 'bacd');
  assert.equal(ids(blocks),'abcd');
});

test('group toggle and layer drag keep selections intact in both directions', () => {
  const layers = blocks.map(b => ab.has(b.id) ? {...b, groupId:'g'} : b);
  assert.deepEqual(toggleLayerSelection(layers,new Set(['a','b','c']), layers[1]),['c']);
  const front = dropLayers(layers,new Set(), 'b','d');
  assert.deepEqual(front.map(b=>b.id),['c','d','a','b']);
  assert.deepEqual(dropLayers(front,ab,'a','c'),layers);
  assert.equal(dropLayers(layers,ab,'a','b'),layers);
  assert.deepEqual(dropLayers(blocks,new Set(['a','c']),'a','d').map(b=>b.id),['b','d','a','c']);
});

test('group picks expand safely, clipboard clones do not rejoin the source, protected layers keep geometry', () => {
  const layers = blocks.map(b => ({...b,groupId:'g',locked:b.id==='c',hidden:b.id==='d'}));
  assert.deepEqual(layerSelection(layers,['b','c','d']), ['a','b']);
  assert.deepEqual(layoutSlide(layers,'columns'),layers);
  const pasted = pasteSlideBlocks({...frame,blocks:layers},layers.slice(0,2).map(b=>({...b,id:'copy'+b.id})),layers.slice(0,2),[],[]);
  const copy = pasted.blocks.at(-1)!;
  assert.notEqual(copy.groupId, 'g');
  assert.equal(copy.groupId, pasted.blocks.at(-2)?.groupId);
  assert.deepEqual(layerSelection(pasted.blocks,['a']), ['b','a']);
});

test('a hidden slide stays addressable but show navigation skips it in either direction', () => {
  const pages = [frame, {...frame,id:'two',hidden:true}, {...frame,id:'three'}];
  assert.equal(visiblePage(pages,1,1),2);
  assert.equal(visiblePage(pages,1,-1),0);
  assert.equal(visiblePage(pages.map(p=>({...p,hidden:true})),0,1),-1);
  assert.equal(pages[1].id,'two');
});

test('hiding an animated layer skips empty clicks and releases object triggers without rewriting cues', () => {
  const items: SlideAnimation[] = [
    { blockId:'a',trigger:'click',effect:'fade',delayMs:0,durationMs:500 },
    { blockId:'b',trigger:'object',sourceId:'a',effect:'rise',delayMs:200,durationMs:100 },
  ];
  const groups = animationGroups(items,frame);
  const shown = projectedGroups(groups,{...frame,blocks:blocks.map(b=>({...b,hidden:b.id==='a'}))});
  assert.equal(shown.length,1);
  assert.equal(shown[0].trigger,'click');
  assert.equal(shown[0].cues[0].index,1);
  assert.deepEqual(recordedTimings(items,[1000],shown).map(i=>i.delayMs),[0,1200]);
  assert.equal(recordedTimings(items,[1000],shown)[1].sourceId, undefined);
  const linked = [items[0],{ ...items[1], trigger:'after' as const, sourceId:undefined }];
  const filtered = projectedGroups(animationGroups(linked,frame),{...frame,blocks:blocks.map(b=>({...b,hidden:b.id==='a'}))});
  assert.equal(recordedTimings(linked,[1000],filtered)[1].delayMs,1700);
  assert.equal(groups[1].trigger,'object');
  assert.equal(projectedGroups(groups,frame),groups);
});
