import { hydrateDiagramBlocks } from '@/utils/diagramRuntime';
import { hydrateMathBoardBlocks } from '@/utils/mathboardEmbed';

/**
 * Upper bound for static inspect snapshots. The Rust visual-inspect gate waits
 * 6s for the whole capture, so leave headroom for fonts + domToCanvas.
 */
export const SLIDE_INSPECT_DIAGRAM_WAIT_MS = 3500;

const DIAGRAM_SELECTOR = '[data-jj-diagram], [data-jj-mathboard]';
const SETTLED_STATES = new Set(['ready', 'error']);

/**
 * `renderSlideInspectMarkup` is static HTML, so MathMarkdown's mount effect
 * never runs there. Hydrate its diagram / mathboard placeholders manually and
 * return the cleanup to dispose ECharts or unmount boards once the host has
 * been removed.
 */
export function hydrateSlideInspectDiagrams(root: HTMLElement): () => void {
  if (!root.querySelector(DIAGRAM_SELECTOR)) return () => {};
  const disposeDiagrams = hydrateDiagramBlocks(root);
  const disposeMathBoards = hydrateMathBoardBlocks(root);
  return () => {
    disposeDiagrams();
    disposeMathBoards();
  };
}

/** Wait only while diagram / mathboard placeholders exist and are not ready/error. */
export async function waitForSlideInspectDiagrams(
  root: HTMLElement,
  timeoutMs = SLIDE_INSPECT_DIAGRAM_WAIT_MS,
): Promise<void> {
  const hasUnsettledDiagram = (): boolean =>
    Array.from(root.querySelectorAll<HTMLElement>(DIAGRAM_SELECTOR)).some(
      (element) => !SETTLED_STATES.has(element.dataset.jjState ?? 'pending'),
    );
  if (!hasUnsettledDiagram()) return;

  await new Promise<void>((resolve) => {
    let finished = false;
    let observer: MutationObserver | null = null;
    let timer = 0;
    const finish = () => {
      if (finished) return;
      finished = true;
      observer?.disconnect();
      window.clearTimeout(timer);
      resolve();
    };
    observer = new MutationObserver(() => {
      if (!hasUnsettledDiagram()) finish();
    });
    timer = window.setTimeout(finish, timeoutMs);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['data-jj-state'],
      subtree: true,
    });
    // A diagram could have settled between the initial check and observe().
    if (!hasUnsettledDiagram()) finish();
  });
}
