import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('read-script UI exposes guarded regeneration and store gates AI by formula', () => {
  const dock = fs.readFileSync(
    new URL('../src/components/NarrationDock.tsx', import.meta.url),
    'utf8',
  );
  const actions = fs.readFileSync(
    new URL('../src/store/actions/speechActions.ts', import.meta.url),
    'utf8',
  );
  assert.match(dock, /hasFormula && !isThinking[\s\S]{0,500}data-testid="narration-regenerate"/);
  assert.match(dock, /prepareNarrationBeats\(beats, \{ regenerate: true \}\)/);
  assert.match(dock, /重新生成口语读稿/);
  // Plain pages return a local deterministic read script before any cache or
  // network conversion call; regeneration bypasses both ready-state and cache.
  const plainGuard = actions.indexOf('if (!containsMathFormula(page.text))');
  const converter = actions.indexOf('await convertReadScriptWithRetry(');
  assert.ok(plainGuard > 0 && converter > plainGuard);
  assert.match(actions, /!regenerate &&\s+existing\?\.ready/);
  assert.match(actions, /readScriptSignature\(cfg, 'model'\)/);
  assert.match(actions, /正在自动重试/);
  assert.match(actions, /未回退原文朗读/);
  assert.doesNotMatch(actions, /mode: 'fallback'/);
  assert.match(actions, /readScriptInflight\.get\(key\) === request\) readScriptCache\.set/);
  assert.match(actions, /const ownerNotebookId = get\(\)\.doc\.id;/);
  assert.match(actions, /api\.synthesizeSpeech\(\s*segments\[index\],\s*get\(\)\.speechConfig\.ttsVoice,\s*ownerNotebookId,?\s*\)/);
  const api = fs.readFileSync(new URL('../src/api/kernel.ts', import.meta.url), 'utf8');
  assert.match(api, /notebookId: notebookId \?\? null/);
  // Disabling automatic voice is also an explicit stop-current-speech action.
  assert.match(actions, /get\(\)\.speechConfig\.autoReadStepBubble &&\s+patch\.autoReadStepBubble === false/);
  assert.match(actions, /get\(\)\.stopSpeaking\(\);/);
});
