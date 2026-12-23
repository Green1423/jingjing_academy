import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { trackPointerDrag } from '../src/utils/pointerDrag.ts';

const read = (file: string) => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');

function dragFixture() {
  const target = new EventTarget();
  const pending = new Map<number, FrameRequestCallback>();
  let sequence = 0;
  const host = Object.assign(target, {
    requestAnimationFrame(callback: FrameRequestCallback) {
      pending.set(++sequence, callback);
      return sequence;
    },
    cancelAnimationFrame(id: number) { pending.delete(id); },
  });
  const events: string[] = [];
  const release = trackPointerDrag(host as unknown as Window, 7,
    event => events.push('preview ' + event.clientX),
    event => events.push(event ? 'commit ' + event.clientX : 'cancel'));
  return {
    events, pending, release,
    send(type: string, clientX = 0, pointerId = 7) {
      host.dispatchEvent(Object.assign(new Event(type), { pointerId, clientX }));
    },
    flush() {
      const callbacks = [...pending.values()];
      pending.clear();
      callbacks.forEach(callback => callback(0));
    },
  };
}

test('drag coalesces moves, ignores other pointers and uses release coordinates once', () => {
  const drag = dragFixture();
  drag.send('pointermove', 100, 8);
  drag.send('pointercancel', 0, 8);
  drag.send('pointerup', 0, 8);
  assert.equal(drag.pending.size, 0);
  for (let index = 0; index < 70; index++) drag.send('pointermove', index);
  assert.equal(drag.pending.size, 1);
  drag.flush();
  drag.send('pointermove', 71);
  drag.send('pointerup', 72);
  drag.send('pointerup', 73);
  drag.flush();
  assert.deepEqual(drag.events, ['preview 69', 'commit 72']);
});

test('cancel, blur and unmount discard queued previews and detach listeners', () => {
  for (const reason of ['pointercancel', 'blur', 'unmount']) {
    const drag = dragFixture();
    drag.send('pointermove', 44);
    if (reason === 'unmount') drag.release();
    else drag.send(reason);
    drag.send('pointermove', 55);
    drag.send('pointerup', 66);
    assert.equal(drag.pending.size, 0);
    assert.deepEqual(drag.events, reason === 'unmount' ? [] : ['cancel']);
  }
});

test('3D hint and control capsules share the compact geometry without trapping the press state', () => {
  const css = read('styles/index.css');
  assert.match(css, /--jj-overlay-height: 1\.625rem/);
  assert.match(css, /\.jj-view-pill\s*\{\s*min-height: var\(--jj-overlay-height\)/);
  assert.match(css, /jjChipPop var\(--motion-jj-base\).*backwards/);
  assert.equal(read('components/mathboard3d/MathBoard3DView.tsx').match(/jj-view-pill/g)?.length, 3);
  assert.match(read('components/MathBoardView.tsx'), /if \(!dock\) raf = window.requestAnimationFrame/);
});

test('save and clear share the lock for their ref while other providers remain independent', () => {
  const settings = read('components/SettingsView.tsx');
  assert.equal(settings.match(/const finish = beginOperation\(refName\);/g)?.length, 2);
  assert.equal(settings.match(/finally \{\s*finish\(\);/g)?.length, 6);
  for (const provider of ['DEEPSEEK', 'OPENCODE', 'ANYSEARCH']) {
    const section = provider === 'ANYSEARCH' ? 'StudyTab' : 'BuiltInProvidersSection';
    const source = read('components/settings/' + section + '.tsx');
    assert.equal(source.split("busy.has('" + provider + "_API_KEY')").length, 3);
  }
});

test('toolbar sizing and motion exclude timeline nodes and layout transitions', () => {
  const css = read('styles/index.css');
  for (const size of ['sm', 'md', 'lg']) assert.ok(css.includes('--jj-control-' + size));
  assert.doesNotMatch(css, /\.jj-step-rail\s+button\s*\{/);
  for (const match of css.matchAll(/transition(?:-property)?:\s*([^;]+);/g))
    assert.doesNotMatch(match[1], /\b(?:all|width|height|left|top|padding|margin|filter|flex-basis)\b/);
  for (const match of css.matchAll(/@keyframes\s+\S+\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g))
    for (const declaration of match[1].matchAll(/([\w-]+)\s*:/g))
      assert.match(declaration[1], /^(transform|opacity|translate|scale|rotate)$/);
});

test('voice retry stays with its input and message retries mirror the store busy conditions', () => {
  const voice = read('hooks/useVoiceTranscription.ts');
  assert.match(voice, /retryId\.current === store\.retryPrompt\?\.id/);
  assert.match(voice, /offerRetry\('重新转写语音',[\s\S]*?await attempt\(\)/);
  assert.match(voice, /useLayoutEffect\(\(\) => discard, \[owner, discard\]\)/);
  assert.match(read('components/StageMarqueeOverlay.tsx'), /useVoiceTranscription\(pendingAsk/);
  for (const component of ['ChatDrawer', 'SessionView']) {
    const source = read('components/' + component + '.tsx');
    assert.match(source, /retryPrompt\?\.chat\?\.assistantId === item\.id && <MessageRetryButton promptId=\{retryPrompt\.id\}/);
    assert.doesNotMatch(source, /item\.text\.startsWith\('⚠️'\)/);
  }
  assert.match(read('hooks/useSessionChat.ts'), /prompt\?\.chat\?\.turnKey === turnKey/);
  const parts = read('components/ChatRecordParts.tsx');
  assert.match(parts, /retryBlocked: s\.conciergeRunning \|\| s\.isTtsSpeaking/);
  assert.match(parts, /disabled=\{isRunning \|\| retryBusy \|\| retryBlocked\}/);
  assert.match(parts, /retryLastAction\(promptId\)/);
});

test('async composer, provider editing and scroll guards stay connected', () => {
  const composer = read('components/UnifiedComposer.tsx');
  assert.match(composer, /await handle\.stop\(\);\s*if \(!mountedRef\.current\) return;/);
  assert.match(composer, /useVoiceTranscription\(docId/);
  assert.match(read('hooks/useVoiceTranscription.ts'), /if \(text && isCurrent\(\)\) receive\.current\(text\)/);
  assert.doesNotMatch(composer, /telemetry: s\.telemetry/);
  const topBar = read('components/TopBar.tsx');
  assert.doesNotMatch(topBar.slice(topBar.indexOf('export const TopBar')), /\.telemetry|\bconfig: s\.config/);
  assert.match(topBar, /<Popover\.Portal>[\s\S]*?<MenuTelemetry \/>[\s\S]*?<\/Popover\.Portal>/);
  const settings = read('components/SettingsView.tsx');
  assert.match(settings, /await api\.probeProviderModels\([\s\S]*?if \(!isCurrentEditor\(\)\) return;/);
  assert.match(settings, /await saveCustomProvider\([\s\S]*?if \(isCurrentEditor\(\)\)/);
  for (const name of ['ChatDrawer', 'SessionView', 'MaterialViewerModal', 'SocraticQuestionModal', 'hub/useHubScroll', 'contextmenu/items/AdditionalMenuItems']) {
    const code = read('components/' + name + (name.endsWith('Scroll') ? '.ts' : '.tsx'));
    assert.doesNotMatch(code, /behavior: 'smooth'/);
  }
  assert.doesNotMatch(read('hooks/useChatScroll.ts'), /behavior: 'smooth'/);
});
