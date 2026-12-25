import type { FC } from 'react';
import { Check } from 'lucide-react';
import { M3_SEED_PRESETS } from '@/theme/m3Theme';
import type { PaperPattern, PaperTheme } from '@/types/models';

export interface AppearanceTabProps {
  uiMode: 'dark' | 'light';
  seedColor: string;
  setTheme: (seedColor: string, uiMode: 'dark' | 'light', origin?: { x: number; y: number }) => void;
  motionPreference: 'system' | 'full' | 'reduced' | 'off';
  setMotionPreference: (preference: 'system' | 'full' | 'reduced' | 'off') => void;
  paperTheme: PaperTheme;
  paperPattern: PaperPattern;
  setPaperBackground: (theme: PaperTheme, pattern: PaperPattern) => void;
}

export const AppearanceTab: FC<AppearanceTabProps> = ({
  uiMode,
  seedColor,
  setTheme,
  motionPreference,
  setMotionPreference,
  paperTheme,
  paperPattern,
  setPaperBackground,
}) => {
  return (
    <div className="p-4 md:p-5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] space-y-5">
      <div>
        <h3 className="text-sm font-semibold">配色与外观</h3>
      </div>

      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2.5">
          {M3_SEED_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={(event) => setTheme(preset.hex, uiMode, { x: event.clientX, y: event.clientY })}
              title={preset.label}
              style={{ backgroundColor: preset.hex }}
              className={`jj-color-swatch w-7 h-7 rounded-full flex items-center justify-center transition-transform ${
                seedColor === preset.hex ? 'ring-2 ring-offset-2 ring-jj-paper scale-110' : ''
              }`}
            >
              {seedColor === preset.hex && <Check className="w-3.5 h-3.5 text-[var(--md-sys-color-on-dark)]" />}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container)]">
          {(['dark', 'light'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={(event) => setTheme(seedColor, mode, { x: event.clientX, y: event.clientY })}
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
        <div className="text-xs font-medium">界面动效</div>
        <div className="flex items-center gap-2 flex-wrap" data-testid="motion-preference-options">
          {([
            { id: 'system', label: '跟随系统' },
            { id: 'full', label: '标准' },
            { id: 'reduced', label: '减弱' },
            { id: 'off', label: '关闭' },
          ] as const).map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={motionPreference === option.id}
              data-testid={`motion-preference-${option.id}`}
              onClick={() => setMotionPreference(option.id)}
              className={`px-3 py-1 rounded-full text-xs border transition-colors ${
                motionPreference === option.id
                  ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                  : 'border-[var(--md-sys-color-outline-variant)]'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
        <p className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
          减弱模式保留颜色反馈并去掉位移；关闭模式停止全部界面动画。导出与截图始终自动冻结动效。
        </p>
      </div>

      <div className="pt-4 border-t border-[var(--md-sys-color-outline-variant)] space-y-3">
        <div className="text-xs font-medium">当前笔记本的默认纸面</div>
        <div role="group" aria-label="纸面明暗" className="flex items-center gap-2 flex-wrap">
          <span className="text-xs">明暗</span>
          {(['dark', 'light'] as PaperTheme[]).map((pt) => (
            <button
              key={pt}
              aria-pressed={paperTheme === pt}
              type="button"
              onClick={() => setPaperBackground(pt, paperPattern)}
              className={`px-3 py-1 rounded-full text-xs border ${
                paperTheme === pt
                  ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                  : 'border-[var(--md-sys-color-outline-variant)]'
              }`}
            >
              {pt === 'light' ? '浅色纸面' : '深色纸面'}
            </button>
          ))}
        </div>
        <div role="group" aria-label="纸面纹理" className="flex items-center gap-2 flex-wrap">
          <span className="text-xs">纹理</span>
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
              aria-pressed={paperPattern === p.id}
              type="button"
              onClick={() => setPaperBackground(paperTheme, p.id)}
              className={`px-3 py-1 rounded-full text-xs border ${
                paperPattern === p.id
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
  );
};
