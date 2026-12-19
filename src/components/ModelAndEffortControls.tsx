import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import * as Popover from '@radix-ui/react-popover';
import { Check, ChevronDown, RefreshCw } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { ModelDescriptor } from '@/types/models';
import {
  EFFORT_FULL_LABELS,
  ReasoningEffortSlider,
  formatContextWindow,
  getModelSupportedEfforts,
} from '@/components/ReasoningEffortSlider';

export function cleanModelDisplayName(model: ModelDescriptor | undefined, fallbackId: string): string {
  const raw = model?.name ?? fallbackId;
  return raw.replace(/\s*\(opencode-go\)\s*$/i, '').trim();
}

interface PickerProps {
  side?: 'top' | 'bottom';
  triggerClassName?: string;
}

/**
 * Separated Model Selector grouped by provider, fed live from each provider's `/models` API
 * with an inline refresh action and per-model context/API metadata.
 */
export const ModelPickerPopover: React.FC<PickerProps> = ({
  side = 'top',
  triggerClassName,
}) => {
  const { auth,
    customProviders,
    models,
    modelsRefreshing,
    refreshModels,
    config,
    setModelAndEffort, } = useAcademyStore(
    useShallow((s) => ({ auth: s.auth, customProviders: s.customProviders, models: s.models, modelsRefreshing: s.modelsRefreshing, refreshModels: s.refreshModels, config: s.config, setModelAndEffort: s.setModelAndEffort })),
  );
  const currentModel =
    models.find((m) => m.provider === config.provider && m.id === config.model) ?? models[0];
  const displayName = cleanModelDisplayName(currentModel, config.model);

  const deepseekModels = models.filter((m) => m.provider === 'deepseek-official');
  const opencodeModels = models.filter((m) => m.provider === 'opencode-go');
  const customGroups = customProviders
    .map((cp) => ({
      id: cp.id,
      label: cp.name,
      list: models.filter((m) => m.provider === cp.id),
    }))
    .filter((g) => g.list.length > 0);

  const dsGroupLabel = auth?.deepseekAccountSignedIn
    ? 'DeepSeek 账号'
    : auth?.deepseekApiKeyConfigured
      ? 'DeepSeek API'
      : 'DeepSeek 官方';

  const renderGroup = (key: string, header: string, list: ModelDescriptor[]) => {
    if (list.length === 0) return null;
    const isLive = list.some((m) => m.fromApi);
    return (
      <div key={key} className="space-y-0.5">
        <div className="px-2.5 pt-1.5 pb-1 flex items-center justify-between gap-2 text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)]">
          <span className="truncate">{header}</span>
          {isLive && (
            <span className="px-1.5 py-0.2 rounded text-jj-9-5 font-mono bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)] shrink-0">
              API
            </span>
          )}
        </div>
        {list.map((m) => {
          const active = m.provider === config.provider && m.id === config.model;
          const ctxLabel = formatContextWindow(m.contextWindow);
          const efforts = getModelSupportedEfforts(m);
          const effortHint = efforts.map((ef) => EFFORT_FULL_LABELS[ef]).join('/');
          return (
            <button
              key={`${m.provider}/${m.id}`}
              type="button"
              onClick={() => void setModelAndEffort(m.provider, m.id, config.reasoningEffort)}
              title={`${m.id} · 上下文 ${ctxLabel || '默认'} · 思考强度: ${effortHint}`}
              className={`w-full text-left px-3 py-2 rounded-xl text-jj-13 flex items-center justify-between gap-2 transition-colors ${
                active
                  ? 'bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] font-medium'
                  : 'text-[var(--md-sys-color-on-surface)]/85 hover:bg-[var(--md-sys-color-surface-container)]'
              }`}
            >
              <span className="truncate">{cleanModelDisplayName(m, m.id)}</span>
              <span className="inline-flex items-center gap-1.5 shrink-0">
                {ctxLabel && (
                  <span className="text-jj-10 font-mono text-[var(--md-sys-color-on-surface-variant)]/80">
                    {ctxLabel}
                  </span>
                )}
                {active && <Check className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface)] shrink-0" />}
              </span>
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          className={
            triggerClassName ??
            'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors whitespace-nowrap'
          }
          title="切换模型（由 Provider API 动态同步）"
        >
          <span className="font-medium max-w-[115px] sm:max-w-[160px] truncate">{displayName}</span>
          <ChevronDown className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-variant)] shrink-0" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content data-slot="popover-content"
          side={side}
          align="end"
          sideOffset={8}
          className="z-50 w-72 p-2 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl space-y-1 max-h-88 overflow-y-auto"
        >
          <div className="px-2 py-1 flex items-center justify-between border-b border-[var(--md-sys-color-outline-variant)]/50">
            <span className="text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)]">
              可用模型 ({models.length})
            </span>
            <button
              type="button"
              disabled={modelsRefreshing}
              onClick={() => void refreshModels(true)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-jj-11 text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-50 transition-colors"
              title="从各 Provider API 实时拉取最新模型与思考强度"
            >
              <RefreshCw className={`w-3 h-3 ${modelsRefreshing ? 'animate-spin' : ''}`} />
              <span>{modelsRefreshing ? '同步中' : '刷新 API'}</span>
            </button>
          </div>
          {renderGroup('deepseek', dsGroupLabel, deepseekModels)}
          {renderGroup('opencode', 'OpenCode Go', opencodeModels)}
          {customGroups.map((g) => renderGroup(g.id, g.label, g.list))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};

/**
 * Separated Reasoning Effort Picker dynamically bounded by the active model's
 * API-reported `supportedEfforts`.
 */
export const EffortPickerPopover: React.FC<PickerProps> = ({
  side = 'top',
  triggerClassName,
}) => {
  const { models, config, setModelAndEffort } = useAcademyStore(
    useShallow((s) => ({ models: s.models, config: s.config, setModelAndEffort: s.setModelAndEffort })),
  );
  const currentModel = models.find(
    (m) => m.provider === config.provider && m.id === config.model,
  );
  const supportedEfforts = getModelSupportedEfforts(currentModel);
  const label = EFFORT_FULL_LABELS[config.reasoningEffort] ?? 'High';
  const isFixedOff = supportedEfforts.length === 1 && supportedEfforts[0] === 'off';

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          className={
            triggerClassName ??
            'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] transition-colors whitespace-nowrap'
          }
          title={
            isFixedOff
              ? '当前模型不支持调节深度思考'
              : `调节推理等级（支持：${supportedEfforts.map((e) => EFFORT_FULL_LABELS[e]).join(' / ')}）`
          }
        >
          <span className={`font-mono font-medium ${isFixedOff ? 'opacity-60' : ''}`}>{label}</span>
          <ChevronDown className="w-3 h-3 opacity-75 shrink-0" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content data-slot="popover-content"
          side={side}
          align="end"
          sideOffset={8}
          className="z-50 w-72 p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl"
        >
          <ReasoningEffortSlider
            value={config.reasoningEffort}
            supportedEfforts={supportedEfforts}
            fromApi={currentModel?.fromApi}
            onChange={(next) => void setModelAndEffort(config.provider, config.model, next)}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
