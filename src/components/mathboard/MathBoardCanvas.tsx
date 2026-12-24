import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { SnapKind } from '@/utils/mathboard/snap';
import type { MathBoardSpec } from '@/types/mathboard';
import {
  mountMathBoard,
  type MathBoardHandle,
  type MathBoardTool,
  type MathBoardWarning,
} from '@/utils/mathboard/engine';

export interface MathBoardCanvasHandle {
  getHandle: () => MathBoardHandle | null;
  exportSvg: () => string;
  exportPng: (scale?: number) => Promise<string>;
  zoomReset: () => void;
  zoomFit: () => void;
  zoomBy: (factor: number) => void;
  setTool: (tool: MathBoardTool) => void;
}

export interface MathBoardCanvasProps {
  spec: MathBoardSpec;
  /**
   * Transient render-only spec (e.g. an on-graph slider drag). It is applied
   * to the engine for live geometry updates but is never reported back through
   * onChange, so preview frames cannot enter the persisted spec or undo stack.
   */
  previewSpec?: MathBoardSpec | null;
  onChange?: (next: MathBoardSpec) => void;
  /** Read-only mode (no dragging, no pan/zoom, no clicks). */
  readOnly?: boolean;
  /** Interaction switch; defaults to true. `readOnly` also disables interaction. */
  interactive?: boolean;
  selectedId?: string | null;
  onSelect?: (objectId: string | null) => void;
  /** Step-highlighted object. */
  focusObjectId?: string | null;
  tool?: MathBoardTool;
  snapEnabled?: boolean;
  snapKinds?: readonly SnapKind[];
  onSurfaceClick?: (x: number, y: number, hits?: string[]) => void;
  onWarnings?: (warnings: MathBoardWarning[]) => void;
  onReady?: (handle: MathBoardHandle) => void;
  className?: string;
}

/**
 * Reusable JSXGraph-backed React wrapper for a MathBoardSpec.
 * Mounts once, then updates in place (rebuilds JSXGraph only when the
 * structural key changes). All movement commits are reported through onChange.
 */
export const MathBoardCanvas = forwardRef<MathBoardCanvasHandle, MathBoardCanvasProps>(
  function MathBoardCanvas(props, ref) {
    const {
      spec, previewSpec = null, onChange, readOnly = false, interactive = true,
      selectedId = null, onSelect, focusObjectId = null, tool = 'select', snapEnabled = true, snapKinds,
      onSurfaceClick, onWarnings, onReady, className = '',
    } = props;
    const hostRef = useRef<HTMLDivElement>(null);
    const engineRef = useRef<MathBoardHandle | null>(null);
    const previewingRef = useRef(false);
    const cbRef = useRef({ onChange, onSelect, onSurfaceClick, onWarnings, onReady });
    cbRef.current = { onChange, onSelect, onSurfaceClick, onWarnings, onReady };
    const initialRef = useRef({ spec, readOnly, interactive, selectedId, focusObjectId, tool, snapEnabled, snapKinds });
    const effectiveInteractive = interactive !== false && !readOnly;

    useImperativeHandle(ref, () => ({
      getHandle: () => engineRef.current,
      exportSvg: () => engineRef.current?.exportSvg() ?? '',
      exportPng: async (scale?: number) => {
        if (!engineRef.current) throw new Error('画板尚未就绪');
        return engineRef.current.exportPng(scale);
      },
      zoomReset: () => engineRef.current?.zoomReset(),
      zoomFit: () => engineRef.current?.zoomFit(),
      zoomBy: (factor: number) => engineRef.current?.zoomBy(factor),
      setTool: (next: MathBoardTool) => engineRef.current?.setTool(next),
    }), []);

    useEffect(() => {
      const host = hostRef.current;
      if (!host) return undefined;
      const init = initialRef.current;
      const engine = mountMathBoard(host, {
        spec: init.spec,
        interactive: init.interactive !== false && !init.readOnly,
        selectedId: init.selectedId,
        focusObjectId: init.focusObjectId,
        tool: init.tool,
        snapEnabled: init.snapEnabled, snapKinds: init.snapKinds,
        onChange: (next) => {
          // setSpec may normalize a fitted viewport. During a drag that echo
          // still belongs to the transient render spec and must not persist.
          if (previewingRef.current) return;
          cbRef.current.onChange?.(next);
        },
        onSelect: (id) => cbRef.current.onSelect?.(id),
        onSurfaceClick: (x, y, hits) => cbRef.current.onSurfaceClick?.(x, y, hits),
        onWarnings: (warnings) => cbRef.current.onWarnings?.(warnings),
        onReady: (handle) => cbRef.current.onReady?.(handle),
      });
      engineRef.current = engine;
      return () => {
        engine.destroy();
        if (engineRef.current === engine) engineRef.current = null;
      };
      // Mount once per component instance; prop changes are applied by the effects below.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      previewingRef.current = previewSpec !== null;
      engineRef.current?.setSpec(previewSpec ?? spec);
      previewingRef.current = false;
    }, [spec, previewSpec]);

    useEffect(() => {
      engineRef.current?.setInteractive(effectiveInteractive);
    }, [effectiveInteractive]);

    useEffect(() => {
      engineRef.current?.setSelected(selectedId ?? null);
    }, [selectedId]);

    useEffect(() => {
      engineRef.current?.setFocus(focusObjectId ?? null);
    }, [focusObjectId]);

    useEffect(() => {
      engineRef.current?.setTool(tool);
    }, [tool]);

    useEffect(() => {
      engineRef.current?.setSnapEnabled(snapEnabled, snapKinds);
    }, [snapEnabled,snapKinds]);

    useEffect(() => {
      const handle = engineRef.current as MathBoardHandle & { setSurfaceClick?: (fn: ((x: number, y: number, hits?: string[]) => void) | undefined) => void };
      handle?.setSurfaceClick?.(onSurfaceClick);
    }, [onSurfaceClick]);

    return (
      <div
        ref={hostRef}
        data-mathboard-root=""
        className={`relative w-full h-full overflow-hidden bg-[var(--md-sys-color-surface-container-lowest)] select-none ${effectiveInteractive ? 'touch-none overscroll-none' : ''} ${className}`}
        onContextMenu={(e) => e.preventDefault()}
      />
    );
  },
);

export default MathBoardCanvas;
