import { MathText } from '@/components/DeferredInlineMath';
import { activePlanarBoard } from '@/utils/mathboard/spec';
import { Component, memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type FC, type ReactNode } from 'react';
import type { MathBoardSpec } from '@/types/mathboard';
import { MathBoardCanvas } from '@/components/mathboard/MathBoardCanvas';
import { MathBoard3DCanvas } from '@/components/mathboard3d/MathBoard3DCanvas';
import { normalizeMathBoard3DScene } from '@/utils/mathboard3d/scene';
import type { MathBoardWarning } from '@/utils/mathboard/engine';

export interface MathBoardFenceProps {
  spec: MathBoardSpec;
  className?: string;
  /** Fired once the JSXGraph engine has mounted inside the read-only canvas. */
  onReady?: () => void;
  /** Fired when the canvas crashes while mounting/rendering. */
  onError?: (message: string) => void;
  /** Stretch the board body inside a fixed-height host (live canvas reference cards). */
  fill?: boolean;
}

const CARD_SHELL_CLASS =
  'flex w-full min-w-0 max-w-full flex-col overflow-hidden rounded-2xl border border-current/15 bg-[var(--md-sys-color-surface-container-low)] text-current [.slide-paper-scope_&]:bg-[var(--md-sys-color-surface-container-lowest)] [.slide-dark-scope_&]:bg-[var(--md-sys-color-surface-container-lowest)]';

const CHIP_CLASS =
  'inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--md-sys-color-primary-container)] px-2 py-1 text-jj-10-5 font-semibold leading-none text-[var(--md-sys-color-on-primary-container)]';

const READONLY_CLASS =
  'shrink-0 rounded-full border border-current/20 px-1.5 py-0.5 text-jj-10 leading-none opacity-60';

const BOARD_BODY_CLASS =
  'relative h-[320px] w-full shrink-0 overflow-hidden border-t border-current/10 bg-[var(--md-sys-color-surface-container-lowest)]';

function MathBoardGlyph() {
  return (
    <svg
      viewBox="0 0 16 16"
      className="h-3 w-3 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2.5 2v12h11" />
      <path d="M5 10.5c1.6-.2 2.3-5.5 4.2-5.5 1.6 0 1.6 4 3.8 3.4" />
    </svg>
  );
}

interface BoundaryProps {
  children: ReactNode;
  onError?: (message: string) => void;
  fill?: boolean;
}

interface BoundaryState {
  message: string | null;
}

/** Keeps a failing JSXGraph mount from blanking the whole Markdown surface. */
class MathBoardBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { message: null };

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  componentDidCatch(error: unknown): void {
    this.props.onError?.(error instanceof Error ? error.message : String(error));
  }

  render(): ReactNode {
    if (this.state.message !== null) {
      return (
        <div className={`flex ${this.props.fill ? 'h-full min-h-0 flex-1' : 'h-[320px]'} w-full flex-col items-center justify-center gap-1.5 px-4 text-center`}>
          <div className="text-jj-12-5 font-semibold text-[var(--md-sys-color-primary)]">
            数学画板渲染失败
          </div>
          <div className="max-h-24 w-full overflow-auto break-words text-jj-11-5 leading-relaxed opacity-75">
            {this.state.message || '画板无法显示'}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * Presentational, read-only math board card used for ```mathboard fences
 * embedded in Markdown. Hydrated lazily from `mathboardEmbed.ts`; the wrapper
 * owns the header chip / title / border and the canvas fills a fixed-height,
 * responsive body (no page-level horizontal overflow).
 */
export const MathBoardFence: FC<MathBoardFenceProps> = memo(({
  spec,
  className = '',
  onReady,
  onError,
  fill = false,
}) => {
  const [warnings, setWarnings] = useState<MathBoardWarning[]>([]);
  const cardRef = useRef<HTMLDivElement>(null);
  const title = typeof spec.title === 'string' ? spec.title.trim() : '';
  const plane = useMemo(() => activePlanarBoard(spec), [spec]);
  const is3D = spec.mode === '3d' && Boolean(spec.scene3d);
  const scene3d = useMemo(
    () => (is3D && spec.scene3d ? normalizeMathBoard3DScene(spec.scene3d) : null),
    [is3D, spec.scene3d],
  );

  // Slides paint light/dark paper scopes with their own inline text color while
  // the app-level M3 tokens stay on the app theme. Let the canvas engine read
  // label colors that match the slide scope before its mount effect runs.
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const scope = card.closest('.slide-paper-scope, .slide-dark-scope');
    if (!scope) return;
    const inherited = getComputedStyle(scope).color;
    if (!inherited) return;
    card.style.setProperty('--md-sys-color-on-surface', inherited);
    card.style.setProperty('--md-sys-color-on-surface-variant', inherited);
  }, []);

  useEffect(() => {
    if (is3D) onReady?.();
  }, [is3D, onReady]);

  return (
    <div
      ref={cardRef}
      role="figure"
      aria-label={title ? `数学画板：${title}` : '数学画板'}
      className={`${CARD_SHELL_CLASS} ${fill ? 'h-full min-h-0' : ''} ${className}`}
    >
      <div className="flex min-w-0 items-center gap-2 px-3 py-2">
        <span className={CHIP_CLASS}>
          <MathBoardGlyph />
          数学画板
        </span>
        {title ? (
          <span
            className="min-w-0 flex-1 truncate text-jj-12-5 font-medium"
            title={title}
          >
            <MathText text={title} />
          </span>
        ) : (
          <span className="min-w-0 flex-1" />
        )}
        <span className={READONLY_CLASS} title="嵌入在 Markdown 中的静态画板，不支持拖动或缩放">
          {is3D ? '3D · 只读' : spec.mode === 'complex' ? '复平面 · 只读' : '只读'}
        </span>
      </div>

      <div className={`${fill ? 'relative min-h-0 w-full flex-1 overflow-hidden border-t border-current/10 bg-[var(--md-sys-color-surface-container-lowest)]' : BOARD_BODY_CLASS}`}>
        <MathBoardBoundary onError={onError} fill={fill}>
          {is3D && scene3d ? (
            <MathBoard3DCanvas
              scene={scene3d}
              interactive={false}
              showSelection={false}
              className="absolute inset-0"
            />
          ) : (
            <MathBoardCanvas
              spec={plane}
              readOnly
              interactive={false}
              className="h-full w-full"
              onReady={onReady}
              onWarnings={setWarnings}
            />
          )}
        </MathBoardBoundary>
      </div>

      {warnings.length > 0 && (
        <details className="border-t border-current/10 px-3 py-1.5 text-jj-11 opacity-75">
          <summary className="cursor-pointer select-none">
            部分对象未能绘制（{warnings.length}）
          </summary>
          <ul className="mt-1 max-h-24 list-disc space-y-0.5 overflow-auto pl-4">
            {warnings.map((warning, index) => (
              <li key={index} className="break-words">
                {warning.message}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
});

export default MathBoardFence;
