import type { Dispatch, FC, SetStateAction } from 'react';
import { KeyRound } from 'lucide-react';
import type { AuthStatusView } from '@/types/models';

export interface BuiltInProvidersSectionProps {
  auth: AuthStatusView | null;
  busy: ReadonlySet<string>;
  editingProviderId: string | null;
  setEditingProviderId: Dispatch<SetStateAction<string | null>>;
  dsKeyInput: string;
  setDsKeyInput: Dispatch<SetStateAction<string>>;
  ocKeyInput: string;
  setOcKeyInput: Dispatch<SetStateAction<string>>;
  ocUrlInput: string;
  setOcUrlInput: Dispatch<SetStateAction<string>>;
  onStartOAuth: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSaveKey: (refName: string, val: string) => Promise<void>;
  onClearKey: (refName: string) => Promise<void>;
  onTest: (provider: string) => Promise<void>;
  onCommitOpenCodeBaseUrl: (url: string) => void;
}

export const BuiltInProvidersSection: FC<BuiltInProvidersSectionProps> = ({
  auth,
  busy,
  editingProviderId,
  setEditingProviderId,
  dsKeyInput,
  setDsKeyInput,
  ocKeyInput,
  setOcKeyInput,
  ocUrlInput,
  setOcUrlInput,
  onStartOAuth,
  onSignOut,
  onSaveKey,
  onClearKey,
  onTest,
  onCommitOpenCodeBaseUrl,
}) => {
  return (
    <>
      {/* 1. DeepSeek Account Row */}
      <div className="rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] overflow-hidden">
        <div className="px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-jj-14-5 font-semibold text-[var(--md-sys-color-on-surface)]">
              DeepSeek 账号
            </span>
            {auth?.deepseekAccountSignedIn ? (
              <span className="inline-flex items-center gap-1.5 text-jj-13 text-[var(--md-sys-color-mastery)]">
                <span className="w-2 h-2 rounded-full bg-[var(--md-sys-color-mastery)] shrink-0" />
                <span>已登录</span>
                {auth.deepseekAccountEmail && (
                  <span className="text-xs text-[var(--md-sys-color-on-surface-variant)] hidden sm:inline">
                    ({auth.deepseekAccountEmail})
                  </span>
                )}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-jj-12-5 text-[var(--md-sys-color-on-surface-variant)]">
                <span className="w-2 h-2 rounded-full bg-[var(--md-sys-color-surface-container-lowest)]/20 shrink-0" />
                <span>未登录</span>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!auth?.deepseekAccountSignedIn ? (
              <button
                type="button"
                disabled={busy.has('oauth')}
                onClick={() => void onStartOAuth()}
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
                disabled={busy.has('test-deepseek-account')}
                onClick={() => void onTest('deepseek-account')}
                className="px-3 py-1.5 rounded-xl border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
              >
                测试连接
              </button>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="px-3 py-1.5 rounded-xl border border-[var(--md-sys-color-error)]/35 text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]"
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
            <span className="text-jj-14-5 font-semibold text-[var(--md-sys-color-on-surface)]">
              DeepSeek API
            </span>
            {auth?.deepseekApiKeyConfigured && (
              <span
                className="w-2 h-2 rounded-full bg-[var(--md-sys-color-mastery)] shrink-0"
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
            <div className="text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)]">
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
                disabled={busy.has('DEEPSEEK_API_KEY') || !dsKeyInput.trim()}
                onClick={() => void onSaveKey('DEEPSEEK_API_KEY', dsKeyInput)}
                className="px-3.5 py-2 rounded-xl text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-40"
              >
                保存
              </button>
              <button
                type="button"
                disabled={busy.has('test-deepseek-official')}
                onClick={() => void onTest('deepseek-official')}
                className="px-3.5 py-2 rounded-xl text-xs border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
              >
                测试
              </button>
              {auth?.deepseekApiKeyConfigured && (
                <button
                  type="button"
                  data-testid="clear-deepseek-api-key"
                  disabled={busy.has('DEEPSEEK_API_KEY')}
                  onClick={() => void onClearKey('DEEPSEEK_API_KEY')}
                  title={
                    auth.deepseekApiKeySource === 'keychain'
                      ? '清空本应用保存的 DeepSeek API 密钥'
                      : '清空这项密钥并停止在应用内读取该来源；不会修改 ~/.dsh 文件或环境变量'
                  }
                  className="px-3 py-2 rounded-xl text-xs border border-[var(--md-sys-color-error)]/35 text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]"
                >
                  清空密钥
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
            <span className="text-jj-14-5 font-semibold text-[var(--md-sys-color-on-surface)]">
              OpenCode Go
            </span>
            {auth?.opencodeGoConfigured && (
              <span
                className="w-2 h-2 rounded-full bg-[var(--md-sys-color-mastery)] shrink-0"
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
            <div className="text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)]">
              按模型自动路由 Anthropic Messages / OpenAI Chat Completions 协议
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={ocUrlInput}
                onChange={(e) => setOcUrlInput(e.target.value)}
                onBlur={() => onCommitOpenCodeBaseUrl(ocUrlInput)}
                placeholder="https://opencode.ai/zen/go/v1"
                className="px-3 py-2 rounded-xl text-xs font-mono bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
              />
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="password"
                  value={ocKeyInput}
                  onChange={(e) => setOcKeyInput(e.target.value)}
                  placeholder="输入 OPENCODE_API_KEY"
                  className="flex-1 min-w-0 basis-36 px-3 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                />
                <button
                  type="button"
                  disabled={busy.has('OPENCODE_API_KEY') || !ocKeyInput.trim()}
                  onClick={() => void onSaveKey('OPENCODE_API_KEY', ocKeyInput)}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] shrink-0 disabled:opacity-40"
                >
                  保存
                </button>
                <button
                  type="button"
                  disabled={busy.has('test-opencode-go')}
                  onClick={() => void onTest('opencode-go')}
                  className="px-3 py-2 rounded-xl text-xs border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] shrink-0"
                >
                  测试
                </button>
                {auth?.opencodeGoConfigured && (
                  <button
                    type="button"
                    data-testid="clear-opencode-api-key"
                    disabled={busy.has('OPENCODE_API_KEY')}
                    onClick={() => void onClearKey('OPENCODE_API_KEY')}
                    title={
                      auth.opencodeGoSource === 'keychain'
                        ? '清空本应用保存的 OpenCode API 密钥'
                        : '清空这项密钥并停止在应用内读取该来源；不会修改 ~/.dsh 文件或环境变量'
                    }
                    className="px-3 py-2 rounded-xl text-xs border border-[var(--md-sys-color-error)]/35 text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)] shrink-0"
                  >
                    清空密钥
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
};
