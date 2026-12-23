import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { registerNoteDraft, flushNoteDraft } from '../src/utils/noteDraft.ts';

const source = (file: string) => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');

test('draft flush updates the snapshot synchronously and stops after unmount', () => {
  let markdown = 'before';
  const dispose = registerNoteDraft(() => { markdown = 'after'; });
  try {
    flushNoteDraft();
    assert.equal(markdown, 'after');
  } finally {
    dispose();
  }
  markdown = 'new session';
  flushNoteDraft();
  assert.equal(markdown, 'new session');
});

test('late cleanup from the previous note cannot unregister its replacement', () => {
  const called: string[] = [];
  const previous = registerNoteDraft(() => called.push('old'));
  const current = registerNoteDraft(() => called.push('current'));
  try {
    previous();
    flushNoteDraft();
    assert.deepEqual(called, ['current']);
  } finally {
    current();
  }
});

test('note navigation flushes before capturing the document and save acknowledgements reach the editor', () => {
  const actions = source('store/actions/sessionActions.ts');
  for (const action of ['createSessionNote', 'switchSessionFile', 'startNewSession']) {
    const opening = actions.slice(actions.indexOf(action + ':'), actions.indexOf(action + ':') + 360);
    assert.ok(opening.includes('flushNoteDraft();'), action);
    assert.doesNotMatch(opening.split('flushNoteDraft();')[0], /get\(\)\.doc|await\s/);
  }
  const update = actions.slice(actions.indexOf('updateSessionNote:'), actions.indexOf('switchSessionFile:'));
  assert.match(update, /return api\.saveDocument\(synced\)/);
  assert.match(update, /return api\.saveDocument\(prev\)/);
});

test('all project keyframes use only opacity and transform components', () => {
  const css = source('styles/index.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const frames = [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)];
  assert.equal(frames.length, (css.match(/@keyframes\b/g) ?? []).length);
  assert.ok(frames.some(([, name]) => name === 'jjSheetEnter'));
  for (const [, name, body] of frames) {
    for (const [, property] of body.matchAll(/([\w-]+)\s*:/g)) {
      assert.match(property, /^(?:opacity|transform|translate|scale|rotate)$/, name + ' animates ' + property);
    }
  }
});