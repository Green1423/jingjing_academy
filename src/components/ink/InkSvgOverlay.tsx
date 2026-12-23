import { useMemo, type FC } from 'react';
import type { RulerState } from '@/components/CanvasRulerOverlay';
import type { InkStroke } from '@/types/models';
import type { InkToolConfig } from './inkTypes';
import { renderInkStroke } from './inkStrokeRendering';
import { useInkDrawing } from './useInkDrawing';

interface InkSvgOverlayProps {
  strokes: InkStroke[];
  config: InkToolConfig;
  ruler?: RulerState | null;
  pageIndex?: number;
  onChangeStrokes: (next: InkStroke[]) => void;
  className?: string;
}

export const InkSvgOverlay: FC<InkSvgOverlayProps> = ({
  strokes,
  config,
  ruler = null,
  pageIndex,
  onChangeStrokes,
  className = '',
}) => {
  const { active, draft, erased, handlePointerDown, handlePointerMove, handlePointerUp, handlePointerCancel } = useInkDrawing({
    strokes,
    config,
    ruler,
    pageIndex,
    onChangeStrokes,
  });

  const preview = erased ?? strokes;
  const visibleStrokes = useMemo(
    () =>
      pageIndex === undefined
        ? preview
        : preview.filter((s) => (s.pageIndex ?? 0) === pageIndex),
    [preview, pageIndex],
  );

  return (
    <svg
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onLostPointerCapture={handlePointerCancel}
      data-testid="ink-overlay"
      className={`absolute inset-0 w-full h-full touch-none ${
        active ? 'pointer-events-auto cursor-crosshair' : 'pointer-events-none'
      } ${className}`}
    >
      {visibleStrokes.map(renderInkStroke)}
      {draft && renderInkStroke(draft)}
    </svg>
  );
};
