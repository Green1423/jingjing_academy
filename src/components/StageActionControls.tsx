import { SafeDropdownContent, SafePopoverContent } from '@/components/ui/SafeMenuContent';
import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { BoxSelect, Download, MoreHorizontal, Volume2, VolumeX } from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { StageKind } from '@/types/models';
import { exportArtifactWithDialog } from '@/api/kernel';

interface StageActionControlsProps {
  stage: Exclude<StageKind, 'none'>;
  /** Whether to show marquee screenshot-ask button (applicable to visual stages: canvas/mindmap/slide). */
  showMarquee?: boolean;
  /** Collapse all controls into a single compact `⋯` popover button (ideal beside the Search box). */
  collapsed?: boolean;
  /** Optional extra class on wrapper */
  className?: string;
}

/**
 * Unified stage-level utility controls moved out of TopBar:
 * - 框选问 AI (marquee screenshot ask)
 * - 讲解语音 (default narration TTS switch)
 * - 导出 (context-aware format menu)
 */
export const StageActionControls: React.FC<StageActionControlsProps> = ({
  stage,
  showMarquee = stage === 'canvas' || stage === 'mindmap' || stage === 'slide',
  collapsed = false,
  className = '',
}) => {
  const { docTitle,
    marqueeMode,
    setMarqueeMode,
    setMobileSessionPane,
    speechConfig,
    updateSpeechConfigPartial,
    showToast, } = useAcademyStore(
    useShallow((s) => ({ docTitle: s.doc.title, marqueeMode: s.marqueeMode, setMarqueeMode: s.setMarqueeMode, setMobileSessionPane: s.setMobileSessionPane, speechConfig: s.speechConfig, updateSpeechConfigPartial: s.updateSpeechConfigPartial, showToast: s.showToast })),
  );

  const handleExport = async (
    fmt: 'pptx' | 'xmind' | 'mm' | 'excalidraw' | 'svg' | 'mmd' | 'pdf',
  ) => {
    try {
      const safeName = docTitle.replace(/[^\w\u4e00-\u9fa5-]+/g, '_').replace(/^_+|_+$/g, '') || (fmt === 'pptx' ? 'slide-deck' : 'export');
      const res = await exportArtifactWithDialog(fmt, safeName);
      if (res) showToast(`已导出：${res}`);
    } catch (e) {
      showToast(`导出失败：${String(e)}`);
    }
  };

  const toggleVoice = () => {
    // This is an eligibility switch for FUTURE automatic narration only.
    // Starting/stopping the current readout is a separate manual action.
    void updateSpeechConfigPartial({ autoReadStepBubble: !speechConfig.autoReadStepBubble });
  };

  const toggleMarquee = () => {
    setMobileSessionPane('stage');
    setMarqueeMode(!marqueeMode);
  };

  if (collapsed) {
    const hasActiveIndicator = marqueeMode || speechConfig.autoReadStepBubble;
    return (
      <Popover.Root>
        <Popover.Trigger asChild>
          <button
            type="button"
            className={`relative p-1.5 rounded-full transition-colors ${
              marqueeMode
                ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)]'
                : 'hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)]'
            } ${className}`}
            title="更多舞台工具（框选问 AI / 讲解语音 / 导出）"
          >
            <MoreHorizontal className="w-4 h-4" />
            {hasActiveIndicator && (
              <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-primary)]" />
            )}
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <SafePopoverContent data-slot="popover-content"
            align="end"
            sideOffset={8}
            className="z-50 w-56 max-h-[var(--radix-popover-content-available-height)] overflow-y-auto overscroll-contain p-2 rounded-2xl bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl text-xs space-y-1"
          >
            {showMarquee && (
              <button
                type="button"
                onClick={toggleMarquee}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl transition-colors ${
                  marqueeMode
                    ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] font-medium'
                    : 'hover:bg-[var(--md-sys-color-surface-container-highest)]'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <BoxSelect className="w-3.5 h-3.5" />
                  <span>{marqueeMode ? '退出框选模式' : '框选问 AI'}</span>
                </span>
                {marqueeMode && <span className="text-jj-10">进行中</span>}
              </button>
            )}

            <button
              type="button"
              onClick={toggleVoice}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl transition-colors ${
                speechConfig.autoReadStepBubble
                  ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium'
                  : 'hover:bg-[var(--md-sys-color-surface-container-highest)]'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                {speechConfig.autoReadStepBubble ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
                <span>自动播放新讲稿</span>
              </span>
              <span className="text-jj-10 opacity-80">
                {speechConfig.autoReadStepBubble ? '已开' : '已关'}
              </span>
            </button>

            <div className="my-1 h-px bg-[var(--md-sys-color-outline-variant)]" />
            <div className="px-3 py-1 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)] flex items-center gap-1.5">
              <Download className="w-3 h-3" />
              <span>导出</span>
            </div>

            {stage === 'slide' && (
              <button
                type="button"
                onClick={() => void handleExport('pptx')}
                className="w-full text-left px-3 py-1.5 rounded-xl hover:bg-[var(--md-sys-color-surface-container-highest)]"
              >
                导出 Slide (.pptx)
              </button>
            )}
            {stage === 'mindmap' && (
              <>
                <button
                  type="button"
                  onClick={() => void handleExport('xmind')}
                  className="w-full text-left px-3 py-1.5 rounded-xl hover:bg-[var(--md-sys-color-surface-container-highest)]"
                >
                  导出思维导图 (.xmind)
                </button>
                <button
                  type="button"
                  onClick={() => void handleExport('mm')}
                  className="w-full text-left px-3 py-1.5 rounded-xl hover:bg-[var(--md-sys-color-surface-container-highest)]"
                >
                  导出思维导图 (.mm)
                </button>
              </>
            )}
            {stage === 'canvas' && (
              <>
                <button
                  type="button"
                  onClick={() => void handleExport('excalidraw')}
                  className="w-full text-left px-3 py-1.5 rounded-xl hover:bg-[var(--md-sys-color-surface-container-highest)]"
                >
                  导出画布 (.excalidraw)
                </button>
                <button
                  type="button"
                  onClick={() => void handleExport('svg')}
                  className="w-full text-left px-3 py-1.5 rounded-xl hover:bg-[var(--md-sys-color-surface-container-highest)]"
                >
                  导出矢量图 (.svg)
                </button>
                <button
                  type="button"
                  onClick={() => void handleExport('mmd')}
                  className="w-full text-left px-3 py-1.5 rounded-xl hover:bg-[var(--md-sys-color-surface-container-highest)]"
                >
                  导出 Mermaid (.mmd)
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void handleExport('pdf')}
              className="w-full text-left px-3 py-1.5 rounded-xl hover:bg-[var(--md-sys-color-surface-container-highest)]"
            >
              打印 / 导出 (.pdf)
            </button>
          </SafePopoverContent>
        </Popover.Portal>
      </Popover.Root>
    );
  }

  return (
    <div className={`inline-flex items-center gap-1 shrink-0 ${className}`}>
      {showMarquee && (
        <button
          type="button"
          onClick={toggleMarquee}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
            marqueeMode
              ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] ring-1 ring-[var(--md-sys-color-tertiary)]/50'
              : 'hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)]'
          }`}
          title="拖拽框选截图问 AI，回复插在原地"
        >
          <BoxSelect className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{marqueeMode ? '拖框中...' : '框选问 AI'}</span>
        </button>
      )}

      <button
        type="button"
        onClick={toggleVoice}
        className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
          speechConfig.autoReadStepBubble
            ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
            : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]'
        }`}
        title={
          speechConfig.autoReadStepBubble
            ? '自动播放新讲稿：已开启（不影响手动开始/停止当前语音）'
            : '自动播放新讲稿：已关闭（仍可手动开始播放语音）'
        }
      >
        {speechConfig.autoReadStepBubble ? (
          <Volume2 className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
        ) : (
          <VolumeX className="w-3.5 h-3.5" />
        )}
        <span className="hidden lg:inline">
          {speechConfig.autoReadStepBubble ? '自动语音开' : '自动语音'}
        </span>
      </button>

      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs hover:bg-[var(--md-sys-color-surface-container-high)] whitespace-nowrap transition-colors"
            title="导出当前舞台内容"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">导出</span>
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <SafeDropdownContent data-slot="menu-content"
            align="end"
            sideOffset={8}
            className="z-50 w-52 p-1.5 rounded-2xl bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl text-xs"
          >
            {stage === 'slide' && (
              <DropdownMenu.Item
                onSelect={() => void handleExport('pptx')}
                className="px-3 py-2 rounded-xl cursor-pointer outline-none hover:bg-[var(--md-sys-color-surface-container-highest)]"
              >
                导出 Slide (.pptx)
              </DropdownMenu.Item>
            )}
            {stage === 'mindmap' && (
              <>
                <DropdownMenu.Item
                  onSelect={() => void handleExport('xmind')}
                  className="px-3 py-2 rounded-xl cursor-pointer outline-none hover:bg-[var(--md-sys-color-surface-container-highest)]"
                >
                  导出思维导图 (.xmind)
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  onSelect={() => void handleExport('mm')}
                  className="px-3 py-2 rounded-xl cursor-pointer outline-none hover:bg-[var(--md-sys-color-surface-container-highest)]"
                >
                  导出思维导图 (.mm)
                </DropdownMenu.Item>
              </>
            )}
            {stage === 'canvas' && (
              <>
                <DropdownMenu.Item
                  onSelect={() => void handleExport('excalidraw')}
                  className="px-3 py-2 rounded-xl cursor-pointer outline-none hover:bg-[var(--md-sys-color-surface-container-highest)]"
                >
                  导出画布 (.excalidraw)
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  onSelect={() => void handleExport('svg')}
                  className="px-3 py-2 rounded-xl cursor-pointer outline-none hover:bg-[var(--md-sys-color-surface-container-highest)]"
                >
                  导出矢量图 (.svg)
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  onSelect={() => void handleExport('mmd')}
                  className="px-3 py-2 rounded-xl cursor-pointer outline-none hover:bg-[var(--md-sys-color-surface-container-highest)]"
                >
                  导出 Mermaid (.mmd)
                </DropdownMenu.Item>
              </>
            )}
            <DropdownMenu.Item
              onSelect={() => void handleExport('pdf')}
              className="px-3 py-2 rounded-xl cursor-pointer outline-none hover:bg-[var(--md-sys-color-surface-container-highest)]"
            >
              打印 / 导出 (.pdf)
            </DropdownMenu.Item>
          </SafeDropdownContent>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
};
