import React, { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import * as Dialog from '@radix-ui/react-dialog';
import * as Switch from '@radix-ui/react-switch';
import {
  AudioLines,
  Check,
  Cpu,
  Database,
  FolderOpen,
  GraduationCap,
  KeyRound,
  LogIn,
  LogOut,
  Mic,
  Palette,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCircle2,
  Volume2,
  X,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { M3_SEED_PRESETS } from '@/theme/m3Theme';
import * as api from '@/api/kernel';
import type {
  CustomProviderConfig,
  PaperPattern,
  PaperTheme,
  SpeechProviderKind,
} from '@/types/models';
import {
  EFFORT_FULL_LABELS,
  ReasoningEffortSlider,
  formatContextWindow,
  getModelSupportedEfforts,
} from '@/components/ReasoningEffortSlider';
import { cleanModelDisplayName } from '@/components/ModelAndEffortControls';

type SettingsTab = 'account' | 'model' | 'speech' | 'appearance' | 'study';

const NAV_ITEMS: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
  { id: 'account', label: '账号与认证', icon: <UserCircle2 className="w-4 h-4" /> },
  { id: 'model', label: '模型', icon: <Cpu className="w-4 h-4" /> },
  { id: 'speech', label: '语音与缓存', icon: <AudioLines className="w-4 h-4" /> },
  { id: 'appearance', label: '通用与外观', icon: <Palette className="w-4 h-4" /> },
  { id: 'study', label: '伴学与技能', icon: <GraduationCap className="w-4 h-4" /> },
];

const PROVIDER_PRESETS = [
  {
    label: 'OpenAI 兼容',
    name: 'OpenAI Compatible',
    protocol: 'open-ai-completions' as const,
    baseUrl: 'https://api.openai.com/v1',
    models: 'gpt-4o, gpt-4o-mini',
  },
  {
    label: 'Anthropic 兼容',
    name: 'Anthropic Compatible',
    protocol: 'anthropic-messages' as const,
    baseUrl: 'https://api.anthropic.com',
    models: 'claude-sonnet-4-5',
  },
  {
    label: '本地 Ollama / vLLM',
    name: 'Local Ollama',
    protocol: 'open-ai-completions' as const,
    baseUrl: 'http://127.0.0.1:11434/v1',
    models: 'qwen2.5:14b, deepseek-r1:14b',
  },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const SettingsView: React.FC = () => {
  const {
    settingsOpen,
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
    doc,
    setPaperBackground,
    vaultPath,
    skills,
    speechConfig,
    speechCacheStats,
    updateSpeechConfigPartial,
    clearSpeechCacheNow,
    speakText,
    showToast,
  } = useAcademyStore();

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
    let unlisten: (() => void) | null = null;
    void listen<{ ok: boolean; message: string }>('auth-status-changed', (ev) => {
      setOauthWaiting(false);
      void refreshAuth();
      if (ev.payload?.message) {
        showToast(ev.payload.message);
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, [settingsOpen, refreshAuth, showToast]);

  if (!settingsOpen) return null;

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

  const handleClearKey = async (refName: string) => {
    setBusy(`clear-${refName}`);
    try {
      await api.setApiKey(refName, '');
      await refreshAuth();
      showToast(`已清除本地保存的 ${refName}`);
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

  const deepseekModels = models.filter((m) => m.provider === 'deepseek-official');
  const opencodeModels = models.filter((m) => m.provider === 'opencode-go');
  const customModelGroups = customProviders
    .map((cp) => ({
      id: cp.id,
      label: cp.name,
      list: models.filter((m) => m.provider === cp.id),
    }))
    .filter((g) => g.list.length > 0);

  return (
    <Dialog.Root open={settingsOpen} onOpenChange={setSettingsOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[min(860px,96vw)] h-[min(640px,90dvh)] rounded-3xl bg-[var(--md-sys-color-surface)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl flex flex-col overflow-hidden">
          {/* Clean Header matching reference */}
          <div className="px-5 py-3.5 border-b border-[var(--md-sys-color-outline-variant)] flex items-center justify-between gap-2 shrink-0">
            <Dialog.Title className="text-[15.5px] font-semibold">设置</Dialog.Title>
            <div className="flex items-center gap-2">
              {vaultPath && (
                <span
                  title={vaultPath}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)] max-w-[260px] truncate"
                >
                  <FolderOpen className="w-3 h-3 shrink-0" />
                  <span className="truncate">{vaultPath}</span>
                </span>
              )}
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                title="关闭设置"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Body: Left Category Nav + Right Content Pane */}
          <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
            {/* Sidebar Navigation */}
            <nav className="no-print flex md:flex-col w-full md:w-48 shrink-0 p-2 md:p-3 gap-1 overflow-x-auto md:overflow-x-hidden md:overflow-y-auto border-b md:border-b-0 md:border-r border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/40">
              {NAV_ITEMS.map((item) => {
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] font-medium'
                        : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container)] hover:text-[var(--md-sys-color-on-surface)]'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Right Pane */}
            <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-4">
              {tab === 'account' && (
                <>
                  {/* DeepSeek Account Card */}
                  <div className="p-4 md:p-5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] space-y-3.5">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-semibold">DeepSeek 账号</h3>
                          {auth?.deepseekAccountSignedIn ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                              已登录
                            </span>
                          ) : oauthWaiting || auth?.oauthInProgress ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] bg-amber-500/15 text-amber-300 border border-amber-500/30 animate-pulse">
                              等待浏览器授权...
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] bg-white/5 text-[var(--md-sys-color-on-surface-variant)]">
                              未登录
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-1">
                          {auth?.deepseekAccountSignedIn
                            ? `${auth.deepseekAccountName ? `${auth.deepseekAccountName} · ` : ''}${auth.deepseekAccountEmail ?? 'DeepSeek 账号授权有效'}（来源：${auth.deepseekAccountSource === 'dsh-compat' ? '~/.dsh 兼容读取' : auth.storageBackend}）`
                            : '使用本地回环 PKCE 授权流登录（x-dsh-auth-token）'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)]">
                          <ShieldCheck className="w-3 h-3" />
                          {auth?.storageBackend ?? 'OS Keychain'}
                        </span>
                        {auth?.deepseekAccountSignedIn ? (
                          <>
                            <button
                              type="button"
                              disabled={busy === 'test-deepseek-account'}
                              onClick={() => void handleTest('deepseek-account')}
                              className="px-3 py-1.5 rounded-full text-xs bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
                            >
                              {busy === 'test-deepseek-account' ? '测试中...' : '测试连接'}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await api.signOutDeepSeek();
                                await refreshAuth();
                                showToast('已退出 DeepSeek 账号');
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs bg-[var(--md-sys-color-surface-container-high)] hover:bg-red-500/20 hover:text-red-300"
                            >
                              <LogOut className="w-3.5 h-3.5" />
                              <span>退出登录</span>
                            </button>
                          </>
                        ) : oauthWaiting || auth?.oauthInProgress ? (
                          <button
                            type="button"
                            onClick={() => void handleCancelOAuth()}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-red-500/15 text-red-300 border border-red-500/30 hover:bg-red-500/25"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>取消授权</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy === 'oauth'}
                            onClick={() => void handleDeepSeekOAuth()}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
                          >
                            <LogIn className="w-3.5 h-3.5" />
                            <span>一键登录</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await refreshAuth();
                            showToast('已刷新账号与凭据状态');
                          }}
                          className="p-2 rounded-full bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
                          title="刷新登录态"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-3 border-t border-[var(--md-sys-color-outline-variant)]">
                      <div className="text-xs">
                        <span>只读读取 </span>
                        <code className="px-1.5 py-0.5 rounded bg-[var(--md-sys-color-surface-container)]">
                          ~/.dsh/.credentials.yaml
                        </code>
                        <span className="text-[var(--md-sys-color-on-surface-variant)]">
                          （免重复登录；退出后可重新开启以恢复）
                        </span>
                      </div>
                      <Switch.Root
                        checked={auth?.readDshCompat ?? true}
                        onCheckedChange={async (checked) => {
                          await api.setDshCompat(checked);
                          await refreshAuth();
                          showToast(checked ? '已开启 ~/.dsh 凭据兼容读取' : '已关闭 ~/.dsh 凭据兼容读取');
                        }}
                        className="w-10 h-6 rounded-full bg-[var(--md-sys-color-surface-container-highest)] data-[state=checked]:bg-[var(--md-sys-color-primary)] transition-colors relative shrink-0"
                      >
                        <Switch.Thumb className="block w-4 h-4 rounded-full bg-white translate-x-1 data-[state=checked]:translate-x-5 transition-transform" />
                      </Switch.Root>
                    </div>
                  </div>

                  {/* Shortcut to Model Providers */}
                  <div className="p-4 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium">API Key 与自定义模型提供商</div>
                      <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                        DeepSeek API、OpenCode Go 及其他兼容提供商已在「模型」页集中管理
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('model')}
                      className="px-3.5 py-1.5 rounded-xl text-xs font-medium border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] shrink-0"
                    >
                      前往模型页
                    </button>
                  </div>
                </>
              )}

              {tab === 'model' && (
                <>
                  {/* Clean Provider Cards matching reference design */}
                  <div className="space-y-3">
                    {/* 1. DeepSeek Account Row */}
                    <div className="rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] overflow-hidden">
                      <div className="px-5 py-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="text-[14.5px] font-semibold text-[var(--md-sys-color-on-surface)]">
                            DeepSeek 账号
                          </span>
                          {auth?.deepseekAccountSignedIn ? (
                            <span className="inline-flex items-center gap-1.5 text-[13px] text-emerald-400">
                              <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                              <span>已登录</span>
                              {auth.deepseekAccountEmail && (
                                <span className="text-xs text-[var(--md-sys-color-on-surface-variant)] hidden sm:inline">
                                  ({auth.deepseekAccountEmail})
                                </span>
                              )}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-[12.5px] text-[var(--md-sys-color-on-surface-variant)]">
                              <span className="w-2 h-2 rounded-full bg-white/20 shrink-0" />
                              <span>未登录</span>
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {!auth?.deepseekAccountSignedIn ? (
                            <button
                              type="button"
                              disabled={busy === 'oauth'}
                              onClick={() => void handleDeepSeekOAuth()}
                              className="px-3.5 py-1.5 rounded-xl text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90"
                            >
                              登录
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setEditingProviderId((cur) =>
                                  cur === 'deepseek-account' ? null : 'deepseek-account',
                                )
                              }
                              className="px-3.5 py-1.5 rounded-xl text-xs border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors"
                            >
                              {editingProviderId === 'deepseek-account' ? '收起' : '管理'}
                            </button>
                          )}
                        </div>
                      </div>
                      {editingProviderId === 'deepseek-account' && (
                        <div className="px-5 pb-4 pt-3 border-t border-[var(--md-sys-color-outline-variant)]/60 flex items-center justify-between flex-wrap gap-2 text-xs">
                          <span className="text-[var(--md-sys-color-on-surface-variant)]">
                            存储后端：{auth?.storageBackend ?? 'OS Keychain'} · 兼容 ~/.dsh
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busy === 'test-deepseek-account'}
                              onClick={() => void handleTest('deepseek-account')}
                              className="px-3 py-1.5 rounded-xl border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                            >
                              测试连接
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await api.signOutDeepSeek();
                                await refreshAuth();
                                setEditingProviderId(null);
                                showToast('已退出 DeepSeek 账号');
                              }}
                              className="px-3 py-1.5 rounded-xl border border-red-500/35 text-red-300 hover:bg-red-500/15"
                            >
                              退出登录
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 2. DeepSeek API Row */}
                    <div className="rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] overflow-hidden">
                      <div className="px-5 py-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="text-[14.5px] font-semibold text-[var(--md-sys-color-on-surface)]">
                            DeepSeek API
                          </span>
                          {auth?.deepseekApiKeyConfigured && (
                            <span
                              className="w-2 h-2 rounded-full bg-emerald-400 shrink-0"
                              title={`已配置 (${auth.deepseekApiKeySource})`}
                            />
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setEditingProviderId((cur) =>
                              cur === 'deepseek-api' ? null : 'deepseek-api',
                            )
                          }
                          className="px-3.5 py-1.5 rounded-xl text-xs border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors shrink-0"
                        >
                          {editingProviderId === 'deepseek-api' ? '收起' : '编辑'}
                        </button>
                      </div>
                      {editingProviderId === 'deepseek-api' && (
                        <div className="px-5 pb-4 pt-3 border-t border-[var(--md-sys-color-outline-variant)]/60 space-y-2.5">
                          <div className="text-[11.5px] text-[var(--md-sys-color-on-surface-variant)]">
                            {auth?.deepseekApiKeyConfigured
                              ? `当前状态：已配置（来源：${auth.deepseekApiKeySource}），留空不会覆盖原密钥`
                              : 'Anthropic Messages 协议 · 与账号令牌互斥回退'}
                          </div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <div className="flex-1 min-w-[200px] relative">
                              <KeyRound className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--md-sys-color-on-surface-variant)]" />
                              <input
                                type="password"
                                value={dsKeyInput}
                                onChange={(e) => setDsKeyInput(e.target.value)}
                                placeholder="输入 DEEPSEEK_API_KEY (sk-...)"
                                className="w-full pl-9 pr-3 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                              />
                            </div>
                            <button
                              type="button"
                              disabled={busy === 'DEEPSEEK_API_KEY' || !dsKeyInput.trim()}
                              onClick={() => void handleSaveKey('DEEPSEEK_API_KEY', dsKeyInput)}
                              className="px-3.5 py-2 rounded-xl text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-40"
                            >
                              保存
                            </button>
                            <button
                              type="button"
                              disabled={busy === 'test-deepseek-official'}
                              onClick={() => void handleTest('deepseek-official')}
                              className="px-3.5 py-2 rounded-xl text-xs border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                            >
                              测试
                            </button>
                            {auth?.deepseekApiKeyConfigured && auth.deepseekApiKeySource === 'keychain' && (
                              <button
                                type="button"
                                disabled={busy === 'clear-DEEPSEEK_API_KEY'}
                                onClick={() => void handleClearKey('DEEPSEEK_API_KEY')}
                                className="px-3 py-2 rounded-xl text-xs border border-red-500/35 text-red-300 hover:bg-red-500/15"
                              >
                                清除
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 3. OpenCode Go Row */}
                    <div className="rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] overflow-hidden">
                      <div className="px-5 py-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="text-[14.5px] font-semibold text-[var(--md-sys-color-on-surface)]">
                            OpenCode Go
                          </span>
                          {auth?.opencodeGoConfigured && (
                            <span
                              className="w-2 h-2 rounded-full bg-emerald-400 shrink-0"
                              title={`已配置 (${auth.opencodeGoSource})`}
                            />
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setEditingProviderId((cur) =>
                              cur === 'opencode-go' ? null : 'opencode-go',
                            )
                          }
                          className="px-3.5 py-1.5 rounded-xl text-xs border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors shrink-0"
                        >
                          {editingProviderId === 'opencode-go' ? '收起' : '编辑'}
                        </button>
                      </div>
                      {editingProviderId === 'opencode-go' && (
                        <div className="px-5 pb-4 pt-3 border-t border-[var(--md-sys-color-outline-variant)]/60 space-y-2.5">
                          <div className="text-[11.5px] text-[var(--md-sys-color-on-surface-variant)]">
                            按模型自动路由 Anthropic Messages / OpenAI Chat Completions 协议
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={ocUrlInput}
                              onChange={(e) => setOcUrlInput(e.target.value)}
                              onBlur={() => void api.setOpenCodeBaseUrl(ocUrlInput)}
                              placeholder="https://opencode.ai/zen/go/v1"
                              className="px-3 py-2 rounded-xl text-xs font-mono bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                            />
                            <div className="flex gap-2">
                              <input
                                type="password"
                                value={ocKeyInput}
                                onChange={(e) => setOcKeyInput(e.target.value)}
                                placeholder="输入 OPENCODE_API_KEY"
                                className="flex-1 min-w-0 px-3 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                              />
                              <button
                                type="button"
                                disabled={busy === 'OPENCODE_API_KEY' || !ocKeyInput.trim()}
                                onClick={() => void handleSaveKey('OPENCODE_API_KEY', ocKeyInput)}
                                className="px-3.5 py-2 rounded-xl text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] shrink-0 disabled:opacity-40"
                              >
                                保存
                              </button>
                              <button
                                type="button"
                                disabled={busy === 'test-opencode-go'}
                                onClick={() => void handleTest('opencode-go')}
                                className="px-3 py-2 rounded-xl text-xs border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] shrink-0"
                              >
                                测试
                              </button>
                              {auth?.opencodeGoConfigured && auth.opencodeGoSource === 'keychain' && (
                                <button
                                  type="button"
                                  disabled={busy === 'clear-OPENCODE_API_KEY'}
                                  onClick={() => void handleClearKey('OPENCODE_API_KEY')}
                                  className="px-3 py-2 rounded-xl text-xs border border-red-500/35 text-red-300 hover:bg-red-500/15 shrink-0"
                                >
                                  清除
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 4. User Custom Providers */}
                    {customProviders.map((cp) => {
                      const isEditing = editingProviderId === cp.id;
                      const cpLiveModels = models.filter((m) => m.provider === cp.id);
                      const cpHasApi = cpLiveModels.some((m) => m.fromApi);
                      const cpModelCount =
                        cpLiveModels.length > 0 ? cpLiveModels.length : cp.models.length;
                      return (
                        <div
                          key={cp.id}
                          className="rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] overflow-hidden"
                        >
                          <div className="px-5 py-4 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="text-[14.5px] font-semibold text-[var(--md-sys-color-on-surface)] truncate">
                                {cp.name}
                              </span>
                              {cp.apiKeyConfigured && (
                                <span
                                  className="w-2 h-2 rounded-full bg-emerald-400 shrink-0"
                                  title="已配置 API Key"
                                />
                              )}
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] shrink-0">
                                {cpModelCount > 0 ? `${cpModelCount} 个模型` : '自动从 API 获取'}
                                {cpHasApi ? ' · API' : ''}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => openCustomEditor(cp)}
                              className="px-3.5 py-1.5 rounded-xl text-xs border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors shrink-0"
                            >
                              {isEditing ? '收起' : '编辑'}
                            </button>
                          </div>
                          {isEditing && (
                            <div className="px-5 pb-4 pt-3 border-t border-[var(--md-sys-color-outline-variant)]/60 space-y-2.5 text-xs">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <input
                                  type="text"
                                  value={cpName}
                                  onChange={(e) => setCpName(e.target.value)}
                                  placeholder="提供商名称"
                                  className="px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                                />
                                <select
                                  value={cpProtocol}
                                  onChange={(e) =>
                                    setCpProtocol(
                                      e.target.value as 'open-ai-completions' | 'anthropic-messages',
                                    )
                                  }
                                  className="px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none"
                                >
                                  <option value="open-ai-completions">OpenAI Chat Completions</option>
                                  <option value="anthropic-messages">Anthropic Messages</option>
                                </select>
                              </div>
                              <input
                                type="text"
                                value={cpBaseUrl}
                                onChange={(e) => setCpBaseUrl(e.target.value)}
                                placeholder="Base URL（例如 https://api.openai.com/v1）"
                                className="w-full px-3 py-2 rounded-xl font-mono bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                              />
                              <input
                                type="password"
                                value={cpApiKey}
                                onChange={(e) => setCpApiKey(e.target.value)}
                                placeholder={
                                  cp.apiKeyConfigured
                                    ? '已配置 API Key（留空保持不变）'
                                    : '输入 API Key（本地模型无鉴权可填 local）'
                                }
                                className="w-full px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                              />
                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  value={cpModelsText}
                                  onChange={(e) => setCpModelsText(e.target.value)}
                                  placeholder="模型 ID 列表（可留空，自动通过 /models API 拉取）"
                                  className="flex-1 min-w-0 px-3 py-2 rounded-xl font-mono bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                                />
                                <button
                                  type="button"
                                  disabled={busy === `probe-${cp.id}`}
                                  onClick={() => void handleProbeCustomModels(cp.id)}
                                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] shrink-0 disabled:opacity-50"
                                  title="实时请求该提供商的 /models 接口获取模型与思考强度"
                                >
                                  <RefreshCw
                                    className={`w-3.5 h-3.5 ${busy === `probe-${cp.id}` ? 'animate-spin' : ''}`}
                                  />
                                  <span>拉取模型</span>
                                </button>
                              </div>
                              <div className="flex items-center justify-between pt-1">
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteCustomProvider(cp)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-red-300 border border-red-500/30 hover:bg-red-500/15"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>删除</span>
                                </button>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => void handleTest(cp.id)}
                                    className="px-3 py-1.5 rounded-xl border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                                  >
                                    测试
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy === `cp-${cp.id}`}
                                    onClick={() => void handleSaveCustomProvider(cp.id)}
                                    className="px-4 py-1.5 rounded-xl font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
                                  >
                                    保存修改
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* 5. Dashed "+ 添加模型提供商" Button or Inline Creator */}
                    {!addingProvider ? (
                      <button
                        type="button"
                        onClick={openAddProvider}
                        className="w-full py-4 rounded-2xl border border-dashed border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)]/70 hover:bg-[var(--md-sys-color-surface-container-low)] text-[14px] font-medium text-[var(--md-sys-color-on-surface)] flex items-center justify-center gap-2 transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                        <span>添加模型提供商</span>
                      </button>
                    ) : (
                      <div className="p-4 md:p-5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-primary)]/45 space-y-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold">添加自定义模型提供商</span>
                          <button
                            type="button"
                            onClick={() => setAddingProvider(false)}
                            className="p-1 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)]"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                            快速模板：
                          </span>
                          {PROVIDER_PRESETS.map((p) => (
                            <button
                              key={p.label}
                              type="button"
                              onClick={() => {
                                setCpName(p.name);
                                setCpProtocol(p.protocol);
                                setCpBaseUrl(p.baseUrl);
                                setCpModelsText(p.models);
                              }}
                              className="px-2.5 py-1 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)]"
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={cpName}
                            onChange={(e) => setCpName(e.target.value)}
                            placeholder="提供商名称（如 OpenRouter / 硅基流动）"
                            className="px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                          />
                          <select
                            value={cpProtocol}
                            onChange={(e) =>
                              setCpProtocol(
                                e.target.value as 'open-ai-completions' | 'anthropic-messages',
                              )
                            }
                            className="px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none"
                          >
                            <option value="open-ai-completions">OpenAI Chat Completions</option>
                            <option value="anthropic-messages">Anthropic Messages</option>
                          </select>
                        </div>
                        <input
                          type="text"
                          value={cpBaseUrl}
                          onChange={(e) => setCpBaseUrl(e.target.value)}
                          placeholder="Base URL（例如 https://api.openai.com/v1）"
                          className="w-full px-3 py-2 rounded-xl font-mono bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                        />
                        <input
                          type="password"
                          value={cpApiKey}
                          onChange={(e) => setCpApiKey(e.target.value)}
                          placeholder="API Key（将加密保存至系统钥匙串）"
                          className="w-full px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                        />
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={cpModelsText}
                            onChange={(e) => setCpModelsText(e.target.value)}
                            placeholder="模型 ID 列表（可留空，自动从 /models API 获取）"
                            className="flex-1 min-w-0 px-3 py-2 rounded-xl font-mono bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                          />
                          <button
                            type="button"
                            disabled={busy === 'probe-new'}
                            onClick={() => void handleProbeCustomModels()}
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] shrink-0 disabled:opacity-50"
                            title="实时请求该提供商的 /models 接口获取模型与思考强度"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${busy === 'probe-new' ? 'animate-spin' : ''}`}
                            />
                            <span>从 API 拉取</span>
                          </button>
                        </div>
                        <div className="flex justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setAddingProvider(false)}
                            className="px-3.5 py-1.5 rounded-xl border border-[var(--md-sys-color-outline-variant)]"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSaveCustomProvider()}
                            className="px-4 py-1.5 rounded-xl font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
                          >
                            添加提供商
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Default Active Model & Reasoning Effort */}
                  {(() => {
                    const activeModel = models.find(
                      (m) => m.provider === config.provider && m.id === config.model,
                    );
                    const activeEfforts = getModelSupportedEfforts(activeModel);
                    const ctxText = formatContextWindow(activeModel?.contextWindow);
                    const outText = formatContextWindow(activeModel?.maxOutputTokens);
                    return (
                      <div className="p-4 md:p-5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] space-y-4">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div>
                            <h3 className="text-sm font-semibold">当前默认模型</h3>
                            <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                              模型列表与各模型思考强度均通过各 Provider API 动态获取
                            </p>
                          </div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <button
                              type="button"
                              disabled={modelsRefreshing}
                              onClick={() => void refreshModels(true)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-50 transition-colors"
                              title="重新向已配置的 Provider 请求 /models 接口"
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 ${modelsRefreshing ? 'animate-spin' : ''}`}
                              />
                              <span>{modelsRefreshing ? '同步中...' : '从 API 刷新'}</span>
                            </button>
                            <select
                              value={`${config.provider}::${config.model}`}
                              onChange={(e) => {
                                const [prov, ...rest] = e.target.value.split('::');
                                const modelId = rest.join('::');
                                if (prov && modelId) {
                                  void setModelAndEffort(prov, modelId, config.reasoningEffort);
                                }
                              }}
                              className="px-3 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)] max-w-[260px]"
                            >
                              {[
                                {
                                  label: auth?.deepseekAccountSignedIn
                                    ? 'DeepSeek 账号'
                                    : auth?.deepseekApiKeyConfigured
                                      ? 'DeepSeek API'
                                      : 'DeepSeek 官方',
                                  list: deepseekModels,
                                },
                                { label: 'OpenCode Go', list: opencodeModels },
                                ...customModelGroups,
                              ].map(
                                (grp) =>
                                  grp.list.length > 0 && (
                                    <optgroup key={grp.label} label={grp.label}>
                                      {grp.list.map((m) => (
                                        <option
                                          key={`${m.provider}::${m.id}`}
                                          value={`${m.provider}::${m.id}`}
                                        >
                                          {cleanModelDisplayName(m, m.id)}
                                          {m.fromApi ? ' (API)' : ''}
                                        </option>
                                      ))}
                                    </optgroup>
                                  ),
                              )}
                            </select>
                          </div>
                        </div>

                        {activeModel && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span
                              className={`px-2 py-0.5 rounded-full font-medium ${
                                activeModel.fromApi
                                  ? 'bg-emerald-500/15 text-emerald-400'
                                  : 'bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)]'
                              }`}
                            >
                              {activeModel.fromApi ? 'Provider API 实时获取' : '离线预设（连接后自动同步）'}
                            </span>
                            {ctxText && (
                              <span className="px-2 py-0.5 rounded-full font-mono bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)]">
                                上下文 {ctxText}
                              </span>
                            )}
                            {outText && (
                              <span className="px-2 py-0.5 rounded-full font-mono bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)]">
                                输出 {outText}
                              </span>
                            )}
                            {activeModel.inputModalities && activeModel.inputModalities.length > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)]">
                                输入: {activeModel.inputModalities.join(' / ')}
                              </span>
                            )}
                            <span className="px-2 py-0.5 rounded-full font-mono bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)]">
                              思考档位: {activeEfforts.map((e) => EFFORT_FULL_LABELS[e]).join(' · ')}
                            </span>
                          </div>
                        )}

                        <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)]/60">
                          <ReasoningEffortSlider
                            label="默认推理等级 (Reasoning Effort)"
                            value={config.reasoningEffort}
                            supportedEfforts={activeEfforts}
                            fromApi={activeModel?.fromApi}
                            onChange={(ef) => void updateConfigPartial({ reasoningEffort: ef })}
                          />
                        </div>
                      </div>
                    );
                  })()}
                </>
              )}

              {tab === 'speech' && (
                <div className="p-4 md:p-5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] space-y-4">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <h3 className="text-sm font-semibold">语音识别 (ASR) / 语音合成 (TTS)</h3>
                      <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                        支持 Edge TTS（免费微软神经语音）、DeepSeek 官方工具 API 与本地 OpenAI 兼容端点，按 SHA-256 哈希缓存
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void speakText('你好呀，我是鲸鲸大学堂的小鲸鱼助教！')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>试听朗读</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container)] space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-medium">
                        <Mic className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
                        <span>语音识别 (ASR) 通道</span>
                      </div>
                      <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container-low)]">
                        {(
                          [
                            { id: 'deepseek-official', label: 'DeepSeek 官方' },
                            { id: 'local-api', label: '本地 API' },
                          ] as { id: SpeechProviderKind; label: string }[]
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => void updateSpeechConfigPartial({ asrProvider: opt.id })}
                            className={`py-1 rounded-full text-[11.5px] font-medium transition-colors ${
                              speechConfig.asrProvider === opt.id
                                ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                                : 'text-[var(--md-sys-color-on-surface-variant)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container)] space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-medium">
                        <Volume2 className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
                        <span>语音合成 (TTS) 通道</span>
                      </div>
                      <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container-low)]">
                        {(
                          [
                            { id: 'edge-tts', label: 'Edge TTS' },
                            { id: 'deepseek-official', label: 'DeepSeek 官方' },
                            { id: 'local-api', label: '本地 API' },
                          ] as { id: SpeechProviderKind; label: string }[]
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              void updateSpeechConfigPartial({
                                ttsProvider: opt.id,
                                ...(opt.id === 'edge-tts' && !speechConfig.ttsVoice.includes('Neural')
                                  ? { ttsVoice: 'zh-CN-XiaoxiaoNeural' }
                                  : opt.id === 'deepseek-official' && speechConfig.ttsVoice.includes('Neural')
                                    ? { ttsVoice: 'stella' }
                                    : {}),
                              })
                            }
                            className={`py-1 rounded-full text-[11px] font-medium transition-colors ${
                              speechConfig.ttsProvider === opt.id
                                ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                                : 'text-[var(--md-sys-color-on-surface-variant)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="text-xs font-medium">
                      {speechConfig.ttsProvider === 'edge-tts'
                        ? 'Edge Neural 音色'
                        : 'TTS 音色 (voice_id)'}
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {(speechConfig.ttsProvider === 'edge-tts'
                        ? ([
                            { id: 'zh-CN-XiaoxiaoNeural', label: '晓晓 · 温暖女声' },
                            { id: 'zh-CN-XiaoyiNeural', label: '晓伊 · 活泼女声' },
                            { id: 'zh-CN-YunxiNeural', label: '云希 · 阳光男声' },
                            { id: 'zh-CN-YunjianNeural', label: '云健 · 沉稳解说' },
                            { id: 'en-US-AriaNeural', label: 'Aria · 美式英语' },
                          ] as const)
                        : ([
                            { id: 'stella', label: 'Stella · 柔和女声' },
                            { id: 'tide', label: 'Tide · 清晰男声' },
                          ] as const)
                      ).map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => void updateSpeechConfigPartial({ ttsVoice: v.id })}
                          className={`px-3 py-1 rounded-full text-xs border transition-colors ${
                            speechConfig.ttsVoice === v.id
                              ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                              : 'border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)]'
                          }`}
                        >
                          {v.label}
                        </button>
                      ))}
                      <input
                        type="text"
                        value={speechConfig.ttsVoice}
                        onChange={(e) => void updateSpeechConfigPartial({ ttsVoice: e.target.value })}
                        placeholder="自定义音色名"
                        className="w-36 px-2.5 py-1 rounded-full text-xs font-mono bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                      />
                    </div>
                  </div>

                  {(speechConfig.asrProvider === 'local-api' ||
                    speechConfig.ttsProvider === 'local-api') && (
                    <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] space-y-2.5">
                      <div className="text-[11.5px] font-medium text-[var(--md-sys-color-primary)]">
                        本地兼容语音端点配置（Whisper / Kokoro / ChatTTS / FishSpeech 等）
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={speechConfig.localAsrUrl}
                          onChange={(e) =>
                            void updateSpeechConfigPartial({ localAsrUrl: e.target.value })
                          }
                          placeholder="本地 ASR URL"
                          className="px-3 py-1.5 rounded-xl text-xs font-mono bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                        />
                        <input
                          type="text"
                          value={speechConfig.localAsrModel}
                          onChange={(e) =>
                            void updateSpeechConfigPartial({ localAsrModel: e.target.value })
                          }
                          placeholder="本地 ASR 模型名"
                          className="px-3 py-1.5 rounded-xl text-xs font-mono bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                        />
                        <input
                          type="text"
                          value={speechConfig.localTtsUrl}
                          onChange={(e) =>
                            void updateSpeechConfigPartial({ localTtsUrl: e.target.value })
                          }
                          placeholder="本地 TTS URL"
                          className="px-3 py-1.5 rounded-xl text-xs font-mono bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                        />
                        <input
                          type="text"
                          value={speechConfig.localTtsModel}
                          onChange={(e) =>
                            void updateSpeechConfigPartial({ localTtsModel: e.target.value })
                          }
                          placeholder="本地 TTS 模型名"
                          className="px-3 py-1.5 rounded-xl text-xs font-mono bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                        />
                      </div>
                      <input
                        type="password"
                        value={speechConfig.localApiKey}
                        onChange={(e) =>
                          void updateSpeechConfigPartial({ localApiKey: e.target.value })
                        }
                        placeholder="可选：本地语音 API Bearer Token（无鉴权可留空）"
                        className="w-full px-3 py-1.5 rounded-xl text-xs bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                      />
                    </div>
                  )}

                  <div className="space-y-2.5 pt-2 border-t border-[var(--md-sys-color-outline-variant)]">
                    <div className="flex items-center justify-between">
                      <span className="text-xs">Step 讲解气泡出现时自动朗读</span>
                      <Switch.Root
                        checked={speechConfig.autoReadStepBubble}
                        onCheckedChange={(checked) =>
                          void updateSpeechConfigPartial({ autoReadStepBubble: checked })
                        }
                        className="w-10 h-6 rounded-full bg-[var(--md-sys-color-surface-container-highest)] data-[state=checked]:bg-[var(--md-sys-color-primary)] transition-colors relative shrink-0"
                      >
                        <Switch.Thumb className="block w-4 h-4 rounded-full bg-white translate-x-1 data-[state=checked]:translate-x-5 transition-transform" />
                      </Switch.Root>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs">启用 SHA-256 本地磁盘语音缓存（相同内容秒回）</span>
                      <Switch.Root
                        checked={speechConfig.cacheEnabled}
                        onCheckedChange={(checked) =>
                          void updateSpeechConfigPartial({ cacheEnabled: checked })
                        }
                        className="w-10 h-6 rounded-full bg-[var(--md-sys-color-surface-container-highest)] data-[state=checked]:bg-[var(--md-sys-color-primary)] transition-colors relative shrink-0"
                      >
                        <Switch.Thumb className="block w-4 h-4 rounded-full bg-white translate-x-1 data-[state=checked]:translate-x-5 transition-transform" />
                      </Switch.Root>
                    </div>

                    <div className="flex items-center justify-between flex-wrap gap-2 px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] text-xs">
                      <div className="flex items-center gap-2 text-[var(--md-sys-color-on-surface-variant)]">
                        <Database className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
                        <span>
                          当前缓存：ASR <strong className="text-[var(--md-sys-color-on-surface)]">{speechCacheStats.asrEntries}</strong> 条 · TTS{' '}
                          <strong className="text-[var(--md-sys-color-on-surface)]">{speechCacheStats.ttsEntries}</strong> 条 · 占用{' '}
                          <strong className="text-[var(--md-sys-color-on-surface)]">{formatBytes(speechCacheStats.totalBytes)}</strong>
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void clearSpeechCacheNow()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container-high)] hover:bg-red-500/20 hover:text-red-300 transition-colors"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>清空缓存</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {tab === 'appearance' && (
                <div className="p-4 md:p-5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] space-y-5">
                  <div>
                    <h3 className="text-sm font-semibold">Material You 配色与界面外壳</h3>
                    <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                      基于系统种子色自动生成深/浅色 Material Design 3 色阶
                    </p>
                  </div>

                  <div className="flex items-center justify-between flex-wrap gap-3">
                    <div className="flex items-center gap-2.5">
                      {M3_SEED_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setTheme(preset.hex, uiMode)}
                          title={preset.label}
                          style={{ backgroundColor: preset.hex }}
                          className={`w-7 h-7 rounded-full flex items-center justify-center transition-transform ${
                            seedColor === preset.hex ? 'ring-2 ring-offset-2 ring-white scale-110' : ''
                          }`}
                        >
                          {seedColor === preset.hex && <Check className="w-3.5 h-3.5 text-white" />}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container)]">
                      {(['dark', 'light'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setTheme(seedColor, mode)}
                          className={`px-3 py-1 rounded-full text-xs font-medium ${
                            uiMode === mode
                              ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                              : 'text-[var(--md-sys-color-on-surface-variant)]'
                          }`}
                        >
                          {mode === 'dark' ? '深色外壳' : '浅色外壳'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="pt-4 border-t border-[var(--md-sys-color-outline-variant)] space-y-3">
                    <div className="text-xs font-medium">当前笔记本默认画布纸纹</div>
                    <div className="flex items-center gap-2 flex-wrap">
                      {(['dark', 'light'] as PaperTheme[]).map((pt) => (
                        <button
                          key={pt}
                          type="button"
                          onClick={() => setPaperBackground(pt, doc.paperPattern)}
                          className={`px-3 py-1 rounded-full text-xs border ${
                            doc.paperTheme === pt
                              ? 'border-[var(--md-sys-color-tertiary)] text-[var(--md-sys-color-tertiary)]'
                              : 'border-[var(--md-sys-color-outline-variant)]'
                          }`}
                        >
                          {pt === 'light' ? '浅色纸面' : '深色纸面'}
                        </button>
                      ))}
                      {(
                        [
                          { id: 'blank', label: '空白' },
                          { id: 'lined', label: '横线' },
                          { id: 'grid', label: '网格' },
                          { id: 'dot', label: '点阵' },
                        ] as { id: PaperPattern; label: string }[]
                      ).map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setPaperBackground(doc.paperTheme, p.id)}
                          className={`px-3 py-1 rounded-full text-xs border ${
                            doc.paperPattern === p.id
                              ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                              : 'border-[var(--md-sys-color-outline-variant)]'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {tab === 'study' && (
                <div className="p-4 md:p-5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-xs space-y-0.5">
                      <div className="font-semibold text-sm">Step 引擎 · 1 步静默预取</div>
                      <div className="text-[var(--md-sys-color-on-surface-variant)]">
                        阅读当前 Step 时后台准备下一步；若修改画布或分支追问自动作废重写
                      </div>
                    </div>
                    <Switch.Root
                      checked={config.prefetchNextStep}
                      onCheckedChange={(checked) =>
                        void updateConfigPartial({ prefetchNextStep: checked })
                      }
                      className="w-10 h-6 rounded-full bg-[var(--md-sys-color-surface-container-highest)] data-[state=checked]:bg-[var(--md-sys-color-primary)] transition-colors relative shrink-0"
                    >
                      <Switch.Thumb className="block w-4 h-4 rounded-full bg-white translate-x-1 data-[state=checked]:translate-x-5 transition-transform" />
                    </Switch.Root>
                  </div>

                  <div className="flex items-center justify-between flex-wrap gap-2 pt-3 border-t border-[var(--md-sys-color-outline-variant)]">
                    <span className="text-xs font-medium">AI 伴学主动度</span>
                    <div className="flex items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container)]">
                      {(
                        [
                          { id: 'silent', label: '静默专注' },
                          { id: 'gentle', label: '温和建议' },
                          { id: 'exam', label: '考前督学' },
                        ] as const
                      ).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => void updateConfigPartial({ proactivity: item.id })}
                          className={`px-3 py-1 rounded-full text-xs ${
                            config.proactivity === item.id
                              ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] font-medium'
                              : 'text-[var(--md-sys-color-on-surface-variant)]'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="text-xs space-y-0.5">
                        <div className="font-semibold text-sm">联网搜索与网页抓取 (AnySearch / DeepSeek)</div>
                        <div className="text-[var(--md-sys-color-on-surface-variant)]">
                          支持 AnySearch 免费匿名搜索（无需 API Key），即使使用 OpenCode Go 或自定义模型也可随时联网检索
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy === 'test-web-search'}
                        onClick={() => void handleTestWebSearch()}
                        className="px-3 py-1.5 rounded-full text-xs border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-50 shrink-0"
                      >
                        {busy === 'test-web-search' ? '测试中...' : '测试搜索'}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[var(--md-sys-color-surface-container)]">
                      {(
                        [
                          { id: 'auto', label: '自动（匿名兜底）' },
                          { id: 'anysearch', label: 'AnySearch 匿名' },
                          { id: 'deepseek-official', label: 'DeepSeek 官方' },
                        ] as const
                      ).map((opt) => {
                        const active = (config.webSearchProvider ?? 'auto') === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => void updateConfigPartial({ webSearchProvider: opt.id })}
                            className={`py-1.5 px-2.5 rounded-xl text-xs transition-colors ${
                              active
                                ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] font-medium'
                                : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    {(config.webSearchProvider ?? 'auto') !== 'deepseek-official' && (
                      <div className="flex gap-2">
                        <input
                          type="password"
                          value={anysearchKeyInput}
                          onChange={(e) => setAnysearchKeyInput(e.target.value)}
                          placeholder="选填 ANYSEARCH_API_KEY（留空即使用 AnySearch 免费匿名搜索）"
                          className="flex-1 min-w-0 px-3 py-1.5 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                        />
                        <button
                          type="button"
                          disabled={busy === 'ANYSEARCH_API_KEY' || !anysearchKeyInput.trim()}
                          onClick={() => void handleSaveKey('ANYSEARCH_API_KEY', anysearchKeyInput)}
                          className="px-3 py-1.5 rounded-xl text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] shrink-0 disabled:opacity-40"
                        >
                          保存
                        </button>
                        <button
                          type="button"
                          disabled={busy === 'clear-ANYSEARCH_API_KEY'}
                          onClick={() => void handleClearKey('ANYSEARCH_API_KEY')}
                          className="px-2.5 py-1.5 rounded-xl text-xs border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] shrink-0"
                          title="清除已保存 Key，切回匿名模式"
                        >
                          恢复匿名
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] text-xs space-y-2">
                    <div className="flex items-center gap-2 text-[var(--md-sys-color-on-surface-variant)]">
                      <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                      <span className="shrink-0">本地开放 Vault：</span>
                      <code className="truncate text-[var(--md-sys-color-on-surface)]">
                        {vaultPath || '浏览器预览模式'}
                      </code>
                    </div>
                    <div>
                      <div className="text-[var(--md-sys-color-on-surface-variant)] mb-1.5">
                        已加载 Skill 技能（{skills.length} 项）：
                      </div>
                      {skills.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {skills.map((s) => (
                            <span
                              key={s.name}
                              className="px-2.5 py-0.5 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]"
                            >
                              {s.name}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-[var(--md-sys-color-on-surface-variant)]">
                          暂无（可放入 ~/.dsh/skills/ 或 ~/.agents/skills/）
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
