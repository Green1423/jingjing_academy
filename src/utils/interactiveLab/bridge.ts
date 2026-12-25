import { buildLabHtmlDocument } from './template';
import type { Lab, LabLog, LabResult, LabTheme } from './types';

const channel = 'jj-lab-v1';
export function readLabTheme(): LabTheme {
  const el = document.documentElement;
  const vars: Record<string, string> = {};
  const styles = getComputedStyle(el);
  for (const key of styles) {
    if (key.startsWith('--md-sys-color-')) vars[key] = styles.getPropertyValue(key).trim();
  }
  // WebViews which omit custom properties during computed-style enumeration.
  for (const key of el.style) {
    if (key.startsWith('--md-sys-color-')) vars[key] = el.style.getPropertyValue(key).trim();
  }
  return { isDark: el.classList.contains('dark'), vars };
}

export function labDocument(lab: Lab, mode: 'preview' | 'test') {
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(20)), byte => byte.toString(16).padStart(2, '0')).join('');
  const scriptNonce = document.querySelector<HTMLMetaElement>('meta[name="jj-lab-script"]')?.nonce;
  const html = buildLabHtmlDocument(lab, {mode, theme: readLabTheme(), includeBridge: true, nonce, scriptNonce});
  return {nonce, html};
}

type Metrics = { width: number; height: number };
type Handler = {
  log?: (line: LabLog) => void;
  metrics?: (size: Metrics) => void;
  result?: (result: LabResult) => void;
};
const text = (v: unknown) => typeof v === 'string' && v.length <= 2000;
const log = (v: LabLog) => v && ['log', 'warn', 'error'].includes(v.level) && text(v.message);
function isReport(v: LabResult) {
  return v && typeof v.ok === 'boolean' && [v.passed, v.failed].every(n => Number.isSafeInteger(n) && n >= 0)
    && Number.isFinite(v.durationMs) && v.durationMs >= 0
    && [v.assertions, v.canvasChecks].every(list => Array.isArray(list) && list.length <= 200
      && Array.from(list).every(c => c && typeof c.ok === 'boolean' && text(c.message)))
    && [v.runtimeErrors, v.layoutIssues].every(list => Array.isArray(list) && list.length <= 200 && Array.from(list).every(text))
    && Array.isArray(v.consoleLogs) && v.consoleLogs.length <= 200 && Array.from(v.consoleLogs).every(log);
}

// Only the protocol fields can leave the WebView through resolve_lab_test.
// Discard extra properties, including potentially cyclic structured clones.
function copyReport(v: LabResult): LabResult {
  const check = ({ok, message}: LabResult['assertions'][number]) => ({ok, message});
  return {
    ok: v.ok, passed: v.passed, failed: v.failed, durationMs: v.durationMs,
    assertions: v.assertions.map(check), canvasChecks: v.canvasChecks.map(check),
    runtimeErrors: [...v.runtimeErrors], layoutIssues: [...v.layoutIssues],
    consoleLogs: v.consoleLogs.map(({level, message}) => ({level, message})),
  };
}

function fromFrame(event: MessageEvent, frame: HTMLIFrameElement, nonce: string) {
  return !!frame.contentWindow && event.source === frame.contentWindow && event.origin === 'null'
    && event.data?.channel === channel && event.data?.nonce === nonce;
}

// Cross-process iframes may disappear before pagehide messages arrive. Give
// cleanup callbacks a chance to finish while the old document is still live.
// Keep Stop usable even if a child is unresponsive or has never loaded.
export function disposePreview(frame: HTMLIFrameElement, nonce: string) {
  return new Promise<void>(resolve => {
    let next = 0;
    function finish() {
      window.removeEventListener('message', receive);
      cancelAnimationFrame(next);
      resolve();
    }
    function receive(event: MessageEvent) {
      if (fromFrame(event, frame, nonce) && event.data.type === 'disposed') finish();
    }
    window.addEventListener('message', receive);
    frame.contentWindow?.postMessage({channel, nonce, type:'dispose'}, '*');
    let frames = 3;
    function tick() {
      if (--frames === 0) finish();
      else next = requestAnimationFrame(tick);
    }
    next = requestAnimationFrame(tick);
  });
}

export function attachLabBridge(frame: HTMLIFrameElement, nonce: string, handler: Handler) {
  function receive(event: MessageEvent) {
    if (!fromFrame(event, frame, nonce)) return;
    const { type, payload } = event.data;
    if (type === 'console' && log(payload)) handler.log?.({ level: payload.level, message: payload.message });
    if (type === 'error' && text(payload)) handler.log?.({ level: 'error', message: payload });
    if (type === 'metrics' && Number.isFinite(payload?.width) && Number.isFinite(payload?.height)) {
      handler.metrics?.({width: payload.width, height: payload.height});
    }
    if (type === 'test-result' && handler.result && isReport(payload)) handler.result(copyReport(payload));
  }
  const sendTheme = () => frame.contentWindow?.postMessage({ channel, nonce, type: 'theme', payload: readLabTheme() }, '*');
  const observer = new MutationObserver(sendTheme);
  observer.observe(document.documentElement, {attributes: true, attributeFilter: ['class','style','data-color-scheme']});
  frame.addEventListener('load', sendTheme);
  window.addEventListener('message', receive);
  return () => {
    window.removeEventListener('message', receive);
    frame.removeEventListener('load', sendTheme);
    observer.disconnect();
  };
}

export function failedLabTest(message: string): LabResult {
  return {ok:false, passed:0, failed:0, assertions:[], consoleLogs:[], layoutIssues:[], canvasChecks:[],
    runtimeErrors:[message.slice(0, 2000)], durationMs:0};
}

let running = false;

// The user and all AI sessions share one temporary, laid-out test frame.
// Concurrent requests receive an explicit response rather than evicting a test.
export async function runLabTests(lab: Lab, signal: AbortSignal): Promise<LabResult> {
  if (running) return failedLabTest('已有实验正在测试，请稍后重试');
  if (signal.aborted) return failedLabTest('测试已取消');
  const {nonce, html} = labDocument(lab, 'test');
  const frame = document.createElement('iframe');
  frame.sandbox.add('allow-scripts');
  frame.referrerPolicy = 'no-referrer';
  frame.title = '实验自动测试';
  frame.inert = true;
  frame.tabIndex = -1;
  frame.setAttribute('aria-hidden','true');
  // display:none or an off-screen frame can throttle requestAnimationFrame.
  const size = document.querySelector('[data-lab-viewport]')?.getBoundingClientRect();
  frame.style.cssText = 'position:fixed;inset:0;opacity:0;pointer-events:none;border:0;z-index:-1';
  frame.style.width = (size?.width || innerWidth) + 'px';
  frame.style.height = (size?.height || Math.max(1, innerHeight - 60)) + 'px';
  running = true;
  let release: (() => void) | undefined;
  let timer: number | undefined;
  let cancel: (() => void) | undefined;
  try {
    return await new Promise<LabResult>(resolve => {
      cancel = () => resolve(failedLabTest('测试已取消'));
      signal.addEventListener('abort', cancel, {once:true});
      timer = window.setTimeout(() => resolve(failedLabTest('LAB_TEST_TIMEOUT')), 14_500);
      release = attachLabBridge(frame, nonce, {result:resolve});
      frame.srcdoc = html;
      document.body.append(frame);
    });
  } finally {
    if (cancel) signal.removeEventListener('abort', cancel);
    window.clearTimeout(timer);
    release?.();
    frame.remove();
    running = false;
  }
}
