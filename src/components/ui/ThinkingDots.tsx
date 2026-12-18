import React from 'react';

/** Shared lightweight working indicator; wave is opacity-led instead of bouncing text. */
export const ThinkingDots: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span className={`inline-flex gap-0.5 ${className}`} aria-hidden="true">
    <span className="jj-thinking-dot w-1 h-1 rounded-full bg-current" />
    <span className="jj-thinking-dot w-1 h-1 rounded-full bg-current" />
    <span className="jj-thinking-dot w-1 h-1 rounded-full bg-current" />
  </span>
);
