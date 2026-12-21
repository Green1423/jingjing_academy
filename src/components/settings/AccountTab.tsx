import type { FC } from 'react';
import * as Switch from '@radix-ui/react-switch';
import {
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { AuthStatusView } from '@/types/models';

export interface AccountTabProps {
  auth: AuthStatusView | null;
  busy: string | null;
  oauthWaiting: boolean;
  onStartOAuth: () => Promise<void>;
  onCancelOAuth: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onRefreshStatus: () => Promise<void>;
  onTest: (provider: string) => Promise<void>;
  onSetDshCompat: (checked: boolean) => Promise<void>;
  onOpenModelTab: () => void;
}

export const AccountTab: FC<AccountTabProps> = ({
  auth,
  busy,
  oauthWaiting,
  onStartOAuth,
  onCancelOAuth,
  onSignOut,
  onRefreshStatus,
  onTest,
  onSetDshCompat,
  onOpenModelTab,
}) => {
  return (
    <>
      {/* DeepSeek Account Card */}
      <div className="p-4 md:p-5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] space-y-3.5">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold">DeepSeek 账号</h3>
              {auth?.deepseekAccountSignedIn ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-jj-10-5 bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)] border border-[var(--md-sys-color-mastery)]/30">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-mastery)]" />
                  已登录
                </span>
              ) : oauthWaiting || auth?.oauthInProgress ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-jj-10-5 bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] border border-[var(--md-sys-color-tertiary)]/30 jj-live-pulse">
                  等待浏览器授权...
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-jj-10-5 bg-[var(--md-sys-color-surface-container-lowest)]/5 text-[var(--md-sys-color-on-surface-variant)]">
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
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-jj-11 bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)]">
              <ShieldCheck className="w-3 h-3" />
              {auth?.storageBackend ?? 'OS Keychain'}
            </span>
            {auth?.deepseekAccountSignedIn ? (
              <>
                <button
                  type="button"
                  disabled={busy === 'test-deepseek-account'}
                  onClick={() => void onTest('deepseek-account')}
                  className="px-3 py-1.5 rounded-full text-xs bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
                >
                  {busy === 'test-deepseek-account' ? '测试中...' : '测试连接'}
                </button>
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-error-container)] hover:text-[var(--md-sys-color-error)]"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>退出登录</span>
                </button>
              </>
            ) : oauthWaiting || auth?.oauthInProgress ? (
              <button
                type="button"
                onClick={() => void onCancelOAuth()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-error)] border border-[var(--md-sys-color-error)]/30 hover:bg-[var(--md-sys-color-error-container)]"
              >
                <X className="w-3.5 h-3.5" />
                <span>取消授权</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={busy === 'oauth'}
                onClick={() => void onStartOAuth()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>一键登录</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void onRefreshStatus()}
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
              （免重复登录；退出后可重新开启以恢复。逐项清空密钥仅停用应用内对应读取，不改原文件）
            </span>
          </div>
          <Switch.Root
            checked={auth?.readDshCompat ?? true}
            onCheckedChange={(checked) => void onSetDshCompat(checked)}
            className="w-10 h-6 rounded-full bg-[var(--md-sys-color-surface-container-highest)] data-[state=checked]:bg-[var(--md-sys-color-primary)] transition-colors relative shrink-0"
          >
            <Switch.Thumb className="block w-4 h-4 rounded-full bg-[var(--md-sys-color-surface-container-lowest)] translate-x-1 data-[state=checked]:translate-x-5 transition-transform" />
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
          onClick={onOpenModelTab}
          className="px-3.5 py-1.5 rounded-xl text-xs font-medium border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] shrink-0"
        >
          前往模型页
        </button>
      </div>
    </>
  );
};
