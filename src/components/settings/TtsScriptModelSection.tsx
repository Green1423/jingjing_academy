import type { FC } from 'react';
import { RefreshCw, Sparkles } from 'lucide-react';
import {
  ReasoningEffortSlider,
  getModelSupportedEfforts,
  resolveEffortForModel,
} from '@/components/ReasoningEffortSlider';
import { cleanModelDisplayName } from '@/components/ModelAndEffortControls';
import type {
  CustomProviderConfig,
  ModelDescriptor,
  RuntimeConfig,
} from '@/types/models';

export interface TtsScriptModelSectionProps {
  config: RuntimeConfig;
  models: ModelDescriptor[];
  customProviders: CustomProviderConfig[];
  modelsRefreshing: boolean;
  refreshModels: (force?: boolean) => Promise<void>;
  updateConfigPartial: (patch: Partial<RuntimeConfig>) => Promise<void>;
}

/**
 * Independent auxiliary model used only for the ephemeral narration→TTS
 * read-script conversion. Changing it never changes the main teaching model.
 */
export const TtsScriptModelSection: FC<TtsScriptModelSectionProps> = ({
  config,
  models,
  customProviders,
  modelsRefreshing,
  refreshModels,
  updateConfigPartial,
}) => {
  const groups = [
    { label: 'DeepSeek 官方', list: models.filter((m) => m.provider === 'deepseek-official') },
    { label: 'OpenCode Go', list: models.filter((m) => m.provider === 'opencode-go') },
    ...customProviders.map((cp) => ({
      label: cp.name,
      list: models.filter((m) => m.provider === cp.id),
    })),
  ].filter((group) => group.list.length > 0);
  const selected = models.find(
    (m) => m.provider === config.ttsScriptProvider && m.id === config.ttsScriptModel,
  );
  const supported = getModelSupportedEfforts(selected);
  const effort = resolveEffortForModel(selected, config.ttsScriptReasoningEffort);
  const selectedValue = `${config.ttsScriptProvider}::${config.ttsScriptModel}`;
  const known = Boolean(selected) || groups.some((group) =>
    group.list.some((m) => `${m.provider}::${m.id}` === selectedValue),
  );

  const chooseModel = (value: string) => {
    const [provider, ...rest] = value.split('::');
    const model = rest.join('::');
    if (!provider || !model) return;
    const matched = models.find((m) => m.provider === provider && m.id === model);
    void updateConfigPartial({
      ttsScriptProvider: provider,
      ttsScriptModel: model,
      ttsScriptReasoningEffort: resolveEffortForModel(matched, config.ttsScriptReasoningEffort),
    });
  };

  return (
    <section
      data-testid="tts-script-model-section"
      className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container)] space-y-3"
    >
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-medium">
            <Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
            <h4>读稿转换模型（讲稿 → TTS 朗读脚本）</h4>
          </div>
          <p className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] mt-1 leading-relaxed">
            不同步教学模型。播放语音前用一次性后台请求把展示讲稿改写成自然口语，如 <code>2^3</code> →「2的3次方」、<code>x^2</code> →「x的平方」。
            每次仅发送当前讲稿和固定改写规则，不带教学历史、不写入任何会话或持久化上下文；派生读稿只做有限的内存复用，用完即丢。转换失败时自动降级按原文朗读。
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={modelsRefreshing}
            onClick={() => void refreshModels(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-jj-11 border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-50 transition-colors"
            title="刷新各 Provider 的模型与思考强度列表"
          >
            <RefreshCw className={`w-3 h-3 ${modelsRefreshing ? 'animate-spin' : ''}`} />
            <span>{modelsRefreshing ? '同步中…' : '刷新模型'}</span>
          </button>
          <select
            data-testid="tts-script-model-select"
            aria-label="读稿转换模型"
            value={selectedValue}
            onChange={(e) => chooseModel(e.target.value)}
            className="px-3 py-1.5 rounded-xl text-xs bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)] max-w-[260px]"
          >
            {!known && <option value={selectedValue}>{config.ttsScriptModel || '未选择'}（当前离线/不可用）</option>}
            {groups.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.list.map((m) => (
                  <option key={`${m.provider}::${m.id}`} value={`${m.provider}::${m.id}`}>
                    {cleanModelDisplayName(m, m.id)}
                    {m.fromApi ? ' (API)' : ''}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      </div>
      <div className="pt-2 border-t border-[var(--md-sys-color-outline-variant)]/50">
        <ReasoningEffortSlider
          label="读稿转换思考强度"
          value={effort}
          supportedEfforts={supported}
          fromApi={selected?.fromApi}
          onChange={(nextEffort) => void updateConfigPartial({ ttsScriptReasoningEffort: nextEffort })}
        />
      </div>
    </section>
  );
};
