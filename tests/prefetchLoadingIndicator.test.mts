import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (relative: string) => fs.readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');

test('queued shadow prefetch is shown as a non-clickable loading node after the last Step', () => {
  const prefetch = read('src-tauri/crates/kernel-runtime/src/prefetch.rs');
  assert.match(prefetch, /let queued = meta\.update\("queued"\);\s+self\.emit_prefetch_update\(queued\.clone\(\)\)\.await;/);
  assert.match(read('src/types/prefetch.ts'), /export type PrefetchRecordState = 'queued' \| 'ready' \| 'discarded' \| 'consumed' \| 'failed';/);
  assert.match(read('src/store/types.ts'), /pendingStepPrefetch: PrefetchUpdate \| null;/);
  assert.match(read('src/store/initialState.ts'), /pendingStepPrefetch: null,/);

  const actions = read('src/store/actions/stepActions.ts');
  assert.match(actions, /if \(update\.state === 'queued'\) \{[\s\S]{0,900}?return \{ stepCandidate: null, pendingStepPrefetch: update \};/);
  assert.match(actions, /stepCandidate: \{ \.\.\.update, receivedAt: Date\.now\(\) \},\s+pendingStepPrefetch: null,/);
  const sessions = read('src/store/actions/sessionActions.ts');
  for (const action of ['openSession', 'switchSessionArtifact', 'switchSessionFile', 'deleteSessionFile', 'startNewSession']) {
    const body = sessions.split('\n  ' + action + ':')[1]?.split(/\n  \w+:/)[0] ?? '';
    assert.match(body, /stepCandidate: null,\s+pendingStepPrefetch: null,/, action);
  }
  assert.match(read('src/components/StepAutoController.tsx'), /stepCandidate: null, pendingStepPrefetch: null/);

  const bar = read('src/components/StepControlBar.tsx');
  assert.match(bar, /pendingStepPrefetch: s\.pendingStepPrefetch,/);
  assert.match(bar, /const pendingStepVisible = Boolean\([\s\S]{0,800}?pendingStepPrefetch\.baseCanvasRev === docRevision &&\s+pendingStepPrefetch\.nextStepNumber === steps\.length \+ 1 &&\s+activeStepIndex === steps\.length,/);
  assert.match(bar, /steps\.length \+ \(stepCandidateVisible \|\| pendingStepVisible \? 1 : 0\)/);
  assert.match(bar, /const isPending =\s+pendingStepVisible && idx === \(pendingStepPrefetch\?\.nextStepNumber \?\? steps\.length \+ 1\);/);
  assert.match(bar, /disabled=\{!navigable\}/);
  assert.match(bar, /data-step-state=\{isPending \? 'loading' : isCandidate \? 'candidate' : snap \? 'committed' : 'empty'\}/);
  assert.match(bar, /aria-busy=\{isPending \|\| undefined\}/);
  assert.match(bar, /<span className="text-jj-11 font-semibold tabular-nums">\{idx\}<\/span>\s+<Loader2 className="absolute -inset-1 h-8 w-8 animate-spin/);
  assert.match(bar, /isPending\s+\? `Step \$\{idx\} · 正在预取下一步，完成后点击进入`/);
  assert.match(bar, /pendingStepVisible && idx === steps\.length\s+\? 'bg-\[var\(--md-sys-color-primary\)\]\/50'/);
});
