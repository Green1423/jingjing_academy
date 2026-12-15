/** 模型、教学与供应商配置动作。（自 useAcademyStore.ts 原样拆分，动作体保持原逻辑） */
import type { ModelDescriptor, RuntimeConfig } from '@/types/models';
import * as api from '@/api/kernel';
import { resolveEffortForModel } from '@/components/ReasoningEffortSlider';
import { withRetryHint } from '@/utils/retry';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';

/** Syncs the selected model's context budget into the runtime config used by Rust compaction. */
export function withModelBudget(
  cfg: RuntimeConfig,
  matched: ModelDescriptor | undefined,
): RuntimeConfig {
  if (!matched) return cfg;
  const contextWindow = matched.contextWindow;
  const maxOutputTokens = matched.maxOutputTokens ?? null;
  if (cfg.contextWindow === contextWindow && (cfg.maxOutputTokens ?? null) === maxOutputTokens) {
    return cfg;
  }
  return { ...cfg, contextWindow, maxOutputTokens };
}

export const createConfigActions = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  | 'setModelAndEffort'
  | 'setTeachingMode'
  | 'updateConfigPartial'
  | 'refreshModels'
  | 'refreshAuth'
  | 'saveCustomProvider'
  | 'removeCustomProvider'
> => ({
  setModelAndEffort: async (provider, model, reasoningEffort) => {
    const matched = get().models.find((m) => m.provider === provider && m.id === model);
    const clampedEffort = matched
      ? resolveEffortForModel(matched, reasoningEffort)
      : reasoningEffort;
    const next: RuntimeConfig = withModelBudget(
      {
        ...get().config,
        provider,
        model,
        reasoningEffort: clampedEffort,
      },
      matched,
    );
    set({
      config: next,
      telemetry: { ...get().telemetry, provider, model, reasoningEffort: clampedEffort },
    });
    await api.updateRuntimeConfig(next);
  },

  setTeachingMode: async (teachingMode) => {
    await get().updateConfigPartial({ teachingMode });
    if (teachingMode === 'mindmap-step') set({ activeTab: 'mindmap' });
    else if (teachingMode === 'slide-step') set({ activeTab: 'slide' });
    else set({ activeTab: 'canvas' });
    get().showToast(`已切换讲解模式并主动注入对应 Skill 与 Tool：${teachingMode}`);
  },

  updateConfigPartial: async (patch) => {
    const next: RuntimeConfig = { ...get().config, ...patch };
    set({
      config: next,
      telemetry: {
        ...get().telemetry,
        provider: next.provider,
        model: next.model,
        reasoningEffort: next.reasoningEffort,
      },
    });
    await api.updateRuntimeConfig(next);
  },

  refreshModels: async (force = true) => {
    if (get().modelsRefreshing) return;
    set({ modelsRefreshing: true });
    try {
      const models = await api.listModels(force);
      const cfg = get().config;
      const matched = models.find((m) => m.provider === cfg.provider && m.id === cfg.model);
      const budgetCfg = withModelBudget(cfg, matched);
      const clampedEffort = matched
        ? resolveEffortForModel(matched, budgetCfg.reasoningEffort)
        : budgetCfg.reasoningEffort;
      const nextCfg =
        clampedEffort !== budgetCfg.reasoningEffort
          ? { ...budgetCfg, reasoningEffort: clampedEffort }
          : budgetCfg;
      set({
        models,
        config: nextCfg,
        telemetry: { ...get().telemetry, reasoningEffort: nextCfg.reasoningEffort },
      });
      if (nextCfg !== cfg) {
        await api.updateRuntimeConfig(nextCfg);
      }
      const apiCount = models.filter((m) => m.fromApi).length;
      get().showToast(
        apiCount > 0
          ? `已从 Provider API 同步 ${apiCount} 个模型与思考强度（共 ${models.length} 个可用）`
          : `已刷新模型列表（共 ${models.length} 个；未连接的服务商暂用离线预设）`,
      );
    } catch (e) {
      get().showToast(withRetryHint(`刷新模型列表失败：${String(e)}`));
      get().offerRetry('刷新模型列表', async () => {
        await get().refreshModels(force);
      });
    } finally {
      set({ modelsRefreshing: false });
    }
  },

  refreshAuth: async () => {
    const [auth, customProviders, models] = await Promise.all([
      api.getAuthStatus(),
      api.listCustomProviders(),
      api.listModels(true),
    ]);
    const cfg = get().config;
    const matched = models.find((m) => m.provider === cfg.provider && m.id === cfg.model);
    const budgetCfg = withModelBudget(cfg, matched);
    const clampedEffort = matched
      ? resolveEffortForModel(matched, budgetCfg.reasoningEffort)
      : budgetCfg.reasoningEffort;
    const nextCfg =
      clampedEffort !== budgetCfg.reasoningEffort
        ? { ...budgetCfg, reasoningEffort: clampedEffort }
        : budgetCfg;
    set({
      auth,
      customProviders,
      models,
      config: nextCfg,
      telemetry: { ...get().telemetry, reasoningEffort: nextCfg.reasoningEffort },
    });
    if (nextCfg !== cfg) {
      await api.updateRuntimeConfig(nextCfg);
    }
  },

  saveCustomProvider: async (cfg, apiKey) => {
    const customProviders = await api.upsertCustomProvider(cfg, apiKey);
    const models = await api.listModels(true);
    set({ customProviders, models });
  },

  removeCustomProvider: async (id) => {
    const customProviders = await api.deleteCustomProvider(id);
    const models = await api.listModels(true);
    set({ customProviders, models });
  },
});
