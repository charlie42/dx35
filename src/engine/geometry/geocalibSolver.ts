import { clamp } from '../../utils/math';
import { solveLinearSmall } from './linearMath';

export interface GeoCalibFieldsOutput {
  width: number;
  height: number;
  /** Shape (2, H, W) flattened channel-first: [upX(H*W), upY(H*W)] */
  upField: Float32Array;
  /** Shape (H, W) confidence weights */
  upConfidence: Float32Array;
  /** Shape (H, W) viewing-ray latitude in radians */
  latitudeField: Float32Array;
  /** Shape (H, W) confidence weights */
  latitudeConfidence: Float32Array;
}

export interface GeoCalibCalibration {
  /** Roll correction angle in degrees (matches GeometryState.rotate) */
  rotate: number;
  /** Pitch correction angle in degrees (matches GeometryState.vertical) */
  vertical: number;
  /** Estimated normalized focal length f / max(W, H) */
  focalNorm: number;
  /** Mean field confidence in [0..1] */
  confidence: number;
}

const RAD2DEG = 180 / Math.PI;

/**
 * Exact GeoCalib world-up vector in camera coordinates (X right, Y down, Z forward):
 *   g = [-sin(r) * cos(p), -cos(r) * cos(p), sin(p)]
 * Matches cvg/GeoCalib `Gravity.from_rp(roll, pitch)`.
 */
export function gravityFromRollPitch(rollRad: number, pitchRad: number): [number, number, number] {
  const sr = Math.sin(rollRad);
  const cr = Math.cos(rollRad);
  const sp = Math.sin(pitchRad);
  const cp = Math.cos(pitchRad);
  return [-sr * cp, -cr * cp, sp];
}

/**
 * Predicts normalized up-vector (ux, uy) and latitude (rad) at pixel (px, py)
 * for pinhole camera (cx, cy, f) and gravity (gx, gy, gz).
 * Matches cvg/GeoCalib `get_up_field` and `get_latitude_field`.
 */
export function predictPerspectivePixel(
  dx: number,
  dy: number,
  invF: number,
  gx: number,
  gy: number,
  gz: number
): [number, number, number] {
  const u = dx * invF;
  const v = dy * invF;

  // Projected 2D up-vector: normalize((gx, gy) - gz * (u, v))
  const pupX = gx - gz * u;
  const pupY = gy - gz * v;
  const pupNorm = Math.hypot(pupX, pupY);
  const upX = pupNorm > 1e-6 ? pupX / pupNorm : 0;
  const upY = pupNorm > 1e-6 ? pupY / pupNorm : -1;

  // Latitude: asin(dot(normalize([u, v, 1]), g))
  const rayNorm = Math.sqrt(u * u + v * v + 1);
  const dotVal = clamp((u * gx + v * gy + gz) / rayNorm, -0.999999, 0.999999);
  const lat = Math.asin(dotVal);

  return [upX, upY, lat];
}

/**
 * Levenberg-Marquardt geometric optimizer fitting camera (roll, pitch, focal) to
 * GeoCalib's dense perspective fields (up_field, latitude_field) and confidences.
 *
 * Subsamples on a uniform grid (~3,000-5,000 pixels) and converges in <5 ms in pure TS.
 */
export function solveGeoCalibFields(fields: GeoCalibFieldsOutput): GeoCalibCalibration {
  const { width: w, height: h, upField, upConfidence, latitudeField, latitudeConfidence } = fields;
  const hw = w * h;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const longEdge = Math.max(w, h, 1);

  // Choose stride so we optimize over ~3000-4500 evenly spaced pixels
  const stride = Math.max(1, Math.round(Math.sqrt(hw / 3600)));

  // Pre-pack sampled pixels into flat typed arrays for tight inner-loop performance
  const sampleCountMax = Math.ceil(h / stride) * Math.ceil(w / stride);
  const sDx = new Float32Array(sampleCountMax);
  const sDy = new Float32Array(sampleCountMax);
  const sUpX = new Float32Array(sampleCountMax);
  const sUpY = new Float32Array(sampleCountMax);
  const sUpW = new Float32Array(sampleCountMax);
  const sLat = new Float32Array(sampleCountMax);
  const sLatW = new Float32Array(sampleCountMax);

  let count = 0;
  let sumUpX = 0;
  let sumUpY = 0;
  let sumLat = 0;
  let sumLatW = 0;
  let sumConf = 0;

  for (let y = Math.floor(stride / 2); y < h; y += stride) {
    const row = y * w;
    for (let x = Math.floor(stride / 2); x < w; x += stride) {
      const idx = row + x;
      const ux = upField[idx];
      const uy = upField[hw + idx];
      const uw = clamp(upConfidence[idx], 0, 1);
      const lat = latitudeField[idx];
      const lw = clamp(latitudeConfidence[idx], 0, 1);
      if (uw + lw < 1e-4) continue;

      sDx[count] = x + 0.5 - cx;
      sDy[count] = y + 0.5 - cy;
      sUpX[count] = ux;
      sUpY[count] = uy;
      sUpW[count] = uw;
      sLat[count] = lat;
      sLatW[count] = lw;
      count++;

      // Confidence-weighted central averages initialize roll and pitch robustly
      const centerBoost = Math.exp(-(((x - cx) / longEdge) ** 2 + ((y - cy) / longEdge) ** 2) * 4);
      sumUpX += ux * uw * centerBoost;
      sumUpY += uy * uw * centerBoost;
      sumLat += lat * lw * centerBoost;
      sumLatW += lw * centerBoost;
      sumConf += 0.5 * (uw + lw);
    }
  }

  if (count < 16) {
    return { rotate: 0, vertical: 0, focalNorm: 1.15, confidence: 0 };
  }

  // Initial guess: roll from central up-field, pitch from weighted central latitude, focal = 1.0 * longEdge
  let roll = Math.atan2(-sumUpX, -sumUpY);
  if (!Number.isFinite(roll)) roll = 0;
  let pitch = sumLatW > 1e-5 ? clamp(sumLat / sumLatW, -0.75, 0.75) : 0;
  let logF = Math.log(longEdge * 1.0);

  const minLogF = Math.log(longEdge * 0.42);
  const maxLogF = Math.log(longEdge * 3.2);
  const cauchyScale = 0.12; // robust Huber/Cauchy scale (~7 deg)
  const eps = 1e-4;

  const evalLoss = (r: number, p: number, lf: number): number => {
    const invF = Math.exp(-lf);
    const [gx, gy, gz] = gravityFromRollPitch(r, p);
    let loss = 0;
    for (let i = 0; i < count; i++) {
      const [pux, puy, plat] = predictPerspectivePixel(sDx[i], sDy[i], invF, gx, gy, gz);
      const rux = pux - sUpX[i];
      const ruy = puy - sUpY[i];
      const uErr2 = rux * rux + ruy * ruy;
      const rlat = plat - sLat[i];
      const lErr2 = rlat * rlat;
      loss += sUpW[i] * Math.log1p(uErr2 / (cauchyScale * cauchyScale));
      loss += sLatW[i] * Math.log1p(lErr2 / (cauchyScale * cauchyScale));
    }
    return loss;
  };

  let curLoss = evalLoss(roll, pitch, logF);
  let lambda = 1e-2;

  for (let iter = 0; iter < 22; iter++) {
    const invF = Math.exp(-logF);
    const [gx, gy, gz] = gravityFromRollPitch(roll, pitch);

    // Precompute perturbed camera states for fast finite-difference Jacobian
    const [gxR, gyR, gzR] = gravityFromRollPitch(roll + eps, pitch);
    const [gxP, gyP, gzP] = gravityFromRollPitch(roll, pitch + eps);
    const invFPlus = Math.exp(-(logF + eps));

    const H = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    const gVec = [0, 0, 0];
    const invScale2 = 1 / (cauchyScale * cauchyScale);

    for (let i = 0; i < count; i++) {
      const dx = sDx[i];
      const dy = sDy[i];
      const [pux, puy, plat] = predictPerspectivePixel(dx, dy, invF, gx, gy, gz);
      const [puxR, puyR, platR] = predictPerspectivePixel(dx, dy, invF, gxR, gyR, gzR);
      const [puxP, puyP, platP] = predictPerspectivePixel(dx, dy, invF, gxP, gyP, gzP);
      const [puxF, puyF, platF] = predictPerspectivePixel(dx, dy, invFPlus, gx, gy, gz);

      const rux = pux - sUpX[i];
      const ruy = puy - sUpY[i];
      const rlat = plat - sLat[i];

      const wUp = sUpW[i] / (1 + (rux * rux + ruy * ruy) * invScale2);
      const wLat = sLatW[i] / (1 + rlat * rlat * invScale2);

      const jUx0 = (puxR - pux) / eps;
      const jUx1 = (puxP - pux) / eps;
      const jUx2 = (puxF - pux) / eps;

      const jUy0 = (puyR - puy) / eps;
      const jUy1 = (puyP - puy) / eps;
      const jUy2 = (puyF - puy) / eps;

      const jL0 = (platR - plat) / eps;
      const jL1 = (platP - plat) / eps;
      const jL2 = (platF - plat) / eps;

      // Accumulate J^T W J and -J^T W r
      H[0][0] += wUp * (jUx0 * jUx0 + jUy0 * jUy0) + wLat * jL0 * jL0;
      H[0][1] += wUp * (jUx0 * jUx1 + jUy0 * jUy1) + wLat * jL0 * jL1;
      H[0][2] += wUp * (jUx0 * jUx2 + jUy0 * jUy2) + wLat * jL0 * jL2;
      H[1][1] += wUp * (jUx1 * jUx1 + jUy1 * jUy1) + wLat * jL1 * jL1;
      H[1][2] += wUp * (jUx1 * jUx2 + jUy1 * jUy2) + wLat * jL1 * jL2;
      H[2][2] += wUp * (jUx2 * jUx2 + jUy2 * jUy2) + wLat * jL2 * jL2;

      gVec[0] -= wUp * (jUx0 * rux + jUy0 * ruy) + wLat * jL0 * rlat;
      gVec[1] -= wUp * (jUx1 * rux + jUy1 * ruy) + wLat * jL1 * rlat;
      gVec[2] -= wUp * (jUx2 * rux + jUy2 * ruy) + wLat * jL2 * rlat;
    }

    H[1][0] = H[0][1];
    H[2][0] = H[0][2];
    H[2][1] = H[1][2];

    for (let d = 0; d < 3; d++) {
      H[d][d] += lambda * Math.max(H[d][d], 1e-3);
    }

    const delta = solveLinearSmall(H, gVec);
    if (!delta) {
      lambda *= 10;
      continue;
    }

    const nextRoll = clamp(roll + clamp(delta[0], -0.25, 0.25), -Math.PI * 0.45, Math.PI * 0.45);
    const nextPitch = clamp(pitch + clamp(delta[1], -0.25, 0.25), -Math.PI * 0.35, Math.PI * 0.35);
    const nextLogF = clamp(logF + clamp(delta[2], -0.35, 0.35), minLogF, maxLogF);

    const nextLoss = evalLoss(nextRoll, nextPitch, nextLogF);
    if (nextLoss < curLoss) {
      const stepMag =
        Math.abs(nextRoll - roll) + Math.abs(nextPitch - pitch) + Math.abs(nextLogF - logF);
      roll = nextRoll;
      pitch = nextPitch;
      logF = nextLogF;
      curLoss = nextLoss;
      lambda = Math.max(1e-5, lambda * 0.4);
      if (stepMag < 1e-5) break;
    } else {
      lambda = Math.min(1e5, lambda * 5);
    }
  }

  const fPx = Math.exp(logF);
  const focalNorm = clamp(fPx / longEdge, 0.45, 3.2);
  const confidence = clamp(sumConf / Math.max(count, 1), 0, 1);

  return {
    rotate: Math.round(clamp(roll * RAD2DEG, -45, 45) * 100) / 100,
    vertical: Math.round(clamp(pitch * RAD2DEG, -35, 35) * 100) / 100,
    focalNorm: Math.round(focalNorm * 1000) / 1000,
    confidence: Math.round(confidence * 1000) / 1000,
  };
}
