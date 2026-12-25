import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { createStore } from 'zustand/vanilla';

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === './template') return next('./template.ts',context);
    return next(specifier,context);
  },
  load(url, context, next) {
    if (url.endsWith('?raw')) {
      const text = readFileSync(new URL(url), 'utf8');
      return {format:'module',shortCircuit:true,source:'export default '+JSON.stringify(text)};
    }
    return next(url,context);
  },
});
const { buildLabHtmlDocument } = await import('../src/utils/interactiveLab/template.ts');
const { attachLabBridge, failedLabTest } = await import('../src/utils/interactiveLab/bridge.ts');
const { createLabActions } = await import('../src/store/interactiveLab.ts');
hooks.deregister();

const theme = { isDark:true, vars:{'--md-sys-color-primary':'#123456'} };
const lab = {
  manifest:{labId:'demo', title:'"</title><script>wrong()</script>', updatedAt:'1', description:'测试'},
  script:'function mount(root){root.textContent="</ScRiPt><img>"}',
  style:'/* </sTYLe><script> */', tests:'t.ok(true,"only-in-test")',
};

test('lab template keeps user text out of the parser and separates the two nonces',()=>{
  const options = {theme, includeBridge:true, nonce:'channel-token', scriptNonce:'host-token'};
  const html = buildLabHtmlDocument(lab, options);
  assert.equal(html.match(/<\/script>/gi)?.length,1);
  assert.equal(html.match(/<\/style>/gi)?.length,1);
  assert.match(html,/nonce="host-token"/);
  assert.match(html,/"nonce":"channel-token"/);
  assert.match(html,/\\u003c\/ScRiPt>/);
  assert.doesNotMatch(html,/only-in-test|unsafe-eval|new Function\(|<img>|https?:\/\//);
  assert.match(html,/connect-src 'none'; form-action 'none'; base-uri 'none'/);
  assert.match(buildLabHtmlDocument(lab, {...options,mode:'test'}),/only-in-test/);
  assert.throws(()=>buildLabHtmlDocument(lab,{theme,includeBridge:true}));
  const offline=buildLabHtmlDocument(lab,{...options,includeBridge:false,mode:'test'});
  assert.match(offline,/sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="/);
  assert.doesNotMatch(offline,/only-in-test|channel-token|host-token|<script|allow-same-origin/);
});

test('bridge requires the exact source, opaque origin, channel and mount nonce, then detaches',()=>{
  const fake = new EventTarget();
  const frame = Object.assign(new EventTarget(),{contentWindow:{}});
  const received:string[]=[];
  Object.assign(globalThis,{window:fake,document:{documentElement:{}},MutationObserver:class {observe(){} disconnect(){}}});
  const reports:unknown[]=[];
  const detach=attachLabBridge(frame as any,'active',{log:line=>received.push(line.message), result:r=>reports.push(r)});
  const send=(source=frame.contentWindow,nonce='active',channel='jj-lab-v1',origin='null',payload='ok') => {
    fake.dispatchEvent(Object.assign(new Event('message'),{source,origin,data:{channel,nonce,type:'error',payload}}));
  };
  send({});
  send(undefined,'old');
  send(undefined,undefined,'other');
  send(undefined,undefined,undefined,'http://localhost');
  send(undefined,undefined,undefined,undefined,'e'.repeat(2001));
  send();
  const result=failedLabTest('error');
  const sendReport=(payload:unknown)=>fake.dispatchEvent(Object.assign(new Event('message'), {
    source:frame.contentWindow,origin:'null',data:{channel:'jj-lab-v1',nonce:'active',type:'test-result',payload},
  }));
  sendReport({...result,layoutIssues:new Array(100)});
  sendReport({...result,consoleLogs:[{level:'log',message:'x'.repeat(2001)}]});
  sendReport({...result,extra:42n});
  assert.deepEqual(reports,[result]);
  detach();
  send();
  assert.deepEqual(received,['ok']);
  for (const key of ['window','document','MutationObserver']) Reflect.deleteProperty(globalThis,key);
});

function labStore() {
  return createStore<any>((set,get)=>({
    viewMode:'session', activeSessionId:'class', doc:{id:'a'}, labSelection:null, labReport:null,
    openNotebookHub:()=>set({viewMode:'hub',activeSessionId:null}),
    ...createLabActions({set,get}),
  }));
}

test('the classroom opens a lab in the main view, refreshes only its own preview and gets it back',()=>{
  const {getState} = labStore();
  const {openLab,refreshLab,backFromLab} = getState();
  openLab('lab');
  assert.equal(getState().viewMode,'lab');
  refreshLab('b','lab');
  refreshLab('a','other');
  assert.equal(getState().labSelection.refresh,0);
  refreshLab('a','lab');
  assert.equal(getState().labSelection.refresh,1);
  backFromLab();
  refreshLab('a','lab');
  assert.equal(getState().viewMode,'session');
  assert.equal(getState().activeSessionId,'class');
  assert.equal(getState().labSelection,null);
});

test('library back goes through the list and cannot race newer navigation',()=>{
  const {getState,setState} = labStore();
  const {openLab,backFromLab,registerLabExit} = getState();
  openLab();
  openLab('demo');
  let finish;
  const release = registerLabExit(fn=>{finish=fn});
  backFromLab();
  openLab('new');
  finish();
  assert.equal(getState().labSelection.labId,'new');
  backFromLab();
  setState({viewMode:'exam-bank'});
  finish();
  assert.equal(getState().viewMode,'exam-bank');
  release();
  openLab();
  openLab('demo');
  backFromLab();
  assert.equal(getState().viewMode,'lab');
  assert.equal(getState().labSelection.labId,undefined);
  backFromLab();
  assert.equal(getState().viewMode,'hub');
});

test('the host retains its script policy and provides a per-document CSP nonce',()=>{
  const read = (name:string)=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
  const policy = JSON.parse(read('src-tauri/tauri.conf.json')).app.security.csp;
  assert.match(policy,/script-src 'self';/);
  assert.match(policy,/frame-src 'self' blob: about:/);
  assert.match(read('index.html'),/name="jj-lab-script" nonce="__TAURI_SCRIPT_NONCE__"/);
  const component=read('src/components/InteractiveLabView.tsx');
  assert.match(component,/sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc=/);
  assert.doesNotMatch(component,/allow-(same-origin|popups|forms|top-navigation)|\beval\(|new Function\(/);
});
