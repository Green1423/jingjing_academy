import React, { useEffect, useRef, useState } from 'react';
import { GripHorizontal, RotateCcw, Volume2 } from 'lucide-react';
import type { CompanionPose } from '@/types/models';
import { useAcademyStore } from '@/store/useAcademyStore';
import { InlineMath } from '@/components/MathMarkdown';
import { AskUserCard } from '@/components/AskUserCard';
import { SHADOW_CLASSES } from '@/theme/palette';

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
  const {
    speakText,
    speechConfig,
    lessonCompleted,
    pendingQuestion,
    focusManualOffset,
    setFocusManualOffset,
    resetFocusManualOffset,
  } = useAcademyStore();

  const [dragging, setDragging] = useState(false);
  const dragOriginRef = useRef<{
    clientX: number;
    clientY: number;
    origDx: number;
    origDy: number;
    moved: boolean;
  } | null>(null);

  const effectivePose: CompanionPose = isThinking ? 'thinking' : pose;
  const completedBadge = lessonCompleted && !isThinking;
  const isOffset = draggable && (focusManualOffset.dx !== 0 || focusManualOffset.dy !== 0);

  const imgSize =
    size === 'lg'
      ? 'w-14 h-14 md:w-20 md:h-20'
      : size === 'sm'
        ? 'w-11 h-11 md:w-12 md:h-12'
        : 'w-12 h-12 md:w-16 md:h-16';

  useEffect(() => {
    if (!isThinking && bubble && speechConfig.autoReadStepBubble) {
      void speakText(bubble);
    }
  }, [bubble, isThinking, speechConfig.autoReadStepBubble, speakText]);

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      const origin = dragOriginRef.current;
      if (!origin) return;
      const deltaX = e.clientX - origin.clientX;
      const deltaY = e.clientY - origin.clientY;
      if (Math.abs(deltaX) > 4 || Math.abs(deltaY) > 4) {
        origin.moved = true;
      }
      setFocusManualOffset({
        dx: Math.round(origin.origDx + deltaX),
        dy: Math.round(origin.origDy + deltaY),
      });
    };
    const onUp = () => {
      setDragging(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragging, setFocusManualOffset]);

  const handleAvatarPointerDown = (e: React.PointerEvent) => {
    if (!draggable || e.button !== 0) return;
    e.stopPropagation();
    dragOriginRef.current = {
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

  return (
    <div
      style={{
        transform: isOffset
          ? `translate3d(${focusManualOffset.dx}px, ${focusManualOffset.dy}px, 0)`
          : undefined,
      }}
      className={`flex ${
        bubbleSide === 'right' ? 'flex-row' : 'flex-row-reverse'
      } items-end gap-2 md:gap-2.5 pointer-events-auto select-none max-w-[calc(100vw-24px)] ${
        dragging ? 'z-50' : ''
      }`}
    >
      <div className="group relative flex flex-col items-center">
        <button
          type="button"
          onPointerDown={handleAvatarPointerDown}
          onClick={handleAvatarClick}
          title={
            draggable
              ? '拖拽可自由调整焦点位置；单击展开/收起对话抽屉'
              : '小鲸鱼实时跟随当前 PPT 元素；单击展开/收起对话抽屉'
          }
          className={`relative flex flex-col items-center focus:outline-none ${
            !draggable ? 'cursor-pointer' : dragging ? 'cursor-grabbing scale-105' : 'cursor-grab'
          } transition-transform`}
        >
          {draggable && (
            <span className="opacity-0 group-hover:opacity-100 transition-opacity absolute -top-2.5 px-1.5 py-0.5 rounded-full bg-[var(--md-sys-color-surface-container-highest)]/90 border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)] shadow-xs">
              <GripHorizontal className="w-3 h-3" />
            </span>
          )}
          <img
            src={`/sprites/${effectivePose}.png`}
            alt={`小鲸鱼 · ${POSE_LABELS[effectivePose]}`}
            className={`${imgSize} object-contain ${SHADOW_CLASSES.avatar} transition-transform duration-300 group-hover:scale-105 ${
              dragging ? '' : 'animate-companion-float'
            }`}
            draggable={false}
          />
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
      ) : bubble ? (
        <div
          className={`mb-2 max-w-[min(360px,74vw)] md:max-w-[390px] max-h-[210px] overflow-y-auto px-3.5 md:px-4 py-2.5 md:py-3 rounded-2xl ${
            bubbleSide === 'right' ? 'rounded-bl-sm' : 'rounded-br-sm'
          } bg-[var(--md-sys-color-surface-container-high)]/95 backdrop-blur-md border border-[var(--md-sys-color-outline-variant)] shadow-xl text-jj-12-5 md:text-jj-13 leading-relaxed text-[var(--md-sys-color-on-surface)] transition-all duration-300 ${
            isThinking ? 'opacity-85 border-[var(--md-sys-color-primary)]/40' : 'opacity-100'
          }`}
        >
          {isThinking && (
            <div className="mb-1.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[var(--md-sys-color-primary-container)]/70 text-jj-10-5 font-medium text-[var(--md-sys-color-primary)]">
              <span>Thinking</span>
              <span className="inline-flex gap-0.5">
                <span className="w-1 h-1 rounded-full bg-current animate-bounce [animation-delay:-0.25s]" />
                <span className="w-1 h-1 rounded-full bg-current animate-bounce [animation-delay:-0.12s]" />
                <span className="w-1 h-1 rounded-full bg-current animate-bounce" />
              </span>
            </div>
          )}
          <div className="flex items-start gap-2">
            <InlineMath text={bubble} className="flex-1 min-w-0 whitespace-pre-wrap" />
            <button
              type="button"
              onClick={() => void speakText(bubble)}
              className="mt-0.5 p-1 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container-highest)] shrink-0"
              title="朗读讲解（自动走本地语音缓存）"
            >
              <Volume2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : isThinking ? (
        <button
          type="button"
          onClick={onOpenDrawer}
          className="mb-3 px-3.5 py-2 rounded-full bg-[var(--md-sys-color-surface-container-high)]/95 backdrop-blur-md border border-[var(--md-sys-color-primary)]/35 shadow-lg flex items-center gap-2 text-xs font-medium text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container-highest)] transition-colors"
        >
          <span className="tracking-wide">Thinking</span>
          <span className="inline-flex gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-primary)] animate-bounce [animation-delay:-0.25s]" />
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-primary)] animate-bounce [animation-delay:-0.12s]" />
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-primary)] animate-bounce" />
          </span>
        </button>
      ) : null)}
    </div>
  );
};
