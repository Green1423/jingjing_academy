import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Loader2, Mic, Send, Square, X } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { startWavRecording } from '@/utils/audio';
import { useVoiceTranscription } from '@/hooks/useVoiceTranscription';
import { SHADOW_CLASSES } from '@/theme/palette';

export interface MarqueeRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ResolvedScreenshotAsk {
  screenX: number;
  screenY: number;
  flowPinX: number;
  flowPinY: number;
  snapshotDataUrl: string;
}

interface StageMarqueeOverlayProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  stageLabel: string;
  onResolveCapture: (rect: MarqueeRect, containerRect: DOMRect) => ResolvedScreenshotAsk | null;
  onPinCreated?: (pinId: string) => void;
}

/**
 * Universal screenshot-only marquee overlay shared across Canvas, Mindmap, and Slide stages.
 * Text questions are initiated via right-click on selected text (AppContextMenu).
 */
export const StageMarqueeOverlay: React.FC<StageMarqueeOverlayProps> = (props) => {
  const owner = useAcademyStore(s => s.marqueeMode ? JSON.stringify([s.doc.id, s.activeSessionId]) : null);
  return owner ? <ActiveMarquee key={owner} {...props} /> : null;
};

const ActiveMarquee: React.FC<StageMarqueeOverlayProps> = ({
  containerRef,
  stageLabel,
  onResolveCapture,
  onPinCreated,
}) => {
  const { marqueeMode, setMarqueeMode, askRegionAndPin, showToast } = useAcademyStore(
    useShallow((s) => ({ marqueeMode: s.marqueeMode, setMarqueeMode: s.setMarqueeMode, askRegionAndPin: s.askRegionAndPin, showToast: s.showToast })),
  );

  const [dragRect, setDragRect] = useState<MarqueeRect | null>(null);
  const [pendingAsk, setPendingAsk] = useState<ResolvedScreenshotAsk | null>(null);
  const [askQuestion, setAskQuestion] = useState('');
  const [submittingPin, setSubmittingPin] = useState(false);

  const pointer = useRef<number | null>(null);
  const generation = useRef(0);
  const [starting, setStarting] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const voice = useVoiceTranscription(pendingAsk, text => {
    setAskQuestion(prev => prev ? `${prev} ${text}` : text);
  }, setTranscribing);
  const recorderRef = useRef<Awaited<ReturnType<typeof startWavRecording>> | null>(null);

  React.useLayoutEffect(() => {
    setStarting(false);
    setRecording(false);
    setTranscribing(false);
    setSubmittingPin(false);
    return () => {
      generation.current++;
      const recording = recorderRef.current;
      recorderRef.current = null;
      if (recording) void recording.stop().catch(() => undefined);
    };
  }, [pendingAsk]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing && !e.defaultPrevented && !document.querySelector('[role=dialog], [role=alertdialog]')) {
        if (pendingAsk) {
          setPendingAsk(null);
          setAskQuestion('');
        } else if (marqueeMode) {
          setMarqueeMode(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [marqueeMode, pendingAsk, setMarqueeMode]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || pointer.current !== null || !containerRef.current) return;
    if (pendingAsk) {
      setPendingAsk(null);
      setAskQuestion('');
      return;
    }
    pointer.current = e.pointerId;
    e.preventDefault();
    e.stopPropagation();
    const bounds = containerRef.current.getBoundingClientRect();
    const x = e.clientX - bounds.left;
    const y = e.clientY - bounds.top;
    setPendingAsk(null);
    setDragRect({ x1: x, y1: y, x2: x, y2: y });
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointer.current !== e.pointerId || !dragRect || !containerRef.current) return;
    const bounds = containerRef.current.getBoundingClientRect();
    const x = e.clientX - bounds.left;
    const y = e.clientY - bounds.top;
    setDragRect((prev) => (prev ? { ...prev, x2: x, y2: y } : null));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointer.current !== e.pointerId || !dragRect || !containerRef.current) return;
    pointer.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const rect = dragRect;
    setDragRect(null);

    const w = Math.abs(rect.x2 - rect.x1);
    const h = Math.abs(rect.y2 - rect.y1);
    if (w < 18 || h < 18) return;

    const bounds = containerRef.current.getBoundingClientRect();
    const resolved = onResolveCapture(rect, bounds);
    if (resolved) {
      setPendingAsk(resolved);
    }
  };

  const cancelDrag = (e: React.PointerEvent) => {
    if (pointer.current !== e.pointerId) return;
    pointer.current = null;
    setDragRect(null);
  };

  const handleToggleAskMic = async () => {
    if (starting || transcribing || submittingPin) return;
    const run = generation.current;
    const active = recorderRef.current;
    if (active) {
      recorderRef.current = null;
      setRecording(false);
      setTranscribing(true);
      try {
        const wav = await active.stop();
        if (run !== generation.current) return;
        await voice.transcribe(wav);
      } catch (error) {
        if (run === generation.current) showToast(`语音提问失败：${String(error)}`);
      } finally {
        if (run === generation.current) setTranscribing(false);
      }
      return;
    }

    voice.discard();
    setStarting(true);
    try {
      const handle = await startWavRecording();
      if (run !== generation.current) {
        void handle.stop().catch(() => undefined);
        return;
      }
      recorderRef.current = handle;
      setRecording(true);
    } catch (err) {
      if (run === generation.current) showToast(`无法访问麦克风：${String(err)}`);
    } finally {
      if (run === generation.current) setStarting(false);
    }
  };

  const micBusy = recording || starting || transcribing;
  const micLabel = starting ? '正在启动麦克风' : transcribing ? '正在转写' : recording ? '停止录音并转写' : '语音提问';
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingAsk || !askQuestion.trim() || submittingPin || micBusy) return;
    const run = generation.current;
    voice.discard();
    setSubmittingPin(true);
    try {
      const created = await askRegionAndPin({
        x: pendingAsk.flowPinX,
        y: pendingAsk.flowPinY,
        question: askQuestion.trim(),
        askMode: 'image',
        imageBase64: pendingAsk.snapshotDataUrl || undefined,
      });
      if (!created || generation.current !== run) return;
      setMarqueeMode(false);
      onPinCreated?.(created.id);
    } finally {
      if (generation.current === run) setSubmittingPin(false);
    }
  };

  const rectStyle = dragRect
    ? {
        left: Math.min(dragRect.x1, dragRect.x2),
        top: Math.min(dragRect.y1, dragRect.y2),
        width: Math.abs(dragRect.x2 - dragRect.x1),
        height: Math.abs(dragRect.y2 - dragRect.y1),
      }
    : null;

  return (
    <>
      {marqueeMode && (
        <div
          data-testid="marquee-overlay"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={cancelDrag}
          onLostPointerCapture={cancelDrag}
          className="no-print absolute inset-0 z-30 touch-none cursor-crosshair bg-[var(--md-sys-color-primary)]/[0.03]"
        >
          {!pendingAsk && <div className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 max-w-[calc(100%-1rem)] flex items-center gap-2 px-2 py-0.5 rounded-full bg-[var(--md-sys-color-surface-container-high)]/95 border border-[var(--md-sys-color-primary)]/45 shadow-xl text-xs whitespace-nowrap">
            <span className="w-2 h-2 rounded-full bg-[var(--md-sys-color-primary)] jj-live-pulse" />
            <span className="truncate">拖动框选{stageLabel}区域提问</span>
            <button
              type="button"
              onPointerDown={(ev) => ev.stopPropagation()}
              onClick={(ev) => {
                ev.stopPropagation();
                setMarqueeMode(false);
                setPendingAsk(null);
              }}
              className="pointer-events-auto shrink-0 px-3 min-h-9 rounded-full text-jj-11 bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-primary-container)]"
            >
              退出 (Esc)
            </button>
          </div>}

          {rectStyle && (
            <div
              style={rectStyle}
              className={`pointer-events-none absolute rounded-xl border-2 border-dashed border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary)]/14 ${SHADOW_CLASSES.marquee}`}
            />
          )}
        </div>
      )}

      {pendingAsk && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          aria-label="框选截图提问"
          style={{
            left: `clamp(8px, ${pendingAsk.screenX}px, 100% - 348px)`,
            top: `clamp(8px, ${pendingAsk.screenY}px, 100% - 278px)`,
          }}
          data-testid="region-ask-popover"
          className="jj-ask-panel no-print absolute z-40 w-[min(340px,calc(100%-16px))] max-h-[calc(100%-16px)] rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-primary)]/45 shadow-2xl overflow-y-auto overscroll-contain"
        >
          <div className="pl-3 pr-1 py-1 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <img
                src="/sprites/curious.webp"
                alt=""
                className="w-5 h-5 object-contain"
                draggable={false}
              />
              <span className="text-xs font-semibold">框选截图提问 · 原地插标签</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setPendingAsk(null);
                setAskQuestion('');
              }}
              aria-label="关闭框选提问"
              className="grid place-items-center size-9 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-2 space-y-2">
            {pendingAsk.snapshotDataUrl && (
              <div className="jj-ask-preview rounded-xl overflow-hidden border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-scrim)]/20">
                <img
                  src={pendingAsk.snapshotDataUrl}
                  alt="框选截图预览"
                  className="w-full max-h-[125px] object-contain"
                />
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <input
                type="text"
                aria-label="截图问题"
                disabled={submittingPin}
                autoFocus
                value={askQuestion}
                onChange={(e) => setAskQuestion(e.target.value)}
                placeholder={
                  recording ? '正在聆听语音...' : '这一步为什么这样变形？'
                }
                className="min-w-0 flex-1 min-h-10 px-3 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
              />
              <button
                type="button"
                onClick={() => void handleToggleAskMic()}
                aria-label={micLabel}
                aria-pressed={recording}
                disabled={starting || transcribing || submittingPin}
                className={`size-10 grid place-items-center rounded-full transition-colors ${
                  recording
                    ? 'bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-error)] jj-live-pulse'
                    : 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-primary)]'
                }`}
                title={micLabel}
              >
                {starting || transcribing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : recording ? (
                  <Square className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Mic className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="submit"
                aria-label={submittingPin ? '提问中' : '提问并插入批注'}
                disabled={!askQuestion.trim() || submittingPin || micBusy}
                className="size-10 grid place-items-center rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-45"
                title="提问并在原地插小标签"
              >
                {submittingPin ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        </form>
      )}
    </>
  );
};
