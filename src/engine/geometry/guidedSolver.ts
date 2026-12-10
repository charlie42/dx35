import type { GeometryState, GuidedLine } from '../../types/geometry';
import { clamp } from '../../utils/math';
import { lineAngularResidualRad, solveLinearSmall } from './linearMath';
import { buildGeometryTransform } from './transform';

export interface GuidedSolveResult {
  rotate: number;
  vertical: number;
  horizontal: number;
  residualDeg: number;
}

/**
 * Evaluates per-line angular error (in radians) after transforming each guided line
 * from oriented source space into rectified space.
 *   - Vertical lines want dx' = 0 (angle from vertical = atan2(dx', |dy'|))
 *   - Horizontal lines want dy' = 0 (angle from horizontal = atan2(dy', |dx'|))
 */
function evaluateLineResiduals(
  lines: GuidedLine[],
  baseGeometry: GeometryState,
  rotate: number,
  vertical: number,
  horizontal: number,
  srcW: number,
  srcH: number
): number[] | null {
  const g: GeometryState = {
    ...baseGeometry,
    rotate,
    vertical,
    horizontal,
  };
  const t = buildGeometryTransform(g, srcW, srcH);
  const residuals: number[] = [];

  for (const line of lines) {
    const res = lineAngularResidualRad(line.x1, line.y1, line.x2, line.y2, line.orientation, t);
    if (res === null) return null;
    residuals.push(res);
  }

  return residuals;
}

/**
 * Solves (rotate, vertical, horizontal) from 1..4 Guided Upright lines using
 * damped Levenberg-Marquardt directly on the rectified angular residuals.
 *
 * Degrees of freedom unlocked automatically based on user lines:
 *   - 1 line (V or H):               solves [rotate] only
 *   - 2+ vertical lines (0-1 H):     solves [rotate, vertical] (and [horizontal] if 2+ H)
 *   - 2+ horizontal lines (0-1 V):   solves [rotate, horizontal] (and [vertical] if 2+ V)
 *   - 1 V + 1 H (L-shape):           solves [rotate, vertical] softly if non-orthogonal, else [rotate]
 */
export function solveGuidedUpright(
  lines: GuidedLine[],
  baseGeometry: GeometryState,
  srcW: number,
  srcH: number
): GuidedSolveResult {
  if (lines.length === 0) {
    return { rotate: 0, vertical: 0, horizontal: 0, residualDeg: 0 };
  }

  const vCount = lines.filter((l) => l.orientation === 'vertical').length;
  const hCount = lines.filter((l) => l.orientation === 'horizontal').length;

  // Choose active parameter indices: 0 = rotate, 1 = vertical, 2 = horizontal
  const activeParams: (0 | 1 | 2)[] = [0];
  if (vCount >= 2) activeParams.push(1);
  if (hCount >= 2) activeParams.push(2);
  // If user drew 1 vertical + 1 horizontal that aren't orthogonal, allow vertical keystone too
  if (vCount === 1 && hCount === 1) activeParams.push(1);

  const bounds: [number, number][] = [
    [-45, 45],
    [-35, 35],
    [-35, 35],
  ];

  const params = [0, 0, 0]; // [rotate, vertical, horizontal]
  let lambda = 1e-2;
  const eps = 1e-3;
  // Tiny Tikhonov prior keeps under-constrained solutions well-behaved
  const priorWeight = 1e-4;

  const evalCost = (p: number[]): { res: number[]; cost: number } | null => {
    const res = evaluateLineResiduals(lines, baseGeometry, p[0], p[1], p[2], srcW, srcH);
    if (!res) return null;
    let cost = 0;
    for (const r of res) cost += r * r;
    for (const idx of activeParams) cost += priorWeight * (p[idx] * 0.02) ** 2;
    return { res, cost };
  };

  let current = evalCost(params);
  if (!current) {
    return { rotate: 0, vertical: 0, horizontal: 0, residualDeg: 0 };
  }

  const k = activeParams.length;
  const m = lines.length;

  for (let iter = 0; iter < 28; iter++) {
    // Build m x k Jacobian via central differences
    const J: number[][] = Array.from({ length: m }, () => new Array(k).fill(0));
    let jacOk = true;
    for (let j = 0; j < k; j++) {
      const pIdx = activeParams[j];
      const pPlus = [...params];
      const pMinus = [...params];
      pPlus[pIdx] += eps;
      pMinus[pIdx] -= eps;
      const rPlus = evaluateLineResiduals(
        lines,
        baseGeometry,
        pPlus[0],
        pPlus[1],
        pPlus[2],
        srcW,
        srcH
      );
      const rMinus = evaluateLineResiduals(
        lines,
        baseGeometry,
        pMinus[0],
        pMinus[1],
        pMinus[2],
        srcW,
        srcH
      );
      if (!rPlus || !rMinus) {
        jacOk = false;
        break;
      }
      for (let i = 0; i < m; i++) {
        J[i][j] = (rPlus[i] - rMinus[i]) / (2 * eps);
      }
    }
    if (!jacOk) break;

    // Normal equations: (J^T J + prior + lambda * diag) dx = -(J^T r + prior_grad)
    const H: number[][] = Array.from({ length: k }, () => new Array(k).fill(0));
    const gVec: number[] = new Array(k).fill(0);
    for (let a = 0; a < k; a++) {
      for (let b = 0; b < k; b++) {
        let sum = 0;
        for (let i = 0; i < m; i++) sum += J[i][a] * J[i][b];
        H[a][b] = sum;
      }
      let grad = 0;
      for (let i = 0; i < m; i++) grad += J[i][a] * current.res[i];
      const pVal = params[activeParams[a]];
      grad += priorWeight * 0.0004 * pVal;
      H[a][a] += priorWeight * 0.0004;
      H[a][a] += lambda * Math.max(H[a][a], 1e-4);
      gVec[a] = -grad;
    }

    const delta = solveLinearSmall(H, gVec);
    if (!delta) {
      lambda *= 10;
      continue;
    }

    const candidate = [...params];
    let stepNorm = 0;
    for (let j = 0; j < k; j++) {
      const pIdx = activeParams[j];
      const step = clamp(delta[j], -10, 10);
      candidate[pIdx] = clamp(candidate[pIdx] + step, bounds[pIdx][0], bounds[pIdx][1]);
      stepNorm += Math.abs(step);
    }

    const next = evalCost(candidate);
    if (next && next.cost < current.cost) {
      params[0] = candidate[0];
      params[1] = candidate[1];
      params[2] = candidate[2];
      current = next;
      lambda = Math.max(1e-5, lambda * 0.4);
      if (stepNorm < 1e-4) break;
    } else {
      lambda = Math.min(1e5, lambda * 5);
    }
  }

  let rmsRad = 0;
  for (const r of current.res) rmsRad += r * r;
  const residualDeg = Math.sqrt(rmsRad / Math.max(m, 1)) * (180 / Math.PI);

  return {
    rotate: Math.round(params[0] * 100) / 100,
    vertical: Math.round(params[1] * 100) / 100,
    horizontal: Math.round(params[2] * 100) / 100,
    residualDeg,
  };
}

/**
 * Classifies a user-drawn line as vertical or horizontal based on its aspect-corrected slope.
 */
export function inferGuidedOrientation(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  orientedW: number,
  orientedH: number
): 'vertical' | 'horizontal' {
  const dx = Math.abs(x2 - x1) * orientedW;
  const dy = Math.abs(y2 - y1) * orientedH;
  return dy >= dx ? 'vertical' : 'horizontal';
}

/**
 * Snaps a normalized UV point to the strongest nearby gradient edge within `radiusPx`
 * on a grayscale analysis buffer (for smooth magnetic Guided Upright placement).
 */
export function snapUvToStrongEdge(
  gray: Float32Array,
  width: number,
  height: number,
  u: number,
  v: number,
  radiusPx = 6
): [number, number] {
  const cx = Math.round(clamp(u, 0, 1) * (width - 1));
  const cy = Math.round(clamp(v, 0, 1) * (height - 1));

  let bestScore = 0;
  let bestX = cx;
  let bestY = cy;

  const yMin = Math.max(1, cy - radiusPx);
  const yMax = Math.min(height - 2, cy + radiusPx);
  const xMin = Math.max(1, cx - radiusPx);
  const xMax = Math.min(width - 2, cx + radiusPx);

  for (let y = yMin; y <= yMax; y++) {
    const row = y * width;
    for (let x = xMin; x <= xMax; x++) {
      const dist = Math.hypot(x - cx, y - cy);
      if (dist > radiusPx) continue;
      const gx = gray[row + x + 1] - gray[row + x - 1];
      const gy = gray[row + width + x] - gray[row - width + x];
      const mag = Math.hypot(gx, gy);
      // Slight preference for closer pixels so it feels natural rather than jumpy
      const score = mag * (1 - 0.35 * (dist / Math.max(radiusPx, 1)));
      if (score > bestScore) {
        bestScore = score;
        bestX = x;
        bestY = y;
      }
    }
  }

  // Only snap if a genuinely distinct edge exists nearby
  if (bestScore < 0.06) return [u, v];
  return [bestX / Math.max(width - 1, 1), bestY / Math.max(height - 1, 1)];
}
