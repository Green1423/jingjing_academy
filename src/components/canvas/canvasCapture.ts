import type { MarqueeRect, ResolvedScreenshotAsk } from '@/components/StageMarqueeOverlay';
import type { CanvasCard, PaperTheme } from '@/types/models';
import { captureCanvasRegionPng } from '@/utils/stageCapture';

/**
 * Resolve a screen-space marquee selection (relative to the canvas container)
 * into flow-space bounds, render the overlapping cards to a PNG snapshot and
 * compute where the resulting pin + ask popover should appear.
 */
export function resolveCanvasCapture(
  rect: MarqueeRect,
  bounds: DOMRect,
  cards: CanvasCard[],
  paperTheme: PaperTheme,
  screenToFlowPosition: (position: { x: number; y: number }) => { x: number; y: number },
): ResolvedScreenshotAsk {
  let left = Math.min(rect.x1, rect.x2);
  let top = Math.min(rect.y1, rect.y2);
  let right = Math.max(rect.x1, rect.x2);
  let bottom = Math.max(rect.y1, rect.y2);
  if (right - left < 16 && bottom - top < 16) {
    left = Math.max(0, left - 90);
    top = Math.max(0, top - 60);
    right = Math.min(bounds.width, right + 90);
    bottom = Math.min(bounds.height, bottom + 60);
  }

  const flowTopLeft = screenToFlowPosition({ x: bounds.left + left, y: bounds.top + top });
  const flowBottomRight = screenToFlowPosition({
    x: bounds.left + right,
    y: bounds.top + bottom,
  });
  const fx1 = Math.min(flowTopLeft.x, flowBottomRight.x);
  const fy1 = Math.min(flowTopLeft.y, flowBottomRight.y);
  const fx2 = Math.max(flowTopLeft.x, flowBottomRight.x);
  const fy2 = Math.max(flowTopLeft.y, flowBottomRight.y);

  const overlapping = cards.filter((c) => {
    const cx2 = c.x + c.width;
    const cy2 = c.y + Math.max(c.height, 140);
    return !(cx2 < fx1 || c.x > fx2 || cy2 < fy1 || c.y > fy2);
  });

  const snapshotDataUrl = captureCanvasRegionPng(
    { x: fx1, y: fy1, w: Math.max(160, fx2 - fx1), h: Math.max(110, fy2 - fy1) },
    overlapping,
    paperTheme,
  );

  const popoverW = Math.min(340, Math.max(260, bounds.width - 24));
  const popoverH = 270;
  return {
    screenX: Math.max(12, Math.min(bounds.width - popoverW - 12, right + 12)),
    screenY: Math.max(12, Math.min(bounds.height - popoverH - 12, top)),
    flowPinX: Math.round(fx2 - 12),
    flowPinY: Math.round(fy1 + 8),
    snapshotDataUrl,
  };
}
