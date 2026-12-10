import type { AutoPerspectiveMode, GeometryState } from '../../types/geometry';
import { clamp } from '../../utils/math';
import { lineAngularResidualRad, solveLinearSmall } from './linearMath';
import { buildGeometryTransform } from './transform';

const DEG2RAD = Math.PI / 180;

export interface DetectedLineSegment {
  x1: number; // normalized [0, 1] in oriented source coords
  y1: number;
  x2: number;
  y2: number;
  lengthPx: number;
  strength: number;
  orientation: 'vertical' | 'horizontal';
}

export interface AutoPerspectiveSolution {
  rotate: number;
  vertical: number;
  horizontal: number;
  focalNorm?: number;
  confidence: number; // [0..1]
  lineCount: number;
  verticalLines: number;
  horizontalLines: number;
  engine: 'classical' | 'ai' | 'hybrid';
}

/** 3x3 separable Gaussian smoothing [1, 2, 1]/4 to suppress sensor/grain noise before edge detection. */
function smoothGray(src: Float32Array, w: number, h: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    tmp[row] = src[row];
    tmp[row + w - 1] = src[row + w - 1];
    for (let x = 1; x < w - 1; x++) {
      tmp[row + x] = 0.25 * src[row + x - 1] + 0.5 * src[row + x] + 0.25 * src[row + x + 1];
    }
  }
  for (let x = 0; x < w; x++) {
    out[x] = tmp[x];
    out[(h - 1) * w + x] = tmp[(h - 1) * w + x];
  }
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      out[row + x] = 0.25 * tmp[row - w + x] + 0.5 * tmp[row + x] + 0.25 * tmp[row + w + x];
    }
  }
  return out;
}

function angleDiffPi(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI * 0.5) d -= Math.PI;
  while (d < -Math.PI * 0.5) d += Math.PI;
  return d;
}

/**
 * Fast Line Segment Detector (LSD-inspired gradient region growing + weighted PCA line fit).
 * Extracts straight structural segments and classifies near-vertical / near-horizontal lines.
 */
export function detectStructuralLines(
  gray: Float32Array,
  w: number,
  h: number
): DetectedLineSegment[] {
  if (w < 16 || h < 16) return [];

  const blurred = smoothGray(gray, w, h);
  const n = w * h;
  const mag = new Float32Array(n);
  const lineAngle = new Float32Array(n); // edge tangent direction in [-pi/2, pi/2)

  // Scharr 3x3 gradient for high angular accuracy
  let maxMag = 0;
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x;
      const gx =
        3 * (blurred[idx - w + 1] - blurred[idx - w - 1]) +
        10 * (blurred[idx + 1] - blurred[idx - 1]) +
        3 * (blurred[idx + w + 1] - blurred[idx + w - 1]);
      const gy =
        3 * (blurred[idx + w - 1] - blurred[idx - w - 1]) +
        10 * (blurred[idx + w] - blurred[idx - w]) +
        3 * (blurred[idx + w + 1] - blurred[idx - w + 1]);
      const m = Math.hypot(gx, gy) / 32;
      mag[idx] = m;
      if (m > maxMag) maxMag = m;
      // Tangent is perpendicular to gradient (-gy, gx), folded to [-pi/2, pi/2)
      let ang = Math.atan2(gx, -gy);
      if (ang >= Math.PI * 0.5) ang -= Math.PI;
      if (ang < -Math.PI * 0.5) ang += Math.PI;
      lineAngle[idx] = ang;
    }
  }

  const minMag = Math.max(0.032, maxMag * 0.08);
  const visited = new Uint8Array(n);

  // Collect strong seed pixels sorted into coarse magnitude buckets (avoids full O(n log n) sort)
  const buckets: number[][] = Array.from({ length: 16 }, () => []);
  const invMax = 1 / Math.max(maxMag, 1e-5);
  for (let y = 2; y < h - 2; y++) {
    const row = y * w;
    for (let x = 2; x < w - 2; x++) {
      const idx = row + x;
      const m = mag[idx];
      if (m < minMag) continue;
      // Non-maximum suppression along approximate gradient direction
      const tang = lineAngle[idx];
      const gxDir = -Math.sin(tang);
      const gyDir = Math.cos(tang);
      const nx = Math.round(gxDir);
      const ny = Math.round(gyDir);
      if (m < mag[idx + ny * w + nx] || m < mag[idx - ny * w - nx]) continue;

      const b = Math.min(15, Math.floor(m * invMax * 16));
      buckets[b].push(idx);
    }
  }

  const angleTol = (18 * Math.PI) / 180;
  const minLengthPx = Math.max(18, Math.min(w, h) * 0.055);
  const segments: DetectedLineSegment[] = [];
  const queue = new Int32Array(2048);
  const regionPts = new Int32Array(2048);

  for (let b = 15; b >= 0; b--) {
    const seeds = buckets[b];
    for (let si = 0; si < seeds.length; si++) {
      const seed = seeds[si];
      if (visited[seed]) continue;

      // Region growing along aligned gradient orientation
      visited[seed] = 1;
      let qHead = 0;
      let qTail = 0;
      let rCount = 0;
      queue[qTail++] = seed;

      let sumSin2 = Math.sin(2 * lineAngle[seed]) * mag[seed];
      let sumCos2 = Math.cos(2 * lineAngle[seed]) * mag[seed];

      while (qHead < qTail && rCount < 1024) {
        const cur = queue[qHead++];
        regionPts[rCount++] = cur;
        const cx = cur % w;
        const cy = (cur - cx) / w;
        const meanAng = 0.5 * Math.atan2(sumSin2, sumCos2);

        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny <= 1 || ny >= h - 2) continue;
          const nRow = ny * w;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            if (nx <= 1 || nx >= w - 2) continue;
            const nIdx = nRow + nx;
            if (visited[nIdx] || mag[nIdx] < minMag * 0.72) continue;
            if (Math.abs(angleDiffPi(lineAngle[nIdx], meanAng)) <= angleTol) {
              visited[nIdx] = 1;
              if (qTail < queue.length) {
                queue[qTail++] = nIdx;
                const wm = mag[nIdx];
                sumSin2 += Math.sin(2 * lineAngle[nIdx]) * wm;
                sumCos2 += Math.cos(2 * lineAngle[nIdx]) * wm;
              }
            }
          }
        }
      }

      if (rCount < 10) continue;

      // Weighted PCA to fit line direction and check straightness/linearity
      let sumW = 0;
      let mx = 0;
      let my = 0;
      for (let i = 0; i < rCount; i++) {
        const idx = regionPts[i];
        const wm = mag[idx];
        const px = idx % w;
        const py = (idx - px) / w;
        sumW += wm;
        mx += wm * px;
        my += wm * py;
      }
      mx /= sumW;
      my /= sumW;

      let cxx = 0;
      let cxy = 0;
      let cyy = 0;
      for (let i = 0; i < rCount; i++) {
        const idx = regionPts[i];
        const wm = mag[idx];
        const dx = (idx % w) - mx;
        const dy = Math.floor(idx / w) - my;
        cxx += wm * dx * dx;
        cxy += wm * dx * dy;
        cyy += wm * dy * dy;
      }
      cxx /= sumW;
      cxy /= sumW;
      cyy /= sumW;

      const trace = cxx + cyy;
      const diff = cxx - cyy;
      const disc = Math.sqrt(diff * diff + 4 * cxy * cxy);
      const lambda1 = 0.5 * (trace + disc);
      const lambda2 = Math.max(0, 0.5 * (trace - disc));

      // Reject curved blobs / non-linear textures: require narrow transverse thickness
      const stdAlong = Math.sqrt(lambda1);
      const stdPerp = Math.sqrt(lambda2);
      if (stdAlong < minLengthPx * 0.24 || stdPerp > Math.max(1.85, stdAlong * 0.085)) continue;

      const dirAngle = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
      const ux = Math.cos(dirAngle);
      const uy = Math.sin(dirAngle);

      let minProj = Number.POSITIVE_INFINITY;
      let maxProj = Number.NEGATIVE_INFINITY;
      for (let i = 0; i < rCount; i++) {
        const idx = regionPts[i];
        const dx = (idx % w) - mx;
        const dy = Math.floor(idx / w) - my;
        const proj = dx * ux + dy * uy;
        if (proj < minProj) minProj = proj;
        if (proj > maxProj) maxProj = proj;
      }

      const lengthPx = maxProj - minProj;
      if (lengthPx < minLengthPx) continue;

      // Classify as near-vertical (within 32 deg of vertical) or near-horizontal (within 30 deg)
      const degFromHoriz = Math.abs((dirAngle * 180) / Math.PI); // [0..90]
      const degFromVert = 90 - degFromHoriz;
      let orientation: 'vertical' | 'horizontal' | null = null;
      if (degFromVert <= 32) orientation = 'vertical';
      else if (degFromHoriz <= 30) orientation = 'horizontal';
      if (!orientation) continue;

      const x1 = (mx + minProj * ux) / Math.max(w - 1, 1);
      const y1 = (my + minProj * uy) / Math.max(h - 1, 1);
      const x2 = (mx + maxProj * ux) / Math.max(w - 1, 1);
      const y2 = (my + maxProj * uy) / Math.max(h - 1, 1);

      segments.push({
        x1: clamp(x1, 0, 1),
        y1: clamp(y1, 0, 1),
        x2: clamp(x2, 0, 1),
        y2: clamp(y2, 0, 1),
        lengthPx,
        strength: (sumW / rCount) * Math.min(lengthPx / 60, 2.5),
        orientation,
      });
    }
  }

  // Keep strongest 160 segments for fast deterministic optimization
  segments.sort((a, b) => b.strength * b.lengthPx - a.strength * a.lengthPx);
  return segments.slice(0, 160);
}

/** Robust Cauchy IRLS weight to ignore diagonal railings, rooflines, and shadows. */
function cauchyWeight(residualRad: number, scaleRad: number): number {
  const t = residualRad / scaleRad;
  return 1 / (1 + t * t);
}

function lineResidualRad(
  seg: DetectedLineSegment,
  t: ReturnType<typeof buildGeometryTransform>
): number | null {
  return lineAngularResidualRad(seg.x1, seg.y1, seg.x2, seg.y2, seg.orientation, t);
}

interface FitResult {
  rotate: number;
  vertical: number;
  horizontal: number;
  inlierRatio: number;
  inlierWeightSum: number;
}

/**
 * Robust IRLS + Levenberg-Marquardt optimizer over detected line segments.
 * Uses coarse-to-fine Cauchy scale (8 deg -> 2.2 deg) with verified step acceptance
 * and consistent radian-squared regularization.
 */
function optimizeAnglesFromLines(
  segments: DetectedLineSegment[],
  baseGeometry: GeometryState,
  srcW: number,
  srcH: number,
  activeParams: (0 | 1 | 2)[],
  initial: [number, number, number]
): FitResult {
  const bounds: [number, number][] = [
    [-25, 25],
    [-28, 28],
    [-25, 25],
  ];
  const params = [...initial];
  const k = activeParams.length;
  const eps = 1e-3;
  // Regularization on (angleRad)^2; in degree units, d/d(deg)[0.5 * reg * (deg * DEG2RAD)^2] = reg * DEG2RAD^2 * deg
  const regWeightRad = 0.08;
  const regDeg2 = regWeightRad * DEG2RAD * DEG2RAD;

  const evalCauchyObjective = (p: number[], scaleRad: number): number => {
    const t = buildGeometryTransform(
      { ...baseGeometry, rotate: p[0], vertical: p[1], horizontal: p[2] },
      srcW,
      srcH
    );
    const invS2 = 1 / (scaleRad * scaleRad);
    let cost = 0;
    for (const seg of segments) {
      const r = lineResidualRad(seg, t);
      if (r === null) continue;
      const wBase = seg.strength * seg.lengthPx;
      // 0.5 * s^2 * ln(1 + (r/s)^2) has exact derivative r / (1 + (r/s)^2) = cauchyWeight(r, s) * r
      cost += 0.5 * wBase * scaleRad * scaleRad * Math.log1p(r * r * invS2);
    }
    for (const pIdx of activeParams) {
      cost += 0.5 * regDeg2 * p[pIdx] * p[pIdx];
    }
    return cost;
  };

  const scalesDeg = [8.0, 4.0, 2.2];
  for (const scaleDeg of scalesDeg) {
    const scaleRad = scaleDeg * DEG2RAD;
    let curCost = evalCauchyObjective(params, scaleRad);
    let lambda = 0.05;

    for (let iter = 0; iter < 14; iter++) {
      const gCur: GeometryState = {
        ...baseGeometry,
        rotate: params[0],
        vertical: params[1],
        horizontal: params[2],
      };
      const tCur = buildGeometryTransform(gCur, srcW, srcH);

      const tPerturbed = activeParams.map((pIdx) => {
        const pPlus = [...params];
        const pMinus = [...params];
        pPlus[pIdx] += eps;
        pMinus[pIdx] -= eps;
        return {
          plus: buildGeometryTransform(
            { ...baseGeometry, rotate: pPlus[0], vertical: pPlus[1], horizontal: pPlus[2] },
            srcW,
            srcH
          ),
          minus: buildGeometryTransform(
            { ...baseGeometry, rotate: pMinus[0], vertical: pMinus[1], horizontal: pMinus[2] },
            srcW,
            srcH
          ),
        };
      });

      const H: number[][] = Array.from({ length: k }, () => new Array(k).fill(0));
      const gVec: number[] = new Array(k).fill(0);

      for (const seg of segments) {
        const r = lineResidualRad(seg, tCur);
        if (r === null) continue;
        const wSeg = seg.strength * seg.lengthPx * cauchyWeight(r, scaleRad);
        if (wSeg < 1e-6) continue;

        const jac = new Array<number>(k);
        let ok = true;
        for (let j = 0; j < k; j++) {
          const rp = lineResidualRad(seg, tPerturbed[j].plus);
          const rm = lineResidualRad(seg, tPerturbed[j].minus);
          if (rp === null || rm === null) {
            ok = false;
            break;
          }
          jac[j] = (rp - rm) / (2 * eps);
        }
        if (!ok) continue;

        for (let a = 0; a < k; a++) {
          gVec[a] -= wSeg * jac[a] * r;
          for (let b = 0; b < k; b++) {
            H[a][b] += wSeg * jac[a] * jac[b];
          }
        }
      }

      for (let a = 0; a < k; a++) {
        const pIdx = activeParams[a];
        H[a][a] += regDeg2;
        gVec[a] -= regDeg2 * params[pIdx];
        H[a][a] += lambda * Math.max(H[a][a], 1e-3);
      }

      const delta = solveLinearSmall(H, gVec);
      if (!delta) {
        lambda = Math.min(1e5, lambda * 5);
        continue;
      }

      const candidate = [...params];
      let stepNorm = 0;
      for (let j = 0; j < k; j++) {
        const pIdx = activeParams[j];
        const step = clamp(delta[j], -6, 6);
        candidate[pIdx] = clamp(candidate[pIdx] + step, bounds[pIdx][0], bounds[pIdx][1]);
        stepNorm += Math.abs(step);
      }

      const nextCost = evalCauchyObjective(candidate, scaleRad);
      if (nextCost < curCost) {
        params[0] = candidate[0];
        params[1] = candidate[1];
        params[2] = candidate[2];
        curCost = nextCost;
        lambda = Math.max(1e-4, lambda * 0.5);
        if (stepNorm < 0.01) break;
      } else {
        lambda = Math.min(1e5, lambda * 5);
      }
    }
  }

  // Evaluate final inlier consensus (within 2.5 deg of upright/level)
  const tFinal = buildGeometryTransform(
    { ...baseGeometry, rotate: params[0], vertical: params[1], horizontal: params[2] },
    srcW,
    srcH
  );
  let totalW = 0;
  let inlierW = 0;
  const inlierThreshRad = (2.5 * Math.PI) / 180;
  for (const seg of segments) {
    const r = lineResidualRad(seg, tFinal);
    if (r === null) continue;
    const wSeg = seg.strength * seg.lengthPx;
    totalW += wSeg;
    if (Math.abs(r) <= inlierThreshRad) {
      inlierW += wSeg;
    }
  }

  return {
    rotate: Math.round(params[0] * 100) / 100,
    vertical: Math.round(params[1] * 100) / 100,
    horizontal: Math.round(params[2] * 100) / 100,
    inlierRatio: totalW > 0 ? inlierW / totalW : 0,
    inlierWeightSum: inlierW,
  };
}

/**
 * Checks whether detected vertical (or horizontal) lines have enough spatial spread across
 * the frame to reliably distinguish perspective keystone from pure roll.
 */
function hasSpatialSpread(segments: DetectedLineSegment[], axis: 'x' | 'y'): boolean {
  if (segments.length < 3) return false;
  let minC = 1;
  let maxC = 0;
  for (const s of segments) {
    const c = axis === 'x' ? 0.5 * (s.x1 + s.x2) : 0.5 * (s.y1 + s.y2);
    if (c < minC) minC = c;
    if (c > maxC) maxC = c;
  }
  return maxC - minC >= 0.22;
}

/**
 * Instant classical CV auto-perspective solver (zero model download, <20 ms).
 */
export function solveClassicalAutoPerspective(
  gray: Float32Array,
  bufW: number,
  bufH: number,
  baseGeometry: GeometryState,
  srcW: number,
  srcH: number,
  mode: AutoPerspectiveMode
): AutoPerspectiveSolution {
  const allSegments = detectStructuralLines(gray, bufW, bufH);
  const vSegs = allSegments.filter((s) => s.orientation === 'vertical');
  const hSegs = allSegments.filter((s) => s.orientation === 'horizontal');

  if (allSegments.length < 2) {
    return {
      rotate: 0,
      vertical: 0,
      horizontal: 0,
      confidence: 0,
      lineCount: allSegments.length,
      verticalLines: vSegs.length,
      horizontalLines: hSegs.length,
      engine: 'classical',
    };
  }

  const canSolveVertical = hasSpatialSpread(vSegs, 'x');
  const canSolveHorizontal = hasSpatialSpread(hSegs, 'y');

  if (mode === 'level') {
    const fit = optimizeAnglesFromLines(allSegments, baseGeometry, srcW, srcH, [0], [0, 0, 0]);
    const conf = clamp(fit.inlierRatio * Math.min(1, allSegments.length / 8), 0, 1);
    return {
      rotate: fit.rotate,
      vertical: 0,
      horizontal: 0,
      confidence: conf,
      lineCount: allSegments.length,
      verticalLines: vSegs.length,
      horizontalLines: hSegs.length,
      engine: 'classical',
    };
  }

  if (mode === 'vertical') {
    const active: (0 | 1 | 2)[] = canSolveVertical ? [0, 1] : [0];
    const usedSegs = canSolveVertical ? (vSegs.length >= 4 ? vSegs : allSegments) : allSegments;
    const fit = optimizeAnglesFromLines(usedSegs, baseGeometry, srcW, srcH, active, [0, 0, 0]);
    const conf = clamp(fit.inlierRatio * Math.min(1, usedSegs.length / 10), 0, 1);
    return {
      rotate: fit.rotate,
      vertical: fit.vertical,
      horizontal: 0,
      confidence: conf,
      lineCount: allSegments.length,
      verticalLines: vSegs.length,
      horizontalLines: hSegs.length,
      engine: 'classical',
    };
  }

  if (mode === 'full') {
    const active: (0 | 1 | 2)[] = [0];
    if (canSolveVertical) active.push(1);
    if (canSolveHorizontal) active.push(2);
    const fit = optimizeAnglesFromLines(allSegments, baseGeometry, srcW, srcH, active, [0, 0, 0]);
    const conf = clamp(fit.inlierRatio * Math.min(1, allSegments.length / 12), 0, 1);
    return {
      rotate: fit.rotate,
      vertical: fit.vertical,
      horizontal: fit.horizontal,
      confidence: conf,
      lineCount: allSegments.length,
      verticalLines: vSegs.length,
      horizontalLines: hSegs.length,
      engine: 'classical',
    };
  }

  // 'auto': Lightroom-style balanced correction (level + gentle-to-full vertical + conservative yaw)
  const active: (0 | 1 | 2)[] = [0];
  if (canSolveVertical) active.push(1);
  if (canSolveHorizontal && hSegs.length >= 6) active.push(2);
  const fit = optimizeAnglesFromLines(allSegments, baseGeometry, srcW, srcH, active, [0, 0, 0]);
  const conf = clamp(fit.inlierRatio * Math.min(1, allSegments.length / 12), 0, 1);

  // Softly damp extreme vertical/horizontal keystones in Auto mode so composition isn't over-cropped
  const verticalDamped =
    Math.abs(fit.vertical) > 16
      ? Math.sign(fit.vertical) * (16 + (Math.abs(fit.vertical) - 16) * 0.55)
      : fit.vertical * 0.92;
  const horizontalDamped =
    conf > 0.55 && Math.abs(fit.horizontal) <= 14 ? fit.horizontal * 0.65 : 0;

  return {
    rotate: fit.rotate,
    vertical: Math.round(verticalDamped * 100) / 100,
    horizontal: Math.round(horizontalDamped * 100) / 100,
    confidence: conf,
    lineCount: allSegments.length,
    verticalLines: vSegs.length,
    horizontalLines: hSegs.length,
    engine: 'classical',
  };
}

/**
 * Refines ONLY horizontal keystone (yaw) given an already-solved (rotate, vertical, focalNorm),
 * e.g. combining GeoCalib AI's rock-solid gravity calibration with LSD horizontal facade lines
 * for true Hybrid Full rectification.
 */
export function refineHorizontalYawFromLines(
  gray: Float32Array,
  bufW: number,
  bufH: number,
  baseGeometry: GeometryState,
  srcW: number,
  srcH: number
): { horizontal: number; horizontalLines: number; confidence: number } {
  const allSegments = detectStructuralLines(gray, bufW, bufH);
  const hSegs = allSegments.filter((s) => s.orientation === 'horizontal');
  if (!hasSpatialSpread(hSegs, 'y') || hSegs.length < 4) {
    return { horizontal: 0, horizontalLines: hSegs.length, confidence: 0 };
  }
  const fit = optimizeAnglesFromLines(
    hSegs,
    baseGeometry,
    srcW,
    srcH,
    [2],
    [baseGeometry.rotate, baseGeometry.vertical, 0]
  );
  const conf = clamp(fit.inlierRatio * Math.min(1, hSegs.length / 8), 0, 1);
  return {
    horizontal: conf >= 0.4 ? fit.horizontal : 0,
    horizontalLines: hSegs.length,
    confidence: conf,
  };
}
