import type { FC } from 'react';
import * as Switch from '@radix-ui/react-switch';
import { Database, Mic, Trash2, Volume2 } from 'lucide-react';
import type {
  CustomProviderConfig,
  ModelDescriptor,
  RuntimeConfig,
  SpeechCacheStats,
  SpeechConfig,
  SpeechProviderKind,
} from '@/types/models';
import { formatBytes } from './helpers';
import { TtsScriptModelSection } from './TtsScriptModelSection';

export interface SpeechTabProps {
  busy: string | null;
  speechConfig: SpeechConfig;
  speechCacheStats: SpeechCacheStats;
  updateSpeechConfigPartial: (patch: Partial<SpeechConfig>) => Promise<void>;
  clearSpeechCacheNow: () => Promise<void>;
  speakText: (text: string) => Promise<boolean>;
  config: RuntimeConfig;
  models: ModelDescriptor[];
  customProviders: CustomProviderConfig[];
  modelsRefreshing: boolean;
  refreshModels: (force?: boolean) => Promise<void>;
  updateConfigPartial: (patch: Partial<RuntimeConfig>) => Promise<void>;
  onClearLocalSpeechKey: () => Promise<void>;
}

/** Curated OpenAI-compatible `/v1/audio/speech` endpoints (all configurable below). */
const TTS_PRESETS = [
  {
    id: 'kokoro-local',
    label: '本地 Kokoro（无需密钥）',
    note: '推荐；需本机运行 Kokoro-FastAPI（默认 8880）',
    url: 'http://127.0.0.1:8880/v1/audio/speech',
    model: 'kokoro',
    voice: 'zf_xiaobei',
  },
  {
    id: 'siliconflow-cosy',
    label: '硅基流动 CosyVoice2（中文）',
    note: '需要 SiliconFlow API Key；中文表现稳定',
    url: 'https://api.siliconflow.cn/v1/audio/speech',
    model: 'FunAudioLLM/CosyVoice2-0.5B',
    voice: 'FunAudioLLM/CosyVoice2-0.5B:alex',
  },
  {
    id: 'openai-tts',
    label: 'OpenAI gpt-4o-mini-tts',
    note: '需要 OpenAI API Key；模型可按账号可用性修改',
    url: 'https://api.openai.com/v1/audio/speech',
    model: 'gpt-4o-mini-tts',
    voice: 'nova',
  },
] as const;

export const SpeechTab: FC<SpeechTabProps> = ({
  busy,
  speechConfig,
  speechCacheStats,
  updateSpeechConfigPartial,
  clearSpeechCacheNow,
  speakText,
  config,
  models,
  customProviders,
  modelsRefreshing,
  refreshModels,
  updateConfigPartial,
  onClearLocalSpeechKey,
}) => {
  return (
    <div className="p-4 md:p-5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h3 className="text-sm font-semibold">语音识别 (ASR) / 语音合成 (TTS)</h3>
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

      <TtsScriptModelSection
        config={config}
        models={models}
        customProviders={customProviders}
        modelsRefreshing={modelsRefreshing}
        refreshModels={refreshModels}
        updateConfigPartial={updateConfigPartial}
      />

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
                className={`py-1 rounded-full text-jj-11-5 font-medium transition-colors ${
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
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container-low)]">
            {(
              [
                { id: 'edge-tts', label: 'Edge TTS' },
                { id: 'deepseek-official', label: 'DeepSeek 官方' },
                { id: 'local-api', label: 'OpenAI 兼容' },
                { id: 'system', label: '系统语音' },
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
                className={`py-1 rounded-full text-jj-11 font-medium transition-colors ${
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

      {speechConfig.ttsProvider === 'system' ? (
        <div className="px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] text-xs text-[var(--md-sys-color-on-surface-variant)]">
          系统语音离线朗读。没有可用中文语音包时按静默阅读计时。
        </div>
      ) : (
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
      )}

      {speechConfig.ttsProvider === 'local-api' && (
        <div className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] space-y-2">
          <div className="text-jj-11-5 font-medium text-[var(--md-sys-color-primary)]">一键填入 OpenAI 兼容云/本地 TTS 预设</div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            {TTS_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`speech-preset-${preset.id}`}
                onClick={() =>
                  void updateSpeechConfigPartial({
                    ttsProvider: 'local-api',
                    localTtsUrl: preset.url,
                    localTtsModel: preset.model,
                    ttsVoice: preset.voice,
                  })
                }
                title={preset.note}
                className="text-left px-3 py-2 rounded-xl border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors"
              >
                <span className="block text-xs font-medium text-[var(--md-sys-color-on-surface)]">{preset.label}</span>
                <span className="block mt-0.5 text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">{preset.note}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {(speechConfig.asrProvider === 'local-api' ||
        speechConfig.ttsProvider === 'local-api') && (
        <div className="p-3.5 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] space-y-2.5">
          <div className="text-jj-11-5 font-medium text-[var(--md-sys-color-primary)]">
            OpenAI 兼容语音端点配置（Kokoro / CosyVoice / ChatTTS / FishSpeech / OpenAI 等）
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
          <div className="flex items-center gap-2">
            <input
              type="password"
              value={speechConfig.localApiKey}
              onChange={(e) =>
                void updateSpeechConfigPartial({ localApiKey: e.target.value })
              }
              placeholder="可选：本地语音 API Bearer Token（无鉴权可留空）"
              className="flex-1 min-w-0 px-3 py-1.5 rounded-xl text-xs bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
            />
            {speechConfig.localApiKey.length > 0 && (
              <button
                type="button"
                data-testid="clear-speech-local-api-key"
                disabled={busy === 'clear-local-speech-api-key'}
                onClick={() => void onClearLocalSpeechKey()}
                title="只清空本地语音 API Bearer Token，保留端点、模型和音色"
                className="shrink-0 px-3 py-1.5 rounded-xl text-xs border border-[var(--md-sys-color-error)]/35 text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)] disabled:opacity-50"
              >
                清空密钥
              </button>
            )}
          </div>
        </div>
      )}

      <div className="space-y-2.5 pt-2 border-t border-[var(--md-sys-color-outline-variant)]">
        <div className="flex items-center justify-between">
          <span className="text-xs">自动播放新讲稿语音（关闭时立即停止当前播报；仍可手动开始）</span>
          <Switch.Root
            checked={speechConfig.autoReadStepBubble}
            onCheckedChange={(checked) =>
              void updateSpeechConfigPartial({ autoReadStepBubble: checked })
            }
            className="w-10 h-6 rounded-full bg-[var(--md-sys-color-surface-container-highest)] data-[state=checked]:bg-[var(--md-sys-color-primary)] transition-colors relative shrink-0"
          >
            <Switch.Thumb className="block w-4 h-4 rounded-full bg-[var(--md-sys-color-surface-container-lowest)] translate-x-1 data-[state=checked]:translate-x-5 transition-transform" />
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
            <Switch.Thumb className="block w-4 h-4 rounded-full bg-[var(--md-sys-color-surface-container-lowest)] translate-x-1 data-[state=checked]:translate-x-5 transition-transform" />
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
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-jj-11 bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-error-container)] hover:text-[var(--md-sys-color-error)] transition-colors"
          >
            <Trash2 className="w-3 h-3" />
            <span>清空缓存</span>
          </button>
        </div>
      </div>
    </div>
  );
};
