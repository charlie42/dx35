import { describe, expect, it } from 'vitest';
import {
  createDefaultGeometryState,
  type GeometryState,
  type GuidedLine,
  sanitizeGeometryState,
} from '../../types/geometry';
import { detectStructuralLines, solveClassicalAutoPerspective } from './classicalAuto';
import {
  gravityFromRollPitch,
  predictPerspectivePixel,
  solveGeoCalibFields,
} from './geocalibSolver';
import { solveGuidedUpright } from './guidedSolver';
import {
  buildGeometryTransform,
  computeLargestInscribedRect,
  getOutputDimensions,
  isCropRectValid,
  orientedToRectifiedUv,
  outputToRawUv,
  rectifiedToOrientedUv,
  refitCropForGeometry,
  resolveTargetCropAspect,
} from './transform';

describe('Geometry homography and auto-crop math', () => {
  it('round-trips forward and inverse UV transforms with simultaneous angles and lens distortion', () => {
    const g: GeometryState = {
      ...createDefaultGeometryState(),
      rotate: 7.5,
      vertical: 14,
      horizontal: -9,
      aspect: 0.15,
      focalNorm: 0.95,
      lensDistortion: -0.18,
    };
    const t = buildGeometryTransform(g, 1600, 1200);

    for (const [u, v] of [
      [0.5, 0.5],
      [0.25, 0.3],
      [0.78, 0.65],
      [0.2, 0.8],
    ]) {
      const rect = orientedToRectifiedUv(t, u, v);
      expect(rect).not.toBeNull();
      const back = rectifiedToOrientedUv(t, rect![0], rect![1]);
      expect(back).not.toBeNull();
      expect(back![0]).toBeCloseTo(u, 4);
      expect(back![1]).toBeCloseTo(v, 4);
    }
  });

  it('keeps rectified vertical lines strictly vertical for any horizontal yaw', () => {
    // Take a pair of points along a vertical line in rectified space and inverse-project them
    const gTrue: GeometryState = {
      ...createDefaultGeometryState(),
      rotate: -4.2,
      vertical: 15.0,
      horizontal: 11.0,
      focalNorm: 1.0,
    };
    const t = buildGeometryTransform(gTrue, 1200, 800);
    const p1Src = rectifiedToOrientedUv(t, 0.3, 0.2)!;
    const p2Src = rectifiedToOrientedUv(t, 0.3, 0.8)!;

    // Changing ONLY horizontal yaw after roll+pitch must keep vertical line vertical (x1' === x2')
    const tYawChanged = buildGeometryTransform({ ...gTrue, horizontal: -18.0 }, 1200, 800);
    const q1 = orientedToRectifiedUv(tYawChanged, p1Src[0], p1Src[1])!;
    const q2 = orientedToRectifiedUv(tYawChanged, p2Src[0], p2Src[1])!;
    expect(q1[0]).toBeCloseTo(q2[0], 5);
  });

  it('computes a valid maximum inscribed crop rect under heavy keystone and radial distortion', () => {
    const g: GeometryState = {
      ...createDefaultGeometryState(),
      rotate: 6,
      vertical: 18,
      horizontal: -10,
      lensDistortion: 0.14,
    };
    const t = buildGeometryTransform(g, 1500, 1000);
    const rect = computeLargestInscribedRect(g, 1500, 1000, 1); // 1:1 square
    expect(isCropRectValid(t, rect)).toBe(true);
    expect(rect.w).toBeGreaterThan(0.25);
    expect(rect.h).toBeGreaterThan(0.25);

    // Output pixel aspect ratio matches 1:1 within 1%
    const out = getOutputDimensions(1500, 1000, { ...g, crop: rect }, true);
    expect(Math.abs(out.width / out.height - 1)).toBeLessThan(0.02);
  });

  it('returns null from outputToRawUv in warped out-of-bounds wedges and preserves explicit aspect ratios', () => {
    const g: GeometryState = {
      ...createDefaultGeometryState(),
      rotate: 20,
      constrainCrop: false,
    };
    // Corner (0, 0) of a 20-deg rotated uncropped frame lies in the empty black wedge
    expect(outputToRawUv(g, 1600, 1000, 0, 0, false)).toBeNull();
    // Center always maps inside valid source
    expect(outputToRawUv(g, 1600, 1000, 0.5, 0.5, false)).not.toBeNull();

    // 4:5 stays portrait (0.8) on landscape photos until Swap is toggled
    expect(resolveTargetCropAspect('4:5', false, 1600, 1000)).toBeCloseTo(0.8, 5);
    expect(resolveTargetCropAspect('4:5', true, 1600, 1000)).toBeCloseTo(1.25, 5);

    // Refitting non-custom 4:5 crop expands back to full height when rotation returns to 0
    const tilted: GeometryState = {
      ...createDefaultGeometryState(),
      cropAspect: '4:5',
      rotate: 15,
    };
    const small = refitCropForGeometry(tilted, 1600, 1000);
    const expanded = refitCropForGeometry({ ...tilted, rotate: 0, crop: small }, 1600, 1000);
    expect(expanded.h).toBeCloseTo(1, 3);
  });

  it('keeps extreme negative lens distortion strictly monotonic with exact inverse at corners', () => {
    const g: GeometryState = {
      ...createDefaultGeometryState(),
      lensDistortion: -0.45,
    };
    const t = buildGeometryTransform(g, 1200, 1200);
    let prevDist = -1;
    for (let i = 0; i <= 10; i++) {
      const u = 0.5 + (i / 10) * 0.5;
      const mapped = rectifiedToOrientedUv(t, u, u)!;
      expect(mapped).not.toBeNull();
      const d = Math.hypot(mapped[0] - 0.5, mapped[1] - 0.5);
      expect(d).toBeGreaterThan(prevDist);
      prevDist = d;
    }
    const cornerRect = orientedToRectifiedUv(t, 0.05, 0.05)!;
    const cornerBack = rectifiedToOrientedUv(t, cornerRect[0], cornerRect[1])!;
    expect(cornerBack[0]).toBeCloseTo(0.05, 5);
    expect(cornerBack[1]).toBeCloseTo(0.05, 5);
  });
});

describe('Guided Upright solver', () => {
  it('recovers roll, vertical, and horizontal keystone from 4 drawn lines', () => {
    const srcW = 1200;
    const srcH = 900;
    const trueGeo: GeometryState = {
      ...createDefaultGeometryState(),
      rotate: 3.4,
      vertical: -11.5,
      horizontal: 8.2,
      focalNorm: 1.15,
    };
    const tTrue = buildGeometryTransform(trueGeo, srcW, srcH);

    // Build 2 truly vertical + 2 truly horizontal rectified lines and project them back to source
    const makeLine = (
      id: string,
      orientation: 'vertical' | 'horizontal',
      ru1: number,
      rv1: number,
      ru2: number,
      rv2: number
    ): GuidedLine => {
      const a = rectifiedToOrientedUv(tTrue, ru1, rv1)!;
      const b = rectifiedToOrientedUv(tTrue, ru2, rv2)!;
      return { id, orientation, x1: a[0], y1: a[1], x2: b[0], y2: b[1] };
    };

    const lines: GuidedLine[] = [
      makeLine('v1', 'vertical', 0.28, 0.22, 0.28, 0.78),
      makeLine('v2', 'vertical', 0.72, 0.22, 0.72, 0.78),
      makeLine('h1', 'horizontal', 0.25, 0.3, 0.75, 0.3),
      makeLine('h2', 'horizontal', 0.25, 0.7, 0.75, 0.7),
    ];

    const solved = solveGuidedUpright(lines, createDefaultGeometryState(), srcW, srcH);
    expect(solved.rotate).toBeCloseTo(trueGeo.rotate, 1);
    expect(solved.vertical).toBeCloseTo(trueGeo.vertical, 1);
    expect(solved.horizontal).toBeCloseTo(trueGeo.horizontal, 1);
    expect(solved.residualDeg).toBeLessThan(0.05);
  });
});

describe('GeoCalib perspective field LM solver', () => {
  it('recovers exact roll, pitch, and focal length from synthetic fields with outliers', () => {
    const w = 160;
    const h = 128;
    const hw = w * h;
    const trueRollDeg = -4.5;
    const truePitchDeg = 12.2;
    const trueFocalNorm = 0.88;
    const fPx = trueFocalNorm * Math.max(w, h);
    const invF = 1 / fPx;
    const [gx, gy, gz] = gravityFromRollPitch(
      (trueRollDeg * Math.PI) / 180,
      (truePitchDeg * Math.PI) / 180
    );

    const upField = new Float32Array(2 * hw);
    const upConfidence = new Float32Array(hw);
    const latitudeField = new Float32Array(hw);
    const latitudeConfidence = new Float32Array(hw);

    const cx = w * 0.5;
    const cy = h * 0.5;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        const [ux, uy, lat] = predictPerspectivePixel(x + 0.5 - cx, y + 0.5 - cy, invF, gx, gy, gz);
        // Inject deterministic 10% outlier pixels to verify Cauchy robustness
        const isOutlier = idx % 10 === 0;
        upField[idx] = isOutlier ? 0.8 : ux;
        upField[hw + idx] = isOutlier ? 0.6 : uy;
        upConfidence[idx] = isOutlier ? 0.25 : 0.92;
        latitudeField[idx] = isOutlier ? -0.9 : lat;
        latitudeConfidence[idx] = isOutlier ? 0.25 : 0.9;
      }
    }

    const calib = solveGeoCalibFields({
      width: w,
      height: h,
      upField,
      upConfidence,
      latitudeField,
      latitudeConfidence,
    });

    expect(Math.abs(calib.rotate - trueRollDeg)).toBeLessThan(0.15);
    expect(Math.abs(calib.vertical - truePitchDeg)).toBeLessThan(0.15);
    expect(Math.abs(calib.focalNorm - trueFocalNorm)).toBeLessThan(0.02);
    expect(calib.confidence).toBeGreaterThan(0.7);
  });
});

describe('Classical LSD auto-perspective solver', () => {
  it('detects architectural facade edges and recovers tilt + vertical keystone', () => {
    // Render a crisp synthetic architectural grid projected through known camera tilt
    const w = 320;
    const h = 240;
    const gray = new Float32Array(w * h);
    const trueGeo: GeometryState = {
      ...createDefaultGeometryState(),
      rotate: 3.5,
      vertical: 10.0,
      horizontal: 0,
      focalNorm: 1.15,
    };
    const tTrue = buildGeometryTransform(trueGeo, w, h);

    // Evaluate each source pixel's rectified coordinate to paint a clean building window facade
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const rect = orientedToRectifiedUv(tTrue, x / (w - 1), y / (h - 1));
        if (!rect) continue;
        const [ru, rv] = rect;
        let val = 0.22;
        if (ru > 0.14 && ru < 0.86 && rv > 0.1 && rv < 0.9) {
          val = 0.72;
          // Draw crisp vertical pillars & horizontal floor bands
          const gx = ((ru - 0.14) / 0.12) % 1;
          const gy = ((rv - 0.1) / 0.16) % 1;
          if (gx < 0.16 || gy < 0.14) val = 0.14;
        }
        gray[y * w + x] = val;
      }
    }

    const lines = detectStructuralLines(gray, w, h);
    expect(lines.length).toBeGreaterThan(8);

    const sol = solveClassicalAutoPerspective(
      gray,
      w,
      h,
      createDefaultGeometryState(),
      w,
      h,
      'vertical'
    );
    expect(sol.confidence).toBeGreaterThan(0.5);
    expect(Math.abs(sol.rotate - trueGeo.rotate)).toBeLessThan(0.8);
    expect(Math.abs(sol.vertical - trueGeo.vertical)).toBeLessThan(1.2);
  });
});

describe('Geometry sanitization', () => {
  it('safely defaults malformed or legacy serialized geometry payloads', () => {
    const clean = sanitizeGeometryState({
      rotate: Number.NaN,
      vertical: 999,
      rotate90: -1,
      crop: { x: -5, y: 0.2, w: 50, h: 0.001 },
      cropAspect: 'invalid',
    });
    expect(clean.rotate).toBe(0);
    expect(clean.vertical).toBe(35);
    expect(clean.rotate90).toBe(3);
    expect(clean.crop.x).toBe(0);
    expect(clean.crop.h).toBe(0.05);
    expect(clean.cropAspect).toBe('free');
  });
});
