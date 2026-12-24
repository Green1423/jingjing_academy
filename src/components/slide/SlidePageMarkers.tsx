import { EyeOff, GripVertical } from 'lucide-react';

/** Shared by the thumbnail strip and overview. The page button supplies the accessible label. */
export function SlidePageMarkers({ draggable, step, hidden }: { hidden?: boolean; draggable: boolean; step?: number }) {
  return <>
    {hidden && <span data-slide-hidden="" title="放映时跳过" aria-hidden="true"
      className="absolute bottom-1 left-1 inline-flex items-center gap-1 rounded-md bg-[var(--md-sys-color-inverse-surface)] px-1.5 py-1 text-jj-10-5 text-[var(--md-sys-color-inverse-on-surface)]">
      <EyeOff size={12} />已隐藏
    </span>}
    {draggable && <span data-slide-grip="" aria-hidden="true"
      className="absolute top-1 left-1 grid h-8 w-7 touch-none place-items-center rounded-lg bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]">
      <GripVertical size={16} />
    </span>}
    {step !== undefined && <span aria-hidden="true"
      className="absolute top-1 right-1 rounded-full bg-[var(--md-sys-color-primary-container)] px-1.5 py-0.5 text-jj-10-5 font-medium text-[var(--md-sys-color-on-primary-container)]">
      Step {step}
    </span>}
  </>;
}
