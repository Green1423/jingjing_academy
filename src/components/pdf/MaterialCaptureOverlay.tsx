import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { captureBounds } from '@/utils/pdfViewport';

type Selection = ReturnType<typeof captureBounds>;
type Props = {
  page: number | 'image';
  onStart: () => void;
  onCapture: (area: Selection, width: number, height: number) => void;
};

// Keep drag previews local so a pointer move never rebuilds the PDF page list.
export function MaterialCaptureOverlay({ page, onStart, onCapture }: Props) {
  const drag = useRef<{ id: number; x: number; y: number; clientX: number; clientY: number } | null>(null);
  const frame = useRef<number | null>(null);
  const [area, setArea] = useState<Selection | null>(null);

  function reset() {
    drag.current = null;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    setArea(null);
  }

  useLayoutEffect(() => {
    window.addEventListener('blur', reset);
    window.addEventListener('resize', reset);
    return () => {
      window.removeEventListener('blur', reset);
      window.removeEventListener('resize', reset);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, []);

  function start(e: PointerEvent<HTMLDivElement>) {
    e.stopPropagation();
    if (drag.current || e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      id: e.pointerId, x: e.clientX - rect.left, y: e.clientY - rect.top,
      clientX: e.clientX, clientY: e.clientY,
    };
    onStart();
  }

  function move(e: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || e.pointerId !== start.id) return;
    start.clientX = e.clientX;
    start.clientY = e.clientY;
    if (frame.current !== null) return;
    const { currentTarget } = e;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const rect = currentTarget.getBoundingClientRect();
      setArea(captureBounds(start.x, start.y, start.clientX - rect.left, start.clientY - rect.top, rect.width, rect.height));
    });
  }

  function finish(e: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || e.pointerId !== start.id) return;
    reset();
    const rect = e.currentTarget.getBoundingClientRect();
    const bounds = captureBounds(start.x, start.y, e.clientX-rect.left, e.clientY-rect.top, rect.width, rect.height);
    onCapture(bounds, rect.width, rect.height);
  }

  function cancel(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerId === drag.current?.id) reset();
  }

  return <div
    data-pdf-capture-overlay={page}
    onPointerDown={start}
    onPointerMove={move}
    onPointerUp={finish}
    onPointerCancel={cancel}
    onLostPointerCapture={cancel}
    className="absolute inset-0 z-40 bg-[var(--md-sys-color-scrim)]/10 touch-none"
  >
    {area && <div style={area} className="absolute border-2 border-jj-cobalt bg-jj-cobalt/20 rounded-lg pointer-events-none" />}
  </div>;
}
