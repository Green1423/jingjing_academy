export function trackPointerDrag(
  host: Window,
  pointerId: number,
  preview: (event: PointerEvent) => void,
  finish: (event: PointerEvent | null) => void,
) {
  let pending: PointerEvent | null = null;
  let frame: number | null = null;
  function move(event: PointerEvent) {
    if (event.pointerId !== pointerId) return;
    pending = event;
    if (frame !== null) return;
    frame = host.requestAnimationFrame(() => {
      frame = null;
      if (pending) preview(pending);
      pending = null;
    });
  }
  function up(event: PointerEvent) {
    if (event.pointerId !== pointerId) return;
    release();
    finish(event);
  }
  function cancel(event: PointerEvent | Event) {
    if ('pointerId' in event && event.pointerId !== pointerId) return;
    release();
    finish(null);
  }
  function release() {
    if (frame !== null) host.cancelAnimationFrame(frame);
    frame = null;
    pending = null;
    host.removeEventListener('pointermove', move);
    host.removeEventListener('pointerup', up);
    host.removeEventListener('pointercancel', cancel);
    host.removeEventListener('blur', cancel);
  }
  host.addEventListener('pointermove', move);
  host.addEventListener('pointerup', up);
  host.addEventListener('pointercancel', cancel);
  host.addEventListener('blur', cancel);
  return release;
}
