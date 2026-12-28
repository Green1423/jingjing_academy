import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { streamFileChunks, FILE_STREAM_CHUNK_BYTES } from '../src/utils/fileChunks.ts';
import { attachmentKind, ATTACHMENT_PREVIEW_MAX_BYTES } from '../src/utils/attachmentPolicy.ts';

const read = (relative: string) => readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');
const file = (name: string, size: number, type = '') => ({ name, size, lastModified: 1, type } as File);

test('file streaming reads sequential bounded chunks and waits for each receiver', async () => {
  const size = 2050;
  const source = Uint8Array.from({ length: size }, (_, index) => index % 251);
  const received = new Uint8Array(size);
  const offsets: number[] = [];
  let active = 0;
  let maxActive = 0;
  await streamFileChunks(new Blob([source]), async (chunk, offset) => {
    active++;
    maxActive = Math.max(maxActive, active);
    assert.equal(chunk.byteLength <= FILE_STREAM_CHUNK_BYTES, true);
    const bytes = new Uint8Array(chunk);
    received.set(bytes, offset);
    offsets.push(offset);
    await Promise.resolve();
    active--;
  }, 512);
  assert.deepEqual(offsets, [0, 512, 1024, 1536, 2048]);
  assert.equal(maxActive, 1);
  assert.deepEqual(received, source);
});

test('zero-byte files need no chunks and round-trip as accepted attachments', async () => {
  let writes = 0;
  await streamFileChunks(new Blob([]), async () => { writes++; });
  assert.equal(writes, 0);
  assert.equal(attachmentKind(file('empty.pdf', 0)), 'file');
});

test('huge attachments stay accepted; only optional in-memory previews are skipped', () => {
  const huge = Math.max(ATTACHMENT_PREVIEW_MAX_BYTES, 64 * 1024 * 1024) + 1;
  for (const name of ['huge.pdf', 'huge.docx', 'huge.pptx', 'huge.xlsx']) {
    assert.equal(attachmentKind(file(name, huge)), 'document');
  }
  assert.equal(attachmentKind(file('huge.md', huge)), 'text');
  assert.equal(attachmentKind(file('huge.bin', huge)), 'file');
  const upload = read('src/utils/attachments.ts');
  assert.match(upload, /kind === 'image' && file\.size <= ATTACHMENT_PREVIEW_MAX_BYTES/);
  assert.match(upload, /kind === 'document' && api\.isTauriRuntime\(\) && file\.size <= ATTACHMENT_PREVIEW_MAX_BYTES/);
  assert.match(upload, /saveUploadedStudyMaterialFromFile\(notebookId, att\.name, mime \|\| null, original\)/);
  assert.match(read('src-tauri/crates/kernel-vault/src/materials.rs'), /const UPLOAD_PREVIEW_MAX_BYTES: u64 = 16 \* 1024 \* 1024/);
});

test('large attachment uploads use ordered raw chunks instead of whole-file base64 JSON', () => {
  const api = read('src/api/kernel.ts');
  const start = api.indexOf('export async function saveUploadedStudyMaterialFromFile');
  assert.ok(start >= 0);
  const end = api.indexOf('/**', start + 20);
  const upload = api.slice(start, end);
  assert.match(upload, /begin_attachment_upload/);
  assert.match(upload, /streamFileChunks\(file/);
  assert.match(upload, /'write_attachment_upload', chunk/);
  assert.match(upload, /'x-attachment-id'/);
  assert.match(upload, /'x-attachment-offset'/);
  assert.match(upload, /finish_attachment_upload/);
  assert.match(upload, /finally/);
  assert.match(upload, /pending\.close\(\)/);
  assert.doesNotMatch(upload, /bytesBase64|readFileAsBase64/);
  assert.match(read('src/store/actions/notebookActions.ts'), /saveUploadedStudyMaterialFromFile\(nbId, name, file\.type \|\| null, file\)/);
  const native = read('src-tauri/src/attachment_upload.rs');
  assert.match(native, /MAX_ATTACHMENT_CHUNK_BYTES: usize = 1024 \* 1024/);
  assert.match(native, /InvokeBody::Raw/);
  assert.match(native, /offset != upload\.written/);
  assert.match(native, /bytes\.len\(\) as u64 > upload\.size\.saturating_sub\(upload\.written\)/);
  assert.match(native, /save_uploaded_staged_study_material/);
  assert.doesNotMatch(native, /base64::|bytes_base64|general_purpose::STANDARD/);
});

test('native staged upload streams to disk and bounds only optional preview reads', () => {
  const materials = read('src-tauri/crates/kernel-vault/src/materials.rs');
  const start = materials.indexOf('pub fn save_uploaded_staged_file');
  assert.ok(start >= 0);
  const end = materials.indexOf('/// Import a local study file', start);
  const staged = materials.slice(start, end);
  assert.match(staged, /store_material\([\s\S]*?std::fs::File::open\(staged_path\)/);
  assert.match(staged, /uploaded_metadata_from_disk/);
  assert.doesNotMatch(staged, /base64|std::fs::read\(staged_path\)|read_to_end/);
  const helper = materials.slice(0, start);
  assert.match(helper, /if size_bytes > UPLOAD_PREVIEW_MAX_BYTES/);
  assert.match(helper, /TEXT_PREVIEW_READ_BYTES/);
  assert.match(read('src-tauri/crates/kernel-runtime/src/materials.rs'), /save_uploaded_staged_study_material/);
  assert.match(read('src-tauri/src/lib.rs'), /attachment_upload::finish_attachment_upload/);
});
