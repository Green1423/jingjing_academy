import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const host = fs.readFileSync(new URL('../src-tauri/src/lib.rs', import.meta.url), 'utf8');

test('IPC telemetry and notebook-scoped speech reject path material before using identifiers', () => {
  const telemetry = host.slice(host.indexOf('async fn get_session_telemetry'), host.indexOf('async fn update_runtime_config'));
  assert.match(telemetry, /validate_storage_id\("笔记本", &notebook_id\)\?;\s*validate_storage_id\("会话", &session_id\)\?;/);
  const speech = host.slice(host.indexOf('async fn synthesize_speech'), host.indexOf('async fn convert_tts_read_script'));
  assert.match(speech, /let notebook_id = validated_speech_notebook_id\(notebook_id\.as_deref\(\)\)\?;/);
  const helper = host.slice(host.indexOf('fn validated_speech_notebook_id'), host.indexOf('fn validate_document_ids'));
  assert.match(helper, /value\.map\(str::trim\)\.filter\(\|id\| !id\.is_empty\(\)\)/);
  assert.match(helper, /validate_storage_id\("笔记本", notebook_id\)\?;/);
});

test('document ID validation covers the newly audited card, note, stage-file and concierge collections', () => {
  const validate = host.slice(host.indexOf('fn validate_document_ids'), host.indexOf('async fn get_auth_status'));
  for (const [label, field] of [['卡片', 'doc.cards'], ['笔记', 'doc.notes'], ['教务处会话', 'doc.concierge_sessions']] as const) {
    assert.match(validate, new RegExp(`for \\w+ in &${field.replace('.', '\\.')}`));
    assert.ok(validate.includes(`validate_storage_id("${label}"`), label);
  }
  assert.match(validate, /doc\.stage_files\.iter\(\)\.flatten\(\)[\s\S]{0,120}validate_stage_file_ids/);
  assert.match(host, /fn validate_stage_file_ids[\s\S]{0,500}validate_storage_id\("舞台文件", &stage_file\.id\)\?;/);
});
