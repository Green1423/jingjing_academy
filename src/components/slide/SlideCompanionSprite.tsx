import React from 'react';
import type { CompanionPose, SlideBlock } from '@/types/models';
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
      style={{ left: bx, top: by }}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      title={title}
      className="no-print absolute z-40 pointer-events-auto cursor-pointer transition-all duration-500 ease-out flex flex-col items-center"
    >
      <div className="relative">
        {focusedBlock && (
          <span className="absolute -left-5 top-8 w-5 h-5 rounded-full bg-[#365899] ring-4 ring-[#8ab4f8]/60 animate-ping opacity-60 pointer-events-none" />
        )}
        <img
          src={`/sprites/${poseName}.png`}
          alt={alt}
          className="w-[175px] h-[175px] object-contain drop-shadow-[0_14px_24px_rgba(0,0,0,0.45)] animate-companion-float select-none"
          draggable={false}
        />
      </div>
    </div>
  );
};
