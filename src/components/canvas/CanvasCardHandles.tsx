import React from 'react';
import { Handle, Position } from '@xyflow/react';

const HANDLE_SIDES: [string, Position][] = [
  ['left', Position.Left],
  ['right', Position.Right],
  ['top', Position.Top],
  ['bottom', Position.Bottom],
];

const SOLID_HANDLE_CLASS = '!w-2 !h-2 !bg-[var(--md-sys-color-primary)]/75 !border-none';
const HOVER_HANDLE_CLASS =
  '!w-2 !h-2 !opacity-0 group-hover:!opacity-75 !bg-[var(--md-sys-color-primary)] !border-none';

interface CanvasCardHandlesProps {
  /** Text cards hide their handles until hovered; other cards keep them visible. */
  hoverReveal?: boolean;
}

/** The four bidirectional (target + source) handles shared by every study card kind. */
export const CanvasCardHandles: React.FC<CanvasCardHandlesProps> = ({ hoverReveal = false }) => {
  const className = hoverReveal ? HOVER_HANDLE_CLASS : SOLID_HANDLE_CLASS;
  return (
    <>
      {HANDLE_SIDES.map(([side, position]) => (
        <React.Fragment key={side}>
          <Handle id={`t-${side}`} type="target" position={position} className={className} />
          <Handle id={`s-${side}`} type="source" position={position} className={className} />
        </React.Fragment>
      ))}
    </>
  );
};
