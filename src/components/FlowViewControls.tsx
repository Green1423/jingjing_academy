import { Map as MapIcon, Maximize2 } from 'lucide-react';

interface FlowViewControlsProps {
  label: string;
  'data-testid'?: string;
  showMiniMap: boolean;
  onToggleMiniMap: () => void;
  onFitView: () => void;
}

export function FlowViewControls({
  label, 'data-testid': testId, showMiniMap, onToggleMiniMap, onFitView,
}: FlowViewControlsProps) {
  return (
    <>
      <button
        type="button" data-testid={testId} onClick={onToggleMiniMap}
        aria-label={label} title={`${label} (M)`} aria-pressed={showMiniMap}
        className={`p-1.5 rounded-full ${
          showMiniMap
            ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
            : 'hover:bg-[var(--md-sys-color-surface-container-high)]'
        }`}
      >
        <MapIcon className="size-3.5" aria-hidden="true" />
      </button>
      <button
        type="button" onClick={onFitView}
        className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)]"
        aria-label="居中适配" title="居中适配 (F)"
      >
        <Maximize2 className="size-3.5" aria-hidden="true" />
      </button>
    </>
  );
}
