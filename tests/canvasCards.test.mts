import assert from 'node:assert/strict';
import test from 'node:test';
import { canvasFileKey, createCanvasCard, noteCardContent } from '../src/utils/canvasCards.ts';

test('toolbar and quick notes share content while keeping their dimensions and placement', () => {
  const quick = createCanvasCard(3, 'card', { ...noteCardContent(3), width: 380, height: 200 });
  const toolbar = createCanvasCard(3, 'card', { ...noteCardContent(3), width: 390, height: 210 });
  assert.equal(quick.title, '新笔记卡 #4');
  assert.equal(quick.markdown, toolbar.markdown);
  assert.deepEqual([quick.x,quick.y,toolbar.x,toolbar.y], [580,380,580,380]);
  assert.deepEqual([quick.width,quick.height,toolbar.width,toolbar.height],[380,200,390,210]);
  assert.notEqual(quick.id,toolbar.id);
  assert.equal(toolbar.revealed,true);
  assert.equal(quick.lockedPreview,false);
});

test('canvas image target follows notebook, session and file, but survives normal edits', () => {
  const session = { id:'s',activeStage:'canvas',stageData:{stageFileActiveIds:{canvas:'a'}} };
  const doc = { id:'n',activeSessionId:'s',sessions:[session] };
  const key = canvasFileKey(doc);
  assert.equal(canvasFileKey({...doc,revision:44,stageFileActiveIds:{canvas:'a'}}),key);
  for (const change of [{id:'other'}, {activeSessionId:'b'}, {stageFileActiveIds:{canvas:'b'}},
    {sessions:[{...session,activeStage:'slide'}]}]) {
    assert.notEqual(canvasFileKey({...doc,...change}),key);
  }
});

test('image, diagram, anchored chart and pin cards keep distinct geometry and ownership', () => {
  const input = { ...noteCardContent(0), width: 520, height: 380 };
  const flow = createCanvasCard(3,'flowchart',input);
  const image = createCanvasCard(3,'img',{ ...input,kind:'image',sourceAnchor:'画布插图' });
  const chart = createCanvasCard(3,'chart',input,{ x:24,y:72 });
  const pin = createCanvasCard(3,'card-pin',{ ...input,digestion:'ai-draft' },{x:-40,y:0});
  assert.deepEqual([flow.x,flow.y,image.x,image.y],[720,540,580,410]);
  assert.deepEqual([chart.x,chart.y,pin.x,pin.y],[24,72,-40,0]);
  assert.equal(image.sourceAnchor,'画布插图');
  assert.equal(pin.digestion,'ai-draft');
  assert.equal(chart.digestion,'internalized');
  assert.match(flow.id,/^flowchart-/);
});
