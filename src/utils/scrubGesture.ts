import { clamp, snapValue } from './math';

export interface ScrubRange {
  min: number;
  max: number;
  step: number;
  fineStep: number;
  defaultValue: number;
}

/**
 * Computes the next continuous float value & snapped control value for a wheel / trackpad
 * two-finger vertical scroll gesture directly over the image.
 *
 * - Discrete notched mouse wheels step cleanly (~2% of range per notch; fineStep with Shift).
 * - Smooth trackpad streams accumulate proportionally (~900px full travel; 3200px with Shift).
 */
export function computeWheelScrub(
  currentFloat: number,
  deltaY: number,
  deltaX: number,
  deltaMode: number,
  shiftKey: boolean,
  range: ScrubRange
): { nextFloat: number; snapped: number } | null {
  const { min, max, step, fineStep } = range;
  const span = max - min;
  if (span <= 0) return null;

  // Ignore predominantly horizontal swipes and sub-pixel trackpad noise
  if (Math.abs(deltaY) < 1 || Math.abs(deltaY) < Math.abs(deltaX)) {
    return null;
  }

  const dir = deltaY < 0 ? 1 : -1;
  const isDiscreteMouseWheel =
    deltaMode !== 0 || (deltaX === 0 && Math.abs(deltaY) >= 40 && Math.abs(deltaY) % 10 === 0);

  let deltaVal: number;
  if (isDiscreteMouseWheel) {
    const notch = shiftKey ? fineStep : Math.max(step, span / 50);
    deltaVal = notch * dir;
  } else {
    const pxPerFullRange = shiftKey ? 3200 : 900;
    deltaVal = (-deltaY / pxPerFullRange) * span;
  }

  const nextFloat = clamp(currentFloat + deltaVal, min, max);
  const effectiveStep = shiftKey ? Math.min(step, fineStep) : step;
  const snapped = snapValue(nextFloat, min, max, effectiveStep);
  return { nextFloat, snapped };
}

/**
 * Computes the next continuous float value & snapped control value for a vertical
 * finger / pointer drag gesture directly over the image, including a gentle magnetic
 * detent around `defaultValue` (bypassed when holding Shift for fine precision).
 */
export function computeDragScrub(
  currentFloat: number,
  dyUp: number,
  shiftKey: boolean,
  range: ScrubRange,
  detentPx = 8
): { nextFloat: number; snapped: number } {
  const { min, max, step, fineStep, defaultValue } = range;
  const span = max - min || 1;
  const pxPerFullRange = shiftKey ? 1360 : 340;
  const nextFloat = clamp(currentFloat + (dyUp / pxPerFullRange) * span, min, max);

  // Magnetic zero/default detent when dragging smoothly across defaultValue
  const detentSpan = (detentPx / pxPerFullRange) * span;
  const hasInteriorDefault = defaultValue > min + step && defaultValue < max - step;
  if (!shiftKey && hasInteriorDefault && Math.abs(nextFloat - defaultValue) <= detentSpan) {
    return { nextFloat, snapped: defaultValue };
  }

  const effectiveStep = shiftKey ? Math.min(step, fineStep) : step;
  return {
    nextFloat,
    snapped: snapValue(nextFloat, min, max, effectiveStep),
  };
}
