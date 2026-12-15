import type { FC } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  EFFORT_FULL_LABELS,
  ReasoningEffortSlider,
  formatContextWindow,
  getModelSupportedEfforts,
} from '@/components/ReasoningEffortSlider';
import { cleanModelDisplayName } from '@/components/ModelAndEffortControls';
import type {
  AuthStatusView,
  CustomProviderConfig,
  ModelDescriptor,
  ReasoningEffort,
  RuntimeConfig,
} from '@/types/models';

export interface DefaultModelSectionProps {
  auth: AuthStatusView | null;
  config: RuntimeConfig;
  models: ModelDescriptor[];
  customProviders: CustomProviderConfig[];
  modelsRefreshing: boolean;
  refreshModels: (force?: boolean) => Promise<void>;
  setModelAndEffort: (provider: string, model: string, effort: ReasoningEffort) => Promise<void>;
  updateConfigPartial: (patch: Partial<RuntimeConfig>) => Promise<void>;
}

export const DefaultModelSection: FC<DefaultModelSectionProps> = ({
  auth,
  config,
  models,
  customProviders,
  modelsRefreshing,
  refreshModels,
  setModelAndEffort,
  updateConfigPartial,
}) => {
  const deepseekModels = models.filter((m) => m.provider === 'deepseek-official');
  const opencodeModels = models.filter((m) => m.provider === 'opencode-go');
  const customModelGroups = customProviders
    .map((cp) => ({
      id: cp.id,
      label: cp.name,
      list: models.filter((m) => m.provider === cp.id),
    }))
    .filter((g) => g.list.length > 0);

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
};
