import test from 'node:test';
import assert from 'node:assert/strict';
import type { SlideBlock, SlideDeck } from '../src/types/models.ts';
import { arrangeBlocks, asTextBlock, boxPresets, formatMarkdown, pasteSlideBlocks, searchSlides } from '../src/utils/slideHome.ts';

const block: SlideBlock = {
  id: 'old', x: 20, y: 50, width: 320, height: 140, revealOrder: 2, revealEffect: 'wipe',
  content: { kind: 'callout', tone: 'rose', title: '速度', body: '公式 $v=s/t$' },
};
const text = { ...block, id: 'speed', content: { kind: 'text' as const, markdown: '速度和速度' } };
const deck: SlideDeck = { id: 'd', title: '速度', theme: 'dark', frames: [
  { id: 'f', title: '速度', notes: '速度讲稿', blocks: [block, text] },
  { id: 'g', title: '表', blocks: [
    { ...block, id: 'table', content: { kind: 'table', headers: ['速度'], rows: [['速度']] } },
    { ...block, id: 'image', content: { kind: 'image', caption: '速度', src: '/速度.png' } },
  ] },
] };

test('old callouts edit as text without losing formula, tone, id, geometry or reveal', () => {
  assert.deepEqual(asTextBlock(block), { ...block, style: {tone:'rose'},
    content: {kind:'text', markdown:'### 速度\n\n公式 $v=s/t$'} });
  assert.equal(block.content.kind,'callout');
  assert.equal(asTextBlock(text),text);
  for (const key of ['border','fill','rounded'] as const) {
    assert.equal(new Set(boxPresets.map(p => p.style[key])).size,2);
  }
});

test('Markdown commands toggle, renumber and protect math and code during case conversion', () => {
  for (const action of ['bold','italic','underline','strike','mark','bullet','number'] as const) {
    const input = 'a\n\nb';
    assert.equal(formatMarkdown(formatMarkdown(input,action),action),input);
  }
  assert.equal(formatMarkdown('foo $abc$ `foo` [link](url)','upper'),'FOO $abc$ `foo` [LINK](url)');
  assert.equal(formatMarkdown('x**2 + y**2','clear'),'x**2 + y**2');
  assert.equal(formatMarkdown('- 甲\n- 乙','number'),'1. 甲\n2. 乙');
  assert.equal(formatMarkdown('**a** ~~b~~ ++c++ *d* $x**2$','clear'),'a b c d $x**2$');
});

test('find and replace is literal, scoped to slide contents and supports one occurrence', () => {
  const found = searchSlides(deck,'速度');
  assert.equal(found.matches.length,7);
  assert.equal(found.deck,deck);
  assert.deepEqual(found.matches[3],{ frame:0,block:'speed',field:'文字',start:3,value:'速度和速度' });
  const single = searchSlides(deck,'速度','$&',3).deck;
  assert.deepEqual(single.frames[0].blocks[1].content,{kind:'text',markdown:'速度和$&'});
  assert.equal(single.frames[1],deck.frames[1]);
  const all = searchSlides(deck,'速度','速率').deck;
  assert.equal(all.frames[0].notes,'速度讲稿');
  assert.deepEqual(all.frames[1].blocks[1].content,{kind:'image',caption:'速率',src:'/速度.png'});
  assert.equal(searchSlides(all,'速度').matches.length,0);
  assert.equal(searchSlides(deck,'','').deck,deck);
});

test('layer actions keep ids and positioning only changes the requested axis', () => {
  const blocks = [block,text];
  assert.deepEqual(arrangeBlocks(blocks,'old','front'),[text,block]);
  assert.deepEqual(arrangeBlocks(blocks,'speed','backward'),[text,block]);
  assert.deepEqual(arrangeBlocks(blocks,'speed','center'),[block,{...text,x:800}]);
  assert.deepEqual(arrangeBlocks(blocks,'old','bottom'),[{...block,y:892},text]);
  assert.equal(blocks[0],block);
});

test('paste remaps self triggers and falls back to click only for missing sources', () => {
  const cue = {blockId:'speed',sourceId:'speed',trigger:'object',effect:'rise',durationMs:420,delayMs:120} as const;
  const cues = [cue, {...cue,sourceId:'old'}];
  const copy = {...text,id:'new'};
  const same = pasteSlideBlocks(deck.frames[0],[copy],[text],cues,[cue]);
  assert.deepEqual(same.animations?.map(a=>a.sourceId),['speed','new','old']);
  const other = pasteSlideBlocks(deck.frames[1],[copy],[text],cues,[]);
  assert.equal(other.animations?.[0].blockId,'new');
  assert.equal(other.animations?.[1].trigger,'click');
  assert.equal(other.animations?.[1].sourceId,undefined);
  assert.equal(cues[1].sourceId,'old');
});
