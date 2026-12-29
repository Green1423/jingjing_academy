import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { withMotionFrozen } from '../src/utils/motion.ts';

function fakeElement() {
  const attrs = new Map<string, string>();
  return {
    getAttribute(name: string) {
      return attrs.has(name) ? attrs.get(name)! : null;
    },
    setAttribute(name: string, value: string) {
      attrs.set(name, value);
    },
    removeAttribute(name: string) {
      attrs.delete(name);
    },
  } as unknown as Element;
}

test('withMotionFrozen scopes data-jj-capturing to target subtree without touching documentElement', async () => {
  const docEl = fakeElement();
  const host = fakeElement();
  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = { documentElement: docEl };
  try {
    await withMotionFrozen(async () => {
      assert.equal(host.getAttribute('data-jj-capturing'), '');
      assert.equal(
        docEl.getAttribute('data-jj-capturing'),
        null,
        'offscreen capture must never toggle data-jj-capturing on <html> (would replay .ui-view-enter)',
      );
      // Nested freeze on same target must not clear the attribute early.
      await withMotionFrozen(async () => {
        assert.equal(host.getAttribute('data-jj-capturing'), '');
      }, host);
      assert.equal(host.getAttribute('data-jj-capturing'), '');
    }, host);
    assert.equal(host.getAttribute('data-jj-capturing'), null);
    assert.equal(docEl.getAttribute('data-jj-capturing'), null);
  } finally {
    if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document?: unknown }).document = prevDoc;
  }
});

test('visual inspect offscreen captures freeze only their host and artifact export flushes pending saves', () => {
  const visualRender = fs.readFileSync(new URL('../src/utils/visualRender.ts', import.meta.url), 'utf8');
  const mathboardInspect = fs.readFileSync(new URL('../src/utils/mathboardInspect.ts', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../src/styles/index.css', import.meta.url), 'utf8');
  const kernel = fs.readFileSync(new URL('../src/api/kernel.ts', import.meta.url), 'utf8');

  assert.match(visualRender, /withMotionFrozen\([\s\S]*?domToCanvas\(host[\s\S]*?,\s*host\)/);
  assert.match(mathboardInspect, /withMotionFrozen\([\s\S]*?domToCanvas\(host[\s\S]*?,\s*host\)/);
  assert.match(css, /\[data-jj-capturing\],\s*\n\[data-jj-capturing\] \*/);

  const exportFnStart = kernel.indexOf('export async function exportArtifactWithDialog');
  const exportFnEnd = kernel.indexOf('export async function exportNotebookToFile', exportFnStart);
  assert.ok(exportFnStart >= 0 && exportFnEnd > exportFnStart);
  const exportFn = kernel.slice(exportFnStart, exportFnEnd);
  const flushIdx = exportFn.indexOf('await flushDocumentSaves()');
  const invokeIdx = exportFn.indexOf("invoke<string>('export_artifact'");
  assert.ok(flushIdx > 0 && flushIdx < invokeIdx, 'exportArtifactWithDialog must flush document saves before export_artifact');
});
