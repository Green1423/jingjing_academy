import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { formatFileSize } from '../src/utils/format.ts';
import { attachmentKind, duplicateAttachmentNotice } from '../src/utils/attachmentPolicy.ts';

const read = (file: string) => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
const file = (name: string, size = 2, lastModified = 1, type = '') =>
  ({ name, size, lastModified, type } as File);

test('generic file pickers accept all extensions, empty files and files above the former 64 MiB cap', () => {
  const large = 64 * 1024 * 1024 + 1;
  for (const name of ['a.xlsx', 'a.odt', 'a.pdf']) assert.equal(attachmentKind(file(name, large)), 'document');
  for (const name of ['a.tsx', 'a.yaml', 'a.md', 'a.rs']) assert.equal(attachmentKind(file(name, large)), 'text');
  assert.equal(attachmentKind(file(''), true), 'image');
  assert.equal(attachmentKind(file('a.png', 0)), 'file');
  assert.equal(attachmentKind(file('a.bin', large)), 'file');
  assert.equal(attachmentKind(file('unknown', large, 1, 'application/octet-stream')), 'file');
  assert.equal(attachmentKind(file('song.mp3', large, 1, 'audio/mpeg')), 'file');
  assert.equal(attachmentKind(file('data', 5, 1, 'application/json; charset=utf-8')), 'text');
  assert.equal(attachmentKind(file('binary', 5, 1, 'application/json-binary')), 'file');
  for (const path of ['components/UnifiedComposer.tsx', 'components/hub/HubFileInput.tsx',
    'components/CreateResourceModal.tsx', 'api/kernel.ts']) {
    assert.doesNotMatch(read(path), /ATTACHMENT_ACCEPT|input\.accept\s*=|MAX_ATTACHMENTS|\.slice\(0, 4\)/);
  }
});

test('zero-byte files are distinct from references without a known size', () => {
  assert.equal(formatFileSize(0), '0 B');
  assert.equal(formatFileSize(undefined), '');
  assert.equal(formatFileSize(null), '');
});

test('matching file metadata is advisory and does not discard files', () => {
  const files = Array.from({ length: 16 }, (_, i) => file(i + '.bin'));
  assert.equal(duplicateAttachmentNotice(files, []), '');
  assert.match(duplicateAttachmentNotice(files, [file('0.bin')]), /1 个/);
  assert.match(duplicateAttachmentNotice([...files, file('1.bin')], [file('0.bin')]), /2 个/);
  assert.equal(files.length, 16);
});

test('a zero-byte upload is a real attachment in both chat paths and the notebook wizard', () => {
  for (const action of ['sendPromptAction', 'conciergeActions', 'notebookActions']) {
    const code = read('store/actions/' + action + '.ts');
    assert.doesNotMatch(code, /!att\.base64Data|Boolean\(att\.base64Data\)/);
    assert.match(code, /saveLocalAttachments\(/);
  }
  const upload = read('utils/attachments.ts');
  assert.match(upload, /file\.size === 0\) return Promise\.resolve\(''\)/);
  assert.match(upload, /att\.base64Data != null/);
  assert.match(upload, /saveLocalAttachment\(notebookId, att\)/);
  assert.doesNotMatch(read('components/NewNotebookView.tsx'), /MAX_ATTACHMENT|64 MiB/);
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
