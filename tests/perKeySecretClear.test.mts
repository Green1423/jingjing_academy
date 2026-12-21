import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (file: string) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('official DeepSeek, OpenCode and AnySearch each clear only their own stored key', () => {
  const builtIns = read('src/components/settings/BuiltInProvidersSection.tsx');
  const deepseek = builtIns.slice(builtIns.indexOf('data-testid="clear-deepseek-api-key"'));
  assert.match(deepseek, /onClick=\{\(\) => void onClearKey\('DEEPSEEK_API_KEY'\)\}/);
  assert.match(deepseek, />\s*清空密钥\s*</);
  assert.match(builtIns, /auth\?\.deepseekApiKeyConfigured && \(\s*<button\s+type="button"\s+data-testid="clear-deepseek-api-key"/);
  assert.doesNotMatch(builtIns, /deepseekApiKeySource === 'keychain' &&/);
  const opencode = builtIns.slice(builtIns.indexOf('data-testid="clear-opencode-api-key"'));
  assert.match(opencode, /onClick=\{\(\) => void onClearKey\('OPENCODE_API_KEY'\)\}/);
  assert.match(builtIns, /auth\?\.opencodeGoConfigured && \(\s*<button\s+type="button"\s+data-testid="clear-opencode-api-key"/);
  assert.doesNotMatch(builtIns, /opencodeGoSource === 'keychain' &&/);
  const study = read('src/components/settings/StudyTab.tsx');
  const anysearch = study.slice(study.indexOf('data-testid="clear-anysearch-api-key"'));
  assert.match(anysearch, /onClick=\{\(\) => void onClearKey\('ANYSEARCH_API_KEY'\)\}/);
  assert.match(anysearch, />\s*清空密钥\s*</);
  // These are three scoped actions, not one shared wipe button.
  assert.doesNotMatch(builtIns, /clearAll|清空全部/);
  assert.doesNotMatch(study, /clearAll|清空全部/);
  assert.equal(fs.existsSync(new URL('../src/components/settings/ClearSecretsSection.tsx', import.meta.url)), false);
});

test('clearing an official key from dsh-compat or env is a persistent app-local tombstone, not an edit of the external source', () => {
  const secrets = read('src-tauri/crates/kernel-auth/src/secrets.rs');
  assert.match(secrets, /pub async fn try_clear_api_key[\s\S]{0,650}cleared_api_key_refs[\s\S]{0,180}insert\(ref_name\.to_string\(\)\)[\s\S]{0,100}self\.save_prefs\(\)\.await/);
  const resolve = secrets.slice(secrets.indexOf('pub async fn resolve_api_key'));
  assert.match(resolve, /if self\.cleared_api_key_refs\.read\(\)\.await\.contains\(ref_name\) \{\s*return None;\s*\}[\s\S]{0,380}read_dsh_compat[\s\S]{0,1300}std::env::var\(ref_name\)/);
  assert.match(secrets, /self\.write_secret\(ref_name, &normalized\)\.await\?;[\s\S]{0,280}cleared_api_key_refs\.write\(\)\.await\.remove\(ref_name\)/);
  const types = read('src-tauri/crates/kernel-auth/src/types.rs');
  assert.match(types, /#\[serde\(default\)\]\s*pub\(crate\) cleared_api_key_refs: std::collections::HashSet<String>/);
  assert.match(secrets, /~\/\.dsh or the environment/);
  assert.doesNotMatch(secrets, /std::fs::remove_file.*dsh|std::fs::write.*credentials\.yaml/);
});

test('each custom provider can clear its own key while retaining provider configuration', () => {
  const section = read('src/components/settings/CustomProvidersSection.tsx');
  assert.match(section, /data-testid=\{`clear-custom-provider-key-\$\{cp\.id\}`\}/);
  assert.match(section, /onClick=\{\(\) => void onClearCustomProviderKey\(cp\)\}/);
  assert.match(section, /只清空这个提供商的 API Key，保留名称、地址、协议和模型列表/);
  const settings = read('src/components/SettingsView.tsx');
  assert.match(settings, /api\.clearCustomProviderKey\(cp\.id\)/);
  assert.match(settings, /onClearCustomProviderKey=\{handleClearCustomProviderKey\}/);
  const api = read('src/api/kernel.ts');
  assert.match(api, /invoke<CustomProviderConfig\[]>\('clear_custom_provider_key', \{ id \}\)/);
  const providers = read('src-tauri/crates/kernel-auth/src/providers.rs');
  const method = providers.slice(providers.indexOf('pub async fn clear_custom_provider_key'));
  assert.match(method, /\.any\(\|provider\| provider\.id == id\)/);
  assert.match(method, /self\.try_clear_api_key\(&key_ref\)\.await\?;/);
  assert.match(method, /Ok\(self\.list_custom_providers\(\)\.await\)/);
  assert.doesNotMatch(method, /delete_custom_provider|guard\.retain|custom_providers\.write/);
  const host = read('src-tauri/src/lib.rs');
  assert.match(host, /async fn clear_custom_provider_key[\s\S]{0,500}clear_custom_provider_key\(&id\)[\s\S]{0,220}invalidate_models_cache/);
  assert.match(host, /delete_custom_provider,\s+clear_custom_provider_key,/);
});

test('local speech key has its own clear action and preserves endpoint/model/voice while rolling back failed clears', () => {
  const speech = read('src/components/settings/SpeechTab.tsx');
  const start = speech.indexOf('data-testid="clear-speech-local-api-key"');
  assert.ok(start > 0 && start > speech.indexOf('value={speechConfig.localApiKey}'));
  const action = speech.slice(start);
  assert.match(action, /onClick=\{\(\) => void onClearLocalSpeechKey\(\)\}/);
  assert.match(action, />\s*清空密钥\s*</);
  const settings = read('src/components/SettingsView.tsx');
  const handlerStart = settings.indexOf('const handleClearLocalSpeechKey');
  const handler = settings.slice(handlerStart, settings.indexOf('const handleDeepSeekOAuth', handlerStart));
  assert.match(handler, /updateSpeechConfigPartial\(\{ localApiKey: '' \}\)/);
  assert.doesNotMatch(handler, /localAsrUrl|localTtsUrl|ttsVoice|localTtsModel|localAsrModel/);
  assert.match(settings, /onClearLocalSpeechKey=\{handleClearLocalSpeechKey\}/);
  const actions = read('src/store/actions/speechActions.ts');
  assert.match(actions, /const previous = get\(\)\.speechConfig;[\s\S]{0,350}await api\.updateSpeechConfig\(next\);[\s\S]{0,500}if \(get\(\)\.speechConfig === next\) set\(\{ speechConfig: previous \}\);/);
});
