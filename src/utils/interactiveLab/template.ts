import runtime from './sandbox.js?raw';
import rules from './sandbox.css?raw';
import type { Lab, LabTheme } from './types';

interface Options {
  theme: LabTheme;
  mode?: 'preview' | 'test';
  includeBridge: boolean;
  nonce?: string;
  scriptNonce?: string;
}

const csp = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none';";
const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
  .replaceAll('<', '&lt;').replaceAll('>', '&gt;');

// srcdoc inherits the parent's CSP in addition to its own. Tauri replaces
// the script nonce token per host document. The message nonce is unrelated.
// Only JSON goes through the HTML parser. The isolated child assigns source
// via textContent, preserving even mixed-case closing tags and JS literals.
export function buildLabHtmlDocument(lab: Lab, options: Options): string {
  const { includeBridge, theme, nonce, scriptNonce } = options;
  if (includeBridge && !nonce) throw new Error('实验消息缺少随机标识');
  const test = includeBridge && options.mode === 'test';
  const config = JSON.stringify({
    theme, test, script: lab.script, style: lab.style,
    tests: test ? lab.tests : '', nonce: includeBridge ? nonce : null,
  }).replaceAll('<', '\\u003c');
  const attr = includeBridge && scriptNonce && /^[a-zA-Z0-9+/_=-]+$/.test(scriptNonce)
    ? ` nonce="${scriptNonce}"` : '';
  const title = escape(lab.manifest.title);
  const head = (policy: string) => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>`;
  const html = `${head(csp)}<style>${rules}</style></head><body><main id="root"></main><script${attr}>${runtime}\nstartLab(${config});</script></body></html>`;
  if (includeBridge) return html;
  // A saved HTML file also keeps untrusted code in an opaque origin. It has
  // no host nonce, message session, external dependencies or test source.
  return `${head(csp + ' frame-src about:;')}<style>html,body,iframe{width:100%;height:100%;border:0;margin:0;display:block}</style></head><body><iframe title="${title}" sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="${escape(html)}"></iframe></body></html>`;
}
