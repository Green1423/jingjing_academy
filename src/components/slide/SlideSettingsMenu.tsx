import { SafePopoverContent } from '@/components/ui/SafeMenuContent';
import React, { useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import {
  BoxSelect,
  Check,
  Download,
  Eye,
  FileDown,
  Palette,
  Settings2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAcademyStore } from '@/store/useAcademyStore';
import { SLIDE_THEMES, type SlideThemeId } from './slidePresets';

import type { PlaybackMode } from './slidePlayer';

interface SlideSettingsMenuProps {
  onStartPresent: (mode: PlaybackMode, first?: boolean) => void;
  canRecord: boolean;
  slideTheme: SlideThemeId;
  onSelectTheme: (theme: SlideThemeId) => void;
  maxRevealInFrame: number;
  previewStep: number | null;
  onAdvancePreview: () => void;
  onExport: (fmt: 'pptx' | 'pdf') => void;
}

/**
 * One compact home for everything that is not a direct editing action:
 * visual theme, reveal preview, automatic narration, marquee capture and the
 * single copy of each export command. Keeps the Slide toolbar icon-first and
 * avoids duplicate export entry points.
 */
export const SlideSettingsMenu: React.FC<SlideSettingsMenuProps> = ({
  slideTheme,
  onSelectTheme,
  maxRevealInFrame,
  previewStep,
  onAdvancePreview,
  onExport, onStartPresent, canRecord,
}) => {
  const [open, setOpen] = useState(false);
  const {
    speechConfig,
    updateSpeechConfigPartial,
    marqueeMode,
    setMarqueeMode,
    setMobileSessionPane,
  } = useAcademyStore(
    useShallow((state) => ({
      speechConfig: state.speechConfig,
      updateSpeechConfigPartial: state.updateSpeechConfigPartial,
      marqueeMode: state.marqueeMode,
      setMarqueeMode: state.setMarqueeMode,
      setMobileSessionPane: state.setMobileSessionPane,
    })),
  );
  const autoVoice = Boolean(speechConfig.autoReadStepBubble);
  const hasActivity = autoVoice || marqueeMode || slideTheme !== 'paper';

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          data-testid="slide-settings-trigger"
          aria-label="幻灯片设置"
          title="幻灯片设置：样式、自动语音、框选与导出"
          className={`relative inline-flex shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55 ${
            open
              ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
              : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]'
          }`}
        >
          <Settings2 className="h-4 w-4" aria-hidden="true" />
          {hasActivity && (
            <span
              aria-hidden="true"
              className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[var(--md-sys-color-primary)]"
            />
          )}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <SafePopoverContent data-slot="popover-content"
          align="end"
          side="bottom"
          sideOffset={8}
          data-testid="slide-settings-menu"
          aria-label="幻灯片设置菜单"
          className="no-print z-[60] max-h-[var(--radix-popover-content-available-height)] w-[min(320px,calc(100vw-16px))] overflow-y-auto rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] p-3 text-[var(--md-sys-color-on-surface)] shadow-2xl"
        >
          <div className="px-1 pb-2">
            <div className="text-jj-12-5 font-semibold">幻灯片设置</div>
            <p className="mt-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              设置主题与讲解方式，或导出整套课件。
            </p>
          </div>

          <div className="mb-3 flex flex-wrap gap-1 text-xs">
            <Popover.Close className="slide-command" onClick={() => onStartPresent('show', true)}>从头开始</Popover.Close>
            <Popover.Close className="slide-command" onClick={() => onStartPresent('show')}>从当前页开始</Popover.Close>
            <Popover.Close className="slide-command" onClick={() => onStartPresent('preview')}>预览本页</Popover.Close>
            <Popover.Close className="slide-command disabled:opacity-45" disabled={!canRecord}
              title={canRecord ? '放映时依次单击，保存后按时间自动播放' : '请先添加单击动画'}
              onClick={() => onStartPresent('record')}>记录本页单击时序</Popover.Close>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 px-1 text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]">
              <Palette className="h-3.5 w-3.5" aria-hidden="true" />
              幻灯片样式
            </div>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--md-sys-color-surface-container)] p-1" role="group" aria-label="幻灯片视觉主题">
              {(['paper', 'academic', 'dark'] as SlideThemeId[]).map((themeId) => {
                const active = slideTheme === themeId;
                return (
                  <button
                    key={themeId}
                    type="button"
                    data-testid={`slide-settings-theme-${themeId}`}
                    aria-pressed={active}
                    onClick={() => onSelectTheme(themeId)}
                    className={`flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-jj-11 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55 ${
                      active
                        ? 'bg-[var(--md-sys-color-primary-container)] font-medium text-[var(--md-sys-color-on-primary-container)]'
                        : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
                    }`}
                  >
                    {active && <Check className="h-3 w-3" aria-hidden="true" />}
                    {SLIDE_THEMES[themeId].label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="my-2.5 h-px bg-[var(--md-sys-color-outline-variant)]/70" />

          <div className="space-y-1">
            {maxRevealInFrame > 0 && (
              <button
                type="button"
                data-testid="slide-settings-preview"
                aria-pressed={previewStep !== null}
                onClick={onAdvancePreview}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55"
              >
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${previewStep !== null ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]' : 'bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)]'}`}>
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-jj-11-5 font-medium">分步预览</span>
                  <span className="block text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">
                    {previewStep === null
                      ? `按动画组检查可见内容（共 ${maxRevealInFrame} 步）`
                      : `当前动画组 ${previewStep}/${maxRevealInFrame}，再点推进`}
                  </span>
                </span>
              </button>
            )}
            <button
              type="button"
              data-testid="slide-settings-auto-voice"
              aria-pressed={autoVoice}
              onClick={() => void updateSpeechConfigPartial({ autoReadStepBubble: !autoVoice })}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55"
            >
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${autoVoice ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]' : 'bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)]'}`}>
                {autoVoice ? <Volume2 className="h-3.5 w-3.5" aria-hidden="true" /> : <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-jj-11-5 font-medium">自动播放新讲稿</span>
                <span className="block text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">
                  {autoVoice ? '已开启：新讲稿到达后自动朗读' : '已关闭：仍可在讲稿栏手动点朗读'}
                </span>
              </span>
              <span
                aria-hidden="true"
                className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${autoVoice ? 'bg-[var(--md-sys-color-primary)]' : 'bg-[var(--md-sys-color-outline-variant)]'}`}
              >
                <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-[var(--md-sys-color-surface)] shadow-sm transition-transform ${autoVoice ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
              </span>
            </button>
            <button
              type="button"
              data-testid="slide-settings-marquee"
              aria-pressed={marqueeMode}
              onClick={() => {
                setMobileSessionPane('stage');
                setMarqueeMode(!marqueeMode);
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55"
            >
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${marqueeMode ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]' : 'bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)]'}`}>
                <BoxSelect className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-jj-11-5 font-medium">{marqueeMode ? '退出框选模式' : '框选问 AI'}</span>
                <span className="block text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">
                  在舞台上框选局部画面并提问
                </span>
              </span>
            </button>
          </div>

          <div className="my-2.5 h-px bg-[var(--md-sys-color-outline-variant)]/70" />

          <div className="space-y-1.5">
            <div className="px-1 text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]">
              导出整套幻灯片
            </div>
            <button
              type="button"
              data-testid="slide-settings-export-pptx"
              onClick={() => {
                setOpen(false);
                void onExport('pptx');
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-full bg-[var(--md-sys-color-primary)] px-3.5 py-2 text-jj-11-5 font-medium text-[var(--md-sys-color-on-primary)] shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              导出 .pptx
            </button>
            <button
              type="button"
              data-testid="slide-settings-export-pdf"
              onClick={() => {
                setOpen(false);
                void onExport('pdf');
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-3.5 py-2 text-jj-11-5 font-medium text-[var(--md-sys-color-on-surface)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55"
            >
              <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
              导出 .pdf
            </button>
          </div>
        </SafePopoverContent>
      </Popover.Portal>
    </Popover.Root>
  );
};
