import React from 'react';
import type { CompanionPose, SlideBlock } from '@/types/models';
import { SHADOW_CLASSES } from '@/theme/palette';
import { clamp } from './slidePresets';

interface SlideCompanionSpriteProps {
  focusedBlock: SlideBlock | null;
  isThinking: boolean;
  focusPose: CompanionPose;
  onClick: () => void;
  alt: string;
  title?: string;
}

/**
 * Whale-chan sprite anchored strictly inside the 1920×1080 slide coordinate frame.
 * Shared by the editor stage and the fullscreen presentation overlay (only the
 * alt/title wording differs between the two).
 */
export const SlideCompanionSprite: React.FC<SlideCompanionSpriteProps> = ({
  focusedBlock,
  isThinking,
  focusPose,
  onClick,
  alt,
  title,
}) => {
  const poseName = isThinking ? 'thinking' : focusPose;
  const bx = focusedBlock
    ? clamp(focusedBlock.x + focusedBlock.width - 135, 36, 1920 - 210)
    : 1920 - 240;
  const by = focusedBlock
    ? clamp(focusedBlock.y + focusedBlock.height - 155, 44, 1080 - 215)
    : 1080 - 235;

  return (
    <div
      style={{ left: 0, top: 0, translate: `${bx}px ${by}px` }}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      title={title}
      className="jj-slide-companion no-print absolute z-40 pointer-events-auto cursor-pointer flex flex-col items-center"
    >
      <div className="relative">
        {focusedBlock && (
          <span className="absolute -left-5 top-8 w-5 h-5 rounded-full bg-jj-cobalt ring-4 ring-jj-sky/60 opacity-85 pointer-events-none" />
        )}
        <span className="inline-flex">
          <img
            src={`/sprites/${poseName}.webp`}
            alt={alt}
            className={`w-[175px] h-[175px] object-contain ${SHADOW_CLASSES.slideSprite} ${poseName === 'thinking' || poseName === 'writing' ? 'animate-companion-float' : ''} select-none`}
            draggable={false}
          />
        </span>
      </div>
    </div>
  );
};
