import type { FlowchartNodeKind } from '@/utils/flowchartCatalog';

interface FlowchartNodeIconProps {
  kind: FlowchartNodeKind;
  className?: string;
}

/** Compact 24×18 flowchart-symbol glyphs drawn with `currentColor`. */
export function FlowchartNodeIcon({ kind, className }: FlowchartNodeIconProps) {
  return (
    <svg
      viewBox="0 0 24 18"
      width="24"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {kind === 'start-end' && (
        <rect x="2.5" y="4.25" width="19" height="9.5" rx="4.75" />
      )}
      {kind === 'process' && <rect x="3.25" y="3.5" width="17.5" height="11" rx="1.25" />}
      {kind === 'decision' && <path d="M12 2.5 21.25 9 12 15.5 2.75 9Z" />}
      {kind === 'subprocess' && (
        <>
          <rect x="2.75" y="3.5" width="18.5" height="11" rx="1.25" />
          <path d="M6.25 3.5v11M17.75 3.5v11" />
        </>
      )}
      {kind === 'input-output' && <path d="M6.5 3.5H21L17.5 14.5H3Z" />}
      {kind === 'connector' && (
        <>
          <circle cx="4.5" cy="9" r="2.25" />
          <path d="M7.25 9h13.5" />
          <path d="M16.75 5.75 20.75 9l-4 3.25" />
        </>
      )}
    </svg>
  );
}
