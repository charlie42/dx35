import { describe, expect, it } from 'vitest';
import { computeDragScrub, computeWheelScrub, type ScrubRange } from './scrubGesture';

const EXPOSURE_RANGE: ScrubRange = {
  min: -2.5,
  max: 2.5,
  step: 0.02,
  fineStep: 0.02,
  defaultValue: 0,
};

describe('scrubGesture', () => {
  it('ignores horizontal-dominant swipes and tiny jitter on wheel', () => {
    expect(computeWheelScrub(0, 0.5, 0, 0, false, EXPOSURE_RANGE)).toBeNull();
    expect(computeWheelScrub(0, 5, 18, 0, false, EXPOSURE_RANGE)).toBeNull();
  });

  it('steps discrete mouse wheels cleanly and respects Shift fine precision', () => {
    const up = computeWheelScrub(0, -100, 0, 0, false, EXPOSURE_RANGE);
    expect(up).not.toBeNull();
    expect(up!.snapped).toBeCloseTo(0.1, 5);

    const fineUp = computeWheelScrub(0, -100, 0, 0, true, EXPOSURE_RANGE);
    expect(fineUp).not.toBeNull();
    expect(fineUp!.snapped).toBeCloseTo(0.02, 5);
  });

  it('accumulates smooth trackpad deltas proportionally without chopping small movements', () => {
    let val = 0;
    for (let i = 0; i < 18; i++) {
      const res = computeWheelScrub(val, -10, 0, 0, false, EXPOSURE_RANGE);
      expect(res).not.toBeNull();
      val = res!.nextFloat;
    }
    // 180px of trackpad travel over 900px full range of 5.0 EV = +1.0 EV
    expect(val).toBeCloseTo(1.0, 4);
  });

  it('applies magnetic zero detent on direct vertical drag and bypasses it with Shift', () => {
    // Dragging near 0 snaps cleanly to 0
    const nearZero = computeDragScrub(0.05, -2, false, EXPOSURE_RANGE);
    expect(nearZero.snapped).toBe(0);

    // Holding Shift bypasses detent for fine micro-adjustments
    const fineNearZero = computeDragScrub(0.05, -2, true, EXPOSURE_RANGE);
    expect(fineNearZero.snapped).toBeGreaterThan(0);
  });

  it('clamps drag scrubbing cleanly at range endpoints', () => {
    const top = computeDragScrub(2.4, 200, false, EXPOSURE_RANGE);
    expect(top.snapped).toBe(2.5);
    const bottom = computeDragScrub(-2.4, -200, false, EXPOSURE_RANGE);
    expect(bottom.snapped).toBe(-2.5);
  });
});
