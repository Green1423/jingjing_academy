import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('auto-advance arms a replacement prefetch before the 450ms debounce and joins it', () => {
  const controller = fs.readFileSync(new URL('../src/components/StepAutoController.tsx', import.meta.url), 'utf8');
  assert.match(controller, /const prefetchFiredKeyRef = useRef<string>\(''\);/);
  assert.match(controller, /const prefetchArmingRef = useRef<\{ key: string; promise: Promise<void> \} \| null>\(null\);/);
  assert.match(controller, /const armNextPrefetch = \(key: string, prompt: string, docId: string, sessionId: string\): Promise<void> => \{/);
  assert.match(controller, /if \(prefetchFiredKeyRef\.current === key && existing\?\.key === key\) return existing\.promise;/);
  assert.match(controller, /const promise = api\.prefetchNextStep\(prompt, docId, sessionId\)\.then\(\(\) => undefined\)\.catch\(\(error\) => \{/);
  assert.match(controller, /prefetchArmingRef\.current = \{ key, promise \};\s+return promise;/);
  assert.match(controller, /const sessionId = st\.activeSessionId;\s+if \(!sessionId\) return;\s+const prompt =[\s\S]{0,120}const key = `\$\{st\.doc\.id\}:\$\{sessionId\}:\$\{st\.doc\.steps\.length\}:\$\{st\.doc\.revision\}:\$\{liveStage\}:\$\{prompt\}`;/);
  assert.match(controller, /await armNextPrefetch\(key, prompt, st\.doc\.id, sessionId\);/);
  assert.match(controller, /showToast\('画板已更新，正在按新版本重新预取下一步…'\)/);
  // Stop/navigation/edit during the short IPC await must win, and the actual
  // foreground Next is sent only after the job was armed so run_turn can join.
  assert.match(controller, /latest\.doc\.revision !== st\.doc\.revision/);
  assert.match(controller, /latest\.autoAdvanceStep !== true/);
  assert.match(controller, /latest\.isTtsSpeaking \|\|/);
  assert.match(controller, /void latest\.sendPrompt\(prompt, true, null, undefined, undefined, true\);/);
  const timerAt = controller.indexOf('const timer = window.setTimeout(() => {');
  assert.ok(timerAt > 0);
  const timer = controller.slice(timerAt, timerAt + 900);
  assert.match(timer, /if \(prefetchFiredKeyRef\.current === key\) return;/);
  assert.match(timer, /void armNextPrefetch\(key, prompt, live\.doc\.id, activeSessionId\);/);
  assert.match(controller, /if \(prefetchFiredKeyRef\.current === key\) prefetchFiredKeyRef\.current = '';/);
});
