import type { FC } from 'react';
import { Check } from 'lucide-react';
import { M3_SEED_PRESETS } from '@/theme/m3Theme';
import type { CanvasDocument, PaperPattern, PaperTheme } from '@/types/models';

export interface AppearanceTabProps {
  uiMode: 'dark' | 'light';
  seedColor: string;
  setTheme: (seedColor: string, uiMode: 'dark' | 'light') => void;
  doc: CanvasDocument;
  setPaperBackground: (theme: PaperTheme, pattern: PaperPattern) => void;
}

export const AppearanceTab: FC<AppearanceTabProps> = ({
  uiMode,
  seedColor,
  setTheme,
  doc,
  setPaperBackground,
}) => {
  return (
    <div className="p-4 md:p-5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] space-y-5">
      <div>
        <h3 className="text-sm font-semibold">Material You 配色与界面外壳</h3>
        <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
          基于系统种子色自动生成深/浅色 Material Design 3 色阶
        </p>
      </div>

      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2.5">
          {M3_SEED_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setTheme(preset.hex, uiMode)}
              title={preset.label}
              style={{ backgroundColor: preset.hex }}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-transform ${
                seedColor === preset.hex ? 'ring-2 ring-offset-2 ring-white scale-110' : ''
              }`}
            >
              {seedColor === preset.hex && <Check className="w-3.5 h-3.5 text-white" />}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container)]">
          {(['dark', 'light'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setTheme(seedColor, mode)}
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
        <div className="text-xs font-medium">当前笔记本默认画布纸纹</div>
        <div className="flex items-center gap-2 flex-wrap">
          {(['dark', 'light'] as PaperTheme[]).map((pt) => (
            <button
              key={pt}
              type="button"
              onClick={() => setPaperBackground(pt, doc.paperPattern)}
              className={`px-3 py-1 rounded-full text-xs border ${
                doc.paperTheme === pt
                  ? 'border-[var(--md-sys-color-tertiary)] text-[var(--md-sys-color-tertiary)]'
                  : 'border-[var(--md-sys-color-outline-variant)]'
              }`}
            >
              {pt === 'light' ? '浅色纸面' : '深色纸面'}
            </button>
          ))}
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
              type="button"
              onClick={() => setPaperBackground(doc.paperTheme, p.id)}
              className={`px-3 py-1 rounded-full text-xs border ${
                doc.paperPattern === p.id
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
