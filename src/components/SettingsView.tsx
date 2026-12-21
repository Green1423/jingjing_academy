import React, { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { listen } from '@tauri-apps/api/event';
import * as Dialog from '@radix-ui/react-dialog';
import { useAcademyStore } from '@/store/useAcademyStore';
import * as api from '@/api/kernel';
import type { CustomProviderConfig } from '@/types/models';
import { AccountTab } from './settings/AccountTab';
import { AboutTab } from './settings/AboutTab';
import { AppearanceTab } from './settings/AppearanceTab';
import { usePresence } from '@/utils/motion';
import { ModelTab } from './settings/ModelTab';
import { SettingsHeader } from './settings/SettingsHeader';
import { SettingsNav } from './settings/SettingsNav';
import { SpeechTab } from './settings/SpeechTab';
import { StudyTab } from './settings/StudyTab';
import type { SettingsTab } from './settings/types';

export const SettingsView: React.FC = () => {
  const { settingsOpen,
    setSettingsOpen,
    auth,
    customProviders,
    refreshAuth,
    saveCustomProvider,
    removeCustomProvider,
    config,
    models,
    modelsRefreshing,
    refreshModels,
    updateConfigPartial,
    setModelAndEffort,
    uiMode,
    seedColor,
    setTheme,
    motionPreference,
    setMotionPreference,
    docPaperTheme,
    docPaperPattern,
    setPaperBackground,
    vaultPath,
    skills,
    speechConfig,
    speechCacheStats,
    updateSpeechConfigPartial,
    clearSpeechCacheNow,
    speakText,
    showToast, } = useAcademyStore(
    useShallow((s) => ({ settingsOpen: s.settingsOpen, setSettingsOpen: s.setSettingsOpen, auth: s.auth, customProviders: s.customProviders, refreshAuth: s.refreshAuth, saveCustomProvider: s.saveCustomProvider, removeCustomProvider: s.removeCustomProvider, config: s.config, models: s.models, modelsRefreshing: s.modelsRefreshing, refreshModels: s.refreshModels, updateConfigPartial: s.updateConfigPartial, setModelAndEffort: s.setModelAndEffort, uiMode: s.uiMode, seedColor: s.seedColor, setTheme: s.setTheme, motionPreference: s.motionPreference, setMotionPreference: s.setMotionPreference, docPaperTheme: s.doc.paperTheme, docPaperPattern: s.doc.paperPattern, setPaperBackground: s.setPaperBackground, vaultPath: s.vaultPath, skills: s.skills, speechConfig: s.speechConfig, speechCacheStats: s.speechCacheStats, updateSpeechConfigPartial: s.updateSpeechConfigPartial, clearSpeechCacheNow: s.clearSpeechCacheNow, speakText: s.speakText, showToast: s.showToast })),
  );
  const settingsPresence = usePresence(settingsOpen, 140);

  const [tab, setTab] = useState<SettingsTab>('model');
  const [editingProviderId, setEditingProviderId] = useState<string | null>(null);
  const [addingProvider, setAddingProvider] = useState(false);

  const [dsKeyInput, setDsKeyInput] = useState('');
  const [ocKeyInput, setOcKeyInput] = useState('');
  const [anysearchKeyInput, setAnysearchKeyInput] = useState('');
  const [ocUrlInput, setOcUrlInput] = useState(
    auth?.opencodeGoBaseUrl ?? 'https://opencode.ai/zen/go/v1',
  );

  // Add / Edit custom provider form state
  const [cpName, setCpName] = useState('');
  const [cpProtocol, setCpProtocol] = useState<'open-ai-completions' | 'anthropic-messages'>(
    'open-ai-completions',
  );
  const [cpBaseUrl, setCpBaseUrl] = useState('');
  const [cpModelsText, setCpModelsText] = useState('');
  const [cpApiKey, setCpApiKey] = useState('');

  const [busy, setBusy] = useState<string | null>(null);
  const [oauthWaiting, setOauthWaiting] = useState(false);

  // Sync OpenCode Go Base URL whenever auth status refreshes
  useEffect(() => {
    if (auth?.opencodeGoBaseUrl) {
      setOcUrlInput(auth.opencodeGoBaseUrl);
    }
  }, [auth?.opencodeGoBaseUrl]);

  // Listen for live OAuth completion / error events from Rust backend
  useEffect(() => {
    if (!settingsOpen || !api.isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void listen<{ ok: boolean; message: string }>('auth-status-changed', (ev) => {
      setOauthWaiting(false);
      void refreshAuth();
      if (ev.payload?.message) {
        showToast(ev.payload.message);
      }
    }).then((fn) => {
      // The settings dialog can close before `listen` resolves. Registering a
      // late listener after unmount was a permanent event bridge leak.
      if (disposed) fn();
      else unlisten = fn;
    }).catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
      unlisten = null;
    };
  }, [settingsOpen, refreshAuth, showToast]);

  if (!settingsPresence.mounted) return null;

  const openCustomEditor = (cp: CustomProviderConfig) => {
    setAddingProvider(false);
    if (editingProviderId === cp.id) {
      setEditingProviderId(null);
      return;
    }
    setEditingProviderId(cp.id);
    setCpName(cp.name);
    setCpProtocol(cp.protocol);
    setCpBaseUrl(cp.baseUrl);
    setCpModelsText(cp.models.join(', '));
    setCpApiKey('');
  };

  const openAddProvider = () => {
    setEditingProviderId(null);
    setAddingProvider(true);
    setCpName('');
    setCpProtocol('open-ai-completions');
    setCpBaseUrl('https://api.openai.com/v1');
    setCpModelsText('');
    setCpApiKey('');
  };

  const handleProbeCustomModels = async (existingId?: string) => {
    const cleanUrl = cpBaseUrl.trim();
    if (!cleanUrl) {
      showToast('请先填写 Base URL');
      return;
    }
    setBusy(`probe-${existingId ?? 'new'}`);
    try {
      const found = await api.probeProviderModels({
        protocol: cpProtocol,
        baseUrl: cleanUrl,
        apiKey: cpApiKey.trim() || undefined,
        providerId: existingId,
      });
      if (found.length === 0) {
        showToast('接口返回 0 个可用对话模型，可手动填入模型 ID');
        return;
      }
      setCpModelsText(found.map((m) => m.id).join(', '));
      const withReasoning = found.filter((m) => (m.supportedEfforts?.length ?? 0) > 1).length;
      showToast(
        `已从 API 获取 ${found.length} 个模型（其中 ${withReasoning} 个支持调节思考强度）`,
      );
    } catch (e) {
      showToast(`拉取模型列表失败：${String(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const handleSaveCustomProvider = async (existingId?: string) => {
    const cleanName = cpName.trim();
    const cleanUrl = cpBaseUrl.trim();
    const parsedModels = cpModelsText
      .split(/[\n,，]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!cleanName || !cleanUrl) {
      showToast('请填写提供商名称和 Base URL（模型列表留空将自动从 /models API 拉取）');
      return;
    }
    const id =
      existingId ??
      `custom-${cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || Date.now().toString(36)}`;
    setBusy(`cp-${id}`);
    try {
      await saveCustomProvider(
        {
          id,
          name: cleanName,
          protocol: cpProtocol,
          baseUrl: cleanUrl,
          models: parsedModels,
          apiKeyConfigured: Boolean(cpApiKey.trim()),
        },
        cpApiKey.trim() || undefined,
      );
      setAddingProvider(false);
      setEditingProviderId(null);
      setCpApiKey('');
      showToast(`已保存模型提供商「${cleanName}」并从 API 同步模型列表`);
    } catch (e) {
      showToast(`保存提供商失败：${String(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteCustomProvider = async (cp: CustomProviderConfig) => {
    setBusy(`del-${cp.id}`);
    try {
      await removeCustomProvider(cp.id);
      setEditingProviderId(null);
      showToast(`已移除模型提供商「${cp.name}」`);
    } catch (e) {
      showToast(`移除失败：${String(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const handleClearCustomProviderKey = async (cp: CustomProviderConfig) => {
    setBusy(`clear-cp-key-${cp.id}`);
    try {
      await api.clearCustomProviderKey(cp.id);
      setCpApiKey('');
      await refreshAuth();
      showToast(`已清空「${cp.name}」的 API 密钥，提供商配置保留`);
    } catch (e) {
      showToast(`清空密钥失败：${String(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const handleClearLocalSpeechKey = async () => {
    setBusy('clear-local-speech-api-key');
    try {
      await updateSpeechConfigPartial({ localApiKey: '' });
      showToast('已清空本地语音 API 密钥');
    } catch (e) {
      showToast(`清空密钥失败：${String(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const handleDeepSeekOAuth = async () => {
    setBusy('oauth');
    setOauthWaiting(true);
    try {
      const info = await api.startDeepSeekSignIn();
      showToast(`已在浏览器打开 DeepSeek 授权页，完成后将自动刷新登录态（回调 ${info.redirectUri}）`);
    } catch (e) {
      setOauthWaiting(false);
      showToast(`发起登录失败：${String(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const handleCancelOAuth = async () => {
    try {
      await api.cancelDeepSeekSignIn();
      setOauthWaiting(false);
      await refreshAuth();
      showToast('已取消 DeepSeek 登录授权');
    } catch (e) {
      showToast(`取消失败：${String(e)}`);
    }
  };

  const handleSignOutAccount = async () => {
    await api.signOutDeepSeek();
    await refreshAuth();
    showToast('已退出 DeepSeek 账号');
  };

  const handleSignOutModelAccount = async () => {
    await api.signOutDeepSeek();
    await refreshAuth();
    setEditingProviderId(null);
    showToast('已退出 DeepSeek 账号');
  };

  const handleRefreshAuthStatus = async () => {
    await refreshAuth();
    showToast('已刷新账号与凭据状态');
  };

  const handleSetDshCompat = async (checked: boolean) => {
    await api.setDshCompat(checked);
    await refreshAuth();
    showToast(checked ? '已开启 ~/.dsh 凭据兼容读取' : '已关闭 ~/.dsh 凭据兼容读取');
  };

  const handleCommitOpenCodeBaseUrl = (url: string) => {
    void api.setOpenCodeBaseUrl(url);
  };

  const handleClearKey = async (refName: string) => {
    setBusy(`clear-${refName}`);
    try {
      await api.setApiKey(refName, '');
      if (refName === 'DEEPSEEK_API_KEY') setDsKeyInput('');
      if (refName === 'OPENCODE_API_KEY') setOcKeyInput('');
      if (refName === 'ANYSEARCH_API_KEY') setAnysearchKeyInput('');
      await refreshAuth();
      showToast(`已清空 ${refName}，应用将不再使用该密钥（不修改外部只读来源）`);
    } catch (e) {
      showToast(`清除失败：${String(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const handleSaveKey = async (refName: string, val: string) => {
    setBusy(refName);
    try {
      await api.setApiKey(refName, val);
      await refreshAuth();
      showToast(`已加密保存 ${refName} 到系统安全库`);
      if (refName === 'DEEPSEEK_API_KEY') setDsKeyInput('');
      if (refName === 'OPENCODE_API_KEY') setOcKeyInput('');
      if (refName === 'ANYSEARCH_API_KEY') setAnysearchKeyInput('');
    } catch (e) {
      showToast(`保存失败：${String(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const handleTestWebSearch = async (mode?: string) => {
    setBusy('test-web-search');
    try {
      const msg = await api.testWebSearch(mode ?? config.webSearchProvider ?? 'auto');
      showToast(msg);
    } catch (e) {
      showToast(`联网搜索测试失败：${String(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const handleTest = async (provider: string) => {
    setBusy(`test-${provider}`);
    try {
      const msg = await api.testProviderConnection(provider);
      showToast(`${provider}: ${msg}`);
    } catch (e) {
      showToast(`${provider} 连接失败：${String(e)}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog.Root open={settingsOpen} onOpenChange={setSettingsOpen}>
        <Dialog.Portal forceMount>
          <Dialog.Overlay className="jj-overlay fixed inset-0 bg-[var(--md-sys-color-scrim)]/60 z-50" />
          <Dialog.Content data-slot="dialog-content" forceMount className="jj-dialog-content fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[min(860px,96vw)] h-[min(640px,90dvh)] rounded-3xl bg-[var(--md-sys-color-surface)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl flex flex-col overflow-hidden">
          <SettingsHeader vaultPath={vaultPath} onClose={() => setSettingsOpen(false)} />

          {/* Body: Left Category Nav + Right Content Pane */}
          <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
            <SettingsNav tab={tab} onSelectTab={setTab} />

            {/* Right Pane */}
            <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-4">
              {tab === 'account' && (
                <AccountTab
                  auth={auth}
                  busy={busy}
                  oauthWaiting={oauthWaiting}
                  onStartOAuth={handleDeepSeekOAuth}
                  onCancelOAuth={handleCancelOAuth}
                  onSignOut={handleSignOutAccount}
                  onRefreshStatus={handleRefreshAuthStatus}
                  onTest={handleTest}
                  onSetDshCompat={handleSetDshCompat}
                  onOpenModelTab={() => setTab('model')}
                />
              )}

              {tab === 'model' && (
                <ModelTab
                  auth={auth}
                  busy={busy}
                  customProviders={customProviders}
                  models={models}
                  modelsRefreshing={modelsRefreshing}
                  config={config}
                  editingProviderId={editingProviderId}
                  setEditingProviderId={setEditingProviderId}
                  addingProvider={addingProvider}
                  setAddingProvider={setAddingProvider}
                  dsKeyInput={dsKeyInput}
                  setDsKeyInput={setDsKeyInput}
                  ocKeyInput={ocKeyInput}
                  setOcKeyInput={setOcKeyInput}
                  ocUrlInput={ocUrlInput}
                  setOcUrlInput={setOcUrlInput}
                  cpName={cpName}
                  setCpName={setCpName}
                  cpProtocol={cpProtocol}
                  setCpProtocol={setCpProtocol}
                  cpBaseUrl={cpBaseUrl}
                  setCpBaseUrl={setCpBaseUrl}
                  cpModelsText={cpModelsText}
                  setCpModelsText={setCpModelsText}
                  cpApiKey={cpApiKey}
                  setCpApiKey={setCpApiKey}
                  onOpenCustomEditor={openCustomEditor}
                  onOpenAddProvider={openAddProvider}
                  onProbeCustomModels={handleProbeCustomModels}
                  onSaveCustomProvider={handleSaveCustomProvider}
                  onDeleteCustomProvider={handleDeleteCustomProvider}
                  onClearCustomProviderKey={handleClearCustomProviderKey}
                  onStartOAuth={handleDeepSeekOAuth}
                  onSignOut={handleSignOutModelAccount}
                  onSaveKey={handleSaveKey}
                  onClearKey={handleClearKey}
                  onTest={handleTest}
                  onCommitOpenCodeBaseUrl={handleCommitOpenCodeBaseUrl}
                  refreshModels={refreshModels}
                  setModelAndEffort={setModelAndEffort}
                  updateConfigPartial={updateConfigPartial}
                />
              )}

              {tab === 'speech' && (
                <SpeechTab
                  busy={busy}
                  speechConfig={speechConfig}
                  speechCacheStats={speechCacheStats}
                  updateSpeechConfigPartial={updateSpeechConfigPartial}
                  clearSpeechCacheNow={clearSpeechCacheNow}
                  speakText={speakText}
                  config={config}
                  models={models}
                  customProviders={customProviders}
                  modelsRefreshing={modelsRefreshing}
                  refreshModels={refreshModels}
                  updateConfigPartial={updateConfigPartial}
                  onClearLocalSpeechKey={handleClearLocalSpeechKey}
                />
              )}

              {tab === 'appearance' && (
                <AppearanceTab
                  uiMode={uiMode}
                  seedColor={seedColor}
                  setTheme={setTheme}
                  motionPreference={motionPreference}
                  setMotionPreference={setMotionPreference}
                  paperTheme={docPaperTheme}
                  paperPattern={docPaperPattern}
                  setPaperBackground={setPaperBackground}
                />
              )}

              {tab === 'study' && (
                <StudyTab
                  config={config}
                  updateConfigPartial={updateConfigPartial}
                  busy={busy}
                  onTestWebSearch={handleTestWebSearch}
                  anysearchKeyInput={anysearchKeyInput}
                  setAnysearchKeyInput={setAnysearchKeyInput}
                  onSaveKey={handleSaveKey}
                  onClearKey={handleClearKey}
                  vaultPath={vaultPath}
                  skills={skills}
                />
              )}
              {tab === 'about' && <AboutTab vaultPath={vaultPath} />}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
