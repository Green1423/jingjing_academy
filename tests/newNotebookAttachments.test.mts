import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  ATTACHMENT_ACCEPT, MAX_ATTACHMENT_MIB, MAX_ATTACHMENTS, selectAttachments, validateAttachment,
} from '../src/utils/attachmentPolicy.ts';

const read = (file: string) => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
const file = (name: string, size = 2, lastModified = 1, type = '') =>
  ({ name, size, lastModified, type } as File);

test('all pickers share file validation including unnamed camera images, documents and binary rejections', () => {
  const limit = MAX_ATTACHMENT_MIB * 1024 * 1024;
  for (const name of ['a.xlsx', 'a.tsx', 'a.yaml', 'a.md', 'a.odt', 'a.pdf', 'a.rs']) {
    assert.ok(ATTACHMENT_ACCEPT.split(',').includes(name.slice(1)));
    assert.doesNotThrow(() => validateAttachment(file(name, limit)));
  }
  assert.doesNotThrow(() => validateAttachment(file(''), true));
  assert.throws(() => validateAttachment(file('a.pdf', limit + 1)), /不能超过/);
  assert.throws(() => validateAttachment(file('a.png', 0), true), /文件为空/);
  assert.throws(() => validateAttachment(file('a.bin')), /暂不支持/);
  for (const path of ['components/UnifiedComposer.tsx', 'components/hub/HubFileInput.tsx',
    'components/CreateResourceModal.tsx', 'api/kernel.ts']) assert.ok(read(path).includes('ATTACHMENT_ACCEPT'));
});

test('duplicate files do not consume slots, pending files and existing references count toward the same limit', () => {
  const a = file('a.md'), b = file('a.md', 2, 2);
  const input = [a, b, file('a.md', 2, 2), file('c.txt'), file('d.txt')];
  const { accepted, notice } = selectAttachments(input, [a], MAX_ATTACHMENTS - 3);
  assert.deepEqual(accepted, [b, input[3]]);
  assert.match(notice, /2 个重复文件/);
  assert.match(notice, /1 个未添加/);
  assert.equal(selectAttachments(Array.from({ length: 9 }, (_, i) => file(i + '.md'))).accepted.length, 8);
  assert.deepEqual(selectAttachments([a]).accepted, [a]);
});

test('wizard has one submit route and uses the same draft and cards as the composer', () => {
  const view = read('components/NewNotebookView.tsx');
  const composer = read('components/UnifiedComposer.tsx');
  assert.doesNotMatch(view, /type="file"|pickedAttachments|renderFooterAction|jj-new-nb-footer/);
  assert.match(view, /<ComposerWithDraft [^>]*draft=\{draft\}/);
  for (const source of [view, composer]) assert.match(source, /<AttachmentList draft=\{draft\}/);
  assert.match(composer, /if \(!creating\) draft.clear\(\)/);
  assert.match(view, /submitLock.current \|\| !canCreate/);
  assert.match(view, /clearMaterials\(\) \{[^]*?draft.clear\(\)[^]*?setSources\(\[\]\)/);
});
