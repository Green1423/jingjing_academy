import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { findUnclosedFence, transformFencedBlocks } from '../src/utils/markdownFences.ts';

const read = (relative: string) => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');

test('sendPromptAction declares turnKey before attachment upload reservation', () => {
  const send = read('../src/store/actions/sendPromptAction.ts');
  const declIdx = send.indexOf('const turnKey = sessionTurnKey(originNotebookId, originSessionId);');
  const useIdx = send.indexOf('[turnKey]: true');
  assert.ok(declIdx > 0 && useIdx > declIdx, 'turnKey must be initialized before upload reservation (no TDZ crash)');
  assert.match(send, /if \(ev\.type !== 'reasoning-delta' && ev\.type !== 'text-delta'\) \{\s+deltas\.flush\(\);\s+\}\s+switch \(ev\.type\)/);
});

test('attachments XML attributes and closing tags are escaped against prompt breakout', () => {
  const src = read('../src/utils/attachments.ts');
  assert.match(src, /const escapeAttr = \(value: string\) =>/);
  assert.match(src, /\.replace\(\/&\/g, '&amp;'\)/);
  assert.match(src, /\.replace\(\/"\/g, '&quot;'\)/);
  assert.match(src, /\.replace\(\/<\/g, '&lt;'\)/);
  assert.match(src, /const neutralizeAttachedFileTag = \(value: string\) =>/);
  assert.match(src, /<attached_file name="\$\{safeName\}"\$\{sourceAttr\}>/);
  assert.doesNotMatch(src, /<attached_file name="\$\{f\.name\}"/);
});

test('unclosed quoted fence closes when leaving blockquote instead of swallowing rest of doc', () => {
  const seen: Array<{ closed: boolean; body: string; eof?: boolean }> = [];
  const sample = '> ```mermaid\n> flowchart LR\n> A-->B\nafter quote';
  const out = transformFencedBlocks(sample, (block) => {
    seen.push({ closed: block.closed, body: block.body, eof: block.eof });
    return { html: '[BLOCK]', standalone: true };
  });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].closed, false);
  assert.equal(Boolean(seen[0].eof), false);
  assert.equal(seen[0].body, 'flowchart LR\nA-->B');
  assert.equal(out, '[BLOCK]\nafter quote');
  assert.equal(findUnclosedFence(sample), null, 'mid-doc quote-exited fence must not truncate Note preview');
  assert.equal(findUnclosedFence('> ```mermaid\n> flowchart LR\n> A-->B')?.eof, true);
});

test('context menu session-file deletion uses non-blocking confirmAction (no window.confirm left)', () => {
  const controller = read('../src/components/contextmenu/useAppContextMenuController.ts');
  assert.doesNotMatch(controller, /window\.confirm/);
  assert.match(controller, /confirmAction\(/);
});

test('branchActions clones stage with structuredClone and restores global mode/skills in finally', () => {
  const branch = read('../src/store/actions/branchActions.ts');
  assert.doesNotMatch(branch, /JSON\.parse\(JSON\.stringify/);
  assert.match(branch, /structuredClone\(parentStage\)/);
  assert.match(branch, /finally \{\r?\n[\s\S]{0,600}if \(didMutateConfig\)/);
});

test('remaining workspace views avoid subscribing to the entire streaming doc object', () => {
  for (const rel of [
    '../src/components/mathboard/MathBoardStage.tsx',
    '../src/components/CanvasWorkspace.tsx',
    '../src/components/ExamBankView.tsx',
    '../src/components/ExamStageView.tsx',
    '../src/components/FlashcardStageView.tsx',
    '../src/components/NotebookHubView.tsx',
    '../src/components/WrongBookView.tsx',
  ]) {
    const src = read(rel);
    assert.doesNotMatch(src, /doc:\s*s\.doc\b|useAcademyStore\(\s*\(s\)\s*=>\s*s\.doc\s*\)/, rel);
  }
});

test('unused duplicate sprite PNG files are removed while all 8 WebP sprites remain', () => {
  const dir = new URL('../public/sprites/', import.meta.url);
  const files = fs.readdirSync(dir).sort();
  assert.deepEqual(
    files,
    [
      'caution.webp',
      'celebrating.webp',
      'curious.webp',
      'explaining.webp',
      'handover.webp',
      'idle.webp',
      'thinking.webp',
      'writing.webp',
    ],
  );
});
