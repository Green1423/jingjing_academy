import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { parseImageDataUrl } from '../src/utils/imageDataUrl.ts';

test('image data URLs keep their actual MIME and strip svg+xml headers completely', () => {
  const jpeg = parseImageDataUrl('data:image/jpeg;base64,YWJj');
  assert.deepEqual(jpeg, { dataUrl: 'data:image/jpeg;base64,YWJj', base64Data: 'YWJj', mediaType: 'image/jpeg' });
  for (const mediaType of ['image/png', 'image/webp', 'image/gif', 'image/svg+xml']) {
    const parsed = parseImageDataUrl(`data:${mediaType};base64,QUJD`);
    assert.equal(parsed.mediaType, mediaType);
    assert.equal(parsed.base64Data, 'QUJD');
    assert.equal(parsed.dataUrl, `data:${mediaType};base64,QUJD`);
  }
  assert.equal(parseImageDataUrl('data:IMAGE/WEBP;base64,QUJD').mediaType, 'image/webp');
  assert.deepEqual(parseImageDataUrl('QUJD'), { dataUrl: 'QUJD', base64Data: 'QUJD', mediaType: 'image/png' });
});

test('MaterialViewerModal passes parsed MIME for original image pages and captured crops', () => {
  const component = fs.readFileSync(new URL('../src/components/MaterialViewerModal.tsx', import.meta.url), 'utf8');
  assert.match(component, /return parseImageDataUrl\(payload\.binaryBase64\);/);
  assert.match(component, /mediaType: capturedCrop\.mediaType/);
  assert.match(component, /mediaType: pageShot\.mediaType/);
  assert.doesNotMatch(component, /mediaType: 'image\/jpeg'/);
  assert.doesNotMatch(component, /replace\(\/\^data:image\\\/\\w\+;base64,\//);
});

test('Pin model waiting is bounded even though the Tauri command has no turn cancellation token yet', () => {
  const pin = fs.readFileSync(new URL('../src-tauri/crates/kernel-runtime/src/pin.rs', import.meta.url), 'utf8');
  assert.match(pin, /const PIN_ASK_TIMEOUT: std::time::Duration = std::time::Duration::from_secs\(60\);/);
  assert.match(pin, /tokio::time::timeout\(PIN_ASK_TIMEOUT, collect\)\.await/);
  assert.match(pin, /PIN_ASK_TIMEOUT: 框选快答等待模型超时（60秒），未写入 Pin。/);
  assert.match(pin, /Pin model waiting is bounded|async fn ask_region_pin/);
});
