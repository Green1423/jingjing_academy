// Imported as text. This code runs exclusively inside the sandbox.
async function startLab(config) {
  'use strict';
  const bootstrap = document.currentScript;
  const cspNonce = bootstrap.nonce;
  bootstrap.remove();
  const root = document.getElementById('root');
  const start = performance.now();
  const consoleLogs = [], runtimeErrors = [], assertions = [], layoutIssues = [], canvasChecks = [];
  const disposers = new Set(), listeners = new Set(), storage = new Map();
  const channel = 'jj-lab-v1';
  let disposed = false, passed = 0, failed = 0;
  const send = (type, payload) => {
    if (config.nonce && !disposed) parent.postMessage({channel, nonce: config.nonce, type, payload}, '*');
  };
  const describe = value => {
    try {
      if (value instanceof Error) return (value.stack || value.message).slice(0, 2000);
      return (typeof value === 'string' ? value : JSON.stringify(value) ?? String(value)).slice(0, 2000);
    } catch { return '[无法显示]'; }
  };
  for (const level of ['log','warn','error']) {
    console[level] = (...args) => {
      if (consoleLogs.length >= 200) return;
      const entry = {level, message: args.slice(0, 20).map(describe).join(' ').slice(0, 2000)};
      consoleLogs.push(entry);
      send('console', entry);
    };
  }
  const error = reason => {
    if (runtimeErrors.length >= 40) return;
    const message = describe(reason);
    runtimeErrors.push(message);
    send('error', message);
    if (!config.nonce && runtimeErrors.length === 1) {
      const note = document.createElement('pre');
      note.style.whiteSpace = 'pre-wrap';
      note.textContent = message;
      root.prepend(note);
    }
  };
  addEventListener('error', e => { e.preventDefault(); error(e.error || e.message); });
  addEventListener('unhandledrejection', e => { e.preventDefault(); error(e.reason); });
  window.alert = message => console.warn('alert', message);
  window.confirm = message => { console.warn('confirm', message); return false; };
  window.prompt = message => { console.warn('prompt', message); return null; };

  const onCleanup = fn => {
    if (typeof fn !== 'function') return;
    if (disposed) fn();
    else disposers.add(fn);
    return () => disposers.delete(fn);
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const fn of Array.from(disposers).reverse()) {
      try { fn(); } catch (e) { error(e); }
    }
    disposers.clear();
    listeners.clear();
    storage.clear();
  };
  addEventListener('pagehide', dispose, {once:true});
  const theme = {
    isDark: false, vars: {},
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
  function setTheme(next) {
    const html = document.documentElement;
    theme.isDark = !!next.isDark;
    theme.vars = next.vars;
    html.style.colorScheme = theme.isDark ? 'dark' : 'light';
    html.classList.toggle('dark', theme.isDark);
    for (const [key, value] of Object.entries(next.vars)) {
      if (key.startsWith('--md-sys-color-')) html.style.setProperty(key, value);
    }
    listeners.forEach(fn => fn(theme));
  }
  setTheme(config.theme);
  if (config.nonce) addEventListener('message', e => {
    if (e.source !== parent || e.data?.channel !== channel || e.data?.nonce !== config.nonce) return;
    if (e.data.type === 'theme') setTheme(e.data.payload);
    if (e.data.type === 'dispose') {
      dispose();
      parent.postMessage({channel, nonce:config.nonce, type:'disposed'}, '*');
    }
  });
  const timer = (schedule, cancel, repeats = false) => (fn, delay) => {
    if (disposed) return;
    const clear = () => cancel(id);
    const id = schedule((...args) => {
      if (!repeats) disposers.delete(clear);
      if (!disposed) fn(...args);
    }, delay);
    onCleanup(clear);
    return id;
  };
  const node = (tag, cls, ...children) => {
    const el = document.createElement(tag);
    if (cls) el.className = 'jj-' + cls;
    el.append(...children.flat().filter(v => v != null));
    return el;
  };
  const ui = {
    col: (...children) => node('div','col',...children),
    row: (...children) => node('div','row',...children),
    card: (...children) => node('section','card',...children),
    text: text => node('span','text',text),
    readout: text => node('output','readout',text),
    button(label, fn, variant = 'filled') {
      const el = node('button',variant,label);
      el.type = 'button';
      el.onclick = fn;
      return el;
    },
    slider(label, {min=0,max=100,step=1,value=min} = {}, fn) {
      const el = Object.assign(node('input'),{type:'range',min,max,step,value});
      el.oninput = () => fn?.(el.valueAsNumber);
      return node('label','label',label,el);
    },
    toggle(label, checked, fn) {
      const el = Object.assign(node('input'),{type:'checkbox',checked});
      el.onchange = () => fn?.(el.checked);
      return node('label','row',el,label);
    },
    select(label, options, value, fn) {
      const el = node('select');
      options.forEach(o => el.add(new Option(o.label ?? o, o.value ?? o)));
      el.value = value;
      el.onchange = () => fn?.(el.value);
      return node('label','label',label,el);
    },
  };
  function canvas(draw, height = 240) {
    const el = node('canvas');
    el.style.height = height + 'px';
    const g = el.getContext('2d');
    el.redraw = () => {
      const w = el.clientWidth, h = el.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
      if (!w || !h || disposed) return;
      el.width = Math.round(w*dpr);
      el.height = Math.round(h*dpr);
      g.setTransform(dpr,0,0,dpr,0,0);
      draw(g,w,h,dpr);
    };
    const resize = new ResizeObserver(el.redraw);
    resize.observe(el);
    onCleanup(() => resize.disconnect());
    onCleanup(theme.onChange(el.redraw));
    return el;
  }
  function pointer(el, fn) {
    el.style.touchAction = 'none';
    const types = ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture'];
    const active = new Set();
    const handle = event => {
      const {pointerId:id,type} = event;
      if (type === 'pointerdown') {
        active.add(id);
        if (event.isTrusted) el.setPointerCapture(id);
      } else if (!active.has(id)) return;
      else if (type !== 'pointermove') active.delete(id);
      const rect = el.getBoundingClientRect();
      fn({type,x:event.clientX-rect.left,y:event.clientY-rect.top,event});
    };
    types.forEach(t => el.addEventListener(t,handle));
    const off = () => types.forEach(t => el.removeEventListener(t,handle));
    onCleanup(off);
    return off;
  }
  const ctx = {
    root, theme, ui, canvas, pointer, storage, onCleanup,
    raf: timer(requestAnimationFrame,cancelAnimationFrame),
    setTimeout: timer(setTimeout,clearTimeout),
    setInterval: timer(setInterval,clearInterval,true),
  };

  function assert(value, message) {
    const ok = !!value;
    if (ok) passed++; else failed++;
    if (assertions.length < 200) assertions.push({ok, message:describe(message)});
    return ok;
  }
  const find = s => typeof s === 'string' ? root.querySelector(s) : s;
  const required = s => {
    const el = find(s);
    if (!el) throw new Error('找不到控件 ' + s);
    return el;
  };
  const t = {
    ok: (v,m='条件成立') => assert(v,m),
    eq: (a,b,m) => assert(Object.is(a,b),m ?? describe(a)+' === '+describe(b)),
    approx: (a,b,eps=1e-6,m) => assert(Math.abs(a-b)<=eps,m ?? a+' ≈ '+b),
    exists: s => assert(find(s),'存在 '+s),
    textIncludes: (s,text) => assert(find(s)?.textContent.includes(text),s+' 包含 '+text),
    click: s => required(s).click(),
    setInput(s,value) {
      const el = required(s);
      if (el.type === 'checkbox' || el.type === 'radio') el.checked = !!value;
      else el.value = value;
      for (const type of ['input','change']) el.dispatchEvent(new Event(type,{bubbles:true}));
    },
    async waitFrames(n=1) {
      for (let i=0;i<n;i++) await new Promise(resolve => ctx.raf(resolve));
    },
    waitMs: ms => new Promise(resolve => ctx.setTimeout(resolve,ms)),
  };

  function inspect() {
    const html = document.documentElement;
    const width = html.clientWidth;
    const issue = text => { if (layoutIssues.length<100) layoutIssues.push(text.slice(0,500)); };
    if (html.scrollWidth > width+1 || root.scrollWidth > root.clientWidth+1) issue('页面横向溢出');
    const siblings = new Map();
    for (const el of Array.from(root.querySelectorAll('button,input:not([type=hidden]),select,textarea,[role=button],a[href],[tabindex="0"]')).slice(0,500)) {
      if (el.closest('[hidden]') || getComputedStyle(el).visibility === 'hidden' || !el.getClientRects().length) continue;
      const r = el.getBoundingClientRect();
      const name = el.id || el.getAttribute('aria-label') || el.textContent.trim().slice(0,48) || el.tagName;
      if (!r.width || !r.height) { issue('零尺寸 '+name); continue; }
      if (r.left < -1 || r.right > width+1 || r.top < -1 || r.bottom > html.scrollHeight+1) issue('控件越界 '+name);
      const group = siblings.get(el.parentElement) || [];
      for (const [other,b] of group) {
        const dx = Math.min(r.right,b.right)-Math.max(r.left,b.left);
        const dy = Math.min(r.bottom,b.bottom)-Math.max(r.top,b.top);
        if (dx>0 && dy>0 && dx*dy>0.2*Math.min(r.width*r.height,b.width*b.height)) issue('控件重叠 '+name+' / '+other);
      }
      group.push([name,r]);
      siblings.set(el.parentElement,group);
    }
    for (const el of Array.from(root.querySelectorAll('canvas')).slice(0,32)) {
      const label = (el.id || '画布 '+(canvasChecks.length+1)).slice(0,80);
      try {
        if (!el.width || !el.height || !el.clientWidth || !el.clientHeight) {
          canvasChecks.push({ok:false,message:label+' 零尺寸'});
          continue;
        }
        if (!el.getContext('2d')) {
          canvasChecks.push({ok:true,message:label+' 非 2D，跳过采样'});
          continue;
        }
        const sample = document.createElement('canvas');
        // Downsample with filtering. A fixed 64-column nearest-neighbour grid
        // can entirely miss a narrow plot centered on a desktop-width canvas.
        sample.width = Math.min(256,el.width);
        sample.height = Math.min(256,el.height);
        const g = sample.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(el,0,0,sample.width,sample.height);
        const pixels = new Uint32Array(g.getImageData(0,0,sample.width,sample.height).data.buffer);
        const ok = pixels.some(p => p !== pixels[0]);
        canvasChecks.push({ok,message:label+(ok?' 非单色':' 空白或纯单色')});
      } catch { canvasChecks.push({ok:true,message:label+' 无法读取，跳过采样'}); }
    }
  }

  // Install code as a script in the opaque child only. Do not expose a host
  // callable or the bootstrap nonce via DOM nodes during mount.
  function load(source, expression) {
    const el = node('script');
    el.nonce = cspNonce;
    el.textContent = '"use strict";document.currentScript.remove();window.__jjEntry = ' + expression(source);
    document.head.append(el);
    const entry = window.__jjEntry;
    delete window.__jjEntry;
    el.remove();
    if (typeof entry !== 'function') throw new Error('实验入口无效，请检查语法和 mount 函数');
    return entry;
  }
  try {
    // Some WebViews inject native bindings into child frames. Fail closed
    // when a callable native bridge cannot be removed.
    const hide = key => {
      try { Object.defineProperty(window,key,{value:undefined,writable:false,configurable:false}); } catch {}
      return window[key] == null;
    };
    // Wry on Windows installs immutable wrappers even in subframes. Disable
    // their underlying native transport. CSP also forbids the fetch transport.
    const webview2 = !!window.chrome?.webview;
    const blocked = hide('ipc') || (webview2 && hide('chrome'));
    if (!blocked || (webview2 && !hide('chrome')) ||
        (window.webkit?.messageHandlers && !hide('webkit')) ||
        !hide('JingjingAndroidTheme') || !hide('__TAURI_IPC__')) {
      throw new Error('当前 WebView 无法隔离原生接口');
    }
    hide('__TAURI__');
    hide('__TAURI_INTERNALS__');
    hide('fetch');
    // A new test iframe can receive animation frames before the browser
    // assigns its viewport. Canvas redraws at width zero are skipped. The
    // host still cancels and removes this frame at the normal test deadline.
    while (config.test && !disposed && (!innerWidth || !innerHeight)) await t.waitFrames();
    if (disposed) return;
    const style = node('style');
    style.textContent = config.style;
    document.head.append(style);
    const mount = load(config.script, s => '(()=>{\n'+s+'\nreturn mount;\n})();');
    const test = config.tests.trim() ? load(config.tests, s =>
      'async (root,ctx,t)=>{\n'+s+'\nif(typeof test==="function") await test(root,ctx,t);\n};') : null;
    onCleanup(await mount(root,ctx));
    if (disposed) return;
    await t.waitFrames(2);
    if (test) await test(root,ctx,t);
  } catch (e) { error(e); }
  if (disposed) return;
  await t.waitFrames(2);
  const metrics = () => send('metrics',{width:root.clientWidth,height:root.scrollHeight});
  metrics();
  if (config.test) {
    try { inspect(); } catch (e) { error(e); }
    const ok = !failed && !runtimeErrors.length && !layoutIssues.length && canvasChecks.every(c => c.ok);
    send('test-result',{ok,passed,failed,assertions,runtimeErrors,consoleLogs,layoutIssues,canvasChecks,
      durationMs:Math.round(performance.now()-start)});
    dispose();
  } else {
    const observer = new ResizeObserver(metrics);
    observer.observe(root);
    onCleanup(() => observer.disconnect());
  }
}
