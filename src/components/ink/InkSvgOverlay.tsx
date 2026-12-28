import { useMemo, type FC } from 'react';
import type { RulerState } from '@/components/CanvasRulerOverlay';
import type { InkStroke } from '@/types/models';
import type { InkToolConfig } from './inkTypes';
import { safeInkZoom, type InkViewport } from './inkViewport';
import { renderInkStroke } from './inkStrokeRendering';
import { useInkDrawing } from './useInkDrawing';

interface InkSvgOverlayProps {
  strokes: InkStroke[];
  config: InkToolConfig;
  ruler?: RulerState | null;
  pageIndex?: number;
  /** Optional ReactFlow viewport transform so strokes anchor to canvas world coordinates. */
  viewport?: InkViewport | null;
  onChangeStrokes: (next: InkStroke[]) => void;
  className?: string;
}

export const InkSvgOverlay: FC<InkSvgOverlayProps> = ({
  strokes,
  config,
  ruler = null,
  pageIndex,
  viewport = null,
  onChangeStrokes,
  className = '',
}) => {
  const {
    active,
    draft,
    erased,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleLostPointerCapture,
  } = useInkDrawing({
    strokes,
    config,
    ruler,
    pageIndex,
    viewport,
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

  const rendered = (
    <>
      {visibleStrokes.map(renderInkStroke)}
      {draft && renderInkStroke(draft)}
    </>
  );

  return (
    <svg
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onLostPointerCapture={handleLostPointerCapture}
      data-testid="ink-overlay"
      className={`absolute inset-0 w-full h-full touch-none ${
        active ? 'pointer-events-auto cursor-crosshair' : 'pointer-events-none'
      } ${className}`}
    >
      {viewport ? (
        <g
          data-testid="ink-viewport-layer"
          transform={`translate(${viewport.x} ${viewport.y}) scale(${safeInkZoom(viewport)})`}
        >
          {rendered}
        </g>
      ) : (
        rendered
      )}
    </svg>
  );
};
