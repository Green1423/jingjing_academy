import type { FC } from 'react';
import * as Switch from '@radix-ui/react-switch';
import { Database, Mic, Trash2, Volume2 } from 'lucide-react';
import type {
  SpeechCacheStats,
  SpeechConfig,
  SpeechProviderKind,
} from '@/types/models';
import { formatBytes } from './helpers';

export interface SpeechTabProps {
  speechConfig: SpeechConfig;
  speechCacheStats: SpeechCacheStats;
  updateSpeechConfigPartial: (patch: Partial<SpeechConfig>) => Promise<void>;
  clearSpeechCacheNow: () => Promise<void>;
  speakText: (text: string) => Promise<boolean>;
}

export const SpeechTab: FC<SpeechTabProps> = ({
  speechConfig,
  speechCacheStats,
  updateSpeechConfigPartial,
  clearSpeechCacheNow,
  speakText,
}) => {
  return (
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
  );
};
