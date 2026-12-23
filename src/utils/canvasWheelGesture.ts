/**
 * Pure wheel/trackpad gesture classification and viewport/orbit math shared by
 * the 2D and 3D math boards. No DOM imports so unit tests run directly.
 */

export type WheelGestureAction = 'zoom' | 'pan-or-orbit' | 'ignore';

export interface WheelGestureSample {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}

export interface NormalizedWheelDeltas {
  dx: number;
  dy: number;
  isPinch: boolean;
}

export interface ViewportBounds {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

export interface OrbitAngles {
  yaw: number;
  pitch: number;
}

export const WHEEL_GESTURE_LATCH_MS = 180;
export const WHEEL_MAX_DELTA_PX = 240;

export function normalizeWheelDeltas(sample: WheelGestureSample): NormalizedWheelDeltas {
  const unit = sample.deltaMode === 1 ? 16 : sample.deltaMode === 2 ? 400 : 1;
  const rawX = Number.isFinite(sample.deltaX) ? sample.deltaX * unit : 0;
  const rawY = Number.isFinite(sample.deltaY) ? sample.deltaY * unit : 0;
  const clamp = (v: number) => Math.max(-WHEEL_MAX_DELTA_PX, Math.min(WHEEL_MAX_DELTA_PX, v));
  const isPinch = Boolean((sample.ctrlKey || sample.metaKey) && sample.deltaMode === 0);
  if (sample.shiftKey && rawX === 0 && rawY !== 0) {
    return { dx: clamp(rawY), dy: 0, isPinch: false };
  }
  return { dx: clamp(rawX), dy: clamp(rawY), isPinch };
}

function isDiscreteMouseWheelNotch(sample: WheelGestureSample): boolean {
  if (sample.deltaMode !== 0) return true;
  if (sample.deltaX !== 0) return false;
  const absY = Math.abs(sample.deltaY);
  return absY >= 100 && Number.isInteger(sample.deltaY) && (absY % 100 === 0 || absY % 120 === 0);
}

/**
 * Distinguishes Windows Precision Touchpad two-finger pinch (`ctrlKey` + pixel
 * delta) and classic mouse wheel notches (zoom) from smooth two-finger swipes
 * and Shift+wheel (pan on 2D, orbit on 3D).
 */
export function classifyWheelGesture(sample: WheelGestureSample): WheelGestureAction {
  if (!sample.deltaX && !sample.deltaY) return 'ignore';
  if (sample.ctrlKey || sample.metaKey) return 'zoom';
  if (sample.shiftKey) return 'pan-or-orbit';
  if (sample.deltaX !== 0) return 'pan-or-orbit';
  if (isDiscreteMouseWheelNotch(sample)) return 'zoom';
  return 'pan-or-orbit';
}

/**
 * Short-lived mode latch so a fast vertical trackpad swipe that momentarily
 * emits `deltaY === 100` does not jump into zoom mid-gesture.
 */
export function createWheelGestureLatch(windowMs = WHEEL_GESTURE_LATCH_MS) {
  let lastAction: WheelGestureAction | null = null;
  let lastTime = -Infinity;

  return {
    classify(sample: WheelGestureSample, now = Date.now()): WheelGestureAction {
      const action = classifyWheelGesture(sample);
      if (action === 'ignore') return 'ignore';
      if (sample.ctrlKey || sample.metaKey || sample.shiftKey || sample.deltaMode !== 0) {
        lastAction = action;
        lastTime = now;
        return action;
      }
      if (
        action === 'zoom'
        && lastAction === 'pan-or-orbit'
        && now - lastTime <= windowMs
      ) {
        lastTime = now;
        return 'pan-or-orbit';
      }
      lastAction = action;
      lastTime = now;
      return action;
    },
    reset() {
      lastAction = null;
      lastTime = -Infinity;
    },
  };
}

export function computeZoomedViewportAtPoint<T extends ViewportBounds>(
  viewport: T,
  deltaY: number,
  cursorRatioX: number,
  cursorRatioY: number,
  options: { isPinch: boolean; minSpan: number; maxSpan: number },
): T {
  if (!Number.isFinite(deltaY) || deltaY === 0) return viewport;
  const sensitivity = options.isPinch ? 0.0045 : 0.0014;
  return scaleViewportAtPoint(viewport, Math.exp(deltaY * sensitivity), cursorRatioX, cursorRatioY, options);
}

/** Both wheel and direct touch keep the same world point under the zoom anchor. */
export function scaleViewportAtPoint<T extends ViewportBounds>(
  viewport: T,
  rawScale: number,
  cursorRatioX: number,
  cursorRatioY: number,
  options: { minSpan: number; maxSpan: number },
): T {
  const xSpan = viewport.xMax - viewport.xMin;
  const ySpan = viewport.yMax - viewport.yMin;
  if (!(xSpan > 0) || !(ySpan > 0) || !(rawScale > 0)) return viewport;
  const rx = Math.max(0, Math.min(1, Number.isFinite(cursorRatioX) ? cursorRatioX : 0.5));
  const ry = Math.max(0, Math.min(1, Number.isFinite(cursorRatioY) ? cursorRatioY : 0.5));
  const minScale = Math.max(options.minSpan / xSpan, options.minSpan / ySpan);
  const maxScale = Math.min(options.maxSpan / xSpan, options.maxSpan / ySpan);
  const scale = Math.max(minScale, Math.min(maxScale, rawScale));
  if (!Number.isFinite(scale) || Math.abs(scale - 1) < 1e-6) return viewport;

  const nextXSpan = xSpan * scale;
  const nextYSpan = ySpan * scale;
  const anchorX = viewport.xMin + rx * xSpan;
  const anchorY = viewport.yMax - ry * ySpan;
  const xMin = anchorX - rx * nextXSpan;
  const yMax = anchorY + ry * nextYSpan;
  return {
    ...viewport,
    xMin,
    xMax: xMin + nextXSpan,
    yMin: yMax - nextYSpan,
    yMax,
  };
}

export function computePannedViewport<T extends ViewportBounds>(
  viewport: T,
  dxPx: number,
  dyPx: number,
  widthPx: number,
  heightPx: number,
): T {
  if (!(widthPx > 0) || !(heightPx > 0)) return viewport;
  const xSpan = viewport.xMax - viewport.xMin;
  const ySpan = viewport.yMax - viewport.yMin;
  if (!(xSpan > 0) || !(ySpan > 0)) return viewport;
  const worldDx = (dxPx / widthPx) * xSpan;
  const worldDy = (dyPx / heightPx) * ySpan;
  if (!Number.isFinite(worldDx) || !Number.isFinite(worldDy) || (worldDx === 0 && worldDy === 0)) {
    return viewport;
  }
  return {
    ...viewport,
    xMin: viewport.xMin + worldDx,
    xMax: viewport.xMax + worldDx,
    yMin: viewport.yMin - worldDy,
    yMax: viewport.yMax - worldDy,
  };
}

/**
 * Natural trackpad orbit matching one-finger drag direction: swiping fingers
 * right (`dx < 0`) rotates the front surface right (decreasing yaw), matching
 * dragging right with a mouse (`clientX` increasing).
 */
export function applyWheelOrbit<T extends OrbitAngles>(
  base: T,
  dxPx: number,
  dyPx: number,
  pitchLimit: number,
): T {
  const nextYaw = base.yaw + dxPx * 0.0055;
  const nextPitch = Math.max(-pitchLimit, Math.min(pitchLimit, base.pitch - dyPx * 0.0045));
  if (!Number.isFinite(nextYaw) || !Number.isFinite(nextPitch)) return base;
  return { ...base, yaw: nextYaw, pitch: nextPitch };
}
