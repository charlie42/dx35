import {
  CROP_ASPECT_OPTIONS,
  type CropAspectId,
  type CropRect,
  createDefaultCropRect,
  type GeometryState,
} from '../../types/geometry';
import { clamp } from '../../utils/math';

const DEG2RAD = Math.PI / 180;

/** 3x3 matrix in row-major order [m00, m01, m02, m10, m11, m12, m20, m21, m22]. */
export type Mat3 = [number, number, number, number, number, number, number, number, number];

export interface GeometryTransform {
  orientedWidth: number;
  orientedHeight: number;
  /** w = orientedWidth / max(W,H), h = orientedHeight / max(W,H) */
  normW: number;
  normH: number;
  /** Row-major 3x3: oriented sensor coords -> rectified sensor coords */
  fwd: Mat3;
  /** Row-major 3x3: rectified sensor coords -> oriented sensor coords */
  inv: Mat3;
  /** Column-major Float32Array(9) of `inv` ready for gl.uniformMatrix3fv(..., false, ...) */
  invColMajor: Float32Array;
  lensDistortion: number;
  rotate90: 0 | 1 | 2 | 3;
  flipH: boolean;
  flipV: boolean;
  isIdentityPerspective: boolean;
}

export function mulMat3(a: Mat3, b: Mat3): Mat3 {
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
    a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
    a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
    a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
    a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
    a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
    a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ];
}

export function invertMat3(m: Mat3): Mat3 {
  const c00 = m[4] * m[8] - m[5] * m[7];
  const c01 = m[5] * m[6] - m[3] * m[8];
  const c02 = m[3] * m[7] - m[4] * m[6];
  const det = m[0] * c00 + m[1] * c01 + m[2] * c02;
  if (Math.abs(det) < 1e-10) {
    return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  }
  const invDet = 1 / det;
  return [
    c00 * invDet,
    (m[2] * m[7] - m[1] * m[8]) * invDet,
    (m[1] * m[5] - m[2] * m[4]) * invDet,
    c01 * invDet,
    (m[0] * m[8] - m[2] * m[6]) * invDet,
    (m[2] * m[3] - m[0] * m[5]) * invDet,
    c02 * invDet,
    (m[1] * m[6] - m[0] * m[7]) * invDet,
    (m[0] * m[4] - m[1] * m[3]) * invDet,
  ];
}

export function toColumnMajor(m: Mat3): Float32Array {
  return new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
}

export function getOrientedDimensions(
  srcW: number,
  srcH: number,
  rotate90: 0 | 1 | 2 | 3
): { width: number; height: number } {
  const safeW = Math.max(1, srcW);
  const safeH = Math.max(1, srcH);
  return rotate90 === 1 || rotate90 === 3
    ? { width: safeH, height: safeW }
    : { width: safeW, height: safeH };
}

export function getOutputDimensions(
  srcW: number,
  srcH: number,
  g: GeometryState,
  includeCrop = true
): { width: number; height: number } {
  const oriented = getOrientedDimensions(srcW, srcH, g.rotate90);
  if (!includeCrop) return oriented;
  return {
    width: Math.max(1, Math.round(oriented.width * g.crop.w)),
    height: Math.max(1, Math.round(oriented.height * g.crop.h)),
  };
}

export function resolveTargetCropAspect(
  cropAspect: CropAspectId,
  cropAspectInverted: boolean,
  orientedW: number,
  orientedH: number
): number | null {
  if (cropAspect === 'free') return null;
  let baseRatio: number;
  if (cropAspect === 'original') {
    baseRatio = orientedW / Math.max(orientedH, 1);
  } else {
    const opt = CROP_ASPECT_OPTIONS.find((o) => o.id === cropAspect);
    baseRatio = opt?.ratio ?? 1;
  }
  return cropAspectInverted && Math.abs(baseRatio - 1) > 1e-4 ? 1 / baseRatio : baseRatio;
}

/**
 * Builds the physically exact 3D camera rectification homography:
 *   H_fwd = A_aspect * K * R_y(yaw) * R_x(pitch) * R_z(roll) * K^-1
 *
 * Rotation order R_y * R_x * R_z ensures:
 *   1. Roll unrolls the camera around the optical axis (matches GeoCalib Gravity.from_rp).
 *   2. Pitch levels the camera to horizontal (world-up becomes strictly [0, -1, 0]).
 *   3. Yaw pans around the already-upright vertical axis without tilting vertical lines.
 */
export function buildGeometryTransform(
  g: GeometryState,
  srcW: number,
  srcH: number
): GeometryTransform {
  const { width: orientedWidth, height: orientedHeight } = getOrientedDimensions(
    srcW,
    srcH,
    g.rotate90
  );
  const longEdge = Math.max(orientedWidth, orientedHeight, 1);
  const normW = orientedWidth / longEdge;
  const normH = orientedHeight / longEdge;

  const isIdPersp =
    Math.abs(g.rotate) < 1e-7 &&
    Math.abs(g.vertical) < 1e-7 &&
    Math.abs(g.horizontal) < 1e-7 &&
    Math.abs(g.aspect) < 1e-7 &&
    Math.abs(g.lensDistortion) < 1e-7;
  if (isIdPersp) {
    const id: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    return {
      orientedWidth,
      orientedHeight,
      normW,
      normH,
      fwd: id,
      inv: id,
      invColMajor: toColumnMajor(id),
      lensDistortion: 0,
      rotate90: g.rotate90,
      flipH: g.flipH,
      flipV: g.flipV,
      isIdentityPerspective: true,
    };
  }

  const f = clamp(g.focalNorm, 0.45, 3.2);
  const roll = g.rotate * DEG2RAD;
  const pitch = g.vertical * DEG2RAD;
  const yaw = g.horizontal * DEG2RAD;

  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);

  // R_z(roll) in Y-down right-handed camera coordinates (X right, Y down, Z forward)
  const rz: Mat3 = [cr, -sr, 0, sr, cr, 0, 0, 0, 1];
  // R_x(pitch): positive pitch stretches top wider (corrects shooting upward at buildings)
  const rx: Mat3 = [1, 0, 0, 0, cp, -sp, 0, sp, cp];
  // R_y(yaw): positive yaw stretches right side taller (corrects shooting angled right)
  const ry: Mat3 = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];

  const r = mulMat3(ry, mulMat3(rx, rz));

  // K * R * K^-1 with K = diag(f, f, 1)
  const kRKinv: Mat3 = [r[0], r[1], r[2] * f, r[3], r[4], r[5] * f, r[6] / f, r[7] / f, r[8]];

  // Re-center the optical center (0, 0) back to (0, 0) like a tilt-shift lens so heavy pitch/yaw
  // never pushes the rectified image out of the [0, 1]^2 viewport.
  const centerW = Math.abs(kRKinv[8]) > 1e-6 ? kRKinv[8] : 1;
  const shiftX = -kRKinv[2] / centerW;
  const shiftY = -kRKinv[5] / centerW;
  const tCenter: Mat3 = [1, 0, shiftX, 0, 1, shiftY, 0, 0, 1];

  // Optional artistic aspect ratio compensation
  const aspectScaleX = Math.exp(g.aspect * 0.45);
  const aspectScaleY = 1 / aspectScaleX;
  const aMat: Mat3 = [aspectScaleX, 0, 0, 0, aspectScaleY, 0, 0, 0, 1];

  const fwd = mulMat3(aMat, mulMat3(tCenter, kRKinv));
  const inv = invertMat3(fwd);

  return {
    orientedWidth,
    orientedHeight,
    normW,
    normH,
    fwd,
    inv,
    invColMajor: toColumnMajor(inv),
    lensDistortion: g.lensDistortion,
    rotate90: g.rotate90,
    flipH: g.flipH,
    flipV: g.flipV,
    isIdentityPerspective: false,
  };
}

/** Apply radial barrel/pincushion mapping in centered normalized sensor coordinates. */
function applyRadialDistortion(px: number, py: number, k1: number): [number, number] {
  if (Math.abs(k1) < 1e-5) return [px, py];
  // Normalized radius^2 relative to corner distance (rCorner ~ 0.6..0.707)
  const r2 = (px * px + py * py) * 2.0;
  // Strictly monotonic for both k1 > 0 and k1 < 0 (matches common.glsl mapGeometryUv)
  const factor = k1 >= 0 ? 1 + k1 * r2 : 1 / Math.sqrt(1 - 2 * k1 * r2);
  return [px * factor, py * factor];
}

/** Invert radial distortion exactly for k1 < 0 and via 5 Newton steps for k1 > 0. */
function invertRadialDistortion(dx: number, dy: number, k1: number): [number, number] {
  if (Math.abs(k1) < 1e-5) return [dx, dy];
  const rDist = Math.hypot(dx, dy);
  if (rDist < 1e-7) return [dx, dy];
  if (k1 < 0) {
    // Exact closed-form inverse of y = r / sqrt(1 - 4 * k1 * r^2)
    const denom = Math.max(1 + 4 * k1 * rDist * rDist, 1e-6);
    const s = 1 / Math.sqrt(denom);
    return [dx * s, dy * s];
  }
  let r = rDist;
  for (let i = 0; i < 5; i++) {
    const f = r * (1 + 2 * k1 * r * r) - rDist;
    const df = 1 + 6 * k1 * r * r;
    if (Math.abs(df) < 1e-6) break;
    r = Math.max(0, r - f / df);
  }
  const s = r / rDist;
  return [dx * s, dy * s];
}

/** Map rectified top-down UV [0,1]^2 -> oriented source UV [0,1]^2 (returns null if behind camera). */
export function rectifiedToOrientedUv(
  t: GeometryTransform,
  u: number,
  v: number
): [number, number] | null {
  const rx = (u - 0.5) * t.normW;
  const ry = (v - 0.5) * t.normH;
  const m = t.inv;
  const w = m[6] * rx + m[7] * ry + m[8];
  if (w <= 1e-4) return null;
  let px = (m[0] * rx + m[1] * ry + m[2]) / w;
  let py = (m[3] * rx + m[4] * ry + m[5]) / w;
  if (Math.abs(t.lensDistortion) > 1e-5) {
    [px, py] = applyRadialDistortion(px, py, t.lensDistortion);
  }
  return [px / t.normW + 0.5, py / t.normH + 0.5];
}

/** Map oriented source top-down UV [0,1]^2 -> rectified top-down UV [0,1]^2. */
export function orientedToRectifiedUv(
  t: GeometryTransform,
  u: number,
  v: number
): [number, number] | null {
  let px = (u - 0.5) * t.normW;
  let py = (v - 0.5) * t.normH;
  if (Math.abs(t.lensDistortion) > 1e-5) {
    [px, py] = invertRadialDistortion(px, py, t.lensDistortion);
  }
  const m = t.fwd;
  const w = m[6] * px + m[7] * py + m[8];
  if (w <= 1e-4) return null;
  const rx = (m[0] * px + m[1] * py + m[2]) / w;
  const ry = (m[3] * px + m[4] * py + m[5]) / w;
  return [rx / t.normW + 0.5, ry / t.normH + 0.5];
}

/** Map oriented top-down UV -> raw texture top-down UV (undoing flipH, flipV, rotate90). */
export function orientedToRawUv(
  u: number,
  v: number,
  rotate90: 0 | 1 | 2 | 3,
  flipH: boolean,
  flipV: boolean
): [number, number] {
  const fu = flipH ? 1 - u : u;
  const fv = flipV ? 1 - v : v;
  switch (rotate90) {
    case 1: // 90 deg CW: oriented (u, v) came from raw (v, 1 - u)
      return [fv, 1 - fu];
    case 2: // 180 deg
      return [1 - fu, 1 - fv];
    case 3: // 270 deg CW (90 CCW): oriented (u, v) came from raw (1 - v, u)
      return [1 - fv, fu];
    default:
      return [fu, fv];
  }
}

/** Map output canvas top-down UV (after crop) -> raw source texture top-down UV, or null if out of bounds. */
export function outputToRawUv(
  g: GeometryState,
  srcW: number,
  srcH: number,
  outU: number,
  outV: number,
  applyCrop = true
): [number, number] | null {
  const t = buildGeometryTransform(g, srcW, srcH);
  const rectU = applyCrop ? g.crop.x + outU * g.crop.w : outU;
  const rectV = applyCrop ? g.crop.y + outV * g.crop.h : outV;
  const oriented = rectifiedToOrientedUv(t, rectU, rectV);
  if (!oriented) return null;
  if (oriented[0] < 0 || oriented[0] > 1 || oriented[1] < 0 || oriented[1] > 1) {
    return null;
  }
  return orientedToRawUv(oriented[0], oriented[1], g.rotate90, g.flipH, g.flipV);
}

/** Checks if a rectified-space point maps strictly inside the valid [0,1]^2 oriented source image. */
export function isRectifiedPointValid(
  t: GeometryTransform,
  u: number,
  v: number,
  margin = 1e-4
): boolean {
  const pt = rectifiedToOrientedUv(t, u, v);
  if (!pt) return false;
  return pt[0] >= margin && pt[0] <= 1 - margin && pt[1] >= margin && pt[1] <= 1 - margin;
}

/** Checks if an axis-aligned rectangle in rectified UV space lies completely inside the valid image. */
export function isCropRectValid(t: GeometryTransform, rect: CropRect, margin = 1e-4): boolean {
  if (rect.w <= 1e-4 || rect.h <= 1e-4) return false;
  if (
    rect.x < -1e-4 ||
    rect.y < -1e-4 ||
    rect.x + rect.w > 1 + 1e-4 ||
    rect.y + rect.h > 1 + 1e-4
  ) {
    return false;
  }
  const x0 = rect.x;
  const y0 = rect.y;
  const x1 = rect.x + rect.w;
  const y1 = rect.y + rect.h;

  // Test all 4 corners first (sufficient for pure homographies)
  if (
    !isRectifiedPointValid(t, x0, y0, margin) ||
    !isRectifiedPointValid(t, x1, y0, margin) ||
    !isRectifiedPointValid(t, x1, y1, margin) ||
    !isRectifiedPointValid(t, x0, y1, margin)
  ) {
    return false;
  }

  // If radial lens distortion is active, edges can bow inward: test edge midpoints & quarters
  if (Math.abs(t.lensDistortion) > 1e-5) {
    const fracs = [0.25, 0.5, 0.75];
    for (const f of fracs) {
      const xm = x0 + (x1 - x0) * f;
      const ym = y0 + (y1 - y0) * f;
      if (
        !isRectifiedPointValid(t, xm, y0, margin) ||
        !isRectifiedPointValid(t, xm, y1, margin) ||
        !isRectifiedPointValid(t, x0, ym, margin) ||
        !isRectifiedPointValid(t, x1, ym, margin)
      ) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Computes the maximum valid scale of an axis-aligned rectangle centered at (cx, cy)
 * with UV width-to-height ratio `uvRatio = rect.w / rect.h` inside the valid warped source.
 */
function maxValidRectAtCenter(
  t: GeometryTransform,
  cx: number,
  cy: number,
  uvRatio: number
): CropRect | null {
  if (!isRectifiedPointValid(t, cx, cy)) return null;

  const maxHByBounds = Math.min((2 * cx) / uvRatio, (2 * (1 - cx)) / uvRatio, 2 * cy, 2 * (1 - cy));
  if (maxHByBounds <= 0.02) return null;

  let lo = 0;
  let hi = maxHByBounds;
  for (let i = 0; i < 20; i++) {
    const mid = 0.5 * (lo + hi);
    const w = mid * uvRatio;
    const h = mid;
    const candidate: CropRect = { x: cx - w * 0.5, y: cy - h * 0.5, w, h };
    if (isCropRectValid(t, candidate)) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  if (lo <= 0.02) return null;
  const w = lo * uvRatio;
  const h = lo;
  return {
    x: clamp(cx - w * 0.5, 0, 1 - w),
    y: clamp(cy - h * 0.5, 0, 1 - h),
    w: clamp(w, 0.02, 1),
    h: clamp(h, 0.02, 1),
  };
}

/**
 * Computes the largest axis-aligned inscribed rectangle strictly inside the valid warped
 * image area (similar to Lightroom's "Constrain Crop" / Apple Photos auto-crop).
 * Searches around the optimal shifted center so strong vertical/horizontal keystones
 * retain maximum frame area rather than over-cropping around (0.5, 0.5).
 */
export function computeLargestInscribedRect(
  g: GeometryState,
  srcW: number,
  srcH: number,
  targetPixelAspect?: number | null
): CropRect {
  const t = buildGeometryTransform(g, srcW, srcH);
  const orientedAspect = t.orientedWidth / Math.max(t.orientedHeight, 1);
  // In normalized UV space, a rectangle with pixel aspect `targetPixelAspect` has
  // uvRatio = (w * orientedWidth) / (h * orientedHeight) = targetPixelAspect => w / h = targetPixelAspect / orientedAspect
  const desiredPixelAspect = targetPixelAspect ?? orientedAspect;
  const uvRatio = clamp(desiredPixelAspect / orientedAspect, 0.1, 10);

  if (t.isIdentityPerspective) {
    if (Math.abs(uvRatio - 1) < 1e-4) {
      return createDefaultCropRect();
    }
    const h = uvRatio > 1 ? 1 / uvRatio : 1;
    const w = h * uvRatio;
    return { x: (1 - w) * 0.5, y: (1 - h) * 0.5, w, h };
  }

  // Coarse search over valid interior centers, then coordinate refinement (<0.25 ms total)
  let best: CropRect = maxValidRectAtCenter(t, 0.5, 0.5, uvRatio) ?? {
    x: 0.25,
    y: 0.25,
    w: 0.5,
    h: 0.5,
  };
  let bestCx = best.x + best.w * 0.5;
  let bestCy = best.y + best.h * 0.5;
  let bestArea = best.w * best.h;

  for (let iy = 0; iy <= 6; iy++) {
    const cy = 0.2 + (iy / 6) * 0.6;
    for (let ix = 0; ix <= 6; ix++) {
      const cx = 0.2 + (ix / 6) * 0.6;
      const cand = maxValidRectAtCenter(t, cx, cy, uvRatio);
      if (cand && cand.w * cand.h > bestArea) {
        best = cand;
        bestCx = cx;
        bestCy = cy;
        bestArea = cand.w * cand.h;
      }
    }
  }

  // Local pattern-search refinement around best center
  let step = 0.05;
  for (let iter = 0; iter < 5; iter++) {
    let improved = false;
    const offsets: [number, number][] = [
      [step, 0],
      [-step, 0],
      [0, step],
      [0, -step],
      [step, step],
      [-step, step],
      [step, -step],
      [-step, -step],
    ];
    for (const [dx, dy] of offsets) {
      const cx = clamp(bestCx + dx, 0.05, 0.95);
      const cy = clamp(bestCy + dy, 0.05, 0.95);
      const cand = maxValidRectAtCenter(t, cx, cy, uvRatio);
      if (cand && cand.w * cand.h > bestArea + 1e-6) {
        best = cand;
        bestCx = cx;
        bestCy = cy;
        bestArea = cand.w * cand.h;
        improved = true;
      }
    }
    if (!improved) step *= 0.5;
  }

  return best;
}

/**
 * Keeps an existing crop rect inside valid warped bounds when `constrainCrop` is ON.
 * If the crop is already valid, returns it untouched; otherwise shrinks/fits cleanly.
 */
export function constrainCropToGeometry(
  crop: CropRect,
  g: GeometryState,
  srcW: number,
  srcH: number
): CropRect {
  const t = buildGeometryTransform(g, srcW, srcH);
  const clamped: CropRect = {
    x: clamp(crop.x, 0, 0.95),
    y: clamp(crop.y, 0, 0.95),
    w: clamp(crop.w, 0.05, 1),
    h: clamp(crop.h, 0.05, 1),
  };
  if (clamped.x + clamped.w > 1) clamped.x = Math.max(0, 1 - clamped.w);
  if (clamped.y + clamped.h > 1) clamped.y = Math.max(0, 1 - clamped.h);

  if (!g.constrainCrop || isCropRectValid(t, clamped)) {
    return clamped;
  }

  const orientedAspect = t.orientedWidth / Math.max(t.orientedHeight, 1);
  const lockedAspect = resolveTargetCropAspect(
    g.cropAspect,
    g.cropAspectInverted,
    t.orientedWidth,
    t.orientedHeight
  );
  const targetAspect = lockedAspect ?? (clamped.w / Math.max(clamped.h, 1e-4)) * orientedAspect;
  const uvRatio = clamp(targetAspect / orientedAspect, 0.1, 10);

  // Try shrinking around the user's current crop center first so framing stays intuitive
  const cx = clamped.x + clamped.w * 0.5;
  const cy = clamped.y + clamped.h * 0.5;
  const shrunk = maxValidRectAtCenter(t, cx, cy, uvRatio);
  if (shrunk && shrunk.w >= Math.min(clamped.w, 0.15) * 0.6) {
    return shrunk;
  }

  return computeLargestInscribedRect(g, srcW, srcH, targetAspect);
}

/**
 * Unified crop refitting helper:
 * - If `forceInscribed` or `!g.hasCustomCrop`, returns the largest valid inscribed rectangle
 *   matching the active crop aspect (expanding back out smoothly as angles return to 0).
 * - Otherwise clamps the user's manual crop cleanly inside valid warped bounds.
 */
export function refitCropForGeometry(
  g: GeometryState,
  srcW: number,
  srcH: number,
  forceInscribed = false
): CropRect {
  if (!g.constrainCrop && !forceInscribed) {
    const x = clamp(g.crop.x, 0, 0.95);
    const y = clamp(g.crop.y, 0, 0.95);
    const w = clamp(g.crop.w, 0.05, 1 - x);
    const h = clamp(g.crop.h, 0.05, 1 - y);
    return { x, y, w, h };
  }
  const oriented = getOrientedDimensions(srcW, srcH, g.rotate90);
  const targetAspect = resolveTargetCropAspect(
    g.cropAspect,
    g.cropAspectInverted,
    oriented.width,
    oriented.height
  );
  if (forceInscribed || !g.hasCustomCrop) {
    return computeLargestInscribedRect(g, srcW, srcH, targetAspect);
  }
  return constrainCropToGeometry(g.crop, g, srcW, srcH);
}
