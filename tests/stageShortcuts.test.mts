import assert from 'node:assert/strict';
import test from 'node:test';
import { handleDocumentHistoryShortcut, shouldIgnoreStageShortcut } from '../src/utils/stageShortcuts.ts';
import { appendMindmapChild, detachMindmapChild, updateMindmapNode } from '../src/utils/mindmapTree.ts';

test('document shortcuts consume exactly one supported operation, including Cmd and Shift+Z', () => {
  const calls = [];
  const undo = () => calls.push('undo');
  const redo = () => calls.push('redo');
  for (const [key, options, expected] of [
    ['Z', { ctrlKey: true }, 'undo'],
    ['z', { metaKey: true }, 'undo'],
    ['Y', { metaKey: true }, 'redo'],
    ['z', { ctrlKey: true, shiftKey: true }, 'redo'],
    ['y', { ctrlKey: true }, 'redo'],
    ['z', { ctrlKey: true, altKey: true }, null],
    ['z', {}, null],
    ['d', { ctrlKey: true }, null],
  ]) {
    calls.length = 0;
    const e = { key, ...options, preventDefault: () => calls.push('prevent') };
    assert.equal(handleDocumentHistoryShortcut(e, undo, redo), !!expected);
    assert.deepEqual(calls, expected ? ['prevent', expected] : []);
  }
});

test('stage shortcuts leave composition, editable targets and claimed events alone', () => {
  for (const attrs of [
    { isComposing: true }, { keyCode: 229 }, { defaultPrevented: true },
    { target: { isContentEditable: true } },
    ...['SELECT', 'INPUT', 'TEXTAREA'].map(tagName => ({ target: { tagName } })),
  ]) assert.equal(shouldIgnoreStageShortcut({ key: 'z', ctrlKey: true, ...attrs }), true);
  const button = { closest: selector => selector.includes('button') ? {} : null };
  for (const key of ['Tab', 'Enter', ' ']) {
    assert.equal(shouldIgnoreStageShortcut({ key, target: button }), true);
    assert.equal(shouldIgnoreStageShortcut({ key }), false);
  }
  assert.equal(shouldIgnoreStageShortcut({ key: 'z', ctrlKey: true, target: button }), false);
  assert.equal(shouldIgnoreStageShortcut({ key: 'm', target: button }), false);
});

function node(id, children = []) {
  return { id, children, collapsed: true };
}

test('mindmap edit preserves siblings by reference, including when the target is missing', () => {
  const root = node('r', [node('a', [node('b'), node('c')]), node('d')]);
  const next = updateMindmapNode(root, 'c', n => ({ ...n, text: 'edited' }));
  assert.equal(next.children[0].children[1].text, 'edited');
  assert.equal(root.children[0].children[1].text, undefined);
  assert.equal(next.children[0].children[0], root.children[0].children[0]);
  assert.equal(next.children[1], root.children[1]);
  assert.equal(updateMindmapNode(root, 'missing', () => assert.fail()), root);
  assert.equal(updateMindmapNode(root, 'b', n => n), root);
});

test('add and move expand only the destination and do not change the original tree', () => {
  const child = node('x', [node('y')]);
  const root = node('root', [node('a', [child]), node('b'), node('c')]);
  const detached = detachMindmapChild(root, 'x');
  const result = appendMindmapChild(detached, 'b', child);
  assert.equal(result.children[0].children.length, 0);
  assert.equal(result.children[1].children[0], child);
  assert.equal(result.children[1].collapsed, false);
  assert.equal(root.children[1].collapsed, true);
  assert.equal(root.children[0].children[0], child);
  assert.equal(result.children[2], root.children[2]);
  assert.equal(detachMindmapChild(root, 'missing'), root);
  assert.equal(detachMindmapChild(root, 'root'), root);
  assert.equal(appendMindmapChild(root, 'missing', node('n')), root);
});
