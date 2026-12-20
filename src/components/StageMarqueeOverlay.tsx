import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Loader2, Mic, Send, Square, X } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { startWavRecording } from '@/utils/audio';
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
export const StageMarqueeOverlay: React.FC<StageMarqueeOverlayProps> = ({
  containerRef,
  stageLabel,
  onResolveCapture,
  onPinCreated,
}) => {
  const { marqueeMode, setMarqueeMode, askRegionAndPin, transcribeWav, showToast } = useAcademyStore(
    useShallow((s) => ({ marqueeMode: s.marqueeMode, setMarqueeMode: s.setMarqueeMode, askRegionAndPin: s.askRegionAndPin, transcribeWav: s.transcribeWav, showToast: s.showToast })),
  );

  const [dragRect, setDragRect] = useState<MarqueeRect | null>(null);
  const [pendingAsk, setPendingAsk] = useState<ResolvedScreenshotAsk | null>(null);
  const [askQuestion, setAskQuestion] = useState('');
  const [submittingPin, setSubmittingPin] = useState(false);

  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const recorderRef = useRef<Awaited<ReturnType<typeof startWavRecording>> | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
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
    if (e.button !== 0 || !containerRef.current) return;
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
    if (!dragRect || !containerRef.current) return;
    const bounds = containerRef.current.getBoundingClientRect();
    const x = e.clientX - bounds.left;
    const y = e.clientY - bounds.top;
    setDragRect((prev) => (prev ? { ...prev, x2: x, y2: y } : null));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRect || !containerRef.current) return;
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

  const handleToggleAskMic = async () => {
    if (transcribing) return;
    if (recording && recorderRef.current) {
      setRecording(false);
      setTranscribing(true);
      try {
        const wav = await recorderRef.current.stop();
        recorderRef.current = null;
        const text = await transcribeWav(wav);
        if (text) {
          setAskQuestion((prev) => (prev ? `${prev} ${text}` : text));
        }
      } finally {
        setTranscribing(false);
      }
      return;
    }

    try {
      const handle = await startWavRecording();
      recorderRef.current = handle;
      setRecording(true);
    } catch (err) {
      showToast(`无法访问麦克风：${String(err)}`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingAsk || !askQuestion.trim() || submittingPin) return;
    setSubmittingPin(true);
    try {
      const created = await askRegionAndPin({
        x: pendingAsk.flowPinX,
        y: pendingAsk.flowPinY,
        question: askQuestion.trim(),
        askMode: 'image',
        imageBase64: pendingAsk.snapshotDataUrl || undefined,
      });
      setPendingAsk(null);
      setAskQuestion('');
      if (created && onPinCreated) {
        onPinCreated(created.id);
      }
    } finally {
      setSubmittingPin(false);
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
          className="no-print absolute inset-0 z-30 cursor-crosshair bg-[var(--md-sys-color-primary)]/[0.03]"
        >
          <div className="pointer-events-auto absolute top-3 left-1/2 -translate-x-1/2 flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)]/95 border border-[var(--md-sys-color-primary)]/45 shadow-xl text-xs whitespace-nowrap">
            <span className="w-2 h-2 rounded-full bg-[var(--md-sys-color-primary)] jj-live-pulse" />
            <span>拖拽框选{stageLabel}区域截图提问，回复将作为小标签插在原地</span>
            <button
              type="button"
              onPointerDown={(ev) => ev.stopPropagation()}
              onClick={(ev) => {
                ev.stopPropagation();
                setMarqueeMode(false);
                setPendingAsk(null);
              }}
              className="px-2 py-0.5 rounded-full text-jj-11 bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-primary-container)]"
            >
              退出 (Esc)
            </button>
          </div>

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
          style={{ left: pendingAsk.screenX, top: pendingAsk.screenY }}
          data-testid="region-ask-popover"
          className="no-print absolute z-40 w-[min(340px,calc(100vw-24px))] rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-primary)]/45 shadow-2xl overflow-hidden"
        >
          <div className="px-3.5 py-2.5 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <img
                src="/sprites/curious.webp"
                alt="whale"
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
              className="p-1 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-3 space-y-2.5">
            {pendingAsk.snapshotDataUrl && (
              <div className="rounded-xl overflow-hidden border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-scrim)]/20">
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
                autoFocus
                value={askQuestion}
                onChange={(e) => setAskQuestion(e.target.value)}
                placeholder={
                  recording ? '正在聆听语音...' : '针对框选截图提问（例：这一步为什么这样变形？）'
                }
                className="flex-1 px-3 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
              />
              <button
                type="button"
                onClick={() => void handleToggleAskMic()}
                disabled={transcribing}
                className={`p-2 rounded-full transition-colors ${
                  recording
                    ? 'bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-error)] jj-live-pulse'
                    : 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-primary)]'
                }`}
                title={recording ? '点击停止录音转写' : '语音提问 (ASR)'}
              >
                {transcribing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : recording ? (
                  <Square className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Mic className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="submit"
                disabled={!askQuestion.trim() || submittingPin}
                className="p-2 rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-45"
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
