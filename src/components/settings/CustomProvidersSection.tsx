import type { Dispatch, FC, SetStateAction } from 'react';
import { Plus, RefreshCw, Trash2, X } from 'lucide-react';
import type { CustomProviderConfig, ModelDescriptor } from '@/types/models';
import { PROVIDER_PRESETS } from './helpers';

export interface CustomProvidersSectionProps {
  busy: ReadonlySet<string>;
  providerOperation: string | null;
  customProviders: CustomProviderConfig[];
  models: ModelDescriptor[];
  editingProviderId: string | null;
  addingProvider: boolean;
  setAddingProvider: Dispatch<SetStateAction<boolean>>;
  cpName: string;
  setCpName: Dispatch<SetStateAction<string>>;
  cpProtocol: 'open-ai-completions' | 'anthropic-messages';
  setCpProtocol: Dispatch<SetStateAction<'open-ai-completions' | 'anthropic-messages'>>;
  cpBaseUrl: string;
  setCpBaseUrl: Dispatch<SetStateAction<string>>;
  cpModelsText: string;
  setCpModelsText: Dispatch<SetStateAction<string>>;
  cpApiKey: string;
  setCpApiKey: Dispatch<SetStateAction<string>>;
  onOpenCustomEditor: (cp: CustomProviderConfig) => void;
  onOpenAddProvider: () => void;
  onProbeCustomModels: (existingId?: string) => Promise<void>;
  onSaveCustomProvider: (existingId?: string) => Promise<void>;
  onDeleteCustomProvider: (cp: CustomProviderConfig) => Promise<void>;
  onClearCustomProviderKey: (cp: CustomProviderConfig) => Promise<void>;
  onTest: (provider: string) => Promise<void>;
}

export const CustomProvidersSection: FC<CustomProvidersSectionProps> = ({
  busy,
  providerOperation,
  customProviders,
  models,
  editingProviderId,
  addingProvider,
  setAddingProvider,
  cpName,
  setCpName,
  cpProtocol,
  setCpProtocol,
  cpBaseUrl,
  setCpBaseUrl,
  cpModelsText,
  setCpModelsText,
  cpApiKey,
  setCpApiKey,
  onOpenCustomEditor,
  onOpenAddProvider,
  onProbeCustomModels,
  onSaveCustomProvider,
  onDeleteCustomProvider,
  onClearCustomProviderKey,
  onTest,
}) => {
  return (
    <>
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
                <span className="text-jj-14-5 font-semibold text-[var(--md-sys-color-on-surface)] truncate">
                  {cp.name}
                </span>
                {cp.apiKeyConfigured && (
                  <span
                    className="w-2 h-2 rounded-full bg-[var(--md-sys-color-mastery)] shrink-0"
                    title="已配置 API Key"
                  />
                )}
                <span className="text-jj-11 px-2 py-0.5 rounded-full bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] shrink-0">
                  {cpModelCount > 0 ? `${cpModelCount} 个模型` : '自动从 API 获取'}
                  {cpHasApi ? ' · API' : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onOpenCustomEditor(cp)}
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
                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    value={cpApiKey}
                    onChange={(e) => setCpApiKey(e.target.value)}
                    placeholder={
                      cp.apiKeyConfigured
                        ? '已配置 API Key（留空保持不变）'
                        : '输入 API Key（本地模型无鉴权可填 local）'
                    }
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                  />
                  {cp.apiKeyConfigured && (
                    <button
                      type="button"
                      data-testid={`clear-custom-provider-key-${cp.id}`}
                      disabled={providerOperation !== null}
                      onClick={() => void onClearCustomProviderKey(cp)}
                      title="只清空这个提供商的 API Key，保留名称、地址、协议和模型列表"
                      className="shrink-0 px-3 py-2 rounded-xl text-xs border border-[var(--md-sys-color-error)]/35 text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)] disabled:opacity-50"
                    >
                      清空密钥
                    </button>
                  )}
                </div>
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
                    disabled={providerOperation !== null}
                    onClick={() => void onProbeCustomModels(cp.id)}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] shrink-0 disabled:opacity-50"
                    title="实时请求该提供商的 /models 接口获取模型与思考强度"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${providerOperation === `probe-${cp.id}` ? 'animate-spin' : ''}`}
                    />
                    <span>拉取模型</span>
                  </button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    disabled={providerOperation !== null}
                    onClick={() => void onDeleteCustomProvider(cp)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-[var(--md-sys-color-error)] border border-[var(--md-sys-color-error)]/30 hover:bg-[var(--md-sys-color-error-container)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>删除</span>
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={providerOperation !== null || busy.has(`test-${cp.id}`)}
                      onClick={() => void onTest(cp.id)}
                      className="px-3 py-1.5 rounded-xl border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                    >
                      测试
                    </button>
                    <button
                      type="button"
                      disabled={providerOperation !== null}
                      onClick={() => void onSaveCustomProvider(cp.id)}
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
          onClick={onOpenAddProvider}
          className="w-full py-4 rounded-2xl border border-dashed border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)]/70 hover:bg-[var(--md-sys-color-surface-container-low)] text-jj-14 font-medium text-[var(--md-sys-color-on-surface)] flex items-center justify-center gap-2 transition-colors"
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
            <span className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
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
                className="px-2.5 py-1 rounded-full text-jj-11 bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)]"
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
              disabled={providerOperation !== null}
              onClick={() => void onProbeCustomModels()}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] shrink-0 disabled:opacity-50"
              title="实时请求该提供商的 /models 接口获取模型与思考强度"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${providerOperation === 'probe-new' ? 'animate-spin' : ''}`}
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
              disabled={providerOperation !== null}
              onClick={() => void onSaveCustomProvider()}
              className="px-4 py-1.5 rounded-xl font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
            >
              添加提供商
            </button>
          </div>
        </div>
      )}
    </>
  );
};
