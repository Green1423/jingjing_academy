import { trackPointerDrag } from '@/utils/pointerDrag';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { GripHorizontal, RotateCcw, Volume2 } from 'lucide-react';
import type { CompanionPose } from '@/types/models';
import { useAcademyStore } from '@/store/useAcademyStore';
import { InlineMath } from '@/components/MathMarkdown';
import { AskUserCard } from '@/components/AskUserCard';
import { CommandApprovalCard } from '@/components/CommandApprovalCard';
import { SHADOW_CLASSES } from '@/theme/palette';
import { normalizeCompanionRichText, splitNarrationSegments, stripCompanionTags } from '@/utils/narration';
import { NARRATION_TTS_SEGMENT_MAX_CHARS } from '@/utils/ttsReadScript';
import { ThinkingDots } from '@/components/ui/ThinkingDots';

const POSE_LABELS: Record<CompanionPose, string> = {
  explaining: '指重点',
  thinking: '思考中',
  caution: '注意避坑',
  celebrating: '答对啦',
  idle: '伴学待机',
  writing: '板书中',
  handover: '轮到你啦',
  curious: '追问探查',
};

interface CompanionAvatarProps {
  pose: CompanionPose;
  isThinking: boolean;
  bubble: string | null;
  onOpenDrawer?: () => void;
  size?: 'sm' | 'md' | 'lg';
  bubbleSide?: 'left' | 'right';
  draggable?: boolean;
  hideBubble?: boolean;
}

export const CompanionAvatar: React.FC<CompanionAvatarProps> = ({
  pose,
  isThinking,
  bubble,
  onOpenDrawer,
  size = 'md',
  bubbleSide = 'left',
  draggable = true,
  hideBubble = false,
}) => {
  const { speakText,
    prepareNarrationRead,
    narrationRead,
    ttsPlayback,
    config: runtimeConfig,
    lessonCompleted,
    lessonNarrationPending,
    pendingQuestion,
    pendingApproval,
    focusManualOffset,
    setFocusManualOffset,
    resetFocusManualOffset, } = useAcademyStore(
    useShallow((s) => ({ speakText: s.speakText, prepareNarrationRead: s.prepareNarrationRead, narrationRead: s.narrationRead, ttsPlayback: s.ttsPlayback, config: s.config, lessonCompleted: s.lessonCompleted, lessonNarrationPending: s.lessonNarrationPending, pendingQuestion: s.pendingQuestion, pendingApproval: s.pendingApproval, focusManualOffset: s.focusManualOffset, setFocusManualOffset: s.setFocusManualOffset, resetFocusManualOffset: s.resetFocusManualOffset })),
  );
  const [dragging, setDragging] = useState(false);
  const dragOriginRef = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
    origDx: number;
    origDy: number;
    moved: boolean;
  } | null>(null);

  const effectivePose: CompanionPose = isThinking ? 'thinking' : pose;
  const completedBadge = lessonCompleted && !lessonNarrationPending && !isThinking;
  const isOffset = draggable && (focusManualOffset.dx !== 0 || focusManualOffset.dy !== 0);
  const richBubble = bubble ? normalizeCompanionRichText(bubble) : '';
  const speechBubble = bubble ? stripCompanionTags(bubble).trim() : '';
  const readConfigKey = `${runtimeConfig.ttsScriptProvider}/${runtimeConfig.ttsScriptModel}/${runtimeConfig.ttsScriptReasoningEffort}`;
  const readState =
    narrationRead?.source === speechBubble && narrationRead.signature === readConfigKey
      ? narrationRead
      : null;
  const displayText = readState?.ready ? readState.text : richBubble;
  const segments = useMemo(
    () => splitNarrationSegments(displayText, NARRATION_TTS_SEGMENT_MAX_CHARS),
    [displayText],
  );
  const [manualPageIndex, setManualPageIndex] = useState(0);
  // Legacy standalone avatar: split the original rich script for display; TTS
  // indexes align because speechPages are converted from these same pages.
  const safePageIndex = Math.min(manualPageIndex, Math.max(0, segments.length - 1));
  const currentRich = segments[safePageIndex] ?? '';

  useEffect(() => {
    setManualPageIndex(0);
  }, [richBubble]);

  // Conversion prepares speech only; the visible bubble remains the original
  // narration. In Step mode NarrationDock is the visible surface.
  useEffect(() => {
    if (!speechBubble || hideBubble) return;
    void prepareNarrationRead(speechBubble);
  }, [speechBubble, hideBubble, readConfigKey, prepareNarrationRead]);

  useEffect(() => {
    if (hideBubble || ttsPlayback?.source !== speechBubble) return;
    setManualPageIndex(Math.min(Math.max(0, ttsPlayback.segmentIndex), Math.max(0, segments.length - 1)));
  }, [hideBubble, speechBubble, ttsPlayback?.source, ttsPlayback?.segmentIndex, segments.length]);

  const imgSize =
    size === 'lg'
      ? 'w-14 h-14 md:w-20 md:h-20'
      : size === 'sm'
        ? 'w-11 h-11 md:w-12 md:h-12'
        : 'w-12 h-12 md:w-16 md:h-16';

  useEffect(() => {
    if (!dragging) return;
    const origin = dragOriginRef.current;
    if (!origin) return;
    const onMove = (e: PointerEvent) => {
      const deltaX = e.clientX - origin.clientX;
      const deltaY = e.clientY - origin.clientY;
      if (!origin.moved && Math.abs(deltaX) <= 4 && Math.abs(deltaY) <= 4) return;
      origin.moved = true;
      setFocusManualOffset({
        dx: Math.round(origin.origDx + deltaX),
        dy: Math.round(origin.origDy + deltaY),
      });
    };
    return trackPointerDrag(window, origin.pointerId, onMove, event => {
      if (event) {
        onMove(event);
      } else {
        if (origin.moved) setFocusManualOffset({ dx: origin.origDx, dy: origin.origDy });
        dragOriginRef.current = null;
      }
      setDragging(false);
    });
  }, [dragging, setFocusManualOffset]);

  const handleAvatarPointerDown = (e: React.PointerEvent) => {
    if (!draggable || dragging || !e.isPrimary || e.button !== 0) return;
    e.stopPropagation();
    dragOriginRef.current = {
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      origDx: focusManualOffset.dx,
      origDy: focusManualOffset.dy,
      moved: false,
    };
    setDragging(true);
  };

  const handleAvatarClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (dragOriginRef.current?.moved) {
      dragOriginRef.current = null;
      return;
    }
    onOpenDrawer?.();
  };

  const goToPage = (next: number) => {
    const clamped = Math.max(0, Math.min(segments.length - 1, next));
    setManualPageIndex(clamped);
  };

  return (
    <div
      data-testid="companion-avatar"
      data-pose={effectivePose}
      style={{
        transform: isOffset
          ? `translate3d(${focusManualOffset.dx}px, ${focusManualOffset.dy}px, 0)`
          : undefined,
      }}
      className={`relative flex ${
        bubbleSide === 'right' ? 'flex-row' : 'flex-row-reverse'
      } items-end gap-2 md:gap-2.5 pointer-events-auto select-none max-w-[calc(100vw-24px)] ${
        dragging ? 'z-50' : ''
      }`}
    >
      {hideBubble && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-10 h-3 w-3 rotate-45 rounded-sm bg-[var(--md-sys-color-primary)] shadow-sm ${
            bubbleSide === 'left' ? 'right-0 translate-x-1/2' : 'left-0 -translate-x-1/2'
          }`}
        />
      )}
      <div className="group relative flex flex-col items-center">
        <button
          type="button"
          onPointerDown={handleAvatarPointerDown}
          onClick={handleAvatarClick}
          title={
            draggable
              ? '拖拽可自由调整焦点位置；单击展开/收起对话抽屉'
              : '小鲸鱼实时跟随当前讲解对象；单击展开/收起对话抽屉'
          }
          className={`relative flex flex-col items-center focus:outline-none ${
            !draggable ? 'cursor-pointer' : dragging ? 'touch-none cursor-grabbing scale-105' : 'touch-none cursor-grab'
          } ${effectivePose === 'celebrating' ? 'animate-jj-hop' : effectivePose === 'caution' ? 'animate-jj-wobble' : ''} transition-transform`}
        >
          {draggable && (
            <span className="opacity-0 group-hover:opacity-100 transition-opacity absolute -top-2.5 px-1.5 py-0.5 rounded-full bg-[var(--md-sys-color-surface-container-highest)]/90 border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)] shadow-xs">
              <GripHorizontal className="w-3 h-3" />
            </span>
          )}
          <span className="inline-flex">
            <img
              src={`/sprites/${effectivePose}.webp`}
              alt={`小鲸鱼 · ${POSE_LABELS[effectivePose]}`}
              className={`${imgSize} object-contain ${SHADOW_CLASSES.avatar} transition-transform duration-300 group-hover:scale-105 ${
                dragging ? '' : effectivePose === 'thinking' || effectivePose === 'writing' ? 'animate-companion-float' : ''
              }`}
              draggable={false}
            />
          </span>
          <span
            className={`mt-0.5 px-2 py-0.5 rounded-full text-jj-10 font-medium border shadow-sm ${
              completedBadge
                ? 'bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)] border-[var(--md-sys-color-mastery)]/40'
                : 'bg-[var(--md-sys-color-surface-container-high)]/95 text-[var(--md-sys-color-on-surface-variant)] border-[var(--md-sys-color-outline-variant)]'
            }`}
          >
            {completedBadge ? '本节完成 ✓' : POSE_LABELS[effectivePose]}
          </span>
        </button>

        {isOffset && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              resetFocusManualOffset();
            }}
            className="mt-1 inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-jj-9-5 bg-[var(--md-sys-color-surface-container-high)]/95 hover:bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-primary-container)] border border-[var(--md-sys-color-outline-variant)] shadow transition-colors"
            title="恢复小鲸鱼自动跟随讲解焦点位置"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            <span>归位</span>
          </button>
        )}
      </div>

      {!hideBubble && (pendingQuestion ? (
        <div className="mb-1 animate-fade-in-up">
          <AskUserCard variant="floating" />
        </div>
      ) : pendingApproval ? (
        <div
          data-testid="companion-approval-bubble"
          className="mb-1 w-[min(390px,74vw)] animate-fade-in-up"
        >
          <CommandApprovalCard variant="bubble" />
        </div>
      ) : speechBubble ? (
        <div
          className={`mb-2 max-w-[min(360px,74vw)] md:max-w-[390px] px-3.5 md:px-4 py-2.5 md:py-3 rounded-2xl ${
            bubbleSide === 'right' ? 'rounded-bl-sm' : 'rounded-br-sm'
          } bg-[var(--md-sys-color-surface-container-high)]/95 border border-[var(--md-sys-color-outline-variant)] shadow-xl text-jj-12-5 md:text-jj-13 leading-relaxed text-[var(--md-sys-color-on-surface)] transition duration-300 ${
            isThinking ? 'opacity-85 border-[var(--md-sys-color-primary)]/40' : 'opacity-100'
          }`}
        >
          {isThinking && (
            <div className="mb-1.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[var(--md-sys-color-primary-container)]/70 text-jj-10-5 font-medium text-[var(--md-sys-color-primary)]">
              <span>Thinking</span>
              <ThinkingDots />
            </div>
          )}
          <div className="flex items-start gap-2">
            <InlineMath text={currentRich} className="flex-1 min-w-0 whitespace-pre-wrap break-words" />
            <button
              type="button"
              onClick={() => void speakText(speechBubble, safePageIndex)}
              aria-label="开始播放讲解语音"
              className="mt-0.5 p-1 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container-highest)] shrink-0"
              title="开始播放讲解语音（独立于自动播放开关）"
            >
              <Volume2 className="w-3.5 h-3.5" />
            </button>
          </div>
          {segments.length > 1 && (
            <div className="mt-2 flex items-center justify-end gap-1.5 text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">
              <button
                type="button"
                data-testid="companion-page-prev"
                aria-label="上一段讲解"
                disabled={safePageIndex === 0}
                onClick={() => goToPage(safePageIndex - 1)}
                className="w-6 h-6 rounded-full border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-highest)] disabled:opacity-35 transition-colors"
              >
                ‹
              </button>
              <span data-testid="companion-page-indicator" className="tabular-nums">
                {safePageIndex + 1} / {segments.length}
              </span>
              <button
                type="button"
                data-testid="companion-page-next"
                aria-label="下一段讲解"
                disabled={safePageIndex >= segments.length - 1}
                onClick={() => goToPage(safePageIndex + 1)}
                className="w-6 h-6 rounded-full border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-highest)] disabled:opacity-35 transition-colors"
              >
                ›
              </button>
              <span className="ml-0.5">分段</span>
            </div>
          )}
        </div>
      ) : isThinking ? (
        <button
          type="button"
          onClick={onOpenDrawer}
          className="mb-3 px-3.5 py-2 rounded-full bg-[var(--md-sys-color-surface-container-high)]/95 border border-[var(--md-sys-color-primary)]/35 shadow-lg flex items-center gap-2 text-xs font-medium text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container-highest)] transition-colors"
        >
          <span className="tracking-wide">Thinking</span>
          <ThinkingDots className="scale-125" />
        </button>
      ) : null)}
    </div>
  );
};
